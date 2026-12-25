#!/usr/bin/env node
'use strict';
// iPhone: todo botão, link e campo tem tamanho bom para o dedo (44 px de altura, 36 de largura), nenhum campo dá zoom sozinho (16 px), nenhuma tela rola para o lado e o fundo das janelas cobre a tela toda.
// Uso: SUPA_URL=http://localhost:54321 node toque.js http://localhost:3300
const { chromium, devices } = require('playwright');
const APP = process.argv[2] || 'http://localhost:3300', SUPA = process.env.SUPA_URL || 'http://localhost:54321';
const ALTURA = 44, LARGURA = 36, conta = (n) => `/contas/a1000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const mes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()).slice(0, 7);

const FOTOS = [1, 2, 3].map((n) => ({ name: `f${n}.png`, mimeType: 'image/png', buffer: require('./lib/common').makePng(96, 120, n) }));
const TELAS = [
  ['hoje', '/hoje'], ['contas', '/contas'], ['resultados', '/resultados'], ['calendario', '/calendario'], ['mais', '/mais'], ['agentes', '/mais/agentes'],
  ['conta', conta(1)], ['ajustes', `${conta(1)}/ajustes`], ['engine', `${conta(1)}/stories/engine`], ['semana', `${conta(1)}/stories/semana`], ['datas', `${conta(1)}/stories/datas`],
  ['clima', `${conta(1)}/stories/clima`], ['feed', `${conta(1)}/feed`], ['drive', `${conta(1)}/feed/drive`], ['relatorio', `${conta(1)}/relatorio?mes=${mes}`],
  ['conta pausada', conta(5)], ['engine vazio', `${conta(5)}/stories/engine`], ['datas vazio', `${conta(5)}/stories/datas`], ['clima vazio', `${conta(5)}/stories/clima`], ['feed vazio', `${conta(5)}/feed`],
  // telas com algo aberto
  ['engine aberta', `${conta(1)}/stories/engine`, async (p) => { await p.locator('section[data-categoria] button[aria-expanded="false"]').first().click(); await p.getByRole('button', { name: /Definir|Alterar/ }).first().click(); }],
  ['engine nova categoria', `${conta(1)}/stories/engine?nova=1&t=1`],
  ['semana linha nova', `${conta(1)}/stories/semana`, async (p) => { await p.getByRole('button', { name: /^Adicionar horário: / }).first().click(); }],
  ['datas novo', `${conta(1)}/stories/datas`, async (p) => { await p.getByRole('button', { name: 'Novo agendamento' }).click(); }],
  ['datas editar', `${conta(1)}/stories/datas`, async (p) => { await p.getByRole('button', { name: 'Editar', exact: true }).first().click(); }],
  ['trocar de conta', conta(1), async (p) => { await p.getByRole('button', { name: /Trocar de conta$/ }).click(); }],
  ['criar', '/hoje', async (p) => { await p.getByRole('button', { name: 'Criar' }).locator('visible=true').first().click(); }],
  ['novo post', `${conta(1)}/feed?novo=1&t=1`], ['novo post com data', `${conta(1)}/feed?novo=1&t=1`, async (p) => { await p.getByRole('button', { name: /Escolher data e horário|Alterar/ }).first().click(); }],
  ['novo post com fotos e prévia', `${conta(1)}/feed?novo=1&t=1`, async (p) => { const s = p.getByRole('dialog', { name: 'Novo post' }); await s.locator('input[type=file]').first().setInputFiles(FOTOS); await s.getByPlaceholder('Legenda do post (opcional)').fill('palavra '.repeat(40)); await s.getByRole('button', { name: 'Ver prévia' }).click(); await p.waitForTimeout(500); }],
  ['editar post com erro', `${conta(1)}/feed?editar=b1000000-0000-4000-8000-000000000006`, async (p) => { await p.getByRole('dialog', { name: 'Editar publicação' }).waitFor(); }],
  ['tentar de novo (feed)', `${conta(1)}/feed`, async (p) => { await p.getByRole('button', { name: 'Tentar de novo' }).first().click(); await p.getByRole('dialog', { name: 'Publicar de novo?' }).waitFor(); }],
  ['tentar de novo (hoje)', '/hoje', async (p) => { await p.getByRole('button', { name: 'Tentar de novo' }).first().click(); await p.getByRole('dialog', { name: 'Publicar de novo?' }).waitFor(); }],
  ['editar post', `${conta(1)}/feed`, async (p) => { await p.getByRole('button', { name: 'Editar', exact: true }).first().click(); }],
  ['ajustes com a conexão caída', `${conta(3)}/ajustes`], ['reconectar', '/hoje', async (p) => { await p.getByRole('button', { name: 'Reconectar' }).first().click(); await p.getByRole('dialog', { name: /^Reconectar / }).waitFor(); }],
  ['gerar relatório', `${conta(1)}/ajustes`, async (p) => { await p.getByRole('button', { name: 'Gerar relatório' }).click(); await p.locator('.fixed.inset-0').first().waitFor(); }],
  ['arte ampliada', `${conta(1)}/stories/engine`, async (p) => { await p.locator('section[data-categoria] button[aria-expanded="false"]').first().click(); await p.getByRole('button', { name: /^Ampliar/ }).first().click(); await p.locator('.fixed.inset-0').first().waitFor(); }],
  ['story weather', '/hoje', async (p) => { await p.getByRole('button', { name: /Story Weather/ }).first().click(); }],
];

const medir = ([ALTURA, LARGURA]) => {
  const visivel = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const nome = (e) => (e.getAttribute('aria-label') || e.innerText || e.placeholder || e.title || e.type || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  // A área que responde ao toque: o próprio elemento, o <label> que o envolve ou o ::after esticado.
  const area = (e) => {
    const alvo = e.closest('label') || e, r = alvo.getBoundingClientRect(), d = getComputedStyle(e, '::after');
    const estica = d.content !== 'none' && d.position === 'absolute';
    return { w: Math.max(r.width, estica ? parseFloat(d.width) || 0 : 0), h: Math.max(r.height, estica ? parseFloat(d.height) || 0 : 0) };
  };
  const pequenos = [...document.querySelectorAll('a[href],button,select,textarea,summary,input:not([type=hidden]),[role=switch]')].filter(visivel)
    .filter((e) => !(e.type === 'file' && !e.closest('label')) && !e.closest('[data-toque-livre]'))
    // link no meio de uma frase é texto, não botão
    .filter((e) => !(e.tagName === 'A' && getComputedStyle(e).display === 'inline'))
    .map((e) => ({ n: nome(e), ...area(e) })).filter((x) => x.h < ALTURA - 0.5 || x.w < LARGURA - 0.5).map((x) => `"${x.n}" ${Math.round(x.w)}x${Math.round(x.h)}`);
  const zoom = [...document.querySelectorAll('input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=hidden]),select,textarea')].filter(visivel).filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map(nome);
  const fundo = [...document.querySelectorAll('.fixed.inset-0')].filter(visivel).map((e) => e.getBoundingClientRect()).filter((r) => r.top || r.left || r.bottom !== innerHeight || r.right !== innerWidth).map((r) => `sobra ${r.top} em cima e ${innerHeight - r.bottom} embaixo`);
  return { pequenos: [...new Set(pequenos)], zoom, fundo, largura: document.documentElement.scrollWidth - innerWidth };
};

(async () => {
  const muda = (t, b) => fetch(`${SUPA}/__admin/set/${t}`, { method: 'POST', body: JSON.stringify(b) }), volta = () => fetch(`${SUPA}/__admin/reset`, { method: 'POST' }); await volta();
  // Os avisos que quase nunca aparecem também são medidos: conexão caída e publicações paradas.
  await muda('accounts', { id: conta(3).split('/')[2], patch: { conexao_erro: 'Session has expired', conexao_verificada_em: new Date().toISOString() } });
  await muda('motor_saude', { row: { motor: 'rodada: publicar-tudo', atualizado_em: new Date(Date.now() - 40 * 6e4).toISOString() } });
  const s = await (await fetch(`${SUPA}/__admin/session`)).json(); const browser = await chromium.launch();
  let ok = 0, nok = 0; const fila = TELAS.map((t) => [...t]);
  const aba = async () => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 }); await ctx.addCookies([{ name: s.cookieName, value: s.cookieValue, url: APP }]);
    for (let t = fila.shift(); t; t = fila.shift()) {
      const [nome, url, abrir] = t, p = await ctx.newPage(); p.setDefaultTimeout(10000); let ruim = [];
      try {
        await p.goto(APP + url, { waitUntil: 'networkidle' }); if (abrir) { await abrir(p); await p.waitForTimeout(350); }
        const m = await p.evaluate(medir, [ALTURA, LARGURA]);
        if (m.pequenos.length) ruim.push(`pequenos demais: ${m.pequenos.join(', ')}`); if (m.zoom.length) ruim.push(`campos que dão zoom: ${m.zoom.join(', ')}`); if (m.fundo.length) ruim.push(`fundo da janela não cobre a tela: ${m.fundo.join(', ')}`); if (m.largura > 1) ruim.push(`rola ${m.largura}px para o lado`);
      } catch (e) { ruim = [e.message.split('\n')[0]]; }
      if (ruim.length) { nok++; console.log(`FAIL ${nome}\n      ${ruim.join('\n      ')}`); } else { ok++; console.log(`PASS ${nome}`); }
      await p.close();
    }
    await ctx.close();
  };
  await Promise.all([aba(), aba(), aba()]); await browser.close(); await volta();
  console.log(`\nPASS ${ok}  FAIL ${nok}`); process.exit(nok ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
