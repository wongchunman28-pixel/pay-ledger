// Walks through the whole app at iPhone size: node tests/browser.mjs [chromium|webkit]   (--shots also saves pictures)
// Needs Playwright with that browser. Its WebKit is Safari's engine, not Safari on an iPhone; see the README for what to check there.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const playwright = require('playwright');
const { serve } = require('./server.cjs');
const SHOTS = process.argv.includes('--shots');
const engine = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'chromium';
if (!['chromium', 'webkit'].includes(engine)) { console.error(`Unknown browser: ${engine}. Use chromium or webkit.`); process.exit(2); }
const shots = fileURLToPath(new URL(`./shots/${engine}/`, import.meta.url));
if (SHOTS) mkdirSync(shots, { recursive: true });
const phone = playwright.devices['iPhone 13'];
// WebKit only knows the permission to read; writing after a tap needs none.
const permissions = engine === 'webkit' ? ['clipboard-read'] : ['clipboard-read', 'clipboard-write'];
const problems = [];
const browser = await playwright[engine].launch();
console.log(`${engine} ${browser.version()}`);
// Real figures from the rate list of 25 December 2026.
const RATES = { jpy: { hkd: 0.048395957, twd: 0.20364138, thb: 0.20986367 } };
const NOW = new Date('2026-12-25T12:00:00+08:00');

