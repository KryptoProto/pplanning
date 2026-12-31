// Works out which parts of the release form are in use, and numbers them.
const CORE = new Set(['performer', 'stage', 'producer', 'date', 'place', 'limits']);
const inside = i => (i.fields || []).flatMap(f => [f, ...(f.options || []).flatMap(o => o.fields || [])]);
// The people, date and place, and the consent section, are part of every release.
export const always = p => p.items.some(i => inside(i).some(f => CORE.has(f.id)));
export const partOn = p => always(p) || !p.off;
export const itemOn = (p, i) => !i.off || (always(p) && !i.own);
const blank = i => i.own && !(i.text || i.fields?.[0]?.label || '').trim();
const live = form => form.parts.filter(partOn).map(p => [p, p.items.filter(i => itemOn(p, i) && !blank(i))]).filter(([, items]) => items.length);
const numbered = form => live(form).flatMap(([, items]) => items.filter(i => i.n));
export const numberOf = (form, i) => numbered(form).indexOf(i) + 1;
export const order = form => numbered(form).map(i => i.id).join(' ');
export function inUse(form) {
  let n = 0;
  const parts = live(form).map(([p, items]) => ({ title: p.title, items: items.map(i => ({ ...(i.n && { n: ++n }), ...(i.text && { text: i.text }), ...(i.fields && { fields: i.fields }) })) }));
  // {point:name} in a choice becomes the number of the point that holds that answer, so it stays right after a reorder. If that point is off, its sentence goes.
  const at = id => parts.flatMap(p => p.items).find(i => inside(i).some(f => f.id === id))?.n;
  const fill = t => t.replace(/[^.!?]*\{point:(\w+)\}[^.!?]*[.!?]?/g, (s, id) => at(id) ? s.replaceAll(`{point:${id}}`, at(id)) : '').trim();
  const point = f => f.options ? { ...f, options: f.options.map(o => ({ ...o, ...(o.text && { text: fill(o.text) }) })) } : f;
  for (const p of parts) for (const i of p.items) if (i.fields) i.fields = i.fields.map(point);
  return structuredClone({ title: form.title, notes: form.notes, parts, sign: form.sign, age: form.age, ...(form.extra && !form.extra.off && { extra: form.extra }) });
}
// A site can have its own short form for co-stars. Its wording is imported like the release, never kept in this code.
// It's needed when the release lets the footage go on that site, or doesn't ask where it may go.
export function wantsExtra(form, a) {
  if (!form.extra) return false;
  const asked = form.parts.some(p => p.items.some(i => (i.fields || []).some(f => f.id === 'where')));
  return !asked || a.where === 'any' || (a.where === 'only' && !!a[form.extra.site]);
}
// Sentences the site's form repeats are left out of the release while both are signed. On its own, the release keeps them.
export function pointText(form, i, a) {
  if (!i.text || !wantsExtra(form, a)) return i.text;
  return form.extra.covers.reduce((t, s) => t.replace(s, ' '), i.text).replace(/ {2,}/g, ' ').trim() || i.text;
}
// Points that mention other points by number, when those numbers may have changed since the wording was last checked.
export const mentions = (form, i) => (i.text?.match(/\b[1-9]\d?\b/g) || []).some(x => +x <= form.parts.flatMap(p => p.items).filter(q => q.n).length);
export const stale = form => live(form).flatMap(([p, items]) => items.filter(i => mentions(form, i) && i.seen !== order(form)).map(i => [p, i]));
