// The producer's side of invitation links: making one, sharing it, turning it off, and collecting what comes back.
import { h, toast, ask, listText } from './ui.js';
import * as locker from './locker.js';
import * as drive from './drive.js';
import { sha256 } from './crypt.js';
import { vault, shootOf, shootName, formFor, shortDate, applyAnswers, log, now, shotFacts } from './records.js';
import { signedHash } from './release.js';
import { allFields } from './form.js';
import { talk, keysOf, lockInvite, newKeys, openWith, readBundle, code, Offline } from './post.js';
import { random, hex } from './crypt.js';
import { frame } from './edit.js';
import { draw, redraw } from './photos.js';
import { readBarcode } from './idcard.js';

const live = new Map(); // What the inbox last said about each person's link.
const find = id => vault.records.find(x => x.id === id);
export const linked = r => !!r.link && !r.link.got;
const url = l => `${location.origin}/#/i/${l.id}.${l.secret}`;
const until = l => new Date(l.until).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

// Only this vault can make links. Its code is kept with the locked records, so your other devices have it too.
async function claim() {
  if (vault.inbox?.ok) return vault.inbox.code;
  vault.inbox ||= { code: code() }; await locker.sweep(); // Kept first, so a lost answer can't lose the code.
  try { await talk('POST', '/claim', vault.inbox.code); } catch (e) {
    if (e.status === 409) { vault.inbox = null; throw new Error('Another set of records already uses this inbox. If you set up links on another device, connect Google Drive on both, then try again.'); }
    throw e;
  }
  vault.inbox = { ...vault.inbox, ok: true }; await locker.sweep();
  return vault.inbox.code;
}
async function make(rid) {
  const mine = await claim();
  let r = find(rid);
  const doc = shootOf(r), form = structuredClone(r.form || { ...formFor(r), shoot: doc.name }), mineToo = allFields({ parts: [{ items: form.parts.flatMap(p => p.items).map(i => ({ fields: (i.fields || []).filter(f => f.by === 'producer' || f.by === 'draft') })) }] });
  const keep = new Set(['producer', 'place', 'creator', ...mineToo.flatMap(f => [f.id, f.id + 'More'])]);
  const sent = { v: form.extra ? 3 : 2, form, shots: shotFacts(doc), answers: { ...Object.fromEntries(Object.entries(r.answers).filter(([k]) => keep.has(k))), date: doc.date } };
  const id = hex(random(16)), secret = code(), read = code(), keys = await keysOf(id, secret), pair = await newKeys();
  const box = await lockInvite(keys.box, id, { v: 1, lock: pair.lock, invitee: r.invitee, shoot: doc.name, version: r.version, ...sent });
  const hash = t => sha256(new TextEncoder().encode(t));
  const { until } = await talk('PUT', '/i/' + id, mine, new TextEncoder().encode(JSON.stringify({ send: await hash(keys.send), read: await hash(read), box })));
  r = find(rid);
  if (!r) throw new Error('Your records locked before the link was ready. Unlock them and try again.');
  r.link = { id, secret, read, ...pair, until, sent }; r.answers.date = doc.date; log(r, 'Link made'); await locker.sweep();
  live.set(rid, { state: 'open' });
}
// Returns false when they had already sent something, which is then collected instead.
export async function turnOff(r) {
  const rid = r.id, l = r.link;
  if (!l || l.got) return true;
  try { await talk('POST', `/i/${l.id}/cancel`, l.read); } catch (e) { 
    if (e.status !== 409 && e.status !== 404) throw e;
    if (e.status === 409) {
      await busy; await check(true);
      if (find(rid)?.link?.id !== l.id || find(rid).link.got) { toast('They had already sent it, so it was collected.'); return false; }
      if (!live.get(rid)?.problem) throw new Offline();
      await talk('DELETE', '/i/' + l.id, l.read); // What came back can't be used, so it is thrown away.
    }
  }
  r = find(rid); if (r?.link?.id === l.id) { r.link = null; log(r, 'Link turned off'); await locker.sweep(); }
  live.delete(rid);
  return true;
}