async function start(name, { rates = 'ok', now = NOW, overrides, ...options } = {}) {
  const site = await serve(0, overrides);
  const context = await browser.newContext({ ...phone, locale: 'zh-HK', timezoneId: 'Asia/Hong_Kong', permissions, ...options });
  context.setDefaultTimeout(8000);
  const asked = [];
  const answer = (url) => { // null when there is no connection
    asked.push(url);
    if (rates === 'offline') return null;
    const base = /currencies\/(\w+)\.min\.json/.exec(url)[1];
    // Today's list isn't out yet, as in the early morning.
    if (!url.includes('cdn.jsdelivr.net') || (rates === 'late' && url.includes('2026.12.25'))) return { status: 404 };
    return { status: 200, json: { date: rates === 'late' ? '2026-12-24' : '2026-12-25', [base]: RATES[base] } };
  };
  await context.route(/jsdelivr|currency-api/, (r) => {
    const a = answer(r.request().url());
    if (!a) return r.abort();
    return a.json ? r.fulfill({ json: a.json, headers: { 'access-control-allow-origin': '*' } }) : r.fulfill({ status: a.status });
  });
  if (engine === 'webkit') {
    // In WebKit, Playwright can't step in once the service worker controls the page: the request would reach the real server.
    await context.exposeFunction('rateAnswer', answer);
    await context.addInitScript(() => {
      const real = window.fetch;
      window.fetch = async (url, options) => {
        if (!navigator.serviceWorker?.controller || !/jsdelivr|currency-api/.test(url)) return real(url, options);
        const a = await window.rateAnswer(String(url));
        if (!a) throw new TypeError('Load failed');
        return new Response(a.json ? JSON.stringify(a.json) : '', { status: a.status });
      };
    });
  }
  const page = await context.newPage();
  await page.clock.setFixedTime(now);
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/jsdelivr|currency-api|Failed to load resource/.test(m.text()) && problems.push(`${name}: ${m.text()}`));
  context.on('request', (r) => { if (!r.url().startsWith(site.url) && !/^(data|blob):/.test(r.url()) && !/^https:\/\/(cdn\.jsdelivr\.net|[\d-]+\.currency-api\.pages\.dev)\//.test(r.url())) problems.push(`${name}: outside request ${r.url()}`); });
  await page.goto(site.url);
  await page.waitForSelector('h1');
  return { site, context, page, asked };
}
const T = (page) => {
  const b = (name, exact = true) => page.getByRole('button', { name, exact });
  const group = (name) => page.getByRole('group', { name, exact: true });
  return {
    b, group,
    h1: (name) => page.getByRole('heading', { level: 1, name, exact: true }).waitFor(),
    go: async (hash, h1) => { await page.evaluate((x) => { location.hash = x; }, hash); await page.getByRole('heading', { level: 1, name: h1, exact: true }).waitFor(); },
    shot: async (name) => { if (SHOTS) { await page.waitForTimeout(80); const size = page.viewportSize(); await page.setViewportSize({ width: size.width, height: await page.evaluate(() => { const v = document.getElementById('view'); return Math.max(664, Math.ceil(v.lastElementChild.getBoundingClientRect().bottom - v.getBoundingClientRect().top) + (document.getElementById('tabs').hidden ? 24 : 110)); }) }); await page.waitForTimeout(60); await page.screenshot({ path: `${shots}${name}.png` }); await page.setViewportSize(size); } },
    text: (sel) => page.locator(sel).first().innerText(),
    async friend(where, name) { await group(where).getByRole('button', { name: '＋ 新朋友' }).click(); await page.locator('#ask-name').fill(name); await page.getByRole('dialog').getByRole('button', { name: '新增' }).click(); await group(where).getByRole('button', { name, exact: true }).waitFor(); },
    // Nothing may stick out sideways, and everything to press must be large enough.
    async fits(name) {
      const bad = await page.evaluate(() => {
        const out = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push(`wider than the screen: ${document.documentElement.scrollWidth}`);
        for (const e of document.querySelectorAll('button, select, input:not(.file, [type=checkbox]), .btn, .chip')) { const r = e.getBoundingClientRect(); if (r.width && (r.height < 43.5 || r.width < 43.5)) out.push(`small: ${e.id || e.textContent} ${r.width}x${r.height}`); }
        return out;
      });
      if (bad.length) problems.push(`${name}: ${bad.join('; ')}`);
    },
  };
};

async function main() {
  const { site, page, context, asked } = await start('main');
  const t = T(page);
  await page.getByText('記下第一筆代付').waitFor();
  await t.shot('01-empty');

  // A new event and friends are made on the way, inside the form.
  await page.getByRole('link', { name: '新增賬目', exact: true }).last().click();
  await t.h1('新增賬目');
  await page.locator('#f-total').fill('10001');
  await t.group('貨幣').getByRole('button', { name: 'JPY' }).click();
  await page.locator('#f-title').fill('居酒屋晚餐');
  await t.friend('分給誰', '阿明');
  await t.friend('分給誰', '小美');
  await page.locator('#f-event').selectOption('+');
  await page.locator('#ask-name').fill('東京 2026');
  await page.locator('#ask-start').fill('2026-12-20');
  await page.locator('#ask-end').fill('2026-12-26');
  await page.getByRole('dialog').getByRole('button', { name: '新增' }).click();
  await page.getByText('東京 2026').waitFor({ state: 'attached' });
  await page.locator('#f-date').fill('2026-12-20');
  assert.match(await t.text('.result'), /阿明欠你\s*JPY 3,333[\s\S]*小美欠你\s*JPY 3,333[\s\S]*我 JPY 3,335/);
  await t.fits('new entry');
  await t.shot('02-new');

  // An unfinished form is still there after a reload.
  await page.reload();
  await page.getByText('已接續上次未完成的輸入。').waitFor();
  assert.equal(await page.locator('#f-title').inputValue(), '居酒屋晚餐');
  await t.b('儲存賬目').click();
  await t.h1('居酒屋晚餐');
  await page.getByText('已儲存。').waitFor();
  assert.equal(await page.locator('.title .status').innerText(), '未還');
  await t.fits('entry');

  // Everyone's own dishes, a shared one and service, with the card's real charge.
  await t.go('new', '新增賬目');
  await page.locator('#f-total').fill('5500');
  await page.locator('#f-title').fill('壽司午餐');
  await page.locator('#f-date').fill('2026-12-21');
  await t.group('分給誰').getByRole('button', { name: '阿明' }).click();
  await t.group('分攤方法').getByRole('button', { name: '按各自消費' }).click();
  await page.getByLabel('我', { exact: true }).fill('1500');
  await page.getByLabel('阿明', { exact: true }).fill('2500');
  await page.getByLabel('共享（平分）').fill('1000');
  assert.match(await t.text('.result'), /阿明欠你\s*JPY 3,300/);
  await page.locator('#f-charged').check();
  await t.group('貨幣').last().getByRole('button', { name: 'HKD' }).click();
  await page.getByLabel(/實際扣賬總額/).fill('275');
  assert.match(await t.text('.result'), /阿明欠你\s*HKD 165\.00/);
  await t.fits('items');
  await t.shot('03-items-card');
  await t.b('儲存賬目').dblclick();
  await t.h1('壽司午餐');

  // A friend paid, among people who don't matter here.
  await t.go('new', '新增賬目');
  await page.locator('#f-total').fill('1200');
  await t.group('貨幣').getByRole('button', { name: 'TWD' }).click();
  await page.locator('#f-title').fill('高鐵票');
  await t.group('誰付款').getByRole('button', { name: '阿明' }).click();
  await t.b('增加其他人').click();
  await t.b('增加其他人').click();
  assert.match(await t.text('.result'), /你欠阿明\s*TWD 300/);
  await t.b('儲存賬目').click();
  await t.h1('高鐵票');

  // The whole bill for one friend, in baht; then one the other way round in HKD.
  await t.go('new', '新增賬目');
  await page.locator('#f-total').fill('1,250.5');
  await t.group('貨幣').getByRole('button', { name: 'THB' }).click();
  await page.locator('#f-title').fill('曼谷按摩預約');
  await t.group('分攤方法').getByRole('button', { name: '全數代付' }).click();
  await t.group('代誰付').getByRole('button', { name: '小美' }).click();
  await t.b('儲存賬目').click();
  await t.h1('曼谷按摩預約');
  await t.go('new', '新增賬目');
  await page.locator('#f-total').fill('40');
  await t.group('貨幣').getByRole('button', { name: 'HKD' }).click();
  await page.locator('#f-title').fill('咖啡');
  await t.group('誰付款').getByRole('button', { name: '阿明' }).click();
  await t.group('分攤方法').getByRole('button', { name: '全數代付' }).click();
  await t.b('儲存賬目').click();
  await t.h1('咖啡');

  // What the form refuses.
  await t.go('new', '新增賬目');
  await t.b('儲存賬目').click();
  await page.getByText('請輸入金額。', { exact: true }).last().waitFor();
  await page.locator('#f-total').fill('12,50');
  await t.b('儲存賬目').click();
  assert.match(await t.text('.error'), /請輸入正確的 HKD 金額/);
  await t.b('取消').click();
  await page.getByRole('dialog').getByRole('button', { name: '放棄' }).click();
  await t.h1('咖啡');

  await t.go('overview', '代付簿');
  assert.match((await t.text('.passbook')).replace(/\s+/g, ' '), /TWD ?新台幣 – 300 HKD ?港幣 165\.00 40\.00 JPY ?日圓 6,666 – THB ?泰銖 1,250\.50 –/);
  await t.fits('overview');
  await t.shot('04-overview');

  // Repay yen in Hong Kong dollars, a little short; the rest is let go.
  await page.locator('a.person', { hasText: '阿明' }).click();
  await t.h1('阿明');
  await t.shot('05-person');
  await t.b('記錄還款').click();
  await page.getByLabel(/居酒屋晚餐/).check();
  await t.group('貨幣').getByRole('button', { name: 'HKD' }).click();
  await page.locator('#rate-JPY').waitFor();
  await page.getByText('12月25日的市場參考匯率').waitFor();
  assert.equal(await page.locator('#rate-JPY').inputValue(), '0.048396');
  assert.equal(await page.locator('#p-amount').inputValue(), '161.30');
  assert.deepEqual(asked, ['https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@2026.12.25/v1/currencies/jpy.min.json']);
  await page.locator('#p-amount').fill('160');
  assert.match(await t.text('form'), /今次還 JPY 3,306，尚欠 JPY 27/);
  await t.fits('pay');
  await t.shot('06-pay-other-currency');
  await t.b('視為還清').click();
  await t.b('儲存還款').click();
  await t.h1('阿明');
  await page.getByText('已記錄阿明還款 HKD 160.00。').waitFor();
  await page.getByRole('link', { name: /^阿明還我/ }).click();
  await t.h1('阿明還我');
  assert.match(await t.text('main'), /1 JPY = 0\.048396 HKD[\s\S]*市場參考匯率[\s\S]*HKD 160\.00 抵 JPY 3,306/);
  await t.b('返回').click();
  await t.h1('阿明');

  // The dinner is now half settled, and can't be removed under the repayment.
  await t.go('entries', '賬目');
  assert.equal(await page.locator('.row').count(), 5, 'a double tap saves once');
  await t.group('狀態').getByRole('button', { name: '部分已還' }).click();
  assert.equal(await page.locator('.row').count(), 1);
  await t.shot('07-entries');
  await page.getByRole('link', { name: /居酒屋晚餐/ }).click();
  await t.h1('居酒屋晚餐');
  await t.shot('08-entry');
  assert.equal(await page.locator('.title .status').innerText(), '部分已還');
  assert.equal(await t.b('刪除賬目').count(), 0);
  await page.getByRole('link', { name: '修改' }).click();
  await page.locator('#f-total').fill('300');
  await t.b('儲存修改').click();
  assert.match(await t.text('.error'), /已有還款紀錄/);
  await page.locator('#f-total').fill('10001');
  await page.locator('#f-title').fill('居酒屋晚餐（新宿）');
  await t.b('儲存修改').click();
  await t.h1('居酒屋晚餐（新宿）');

  // Set the coffee against the sushi, only after pressing the button.
  await t.go('overview', '代付簿');
  assert.match((await page.locator('a.person', { hasText: '阿明' }).innerText()).replace(/\s+/g, ' '), /相減後欠我 HKD 125\.00 欠我 165\.00 · 我欠 40\.00/);
  await t.fits('overview');
  await page.getByRole('link', { name: '阿明也欠你 HKD，可先互相抵銷' }).click();
  await t.h1('互相抵銷');
  assert.match(await t.text('main'), /抵銷後\s*阿明欠我 HKD 125\.00/);
  await t.fits('offset');
  await t.shot('09-offset');
  await t.b('抵銷 HKD 40.00').click();
  await page.getByText('已抵銷 HKD 40.00。').waitFor();
  await t.h1('代付簿'); // back where the hint was, and the hint is gone
  assert.equal(await page.getByText('可先互相抵銷').count(), 0);
  await page.locator('a.person', { hasText: '阿明' }).click();
  await t.h1('阿明');
  assert.match((await t.text('.passbook')).replace(/\s+/g, ' '), /TWD ?新台幣 – 300 HKD ?港幣 125\.00 –/);

  // The statement.
  await t.b('複製對賬文字').click();
  await page.getByText('已複製').waitFor();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(copied, '阿明 對賬（截至 2026-12-25）\n\n你欠我：\n・12/21 壽司午餐 HKD 165.00（尚欠 HKD 125.00）\n\n我欠你：\n・12/25 高鐵票 TWD 300\n\n合計：你欠我 HKD 125.00；我欠你 TWD 300');

  // Pay back from the to-do list; it leaves the list.
  await t.go('overview', '代付簿');
  await t.b('還款：高鐵票').click();
  assert.equal(await page.locator('#p-amount').inputValue(), '300');
  await t.b('儲存還款').click();
  await t.h1('代付簿');
  assert.equal(await page.getByRole('heading', { name: '我要還的' }).count(), 0);

  // Overpaid: kept as an advance, then taken back.
  await page.getByRole('link', { name: /^小美/ }).click();
  await t.b('記錄還款').click();
  await t.group('貨幣').getByRole('button', { name: 'THB' }).click();
  await page.locator('#p-amount').fill('1300');
  await page.getByText('多付 THB 49.50').waitFor();
  await t.b('儲存還款').click();
  await t.h1('小美');
  assert.match(await t.text('main'), /我欠小美[\s\S]*多付的款項/);
  await t.shot('10-person-advance');
  await page.getByRole('link', { name: /^小美還我/ }).click();
  await t.b('撤銷這次紀錄').click();
  await page.getByRole('dialog').getByRole('button', { name: '撤銷' }).click();
  await t.h1('小美');
  assert.match(await t.text('.passbook'), /1,250\.50/);

  // The event.
  await t.go('events', '活動');
  await t.fits('events');
  await page.getByRole('link', { name: /東京 2026/ }).click();
  await t.h1('東京 2026');
  assert.match((await t.text('.passbook')).replace(/\s+/g, ' '), /JPY ?日圓 15,501 5,535/);
  await t.shot('11-event');

  // Backup, erase, restore: the same book again. A damaged file changes nothing.
  await t.go('settings', '設定');
  await t.fits('settings');
  await t.shot('12-settings');
  const [file] = await Promise.all([page.waitForEvent('download'), t.b('備份').click()]);
  assert.equal(file.suggestedFilename(), 'pay-ledger-2026-12-25.json');
  const saved = readFileSync(await file.path(), 'utf8');
  await page.getByText('已製作備份').waitFor();
  await t.go('overview', '代付簿');
  const before = await t.text('main');
  await t.go('settings', '設定');
  await page.setInputFiles('#restore', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(saved.replace('"total":10001', '"total":10002')) });
  await page.getByText(/已損壞，沒有還原任何資料/).waitFor();
  await t.b('清除全部資料').click();
  await t.b('全部清除').click();
  await page.getByText('已清除全部資料。').waitFor();
  await page.setInputFiles('#restore', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(saved) });
  await page.getByText(/^已還原/).waitFor();
  await t.go('overview', '代付簿');
  assert.equal(await t.text('main'), before);

  // Offline and after a restart, everything is still there.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  site.close();
  await page.reload();
  await t.h1('代付簿');
  assert.equal(await t.text('main'), before);
  const reopened = await context.newPage(); // as from the icon, with nothing left in memory
  reopened.on('pageerror', (e) => problems.push(`reopened: ${e.message}`));
  await reopened.goto(site.url);
  await T(reopened).h1('代付簿');
  assert.equal(await T(reopened).text('main'), before);
  await reopened.close();
  await page.emulateMedia({ colorScheme: 'dark' });
  await t.shot('13-overview-dark');
  await t.go('entries', '賬目');
  await t.shot('14-entries-dark');
  await page.setViewportSize({ width: 320, height: 640 });
  for (const [hash, h1] of [['overview', '代付簿'], ['entries', '賬目'], ['new', '新增賬目'], ['settings', '設定'], ['events', '活動']]) { await t.go(hash, h1); await t.fits(`320 ${hash}`); }
  await context.close();
}

