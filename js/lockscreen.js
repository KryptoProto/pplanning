// Making, unlocking, backing up and changing the vault.
import { h, OTHER, field, toast, ask, plural, saveFile, pickFile, today } from './ui.js';
import { vault, shortDate, shootName, filmDate } from './records.js';
import * as locker from './locker.js';
import * as drive from './drive.js';
import { Pdf } from './pdf.js';

const LEAST = 15;
let making = null, words = null, forgot = false, restoring = null;
export const busyWords = () => words || making;
const run = (e, text, f) => { // One tap at a time, with the button saying what is happening.
  const b = e.submitter || e.currentTarget, was = b.textContent;
  if (b.disabled) return;
  b.disabled = true; b.textContent = text;
  return f().catch(x => toast(x.message)).finally(() => { b.disabled = false; b.textContent = was; });
};
const secret = (label, set, o = {}) => { const f = field(label, '', set, { type: 'password', ...o }); f.querySelector('input').setAttribute('spellcheck', 'false'); return f; };
const show = box => h('label', { class: 'show' }, h('input', { type: 'checkbox', onchange: e => { for (const i of box().querySelectorAll('[data-secret]')) i.type = e.target.checked ? 'text' : 'password'; } }), 'Show what I type');
const mark = f => { f.querySelector('input').dataset.secret = ''; return f; };
const weak = (a, b) => a.length < LEAST ? `Use at least ${LEAST} characters. Four or more unrelated words work well.` : new Set(a.toLowerCase()).size < 8 ? 'That passphrase repeats itself too much. Use unrelated words.' : a !== b ? 'The two passphrases don’t match.' : '';

function newPass(button, text, go) {
  let a = '', b = '';
  const form = h('form', { class: 'task', autocomplete: 'off', onsubmit: e => { e.preventDefault(); const w = weak(a, b); if (w) return toast(w); run(e, 'Making your key', () => go(a)); } },
    mark(secret('New passphrase', v => { a = v; }, { hint: `At least ${LEAST} characters. Four or more unrelated words are strong and easy to type.` })), mark(secret('Type it again', v => { b = v; })), show(() => form),
    h('p', { class: 'sub' }, text), h('button', { class: 'main' }, button));
  return form;
}
async function wordsPdf(w) {
  const p = new Pdf({ title: 'Recovery key', foot: 'Keep this page somewhere safe, away from your devices' });
  await p.text('Recovery key', { size: 21, bold: true, after: 8 });
  await p.text('This key opens your shoot planner records if you forget your passphrase. Anyone who has it and your files can read them.', { after: 16 });
  await p.text(w, { size: 17, bold: true, after: 16 });
  await p.text(`Made ${shortDate(today())}. Making a new recovery key stops this one from working.`);
  return p.blob();
}
function showWords(render) {
  let typed = '';
  return h('section', { class: 'task' }, h('h2', null, 'Your recovery key'), h('p', null, 'If you forget your passphrase, this is the only other way to open your records. Nobody can reset it for you.'),
    h('p', { class: 'keywords' }, words), h('p', { class: 'sub' }, 'Print it or write it down, and keep it away from your phone. It won’t be shown again.'),
    h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: e => run(e, 'Making the page', async () => saveFile('recovery-key.pdf', await wordsPdf(words))) }, 'Save a page to print')),
    field('Type the last 4 characters to show you have it', '', v => { typed = v; }, { class: 'short' }),
    h('button', { class: 'main', onclick: () => { if (typed.trim().toUpperCase() !== words.slice(-4)) return toast('Those aren’t the last 4 characters.'); words = making = null; opened(render); toast('Your records are ready'); } }, 'I have it'));
}

function restoreBox(render) {
  let pass = '', key = '';
  const { file, report } = restoring, back = () => { restoring = null; render(); };
  if (report) return h('section', { class: 'task' }, h('h2', null, 'This backup is good'), h('p', null, `Every file in it opened. It holds ${plural(report.people, 'record')} and ${plural(report.photos, 'ID photo')}, made ${shortDate(report.made.slice(0, 10))}.`),
    h('p', { class: 'sub' }, locker.made() ? report.mine ? 'Restoring adds anything missing here. Nothing newer is replaced, and records you deleted stay deleted.' : 'It comes from a different vault. Restoring adds its records to this one, locked with this vault’s passphrase.' : 'Restoring puts the whole vault on this device, with the passphrase it had when the backup was made.'),
    h('div', { class: 'row' }, h('button', { class: 'main', onclick: e => run(e, 'Restoring', async () => { const r = await locker.restore(report); restoring = null; render(); toast(`Backup restored. ${plural(r.n, report.mine || !r.skipped ? 'locked file' : 'record')} added.`); }) }, 'Restore'), h('button', { class: 'quiet', onclick: back }, 'Leave things as they are')));
  const form = h('form', { class: 'task', onsubmit: e => { e.preventDefault(); run(e, 'Checking every file', async () => { restoring = { file, report: await locker.readBackup(file, key.trim() ? { words: key } : { pass }) }; render(); }); } },
    h('h2', null, 'Check a backup'), h('p', { class: 'sub' }, 'The planner opens every file in the backup first. Nothing changes until you choose to restore.'),
    mark(secret('Passphrase the backup was made with', v => { pass = v; })), field('Or its recovery key', '', v => { key = v; }), show(() => form),
    h('div', { class: 'row' }, h('button', { class: 'main' }, 'Check backup'), h('button', { type: 'button', class: 'quiet', onclick: back }, 'Cancel')));
  return form;
}
const chooseBackup = render => async () => { const f = await pickFile(''); if (f) { restoring = { file: f }; render(); } };

