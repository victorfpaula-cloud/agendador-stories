'use strict';
// Preloaded into the Next server (NODE_OPTIONS=--require). Blocks + logs any outbound request to a non-local host,
// so the e2e can never reach Meta / Google / Resend / Supabase cloud even by accident.
const fs = require('fs');
const LOG = process.env.E2E_GUARD_LOG;
const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);
function record(kind, host, url) {
  try { if (LOG) fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), kind, host, url: String(url).slice(0, 200) }) + '\n'); } catch {}
}
const origFetch = globalThis.fetch;
if (origFetch) {
  globalThis.fetch = function guardedFetch(input, init) {
    let url = '';
    try { url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url; const h = new URL(url).hostname; if (!LOCAL.has(h)) { record('fetch', h, url); return Promise.reject(new TypeError('e2e-guard: blocked external request to ' + h)); } } catch (e) { if (e instanceof TypeError && /e2e-guard/.test(e.message)) throw e; }
    return origFetch.apply(this, arguments);
  };
}
for (const mod of ['http', 'https']) {
  const m = require(mod);
  for (const fn of ['request', 'get']) {
    const orig = m[fn];
    m[fn] = function (...args) {
      try {
        const a = args[0];
        const host = typeof a === 'string' ? new URL(a).hostname : a instanceof URL ? a.hostname : (a && (a.hostname || a.host)) || '';
        const bare = String(host).replace(/:\d+$/, '');
        if (bare && !LOCAL.has(bare)) { record(mod, bare, host); throw new Error('e2e-guard: blocked external request to ' + bare); }
      } catch (e) { if (/e2e-guard/.test(e.message)) throw e; }
      return orig.apply(this, args);
    };
  }
}
