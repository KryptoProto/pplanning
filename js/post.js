// Invitation links. What travels through the online inbox is locked on the way in both directions:
// the invitation with a key from the link itself, and the answers to a key that only the producer's vault holds.
import { INBOX } from './config.js';
import { seal, unseal, random, sha256, utf8, text, aes } from './crypt.js';
import { allFields, unanswered } from './form.js';
import { extraFacts } from './records.js';
import { wantsExtra } from './formparts.js';
import { validEmail } from './footage.js';

export const to64 = b => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const from64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const code = () => to64(random(32));
export class Offline extends Error { constructor() { super('The online inbox can’t be reached right now. Check your connection and try again.'); } }
export class Refused extends Error { constructor(status) { super(status === 429 ? 'Too many tries at once. Wait a minute, then try again.' : 'The online inbox did not accept that. Try again in a moment.'); this.status = status; } }

export async function talk(way, path, bearer, body) {
  let r, data;
  try {
    r = await fetch(INBOX + path, { method: way, headers: { Authorization: 'Bearer ' + bearer, ...(body && { 'Content-Type': 'application/octet-stream' }) }, body, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(body || /\/part\//.test(path) ? 180e3 : 30e3) });
    data = !r.ok || r.status === 204 ? null : r.headers.get('Content-Type')?.includes('json') ? await r.json() : new Uint8Array(await r.arrayBuffer());
  } catch { throw new Offline(); }
  if (r.status === 503) throw new Offline();
  if (!r.ok) throw new Refused(r.status);
  return data;
}

// The link's secret makes three separate things: the key for the invitation, the code that allows sending, and the key for a half-finished draft.
export async function keysOf(id, secret) {
  const base = await crypto.subtle.importKey('raw', from64(secret), 'HKDF', false, ['deriveBits']);
  const make = async use => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: utf8(id), info: utf8('shoot-inbox|1|' + use) }, base, 256));
  return { box: await aes(await make('invitation')), send: to64(await make('send')), draft: await aes(await make('draft')) };
}
export const LINK = /^#\/i\/([0-9a-f]{32})(?:\.([\w-]{43}))?$/;
const invite = id => `shoot-inbox|1|invitation|${id}`;
export const lockInvite = async (key, id, v) => to64(await seal(key, utf8(JSON.stringify(v)), invite(id)));
export const openInvite = async (key, id, box) => JSON.parse(text(await unseal(key, from64(box), invite(id))));

const EC = { name: 'ECDH', namedCurve: 'P-256' };
export async function newKeys() {
  const k = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  return { open: to64(await crypto.subtle.exportKey('pkcs8', k.privateKey)), lock: to64(await crypto.subtle.exportKey('raw', k.publicKey)) };
}
async function shared(mine, theirs, once, lock, id) {
  const base = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine, 256), 'HKDF', false, ['deriveBits']), salt = new Uint8Array(130);
  salt.set(once); salt.set(lock, 65);
  return aes(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8(`shoot-inbox|1|answers|${id}`) }, base, 256));
}
const answers = id => `shoot-inbox|1|answers|${id}`;
export async function lockTo(lock64, id, data) {
  const lock = from64(lock64), k = await crypto.subtle.generateKey(EC, false, ['deriveBits']), once = new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey));
  const body = await seal(await shared(k.privateKey, await crypto.subtle.importKey('raw', lock, EC, false, []), once, lock, id), data, answers(id)), out = new Uint8Array(65 + body.length);
  out.set(once); out.set(body, 65);
  return out;
}
export async function openWith(open64, lock64, id, data) {
  const once = data.slice(0, 65), mine = await crypto.subtle.importKey('pkcs8', from64(open64), EC, false, ['deriveBits']);
  return unseal(await shared(mine, await crypto.subtle.importKey('raw', once, EC, false, []), once, from64(lock64), id), data.subarray(65), answers(id));
}

