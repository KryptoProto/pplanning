// Keeps plans in step with Google Drive. One file per plan. Nothing newer is ever replaced without keeping both versions.
import { GOOGLE_CLIENT_ID } from './config.js';
import * as store from './store.js';
import { uid, toast, ask } from './ui.js';
import * as photos from './photos.js';
import * as locker from './locker.js';
import { shortDate } from './records.js';
import * as keeper from './keeper.js';
import { packDoc, unpackDoc, sameDoc, mergeLibrary } from './model.js';

const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
const META = 'id,name,trashed,createdTime,headRevisionId,parents,shared,appProperties';
export const ready = !!GOOGLE_CLIENT_ID;
export const status = { phase: 'signin', text: '', shared: [], looked: false }; // looked: this Drive was checked for records.
let running = null, again = false, paused = false, timer, applied = () => {}, watching = () => {}, checked = '';

class SignIn extends Error {}
class Offline extends Error {}
class Moved extends Error {}

const token = () => {
  try { const t = JSON.parse(sessionStorage.getItem('planner-token')); return t && t.until > Date.now() ? t.token : null; } catch { return null; }
};
export const linked = () => !!store.get('sync')?.account;
export const lastSaved = () => store.get('sync')?.at;
export const account = () => store.get('sync')?.email;
export function signIn() {
  sessionStorage.setItem('planner-back', location.hash);
  if (account()) sessionStorage.setItem('planner-account', account());
  store.flush().then(() => { location.href = 'signin.html'; });
}
const local = () => [...store.all('shoot'), ...store.all('template'), ...store.all('library')];
const link = () => store.get('sync') || { id: 'sync', kind: 'sync', device: uid(), files: {} };
const keep = s => store.put(s);
const plans = () => [...store.all('shoot'), ...store.all('template')];
export const waiting = () => { const s = link(); return local().filter(d => s.files[d.id]?.rev !== d.rev).length + Object.keys(s.files).filter(id => !store.get(id)).length + [...wanted()].filter(id => photos.held(id) && !s.photos?.[id]?.ok).length + locker.ids().filter(id => !s.vault?.[id]?.ok).length; };
const say = (phase, text = '') => { status.phase = phase; status.text = text; watching(); };

