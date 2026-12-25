'use strict';
const crypto = require('crypto');
// Fake JWT helpers + the exact session cookie format @supabase/ssr 0.5.x reads/writes.
const b64u = (s) => Buffer.from(s).toString('base64url');

const ADMIN_EMAIL = 'victorfpaula@gmail.com';
const OTHER_EMAIL = 'intruso@example.com';
const PASSWORD = 'senha-teste';

function userFor(email) {
  const id = email === ADMIN_EMAIL ? 'c0ffee00-0000-4000-8000-000000000001' : 'c0ffee00-0000-4000-8000-000000000002';
  return {
    id, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: '2026-01-01T00:00:00Z', phone: '',
    confirmed_at: '2026-01-01T00:00:00Z', last_sign_in_at: '2026-12-01T00:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [],
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', is_anonymous: false,
  };
}

function makeJwt(email, ttlSec = 3600 * 24 * 365, { sid, aal = 'aal1' } = {}) {
  const u = userFor(email);
  const now = Math.floor(Date.now() / 1000);
  const payload = { aud: 'authenticated', exp: now + ttlSec, iat: now, sub: u.id, email, role: 'authenticated', aal, session_id: sid || 'sess-' + u.id };
  return `${b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64u(JSON.stringify(payload))}.fakesignature`;
}

function decodeJwt(tok) {
  try {
    const [, p, assinatura] = tok.split('.');
    if (assinatura !== 'fakesignature') return null; // o Supabase recusa token que não foi ele que assinou
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (payload.exp && payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch { return null; }
}

function makeSession(email, ttlSec = 3600 * 24 * 365, { sid, aal, user } = {}) {
  const access = makeJwt(email, ttlSec, { sid, aal });
  return {
    access_token: access, token_type: 'bearer', expires_in: ttlSec, expires_at: Math.floor(Date.now() / 1000) + ttlSec,
    refresh_token: 'refresh-' + b64u(JSON.stringify({ email, sid })), user: user || userFor(email),
  };
}

// Código de 6 números do autenticador (RFC 6238), para o simulador e para os testes.
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const novaChave = () => Array.from(crypto.randomBytes(32), (b) => BASE32[b % 32]).join('');
function totp(chave, ms = Date.now()) {
  const bits = [...chave].map((c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const passo = Buffer.alloc(8); passo.writeBigUInt64BE(BigInt(Math.floor(ms / 30000)));
  const h = crypto.createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(passo).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

// @supabase/ssr: cookie name is `sb-<first label of supabase host>-auth-token`; value is "base64-" + base64url(JSON session)
// (the server client also accepts raw JSON). Chunked as .0 .1 when > 3180 chars (not needed for our size).
function cookieName(supabaseUrl) { return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`; }
function cookieValue(session) { return 'base64-' + b64u(JSON.stringify(session)); }

module.exports = { ADMIN_EMAIL, OTHER_EMAIL, PASSWORD, userFor, makeJwt, decodeJwt, makeSession, cookieName, cookieValue, novaChave, totp };
