// Draws the release from a form file, either to fill in or to read.
import { h, s, field } from './ui.js';
import { shortDate, when, formFor } from './records.js';
import { photo } from './locker.js';
import { content, ageValues } from './release.js';

const walk = function* (fields) { for (const f of fields || []) { yield f; for (const o of f.options || []) yield* walk(o.fields); } };
export const allFields = form => form.parts.flatMap(p => p.items.flatMap(i => [...walk(i.fields)]));
const shown = (form, f, a) => { for (const g of allFields(form)) for (const o of g.options || []) if ([...walk(o.fields)].includes(f)) return a[g.id] === o.value; return true; };
export function unanswered(form, a) {
  const out = allFields(form).filter(f => f.required && shown(form, f, a) && !String(a[f.id] ?? '').trim()).map(f => f.label.replace(/:$/, ''));
  if (a.where === 'only' && !allFields(form).some(f => f.type === 'tick' && a[f.id])) out.push('At least one platform');
  return out;
}
function radio(f, a, value, body, changed) {
  return h('label', { class: 'done' }, h('input', { type: 'radio', name: f.id, value, checked: a[f.id] === value, onchange: () => { a[f.id] = value; changed(f.id); } }), body);
}
function input(f, a, changed) {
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
  return form.parts.map(p => h('section', { class: 'paper' }, p.title && h('h3', null, p.title), p.items.map(i => h('div', { class: 'point' + (i.n ? '' : ' plain') }, i.n && h('b', { class: 'num' }, i.n + '.'),
    h('div', null, i.text && h('p', null, i.text), (i.fields || []).map(f => read(f) ? answer(f, a) : input(f, a, changed)))))));
}

// A finger or mouse signature, kept as a small picture.
export function signPad(label, done) {
  const c = h('canvas', { width: 900, height: 300, role: 'img', 'aria-label': `${label}. Draw here with a finger or mouse.` }), g = c.getContext('2d');
  let last, length = 0;
  const reset = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 300); length = 0; done(null); };
  const at = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * 900 / r.width, (e.clientY - r.top) * 300 / r.height]; };
  reset(); g.lineWidth = 7; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#14161d';
  c.addEventListener('pointerdown', e => { if (!e.isPrimary) return; e.preventDefault(); c.setPointerCapture(e.pointerId); last = at(e); });
  c.addEventListener('pointermove', e => {
    if (!last || !e.isPrimary) return;
    const p = at(e); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke();
    length += Math.hypot(p[0] - last[0], p[1] - last[1]); last = p;
  });
  for (const n of ['pointerup', 'pointercancel']) c.addEventListener(n, () => { last = null; done(length > 120 ? c.toDataURL('image/png') : null); });
  return h('div', { class: 'pad' }, h('div', { class: 'bar' }, h('b', null, label), h('button', { type: 'button', class: 'quiet', onclick: reset }, 'Clear')), c);
}
const signature = (label, x) => h('div', { class: 'signed' }, h('span', null, label), x ? h('img', { src: x.image, alt: 'Signature' }) : h('p', { class: 'blank' }, 'Not signed yet'), x && h('small', null, `${when(x.at)}. Initials ${x.initials}`));
export function releaseView(r) {
  const c = content(r), f = c.form;
  return h('div', { class: 'sheet' }, h('div', { class: 'paper head' }, h('h2', null, f.title), h('p', null, f.notes.join('. ')), f.shoot && h('p', null, h('b', null, `Shoot: ${f.shoot}`))), formBody(f, c.answers, 'read'),
    h('section', { class: 'paper' }, h('h3', null, f.sign.title), h('p', null, f.sign.text), h('div', { class: 'signs' }, signature(f.sign.performer, c.signed), signature(f.sign.producer, c.countersigned))));
}
export function ageView(r) {
  const f = formFor(r).age, v = ageValues(r);
  return h('div', { class: 'sheet' }, h('div', { class: 'paper head' }, h('h2', null, f.title), h('p', null, f.notes.join('. ')), h('p', null, f.text)),
    h('section', { class: 'paper' }, h('dl', { class: 'rows' }, f.rows.map(([k, l, hint]) => h('div', null, h('dt', null, l, hint && h('small', null, hint)), h('dd', null, v[k] || 'Not filled in yet')))),
      h('ul', { class: 'att' }, h('li', null, h('b', null, r.front ? 'Attached: ' : 'Missing: '), f.attached[0]), h('li', null, h('b', null, r.copyAt ? `Kept at ${r.copyAt}: ` : 'Not noted yet: '), f.attached[1])),
      signature(f.signed, r.checked && { ...r.checked, initials: r.checked.by })));
}
// The real photo opens from the vault. Sample records show a drawn card.
export function idPhoto(r, side) {
  if (typeof r[side] !== 'string') return r[side] ? sampleId(r, side) : h('p', { class: 'blank' }, `No photo of the ${side}`);
  const box = h('div', { class: 'idphoto' });
  photo(r[side]).then(u => box.replaceChildren(u ? h('img', { src: u, alt: `Photo ID, ${side}` }) : h('p', { class: 'blank' }, 'This photo isn’t on this device yet.')), () => box.replaceChildren(h('p', { class: 'blank' }, 'This photo could not be opened.')));
  return box;
}
export function sampleId(r, side = 'front') {
  const t = (x, y, v, o) => s('text', { x, y, ...o }, v);
  return s('svg', { viewBox: '0 0 320 200', class: 'idcard', role: 'img', 'aria-label': `Sample ID, ${side}` }, s('rect', { width: 320, height: 200, rx: 14, fill: '#dfe7f2' }), s('rect', { width: 320, height: 40, rx: 14, fill: '#5b7aa8' }), t(16, 27, 'SAMPLE, NOT A REAL ID', { fill: '#fff', 'font-weight': 800, 'font-size': 17 }),
    side === 'front' ? [s('rect', { x: 16, y: 56, width: 92, height: 116, rx: 6, fill: '#b9c6da' }), s('circle', { cx: 62, cy: 98, r: 20, fill: '#7f93b3' }), s('path', { d: 'M28 172a34 38 0 0 1 68 0Z', fill: '#7f93b3' }),
      [['Name', r.legal || 'Sample Person'], ['Born', shortDate(r.dob)], ['Number', r.idNumber || 'SAMPLE'], ['Expires', shortDate(r.idExpiry)]].map(([a, b], i) => [t(124, 68 + i * 29, a, { fill: '#4a5a75', 'font-size': 11 }), t(124, 82 + i * 29, b, { fill: '#14161d', 'font-size': 14, 'font-weight': 700 })])]
      : [0, 1, 2, 3, 4, 5, 6, 7].map(i => s('rect', { x: 20 + i * 35, y: 66, width: 9 + i * 3 % 16, height: 90, fill: '#14161d' })));
}
