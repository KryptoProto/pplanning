// After the shoot: footage for co-stars, shared person by person through Google Drive. Memory only at this stage; no files are stored.
import { h, field, toast, ask, uid, listText } from './ui.js';
import * as store from './store.js';
import { vault, forShoot, now, log, shootName } from './records.js';
import { frame } from './edit.js';

export const SECTIONS = [['raw', 'Unedited', 'Straight from the camera.'], ['edited', 'Edited, ready to upload', 'Finished videos to post.']];
export const validEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v || '').trim());
const DAYS = 30;
export function footageOf(id) {
  return (vault.footage ||= {})[id] ||= { files: [], access: {} };
}
export function seedFootage(id) {
  const f = (section, name, size, length) => ({ id: uid(), section, name, size, length, at: now() });
  footageOf(id).files.push(f('raw', 'sample-wide-take-1.mov', '4.1 GB', '3:12'), f('raw', 'sample-angle-take-1.mov', '3.8 GB', '2:58'), f('edited', 'sample-short-cut.mp4', '180 MB', '0:42'), f('edited', 'sample-full-cut.mp4', '1.6 GB', '16:05'));
}
const signed = r => !!(r.signed && r.countersigned);
const live = a => a && a.until > now();
const sees = (r, a, section) => signed(r) && live(a) && a[section];
const until = t => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
const note = () => h('p', { class: 'draftnote' }, 'Design preview with made-up people and file names. Nothing is stored, emailed or shared, so don’t enter real details.');

const HELP = 'https://support.google.com/accounts/answer/27441';
const noGoogle = who => h('details', { class: 'fold' }, h('summary', null, 'No Google account?'), h('p', { class: 'sub' }, `${who} can make a free one with the email address they already have. They don’t need Gmail.`), h('a', { href: HELP, target: '_blank', rel: 'noopener noreferrer' }, 'Google’s steps'));

export function footagePage(id, render) {
  const doc = store.get(id);
  if (!doc || !vault.open) return null;
  const f = footageOf(id), people = forShoot(id).filter(r => !r.me);
  const seers = key => people.filter(r => sees(r, f.access[r.id], key)).map(r => r.legal);
  const section = ([key, title, text]) => {
    const files = f.files.filter(x => x.section === key), who = seers(key);
    return h('section', { class: 'reel ' + key }, h('h2', null, title), h('p', { class: 'sub' }, `${text} ${who.length ? `Shared with ${listText(who)}. Anything you put in this Drive folder reaches them right away, even before it is listed here.` : 'Only you can see these.'}`),
      h('ul', { class: 'clips' }, files.map(x => h('li', null, h('div', null, h('b', null, x.name), h('span', null, `${x.length}, ${x.size}`)),
        key === 'raw' && h('button', { class: 'quiet', onclick: () => {
          const to = seers('edited'); x.section = 'edited'; render();
          toast(to.length ? `${x.name} is now shared with ${listText(to)}` : `${x.name} moved to Edited`, 'Undo', () => { x.section = 'raw'; render(); });
        } }, 'Move to Edited'),
        h('button', { class: 'x', 'aria-label': `Take ${x.name} out`, onclick: () => { const at = f.files.indexOf(x); f.files.splice(at, 1); render(); toast(`${x.name} taken out of the shared folder`, 'Undo', () => { f.files.splice(at, 0, x); render(); }); } })))),
      !files.length && h('p', { class: 'sub' }, 'No files yet.'),
      h('button', { class: 'main', 'aria-label': `Choose from Drive for ${title}`, onclick: () => { f.files.push({ id: uid(), section: key, name: `sample-${key === 'raw' ? 'take' : 'cut'}-${f.files.length + 1}.mp4`, size: '500 MB', length: '1:30', at: now() }); render(); toast('Sample file added. The finished site opens your Drive here.'); } }, 'Choose from Drive'));
  };
  const person = r => {
    const a = f.access[r.id], on = live(a);
    let email = a?.email || r.email || '';
    const grant = () => {
      if (!validEmail(email)) return toast('Add their full email address first.');
      f.access[r.id] = { raw: false, edited: true, ...a, email: email.trim(), until: new Date(Date.now() + DAYS * 864e5).toISOString() };
      log(r, 'Footage access given'); render(); toast(`Shared with ${email.trim()}`);
    };
    return h('li', { class: 'person' }, h('div', { class: 'bar' }, h('h3', null, r.legal || r.invitee), on && signed(r) && h('a', { class: 'edit', href: `#/watch/${id}/${r.id}` }, 'Their page')),
      !signed(r) ? h('p', { class: 'sub' }, 'Waiting for the signed release. Footage can’t be shared until you have both signed.')
        : on ? [h('p', null, a.email), h('p', { class: 'sub' }, `Ends ${until(a.until)}. The planner takes them off the folders the first time you open it after that.`),
          SECTIONS.map(([key, title]) => h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: a[key], onchange: e => { a[key] = e.target.checked; log(r, `${title} footage ${a[key] ? 'shared' : 'no longer shared'}`); render(); } }), title)),
          h('div', { class: 'row' }, h('button', { class: 'danger', onclick: async () => {
            if (!await ask({ title: `Remove access for ${r.legal}?`, text: 'They can’t open the folders again. Files they already downloaded stay with them.', action: 'Remove access', danger: true })) return;
            delete f.access[r.id]; r.email = a.email; log(r, 'Footage access removed'); render(); toast('Access removed');
          } }, 'Remove access'), h('button', { class: 'quiet', onclick: grant }, `Renew for ${DAYS} days`))]
        : [field('Google account email', email, v => { email = v; }, { type: 'email', hint: r.email ? 'They gave this when they signed. Check it with them.' : 'Ask them which account they want to use.' }), a && h('p', { class: 'sub' }, 'Their access has ended.'), h('button', { class: 'main', onclick: grant }, 'Give access'), noGoogle(r.legal)]);
  };
  return frame('Footage', `#/plan/${id}`, [note(), h('h2', null, doc.name),
    h('p', { class: 'sub' }, `In your Google Drive: this shoot’s folder, then Footage, with a folder for each section below. Only those two folders are ever shared, never the shoot’s documents or IDs.`),
    h('details', { class: 'fold' }, h('summary', null, 'How to add footage'), h('ol', { class: 'howto' }, h('li', null, 'Upload the video in the Google Drive app, outside the Footage folder. The app handles large files better than a web page.'), h('li', null, 'Come back here and tap Choose from Drive under the right section. The planner can only see files you choose or that it made itself.'), h('li', null, 'The planner moves the file into that section’s folder.'))),
    SECTIONS.map(section),
    h('h2', null, 'Who can download'), h('p', { class: 'sub' }, 'Each folder is shared with one email at a time and never by open link. Google Drive doesn’t tell the planner who has downloaded what.'),
    people.length ? h('ul', { class: 'people' }, people.map(person)) : h('p', { class: 'sub' }, 'No co-stars on this shoot yet.')]);
}

