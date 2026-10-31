'use strict'

// Reports playback to the Show Tracker desktop app.
//
// Show Tracker listens on loopback for its browser extension and turns a title
// plus a position into a saved episode. We speak the same small protocol, so
// everything watched in our player lands there with no account or key here.
// If the app is not running the report is simply dropped; the next one follows.
// Vault playback is never reported, and neither are file paths.
//
// The other direction is a read of its published library. That answer comes from
// whatever holds the port, so it is checked like any input from outside, and an
// app that is closed, older or has nothing to say simply yields no library.

const { validName } = require('./shows')

const ENDPOINT = 'http://127.0.0.1:7423/progress'
const LIBRARY_ENDPOINT = 'http://127.0.0.1:7423/library'
const LIBRARY_VERSION = 1
const LIBRARY_TIMEOUT_MS = 2000
const MAX_LIBRARY_BYTES = 8 * 1024 * 1024
// Both sides share this machine's clock, so anything ahead of it is not a real stamp.
const FUTURE_SLACK_MS = 60 * 1000
// Players round differently; a position just past the end is not a lie.
const POSITION_SLACK_SECONDS = 5
const REPORT_INTERVAL_MS = 15000
const SOURCE_URL = 'app://all-in-one-downloader'

/** A name Show Tracker can match: tagged episode data beats a file name. */
function reportTitle({ series, season, episode, fileName }) {
  if (series && Number.isInteger(season) && Number.isInteger(episode)) {
    return `${series} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
  }
  return String(fileName || '').replace(/\.[^.]+$/, '')
}

const isCount = (value) => Number.isInteger(value) && value >= 0
const isStamp = (value) => Number.isFinite(value) && value > 0

/** One episode, or null when any field is not what the contract promises. */
function parseEpisode(raw) {
  if (!raw || typeof raw !== 'object') return null
  const { season, episode, positionSeconds, durationSeconds, watched, updatedAt } = raw
  if (!isCount(season) || !isCount(episode) || typeof watched !== 'boolean' || !isStamp(updatedAt)) return null
  if (!Number.isFinite(positionSeconds) || positionSeconds < 0) return null
  if (durationSeconds !== null && !(Number.isFinite(durationSeconds) && durationSeconds > 0)) return null
  if (durationSeconds !== null && positionSeconds > durationSeconds + POSITION_SLACK_SECONDS) return null
  return { season, episode, positionSeconds, durationSeconds, watched, updatedAt }
}

function parseLibraryShow(raw, now) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.episodes)) return null
  const title = validName(raw.title)
  const tmdbId = raw.tmdbId
  if (!title || (tmdbId !== null && !Number.isInteger(tmdbId))) return null
  const episodes = raw.episodes.map(parseEpisode)
  if (episodes.includes(null)) return null
  return { title, tmdbId, episodes: episodes.filter((e) => e.updatedAt <= now + FUTURE_SLACK_MS) }
}

/** The library with only the fields we use, or null if any part of it is malformed. */
function parseLibrary(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || raw.version !== LIBRARY_VERSION) return null
  if (!isStamp(raw.updatedAt) || !Array.isArray(raw.shows)) return null
  const shows = raw.shows.map((show) => parseLibraryShow(show, now))
  return shows.includes(null) ? null : { version: raw.version, updatedAt: raw.updatedAt, shows }
}

/** The body as text, abandoned the moment it passes the cap whatever the headers said. */
async function readCapped(response) {
  if (Number(response.headers.get('content-length')) > MAX_LIBRARY_BYTES) return null
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(chunks).toString('utf8')
    size += value.length
    if (size > MAX_LIBRARY_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
}

/** Show Tracker's published library, or null when there is none to be had. Never throws. */
async function fetchLibrary({ fetchImpl, now = Date.now }) {
  try {
    const response = await fetchImpl(LIBRARY_ENDPOINT, { redirect: 'error', signal: AbortSignal.timeout(LIBRARY_TIMEOUT_MS) })
    if (response.status !== 200) return null
    const text = await readCapped(response)
    return text === null ? null : parseLibrary(JSON.parse(text), now())
  } catch {
    return null
  }
}

function createShowTrackerBridge({ enabled, fetchImpl, now = Date.now }) {
  const lastSent = new WeakMap()

  function send(payload) {
    return fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(2000),
    }).catch(() => undefined)
  }

  function report(session, { title, seconds, duration, playing }) {
    if (!session || session.vault || !enabled()) return null
    if (!title || !Number.isFinite(seconds) || seconds < 0) return null
    if (playing && now() - (lastSent.get(session) || 0) < REPORT_INTERVAL_MS) return null
    lastSent.set(session, now())
    return send({
      title,
      url: SOURCE_URL,
      positionSeconds: seconds,
      durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null,
      playing,
    })
  }

  return { report }
}

module.exports = { createShowTrackerBridge, reportTitle, fetchLibrary, parseLibrary, MAX_LIBRARY_BYTES }
