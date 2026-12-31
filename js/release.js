// Locks a signed release and turns it into a PDF. What both people signed is kept word for word, so later edits can't reach it.
import { vault, formFor, now, log, shortDate, when, SAID } from './records.js';
import { pointText } from './formparts.js';
import { Pdf, plain } from './pdf.js';

const hash = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
// The shots as they were shown, each with its answer, are part of what is signed. A release signed before that has no list, and its fingerprint stays as it was.
const signedPart = r => ({ version: r.version, form: formFor(r), answers: r.answers, ...(r.shown && { shots: r.shown.map(x => ({ ...x, said: r.shots[x.id] })) }), ...(r.extra && { extra: r.extra }) });
const wording = r => JSON.stringify(sorted(signedPart(r)));

export const signedHash = r => hash(wording(r));
export async function performerSigns(r, sig, shown) {
  r.shown = shown ? structuredClone(shown) : null;
  r.form = structuredClone(formFor(r));
  r.signed = { ...sig, at: now(), hash: await signedHash(r) };
}
export async function producerSigns(r, sig) {
  if (r.signed.hash && r.signed.hash !== await signedHash(r)) throw new Error('Something in this release changed after they signed, so it can’t be locked. Start a new version.');
  const countersigned = { ...sig, at: now() }, content = JSON.stringify(sorted({ ...signedPart(r), signed: r.signed, countersigned }));
  r.locked = { content, hash: await hash(content) }; r.countersigned = countersigned;
  log(r, `Release version ${r.version} signed by both and locked. Fingerprint ${r.locked.hash.slice(0, 12)}`);
}
export const content = r => r.locked ? JSON.parse(r.locked.content) : { ...signedPart(r), signed: r.signed, countersigned: r.countersigned };
// Keeps what one person signed when a new version starts before the other has signed.
export async function halfSigned(r) { if (r.locked || !r.signed) return null; const content = JSON.stringify(sorted({ ...signedPart(r), signed: r.signed })); return { content, hash: await hash(content) }; }

export const howSigned = x => x.method === 'typed' ? `Signed by typing their name: ${x.typed}` : x.method === 'attached' ? 'Signed with an attached picture, which the signer confirmed is their own signature' : 'Signed by hand on the screen';
const zone = t => t ? `${when(t)} ${new Date(t).toLocaleTimeString('en-US', { timeZoneName: 'short' }).split(' ').at(-1)}` : '';
async function put(pdf, f, a, indent, no = '') {
  const v = a[f.id], line = async (label, value) => {
    const name = f.bare ? no : `${no}${label.replace(/:$/, '')}: `, x = no ? 0 : indent;
    if (!value || plain(String(value).replace(/\s/g, ' '))) return pdf.text(`${name}${value || 'Left blank'}`, { indent: x, bold: true });
    if (name) await pdf.text(name.trim(), { indent: x, bold: true, after: 1, keep: 16 });
    await pdf.text(value, { indent, bold: true });
  };
  if (f.type === 'either') for (const o of f.options) {
    await pdf.text(`[${v === o.value ? 'X' : '  '}] ${o.label}${o.text ? ' ' + o.text : ''}`, { indent, bold: v === o.value });
    if (v === o.value) for (const x of o.fields || []) await put(pdf, x, a, indent + 20);
  } else if (f.type === 'tick') await pdf.text(`[${v ? 'X' : '  '}] ${f.label}${v && a[f.id + 'More'] ? `: ${a[f.id + 'More']}` : ''}`, { indent, bold: !!v });
  else await line(f.label, f.type === 'date' ? v && shortDate(v) : v);
}
async function signature(pdf, label, x) {
  await pdf.text(label, { bold: true, keep: 110, after: 2 });
  if (!x) return pdf.text('Not signed.');
  await pdf.picture(x.image, 210, 70); pdf.rule();
  await pdf.text(`Signed ${zone(x.at)}.${x.initials ? ` Initials: ${x.initials}.` : ''}${x.method ? ` ${howSigned(x)}.` : ''}`, { after: 16 });
}
async function agePages(pdf, r, f, photos) {
  pdf.page();
  await pdf.text(f.title, { size: 19, bold: true, after: 3 }); await pdf.text(f.notes.join('. ') + '.', { grey: .35 }); await pdf.text(f.text, { after: 12 });
  const v = ageValues(r);
  for (const [k, l, hint] of f.rows) { await pdf.text(l + (hint ? ` (${hint})` : ''), { size: 9, grey: .35, after: 0, keep: 20 }); await pdf.text(v[k] || 'Not filled in', { bold: true, after: 7 }); }
  if (photos.length) { await pdf.text('Copy of the photo ID', { bold: true, keep: 260 }); for (const p of photos) await pdf.picture(p, 300, 230); pdf.space(8); }
  await pdf.text(`[${r.front ? 'X' : '  '}] ${f.attached[0]}`); await pdf.text(`[${r.copyAt ? 'X' : '  '}] ${f.attached[1]}${r.copyAt ? `: ${r.copyAt}` : ''}`, { after: 14 });
  await signature(pdf, f.signed, r.checked);
}
export const ageValues = r => ({ legal: r.legal, dob: r.dob && shortDate(r.dob), others: r.others, idKind: [r.idType, r.idIssuer].filter(Boolean).join(', '), idNumber: r.idNumber, idExpiry: r.idExpiry && shortDate(r.idExpiry), checkedAt: r.checked && zone(r.checked.at), made: r.answers.date && shortDate(r.answers.date), titles: r.files.map(x => x.name).join('\n'), links: r.files.map(x => x.links).filter(Boolean).join('\n') });

