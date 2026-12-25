import { h, icon, askDialog } from '../dom.js';
import { digits, CURRENCIES, currencyName } from '../money.js';
import { ME, isOther, owed, entryStatus, claimsOfEntry } from '../ledger.js';
import { shortDay } from '../time.js';

export const panel = (...body) => h('div', { class: 'panel' }, body);
export const head = (title, ...right) => h('header', { class: 'head page' }, h('h1', {}, title), right);
export const section = (title, ...body) => h('section', {}, h('h2', {}, title), body);
export const backBar = (app, fallback, ...right) => h('header', { class: 'bar' },
  h('button', { type: 'button', class: 'round', 'aria-label': '返回', onclick: () => app.back(fallback) }, icon('back')), right);
export const missing = (app, fallback, title) => h('div', {}, backBar(app, fallback), h('div', { class: 'page' }, h('h1', {}, title)));

export const money = (minor, cur, cls = '') => h('span', { class: `money ${cls}` }, h('small', {}, cur), '\u00a0', digits(minor, cur));

export const STATUS = { open: '未還', partial: '部分已還', settled: '已還清' };
export const badge = (status) => h('span', { class: `status ${status}` }, icon(status), STATUS[status]);

export const nameOf = (app, who) => (who === ME ? '我' : isOther(who) ? `其他人 ${who.slice(6)}` : app.person(who)?.name ?? '？');

/** The passbook: what is owed each way, one line per currency and never added together. */
export const passbook = (rows) => h('table', { class: 'passbook owed' },
  h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '貨幣'), h('th', { scope: 'col' }, '欠我'), h('th', { scope: 'col' }, '我欠'))),
  h('tbody', {}, rows.map((t) => h('tr', {}, h('th', { scope: 'row' }, t.cur, h('small', {}, currencyName(t.cur))),
    [t.in, t.out].map((x) => h('td', { class: x ? null : 'zero' }, x ? digits(x, t.cur) : '–'))))));

const net = (dir, text, amount, cur) => h('span', { class: `net ${dir}` }, h('span', { class: 'way' }, text), money(amount, cur));

/** One friend’s balance, a line for each currency. Debts both ways are set against each other, and both are shown. */
export const nets = (rows) => h('span', { class: 'nets' }, rows.map((t) => {
  if (t.net === 0) return net('', '可抵銷', t.in, t.cur);
  const both = t.in > 0 && t.out > 0;
  return [net(t.net > 0 ? 'in' : 'out', `${both ? '相減後' : ''}${t.net > 0 ? '欠我' : '我欠'}`, Math.abs(t.net), t.cur),
    both && h('small', { class: 'both' }, `欠我 ${digits(t.in, t.cur)} · 我欠 ${digits(t.out, t.cur)}`)];
}));

/** Debts with several friends, each way on its own line: what one friend owes can’t pay another. */
export const debts = (rows) => h('span', { class: 'nets' }, rows.map((t) => [
  t.in > 0 && net('in', '欠我', t.in, t.cur), t.out > 0 && net('out', '我欠', t.out, t.cur)]));

export function entryRow(app, e) {
  const claims = claimsOfEntry(app.ledger, e.id);
  const status = entryStatus(claims);
  const left = claims.reduce((a, c) => a + c.remaining, 0);
  const names = [...new Set(claims.map((c) => nameOf(app, c.pid)))].join('、');
  return h('a', { class: `row ${status}`, href: `#entry-${e.id}` },
    h('span', { class: 'row-main' }, h('b', {}, e.title), money(e.total, e.cur)),
    h('span', { class: 'row-sub' }, h('span', {}, `${shortDay(e.date)} · ${e.payer === ME ? `我付，${names}欠我` : `${names}付，我欠`}`), badge(status)),
    status === 'partial' && h('span', { class: 'row-sub' }, h('span', {}, '尚欠'), money(left, owed(e).cur)));
}

