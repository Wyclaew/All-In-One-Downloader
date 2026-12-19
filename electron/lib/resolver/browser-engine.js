'use strict'

const fs = require('fs')
const path = require('path')
const { BrowserWindow, session } = require('electron')
const { activeBlocker } = require('./context')
const { CONTENT_TYPE_MEDIA, JSON_PLAYER_HINT, kindOf, originOf } = require('./decoders')
const { usablePlayerFrame, authenticationGateOf } = require('./embeds')
const { dedupe, createCandidateStore } = require('./candidate-store')
const {
  acquirePartition,
  releasePartition,
  injectCookieJar,
  writeCookieJar,
  runtimeUserAgent,
  retryableNavigationError,
  createNavigationGuard,
} = require('./browser-session')
const { fetchText, collectFromText } = require('./static-engine')
const { DISCOVERY_SCRIPT, FRAME_SCRIPT, alternativeScript } = require('../browser-discovery')
const { normaliseTrack, mergeTextTracks, PAGE_TEXT_TRACKS } = require('../text-tracks')
const { accessEvidence } = require('../mediainfo')
const { electronRules: proxyRules } = require('../proxy')
const userscripts = require('../userscripts')
const cookieFiles = require('../cookie-files')
const siteAccountForms = require('../site-account-forms')

const SETTLE_MS = 5000
const AD_SKIP_INTERVAL = 1200
const NUDGE_SCHEDULE = [700, 2500, 5000, 8500, 13000, 18000, 24000, 30000, 36000, 42000]
const RESOLVER_PRELOAD = path.join(__dirname, '..', '..', 'resolver-preload.js')

const PLAY_NUDGE = `(() => {
  try {
    var findDeep = function (sel) {
      var el = document.querySelector(sel);
      if (el) return el;
      if (!document.body || typeof document.createTreeWalker !== 'function') return null;
      var w = document.createTreeWalker(document.body, 1);
      var n = w.nextNode(), c = 0;
      while (n && c < 800) {
        c += 1;
        if (n.shadowRoot && n.shadowRoot.querySelector) {
          el = n.shadowRoot.querySelector(sel);
          if (el) return el;
        }
        n = w.nextNode();
      }
      return null;
    };
    const v = findDeep('video');
    if (v) {
      v.muted = true;
      if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(function(){}); }
      return v.paused ? 'video:paused' : 'video:playing';
    }
    var hints = ['.vjs-big-play-button','.jw-icon-display','.jw-icon-playback',
      '.plyr__control--overlaid','#play','#playbtn','.play-button','.playbutton',
      '.btn-play','.play_button','[aria-label="Play"]','[title="Play"]'];
    for (var i = 0; i < hints.length; i++) {
      var el = findDeep(hints[i]);
      if (el) { el.click(); return 'clicked'; }
    }
    return 'none';
  } catch (e) { return 'err'; }
})()`

const AD_SKIP = `(() => {
  try {
    var done = [];
    var wanted = /^(skip|skip ad|skip advert|atla|reklamı atla|reklamı geç|geç|kapat)/i;
    var controls = ['.ytp-ad-skip-button', '.ytp-ad-skip-button-modern', '.videoAdUiSkipButton',
      '.ima-skip-button', '.jw-skip', '.jw-icon-inline.jw-skip', '[class*="skip-button"]',
      '[class*="skipButton"]', '[id*="skipBtn"]', '[class*="ad-skip"]'];

    for (var i = 0; i < controls.length; i++) {
      var el = document.querySelector(controls[i]);
      if (el && el.offsetParent !== null && !el.disabled) { el.click(); done.push('skip'); break; }
    }

    if (!done.length) {
      var clickable = document.querySelectorAll('button,a,[role="button"]');
      for (var j = 0; j < clickable.length && j < 400; j++) {
        var c = clickable[j];
        if (c.offsetParent === null) continue;
        var label = (c.textContent || c.getAttribute('aria-label') || '').trim();
        if (label && label.length < 32 && wanted.test(label)) { c.click(); done.push('skiptext'); break; }
      }
    }

    var videos = document.querySelectorAll('video');
    for (var k = 0; k < videos.length; k++) {
      var v = videos[k];
      var d = v.duration;
      if (!isFinite(d) || d <= 0 || d > 180) continue;
      if (!v.closest('.video-ads,.jw-flag-ads,.vjs-ad-playing,.ad-showing') && !document.querySelector('.jw-flag-ads,.vjs-ad-playing,.ad-showing')) continue;
      try { v.muted = true; if (v.paused) { var p = v.play(); if (p && p.catch) p.catch(function(){}); } } catch (e) {}
      if (v.currentTime < d - 0.4) {
        try { v.currentTime = Math.max(0, d - 0.15); done.push('runout'); } catch (e) {}
      }
    }
    return done.join(',') || 'none';
  } catch (e) { return 'err'; }
})()`

