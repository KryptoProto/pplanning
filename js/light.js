// Estimates how the lights fall in the room. Distances are in metres, brightness in lux.
// Included: distance, beam width, height, power, color, a diffusing sheet, and light bounced off the walls.
// Left out: shadows from people and furniture, skin and fabric color, windows, and other lamps.
import { library, cameras } from './model.js';

const SUBJECT = .8, CEILING = 2.4, FT = .3048, GRID = 50, ROWS = 49, SOFT_BEAM = 100, SHEET = .5;
export const ROOM = { width: 15, walls: 'Light', balance: 5600, show: true };
const WALLS = { Light: .75, Medium: .45, Dark: .12 };
export const room = () => ({ ...ROOM, ...library().room });
// A light with no lux reading is worked out from its lumens, or failing that from its watts at a typical 90 lumens each.
const fromLumens = g => { const lm = g?.lumens ?? (g?.watts ? g.watts * 90 : 0); return lm ? lm * (power(g.beam ?? 70) + 1) / (2 * Math.PI) : 1000; };
export const gearSpec = g => {
  const lo = g?.tempMin ?? 2500, hi = g?.tempMax ?? 10000, tone = g?.tone ?? 'rgb';
  return { lux: g?.lux ?? (g?.lux05 ? g.lux05 / 4 : fromLumens(g)), lux05: g?.lux05 ?? null, tempMin: Math.min(lo, hi), tempMax: tone === 'one' ? Math.min(lo, hi) : Math.max(lo, hi), beam: g?.beam ?? 70, lumens: g?.lumens ?? (g?.watts ? g.watts * 90 : 1600), rgbOut: g?.rgbOut ?? 35, powMin: g?.powMin ?? 0, tone };
};

const WORDS = [['red-orange', '#ff4a1c'], ['pale blue', '#9fd0ff'], ['deep blue', '#1f3dff'], ['magenta', '#ff2fb4'], ['violet', '#8b3dff'], ['purple', '#a03dff'], ['amber', '#ffa63d'], ['orange', '#ff8a1f'], ['pink', '#ff5fa8'], ['teal', '#12b5a8'], ['green', '#2fe05a'], ['blue', '#3f6dff'], ['red', '#ff2a1c']];
const K = /\b(\d{4,5})\s*K\b/i, RGB = /\bRGB\s*(\d{1,3})\D(\d{1,3})\D(\d{1,3})/i, PCT = /(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?\s*%/;
export const toHex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const fromHex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));

// Reads what a written setting says, such as "5000K, 30%, with a diffuser".
export function readText(text) {
  const o = {}, k = text.match(K), c = text.match(RGB), p = text.match(PCT);
  if (c) { o.mode = 'rgb'; o.color = toHex(c.slice(1).map(Number)); } else if (k) { o.mode = 'white'; o.temp = Math.max(1000, Math.min(20000, +k[1])); }
  if (p) o.power = Math.min(100, p[2] ? (+p[1] + +p[2]) / 2 : +p[1]);
  return o;
}
const atWall = l => l.tx < 9 || l.tx > 91 || l.ty < 9 || l.ty > 89;
export function lightState(l, gear) {
  const t = l.text || '', r = readText(t), word = WORDS.find(([w]) => t.toLowerCase().includes(w));
  const spec = gearSpec(gear);
  return {
    mode: spec.tone === 'rgb' ? l.mode ?? r.mode ?? 'rgb' : 'white', temp: Math.max(spec.tempMin, Math.min(spec.tempMax, l.temp ?? r.temp ?? 5600)),
    color: l.mode ? l.color : r.color ?? (gear?.type === 'room' && word ? word[1] : l.color),
    power: Math.max(spec.powMin, l.power ?? r.power ?? (/\blow\b/i.test(t) ? 10 : 50)),
    soft: l.soft ?? (/through|diffus|softbox/i.test(t) || (/bounc/i.test(t) && !atWall(l))),
    height: l.height ?? 5.5,
  };
}
// Changes only the power in a written setting.
export const writePower = (text, p) => { const pct = `${Math.round(p)}%`; return !text ? pct : PCT.test(text) ? text.replace(PCT, pct) : `${text}, ${pct}`; };
// Keeps the written setting in step with the controls.
export function writeText(text, st) {
  const parts = text ? text.split(/,\s*/) : [], first = parts[0] || '';
  const tone = st.mode === 'white' ? `${Math.round(st.temp)}K` : `RGB ${fromHex(st.color).join('/')}`;
  const named = first && first.toLowerCase().replace(/\b(or|and|soft|pale|deep|warm|cool|light|dark)\b/g, ' ').replace(/red-orange/g, ' ').split(/\s+/).filter(Boolean).every(w => WORDS.some(([n]) => n === w));
  if (K.test(first) || RGB.test(first) || named) parts[0] = tone; else parts.unshift(tone);
  const i = parts.findIndex(p => PCT.test(p)), pct = `${Math.round(st.power)}%`;
  if (i >= 0) parts[i] = parts[i].replace(PCT, pct); else parts.splice(1, 0, pct);
  return parts.join(', ');
}

