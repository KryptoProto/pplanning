// The encrypted vault. Every save adds a new locked item and never changes an old one, so two devices can't overwrite each other.
// An item's name is the fingerprint of its locked bytes, and each version names the one before it.
import { vault, idFacts, saidNoGone } from './records.js';
import * as store from './store.js';
import { uid, toast } from './ui.js';
import * as c from './crypt.js';

const AGE = ['dob', 'others', 'otherNames', 'idType', 'idIssuer', 'idNumber', 'idExpiry', 'front', 'back', 'checked', 'files', 'copyAt', 'scan'];
const IDLE = 5 * 60e3;
let made_at = null, broken = false, before = null;
let db, header = null, rival = null, key = null, gone = new Set(), touched = 0, stale = false, wrong = 0;
const items = new Map(), seen = new Map(), saved = new Map(), urls = new Map();
let onLock = () => {}, onSave = () => {};
export const listen = (lock, save) => { onLock = lock || onLock; onSave = save || onSave; };
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = t => new Promise((ok, no) => { t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error?.name === 'QuotaExceededError' ? new Error('This device is out of space, so that was not saved.') : t.error || new Error('That was not saved on this device.')); });

export async function open() {
  try {
    const o = indexedDB.open('planner-vault', 1);
    o.onupgradeneeded = () => { for (const s of ['meta', 'items', 'bytes']) o.result.createObjectStore(s, { keyPath: 'id' }); };
    db = await req(o);
    const t = db.transaction(['meta', 'items']), meta = await req(t.objectStore('meta').getAll()), all = await req(t.objectStore('items').getAll());
    for (const m of meta) if (m.id === 'key') header = c.readHeader(m.header); else if (m.id === 'key-before') before = c.readHeader(m.header); else if (m.id === 'rival') rival = c.readHeader(m.header); else if (m.id === 'backup') made_at = m.at; else if (m.id === 'gone') gone = new Set(m.ids);
    for (const i of all) if (i.vault === header?.id) items.set(i.id, i);
  } catch { broken = true; } // Never offers a fresh start over records that are still there.
}
export const made = () => !!header, damaged = () => broken, isOpen = () => !!key, head = () => header, other = () => rival, ids = () => [...items.keys()], info = id => items.get(id), isGone = id => gone.has(id), unread = () => wrong;
export const raw = async id => (await req(db.transaction('bytes').objectStore('bytes').get(id)))?.data;
async function setMeta(id, v) { const t = db.transaction('meta', 'readwrite'); t.objectStore('meta').put({ id, ...v }); await done(t); }
export const lastBackup = () => made_at;
export async function noteBackup(at) { await setMeta('backup', { at }); made_at = at; }
export async function setHeader(h, fromDrive) {
  h = c.readHeader(h);
  // Keeps the key file this device already trusted, so a bad one arriving from Drive can't shut you out for good.
  if (fromDrive && header?.id === h.id) { await setMeta('key-before', { header }); before = header; }
  await setMeta('key', { header: h }); header = h;
}
export async function setRival(h) { h = h && c.readHeader(h); const t = db.transaction('meta', 'readwrite'); h ? t.objectStore('meta').put({ id: 'rival', header: h }) : t.objectStore('meta').delete('rival'); await done(t); rival = h; }

