#!/usr/bin/env node
'use strict';
// Conectar conta com o Instagram, com a Meta simulada (guard.js). Uso: E2E_TOKEN=1 ./start.sh ../.. 3300 conexao && node conexao.js http://localhost:3300
const fs = require('fs'), path = require('path');
const { Ctx } = require('./lib/common');
const APP = process.argv[2] || 'http://localhost:3300', SUPA = process.env.SUPA_URL || 'http://localhost:54321';
const GUARD = path.join(__dirname, 'logs', `guard-${new URL(APP).port}.jsonl`);
const chamadas = () => (fs.existsSync(GUARD) ? fs.readFileSync(GUARD, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m); };
let ok = 0, nok = 0;

(async () => {
  const ctx = new Ctx({ base: APP, supa: SUPA, label: 'conexao' }); await ctx.init();
  const caso = async (nome, fn) => { await ctx.reset(); try { await fn(); ok++; console.log('PASS', nome); } catch (e) { nok++; console.log('FAIL', nome, '\n     ', e.message); } };

  await caso('conectar: lê todas as Páginas em poucas chamadas e guarda só as que têm Instagram', async () => {
    const antes = chamadas().length; const r = await ctx.get('/api/accounts/connect');
    eq(r.status, 307); sim(/\/contas\/conectar\?pid=[0-9a-f-]{36}$/.test(r.location), r.location);
    const c = chamadas().slice(antes); eq(c.filter((x) => x.kind === 'me/accounts').length, 2, 'páginas da lista (100 em 100)');
    eq(c.filter((x) => x.kind === 'pagina').length, 4, 'só as 4 sem Instagram na lista são conferidas uma a uma');
    const [p] = await ctx.dump('pending_connections'); eq(p.payload.length, 98); sim(p.payload.some((x) => x.ig_username === 'pagina26') && p.payload.some((x) => x.ig_username === 'pagina101'), 'faltou página');
    const pg = await ctx.get(new URL(r.location).pathname + new URL(r.location).search); eq(pg.status, 200); sim(pg.text.includes('Página 101') && !pg.text.includes('token-da-pagina'), 'lista de escolha');
  });
  await caso('conectar é sempre lido na hora (duas vezes = duas leituras)', async () => {
    const a = chamadas().length; const x = await ctx.get('/api/accounts/connect'), y = await ctx.get('/api/accounts/connect'); sim(x.location !== y.location, 'mesmo link'); eq(chamadas().slice(a).filter((c) => c.kind === 'me/accounts').length, 4);
  });
  await caso('reconectar renova o token da conta certa', async () => {
    const conta = (await ctx.dump('accounts'))[1]; await ctx.set('accounts', { id: conta.id, patch: { page_id: '9002', page_access_token: 'velho' } });
    const r = await ctx.post(`/api/accounts/${conta.id}/reconectar`, {}); eq(r.status, 200, r.text);
    const contas = await ctx.dump('accounts'); eq(contas.find((a) => a.id === conta.id).page_access_token, 'token-da-pagina-2'); eq(contas.filter((a) => /^token-da-pagina/.test(a.page_access_token)).length, 1, 'só a conta pedida');
    sim(!r.text.includes('token-da-pagina'), 'token vazou na resposta');
  });
  console.log(`\nPASS ${ok}  FAIL ${nok}`); process.exit(nok ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
