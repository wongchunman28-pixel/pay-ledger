// Amounts are whole numbers of a currency's smallest unit, so nothing is ever lost to decimals.
// Rates are decimal strings and are multiplied exactly.

// Code: [name, decimals]. Saved amounts depend on the decimals: never change them for a listed currency.
export const CURRENCIES = {
  TWD: ['新台幣', 0], HKD: ['港幣', 2], JPY: ['日圓', 0], THB: ['泰銖', 2],
  CNY: ['人民幣', 2], MOP: ['澳門幣', 2], KRW: ['韓圜', 0], USD: ['美元', 2], EUR: ['歐元', 2], GBP: ['英鎊', 2],
  SGD: ['新加坡元', 2], MYR: ['馬來西亞令吉', 2], VND: ['越南盾', 0], IDR: ['印尼盾', 0], PHP: ['菲律賓披索', 2],
  KHR: ['柬埔寨瑞爾', 0], LAK: ['寮國基普', 0], MMK: ['緬甸元', 0], BND: ['汶萊元', 2], INR: ['印度盧比', 2],
  LKR: ['斯里蘭卡盧比', 2], NPR: ['尼泊爾盧比', 2], MNT: ['蒙古圖格里克', 0], AUD: ['澳元', 2], NZD: ['紐西蘭元', 2],
  CAD: ['加拿大元', 2], CHF: ['瑞士法郎', 2], SEK: ['瑞典克朗', 2], NOK: ['挪威克朗', 2], DKK: ['丹麥克朗', 2],
  ISK: ['冰島克朗', 0], CZK: ['捷克克朗', 2], PLN: ['波蘭茲羅提', 2], HUF: ['匈牙利福林', 0], TRY: ['土耳其里拉', 2],
  AED: ['阿聯酋迪拉姆', 2], ILS: ['以色列新謝克爾', 2], EGP: ['埃及鎊', 2], MAD: ['摩洛哥迪拉姆', 2], ZAR: ['南非蘭特', 2],
  MXN: ['墨西哥披索', 2], BRL: ['巴西雷亞爾', 2],
};
export const FAVOURITES = ['TWD', 'HKD', 'JPY', 'THB'];
export const isCurrency = (c) => typeof c === 'string' && Object.hasOwn(CURRENCIES, c);
export const currencyName = (c) => CURRENCIES[c][0];
export const decimals = (c) => CURRENCIES[c][1];

const clean = (text) => String(text ?? '').normalize('NFKC').replace(/\s/g, '');

/** What was typed, in smallest units; null if it isn't an amount in this currency. */
export function parseAmount(text, cur) {
  let t = clean(text);
  // Commas only as thousands marks: “12,50” must not quietly become 1,250.
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)) t = t.replaceAll(',', '');
  const m = /^(\d{0,12})(?:\.(\d*))?$/.exec(t);
  if (!m || (!m[1] && !m[2])) return null;
  const d = decimals(cur);
  const frac = (m[2] ?? '').replace(/0+$/, '');
  if (frac.length > d) return null;
  return Number(`${m[1] || 0}${frac.padEnd(d, '0')}`);
}

/** Digits only, as they would be typed. */
export function plain(minor, cur) {
  const d = decimals(cur);
  const s = String(Math.abs(minor)).padStart(d + 1, '0');
  return (minor < 0 ? '-' : '') + (d ? `${s.slice(0, -d)}.${s.slice(-d)}` : s);
}
export function digits(minor, cur) {
  const [whole, frac] = plain(minor, cur).split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (frac ? `.${frac}` : '');
}
export const format = (minor, cur) => `${cur} ${digits(minor, cur)}`;

/** A rate as a plain decimal string, or null. */
export function parseRate(text) {
  const t = clean(text);
  return /^\d{0,9}(\.\d{1,12})?$/.test(t) && Number(t) > 0 ? t.replace(/^(?=\.)/, '0') : null;
}
/** A looked-up number, to six significant digits and never in exponent form. */
export function rateText(n) {
  if (!Number.isFinite(n) || n <= 0) return null;
  const places = Math.min(12, Math.max(0, 5 - Math.floor(Math.log10(n))));
  const t = n.toFixed(places);
  return parseRate(t.includes('.') ? t.replace(/\.?0+$/, '') : t);
}

const ten = (n) => 10n ** BigInt(n);
const round = (a, b) => (a * 2n + b) / (b * 2n);
const fraction = (rate) => { const [w, f = ''] = rate.split('.'); return [BigInt(w + f), ten(f.length)]; };

/** `rate` is how much `to` one unit of `from` is worth. */
export function convert(minor, from, to, rate) {
  const [n, d] = fraction(rate);
  return Number(round(BigInt(minor) * n * ten(decimals(to)), d * ten(decimals(from))));
}
/** The other way with the same rate: an amount in `to`, back into `from`. */
export function convertBack(minor, from, to, rate) {
  const [n, d] = fraction(rate);
  return Number(round(BigInt(minor) * d * ten(decimals(from)), n * ten(decimals(to))));
}