async function rates() {
  for (const mode of ['late', 'offline']) {
    const { site, page, context } = await start(mode, { rates: mode });
    const t = T(page);
    await t.go('new', '新增賬目');
    await page.locator('#f-total').fill('5000');
    await t.group('貨幣').getByRole('button', { name: 'JPY' }).click();
    await t.group('分攤方法').getByRole('button', { name: '全數代付' }).click();
    await t.friend('代誰付', '阿明');
    await t.b('儲存賬目').click();
    await t.b('記錄阿明還款').click();
    await t.group('貨幣').getByRole('button', { name: 'HKD' }).click();
    if (mode === 'late') await page.getByText('12月24日的市場參考匯率').waitFor();
    else {
      await page.getByText('未能連線查詢，請手動輸入。').waitFor();
      await t.b('儲存還款').click();
      assert.match(await t.text('.error'), /請輸入/);
      await page.locator('#rate-JPY').fill('0.05');
      assert.equal(await page.locator('#p-amount').inputValue(), '250.00');
    }
    await t.b('儲存還款').click();
    await t.h1('代付款項');
    assert.equal(await page.locator('.title .status').innerText(), '已還清');
    await context.close();
    site.close();
  }
}

/** Fourteen days with changes and no backup brings a reminder; a backup takes it away. */
async function reminder() {
  const { site, page, context } = await start('reminder');
  const t = T(page);
  await t.go('new', '新增賬目');
  await page.locator('#f-total').fill('10');
  await t.friend('分給誰', '<b>阿明</b>'); // names are text, never markup
  await t.b('儲存賬目').click();
  await t.h1('代付款項');
  await t.go('overview', '代付簿');
  assert.equal(await page.getByText('是時候備份').count(), 0);
  assert.equal(await page.locator('.row b').first().innerText(), '<b>阿明</b>');
  await page.clock.setFixedTime(new Date('2027-01-09T12:00:00+08:00'));
  await page.reload();
  await page.getByText('是時候備份').waitFor();
  await page.getByRole('link', { name: '去備份' }).click();
  await Promise.all([page.waitForEvent('download'), t.b('備份').click()]);
  await page.getByText('已製作備份').waitFor();
  await t.go('overview', '代付簿');
  assert.equal(await page.getByText('是時候備份').count(), 0);
  await context.close();
  site.close();
}

