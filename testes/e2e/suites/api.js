'use strict';
// API-level suite. Backend routes are NOT supposed to change in the UI refactor, so every check here must stay green.
// Each group is independent enough to be re-run alone (--only <substring>).
const {
  assert, eq, includes, ACC, ACTIVE, INACTIVE, NOT_FOUND_UUID, sp, addDays, futureDay, safeTime,
  STORY_PNG, FEED_PNG, SQUARE_PNG, dataUrl, FAKE_MP4,
} = require('../lib/common');

const U = (n) => `a1000000-0000-4000-8000-${String(n).padStart(12, '0')}`; // account ids

module.exports = async function apiSuite(ctx, R, opts = {}) {
  const { check } = { check: (n, f) => R.check(n, f) };
  const only = opts.only ? String(opts.only).toLowerCase() : null;
  const group = (name) => !only || name.toLowerCase().includes(only);
  const storyMedia = async (seed, pasta = `ciclo/x`) => {
    const up = await ctx.upload('story-media', pasta, `t${seed}.png`, STORY_PNG(seed));
    return { url: up.url, path: up.path, mediaType: 'IMAGE', thumbnailDataUrl: dataUrl(STORY_PNG(seed)) };
  };
  const feedMedia = async (seed) => {
    const up = await ctx.upload('feed-media', 'manual', `f${seed}.png`, FEED_PNG(seed));
    return { url: up.url, path: up.path, mediaType: 'IMAGE', thumbnailDataUrl: dataUrl(FEED_PNG(seed)) };
  };
  const ok = (r, status = 200) => assert(r.status === status, `HTTP ${r.status} (expected ${status}): ${r.text.slice(0, 300)}`);
  const hasErro = (r, status) => { assert(r.status === status, `HTTP ${r.status} (expected ${status}): ${r.text.slice(0, 300)}`); assert(r.json && typeof r.json.erro === 'string' && r.json.erro.length > 0, `expected { erro } body, got ${r.text.slice(0, 200)}`); };

  R.start('API');
  await ctx.reset();

  // =====================================================================================================================
  if (group('middleware')) {
    await check('middleware: unauthenticated page -> redirect to /login', async () => {
      const r = await ctx.get('/contas', { who: 'none' }); assert([302, 303, 307, 308].includes(r.status), `status ${r.status}`); includes(r.location, '/login');
    });
    await check('middleware: unauthenticated /api -> 401 JSON { erro }', async () => hasErro(await ctx.get('/api/contas/resumo-do-dia', { who: 'none' }), 401));
    await check('middleware: unauthenticated mutating /api -> 401 and nothing written', async () => {
      const before = (await ctx.dump('story_ciclo_categoria')).length;
      hasErro(await ctx.post(`/api/accounts/${ACTIVE}/ciclo-categorias`, { nome: 'hack' }, { who: 'none' }), 401);
      eq((await ctx.dump('story_ciclo_categoria')).length, before, 'rows');
    });
    await check('middleware: logged-in user NOT in ADMIN_EMAILS -> /api 403', async () => hasErro(await ctx.get('/api/contas/resumo-do-dia', { who: 'other' }), 403));
    await check('middleware: logged-in wrong e-mail on a page -> redirect to /login', async () => {
      const r = await ctx.get('/contas', { who: 'other' }); assert([302, 303, 307, 308].includes(r.status), `status ${r.status}`); includes(r.location, '/login');
    });
    await check('middleware: garbage session cookie -> 401 on /api', async () => hasErro(await ctx.get('/api/contas/resumo-do-dia', { who: 'garbage' }), 401));
    await check('middleware: admin session -> /api 200', async () => ok(await ctx.get('/api/contas/resumo-do-dia')));
    await check('public: /login is reachable without session', async () => { const r = await ctx.get('/login', { who: 'none' }); ok(r); includes(r.text, 'Entrar'); });
    await check('public: / redirects (no session -> /login, session -> /contas)', async () => {
      // root has a loading.tsx, so Next streams: either a real 3xx or 200 + NEXT_REDIRECT payload / meta refresh — accept both.
      const dest = (r) => (r.location || (/NEXT_REDIRECT;(?:replace|push);([^;"\\]+)/.exec(r.text) || [])[1] || (/url=([^"'>]+)/.exec(r.text) || [])[1] || '');
      const a = await ctx.get('/', { who: 'none' }); includes(dest(a), '/login', `anon (status ${a.status})`);
      const b = await ctx.get('/', { who: 'admin' }); assert(/\/(hoje|contas)/.test(dest(b)), `expected /hoje or /contas: ${dest(b)} | admin (status ${b.status})`);
    });
    await check('opening: the content replaces the loading screen at once (React 19 would hold it for up to 300 ms, see src/app/layout.tsx)', async () => {
      const { text } = await ctx.get('/hoje'); const ours = text.indexOf('defineProperty(window,"$RT"'), react = text.indexOf('$RT=performance.now()');
      assert(ours > 0 && react > ours, `ours at ${ours}, React's clock at ${react}`);
    });
    await check('middleware: /api/cron/* is public to the middleware (route checks x-cron-secret itself)', async () => hasErro(await ctx.get('/api/cron/run', { who: 'none' }), 401));
    await check('removed/stand-by features (gerador, duplicar, story-drive-config) are unreachable: 410 or 404', async () => {
      for (const p of [`/api/accounts/${ACTIVE}/gerador/prompt`, `/api/accounts/${ACTIVE}/duplicar/origem`, `/api/accounts/${ACTIVE}/story-drive-config`]) {
        const r = await ctx.get(p); assert([410, 404].includes(r.status), `${p} -> ${r.status}`);
      }
    });
  }

  // =====================================================================================================================
  if (group('contas')) {
    await check('GET /api/contas/resumo-do-dia: shape + counts per account', async () => {
      const r = await ctx.get('/api/contas/resumo-do-dia'); ok(r);
      assert(Number.isInteger(r.json.diaHoje) && r.json.diaHoje >= 1 && r.json.diaHoje <= 7, 'diaHoje');
      for (const id of Object.values(ACC)) assert(r.json.resumo[id], `resumo missing for ${id}`);
      const a1 = r.json.resumo[ACTIVE];
      assert(a1.total >= a1.postados && a1.erros >= 0 && a1.fechado === false, 'resumo shape ' + JSON.stringify(a1));
      assert(r.json.storyEngineHoje && r.json.storyEngineHoje[ACTIVE], 'storyEngineHoje for account 1 (fixture has Story Engine posts today)');
      assert(r.json.storyEngineHoje[ACTIVE].agendados >= r.json.storyEngineHoje[ACTIVE].postados, 'engine counts');
    });
    await check('GET /api/contas/avatares: 200 { avatares } (Meta is blocked by the guard -> null avatars, no crash)', async () => {
      const r = await ctx.get('/api/contas/avatares'); ok(r); assert(r.json && typeof r.json.avatares === 'object', 'avatares object');
    });
    await check('PATCH /api/accounts/[id]: pause + resume (is_active)', async () => {
      let r = await ctx.patch(`/api/accounts/${U(3)}`, { is_active: false }); ok(r); eq(r.json.conta.is_active, false); assert(!('page_access_token' in r.json.conta), 'token must not be returned');
      eq((await ctx.dump('accounts')).find((a) => a.id === U(3)).is_active, false, 'db');
      r = await ctx.patch(`/api/accounts/${U(3)}`, { is_active: true }); ok(r); eq(r.json.conta.is_active, true);
    });
    await check('PATCH /api/accounts/[id]: cross-post flags (Feed + Stories) persist', async () => {
      let r = await ctx.patch(`/api/accounts/${U(2)}`, { cross_post_facebook: true, cross_post_facebook_stories: false }); ok(r);
      eq([r.json.conta.cross_post_facebook, r.json.conta.cross_post_facebook_stories], [true, false]);
      r = await ctx.patch(`/api/accounts/${U(2)}`, { cross_post_facebook_stories: true }); ok(r);
      const a = (await ctx.dump('accounts')).find((x) => x.id === U(2));
      eq([a.cross_post_facebook, a.cross_post_facebook_stories], [true, true], 'db flags');
      await ctx.patch(`/api/accounts/${U(2)}`, { cross_post_facebook: false });
    });
    await check('PATCH /api/accounts/[id]: validation (empty body 400, bad types 400, unknown id 404)', async () => {
      hasErro(await ctx.patch(`/api/accounts/${U(2)}`, {}), 400);
      hasErro(await ctx.patch(`/api/accounts/${U(2)}`, { is_active: 'yes' }), 400);
      hasErro(await ctx.patch(`/api/accounts/${NOT_FOUND_UUID}`, { is_active: true }), 404);
    });
    await check('POST /api/accounts/[id]/reconectar without INSTAGRAM_ACCESS_TOKEN -> 500 { erro } (no Meta call)', async () => {
      hasErro(await ctx.post(`/api/accounts/${U(2)}/reconectar`, {}), 500);
      hasErro(await ctx.post(`/api/accounts/${NOT_FOUND_UUID}/reconectar`, {}), 404);
    });
    await check('GET /api/accounts/connect without token -> redirect to /contas?erro=', async () => {
      const r = await ctx.get('/api/accounts/connect'); assert([302, 303, 307, 308].includes(r.status), `status ${r.status}`); includes(r.location, '/contas?erro=');
    });
    await check('conectar page: invalid / expired pid shows a message (no crash)', async () => {
      let r = await ctx.get('/contas/conectar'); ok(r); includes(r.text, 'Link inválido');
      r = await ctx.get(`/contas/conectar?pid=${NOT_FOUND_UUID}`); ok(r); includes(r.text, 'expirou');
    });
  }

  // =====================================================================================================================
  if (group('story engine')) {
    let cat, hor;
    await check('POST /api/accounts/[id]/ciclo-categorias: create (dias normalized/deduped/sorted, default all days)', async () => {
      let r = await ctx.post(`/api/accounts/${U(2)}/ciclo-categorias`, { nome: '  Teste API  ', diasSemana: [3, 1, 3, 9, 'x'] }); ok(r);
      cat = r.json.categoria; eq(cat.nome, 'Teste API'); eq(cat.dias_semana, [1, 3]); eq(cat.ativa, true); eq(cat.story_ciclo_horario, []);
      r = await ctx.post(`/api/accounts/${U(2)}/ciclo-categorias`, { nome: 'Sem dias' }); ok(r); eq(r.json.categoria.dias_semana, [1, 2, 3, 4, 5, 6, 7]);
      await ctx.del(`/api/ciclo-categorias/${r.json.categoria.id}`);
    });
    await check('POST ciclo-categorias: validation (blank name 400, unknown account 404)', async () => {
      hasErro(await ctx.post(`/api/accounts/${U(2)}/ciclo-categorias`, { nome: '   ' }), 400);
      hasErro(await ctx.post(`/api/accounts/${NOT_FOUND_UUID}/ciclo-categorias`, { nome: 'x' }), 404);
    });
    await check('GET /api/accounts/[id]/ciclo-categorias: lists categories with horarios + contagens', async () => {
      const r = await ctx.get(`/api/accounts/${ACTIVE}/ciclo-categorias`); ok(r);
      assert(r.json.categorias.length >= 3, 'fixture categories'); const c = r.json.categorias[0];
      assert(Array.isArray(c.story_ciclo_horario) && c.story_ciclo_horario.length >= 1, 'embedded horarios');
      assert(r.json.contagens[c.id].total === 5, `contagem total ${JSON.stringify(r.json.contagens[c.id])}`); eq(r.json.contagens[c.id].usadas, 2, 'usadas');
      const mine = await ctx.get(`/api/accounts/${U(2)}/ciclo-categorias`);
      assert(mine.json.categorias.some((x) => x.id === cat.id), 'new category listed under its account'); assert(!r.json.categorias.some((x) => x.id === cat.id), 'not under another account');
    });
    await check('PATCH /api/ciclo-categorias/[id]: name, dias, ativa (on/off)', async () => {
      let r = await ctx.patch(`/api/ciclo-categorias/${cat.id}`, { nome: 'Teste API 2' }); ok(r); eq(r.json.categoria.nome, 'Teste API 2');
      r = await ctx.patch(`/api/ciclo-categorias/${cat.id}`, { diasSemana: [7, 5, 5] }); ok(r); eq(r.json.categoria.dias_semana, [5, 7]);
      r = await ctx.patch(`/api/ciclo-categorias/${cat.id}`, { ativa: false }); ok(r); eq(r.json.categoria.ativa, false);
      r = await ctx.patch(`/api/ciclo-categorias/${cat.id}`, { ativa: true }); ok(r); eq(r.json.categoria.ativa, true);
      assert(Array.isArray(r.json.categoria.story_ciclo_horario), 'embed returned');
    });
    await check('PATCH ciclo-categorias: validation (blank name, empty/invalid dias, nothing to update -> 400)', async () => {
      hasErro(await ctx.patch(`/api/ciclo-categorias/${cat.id}`, { nome: ' ' }), 400);
      hasErro(await ctx.patch(`/api/ciclo-categorias/${cat.id}`, { diasSemana: [] }), 400);
      hasErro(await ctx.patch(`/api/ciclo-categorias/${cat.id}`, { diasSemana: [0, 8] }), 400);
      hasErro(await ctx.patch(`/api/ciclo-categorias/${cat.id}`, {}), 400);
      hasErro(await ctx.patch(`/api/ciclo-categorias/${cat.id}`, { ativa: 'sim' }), 400);
    });
    await check('POST /api/ciclo-categorias/[id]/horarios: add "HH:MM" -> "HH:MM:00"; invalid 400; unknown category 404', async () => {
      let r = await ctx.post(`/api/ciclo-categorias/${cat.id}/horarios`, { horario: '09:30' }); ok(r); hor = r.json.horario; eq(hor.horario, '09:30:00'); eq(hor.is_active, true);
      hasErro(await ctx.post(`/api/ciclo-categorias/${cat.id}/horarios`, { horario: '9:30' }), 400);
      hasErro(await ctx.post(`/api/ciclo-categorias/${cat.id}/horarios`, {}), 400);
      hasErro(await ctx.post(`/api/ciclo-categorias/${NOT_FOUND_UUID}/horarios`, { horario: '10:00' }), 404);
    });
    await check('PATCH/DELETE /api/ciclo-horarios/[id]: pause, change hour, validation, delete', async () => {
      let r = await ctx.patch(`/api/ciclo-horarios/${hor.id}`, { isActive: false }); ok(r); eq(r.json.horario.is_active, false);
      r = await ctx.patch(`/api/ciclo-horarios/${hor.id}`, { horario: '10:15', isActive: true }); ok(r); eq([r.json.horario.horario, r.json.horario.is_active], ['10:15:00', true]);
      hasErro(await ctx.patch(`/api/ciclo-horarios/${hor.id}`, { horario: 'xx' }), 400);
      hasErro(await ctx.patch(`/api/ciclo-horarios/${hor.id}`, {}), 400);
      const extra = (await ctx.post(`/api/ciclo-categorias/${cat.id}/horarios`, { horario: '22:00' })).json.horario;
      ok(await ctx.del(`/api/ciclo-horarios/${extra.id}`));
      assert(!(await ctx.dump('story_ciclo_horario')).some((h) => h.id === extra.id), 'deleted in db');
    });
    let items = [];
    await check('GET /api/ciclo-categorias/[id]/itens: fixture gallery (media exists -> arquivo_faltando=false)', async () => {
      const r = await ctx.get(`/api/ciclo-categorias/${U(4) === '' ? '' : 'a4000000-0000-4000-8000-000000000001'}/itens`); ok(r);
      eq(r.json.itens.length, 5); assert(r.json.itens.every((i) => i.arquivo_faltando === false), 'all files exist'); assert(r.json.itens.every((i) => i.media_url && !('thumbnail_data_url' in i)), 'fields (a miniatura vem por /api/miniatura, nunca na lista)');
    });
    await check('uploads/signed-url -> storage -> POST ciclo-categorias/[id]/itens (9:16 kept as-is, 1:1 cropped to 9:16)', async () => {
      const a = await ctx.upload('story-media', `ciclo/${cat.id}`, 'a.png', STORY_PNG(11));
      const b = await ctx.upload('story-media', `ciclo/${cat.id}`, 'b.png', SQUARE_PNG(12));
      assert(await ctx.storageHas('story-media', a.path), 'uploaded object exists in storage');
      const r = await ctx.post(`/api/ciclo-categorias/${cat.id}/itens`, { itens: [{ ...a, thumbnailDataUrl: dataUrl(STORY_PNG(11)) }, { ...b, thumbnailDataUrl: dataUrl(SQUARE_PNG(12)) }] }); ok(r);
      items = r.json.itens; eq(items.length, 2);
      eq(items[0].media_path, a.path, '9:16 untouched');
      assert(items[1].media_path !== b.path, '1:1 re-written as a cropped file'); assert(!(await ctx.storageHas('story-media', b.path)), 'original 1:1 removed'); assert(await ctx.storageHas('story-media', items[1].media_path), 'cropped exists');
      const g = await ctx.get(`/api/ciclo-categorias/${cat.id}/itens`); eq(g.json.itens.length, 2);
      const list = await ctx.get(`/api/accounts/${U(2)}/ciclo-categorias`); eq(list.json.contagens[cat.id], { total: 2, usadas: 0 });
    });
    await check('POST ciclo-categorias/[id]/itens: validation + item whose file is missing is flagged arquivo_faltando', async () => {
      hasErro(await ctx.post(`/api/ciclo-categorias/${cat.id}/itens`, { itens: [] }), 400);
      hasErro(await ctx.post(`/api/ciclo-categorias/${cat.id}/itens`, { itens: [{ url: 'x' }] }), 400);
      hasErro(await ctx.post(`/api/ciclo-categorias/${NOT_FOUND_UUID}/itens`, { itens: [{ url: 'u', path: 'p', mediaType: 'IMAGE' }] }), 404);
      const ghost = `ciclo/${cat.id}/ghost.png`;
      ok(await ctx.post(`/api/ciclo-categorias/${cat.id}/itens`, { itens: [{ url: `${ctx.supa}/storage/v1/object/public/story-media/${ghost}`, path: ghost, mediaType: 'IMAGE' }] }));
      const g = await ctx.get(`/api/ciclo-categorias/${cat.id}/itens`); const gi = g.json.itens.find((i) => i.media_path === ghost);
      assert(gi && gi.arquivo_faltando === true, 'ghost flagged'); await ctx.del(`/api/ciclo-itens/${gi.id}`);
    });
    await check('POST /api/ciclo-categorias/[id]/duplicadas: preview, confirm removes copies (+ storage)', async () => {
      const t = dataUrl(STORY_PNG(31));
      const d1 = await ctx.upload('story-media', `ciclo/${cat.id}`, 'd1.png', STORY_PNG(31)); const d2 = await ctx.upload('story-media', `ciclo/${cat.id}`, 'd2.png', STORY_PNG(31));
      ok(await ctx.post(`/api/ciclo-categorias/${cat.id}/itens`, { itens: [{ ...d1, thumbnailDataUrl: t }, { ...d2, thumbnailDataUrl: t }] }));
      let r = await ctx.post(`/api/ciclo-categorias/${cat.id}/duplicadas`, { confirmar: false }); ok(r); eq([r.json.duplicadas, r.json.grupos], [1, 1]);
      eq((await ctx.get(`/api/ciclo-categorias/${cat.id}/itens`)).json.itens.length, 4, 'preview does not delete');
      r = await ctx.post(`/api/ciclo-categorias/${cat.id}/duplicadas`, { confirmar: true }); ok(r); eq(r.json.removidas, 1);
      eq((await ctx.get(`/api/ciclo-categorias/${cat.id}/itens`)).json.itens.length, 3);
      r = await ctx.post(`/api/ciclo-categorias/${cat.id}/duplicadas`, { confirmar: false }); eq(r.json.duplicadas, 0);
    });
    await check('DELETE /api/ciclo-itens/[id]: removes row + storage file; second delete 404', async () => {
      const it = (await ctx.get(`/api/ciclo-categorias/${cat.id}/itens`)).json.itens[0];
      ok(await ctx.del(`/api/ciclo-itens/${it.id}`)); assert(!(await ctx.storageHas('story-media', it.media_path)), 'file removed'); hasErro(await ctx.del(`/api/ciclo-itens/${it.id}`), 404);
    });
    await check('DELETE /api/ciclo-categorias/[id]: cascades horarios + itens + files', async () => {
      const keep = (await ctx.get(`/api/ciclo-categorias/${cat.id}/itens`)).json.itens; assert(keep.length >= 1, 'has items');
      ok(await ctx.del(`/api/ciclo-categorias/${cat.id}`));
      assert(!(await ctx.dump('story_ciclo_categoria')).some((c) => c.id === cat.id), 'category gone');
      assert(!(await ctx.dump('story_ciclo_horario')).some((h) => h.category_id === cat.id), 'horarios gone');
      assert(!(await ctx.dump('story_ciclo_item')).some((i) => i.category_id === cat.id), 'items gone');
      for (const i of keep) assert(!(await ctx.storageHas('story-media', i.media_path)), 'file removed ' + i.media_path);
    });
  }

  // =====================================================================================================================
  if (group('slots')) {
    let slot, m1, m2;
    await check('POST /api/accounts/[id]/slots: create weekly slot ("HH:MM" -> "HH:MM:00")', async () => {
      m1 = await storyMedia(41, U(3));
      const r = await ctx.post(`/api/accounts/${U(3)}/slots`, { day_of_week: 2, time_of_day: '08:45', media: m1 }); ok(r);
      slot = r.json.slot; eq([slot.day_of_week, slot.time_of_day, slot.media_type, slot.is_active], [2, '08:45:00', 'IMAGE', true]); eq(slot.account_id, U(3)); assert(slot.thumbnail_data_url, 'thumbnail saved');
    });
    await check('POST slots: validation (day, time, media, unknown account)', async () => {
      hasErro(await ctx.post(`/api/accounts/${U(3)}/slots`, { day_of_week: 8, time_of_day: '08:45', media: m1 }), 400);
      hasErro(await ctx.post(`/api/accounts/${U(3)}/slots`, { day_of_week: 2, time_of_day: '8h', media: m1 }), 400);
      hasErro(await ctx.post(`/api/accounts/${U(3)}/slots`, { day_of_week: 2, time_of_day: '08:45', media: { url: 'x' } }), 400);
      hasErro(await ctx.post(`/api/accounts/${U(3)}/slots`, { day_of_week: 2, time_of_day: '08:45', media: { ...m1, mediaType: 'GIF' } }), 400);
      hasErro(await ctx.post(`/api/accounts/${NOT_FOUND_UUID}/slots`, { day_of_week: 2, time_of_day: '08:45', media: m1 }), 404);
    });
    await check('PATCH /api/slots/[slotId]: change time; replace media (old file removed); validation; 404', async () => {
      let r = await ctx.patch(`/api/slots/${slot.id}`, { time_of_day: '09:10' }); ok(r); eq(r.json.slot.time_of_day, '09:10:00');
      m2 = await storyMedia(42, U(3));
      r = await ctx.patch(`/api/slots/${slot.id}`, { media: m2 }); ok(r); eq(r.json.slot.media_path, m2.path);
      assert(!(await ctx.storageHas('story-media', m1.path)), 'old media removed'); assert(await ctx.storageHas('story-media', m2.path), 'new media kept');
      hasErro(await ctx.patch(`/api/slots/${slot.id}`, { time_of_day: 'nope' }), 400); hasErro(await ctx.patch(`/api/slots/${slot.id}`, {}), 400);
      hasErro(await ctx.patch(`/api/slots/${slot.id}`, { media: { url: 'x' } }), 400); hasErro(await ctx.patch(`/api/slots/${NOT_FOUND_UUID}`, { time_of_day: '10:00' }), 404);
    });
    await check('DELETE /api/slots/[slotId]: removes row + media file', async () => {
      ok(await ctx.del(`/api/slots/${slot.id}`)); assert(!(await ctx.dump('schedule_slots')).some((s) => s.id === slot.id), 'row gone'); assert(!(await ctx.storageHas('story-media', m2.path)), 'file gone');
    });
  }

  // =====================================================================================================================
  if (group('story unico')) {
    const body = async (extra = {}, seed = 51) => ({ data: futureDay(3), hora: '10:00', dias: 1, media: await storyMedia(seed, `unico/${U(2)}`), ...extra });
    const create = async (extra, seed) => ctx.post(`/api/accounts/${U(2)}/story-unico`, await body(extra, seed));
    const del = async (g) => ctx.del(`/api/story-unico/${g}`);
    await check('POST story-unico: 1 day (SP time -> UTC, one row)', async () => {
      const r = await create({ dias: 1, data: futureDay(3), hora: '10:00' }); ok(r); eq(r.json.linhas.length, 1);
      const l = r.json.linhas[0]; eq(l.dia, futureDay(3)); eq(Date.parse(l.scheduled_at), Date.parse(`${futureDay(3)}T10:00:00-03:00`), 'scheduled_at (UTC-3)'); eq([l.status, l.account_id], ['pending', U(2)]);
      await del(l.grupo_id);
    });
    await check('POST story-unico: 7 consecutive days share one grupo_id', async () => {
      const r = await create({ dias: 7 }); ok(r); eq(r.json.linhas.length, 7);
      eq(new Set(r.json.linhas.map((l) => l.grupo_id)).size, 1); eq(r.json.linhas.map((l) => l.dia), Array.from({ length: 7 }, (_, i) => futureDay(3 + i)));
      await del(r.json.linhas[0].grupo_id);
    });
    await check('POST story-unico: "ate" period (3 days, same day = 1, exactly 60 days ok)', async () => {
      let r = await create({ dias: undefined, ate: futureDay(5) }); ok(r); eq(r.json.linhas.length, 3); await del(r.json.linhas[0].grupo_id);
      r = await create({ dias: undefined, ate: futureDay(3) }); ok(r); eq(r.json.linhas.length, 1); await del(r.json.linhas[0].grupo_id);
      r = await create({ dias: undefined, ate: futureDay(3 + 59) }); ok(r); eq(r.json.linhas.length, 60); await del(r.json.linhas[0].grupo_id);
    });
    await check('POST story-unico: error cases (past start, >60 days, ate<data, 30/02, bad days, no media, 404 account)', async () => {
      hasErro(await create({ data: futureDay(-1) }), 400); hasErro(await create({ data: sp().dataISO, hora: '00:00' }), 400);
      hasErro(await create({ dias: undefined, ate: futureDay(3 + 60) }), 400);
      hasErro(await create({ dias: undefined, ate: futureDay(2) }), 400);
      const y = Number(sp().dataISO.slice(0, 4)) + 1;
      hasErro(await create({ data: `${y}-02-30` }), 400); hasErro(await create({ dias: undefined, ate: `${y}-02-30` }), 400);
      hasErro(await create({ dias: 0 }), 400); hasErro(await create({ dias: 8 }), 400); hasErro(await create({ dias: 2.5 }), 400);
      hasErro(await create({ hora: '25:61' }), 400);
      hasErro(await create({ hora: '9h' }), 400); hasErro(await create({ media: undefined }), 400); hasErro(await create({ media: { url: 'u', path: 'p', mediaType: 'DOC' } }), 400);
      hasErro(await ctx.post(`/api/accounts/${NOT_FOUND_UUID}/story-unico`, await body()), 404);
      eq((await ctx.dump('story_unico_posts')).filter((l) => l.account_id === U(2) && l.media_path && l.media_path.startsWith('unico/')).length, 0, 'no rows leaked by failed requests');
    });
    await check('DELETE /api/story-unico/[grupoId]: cancels pending days, keeps published ones; frees the media when none left', async () => {
      const r = await create({ dias: 2 }, 61); ok(r); const g = r.json.linhas[0].grupo_id; const mp = r.json.linhas[0].media_path;
      ok(await del(g)); eq((await ctx.dump('story_unico_posts')).filter((l) => l.grupo_id === g).length, 0); assert(!(await ctx.storageHas('story-media', mp)), 'media removed');
      const g2 = 'a9000000-0000-4000-8000-000000000002'; // fixture: 1 success + 2 pending
      const before = (await ctx.dump('story_unico_posts')).filter((l) => l.grupo_id === g2); assert(before.some((l) => l.status === 'success') && before.some((l) => l.status === 'pending'), 'fixture group');
      ok(await del(g2)); const after = (await ctx.dump('story_unico_posts')).filter((l) => l.grupo_id === g2);
      eq(after.map((l) => l.status), ['success'], 'only published day left');
    });
    const doGrupo = async (g) => (await ctx.dump('story_unico_posts')).filter((l) => l.grupo_id === g).sort((a, b) => a.dia.localeCompare(b.dia));
    const editar = (g, corpo) => ctx.patch(`/api/story-unico/${g}`, corpo);
    await check('PATCH story-unico: hora, sai mesmo fechado; devolve as linhas para a tela', async () => {
      const g = (await create({ dias: 2 }, 62)).json.linhas[0].grupo_id;
      let r = await editar(g, { hora: '16:45' }); ok(r); eq(r.json.linhas.map((l) => Date.parse(l.scheduled_at)), [3, 4].map((n) => Date.parse(`${futureDay(n)}T16:45:00-03:00`)));
      assert(!('thumbnail_data_url' in r.json.linhas[0]), 'no thumbnail text in the answer');
      r = await editar(g, { ignorarDiaFechado: true }); ok(r); assert(r.json.linhas.every((l) => l.ignora_dia_fechado === true && Date.parse(l.scheduled_at) % 86400000 === Date.parse(`${futureDay(3)}T16:45:00-03:00`) % 86400000), 'hour kept');
      await del(g);
    });
    await check('PATCH story-unico: período novo tira e cria dias, copiando a arte e a hora', async () => {
      const g = (await create({ dias: 3 }, 63)).json.linhas[0].grupo_id; const antes = await doGrupo(g);
      ok(await editar(g, { de: futureDay(4), ate: futureDay(7) })); let l = await doGrupo(g);
      eq(l.map((x) => x.dia), [4, 5, 6, 7].map(futureDay)); eq(l[0].id, antes[1].id, 'kept days are the same rows');
      eq(new Set(l.map((x) => x.media_path)).size, 1); assert(l.every((x) => x.thumbnail_data_url && x.status === 'pending' && Date.parse(x.scheduled_at) === Date.parse(`${x.dia}T10:00:00-03:00`)), 'art + time copied');
      ok(await editar(g, { ate: futureDay(4) })); l = await doGrupo(g); eq(l.map((x) => x.dia), [futureDay(4)]);
      ok(await editar(g, { de: futureDay(9) })); l = await doGrupo(g); eq(l.map((x) => x.dia), [futureDay(9)], 'one-day schedule: "de" moves the day');
      assert(await ctx.storageHas('story-media', l[0].media_path), 'art still there'); await del(g);
    });
    await check('PATCH story-unico: arte nova em todos os dias; a antiga é apagada', async () => {
      const g = (await create({ dias: 2 }, 64)).json.linhas[0].grupo_id; const velha = (await doGrupo(g))[0].media_path; const nova = await storyMedia(65, `unico/${U(2)}`);
      ok(await editar(g, { media: nova })); const l = await doGrupo(g);
      eq(l.map((x) => x.media_path), [nova.path, nova.path]); assert(!(await ctx.storageHas('story-media', velha)) && (await ctx.storageHas('story-media', nova.path)), 'old gone, new kept');
      await del(g); assert(!(await ctx.storageHas('story-media', nova.path)), 'cancelling clears the new art');
    });
    await check('PATCH story-unico: dia que falhou guarda a arte dele quando a dos outros muda', async () => {
      const g = (await create({ dias: 2 }, 66)).json.linhas[0].grupo_id; const [a, b] = await doGrupo(g); await ctx.set('story_unico_posts', { id: a.id, patch: { status: 'error', error_message: 'falhou' } });
      const nova = await storyMedia(67, `unico/${U(2)}`); ok(await editar(g, { media: nova })); const l = await doGrupo(g);
      eq([l[0].media_path, l[0].status, l[1].id, l[1].media_path], [a.media_path, 'error', b.id, nova.path]); assert(await ctx.storageHas('story-media', a.media_path), 'failed day keeps its file'); await del(g);
    });
    await check('PATCH story-unico: duplicado 409 (e permitirDuplicado), passado, período ruim, nada a editar', async () => {
      const g1 = (await create({ dias: 1, data: futureDay(5), hora: '09:00' }, 68)).json.linhas[0].grupo_id, g2 = (await create({ dias: 1, data: futureDay(5), hora: '10:00' }, 69)).json.linhas[0].grupo_id;
      let r = await editar(g2, { hora: '09:00' }); hasErro(r, 409); includes(r.json.erro, 'Já existe'); eq(Date.parse((await doGrupo(g2))[0].scheduled_at), Date.parse(`${futureDay(5)}T10:00:00-03:00`), 'nothing changed');
      ok(await editar(g2, { hora: '09:00', permitirDuplicado: true }));
      hasErro(await editar(g1, { de: futureDay(-1) }), 400); hasErro(await editar(g1, { de: futureDay(8), ate: futureDay(6) }), 400); hasErro(await editar(g1, { de: futureDay(1), ate: futureDay(61) }), 400);
      hasErro(await editar(g1, { hora: '25:00' }), 400); hasErro(await editar(g1, { de: 'amanhã' }), 400); hasErro(await editar(g1, { media: { url: 'x' } }), 400); hasErro(await editar(g1, {}), 400);
      hasErro(await editar(NOT_FOUND_UUID, { hora: '10:00' }), 404); hasErro(await editar('abc', { hora: '10:00' }), 400);
      const [l] = await doGrupo(g1); await ctx.set('story_unico_posts', { id: l.id, patch: { scheduled_at: new Date(Date.now() + 20000).toISOString() } }); hasErro(await editar(g1, { hora: '23:00' }), 409);
      await del(g1); await del(g2);
    });
    await check('POST story-unico/[grupo]/tentar-de-novo: o dia com erro volta para hoje; os outros dias ficam', async () => {
      const g = (await create({ dias: 2 }, 171)).json.linhas[0].grupo_id; const [a, b] = await doGrupo(g); const tentar = (corpo, id = g) => ctx.post(`/api/story-unico/${id}/tentar-de-novo`, corpo); const hoje = sp().dataISO, ontem = addDays(hoje, -1);
      const falhar = (msg, extra = {}) => ctx.set('story_unico_posts', { id: a.id, patch: { status: 'error', dia: ontem, scheduled_at: new Date(Date.now() - 864e5).toISOString(), tentativas: 3, error_message: msg, reivindicado_em: new Date(Date.now() - 864e5).toISOString(), ...extra } });
      hasErro(await tentar({ dia: a.dia }), 409); await falhar('falhou'); hasErro(await tentar({}), 400); hasErro(await tentar({ dia: 'ontem' }), 400); hasErro(await tentar({ dia: addDays(hoje, -9) }), 404); hasErro(await tentar({ dia: ontem }, NOT_FOUND_UUID), 404);
      const r = await tentar({ dia: ontem }); ok(r); eq(r.json.linhas.length, 2); let [x, y] = await doGrupo(g);
      eq([x.id, x.dia, x.status, x.tentativas, x.error_message, x.reivindicado_em], [a.id, hoje, 'pending', 0, null, null]); assert(Math.abs(Date.parse(x.scheduled_at) - Date.now()) < 60000, 'now'); eq([y.id, y.dia, Date.parse(y.scheduled_at)], [b.id, b.dia, Date.parse(b.scheduled_at)], 'the other day is untouched');
      await falhar('A execução travou no meio. Confira no Instagram.'); let t = await tentar({ dia: ontem }); hasErro(t, 409); eq(t.json.precisaConfirmar, true); ok(await tentar({ dia: ontem, confirmar: true }));
      await falhar('falhou', { media_url: null, media_path: null }); t = await tentar({ dia: ontem }); hasErro(t, 409); includes(t.json.erro, 'não está mais guardada'); await falhar('falhou', { media_url: a.media_url, media_path: a.media_path });
      await ctx.set('accounts', { id: a.account_id, patch: { is_active: false } }); t = await tentar({ dia: ontem }); hasErro(t, 409); includes(t.json.erro, 'pausada'); await ctx.set('accounts', { id: a.account_id, patch: { is_active: true } });
      ok(await ctx.post(`/api/accounts/${a.account_id}/dias-fechados`, { dia: hoje })); t = await tentar({ dia: ontem }); hasErro(t, 409); includes(t.json.erro, 'fechado'); await falhar('falhou', { ignora_dia_fechado: true }); ok(await tentar({ dia: ontem })); ok(await ctx.del(`/api/accounts/${a.account_id}/dias-fechados?dia=${hoje}`));
      await falhar('falhou'); await ctx.set('story_unico_posts', { id: b.id, patch: { dia: hoje } }); t = await tentar({ dia: ontem }); hasErro(t, 409); includes(t.json.erro, 'já tem outro Story'); assert(await ctx.storageHas('story-media', a.media_path), 'art kept'); await del(g);
    });
    await check('DELETE story-unico ?dia=: tira só aquele dia', async () => {
      const g = (await create({ dias: 3 }, 70)).json.linhas[0].grupo_id; ok(await ctx.del(`/api/story-unico/${g}?dia=${futureDay(4)}`));
      const l = await doGrupo(g); eq(l.map((x) => x.dia), [futureDay(3), futureDay(5)]); assert(await ctx.storageHas('story-media', l[0].media_path), 'art kept for the other days');
      hasErro(await ctx.del(`/api/story-unico/${g}?dia=ontem`), 400); await del(g);
    });
  }

  // =====================================================================================================================
  if (group('feed posts')) {
    const mk = async (extra = {}, seed = 71) => ({ caption: 'Legenda de teste', scheduledAt: new Date(Date.now() + 3 * 86400000).toISOString(), accountIds: [ACTIVE], colaboradores: [], media: [await feedMedia(seed)], ...extra });
    const created = [];
    await check('POST /api/feed-posts: single image -> IMAGE, embeds media + accounts(name, ig_username)', async () => {
      const r = await ctx.post('/api/feed-posts', await mk()); ok(r); const p = r.json.post; created.push(p.id);
      eq([p.media_type, p.status, p.share_to_feed, p.source], ['IMAGE', 'pending', false, 'manual']); eq(p.colaboradores, []);
      eq(p.feed_post_media.length, 1); eq(p.feed_post_media[0].position, 0);
      assert(!('thumbnail_data_url' in p.feed_post_media[0]), 'thumbnail is served by /api/miniatura, not in the list'); assert((await ctx.dump('feed_post_media')).find((m) => m.id === p.feed_post_media[0].id).thumbnail_data_url, 'thumb saved');
      eq(p.feed_post_accounts[0].accounts, { id: ACTIVE, name: 'Dona Baunilha Confeitaria', ig_username: 'donabaunilha' }); eq(p.feed_post_accounts[0].status, 'pending');
    });
    await check('POST feed-posts: video -> REELS (share_to_feed=true)', async () => {
      const up = await ctx.upload('feed-media', 'manual', 'v.mp4', FAKE_MP4(), 'video/mp4');
      const r = await ctx.post('/api/feed-posts', await mk({ media: [{ url: up.url, path: up.path, mediaType: 'VIDEO', thumbnailDataUrl: dataUrl(FEED_PNG(5)) }] })); ok(r); created.push(r.json.post.id);
      eq([r.json.post.media_type, r.json.post.share_to_feed, r.json.post.feed_post_media[0].media_type], ['REELS', true, 'VIDEO']);
    });
    await check('POST feed-posts: 3 files (photo+video mix) -> CAROUSEL, positions 0..2 in order, 2 accounts', async () => {
      const a = await feedMedia(81), b = await feedMedia(82); const v = await ctx.upload('feed-media', 'manual', 'v2.mp4', FAKE_MP4(), 'video/mp4');
      const r = await ctx.post('/api/feed-posts', await mk({ accountIds: [ACTIVE, U(2)], media: [a, { url: v.url, path: v.path, mediaType: 'VIDEO' }, b] })); ok(r); const p = r.json.post; created.push(p.id);
      eq(p.media_type, 'CAROUSEL'); eq(p.feed_post_media.map((m) => m.position).sort(), [0, 1, 2]);
      eq(p.feed_post_media.slice().sort((x, y) => x.position - y.position).map((m) => m.media_type), ['IMAGE', 'VIDEO', 'IMAGE']); eq(p.feed_post_accounts.length, 2);
    });
    await check('POST feed-posts: colaboradores ["@Maria","joao"] normalized to ["maria","joao"]; deduped', async () => {
      const r = await ctx.post('/api/feed-posts', await mk({ colaboradores: ['@Maria', 'joao', '@MARIA'] })); ok(r); created.push(r.json.post.id); eq(r.json.post.colaboradores, ['maria', 'joao']);
    });
    await check('POST feed-posts: invalid colaborador -> 400; more than 3 -> 400', async () => {
      let r = await ctx.post('/api/feed-posts', await mk({ colaboradores: ['@joao silva!'] })); hasErro(r, 400); includes(r.json.erro, 'não parece um usuário');
      r = await ctx.post('/api/feed-posts', await mk({ colaboradores: ['a', 'b', 'c', 'd'] })); hasErro(r, 400); includes(r.json.erro, 'no máximo 3');
      r = await ctx.post('/api/feed-posts', await mk({ colaboradores: ['a', 'b', 'c'] })); ok(r); created.push(r.json.post.id);
    });
    await check('POST feed-posts: validation (no account, past date, bad date, no media, >10, incomplete media, unknown account)', async () => {
      hasErro(await ctx.post('/api/feed-posts', await mk({ accountIds: [] })), 400);
      hasErro(await ctx.post('/api/feed-posts', await mk({ scheduledAt: new Date(Date.now() - 60000).toISOString() })), 400);
      hasErro(await ctx.post('/api/feed-posts', await mk({ scheduledAt: 'amanhã' })), 400);
      hasErro(await ctx.post('/api/feed-posts', await mk({ media: [] })), 400);
      const m = await feedMedia(91); hasErro(await ctx.post('/api/feed-posts', await mk({ media: Array.from({ length: 11 }, () => m) })), 400);
      hasErro(await ctx.post('/api/feed-posts', await mk({ media: [{ url: 'u' }] })), 400);
      hasErro(await ctx.post('/api/feed-posts', await mk({ accountIds: [NOT_FOUND_UUID] })), 404);
      const posts = await ctx.dump('feed_posts'); assert(posts.every((p) => !p.caption.startsWith('LEAK')), 'sanity');
    });
    await check('POST feed-posts: publicarAgora -> scheduled_at = now (then removed at once so no cron can ever pick it up)', async () => {
      const r = await ctx.post('/api/feed-posts', await mk({ publicarAgora: true, scheduledAt: undefined })); ok(r); const p = r.json.post;
      assert(Math.abs(Date.parse(p.scheduled_at) - Date.now()) < 60000, 'scheduled_at ~ now'); eq(p.status, 'pending');
      ok(await ctx.del(`/api/feed-posts/${p.id}`)); assert(!(await ctx.dump('feed_posts')).some((x) => x.id === p.id), 'removed');
    });
    await check('PATCH /api/feed-posts/[id]: edit caption/date/accounts/colaboradores; media + status untouched', async () => {
      const id = created[0]; const when = new Date(Date.now() + 5 * 86400000).toISOString();
      const r = await ctx.patch(`/api/feed-posts/${id}`, { caption: 'Editada', scheduledAt: when, accountIds: [U(2), U(3)], colaboradores: ['@Zeca'] }); ok(r); const p = r.json.post;
      eq(p.caption, 'Editada'); eq(Date.parse(p.scheduled_at), Date.parse(when)); eq(p.colaboradores, ['zeca']); eq(p.feed_post_accounts.map((a) => a.account_id).sort(), [U(2), U(3)]); eq(p.feed_post_media.length, 1); eq(p.status, 'pending');
    });
    await check('PATCH feed-posts: validation (past date, no accounts, bad collab, not pending 400, unknown 404)', async () => {
      const id = created[0]; const when = new Date(Date.now() + 5 * 86400000).toISOString();
      hasErro(await ctx.patch(`/api/feed-posts/${id}`, { caption: 'x', scheduledAt: new Date(Date.now() - 1000).toISOString(), accountIds: [ACTIVE] }), 400);
      hasErro(await ctx.patch(`/api/feed-posts/${id}`, { caption: 'x', scheduledAt: when, accountIds: [] }), 400);
      hasErro(await ctx.patch(`/api/feed-posts/${id}`, { caption: 'x', scheduledAt: when, accountIds: [ACTIVE], colaboradores: ['a', 'b', 'c', 'd'] }), 400);
      hasErro(await ctx.patch(`/api/feed-posts/${id}`, { caption: 'x', scheduledAt: when, accountIds: [NOT_FOUND_UUID] }), 404);
      hasErro(await ctx.patch('/api/feed-posts/b1000000-0000-4000-8000-000000000005', { caption: 'x', scheduledAt: when, accountIds: [ACTIVE] }), 400); // fixture: already published
      hasErro(await ctx.patch(`/api/feed-posts/${NOT_FOUND_UUID}`, { caption: 'x', scheduledAt: when, accountIds: [ACTIVE] }), 404);
    });
    await check('PATCH feed-posts: conta em que o post já saiu fica intocada; as outras voltam ao zero', async () => {
      const id = created[2]; const linhas = async () => (await ctx.dump('feed_post_accounts')).filter((a) => a.feed_post_id === id); // contas 1 e 2
      const saiu = (await linhas()).find((a) => a.account_id === ACTIVE), falhou = (await linhas()).find((a) => a.account_id === U(2));
      await ctx.set('feed_post_accounts', { id: saiu.id, patch: { status: 'success', ig_media_id: '999', published_at: new Date().toISOString(), tentativas: 1 } });
      await ctx.set('feed_post_accounts', { id: falhou.id, patch: { tentativas: 2, error_message: 'falhou antes' } });
      const when = new Date(Date.now() + 5 * 86400000).toISOString();
      ok(await ctx.patch(`/api/feed-posts/${id}`, { caption: 'Só o texto', scheduledAt: when, accountIds: [U(2), U(3)] })); // sem a conta 1 de propósito
      const depois = await linhas(); const de = (c) => depois.find((a) => a.account_id === c);
      eq([de(ACTIVE).id, de(ACTIVE).status, de(ACTIVE).ig_media_id], [saiu.id, 'success', '999'], 'published account untouched');
      eq([de(U(2)).id, de(U(2)).status, de(U(2)).tentativas, de(U(2)).error_message], [falhou.id, 'pending', 0, null], 'the other one starts over'); eq(de(U(3)).status, 'pending'); eq(depois.length, 3);
    });
    await check('PATCH feed-posts: começou a publicar -> recusa e não grava nada', async () => {
      const id = created[2]; await ctx.set('feed_posts', { id, patch: { status: 'publishing' } });
      hasErro(await ctx.patch(`/api/feed-posts/${id}`, { caption: 'Tarde demais', scheduledAt: new Date(Date.now() + 5 * 86400000).toISOString(), accountIds: [ACTIVE] }), 400);
      eq((await ctx.dump('feed_posts')).find((p) => p.id === id).caption, 'Só o texto'); await ctx.set('feed_posts', { id, patch: { status: 'pending' } });
    });
    // ---- mídias, post com erro e "tentar de novo"
    const do_ = (t, id) => ctx.dump(t).then((l) => l.filter((x) => x.feed_post_id === id));
    const midiasDe = async (id) => (await do_('feed_post_media', id)).sort((a, b) => a.position - b.position);
    const postDe = async (id) => (await ctx.dump('feed_posts')).find((p) => p.id === id);
    const editar = (id, extra = {}) => ctx.patch(`/api/feed-posts/${id}`, { caption: 'Com outra mídia', scheduledAt: new Date(Date.now() + 5 * 86400000).toISOString(), accountIds: [ACTIVE], colaboradores: [], ...extra });
    const novo = async (extra, seed) => { const r = await ctx.post('/api/feed-posts', await mk(extra, seed)); ok(r); return r.json.post.id; };
    const quadrada = async (seed) => { const up = await ctx.upload('feed-media', 'manual', `q${seed}.png`, SQUARE_PNG(seed)); return { url: up.url, path: up.path, mediaType: 'IMAGE' }; };
    const guardado = (p) => ctx.storageHas('feed-media', p);
    const comErro = async (id, msg, contas) => { await ctx.set('feed_posts', { id, patch: { status: 'error', error_message: 'x', scheduled_at: new Date(Date.now() - 864e5).toISOString(), reivindicado_em: new Date(Date.now() - 864e5).toISOString() } }); for (const a of await do_('feed_post_accounts', id)) if (!contas || contas.includes(a.account_id)) await ctx.set('feed_post_accounts', { id: a.id, patch: { status: 'error', tentativas: 3, error_message: msg } }); };
    await check('PATCH feed-posts media: muda a ordem, tira uma e entra outra; ids mantidos e só o arquivo tirado some', async () => {
      const id = await novo({ media: [await feedMedia(101), await feedMedia(102), await feedMedia(103)] }); const [a, b, c] = await midiasDe(id); const nova = await feedMedia(104);
      const r = await editar(id, { media: [{ id: c.id }, nova, { id: a.id }] }); ok(r); const l = await midiasDe(id);
      eq(l.map((m) => [m.position, m.id === c.id, m.id === a.id, m.media_path]), [[0, true, false, c.media_path], [1, false, false, nova.path], [2, false, true, a.media_path]]);
      eq([await guardado(a.media_path), await guardado(b.media_path), await guardado(c.media_path), await guardado(nova.path)], [true, false, true, true]); assert(l[1].thumbnail_data_url, 'new one keeps its thumbnail');
      eq(r.json.post.feed_post_media.map((m) => m.position).sort(), [0, 1, 2]); eq((await postDe(id)).media_type, 'CAROUSEL'); ok(await ctx.del(`/api/feed-posts/${id}`));
    });
    await check('PATCH feed-posts media: foto -> carrossel (corta a quadrada) -> Reels -> foto; sem `media` nada muda', async () => {
      const q = await quadrada(111); const id = await novo({ media: [q] }); const [m] = await midiasDe(id); eq(m.media_path, q.path, 'a single square photo is kept as it is');
      ok(await editar(id)); eq((await midiasDe(id)).map((x) => [x.id, x.media_path]), [[m.id, q.path]], 'no media in the body');
      ok(await editar(id, { media: [{ id: m.id }, await feedMedia(112)] })); let l = await midiasDe(id); eq([(await postDe(id)).media_type, l.length, l[0].id], ['CAROUSEL', 2, m.id]); assert(l[0].media_path !== q.path && (await guardado(l[0].media_path)), 'cropped to 4:5'); assert(!(await guardado(q.path)), 'old square file removed');
      const v = await ctx.upload('feed-media', 'manual', 'v9.mp4', FAKE_MP4(), 'video/mp4'); ok(await editar(id, { media: [{ url: v.url, path: v.path, mediaType: 'VIDEO' }] })); let p = await postDe(id); eq([p.media_type, p.share_to_feed, (await midiasDe(id)).length], ['REELS', true, 1]);
      ok(await editar(id, { media: [await feedMedia(113)] })); p = await postDe(id); eq([p.media_type, p.share_to_feed], ['IMAGE', false]); assert(!(await guardado(v.path)), 'video removed'); ok(await ctx.del(`/api/feed-posts/${id}`));
    });
    await check('PATCH feed-posts media: lista ruim -> 400 e nada muda (vazia, 11, id de outro post, repetido, incompleta)', async () => {
      const id = await novo({ media: [await feedMedia(121), await feedMedia(122)] }), outro = await novo({}, 123); const antes = await midiasDe(id), alheia = (await midiasDe(outro))[0]; const f = await feedMedia(124);
      for (const media of [[], 'x', Array.from({ length: 11 }, () => f), [{ id: antes[0].id }, { id: alheia.id }], [{ id: antes[0].id }, { id: antes[0].id }], [{ url: f.url }], [{ url: f.url, path: f.path, mediaType: 'GIF' }], [null]]) hasErro(await editar(id, { media }), 400);
      eq((await midiasDe(id)).map((m) => [m.id, m.media_path]), antes.map((m) => [m.id, m.media_path])); eq((await postDe(id)).caption, 'Legenda de teste'); eq((await midiasDe(outro)).length, 1);
      for (const m of antes) assert(await guardado(m.media_path), 'files untouched'); for (const x of [id, outro]) ok(await ctx.del(`/api/feed-posts/${x}`));
    });
    await check('arquivo usado por dois posts só some quando o último sai', async () => {
      const m = await feedMedia(131); const a = await novo({ media: [m] }), b = await novo({ media: [m] });
      ok(await ctx.del(`/api/feed-posts/${a}`)); assert(await guardado(m.path), 'still used by the other post'); ok(await editar(b, { media: [await feedMedia(132)] })); assert(!(await guardado(m.path)), 'nobody uses it anymore'); ok(await ctx.del(`/api/feed-posts/${b}`));
    });
    await check('legenda: 2.200 caracteres passam (emoji conta 1), 2.201 -> 400 na criação e na edição', async () => {
      const id = await novo({ caption: 'a'.repeat(2199) + '🎂' }); hasErro(await ctx.post('/api/feed-posts', await mk({ caption: 'a'.repeat(2201) })), 400);
      const r = await editar(id, { caption: 'b'.repeat(2201) }); hasErro(r, 400); includes(r.json.erro, '2.200'); assert((await postDe(id)).caption.startsWith('a'), 'nothing saved'); ok(await ctx.del(`/api/feed-posts/${id}`));
    });
    await check('PATCH feed-posts: post com erro volta para a fila (com data ou agora); travado só com confirmação', async () => {
      const id = await novo({ accountIds: [ACTIVE, U(2)] }); await comErro(id, 'falhou');
      hasErro(await editar(id, { scheduledAt: undefined }), 400); ok(await editar(id, { accountIds: [ACTIVE, U(2)] })); let p = await postDe(id); eq([p.status, p.error_message, p.reivindicado_em], ['pending', null, null]);
      eq((await do_('feed_post_accounts', id)).map((a) => [a.status, a.tentativas, a.error_message]), [['pending', 0, null], ['pending', 0, null]]);
      await comErro(id, 'A execução travou no meio. Confira no Instagram se saiu e, se não saiu, publique manualmente.', [U(2)]);
      const r = await editar(id, { publicarAgora: true, scheduledAt: undefined, accountIds: [ACTIVE, U(2)] }); hasErro(r, 409); eq(r.json.precisaConfirmar, true); eq((await postDe(id)).status, 'error');
      ok(await editar(id, { publicarAgora: true, scheduledAt: undefined, accountIds: [ACTIVE, U(2)], confirmar: true })); p = await postDe(id); eq(p.status, 'pending'); assert(Math.abs(Date.parse(p.scheduled_at) - Date.now()) < 60000, 'now'); ok(await ctx.del(`/api/feed-posts/${id}`));
    });
    await check('PATCH feed-posts: arquivo que não existe mais -> 409 até escolher outro', async () => {
      const id = await novo({}, 141); await comErro(id, 'falhou'); const [m] = await midiasDe(id); await ctx.set('feed_post_media', { id: m.id, patch: { media_url: null, media_path: null } });
      hasErro(await editar(id), 409); hasErro(await editar(id, { media: [{ id: m.id }] }), 409); const t = await ctx.post(`/api/feed-posts/${id}/tentar-de-novo`, {}); hasErro(t, 409); includes(t.json.erro, 'não está mais guardado');
      ok(await editar(id, { media: [await feedMedia(142)] })); eq((await postDe(id)).status, 'pending'); ok(await ctx.del(`/api/feed-posts/${id}`));
    });
    const tentarFeed = (id, b = {}) => ctx.post(`/api/feed-posts/${id}/tentar-de-novo`, b);
    await check('POST feed-posts/[id]/tentar-de-novo: volta para a fila agora; conta em que já saiu não muda; de novo -> 409', async () => {
      const id = await novo({ accountIds: [ACTIVE, U(2)] }); const saiu = (await do_('feed_post_accounts', id)).find((a) => a.account_id === ACTIVE);
      await ctx.set('feed_post_accounts', { id: saiu.id, patch: { status: 'success', ig_media_id: '77', tentativas: 1 } }); await comErro(id, '(#190) Error validating access token', [U(2)]);
      const r = await tentarFeed(id); ok(r); eq(r.json.aviso, null); assert(r.json.post.feed_post_accounts.every((a) => a.accounts.name), 'returns the whole post');
      const p = await postDe(id); eq([p.status, p.error_message, p.reivindicado_em], ['pending', null, null]); assert(Math.abs(Date.parse(p.scheduled_at) - Date.now()) < 60000, 'now');
      const l = await do_('feed_post_accounts', id); eq(l.map((a) => [a.account_id, a.status, a.tentativas, a.error_message]).sort(), [[ACTIVE, 'success', 1, null], [U(2), 'pending', 0, null]].sort());
      const de_novo = await tentarFeed(id); hasErro(de_novo, 409); includes(de_novo.json.erro, 'já está na fila'); ok(await ctx.del(`/api/feed-posts/${id}`));
    });
    await check('tentar-de-novo (Feed): só uma das contas, depois a outra com o post já na fila', async () => {
      const id = await novo({ accountIds: [ACTIVE, U(2)] }); await comErro(id, 'falhou'); const st = async () => Object.fromEntries((await do_('feed_post_accounts', id)).map((a) => [a.account_id, a.status]));
      ok(await tentarFeed(id, { accountIds: [U(2)] })); eq(await st(), { [ACTIVE]: 'error', [U(2)]: 'pending' }); hasErro(await tentarFeed(id, { accountIds: [U(2)] }), 409); ok(await tentarFeed(id)); eq(await st(), { [ACTIVE]: 'pending', [U(2)]: 'pending' }); ok(await ctx.del(`/api/feed-posts/${id}`));
    });
    await check('tentar-de-novo (Feed): travado pede confirmação; pausada e dia fechado ficam de fora com aviso; 404', async () => {
      const id = await novo({ accountIds: [ACTIVE, U(2)] }); await comErro(id, 'A execução travou no meio. Confira no Instagram.');
      let r = await tentarFeed(id); hasErro(r, 409); eq(r.json.precisaConfirmar, true); eq((await postDe(id)).status, 'error');
      await ctx.set('accounts', { id: U(2), patch: { is_active: false } }); r = await tentarFeed(id, { accountIds: [U(2)], confirmar: true }); hasErro(r, 409); includes(r.json.erro, 'pausada');
      r = await tentarFeed(id, { confirmar: true }); ok(r); includes(r.json.aviso, 'pausada'); eq((await do_('feed_post_accounts', id)).map((a) => a.status).sort(), ['error', 'pending']); await ctx.set('accounts', { id: U(2), patch: { is_active: true } });
      await comErro(id, 'falhou'); const hoje = sp().dataISO; ok(await ctx.post(`/api/accounts/${ACTIVE}/dias-fechados`, { dia: hoje })); r = await tentarFeed(id, { accountIds: [ACTIVE] }); hasErro(r, 409); includes(r.json.erro, 'fechado'); eq((await postDe(id)).status, 'error');
      ok(await ctx.del(`/api/accounts/${ACTIVE}/dias-fechados?dia=${hoje}`)); hasErro(await tentarFeed(NOT_FOUND_UUID), 404); hasErro(await tentarFeed('abc'), 404); ok(await ctx.del(`/api/feed-posts/${id}`));
    });
    await check('DELETE /api/feed-posts/[id]: removes post + media rows + files; also allowed for published posts', async () => {
      const id = created[1]; const media = (await ctx.dump('feed_post_media')).filter((m) => m.feed_post_id === id);
      ok(await ctx.del(`/api/feed-posts/${id}`)); assert(!(await ctx.dump('feed_posts')).some((p) => p.id === id), 'post gone');
      assert((await ctx.dump('feed_post_media')).every((m) => m.feed_post_id !== id) && (await ctx.dump('feed_post_accounts')).every((m) => m.feed_post_id !== id), 'children cascaded');
      for (const m of media) assert(!(await ctx.storageHas('feed-media', m.media_path)), 'file removed');
      ok(await ctx.del('/api/feed-posts/b1000000-0000-4000-8000-000000000005'));
    });
    await check('publicacoes page: lists only the account\'s posts (embedded !inner filter), published one shows thumbnail only', async () => {
      const page = async (u) => { let r = await ctx.get(u); const m = /NEXT_REDIRECT;(?:replace|push);([^;]+);/.exec(r.text); if (m) r = await ctx.get(m[1]); return r; }; // old route redirects in the redesign
      const r = await page(`/contas/${U(3)}/publicacoes`); ok(r); assert(r.text.includes('Nova publicação') || r.text.includes('Novo post'), "expected 'Nova publicação' (old UI) or 'Novo post' (redesign)");
      const r2 = await page(`/contas/${ACTIVE}/publicacoes`); ok(r2); includes(r2.text, 'Bolo de cenoura'); assert(!r2.text.includes('Dica de saúde bucal'), 'other account post must not be listed');
    });
  }

  // =====================================================================================================================
  if (group('miniatura')) {
    const img = async (u, o) => { const r = await fetch(ctx.base + u, { headers: o === 'none' ? {} : { cookie: ctx.cookieHeader('admin') }, redirect: 'manual' }); return { status: r.status, tipo: r.headers.get('content-type'), cache: r.headers.get('cache-control') || '', bytes: Buffer.from(await r.arrayBuffer()) }; };
    const fontes = [['semana', 'schedule_slots'], ['arte', 'story_ciclo_item'], ['engine', 'story_ciclo_posts'], ['unico', 'story_unico_posts'], ['feed', 'feed_post_media'], ['clima', 'story_weather_itens']];
    await check('GET /api/miniatura/[tipo]/[id]: foto de verdade nos 6 tipos, guardada por 1 ano no aparelho', async () => {
      for (const [tipo, tabela] of fontes) {
        const l = (await ctx.dump(tabela)).find((x) => x.thumbnail_data_url); const r = await img(`/api/miniatura/${tipo}/${l.id}?v=1`);
        eq([r.status, r.tipo], [200, 'image/jpeg'], tipo); assert(r.bytes[0] === 0xff && r.bytes[1] === 0xd8, `${tipo}: not a JPEG`); assert(/private/.test(r.cache) && /max-age=31536000/.test(r.cache), `${tipo}: ${r.cache}`);
      }
    });
    await check('miniatura: arte sem miniatura ganha uma na primeira visita e fica guardada', async () => {
      const l = (await ctx.dump('schedule_slots')).find((x) => !x.thumbnail_data_url && x.media_type === 'IMAGE'); assert(l, 'fixture without thumbnail');
      const r = await img(`/api/miniatura/semana/${l.id}`); eq([r.status, r.tipo], [200, 'image/jpeg']); assert((await ctx.dump('schedule_slots')).find((x) => x.id === l.id).thumbnail_data_url.startsWith('data:image/jpeg'), 'saved');
    });
    await check('miniatura: sem imagem mostra um desenho neutro (nunca quebra) e não guarda por muito tempo; sem login não abre', async () => {
      const l = (await ctx.dump('story_ciclo_item'))[0]; await ctx.set('story_ciclo_item', { id: l.id, patch: { thumbnail_data_url: 'data:text/html;base64,PGI+', media_path: 'nao/existe.png' } });
      for (const u of [`/api/miniatura/arte/${l.id}`, `/api/miniatura/arte/${NOT_FOUND_UUID}`, '/api/miniatura/nada/x', '/api/miniatura/constructor/x']) { const r = await img(u); eq([r.status, r.tipo], [200, 'image/svg+xml'], u); assert(!/31536000/.test(r.cache), `${u}: ${r.cache}`); }
      eq((await img(`/api/miniatura/arte/${l.id}`, 'none')).status, 401);
    });
    await check('recurso de imagens do Next desligado (/_next/image não responde)', async () => { const r = await img('/_next/image?url=%2Floading-icon.png&w=64&q=75'); assert([400, 404].includes(r.status), `status ${r.status}`); });
  }

  // =====================================================================================================================
  if (group('uploads')) {
    await check('POST /api/uploads/signed-url: allowed buckets return {signedUrl, token, path, publicUrl}; upload works; public URL serves bytes', async () => {
      for (const bucket of ['feed-media', 'story-media']) {
        const png = STORY_PNG(5); const up = await ctx.upload(bucket, 'e2e', 'a b.png', png);
        assert(/^e2e\/[0-9a-f-]{36}\.png$/.test(up.path), `path ${up.path}`);
        const res = await fetch(up.url); eq(res.status, 200); eq((await res.arrayBuffer()).byteLength, png.length, 'size');
      }
    });
    await check('uploads/signed-url: rejected bucket (400), missing pasta/fileName (400), unsafe pasta (500), unauthenticated (401)', async () => {
      hasErro(await ctx.post('/api/uploads/signed-url', { bucket: 'story-backup', pasta: 'x', fileName: 'a.png' }), 400);
      hasErro(await ctx.post('/api/uploads/signed-url', { bucket: 'gerador-imagens', pasta: 'x', fileName: 'a.png' }), 400); // removed feature: not allowed any more
      hasErro(await ctx.post('/api/uploads/signed-url', { bucket: 'auth', pasta: 'x', fileName: 'a.png' }), 400);
      hasErro(await ctx.post('/api/uploads/signed-url', { bucket: 'feed-media', fileName: 'a.png' }), 400);
      hasErro(await ctx.post('/api/uploads/signed-url', { bucket: 'feed-media', pasta: 'x' }), 400);
      hasErro(await ctx.post('/api/uploads/signed-url', { bucket: 'feed-media', pasta: '../etc', fileName: 'a.png' }), 500);
      hasErro(await ctx.post('/api/uploads/signed-url', { bucket: 'feed-media', pasta: 'x', fileName: 'a.png' }, { who: 'none' }), 401);
    });
    await check('uploads: signed token is single-use and bound to its path', async () => {
      const r = await ctx.post('/api/uploads/signed-url', { bucket: 'feed-media', pasta: 'e2e', fileName: 'z.png' }); ok(r);
      const put = (p, t) => { const fd = new FormData(); fd.append('', new Blob([STORY_PNG(1)], { type: 'image/png' })); return fetch(`${ctx.supa}/storage/v1/object/upload/sign/feed-media/${p}?token=${t}`, { method: 'PUT', body: fd }); };
      eq((await put('e2e/other.png', r.json.token)).status, 403, 'wrong path'); eq((await put(r.json.path, r.json.token)).status, 200, 'first use'); eq((await put(r.json.path, r.json.token)).status, 403, 'reuse');
    });
  }

  // =====================================================================================================================
  if (group('dias fechados')) {
    await check('dias-fechados: POST (future) + GET lists it, upsert updates motivo, DELETE reopens', async () => {
      const d = futureDay(20);
      ok(await ctx.post(`/api/accounts/${U(3)}/dias-fechados`, { dia: d, motivo: '  Feriado de teste ' }));
      let r = await ctx.get(`/api/accounts/${U(3)}/dias-fechados`); ok(r); eq(r.json.dias, [{ dia: d, motivo: 'Feriado de teste' }]); eq(r.json.hoje, sp().dataISO);
      ok(await ctx.post(`/api/accounts/${U(3)}/dias-fechados`, { dia: d, motivo: 'Outro' }));
      r = await ctx.get(`/api/accounts/${U(3)}/dias-fechados`); eq(r.json.dias.length, 1); eq(r.json.dias[0].motivo, 'Outro');
      ok(await ctx.del(`/api/accounts/${U(3)}/dias-fechados?dia=${d}`)); eq((await ctx.get(`/api/accounts/${U(3)}/dias-fechados`)).json.dias, []);
    });
    await check('dias-fechados: validation (past, 30/02, missing, bad delete, unknown account)', async () => {
      hasErro(await ctx.post(`/api/accounts/${U(3)}/dias-fechados`, { dia: futureDay(-1) }), 400);
      hasErro(await ctx.post(`/api/accounts/${U(3)}/dias-fechados`, { dia: `${Number(sp().dataISO.slice(0, 4)) + 1}-02-30` }), 400);
      hasErro(await ctx.post(`/api/accounts/${U(3)}/dias-fechados`, {}), 400);
      hasErro(await ctx.del(`/api/accounts/${U(3)}/dias-fechados?dia=ontem`), 400);
      hasErro(await ctx.post(`/api/accounts/${NOT_FOUND_UUID}/dias-fechados`, { dia: futureDay(2) }), 404);
    });
    await check('dias-fechados: fixture closed day is listed in GET for its account only', async () => {
      const r = await ctx.get(`/api/accounts/${ACTIVE}/dias-fechados`); eq(r.json.dias.map((d) => d.motivo), ['Feriado local']);
    });
  }

  // =====================================================================================================================
  if (group('story weather')) {
    await check('story-weather: GET config + itens + posts (fixture account) and empty for another account', async () => {
      let r = await ctx.get(`/api/accounts/${ACTIVE}/story-weather`); ok(r); eq(r.json.config.cidade, 'São Paulo — SP'); eq(r.json.itens.length, 3); eq(r.json.posts.length, 1); eq(r.json.config.ativo, false);
      r = await ctx.get(`/api/accounts/${U(3)}/story-weather`); ok(r); eq(r.json.config, null); eq(r.json.itens, []);
    });
    await check('story-weather PUT: toggles + thresholds persist (calor/frio/chuva), config row created by upsert', async () => {
      let r = await ctx.put(`/api/accounts/${U(3)}/story-weather`, { calor_ativo: true, calor_graus: 36, frio_ativo: true, frio_graus: 12, max_chuva_por_dia: 2, janela_inicio: '08:00', janela_fim: '20:30' }); ok(r);
      eq([r.json.config.calor_ativo, r.json.config.calor_graus, r.json.config.frio_graus, r.json.config.max_chuva_por_dia], [true, 36, 12, 2]); eq([r.json.config.janela_inicio, r.json.config.janela_fim], ['08:00:00', '20:30:00']);
      r = await ctx.put(`/api/accounts/${U(3)}/story-weather`, { cidade: ' Bebedouro ', latitude: -20.949412, longitude: -48.479 }); ok(r); eq([r.json.config.cidade, r.json.config.latitude, r.json.config.longitude], ['Bebedouro', -20.9494, -48.479]);
      eq((await ctx.get(`/api/accounts/${U(3)}/story-weather`)).json.config.calor_graus, 36, 'still there after a second upsert (merge)');
    });
    await check('story-weather PUT: can switch ON only with a city; then OFF again (never left on)', async () => {
      hasErro(await ctx.put(`/api/accounts/${U(4)}/story-weather`, { ativo: true }), 400);
      let r = await ctx.put(`/api/accounts/${U(3)}/story-weather`, { ativo: true }); ok(r); eq(r.json.config.ativo, true);
      r = await ctx.put(`/api/accounts/${U(3)}/story-weather`, { ativo: false }); ok(r); eq(r.json.config.ativo, false);
    });
    await check('story-weather PUT: validation (graus out of range, max chuva, bad hour, window order, bad city, bad body)', async () => {
      const put = (b) => ctx.put(`/api/accounts/${U(3)}/story-weather`, b);
      hasErro(await put({ frio_graus: 30 }), 400); hasErro(await put({ calor_graus: 20 }), 400); hasErro(await put({ max_chuva_por_dia: 5 }), 400); hasErro(await put({ janela_inicio: '25:00' }), 400);
      hasErro(await put({ janela_inicio: '22:00', janela_fim: '09:00' }), 400); hasErro(await put({ cidade: '', latitude: 1, longitude: 1 }), 400); hasErro(await put({ cidade: 'X', latitude: 'a', longitude: 1 }), 400);
      hasErro(await ctx.req('PUT', `/api/accounts/${U(3)}/story-weather`, { body: 'not json', headers: { 'content-type': 'application/json' } }), 400);
    });
    let wi;
    await check('story-weather/itens POST (chuva) via signed upload; invalid tipo/empty/incomplete 400; DELETE /api/story-weather-itens/[id] (+file) then 404', async () => {
      const m = await storyMedia(95, `weather/${U(3)}`);
      let r = await ctx.post(`/api/accounts/${U(3)}/story-weather/itens`, { tipo: 'chuva', itens: [m] }); ok(r); wi = r.json.itens[0]; eq([wi.tipo, wi.media_type], ['chuva', 'IMAGE']);
      hasErro(await ctx.post(`/api/accounts/${U(3)}/story-weather/itens`, { tipo: 'neve', itens: [m] }), 400); hasErro(await ctx.post(`/api/accounts/${U(3)}/story-weather/itens`, { tipo: 'frio', itens: [] }), 400);
      hasErro(await ctx.post(`/api/accounts/${U(3)}/story-weather/itens`, { tipo: 'frio', itens: [{ url: 'x' }] }), 400);
      const path = (await ctx.dump('story_weather_itens')).find((i) => i.id === wi.id).media_path;
      ok(await ctx.del(`/api/story-weather-itens/${wi.id}`)); assert(!(await ctx.storageHas('story-media', path)), 'file removed'); hasErro(await ctx.del(`/api/story-weather-itens/${wi.id}`), 404);
    });
    await check('story-weather/teste without a city -> 400 (no weather API call)', async () => hasErro(await ctx.get(`/api/accounts/${U(4)}/story-weather/teste`), 400));
    await check('geocode: q<3 chars -> empty list; real search is blocked by the guard -> 502 { erro } (graceful)', async () => {
      let r = await ctx.get('/api/geocode?q=ab'); ok(r); eq(r.json.resultados, []);
      r = await ctx.get('/api/geocode?q=Bebedouro'); hasErro(r, 502);
    });
  }

  // =====================================================================================================================
  if (group('drive')) {
    await check('drive-config: GET fixture, PUT upsert (HH:MM -> HH:MM:00, empty pasta -> null), validation, 404', async () => {
      let r = await ctx.get(`/api/accounts/${ACTIVE}/drive-config`); ok(r); eq(r.json.config.horario_publicacao, '11:00:00');
      r = await ctx.get(`/api/accounts/${U(3)}/drive-config`); ok(r); eq(r.json.config, null);
      r = await ctx.put(`/api/accounts/${U(3)}/drive-config`, { pastaDriveId: '', horarioPublicacao: '07:30' }); ok(r); eq([r.json.config.pasta_drive_id, r.json.config.horario_publicacao], [null, '07:30:00']);
      r = await ctx.put(`/api/accounts/${U(3)}/drive-config`, { pastaDriveId: '', horarioPublicacao: '08:00' }); ok(r); eq(r.json.config.horario_publicacao, '08:00:00');
      eq((await ctx.dump('drive_config')).filter((c) => c.account_id === U(3)).length, 1, 'upsert keeps one row');
      hasErro(await ctx.put(`/api/accounts/${U(3)}/drive-config`, { horarioPublicacao: '7h' }), 400);
      hasErro(await ctx.put(`/api/accounts/${NOT_FOUND_UUID}/drive-config`, { horarioPublicacao: '07:30' }), 404);
    });
    await check('drive-config/tentar-de-novo with no folder configured -> graceful result, no Google call', async () => {
      const r = await ctx.post(`/api/accounts/${U(3)}/drive-config/tentar-de-novo`, {}); assert(r.status < 500, `status ${r.status}: ${r.text.slice(0, 200)}`);
      assert(!JSON.stringify(r.json).includes('"erro":"Falha'), 'no unexpected failure');
    });
  }

  // =====================================================================================================================
  if (group('relatorio')) {
    const mes = sp().mes;
    await check('GET relatorio/pdf: application/pdf (feed on/off), validation 400, unknown account 404', async () => {
      for (const feed of ['1', '0']) {
        const res = await fetch(`${ctx.base}/api/accounts/${ACTIVE}/relatorio/pdf?mes=${mes}&feed=${feed}`, { headers: { cookie: ctx.cookieHeader('admin') } });
        eq(res.status, 200); includes(res.headers.get('content-type'), 'application/pdf'); includes(res.headers.get('content-disposition'), 'attachment'); const b = Buffer.from(await res.arrayBuffer()); assert(b.slice(0, 4).toString() === '%PDF' && b.length > 800, `pdf bytes ${b.length}`);
      }
      hasErro(await ctx.get(`/api/accounts/${ACTIVE}/relatorio/pdf?mes=2026-13`), 400); hasErro(await ctx.get(`/api/accounts/${ACTIVE}/relatorio/pdf`), 400); hasErro(await ctx.get(`/api/accounts/${NOT_FOUND_UUID}/relatorio/pdf?mes=${mes}`), 404);
    });
    await check('POST relatorio/enviar without RESEND_API_KEY degrades gracefully: 502 { erro } mentioning RESEND_API_KEY; bad month 400; unknown account 404', async () => {
      const r = await ctx.post(`/api/accounts/${ACTIVE}/relatorio/enviar`, { mes }); hasErro(r, 502); includes(r.json.erro, 'RESEND_API_KEY');
      hasErro(await ctx.post(`/api/accounts/${ACTIVE}/relatorio/enviar`, { mes: 'x' }), 400); hasErro(await ctx.post(`/api/accounts/${NOT_FOUND_UUID}/relatorio/enviar`, { mes }), 404);
    });
    await check('relatorio page renders the HTML report for the account (current month and a previous month)', async () => {
      let r = await ctx.get(`/contas/${ACTIVE}/relatorio?mes=${mes}`); ok(r); includes(r.text, 'Dona Baunilha');
      r = await ctx.get(`/contas/${ACTIVE}/relatorio?mes=${addDays(sp().dataISO, -40).slice(0, 7)}&feed=0`); ok(r);
    });
  }

  // =====================================================================================================================
  if (group('cron')) {
    const H = { 'x-cron-secret': 'testsecret' };
    const routes = ['run', 'publicar-feed', 'publicar-stories-ciclo', 'publicar-tudo', 'gerar-stories-ciclo', 'gerar-tudo', 'ler-drive', 'gerar-thumbnails-stories', 'relatorio-mensal'];
    await check('cron/*: without or with wrong x-cron-secret -> 401 (GET and POST)', async () => {
      for (const r of routes) {
        for (const m of ['GET', 'POST']) {
          hasErro(await ctx.req(m, `/api/cron/${r}`, { who: 'none' }), 401);
          hasErro(await ctx.req(m, `/api/cron/${r}`, { who: 'none', headers: { 'x-cron-secret': 'wrong' } }), 401);
        }
      }
    });
    // --- safety gate: only call publish routes when NOTHING is due, so the real Meta API can never be reached
    const dueNow = async () => {
      const now = Date.now(), t = sp(); const out = [];
      for (const p of await ctx.dump('feed_posts')) if (p.status === 'pending' && Date.parse(p.scheduled_at) <= now) out.push('feed ' + p.id);
      for (const p of await ctx.dump('story_ciclo_posts')) if (p.status === 'pending' && Date.parse(p.scheduled_at) <= now) out.push('ciclo ' + p.id);
      for (const p of await ctx.dump('story_unico_posts')) if (p.status === 'pending' && Date.parse(p.scheduled_at) <= now) out.push('unico ' + p.id);
      for (const p of await ctx.dump('story_posts')) if (p.status === 'pending' && p.scheduled_at && Date.parse(p.scheduled_at) <= now) out.push('story ' + p.id);
      const accs = await ctx.dump('accounts'); const closed = (await ctx.dump('dias_fechados')).filter((d) => d.dia === t.dataISO).map((d) => d.account_id);
      for (const s of await ctx.dump('schedule_slots')) {
        const a = accs.find((x) => x.id === s.account_id); if (!s.is_active || !a || !a.is_active || s.day_of_week !== t.dow || closed.includes(s.account_id)) continue;
        const m = Number(s.time_of_day.slice(0, 2)) * 60 + Number(s.time_of_day.slice(3, 5)); if (m <= t.min && t.min - m <= 15) out.push('slot ' + s.id);
      }
      for (const c of await ctx.dump('story_weather_config')) if (c.ativo) out.push('weather ' + c.account_id);
      return out;
    };
    let safe = false;
    await check('SAFETY GATE: fixtures leave nothing due for publishing (so cron publish routes cannot reach Meta)', async () => {
      const due = await dueNow(); eq(due, [], 'due items'); safe = true;
    });
    const cron = async (name, method = 'GET', q = '') => ctx.req(method, `/api/cron/${name}${q}`, { who: 'none', headers: H });
    if (!safe) { R.note('cron publish routes SKIPPED', 'safety gate failed: something is due; refusing to call publish routes'); }
    else {
      await check('cron/run (Stories semanal): 200, nothing due -> 0 published', async () => { const r = await cron('run'); ok(r); assert(!r.json.erro, r.text); eq(r.json.publicados ?? 0, 0); eq(r.json.devidos ?? 0, 0, 'devidos'); });
      await check('cron/publicar-feed: 200, nothing due', async () => { const r = await cron('publicar-feed'); ok(r); assert(!r.json.erro, r.text); });
      await check('cron/publicar-stories-ciclo: 200, 0 candidates/published', async () => { const r = await cron('publicar-stories-ciclo'); ok(r); assert(!r.json.erro, r.text); eq([r.json.candidatos, r.json.publicados], [0, 0]); });
      await check('cron/publicar-tudo (all engines, GET + POST): 200, every engine ran without error and published nothing', async () => {
        for (const m of ['GET', 'POST']) {
          const r = await cron('publicar-tudo', m); ok(r);
          for (const k of ['storiesSemanal', 'feed', 'storiesCiclo', 'storiesUnico', 'storyWeather']) { assert(k in r.json, `missing ${k}`); assert(!(r.json[k] && r.json[k].erro), `${k} failed: ${JSON.stringify(r.json[k])}`); }
          eq(r.json.storiesCiclo.publicados, 0); eq(r.json.storiesSemanal.publicados ?? 0, 0);
        }
      });
    }
    await check('cron/gerar-stories-ciclo + gerar-tudo: generate only FUTURE posts (idempotent, nothing becomes due)', async () => {
      const before = (await ctx.dump('story_ciclo_posts')).length;
      let r = await cron('gerar-stories-ciclo'); ok(r); assert(!r.json.erro, r.text);
      const mid = (await ctx.dump('story_ciclo_posts')).length; assert(mid >= before, 'no rows lost');
      r = await cron('gerar-tudo', 'POST'); ok(r); assert(!r.json.storiesCiclo.erro, r.text);
      eq((await ctx.dump('story_ciclo_posts')).length, mid, 'second run is idempotent (ja_existe)');
      eq(await dueNow(), [], 'still nothing due after generation');
    });
    await check('cron/gerar-thumbnails-stories: fills missing slot thumbnails from the fake storage (sharp)', async () => {
      const miss = (await ctx.dump('schedule_slots')).filter((s) => s.media_type === 'IMAGE' && !s.thumbnail_data_url).length; assert(miss > 0, 'fixture has slots without thumbnail');
      const r = await cron('gerar-thumbnails-stories'); ok(r); eq(r.json.falhas, 0, 'falhas'); assert(r.json.sucesso > 0, 'sucesso');
      eq((await ctx.dump('schedule_slots')).filter((s) => s.media_type === 'IMAGE' && !s.thumbnail_data_url).length, Math.max(0, miss - r.json.sucesso));
    });
    await check('cron/ler-drive: 200, no Google call (no folder configured)', async () => {
      const r = await cron('ler-drive'); ok(r); assert(!r.json.erro, r.text);
    });
    await check('cron/relatorio-mensal: not last day -> enviado=false; ?forcar=1 builds PDFs, e-mail unconfigured -> enviado=false (no crash)', async () => {
      const [a, m, d] = sp().dataISO.split('-').map(Number); const last = new Date(Date.UTC(a, m, 0)).getUTCDate();
      let r = await cron('relatorio-mensal'); ok(r); if (d !== last) { eq(r.json.enviado, false); includes(r.json.motivo, 'último dia'); }
      r = await cron('relatorio-mensal', 'GET', '?forcar=1'); ok(r); eq(r.json.enviado, false); assert(Array.isArray(r.json.contas), 'contas list');
    });
  }

  // =====================================================================================================================
  if (group('account delete')) {
    await check('DELETE /api/accounts/[id] (inactive fixture account): cascades everything it owns, removes slot media; 404 afterwards', async () => {
      const slots = (await ctx.dump('schedule_slots')).filter((s) => s.account_id === INACTIVE); assert(slots.length > 0, 'fixture slots');
      ok(await ctx.del(`/api/accounts/${INACTIVE}`));
      assert(!(await ctx.dump('accounts')).some((a) => a.id === INACTIVE), 'account gone'); assert((await ctx.dump('schedule_slots')).every((s) => s.account_id !== INACTIVE), 'slots gone');
      for (const s of slots) assert(!(await ctx.storageHas('story-media', s.media_path)), 'slot media removed');
      hasErro(await ctx.del(`/api/accounts/${INACTIVE}`), 404);
      const r = await ctx.get(`/contas/${INACTIVE}`); assert(r.status === 404 || /could not be found|NEXT_NOT_FOUND|not-found/i.test(r.text), 'page shows not-found for deleted account');
    });
  }

  await ctx.reset(); // leave a clean backend behind
};