// Gets a new short code without asking you to sign in again.
async function renewed(again) {
  if (!keeper.has()) throw new SignIn();
  try { await keeper.renew(again); } catch (e) { throw e instanceof keeper.Ended ? new SignIn() : e instanceof keeper.Away ? new Offline() : e; }
  const t = token();
  if (!t) throw new SignIn();
  return t;
}
async function call(url, o = {}) {
  for (let go = 0; ; go++) {
    const t = token() || await renewed();
    let r;
    try { r = await fetch(url, { ...o, headers: { ...o.headers, Authorization: 'Bearer ' + t }, signal: AbortSignal.timeout(o.wait || 45000), cache: 'no-store' }); }
    catch { throw new Offline(); }
    if (o.any && ![401, 429].includes(r.status) && r.status < 500) return r;
    if (o.answer && (r.ok || [308, 400, 404, 410, 416].includes(r.status))) return r;
    if (r.ok) return o.blob ? r.blob() : o.bytes ? r.arrayBuffer() : o.raw ? r.text() : r.status === 204 ? null : r.json();
    if (r.status === 401) { sessionStorage.removeItem('planner-token'); if (go || !keeper.has()) throw new SignIn(); await renewed(true); continue; }
    if (r.status === 404 && o.maybe) return null;
    if (r.status === 409 && o.exists) return 'exists';
    const why = (await r.json().catch(() => null))?.error?.errors?.[0]?.reason || '';
    if (why === 'storageQuotaExceeded') throw new Error('Your Google Drive is full. Free up space there, then try again.');
    if (why === 'accessNotConfigured') throw new Error('Google Drive is not switched on for this site yet.');
    if (go < 2 && (r.status === 429 || r.status >= 500 || /ateLimit/.test(why))) { await new Promise(f => setTimeout(f, 800 * 2 ** go + Math.random() * 400)); continue; }
    throw new Error('Google Drive did not accept that. Your changes are safe on this device.');
  }
}
const meta = id => call(`${API}/files/${encodeURIComponent(id)}?fields=${META}`, { maybe: true });
const read = async f => unpackDoc(await call(`${API}/files/${encodeURIComponent(f.id)}?alt=media`, { raw: true }));
function send(method, path, about, doc) {
  const edge = 'planner' + uid(), part = x => `--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(x)}\r\n`;
  return call(`${UP}/files${path}?uploadType=multipart&fields=${META}`, { method, exists: true, headers: { 'Content-Type': `multipart/related; boundary=${edge}` }, body: part(about) + part(packDoc(doc)) + `--${edge}--` });
}
const change = (id, body) => call(`${API}/files/${encodeURIComponent(id)}?fields=${META}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), maybe: true });
async function newId() { return (await call(`${API}/files/generateIds?count=1&space=drive&type=files`)).ids[0]; }

async function list(kind = 'plan') {
  const out = [];
  let page = '';
  do {
    const q = new URLSearchParams({ q: `appProperties has { key='planner' and value='${kind}' } and trashed=false`, spaces: 'drive', pageSize: '200', fields: `nextPageToken,files(${META})`, ...(page && { pageToken: page }) });
    const r = await call(`${API}/files?${q}`);
    out.push(...r.files); page = r.nextPageToken;
  } while (page);
  return out;
}
async function folder(s) {
  if (s.root) { const f = await meta(s.root); if (f && !f.trashed) return s.root; }
  const q = new URLSearchParams({ q: "appProperties has { key='planner' and value='plans-folder' } and trashed=false", fields: 'files(id)' });
  const had = (await call(`${API}/files?${q}`)).files[0];
  s.root = had?.id || (await call(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Shoot planner', mimeType: 'application/vnd.google-apps.folder', appProperties: { planner: 'plans-folder' } }) })).id;
  keep(s);
  return s.root;
}

// Each shoot has its own folder, named after it. Files are found by their private labels, so a move or a new name never loses one.
const FOLDER = 'application/vnd.google-apps.folder', PARTS = { docs: ['Documents', 'home'], ids: ['IDs', 'home'], refs: ['References', 'home'], footage: ['Footage', 'home'], raw: ['Unedited', 'footage'], edited: ['Edited', 'footage'] };
const ALL = 'all', nameOf = d => !d ? 'Deleted shoot' : `${d.name.trim() || 'Untitled shoot'}, ${d.date ? shortDate(d.date) : 'no date yet'}`;
let dirs = new Map(), ours = new Set();
async function openDirs(s) {
  dirs = new Map(); ours = new Set([await folder(s)]); status.shared = [];
  for (const f of (await list('folder')).sort((a, b) => (a.createdTime < b.createdTime ? -1 : 1))) {
    const { shoot, part } = f.appProperties;
    ours.add(f.id);
    if (!dirs.has(`${shoot}/${part}`)) dirs.set(`${shoot}/${part}`, f);
    // Only the Unedited and Edited folders are ever meant to be shared.
    if (f.shared && part !== 'raw' && part !== 'edited') status.shared.push(part === 'home' || part === 'shared' ? f.name : shoot === ALL ? `${f.name} in Shared by all` : `${f.name} in ${store.get(shoot)?.name || 'a shoot'}`);
  }
  if ((await meta(s.root))?.shared) status.shared.push('Shoot planner');
}
async function dir(s, shoot, part) {
  const key = `${shoot}/${part}`, had = dirs.get(key);
  if (had) return had.id;
  const parent = part === 'home' || part === 'shared' ? await folder(s) : shoot === ALL ? await dir(s, ALL, 'shared') : await dir(s, shoot, PARTS[part][1]);
  const name = part === 'shared' ? 'Shared by all' : part === 'home' ? nameOf(store.get(shoot)) : PARTS[part][0];
  for (;;) {
    const id = (s.dirs ||= {})[key] ||= await newId(); keep(s);
    const made = await call(`${API}/files?fields=${META}`, { method: 'POST', exists: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, name, mimeType: FOLDER, parents: [parent], appProperties: { planner: 'folder', shoot, part } }) });
    const f = made === 'exists' ? await meta(id) : made;
    if (!f || f.trashed) { delete s.dirs[key]; continue; }
    dirs.set(key, f); ours.add(f.id);
    return f.id;
  }
}
// Footage folders are shared one email at a time. The end date sits on the folder itself, so any signed-in device can end access on time, even with the records locked.
const WHO = 'permissions(id,type,role,emailAddress,expirationTime)', permsOf = id => `${API}/files/${encodeURIComponent(id)}/permissions`;
async function drop(f, who) {
  await call(`${permsOf(f.id)}/${encodeURIComponent(who)}`, { method: 'DELETE', maybe: true });
  if (f.appProperties[`end_${who}`]) { await change(f.id, { appProperties: { [`end_${who}`]: null } }); delete f.appProperties[`end_${who}`]; }
}
async function endShares() {
  for (const f of dirs.values()) if (['raw', 'edited'].includes(f.appProperties.part))
    for (const [k, end] of Object.entries(f.appProperties)) if (k.startsWith('end_') && Date.parse(end) < Date.now()) await drop(f, k.slice(4));
}
// Waits for a save that's under way, so two jobs never change the same folders at once.
async function turn(job) {
  if (!ready || (!token() && !keeper.has())) throw new SignIn();
  if (!navigator.onLine) throw new Offline();
  while (running) await running;
  const mine = running = (async () => {
    if (!token()) await renewed();
    if (!link().account || checked !== token()) await pass(); else await openDirs(link());
    return job(link());
  })();
  try { return await mine; } finally { running = null; if (again) { again = false; sync(); } }
}
async function seen(s, shoot, part) {
  const id = await dir(s, shoot, part), f = dirs.get(`${shoot}/${part}`), list = (await call(`${permsOf(id)}?pageSize=100&fields=${WHO}`)).permissions;
  return { link: `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`, open: list.some(p => p.type !== 'user'), others: list.filter(p => p.type !== 'user').map(p => p.id),
    people: list.filter(p => p.type === 'user' && p.role !== 'owner').map(p => ({ id: p.id, email: p.emailAddress || '', edits: p.role !== 'reader', until: f.appProperties[`end_${p.id}`] || p.expirationTime || '', timed: !!p.expirationTime })) };
}
const foldersOf = async (s, shoot) => ({ raw: await seen(s, shoot, 'raw'), edited: await seen(s, shoot, 'edited') });
export const footage = shoot => turn(s => foldersOf(s, shoot));
export const sameEmail = (a, b) => { const t = e => { const [n, d] = (e || '').trim().toLowerCase().split('@'); return /^(gmail|googlemail)\.com$/.test(d) ? n.split('+')[0].replaceAll('.', '') + '@gmail.com' : `${n}@${d}`; }; return t(a) === t(b); };
export const share = (shoot, part, email, until) => turn(async s => {
  const id = await dir(s, shoot, part), f = dirs.get(`${shoot}/${part}`), find = async () => (await seen(s, shoot, part)).people.find(p => sameEmail(p.email, email));
  let who = await find();
  const had = !!who;
  if (!who) {
    // Google can end access by itself on some accounts. Where it can't, the planner does it.
    for (const end of [until, null]) {
      const r = await call(`${permsOf(id)}?sendNotificationEmail=true&fields=id`, { method: 'POST', any: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'user', role: 'reader', emailAddress: email, ...(end && { expirationTime: end }) }) });
      if (r.ok) { who = await r.json(); break; }
      const why = (await r.json().catch(() => null))?.error?.errors?.[0]?.reason || '';
      if (r.status === 403 && /ateLimit/.test(why)) throw new Error('Google is limiting how often you can share right now. Nothing was shared. Try again later today.');
      who = await find(); // Google can share the folder and still answer that its email could not be sent.
      if (who) { who.unsent = true; break; }
      if (!end) throw new Error('Google didn’t accept that email address. Check it with them. Nothing was shared.');
    }
  } else if (who.timed) {
    const r = await call(`${permsOf(id)}/${encodeURIComponent(who.id)}?fields=id`, { method: 'PATCH', any: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'reader', expirationTime: until }) });
    if (!r.ok) throw new Error('Google didn’t accept the new end date. The old one still applies.');
  }
  // If the end date can't be saved, access is taken back rather than left open.
  const kept = await change(id, { appProperties: { [`end_${who.id}`]: until } }).catch(() => null);
  if (!kept) {
    if (!had) await drop(f, who.id).catch(() => { throw new Offline('The connection dropped while sharing, so they may already have access. Try again to see.'); });
    throw new Offline(had ? 'The connection dropped, so the end date may not have changed. Try again to see.' : 'The connection dropped, so sharing was undone. Try again.');
  }
  f.appProperties = kept.appProperties;
  return { unsent: !!who.unsent, now: await foldersOf(s, shoot) };
});
export const unshare = (shoot, part, who) => turn(async s => { await dir(s, shoot, part); const f = dirs.get(`${shoot}/${part}`); for (const id of [].concat(who)) await drop(f, id); return foldersOf(s, shoot); });
export const needsSignIn = e => e instanceof SignIn, isOffline = e => e instanceof Offline;

const homeOf = d => d.kind === 'shoot' ? [d.id, 'docs'] : [ALL, 'shared'];
const usersOf = id => { const all = plans().filter(d => (d.refs || []).some(r => r.photo === id || r.clip === id)); return [...all.filter(d => d.kind === 'shoot'), ...all.filter(d => d.kind !== 'shoot')].map(d => [homeOf(d)[0], 'refs']); };
const picHome = async (s, id) => dir(s, ...(usersOf(id)[0] || [ALL, 'refs']));
// Moves files into the folder they belong in. A file you moved somewhere of your own stays where you put it.
async function tidy(s, plansThere, pics, locked) {
  for (const d of store.all('shoot')) {
    for (const part of ['docs', 'ids', 'refs', 'raw', 'edited']) await dir(s, d.id, part);
    const f = dirs.get(`${d.id}/home`), name = nameOf(d);
    if (f.name !== name) { await change(f.id, { name }); f.name = name; }
  }
  const jobs = [...plansThere].filter(([id]) => store.get(id)).map(([id, f]) => [f, [homeOf(store.get(id))]]).concat([...pics].filter(([id]) => usersOf(id).length).map(([id, f]) => [f, usersOf(id)]), locked.map(f => [f, [[f.appProperties.shoot, f.appProperties.part]]]));
  for (const [f, homes] of jobs) {
    const at = f.parents?.[0];
    if (!at || !ours.has(at) || homes.some(([a, b]) => dirs.get(`${a}/${b}`)?.id === at)) continue;
    const to = await dir(s, ...homes[0]);
    try { await call(`${API}/files/${encodeURIComponent(f.id)}?addParents=${encodeURIComponent(to)}&removeParents=${encodeURIComponent(at)}&fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}', maybe: true }); }
    catch (e) { if (e instanceof Offline || e instanceof SignIn) throw e; } // Another device may have moved it first. The next round looks again.
  }
}

