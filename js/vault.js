// The producer's side: inbox, folders, one person's record, invitations and the clear to film check.
import { h, field, toast, ask, menu, plural, listText, saveFile, pickFile, today } from './ui.js';
import { sha256 } from '../lib/noble/sha2.js';
import * as locker from './locker.js';
import { hex } from './crypt.js';
import { openFirst, lockScreen, inTheWay, vaultTools, plainWarning } from './lockscreen.js';
import { differs } from './idcard.js';
import * as store from './store.js';
import { vault, checks, clearToFilm, folderName, shootOf, shootName, shortDate, when, keepUntil, invite, log, now, idFacts, idChecked, formOf, formFor } from './records.js';
import { producerSigns, releasePdf, pdfName } from './release.js';
import { releaseView, ageView, idPhoto, signPad, allFields, input, answerText } from './form.js';
import { tabs } from './home.js';
import { frame } from './edit.js';

const note = () => h('p', { class: 'draftnote' }, vault.demo ? 'Design preview with made-up people. Nothing here is saved or sent, so don’t enter real details.' : 'A lawyer still needs to check your release and how you keep these records before you rely on them.');
// The co-star only sees their own page. Everyone else's records leave memory, and coming back needs the passphrase.
// An invitation nobody has filled in or signed holds nothing that must be kept, so it needs no typed DELETE.
async function erase(r, done) {
  const bare = !r.sentAt && !r.signed && !r.front && !r.back && !r.old?.length;
  const yes = await ask(bare ? { title: r.me ? `Take yourself off ${shootName(r)}?` : `Delete the invitation for ${r.invitee}?`, text: r.me ? 'You haven’t signed or sent anything yet. Anything you typed there is deleted.' : `They haven’t signed or sent anything for ${shootName(r)}. Anything typed there is deleted.`, action: 'Delete', danger: true }
    : { title: 'Delete this record for good?', text: `You are meant to keep it until ${keepUntil(r)}. This deletes the release, age record and ID photos from this device and Google Drive. Only a backup could bring them back.`, field: 'Type DELETE to confirm', action: 'Delete', danger: true });
  if (bare ? !yes : yes?.toUpperCase() !== 'DELETE') return;
  if (vault.demo) vault.records.splice(vault.records.indexOf(r), 1); else try { await locker.remove(r); } catch (e) { return toast(e.message); }
  location.hash = '#/records'; done?.(); toast(bare ? 'Deleted' : 'Record deleted');
}
async function handOver(r) {
  if (vault.demo) { location.hash = '#/join/' + r.id; return; }
  try { await locker.sweep(); } catch (e) { return toast(e.message); }
  vault.handed = r.id; vault.records = [r]; locker.dropPhotos(); location.hash = '#/join/' + r.id;
}
// Reads the video in pieces, so even a very large one can be fingerprinted without leaving the device.
async function fingerprint(file, say) {
  const sum = sha256.create(), step = 4 * 2 ** 20;
  for (let at = 0; at < file.size; at += step) { sum.update(new Uint8Array(await file.slice(at, at + step).arrayBuffer())); say(Math.floor(Math.min(at + step, file.size) / file.size * 100)); locker.touch(); }
  return hex(sum.digest());
}
const mark = ok => h('i', { class: ok ? 'yes' : 'no' }, h('span', { class: 'hide' }, ok ? 'Done: ' : 'Missing: '));
const inbox = r => r.sentAt && !(idChecked(r) && r.countersigned);
const ready = r => checks(r).every(c => c.ok);

