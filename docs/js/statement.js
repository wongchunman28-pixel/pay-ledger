// A plain-text statement to paste into a chat. “我” is the owner, “你” the friend it is sent to.
import { format } from './money.js';
import { totals } from './ledger.js';

const day = (d, now) => { const [y, m, n] = d.split('-').map(Number); return `${d.slice(0, 4) === now.slice(0, 4) ? '' : `${y}/`}${m}/${n}`; };

export function statement(person, claims, order, now) {
  const open = claims.filter((c) => c.pid === person.id && c.remaining > 0);
  if (!open.length) return `${person.name}：截至 ${now}，我們的賬已全部結清。`;
  const line = (c) => `・${day(c.date, now)} ${c.title} ${format(c.amount, c.cur)}${c.status === 'partial' ? `（尚欠 ${format(c.remaining, c.cur)}）` : ''}`;
  const block = (title, list) => (list.length ? [title, ...list.map(line), ''] : []);
  const net = totals(open, order);
  const side = (list, text) => (list.length ? [`${text} ${list.map((t) => format(Math.abs(t.net), t.cur)).join('、')}`] : []);
  const result = [...side(net.filter((t) => t.net > 0), '你欠我'), ...side(net.filter((t) => t.net < 0), '我欠你')];
  return [`${person.name} 對賬（截至 ${now}）`, '',
    ...block('你欠我：', open.filter((c) => c.dir === 'in')),
    ...block('我欠你：', open.filter((c) => c.dir === 'out')),
    `合計：${result.length ? result.join('；') : '兩邊剛好打平'}`].join('\n');
}
