'use strict'

// Offline resolver benchmark corpus & modular architecture verification suite.
// Exercises every phase (1, 2, 3) against local HTTP fixtures with zero external network calls.

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const { root, load } = require('./helpers.cjs')

const mediainfo = require('../electron/lib/mediainfo')
const resolver = load('electron/lib/resolver.js')
const userscripts = load('electron/lib/userscripts.js')
const { DISCOVERY_SCRIPT } = require('../electron/lib/browser-discovery')

function makeBox(type, payload) {
  const buf = Buffer.alloc(8 + payload.length)
  buf.writeUInt32BE(buf.length, 0)
  buf.write(type, 4, 4, 'ascii')
  payload.copy(buf, 8)
  return buf
}

function makeSyntheticMp4({ durationSec = 90, timescale = 1000, width = 1920, height = 1080 } = {}) {
  const ftyp = makeBox('ftyp', Buffer.from('isom\x00\x00\x02\x00isommp41', 'ascii'))
  const mvhdPayload = Buffer.alloc(100)
  mvhdPayload[0] = 0 // version 0
  mvhdPayload.writeUInt32BE(timescale, 12)
  mvhdPayload.writeUInt32BE(Math.round(durationSec * timescale), 16)
  const mvhd = makeBox('mvhd', mvhdPayload)

  const tkhdPayload = Buffer.alloc(84)
  tkhdPayload[0] = 0
  tkhdPayload.writeUInt32BE((width << 16) >>> 0, 76)
  tkhdPayload.writeUInt32BE((height << 16) >>> 0, 80)
  const tkhd = makeBox('tkhd', tkhdPayload)
  const trak = makeBox('trak', tkhd)
  const moov = makeBox('moov', Buffer.concat([mvhd, trak]))
  return Buffer.concat([ftyp, moov, Buffer.alloc(256)])
}

test('parseMp4Metadata extracts exact duration and resolution from MP4 boxes without spawning ffprobe', () => {
  const mp4 = makeSyntheticMp4({ durationSec: 125.5, timescale: 1000, width: 1920, height: 1080 })
  const meta = mediainfo.parseMp4Metadata(mp4)
  assert.ok(meta)
  assert.equal(meta.duration, 125.5)
  assert.equal(meta.width, 1920)
  assert.equal(meta.height, 1080)
  assert.equal(meta.hasVideo, true)
  assert.equal(mediainfo.parseMp4Metadata(Buffer.from('not-an-mp4')), null)
})

test('probeScopedMedia and describeStream extract duration & dimensions for cookie-authenticated MP4 via scoped Range requests', async () => {
  const mp4 = makeSyntheticMp4({ durationSec: 240, width: 1280, height: 720 })
  const jarFile = path.join(root, 'scoped-mp4-cookies.txt')
  fs.writeFileSync(jarFile, '# Netscape HTTP Cookie File\n127.0.0.1\tFALSE\t/\tFALSE\t0\tsess\tok123\n', 'utf8')

  let sawCookie = false
  const server = http.createServer((req, res) => {
    if ((req.headers.cookie || '').includes('sess=ok123')) sawCookie = true
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(mp4.length), 'Accept-Ranges': 'bytes' })
      return res.end()
    }
    const range = String(req.headers.range || '').match(/^bytes=(\d+)-(\d*)$/)
    if (range) {
      const start = Number(range[1])
      const end = range[2] ? Math.min(mp4.length - 1, Number(range[2])) : mp4.length - 1
      const slice = mp4.subarray(start, end + 1)
      res.writeHead(206, {
        'Content-Type': 'video/mp4',
        'Content-Range': `bytes ${start}-${end}/${mp4.length}`,
        'Content-Length': String(slice.length),
      })
      return res.end(slice)
    }
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(mp4.length) })
    res.end(mp4)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  try {
    const info = await mediainfo.describeStream(`http://127.0.0.1:${port}/private/video.mp4`, {
      kind: 'file',
      cookieFile: jarFile,
    })
    assert.equal(sawCookie, true)
    assert.equal(info.playable, true)
    assert.equal(info.duration, 240)
    assert.equal(info.height, 720)
    assert.equal(info.width, 1280)
    assert.equal(info.filesize, mp4.length)
  } finally {
    server.closeAllConnections?.()
    server.close()
  }
})