// Goes straight to a shoot, so there's nothing to look for.
function startHere() {
  const t = today(), live = store.all('shoot').filter(d => !d.archived && !vault.records.some(r => r.shoot === d.id)).sort((a, b) => ((a.date || '9999') < t) - ((b.date || '9999') < t) || (a.date || '9999').localeCompare(b.date || '9999')).slice(0, 5);
  if (!live.length) return !store.all('shoot').length && h('section', null, h('h2', null, 'Add people to a shoot'), h('p', { class: 'sub' }, 'Make a shoot first. Then you can add yourself and your co-stars to it.'), h('a', { class: 'btn', href: '#/' }, 'Go to Shoots'));
  return h('section', null, h('h2', null, 'Add people to a shoot'), h('ul', { class: 'plans' }, live.map(d => h('li', { class: 'plan' }, h('a', { href: `#/plan/${d.id}/at/clear` }, h('b', null, d.name), h('span', null, `${d.date ? shortDate(d.date) : 'No date yet'}. Nobody added yet.`)), h('a', { class: 'btn', 'aria-label': `Add people to ${d.name}`, href: `#/plan/${d.id}/at/clear` }, 'Add people')))));
}
// What goes on every release. It's kept with the locked records, because it includes your legal name.
const draftsIn = form => allFields(form).filter(f => f.by === 'draft'), topDrafts = form => form.parts.flatMap(p => p.items).flatMap(i => i.fields || []).filter(f => f.by === 'draft');
const usualFor = (doc, me) => { const last = !me && vault.records.filter(r => r.shoot === doc.id && !r.me).at(-1)?.answers; return Object.fromEntries(['place', ...draftsIn(formOf(doc)).map(f => f.id)].map(k => [k, last?.[k] || vault.usual[k] || ''])); };
const remember = (form, a) => { for (const k of ['place', ...draftsIn(form).map(f => f.id)]) if (!vault.usual[k] && a[k]) vault.usual[k] = a[k]; };
// Payment and similar terms, as written or chosen by the producer.
const terms = (form, a) => topDrafts(form).map(f => f.options ? h('div', { class: 'terms' }, h('h3', null, form.parts.flatMap(p => p.items).find(i => i.fields?.includes(f)).text || f.label), input(f, a, () => {})) : field(f.label, a[f.id], v => { a[f.id] = v; }, { rows: 3, hint: 'They can suggest a change. You see it before you sign.' }));
function formBox() {
  const f = formOf(), points = f.parts.flatMap(p => p.items).filter(i => i.n).length, ask = k => allFields(vault.form).find(x => x.id === k).label;
  return h('section', null, h('h2', null, 'Your release form'), h('p', { class: 'sub' }, `${f.title} is loaded, with ${plural(points, 'numbered point')}, signatures and an age record. Every shoot gets it by itself, so you don’t need to import it again.`),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/form/main' }, 'Edit the form')),
    h('details', { class: 'fold' }, h('summary', null, 'Your usual details'), h('div', { class: 'task' }, h('p', { class: 'sub' }, 'These are filled in on every new release. You can change them each time.'), field(ask('producer'), vault.me || '', v => { vault.me = v.trim() || null; }), field(ask('place'), vault.usual.place, v => { vault.usual.place = v; }), terms(f, vault.usual))));
}

