'use strict'

// Sandbox-safe document_start preload for the resolver's isolated BrowserWindow.
// Exposes zero Node or IPC APIs to the page; only injects an early read-only
// hook into the page world before inline <head>/<script> blocks execute.

const { webFrame } = require('electron')

const EARLY_HOOK = `(() => {
  try {
    if (window.__aioEarlyHooked) return;
    window.__aioEarlyHooked = true;
    var queue = window.__aioSeen || (window.__aioSeen = []);
    var seen = Object.create(null);
    var mediaRe = /\\.(m3u8|mpd|mp4|webm|m4v|mkv|mov|flv|mp3|m4a)([?#]|$)/i;
    var push = function (url, kind) {
      try {
        if (typeof url !== 'string' || !url || url.length > 16000 || url.indexOf('blob:') === 0 || url.indexOf('data:') === 0) return;
        var abs = new URL(url, document.baseURI || location.href).href;
        if (abs.indexOf('http') !== 0) return;
        var k = abs + '|' + (kind || '');
        if (seen[k] || queue.length >= 240) return;
        seen[k] = 1;
        queue.push({ url: abs, kind: kind, from: 'early-preload' });
      } catch (e) {}
    };
    var sniff = function (text, baseUrl) {
      try {
        if (typeof text !== 'string' || text.length < 12 || text.length > 524288) return;
        var head = text.slice(0, 1000);
        if (head.indexOf('#EXTM3U') !== -1 && baseUrl) push(baseUrl, 'hls');
        if (/<(?:[\\w.-]+:)?MPD(?:\\s|>)/i.test(head) && baseUrl) push(baseUrl, 'dash');
        var clean = text.replace(/\\\\\\//g, '/').replace(/\\\\u0026/gi, '&');
        var matches = clean.match(/https?:\\/\\/[^\\s"'<>\\\\]+?\\.(?:m3u8|mpd|mp4|webm|m4v|mkv|mov)(?:\\?[^\\s"'<>\\\\]*)?/gi);
        if (matches) {
          for (var i = 0; i < matches.length && i < 20; i += 1) push(matches[i]);
        }
      } catch (e) {}
    };
    if (typeof window.fetch === 'function') {
      var origFetch = window.fetch;
      window.fetch = function (input) {
        var reqUrl = '';
        try {
          reqUrl = typeof input === 'string' ? input : (input && input.url) || '';
          if (mediaRe.test(reqUrl)) push(reqUrl);
        } catch (e) {}
        var p = origFetch.apply(this, arguments);
        if (p && typeof p.then === 'function') {
          p.then(function (res) {
            try {
              var u = (res && res.url) || reqUrl || '';
              var ct = (res && res.headers && res.headers.get('content-type')) || '';
              if (/mpegurl/i.test(ct)) push(u, 'hls');
              else if (/dash\\+xml/i.test(ct)) push(u, 'dash');
              else if (/^(?:video|audio)\\//i.test(ct)) push(u, 'file');
            } catch (e) {}
          }).catch(function () {});
        }
        return p;
      };
    }
    if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype && XMLHttpRequest.prototype.open) {
      var origOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (_m, url) {
        try {
          if (typeof url === 'string' && mediaRe.test(url)) push(url);
          var xhr = this;
          xhr.addEventListener('load', function () {
            try {
              if (!xhr.responseType || xhr.responseType === 'text') sniff(xhr.responseText, xhr.responseURL || url);
            } catch (e) {}
          }, { once: true });
        } catch (e) {}
        return origOpen.apply(this, arguments);
      };
    }
    if (typeof window.atob === 'function') {
      var origAtob = window.atob;
      window.atob = function () {
        var out = origAtob.apply(this, arguments);
        try { sniff(out, ''); } catch (e) {}
        return out;
      };
    }
    if (window.URL && typeof window.URL.createObjectURL === 'function') {
      var origObjUrl = window.URL.createObjectURL;
      window.URL.createObjectURL = function (obj) {
        var out = origObjUrl.apply(this, arguments);
        try {
          if (obj && typeof obj.text === 'function' && obj.size > 0 && obj.size <= 524288) {
            obj.text().then(function (t) { sniff(t, ''); }).catch(function () {});
          }
        } catch (e) {}
        return out;
      };
    }
  } catch (e) {}
})()`

try {
  webFrame.executeJavaScript(EARLY_HOOK).catch(() => {})
} catch {
  /* context torn down before preload finished */
}
