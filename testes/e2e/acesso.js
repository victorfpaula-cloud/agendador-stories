#!/usr/bin/env node
'use strict';
// Quem entra no app: senha, verificação em duas etapas, código por e-mail e o selo de 1 hora. Fala com o app como o navegador fala, sem tela.
// Uso: E2E_EMAIL=1 ./start.sh ../.. 3300 acesso && node acesso.js http://localhost:3300
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { ADMIN_EMAIL: DONO, OTHER_EMAIL: OUTRO, PASSWORD, userFor, cookieName, cookieValue, totp } = require('./fake-supabase/auth');
const APP = process.argv[2] || 'http://localhost:3300', SUPA = process.env.SUPA_URL || 'http://localhost:54321';
const GUARD = path.join(__dirname, 'logs', `guard-${new URL(APP).port}.jsonl`);
const linhas = () => (fs.existsSync(GUARD) ? fs.readFileSync(GUARD, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const emails = () => linhas().filter((l) => l.kind === 'email'), cenario = (c) => fs.writeFileSync(GUARD.replace('guard-', 'cenario-'), JSON.stringify(c || {}));
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m); };
const admin = (p, b) => fetch(`${SUPA}/__admin${p}`, b === undefined ? {} : { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
// Quantas vezes o app foi ao login do Supabase enquanto fazia algo
const idas = async (fn, rota = '/auth/v1/user') => { const [a] = (await admin('/log')).slice(-1); await fn(); return (await admin(`/log?since=${a ? a.seq : 0}`)).filter((l) => l.path.startsWith(rota)).length; };

const login = async (metodo, p, s, corpo) => { const r = await fetch(`${SUPA}/auth/v1${p}`, { method: metodo, headers: { 'content-type': 'application/json', ...(s ? { authorization: `Bearer ${s.access_token}` } : {}) }, body: corpo && JSON.stringify(corpo) }); return { status: r.status, json: await r.json().catch(() => null) }; };
const senha = async (email = DONO) => (await login('POST', '/token?grant_type=password', null, { email, password: PASSWORD })).json;
const digitar = async (s, fator, codigo) => { const d = await login('POST', `/factors/${fator}/challenge`, s, {}); return login('POST', `/factors/${fator}/verify`, s, { challenge_id: d.json.id, code: codigo }); };
// Liga a verificação e devolve a sessão que já deu o código
const ligar = async (s) => { const { id, totp: t } = (await login('POST', '/factors', s, { factor_type: 'totp', issuer: 'Social Base' })).json; const v = await digitar(s, id, totp(t.secret)); eq(v.status, 200, 'ligar'); return { fator: id, chave: t.secret, sessao: v.json }; };

const NOME = cookieName(SUPA), API = '/api/contas/resumo-do-dia', SEM_CODIGO = '/api/auth/sem-codigo';
async function pedir(p, { s, selo, corpo, cab = {} } = {}) {
  const cookie = [s && `${NOME}=${typeof s === 'string' ? s : cookieValue(s)}`, selo && `sb-selo=${encodeURIComponent(selo)}`].filter(Boolean).join('; ');
  const r = await fetch(APP + p, { method: corpo ? 'POST' : 'GET', redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...(corpo ? { 'content-type': 'application/json' } : {}), ...cab }, body: corpo && JSON.stringify(corpo) });
  const postos = Object.fromEntries(r.headers.getSetCookie().map((c) => { const [k, ...v] = c.split(';')[0].split('='); return [k, decodeURIComponent(v.join('='))]; }));
  const texto = await r.text(); let json = null; try { json = JSON.parse(texto); } catch { /* página */ }
  return { status: r.status, vai: r.headers.get('location'), texto, json, selo: postos['sb-selo'], sessao: postos[NOME] };
}
const hmac = (t) => crypto.createHmac('sha256', 'fake').update(t); // a chave de serviço dos testes
const seloDe = (email, sessao, expira) => `${expira}|${hmac(`selo:${email}|${sessao}|${expira}`).digest('hex')}`;
const idDaSessao = (s) => JSON.parse(Buffer.from(s.access_token.split('.')[1], 'base64url')).session_id;
const codigoDoEmail = (fator, janelasAtras) => Array.from(hmac(`sem-codigo|${fator}|${Math.floor(Date.now() / 900000) - janelasAtras}`).digest().subarray(0, 10), (b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');

let ok = 0, nok = 0;
const caso = async (nome, fn) => { await admin('/reset', {}); cenario(); try { await fn(); ok++; console.log('PASS', nome); } catch (e) { nok++; console.log('FAIL', nome, '\n     ', e.message); } };
const abre = async (s, m) => { eq([(await pedir(API, { s })).status, (await pedir('/contas', { s })).status], [200, 200], m); };
const naoAbre = async (s, m) => { const a = await pedir(API, { s }), p = await pedir('/contas', { s }); eq([a.status, p.status, new URL(p.vai, APP).pathname, a.selo, p.selo], [401, 307, '/login', undefined, undefined], m); sim(a.json.erro, 'sem mensagem'); };

(async () => {
  // ---- selo de 1 hora
  await caso('selo: a primeira tela confere no Supabase e as outras, por 1 hora, não', async () => {
    const s = await senha(); let r; eq(await idas(async () => { r = await pedir('/contas', { s }); }), 1); eq(r.status, 200); const falta = Number(r.selo.split('|')[0]) - Date.now(); sim(falta > 3590000 && falta <= 3600000, 'validade');
    eq(await idas(async () => { for (const p of ['/contas', API, '/hoje']) eq((await pedir(p, { s, selo: r.selo })).status, 200, p); }), 0);
  });
  await caso('selo: só vale com a sessão em que nasceu (outra sessão, outra pessoa, sem sessão ou cookie falso não aproveitam)', async () => {
    const a = await senha(), b = await senha(), { selo } = await pedir(API, { s: a }); eq(await idas(async () => { eq((await pedir(API, { s: b, selo })).status, 200); }), 1, 'outra sessão da mesma pessoa');
    eq((await pedir(API, { s: await senha(OUTRO), selo })).status, 403, 'outra pessoa'); eq((await pedir(API, { selo })).status, 401, 'sem sessão');
    // sessão inventada, copiando e-mail e número da sessão de verdade mas sem o selo dela
    const falsa = { ...a, access_token: `x.${Buffer.from(JSON.stringify({ email: DONO, session_id: 'inventada', aal: 'aal2' })).toString('base64url')}.y` }; eq((await pedir(API, { s: falsa, selo })).status, 401, 'cookie falso');
  });
  await caso('selo vencido, mexido ou do formato antigo é ignorado: confere de novo', async () => {
    const s = await senha(), sid = idDaSessao(s), daqui = Date.now() + 60000, bom = seloDe(DONO, sid, daqui); eq(await idas(async () => { eq((await pedir(API, { s, selo: bom })).status, 200); }), 0, 'selo certo');
    const antigo = `${DONO}|${daqui}|${hmac(`selo:${DONO}|${daqui}`).digest('hex')}`;
    for (const [nome, selo] of Object.entries({ vencido: seloDe(DONO, sid, Date.now() - 1000), mexido: bom.slice(0, -1) + (bom.endsWith('0') ? '1' : '0'), esticado: bom.replace(String(daqui), String(daqui + 9e9)), antigo, lixo: '|||', vazio: 'x' })) eq(await idas(async () => { eq((await pedir(API, { s, selo })).status, 200, nome); }), 1, nome);
  });
  // ---- verificação em duas etapas
  await caso('duas etapas ligada: a senha sozinha não abre página nem API; com o código abre tudo', async () => {
    const casa = await senha(), { fator, chave, sessao } = await ligar(casa); await abre(sessao, 'quem ligou'); await naoAbre(casa, 'a sessão antiga, só com a senha');
    const s = await senha(); await naoAbre(s, 'senha certa sem código'); eq((await digitar(s, fator, '000000')).status, 422); await naoAbre(s, 'código errado'); const v = await digitar(s, fator, totp(chave)); eq(v.status, 200); await abre(v.json, 'com o código'); await abre(sessao, 'o outro aparelho com código continua');
  });
  await caso('duas etapas ligada: o selo de antes, só com a senha, não vale para a entrada nova', async () => {
    const a = await senha(), { selo } = await pedir(API, { s: a }); await ligar(a); const nova = await senha(); eq((await pedir(API, { s: nova, selo })).status, 401);
  });
  await caso('sessão vencida é renovada sozinha: com código continua com código, e sem código continua fora', async () => {
    const vencer = (s) => ({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60 }); const simples = await senha(); let r; eq(await idas(async () => { r = await pedir(API, { s: vencer(simples) }); }, '/auth/v1/token'), 1, 'renovações'); eq(r.status, 200); sim(r.sessao && r.selo, 'cookie novo'); await abre(r.sessao, 'cookie renovado'); eq((await pedir(API, { s: r.sessao, selo: r.selo })).status, 200);
    const { sessao } = await ligar(await senha()); r = await pedir(API, { s: vencer(sessao) }); eq(r.status, 200, 'com código'); await abre(r.sessao, 'renovada com código'); await naoAbre(vencer(await senha()), 'sem código');
  });
  await caso('autenticador não confirmado ou de outro tipo não tranca o dono', async () => {
    const s = await senha(); await login('POST', '/factors', s, { factor_type: 'totp' }); await abre(s, 'cadastro pela metade'); await admin('/fator', { uid: userFor(DONO).id, factor_type: 'phone', status: 'verified' }); await abre(s, 'telefone, criado por outro app');
  });
  await caso('duas etapas ligada não atrapalha o Muse nem as publicações automáticas', async () => {
    await ligar(await senha()); const chave = 'sb_' + 'a'.repeat(48); await admin('/set/agent_api_keys', { row: { nome: 'total', escopo: 'total', prefixo: 'sb_aaaa', key_hash: crypto.createHash('sha256').update(chave).digest('hex') } }); const cab = { authorization: `Bearer ${chave}` };
    eq((await pedir(API, { cab })).status, 200, 'app pela chave'); eq((await pedir('/api/mcp', { cab, corpo: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).status, 200, 'MCP'); eq((await pedir('/api/cron/publicar-tudo', { cab: { 'x-cron-secret': 'testsecret' } })).status, 200, 'cron'); eq((await pedir(SEM_CODIGO, { cab, corpo: {} })).status, 403, 'agente não mexe no login');
  });
  // ---- perdeu o autenticador
  await caso('perdeu o autenticador: o código do e-mail entra e desliga a verificação', async () => {
    const { fator } = await ligar(await senha()); const s = await senha(), n = emails().length; eq((await pedir(SEM_CODIGO, { s, corpo: {} })).status, 200); const [e, ...mais] = emails().slice(n); eq([e.url, mais.length], ['Código para entrar no Social Base', 0]); const codigo = /\n([A-Z2-9]{5}-[A-Z2-9]{5})\n/.exec(e.texto)[1]; eq(codigo.replace('-', ''), codigoDoEmail(fator, 0));
    await pedir(SEM_CODIGO, { s, corpo: {} }); eq(emails().length - n, 1, 'tocar de novo não manda outro'); await naoAbre(s, 'pedir o código não abre nada');
    for (const errado of ['AAAAAAAAAA', codigo.slice(0, -1), codigo + 'A', codigoDoEmail(fator, 2), codigoDoEmail('outro', 0)]) { const r = await pedir(SEM_CODIGO, { s, corpo: { codigo: errado } }); eq([r.status, /errado ou vencido/.test(r.json.erro)], [400, true], errado); } await naoAbre(s, 'depois dos errados');
    eq((await pedir(SEM_CODIGO, { s, corpo: { codigo: ` ${codigo.toLowerCase()} ` } })).json, { ok: true }); await abre(s, 'entrou'); await abre(await senha(), 'a senha volta a bastar');
  });
  await caso('perdeu o autenticador: vale o código de até 15 minutos atrás, e não vale para um autenticador novo', async () => {
    const um = await ligar(await senha()); let s = await senha(); eq((await pedir(SEM_CODIGO, { s, corpo: { codigo: codigoDoEmail(um.fator, 1) } })).status, 200); await abre(s, 'janela anterior');
    const dois = await ligar(await senha()); s = await senha(); eq((await pedir(SEM_CODIGO, { s, corpo: { codigo: codigoDoEmail(um.fator, 0) } })).status, 400); await naoAbre(s, 'código do autenticador antigo'); sim(dois.fator !== um.fator, 'autenticador novo');
  });
  await caso('perdeu o autenticador: sem a senha não acontece nada, e e-mail ou Supabase fora do ar não derruba nem abre', async () => {
    const n = emails().length; eq((await pedir(SEM_CODIGO, { corpo: {} })).status, 401, 'sem entrar'); eq((await pedir(SEM_CODIGO, { s: await senha(OUTRO), corpo: {} })).status, 403, 'outra pessoa'); eq((await pedir(SEM_CODIGO, { s: await senha(), corpo: {} })).json, { ok: true }, 'desligada: nada a fazer'); eq(emails().length, n, 'e-mails');
    const { fator } = await ligar(await senha()), s = await senha(); cenario({ emailFora: true }); const r = await pedir(SEM_CODIGO, { s, corpo: {} }); eq(r.status, 502); sim(/Tente de novo/.test(r.json.erro), r.json.erro);
    await admin('/fail', [{ path: '/auth/v1/admin/', times: 9, status: 500, body: { message: 'fora' } }]); eq((await pedir(SEM_CODIGO, { s, corpo: { codigo: codigoDoEmail(fator, 0) } })).status, 502); await admin('/fail', []); await naoAbre(s, 'nada mudou');
  });
  cenario();
  console.log(`\nPASS ${ok}  FAIL ${nok}`); process.exit(nok ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
