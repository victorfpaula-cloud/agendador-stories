#!/usr/bin/env node
'use strict';
// Conectar conta com o Instagram e a conferência diária da conexão, com a Meta simulada (guard.js). Uso: E2E_TOKEN=1 E2E_EMAIL=1 ./start.sh ../.. 3300 conexao && node conexao.js http://localhost:3300
const fs = require('fs'), path = require('path');
const { Ctx, cifrar, abrir } = require('./lib/common');
const APP = process.argv[2] || 'http://localhost:3300', SUPA = process.env.SUPA_URL || 'http://localhost:54321';
const GUARD = path.join(__dirname, 'logs', `guard-${new URL(APP).port}.jsonl`);
const chamadas = () => (fs.existsSync(GUARD) ? fs.readFileSync(GUARD, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const cenario = (c) => fs.writeFileSync(GUARD.replace('guard-', 'cenario-'), JSON.stringify(c || {}));
const emails = () => chamadas().filter((c) => c.kind === 'email').map((c) => c.url), limites = () => chamadas().filter((c) => c.kind === 'limite').length, geral = () => chamadas().filter((c) => c.kind === 'acesso-geral').length;
const cron = async (n, h = { 'x-cron-secret': 'testsecret' }) => { const r = await fetch(`${APP}/api/cron/${n}`, { headers: h }); return { status: r.status, json: await r.json() }; };
const horas = (n) => new Date(Date.now() - n * 36e5).toISOString();
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m); };
let ok = 0, nok = 0;

