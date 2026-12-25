#!/usr/bin/env node
'use strict';
// Fake Supabase (Auth + PostgREST + Storage) for local e2e. Usage: node server.js [port]   (env PORT, FIXTURES)
process.env.TZ = 'UTC';
const http = require('http');
const crypto = require('crypto');
const { Engine, PgError, parseParams, parseSelect } = require('./engine');
const auth = require('./auth');
const { build } = require('./fixtures');

const PORT = Number(process.argv[2] || process.env.PORT || 54321);
const BASE = `http://localhost:${PORT}`;
const engine = new Engine();

// ---------------------------------------------------------------- storage state
const BUCKETS = { 'story-media': true, 'feed-media': true, 'gerador-imagens': true, 'story-backup': false };
let objects = new Map(); // "bucket/path" -> {bytes, mimetype, created_at, updated_at, id}
let signedTokens = new Map();
const log = []; let seq = 0;
const pgErrors = [];
let falhas = []; // falhas provocadas: {path, status, body, times}; com `antes` {tabela, id, patch}, em vez de falhar, muda a linha logo antes da chamada (corrida)

async function loadFixtures() {
  const fx = await build();
  engine.reset(fx.tables);
  objects = new Map();
  for (const o of fx.objects) {
    const t = new Date().toISOString();
    objects.set(`${o.bucket}/${o.path}`, { bytes: o.bytes, mimetype: o.mimetype, created_at: t, updated_at: t, id: crypto.randomUUID() });
  }
  signedTokens = new Map();
  fatores = []; desafios = new Map(); niveis = new Map(); derrubadas = new Set();
  log.length = 0; pgErrors.length = 0; falhas = [];
}

// ---------------------------------------------------------------- http helpers
function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Content-Type, ETag');
  res.setHeader('Access-Control-Max-Age', '600');
}
function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = body === undefined || body === null ? '' : isBuf ? body : (typeof body === 'string' ? body : JSON.stringify(body));
  const h = { ...headers };
  if (!isBuf && payload !== '' && !h['Content-Type']) h['Content-Type'] = 'application/json; charset=utf-8';
  res.writeHead(status, h);
  res.end(payload);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function bearer(req) { const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); return m ? m[1] : null; }
const parsePrefer = (h) => Object.fromEntries(String(h || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => { const [k, ...v] = s.split('='); return [k, v.join('=') || true]; }));

// ---------------------------------------------------------------- auth
// Verificação em duas etapas com as respostas do Supabase de verdade (copiadas dele em 25/12/2026).
let fatores = [], desafios = new Map(); // autenticadores; desafio -> autenticador
let niveis = new Map(), derrubadas = new Set(); // sessão -> { uid, aal }; sessões encerradas pelo servidor
const usuario = (email) => { const u0 = auth.userFor(email), f = fatores.filter((x) => x.uid === u0.id).map(({ uid, chave, ...x }) => x); return f.length ? { ...u0, factors: f } : u0; };
const abrirSessao = (email, sid, aal) => { niveis.set(sid, { uid: auth.userFor(email).id, aal }); return auth.makeSession(email, 3600, { sid, aal, user: usuario(email) }); };
const derrubar = (uid, quais) => { for (const [sid, s] of [...niveis, ['sess-' + uid, { uid, aal: 'aal1' }]]) if (s.uid === uid && quais(sid, s)) derrubadas.add(sid); };

