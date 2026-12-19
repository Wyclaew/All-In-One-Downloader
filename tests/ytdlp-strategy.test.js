'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  isYouTubeUrl,
  isRetryableWithoutCookies,
  isHumanChallengeError,
  isImpersonateRetryable,
  baselineYtdlpArgs,
  buildProbeStrategies,
  buildDownloadFallbackArgs,
  sanitizeYtdlpArgs,
} = require('../electron/lib/ytdlp-strategy')

const extraTools = {
  jsRuntime: { name: 'deno', path: '/opt/homebrew/bin/deno', version: 'deno 2.1.4', arg: 'deno:/opt/homebrew/bin/deno' },
  impersonate: { supported: true, targets: ['Chrome-133', 'Chrome-136', 'Firefox-135'] },
  ytdlpFlags: { jsRuntimes: true, remoteComponents: true, impersonate: true },
}

test('YouTube "page needs to be reloaded" triggers cookie-free retry and player_client fallbacks', () => {
  const url = 'https://www.youtube.com/watch?v=TDC7eVrkduY'
  assert.equal(isYouTubeUrl(url), true)
  assert.equal(isRetryableWithoutCookies('ERROR: [youtube] TDC7eVrkduY: The page needs to be reloaded.'), true)

  const strategies = buildProbeStrategies(url, { cookiesBrowser: 'chrome' }, 'The page needs to be reloaded.', extraTools)
  assert.ok(strategies.length >= 3)
  assert.equal(strategies[0].noCookies, true)
  assert.deepEqual(strategies[0].extraArgs, [])
  assert.ok(strategies[1].extraArgs.includes('youtube:player_client=tv,web_embedded,mweb'))
  assert.ok(strategies[2].extraArgs.includes('youtube:player_client=android_vr,ios,web_safari'))

  const fb0 = buildDownloadFallbackArgs(url, 'The page needs to be reloaded.', extraTools, 0)
  const fb1 = buildDownloadFallbackArgs(url, 'The page needs to be reloaded.', extraTools, 1)
  const fb2 = buildDownloadFallbackArgs(url, 'The page needs to be reloaded.', extraTools, 2)
  assert.equal(fb0.noCookies, true)
  assert.ok(fb0.extraArgs.includes('youtube:player_client=tv,web_embedded,mweb'))
  assert.ok(fb1.extraArgs.includes('youtube:player_client=android_vr,ios,web_safari'))
  assert.equal(fb2, null)
})

test('non-YouTube 403 triggers impersonate, while Cloudflare/Turnstile human challenge does not', () => {
  const url = 'https://video.example.org/watch/123'
  assert.equal(isYouTubeUrl(url), false)
  assert.equal(isImpersonateRetryable('HTTP Error 403: Forbidden'), true)
  assert.equal(isHumanChallengeError('cf-mitigated: challenge Cloudflare Turnstile'), true)
  assert.equal(isImpersonateRetryable('cf-mitigated: challenge HTTP Error 403'), false)

  const ok = buildProbeStrategies(url, {}, 'HTTP Error 403: Forbidden', extraTools)
  assert.equal(ok.length, 1)
  assert.deepEqual(ok[0].extraArgs, ['--impersonate', 'Chrome-136'])

  const blocked = buildProbeStrategies(url, {}, 'Cloudflare Turnstile verification required 403', extraTools)
  assert.equal(blocked.length, 0)
})

test('baselineYtdlpArgs attaches js-runtimes and remote-components only when supported', () => {
  const yt = baselineYtdlpArgs('https://youtu.be/abc123def45', extraTools)
  assert.deepEqual(yt, ['--js-runtimes', 'deno:/opt/homebrew/bin/deno', '--remote-components', 'ejs:github'])

  const other = baselineYtdlpArgs('https://example.org/video', extraTools)
  assert.deepEqual(other, ['--js-runtimes', 'deno:/opt/homebrew/bin/deno'])

  const disabled = baselineYtdlpArgs('https://youtu.be/abc123def45', { ytdlpFlags: { jsRuntimes: false, remoteComponents: false } })
  assert.deepEqual(disabled, [])
})

test('sanitizeYtdlpArgs drops arbitrary or unsafe flags', () => {
  assert.deepEqual(
    sanitizeYtdlpArgs(['--exec', 'rm -rf /', '--extractor-args', 'youtube:player_client=tv,web_embedded', '--impersonate', 'Chrome-136', '--cookies', '/tmp/evil']),
    ['--extractor-args', 'youtube:player_client=tv,web_embedded', '--impersonate', 'Chrome-136']
  )
})