(async () => {
  const ctx = new Ctx({ base: APP, supa: SUPA, label: 'conexao' }); await ctx.init();
  // As contas como estão no banco; `chave` é a chave aberta e diz quando ela está em texto puro ou não abre.
  const aberta = (c) => { if (!c.startsWith('enc:v1:')) return `em texto puro: ${c}`; try { return abrir(c); } catch { return 'não abre'; } };
  const contas = async () => (await ctx.dump('accounts')).map((a) => ({ ...a, chave: aberta(a.page_access_token) })), conta = async (id) => (await contas()).find((a) => a.id === id);
  const caso = async (nome, fn) => { await ctx.reset(); cenario(); try { await fn(); ok++; console.log('PASS', nome); } catch (e) { nok++; console.log('FAIL', nome, '\n     ', e.message); } };

  await caso('conectar: lê todas as Páginas em poucas chamadas e guarda só as que têm Instagram', async () => {
    const antes = chamadas().length; const r = await ctx.get('/api/accounts/connect');
    eq(r.status, 307); sim(/\/contas\/conectar\?pid=[0-9a-f-]{36}$/.test(r.location), r.location);
    const c = chamadas().slice(antes); eq(c.filter((x) => x.kind === 'me/accounts').length, 2, 'páginas da lista (100 em 100)');
    eq(c.filter((x) => x.kind === 'pagina').length, 4, 'só as 4 sem Instagram na lista são conferidas uma a uma');
    const [p] = await ctx.dump('pending_connections'); eq(p.payload.length, 98); sim(p.payload.some((x) => x.ig_username === 'pagina26') && p.payload.some((x) => x.ig_username === 'pagina101'), 'faltou página'); eq(p.payload.filter((x) => aberta(x.page_access_token) !== `token-da-pagina-${Number(x.page_id.slice(3))}`).length, 0, 'chaves guardadas sem cifrar');
    const pg = await ctx.get(new URL(r.location).pathname + new URL(r.location).search); eq(pg.status, 200); sim(pg.text.includes('Página 101') && !pg.text.includes('token-da-pagina'), 'lista de escolha');
  });
  await caso('conectar é sempre lido na hora (duas vezes = duas leituras)', async () => {
    const a = chamadas().length; const x = await ctx.get('/api/accounts/connect'), y = await ctx.get('/api/accounts/connect'); sim(x.location !== y.location, 'mesmo link'); eq(chamadas().slice(a).filter((c) => c.kind === 'me/accounts').length, 4);
  });
  await caso('reconectar renova o token da conta certa', async () => {
    const conta = (await ctx.dump('accounts'))[1]; await ctx.set('accounts', { id: conta.id, patch: { page_id: '9002', page_access_token: 'velho' } });
    const r = await ctx.post(`/api/accounts/${conta.id}/reconectar`, {}); eq(r.status, 200, r.text);
    const l = await contas(); eq(l.find((a) => a.id === conta.id).chave, 'token-da-pagina-2'); eq(l.filter((a) => /token-da-pagina/.test(a.chave)).length, 1, 'só a conta pedida');
    sim(!r.text.includes('token-da-pagina'), 'token vazou na resposta');
  });
  // ---- conferência diária (dentro do gerar-tudo)
  const todas = async (token) => { const l = await ctx.dump('accounts'); for (const a of l) await ctx.set('accounts', { id: a.id, patch: { page_access_token: token } }); return l.filter((a) => a.is_active); };
  const muda = (a, patch) => ctx.set('accounts', { id: a.id, patch });
  const GERAL = 'Acesso geral ao Instagram', falha = (l) => fetch(`${SUPA}/__admin/fail`, { method: 'POST', body: JSON.stringify(l) });

  await caso('conferência: tudo bom, sem e-mail, uma vez por dia e só nas contas ativas', async () => {
    const ativas = await todas('token-bom'), l = limites(), e = emails().length; const r = await cron('gerar-tudo'); eq([r.status, r.json.conexoes], [200, { conferidas: 4, renovadas: 0, caidas: 0, sem_resposta: 0 }]); sim(!JSON.stringify(r.json).includes('token-'), 'token na resposta');
    for (const a of await contas()) eq([!!a.conexao_verificada_em, a.conexao_erro, a.conexao_avisada_em, a.chave, a.token_obtained_at === (a.is_active ? ativas.find((x) => x.id === a.id) : a).token_obtained_at], [a.is_active, null, null, 'token-bom', true]);
    eq((await cron('gerar-tudo')).json.conexoes.conferidas, 0, 'segunda rodada'); eq([limites() - l, emails().length - e], [4, 0]);
    await muda(ativas[0], { conexao_verificada_em: horas(30) }); await muda(ativas[1], { conexao_verificada_em: horas(0) }); eq((await cron('gerar-tudo')).json.conexoes.conferidas, 1, 'a de ontem é conferida de novo');
  });
  await caso('conferência: caiu e renova sozinha, sem incomodar', async () => {
    const [a] = await todas('token-bom'); await muda(a, { page_id: '9002', page_access_token: 'token-morto' }); const e = emails().length; eq((await cron('gerar-tudo')).json.conexoes, { conferidas: 4, renovadas: 1, caidas: 0, sem_resposta: 0 });
    const d = await conta(a.id); eq([d.chave, d.conexao_erro, emails().length - e], ['token-da-pagina-2', null, 0]); sim(Date.parse(d.token_obtained_at) > Date.now() - 60000, 'data da renovação');
  });
  await caso('chaves em texto puro: a primeira rodada cifra todas, até a pausada, sem mexer na data nem mandar a chave na URL', async () => {
    await todas('token-bom'); const antes = await contas(), log = async () => (await (await fetch(`${SUPA}/__admin/log`)).json()).filter((l) => l.path.startsWith('/rest/v1/accounts')); const n = (await log()).length; await cron('gerar-tudo'); const depois = await contas(), feitas = (await log()).slice(n);
    eq(depois.map((a) => [a.chave, a.token_obtained_at]), antes.map((a) => ['token-bom', a.token_obtained_at])); eq(new Set(depois.map((a) => a.page_access_token)).size, 5, 'cada uma com a sua cifra'); sim(!feitas.some((l) => /token-bom|enc%3Av1|enc:v1/.test(l.path)), 'chave na URL'); eq(feitas.filter((l) => l.method === 'PATCH').length, 9, '5 cifradas + 4 conferidas');
    const m = (await log()).length; await cron('gerar-tudo'); eq((await log()).slice(m).filter((l) => l.method === 'PATCH').length, 0, 'segunda rodada'); eq((await contas()).map((a) => a.page_access_token), depois.map((a) => a.page_access_token));
  });
  await caso('chave em texto puro e conta reconectada bem na hora de cifrar: fica a chave nova', async () => {
    const [a] = await todas('token-bom'); await falha([{ path: '/rest/v1/accounts', method: 'PATCH', times: 1, antes: { tabela: 'accounts', id: a.id, patch: { page_access_token: cifrar('novo'), token_obtained_at: horas(0) } } }]); await cron('gerar-tudo'); eq((await contas()).map((x) => x.chave), (await contas()).map((x) => (x.id === a.id ? 'novo' : 'token-bom')));
  });
  await caso('escolher a página conecta a conta com a chave cifrada, e escolher de novo não duplica', async () => {
    const antes = (await contas()).length, escolher = async () => {
      const u = new URL((await ctx.get('/api/accounts/connect')).location), tela = (await ctx.get(u.pathname + u.search)).text, form = tela.split('<form').find((f) => f.includes('name="pageId" value="9002"')); const dados = new FormData();
      for (const [campo] of form.split('</form>')[0].matchAll(/<input[^>]*type="hidden"[^>]*>/g)) dados.append(/name="([^"]*)"/.exec(campo)[1], (/value="([^"]*)"/.exec(campo) || [, ''])[1]);
      const r = await ctx.req('POST', u.pathname + u.search, { body: dados }); eq([r.status, new URL(r.location, APP).pathname + new URL(r.location, APP).search], [303, '/contas'], 'depois de escolher');
    };
    await escolher(); const nova = (await contas()).find((a) => a.page_id === '9002'); eq([nova.chave, nova.name, nova.ig_username, nova.is_active], ['token-da-pagina-2', 'Página 2', 'pagina2', true]); eq((await contas()).length, antes + 1); sim((await ctx.get('/contas')).text.includes('Página 2'), 'lista de contas');
    await muda(nova, { page_access_token: 'velha', is_active: false }); await escolher(); const de = (await contas()).filter((a) => a.page_id === '9002'); eq(de.map((a) => [a.id, a.chave, a.is_active]), [[nova.id, 'token-da-pagina-2', true]], 'a mesma conta, reconectada');
  });
  await caso('chave que não abre é conferida na rodada seguinte, mesmo com a conferência do dia já feita', async () => {
    const [a] = await todas(cifrar('token-bom')); for (const x of await contas()) await muda(x, { conexao_verificada_em: horas(0) }); eq((await cron('gerar-tudo')).json.conexoes.conferidas, 0, 'nada a fazer'); await muda(a, { page_id: '9002', page_access_token: cifrar('token-bom', 'outro segredo qualquer, bem comprido') }); eq((await cron('gerar-tudo')).json.conexoes, { conferidas: 1, renovadas: 1, caidas: 0, sem_resposta: 0 }); eq((await conta(a.id)).chave, 'token-da-pagina-2');
  });
  await caso('chave cifrada: conferência e telas funcionam igual e ela nunca aparece', async () => {
    const chave = cifrar('token-bom'), [a] = await todas(chave), l = limites(); eq((await cron('gerar-tudo')).json.conexoes, { conferidas: 4, renovadas: 0, caidas: 0, sem_resposta: 0 }); eq([limites() - l, (await conta(a.id)).page_access_token], [4, chave]);
    for (const p of ['/hoje', '/contas', `/contas/${a.id}`, `/contas/${a.id}/ajustes`, '/resultados', '/mais', '/api/contas/resumo-do-dia']) { const r = await ctx.get(p); eq(r.status, 200, p); sim(!/enc:v1:|token-bom/.test(r.text), `chave apareceu em ${p}`); }
  });
  await caso('chave que não abre mais (o segredo mudou): renova sozinha; sem conseguir, avisa para reconectar', async () => {
    const [a, b] = await todas('token-bom'), velha = cifrar('token-bom', 'outro segredo qualquer, bem comprido'); await muda(a, { page_id: '9002', page_access_token: velha }); await muda(b, { page_id: '1', page_access_token: velha }); const e = emails().length;
    eq((await cron('gerar-tudo')).json.conexoes, { conferidas: 4, renovadas: 1, caidas: 1, sem_resposta: 0 }); eq([(await conta(a.id)).chave, (await conta(a.id)).conexao_erro], ['token-da-pagina-2', null]); const d = await conta(b.id); eq([d.page_access_token, /não abriu\. Reconecte/.test(d.conexao_erro)], [velha, true]); eq(emails().slice(e), [`${b.name}: a conexão com o Instagram caiu`]);
    const t = (await ctx.get('/hoje')).text; sim(t.includes('A conexão com o Instagram caiu') && !t.includes('enc:v1:'), 'Hoje');
  });
  await caso('lista de páginas para conectar: vale 1 hora e depois é apagada, com as chaves', async () => {
    const ir = async () => { const u = new URL((await ctx.get('/api/accounts/connect')).location); return u.pathname + u.search; }, idDe = (p) => p.split('pid=')[1]; const p = await ir(), velha = await ir(); await ctx.set('pending_connections', { id: idDe(velha), patch: { created_at: horas(1.1) } });
    sim((await ctx.get(p)).text.includes('Página 101'), 'nova'); sim(!(await ctx.get(velha)).text.includes('Página 101'), 'a vencida ainda abre'); await cron('gerar-tudo'); eq((await ctx.dump('pending_connections')).map((x) => x.id), [idDe(p)], 'sobraram');
  });
  await caso('conferência: caíram duas e não dá para renovar: 1 e-mail só, aviso nas telas e no agente, e some quando volta', async () => {
    const [a, b, c] = await todas('token-bom'); await muda(a, { page_access_token: 'token-morto' }); await muda(b, { page_access_token: 'token-sem-permissao' }); const e = emails().length;
    eq((await cron('gerar-tudo')).json.conexoes, { conferidas: 4, renovadas: 0, caidas: 2, sem_resposta: 0 }); eq(emails().slice(e), ['2 contas perderam a conexão com o Instagram']); const d = await conta(a.id); sim(/changed the password/.test(d.conexao_erro) && d.conexao_avisada_em && d.chave === 'token-morto', JSON.stringify(d));
    for (let i = 0; i < 3; i++) eq((await cron('gerar-tudo')).json.conexoes.conferidas, 2, 'caídas são conferidas em toda rodada'); eq(emails().length - e, 1, 'e-mails');
    const hoje = await ctx.get('/hoje'); eq((hoje.text.match(/Vi na conferência diária/g) || []).length > 0, true, 'Hoje'); sim(hoje.text.includes('A conexão com o Instagram caiu'), 'Hoje'); sim(!/token-(morto|sem)/.test(hoje.text), 'token na tela');
    sim((await ctx.get('/contas')).text.includes('Reconectar'), 'Contas'); sim((await ctx.get(`/contas/${a.id}/ajustes`)).text.includes('A conexão caiu'), 'Ajustes'); sim(!(await ctx.get(`/contas/${c.id}/ajustes`)).text.includes('A conexão caiu'), 'conta boa');
    await muda(a, { page_access_token: 'token-bom' }); await cron('gerar-tudo'); const v = await conta(a.id); eq([v.conexao_erro, v.conexao_avisada_em], [null, null]); eq(emails().length - e, 1);
    await muda(a, { page_access_token: 'token-morto', conexao_verificada_em: null }); await cron('gerar-tudo'); eq(emails().slice(e + 1), [`${a.name}: a conexão com o Instagram caiu`], 'nova queda avisa de novo');
  });
  await caso('conferência: o acesso novo também não publica: não troca e avisa', async () => {
    const [a] = await todas('token-bom'); await muda(a, { page_id: '9004', page_access_token: 'token-morto' }); await cron('gerar-tudo'); const d = await conta(a.id); eq([d.chave, !!d.conexao_erro, d.token_obtained_at], ['token-morto', true, a.token_obtained_at]);
  });
  await caso('conferência: instabilidade do Instagram não vira alarme e é conferida de novo', async () => {
    const [a, b] = await todas('token-bom'); await muda(a, { page_access_token: 'token-instavel' }); await muda(b, { page_access_token: 'EAA-sem-rede', conexao_verificada_em: horas(30) }); const e = emails().length; const r = await cron('gerar-tudo'); eq([r.status, r.json.conexoes], [200, { conferidas: 2, renovadas: 0, caidas: 0, sem_resposta: 2 }]);
    const d = await conta(a.id); eq([d.conexao_verificada_em, d.conexao_erro, emails().length - e], [null, null, 0]); await muda(a, { page_access_token: 'token-bom' }); await cron('gerar-tudo'); sim((await conta(a.id)).conexao_verificada_em, 'não conferiu de novo');
  });
  await caso('conferência: reconectada enquanto conferia não é marcada como caída', async () => {
    const [a] = await todas(cifrar('token-bom')); await muda(a, { page_access_token: cifrar('token-morto') }); for (const x of (await ctx.dump('accounts')).filter((x) => x.id !== a.id)) await muda(x, { conexao_verificada_em: horas(0) }); const e = emails().length;
    await falha([{ path: '/rest/v1/accounts', method: 'PATCH', times: 1, antes: { tabela: 'accounts', id: a.id, patch: { page_access_token: 'novo', token_obtained_at: horas(0) } } }]); await cron('gerar-tudo'); const d = await conta(a.id); eq([d.page_access_token, d.conexao_erro, emails().length - e], ['novo', null, 0]);
  });
  await caso('Reconectar limpa o aviso na hora', async () => {
    const [a] = await todas('token-bom'); await muda(a, { page_access_token: 'token-morto' }); await cron('gerar-tudo'); sim((await conta(a.id)).conexao_erro, 'devia estar caída'); await muda(a, { page_id: '9002' });
    eq((await ctx.post(`/api/accounts/${a.id}/reconectar`, {})).status, 200); const d = await conta(a.id); eq([d.chave, d.conexao_erro, d.conexao_avisada_em, d.conexao_verificada_em], ['token-da-pagina-2', null, null, null]); sim(!(await ctx.get('/hoje')).text.includes('Vi na conferência diária'), 'aviso ficou'); await cron('gerar-tudo'); sim((await conta(a.id)).conexao_verificada_em, 'confere a nova');
  });
  await caso('e-mail fora do ar: tenta avisar de novo na rodada seguinte', async () => {
    const [a] = await todas('token-bom'); await muda(a, { page_access_token: 'token-morto' }); const e = emails().length; cenario({ emailFora: true }); await cron('gerar-tudo'); eq((await conta(a.id)).conexao_avisada_em, null); cenario(); await cron('gerar-tudo'); await cron('gerar-tudo'); eq(emails().length - e, 1);
  });
  await caso('acesso geral: avisa 1x quando está para vencer e quando vence; conferido 1x por dia', async () => {
    await todas('token-bom'); const e = emails().length, g = geral(), amanha = async () => { const l = (await ctx.dump('motor_saude')).find((m) => m.motor === GERAL); await ctx.set('motor_saude', { chave: 'motor', id: GERAL, patch: { atualizado_em: horas(30) } }); return l; };
    await cron('gerar-tudo'); await cron('gerar-tudo'); eq([emails().length - e, geral() - g], [0, 1], 'sem data para vencer');
    await amanha(); cenario({ acessoGeral: 40 * 86400 }); await cron('gerar-tudo'); eq(emails().length - e, 0, 'vence em 40 dias');
    await amanha(); cenario({ acessoGeral: 5 * 86400 }); await cron('gerar-tudo'); sim(/^O acesso geral ao Instagram vence em \d\d\/\d\d\/\d{4}$/.test(emails()[e]), emails()[e]); await amanha(); await cron('gerar-tudo'); eq(emails().length - e, 1, 'não repete todo dia'); eq((await amanha()).falhas_seguidas, 2);
    cenario(); await cron('gerar-tudo'); eq((await amanha()).falhas_seguidas, 0, 'renovado'); cenario({ acessoGeral: 'morto' }); await cron('gerar-tudo'); eq(emails().slice(e + 1), ['O acesso geral ao Instagram venceu']);
    await amanha(); cenario({ acessoGeral: 'sem-exame' }); await cron('gerar-tudo'); eq((await amanha()).falhas_seguidas, 0, 'sem poder examinar, basta responder');
  });
  await caso('conferência com o banco fora do ar não derruba a geração', async () => {
    await falha([{ path: '/rest/v1/accounts', times: 99, status: 500, body: { message: 'banco fora' } }]); const r = await cron('gerar-tudo'); sim(r.json.storiesCiclo && !r.json.storiesCiclo.erro, JSON.stringify(r.json).slice(0, 300)); sim(r.json.conexoes.erro, 'devia dizer que falhou');
  });
  cenario();
  console.log(`\nPASS ${ok}  FAIL ${nok}`); process.exit(nok ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