// Kept as a safe non-clobbering alias for backward compatibility; all network/src
// hooks live unified inside DISCOVERY_SCRIPT (browser-discovery.js).
const HOOK_SCRIPT = `(() => { try { if (!window.__aioSeen) window.__aioSeen = []; window.__aioHooked = true; return 0; } catch (e) { return -1; } })()`

const HOOK_DRAIN = `(() => {
  try {
    var seen = window.__aioSeen || [];
    window.__aioSeen = [];
    return seen;
  } catch (e) { return []; }
})()`

const ASSIST_BANNER = `(() => {
  try {
    if (document.getElementById('__aio_banner')) return;
    var d = document.createElement('div');
    d.id = '__aio_banner';
    d.textContent = 'All in One Downloader — reklamı geç ve videoyu başlat. Akış yakalandığında bu pencere kendiliğinden kapanır.';
    d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;' +
      'background:#17202a;color:#f2eee8;font:600 13px -apple-system,system-ui,sans-serif;' +
      'padding:11px 16px;text-align:center;letter-spacing:.01em;box-shadow:0 2px 12px rgba(0,0,0,.45)';
    document.documentElement.appendChild(d);
  } catch (e) {}
})()`

const MANIFEST_GUESS_NAMES = [
  'master.m3u8',
  'index.m3u8',
  'playlist.m3u8',
  'chunklist.m3u8',
  'prog_index.m3u8',
  'video.m3u8',
  'stream.m3u8',
  'hls.m3u8',
  'manifest.m3u8',
  'manifest.mpd',
  'index.mpd',
  'dash.mpd',
]

async function deriveManifestFromSegments(segments, pageUrl, { proxy = '', cookieFile = null, signal = null, onNote = null } = {}) {
  const first = Array.isArray(segments) ? segments[0] : [...segments][0]
  if (!first) return null
  let parsed
  try { parsed = new URL(first) } catch { return null }

  const deriveSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(3500)]) : AbortSignal.timeout(3500)
  const parts = parsed.pathname.split('/').filter(Boolean)
  const search = parsed.search || ''

  for (let level = 0; level < 3 && parts.length; level += 1) {
    parts.pop()
    const dir = `${parsed.origin}/${parts.length ? `${parts.join('/')}/` : ''}`
    for (const name of MANIFEST_GUESS_NAMES) {
      const urls = search ? [dir + name + search, dir + name] : [dir + name]
      for (const candidate of urls) {
        if (signal?.aborted || deriveSignal.aborted) return null
        try {
          const { text, status } = await fetchText(candidate, pageUrl, {
            proxy,
            cookieFile,
            signal: deriveSignal,
            timeoutMs: 1200,
            maxBytes: 65536,
            retries: 0,
            allowChromiumFallback: false,
          })
          if (status >= 400) continue
          if (/#EXTM3U/i.test(text) || /<MPD/i.test(text)) {
            onNote?.('parçalardan manifest türetildi')
            return candidate
          }
        } catch { /* try next */ }
      }
    }
  }
  return null
}

/**
 * Optional Stage-2 CDP network body inspector (WebWorkers, ServiceWorkers,
 * cross-origin iframes, POST responses). Only attached when `deepCdp` is true.
 */
