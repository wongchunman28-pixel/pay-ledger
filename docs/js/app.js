import { h, toast, hideToast } from './dom.js';
import * as store from './store.js';
import { derive } from './ledger.js';
import { FAVOURITES } from './money.js';
import { overview } from './views/overview.js';
import { entries, blankFilter } from './views/entries.js';
import { events, event } from './views/events.js';
import { edit } from './views/edit.js';
import { entry } from './views/entry.js';
import { person } from './views/person.js';
import { pay } from './views/pay.js';
import { offset } from './views/offset.js';
import { settle } from './views/settle.js';
import { settings } from './views/settings.js';

const TABS = ['overview', 'entries', 'events'];
const VIEWS = { overview, entries, events, new: edit, edit, entry, person, pay, offset, settle, event, settings };
const WITH_ID = ['edit', 'entry', 'person', 'pay', 'offset', 'settle', 'event'];
const REMIND_AFTER = 14 * 86400000;
const view = document.getElementById('view');
const tabs = document.getElementById('tabs');

const nav = navigator;
const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
const installed = nav.standalone === true || matchMedia('(display-mode: standalone)').matches;

/** What every view gets: the data, what follows from it, and the ways to change it. */
const app = {
  data: store.empty(),
  ledger: derive(store.empty()),
  favourites: FAVOURITES,
  lastCur: null,
  lastEvent: null,
  backupAt: null,
  dirtySince: null, // the first change that no backup has
  filter: blankFilter(),
  seed: null, // what the next form starts from
  needsInstall: ios && !installed,

  person: (id) => app.data.people.find((p) => p.id === id),
  event: (id) => app.data.events.find((e) => e.id === id),
  entry: (id) => app.data.entries.find((e) => e.id === id),
  settlement: (id) => app.data.settlements.find((s) => s.id === id),
  /** Friends in use, the most recent first. */
  friends() {
    const last = new Map();
    for (const c of app.ledger.all) last.set(c.pid, Math.max(last.get(c.pid) ?? 0, c.createdAt));
    return app.data.people.filter((p) => !p.archived).sort((a, b) => (last.get(b.id) ?? 0) - (last.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'zh-Hant'));
  },

  go(hash, seed = null) { app.seed = seed; location.hash = hash; },
  /** Leave this page for good: it won't be there on the way back. `flash` is a message for the next page. */
  replace(hash, ...flash) {
    pending = flash.length ? flash : null;
    history.replaceState({ i: at }, '', `#${hash}`);
    render();
  },
  back(fallback, ...flash) {
    if (at === 0) { app.replace(fallback, ...flash); return; }
    pending = flash.length ? flash : null;
    history.back();
  },
  refresh() { render(true); },
  get remindBackup() { return app.dirtySince !== null && Date.now() - app.dirtySince > REMIND_AFTER; },

  /** Every change goes through here: nothing is stored that would leave repayments and debts at odds. */
  async save(change, meta = {}) {
    const next = store.apply(app.data, change);
    const ledger = derive(next);
    if (ledger.problems.length) throw new Error(ledger.problems.join('；'));
    const m = { ...meta, dirtySince: app.dirtySince ?? Date.now() };
    await store.commit(change, m);
    Object.assign(app, { data: next, ledger }, m);
  },
  async setMeta(meta) { await store.saveMeta(meta); Object.assign(app, meta); },
  async replaceAll(data, favourites, at = null) {
    await store.replaceAll(data, favourites, at);
    Object.assign(app, { data, ledger: derive(data), favourites, lastCur: null, lastEvent: null, backupAt: at, dirtySince: null, filter: blankFilter() });
  },
};

// ---- moving between views
const scrolls = new Map();
let current = null;
let at = history.state?.i ?? 0; // how many pages back the first one is
let pending = null;

function parse() {
  const raw = decodeURIComponent(location.hash.slice(1));
  const [, name, id] = /^([a-z]+)-(.+)$/.exec(raw) ?? [null, raw, null];
  return Object.hasOwn(VIEWS, name) && !!id === WITH_ID.includes(name) ? { name, id } : { name: 'overview', id: null };
}

function render(keepScroll = false) {
  const route = parse();
  const key = `${route.name}-${route.id ?? ''}`;
  if (current && !keepScroll) scrolls.set(current, scrollY);
  const y = keepScroll ? scrollY : scrolls.get(key) ?? 0;
  const changed = current !== key;
  current = key;
  view.className = `v-${route.name}`;
  view.replaceChildren(VIEWS[route.name](app, route.id));
  app.seed = null;
  tabs.hidden = !TABS.includes(route.name);
  for (const a of tabs.querySelectorAll('.tabs a')) a.setAttribute('aria-current', a.hash === `#${route.name}` ? 'page' : 'false');
  document.title = `${view.querySelector('h1')?.textContent ?? '代付簿'} | 代付簿`;
  if (changed) view.focus({ preventScroll: true });
  scrollTo(0, TABS.includes(route.name) || keepScroll ? y : 0);
  if (!keepScroll) {
    hideToast();
    if (pending) toast(...pending);
    else if (route.name === 'overview') offer(); // moving on hides it, coming home brings it back
    pending = null;
  }
}

addEventListener('hashchange', () => {
  if (history.state?.i == null) history.replaceState({ i: ++at }, '');
  else at = history.state.i;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  render();
});
if (history.state?.i == null) history.replaceState({ i: 0 }, '');
history.scrollRestoration = 'manual';
document.addEventListener('visibilitychange', () => {
  // The phone keeps the app open for days, so look for a new version on every return.
  if (document.visibilityState === 'visible') reg?.update().catch(() => {});
});

// ---- offline copy and updates
let reg = null;
const ready = () => !!(reg?.waiting && nav.serviceWorker.controller);
const offer = () => { if (ready()) toast('有新版本可用。', { label: '立即更新', run: app.updates.apply }, 0); };

app.updates = {
  /** The version running now, null without an offline copy, or '' if it doesn’t answer. */
  version: () => new Promise((done) => {
    const worker = nav.serviceWorker?.controller;
    if (!worker) { done(null); return; }
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => done(e.data);
    worker.postMessage('version', [port2]);
    setTimeout(done, 2000, '');
  }),
  ready,
  /** Looks for a new version and waits for it to download. True if there is one. Throws when offline. */
  async check() {
    await reg.update();
    const worker = reg.installing;
    if (worker) await new Promise((done) => worker.addEventListener('statechange', () => worker.state !== 'installing' && done()));
    if (worker?.state === 'redundant') throw new Error('下載未完成。');
    return ready();
  },
  apply() {
    nav.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    reg.waiting?.postMessage('activate');
  },
};

async function serviceWorker() {
  if (!('serviceWorker' in nav)) return;
  reg = await nav.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  const watch = () => reg.installing?.addEventListener('statechange', () => parse().name === 'overview' && offer());
  reg.addEventListener('updatefound', watch);
  watch();
  if (parse().name === 'overview') offer();
}

try {
  const saved = await store.load();
  Object.assign(app, saved, { ledger: derive(saved.data) });
  render();
  nav.storage?.persist?.().catch(() => {});
} catch (e) {
  view.replaceChildren(h('div', { class: 'page' }, h('h1', {}, '未能開啟代付簿'), h('p', {}, `請關閉 App 再開啟一次。如果正在使用私密瀏覽，請改用一般分頁。（${e.message}）`)));
}
serviceWorker().catch(() => {});
