'use strict'

// Serialized into the untrusted page. It has no Node or IPC access and only
// offers bounded data to the normal candidate verifier.
function installDiscovery() {
  if (window.__aioDiscoveryV2) return
  window.__aioDiscoveryV2 = true
  const seen = new Map(), watchedMedia = new WeakSet(), hookedProtos = new WeakSet()
  let budget = 16000, reads = 0, walking = false, decoding = false
  const OriginalTextDecoder = window.TextDecoder
  const originalDecode = OriginalTextDecoder && OriginalTextDecoder.prototype ? OriginalTextDecoder.prototype.decode : null
  const media = /\.(m3u8|mpd|mp4|webm|m4v|mkv|mov|flv|mp3|m4a)([?#]|$)/i
  const staticSkip = /\.(?:css|woff2?|ttf|otf|eot|svg|mjs|js)(?:[?#]|$)/i
  const telemetrySkip = /\/(?:beacon|telemetry|metrics|analytics|collect|log|pixel|heartbeat|ping)(?:[/?#]|$)/i
  const queryMedia = (url) => {
    try {
      const q = new URL(url, document.baseURI || location.href).searchParams
      const fmt = (q.get('format') || q.get('ext') || q.get('type') || '').toLowerCase()
      if (/^(?:m3u8|hls|application\/(?:x-)?mpegurl|application\/vnd\.apple\.mpegurl)$/.test(fmt)) return 'hls'
      if (/^(?:mpd|dash|application\/dash\+xml)$/.test(fmt)) return 'dash'
      const mime = (q.get('mime') || '').toLowerCase()
      if (/^(?:video|audio)\//.test(mime) || /^(?:mp4|webm|mkv|mov|m4v|mp3|m4a)$/.test(fmt)) return 'file'
    } catch {}
    return undefined
  }
  const offer = (url, kind, base = document.baseURI || location.href) => {
    try {
      if (typeof url !== 'string' || url.length > 16000 || /[\u0000-\u001f\u007f]/.test(url)) return
      const parsed = new URL(url, base), abs = parsed.href
      if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password || seen.size >= 160 && !seen.has(abs)) return
      const resolvedKind = kind || queryMedia(abs)
      if (seen.has(abs) && (!resolvedKind || seen.get(abs) === resolvedKind)) return
      seen.set(abs, resolvedKind || 'unknown')
      const output = window.__aioSeen || (window.__aioSeen = [])
      if (output.length < 240) output.push({ url: abs, kind: resolvedKind, from: 'browser-discovery' })
    } catch {}
  }
  const queryAllDeep = (root, selector, maxNodes = 400, maxDepth = 5) => {
    const out = []
    if (!root || typeof root.querySelectorAll !== 'function') return out
    try {
      const direct = root.querySelectorAll(selector)
      for (let i = 0; i < direct.length && out.length < maxNodes; i += 1) out.push(direct[i])
    } catch {}
    // Only traverse open shadow DOMs when running in a real DOM supporting TreeWalker.
    if (maxDepth <= 0 || typeof root.createTreeWalker !== 'function' || !root.body) return out
    const visit = (scope, depth) => {
      if (depth > maxDepth || out.length >= maxNodes) return
      let walker
      try { walker = document.createTreeWalker(scope, 1 /* ELEMENT_NODE */) } catch { return }
      let inspected = 0
      let node = walker.nextNode()
      while (node && inspected < 1500 && out.length < maxNodes) {
        inspected += 1
        const sr = node.shadowRoot
        if (sr && typeof sr.querySelectorAll === 'function') {
          try {
            const inner = sr.querySelectorAll(selector)
            for (let i = 0; i < inner.length && out.length < maxNodes; i += 1) out.push(inner[i])
          } catch {}
          visit(sr, depth + 1)
        }
        node = walker.nextNode()
      }
    }
    try { visit(root.body, 0) } catch {}
    return out
  }
  const walk = (value, context = '', depth = 0, base = document.baseURI || location.href) => {
    if (--budget <= 0 || depth > 10 || !value) return
    if (typeof value === 'string') {
      if (value.length < 16000 && (media.test(value) || queryMedia(value) || /(?:^|\.)(?:sources?|file|manifest|playback|hls|dash|mpd|progressive)$/i.test(context)) && !/[<>\s]/.test(value)) offer(value, undefined, base)
      return
    }
    if (Array.isArray(value)) { value.slice(0, 100).forEach((v) => walk(v, context, depth + 1, base)); return }
    if (typeof value !== 'object') return
    const type = String(value.type || value.mimeType || value.mime || value.encodingFormat || value.format || '')
    for (const [key, entry] of Object.entries(value).slice(0, 100)) {
      if (/^(ads?|advertising|related|recommendations|images?|thumbnails?|poster|author|publisher|license(?:Url|Server)?|drm|keySystems?|protectionData|embedUrl)$/i.test(key)) continue
      const sourceKey = /^(file|src|url|uri|contentUrl|hls|dash|mpd|manifest|manifestUri|manifestUrl|hlsManifestUrl|dashManifestUrl)$/i.test(key)
      const typed = /mpegurl|dash|^(?:video|audio)\//i.test(type)
      if (typeof entry === 'string' && sourceKey && (typed || !/^(url|uri)$/i.test(key) || /(?:^|\.)(?:sources?|playback|renditions|variants|progressive)$/i.test(context) || media.test(entry) || queryMedia(entry))) {
        const hint = /^(hls|dash|mpd)$/i.test(key) ? key : type
        offer(entry, /dash|mpd/i.test(hint) ? 'dash' : /mpegurl|hls/i.test(hint) ? 'hls' : /^(?:video|audio)\//i.test(hint) ? 'file' : undefined, base)
      }
      walk(entry, context + '.' + key, depth + 1, base)
    }
  }
  const scan = (text, url = '') => {
    if (typeof text !== 'string' || text.length > 2 * 1024 * 1024 || budget <= 0) return
    const clean = text.replace(/\\\//g, '/').replace(/\\u0026/gi, '&')
    try { walk(originalParse(clean), 'response', 0, url || document.baseURI || location.href); return } catch {}
    if (/^\s*#EXTM3U/.test(clean)) offer(url, 'hls')
    if (/<(?:[\w.-]+:)?MPD(?:\s|>)/.test(clean.slice(0, 1000))) offer(url, 'dash')
    for (const m of clean.matchAll(/https?:\/\/[^\s"'<>\\]+?\.(?:m3u8|mpd|mp4|webm|m4v|mkv|mov)(?:\?[^\s"'<>\\]*)?/gi)) offer(m[0], undefined, url || document.baseURI)
    for (const m of clean.matchAll(/(?:file|src|hls|dash|mpd|manifest|manifestUri)["']?\s*:\s*["']((?:https?:|\/)[^"']+)["']/gi)) offer(m[1], undefined, url || document.baseURI)
  }
  const originalParse = JSON.parse
  JSON.parse = function () {
    const value = originalParse.apply(this, arguments)
    if (!walking && budget > 0) { walking = true; try { walk(value) } catch {} finally { walking = false } }
    return value
  }
  const originalAtob = window.atob
  if (originalAtob) window.atob = function () { const value = originalAtob.apply(this, arguments); try { scan(value) } catch {} return value }
  if (originalDecode) {
    OriginalTextDecoder.prototype.decode = function () {
      const value = originalDecode.apply(this, arguments)
      if (!decoding && budget > 0 && typeof value === 'string' && value.length >= 16 && value.length <= 262144) {
        if (/https?:|#EXTM3U|<(?:[\w.-]+:)?MPD(?:\s|>)/i.test(value)) {
          decoding = true
          try { scan(value) } catch {} finally { decoding = false }
        }
      }
      return value
    }
  }
  try {
    const subtle = window.crypto && window.crypto.subtle
    const originalDecrypt = subtle && typeof subtle.decrypt === 'function' ? subtle.decrypt : null
    if (originalDecrypt && OriginalTextDecoder) {
      subtle.decrypt = function () {
        const pending = originalDecrypt.apply(this, arguments)
        if (pending && typeof pending.then === 'function') {
          pending.then((buf) => {
            if (!buf || budget <= 0) return
            const len = buf.byteLength
            if (len < 16 || len > 262144) return
            decoding = true
            try {
              const dec = new OriginalTextDecoder('utf-8')
              const text = originalDecode.call(dec, buf)
              if (typeof text === 'string' && /https?:|#EXTM3U|<(?:[\w.-]+:)?MPD(?:\s|>)/i.test(text)) {
                scan(text)
              }
            } catch {} finally { decoding = false }
          }).catch(() => {})
        }
        return pending
      }
    }
  } catch {}
  const originalFetch = window.fetch
  if (originalFetch) window.fetch = function () {
    const pending = originalFetch.apply(this, arguments)
    pending.then(async (response) => {
      const url = response.url || ''
      const cl = Number(response.headers.get('content-length'))
      const ctype = response.headers.get('content-type') || ''
      if (staticSkip.test(url) || telemetrySkip.test(url)) return
      const disguised = /\.(?:txt|png|jpe?g|ico|webp)(?:[?#]|$)/i.test(url) || !/\.[a-z0-9]{2,5}(?:[?#]|$)/i.test(url)
      const cap = disguised ? 256 * 1024 : 512 * 1024
      if (reads >= 48 || budget <= 0 || /^(?:video|audio)\//i.test(ctype) || /\.(?:ts|m4s|aac)(?:[?#]|$)/i.test(url) || cl > cap || (disguised && cl > 0 && cl > 256 * 1024)) return
      reads += 1
      let reader, timer
      try {
        reader = response.clone().body.getReader()
        timer = setTimeout(() => { try { reader.cancel().catch(() => {}) } catch {} }, 5000)
        const decoder = OriginalTextDecoder ? new OriginalTextDecoder() : null
        let text = '', bytes = 0
        while (bytes <= cap) {
          const part = await reader.read()
          if (part.done) break
          bytes += part.value.byteLength
          if (originalDecode && decoder) text += originalDecode.call(decoder, part.value, { stream: true })
          else if (decoder) text += decoder.decode(part.value, { stream: true })
        }
        if (bytes <= cap) {
          if (disguised && !/^\s*#EXTM3U/.test(text) && !/<(?:[\w.-]+:)?MPD(?:\s|>)/.test(text.slice(0, 1000)) && /image\//i.test(ctype)) return
          scan(text, url)
        }
      } catch {} finally { clearTimeout(timer); try { reader?.cancel().catch(() => {}) } catch {} }
    }).catch(() => {})
    return pending
  }
  const originalOpen = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function () {
    this.addEventListener('load', () => {
      try {
        if (this.responseType === 'json') walk(this.response, 'response', 0, this.responseURL)
        else if ((!this.responseType || this.responseType === 'text') && this.responseText.length <= 512 * 1024) {
          scan(this.responseText, this.responseURL)
        }
      } catch {}
    }, { once: true })
    return originalOpen.apply(this, arguments)
  }
  // Unified media element `src` & `setAttribute` hooks (replaces separate HOOK_SCRIPT).
  try {
    const hookSrc = (proto) => {
      const desc = proto && Object.getOwnPropertyDescriptor(proto, 'src')
      if (!desc || !desc.set) return
      Object.defineProperty(proto, 'src', {
        configurable: true,
        enumerable: desc.enumerable,
        get: desc.get,
        set: function (value) {
          try { if (typeof value === 'string' && !value.startsWith('blob:') && !value.startsWith('data:')) offer(value) } catch {}
          return desc.set.call(this, value)
        },
      })
    }
    if (typeof window.HTMLMediaElement !== 'undefined') hookSrc(window.HTMLMediaElement.prototype)
    if (typeof window.HTMLSourceElement !== 'undefined') hookSrc(window.HTMLSourceElement.prototype)
  } catch {}
  try {
    if (typeof window.Element !== 'undefined' && window.Element.prototype && typeof window.Element.prototype.setAttribute === 'function') {
      const origSetAttr = window.Element.prototype.setAttribute
      window.Element.prototype.setAttribute = function (name, value) {
        try {
          if (String(name).toLowerCase() === 'src' && /^(VIDEO|AUDIO|SOURCE)$/.test(this.tagName || '') && typeof value === 'string' && !value.startsWith('blob:') && !value.startsWith('data:')) {
            offer(value)
          }
        } catch {}
        return origSetAttr.apply(this, arguments)
      }
    }
  } catch {}
  // Synthetic MSE / Blob manifest capture: players that decrypt an M3U8/MPD in JS
  // and pass `URL.createObjectURL(new Blob([manifest]))` to hls.js or shaka.
  try {
    if (window.URL && typeof window.URL.createObjectURL === 'function') {
      const origCreateObjectURL = window.URL.createObjectURL
      window.URL.createObjectURL = function (obj) {
        const result = origCreateObjectURL.apply(this, arguments)
        try {
          if (obj && typeof obj.text === 'function' && obj.size > 0 && obj.size <= 512 * 1024 && budget > 0) {
            const t = String(obj.type || '')
            if (!t || /mpegurl|dash|text\/plain|octet-stream|xml|json/i.test(t)) {
              obj.text().then((text) => {
                if (typeof text === 'string' && (/^\s*#EXTM3U/.test(text) || /<(?:[\w.-]+:)?MPD(?:\s|>)/i.test(text.slice(0, 1000)))) {
                  scan(text, document.baseURI || location.href)
                }
              }).catch(() => {})
            }
          }
        } catch {}
        return result
      }
    }
  } catch {}
  try { performance.getEntriesByType('resource').filter((e) => media.test(e.name) || queryMedia(e.name)).slice(-80).forEach((e) => offer(e.name)) } catch {}
  try {
    if (typeof window.PerformanceObserver === 'function') {
      const obs = new window.PerformanceObserver((list) => {
        try {
          for (const entry of list.getEntries()) {
            const name = entry && entry.name
            if (typeof name === 'string' && (media.test(name) || queryMedia(name))) offer(name)
          }
        } catch {}
      })
      obs.observe({ entryTypes: ['resource'] })
      setTimeout(() => { try { obs.disconnect() } catch {} }, 60000)
    }
  } catch {}
  const installPlayerProtoHooks = () => {
    try {
      const hlsProto = window.Hls && window.Hls.prototype
      if (hlsProto && typeof hlsProto.loadSource === 'function' && !hookedProtos.has(hlsProto)) {
        hookedProtos.add(hlsProto)
        const orig = hlsProto.loadSource
        hlsProto.loadSource = function (src) {
          try { if (typeof src === 'string') offer(src, 'hls') } catch {}
          return orig.apply(this, arguments)
        }
      }
    } catch {}
    try {
      const shakaProto = window.shaka && window.shaka.Player && window.shaka.Player.prototype
      if (shakaProto && typeof shakaProto.load === 'function' && !hookedProtos.has(shakaProto)) {
        hookedProtos.add(shakaProto)
        const orig = shakaProto.load
        shakaProto.load = function (uri) {
          try { if (typeof uri === 'string') offer(uri) } catch {}
          return orig.apply(this, arguments)
        }
      }
    } catch {}
    try {
      const dashProto = (window.dashjs && window.dashjs.MediaPlayer && window.dashjs.MediaPlayer.prototype) ||
        (window.dashjs && window.dashjs.MediaPlayerFactory && window.dashjs.MediaPlayerFactory.prototype)
      if (dashProto && typeof dashProto.attachSource === 'function' && !hookedProtos.has(dashProto)) {
        hookedProtos.add(dashProto)
        const orig = dashProto.attachSource
        dashProto.attachSource = function (url) {
          try { if (typeof url === 'string') offer(url, 'dash') } catch {}
          return orig.apply(this, arguments)
        }
      }
    } catch {}
  }
  const sweep = () => {
    try {
      installPlayerProtoHooks()
      queryAllDeep(document, 'video,video source,audio,audio source,media-player,mux-player', 80).forEach((v) => {
        const tag = String(v.tagName || '').toUpperCase()
        if (tag === 'MUX-PLAYER') {
          const pid = v.getAttribute?.('playback-id') || ''
          if (/^[A-Za-z0-9_-]{8,128}$/.test(pid)) offer(`https://stream.mux.com/${pid}.m3u8`, 'hls')
        }
        const type = v.getAttribute?.('type') || ''
        const kind = /dash/i.test(type) ? 'dash' : /mpegurl/i.test(type) ? 'hls' : /^(?:video|audio)\//i.test(type) ? 'file' : undefined
        if (v.currentSrc && !v.currentSrc.startsWith('blob:')) offer(v.currentSrc, kind)
        if (v.src && !v.src.startsWith('blob:')) offer(v.src, kind)
        if (!watchedMedia.has(v) && /^(VIDEO|AUDIO)$/.test(tag)) {
          watchedMedia.add(v)
          v.addEventListener('encrypted', (event) => {
            const output = window.__aioSeen || (window.__aioSeen = [])
            if (event.isTrusted && output.length < 240) output.push({ drm: true, from: 'encrypted-media-event' })
          })
        }
        // Values from a loaded media element supplement an independently
        // verified source. A blob URL itself is never offered as a download.
        if (v.readyState >= 1 && (!v.closest || !v.closest('.video-ads,.jw-flag-ads,.vjs-ad-playing,.ad-showing'))) {
          const src = v.currentSrc || v.src || ''
          if (!/^(?:https?:|blob:)/i.test(src)) return
          const output = window.__aioSeen || (window.__aioSeen = [])
          if (output.length < 240) output.push({
            url: /^https?:/i.test(src) ? src : null,
            playerMetadata: { duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null,
              width: v.videoWidth || null, height: v.videoHeight || null, src },
            from: 'media-element',
          })
        }
      })
      queryAllDeep(document, 'script[type="application/json"],script[type="application/ld+json"],script#__NEXT_DATA__,script#__NUXT_DATA__', 40).forEach((s) => {
        if (s.textContent.length < 512 * 1024) { try { walk(originalParse(s.textContent), 'state') } catch {} }
      })
      // Safe read-only probes for popular web player instances.
      try { const jw = window.jwplayer?.(); const pl = jw?.getPlaylist?.(); if (pl) walk(pl, 'jwplayer') } catch {}
      try {
        const players = window.videojs?.getAllPlayers?.() || []
        for (const p of players.slice(0, 8)) {
          const cur = p?.currentSrc?.(); if (typeof cur === 'string' && !cur.startsWith('blob:')) offer(cur)
          const list = p?.currentSources?.(); if (Array.isArray(list)) walk(list, 'videojs')
        }
      } catch {}
      try { if (window.plyr?.source) walk(window.plyr.source, 'plyr') } catch {}
      try { if (window.player?.source) walk(window.player.source, 'player') } catch {}
      try { if (typeof window.player?.getAssetUri === 'function') offer(window.player.getAssetUri()) } catch {}
      try { if (window.player?.options?.source) walk(window.player.options.source, 'clappr') } catch {}
      try { if (window.bitmovin?.player?.getSource) walk(window.bitmovin.player.getSource(), 'bitmovin') } catch {}
      try { const fp = window.flowplayer?.(); if (fp?.conf?.clip?.sources) walk(fp.conf.clip.sources, 'flowplayer') } catch {}
      try {
        const mp = window.mejs?.players
        if (mp && typeof mp === 'object') {
          for (const key of Object.keys(mp).slice(0, 8)) {
            const m = mp[key]
            if (typeof m?.currentSrc === 'string' && !m.currentSrc.startsWith('blob:')) offer(m.currentSrc)
            else if (typeof m?.src === 'string' && !m.src.startsWith('blob:')) offer(m.src)
          }
        }
      } catch {}
      try { if (typeof window.art?.url === 'string') offer(window.art.url) } catch {}
      try { if (typeof window.dp?.video?.src === 'string') offer(window.dp.video.src) } catch {}
    } catch {}
  }
  sweep()
  const timer = setInterval(sweep, 1800)
  setTimeout(() => clearInterval(timer), 60000)
}

function discoverFrames() {
  const urls = []
  const take = (el) => {
    for (const raw of [el.getAttribute?.('src'), el.dataset?.src, el.dataset?.embed, el.dataset?.iframe, el.data]) {
      if (!raw) continue
      try { const url = new URL(raw, location.href); if (/^https?:$/.test(url.protocol)) { urls.push(url.href); break } } catch {}
    }
  }
  try {
    document.querySelectorAll('iframe[src],iframe[data-src],iframe[data-embed],iframe[data-iframe],embed[src],object[data]').forEach(take)
    if (document.body && typeof document.createTreeWalker === 'function') {
      const walker = document.createTreeWalker(document.body, 1)
      let node = walker.nextNode(), count = 0
      while (node && count < 1500 && urls.length < 40) {
        count += 1
        if (node.shadowRoot && typeof node.shadowRoot.querySelectorAll === 'function') {
          try {
            node.shadowRoot.querySelectorAll('iframe[src],iframe[data-src],embed[src],object[data]').forEach(take)
          } catch {}
        }
        node = walker.nextNode()
      }
    }
  } catch {}
  return [...new Set(urls)].slice(0, 20)
}

function selectAlternative(preferred) {
  try {
    const tried = window.__aioTriedPlayers || (window.__aioTriedPlayers = new Set())
    if (tried.size >= 6) return null
    const selector = '#playeroptions li, .player-options [data-post], .player-options [data-player], .player-options button, .video-sources a, .video-sources button, [data-player][data-source], .sources-list [data-id], [role="tab"][aria-controls*="player"]'
    const options = [...document.querySelectorAll(selector)].filter((el) => {
      const text = (el.textContent || '').trim()
      if (el.offsetParent === null || el.disabled || /giriş|üye|sign.?in|log.?in|subscribe|satın|register|download|indir/i.test(text)) return false
      const href = el.getAttribute('href')
      if (href && !href.startsWith('#') && !href.startsWith('javascript:')) return false
      return !tried.has(el.outerHTML.slice(0, 500))
    })
    const score = (el) => preferred === 'tr' ? /dublaj|türkçe|turkish/i.test(el.textContent) ? 2 : 0 : /altyaz|orijinal|original|english|\ben\b/i.test(el.textContent) ? 2 : 0
    options.sort((a, b) => score(b) - score(a))
    const el = options[0]
    if (!el) return null
    tried.add(el.outerHTML.slice(0, 500)); el.click()
    return (el.textContent || 'alternatif oynatıcı').trim().slice(0, 60)
  } catch { return null }
}

module.exports = {
  DISCOVERY_SCRIPT: `(${installDiscovery.toString()})()`,
  FRAME_SCRIPT: `(${discoverFrames.toString()})()`,
  alternativeScript: (preferred) => `(${selectAlternative.toString()})(${JSON.stringify(preferred || 'en')})`,
}
