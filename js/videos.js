// Sends what was filmed on a shoot to the Videos site, so nothing has to be typed there again.
// Only the shoot's name and date, the names of the filmed shots, and whether a release is on file. Never who, and no records.
import { h, toast, plural } from './ui.js';
import { sha256 } from '../lib/noble/sha2.js';
import { hex } from './crypt.js';
import * as keeper from './keeper.js';
import * as locker from './locker.js';
import { openFirst } from './lockscreen.js';
import { vault, forShoot, checks } from './records.js';

// The same shot always gets the same id, so sending a shoot twice can't list anything twice.
const idOf = (...parts) => hex(sha256(new TextEncoder().encode(['videos', ...parts].join('|')))).slice(0, 32);

// 'yes' only when every co-star's ID and release checks have passed and nobody said no after filming. '' when nobody else was there.
export function releaseFor(doc) {
  const others = forShoot(doc.id).filter(r => !r.me);
  return !others.length ? '' : others.every(r => checks(r).every(c => c.ok) && r.after?.ok !== false) ? 'yes' : 'need';
}
export const parcel = (doc, release) => ({
  set: { id: idOf(doc.id), name: (doc.name || 'Shoot').trim().slice(0, 100) }, date: doc.date || '', release,
  shots: doc.shots.map((x, i) => x.done && { id: idOf(doc.id, x.id), name: (x.name || '').trim().slice(0, 100) || `${doc.name || 'Shoot'}, shot ${i + 1}`.slice(0, 160) }).filter(Boolean).slice(0, 60),
});

export function videosBox(doc, render) {
  const done = doc.shots.filter(x => x.done).length;
  if (!done) return null;
  const known = vault.open || vault.demo, release = known ? releaseFor(doc) : '';
  const says = !known ? locker.made() ? 'Your records are locked, so it can’t say whether a release is on file. Unlock them first to include that.' : 'Your records aren’t set up on this device, so mark any release on Videos yourself.'
    : release === 'yes' ? 'It also notes that the release is on file.' : release === 'need' ? 'It also notes that a release isn’t complete yet, so you’re asked before you post.' : '';
  const go = async e => {
    const b = e.currentTarget;
    if (vault.demo) return toast('This is a preview, so nothing was sent.');
    b.disabled = true;
    try {
      const r = await keeper.toVideos(parcel(doc, release));
      toast(r.added ? `${plural(r.added, 'shot')} added to Videos` : release ? 'They’re all on Videos already. The release note is up to date.' : 'They’re all on Videos already.');
    } catch (x) { toast(x.message); } finally { b.disabled = false; }
  };
  return h('section', { class: 'band clear', id: 'videos' }, h('h2', null, 'Send to Videos'),
    h('p', { class: 'sub' }, `Lists the ${plural(done, 'filmed shot')} on Videos as a set, ready to upload and edit. Only their names, the date and the shoot’s name are sent. ${says}`.trim()),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: go }, `Send ${plural(done, 'shot')}`),
      !known && locker.made() && h('button', { type: 'button', class: 'quiet', onclick: () => openFirst(`#/plan/${doc.id}/at/videos`, 'Unlock', render) }, 'Unlock records')));
}
