import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../docs/js/money.js';
import { split, allocate, rescale, parseWeight } from '../docs/js/split.js';
import { derive, planPayment, planOffset, totals, entryStatus, claimsOfEntry, claimId } from '../docs/js/ledger.js';
import { statement } from '../docs/js/statement.js';
import { sources, marketRate } from '../docs/js/fx.js';
import { makeBackup, readBackup, apply } from '../docs/js/store.js';
import { isDay, addDays, shortDay, within } from '../docs/js/time.js';

let clock = 1;
const person = (id, name = id) => ({ id, name, archived: false });
const people = [person('ming', '阿明'), person('mei', '小美')];
/** An entry the way the form saves it. */
function entry(id, o) {
  const e = { id, date: '2026-12-20', title: id, payer: 'me', cur: 'HKD', method: 'equal', common: 0, charged: null, eventId: null, note: '', createdAt: clock++, ...o };
  e.shares = split(e);
  if (e.charged) e.charged = { ...e.charged, shares: rescale(e.shares, e.charged.total, e.payer) };
  return e;
}
const owes = (id, amount, cur = 'HKD', o = {}) => entry(id, { total: amount, cur, method: 'full', parts: [{ who: 'ming' }], ...o });
const iOwe = (id, amount, cur = 'HKD', o = {}) => entry(id, { total: amount, cur, method: 'full', payer: 'ming', parts: [{ who: 'me' }], ...o });
const pay = (id, o, plan) => ({ id, type: 'payment', pid: 'ming', dir: 'in', date: '2026-12-25', cur: 'HKD', legs: plan.legs, items: plan.items, dropped: 0, note: '', createdAt: clock++, ...o });
const book = (entries, settlements = []) => ({ people, events: [], entries, settlements });

test('amounts are read and written exactly', () => {
  for (const [t, c, want] of [['1,234.5', 'HKD', 123450], ['5000', 'JPY', 5000], ['５０００', 'JPY', 5000], ['0.07', 'THB', 7], ['.5', 'USD', 50], ['12.00', 'TWD', 12], ['1,234,567', 'TWD', 1234567],
    ['12,50', 'HKD', null], ['1.234', 'HKD', null], ['10.5', 'JPY', null], ['10.5', 'TWD', null], ['', 'HKD', null], ['.', 'HKD', null], ['-5', 'HKD', null], ['abc', 'HKD', null], ['1e3', 'HKD', null]]) assert.equal(M.parseAmount(t, c), want, `${t} ${c}`);
  assert.equal(M.format(123450, 'HKD'), 'HKD 1,234.50');
  assert.equal(M.format(5, 'THB'), 'THB 0.05');
  assert.equal(M.format(1234567, 'JPY'), 'JPY 1,234,567');
  assert.equal(M.plain(123450, 'HKD'), '1234.50');
  for (const c of ['HKD', 'JPY']) for (const n of [1, 99, 100, 123456]) assert.equal(M.parseAmount(M.digits(n, c), c), n);
});

test('rates convert exactly in both directions', () => {
  assert.equal(M.rateText(0.048395957), '0.048396');
  assert.equal(M.rateText(160.0427706), '160.043');
  assert.equal(M.rateText(0.0000061750968), '0.0000061751');
  assert.equal(M.rateText(20), '20');
  assert.equal(M.rateText(NaN), null);
  assert.equal(M.parseRate('.5'), '0.5');
  for (const bad of ['0', '', 'x', '-1', '1,2']) assert.equal(M.parseRate(bad), null);
  assert.equal(M.convert(5000, 'JPY', 'HKD', '0.048396'), 24198);
  assert.equal(M.convertBack(24000, 'JPY', 'HKD', '0.048396'), 4959);
  assert.equal(M.convert(10000, 'HKD', 'TWD', '4.2078'), 421);
  assert.equal(M.convert(100, 'THB', 'HKD', '0.2306'), 23);
});