// The page to open once records are open. It's kept through setup and a Google sign-in, and dropped if you go somewhere else.
const NEXT = 'planner-next';
export const goNext = to => { sessionStorage.setItem(NEXT, to); location.hash = '#/records'; };
export const dropNext = () => sessionStorage.removeItem(NEXT);
const opened = render => { const to = sessionStorage.getItem(NEXT); dropNext(); if (/^#\/(plan|records)\//.test(to || '')) location.hash = to; else render(); };
// Asks for the passphrase where you are, then opens the page you wanted.
export async function openFirst(to, action, render) {
  if (vault.demo) { vault.open = true; if (location.hash === to) render(); else location.hash = to; return; }
  if (!locker.made() || locker.damaged()) return goNext(to);
  for (let text = 'Your records are locked.'; ;) {
    const pass = await ask({ title: 'Type your passphrase', text, field: 'Passphrase', secret: true, action, other: 'I forgot it' });
    if (pass === OTHER) { forgot = true; return goNext(to); }
    if (!pass) return;
    toast('Unlocking');
    try { await locker.unlock({ pass }); } catch (e) { text = e.message; continue; }
    if (location.hash === to) render(); else location.hash = to;
    return;
  }
}
// Records made on another device have to be found before a new set is started here. This says what that is waiting for.
function looking() {
  const { phase, text } = drive.status;
  const [title, why, action, run] = phase === 'signin' ? ['Sign in to Google Drive again', 'Google signs you out after about an hour. The planner needs to check your Drive for records you already have. Then you can set them up here.', 'Sign in again', drive.signIn]
    : phase === 'offline' ? ['No connection to Google Drive', 'The planner needs to check your Drive for records you already have. It tries again when you’re back online.', 'Try again', drive.sync]
    : phase === 'error' ? ['Google Drive could not be checked', text, 'Try again', drive.sync]
    : ['Checking Google Drive for your records', 'This only takes a moment. You can set up your records right after.'];
  return h('div', { id: 'looking', role: 'status' }, h('div', { class: action ? 'care' : 'checking' }, h('b', null, title), h('p', null, why)), action && h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => run() }, action)));
}

export function lockScreen(render) {
  if (restoring) return restoreBox(render);
  if (vault.demo) return h('section', { class: 'lock' }, h('h2', null, 'Records are locked'), h('p', { class: 'sub' }, 'The live site asks for your passphrase here, and locks again when you step away.'), h('button', { class: 'main', onclick: () => { vault.open = true; render(); } }, 'Open sample records'));
  if (locker.damaged()) return h('div', { class: 'care' }, h('b', null, 'The records on this device can’t be read right now'), h('p', null, 'Nothing was deleted. Close the planner and open it again. If this stays, use another device or a backup.'));
  if (!locker.made()) {
    const wait = drive.ready && drive.linked() && !drive.status.looked;
    return h('div', null, h('h2', null, 'Set up your records'), h('p', { class: 'sub' }, 'Releases, IDs and age records are encrypted on this device before they are saved or sent to your Drive. Only your passphrase or recovery key opens them.'),
      wait ? looking()
        : [!drive.linked() && h('p', { class: 'care' }, 'If you already set this up on another device, connect Google Drive on the Shoots page first instead of starting again.'),
          newPass('Set up records', 'Your passphrase is never saved or sent anywhere. If you lose both it and your recovery key, nobody can open your records.', async pass => { making = true; try { words = await locker.create(pass); } catch (e) { making = null; throw e; } render(); })],
      h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: chooseBackup(render) }, 'Restore a backup')));
  }
  let pass = '', key = '', next = '', again = '';
  const form = forgot ? h('form', { class: 'task', onsubmit: e => { e.preventDefault(); const w = weak(next, again); if (w) return toast(w); run(e, 'Opening', async () => { await locker.change({ words: key }, { pass: next }); await locker.unlock({ pass: next }); forgot = false; opened(render); toast('New passphrase set'); }); } },
    h('h2', null, 'Use your recovery key'), field('Recovery key', '', v => { key = v; }, { placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX' }), mark(secret('New passphrase', v => { next = v; }, { hint: `At least ${LEAST} characters.` })), mark(secret('Type it again', v => { again = v; })), show(() => form),
    h('div', { class: 'row' }, h('button', { class: 'main' }, 'Open and set passphrase'), h('button', { type: 'button', class: 'quiet', onclick: () => { forgot = false; render(); } }, 'Back')))
    : h('form', { class: 'task', onsubmit: e => { e.preventDefault(); if (!pass) return toast('Type your passphrase.'); run(e, 'Unlocking', async () => { await locker.unlock({ pass }); opened(render); }); } },
      h('h2', null, 'Records are locked'), mark(secret('Passphrase', v => { pass = v; })), show(() => form), h('button', { class: 'main' }, 'Unlock'),
      h('button', { type: 'button', class: 'quiet', onclick: () => { forgot = true; render(); } }, 'I forgot my passphrase'));
  return h('div', null, form, h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: chooseBackup(render) }, 'Restore a backup')));
}
// Shown in place of the records page while a new key is waiting to be written down or a backup is being checked.
export const inTheWay = render => words ? showWords(render) : restoring ? restoreBox(render) : null;
export const wordsShowing = () => !!words;
export const dropWords = () => { words = making = restoring = null; forgot = false; };