test('cookieHeaderFor caches parsed Netscape jars and invalidates automatically on update', () => {
  mediainfo.clearCookieJarCache()
  const jarFile = path.join(root, 'cached-jar.txt')
  fs.writeFileSync(jarFile, 'example.test\tFALSE\t/\tFALSE\t0\ta\t1\n', 'utf8')
  assert.equal(mediainfo.cookieHeaderFor(jarFile, 'https://example.test/watch'), 'a=1')
  assert.equal(mediainfo.cookieHeaderFor(jarFile, 'https://example.test/watch'), 'a=1')

  // Rewrite with different size & mtime -> cache invalidates cleanly.
  fs.writeFileSync(jarFile, 'example.test\tFALSE\t/\tFALSE\t0\ta\t222\n', 'utf8')
  assert.equal(mediainfo.cookieHeaderFor(jarFile, 'https://example.test/watch'), 'a=222')
})

test('URL.createObjectURL(blob) captures synthetic #EXTM3U manifests and HTMLMediaElement.src hook does not clobber __aioSeen', async () => {
  const protoMedia = {}
  let storedSrc = ''
  Object.defineProperty(protoMedia, 'src', {
    configurable: true,
    enumerable: true,
    get() { return storedSrc },
    set(v) { storedSrc = v },
  })
  const FakeMedia = function () {}
  FakeMedia.prototype = protoMedia

  const FakeURL = function (u, b) { return new URL(u, b) }
  FakeURL.createObjectURL = () => 'blob:https://page.example.test/1234'

  const context = {
    location: { href: 'https://page.example.test/watch' },
    document: { baseURI: 'https://page.example.test/', querySelectorAll: () => [] },
    performance: { getEntriesByType: () => [] },
    XMLHttpRequest: function () {},
    fetch: async () => ({ url: '', headers: { get: () => '' } }),
    TextDecoder,
    URL: FakeURL,
    HTMLMediaElement: FakeMedia,
    __aioSeen: [{ url: 'https://cdn.example.test/from-preload.m3u8', kind: 'hls', from: 'early-preload' }],
    setTimeout: () => 1, setInterval: () => 1, clearInterval: () => {}, clearTimeout: () => {},
  }
  context.XMLHttpRequest.prototype.open = () => {}
  context.window = context

  vm.runInNewContext(DISCOVERY_SCRIPT, context)

  // Verify pre-existing preload entries were NOT clobbered
  assert.ok(context.__aioSeen.some((x) => x.url === 'https://cdn.example.test/from-preload.m3u8'))

  // Verify HTMLMediaElement.prototype.src hook captures direct assignment
  const el = new FakeMedia()
  el.src = 'https://cdn.example.test/direct-assigned.mp4'
  assert.ok(context.__aioSeen.some((x) => x.url === 'https://cdn.example.test/direct-assigned.mp4'))

  // Verify URL.createObjectURL(blob) captures synthetic #EXTM3U manifest URLs
  const blobManifest = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\nhttps://cdn.example.test/synthetic/720p.m3u8\n'
  const fakeBlob = { size: blobManifest.length, type: 'application/vnd.apple.mpegurl', text: async () => blobManifest }
  context.URL.createObjectURL(fakeBlob)
  await new Promise(setImmediate)
  assert.ok(context.__aioSeen.some((x) => x.url === 'https://cdn.example.test/synthetic/720p.m3u8'))
})

