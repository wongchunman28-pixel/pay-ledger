// The market rate for a day, from a free public list of daily rates. Only currency codes and a date
// leave the phone. The list is a reference, not what a bank or card charges, so it can always be overtyped.
import { rateText } from './money.js';
import { addDays } from './time.js';

export const FIRST_DAY = '2024-03-02';
const PACKAGE = '@fawazahmed0/currency-api';

export function sources(day, base) {
  const [y, m, d] = day.split('-').map(Number);
  const file = `v1/currencies/${base.toLowerCase()}.min.json`;
  return [`https://cdn.jsdelivr.net/npm/${PACKAGE}@${y}.${m}.${d}/${file}`, `https://${day}.currency-api.pages.dev/${file}`];
}

const cache = new Map();

/**
 * How much `to` one `from` was worth: { rate, rateDate }. A day without a list, such as today before it
 * is out, uses the nearest earlier one. Null if there is none; throws when nothing could be reached.
 */
export async function marketRate(day, from, to, get = fetch) {
  let reached = false;
  const until = Date.now() + 15000;
  for (let back = 0; back <= 3; back++) {
    const d = addDays(day, -back);
    if (d < FIRST_DAY) return null;
    const key = `${d}/${from}`;
    let list = cache.get(key);
    for (const url of list ? [] : sources(d, from)) {
      try {
        const r = await get(url, { signal: AbortSignal.timeout(Math.min(6000, Math.max(1, until - Date.now()))), credentials: 'omit', referrerPolicy: 'no-referrer' });
        reached = true;
        if (!r.ok) continue;
        const j = await r.json();
        if (typeof j?.[from.toLowerCase()] !== 'object') continue;
        list = { day: /^\d{4}-\d{2}-\d{2}$/.test(j.date) ? j.date : d, rates: j[from.toLowerCase()] };
        cache.set(key, list);
        break;
      } catch { /* try the next source */ }
    }
    if (list) {
      const rate = rateText(list.rates[to.toLowerCase()]);
      return rate && { rate, rateDate: list.day };
    }
  }
  // A missing day can look like a failed connection, so only give up after trying every day.
  if (!reached) throw new Error('offline');
  return null;
}
