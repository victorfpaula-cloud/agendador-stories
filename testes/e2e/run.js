#!/usr/bin/env node
'use strict';
// usage: node run.js <baseUrl> [--label name] [--suite api,ui] [--supa http://localhost:54321] [--only substring] [--headed] [--ui-map path] [--ui-suite path] [--redesign] [--parte 1/2] [--tela mobile|desktop]
const fs = require('fs'), path = require('path');
const { Results, Ctx } = require('./lib/common');

function parseArgs(argv) {
  const a = { base: null, label: null, suite: 'api,ui', supa: process.env.SUPA_URL || 'http://localhost:54321', only: null, headed: false, uiMap: null, uiSuite: null, parte: null, tela: null, repo: process.env.REPO_DIR || path.join(__dirname, '..', '..') };
  for (let i = 2; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--label') a.label = argv[++i]; else if (t === '--suite') a.suite = argv[++i]; else if (t === '--supa') a.supa = argv[++i];
    else if (t === '--only') a.only = argv[++i]; else if (t === '--headed') a.headed = true; else if (t === '--ui-map') a.uiMap = path.resolve(argv[++i]); else if (t === '--ui-suite') a.uiSuite = path.resolve(argv[++i]); else if (t === '--redesign') a.redesign = true; else if (t === '--parte') a.parte = argv[++i]; else if (t === '--tela') a.tela = argv[++i];
    else if (!a.base) a.base = t; else throw new Error('unexpected arg ' + t);
  }
  if (!a.base) { console.error('usage: node run.js <baseUrl> [--label X] [--suite api,ui] [--only text] [--supa URL] [--headed] [--ui-map file]'); process.exit(2); }
  a.label = a.label || ('app-' + new URL(a.base).port);
  // redesign UI = new routes/controls: picked with --redesign or a label starting with 'redesign' (override with --ui-suite/--ui-map)
  const red = a.redesign || /^redesign/.test(a.label);
  a.uiSuite = a.uiSuite || path.join(__dirname, 'suites', red ? 'ui-redesign.js' : 'ui.js');
  a.uiMap = a.uiMap || path.join(__dirname, red ? 'ui-map-redesign.js' : 'ui-map.js');
  return a;
}

(async () => {
  const args = parseArgs(process.argv);
  const R = new Results(args.label);
  const ctx = new Ctx({ base: args.base, supa: args.supa, label: args.label, repo: args.repo });
  await ctx.init();
  const port = new URL(args.base).port;
  const guardFile = path.join(__dirname, 'logs', `guard-${port}.jsonl`);
  const guardStart = fs.existsSync(guardFile) ? fs.statSync(guardFile).size : 0;
  const errStart = Date.now();
  console.log(`e2e run: label=${args.label} app=${args.base} backend=${args.supa} suites=${args.suite}`);

  const suites = args.suite.split(',').map((s) => s.trim());
  try {
    if (suites.includes('api')) await require('./suites/api')(ctx, R, { only: args.only });
    if (suites.includes('ui')) await require(args.uiSuite)(ctx, R, { only: args.only, headed: args.headed, uiMapPath: args.uiMap, parte: args.parte, tela: args.tela });
  } catch (e) { R.start('HARNESS'); await R.check('suite crashed: ' + (e && e.message), async () => { throw e; }); }

  // ---- cross-cutting invariants
  R.start('INVARIANTS');
  await R.check('no outbound request ever reached a publish/media endpoint of Meta (guard log)', async () => {
    const lines = fs.existsSync(guardFile) ? fs.readFileSync(guardFile, 'utf8').slice(guardStart).split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    const byHost = {}; for (const l of lines) byHost[l.host] = (byHost[l.host] || 0) + 1;
    const bad = lines.filter((l) => /\/media(_publish)?\b|\/feed\b|\/photos\b|\/videos\b|resend\.com/.test(l.url));
    R.note('blocked outbound attempts (never left the machine)', Object.keys(byHost).length ? JSON.stringify(byHost) : 'none');
    if (bad.length) throw new Error('publish-like outbound attempts: ' + bad.map((b) => b.url).join(', '));
  });
  await R.check('fake backend saw no schema-level errors (unknown column/table/relationship/function, bad filter syntax)', async () => {
    const errs = await (await fetch(`${args.supa}/__admin/errors?since=${errStart}`)).json();
    const bad = errs.filter((e) => ['42703', '42P01', 'PGRST204', 'PGRST200', 'PGRST100', 'PGRST202', 'PGRST102', 'XX000'].includes(e.code));
    const expected = errs.length - bad.length;
    R.note('backend constraint errors (23505/22P02/PGRST116... — normally provoked on purpose)', `${expected}`);
    if (bad.length) throw new Error(bad.slice(0, 5).map((e) => `${e.code} ${e.message}`).join(' | '));
  });

  // ---- summary
  const c = R.counts;
  const failed = R.items.filter((i) => i.status === 'FAIL');
  console.log('\n==================== SUMMARY ====================');
  const bySuite = {}; for (const i of R.items) { if (i.status === 'INFO') continue; (bySuite[i.suite] = bySuite[i.suite] || { PASS: 0, FAIL: 0 })[i.status]++; }
  for (const [s, v] of Object.entries(bySuite)) console.log(`${s.padEnd(12)} PASS ${String(v.PASS).padStart(3)}   FAIL ${String(v.FAIL).padStart(3)}`);
  console.log(`TOTAL        PASS ${c.PASS}   FAIL ${c.FAIL}   (label ${args.label})`);
  if (failed.length) { console.log('\nFailures:'); for (const f of failed) console.log(` - [${f.suite}] ${f.name}\n     ${String(f.msg).split('\n')[0]}`); }
  fs.mkdirSync(path.join(__dirname, 'results'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'results', `${args.label}.json`), JSON.stringify({ label: args.label, base: args.base, at: new Date().toISOString(), counts: c, items: R.items }, null, 2));
  process.exit(c.FAIL ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