/** An iPhone hands the backup to the share sheet. The sheet is stood in for here: no test browser has the real one. */
async function sharing() {
  const { site, page, context } = await start('sharing');
  const t = T(page);
  await page.evaluate(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => {
      if (!window.shared) { window.shared = []; throw new DOMException('closed', 'AbortError'); }
      window.shared.push({ name: files[0].name, type: files[0].type, text: await files[0].text() });
    };
  });
  await t.go('new', '新增賬目');
  await page.locator('#f-total').fill('10');
  await t.friend('分給誰', '阿明');
  await t.b('儲存賬目').click();
  await t.h1('代付款項');
  await t.go('settings', '設定');
  await t.b('備份').click(); // the sheet is closed without saving, so nothing counts as backed up
  await page.waitForFunction(() => window.shared);
  assert.match(await t.text('main'), /還沒有備份。/);
  await t.b('備份').click();
  await page.getByText('已製作備份').waitFor();
  assert.match(await t.text('main'), /上次備份：/);
  const [file, ...rest] = await page.evaluate(() => window.shared);
  assert.equal(rest.length, 0);
  assert.equal(file.name, 'pay-ledger-2026-12-25.json');
  assert.equal(file.type, 'application/json');
  assert.equal(JSON.parse(file.text).entries.length, 1);
  await context.close();
  site.close();
}

