// Records while they are unlocked. They live in memory only, and locker.js keeps the encrypted copy.
import { uid } from './ui.js';
import * as store from './store.js';
import { inUse } from './formparts.js';

export const vault = { open: false, demo: false, handed: null, records: [], me: null, inbox: null, get practice() { return this.demo; }, get form() { return store.get('library')?.form || null; }, usual: {} };
// A shoot uses the main form unless it was given its own. Once someone signs, their copy never changes.
export const formOf = doc => inUse(doc?.form || vault.form);
export const formFor = r => r.form || { ...formOf(shootOf(r)), shoot: shootName(r) };
export const now = () => new Date().toISOString();
export const when = t => t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
export const shortDate = d => { if (!d) return 'No date'; const [y, m, n] = d.split('-').map(Number); return new Date(y, m - 1, n).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).replace(',', ''); };
export const shootOf = r => store.get(r.shoot);
export const filmDate = r => shootOf(r)?.date || r.answers.date || '';
export const shootName = r => shootOf(r)?.name || r.shootName || 'Shoot';
export const folderName = r => `${r.legal || r.invitee}, ${shortDate(filmDate(r))}, ${shootName(r)}`;

export function adultOn(dob, date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(dob || '') || !/^\d{4}-\d\d-\d\d$/.test(date || '')) return false;
  return `${+dob.slice(0, 4) + 18}`.padStart(4, '0') + dob.slice(4) <= date;
}
export const idValidOn = (expiry, date) => !!expiry && !!date && expiry >= date;
// An ID check covers exactly the details that were checked. Changing any of them undoes it.
export const idFacts = r => JSON.stringify([r.legal, r.dob, r.idType, r.idIssuer, r.idNumber, r.idExpiry, r.front, r.back].map(x => x ?? ''));
export const idChecked = r => !!r.checked && r.checked.of === idFacts(r);
// The four things every performer needs. There is no way to skip one.
export function checks(r) {
  // The birth date on the ID's barcode counts too, so a wrong typed date can't pass someone who is under 18.
  const d = filmDate(r), scanned = !r.scan?.dob || adultOn(r.scan.dob, d);
  return [
    { ok: idChecked(r), text: 'Original ID checked', fix: r.checked ? 'Details changed after the check, so check it again' : r.sentAt ? 'Check the original ID' : 'Waiting for their details' },
    { ok: adultOn(r.dob, d) && scanned, text: '18 or older on the filming date', fix: !r.dob ? 'No date of birth yet' : !d ? 'Set the filming date' : adultOn(r.dob, d) ? 'The barcode on their ID says under 18' : 'Under 18 on the filming date' },
    { ok: idValidOn(r.idExpiry, d), text: 'ID valid on the filming date', fix: !r.idExpiry ? 'No ID yet' : !d ? 'Set the filming date' : 'ID expires before filming' },
    { ok: !!(r.signed && r.countersigned) && r.answers.date === d, text: 'Release signed by both of you', fix: !r.signed ? 'Needs their signature' : !r.countersigned ? 'Needs your signature' : 'The signed release is for a different filming date, so make a new version' },
  ];
}
export const forShoot = id => vault.records.filter(r => r.shoot === id && !r.off);
export function clearToFilm(doc) {
  const people = forShoot(doc.id);
  return { people, ok: !!doc.date && people.some(r => r.me) && people.every(r => checks(r).every(c => c.ok)) };
}
// A co-star's No is kept on the shot itself, by record id only, so it still blocks the shot while the records are locked.
export function applyAnswers(r) {
  const doc = shootOf(r);
  if (!doc || r.me || r.off) return;
  for (const x of doc.shots) {
    const no = r.shots[x.id] === 'no';
    x.no = (x.no || []).filter(id => id !== r.id).concat(no ? r.id : []);
    if (!no) x.without = (x.without || []).filter(id => id !== r.id);
  }
  store.save(doc);
}
export const saidNo = x => [...new Set([...(x.no || []), ...vault.records.filter(r => !r.me && r.sentAt && !r.off && r.shots[x.id] === 'no').map(r => r.id)])];
export const blocks = x => saidNo(x).filter(id => !(x.without || []).includes(id));
export function saidNoGone(r) {
  const doc = shootOf(r);
  if (!doc?.shots.some(x => x.no?.includes(r.id))) return;
  for (const x of doc.shots) for (const k of ['no', 'without']) if (x[k]) x[k] = x[k].filter(id => id !== r.id);
  store.save(doc);
}
export const whoIs = id => { const r = vault.open && vault.records.find(q => q.id === id); return r ? r.legal || r.invitee : 'a co-star'; };
export function log(r, text) { r.changed = now(); r.history.unshift({ at: r.changed, text }); }
export const keepUntil = r => { const d = new Date(r.changed); d.setFullYear(d.getFullYear() + 7); return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }); };
export function invite(doc, o) {
  const r = { id: uid(), shoot: doc.id, shootName: doc.name, legal: '', dob: '', others: '', shots: {}, files: [], version: 1, created: now(), changed: now(), history: [], ...o, answers: { date: doc.date, ...o.answers } };
  log(r, 'Invitation made');
  vault.records.push(r);
  return r;
}

