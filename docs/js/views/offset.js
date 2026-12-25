import { h } from '../dom.js';
import { planOffset, totals } from '../ledger.js';
import { format } from '../money.js';
import { today } from '../time.js';
import { backBar, section, panel, badge, missing } from './parts.js';

export function offset(app, pid) {
  const p = app.person(pid);
  if (!p) return missing(app, 'overview', '找不到朋友');
  const claims = app.ledger.all.filter((c) => c.pid === pid);
  const plans = totals(claims, app.favourites).map((t) => [t, planOffset(claims, t.cur)]).filter(([, o]) => o);
  const run = async (button, o) => {
    button.disabled = true;
    await app.save({ put: { settlements: [{ id: crypto.randomUUID(), type: 'offset', pid, date: today(), ...o, note: '', createdAt: Date.now() }] } });
    const text = `已抵銷 ${format(o.amount, o.cur)}。`;
    if (plans.length > 1) app.replace(`offset-${pid}`, text); else app.back(`person-${pid}`, text);
  };
  const side = (o, dir) => o.items.map((i) => [i, app.ledger.claims.get(i.claim)]).filter(([, c]) => c.dir === dir).map(([i, c]) => {
    const left = c.remaining - i.amount;
    return h('div', { class: 'row' }, h('span', { class: 'row-main' }, h('b', {}, c.title), format(i.amount, i.cur)), h('span', { class: 'row-sub' }, h('span', {}, left ? `尚欠 ${format(left, i.cur)}` : ''), badge(left ? 'partial' : 'settled')));
  });
  return h('div', {}, backBar(app, `person-${pid}`), h('div', { class: 'page' }, h('h1', {}, '互相抵銷'),
    h('p', { class: 'fine' }, '同一貨幣才可抵銷。按下按鈕前，不會改動任何賬目。'),
    plans.length ? plans.map(([t, o]) => section(o.cur, panel(
      h('h3', {}, `${p.name}欠我 ${format(t.in, t.cur)}`), side(o, 'in'), h('h3', {}, `我欠${p.name} ${format(t.out, t.cur)}`), side(o, 'out'),
      h('p', { class: `debt ${t.net > 0 ? 'in' : 'out'}` }, '抵銷後', h('b', {}, t.net === 0 ? '兩清' : `${t.net > 0 ? `${p.name}欠我` : `我欠${p.name}`} ${format(Math.abs(t.net), t.cur)}`)),
      h('div', { class: 'stack' }, h('button', { type: 'button', class: 'btn primary', onclick: (e) => run(e.currentTarget, o) }, `抵銷 ${format(o.amount, o.cur)}`))))) : h('p', { class: 'none' }, '沒有可以抵銷的賬。')));
}
