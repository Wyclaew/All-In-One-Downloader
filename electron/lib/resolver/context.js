'use strict'

const { AsyncLocalStorage } = require('async_hooks')
const { createBlocker } = require('../blocklist')

const resolverContext = new AsyncLocalStorage()
const defaultBlocker = createBlocker({})

function activeBlocker() {
  return resolverContext.getStore() || defaultBlocker
}

function withRules(options, fn) {
  const rules = options?.blockRules || {}
  return resolverContext.run(
    createBlocker({
      extraBlocked: rules.extraBlockedHosts || '',
      allowTrackers: rules.blockTrackers === false,
    }),
    fn
  )
}

module.exports = { activeBlocker, withRules, defaultBlocker }
