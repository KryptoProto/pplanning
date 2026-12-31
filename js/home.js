import { h, OTHER, longDate, today, plural, listText, ask, menu, toast, pickFile, saveFile } from './ui.js';
import { vault } from './records.js';
import * as locker from './locker.js';
import * as drive from './drive.js';
import * as store from './store.js';
import { updateBox } from './update.js';
import { missing, copyPlan, newPlan, importFile, importPhotos, exportFile, backupFile } from './model.js';

export const tabs = here => h('nav', { 'aria-label': 'Main' }, h('div', null,
  [['#/', 'Shoots'], ['#/refs', 'References'], ['#/library', 'Gear'], ...(vault.form ? [['#/records', 'Records']] : [])].map(([to, t]) => h('a', { href: to, 'aria-current': to === here ? 'page' : null }, t))));

async function start(from) {
  const name = await ask({ title: 'New shoot', field: 'Shoot name', action: 'Create shoot', value: from.name.replace(/\s*template$/i, '') });
  if (!name) return;
  const d = copyPlan(from, 'shoot', name);
  store.save(d);
  location.hash = `#/plan/${d.id}/details`;
}
async function blank(kind) {
  const name = await ask({ title: kind === 'shoot' ? 'New blank shoot' : 'New template', field: 'Name', action: 'Create' });
  if (!name) return;
  const d = newPlan(kind, name);
  store.save(d);
  location.hash = `#/plan/${d.id}`;
}
async function bring(render) {
  const f = await pickFile();
  if (!f) return;
  try { const text = await f.text(), p = importFile(text), bad = p === 'form' ? 0 : await importPhotos(text); await store.flush(); render(); if (p === 'form') { location.hash = '#/records'; return toast(/"shoot-form-extra"/.test(text) ? 'Form for co-stars added' : /"shoot-form-update"/.test(text) ? 'Release form updated' : 'Release form added'); } if (bad) return toast(`${plural(bad, 'photo')} in that file could not be read.`); toast(p.length ? `Imported ${plural(p.length, 'plan')}` : 'You already have everything in that file.'); }
  catch (e) { await ask({ title: 'Nothing was imported', text: `${e.message} You chose ${f.name}.`, action: 'Close' }); }
}
export function planMenu(doc, render) {
  const again = () => { location.hash = '#/'; render(); };
  const flip = () => { doc.archived = !doc.archived; store.save(doc); again(); };
  const file = () => { flip(); toast(doc.archived ? 'Archived' : 'Back in your list', 'Undo', flip); };
  return menu(`More for ${doc.name}`, [
    ['Edit name and date', () => { location.hash = `#/plan/${doc.id}/details`; }],
    ['Duplicate', () => { const d = copyPlan(doc, doc.kind, doc.name + ' copy'); store.save(d); again(); toast(`Created ${d.name}`); }],
    doc.kind === 'shoot' && ['Save as template', () => { const d = copyPlan(doc, 'template', doc.name + ' template'); store.save(d); again(); toast(`Created ${d.name}`); }],
    ['Export file', async () => saveFile(doc.name.replace(/[^\w -]/g, '') + '.json', await exportFile(doc))],
    [doc.archived ? 'Move out of archive' : 'Archive', file],
    ['Delete', async () => {
      const shoot = doc.kind === 'shoot', kept = shoot && (locker.holds(doc.id) || vault.records.some(r => r.shoot === doc.id)), linked = drive.linked();
      const yes = await ask({ title: `Delete ${doc.name}?`, danger: true, action: 'Delete', other: kept && !doc.archived && 'Archive instead', text: [
        kept && `This shoot has a release or ID records. They stay in Records${linked ? ' and in Google Drive' : ''}, but they lose their link to this plan.${doc.archived ? '' : ' Archiving is safer: it only moves the shoot out of your list.'}`,
        `This deletes the ${shoot ? 'plan' : 'template'}${linked ? ' from this device and your other devices, and moves its plan file to the trash in Google Drive' : ' from this device'}. Its reference pictures and recordings go too, unless another plan uses them. You can’t undo this here.`,
        shoot && linked && 'Its folder in Google Drive stays, with any footage in it. If you don’t need it, delete the folder in Google Drive.',
      ] });
      if (yes === OTHER) return file();
      if (yes) { await store.remove(doc.id); again(); toast('Deleted'); }
    }, true],
  ]);
}

