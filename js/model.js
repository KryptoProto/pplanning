import { mentions, order } from './formparts.js';
import { uid, safeUrl, listText, plural } from './ui.js';
import * as store from './store.js';
import { TYPES, NUMBERS, WORDS, TONES, usesPhone, lensOf, cameraOf } from './gear.js';
import { isPhoto, pack, unpack, usedIn } from './photos.js';
export const FORMAT = 'shoot-planner', FORMAT_VERSION = 8; // 8 added a site's own form for co-stars. 7 added what happens in each shot. 6 added point numbers that fill in by themselves. 5 added answers a choice depends on. 4 added switches and sections to the release form, and a plan's own form. 2 added cameras, lenses and light limits. 3 added the release form.

export const library = () => store.get('library') || { id: 'library', kind: 'library', gear: [], looks: [] };
// Furniture for the room diagram. `turn` counts quarter turns; at 0 the back is toward the top wall.
export const FURNITURE = {
  bed: { type: 'bed', label: 'Bed', x: 33, y: 3, w: 34, h: 49 },
  chair: { type: 'chair', label: 'Chair', x: 41, y: 27, w: 18, h: 18 },
  sofa: { type: 'sofa', label: 'Sofa', x: 29, y: 26, w: 42, h: 20 },
  stool: { type: 'stool', label: 'Stool', x: 44, y: 60, w: 11, h: 11 },
  box: { type: 'box', label: 'Furniture', x: 60, y: 70, w: 12, h: 12 },
  line: { type: 'line', label: 'Backdrop', color: '#ffffff', x: 28, y: 2, w: 44, h: 0 },
};
export const furnish = type => ({ id: uid(), color: null, turn: 0, ...FURNITURE[type] });
export const canTurn = p => p.type === 'chair' || p.type === 'sofa';
export const START = { x: 50, y: 36 }; // Every starting piece sits around this point.
// With a single camera saved, new shots use it.
const firstCamera = () => { const c = library().gear.filter(g => g.type === 'camera' || g.type === 'phone'), l = library().gear.filter(g => g.type === 'lens'); return { cam: c.length === 1 ? c[0].id : null, glass: c.length === 1 && c[0].type === 'camera' && l.length === 1 ? l[0].id : null }; };
export const newShot = (start = 'bed') => ({
  id: uid(), name: '', what: '', framing: 'Horizontal', lens: '1x', ...firstCamera(), minutes: 3, use: '', camera: '', match: '', care: '',
  look: null, refs: [], done: false, lights: [],
  phone: { x: 50, y: 80, tx: START.x, ty: START.y },
  cams: [], props: [furnish(start)],
});
export const newPlan = (kind, name) => ({
  id: uid(), kind, name, date: '', intro: '', outro: '', archived: false, created: new Date().toISOString(),
  schedule: [], sections: [], shots: [], refs: [],
});

export function copyPlan(src, kind, name) {
  const d = structuredClone(src);
  Object.assign(d, { id: uid(), kind, name, date: '', archived: false, rev: 0, created: new Date().toISOString() });
  for (const x of d.shots) { x.done = false; delete x.no; delete x.without; } // Answers belong to one shoot.
  for (const x of d.sections) for (const i of x.items) delete i.done;
  return d;
}

export const shotNo = (doc, id) => doc.shots.findIndex(x => x.id === id) + 1;
// A schedule row can point at a run of shots. Its label follows the current order.
export function shotRange(doc, row) {
  if (!row.shots) return null;
  const n = row.shots.map(id => shotNo(doc, id)).filter(Boolean).sort((a, b) => a - b);
  return n.length ? [n[0], n.at(-1)] : null;
}
export function rowText(doc, row) {
  const r = shotRange(doc, row);
  return [r && (r[0] === r[1] ? `Shot ${r[0]}` : `Shots ${r[0]}–${r[1]}`), row.text].filter(Boolean).join(': ') || (row.shots ? 'Shots removed' : 'Untitled');
}

