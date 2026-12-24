import { toast } from './ui.js';
import * as store from './store.js';
import { home, tabs, driveBox } from './home.js';
import * as photos from './photos.js';
import { refsPage, allRefs, cameFrom } from './refs.js';
import * as drive from './drive.js';
import * as locker from './locker.js';
import { dropNext, wordsShowing, dropWords } from './lockscreen.js';
import { plan, jump } from './plan.js';
import { shotPage } from './shot.js';
import * as edit from './edit.js';
import { recordsPage, recordPage, invitePage, editPage, handOver } from './vault.js';
import { footagePage, watchPage } from './footage.js';
import { joinPage } from './join.js';
import { vault } from './records.js';
import { dragging } from './sortable.js';
import { cleanForm } from './model.js';
import { formPage } from './formedit.js';
import * as links from './links.js';
import { own, owned } from './keeper.js';
import { privatePage } from './private.js';
import { libraryPage, lookPage, gearPage, roomPage } from './library.js';

const app = document.getElementById('app');
try { document.documentElement.dataset.paper = localStorage.getItem('planner-paper') === 'light' ? 'light' : 'dark'; } catch { /* Dark is the default. */ }
function view() {
  if (vault.handed) return joinPage(vault.handed, render); // Nothing else opens while a co-star has the device.
  const [area, id, part, sub] = location.hash.replace(/^#\/?/, '').split('/');
  if (area === 'refs') return [tabs('#/refs'), allRefs(render)];
  if (area === 'library') return (id === 'look' && lookPage(part, render)) || (id === 'gear' && gearPage(part, render)) || (id === 'room' && roomPage()) || libraryPage(render);
  if (vault.form && area === 'form') return formPage(id, part, render) || recordsPage(render);
  if (vault.form && area === 'join') return vault.open ? joinPage(id, render) : recordsPage(render);
  if (vault.form && area === 'footage') return footagePage(id, render) || recordsPage(render);
  if (vault.form && area === 'watch') return watchPage(id, part, render) || recordsPage(render);
  if (vault.form && area === 'records') return (id === 'r' && recordPage(part, render)) || (id === 'invite' && invitePage(part, render)) || (id === 'edit' && editPage(part, render)) || (id === 'link' && links.linkPage(part, render, handOver)) || recordsPage(render);
  const doc = area === 'plan' && store.get(id);
  if (!doc) return home(render);
  if (part === 'details') return edit.details(doc);
  if (part === 'refs') return refsPage(doc, render, sub);
  if (part === 'schedule') return edit.schedule(doc, render);
  if (part === 'sections') return edit.sections(doc, render);
  if (part === 'shots') return edit.shots(doc, render);
  if (part === 'section') { const x = doc.sections.find(s => s.id === sub); if (x) return edit.section(doc, x, render); }
  if (part === 'shot') { const x = doc.shots.find(s => s.id === sub); if (x) return shotPage(doc, x, render); }
  return plan(doc, render);
}
// Opening references remembers the page you came from and where you were on it, so Done puts you back there.
let shown = location.hash;
function remember() {
  const old = shown; shown = location.hash;
  const m = shown.match(/^#\/plan\/([^/]+)\/refs(?:\/([^/]+))?$/);
  if (!m || /^#\/plan\/[^/]+\/refs/.test(old)) return;
  const [, id, shot] = m, place = shot || 'refs', plan = new RegExp(`^#/plan/${id}(/at/.*)?$`).test(old);
  cameFrom.to = plan ? `#/plan/${id}/at/${place}` : old === '#/refs' || (shot && old === `#/plan/${id}/shot/${shot}`) ? old : '';
  cameFrom.page = shown; cameFrom.old = old; cameFrom.y = scrollY;
  cameFrom.top = plan ? document.getElementById(place)?.getBoundingClientRect().top : null;
}
function putBack() {
  if (!cameFrom.to || ![cameFrom.to, cameFrom.old].includes(location.hash)) return;
  const { top, y, to } = cameFrom, at = top != null && document.getElementById(to.split('/').at(-1));
  cameFrom.to = '';
  scrollTo({ top: at ? at.getBoundingClientRect().top + scrollY - top : y, behavior: 'instant' });
}
let shut = false; // Nothing is drawn over the private page.
function render() {
  if (shut) return;
  app.replaceChildren(...view().filter(Boolean));
  const here = app.querySelector('nav [aria-current]'); if (here) here.parentNode.scrollLeft = here.offsetLeft - 60;
  document.title = (app.querySelector('h1')?.textContent || 'Shoots') + ' | Shoot planner';
  const m = location.hash.match(/\/at\/([^/]+)$/);
  if (m) jump(m[1], 'instant');
}
addEventListener('hashchange', () => { if (/^#\/i\//.test(location.hash)) return location.reload(); if (location.hash !== '#/records') dropNext(); remember(); scrollTo({ top: 0, behavior: 'instant' }); render(); putBack(); if (!inUse()) locker.refresh().then(y => y && render()).catch(e => toast(e.message)); });
// A page someone may be typing or signing on is left alone when something arrives from Drive.
const inUse = () => vault.handed || wordsShowing() || /^#\/(join|records\/)/.test(location.hash);
const arrived = async () => { if (inUse()) return; if (dragging()) return setTimeout(arrived, 400); try { await locker.refresh(); } catch (e) { toast(e.message); } if (!inUse() && !(location.hash === '#/records' && (document.querySelector('.task :focus') || [...document.querySelectorAll('.task input')].some(i => i.value)))) render(); };
locker.listen(() => { dropWords(); for (const d of document.querySelectorAll('dialog[open]')) d.dispatchEvent(new Event('cancel', { cancelable: true })); if (/^#\/(join|records\/)/.test(location.hash)) location.hash = '#/records'; else render(); });

if (/^#\/i\//.test(location.hash)) { await (await import('./guest.js')).guest(app); await new Promise(() => {}); } // A co-star's link opens only their invitation.
await store.open();
{ // A form saved before sections could be edited gets its section names now.
  const l = store.get('library');
  if (l?.form && !l.form.parts[0]?.id) try { l.form = cleanForm(l.form); store.put(l); } catch { /* Left as it was. */ }
}
await locker.open();
// Someone new only sees that this is private. This keeps the site tidy and protects nothing by itself: plans are never on the site.
if (drive.ready && !owned()) { if (store.any() || locker.made() || locker.damaged()) own(); else { shut = true; await privatePage(app); shut = false; } }
await photos.open([...store.all('shoot'), ...store.all('template')]);
render();
drive.start(arrived, () => { document.getElementById('drive')?.replaceChildren(...driveBox().filter(Boolean)); if (document.getElementById('looking')) render(); });
store.otherTab(render);
links.start(() => { if (location.hash.startsWith('#/records/link/') || location.hash.startsWith('#/plan/')) render(); else arrived(); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const policy = globalThis.trustedTypes?.createPolicy('planner-sw', { createScriptURL: u => { if (u !== 'sw.js') throw new TypeError(u); return u; } });
  let asked = false;
  const offer = w => toast('A new version is ready.', 'Update', () => { asked = true; store.flush().then(() => w.postMessage('update')); });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) location.reload(); });
  navigator.serviceWorker.register(policy ? policy.createScriptURL('sw.js') : 'sw.js').then(r => {
    if (r.waiting && navigator.serviceWorker.controller) offer(r.waiting);
    r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', e => { if (e.target.state === 'installed' && navigator.serviceWorker.controller) offer(e.target); }));
  }).catch(() => {});
}