const NAME = /^[0-9a-f]{64}$/, KINDS = { r: 'record', p: 'photo' };
const about = (vaultId, kind) => `planner-vault|1|${vaultId}|${KINDS[kind]}`;
const START = c.utf8('PV1');
async function lockUp(k, vaultId, kind, data) {
  const body = await c.seal(k, data, about(vaultId, kind)), out = new Uint8Array(4 + body.length);
  out.set(START); out[3] = kind.charCodeAt(0); out.set(body, 4);
  return out;
}
async function unlockItem(k, vaultId, bytes) {
  const b = new Uint8Array(bytes), kind = String.fromCharCode(b[3]);
  if (b.length < 32 || START.some((x, i) => b[i] !== x) || !KINDS[kind]) throw new Error('damaged');
  return { kind, data: await c.unseal(k, b.subarray(4), about(vaultId, kind)) };
}
async function keepItem(i, data) {
  const t = db.transaction(['items', 'bytes'], 'readwrite');
  t.objectStore('items').put(i); t.objectStore('bytes').put({ id: i.id, data });
  await done(t); items.set(i.id, i);
}
async function add(kind, data, shoot, part) {
  if (!key) throw new Error('The vault is locked.');
  const k = key, v = header.id, bytes = await lockUp(k, v, kind, data), id = await c.sha256(bytes);
  await keepItem({ id, vault: v, kind, shoot, part, size: bytes.length }, bytes.buffer);
  return id;
}
// Takes in an item from Drive or a backup. Its name has to match its contents.
export async function receive(id, data, shoot, part) {
  const b = new Uint8Array(data);
  if (!NAME.test(id) || await c.sha256(b) !== id) throw new Error('One of your locked files in Drive has been altered, so it was left alone.');
  if (gone.has(id) || items.has(id)) return false;
  await keepItem({ id, vault: header.id, kind: String.fromCharCode(b[3]), shoot: /^[\w-]{1,64}$/.test(shoot || '') ? shoot : 'all', part: ['docs', 'ids', 'shared'].includes(part) ? part : 'shared', size: b.length }, b.buffer);
  stale = true;
  return true;
}
async function forget(list) {
  if (!list.length) return;
  for (const id of list) gone.add(id);
  const t = db.transaction(['items', 'bytes', 'meta'], 'readwrite');
  for (const id of list) { t.objectStore('items').delete(id); t.objectStore('bytes').delete(id); }
  t.objectStore('meta').put({ id: 'gone', ids: [...gone] });
  await done(t);
  for (const id of list) { items.delete(id); seen.delete(id); if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } }
}

// The same content always gives the same text, whatever order it was filled in.
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, canon(v[k])])) : v;
const flat = v => JSON.stringify(canon(v));
const split = r => { const age = {}, release = {}; for (const [k, v] of Object.entries(r)) if (k !== 'id') (AGE.includes(k) ? age : release)[k] = v; return { release, age }; };
const empty = b => !Object.values(b).some(v => Array.isArray(v) ? v.length : v);

let line = Promise.resolve();
const queue = f => (line = line.catch(() => {}).then(f));
async function writePart(rec, part, body, shoot, place) {
  const at = `${rec}/${part}`, was = saved.get(at), now = flat(body);
  if (was ? was.text === now : empty(body)) return false;
  const v = { v: 1, rec, part, at: new Date().toISOString(), parents: was?.heads || [], body: JSON.parse(now) };
  const id = await add('r', c.utf8(JSON.stringify(v)), shoot, place);
  seen.set(id, v); saved.set(at, { text: now, heads: [id] });
  return true;
}
// Saves whatever changed since the last save. Called after each tap or pause in typing, and before locking.
export const sweep = () => queue(async () => {
  if (!key) return;
  let any = false;
  const work = vault.records.map(r => [r.id, r.shoot, structuredClone(split(r))]);
  for (const [id, shoot, p] of work) { any = await writePart(id, 'release', p.release, shoot, 'docs') || any; any = await writePart(id, 'age', p.age, shoot, 'ids') || any; }
  if (vault.me || vault.inbox) any = await writePart('me', 'me', { name: vault.me, ...(Object.values(vault.usual).some(Boolean) && { usual: { ...vault.usual } }), ...(vault.inbox && { inbox: { ...vault.inbox } }) }, 'all', 'shared') || any;
  if (any) onSave();
});