test('a bill is split without losing a unit', () => {
  const four = ['me', 'ming', 'mei', 'other-1'].map((who) => ({ who }));
  assert.deepEqual(split({ total: 10001, method: 'equal', payer: 'me', parts: four }).map((s) => s.amount), [2501, 2500, 2500, 2500]);
  assert.deepEqual(split({ total: 10003, method: 'equal', payer: 'ming', parts: four }).map((s) => s.amount), [2500, 2503, 2500, 2500]);
  assert.deepEqual(split({ total: 100, method: 'equal', payer: 'me', parts: four.slice(1) }).map((s) => s.amount), [34, 33, 33], 'the payer takes no part');
  assert.deepEqual(split({ total: 11000, method: 'items', payer: 'me', parts: [{ who: 'me', value: 4000 }, { who: 'ming', value: 6000 }] }).map((s) => s.amount), [4400, 6600], 'service falls in proportion');
  assert.deepEqual(split({ total: 1100, method: 'items', payer: 'me', common: 400, parts: [{ who: 'me', value: 200 }, { who: 'ming', value: 400 }] }).map((s) => s.amount), [440, 660], 'shared dishes are divided equally first');
  assert.deepEqual(split({ total: 900, method: 'items', payer: 'me', parts: [{ who: 'me', value: 500 }, { who: 'ming', value: 500 }] }).map((s) => s.amount), [450, 450], 'so does a discount');
  assert.deepEqual(split({ total: 100, method: 'shares', payer: 'me', parts: [{ who: 'me', value: 1000 }, { who: 'ming', value: 1500 }] }).map((s) => s.amount), [40, 60]);
  assert.throws(() => split({ total: 100, method: 'exact', payer: 'me', parts: [{ who: 'me', value: 1 }, { who: 'ming', value: 98 }] }), /不等於總額/);
  assert.throws(() => split({ total: 100, method: 'items', payer: 'me', parts: [{ who: 'me', value: 0 }] }));
  assert.throws(() => split({ total: 100, method: 'equal', payer: 'me', parts: [] }));
  assert.throws(() => split({ total: 100, method: 'exact', payer: 'me', parts: [{ who: 'ming', value: null }] }), /填好/);
  assert.equal(parseWeight('1.5'), 1500);
  assert.equal(parseWeight('x'), null);
  for (let i = 0; i < 3000; i++) {
    const n = 1 + Math.floor(Math.random() * 9);
    const total = 1 + Math.floor(Math.random() * 1e9);
    const w = Array.from({ length: n }, () => Math.floor(Math.random() * 1e6));
    w[0] += 1;
    const out = allocate(total, w, Math.floor(Math.random() * (n + 1)) - 1);
    assert.equal(out.reduce((a, b) => a + b, 0), total);
    assert.ok(out.every((x) => x >= 0));
  }
});

test('an entry becomes one claim per friend, only where the owner is involved', () => {
  const paidByMe = entry('dinner', { total: 10001, cur: 'JPY', parts: [{ who: 'me' }, { who: 'ming' }, { who: 'mei' }] });
  const paidByMing = entry('taxi', { total: 9000, cur: 'TWD', payer: 'ming', parts: [{ who: 'me' }, { who: 'ming' }, { who: 'mei' }] });
  const { all, problems } = derive(book([paidByMe, paidByMing]));
  assert.deepEqual(problems, []);
  assert.deepEqual(all.map((c) => [c.id, c.dir, c.cur, c.amount, c.status]), [['e:dinner:ming', 'in', 'JPY', 3333, 'open'], ['e:dinner:mei', 'in', 'JPY', 3333, 'open'], ['e:taxi:ming', 'out', 'TWD', 3000, 'open']]);
});

test('the card charge replaces the original amount as the debt', () => {
  const e = entry('hotel', { total: 5000, cur: 'JPY', parts: [{ who: 'me' }, { who: 'ming' }], charged: { cur: 'HKD', total: 26200 } });
  const [c] = derive(book([e])).all;
  assert.deepEqual([c.cur, c.amount], ['HKD', 13100]);
});