// Every camera spot as [id, spot]. The first is the main one; the rest are extra.
export const cameras = x => [['phone', x.phone], ...(x.cams || []).map(c => [c.id, c])];
export const lightsOn = shot => shot.lights.filter(l => l.on);
export function shotMissing(x) {
  return [!x.name && 'a name', x.cam && !cameraOf(x) && 'a camera', (usesPhone(x) ? !x.lens : !lensOf(x)) && 'a lens', !(x.minutes > 0) && 'a record time', !x.camera && `a ${usesPhone(x) ? 'phone' : 'camera'} position`, !lightsOn(x).length && 'light settings'].filter(Boolean);
}
export function missing(doc) {
  const out = [];
  if (!doc.date) out.push({ text: 'No date set', to: 'details' });
  if (!doc.schedule.length) out.push({ text: 'No schedule', to: 'schedule' });
  if (!doc.shots.length) out.push({ text: 'No shots', to: 'shots' });
  doc.shots.forEach((x, i) => {
    const m = shotMissing(x);
    if (m.length) out.push({ text: `Shot ${i + 1} needs ${listText(m)}`, to: 'shot/' + x.id });
  });
  for (const sec of doc.sections) if (sec.type === 'check') {
    const n = sec.items.filter(i => !i.done).length;
    if (n) out.push({ text: `${sec.title}: ${plural(n, 'check')} left`, jump: sec.id });
  }
  return out;
}

