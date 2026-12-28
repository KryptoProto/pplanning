import { h, longDate, time12, rich, plural, listText, isDark, ask } from './ui.js';
import * as store from './store.js';
import { library, missing, rowText, shotRange, shotNo } from './model.js';
import { isLight, cameraOf, usesPhone, lensText } from './gear.js';
import { expoText } from './exposure.js';
import { diagram } from './diagram.js';
import { planMenu } from './home.js';
import { refStrip } from './refs.js';
import { clearBox } from './vault.js';
import { videosBox } from './videos.js';
import { vault, blocks, saidNo, whoIs, forShoot, unsettled } from './records.js';

export const jump = (id, behavior) => document.getElementById(id)?.scrollIntoView({ behavior });
const pencil = (href, what) => h('a', { class: 'edit', href, 'aria-label': `Edit ${what}` }, 'Edit');

function lightRows(shot) {
  const lib = library(), used = new Set(shot.lights.map(l => l.gear));
  const all = [...shot.lights, ...lib.gear.filter(g => isLight(g) && !used.has(g.id)).map(g => ({ gear: g.id, on: false }))];
  const order = id => lib.gear.findIndex(g => g.id === id);
  return h('ul', { class: 'li' }, all.sort((a, b) => order(a.gear) - order(b.gear)).map(l => {
    const g = lib.gear.find(x => x.id === l.gear) || { name: 'Light no longer in your gear', mark: '?', type: 'stand' };
    return h('li', { class: l.on ? null : 'off' },
      h('i', l.on ? { class: g.type === 'room' ? 'hue' : isDark(l.color) ? 'pale' : null, color: g.type === 'room' ? null : l.color } : null, g.mark || '?'),
      h('span', null, h('b', null, g.name), l.on ? l.text || 'On, no setting yet' : l.text || 'Off'));
  }));
}