async function indexPdf() {
  const p = new Pdf({ title: 'Index of records', band: 'CONFIDENTIAL', foot: `Index of records, made ${shortDate(today())}` });
  await p.text('Index of records', { size: 21, bold: true, after: 3 }); await p.text('By legal name, cross-referenced to other names and titles.', { grey: .35, after: 14 });
  for (const r of vault.records.filter(x => x.sentAt).sort((a, b) => a.legal.localeCompare(b.legal))) {
    await p.text(r.legal, { size: 13, bold: true, after: 1, keep: 50 });
    await p.text(`Other names: ${r.others || 'none given'}`, { after: 1 }); await p.text(`Shoot: ${shootName(r)}, ${shortDate(filmDate(r))}`, { after: 1 });
    await p.text(`Titles and files: ${r.files.map(f => f.name).join(', ') || 'none yet'}`, { after: 1 }); await p.text(`Posts: ${r.files.map(f => f.links).filter(Boolean).join(', ') || 'none yet'}`, { after: 12 });
  }
  return p.blob();
}
export const plainWarning = () => ask({ title: 'Save an unlocked copy?', text: 'This PDF isn’t encrypted. Anyone who gets the file can read the ID and personal details in it.', action: 'Save PDF' });

export function vaultTools(render) {
  if (!locker.isOpen()) return null;
  let old = '';
  const cur = () => mark(secret('Current passphrase', v => { old = v; }));
  const last = locker.lastBackup();
  return h('section', null,
    drive.ready && !drive.linked() && h('div', { class: 'care' }, h('b', null, 'These records are only on this device'), h('p', null, 'Connect Google Drive on the Shoots page, or save a backup below. A browser can clear a site’s data if you don’t open it for a while.')),
    locker.other() && joinBox(render),
    locker.unread() > 0 && h('div', { class: 'care' }, h('b', null, `${plural(locker.unread(), 'locked file')} could not be opened`), h('p', null, 'It may be damaged. Nothing was deleted. Restoring a backup can bring back a good copy.')),
    h('h2', null, 'Backup and keys'), h('p', { class: 'sub' }, `One encrypted file with every record, to keep outside Google. ${last ? `Last made ${shortDate(last)}.` : 'You haven’t made one on this device yet.'}`),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: e => run(e, 'Making the backup', async () => { if (await saveFile(`records-backup-${today()}.bin`, await locker.backup())) { await locker.noteBackup(today()); render(); } }) }, 'Save encrypted backup'), h('button', { class: 'quiet', onclick: chooseBackup(render) }, 'Check or restore a backup'),
      h('button', { class: 'quiet', onclick: async e => { const t = e.currentTarget; if (await plainWarning()) run({ currentTarget: t }, 'Making the PDF', async () => saveFile(`records-index-${today()}.pdf`, await indexPdf())); } }, 'Index PDF')),
    h('details', { class: 'fold' }, h('summary', null, 'Change passphrase'), cur(), newPass('Change passphrase', 'Your other devices use the new one after they next save to Google Drive. Backups you already made keep the old one.', async pass => { await locker.change({ pass: old }, { pass }); render(); toast('Passphrase changed'); })),
    h('details', { class: 'fold' }, h('summary', null, 'Make a new recovery key'), h('div', { class: 'task' }, h('p', { class: 'sub' }, 'The old one stops working here. It still opens backups you already made.'), cur(), h('button', { class: 'main', onclick: e => run(e, 'Making your key', async () => { words = await locker.change({ pass: old }, { recovery: true }); render(); }) }, 'Make new recovery key'))));
}
function joinBox(render) {
  let pass = '';
  return h('form', { class: 'task', onsubmit: e => { e.preventDefault(); run(e, 'Joining', async () => { await locker.joinRival({ pass }); render(); drive.sync(); toast('Everything is in one vault now'); }); } },
    h('h2', null, 'You have a second set of records in Google Drive'), h('p', { class: 'sub' }, 'It was set up on another device. Until you join them, the records on this device are not saved to Drive. Joining keeps both, and this device then uses the other passphrase.'), mark(secret('Passphrase from the other device', v => { pass = v; })), h('button', { class: 'main' }, 'Join them'));
}
