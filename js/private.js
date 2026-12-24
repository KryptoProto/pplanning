// What someone new sees instead of an empty planner.
import { h, pickFile, toast } from './ui.js';
import { importFile, importPhotos } from './model.js';
import * as photos from './photos.js';
import * as store from './store.js';
import { own } from './keeper.js';

export function privatePage(app) {
  return new Promise(open => {
    document.title = 'Private | Shoot planner';
    app.replaceChildren(h('main', { class: 'band form policy' }, h('h1', null, 'This planner is private'),
      h('p', null, 'Shoot planner is one person’s tool for planning film and photo shoots. It keeps schedules, shot lists, lighting diagrams and release records on their own devices and in their own Google Drive.'),
      h('p', null, 'If you were invited to a shoot, open the full link from your message.'),
      h('div', { class: 'row' }, h('a', { class: 'main', href: 'signin.html' }, 'Owner sign-in')),
      h('p', null, h('a', { href: 'privacy.html' }, 'Privacy')),
      h('details', { class: 'fold' }, h('summary', null, 'Can’t sign in?'), h('p', { class: 'sub' }, 'The owner can open the planner with a backup file instead.'), h('button', { class: 'quiet', onclick: async () => {
        const f = await pickFile();
        if (!f) return;
        try { const t = await f.text(); await photos.open([]); if (importFile(t) !== 'form') await importPhotos(t); await store.flush(); own(); open(); } catch (e) { toast(e.message); }
      } }, 'Open a backup file'))));
  });
}