// Puts a second version beside the first, so neither is lost.
const DEVICE = ' (from another device)', HERE = ' (from this device)';
function beside(d, tag) {
  const c = structuredClone(d);
  Object.assign(c, { id: uid(), name: d.name + tag, rev: 0 });
  store.save(c);
  return c;
}
function both(d, copy) { toast(`${d.name} was changed in two places. Both versions are in your list.`, 'Open copy', () => { location.hash = `#/plan/${copy.id}`; }); }

async function push(s, doc) {
  let b = s.files[doc.id];
  const rev = doc.rev, about = { appProperties: { planner: 'plan', doc: doc.id, by: s.device, rev: String(rev) } };
  const done = f => { s.files[doc.id] = { file: f.id, head: f.headRevisionId, rev }; keep(s); };
  if (!b?.file) {
    // The ID is chosen and stored first, so a retry after a lost connection can't make a second file.
    const id = b?.pending || await newId(), root = await dir(s, ...homeOf(doc));
    s.files[doc.id] = { pending: id }; keep(s);
    const made = await send('POST', '', { ...about, id, name: `plan-${doc.id.slice(0, 8)}.json`, mimeType: 'application/json', parents: [root] }, doc);
    if (made !== 'exists') return done(made);
    const f = await meta(id);
    if (!f || f.trashed) { delete s.files[doc.id]; keep(s); throw new Moved(); }
    b = s.files[doc.id] = { file: id, head: f.headRevisionId, rev: -1 }; keep(s);
  }
  const f = await meta(b.file);
  if (!f || f.trashed || f.headRevisionId !== b.head) throw new Moved();
  const sent = await send('PATCH', '/' + encodeURIComponent(b.file), about, doc);
  done(sent);
  // Drive can't refuse a late write, so check that nothing slipped in between the check and the upload.
  const revs = (await call(`${API}/files/${encodeURIComponent(b.file)}/revisions?pageSize=1000&fields=revisions(id)`)).revisions.map(x => x.id);
  const before = revs[revs.indexOf(sent.headRevisionId) - 1];
  if (before && before !== b.head) {
    const other = unpackDoc(await call(`${API}/files/${encodeURIComponent(b.file)}/revisions/${encodeURIComponent(before)}?alt=media`, { raw: true }));
    if (other.kind === 'library') store.save(mergeLibrary(doc, other)); else if (!sameDoc(other, doc)) both(doc, beside(other, DEVICE));
  }
}

