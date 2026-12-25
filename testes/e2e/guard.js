'use strict';
// Preloaded into the Next server (NODE_OPTIONS=--require). Blocks + logs any outbound request to a non-local host,
// so the e2e can never reach Meta / Google / Resend / Supabase cloud even by accident.
const fs = require('fs');
const LOG = process.env.E2E_GUARD_LOG;
const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);
function record(kind, host, url, texto) {
  try { if (LOG) fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), kind, host, url: String(url).slice(0, 200), texto }) + '\n'); } catch {}
}
const origFetch = globalThis.fetch;
if (origFetch) {
  globalThis.fetch = function guardedFetch(input, init) {
    let url = '';
    try { url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url; const h = new URL(url).hostname; const falsa = respostaFalsa(url, init); if (falsa) return Promise.resolve(falsa); if (!LOCAL.has(h)) { record('fetch', h, url); return Promise.reject(new TypeError('e2e-guard: blocked external request to ' + h)); } } catch (e) { if (e instanceof TypeError && /e2e-guard/.test(e.message)) throw e; }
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

// O teste muda o cenário escrevendo logs/cenario-<porta>.jsonl: {emailFora, acessoGeral: 'morto' | 'sem-exame' | segundos até vencer}.
const cenario = () => { try { return JSON.parse(fs.readFileSync(LOG.replace('guard-', 'cenario-'), 'utf8')); } catch { return {}; } };
const chavesDeEmail = new Set();
const erroDaMeta = (status, error) => Response.json({ error }, { status });
const MORTO = { message: 'Error validating access token: The session has been invalidated because the user changed the password.', type: 'OAuthException', code: 190, error_subcode: 460 };

// Leituras simuladas (nada sai da máquina): um "arquivo público" e o desempenho do Instagram.
function respostaFalsa(url, init) {
  const u = new URL(url);
  if (u.hostname === 'api.resend.com' && process.env.RESEND_API_KEY === 'falsa') {
    if (cenario().emailFora) return Response.json({ message: 'fora do ar' }, { status: 500 });
    // Igual ao Resend: mesma Idempotency-Key em 24 h não vira outro e-mail.
    const chave = init.headers['Idempotency-Key'], repetido = !!chave && chavesDeEmail.has(chave); if (chave) chavesDeEmail.add(chave);
    const { subject, text } = JSON.parse(init.body); record(repetido ? 'repetido' : 'email', repetido ? 'resend (repetido)' : u.hostname, subject, text); return Response.json({ id: 'falso' });
  }
  if (u.hostname === 'graph.facebook.com' && u.pathname.endsWith('/content_publishing_limit')) {
    const t = u.searchParams.get('access_token'); record('limite', u.hostname, u.pathname);
    if (t === 'token-morto' || t === 'token-da-pagina-4') return erroDaMeta(400, MORTO);
    if (t === 'token-sem-permissao') return erroDaMeta(403, { message: '(#10) Application does not have permission for this action', type: 'OAuthException', code: 10 });
    if (t === 'token-instavel') return erroDaMeta(500, { message: 'An unexpected error has occurred. Please retry your request later.', type: 'OAuthException', code: 2, is_transient: true });
    if (t === 'token-bom' || /^token-da-pagina-/.test(t)) return Response.json({ data: [{ quota_usage: 2 }] });
  }
  if (u.hostname === 'graph.facebook.com' && u.searchParams.get('access_token') === 'token-falso' && /\/(debug_token|me)$/.test(u.pathname)) {
    const c = cenario().acessoGeral, exame = u.pathname.endsWith('/debug_token'); record('acesso-geral', u.hostname, u.pathname);
    if (c === 'sem-exame' && exame) return erroDaMeta(400, { message: '(#100) You must provide an app access token', code: 100 });
    if (c === 'morto') return exame ? Response.json({ data: { is_valid: false, error: { code: 190, message: MORTO.message } } }) : erroDaMeta(400, MORTO);
    return Response.json(exame ? { data: { is_valid: true, expires_at: c > 0 ? Math.floor(Date.now() / 1000) + c : 0 } } : { id: '1' });
  }
  // Publicar de mentira: só para conta cujo token é "token-publica".
  const corpo = u.hostname === 'graph.facebook.com' && init && init.body ? new URLSearchParams(String(init.body)) : null;
  if (corpo && corpo.get('access_token') === 'token-publica' && u.pathname.endsWith('/video_stories')) {
    const comeco = corpo.get('upload_phase') === 'start'; record(comeco ? 'fb-video-comeco' : 'fb-video-fim', u.hostname, u.pathname);
    return Response.json(comeco ? { video_id: 'video-1', upload_url: 'https://rupload.facebook.com/video-upload/video-1' } : { success: true, post_id: 'story-fb-1' });
  }
  if (u.hostname === 'rupload.facebook.com') { const certo = init.headers.Authorization === 'OAuth token-publica'; record(certo ? 'fb-video-envio' : 'fb-video-recusado', u.hostname, init.headers.file_url); return Response.json(certo ? { success: true } : { debug_info: { message: 'Invalid OAuth access token' } }, { status: certo ? 200 : 400 }); }
  if (corpo && corpo.get('access_token') === 'token-publica') {
    const publicou = u.pathname.endsWith('/media_publish'); record(publicou ? 'publicou' : 'container', u.hostname, `${u.pathname} ${corpo.get('image_url') || corpo.get('video_url') || corpo.get('children') || corpo.get('creation_id') || ''}`);
    return Response.json({ id: `${publicou ? 'publicado' : 'container'}-${Math.random().toString(36).slice(2)}` });
  }
  if (u.hostname === 'graph.facebook.com' && u.searchParams.get('access_token') === 'token-publica' && u.searchParams.get('fields') === 'status_code') return Response.json({ status_code: 'FINISHED' });
  // Google Drive de mentira (E2E_DRIVE=1): pasta-mae > "MM - Mês" > "DD" > uma foto e a legenda (texto do Google; em "pasta-pdf", um PDF; em "pasta-ruim", um PDF que não abre).
  if (process.env.GOOGLE_DRIVE_CLIENT_EMAIL === 'drive@falso' && (u.hostname === 'oauth2.googleapis.com' || u.hostname === 'www.googleapis.com')) {
    record('drive', u.hostname, u.pathname); if (u.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'drive-falso' });
    if (u.pathname.endsWith('/export')) return new Response('Legenda do Drive');
    if (u.pathname.endsWith('/pdf')) return new Response(fs.readFileSync(`${__dirname}/lib/legenda.pdf`));
    if (u.pathname.endsWith('/ruim')) return new Response('isto não é um PDF');
    if (u.searchParams.get('alt') === 'media') return new Response(require('./lib/common').makePng(96, 120, 3), { headers: { 'content-type': 'image/png' } });
    const dentroDe = /'([^']+)' in parents/.exec(u.searchParams.get('q') || ''); const [, mes, dia] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()).split('-');
    const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'], pasta = 'application/vnd.google-apps.folder';
    const foto = { id: 'foto', name: '1.png', mimeType: 'image/png' }, doMes = (id) => [{ id, name: `${mes} – ${MESES[mes - 1]}`, mimeType: pasta }], doDia = (id) => [{ id, name: dia, mimeType: pasta }];
    const conteudo = { 'pasta-mae': doMes('mes'), mes: doDia('dia'), dia: [foto, { id: 'texto', name: 'legenda', mimeType: 'application/vnd.google-apps.document' }], 'pasta-pdf': doMes('mes-pdf'), 'mes-pdf': doDia('dia-pdf'), 'dia-pdf': [foto, { id: 'pdf', name: 'legenda.pdf', mimeType: 'application/pdf' }], 'pasta-ruim': doMes('mes-ruim'), 'mes-ruim': doDia('dia-ruim'), 'dia-ruim': [foto, { id: 'ruim', name: 'legenda.pdf', mimeType: 'application/pdf' }] };
    return Response.json({ files: conteudo[dentroDe && dentroDe[1]] || [] });
  }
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
