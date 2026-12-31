// Records while they are unlocked. They live in memory only, and locker.js keeps the encrypted copy.
import { uid, listText, safeUrl, today } from './ui.js';
import * as store from './store.js';
import { inUse, wantsExtra } from './formparts.js';
import { usIssuer } from './idcard.js';

export const vault = { open: false, demo: false, handed: null, records: [], me: null, inbox: null, get practice() { return this.demo; }, get form() { return store.get('library')?.form || null; }, usual: {} };
// A shoot uses the main form unless it was given its own. Once someone signs, their copy never changes.
export const formOf = doc => inUse(doc?.form || vault.form);
export function formFor(r) {
  if (r.form) return r.form;
  const f = { ...formOf(shootOf(r)), shoot: shootName(r) };
  if (r.me) delete f.extra; // The site's own form is for the people you film with, so you don't sign it yourself.
  return f;
}
// What the site's own form says about this person. It's copied when they sign, so later edits can't change what was signed.
export const extraFacts = r => ({ creator: (r.answers.creator || r.answers.producer || '').trim(), ...Object.fromEntries(['idType', 'legal', 'dob', 'idNumber', 'idIssuer'].map(k => [k, r[k] || ''])) });
export const extraSigned = r => !!r.extra?.signed && Object.entries(extraFacts(r)).every(([k, v]) => r.extra.facts[k] === v);
// A release signed before you added that form needs it only for shoots still to come.
export function extraDue(r) {
  if (r.me) return null;
  const f = r.form && !r.form.extra && shootOf(r) && filmDate(r) >= today() ? formOf(shootOf(r)) : formFor(r);
  return wantsExtra(f, r.answers) ? f.extra : null;
}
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
export const usId = r => !!usIssuer(r.idIssuer);
// The answers a co-star can give, as they are shown, signed and printed.
export const SAID = { ok: 'OK with me', talk: 'Talk first', no: 'No' };
export const shotFacts = doc => (doc?.shots || []).map(x => ({ id: x.id, name: (x.name || '').trim(), what: (x.what || '').trim() }));
// Shots a co-star hasn't settled: they want to talk, never answered, or the shot changed after they signed. A No is settled, and so is a shot planned without them.
// Releases signed before shot answers were part of them have no list to compare with, so for those only the answers count.
export function unsettled(r) {
  if (r.me) return [];
  const doc = shootOf(r), now = shotFacts(doc);
  return now.flatMap((x, i) => {
    const said = r.shots[x.id], was = r.shown?.find(q => q.id === x.id);
    if (said === 'no' || doc.shots[i].without?.includes(r.id)) return [];
    const why = said === 'talk' ? 'talk' : said !== 'ok' ? 'none' : r.shown && (!was || was.name !== x.name || was.what !== x.what) ? 'changed' : '';
    return why ? [{ id: x.id, n: i + 1, why }] : [];
  });
}
const shotFix = r => {
  if (!r.sentAt) return 'Waiting for their answers';
  const left = unsettled(r), say = (why, one, many) => { const n = left.filter(x => x.why === why).map(x => String(x.n)); return n.length && (n.length > 1 ? many : one).replace('#', listText(n)); };
  return [say('talk', 'They want to talk about shot #', 'They want to talk about shots #'), say('none', 'No answer yet for shot #', 'No answer yet for shots #'), say('changed', 'Shot # changed after they signed', 'Shots # changed after they signed')].filter(Boolean).join('. ');
};
// What every performer needs. There is no way to skip one.
export function checks(r) {
  // The birth date on the ID's barcode counts too, so a wrong typed date can't pass someone who is under 18.
  const d = filmDate(r), scanned = !r.scan?.dob || adultOn(r.scan.dob, d), extra = extraDue(r);
  return [
    { ok: idChecked(r), text: 'Original ID checked', fix: r.checked ? 'Details changed after the check, so check it again' : r.sentAt ? 'Check the original ID' : 'Waiting for their details' },
    { ok: adultOn(r.dob, d) && scanned, text: '18 or older on the filming date', fix: !r.dob ? 'No date of birth yet' : !d ? 'Set the filming date' : adultOn(r.dob, d) ? 'The barcode on their ID says under 18' : 'Under 18 on the filming date' },
    { ok: idValidOn(r.idExpiry, d), text: 'ID valid on the filming date', fix: !r.idExpiry ? 'No ID yet' : !d ? 'Set the filming date' : 'ID expires before filming' },
    { ok: !!(r.signed && r.countersigned) && r.answers.date === d, text: 'Release signed by both of you', fix: !r.signed ? 'Needs their signature' : !r.countersigned ? 'Needs your signature' : 'The signed release is for a different filming date, so make a new version' },
    ...(extra ? [{ ok: extraSigned(r), text: `${extra.name} signed`, fix: r.signed ? 'Start a new version so they can sign it' : 'Needs their signature' }] : []),
    ...(r.me || !shootOf(r) ? [] : [{ ok: !!r.sentAt && !unsettled(r).length, text: 'Every shot has an OK or a No', fix: shotFix(r) }]),
  ];
}
export const forShoot = id => vault.records.filter(r => r.shoot === id && !r.off);
export function clearToFilm(doc) {
  const people = forShoot(doc.id);
  const papers = !!doc.date && people.some(r => r.me) && people.every(r => checks(r).every(c => c.ok)), shared = people.some(r => !r.me);
  return { people, papers, shared, ok: papers && (!shared || people.every(r => agreed(r, doc))) };
}
// With a co-star, each person also confirms just before filming. That only counts on the filming date, or in the small hours after it.
export function onTheDay(doc, t = Date.now()) {
  if (!/^\d{4}-\d\d-\d\d$/.test(doc?.date || '')) return false;
  const [y, m, d] = doc.date.split('-').map(Number);
  return t >= new Date(y, m - 1, d).getTime() && t < new Date(y, m - 1, d + 1, 6).getTime();
}
export const agreed = (r, doc) => !!r.before?.ok && r.before.version === r.version && onTheDay(doc, Date.parse(r.before.at));
// The site with its own rules for co-stars, by the name your release form gives it. The name isn't in this code.
const fieldsIn = function* (fields) { for (const f of fields || []) { yield f; for (const o of f.options || []) yield* fieldsIn(o.fields); } };
export const ownStep = r => { for (const p of formFor(r).parts) for (const i of p.items) for (const f of fieldsIn(i.fields)) if (f.id === 'of' && f.type === 'tick') return f.label; return ''; };
const onIt = (r, links) => { const name = ownStep(r).toLowerCase().replace(/[^a-z0-9]/g, ''); return !name || links.some(u => new URL(u).hostname.replace(/[^a-z0-9]/g, '').includes(name)); };
// What a video still needs before it counts as posted.
export function toPost(r, f) {
  const links = (f.links || '').split(/\s+/).filter(safeUrl);
  return [!(r.signed && r.countersigned) && 'a release signed by both of you', r.after?.ok === false ? 'their OK, because they said no after filming' : r.before?.ok && !r.after && 'the check after filming',
    !(f.saved && r.copyAt?.trim()) && 'a saved copy', !links.length && 'a post link', !r.me && links.length > 0 && onIt(r, links) && !f.tagged && `the ${ownStep(r) || 'site’s own'} step for co-stars`].filter(Boolean);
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
// Seven years from the last change, and five years from the day the work stops. The later one is the one to go by.
const yearsOn = (t, n) => { const d = new Date(t); d.setFullYear(d.getFullYear() + n); return d; }, inWords = d => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const seven = r => yearsOn(r.changed, 7), five = () => /^\d{4}-\d\d-\d\d$/.test(vault.usual.stopped || '') ? yearsOn(vault.usual.stopped + 'T12:00', 5) : null;
export const keepUntil = r => inWords(five() > seven(r) ? five() : seven(r));
export const keepDates = r => `Seven years from the last change is ${inWords(seven(r))}. ${five() ? `Five years from the day you stopped is ${inWords(five())}. Keep it until the later one.` : 'If you stop making content, also keep it for five years from the day you stop.'}`;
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
  const full = (o, ans) => ({ dob: '1994-03-12', idType: 'Driver license', idIssuer: 'Colorado', idNumber: 'SAMPLE-0001', idExpiry: y, front: true, back: true, sentAt: t, signed: { image: a, at: t, initials: 'SP' }, ...o, answers: { ...base, ...done, performer: o.legal, stage: o.others, ...ans } });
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