async function one(s, id, f) {
  const doc = store.get(id), b = s.files[id], rev = doc?.rev;
  if (!f && b?.file) {
    const m = await meta(b.file);
    if (m && !m.trashed) f = m;
    else if (m?.appProperties?.deleted === '1' && doc && doc.rev === b.rev && doc.rev === rev) { store.drop(id); delete s.files[id]; keep(s); return true; }
    else { delete s.files[id]; keep(s); if (doc) await push(s, doc); return false; } // Removed by hand in Drive: this device still has it, so save it again.
  }
  if (!f) { if (doc) await push(s, doc); return false; }
  // A write of ours whose answer got lost is not someone else's change.
  if (b && f.headRevisionId !== b.head && f.appProperties?.by === s.device) {
    const r = Number(f.appProperties.rev);
    Object.assign(b, { file: f.id, head: f.headRevisionId, rev: r }); delete b.pending; keep(s);
  }
  const theirs = !b || b.head !== f.headRevisionId, mine = doc && (!b || b.rev !== doc.rev);
  if (!doc && b && !theirs) { await change(f.id, { trashed: true, appProperties: { deleted: '1' } }); delete s.files[id]; keep(s); return false; }
  if (!theirs) { if (mine) await push(s, doc); return false; }
  const remote = await read(f);
  if (remote.id !== id) throw new Error('A plan file in your Drive has been altered, so it was left alone.');
  if (store.get(id) !== doc || doc?.rev !== rev) throw new Moved(); // It was edited here while the file was loading.
  const settle = d => { s.files[id] = { file: f.id, head: f.headRevisionId, rev: d.rev }; keep(s); };
  if (!doc || !mine || sameDoc(doc, remote)) { store.replace(remote); settle(remote); return true; }
  if (doc.kind === 'library') { store.replace(mergeLibrary(remote, doc)); s.files[id] = { file: f.id, head: f.headRevisionId, rev: -1 }; keep(s); await push(s, store.get(id)); return true; }
  const copy = beside(doc, HERE);
  store.replace(remote); settle(remote); both(remote, copy);
  await push(s, copy);
  return true;
}