test('a repayment settles what was picked, or the oldest first', () => {
  const entries = [owes('b', 20000, 'HKD', { date: '2026-12-21' }), owes('a', 10000), owes('y', 500, 'JPY')];
  const { all } = derive(book(entries));
  const auto = planPayment({ claims: all, dir: 'in', cur: 'HKD', amount: 15000 });
  assert.deepEqual(auto.items, [{ claim: 'e:a:ming', cur: 'HKD', amount: 10000 }, { claim: 'e:b:ming', cur: 'HKD', amount: 5000 }]);
  let l = derive(book(entries, [pay('p1', { amount: 15000 }, auto)]));
  assert.deepEqual(l.all.map((c) => c.status), ['settled', 'open', 'partial'], 'JPY is left alone');
  const picked = planPayment({ claims: all, picked: ['e:b:ming'], dir: 'in', cur: 'HKD', amount: 20000 });
  l = derive(book(entries, [pay('p1', { amount: 20000 }, picked)]));
  assert.equal(l.claims.get('e:b:ming').status, 'settled');
  assert.equal(l.claims.get('e:a:ming').status, 'open');
});

test('paying in another currency: the example from the plan', () => {
  const entries = [owes('train', 5000, 'JPY')];
  const { all } = derive(book(entries));
  const args = { claims: all, picked: ['e:train:ming'], dir: 'in', cur: 'HKD', rates: { JPY: { rate: '0.048396', source: 'market', rateDate: '2026-12-25' } } };
  assert.equal(planPayment({ ...args, amount: 0 }).due, 24198);
  const keep = planPayment({ ...args, amount: 24000 });
  assert.deepEqual([keep.items, keep.shortBy, keep.surplus], [[{ claim: 'e:train:ming', cur: 'JPY', amount: 4959 }], { JPY: 41 }, 0]);
  let c = derive(book(entries, [pay('p', { amount: 24000 }, keep)])).claims.get('e:train:ming');
  assert.deepEqual([c.status, c.remaining], ['partial', 41]);
  const waive = planPayment({ ...args, amount: 24000, waive: true });
  c = derive(book(entries, [pay('p', { amount: 24000 }, waive)])).claims.get('e:train:ming');
  assert.deepEqual([c.status, c.paid, c.waived], ['settled', 4959, 41]);
  assert.deepEqual(planPayment({ ...args, amount: 24000, rates: {} }).missing, ['JPY']);
});

test('one payment for debts in several currencies', () => {
  const entries = [owes('train', 5000, 'JPY'), owes('tea', 300, 'TWD'), owes('bus', 5000)];
  const { all } = derive(book(entries));
  const plan = planPayment({ claims: all, picked: all.map((c) => c.id), dir: 'in', cur: 'HKD', amount: 40000, rates: { JPY: { rate: '0.048396', source: 'market' }, TWD: { rate: '0.24', source: 'manual' } } });
  assert.deepEqual(plan.legs.map((l) => [l.cur, l.used]), [['HKD', 5000], ['JPY', 24198], ['TWD', 7200]]);
  assert.equal(plan.surplus, 3602);
  const l = derive(book(entries, [pay('p', { amount: 40000 }, plan)]));
  assert.deepEqual(l.problems, []);
  assert.ok(entries.every((e) => entryStatus(claimsOfEntry(l, e.id)) === 'settled'));
  assert.deepEqual(totals(l.all), [{ cur: 'HKD', in: 0, out: 3602, net: -3602 }], 'the surplus is owed back');
});

test('an overpayment can be dropped, or used against a later debt', () => {
  const plan = planPayment({ claims: derive(book([owes('a', 10000)])).all, dir: 'in', cur: 'HKD', amount: 12000 });
  assert.equal(totals(derive(book([owes('a', 10000)], [pay('p', { amount: 12000, dropped: 2000 }, plan)])).all).length, 0);
  const entries = [owes('a', 10000), owes('later', 5000)];
  const p = pay('p', { amount: 12000 }, plan);
  const l = derive(book(entries, [p]));
  const o = planOffset(l.all, 'HKD');
  assert.equal(o.amount, 2000);
  const off = { id: 'o', type: 'offset', pid: 'ming', date: '2026-12-26', note: '', createdAt: clock++, ...o };
  const after = derive(book(entries, [p, off]));
  assert.deepEqual(after.problems, []);
  assert.deepEqual([after.claims.get('c:p').status, after.claims.get('e:later:ming').remaining], ['settled', 3000]);
  assert.ok(derive(book(entries, [off])).problems.length, 'the payment can’t go while its credit is used');
});

