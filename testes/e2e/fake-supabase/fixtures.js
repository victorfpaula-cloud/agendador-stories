'use strict';
// Deterministic-ish fixtures (ids are fixed; times are relative to "now" so that NOTHING is due for publishing).
const { createRequire } = require('module');

let sharp = null;
try { sharp = createRequire(process.env.REPO_DIR ? process.env.REPO_DIR + '/package.json' : require('path').join(__dirname, '../../../package.json'))('sharp'); } catch { /* fallback below */ }

const FALLBACK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const uid = (p, n) => `${p}000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = {
  acc: (n) => uid('a1', n), slot: (n) => uid('a2', n), log: (n) => uid('a3', n), cat: (n) => uid('a4', n), hor: (n) => uid('a5', n),
  item: (n) => uid('a6', n), cpost: (n) => uid('a7', n), unico: (n) => uid('a8', n), grp: (n) => uid('a9', n),
  feed: (n) => uid('b1', n), fmedia: (n) => uid('b2', n), facc: (n) => uid('b3', n), wi: (n) => uid('b4', n), wp: (n) => uid('b5', n),
  hist: (n) => uid('b6', n), df: (n) => uid('b7', n), exec: (n) => uid('b8', n), fbl: (n) => uid('b9', n),
};

// ------------------------------------------------------------------ time helpers (America/Sao_Paulo)
function spParts(ms) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const g = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const dataISO = `${g.year}-${g.month}-${g.day}`;
  const dow = new Date(`${dataISO}T12:00:00Z`).getUTCDay() || 7;
  return { dataISO, dow, min: (Number(g.hour) % 24) * 60 + Number(g.minute) };
}
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const atSP = (dia, hm) => new Date(`${dia}T${hm}:00-03:00`).toISOString();

async function makeAssets() {
  const COLORS = ['#e76f51', '#f4a261', '#2a9d8f', '#264653', '#e9c46a', '#8338ec', '#ff006e', '#3a86ff', '#06d6a0', '#ef476f', '#118ab2', '#073b4c'];
  const mk = async (w, h, color, label) => {
    if (!sharp) return FALLBACK_PNG;
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${color}"/><circle cx="${w / 2}" cy="${h / 2}" r="${w / 4}" fill="#ffffff55"/><text x="50%" y="52%" font-size="${Math.round(w / 6)}" text-anchor="middle" fill="#fff" font-family="sans-serif">${label}</text></svg>`);
    return sharp(svg).png().toBuffer();
  };
  const story = [], feed = [], thumbs = [];
  for (let i = 0; i < COLORS.length; i++) {
    story.push(await mk(108, 192, COLORS[i], `S${i + 1}`)); // 9:16
    feed.push(await mk(96, 120, COLORS[i], `F${i + 1}`)); // 4:5
    const t = sharp ? await sharp(story[i]).jpeg({ quality: 50 }).toBuffer() : FALLBACK_PNG;
    thumbs.push(`data:${sharp ? 'image/jpeg' : 'image/png'};base64,${t.toString('base64')}`);
  }
  const video = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(30000, 7)]);
  return { story, feed, thumbs, video };
}

let assetsP = null;

