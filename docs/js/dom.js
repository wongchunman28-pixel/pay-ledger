/** Build an element. Children that are strings become text, never markup. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  setProps(el, props);
  append(el, children);
  if (props?.value != null) el.value = props.value; // after the options of a select
  return el;
}
export function s(tag, props = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  setProps(el, props);
  append(el, children);
  return el;
}
function setProps(el, props) {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false || (k === 'value' && el.tagName !== 'OPTION')) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
}
function append(el, children) {
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c);
}

const ICONS = {
  plus: 'M12 5v14M5 12h14',
  back: 'M14.5 5.5 8 12l6.5 6.5',
  next: 'M9.5 5.5 16 12l-6.5 6.5',
  settings: 'M4 8h9M19 8h1M4 16h1M11 16h9M13 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5 16a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  open: 'M4.5 12a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0',
  partial: 'M4.5 12a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0M12 4.5v15M15 5.3v13.4M17.6 7.3v9.4',
  settled: 'M5.5 12.5l4.3 4.3L18.5 7.5',
};
export const icon = (name) => s('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));

/** Hand a file to the share sheet, or download it. False if the owner backed out. */
export async function shareFile(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) {
      if (e.name === 'AbortError') return false;
      // Sharing isn't allowed here after all; fall through to a download.
    }
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

const toastEl = () => document.getElementById('toast');
let timer;
export function toast(text, action, ms = 5000) {
  clearTimeout(timer);
  const el = toastEl();
  el.replaceChildren(h('span', {}, text), ...(action ? [h('button', { type: 'button', onclick: () => { hideToast(); action.run(); } }, action.label)] : []));
  el.classList.add('on');
  if (ms) timer = setTimeout(hideToast, ms);
}
export function hideToast() {
  clearTimeout(timer);
  toastEl().classList.remove('on');
  toastEl().replaceChildren();
}

function dialog(title, body, buttons, onclose) {
  const d = h('dialog', { 'aria-labelledby': 'dlg-title' }, h('h2', { id: 'dlg-title' }, title), body(() => d), h('div', { class: 'actions' }, buttons(() => d)));
  d.addEventListener('close', () => { onclose(d.returnValue); d.remove(); });
  document.body.append(d);
  d.showModal();
  return d;
}

/** Resolves true if confirmed. */
export const confirmDialog = ({ title, body, yes, danger }) => new Promise((done) => {
  dialog(title, () => h('p', {}, body), (d) => [
    h('button', { type: 'button', class: 'btn', onclick: () => d().close() }, '取消'),
    h('button', { type: 'button', class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => d().close('yes') }, yes)], (v) => done(v === 'yes'));
});

/** A few fields in a dialog. Resolves their values, or null. `check` returns what is wrong, if anything. */
export const askDialog = ({ title, fields, yes = '儲存', check = () => null }) => new Promise((done) => {
  const inputs = Object.fromEntries(fields.map((f) => [f.name, h('input', { id: `ask-${f.name}`, type: f.type ?? 'text', maxlength: f.max, autocomplete: 'off', placeholder: f.placeholder, value: f.value ?? '' })]));
  const error = h('p', { class: 'error', role: 'alert' });
  let result = null;
  const submit = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value.trim()]));
    error.textContent = check(v) ?? '';
    if (error.textContent) return;
    result = v;
    d.close();
  };
  const d = dialog(title, () => h('form', { id: 'ask', novalidate: true, onsubmit: submit }, fields.map((f) => h('div', { class: 'field' }, h('label', { for: `ask-${f.name}` }, f.label), inputs[f.name])), error),
    (box) => [h('button', { type: 'button', class: 'btn', onclick: () => box().close() }, '取消'), h('button', { type: 'submit', form: 'ask', class: 'btn primary' }, yes)], () => done(result));
  inputs[fields[0].name].focus();
});