export function watchPage(id, who, render) {
  const r = vault.records.find(x => x.id === who), a = footageOf(id).access[who];
  if (!r) return null;
  const page = body => [h('main', { class: 'band form join' }, body, h('p', { class: 'saved' }, 'Design preview. No real files, and nothing is sent.'), h('a', { class: 'quiet', href: vault.open ? `#/footage/${id}` : '#/' }, 'Go back to the producer’s side'))];
  if (!live(a) || !signed(r)) return page([h('h1', null, 'Your access has ended'), h('p', null, 'Ask the producer if you need the footage again.')]);
  const post = r.answers.own === 'Yes' ? 'Your release says you may post this footage on your own accounts.' : 'Your release says you won’t post this footage on your own accounts. Talk to the producer first if you want to change that.';
  const open = SECTIONS.filter(([k]) => a[k]);
  return page([h('h1', null, 'Your footage'), h('p', null, `${shootName(r)}. The producer has shared this until ${until(a.until)}, so save what you need before then.`),
    h('p', null, 'The folders only open for the Google account this was shared with: ', h('b', null, a.email), '.'), h('p', { class: 'draftnote' }, post),
    open.length ? open.map(([key, title, text]) => h('section', { class: 'reel ' + key }, h('h2', null, title), h('p', { class: 'sub' }, key === 'raw' ? 'For your own records. Please don’t post these.' : text),
      h('button', { class: 'main', 'aria-label': `Open ${title} in Google Drive`, onclick: () => toast('The finished site opens the Google Drive folder here.') }, 'Open in Google Drive'))) : h('p', { class: 'sub' }, 'Nothing has been shared with you yet.'),
    h('p', { class: 'sub' }, 'In Google Drive, open a video and choose Download. Large files download best on Wi-Fi.'), h('details', { class: 'fold' }, h('summary', null, 'Google asks for access?'), h('p', { class: 'sub' }, 'You are probably signed in with a different account. Switch to the one above, or ask the producer to share with another email.'))]);
}
