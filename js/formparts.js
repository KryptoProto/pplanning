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
  return structuredClone({ title: form.title, notes: form.notes, parts, sign: form.sign, age: form.age });
}
// Points that mention other points by number, when those numbers may have changed since the wording was last checked.
export const mentions = (form, i) => (i.text?.match(/\b[1-9]\d?\b/g) || []).some(x => +x <= form.parts.flatMap(p => p.items).filter(q => q.n).length);
export const stale = form => live(form).flatMap(([p, items]) => items.filter(i => mentions(form, i) && i.seen !== order(form)).map(i => [p, i]));
