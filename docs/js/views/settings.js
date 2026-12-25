import { h, toast, confirmDialog, shareFile } from '../dom.js';
import { makeBackup, readBackup, empty } from '../store.js';
import { CURRENCIES, currencyName } from '../money.js';
import { stamp, today } from '../time.js';
import { backBar, panel, section, choice } from './parts.js';

export function settings(app) {
  const count = (d) => `${d.entries.length} 筆賬和 ${d.settlements.length} 筆還款`;
  const any = app.data.entries.length + app.data.people.length + app.data.events.length > 0;
  const error = h('p', { class: 'error', role: 'alert' });

  const backup = async () => {
    const made = Date.now();
    if (!await shareFile(new File([makeBackup(app.data, app.favourites)], `pay-ledger-${today()}.json`, { type: 'application/json' }))) return;
    await app.setMeta({ backupAt: made, dirtySince: null });
    app.refresh();
    toast('已製作備份。請確認在「檔案」中找得到它。');
  };
  const restore = h('input', { type: 'file', id: 'restore', class: 'file', accept: '.json,application/json,text/plain' });
  restore.addEventListener('change', async () => {
    const file = restore.files[0];
    restore.value = '';
    if (!file) return;
    error.textContent = '';
    try {
      const b = readBackup(await file.text());
      if (any && !await confirmDialog({ title: '取代現有賬目？', body: `這個備份${b.savedAt ? `（${stamp(b.savedAt)}）` : ''}有 ${count(b.data)}，會取代現在的 ${count(app.data)}。`, yes: '取代', danger: true })) return;
      await app.replaceAll(b.data, b.favourites, b.savedAt ?? Date.now());
      app.refresh();
      toast(`已還原 ${count(b.data)}。`);
    } catch (e) { error.textContent = e.message; }
  });
  const erase = async () => {
    if (!await confirmDialog({ title: '清除全部資料？', body: `這部手機上的 ${count(app.data)}會全部刪除。沒有備份就無法找回。`, yes: '全部清除', danger: true })) return;
    await app.replaceAll(empty(), app.favourites);
    app.refresh();
    toast('已清除全部資料。');
  };

  const setFavourites = async (list) => { await app.setMeta({ favourites: list }); app.refresh(); };
  const add = h('select', { id: 'fav', 'aria-label': '加入常用貨幣', onchange: () => add.value && setFavourites([...app.favourites, add.value]) }, h('option', { value: '' }, '加入貨幣…'), Object.keys(CURRENCIES).filter((c) => !app.favourites.includes(c)).map((c) => h('option', { value: c }, `${c} ${currencyName(c)}`)));
  const move = (i, by) => { const l = [...app.favourites]; [l[i], l[i + by]] = [l[i + by], l[i]]; return setFavourites(l); };
  const archived = app.data.people.filter((p) => p.archived);
  const ext = (href, text) => h('a', { href }, text);

  return h('div', {}, backBar(app, 'overview'), h('div', { class: 'page' }, h('h1', {}, '設定'),
    section('備份', panel(h('p', {}, '賬目只存在這部手機。刪除 App 會一併刪除賬目，手機空間不足時系統也可能清除，所以請定期備份到「檔案」。'),
      h('p', { class: 'fine' }, app.backupAt ? `上次備份：${stamp(app.backupAt)}。${app.dirtySince ? '之後有新改動。' : ''}` : '還沒有備份。', '備份檔包含朋友名稱和金額，而且沒有加密，請放在私人的地方。'),
      h('div', { class: 'stack' }, any && h('button', { type: 'button', class: 'btn primary', onclick: backup }, '備份'), h('label', { class: 'btn', for: 'restore' }, '還原備份'), restore), error)),
    section('常用貨幣', panel(h('ul', { class: 'plain' }, app.favourites.map((c, i) => h('li', {}, h('span', {}, h('b', {}, c), ` ${currencyName(c)}`),
      i > 0 && h('button', { type: 'button', class: 'btn small', 'aria-label': `${c} 上移`, onclick: () => move(i, -1) }, '↑'),
      app.favourites.length > 1 && h('button', { type: 'button', class: 'btn small', 'aria-label': `移除 ${c}`, onclick: () => setFavourites(app.favourites.filter((x) => x !== c)) }, '移除')))), add)),
    archived.length > 0 && section('已封存的朋友', panel(h('div', { class: 'chips wrap' }, archived.map((p) => h('a', { class: 'chip', href: `#person-${p.id}` }, p.name))))),
    section('外觀', choice([['auto', '自動'], ['light', '淺色'], ['dark', '深色']], window.theme.choice, (k) => { window.theme.set(k); app.refresh(); }, '外觀')),
    versionSection(app),
    section('關於匯率', panel(h('p', {}, '市場匯率來自免費公開的 ', ext('https://github.com/fawazahmed0/exchange-api', 'currency-api'), '，每日更新，只供參考，與銀行或信用卡的匯率不同。查詢時只會送出貨幣和日期，不會送出金額或名稱。'))),
    any && h('button', { type: 'button', class: 'btn danger-text', onclick: erase }, '清除全部資料')));
}

/** Which version this is, and a way to ask for the next one instead of waiting for the notice. */
function versionSection(app) {
  const say = h('p', { role: 'status' }, '版本…');
  const button = h('button', { type: 'button', class: 'btn' });
  const show = (text, label, run) => { say.textContent = text; button.textContent = label; button.onclick = run; button.disabled = false; };
  const found = () => show('新版本已下載，賬目不受影響。', '立即更新', () => { button.disabled = true; app.updates.apply(); });
  const check = async () => {
    button.disabled = true;
    say.textContent = '正在檢查…';
    try {
      if (await app.updates.check()) found();
      else { const v = await app.updates.version(); show(`已是最新版本${v ? ` ${v.slice(0, 6)}` : ''}。`, '再檢查一次', check); }
    } catch { show('未能檢查，請確認已連線。', '再試一次', check); }
  };
  const box = section('App 版本', panel(say, h('div', { class: 'stack' }, button)));
  if (app.updates.ready()) found();
  else {
    show('版本…', '檢查更新', check);
    app.updates.version().then((v) => { if (v === null) box.remove(); else if (say.textContent === '版本…') say.textContent = v ? `版本 ${v.slice(0, 6)}` : '看看有沒有新版本。'; });
  }
  return box;
}
