'use strict'

// Normalized outcome contract shared between resolver engines and probe.js.

/**
 * Map a raw resolver result to a clear terminal classification:
 * 'found' | 'embed' | 'blocked' | 'drm' | 'challenge' | 'auth' | 'http-error' | 'load-error' | 'timeout' | 'short-only' | 'ads-only' | 'empty'
 */
function classifyOutcome(result) {
  if (!result || typeof result !== 'object') return { status: 'empty', actionHint: null }
  if (Array.isArray(result.candidates) && result.candidates.length > 0) {
    const drmOnly = result.candidates.every((c) => c?.info?.drm || c?.drm)
    return { status: drmOnly ? 'drm' : 'found', actionHint: null }
  }
  if (result.earlyEmbedHandled || (Array.isArray(result.embeds) && result.embeds.length > 0 && !result.challengeRequired && !result.accessRequired)) {
    return { status: 'embed', actionHint: null }
  }
  if (result.failure?.errorKind === 'network-blocked' || result.networkBlocked) {
    return { status: 'blocked', actionHint: null }
  }
  if (result.encrypted) return { status: 'drm', actionHint: null }
  if (result.challengeRequired) return { status: 'challenge', actionHint: 'capture' }
  if (result.accessRequired) return { status: 'auth', actionHint: 'capture' }
  if (result.failure?.status >= 400) return { status: 'http-error', actionHint: 'capture' }
  if (result.loadError || result.failure?.message) return { status: 'load-error', actionHint: null }
  if (result.timedOut) return { status: 'timeout', actionHint: 'capture' }
  if (result.shortOnly) return { status: 'short-only', actionHint: null }
  if ((result.adsSkipped || 0) > 0) return { status: 'ads-only', actionHint: null }
  return { status: 'empty', actionHint: null }
}

function createOutcome(fields = {}) {
  const base = {
    title: '',
    thumbnail: '',
    candidates: [],
    embeds: [],
    frames: [],
    subtitles: [],
    engine: 'none',
    failure: null,
    loadError: null,
    accessRequired: false,
    challengeRequired: false,
    networkBlocked: false,
    encrypted: false,
    adsSkipped: 0,
    shortOnly: false,
    shortest: Infinity,
    timedOut: false,
    earlyEmbedHandled: false,
    ...fields,
  }
  const classified = classifyOutcome(base)
  return { ...base, outcomeStatus: classified.status, actionHint: classified.actionHint }
}

module.exports = { classifyOutcome, createOutcome }