const SIGNING = ['signed', 'countersigned', 'locked', 'form', 'sentAt', 'extra'];
const label = { legal: 'legal name', dob: 'date of birth', others: 'other names', otherNames: 'other names', idType: 'ID type', idIssuer: 'ID issuer', idNumber: 'ID number', idExpiry: 'ID expiry date', email: 'email', copyAt: 'where the videos are kept', invitee: 'name on the invitation' };
const rank = b => (b.version || 0) * 8 + (b.locked ? 4 : 0) + (b.countersigned ? 2 : 0) + (b.signed ? 1 : 0) + (b.checked ? 1 : 0);
// Two devices changed the same record. Lists are joined, a No always wins, and anything else that differs is written into the history.
function join(heads) {
  const order = heads.slice().sort((a, b) => rank(b.v.body) - rank(a.v.body) || b.v.at.localeCompare(a.v.at) || a.id.localeCompare(b.id));
  if (order.every(x => flat(x.v.body) === flat(order[0].v.body))) return { body: structuredClone(order[0].v.body), same: true, notes: [] };
  const body = structuredClone(order[0].v.body), notes = [], when = heads.map(x => x.v.at).sort().at(-1);
  const all = (k, same) => { const out = []; for (const x of order) for (const e of x.v.body[k] || []) { const had = out.find(o => same(o) === same(e)); if (!had) out.push(structuredClone(e)); else if (k === 'files' && e.links && !(had.links || '').includes(e.links)) had.links = [had.links, e.links].filter(Boolean).join('\n'); if (had && k === 'files') for (const t of ['saved', 'tagged', 'posted']) if (!had[t] && e[t]) had[t] = e[t]; } return out; };
  for (const [k, same] of [['history', flat], ['old', o => o.locked?.hash || flat(o)], ['files', f => f.name + f.hash]]) if (order.some(x => x.v.body[k])) body[k] = all(k, same);
  body.history?.sort((a, b) => b.at.localeCompare(a.at));
  const differ = (name, a, b) => notes.push({ at: when, text: `Changed on two devices at once. Kept “${a || 'nothing'}” for ${name}. The other said “${b || 'nothing'}”` });
  for (const { v: { body: b } } of order.slice(1)) {
    for (const k of new Set([...Object.keys(body), ...Object.keys(b)])) {
      if (['history', 'old', 'files', 'changed'].includes(k) || flat(body[k]) === flat(b[k])) continue;
      if (k === 'shown' || (SIGNING.includes(k) && (b.version || 0) !== (body.version || 0))) continue; // Signatures stay with the version, and the shot list, that they were given for.
      if (k === 'shots') { for (const [x, v] of Object.entries(b.shots || {})) if (v === 'no' || !body.shots[x]) body.shots[x] = v; }
      else if (k === 'answers') { for (const x of new Set([...Object.keys(body.answers), ...Object.keys(b.answers || {})])) if (flat(body.answers[x]) !== flat(b.answers?.[x])) differ('a release answer', String(body.answers[x] ?? ''), String(b.answers?.[x] ?? '')); }
      else if (k === 'before' || k === 'after') { if (!body[k] || (b[k] && b[k].ok === false && b[k].version === body.version)) body[k] = b[k]?.version === body.version ? structuredClone(b[k]) : body[k]; } // Here too, a No wins.
      else if (k === 'inbox') { if (!body.inbox || (!body.inbox.ok && b.inbox?.ok)) body.inbox = b.inbox; } // Keeps the one the inbox accepted.
      else if (label[k]) differ(label[k], body[k], b[k]);
      else if (body[k] == null) body[k] = structuredClone(b[k]);
      else notes.push({ at: when, text: `Changed on two devices at once. The other device’s ${{ signed: 'performer signature', countersigned: 'producer signature', locked: 'signed release', checked: 'ID check', front: 'ID photo', back: 'ID photo' }[k] || 'copy'} stays in the vault’s earlier versions` });
    }
  }
  // A version that was signed on one device while another device started the next one stays with the earlier versions.
  for (const { v: { body: b } } of order.slice(1)) if (b.locked && (b.version || 0) < (body.version || 0) && !(body.old || []).some(o => o.locked?.hash === b.locked.hash)) (body.old ||= []).push({ version: b.version, locked: structuredClone(b.locked) });
  return { body, notes };
}
async function rebuild() {
  wrong = 0;
  for (const i of items.values()) if (i.kind === 'r' && !seen.has(i.id)) {
    try { const { kind, data } = await unlockItem(key, header.id, await raw(i.id)), v = JSON.parse(c.text(data)); if (kind !== 'r' || v.v !== 1 || !Array.isArray(v.parents)) throw 0; seen.set(i.id, v); } catch { wrong++; }
  }
  const dead = new Set(), drop = new Set();
  for (const v of seen.values()) if (v.part === 'gone') { dead.add(v.rec); for (const id of v.body.items) drop.add(id); }
  for (const [id, v] of seen) if (dead.has(v.rec) && v.part !== 'gone') drop.add(id);
  await forget([...drop].filter(id => items.has(id) || !gone.has(id)));
  const groups = new Map(), recs = new Map();
  for (const [id, v] of seen) if (v.part !== 'gone') { const k = `${v.rec}/${v.part}`; (groups.get(k) || groups.set(k, []).get(k)).push({ id, v }); }
  saved.clear();
  for (const [k, list] of groups) {
    const old = new Set(list.flatMap(x => x.v.parents)), heads = list.filter(x => !old.has(x.id)), { body, notes, same } = join(heads), { rec, part } = heads[0].v;
    saved.set(k, { text: heads.length === 1 || same ? flat(body) : null, heads: heads.map(x => x.id).sort() });
    if (part === 'me') { vault.me = body.name; vault.usual = body.usual || {}; vault.inbox = body.inbox || null; continue; }
    const r = recs.get(rec) || { id: rec, notes: [] };
    Object.assign(r, body); r.notes.push(...notes); recs.set(rec, r);
  }
  vault.records = [...recs.values()].filter(r => r.shoot && r.answers).map(({ notes, ...r }) => { r.files ||= []; r.shots ||= {}; r.history ||= []; for (const n of notes) if (!r.history.some(x => x.text === n.text)) r.history.unshift(n); return r; }).sort((a, b) => a.created.localeCompare(b.created));
  stale = false;
}
// Brings in what another device saved, once nobody is in the middle of a page.
export const refresh = async () => { if (!key || !stale || vault.handed) return false; await sweep(); await queue(async () => { if (key) await rebuild(); }); await sweep(); return true; };
export const isStale = () => stale;