test('offsetting sets both sides against each other, only when asked', () => {
  const entries = [owes('a', 20000), iOwe('b', 5000), iOwe('c', 300, 'JPY')];
  const l = derive(book(entries));
  assert.deepEqual(totals(l.all, ['HKD']), [{ cur: 'HKD', in: 20000, out: 5000, net: 15000 }, { cur: 'JPY', in: 0, out: 300, net: -300 }]);
  assert.equal(planOffset(l.all, 'JPY'), null);
  const after = derive(book(entries, [{ id: 'o', type: 'offset', pid: 'ming', date: '2026-12-26', note: '', createdAt: 1, ...planOffset(l.all, 'HKD') }]));
  assert.deepEqual([after.claims.get('e:a:ming').remaining, after.claims.get('e:b:ming').status], [15000, 'settled']);
});

test('changes that contradict a repayment are caught', () => {
  const entries = [owes('a', 10000)];
  const p = pay('p', { amount: 6000 }, planPayment({ claims: derive(book(entries)).all, dir: 'in', cur: 'HKD', amount: 6000 }));
  const data = book(entries, [p]);
  assert.deepEqual(derive(data).problems, []);
  assert.ok(derive(apply(data, { del: { entries: ['a'] } })).problems.length);
  assert.ok(derive(apply(data, { put: { entries: [owes('a', 5000)] } })).problems.length);
  assert.ok(derive(apply(data, { put: { entries: [owes('a', 10000, 'JPY')] } })).problems.length);
  assert.deepEqual(derive(apply(data, { put: { entries: [owes('a', 6000)] } })).problems, []);
  assert.ok(derive({ ...data, people: [] }).problems.length);
  assert.equal(data.entries.length, 1);
});

test('random books never lose or invent money', () => {
  const rnd = (n) => Math.floor(Math.random() * n);
  for (let run = 0; run < 300; run++) {
    const entries = Array.from({ length: 1 + rnd(6) }, (_, i) => (rnd(3) ? owes : iOwe)(`e${i}`, 1 + rnd(50000), ['HKD', 'JPY', 'TWD', 'THB'][rnd(4)], { date: `2026-12-${10 + rnd(10)}` }));
    const settlements = [];
    for (let k = 0; k < 5; k++) {
      const l = derive(book(entries, settlements));
      const dir = rnd(2) ? 'in' : 'out';
      const amount = 1 + rnd(60000);
      const picked = rnd(2) ? l.all.filter(() => rnd(2)).map((c) => c.id) : [];
      const rates = Object.fromEntries(['HKD', 'JPY', 'TWD', 'THB'].map((c) => [c, { rate: M.rateText(Math.random() * 10 + 0.001), source: 'manual' }]));
      const plan = planPayment({ claims: l.all, picked, dir, cur: 'HKD', amount, rates, waive: !!rnd(2) });
      assert.equal(plan.legs.reduce((a, x) => a + x.used, 0) + plan.surplus, amount);
      settlements.push(pay(`s${k}`, { dir, amount }, plan));
      const o = planOffset(derive(book(entries, settlements)).all, 'HKD');
      if (o && rnd(2)) settlements.push({ id: `o${k}`, type: 'offset', pid: 'ming', date: '2026-12-26', note: '', createdAt: clock++, ...o });
      assert.deepEqual(derive(book(entries, settlements)).problems, []);
    }
    const data = book(entries, settlements);
    assert.deepEqual(readBackup(makeBackup(data, ['HKD'])).data, data);
  }
});