// Made-up people for trying the screens.
export function seed(doc) {
  vault.demo = true;
  const line = p => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><path d="${p}" fill="none" stroke="#14161d" stroke-width="3" stroke-linecap="round"/></svg>`);
  const a = line('M20 70C50 10 70 10 60 60S90 80 110 40 130 80 160 55 200 30 270 60'), b = line('M25 40C60 90 80 10 100 55S150 90 170 35 220 70 275 45');
  const base = { producer: 'Alex Sample', place: 'Sampletown, CA', payHow: 'once', pay: 'Sample terms: one payment on the day.', takedown: 'Sample terms: taken down within 7 days of asking.' };
  const done = { where: 'only', of: true, ofMore: '@sample', face: 'Yes', tattoos: 'Yes', own: 'Yes', ownAccounts: '@sample', limits: 'Sample limit.', tag: '@sample' };
  const t = now(), y = String(+t.slice(0, 4) + 3) + '-06-30';
  const full = (o, ans) => ({ dob: '1994-03-12', idType: 'Driver license', idIssuer: 'State of Sample', idNumber: 'SAMPLE-0001', idExpiry: y, front: true, back: true, sentAt: t, signed: { image: a, at: t, initials: 'SP' }, ...o, answers: { ...base, ...done, performer: o.legal, stage: o.others, ...ans } });
  const me = invite(doc, full({ me: true, invitee: 'You', legal: 'Alex Sample', others: 'Alex Stage', countersigned: { image: a, at: t, initials: 'AS' }, checked: { at: t, by: 'Alex Sample', image: a } }));
  const j = invite(doc, full({ invitee: 'Jordan', legal: 'Jordan Example', others: 'Jo Stage, Jordie', dob: '1997-08-21', idNumber: 'SAMPLE-0002' }, { payHow: 'once', pay: 'Sample terms: one payment within a week.' }));
  j.email = 'jordan@example.com';
  j.drafts = { payHow: 'once', pay: base.pay, takedown: base.takedown };
  if (doc.shots[1]) j.shots[doc.shots[1].id] = 'talk';
  const old = invite({ id: 'earlier', name: 'Earlier sample shoot', date: '2026-11-14' }, full({ invitee: 'Casey', legal: 'Casey Placeholder', others: 'Cass Stage', dob: '1990-01-05', idNumber: 'SAMPLE-0003', countersigned: { image: b, at: t, initials: 'AS' }, checked: { at: t, by: 'Alex Sample', image: b }, files: [{ name: 'earlier-sample-clip.mov', hash: 'a3f1c09e…77d2', links: 'https://example.com/post/1' }] }));
  for (const r of [me, old]) r.checked.of = idFacts(r);
  for (const r of [me, j, old]) log(r, 'Details, ID and signed release received');
  for (const r of [me, old]) { log(r, 'Original ID checked by Alex Sample'); log(r, 'Release version 1 signed by both and locked'); }
  vault.me = 'Alex Sample';
}
