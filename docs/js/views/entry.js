import { h, confirmDialog } from '../dom.js';
import { claimsOfEntry, entryStatus, ME, isOther } from '../ledger.js';
import { format } from '../money.js';
import { METHODS } from '../split.js';
import { shortDay } from '../time.js';
import { backBar, section, panel, badge, money, nameOf, settlementRow, missing } from './parts.js';

export function entry(app, id) {
  const e = app.entry(id);
  if (!e) return missing(app, 'entries', '找不到賬目');
  const claims = claimsOfEntry(app.ledger, id);
  const history = [...new Set(claims.flatMap((c) => c.history.map((x) => x.settlement)))].sort((a, b) => b.createdAt - a.createdAt);
  const cur = (e.charged ?? e).cur;
  const others = e.shares.filter((s) => isOther(s.who));
  const remove = async () => {
    if (!await confirmDialog({ title: '刪除這筆賬？', body: `「${e.title}」${format(e.total, e.cur)} 會永久刪除。`, yes: '刪除', danger: true })) return;
    await app.save({ del: { entries: [id] } });
    app.back('entries', '已刪除賬目。');
  };
  const fact = (k, v) => v && h('div', {}, h('dt', {}, k), h('dd', {}, v));
  return h('div', {}, backBar(app, 'entries', h('a', { class: 'btn small', href: `#edit-${id}` }, '修改')), h('div', { class: 'page' },
    h('div', { class: 'title' }, h('h1', {}, e.title), badge(entryStatus(claims))),
    h('p', { class: 'figure' }, money(e.total, e.cur)),
    section(e.payer === ME ? '誰欠我' : '我欠誰', h('div', { class: 'panel list' }, claims.map((c) => h('div', { class: 'row claim' },
      h('span', { class: 'row-main' }, h('a', { href: `#person-${c.pid}` }, h('b', {}, nameOf(app, c.pid))), money(c.amount, c.cur)),
      h('span', { class: 'row-sub' }, h('span', {}, c.status === 'open' ? '' : [c.paid > 0 && `已還 ${format(c.paid, c.cur)}`, c.waived > 0 && `豁免 ${format(c.waived, c.cur)}`, c.remaining > 0 && `尚欠 ${format(c.remaining, c.cur)}`].filter(Boolean).join('，')), badge(c.status)),
      c.remaining > 0 && h('button', { type: 'button', class: 'btn small', onclick: () => app.go(`pay-${c.pid}`, { dir: c.dir, claims: [c.id] }) }, c.dir === 'in' ? `記錄${nameOf(app, c.pid)}還款` : '記錄我已還款'))))),
    history.length > 0 && section('還款紀錄', h('div', { class: 'panel list' }, history.map((s) => settlementRow(app, s, true)))),
    section('詳情', panel(h('dl', { class: 'facts' },
      fact('付款人', nameOf(app, e.payer)), fact('日期', shortDay(e.date)), fact('分法', METHODS[e.method]),
      e.charged && fact('實際扣賬', format(e.charged.total, cur)),
      fact('各人份額', [...e.shares.filter((s) => !isOther(s.who)).map((s, i) => h('div', {}, `${nameOf(app, s.who)} ${format(s.amount, e.cur)}`)), others.length > 0 && h('div', {}, `其他 ${others.length} 人 ${format(others.reduce((a, s) => a + s.amount, 0), e.cur)}`)]),
      e.eventId && fact('活動', h('a', { href: `#event-${e.eventId}` }, app.event(e.eventId).name)), fact('備註', e.note && h('span', { class: 'notes' }, e.note))))),
    history.length ? h('p', { class: 'fine' }, '要刪除這筆賬，請先撤銷上面的還款紀錄。') : h('button', { type: 'button', class: 'btn danger-text', onclick: remove }, '刪除賬目')));
}