export function recordsPage(render) {
  const head = (t, p) => h('header', { class: 'band top' }, h('h1', null, t), h('p', null, p));
  if (!vault.open) return [head('Records', 'Releases, IDs and age records, locked with your passphrase.'), tabs('#/records'), h('main', { class: 'band' }, note(),
    lockScreen(render))];
  const first = inTheWay(render);
  if (first) return [head('Records', 'One thing first.'), h('main', { class: 'band' }, first)];
  const list = h('div'), waiting = vault.records.filter(r => !r.sentAt && !r.replaced), fresh = vault.records.filter(r => inbox(r) && !r.replaced);
  const search = q => {
    const hit = r => [r.legal, r.others, r.invitee, shootName(r), ...r.files.map(f => f.name)].join(' ').toLowerCase().includes(q.toLowerCase());
    const rows = vault.records.filter(r => r.sentAt && !inbox(r) && !r.replaced && hit(r)).sort((a, b) => a.legal.localeCompare(b.legal));
    list.replaceChildren(rows.length ? h('ul', { class: 'plans' }, rows.map(r => h('li', { class: 'plan folder' }, h('a', { href: '#/records/r/' + r.id }, h('b', null, folderName(r)), h('span', null, `Also known as ${r.others || 'no other names'}. Keep until ${keepUntil(r)}.`))))) : h('p', { class: 'sub' }, q ? 'No folder matches that.' : 'No folders yet.'));
  };
  search('');
  return [head('Records', !vault.records.length ? 'Nobody added yet.' : !fresh.length ? 'Nobody is waiting for you.' : fresh.length === 1 ? '1 person needs you.' : `${fresh.length} people need you.`), tabs('#/records'), h('main', { class: 'band' }, note(),
    startHere(),
    fresh.length > 0 && h('section', null, h('h2', null, 'New, needs you'), h('ul', { class: 'plans' }, fresh.map(r => h('li', { class: 'plan' }, h('a', { href: '#/records/r/' + r.id }, h('b', null, folderName(r)), h('span', null, `Sent ${when(r.sentAt)}. ${checks(r).filter(c => !c.ok).map(c => c.fix).join('. ')}.`)), h('a', { class: 'btn', href: '#/records/r/' + r.id }, 'Check'))))),
    waiting.length > 0 && h('section', null, h('h2', null, 'Invited'), h('ul', { class: 'plans' }, waiting.map(r => h('li', { class: 'plan' }, h('a', { href: vault.demo || r.me ? '#/join/' + r.id : '#/records', onclick: e => { if (!vault.demo && !r.me) { e.preventDefault(); handOver(r); } } }, h('b', null, r.invitee), h('span', null, r.me ? `${shootName(r)}. Tap to finish your own details.` : `${shootName(r)}. Waiting for them. Tap to hand them this device.`)), menu(`More for ${r.invitee}`, [['Delete', () => erase(r, render), true]]))))),
    h('section', null, h('h2', null, 'Folders'), field('Search legal names, stage names, shoots and files', '', search), list),
    formBox(),
    vaultTools(render),
    h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: () => { if (vault.demo) { vault.open = false; render(); } else locker.lock(); } }, 'Lock now')))];
}

export function clearBox(doc, render) {
  if (!vault.form) return null;
  // The words "Clear to film" appear only when every check has been made and has passed. Any other state gets a different heading.
  if (!vault.open) {
    const [why, go] = !vault.demo && locker.damaged() ? ['The records on this device can’t be read right now, so the planner can’t check IDs or releases. Don’t start filming yet.', 'Open Records']
      : !vault.demo && !locker.made() ? ['Your records aren’t set up on this device, so nobody’s ID or release was checked. Set them up first. Don’t start filming yet.', 'Set up records']
      : ['Your records are locked, so the planner can’t check IDs or releases. Unlock them to run the check. Don’t start filming yet.', 'Unlock to check'];
    return h('section', { id: 'clear', class: 'band clear' }, h('h2', null, 'Not checked yet'), h('p', { class: 'sub' }, why), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => openFirst(`#/plan/${doc.id}/at/clear`, 'Unlock', render) }, go), h('button', { class: 'quiet', onclick: () => openFirst(`#/records/invite/${doc.id}`, 'Unlock and invite', render) }, 'Invite co-star')));
  }
  const c = clearToFilm(doc), unsure = !vault.demo && (locker.unread() > 0 || !!locker.other());
  if (unsure) c.ok = false;
  const why = unsure ? 'Some of your records couldn’t be opened or joined, so this check can’t pass. Open Records to see why.' : !doc.date ? 'Set the filming date first.' : !c.people.some(r => r.me) ? 'Add your own record first.' : 'Don’t start until every line below is ticked.';
  return h('section', { id: 'clear', class: 'band clear' + (c.ok ? ' go' : '') }, h('div', { class: 'bar' }, h('h2', null, c.ok ? 'Clear to film' : 'Not ready to film'), h('a', { class: 'btn', href: '#/records/invite/' + doc.id }, 'Invite co-star')),
    !c.people.some(r => r.me) && h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => {
      if (!vault.me) { const name = await ask({ title: 'Add yourself', text: 'You sign as performer first, then as producer.', field: 'Your legal name', action: 'Continue' }); if (!name) return; vault.me = name; }
      const own = vault.records.find(r => r.me), keep = own ? Object.fromEntries(['legal', 'dob', 'others', 'otherNames', 'idType', 'idIssuer', 'idNumber', 'idExpiry', 'front', 'back', 'scan'].map(k => [k, own[k]])) : {};
      try { for (const k of ['front', 'back']) if (typeof keep[k] === 'string') keep[k] = await locker.copyPhoto(keep[k], doc.id); } catch (e) { return toast(e.message); }
      const r = invite(doc, { ...keep, me: true, invitee: 'You', answers: { ...usualFor(doc, true), producer: vault.me, performer: own?.legal || '', stage: own?.answers.stage || '' } });
      if (own && idChecked(own)) r.checked = { ...own.checked, of: idFacts(r) };
      location.hash = '#/join/' + r.id;
    } }, 'Add yourself')),
    h('p', { class: 'sub' }, c.ok ? 'Everyone listed has a checked ID and a signed release. Add anyone else who will be on camera.' : why),
    h('p', { class: 'sub' }, h('a', { href: '#/form/' + doc.id }, doc.form ? 'This shoot’s own release form' : 'Release form for this shoot')),
    h('div', { class: 'people' }, c.people.map(r => h('div', { class: 'person' }, h('div', { class: 'bar' }, h('h3', null, (r.legal || r.invitee) + (r.me ? ' (you)' : '')), r.sentAt || r.me ? h('a', { class: 'edit', href: r.sentAt ? '#/records/r/' + r.id : '#/join/' + r.id }, r.sentAt ? 'Open' : 'Your page') : h('button', { class: 'quiet', onclick: () => handOver(r) }, vault.demo ? 'Their page' : 'Hand over')),
      h('ul', null, checks(r).map(k => h('li', { class: k.ok ? null : 'todo' }, mark(k.ok), k.ok ? k.text : `${k.text}: ${k.fix[0].toLowerCase()}${k.fix.slice(1)}`))),
      ...[['no', 'Said no to'], ['talk', 'Wants to talk about']].map(([v, t]) => { const n = doc.shots.map((x, i) => r.shots[x.id] === v && i + 1).filter(Boolean); return n.length > 0 && h('p', { class: 'said' }, `${t} shot ${listText(n.map(String))}.`); })))),
    vault.demo && h('div', { class: 'after-shoot' }, h('div', null, h('h3', null, 'After the shoot'), h('p', null, 'Share unedited and finished footage with your co-stars.')), h('a', { class: 'btn', href: '#/footage/' + doc.id }, 'Footage')));
}

