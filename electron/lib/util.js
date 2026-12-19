'use strict'

const fs = require('fs')
const path = require('path')

let counter = 0

/** Short, collision-resistant id. Good enough for local state. */
function uid(prefix = 'x') {
  counter = (counter + 1) % 0xffff
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** Write via temp file + rename so a crash mid-write can't corrupt the state file. */
function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  try {
    fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(tmp, file)
  } finally { try { fs.rmSync(tmp, { force: true }) } catch {} }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

/** yt-dlp extractor keys we want to show with proper capitalisation. */
const EXTRACTOR_LABELS = {
  youtube: 'YouTube',
  soundcloud: 'SoundCloud',
  tiktok: 'TikTok',
  vimeo: 'Vimeo',
  twitter: 'X',
  x: 'X',
  instagram: 'Instagram',
  facebook: 'Facebook',
  reddit: 'Reddit',
  twitch: 'Twitch',
  dailymotion: 'Dailymotion',
  bilibili: 'BiliBili',
  vk: 'VK',
  bbc: 'BBC',
  ted: 'TED',
  npo: 'NPO',
  arte: 'ARTE',
  rai: 'RAI',
  trt: 'TRT',
}

function prettyExtractor(key) {
  // Keys arrive in several shapes for the same site: 'Youtube', 'youtube:tab',
  // 'YoutubeTab', 'SoundcloudSet'. Match on the leading site name.
  const head = String(key).split(/[:.]/)[0].toLowerCase()
  if (EXTRACTOR_LABELS[head]) return EXTRACTOR_LABELS[head]
  const prefix = Object.keys(EXTRACTOR_LABELS)
    .filter((k) => head.startsWith(k))
    .sort((a, b) => b.length - a.length)[0]
  if (prefix) return EXTRACTOR_LABELS[prefix]
  // Strip the boilerplate suffixes yt-dlp appends for listing pages.
  const base = head.replace(/(tab|playlist|channel|user|search|series|set|album)$/i, '') || head
  return base.charAt(0).toUpperCase() + base.slice(1)
}

/** Human label for where a piece of media came from. */
function siteLabel(url, extractorKey) {
  if (extractorKey && !/^generic$/i.test(extractorKey)) return prettyExtractor(extractorKey)
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return 'bilinmeyen kaynak'
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function isProbablyUrl(text) {
  if (typeof text !== 'string') return false
  const t = text.trim()
  if (!t || /\s/.test(t)) return false
  return /^https?:\/\/[^\s]+\.[^\s]+/i.test(t)
}

/** Accepts a blob of text and returns every http(s) URL in it, de-duplicated. */
function extractUrls(text) {
  if (typeof text !== 'string') return []
  const found = text.match(/https?:\/\/[^\s"'<>)\]]+/gi) || []
  const seen = new Set()
  const out = []
  for (const raw of found) {
    const url = raw.replace(/[.,;]+$/, '')
    if (seen.has(url)) continue
    seen.add(url)
    out.push(url)
  }
  return out
}

function num(v) {
  if (v === null || v === undefined) return null
  if (v === 'NA' || v === 'none' || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n))
}

/**
 * A number from a setting, with a fallback that survives both missing values and
 * garbage — and keeps a deliberate 0.
 *
 * `Number(x) ?? fallback` looks right and is not: `??` only catches null and
 * undefined, so NaN sails through and every later comparison silently turns
 * false. `Number(x) || fallback` has the opposite fault, throwing away a real 0
 * that the user chose.
 */
function settingNumber(value, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return clamp(n, min, max)
}

function fileSizeOf(p) {
  try {
    return fs.statSync(p).size
  } catch {
    return null
  }
}

/**
 * yt-dlp flags for a stream our own resolver found: without the page's Referer,
 * User-Agent and cookies most CDNs answer 403.
 */
function resolvedArgs(resolved, targetUrl = null) {
  if (!resolved) return []
  const args = []
  if (resolved.userAgent) args.push('--user-agent', resolved.userAgent)
  if (resolved.referer) args.push('--referer', resolved.referer)
  if (resolved.origin) args.push('--add-header', `Origin:${resolved.origin}`)
  try {
    const { getStreamHeaders } = require('./mediainfo')
    const extra = getStreamHeaders?.(targetUrl || resolved.pageUrl) || {}
    for (const [k, v] of Object.entries(extra)) {
      if (!/[\r\n\u0000]/.test(k) && !/[\r\n\u0000]/.test(v)) args.push('--add-header', `${k}:${v}`)
    }
  } catch { /* mediainfo unavailable */ }
  if (resolved.cookieFile) {
    try {
      if (fs.existsSync(resolved.cookieFile)) args.push('--cookies', resolved.cookieFile)
    } catch {
      /* jar went away */
    }
  }
  return args
}

/** Filesystem-safe filename from a page title. */
function safeName(text, max = 120) {
  const clean = String(text || '')
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, max)
    .trim()
  return clean || 'video'
}

module.exports = {
  uid,
  atomicWrite,
  resolvedArgs,
  safeName,
  readJson,
  siteLabel,
  hostOf,
  isProbablyUrl,
  extractUrls,
  num,
  clamp,
  settingNumber,
  fileSizeOf,
}
