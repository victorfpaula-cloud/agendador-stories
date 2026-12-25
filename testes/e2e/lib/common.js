'use strict';
// Shared helpers for the API + UI suites: result collection, HTTP, fixtures ids, backend admin, tiny PNG writer, SP time helpers.
const zlib = require('zlib');
const crypto = require('crypto');
const path = require('path');

// ------------------------------------------------------------------ results
class Results {
  constructor(label) { this.label = label; this.items = []; this.suite = ''; this.verbose = true; }
  start(suite) { this.suite = suite; console.log(`\n=== ${suite} ===`); }
  async check(name, fn) {
    const t0 = Date.now();
    let status = 'PASS', msg = '';
    try { await fn(); } catch (e) { status = 'FAIL'; msg = (e && e.message) || String(e); }
    const item = { suite: this.suite, name, status, msg, ms: Date.now() - t0 };
    this.items.push(item);
    console.log(`${status === 'PASS' ? 'PASS' : 'FAIL'}  ${name}${msg ? `\n        -> ${msg.split('\n').join('\n           ')}` : ''}`);
    return status === 'PASS';
  }
  note(name, msg) { // informational, not counted
    this.items.push({ suite: this.suite, name, status: 'INFO', msg });
    console.log(`INFO  ${name}${msg ? ` -- ${msg}` : ''}`);
  }
  get counts() { const c = { PASS: 0, FAIL: 0, INFO: 0 }; for (const i of this.items) c[i.status]++; return c; }
}

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg || 'values differ'}: expected ${b}, got ${a}`);
}
function includes(hay, needle, msg) {
  if (!String(hay).includes(needle)) throw new Error(`${msg || 'missing text'}: expected to contain ${JSON.stringify(needle)} in ${JSON.stringify(String(hay).slice(0, 300))}`);
}

// ------------------------------------------------------------------ ids (same formula as fake-supabase/fixtures.js)
const uid = (p, n) => `${p}000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ACC = { 1: uid('a1', 1), 2: uid('a1', 2), 3: uid('a1', 3), 4: uid('a1', 4), 5: uid('a1', 5) };
const ACTIVE = ACC[1], INACTIVE = ACC[5];
const NOT_FOUND_UUID = 'dead0000-0000-4000-8000-000000000000';

// ------------------------------------------------------------------ time (America/Sao_Paulo)
function sp(ms = Date.now()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const g = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const dataISO = `${g.year}-${g.month}-${g.day}`;
  return { dataISO, dow: new Date(`${dataISO}T12:00:00Z`).getUTCDay() || 7, min: (Number(g.hour) % 24) * 60 + Number(g.minute), mes: `${g.year}-${g.month}` };
}
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// a clock time that can never be "due" (not within 45 min before now, not in the next 25 min): now + 3h
const safeTime = () => hhmm((sp().min + 180) % 1440);
const futureDay = (n) => addDays(sp().dataISO, n);