function duasEtapas(req, res, p, body) {
  const erro = (code, error_code, msg) => send(res, code, { code, error_code, msg });
  const j = body.length ? JSON.parse(body.toString()) : {}, admin = /^\/admin\/users\/([^/]+)\/factors\/([^/]+)$/.exec(p);
  if (admin) { const f = fatores.find((x) => x.id === admin[2] && x.uid === admin[1]); if (!f || req.method !== 'DELETE') return erro(404, 'mfa_factor_not_found', 'Factor not found'); fatores = fatores.filter((x) => x !== f); return send(res, 200, { id: f.id }); }
  const pl = auth.decodeJwt(bearer(req) || ''); if (!pl || derrubadas.has(pl.session_id)) return erro(403, 'session_not_found', 'Session from session_id claim in JWT does not exist');
  const [, , id, acao] = p.split('/'), f = fatores.find((x) => x.id === id && x.uid === pl.sub), agora = new Date().toISOString();
  if (!id && req.method === 'POST') {
    if (fatores.some((x) => x.uid === pl.sub && x.friendly_name === (j.friendly_name || ''))) return erro(422, 'mfa_factor_name_conflict', 'A factor with the friendly name "" for this user already exists');
    const novo = { id: crypto.randomUUID(), uid: pl.sub, chave: auth.novaChave(), created_at: agora, updated_at: agora, status: 'unverified', friendly_name: j.friendly_name || '', factor_type: 'totp', phone: '', last_challenged_at: null }; fatores.push(novo);
    const emissor = encodeURIComponent(j.issuer || 'localhost');
    return send(res, 200, { id: novo.id, type: 'totp', friendly_name: novo.friendly_name, totp: { qr_code: '<svg width="219" height="219" xmlns="http://www.w3.org/2000/svg"><rect x="20" y="20" width="60" height="60" style="fill:black;stroke:none" /></svg>', secret: novo.chave, uri: `otpauth://totp/${emissor}:${pl.email}?algorithm=SHA1&digits=6&issuer=${emissor}&period=30&secret=${novo.chave}` } });
  }
  if (!f) return erro(404, 'mfa_factor_not_found', 'Factor not found');
  if (acao === 'challenge') { const d = crypto.randomUUID(); desafios.set(d, f.id); return send(res, 200, { id: d, type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 }); }
  if (acao === 'verify') {
    if (desafios.get(j.challenge_id) !== f.id) return erro(422, 'mfa_challenge_expired', 'MFA challenge has expired, verify against another challenge or create a new challenge.');
    if (![-1, 0, 1].some((k) => auth.totp(f.chave, Date.now() + k * 30000) === j.code)) return erro(422, 'mfa_verification_failed', 'Invalid TOTP code entered');
    f.status = 'verified'; desafios.delete(j.challenge_id);
    derrubar(pl.sub, (sid, s) => sid !== pl.session_id && s.aal === 'aal1'); // é assim no Supabase: quem só deu a senha cai
    return send(res, 200, abrirSessao(pl.email, pl.session_id, 'aal2'));
  }
  if (!acao && req.method === 'DELETE') {
    if (f.status === 'verified' && pl.aal !== 'aal2') return erro(422, 'insufficient_aal', 'AAL2 required to unenroll verified factor');
    fatores = fatores.filter((x) => x !== f); for (const s of niveis.values()) if (s.uid === pl.sub) s.aal = 'aal1';
    return send(res, 200, { id: f.id });
  }
  return erro(404, 'not_found', 'fake-supabase: mfa route not implemented: ' + p);
}

