'use strict';
// In-memory PostgREST-like engine: filters, embeds, mutations, constraints, RPCs.
const crypto = require('crypto');
const { tables } = require('./schema');

class PgError extends Error {
  constructor(status, code, message, details = null, hint = null) {
    super(message);
    this.status = status; this.code = code; this.details = details; this.hint = hint;
  }
  toJSON() { return { code: this.code, details: this.details, hint: this.hint, message: this.message }; }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const collator = new Intl.Collator('en');

function isoTs(ms) { return new Date(ms).toISOString().replace(/\.000Z$/, '+00:00').replace('Z', '+00:00'); }

function parsePgArray(s, elType) {
  s = s.trim();
  if (!(s.startsWith('{') && s.endsWith('}'))) throw new PgError(400, '22P02', `malformed array literal: "${s}"`);
  const inner = s.slice(1, -1);
  if (!inner.trim()) return [];
  return inner.split(',').map((x) => coerce(elType, x.trim().replace(/^"|"$/g, '')));
}

function coerce(t, v) {
  if (v === null || v === undefined) return null;
  switch (t) {
    case 'uuid':
      if (typeof v !== 'string' || !UUID_RE.test(v)) throw new PgError(400, '22P02', `invalid input syntax for type uuid: "${v}"`);
      return v.toLowerCase();
    case 'text': return typeof v === 'string' ? v : (typeof v === 'object' ? JSON.stringify(v) : String(v));
    case 'int': {
      const n = typeof v === 'number' ? v : (typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : NaN);
      if (!Number.isInteger(n)) throw new PgError(400, '22P02', `invalid input syntax for type integer: "${v}"`);
      return n;
    }
    case 'numeric': {
      const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
      if (!Number.isFinite(n)) throw new PgError(400, '22P02', `invalid input syntax for type numeric: "${v}"`);
      return n;
    }
    case 'bool':
      if (typeof v === 'boolean') return v;
      if (v === 'true' || v === 't' || v === 1) return true;
      if (v === 'false' || v === 'f' || v === 0) return false;
      throw new PgError(400, '22P02', `invalid input syntax for type boolean: "${v}"`);
    case 'timestamptz': {
      let s = String(v);
      if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += 'Z'; // naive -> UTC session tz
      s = s.replace(' ', 'T');
      const ms = Date.parse(s);
      if (Number.isNaN(ms)) throw new PgError(400, '22007', `invalid input syntax for type timestamp with time zone: "${v}"`);
      return isoTs(ms);
    }
    case 'date': {
      const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
      const d = m && new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`);
      if (!m || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== m[0]) throw new PgError(400, '22007', `invalid input syntax for type date: "${v}"`);
      return m[0];
    }
    case 'time': {
      const m = String(v).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/);
      if (!m || +m[1] > 24 || +m[2] > 59 || +(m[3] || 0) > 59) throw new PgError(400, '22007', `invalid input syntax for type time: "${v}"`);
      return `${m[1].padStart(2, '0')}:${m[2]}:${m[3] || '00'}`;
    }
    case 'jsonb': return v;
    case 'int[]': case 'text[]': {
      const el = t === 'int[]' ? 'int' : 'text';
      if (typeof v === 'string') return parsePgArray(v, el);
      if (!Array.isArray(v)) throw new PgError(400, '22P02', `malformed array literal: "${JSON.stringify(v)}"`);
      return v.map((x) => coerce(el, x));
    }
    default: return v;
  }
}

function cmp(t, a, b) {
  if (t === 'timestamptz') return Date.parse(a) - Date.parse(b);
  if (t === 'int' || t === 'numeric') return a - b;
  if (t === 'bool') return (a ? 1 : 0) - (b ? 1 : 0);
  if (t === 'text') return collator.compare(a, b);
  return a < b ? -1 : a > b ? 1 : 0; // uuid/date/time: lexicographic
}
function eqv(t, a, b) {
  if (t === 'timestamptz') return Date.parse(a) === Date.parse(b);
  if (t.endsWith('[]') || t === 'jsonb') return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}

// ------------------------------------------------------------------ parsing
function splitTop(str, sep = ',') {
  const out = []; let depth = 0, cur = '', inQ = false;
  for (const ch of str) {
    if (ch === '"') inQ = !inQ;
    if (!inQ) {
      if (ch === '(' || ch === '{') depth++;
      if (ch === ')' || ch === '}') depth--;
      if (ch === sep && depth === 0) { out.push(cur); cur = ''; continue; }
    }
    cur += ch;
  }
  if (cur !== '') out.push(cur);
  return out;
}

function parseSelect(s) {
  const items = [];
  for (let part of splitTop(s || '*')) {
    part = part.trim(); if (!part) continue;
    if (!part.includes('(')) part = part.replace(/::[\w ]+(\[\])?$/, '');
    if (/->/.test(part.split('(')[0])) throw new PgError(400, 'PGRST100', `JSON path operators are not supported by the fake backend: "${part}"`);
    const m = part.match(/^(?:(\w+):)?(\*|\w+)((?:![\w]+)*)(?:\(([\s\S]*)\))?$/);
    if (!m) throw new PgError(400, 'PGRST100', `"failed to parse select parameter (${part})"`, `unexpected "${part}"`);
    const [, alias, name, hints, inner] = m;
    if (inner !== undefined) {
      const hs = hints.split('!').filter(Boolean);
      items.push({ type: 'rel', name, alias: alias || name, inner: hs.includes('inner'), hint: hs.find((h) => h !== 'inner' && h !== 'left'), children: inner.trim() === 'count' ? 'count' : parseSelect(inner) });
    } else if (name === '*') items.push({ type: 'star' });
    else items.push({ type: 'col', name, alias: alias || name });
  }
  return items;
}

function parseFilterValue(spec) {
  // spec like "eq.5", "not.in.(1,2)", "is.null"
  let neg = false;
  let s = spec;
  if (s.startsWith('not.')) { neg = true; s = s.slice(4); }
  const dot = s.indexOf('.');
  if (dot < 0) throw new PgError(400, 'PGRST100', `failed to parse filter (${spec})`);
  let op = s.slice(0, dot), val = s.slice(dot + 1);
  // quantifiers eq(any).. not supported
  return { neg, op, val };
}

function parseLogical(str) {
  // "(a.eq.1,b.gt.2,and(c.eq.1,d.eq.2))"
  const inner = str.trim().replace(/^\(/, '').replace(/\)$/, '');
  return splitTop(inner).map((p) => {
    p = p.trim();
    let neg = false, q = p;
    if (q.startsWith('not.')) { neg = true; q = q.slice(4); }
    const m = q.match(/^(and|or)(\([\s\S]*\))$/);
    if (m) return { logic: m[1], neg, nodes: parseLogical(m[2]) };
    const i = p.indexOf('.');
    const col = p.slice(0, i);
    const f = parseFilterValue(p.slice(i + 1));
    return { col, ...f };
  });
}

// params: array of [key, value]. Returns {filters, order, limit, offset, select, onConflict, embeds: {rel: params[]}}
function parseParams(params) {
  const out = { filters: [], order: null, limit: null, offset: null, select: null, onConflict: null, embeds: {} };
  for (const [k, v] of params) {
    if (k === 'select') out.select = v;
    else if (k === 'order') out.order = v;
    else if (k === 'limit') out.limit = Number(v);
    else if (k === 'offset') out.offset = Number(v);
    else if (k === 'on_conflict') out.onConflict = v.split(',');
    else if (k === 'columns' || k === 'apikey' || k === 'schema') { /* ignore */ }
    else if (k === 'and' || k === 'or' || k === 'not.and' || k === 'not.or') {
      out.filters.push({ logic: k.replace('not.', ''), neg: k.startsWith('not.'), nodes: parseLogical(v) });
    } else if (k.includes('.')) {
      const i = k.indexOf('.');
      const rel = k.slice(0, i), rest = k.slice(i + 1);
      (out.embeds[rel] = out.embeds[rel] || []).push([rest, v]);
    } else out.filters.push({ col: k, ...parseFilterValue(v) });
  }
  return out;
}

// ------------------------------------------------------------------ engine
class Engine {
  constructor() { this.db = {}; this.reset(); }
  reset(data) {
    this.db = {};
    for (const t of Object.keys(tables)) this.db[t] = [];
    if (data) for (const [t, rows] of Object.entries(data)) {
      if (!tables[t]) throw new Error(`fixture for unknown table ${t}`);
      this.db[t] = rows.map((r) => this.buildRow(t, r, true));
    }
  }

  colType(table, col) {
    const c = tables[table].cols[col];
    if (!c) throw new PgError(400, '42703', `column ${table}.${col} does not exist`);
    return c.t;
  }

  buildRow(table, input, fromFixture = false, presentKeys = null) {
    const def = tables[table];
    const row = {};
    for (const k of Object.keys(input)) {
      if (!def.cols[k]) throw new PgError(400, 'PGRST204', `Could not find the '${k}' column of '${table}' in the schema cache`);
    }
    for (const [name, c] of Object.entries(def.cols)) {
      let v;
      if (name in input && (presentKeys === null || presentKeys.has(name))) v = input[name];
      else if (presentKeys && presentKeys.has(name)) v = null; // bulk insert w/ missing key => NULL
      else if (c.d !== undefined) {
        if (c.d === 'gen_random_uuid') v = crypto.randomUUID();
        else if (c.d === 'now') v = new Date().toISOString();
        else v = JSON.parse(JSON.stringify(c.d));
      } else v = null;
      v = coerce(c.t, v);
      if (v === null && c.nn) throw new PgError(400, '23502', `null value in column "${name}" of relation "${table}" violates not-null constraint`, `Failing row contains (${Object.values(input).join(', ')}).`);
      row[name] = v;
    }
    this.checkRow(table, row);
    return row;
  }

  checkRow(table, row) {
    const def = tables[table];
    for (const [col, rule] of Object.entries(def.checks || {})) {
      const v = row[col];
      if (v === null) continue;
      const bad = Array.isArray(rule) ? !rule.includes(v) : (v < rule.between[0] || v > rule.between[1]);
      if (bad) throw new PgError(400, '23514', `new row for relation "${table}" violates check constraint "${table}_${col}_check"`, `Failing row contains (${Object.values(row).join(', ')}).`);
    }
  }

  checkFks(table, row) {
    for (const [col, ref] of tables[table].fks || []) {
      if (row[col] === null) continue;
      const pk = tables[ref].pk[0];
      if (!this.db[ref].some((r) => r[pk] === row[col])) {
        throw new PgError(409, '23503', `insert or update on table "${table}" violates foreign key constraint "${table}_${col}_fkey"`, `Key (${col})=(${row[col]}) is not present in table "${ref}".`);
      }
    }
  }

  uniqueKeys(table) {
    const d = tables[table];
    const list = [{ cols: d.pk, name: `${table}_pkey` }];
    for (const u of d.unique || []) list.push({ cols: u, name: `${table}_${u.join('_')}_key` });
    return list;
  }

  checkUnique(table, row, ignoreRow) {
    for (const u of this.uniqueKeys(table)) {
      if (u.cols.some((c) => row[c] === null)) continue;
      const dup = this.db[table].find((r) => r !== ignoreRow && u.cols.every((c) => eqv(tables[table].cols[c].t, r[c], row[c])));
      if (dup) throw new PgError(409, '23505', `duplicate key value violates unique constraint "${u.name}"`, `Key (${u.cols.join(', ')})=(${u.cols.map((c) => row[c]).join(', ')}) already exists.`);
    }
  }

  // ---------------------------------------------------------------- filters
  matchNode(table, row, node) {
    // returns true | false | null(unknown)
    let res;
    if (node.logic) {
      const rs = node.nodes.map((n) => this.matchNode(table, row, n));
      if (node.logic === 'and') res = rs.includes(false) ? false : rs.includes(null) ? null : true;
      else res = rs.includes(true) ? true : rs.includes(null) ? null : false;
      if (node.neg && res !== null) res = !res;
      return res;
    }
    const t = this.colType(table, node.col);
    res = this.evalOp(t, row[node.col], node.op, node.val);
    if (node.neg && res !== null) res = !res;
    return res;
  }

  evalOp(t, a, op, raw) {
    if (op === 'is') {
      const v = raw.toLowerCase();
      if (v === 'null') return a === null;
      if (v === 'true') return a === true;
      if (v === 'false') return a === false;
      if (v === 'unknown') return a === null;
      throw new PgError(400, 'PGRST100', `invalid is value ${raw}`);
    }
    if (op === 'in') {
      const m = raw.match(/^\(([\s\S]*)\)$/);
      if (!m) throw new PgError(400, 'PGRST100', `failed to parse filter (in.${raw})`);
      const vals = splitTop(m[1]).map((x) => coerce(t, x.trim().replace(/^"|"$/g, '')));
      if (a === null) return null;
      return vals.some((v) => eqv(t, a, v));
    }
    if (['cs', 'cd', 'ov'].includes(op)) {
      if (a === null) return null;
      const el = t === 'int[]' ? 'int' : 'text';
      const arr = parsePgArray(raw, el);
      if (op === 'cs') return arr.every((x) => a.includes(x));
      if (op === 'cd') return a.every((x) => arr.includes(x));
      return arr.some((x) => a.includes(x));
    }
    if (a === null) return null;
    if (op === 'like' || op === 'ilike') {
      const re = new RegExp('^' + raw.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replace(/\*|%/g, '.*').replace(/_/g, '.') + '$', op === 'ilike' ? 'is' : 's');
      return re.test(String(a));
    }
    if (op === 'match' || op === 'imatch') return new RegExp(raw, op === 'imatch' ? 'i' : '').test(String(a));
    const v = coerce(t, raw);
    switch (op) {
      case 'eq': return eqv(t, a, v);
      case 'neq': return !eqv(t, a, v);
      case 'gt': return cmp(t, a, v) > 0;
      case 'gte': return cmp(t, a, v) >= 0;
      case 'lt': return cmp(t, a, v) < 0;
      case 'lte': return cmp(t, a, v) <= 0;
      default: throw new PgError(400, 'PGRST100', `unknown operator "${op}"`);
    }
  }

  filterRows(table, rows, filters) {
    return rows.filter((r) => filters.every((f) => this.matchNode(table, r, f) === true));
  }

  sortRows(table, rows, orderStr) {
    if (!orderStr) return rows;
    const specs = orderStr.split(',').map((s) => {
      const [col, ...mods] = s.trim().split('.');
      const desc = mods.includes('desc');
      let nulls = mods.includes('nullsfirst') ? 'first' : mods.includes('nullslast') ? 'last' : (desc ? 'first' : 'last');
      return { col, desc, nulls, t: this.colType(table, col) };
    });
    return rows.map((r, i) => [r, i]).sort((x, y) => {
      for (const s of specs) {
        const a = x[0][s.col], b = y[0][s.col];
        if (a === null && b === null) continue;
        if (a === null) return s.nulls === 'first' ? -1 : 1;
        if (b === null) return s.nulls === 'first' ? 1 : -1;
        const c = cmp(s.t, a, b);
        if (c !== 0) return s.desc ? -c : c;
      }
      return x[1] - y[1];
    }).map((x) => x[0]);
  }

  // ---------------------------------------------------------------- select
  findRel(table, relName, hint) {
    const d = tables[table];
    const m2o = (d.fks || []).filter((fk) => fk[1] === relName && (!hint || fk[0] === hint || hint === `${table}_${fk[0]}_fkey`));
    if (m2o.length) return { kind: 'm2o', fk: m2o[0] };
    if (tables[relName]) {
      const o2m = (tables[relName].fks || []).filter((fk) => fk[1] === table && (!hint || fk[0] === hint || hint === `${relName}_${fk[0]}_fkey`));
      if (o2m.length) return { kind: 'o2m', fk: o2m[0] };
    }
    throw new PgError(400, 'PGRST200', `Could not find a relationship between '${table}' and '${relName}' in the schema cache`, `Searched for a foreign key relationship between '${table}' and '${relName}' in the schema 'public', but no matches were found.`, null);
  }

  // returns projected rows (inner-join exclusions applied), without limit/offset
  projectRows(table, rows, tree, embedParams) {
    const out = [];
    for (const row of rows) {
      const o = {};
      let keep = true;
      for (const it of tree) {
        if (it.type === 'star') { for (const k of Object.keys(tables[table].cols)) o[k] = row[k]; }
        else if (it.type === 'col') { this.colType(table, it.name); o[it.alias] = row[it.name]; }
        else {
          const rel = this.findRel(table, it.name, it.hint);
          const sub = parseParams(embedParams[it.alias] || embedParams[it.name] || []);
          const subEmbeds = sub.embeds;
          let related;
          if (rel.kind === 'm2o') {
            const target = tables[it.name].pk[0];
            related = this.db[it.name].filter((r) => row[rel.fk[0]] !== null && r[target] === row[rel.fk[0]]);
          } else {
            const target = tables[table].pk[0];
            related = this.db[it.name].filter((r) => r[rel.fk[0]] === row[target]);
          }
          related = this.filterRows(it.name, related, sub.filters);
          related = this.sortRows(it.name, related, sub.order);
          if (it.children === 'count') {
            o[it.alias] = [{ count: related.length }];
            continue;
          }
          let proj = this.projectRows(it.name, related, it.children, subEmbeds);
          if (sub.offset) proj = proj.slice(sub.offset);
          if (sub.limit !== null) proj = proj.slice(0, sub.limit);
          if (rel.kind === 'm2o') {
            o[it.alias] = proj[0] ?? null;
            if (it.inner && !proj[0]) keep = false;
          } else {
            o[it.alias] = proj;
            if (it.inner && proj.length === 0) keep = false;
          }
        }
      }
      if (keep) out.push(o);
    }
    return out;
  }

  select(table, params) {
    const p = parseParams(params);
    let rows = this.filterRows(table, this.db[table], p.filters);
    rows = this.sortRows(table, rows, p.order);
    const tree = parseSelect(p.select || '*');
    const projected = this.projectRows(table, rows, tree, p.embeds);
    return { projected, p };
  }

  tableExists(t) {
    if (!tables[t]) throw new PgError(404, '42P01', `relation "public.${t}" does not exist`, null, null);
  }

  // ---------------------------------------------------------------- mutations
  snapshot() { return structuredClone(this.db); }
  restore(s) { this.db = s; }

  historico(table, row) {
    if (row.status !== 'success') return;
    const sp = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso || Date.now()));
    let origem, tipo = null, dia;
    if (table === 'story_posts') { origem = 'autostory'; dia = row.dia || sp(row.published_at); }
    else if (table === 'story_ciclo_posts') { origem = 'story_engine'; dia = row.dia || sp(row.published_at); }
    else if (table === 'feed_post_accounts') {
      origem = 'feed'; dia = sp(row.published_at);
      tipo = (this.db.feed_posts.find((f) => f.id === row.feed_post_id) || {}).media_type || null;
    } else return;
    if (this.db.publicacoes_historico.some((h) => h.origem === origem && h.ref_id === row.id)) return;
    this.db.publicacoes_historico.push(this.buildRow('publicacoes_historico', { account_id: row.account_id, origem, tipo, dia, ref_id: row.id }));
  }

  insert(table, bodyRows, { onConflict, resolution, missingDefault }) {
    const keys = new Set();
    for (const r of bodyRows) for (const k of Object.keys(r)) keys.add(k);
    const result = [];
    for (const input of bodyRows) {
      const present = missingDefault ? null : keys;
      const row = this.buildRow(table, input, false, present);
      if (resolution) {
        const cols = onConflict || tables[table].pk;
        const existing = this.db[table].find((r) => cols.every((c) => r[c] !== null && eqv(tables[table].cols[c].t, r[c], row[c])));
        if (existing) {
          if (resolution === 'ignore') continue;
          const merged = { ...existing };
          for (const k of Object.keys(input)) merged[k] = row[k];
          this.checkRow(table, merged); this.checkFks(table, merged); this.checkUnique(table, merged, existing);
          Object.assign(existing, merged);
          this.historico(table, existing);
          result.push(existing);
          continue;
        }
      }
      this.checkFks(table, row); this.checkUnique(table, row, null);
      this.db[table].push(row);
      this.historico(table, row);
      result.push(row);
    }
    return result;
  }

  update(table, params, patch) {
    const p = parseParams(params);
    const targets = this.filterRows(table, this.db[table], p.filters);
    const def = tables[table];
    for (const k of Object.keys(patch)) if (!def.cols[k]) throw new PgError(400, 'PGRST204', `Could not find the '${k}' column of '${table}' in the schema cache`);
    const updated = [];
    for (const row of targets) {
      const merged = { ...row };
      for (const [k, v] of Object.entries(patch)) {
        const c = def.cols[k];
        const cv = coerce(c.t, v);
        if (cv === null && c.nn) throw new PgError(400, '23502', `null value in column "${k}" of relation "${table}" violates not-null constraint`);
        merged[k] = cv;
      }
      this.checkRow(table, merged); this.checkFks(table, merged); this.checkUnique(table, merged, row);
      Object.assign(row, merged);
      this.historico(table, row);
      updated.push(row);
    }
    return updated;
  }

  remove(table, params) {
    const p = parseParams(params);
    const targets = this.filterRows(table, this.db[table], p.filters);
    for (const row of targets) this.deleteRow(table, row);
    return targets;
  }

  deleteRow(table, row) {
    const idx = this.db[table].indexOf(row);
    if (idx < 0) return;
    const pk = tables[table].pk[0];
    // referencing tables
    for (const [child, def] of Object.entries(tables)) {
      for (const [col, ref, action] of def.fks || []) {
        if (ref !== table) continue;
        const kids = this.db[child].filter((r) => r[col] === row[pk] && r !== row);
        if (!kids.length) continue;
        if (action === 'cascade') { for (const k of kids) this.deleteRow(child, k); }
        else if (action === 'setnull') { for (const k of kids) k[col] = null; }
        else throw new PgError(409, '23503', `update or delete on table "${table}" violates foreign key constraint "${child}_${col}_fkey" on table "${child}"`, `Key (${pk})=(${row[pk]}) is still referenced from table "${child}".`);
      }
    }
    const i2 = this.db[table].indexOf(row);
    if (i2 >= 0) this.db[table].splice(i2, 1);
  }

  // ---------------------------------------------------------------- rpc
  rpc(fn, args) {
    const db = this.db;
    const now = () => new Date().toISOString();
    switch (fn) {
      case 'gerar_story_ciclo': {
        const hid = coerce('uuid', args.p_horario_id); const dia = coerce('date', args.p_dia);
        const h = db.story_ciclo_horario.find((x) => x.id === hid);
        const cat = h && db.story_ciclo_categoria.find((c) => c.id === h.category_id);
        if (!h || !cat) return [{ gerado: false, motivo: 'horario_nao_encontrado', post_id: null }];
        if (db.story_ciclo_posts.some((p) => p.horario_id === hid && p.dia === dia)) return [{ gerado: false, motivo: 'ja_existe', post_id: null }];
        const items = db.story_ciclo_item.filter((i) => i.category_id === cat.id)
          .sort((a, b) => (a.usado_em === null ? 0 : 1) - (b.usado_em === null ? 0 : 1) || Math.random() - 0.5);
        const it = items[0];
        if (!it) return [{ gerado: false, motivo: 'sem_itens', post_id: null }];
        it.usado_em = now();
        const post = this.buildRow('story_ciclo_posts', {
          account_id: cat.account_id, category_id: cat.id, horario_id: hid, item_id: it.id, dia,
          scheduled_at: new Date(`${dia}T${h.horario}-03:00`).toISOString(),
          media_url: it.media_url, media_path: it.media_path, media_type: it.media_type, thumbnail_data_url: it.thumbnail_data_url, status: 'pending',
        });
        db.story_ciclo_posts.push(post);
        return [{ gerado: true, motivo: 'gerado', post_id: post.id }];
      }
      case 'reivindicar_publicacao': {
        const slot = coerce('uuid', args.p_slot_id), acc = coerce('uuid', args.p_account_id), dia = coerce('date', args.p_scheduled_for);
        const ex = db.publish_log.find((l) => l.slot_id === slot && l.scheduled_for === dia);
        if (!ex) {
          db.publish_log.push(this.buildRow('publish_log', { slot_id: slot, account_id: acc, scheduled_for: dia, status: 'publishing', tentativas: 1, updated_at: now() }));
          return [{ reivindicado: true, tentativas: 1 }];
        }
        if (ex.status === 'error') {
          ex.status = 'publishing'; ex.updated_at = isoTs(Date.now()); ex.tentativas += 1;
          return [{ reivindicado: true, tentativas: ex.tentativas }];
        }
        return [{ reivindicado: false, tentativas: 0 }];
      }
      case 'reivindicar_ingestao_drive': case 'reivindicar_ingestao_story_drive': {
        const tbl = fn === 'reivindicar_ingestao_drive' ? 'drive_lock' : 'story_drive_lock';
        const acc = coerce('uuid', args.p_account_id), dia = coerce('date', args.p_dia);
        const ex = db[tbl].find((l) => l.account_id === acc && l.dia === dia);
        if (!ex) { db[tbl].push(this.buildRow(tbl, { account_id: acc, dia, status: 'processando' })); return [{ reivindicado: true }]; }
        if (ex.status === 'erro' || (ex.status === 'processando' && Date.now() - Date.parse(ex.updated_at) > 600000)) { ex.status = 'processando'; ex.updated_at = isoTs(Date.now()); return [{ reivindicado: true }]; }
        return [{ reivindicado: false }];
      }
      case 'trocar_item_story_ciclo': {
        const post = db.story_ciclo_posts.find((p) => p.id === args.p_post_id);
        if (!post) return [{ trocado: false }];
        const alt = db.story_ciclo_item.filter((i) => i.category_id === post.category_id && i.id !== post.item_id)
          .sort((a, b) => (a.usado_em || '').localeCompare(b.usado_em || ''))[0];
        if (!alt) return [{ trocado: false }];
        post.item_id = alt.id; post.media_url = alt.media_url; post.media_path = alt.media_path; post.media_type = alt.media_type; post.thumbnail_data_url = alt.thumbnail_data_url;
        alt.usado_em = isoTs(Date.now());
        return [{ trocado: true }];
      }
      case 'incrementar_uso_item_ciclo': {
        const it = db.story_ciclo_item.find((i) => i.id === args.p_item_id);
        if (it) it.vezes_usado += 1;
        return null; // void
      }
      case 'editar_post_do_feed': { // mirrors supabase/feed-editar-post.sql (server.js rolls everything back if it throws)
        const id = coerce('uuid', args.p_post_id); const contas = [...new Set((args.p_contas || []).map((c) => coerce('uuid', c)))];
        const post = db.feed_posts.find((p) => p.id === id);
        if (!post) return 'nao_existe';
        if (post.status !== 'pending' && post.status !== 'error') return 'ocupado';
        const falha = (m) => { throw new PgError(400, 'P0001', m); };
        if (contas.length === 0) falha('Escolha ao menos uma conta.');
        Object.assign(post, { caption: args.p_caption, scheduled_at: coerce('timestamptz', args.p_scheduled_at), colaboradores: args.p_colaboradores || [], status: 'pending', error_message: null, reivindicado_em: null });
        const doPost = () => db.feed_post_accounts.filter((a) => a.feed_post_id === id);
        for (const a of doPost()) if (a.status !== 'success' && !contas.includes(a.account_id)) this.deleteRow('feed_post_accounts', a);
        for (const a of doPost()) if (a.status !== 'success') Object.assign(a, { status: 'pending', tentativas: 0, error_message: null });
        const novas = contas.filter((c) => !doPost().some((a) => a.account_id === c));
        if (novas.length) this.insert('feed_post_accounts', novas.map((c) => ({ feed_post_id: id, account_id: c })), {});
        const midias = args.p_midias;
        if (midias === null || midias === undefined) return 'ok';
        if (!Array.isArray(midias) || midias.length < 1 || midias.length > 10) falha('De 1 a 10 mídias por publicação.');
        const dela = () => db.feed_post_media.filter((m) => m.feed_post_id === id);
        for (const m of dela()) if (!midias.some((e) => e.id === m.id)) this.deleteRow('feed_post_media', m);
        for (const m of dela()) m.position += 100;
        midias.forEach((e, i) => {
          if (e.id) { const m = dela().find((x) => x.id === e.id); if (m) Object.assign(m, { position: i, media_url: e.media_url ?? m.media_url, media_path: e.media_path ?? m.media_path }); }
          else this.insert('feed_post_media', [{ feed_post_id: id, position: i, media_url: e.media_url ?? null, media_path: e.media_path ?? null, media_type: e.media_type ?? null, thumbnail_data_url: e.thumbnail_data_url ?? null }], {});
        });
        if (dela().length !== midias.length) falha('Uma das mídias não é desta publicação.');
        if (!args.p_media_type) throw new PgError(400, '23502', 'null value in column "media_type" of relation "feed_posts" violates not-null constraint');
        Object.assign(post, { media_type: args.p_media_type, share_to_feed: args.p_media_type === 'REELS' }); this.checkRow('feed_posts', post);
        return 'ok';
      }
      case 'tentar_de_novo_no_feed': { // mirrors supabase/feed-editar-post.sql
        const post = db.feed_posts.find((p) => p.id === coerce('uuid', args.p_post_id));
        if (!post) return 'nao_existe';
        if (post.status !== 'pending' && post.status !== 'error') return 'ocupado';
        const alvo = db.feed_post_accounts.filter((a) => a.feed_post_id === post.id && (args.p_destinos || []).includes(a.id) && a.status !== 'success');
        if (alvo.length === 0) return 'ocupado';
        for (const a of alvo) Object.assign(a, { status: 'pending', tentativas: 0, error_message: null });
        const agora = isoTs(new Date());
        const quando = post.status === 'error' || Date.parse(post.scheduled_at) < Date.now() ? agora : post.scheduled_at;
        Object.assign(post, { status: 'pending', error_message: null, reivindicado_em: null, scheduled_at: quando });
        return 'ok';
      }
      case 'itens_ciclo_sem_backup': case 'itens_ciclo_para_restaurar': return [];
      default:
        throw new PgError(404, 'PGRST202', `Could not find the function public.${fn}(${Object.keys(args).join(', ')}) in the schema cache`, null, null);
    }
  }
}

module.exports = { Engine, PgError, parseParams, parseSelect, coerce, isoTs };
