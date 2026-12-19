'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('vm')
const { DISCOVERY_SCRIPT } = require('../electron/lib/browser-discovery')

function fixture(body, { media = [], scripts = [] } = {}) {
  const response = { url: 'https://api.example.test/v2/config', headers: { get: () => '' },
    clone: () => ({ body: { getReader: () => {
      let sent = false
      return { read: async () => sent ? { done: true } : (sent = true, { value: new TextEncoder().encode(body), done: false }), cancel: async () => {} }
    } } }) }
  const context = { location: { href: 'https://page.example.test/watch/one' },
    document: { baseURI: 'https://page.example.test/assets/', querySelectorAll: (selector) => selector.includes('script') ? scripts : media },
    performance: { getEntriesByType: () => [] },
    XMLHttpRequest: function () {}, fetch: async () => response, TextDecoder, URL,
    setTimeout: () => 1, setInterval: () => 1, clearInterval: () => {}, clearTimeout: () => {} }
  context.XMLHttpRequest.prototype.open = () => {}
  context.window = context
  vm.runInNewContext(DISCOVERY_SCRIPT, context)
  return context
}
test('browser response sources resolve against the actual API response location', async () => {
  const context = fixture(JSON.stringify({ sources: [{ url: 'renditions/main', type: 'application/dash+xml' }], ads: { sources: [{ file: '/advert.mp4' }] } }))
  await context.fetch('/config', { method: 'POST' })
  await new Promise(setImmediate)
  const sources = Array.from(context.__aioSeen || []).filter((s) => s.url)
  assert.equal(sources.length, 1)
  assert.equal(sources[0].url, 'https://api.example.test/v2/renditions/main')
  assert.equal(sources[0].kind, 'dash')
})
test('browser media MIME hints and loaded-player metadata are offered together', () => {
  const listeners = {}
  const media = { currentSrc: 'https://cdn.example.test/opaque', src: '', tagName: 'VIDEO', readyState: 1,
    duration: 12.5, videoWidth: 640, videoHeight: 360, getAttribute: () => 'application/dash+xml',
    addEventListener: (event, fn) => { listeners[event] = fn }, closest: () => null }
  const context = fixture('', { media: [media] })
  assert.ok(context.__aioSeen.some((s) => s.url === media.currentSrc && s.kind === 'dash'))
  assert.ok(context.__aioSeen.some((s) => s.playerMetadata?.duration === 12.5))
  listeners.encrypted({ isTrusted: false })
  assert.ok(!context.__aioSeen.some((s) => s.drm))
  listeners.encrypted({ isTrusted: true })
  assert.ok(context.__aioSeen.some((s) => s.drm && s.from === 'encrypted-media-event'))
})
test('browser typed JSON-LD sources are read without treating embed pages as streams', () => {
  const scripts = [{ textContent: JSON.stringify({ '@type': 'VideoObject', contentUrl: '/stream', encodingFormat: 'video/mp4', embedUrl: '/player' }) }]
  const context = fixture('', { scripts })
  assert.equal(context.__aioSeen.filter((s) => s.url).length, 1)
  assert.equal(context.__aioSeen[0].url, 'https://page.example.test/stream')
  assert.equal(context.__aioSeen[0].kind, 'file')
})

