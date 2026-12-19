'use strict'

// Adaptive yt-dlp invocation strategies and safe flag validation.

const YOUTUBE_HOST_RE = /(?:^|\.)(?:youtube\.com|youtu\.be|music\.youtube\.com|youtube-nocookie\.com)$/i

const DEDICATED_HOST_RE = /(?:^|\.)(?:youtube\.com|youtu\.be|music\.youtube\.com|youtube-nocookie\.com|vimeo\.com|soundcloud\.com|tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com|instagram\.com|instagr\.am|twitch\.tv|dailymotion\.com|dai\.ly|facebook\.com|fb\.watch|twitter\.com|x\.com|threads\.net|threads\.com|bsky\.app|bilibili\.com|b23\.tv|reddit\.com|redd\.it|v\.redd\.it|rumble\.com|odysee\.com|kick\.com|ok\.ru|vk\.com|vkvideo\.ru|rutube\.ru|loom\.com|streamable\.com|pinterest\.com|pin\.it|linkedin\.com|ted\.com|bandcamp\.com|mixcloud\.com|nicovideo\.jp|crunchyroll\.com|nebula\.tv|medal\.tv|wistia\.com|archive\.org|bitchute\.com|pixeldrain\.com|patreon\.com|arte\.tv|bbc\.co\.uk|bbc\.com|xhslink\.com|xiaohongshu\.com|douyin\.com)$/i

const SHORTENER_HOST_RE = /^(?:www\.)?(?:t\.co|bit\.ly|tinyurl\.com|goo\.gl|ow\.ly|is\.gd|buff\.ly|cutt\.ly|rb\.gy|shorturl\.at|l\.instagram\.com|l\.facebook\.com|out\.reddit\.com)$/i

function isDedicatedExtractorHost(url) {
  return DEDICATED_HOST_RE.test(hostOfUrl(url))
}

function isShortenerUrl(url) {
  return SHORTENER_HOST_RE.test(hostOfUrl(url))
}

const ALLOWED_YTDLP_FLAGS = new Map([
  ['--extractor-args', /^[a-z0-9_]+:[a-z0-9_.,=:/+-]{1,200}$/i],
  ['--impersonate', /^[a-z0-9._-]{1,64}(?::[a-z0-9._-]{1,64})?$/i],
  ['--js-runtimes', /^(?:deno|node|bun|quickjs)(?::[^\u0000-\u001f]{1,512})?$/i],
  ['--remote-components', /^ejs:(?:github|npm)$/i],
])

function hostOfUrl(url) {
  try {
    return new URL(String(url || '')).hostname.toLowerCase()
  } catch {
    return ''
  }
}

function isYouTubeUrl(url) {
  return YOUTUBE_HOST_RE.test(hostOfUrl(url))
}

function isCookieFailure(text) {
  return /cookies? (?:database|file)|cookiesfrombrowser|could not find .* cookies|çerez veritaban/i.test(
    String(text || '')
  )
}

function isHumanChallengeError(text) {
  return /cf-mitigated|cloudflare|turnstile|captcha|verify you are human|just a moment/i.test(
    String(text || '')
  )
}

function isRetryableWithoutCookies(text) {
  const blob = String(text || '')
  if (isCookieFailure(blob)) return true
  return /http error 40[13]\b|\b403 forbidden|\b401 unauthorized|sign in to confirm|the page needs to be reloaded|requested format is not available|only images are available|n challenge solving failed|nsig extraction failed/i.test(
    blob
  )
}

function isImpersonateRetryable(text) {
  const blob = String(text || '')
  if (isHumanChallengeError(blob)) return false
  return /http error 403|forbidden|ssl|tls|impersonat|unsupported url|unable to download webpage|connection reset|remote.*closed|handshake/i.test(
    blob
  )
}

function pickChromeTarget(targets) {
  if (!Array.isArray(targets) || !targets.length) return null
  const exact = targets.find((t) => /^chrome$/i.test(t))
  if (exact) return exact
  const chromes = targets.filter((t) => /^chrome[-._]/i.test(t))
  if (chromes.length) return chromes[chromes.length - 1]
  return targets[0]
}

