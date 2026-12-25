// Saves the video in an X post as a reference. The sign-in helper finds the file, which then comes straight from X to this device.
import { h, toast, uid } from './ui.js';
import * as store from './store.js';
import * as photos from './photos.js';
import { has, lookUp } from './keeper.js';

export const postId = u => /^https:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/(?:i\/web|i|\w{1,20})\/status(?:es)?\/(\d{1,19})(?!\d)/i.exec(u || '')?.[1] || '';
const NONE = 'That post has no video, so only its link is saved.';
const WHY = {
  not_found: 'X won’t show that post. It may be deleted, or from a private account. Its link is saved.',
  credits: 'Your X credit has run out. Add more in X’s developer console, then try again.',
  limit: 'Today’s lookups are used up. They start again at midnight, Denver time.',
  busy: 'X is asking for fewer requests. Try again in a few minutes.',
};
const SOURCE = 'X didn’t answer properly. Try again in a minute.', CUT = 'The video didn’t finish downloading. Check your connection and keep the planner open, then try again.';
const jobs = new Map(), said = new Map(), empty = new Set(); // By reference. Nothing here outlasts the page.
let line = Promise.resolve();

const fromX = u => { try { const { protocol, hostname } = new URL(u); return protocol === 'https:' && hostname === 'video.twimg.com'; } catch { return false; } };
// The sharpest file that fits, going by its bitrate and length. The real size is checked before it downloads.
async function download(v, tell, signal) {
  const files = v.variants.filter(f => fromX(f.url)), fits = files.filter(f => !(f.bitrate * (v.duration_ms || 0) / 8000 > photos.BIGGEST));
  for (const f of fits) {
    let r;
    try { r = await fetch(f.url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new Error(CUT); }
    if (!r.ok) throw new Error(SOURCE);
    const size = Number(r.headers.get('Content-Length')) || 0, guess = size || f.bitrate * (v.duration_ms || 0) / 8000, parts = [], reader = r.body.getReader();
    if (size > photos.BIGGEST) { reader.cancel().catch(() => {}); continue; }
    let got = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); got += value.length;
        if (got > photos.BIGGEST) { reader.cancel().catch(() => {}); break; }
        tell(guess ? Math.min(99, Math.floor(got / guess * 100)) : null);
      }
    } catch { throw new Error(CUT); }
    if (got > photos.BIGGEST) continue;
    if (size && got !== size) throw new Error(CUT);
    return new File(parts, 'post.mp4', { type: 'video/mp4' });
  }
  throw new Error('That video is over 300 MB, so only its link is saved.');
}
// A post that's already saved in any plan isn't looked up or downloaded again.
function saved(id) {
  for (const d of [...store.all('shoot'), ...store.all('template')]) {
    const got = d.refs.filter(r => r.clip && photos.held(r.clip) && postId(r.url) === id);
    if (got.length) return got.map(({ clip, secs, size, photo, w, h: tall, title }) => ({ clip, secs, size, ...(photo && { photo, w, h: tall }), title }));
  }
  return null;
}
async function find(id, job) {
  const have = saved(id);
  if (have) return have;
  if (!has()) throw new Error('Sign in to Google Drive on the Shoots page first. That sign-in is also used to find videos.');
  job.say('Finding the video.');
  const { post, none } = await lookUp(id);
  if (!post) throw new Error(WHY[none] || SOURCE);
  if (!post.videos.length) { empty.add(id); throw new Error(NONE); }
  const out = [], n = post.videos.length, by = `@${post.author.username || 'post'} on X`;
  for (const [i, v] of post.videos.entries()) {
    const which = n > 1 ? `video ${i + 1} of ${n}` : 'the video';
    job.say(`Downloading ${which}.`);
    const file = await download(v, p => job.say(`Downloading ${which}${p === null ? '' : `, ${p}%`}.`), job.stop.signal);
    job.say(`Saving ${which}.`);
    out.push({ ...await photos.add(file), title: n > 1 ? `${by}, ${i + 1} of ${n}` : by });
  }
  return out;
}
// The plan is read again at the end, because it may have changed or synced while the video came in.
function attach(docId, refId, got) {
  const doc = store.get(docId), r = doc?.refs.find(x => x.id === refId);
  if (!r) return false;
  const [first, ...more] = got, { title, ...clip } = first;
  Object.assign(r, clip, { title: r.title || title });
  const extra = more.map(x => ({ id: uid(), note: '', url: r.url, ...x }));
  doc.refs.splice(doc.refs.indexOf(r) + 1, 0, ...extra);
  for (const x of doc.shots) if (x.refs.includes(r.id)) x.refs.push(...extra.map(e => e.id));
  store.save(doc);
  return true;
}
export function start(docId, r, redraw) {
  const id = postId(r.url);
  if (!id || r.clip || jobs.has(r.id)) return;
  const note = h('p', { class: 'sub', role: 'status' }, 'Waiting for the video before it.'), job = { note, stop: new AbortController(), say: t => { if (note.textContent !== t) note.textContent = t; } };
  jobs.set(r.id, job); said.delete(r.id);
  line = line.then(async () => {
    let end;
    try {
      if (job.stop.signal.aborted) return;
      const got = await find(id, job);
      if (!job.stop.signal.aborted && attach(docId, r.id, got)) end = got.length > 1 ? `${got.length} videos saved` : 'Video saved';
    } catch (e) { if (!job.stop.signal.aborted) { end = e.message; said.set(r.id, end); } } finally { jobs.delete(r.id); }
    if (!end) return;
    toast(end);
    // Someone who is typing or looking at something keeps their place. The page catches up when they leave the box.
    const busy = document.activeElement?.matches('input:not([type=checkbox]),textarea,select') && document.activeElement;
    if (busy) busy.addEventListener('blur', () => setTimeout(redraw, 200), { once: true }); else if (!document.querySelector('dialog[open]')) redraw();
  });
}
export const stop = r => { jobs.get(r.id)?.stop.abort(); jobs.delete(r.id); };
// What the reference shows about its video: how far along it is, or a button to get it.
export function videoBox(docId, r, redraw) {
  const id = postId(r.url);
  if (!id || r.clip) return null;
  if (jobs.has(r.id)) return jobs.get(r.id).note;
  return [said.has(r.id) && h('p', { class: 'sub' }, said.get(r.id)), !empty.has(id) && h('button', { type: 'button', class: 'quiet', onclick: () => { start(docId, r, redraw); redraw(); } }, 'Save the video')];
}
