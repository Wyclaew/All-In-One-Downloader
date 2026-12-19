'use strict'

const { activeBlocker } = require('./context')
const {
  UA,
  MOBILE_UA,
  NON_MEDIA_EXT,
  MEDIA_URL_RE,
  isHttp,
  normaliseText,
  kindOf,
  originOf,
  decodeEntities,
  unpackPacked,
  decodeBase64Blobs,
  decodeHexEscapes,
  decodePercentEscapes,
  decodeReversed,
  decodeCharCodes,
  decodeMaybeBase64,
  parseDurationValue,
} = require('./decoders')
const { EMBED_HOST } = require('./embeds')
const { dedupe } = require('./candidate-store')
const { fetchViaChromiumSession } = require('./browser-session')
const { discoverSources, documentBaseOf, htmlAttributes, reassembleJsStrings, decodeHexStrings, decodePercentUrls } = require('../source-discovery')
const { collectTextTracks, mergeTextTracks } = require('../text-tracks')
const { accessEvidence, cookieHeaderFor } = require('../mediainfo')
const { fetchVia } = require('../proxy')

const CONFIG_VALUE_RE =
  /\b(?:file|src|source|videoUrl|video_url|playUrl|play_url|stream|streamUrl|hls|hlsUrl|manifest|contentUrl|mp4|m3u8)\b\s*[:=]\s*["'`]((?:https?:\/\/|\/\/|\/|\.\.?\/)[^"'`\s]+)["'`]/gi
const TAG_SRC_RE = /<(?:video|source|audio)\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi
const DATA_ATTR_RE =
  /\bdata-(?:src|url|file|video|video-src|videourl|source|hls|stream|media|mp4|m3u8|player)\s*=\s*["'](https?:\/\/[^"']{12,})["']/gi
const SOURCE_API_RE =
  /["'`(=]\s*((?:https?:\/\/[^"'`\s<>]+|\/[^"'`\s<>]*)?(?:\/api\/(?:v\d+\/)?(?:source|sources|video|stream|player|embed|media)|\/getSources?\b|\/get_?video(?:_?info)?\b|\/video\/info\b|\/get_link\b|\/player\/(?:index\.php|ajax)|\/watch\/ajax|\/rplayer\/|\/embed-2\/|\/wp-json\/|\/(?:source|sources|embed-source|player)\.php|\/ajax\/(?:video|source|player|embed|episode)[^"'`\s<>]*)[^"'`\s<>{}]*)/gi
const ALT_PLAYER_ATTR =
  /\bdata-(?:src|frame|iframe|embed|link|url|player|video|lazy-src|lazy|href|source|target|hash|id)\s*=\s*["']([^"']{8,600})["']/gi

async function fetchText(
  url,
  referer,
  {
    timeoutMs = 12000,
    userAgent = UA,
    json = false,
    proxy = '',
    cookieFile = null,
    signal = null,
    maxBytes = 3 * 1024 * 1024,
    retries = 1,
    method = 'GET',
    body = null,
    contentType = null,
    allowChromiumFallback = true,
  } = {}
) {
  const headers = {
    'User-Agent': userAgent,
    Accept: json ? 'application/json, text/javascript, */*;q=0.8' : 'text/html,application/xhtml+xml,*/*;q=0.8',
    'Accept-Language': 'tr,en-US;q=0.8,en;q=0.6',
    ...(json || method === 'POST' ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
    ...(referer ? { Referer: referer, ...(method === 'POST' && originOf(referer) ? { Origin: originOf(referer) } : {}) } : {}),
    ...(contentType ? { 'Content-Type': contentType } : {}),
  }

  // POST requests use Chromium session fetch if available, or lightweight node http/https via proxy.
  if (method === 'POST') {
    const res = await fetchPost(url, { headers, body, proxy, cookieFile, timeoutMs, signal, maxBytes })
    return res
  }

  let primary
  try {
    const res = await fetchVia(url, {
      headers,
      proxy,
      timeoutMs,
      signal,
      maxBytes,
      retries,
      allowBinaryText: true,
      headersFor: (target) => ({ Cookie: cookieHeaderFor(cookieFile, target) }),
    })
    primary = {
      text: String(res.text || '').slice(0, 3 * 1024 * 1024),
      finalUrl: res.finalUrl || url,
      status: res.status,
      headers: res.headers || {},
      contentType: res.headers?.['content-type'] || '',
    }
  } catch (err) {
    primary = { text: '', finalUrl: url, status: 0, headers: {}, error: err.message, errorCode: err.code }
  }

  // If Node TLS fingerprint triggered a plain 403/429/connection reset (NOT a
  // Cloudflare/Turnstile human verification challenge!), retry once with
  // Electron's native Chromium TLS stack (BoringSSL + HTTP/2/3).
  if (allowChromiumFallback && !signal?.aborted) {
    const ev = accessEvidence(primary.status, primary.text, primary.headers)
    const tlsBlocked =
      !ev.challengeRequired &&
      !ev.networkBlocked &&
      !ev.accessRequired &&
      (primary.status === 403 || primary.status === 429 || (primary.error && /ECONNRESET|TLS|SSL|socket hang up/i.test(primary.error)))
    if (tlsBlocked) {
      const cr = await fetchViaChromiumSession(url, { headers, proxy, cookieFile, timeoutMs: Math.min(timeoutMs, 10000), signal, maxBytes })
      if (cr && cr.status > 0 && cr.status < 400 && cr.text) return cr
    }
  }

  return primary
}

function fetchPost(url, { headers, body, proxy, cookieFile, timeoutMs, signal, maxBytes }) {
  const http = require('http')
  const https = require('https')
  const { agentsFor } = require('../proxy')
  return new Promise((resolve) => {
    let target
    try { target = new URL(url) } catch (err) { return resolve({ text: '', finalUrl: url, status: 0, error: err.message }) }
    if (!['http:', 'https:'].includes(target.protocol) || signal?.aborted) return resolve({ text: '', finalUrl: url, status: 0 })
    const agents = proxy ? agentsFor(proxy) : null
    if (proxy && !agents) return resolve({ text: '', finalUrl: url, status: 0 })
    const payload = Buffer.from(String(body || ''), 'utf8')
    const cookie = cookieHeaderFor(cookieFile, target.href)
    const reqHeaders = {
      ...headers,
      'Content-Length': String(payload.length),
      ...(cookie ? { Cookie: cookie } : {}),
    }
    let settled = false, timer
    const finish = (val) => { if (!settled) { settled = true; clearTimeout(timer); resolve(val) } }
    try {
      const mod = target.protocol === 'https:' ? https : http
      const req = mod.request(target, { method: 'POST', headers: reqHeaders, agent: agents?.[target.protocol], signal, autoSelectFamily: !proxy }, (res) => {
        const chunks = []
        let size = 0
        res.on('data', (c) => {
          size += c.length
          if (size <= maxBytes) chunks.push(c)
          else { res.destroy(); finish({ text: Buffer.concat(chunks).toString('utf8'), finalUrl: target.href, status: res.statusCode, contentType: res.headers['content-type'] || '' }) }
        })
        res.once('end', () => finish({ text: Buffer.concat(chunks).toString('utf8'), finalUrl: target.href, status: res.statusCode, contentType: res.headers['content-type'] || '' }))
        res.once('error', (err) => finish({ text: '', finalUrl: target.href, status: 0, error: err.message }))
      })
      req.on('error', (err) => finish({ text: '', finalUrl: target.href, status: 0, error: err.message }))
      timer = setTimeout(() => { req.destroy(); finish({ text: '', finalUrl: target.href, status: 0, error: 'timeout' }) }, timeoutMs)
      req.end(payload)
    } catch (err) {
      finish({ text: '', finalUrl: url, status: 0, error: err.message })
    }
  })
}

function declaredMediaOf(html, baseUrl, structured = null) {
  const discovered = structured || discoverSources(html, baseUrl)
  return [...new Set([...discovered.sources.map((s) => s.url), ...discovered.frames])]
}

function collectFromText(text, baseUrl, structuredInput = null) {
  const structured = structuredInput || discoverSources(text, baseUrl)
  let legacy = String(text)
  try { JSON.parse(legacy); legacy = '' } catch {}
  legacy = legacy.replace(/<script\b[^>]*type=["']application\/(?:ld\+)?json["'][^>]*>[\s\S]*?<\/script>/gi, '')
  const raw = legacy.replace(/data:text\/html(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=]+)/gi, (_, value) => Buffer.from(value, 'base64').toString('utf8'))
  const decodedSources = []
  const unpacked1 = unpackPacked(raw)
  const unpacked2 = unpacked1 ? unpackPacked(unpacked1) : ''
  const expanded = [
    normaliseText(decodeEntities(raw)).replace(/\\"/g, '"'),
    normaliseText(unpacked1),
    normaliseText(unpacked2),
    normaliseText(reassembleJsStrings(raw)),
    normaliseText(unpacked1 ? reassembleJsStrings(unpacked1) : ''),
    normaliseText(decodeHexStrings(raw)),
    normaliseText(decodePercentUrls(raw)),
    normaliseText(decodeBase64Blobs(raw)),
    normaliseText(decodeHexEscapes(raw)),
    normaliseText(decodePercentEscapes(raw)),
    normaliseText(decodeReversed(raw)),
    normaliseText(decodeCharCodes(raw)),
    ...structured.documents,
  ]
    .filter(Boolean)
    .map((part) => {
      try { decodedSources.push(...discoverSources(JSON.parse(part), structured.documentBase || baseUrl).sources); return '' } catch {}
      return part.replace(/<script\b[^>]*(?:type=["']application\/(?:ld\+)?json["']|id=["']__(?:NEXT_DATA|NUXT_DATA)__["'])[^>]*>[\s\S]*?<\/script>/gi, '')
    })
    .join('\n')

  const found = [...structured.sources, ...decodedSources]
    .filter((c) => !activeBlocker().shouldBlock(c.url) && !activeBlocker().isAdMedia(c.url))
    .map((c) => ({ ...c, referer: baseUrl, origin: originOf(baseUrl), via: 'structured' }))

  const push = (url, confident) => {
    let clean = decodeEntities(String(url)).replace(/[",';)\]}]+$/, '').trim()
    try {
      const parsed = new URL(clean, structured.documentBase || baseUrl)
      if (parsed.username || parsed.password) return
      clean = parsed.href
    } catch { return }
    if (!isHttp(clean) || activeBlocker().shouldBlock(clean)) return
    if (NON_MEDIA_EXT.test(clean)) return
    if (activeBlocker().isAdMedia(clean)) return
    const kind = kindOf(clean)
    if (kind === 'segment') return
    if (kind === 'unknown' && !confident) return
    found.push({
      url: clean,
      kind,
      referer: baseUrl,
      origin: originOf(baseUrl),
      via: 'static',
      needsCheck: kind === 'unknown',
    })
  }

  let match
  MEDIA_URL_RE.lastIndex = 0
  while ((match = MEDIA_URL_RE.exec(expanded)) !== null) push(match[0], false)

  CONFIG_VALUE_RE.lastIndex = 0
  const configText = expanded.replace(/<[^>]+>/g, ' ')
  while ((match = CONFIG_VALUE_RE.exec(configText)) !== null) push(match[1], true)

  TAG_SRC_RE.lastIndex = 0
  while ((match = TAG_SRC_RE.exec(expanded)) !== null) {
    try { push(new URL(match[1], baseUrl).href, true) } catch {}
  }

  DATA_ATTR_RE.lastIndex = 0
  while ((match = DATA_ATTR_RE.exec(expanded)) !== null) push(match[1], true)

  return { candidates: dedupe(found), expanded }
}

function collectSourceApis(text, baseUrl) {
  let host = ''
  try { host = new URL(baseUrl).hostname } catch { return [] }
  const out = new Set()
  SOURCE_API_RE.lastIndex = 0
  let match
  while ((match = SOURCE_API_RE.exec(text)) !== null) {
    let abs
    try { abs = new URL(normaliseText(match[1]), baseUrl) } catch { continue }
    if (!/^https?:$/.test(abs.protocol)) continue
    if (abs.hostname !== host && !abs.hostname.endsWith(`.${host}`)) continue
    if (activeBlocker().shouldBlock(abs.href)) continue
    out.add(abs.href)
  }
  return [...out]
}

/**
 * Detect same-origin WordPress/DooPlay/ToroPlay AJAX player triggers
 * (e.g. `data-post="123" data-nume="1" data-type="tv"` -> POST `/wp-admin/admin-ajax.php`).
 */
function collectPostPlayerCalls(html, baseUrl) {
  let origin = ''
  let host = ''
  try {
    const u = new URL(baseUrl)
    origin = u.origin
    host = u.hostname
  } catch { return [] }
  const text = String(html || '')
  const calls = []
  const seen = new Set()

  // Pattern 1: DooPlay / ToroPlay `data-post` + `data-nume` (+ optional `data-type`)
  const ajaxEndpointMatch = text.match(/["']((?:https?:\/\/[^"'<>]+)?\/wp-admin\/admin-ajax\.php(?:\?[^"'<>]*)?)["']/i)
  let endpoint = ajaxEndpointMatch ? ajaxEndpointMatch[1] : null
  if (endpoint) {
    try {
      const parsed = new URL(normaliseText(endpoint), baseUrl)
      if (parsed.hostname !== host && !parsed.hostname.endsWith(`.${host}`)) endpoint = null
      else endpoint = parsed.href
    } catch { endpoint = null }
  }
  if (!endpoint && /dooplay_player_option|doo_player_ajax/i.test(text)) {
    endpoint = `${origin}/wp-admin/admin-ajax.php`
  }

  if (endpoint) {
    for (const tag of text.matchAll(/<(?:li|button|a|div)\b[^>]*\bdata-post\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
      const attrs = htmlAttributes(tag[0])
      const post = attrs['data-post']
      const nume = attrs['data-nume'] || attrs['data-player'] || '1'
      const type = attrs['data-type'] || 'movie'
      const action = attrs['data-action'] || 'doo_player_ajax'
      if (!post || !/^[\w-]{1,32}$/.test(post) || !/^[\w-]{1,16}$/.test(nume)) continue
      const body = new URLSearchParams({ action, post, nume, type }).toString()
      const key = `${endpoint}|${body}`
      if (seen.has(key)) continue
      seen.add(key)
      calls.push({ url: endpoint, body, contentType: 'application/x-www-form-urlencoded; charset=UTF-8' })
      if (calls.length >= 3) break
    }
  }
  return calls
}

/**
 * Pure-data extractor for sibling episode/part URLs on series pages
 * (e.g. `sezon-2/bolum-13`, `episode-12`, `s02e13`).
 */
function collectEpisodeLinks(html, baseUrl) {
  let host = ''
  try { host = new URL(baseUrl).hostname } catch { return [] }
  const out = []
  const seen = new Set()
  const epRe = /(?:sezon[-_]?\d+[^"'<>]*bolum[-_]?\d+|bolum[-_]?\d+|episode[-_]?\d+|s\d{1,2}e\d{1,3})/i
  for (const m of String(html || '').matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    let abs
    try { abs = new URL(decodeEntities(m[1]), baseUrl) } catch { continue }
    if (!/^https?:$/.test(abs.protocol) || abs.hostname !== host) continue
    if (!epRe.test(abs.pathname)) continue
    const href = abs.href.split('#')[0]
    if (seen.has(href)) continue
    seen.add(href)
    const label = decodeEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
    out.push({ url: href, label: label.slice(0, 120) })
    if (out.length >= 200) break
  }
  return out
}

function collectScriptRefs(text, baseUrl) {
  let host = ''
  try { host = new URL(baseUrl).hostname } catch { return [] }
  const out = new Set()
  const re = /["'`]([^"'`\s<>]+\.js(?:\?[^"'`\s<>]*)?)["'`]/gi
  let match
  while ((match = re.exec(text)) !== null) {
    let abs
    try { abs = new URL(normaliseText(match[1]), baseUrl) } catch { continue }
    if (!/^https?:$/.test(abs.protocol)) continue
    if (abs.hostname !== host && !abs.hostname.endsWith(`.${host}`)) continue
    if (activeBlocker().shouldBlock(abs.href)) continue
    if (/jquery|bootstrap|analytics|gtag|gtm|recaptcha|polyfill|react|vue\.|lodash/i.test(abs.pathname)) continue
    out.add(abs.href)
  }
  return [...out]
}

function metaRefreshOf(html, baseUrl) {
  const match = String(html).match(/<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]*content\s*=\s*["'][^"']*?url\s*=\s*([^"';]+)/i)
  if (!match) return null
  try {
    const abs = new URL(normaliseText(match[1].trim()), baseUrl)
    return /^https?:$/.test(abs.protocol) ? abs.href : null
  } catch { return null }
}

function collectScripts(html, baseUrl) {
  const urls = []
  const re = /<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi
  let match
  let host = ''
  try { host = new URL(baseUrl).hostname } catch {}
  while ((match = re.exec(html)) !== null) {
    let abs
    try { abs = new URL(normaliseText(match[1]), baseUrl) } catch { continue }
    if (!/^https?:$/.test(abs.protocol) || activeBlocker().shouldBlock(abs.href)) continue
    const sameSite = host && (abs.hostname === host || abs.hostname.endsWith(`.${host}`))
    const looksLikePlayer = /player|embed|stream|video|hls|jwplayer|clappr|plyr|source/i.test(abs.pathname)
    if (/jquery|bootstrap|analytics|gtag|gtm|recaptcha|polyfill|react|vue\.|lodash/i.test(abs.pathname)) continue
    if (sameSite || looksLikePlayer) urls.push(abs.href)
  }
  return urls
}

function pageDurationOf(html) {
  for (const match of String(html).matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attrs = htmlAttributes(match[0])
    if (/^(?:og:video:duration|video:duration|duration)$/i.test(attrs.property || attrs.name || attrs.itemprop || '')) {
      const duration = parseDurationValue(attrs.content)
      if (duration) return duration
    }
  }
  let nodes = 0
  const find = (value, depth = 0) => {
    if (++nodes > 1500 || depth > 10 || !value || typeof value !== 'object') return null
    if (Array.isArray(value)) { for (const entry of value.slice(0, 100)) { const d = find(entry, depth + 1); if (d) return d } return null }
    if (/(?:^|[\s,/])(?:VideoObject|AudioObject|TVEpisode|Movie)(?:$|[\s,])/i.test(String(value['@type'] || ''))) {
      const duration = parseDurationValue(value.duration)
      if (duration) return duration
    }
    for (const [key, entry] of Object.entries(value).slice(0, 100)) {
      if (/^(?:advertisement|ads|related|recommendations)$/i.test(key)) continue
      const d = find(entry, depth + 1); if (d) return d
    }
    return null
  }
  for (const block of String(html).matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    if (block[1].length > 512 * 1024) continue
    try { const duration = find(JSON.parse(block[1])); if (duration) return duration } catch {}
  }
  return null
}

function pageImageOf(html) {
  const og =
    html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)
  return og ? decodeEntities(og[1]).trim() : ''
}

function pageTitleOf(html) {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
  if (og) return decodeEntities(og[1]).trim()
  const t = html.match(/<title[^>]*>([\s\S]{1,300}?)<\/title>/i)
  return t ? decodeEntities(t[1]).trim() : ''
}

function collectIframes(html, baseUrl, structuredInput = null) {
  const structured = structuredInput || discoverSources(html, baseUrl)
  const urls = structured.frames.filter((url) => !activeBlocker().shouldBlock(url))
  const text = normaliseText(decodeEntities([html, ...structured.documents].join('\n'))).replace(/\\"/g, '"').replace(/\\'/g, "'")
  const push = (raw) => {
    try {
      const abs = new URL(decodeEntities(raw), structured.documentBase || baseUrl).href
      if (isHttp(abs) && !activeBlocker().shouldBlock(abs) && !urls.includes(abs)) urls.push(abs)
    } catch {}
  }
  const re = /<iframe\b[^>]*?\b(?:src|data-src|data-litespeed-src|data-lazy-src|data-embed|data-iframe|data-lazy)\s*=\s*["']([^"']+)["']/gi
  let match
  while ((match = re.exec(text)) !== null) push(match[1])

  const page = (() => { try { return new URL(baseUrl).hostname } catch { return '' } })()
  ALT_PLAYER_ATTR.lastIndex = 0
  while ((match = ALT_PLAYER_ATTR.exec(text)) !== null) {
    const decoded = decodeMaybeBase64(match[1])
    if (!decoded) continue
    let abs
    try { abs = new URL(decodeEntities(decoded), baseUrl) } catch { continue }
    if (/\.(?:jpe?g|png|gif|webp|svg|css|js|woff2?)(?:\?|$)/i.test(abs.pathname)) continue
    if (abs.hostname === page && !/(embed|player|iframe|video|watch|play|source|ajax)/i.test(abs.pathname + abs.search)) continue
    push(abs.href)
  }
  return urls.slice(0, 24)
}

/**
 * Single-pass document parser: calls `discoverSources()` ONCE and derives
 * candidates, iframes, embeds, oembeds, subtitles, metadata, POST AJAX triggers,
 * and sibling episode links without redundant HTML rescans.
 */
function parseDocument(html, baseUrl) {
  const structured = discoverSources(html, baseUrl)
  const iframes = collectIframes(html, baseUrl, structured)
  const declared = declaredMediaOf(html, baseUrl, structured)
  const embeds = [...new Set([...iframes, ...declared].filter((u) => EMBED_HOST.test(u)))]
  const { candidates } = collectFromText(html, baseUrl, structured)
  const subtitles = collectTextTracks(html, baseUrl)
  return {
    structured,
    candidates,
    iframes,
    embeds,
    oembeds: structured.oembeds || [],
    subtitles,
    title: pageTitleOf(html),
    thumbnail: pageImageOf(html),
    expectedDuration: pageDurationOf(html),
    postAjaxCalls: collectPostPlayerCalls(html, baseUrl),
    episodes: collectEpisodeLinks(html, baseUrl),
  }
}

async function staticScan(
  pageUrl,
  { maxDepth = 4, maxFetches = 24, onProgress = null, proxy = '', browserCookieJar = null, signal = null } = {}
) {
  const candidates = []
  const subtitles = []
  let title = ''
  let failure = null
  let accessRequired = false
  let challengeRequired = false
  let thumbnail = ''
  let expectedDuration = null
  const embeds = new Set()
  const frames = []
  let fetches = 0
  const visited = new Set()
  let queue = [{ url: pageUrl, referer: '', depth: 0, kind: 'page' }]

  while (queue.length && fetches < maxFetches && !signal?.aborted) {
    const batch = []
    const documents = queue.filter((job) => job.kind === 'page')
    const pending = documents.length ? documents : queue
    const deferred = documents.length ? queue.filter((job) => job.kind !== 'page') : []
    for (const job of pending) {
      if (fetches + batch.length >= maxFetches) break
      const visitKey = job.method === 'POST' ? `POST:${job.url}:${job.body}` : job.url
      if (visited.has(visitKey)) continue
      visited.add(visitKey)
      batch.push(job)
    }
    fetches += batch.length

    const fetched = await Promise.all(
      batch.map(async (job) => ({
        job,
        ...(await fetchText(job.url, job.referer, {
          json: job.kind === 'api',
          method: job.method || 'GET',
          body: job.body || null,
          contentType: job.contentType || null,
          proxy,
          cookieFile: browserCookieJar,
          signal,
        })),
      }))
    )

    const next = deferred
    for (const { job, text, finalUrl, status, error, errorCode, contentType, headers } of fetched) {
      if (job.url === pageUrl && job.method !== 'POST') {
        const evidence = accessEvidence(status, text, headers)
        failure = error ? { message: error, code: errorCode } : status >= 400 || evidence.networkBlocked ? { status, errorKind: evidence.errorKind } : null
        accessRequired = evidence.accessRequired
        challengeRequired = evidence.challengeRequired
      }
      if (status < 400 && (/^\s*#EXTM3U/.test(text || '') || /<(?:[\w.-]+:)?MPD(?:\s|>)/i.test((text || '').slice(0, 1000)) || /^(?:video|audio)\//i.test(contentType || ''))) {
        candidates.push({ url: finalUrl, kind: /^\s*#EXTM3U/.test(text || '') ? 'hls' : /MPD/.test((text || '').slice(0, 1000)) ? 'dash' : 'file', referer: job.referer || pageUrl, cookieFile: browserCookieJar, via: 'content' })
        continue
      }
      if (!text || status >= 400) continue

      // Single-pass parse avoids calling discoverSources 3–4 times per document.
      const parsed = parseDocument(text, finalUrl)

      if (job.kind === 'page') {
        if (!title) title = parsed.title
        if (!thumbnail) thumbnail = parsed.thumbnail
        if (!expectedDuration) expectedDuration = parsed.expectedDuration
      }

      for (const u of parsed.embeds) embeds.add(u)
      subtitles.push(...parsed.subtitles)
      if (parsed.candidates.length && onProgress) {
        onProgress(`${parsed.candidates.length} olası akış bulundu, doğrulanıyor`)
      }
      candidates.push(...parsed.candidates.map((c) => ({ ...c, cookieFile: browserCookieJar })))

      if (job.kind === 'page' && maxFetches > 1 && parsed.oembeds.length) {
        let host = ''
        try { host = new URL(finalUrl).hostname } catch {}
        for (const oembedUrl of parsed.oembeds.slice(0, 2)) {
          try {
            const oh = new URL(oembedUrl).hostname
            if ((host && (oh === host || oh.endsWith(`.${host}`))) || EMBED_HOST.test(oembedUrl)) {
              next.push({ url: oembedUrl, referer: finalUrl, depth: job.depth, kind: 'api' })
            }
          } catch {}
        }
      }

      if (job.kind === 'page') {
        const refresh = metaRefreshOf(text, finalUrl)
        if (refresh && job.depth < maxDepth) {
          next.push({ url: refresh, referer: finalUrl, depth: job.depth + 1, kind: 'page' })
        }
        if (job.depth < maxDepth) {
          for (const frame of parsed.iframes) {
            if (!/recaptcha|about:blank/i.test(frame)) frames.push({ url: frame, referer: finalUrl, depth: job.depth + 1 })
            next.push({ url: frame, referer: finalUrl, depth: job.depth + 1, kind: 'page' })
          }
        }
        for (const script of collectScripts(text, documentBaseOf(text, finalUrl)).slice(0, 5)) {
          next.push({ url: script, referer: finalUrl, depth: job.depth, kind: 'script' })
        }
        if (maxFetches > 1 && parsed.postAjaxCalls.length) {
          for (const call of parsed.postAjaxCalls) {
            next.push({ url: call.url, method: 'POST', body: call.body, contentType: call.contentType, referer: finalUrl, depth: job.depth + 1, kind: 'api' })
          }
        }
      } else if (job.kind === 'api' && job.depth < maxDepth && parsed.iframes.length) {
        // POST/GET AJAX responses frequently return `{ embed_url: "..." }` or `<iframe src="...">`.
        for (const frame of parsed.iframes.slice(0, 4)) {
          if (!/recaptcha|about:blank/i.test(frame)) frames.push({ url: frame, referer: finalUrl, depth: job.depth + 1 })
          next.push({ url: frame, referer: finalUrl, depth: job.depth + 1, kind: 'page' })
        }
      }

      if (job.kind !== 'api') {
        for (const api of collectSourceApis(text, finalUrl).slice(0, 3)) {
          next.push({ url: api, referer: finalUrl, depth: job.depth, kind: 'api' })
        }
      }

      if (job.kind === 'script' && job.depth === 0) {
        for (const nested of collectScriptRefs(text, finalUrl).slice(0, 2)) {
          next.push({ url: nested, referer: finalUrl, depth: 1, kind: 'script' })
        }
      }
    }
    queue = next
  }

  if (!candidates.length && maxFetches > 1 && !signal?.aborted) {
    if (onProgress) onProgress('mobil sürüm deneniyor')
    const { text, finalUrl } = await fetchText(pageUrl, '', { userAgent: MOBILE_UA, proxy, cookieFile: browserCookieJar, signal })
    if (text) {
      const { candidates: mobile } = collectFromText(text, finalUrl)
      for (const candidate of mobile) candidates.push({ ...candidate, via: 'static-mobile', userAgent: MOBILE_UA, cookieFile: browserCookieJar })
      if (!expectedDuration) expectedDuration = pageDurationOf(text)
      for (const api of collectSourceApis(text, finalUrl).slice(0, 2)) {
        const answer = await fetchText(api, finalUrl, { json: true, proxy, cookieFile: browserCookieJar, signal })
        if (!answer.text) continue
        const { candidates: fromApi } = collectFromText(answer.text, answer.finalUrl)
        for (const candidate of fromApi) candidates.push({ ...candidate, via: 'static-mobile', userAgent: MOBILE_UA, cookieFile: browserCookieJar })
      }
    }
  }

  return {
    title,
    thumbnail,
    expectedDuration,
    failure,
    accessRequired,
    challengeRequired,
    embeds: [...embeds],
    frames,
    subtitles: mergeTextTracks(subtitles),
    candidates: dedupe(candidates).map((c) => ({ ...c, subtitles: mergeTextTracks(subtitles) })),
    engine: 'static',
  }
}

module.exports = {
  fetchText,
  parseDocument,
  declaredMediaOf,
  collectFromText,
  collectIframes,
  collectScripts,
  collectScriptRefs,
  collectSourceApis,
  collectPostPlayerCalls,
  collectEpisodeLinks,
  metaRefreshOf,
  pageTitleOf,
  pageImageOf,
  pageDurationOf,
  staticScan,
}
