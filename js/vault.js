// The producer's side: inbox, folders, one person's record, invitations and the clear to film check.
import { h, field, toast, ask, plural, listText, saveFile } from './ui.js';
import * as store from './store.js';
import { vault, checks, clearToFilm, folderName, shootOf, shootName, shortDate, when, keepUntil, invite, log, now } from './records.js';
import { producerSigns, releasePdf, pdfName } from './release.js';
import { releaseView, ageView, sampleId, signPad, allFields } from './form.js';
import { tabs } from './home.js';
import { frame } from './edit.js';

const note = () => h('p', { class: 'draftnote' }, vault.demo ? 'Design preview with made-up people. Nothing here is saved or sent, so don’t enter real details.' : 'Practice mode. Everything here disappears when you close or reload the planner, so use made-up details. No lawyer has checked this form yet, so have one review it before you rely on it.');
const mark = ok => h('i', { class: ok ? 'yes' : 'no' }, h('span', { class: 'hide' }, ok ? 'Done: ' : 'Missing: '));
const inbox = r => r.sentAt && !(r.checked && r.countersigned);
const ready = r => checks(r).every(c => c.ok);

export function recordsPage(render) {
  const head = (t, p) => h('header', { class: 'band top' }, h('h1', null, t), h('p', null, p));
  if (!vault.open) return [head('Records', 'Releases, IDs and age records, locked with your passphrase.'), tabs('#/records'), h('main', { class: 'band' }, note(),
    h('section', { class: 'lock' }, h('h2', null, 'Records are locked'), h('p', { class: 'sub' }, vault.demo ? 'The finished site asks for your passphrase here, and locks again when you step away.' : 'Try signing a release and saving it as a PDF. Your passphrase and the encrypted vault come next.'), h('button', { class: 'main', onclick: () => { vault.open = true; render(); } }, vault.demo ? 'Open sample records' : 'Start practicing')))];
  const list = h('div'), waiting = vault.records.filter(r => !r.sentAt && !r.replaced), fresh = vault.records.filter(r => inbox(r) && !r.replaced);
  const search = q => {
    const hit = r => [r.legal, r.others, r.invitee, shootName(r), ...r.files.map(f => f.name)].join(' ').toLowerCase().includes(q.toLowerCase());
    const rows = vault.records.filter(r => r.sentAt && !inbox(r) && !r.replaced && hit(r)).sort((a, b) => a.legal.localeCompare(b.legal));
    list.replaceChildren(rows.length ? h('ul', { class: 'plans' }, rows.map(r => h('li', { class: 'plan folder' }, h('a', { href: '#/records/r/' + r.id }, h('b', null, folderName(r)), h('span', null, `Also known as ${r.others || 'no other names'}. Keep until ${keepUntil(r)}.`))))) : h('p', { class: 'sub' }, q ? 'No folder matches that.' : 'No folders yet.'));
  };
  search('');
  return [head('Records', `${plural(fresh.length, 'person')} to check`.replace('persons', 'people')), tabs('#/records'), h('main', { class: 'band' }, note(),
    !vault.records.length && h('section', null, h('p', null, 'Open one of your shoots, then tap Invite co-star or Add yourself under Not clear to film.')),
    fresh.length > 0 && h('section', null, h('h2', null, 'New, needs you'), h('ul', { class: 'plans' }, fresh.map(r => h('li', { class: 'plan' }, h('a', { href: '#/records/r/' + r.id }, h('b', null, folderName(r)), h('span', null, `Sent ${when(r.sentAt)}. ${checks(r).filter(c => !c.ok).map(c => c.fix).join('. ')}.`)), h('a', { class: 'btn', href: '#/records/r/' + r.id }, 'Check'))))),
    waiting.length > 0 && h('section', null, h('h2', null, 'Invited'), h('ul', { class: 'plans' }, waiting.map(r => h('li', { class: 'plan' }, h('a', { href: '#/join/' + r.id }, h('b', null, r.invitee), h('span', null, `${shootName(r)}. Waiting for them. Tap to see their page.`)))))),
    h('section', null, h('h2', null, 'Folders'), field('Search legal names, stage names, shoots and files', '', search), list),
    h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: () => { vault.open = false; render(); } }, 'Lock now')))];
}