// Photos never change once saved, so each one only needs copying to where it's missing.
const wanted = () => new Set([...photos.usedIn(plans()), ...photos.clipsIn(plans())]);
async function pictures(s, there) {
  const need = photos.usedIn(plans());
  for (const f of await list('photo')) there.set(f.appProperties.photo, f);
  let fresh = false;
  for (const id of need) {
    const f = there.get(id), mine = photos.held(id), was = (s.photos ||= {})[id];
    if (f && !mine) { try { await photos.put(id, await call(`${API}/files/${encodeURIComponent(f.id)}?alt=media`, { bytes: true })); fresh = true; } catch (e) { if (e instanceof Offline || e instanceof SignIn) throw e; } }
    if (!f && mine) {
      const file = was?.file && (await meta(was.file))?.trashed !== true ? was.file : await newId();
      s.photos[id] = { file }; keep(s);
      const edge = 'planner' + uid(), about = { id: file, name: `ref-${id.slice(0, 8)}.jpg`, mimeType: 'image/jpeg', parents: [await picHome(s, id)], appProperties: { planner: 'photo', photo: id } };
      const body = new Blob([`--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n--${edge}\r\nContent-Type: image/jpeg\r\n\r\n`, await photos.read(id), `\r\n--${edge}--`]);
      await call(`${UP}/files?uploadType=multipart&fields=id`, { method: 'POST', exists: true, headers: { 'Content-Type': `multipart/related; boundary=${edge}` }, body });
    }
    if ((f || mine) && !s.photos[id]?.ok) { s.photos[id] = { file: f?.id || s.photos[id].file, ok: true }; keep(s); }
  }
  await clips(s, there);
  // Photos no plan uses go to Drive's trash after a day. Drive keeps them there for 30 days.
  if (!waiting()) for (const [id, f] of there) if (!wanted().has(id) && Date.parse(f.createdTime) < Date.now() - 864e5) { await change(f.id, { trashed: true }); delete s.photos?.[id]; keep(s); }
  return fresh;
}

