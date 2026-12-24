// Cameras, lenses and lights: what each one can do, and what a shot uses.
import { listText } from './ui.js';
import { library } from './model.js';

export const TYPES = { phone: 'Phone', camera: 'Camera', lens: 'Lens', stand: 'Light on a stand', room: 'Room light', other: 'Other gear' };
export const isLight = g => g.type === 'stand' || g.type === 'room';
export const SENSORS = [['Full frame', 36], ['Super 35', 24.9], ['APS-C', 23.5], ['Micro Four Thirds', 17.3], ['1 inch', 13.2]];
export const LENSES = '0.5x, 1x, 2x, 4x, 8x';
// Every number a piece of gear can carry, with the range it may take. Imported files are checked against these too.
export const NUMBERS = { lux: [1, 200000], lux05: [1, 800000], tempMin: [1000, 20000], tempMax: [1000, 20000], beam: [10, 170], lumens: [1, 200000], rgbOut: [1, 100], watts: [.1, 20000], powMin: [0, 100], cri: [1, 100], sensorW: [2, 100], fps: [1, 2000], isoMax: [50, 1e7], base: [5, 200], focMin: [1, 2000], focMax: [1, 2000], stop: [.5, 64], filter: [10, 200], close: [.01, 100] };
export const WORDS = ['res', 'mount', 'steps'];
export const TONES = { rgb: 'White and RGB', white: 'White range', one: 'One white' };

const find = id => id ? library().gear.find(g => g.id === id) : null;
export const cameraOf = x => { const g = find(x.cam); return g && (g.type === 'camera' || g.type === 'phone') ? g : null; };
export const lensOf = x => { const g = find(x.glass); return g?.type === 'lens' ? g : null; };
export const usesPhone = x => !x.cam || cameraOf(x)?.type === 'phone';
export const zoomRange = l => { const a = l.focMin || l.focMax || 50, b = l.focMax || a; return [Math.min(a, b), Math.max(a, b)]; };
export const focal = x => { const l = lensOf(x); if (!l) return null; const [a, b] = zoomRange(l); return Math.min(b, Math.max(a, x.focal ?? a)); };
// The lens as a full-frame length, which sets how wide the camera sees on the diagram.
export const fullFrame = x => usesPhone(x) ? (cameraOf(x)?.base || 24) * (parseFloat(x.lens) || 1) : (focal(x) || 24) * 36 / (cameraOf(x)?.sensorW || 36);
export const lensSteps = g => (g?.steps || LENSES).split(/[,\s]+/).filter(Boolean).slice(0, 12).map(s => s.slice(0, 10));
export function lensText(x) {
  if (usesPhone(x)) return x.lens && `${x.lens} lens`;
  const l = lensOf(x);
  if (!l) return '';
  const [a, b] = zoomRange(l);
  return a === b ? l.name || `${a} mm` : `${l.name || 'Zoom'} at ${focal(x)} mm`;
}
export const fits = (cam, lens) => !cam?.mount || !lens.mount || cam.mount.trim().toLowerCase() === lens.mount.trim().toLowerCase();

// The ISO that gives a normal exposure at the lens's widest setting and 1/50 of a second.
export function isoFor(x, lux) {
  const cam = cameraOf(x), l = lensOf(x);
  if (cam?.type !== 'camera' || !l?.stop || !(lux > 0)) return null;
  const v = 250 * l.stop ** 2 * 50 / lux;
  return { iso: v < 100 ? Math.max(1, Math.round(v)) : Math.round(v / 50) * 50, stop: l.stop, over: cam.isoMax ? v > cam.isoMax : false, max: cam.isoMax };
}

const n = v => v.toLocaleString('en-US');
export function specText(g) {
  const sensor = SENSORS.find(s => s[1] === g.sensorW)?.[0] || (g.sensorW && `${g.sensorW} mm sensor`), range = g.type === 'lens' && (g.focMin || g.focMax) && zoomRange(g);
  const white = g.tempMin && g.tempMax ? (g.tempMin === g.tempMax ? `${g.tempMin}K` : `${g.tempMin}K to ${g.tempMax}K`) : '';
  return ({
    phone: () => [lensSteps(g).length && `${listText(lensSteps(g))} lenses`, g.res && `${g.res} video`, g.fps && `up to ${g.fps} fps`],
    camera: () => [sensor, g.mount && `${g.mount} mount`, g.res && `${g.res} video`, g.fps && `up to ${g.fps} fps`],
    lens: () => [range && (range[0] === range[1] ? `${range[0]} mm` : `${range[0]} to ${range[1]} mm`), g.stop && `f/${g.stop}`, g.mount && `${g.mount} mount`],
    stand: () => [g.watts && `${n(g.watts)} W`, white, g.tone !== 'white' && g.tone !== 'one' && 'RGB'],
    room: () => ['Room light', g.lumens && `${n(g.lumens)} lumens`, white, g.tone !== 'white' && g.tone !== 'one' && 'RGB'],
  }[g.type]?.() || []).filter(Boolean).join(', ');
}