export function clearBox(doc) {
  if (!vault.form) return null;
  const c = clearToFilm(doc);
  if (!vault.open) return h('section', { class: 'band clear' }, h('div', { class: 'bar' }, h('h2', null, 'Clear to film'), h('a', { class: 'btn', href: '#/records' }, 'Unlock')), h('p', { class: 'sub' }, 'Unlock your records to see who still needs an ID check or a signature, and to share footage.'));
  const why = !doc.date ? 'Set the filming date first.' : !c.people.some(r => r.me) ? 'Add your own record first.' : 'Don’t start until every line below is ticked.';
  return h('section', { class: 'band clear' + (c.ok ? ' go' : '') }, h('div', { class: 'bar' }, h('h2', null, c.ok ? 'Clear to film' : 'Not clear to film'), h('a', { class: 'btn', href: '#/records/invite/' + doc.id }, 'Invite co-star')),
    !c.people.some(r => r.me) && h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => {
      if (!vault.me) { const name = await ask({ title: 'Add yourself', text: 'You sign as performer first, then as producer.', field: 'Your legal name', action: 'Continue' }); if (!name) return; vault.me = name; }
      const own = vault.records.find(r => r.me), keep = own ? Object.fromEntries(['legal', 'dob', 'others', 'otherNames', 'idType', 'idIssuer', 'idNumber', 'idExpiry', 'front', 'back', 'checked'].map(k => [k, own[k]])) : {};
      const r = invite(doc, { ...keep, me: true, invitee: 'You', answers: { producer: vault.me, performer: own?.legal || '', stage: own?.answers.stage || '' } });
      location.hash = '#/join/' + r.id;
    } }, 'Add yourself')),
    h('p', { class: 'sub' }, c.ok ? 'Everyone listed has a checked ID and a signed release. Add anyone else who will be on camera.' : why),
    h('div', { class: 'people' }, c.people.map(r => h('div', { class: 'person' }, h('div', { class: 'bar' }, h('h3', null, (r.legal || r.invitee) + (r.me ? ' (you)' : '')), h('a', { class: 'edit', href: r.sentAt ? '#/records/r/' + r.id : '#/join/' + r.id }, r.sentAt ? 'Open' : 'Their page')),
      h('ul', null, checks(r).map(k => h('li', { class: k.ok ? null : 'todo' }, mark(k.ok), k.ok ? k.text : `${k.text}: ${k.fix[0].toLowerCase()}${k.fix.slice(1)}`))),
      ...[['no', 'Said no to'], ['talk', 'Wants to talk about']].map(([v, t]) => { const n = doc.shots.map((x, i) => r.shots[x.id] === v && i + 1).filter(Boolean); return n.length > 0 && h('p', { class: 'said' }, `${t} shot ${listText(n.map(String))}.`); })))),
    vault.demo && h('div', { class: 'after-shoot' }, h('div', null, h('h3', null, 'After the shoot'), h('p', null, 'Share unedited and finished footage with your co-stars.')), h('a', { class: 'btn', href: '#/footage/' + doc.id }, 'Footage')));
}

