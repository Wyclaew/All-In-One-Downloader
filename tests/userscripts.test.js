'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const { root, load } = require('./helpers.cjs')

const userscripts = load('electron/lib/userscripts.js')
const HEADER_RE = /\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/i

function resetDir() {
  fs.rmSync(userscripts.dir(), { recursive: true, force: true })
}

test.after(() => fs.rmSync(root, { recursive: true, force: true }))

test('ensureBuiltins writes all 6 built-in recipes on fresh state and every recipe compiles cleanly', () => {
  resetDir()
  userscripts.ensureBuiltins()

  const scripts = userscripts.load()
  assert.equal(scripts.length, 6)
  assert.equal(fs.readFileSync(path.join(userscripts.dir(), '.builtins'), 'utf8').trim(), 'v5')

  for (const script of scripts) {
    const body = script.source.replace(HEADER_RE, '')
    assert.doesNotThrow(() => new vm.Script(body, { filename: script.file }))
    assert.doesNotThrow(() => new vm.Script(userscripts.wrap(script), { filename: `wrapped-${script.file}` }))
  }
})

test('BUILTIN_DECODER_WATCH unescapes \\/ inside atob and JSON.parse payloads and trims trailing punctuation', () => {
  resetDir()
  userscripts.ensureBuiltins()
  const decoder = userscripts.load().find((s) => s.file === '01-kod-cozuculeri-dinle.user.js')
  assert.ok(decoder)

  const sandbox = {
    atob: (input) => Buffer.from(String(input), 'base64').toString('utf8'),
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    console: { warn: () => {} },
  }
  sandbox.window = sandbox
  const context = vm.createContext(sandbox)

  vm.runInContext(userscripts.wrap(decoder), context, { filename: decoder.file })

  const encoded = Buffer.from(
    '{"stream":"https:\\/\\/cdn.example.test\\/video\\/master.m3u8?token=abc"}',
    'utf8'
  ).toString('base64')
  context.window.atob(encoded)

  vm.runInContext(
    'JSON.parse(\'{"file":"https:\\\\/\\\\/cdn.example.test\\\\/clip.mp4\\\');\"}\')',
    context
  )

  const found = Array.from(context.window.__aioSeen || []).filter((item) => item.url).map((item) => item.url)
  assert.deepEqual(found, [
    'https://cdn.example.test/video/master.m3u8?token=abc',
    'https://cdn.example.test/clip.mp4',
  ])
})

test('ensureBuiltins upgrades broken v4 decoder watch to v5 without clobbering user edits or custom scripts', () => {
  resetDir()
  const dir = userscripts.dir()
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '.builtins'), 'v4\n', 'utf8')

  const decoderPath = path.join(dir, '01-kod-cozuculeri-dinle.user.js')
  fs.writeFileSync(
    decoderPath,
    [
      '// ==UserScript==',
      '// @name         Kod çözücüleri dinle',
      '// ==/UserScript==',
      '// user note',
      "var found = text.replace(/\\//g, '/').match(RE);",
      "var url = found[i].replace(/[\",';)]}]+$/, '');",
    ].join('\n'),
    'utf8'
  )

  const gatePath = path.join(dir, '02-kapiyi-ac.user.js')
  fs.writeFileSync(gatePath, '// custom gate script\n', 'utf8')

  const customPath = path.join(dir, '99-user-custom.user.js')
  fs.writeFileSync(customPath, '// ==UserScript==\n// @name Custom\n// ==/UserScript==\nAIO.note("hi");\n', 'utf8')

  userscripts.ensureBuiltins()

  assert.equal(fs.readFileSync(path.join(dir, '.builtins'), 'utf8').trim(), 'v5')

  const upgraded = fs.readFileSync(decoderPath, 'utf8')
  assert.ok(upgraded.includes('// user note'))
  assert.ok(upgraded.includes("text.replace(/\\\\\\//g, '/')"))
  assert.ok(upgraded.includes("found[i].replace(/[\",';)\\]}]+$/, '')"))
  assert.equal(upgraded.includes("text.replace(/\\//g, '/')"), false)

  assert.equal(fs.readFileSync(gatePath, 'utf8'), '// custom gate script\n')
  assert.ok(fs.existsSync(customPath))
  assert.ok(fs.existsSync(path.join(dir, '00-oynaticiya-sor.user.js')))
})
