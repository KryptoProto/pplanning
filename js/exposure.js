// Works out how bright the lights should be for a shutter speed, aperture and ISO.
import { library } from './model.js';
import { cameraOf, lensOf, usesPhone } from './gear.js';
import { estimate, gearSpec, lightState } from './light.js';

const C = 250; // The usual constant for a light meter that reads the light falling on the subject.
const STOPS = [1, 1.2, 1.4, 1.8, 2, 2.5, 2.8, 3.5, 4, 5, 5.6, 6.3, 8, 10, 11, 13, 16, 22], SPEEDS = [25, 30, 40, 50, 60, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 2000, 4000, 8000];
const ISOS = [25, 50, 64, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800, 25600, 51200];
export const widest = x => (usesPhone(x) ? cameraOf(x)?.stop : lensOf(x)?.stop) ?? null;
export const settings = x => ({ shutter: x.expo?.shutter ?? 50, stop: x.expo?.stop ?? widest(x) ?? (usesPhone(x) ? 1.8 : 2.8), iso: x.expo?.iso ?? 400 });
export const luxFor = s => C * s.stop ** 2 * s.shutter / s.iso;
export const expoText = x => { const s = settings(x); return `1/${s.shutter}, f/${s.stop}, ISO ${s.iso}`; };

// Every light is scaled by the same amount, so their balance stays. A light at its limit stops them all.
export function match(x) {
  const s = settings(x), need = luxFor(s), lit = x.lights.filter(l => l.on).map(l => { const g = library().gear.find(q => q.id === l.gear); return { l, g, power: lightState(l, g).power, low: Math.max(1, Math.ceil(gearSpec(g).powMin)) }; }).filter(q => q.power > 0);
  const now = estimate(x).lux;
  if (!lit.length || !(now > 0)) return null;
  const most = Math.min(...lit.map(q => 100 / q.power)), least = Math.min(most, Math.max(...lit.map(q => q.low / q.power))), k = need / now, use = Math.min(most, Math.max(least, k));
  const powers = lit.map(q => ({ ...q, to: Math.min(100, Math.max(q.low, Math.round(q.power * use))) }));
  const after = estimate({ ...x, lights: x.lights.map(l => { const q = powers.find(p => p.l === l); return q ? { ...l, power: q.to } : l; }) }).lux;
  // Off by this many stops: above zero is too bright, below is too dark.
  return { need, now, off: Math.log2(now / need), after, left: Math.log2(after / need), limit: k > most * 1.05 ? 'high' : k < least * .95 ? 'low' : null, powers };
}
// Single camera changes that would close the gap when the lights can't.
export function fixes(x, m) {
  const s = settings(x), cam = cameraOf(x), out = [], r = m.after / m.need, wide = widest(x), more = r < 1;
  const iso = s.iso / r, stop = s.stop * Math.sqrt(r), speed = s.shutter * r, up = (list, v) => list.find(n => n >= v * .98), down = (list, v) => list.findLast(n => n <= v * 1.02);
  const i = more ? up(ISOS, iso) : down(ISOS, iso), f = more ? down(STOPS, stop) : up(STOPS, stop), t = more ? down(SPEEDS, speed) : up(SPEEDS, speed);
  if (i && !(cam?.isoMax < i)) out.push({ iso: i });
  if (f && !usesPhone(x) && !(more && wide && f < wide)) out.push({ stop: f });
  if (t) out.push({ shutter: t });
  return out;
}
