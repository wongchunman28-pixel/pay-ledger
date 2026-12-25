import { h, confirmDialog } from '../dom.js';
import { totals, claimsOfEntry, ME } from '../ledger.js';
import { digits, currencyName } from '../money.js';
import { head, backBar, section, entryRow, debts, askEvent, eventDays, missing } from './parts.js';

const newest = (a, b) => (b.start ?? b.end ?? '9999').localeCompare(a.start ?? a.end ?? '9999') || a.name.localeCompare(b.name, 'zh-Hant');

export function events(app) {
  const add = async () => { const e = await askEvent(app); if (e) app.go(`event-${e.id}`); };
  const list = [...app.data.events].sort(newest);
  return h('div', {}, head('活動', h('button', { type: 'button', class: 'btn small', onclick: add }, '新活動')), h('div', { class: 'page' },
    list.length ? h('div', { class: 'panel list' }, list.map((e) => {
      const mine = app.data.entries.filter((x) => x.eventId === e.id);
      const open = totals(mine.flatMap((x) => claimsOfEntry(app.ledger, x.id)), app.favourites);
      return h('a', { class: 'row person', href: `#event-${e.id}` }, h('span', {}, h('b', {}, e.name), h('small', {}, [eventDays(e), `${mine.length} 筆賬`].filter(Boolean).join(' · '))), open.length ? debts(open) : mine.length > 0 && h('span', { class: 'fine' }, '已全部還清'));
    })) : h('p', { class: 'none' }, '把一次旅行或聚會的賬歸在一起，就能看到總額和未清的欠款。')));
}

export function event(app, id) {
  const e = app.event(id);
  if (!e) return missing(app, 'events', '找不到活動');
  const list = app.data.entries.filter((x) => x.eventId === id).sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
  const sums = new Map();
  for (const x of list) {
    const s = sums.get(x.cur) ?? { total: 0, mine: 0 };
    s.total += x.total;
    s.mine += x.shares.find((p) => p.who === ME)?.amount ?? 0;
    sums.set(x.cur, s);
  }
  const order = [...sums.keys()].sort((a, b) => (app.favourites.indexOf(a) + 1 || 99) - (app.favourites.indexOf(b) + 1 || 99));
  const open = totals(list.flatMap((x) => claimsOfEntry(app.ledger, x.id)), app.favourites);
  const remove = async () => {
    if (!await confirmDialog({ title: `刪除「${e.name}」？`, body: list.length ? `只刪除活動名稱，裡面的 ${list.length} 筆賬會保留。` : '這個活動沒有賬目。', yes: '刪除活動', danger: true })) return;
    await app.save({ put: { entries: list.map((x) => ({ ...x, eventId: null })) }, del: { events: [id] } }, app.lastEvent === id ? { lastEvent: null } : {});
    app.back('events', '已刪除活動。');
  };
  return h('div', {}, backBar(app, 'events', h('button', { type: 'button', class: 'btn small', onclick: async () => { if (await askEvent(app, e)) app.refresh(); } }, '修改')), h('div', { class: 'page' },
    h('h1', {}, e.name), h('p', { class: 'fine' }, [eventDays(e), `${list.length} 筆賬`].filter(Boolean).join(' · ')),
    list.length > 0 && h('div', { class: 'hero' }, h('table', { class: 'passbook' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '貨幣'), h('th', { scope: 'col' }, '總額'), h('th', { scope: 'col' }, '我的份額'))),
      h('tbody', {}, order.map((c) => h('tr', {}, h('th', { scope: 'row' }, c, h('small', {}, currencyName(c))), h('td', {}, digits(sums.get(c).total, c)), h('td', { class: sums.get(c).mine ? null : 'zero' }, digits(sums.get(c).mine, c))))))),
    list.length > 0 && section('未清欠款', h('div', { class: 'panel' }, open.length ? debts(open) : '已全部還清。')),
    h('div', { class: 'stack' }, h('button', { type: 'button', class: 'btn primary', onclick: () => app.go('new', { eventId: id }) }, '在這個活動記賬')),
    list.length > 0 && section('賬目', h('div', { class: 'panel list' }, list.map((x) => entryRow(app, x)))),
    h('button', { type: 'button', class: 'btn danger-text', onclick: remove }, '刪除活動')));
}
