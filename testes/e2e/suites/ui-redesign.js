'use strict';
// UI suite for the REDESIGN (Playwright, chromium). Same DB/storage verifications as suites/ui.js, new routes/controls. ALL routes / labels / locators come from the ui-map (default e2e/ui-map.js).
// Part 1 = smoke (every page x active+inactive account x mobile+desktop, screenshots). Part 2 = interactions with DB verification.
const fs = require('fs'), path = require('path');
const { assert, eq, includes, ACTIVE, INACTIVE, safeTime, futureDay, STORY_PNG, FEED_PNG, makePng } = require('../lib/common');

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
  const telas = Object.keys(viewports).filter((v) => !opts.tela || v === opts.tela); // --tela mobile|desktop
  if (group('smoke')) {
    for (const vp of telas) {
      const page = await newPage(vp);
      const loginPage = await newPage(vp, 'none');
      const overflow = [];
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
            const largura = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            if (largura > 1) overflow.push(`${sp.key}${tag}(+${largura}px)`);
            if (!acc.active && sp.key !== 'contas') assert(!/Application error|Internal Server Error|This page could not be found/.test(txt), 'error page rendered');
            noErrors(pg, sp.key);
          });
        }
      }
      await R.check(`smoke [${vp}]: nenhuma tela rola para o lado`, async () => eq(overflow, []));
      await page.close2(); await loginPage.close2();
    }
    if (telas.includes('desktop')) {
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
    }
    for (const vp of telas) {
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
    if (telas.includes('desktop')) {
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
  }

  // =====================================================================================================================
  // PART 2 — INTERACTIONS (each group starts from fresh fixtures, verifies the DB, ends with a clean-console check)
  // =====================================================================================================================
  // --parte 1/2, 2/2: divide os fluxos entre cópias do app que rodam ao mesmo tempo.
  const [parte, partes] = String(opts.parte || '1/1').split('/').map(Number);
  let nFluxo = 0;
  const flow = async (name, fn) => {
    if (!group(`flow: ${name}`)) return;
    if (nFluxo++ % partes !== parte - 1) return;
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
      const saida = (await (await fetch(`${ctx.supa}/__admin/log`)).json()).filter((l) => l.path.startsWith('/auth/v1/logout')).pop();
      eq(saida.path, '/auth/v1/logout?scope=local', 'sai só deste aparelho, sem derrubar os outros');
      await go(pg, '/contas'); await pg.waitForURL(/\/login/);   // session really gone
      pg._errs = pg._errs.filter((e) => !/status of 400/.test(e));
      noErrors(pg, 'login');
    } finally { await pg.close2(); }
  });

  await flow('duas etapas: ligar em Mais, entrar com o código, perder o celular e desligar', async () => {
    const { totp } = require('../fake-supabase/auth'), pg = await newPage('mobile', 'none'), ver = (t) => pg.getByText(t, { exact: true }).waitFor(), botao = (n) => pg.getByRole('button', { name: n, exact: true });
    const correio = path.join(__dirname, '..', 'logs', `guard-${new URL(ctx.base).port}.jsonl`), codigoDoEmail = () => /\n([A-Z2-9]{5}-[A-Z2-9]{5})\n/.exec(fs.readFileSync(correio, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.kind === 'email' && /entrar/.test(l.url)).pop().texto)[1];
    const senha = async () => { await loc.loginEmail(pg).fill(M.credentials.email); await loc.loginPassword(pg).fill(M.credentials.password); await loc.loginSubmit(pg).click(); };
    const sair = async () => { await go(pg, M.routes.mais); await loc.maisSair(pg).click(); await pg.waitForURL(/\/login/); };
    const cadastrar = async (passo) => { await pg.getByText('Verificação em duas etapas').first().click(); await botao('Começar').click(); const link = pg.getByRole('link', { name: 'Abrir no app Senhas' }); await link.waitFor(); if (passo) await passo(); return new URL(await link.getAttribute('href')).searchParams.get('secret'); };
    const digita = (campo, codigo) => pg.locator(campo).pressSequentially(codigo); // com 6 números vai sozinho, sem tocar no botão
    try {
      await go(pg, M.routes.login); await senha(); await pg.waitForURL(/\/hoje/); await go(pg, M.routes.mais); await ver('Desligada');
      let chave = await cadastrar(async () => { assert(!(await pg.getByAltText('QR code para o app autenticador').isVisible()), 'QR code no celular'); await digita('#codigo-2fa', '000000'); await pg.getByText('Código errado ou vencido').waitFor(); await shot(pg, 'mobile-flow-duas-etapas-ligar'); });
      await digita('#codigo-2fa', totp(chave)); await pg.getByText('Pronto, está ligada.').waitFor(); await botao('Entendi').click(); await ver('Ligada');
      await sair(); await senha(); await pg.locator('#codigo').waitFor(); await go(pg, '/contas'); await pg.waitForURL(/\/login/); await pg.locator('#codigo').waitFor(); // só com a senha não entra, e recarregar continua no código
      await digita('#codigo', '000000'); await pg.getByText('Código errado ou vencido').waitFor(); await shot(pg, 'mobile-flow-duas-etapas-codigo'); await digita('#codigo', totp(chave)); await pg.waitForURL(/\/hoje/);
      await sair(); await senha(); await botao('Perdi o acesso ao código').click(); await botao('Mandar o código por e-mail').click(); await pg.locator('#codigo-email').fill('AAAAA-AAAAA'); await loc.loginSubmit(pg).click(); await pg.getByText('Confira o e-mail').waitFor();
      await pg.locator('#codigo-email').fill(codigoDoEmail()); await loc.loginSubmit(pg).click(); await pg.waitForURL(/\/hoje/); await go(pg, M.routes.mais); await ver('Desligada');
      chave = await cadastrar(); await digita('#codigo-2fa', totp(chave)); await botao('Entendi').click(); await ver('Ligada');
      await pg.getByText('Verificação em duas etapas').first().click(); await botao('Desligar').click(); await botao('Cancelar').click(); await botao('Desligar').click(); await botao('Sim, desligar').click(); await botao('Começar').waitFor(); await botao('Fechar').click(); await ver('Desligada');
      await sair(); await senha(); await pg.waitForURL(/\/hoje/); pg._errs = pg._errs.filter((e) => !/status of (400|422)/.test(e)); noErrors(pg, 'duas etapas');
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
    // categoria nova já abre sozinha, com a galeria à mão
    eq(await loc.categoriaAbrir(card).getAttribute('aria-expanded'), 'true', 'new category starts open');
    await until(async () => (await card.innerText()).includes(loc.galeriaTexto), 'gallery open');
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
    // linha fechada: miniaturas, sem "Apagar" à vista; tocar abre e mostra as artes
    const seeded = () => loc.categoriaCard(pg, 'Promoções da semana');
    eq(await loc.categoriaAbrir(seeded()).getAttribute('aria-expanded'), 'false', 'seeded category starts closed');
    eq(await loc.categoriaApagar(seeded()).count(), 0, 'no delete button on a closed row');
    eq(await loc.categoriaThumbs(seeded()).count(), 3, '3 previews on the closed row');
    await loc.categoriaAbrir(seeded()).click();
    await until(async () => (await loc.categoriaItemRemover(seeded()).count()) === 5, '5 seeded thumbs');
    await until(async () => seeded().locator('img').evaluateAll((l) => l.every((i) => i.complete && i.naturalWidth > 0)), 'every thumbnail loads');
    await loc.categoriaAbrir(seeded()).click();
    await until(async () => (await loc.categoriaApagar(seeded()).count()) === 0, 'row closes again');
  });

  await flow('story engine: renomear, período e abrir direto pelo link', async (pg) => {
    const id = 'a4000000-0000-4000-8000-000000000001';
    const cat = async () => (await rows('story_ciclo_categoria')).find((c) => c.id === id);
    await go(pg, `${M.routes.storyEngine(ACTIVE)}?abrir=${id}`);
    let card = loc.categoriaCard(pg, 'Promoções da semana');
    eq(await loc.categoriaAbrir(card).getAttribute('aria-expanded'), 'true', '?abrir= opens the category');
    await card.getByRole('button', { name: 'Renomear' }).click();
    await card.getByLabel('Nome da categoria').fill('Promoções do mês');
    await card.getByRole('button', { name: 'Salvar', exact: true }).click();
    await until(async () => (await cat()).nome === 'Promoções do mês', 'renamed in DB');
    card = loc.categoriaCard(pg, 'Promoções do mês'); await card.waitFor();
    await card.getByRole('button', { name: /Definir/ }).click();
    const datas = card.locator('input[type=date]');
    await datas.nth(0).fill(futureDay(1)); await datas.nth(1).fill(futureDay(9));
    await card.getByRole('button', { name: 'Salvar', exact: true }).click();
    await until(async () => { const c = await cat(); return c.valida_de === futureDay(1) && c.valida_ate === futureDay(9); }, 'period saved');
    await card.getByRole('button', { name: 'Alterar' }).click();
    await card.getByRole('button', { name: /Tirar período/ }).click();
    await until(async () => { const c = await cat(); return !c.valida_de && !c.valida_ate; }, 'period removed');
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
    assert(!(await body(pg)).includes('Novo agendamento'), 'Datas especiais must not be on the weekly page');
    eq(await pg.locator('[data-linha-nova]').count(), 0, 'no empty rows before tapping Adicionar');
    const sec = () => loc.diaSection(pg, 'Quarta-feira');
    const nBefore = (await rows('schedule_slots')).filter((s) => s.account_id === ACTIVE).length;
    await loc.addHorarioBtn(sec()).click();
    await until(async () => (await loc.novaLinhas(sec()).count()) === 1, 'one new row');
    await loc.addHorarioBtn(sec()).click();
    await until(async () => (await loc.novaLinhas(sec()).count()) === 2, 'two new rows');
    await loc.novaLinhas(sec()).last().getByRole('button', { name: 'Cancelar' }).click();
    await until(async () => (await loc.novaLinhas(sec()).count()) === 1, 'cancel drops the row');
    const t = safeTime();
    const linha = loc.novaLinhas(sec()).first();
    await loc.linhaTime(linha).fill(t);
    await loc.linhaFile(linha).setInputFiles(png(STORY_PNG(21), 's.png'));
    await loc.linhaSalvar(loc.novaLinhas(sec()).first()).click();
    const slot = await until(async () => (await rows('schedule_slots')).find((s) => s.account_id === ACTIVE && String(s.time_of_day).startsWith(t)), 'slot row', 15000);
    assert(await ctx.storageHas('story-media', slot.media_path), 'slot media missing in storage');
    eq((await rows('schedule_slots')).filter((s) => s.account_id === ACTIVE).length, nBefore + 1, 'slot count');
    const row = loc.slotLinha(pg, slot.id); await row.waitFor();
    eq(await loc.linhaTime(row).inputValue(), t, 'saved row shows its time');
    eq(await loc.novaLinhas(sec()).count(), 0, 'the new row became a saved row');
    await until(async () => row.locator('img').evaluate((i) => i.complete && i.naturalWidth > 0), 'thumbnail loads');
    await shot(pg, 'desktop-flow-grade-slot');
    // horário: salva sozinho ao sair do campo
    const outra = t.slice(0, 3) + (t.slice(3) === '15' ? '20' : '15');
    await loc.linhaTime(row).fill(outra); await loc.linhaTime(row).blur();
    await until(async () => String((await rows('schedule_slots')).find((s) => s.id === slot.id).time_of_day).startsWith(outra), 'new time saved');
    await until(async () => (await row.innerText()).includes('Horário salvo.'), 'saved feedback');
    // trocar a arte
    await loc.linhaFile(row).setInputFiles(png(STORY_PNG(22), 's2.png'));
    await until(async () => (await rows('schedule_slots')).find((s) => s.id === slot.id).media_path !== slot.media_path, 'media replaced', 15000);
    assert(!(await ctx.storageHas('story-media', slot.media_path)), 'old media removed from storage');
    await row.getByRole('button', { name: 'Remover', exact: true }).click();
    await until(async () => !(await rows('schedule_slots')).some((s) => s.id === slot.id), 'slot removed');
    await until(async () => (await loc.slotLinha(pg, slot.id).count()) === 0, 'row gone');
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
    eq(await loc.unicoData(sec()).inputValue(), '', 'the form starts over after scheduling');
    await shot(pg, 'desktop-flow-unico-dias');
    await loc.unicoModoPeriodo(sec()).click();
    await loc.unicoFile(sec()).setInputFiles(png(STORY_PNG(32), 'u2.png')); await sleep(300);
    await loc.unicoData(sec()).fill(futureDay(10)); await loc.unicoHora(sec()).fill(safeTime()); await loc.unicoAte(sec()).fill(futureDay(11));
    await loc.unicoAgendar(sec()).click();
    const n5 = await until(async () => { const n = await novos(); return n.length === 5 ? n : null; }, '2 more posts for "por período"', 15000);
    const per = n5.filter((r) => !n3.some((x) => x.id === r.id));
    eq(per.map((r) => r.dia).sort().join(), [futureDay(10), futureDay(11)].join(), 'period days');
    await loc.unicoCartao(pg, per[0].grupo_id).waitFor();
    await loc.unicoModoPeriodo(sec()).click();
    await loc.unicoFile(sec()).setInputFiles(png(STORY_PNG(33), 'u3.png')); await sleep(300);
    await loc.unicoData(sec()).fill(futureDay(20)); await loc.unicoHora(sec()).fill(safeTime()); await loc.unicoAte(sec()).fill(futureDay(18));
    await loc.unicoAgendar(sec()).click(); await sleep(800);
    eq((await novos()).length, 5, 'invalid period must not create');
    await shot(pg, 'desktop-flow-unico-periodo');
    const grupo = n3[0].grupo_id;
    await loc.unicoEditar(loc.unicoCartao(pg, grupo)).click();
    await loc.unicoCancelar(loc.unicoFolha(pg)).click();
    await until(async () => (await novos()).length === 2, 'the 3-day group was cancelled (2 period posts remain)', 10000);
    await until(async () => (await loc.unicoCartao(pg, grupo).count()) === 0, 'card gone');
    assert((await novos()).every((r) => r.grupo_id !== grupo), 'cancelled group gone');
    assert((await rows('story_unico_posts')).some((r) => r.status === 'success'), 'published fixture rows untouched');
  });

  await flow('datas especiais: editar horário, período, arte, tirar um dia e repetido', async (pg) => {
    const grupo = 'a9000000-0000-4000-8000-000000000001'; // conta 1, 3 dias às 10:00
    const linhas = async () => (await rows('story_unico_posts')).filter((r) => r.grupo_id === grupo).sort((a, b) => a.dia.localeCompare(b.dia));
    const horaSP = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
    await go(pg, M.routes.datas(ACTIVE));
    const cartao = () => loc.unicoCartao(pg, grupo); const folha = loc.unicoFolha(pg);
    const abrir = async () => { await loc.unicoEditar(cartao()).click(); await folha.waitFor(); };
    const antes = await linhas(); eq(antes.length, 3, 'fixture has 3 days');

    await abrir();
    assert(await loc.unicoSalvar(folha).isDisabled(), 'nothing to save yet');
    await folha.getByLabel('Horário').fill('11:35');
    await shot(pg, 'desktop-flow-unico-editar');
    await loc.unicoSalvar(folha).click(); await folha.waitFor({ state: 'hidden' });
    eq((await linhas()).map((l) => horaSP(l.scheduled_at)).join(), '11:35,11:35,11:35', 'new time on every pending day');
    await until(async () => (await body(pg)).includes('Alterações salvas.') && (await cartao().innerText()).includes('11:35 · 3 dias'), 'card shows the new time');

    // período: tira o primeiro dia e acrescenta dois no fim
    const [d1, d2, d3] = antes.map((l) => l.dia);
    const mais = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    await abrir();
    await folha.getByLabel('Primeiro dia').fill(d2); await folha.getByLabel('Último dia').fill(mais(d3, 2));
    await loc.unicoSalvar(folha).click(); await folha.waitFor({ state: 'hidden' });
    eq((await linhas()).map((l) => l.dia).join(), [d2, d3, mais(d3, 1), mais(d3, 2)].join(), 'days follow the new period');
    assert((await linhas()).every((l) => l.media_path === antes[0].media_path && horaSP(l.scheduled_at) === '11:35'), 'new days copy the art and the time');
    assert(!(await linhas()).some((l) => l.dia === d1), 'first day dropped');

    // tirar só um dia
    await abrir();
    const ddmm = `${mais(d3, 1).slice(8, 10)}/${mais(d3, 1).slice(5, 7)}`;
    await folha.getByRole('button', { name: new RegExp(`${ddmm} ×$`) }).click(); await folha.waitFor({ state: 'hidden' });
    eq((await linhas()).map((l) => l.dia).join(), [d2, d3, mais(d3, 2)].join(), 'only that day is gone');

    // trocar a arte apaga a antiga e mostra a nova
    const velha = antes[0].media_path; assert(await ctx.storageHas('story-media', velha), 'old art exists before');
    await abrir();
    await folha.locator('input[type=file]').setInputFiles(png(STORY_PNG(77), 'nova.png'));
    await loc.unicoSalvar(folha).click(); await folha.waitFor({ state: 'hidden', timeout: 15000 });
    const novas = await linhas(); eq(new Set(novas.map((l) => l.media_path)).size, 1, 'every day has the same new art');
    assert(novas[0].media_path !== velha && (await ctx.storageHas('story-media', novas[0].media_path)), 'new art stored');
    assert(!(await ctx.storageHas('story-media', velha)), 'old art removed');
    await until(async () => cartao().locator('img').evaluate((i) => i.complete && i.naturalWidth > 0), 'new thumbnail loads');

    // mesmo dia e horário de outro agendamento: pergunta antes
    const sec = loc.unicoSection(pg);
    await loc.unicoFile(sec).setInputFiles(png(STORY_PNG(78), 'rep.png'));
    await loc.unicoData(sec).fill(d2); await loc.unicoHora(sec).fill('11:35'); await loc.unicoAgendar(sec).click();
    await until(async () => lastDialog(pg).includes('Já existe outro Story'), 'asks before scheduling twice', 15000);
    await until(async () => (await rows('story_unico_posts')).filter((r) => r.account_id === ACTIVE && r.dia === d2 && horaSP(r.scheduled_at) === '11:35').length === 2, 'confirmed: scheduled anyway');
    pg._errs = pg._errs.filter((e) => !/status of 409/.test(e)); // a recusa é esperada
  });

  await flow('trocar de conta tocando no nome (mantém a área)', async (pg) => {
    const outra = A.find((a) => a.name === 'Stop Bike Oficina');
    await go(pg, M.routes.feed(ACTIVE));
    await loc.trocarConta(pg).click();
    const folha = loc.trocarContaFolha(pg); await folha.waitFor();
    const nomes = await folha.getByRole('listitem').allInnerTexts();
    eq(nomes.length, A.length, 'every account is listed');
    assert(nomes[nomes.length - 1].includes('Pausada'), 'paused accounts come last');
    await shot(pg, 'desktop-flow-trocar-conta');
    await folha.getByRole('button', { name: new RegExp(outra.name) }).click();
    await pg.waitForURL(new RegExp(`/contas/${outra.id}/feed$`));
    await folha.waitFor({ state: 'hidden' });
    await until(async () => (await loc.trocarConta(pg).innerText()).includes(outra.name), 'header shows the other account');
    // na mesma conta só fecha
    await loc.trocarConta(pg).click(); await folha.waitFor();
    await folha.getByRole('button', { name: new RegExp(outra.name) }).click(); await folha.waitFor({ state: 'hidden' });
    assert(new RegExp(`/contas/${outra.id}/feed$`).test(pg.url()), 'stays on the same page');
  });

  await flow('hoje: arte de cada publicação, erro em português e atalho pro conserto', async (pg) => {
    await go(pg, M.routes.hoje);
    await pg.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
    await until(async () => pg.locator('main img').evaluateAll((l) => l.length > 3 && l.every((i) => i.complete && i.naturalWidth > 0)), 'every picture on Hoje loads');
    const aviso = pg.locator('section').filter({ has: pg.getByRole('heading', { name: 'Precisa de você' }) });
    const t = await aviso.innerText();
    assert(/A conexão com o Instagram caiu|O Instagram não aceitou o arquivo|O Instagram recusou|Passou muito do horário|O Instagram não respondeu/.test(t), 'problem explained in Portuguese: ' + t.slice(0, 300));
    // cada botão de conserto leva a uma tela que existe e que mostra o item apontado
    const links = await aviso.getByRole('link').evaluateAll((l) => l.map((a) => a.getAttribute('href')).filter((h) => h.startsWith('/')));
    assert(links.length > 0, 'at least one shortcut');
    for (const href of links) {
      await go(pg, href);
      const alvo = href.split('#')[1];
      if (alvo) await until(async () => (await pg.locator(`[id="${alvo}"]`).count()) === 1, `target of ${href}`);
    }
    const linha = await (async () => { await go(pg, M.routes.hoje); return pg.locator('main a[href*="/contas/"]').evaluateAll((l) => [...new Set(l.map((a) => a.getAttribute('href')))]); })();
    assert(linha.length > 2, 'items link to their screens');
    // reconectar: popup de confirmação antes de agir
    const rec = aviso.getByRole('button', { name: 'Reconectar' });
    if (await rec.count()) {
      await rec.first().click(); const dlg = pg.getByRole('dialog', { name: /^Reconectar .+\?$/ }); await dlg.waitFor();
      await dlg.getByRole('button', { name: 'Confirmar e reconectar' }).click();
      await until(async () => (await dlg.innerText()).includes(texts.erroReconectar), 'readable reconnect error');
      pg._errs = pg._errs.filter((e) => !/\/reconectar/.test(e));
    }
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
    const cenario = (c) => fs.writeFileSync(path.join(__dirname, '..', 'logs', `cenario-${new URL(ctx.base).port}.jsonl`), JSON.stringify(c)); // ver guard.js
    cenario({ emailFora: true });
    try { await loc.relatorioEnviarEmail(pg).click(); await until(async () => (await body(pg)).includes(texts.relatorioEmailErro), 'readable e-mail error'); } finally { cenario({}); }
    pg._errs = pg._errs.filter((e) => !/502|status of 5/.test(e));
    await loc.relatorioEnviarEmail(pg).click(); await until(async () => (await body(pg)).includes('Enviado pro seu e-mail.'), 'e-mail enviado');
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

  await flow('feed: editar post de duas contas mantém as duas', async (pg) => {
    const post = 'b1000000-0000-4000-8000-000000000002';
    const contasDo = async () => (await rows('feed_post_accounts')).filter((r) => r.feed_post_id === post).map((r) => r.account_id).sort();
    const antes = await contasDo(); eq(antes.length, 2, 'fixture post has two accounts');
    const nomes = A.filter((a) => antes.includes(a.id)).map((a) => a.name.trim());
    await go(pg, M.routes.feed(ACTIVE));
    const cartao = pg.locator(`#post-${post}`);
    const texto = await cartao.innerText(); for (const n of nomes) assert(texto.includes(n), `card should list ${n}: ${texto}`);
    await until(async () => cartao.locator('img').evaluate((i) => i.complete && i.naturalWidth > 0), 'thumbnail loads');
    await loc.pubEditar(cartao).click();
    const form = loc.pubEditForm(pg);
    for (const n of nomes) assert(await loc.pubContaCheckbox(form, n).isChecked(), `${n} should start checked`);
    await loc.pubEditCaption(form).fill('Só mudei a legenda'); await loc.pubEditSalvar(form).click();
    await until(async () => (await rows('feed_posts')).find((p) => p.id === post).caption === 'Só mudei a legenda', 'caption saved');
    eq(await contasDo(), antes, 'both accounts are still there');
  });

  // Fotos de tamanhos diferentes: dá para saber qual é qual depois de enviadas.
  const foto = (n) => png(makePng(96 * n, 120 * n, n), `foto-${n}.png`);
  const larguras = (pg, urls) => pg.evaluate((l) => Promise.all(l.map(async (u) => { const i = new Image(); i.src = u; await i.decode(); return i.naturalWidth; })), urls);
  const midiasDe = async (id) => (await rows('feed_post_media')).filter((m) => m.feed_post_id === id).sort((a, b) => a.position - b.position);

  await flow('feed: ordem do carrossel, trocar, tirar, prévia, contador e rascunho', async (pg) => {
    await go(pg, M.routes.feed(ACTIVE)); const known = new Set((await rows('feed_posts')).map((p) => p.id));
    await loc.pubNovoPost(pg).click(); const s = loc.pubSheet(pg); await s.waitFor();
    const thumbs = s.getByRole('button', { name: /^(Foto|Vídeo) \d+ de \d+$/ }), antes = s.getByRole('button', { name: 'Mover para antes' }), depois = s.getByRole('button', { name: 'Mover para depois' });
    await loc.pubFile(pg).setInputFiles([foto(1), foto(2), foto(3)]);
    await until(async () => (await thumbs.count()) === 3 && (await s.innerText()).includes('Carrossel (3 itens)'), '3 thumbnails');
    await until(async () => thumbs.locator('img').evaluateAll((l) => l.length === 3 && l.every((i) => i.complete && i.naturalWidth > 0)), 'thumbnails drawn');
    // 1 2 3 -> 3 1 2
    await thumbs.nth(2).click(); assert(await depois.isDisabled(), 'last one cannot move further'); await antes.click(); await antes.click(); assert(await antes.isDisabled(), 'first one cannot move back');
    // tira a do meio (1) -> 3 2; acrescenta 4 -> 3 2 4; troca a 2 pela 5 -> 3 5 4
    await thumbs.nth(1).click(); await s.getByRole('button', { name: 'Tirar' }).click(); await until(async () => (await thumbs.count()) === 2, 'one removed');
    await s.locator('label', { hasText: 'Mais' }).locator('input[type=file]').setInputFiles([foto(4)]); await until(async () => (await thumbs.count()) === 3, 'one added');
    await thumbs.nth(1).click(); await s.locator('label', { hasText: 'Trocar' }).locator('input[type=file]').setInputFiles([foto(5)]); await sleep(300); eq(await thumbs.count(), 3, 'swap keeps the count');
    // prévia: legenda, setas e a foto escolhida
    const LONGA = 'Legenda da prévia ' + 'bem comprida '.repeat(15); await loc.pubCaption(pg).fill(LONGA);
    await s.getByRole('button', { name: 'Ver prévia' }).click(); await until(async () => (await s.innerText()).includes('2/3'), 'preview follows the chosen photo');
    await s.getByRole('button', { name: 'Próximo item' }).click(); await until(async () => (await s.innerText()).includes('3/3'), 'next item'); assert((await s.getByRole('button', { name: 'Próximo item' }).count()) === 0, 'no next on the last');
    await until(async () => s.locator('img').evaluateAll((l) => l.every((i) => i.complete && i.naturalWidth > 0)), 'preview picture loads');
    await s.getByRole('button', { name: 'mais', exact: true }).click(); await until(async () => (await s.getByRole('button', { name: 'mais', exact: true }).count()) === 0, 'full caption'); await shot(pg, 'desktop-flow-feed-previa');
    await s.getByRole('button', { name: 'Esconder prévia' }).click();
    // contador: 2.201 letras avisa e não envia nada
    await loc.pubCaption(pg).fill('a'.repeat(2201)); assert((await s.innerText()).includes('2.201/2.200'), 'counter'); const arquivos = (await rows('feed_posts')).length;
    await loc.pubAbrirData(pg).click(); await loc.pubDia(pg).fill(futureDay(2)); await loc.pubHorario(pg).fill(safeTime()); await loc.pubDataOk(pg).click();
    await loc.pubAgendar(pg).click(); await until(async () => /2\.200/.test(await s.getByRole('alert').innerText()), 'caption too long message'); eq((await rows('feed_posts')).length, arquivos, 'nothing created');
    // rascunho: fecha o app no meio e o texto volta; as fotos não
    const TEXTO = 'Rascunho e2e 🎄'; await loc.pubCaption(pg).fill(TEXTO); await sleep(700); await go(pg, M.routes.feed(ACTIVE)); await loc.pubNovoPost(pg).click(); await s.waitFor();
    eq(await loc.pubCaption(pg).inputValue(), TEXTO, 'draft is back'); assert((await s.innerText()).includes('Recuperei o que você tinha escrito'), 'draft notice'); eq(await thumbs.count(), 0, 'photos are not kept'); await shot(pg, 'desktop-flow-feed-rascunho');
    // outra conta não enxerga o rascunho desta
    await go(pg, M.routes.feed(A.find((a) => a.active && a.id !== ACTIVE).id)); await loc.pubNovoPost(pg).click(); await s.waitFor(); eq(await loc.pubCaption(pg).inputValue(), '', 'draft is per account');
    await go(pg, M.routes.feed(ACTIVE)); await loc.pubNovoPost(pg).click(); await s.waitFor();
    // envia e confere a ordem guardada (a data também voltou com o rascunho)
    await loc.pubFile(pg).setInputFiles([foto(1), foto(2)]); await until(async () => (await thumbs.count()) === 2, 'two thumbnails'); await thumbs.nth(1).click(); await antes.click(); await loc.pubAgendar(pg).click();
    const post = await until(async () => (await rows('feed_posts')).find((p) => !known.has(p.id)), 'feed_post row', 20000); eq([post.caption, post.media_type], [TEXTO, 'CAROUSEL']); eq(await larguras(pg, (await midiasDe(post.id)).map((m) => m.media_url)), [192, 96], 'order kept');
    await loc.pubSucessoOk(pg).click(); await sleep(600); await go(pg, M.routes.feed(ACTIVE)); await loc.pubNovoPost(pg).click(); await s.waitFor(); eq(await loc.pubCaption(pg).inputValue(), '', 'draft gone after posting');
    // Descartar
    await loc.pubCaption(pg).fill('joga fora'); await sleep(700); await go(pg, M.routes.feed(ACTIVE)); await loc.pubNovoPost(pg).click(); await s.getByRole('button', { name: 'Descartar' }).click(); eq(await loc.pubCaption(pg).inputValue(), '', 'discarded'); await sleep(700);
    await go(pg, M.routes.feed(ACTIVE)); await loc.pubNovoPost(pg).click(); await s.waitFor(); eq(await loc.pubCaption(pg).inputValue(), '', 'still discarded');
  });

  await flow('feed: trocar a ordem e a foto de um post já agendado', async (pg) => {
    const id = 'b1000000-0000-4000-8000-000000000002', antes = await midiasDe(id); eq(antes.length, 3, 'fixture carousel');
    await go(pg, M.routes.feed(ACTIVE)); await loc.pubEditar(pg.locator(`#post-${id}`)).click(); const f = loc.pubEditForm(pg); await f.waitFor();
    const thumbs = f.getByRole('button', { name: /^(Foto|Vídeo) \d+ de \d+$/ }); eq(await thumbs.count(), 3); await until(async () => thumbs.locator('img').evaluateAll((l) => l.length === 3 && l.every((i) => i.complete && i.naturalWidth > 0)), 'saved thumbnails load');
    await thumbs.nth(2).click(); await f.getByRole('button', { name: 'Mover para antes' }).click(); await thumbs.nth(0).click(); await f.locator('label', { hasText: 'Trocar' }).locator('input[type=file]').setInputFiles([foto(4)]); await sleep(400); await shot(pg, 'desktop-flow-feed-editar-fotos');
    await loc.pubEditSalvar(f).click(); await f.waitFor({ state: 'hidden' }); const depois = await midiasDe(id); eq(depois.map((m) => m.id === antes[2].id ? 'c' : m.id === antes[1].id ? 'b' : 'nova'), ['nova', 'c', 'b']); eq((await larguras(pg, [depois[0].media_url]))[0], 384);
    assert(!(await ctx.storageHas('feed-media', antes[0].media_path)), 'replaced file is gone'); await until(async () => pg.locator(`#post-${id} img`).evaluate((i, novo) => i.src.includes(novo) && i.complete && i.naturalWidth > 0, depois[0].id), 'card shows the new cover');
  });

  await flow('feed e hoje: post com erro troca a arte, tenta de novo e avisa quando parou no meio', async (pg) => {
    const id = 'b1000000-0000-4000-8000-000000000006', dest = async () => (await rows('feed_post_accounts')).find((r) => r.feed_post_id === id), st = async () => (await rows('feed_posts')).find((p) => p.id === id);
    // Hoje -> "Trocar a arte" já abre a edição do post certo
    await go(pg, M.routes.hoje); const trocar = pg.locator(`a[href*="editar=${id}"]`); eq(await trocar.innerText(), 'Trocar a arte'); await trocar.click(); const f = loc.pubEditForm(pg); await f.waitFor();
    await loc.pubEditSalvar(f).click(); await until(async () => (await f.getByRole('alert').count()) === 1, 'asks when it goes out'); eq((await st()).status, 'error', 'nothing changed');
    const velha = (await midiasDe(id))[0]; await f.locator('label', { hasText: 'Trocar' }).locator('input[type=file]').setInputFiles([foto(3)]); await f.getByRole('checkbox', { name: /Publicar agora/ }).check(); await loc.pubEditSalvar(f).click(); await f.waitFor({ state: 'hidden' });
    eq([(await st()).status, (await dest()).status, (await dest()).tentativas, (await dest()).error_message], ['pending', 'pending', 0, null]); assert(Math.abs(Date.parse((await st()).scheduled_at) - Date.now()) < 60000, 'goes out now'); eq((await larguras(pg, [(await midiasDe(id))[0].media_url]))[0], 288); assert(!(await ctx.storageHas('feed-media', velha.media_path)), 'old file is gone');
    // parou no meio: o popup manda conferir antes; cancelar não faz nada
    const erra = async (motivo) => { await ctx.set('feed_posts', { id, patch: { status: 'error' } }); await ctx.set('feed_post_accounts', { id: (await dest()).id, patch: { status: 'error', tentativas: 3, error_message: motivo } }); };
    await erra('A execução travou no meio da publicação.'); await go(pg, M.routes.feed(ACTIVE)); const card = pg.locator(`#post-${id}`), dlg = pg.getByRole('dialog', { name: 'Publicar de novo?' });
    await card.getByRole('button', { name: 'Tentar de novo' }).click(); await dlg.waitFor(); assert(/Confira no Instagram antes/.test(await dlg.innerText()), 'warns it may be live'); await shot(pg, 'desktop-flow-feed-tentar'); await dlg.getByRole('button', { name: 'Cancelar' }).click(); await dlg.waitFor({ state: 'hidden' }); eq((await st()).status, 'error', 'cancel changes nothing');
    await card.getByRole('button', { name: 'Tentar de novo' }).click(); await dlg.getByRole('button', { name: 'Não saiu, publicar' }).click(); await until(async () => /Voltou para a fila/.test(await dlg.innerText()), 'success text'); eq([(await st()).status, (await dest()).status], ['pending', 'pending']); await dlg.getByRole('button', { name: 'OK' }).click(); await dlg.waitFor({ state: 'hidden' }); await until(async () => /Agendado/.test(await card.innerText()), 'card moved to scheduled');
    // na Hoje, instabilidade: o botão resolve ali mesmo e o aviso some
    await erra('An unexpected error has occurred. Please retry your request later.'); await go(pg, M.routes.hoje); const aviso = pg.locator('section').filter({ has: pg.getByRole('heading', { name: 'Precisa de você' }) }).locator('li', { has: pg.locator(`a[href*="${id}"]`) });
    await aviso.getByRole('button', { name: 'Tentar de novo' }).click(); await dlg.getByRole('button', { name: 'Publicar de novo' }).click(); await until(async () => /Voltou para a fila/.test(await dlg.innerText()), 'success text on Hoje'); await dlg.getByRole('button', { name: 'OK' }).click(); await until(async () => (await aviso.count()) === 0, 'warning gone'); eq((await st()).status, 'pending');
  });

  await flow('hoje, contas e ajustes: conexão que caiu na conferência diária e publicações paradas', async (pg) => {
    const alvo = A.find((a) => a.active && a.id !== ACTIVE); await ctx.set('accounts', { id: alvo.id, patch: { conexao_erro: 'Error validating access token: Session has expired', conexao_verificada_em: new Date().toISOString() } });
    await go(pg, M.routes.hoje); const aviso = pg.locator('section').filter({ has: pg.getByRole('heading', { name: 'Precisa de você' }) }), item = aviso.locator('li', { hasText: 'Vi na conferência diária' }); eq(await item.count(), 1); assert((await item.innerText()).includes(alvo.name.trim()), 'names the account'); assert(!(await body(pg)).includes('As publicações estão paradas'), 'nothing stopped');
    await item.getByRole('button', { name: 'Reconectar' }).click(); await pg.getByRole('dialog', { name: /^Reconectar .+\?$/ }).waitFor(); await shot(pg, 'desktop-flow-conexao-caiu');
    await go(pg, M.routes.contas); assert((await loc.contaLink(pg, alvo.name).first().innerText()).includes('Reconectar'), 'pill on the accounts list'); await go(pg, `/contas/${alvo.id}/ajustes`); assert((await body(pg)).includes('A conexão caiu'), 'warning in Ajustes');
    await ctx.set('accounts', { id: alvo.id, patch: { conexao_erro: null } }); await go(pg, `/contas/${alvo.id}/ajustes`); assert(/Conferida em \d\d\/\d\d às \d\d:\d\d: tudo certo/.test(await body(pg)), 'last check in Ajustes');
    await ctx.set('motor_saude', { row: { motor: 'rodada: publicar-tudo', atualizado_em: new Date(Date.now() - 40 * 60000).toISOString() } }); await go(pg, M.routes.hoje); assert(/As publicações estão paradas desde \d\d\/\d\d às \d\d:\d\d\./.test(await body(pg)), 'stopped banner'); assert(!(await body(pg)).includes('Vi na conferência diária'), 'connection warning gone'); await shot(pg, 'desktop-flow-paradas');
  });

  await flow('datas especiais e hoje: tentar de novo um dia que deu erro', async (pg) => {
    const linha = (await rows('story_unico_posts')).find((r) => r.status === 'error' && r.account_id === ACTIVE && r.media_url); const st = async () => (await rows('story_unico_posts')).find((r) => r.id === linha.id), dlg = pg.getByRole('dialog', { name: 'Publicar de novo?' });
    await go(pg, `/contas/${ACTIVE}/stories/datas`); const cartao = pg.locator(`#grupo-${linha.grupo_id}`); await cartao.getByRole('button', { name: 'Tentar de novo' }).click(); await dlg.getByRole('button', { name: 'Publicar de novo' }).click(); await until(async () => /Voltou para a fila/.test(await dlg.innerText()), 'success text'); await dlg.getByRole('button', { name: 'OK' }).click(); await until(async () => (await cartao.getByRole('button', { name: 'Tentar de novo' }).count()) === 0, 'no longer an error'); eq([(await st()).status, (await st()).error_message, (await st()).tentativas], ['pending', null, 0]);
    // conta pausada: explica e não muda nada
    await ctx.set('story_unico_posts', { id: linha.id, patch: { status: 'error', error_message: 'Falha de teste ao publicar' } }); await go(pg, M.routes.hoje); const aviso = pg.locator('section').filter({ has: pg.getByRole('heading', { name: 'Precisa de você' }) }).locator('li', { has: pg.locator(`a[href*="${linha.grupo_id}"]`) }); await ctx.set('accounts', { id: ACTIVE, patch: { is_active: false } });
    await aviso.getByRole('button', { name: 'Tentar de novo' }).click(); await dlg.getByRole('button', { name: 'Publicar de novo' }).click(); await until(async () => (await dlg.getByRole('alert').count()) === 1, 'readable reason'); assert(/pausada/i.test(await dlg.getByRole('alert').innerText()), await dlg.innerText()); eq((await st()).status, 'error'); pg._errs = pg._errs.filter((e) => !/status of 409/.test(e));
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
