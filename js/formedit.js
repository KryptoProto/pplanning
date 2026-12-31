// The release form as sections: reorder them, switch them off, change their wording and add your own.
import { h, field, ask, pick, toast, plural, uid } from './ui.js';
import * as store from './store.js';
import { vault } from './records.js';
import { library } from './model.js';
import { formBody, extraBody, paperButton } from './form.js';
import { frame, remover } from './edit.js';
import { sortable } from './sortable.js';
import { always, partOn, itemOn, inUse, numberOf, order, mentions, stale } from './formparts.js';

const toggle = (label, on, set) => h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: on, onchange: e => set(e.target.checked) }), label);
const fixed = () => h('small', { class: 'sub fixed' }, 'Always on');
const reader = form => { const box = h('div'); return h('details', { class: 'fold', ontoggle: e => { if (e.target.open) { const f = inUse(form); box.replaceChildren(paperButton(), h('div', { class: 'sheet' }, h('div', { class: 'paper head' }, h('h2', null, f.title), h('p', null, f.notes.join('. '))), formBody(f, {}, 'read'), h('section', { class: 'paper' }, h('h3', null, f.sign.title), h('p', null, f.sign.text)), f.extra && extraBody(f.extra, { facts: { creator: '________' } }))); } } }, h('summary', null, 'Read it as your co-star will'), box); };
const lawyer = () => h('p', { class: 'draftnote' }, 'The planner doesn’t write or check legal wording. Have a lawyer review the form after you change it. Releases that are already signed never change.');

export function formPage(who, partId, render) {
  const doc = who === 'main' ? null : store.get(who);
  if (who !== 'main' && !doc) return null;
  const back = doc ? `#/plan/${doc.id}/at/clear` : '#/records', here = `#/form/${who}`;
  if (doc && !doc.form) return frame('Release form', back, [h('p', null, `${doc.name} uses your main release form. It’s ready to sign, with this shoot’s name and date filled in.`),
    h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => { doc.form = structuredClone(vault.form); store.save(doc); render(); toast('This shoot now has its own copy to change'); } }, 'Change it for this shoot only'), h('a', { class: 'quiet', href: '#/form/main' }, 'Edit the main form')), reader(vault.form)]);
  const form = doc ? doc.form : library().form;
  const save = redo => { form.at = new Date().toISOString(); store.save(doc || library()); if (redo) render(); };
  const p = form.parts.find(x => x.id === partId);
  if (p) return partPage(form, p, here, save, render);

  const notes = stale(form), before = !doc && library().formBefore;
  const list = sortable(form.parts, x => {
    const on = x.items.filter(i => itemOn(x, i)).length, n = x.items.length;
    return h('div', { class: 'rowbody line' + (partOn(x) ? '' : ' off') }, h('a', { href: `${here}/${x.id}` }, h('b', null, x.title || (always(x) ? 'People, date and place' : 'Untitled section')), h('span', null, partOn(x) ? on === n ? plural(n, 'point') : `${on} of ${plural(n, 'point')} on` : 'Off')),
      always(x) ? fixed() : toggle('On', !x.off, v => { if (v) delete x.off; else x.off = true; save(true); }), x.own && remover(form.parts, x, 'section', save));
  }, () => save(), render);
  return frame(doc ? 'This shoot’s release' : 'Release form', back, [
    h('p', { class: 'sub' }, doc ? `Only ${doc.name} uses this version.` : 'Every shoot uses this form, unless you give a shoot its own version. Drag to reorder.'), lawyer(),
    before && h('div', { class: 'care' }, h('b', null, 'An earlier version of your form was kept'), h('p', null, 'You imported a new one, or changed the form on two devices.'), h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: async () => { if (!await ask({ title: 'Switch to the earlier version?', text: 'The two versions swap places, so you can switch back.', action: 'Switch' })) return; const l = library(); [l.form, l.formBefore] = [l.formBefore, l.form]; l.form.at = new Date().toISOString(); store.save(l); render(); } }, 'Use the earlier version'), h('button', { class: 'quiet', onclick: async () => { if (!await ask({ title: 'Delete the earlier version?', text: 'This can’t be undone.', action: 'Delete', danger: true })) return; delete library().formBefore; store.save(library()); render(); } }, 'Delete it'))),
    notes.length > 0 && h('div', { class: 'care' }, h('b', null, 'Check the point numbers'), h('p', null, 'The numbering changed, and these points mention numbers:'), h('ul', null, notes.map(([q, i]) => h('li', null, h('a', { href: `${here}/${q.id}` }, `${i.n ? `Point ${numberOf(form, i)}: ` : ''}${i.text.length > 90 ? i.text.slice(0, 90) + '…' : i.text}`))))),
    list,
    h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => { const x = { id: uid().slice(0, 12), title: '', own: true, items: [] }; form.parts.push(x); save(); location.hash = `${here}/${x.id}`; } }, 'Add section')),
    h('p', { class: 'sub' }, 'Signatures and the age record always come at the end.'),
    h('details', { class: 'fold' }, h('summary', null, 'Title and signature wording'), h('div', { class: 'task' }, field('Form title', form.title, v => { if (v.trim()) { form.title = v; save(); } }), field('Words above the signatures', form.sign.text, v => { form.sign.text = v; save(); }, { rows: 3 }))),
    form.extra && h('section', { class: 'task' }, h('h2', null, form.extra.name), h('p', { class: 'sub' }, 'The site’s own form, in its own words, so the wording can’t be edited here. Co-stars sign it after the release when the footage may go on that site. You don’t sign it. Anything it repeats is left out of the release they sign with it.'),
      toggle('Ask co-stars to sign it', !form.extra.off, v => { if (v) delete form.extra.off; else form.extra.off = true; save(true); })),
    reader(form),
    doc && h('div', { class: 'row end' }, h('button', { class: 'danger', onclick: async () => { if (!await ask({ title: 'Go back to the main form?', text: 'This shoot’s own version is deleted. Signed releases keep the wording they were signed with.', action: 'Use main form', danger: true })) return; delete doc.form; store.save(doc); render(); } }, 'Use the main form instead')),
  ]);
}