export async function create(pass) {
  if (header || broken) throw new Error('This device already has a vault.');
  if (!db) throw new Error('This browser is not letting the planner save records.');
  const n = await c.newVault(pass);
  await setHeader(n.header); key = n.key;
  begin();
  return n.words;
}
function begin() { vault.open = true; vault.records = []; vault.me = null; vault.usual = {}; vault.inbox = null; touched = Date.now(); }
export async function unlock(secret) {
  const k = await c.openVault(header, secret);
  key = k; begin(); seen.clear(); saved.clear();
  try { await queue(rebuild); } catch (e) { await lock(true); throw e; }
  sweep();
}
export async function change(secret, o) {
  let n;
  try { n = await c.rekey(header, secret, o); }
  catch (e) { if (!secret.words || before?.id !== header.id) throw e; n = await c.rekey(before, secret, o); n.header.rev = Math.max(header.rev, before.rev) + 1; }
  await setHeader(n.header); onSave(); return n.words; }
export async function lock(now) {
  if (!key) return;
  if (!now) { try { await sweep(); } catch (e) { toast(e.message); } }
  key = null; vault.open = false; vault.records = []; vault.me = null; vault.usual = {}; vault.inbox = null; vault.handed = null;
  seen.clear(); saved.clear();
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  onLock();
}
export const touch = () => { touched = Date.now(); };
const idle = () => { if (key && Date.now() - touched > IDLE) lock().then(() => toast('Your records locked themselves after 5 quiet minutes.')); };
let soon;
const later = () => { if (!key) return; clearTimeout(soon); soon = setTimeout(() => sweep().catch(e => toast(e.message)), 900); };
if (globalThis.document) {
  for (const n of ['pointerdown', 'keydown', 'input', 'scroll']) addEventListener(n, touch, { passive: true, capture: true });
  for (const n of ['click', 'input', 'change', 'pointerup']) addEventListener(n, later, { capture: true });
  setInterval(idle, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) sweep().catch(() => {}); else idle(); });
  addEventListener('pageshow', e => { if (e.persisted) lock(true); });
}

