'use strict'

// Pure-data text decoders, URL classifiers, and metadata parsers.
// No eval, Function, or vm execution.

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36'

const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'

const MANIFEST_EXT = /\.(m3u8|mpd)(\?|#|$)/i
const FILE_EXT = /\.(mp4|webm|m4v|mkv|mov|flv|mp3|m4a|ogg|opus|wav)(\?|#|$)/i
const SEGMENT_EXT = /\.(ts|m4s|aac|init)(\?|#|$)/i
const NON_MEDIA_EXT =
  /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico|css|js|mjs|json|xml|txt|html?|php|woff2?|ttf|eot|pdf|zip|vtt|srt)(\?|#|$)/i
const MEDIA_URL_RE =
  /https?:\/\/[^\s"'`<>()\\]{8,}?\.(?:m3u8|mpd|mp4|webm|m4v|mkv|mov|flv|mp3|m4a)(?:\?[^\s"'`<>()\\]*)?/gi
const CONTENT_TYPE_MEDIA =
  /(application\/(?:vnd\.apple\.mpegurl|x-mpegurl|dash\+xml)|video\/(?:mp4|webm|x-matroska)|audio\/(?:mp4|mpeg|webm))/i
const JSON_PLAYER_HINT = /(config|playlist|manifest|sources?|player|media|stream|video|episode|watch)/i

function isHttp(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url)
}

function normaliseText(text) {
  return String(text)
    .replace(/\\\//g, '/')
    .replace(/\\u002F/gi, '/')
    .replace(/\\x2F/gi, '/')
}

function kindOf(url) {
  if (MANIFEST_EXT.test(url)) return /\.mpd(\?|#|$)/i.test(url) ? 'dash' : 'hls'
  if (FILE_EXT.test(url)) return 'file'
  if (SEGMENT_EXT.test(url)) return 'segment'
  return 'unknown'
}

function originOf(url) {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}

function decodeEntities(text) {
  return String(text)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

function encodeBase(value, radix) {
  const digit = (n) => (n > 35 ? String.fromCharCode(n + 29) : n.toString(36))
  let out = ''
  let n = value
  do {
    out = digit(n % radix) + out
    n = Math.floor(n / radix)
  } while (n > 0)
  return out
}

/**
 * Reverse `eval(function(p,a,c,k,e,d){...}('payload',radix,count,'a|b|c'.split('|'),0,{}))`
 * without executing JavaScript. Returns unpacked source, or ''.
 */
function unpackPacked(input) {
  const source = String(input || '').slice(0, 3 * 1024 * 1024)
  const results = []
  let total = 0, attempts = 0
  const quoted = (start) => {
    const quote = source[start]
    if (quote !== "'" && quote !== '"') return null
    let value = ''
    for (let i = start + 1; i < source.length && i - start <= 1024 * 1024; i += 1) {
      let char = source[i]
      if (char === quote) return { value, end: i + 1 }
      if (char === '\\') {
        char = source[++i]
        if (char === undefined) return null
        const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' }
        if (char === 'x' || char === 'u') {
          const length = char === 'x' ? 2 : 4, hex = source.slice(i + 1, i + 1 + length)
          if (!new RegExp('^[0-9a-f]{' + length + '}$', 'i').test(hex)) return null
          value += String.fromCharCode(parseInt(hex, 16)); i += length; continue
        }
        if (char === '\n') continue
        if (char === '\r') { if (source[i + 1] === '\n') i += 1; continue }
        value += escapes[char] ?? char
      } else value += char
    }
    return null
  }
  const prefix = /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)\s*\{/g
  let match
  while (attempts < 8 && (match = prefix.exec(source))) {
    attempts += 1
    const call = source.slice(prefix.lastIndex, prefix.lastIndex + 8192).match(/\}\s*\(\s*(['"])/)
    if (!call) continue
    const payload = quoted(prefix.lastIndex + call.index + call[0].length - 1)
    if (!payload) continue
    const numbers = source.slice(payload.end, payload.end + 96).match(/^\s*,\s*(\d{1,3})\s*,\s*(\d{1,6})\s*,\s*/)
    if (!numbers) continue
    const radix = Number(numbers[1]), count = Number(numbers[2])
    if (radix < 2 || radix > 62 || count > 20000) continue
    const dictionary = quoted(payload.end + numbers[0].length)
    if (!dictionary || !/^\s*\.\s*split\s*\(\s*(['"])\|\1\s*\)/.test(source.slice(dictionary.end, dictionary.end + 64))) continue
    const words = dictionary.value.split('|')
    if (count > words.length) continue
    const tokens = new Map()
    for (let i = 0; i < count; i += 1) if (words[i]) tokens.set(encodeBase(i, radix), words[i])
    let size = payload.value.length, oversized = false
    const unpacked = payload.value.replace(/\b[0-9a-zA-Z]+\b/g, (token) => {
      const word = tokens.get(token)
      if (!word) return token
      const next = size + word.length - token.length
      if (next + total > 3 * 1024 * 1024) { oversized = true; return token }
      size = next; return word
    })
    if (!oversized && size + total <= 3 * 1024 * 1024) { results.push(unpacked); total += size + 1 }
  }
  return results.join('\n')
}

function decodeBase64Blobs(text) {
  const out = []
  const re = /["'`]([A-Za-z0-9+/=]{40,})["'`]/g
  let match
  while ((match = re.exec(text)) !== null) {
    try {
      const decoded = Buffer.from(match[1], 'base64').toString('utf8')
      if (/https?:\/\//i.test(decoded)) out.push(decoded)
    } catch { /* not base64 */ }
  }
  return out.join('\n')
}

function decodeHexEscapes(text) {
  if (!/\\x[0-9a-f]{2}/i.test(text)) return ''
  return text.replace(/(?:\\x[0-9a-fA-F]{2})+/g, (run) =>
    run.split('\\x').filter(Boolean).map((h) => String.fromCharCode(parseInt(h, 16))).join('')
  )
}

function decodeReversed(text) {
  if (!/\/\/:s?ptth/.test(text)) return ''
  const out = []
  const re = /(?:^|[^\w\-./:%?=&#])([\w\-./:%?=&#]{1,16000}\/\/:s?ptth)(?=$|[^\w\-./:%?=&#])/g
  let match
  while ((match = re.exec(text)) !== null) {
    const forward = match[1].split('').reverse().join('')
    if (isHttp(forward)) out.push(forward)
  }
  return out.join('\n')
}

function decodeCharCodes(text) {
  if (!/fromCharCode\s*\(/i.test(text)) return ''
  const out = []
  const re = /fromCharCode\s*\(([\d\s,]{12,})\)/gi
  let match
  while ((match = re.exec(text)) !== null) {
    const decoded = match[1]
      .split(',')
      .map((n) => Number(n.trim()))
      .filter((n) => Number.isFinite(n) && n > 0 && n < 0x10000)
      .map((n) => String.fromCharCode(n))
      .join('')
    if (/https?:\/\//i.test(decoded)) out.push(decoded)
  }
  return out.join('\n')
}

function decodePercentEscapes(text) {
  if (!/%[0-9a-f]{2}/i.test(text)) return ''
  return text.replace(/(?:%[0-9a-fA-F]{2}){3,}/g, (run) => {
    try { return decodeURIComponent(run) } catch { return run }
  })
}

function decodeMaybeBase64(value) {
  const v = String(value).trim()
  if (/^https?:\/\//i.test(v) || v.startsWith('//')) return v
  if (/^[A-Za-z0-9+/_-]{16,}={0,2}$/.test(v)) {
    try {
      const decoded = Buffer.from(v.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
      if (/^https?:\/\/[^\s"'<>]+$/i.test(decoded.trim())) return decoded.trim()
      const inner = decoded.match(/<iframe[^>]+src=["']([^"']+)["']/i)
      if (inner) return inner[1]
    } catch { /* not base64 */ }
  }
  return null
}

function parseDurationValue(raw) {
  const text = String(raw || '').trim()
  if (/^\d+(\.\d+)?$/.test(text)) {
    const n = Number(text)
    return n > 0 ? Math.round(n) : null
  }
  const m = text.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/i)
  if (!m) return null
  const total =
    (Number(m[1]) || 0) * 86400 +
    (Number(m[2]) || 0) * 3600 +
    (Number(m[3]) || 0) * 60 +
    (Number(m[4]) || 0)
  return total > 0 ? Math.round(total) : null
}

function cleanTitle(title, host) {
  let out = decodeEntities(String(title || '')).replace(/\s+/g, ' ').trim()
  if (!out) return ''
  const site = String(host || '').replace(/^www\./, '').split('.')[0]
  if (site) {
    const escaped = site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`\\s*[-–—|·:]\\s*${escaped}.*$`, 'i'), '')
  }
  out = out
    .replace(/\s*[-–—|]\s*(?:izle|full hd izle|hd izle|watch online|online|free|full movie)\s*$/i, '')
    .replace(/^\s*(?:watch|izle)\s+/i, '')
    .replace(/\s+(?:full hd online|full hd|online izle|izle)\s*$/i, '')
    .trim()
  return out || decodeEntities(String(title || '')).trim()
}

module.exports = {
  UA,
  MOBILE_UA,
  MANIFEST_EXT,
  FILE_EXT,
  SEGMENT_EXT,
  NON_MEDIA_EXT,
  MEDIA_URL_RE,
  CONTENT_TYPE_MEDIA,
  JSON_PLAYER_HINT,
  isHttp,
  normaliseText,
  kindOf,
  originOf,
  decodeEntities,
  unpackPacked,
  decodeBase64Blobs,
  decodeHexEscapes,
  decodeReversed,
  decodeCharCodes,
  decodePercentEscapes,
  decodeMaybeBase64,
  parseDurationValue,
  cleanTitle,
}
