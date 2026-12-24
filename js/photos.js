// Reference photos on this device. Every photo is redrawn as a fresh JPEG first, which leaves its location and camera data behind.
import { h, uid, safeUrl } from './ui.js';

const LONG = 2048, urls = new Map(), have = new Set();
let db;
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const box = mode => db.transaction('photos', mode).objectStore('photos');
export const isPhoto = id => /^[0-9a-f]{32}$/.test(id || '');
export const held = id => have.has(id);
const pick = k => docs => new Set(docs.flatMap(d => (d.refs || []).map(r => r[k]).filter(isPhoto)));
export const usedIn = pick('photo'), clipsIn = pick('clip');

export async function open(docs) {
  try {
    const o = indexedDB.open('planner-photos', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('photos', { keyPath: 'id' });
    db = await req(o);
    for (const id of await req(box('readonly').getAllKeys())) have.add(id);
    // Photos no plan has used for a day are cleared away.
    const used = new Set([...usedIn(docs), ...clipsIn(docs)]), old = Date.now() - 864e5;
    for (const id of [...have]) if (!used.has(id)) { const p = await req(box('readonly').get(id)); if (p && p.at < old) { await req(box('readwrite').delete(id)); have.delete(id); } }
  } catch { db = null; }
}

// Keeps only what draws the picture and its color profile. Everything else, such as Exif and comments, goes.
export function bare(buf) {
  const b = new Uint8Array(buf), out = [];
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('That is not a photo.');
  out.push(b.subarray(0, 2));
  for (let i = 2; i < b.length;) {
    if (b[i] !== 0xff) throw new Error('That photo is damaged.');
    const m = b[i + 1], n = 2 + (b[i + 2] << 8 | b[i + 3]);
    if (m === 0xda) { out.push(b.subarray(i)); break; }
    if (n < 4 || i + n > b.length) throw new Error('That photo is damaged.');
    if (!((m >= 0xe1 && m <= 0xef && m !== 0xe2 && m !== 0xee) || m === 0xfe)) out.push(b.subarray(i, i + n));
    i += n;
  }
  const all = new Uint8Array(out.reduce((a, x) => a + x.length, 0));
  let at = 0;
  for (const x of out) { all.set(x, at); at += x.length; }
  return all.buffer;
}
export async function put(id, buf) {
  if (!db) throw new Error('This browser is not letting the planner save photos.');
  if (!isPhoto(id)) throw new Error('That is not a photo.');
  try { await req(box('readwrite').put({ id, at: Date.now(), data: bare(buf) })); } catch (e) { throw e.name === 'QuotaExceededError' ? new Error('This device is out of space for photos.') : e; }
  have.add(id);
}
export async function putClip(id, blob) {
  if (!db) throw new Error('This browser is not letting the planner save recordings.');
  try { await req(box('readwrite').put({ id, at: Date.now(), clip: blob })); } catch { throw new Error('This device is out of space for that recording.'); }
  have.add(id);
}
export const clip = async id => db && have.has(id) ? (await req(box('readonly').get(id)))?.clip : null;
export const read = async id => db && have.has(id) ? (await req(box('readonly').get(id)))?.data : null;

let url;
function heic(buf) {
  const policy = !url && globalThis.trustedTypes?.createPolicy('planner-heic', { createScriptURL: u => { if (u !== 'js/heic.js') throw new TypeError(u); return u; } });
  return new Promise((ok, no) => {
    let w; const end = f => { clearTimeout(t); w?.terminate(); f(); }, fail = () => end(() => no(new Error('This browser can’t open that photo. Save it as a JPEG, then add it again.')));
    const t = setTimeout(fail, 60000);
    try {
      w = new Worker(url ||= (policy ? policy.createScriptURL('js/heic.js') : 'js/heic.js'));
      w.onerror = fail;
      w.onmessage = ({ data: d }) => d ? end(() => ok(new ImageData(new Uint8ClampedArray(d.pixels), d.width, d.height))) : fail();
      w.postMessage(buf);
    } catch { fail(); }
  });
}
export async function draw(file) {
  try { return await createImageBitmap(file); } catch { /* Some browsers open a type only as an image element. */ }
  const src = URL.createObjectURL(file), i = new Image();
  try { i.src = src; await i.decode(); return i; } catch { /* Try the bundled reader. */ } finally { setTimeout(() => URL.revokeObjectURL(src), 1000); }
  const buf = await file.arrayBuffer(), kind = String.fromCharCode(...new Uint8Array(buf.slice(4, 12)));
  if (/^ftyp(hei|hev|mif|msf)/.test(kind)) return createImageBitmap(await heic(buf));
  throw new Error('That file is not a photo this browser can open.');
}
export async function add(file) {
  if (/^video\//.test(file.type) || /\.(mov|mp4|m4v|webm)$/i.test(file.name)) return addClip(file);
  return keep(await draw(file));
}
// Redraws a photo, which leaves its location and camera data behind.
export async function redraw(pic, long = LONG, quality = .85) {
  const w = pic.videoWidth || pic.naturalWidth || pic.width, t = pic.videoHeight || pic.naturalHeight || pic.height, k = Math.min(1, long / Math.max(w, t));
  const c = h('canvas', { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(t * k)) }), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic, 0, 0, c.width, c.height);
  pic.close?.();
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', quality));
  if (!blob || blob.type !== 'image/jpeg') throw new Error('That photo is too large for this device.');
  return { data: bare(await blob.arrayBuffer()), w: c.width, h: c.height, canvas: c };
}
async function keep(pic) {
  const { data, w, h } = await redraw(pic), id = uid();
  await put(id, data);
  return { photo: id, w, h };
}