test('a statement reads from the friend’s side', () => {
  const entries = [owes('晚餐', 2500, 'JPY'), owes('車票', 300, 'TWD', { date: '2026-12-21' }), iOwe('咖啡', 4000, 'HKD', { date: '2025-12-22' })];
  const p = pay('p', { cur: 'JPY', amount: 1000 }, planPayment({ claims: derive(book(entries)).all, dir: 'in', cur: 'JPY', amount: 1000 }));
  const text = statement(people[0], derive(book(entries, [p])).all, ['TWD', 'HKD', 'JPY'], '2026-12-25');
  assert.equal(text, '阿明 對賬（截至 2026-12-25）\n\n你欠我：\n・12/20 晚餐 JPY 2,500（尚欠 JPY 1,500）\n・12/21 車票 TWD 300\n\n我欠你：\n・2025/12/22 咖啡 HKD 40.00\n\n合計：你欠我 TWD 300、JPY 1,500；我欠你 HKD 40.00');
  assert.match(statement(people[1], derive(book(entries)).all, [], '2026-12-25'), /全部結清/);
});

test('market rates: only a code and a date are sent, and gaps fall back a day', async () => {
  assert.equal(sources('2026-12-05', 'JPY')[0], 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@2026.12.5/v1/currencies/jpy.min.json');
  assert.equal(sources('2026-12-05', 'JPY')[1], 'https://2026-12-05.currency-api.pages.dev/v1/currencies/jpy.min.json');
  const asked = [];
  const get = async (url) => { asked.push(url); return url.includes('2026.12.24') ? { ok: true, json: async () => ({ date: '2026-12-24', jpy: { hkd: 0.048395957 } }) } : { ok: false }; };
  assert.deepEqual(await marketRate('2026-12-25', 'JPY', 'HKD', get), { rate: '0.048396', rateDate: '2026-12-24' });
  assert.equal(asked.length, 3);
  assert.equal(await marketRate('2024-03-01', 'JPY', 'HKD', get), null);
  await assert.rejects(marketRate('2026-12-20', 'THB', 'HKD', async () => { throw new Error('net'); }));
  assert.equal(await marketRate('2026-12-20', 'THB', 'HKD', async () => ({ ok: false })), null);
});

test('a damaged backup is refused whole', () => {
  const entries = [owes('a', 10000)];
  const p = pay('p', { amount: 6000 }, planPayment({ claims: derive(book(entries)).all, dir: 'in', cur: 'HKD', amount: 6000 }));
  const good = JSON.parse(makeBackup(book(entries, [p]), ['HKD', 'JPY']));
  assert.deepEqual(readBackup(JSON.stringify(good)).favourites, ['HKD', 'JPY']);
  const broken = (fn) => { const b = structuredClone(good); fn(b); return () => readBackup(JSON.stringify(b)); };
  assert.throws(() => readBackup('{'), /不是代付簿/);
  assert.throws(broken((b) => { b.format = 'flight-log-backup'; }), /不是代付簿/);
  assert.throws(broken((b) => { b.version = 2; }), /較新/);
  assert.throws(broken((b) => { delete b.people; }), /不完整/);
  assert.throws(broken((b) => { b.entries[0].total = 1; }), /第 1 項賬目/);
  assert.throws(broken((b) => { b.entries[0].cur = 'XXX'; }), /第 1 項賬目/);
  assert.throws(broken((b) => { b.entries.push(b.entries[0]); }), /第 2 項賬目/);
  assert.throws(broken((b) => { b.settlements[0].amount = 1.5; }), /還款紀錄/);
  assert.throws(broken((b) => { b.settlements[0].amount = 100; }), /對不上/);
  assert.throws(broken((b) => { b.entries = []; }), /對不上/);
  assert.throws(broken((b) => { b.people = []; }), /對不上/);
});

test('days', () => {
  assert.ok(isDay('2028-02-29') && !isDay('2026-02-29') && !isDay('2026-13-01') && !isDay(null));
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(shortDay('2026-12-05', '2026-12-25'), '12月5日');
  assert.equal(shortDay('2025-12-05', '2026-12-25'), '2025年12月5日');
  assert.ok(within('2026-12-20', { start: '2026-12-20', end: '2026-12-24' }) && within('2027-01-01', { start: '2026-12-20', end: null }) && within('2026-12-20', {}));
  assert.ok(!within('2026-12-25', { start: '2026-12-20', end: '2026-12-24' }) && !within('2026-12-19', { start: '2026-12-20', end: null }));
  assert.equal(claimId('a', 'b'), 'e:a:b');
});