const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
const enc = v => 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);
export const lum = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
function warm(k) { // Approximate color of a glowing body at this temperature, in linear RGB.
  const t = k / 100, clamp = v => Math.max(1, Math.min(255, v));
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 1 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return [r, g, b].map(v => lin(clamp(v)));
}
export function whiteTint(temp, balance) {
  const a = warm(temp), b = warm(balance), c = a.map((v, i) => v / b[i]), y = lum(c);
  return c.map(v => v / y);
}
const power = beam => Math.log(.5) / Math.log(Math.cos(Math.min(170, Math.max(10, beam)) / 2 * Math.PI / 180));

function scene(shot) {
  const lib = library(), rm = room(), u = rm.width * FT / 100, W = 100 * u, D = 98 * u, rho = WALLS[rm.walls] ?? .75;
  const mean = (rho + .5) / 2, area = 2 * W * D + 2 * (W + D) * CEILING, N = 12, tall = CEILING / 3, walls = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < 3; j++) {
    const f = (i + .5) / N, z = (j + .5) * tall;
    walls.push([f * W, 0, z, 0, 1, W / N * tall], [f * W, D, z, 0, -1, W / N * tall], [0, f * D, z, 1, 0, D / N * tall], [W, f * D, z, -1, 0, D / N * tall]);
  }
  return { u, walls, sources: shot.lights.filter(l => l.on).map(l => {
    const g = lib.gear.find(x => x.id === l.gear), spec = gearSpec(g), st = lightState(l, g), level = Math.max(0, st.power) / 100;
    const tint = st.mode === 'white' ? whiteTint(st.temp, rm.balance) : fromHex(st.color).map(v => lin(v) * spec.rgbOut / 100);
    let pos, axis, n, I, flux, gap;
    if (g?.type === 'room') {
      pos = [W / 2, D / 2, CEILING]; axis = [0, 0, -1]; n = 1; flux = spec.lumens * level; I = flux / Math.PI; gap = .1;
    } else {
      const z = st.height * FT;
      pos = [l.x * u, l.y * u, z]; axis = [(l.tx - l.x) * u, (l.ty - l.y) * u, atWall(l) ? 0 : SUBJECT - z];
      const len = Math.hypot(...axis) || 1; axis = axis.map(v => v / len);
      // Up close a panel fades more slowly than a point of light. Two readings show by how much.
      const q = spec.lux05 && g.lux ? spec.lux05 / spec.lux : 4, size = q > 1 ? Math.max(0, Math.min(.5, (1 - q / 4) / (q - 1))) : .5;
      n = power(spec.beam); I = spec.lux * (1 + size) * level; flux = 2 * Math.PI * I / (n + 1); gap = size + .01;
      if (st.soft) { n = power(SOFT_BEAM); flux *= SHEET; I = flux * (n + 1) / (2 * Math.PI); gap = Math.max(gap, .09); }
    }
    const shine = (x, y, z) => { // Light arriving at a point that faces the lamp.
      const dx = x - pos[0], dy = y - pos[1], dz = z - pos[2], d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1e-6, c = (dx * axis[0] + dy * axis[1] + dz * axis[2]) / d;
      return c <= 0 ? [0, 0, 0, d] : [I * c ** n / Math.max(d2 + gap - .01, .03), dx / d, dy / d, d];
    };
    const glow = walls.map(([x, y, z, nx, ny, a]) => { const [e, dx, dy] = shine(x, y, z); return e * Math.max(0, -(dx * nx + dy * ny)) * rho * a / Math.PI; });
    return { gear: l.gear, tint, shine, glow, ambient: flux * mean / (1 - mean) * .5 / area };
  }) };
}
function bounce(walls, glow, x, y) {
  let e = 0;
  for (let i = 0; i < walls.length; i++) {
    if (!glow[i]) continue;
    const w = walls[i], dx = x - w[0], dy = y - w[1], dz = SUBJECT - w[2], d2 = dx * dx + dy * dy + dz * dz, c = (dx * w[3] + dy * w[4]) / Math.sqrt(d2 || 1);
    if (c > 0) e += glow[i] * c / (d2 + .15);
  }
  return e;
}
const reach = (sc, src, x, y) => src.shine(x * sc.u, y * sc.u, SUBJECT)[0] + bounce(sc.walls, src.glow, x * sc.u, y * sc.u) + src.ambient;

