'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const { load } = require('./helpers.cjs')
const {
  sniffMediaMagic,
  rememberStreamHeaders,
  getStreamHeaders,
  clearStreamHeaders,
  fetchHeaders,
  describeStream,
} = require('../electron/lib/mediainfo')
const { isDedicatedExtractorHost, isShortenerUrl } = require('../electron/lib/ytdlp-strategy')
const resolver = load('electron/lib/resolver.js')

test('sniffMediaMagic identifies real media containers and rejects HTML/JSON/images', () => {
  assert.equal(sniffMediaMagic(Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])), 'mp4')
  assert.equal(sniffMediaMagic(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])), 'webm')
  assert.equal(sniffMediaMagic(Buffer.from([0x46, 0x4c, 0x56, 0x01, 0x05, 0x00, 0x00, 0x00])), 'flv')
  assert.equal(sniffMediaMagic(Buffer.from('OggS\x00\x02\x00\x00', 'ascii')), 'ogg')
  assert.equal(sniffMediaMagic(Buffer.from('ID3\x04\x00\x00\x00\x00', 'ascii')), 'mp3')
  assert.equal(sniffMediaMagic(Buffer.from('RIFF\x00\x00\x00\x00AVI ', 'ascii')), 'avi')
  assert.equal(sniffMediaMagic(Buffer.from('RIFF\x00\x00\x00\x00WAVE', 'ascii')), 'wav')

  assert.equal(sniffMediaMagic(Buffer.from('<!doctype html>')), null)
  assert.equal(sniffMediaMagic(Buffer.from('{"error":true}')), null)
  assert.equal(sniffMediaMagic(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), null)
  assert.equal(sniffMediaMagic(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), null)
  assert.equal(sniffMediaMagic(Buffer.from('GIF89a\x01\x00', 'ascii')), null)
  assert.equal(sniffMediaMagic(Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'ascii')), null)
  assert.equal(sniffMediaMagic(Buffer.from('%PDF-1.7', 'ascii')), null)
  assert.equal(sniffMediaMagic(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])), null)
})

test('describeStream accepts extensionless application/octet-stream MP4 via magic bytes without reading full body', async () => {
  let bytesSent = 0
  const mp4Chunk = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]),
    Buffer.alloc(1024),
  ])
  const server = http.createServer((req, res) => {
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(5 * 1024 * 1024), 'Accept-Ranges': 'bytes' })
      return res.end()
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(5 * 1024 * 1024) })
    bytesSent += mp4Chunk.length
    res.write(mp4Chunk)
    // Intentionally leave body open if caller fails to destroy early.
    const timer = setTimeout(() => { try { res.end() } catch {} }, 100)
    req.on('close', () => clearTimeout(timer))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  try {
    const info = await describeStream(`http://127.0.0.1:${port}/stream/opaque`, { kind: 'unknown' })
    assert.equal(info.kind, 'file')
    assert.equal(info.playable, true)
    assert.equal(info.live, false)
    assert.equal(info.filesize, 5 * 1024 * 1024)
    assert.ok(bytesSent <= 4096)
  } finally {
    server.closeAllConnections?.()
    server.close()
  }
})

test('rememberStreamHeaders forwards safe headers only for matching origin and strips CRLF', () => {
  clearStreamHeaders()
  const streamUrl = 'https://cdn.example.test/video/master.m3u8'
  rememberStreamHeaders(streamUrl, {
    Authorization: 'Bearer secret-token',
    'X-Playback-Session-Id': 'sess-123',
    'X-Evil': 'nope',
    'X-Token': 'bad\r\ninjected: 1',
  })
  assert.deepEqual(getStreamHeaders(streamUrl), {
    authorization: 'Bearer secret-token',
    'x-playback-session-id': 'sess-123',
  })
  const same = fetchHeaders(streamUrl, { userAgent: 'UA' })
  assert.equal(same.authorization, 'Bearer secret-token')
  const other = fetchHeaders('https://other.example.test/video/master.m3u8', { userAgent: 'UA' })
  assert.equal(other.authorization, undefined)
  clearStreamHeaders()
})

test('isDedicatedExtractorHost and isShortenerUrl cover expanded platforms and shorteners', () => {
  assert.equal(isDedicatedExtractorHost('https://www.threads.net/@user/post/123'), true)
  assert.equal(isDedicatedExtractorHost('https://bsky.app/profile/a/post/1'), true)
  assert.equal(isDedicatedExtractorHost('https://crunchyroll.com/watch/123'), true)
  assert.equal(isDedicatedExtractorHost('https://www.bbc.co.uk/iplayer/episode/1'), true)
  assert.equal(isDedicatedExtractorHost('https://random-movie-site.example/film'), false)

  assert.equal(isShortenerUrl('https://t.co/abcdef'), true)
  assert.equal(isShortenerUrl('https://bit.ly/12345'), true)
  assert.equal(isShortenerUrl('https://l.instagram.com/?u=https://example.com'), true)
  assert.equal(isShortenerUrl('https://www.youtube.com/watch?v=abc'), false)
})

test('usablePlayerFrame rejects comment, social widget, chat and challenge iframes', () => {
  assert.equal(resolver.usablePlayerFrame('https://disqus.com/embed/comments/'), false)
  assert.equal(resolver.usablePlayerFrame('https://www.facebook.com/plugins/like.php?href=x'), false)
  assert.equal(resolver.usablePlayerFrame('https://platform.twitter.com/widgets/tweet_button.html'), false)
  assert.equal(resolver.usablePlayerFrame('https://challenges.cloudflare.com/turnstile/v0/api.js'), false)
  assert.equal(resolver.usablePlayerFrame('https://discord.com/widget?id=123'), false)
  assert.equal(resolver.usablePlayerFrame('https://embed.example.org/player/123'), true)
})

test('resolvePage invokes onEarlyEmbeds fast-path before launching browserScan', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end('<html><title>Wrapped</title><iframe src="https://player.vimeo.com/video/123456"></iframe></html>')
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  try {
    let seen = null
    const result = await resolver.resolvePage(`http://127.0.0.1:${port}/watch`, {
      onEarlyEmbeds: async (embeds) => {
        seen = embeds
        return true
      },
    })
    assert.equal(result.earlyEmbedHandled, true)
    assert.deepEqual(seen, ['https://player.vimeo.com/video/123456'])
  } finally {
    server.closeAllConnections?.()
    server.close()
  }
})