// Screen recordings keep their picture as it is. The parts of the file that can hold a location or device details are blanked.
const BIGGEST = 300 * 2 ** 20, HIDE = new Set(['udta', 'meta', 'uuid']);
const word = (v, i) => String.fromCharCode(v.getUint8(i), v.getUint8(i + 1), v.getUint8(i + 2), v.getUint8(i + 3));
const broken = () => new Error('That recording is damaged or in a format the planner can’t check.');
function blank(b, v, at, end, head) { for (const [i, c] of [...'free'].entries()) v.setUint8(at + 4 + i, c.charCodeAt()); b.fill(0, at + head, end); }
function clean(b, v, from, to) {
  for (let at = from; at + 8 <= to;) {
    const size = v.getUint32(at), type = word(v, at + 4), end = at + size;
    if (size < 8 || end > to) throw broken();
    if (HIDE.has(type)) blank(b, v, at, end, 8);
    else if (type === 'trak' || type === 'moof' || type === 'traf') { clean(b, v, at + 8, end); if (type === 'trak' && about(v, at + 8, end)) blank(b, v, at, end, 8); }
    at = end;
  }
}
// True for a track that holds data about the video instead of picture or sound.
function about(v, from, to) {
  for (let at = from; at + 8 <= to;) {
    const size = v.getUint32(at), type = word(v, at + 4);
    if (size < 8) return false;
    if (type === 'mdia') return about(v, at + 8, at + size);
    if (type === 'hdlr') return word(v, at + 16) === 'meta';
    at += size;
  }
  return false;
}
export async function scrub(file) {
  const first = new DataView(await file.slice(0, 16).arrayBuffer());
  if (first.byteLength >= 4 && first.getUint32(0) === 0x1a45dfa3) return new Blob([file], { type: 'video/webm' });
  if (first.byteLength < 16 || !['ftyp', 'moov', 'wide', 'mdat', 'free'].includes(word(first, 4))) throw broken();
  const out = [];
  let moov = false;
  for (let at = 0; at < file.size;) {
    const v = new DataView(await file.slice(at, at + 16).arrayBuffer());
    if (v.byteLength < 8) throw broken();
    let size = v.getUint32(0), head = 8;
    const type = word(v, 4);
    if (size === 1) { if (v.byteLength < 16) throw broken(); size = Number(v.getBigUint64(8)); head = 16; } else if (size === 0) size = file.size - at;
    if (size < head || at + size > file.size) throw broken();
    const part = file.slice(at, at + size);
    if (type === 'moov' || type === 'moof' || HIDE.has(type)) {
      if (size > 64 * 2 ** 20 || head !== 8) throw broken();
      const b = new Uint8Array(await part.arrayBuffer()), w = new DataView(b.buffer);
      if (HIDE.has(type)) blank(b, w, 0, b.length, 8); else clean(b, w, 8, b.length);
      if (type === 'moov') moov = true;
      out.push(b);
    } else out.push(part);
    at += size;
  }
  if (!moov) throw broken();
  return new Blob(out, { type: 'video/mp4' });
}
async function addClip(file) {
  if (file.size > BIGGEST) throw new Error('That recording is over 300 MB. Trim it in Photos, then add it again.');
  const blob = await scrub(file), id = uid(), src = URL.createObjectURL(blob);
  const v = h('video', { preload: 'auto', playsinline: true }), wait = (e, ms) => new Promise((ok, no) => { v.addEventListener(e, ok, { once: true }); v.addEventListener('error', no, { once: true }); setTimeout(no, ms); });
  v.muted = true;
  let still = {};
  try {
    const ready = wait('loadeddata', 15000); v.src = src; v.load(); await ready;
    const at = wait('seeked', 8000); v.currentTime = Math.min(1, (Number.isFinite(v.duration) ? v.duration : 0) / 2); await at;
    still = await keep(v);
  } catch { /* It still plays on a device that knows the format. The list shows a plain tile. */ }
  const secs = Number.isFinite(v.duration) ? Math.round(v.duration) : 0;
  v.removeAttribute('src'); v.load(); URL.revokeObjectURL(src);
  await putClip(id, blob);
  return { ...still, clip: id, secs, size: blob.size };
}
let fetcher = null;
export const clipSource = f => { fetcher = f; };
export const length = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
// A recording plays here once it's on this device. Large ones are only fetched when asked for.
export function player(r) {
  const spot = h('div', { class: 'player' });
  const show = async () => {
    const b = await clip(r.clip);
    if (b) { if (!urls.has(r.clip)) urls.set(r.clip, URL.createObjectURL(b)); const still = r.photo && await read(r.photo); if (still && !urls.has(r.photo)) urls.set(r.photo, URL.createObjectURL(new Blob([still], { type: 'image/jpeg' }))); return spot.replaceChildren(h('video', { poster: still ? urls.get(r.photo) : null, controls: true, playsinline: true, preload: 'metadata', src: urls.get(r.clip), 'aria-label': r.title || 'Screen recording' })); }
    const said = h('p', { class: 'sub', role: 'status' }), get = h('button', { type: 'button', class: 'main', onclick: async () => {
      get.disabled = true; said.textContent = 'Getting it from your Drive.';
      try { await fetcher(r.clip); await show(); } catch (e) { get.disabled = false; said.textContent = e.message; }
    } }, `Get recording, ${Math.max(1, Math.round((r.size || 0) / 2 ** 20))} MB`);
    spot.replaceChildren(...(r.photo ? [picture(r)] : []), fetcher ? get : h('p', { class: 'sub' }, 'This recording isn’t on this device.'), said);
  };
  show();
  return spot;
}
export function picture(r, cls) {
  if (!r.photo) return h('span', { class: 'nophoto ' + (cls || '') }, cls ? '' : 'Screen recording');
  const img = h('img', { class: cls, alt: r.title || 'Reference photo', width: r.w, height: r.h, loading: 'lazy' });
  if (urls.has(r.photo)) { img.src = urls.get(r.photo); return img; }
  if (!have.has(r.photo)) return h('span', { class: 'nophoto' }, 'Photo not on this device yet');
  read(r.photo).then(d => { if (d) { if (!urls.has(r.photo)) urls.set(r.photo, URL.createObjectURL(new Blob([d], { type: 'image/jpeg' }))); img.src = urls.get(r.photo); } });
  return img;
}
export function look(r) {
  const box = h('dialog', { class: 'viewer', 'aria-label': r.title || 'Reference photo' }, r.clip ? player(r) : picture(r), (r.title || r.note) && h('p', null, [r.title, r.note].filter(Boolean).join('. ')), r.from && h('p', null, h('a', { href: safeUrl(r.from), target: '_blank', rel: 'noopener noreferrer' }, 'Open post')), h('button', { type: 'button', class: 'main', onclick: () => box.close() }, 'Close'));
  box.addEventListener('close', () => box.remove());
  document.body.append(box); box.showModal();
}

// Photos travel inside backup files as text.
export async function pack(ids) {
  const out = {};
  for (const id of ids) { const d = await read(id); if (d) { const b = new Uint8Array(d); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); out[id] = btoa(s); } }
  return out;
}
export async function unpack(map, wanted) {
  let bad = 0;
  for (const [id, text] of Object.entries(map && typeof map === 'object' ? map : {})) {
    if (!isPhoto(id) || !wanted.has(id) || have.has(id)) continue;
    try { const s = atob(text); await put(id, Uint8Array.from(s, c => c.charCodeAt(0)).buffer); } catch { bad++; }
  }
  return bad;
}
