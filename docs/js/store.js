// Everything the app remembers, in IndexedDB on this device.
import { isCurrency, parseRate, FAVOURITES } from './money.js';
import { METHODS } from './split.js';
import { derive, isOther, ME } from './ledger.js';
import { isDay } from './time.js';

const DB = 'pay-ledger';
const BACKUP_FORMAT = 'pay-ledger-backup';
export const KINDS = ['people', 'events', 'entries', 'settlements'];
const STORES = [...KINDS, 'meta'];
const META = ['favourites', 'lastCur', 'lastEvent', 'backupAt', 'dirtySince'];
let db;

export const empty = () => ({ people: [], events: [], entries: [], settlements: [] });

const request = (r) => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
const finished = (tx) => new Promise((ok, fail) => {
  tx.oncomplete = () => ok();
  tx.onabort = tx.onerror = () => fail(tx.error ?? new Error('儲存中斷。'));
});

async function open() {
  if (db) return db;
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => {
    for (const k of KINDS) r.result.createObjectStore(k, { keyPath: 'id' });
    r.result.createObjectStore('meta');
  };
  db = await request(r);
  // iOS can drop the connection of a suspended app; open a new one next time.
  db.onclose = () => { db = null; };
  db.onversionchange = () => { db.close(); db = null; };
  return db;
}

async function write(fn) {
  let d = await open();
  let tx;
  try { tx = d.transaction(STORES, 'readwrite'); } catch (e) {
    if (e.name !== 'InvalidStateError') throw e;
    db = null;
    d = await open();
    tx = d.transaction(STORES, 'readwrite');
  }
  const done = finished(tx);
  fn((k) => tx.objectStore(k));
  await done;
}

export async function load() {
  const tx = (await open()).transaction(STORES);
  const lists = await Promise.all(KINDS.map((k) => request(tx.objectStore(k).getAll())));
  const meta = await Promise.all(META.map((k) => request(tx.objectStore('meta').get(k))));
  const m = Object.fromEntries(META.map((k, i) => [k, meta[i] ?? null]));
  return { data: Object.fromEntries(KINDS.map((k, i) => [k, lists[i]])), ...m, favourites: m.favourites ?? FAVOURITES };
}

/** change: { put: { entries: [...] }, del: { entries: [ids] } }. All or nothing, in one transaction. */
export const commit = (change, meta = {}) => write((s) => {
  for (const [k, list] of Object.entries(change.put ?? {})) for (const x of list) s(k).put(x);
  for (const [k, ids] of Object.entries(change.del ?? {})) for (const id of ids) s(k).delete(id);
  for (const [k, v] of Object.entries(meta)) s('meta').put(v, k);
});
export const saveMeta = (meta) => commit({}, meta);

/** The data as it will be after a change, without touching the old. */
export function apply(data, change) {
  const next = { ...data };
  for (const k of KINDS) {
    const put = change.put?.[k] ?? [];
    const gone = new Set([...(change.del?.[k] ?? []), ...put.map((x) => x.id)]);
    if (gone.size) next[k] = [...data[k].filter((x) => !gone.has(x.id)), ...put];
  }
  return next;
}

export const replaceAll = (data, favourites, at) => write((s) => {
  for (const k of KINDS) { s(k).clear(); for (const x of data[k]) s(k).put(x); }
  s('meta').clear();
  s('meta').put(favourites, 'favourites');
  if (at) s('meta').put(at, 'backupAt');
});

export const makeBackup = (data, favourites, now = new Date()) => JSON.stringify({ format: BACKUP_FORMAT, version: 1, savedAt: now.toISOString(), favourites, ...Object.fromEntries(KINDS.map((k) => [k, data[k]])) });

// ---- checking a backup
const must = (ok) => { if (!ok) throw new Error('bad'); };
const text = (v, max = 2000) => { must(typeof v === 'string' && v.length <= max); return v; };
const id = (v) => { must(typeof v === 'string' && /^[\w-]{1,64}$/.test(v)); return v; };
const whole = (v, min = 0) => { must(Number.isSafeInteger(v) && v >= min); return v; };
const cur = (v) => { must(isCurrency(v)); return v; };
const day = (v) => { must(isDay(v)); return v; };
const list = (v) => { must(Array.isArray(v)); return v; };
const rate = (v) => { must(typeof v === 'string' && parseRate(v) === v); return v; };
const maybe = (v, f) => (v == null ? null : f(v));
const total = (shares) => shares.reduce((a, s) => a + s.amount, 0);

