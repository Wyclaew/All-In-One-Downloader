'use strict'

const { withRules } = require('./context')
const { createOutcome } = require('./contracts')
const { UA, isHttp, kindOf, cleanTitle } = require('./decoders')
const { EMBED_HOST, NATIVE_EMBED_HOST, usablePlayerFrame } = require('./embeds')
const { verifyCandidates, dropVariantDuplicates, dropShortStreams } = require('./candidate-store')
const { rememberHostSessionCookie } = require('./browser-session')
const { staticScan } = require('./static-engine')
const { browserScan } = require('./browser-engine')
const { mergeTextTracks } = require('../text-tracks')
const cookieFiles = require('../cookie-files')
const { hostOf } = require('../util')

async function resolvePageImpl(
  pageUrl,
  {
    onProgress = null,
    timeoutMs = 45000,
    staticOnly = false,
    browserCookieJar = null,
    minStreamSeconds = 120,
    preferEngine = null,
    proxy = '',
    useUserScripts = true,
    signal = null,
    preferredAudioLanguage = 'en',
    onEarlyEmbeds = null,
  } = {}
) {
  if (!isHttp(pageUrl) || signal?.aborted) return createOutcome({ engine: 'none', userAgent: UA })
  const startedAt = Date.now()
  const evidence = { accessRequired: false, challengeRequired: false, failure: null }
  const verification = {
    proxy,
    signal,
    onRejected: (info) => {
      evidence.accessRequired ||= !!info.accessRequired
      evidence.challengeRequired ||= !!info.challengeRequired
      if (!evidence.failure && info.status >= 400) evidence.failure = { status: info.status }
    },
  }

  if (['hls', 'dash', 'file'].includes(kindOf(pageUrl))) {
    const candidates = await verifyCandidates([{ url: pageUrl, kind: kindOf(pageUrl), referer: pageUrl, cookieFile: browserCookieJar }], verification)
    return createOutcome({ title: '', candidates, engine: 'static', userAgent: UA, ...evidence })
  }

  const skipStatic = preferEngine === 'browser'
  if (onProgress) {
    onProgress(skipStatic ? 'bu site için oynatıcı taraması' : 'sayfa ve oynatıcı kodları taranıyor')
  }

  const staticController = new AbortController()
  const staticSignal = signal ? AbortSignal.any([signal, staticController.signal]) : staticController.signal
  let staticTimedOut = false
  const staticTimer = setTimeout(() => { staticTimedOut = true; staticController.abort() }, Math.max(2000, Math.min(15000, timeoutMs * 0.35)))
  let fast
  try {
    fast = skipStatic
      ? await staticScan(pageUrl, { maxFetches: 8, maxDepth: 2, proxy, browserCookieJar, signal: staticSignal })
      : await staticScan(pageUrl, { onProgress, proxy, browserCookieJar, signal: staticSignal })
  } finally {
    clearTimeout(staticTimer)
  }
  if (staticTimedOut && /ABORT/i.test(fast.failure?.code || '')) fast.failure = null
  if (signal?.aborted) return createOutcome({ ...fast, candidates: [], userAgent: UA })
  if (fast.expectedDuration && onProgress) {
    onProgress(`sayfa videoyu ${Math.round(fast.expectedDuration / 60)} dk diye bildiriyor`)
  }

  const embeds = fast.embeds || []

  if (fast.candidates.length) {
    const verified = dropVariantDuplicates(await verifyCandidates(fast.candidates, verification))
    const { kept, dropped } = dropShortStreams(verified, minStreamSeconds, fast.expectedDuration)
    if (kept.length) {
      if (dropped && onProgress) onProgress(`${dropped} kısa akış (reklam) atlandı`)
      return createOutcome({
        ...fast,
        title: cleanTitle(fast.title, hostOf(pageUrl)),
        candidates: kept,
        adsSkipped: dropped,
        embeds,
        userAgent: UA,
      })
    }
  }

  if (staticOnly) {
    return createOutcome({
      ...fast,
      accessRequired: fast.accessRequired || evidence.accessRequired,
      challengeRequired: fast.challengeRequired || evidence.challengeRequired,
      failure: fast.failure || evidence.failure,
      title: cleanTitle(fast.title, hostOf(pageUrl)),
      candidates: [],
      embeds,
      userAgent: UA,
    })
  }

  // Fast-path: hand high-confidence yt-dlp-native embeds off before launching Chromium.
  if (typeof onEarlyEmbeds === 'function' && !signal?.aborted) {
    const nativeEmbeds = embeds.filter((u) => NATIVE_EMBED_HOST.test(u))
    if (nativeEmbeds.length) {
      const handled = await onEarlyEmbeds(nativeEmbeds).catch(() => false)
      if (handled) {
        return createOutcome({
          ...fast,
          earlyEmbedHandled: true,
          title: cleanTitle(fast.title, hostOf(pageUrl)),
          candidates: [],
          embeds,
          userAgent: UA,
        })
      }
    }
  }

  if (onProgress) onProgress('oynatıcı görünmez tarayıcıda çalıştırılıyor')
  const frameMap = new Map((fast.frames || []).map((f) => [f.url, f]))
  const frameOrder = (a, b) => {
    const score = (frame) => (/embed|player|watch|video|stream/i.test(frame.url) ? 10 : 0)
    return score(b) - score(a) || b.depth - a.depth
  }
  const nestedFrames = [...frameMap.values()].filter((frame) => usablePlayerFrame(frame.url)).sort(frameOrder).slice(0, 4)
  const first = nestedFrames.find(
    (f) => !EMBED_HOST.test(f.url) && (f.depth >= 2 || /\/(?:embed|player)(?:\/|[?#])|\/(?:player|video)\.php(?:[?#]|$)/i.test(f.url))
  )
  const options = { onProgress, browserCookieJar, minStreamSeconds, expectedDuration: fast.expectedDuration, proxy, useUserScripts, signal, preferredAudioLanguage }

  let deep = await browserScan(first?.url || pageUrl, {
    ...options,
    referer: first?.referer,
    timeoutMs: nestedFrames.length ? Math.min(timeoutMs, 24000) : timeoutMs,
  })

  const attempted = new Set([first?.url || pageUrl])
  for (const frame of deep.frames || []) if (!frameMap.has(frame.url)) frameMap.set(frame.url, frame)
  const remaining = [...frameMap.values()].filter((frame) => usablePlayerFrame(frame.url)).sort(frameOrder)
  if (first) remaining.push({ url: pageUrl, referer: null, depth: 0 })

  let alternatives = 0
  for (
    let index = 0;
    !deep.candidates.length &&
    deep.failure?.errorKind !== 'network-blocked' &&
    index < remaining.length &&
    alternatives < 5 &&
    !signal?.aborted;
    index += 1
  ) {
    const frame = remaining[index]
    if (attempted.has(frame.url)) continue
    attempted.add(frame.url)
    alternatives += 1
    onProgress?.(`alternatif oynatıcı açılıyor: ${hostOf(frame.url)}`)
    const inner = await browserScan(frame.url, { ...options, referer: frame.referer, timeoutMs: Math.min(timeoutMs, 24000) })
    if (inner.candidates.length) deep = { ...inner, title: deep.title || inner.title }
    else {
      deep.failure ||= inner.failure
      deep.accessRequired ||= inner.accessRequired
      deep.challengeRequired ||= inner.challengeRequired
      deep.loadError ||= inner.loadError
    }
    for (const next of inner.frames || []) if (!attempted.has(next.url) && !remaining.some((f) => f.url === next.url)) remaining.push(next)
  }

  // Stage-2 deep CDP fallback: catches WebWorker, ServiceWorker, and opaque POST
  // manifest/JSON responses when normal browser discovery found nothing and no
  // human gate/auth/DRM/IP block was hit.
  const canTryCdp =
    !deep.candidates.length &&
    !signal?.aborted &&
    !deep.challengeRequired &&
    !fast.challengeRequired &&
    !deep.accessRequired &&
    !fast.accessRequired &&
    !deep.encrypted &&
    deep.failure?.errorKind !== 'network-blocked' &&
    Date.now() - startedAt < timeoutMs * 1.4
  if (canTryCdp) {
    onProgress?.('derin ağ gövde taraması deneniyor')
    const cdpResult = await browserScan(first?.url || pageUrl, {
      ...options,
      referer: first?.referer,
      timeoutMs: Math.min(12000, timeoutMs),
      deepCdp: true,
    })
    if (cdpResult.candidates.length) {
      deep = { ...cdpResult, title: deep.title || cdpResult.title }
    }
  }

  const verified = deep.candidates.length ? await verifyCandidates(deep.candidates, verification) : []
  const pool = dropVariantDuplicates(verified.length ? verified : deep.candidates)
  const { kept, dropped } = dropShortStreams(pool, minStreamSeconds, fast.expectedDuration)
  if (dropped && onProgress) onProgress(`${dropped} kısa akış (reklam) atlandı`)

  const allEmbeds = [...new Set([...embeds, ...[...frameMap.values()].map((f) => f.url).filter((u) => EMBED_HOST.test(u))])]

  return createOutcome({
    ...deep,
    failure: deep.failure || fast.failure || evidence.failure,
    accessRequired: fast.accessRequired || evidence.accessRequired || deep.accessRequired,
    challengeRequired: fast.challengeRequired || evidence.challengeRequired || deep.challengeRequired,
    candidates: kept.map((c) => ({
      ...c,
      subtitles: mergeTextTracks(c.subtitles || [], fast.subtitles || [], fast.candidates.flatMap((v) => v.subtitles || [])),
    })),
    adsSkipped: (deep.adsSkipped || 0) + dropped,
    title: cleanTitle(deep.title || fast.title, hostOf(pageUrl)),
    thumbnail: fast.thumbnail || '',
    embeds: allEmbeds,
    userAgent: deep.userAgent || UA,
  })
}

async function assistedCaptureImpl(
  pageUrl,
  {
    onProgress = null,
    browserCookieJar = null,
    minStreamSeconds = 120,
    timeoutMs = 300000,
    proxy = '',
    useUserScripts = true,
    signal = null,
    preferredAudioLanguage = 'en',
  } = {}
) {
  if (!isHttp(pageUrl)) return createOutcome({ engine: 'assisted', userAgent: UA })

  const metaSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(2500)]) : AbortSignal.timeout(2500)
  const meta = await staticScan(pageUrl, { maxFetches: 1, maxDepth: 0, proxy, browserCookieJar, signal: metaSignal }).catch(() => ({
    title: '',
    thumbnail: '',
    expectedDuration: null,
    embeds: [],
  }))

  const result = await browserScan(pageUrl, {
    assisted: true,
    timeoutMs,
    onProgress,
    browserCookieJar,
    minStreamSeconds,
    expectedDuration: meta.expectedDuration,
    proxy,
    useUserScripts,
    preferredAudioLanguage,
    signal,
  })

  const capturedCookie = result.candidates.find((c) => c.cookieFile)?.cookieFile || null
  if (capturedCookie) rememberHostSessionCookie(pageUrl, capturedCookie)

  const verified = result.candidates.length ? await verifyCandidates(result.candidates, { proxy, signal }) : []
  const pool = dropVariantDuplicates(verified.length ? verified : result.candidates)
  const { kept, dropped } = dropShortStreams(pool, minStreamSeconds, meta.expectedDuration)
  const allEmbeds = [...new Set([...(meta.embeds || []), ...(result.frames || []).map((f) => f.url).filter((u) => EMBED_HOST.test(u))])]

  return createOutcome({
    ...result,
    engine: 'assisted',
    candidates: kept,
    embeds: allEmbeds,
    adsSkipped: (result.adsSkipped || 0) + dropped,
    title: cleanTitle(result.title || meta.title, hostOf(pageUrl)),
    thumbnail: meta.thumbnail || '',
    userAgent: result.userAgent || UA,
  })
}

// In-flight coalescing for identical concurrent static-only resolves.
const inFlightStatic = new Map()

async function resolvePage(pageUrl, options = {}) {
  const coalesceKey = options.staticOnly && !options.onProgress && !options.onEarlyEmbeds
    ? `${pageUrl}|${options.proxy || ''}|${options.browserCookieJar || ''}`
    : null
  if (coalesceKey && inFlightStatic.has(coalesceKey)) {
    return inFlightStatic.get(coalesceKey)
  }

  const run = (async () => {
    const releaseInputCookie = cookieFiles.retain(options.browserCookieJar)
    const controller = new AbortController()
    const abort = () => controller.abort(options.signal?.reason)
    if (options.signal?.aborted) abort()
    else options.signal?.addEventListener('abort', abort, { once: true })
    const budget = Math.max(8000, Math.min(180000, (Number(options.timeoutMs) || 45000) * 2))
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, budget)
    try {
      const result = await withRules(options, () => resolvePageImpl(pageUrl, { ...options, signal: controller.signal }))
      return { ...result, timedOut }
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
      releaseInputCookie()
      if (coalesceKey) inFlightStatic.delete(coalesceKey)
    }
  })()

  if (coalesceKey) inFlightStatic.set(coalesceKey, run)
  return run
}

async function assistedCapture(pageUrl, options = {}) {
  const releaseInputCookie = cookieFiles.retain(options.browserCookieJar)
  try {
    return await withRules(options, () => assistedCaptureImpl(pageUrl, options))
  } finally {
    releaseInputCookie()
  }
}

module.exports = {
  resolvePage,
  assistedCapture,
  resolvePageImpl,
  assistedCaptureImpl,
}