export function invitePage(id, render) {
  const doc = store.get(id);
  if (!doc || !vault.form || !vault.open) return null;
  const o = { invitee: '', answers: { producer: vault.me || '', ...usualFor(doc) } }, a = o.answers, form = formOf(doc), label = k => allFields(form).find(f => f.id === k).label;
  return frame('Invite a co-star', `#/plan/${id}`, [note(),
    h('p', { class: 'sub' }, `For ${doc.name}, ${doc.date ? shortDate(doc.date) : 'no date set yet'}. ${vault.demo ? 'They get a private link to' : 'On this device, they'} read the shot list and release, sign, and add their ID.`),
    field('What should the page call them?', '', v => { o.invitee = v; }, { hint: 'A first name or stage name.' }),
    ...['producer', 'place'].map(k => field(label(k), a[k], v => { a[k] = v; })), terms(form, a),
    h('p', { class: 'sub' }, doc.form ? 'This shoot has its own version of the release.' : 'This shoot uses your main release form.', ' ', h('a', { href: '#/form/' + id }, 'See or change it')),
    h('button', { class: 'main', onclick: () => {
      if (!o.invitee.trim()) return toast('Add a name for the invitation.');
      if (!a.producer.trim()) return toast('Add your legal name as the producer.');
      const r = invite(doc, { ...o, invitee: o.invitee.trim(), drafts: Object.fromEntries(draftsIn(form).map(f => [f.id, a[f.id] || ''])) }); vault.me ||= a.producer.trim(); remember(form, a);
      ask(vault.demo ? { title: 'Invitation ready', text: 'The live site gives you a link to text them. For now, you can walk through their page yourself.', action: 'See their page' } : { title: `Hand this device to ${r.invitee}?`, text: 'They fill in their details, read and sign the release, and photograph their ID. Your other records lock, and you need your passphrase to get back in.', action: 'Hand over' }).then(y => { if (y) handOver(r); else location.hash = '#/plan/' + id; });
    } }, 'Make invitation')]);
}

