// After the shoot: footage for co-stars. The videos live in two folders in your Google Drive, each shared with one email at a time.
import { h, field, toast, ask, listText } from './ui.js';
import * as store from './store.js';
import * as drive from './drive.js';
import { vault, forShoot, log } from './records.js';
import { frame } from './edit.js';

export const validEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v || '').trim());
const SECTIONS = [['edited', 'Edited', 'Finished videos, ready to post.'], ['raw', 'Unedited', 'Straight from the camera.']], DAYS = 30;
const signed = r => !!(r.signed && r.countersigned), day = t => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
const HELP = 'https://support.google.com/accounts/answer/27441';
let at = '', now = null, failed = null, busy = '', drafts = {}; // What Drive last said about this shoot's folders, and emails being typed.
addEventListener('hashchange', () => { if (!location.hash.startsWith('#/footage/')) { at = ''; now = failed = null; drafts = {}; } });

// Runs one job at a time and always ends by showing what Drive really has.
async function run(id, words, job, render) {
  if (busy) return false;
  busy = words; failed = null; render();
  let ok = false;
  try { const got = await job(); if (at === id && got) now = got; ok = true; }
  catch (e) { failed = e; if (drive.needsSignIn(e) || drive.isOffline(e)) now = null; else if (now) toast(e.message); } // After a lost connection only Drive knows what happened, so it's asked again.
  busy = '';
  if (at === id) render();
  return ok;
}
const load = (id, render) => run(id, 'Checking your Drive folders.', () => drive.footage(id), render);
const matches = (r, p) => drive.sameEmail(p.email, r.footage || r.email);

