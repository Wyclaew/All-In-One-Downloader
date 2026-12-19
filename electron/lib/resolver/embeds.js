'use strict'

const { activeBlocker } = require('./context')
const { isHttp } = require('./decoders')

const NATIVE_EMBED_HOST =
  /^https?:\/\/(?:[\w-]+\.)*(?:youtube\.com\/embed|youtube-nocookie\.com\/embed|player\.vimeo\.com|dailymotion\.com\/embed|geo\.dailymotion\.com\/player|ok\.ru\/videoembed|vk\.com\/video_ext|player\.twitch\.tv|rutube\.ru\/play|rumble\.com\/embed|odysee\.com\/\$\/embed|fast\.wistia\.net|wistia\.(?:com|net)|loom\.com\/embed|streamable\.com|archive\.org\/embed|w\.soundcloud\.com\/player|tiktok\.com\/embed)/i

const EMBED_HOST =
  /^https?:\/\/(?:[\w-]+\.)*(?:youtube\.com\/embed|youtube-nocookie\.com\/embed|youtu\.be|player\.vimeo\.com|dailymotion\.com\/(?:embed|player)|ok\.ru\/videoembed|vk\.com\/video_ext|vkvideo\.ru|facebook\.com\/plugins\/video|player\.twitch\.tv|kick\.com|loom\.com|streamable\.com|sproutvideo\.com|wistia\.(?:com|net)|fast\.wistia\.net|play\.vidyard\.com|players\.brightcove\.net|cdn\.jwplayer\.com|content\.jwplatform\.com|kaltura\.com|rutube\.ru\/play|bitchute\.com\/embed|odysee\.com\/\$\/embed|archive\.org\/embed|w\.soundcloud\.com\/player|iframe\.mediadelivery\.net|iframe\.videodelivery\.net|cloudflarestream\.com|embed\.mux\.com|stream\.mux\.com|embed\.redtube|players\.akamai|rumble\.com\/embed|geo\.dailymotion\.com\/player|tiktok\.com\/embed|embed\.ted\.com|[\w.-]+\/videos\/embed\/[0-9a-f-]{8,}|my\.mail\.ru\/video\/embed|coub\.com\/embed|vidmoly\.|voe\.sx|filemoon\.|dood\.|streamtape\.|mixdrop\.|sibnet\.ru|mp4upload\.com|sendvid\.com|vidoza\.|uqload\.|streamwish\.|vidhide\.|lulustream\.|turbovid\.|closeload\.|rapidrame\.)/i

const EMBED_REWRITES = [
  [/^https?:\/\/(?:www\.)?vimeo\.com\/(?:manage\/videos\/)?(\d+)/i, (m) => `https://player.vimeo.com/video/${m[1]}`],
  [/^https?:\/\/(?:www\.)?dailymotion\.com\/video\/([a-z0-9]+)/i, (m) => `https://www.dailymotion.com/embed/video/${m[1]}`],
  [/^https?:\/\/dai\.ly\/([a-z0-9]+)/i, (m) => `https://www.dailymotion.com/embed/video/${m[1]}`],
  [/^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:.*&)?v=([\w-]{6,})/i, (m) => `https://www.youtube.com/embed/${m[1]}`],
  [/^https?:\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([\w-]{6,})/i, (m) => `https://www.youtube.com/watch?v=${m[1]}`],
  [/^https?:\/\/(?:www\.|m\.)?youtube\.com\/live\/([\w-]{6,})/i, (m) => `https://www.youtube.com/watch?v=${m[1]}`],
  [/^https?:\/\/youtu\.be\/([\w-]{6,})/i, (m) => `https://www.youtube.com/embed/${m[1]}`],
  [/^https?:\/\/(?:www\.)?ok\.ru\/video\/(\d+)/i, (m) => `https://ok.ru/videoembed/${m[1]}`],
  [/^https?:\/\/(?:www\.)?vkvideo\.ru\/video(-?\d+)_(\d+)/i, (m) => `https://vk.com/video_ext.php?oid=${m[1]}&id=${m[2]}`],
  [/^https?:\/\/(?:www\.)?bitchute\.com\/video\/([\w-]+)/i, (m) => `https://www.bitchute.com/embed/${m[1]}/`],
  [/^https?:\/\/rutube\.ru\/video\/(\w+)/i, (m) => `https://rutube.ru/play/embed/${m[1]}`],
  [/^https?:\/\/(?:www\.)?twitch\.tv\/videos\/(\d+)/i, (m) => `https://player.twitch.tv/?video=${m[1]}&parent=twitch.tv`],
  [/^https?:\/\/(?:www\.)?archive\.org\/details\/([\w.-]+)/i, (m) => `https://archive.org/embed/${m[1]}`],
]

function embedCandidatesFor(url) {
  const out = []
  for (const [pattern, build] of EMBED_REWRITES) {
    const match = String(url).match(pattern)
    if (!match) continue
    const embed = build(match)
    if (isHttp(embed) && embed !== url) out.push(embed)
  }
  return out
}

function usablePlayerFrame(url, blocker = activeBlocker()) {
  if (!isHttp(url) || blocker.shouldBlock(url) || blocker.isAdMedia(url)) return false
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    const full = `${host}${parsed.pathname.toLowerCase()}`
    if (/^(?:sync|usync|match|pixel)\./i.test(host) || /^\/(?:cdn-cgi|(?:cookie|user)[-_]?sync|sync|usync|pixel)(?:\/|\.|$)/i.test(parsed.pathname)) return false
    if (/(?:^|\.)(?:disqus\.com|challenges\.cloudflare\.com|hcaptcha\.com|accounts\.google\.com|tawk\.to|crisp\.chat|smartsupp\.com|livechatinc\.com|chatango\.com)$/i.test(host)) return false
    if (/(?:^|\.)(?:intercom\.io|intercomcdn\.com|zendesk\.com|zdassets\.com)$/i.test(host)) return false
    if (/^facebook\.com\/plugins\/(?:like|page|comments|share)/i.test(full.replace(/^www\./, ''))) return false
    if (/^platform\.twitter\.com\/widgets/i.test(full)) return false
    if (/^discord\.com\/widget/i.test(full)) return false
    if (/recaptcha/i.test(full)) return false
    return true
  } catch { return false }
}

function authenticationGateOf(markup, evidence = {}) {
  if (evidence.accessRequired) return true
  const text = String(markup).slice(0, 65536).replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>|<[^>]+>/gi, ' ').replace(/\s+/g, ' ')
  return /(?:\b(?:login|sign.?in|registration|membership)\s+(?:is\s+)?required\b|(?:you\s+(?:must|need to)\s+(?:sign in|log in|register|create an account)).{0,60}(?:watch|view|continue|video|content)|(?:sign in|log in|register).{0,50}to\s+(?:watch|view|continue)|(?:izlemek|izleyebilmek|görüntülemek|erişmek|bu içerik|bu video).{0,100}(?:giriş yap|üye ol|kayıt ol))/i.test(text)
}

module.exports = {
  EMBED_HOST,
  NATIVE_EMBED_HOST,
  EMBED_REWRITES,
  embedCandidatesFor,
  usablePlayerFrame,
  authenticationGateOf,
}