const READ = {
  people: (p) => ({ id: id(p.id), name: text(p.name, 60), archived: p.archived === true }),
  events: (e) => ({ id: id(e.id), name: text(e.name, 80), start: maybe(e.start, day), end: maybe(e.end, day) }),
  entries: (e) => {
    const shares = (l) => list(l).map((s) => ({ who: id(s.who), amount: whole(s.amount) }));
    const out = {
      id: id(e.id), date: day(e.date), title: text(e.title, 120), payer: id(e.payer), cur: cur(e.cur), total: whole(e.total, 1),
      method: e.method, parts: list(e.parts).map((p) => ({ who: id(p.who), ...(p.value == null ? {} : { value: whole(p.value) }) })), common: whole(e.common ?? 0), shares: shares(e.shares),
      charged: maybe(e.charged, (c) => ({ cur: cur(c.cur), total: whole(c.total, 1), shares: shares(c.shares) })),
      eventId: maybe(e.eventId, id), note: text(e.note ?? ''), createdAt: whole(e.createdAt),
    };
    must(Object.hasOwn(METHODS, e.method) && total(out.shares) === out.total && (!out.charged || total(out.charged.shares) === out.charged.total));
    must(new Set(out.shares.map((s) => s.who)).size === out.shares.length);
    return out;
  },
  settlements: (s) => {
    must(['payment', 'offset'].includes(s.type));
    const items = list(s.items).map((i) => ({ claim: text(i.claim, 140), cur: cur(i.cur), amount: whole(i.amount), ...(i.waived ? { waived: whole(i.waived) } : {}) }));
    const base = { id: id(s.id), type: s.type, pid: id(s.pid), date: day(s.date), cur: cur(s.cur), amount: whole(s.amount, 1), items, note: text(s.note ?? ''), createdAt: whole(s.createdAt) };
    if (s.type === 'offset') return base;
    must(['in', 'out'].includes(s.dir));
    const legs = list(s.legs).map((l) => {
      must(['same', 'market', 'manual'].includes(l.source));
      return { cur: cur(l.cur), covered: whole(l.covered), used: whole(l.used), rate: rate(l.rate), source: l.source, ...(l.source === 'same' ? {} : { rateDate: maybe(l.rateDate, day) }) };
    });
    return { ...base, dir: s.dir, legs, dropped: whole(s.dropped ?? 0) };
  },
};
const NAMES = { people: '朋友', events: '活動', entries: '賬目', settlements: '還款紀錄' };

/** Check a backup fully before anything is replaced. */
export function readBackup(source) {
  let b;
  try { b = JSON.parse(source); } catch { throw new Error('這不是代付簿的備份檔。'); }
  if (b?.format !== BACKUP_FORMAT) throw new Error('這不是代付簿的備份檔。');
  if (b.version !== 1) throw new Error('這個備份來自較新的版本。請先更新 App，再試一次。');
  const data = {};
  for (const k of KINDS) {
    if (!Array.isArray(b[k])) throw new Error('備份檔不完整，沒有還原任何資料。');
    const seen = new Set();
    data[k] = b[k].map((x, i) => {
      try {
        const r = READ[k](x);
        must(!seen.has(r.id) && r.id !== ME && !isOther(r.id));
        seen.add(r.id);
        return r;
      } catch { throw new Error(`備份檔的第 ${i + 1} 項${NAMES[k]}已損壞，沒有還原任何資料。`); }
    });
  }
  const events = new Set(data.events.map((e) => e.id));
  for (const e of data.entries) if (e.eventId && !events.has(e.eventId)) e.eventId = null;
  if (derive(data).problems.length) throw new Error('備份檔的賬目和還款對不上，沒有還原任何資料。');
  const favourites = Array.isArray(b.favourites) ? [...new Set(b.favourites.filter(isCurrency))] : [];
  return { data, favourites: favourites.length ? favourites : FAVOURITES, savedAt: typeof b.savedAt === 'string' && !Number.isNaN(Date.parse(b.savedAt)) ? Date.parse(b.savedAt) : null };
}
