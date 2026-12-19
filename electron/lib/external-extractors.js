'use strict'

// Optional secondary CLI extractors (streamlink, gallery-dl).
// Silently skipped when not installed on the user's system.

const { spawn } = require('child_process')
const binaries = require('./binaries')

const MEDIA_EXT = /\.(?:mp4|webm|m3u8|mpd|mov|m4v|mkv|mp3|m4a|ogg|opus)(?:[?#]|$)/i
const MAX_OUTPUT = 16 * 1024 * 1024

function runCli(bin, args, { timeoutMs = 20000, signal = null } = {}) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(bin, args, { env: binaries.toolEnv(), windowsHide: true })
    } catch {
      return resolve(null)
    }
    let out = ''
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve(value)
    }
    const stop = () => {
      try { child.kill() } catch { /* already gone */ }
      finish(null)
    }
    const onAbort = () => stop()
    if (signal?.aborted) return stop()
    signal?.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(stop, timeoutMs)
    timer.unref?.()

    child.stdout.on('data', (chunk) => {
      out += chunk
      if (out.length > MAX_OUTPUT) stop()
    })
    child.stderr.on('data', () => { /* keep bounded */ })
    child.on('error', () => finish(null))
    child.on('close', (code) => {
      if (code !== 0 || !out.trim()) return finish(null)
      finish(out.trim())
    })
  })
}

function kindForUrl(url, streamType = '') {
  const t = String(streamType || '').toLowerCase()
  const u = String(url || '').toLowerCase()
  if (/hls|mpegurl/.test(t) || /\.m3u8(?:[?#]|$)/.test(u)) return 'hls'
  if (/dash|mpd/.test(t) || /\.mpd(?:[?#]|$)/.test(u)) return 'dash'
  return 'file'
}

function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url)
}

function parseStreamlinkJson(raw, pageUrl) {
  let data
  try { data = JSON.parse(raw) } catch { return null }
  if (!data || typeof data !== 'object' || !data.streams || typeof data.streams !== 'object') return null

  const entries = Object.entries(data.streams).filter(([, s]) => s && typeof s === 'object' && isHttpUrl(s.url))
  if (!entries.length) return null

  const score = (name) => {
    if (name === 'best') return 100000
    const m = name.match(/(\d{3,4})p/i)
    return m ? Number(m[1]) : 1
  }
  entries.sort((a, b) => score(b[0]) - score(a[0]))
  const [, chosen] = entries[0]
  const headers = chosen.headers && typeof chosen.headers === 'object' ? chosen.headers : {}
  const headerOf = (name) => {
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase())
    return key ? String(headers[key]) : ''
  }

  return {
    title: String(data.metadata?.title || '').trim(),
    thumbnail: '',
    candidates: [{
      url: chosen.url,
      kind: kindForUrl(chosen.url, chosen.type),
      referer: headerOf('referer') || pageUrl,
      origin: '',
      userAgent: headerOf('user-agent') || '',
      via: 'streamlink',
    }],
    engine: 'streamlink',
  }
}

async function probeWithStreamlink(url, { proxy = '', signal = null, timeoutMs = 20000 } = {}) {
  if (!isHttpUrl(url) || signal?.aborted) return null
  const bin = binaries.locate('streamlink')
  if (!bin) return null
  const args = ['--json']
  if (proxy) args.push('--http-proxy', proxy)
  args.push('--', url)
  const raw = await runCli(bin, args, { timeoutMs, signal })
  if (!raw) return null
  return parseStreamlinkJson(raw, url)
}

function parseGalleryDlJson(raw, pageUrl) {
  let data
  try { data = JSON.parse(raw) } catch { return null }
  if (!Array.isArray(data)) return null

  let title = ''
  let thumbnail = ''
  const seen = new Set()
  const candidates = []

  for (const row of data) {
    if (!Array.isArray(row)) continue
    const code = row[0]
    if (code === 2 && row[1] && typeof row[1] === 'object') {
      const meta = row[1]
      title ||= String(meta.title || meta.description || '').trim().slice(0, 200)
      if (!thumbnail && isHttpUrl(meta.thumbnail)) thumbnail = meta.thumbnail
    } else if (code === 3 && isHttpUrl(row[1])) {
      const mediaUrl = row[1]
      const meta = row[2] && typeof row[2] === 'object' ? row[2] : {}
      const ext = String(meta.extension || '').toLowerCase()
      const looksMedia = MEDIA_EXT.test(mediaUrl) || /^(?:mp4|webm|m3u8|mpd|mov|m4v|mkv|mp3|m4a|ogg|opus)$/.test(ext)
      if (!looksMedia || seen.has(mediaUrl)) continue
      seen.add(mediaUrl)
      title ||= String(meta.title || meta.filename || '').trim().slice(0, 200)
      if (!thumbnail && isHttpUrl(meta.thumbnail)) thumbnail = meta.thumbnail
      candidates.push({
        url: mediaUrl,
        kind: kindForUrl(mediaUrl, ext),
        referer: isHttpUrl(meta.http_headers?.Referer) ? meta.http_headers.Referer : pageUrl,
        origin: '',
        userAgent: typeof meta.http_headers?.['User-Agent'] === 'string' ? meta.http_headers['User-Agent'] : '',
        via: 'gallery-dl',
      })
      if (candidates.length >= 20) break
    }
  }

  if (!candidates.length) return null
  return { title, thumbnail, candidates, engine: 'gallery-dl' }
}

async function probeWithGalleryDl(url, { proxy = '', signal = null, cookieFile = null, timeoutMs = 25000 } = {}) {
  if (!isHttpUrl(url) || signal?.aborted) return null
  const bin = binaries.locate('gallery-dl')
  if (!bin) return null
  const args = ['-j', '--range', '1-20']
  if (proxy) args.push('--proxy', proxy)
  if (cookieFile) args.push('--cookies', cookieFile)
  args.push('--', url)
  const raw = await runCli(bin, args, { timeoutMs, signal })
  if (!raw) return null
  return parseGalleryDlJson(raw, url)
}

async function probeExternalTools(url, options = {}) {
  if (options.signal?.aborted) return null
  const streamlink = await probeWithStreamlink(url, options)
  if (streamlink?.candidates?.length) return streamlink
  if (options.signal?.aborted) return null
  const gallery = await probeWithGalleryDl(url, options)
  if (gallery?.candidates?.length) return gallery
  return null
}

module.exports = {
  probeWithStreamlink,
  probeWithGalleryDl,
  probeExternalTools,
  parseStreamlinkJson,
  parseGalleryDlJson,
}