test('createCandidateStore filters ads, tracks runtime metadata, and schedules finish on feature match', async () => {
  const scheduled = []
  let settled = 0
  const store = resolver.createCandidateStore({
    pageUrl: 'https://site.example.test/watch',
    expectedDuration: 2700,
    minStreamSeconds: 120,
    measureStream: async (url) => {
      if (url.includes('short-preroll')) return { playable: true, kind: 'hls', duration: 15, height: 720 }
      return { playable: true, kind: 'hls', duration: 2680, height: 1080 }
    },
    onScheduleFinish: (ms) => scheduled.push(ms),
    onSettle: () => { settled += 1 },
  })

  store.record('https://cdn.example.test/short-preroll.m3u8', 'https://site.example.test/watch', 'request')
  store.record('https://cdn.example.test/feature/master.m3u8', 'https://site.example.test/watch', 'request')
  await store.waitMeasurements(2000)

  const out = store.finalize()
  assert.equal(out.keepers.length, 1)
  assert.equal(out.keepers[0].url, 'https://cdn.example.test/feature/master.m3u8')
  assert.equal(out.adCount, 1)
  assert.ok(scheduled.includes(400))
  assert.equal(settled, 0)
})

test('classifyOutcome, matchSiteRecipe, collectEpisodeLinks and parseDocument work cleanly', () => {
  assert.equal(resolver.classifyOutcome({ challengeRequired: true, candidates: [] }).status, 'challenge')
  assert.equal(resolver.classifyOutcome({ challengeRequired: true, candidates: [] }).actionHint, 'capture')
  assert.equal(resolver.classifyOutcome({ candidates: [{ url: 'https://a.test/v.m3u8' }] }).status, 'found')
  assert.equal(resolver.classifyOutcome({ encrypted: true, candidates: [] }).status, 'drm')
  assert.equal(resolver.classifyOutcome({ networkBlocked: true, candidates: [] }).status, 'blocked')

  assert.equal(resolver.matchSiteRecipe('https://peertube.example.org/videos/watch/12345678-1234-1234-1234-1234567890ab').id, 'peertube')
  assert.equal(resolver.matchSiteRecipe('https://series.example.org/ep1', '<li class="dooplay_player_option">').id, 'wordpress-dooplay')

  const seriesHtml = `
    <a href="/dizi/demo/sezon-2/bolum-12/">Sezon 2 Bölüm 12</a>
    <a href="/dizi/demo/sezon-2/bolum-13/">Sezon 2 Bölüm 13</a>
    <a href="/about">Hakkında</a>
  `
  const eps = resolver.collectEpisodeLinks(seriesHtml, 'https://series.example.org/dizi/demo/')
  assert.equal(eps.length, 2)
  assert.equal(eps[0].url, 'https://series.example.org/dizi/demo/sezon-2/bolum-12/')

  const doc = resolver.parseDocument('<title>Demo</title><meta property="og:video:duration" content="1800"><video src="/v.mp4"></video>', 'https://series.example.org/')
  assert.equal(doc.title, 'Demo')
  assert.equal(doc.expectedDuration, 1800)
  assert.equal(doc.candidates[0].url, 'https://series.example.org/v.mp4')
})

test('userscripts.load() caches by file mtimes and invalidates when a script is added', () => {
  fs.rmSync(userscripts.dir(), { recursive: true, force: true })
  userscripts.ensureBuiltins()
  const first = userscripts.load()
  const second = userscripts.load()
  assert.equal(first, second)

  const extra = path.join(userscripts.dir(), '98-bench.user.js')
  fs.writeFileSync(extra, '// ==UserScript==\n// @name Bench\n// ==/UserScript==\nAIO.note("ok");\n', 'utf8')
  const third = userscripts.load()
  assert.equal(third.length, first.length + 1)
  fs.rmSync(extra, { force: true })
})

