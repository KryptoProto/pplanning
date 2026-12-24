// Locks and opens data in the browser. AES-GCM with a new random number each time, and one random vault key.
// The vault key is wrapped twice: by a key made from the passphrase, and by a key made from the recovery key.
import { argon2idAsync } from '../lib/noble/argon2.js';

const te = new TextEncoder(), td = new TextDecoder('utf-8', { fatal: true });
export const text = b => td.decode(b), utf8 = s => te.encode(s);
export const random = n => crypto.getRandomValues(new Uint8Array(n));
export const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async b => hex(await crypto.subtle.digest('SHA-256', b));
const to64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), from64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const aes = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function seal(key, data, about) {
  const iv = random(12), locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(about) }, key, data));
  const out = new Uint8Array(12 + locked.length);
  out.set(iv); out.set(locked, 12);
  return out;
}
export const unseal = async (key, data, about) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12), additionalData: utf8(about) }, key, data.subarray(12)));

// Above OWASP's minimum for Argon2id, which is 19 MiB and 2 passes. A header asking for less is refused.
const KDF = { name: 'argon2id', m: 65536, t: 3, p: 1 };
const about = (h, part) => `planner-vault-key|1|${h.id}|${part}|${JSON.stringify(part === 'pass' ? [h.kdf.name, h.kdf.m, h.kdf.t, h.kdf.p, h.kdf.salt] : [h.rec.salt])}`;
async function passKey(pass, k) {
  const raw = await argon2idAsync(utf8(pass.normalize('NFKC')), from64(k.salt), { m: k.m, t: k.t, p: k.p, dkLen: 32, asyncTick: 12 });
  try { return await aes(raw); } finally { raw.fill(0); }
}
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const tidy = s => s.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
const newRecovery = () => [...random(32)].map(b => LETTERS[b & 31]).join('').match(/.{4}/g).join('-'); // 160 random bits.
async function recoveryKey(words, salt) {
  const base = await crypto.subtle.importKey('raw', utf8(tidy(words)), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: from64(salt), info: utf8('planner-vault recovery') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function readHeader(h) {
  const b64 = (s, n) => typeof s === 'string' && s.length < 200 && /^[A-Za-z0-9+/]+=*$/.test(s) && from64(s).length === n, k = h?.kdf, int = Number.isSafeInteger;
  if (h?.format !== 'planner-vault-key' || !/^[0-9a-f]{32}$/.test(h.id || '') || !int(h.rev) || h.rev < 1 || k?.name !== 'argon2id' || !int(k.m) || k.m < 19456 || k.m > 262144 || !int(k.t) || k.t < 2 || k.t > 10 || k.p !== 1 || !b64(k.salt, 16) || !b64(h.pass, 60) || !b64(h.rec?.salt, 16) || !b64(h.rec?.key, 60) || typeof h.at !== 'string') throw new Error('The vault’s key file is damaged or was made by a newer version.');
  if (h.v !== 1) throw new Error('That vault was made by a newer version of the planner. Update this site first.');
  return { format: h.format, v: 1, id: h.id, rev: h.rev, at: h.at.slice(0, 30), kdf: { name: k.name, m: k.m, t: k.t, p: 1, salt: k.salt }, pass: h.pass, rec: { salt: h.rec.salt, key: h.rec.key } };
}
async function wrap(h, raw, o) {
  if (o.pass) { h.kdf = { ...KDF, salt: to64(random(16)) }; h.pass = to64(await seal(await passKey(o.pass, h.kdf), raw, about(h, 'pass'))); }
  let words;
  if (o.recovery) { words = newRecovery(); h.rec = { salt: to64(random(16)) }; h.rec.key = to64(await seal(await recoveryKey(words, h.rec.salt), raw, about(h, 'rec'))); }
  return words;
}
export async function newVault(pass) {
  const raw = random(32), header = { format: 'planner-vault-key', v: 1, id: hex(random(16)), rev: 1, at: new Date().toISOString() };
  try { const words = await wrap(header, raw, { pass, recovery: true }); return { header, words, key: await aes(raw) }; } finally { raw.fill(0); }
}
async function rawKey(h, { pass, words }) {
  try {
    if (words != null) { if (tidy(words).length !== 32) throw 0; return await unseal(await recoveryKey(words, h.rec.salt), from64(h.rec.key), about(h, 'rec')); }
    return await unseal(await passKey(pass, h.kdf), from64(h.pass), about(h, 'pass'));
  } catch { throw new Error(words != null ? 'That recovery key doesn’t open this vault. Check each group of letters and numbers.' : 'That passphrase doesn’t open this vault. Check capital letters and spaces.'); }
}
export async function openVault(h, secret) { const raw = await rawKey(h, secret); try { return await aes(raw); } finally { raw.fill(0); } }
// Changes the passphrase, the recovery key or both. The current one has to be typed again.
export async function rekey(h, secret, o) {
  const raw = await rawKey(h, secret);
  try { const next = structuredClone(h), words = await wrap(next, raw, o); next.rev++; next.at = new Date().toISOString(); return { header: next, words }; } finally { raw.fill(0); }
}