export function invitePage(id, render) {
  const doc = store.get(id);
  if (!doc || !vault.form) return null;
  const o = { invitee: '', answers: { producer: vault.me || '', place: '', pay: '', takedown: '' } }, a = o.answers, label = k => allFields(vault.form).find(f => f.id === k).label;
  return frame('Invite a co-star', `#/plan/${id}`, [note(),
    h('p', { class: 'sub' }, `For ${doc.name}, ${doc.date ? shortDate(doc.date) : 'no date set yet'}. They get a private link to read the shot list and release, sign, and add their ID.`),
    field('What should the page call them?', '', v => { o.invitee = v; }, { hint: 'A first name or stage name.' }),
    ...['producer', 'place'].map(k => field(label(k), a[k], v => { a[k] = v; })), ...['pay', 'takedown'].map(k => field(label(k), a[k], v => { a[k] = v; }, { rows: 3, hint: 'They can suggest a change. You see it before you sign.' })),
    h('button', { class: 'main', onclick: () => {
      if (!o.invitee.trim()) return toast('Add a name for the invitation.');
      if (!a.producer.trim()) return toast('Add your legal name as the producer.');
      const r = invite(doc, { ...o, invitee: o.invitee.trim(), drafts: { pay: a.pay, takedown: a.takedown } }); vault.open = true; vault.me ||= a.producer.trim();
      ask({ title: 'Invitation ready', text: 'The finished site gives you a link to text them. It works once and expires after 7 days. For now, you can walk through their page yourself.', action: 'See their page' }).then(y => { location.hash = y ? '#/join/' + r.id : '#/plan/' + id; });
    } }, 'Make invitation')]);
}

