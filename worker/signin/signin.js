// Keeps the owner's Google Drive connection going, so the planner doesn't ask to sign in every hour.
// Google's long-lasting key stays here, locked. Signed-in devices get only short codes that run out within the hour.
import { DurableObject } from 'cloudflare:workers';

const SCOPE = 'https://www.googleapis.com/auth/drive.file', MOST = 12, SKEW = 5 * 60e3;
const te = new TextEncoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
class No extends Error { constructor(status, why, who) { super(why); this.status = status; this.why = why; this.who = who; } }
// The same address can be typed more than one way: capitals, spaces, quotes, and in Gmail dots or a +label.
const tidy = s => {
  const all = (s || '').normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g, '').toLowerCase().replace('mailto:', '').match(/[^\s"'<>“”‘’`,;:=()@]+@[^\s"'<>“”‘’`,;:=()@]+/g);
  if (all?.length !== 1) return '';
  const [name, host] = all[0].split('@');
  return ['gmail.com', 'googlemail.com'].includes(host) ? name.split('+')[0].replaceAll('.', '') + '@gmail.com' : name + '@' + host;
};

export class Keeper extends DurableObject {
  #sql = this.ctx.storage.sql;
  #live = null; // The current short code, in memory only.
  #busy = null;
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.#sql.exec('CREATE TABLE IF NOT EXISTS held (id INTEGER PRIMARY KEY CHECK (id = 1), key BLOB, account TEXT)');
      this.#sql.exec('CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, key TEXT, added INTEGER, used INTEGER)');
    });
  }
  // The stored key can't be opened with a copy of this database alone. It also needs the client secret.
  async #lock() {
    const base = await crypto.subtle.importKey('raw', te.encode(this.env.GOOGLE_SECRET), 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('planner-signin'), info: te.encode('held|1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async #google(o) {
    let r;
    try { r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: this.env.CLIENT_ID, client_secret: this.env.GOOGLE_SECRET, ...o }), signal: AbortSignal.timeout(20e3) }); } catch { throw new No(503, 'google'); }
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.access_token) return j;
    if (j.error === 'invalid_grant') throw new No(401, 'ended');
    throw new No(r.status >= 500 || r.status === 429 ? 503 : 500, j.error === 'invalid_client' ? 'setup' : 'google');
  }
  #revoke(token) { return fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }), signal: AbortSignal.timeout(20e3) }).catch(() => {}); }
  #give(j) { this.#live = { token: j.access_token, until: Date.now() + (Number(j.expires_in) - 120) * 1000 }; return this.#code(); }
  #code() { return { token: this.#live.token, seconds: Math.floor((this.#live.until - Date.now()) / 1000) }; }

  async #signIn({ code, verifier, key }) {
    const j = await this.#google({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: this.env.SITE + '/signin.html' });
    if (!(j.scope || '').split(' ').includes(SCOPE)) throw new No(403, 'scope');
    if (!j.refresh_token) throw new No(500, 'google');
    let u;
    try { const r = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)', { headers: { Authorization: 'Bearer ' + j.access_token }, signal: AbortSignal.timeout(20e3) }); if (!r.ok) throw 0; u = (await r.json()).user; } catch { throw new No(503, 'google'); }
    const had = this.#sql.exec('SELECT account FROM held').toArray()[0]?.account;
    // Only the owner's own Google account is ever kept.
    const owner = tidy(this.env.OWNER_EMAIL), who = tidy(u?.emailAddress);
    if (!u?.permissionId || !owner || !who || who !== owner) {
      await this.#revoke(j.refresh_token);
      throw !owner ? new No(500, 'owner') : !u?.permissionId || !who ? new No(503, 'google') : new No(403, 'account', u.emailAddress); // Only the person who just signed in sees this address.
    }
    const iv = crypto.getRandomValues(new Uint8Array(12)), locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.#lock(), te.encode(j.refresh_token)), held = new Uint8Array(12 + locked.byteLength);
    held.set(iv); held.set(new Uint8Array(locked), 12);
    const id = b64(crypto.getRandomValues(new Uint8Array(16)));
    this.ctx.storage.transactionSync(() => {
      if (had && had !== u.permissionId) this.#sql.exec('DELETE FROM devices');
      this.#sql.exec('INSERT OR REPLACE INTO held VALUES (1, ?, ?)', held, u.permissionId);
      this.#sql.exec('INSERT INTO devices VALUES (?, ?, ?, ?)', id, key, Date.now(), Date.now());
      this.#sql.exec('DELETE FROM devices WHERE id NOT IN (SELECT id FROM devices ORDER BY used DESC LIMIT ?)', MOST);
    });
    return { device: id, ...this.#give(j) };
  }
  // Every request is signed by a key that can't be copied out of the device's browser.
  async #from({ device, time, sign }, path) {
    const d = this.#sql.exec('SELECT * FROM devices WHERE id = ?', device).toArray()[0];
    if (!d) throw new No(401, 'device');
    if (Math.abs(Date.now() - time) > SKEW) throw new No(409, 'clock');
    const key = await crypto.subtle.importKey('raw', un64(d.key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, un64(sign), te.encode(`planner-signin|${path}|${device}|${time}`))) throw new No(401, 'device');
    this.#sql.exec('UPDATE devices SET used = ? WHERE id = ?', Date.now(), device);
  }
  async #renew() {
    const row = this.#sql.exec('SELECT key FROM held').toArray()[0];
    if (!row) throw new No(401, 'ended');
    let token;
    try { const b = new Uint8Array(row.key); token = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, await this.#lock(), b.subarray(12))); } catch { throw new No(401, 'ended'); }
    try { return this.#give(await this.#google({ grant_type: 'refresh_token', refresh_token: token })); }
    catch (e) { if (e.why === 'ended') { this.#live = null; this.#sql.exec('DELETE FROM held'); } throw e; }
  }
  async #forget(all, device) {
    this.#sql.exec('DELETE FROM devices WHERE id = ?', device);
    if (all || !this.#sql.exec('SELECT 1 FROM devices').toArray().length) {
      const row = this.#sql.exec('SELECT key FROM held').toArray()[0];
      this.#sql.exec('DELETE FROM devices'); this.#sql.exec('DELETE FROM held'); this.#live = null;
      if (row) try { const b = new Uint8Array(row.key); await this.#revoke(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, await this.#lock(), b.subarray(12)))); } catch { /* It was already unusable. */ }
    }
    return {};
  }
  // The X downloader's own lookup finds the files, so both sites share its daily limit. Its X key stays with it.
  async #video(id) {
    try { const r = await this.env.POSTS.getByName('main').look(id); return { post: r.post || null, none: r.error }; } catch { return { post: null, none: 'source' }; }
  }
  // What was filmed goes to the Videos site's server. Only what's named here is passed on.
  async #clips({ set, date, shots, release }) {
    if (!this.env.CLIPS) return { not: 'none' };
    let r;
    try { r = await this.env.CLIPS.fromShoot({ set: { id: set.id, name: set.name }, date, release, shots: shots.map(({ id, name }) => ({ id, name })) }); } catch { return { not: 'away' }; }
    return r.no ? { not: r.no } : { added: r.added, had: r.had };
  }
  async ask(path, o) {
    try {
      if (path === '/signin') return await this.#signIn(o);
      await this.#from(o, path);
      if (path === '/forget') return await this.#forget(o.all === true, o.device);
      if (path === '/clips') return await this.#clips(o);
      if (path === '/post') return await this.#video(o.id);
      if (this.#live && this.#live.until - Date.now() > 10 * 60e3 && !o.again) return this.#code();
      return await (this.#busy ||= this.#renew().finally(() => { this.#busy = null; }));
    } catch (e) { return { bad: e.status || 500, why: e.why || 'error', who: e.who, now: Date.now() }; }
  }
}

const ID = /^[a-f0-9]{32}$/, named = (x, most) => !!x && ID.test(x.id) && typeof x.name === 'string' && !!x.name.trim() && x.name.length <= most;
const parcel = o => named(o.set, 100) && /^(\d{4}-\d\d-\d\d)?$/.test(o.date) && ['', 'need', 'yes'].includes(o.release) && Array.isArray(o.shots) && o.shots.length > 0 && o.shots.length <= 60 && o.shots.every(x => named(x, 160));
const KEY = /^[\w-]{87}$/, SHORT = /^[\w-]{22}$/, SIGN = /^[\w-]{86}$/;
const right = (path, o) => path === '/signin' ? typeof o.code === 'string' && o.code.length < 1000 && /^[\w-]{43}$/.test(o.verifier) && KEY.test(o.key)
  : ['/token', '/forget', '/post', '/clips'].includes(path) && (path !== '/clips' || parcel(o)) && (path !== '/post' || typeof o.id === 'string' && /^\d{1,19}$/.test(o.id)) && SHORT.test(o.device) && Number.isSafeInteger(o.time) && SIGN.test(o.sign);
export default {
  async fetch(request, env) {
    const allow = { 'Access-Control-Allow-Origin': env.SITE, Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (request.headers.get('Origin') !== env.SITE) return new Response(null, { status: 404 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...allow, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '7200' } });
    const say = (status, body) => Response.json(body, { status, headers: allow });
    if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || '' })).success) return say(429, { why: 'busy' });
    const path = new URL(request.url).pathname, size = +request.headers.get('Content-Length');
    if (request.method !== 'POST' || !size || size > (path === '/clips' ? 24000 : 4096)) return say(404, { why: 'error' });
    if (!env.GOOGLE_SECRET || !env.OWNER_EMAIL) return say(500, { why: 'setup' });
    let o;
    try { o = JSON.parse(await request.text()); if (!o || !right(path, o)) throw 0; } catch { return say(400, { why: 'error' }); }
    try { const r = await env.KEEPER.getByName('owner').ask(path, o); return r.bad ? say(r.bad, { why: r.why, who: r.who, now: r.now }) : say(200, r); } catch { return say(503, { why: 'google' }); }
  }
};
