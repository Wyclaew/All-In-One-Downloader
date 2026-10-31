'use strict'
const test = require('node:test'), assert = require('node:assert/strict')
const { load } = require('./helpers.cjs')
const { fetchLibrary, parseLibrary, MAX_LIBRARY_BYTES } = require('../electron/lib/show-tracker')
const { createLibrarySync, isPulledEcho, shouldAdopt } = require('../electron/lib/show-tracker-sync')
const { createShows } = require('../electron/lib/shows')
const store = load('electron/lib/store.js')

const NOW = new Date(2026, 9, 30, 12).getTime()
const episode = (over = {}) => ({ season: 1, episode: 1, positionSeconds: 600, durationSeconds: 2400, watched: false, updatedAt: NOW - 1000, ...over })
const library = (shows) => ({ version: 1, updatedAt: NOW, shows })
const show = (title, episodes, tmdbId = null) => ({ title, tmdbId, episodes })
const respond = (body, status = 200) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })

test('fetchLibrary reads a valid library with a timeout and no redirects', async () => {
  let seen
  const result = await fetchLibrary({ now: () => NOW, fetchImpl: async (url, init) => {
    seen = { url, init }
    return new Response(JSON.stringify(library([show('Dizi', [episode()], 12)])))
  } })
  assert.equal(seen.url, 'http://127.0.0.1:7423/library')
  assert.ok(seen.init.signal instanceof AbortSignal)
  assert.equal(seen.init.redirect, 'error')
  assert.equal(result.shows[0].tmdbId, 12)
  assert.equal(result.shows[0].episodes[0].positionSeconds, 600)
})

test('fetchLibrary returns null when the app is closed, older or has nothing published', async () => {
  for (const status of [503, 404, 405, 500]) {
    assert.equal(await fetchLibrary({ fetchImpl: respond(library([]), status) }), null, String(status))
  }
  assert.equal(await fetchLibrary({ fetchImpl: async () => { throw new TypeError('ECONNREFUSED') } }), null)
  assert.equal(await fetchLibrary({ fetchImpl: () => { throw new Error('sync failure') } }), null)
})

test('fetchLibrary refuses bodies over the cap, declared or not', async () => {
  const big = 'x'.repeat(MAX_LIBRARY_BYTES + 1)
  assert.equal(await fetchLibrary({ fetchImpl: respond(big) }), null)
  const lying = async () => new Response(big, { headers: { 'content-length': '10' } })
  assert.equal(await fetchLibrary({ fetchImpl: lying }), null)
  const declared = async () => new Response('{}', { headers: { 'content-length': String(MAX_LIBRARY_BYTES + 1) } })
  assert.equal(await fetchLibrary({ fetchImpl: declared }), null)
})

test('fetchLibrary treats broken JSON as unavailable', async () => {
  assert.equal(await fetchLibrary({ fetchImpl: respond('{nope') }), null)
})

test('malformed libraries are rejected as a whole', () => {
  const bad = [
    null, [], 'x', {},
    { ...library([]), version: 2 },
    { ...library([]), version: '1' },
    { ...library([]), updatedAt: 'now' },
    { version: 1, updatedAt: NOW, shows: {} },
    library([null]),
    library([{ title: 'x' }]),
    library([show('', [])]),
    library([show(5, [])]),
    library([show('a\u0000b', [])]),
    library([show('x'.repeat(161), [])]),
    library([show('x', [], 'tt1')]),
    library([show('x', [], 1.5)]),
    library([show('x', [episode({ season: 1.5 })])]),
    library([show('x', [episode({ season: -1 })])]),
    library([show('x', [episode({ episode: '1' })])]),
    library([show('x', [episode({ positionSeconds: -1 })])]),
    library([show('x', [episode({ positionSeconds: '5' })])]),
    library([show('x', [episode({ positionSeconds: null })])]),
    library([show('x', [episode({ durationSeconds: 0 })])]),
    library([show('x', [episode({ durationSeconds: 'a' })])]),
    library([show('x', [episode({ positionSeconds: 500, durationSeconds: 100 })])]),
    library([show('x', [episode({ watched: 1 })])]),
    library([show('x', [episode({ updatedAt: 0 })])]),
    library([show('x', [episode({ updatedAt: '1' })])]),
  ]
  for (const raw of bad) assert.equal(parseLibrary(raw, NOW), null, JSON.stringify(raw)?.slice(0, 120))
  // JSON cannot carry these, but the validator must not depend on that.
  assert.equal(parseLibrary(library([show('x', [episode({ positionSeconds: Infinity })])]), NOW), null)
  assert.equal(parseLibrary(library([show('x', [episode({ positionSeconds: NaN })])]), NOW), null)
})

