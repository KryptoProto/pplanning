import { h, s, toast } from './ui.js';
import * as store from './store.js';

// Finds new versions of the planner, by itself when it opens and when "Check for updates" is pressed.
const LABEL = 'Check for updates';
const SAYS = { current: 'Up to date', late: 'Update is still on its way. Try again in a few minutes.', failed: 'Couldn’t check. Try again when you’re online.' };
const worker = location.protocol !== 'file:' && navigator.serviceWorker;
let policy, reg, asked = false, busy = false, old = false, seen, timer;

const register = async () => { reg = await worker.register(policy ? policy.createScriptURL('sw.js') : 'sw.js'); return reg; };
const limit = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('Too slow')), ms); })]).finally(() => clearTimeout(t)); };

// Plans are saved first. If they can't be, the page stays as it is, because a reload would lose them.
async function apply(w) {
  await store.flush();
  if (store.unsaved()) { if (!store.kept) toast('Not updated, because this browser can’t save your changes. Export or back them up first.'); return false; }
  asked = true;
  if (w) w.postMessage('update'); else location.reload();
  return true;
}
const offer = w => toast('A new version is ready.', 'Update', () => apply(w));

export function start() {
  if (!worker) return;
  policy = globalThis.trustedTypes?.createPolicy('planner-sw', { createScriptURL: u => { if (u !== 'sw.js') throw new TypeError(u); return u; } });
  let had = !!worker.controller;
  // Another tab can bring in the new version, which leaves this page on the old one.
  worker.addEventListener('controllerchange', () => { if (asked) location.reload(); else if (had) old = true; had = true; });
  register().then(r => {
    if (r.waiting && worker.controller) offer(r.waiting);
    r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', e => { if (e.target.state === 'installed' && worker.controller && !busy && e.target !== seen) offer(e.target); }));
  }).catch(() => {});
}

const text = h('span', null, LABEL), said = h('p', { class: 'hide', role: 'status' });
const button = h('button', { type: 'button', class: 'quiet update', onclick: press }, s('svg', { viewBox: '0 0 28 28', 'aria-hidden': 'true' }, s('path', { d: 'M21.5 14a7.5 7.5 0 1 1-2.2-5.3L21.5 11M21.5 6v5h-5' })), text);
const say = words => { clearTimeout(timer); text.textContent = said.textContent = words; };
const rest = () => { text.textContent = LABEL; said.textContent = ''; };

// Gives 'current', 'late' or 'failed', or nothing when the page is about to reload or has said why it won't.
async function check() {
  const r = reg || await limit(register(), 15000);
  await limit(r.update(), 15000);
  const w = r.installing;
  if (w) await limit(new Promise(done => {
    const look = () => { if (w.state !== 'installing') done(); };
    w.addEventListener('statechange', look);
    look();
  }), 60000).catch(() => {});
  if (w && (w.state === 'installing' || w.state === 'redundant')) return navigator.onLine ? 'late' : 'failed';
  seen = w; // The button deals with this one, so it isn't offered a second time.
  const next = r.active && r.waiting;
  if (!next && !old) return 'current';
  // Someone who has moved on to something else chooses when to reload.
  if (!button.isConnected || document.querySelector('dialog[open]')) { offer(next); return; }
  say('Updating…');
  if (!await apply(next)) return;
  await new Promise(done => setTimeout(done, 10000));
  asked = false;
  return 'late';
}
async function press() {
  if (busy) return;
  busy = true;
  button.setAttribute('aria-busy', 'true');
  say('Checking…');
  const got = await check().catch(() => 'failed');
  busy = false;
  button.removeAttribute('aria-busy');
  if (!got) return rest();
  say(SAYS[got]);
  timer = setTimeout(rest, 4000);
}
// The same button each time, so its words stay when the page is drawn again.
export const updateBox = () => worker && h('section', null, h('h2', null, 'Updates'), h('p', { class: 'sub' }, 'Gets the newest version of the planner. Your plans are saved first.'), button, said);
