#!/usr/bin/env node
'use strict';
// Provoca falhas de propósito e confere que os motores se comportam com segurança.
// Uso: E2E_EMAIL=1 E2E_DRIVE=1 ./start.sh ../.. 3300 robustez && node robustez.js http://localhost:3300
const fs = require('fs'), path = require('path');
const { cifrar } = require('./lib/common');
const APP = process.argv[2] || 'http://localhost:3300', SUPA = process.env.SUPA_URL || 'http://localhost:54321';
const GUARD = path.join(__dirname, 'logs', `guard-${new URL(APP).port}.jsonl`);
const post = (u, b) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b ?? {}) }).then((r) => r.json());
const reset = () => post(`${SUPA}/__admin/reset`), fail = (l) => post(`${SUPA}/__admin/fail`, l), set = (t, b) => post(`${SUPA}/__admin/set/${t}`, b);
const dump = (t) => fetch(`${SUPA}/__admin/dump/${t}`).then((r) => r.json());
const cron = async (n) => { const r = await fetch(`${APP}/api/cron/${n}`, { headers: { 'x-cron-secret': 'testsecret' } }); return { status: r.status, json: await r.json() }; };
const linhas = () => (fs.existsSync(GUARD) ? fs.readFileSync(GUARD, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const emails = () => linhas().filter((l) => l.host === 'api.resend.com').length, meta = () => linhas().filter((l) => /facebook|instagram/.test(l.host)).length;
const min = (n) => new Date(Date.now() - n * 60000).toISOString();
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const dias = (n) => { const d = new Date(hojeSP() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const storage = () => fetch(`${SUPA}/__admin/storage`).then((r) => r.json());
let ok = 0, nok = 0;
const caso = async (nome, fn) => { await reset(); try { await fn(); ok++; console.log('PASS', nome); } catch (e) { nok++; console.log('FAIL', nome, '\n     ', e.message); } };
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const ERRO = { status: 500, body: { code: 'XX', message: 'banco fora' } }, JWT = { status: 401, body: { code: 'PGRST303', message: 'JWT issued at future' } };

async function unico(extra = {}) {
  const base = (await dump('story_ciclo_item'))[0], conta = (await dump('accounts')).find((a) => a.is_active);
  return set('story_unico_posts', { row: { grupo_id: crypto.randomUUID(), account_id: conta.id, dia: hojeSP(), scheduled_at: min(2), media_url: base.media_url, media_path: base.media_path, media_type: 'IMAGE', status: 'pending', ...extra } });
}
const ver = async (t, id) => (await dump(t)).find((x) => x.id === id);
// Post do Feed com destinos: contas = [[posição da conta, status, extra?]]
const publicados = () => linhas().filter((l) => l.kind === 'publicou').length;
const temArquivo = async (bucket, p) => (await storage()).some((o) => o.key === `${bucket}/${p}`);
async function feed(extra = {}, contas = [[0, 'pending']]) {
  const base = (await dump('feed_post_media')).find((m) => m.media_path && m.media_type === 'IMAGE'), todas = await dump('accounts');
  const p = await set('feed_posts', { row: { caption: 'teste', scheduled_at: min(2), media_type: 'IMAGE', share_to_feed: false, source: 'manual', status: 'pending', ...extra } });
  const m = await set('feed_post_media', { row: { feed_post_id: p.id, position: 0, media_url: base.media_url, media_path: base.media_path, media_type: 'IMAGE' } });
  const c = []; for (const [i, status, mais] of contas) c.push(await set('feed_post_accounts', { row: { feed_post_id: p.id, account_id: todas[i].id, status, ...mais } }));
  return { ...p, midia: m, contas: c };
}
const destinos = async (p) => (await dump('feed_post_accounts')).filter((a) => a.feed_post_id === p.id);

(async () => {
  await caso('dias fechados ilegíveis: nada é publicado e o Story continua na fila', async () => {
    const u = await unico(); await fail([{ path: '/rest/v1/dias_fechados', times: 99, ...ERRO }]); const m = meta();
    const r = await cron('publicar-tudo'); eq(r.status, 500); if (!/dias fechados/.test(r.json.storiesUnico.erro)) throw new Error(JSON.stringify(r.json.storiesUnico));
    const d = await ver('story_unico_posts', u.id); eq([d.status, d.tentativas], ['pending', 0]); eq(meta(), m, 'chamadas ao Instagram');
  });
  await caso('dias fechados falham 1x: a repetição resolve e segue', async () => {
    const u = await unico(); await set('dias_fechados', { row: { account_id: u.account_id, dia: u.dia } });
    await fail([{ path: '/rest/v1/dias_fechados', times: 1, ...ERRO }]); const m = meta();
    const r = await cron('publicar-tudo'); eq(r.status, 200); eq((await ver('story_unico_posts', u.id)).error_message, 'Dia fechado — não publicado.'); eq(meta(), m);
  });
  await caso('dia fechado com "sai mesmo assim": tenta publicar', async () => {
    const u = await unico({ ignora_dia_fechado: true }); await set('dias_fechados', { row: { account_id: u.account_id, dia: u.dia } }); const m = meta();
    await cron('publicar-tudo'); eq((await ver('story_unico_posts', u.id)).tentativas, 1); if (meta() <= m) throw new Error('não tentou');
  });
  await caso('401 "JWT issued at future": repete e a rodada passa', async () => {
    await fail([{ path: '/rest/v1/', times: 2, ...JWT }]); const r = await cron('publicar-stories-ciclo'); eq(r.status, 200); eq(r.json.erro, undefined);
  });
  await caso('401 em gravação: repete sem duplicar', async () => {
    const u = await unico(); await fail([{ path: '/rest/v1/story_unico_posts', method: 'PATCH', times: 1, ...JWT }]);
    await cron('publicar-tudo'); eq((await ver('story_unico_posts', u.id)).tentativas, 1);
  });
  await caso('401 por outro motivo: não fica repetindo', async () => {
    await fail([{ path: '/rest/v1/', times: 99, status: 401, body: { message: 'Invalid API key' } }]); const t = Date.now();
    const r = await cron('publicar-stories-ciclo'); if (!r.json.erro) throw new Error('devia dar erro'); if (Date.now() - t > 1500) throw new Error('demorou');
  });
  await caso('motor falhando: 1 e-mail na 3ª vez seguida, sem repetir, e zera ao voltar', async () => {
    const e = emails(); await fail([{ path: '/rest/v1/schedule_slots', times: 99, ...ERRO }]);
    for (const n of [0, 0, 1, 1, 1]) { eq((await cron('publicar-tudo')).status, 500); eq(emails() - e, n, 'e-mails'); }
    await fail([]); eq((await cron('publicar-tudo')).status, 200); eq((await dump('motor_saude')).filter((m) => !/^rodada/.test(m.motor)).map((m) => m.falhas_seguidas), [0]); eq(emails() - e, 1);
  });
  await caso('tabela de saúde fora do ar: publicação segue e não dispara e-mail', async () => {
    const e = emails(); await fail([{ path: '/rest/v1/motor_saude', times: 99, ...ERRO }]); for (let i = 0; i < 4; i++) eq((await cron('publicar-tudo')).status, 200); eq(emails(), e);
  });
  for (const [t, extra] of [['story_unico_posts', {}], ['story_ciclo_posts', {}]]) {
    await caso(`${t}: preso há 20 min vira erro, avisa 1x e não republica`, async () => {
      const base = t === 'story_unico_posts' ? await unico({ status: 'publishing', reivindicado_em: min(20), scheduled_at: min(21) }) : await cicloPreso({ reivindicado_em: min(20), scheduled_at: min(21) });
      const e = emails(), m = meta(); await cron('publicar-tudo'); await cron('publicar-tudo');
      const d = await ver(t, base.id); eq(d.status, 'error'); if (!/travou/.test(d.error_message)) throw new Error(d.error_message); eq(emails() - e, 1); eq(meta(), m); if (!d.media_url) throw new Error('perdeu a arte');
    });
    await caso(`${t}: publicando agora (atrasado 90 min, começou há 3) não é mexido`, async () => {
      const x = { status: 'publishing', reivindicado_em: min(3), scheduled_at: min(90) }; const b = t === 'story_unico_posts' ? await unico(x) : await cicloPreso(x);
      await cron('publicar-tudo'); eq((await ver(t, b.id)).status, 'publishing');
    });
    await caso(`${t}: preso antigo, sem registro, fecha sem e-mail`, async () => {
      const x = { status: 'publishing', scheduled_at: min(60 * 24 * 60) }; const b = t === 'story_unico_posts' ? await unico(x) : await cicloPreso(x);
      const e = emails(); await cron('publicar-tudo'); eq((await ver(t, b.id)).status, 'error'); eq(emails(), e);
    });
  }
  async function cicloPreso(x) {
    const it = (await dump('story_ciclo_item'))[0], c = (await dump('story_ciclo_categoria')).find((k) => k.id === it.category_id);
    return set('story_ciclo_posts', { row: { account_id: c.account_id, category_id: c.id, dia: hojeSP(), media_url: it.media_url, media_path: it.media_path, media_type: 'IMAGE', status: 'publishing', ...x } });
  }
  // ---- vigia: alguém de fora percebe quando os motores param
  const saude = async () => { const r = await fetch(`${APP}/api/saude`); return [r.status, await r.json()]; };
  const vigia = async (h = { authorization: 'Bearer testsecret' }) => { const r = await fetch(`${APP}/api/cron/vigia`, { headers: h }); return [r.status, await r.json()]; };
  const semRodarHa = (motor, m) => set('motor_saude', { chave: 'motor', id: `rodada: ${motor}`, patch: { atualizado_em: min(m) } });
  await caso('vigia: motores rodando = tudo certo, sem e-mail; sem a chave não responde', async () => {
    eq(await saude(), [200, { ok: true }], 'antes da primeira rodada'); await cron('publicar-tudo'); await cron('gerar-tudo'); eq((await dump('motor_saude')).map((m) => m.motor).sort(), ['rodada: gerar-tudo', 'rodada: publicar-tudo']); const e = emails();
    await semRodarHa('publicar-tudo', 15); await semRodarHa('gerar-tudo', 70); eq(await saude(), [200, { ok: true }]); eq(await vigia(), [200, { ok: true }]); eq((await vigia({}))[0], 401); eq((await vigia({ authorization: 'Bearer errado' }))[0], 401); eq((await vigia({ 'x-cron-secret': 'testsecret' }))[0], 200); eq(emails(), e);
  });
  for (const [motor, m] of [['publicar-tudo', 21], ['gerar-tudo', 101]]) await caso(`vigia: ${motor} parado há ${m} min é percebido e some quando volta`, async () => {
    await cron('publicar-tudo'); await cron('gerar-tudo'); await semRodarHa(motor, m); eq(await saude(), [503, { ok: false, problema: 'publicacoes_paradas' }]); const [st, j] = await vigia(); eq([st, j.problema, j.avisado], [200, 'publicacoes_paradas', true]);
    await cron(motor); eq(await saude(), [200, { ok: true }]);
  });
  await caso('vigia: 1 e-mail só por parada, e o banco fora do ar também avisa', async () => {
    const assuntos = () => linhas().filter((l) => l.kind === 'email').map((l) => l.url), repetidos = () => linhas().filter((l) => l.kind === 'repetido').length;
    eq(assuntos().filter((a) => a === 'As publicações automáticas pararam').length, 1, 'as duas paradas acima, na mesma janela'); const e = assuntos().length, r = repetidos();
    await fail([{ path: '/rest/v1/', times: 99, ...ERRO }]); eq(await saude(), [503, { ok: false, problema: 'banco_fora' }]); await vigia(); await vigia(); eq([assuntos().slice(e), repetidos() - r], [['O banco de dados do Social Base não responde'], 1]);
  });
  // ---- limite de atraso de 2 horas
  await caso('Datas especiais: 3 h atrasado vira erro sem ir ao Instagram, 1 e-mail e a arte fica', async () => {
    const u = await unico({ scheduled_at: min(180) }); const e = emails(), m = meta(); await cron('publicar-tudo'); await cron('publicar-tudo');
    const d = await ver('story_unico_posts', u.id); eq([d.status, d.tentativas, !!d.media_url], ['error', 0, true]); if (!/2 horas/.test(d.error_message)) throw new Error(d.error_message); eq([emails() - e, meta() - m], [1, 0], 'e-mails, Instagram'); if (!(await temArquivo('story-media', u.media_path))) throw new Error('apagou a arte');
  });
  await caso('Datas especiais: 1h50 atrasado ainda sai', async () => {
    const u = await unico({ scheduled_at: min(110) }); await set('accounts', { id: u.account_id, patch: { page_access_token: 'token-publica' } }); const n = publicados(); await cron('publicar-tudo'); eq((await ver('story_unico_posts', u.id)).status, 'success'); eq(publicados() - n, 1);
  });
  // ---- chaves das contas cifradas no banco
  await caso('chave cifrada: publica no Instagram e no Facebook (foto e vídeo) e continua cifrada', async () => {
    const chave = cifrar('token-publica'), a = await unico({ media_type: 'VIDEO' }), b = await unico(); await set('accounts', { id: a.account_id, patch: { page_access_token: chave, cross_post_facebook_stories: true } }); const antes = linhas().length; await cron('publicar-tudo');
    for (const u of [a, b]) { const d = await ver('story_unico_posts', u.id); eq([d.status, d.error_message], ['success', null]); eq((await dump('fb_stories_log')).filter((l) => l.ref_id === u.id).map((l) => [l.status, l.erro]), [['success', null]], 'Facebook'); }
    const fez = linhas().slice(antes), quantos = (k) => fez.filter((l) => l.kind === k).length; eq([quantos('publicou'), quantos('fb-video-comeco'), quantos('fb-video-envio'), quantos('fb-video-fim'), quantos('fb-video-recusado')], [2, 1, 1, 1, 0]); if (JSON.stringify(fez).includes('enc:v1:')) throw new Error('mandou a chave cifrada para fora');
    eq((await ver('accounts', a.account_id)).page_access_token, chave, 'no banco');
  });
  await caso('chave cifrada que não abre: vira erro claro no Story, sem chamar o Instagram', async () => {
    const u = await unico(); await set('accounts', { id: u.account_id, patch: { page_access_token: cifrar('token-publica', 'outro segredo qualquer, bem comprido') } }); const m = meta(); for (let i = 0; i < 3; i++) await cron('publicar-tudo');
    const d = await ver('story_unico_posts', u.id); eq([d.status, meta() - m], ['error', 0]); if (!/não abriu\. Reconecte a conta/.test(d.error_message)) throw new Error(d.error_message);
  });
  await caso('Feed: 3 h atrasado vira erro sem ir ao Instagram, 1 e-mail e o arquivo fica', async () => {
    const p = await feed({ scheduled_at: min(180) }, [[0, 'pending'], [1, 'pending']]); const e = emails(), m = meta(); await cron('publicar-tudo'); await cron('publicar-tudo');
    const d = await ver('feed_posts', p.id); eq([d.status, d.published_at], ['error', null]); for (const c of await destinos(p)) { eq([c.status, c.tentativas], ['error', 0]); if (!/2 horas/.test(c.error_message)) throw new Error(c.error_message); }
    eq([emails() - e, meta() - m], [1, 0], 'e-mails, Instagram'); eq(!!(await ver('feed_post_media', p.midia.id)).media_url, true); if (!(await temArquivo('feed-media', p.midia.media_path))) throw new Error('apagou o arquivo');
  });
  await caso('Feed: atrasado, mas todas as contas já tinham saído: fecha como publicado, sem e-mail', async () => {
    const p = await feed({ scheduled_at: min(180) }, [[0, 'success', { ig_media_id: '1', published_at: min(170) }]]); const e = emails(); await cron('publicar-tudo'); eq((await ver('feed_posts', p.id)).status, 'success'); eq(emails(), e);
  });
  await caso('Feed: atrasado depois de falhar guarda o motivo de verdade da falha', async () => {
    const p = await feed({ scheduled_at: min(180) }, [[0, 'pending', { tentativas: 2, error_message: '(#190) Error validating access token' }]]); await cron('publicar-tudo'); eq((await destinos(p)).map((c) => [c.status, c.error_message]), [['error', '(#190) Error validating access token']]);
  });
  // ---- Feed: publicar, tentar de novo, travar
  await caso('Feed: publica uma vez só, apaga o arquivo e fecha; a conta que falha não derruba a outra', async () => {
    const contas = await dump('accounts'); await set('accounts', { id: contas[0].id, patch: { page_access_token: 'token-publica', cross_post_facebook: false } });
    const p = await feed({}, [[0, 'pending'], [1, 'pending']]); const n = publicados(), e = emails(); for (let i = 0; i < 4; i++) await cron('publicar-tudo');
    const d = Object.fromEntries((await destinos(p)).map((c) => [c.account_id, c])); eq([d[contas[0].id].status, d[contas[1].id].status, d[contas[1].id].tentativas], ['success', 'error', 3]); eq([publicados() - n, emails() - e], [1, 1], 'publicações, e-mails'); eq((await ver('feed_posts', p.id)).status, 'error');
    // a conexão da outra conta voltou: "tentar de novo" publica só nela e aí o arquivo sai
    await set('accounts', { id: contas[1].id, patch: { page_access_token: 'token-publica', cross_post_facebook: false } }); eq(await post(`${SUPA}/rest/v1/rpc/tentar_de_novo_no_feed`, { p_post_id: p.id, p_destinos: [d[contas[1].id].id] }), 'ok');
    await cron('publicar-tudo'); await cron('publicar-tudo'); eq(publicados() - n, 2, 'publicações'); eq([(await ver('feed_posts', p.id)).status, (await ver('feed_post_media', p.midia.id)).media_url], ['success', null]); eq(emails() - e, 1);
  });
  await caso('Feed: arquivo que outro post ainda usa não é apagado depois de publicar', async () => {
    const contas = await dump('accounts'); await set('accounts', { id: contas[0].id, patch: { page_access_token: 'token-publica', cross_post_facebook: false } }); const p = await feed(); await cron('publicar-tudo'); eq((await ver('feed_posts', p.id)).status, 'success'); if (!(await temArquivo('feed-media', p.midia.media_path))) throw new Error('apagou o arquivo do outro post');
  });
  await caso('Feed: preso há 20 min vira erro, avisa 1x e não republica; a conta que saiu conta como publicada', async () => {
    const p = await feed({ status: 'publishing', reivindicado_em: min(20), scheduled_at: min(21) }, [[0, 'success', { ig_media_id: '1', published_at: min(20) }], [1, 'pending']]); const e = emails(), m = meta(); await cron('publicar-tudo'); await cron('publicar-tudo');
    eq((await ver('feed_posts', p.id)).status, 'error'); const st = (await destinos(p)).map((c) => c.status).sort(); eq(st, ['error', 'success']); if (!(await destinos(p)).some((c) => /travou/.test(c.error_message))) throw new Error('sem motivo'); eq([emails() - e, meta() - m], [1, 0]);
  });
  await caso('Feed: publicando agora (atrasado 90 min, começou há 3) não é mexido; sem registro só depois de 1 h', async () => {
    const a = await feed({ status: 'publishing', reivindicado_em: min(3), scheduled_at: min(90) }), b = await feed({ status: 'publishing', scheduled_at: min(30) }), c = await feed({ status: 'publishing', scheduled_at: min(90) }); await cron('publicar-tudo');
    eq([(await ver('feed_posts', a.id)).status, (await ver('feed_posts', b.id)).status, (await ver('feed_posts', c.id)).status], ['publishing', 'publishing', 'error']);
  });
  await caso('Feed: editado para mais tarde entre a leitura da fila e a publicação não sai antes da hora', async () => {
    const contas = await dump('accounts'); await set('accounts', { id: contas[0].id, patch: { page_access_token: 'token-publica' } }); const p = await feed(); const n = publicados();
    await fail([{ path: '/rest/v1/feed_posts', method: 'PATCH', times: 1, antes: { tabela: 'feed_posts', id: p.id, patch: { scheduled_at: new Date(Date.now() + 36e5).toISOString() } } }]); await cron('publicar-tudo'); eq([(await ver('feed_posts', p.id)).status, publicados() - n], ['pending', 0]);
  });
  // ---- Drive
  await caso('Drive: horário configurado que já passou sai logo em seguida, e só um post por dia', async () => {
    const conta = (await dump('drive_config'))[0].account_id; await fetch(`${SUPA}/rest/v1/drive_config?account_id=eq.${conta}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pasta_drive_id: 'pasta-mae', horario_publicacao: '00:00:00' }) });
    // um post do Drive de ontem, reagendado para hoje, não é o post de hoje
    const velho = await feed({ source: 'drive', scheduled_at: new Date(Date.now() + 60000).toISOString(), created_at: min(60 * 30) }); const t = Date.now(); const r = await cron('ler-drive'); eq(r.status, 200);
    const doDrive = (await dump('feed_posts')).filter((x) => x.source === 'drive' && x.id !== velho.id); eq(doDrive.length, 1, 'posts criados'); eq([doDrive[0].status, doDrive[0].caption, doDrive[0].media_type], ['pending', 'Legenda do Drive', 'IMAGE']); if (Date.parse(doDrive[0].scheduled_at) < t - 5000) throw new Error('nasceu atrasado: ' + doDrive[0].scheduled_at);
    for (const x of await dump('drive_lock')) await fetch(`${SUPA}/rest/v1/drive_lock?account_id=eq.${x.account_id}`, { method: 'DELETE' }); await cron('ler-drive'); eq((await dump('feed_posts')).filter((x) => x.source === 'drive').length, 2, 'segunda leitura no mesmo dia');
  });
  await caso('Drive: horário de mais tarde é respeitado', async () => {
    const conta = (await dump('drive_config'))[0].account_id; await fetch(`${SUPA}/rest/v1/drive_config?account_id=eq.${conta}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pasta_drive_id: 'pasta-mae', horario_publicacao: '23:59:30' }) });
    await cron('ler-drive'); const p = (await dump('feed_posts')).find((x) => x.source === 'drive'); eq(Date.parse(p.scheduled_at), Date.parse(`${hojeSP()}T23:59:30-03:00`));
  });
  const lerDrive = async (pasta) => {
    const conta = (await dump('drive_config'))[0].account_id; await fetch(`${SUPA}/rest/v1/drive_config?account_id=eq.${conta}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pasta_drive_id: pasta, horario_publicacao: '23:59:30' }) });
    const e = emails(); await cron('ler-drive'); return { post: (await dump('feed_posts')).find((x) => x.source === 'drive'), emails: emails() - e, detalhe: (await dump('drive_execucoes')).pop().detalhe };
  };
  await caso('Drive: a legenda em PDF é lida, com acentos (o Node 24 embaralhava os PDFs pequenos)', async () => {
    for (let i = 0; i < 5; i++) { await reset(); const r = await lerDrive('pasta-pdf'); eq([r.post.caption, r.emails], ['Promoção de verão: 20% de desconto até sábado!\nPeça já a sua encomenda, é só chamar no direct.\n#confeitaria #açaí', 0]); }
  });
  await caso('Drive: legenda que não abre não segura o post, e avisa por e-mail', async () => {
    const r = await lerDrive('pasta-ruim'); eq([r.post.status, r.post.caption, r.emails], ['pending', '', 1]); if (!/legenda\.pdf.*sem texto/.test(r.detalhe)) throw new Error(r.detalhe);
  });
  await caso('Datas especiais: 3 falhas => erro, 1 e-mail e a arte continua guardada', async () => {
    const u = await unico(); const e = emails(); for (let i = 0; i < 4; i++) await cron('publicar-tudo');
    const d = await ver('story_unico_posts', u.id); eq([d.status, d.tentativas, !!d.media_url], ['error', 3, true]); eq(emails() - e, 1);
    if (!(await storage()).some((o) => o.key === `story-media/${u.media_path}`)) throw new Error('arquivo apagado');
  });
  await caso('Datas especiais: dia fechado sem mais nada no grupo ainda limpa o arquivo (como antes)', async () => {
    const u = await unico(); await set('dias_fechados', { row: { account_id: u.account_id, dia: u.dia } }); await cron('publicar-tudo');
    if ((await storage()).some((o) => o.key === `story-media/${u.media_path}`)) throw new Error('não limpou');
  });
  await caso('Datas especiais: dia fechado com outro dia pendente mantém o arquivo', async () => {
    const u = await unico(); await unico({ grupo_id: u.grupo_id, dia: dias(1), scheduled_at: min(-1440) }); await set('dias_fechados', { row: { account_id: u.account_id, dia: u.dia } }); await cron('publicar-tudo');
    if (!(await storage()).some((o) => o.key === `story-media/${u.media_path}`)) throw new Error('apagou');
  });
  for (const [nome, p, gera] of [['sem período', {}, true], ['último dia é hoje', { valida_ate: dias(0) }, true], ['acabou ontem', { valida_ate: dias(-1) }, false], ['começa amanhã', { valida_de: dias(1) }, false], ['começa hoje', { valida_de: dias(0) }, true]]) {
    await caso(`Story Engine, categoria ${nome}: ${gera ? 'gera' : 'não gera'}`, async () => {
      const it = (await dump('story_ciclo_item'))[0]; const c = (await dump('story_ciclo_categoria')).find((k) => k.id === it.category_id);
      await set('story_ciclo_categoria', { id: c.id, patch: { ativa: true, dias_semana: [1, 2, 3, 4, 5, 6, 7], ...p } });
      const h = await set('story_ciclo_horario', { row: { category_id: c.id, horario: '23:59:00' } });
      const r = await cron('gerar-tudo'); eq(r.status, 200); eq((await dump('story_ciclo_posts')).some((x) => x.horario_id === h.id), gera);
    });
  }
  await caso('Semana fixa: preso não é publicado de novo; depois fecha com 1 aviso', async () => {
    const slot = (await dump('schedule_slots'))[0];
    const sp = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const dow = new Date(hojeSP() + 'T12:00:00Z').getUTCDay() || 7;
    await set('schedule_slots', { id: slot.id, patch: { is_active: true, day_of_week: dow, time_of_day: sp.format(new Date(Date.now() - 12 * 60000)) + ':00' } });
    for (const l of (await dump('publish_log')).filter((x) => x.slot_id === slot.id)) await set('publish_log', { id: l.id, patch: { scheduled_for: '2026-01-01' } });
    const l = await set('publish_log', { row: { slot_id: slot.id, account_id: slot.account_id, scheduled_for: hojeSP(), status: 'publishing', tentativas: 1, updated_at: min(11) } });
    await cron('publicar-tudo'); let d = await ver('publish_log', l.id); eq([d.status, d.tentativas], ['publishing', 1], 'aos 11 min');
    await set('schedule_slots', { id: slot.id, patch: { time_of_day: sp.format(new Date(Date.now() - 26 * 60000)) + ':00' } }); await set('publish_log', { id: l.id, patch: { updated_at: min(25) } }); const e = emails(); await cron('publicar-tudo');
    d = await ver('publish_log', l.id); eq([d.status, d.tentativas], ['error', 1], 'aos 25 min'); eq(emails() - e, 1);
  });
  await caso('motor que vai e volta: não manda e-mail toda hora', async () => {
    const e = emails();
    for (let v = 0; v < 2; v++) { await fail([{ path: '/rest/v1/schedule_slots', times: 99, ...ERRO }]); for (let i = 0; i < 3; i++) await cron('publicar-tudo'); await fail([]); await cron('publicar-tudo'); }
    eq(emails() - e, 1);
  });
  await caso('erro ao iniciar a publicação aparece (500) e o Story continua na fila', async () => {
    const u = await unico(); await fail([{ path: '/rest/v1/story_unico_posts', method: 'PATCH', times: 99, ...ERRO }]);
    const r = await cron('publicar-tudo'); eq(r.status, 500); if (!/iniciar/.test(r.json.storiesUnico.erro)) throw new Error(JSON.stringify(r.json.storiesUnico)); eq((await ver('story_unico_posts', u.id)).status, 'pending');
  });
  console.log(`\nPASS ${ok}  FAIL ${nok}`); process.exit(nok ? 1 : 0);
})();