export function footagePage(id, render) {
  const doc = store.get(id);
  if (!doc || !vault.open || vault.handed || vault.demo) return null;
  if (at !== id) { at = id; now = failed = null; drafts = {}; queueMicrotask(() => load(id, render)); }
  const people = forShoot(id).filter(r => !r.me), known = p => people.find(r => matches(r, p)), nameOf = p => { const r = known(p); return r ? r.legal || r.invitee : p.email || 'someone without an email shown'; };
  const back = `#/plan/${id}/at/clear`, title = h('h2', null, doc.name);
  if (!now) return frame('Footage', back, [title, !failed ? h('p', { class: 'sub', role: 'status' }, 'Checking your Drive folders.')
    : drive.needsSignIn(failed) ? [h('p', null, 'Footage is shared from your Google Drive, so sign in first. You stay signed in on this device.'), h('button', { class: 'main', onclick: drive.signIn }, 'Sign in')]
      : [h('p', { role: 'status' }, failed.message || 'The planner couldn’t reach Google Drive. Check your connection, then try again to see who has access.'), h('button', { class: 'main', onclick: () => load(id, render) }, 'Try again')]], 'Your videos stay in Google Drive. The planner never opens them.');

  const section = ([key, name, text]) => { const f = now[key]; return h('section', { class: 'reel ' + key }, h('h2', null, name), h('p', { class: 'sub' }, `${text} ${f.people.length ? `Shared with ${listText(f.people.map(nameOf))}. Anything you add reaches them right away.` : 'Only you can see this folder.'}`),
    f.open && h('div', { class: 'care' }, h('b', null, 'This folder is open to more than single emails'), h('p', null, 'Someone turned on a link or shared it with a group in Google Drive. Anyone who has the link may be able to watch.'), h('button', { class: 'danger', disabled: !!busy, onclick: () => run(id, 'Turning it off.', () => drive.unshare(id, key, f.others), render).then(ok => ok && toast('Turned off')) }, 'Turn it off')),
    h('a', { class: 'btn', href: f.link, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Open the ${name} folder in Google Drive` }, 'Open in Google Drive')); };

  const give = async (r, keys, email, words) => {
    email = email.trim();
    if (!validEmail(email)) return toast('Add their full email address first.');
    if (!keys.length) return toast('Choose at least one folder.');
    const until = new Date(Date.now() + DAYS * 864e5).toISOString(), names = listText(keys.map(k => SECTIONS.find(s => s[0] === k)[1]));
    if (!await ask({ title: `${words} ${names}?`, text: `${email} can watch and download everything in ${keys.length > 1 ? 'these folders' : 'this folder'}, now and later, until ${day(until)}. ${words === 'Share' ? 'Google emails them a link. Check the address with them first, because an email can’t be taken back.' : ''}`, action: words })) return;
    let unsent = false;
    const ok = await run(id, 'Sharing.', async () => {
      let got = null;
      for (const k of keys) {
        const was = r.footage;
        r.footage = email; // Noted first, so a lost connection still shows who this address belongs to.
        const x = await drive.share(id, k, email, until).catch(e => { if (!drive.isOffline(e)) r.footage = was; throw e; });
        got = now = x.now; unsent ||= x.unsent;
        r.email = email; log(r, `${SECTIONS.find(s => s[0] === k)[1]} footage shared with ${email} until ${day(until)}`); // Kept with the locked record.
      }
      return got;
    }, render);
    if (ok) { delete drafts[r.id]; render(); toast(unsent ? 'Shared, but Google couldn’t email them. Ask them to look under Shared with me in Google Drive.' : words === 'Share' ? `Shared with ${email}` : 'Renewed'); }
  };
  const take = async (who, r, keys) => {
    if (!await ask({ title: `Stop sharing with ${who.name}?`, text: 'They can’t open the folder again. Files they already downloaded stay with them.', action: 'Stop sharing', danger: true })) return;
    const ok = await run(id, 'Stopping.', async () => { let got; for (const [k, p] of keys) { got = now = await drive.unshare(id, k, p); if (r) log(r, `${SECTIONS.find(s => s[0] === k)[1]} footage no longer shared`); } return got; }, render);
    if (ok) toast('No longer shared');
  };
  const person = r => {
    const has = SECTIONS.map(([k, name]) => [k, name, now[k].people.find(p => matches(r, p))]), on = has.filter(x => x[2]), off = has.filter(x => !x[2]), name = r.legal || r.invitee;
    const row = ([k, title, p]) => h('li', null, h('div', null, h('b', null, title), h('span', null, p ? `${p.until ? `Until ${day(p.until)}` : 'No end date'}${p.edits ? '. They can also change files' : ''}` : 'Not shared')),
      p ? h('button', { class: 'quiet', disabled: !!busy, 'aria-label': `Stop sharing ${title} with ${name}`, onclick: () => take({ name }, r, [[k, p.id]]) }, 'Stop') : signed(r) && h('button', { class: 'quiet', disabled: !!busy, 'aria-label': `Share ${title} with ${name}`, onclick: () => give(r, [k], on[0][2].email, 'Share') }, 'Share'));
    if (on.length) return h('li', { class: 'person' }, h('h3', null, name), h('p', { class: 'sub' }, on[0][2].email), !signed(r) && h('p', { class: 'care' }, 'Their release isn’t signed by both of you, but they still have access.'),
      h('ul', { class: 'clips' }, has.map(row)), signed(r) && h('div', { class: 'row' }, h('button', { class: 'quiet', disabled: !!busy, onclick: () => give(r, on.map(x => x[0]), on[0][2].email, 'Renew') }, `Renew for ${DAYS} days`)));
    if (!signed(r)) return h('li', { class: 'person' }, h('h3', null, name), h('p', { class: 'sub' }, 'Footage can be shared once you have both signed the release.'));
    const d = drafts[r.id] ||= { email: r.email || '', edited: true, raw: false };
    return h('li', { class: 'person' }, h('h3', null, name), field('Google account email', d.email, v => { d.email = v; }, { type: 'email', hint: r.email ? 'From their record. Check it with them.' : 'Ask them which account they want to use.' }),
      off.map(([k, title]) => h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: d[k], onchange: e => { d[k] = e.target.checked; } }), title)),
      h('button', { class: 'main', disabled: !!busy, onclick: () => give(r, SECTIONS.map(s => s[0]).filter(k => d[k]), d.email, 'Share') }, 'Share'),
      h('details', { class: 'fold' }, h('summary', null, 'No Google account?'), h('p', { class: 'sub' }, `${name} can make a free one with the email address they already have. They don’t need Gmail.`), h('a', { href: HELP, target: '_blank', rel: 'noopener noreferrer' }, 'Google’s steps')));
  };
  // Anyone Drive lists who isn't on the shoot, such as someone taken off it or added by hand in Google Drive.
  const extra = [...new Map(SECTIONS.flatMap(([k]) => now[k].people.filter(p => !known(p)).map(p => [p.id, p]))).values()];
  return frame('Footage', back, [title, busy && h('p', { class: 'sub', role: 'status' }, busy),
    h('p', { class: 'sub' }, 'These folders are inside this shoot’s folder in your Google Drive. Your documents and IDs are in other folders, which are never shared.'),
    h('details', { class: 'fold' }, h('summary', null, 'How to add videos'), h('ol', { class: 'howto' }, h('li', null, 'Tap Open in Google Drive under a folder.'), h('li', null, 'In the Google Drive app, tap the plus sign, then Upload, and choose your videos.'), h('li', null, 'Come back here to choose who gets them. The planner can’t see what you added, so check the folder first.'))),
    SECTIONS.map(section),
    h('h2', null, 'Who can download'), h('p', { class: 'sub' }, `Sharing ends after ${DAYS} days. If Google doesn’t end it by itself, the planner does the next time you open it.`),
    people.length ? h('ul', { class: 'people' }, people.map(person)) : h('p', { class: 'sub' }, 'No co-stars on this shoot yet.'),
    extra.length > 0 && h('section', { class: 'care' }, h('b', null, 'Also has access'), h('p', null, 'These people aren’t on this shoot’s list, or use a different email there.'), h('ul', { class: 'clips' }, extra.map(p => { const in_ = SECTIONS.filter(([k]) => now[k].people.some(q => q.id === p.id)); return h('li', null, h('div', null, h('b', null, p.email || 'No email shown'), h('span', null, listText(in_.map(s => s[1])))), h('button', { class: 'quiet', disabled: !!busy, 'aria-label': `Stop sharing with ${p.email}`, onclick: () => take({ name: p.email || 'this person' }, null, in_.map(([k]) => [k, p.id])) }, 'Stop')); })))], 'Your videos stay in Google Drive. The planner never opens them.');
}
