import { h } from './ui.js';
// Rows move by dragging the handle, or with the arrow keys while the handle has focus.
// While a row is held, rows only shift on screen. The list itself changes once, when the row is let go.
const calm = matchMedia('(prefers-reduced-motion:reduce)'), EASE = 'cubic-bezier(.2,.8,.2,1)', GLIDE = 240;
const TOP = 120, BOTTOM = 100, SPEED = 900; // Scrolls near the screen edges, in pixels and pixels a second.
export const dragging = () => !!document.querySelector('.sort li.held,.sort li.landing');

// changed() saves the new order at once. settled() runs after the rows stop moving, for pages that redraw themselves.
export function sortable(items, row, changed, settled) {
  const list = h('ul', { class: 'sort' });
  const rows = () => [...list.children], number = order => order.forEach((li, i) => { const n = li.querySelector('.pos'); if (n && n.textContent !== String(i + 1)) n.textContent = i + 1; });
  let finish = null;
  const commit = () => { const order = rows(); items.splice(0, items.length, ...order.map(li => li.item)); number(order); changed(); };
  // Changes the order, then lets every row glide from where it was seen to where it belongs.
  function glide(change, li, lift = 0) {
    const was = new Map(rows().map(x => [x, x.getBoundingClientRect().top + scrollY]));
    for (const x of rows()) x.style.transition = x.style.transform = '';
    list.classList.remove('moving'); li.classList.remove('held');
    change();
    const all = calm.matches ? [] : rows().map(x => [x, was.get(x) - x.getBoundingClientRect().top - scrollY]).filter(([x, d]) => Math.abs(d) > .5 || (lift && x === li))
      .map(([x, d]) => x.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: GLIDE, easing: EASE }));
    li.classList.add('landing');
    let over = false;
    const done = finish = () => { if (over) return; over = true; if (finish === done) finish = null; clearTimeout(timer); for (const a of all) a.cancel(); li.classList.remove('landing'); if (settled && list.isConnected) settled(); };
    const timer = setTimeout(done, all.length ? GLIDE : 0);
  }
  function add(item) {
    const grip = h('button', { type: 'button', class: 'grip', 'aria-label': 'Move. Drag, or use the up and down arrow keys.' });
    const li = h('li', null, grip, row(item));
    li.item = item;
    grip.addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      if (list.classList.contains('moving')) return;
      finish?.();
      const up = e.key === 'ArrowUp', to = up ? li.previousElementSibling : li.nextElementSibling;
      if (!to || !li.isConnected) return;
      glide(() => { up ? li.after(to) : li.before(to); commit(); }, li);
      li.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
    grip.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button || list.classList.contains('moving')) return;
      e.preventDefault(); finish?.();
      if (!li.isConnected) return;
      grip.focus({ preventScroll: true });
      const all = rows(), from = all.indexOf(li), at = all.map(x => { const r = x.getBoundingClientRect(); return { top: r.top + scrollY, height: r.height }; }), me = at[from];
      const gap = at[1] ? at[1].top - at[0].top - at[0].height : 0, step = me.height + gap, end = at.at(-1), low = at[0].top - me.top - 12, high = end.top + end.height - me.top - me.height + 12;
      let y = e.clientY, to = from, moved = false, raf, last = 0, part = 0;
      const start = y + scrollY;
      list.classList.add('moving'); li.classList.add('held');
      const frame = now => {
        const room = Math.min(50, now - (last || now)) / 1000; last = now;
        // The page moves faster the closer the finger is to the edge.
        const push = y < TOP ? (y - TOP) / TOP : y > innerHeight - BOTTOM ? (y - innerHeight + BOTTOM) / BOTTOM : 0, by = y + scrollY - start;
        if (moved && push && (push < 0 ? by > low : by < high)) { part += Math.max(-1, Math.min(1, push)) * SPEED * room; const whole = Math.trunc(part); part -= whole; if (whole) scrollBy({ top: whole, behavior: 'instant' }); } else part = 0;
        const d = Math.max(low, Math.min(high, y + scrollY - start)), top = me.top + d, bottom = top + me.height;
        li.style.transform = `translateY(${d}px)`;
        let next = from;
        while (next > 0 && top < at[next - 1].top + at[next - 1].height / 2) next--;
        if (next === from) while (next < all.length - 1 && bottom > at[next + 1].top + at[next + 1].height / 2) next++;
        if (next !== to) {
          to = next;
          all.forEach((x, i) => { if (x !== li) x.style.transform = i >= to && i < from ? `translateY(${step}px)` : i <= to && i > from ? `translateY(${-step}px)` : ''; });
          const order = all.filter(x => x !== li); order.splice(to, 0, li); number(order);
        }
        raf = requestAnimationFrame(frame);
      };
      const mv = ev => { if (ev.pointerId !== e.pointerId) return; y = ev.clientY; moved ||= Math.abs(y - e.clientY) > 6; };
      const stop = ev => {
        if (ev.pointerId !== e.pointerId) return;
        cancelAnimationFrame(raf);
        removeEventListener('pointermove', mv); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop);
        if (!list.isConnected) return;
        if (ev.type === 'pointerup') { y = ev.clientY; frame(performance.now()); cancelAnimationFrame(raf); } else { to = from; number(all); } // A call or alert puts the row back.
        glide(() => {
          if (to === from) return;
          // Neighbors move around the row, so its handle keeps the focus.
          if (to > from) for (const x of all.slice(from + 1, to + 1)) li.before(x); else for (const x of all.slice(to, from).reverse()) li.after(x);
          commit();
        }, li, 1);
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
      raf = requestAnimationFrame(frame);
    });
    list.append(li);
    return li;
  }
  items.forEach(add);
  list.add = item => { items.push(item); const li = add(item); changed(); li.querySelector('input,textarea')?.focus(); };
  return list;
}
