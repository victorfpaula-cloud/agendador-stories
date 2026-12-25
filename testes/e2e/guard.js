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
    try { url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url; const h = new URL(url).hostname; const falsa = respostaFalsa(url); if (falsa) return Promise.resolve(falsa); if (h === 'api.resend.com' && process.env.RESEND_API_KEY === 'falsa') { record('fetch', h, url); return Promise.resolve(Response.json({ id: 'falso' })); } if (!LOCAL.has(h)) { record('fetch', h, url); return Promise.reject(new TypeError('e2e-guard: blocked external request to ' + h)); } } catch (e) { if (e instanceof TypeError && /e2e-guard/.test(e.message)) throw e; }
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

// Leituras simuladas (nada sai da máquina): um "arquivo público" e o desempenho do Instagram.
function respostaFalsa(url) {
  const u = new URL(url);
  if (u.hostname === '203.0.113.5') {
    if (u.pathname.endsWith('.txt')) return new Response('oi', { headers: { 'content-type': 'text/plain' } });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  }
  const campos = u.searchParams.get('fields') || '';
  // Conectar conta (só com E2E_TOKEN=1): a lista de Páginas já traz o Instagram; uma vem sem e é conferida à parte.
  if (u.hostname === 'graph.facebook.com' && u.searchParams.get('access_token') === 'token-falso' && u.pathname.endsWith('/me/accounts')) {
    record('me/accounts', u.hostname, `${u.pathname}?fields=${campos}&after=${u.searchParams.get('after') || ''}`);
    const pagina = (n, ig) => ({ id: `900${n}`, name: `Página ${n}`, access_token: `token-da-pagina-${n}`, ...(ig && campos.includes('instagram_business_account') ? { instagram_business_account: { id: `800${n}`, username: `pagina${n}` } } : {}) });
    if (u.searchParams.get('after')) return Response.json({ data: [pagina(101, true)] });
    return Response.json({ data: Array.from({ length: 100 }, (_, i) => pagina(i + 1, i % 25 !== 0)), paging: { cursors: { after: 'fim' }, next: 'https://graph.facebook.com/x' } });
  }
  const daPagina = /^token-da-pagina-(\d+)$/.exec(u.searchParams.get('access_token') || '');
  if (u.hostname === 'graph.facebook.com' && daPagina) {
    record('pagina', u.hostname, u.pathname);
    if (campos.startsWith('instagram_business_account')) return Response.json(Number(daPagina[1]) === 26 ? { instagram_business_account: { id: '80026', username: 'pagina26' } } : {});
    if (campos === 'profile_picture_url') return Response.json({});
  }
  if (u.hostname === 'graph.facebook.com' && campos.startsWith('followers_count')) return Response.json({ followers_count: 1234, media_count: 80 });
  if (u.hostname === 'graph.facebook.com' && campos.includes('like_count')) return Response.json({ data: [
    { id: '1', caption: 'a', media_type: 'VIDEO', media_product_type: 'REELS', timestamp: '2026-12-19T01:30:00+0000', like_count: 90, comments_count: 10 },
    { id: '2', caption: 'b', media_type: 'IMAGE', timestamp: '2026-12-15T15:00:00+0000', like_count: 20, comments_count: 0 },
  ] });
  return null;
}
