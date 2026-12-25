import { h, field, pick, toast, uid, plural } from './ui.js';
import { lensText } from './gear.js';
import * as store from './store.js';
import { newShot, shotMissing, FURNITURE } from './model.js';
import { diagram } from './diagram.js';
import { sortable } from './sortable.js';

export const frame = (title, back, body, foot) => [
  h('header', { class: 'edhead' }, h('div', null, h('h1', null, title), h('a', { class: 'btn', href: back }, 'Done'))),
  h('main', { class: 'band form' }, body, h('p', { class: 'saved' }, foot || (store.kept ? 'Changes save on this device as you type.' : 'This browser is not saving changes.'))),
];
export const remover = (list, item, what, done) => h('button', { type: 'button', class: 'x', 'aria-label': `Remove ${what}`, onclick: e => {
  const at = list.indexOf(item), li = e.currentTarget.closest('li');
  list.splice(at, 1); li.remove(); done();
  toast(`${what[0].toUpperCase() + what.slice(1)} removed`, 'Undo', () => { list.splice(at, 0, item); done(true); });
} });

export function details(doc) {
  const save = () => store.save(doc);
  return frame(doc.kind === 'shoot' ? 'Shoot details' : 'Template details', `#/plan/${doc.id}`, [
    field('Name', doc.name, v => { doc.name = v || 'Untitled'; save(); }),
    doc.kind === 'shoot' && field('Filming date', doc.date, v => { doc.date = v; save(); }, { type: 'date' }),
    field('Summary', doc.intro, v => { doc.intro = v; save(); }, { rows: 2 }),
    field('Note under the schedule', doc.outro, v => { doc.outro = v; save(); }, { rows: 3 }),
  ]);
}

export function schedule(doc, render) {
  const save = redo => { store.save(doc); if (redo) render(); };
  const targets = [['', 'No link'], ...doc.sections.map(x => ['s:' + x.id, x.title || 'Untitled list'])];
  const row = r => {
    const shotPick = (n, label) => h('div', { class: 'field' }, h('label', null, label, h('select', { onchange: e => { r.shots[n] = e.target.value; save(); } },
      doc.shots.map((x, i) => h('option', { value: x.id, selected: r.shots[n] === x.id }, `${i + 1}. ${x.name || 'Untitled'}`)))));
    const extra = h('div', { class: 'pair' });
    const fill = () => extra.replaceChildren(...(r.shots ? [shotPick(0, 'First shot'), shotPick(1, 'Last shot')] : []));
    fill();
    return h('div', { class: 'rowbody' },
      h('div', { class: 'timeline' }, field('Time', r.time, v => { r.time = v; save(); }, { type: 'time' }), remover(doc.schedule, r, 'line', save)),
      field('What happens', r.text, v => { r.text = v; save(); }, { placeholder: r.shots ? 'Optional' : '' }),
      h('div', { class: 'field' }, h('label', null, 'Jumps to', h('select', { onchange: e => {
        const v = e.target.value;
        r.to = v.startsWith('s:') ? v.slice(2) : v === 'lights' ? v : null;
        r.shots = v === 'shots' ? [doc.shots[0].id, doc.shots.at(-1).id] : null;
        fill(); save();
      } }, targets.map(([v, t]) => h('option', { value: v, selected: v === 's:' + r.to }, t)), h('option', { value: 'lights', selected: r.to === 'lights' }, 'Lights'),
        doc.shots.length > 0 && h('option', { value: 'shots', selected: !!r.shots }, 'A run of shots')))), extra);
  };
  const list = sortable(doc.schedule, row, save);
  return frame('Schedule', `#/plan/${doc.id}`, [list, h('button', { type: 'button', class: 'main', onclick: () => list.add({ id: uid(), time: doc.schedule.at(-1)?.time || '', text: '', to: null, shots: null }) }, 'Add line')]);
}

