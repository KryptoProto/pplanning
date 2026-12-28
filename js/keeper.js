// This device's side of the lasting Google Drive sign-in. The helper in worker/signin/ keeps Google's long-lasting key.
// This device proves itself with a key that can't be copied out of the browser, and gets short codes in return.
import { GOOGLE_CLIENT_ID, SCOPE, SIGNIN } from './config.js';

export class Ended extends Error {}
export class Away extends Error {}
export class Trouble extends Error {}
const FLAG = 'planner-device', ASKED = 'planner-asked', BACK = location.origin + '/signin.html';
const to64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = n => to64(crypto.getRandomValues(new Uint8Array(n)));
const req = q => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
let db, ahead = 0, busy = null;
async function box(way) { if (!db) { const o = indexedDB.open('planner-device', 1); o.onupgradeneeded = () => o.result.createObjectStore('keys'); db = await req(o); } return db.transaction('keys', way).objectStore('keys'); }

export const has = () => { try { return !!localStorage.getItem(FLAG); } catch { return false; } };
// Marks a device as the owner's, so it opens the planner instead of the private page.
export const own = () => { try { localStorage.setItem('planner-owner', '1'); } catch { /* It asks again next time. */ } };
export const owned = () => { try { return !!localStorage.getItem('planner-owner'); } catch { return false; } };

async function talk(path, o) {
  let r, j;
  try { r = await fetch(SIGNIN + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(45e3) }); j = await r.json(); } catch { throw new Away(); }
  return { ok: r.ok, ...j };
}
const keep = ({ token, seconds }) => { try { sessionStorage.setItem('planner-token', JSON.stringify({ token, until: Date.now() + seconds * 1000 })); } catch { /* It asks again next time. */ } };
async function signed(path, more) {
  const d = await req((await box('readonly')).get('device'));
  if (!d) { localStorage.removeItem(FLAG); throw new Ended(); }
  for (let go = 0; ; go++) {
    const time = Date.now() + ahead, sign = to64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, d.key, new TextEncoder().encode(`planner-signin|${path}|${d.device}|${time}`)));
    const r = await talk(path, { ...more, device: d.device, time, sign });
    if (r.ok) return r;
    if (r.why === 'clock' && !go) { ahead = r.now - Date.now(); continue; } // This device's clock is off, so it uses the helper's.
    if (r.why === 'device' || r.why === 'ended') { await drop(); throw new Ended(); }
    if (r.why === 'google' || r.why === 'busy') throw new Away();
    throw new Trouble('The sign-in helper isn’t working right now. Your changes are safe on this device.');
  }
}
async function drop() { try { sessionStorage.removeItem('planner-token'); localStorage.removeItem(FLAG); await req((await box('readwrite')).delete('device')); } catch { /* Nothing was kept. */ } }

export const renew = again => busy ||= signed('/token', { again: !!again }).then(keep).finally(() => { busy = null; });
// Asks the helper which video files are in an X post.
export const lookUp = id => signed('/post', { id }).catch(e => { throw e instanceof Ended ? e : e instanceof Away ? new Error('The planner couldn’t look up that post. Check your connection, then try again.') : new Error('The planner couldn’t look up that post. Try again in a minute.'); });
// Lists filmed shots on the Videos site. That server is reached by the helper, so this page never talks to it.
const NOT = { connect: 'Videos isn’t connected to your Google Drive. Open it and connect that first.', full: 'Your list on Videos is full.', none: 'Videos isn’t linked yet.' };
export async function toVideos(parcel) {
  let r;
  try { if (!has()) throw new Ended(); r = await signed('/clips', parcel); } catch (e) { throw new Error(e instanceof Ended ? 'Sign in to Google Drive on this device first.' : 'The planner couldn’t reach Videos. Check your connection, then try again.'); }
  if (r.not) throw new Error(NOT[r.not] || 'Videos didn’t take them. Try again in a minute.');
  return r;
}
export async function forget(all) { if (has()) try { await signed('/forget', { all }); } catch (e) { if (all) throw e; } await drop(); }

export async function begin(hint) {
  const verifier = random(32), state = random(24), challenge = to64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  localStorage.setItem(ASKED, JSON.stringify({ verifier, state, at: Date.now() }));
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, redirect_uri: BACK, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: hint ? 'consent' : 'select_account consent', state, code_challenge: challenge, code_challenge_method: 'S256', ...(hint && { login_hint: hint }) });
}
const WHY = { owner: 'The owner’s email isn’t set correctly in the sign-in helper’s settings. Enter it there again, then try again.', account: 'That Google account can’t use this planner. Try again with the owner’s account.', scope: 'The planner needs the Google Drive box ticked to save your plans. Try again and tick it.', ended: 'That sign-in took too long. Try again.', setup: 'The sign-in helper isn’t set up yet.', busy: 'Too many tries at once. Wait a minute, then try again.' };
export async function finish(params) {
  let asked = null;
  try { asked = JSON.parse(localStorage.getItem(ASKED)); localStorage.removeItem(ASKED); } catch { /* Treated as not asked. */ }
  if (params.get('error')) throw new Error(params.get('error') === 'access_denied' ? 'You closed Google’s page without allowing it. Try again when you’re ready.' : 'Google did not finish signing you in. Try again.');
  if (!asked || asked.state !== params.get('state') || Date.now() - asked.at > 15 * 60e3) throw new Error('That sign-in didn’t start on this device, or it took too long. Try again.');
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  let r;
  try { r = await talk('/signin', { code: params.get('code'), verifier: asked.verifier, key: to64(await crypto.subtle.exportKey('raw', pair.publicKey)) }); } catch { throw new Error('The connection dropped before sign-in finished. Try again.'); }
  if (!r.ok) throw new Error(r.why === 'account' && r.who ? `You chose ${r.who}, but the planner is set up for a different account. Try again with the owner’s account.` : WHY[r.why] || 'Google did not finish signing you in. Try again.');
  await req((await box('readwrite')).put({ device: r.device, key: pair.privateKey }, 'device'));
  localStorage.setItem(FLAG, '1'); own(); keep(r);
}