// Recordings go up in pieces. After a lost connection the next piece carries on from the last one Drive has.
const PIECE = 4 * 2 ** 20;
async function clips(s, there) {
  for (const f of await list('clip')) there.set(f.appProperties.clip, f);
  for (const id of photos.clipsIn(plans())) {
    const was = (s.photos ||= {})[id];
    if (there.has(id)) { if (!was?.ok) { s.photos[id] = { file: there.get(id).id, ok: true }; keep(s); } continue; }
    const blob = await photos.clip(id);
    if (!blob) continue;
    let up = was?.up, at = 0;
    if (up) {
      const r = await call(up, { method: 'PUT', answer: true, headers: { 'Content-Range': `bytes */${blob.size}` } });
      if (r.ok) { s.photos[id] = { file: was.file, ok: true }; keep(s); continue; }
      if (r.status === 308) at = Number(r.headers.get('Range')?.split('-')[1] ?? -1) + 1; else up = null;
    }
    if (!up) {
      const file = await newId();
      const r = await call(`${UP}/files?uploadType=resumable&fields=id`, { method: 'POST', answer: true, headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': blob.type, 'X-Upload-Content-Length': String(blob.size) }, body: JSON.stringify({ id: file, name: `ref-${id.slice(0, 8)}.${blob.type === 'video/webm' ? 'webm' : 'mp4'}`, mimeType: blob.type, parents: [await picHome(s, id)], appProperties: { planner: 'clip', clip: id } }) });
      up = r.headers.get('Location');
      if (!r.ok || !up?.startsWith(UP)) throw new Error('Google Drive did not accept that recording. It’s safe on this device.');
      s.photos[id] = { file, up }; keep(s); at = 0;
    }
    for (;;) {
      say('busy', `Saving a screen recording to Google Drive: ${Math.floor(at / blob.size * 100)}%.`);
      const end = Math.min(at + PIECE, blob.size);
      const r = await call(up, { method: 'PUT', answer: true, wait: 180000, headers: { 'Content-Range': `bytes ${at}-${end - 1}/${blob.size}` }, body: blob.slice(at, end) });
      if (r.ok) { s.photos[id] = { file: s.photos[id].file, ok: true }; keep(s); break; }
      if (r.status !== 308) { delete s.photos[id]; keep(s); throw new Error('Google Drive dropped that upload. It will start again next time.'); }
      at = Number(r.headers.get('Range')?.split('-')[1] ?? end - 1) + 1;
      if (again) { paused = true; return; } // Plans go first. The recording carries on in the next round.
    }
  }
}
export async function getClip(id) {
  if (!navigator.onLine) throw new Error('You’re offline. Try again when you’re connected.');
  if (!token() && !keeper.has()) throw new Error('Sign in to Google Drive on the Shoots page first.');
  try {
    const f = (await list('clip')).find(x => x.appProperties.clip === id);
    if (!f) throw new Error('It isn’t in your Drive yet. Open the planner on the device you added it from.');
    await photos.putClip(id, await call(`${API}/files/${encodeURIComponent(f.id)}?alt=media`, { blob: true, wait: 600000 }));
  } catch (e) { throw e instanceof Offline ? new Error('The connection dropped. Try again.') : e instanceof SignIn ? new Error('Sign in to Google Drive on the Shoots page first.') : e; }
}

// Locked records. Drive only ever gets the encrypted bytes, and an item that is there is never written over.
const get = async f => JSON.parse(await call(`${API}/files/${encodeURIComponent(f.id)}?alt=media`, { raw: true }));
async function keyFiles() {
  const keys = await list('vault-key'), main = keys.sort((a, b) => (a.createdTime < b.createdTime ? -1 : 1))[0]?.appProperties.vault;
  return [main, keys.filter(f => f.appProperties.vault === main).sort((a, b) => b.appProperties.rev - a.appProperties.rev || (a.appProperties.at > b.appProperties.at ? -1 : 1))];
}
// Goes first, so setting up records never waits for plans, moves or a long recording.
async function look() {
  if (status.looked) return;
  if (!locker.made() && !locker.damaged()) {
    const [main, mine] = await keyFiles();
    if (main && !locker.made()) { await locker.setHeader(await get(mine[0]), true); applied(); }
  }
  status.looked = true; watching();
}
async function records(s) {
  const [main, mine] = await keyFiles();
  s.vault ||= {};
  if (main && (!locker.made() || (locker.head().id !== main && !locker.ids().length && !locker.isOpen()))) { if (locker.damaged()) return []; await locker.setHeader(await get(mine[0]), true); applied(); }
  const h = locker.head();
  if (!h) return [];
  // This device made its own vault before it met the one in Drive. Nothing moves until you choose to join them.
  if (main && h.id !== main) { if (locker.other()?.rev !== +mine[0].appProperties.rev) { await locker.setRival(await get(mine[0])); applied(); } return []; }
  if (locker.other()) await locker.setRival(null);
  const top = mine[0]?.appProperties;
  if (top && (+top.rev > h.rev || (+top.rev === h.rev && top.at > h.at))) await locker.setHeader(await get(mine[0]), true);
  else {
    if (!top || +top.rev < h.rev || top.at < h.at) {
      const pend = s.vault.key?.rev === h.rev && s.vault.key.at === h.at ? s.vault.key.file : await newId();
      s.vault.key = { file: pend, rev: h.rev, at: h.at }; keep(s);
      await sendBytes({ id: pend, name: 'locked-key.json', mimeType: 'application/json', parents: [await dir(s, ALL, 'shared')], appProperties: { planner: 'vault-key', vault: h.id, rev: String(h.rev), at: h.at } }, JSON.stringify(h));
      if ((await meta(pend))?.trashed) { delete s.vault.key; keep(s); throw new Moved(); }
    }
    // An old key file would still open with an old passphrase, so it's deleted for good.
    for (const f of mine) if (+f.appProperties.rev < h.rev || f.appProperties.at < h.at) await erase(f.id);
  }
  const there = new Map(); let fresh = false;
  for (const f of await list('vault')) if (f.appProperties.vault === h.id) {
    if (locker.isGone(f.appProperties.item)) await erase(f.id); else if (!there.has(f.appProperties.item)) there.set(f.appProperties.item, f);
  }
  for (const [id, f] of there) {
    if (!locker.info(id)) fresh = await locker.receive(id, await call(`${API}/files/${encodeURIComponent(f.id)}?alt=media`, { bytes: true }), f.appProperties.shoot, f.appProperties.part) || fresh;
    if (!s.vault[id]?.ok) { s.vault[id] = { file: f.id, ok: true }; keep(s); }
  }
  for (const id of locker.ids()) {
    if (there.has(id)) continue;
    const was = s.vault[id], i = locker.info(id);
    // It was in Drive before and now it isn't. Another device may have deleted it, which only the unlocked records can tell.
    if (was?.ok && (!locker.isOpen() || locker.isStale())) { if (locker.isOpen()) again = true; continue; }
    const file = was?.file && !was.ok ? was.file : await newId();
    s.vault[id] = { file }; keep(s);
    await sendBytes({ id: file, name: `locked-${id.slice(0, 8)}.bin`, mimeType: 'application/octet-stream', parents: [await dir(s, i.part === 'shared' ? ALL : i.shoot, i.part)], appProperties: { planner: 'vault', item: id, vault: h.id, shoot: i.shoot, part: i.part } }, await locker.raw(id));
    s.vault[id] = { file, ok: true }; keep(s);
  }
  for (const id of Object.keys(s.vault)) if (id !== 'key' && !locker.info(id)) { delete s.vault[id]; keep(s); }
  if (fresh) applied('records');
  return [...there.values()];
}
const erase = id => call(`${API}/files/${encodeURIComponent(id)}`, { method: 'DELETE', maybe: true });
function sendBytes(about, data) {
  const edge = 'planner' + uid();
  return call(`${UP}/files?uploadType=multipart&fields=id`, { method: 'POST', exists: true, wait: 120000, headers: { 'Content-Type': `multipart/related; boundary=${edge}` }, body: new Blob([`--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n--${edge}\r\nContent-Type: ${about.mimeType}\r\n\r\n`, data, `\r\n--${edge}--`]) });
}

async function pass() {
  let s = link();
  if (!token()) await renewed();
  if (checked !== token()) {
    const u = (await call(`${API}/about?fields=user(permissionId,emailAddress)`)).user;
    if (s.account && s.account !== u.permissionId) {
      if (!await ask({ title: 'Use this Google account instead?', text: `This device was saving to ${s.email}. You signed in as ${u.emailAddress}. Switching saves a copy of every plan on this device to the new account. The old account keeps its files.`, action: 'Switch account' })) { sessionStorage.removeItem('planner-token'); await keeper.forget(); throw new SignIn(); }
      status.looked = false;
      s = { ...link(), root: null, dirs: {}, files: {}, photos: {}, vault: {} };
    }
    Object.assign(s, { account: u.permissionId, email: u.emailAddress }); keep(s);
    checked = token();
  }
  await look();
  await openDirs(s);
  await endShares();
  const found = new Map(), spare = [];
  for (const f of (await list()).sort((a, b) => (a.createdTime < b.createdTime ? -1 : 1))) {
    const id = f.appProperties.doc, b = s.files[id];
    if (!found.has(id)) found.set(id, f);
    else if (b?.file === f.id) { spare.push(found.get(id)); found.set(id, f); } else spare.push(f);
  }
  let fresh = false;
  for (const id of new Set([...found.keys(), ...local().map(d => d.id), ...Object.keys(s.files)])) {
    try { fresh = await one(s, id, found.get(id)) || fresh; }
    catch (e) { if (!(e instanceof Moved)) { if (fresh) applied(); throw e; } again = true; }
  }
  // Two devices can each save the same restored plan before they meet. Keep any difference as a copy.
  for (const f of spare) {
    const other = await read(f), mine = store.get(other.id);
    if (mine && other.kind === 'library') store.save(mergeLibrary(mine, other));
    else if (!mine || !sameDoc(mine, other)) { both(other, beside(other, DEVICE)); fresh = true; }
    await change(f.id, { trashed: true });
    again = true;
  }
  const there = new Map();
  fresh = await pictures(link(), there) || fresh;
  const locked = await records(link());
  await tidy(link(), found, there, locked);
  if (fresh) applied();
  keep(Object.assign(link(), { at: new Date().toISOString() }));
}

export function sync() {
  clearTimeout(timer);
  if (!ready || !store.kept) return;
  if (running) { again = true; return running; }
  if (!token() && !keeper.has()) return say('signin');
  if (!navigator.onLine) return say('offline');
  say('busy');
  running = (async () => {
    try {
      let left = 5;
      do { again = paused = false; await pass(); if (paused) left++; } while (again && --left);
      say('ok');
    } catch (e) {
      say(e instanceof SignIn ? 'signin' : e instanceof Offline ? 'offline' : 'error', e.message);
    } finally { running = null; }
  })();
  return running;
}
export function start(onApplied, onStatus) {
  if (!ready) return;
  applied = onApplied; watching = onStatus;
  // A code left over from the earlier hourly sign-in would say connected while videos and the lasting sign-in still need a new one.
  if (!keeper.has()) sessionStorage.removeItem('planner-token');
  photos.clipSource(getClip);
  const heard = () => { clearTimeout(timer); timer = setTimeout(sync, 3000); if (status.phase === 'ok') say('ok'); };
  store.listen(heard); locker.listen(null, heard);
  addEventListener('online', sync);
  addEventListener('offline', () => say('offline'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  sync();
}
export async function disconnect(all) {
  await keeper.forget(all);
  sessionStorage.removeItem('planner-token'); sessionStorage.removeItem('planner-account'); checked = ''; status.looked = false; store.drop('sync'); say('signin');
}
