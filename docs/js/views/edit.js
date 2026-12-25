import { h, confirmDialog } from '../dom.js';
import { split, rescale, parseWeight, METHODS } from '../split.js';
import { parseAmount, plain, format } from '../money.js';
import { derive, claimsOfEntry, ME, isOther } from '../ledger.js';
import { apply } from '../store.js';
import { today, isDay, within } from '../time.js';
import { nameOf, chip, currencyPicker, addPerson, askEvent, missing } from './parts.js';

// An unfinished form survives switching apps, a swipe back, or iOS closing the app.
const DRAFT = 'pay-ledger-draft';
const readDraft = (id) => { try { const d = JSON.parse(localStorage.getItem(DRAFT)); return d?.id === id ? d.form : null; } catch { return null; } };
const writeDraft = (id, form) => { try { localStorage.setItem(DRAFT, JSON.stringify({ id, form })); } catch { /* the form still works */ } };
const dropDraft = () => { try { localStorage.removeItem(DRAFT); } catch { /* nothing to drop */ } };

const problem = (text, focus) => Object.assign(new Error(text), { focus });

/** The form as text, from a saved entry or from scratch. */
function blank(app, seed) {
  const cur = app.lastCur ?? app.favourites[0];
  const last = app.event(app.lastEvent); // carried on only while it lasts
  return {
    date: today(), title: '', total: '', cur, payer: ME, method: 'equal', who: [ME, ...(seed?.pid ? [seed.pid] : [])], others: 0, values: {}, common: '',
    charged: false, cCur: app.favourites.find((c) => c !== cur) ?? 'HKD', cTotal: '', eventId: seed?.eventId ?? (last && within(today(), last) ? last.id : ''), note: '',
  };
}
function fromEntry(app, e) {
  const text = (v) => (v == null ? '' : e.method === 'shares' ? String(v / 1000) : plain(v, e.cur));
  return {
    ...blank(app), date: e.date, title: e.title, total: plain(e.total, e.cur), cur: e.cur, payer: e.payer, method: e.method,
    who: e.parts.map((p) => p.who).filter((w) => !isOther(w)), others: e.parts.filter((p) => isOther(p.who)).length,
    values: Object.fromEntries(e.parts.map((p) => [p.who, text(p.value)])), common: e.common ? plain(e.common, e.cur) : '',
    ...(e.charged ? { charged: true, cCur: e.charged.cur, cTotal: plain(e.charged.total, e.charged.cur) } : {}), eventId: e.eventId ?? '', note: e.note,
  };
}

/** Who takes part. With the whole bill on one person that is the friend, or the owner when a friend paid. */
function sharers(f) {
  if (f.method === 'full') return f.payer === ME ? f.who.filter((w) => w !== ME).slice(0, 1) : [ME];
  return [...f.who, ...(f.payer === ME ? [] : Array.from({ length: f.others }, (_, i) => `other-${i + 1}`))];
}

