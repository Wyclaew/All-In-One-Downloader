'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { root, load } = require('./helpers.cjs')
const binariesPath = require.resolve('../electron/lib/binaries.js')
const loadFresh = (overrides) => {
  delete require.cache[binariesPath]
  return load('electron/lib/binaries.js', overrides)
}

test('detectYtdlpInstallMethod detects homebrew, pipx, uv, pip and standalone installs', () => {
  const realpaths = new Map([
    ['/opt/homebrew/bin/yt-dlp', '/opt/homebrew/Cellar/yt-dlp/2026.8.19_2/bin/yt-dlp'],
    ['/usr/local/bin/pipx-yt', '/Users/me/.local/pipx/venvs/yt-dlp/bin/yt-dlp'],
    ['/usr/local/bin/uv-yt', '/Users/me/.local/share/uv/tools/yt-dlp/bin/yt-dlp'],
    ['/Users/me/.local/bin/yt-dlp', '/Users/me/.local/bin/yt-dlp'],
    ['/usr/local/bin/standalone', '/usr/local/bin/standalone'],
  ])
  const heads = new Map([
    ['/Users/me/.local/bin/yt-dlp', '#!/Users/me/.venv/bin/python3\nimport sys\n'],
    ['/usr/local/bin/standalone', '\x7fELFbinary'],
  ])
  const existing = new Set([
    '/opt/homebrew/bin/brew',
    '/opt/homebrew/bin/pipx',
    '/opt/homebrew/bin/uv',
    '/opt/homebrew/bin/yt-dlp',
  ])
  const binaries = loadFresh({
    fs: {
      constants: fs.constants,
      realpathSync: (p) => realpaths.get(p) || p,
      readFileSync: (p) => heads.get(p) || '',
      statSync: (p) => {
        if (!existing.has(p)) throw new Error('missing')
        return { isFile: () => true }
      },
      accessSync() {},
    },
  })

  if (process.platform !== 'win32') {
    assert.equal(binaries.detectYtdlpInstallMethod('/opt/homebrew/bin/yt-dlp').method, 'homebrew')
    assert.equal(binaries.detectYtdlpInstallMethod('/usr/local/bin/pipx-yt').method, 'pipx')
    assert.equal(binaries.detectYtdlpInstallMethod('/usr/local/bin/uv-yt').method, 'uv')
    const pip = binaries.detectYtdlpInstallMethod('/Users/me/.local/bin/yt-dlp')
    assert.equal(pip.method, 'pip')
    assert.equal(pip.pythonPath, '/Users/me/.venv/bin/python3')
    assert.equal(binaries.detectYtdlpInstallMethod('/usr/local/bin/standalone').method, 'standalone')
  }
})

test('updateYtdlp upgrades Homebrew yt-dlp via brew upgrade and reports version transition', async () => {
  if (process.platform === 'win32') return
  const binDir = '/opt/homebrew/bin'
  const ytdlpBin = path.join(binDir, 'yt-dlp')
  const brewBin = path.join(binDir, 'brew')
  let version = '2026.08.19'
  const calls = []

  const binaries = loadFresh({
    fs: {
      constants: fs.constants,
      realpathSync: (p) => p === ytdlpBin ? '/opt/homebrew/Cellar/yt-dlp/2026.08.19_2/bin/yt-dlp' : p,
      readFileSync: () => '#!/opt/homebrew/Cellar/yt-dlp/2026.08.19_2/libexec/bin/python\n',
      statSync: (p) => {
        if (p === ytdlpBin || p === brewBin) return { isFile: () => true }
        throw new Error('missing')
      },
      accessSync() {},
    },
    child_process: {
      execFile: (bin, args, _opts, cb) => {
        calls.push([bin, args])
        if (bin === brewBin && args[0] === 'upgrade') {
          version = '2026.12.12'
          return setImmediate(() => cb(null, '==> Upgrading yt-dlp 2026.08.19 -> 2026.12.12', ''))
        }
        return setImmediate(() => cb(null, `${version}\n`, ''))
      },
    },
  })

  const res = await binaries.updateYtdlp()
  assert.equal(res.ok, true)
  assert.equal(res.method, 'homebrew')
  assert.equal(res.beforeVersion, '2026.08.19')
  assert.equal(res.afterVersion, '2026.12.12')
  assert.match(res.message, /2026\.08\.19.*2026\.12\.12/)
  assert.ok(calls.some(([b, a]) => b === brewBin && a[0] === 'upgrade' && a[1] === 'yt-dlp'))
})