function attachDeepCdp(win, { pageUrl, onCandidates, onNote }) {
  let attached = false
  const tracked = new Map() // requestId -> { url, mimeType }
  let inspected = 0

  const isInterestingResponse = (url, mimeType, status) => {
    if (status < 200 || status >= 400 || !url || !/^https?:/i.test(url)) return false
    if (/\.(?:ts|m4s|aac|mp4|webm|png|jpe?g|gif|webp|woff2?|css|svg)(?:[?#]|$)/i.test(url)) {
      return /mpegurl|dash\+xml/i.test(mimeType || '')
    }
    return /json|mpegurl|dash\+xml|text\/plain|javascript|octet-stream/i.test(mimeType || '')
  }

  const onMessage = async (_event, method, params) => {
    try {
      if (method === 'Network.responseReceived') {
        const { requestId, response } = params || {}
        if (!requestId || !response) return
        if (tracked.size < 120 && isInterestingResponse(response.url, response.mimeType, response.status)) {
          tracked.set(requestId, { url: response.url, mimeType: response.mimeType || '' })
        }
      } else if (method === 'Network.loadingFinished') {
        const { requestId, encodedDataLength } = params || {}
        const info = tracked.get(requestId)
        if (!info) return
        tracked.delete(requestId)
        if (inspected >= 32 || (encodedDataLength && encodedDataLength > 512 * 1024)) return
        if (!attached || !win || win.isDestroyed()) return
        inspected += 1
        const bodyRes = await win.webContents.debugger.sendCommand('Network.getResponseBody', { requestId }).catch(() => null)
        if (!bodyRes?.body) return
        const text = bodyRes.base64Encoded
          ? Buffer.from(bodyRes.body, 'base64').toString('utf8')
          : String(bodyRes.body)
        if (text.length > 512 * 1024) return
        if (/^\s*#EXTM3U/.test(text)) {
          onCandidates([{ url: info.url, kind: 'hls' }], pageUrl)
          return
        }
        if (/<(?:[\w.-]+:)?MPD(?:\s|>)/i.test(text.slice(0, 1000))) {
          onCandidates([{ url: info.url, kind: 'dash' }], pageUrl)
          return
        }
        const { candidates } = collectFromText(text, info.url)
        if (candidates.length) {
          onNote?.(`derin ağ taramasında ${candidates.length} akış bulundu`)
          onCandidates(candidates, pageUrl)
        }
      }
    } catch { /* ignore detached/stale requestId */ }
  }

  try {
    if (win?.webContents?.debugger && !win.webContents.debugger.isAttached()) {
      win.webContents.debugger.attach('1.3')
      attached = true
      win.webContents.debugger.on('message', onMessage)
      win.webContents.debugger.sendCommand('Network.enable', { maxResourceBufferSize: 512 * 1024, maxTotalBufferSize: 4 * 1024 * 1024 }).catch(() => {})
    }
  } catch {
    attached = false
  }

  return function detach() {
    if (!attached) return
    attached = false
    tracked.clear()
    try {
      if (win && !win.isDestroyed() && win.webContents.debugger.isAttached()) {
        win.webContents.debugger.removeListener('message', onMessage)
        win.webContents.debugger.detach()
      }
    } catch { /* already detached */ }
  }
}

function browserScan(
  pageUrl,
  {
    timeoutMs = 45000,
    onProgress = null,
    browserCookieJar = null,
    minStreamSeconds = 120,
    assisted = false,
    expectedDuration = null,
    referer = null,
    proxy = '',
    useUserScripts = true,
    signal = null,
    preferredAudioLanguage = 'en',
    deepCdp = false,
  } = {}
) {
  const browserBlocker = activeBlocker()
  return new Promise((resolve) => {
    const partition = acquirePartition()
    const ses = session.fromPartition(partition)
    const browserUa = runtimeUserAgent(ses)
    const configureProxy = ses.setProxy(
      proxy ? { mode: 'fixed_servers', proxyRules: proxyRules(proxy), proxyBypassRules: '<-loopback>' } : { mode: 'direct' }
    )
    const captureController = new AbortController()
    const captureSignal = signal ? AbortSignal.any([signal, captureController.signal]) : captureController.signal
    const textTracks = []
    const discoveredFrames = new Map()
    const jsonScanned = new Set()
    const timers = []
    const ranScripts = new Set()
    const captureCookieFile = cookieFiles.allocate('resolver')
    const releaseCaptureCookie = cookieFiles.retain(captureCookieFile)

    let alternateAt = Date.now()
    let adSkipTimer = null
    let adSkips = 0
    let loadError = null
    let documentResponse = { status: null, headers: {} }
    let documentEvidence = accessEvidence(null, '')
    let documentFailure = null
    let accountState = null
    let win = null
    let settleTimer = null
    let detachCdp = () => {}
    let done = false

    const note = (message) => {
      if (onProgress) {
        try { onProgress(message) } catch { /* listener error */ }
      }
    }

    const scheduleFinish = (delayMs) => {
      if (done) return
      clearTimeout(settleTimer)
      settleTimer = setTimeout(finish, delayMs)
    }

    const settle = () => scheduleFinish(SETTLE_MS)

    const store = createCandidateStore({
      pageUrl,
      expectedDuration,
      minStreamSeconds,
      assisted,
      proxy,
      signal: captureSignal,
      browserUa,
      blocker: browserBlocker,
      getCookies: async () => {
        const cookies = await ses.cookies.get({})
        if (!cookies.length) return null
        writeCookieJar(cookies, captureCookieFile)
        return captureCookieFile
      },
      onNote: note,
      onScheduleFinish: scheduleFinish,
      onSettle: settle,
    })

    async function scanJsonBody(url) {
      if (done || jsonScanned.has(url) || jsonScanned.size >= 12) return
      jsonScanned.add(url)
      try {
        const cookies = await ses.cookies.get({})
        if (cookies.length) writeCookieJar(cookies, captureCookieFile)
        const { text, status } = await fetchText(url, pageUrl, {
          proxy,
          cookieFile: captureCookieFile,
          signal: captureSignal,
          maxBytes: 2 * 1024 * 1024,
          retries: 0,
          allowChromiumFallback: false,
        })
        if (done || status >= 400 || !text) return
        const { candidates } = collectFromText(text, url)
        if (candidates.length) note(`oynatıcı belgesinde ${candidates.length} akış bulundu`)
        for (const candidate of candidates) store.record(candidate.url, pageUrl, 'content-type', candidate.kind)
      } catch { /* unreadable */ }
    }

    async function finish(force = false) {
      if (done) return
      done = true
      store.close()
      try {
        if (force || signal?.aborted) captureController.abort()
        clearTimeout(settleTimer)
        clearTimeout(hardStop)
        signal?.removeEventListener('abort', finish)
        clearInterval(adSkipTimer)
        for (const t of timers) clearTimeout(t)
        detachCdp()

        try {
          const main = win && !win.isDestroyed() ? win.webContents.mainFrame : null
          const frames = main && !signal?.aborted ? [main, ...(main.framesInSubtree || [])] : []
          await Promise.race([
            Promise.allSettled(
              frames.map(async (frame) => {
                const tracks = await frame.executeJavaScript(PAGE_TEXT_TRACKS, true)
                for (const track of tracks || []) textTracks.push(normaliseTrack(track, frame.url || pageUrl))
              })
            ),
            new Promise((r) => setTimeout(r, 2000)),
          ])
        } catch { /* detached player */ }

        let cookieFile = null
        try {
          const cookies = await ses.cookies.get({})
          if (cookies.length) {
            cookieFile = captureCookieFile
            writeCookieJar(cookies, cookieFile)
          }
        } catch { /* cookies optional */ }

        try {
          if (win && !win.isDestroyed()) {
            if (!store.getTitle()) store.setTitle(win.webContents.getTitle() || '')
            win.destroy()
          }
        } catch { /* already gone */ }

        await store.waitMeasurements(5000)
        captureController.abort()

        const summary = store.finalize()
        let keepers = summary.keepers

        if (!keepers.length && summary.segments.length && !signal?.aborted) {
          const derived = await deriveManifestFromSegments(summary.segments, pageUrl, {
            proxy,
            cookieFile: captureCookieFile,
            signal,
            onNote: note,
          })
          if (derived) {
            keepers = [
              {
                url: derived,
                kind: /\.mpd(\?|#|$)/i.test(derived) ? 'dash' : 'hls',
                referer: pageUrl,
                origin: originOf(pageUrl),
                userAgent: browserUa,
                via: 'derived',
                info: null,
                short: false,
              },
            ]
          }
        }

        await releasePartition(partition, ses)

        const rawTitle = summary.title || ''
        resolve({
          title: /^(video player|player|loading|untitled)?$/i.test(rawTitle.trim()) ? '' : rawTitle,
          candidates: dedupe(keepers).map((c) => ({ ...c, cookieFile, subtitles: mergeTextTracks(textTracks) })),
          engine: deepCdp ? 'browser-cdp' : 'browser',
          userAgent: browserUa,
          frames: [...discoveredFrames.values()],
          loadError: keepers.length ? null : loadError,
          failure: documentFailure,
          accountState,
          encrypted: summary.encrypted,
          accessRequired: documentEvidence.accessRequired || summary.all.some((h) => h.info?.accessRequired),
          challengeRequired: documentEvidence.challengeRequired || summary.all.some((h) => h.info?.challengeRequired),
          adsSkipped: summary.adCount,
          shortOnly: summary.shortOnly,
          shortest: summary.shortest,
        })
      } finally {
        releaseCaptureCookie()
      }
    }

    const hardStop = setTimeout(() => finish(), timeoutMs)
    if (signal?.aborted) { finish(); return }
    signal?.addEventListener('abort', finish, { once: true })

    try {
      ses.setUserAgent(browserUa)

      ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
        if (browserBlocker.shouldBlock(details.url)) return callback({ cancel: true })
        if (kindOf(details.url) === 'segment') store.addSegment(details.url)
        callback({ cancel: false })
      })

      ses.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (details, callback) => {
        const headers = details.requestHeaders || {}
        const get = (name) => String(headers[Object.keys(headers).find((key) => key.toLowerCase() === name)] || '')
        const extraHeaders = {}
        for (const [k, v] of Object.entries(headers)) {
          if (!/^(?:accept-language|x-playback-session-id|x-token|x-auth-token|x-api-key|authorization)$/i.test(k)) continue
          const val = String(v || '').trim()
          if (val && val.length <= 1024 && !/[\r\n\u0000]/.test(val)) extraHeaders[k.toLowerCase()] = val
        }
        store.setRequestContext(details.url, {
          referer: get('referer'),
          origin: get('origin'),
          userAgent: get('user-agent'),
          extraHeaders,
        })
        store.record(details.url, details.referrer, 'request')
        callback({ requestHeaders: headers })
      })

      ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
        if (details.resourceType === 'mainFrame') {
          documentResponse = {
            status: details.statusCode,
            headers: Object.fromEntries(Object.entries(details.responseHeaders || {}).map(([name, value]) => [name.toLowerCase(), String(value)])),
          }
        }
        if (details.statusCode >= 400) {
          store.markInvalid(details.url)
          callback({ cancel: false })
          return
        }
        const headers = details.responseHeaders || {}
        const key = Object.keys(headers).find((k) => k.toLowerCase() === 'content-type')
        const type = key ? String(headers[key]) : ''
        if (/text\/vtt|application\/x-subrip/i.test(type)) {
          textTracks.push(normaliseTrack({ url: details.url, kind: 'subtitles' }, details.referrer || pageUrl))
        }
        if (CONTENT_TYPE_MEDIA.test(type)) {
          store.record(details.url, details.referrer, 'content-type', /dash/i.test(type) ? 'dash' : /mpegurl/i.test(type) ? 'hls' : 'file')
        } else if (details.method === 'GET' && /application\/json/i.test(type) && JSON_PLAYER_HINT.test(details.url)) {
          scanJsonBody(details.url)
        } else if (
          details.method === 'GET' &&
          /^(?:text\/plain|application\/octet-stream)/i.test(type) &&
          kindOf(details.url) !== 'segment' &&
          /\/(?:master|playlist|manifest|index|hls|stream)\b|\.(?:m3u8?|txt|mpd)(?:[?#]|$)/i.test(details.url)
        ) {
          store.record(details.url, details.referrer, 'content-type')
        }
        callback({ cancel: false })
      })

      const hasPreload = fs.existsSync(RESOLVER_PRELOAD)
      win = new BrowserWindow({
        show: assisted,
        width: 1280,
        height: assisted ? 820 : 720,
        title: assisted ? 'Tarayıcıda yakala' : undefined,
        webPreferences: {
          partition,
          ...(hasPreload ? { preload: RESOLVER_PRELOAD } : {}),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          images: assisted,
          webSecurity: true,
          backgroundThrottling: false,
          autoplayPolicy: 'no-user-gesture-required',
        },
      })

      if (deepCdp && !assisted) {
        detachCdp = attachDeepCdp(win, {
          pageUrl,
          onNote: note,
          onCandidates: (found, ref) => {
            for (const c of found) store.record(c.url, ref, 'content-type', c.kind)
          },
        })
      }

      win.on('closed', () => {
        win = null
        finish()
      })

      win.webContents.setAudioMuted(!assisted)
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      ses.setPermissionRequestHandler((_wc, _permission, cb) => cb(false))

      function startAdSkipping() {
        if (adSkipTimer) return
        adSkipTimer = setInterval(() => {
          if (done || !win || win.isDestroyed()) return
          try {
            const main = win.webContents.mainFrame
            const frames = main ? [main, ...(main.framesInSubtree || [])] : []
            for (const frame of frames) {
              try {
                if (frame.url !== pageUrl && usablePlayerFrame(frame.url, browserBlocker)) {
                  discoveredFrames.set(frame.url, { url: frame.url, referer: frame.parent?.url || pageUrl, depth: 2 })
                }
                frame.executeJavaScript(FRAME_SCRIPT, true).then((urls) => {
                  for (const url of urls || []) {
                    if (url !== pageUrl && usablePlayerFrame(url, browserBlocker)) {
                      discoveredFrames.set(url, { url, referer: frame.url || pageUrl, depth: 2 })
                    }
                  }
                }).catch(() => {})
                if (!assisted && !store.hasHealthyHit() && Date.now() - alternateAt > 6500 && !store.measuring.size) {
                  alternateAt = Date.now()
                  frame.executeJavaScript(alternativeScript(preferredAudioLanguage), true)
                    .then((label) => { if (label) note(`alternatif oynatıcı deneniyor: ${label}`) })
                    .catch(() => {})
                }
              } catch {}
              try {
                frame.executeJavaScript(DISCOVERY_SCRIPT, true).catch(() => {})
                const drained = frame.executeJavaScript(HOOK_DRAIN, true)
                if (drained && drained.then) {
                  drained.then((items) => {
                    if (!Array.isArray(items)) return
                    for (const item of items) store.takeOffer(item, frame.url || pageUrl)
                  }).catch(() => {})
                }
              } catch { /* frame detached */ }
              try {
                const guardedSkip = assisted ? `if (document.querySelector('video')) { ${AD_SKIP} }` : AD_SKIP
                const result = frame.executeJavaScript(guardedSkip, true)
                if (result && result.then) {
                  result.then((r) => {
                    if (typeof r === 'string' && r !== 'none' && r !== 'err' && adSkips < 3) {
                      adSkips += 1
                      note('reklam geçiliyor')
                    }
                  }).catch(() => {})
                }
              } catch { /* frame detached */ }
            }
          } catch { /* window gone */ }
        }, AD_SKIP_INTERVAL)
      }

      const runUserScripts = (frame, when) => {
        if (!useUserScripts) return
        let scripts = []
        try { scripts = userscripts.forUrl(frame.url || pageUrl) } catch { return }
        for (const script of scripts) {
          const wants = script.runAt === 'document-idle' ? 'idle' : 'end'
          if (wants !== when) continue
          if (ranScripts.has(`${frame.url}::${script.file}`)) continue
          ranScripts.add(`${frame.url}::${script.file}`)
          frame.executeJavaScript(userscripts.wrap(script), true).catch(() => {})
          note(`script çalıştı: ${script.name}`)
        }
      }

      const repeatedNavigation = createNavigationGuard()
      let navFrozen = false
      let sawFrameEvents = false
      const guardNavigation = (event, fallbackUrl) => {
        if (done || !repeatedNavigation(event, fallbackUrl)) return
        if (!navFrozen) {
          navFrozen = true
          note('sayfa kendini yeniliyor — yenilemeler durduruldu')
        }
        try { event.preventDefault() } catch {}
      }

      win.webContents.on('will-frame-navigate', (event) => { sawFrameEvents = true; guardNavigation(event) })
      win.webContents.on('will-navigate', (event, url) => { if (!sawFrameEvents) guardNavigation(event, url) })

      win.webContents.on('dom-ready', () => {
        try {
          const main = win.webContents.mainFrame
          for (const frame of main ? [main, ...(main.framesInSubtree || [])] : []) {
            frame.executeJavaScript(DISCOVERY_SCRIPT, true).catch(() => {})
            runUserScripts(frame, 'end')
          }
        } catch {}
      })

      win.webContents.on('frame-created', (_event, { frame }) => {
        frame.on('dom-ready', () => {
          if (done) return
          frame.executeJavaScript(DISCOVERY_SCRIPT, true).catch(() => {})
          runUserScripts(frame, 'end')
        })
      })

      let scheduled = false
      win.webContents.on('did-finish-load', async () => {
        try {
          const markup = await win.webContents.mainFrame.executeJavaScript('document.documentElement.outerHTML.slice(0, 65536)', true)
          if (done || !win || win.isDestroyed()) return
          documentEvidence = accessEvidence(documentResponse.status, markup, documentResponse.headers)
          documentFailure = documentResponse.status >= 400 || documentEvidence.networkBlocked
            ? { status: documentResponse.status, errorKind: documentEvidence.errorKind } : null
          if (documentEvidence.networkBlocked && !store.hits.size) {
            note('site bu ağın IP adresini kabul etmiyor')
            finish()
            return
          }
          const hasPasswordForm = /<form\b[\s\S]*?<input\b[^>]*\btype\s*=\s*["']?password\b/i.test(markup)
          const authGate = authenticationGateOf(markup, documentEvidence)
          if (!store.hasHealthyHit() && !documentEvidence.networkBlocked && !documentEvidence.challengeRequired && (hasPasswordForm || authGate)) {
            const authentication = await siteAccountForms.attemptAuthentication(win, {
              signal: captureSignal,
              onProgress: note,
              allowNavigation: !!authGate,
              onState: (value) => { accountState = value },
            })
            if (done || !win || win.isDestroyed()) return
            if (authentication.state === 'submitted' || authentication.state === 'navigating') return
          }
        } catch {}
        if (done || !win || win.isDestroyed()) return
        startAdSkipping()
        try {
          const main = win.webContents.mainFrame
          for (const frame of main ? [main, ...(main.framesInSubtree || [])] : []) runUserScripts(frame, 'idle')
        } catch {}
        if (assisted) {
          note('pencere açık — reklamı geç ve videoyu başlat')
          try { win.webContents.mainFrame.executeJavaScript(ASSIST_BANNER, true).catch(() => {}) } catch {}
          return
        }
        if (scheduled) return
        scheduled = true
        note('sayfa yüklendi, oynatıcı tetikleniyor')
        NUDGE_SCHEDULE.forEach((delay, index) => {
          timers.push(setTimeout(() => nudge(index === 0), delay))
        })
      })

      function nudge(allowClick) {
        try {
          if (done || !win || win.isDestroyed()) return
          const main = win.webContents.mainFrame
          const frames = main ? [main, ...(main.framesInSubtree || [])] : []
          let sawVideo = false
          for (const frame of frames) {
            try {
              const result = frame.executeJavaScript(PLAY_NUDGE, true)
              if (result && result.then) {
                result.then((r) => { if (typeof r === 'string' && r.startsWith('video')) sawVideo = true }).catch(() => {})
              }
            } catch {}
          }
          if ((allowClick && !sawVideo) || store.isStuckOnAds()) {
            win.webContents.sendInputEvent({ type: 'mouseDown', x: 640, y: 360, button: 'left', clickCount: 1 })
            win.webContents.sendInputEvent({ type: 'mouseUp', x: 640, y: 360, button: 'left', clickCount: 1 })
          }
        } catch (err) {
          note(`oynatıcı tetiklenemedi: ${err.message}`)
        }
      }

      const boot = async () => {
        await configureProxy
        if (browserCookieJar) {
          const count = await injectCookieJar(ses, browserCookieJar)
          if (count) note(`tarayıcı oturumun yüklendi (${count} çerez)`)
        }
        if (done || !win || win.isDestroyed()) return
        note(deepCdp ? 'derin ağ taraması başlatılıyor' : 'sayfa açılıyor')
        const navigate = (attempt = 0) => {
          if (done || !win || win.isDestroyed() || signal?.aborted) return
          win.loadURL(pageUrl, { userAgent: browserUa, httpReferrer: referer || originOf(pageUrl) })
            .then(() => { loadError = null })
            .catch((err) => {
              if (done || signal?.aborted) return
              if (!attempt && !store.hits.size && retryableNavigationError(err)) {
                note('sayfa bağlantısı kesildi; aynı ağ yolundan yeniden deneniyor')
                timers.push(setTimeout(() => navigate(1), 500))
                return
              }
              loadError = err.message
              if (!store.hits.size) finish()
            })
        }
        navigate()
      }
      boot().catch((err) => { loadError = err.message; finish() })
    } catch (err) {
      note(`tarayıcı motoru başlatılamadı: ${err.message}`)
      finish()
    }
  })
}

module.exports = {
  browserScan,
  deriveManifestFromSegments,
  injectedScripts: { PLAY_NUDGE, AD_SKIP, HOOK_SCRIPT, HOOK_DRAIN, ASSIST_BANNER, DISCOVERY_SCRIPT, FRAME_SCRIPT },
}