export function recordPage(id, render) {
  const r = vault.records.find(x => x.id === id);
  if (!r || !vault.open) return null;
  const doc = shootOf(r), changed = Object.keys(r.drafts || {}).filter(k => (r.drafts[k] || '') !== (r.answers[k] || ''));
  const label = k => allFields(vault.form).find(f => f.id === k).label, flagged = (doc?.shots || []).map((x, i) => [i + 1, x, r.shots[x.id]]).filter(x => x[2] === 'no' || x[2] === 'talk');
  const locked = !!(r.signed && r.countersigned);
  const checkBox = () => {
    let image = null, seen = false;
    return h('section', { class: 'task' }, h('h2', null, 'Check the original ID'), h('p', { class: 'sub' }, 'Do this in person, before filming. Compare the card in your hand with the photo and details here.'),
      h('label', { class: 'done' }, h('input', { type: 'checkbox', onchange: e => { seen = e.target.checked; } }), 'I looked at the original ID. The person, name, birth date and expiry date all match.'),
      signPad(vault.form.age.signed, v => { image = v; }),
      h('button', { class: 'main', onclick: () => {
        const bad = checks(r).slice(1, 3).find(c => !c.ok);
        if (bad) return toast(`${bad.fix}. This ID can’t be accepted.`);
        if (!seen || !image) return toast('Tick the box and sign first.');
        r.checked = { at: now(), by: vault.me, image }; log(r, `Original ID checked by ${vault.me}`); render(); toast('ID check recorded');
      } }, 'Record ID check'));
  };
  const signBox = () => {
    let image = null, initials = '';
    return h('section', { class: 'task' }, h('h2', null, 'Sign the release'), h('p', { class: 'sub' }, 'Signing locks this version. Any later change needs a new version signed by both of you.'),
      field(vault.form.sign.initials[1], '', v => { initials = v; }, { class: 'short' }), signPad(vault.form.sign.producer, v => { image = v; }),
      h('button', { class: 'main', onclick: async () => {
        if (!initials.trim() || !image) return toast('Add your initials and signature first.');
        try { await producerSigns(r, { image, initials: initials.trim() }); render(); toast('Release signed and locked'); } catch (e) { toast(e.message); }
      } }, 'Sign and lock'));
  };
  const save = (o, version, kind) => async () => { try { await saveFile(pdfName(r, version, kind), await releasePdf(r, o)); } catch (e) { toast(e.message); } };
  return frame(r.legal, '#/records', [note(),
    h('div', { class: 'foldername' }, h('h2', null, folderName(r)), h('p', { class: 'sub' }, `Also known as ${r.others || 'no other names'}. Keep until ${keepUntil(r)}.`)),
    h('ul', { class: 'checks' }, checks(r).map(k => h('li', { class: k.ok ? null : 'todo' }, mark(k.ok), k.ok ? k.text : `${k.text}: ${k.fix[0].toLowerCase()}${k.fix.slice(1)}`))),
    changed.length > 0 && !locked && h('div', { class: 'care' }, h('b', null, 'They changed your wording'), changed.map(k => h('p', null, `${label(k)}. You wrote: “${r.drafts[k] || 'nothing'}” They wrote: “${r.answers[k] || 'nothing'}”`))),
    flagged.length > 0 && h('div', { class: 'care' }, h('b', null, 'Shots to talk about'), flagged.map(([n, x, v]) => h('p', null, `Shot ${n}, ${x.name || 'untitled'}: ${v === 'no' ? 'they said no, so it is blocked for them.' : 'they want to talk first.'}`))),
    h('h2', null, 'Photo ID'), h('div', { class: 'ids' }, sampleId(r, 'front'), sampleId(r, 'back')),
    !r.checked && checkBox(),
    h('h2', null, 'Release'), h('details', { class: 'fold' }, h('summary', null, `Version ${r.version}, ${locked ? 'signed and locked' : 'waiting for your signature'}`), releaseView(r)),
    !locked && signBox(),
    locked && h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: save({}, r.version, 'release') }, 'Performer’s copy'), h('button', { class: 'quiet', onclick: save({ age: true }, r.version, 'release-and-age-record') }, 'Your copy, with the age record'), h('button', { class: 'quiet', onclick: async () => {
      if (!await ask({ title: 'Make a new version?', text: `Version ${r.version} stays in the folder unchanged. The new one needs both signatures, and you are not clear to film until it has them.`, action: 'Make new version' })) return;
      (r.old ||= []).push({ version: r.version, locked: r.locked }); r.version++; r.signed = r.countersigned = r.locked = r.form = null; r.sentAt = null; log(r, `Version ${r.version} started`); location.hash = '#/join/' + r.id;
    } }, 'Change the release')),
    (r.old || []).some(o => o.locked) && h('div', null, h('h3', null, 'Earlier versions'), h('div', { class: 'row' }, r.old.filter(o => o.locked).map(o => h('button', { class: 'quiet', onclick: save({ locked: o.locked }, o.version, 'release') }, `Version ${o.version} PDF`)))),
    h('h2', null, 'Age record'), h('p', { class: 'sub' }, 'Stored apart from the release and everything else. Your folder only shows them together.'),
    h('details', { class: 'fold' }, h('summary', null, 'Open age record'), ageView(r)),
    h('h2', null, 'Videos and posts'), h('ul', { class: 'lights' }, r.files.map(f => h('li', null, h('b', null, f.name), h('small', null, `Fingerprint ${f.hash}`), field('Post links', f.links, v => { f.links = v; }, { rows: 2 })))),
    h('p', { class: 'sub' }, 'Only the file name, its fingerprint and post links are kept. The video never leaves your device.'),
    h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: () => { r.files.push({ name: `sample-clip-${r.files.length + 1}.mov`, hash: 'sample fingerprint', links: '' }); log(r, 'Video file added'); render(); } }, 'Add sample video'), h('button', { class: 'quiet', onclick: save({ age: true }, r.version, 'release-and-age-record') }, 'Inspection PDF')),
    field('Where the finished videos are kept', r.copyAt, v => { r.copyAt = v; }, { placeholder: 'Such as: second drive, desk drawer' }),
    h('h2', null, 'History'), h('ul', { class: 'pl' }, r.history.map(x => h('li', null, h('b', null, x.text), h('br'), h('small', null, when(x.at))))),
    h('div', { class: 'row end' }, h('button', { class: 'danger', onclick: async () => { if (await ask({ title: 'Delete this record?', text: `You are meant to keep it until ${keepUntil(r)}. Deleting it can’t be undone.`, action: 'Delete', danger: true })) { vault.records.splice(vault.records.indexOf(r), 1); location.hash = '#/records'; } } }, 'Delete record')),
  ]);
}
