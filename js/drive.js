// Keeps plans in step with Google Drive. One file per plan. Nothing newer is ever replaced without keeping both versions.
import { GOOGLE_CLIENT_ID } from './config.js';
import * as store from './store.js';
import { uid, toast, ask } from './ui.js';
import * as photos from './photos.js';
import { packDoc, unpackDoc, sameDoc, mergeLibrary } from './model.js';

const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
const META = 'id,trashed,createdTime,headRevisionId,appProperties';
export const ready = !!GOOGLE_CLIENT_ID;
export const status = { phase: 'signin', text: '' };
let running = null, again = false, timer, applied = () => {}, watching = () => {}, checked = '';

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
export const waiting = () => { const s = link(); return local().filter(d => s.files[d.id]?.rev !== d.rev).length + Object.keys(s.files).filter(id => !store.get(id)).length + [...wanted()].filter(id => photos.held(id) && !s.photos?.[id]?.ok).length; };
const say = (phase, text = '') => { status.phase = phase; status.text = text; watching(); };

async function call(url, o = {}) {
  for (let go = 0; ; go++) {
    const t = token();
    if (!t) throw new SignIn();
    let r;
    try { r = await fetch(url, { ...o, headers: { ...o.headers, Authorization: 'Bearer ' + t }, signal: AbortSignal.timeout(45000), cache: 'no-store' }); }
    catch { throw new Offline(); }
    if (r.ok) return o.bytes ? r.arrayBuffer() : o.raw ? r.text() : r.status === 204 ? null : r.json();
    if (r.status === 401) { sessionStorage.removeItem('planner-token'); throw new SignIn(); }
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
    const id = b?.pending || await newId(), root = await folder(s);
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
const wanted = () => photos.usedIn([...store.all('shoot'), ...store.all('template')]);
async function pictures(s) {
  const need = wanted(), there = new Map((await list('photo')).map(f => [f.appProperties.photo, f]));
  let fresh = false;
  for (const id of need) {
    const f = there.get(id), mine = photos.held(id), was = (s.photos ||= {})[id];
    if (f && !mine) { try { await photos.put(id, await call(`${API}/files/${encodeURIComponent(f.id)}?alt=media`, { bytes: true })); fresh = true; } catch (e) { if (e instanceof Offline || e instanceof SignIn) throw e; } }
    if (!f && mine) {
      const file = was?.file && (await meta(was.file))?.trashed !== true ? was.file : await newId();
      s.photos[id] = { file }; keep(s);
      const edge = 'planner' + uid(), about = { id: file, name: `ref-${id.slice(0, 8)}.jpg`, mimeType: 'image/jpeg', parents: [await folder(s)], appProperties: { planner: 'photo', photo: id } };
      const body = new Blob([`--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n--${edge}\r\nContent-Type: image/jpeg\r\n\r\n`, await photos.read(id), `\r\n--${edge}--`]);
      await call(`${UP}/files?uploadType=multipart&fields=id`, { method: 'POST', exists: true, headers: { 'Content-Type': `multipart/related; boundary=${edge}` }, body });
    }
    if ((f || mine) && !s.photos[id]?.ok) { s.photos[id] = { file: f?.id || s.photos[id].file, ok: true }; keep(s); }
  }
  // Photos no plan uses go to Drive's trash after a day. Drive keeps them there for 30 days.
  if (!waiting()) for (const [id, f] of there) if (!wanted().has(id) && Date.parse(f.createdTime) < Date.now() - 864e5) { await change(f.id, { trashed: true }); delete s.photos?.[id]; keep(s); }
  return fresh;
}

async function pass() {
  let s = link();
  if (checked !== token()) {
    const u = (await call(`${API}/about?fields=user(permissionId,emailAddress)`)).user;
    if (s.account && s.account !== u.permissionId) {
      if (!await ask({ title: 'Use this Google account instead?', text: `This device was saving to ${s.email}. You signed in as ${u.emailAddress}. Switching saves a copy of every plan on this device to the new account. The old account keeps its files.`, action: 'Switch account' })) { sessionStorage.removeItem('planner-token'); throw new SignIn(); }
      s = { ...link(), root: null, files: {}, photos: {} };
    }
    Object.assign(s, { account: u.permissionId, email: u.emailAddress }); keep(s);
    checked = token();
  }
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
  fresh = await pictures(link()) || fresh;
  if (fresh) applied();
  keep(Object.assign(link(), { at: new Date().toISOString() }));
}

export function sync() {
  clearTimeout(timer);
  if (!ready || !store.kept) return;
  if (running) { again = true; return running; }
  if (!token()) return say('signin');
  if (!navigator.onLine) return say('offline');
  say('busy');
  running = (async () => {
    try {
      let left = 5;
      do { again = false; await pass(); } while (again && --left);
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
  store.listen(() => { clearTimeout(timer); timer = setTimeout(sync, 3000); if (status.phase === 'ok') say('ok'); });
  addEventListener('online', sync);
  addEventListener('offline', () => say('offline'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  sync();
}
export function disconnect() { sessionStorage.removeItem('planner-token'); sessionStorage.removeItem('planner-account'); checked = ''; store.drop('sync'); say('signin'); }