let last = 0, busy = null, show = () => {};
// Looks for answers whenever records are open. Nothing leaves the inbox until it is safely saved here.
export function check(sure) {
  if (vault.demo || !vault.open || vault.handed || !navigator.onLine || !vault.records.some(r => r.link)) return busy || Promise.resolve();
  if (busy) return busy;
  if (!sure && Date.now() - last < 20e3) return Promise.resolve();
  last = Date.now();
  return busy = (async () => {
    let any = false;
    for (const { id, link } of vault.records.filter(r => r.link).map(r => ({ id: r.id, link: r.link }))) {
      const was = JSON.stringify(live.get(id));
      try { live.set(id, await one(id, link)); } catch (e) { if (e instanceof Offline) break; if (!vault.open || vault.handed) break; live.set(id, { ...live.get(id), problem: e.message }); }
      any ||= was !== JSON.stringify(live.get(id));
    }
    if (any && vault.open) show();
  })().finally(() => { busy = null; });
}
async function one(rid, l) {
  let s;
  try { s = await talk('GET', '/i/' + l.id, l.read); } catch (e) { if (e.status !== 404) throw e; s = { state: 'missing' }; }
  if (s.state === 'sent' && !l.got) await collect(rid, l, s);
  const r = find(rid);
  if (!r || r.link?.id !== l.id) return s;
  if (r.link.got || r.sentAt) {
    if (s.state === 'sent') {
      if (drive.linked() && !(drive.status.phase === 'ok' && !drive.waiting())) return { state: 'saving' }; // It waits for the copy in Drive.
      await talk('DELETE', '/i/' + l.id, l.read);
    }
    const x = find(rid); if (x?.link?.id === l.id) { x.link = null; await locker.sweep(); }
    return { state: 'collected' };
  }
  return { state: s.state };
}
const shownIn = l => l.sent.v >= 2 ? structuredClone(l.sent.shots) : null;
async function collect(rid, l, s) {
  const list = []; let size = 0;
  for (let n = 0; n < s.count; n++) { const b = await talk('GET', `/i/${l.id}/part/${n}`, l.read); list.push(b); size += b.length; }
  const all = new Uint8Array(size); let at = 0; for (const b of list) { all.set(b, at); at += b.length; }
  if (await sha256(all) !== s.digest) throw new Error('What they sent arrived damaged, so it wasn’t used. Turn this link off and send a new one.');
  let v;
  try {
    v = readBundle(await openWith(l.open, l.lock, l.id, all), l.sent);
    const r = find(rid);
    if (v.signed.hash !== await signedHash({ version: r.version, form: l.sent.form, answers: v.answers, shots: v.shots, shown: shownIn(l), extra: v.extra })) throw new Error('the signature belongs to a different release');
  } catch (e) { throw new Error(`What they sent can’t be used, because ${e.name === 'OperationError' ? 'it was locked for someone else' : e.message}. Turn this link off and send a new one.`); }
  // The barcode is read again here, so a match never rests on what their phone said.
  try { v.scan = await readBarcode((await redraw(await draw(new Blob([v.back], { type: 'image/jpeg' })), 2600, .9)).canvas); } catch { v.scan = null; }
  const made = [];
  try {
    const shoot = find(rid).shoot;
    for (const b of [v.front, v.back]) made.push(await locker.addPhoto(b, shoot));
    const r = find(rid);
    if (!r || r.link?.id !== l.id || r.sentAt || vault.handed) throw new Offline();
    const old = [r.front, r.back];
    Object.assign(r, v.person, { scan: v.scan, answers: v.answers, shots: v.shots, shown: shownIn(l), form: l.sent.form, signed: v.signed, extra: v.extra, sentAt: v.signed.at, front: made[0], back: made[1] });
    r.link = { id: l.id, read: l.read, until: l.until, got: now() }; // The link's keys have done their job.
    log(r, 'Details, ID and signed release received through their link');
    made.length = 0; applyAnswers(r); await locker.sweep();
    for (const id of old) if (typeof id === 'string') await locker.dropPhoto(id);
    toast(`${r.legal} sent their release and ID.`);
  } finally { for (const id of made) await locker.dropPhoto(id); }
}
export function start(render) {
  show = render;
  addEventListener('online', () => check(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(() => { if (!document.hidden) check(); }, 30e3);
}

const stale = r => { const d = shootOf(r), key = x => JSON.stringify([x.id, (x.name || '').trim(), r.link.sent.v >= 2 ? x.what : '']); return linked(r) && d && (d.date !== r.link.sent.answers.date || shotFacts(d).map(key).join() !== r.link.sent.shots.map(key).join()); };
// Names alone say little about what someone is agreeing to.
export function bareShots(doc) {
  const n = shotFacts(doc).map((x, i) => !x.what && String(i + 1)).filter(Boolean);
  return n.length > 0 && h('p', { class: 'care' }, `${n.length > 1 ? 'Shots' : 'Shot'} ${listText(n)} ${n.length > 1 ? 'don’t' : 'doesn’t'} say what happens yet. Your co-star’s answers become part of the signed release, so describe each shot first. `, h('a', { href: `#/plan/${doc.id}/shots` }, 'Open the shots'));
}
export function linkLine(r) {
  if (!r.link) return '';
  const s = live.get(r.id) || {};
  if (s.problem) return 'Something is wrong with their link.';
  if (r.link.got) return '';
  if (['expired', 'lost', 'missing'].includes(s.state) || Date.now() > r.link.until && s.state !== 'sent') return 'Their link has expired.';
  if (stale(r)) return 'You changed the shoot after sending their link.';
  return `Link sent. It works until ${until(r.link)}.`;
}
export function linkPage(id, render, handOver) {
  const r = find(id), doc = r && shootOf(r);
  if (!r || r.me || r.sentAt || !vault.open) return null;
  const s = live.get(id) || {}, l = r.link, over = l && (['expired', 'lost', 'missing', 'canceled'].includes(s.state) || Date.now() > l.until), work = (name, f) => async e => { const b = e.currentTarget; b.disabled = true; b.textContent = name; try { await f(); } catch (x) { toast(x.message); } render(); };
  const create = work('Making the link', async () => { if (l) { if (!await turnOff(r)) return; } await make(id); });
  const text = `Hi ${r.invitee}, this is your private link for our shoot. Please open it yourself. It works once, until ${l && until(l)}.`;
  const hand = h('section', { class: 'task' }, h('h2', null, 'Or use this device'), h('p', { class: 'sub' }, `Hand it to ${r.invitee} to fill in here. Your other records lock, and you need your passphrase to get back in.`), h('button', { class: 'quiet', onclick: async () => { try { if (!l || (await ask({ title: 'Turn off their link?', text: 'They can’t use the link after you hand them this device.', action: 'Turn off and hand over' }) && await turnOff(r))) handOver(find(id)); else render(); } catch (e) { toast(e.message); } } }, 'Hand over'));
  if (!doc) return null;
  return frame(`Invite ${r.invitee}`, `#/plan/${doc.id}/at/clear`, [
    h('p', { class: 'sub' }, `For ${shootName(r)}, ${doc.date ? shortDate(doc.date) : 'no date set yet'}.`),
    s.problem && h('p', { class: 'care' }, s.problem),
    l && !over && stale(r) && h('p', { class: 'care' }, 'You changed the date or shots after sending this link. They would see and sign the old ones, so send a new link.'),
    l && over && h('p', { class: 'care' }, s.state === 'lost' ? 'They sent their release, but it waited 30 days without being collected, so the inbox deleted it. Send a new link.' : 'This link has expired. Send a new one.'),
    l && !over && !stale(r) && !(l.sent.v >= 2) && h('p', { class: 'care' }, 'This link was made before shot answers became part of the signed release. It still works. Make a new link if you want their answers in it.', h('button', { class: 'quiet', onclick: create }, 'Make a new link')),
    (!l || over) && bareShots(doc),
    !l || over ? h('section', { class: 'task' }, h('h2', null, 'Send a link'), h('p', { class: 'sub' }, `${r.invitee} opens it on their own phone, reads the release and shot list, signs, and photographs their ID. It works once and lasts 14 days.`),
      doc.date ? h('button', { class: 'main', onclick: create }, l ? 'Make a new link' : 'Make their link') : h('p', { class: 'care' }, 'Set the filming date first, because the release needs it. ', h('a', { href: `#/plan/${doc.id}/details` }, 'Set the date')))
      : h('section', { class: 'task' }, h('h2', null, 'Their link is ready'), h('p', { class: 'sub' }, `Send it only to ${r.invitee}. Anyone who has it can read the release and sign as them. It works once, until ${until(l)}.`),
        h('input', { class: 'linktext', readonly: true, value: url(l), 'aria-label': 'Private link', onfocus: e => e.target.select() }),
        h('div', { class: 'row' }, navigator.share && h('button', { class: 'main', onclick: () => navigator.share({ text, url: url(l) }).catch(() => {}) }, 'Share link'), h('button', { class: navigator.share ? 'quiet' : 'main', onclick: async () => { try { await navigator.clipboard.writeText(url(l)); toast('Link copied'); } catch { app.querySelector('.linktext')?.select(); toast('Press and hold the link to copy it.'); } } }, 'Copy link')),
        h('p', { class: 'sub' }, 'When they finish, their record fills in here the next time your records are open. It is deleted from the online inbox after that. Uncollected answers are deleted after 30 days.'),
        h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: work('Checking', () => check(true)) }, 'Check now'), stale(r) && h('button', { class: 'main', onclick: create }, 'Make a new link'), h('button', { class: 'danger', onclick: async e => { const w = work('Turning off', () => turnOff(r)), ev = { currentTarget: e.currentTarget }; if (await ask({ title: 'Turn off this link?', text: 'It stops working right away. You can make a new one after.', action: 'Turn off', danger: true })) w(ev); } }, 'Turn off link'))),
    hand]);
}
const app = document.getElementById('app');