function authRoute(req, res, u, body) {
  const p = u.pathname.replace('/auth/v1', '');
  if (/^\/(admin\/users\/[^/]+\/)?factors(\/|$)/.test(p)) return duasEtapas(req, res, p, body);
  if (p === '/user' && req.method === 'GET') {
    const tok = bearer(req);
    const pl = tok && auth.decodeJwt(tok);
    if (!pl) return send(res, 401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT: unable to parse or verify signature' });
    if (derrubadas.has(pl.session_id)) return send(res, 403, { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' });
    return send(res, 200, usuario(pl.email));
  }
  if (p === '/token' && req.method === 'POST') {
    const grant = u.searchParams.get('grant_type');
    const j = body.length ? JSON.parse(body.toString()) : {};
    if (grant === 'password') {
      if ((j.email === auth.ADMIN_EMAIL || j.email === auth.OTHER_EMAIL) && j.password === auth.PASSWORD) return send(res, 200, abrirSessao(j.email, crypto.randomUUID(), 'aal1'));
      return send(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials', error: 'invalid_grant', error_description: 'Invalid login credentials' });
    }
    if (grant === 'refresh_token') {
      const m = /^refresh-(.+)$/.exec(j.refresh_token || '');
      let s = null; try { s = JSON.parse(Buffer.from(m[1], 'base64url').toString()); } catch { /* token qualquer */ }
      if (!s || derrubadas.has(s.sid || 'sess-' + auth.userFor(s.email).id)) return send(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' });
      return send(res, 200, s.sid ? abrirSessao(s.email, s.sid, niveis.get(s.sid)?.aal || 'aal1') : auth.makeSession(s.email, 3600));
    }
    return send(res, 400, { code: 400, msg: 'unsupported grant_type' });
  }
  if (p === '/logout') {
    const pl = auth.decodeJwt(bearer(req) || ''), todas = (u.searchParams.get('scope') || 'global') === 'global';
    if (pl) { derrubadas.add(pl.session_id); if (todas) derrubar(pl.sub, () => true); }
    return send(res, 204, null);
  }
  if (p === '/settings') return send(res, 200, { external: {}, disable_signup: true, mailer_autoconfirm: true });
  if (p.startsWith('/.well-known/jwks.json')) return send(res, 200, { keys: [] });
  return send(res, 404, { code: 404, msg: 'fake-supabase: auth route not implemented: ' + p });
}

// ---------------------------------------------------------------- rest
function pgFail(res, e) {
  if (!(e instanceof PgError)) { console.error(e); e = new PgError(500, 'XX000', 'fake-supabase internal error: ' + e.message); }
  pgErrors.push({ t: Date.now(), code: e.code, message: e.message, status: e.status });
  send(res, e.status, e.toJSON());
}

function restRoute(req, res, u, body) {
  const path = decodeURIComponent(u.pathname.replace(/^\/rest\/v1\/?/, ''));
  const prefer = parsePrefer(req.headers.prefer);
  const wantObject = String(req.headers.accept || '').includes('application/vnd.pgrst.object+json');
  const params = [...u.searchParams.entries()];
  const method = req.method;
  const single406 = (n) => new PgError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${n} rows`);
  let json;
  if (body.length) { try { json = JSON.parse(body.toString()); } catch { return pgFail(res, new PgError(400, 'PGRST102', 'Empty or invalid json')); } }

  if (path === '' || path === undefined) return send(res, 200, { swagger: '2.0', info: { title: 'fake-supabase' } });

  if (path.startsWith('rpc/')) {
    const fn = path.slice(4);
    const args = method === 'GET' ? Object.fromEntries(params) : (json || {});
    const snap = engine.snapshot();
    try {
      const out = engine.rpc(fn, args);
      if (out === null) return send(res, 200, 'null', { 'Content-Type': 'application/json' });
      if (typeof out !== 'object') return send(res, 200, JSON.stringify(out), { 'Content-Type': 'application/json' }); // scalar function
      if (wantObject) { if (out.length !== 1) throw single406(out.length); return send(res, 200, out[0]); }
      return send(res, 200, out);
    } catch (e) { engine.restore(snap); return pgFail(res, e); }
  }

  try { engine.tableExists(path); } catch (e) { return pgFail(res, e); }
  const table = path;

  if (method === 'GET' || method === 'HEAD') {
    try {
      const { projected, p } = engine.select(table, params);
      let offset = p.offset || 0, limit = p.limit;
      const range = /^(\d+)-(\d*)$/.exec(String(req.headers.range || ''));
      if (range && p.limit === null && p.offset === null) { offset = Number(range[1]); if (range[2] !== '') limit = Number(range[2]) - offset + 1; }
      const total = projected.length;
      let page = projected.slice(offset);
      if (limit !== null && limit !== undefined) page = page.slice(0, limit);
      const counted = !!prefer.count;
      const start = offset, end = offset + page.length - 1;
      const cr = `${page.length ? `${start}-${end}` : '*'}/${counted ? total : '*'}`;
      const partial = counted && page.length > 0 && (start > 0 || end + 1 < total);
      const status = partial ? 206 : 200;
      if (method === 'HEAD') return send(res, status, null, { 'Content-Range': cr });
      if (wantObject) { if (page.length !== 1) throw single406(page.length); return send(res, status, page[0], { 'Content-Range': cr }); }
      return send(res, status, page, { 'Content-Range': cr });
    } catch (e) { return pgFail(res, e); }
  }

  const snap = engine.snapshot();
  try {
    let rows;
    const selectParam = u.searchParams.get('select');
    const wantsRep = prefer.return === 'representation';
    if (method === 'POST' || method === 'PUT') {
      if (json === undefined) throw new PgError(400, 'PGRST102', 'Empty or invalid json');
      const arr = Array.isArray(json) ? json : [json];
      if (arr.some((x) => x === null || typeof x !== 'object' || Array.isArray(x))) throw new PgError(400, 'PGRST102', 'All object keys must match');
      const resolution = prefer.resolution === 'merge-duplicates' ? 'merge' : prefer.resolution === 'ignore-duplicates' ? 'ignore' : (method === 'PUT' ? 'merge' : null);
      const onConflict = u.searchParams.get('on_conflict');
      rows = engine.insert(table, arr, { onConflict: onConflict ? onConflict.split(',') : null, resolution, missingDefault: prefer.missing === 'default' });
    } else if (method === 'PATCH') {
      if (!json || typeof json !== 'object' || Array.isArray(json)) throw new PgError(400, 'PGRST102', 'Empty or invalid json');
      rows = engine.update(table, params, json);
    } else if (method === 'DELETE') {
      rows = engine.remove(table, params);
    } else throw new PgError(405, 'PGRST000', 'method not allowed');

    const okStatus = method === 'POST' || method === 'PUT' ? 201 : (wantsRep ? 200 : 204);
    const cr = { 'Content-Range': `*/${prefer.count ? rows.length : '*'}` };
    if (!wantsRep) { if (wantObject) { if (rows.length !== 1) throw single406(rows.length); } return send(res, okStatus, null, cr); }
    // representation: project the affected rows
    const proj = engine.projectRows(table, rows, parseSelect(selectParam || '*'), parseParams(params).embeds);
    if (wantObject) { if (proj.length !== 1) throw single406(proj.length); return send(res, okStatus, proj[0], cr); }
    return send(res, okStatus, proj, cr);
  } catch (e) { engine.restore(snap); return pgFail(res, e); }
}

// ---------------------------------------------------------------- storage
function objMeta(name, o) {
  return {
    name, id: o.id, updated_at: o.updated_at, created_at: o.created_at, last_accessed_at: o.updated_at,
    metadata: { eTag: `"${o.id}"`, size: o.bytes.length, mimetype: o.mimetype, cacheControl: 'max-age=3600', lastModified: o.updated_at, contentLength: o.bytes.length, httpStatusCode: 200 },
  };
}
const stErr = (res, status, error, message) => send(res, status, { statusCode: String(status), error, message });

async function parseUploadBody(req, body) {
  const ct = req.headers['content-type'] || 'application/octet-stream';
  if (ct.startsWith('multipart/form-data')) {
    const fd = await new Response(body, { headers: { 'content-type': ct } }).formData();
    for (const [, v] of fd.entries()) {
      if (typeof v !== 'string') return { bytes: Buffer.from(await v.arrayBuffer()), mimetype: v.type || 'application/octet-stream' };
    }
    return { bytes: Buffer.alloc(0), mimetype: 'application/octet-stream' };
  }
  return { bytes: body, mimetype: ct.split(';')[0] };
}

async function storageRoute(req, res, u, body) {
  const rel = decodeURIComponent(u.pathname.replace(/^\/storage\/v1/, ''));
  const method = req.method;
  const seg = rel.split('/').filter(Boolean);
  const put = (bucket, path, data, upsert) => {
    if (!(bucket in BUCKETS)) return stErr(res, 404, 'Bucket not found', 'Bucket not found');
    const key = `${bucket}/${path}`;
    const ex = objects.get(key);
    if (ex && !upsert) return stErr(res, 400, 'Duplicate', 'The resource already exists');
    const t = new Date().toISOString();
    objects.set(key, { bytes: data.bytes, mimetype: data.mimetype, created_at: ex ? ex.created_at : t, updated_at: t, id: ex ? ex.id : crypto.randomUUID() });
    return send(res, 200, { Id: objects.get(key).id, Key: key });
  };

  if (seg[0] === 'bucket') {
    if (method === 'GET' && seg.length === 1) return send(res, 200, Object.entries(BUCKETS).map(([id, pub]) => ({ id, name: id, public: pub, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' })));
    if (method === 'GET' && seg.length === 2) return seg[1] in BUCKETS ? send(res, 200, { id: seg[1], name: seg[1], public: BUCKETS[seg[1]] }) : stErr(res, 404, 'Bucket not found', 'Bucket not found');
    return stErr(res, 501, 'NotImplemented', 'fake-supabase: bucket op');
  }
  if (seg[0] !== 'object') return stErr(res, 404, 'not_found', 'fake-supabase: storage route not implemented: ' + rel);

  // /object/list/:bucket
  if (seg[1] === 'list' && method === 'POST') {
    const bucket = seg[2]; const j = JSON.parse(body.toString() || '{}');
    if (!(bucket in BUCKETS)) return stErr(res, 404, 'Bucket not found', 'Bucket not found');
    const prefix = (j.prefix || '').replace(/^\/+|\/+$/g, '');
    const pre = prefix ? prefix + '/' : '';
    const files = [], folders = new Set();
    for (const [key, o] of objects) {
      if (!key.startsWith(bucket + '/')) continue;
      const path = key.slice(bucket.length + 1);
      if (!path.startsWith(pre)) continue;
      const rest = path.slice(pre.length);
      if (rest.includes('/')) folders.add(rest.split('/')[0]);
      else files.push(objMeta(rest, o));
    }
    let out = [...[...folders].map((n) => ({ name: n, id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null })), ...files];
    if (j.search) out = out.filter((o) => o.name.toLowerCase().includes(String(j.search).toLowerCase()));
    const col = j.sortBy && j.sortBy.column || 'name'; const desc = j.sortBy && j.sortBy.order === 'desc';
    out.sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (desc ? -1 : 1));
    const off = j.offset || 0; out = out.slice(off, j.limit ? off + j.limit : undefined);
    return send(res, 200, out);
  }

  // /object/upload/sign/:bucket/*path
  if (seg[1] === 'upload' && seg[2] === 'sign') {
    const bucket = seg[3]; const path = seg.slice(4).join('/');
    if (method === 'POST') {
      if (!(bucket in BUCKETS)) return stErr(res, 404, 'Bucket not found', 'Bucket not found');
      if (objects.has(`${bucket}/${path}`) && req.headers['x-upsert'] !== 'true') return stErr(res, 400, 'Duplicate', 'The resource already exists');
      const token = 'su.' + crypto.randomBytes(16).toString('hex');
      signedTokens.set(token, { bucket, path, exp: Date.now() + 7200_000 });
      return send(res, 200, { url: `/object/upload/sign/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}?token=${token}` });
    }
    if (method === 'PUT') {
      const tok = u.searchParams.get('token'); const t = signedTokens.get(tok);
      if (!t || t.bucket !== bucket || t.path !== path || t.exp < Date.now()) return stErr(res, 403, 'Unauthorized', 'Invalid token');
      const data = await parseUploadBody(req, body);
      const r = put(bucket, path, data, req.headers['x-upsert'] === 'true');
      signedTokens.delete(tok);
      return r;
    }
  }

  if (seg[1] === 'copy' && method === 'POST') {
    const j = JSON.parse(body.toString());
    const src = objects.get(`${j.bucketId}/${j.sourceKey}`);
    if (!src) return stErr(res, 404, 'not_found', 'Object not found');
    const dstB = j.destinationBucket || j.bucketId;
    if (!(dstB in BUCKETS)) return stErr(res, 404, 'Bucket not found', 'Bucket not found');
    objects.set(`${dstB}/${j.destinationKey}`, { ...src, id: crypto.randomUUID(), updated_at: new Date().toISOString() });
    return send(res, 200, { Key: `${dstB}/${j.destinationKey}` });
  }
  if (seg[1] === 'move' && method === 'POST') {
    const j = JSON.parse(body.toString());
    const src = objects.get(`${j.bucketId}/${j.sourceKey}`);
    if (!src) return stErr(res, 404, 'not_found', 'Object not found');
    objects.delete(`${j.bucketId}/${j.sourceKey}`);
    objects.set(`${j.destinationBucket || j.bucketId}/${j.destinationKey}`, src);
    return send(res, 200, { message: 'Successfully moved' });
  }
  if (seg[1] === 'sign' && method === 'POST') {
    const bucket = seg[2]; const path = seg.slice(3).join('/');
    if (!objects.has(`${bucket}/${path}`)) return stErr(res, 404, 'not_found', 'Object not found');
    return send(res, 200, { signedURL: `/object/sign/${bucket}/${path}?token=fake` });
  }

  // DELETE /object/:bucket {prefixes}
  if (method === 'DELETE' && seg.length === 2) {
    const bucket = seg[1]; const j = JSON.parse(body.toString() || '{}');
    if (!(bucket in BUCKETS)) return stErr(res, 404, 'Bucket not found', 'Bucket not found');
    const removed = [];
    for (const p of j.prefixes || []) { const o = objects.get(`${bucket}/${p}`); if (o) { objects.delete(`${bucket}/${p}`); removed.push(objMeta(p, o)); } }
    return send(res, 200, removed);
  }

  // GET/HEAD: /object/:bucket/*path | /object/public/:bucket/*path | /object/authenticated/:bucket/*path | /object/sign/:bucket/*path
  if (method === 'GET' || method === 'HEAD') {
    let mode = 'auth', i = 1;
    if (['public', 'authenticated', 'sign'].includes(seg[1])) { mode = seg[1]; i = 2; }
    const bucket = seg[i]; const path = seg.slice(i + 1).join('/');
    if (!(bucket in BUCKETS)) return stErr(res, 404, 'Bucket not found', 'Bucket not found');
    if (mode === 'public' && !BUCKETS[bucket]) return stErr(res, 404, 'not_found', 'Object not found');
    const o = objects.get(`${bucket}/${path}`);
    if (!o) return stErr(res, 404, 'not_found', 'Object not found');
    return send(res, 200, method === 'HEAD' ? null : o.bytes, { 'Content-Type': o.mimetype, 'Content-Length': o.bytes.length, 'Cache-Control': 'max-age=3600', ETag: `"${o.id}"` });
  }

  // POST/PUT /object/:bucket/*path (direct upload)
  if ((method === 'POST' || method === 'PUT') && seg.length >= 3) {
    const bucket = seg[1]; const path = seg.slice(2).join('/');
    const data = await parseUploadBody(req, body);
    return put(bucket, path, data, method === 'PUT' || req.headers['x-upsert'] === 'true');
  }
  return stErr(res, 404, 'not_found', 'fake-supabase: storage route not implemented: ' + method + ' ' + rel);
}

// ---------------------------------------------------------------- admin
async function adminRoute(req, res, u, body) {
  const p = u.pathname.replace('/__admin', '');
  if (p === '/health') return send(res, 200, { ok: true, port: PORT, objects: objects.size });
  if (p === '/reset' && req.method === 'POST') { await loadFixtures(); return send(res, 200, { ok: true }); }
  // Provoca falhas nas próximas chamadas a um caminho (times = quantas; body = corpo do erro)
  if (p === '/fail') { falhas = JSON.parse(body.toString()); return send(res, 200, { ok: true }); }
  // Muda ou insere linhas direto, sem passar pelas regras: {id, patch} ou {row}. `chave` = nome da coluna, quando não é "id".
  if (p.startsWith('/set/')) {
    const t = p.slice(5), j = JSON.parse(body.toString());
    if (j.row) { const r = engine.buildRow(t, j.row); engine.db[t].push(r); return send(res, 200, r); }
    const r = engine.db[t].find((x) => x[j.chave || 'id'] === j.id); if (!r) return send(res, 404, {}); Object.assign(r, j.patch); return send(res, 200, r);
  }
  if (p === '/fator') { fatores.push({ id: crypto.randomUUID(), friendly_name: '', ...JSON.parse(body.toString()) }); return send(res, 200, { ok: true }); }
  if (p === '/log') { const since = Number(u.searchParams.get('since') || 0); return send(res, 200, log.filter((l) => l.seq > since)); }
  if (p === '/errors') { const since = Number(u.searchParams.get('since') || 0); return send(res, 200, pgErrors.filter((e) => e.t > since)); }
  if (p.startsWith('/dump/')) { const t = p.slice(6); return engine.db[t] ? send(res, 200, engine.db[t]) : send(res, 404, { erro: 'unknown table' }); }
  if (p === '/storage') return send(res, 200, [...objects.entries()].map(([k, o]) => ({ key: k, size: o.bytes.length, mimetype: o.mimetype })));
  if (p === '/session') { const email = u.searchParams.get('email') || auth.ADMIN_EMAIL; const s = auth.makeSession(email); return send(res, 200, { session: s, cookieName: auth.cookieName(BASE), cookieValue: auth.cookieValue(s) }); }
  return send(res, 404, { erro: 'unknown admin route' });
}

// ---------------------------------------------------------------- server
const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const u = new URL(req.url, BASE);
  const t0 = Date.now(); const id = ++seq;
  const origEnd = res.end.bind(res);
  res.end = (...a) => { log.push({ seq: id, ms: Date.now() - t0, method: req.method, path: u.pathname + u.search, status: res.statusCode }); if (log.length > 5000) log.shift(); return origEnd(...a); };
  try {
    const body = await readBody(req);
    if (u.pathname.startsWith('/__admin')) return await adminRoute(req, res, u, body);
    const f = falhas.find((x) => x.times > 0 && u.pathname.startsWith(x.path) && (!x.method || x.method === req.method));
    if (f) { f.times--; if (!f.antes) return send(res, f.status, f.body); Object.assign(engine.db[f.antes.tabela].find((x) => x.id === f.antes.id), f.antes.patch); }
    if (u.pathname.startsWith('/auth/v1')) return authRoute(req, res, u, body);
    if (u.pathname.startsWith('/rest/v1')) return restRoute(req, res, u, body);
    if (u.pathname.startsWith('/storage/v1')) return await storageRoute(req, res, u, body);
    return send(res, 404, { error: 'fake-supabase: unknown path ' + u.pathname });
  } catch (e) {
    console.error('fake-supabase error', req.method, req.url, e);
    if (!res.headersSent) send(res, 500, { message: 'fake-supabase internal error: ' + e.message });
  }
});

loadFixtures().then(() => {
  server.listen(PORT, () => console.log(`fake-supabase listening on ${BASE} (${objects.size} storage objects)`));
});
process.on('SIGTERM', () => process.exit(0));
