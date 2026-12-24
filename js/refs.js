// References: links and your own photos, each attached to any number of shots.
import { h, field, toast, uid, safeUrl, pickFiles, plural } from './ui.js';
import * as store from './store.js';
import * as photos from './photos.js';
import { frame } from './edit.js';
import * as xv from './xvideo.js';

const host = u => new URL(u).hostname.replace(/^www\./, '');
export const refName = r => r.title || (r.url ? host(r.url) : r.clip ? 'Screen recording' : 'Photo');
const seen = r => r.photo || r.clip;
// Accepts a bare address, or the text a share button copies, and keeps the first link in it.
export function findLink(text) {
  const t = (text || '').trim(), m = t.match(/https:\/\/\S+/i);
  if (m) return safeUrl(m[0].replace(/[)\].,]+$/, ''));
  return /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? safeUrl('https://' + t) : null;
}
export function refTile(r) {
  if (seen(r)) return h('button', { type: 'button', class: 'tile' + (r.clip ? ' clip' : ''), 'aria-label': `Open ${refName(r)}`, onclick: () => photos.look(r) }, photos.picture(r), r.clip && h('i', null, r.secs ? photos.length(r.secs) : 'Video'), r.title && h('span', null, r.title));
  return h('a', { class: 'btn', href: safeUrl(r.url), target: '_blank', rel: 'noopener noreferrer' }, `Open ${refName(r)}`);
}
export function refStrip(list) {
  const pics = list.filter(seen), links = list.filter(r => r.url);
  return [pics.length > 0 && h('div', { class: 'tiles' }, pics.map(refTile)), links.length > 0 && h('div', { class: 'row' }, links.map(refTile))];
}
export const cameFrom = { to: '', page: '' };
const post = r => r.from && h('a', { class: 'edit', href: safeUrl(r.from), target: '_blank', rel: 'noopener noreferrer' }, 'Open post');
// Saves the video from a post on X as a reference, or into the link reference it came from.
async function saveX(doc, render, url, { shotId, refId } = {}) {
  if (xv.job) return toast('Another video is still saving. Wait for it to finish.');
  // Redraws the page it started on, and any other page that shows its progress.
  const at = location.hash, here = () => { if (location.hash === at || document.querySelector('.xjob')) render(); };
  const work = xv.save(url, async (file, p, i) => {
    const got = await photos.add(file), by = /^\w{1,15}$/.test(p.author?.username || '') ? `Video by @${p.author.username}` : 'Video from X';
    if (store.get(doc.id) !== doc) throw new Error('That plan was deleted, so the video wasn’t kept.');
    const old = i === 0 && doc.refs.find(r => r.id === refId);
    if (old) { delete old.url; Object.assign(old, got, { title: old.title || by, from: url }); }
    else {
      const r = { id: uid(), title: by, note: '', ...got, from: url };
      doc.refs.push(r);
      for (const s of doc.shots) if (s.id === shotId || (refId && s.refs.includes(refId))) s.refs.push(r.id);
    }
    store.save(doc);
  });
  here();
  try { const n = await work; here(); toast(n > 1 ? `${n} videos saved` : 'Video saved'); }
  catch (e) {
    if (e instanceof xv.SignIn) return xv.signIn(refId ? '' : url);
    if (!refId) xv.putBack(url);
    here(); toast(e.name === 'AbortError' ? 'Stopped' : e.message);
  }
}
const saveButton = (doc, render, r) => xv.ready && r.url && xv.postId(r.url) && h('button', { type: 'button', class: 'quiet', disabled: !!xv.job, onclick: () => saveX(doc, render, r.url, { refId: r.id }) }, 'Save the video');
const progress = () => xv.job && h('div', { class: 'row' }, h('p', { class: 'sub xjob', role: 'status' }, xv.job.text), h('button', { type: 'button', class: 'quiet', onclick: xv.cancel }, 'Stop'));
export function refsPage(doc, render, shotId) {
  const save = () => store.save(doc), shot = doc.shots.find(x => x.id === shotId);
  const join = r => { doc.refs.push(r); if (shot) shot.refs.push(r.id); };
  const left = xv.ready ? xv.unfinished() : '';
  const link = field('Link', left, () => {}, { type: 'url', inputmode: 'url', placeholder: 'https://' }), input = link.querySelector('input');
  const addLink = () => {
    const url = findLink(input.value);
    if (!url) return toast('Paste a full link that starts with https://');
    join({ id: uid(), title: '', url, note: '' }); save(); render(); toast('Link added');
  };
  const addButton = h('button', { type: 'button', class: 'main', onclick: addLink }, 'Add link');
  const xButton = h('button', { type: 'button', class: 'main', disabled: !!xv.job, onclick: () => saveX(doc, render, findLink(input.value), { shotId }) }, 'Save the video');
  // A post on X offers its video first, and the plain link second.
  const isX = () => xv.ready && !!xv.postId(findLink(input.value));
  const suit = () => { const on = isX(); xButton.hidden = !on; addButton.className = on ? 'quiet' : 'main'; addButton.textContent = on ? 'Add only the link' : 'Add link'; };
  input.addEventListener('input', suit); suit();
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { if (isX()) xButton.click(); else addLink(); } });
  const addPhotos = async e => {
    const button = e.currentTarget, files = await pickFiles('image/*,video/*,.heic,.heif');
    if (!files.length) return;
    button.disabled = true;
    let n = 0; const bad = [];
    for (const f of files) {
      button.textContent = `Adding ${n + bad.length + 1} of ${files.length}`;
      try { join({ id: uid(), title: '', note: '', ...await photos.add(f) }); n++; save(); } catch (x) { bad.push(`${f.name}: ${x.message}`); }
    }
    render();
    toast([n && `${plural(n, 'reference')} added.`, ...bad].filter(Boolean).join(' '));
  };
  const item = r => {
    const drop = () => {
      const at = doc.refs.indexOf(r), on = doc.shots.filter(x => x.refs.includes(r.id));
      doc.refs.splice(at, 1); for (const x of on) x.refs = x.refs.filter(q => q !== r.id);
      save(); render();
      toast(`${refName(r)} removed`, 'Undo', () => { doc.refs.splice(at, 0, r); for (const x of on) x.refs.push(r.id); save(); render(); });
    };
    return h('li', { class: 'refitem' }, seen(r) ? refTile({ ...r, title: '' }) : h('div', { class: 'bar' }, h('b', null, host(r.url)), h('a', { class: 'edit', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open')), saveButton(doc, render, r), post(r),
      field('Name', r.title, v => { r.title = v; save(); }), field('What to copy from it', r.note, v => { r.note = v; save(); }, { rows: 2 }),
      doc.shots.length > 0 && h('fieldset', { class: 'nums' }, h('legend', null, 'Use for shots'), h('div', null, doc.shots.map((x, i) => h('label', null, h('input', { type: 'checkbox', checked: x.refs.includes(r.id), 'aria-label': `Shot ${i + 1}, ${x.name || 'untitled'}`, onchange: e => { x.refs = x.refs.filter(q => q !== r.id).concat(e.target.checked ? r.id : []); save(); } }), h('span', null, i + 1))))),
      h('button', { type: 'button', class: 'quiet', onclick: drop }, 'Remove'));
  };
  return frame('References', (cameFrom.page === location.hash && cameFrom.to) || `#/plan/${doc.id}/at/${shot ? shot.id : 'refs'}`, [
    shot && h('p', { class: 'sub' }, `Anything you add here is attached to shot ${doc.shots.indexOf(shot) + 1}, ${shot.name || 'untitled'}.`),
    link, h('div', { class: 'row' }, xButton, addButton, h('button', { type: 'button', class: 'quiet', onclick: addPhotos }, 'Add screenshots or recordings')),
    progress(),
    h('p', { class: 'sub' }, `${xv.ready ? 'For someone else’s post, add its link. If it’s on X, you can save its video too. Delete a saved video if its post is deleted.' : 'For someone else’s post, add its link. The planner doesn’t copy anything from it.'} Screenshots, photos and videos of up to 300 MB are saved to your Drive with their location removed.`),
    doc.refs.length ? h('ul', { class: 'refs' }, doc.refs.map(item)) : h('p', { class: 'sub' }, 'No references yet.')]);
}
// Every reference in one long page, large enough to study. The same item in several plans shows once.
let only = 'all';
export function allRefs(render) {
  const docs = [...store.all('shoot').sort((a, b) => (b.date || '').localeCompare(a.date || '')), ...store.all('template')].filter(d => !d.archived && d.refs.length), all = new Map();
  if (only !== 'all' && !docs.some(d => d.id === only)) only = 'all';
  for (const d of docs) if (only === 'all' || only === d.id) for (const r of d.refs) {
    const k = r.clip || r.photo || r.url;
    if (!all.has(k)) all.set(k, { r, d, uses: [] });
    all.get(k).uses.push([d, r]);
  }
  const card = ({ r, d, uses }) => h('li', { class: 'feed' }, r.clip ? photos.player(r) : r.photo && refTile({ ...r, title: '' }),
    h('div', { class: 'bar' }, h('h2', null, refName(r)), h('a', { class: 'edit', href: `#/plan/${d.id}/refs` }, 'Edit')), r.note && h('p', null, r.note), r.url && refTile(r), saveButton(d, render, r), post(r),
    uses.map(([p, q]) => { const on = p.shots.map((x, i) => [x, i + 1]).filter(([x]) => x.refs.includes(q.id)); return h('p', { class: 'sub' }, h('a', { href: `#/plan/${p.id}/at/refs` }, p.name), on.length ? [': ', on.map(([x, n], i) => [i > 0 && ', ', h('a', { href: `#/plan/${p.id}/at/${x.id}` }, `shot ${n}`)])] : ': not on a shot yet'); }));
  return h('main', { class: 'band' }, h('h1', null, 'References'), progress(),
    docs.length > 1 && h('div', { class: 'field' }, h('label', null, 'Show', h('select', { onchange: e => { only = e.target.value; render(); } }, h('option', { value: 'all', selected: only === 'all' }, 'Every plan'), docs.map(d => h('option', { value: d.id, selected: only === d.id }, d.name))))),
    all.size ? h('ul', { class: 'feedlist' }, [...all.values()].map(card)) : h('p', { class: 'sub' }, 'Nothing here yet. Open a plan and tap Add a reference on any shot.'));
}
export function refPicker(doc, x, save) {
  return [doc.refs.map(r => h('label', { class: 'done' }, h('input', { type: 'checkbox', checked: x.refs.includes(r.id), onchange: e => { x.refs = x.refs.filter(q => q !== r.id).concat(e.target.checked ? r.id : []); save(); } }), seen(r) && photos.picture(r, 'mini'), refName(r))),
    h('div', { class: 'row' }, h('a', { class: 'quiet', href: `#/plan/${doc.id}/refs/${x.id}` }, doc.refs.length ? 'Add or edit references' : 'Add a reference'))];
}