/** In an event, what one friend owes is never set against what is owed to another. */
async function twoFriends() {
  const { site, page, context } = await start('twoFriends');
  const t = T(page);
  const entry = (id, payer, who) => ({ id, date: '2026-12-20', title: id, payer, cur: 'JPY', total: 1000, method: 'full', parts: [{ who }], common: 0, shares: [{ who, amount: 1000 }], charged: null, eventId: 'trip', note: '', createdAt: 1 });
  const book = {
    format: 'pay-ledger-backup', version: 1, favourites: ['JPY'], settlements: [],
    people: [{ id: 'ming', name: '阿明' }, { id: 'mei', name: '小美' }], events: [{ id: 'trip', name: '東京' }],
    entries: [entry('lunch', 'me', 'ming'), entry('taxi', 'mei', 'me')],
  };
  await t.go('settings', '設定');
  await page.setInputFiles('#restore', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)) });
  await page.getByText('已還原 2 筆賬').waitFor();
  const owed = async (sel) => (await t.text(sel)).replace(/\s+/g, ' ');
  await t.go('events', '活動');
  assert.equal(await owed('.nets'), '欠我 JPY 1,000 我欠 JPY 1,000');
  await t.go('event-trip', '東京');
  assert.equal(await owed('.nets'), '欠我 JPY 1,000 我欠 JPY 1,000');
  await t.go('overview', '代付簿');
  assert.equal(await page.getByText('可先互相抵銷').count(), 0);
  await context.close();
  site.close();
}

for (const test of [main, rates, reminder, sharing, twoFriends]) {
  try { await test(); } catch (e) { problems.push(`${test.name}: ${e.stack}`); }
}
await browser.close();
for (const p of problems) console.error(p);
console.log(problems.length ? `Browser tests failed in ${engine}.` : `Browser tests passed in ${engine}.`);
process.exit(problems.length ? 1 : 0);
