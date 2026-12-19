'use strict'

const fs = require('fs')
const { session } = require('electron')
const cookieFiles = require('../cookie-files')
const { electronRules: proxyRules } = require('../proxy')
const { cookieHeaderFor } = require('../mediainfo')
const { UA } = require('./decoders')

const partitionPool = []
let partitionsMade = 0

function acquirePartition() {
  const name = partitionPool.pop()
  if (name) return name
  partitionsMade += 1
  return `resolver-${partitionsMade}`
}

async function releasePartition(name, ses) {
  try {
    ses.webRequest.onBeforeRequest(null)
    ses.webRequest.onBeforeSendHeaders(null)
    ses.webRequest.onHeadersReceived(null)
    await ses.closeAllConnections()
    await ses.clearAuthCache()
    await ses.clearCache()
    await ses.clearStorageData()
  } catch {
    return
  }
  if (partitionPool.length < 8) partitionPool.push(name)
}

// Per-host in-memory session cookies verified by the user inside assistedCapture.
// Released on clearHostSessions() / app quit; never persisted to disk automatically.
const hostSessionCookies = new Map()

function hostKeyOf(url) {
  try {
    return new URL(String(url || '')).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

function rememberHostSessionCookie(url, file) {
  const key = hostKeyOf(url)
  if (!key || !file) return
  const prev = hostSessionCookies.get(key)
  if (prev?.file === file) return
  const release = cookieFiles.retain(file)
  if (prev) {
    try { prev.release() } catch { /* ignore */ }
  }
  hostSessionCookies.set(key, { file, release })
}

function getHostSessionCookie(url) {
  const key = hostKeyOf(url)
  if (!key) return null
  return hostSessionCookies.get(key)?.file || null
}

function clearHostSessions() {
  for (const entry of hostSessionCookies.values()) {
    try { entry.release() } catch { /* ignore */ }
  }
  hostSessionCookies.clear()
}

function runtimeUserAgent(ses) {
  try {
    const raw = ses && typeof ses.getUserAgent === 'function' ? String(ses.getUserAgent() || '') : ''
    if (!raw) return UA
    const cleaned = raw
      .replace(/\s*Electron\/[^\s]+/gi, '')
      .replace(/\s*(?:all-in-one-downloader|All in One Downloader)\/[^\s]+/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
    return cleaned || UA
  } catch {
    return UA
  }
}

async function injectCookieJar(ses, jarFile) {
  let text = ''
  try {
    text = fs.readFileSync(jarFile, 'utf8')
  } catch {
    return 0
  }

  const jobs = []
  for (const raw of text.split('\n')) {
    let line = raw.trim()
    if (!line) continue
    let httpOnly = false
    if (line.startsWith('#HttpOnly_')) {
      httpOnly = true
      line = line.slice('#HttpOnly_'.length)
    } else if (line.startsWith('#')) {
      continue
    }
    const parts = line.split('\t')
    if (parts.length < 7) continue
    const [domain, , cookiePath, secureFlag, expiry, name] = parts
    const value = parts.slice(6).join('\t')
    if (!domain || !name) continue

    const secure = String(secureFlag).toUpperCase() === 'TRUE'
    const host = domain.replace(/^\./, '')
    const expires = Number(expiry)

    jobs.push(
      ses.cookies
        .set({
          url: `${secure ? 'https' : 'http'}://${host}${cookiePath || '/'}`,
          name,
          value,
          domain: domain.startsWith('.') ? domain : undefined,
          path: cookiePath || '/',
          secure,
          httpOnly,
          expirationDate: Number.isFinite(expires) && expires > 0 ? expires : undefined,
        })
        .then(() => true, () => false)
    )
  }

  const results = await Promise.all(jobs)
  return results.filter(Boolean).length
}

function writeCookieJar(cookies, file) {
  const lines = ['# Netscape HTTP Cookie File', '# All in One Downloader', '']
  const fallbackExpiry = Math.floor(Date.now() / 1000) + 7 * 86400
  for (const c of cookies) {
    if (!c.name) continue
    const domain = c.domain || ''
    const expiry = Math.floor(c.expirationDate || fallbackExpiry)
    lines.push(
      [
        domain,
        domain.startsWith('.') ? 'TRUE' : 'FALSE',
        c.path || '/',
        c.secure ? 'TRUE' : 'FALSE',
        expiry,
        c.name,
        c.value == null ? '' : c.value,
      ].join('\t')
    )
  }
  cookieFiles.write(file, `${lines.join('\n')}\n`)
  return file
}

function retryableNavigationError(error) {
  return /\bERR_(?:CONNECTION_(?:CLOSED|RESET|ABORTED)|EMPTY_RESPONSE|TIMED_OUT|NETWORK_CHANGED)\b/.test(
    String(error?.code || '') + ' ' + String(error?.message || '')
  )
}

function createNavigationGuard(now = Date.now) {
  const frames = new WeakMap(), legacyMain = {}
  return (event, fallbackUrl = '') => {
    const frame = event.frame || (event.isMainFrame !== false ? legacyMain : null)
    if (!frame) return false
    const at = now(), url = String(event.url || fallbackUrl).split('#')[0]
    const history = (frames.get(frame) || []).filter((entry) => at - entry.at <= 6000).slice(-31)
    history.push({ at, url }); frames.set(frame, history)
    return history.filter((entry) => entry.url === url).length > 4
  }
}

/**
 * Fetch a document using Electron's real Chromium network stack (BoringSSL,
 * HTTP/2, HTTP/3, genuine Chrome JA4 TLS fingerprint) when available.
 * Returns null cleanly outside Electron (e.g. unit tests) or on failure.
 */
async function fetchViaChromiumSession(
  url,
  { headers = {}, proxy = '', cookieFile = null, timeoutMs = 10000, signal = null, maxBytes = 3 * 1024 * 1024, method = 'GET', body = undefined } = {}
) {
  if (!session || typeof session.fromPartition !== 'function' || signal?.aborted) return null
  const partition = acquirePartition()
  const ses = session.fromPartition(partition)
  if (!ses || typeof ses.fetch !== 'function') {
    await releasePartition(partition, ses).catch(() => {})
    return null
  }
  const timer = new AbortController()
  const timeout = setTimeout(() => timer.abort(), timeoutMs)
  timeout.unref?.()
  const combined = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal
  try {
    await ses.setProxy(proxy ? { mode: 'fixed_servers', proxyRules: proxyRules(proxy), proxyBypassRules: '<-loopback>' } : { mode: 'direct' })
    const ua = runtimeUserAgent(ses)
    const reqHeaders = { ...headers, 'User-Agent': ua }
    const cookie = cookieHeaderFor(cookieFile, url)
    if (cookie) reqHeaders.Cookie = cookie
    const res = await ses.fetch(url, { method, headers: reqHeaders, body, signal: combined, redirect: 'follow' })
    const contentType = res.headers?.get?.('content-type') || ''
    const cl = Number(res.headers?.get?.('content-length'))
    if (cl > maxBytes) return null
    let text = ''
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let bytes = 0
      try {
        while (bytes <= maxBytes) {
          const part = await reader.read()
          if (part.done) break
          bytes += part.value.byteLength
          if (bytes > maxBytes) break
          text += dec.decode(part.value, { stream: true })
        }
      } finally {
        try { await reader.cancel() } catch {}
      }
    } else if (typeof res.text === 'function') {
      text = String(await res.text()).slice(0, maxBytes)
    }
    const respHeaders = {}
    if (res.headers && typeof res.headers.forEach === 'function') {
      res.headers.forEach((v, k) => { respHeaders[k.toLowerCase()] = v })
    }
    return {
      text: text.slice(0, maxBytes),
      finalUrl: res.url || url,
      status: res.status,
      contentType,
      headers: respHeaders,
      userAgent: ua,
    }
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
    await releasePartition(partition, ses).catch(() => {})
  }
}

module.exports = {
  acquirePartition,
  releasePartition,
  injectCookieJar,
  writeCookieJar,
  rememberHostSessionCookie,
  getHostSessionCookie,
  clearHostSessions,
  runtimeUserAgent,
  retryableNavigationError,
  createNavigationGuard,
  fetchViaChromiumSession,
}
