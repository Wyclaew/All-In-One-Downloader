'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const { root, load } = require('./helpers.cjs')
const store = load('electron/lib/store.js')
test('restart clears dead network and metadata activity and preserves explicit proxy preferences', () => {
  fs.writeFileSync(path.join(root, 'library.json'), JSON.stringify({
    sources: [{ id: 's', status: 'probing', stage: 'network', enriching: 2, note: 'Tor', network: { kind: 'tor' } }],
    items: [{ id: 'i', metadataStatus: 'loading' }],
    downloads: [{ id: 'd', status: 'running', stage: 'downloading', speed: 1000, eta: 4 }],
    settings: { settingsRev: 3, proxyUrl: 'socks5://127.0.0.1:40000', autoStartTor: false },
  }))
  const state = store.init()
  assert.equal(state.sources[0].status, 'error')
  assert.equal(state.sources[0].stage, null)
  assert.equal(state.sources[0].network, undefined)
  assert.equal(state.sources[0].enriching, 0)
  assert.equal(state.items[0].metadataStatus, 'partial')
  assert.equal(state.downloads[0].status, 'paused')
  assert.equal(state.downloads[0].eta, null)
  assert.equal(state.settings.proxyUrl, 'socks5://127.0.0.1:40000')
  assert.equal(state.settings.autoStartTor, false)
  assert.equal(state.settings.isolateTorSources, true)
  store.flush()
})

test('resetSettings preserves updateTokenSealed and keeps settingsRev at 3', () => {
  const state = store.getState()
  state.settings.updateTokenSealed = 'sealed-token-abc'
  state.settings.concurrency = 5
  state.settings.theme = 'dark'

  const reset = store.resetSettings()
  assert.equal(reset.updateTokenSealed, 'sealed-token-abc')
  assert.equal(reset.settingsRev, 3)
  assert.equal(reset.concurrency, store.defaultSettings().concurrency)
  assert.equal(reset.theme, store.defaultSettings().theme)
  store.flush()
})

test('moveFileKey migrates positions, watched, and delays across NFD and NFC paths', () => {
  const state = store.getState()
  const oldNfc = path.join(root, 'Dizi Şey S01E01.mp4').normalize('NFC')
  const oldNfd = oldNfc.normalize('NFD')
  const movedNfc = path.join(root, 'Taşınan Şey S01E01.mp4').normalize('NFC')
  assert.notEqual(oldNfc, oldNfd)

  state.positions[`file:${oldNfd}`] = { at: 42, duration: 200, seen: 1000 }
  state.watched[`file:${oldNfd}`] = 1500
  state.delays[`file:${oldNfd}`] = 1.5

  // Call moveFileKey with NFC `from` while maps hold NFD `from`
  store.moveFileKey(oldNfc, movedNfc)

  assert.equal(state.positions[`file:${oldNfd}`], undefined)
  assert.equal(state.watched[`file:${oldNfd}`], undefined)
  assert.equal(state.delays[`file:${oldNfd}`], undefined)
  assert.deepEqual(state.positions[`file:${movedNfc}`], { at: 42, duration: 200, seen: 1000 })
  assert.equal(state.watched[`file:${movedNfc}`], 1500)
  assert.equal(state.delays[`file:${movedNfc}`], 1.5)
  store.flush()
})

test.after(() => { store.flush(); fs.rmSync(root, { recursive: true, force: true }) })