// Every answer label on a point, with its choices, can be reworded.
function labels(f, save) {
  const list = f.options ? f.options.flatMap(o => [field('Choice', o.label, v => { o.label = v; save(); }), o.text != null && field('What it means', o.text, v => { o.text = v; save(); }, { rows: 3, hint: /\{point:\w+\}/.test(o.text) ? 'The part in { } turns into the right point number by itself.' : null }), o.fields.length > 0 && h('div', { class: 'sub-fields' }, o.fields.map(x => labels(x, save))),
    o.fields.some(x => x.type === 'tick') && h('button', { type: 'button', class: 'quiet', onclick: async () => { const label = await ask({ title: 'Add a tick box', field: 'Its name', action: 'Add' }); if (!label) return; o.fields.push({ type: 'tick', id: 'x' + uid().slice(0, 10), label, more: '', own: true }); save(true); } }, 'Add a tick box')])
    : f.bare ? [] : [field(f.type === 'tick' ? 'Tick box' : f.type === 'yesno' ? 'Yes or no question' : 'Answer label', f.label, v => { f.label = v; save(); })];
  return list;
}
function partPage(form, p, here, save, render) {
  const must = always(p);
  const row = i => {
    const own = i.own && i.fields?.[0], question = own?.type === 'yesno', off = !itemOn(p, i);
    const text = own || i.text != null || i.own ? field(own ? 'Question' : 'Wording', question ? own.label : i.text, v => {
      if (question) own.label = v; else { i.text = v; if (own) own.label = v.slice(0, 80); }
      if (mentions(form, i)) i.seen = order(form);
      save();
    }, { rows: 4 }) : null;
    return h('div', { class: 'rowbody point-edit' + (off ? ' off' : '') }, h('div', { class: 'bar' }, h('b', null, off ? 'Off' : !i.n ? 'Not numbered' : numberOf(form, i) ? `Point ${numberOf(form, i)}` : 'New point'), must && !i.own ? fixed() : toggle('On', !i.off, v => { if (v) delete i.off; else i.off = true; save(true); }), i.own && remover(p.items, i, 'point', save)),
      mentions(form, i) && i.seen !== order(form) && !off && h('div', { class: 'care' }, h('p', null, 'This mentions point numbers, and the numbering changed. Correct the wording, or confirm it’s right.'), h('button', { type: 'button', class: 'quiet', onclick: () => { i.seen = order(form); save(true); } }, 'It’s right')),
      text, own ? toggle('Must be answered', own.required, v => { if (v) own.required = true; else delete own.required; save(); }) : (i.fields || []).map(f => labels(f, save)));
  };
  return frame(p.title || (must ? 'People, date and place' : 'New section'), here, [
    (p.title || p.own) && field('Section title', p.title, v => { p.title = v; save(); }),
    must && h('p', { class: 'sub' }, 'This section is part of every release. You can change its wording and add points, but not switch off what’s here.'),
    p.items.length ? sortable(p.items, row, () => save(), render) : h('p', { class: 'sub' }, 'No points yet.'),
    h('button', { class: 'main', onclick: async () => {
      const kind = await pick('What kind of point?', [['none', 'Wording only'], ['area', 'Written answer'], ['yesno', 'Yes or no']].map(([value, label]) => ({ value, label })));
      if (!kind) return;
      const id = 'x' + uid().slice(0, 10);
      p.items.push({ id: uid().slice(0, 12), own: true, n: 1, ...(kind !== 'yesno' && { text: '' }), ...(kind !== 'none' && { fields: [{ type: kind, id, label: '', required: true, ...(kind === 'area' && { bare: true }) }] }) });
      save(true); [...document.querySelectorAll('.point-edit textarea')].at(-1)?.focus();
    } }, 'Add point'),
  ]);
}