test('offline resolver benchmark corpus: 8 real-world extraction patterns resolve via local HTTP server', async () => {
  const hlsPlaylist = '#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:180.0,\nseg0.ts\n#EXT-X-ENDLIST\n'
  const hexStream = (port) => Buffer.from(`http://127.0.0.1:${port}/media/hex.m3u8`, 'utf8').toString('hex')
  let port = 0

  const server = http.createServer((req, res) => {
    const url = req.url || '/'
    if (url.startsWith('/media/') && url.endsWith('.m3u8')) {
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' })
      return res.end(hlsPlaylist)
    }
    if (url === '/wp-admin/admin-ajax.php' && req.method === 'POST') {
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('end', () => {
        if (body.includes('action=doo_player_ajax') && body.includes('post=42')) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          return res.end(JSON.stringify({ embed_url: `http://127.0.0.1:${port}/embed/ajax-inner` }))
        }
        res.writeHead(400); res.end('bad')
      })
      return
    }
    if (url === '/embed/ajax-inner') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(`<script>player.setup({file:"http://127.0.0.1:${port}/media/from-post-ajax.m3u8"})</script>`)
    }
    if (url === '/case/post-ajax') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(`<title>DooPlay Ep 1</title><li class="dooplay_player_option" data-post="42" data-nume="1" data-type="tv">Server 1</li>`)
    }
    if (url === '/case/oembed') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(`<title>OEmbed Page</title><link rel="alternate" type="application/json+oembed" href="/oembed.json">`)
    }
    if (url === '/oembed.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ html: `<iframe src="http://127.0.0.1:${port}/embed/ajax-inner"></iframe>` }))
    }
    if (url === '/case/hex') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(`<title>Hex Page</title><script>var u = "${hexStream(port)}";</script>`)
    }
    if (url === '/case/concat') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(`<title>Concat Page</title><script>var s = "http://127.0.0.1:${port}/" + "media/" + "concat.m3u8";</script>`)
    }
    if (url === '/case/percent') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(`<title>Percent Page</title><a href="/r?url=${encodeURIComponent(`http://127.0.0.1:${port}/media/pct.m3u8`)}">play</a>`)
    }
    if (url === '/case/rss') {
      res.writeHead(200, { 'Content-Type': 'application/xml' })
      return res.end(`<rss><channel><item><title>RSS Clip</title><enclosure url="http://127.0.0.1:${port}/media/rss.m3u8" type="application/vnd.apple.mpegurl"/></item></channel></rss>`)
    }
    if (url === '/case/nested-iframe') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(`<title>Nested</title><iframe data-litespeed-src="/embed/ajax-inner"></iframe>`)
    }
    if (url === '/case/rev-b64') {
      const rev = Buffer.from(`{"hls":"http://127.0.0.1:${port}/media/rev.m3u8"}`, 'utf8').toString('base64').split('').reverse().join('')
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(`<title>RevB64</title><script>var x = "${rev}";</script>`)
    }
    res.writeHead(404); res.end('not found')
  })

  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  port = server.address().port

  const scenarios = [
    ['/case/post-ajax', '/media/from-post-ajax.m3u8'],
    ['/case/oembed', '/media/from-post-ajax.m3u8'],
    ['/case/hex', '/media/hex.m3u8'],
    ['/case/concat', '/media/concat.m3u8'],
    ['/case/percent', '/media/pct.m3u8'],
    ['/case/rss', '/media/rss.m3u8'],
    ['/case/nested-iframe', '/media/from-post-ajax.m3u8'],
    ['/case/rev-b64', '/media/rev.m3u8'],
  ]

  const started = Date.now()
  try {
    for (const [route, expectedPath] of scenarios) {
      const res = await resolver.resolvePage(`http://127.0.0.1:${port}${route}`, { staticOnly: true })
      assert.equal(res.outcomeStatus, 'found', `Scenario ${route} should succeed`)
      assert.ok(res.candidates.some((c) => c.url.endsWith(expectedPath)), `Scenario ${route} missing ${expectedPath}`)
    }
    const elapsed = Date.now() - started
    assert.ok(elapsed < 5000, `Corpus of 8 scenarios took ${elapsed}ms (expected <5000ms)`)
  } finally {
    server.closeAllConnections?.()
    server.close()
  }
})

test.after(() => fs.rmSync(root, { recursive: true, force: true }))
