// A co-star's own phone, opened from their link. It never touches the vault, plans or Google Drive.
import { h, uid, toast, saveFile } from './ui.js';
import { joinPage, at, LAST } from './join.js';
import { releasePdf, pdfName } from './release.js';
import { seal, unseal, utf8, text, sha256 } from './crypt.js';
import { talk, keysOf, openInvite, lockTo, bundle, readBundle, LINK, STEP, MOST, Offline } from './post.js';

let app, id, secret, keys, inv, r, phase = 'loading', note = '', sent = 0, digest = '', pack = null, running = false;
const pics = new Map(), urls = new Map();

// A half-finished form stays on the phone, locked with a key from the link, so closing the page loses nothing.
let db;
const req = q => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const openDb = async () => { const o = indexedDB.open('planner-guest', 1); o.onupgradeneeded = () => { o.result.createObjectStore('kept'); }; db = await req(o); };
const box = way => db.transaction('kept', way).objectStore('kept');
const lock = (name, data) => seal(keys.draft, data, `draft|${id}|${name}`), unlock = (name, data) => unseal(keys.draft, new Uint8Array(data), `draft|${id}|${name}`);
async function store(name, data) { if (db) try { const v = { at: Date.now(), data: (await lock(name, data)).buffer }; await req(box('readwrite').put(v, `${id}/${name}`)); } catch { toast('This browser can’t keep a draft, so finish without closing the page.'); db = null; } }
async function load(name) { try { const v = db && await req(box('readonly').get(`${id}/${name}`)); return v ? await unlock(name, v.data) : null; } catch { return null; } }
async function clear() { if (db) try { const s = box('readwrite'); for (const k of await req(s.getAllKeys())) if (k.startsWith(id + '/')) s.delete(k); } catch { /* Nothing to clear. */ } }
// Drafts from old links go after 45 days.
async function clearOld() { const s = box('readwrite'), names = await req(s.getAllKeys()), all = await req(s.getAll()); names.forEach((k, i) => { if (Date.now() - all[i].at > 45 * 864e5) s.delete(k); }); }
let line = Promise.resolve();
const save = () => (line = line.then(() => phase === 'fill' && r && store('draft', utf8(JSON.stringify({ r, step: at.get(id) || 0 })))));
let soon;
const later = () => { clearTimeout(soon); soon = setTimeout(save, 500); };

const away = {
  get r() { return r; }, get doc() { return { date: inv.answers.date, shots: inv.shots, plain: inv.v === 1 }; }, get until() { const d = new Date(inv.until); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; },
  add: async jpeg => { const p = uid(); pics.set(p, new Uint8Array(jpeg)); await store(p, pics.get(p)); return p; },
  drop: async p => { pics.delete(p); URL.revokeObjectURL(urls.get(p)); urls.delete(p); if (db) try { await req(box('readwrite').delete(`${id}/${p}`)); } catch { /* It goes when the form is sent. */ } },
  photo: async p => { if (!pics.has(p)) { const b = await load(p); if (!b) return null; pics.set(p, b); } if (!urls.has(p)) urls.set(p, URL.createObjectURL(new Blob([pics.get(p)], { type: 'image/jpeg' }))); return urls.get(p); },
  save,
  finish
};
async function finish() {
  const undo = m => { r.signed = r.shown = null; r.form = inv.form; r.sentAt = null; toast(m); };
  try {
    for (const k of ['front', 'back']) if (!await away.photo(r[k])) { r[k] = null; at.set(id, 4); undo('An ID photo is missing. Take it again.'); return render(); }
    const b = bundle(r, pics.get(r.front), pics.get(r.back));
    try { readBundle(b, inv); } catch (e) { return undo(`This can’t be sent yet: ${e.message}. Go back and check your answers.`); }
    pack = await lockTo(inv.lock, id, b);
    if (pack.length > STEP * MOST) return undo('Your ID photos are too large to send. Take them again.');
    digest = await sha256(pack);
  } catch { return undo('This browser couldn’t lock your answers. Try again, or open the link in Safari or Chrome.'); }
  phase = 'sending'; await line; await store('draft', utf8(JSON.stringify({ r, digest }))); await store('pack', pack);
  await send();
}
async function send() {
  if (running) return;
  running = true; note = ''; render();
  try {
    for (let go = 0; ; go++) {
      const now = await talk('GET', '/i/' + id, keys.send), count = Math.ceil(pack.length / STEP);
      if (now.state !== 'open') { if (['sent', 'done'].includes(now.state) && now.digest === digest) break; phase = 'gone'; note = now.state; await clear(); return; }
      const have = now.digest === digest ? now.have : [];
      for (let n = 0; n < count; n++) { sent = n / count; tell(); if (!have.includes(n)) await talk('PUT', `/i/${id}/part/${digest}/${n}`, keys.send, pack.slice(n * STEP, (n + 1) * STEP)); }
      try { await talk('POST', `/i/${id}/send/${digest}/${count}`, keys.send); break; } catch (e) { if (![409, 410].includes(e.status) || go > 1) throw e; }
    }
    phase = 'sent'; pack = null; await clear();
    history.replaceState(null, '', '#/i/' + id); // The page can't be opened again from this phone's history.
  } catch (e) { note = e.message; } finally { running = false; render(); }
}
const tell = () => { const p = app.querySelector('progress'); if (p) p.value = sent; };

