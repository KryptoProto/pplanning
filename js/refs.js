// References: links and your own photos, each attached to any number of shots.
import { h, field, toast, uid, safeUrl, pickFiles, plural } from './ui.js';
import * as store from './store.js';
import * as photos from './photos.js';
import { frame } from './edit.js';

const host = u => new URL(u).hostname.replace(/^www\./, '');
export const refName = r => r.title || (r.url ? host(r.url) : 'Photo');
// Accepts a bare address, or the text a share button copies, and keeps the first link in it.
export function findLink(text) {
  const t = (text || '').trim(), m = t.match(/https:\/\/\S+/i);
  if (m) return safeUrl(m[0].replace(/[)\].,]+$/, ''));
  return /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? safeUrl('https://' + t) : null;
}
export function refTile(r) {
  if (r.photo) return h('button', { type: 'button', class: 'tile', 'aria-label': `Open ${refName(r)}`, onclick: () => photos.look(r) }, photos.picture(r), r.title && h('span', null, r.title));
  return h('a', { class: 'btn', href: safeUrl(r.url), target: '_blank', rel: 'noopener noreferrer' }, `Open ${refName(r)}`);
}
export function refStrip(list) {
  const pics = list.filter(r => r.photo), links = list.filter(r => r.url);
  return [pics.length > 0 && h('div', { class: 'tiles' }, pics.map(refTile)), links.length > 0 && h('div', { class: 'row' }, links.map(refTile))];
}
export function refsPage(doc, render, shotId) {
  const save = () => store.save(doc), shot = doc.shots.find(x => x.id === shotId);
  const join = r => { doc.refs.push(r); if (shot) shot.refs.push(r.id); };
  const link = field('Link', '', () => {}, { type: 'url', inputmode: 'url', placeholder: 'https://' }), input = link.querySelector('input');
  const addLink = () => {
    const url = findLink(input.value);
    if (!url) return toast('Paste a full link that starts with https://');
    join({ id: uid(), title: '', url, note: '' }); save(); render(); toast('Link added');
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') addLink(); });
  const addPhotos = async e => {
    const button = e.currentTarget, files = await pickFiles('image/*,.heic,.heif');
    if (!files.length) return;
    button.disabled = true;
    let n = 0; const bad = [];
    for (const f of files) {
      button.textContent = `Adding ${n + bad.length + 1} of ${files.length}`;
      try { join({ id: uid(), title: '', note: '', ...await photos.add(f) }); n++; save(); } catch (x) { bad.push(`${f.name}: ${x.message}`); }
    }
    render();
    toast([n && `${plural(n, 'photo')} added.`, ...bad].filter(Boolean).join(' '));
  };
  const item = r => {
    const drop = () => {
      const at = doc.refs.indexOf(r), on = doc.shots.filter(x => x.refs.includes(r.id));
      doc.refs.splice(at, 1); for (const x of on) x.refs = x.refs.filter(q => q !== r.id);
      save(); render();
      toast(`${refName(r)} removed`, 'Undo', () => { doc.refs.splice(at, 0, r); for (const x of on) x.refs.push(r.id); save(); render(); });
    };
    return h('li', { class: 'refitem' }, r.photo ? refTile({ ...r, title: '' }) : h('div', { class: 'bar' }, h('b', null, host(r.url)), h('a', { class: 'edit', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open')),
      field('Name', r.title, v => { r.title = v; save(); }), field('What to copy from it', r.note, v => { r.note = v; save(); }, { rows: 2 }),
      doc.shots.length > 0 && h('fieldset', { class: 'nums' }, h('legend', null, 'Use for shots'), h('div', null, doc.shots.map((x, i) => h('label', null, h('input', { type: 'checkbox', checked: x.refs.includes(r.id), 'aria-label': `Shot ${i + 1}, ${x.name || 'untitled'}`, onchange: e => { x.refs = x.refs.filter(q => q !== r.id).concat(e.target.checked ? r.id : []); save(); } }), h('span', null, i + 1))))),
      h('button', { type: 'button', class: 'quiet', onclick: drop }, 'Remove'));
  };
  return frame('References', shot ? `#/plan/${doc.id}/shot/${shot.id}` : `#/plan/${doc.id}`, [
    shot && h('p', { class: 'sub' }, `Anything you add here is attached to shot ${doc.shots.indexOf(shot) + 1}, ${shot.name || 'untitled'}.`),
    link, h('div', { class: 'row' }, h('button', { type: 'button', class: 'main', onclick: addLink }, 'Add link'), h('button', { type: 'button', class: 'quiet', onclick: addPhotos }, 'Add your photos')),
    h('p', { class: 'sub' }, 'For someone else’s post, add its link. The planner doesn’t copy anything from it. Your own photos are saved without their location.'),
    doc.refs.length ? h('ul', { class: 'refs' }, doc.refs.map(item)) : h('p', { class: 'sub' }, 'No references yet.')]);
}
export function refPicker(doc, x, save) {
  return [doc.refs.map(r => h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: x.refs.includes(r.id), onchange: e => { x.refs = x.refs.filter(q => q !== r.id).concat(e.target.checked ? r.id : []); save(); } }), r.photo && photos.picture(r, 'mini'), refName(r))),
    h('div', { class: 'row' }, h('a', { class: 'quiet', href: `#/plan/${doc.id}/refs/${x.id}` }, doc.refs.length ? 'Add or edit references' : 'Add a reference'))];
}