test('browser discovery traverses open shadow DOM, mux-player, TextDecoder, crypto.subtle.decrypt and Hls.prototype.loadSource', async () => {
  const shadowVideo = { tagName: 'VIDEO', currentSrc: 'https://cdn.example.test/shadow.m3u8', src: '', readyState: 0, getAttribute: () => '', addEventListener() {} }
  const muxEl = { tagName: 'MUX-PLAYER', currentSrc: '', src: '', readyState: 0, getAttribute: (n) => n === 'playback-id' ? 'AbCdEf123456' : '', addEventListener() {} }
  const shadowHost = { shadowRoot: { querySelectorAll: (sel) => sel.includes('video') ? [shadowVideo, muxEl] : [] } }
  const FakeTextDecoder = function () {}
  FakeTextDecoder.prototype.decode = (input) => new TextDecoder().decode(input)
  const fakeHls = function () {}
  fakeHls.prototype.loadSource = function () {}
  let walkerDone = false
  const context = {
    location: { href: 'https://page.example.test/watch' },
    document: {
      baseURI: 'https://page.example.test/',
      body: {},
      querySelectorAll: () => [],
      createTreeWalker: () => ({ nextNode: () => walkerDone ? null : (walkerDone = true, shadowHost) }),
    },
    performance: { getEntriesByType: () => [] },
    XMLHttpRequest: function () {},
    fetch: async () => ({ url: 'https://page.example.test/app.js', headers: { get: () => '' }, clone: () => { throw new Error('must skip static js') } }),
    TextDecoder: FakeTextDecoder,
    URL,
    Hls: fakeHls,
    crypto: {
      subtle: {
        decrypt: async () => new TextEncoder().encode('{"hls":"https://cdn.example.test/decrypted/master.m3u8"}').buffer,
      },
    },
    setTimeout: () => 1, setInterval: () => 1, clearInterval: () => {}, clearTimeout: () => {},
  }
  context.XMLHttpRequest.prototype.open = () => {}
  context.window = context
  vm.runInNewContext(DISCOVERY_SCRIPT, context)

  // Shadow DOM video + mux-player
  assert.ok(context.__aioSeen.some((s) => s.url === 'https://cdn.example.test/shadow.m3u8'))
  assert.ok(context.__aioSeen.some((s) => s.url === 'https://stream.mux.com/AbCdEf123456.m3u8' && s.kind === 'hls'))

  // Hls.prototype.loadSource hook
  new fakeHls().loadSource('https://cdn.example.test/hls-proto/index.m3u8')
  assert.ok(context.__aioSeen.some((s) => s.url === 'https://cdn.example.test/hls-proto/index.m3u8' && s.kind === 'hls'))

  // TextDecoder.prototype.decode hook
  new FakeTextDecoder().decode(new TextEncoder().encode('https://cdn.example.test/wasm-decoded/playlist.m3u8'))
  assert.ok(context.__aioSeen.some((s) => s.url === 'https://cdn.example.test/wasm-decoded/playlist.m3u8'))

  // crypto.subtle.decrypt hook
  await context.crypto.subtle.decrypt()
  await new Promise(setImmediate)
  assert.ok(context.__aioSeen.some((s) => s.url === 'https://cdn.example.test/decrypted/master.m3u8'))
})

test('fetch response budget ignores static JS/CSS assets so POST player API responses are scanned', async () => {
  let fetchedUrl = ''
  const responseFor = (url, body) => ({
    url,
    headers: { get: (k) => k === 'content-type' ? (url.endsWith('.js') ? 'application/javascript' : 'application/json') : '' },
    clone: () => ({ body: { getReader: () => {
      let sent = false
      return { read: async () => sent ? { done: true } : (sent = true, { value: new TextEncoder().encode(body), done: false }), cancel: async () => {} }
    } } }),
  })
  const context = {
    location: { href: 'https://page.example.test/watch' },
    document: { baseURI: 'https://page.example.test/', querySelectorAll: () => [] },
    performance: { getEntriesByType: () => [] },
    XMLHttpRequest: function () {},
    fetch: async (u) => {
      fetchedUrl = u
      return u.endsWith('.js') ? responseFor(u, '// code') : responseFor(u, '{"sources":[{"file":"https://cdn.example.test/after-static.m3u8"}]}')
    },
    TextDecoder, URL,
    setTimeout: () => 1, setInterval: () => 1, clearInterval: () => {}, clearTimeout: () => {},
  }
  context.XMLHttpRequest.prototype.open = () => {}
  context.window = context
  vm.runInNewContext(DISCOVERY_SCRIPT, context)

  for (let i = 0; i < 25; i += 1) await context.fetch(`https://page.example.test/chunk-${i}.js`)
  await context.fetch('https://page.example.test/api/source', { method: 'POST' })
  await new Promise(setImmediate)
  assert.equal(fetchedUrl, 'https://page.example.test/api/source')
  assert.ok(context.__aioSeen.some((s) => s.url === 'https://cdn.example.test/after-static.m3u8'))
})
