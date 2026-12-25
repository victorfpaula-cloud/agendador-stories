#!/usr/bin/env node
'use strict';
// Confere o servidor MCP e a API de agentes. Uso: ./start.sh ../.. 3300 muse && node muse.js http://localhost:3300
const crypto = require('crypto');
const APP = process.argv[2] || 'http://localhost:3300', SUPA = process.env.SUPA_URL || 'http://localhost:54321';
const post = (u, b) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b ?? {}) }).then((r) => r.json());
const dump = (t) => fetch(`${SUPA}/__admin/dump/${t}`).then((r) => r.json());
const storage = () => fetch(`${SUPA}/__admin/storage`).then((r) => r.json());
const TOTAL = 'sb_' + 'a'.repeat(48), LER = 'sb_' + 'b'.repeat(48);
const mcp = (method, params, chave = TOTAL) => fetch(`${APP}/api/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${chave}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then((r) => r.json());
const usar = async (name, args, chave) => { const r = await mcp('tools/call', { name, arguments: args }, chave); if (!r.result) return { ok: false, dados: r.error.message }; const t = r.result.content[0].text; let d = t; try { d = JSON.parse(t); } catch {} return { ok: !r.result.isError, dados: d, texto: t }; };
const bom = async (n, a) => { const r = await usar(n, a); if (!r.ok) throw new Error(`${n}: ${r.texto}`); return r.dados; };
const ruim = async (n, a, re, chave) => { const r = await usar(n, a, chave); if (r.ok || !re.test(JSON.stringify(r.dados))) throw new Error(`${n} devia recusar (${re}): ${JSON.stringify(r).slice(0, 300)}`); };
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m); };
const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const LINK = { link: 'https://203.0.113.5/foto.png' };
let ok = 0, nok = 0;
const caso = async (nome, fn) => {
  await post(`${SUPA}/__admin/reset`);
  for (const [c, e] of [[TOTAL, 'total'], [LER, 'leitura']]) await post(`${SUPA}/__admin/set/agent_api_keys`, { row: { nome: e, escopo: e, prefixo: 'sb_aaaa', key_hash: crypto.createHash('sha256').update(c).digest('hex') } });
  try { await fn(); ok++; console.log('PASS', nome); } catch (e) { nok++; console.log('FAIL', nome, '\n     ', e.message); }
};

(async () => {
  let contas;
  await caso('listagem: nomes únicos, leitura marcada, chave de leitura não vê escrita', async () => {
    const t = (await mcp('tools/list')).result.tools, l = (await mcp('tools/list', {}, LER)).result.tools;
    eq(new Set(t.map((x) => x.name)).size, t.length); sim(t.length > 45, `só ${t.length}`); sim(l.length < 25 && l.every((x) => x.annotations.readOnlyHint), 'leitura');
    sim(!t.some((x) => /excluir_conta|apagar_conta|chave|token/.test(x.name)), 'ferramenta proibida'); console.log(`     ${t.length} ferramentas (${l.length} para leitura)`);
  });
  await caso('todas as consultas respondem, para todas as contas, sem vazar token', async () => {
    contas = (await dump('accounts')); const cats = await dump('story_ciclo_categoria');
    const toks = contas.map((c) => c.page_access_token).filter(Boolean);
    const conf = async (n, a) => { const r = await usar(n, a); if (!r.ok) throw new Error(`${n} ${JSON.stringify(a)}: ${r.texto}`); sim(!toks.some((k) => r.texto.includes(k)) && !/page_access_token|key_hash/.test(r.texto), `${n} vazou token`); return r.dados; };
    for (const n of ['panorama', 'listar_contas', 'ver_agenda', 'ver_dia', 'ver_erros', 'ver_resultados', 'ver_posts_feed', 'ver_semana_fixa', 'ver_dias_fechados', 'ver_acoes_do_agente']) await conf(n, {});
    for (const c of contas) for (const n of ['ver_conta', 'ver_agenda', 'ver_posts_feed', 'ver_semana_fixa', 'ver_story_engine', 'ver_stories_datas_especiais', 'ver_clima', 'ver_feed_recente', 'ver_desempenho']) await conf(n, { conta_id: c.id });
    for (const c of cats) await conf('ver_artes_story_engine', { categoria_id: c.id });
    const p = await conf('panorama', {}); eq(p.contas.length, contas.length); const d = await conf('ver_dia', {}); eq(p.hoje.resumo, d.resumo);
    eq((await conf('ver_agenda', {})).dias.length, 7);
  });
  await caso('desempenho: médias e fuso de Brasília', async () => {
    const d = await bom('ver_desempenho', { conta_id: contas[0].id }); eq([d.conta.seguidores, d.por_tipo[0].tipo, d.por_tipo[0].media_de_interacoes], [1234, 'REELS', 100]);
    eq([d.posts[0].quando, d.posts[0].dia_da_semana, d.posts[0].periodo], ['2026-12-18 22:30', 'sexta', 'noite']);
  });
  await caso('conta por nome e @; ambíguo ou desconhecido é recusado', async () => {
    const c = contas[0]; eq((await bom('ver_conta', { conta_id: c.name.trim().toUpperCase() })).conta.conta_id, c.id); eq((await bom('ver_conta', { conta_id: '@' + c.ig_username })).conta.conta_id, c.id);
    await ruim('ver_conta', { conta_id: 'conta que nao existe' }, /Não achei/); const antes = (await dump('dias_fechados')).length; await ruim('fechar_dia', { conta_id: 'a', dia: dia(3) }, /Não achei|mais de uma/); eq((await dump('dias_fechados')).length, antes);
  });
  await caso('Feed: criar com link e hora de Brasília, editar só a legenda, apagar', async () => {
    const c = contas.find((x) => x.is_active); const r = await bom('criar_post_feed', { conta_ids: [c.name], legenda: 'teste', data_hora: `${dia(5)}T18:00`, midias: [LINK, LINK] });
    const id = r.post.id; let p = (await dump('feed_posts')).find((x) => x.id === id); eq(new Date(p.scheduled_at).toISOString(), `${dia(5)}T21:00:00.000Z`);
    await bom('editar_post_feed', { post_id: id, legenda: 'nova' }); const q = (await dump('feed_posts')).find((x) => x.id === id); eq([q.caption, new Date(q.scheduled_at).toISOString()], ['nova', `${dia(5)}T21:00:00.000Z`]);
    const v = (await bom('ver_posts_feed', { conta_id: c.id, status: 'agendado' })).posts.find((x) => x.post_id === id); eq([v.quando, v.midias.length, v.contas.length], [`${dia(5)} 18:00`, 2, 1]);
    await bom('apagar_post_feed', { post_id: id }); sim(!(await dump('feed_posts')).some((x) => x.id === id), 'não apagou');
  });
  await caso('Feed: trocar fotos e ordem com id + link, sem mexer no resto', async () => {
    const c = contas.find((x) => x.is_active); const id = (await bom('criar_post_feed', { conta_ids: [c.id], legenda: 'fotos', data_hora: `${dia(5)}T18:00`, midias: [LINK, LINK, LINK] })).post.id;
    const ver = async () => (await bom('ver_posts_feed', { conta_id: c.id })).posts.find((x) => x.post_id === id); const [a, b, d] = (await ver()).midias; sim(a.id && b.id && d.id, 'sem id das mídias'); const n = (await storage()).length;
    await bom('editar_post_feed', { post_id: id, midias: [{ id: d.id }, LINK, { id: a.id }] }); const v = await ver(); eq(v.midias.map((m) => [m.id === d.id, m.id === a.id]), [[true, false], [false, false], [false, true]]); eq([v.legenda, v.quando, v.contas.length], ['fotos', `${dia(5)} 18:00`, 1]); eq((await storage()).length, n, 'a que saiu foi apagada');
    sim((await storage()).some((o) => o.key.startsWith('feed-media/') && v.midias[1].url.endsWith(o.key.split('/').pop())), 'mídia nova no lugar errado'); await ruim('editar_post_feed', { post_id: id, midias: [{ id: a.id }, { id: 'b2000000-0000-4000-8000-000000000001' }] }, /não é desta publicação/); eq((await ver()).midias.length, 3);
    await bom('editar_post_feed', { post_id: id, publicar_agora: true }); sim(Math.abs(Date.parse((await dump('feed_posts')).find((x) => x.id === id).scheduled_at) - Date.now()) < 60000, 'agora'); await bom('apagar_post_feed', { post_id: id });
  });
  await caso('conexão caída e publicações paradas aparecem no panorama, ver_erros e ver_conta', async () => {
    const a = (await dump('accounts')).find((x) => x.is_active); await post(`${SUPA}/__admin/set/accounts`, { id: a.id, patch: { conexao_erro: 'Error validating access token', conexao_verificada_em: new Date().toISOString() } });
    const p = await bom('panorama', {}); eq([p.conexoes_caidas.map((c) => c.conta_id), p.publicacoes_paradas_desde], [[a.id], null]); sim(/reconectar_conta/.test(p.conexoes_caidas[0].o_que_fazer), p.conexoes_caidas[0].o_que_fazer); eq((await bom('ver_erros', {})).conexoes_caidas.length, 1);
    const c = (await bom('ver_conta', { conta_id: a.id })).conta.conexao; eq([c.caiu, /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(c.conferida_em)], [true, true]); await post(`${SUPA}/__admin/set/motor_saude`, { row: { motor: 'rodada: publicar-tudo', atualizado_em: new Date(Date.now() - 40 * 60000).toISOString() } }); sim((await bom('panorama', {})).publicacoes_paradas_desde, 'parado');
  });
  await caso('erros: ver_erros traz os ids e tentar_de_novo resolve (Feed e Datas especiais)', async () => {
    const e = (await bom('ver_erros', {})).erros; const f = e.find((x) => x.post_id), u = e.find((x) => x.grupo_id); sim(f && u, 'sem ids: ' + JSON.stringify(e).slice(0, 300)); eq([f.pode_tentar_de_novo, u.pode_tentar_de_novo], [true, true]); sim(/editar_post_feed/.test(f.erro_detalhado.o_que_fazer), f.erro_detalhado.o_que_fazer);
    await ruim('editar_post_feed', { post_id: f.post_id, legenda: 'x' }, /data_hora/); const p = (await bom('ver_posts_feed', { status: 'erro' })).posts.find((x) => x.post_id === f.post_id); eq([p.pode_editar, p.pode_tentar_de_novo], [true, true]);
    await bom('tentar_de_novo', { post_id: f.post_id }); eq((await dump('feed_posts')).find((x) => x.id === f.post_id).status, 'pending'); await ruim('tentar_de_novo', { post_id: f.post_id }, /já está na fila/);
    const g = (await bom('ver_stories_datas_especiais', { conta_id: u.conta_id })).agendamentos.find((x) => x.grupo_id === u.grupo_id); eq(g.dias.find((x) => x.dia === u.dia).pode_tentar_de_novo, true); await bom('tentar_de_novo', { grupo_id: u.grupo_id, dia: u.dia }); eq((await dump('story_unico_posts')).find((x) => x.grupo_id === u.grupo_id).status, 'pending');
    await ruim('tentar_de_novo', {}, /post_id/); await ruim('tentar_de_novo', { grupo_id: u.grupo_id }, /post_id/); await ruim('tentar_de_novo', { post_id: f.post_id }, /leitura/, LER); eq((await bom('ver_erros', {})).erros.filter((x) => x.post_id === f.post_id || x.grupo_id === u.grupo_id).length, 0);
    const id = f.post_id; await post(`${SUPA}/__admin/set/feed_posts`, { id, patch: { status: 'error' } }); const fa = (await dump('feed_post_accounts')).find((x) => x.feed_post_id === id); await post(`${SUPA}/__admin/set/feed_post_accounts`, { id: fa.id, patch: { status: 'error', error_message: 'A execução travou no meio.' } });
    await ruim('tentar_de_novo', { post_id: id, conta_ids: [contas[0].name] }, /pode ter saído/); await bom('tentar_de_novo', { post_id: id, conta_ids: [contas[0].name], confirmar: true });
  });
  await caso('Datas especiais: criar com link, duplicado recusado sem deixar arquivo, editar, apagar', async () => {
    const c = contas.find((x) => x.is_active), a = { conta_id: c.id, data: dia(6), hora: '10:00', midia: LINK };
    await bom('agendar_story_data_especial', a); const n = (await storage()).length; await ruim('agendar_story_data_especial', a, /409/); eq((await storage()).length, n, 'arquivos');
    const g = (await bom('ver_agenda', { de: dia(6), ate: dia(6), conta_id: c.id })).dias[0].itens.find((i) => i.grupo_id && i.hora === '10:00'); sim(g, 'sem grupo_id na agenda');
    await bom('editar_story_data_especial', { grupo_id: g.grupo_id, hora: '11:00' }); await bom('apagar_story_data_especial', { grupo_id: g.grupo_id }); sim(!(await dump('story_unico_posts')).some((x) => x.grupo_id === g.grupo_id), 'não apagou');
    await ruim('agendar_story_data_especial', { conta_id: c.id, data: dia(6), hora: '10:00' }, /midia ou arte_id/);
  });
  await caso('links perigosos ou que não são mídia são recusados', async () => {
    const a = { conta_id: contas[0].id, data: dia(6), hora: '09:00' };
    for (const l of ['http://203.0.113.5/a.png', 'https://localhost/a.png', 'https://169.254.169.254/x', 'https://10.0.0.1/x', 'https://203.0.113.5/a.txt', 'nada']) await ruim('agendar_story_data_especial', { ...a, midia: { link: l } }, /https|link|Link|imagem/);
  });
  await caso('Story Engine, Semana fixa, clima, Drive e dias fechados', async () => {
    const c = contas.find((x) => x.is_active).id; const k = (await bom('criar_categoria_story_engine', { conta_id: c, nome: 'Muse', dias_semana: [1, 2, 3, 4, 5, 6, 7], valida_ate: dia(9) })).categoria;
    await bom('adicionar_horario_story_engine', { categoria_id: k.id, horario: '12:34' }); await bom('adicionar_artes_story_engine', { categoria_id: k.id, midias: [LINK] });
    const v = (await bom('ver_conta', { conta_id: c })).story_engine.find((x) => x.id === k.id); eq([v.horarios, v.artes_total, v.valida_ate], [['12:34'], 1, dia(9)]);
    await bom('editar_horario_story_engine', { horario_id: v.horarios_detalhe[0].horario_id, ativo: false }); await bom('limpar_artes_duplicadas', { categoria_id: k.id }); await bom('apagar_categoria_story_engine', { categoria_id: k.id });
    const s = (await bom('criar_story_semana_fixa', { conta_id: c, dia_da_semana: 2, horario: '07:07', midia: LINK })).slot; await bom('editar_story_semana_fixa', { slot_id: s.id, horario: '07:08' }); await bom('apagar_story_semana_fixa', { slot_id: s.id });
    await bom('fechar_dia', { conta_id: c, dia: dia(4) }); sim((await bom('ver_dias_fechados', { conta_id: c })).dias_fechados.some((d) => d.dia === dia(4)), 'dia'); await bom('reabrir_dia', { conta_id: c, dia: dia(4) });
    await bom('adicionar_artes_story_weather', { conta_id: c, tipo: 'chuva', midias: [LINK] }); const w = (await bom('ver_clima', { conta_id: c })).artes; await bom('apagar_arte_story_weather', { item_id: w[w.length - 1].item_id });
    await bom('configurar_drive', { conta_id: c, pasta_drive_id: 'pasta', horario_publicacao: '18:00' }); eq((await bom('ver_conta', { conta_id: c })).drive, { pasta_drive_id: 'pasta', horario_publicacao: '18:00' });
    await bom('pausar_ou_retomar_conta', { conta_id: c, ativa: false }); eq((await dump('accounts')).find((x) => x.id === c).is_active, false);
  });
  await caso('lote: ordem, falha isolada, parar no erro, limites', async () => {
    const c = contas[0].id; const r = await bom('executar_em_lote', { acoes: [{ ferramenta: 'fechar_dia', argumentos: { conta_id: c, dia: dia(8) } }, { ferramenta: 'nao_existe' }, { ferramenta: 'ver_dias_fechados', argumentos: { conta_id: c } }, { ferramenta: 'listar_contas' }, { ferramenta: 'reabrir_dia', argumentos: { conta_id: c, dia: dia(8) } }] });
    eq([r.deram_certo, r.resultados.map((x) => x.ferramenta)], [4, ['fechar_dia', 'nao_existe', 'ver_dias_fechados', 'listar_contas', 'reabrir_dia']]); sim(r.resultados[2].resultado.dias_fechados.some((d) => d.dia === dia(8)), 'ordem');
    const p = await bom('executar_em_lote', { parar_no_erro: true, acoes: [{ ferramenta: 'listar_contas' }, { ferramenta: 'nao_existe' }, { ferramenta: 'fechar_dia', argumentos: { conta_id: c, dia: dia(8) } }] }); eq(p.deram_certo, 1); sim(!(await dump('dias_fechados')).some((d) => d.dia === dia(8)), 'executou depois do erro');
    await ruim('executar_em_lote', { acoes: [{ ferramenta: 'executar_em_lote', argumentos: {} }] }, /outro lote/); await ruim('executar_em_lote', { acoes: Array(31).fill({ ferramenta: 'listar_contas' }) }, /No máximo/);
    await ruim('executar_em_lote', { acoes: [{ ferramenta: 'fechar_dia', argumentos: { conta_id: c, dia: dia(8) } }] }, /leitura/, LER);
  });
  await caso('proibido continua proibido: excluir conta, chaves, conectar; leitura não escreve; sem chave não entra', async () => {
    const h = { authorization: `Bearer ${TOTAL}` }, st = async (m, u, hh = h) => (await fetch(APP + u, { method: m, headers: hh, redirect: 'manual' })).status; const n = contas.length;
    eq([await st('DELETE', `/api/accounts/${contas[0].id}`), await st('POST', '/api/agentes/chaves'), await st('POST', '/api/accounts/connect'), await st('GET', '/api/auth/facebook')], [403, 403, 403, 403]); eq((await dump('accounts')).length, n);
    await ruim('fechar_dia', { conta_id: contas[0].id, dia: dia(3) }, /leitura/, LER); eq([await st('POST', '/api/mcp', {}), await st('POST', '/api/agente/ferramentas/panorama', {})], [401, 401]);
    // Ids com caminho embutido não podem virar outra rota.
    for (const x of ['../accounts/' + contas[0].id, contas[0].id + '/../..']) await ruim('apagar_post_feed', { post_id: x }, /inválido/);
  });
  await caso('HTTP simples e OpenAPI', async () => {
    const r = await fetch(`${APP}/api/agente/ferramentas/ver_conta`, { method: 'POST', headers: { authorization: `Bearer ${LER}` }, body: JSON.stringify({ conta_id: contas[0].name }) }); eq([r.status, (await r.json()).conta.conta_id], [200, contas[0].id]);
    const x = await fetch(`${APP}/api/agente/ferramentas/xyz`, { method: 'POST', headers: { authorization: `Bearer ${LER}` } }); eq(x.status, 404); const o = await (await fetch(`${APP}/api/agente/openapi.json`)).json(); sim(o.paths['/ferramentas/panorama'] && o.paths['/dia'] && o['x-ferramentas-escrita'].length > 30, 'openapi');
  });
  await caso('banco instável: 503 (tente de novo), não 401', async () => {
    await post(`${SUPA}/__admin/fail`, [{ path: '/rest/v1/agent_api_keys', times: 99, status: 500, body: { message: 'x' } }]);
    eq((await fetch(`${APP}/api/mcp`, { method: 'POST', headers: { authorization: `Bearer ${TOTAL}` }, body: '{}' })).status, 503);
  });
  await caso('mudar o período tira da fila o Story de hoje que ficou de fora', async () => {
    const it = (await dump('story_ciclo_item'))[0], c = (await dump('story_ciclo_categoria')).find((k) => k.id === it.category_id), hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const p = await post(`${SUPA}/__admin/set/story_ciclo_posts`, { row: { account_id: c.account_id, category_id: c.id, item_id: it.id, dia: hoje, scheduled_at: new Date(Date.now() + 36e5).toISOString(), media_url: it.media_url, media_path: it.media_path, media_type: 'IMAGE', status: 'pending' } });
    await bom('editar_categoria_story_engine', { categoria_id: c.id, valida_ate: hoje }); sim((await dump('story_ciclo_posts')).some((x) => x.id === p.id), 'tirou cedo demais');
    await bom('editar_categoria_story_engine', { categoria_id: c.id, valida_ate: dia(-3) }); sim(!(await dump('story_ciclo_posts')).some((x) => x.id === p.id), 'continua na fila');
  });
  console.log(`\nPASS ${ok}  FAIL ${nok}`); process.exit(nok ? 1 : 0);
})();
