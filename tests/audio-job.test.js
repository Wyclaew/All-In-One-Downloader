'use strict'
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const { root, load } = require('./helpers.cjs')
const store = load('electron/lib/store.js')
const chosen = []
const audio = { selectAudio: async (_file, preferred) => { chosen.push(preferred); return { language: 'en', availableLanguages: ['en'], warning: preferred === 'tr' ? 'Türkçe ses bulunamadı; mevcut ses: en.' : null } } }
load('electron/lib/audio-selection.js')
require.cache[require.resolve('../electron/lib/audio-selection.js')].exports = audio
const downloader = load('electron/lib/downloader.js', {
  './ownengine': { transfer: async ({ download }) => { const filePath = path.join(root, download.id + '.mp4'); fs.writeFileSync(filePath, 'fixture'); return { filePath } } },
})
store.commit = (fn) => fn(store.getState()); store.send = () => {}; store.toast = () => {}
async function finish(download) { for (let i = 0; i < 100 && !['done', 'error'].includes(download.status); i++) await new Promise((r) => setTimeout(r, 5)); return download }
test.after(() => { downloader.killAll(); fs.rmSync(root, { recursive: true, force: true }) })
test('an explicit unavailable language is not marked complete as a different dub, and source choice permits it', async () => {
  const state = store.getState()
  Object.assign(state.settings, { downloadDir: root, autoStartDownloads: false, useYtdlp: false, concurrency: 1, preferredAudioLanguage: 'en', writeSubs: false, autoFetchSubtitles: false, autoRecover: true })
  const missing = downloader.enqueue({ url: 'https://example.test/movie', title: 'fixture', preferredAudioLanguage: 'tr' })
  downloader.pumpQueue(); await finish(missing)
  assert.equal(missing.status, 'error'); assert.match(missing.error, /Türkçe ses/)
  assert.match(missing.audioWarning, /Türkçe/); assert.equal(missing.audioLanguage, 'en')
  assert.equal(missing.finishedAt, null); assert.ok(fs.existsSync(missing.pendingFilePath)); assert.equal(missing.recoveryCount, 0)
  const fallback = downloader.enqueue({ url: missing.url, title: 'fixture', preferredAudioLanguage: 'auto' })
  downloader.pumpQueue(); await finish(fallback)
  assert.equal(fallback.status, 'done'); assert.equal(fallback.audioLanguage, 'en')
  state.settings.preferredAudioLanguage = 'tr'
  const english = downloader.enqueue({ url: missing.url, title: 'fixture', preferredAudioLanguage: 'en' })
  downloader.pumpQueue(); await finish(english)
  assert.equal(english.status, 'done'); assert.deepEqual(chosen, ['tr', 'auto', 'en'])
})

test('retry can change the failed language on the same record without reprocessing the wrong file', async () => {
  const state = store.getState(), failed = state.downloads.find((d) => d.status === 'error')
  const previousFile = failed.pendingFilePath, count = state.downloads.length
  const priorCalls = chosen.length
  downloader.retry(failed.id, { preferredAudioLanguage: 'en' })
  await finish(failed)
  assert.equal(state.downloads.length, count)
  assert.equal(failed.preferredAudioLanguage, 'en')
  assert.equal(failed.rejectedAudioFilePath, previousFile)
  assert.equal(failed.status, 'done')
  assert.equal(chosen.length, priorCalls + 1)
  assert.equal(failed.refreshPending, false)
})

test('retry changing quality or audioOnly clears stale file metadata and ownDestPath partials while preserving rejectedAudioFilePath', async () => {
  const targets = require('../electron/lib/download-targets')
  const state = store.getState()
  const wrongAudioPath = path.join(root, 'wrong-audio.mp4')
  fs.writeFileSync(wrongAudioPath, 'keep-rejected-audio')

  // Pause pumpQueue during retry setup by disabling autoStartDownloads or checking immediately after retry
  const d = downloader.enqueue({ url: 'https://example.test/format-change', title: 'Format Change', quality: 1080, audioOnly: false })
  const ownDestPath = targets.reserve({ dir: root, base: 'Format Change', ext: 'mp4', id: d.id })
  const segDir = `${ownDestPath}.segments`
  fs.mkdirSync(segDir, { recursive: true })
  fs.writeFileSync(path.join(segDir, 'plan.json'), JSON.stringify({ magic: 'AIO_HLS1', completed: {} }))
  fs.writeFileSync(`${ownDestPath}.part`, 'partial-bytes')
  fs.writeFileSync(`${ownDestPath}.part.parts`, 'journal')

  d.status = 'paused'
  d.ownDestPath = ownDestPath
  d.filePath = path.join(root, 'stale-completed.mp4')
  d.fileSize = 9999
  d.pendingFilePath = wrongAudioPath

  const prevConcurrency = state.settings.concurrency
  const busySlot = { id: 'busy-slot', status: 'running' }
  state.settings.concurrency = 1
  state.downloads.push(busySlot)
  try {
    downloader.retry(d.id, { quality: 720 })
    assert.equal(d.ownDestPath, null)
    assert.equal(d.filePath, null)
    assert.equal(d.fileSize, null)
    assert.equal(d.rejectedAudioFilePath, wrongAudioPath)
    assert.equal(fs.existsSync(wrongAudioPath), true)
    assert.equal(fs.readFileSync(wrongAudioPath, 'utf8'), 'keep-rejected-audio')
    assert.equal(fs.existsSync(`${ownDestPath}.part`), false)
    assert.equal(fs.existsSync(`${ownDestPath}.part.parts`), false)
    assert.equal(fs.existsSync(segDir), false)
    assert.equal(fs.existsSync(`${ownDestPath}.aio-owner`), false)

    // Also verify audioOnly toggle clears stale fields & partials
    const ownDest2 = targets.reserve({ dir: root, base: 'Format Change 2', ext: 'mp4', id: d.id })
    fs.writeFileSync(`${ownDest2}.part`, 'partial-2')
    d.status = 'error'
    d.ownDestPath = ownDest2
    d.filePath = path.join(root, 'stale-2.mp4')
    d.fileSize = 1234
    downloader.retry(d.id, { audioOnly: true })
    assert.equal(d.audioOnly, true)
    assert.equal(d.ownDestPath, null)
    assert.equal(d.filePath, null)
    assert.equal(d.fileSize, null)
    assert.equal(fs.existsSync(`${ownDest2}.part`), false)
    assert.equal(fs.existsSync(wrongAudioPath), true)
  } finally {
    state.downloads = state.downloads.filter((item) => item.id !== 'busy-slot')
    state.settings.concurrency = prevConcurrency
    downloader.remove(d.id)
  }
})
