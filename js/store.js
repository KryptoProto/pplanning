// Local copy of every plan. Each save raises `rev`, which the sync step will compare.
import { toast } from './ui.js';
const docs = new Map(), dirty = new Set();
let db, timer;
export let kept = true;

const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function open() {
  try {
    const o = indexedDB.open('planner', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('docs', { keyPath: 'id' });
    db = await req(o);
    for (const d of await req(db.transaction('docs').objectStore('docs').getAll())) docs.set(d.id, d);
    navigator.storage?.persist?.().catch(() => {});
  } catch { kept = false; }
}
export const get = id => docs.get(id);
export const unsaved = () => dirty.size > 0;
export const any = () => docs.size > 0;
export const all = kind => [...docs.values()].filter(d => d.kind === kind);

let heard = () => {}, elsewhere = () => {};
// Tabs on one device share what they save, so an old tab can't write over a newer plan.
const tabs = globalThis.BroadcastChannel ? new BroadcastChannel('planner') : null;
export const otherTab = f => { elsewhere = f; };
if (tabs) tabs.onmessage = async ({ data }) => {
  if (!db || !Array.isArray(data)) return;
  let any = false;
  for (const id of data) {
    if (dirty.has(id)) continue;
    const d = await req(db.transaction('docs').objectStore('docs').get(id));
    if (dirty.has(id)) continue;
    const old = docs.get(id);
    if (!d) docs.delete(id);
    else if (old) { for (const k of Object.keys(old)) delete old[k]; Object.assign(old, d); } else docs.set(id, d);
    any ||= id !== 'sync';
  }
  if (any) { clearTimeout(timer); timer = setTimeout(() => elsewhere(), 200); }
};
export const listen = f => { heard = f; };
// Written straight away, because a page that is closing can't finish a write.
let queued = false, writing = Promise.resolve();
export function put(doc) { docs.set(doc.id, doc); dirty.add(doc.id); if (!queued) { queued = true; queueMicrotask(flush); } }
export function save(doc) {
  doc.rev = (doc.rev || 0) + 1;
  doc.updated = new Date().toISOString();
  put(doc);
  heard();
}
// Swaps in a version from Drive. The object stays the same, so an open page or an Undo can't bring the old one back.
export function replace(doc) {
  const old = docs.get(doc.id);
  if (old) { for (const k of Object.keys(old)) delete old[k]; Object.assign(old, doc); }
  put(old || doc);
}
export function drop(id) { docs.delete(id); dirty.add(id); return flush(); }
export function remove(id) { const p = drop(id); heard(); return p; }
export function flush() { queued = false; const p = write(); writing = Promise.all([writing, p]); return writing; }
async function write() {
  if (!db || !dirty.size) return;
  const ids = [...dirty];
  dirty.clear();
  try {
    const t = db.transaction('docs', 'readwrite'), st = t.objectStore('docs');
    for (const id of ids) docs.has(id) ? st.put(docs.get(id)) : st.delete(id);
    const end = new Promise((ok, no) => { t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error); });
    t.commit?.();
    await end;
    tabs?.postMessage(ids);
  } catch {
    ids.forEach(i => dirty.add(i));
    toast('This device could not save your last change. Free up space, then try again.', 'Try again', flush);
  }
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