// Checks an imported file and rebuilds it field by field, so nothing unexpected gets in.
const str = (v, n = 4000) => typeof v === 'string' ? v.slice(0, n) : '';
const num = (v, lo, hi, d) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const arr = v => Array.isArray(v) ? v.slice(0, 1000) : [];
const col = v => /^#[0-9a-f]{6}$/i.test(v) ? v : '#f4b400';
const key = v => str(v, 80) || uid();
const opt = (o, k, v) => { if (v !== undefined) o[k] = v; return o; };
const optNum = (o, src, k, lo, hi) => opt(o, k, Number.isFinite(src?.[k]) ? num(src[k], lo, hi) : undefined);
const extras = (o, l) => {
  if (l?.mode === 'white' || l?.mode === 'rgb') o.mode = l.mode;
  if (typeof l?.soft === 'boolean') o.soft = l.soft;
  optNum(o, l, 'temp', 1000, 20000); optNum(o, l, 'power', 0, 100); optNum(o, l, 'height', 0, 20);
  return o;
};
const light = l => extras({ gear: str(l?.gear, 80), on: !!l?.on, text: str(l?.text), color: col(l?.color), x: num(l?.x, 0, 100, 20), y: num(l?.y, 0, 98, 60), tx: num(l?.tx, 0, 100, 50), ty: num(l?.ty, 0, 98, 36) }, l);
export function cleanPlan(d) {
  return {
    id: uid(), kind: d.kind === 'shoot' ? 'shoot' : 'template', name: str(d.name, 200) || 'Untitled', date: /^\d{4}-\d\d-\d\d$/.test(d.date) ? d.date : '',
    intro: str(d.intro), outro: str(d.outro), archived: false, created: new Date().toISOString(), ...(d.form && { form: cleanForm(d.form) }),
    schedule: arr(d.schedule).map(r => ({ id: key(r?.id), time: str(r?.time, 5), text: str(r?.text), to: str(r?.to, 80) || null, shots: Array.isArray(r?.shots) ? r.shots.slice(0, 2).map(x => str(x, 80)) : null })),
    sections: arr(d.sections).map(x => ({
      id: key(x?.id), type: ['check', 'notes', 'steps'].includes(x?.type) ? x.type : 'notes', title: str(x?.title, 200), intro: str(x?.intro), outro: str(x?.outro), before: !!x?.before,
      items: arr(x?.items).map(i => ({ id: key(i?.id), text: str(i?.text), when: str(i?.when, 80), title: str(i?.title, 300), done: !!i?.done })),
    })),
    refs: arr(d.refs).filter(r => safeUrl(r?.url) || isPhoto(r?.photo) || isPhoto(r?.clip)).map(r => ({ id: key(r.id), title: str(r.title, 200), note: str(r.note), ...(isPhoto(r.clip) && { clip: r.clip, secs: Math.round(num(r.secs, 0, 1e5, 0)), size: Math.round(num(r.size, 0, 1e10, 0)) }), ...(isPhoto(r.photo) ? { photo: r.photo, w: Math.round(num(r.w, 1, 4096, 4)), h: Math.round(num(r.h, 1, 4096, 3)) } : {}), ...(safeUrl(r.url) && (isPhoto(r.clip) || !isPhoto(r.photo)) && { url: safeUrl(r.url) }) })),
    shots: arr(d.shots).map(x => ({
      id: key(x?.id), name: str(x?.name, 200), what: str(x?.what, 2000), framing: x?.framing === 'Vertical' ? 'Vertical' : 'Horizontal', lens: str(x?.lens, 10), cam: str(x?.cam, 80) || null, glass: str(x?.glass, 80) || null, ...(x?.expo && typeof x.expo === 'object' && { expo: optNum(optNum(optNum({}, x.expo, 'shutter', 1, 100000), x.expo, 'stop', .5, 64), x.expo, 'iso', 1, 1e7) }), ...(Number.isFinite(x?.focal) && { focal: num(x.focal, 1, 2000) }), minutes: num(x?.minutes, 0, 600, 3),
      use: str(x?.use, 200), camera: str(x?.camera), match: str(x?.match), care: str(x?.care), look: str(x?.look, 80) || null, refs: arr(x?.refs).map(r => str(r, 80)), done: !!x?.done, no: arr(x?.no).map(r => str(r, 80)), without: arr(x?.without).map(r => str(r, 80)),
      lights: arr(x?.lights).map(light),
      phone: { x: num(x?.phone?.x, 0, 100, 20), y: num(x?.phone?.y, 0, 98, 70), tx: num(x?.phone?.tx, 0, 100, 50), ty: num(x?.phone?.ty, 0, 98, 36) },
      cams: arr(x?.cams).slice(0, 8).map(c => ({ id: key(c?.id), note: str(c?.note, 500), x: num(c?.x, 0, 100, 20), y: num(c?.y, 0, 98, 70), tx: num(c?.tx, 0, 100, 50), ty: num(c?.ty, 0, 98, 36) })),
      props: arr(x?.props).map(p => ({ id: key(p?.id), type: Object.hasOwn(FURNITURE, p?.type) ? p.type : 'box', label: str(p?.label, 60), color: p?.color ? col(p.color) : null, turn: Math.round(num(p?.turn, 0, 3, 0)), x: num(p?.x, 0, 100, 40), y: num(p?.y, 0, 98, 60), w: num(p?.w, 0, 100, 12), h: num(p?.h, 0, 98, 12) })),
    })),
  };
}
// The release form's wording lives in the library, never in this site's code. A form with a missing part is refused.
const NEEDED = ['performer', 'stage', 'producer', 'date', 'place', 'limits', 'pay', 'takedown'];
const EXTRA_ROWS = ['idType', 'legal', 'dob', 'idNumber', 'idIssuer'];
export function cleanExtra(x) {
  const words = v => arr(v).map(t => str(t, 3000)).filter(Boolean), rows = arr(x?.rows).map(r => [str(r?.[0], 20), str(r?.[1], 200)]).filter(r => EXTRA_ROWS.includes(r[0]) && r[1]);
  const o = { name: str(x?.name, 60), title: str(x?.title, 200), site: str(x?.site, 40), creator: str(x?.creator, 200), intro: str(x?.intro, 3000), points: words(x?.points), idTitle: str(x?.idTitle, 300), rows, end: str(x?.end, 3000), sign: str(x?.sign, 100), covers: words(x?.covers), ...(x?.off === true && { off: true }) };
  if (!o.name || !o.title || !/^[a-z]\w{0,39}$/i.test(o.site) || !o.creator || !o.intro.includes('{creator}') || !o.end || !o.sign || rows.length !== EXTRA_ROWS.length) throw new Error('That form for co-stars can’t be used, because part of it is missing.');
  return o;
}
export function cleanForm(f) {
  const bad = why => new Error(`That release form can’t be used: ${why}.`), ids = [];
  const id = v => { if (typeof v !== 'string' || !/^[a-z]\w{0,39}$/i.test(v) || v in {}) throw bad('one of its fields has no proper name'); ids.push(v); return v; };
  const field = (x, deep) => {
    const type = ['text', 'date', 'area', 'yesno', 'tick', 'either'].includes(x?.type) ? x.type : 'text', o = { type, id: id(x?.id), label: str(x?.label, 500) };
    for (const k of ['bare', 'required', 'short']) if (x[k] === true) o[k] = true;
    if (['producer', 'details', 'draft'].includes(x.by)) o.by = x.by;
    if (type === 'tick') o.more = str(x.more, 100);
    if (type === 'either') { if (deep) throw bad('its choices are nested too deeply'); o.options = arr(x.options).map(q => ({ value: str(q?.value, 80), label: str(q?.label, 500), ...(q?.text && { text: str(q.text) }), ...(q?.needs && typeof q.needs === 'object' && { needs: Object.fromEntries(Object.entries(q.needs).slice(0, 5).filter(([k, v]) => /^[a-z]\w{0,39}$/i.test(k) && !(k in {}) && ['Yes', 'No'].includes(v))) }), fields: arr(q?.fields).map(z => field(z, true)) })); }
    return o;
  };
  const words = v => arr(v).map(x => str(x, 500)), name = (v, d) => /^[\w-]{1,40}$/.test(v || '') ? v : d;
  const out = { title: str(f?.title, 200), notes: words(f?.notes), parts: arr(f?.parts).map((p, a) => ({ id: name(p?.id, `p${a}`), title: str(p?.title, 300), ...(p?.off === true && { off: true }), ...(p?.own === true && { own: true }), items: arr(p?.items).map((i, b) => ({ id: name(i?.id, `p${a}i${b}`), ...(i?.off === true && { off: true }), ...(i?.own === true && { own: true }), ...(typeof i?.seen === 'string' && { seen: str(i.seen, 9000) }), ...(Number.isFinite(i?.n) && { n: i.n }), ...(i?.text && { text: str(i.text, 20000) }), ...(Array.isArray(i?.fields) && { fields: i.fields.slice(0, 100).map(x => field(x)) }) })) })),
    sign: { title: str(f?.sign?.title, 200), text: str(f?.sign?.text), performer: str(f?.sign?.performer, 200), producer: str(f?.sign?.producer, 200), initials: words(f?.sign?.initials).slice(0, 2) },
    ...(f?.extra && { extra: cleanExtra(f.extra) }),
    age: { title: str(f?.age?.title, 200), notes: words(f?.age?.notes), text: str(f?.age?.text), rows: arr(f?.age?.rows).map(r => words(r).slice(0, 3)), attached: words(f?.age?.attached).slice(0, 2), signed: str(f?.age?.signed, 200) } };
  const lost = NEEDED.filter(k => !ids.includes(k));
  if (lost.length) throw bad(`it has no ${listText(lost)} field`);
  if (new Set(ids).size !== ids.length) throw bad('two of its fields share a name');
  if (!out.title || !out.sign.performer || !out.sign.producer || out.sign.initials.length < 2 || !out.age.rows.length || out.age.attached.length < 2) throw bad('its signature or age record part is missing');
  if (!f.parts.some(p => p.id)) for (const p of out.parts) for (const i of p.items) if (mentions(out, i)) i.seen = order(out); // Fresh from a file, its numbers are right.
  if (Number.isFinite(Date.parse(f.at))) out.at = new Date(f.at).toISOString();
  return out;
}
const cleanLibrary = l => ({
  ...(l?.form && { form: cleanForm(l.form) }), ...(l?.formBefore && { formBefore: cleanForm(l.formBefore) }),
  ...(l?.room && { room: { ...(typeof l.room.show === 'boolean' && { show: l.room.show }), ...(typeof l.room.walls === 'string' && { walls: str(l.room.walls, 20) }), ...['width', 'balance'].reduce((o, k) => optNum(o, l.room, k, k === 'width' ? 5 : 1000, k === 'width' ? 100 : 20000), {}) } }),
  gear: arr(l?.gear).map(g => {
    const o = { id: key(g?.id), type: Object.hasOwn(TYPES, g?.type) ? g.type : 'other', mark: str(g?.mark, 2), name: str(g?.name, 100), note: str(g?.note) };
    for (const [k, [lo, hi]] of Object.entries(NUMBERS)) optNum(o, g, k, lo, hi);
    for (const k of WORDS) if (str(g?.[k])) o[k] = str(g[k], 100);
    if (Object.hasOwn(TONES, g?.tone)) o.tone = g.tone;
    return o;
  }),
  looks: arr(l?.looks).map(k => ({ id: key(k?.id), name: str(k?.name, 100), color: col(k?.color), note: str(k?.note), lights: arr(k?.lights).map(light) })),
});

