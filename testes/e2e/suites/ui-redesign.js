'use strict';
// UI suite for the REDESIGN (Playwright, chromium). Same DB/storage verifications as suites/ui.js, new routes/controls. ALL routes / labels / locators come from the ui-map (default e2e/ui-map.js).
// Part 1 = smoke (every page x active+inactive account x mobile+desktop, screenshots). Part 2 = interactions with DB verification.
const fs = require('fs'), path = require('path');
const { assert, eq, includes, ACTIVE, INACTIVE, safeTime, futureDay, STORY_PNG, FEED_PNG } = require('../lib/common');

function loadPlaywright() {
  for (const p of ['playwright', '/usr/local/lib/node_modules_global/playwright', '/usr/lib/node_modules/playwright']) { try { return require(p); } catch { /* next */ } }
  throw new Error('playwright not found (set NODE_PATH=/usr/local/lib/node_modules_global)');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, timeout = 8000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < timeout) { try { const v = await fn(); if (v) return v; } catch (e) { last = e; } await sleep(150); }
  throw new Error(`timeout waiting for ${what}${last ? ' (' + last.message + ')' : ''}`);
}

module.exports = async function uiSuite(ctx, R, opts = {}) {
  const M = require(opts.uiMapPath || '../ui-map-redesign.js');
  const { loc, texts, viewports } = M;
  const only = opts.only ? String(opts.only).toLowerCase() : null;
  const group = (n) => !only || n.toLowerCase().includes(only);
  const shotDir = path.join(__dirname, '..', 'shots', ctx.label);
  fs.rmSync(shotDir, { recursive: true, force: true }); fs.mkdirSync(shotDir, { recursive: true });
  const pw = loadPlaywright();
  const browser = await pw.chromium.launch({ headless: !opts.headed });
  const ignore = M.ignoreConsole || [];
  const ignored = {};

  // ---------------------------------------------------------------------------------------------------- page factory
  async function newPage(vpName = 'desktop', who = 'admin') {
    const context = await browser.newContext({ viewport: viewports[vpName], deviceScaleFactor: 1, isMobile: vpName === 'mobile', hasTouch: vpName === 'mobile', acceptDownloads: true });
    if (who !== 'none') { const ck = ctx.cookies[who]; await context.addCookies([{ name: ck.name, value: ck.value, url: ctx.base }]); }
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page._errs = []; page._dialogs = [];
    const keep = (kind, text) => { if (ignore.some((re) => re.test(text))) { ignored[text] = (ignored[text] || 0) + 1; return; } page._errs.push(`${kind}: ${text}`); };
    page.on('console', (m) => { if (m.type() === 'error') keep('console.error', m.text() + (m.location().url ? ` @ ${m.location().url}` : '')); });
    page.on('pageerror', (e) => keep('pageerror', e.message));
    page.on('response', (r) => { if (r.status() >= 500) keep('http' + r.status(), `${r.request().method()} ${r.url()}`); });
    page.on('requestfailed', (r) => { const f = r.failure(); if (f && !/ERR_ABORTED/.test(f.errorText)) keep('requestfailed', `${r.url()} ${f.errorText}`); });
    page.on('dialog', async (d) => { page._dialogs.push(`${d.type()}: ${d.message()}`); await d.accept(); });
    page.close2 = async () => { await context.close(); };
    return page;
  }
  const shot = async (page, name) => { try { await page.screenshot({ path: path.join(shotDir, `${name}.png`), fullPage: true }); } catch (e) { R.note('screenshot failed ' + name, e.message); } };
  const body = (page) => page.locator('body').innerText();
  const go = async (page, url) => { const r = await page.goto(ctx.base + url, { waitUntil: 'networkidle' }); await page.waitForTimeout(150); return r; };
  const noErrors = (page, what) => { const e = page._errs.splice(0); assert(e.length === 0, `${e.length} browser error(s) during ${what}:\n${e.slice(0, 5).join('\n')}`); };
  const lastDialog = (page) => page._dialogs[page._dialogs.length - 1] || '';
  const rows = (t) => ctx.dump(t);
  const png = (buf, name) => ({ name, mimeType: 'image/png', buffer: buf });

  R.start('UI');
  await ctx.reset();
  const accounts = await rows('accounts');
  const A = accounts.map((a) => ({ id: a.id, name: a.name, ig: a.ig_username, active: a.is_active }));
  const active = A.find((a) => a.id === ACTIVE), inactive = A.find((a) => a.id === INACTIVE);
  assert(active && inactive && inactive.active === false, 'fixtures: expected active acct1 and inactive acct5');
  const now = new Date(); const mes = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const base = ctx.base;

  // =====================================================================================================================
  // PART 1 — SMOKE
  // =====================================================================================================================
  if (group('smoke')) {
    for (const vp of Object.keys(viewports)) {
      const page = await newPage(vp);
      const loginPage = await newPage(vp, 'none');
      for (const sp of M.smoke) {
        const accs = sp.once ? [active] : [active, inactive];
        for (const acc of accs) {
          const tag = sp.once ? '' : `-${acc.active ? 'ativa' : 'pausada'}`;
          await R.check(`smoke [${vp}] ${sp.key}${sp.once ? '' : ' (' + (acc.active ? 'conta ativa' : 'conta pausada') + ')'}`, async () => {
            const pg = sp.auth === false ? loginPage : page;
            const res = await go(pg, sp.route(acc, mes));
            await shot(pg, `${vp}-${sp.key}${tag}`);
            assert(res && res.status() === 200, `HTTP ${res && res.status()}`);
            const txt = await body(pg);
            const want = [...sp.expect(acc, A)];
            if (acc.active && M.smokeDataTexts[sp.key]) want.push(...M.smokeDataTexts[sp.key]);
            if (!acc.active && (M.smokeInactiveTexts || {})[sp.key]) want.push(...M.smokeInactiveTexts[sp.key]);
            const T = txt.toLowerCase();
            const missing = want.filter((w) => (w instanceof RegExp ? !w.test(txt) : !T.includes(String(w).toLowerCase())));
            assert(!missing.length, `missing texts: ${missing.join(' | ')}\n--- page text start ---\n${txt.slice(0, 300)}`);
            if (!acc.active && sp.key !== 'contas') assert(!/Application error|Internal Server Error|This page could not be found/.test(txt), 'error page rendered');
            noErrors(pg, sp.key);
          });
        }
      }
      // layout sanity: no horizontal scroll on any page (informational — reported, never silently ignored)
      const overflow = [];
      for (const sp of M.smoke.filter((s) => s.auth !== false)) {
        await go(page, sp.route(active, mes));
        const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (o > 1) overflow.push(`${sp.key}(+${o}px)`);
      }
      R.note(`[${vp}] horizontal overflow`, overflow.length ? overflow.join(', ') : 'none');
      await page.close2(); await loginPage.close2();
    }
    // ---------------- new navigation / redirects
    await R.check('smoke: unauthenticated /contas and / land on login', async () => {
      const pg = await newPage('desktop', 'none');
      await go(pg, '/contas'); await pg.waitForURL(/\/login/);
      assert(await loc.loginSubmit(pg).isVisible(), 'login button not visible');
      await go(pg, '/'); await pg.waitForURL(/\/login/); await pg.close2();
    });
    await R.check('smoke: "/" with session goes to /hoje', async () => {
      const pg = await newPage('desktop'); await go(pg, '/'); await pg.waitForURL(/\/hoje$/); noErrors(pg, '/'); await pg.close2();
    });
    await R.check('smoke: old routes redirect to the new ones (stories, publicacoes, publicacoes/drive, stories-ciclo)', async () => {
      const pg = await newPage('desktop');
      for (const [old, want] of M.routes.redirects) {
        await go(pg, old(ACTIVE)); await pg.waitForURL(want, { timeout: 10000 });
      }
      noErrors(pg, 'redirects'); await pg.close2();
    });
    for (const vp of Object.keys(viewports)) {
      await R.check(`smoke [${vp}]: main menu (${vp === 'mobile' ? 'bottom bar' : 'sidebar'}) visible and navigates Hoje/Contas/Resultados/Mais`, async () => {
        const pg = await newPage(vp); await go(pg, '/hoje');
        const navs = await pg.evaluate(() => [...document.querySelectorAll('nav[aria-label="Principal"]')].map((n) => { const r = n.getBoundingClientRect(); return { w: r.width, top: r.top, h: r.height }; }));
        const visible = navs.filter((n) => n.w > 0 && n.h > 0);
        eq(visible.length, 1, `exactly one visible main nav (got ${JSON.stringify(navs)})`);
        if (vp === 'mobile') assert(visible[0].top > 400, 'bottom bar should be at the bottom of the viewport');
        else assert(visible[0].w < 400, 'sidebar should be a narrow column');
        for (const [label, re] of [['Contas', /\/contas$/], ['Resultados', /\/resultados$/], ['Mais', /\/mais$/], ['Hoje', /\/hoje$/]]) {
          await loc.navLink(pg, label).click(); await pg.waitForURL(re); await pg.waitForLoadState('networkidle');
        }
        await shot(pg, `${vp}-nav-hoje`);
        noErrors(pg, 'menu'); await pg.close2();
      });
      await R.check(`smoke [${vp}]: botão "+" (Criar) abre a folha com as ações`, async () => {
        const pg = await newPage(vp); await go(pg, '/hoje');
        await loc.navCriar(pg).click();
        const dlg = loc.criarDialog(pg); await dlg.waitFor();
        const t = await dlg.innerText();
        assert(t.includes('Novo post no feed') && t.includes('Story em datas especiais'), 'Criar options missing: ' + t.slice(0, 200));
        await shot(pg, `${vp}-criar-folha`);
        await dlg.getByRole('button', { name: 'Fechar' }).click(); await dlg.waitFor({ state: 'hidden' });
        noErrors(pg, 'criar'); await pg.close2();
      });
    }
    await R.check('smoke: conta tabs Resumo/Stories/Feed/Ajustes + chips Story Engine/Semana fixa/Datas especiais/Clima', async () => {
      const pg = await newPage('desktop');
      await go(pg, M.routes.conta(ACTIVE));
      for (const [label, re] of [['Stories', /\/stories\/engine$/], ['Feed', /\/feed$/], ['Ajustes', /\/ajustes$/], ['Resumo', new RegExp(`/contas/${ACTIVE}$`)], ['Stories', /\/stories\/engine$/]]) {
        await loc.contaTab(pg, label).first().click(); await pg.waitForURL(re); await pg.waitForLoadState('networkidle');
      }
      for (const [label, re] of [['Semana fixa', /\/stories\/semana$/], ['Datas especiais', /\/stories\/datas$/], ['Clima', /\/stories\/clima$/], ['Story Engine', /\/stories\/engine$/]]) {
        await loc.chip(pg, label).click(); await pg.waitForURL(re); await pg.waitForLoadState('networkidle');
      }
      await go(pg, M.routes.autofeed(ACTIVE)); await go(pg, M.routes.feed(ACTIVE));
      await pg.getByRole('link', { name: /Drive automático/ }).click(); await pg.waitForURL(/\/feed\/drive$/);
      noErrors(pg, 'tabs'); await pg.close2();
    });
    await R.check('smoke: /contas card is a link to the account', async () => {
      const pg = await newPage('desktop'); await go(pg, M.routes.contas);
      await loc.contaLink(pg, active.name).first().click(); await pg.waitForURL(new RegExp(`/contas/${ACTIVE}$`));
      noErrors(pg, 'contas link'); await pg.close2();
    });
  }

  // =====================================================================================================================
  // PART 2 — INTERACTIONS (each group starts from fresh fixtures, verifies the DB, ends with a clean-console check)
  // =====================================================================================================================
  const flow = async (name, fn) => {
    if (!group(name)) return;
    await ctx.reset();
    const page = await newPage('desktop');
    await R.check(`flow: ${name}`, async () => { await fn(page); noErrors(page, name); });
    await page.close2();
  };

  await flow('login / logout', async () => {
    const pg = await newPage('desktop', 'none');
    try {
      await go(pg, M.routes.login);
      await loc.loginEmail(pg).fill(M.credentials.email); await loc.loginPassword(pg).fill(M.credentials.wrongPassword);
      await loc.loginSubmit(pg).click();
      await until(async () => (await body(pg)).includes(texts.loginErro), 'login error message');
      assert(/\/login/.test(pg.url()), 'should stay on /login');
      await loc.loginPassword(pg).fill(M.credentials.password); await loc.loginSubmit(pg).click();
      await pg.waitForURL(/\/hoje/, { timeout: 15000 });          // redesign: login lands on /hoje
      await until(async () => (await body(pg)).includes('Precisa de você'), 'hoje page after login');
      await shot(pg, 'desktop-flow-login-ok');
      await go(pg, M.routes.mais);
      await loc.maisSair(pg).click(); await pg.waitForURL(/\/login/, { timeout: 15000 });
      await go(pg, '/contas'); await pg.waitForURL(/\/login/);   // session really gone
      pg._errs = pg._errs.filter((e) => !/status of 400/.test(e));
      noErrors(pg, 'login');
    } finally { await pg.close2(); }
  });

  await flow('ajustes da conta: pausar / retomar / reconectar erro / excluir', async (pg) => {
    const acc = (nome) => A.find((a) => a.name === nome);
    const stop = acc('Stop Bike Oficina'); const id = stop.id;
    await go(pg, M.routes.ajustes(id));
    await loc.ajPausar(pg).click();
    assert(pg._dialogs.length > 0, 'expected confirm dialog');
    await until(async () => (await rows('accounts')).find((a) => a.id === id).is_active === false, 'account paused in DB');
    await until(async () => (await loc.ajRetomar(pg).count()) > 0, 'Retomar conta shown');
    await shot(pg, 'desktop-flow-ajustes-pausada');
    await go(pg, M.routes.contas);
    await until(async () => (await body(pg)).includes('Pausada'), 'paused state in /contas list');
    await go(pg, M.routes.ajustes(id));
    await loc.ajRetomar(pg).click();
    await until(async () => (await rows('accounts')).find((a) => a.id === id).is_active === true, 'account resumed in DB');
    await until(async () => (await loc.ajPausar(pg).count()) > 0, 'Pausar conta shown again');
    await loc.ajReconectar(pg).click();
    await until(async () => (await body(pg)).includes(texts.erroReconectar), 'reconnect error text');
    pg._errs = pg._errs.filter((e) => !/\/reconectar/.test(e));
    assert((await loc.ajLoginDeNovo(pg).getAttribute('href')).includes('/api/accounts/connect'), 'login link href');
    // delete (confirm accepted) — cascades
    const victim = acc('Pet Shop Rabo Feliz');
    await go(pg, M.routes.ajustes(victim.id));
    await loc.ajExcluir(pg).click();
    await until(async () => !(await rows('accounts')).some((a) => a.id === victim.id), 'account deleted in DB');
    await pg.waitForURL(/\/contas(\?|$)/, { timeout: 10000 });
    await until(async () => !(await body(pg)).includes(victim.name), 'card gone from the list');
  });

  await flow('story engine: categoria, horário, ligar/desligar, dias, galeria, upload, apagar', async (pg) => {
    const NOME = 'E2E Almoço';
    await go(pg, M.routes.storyEngine(ACTIVE));
    await loc.novaCategoria(pg).click(); await loc.nomeCategoriaInput(pg).fill(NOME); await loc.criarCategoria(pg).click();
    const cat = await until(async () => (await rows('story_ciclo_categoria')).find((c) => c.nome === NOME && c.account_id === ACTIVE), 'category row');
    await until(async () => (await body(pg)).includes(NOME), 'category card');
    let card = loc.categoriaCard(pg, NOME);
    const t = safeTime();
    await loc.categoriaHorarioInput(card).fill(t); await loc.categoriaAddHorario(card).click();
    await until(async () => (await rows('story_ciclo_horario')).some((h) => h.category_id === cat.id && String(h.horario).startsWith(t)), 'horario row');
    await until(async () => loc.categoriaHorarioChip(loc.categoriaCard(pg, NOME), t).isVisible(), 'horario chip');
    const before = JSON.stringify((await rows('story_ciclo_categoria')).find((c) => c.id === cat.id).dias_semana);
    await loc.categoriaDia(loc.categoriaCard(pg, NOME), 'Seg').click();
    await until(async () => JSON.stringify((await rows('story_ciclo_categoria')).find((c) => c.id === cat.id).dias_semana) !== before, 'dias_semana changed');
    await loc.categoriaDia(loc.categoriaCard(pg, NOME), 'Seg').click();
    await until(async () => JSON.stringify((await rows('story_ciclo_categoria')).find((c) => c.id === cat.id).dias_semana) === before, 'dias_semana restored');
    // pause / resume (role=switch, aria-checked)
    assert(await loc.categoriaOn(loc.categoriaInterruptor(loc.categoriaCard(pg, NOME))), 'switch should start ON');
    await loc.categoriaInterruptor(loc.categoriaCard(pg, NOME)).click();
    await until(async () => (await rows('story_ciclo_categoria')).find((c) => c.id === cat.id).ativa === false, 'category paused');
    await until(async () => loc.categoriaPausadaTexto(loc.categoriaCard(pg, NOME)).isVisible(), '"Pausada —" text');
    await until(async () => !(await loc.categoriaOn(loc.categoriaInterruptor(loc.categoriaCard(pg, NOME)))), 'switch aria-checked=false');
    await loc.categoriaInterruptor(loc.categoriaCard(pg, NOME)).click();
    await until(async () => (await rows('story_ciclo_categoria')).find((c) => c.id === cat.id).ativa === true, 'category resumed');
    card = loc.categoriaCard(pg, NOME);
    await loc.categoriaGaleriaBtn(card).click();
    await until(async () => (await body(pg)).includes(loc.galeriaTexto), 'gallery open');
    await loc.categoriaFileInput(loc.categoriaCard(pg, NOME)).setInputFiles([png(STORY_PNG(11), 'a.png'), png(STORY_PNG(12), 'b.png')]);
    const items = await until(async () => { const it = (await rows('story_ciclo_item')).filter((i) => i.category_id === cat.id); return it.length === 2 ? it : null; }, '2 items in DB', 15000);
    for (const it of items) assert(await ctx.storageHas('story-media', it.media_path), 'storage object missing ' + it.media_path);
    await shot(pg, 'desktop-flow-story-engine-galeria');
    await loc.categoriaItemRemover(loc.categoriaCard(pg, NOME)).first().click();
    await until(async () => (await rows('story_ciclo_item')).filter((i) => i.category_id === cat.id).length === 1, 'item removed');
    await loc.categoriaHorarioApagar(loc.categoriaHorarioChip(loc.categoriaCard(pg, NOME), t)).click();
    await until(async () => !(await rows('story_ciclo_horario')).some((h) => h.category_id === cat.id), 'horario removed');
    await loc.categoriaApagar(loc.categoriaCard(pg, NOME)).click();
    await until(async () => !(await rows('story_ciclo_categoria')).some((c) => c.id === cat.id), 'category deleted');
    await until(async () => !(await body(pg)).includes(NOME), 'category card gone');
    await loc.categoriaGaleriaBtn(loc.categoriaCard(pg, 'Promoções da semana')).click();
    await until(async () => (await loc.categoriaItemRemover(loc.categoriaCard(pg, 'Promoções da semana')).count()) === 5, '5 seeded thumbs');
  });

  await flow('story weather (stories/clima): expand / collapse', async (pg) => {
    await go(pg, M.routes.clima(ACTIVE));
    await loc.weatherHeader(pg).click();
    await until(async () => { const t = await body(pg); return t.includes('Chuva') && t.includes('Calor') && t.includes('Frio') && t.includes('Testar agora'); }, 'weather panel content');
    await shot(pg, 'desktop-flow-story-weather');
    const cfg = (await rows('story_weather_config')).filter((c) => c.account_id === ACTIVE);
    assert(!cfg.length || cfg[0].ativo === false, 'weather must remain disabled');
    await loc.weatherHeader(pg).click();
    await until(async () => !(await body(pg)).includes('Testar agora'), 'panel collapsed');
  });

  await flow('semana fixa (stories/semana): adicionar horário, salvar slot com mídia, remover', async (pg) => {
    await go(pg, M.routes.semana(ACTIVE));
    assert(!(await body(pg)).includes('Agendamento Único'), 'Agendamento Único must not be on the weekly page');
    const sec = () => loc.diaSection(pg, 'Quarta-feira');
    const nBefore = (await rows('schedule_slots')).filter((s) => s.account_id === ACTIVE).length;
    const emptyBefore = await loc.novaLinhas(sec()).count();
    await loc.addHorarioBtn(sec()).click();
    await until(async () => (await loc.novaLinhas(sec()).count()) === emptyBefore + 1, 'one more empty row');
    const t = safeTime();
    const linha = loc.novaLinhas(sec()).first();
    await loc.linhaTime(linha).fill(t);
    await loc.linhaFile(linha).setInputFiles(png(STORY_PNG(21), 's.png'));
    await loc.linhaSalvar(loc.novaLinhas(sec()).first()).click();
    const slot = await until(async () => (await rows('schedule_slots')).find((s) => s.account_id === ACTIVE && String(s.time_of_day).startsWith(t)), 'slot row', 15000);
    assert(await ctx.storageHas('story-media', slot.media_path), 'slot media missing in storage');
    eq((await rows('schedule_slots')).filter((s) => s.account_id === ACTIVE).length, nBefore + 1, 'slot count');
    await until(async () => sec().locator(`input[type=time][value="${t}"]`).count().then((c) => c > 0), 'saved row visible with its time');
    await shot(pg, 'desktop-flow-grade-slot');
    const row = sec().locator(`input[type=time][value="${t}"]`).locator('xpath=..');
    await row.getByRole('button', { name: 'Remover', exact: true }).click();
    await until(async () => !(await rows('schedule_slots')).some((s) => s.id === slot.id), 'slot removed');
  });

  await flow('datas especiais (stories/datas): dias seguidos, por período, erro, cancelar', async (pg) => {
    await go(pg, M.routes.datas(ACTIVE));
    const sec = () => loc.unicoSection(pg);
    const knownIds = new Set((await rows('story_unico_posts')).map((r) => r.id));
    const novos = async () => (await rows('story_unico_posts')).filter((r) => !knownIds.has(r.id) && r.account_id === ACTIVE);
    await loc.unicoData(sec()).fill(futureDay(3)); await loc.unicoHora(sec()).fill(safeTime()); await loc.unicoAgendar(sec()).click();
    await sleep(500); eq((await novos()).length, 0, 'nothing created without file');
    await loc.unicoFile(sec()).setInputFiles(png(STORY_PNG(31), 'u1.png'));
    await sleep(300);
    await loc.unicoData(sec()).fill(futureDay(3)); await loc.unicoHora(sec()).fill(safeTime());
    await loc.unicoDiasSelect(sec()).selectOption({ index: 2 });
    await loc.unicoAgendar(sec()).click();
    const n3 = await until(async () => { const n = await novos(); return n.length === 3 ? n : null; }, '3 posts for "dias seguidos"', 15000);
    eq(new Set(n3.map((r) => r.grupo_id)).size, 1, 'one grupo');
    eq(n3.map((r) => r.dia).sort().join(), [futureDay(3), futureDay(4), futureDay(5)].join(), 'days');
    assert(n3.every((r) => r.status === 'pending'), 'all pending');
    await until(async () => (await body(pg)).includes('Agendado!'), 'success feedback "Agendado!"');
    await shot(pg, 'desktop-flow-unico-dias');
    await loc.unicoModoPeriodo(sec()).click();
    await loc.unicoFile(sec()).setInputFiles(png(STORY_PNG(32), 'u2.png')); await sleep(300);
    await loc.unicoData(sec()).fill(futureDay(10)); await loc.unicoHora(sec()).fill(safeTime()); await loc.unicoAte(sec()).fill(futureDay(11));
    await loc.unicoAgendar(sec()).click();
    const n5 = await until(async () => { const n = await novos(); return n.length === 5 ? n : null; }, '2 more posts for "por período"', 15000);
    const per = n5.filter((r) => !n3.some((x) => x.id === r.id));
    eq(per.map((r) => r.dia).sort().join(), [futureDay(10), futureDay(11)].join(), 'period days');
    await loc.unicoFile(sec()).setInputFiles(png(STORY_PNG(33), 'u3.png')); await sleep(300);
    await loc.unicoData(sec()).fill(futureDay(20)); await loc.unicoHora(sec()).fill(safeTime()); await loc.unicoAte(sec()).fill(futureDay(18));
    await loc.unicoAgendar(sec()).click(); await sleep(800);
    eq((await novos()).length, 5, 'invalid period must not create');
    await shot(pg, 'desktop-flow-unico-periodo');
    const grupo = n3[0].grupo_id;
    const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
    await loc.unicoCancelar(sec(), ddmm(futureDay(5))).click();
    await until(async () => (await novos()).length === 2, 'the 3-day group was cancelled (2 period posts remain)', 10000);
    assert((await novos()).every((r) => r.grupo_id !== grupo), 'cancelled group gone');
    assert((await rows('story_unico_posts')).some((r) => r.status === 'success'), 'published fixture rows untouched');
  });

  await flow('ajustes: dias fechados marcar e reabrir', async (pg) => {
    await go(pg, M.routes.ajustes(ACTIVE));
    const dia = futureDay(6); const motivo = 'Feriado e2e';
    await loc.diasFechadosAbrir(pg).click();
    await loc.diasFechadosData(pg).fill(dia); await loc.diasFechadosMotivo(pg).fill(motivo); await loc.diasFechadosMarcar(pg).click();
    const row = await until(async () => (await rows('dias_fechados')).find((d) => d.account_id === ACTIVE && d.dia === dia), 'dia_fechado row');
    eq(row.motivo, motivo, 'motivo');
    await until(async () => (await body(pg)).includes(motivo), 'motivo visible');
    await shot(pg, 'desktop-flow-dias-fechados');
    const chip = pg.locator('span').filter({ hasText: motivo }).last();
    await chip.getByLabel('Reabrir esse dia').click();
    await until(async () => !(await rows('dias_fechados')).some((d) => d.id === row.id), 'dia reaberto');
    assert((await rows('dias_fechados')).some((d) => d.account_id === ACTIVE), 'fixture dia fechado untouched');
  });

  await flow('gerar relatório (ajustes e /mais): modal -> página do relatório', async (pg) => {
    await go(pg, M.routes.ajustes(ACTIVE));
    await loc.gerarRelatorioBtn(pg).click();
    const dlg = loc.gerarRelatorioDialog(pg); await dlg.waitFor();
    await shot(pg, 'desktop-flow-relatorio-modal');
    await loc.gerarRelatorioSomenteStories(dlg).check();
    await loc.gerarRelatorioConfirmar(dlg).click();
    await pg.waitForURL(new RegExp(`/contas/${ACTIVE}/relatorio\\?mes=\\d{4}-\\d{2}&feed=0`), { timeout: 15000 });
    await until(async () => { const t = await body(pg); return t.includes('Baixar PDF') && /Relatório de/.test(t); }, 'relatório rendered');
    assert(!(await body(pg)).includes('Feed e Reels'), 'feed table must be absent with feed=0');
    await shot(pg, 'desktop-flow-relatorio');
    const href = await loc.relatorioBaixarPdf(pg).getAttribute('href');
    const r = await ctx.get(href.startsWith('http') ? href.replace(ctx.base, '') : href);
    assert(r.status === 200 && r.text.startsWith('%PDF'), `pdf download HTTP ${r.status}`);
    await loc.relatorioEnviarEmail(pg).click();
    await until(async () => (await body(pg)).includes(texts.relatorioEmailErro) || /e-mail|erro|falh/i.test(lastDialog(pg)), 'readable e-mail error');
    pg._errs = pg._errs.filter((e) => !/502|status of 5/.test(e));
    // second entry point: /mais lists a "Gerar relatório" per account
    await go(pg, M.routes.mais);
    await loc.maisGerarRelatorio(pg, active.name).click();
    await loc.gerarRelatorioDialog(pg).waitFor();
    await loc.gerarRelatorioConfirmar(loc.gerarRelatorioDialog(pg)).click();
    await pg.waitForURL(new RegExp(`/contas/${ACTIVE}/relatorio\\?mes=\\d{4}-\\d{2}`), { timeout: 15000 });
    await until(async () => (await body(pg)).includes('Baixar PDF'), 'relatório (via /mais) rendered');
  });

  await flow('cross-post Facebook: switches em ajustes (stories e feed/reels)', async (pg) => {
    const acc = async () => (await rows('accounts')).find((a) => a.id === ACTIVE);
    await go(pg, M.routes.ajustes(ACTIVE));
    for (const [label, col] of [[loc.fbStoriesLabel, 'cross_post_facebook_stories'], [loc.fbFeedLabel, 'cross_post_facebook']]) {
      const sw = () => loc.switchFb(pg, label);
      const before = (await acc())[col];
      eq(await loc.switchOn(sw()), before, `${label}: initial aria-checked matches DB`);
      await sw().click();
      await until(async () => (await acc())[col] === !before, `${col} flipped in DB`);
      await until(async () => (await loc.switchOn(sw())) === !before, 'switch shows new state');
      if (col === 'cross_post_facebook_stories') await shot(pg, 'desktop-flow-fb-stories');
      await sw().click();
      await until(async () => (await acc())[col] === before, `${col} restored`);
    }
    const b = (await acc()).cross_post_facebook;
    await loc.switchFb(pg, loc.fbFeedLabel).click();
    await until(async () => (await acc()).cross_post_facebook === !b, 'feed flag flipped again');
    await pg.reload({ waitUntil: 'networkidle' });
    eq(await loc.switchOn(loc.switchFb(pg, loc.fbFeedLabel)), !b, 'state after reload');
    await loc.switchFb(pg, loc.fbFeedLabel).click();
    await until(async () => (await acc()).cross_post_facebook === b, 'feed flag restored');
  });

  await flow('feed: "Novo post" (folha) agenda foto, legenda, collab, editar, excluir', async (pg) => {
    await go(pg, M.routes.feed(ACTIVE));
    const known = new Set((await rows('feed_posts')).map((p) => p.id));
    const CAP = 'Legenda e2e do post'; const day = futureDay(2); const hh = safeTime();
    await loc.pubNovoPost(pg).click(); await loc.pubSheet(pg).waitFor();
    await loc.pubFile(pg).setInputFiles(png(FEED_PNG(41), 'f.png'));
    await sleep(500);
    await loc.pubCaption(pg).fill(CAP);
    await loc.pubColaboradores(pg).fill('nao é usuário!!');
    await loc.pubAbrirData(pg).click(); await loc.pubDia(pg).fill(day); await loc.pubHorario(pg).fill(hh); await loc.pubDataOk(pg).click();
    await loc.pubAgendar(pg).click(); await sleep(800);
    eq((await rows('feed_posts')).filter((p) => !known.has(p.id)).length, 0, 'invalid collab must not create');
    assert((await body(pg)).includes(texts.colabInvalido), 'collab validation message not shown');
    assert(await loc.pubSheet(pg).isVisible(), 'sheet must stay open after a validation error');
    await shot(pg, 'desktop-flow-feed-erro-collab');
    await loc.pubColaboradores(pg).fill('@parceiro.teste');
    await loc.pubAgendar(pg).click();
    const post = await until(async () => (await rows('feed_posts')).find((p) => !known.has(p.id)), 'feed_post row', 20000);
    eq(post.caption, CAP, 'caption'); eq(post.media_type, 'IMAGE', 'media_type'); eq(post.status, 'pending', 'status');
    assert(JSON.stringify(post.colaboradores).includes('parceiro.teste'), 'colaboradores ' + JSON.stringify(post.colaboradores));
    assert(post.scheduled_at && new Date(post.scheduled_at) > new Date(), 'scheduled in the future');
    const pa = (await rows('feed_post_accounts')).filter((r) => r.feed_post_id === post.id);
    eq(pa.length, 1, 'one target account'); eq(pa[0].account_id, ACTIVE, 'target account');
    const pm = (await rows('feed_post_media')).filter((r) => r.feed_post_id === post.id);
    eq(pm.length, 1, 'one media'); assert(await ctx.storageHas('feed-media', pm[0].media_path), 'media in storage');
    // success modal, then the sheet closes
    await until(async () => lastDialog(pg).includes(texts.agendadaOk) || (await body(pg)).includes(texts.agendadaOk), 'success message', 8000);
    if (await loc.pubSucessoOk(pg).count()) { await shot(pg, 'desktop-flow-feed-sucesso'); await loc.pubSucessoOk(pg).click(); }
    await until(async () => !(await loc.pubSheet(pg).isVisible().catch(() => false)), 'sheet closed after scheduling', 8000);
    await go(pg, M.routes.feed(ACTIVE));
    await until(async () => (await body(pg)).includes(CAP), 'post listed after reload');
    const secAg = (await body(pg)).toLowerCase(); assert(secAg.indexOf('agendadas') < secAg.indexOf(CAP.toLowerCase()) && secAg.indexOf(CAP.toLowerCase()) < secAg.indexOf('precisam de atenção'), 'new post sits under "Agendadas"');
    await shot(pg, 'desktop-flow-feed-lista');
    const NEW = 'Legenda editada e2e';
    await loc.pubEditar(loc.pubCard(pg, CAP)).click();
    const form = loc.pubEditForm(pg); await loc.pubEditCaption(form).fill(NEW); await loc.pubEditSalvar(form).click();
    await until(async () => (await rows('feed_posts')).find((p) => p.id === post.id).caption === NEW, 'caption edited in DB');
    await until(async () => (await body(pg)).includes(NEW), 'edited caption shown');
    await loc.pubExcluir(loc.pubCard(pg, NEW)).click();
    await until(async () => !(await rows('feed_posts')).some((p) => p.id === post.id), 'post deleted');
    await until(async () => !(await body(pg)).includes(NEW), 'card gone');
    assert((await rows('feed_posts')).length >= 7, 'fixture posts untouched');
  });

  await flow('autofeed (feed/drive): salvar configuração', async (pg) => {
    await go(pg, M.routes.autofeed(ACTIVE));
    await loc.driveHorario(pg).fill('11:00');
    await loc.driveSalvar(pg).click();
    await until(async () => (await body(pg)).includes(texts.configSalva) || /salv/i.test(lastDialog(pg)) || /pasta|inv/i.test(await body(pg)), 'save feedback');
    await shot(pg, 'desktop-flow-autofeed');
  });

  await browser.close();
  const ign = Object.entries(ignored);
  if (ign.length) R.note('console messages ignored via ui-map.ignoreConsole', ign.map(([k, v]) => `${v}x ${k}`).join(' | '));
};