test('a progress stamp from the future is dropped so it cannot outrank everything local', () => {
  const parsed = parseLibrary(library([show('x', [episode({ updatedAt: NOW + 86400000 }), episode({ episode: 2 })])]), NOW)
  assert.deepEqual(parsed.shows[0].episodes.map((e) => e.episode), [2])
})

test('only the known fields survive parsing', () => {
  const parsed = parseLibrary(JSON.parse(`{"version":1,"updatedAt":${NOW},"extra":1,"shows":[{"title":"x","tmdbId":null,"__proto__":{"polluted":1},"episodes":[]}]}`), NOW)
  assert.deepEqual(Object.keys(parsed.shows[0]).sort(), ['episodes', 'title', 'tmdbId'])
  assert.equal({}.polluted, undefined)
})

function sync({ on = true, body = library([show('Dizi', [episode()])]) } = {}) {
  const state = { on, body, calls: 0, release: null }
  const instance = createLibrarySync({
    enabled: () => state.on,
    now: () => NOW,
    fetchImpl: async () => { state.calls += 1; return state.body ? new Response(JSON.stringify(state.body)) : new Response('', { status: 503 }) },
  })
  return { instance, state }
}

test('pulls cache in memory, keep the last good copy, and share one request', async () => {
  const { instance, state } = sync()
  await Promise.all([instance.pull(), instance.pull()])
  assert.equal(state.calls, 1)
  assert.equal(instance.episode(['Dizi'], 1, 1).positionSeconds, 600)
  state.body = null
  await instance.pull()
  assert.equal(instance.episode(['Dizi'], 1, 1).positionSeconds, 600)
})

test('turning the sync off stops requests and forgets the cache', async () => {
  const { instance, state } = sync()
  await instance.pull()
  state.on = false
  await instance.pull()
  assert.equal(state.calls, 1)
  assert.equal(instance.episode(['Dizi'], 1, 1), null)
  assert.equal(instance.episodes(['Dizi']), null)
})

test('names match through showKey, in Turkish case and spacing, and through a second name', async () => {
  const { instance } = sync({ body: library([show('  KARA  SEVDA ', [episode()]), show('Endless Love', [episode({ episode: 2 })])]) })
  await instance.pull()
  assert.ok(instance.episode(['kara sevda'], 1, 1))
  assert.equal(instance.episode(['Başka'], 1, 1), null)
  assert.ok(instance.episode(['Başka', 'Endless Love'], 1, 2))
  assert.ok(instance.episode([null, undefined, 'endless love'], 1, 2))
})

test('the same episode under two names keeps the newest record', async () => {
  const { instance } = sync({ body: library([
    show('Kara Sevda', [episode({ positionSeconds: 100, updatedAt: NOW - 5000 })]),
    show('Endless Love', [episode({ positionSeconds: 200, updatedAt: NOW - 1000 })]),
  ]) })
  await instance.pull()
  assert.equal(instance.episode(['Kara Sevda', 'Endless Love'], 1, 1).positionSeconds, 200)
})

test('conflicts: newest stamp wins and a newer local record is never overwritten', () => {
  const remote = { positionSeconds: 600, durationSeconds: 2400, watched: false, updatedAt: 2000 }
  assert.equal(shouldAdopt({}, remote), 'position')
  assert.equal(shouldAdopt({ seen: 1999 }, remote), 'position')
  assert.equal(shouldAdopt({ seen: 2000 }, remote), null)
  assert.equal(shouldAdopt({ seen: 2001 }, remote), null)
  assert.equal(shouldAdopt({ watchedAt: 2001 }, remote), null)
  assert.equal(shouldAdopt({ seen: 1000 }, { ...remote, watched: true }), 'watched')
  assert.equal(shouldAdopt({ seen: 3000 }, { ...remote, watched: true }), null)
  assert.equal(shouldAdopt({}, { ...remote, positionSeconds: 5 }), null, 'too early to be worth keeping')
  assert.equal(shouldAdopt({}, { ...remote, positionSeconds: 2390 }), 'watched', 'as finished as the store would call it')
})

test('adoption resumes from Show Tracker and is idempotent', () => {
  const key = 'file:/adopt/a.mp4'
  store.rememberPosition(key, 100, 2400)
  const later = Date.now() + 1000
  const remote = { positionSeconds: 600, durationSeconds: 2400, watched: false, updatedAt: later }
  assert.equal(store.adoptProgress(key, remote), true)
  assert.equal(store.positionOf(key), 600)
  assert.equal(store.pulledPositionOf(key), 600)
  assert.equal(store.getState().positions[key].seen, later)
  assert.equal(store.adoptProgress(key, remote), false)
})

