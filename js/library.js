import { h, field, choice, slider, toast, uid } from './ui.js';
import * as store from './store.js';
import { library } from './model.js';
import { tabs } from './home.js';
import { lookCard } from './plan.js';
import { lightEditor } from './shot.js';
import { frame } from './edit.js';
import { room, gearSpec } from './light.js';
const types = { stand: 'Light on a stand', room: 'Room light', other: 'Other gear' };

export function libraryPage() {
  const lib = library();
  return [
    h('header', { class: 'band top' }, h('h1', null, 'Gear and looks'), h('p', null, 'Shared by every shoot. Changing a look here leaves shots that already use it as they are.')),
    tabs('#/library'),
    h('main', { class: 'band' },
      h('section', null, h('h2', null, 'Room'), h('p', { class: 'sub' }, `${room().width} ft wide, ${room().walls.toLowerCase()} walls, camera balanced to ${room().balance}K. Used for the light estimate.`), h('a', { class: 'btn', href: '#/library/room' }, 'Edit room')),
      h('section', null, h('h2', null, 'Lighting looks'),
        h('div', { class: 'looks' }, lib.looks.map(k => lookCard(k, null, h('a', { class: 'edit', href: '#/library/look/' + k.id, 'aria-label': `Edit ${k.name}` }, 'Edit')))),
        h('button', { class: 'main', onclick: () => { const k = { id: uid(), name: 'New look', color: '#ffd99a', note: '', lights: [] }; const l = structuredClone(lib); l.looks.push(k); store.save(l); location.hash = '#/library/look/' + k.id; } }, 'Add look')),
      h('section', null, h('h2', null, 'Gear'),
        h('ul', { class: 'plans' }, lib.gear.map(g => h('li', { class: 'plan' }, h('a', { href: '#/library/gear/' + g.id }, h('b', null, g.name || 'Unnamed'), h('span', null, types[g.type] + (g.note ? `. ${g.note}` : '')))))),
        h('button', { class: 'main', onclick: () => { const g = { id: uid(), type: 'stand', mark: String(lib.gear.length + 1).slice(0, 2), name: '', note: '' }; const l = structuredClone(lib); l.gear.push(g); store.save(l); location.hash = '#/library/gear/' + g.id; } }, 'Add gear'))),
  ];
}
function drop(lib, list, item, render) {
  const at = lib[list].indexOf(item);
  lib[list].splice(at, 1); store.save(lib); location.hash = '#/library';
  toast(`${item.name || 'Item'} removed`, 'Undo', () => { lib[list].splice(at, 0, item); store.save(lib); render(); });
}
export function lookPage(id, render) {
  const lib = library(), k = lib.looks.find(x => x.id === id), save = () => store.save(lib);
  return k && frame(k.name, '#/library', [
    field('Name', k.name, v => { k.name = v; save(); }), field('Card color', k.color, v => { k.color = v; save(); }, { type: 'color', class: 'swatch' }),
    field('Note', k.note, v => { k.note = v; save(); }, { rows: 2 }), h('h2', null, 'Lights'), lightEditor(k.lights, save),
    h('div', { class: 'row end' }, h('button', { class: 'danger', onclick: () => drop(lib, 'looks', k, render) }, 'Delete look'))]);
}
export function gearPage(id, render) {
  const lib = library(), g = lib.gear.find(x => x.id === id), save = () => store.save(lib);
  const number = (label, k, max, hint) => field(label, gearSpec(g)[k], v => { const n = parseFloat(v); if (n > 0) g[k] = Math.min(max, n); else delete g[k]; save(); }, { type: 'number', inputmode: 'decimal', min: 1, max, hint });
  return g && frame(g.name || 'New gear', '#/library', [
    field('Name', g.name, v => { g.name = v; save(); }),
    choice('Type', Object.values(types), types[g.type], v => { g.type = Object.keys(types).find(t => types[t] === v); save(); render(); }),
    field('Mark on diagrams', g.mark, v => { g.mark = v.slice(0, 2); save(); }, { hint: 'One or two characters, such as 1 or S.' }),
    g.type === 'stand' && [number('Brightness at 1 meter, in lux', 'lux', 200000, 'At full power, from the maker\'s spec sheet.'), number('Brightness at 0.5 meters, in lux', 'lux05', 800000, 'Optional. With both readings, close-up light is more accurate.'),
      number('Beam angle in degrees', 'beam', 170, 'Leave as it is if the maker does not list one.')],
    g.type === 'room' && number('Total lumens', 'lumens', 50000, 'All the bulbs in the room added up, at full power.'),
    g.type !== 'other' && h('div', { class: 'pair' }, number('Warmest white, in K', 'tempMin', 20000), number('Coolest white, in K', 'tempMax', 20000)),
    g.type !== 'other' && number('RGB output compared with white, in %', 'rgbOut', 100, 'Most lights are dimmer in RGB. 35 is a guess unless you have measured yours.'),
    field('Note', g.note, v => { g.note = v; save(); }, { rows: 3 }),
    h('div', { class: 'row end' }, h('button', { class: 'danger', onclick: () => drop(lib, 'gear', g, render) }, 'Delete gear'))]);
}
export function roomPage() {
  const lib = structuredClone(library()), set = o => { lib.room = { ...lib.room, ...o }; store.save(lib); }, r = room();
  return frame('Room', '#/library', [
    h('p', { class: 'sub' }, 'These shape the light estimate on every diagram.'),
    slider('Room width', r.width, v => `${v} ft`, v => set({ width: v }), { min: 8, max: 40 }),
    choice('Walls', ['Light', 'Medium', 'Dark'], r.walls, v => set({ walls: v })),
    slider('Camera white balance', r.balance, v => `${v}K`, v => set({ balance: v }), { min: 2500, max: 10000, step: 100 }),
    h('p', { class: 'sub' }, 'Lights warmer than the white balance look orange, and cooler ones look blue.'),
  ]);
}
