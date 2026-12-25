// Who owes what, worked out from the entries and settlements every time; no status is ever stored.
//
// A claim is one debt between the owner and one friend, in one currency:
//   e:<entry>:<friend>   from an entry
//   c:<settlement>       money paid beyond what was owed, so it is owed back
// `dir` is 'in' when the friend owes the owner and 'out' when the owner owes the friend.
import { convert, convertBack } from './money.js';

export const ME = 'me';
const OTHER = /^other-\d{1,2}$/; // someone at the table who only counts towards the split
export const isOther = (who) => OTHER.test(who);
export const claimId = (entryId, pid) => `e:${entryId}:${pid}`;
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);

/** What an entry is owed in: the original currency, or what the card was really charged. */
export const owed = (e) => (e.charged ? { cur: e.charged.cur, total: e.charged.total, shares: e.charged.shares } : { cur: e.cur, total: e.total, shares: e.shares });

const byAge = (a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1);

export function derive({ people, entries, settlements }) {
  const claims = new Map();
  const problems = [];
  const known = new Set(people.map((p) => p.id));
  const add = (id, c) => {
    if (!known.has(c.pid)) problems.push(`${c.title}：找不到朋友`);
    claims.set(id, { id, paid: 0, waived: 0, history: [], ...c });
  };
  for (const e of entries) {
    const { cur, shares } = owed(e);
    const base = { cur, date: e.date, createdAt: e.createdAt, title: e.title, entry: e };
    if (e.payer === ME) {
      for (const s of shares) if (s.who !== ME && !isOther(s.who) && s.amount > 0) add(claimId(e.id, s.who), { ...base, pid: s.who, dir: 'in', amount: s.amount });
    } else {
      const mine = shares.find((s) => s.who === ME)?.amount ?? 0;
      if (mine > 0) add(claimId(e.id, e.payer), { ...base, pid: e.payer, dir: 'out', amount: mine });
    }
  }
  for (const s of settlements) {
    const credit = creditOf(s);
    if (credit < 0) problems.push('還款金額不足以抵銷所選的賬');
    if (credit > 0) add(`c:${s.id}`, { pid: s.pid, dir: s.dir === 'in' ? 'out' : 'in', cur: s.cur, amount: credit, date: s.date, createdAt: s.createdAt, title: '多付的款項', settlement: s });
  }
  for (const s of settlements) {
    const sides = { in: 0, out: 0 };
    for (const it of s.items) {
      const c = claims.get(it.claim);
      if (!c || c.pid !== s.pid || c.cur !== it.cur || c.settlement === s || (s.type === 'payment' && c.dir !== s.dir)) { problems.push('有還款紀錄對不上賬目'); continue; }
      c.paid += it.amount;
      c.waived += it.waived ?? 0;
      c.history.push({ settlement: s, item: it });
      sides[c.dir] += it.amount;
    }
    if (s.type === 'offset' && sides.in !== sides.out) problems.push('抵銷紀錄兩邊金額不同');
  }
  for (const c of claims.values()) {
    c.remaining = c.amount - c.paid - c.waived;
    if (c.remaining < 0) problems.push(`${c.title}：已還金額多於欠款`);
    c.status = c.remaining <= 0 ? 'settled' : c.paid + c.waived > 0 ? 'partial' : 'open';
  }
  const all = [...claims.values()].sort(byAge);
  return { claims, all, problems: [...new Set(problems)] };
}

export const creditOf = (s) => (s.type === 'payment' ? s.amount - sum(s.legs, (l) => l.used) - (s.dropped ?? 0) : 0);

/** One word for an entry shared by several friends. */
export function entryStatus(claims) {
  if (claims.every((c) => c.status === 'settled')) return 'settled';
  return claims.every((c) => c.status === 'open') ? 'open' : 'partial';
}
export const claimsOfEntry = (ledger, id) => ledger.all.filter((c) => c.entry?.id === id);

/** Per currency: { cur, in, out, net }, from claims that are still open. */
export function totals(claims, order = []) {
  const m = new Map();
  for (const c of claims) {
    if (c.remaining <= 0) continue;
    const t = m.get(c.cur) ?? { cur: c.cur, in: 0, out: 0 };
    t[c.dir] += c.remaining;
    m.set(c.cur, t);
  }
  const rank = (c) => (order.includes(c) ? order.indexOf(c) : order.length);
  return [...m.values()].map((t) => ({ ...t, net: t.in - t.out })).sort((a, b) => rank(a.cur) - rank(b.cur) || (a.cur < b.cur ? -1 : 1));
}

const settle = (claims, amount) => {
  let left = amount;
  return claims.map((c) => { const x = Math.min(left, c.remaining); left -= x; return { claim: c.id, cur: c.cur, amount: x }; });
};

/**
 * What a payment settles. With nothing picked it goes to the oldest debts in its own currency.
 * Each other currency needs a rate: how much of the payment's currency one unit of the debt's is worth.
 */
export function planPayment({ claims, picked = [], dir, cur, amount, rates = {}, waive = false }) {
  const open = claims.filter((c) => c.dir === dir && c.remaining > 0).sort(byAge);
  const auto = picked.length === 0;
  const target = open.filter((c) => (auto ? c.cur === cur : picked.includes(c.id)));
  const curs = [...new Set(target.map((c) => c.cur))].sort((a, b) => (b === cur) - (a === cur));
  const legs = [];
  let items = [];
  const missing = [];
  let left = amount;
  let due = 0;
  for (const k of curs) {
    const group = target.filter((c) => c.cur === k);
    const owes = sum(group, (c) => c.remaining);
    const rate = k === cur ? '1' : rates[k]?.rate;
    if (!rate) { missing.push(k); continue; }
    const need = convert(owes, k, cur, rate);
    due += need;
    let cover = owes;
    let used = need;
    if (left < need) {
      cover = Math.min(owes, convertBack(left, k, cur, rate));
      used = cover ? left : 0;
    }
    left -= used;
    items.push(...settle(group, cover));
    if (cover) legs.push({ cur: k, covered: cover, used, rate, ...(k === cur ? { source: 'same' } : { source: rates[k].source, rateDate: rates[k].rateDate ?? null }) });
  }
  const short = target.filter((c) => !missing.includes(c.cur)).map((c) => ({ c, by: c.remaining - (items.find((i) => i.claim === c.id)?.amount ?? 0) })).filter((x) => x.by > 0);
  if (waive && !auto) for (const { c, by } of short) items.find((i) => i.claim === c.id).waived = by;
  items = items.filter((i) => i.amount > 0 || i.waived);
  const shortBy = {};
  for (const { c, by } of short) shortBy[c.cur] = (shortBy[c.cur] ?? 0) + by;
  return { auto, target, legs, items, missing, due, surplus: left, shortBy };
}

/** Set both directions against each other in one currency, oldest first. Null if one side is empty. */
export function planOffset(claims, cur) {
  const side = (dir) => claims.filter((c) => c.dir === dir && c.cur === cur && c.remaining > 0).sort(byAge);
  const [a, b] = [side('in'), side('out')];
  const amount = Math.min(sum(a, (c) => c.remaining), sum(b, (c) => c.remaining));
  if (!amount) return null;
  return { cur, amount, items: [...settle(a, amount), ...settle(b, amount)].filter((i) => i.amount > 0) };
}