// The site's own form, filled in. Only the co-star signs it.
export const extraBlanks = (extra, facts) => extra.intro.replace('{creator}', facts.creator);
export const extraRow = (k, v) => k === 'dob' ? v && shortDate(v) : v;
async function extraPart(pdf, form, x) {
  const e = form.extra;
  await pdf.text(e.title, { size: 16, bold: true, after: 8 }); await pdf.text(extraBlanks(e, x.facts), { after: 6 });
  for (const p of e.points) await pdf.text(`• ${p}`, { indent: 12, after: 4 });
  pdf.space(6); await pdf.text(e.idTitle, { bold: true, after: 5, keep: 40 });
  for (const [k, l] of e.rows) await pdf.text(`${l}: ${extraRow(k, x.facts[k]) || 'Left blank'}`, { after: 3 });
  pdf.space(6); await pdf.text(e.end, { after: 10 });
  await signature(pdf, e.sign, x.signed);
}
export async function extraPdf(r) {
  if (r.locked && r.locked.hash !== await hash(r.locked.content)) throw new Error('This release no longer matches its fingerprint, so no PDF was made.');
  const c = content(r), pdf = new Pdf({ title: c.form.extra.title, band: vault.practice ? 'PRACTICE COPY WITH MADE-UP DETAILS, NOT A REAL RELEASE' : '', foot: `Signed with release version ${c.version}` });
  await extraPart(pdf, c.form, c.extra);
  return pdf.blob();
}

// The performer's copy never includes the age record. `locked` can be an earlier version from the same folder.
export async function releasePdf(r, { age = false, locked = r.locked, photos = [] } = {}) {
  if (locked && locked.hash !== await hash(locked.content)) throw new Error('This release no longer matches its fingerprint, so no PDF was made.');
  const c = locked ? JSON.parse(locked.content) : content(r), f = c.form, done = !!(c.signed && c.countersigned);
  const pdf = new Pdf({ title: f.title, band: vault.practice ? 'PRACTICE COPY WITH MADE-UP DETAILS, NOT A REAL RELEASE' : done ? '' : 'NOT SIGNED BY BOTH YET', foot: `Version ${c.version}${locked ? `. Fingerprint ${locked.hash.slice(0, 16)}` : ''}` });
  await pdf.text(f.title, { size: 21, bold: true, after: 3 }); await pdf.text(f.notes.join('. ') + '.', { grey: .35, after: f.shoot ? 5 : 10 });
  if (f.shoot) await pdf.text(`Shoot: ${f.shoot}`, { bold: true, after: 10 });
  for (const p of f.parts) {
    if (p.title) { pdf.space(6); await pdf.text(p.title, { size: 14, bold: true, after: 6, keep: 40 }); }
    for (const i of p.items) {
      const indent = i.n ? 20 : 0;
      const text = pointText(f, i, c.answers);
      if (text) await pdf.text(`${i.n ? i.n + '. ' : ''}${text}`, { keep: i.fields ? 20 : 0 });
      for (const [j, x] of (i.fields || []).entries()) await put(pdf, x, c.answers, indent, !i.text && i.n && j === 0 ? `${i.n}. ` : '');
    }
  }
  if (c.shots?.length) {
    pdf.space(6); await pdf.text('Shot list and answers', { size: 14, bold: true, after: 6, keep: 40 });
    for (const [i, x] of c.shots.entries()) {
      await pdf.text(`${i + 1}. ${x.name || 'Untitled shot'}`, { bold: true, after: 1, keep: 32 });
      if (x.what) await pdf.text(x.what, { indent: 20, after: 1, keep: 16 });
      await pdf.text(`Answer: ${SAID[x.said] || 'None'}`, { indent: 20, bold: true, after: 7 });
    }
  }
  pdf.space(8); await pdf.text(f.sign.title, { size: 14, bold: true, after: 6, keep: 130 }); await pdf.text(f.sign.text, { after: 12 });
  await signature(pdf, f.sign.performer, c.signed); await signature(pdf, f.sign.producer, c.countersigned);
  if (c.extra) { pdf.page(); await extraPart(pdf, f, c.extra); }
  if (age) await agePages(pdf, r, f.age, photos);
  return pdf.blob();
}
export const pdfName = (r, version, kind) => `${kind}-${r.answers.date || 'undated'}-v${version}.pdf`;
