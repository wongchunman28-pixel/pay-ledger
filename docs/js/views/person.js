import { h, toast, askDialog, confirmDialog } from '../dom.js';
import { totals, planOffset } from '../ledger.js';
import { statement } from '../statement.js';
import { today } from '../time.js';
import { backBar, section, passbook, claimRow, settlementRow, nameProblem, missing } from './parts.js';

export function person(app, id) {
  const p = app.person(id);
  if (!p) return missing(app, 'overview', '找不到朋友');
  const claims = app.ledger.all.filter((c) => c.pid === id);
  const open = claims.filter((c) => c.remaining > 0);
  const done = claims.filter((c) => c.remaining === 0).reverse();
  const history = app.data.settlements.filter((s) => s.pid === id).sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
  const rows = totals(open, app.favourites);
  const canOffset = rows.some((t) => planOffset(open, t.cur));

  const copy = async () => {
    const text = statement(p, claims, app.favourites, today());
    try { await navigator.clipboard.writeText(text); toast('已複製，可以貼到 WhatsApp 或 LINE。'); } catch {
      const box = h('textarea', { rows: 10, readonly: true, 'aria-label': '對賬文字', value: text });
      manual.replaceChildren(h('p', { class: 'fine' }, '未能自動複製，請長按以下文字複製。'), box);
      box.select();
    }
  };
  const manual = h('div');
  const rename = async () => {
    const v = await askDialog({ title: '修改名稱', fields: [{ name: 'name', label: '名稱', max: 60, value: p.name }], check: (x) => nameProblem(app, x.name, id) });
    if (!v) return;
    await app.save({ put: { people: [{ ...p, name: v.name }] } });
    app.refresh();
  };
  const archive = async () => {
    await app.save({ put: { people: [{ ...p, archived: !p.archived }] } });
    app.refresh();
    toast(p.archived ? `${p.name}會再次出現在名單。` : `已封存${p.name}，紀錄會保留。`);
  };
  const remove = async () => {
    if (!await confirmDialog({ title: `刪除${p.name}？`, body: '這位朋友沒有任何賬目。', yes: '刪除', danger: true })) return;
    await app.save({ del: { people: [id] } });
    app.back('overview', `已刪除${p.name}。`);
  };
  const used = history.length > 0 || app.data.entries.some((e) => e.payer === id || e.shares.some((s) => s.who === id));
  const group = (title, dir) => { const list = open.filter((c) => c.dir === dir); return list.length > 0 && section(title, h('div', { class: 'panel list' }, list.map((c) => claimRow(app, c)))); };

  return h('div', {}, backBar(app, 'overview', h('button', { type: 'button', class: 'btn small', onclick: rename }, '改名')), h('div', { class: 'page' },
    h('h1', {}, p.name), p.archived && h('p', { class: 'fine' }, '已封存'),
    h('div', { class: 'hero' }, rows.length ? passbook(rows) : h('p', { class: 'lead' }, claims.length ? '全部已還清' : '還沒有賬目')),
    h('div', { class: 'stack two' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => app.go(`pay-${id}`) }, '記錄還款'),
      h('button', { type: 'button', class: 'btn', onclick: () => app.go('new', { pid: id }) }, '新增賬目'),
      canOffset && h('a', { class: 'btn', href: `#offset-${id}` }, '互相抵銷'),
      open.length > 0 && h('button', { type: 'button', class: 'btn', onclick: copy }, '複製對賬文字')),
    manual, group(`${p.name}欠我`, 'in'), group(`我欠${p.name}`, 'out'),
    history.length > 0 && section('還款紀錄', h('div', { class: 'panel list' }, history.map((s) => settlementRow(app, s)))),
    done.length > 0 && h('details', { class: 'panel' }, h('summary', {}, `已還清的賬（${done.length}）`), h('div', { class: 'list' }, done.map((c) => claimRow(app, c)))),
    used ? (p.archived || !open.length) && h('button', { type: 'button', class: 'btn plain', onclick: archive }, p.archived ? '取消封存' : '封存這位朋友') : h('button', { type: 'button', class: 'btn danger-text', onclick: remove }, '刪除這位朋友')));
}