/** One debt, on a friend's page. */
export function claimRow(app, c) {
  return h('a', { class: `row ${c.status}`, href: c.entry ? `#entry-${c.entry.id}` : `#settle-${c.settlement.id}` },
    h('span', { class: 'row-main' }, h('b', {}, c.title), money(c.status === 'settled' ? c.amount : c.remaining, c.cur)),
    h('span', { class: 'row-sub' }, h('span', {}, `${shortDay(c.date)}${c.status === 'partial' ? ` · 原欠 ${digits(c.amount, c.cur)}` : ''}`), badge(c.status)));
}

export function settlementRow(app, s, name = false) {
  const who = nameOf(app, s.pid);
  const text = s.type === 'offset' ? `${name ? `與${who}` : ''}互相抵銷` : s.dir === 'in' ? `${who}還我` : `我還${who}`;
  return h('a', { class: 'row', href: `#settle-${s.id}` }, h('span', { class: 'row-main' }, h('b', {}, text), money(s.amount, s.cur)),
    h('span', { class: 'row-sub' }, h('span', {}, shortDay(s.date), s.note ? ` · ${s.note}` : '')));
}

export const choice = (options, chosen, pick, label) => h('div', { class: 'segmented', role: 'group', 'aria-label': label },
  options.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === chosen), onclick: () => pick(v) }, t)));

export const chip = (label, on, onclick, props = {}) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(on), onclick, ...props }, label);

/** The usual currencies as buttons, the rest in a menu. */
export function currencyPicker(app, value, pick, id) {
  const usual = app.favourites.includes(value) ? app.favourites : [...app.favourites, value];
  const rest = Object.keys(CURRENCIES).filter((c) => !usual.includes(c));
  const menu = h('select', { id: `${id}-more`, class: 'chip', 'aria-label': '其他貨幣', onchange: () => menu.value && pick(menu.value) },
    h('option', { value: '' }, '其他'), rest.map((c) => h('option', { value: c }, `${c} ${currencyName(c)}`)));
  return h('div', { class: 'currencies', role: 'group', 'aria-label': '貨幣' }, usual.map((c) => chip(c, c === value, () => pick(c), { title: currencyName(c) })), menu);
}

/** Ask for a new friend's name and save it. Resolves the friend, or null. */
export async function addPerson(app) {
  const v = await askDialog({ title: '新朋友', yes: '新增', fields: [{ name: 'name', label: '名稱', max: 60 }], check: (x) => nameProblem(app, x.name) });
  if (!v) return null;
  const p = { id: crypto.randomUUID(), name: v.name, archived: false };
  await app.save({ put: { people: [p] } });
  return p;
}
export function nameProblem(app, name, self = null) {
  if (!name) return '請輸入名稱。';
  if (name === '我') return '請用另一個名稱，「我」代表你自己。';
  const same = app.data.people.find((p) => p.name === name && p.id !== self);
  return same ? `已有一位${name}${same.archived ? '（已封存）' : ''}，請用另一個名稱。` : null;
}

export async function askEvent(app, e = null) {
  const v = await askDialog({
    title: e ? '修改活動' : '新活動', yes: e ? '儲存' : '新增',
    fields: [{ name: 'name', label: '名稱', max: 80, value: e?.name, placeholder: '例如：東京 2027' }, { name: 'start', label: '開始日期（可不填）', type: 'date', value: e?.start }, { name: 'end', label: '結束日期（可不填）', type: 'date', value: e?.end }],
    check: (x) => (!x.name ? '請輸入活動名稱。' : x.start && x.end && x.end < x.start ? '結束日期不可早於開始日期。' : null),
  });
  if (!v) return null;
  const next = { id: e?.id ?? crypto.randomUUID(), name: v.name, start: v.start || null, end: v.end || null };
  await app.save({ put: { events: [next] } });
  return next;
}
export const eventDays = (e) => (!e.start && !e.end ? '' : e.start && e.end && e.start !== e.end ? `${shortDay(e.start)}至${shortDay(e.end)}` : shortDay(e.start ?? e.end));