test('updateYtdlp falls back to pip when standalone -U reports PyPi/pip installation', async () => {
  if (process.platform === 'win32') return
  const ytdlpBin = '/custom/bin/yt-dlp'
  const prevPath = process.env.PATH
  process.env.PATH = '/custom/bin'
  let version = '2026.08.19'
  const calls = []

  const binaries = loadFresh({
    fs: {
      constants: fs.constants,
      realpathSync: (p) => p,
      readFileSync: () => '#!/usr/bin/python3\n',
      statSync: (p) => {
        if (p === ytdlpBin || p === '/custom/bin/python3') return { isFile: () => true }
        throw new Error('missing')
      },
      accessSync() {},
    },
    child_process: {
      execFile: (bin, args, _opts, cb) => {
        calls.push([bin, args])
        if (bin === ytdlpBin && args[0] === '-U') {
          return setImmediate(() => cb(new Error('exit 1'), '', 'ERROR: You installed yt-dlp with pip or using the wheel from PyPi; Use that to update'))
        }
        if (args[0] === '-m' && args[1] === 'pip') {
          version = '2026.12.12'
          return setImmediate(() => cb(null, 'Successfully installed yt-dlp-2026.12.12', ''))
        }
        return setImmediate(() => cb(null, `${version}\n`, ''))
      },
    },
  })

  try {
    const res = await binaries.updateYtdlp()
    assert.equal(res.ok, true)
    assert.equal(res.method, 'pip')
    assert.ok(calls.some(([, a]) => a.includes('pip') && a.includes('yt-dlp')))
  } finally {
    process.env.PATH = prevPath
  }
})

test('detectExtraTools parses JS runtime, yt-dlp flags, impersonate targets, streamlink and gallery-dl', async () => {
  const dir = '/mock/tools/bin'
  const prevPath = process.env.PATH
  process.env.PATH = dir
  const files = new Set(['yt-dlp', 'deno', 'streamlink', 'gallery-dl'].map((f) => path.join(dir, f + (process.platform === 'win32' ? '.exe' : ''))))
  const binaries = loadFresh({
    fs: {
      constants: fs.constants,
      realpathSync: (p) => p,
      readFileSync: () => '',
      statSync: (p) => {
        if (!files.has(p)) throw new Error('missing')
        return { isFile: () => true }
      },
      accessSync() {},
    },
    child_process: {
      execFile: (bin, args, _opts, cb) => {
        const name = path.basename(bin)
        if (name.startsWith('yt-dlp') && args[0] === '--version') return setImmediate(() => cb(null, '2026.12.12\n', ''))
        if (name.startsWith('yt-dlp') && args[0] === '--help') {
          return setImmediate(() => cb(null, '  --js-runtimes RUNTIME\n  --remote-components COMP\n  --impersonate CLIENT\n', ''))
        }
        if (name.startsWith('yt-dlp') && args[0] === '--list-impersonate-targets') {
          return setImmediate(() => cb(null, [
            '[info] Available impersonate targets',
            'Client          OS           Source',
            '--------------------------------------',
            'Chrome-133      Macos-15     curl_cffi',
            'Chrome-136      Macos-15     curl_cffi',
            'Safari-18.4     Ios-18.4     curl_cffi (unavailable)',
            'Firefox-135     Macos-14     curl_cffi',
          ].join('\n'), ''))
        }
        if (name.startsWith('deno')) return setImmediate(() => cb(null, 'deno 2.1.4\n', ''))
        if (name.startsWith('streamlink')) return setImmediate(() => cb(null, 'streamlink 7.1.2\n', ''))
        if (name.startsWith('gallery-dl')) return setImmediate(() => cb(null, '1.28.5\n', ''))
        return setImmediate(() => cb(new Error('unexpected'), '', ''))
      },
    },
  })

  try {
    const extra = await binaries.detectExtraTools({ force: true })
    assert.equal(extra.jsRuntime.name, 'deno')
    assert.equal(extra.ytdlpFlags.jsRuntimes, true)
    assert.equal(extra.ytdlpFlags.remoteComponents, true)
    assert.equal(extra.ytdlpFlags.impersonate, true)
    assert.deepEqual(extra.impersonate.targets, ['Chrome-133', 'Chrome-136', 'Firefox-135'])
    assert.equal(extra.impersonate.supported, true)
    assert.equal(extra.streamlink.runnable, true)
    assert.equal(extra.galleryDl.runnable, true)
  } finally {
    process.env.PATH = prevPath
  }
})

test.after(() => fs.rmSync(root, { recursive: true, force: true }))
