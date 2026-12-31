// Draws the release from a form file, either to fill in or to read.
import { h, s, field, choice, pickFile, toast } from './ui.js';
import { draw } from './photos.js';
import { shortDate, when, formFor, SAID } from './records.js';
import { photo } from './locker.js';
import { content, ageValues, howSigned, extraBlanks, extraRow } from './release.js';
import { pointText } from './formparts.js';

const walk = function* (fields) { for (const f of fields || []) { yield f; for (const o of f.options || []) yield* walk(o.fields); } };
export const allFields = form => form.parts.flatMap(p => p.items.flatMap(i => [...walk(i.fields)]));
const shown = (form, f, a) => { for (const g of allFields(form)) for (const o of g.options || []) if ([...walk(o.fields)].includes(f)) return a[g.id] === o.value; return true; };
export function unanswered(form, a) {
  const out = allFields(form).filter(f => f.required && shown(form, f, a) && !String(a[f.id] ?? '').trim()).map(f => f.label.replace(/:$/, ''));
  if (a.where === 'only' && !allFields(form).some(f => f.type === 'tick' && a[f.id])) out.push('At least one platform');
  // A choice can depend on a yes or no elsewhere in the form, such as posting the footage too.
  for (const f of allFields(form)) for (const o of f.options || []) if (a[f.id] === o.value) for (const [k, v] of Object.entries(o.needs || {})) { const x = allFields(form).find(q => q.id === k); if (x && a[k] && a[k] !== v) out.push(`“${o.label}” needs ${v} to “${x.label.replace(/:$/, '')}”`); }
  return out;
}
// An answer in words, for showing what someone changed.
export const answerText = (f, v) => f?.options?.find(o => o.value === v)?.label || v || '';
function radio(f, a, value, body, changed) {
  return h('label', { class: 'done' }, h('input', { type: 'radio', name: f.id, value, checked: a[f.id] === value, onchange: () => { a[f.id] = value; changed(f.id); } }), body);
}
export function input(f, a, changed) {
  const set = v => { a[f.id] = v; changed(f.id); };
  if (f.type === 'yesno') return h('fieldset', { class: 'yesno' }, h('legend', null, f.label), h('div', null, ['Yes', 'No'].map(v => radio(f, a, v, v, changed))));
  if (f.type === 'tick') {
    const more = h('div', { hidden: !a[f.id] }, field(`${f.label} ${f.more || 'details'}`, a[f.id + 'More'], v => { a[f.id + 'More'] = v; changed(f.id); }));
    return h('div', null, h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: a[f.id], onchange: e => { more.hidden = !e.target.checked; set(e.target.checked); } }), f.label), more);
  }
  if (f.type === 'either') {
    const subs = f.options.map(o => h('div', { class: 'sub-fields', hidden: a[f.id] !== o.value }, o.fields.map(x => input(x, a, changed))));
    return h('fieldset', { class: 'either' }, h('legend', { class: 'hide' }, f.label), f.options.map((o, i) => h('div', { class: 'opt' },
      radio(f, a, o.value, h('span', null, h('b', null, o.label), o.text && ' ' + o.text), id => { subs.forEach((d, j) => { d.hidden = j !== i; }); changed(id); }), subs[i])));
  }
  return field(f.label, a[f.id], set, { rows: f.type === 'area' ? 3 : null, type: f.type === 'date' ? 'date' : 'text', class: (f.bare ? 'bare ' : '') + (f.short ? 'short' : '') });
}
function answer(f, a) {
  const v = a[f.id], line = (label, value) => h('div', { class: 'ans' }, !f.bare && h('span', null, label), h('b', null, value || 'Left blank'));
  if (f.type === 'either') return f.options.map(o => h('div', { class: v === o.value ? 'chosen' : 'unchosen' }, h('p', null, h('b', null, `${v === o.value ? 'Chosen: ' : 'Not chosen: '}${o.label}`), o.text && ' ' + o.text), v === o.value && o.fields.map(x => answer(x, a))));
  if (f.type === 'tick') return line(f.label, v ? 'Yes' + (a[f.id + 'More'] ? `, ${a[f.id + 'More']}` : '') : 'No');
  return line(f.label.replace(/:$/, ''), f.type === 'date' ? shortDate(v) : v);
}
export function formBody(form, a, mode, changed = () => {}) {
  const read = f => mode === 'read' || (mode === 'costar' && (f.by === 'producer' || f.by === 'details'));
  // Saying where the footage may go can change which sentences this form needs, so they follow the answer.
  const texts = [], say = i => { const p = h('p', null, pointText(form, i, a)); texts.push([p, i]); return p; }, tell = changed;
  changed = id => { if (id === 'where' || id === form.extra?.site) for (const [p, i] of texts) p.textContent = pointText(form, i, a); tell(id); };
  return form.parts.map(p => h('section', { class: 'paper' }, p.title && h('h3', null, p.title), p.items.map(i => h('div', { class: 'point' + (i.n ? '' : ' plain') }, i.n && h('b', { class: 'num' }, i.n + '.'),
    h('div', null, i.text && say(i), (i.fields || []).map(f => read(f) ? answer(f, a) : input(f, a, changed)))))));
}

