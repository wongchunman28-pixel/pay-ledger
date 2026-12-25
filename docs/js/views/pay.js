import { h } from '../dom.js';
import { planPayment, totals } from '../ledger.js';
import { parseAmount, parseRate, plain, format } from '../money.js';
import { marketRate } from '../fx.js';
import { today, isDay, shortDay } from '../time.js';
import { choice, currencyPicker, nameOf, badge, missing } from './parts.js';

export function pay(app, pid) {
  const p = app.person(pid);
  if (!p) return missing(app, 'overview', '找不到朋友');
  const seed = app.seed;
  const claims = app.ledger.all.filter((c) => c.pid === pid);
  const open = totals(claims, app.favourites);
  const dir = seed?.dir ?? (open.some((t) => t.in) || !open.length ? 'in' : 'out');
  const first = seed?.claims ? app.ledger.claims.get(seed.claims[0]) : null;
  const f = { dir, cur: first?.cur ?? open.find((t) => t[dir])?.cur ?? app.favourites[0], amount: '', typed: false, date: today(), picked: new Set(seed?.claims ?? []), rates: {}, waive: false, drop: false, note: '' };

  const boxes = { dir: h('div'), cur: h('div'), list: h('div'), rates: h('div'), sum: h('div', { 'aria-live': 'polite' }) };
  let saving = false;
  const error = h('p', { class: 'error', role: 'alert' });
  const amount = h('input', { id: 'p-amount', class: 'big', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', 'aria-label': '還款金額' });
  amount.addEventListener('input', () => { f.amount = amount.value; f.typed = !!amount.value; update(); });
  const date = h('input', { id: 'p-date', type: 'date', max: today(), value: f.date });
  date.addEventListener('change', () => { f.date = date.value; for (const [k, r] of Object.entries(f.rates)) if (r.source !== 'manual') delete f.rates[k]; draw(); });
  const note = h('input', { id: 'p-note', type: 'text', maxlength: 200, autocomplete: 'off', placeholder: '例如：FPS、現金' });
  note.addEventListener('input', () => { f.note = note.value; });

  const candidates = () => claims.filter((c) => c.dir === f.dir && c.remaining > 0);
  const foreign = () => [...new Set(candidates().filter((c) => f.picked.has(c.id) && c.cur !== f.cur).map((c) => c.cur))];
  const plan = (value) => planPayment({ claims, picked: [...f.picked], dir: f.dir, cur: f.cur, amount: value, waive: f.waive, rates: Object.fromEntries(Object.entries(f.rates).filter(([, r]) => parseRate(r.text)).map(([k, r]) => [k, { ...r, rate: parseRate(r.text) }])) });

  /** Look up today's or that day's rate, unless one was typed in. */
  async function lookUp(from) {
    const { cur, date: day } = f;
    const r = { text: '', source: 'market', rateDate: null, state: 'busy' };
    f.rates[from] = r;
    try {
      const m = isDay(day) ? await marketRate(day, from, cur) : null;
      if (f.rates[from] !== r) return; // changed, or typed over, in the meantime
      Object.assign(r, m ? { text: m.rate, rateDate: m.rateDate, state: 'ok' } : { state: 'none' });
    } catch { if (f.rates[from] !== r) return; r.state = 'offline'; }
    if (boxes.rates.isConnected) { drawRates(); update(); }
  }

  function draw() {
    boxes.dir.replaceChildren(choice([['in', `${p.name}還我`], ['out', `我還${p.name}`]], f.dir, (d) => { f.dir = d; f.picked.clear(); f.waive = f.drop = false; draw(); }, '方向'));
    boxes.cur.replaceChildren(currencyPicker(app, f.cur, (c) => { f.cur = c; f.rates = {}; draw(); }, 'pcur'));
    drawRates();
    update();
  }

  function drawRates() {
    const curs = foreign();
    for (const k of curs) if (!f.rates[k]) lookUp(k);
    boxes.rates.replaceChildren(...(curs.length ? [h('div', { class: 'panel form' }, h('h2', {}, '匯率'), curs.map((k) => {
      const r = f.rates[k];
      const el = h('input', { id: `rate-${k}`, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: r.text });
      const say = h('small', { role: 'status' });
      const again = h('button', { type: 'button', class: 'link', onclick: () => { delete f.rates[k]; drawRates(); update(); } }, r.source === 'manual' ? '改用市場匯率' : '再查一次');
      const tell = () => {
        const now = f.rates[k];
        say.textContent = now.source === 'manual' ? '你輸入的匯率' : { busy: '正在查詢市場匯率…', ok: `${shortDay(now.rateDate ?? f.date)}的市場參考匯率，可以改為實際匯率`, none: '沒有這一天的匯率，請手動輸入。', offline: '未能連線查詢，請手動輸入。' }[now.state];
        again.hidden = now.source !== 'manual' && ['busy', 'ok'].includes(now.state);
      };
      el.addEventListener('input', () => { f.rates[k] = { text: el.value, source: 'manual', rateDate: null }; again.textContent = '改用市場匯率'; tell(); update(); });
      tell();
      return h('div', { class: 'field' }, h('label', { for: el.id }, `1 ${k} 等於多少 ${f.cur}`), el, say, again);
    }))] : []));
  }

  function update() {
    error.textContent = '';
    const full = plan(0);
    if (!f.typed) { // until an amount is typed, offer what the picked debts come to
      f.amount = f.picked.size && !full.missing.length ? plain(full.due, f.cur) : '';
      amount.value = f.amount;
    }
    const value = parseAmount(f.amount, f.cur) ?? 0;
    const now = plan(value);
    const list = candidates();
    const after = new Map(now.items.map((i) => [i.claim, i]));
    boxes.list.replaceChildren(h('h2', {}, '抵銷哪些賬'), list.length ? h('p', { class: 'fine' }, now.auto ? `沒有揀選時，由最舊的 ${f.cur} 欠款開始抵銷。` : '只抵銷已揀選的賬。') : h('p', { class: 'fine' }, f.dir === 'in' ? `${p.name}沒有欠你錢，這次還款會記為預收款。` : `你沒有欠${p.name}錢，這次還款會記為預付款。`),
      h('div', { class: 'picks' }, list.map((c) => {
        const box = h('input', { type: 'checkbox', id: `c-${c.id}` });
        box.checked = f.picked.has(c.id);
        box.addEventListener('change', () => { if (box.checked) f.picked.add(c.id); else f.picked.delete(c.id); drawRates(); update(); document.getElementById(box.id)?.focus({ preventScroll: true }); });
        const it = after.get(c.id);
        const left = c.remaining - (it?.amount ?? 0) - (it?.waived ?? 0);
        return h('div', { class: 'check' }, box, h('label', { for: box.id }, h('span', { class: 'row-main' }, h('b', {}, c.title), format(c.remaining, c.cur)),
          h('span', { class: 'row-sub' }, h('span', {}, shortDay(c.date), it ? ` · 今次還 ${format(it.amount, c.cur)}${it.waived ? `，豁免 ${format(it.waived, c.cur)}` : ''}${left ? `，尚欠 ${format(left, c.cur)}` : ''}` : ''), it && badge(left ? 'partial' : 'settled'))));
      })));

    const out = [];
    if (f.picked.size && !now.missing.length) {
      out.push(h('p', { class: 'debt' }, '全數應還', h('b', {}, format(full.due, f.cur))));
      if (f.typed && value !== full.due) out.push(h('button', { type: 'button', class: 'link', onclick: () => { f.typed = false; update(); } }, '填入全數'));
    }
    const short = Object.entries(now.shortBy).map(([k, v]) => format(v, k)).join('、');
    if (value && !now.auto && short) out.push(h('h3', {}, `還差 ${short}`), choice([[false, '保留餘額'], [true, '視為還清']], f.waive, (v) => { f.waive = v; update(); }, '餘額'));
    if (value && now.surplus && !now.missing.length) {
      const hold = f.dir === 'in' ? '記為預收款' : '記為預付款';
      out.push(h('h3', {}, `多付 ${format(now.surplus, f.cur)}`), list.length > 0 && choice([[false, hold], [true, '不用退回']], f.drop, (v) => { f.drop = v; update(); }, '多付的部分'));
      if (now.auto && list.some((c) => c.cur !== f.cur)) out.push(h('p', { class: 'fine' }, '要用這筆錢還其他貨幣的欠款，請在上面揀選那些賬。'));
    }
    boxes.sum.replaceChildren(...(out.length ? [h('div', { class: 'panel form' }, out)] : []));
  }

  const form = h('form', { novalidate: true, autocomplete: 'off' }, boxes.dir,
    h('div', { class: 'panel form' }, amount, boxes.cur), h('div', { class: 'panel form' }, boxes.list), boxes.rates, boxes.sum,
    h('div', { class: 'panel form' }, h('div', { class: 'field' }, h('label', { for: 'p-date' }, '還款日期'), date), h('div', { class: 'field' }, h('label', { for: 'p-note' }, '備註'), note)),
    error, h('div', { class: 'stack' }, h('button', { type: 'submit', class: 'btn primary' }, '儲存還款')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return; // a second tap must not save it twice
    const value = parseAmount(f.amount, f.cur);
    const fail = (text, id) => { error.textContent = text; document.getElementById(id)?.focus(); };
    if (!value) { fail(`請輸入正確的 ${f.cur} 金額。`, 'p-amount'); return; }
    if (!isDay(f.date)) { fail('請選擇還款日期。', 'p-date'); return; }
    const now = plan(value);
    if (now.missing.length) { fail(`請輸入 ${now.missing.join('、')} 的匯率。`, `rate-${now.missing[0]}`); return; }
    const s = { id: crypto.randomUUID(), type: 'payment', pid, dir: f.dir, date: f.date, cur: f.cur, amount: value, legs: now.legs, items: now.items, dropped: f.drop && candidates().length ? now.surplus : 0, note: f.note.trim(), createdAt: Date.now() };
    saving = true;
    try { await app.save({ put: { settlements: [s] } }); } catch (err) { saving = false; fail(`未能儲存：${err.message}`); return; }
    app.back(`person-${pid}`, f.dir === 'in' ? `已記錄${nameOf(app, pid)}還款 ${format(value, f.cur)}。` : `已記錄還給${nameOf(app, pid)} ${format(value, f.cur)}。`);
  });
  draw();
  return h('div', {}, h('header', { class: 'bar' }, h('button', { type: 'button', class: 'btn small', onclick: () => app.back(`person-${pid}`) }, '取消')), h('div', { class: 'page' }, h('h1', {}, '記錄還款'), form));
}
