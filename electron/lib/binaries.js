'use strict'

// Locating yt-dlp / ffmpeg, on macOS and Windows alike.
//
// The important macOS detail: a GUI Electron app does NOT inherit the shell's
// PATH, so /opt/homebrew/bin is invisible unless we add it ourselves. Every
// child process in this app is spawned with the env from toolEnv().

const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')
const { app } = require('electron')

const IS_WIN = process.platform === 'win32'
const EXE = IS_WIN ? '.exe' : ''

/** Directories we search in addition to PATH. */
function extraDirs() {
  if (IS_WIN) {
    const dirs = []
    if (process.env.LOCALAPPDATA) {
      dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps'))
      dirs.push(path.join(process.env.LOCALAPPDATA, 'Programs'))
      dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'))
    }
    if (process.env.USERPROFILE) {
      dirs.push(path.join(process.env.USERPROFILE, 'scoop', 'shims'))
      dirs.push(path.join(process.env.USERPROFILE, '.deno', 'bin'))
      dirs.push(path.join(process.env.USERPROFILE, '.bun', 'bin'))
    }
    if (process.env.ProgramData) {
      dirs.push(path.join(process.env.ProgramData, 'chocolatey', 'bin'))
    }
    if (process.env.ProgramFiles) dirs.push(path.join(process.env.ProgramFiles, 'yt-dlp'))
    return dirs
  }
  const home = process.env.HOME || ''
  const dirs = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
    home ? path.join(home, '.local', 'bin') : '',
    home ? path.join(home, 'bin') : '',
    home ? path.join(home, '.deno', 'bin') : '',
    home ? path.join(home, '.bun', 'bin') : '',
  ].filter(Boolean)
  if (process.env.NVM_BIN) dirs.push(process.env.NVM_BIN)
  return dirs
}

/** Binaries shipped inside the packaged app (resources/bin/...). */
function bundledDirs() {
  const dirs = []
  try {
    if (process.resourcesPath) {
      dirs.push(path.join(process.resourcesPath, 'bin'))
      dirs.push(path.join(process.resourcesPath, 'bin', process.platform))
    }
  } catch {
    /* not packaged */
  }
  try {
    dirs.push(path.join(app.getAppPath(), 'resources', 'bin'))
  } catch {
    /* app not ready */
  }
  return dirs
}

/** Env for spawning tools: PATH widened so brew/winget installs are found. */
function toolEnv() {
  const sep = IS_WIN ? ';' : ':'
  const current = (process.env.PATH || '').split(sep).filter(Boolean)
  const merged = [...bundledDirs(), ...current, ...extraDirs()]
  const seen = new Set()
  const parts = merged.filter((d) => d && !seen.has(d) && seen.add(d))
  const env = { ...process.env, PATH: parts.join(sep) }
  // Routing belongs to the individual source. Shell/launcher proxy variables
  // must neither send direct jobs into a proxy nor bypass an explicit one via
  // NO_PROXY. Callers add the selected proxy explicitly after this baseline.
  for (const key of Object.keys(env)) if (/^(?:(?:https?|all|ftp|no)_proxy|NODE_USE_ENV_PROXY)$/i.test(key)) delete env[key]
  return env
}

