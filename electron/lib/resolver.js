'use strict'

// Public facade for the modular resolver pipeline (`electron/lib/resolver/`).
// Preserves full backward compatibility for all internal and test imports.

const { resolvePage, assistedCapture } = require('./resolver/pipeline')
const { classifyOutcome, createOutcome } = require('./resolver/contracts')
const { UA, MOBILE_UA, unpackPacked } = require('./resolver/decoders')
const { embedCandidatesFor, usablePlayerFrame, authenticationGateOf, EMBED_HOST, NATIVE_EMBED_HOST } = require('./resolver/embeds')
const { verifyCandidates, dropShortStreams, createCandidateStore } = require('./resolver/candidate-store')
const {
  rememberHostSessionCookie,
  getHostSessionCookie,
  clearHostSessions,
  runtimeUserAgent,
  retryableNavigationError,
  createNavigationGuard,
} = require('./resolver/browser-session')
const {
  staticScan,
  parseDocument,
  collectFromText,
  collectIframes,
  collectSourceApis,
  collectPostPlayerCalls,
  collectEpisodeLinks,
  metaRefreshOf,
} = require('./resolver/static-engine')
const { injectedScripts } = require('./resolver/browser-engine')
const { matchSiteRecipe } = require('./resolver/site-recipes')

module.exports = {
  resolvePage,
  assistedCapture,
  classifyOutcome,
  createOutcome,
  embedCandidatesFor,
  unpackPacked,
  staticScan,
  parseDocument,
  collectFromText,
  collectIframes,
  dropShortStreams,
  collectSourceApis,
  collectPostPlayerCalls,
  collectEpisodeLinks,
  verifyCandidates,
  createCandidateStore,
  injectedScripts,
  metaRefreshOf,
  retryableNavigationError,
  createNavigationGuard,
  usablePlayerFrame,
  authenticationGateOf,
  rememberHostSessionCookie,
  getHostSessionCookie,
  clearHostSessions,
  runtimeUserAgent,
  matchSiteRecipe,
  EMBED_HOST,
  NATIVE_EMBED_HOST,
  UA,
  MOBILE_UA,
}