// Brightness and color where a camera is focused, light by light.
export function estimate(shot, spot = shot.phone) {
  const sc = scene(shot), total = [0, 0, 0];
  const each = sc.sources.map(src => {
    const e = reach(sc, src, spot.tx, spot.ty), c = src.tint.map(v => v * e);
    c.forEach((v, i) => { total[i] += v; });
    return { gear: src.gear, lux: lum(c) };
  });
  const top = Math.max(...total);
  return { lux: lum(total), each: each.sort((a, b) => b.lux - a.lux), color: top > 0 ? toHex(total.map(v => enc(v / top))) : '#000000' };
}

let canvas;
export function lightMap(shot) {
  const sc = scene(shot), ctx = (canvas ||= Object.assign(document.createElement('canvas'), { width: GRID, height: ROWS })).getContext('2d');
  const img = ctx.createImageData(GRID, ROWS), f = estimate(shot), px = new Float32Array(GRID * ROWS * 3);
  // Wall bounce and room fill change slowly, so they are merged into one colored glow per wall patch.
  const glow = [0, 1, 2].map(i => sc.walls.map((_, w) => sc.sources.reduce((a, src) => a + src.glow[w] * src.tint[i], 0)));
  const fill = [0, 1, 2].map(i => sc.sources.reduce((a, src) => a + src.ambient * src.tint[i], 0));
  for (let j = 0, o = 0; j < ROWS; j++) for (let i = 0; i < GRID; i++, o += 3) {
    const x = (i + .5) * 100 / GRID * sc.u, y = (j + .5) * 98 / ROWS * sc.u, c = [...fill];
    for (const src of sc.sources) { const e = src.shine(x, y, SUBJECT)[0]; for (let k = 0; k < 3; k++) c[k] += e * src.tint[k]; }
    for (let w = 0; w < sc.walls.length; w++) {
      const q = sc.walls[w], dx = x - q[0], dy = y - q[1], dz = SUBJECT - q[2], d2 = dx * dx + dy * dy + dz * dz, a = (dx * q[3] + dy * q[4]) / Math.sqrt(d2);
      if (a > 0) { const m = a / (d2 + .15); c[0] += glow[0][w] * m; c[1] += glow[1][w] * m; c[2] += glow[2][w] * m; }
    }
    px.set(c, o);
  }
  // The camera adapts most of the way to the light, so dim setups still look dimmer.
  const k = .5 / 500 * (Math.max(f.lux, 1) / 500) ** -.6;
  for (let i = 0, o = 0; i < px.length; i += 3, o += 4) {
    for (let c = 0; c < 3; c++) img.data[o + c] = enc(.012 + .988 * (1 - Math.exp(-k * px[i + c])));
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}
export const spots = shot => cameras(shot).map(([id, c]) => ({ id, ...estimate(shot, c) }));