function isExecutable(p) {
  try {
    const st = fs.statSync(p)
    if (!st.isFile()) return false
    if (IS_WIN) return true
    fs.accessSync(p, fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}

function locate(name) {
  const filename = name + EXE
  const sep = IS_WIN ? ';' : ':'
  const dirs = [...bundledDirs(), ...(process.env.PATH || '').split(sep), ...extraDirs()]
  for (const dir of dirs) {
    if (!dir) continue
    const candidate = path.join(dir, filename)
    if (isExecutable(candidate)) return candidate
  }
  return null
}

function inspectTool(binPath, args) {
  return new Promise((resolve) => {
    execFile(binPath, args, { env: toolEnv(), timeout: 12000, windowsHide: true }, (err, stdout, stderr) => {
      const output = String(stdout || stderr || '').trim()
      const runnable = !err && !!output
      resolve({ path: binPath, version: runnable ? output.split('\n')[0].slice(0, 300) : null, runnable,
        error: runnable ? null : err?.killed ? 'Araç yanıt vermedi. Kurulumu kontrol edip yeniden denetle.' : 'Araç bulundu ancak çalıştırılamadı. Kurulumu kontrol edip yeniden denetle.' })
    })
  })
}

let cache = null, checking = null
let extraCache = null, extraChecking = null

const INSTALL_LABELS = {
  homebrew: 'Homebrew',
  pipx: 'pipx',
  uv: 'uv',
  pip: 'pip',
  winget: 'winget',
  scoop: 'Scoop',
  choco: 'Chocolatey',
  standalone: 'Bağımsız',
}

function safeRealpath(p) {
  try {
    if (typeof fs.realpathSync === 'function') return fs.realpathSync(p)
  } catch { /* ignore */ }
  return p
}

function safeReadHead(p, bytes = 256) {
  try {
    if (typeof fs.openSync === 'function' && typeof fs.readSync === 'function' && typeof fs.closeSync === 'function') {
      const fd = fs.openSync(p, 'r')
      try {
        const buf = Buffer.alloc(bytes)
        const n = fs.readSync(fd, buf, 0, bytes, 0)
        return buf.subarray(0, n).toString('utf8')
      } finally {
        fs.closeSync(fd)
      }
    }
    if (typeof fs.readFileSync === 'function') {
      return String(fs.readFileSync(p, 'utf8')).slice(0, bytes)
    }
  } catch { /* ignore */ }
  return ''
}

function detectYtdlpInstallMethod(binPath) {
  if (!binPath) return { method: 'standalone', label: INSTALL_LABELS.standalone }
  const real = safeRealpath(binPath)
  const norm = String(binPath).replace(/\\/g, '/').toLowerCase()
  const normReal = String(real).replace(/\\/g, '/').toLowerCase()

  if (!IS_WIN) {
    if (
      /\/cellar\/yt-dlp\//.test(normReal) ||
      /\/(?:opt\/homebrew|usr\/local)\/cellar\/yt-dlp\//.test(normReal) ||
      ((norm.startsWith('/opt/homebrew/') || normReal.startsWith('/opt/homebrew/')) && locate('brew'))
    ) {
      if (locate('brew')) return { method: 'homebrew', label: INSTALL_LABELS.homebrew }
    }
    if (/\/pipx\/venvs\/yt-dlp\//.test(normReal) && locate('pipx')) {
      return { method: 'pipx', label: INSTALL_LABELS.pipx }
    }
    if (/\/uv\/tools\/yt-dlp\//.test(normReal) && locate('uv')) {
      return { method: 'uv', label: INSTALL_LABELS.uv }
    }
    const head = safeReadHead(real, 256)
    const shebang = head.match(/^#!\s*(.+?)(?:\r?\n|$)/)?.[1]?.trim() || ''
    if (shebang && /python/i.test(shebang)) {
      const pythonBin = shebang.split(/\s+/)[0]
      const pythonPath = pythonBin === '/usr/bin/env' ? (shebang.split(/\s+/)[1] || 'python3') : pythonBin
      if (/\/cellar\/yt-dlp\//.test(pythonPath.toLowerCase()) && locate('brew')) {
        return { method: 'homebrew', label: INSTALL_LABELS.homebrew }
      }
      if (/\/pipx\/venvs\/yt-dlp\//.test(pythonPath.toLowerCase()) && locate('pipx')) {
        return { method: 'pipx', label: INSTALL_LABELS.pipx }
      }
      if (/\/uv\/tools\/yt-dlp\//.test(pythonPath.toLowerCase()) && locate('uv')) {
        return { method: 'uv', label: INSTALL_LABELS.uv }
      }
      return { method: 'pip', label: INSTALL_LABELS.pip, pythonPath }
    }
    return { method: 'standalone', label: INSTALL_LABELS.standalone }
  }

  // Windows
  if (/\/scoop\/apps\/yt-dlp\//.test(normReal) && locate('scoop')) {
    return { method: 'scoop', label: INSTALL_LABELS.scoop }
  }
  if (/\/chocolatey\//.test(normReal) && locate('choco')) {
    return { method: 'choco', label: INSTALL_LABELS.choco }
  }
  if ((/\/microsoft\/winget\//.test(normReal) || /\/windowsapps\//.test(norm) || /\/microsoft\/winget\//.test(norm)) && locate('winget')) {
    return { method: 'winget', label: INSTALL_LABELS.winget }
  }
  if (/\/scripts\/yt-dlp\.exe$/.test(normReal)) {
    const siblingPy = path.join(path.dirname(real), 'python.exe')
    const parentPy = path.join(path.dirname(path.dirname(real)), 'python.exe')
    const pythonPath = isExecutable(siblingPy) ? siblingPy : isExecutable(parentPy) ? parentPy : null
    if (pythonPath) return { method: 'pip', label: INSTALL_LABELS.pip, pythonPath }
  }
  return { method: 'standalone', label: INSTALL_LABELS.standalone }
}

function clearExtraToolsCache() {
  extraCache = null
}

function runRaw(binPath, args, timeout = 10000) {
  return new Promise((resolve) => {
    execFile(binPath, args, { env: toolEnv(), timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

function parseImpersonateTargets(output) {
  const targets = []
  const lines = String(output || '').split(/\r?\n/)
  let pastHeader = false
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) {
      if (pastHeader && targets.length) break
      continue
    }
    if (/^-{3,}/.test(line)) { pastHeader = true; continue }
    if (!pastHeader) continue
    if (/\(unavailable\)/i.test(line)) continue
    if (/^(?:WARNING|ERROR|It |You |To )/i.test(line)) break
    const cols = line.split(/\s+/)
    if (cols.length < 3) continue
    const token = cols[0]
    if (token && /^(?:chrome|safari|firefox|edge|tor|opera)(?:[-._][0-9a-z._-]+)?$/i.test(token) && !targets.includes(token)) {
      targets.push(token)
    }
  }
  return targets
}

function probeLocalPoTokenProvider() {
  return new Promise((resolve) => {
    let req
    let settled = false
    const finish = (available, version = null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ available, endpoint: 'http://127.0.0.1:4416', version })
    }
    const timer = setTimeout(() => { try { req?.destroy() } catch {} finish(false) }, 400)
    timer.unref?.()
    try {
      const http = require('http')
      req = http.get('http://127.0.0.1:4416/ping', (res) => {
        let body = ''
        res.on('data', (c) => { body += c; if (body.length > 2048) res.destroy() })
        res.once('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            let ver = null
            try { ver = JSON.parse(body)?.server_uptime !== undefined ? (JSON.parse(body)?.version || 'aktif') : null } catch {}
            finish(true, ver || 'aktif')
          } else {
            finish(false)
          }
        })
        res.once('error', () => finish(false))
      })
      req.on('error', () => finish(false))
    } catch {
      finish(false)
    }
  })
}

async function detectExtraTools({ force = false } = {}) {
  if (extraCache && !force) return extraCache
  if (extraChecking) return extraChecking
  extraChecking = (async () => {
    const tools = await detectTools()
    let jsRuntime = null
    for (const name of ['deno', 'node', 'bun', 'qjs']) {
      const binPath = locate(name)
      if (!binPath) continue
      const res = await runRaw(binPath, ['--version'], 6000)
      if (res.err) continue
      const version = (res.stdout || res.stderr).trim().split(/\r?\n/)[0]?.slice(0, 80) || ''
      jsRuntime = { name: name === 'qjs' ? 'quickjs' : name, path: binPath, version, arg: `${name === 'qjs' ? 'quickjs' : name}:${binPath}` }
      break
    }

    const ytdlpFlags = { jsRuntimes: false, remoteComponents: false, impersonate: false }
    let targets = []
    if (tools?.ytdlp?.runnable && tools.ytdlp.path) {
      const help = await runRaw(tools.ytdlp.path, ['--help'], 10000)
      const helpText = `${help.stdout}\n${help.stderr}`
      ytdlpFlags.jsRuntimes = /--js-runtimes\b/.test(helpText)
      ytdlpFlags.remoteComponents = /--remote-components\b/.test(helpText)
      ytdlpFlags.impersonate = /--impersonate\b/.test(helpText)
      if (ytdlpFlags.impersonate) {
        const list = await runRaw(tools.ytdlp.path, ['--list-impersonate-targets'], 8000)
        targets = parseImpersonateTargets(list.stdout || '')
      }
    }

    const streamlinkPath = locate('streamlink')
    const streamlink = streamlinkPath ? await inspectTool(streamlinkPath, ['--version']) : null
    const galleryDlPath = locate('gallery-dl')
    const galleryDl = galleryDlPath ? await inspectTool(galleryDlPath, ['--version']) : null
    const nm3u8Path = locate('N_m3u8DL-RE') || locate('n_m3u8dl-re')
    const nM3u8dlRe = nm3u8Path ? await inspectTool(nm3u8Path, ['--version']) : null
    const poTokenProvider = await probeLocalPoTokenProvider()

    extraCache = {
      jsRuntime,
      impersonate: { supported: ytdlpFlags.impersonate && targets.length > 0, targets },
      ytdlpFlags,
      streamlink: streamlink ? { path: streamlink.path, version: streamlink.version, runnable: streamlink.runnable } : null,
      galleryDl: galleryDl ? { path: galleryDl.path, version: galleryDl.version, runnable: galleryDl.runnable } : null,
      nM3u8dlRe: nM3u8dlRe ? { path: nM3u8dlRe.path, version: nM3u8dlRe.version, runnable: nM3u8dlRe.runnable } : null,
      poTokenProvider,
      installHint: IS_WIN
        ? 'winget install DenoLand.Deno ; pip install -U streamlink gallery-dl'
        : 'brew install deno streamlink gallery-dl',
    }
    return extraCache
  })()
  try { return await extraChecking } finally { extraChecking = null }
}

async function detectTools({ force = false } = {}) {
  if (cache && !force) return cache
  if (checking) return checking
  checking = (async () => {
    const ytdlpPath = locate('yt-dlp'), ffmpegFound = locate('ffmpeg')
    let ffprobeFound = locate('ffprobe')
    if (!ffprobeFound && ffmpegFound) {
      const sibling = path.join(path.dirname(ffmpegFound), `ffprobe${EXE}`)
      if (isExecutable(sibling)) ffprobeFound = sibling
    }
    const [ytdlp, ffmpeg, ffprobe] = await Promise.all([
      ytdlpPath ? inspectTool(ytdlpPath, ['--version']) : null,
      ffmpegFound ? inspectTool(ffmpegFound, ['-version']) : null,
      ffprobeFound ? inspectTool(ffprobeFound, ['-version']) : null,
    ])
    if (ytdlp) {
      const info = detectYtdlpInstallMethod(ytdlp.path)
      ytdlp.installMethod = info.method
      ytdlp.installLabel = info.label
    }
    if (ffmpeg?.version) ffmpeg.version = ffmpeg.version.replace(/^ffmpeg version\s*/i, '').split(' ')[0]
    if (ffprobe?.version) ffprobe.version = ffprobe.version.replace(/^ffprobe version\s*/i, '').split(' ')[0]
    cache = { ytdlp, ffmpeg, ffprobe, platform: process.platform,
      installHint: IS_WIN ? 'winget install yt-dlp.yt-dlp ; winget install Gyan.FFmpeg' : 'brew install yt-dlp ffmpeg' }
    return cache
  })()
  try { return await checking } finally { checking = null }
}

function ytdlpPathOrThrow() {
  if (cache?.ytdlp?.runnable === false) { const err = new Error('yt-dlp bulundu ancak çalıştırılamıyor. Ayarlar → Araçlar bölümünü kontrol et.'); err.code = 'NO_YTDLP'; throw err }
  const p = cache && cache.ytdlp ? cache.ytdlp.path : locate('yt-dlp')
  if (!p) {
    const err = new Error('yt-dlp bulunamadı')
    err.code = 'NO_YTDLP'
    throw err
  }
  return p
}

function ffmpegPath() {
  if (cache?.ffmpeg?.runnable === false) return null
  return cache && cache.ffmpeg ? cache.ffmpeg.path : locate('ffmpeg')
}

function ffprobePath() {
  if (cache?.ffprobe?.runnable === false) return null
  if (cache && cache.ffprobe) return cache.ffprobe.path
  const direct = locate('ffprobe')
  if (direct) return direct
  const ff = ffmpegPath()
  if (ff) {
    const sibling = path.join(path.dirname(ff), `ffprobe${EXE}`)
    if (isExecutable(sibling)) return sibling
  }
  return null
}

function updateCommandFor(info, binPath) {
  switch (info.method) {
    case 'homebrew': {
      const brew = locate('brew')
      return brew ? { cmd: brew, args: ['upgrade', 'yt-dlp'], timeout: 180000, method: 'homebrew', label: INSTALL_LABELS.homebrew } : null
    }
    case 'pipx': {
      const pipx = locate('pipx')
      return pipx ? { cmd: pipx, args: ['upgrade', 'yt-dlp'], timeout: 180000, method: 'pipx', label: INSTALL_LABELS.pipx } : null
    }
    case 'uv': {
      const uv = locate('uv')
      return uv ? { cmd: uv, args: ['tool', 'upgrade', 'yt-dlp'], timeout: 180000, method: 'uv', label: INSTALL_LABELS.uv } : null
    }
    case 'pip': {
      const py = info.pythonPath || locate('python3') || locate('python')
      return py ? { cmd: py, args: ['-m', 'pip', 'install', '-U', 'yt-dlp'], timeout: 180000, method: 'pip', label: INSTALL_LABELS.pip } : null
    }
    case 'winget': {
      const winget = locate('winget')
      return winget ? { cmd: winget, args: ['upgrade', '--id', 'yt-dlp.yt-dlp', '--accept-source-agreements', '--accept-package-agreements'], timeout: 180000, method: 'winget', label: INSTALL_LABELS.winget } : null
    }
    case 'scoop': {
      const scoop = locate('scoop')
      return scoop ? { cmd: scoop, args: ['update', 'yt-dlp'], timeout: 180000, method: 'scoop', label: INSTALL_LABELS.scoop } : null
    }
    case 'choco': {
      const choco = locate('choco')
      return choco ? { cmd: choco, args: ['upgrade', 'yt-dlp', '-y'], timeout: 180000, method: 'choco', label: INSTALL_LABELS.choco } : null
    }
    default:
      return { cmd: binPath, args: ['-U'], timeout: 120000, method: 'standalone', label: INSTALL_LABELS.standalone }
  }
}

function isAlreadyUpToDate(out) {
  return /already installed|already up[- ]to[- ]date|is up to date|requirement already satisfied|no applicable update found|no available upgrade found/i.test(String(out || ''))
}

function isManagedError(out) {
  return /installed.*with pip|using the wheel|installed by|package manager|not.*writable|permission denied/i.test(String(out || ''))
}

function fallbackUpdateCommand(binPath) {
  const real = safeRealpath(binPath)
  const norm = `${binPath}\n${real}`.replace(/\\/g, '/').toLowerCase()
  if (!IS_WIN && (/\/opt\/homebrew\//.test(norm) || /\/usr\/local\/cellar\//.test(norm))) {
    const brew = locate('brew')
    if (brew) return { cmd: brew, args: ['upgrade', 'yt-dlp'], timeout: 180000, method: 'homebrew', label: INSTALL_LABELS.homebrew }
  }
  const head = safeReadHead(real, 256)
  const shebang = head.match(/^#!\s*(.+?)(?:\r?\n|$)/)?.[1]?.trim() || ''
  if (shebang && /python/i.test(shebang)) {
    const pythonBin = shebang.split(/\s+/)[0]
    const py = pythonBin === '/usr/bin/env' ? (shebang.split(/\s+/)[1] || locate('python3')) : pythonBin
    if (py) return { cmd: py, args: ['-m', 'pip', 'install', '-U', 'yt-dlp'], timeout: 180000, method: 'pip', label: INSTALL_LABELS.pip }
  }
  return null
}

/** Update yt-dlp using the package manager that owns it, or `-U` for standalone binaries. */
async function updateYtdlp() {
  let bin
  try {
    bin = ytdlpPathOrThrow()
  } catch (err) {
    return { ok: false, message: err.message || 'yt-dlp bulunamadı.', beforeVersion: null, afterVersion: null, method: 'unknown' }
  }
  const beforeTools = await detectTools()
  const beforeVersion = beforeTools?.ytdlp?.version || null
  const info = detectYtdlpInstallMethod(bin)
  let spec = updateCommandFor(info, bin) || { cmd: bin, args: ['-U'], timeout: 120000, method: 'standalone', label: INSTALL_LABELS.standalone }

  let res = await runRaw(spec.cmd, spec.args, spec.timeout)
  let out = `${res.stdout || ''}\n${res.stderr || ''}`.trim()

  if (spec.method === 'standalone' && res.err && isManagedError(out)) {
    const fb = fallbackUpdateCommand(bin)
    if (fb) {
      spec = fb
      res = await runRaw(spec.cmd, spec.args, spec.timeout)
      out = `${res.stdout || ''}\n${res.stderr || ''}`.trim()
    }
  }

  clearExtraToolsCache()
  const afterTools = await detectTools({ force: true })
  const afterVersion = afterTools?.ytdlp?.version || null
  const upToDate = isAlreadyUpToDate(out) && (!beforeVersion || !afterVersion || beforeVersion === afterVersion)

  if (res.err && !upToDate) {
    const managed = spec.method === 'standalone' && isManagedError(out)
    const tail = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-2).join(' ')
    return {
      ok: false,
      beforeVersion,
      afterVersion,
      method: spec.method,
      message: managed
        ? `Bu yt-dlp bir paket yöneticisiyle kurulmuş. ${IS_WIN ? 'Kurulum yaptığın paket yöneticisinden güncelle.' : 'Terminalden güncelle: brew upgrade yt-dlp'}`
        : tail || 'Güncelleme çalıştırılamadı.',
    }
  }

  if (beforeVersion && afterVersion && beforeVersion !== afterVersion) {
    return {
      ok: true,
      beforeVersion,
      afterVersion,
      method: spec.method,
      message: `yt-dlp güncellendi: ${beforeVersion} → ${afterVersion} (${spec.label})`,
    }
  }
  if (upToDate || (beforeVersion && afterVersion && beforeVersion === afterVersion)) {
    return {
      ok: true,
      beforeVersion,
      afterVersion,
      method: spec.method,
      message: afterVersion ? `yt-dlp zaten güncel (${afterVersion} · ${spec.label}).` : `yt-dlp zaten güncel (${spec.label}).`,
    }
  }
  const tail = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-2).join(' ')
  return {
    ok: true,
    beforeVersion,
    afterVersion,
    method: spec.method,
    message: tail || `yt-dlp güncellendi (${spec.label}).`,
  }
}

module.exports = {
  detectTools,
  detectExtraTools,
  clearExtraToolsCache,
  detectYtdlpInstallMethod,
  toolEnv,
  ytdlpPathOrThrow,
  ffmpegPath,
  ffprobePath,
  updateYtdlp,
  locate,
  IS_WIN,
}
