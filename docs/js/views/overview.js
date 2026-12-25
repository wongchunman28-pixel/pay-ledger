import { h, icon } from '../dom.js';
import { totals } from '../ledger.js';
import { stamp, shortDay } from '../time.js';
import { head, section, panel, passbook, nets, nameOf, money } from './parts.js';

export function overview(app) {
  const open = app.ledger.all.filter((c) => c.remaining > 0);
  const rows = totals(open, app.favourites);
  const top = head('代付簿', h('a', { class: 'round', href: '#settings', 'aria-label': '設定' }, icon('settings')));

  const install = app.needsInstall && h('aside', { class: 'note' }, h('strong', {}, '請先加到主畫面'),
    h('p', {}, '在 Safari 按分享，再按「加入主畫面」，然後從圖示開啟。安裝後的 App 有自己的資料，在 Safari 這裡記的賬不會帶過去。'));
  const remind = app.remindBackup && h('aside', { class: 'note' }, h('strong', {}, '是時候備份'),
    h('p', {}, `${app.backupAt ? `上次備份是 ${stamp(app.backupAt)}，之後有新改動。` : '你還沒有備份過。'}賬目只存在這部手機。`), h('a', { class: 'btn small', href: '#settings' }, '去備份'));

  if (!app.data.entries.length) {
    return h('div', {}, top, h('div', { class: 'page' }, install, remind,
      h('div', { class: 'hero blank' }, h('p', { class: 'lead' }, '記下第一筆代付'), h('p', {}, '你代朋友付的、朋友代你付的，或一起分攤的，都可以記。每種貨幣分開計算。'), h('a', { class: 'btn', href: '#new' }, '新增賬目')),
      h('p', { class: 'fine' }, '轉用新手機？', h('a', { href: '#settings' }, '還原備份'))));
  }

  const mine = open.filter((c) => c.dir === 'out');
  const friends = app.friends().map((p) => [p, totals(open.filter((c) => c.pid === p.id), app.favourites)]);
  const active = friends.filter(([, t]) => t.length);
  // Before paying: the friend may owe the owner in the same currency.
  const owesMe = (c) => open.some((x) => x.dir === 'in' && x.pid === c.pid && x.cur === c.cur);
  const clear = friends.filter(([, t]) => !t.length);
  // An archived friend with an open debt still has to be seen.
  for (const p of app.data.people.filter((x) => x.archived)) {
    const t = totals(open.filter((c) => c.pid === p.id), app.favourites);
    if (t.length) active.push([p, t]);
  }

  return h('div', {}, top, h('div', { class: 'page' }, install, remind,
    h('div', { class: 'hero' }, rows.length ? passbook(rows) : [h('p', { class: 'lead' }, '全部已還清'), h('p', {}, '沒有人欠你，你也沒有欠人。')]),
    active.length > 0 && section('未清的朋友', h('div', { class: 'panel list' }, active.map(([p, t]) => h('a', { class: 'row person', href: `#person-${p.id}` }, h('b', {}, p.name), nets(t))))),
    mine.length > 0 && section('我要還的', h('div', { class: 'panel list' }, mine.map((c) => h('div', { class: 'row todo' },
      h('a', { href: c.entry ? `#entry-${c.entry.id}` : `#settle-${c.settlement.id}` }, h('b', {}, c.title), h('small', {}, `${shortDay(c.date)} · 還給${nameOf(app, c.pid)}`)),
      money(c.remaining, c.cur),
      h('button', { type: 'button', class: 'btn small', 'aria-label': `還款：${c.title}`, onclick: () => app.go(`pay-${c.pid}`, { dir: 'out', claims: [c.id] }) }, '還款'),
      owesMe(c) && h('a', { class: 'hint', href: `#offset-${c.pid}` }, `${nameOf(app, c.pid)}也欠你 ${c.cur}，可先互相抵銷`))))),
    clear.length > 0 && section('已清的朋友', panel(h('div', { class: 'chips wrap' }, clear.map(([p]) => h('a', { class: 'chip', href: `#person-${p.id}` }, p.name)))))));
}