export function section(doc, sec, render) {
  const save = redo => { store.save(doc); if (redo) render(); };
  const row = i => h('div', { class: 'rowbody' },
    sec.type === 'steps' && [field('When', i.when, v => { i.when = v; save(); }), field('Step', i.title, v => { i.title = v; save(); })],
    h('div', { class: 'timeline' }, field(sec.type === 'steps' ? 'Details' : 'Text', i.text, v => { i.text = v; save(); }, { rows: Math.min(6, Math.max(2, Math.ceil(i.text.length / 34))) }), remover(sec.items, i, 'item', save)));
  const list = sortable(sec.items, row, save);
  return frame(sec.title || 'List', `#/plan/${doc.id}/at/${sec.id}`, [
    field('Title', sec.title, v => { sec.title = v; save(); }),
    field('Introduction', sec.intro, v => { sec.intro = v; save(); }, { rows: 2 }),
    list,
    h('button', { type: 'button', class: 'main', onclick: () => list.add({ id: uid(), text: '', when: '', title: '' }) }, 'Add item'),
    sec.type !== 'check' && h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: sec.before, onchange: e => { sec.before = e.target.checked; save(); } }), 'Show above the shots'),
    field('Closing note', sec.outro, v => { sec.outro = v; save(); }, { rows: 2 }),
    h('p', { class: 'sub' }, 'For bold, type **words**. For a link, type [words](https://address).'),
  ]);
}

export function sections(doc, render) {
  const save = redo => { store.save(doc); if (redo) render(); };
  const kinds = { check: 'Checklist', notes: 'Notes', steps: 'Timed steps' };
  const list = sortable(doc.sections, x => h('div', { class: 'rowbody line' },
    h('a', { href: `#/plan/${doc.id}/section/${x.id}` }, h('b', null, x.title || 'Untitled list'), h('span', null, `${kinds[x.type]}, ${plural(x.items.length, 'item')}`)),
    remover(doc.sections, x, 'list', save)), save);
  const add = type => { const x = { id: uid(), type, title: '', intro: '', outro: '', items: [] }; doc.sections.push(x); save(); location.hash = `#/plan/${doc.id}/section/${x.id}`; };
  return frame('Lists', `#/plan/${doc.id}`, [list, h('div', { class: 'row' }, Object.entries(kinds).map(([k, t]) => h('button', { type: 'button', class: 'quiet', onclick: () => add(k) }, `Add ${t.toLowerCase()}`)))]);
}

export function shots(doc, render) {
  const save = redo => { store.save(doc); if (redo) render(); };
  const list = sortable(doc.shots, x => h('div', { class: 'rowbody line' }, h('span', { class: 'n pos' }, doc.shots.indexOf(x) + 1),
    h('a', { href: `#/plan/${doc.id}/shot/${x.id}` }, h('b', null, x.name || 'Untitled shot'), h('span', null, shotMissing(x).length ? 'Needs details' : `${x.framing}, ${lensText(x)}, ${x.minutes} min`)),
    remover(doc.shots, x, 'shot', redo => { save(redo); if (!redo) [...list.children].forEach((li, i) => li.querySelector('.pos').replaceChildren(String(i + 1))); })), save);
  return frame('Shots', `#/plan/${doc.id}/at/shots`, [
    doc.shots.length ? h('p', { class: 'sub' }, 'Drag to reorder. Tap a shot to edit it. The schedule follows the new order, but shot numbers you typed in notes do not.') : h('p', { class: 'sub' }, 'No shots yet.'), list,
    h('button', { type: 'button', class: 'main', onclick: async () => {
      const start = await pick('What is in the room?', ['bed', 'chair', 'sofa'].map(value => ({ value, label: FURNITURE[value].label, picture: diagram(newShot(value), FURNITURE[value].label.toLowerCase()) })));
      if (!start) return;
      const x = newShot(start); doc.shots.push(x); save(); location.hash = `#/plan/${doc.id}/shot/${x.id}`; } }, 'Add shot')]);
}