export function driveBox() {
  const { phase, text } = drive.status, n = drive.waiting(), left = n ? `${plural(n, 'change')} waiting on this device.` : '';
  const at = drive.lastSaved() && new Date(drive.lastSaved()).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const say = !drive.linked() ? 'Not connected. Your plans are only on this device.' : { busy: text || 'Saving to Google Drive.', ok: n ? left : !store.all('shoot').length && !store.all('template').length ? 'Connected. There are no plans on this device or in your Drive yet.' : `Everything is saved to Google Drive. Last checked ${at}.`, offline: `You’re offline. ${left || 'Nothing is waiting.'} Saving starts again when you reconnect.`, signin: `Sign in once more to keep saving. You then stay signed in on this device. ${left}`, error: `${text} ${left}` }[phase];
  return [h('h2', null, 'Google Drive'), h('p', { class: phase === 'error' ? 'care' : 'sub', role: 'status' }, say), drive.linked() && h('p', { class: 'sub' }, drive.account()),
    drive.status.shared.length > 0 && h('div', { class: 'care' }, h('b', null, 'Someone else can open part of your Drive folder'), h('p', null, `${listText(drive.status.shared)} ${drive.status.shared.length === 1 ? 'is' : 'are'} shared in Google Drive. Only an Unedited or Edited folder should ever be shared. Open Google Drive and remove the other people.`)),
    h('div', { class: 'row' }, phase === 'signin' ? h('button', { class: 'main', onclick: drive.signIn }, drive.linked() ? 'Sign in again' : 'Connect Google Drive') : h('button', { class: 'quiet', disabled: phase === 'busy', onclick: () => drive.sync() }, 'Save now'),
      drive.linked() && h('button', { class: 'quiet', onclick: async () => { const yes = await ask({ title: 'Disconnect this device?', text: 'Plans stay on this device and in your Google Drive. They stop updating each other. If you lost a device, disconnect all of them, which also ends the planner’s access at Google.', action: 'Disconnect', other: 'All my devices' }); if (yes) try { await drive.disconnect(yes === OTHER); toast(yes === OTHER ? 'All devices disconnected' : 'Disconnected'); } catch { toast('The sign-in helper can’t be reached. Try again when you’re online.'); } } }, 'Disconnect'))];
}
async function backUp(render) {
  if (!await saveFile(`planner-backup-${today()}.json`, await backupFile())) return;
  store.save({ ...store.get('last-backup'), id: 'last-backup', kind: 'device', at: today() });
  render();
}
const progress = d => d.shots.length ? `${d.shots.filter(x => x.done).length} of ${d.shots.length} filmed` : 'No shots yet';
function gaps(d) {
  const m = missing(d);
  if (!m.length) return h('p', { class: 'gap-ok' }, `Nothing missing from the plan.${vault.form && d.kind === 'shoot' ? ' IDs and releases are checked inside the shoot.' : ''}`);
  return h('div', { class: 'gaps' }, h('b', null, 'Still missing'), h('ul', null, m.slice(0, 4).map(x =>
    h('li', null, h('a', { href: `#/plan/${d.id}/${x.jump ? 'at/' + x.jump : x.to}` }, x.text))), m.length > 4 && h('li', null, `And ${m.length - 4} more`)));
}
export function home(render) {
  const shoots = store.all('shoot'), t = today();
  const live = shoots.filter(d => !d.archived).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.created.localeCompare(b.created));
  const next = live.find(d => d.date >= t) || live.find(d => !d.date) || live.at(-1);
  const rest = live.filter(d => d !== next), old = [...shoots, ...store.all('template')].filter(d => d.archived), temps = store.all('template').filter(d => !d.archived);
  const row = d => h('li', { class: 'plan' }, h('a', { href: `#/plan/${d.id}` }, h('b', null, d.name),
    h('span', null, d.kind === 'template' ? plural(d.shots.length, 'shot') : `${d.date ? longDate(d.date) : 'No date'}, ${progress(d).toLowerCase()}`)), planMenu(d, render));
  const nextShot = next?.shots.find(x => !x.done);

  return [
    h('header', { class: 'band top' }, next ? [
      h('div', { class: 'bar' }, h('p', { class: 'when' }, next.date ? longDate(next.date) : 'No date yet'), planMenu(next, render)),
      h('h1', null, h('a', { href: `#/plan/${next.id}` }, next.name)),
      h('p', null, progress(next)),
      gaps(next),
      h('div', { class: 'row' }, h('a', { class: 'btn dark', href: `#/plan/${next.id}` }, 'Open plan'),
        nextShot && next.shots.some(x => x.done) && h('a', { class: 'btn line', href: `#/plan/${next.id}/at/${nextShot.id}` }, `Go to shot ${next.shots.indexOf(nextShot) + 1}`)),
    ] : [
      h('h1', null, 'Plan your first shoot'),
      h('p', null, temps.length ? 'Start one from a template below.' : 'Import your template file, or start with an empty plan.'),
      !temps.length && h('div', { class: 'row' }, h('button', { class: 'btn dark', onclick: () => bring(render) }, 'Import file'), h('button', { class: 'btn line', onclick: () => blank('shoot') }, 'Start empty')),
    ]),
    tabs('#/'),
    h('main', { class: 'band' },
      !store.kept && h('p', { class: 'care' }, 'This browser is not letting the planner save. Changes last until you close the page.'),
      rest.length > 0 && h('section', null, h('h2', null, 'Other shoots'), h('ul', { class: 'plans' }, rest.map(row))),
      h('section', null, h('h2', null, 'Templates'),
        temps.length ? h('ul', { class: 'plans' }, temps.map(d => h('li', { class: 'plan' }, h('a', { href: `#/plan/${d.id}` }, h('b', null, d.name), h('span', null, plural(d.shots.length, 'shot'))),
          h('button', { class: 'main', onclick: () => start(d) }, 'New shoot'), planMenu(d, render)))) : h('p', { class: 'sub' }, 'No templates yet.'),
        h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: () => bring(render) }, 'Import file'), h('button', { class: 'quiet', onclick: () => blank('shoot') }, 'Empty shoot'), h('button', { class: 'quiet', onclick: () => blank('template') }, 'Empty template'))),
      drive.ready && h('section', { id: 'drive' }, driveBox()),
      h('section', null, h('h2', null, 'Backup'), h('p', { class: 'sub' }, `One file with every plan, template, photo, light and look. ${store.get('last-backup') ? `Last made ${longDate(store.get('last-backup').at)}.` : 'You haven’t made one on this device yet.'} Keep a copy outside Google, such as on your computer. To restore it, use Import file. Screen recordings${vault.form ? ', records and footage' : ''} are not in this file.`),
        h('button', { class: 'quiet', onclick: () => backUp(render) }, 'Back up all plans')),
      updateBox(),
      old.length > 0 && h('details', { class: 'fold' }, h('summary', null, `Archive (${old.length})`), h('ul', { class: 'plans' }, old.map(row))),
      h('footer', { class: 'about' }, h('p', null, 'Shoot planner keeps schedules, shot lists, lighting diagrams, references and release records for film and photo shoots. It saves on your device and, if you connect it, in your own Google Drive.'), h('p', null, h('a', { href: 'privacy.html' }, 'Privacy')))),
  ];
}