async function build(BASE) {
  BASE = BASE || process.env.FAKE_BASE || 'http://localhost:54321';
  assetsP = assetsP || makeAssets();
  const A = await assetsP;
  const now = Date.now();
  const sp = spParts(now);
  const today = sp.dataISO, dow = sp.dow, nowMin = sp.min;
  const pubUrl = (bucket, path) => `${BASE}/storage/v1/object/public/${bucket}/${path}`;
  const objects = [];
  const addObj = (bucket, path, bytes, mimetype) => objects.push({ bucket, path, bytes, mimetype });

  // time guard: never leave a slot/horario due now (<= 15 min late) or about to be due during a run
  const safe = (hm, day) => {
    if (day !== dow) return hm;
    const m = toMin(hm);
    if (m > nowMin - 50 && m < nowMin + 25) return hhmm((nowMin + 180) % 1440);
    return hm;
  };

  // ------------------------------------------------------------ accounts
  const ACCOUNTS = [
    ['Dona Baunilha Confeitaria', 'donabaunilha', true, true, false],
    ['Stop Bike Oficina', 'stopbike.oficina', true, false, true],
    ['Clínica Sorriso Vivo', 'sorrisovivo.clinica', true, false, false],
    ['Pet Shop Rabo Feliz', 'rabofeliz.petshop', true, true, true],
    ['Ótica Visão Clara', 'oticavisaoclara', false, false, false],
  ];
  const accounts = ACCOUNTS.map(([name, ig, active, cp, cps], i) => ({
    id: ids.acc(i + 1), name, page_id: `1000000000000${i + 1}`, ig_user_id: `1784140000000${i + 1}`, ig_username: ig,
    page_access_token: `EAAFAKE${i + 1}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`, token_obtained_at: new Date(now - (i + 3) * 86400000).toISOString(),
    is_active: active, created_at: new Date(now - (60 + i) * 86400000).toISOString(), cross_post_facebook: cp, cross_post_facebook_stories: cps,
    avatar_url: null, avatar_atualizado_em: null,
  }));
  const ACC = accounts.map((a) => a.id);

  // ------------------------------------------------------------ weekly slots
  const SLOTS = {
    0: [[1, '08:30'], [1, '12:00'], [2, '09:15'], [3, '18:45'], [4, '10:00'], [5, '19:30'], [6, '11:00'], [7, '17:20'], [dow, '07:10'], [dow, '21:40']],
    1: [[1, '09:00'], [3, '15:30'], [5, '16:00'], [dow, '06:30']],
    2: [[2, '13:00'], [4, '13:00'], [6, '09:30']],
    3: [[1, '10:30'], [dow, '20:15']],
    4: [[2, '08:00'], [5, '12:30'], [7, '10:45']],
  };
  const slots = [], logs = [];
  let sn = 0, ln = 0;
  Object.entries(SLOTS).forEach(([ai, list]) => {
    list.forEach(([d, t], k) => {
      sn++;
      const hm = safe(t, d);
      const path = `${ACC[ai]}/slot-${sn}.png`;
      const gi = sn % 12;
      addObj('story-media', path, A.story[gi], 'image/png');
      slots.push({
        id: ids.slot(sn), account_id: ACC[ai], day_of_week: d, time_of_day: hm + ':00', media_url: pubUrl('story-media', path), media_path: path,
        media_type: 'IMAGE', thumbnail_data_url: sn % 5 === 0 ? null : A.thumbs[gi], is_active: !(sn % 9 === 0), created_at: new Date(now - 30 * 86400000 + sn * 1000).toISOString(),
      });
    });
  });
  // publish_log: past occurrences of each active slot in the last 10 days (+ today's already-passed ones)
  for (const s of slots) {
    for (let back = 0; back <= 10; back++) {
      const dia = addDays(today, -back);
      const dd = new Date(`${dia}T12:00:00Z`).getUTCDay() || 7;
      if (dd !== s.day_of_week || !s.is_active) continue;
      if (back === 0 && toMin(s.time_of_day) > nowMin - 60) continue;
      ln++;
      const err = ln % 7 === 0;
      logs.push({ id: ids.log(ln), slot_id: s.id, account_id: s.account_id, scheduled_for: dia, status: err ? 'error' : 'success', ig_media_id: err ? null : `1790${ln}0000000`, error_message: err ? '(#10) Application does not have permission for this action' : null, tentativas: err ? 3 : 1, created_at: new Date(now - back * 86400000).toISOString() });
    }
  }

  // ------------------------------------------------------------ Story Engine
  const CATS = [
    [0, 'Promoções da semana', [1, 2, 3, 4, 5], true, ['09:00', '17:30']],
    [0, 'Bastidores da cozinha', [1, 2, 3, 4, 5, 6, 7], true, ['12:15']],
    [0, 'Especial de Natal (pausada)', [1, 2, 3, 4, 5, 6, 7], false, ['19:00']],
    [1, 'Dicas de manutenção', [2, 4, 6], true, ['10:00', '15:00']],
    [2, 'Antes e depois', [1, 2, 3, 4, 5, 6, 7], true, ['11:30']],
  ];
  const cats = [], hors = [], items = [], cposts = [];
  let hn = 0, itn = 0, cpn = 0;
  CATS.forEach(([ai, nome, dias, ativa, hs], ci) => {
    const cid = ids.cat(ci + 1);
    cats.push({ id: cid, account_id: ACC[ai], nome, dias_semana: dias, ativa, created_at: new Date(now - 20 * 86400000 + ci * 1000).toISOString() });
    const catItems = [];
    for (let k = 0; k < 5; k++) {
      itn++;
      const path = `ciclo/${cid}/img-${k + 1}.png`;
      const gi = (itn + 2) % 12;
      addObj('story-media', path, A.story[gi], 'image/png');
      const used = k < 2;
      const it = {
        id: ids.item(itn), category_id: cid, media_url: pubUrl('story-media', path), media_path: path, media_type: 'IMAGE', thumbnail_data_url: A.thumbs[gi],
        usado_em: used ? new Date(now - (5 - k) * 86400000).toISOString() : null, vezes_usado: used ? k + 1 : 0, created_at: new Date(now - 15 * 86400000 + itn * 1000).toISOString(),
      };
      items.push(it); catItems.push(it);
    }
    hs.forEach((t, hi) => {
      hn++;
      const hm = safe(t, dow);
      const h = { id: ids.hor(hn), category_id: cid, horario: hm + ':00', is_active: !(ci === 1 && hi === 1), created_at: new Date(now - 19 * 86400000 + hn * 1000).toISOString() };
      hors.push(h);
      // today's post for horarios that apply today (active category)
      const runsToday = ativa && dias.includes(dow) && h.is_active;
      for (const back of [3, 2, 1, 0]) {
        const dia = addDays(today, -back);
        const dd = new Date(`${dia}T12:00:00Z`).getUTCDay() || 7;
        if (!ativa || !dias.includes(dd) || !h.is_active) continue;
        const sched = atSP(dia, hm);
        let status;
        if (back > 0) status = 'success';
        else if (Date.parse(sched) < now - 60 * 60000) status = cpn % 3 === 2 ? 'error' : 'success';
        else if (Date.parse(sched) > now + 20 * 60000) status = 'pending';
        else continue;
        if (back === 0 && !runsToday) continue;
        cpn++;
        const it = catItems[(cpn + 1) % 5];
        cposts.push({
          id: ids.cpost(cpn), account_id: ACC[ai], category_id: cid, horario_id: h.id, item_id: it.id, dia, scheduled_at: sched,
          media_url: status === 'pending' ? it.media_url : null, media_path: status === 'pending' ? it.media_path : null, media_type: 'IMAGE', thumbnail_data_url: it.thumbnail_data_url,
          status, ig_media_id: status === 'success' ? `1791${cpn}0000` : null, error_message: status === 'error' ? 'Só um erro de teste: mídia recusada pelo Instagram' : null,
          published_at: status === 'success' ? new Date(Date.parse(sched) + 30000).toISOString() : null, tentativas: status === 'error' ? 3 : (status === 'success' ? 1 : 0),
          created_at: new Date(Date.parse(sched) - 3600000).toISOString(),
        });
      }
    });
  });

  // Qualquer que seja a hora do teste, hoje a conta 1 já tem um Story que saiu e um que falhou
  // (de madrugada nenhum horário acima passou ainda, e as telas precisam mostrar os dois).
  for (const status of ['success', 'error']) {
    if (cposts.some((p) => p.account_id === ACC[0] && p.dia === today && p.status === status)) continue;
    cpn++;
    const sched = atSP(today, hhmm(Math.max(0, nowMin - 70))), it = items[cpn % 5];
    cposts.push({
      id: ids.cpost(cpn), account_id: ACC[0], category_id: cats[0].id, horario_id: null, item_id: it.id, dia: today, scheduled_at: sched, media_url: null, media_path: null, media_type: 'IMAGE', thumbnail_data_url: it.thumbnail_data_url,
      status, ig_media_id: status === 'success' ? `1791${cpn}0000` : null, error_message: status === 'error' ? 'Só um erro de teste: mídia recusada pelo Instagram' : null,
      published_at: status === 'success' ? sched : null, tentativas: status === 'error' ? 3 : 1, created_at: new Date(Date.parse(sched) - 3600000).toISOString(),
    });
  }

  // ------------------------------------------------------------ Agendamento Único
  const unicos = [];
  let un = 0;
  const unico = (grp, ai, dia, hm, status, thumbIdx, extra = {}) => {
    un++;
    const path = `${ACC[ai]}/unico-${grp}.png`;
    if (!objects.some((o) => o.path === path)) addObj('story-media', path, A.story[thumbIdx], 'image/png');
    unicos.push({
      id: ids.unico(un), grupo_id: ids.grp(grp), account_id: ACC[ai], dia, scheduled_at: atSP(dia, hm), media_url: pubUrl('story-media', path), media_path: path,
      media_type: 'IMAGE', thumbnail_data_url: A.thumbs[thumbIdx], status, tentativas: status === 'error' ? 3 : 0, ig_media_id: status === 'success' ? '1792000000' + un : null,
      error_message: status === 'error' ? 'Falha de teste ao publicar' : null, published_at: status === 'success' ? atSP(dia, hm) : null, created_at: new Date(now - 86400000).toISOString(), ...extra,
    });
  };
  [1, 2, 3].forEach((n) => unico(1, 0, addDays(today, n), '10:00', 'pending', 3));
  const soon = spParts(now + 3 * 3600000);
  unico(2, 1, addDays(today, -1), '14:00', 'success', 5);
  unico(2, 1, soon.dataISO, hhmm(soon.min), 'pending', 5);
  unico(2, 1, addDays(soon.dataISO, 1), hhmm(soon.min), 'pending', 5);
  unico(3, 0, addDays(today, -1), '08:00', 'error', 7);

  // ------------------------------------------------------------ Feed posts
  const feedPosts = [], fmedia = [], faccs = [];
  let fmn = 0, fan = 0;
  const feed = (n, o) => {
    feedPosts.push({
      id: ids.feed(n), caption: o.caption, scheduled_at: o.at, media_type: o.type, share_to_feed: o.type === 'REELS', colaboradores: o.colab || [], source: o.source || 'manual',
      status: o.status, error_message: o.err || null, published_at: o.status === 'success' ? o.at : null, created_at: new Date(now - 3 * 86400000).toISOString(),
    });
    o.media.forEach((m, i) => {
      fmn++;
      const path = `manual/feed-${n}-${i + 1}.${m.video ? 'mp4' : 'png'}`;
      const keep = o.status !== 'success';
      if (keep) addObj('feed-media', path, m.video ? A.video : A.feed[m.g], m.video ? 'video/mp4' : 'image/png');
      fmedia.push({
        id: ids.fmedia(fmn), feed_post_id: ids.feed(n), position: i, media_url: keep ? pubUrl('feed-media', path) : null, media_path: keep ? path : null,
        media_type: m.video ? 'VIDEO' : 'IMAGE', thumbnail_data_url: A.thumbs[m.g], created_at: new Date(now - 3 * 86400000 + fmn).toISOString(),
      });
    });
    o.accs.forEach(([ai, st]) => {
      fan++;
      faccs.push({
        id: ids.facc(fan), feed_post_id: ids.feed(n), account_id: ACC[ai], status: st || (o.status === 'success' ? 'success' : o.status === 'error' ? 'error' : 'pending'),
        ig_media_id: (st || o.status) === 'success' ? '1793' + fan + '000' : null, error_message: (st || o.status) === 'error' ? o.err : null,
        published_at: (st || o.status) === 'success' ? o.at : null, tentativas: (st || o.status) === 'error' ? 3 : 0, created_at: new Date(now - 3 * 86400000).toISOString(),
        fb_cross_post_status: (st || o.status) === 'success' && ai === 0 ? 'success' : 'not_attempted', fb_cross_post_error: null,
      });
    });
  };
  feed(1, { caption: 'Bolo de cenoura com cobertura de chocolate. Peça o seu pelo WhatsApp!', at: atSP(addDays(today, 1), '12:00'), type: 'IMAGE', status: 'pending', media: [{ g: 0 }], accs: [[0]] });
  feed(2, { caption: 'Nosso cardápio de Natal chegou. Arrasta pro lado e escolhe o seu.', at: atSP(addDays(today, 2), '18:30'), type: 'CAROUSEL', status: 'pending', colab: ['parceiro.padaria'], media: [{ g: 1 }, { g: 2 }, { g: 3 }], accs: [[0], [1]] });
  feed(3, { caption: 'Bastidores: como fazemos o brigadeiro gourmet.', at: atSP(addDays(today, 4), '19:00'), type: 'REELS', status: 'pending', media: [{ g: 4, video: true }], accs: [[0]] });
  feed(4, { caption: 'Promoção de fim de ano na oficina: revisão completa com 20% off.', at: atSP(addDays(today, 3), '09:00'), type: 'IMAGE', status: 'pending', media: [{ g: 5 }], accs: [[1]] });
  feed(5, { caption: 'Panetone trufado já disponível.', at: atSP(addDays(today, -2), '11:00'), type: 'IMAGE', status: 'success', media: [{ g: 6 }], accs: [[0]] });
  feed(6, { caption: 'Post que deu erro no Instagram.', at: atSP(addDays(today, -1), '16:00'), type: 'IMAGE', status: 'error', err: '(#100) Param image_url must be a valid URL', media: [{ g: 7 }], accs: [[0]] });
  feed(7, { caption: 'Dica de saúde bucal: troque a escova a cada 3 meses.', at: atSP(addDays(today, 5), '08:30'), type: 'IMAGE', status: 'pending', media: [{ g: 8 }], accs: [[2]] });

  // ------------------------------------------------------------ misc tables
  const dias_fechados = [
    { id: ids.df(1), account_id: ACC[0], dia: addDays(today, 3), motivo: 'Feriado local', created_at: new Date(now).toISOString() },
    { id: ids.df(2), account_id: ACC[1], dia: addDays(today, 10), motivo: null, created_at: new Date(now).toISOString() },
  ];
  const drive_config = [{ account_id: ACC[0], pasta_drive_id: null, horario_publicacao: '11:00:00', updated_at: new Date(now).toISOString() }];
  const drive_execucoes = [
    { id: ids.exec(1), executado_em: new Date(now - 86400000).toISOString(), resultado: 'sem_pasta', detalhe: 'Nenhuma pasta configurada.', feed_post_id: null, account_id: ACC[0], created_at: new Date(now - 86400000).toISOString() },
  ];
  const story_weather_config = [{
    account_id: ACC[0], ativo: false, cidade: 'São Paulo — SP', latitude: -23.5505, longitude: -46.6333, chuva_ativa: true, calor_ativo: true, calor_graus: 34,
    janela_inicio: '09:00:00', janela_fim: '22:00:00', max_chuva_por_dia: 1, frio_ativo: false, frio_graus: 15, frio_confirmacoes: 0, chuva_confirmacoes: 0, chuva_desde: null,
    chuva_horas: [], ultima_checagem: null, ultima_leitura: null, updated_at: new Date(now).toISOString(),
  }];
  const wItens = [], wPosts = [];
  [['chuva', 1], ['chuva', 2], ['calor', 3]].forEach(([tipo, n]) => {
    const path = `weather/${ACC[0]}/${tipo}-${n}.png`;
    addObj('story-media', path, A.story[n + 5], 'image/png');
    wItens.push({ id: ids.wi(n), account_id: ACC[0], tipo, media_url: pubUrl('story-media', path), media_path: path, media_type: 'IMAGE', thumbnail_data_url: A.thumbs[n + 5], usado_em: n === 1 ? new Date(now - 2 * 86400000).toISOString() : null, created_at: new Date(now - 10 * 86400000).toISOString() });
  });
  wPosts.push({ id: ids.wp(1), account_id: ACC[0], tipo: 'chuva', dia: addDays(today, -2), seq: 1, status: 'success', item_id: ids.wi(1), ig_media_id: '1794000001', leitura: { temperatura_agora: 22, chuva_mm_proxima_hora: 1.2 }, error_message: null, created_at: new Date(now - 2 * 86400000).toISOString(), published_at: new Date(now - 2 * 86400000).toISOString() });

  // histórico (relatório): one per success post + extra spread over current month
  const hist = [];
  let hs = 0;
  const addHist = (ai, origem, tipo, dia, ref) => { hs++; hist.push({ id: ids.hist(hs), account_id: ACC[ai], origem, tipo, dia, ref_id: ref, created_at: new Date(now).toISOString() }); };
  cposts.filter((p) => p.status === 'success').forEach((p) => addHist(ACC.indexOf(p.account_id), 'story_engine', null, p.dia, p.id));
  faccs.filter((f) => f.status === 'success').forEach((f) => addHist(ACC.indexOf(f.account_id), 'feed', 'IMAGE', addDays(today, -2), f.id));
  for (let k = 0; k < 18; k++) addHist(k % 3, k % 2 ? 'story_engine' : 'feed', k % 2 ? null : ['IMAGE', 'REELS', 'CAROUSEL'][k % 3], today.slice(0, 8) + String((k % 27) + 1).padStart(2, '0'), uid('c1', k + 1));
  const fb_stories_log = [
    { id: ids.fbl(1), account_id: ACC[1], origem: 'agendador', ref_id: ids.slot(1), dia: addDays(today, -1), status: 'success', erro: null, created_at: new Date(now).toISOString() },
  ];

  const tablesOut = {
    accounts, schedule_slots: slots, publish_log: logs, story_ciclo_categoria: cats, story_ciclo_horario: hors, story_ciclo_item: items, story_ciclo_posts: cposts,
    story_unico_posts: unicos, feed_posts: feedPosts, feed_post_media: fmedia, feed_post_accounts: faccs, dias_fechados, drive_config, drive_execucoes,
    story_weather_config, story_weather_itens: wItens, story_weather_posts: wPosts, publicacoes_historico: hist, fb_stories_log, agent_api_keys: [], agent_api_log: [],
  };
  return { tables: tablesOut, objects, meta: { today, dow, nowMin, accounts: ACC } };
}

module.exports = { build, ids };
