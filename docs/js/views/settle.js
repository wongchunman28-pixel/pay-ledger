import { h, confirmDialog } from '../dom.js';
import { creditOf } from '../ledger.js';
import { format } from '../money.js';
import { shortDay } from '../time.js';
import { backBar, section, panel, money, nameOf, missing } from './parts.js';

export function settle(app, id) {
  const s = app.settlement(id);
  if (!s) return missing(app, 'overview', '找不到還款紀錄');
  const who = nameOf(app, s.pid);
  const title = s.type === 'offset' ? `與${who}互相抵銷` : s.dir === 'in' ? `${who}還我` : `我還${who}`;
  const credit = app.ledger.claims.get(`c:${id}`);
  const used = credit?.history.length > 0;
  const undo = async () => {
    if (!await confirmDialog({ title: '撤銷這次紀錄？', body: '相關的賬會回復到之前的未還狀態。', yes: '撤銷', danger: true })) return;
    await app.save({ del: { settlements: [id] } });
    app.back(`person-${s.pid}`, '已撤銷。');
  };
  const fact = (k, v) => v && h('div', {}, h('dt', {}, k), h('dd', {}, v));
  return h('div', {}, backBar(app, `person-${s.pid}`), h('div', { class: 'page' }, h('h1', {}, title), h('p', { class: 'figure' }, money(s.amount, s.cur)),
    s.items.length > 0 && section('抵銷了', h('div', { class: 'panel list' }, s.items.map((i) => {
      const c = app.ledger.claims.get(i.claim);
      return h('a', { class: 'row', href: c.entry ? `#entry-${c.entry.id}` : `#settle-${c.settlement.id}` }, h('span', { class: 'row-main' }, h('b', {}, c.title), money(i.amount, i.cur)),
        h('span', { class: 'row-sub' }, h('span', {}, shortDay(c.date), i.waived ? ` · 豁免 ${format(i.waived, i.cur)}` : '')));
    }))),
    section('詳情', panel(h('dl', { class: 'facts' }, fact('朋友', h('a', { href: `#person-${s.pid}` }, who)), fact('日期', shortDay(s.date)),
      (s.legs ?? []).filter((l) => l.source !== 'same').map((l) => fact(`${l.cur} 匯率`, [`1 ${l.cur} = ${l.rate} ${s.cur}`, h('small', {}, l.source === 'market' ? `${l.rateDate ? shortDay(l.rateDate) : ''}市場參考匯率` : '自行輸入'), h('small', {}, `${format(l.used, s.cur)} 抵 ${format(l.covered, l.cur)}`)])),
      creditOf(s) > 0 && fact('多付', `${format(creditOf(s), s.cur)}${credit.remaining ? '' : '（已用）'}`), s.dropped > 0 && fact('不用退回', format(s.dropped, s.cur)), fact('備註', s.note)))),
    used ? h('p', { class: 'fine' }, '這次多付的款項已用來抵銷其他賬，請先撤銷那一次紀錄。') : h('button', { type: 'button', class: 'btn danger-text', onclick: undo }, '撤銷這次紀錄')));
}
