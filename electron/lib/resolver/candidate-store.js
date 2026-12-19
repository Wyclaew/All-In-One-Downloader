'use strict'

const { activeBlocker } = require('./context')
const { isHttp, kindOf, UA } = require('./decoders')
const { describeStream, applyPlayerMetadata, estimateVariantSizes, rememberStreamHeaders } = require('../mediainfo')
const { sourceKind } = require('../source-discovery')
const { hostOf } = require('../util')

function rank(candidate) {
  const url = candidate.url.toLowerCase()
  if (candidate.kind === 'hls') return /master|playlist|index/.test(url) ? 100 : 90
  if (candidate.kind === 'dash') return 88
  if (candidate.kind === 'file') return /\.mp4(\?|#|$)/.test(url) ? 70 : 60
  if (candidate.kind === 'unknown') return 30
  return 5
}

function dedupe(candidates) {
  const seen = new Set()
  const out = []
  for (const c of [...candidates].sort((a, b) => rank(b) - rank(a))) {
    const key = c.url.split('#')[0]
    if (seen.has(key)) continue
    seen.add(key)
    out.push(c)
  }
  return out
}

async function verifyCandidates(candidates, { limit = 16, concurrency = 3, proxy = '', signal = null, onRejected = null } = {}) {
  const shortlist = candidates.slice(0, limit)
  const keep = []
  let cursor = 0

  async function worker() {
    while (cursor < shortlist.length && !signal?.aborted) {
      const candidate = shortlist[cursor++]
      if (candidate.info && (candidate.info.playable || candidate.info.drm)) {
        keep.push(candidate)
        continue
      }
      const resolved = {
        referer: candidate.referer,
        origin: candidate.origin,
        userAgent: candidate.userAgent || UA,
        cookieFile: candidate.cookieFile || null,
        kind: candidate.kind,
        proxy,
        signal,
      }
      try {
        const info = await describeStream(candidate.url, resolved)
        if (info.playable) {
          keep.push({ ...candidate, kind: info.kind || candidate.kind, info })
        } else if (info.drm) {
          keep.push({ ...candidate, info })
        } else {
          onRejected?.(info)
        }
      } catch { /* extension alone is not proof of a playable source */ }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, shortlist.length) }, worker))
  return dedupe(keep)
}

function dropVariantDuplicates(candidates) {
  const children = new Set()
  for (const c of candidates) {
    for (const track of [...(c.info?.audioTracks || []), ...(c.info?.subtitles || []), ...(c.subtitles || [])]) {
      if (track.url) children.add(track.url.split('#')[0])
    }
    for (const variant of (c.info && c.info.variants) || []) {
      if (variant.url) children.add(variant.url.split('#')[0])
    }
  }
  if (!children.size) return candidates
  const kept = candidates.filter((c) => !children.has(c.url.split('#')[0]))
  return kept.length ? kept : candidates
}

function dropShortStreams(candidates, minSeconds, expected = null) {
  const timed = candidates.filter((c) => c.info && c.info.duration)
  if (!timed.length) return { kept: candidates, dropped: 0 }

  let floor
  if (expected && expected > 0) {
    floor = expected * 0.5
  } else {
    const longest = Math.max(...timed.map((c) => c.info.duration))
    if (longest < minSeconds) return { kept: candidates, dropped: 0 }
    floor = Math.max(minSeconds / 2, longest * 0.25)
  }

  const kept = candidates.filter(
    (c) =>
      c.info?.drm ||
      (c.info?.live && c.info?.playable) ||
      (!c.info?.duration && c.info?.playable) ||
      (c.info?.duration && c.info.duration >= floor)
  )

  if (!kept.length && !expected) return { kept: candidates, dropped: 0 }

  if (expected) {
    kept.sort(
      (a, b) =>
        (a.info?.duration ? Math.abs(a.info.duration - expected) : Infinity) -
        (b.info?.duration ? Math.abs(b.info.duration - expected) : Infinity)
    )
  }
  return { kept, dropped: candidates.length - kept.length }
}

/**
 * Pure, unit-testable candidate collector & measurement state machine used by browserScan.
 */
