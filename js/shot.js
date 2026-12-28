import { h, field, choice, select, pick, slider, toast, uid } from './ui.js';
import * as store from './store.js';
import { library, furnish, canTurn, cameras, FURNITURE, START } from './model.js';
import { dragDiagram, diagram, inFrame, mirror, quarterTurn } from './diagram.js';
import { frame } from './edit.js';
import { vault, forShoot } from './records.js';
import { refPicker } from './refs.js';
import { isLight, cameraOf, lensOf, usesPhone, lensSteps, zoomRange, focal, fits } from './gear.js';
import { settings, match, fixes, widest } from './exposure.js';
import { gearSpec, lightState, readText, writeText, writePower, fromHex, toHex, estimate, room } from './light.js';

const spots = [[16, 62], [84, 62], [10, 36], [90, 36], [16, 88]];
export const blankLight = (gear, i, aim) => ({ gear, on: false, text: '', color: '#f4b400', mode: 'white', temp: 5600, power: 50, x: spots[i % 5][0], y: spots[i % 5][1], tx: aim.x, ty: aim.y });

// Every control for one light. The written setting and the controls update each other.
export function lightControls(l, g, changed) {
  const box = h('div', { class: 'lbody' }), text = field('Setting', l.text, v => {
    l.text = v;
    Object.assign(l, readText(v));
    changed(); draw();
  }, { placeholder: '5600K, 40%, through a white sheet' });
  const typed = text.querySelector('input'), knobs = h('div', { class: 'lbody' });
  const set = (o, redo) => {
    const st = { ...lightState(l, g), ...o };
    Object.assign(l, { mode: st.mode, temp: st.temp, color: st.color, power: st.power, soft: st.soft, height: st.height });
    if ('mode' in o || 'temp' in o || 'color' in o || 'power' in o) typed.value = l.text = writeText(l.text, st);
    changed();
    if (redo) draw();
  };
  const spec = gearSpec(g);
  function draw() {
    const st = lightState(l, g);
    let tone;
    if (st.mode === 'white' && spec.tempMin === spec.tempMax) tone = h('p', { class: 'sub' }, `This light makes one white, ${spec.tempMin}K.`);
    else if (st.mode === 'white') tone = slider('White temperature', st.temp, v => `${v}K`, v => set({ temp: v }), { min: spec.tempMin, max: spec.tempMax, step: 100 });
    else {
      const rgb = fromHex(st.color), swatch = field('Color', st.color, v => { fromHex(v).forEach((n, i) => { rgb[i] = n; nums[i].querySelector('input').value = n; }); set({ color: v }); }, { type: 'color', class: 'swatch' });
      const nums = ['Red', 'Green', 'Blue'].map((n, i) => field(n, rgb[i], v => { rgb[i] = Math.max(0, Math.min(255, Math.round(+v) || 0)); const c = toHex(rgb); swatch.querySelector('input').value = c; set({ color: c }); }, { type: 'number', inputmode: 'numeric', min: 0, max: 255 }));
      tone = h('div', { class: 'rgb' }, swatch, nums);
    }
    knobs.replaceChildren(slider('Power', st.power, v => `${Math.round(v)}%`, v => set({ power: v }), { min: Math.ceil(spec.powMin), max: 100 }),
      ...(spec.tone === 'rgb' ? [choice('Light type', ['White', 'RGB color'], st.mode === 'white' ? 'White' : 'RGB color', v => set({ mode: v === 'White' ? 'white' : 'rgb' }, true))] : []), tone,
      ...(g.type === 'stand' ? [slider('Height of the light', st.height, v => `${v} ft`, v => set({ height: v }), { min: 1, max: 9, step: .5 }),
        h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: st.soft, onchange: e => set({ soft: e.target.checked }) }), 'Softened by a sheet or diffuser')] : []));
  }
  draw();
  box.append(knobs, text);
  return box;
}
export function lightEditor(lights, changed, aim = () => START) {
  const gear = library().gear.filter(isLight);
  if (!gear.length) return h('p', { class: 'sub' }, 'Add your lights in ', h('a', { href: '#/library' }, 'Gear and looks'), ' first.');
  return h('ul', { class: 'lights' }, gear.map((g, i) => {
    let l = lights.find(x => x.gear === g.id);
    const body = h('div');
    const fill = () => body.replaceChildren(...(l?.on ? [lightControls(l, g, changed)] : []));
    fill();
    return h('li', null, h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: l?.on, onchange: e => {
      if (!l) { l = blankLight(g.id, i, aim()); lights.push(l); }
      l.on = e.target.checked; fill(); changed();
    } }), g.name), body);
  }));
}