const PERSON = ['legal', 'dob', 'others', 'otherNames', 'idType', 'idIssuer', 'idNumber', 'idExpiry', 'email'], SCAN = ['name', 'first', 'last', 'dob', 'expiry', 'number', 'issuer', 'type'];
// Details, then both photos, each with its length in front.
export function bundle(r, front, back) {
  const o = { v: r.form.extra ? 3 : r.shown ? 2 : 1, person: Object.fromEntries(PERSON.map(k => [k, r[k] || ''])), scan: r.scan ? Object.fromEntries(SCAN.map(k => [k, r.scan[k] || ''])) : null, answers: r.answers, shots: r.shots, signed: r.signed, ...(r.extra && { extra: r.extra.signed }) };
  const list = [utf8(JSON.stringify(o)), front, back], out = new Uint8Array(list.reduce((n, b) => n + 4 + b.length, 0)), v = new DataView(out.buffer);
  let at = 0;
  for (const b of list) { v.setUint32(at, b.length); out.set(b, at + 4); at += 4 + b.length; }
  return out;
}
// The width and height a picture claims, read without opening it.
function measure(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && v.getUint32(0) === 0x89504e47) return ['png', v.getUint32(16), v.getUint32(20)];
  if (b.length < 100 || v.getUint16(0) !== 0xffd8) return [];
  for (let at = 2; at + 9 < b.length;) {
    if (b[at] !== 255) return [];
    const m = b[at + 1];
    if (m >= 0xc0 && m <= 0xc3) return ['jpeg', v.getUint16(at + 7), v.getUint16(at + 5)];
    at += 2 + v.getUint16(at + 2);
  }
  return [];
}
const picture = (b, kinds, most) => { const [kind, w, t] = measure(b); return kinds.includes(kind) && w > 0 && t > 0 && w <= most && t <= most; };
const words = (o, keys, most) => Object.fromEntries(keys.map(k => { if (typeof (o[k] ?? '') !== 'string' || (o[k] || '').length > most) throw new Error(`“${k}” is too long or isn’t text`); return [k, o[k] || '']; }));
const day = v => /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v));
// Takes apart what arrived and keeps only what the form and the invitation allow. Anything else is refused.
export function readBundle(data, sent) {
  const list = [], v = new DataView(data.buffer, data.byteOffset, data.byteLength), no = t => { throw new Error(t); };
  for (let at = 0; list.length < 3;) { if (at + 4 > data.length) no('part of it is missing'); const n = v.getUint32(at); if (at + 4 + n > data.length) no('part of it is missing'); list.push(data.slice(at + 4, at + 4 + n)); at += 4 + n; if (list.length === 3 && at !== data.length) no('it has something extra in it'); }
  const o = JSON.parse(text(list[0])), form = sent.form, fields = allFields(form);
  if (o.v !== (sent.v || 1)) no('it came from a different version of the planner');
  const person = words(o.person, PERSON, 600), a = {};
  if (!person.legal.trim() || !day(person.dob) || !day(person.idExpiry) || !person.idNumber.trim() || (person.email && !validEmail(person.email))) no('some details are missing');
  const allowed = new Set([...fields.flatMap(f => [f.id, f.id + 'More']), 'date', 'producer', 'place', 'performer', 'stage', 'creator']);
  for (const [k, x] of Object.entries(o.answers)) { if (!allowed.has(k) || !(typeof x === 'boolean' || (typeof x === 'string' && x.length <= 5000))) no('an answer doesn’t belong to your form'); a[k] = x; }
  // What the producer wrote can't come back different.
  const fixed = new Set(['date', 'producer', 'place', 'creator', ...form.parts.flatMap(p => p.items).flatMap(i => i.fields || []).filter(f => f.by === 'producer').flatMap(f => allFields({ parts: [{ items: [{ fields: [f] }] }] }).flatMap(x => [x.id, x.id + 'More']))]);
  for (const k of fixed) if ((a[k] || '') !== (sent.answers[k] || '')) no('something you wrote came back changed');
  if (a.performer !== person.legal || unanswered(form, a).length) no('the release isn’t fully filled in');
  const shots = {}; for (const { id } of sent.shots) { if (!['ok', 'talk', 'no'].includes(o.shots[id])) no('a shot has no answer'); shots[id] = o.shots[id]; }
  const signature = s => {
    const pic = typeof s?.image === 'string' && s.image.length < 2e6 && s.image.match(/^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+=*)$/);
    if (!pic || !picture(from64(pic[1]), ['png', 'jpeg'], 2500) || !['drawn', 'typed', 'attached'].includes(s.method) || !/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(s.at) || isNaN(Date.parse(s.at))) no('a signature is missing or damaged');
    return { image: s.image, method: s.method, at: s.at, ...(s.method === 'typed' && words(s, ['typed'], 600)) };
  };
  const signed = { ...signature(o.signed), hash: o.signed.hash, initials: words(o.signed, ['initials'], 20).initials };
  if (!/^[0-9a-f]{64}$/.test(signed.hash)) no('the signature is missing or damaged');
  if (!signed.initials.trim()) no('the initials are missing');
  if (!!o.extra !== wantsExtra(form, a)) no(o.extra ? 'it has a form that wasn’t asked for' : `the ${form.extra.name} is missing`);
  // What that form says comes from their details and your account name, so it can't differ from either.
  const extra = o.extra ? { facts: extraFacts({ ...person, answers: a }), signed: signature(o.extra) } : null;
  for (const b of list.slice(1)) if (b.length > 6e6 || !picture(b, ['jpeg'], 6000)) no('an ID photo is damaged');
  return { person, scan: o.scan ? words(o.scan, SCAN, 300) : null, answers: a, shots, signed, extra, front: list[1], back: list[2] };
}
export const STEP = 2 ** 20, MOST = 12;
export { sha256 };