function createCandidateStore({
  pageUrl,
  expectedDuration = null,
  minStreamSeconds = 120,
  assisted = false,
  proxy = '',
  signal = null,
  browserUa = UA,
  blocker = activeBlocker(),
  measureStream = describeStream,
  getCookies = async () => null,
  onNote = () => {},
  onScheduleFinish = () => {},
  onSettle = () => {},
} = {}) {
  const featureFloor =
    expectedDuration && expectedDuration > 0
      ? Math.max(minStreamSeconds, expectedDuration * 0.5)
      : minStreamSeconds

  const hits = new Map()
  const requestContexts = new Map()
  const runtimeByUrl = new Map()
  const runtimeByFrame = new Map()
  const skipped = new Set()
  const segments = new Set()
  const measuring = new Set()
  const measurementWaiters = []
  let measurementSlots = 0
  let adCount = 0
  let encrypted = false
  let scriptDuration = null
  let title = ''
  let closed = false

  function runtimeMetadataFor(hit) {
    const direct = runtimeByUrl.get(hit.url.split('#')[0])
    if (direct) return direct
    const metadata = runtimeByFrame.get(hit.referer)
    if (!metadata || !['hls', 'dash'].includes(hit.kind)) return null
    const all = [...hits.values()]
    const children = new Set(all.flatMap((h) => (h.info?.variants || []).map((v) => v.url).filter(Boolean)))
    const sameFrame = all.filter((h) => h.referer === hit.referer && !h.invalid && ['hls', 'dash'].includes(h.kind) && !children.has(h.url))
    return sameFrame.length === 1 && sameFrame[0] === hit ? metadata : null
  }

  function applyRuntimeMetadata(hit) {
    if (!hit.info) return
    try {
      applyPlayerMetadata(hit.info, runtimeMetadataFor(hit))
      if (hit.info.sizes || hit.info.variants) estimateVariantSizes(hit.info)
    } catch { /* partial info shape */ }
  }

  function measure(hit) {
    const resolved = {
      referer: hit.referer,
      origin: hit.origin,
      userAgent: hit.userAgent || browserUa,
      kind: hit.kind,
      signal,
      proxy,
    }
    const pending = (async () => {
      if (measurementSlots >= 4) await new Promise((resume) => measurementWaiters.push(resume))
      else measurementSlots += 1
      try {
        if (closed || signal?.aborted) return { playable: false }
        const cookieFile = await getCookies()
        if (cookieFile) resolved.cookieFile = cookieFile
        resolved.playerMetadata = runtimeMetadataFor(hit)
        return await measureStream(hit.url, resolved)
      } finally {
        const resume = measurementWaiters.shift()
        if (resume) resume()
        else measurementSlots -= 1
      }
    })()
    const tracked = pending
      .then((info) => {
        hit.info = info
        if (info?.kind) hit.kind = info.kind
        applyRuntimeMetadata(hit)
        if (info?.drm) encrypted = true
        if (!info?.playable && !info?.drm) { hit.invalid = true; return }
        if (closed) return

        if (
          expectedDuration &&
          info.duration &&
          Math.abs(info.duration - expectedDuration) <= Math.max(30, expectedDuration * 0.15)
        ) {
          onNote('sayfanın bildirdiği süreyle eşleşti')
          onScheduleFinish(400)
          return
        }
        const floor = scriptDuration ? Math.max(featureFloor, scriptDuration * 0.5) : featureFloor
        if (info.duration && info.duration >= Math.max(floor, minStreamSeconds)) {
          onScheduleFinish(1500)
          return
        }
        if (floor > 0 && info.duration && info.duration < floor && expectedDuration) {
          if (assisted && info.duration >= 15) {
            onSettle()
            return
          }
          hit.short = true
          adCount += 1
          onNote(`${Math.round(info.duration)} sn'lik akış — sayfa ${Math.round(expectedDuration)} sn diyor, bu reklam. Video bekleniyor`)
          return
        }
        if (info.duration && info.duration < minStreamSeconds && !expectedDuration) {
          if (assisted && info.duration >= 15) { onSettle(); return }
          hit.tentativeShort = true
          return
        }
        onSettle()
      })
      .catch(() => onSettle())
    measuring.add(tracked)
    tracked.finally(() => measuring.delete(tracked)).catch(() => {})
  }

  function record(url, referer, why, declaredKind = null) {
    if (closed || !isHttp(url) || blocker.shouldBlock(url)) return
    const qKind = sourceKind(url)
    const kind = ['hls', 'dash', 'file'].includes(declaredKind) ? declaredKind : kindOf(url) !== 'unknown' ? kindOf(url) : qKind
    if (kind === 'unknown' && why !== 'content-type') return
    if (kind === 'segment') {
      if (segments.size < 8) segments.add(url)
      return
    }
    const key = url.split('#')[0]
    if (skipped.has(key)) return
    if (hits.has(key)) {
      const hit = hits.get(key)
      if (hit.kind === 'unknown' && ['hls', 'dash', 'file'].includes(kind)) { hit.kind = kind; hit.needsCheck = false }
      if (hit.invalid && why === 'content-type') { hit.invalid = false; measure(hit) }
      return
    }
    if (hits.size >= 80) return

    if (blocker.isAdMedia(url)) {
      skipped.add(key)
      adCount += 1
      onNote(`reklam akışı atlandı (${hostOf(url) || 'reklam ağı'}) — video bekleniyor`)
      return
    }

    const captured = requestContexts.get(key) || {}
    if (captured.extraHeaders && Object.keys(captured.extraHeaders).length) {
      rememberStreamHeaders?.(url, captured.extraHeaders)
    }
    const hit = {
      url,
      kind,
      needsCheck: kind === 'unknown',
      referer: captured.referer || referer || pageUrl,
      origin: captured.origin || '',
      userAgent: captured.userAgent || browserUa,
      via: 'browser',
      info: null,
      short: false,
    }
    hits.set(key, hit)
    onNote(`akış yakalandı: ${hostOf(url) || 'kaynak'}`)
    measure(hit)
  }

  function takeOffer(item, referer) {
    if (typeof item === 'string') return record(item, referer, 'content-type')
    if (!item || typeof item !== 'object') return
    if (item.from === 'media-element' && item.playerMetadata && typeof item.playerMetadata === 'object') {
      const metadata = item.playerMetadata
      if (isHttp(item.url) && (runtimeByUrl.size < 160 || runtimeByUrl.has(item.url.split('#')[0]))) runtimeByUrl.set(item.url.split('#')[0], metadata)
      else if (typeof metadata.src === 'string' && metadata.src.startsWith('blob:') && (runtimeByFrame.size < 40 || runtimeByFrame.has(referer))) runtimeByFrame.set(referer, metadata)
      for (const hit of hits.values()) applyRuntimeMetadata(hit)
    }
    if (typeof item.title === 'string' && item.title.trim() && !title) title = item.title.trim().slice(0, 300)
    if (typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration > 0 && !scriptDuration) scriptDuration = item.duration
    if (typeof item.note === 'string' && item.note) onNote(item.note)
    if (item.drm === true) encrypted = true
    if (typeof item.url === 'string') record(item.url, referer, 'content-type', item.kind)
  }

  function setRequestContext(url, ctx) {
    if (requestContexts.size < 1600) requestContexts.set(String(url).split('#')[0], ctx)
  }

  function markInvalid(url) {
    const hit = hits.get(String(url).split('#')[0])
    if (hit) hit.invalid = true
  }

  function addSegment(url) {
    if (segments.size < 8) segments.add(url)
  }

  function hasHealthyHit() {
    return [...hits.values()].some((h) => h.info?.playable && !h.short && !h.invalid)
  }

  function isStuckOnAds() {
    return adCount > 0 && ![...hits.values()].some((h) => !h.short)
  }

  async function waitMeasurements(graceMs = 5000) {
    if (!measuring.size) return
    await Promise.race([
      Promise.allSettled([...measuring]),
      new Promise((r) => setTimeout(r, graceMs)),
    ])
  }

  function finalize() {
    closed = true
    const all = [...hits.values()]
    let keepers = all.filter((h) => !h.short && !h.invalid && (h.info?.playable || h.info?.drm))
    if (keepers.some((h) => !h.tentativeShort)) keepers = keepers.filter((h) => !h.tentativeShort)
    return {
      all,
      keepers,
      segments: [...segments],
      adCount,
      encrypted,
      title,
      shortOnly: keepers.length === 0 && all.some((h) => h.short),
      shortest: all.length
        ? Math.min(...all.filter((h) => h.info && h.info.duration).map((h) => h.info.duration), Infinity)
        : Infinity,
    }
  }

  return {
    hits,
    measuring,
    segments,
    record,
    takeOffer,
    setRequestContext,
    markInvalid,
    addSegment,
    hasHealthyHit,
    isStuckOnAds,
    waitMeasurements,
    finalize,
    close: () => { closed = true },
    getTitle: () => title,
    setTitle: (v) => { if (!title && v) title = v },
    getAdCount: () => adCount,
  }
}

module.exports = {
  rank,
  dedupe,
  verifyCandidates,
  dropVariantDuplicates,
  dropShortStreams,
  createCandidateStore,
}
