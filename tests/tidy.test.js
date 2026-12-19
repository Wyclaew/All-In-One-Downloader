'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { root, load } = require('./helpers.cjs')

let embedCalls = 0
const tidy = load('electron/lib/tidy.js', {
  './subtitles': {
    decodeText: (buf) => buf.toString('utf8'),
    storeDirFor: (video) => path.join(root, 'stored', path.basename(video)),
    embedMany: async () => {
      embedCalls += 1
      return { ok: true }
    },
  },
})

test.after(() => fs.rmSync(root, { recursive: true, force: true }))

test('tidyFolder skips busy open player files across NFD and NFC path variants', async () => {
  const dir = path.join(root, 'downloads')
  fs.mkdirSync(dir, { recursive: true })

  const nfcVideo = path.join(dir, 'Film Şey.mp4').normalize('NFC')
  const nfdVideo = nfcVideo.normalize('NFD')
  const subPath = path.join(dir, 'Film Şey.tr.srt').normalize('NFC')
  assert.notEqual(nfcVideo, nfdVideo)

  fs.writeFileSync(nfcVideo, 'video-bytes')
  fs.writeFileSync(subPath, '1\n00:00:01,000 --> 00:00:02,000\nMerhaba\n')

  const playerPage = path.join(dir, 'oynat.html')
  fs.writeFileSync(playerPage, '<script>window.aioPlayer = true;</script><video></video>')

  const report = await tidy.tidyFolder(dir, { busy: new Set([nfdVideo]) })

  assert.equal(report.pages, 1)
  assert.equal(report.embedded, 0)
  assert.equal(report.moved, 0)
  assert.equal(embedCalls, 0)
  assert.equal(fs.existsSync(nfcVideo), true)
  assert.equal(fs.existsSync(subPath), true)
  assert.equal(fs.existsSync(playerPage), false)
})