test('real playback replaces an adopted position and clears its pulled mark', () => {
  const key = 'file:/adopt/b.mp4'
  store.adoptProgress(key, { positionSeconds: 600, durationSeconds: 2400, watched: false, updatedAt: Date.now() - 1000 })
  store.rememberPosition(key, 640, 2400)
  assert.equal(store.pulledPositionOf(key), null)
  assert.equal(store.adoptProgress(key, { positionSeconds: 900, durationSeconds: 2400, watched: false, updatedAt: Date.now() - 500 }), false)
  assert.equal(store.positionOf(key), 640)
})

test('a watched episode is filed the way the store files one', () => {
  const key = 'file:/adopt/c.mp4'
  const stamp = Date.now() + 1000
  store.rememberPosition(key, 100, 2400)
  assert.equal(store.adoptProgress(key, { positionSeconds: 2390, durationSeconds: 2400, watched: true, updatedAt: stamp }), true)
  assert.equal(store.positionOf(key), 0)
  assert.equal(store.getState().watched[key], stamp)
})

test('an unfinished newer record takes a file off the finished list', () => {
  const key = 'file:/adopt/d.mp4'
  store.rememberPosition(key, 2390, 2400)
  store.adoptProgress(key, { positionSeconds: 300, durationSeconds: 2400, watched: false, updatedAt: Date.now() + 1000 })
  assert.equal(store.getState().watched[key], undefined)
  assert.equal(store.positionOf(key), 300)
})

test('vault keys are never touched by adoption', () => {
  const key = 'vault:abc'
  assert.equal(store.adoptProgress(key, { positionSeconds: 600, durationSeconds: null, watched: true, updatedAt: Date.now() + 1000 }), false)
  assert.equal(store.positionOf(key), 0)
  assert.equal(store.getState().watched[key], undefined)
  assert.equal(store.pulledPositionOf(key), null)
})

test('a pulled position is an echo until playback really moves away from it', () => {
  assert.equal(isPulledEcho(null, 600), false)
  assert.equal(isPulledEcho(600, 600), true)
  assert.equal(isPulledEcho(600, 601.5), true)
  assert.equal(isPulledEcho(600, 610), false)
  assert.equal(isPulledEcho(600, 100), false, 'seeking back is playback too')
  assert.equal(isPulledEcho(0, 0.4), true)
})

function shows({ getLibrary, getWatched, cached = true } = {}) {
  const cache = cached ? { dizi: { query: 'Dizi', fetchedAt: NOW, show: { id: 1, name: 'Series', status: 'Running', episodes: [
    { season: 1, episode: 1, name: 'A', airdate: '2026-01-01' },
    { season: 1, episode: 2, name: 'B', airdate: '2026-01-08' },
    { season: 1, episode: 3, name: 'C', airdate: '2026-01-15' },
    { season: 1, episode: 4, name: 'D', airdate: '2027-01-15' },
    { season: 2, episode: 1, name: 'E', airdate: '2026-02-01' },
  ] } } } : {}
  return createShows({
    getDownloads: () => [{ series: 'Dizi', season: 1, episode: 1, status: 'done', filePath: '/a.mp4' }],
    getCache: () => cache, updateCache: () => {}, fetchImpl: async () => null, now: () => NOW,
    getLibrary, getWatched,
  })
}
const byEpisode = (...watched) => new Map(watched.map((e) => [e, { watched: true }]))

test('overview counts watched episodes by season and marks missing rows', () => {
  let asked
  const [summary] = shows({ getLibrary: (names) => { asked = names; return new Map([['1:2', { watched: true }], ['1:3', { watched: false }], ['2:1', { watched: true }], ['1:4', { watched: true }]]) } }).overview()
  assert.deepEqual(asked, ['Dizi', 'Series'])
  assert.equal(summary.watched, 2)
  assert.equal(summary.total, 4)
  assert.deepEqual(summary.seasons.map((s) => [s.season, s.watched, s.total]), [[1, 1, 3], [2, 1, 1]])
  assert.deepEqual(summary.seasons[0].missing.map((e) => [e.episode, e.watched]), [[2, true], [3, false]])
})

test('a file finished here counts as watched without Show Tracker', () => {
  const [summary] = shows({ getLibrary: () => null, getWatched: () => ({ 'file:/a.mp4': NOW }) }).overview()
  assert.equal(summary.watched, 1)
  assert.equal(summary.seasons[0].watched, 1)
})

test('an episode known to both sides counts once, and overview works with no library', () => {
  const both = shows({ getLibrary: () => byEpisode('1:1'), getWatched: () => ({ 'file:/a.mp4': NOW }) }).overview()[0]
  assert.equal(both.watched, 1)
  assert.equal(shows().overview()[0].watched, 0)
})

test('a series TVmaze does not know still shows what was watched', () => {
  const [summary] = shows({ cached: false, getLibrary: () => byEpisode('1:1', '1:2') }).overview()
  assert.equal(summary.matched, false)
  assert.equal(summary.watched, 2)
  assert.equal(summary.total, 0)
})