export function shotPage(doc, x, render) {
  const base = `#/plan/${doc.id}/`, no = doc.shots.indexOf(x) + 1, lib = library();
  const save = () => store.save(doc);
  let moving = false, svg, sel = 'phone';
  const stage = h('div', { class: 'stage' }), warn = h('p', { class: 'care', hidden: true }), panel = h('div', { class: 'panel', hidden: true });
  const check = () => {
    const bad = inFrame(x).map(l => lib.gear.find(g => g.id === l.gear)?.name || 'A light');
    warn.hidden = !bad.length;
    warn.textContent = bad.length ? `In the camera's view: ${bad.join(', ')}. Move it, or turn the camera.` : '';
  };
  const gauge = h('div', { class: 'gauge' });
  const showLight = h('input', { type: 'checkbox', checked: room().show, onchange: e => { const l = structuredClone(library()); l.room = { ...l.room, show: e.target.checked }; store.save(l); draw(); } });
  const drawGauge = () => {
    if (!x.lights.some(l => l.on)) return gauge.replaceChildren(h('p', { class: 'sub' }, 'Turn on a light below to see how it falls.'));
    const spot = cameras(x).find(c => c[0] === sel)?.[1] || x.phone, e = estimate(x, spot), sum = e.each.reduce((a, q) => a + q.lux, 0) || 1;
    const name = q => lib.gear.find(g => g.id === q.gear)?.name || 'Light', rest = sum - e.each[0].lux, ratio = e.each[0].lux / rest;
    const lux = e.lux < 10 ? e.lux.toFixed(1) : e.lux < 100 ? Math.round(e.lux) : Math.round(e.lux / 10) * 10;
    gauge.replaceChildren(h('div', { class: 'mix' }, h('i', { color: e.color }), h('p', null, h('b', null, `About ${lux.toLocaleString('en-US')} lux at the focus circle`), h('span', null, 'The square is the mixed color there on something white.'))),
      h('ul', null, e.each.map(q => { const n = Math.round(q.lux / sum * 100); const bar = h('i'); bar.style.width = n + '%'; return h('li', null, h('span', null, name(q)), h('span', { class: 'track' }, bar), h('span', null, n + '%')); })),
      e.each.length > 1 && rest > 0 ? h('p', null, ratio < 1 ? 'No single light is stronger than the rest together. Expect soft, even contrast.' : `${name(e.each[0])} is ${ratio >= 10 ? 'over 10' : ratio.toFixed(1)} times as strong as the rest together. ${ratio > 4 ? 'Expect deep shadows.' : 'Expect gentle shadows.'}`) : '',
      usesPhone(x) && e.lux < 100 ? h('p', { class: 'care' }, 'Dim for a phone. Expect grain, so raise the power or move a light closer.') : '');
  };
  // Sets the lights from the camera settings. The figures follow every change to the lights, lens or diagram.
  const expoOut = h('div', { class: 'expo-out', role: 'status' }), expoBox = h('div', { class: 'expo' });
  const stopsText = v => { const n = Math.abs(v); return n < 1.05 && n >= .95 ? '1 stop' : `${n.toFixed(1)} stops`; };
  const drawExpo = () => {
    const m = match(x), s = settings(x), cam = cameraOf(x), wide = widest(x), lux = v => (v < 10 ? +v.toFixed(1) : v < 100 ? Math.round(v) : Math.round(v / 10) * 10).toLocaleString('en-US');
    if (!m) return expoOut.replaceChildren(h('p', { class: 'sub' }, 'Turn on a light below first.'));
    const warnings = [wide && s.stop < wide && `This lens only opens to f/${wide}.`, cam?.isoMax < s.iso && `That is above the highest ISO you set for this camera, ${cam.isoMax.toLocaleString('en-US')}.`].filter(Boolean);
    const close = Math.abs(m.off) < .1, same = m.powers.every(q => q.to === Math.round(q.power)), dark = m.left < 0, name = q => q.g?.name || 'Light';
    const say = o => o.iso ? `ISO ${o.iso.toLocaleString('en-US')}` : o.stop ? `f/${o.stop}` : `1/${o.shutter}`;
    const ways = m.limit ? fixes(x, m) : [];
    const apply = () => {
      const old = structuredClone({ lights: x.lights, expo: x.expo });
      for (const q of m.powers) { q.l.power = q.to; q.l.text = writePower(q.l.text, q.to); }
      x.expo = { ...s };
      const redo = () => { changed(); drawLights(); if (moving) drawPanel(); };
      redo(); toast('Lights set', 'Undo', () => { x.lights = old.lights; if (old.expo) x.expo = old.expo; else delete x.expo; redo(); });
    };
    expoOut.replaceChildren(...[
      h('p', null, h('b', null, close ? 'Your lights match these settings.' : `Your lights are ${stopsText(m.off)} too ${m.off > 0 ? 'bright' : 'dark'} for these settings.`), ` You need about ${lux(m.need)} lux at the focus circle and have about ${lux(m.now)}.`),
      ...warnings.map(t => h('p', { class: 'care' }, t)),
      m.limit && h('p', { class: 'care' }, `${m.limit === 'high' ? 'At the most these lights can give' : 'At the least these lights can give'} with the same balance, the shot is still ${stopsText(m.left)} too ${dark ? 'dark' : 'bright'}. ${ways.length ? `Change one of these too, or move a light ${dark ? 'closer' : 'back'}:` : `Move a light ${dark ? 'closer, or add another' : 'back, or turn one off'}.`}`),
      ways.length > 0 && h('div', { class: 'row' }, ways.map(o => h('button', { type: 'button', class: 'quiet', onclick: () => { x.expo = { ...s, ...o }; save(); drawExpoBox(); } }, say(o)))),
      !close && !same && h('ul', null, m.powers.map(q => h('li', null, h('span', null, name(q)), h('span', null, `${Math.round(q.power)}% now`), h('span', null, `${q.to}%`)))),
      !close && !same && m.powers.some(q => q.to < 5) && h('p', { class: 'sub' }, 'Whole percents are coarse this low, so the balance between lights may shift a little.'),
      !close && !same && h('button', { type: 'button', class: 'main', onclick: apply }, m.limit === 'high' ? 'Raise the lights as far as they go' : m.limit === 'low' ? 'Lower the lights as far as they go' : 'Set the lights to match'),
    ].filter(Boolean));
  };
  const drawExpoBox = () => {
    const s = settings(x), put = (label, k, hint) => field(label, s[k], v => { const n = parseFloat(String(v).replace(/^\s*(1\s*\/|f\s*\/)/i, '')); if (!(n > 0)) return; x.expo = { ...settings(x), [k]: n }; save(); drawExpo(); }, { inputmode: 'decimal', hint });
    expoBox.replaceChildren(h('div', { class: 'three' }, put('Shutter, 1/', 'shutter'), put('Aperture, f/', 'stop'), put('ISO', 'iso')), expoOut);
    drawExpo();
  };
  const draw = id => {
    drawGauge(); drawExpo();
    if (!moving) { stage.replaceChildren(diagram(x, `shot ${no}`)); check(); return; }
    if (!svg) { svg = dragDiagram(x, now => { sel = now; save(); check(); drawPanel(); drawGauge(); }); stage.replaceChildren(svg); }
    const was = sel;
    sel = svg.redraw(id || sel);
    if (id || was !== sel) drawPanel();
    check();
  };
  const changed = () => { save(); draw(); };
  const toggle = h('button', { type: 'button', class: 'main', onclick: () => {
    moving = !moving; svg = null; toggle.textContent = moving ? 'Finish editing' : 'Edit diagram'; tip.hidden = panel.hidden = !moving; if (moving) drawPanel(); stage.classList.toggle('on', moving); draw();
  } }, 'Edit diagram');
  const tip = h('p', { class: 'sub', hidden: true }, 'Drag a camera, light or furniture to move it. Tap a camera or light to show its circle, then drag the circle to aim it. Tap furniture to show its corner, then drag the corner to resize it.');

  // The panel under the diagram belongs to whatever is selected on it.
  const drawPanel = () => {
    const cams = cameras(x), cam = cams.findIndex(c => c[0] === sel), light = x.lights.find(l => l.on && l.gear === sel), p = x.props.find(q => q.id === sel);
    const drop = (what, list, item, undo) => h('button', { type: 'button', class: 'quiet', onclick: () => {
      const at = list.indexOf(item); list.splice(at, 1); changed();
      toast(`${what} removed`, 'Undo', () => { list.splice(at, 0, item); save(); draw(undo); });
    } }, 'Remove');
    let title, body;
    if (cam === 0) { title = cams.length > 1 ? 'Camera spot 1' : 'Camera'; body = h('p', { class: 'sub' }, 'The main spot. Describe its position below.'); }
    else if (cam > 0) {
      const c = cams[cam][1];
      title = `Camera spot ${cam + 1}`;
      body = [field('Note', c.note, v => { c.note = v; save(); }, { placeholder: 'When to use it, height, angle' }), h('div', { class: 'row' }, drop(title, x.cams, c, c.id))];
    } else if (light) {
      title = lib.gear.find(g => g.id === light.gear)?.name || 'Light';
      const g = lib.gear.find(q => q.id === light.gear);
      body = [g && lightControls(light, g, () => { changed(); drawLights(); }), h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: () => { light.on = false; changed(); drawLights(); } }, 'Turn off and hide'))];
    } else if (p) {
      title = p.label || FURNITURE[p.type].label;
      const size = (label, k, max) => field(label, p[k], v => { p[k] = +v; if (k === 'w') p.x = Math.min(p.x, 99 - p.w); else p.y = Math.min(p.y, 97 - p.h); changed(); }, { type: 'range', min: p.type === 'line' ? 0 : 5, max });
      body = [field('Label', p.label, v => { p.label = v; changed(); }), h('div', { class: 'pair' }, size('Width', 'w', 90), size('Depth', 'h', 90)),
        h('div', { class: 'row' }, canTurn(p) && h('button', { type: 'button', class: 'quiet', onclick: () => { quarterTurn(p); changed(); drawPanel(); } }, 'Turn'), drop(title, x.props, p, p.id))];
    }
    panel.replaceChildren(h('h3', null, title), ...[body].flat().filter(Boolean));
  };
  const add = async () => {
    const off = lib.gear.filter(g => g.type === 'stand' && !x.lights.some(l => l.on && l.gear === g.id));
    const v = await pick('Add to the diagram', [cameras(x).length < 9 && { value: 'cam', label: 'Camera spot' }, ...off.map(g => ({ value: g, label: g.name })),
      ...Object.entries(FURNITURE).map(([value, f]) => ({ value, label: value === 'box' ? 'Other furniture' : f.label }))].filter(Boolean));
    if (!v) return;
    let id;
    if (v === 'cam') {
      const n = (x.cams ||= []).length, at = [[14, 50], [86, 50], [50, 90], [14, 14], [86, 14], [22, 88], [78, 88], [50, 60]][n];
      const c = { id: uid(), note: '', x: at[0], y: at[1], tx: x.phone.tx, ty: x.phone.ty };
      x.cams.push(c); id = c.id;
    } else if (v.id) {
      let l = x.lights.find(q => q.gear === v.id);
      if (!l) { l = blankLight(v.id, lib.gear.filter(isLight).indexOf(v), { x: x.phone.tx, y: x.phone.ty }); x.lights.push(l); }
      l.on = true; id = v.id; drawLights();
    } else { const p = furnish(v); x.props.push(p); id = p.id; }
    save();
    if (moving) draw(id); else { toggle.click(); draw(id); }
  };

  const lightBox = h('div');
  const drawLights = () => lightBox.replaceChildren(lightEditor(x.lights, () => { changed(); if (moving) drawPanel(); }, () => ({ x: x.phone.tx, y: x.phone.ty })));
  const applyLook = k => {
    const old = structuredClone({ lights: x.lights, look: x.look });
    x.lights = structuredClone(k.lights); x.look = k.id;
    // Looks are set up around the bed. Without one, lights aimed at the subject follow the focus point.
    if (!x.props.some(p => p.type === 'bed')) for (const l of x.lights) if (Math.hypot(l.tx - START.x, l.ty - START.y) < 9) { l.tx = x.phone.tx; l.ty = x.phone.ty; }
    changed(); drawLights();
    toast(`${k.name} applied`, 'Undo', () => { Object.assign(x, old); changed(); drawLights(); });
  };
  // The lens choices follow the camera.
  const kit = h('div', { class: 'kit' });
  const drawKit = () => {
    const cams = lib.gear.filter(g => g.type === 'phone' || g.type === 'camera'), cam = cameraOf(x), lens = lensOf(x), again = () => { if (x.expo) delete x.expo.stop; changed(); drawKit(); drawExpoBox(); spotField.querySelector('label').textContent = usesPhone(x) ? 'Phone position' : 'Camera position'; };
    const name = g => g.name || 'Unnamed', add = (href, t) => h('p', { class: 'sub' }, h('a', { href }, t));
    const glass = () => {
      const all = lib.gear.filter(g => g.type === 'lens' && (fits(cam, g) || g.id === x.glass)), [a, b] = lens ? zoomRange(lens) : [0, 0];
      if (!all.length) return add('#/library', 'Add a lens that fits in Gear and looks');
      return [select('Lens', [...(lens ? [] : [['', 'Choose a lens']]), ...all.map(g => [g.id, name(g)])], x.glass || '', v => { x.glass = v || null; delete x.focal; again(); }),
        lens && !fits(cam, lens) && h('p', { class: 'care' }, `This lens has a ${lens.mount} mount, and the camera has ${cam.mount}.`),
        a < b && slider('Focal length', focal(x), v => `${v} mm`, v => { x.focal = v; changed(); }, { min: a, max: b })];
    };
    const steps = lensSteps(cam);
    kit.replaceChildren(...[cams.length ? select('Camera', [...(cam ? [] : [['', x.cam ? 'Camera not in your gear' : 'Any phone']]), ...cams.map(g => [g.id, name(g)])], cam ? x.cam : '', v => {
      x.cam = v || null; x.glass = null; delete x.focal;
      const c = cameraOf(x), all = lib.gear.filter(g => g.type === 'lens' && fits(c, g));
      if (c?.type === 'camera' && all.length === 1) x.glass = all[0].id;
      if (usesPhone(x) && !lensSteps(c).includes(x.lens)) x.lens = lensSteps(c).includes('1x') ? '1x' : lensSteps(c)[0];
      again();
    }) : add('#/library', 'Add your cameras and lenses in Gear and looks'),
    usesPhone(x) ? choice('Lens', steps.includes(x.lens) || !x.lens ? steps : [...steps, x.lens], x.lens, v => { x.lens = v; changed(); }) : glass()].flat().filter(Boolean));
  };
  const spotField = field(usesPhone(x) ? 'Phone position' : 'Camera position', x.camera, v => { x.camera = v; save(); }, { rows: 2 });
  drawKit(); drawExpoBox();
  draw(); drawLights();

  return frame(`Shot ${no}`, base + 'at/' + x.id, [
    field('Shot name', x.name, v => { x.name = v; save(); }),
    field('What happens in this shot', x.what, v => { x.what = v; save(); }, { rows: 3, hint: 'Plain words. Your co-star reads this and answers it, and both become part of the signed release.' }),
    vault.open && forShoot(doc.id).some(r => !r.me && r.shown?.some(q => q.id === x.id)) && h('p', { class: 'care' }, 'Someone has signed for this shot. If you change its name or what happens, they need to answer and sign again.'),
    stage, warn,
    h('div', { class: 'row' }, toggle, h('button', { type: 'button', class: 'quiet', onclick: add }, 'Add'), h('button', { type: 'button', class: 'quiet', onclick: () => { mirror(x); changed(); } }, 'Mirror')),
    panel, tip,
    h('h2', null, 'Light estimate'), h('label', { class: 'done' }, showLight, 'Show light on diagrams'), gauge,
    h('p', { class: 'sub' }, 'A guide, not a meter. It covers distance, height, power, color and wall bounce, but not shadows from people or furniture. Set your ', h('a', { href: '#/library/room' }, 'room size and walls'), ' for a closer guess.'),
    choice('Framing', ['Horizontal', 'Vertical'], x.framing, v => { x.framing = v; changed(); }),
    kit,
    h('h2', null, 'Exposure'), h('p', { class: 'sub' }, 'Enter your camera settings, and the planner works out how bright your lights should be. Use it as a starting point, then check your camera’s screen.'), expoBox,
    h('div', { class: 'pair' },
      field('Record time in minutes', x.minutes, v => { x.minutes = Math.max(0, parseFloat(v) || 0); save(); }, { type: 'number', inputmode: 'decimal', min: 0 }),
      field('Where it will be used', x.use, v => { x.use = v; save(); })),
    spotField,
    h('h2', null, 'Lights'),
    lib.looks.length > 0 && h('div', { class: 'row' }, lib.looks.map(k => h('button', { type: 'button', class: 'lookbtn', color: k.color, onclick: () => applyLook(k) }, `Use ${k.name}`))),
    lightBox,
    h('h2', null, 'References'), refPicker(doc, x, save),
    h('h2', null, 'Notes'),
    field('What to match', x.match, v => { x.match = v; save(); }, { rows: 3 }),
    field('Take care', x.care, v => { x.care = v; save(); }, { rows: 2, hint: 'Safety or comfort notes. These stand out on the card.' }),
    h('div', { class: 'row end' },
      h('button', { type: 'button', class: 'quiet', onclick: () => { const d = { ...structuredClone(x), id: uid(), done: false, name: x.name + ' copy' }; delete d.no; delete d.without; doc.shots.splice(no, 0, d); save(); location.hash = base + 'shot/' + d.id; toast('Shot duplicated'); } }, 'Duplicate shot'),
      h('button', { type: 'button', class: 'danger', onclick: () => {
        doc.shots.splice(no - 1, 1); save(); location.hash = base + 'shots';
        toast(`Shot ${no} deleted`, 'Undo', () => { doc.shots.splice(no - 1, 0, x); save(); render(); });
      } }, 'Delete shot')),
  ]);
}
