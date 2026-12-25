// Who carries how much of one bill. The parts always add up to the total.
export const METHODS = {
  equal: '平均分攤',
  full: '全數代付',
  items: '按各自消費',
  exact: '指定金額',
  shares: '按份數',
};

/**
 * Share a total out by weight. What can't be divided goes to the payer if they take part,
 * otherwise one unit at a time to whoever lost most in rounding.
 */
export function allocate(total, weights, payerAt = -1) {
  const w = weights.map(BigInt);
  const all = w.reduce((a, b) => a + b, 0n);
  if (all <= 0n) throw new Error('請輸入分攤的份量。');
  const t = BigInt(total);
  const out = w.map((x) => Number((t * x) / all));
  let rest = total - out.reduce((a, b) => a + b, 0);
  if (payerAt >= 0 && w[payerAt] > 0n) out[payerAt] += rest;
  else {
    const order = w.map((x, i) => [(t * x) % all, i]).sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] > b[0] ? -1 : 1));
    for (const [, i] of order) { if (!rest) break; out[i] += 1; rest -= 1; }
  }
  return out;
}

/** Up to three decimals, as a whole number of thousandths; null if it isn't one. */
export function parseWeight(text) {
  const t = String(text ?? '').normalize('NFKC').trim();
  return /^\d{1,6}(\.\d{1,3})?$/.test(t) ? Math.round(Number(t) * 1000) : null;
}

/**
 * parts: [{ who, value }]. `value` is an amount for exact and items, thousandths of a share for shares.
 * `common` is what everyone ate together, for items.
 */
export function split({ total, method, payer, parts, common = 0 }) {
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error('請輸入金額。');
  if (!parts.length) throw new Error('請選擇分給誰。');
  const payerAt = parts.findIndex((p) => p.who === payer);
  const give = (amounts) => parts.map((p, i) => ({ who: p.who, amount: amounts[i] }));
  if (method === 'full') {
    if (parts.length !== 1) throw new Error('全數代付只可選一個人。');
    return give([total]);
  }
  if (method === 'equal') return give(allocate(total, parts.map(() => 1), payerAt));
  if (parts.some((p) => !Number.isSafeInteger(p.value) || p.value < 0)) throw new Error('請填好每個人的數目，沒有的填 0。');
  const sum = parts.reduce((a, p) => a + p.value, 0);
  if (method === 'exact') {
    if (sum !== total) throw new Error('各人金額加起來不等於總額。');
    return give(parts.map((p) => p.value));
  }
  if (method === 'shares') {
    if (!sum) throw new Error('請至少填一個人的份數。');
    return give(allocate(total, parts.map((p) => p.value), payerAt));
  }
  if (method === 'items') {
    if (!sum && !common) throw new Error('請填各人的消費。');
    // Service, tax or a discount falls on everyone in proportion to what they had.
    return give(allocate(total, parts.map((p) => BigInt(p.value) * BigInt(parts.length) + BigInt(common)), payerAt));
  }
  throw new Error('未知的分攤方法。');
}

/** The same shares, scaled to what was really charged in another currency. */
export function rescale(shares, total, payer) {
  const amounts = allocate(total, shares.map((s) => s.amount), shares.findIndex((s) => s.who === payer));
  return shares.map((s, i) => ({ who: s.who, amount: amounts[i] }));
}
