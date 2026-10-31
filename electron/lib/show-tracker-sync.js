'use strict'

// What Show Tracker knows, kept in memory for the Diziler tab and the player.
//
// Nothing here is written to disk: the copy is rebuilt from the app on every pull,
// and the last good one stays until the next, so a closed app loses nothing on
// screen. Turning the sync off forgets it. Vault sessions never come through here.

const { fetchLibrary } = require('./show-tracker')
const { showKey, episodeKey } = require('./shows')

const LIBRARY_PULL_MS = 3 * 60 * 1000
const MIN_POSITION_SECONDS = 20
const END_MARGIN_SECONDS = 25
// Reports arrive every few seconds; this is the drift of a video that sat still.
const ECHO_TOLERANCE_SECONDS = 3

/** Show key -> episode key -> episode. A title listed twice keeps its newest records. */
function indexLibrary(library) {
  const index = new Map()
  for (const { title, episodes } of library.shows) {
    const key = showKey(title)
    index.set(key, mergeEpisodes(index.get(key) || new Map(), episodes))
  }
  return index
}

function mergeEpisodes(into, episodes) {
  const merged = new Map(into)
  for (const entry of episodes) {
    const key = episodeKey(entry.season, entry.episode)
    if (!merged.has(key) || merged.get(key).updatedAt < entry.updatedAt) merged.set(key, entry)
  }
  return merged
}

function createLibrarySync({ enabled, fetchImpl, now = Date.now }) {
  let index = null
  let pending = null

  async function load() {
    const library = await fetchLibrary({ fetchImpl, now })
    if (library && enabled()) index = indexLibrary(library)
  }

  function pull() {
    if (!enabled()) {
      index = null
      return Promise.resolve()
    }
    pending = pending || load().finally(() => { pending = null })
    return pending
  }

  /** Every episode recorded under any of these names, or null with nothing to go on. */
  function episodes(names) {
    if (!enabled() || !index) return null
    const keys = [...new Set(names.filter(Boolean).map(showKey))]
    return keys.reduce((merged, key) => mergeEpisodes(merged, (index.get(key) || new Map()).values()), new Map())
  }

  function episode(names, season, number) {
    return episodes(names)?.get(episodeKey(season, number)) || null
  }

  return { pull, episodes, episode }
}

/**
 * What to take from Show Tracker's record of a file: 'position', 'watched' or null.
 *
 * Newest stamp wins, whichever way it moves the position. The same limits apply as
 * to a position saved here: too near the start is nothing, near the end is finished.
 */
function shouldAdopt({ seen = 0, watchedAt = 0 }, remote) {
  if (remote.updatedAt <= Math.max(seen, watchedAt)) return null
  const { positionSeconds: at, durationSeconds: duration } = remote
  if (remote.watched || (duration && at > duration - END_MARGIN_SECONDS)) return 'watched'
  return at < MIN_POSITION_SECONDS ? null : 'position'
}

/** Still sitting on the pulled position, so this report is ours coming back, not playback. */
function isPulledEcho(pulledAt, seconds) {
  return pulledAt != null && Math.abs(seconds - pulledAt) < ECHO_TOLERANCE_SECONDS
}

module.exports = { createLibrarySync, shouldAdopt, isPulledEcho, LIBRARY_PULL_MS, MIN_POSITION_SECONDS, END_MARGIN_SECONDS }