function build(f, old) {
  const total = parseAmount(f.total, f.cur);
  if (!total) throw problem(f.total.trim() ? `請輸入正確的 ${f.cur} 金額。` : '請輸入金額。', 'total');
  if (!isDay(f.date)) throw problem('請選擇日期。', 'date');
  const parts = sharers(f).map((who) => ({ who }));
  if (!parts.length) throw problem(f.method === 'full' ? '請選擇你代誰付。' : '請選擇分給誰。');
  let common = 0;
  if (f.method === 'items' && f.common.trim()) {
    common = parseAmount(f.common, f.cur);
    if (common === null) throw problem('共享部分的金額不正確。', 'common');
  }
  if (['items', 'exact', 'shares'].includes(f.method)) {
    const empty = [];
    for (const p of parts) {
      const t = (f.values[p.who] ?? '').trim();
      if (!t) { p.value = 0; empty.push(p); continue; }
      p.value = f.method === 'shares' ? parseWeight(t) : parseAmount(t, f.cur);
      if (p.value === null) throw problem('有金額或份數填寫不正確。', `v-${p.who}`);
    }
    // One empty box among fixed amounts simply takes what is left.
    const left = total - parts.reduce((a, p) => a + p.value, 0);
    if (f.method === 'exact' && left !== 0) {
      if (empty.length === 1 && left > 0) empty[0].value = left;
      else throw problem(left > 0 ? `還有 ${format(left, f.cur)} 未分配。` : `多分配了 ${format(-left, f.cur)}。`);
    }
  }
  const e = { id: old?.id ?? crypto.randomUUID(), date: f.date, title: f.title.trim() || '代付款項', payer: f.payer, cur: f.cur, total, method: f.method, parts, common, charged: null, eventId: f.eventId || null, note: f.note.trim(), createdAt: old?.createdAt ?? Date.now() };
  e.shares = split(e);
  if (f.charged) {
    const c = parseAmount(f.cTotal, f.cCur);
    if (!c) throw problem('請輸入實際扣賬額。', 'cTotal');
    if (f.cCur === f.cur) throw problem('實際扣賬的貨幣與消費貨幣相同，請關閉這個選項。');
    e.charged = { cur: f.cCur, total: c, shares: rescale(e.shares, c, e.payer) };
  }
  const debts = (e.charged ?? e).shares.filter((s) => s.amount > 0 && (e.payer === ME ? s.who !== ME : s.who === ME));
  if (!debts.length) throw problem(e.payer === ME ? '這筆賬沒有朋友需要還你錢，請加入朋友。' : '這筆賬沒有你要負擔的部分，不用記錄。');
  return { entry: e, debts };
}

