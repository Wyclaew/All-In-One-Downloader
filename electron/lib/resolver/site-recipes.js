'use strict'

// Pure-data declarative site adapters (zero code execution / eval).
// Describes known player/CMS patterns so static & browser engines can
// target the right endpoint or player tab without hardcoded site hacks.

const SITE_RECIPES = [
  {
    id: 'wordpress-dooplay',
    description: 'DooPlay / ToroPlay WordPress AJAX player triggers',
    matchHtml: (html) => /dooplay_player_option|doo_player_ajax|wp-admin\/admin-ajax\.php/i.test(html),
    preferEngine: 'static',
    ajaxEndpoint: '/wp-admin/admin-ajax.php',
    altTabSelector: '#playeroptionsul li.dooplay_player_option',
  },
  {
    id: 'peertube',
    description: 'PeerTube federated video instances',
    matchUrl: (u) => /\/(?:w\/[A-Za-z0-9]{10,}|videos\/(?:watch|embed)\/[0-9a-f-]{8,})/i.test(u.pathname),
    preferEngine: 'static',
  },
  {
    id: 'cloudflare-stream',
    description: 'Cloudflare Stream embed/watch hosts',
    matchUrl: (u) => /(?:^|\.)(?:videodelivery\.net|cloudflarestream\.com)$/i.test(u.hostname),
    preferEngine: 'static',
  },
  {
    id: 'mux-stream',
    description: 'Mux player pages',
    matchUrl: (u) => /(?:^|\.)mux\.com$/i.test(u.hostname),
    preferEngine: 'static',
  },
]

function matchSiteRecipe(url, html = '') {
  let parsed = null
  try { parsed = new URL(String(url || '')) } catch { parsed = null }
  for (const recipe of SITE_RECIPES) {
    if (parsed && typeof recipe.matchUrl === 'function' && recipe.matchUrl(parsed)) return recipe
    if (html && typeof recipe.matchHtml === 'function' && recipe.matchHtml(html)) return recipe
  }
  return null
}

module.exports = { SITE_RECIPES, matchSiteRecipe }
