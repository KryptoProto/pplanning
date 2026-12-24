// Saves the video from a post on X. A small server looks the post up, because X's key has to stay private. The video itself comes straight from X.
import { X_LOOKUP } from './config.js';
import * as store from './store.js';

const BIGGEST = 300 * 2 ** 20, HOSTS = /^((www|mobile)\.)?(x|twitter|fxtwitter|vxtwitter|fixupx)\.com$/;
export const ready = !!X_LOOKUP;
export function postId(url) {
  try { const u = new URL(url); return HOSTS.test(u.hostname) ? u.pathname.match(/\/status(?:es)?\/(\d{1,20})(?:\/|$)/)?.[1] || null : null; } catch { return null; }
}

export class SignIn extends Error {}
// The sign-in shared by the alyxyeen.com sites, which js/xsignin.js leaves here. The cookie says which copy is current.
function token() {
  try {
    const mine = JSON.parse(localStorage.getItem('gate-login')), now = document.cookie.match(/(?:^|; )gate=([a-z0-9]+)\./);
    return mine && now && mine.id === now[1] ? mine.token : null;
  } catch { return null; }
}
export function signIn(link = '') {
  sessionStorage.setItem('planner-back', location.hash);
  if (link) putBack(link);
  store.flush().then(() => { location.href = 'xsignin.html'; });
}
// A link that hasn't been saved yet goes back in the box, after a sign-in or a failed try.
export const putBack = link => sessionStorage.setItem('planner-x', link);
export function unfinished() { const v = sessionStorage.getItem('planner-x') || ''; sessionStorage.removeItem('planner-x'); return v; }

const WHY = {
  not_found: 'X says that post is private, deleted or not available.',
  credits: 'The X account is out of credits. Add more in X’s developer console, then try again.',
  limit: 'Today’s limit for X lookups is used up. Try again tomorrow.',
  busy: 'X is limiting requests right now. Try again in a few minutes.',
};
const seen = new Map(); // Each lookup costs money, so a second try reuses the first answer.
async function lookup(id, signal) {
  if (seen.has(id)) return seen.get(id);
  const t = token();
  if (!t) throw new SignIn();
  let r;
  try { r = await fetch(`${X_LOOKUP}/post?id=${id}`, { headers: { Authorization: 'Bearer ' + t }, signal, cache: 'no-store', referrerPolicy: 'no-referrer' }); }
  catch (e) { if (signal.aborted) throw e; throw new Error('Couldn’t reach the server that looks up X posts. Check your connection, then try again.'); }
  if (r.status === 401) { localStorage.removeItem('gate-login'); throw new SignIn(); }
  const post = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(post?.videos)) throw new Error(WHY[post?.error] || 'X didn’t answer properly. Try again in a minute.');
  seen.set(id, post);
  return post;
}

const fromX = u => { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === 'video.twimg.com'; } catch { return false; } };
// Best first: the sharpest up to 1080p, then smaller ones. Anything sharper than that comes last.
export function order(variants) {
  const side = v => Math.min(v.width || 0, v.height || 0), rate = v => v.bitrate || 0;
  return variants.filter(v => fromX(v.url)).sort((a, b) => (side(a) > 1080) - (side(b) > 1080) || (side(a) > 1080 ? rate(a) - rate(b) : rate(b) - rate(a)));
}
class TooBig extends Error {}
async function pull(url, tell, signal) {
  const lost = () => new Error('The download from X stopped partway. Keep the planner open, then try again.');
  let r;
  try { r = await fetch(url, { signal, referrerPolicy: 'no-referrer', credentials: 'omit' }); } catch (e) { if (signal.aborted) throw e; throw lost(); }
  if (!r.ok) throw new Error('X wouldn’t send that video. Try again in a minute.');
  const total = Number(r.headers.get('Content-Length')) || 0, reader = r.body.getReader(), parts = [];
  let got = 0;
  if (total > BIGGEST) { reader.cancel().catch(() => {}); throw new TooBig(); }
  for (;;) {
    let step;
    try { step = await reader.read(); } catch (e) { if (signal.aborted) throw e; throw lost(); }
    if (step.done) break;
    got += step.value.length;
    if (got > BIGGEST) { reader.cancel().catch(() => {}); throw new TooBig(); }
    parts.push(step.value);
    tell(got, total);
  }
  if (total && got !== total) throw lost();
  return new File(parts, 'x-video.mp4', { type: 'video/mp4' });
}
async function best(video, tell, signal) {
  for (const v of order(video.variants || [])) try { return await pull(v.url, tell, signal); } catch (e) { if (!(e instanceof TooBig)) throw e; }
  throw new Error('That video is over 300 MB at every size X offers, so the planner can’t keep it.');
}

// One save runs at a time. It carries on while you look at other pages in the planner.
export let job = null;
const say = text => { job.text = text; for (const p of document.querySelectorAll('.xjob')) p.textContent = text; };
export const cancel = () => job?.stop.abort();
// Gives each video in the post to `keep`, one at a time, and returns how many there were.
export async function save(url, keep) {
  const id = postId(url), stop = new AbortController();
  if (job) throw new Error('Another video is still saving. Wait for it to finish.');
  job = { id, stop, text: 'Looking up the post on X.' };
  try {
    const post = await lookup(id, stop.signal), many = post.videos.length;
    if (!many) throw new Error('That post has no video in it.');
    for (const [i, v] of post.videos.entries()) {
      const which = many > 1 ? `video ${i + 1} of ${many}` : 'the video';
      say(`Getting ${which} from X.`);
      const file = await best(v, (got, total) => say(`Getting ${which} from X: ${total ? Math.floor(got / total * 100) + '%' : Math.round(got / 2 ** 20) + ' MB'}.`), stop.signal);
      say(`Saving ${which} on this device.`);
      await keep(file, post, i);
    }
    return many;
  } finally { job = null; }
}
