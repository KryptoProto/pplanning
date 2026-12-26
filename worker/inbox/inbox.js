// A small online inbox for invitation links. It only ever holds locked bytes and fingerprints of access codes.
// It can't read an invitation or an answer: the invitation's key is in the part of the link that browsers never send,
// and answers are locked to a key that stays in the producer's encrypted records.
import { DurableObject } from 'cloudflare:workers';

const DAY = 864e5, OPEN_DAYS = 14, HOLD_DAYS = 30;
const PART = 1.5 * 2 ** 20, MOST = 12, BOX = 400 * 1024, ID = /^[0-9a-f]{32}$/, HASH = /^[0-9a-f]{64}$/;
const hash = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');

// One of these per invitation. States: open, sent, done (collected), canceled, expired (never sent), lost (sent, never collected).
export class Invitation extends DurableObject {
  #sql = this.ctx.storage.sql;
  // Tables are only made for a real invitation, so guessing at addresses stores nothing.
  #meta() {
    if (!this.#sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'meta'").toArray().length) return null;
    const m = this.#sql.exec('SELECT * FROM meta').toArray()[0];
    if (m && m.state === 'open' && Date.now() > m.until) { this.#end(m, 'expired'); m.state = 'expired'; }
    return m;
  }
  #end(m, state) {
    this.ctx.storage.transactionSync(() => { this.#sql.exec('DELETE FROM parts'); this.#sql.exec("UPDATE meta SET state = ?, box = ''", state); });
    this.ctx.waitUntil(this.ctx.storage.setAlarm(Date.now() + HOLD_DAYS * DAY));
  }
  async make(send, read, box) {
    const m = this.#meta();
    if (m) return m.send === send && m.read === read ? { until: m.until } : { bad: 409 };
    const until = Date.now() + OPEN_DAYS * DAY;
    this.ctx.storage.transactionSync(() => {
      this.#sql.exec('CREATE TABLE meta (send TEXT, read TEXT, box TEXT, state TEXT, until INTEGER, digest TEXT, count INTEGER)');
      this.#sql.exec('CREATE TABLE parts (n INTEGER PRIMARY KEY, data BLOB)');
      this.#sql.exec("INSERT INTO meta VALUES (?, ?, ?, 'open', ?, '', 0)", send, read, box, until);
    });
    await this.ctx.storage.setAlarm(until);
    return { until };
  }
  #who(code) { const m = this.#meta(); return !m ? [] : code === m.send ? ['send', m] : code === m.read ? ['read', m] : []; }
  #have() { return this.#sql.exec('SELECT n FROM parts ORDER BY n').toArray().map(x => x.n); }
  see(code) {
    const [who, m] = this.#who(code);
    if (!who) return { bad: 404 };
    const o = { state: m.state, until: m.until, digest: m.digest, count: m.count };
    if (m.state === 'open') o.have = this.#have();
    return who === 'send' && m.state === 'open' ? { ...o, box: m.box } : o;
  }
  // Parts belong to one digest. A different one starts over, so two halves are never mixed.
  put(code, digest, n, data) {
    const [who, m] = this.#who(code);
    if (who !== 'send') return { bad: 404 };
    if (m.state !== 'open') return { bad: 410 };
    this.ctx.storage.transactionSync(() => {
      if (m.digest !== digest) { this.#sql.exec('DELETE FROM parts'); this.#sql.exec('UPDATE meta SET digest = ?', digest); }
      this.#sql.exec('INSERT OR REPLACE INTO parts VALUES (?, ?)', n, data);
    });
    return {};
  }
  async send(code, digest, count) {
    const [who, m] = this.#who(code);
    if (who !== 'send') return { bad: 404 };
    if (m.state !== 'open') return m.digest === digest && ['sent', 'done'].includes(m.state) ? {} : { bad: 410 }; // Asking twice is fine.
    const have = this.#have();
    if (m.digest !== digest || have.length !== count || have.some((n, i) => n !== i)) return { bad: 409 };
    this.#sql.exec("UPDATE meta SET state = 'sent', count = ?, box = ''", count);
    await this.ctx.storage.setAlarm(Date.now() + HOLD_DAYS * DAY);
    return {};
  }
  get(code, n) {
    const [who] = this.#who(code);
    return who === 'read' ? this.#sql.exec('SELECT data FROM parts WHERE n = ?', n).toArray()[0]?.data || null : null;
  }
  // Removes what was sent, once it has been collected.
  drop(code) {
    const [who, m] = this.#who(code);
    if (who !== 'read') return { bad: 404 };
    if (m.state === 'open') return { bad: 409 };
    if (m.state === 'sent') this.#end(m, 'done');
    return {};
  }
  // Turns off a link nobody has sent from. Something already sent is never thrown away this way.
  cancel(code) {
    const [who, m] = this.#who(code);
    if (who !== 'read') return { bad: 404 };
    if (m.state === 'sent') return { bad: 409 };
    if (m.state === 'open') this.#end(m, 'canceled');
    return {};
  }
  async alarm() {
    const m = this.#meta();
    if (!m) return;
    if (m.state === 'open') return this.ctx.storage.setAlarm(m.until + 1000);
    if (m.state === 'sent') return this.#end(m, 'lost');
    // One found expired a moment ago keeps its note for a while, so the link can still say what happened.
    if (m.state === 'expired' && Date.now() < m.until + HOLD_DAYS * DAY) return this.ctx.storage.setAlarm(m.until + HOLD_DAYS * DAY);
    await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll();
  }
}

// Only one producer can make invitations. Once a code is kept, it's the only one accepted.
// A new code is only taken while CLAIM_OPEN is "1", so a stranger can't take an empty inbox first.
export class Owner extends DurableObject {
  async claim(code, open) { const had = await this.ctx.storage.get('code'); if (had) return had === code; if (!open) return false; await this.ctx.storage.put('code', code); return true; }
  async is(code) { return await this.ctx.storage.get('code') === code; }
}

async function body(request, most) {
  const size = +request.headers.get('Content-Length');
  if (!size || size > most) return null;
  const b = await request.arrayBuffer();
  return b.byteLength <= most ? b : null;
}
async function answer(request, env) {
  const { pathname } = new URL(request.url), bearer = request.headers.get('Authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1], way = request.method;
  if (!bearer) return 404;
  const code = await hash(bearer);
  if (pathname === '/claim' && way === 'POST') return await env.OWNER.getByName('owner').claim(code, env.CLAIM_OPEN === '1') ? 204 : 409;
  const [, i, id, act, digest, n, ...rest] = pathname.split('/');
  if (i !== 'i' || !ID.test(id || '') || rest.length) return 404;
  const box = env.INVITATION.getByName(id);
  if (!act && way === 'PUT') {
    if (!await env.OWNER.getByName('owner').is(code)) return 403;
    const b = await body(request, BOX); let o;
    try { o = JSON.parse(new TextDecoder().decode(b)); } catch { return 400; }
    if (!HASH.test(o?.send) || !HASH.test(o.read) || o.send === o.read || !/^[\w-]+$/.test(o.box)) return 400;
    return box.make(o.send, o.read, o.box);
  }
  if (!act && way === 'GET') return box.see(code);
  if (!act && way === 'DELETE') return box.drop(code);
  if (act === 'cancel' && way === 'POST' && digest === undefined) return box.cancel(code);
  if (act === 'part' && way === 'GET' && /^\d{1,2}$/.test(digest) && n === undefined) return await box.get(code, +digest) || 404;
  if (!HASH.test(digest || '') || !/^\d{1,2}$/.test(n || '')) return 404;
  if (act === 'part' && way === 'PUT') { if (+n >= MOST) return 413; const b = await body(request, PART); return b ? box.put(code, digest, +n, b) : 413; }
  if (act === 'send' && way === 'POST') return +n >= 1 && +n <= MOST ? box.send(code, digest, +n) : 400;
  return 404;
}
export default {
  async fetch(request, env) {
    const allow = { 'Access-Control-Allow-Origin': env.SITE, Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (request.headers.get('Origin') !== env.SITE) return new Response(null, { status: 404 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...allow, 'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '7200' } });
    if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || '' })).success) return new Response(null, { status: 429, headers: allow });
    let r;
    try { r = await answer(request, env); } catch { r = 503; }
    if (typeof r === 'number') return new Response(null, { status: r, headers: allow });
    if (r instanceof ArrayBuffer || ArrayBuffer.isView(r)) return new Response(r, { headers: { ...allow, 'Content-Type': 'application/octet-stream' } });
    return r.bad ? new Response(null, { status: r.bad, headers: allow }) : Response.json(r, { headers: allow });
  }
};
