const SVG = 'http://www.w3.org/2000/svg';
function build(node, props, kids) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'value') node.value = v;
    else if (k === 'checked') node.checked = !!v;
    else if (k === 'color') node.style.setProperty('--c', v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat(Infinity).filter(x => x != null && x !== false && x !== ''));
  return node;
}
// Everything on screen is made from text nodes, never from HTML strings.
export const h = (tag, props, ...kids) => build(document.createElement(tag), props, kids);
export const s = (tag, props, ...kids) => build(document.createElementNS(SVG, tag), props, kids);

export const uid = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
export const safeUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : null; } catch { return null; } };
export const isDark = hex => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 140;
};

// Supports **bold** and [text](https://link) in notes.
export function rich(text) {
  const out = [], re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push(text.slice(at, m.index));
    const url = m[3] && safeUrl(m[3]);
    out.push(m[1] ? h('b', null, m[1]) : url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, m[2]) : m[2]);
    at = re.lastIndex;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

export const time12 = t => {
  if (!/^\d\d:\d\d$/.test(t || '')) return '';
  const [a, b] = t.split(':').map(Number);
  return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${a < 12 ? 'AM' : 'PM'}`;
};
const day = d => { const [y, m, n] = d.split('-').map(Number); return new Date(y, m - 1, n); };
export const longDate = d => day(d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(day(d).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const listText = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);

let timer;
export function toast(text, action, run) {
  const el = document.getElementById('toast');
  clearTimeout(timer);
  const hide = () => el.replaceChildren();
  el.replaceChildren(h('div', null, h('span', null, text), action && h('button', { type: 'button', onclick: () => { hide(); run(); } }, action)));
  timer = setTimeout(hide, action ? 9000 : 4000);
}

export const OTHER = Symbol('other');
export function ask({ title, text, action, danger, field, value = '', other, secret }) {
  return new Promise(done => {
    const input = field && h('input', { id: 'ask-field', value, required: true, autocomplete: secret ? 'current-password' : 'off', type: secret ? 'password' : 'text', spellcheck: secret ? 'false' : null, autocapitalize: secret ? 'none' : null });
    const close = v => { box.close(); box.remove(); done(v); };
    const box = h('dialog', { 'aria-labelledby': 'ask-title', oncancel: e => { e.preventDefault(); close(null); } },
      h('form', { onsubmit: e => { e.preventDefault(); close(input ? (secret ? input.value : input.value.trim()) || null : true); } },
        h('h2', { id: 'ask-title' }, title), [text].flat().filter(Boolean).map(t => h('p', null, t)),
        field && h('label', { class: 'field' }, h('span', null, field), input),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'quiet', onclick: () => close(null) }, 'Cancel'),
          other && h('button', { type: 'button', class: secret ? 'quiet' : 'main', onclick: () => close(OTHER) }, other),
          h('button', { class: danger ? 'danger' : 'main' }, action))));
    document.body.append(box);
    box.showModal();
  });
}

export function pick(title, options) {
  return new Promise(done => {
    const close = v => { box.close(); box.remove(); done(v); };
    const box = h('dialog', { class: 'pick', 'aria-labelledby': 'pick-title', oncancel: e => { e.preventDefault(); close(null); } },
      h('h2', { id: 'pick-title' }, title),
      h('div', { class: 'options' }, options.map(o => h('button', { type: 'button', onclick: () => close(o.value) }, o.picture, h('b', null, o.label)))),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: () => close(null) }, 'Cancel')));
    document.body.append(box);
    box.showModal();
  });
}

export function menu(label, items) {
  const d = h('details', { class: 'menu' }, h('summary', { 'aria-label': label }, 'More'),
    h('div', null, items.filter(Boolean).map(([t, run, risk]) => h('button', { type: 'button', class: risk ? 'risk' : null, onclick: () => { d.open = false; run(); } }, t))));
  d.addEventListener('focusout', e => { if (e.relatedTarget && !d.contains(e.relatedTarget)) d.open = false; });
  return d;
}
document.addEventListener('pointerdown', e => {
  for (const d of document.querySelectorAll('details.menu[open]')) if (!d.contains(e.target)) d.open = false;
});

let fieldNo = 0;
export function field(label, value, set, o = {}) {
  const id = 'f' + ++fieldNo;
  const input = h(o.rows ? 'textarea' : 'input', { id, value: value ?? '', rows: o.rows, type: o.rows ? null : o.type || 'text', autocapitalize: o.type === 'email' ? 'none' : null, placeholder: o.placeholder, inputmode: o.inputmode, min: o.min, max: o.max, autocomplete: 'off', oninput: () => set(input.value) });
  return h('div', { class: 'field' + (o.class ? ' ' + o.class : '') }, h('label', { for: id }, label), input, o.hint && h('small', null, o.hint));
}
export function slider(label, value, show, set, o) {
  const id = 'f' + ++fieldNo, out = h('output', { for: id }, show(value));
  const input = h('input', { id, type: 'range', min: o.min, max: o.max, step: o.step || 1, value, oninput: () => { out.textContent = show(+input.value); set(+input.value); } });
  input.value = value; // Set again once the limits are in place.
  return h('div', { class: 'field' }, h('div', { class: 'bar' }, h('label', { for: id }, label), out), input);
}
export function choice(label, options, value, set) {
  const name = 'c' + ++fieldNo;
  return h('fieldset', { class: 'choice' }, h('legend', null, label), h('div', null, options.map(o =>
    h('label', null, h('input', { type: 'radio', name, checked: o === value, onchange: () => set(o) }), h('span', null, o)))));
}

export function select(label, options, value, set) {
  const id = 'f' + ++fieldNo, el = h('select', { id, onchange: () => set(el.value) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  return h('div', { class: 'field' }, h('label', { for: id }, label), el);
}
export async function saveFile(name, data) {
  const file = data instanceof Blob ? new File([data], name, { type: data.type }) : new File([JSON.stringify(data, null, 1)], name, { type: 'application/json' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = h('a', { href: URL.createObjectURL(file), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
// The input has to be on the page: iPhone Safari can drop one that isn't and never report the choice.
export const pickFile = async accept => (await pickFiles(accept, false))[0];
export function pickFiles(accept, multiple = true) {
  return new Promise(done => {
    const end = f => { i.remove(); done(f); };
    const i = h('input', { type: 'file', accept, multiple, class: 'hide', 'aria-hidden': 'true', tabindex: -1, onchange: () => end([...i.files]), oncancel: () => end([]) });
    document.body.append(i);
    i.click();
  });
}