export function plan(doc, render) {
  const base = `#/plan/${doc.id}/`, shoot = doc.kind === 'shoot', lib = library();
  const chips = new Map();
  const status = h('p', { class: 'prog' }), filmed = h('div');
  const send = () => filmed.replaceChildren(...[videosBox(doc, render)].filter(Boolean));
  const count = () => { status.textContent = `${doc.shots.filter(x => x.done).length} of ${doc.shots.length} filmed`; };
  count();
  if (shoot) send();
  const gapBox = h('div');
  const showGaps = () => {
    const m = shoot ? missing(doc) : [];
    const was = gapBox.querySelector('details')?.open;
    gapBox.replaceChildren(...(m.length ? [h('details', { class: 'fold', open: was }, h('summary', null, `${plural(m.length, 'thing')} still missing`), h('ul', null, m.map(x =>
      h('li', null, x.jump ? h('button', { class: 'link', onclick: () => jump(x.jump) }, x.text) : h('a', { href: base + x.to }, x.text)))))] : []));
  };
  showGaps();

  const target = r => { const n = shotRange(doc, r); return n ? doc.shots[n[0] - 1].id : r.to; };
  const exists = id => doc.sections.some(x => x.id === id) || doc.shots.some(x => x.id === id) || id === 'lights' || id === 'shots';

  const section = sec => h('section', { id: sec.id, class: 'sec' },
    h('div', { class: 'bar' }, h('h2', null, sec.title || 'Untitled list'), pencil(base + 'section/' + sec.id, sec.title)),
    sec.intro && h('p', { class: 'sub' }, rich(sec.intro)),
    sec.type === 'check' ? h('ul', { class: 'ck' }, sec.items.map(i => h('li', null, h('label', null,
      h('input', { type: 'checkbox', checked: i.done, disabled: !shoot, onchange: e => { i.done = e.target.checked; store.save(doc); showGaps(); } }), h('span', null, rich(i.text))))))
      : sec.type === 'steps' ? h('ol', { class: 'st' }, sec.items.map(i => h('li', null, h('time', null, i.when), h('span', null, h('b', null, i.title), rich(i.text)))))
      : h('ul', { class: 'pl' }, sec.items.map(i => h('li', null, rich(i.text)))),
    sec.outro && h('p', { class: 'after' }, rich(sec.outro)));

  // A No blocks the shot until it is planned without that person. There is no way to film it with them.
  const answer = (x, i) => {
    const here = vault.open ? forShoot(doc.id).filter(r => !r.me && r.sentAt) : [], open = here.flatMap(r => unsettled(r).filter(u => u.id === x.id).map(u => [r, u.why]));
    const stop = blocks(x), said = saidNo(x), out = (x.without || []).filter(id => said.includes(id) || here.some(r => r.id === id));
    const leave = (id, text) => h('button', { type: 'button', class: 'quiet', onclick: async () => {
      if (!await ask({ title: `Film shot ${i + 1} without ${whoIs(id)}?`, text: `Choose this only if they won’t be in the shot at all. ${text}`, action: 'Film without them' })) return;
      (x.without ||= []).push(id); store.save(doc); render(); jump(x.id, 'instant');
    } }, 'Film it without them');
    return [stop.map(id => h('div', { class: 'stop' }, h('b', null, `Blocked for ${whoIs(id)}`), h('p', null, 'They said no to this shot, so it can’t be marked as filmed.'),
      vault.open ? leave(id, 'Their No stays on record.') : vault.form && h('a', { href: '#/records' }, 'Unlock your records to see who'))),
    open.map(([r, why]) => h('div', { class: 'stop' }, h('b', null, `Not settled with ${whoIs(r.id)}`), h('p', null, `${{ talk: 'They want to talk about this shot first.', none: 'They haven’t answered this shot.', changed: 'This shot changed after they signed.' }[why]} They can answer again in a new version of the release.`), h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/records/r/' + r.id }, 'Open their record'), leave(r.id, 'Nothing changes in their release.')))),
    out.map(id => h('div', { class: 'stop' }, h('p', null, `Without ${whoIs(id)}, who ${said.includes(id) ? 'said no to' : 'didn’t agree to'} this shot.`), h('button', { type: 'button', class: 'quiet', onclick: () => { x.without = x.without.filter(q => q !== id); x.done = false; store.save(doc); render(); jump(x.id, 'instant'); } }, said.includes(id) ? 'Block it again' : 'Include them again')))];
  };
  const card = (x, i) => h('article', { id: x.id },
    h('header', null, h('span', { class: 'n' }, i + 1), h('h3', null, x.name || 'Untitled shot'), pencil(base + 'shot/' + x.id, `shot ${i + 1}`)),
    h('ul', { class: 'chips' }, h('li', { class: 'fr' }, h('i', { class: x.framing === 'Vertical' ? 'v' : 'h' }), x.framing), x.cam && h('li', null, cameraOf(x)?.name || 'Camera not in your gear'), lensText(x) && h('li', null, lensText(x)), x.expo && h('li', null, expoText(x)), x.minutes > 0 && h('li', null, `Record ${x.minutes} min`), x.use && h('li', null, x.use)),
    shoot && answer(x, i),
    diagram(x, `shot ${i + 1}`),
    h('div', { class: 'tx' },
      x.what && h('p', null, h('b', null, 'What happens'), x.what),
      x.camera && h('p', null, h('b', null, x.cams?.length ? 'Camera spot 1' : usesPhone(x) ? 'Phone' : 'Camera'), x.camera),
      (x.cams || []).map((c, j) => h('p', null, h('b', null, `Camera spot ${j + 2}`), c.note || 'Shown on the diagram')), lightRows(x),
      x.match && h('p', null, h('b', null, 'Match'), rich(x.match)),
      x.care && h('p', { class: 'care' }, h('b', null, 'Take care'), rich(x.care)),
      refStrip(x.refs.map(id => doc.refs.find(r => r.id === id)).filter(Boolean)),
      h('a', { class: 'edit addref', href: base + 'refs/' + x.id }, 'Add a reference'),
      shoot && h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: x.done, disabled: !x.done && blocks(x).length > 0, onchange: e => { x.done = e.target.checked; store.save(doc); chips.get(x.id).classList.toggle('ok', x.done); count(); send(); } }), `Shot ${i + 1} filmed`)));

  // Anything scheduled between two runs of shots shows as a break between their cards.
  const breaks = new Map();
  let gap = null;
  for (const r of doc.schedule) {
    const n = shotRange(doc, r);
    if (n) { if (gap?.length) breaks.set(n[0], gap); gap = []; } else gap?.push(r);
  }
  const cards = doc.shots.flatMap((x, i) => [breaks.has(i + 1) && h('p', { class: 'brk' }, breaks.get(i + 1).map(r => `${time12(r.time)}: ${rowText(doc, r)}`).join('. ')), card(x, i)]);

  const firstCheck = doc.sections.filter(x => x.type === 'check'), firstNotes = doc.sections.filter(x => x.type !== 'check' && x.before), late = doc.sections.filter(x => x.type !== 'check' && !x.before);
  const chip = (id, t, o) => { const b = h('button', { type: 'button', class: 'chip', onclick: () => jump(id), ...o }, t); chips.set(id, b); return b; };
  const uses = k => { const n = doc.shots.filter(x => x.look === k.id).map(x => shotNo(doc, x.id)); return n.length ? `${n.length > 1 ? 'Shots' : 'Shot'} ${listText(n.map(String))}` : 'No shot uses it'; };

  return [
    h('header', { class: 'band top' },
      h('div', { class: 'bar' }, h('a', { class: 'back', href: '#/' }, 'All shoots'), planMenu(doc, render)),
      h('h1', null, doc.name),
      h('p', null, [shoot ? (doc.date ? longDate(doc.date) + '.' : 'No date yet.') : 'Template.', doc.intro].filter(Boolean).join(' ')),
      shoot && doc.shots.length > 0 && status, gapBox,
      h('div', { class: 'bar' }, h('h2', { class: 'small' }, 'Schedule'), pencil(base + 'schedule', 'schedule')),
      h('ol', { class: 'tl' }, doc.schedule.map(r => { const to = target(r); return h('li', null, h('time', null, time12(r.time)), to && exists(to) ? h('button', { class: 'link', onclick: () => jump(to) }, rowText(doc, r)) : h('span', null, rowText(doc, r))); })),
      doc.outro && h('p', { class: 'after' }, rich(doc.outro))),
    h('nav', { 'aria-label': 'Jump to' }, h('div', null, firstCheck.slice(0, 1).map(x => chip(x.id, 'Before')),
      doc.shots.map((x, i) => chip(x.id, i + 1, { class: 'chip' + (x.done ? ' ok' : blocks(x).length ? ' blocked' : ''), 'aria-label': `Shot ${i + 1}${blocks(x).length ? ', blocked' : ''}` })),
      late.map(x => chip(x.id, x.title)), lib.looks.length > 0 && chip('lights', 'Lights'))),
    shoot && clearBox(doc, render),
    shoot && filmed,
    h('main', null,
      h('div', { class: 'band two' }, firstCheck.map(section), firstNotes.map(section),
        h('a', { class: 'quiet add', href: base + 'sections' }, 'Add or reorder lists')),
      h('section', { class: 'band wine', id: 'refs' }, h('div', { class: 'bar' }, h('h2', null, 'References'), pencil(base + 'refs', 'references')), doc.refs.length ? refStrip(doc.refs) : h('p', { class: 'sub' }, 'Links, screenshots and screen recordings to copy the look from.')),
      h('section', { class: 'band deep', id: 'shots' },
        h('div', { class: 'bar' }, h('h2', null, plural(doc.shots.length, 'shot')), h('a', { class: 'edit', href: base + 'shots' }, 'Add or reorder')),
        doc.shots.length > 0 && h('p', { class: 'sub' }, `Each diagram shows the room from above${doc.shots.some(x => x.props.some(p => p.type === 'bed')) ? ', with the headboard at the top' : ''}. The blue block is the camera, the numbered circles are lights and the dashed circle is the focus point. Not to scale.`),
        h('div', { class: 'cards' }, cards)),
      late.length > 0 && h('div', { class: 'band two wine' }, late.map(section)),
      lib.looks.length > 0 && h('section', { class: 'band', id: 'lights' }, h('div', { class: 'bar' }, h('h2', null, 'Lights'), h('a', { class: 'edit', href: '#/library' }, 'Edit')),
        h('div', { class: 'looks' }, lib.looks.map(k => lookCard(k, uses(k)))))),
  ];
}
export function lookCard(k, use, edit) {
  const lib = library();
  return h('div', { class: 'look', color: k.color }, h('div', { class: 'bar' }, h('h3', null, k.name), edit), use && h('p', null, use), k.note && h('p', null, k.note),
    h('dl', null, [...k.lights, ...lib.gear.filter(g => isLight(g) && !k.lights.some(l => l.gear === g.id)).map(g => ({ gear: g.id, on: false }))].map(l => [h('dt', null, lib.gear.find(g => g.id === l.gear)?.name || 'Removed light'), h('dd', null, l.on ? l.text : 'Off')])));
}