// From a backup: a plan you still have is skipped if unchanged, and otherwise comes back beside yours as a copy.
function restored(d) {
  const p = cleanPlan(d), id = str(d?.id, 80), mine = store.get(id);
  p.archived = !!d?.archived;
  if (Number.isFinite(Date.parse(d?.created))) p.created = new Date(d.created).toISOString();
  if (!mine) { if (/^[\w-]{8,80}$/.test(id) && id !== 'last-backup') p.id = id; return p; }
  if (mine.updated === d.updated && mine.rev === d.rev) return null;
  p.name += ' (from backup)';
  return p;
}
export const backupFile = async () => ({ format: FORMAT, formatVersion: FORMAT_VERSION, backup: true, made: new Date().toISOString(), plans: [...store.all('shoot'), ...store.all('template')], library: { gear: library().gear, looks: library().looks, room: library().room, ...(library().form && { form: library().form }) }, photos: await pack(usedIn([...store.all('shoot'), ...store.all('template')])) });
// Photos come in after the plans that use them.
export const importPhotos = text => unpack(JSON.parse(text).photos, usedIn([...store.all('shoot'), ...store.all('template')]));

export function importFile(text) {
  let f;
  try { f = JSON.parse(text); } catch { throw new Error('That file is not a planner file. Choose one that ends in .json.'); }
  if (f?.format === 'shoot-form') {
    if (f.formatVersion > 2) throw new Error('That form was made for a newer version of the planner. Update this site, then import it again.');
    const lib = structuredClone(library()), form = { ...cleanForm(f), at: new Date().toISOString() };
    if (!form.extra && lib.form?.extra) form.extra = lib.form.extra;
    if (lib.form && JSON.stringify({ ...lib.form, at: 0 }) !== JSON.stringify({ ...form, at: 0 })) lib.formBefore = lib.form;
    store.save({ ...lib, form });
    return 'form';
  }
  // Adds a site's own form for co-stars beside the release, in the main form and in any shoot that has its own.
  if (f?.format === 'shoot-form-extra') {
    if (f.formatVersion > 1) throw new Error('That form was made for a newer version of the planner. Update this site, then import it again.');
    const lib = structuredClone(library()), at = new Date().toISOString(), extra = cleanExtra(f.extra), put = form => ({ ...form, at, extra: structuredClone(extra) });
    if (!lib.form) throw new Error('Import your release form first, then this one.');
    store.save({ ...lib, form: put(lib.form) });
    for (const d of [...store.all('shoot'), ...store.all('template')]) if (d.form) { d.form = put(d.form); store.save(d); }
    return 'form';
  }
  // Replaces one point and leaves the rest of the form, and any changes you made to it, alone.
  if (f?.format === 'shoot-form-update') {
    if (f.formatVersion > 2) throw new Error('That form update was made for a newer version of the planner. Update this site, then import it again.');
    const lib = structuredClone(library()), at = new Date().toISOString();
    if (!lib.form) throw new Error('Import your release form first, then this update.');
    const has = (i, id) => (i.fields || []).some(x => x.id === id || (x.options || []).some(o => (o.fields || []).some(y => y.id === id)));
    const swap = form => cleanForm({ ...form, at, parts: form.parts.map(p => ({ ...p, items: p.items.map(i => has(i, f.replaces) ? { ...f.item, id: i.id, ...(i.n && { n: i.n }), ...(i.off && { off: true }), ...(i.seen && { seen: i.seen }) } : i) })) });
    const next = swap(lib.form), plans = [...store.all('shoot'), ...store.all('template')].filter(d => d.form).map(d => [d, swap(d.form)]);
    store.save({ ...lib, form: next, formBefore: lib.form });
    for (const [d, form] of plans) { d.form = form; store.save(d); }
    return 'form';
  }
  if (f?.format !== FORMAT) throw new Error('That file is not a planner file.');
  if (f.formatVersion > FORMAT_VERSION) throw new Error('That file was made by a newer version of the planner. Update this site, then import it again.');
  const plans = arr(f.plans).map(d => f.backup === true ? restored(d) : cleanPlan(d)).filter(Boolean), lib = cleanLibrary(f.library);
  plans.forEach(store.save);
  // Items you already have stay as they are.
  const mine = structuredClone(library());
  for (const k of ['gear', 'looks']) for (const i of lib[k]) if (!mine[k].some(m => m.id === i.id)) mine[k].push(i);
  for (const g of mine.gear) { const from = lib.gear.find(x => x.id === g.id); for (const k of [...Object.keys(NUMBERS), ...WORDS, 'tone']) if (g[k] == null && from?.[k] != null) g[k] = from[k]; }
  if (!mine.room && lib.room) mine.room = lib.room;
  if (!mine.form && lib.form) mine.form = lib.form;
  store.save(mine);
  return plans;
}
// The form a plan takes in Drive.
export const packDoc = doc => ({ format: FORMAT, formatVersion: FORMAT_VERSION, doc });
export function unpackDoc(text) {
  let f;
  try { f = JSON.parse(text); } catch { throw new Error('A plan file in your Drive is damaged, so it was left alone.'); }
  if (f?.formatVersion > FORMAT_VERSION) throw new Error('Your Drive has plans from a newer version of the planner. Update this site first.');
  const d = f?.doc;
  if (f?.format !== FORMAT || !d || !['shoot', 'template', 'library'].includes(d.kind) || !/^[\w-]{7,80}$/.test(d.id) || (d.id === 'library') !== (d.kind === 'library') || d.id === 'last-backup') throw new Error('A plan file in your Drive has been altered, so it was left alone.');
  const time = v => Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : new Date().toISOString();
  return { ...(d.kind === 'library' ? { kind: 'library', ...cleanLibrary(d) } : { ...cleanPlan(d), archived: !!d.archived, created: time(d.created) }), id: d.id, rev: Math.round(num(d.rev, 0, 1e9, 1)), updated: time(d.updated) };
}
const plain = d => { const c = unpackDoc(JSON.stringify(packDoc(d))); delete c.rev; delete c.updated; return JSON.stringify(c); };
export const sameDoc = (a, b) => plain(a) === plain(b);
// Joins two versions of the gear list. Where an item differs, both are kept.
export function mergeLibrary(main, other) {
  const out = structuredClone(main);
  for (const k of ['gear', 'looks']) for (const i of other[k]) {
    const m = out[k].find(x => x.id === i.id);
    if (!m) out[k].push(i);
    else if (JSON.stringify(cleanLibrary({ [k]: [m] })) !== JSON.stringify(cleanLibrary({ [k]: [i] }))) out[k].push({ ...structuredClone(i), id: uid(), name: `${i.name} (other device)` });
  }
  out.room ||= other.room;
  // The form edited last is used. The other one is kept beside it until you choose.
  if (!out.form) { if (other.form) out.form = other.form; }
  else if (other.form && JSON.stringify(cleanForm(other.form)) !== JSON.stringify(cleanForm(out.form))) [out.form, out.formBefore] = (other.form.at || '') > (out.form.at || '') ? [other.form, out.form] : [out.form, other.form];
  if (!out.formBefore && other.formBefore) out.formBefore = other.formBefore;
  return out;
}
export const exportFile = async plan => ({ format: FORMAT, formatVersion: FORMAT_VERSION, plans: [plan], library: { gear: library().gear, looks: library().looks }, photos: await pack(usedIn([plan])) });
