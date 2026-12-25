// Dates are the phone's own calendar days, as YYYY-MM-DD.
const two = (n) => String(n).padStart(2, '0');
export const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const today = () => dayOf(new Date());
export function isDay(t) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t ?? '');
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
  return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3];
}
export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
/** Whether a day belongs to an event; an open end counts as still going on. */
export const within = (day, { start, end }) => (!start || day >= start) && (!end || day <= end);
/** 12月20日, with the year unless it is this year. */
export function shortDay(day, now = today()) {
  const [y, m, d] = day.split('-').map(Number);
  return `${day.slice(0, 4) === now.slice(0, 4) ? '' : `${y}年`}${m}月${d}日`;
}
export function stamp(ms) {
  const d = new Date(ms);
  return `${shortDay(dayOf(d))} ${two(d.getHours())}:${two(d.getMinutes())}`;
}
