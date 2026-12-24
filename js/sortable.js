import { h } from './ui.js';
// Rows move by dragging the handle, or with the arrow keys while the handle has focus.
export function sortable(items, row, changed) {
  const list = h('ul', { class: 'sort' });
  const commit = () => {
    const order = [...list.children].map(li => li.item);
    items.splice(0, items.length, ...order);
    [...list.children].forEach((li, i) => li.querySelector('.pos')?.replaceChildren(String(i + 1)));
    changed();
  };
  function add(item) {
    const grip = h('button', { type: 'button', class: 'grip', 'aria-label': 'Move. Drag, or use the up and down arrow keys.' });
    const li = h('li', null, grip, row(item));
    li.item = item;
    grip.addEventListener('keydown', e => {
      const up = e.key === 'ArrowUp', to = up ? li.previousElementSibling : e.key === 'ArrowDown' ? li.nextElementSibling : null;
      if (!to) return;
      e.preventDefault();
      up ? li.after(to) : li.before(to);
      commit(); li.scrollIntoView({ block: 'nearest' });
    });
    grip.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button) return;
      e.preventDefault(); grip.focus({ preventScroll: true });
      li.classList.add('held');
      let y = e.clientY, raf;
      // Neighbours move around the held row, so the pointer never loses it.
      const place = () => {
        const p = li.previousElementSibling, n = li.nextElementSibling;
        if (p) { const r = p.getBoundingClientRect(); if (y < r.top + r.height / 2) { li.after(p); return place(); } }
        if (n) { const r = n.getBoundingClientRect(); if (y > r.top + r.height / 2) { li.before(n); return place(); } }
      };
      const tick = () => {
        const v = y < 90 ? y - 90 : y > innerHeight - 90 ? y - innerHeight + 90 : 0;
        if (v) { scrollBy({ top: v / 6, behavior: 'instant' }); place(); }
        raf = requestAnimationFrame(tick);
      };
      const mv = ev => { if (ev.pointerId === e.pointerId) { y = ev.clientY; place(); } };
      const end = ev => {
        if (ev.pointerId !== e.pointerId) return;
        cancelAnimationFrame(raf);
        li.classList.remove('held');
        removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
        commit();
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end);
      tick();
    });
    list.append(li);
    return li;
  }
  items.forEach(add);
  list.add = item => { items.push(item); const li = add(item); changed(); li.querySelector('input,textarea')?.focus(); };
  return list;
}
