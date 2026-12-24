import { h, field, choice, select, slider, toast, uid } from './ui.js';
import * as store from './store.js';
import { library } from './model.js';
import { tabs } from './home.js';
import { lookCard } from './plan.js';
import { lightEditor } from './shot.js';
import { frame } from './edit.js';
import { room } from './light.js';
import { TYPES, TONES, NUMBERS, SENSORS, LENSES, isLight, specText } from './gear.js';
const GROUPS = [['Cameras', 'Add camera', 'camera', g => g.type === 'camera' || g.type === 'phone', 'Your phone counts too. Each shot can use one of these.'], ['Lenses', 'Add lens', 'lens', g => g.type === 'lens', 'Lenses for cameras that take them off. A phone’s lenses are part of the phone.'],
  ['Lights', 'Add light', 'stand', isLight, 'The light estimate uses these specs.'], ['Other gear', 'Add other gear', 'other', g => g.type === 'other', 'Stands, batteries, microphones and anything else.']];
const fresh = type => ({ id: uid(), type, mark: type === 'stand' ? String(library().gear.filter(isLight).length + 1).slice(0, 2) : '', name: '', note: '', ...(type === 'camera' && { sensorW: 36 }) });

export function libraryPage() {
  const lib = library();
  return [
    h('header', { class: 'band top' }, h('h1', null, 'Gear and looks'), h('p', null, 'Shared by every shoot. Changing a look here leaves shots that already use it as they are.')),
    tabs('#/library'),
    h('main', { class: 'band' },
      GROUPS.map(([title, add, type, mine, about]) => { const list = lib.gear.filter(mine); return h('section', null, h('h2', null, title), h('p', { class: 'sub' }, about),
        list.length > 0 && h('ul', { class: 'plans' }, list.map(g => h('li', { class: 'plan' }, h('a', { href: '#/library/gear/' + g.id }, h('b', null, g.name || 'Unnamed'), h('span', null, [specText(g), g.note].filter(Boolean).join('. ') || 'No specs yet'))))),
        h('button', { class: 'main', onclick: () => { const g = fresh(type), l = structuredClone(lib); l.gear.push(g); store.save(l); location.hash = '#/library/gear/' + g.id; } }, add)); }),
      h('section', null, h('h2', null, 'Room'), h('p', { class: 'sub' }, `${room().width} ft wide, ${room().walls.toLowerCase()} walls, camera balanced to ${room().balance}K. Used for the light estimate.`), h('a', { class: 'btn', href: '#/library/room' }, 'Edit room')),
      h('section', null, h('h2', null, 'Lighting looks'),
        h('div', { class: 'looks' }, lib.looks.map(k => lookCard(k, null, h('a', { class: 'edit', href: '#/library/look/' + k.id, 'aria-label': `Edit ${k.name}` }, 'Edit')))),
        h('button', { class: 'main', onclick: () => { const k = { id: uid(), name: 'New look', color: '#ffd99a', note: '', lights: [] }; const l = structuredClone(lib); l.looks.push(k); store.save(l); location.hash = '#/library/look/' + k.id; } }, 'Add look'))),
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
  if (!g) return null;
  const number = (label, k, hint, shown = g[k]) => field(label, shown, v => { const n = parseFloat(v), [lo, hi] = NUMBERS[k]; if (n >= 0) g[k] = Math.min(hi, Math.max(lo, n)); else delete g[k]; save(); }, { type: 'number', inputmode: 'decimal', min: 0, max: NUMBERS[k][1], hint });
  const word = (label, k, o) => field(label, g[k], v => { if (v.trim()) g[k] = v.slice(0, 100); else delete g[k]; save(); }, o);
  const pair = (...x) => h('div', { class: 'pair' }, x);
  const kind = (label, keys) => choice(label, keys.map(k => TYPES[k]), TYPES[g.type], v => { g.type = keys.find(k => TYPES[k] === v); if (g.type === 'camera') g.sensorW ??= 36; save(); render(); });
  const video = [pair(word('Best video', 'res', { placeholder: '4K' }), number('Most frames a second', 'fps'))];
  const own = g.sensorW && !SENSORS.some(s => s[1] === g.sensorW), tone = g.tone ?? 'rgb';
  const body = {
    phone: () => [kind('Type', ['phone', 'camera']), word('Lens buttons', 'steps', { placeholder: LENSES, hint: 'As they show in the camera app, with commas between them.' }), video,
      number('Main lens aperture, f/', 'stop', 'Fixed on most phones. It fills in the exposure box on your shots.'),
      number('The 1x lens in full-frame mm', 'base', 'Often listed as the main camera’s focal length. 24 is used if you leave it empty.')],
    camera: () => [kind('Type', ['phone', 'camera']), select('Sensor', [...SENSORS.map(s => [String(s[1]), s[0]]), ['own', 'Another size']], own ? 'own' : String(g.sensorW || 36), v => { g.sensorW = v === 'own' ? 30 : +v; save(); render(); }),
      own && number('Sensor width in mm', 'sensorW'), word('Lens mount', 'mount', { placeholder: 'E, RF, Z', hint: 'Shots only offer lenses with the same mount.' }), video, number('Highest ISO you’d use', 'isoMax', 'The exposure box on your shots warns you above this.')],
    lens: () => [pair(number('Shortest mm', 'focMin'), number('Longest mm', 'focMax')), h('p', { class: 'sub' }, 'For a lens that doesn’t zoom, fill in only the shortest.'),
      pair(number('Widest aperture, f/', 'stop'), word('Lens mount', 'mount', { placeholder: 'E, RF, Z' })), pair(number('Closest focus in feet', 'close'), number('Filter size in mm', 'filter'))],
    light: () => [kind('Type', ['stand', 'room']), field('Mark on diagrams', g.mark, v => { g.mark = v.slice(0, 2); save(); }, { hint: 'One or two characters, such as 1 or S.' }),
      h('h2', null, 'Power'), pair(number('Watts at full power', 'watts'), number('Lowest power in %', 'powMin')),
      g.type === 'stand' && [number('Brightness at 1 meter, in lux', 'lux', 'At full power, from the maker’s spec sheet. This gives the closest light estimate.'), number('Brightness at 0.5 meters, in lux', 'lux05', 'Optional. With both readings, close-up light is more accurate.')],
      number(g.type === 'room' ? 'Total lumens' : 'Lumens', 'lumens', g.type === 'room' ? 'All the bulbs in the room added up, at full power.' : 'Used when you have no lux reading. With neither, the estimate goes by watts.'),
      g.type === 'stand' && number('Beam angle in degrees', 'beam', '70 is used if you leave it empty.'),
      h('h2', null, 'Color'), choice('What it can make', Object.values(TONES), TONES[tone], v => { g.tone = Object.keys(TONES).find(k => TONES[k] === v); if (g.tone === 'one') g.tempMax = g.tempMin ??= 5600; save(); render(); }),
      tone === 'one' ? field('Its white, in K', g.tempMin, v => { const n = parseFloat(v); if (n > 0) { g.tempMin = g.tempMax = Math.min(20000, Math.max(1000, n)); save(); } }, { type: 'number', inputmode: 'numeric', min: 1000, max: 20000 })
        : pair(number('Warmest white, in K', 'tempMin'), number('Coolest white, in K', 'tempMax')),
      tone !== 'one' && h('p', { class: 'sub' }, 'Shots only let you pick whites in this range. 2500K to 10000K is used if you leave it empty.'),
      tone === 'rgb' && number('RGB brightness compared with white, in %', 'rgbOut', 'Most lights are dimmer in RGB. 35 is used if you leave it empty.'), number('Color accuracy, CRI', 'cri')],
    other: () => [],
  }[isLight(g) ? 'light' : g.type]();
  return frame(g.name || { stand: 'New light', other: 'New gear' }[g.type] || `New ${TYPES[g.type].toLowerCase()}`, '#/library', [
    field('Name', g.name, v => { g.name = v; save(); }), body, field('Note', g.note, v => { g.note = v; save(); }, { rows: 3 }),
    h('div', { class: 'row end' }, h('button', { class: 'danger', onclick: () => drop(lib, 'gear', g, render) }, `Delete ${isLight(g) ? 'light' : g.type === 'other' ? 'gear' : TYPES[g.type].toLowerCase()}`))].flat(3).filter(Boolean));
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
