'use strict'
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), vm = require('node:vm')
const { transformSync } = require('esbuild')
const mod = { exports: {} }
vm.runInNewContext(transformSync(fs.readFileSync('src/download-state.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code, { module: mod, exports: mod.exports })
const { downloadForItem, mergeProgress, mediaPreferenceKey, indexDownloads } = mod.exports
const { sameMedia } = require('../electron/lib/queue-order')
const item = { id: 'new-id', sourceId: 'source', title: 'The Mentalist 1. Sezon 8. Bölüm', url: 'https://cdn-new.test/master', resolved: { pageUrl: 'https://page.test/episode8', kind: 'hls' } }
const job = { id: 'job', sourceId: 'source', itemId: 'old-id', title: item.title + ' · akış 1', url: 'https://cdn-old.test/master', status: 'running', createdAt: 1, attempts: 2, progressSequence: 10, percent: .4, resolved: item.resolved }
test('source rows and duplicate detection retain job identity after rescan/CDN refresh', () => {
  assert.equal(downloadForItem(item, [job]), job)
  assert.equal(sameMedia(job, { item }), true)
  assert.equal(downloadForItem({ ...item, sourceId: 'other' }, [job]), null)
  const failed = { ...job, id: 'failed', status: 'error', createdAt: 50 }
  assert.equal(downloadForItem(item, [failed, job]), job)
  assert.equal(indexDownloads([failed, job])(item), job)
  assert.equal(indexDownloads([failed, job])({ ...item, sourceId: 'other' }), null)
  assert.equal(indexDownloads([job])({ ...item, title: 'Renamed item', resolved: null, downloadId: job.id }), job)
  assert.equal(downloadForItem({ ...item, title: 'Different episode' }, [job]), null)
  assert.equal(mediaPreferenceKey(item), mediaPreferenceKey({ ...item, id: 'rescanned', url: 'https://cdn-changed.test/master', title: item.title + ' · akış 1' }))
})
test('old attempt/sequence and stale download progress cannot overwrite retry or processing state', () => {
  const live = { id: job.id, status: 'running', stage: 'downloading', percent: .9, attempt: 1, sequence: 100 }
  assert.equal(mergeProgress(job, live), job)
  assert.equal(mergeProgress(job, { ...live, attempt: 2, sequence: 9 }), job)
  assert.equal(mergeProgress({ ...job, stage: 'processing' }, { ...live, attempt: 2, sequence: 11 }).stage, 'processing')
  assert.equal(mergeProgress(job, { ...live, attempt: 2, sequence: 11 }).percent, .9)
})
test('audio and subtitle rendition rows disappear only beside their parent video in the same source', () => {
  const { withoutRenditionRows } = require('../electron/lib/media-catalog')
  const parent = { ...item, height: 720, audioTracks: [{ url: 'https://cdn.test/audio' }] }
  const audio = { ...item, id: 'audio', height: null, url: 'https://cdn.test/audio' }
  const independent = { ...audio, id: 'other-source-audio', sourceId: 'other' }
  assert.deepEqual(withoutRenditionRows([parent, audio, independent]).map((i) => i.id), [parent.id, independent.id])
  assert.deepEqual(withoutRenditionRows([audio]), [audio])
})

test('thumbs cache bounds entries with LRU eviction, expires null failures after TTL, and supports invalidation', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const calls = []
  let nextThumb = null
  const thumbsMod = { exports: {} }
  const thumbsCode = fs.readFileSync('src/thumbs.ts', 'utf8')
  const compiled = transformSync(thumbsCode, { loader: 'ts', format: 'cjs' }).code
  let hookState = null
  const reactStub = {
    useState: (init) => {
      hookState = typeof init === 'function' ? init() : init
      return [hookState, (v) => { hookState = v }]
    },
    useEffect: (fn) => { fn() },
  }
  const apiStub = {
    bridge: {
      thumbFile: async (p) => {
        calls.push(p)
        return { ok: true, data: nextThumb }
      },
    },
  }
  vm.runInNewContext(compiled, {
    module: thumbsMod,
    exports: thumbsMod.exports,
    Date,
    Promise,
    Map,
    require: (name) => (name === 'react' ? reactStub : name === './api' ? apiStub : null),
  })
  const { useFileThumb, invalidateFileThumb } = thumbsMod.exports

  // 1. Failure (null) is cached within 60s TTL, then expires after 60s
  nextThumb = null
  useFileThumb('/tmp/missing.mp4', 10)
  await new Promise((r) => setImmediate(r))
  assert.equal(calls.length, 1)
  useFileThumb('/tmp/missing.mp4', 10)
  await new Promise((r) => setImmediate(r))
  assert.equal(calls.length, 1)

  t.mock.timers.tick(60_000)
  nextThumb = 'data:image/jpeg;base64,recovered'
  useFileThumb('/tmp/missing.mp4', 10)
  await new Promise((r) => setImmediate(r))
  assert.equal(calls.length, 2)
  assert.equal(hookState, 'data:image/jpeg;base64,recovered')

  // 2. Explicit invalidation forces re-fetch
  invalidateFileThumb('/tmp/missing.mp4')
  nextThumb = 'data:image/jpeg;base64,refreshed'
  useFileThumb('/tmp/missing.mp4', 10)
  await new Promise((r) => setImmediate(r))
  assert.equal(calls.length, 3)

  // 3. LRU eviction caps cache at 200 entries while preserving recently accessed keys
  invalidateFileThumb()
  calls.length = 0
  nextThumb = 'data:image/jpeg;base64,ok'
  for (let i = 0; i < 200; i++) {
    useFileThumb(`/tmp/v-${i}.mp4`, 10)
    await new Promise((r) => setImmediate(r))
  }
  assert.equal(calls.length, 200)

  // Touch v-0 so v-1 becomes the least recently used entry
  useFileThumb('/tmp/v-0.mp4', 10)
  assert.equal(calls.length, 200)

  // Adding v-200 evicts v-1, keeping v-0 cached
  useFileThumb('/tmp/v-200.mp4', 10)
  await new Promise((r) => setImmediate(r))
  assert.equal(calls.length, 201)

  useFileThumb('/tmp/v-0.mp4', 10)
  assert.equal(calls.length, 201)

  useFileThumb('/tmp/v-1.mp4', 10)
  await new Promise((r) => setImmediate(r))
  assert.equal(calls.length, 202)
})

test('Home.tsx series grouping key matches shows.showKey for Turkish case and whitespace', () => {
  const { showKey } = require('../electron/lib/shows')
  const homeSource = fs.readFileSync('src/views/Home.tsx', 'utf8')
  const match = homeSource.match(/const key = (d\.series\.normalize[^\n]+)/)
  assert.ok(match, 'expected Home.tsx series grouping normalization')
  const homeKey = new Function('d', `return ${match[1]}`)
  for (const [a, b] of [
    ['THE OFFICE', 'The  Office'],
    ['KIZILCIK ŞERBETİ', 'Kızılcık   Şerbeti'],
    ['IŞIK', 'ışık'],
  ]) {
    assert.equal(homeKey({ series: a }), homeKey({ series: b }))
    assert.equal(homeKey({ series: a }), showKey(a))
    assert.equal(homeKey({ series: b }), showKey(b))
  }
})