const page = (title, body) => [h('header', { class: 'joinhead' }, h('div', null, h('p', null, 'Invitation'))), h('main', { class: 'band form join' }, h('h1', null, title), body)];
const GONE = {
  sent: ['This link has been used', 'The release and ID were already sent. If that wasn’t you, tell the person who sent you the link.'],
  canceled: ['This link was turned off', 'The person who sent it turned it off. Ask them for a new one.'],
  expired: ['This link has expired', 'Ask the person who sent it for a new one.'],
  bad: ['This link isn’t complete', 'Open it again from the message you got, and check that the whole link was copied.']
};
GONE.done = GONE.lost = GONE.sent;
function view() {
  if (phase === 'loading') return page('Opening your invitation', h('p', { role: 'status' }, 'This only takes a moment.'));
  if (phase === 'offline') return page('Your invitation can’t be opened yet', [h('p', { class: 'care' }, note), h('div', { class: 'row' }, h('button', { class: 'main', onclick: begin }, 'Try again'))]);
  if (phase === 'gone') { const [t, p] = GONE[note] || GONE.bad; return page(t, h('p', null, p)); }
  if (phase === 'fill') return joinPage(id, render, away);
  const copy = h('button', { class: phase === 'sent' ? 'main' : 'quiet', onclick: async () => { try { await saveFile(pdfName(r, r.version, 'release'), await releasePdf(r)); } catch (e) { toast(e.message); } } }, 'Save my copy');
  if (phase === 'sending') return page(note ? 'Signed, but not sent yet' : 'Sending', [
    note ? h('p', { class: 'care', role: 'alert' }, note) : h('div', { role: 'status' }, h('p', null, 'Your release and ID are on their way. Keep this page open.'), h('progress', { max: 1, value: sent, 'aria-label': 'Sent so far' })),
    note && h('p', null, 'Everything is saved on this phone, locked. You can also close this page and open the link again later to finish.'),
    note && h('div', { class: 'row' }, h('button', { class: 'main', onclick: send }, 'Send again'), copy)]);
  return page('All sent', [h('p', null, `Thank you, ${r.invitee}. ${r.answers.producer} will check your details and sign the release too.`),
    h('ul', { class: 'pl' }, h('li', null, 'Bring your original ID to the shoot. Filming can’t start until it has been checked.'), h('li', null, 'Save your copy now, because this page won’t open again. It has the release without the age record, and shows only your signature until the producer signs too.'), h('li', null, 'You can still change your mind about any shot. Just tell the producer.')),
    h('div', { class: 'row' }, copy)]);
}
function render() { app.replaceChildren(...view().filter(Boolean)); document.title = (app.querySelector('h1')?.textContent || 'Invitation') + ' | Shoot planner'; }

async function begin() {
  phase = 'loading'; render();
  try {
    if (!secret) { phase = 'gone'; note = 'sent'; return; }
    keys ||= await keysOf(id, secret);
    let had = await load('draft'); had = had && JSON.parse(text(had));
    let now;
    try { now = await talk('GET', '/i/' + id, keys.send); } catch (e) { if (e.status === 404) { phase = 'gone'; note = 'bad'; return; } throw e; }
    if (now.state !== 'open') {
      if (had?.digest && had.digest === now.digest && ['sent', 'done'].includes(now.state)) { r = had.r; phase = 'sent'; await clear(); history.replaceState(null, '', '#/i/' + id); return; } // Sent, but the answer never got back here.
      phase = 'gone'; note = now.state; await clear(); return;
    }
    try { inv = { ...await openInvite(keys.box, id, now.box), until: now.until }; } catch { phase = 'gone'; note = 'bad'; return; }
    if (![1, 2, 3].includes(inv.v)) throw new Error('This invitation needs a newer version of the page. Close it and open the link again.');
    if (had?.digest) { pack = await load('pack'); if (pack && await sha256(pack) === had.digest) { r = had.r; digest = had.digest; phase = 'sending'; setTimeout(send); return; } had = null; }
    const old = had?.r;
    r = old || { id, shoot: 'guest', shootName: inv.shoot, invitee: inv.invitee, legal: '', dob: '', others: '', shots: {}, files: [], version: inv.version, history: [], answers: { ...inv.answers } };
    r.form = inv.form; r.version = inv.version;
    if (old) { at.set(id, Math.min(old.legal ? had.step : 0, LAST)); if (old.legal) toast('Your earlier answers are still here.'); }
    phase = 'fill';
  } catch (e) { phase = 'offline'; note = e instanceof Offline ? 'There’s no connection right now. Check it, then try again.' : e.message; } finally { render(); }
}
export async function guest(el) {
  app = el; [, id, secret] = location.hash.match(LINK) || [];
  addEventListener('hashchange', () => location.reload());
  for (const n of ['input', 'click', 'change']) addEventListener(n, later, { capture: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  addEventListener('online', () => { if (phase === 'sending' && note) send(); else if (phase === 'offline') begin(); });
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  if (!id) { phase = 'gone'; note = 'bad'; return render(); }
  render();
  try { await openDb(); await clearOld(); } catch { db = null; }
  await begin();
}