export function edit(app, id) {
  const old = id ? app.entry(id) : null;
  if (id && !old) return missing(app, 'entries', '找不到賬目');
  const key = id ?? 'new';
  const start = old ? fromEntry(app, old) : blank(app, app.seed);
  const draft = readDraft(key);
  const f = structuredClone(draft ?? start);
  // A friend or event may have gone since the draft was made.
  f.who = f.who.filter((w) => w === ME || app.person(w));
  if (f.payer !== ME && !app.person(f.payer)) f.payer = ME;
  if (!app.event(f.eventId)) f.eventId = '';
  const changed = () => JSON.stringify(f) !== JSON.stringify(start);
  const touch = () => { if (changed()) writeDraft(key, f); else dropDraft(); preview(); };

  const input = (name, props = {}) => {
    const el = h(props.rows ? 'textarea' : 'input', { id: `f-${name}`, autocomplete: 'off', ...(props.rows ? {} : { type: 'text' }), ...props, value: f[name] });
    el.addEventListener('input', () => { f[name] = el.value; touch(); });
    return el;
  };
  const field = (label, el, hint) => h('div', { class: 'field' }, h('label', { for: el.id }, label), el, hint && h('small', {}, hint));
  const amount = { inputmode: 'decimal', placeholder: '0' };

  const people = () => {
    const shown = app.friends();
    for (const w of [f.payer, ...f.who]) if (w !== ME && !shown.some((p) => p.id === w)) shown.push(app.person(w));
    return shown;
  };
  const more = (use) => h('button', { type: 'button', class: 'chip add', onclick: async () => { const p = await addPerson(app); if (p) { use(p.id); draw(); } } }, '＋ 新朋友');
  const setPayer = (who) => {
    f.payer = who;
    if (who !== ME) f.who = [...new Set([ME, ...f.who, who])];
  };

  const boxes = { cur: h('div'), payer: h('div', { class: 'chips wrap', role: 'group', 'aria-label': '誰付款' }), split: h('div'), charge: h('div'), event: h('div') };
  const result = h('div', { class: 'result', 'aria-live': 'polite' });

  function draw() {
    boxes.cur.replaceChildren(currencyPicker(app, f.cur, (c) => { f.cur = c; draw(); }, 'cur'));
    boxes.payer.replaceChildren(chip('我', f.payer === ME, () => { setPayer(ME); draw(); }), ...people().map((p) => chip(p.name, f.payer === p.id, () => { setPayer(p.id); draw(); })), more(setPayer));
    drawSplit();
    drawCharge();
    drawEvent();
    touch();
  }

  function drawSplit() {
    const methods = h('div', { class: 'chips wrap', role: 'group', 'aria-label': '分攤方法' }, Object.entries(METHODS).map(([k, t]) => chip(t, f.method === k, () => { f.method = k; f.values = {}; draw(); })));
    const out = [methods];
    if (f.method === 'full') {
      if (f.payer === ME) {
        const one = sharers(f)[0];
        out.push(h('h3', {}, '代誰付'), h('div', { class: 'chips wrap', role: 'group', 'aria-label': '代誰付' }, people().map((p) => chip(p.name, one === p.id, () => { f.who = [ME, p.id]; draw(); })), more((x) => { f.who = [ME, x]; })));
      } else out.push(h('p', { class: 'fine' }, `全數由你還給${nameOf(app, f.payer)}。`));
    } else {
      const toggle = (w) => { f.who = f.who.includes(w) ? f.who.filter((x) => x !== w) : [...f.who, w]; draw(); };
      out.push(h('h3', {}, '分給誰'), h('div', { class: 'chips wrap', role: 'group', 'aria-label': '分給誰' }, chip('我', f.who.includes(ME), () => toggle(ME)), people().map((p) => chip(p.name, f.who.includes(p.id), () => toggle(p.id))), more((x) => { f.who.push(x); })));
      if (f.payer !== ME) {
        const step = (n) => { f.others = Math.min(50, Math.max(0, f.others + n)); draw(); };
        out.push(h('div', { class: 'stepper' }, h('span', {}, '其他人', h('small', {}, '只計人數，不用輸入名稱')), h('button', { type: 'button', class: 'round', 'aria-label': '減少其他人', disabled: f.others === 0, onclick: () => step(-1) }, '−'), h('output', {}, String(f.others)), h('button', { type: 'button', class: 'round', 'aria-label': '增加其他人', onclick: () => step(1) }, '＋')));
      }
      if (f.method !== 'equal') {
        const hint = { items: '填各人自己點的金額，服務費、稅或折扣會按比例攤分。', exact: '留空一格，就會自動填上餘額。', shares: '例如小孩填 0.5 份。' }[f.method];
        out.push(h('p', { class: 'fine' }, hint), h('div', { class: 'parts' }, sharers(f).map((w) => {
          const el = h('input', { id: `f-v-${w}`, type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', value: f.values[w] ?? '' });
          el.addEventListener('input', () => { f.values[w] = el.value; touch(); });
          return h('div', { class: 'part' }, h('label', { for: el.id }, nameOf(app, w)), el);
        }), f.method === 'items' && h('div', { class: 'part' }, h('label', { for: 'f-common' }, '共享（平分）'), input('common', amount))));
      }
    }
    boxes.split.replaceChildren(...out);
  }

  function drawCharge() {
    const box = h('input', { type: 'checkbox', id: 'f-charged' });
    box.checked = f.charged;
    box.addEventListener('change', () => { f.charged = box.checked; if (f.cCur === f.cur) f.cCur = app.favourites.find((c) => c !== f.cur) ?? 'HKD'; draw(); });
    boxes.charge.replaceChildren(h('div', { class: 'check' }, box, h('label', { for: 'f-charged' }, '按信用卡實際扣賬額計算欠款', h('small', {}, `關閉時，欠款以 ${f.cur} 計。`))),
      ...(f.charged ? [currencyPicker(app, f.cCur, (c) => { f.cCur = c; draw(); }, 'ccur'), field(`實際扣賬總額（${f.cCur}）`, input('cTotal', amount), '連同手續費，之後可以再補改。')] : []));
  }

  function drawEvent() {
    const el = h('select', { id: 'f-event', value: f.eventId }, h('option', { value: '' }, '不屬於任何活動'), app.data.events.map((e) => h('option', { value: e.id }, e.name)), h('option', { value: '+' }, '＋ 新活動'));
    el.addEventListener('change', async () => {
      if (el.value === '+') { const e = await askEvent(app); if (e) f.eventId = e.id; } else f.eventId = el.value;
      draw();
    });
    boxes.event.replaceChildren(field('活動', el));
  }

  /** What saving would mean, in words, while typing. */
  function preview() {
    error.textContent = '';
    try {
      const { entry, debts } = build(f, old);
      const cur = (entry.charged ?? entry).cur;
      const named = (entry.charged ?? entry).shares.filter((s) => !isOther(s.who));
      result.replaceChildren(h('h3', {}, '結果'), ...debts.map((s) => h('p', { class: `debt ${entry.payer === ME ? 'in' : 'out'}` }, entry.payer === ME ? `${nameOf(app, s.who)}欠你` : `你欠${nameOf(app, entry.payer)}`, h('b', {}, format(s.amount, cur)))),
        h('p', { class: 'fine' }, `各人份額：${named.map((s) => `${nameOf(app, s.who)} ${format(s.amount, cur)}`).join('、')}`));
    } catch (e) { result.replaceChildren(h('h3', {}, '結果'), h('p', { class: 'fine' }, e.message)); }
  }

  const error = h('p', { class: 'error', role: 'alert' });
  let saving = false;
  const total = input('total', { ...amount, class: 'big', 'aria-label': '金額' });
  const form = h('form', { novalidate: true, autocomplete: 'off' },
    h('div', { class: 'panel form' }, total, boxes.cur, field('項目', input('title', { maxlength: 120, placeholder: '例如：晚餐、車票' }))),
    h('div', { class: 'panel form' }, h('h2', {}, '誰付款'), boxes.payer),
    h('div', { class: 'panel form' }, h('h2', {}, '怎樣分'), boxes.split),
    h('div', { class: 'panel form' }, boxes.charge),
    h('div', { class: 'panel form' }, field('日期', input('date', { type: 'date' })), boxes.event, field('備註', input('note', { rows: 2, maxlength: 2000 }))),
    h('div', { class: 'panel form' }, result), error,
    h('div', { class: 'stack' }, h('button', { type: 'submit', class: 'btn primary' }, old ? '儲存修改' : '儲存賬目')));

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (saving) return; // a second tap must not save it twice
    saving = true;
    try {
      const { entry } = build(f, old);
      if (old && derive(apply(app.data, { put: { entries: [entry] } })).problems.length) throw problem('這筆賬已有還款紀錄，欠款不可少於已還的金額，也不可更改貨幣、付款人或已還款的朋友。請先撤銷相關的還款紀錄。');
      await app.save({ put: { entries: [entry] } }, old ? {} : { lastCur: entry.cur, lastEvent: entry.eventId });
      dropDraft();
      if (old) app.back(`entry-${id}`, '已儲存修改。');
      else app.replace(`entry-${entry.id}`, '已儲存。');
    } catch (e) {
      saving = false;
      error.textContent = e.message;
      document.getElementById(`f-${e.focus}`)?.focus();
      if (!e.focus) error.scrollIntoView({ block: 'center' });
    }
  });
  const cancel = async () => {
    if (changed() && !await confirmDialog({ title: '放棄這次輸入？', body: '剛才填寫的內容不會儲存。', yes: '放棄', danger: true })) return;
    dropDraft();
    app.back(id ? `entry-${id}` : 'overview');
  };
  draw();
  const paid = old && claimsOfEntry(app.ledger, id).some((c) => c.history.length);
  return h('div', {}, h('header', { class: 'bar' }, h('button', { type: 'button', class: 'btn small', onclick: cancel }, '取消')),
    h('div', { class: 'page' }, h('h1', {}, old ? '修改賬目' : '新增賬目'), draft && h('p', { class: 'fine' }, '已接續上次未完成的輸入。'), paid && h('p', { class: 'fine' }, '這筆賬已有還款紀錄。項目、日期、活動和備註可以隨意修改，金額不可少於已還的部分。'), form));
}
