'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('events')
const { load } = require('./helpers.cjs')
const extPath = require.resolve('../electron/lib/external-extractors')
const loadFresh = (overrides) => {
  delete require.cache[extPath]
  return load('electron/lib/external-extractors.js', overrides)
}
const { parseStreamlinkJson, parseGalleryDlJson } = require('../electron/lib/external-extractors')

test('parseStreamlinkJson selects best stream and preserves headers', () => {
  const raw = JSON.stringify({
    metadata: { title: 'Live Broadcast' },
    streams: {
      '480p': { type: 'hls', url: 'https://cdn.example.test/480.m3u8', headers: {} },
      best: { type: 'hls', url: 'https://cdn.example.test/1080.m3u8', headers: { Referer: 'https://player.example.test/', 'User-Agent': 'CustomUA' } },
    },
  })
  const parsed = parseStreamlinkJson(raw, 'https://site.example.test/live')
  assert.equal(parsed.engine, 'streamlink')
  assert.equal(parsed.title, 'Live Broadcast')
  assert.equal(parsed.candidates.length, 1)
  assert.equal(parsed.candidates[0].url, 'https://cdn.example.test/1080.m3u8')
  assert.equal(parsed.candidates[0].kind, 'hls')
  assert.equal(parsed.candidates[0].referer, 'https://player.example.test/')
  assert.equal(parsed.candidates[0].userAgent, 'CustomUA')
})

test('parseGalleryDlJson keeps only playable video/audio items and ignores images', () => {
  const raw = JSON.stringify([
    [2, { title: 'Clip Pack', thumbnail: 'https://img.example.test/cover.jpg' }],
    [3, 'https://img.example.test/photo.jpg', { extension: 'jpg' }],
    [3, 'https://cdn.example.test/clip.mp4', { extension: 'mp4', http_headers: { Referer: 'https://site.example.test/post' } }],
  ])
  const parsed = parseGalleryDlJson(raw, 'https://site.example.test/post')
  assert.equal(parsed.engine, 'gallery-dl')
  assert.equal(parsed.title, 'Clip Pack')
  assert.equal(parsed.thumbnail, 'https://img.example.test/cover.jpg')
  assert.equal(parsed.candidates.length, 1)
  assert.equal(parsed.candidates[0].url, 'https://cdn.example.test/clip.mp4')
  assert.equal(parsed.candidates[0].referer, 'https://site.example.test/post')
})

test('probeExternalTools returns null when neither CLI is installed', async () => {
  const ext = loadFresh({
    './binaries': { locate: () => null, toolEnv: () => ({}) },
  })
  assert.equal(await ext.probeExternalTools('https://example.test/video'), null)
})

test('probeExternalTools passes proxy and respects abort signal', async () => {
  const seen = []
  const ext = loadFresh({
    './binaries': { locate: (name) => name === 'streamlink' ? '/usr/bin/streamlink' : null, toolEnv: () => ({}) },
    child_process: {
      spawn: (_bin, args) => {
        seen.push(args)
        const child = new EventEmitter()
        child.stdout = new EventEmitter()
        child.stderr = new EventEmitter()
        child.kill = () => setImmediate(() => child.emit('close', 1))
        setImmediate(() => {
          child.stdout.emit('data', JSON.stringify({
            metadata: { title: 'Demo' },
            streams: { best: { type: 'hls', url: 'https://cdn.example.test/master.m3u8' } },
          }))
          child.emit('close', 0)
        })
        return child
      },
    },
  })

  const res = await ext.probeExternalTools('https://example.test/live', { proxy: 'socks5://127.0.0.1:9061' })
  assert.equal(res.engine, 'streamlink')
  assert.ok(seen[0].includes('--http-proxy'))
  assert.ok(seen[0].includes('socks5://127.0.0.1:9061'))

  const controller = new AbortController()
  controller.abort()
  assert.equal(await ext.probeExternalTools('https://example.test/live', { signal: controller.signal }), null)
})