function sanitizeYtdlpArgs(args) {
  if (!Array.isArray(args)) return []
  const clean = []
  for (let i = 0; i < args.length - 1; i += 2) {
    const flag = args[i]
    const value = args[i + 1]
    if (typeof flag !== 'string' || typeof value !== 'string') continue
    const rule = ALLOWED_YTDLP_FLAGS.get(flag)
    if (!rule || !rule.test(value)) continue
    clean.push(flag, value)
  }
  return clean
}

function baselineYtdlpArgs(url, extraTools) {
  const args = []
  if (extraTools?.ytdlpFlags?.jsRuntimes && extraTools?.jsRuntime?.arg) {
    args.push('--js-runtimes', extraTools.jsRuntime.arg)
  }
  if (isYouTubeUrl(url) && extraTools?.ytdlpFlags?.remoteComponents) {
    args.push('--remote-components', 'ejs:github')
  }
  return sanitizeYtdlpArgs(args)
}

function buildProbeStrategies(url, settings = {}, errorText = '', extraTools = null) {
  const blob = String(errorText || '')
  const hasCookies = !!settings.cookiesBrowser
  const out = []

  if (hasCookies && isRetryableWithoutCookies(blob)) {
    out.push({
      label: 'Çerezsiz yeniden deneniyor',
      noCookies: true,
      extraArgs: [],
    })
  }

  if (isYouTubeUrl(url)) {
    out.push({
      label: 'YouTube alternatif istemci deneniyor (TV/Embed)',
      noCookies: true,
      extraArgs: ['--extractor-args', 'youtube:player_client=tv,web_embedded,mweb'],
    })
    out.push({
      label: 'YouTube mobil istemci deneniyor',
      noCookies: true,
      extraArgs: ['--extractor-args', 'youtube:player_client=android_vr,ios,web_safari'],
    })
    if (hasCookies && /age|sign in|members|private/i.test(blob)) {
      out.push({
        label: 'YouTube oturumlu alternatif istemci deneniyor',
        noCookies: false,
        extraArgs: ['--extractor-args', 'youtube:player_client=tv,web_embedded'],
      })
    }
    return out.slice(0, 4)
  }

  const target = pickChromeTarget(extraTools?.impersonate?.targets)
  if (target && isImpersonateRetryable(blob)) {
    out.push({
      label: 'Tarayıcı TLS kimliğiyle yeniden deneniyor',
      noCookies: false,
      extraArgs: ['--impersonate', target],
    })
  }

  return out.slice(0, 4)
}

function buildDownloadFallbackArgs(url, errorText = '', extraTools = null, currentAttempt = 0) {
  const blob = String(errorText || '')
  if (isYouTubeUrl(url)) {
    const retryable = /the page needs to be reloaded|requested format is not available|http error 40[13]\b|only images are available|n challenge solving failed|nsig extraction failed|sign in to confirm/i.test(blob)
    if (!retryable) return null
    const chain = [
      {
        noCookies: true,
        extraArgs: ['--extractor-args', 'youtube:player_client=tv,web_embedded,mweb'],
        note: 'YouTube alternatif istemciyle (TV/Embed) yeniden deneniyor.',
      },
      {
        noCookies: true,
        extraArgs: ['--extractor-args', 'youtube:player_client=android_vr,ios,web_safari'],
        note: 'YouTube mobil istemciyle yeniden deneniyor.',
      },
    ]
    return chain[currentAttempt] || null
  }

  if (currentAttempt === 0 && isImpersonateRetryable(blob)) {
    const target = pickChromeTarget(extraTools?.impersonate?.targets)
    if (target) {
      return {
        noCookies: false,
        extraArgs: ['--impersonate', target],
        note: 'Tarayıcı TLS kimliğiyle yeniden deneniyor.',
      }
    }
  }
  return null
}

module.exports = {
  isYouTubeUrl,
  isDedicatedExtractorHost,
  isShortenerUrl,
  isCookieFailure,
  isHumanChallengeError,
  isRetryableWithoutCookies,
  isImpersonateRetryable,
  pickChromeTarget,
  sanitizeYtdlpArgs,
  baselineYtdlpArgs,
  buildProbeStrategies,
  buildDownloadFallbackArgs,
  ALLOWED_YTDLP_FLAGS,
}