// ------------------------------------------------------------------ tiny PNG writer (noise on a base colour => never tiny files)
function crc(buf) { return zlib.crc32(buf) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function makePng(w, h, seed = 1) {
  let s = (seed * 2654435761) >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; };
  const base = [rnd() % 160, rnd() % 160, rnd() % 160];
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (w * 3 + 1); raw[o] = 0;
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) raw[o + 1 + x * 3 + k] = Math.min(255, base[k] + (rnd() % 96));
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const STORY_PNG = (seed = 1) => makePng(108, 192, seed);   // 9:16
const FEED_PNG = (seed = 1) => makePng(96, 120, seed);     // 4:5
const SQUARE_PNG = (seed = 1) => makePng(100, 100, seed);  // 1:1 (gets cropped by the server)
// Chave de acesso como o app guarda no banco (src/lib/chaves.ts), refeita aqui de propósito: se o formato mudar, as chaves já guardadas não abrem mais.
const SEGREDO = 'segredo-de-mentira-do-facebook-dos-testes', mestra = (segredo) => Buffer.from(crypto.hkdfSync('sha256', segredo, 'social-base', 'chaves das contas', 32));
function cifrar(chave, segredo = SEGREDO) { // outro segredo = chave que o app não consegue abrir
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', mestra(segredo), iv), corpo = Buffer.concat([c.update(chave), c.final()]);
  return 'enc:v1:' + Buffer.concat([iv, c.getAuthTag(), corpo]).toString('base64url');
}
function abrir(cifrada) {
  const b = Buffer.from(cifrada.slice(7), 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', mestra(SEGREDO), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString();
}
const dataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`;
const FAKE_MP4 = () => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(40000, 9)]);

// ------------------------------------------------------------------ context: HTTP + backend admin
class Ctx {
  constructor({ base, supa, label, repo }) {
    this.base = base.replace(/\/$/, ''); this.supa = supa.replace(/\/$/, ''); this.label = label; this.repo = repo;
    this.cookies = {};
  }
  async init() {
    const h = await fetch(`${this.supa}/__admin/health`).catch(() => null);
    if (!h || !h.ok) throw new Error(`fake backend not reachable at ${this.supa} (run start.sh first)`);
    for (const [k, email] of [['admin', 'victorfpaula@gmail.com'], ['other', 'intruso@example.com']]) {
      const s = await (await fetch(`${this.supa}/__admin/session?email=${encodeURIComponent(email)}`)).json();
      this.cookies[k] = { name: s.cookieName, value: s.cookieValue };
    }
    this.cookies.garbage = { name: this.cookies.admin.name, value: 'base64-' + Buffer.from(JSON.stringify({ access_token: 'not.a.jwt', refresh_token: 'x', expires_at: 4102444800, token_type: 'bearer', user: {} })).toString('base64url') };
  }
  cookieHeader(who) { const c = this.cookies[who]; return c ? `${c.name}=${c.value}` : ''; }
  async reset() { const r = await fetch(`${this.supa}/__admin/reset`, { method: 'POST' }); if (!r.ok) throw new Error('backend reset failed'); }
  // Muda (ou cria) uma linha direto no banco falso: { id, patch } ou { row }.
  async set(table, body) { const r = await fetch(`${this.supa}/__admin/set/${table}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`set ${table} failed: ${await r.text()}`); return r.json(); }
  async dump(table) { return (await fetch(`${this.supa}/__admin/dump/${table}`)).json(); }
  async storageKeys() { return (await (await fetch(`${this.supa}/__admin/storage`)).json()).map((o) => o.key); }
  async storageHas(bucket, p) { return (await this.storageKeys()).includes(`${bucket}/${p}`); }
  async publicStatus(url) { return (await fetch(url, { method: 'HEAD' })).status; }

  // who: 'admin' (default) | 'other' | 'garbage' | 'none'
  async req(method, p, { json, body, headers = {}, who = 'admin', redirect = 'manual' } = {}) {
    const h = { ...headers };
    if (who !== 'none') h.cookie = this.cookieHeader(who);
    let b = body;
    if (json !== undefined) { h['content-type'] = 'application/json'; b = JSON.stringify(json); }
    const res = await fetch(this.base + p, { method, headers: h, body: b, redirect });
    const text = await res.text();
    let j = null; try { j = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json: j, text, headers: res.headers, location: res.headers.get('location') };
  }
  get(p, o) { return this.req('GET', p, o); }
  post(p, json, o) { return this.req('POST', p, { json, ...o }); }
  patch(p, json, o) { return this.req('PATCH', p, { json, ...o }); }
  put(p, json, o) { return this.req('PUT', p, { json, ...o }); }
  del(p, o) { return this.req('DELETE', p, o); }

  // Real upload flow (same as the browser): /api/uploads/signed-url -> PUT multipart to the signed url on the (fake) storage.
  async upload(bucket, pasta, fileName, bytes, type = 'image/png') {
    const r = await this.post('/api/uploads/signed-url', { bucket, pasta, fileName });
    if (r.status !== 200) throw new Error(`signed-url failed: ${r.status} ${r.text}`);
    const { token, path: p, publicUrl } = r.json;
    const fd = new FormData();
    fd.append('cacheControl', '3600');
    fd.append('', new Blob([bytes], { type }), fileName);
    const put = await fetch(`${this.supa}/storage/v1/object/upload/sign/${bucket}/${p}?token=${token}`, { method: 'PUT', body: fd, headers: { 'x-upsert': 'false' } });
    if (!put.ok) throw new Error(`signed upload PUT failed: ${put.status} ${await put.text()}`);
    return { url: publicUrl, path: p, mediaType: type.startsWith('video/') ? 'VIDEO' : 'IMAGE', token };
  }
}

module.exports = {
  Results, assert, eq, includes, uid, ACC, ACTIVE, INACTIVE, NOT_FOUND_UUID, sp, addDays, hhmm, safeTime, futureDay,
  makePng, STORY_PNG, FEED_PNG, SQUARE_PNG, dataUrl, FAKE_MP4, cifrar, abrir, Ctx,
};
