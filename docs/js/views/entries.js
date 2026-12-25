import { h } from '../dom.js';
import { claimsOfEntry, entryStatus, owed, ME } from '../ledger.js';
import { plain, currencyName } from '../money.js';
import { head, entryRow, nameOf, STATUS } from './parts.js';

const PAGE = 60;
export const blankFilter = () => ({ q: '', status: '', dir: '', pid: '', event: '', cur: '', shown: 0 });

export function entries(app) {
  const { filter } = app;
  const all = [...app.data.entries].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
    .map((e) => { const claims = claimsOfEntry(app.ledger, e.id); return { e, claims, status: entryStatus(claims), hay: [e.title, e.note, app.event(e.eventId)?.name, e.date, e.cur, plain(e.total, e.cur), ...claims.map((c) => nameOf(app, c.pid))].filter(Boolean).join(' ').toLowerCase() }; });
  const results = h('div', { class: 'results' });
  const count = h('p', { class: 'fine', role: 'status' });
  const states = { '': '全部', ...STATUS };
  const tabs = Object.fromEntries(Object.entries(states).map(([k, t]) => [k, h('button', { type: 'button', onclick: () => { filter.status = k; filter.shown = 0; show(); } }, t)]));

  const show = () => {
    const words = filter.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = all.filter((x) => (!filter.status || x.status === filter.status)
      && (!filter.dir || (x.e.payer === ME) === (filter.dir === 'in'))
      && (!filter.pid || x.claims.some((c) => c.pid === filter.pid))
      && (!filter.event || x.e.eventId === filter.event)
      && (!filter.cur || x.e.cur === filter.cur || owed(x.e).cur === filter.cur)
      && words.every((w) => x.hay.includes(w)));
    for (const [k, b] of Object.entries(tabs)) b.setAttribute('aria-pressed', String(k === filter.status));
    const active = Object.entries(blankFilter()).some(([k, v]) => k !== 'shown' && filter[k] !== v);
    count.replaceChildren(...(active ? [`找到 ${list.length} 筆。`, h('button', { type: 'button', class: 'link', onclick: clear }, '清除篩選')] : []));
    results.replaceChildren();
    if (!list.length) { results.append(h('p', { class: 'none' }, all.length ? '沒有符合的賬目。' : '還沒有賬目。按右下角的加號新增。')); return; }
    const months = new Map();
    const stop = Math.max(PAGE, filter.shown);
    for (const { e } of list.slice(0, stop)) {
      const m = e.date.slice(0, 7);
      if (!months.has(m)) {
        months.set(m, h('div', { class: 'panel list' }));
        results.append(h('h2', {}, `${Number(m.slice(0, 4))}年${Number(m.slice(5))}月`), months.get(m));
      }
      months.get(m).append(entryRow(app, e));
    }
    if (list.length > stop) results.append(h('button', { type: 'button', class: 'btn more', onclick: () => { filter.shown = stop + PAGE; show(); } }, `再顯示（還有 ${list.length - stop} 筆）`));
  };

  const search = h('input', { type: 'search', id: 'q', placeholder: '搜尋項目、朋友、金額', 'aria-label': '搜尋賬目', autocomplete: 'off', enterkeyhint: 'search', value: filter.q });
  let wait;
  search.addEventListener('input', () => { filter.q = search.value; filter.shown = 0; clearTimeout(wait); wait = setTimeout(show, 120); });
  const select = (key, label, options) => {
    const el = h('select', { id: `by-${key}`, 'aria-label': label, onchange: () => { filter[key] = el.value; filter.shown = 0; el.classList.toggle('on', !!el.value); show(); } }, h('option', { value: '' }, label), options.map(([v, t]) => h('option', { value: v }, t)));
    el.value = filter[key];
    if (el.value !== filter[key]) { filter[key] = ''; el.value = ''; }
    el.classList.toggle('on', !!el.value);
    return el;
  };
  const curs = [...new Set(all.flatMap(({ e }) => [e.cur, owed(e).cur]))];
  const people = [...new Set(all.flatMap((x) => x.claims.map((c) => c.pid)))].map((id) => [id, nameOf(app, id)]).sort((a, b) => a[1].localeCompare(b[1], 'zh-Hant'));
  const controls = [
    select('dir', '方向', [['in', '欠我'], ['out', '我欠']]),
    select('pid', '朋友', people),
    select('event', '活動', app.data.events.map((e) => [e.id, e.name])),
    select('cur', '貨幣', curs.map((c) => [c, `${c} ${currencyName(c)}`])),
  ];
  function clear() {
    Object.assign(filter, blankFilter());
    search.value = '';
    for (const c of controls) { c.value = ''; c.classList.remove('on'); }
    show();
  }
  show();
  return h('div', {}, head('賬目'), h('div', { class: 'page' }, h('div', { class: 'filters' }, search, h('div', { class: 'segmented', role: 'group', 'aria-label': '狀態' }, Object.values(tabs)), controls), count, results));
}