// Works while locked, because each locked item says which shoot it belongs to.
export const holds = shoot => [...items.values()].some(i => i.shoot === shoot);
export const addPhoto = (jpeg, shoot) => add('p', new Uint8Array(jpeg), shoot, 'ids');
export async function photo(id) {
  if (urls.has(id)) return urls.get(id);
  const b = key && items.has(id) && await raw(id);
  if (!b) return null;
  const k = key, { kind, data } = await unlockItem(k, header.id, b);
  if (kind !== 'p' || key !== k) return null;
  urls.set(id, URL.createObjectURL(new Blob([data], { type: 'image/jpeg' })));
  return urls.get(id);
}
export const copyPhoto = async (id, shoot) => id && items.has(id) ? add('p', (await unlockItem(key, header.id, await raw(id))).data, shoot, 'ids') : id;
export const dropPhotos = () => { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); seen.clear(); };
export const dropPhoto = id => id && items.has(id) && forget([id]).then(onSave);
// Leaves a locked note naming what was deleted, so other devices and Drive delete it too.
export async function remove(r) {
  await sweep();
  await queue(async () => {
    const mine = [...seen].filter(([, v]) => v.rec === r.id).map(([id]) => id), pics = new Set([...seen.values()].filter(v => v.rec === r.id).flatMap(v => [v.body.front, v.body.back]).filter(x => NAME.test(x || '')));
    const list = [...mine, ...pics], v = { v: 1, rec: r.id, part: 'gone', at: new Date().toISOString(), parents: [], body: { items: list } };
    seen.set(await add('r', c.utf8(JSON.stringify(v)), 'all', 'shared'), v);
    vault.records.splice(vault.records.indexOf(r), 1);
    for (const p of ['release', 'age']) saved.delete(`${r.id}/${p}`);
    await forget(list);
  });
  saidNoGone(r); onSave();
}