// The release opens dark. Saved copies are always light, like paper.
export function paperButton() {
  const light = () => document.documentElement.dataset.paper === 'light', say = () => light() ? 'Dark view' : 'Light view';
  return h('div', { class: 'row papers' }, h('button', { type: 'button', class: 'quiet', 'data-paper-button': true, onclick: () => {
    document.documentElement.dataset.paper = light() ? 'dark' : 'light';
    try { localStorage.setItem('planner-paper', document.documentElement.dataset.paper); } catch { /* It lasts until the page closes. */ }
    for (const b of document.querySelectorAll('[data-paper-button]')) b.textContent = say();
  } }, say()));
}

const canvas = () => { const c = h('canvas', { width: 900, height: 300 }), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 300); return [c, g]; };
const same = (a, b) => [a, b].map(x => x.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()).reduce((x, y) => x === y);
const MEANT = 'This is my own signature, and I mean to sign this document with it.';
function drawn(label, done) {
  const [c, g] = canvas();
  c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${label}. Draw here with a finger.`);
  let last, length = 0;
  const reset = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 300); length = 0; done(null); };
  const at = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * 900 / r.width, (e.clientY - r.top) * 300 / r.height]; };
  g.lineWidth = 7; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#14161d';
  c.addEventListener('pointerdown', e => { if (!e.isPrimary) return; e.preventDefault(); c.setPointerCapture(e.pointerId); last = at(e); });
  c.addEventListener('pointermove', e => {
    if (!last || !e.isPrimary) return;
    const p = at(e); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke();
    length += Math.hypot(p[0] - last[0], p[1] - last[1]); last = p;
  });
  for (const n of ['pointerup', 'pointercancel']) c.addEventListener(n, () => { last = null; done(length > 120 ? { image: c.toDataURL('image/png'), method: 'drawn' } : null); });
  return [h('p', { class: 'sub' }, 'Sign with your finger.'), c, h('button', { type: 'button', class: 'quiet', onclick: reset }, 'Clear')];
}
const meant = set => h('label', { class: 'done' }, h('input', { type: 'checkbox', onchange: e => set(e.target.checked) }), MEANT);
function typed(name, done) {
  let text = '', sure = false;
  const [c, g] = canvas(), wrong = h('p', { class: 'sub', role: 'status' });
  c.className = 'sigimg'; c.setAttribute('aria-hidden', 'true');
  const show = () => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 300); g.fillStyle = '#14161d'; g.textBaseline = 'middle'; g.textAlign = 'center';
    let size = 120; do { g.font = `italic ${size}px "Snell Roundhand", "Segoe Script", "Brush Script MT", cursive`; size -= 6; } while (g.measureText(text).width > 840 && size > 20);
    g.fillText(text, 450, 150);
    const ok = text.trim() && (!name || same(text, name));
    wrong.textContent = text.trim() && !ok ? `Type it exactly as in the release: ${name}` : '';
    done(ok && sure ? { image: c.toDataURL('image/png'), method: 'typed', typed: text.trim() } : null);
  };
  return [field('Type your full legal name', '', v => { text = v; show(); }), wrong, c, meant(v => { sure = v; show(); })];
}
function attached(done) {
  let image = null, sure = false;
  const box = h('div'), tell = () => done(image && sure ? { image, method: 'attached' } : null);
  const pickIt = h('button', { type: 'button', class: 'quiet', onclick: async () => {
    const f = await pickFile('image/*');
    if (!f) return;
    try {
      const p = await draw(f), w = p.naturalWidth || p.width, t = p.naturalHeight || p.height, k = Math.min(900 / w, 300 / t), [c, g] = canvas();
      g.drawImage(p, (900 - w * k) / 2, (300 - t * k) / 2, w * k, t * k); p.close?.();
      image = c.toDataURL('image/jpeg', .85); pickIt.textContent = 'Choose another picture';
      box.replaceChildren(h('img', { class: 'sigimg', src: image, alt: 'Your attached signature' })); tell();
    } catch (e) { toast(e.message); }
  } }, 'Choose a picture');
  return [h('p', { class: 'sub' }, 'Choose a clear picture of your signature on a plain background.'), box, pickIt, meant(v => { sure = v; tell(); })];
}
// A touchscreen signs by finger. Without one, the signer types their name. Either way they can attach a signature instead.
export function signPad(label, done, name = '') {
  const first = navigator.maxTouchPoints > 0 || matchMedia('(any-pointer:coarse)').matches ? 'Draw' : 'Type', box = h('div', { class: 'pad' });
  const show = way => { done(null); box.replaceChildren(...(way === 'Draw' ? drawn(label, done) : way === 'Type' ? typed(name, done) : attached(done))); };
  show(first);
  return h('div', { class: 'pad' }, choice(label, [first, 'Attach'], first, show), box);
}
const signature = (label, x) => h('div', { class: 'signed' }, h('span', null, label), x ? h('img', { src: x.image, alt: 'Signature' }) : h('p', { class: 'blank' }, 'Not signed yet'), x && h('small', null, `${when(x.at)}.${x.initials ? ` Initials ${x.initials}.` : ''}${x.method ? ` ${howSigned(x)}.` : ''}`));
// The shots as they were shown, with the answers that are signed along with the release.
export const shotBody = shots => shots?.length > 0 && h('section', { class: 'paper' }, h('h3', null, 'Shot list and answers'), shots.map((x, i) => h('div', { class: 'point' }, h('b', { class: 'num' }, `${i + 1}.`), h('div', null, h('p', null, h('b', null, x.name || 'Untitled shot')), x.what && h('p', null, x.what), h('div', { class: 'ans' }, h('span', null, 'Answer'), h('b', null, SAID[x.said] || 'None'))))));
// The site's own form for co-stars. `x` has what they filled in and, once they sign, their signature.
export function extraBody(e, x) {
  return h('section', { class: 'paper' }, h('h3', null, e.title), h('p', null, extraBlanks(e, x.facts)), h('ul', { class: 'pl' }, e.points.map(p => h('li', null, p))), h('h4', null, e.idTitle),
    e.rows.map(([k, l]) => h('div', { class: 'ans' }, h('span', null, l), h('b', null, extraRow(k, x.facts[k]) || 'Left blank'))), h('p', { class: 'after-id' }, e.end), 'signed' in x && h('div', { class: 'signs' }, signature(e.sign, x.signed)));
}
export function releaseView(r) {
  const c = content(r), f = c.form;
  return h('div', null, paperButton(), h('div', { class: 'sheet' }, h('div', { class: 'paper head' }, h('h2', null, f.title), h('p', null, f.notes.join('. ')), f.shoot && h('p', null, h('b', null, `Shoot: ${f.shoot}`))), formBody(f, c.answers, 'read'), shotBody(c.shots),
    h('section', { class: 'paper' }, h('h3', null, f.sign.title), h('p', null, f.sign.text), h('div', { class: 'signs' }, signature(f.sign.performer, c.signed), signature(f.sign.producer, c.countersigned))), c.extra && extraBody(f.extra, c.extra)));
}
export function ageView(r) {
  const f = formFor(r).age, v = ageValues(r);
  return h('div', null, paperButton(), h('div', { class: 'sheet' }, h('div', { class: 'paper head' }, h('h2', null, f.title), h('p', null, f.notes.join('. ')), h('p', null, f.text)),
    h('section', { class: 'paper' }, h('dl', { class: 'rows' }, f.rows.map(([k, l, hint]) => h('div', null, h('dt', null, l, hint && h('small', null, hint)), h('dd', null, v[k] || 'Not filled in yet')))),
      h('ul', { class: 'att' }, h('li', null, h('b', null, r.front ? 'Attached: ' : 'Missing: '), f.attached[0]), h('li', null, h('b', null, r.copyAt ? `Kept at ${r.copyAt}: ` : 'Not noted yet: '), f.attached[1])),
      signature(f.signed, r.checked && { ...r.checked, initials: r.checked.by }))));
}
// The real photo opens from the vault. Sample records show a drawn card.
export function idPhoto(r, side, open = photo) {
  if (typeof r[side] !== 'string') return r[side] ? sampleId(r, side) : h('p', { class: 'blank' }, `No photo of the ${side}`);
  const box = h('div', { class: 'idphoto' });
  open(r[side]).then(u => box.replaceChildren(u ? h('img', { src: u, alt: `Photo ID, ${side}` }) : h('p', { class: 'blank' }, 'This photo isn’t on this device yet.')), () => box.replaceChildren(h('p', { class: 'blank' }, 'This photo could not be opened.')));
  return box;
}
export function sampleId(r, side = 'front') {
  const t = (x, y, v, o) => s('text', { x, y, ...o }, v);
  return s('svg', { viewBox: '0 0 320 200', class: 'idcard', role: 'img', 'aria-label': `Sample ID, ${side}` }, s('rect', { width: 320, height: 200, rx: 14, fill: '#dfe7f2' }), s('rect', { width: 320, height: 40, rx: 14, fill: '#5b7aa8' }), t(16, 27, 'SAMPLE, NOT A REAL ID', { fill: '#fff', 'font-weight': 800, 'font-size': 17 }),
    side === 'front' ? [s('rect', { x: 16, y: 56, width: 92, height: 116, rx: 6, fill: '#b9c6da' }), s('circle', { cx: 62, cy: 98, r: 20, fill: '#7f93b3' }), s('path', { d: 'M28 172a34 38 0 0 1 68 0Z', fill: '#7f93b3' }),
      [['Name', r.legal || 'Sample Person'], ['Born', shortDate(r.dob)], ['Number', r.idNumber || 'SAMPLE'], ['Expires', shortDate(r.idExpiry)]].map(([a, b], i) => [t(124, 68 + i * 29, a, { fill: '#4a5a75', 'font-size': 11 }), t(124, 82 + i * 29, b, { fill: '#14161d', 'font-size': 14, 'font-weight': 700 })])]
      : [0, 1, 2, 3, 4, 5, 6, 7].map(i => s('rect', { x: 20 + i * 35, y: 66, width: 9 + i * 3 % 16, height: 90, fill: '#14161d' })));
}