export function recordPage(id, render) {
  const r = vault.records.find(x => x.id === id);
  if (!r || !vault.open) return null;
  const doc = shootOf(r), changed = Object.keys(r.drafts || {}).filter(k => (r.drafts[k] || '') !== (r.answers[k] || ''));
  const form = formFor(r), label = k => allFields(form).find(f => f.id === k)?.label || k, said = (k, v) => answerText(allFields(form).find(f => f.id === k), v), flagged = (doc?.shots || []).map((x, i) => [i + 1, x, r.shots[x.id]]).filter(x => x[2] === 'no' || x[2] === 'talk');
  const locked = !!(r.signed && r.countersigned);
  const checkBox = () => {
    let sig = null, seen = false;
    return h('section', { class: 'task' }, h('h2', null, 'Check the original ID'), h('p', { class: 'sub' }, 'Do this in person, before filming. Compare the card in your hand with the photo and details here.'),
      h('dl', { class: 'rows' }, [['Legal name', r.legal], ['Date of birth', shortDate(r.dob)], ['ID', [r.idType, r.idIssuer].filter(Boolean).join(', ')], ['ID number', r.idNumber], ['Expires', shortDate(r.idExpiry)]].map(([a, b]) => h('div', null, h('dt', null, a), h('dd', null, b)))),
      r.scan && (differs(r).length ? h('div', { class: 'care' }, h('b', null, 'The barcode doesn’t match'), h('p', null, differs(r).join('. ') + '.')) : h('p', { class: 'sub' }, 'The barcode on the back matches these details. A barcode alone doesn’t prove an ID is real.')),
      h('label', { class: 'done' }, h('input', { type: 'checkbox', onchange: e => { seen = e.target.checked; } }), 'I looked at the original ID. The person, name, birth date and expiry date all match.'),
      signPad(form.age.signed, v => { sig = v; }, vault.me || r.answers.producer),
      h('button', { class: 'main', onclick: () => {
        const bad = checks(r).slice(1, 3).find(c => !c.ok);
        if (bad) return toast(`${bad.fix}. This ID can’t be accepted.`);
        if (!seen || !sig) return toast('Tick the box and sign first.');
        r.checked = { at: now(), by: vault.me || r.answers.producer, ...sig, of: idFacts(r) }; log(r, `Original ID checked by ${r.checked.by}`); render(); toast('ID check recorded');
      } }, 'Record ID check'));
  };
  const signBox = () => {
    let sig = null, initials = '';
    return h('section', { class: 'task' }, h('h2', null, 'Sign the release'), h('p', { class: 'sub' }, 'Signing locks this version. Any later change needs a new version signed by both of you.'),
      field(form.sign.initials[1], '', v => { initials = v; }, { class: 'short' }), signPad(form.sign.producer, v => { sig = v; }, r.answers.producer),
      h('button', { class: 'main', onclick: async () => {
        if (!initials.trim() || !sig) return toast('Add your initials and signature first.');
        try { await producerSigns(r, { ...sig, initials: initials.trim() }); render(); toast('Release signed and locked'); } catch (e) { toast(e.message); }
      } }, 'Sign and lock'));
  };
  const save = (o, version, kind) => async () => {
    try {
      if (o.age && !vault.demo && !await plainWarning()) return;
      const photos = o.age ? (await Promise.all(['front', 'back'].map(k => typeof r[k] === 'string' ? locker.photo(r[k]) : null))).filter(Boolean) : [];
      await saveFile(pdfName(r, version, kind), await releasePdf(r, { ...o, photos }));
    } catch (e) { toast(e.message); }
  };
  return frame(r.legal, '#/records', [note(),
    h('div', { class: 'foldername' }, h('h2', null, folderName(r)), h('p', { class: 'sub' }, `Also known as ${r.others || 'no other names'}. Keep until ${keepUntil(r)}.`)),
    h('ul', { class: 'checks' }, checks(r).map(k => h('li', { class: k.ok ? null : 'todo' }, mark(k.ok), k.ok ? k.text : `${k.text}: ${k.fix[0].toLowerCase()}${k.fix.slice(1)}`))),
    changed.length > 0 && !locked && h('div', { class: 'care' }, h('b', null, 'They changed your wording'), changed.map(k => h('p', null, `${label(k)}. You put: “${said(k, r.drafts[k]) || 'nothing'}” They put: “${said(k, r.answers[k]) || 'nothing'}”`))),
    flagged.length > 0 && h('div', { class: 'care' }, h('b', null, 'Shots to talk about'), flagged.map(([n, x, v]) => h('p', null, `Shot ${n}, ${x.name || 'untitled'}: ${v === 'no' ? 'they said no, so it is blocked for them.' : 'they want to talk first.'}`))),
    h('h2', null, 'Photo ID'), h('div', { class: 'ids' }, idPhoto(r, 'front'), idPhoto(r, 'back')),
    !idChecked(r) && checkBox(),
    h('h2', null, 'Release'), h('details', { class: 'fold' }, h('summary', null, `Version ${r.version}, ${locked ? 'signed and locked' : 'waiting for your signature'}`), releaseView(r)),
    !locked && signBox(),
    locked && h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: save({}, r.version, 'release') }, 'Performer’s copy'), h('button', { class: 'quiet', onclick: save({ age: true }, r.version, 'release-and-age-record') }, 'Your copy, with the age record'), h('button', { class: 'quiet', onclick: async () => {
      if (!await ask({ title: 'Make a new version?', text: `Version ${r.version} stays in the folder unchanged. The new one needs both signatures, and the shoot isn’t ready to film until it has them.`, action: 'Make new version' })) return;
      (r.old ||= []).push({ version: r.version, locked: r.locked }); r.version++; r.signed = r.countersigned = r.locked = r.form = null; r.sentAt = null; log(r, `Version ${r.version} started`); if (r.me) location.hash = '#/join/' + r.id; else handOver(r);
    } }, 'Change the release')),
    (r.old || []).some(o => o.locked) && h('div', null, h('h3', null, 'Earlier versions'), h('div', { class: 'row' }, r.old.filter(o => o.locked).map(o => h('button', { class: 'quiet', onclick: save({ locked: o.locked }, o.version, 'release') }, `Version ${o.version} PDF`)))),
    h('h2', null, 'Age record'), h('p', { class: 'sub' }, 'Stored apart from the release and everything else. Your folder only shows them together.'),
    h('details', { class: 'fold' }, h('summary', null, 'Open age record'), ageView(r)),
    h('h2', null, 'Videos and posts'), h('ul', { class: 'lights' }, r.files.map(f => h('li', null, h('b', null, f.name), h('small', null, `Fingerprint ${f.hash}`), field('Post links', f.links, v => { f.links = v; }, { rows: 2 })))),
    h('p', { class: 'sub' }, 'Only the file name, its fingerprint and post links are kept. The video never leaves your device. Choose it from Files, because Photos may hand over a converted copy with a different fingerprint.'),
    h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: async e => {
      const b = e.currentTarget;
      if (vault.demo) r.files.push({ name: `sample-clip-${r.files.length + 1}.mov`, hash: 'sample fingerprint', links: '' });
      else {
        const f = await pickFile('');
        if (!f) return;
        b.disabled = true;
        try { r.files.push({ name: f.name, hash: await fingerprint(f, n => { b.textContent = `Reading ${n}%`; }), links: '' }); } catch { b.disabled = false; b.textContent = 'Add video'; return toast('That video could not be read.'); }
      }
      log(r, `Video file added: ${r.files.at(-1).name}`); render();
    } }, vault.demo ? 'Add sample video' : 'Add video'), h('button', { class: 'quiet', onclick: save({ age: true }, r.version, 'release-and-age-record') }, 'Inspection PDF')),
    field('Where the finished videos are kept', r.copyAt, v => { r.copyAt = v; }, { placeholder: 'Such as: second drive, desk drawer' }),
    h('h2', null, 'History'), h('ul', { class: 'pl' }, r.history.map(x => h('li', null, h('b', null, x.text), h('br'), h('small', null, when(x.at))))),
    h('div', { class: 'row end' }, h('button', { class: 'danger', onclick: () => erase(r) }, 'Delete record')),
  ]);
}