// One file with the wrapped keys and every locked item, exactly as stored. It opens with the passphrase or the recovery key.
export async function backup() {
  await sweep();
  const list = [...items.values()], parts = [];
  for (const i of list) parts.push(new Blob([await raw(i.id)]));
  const top = JSON.stringify({ format: 'planner-vault-backup', v: 1, made: new Date().toISOString(), header, items: list.map(({ id, size, shoot, part }) => ({ id, size, shoot, part })) }) + '\n';
  return new Blob([top, ...parts], { type: 'application/octet-stream' });
}
export async function readBackup(file, secret) {
  const bad = () => new Error('That is not a vault backup, or part of it is missing.');
  const head = new Uint8Array(await file.slice(0, 32 * 2 ** 20).arrayBuffer()), end = head.indexOf(10);
  let top;
  try { top = JSON.parse(c.text(head.subarray(0, end))); } catch { throw bad(); }
  if (end < 0 || top.format !== 'planner-vault-backup' || !Array.isArray(top.items) || top.items.some(i => !NAME.test(i?.id) || !Number.isSafeInteger(i.size) || i.size < 32) || top.items.reduce((a, i) => a + i.size, end + 1) !== file.size) throw bad();
  if (top.v !== 1) throw new Error('That backup was made by a newer version of the planner. Update this site first.');
  const h = c.readHeader(top.header), k = await c.openVault(h, secret), list = [], recs = new Set(), dead = new Set();
  let at = end + 1, photos = 0;
  for (const i of top.items) {
    const bytes = new Uint8Array(await file.slice(at, at += i.size).arrayBuffer());
    if (await c.sha256(bytes) !== i.id) throw new Error('This backup is damaged. Use another copy.');
    const { kind, data } = await unlockItem(k, h.id, bytes).catch(() => { throw new Error('Part of this backup could not be opened. Use another copy.'); });
    if (kind === 'p') photos++; else { const v = JSON.parse(c.text(data)); if (v.part === 'gone') dead.add(v.rec); else if (v.rec !== 'me') recs.add(v.rec); }
    list.push({ ...i, bytes });
    touch();
  }
  for (const id of dead) recs.delete(id);
  return { header: h, key: k, list, people: recs.size, photos, made: top.made, mine: header?.id === h.id };
}
export async function restore(b) {
  if (header && b.header.id !== header.id) return bringIn(b);
  if (!header) await setHeader(b.header);
  let n = 0, skipped = 0;
  for (const i of b.list) if (gone.has(i.id)) skipped++; else if (await receive(i.id, i.bytes, i.shoot, i.part)) n++;
  if (!key) { key = b.key; begin(); seen.clear(); saved.clear(); }
  await queue(rebuild); await sweep(); onSave();
  return { n, skipped };
}
// Moves records from a different vault into this one, locked again with this vault's key.
async function bringIn(b) {
  if (!key) throw new Error('Unlock your records first, then restore the backup.');
  const tmp = new Map(b.list.map(i => [i.id, i.bytes])), all = [];
  for (const [id, bytes] of tmp) { const { kind, data } = await unlockItem(b.key, b.header.id, bytes); if (kind === 'r') all.push([id, JSON.parse(c.text(data))]); }
  const dead = new Set(all.filter(([, v]) => v.part === 'gone').map(([, v]) => v.rec)), groups = new Map();
  for (const [id, v] of all) if (v.part !== 'gone' && v.part !== 'me' && !dead.has(v.rec)) { const k = `${v.rec}/${v.part}`; (groups.get(k) || groups.set(k, []).get(k)).push({ id, v }); }
  const recs = new Map();
  for (const list of groups.values()) { const old = new Set(list.flatMap(x => x.v.parents)), { body } = join(list.filter(x => !old.has(x.id))), r = recs.get(list[0].v.rec) || { id: list[0].v.rec }; recs.set(r.id, Object.assign(r, body)); }
  let n = 0, skipped = 0;
  for (const r of recs.values()) {
    if (vault.records.some(x => x.id === r.id) || !r.answers) { skipped++; continue; }
    const good = r.checked?.of === idFacts(r);
    for (const side of ['front', 'back']) if (tmp.has(r[side])) r[side] = await add('p', (await unlockItem(b.key, b.header.id, tmp.get(r[side]))).data, r.shoot, 'ids');
    if (good) r.checked.of = idFacts(r);
    r.files ||= []; r.shots ||= {}; r.history ||= [];
    vault.records.push(r); n++; touch();
  }
  await sweep();
  return { n, skipped };
}
// Two devices each made a vault before they met. This moves this device's records into the one in Drive.
export async function joinRival(secret) {
  const k = await c.openVault(rival, secret);
  await sweep();
  const inbox = vault.inbox, next = [], from = key, was = header.id, map = new Map(), at = new Date().toISOString();
  const put = async (kind, data, shoot, part) => { const bytes = await lockUp(k, rival.id, kind, data), id = await c.sha256(bytes); next.push([{ id, vault: rival.id, kind, shoot, part, size: bytes.length }, bytes.buffer]); return id; };
  for (const r of structuredClone(vault.records)) {
    const good = r.checked?.of === idFacts(r);
    for (const side of ['front', 'back']) if (items.has(r[side])) { if (!map.has(r[side])) map.set(r[side], await put('p', (await unlockItem(from, was, await raw(r[side]))).data, r.shoot, 'ids')); r[side] = map.get(r[side]); }
    if (good) r.checked.of = idFacts(r);
    const p = split(r);
    for (const [part, place] of [['release', 'docs'], ['age', 'ids']]) if (!empty(p[part])) await put('r', c.utf8(JSON.stringify({ v: 1, rec: r.id, part, at, parents: [], body: canon(p[part]) })), r.shoot, place);
  }
  const t = db.transaction(['items', 'bytes', 'meta'], 'readwrite');
  t.objectStore('items').clear(); t.objectStore('bytes').clear();
  for (const [i, data] of next) { t.objectStore('items').put(i); t.objectStore('bytes').put({ id: i.id, data }); }
  t.objectStore('meta').put({ id: 'key', header: rival }); t.objectStore('meta').delete('rival'); t.objectStore('meta').delete('gone');
  await done(t);
  header = rival; rival = null; key = k; gone = new Set(); items.clear(); for (const [i] of next) items.set(i.id, i);
  seen.clear(); saved.clear(); for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear();
  await queue(rebuild); if (inbox?.ok && !vault.inbox?.ok) { vault.inbox = inbox; await sweep(); } onSave();
}
