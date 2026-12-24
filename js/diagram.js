// The room from above, 100 units wide and 98 deep. The top edge is the headboard wall.
import { s, isDark } from './ui.js';
import { library, canTurn, cameras } from './model.js';
import { fullFrame } from './gear.js';
import { room, lightMap } from './light.js';
const deg = (y, x) => Math.atan2(y, x) * 180 / Math.PI;
const cos = a => Math.cos(a * Math.PI / 180), sin = a => Math.sin(a * Math.PI / 180);
const f1 = n => n.toFixed(1);

// Half the angle of view for 16:9 video, from the lens zoom.
export const halfAngle = shot => {
  return deg(shot.framing === 'Vertical' ? 10.125 : 18, fullFrame(shot));
};
export function inFrame(shot) {
  const half = halfAngle(shot);
  return stands(shot).filter(l => cameras(shot).some(([, p]) => Math.abs((deg(l.y - p.y, l.x - p.x) - deg(p.ty - p.y, p.tx - p.x) + 540) % 360 - 180) < half));
}
const gearOf = l => library().gear.find(g => g.id === l.gear);
export const stands = shot => shot.lights.filter(l => l.on && (gearOf(l)?.type ?? 'stand') === 'stand');

// Seats are drawn facing down, then turned about their centre.
function seat(q, on) {
  const cx = q.x + q.w / 2, cy = q.y + q.h / 2, side = q.turn % 2, w = side ? q.h : q.w, d = side ? q.w : q.h, x = cx - w / 2, y = cy - d / 2;
  const back = d * .2, arm = q.type === 'sofa' ? Math.min(w * .12, 5) : 0, n = q.type === 'sofa' ? (w > 32 ? 3 : 2) : 1, cw = (w - arm * 2) / n;
  const o = [s('rect', { x, y, width: w, height: d, rx: 2.4, class: 'box' + on })];
  for (let i = 0; i < n; i++) o.push(s('rect', { x: x + arm + cw * i + .8, y: y + back + .6, width: Math.max(.5, cw - 1.6), height: Math.max(.5, d - back - 1.6), rx: 1.6, class: 'cushion' }));
  o.push(s('rect', { x, y, width: w, height: back, rx: Math.min(1.6, back / 2), class: 'back' }));
  if (arm) for (const ax of [x, x + w - arm]) o.push(s('rect', { x: ax, y, width: arm, height: d, rx: Math.min(1.6, arm / 2), class: 'back' }));
  return s('g', { transform: `rotate(${(q.turn || 0) * 90} ${cx} ${cy})` }, o);
}

function parts(shot, sel) {
  const o = [s('rect', { x: 1, y: 1, width: 98, height: 96, rx: 1.5, class: 'room' })];
  if (room().show) o.push(s('image', { href: lightMap(shot), x: 1.6, y: 1.6, width: 96.8, height: 94.8, preserveAspectRatio: 'none' }));
  const cams = cameras(shot), half = halfAngle(shot);
  for (const q of shot.props) {
    const on = sel === q.id ? ' sel' : '';
    if (q.type === 'line') o.push(s('path', { d: `M${q.x} ${q.y}L${q.x + q.w} ${q.y + q.h}`, stroke: q.color || '#ffffff', class: 'line' + on }));
    else if (canTurn(q)) o.push(seat(q, on));
    else if (q.type === 'stool') o.push(s('ellipse', { cx: q.x + q.w / 2, cy: q.y + q.h / 2, rx: q.w / 2, ry: q.h / 2, class: 'box' + on }), s('ellipse', { cx: q.x + q.w / 2, cy: q.y + q.h / 2, rx: q.w * .34, ry: q.h * .34, class: 'cushion' }));
    else o.push(s('rect', { x: q.x, y: q.y, width: q.w, height: q.h, rx: 2, class: (q.type === 'bed' ? 'bed' : 'box') + on }));
    if (q.type === 'bed') {
      const pw = q.w * .37, py = q.y + q.h * .07;
      o.push(s('rect', { x: q.x, y: q.y - .8, width: q.w, height: 2.4, class: 'head' }));
      for (const x of [q.x + q.w * .09, q.x + q.w * .54]) o.push(s('rect', { x, y: py, width: pw, height: Math.min(7, q.h * .16), rx: 1.5, class: 'pillow' }));
    } else if (q.label) {
      const right = q.x + q.w < 74;
      o.push(s('text', { x: right ? q.x + q.w + 1.6 : q.x - 1.6, y: Math.max(6, q.y + Math.min(q.h / 2, 6) + 1.2), 'text-anchor': right ? null : 'end', class: 'label' }, q.label));
    }
  }
  for (const [id, p] of cams) {
    const a = deg(p.ty - p.y, p.tx - p.x), d = Math.hypot(p.tx - p.x, p.ty - p.y) * 1.28;
    o.push(s('path', { d: `M${p.x} ${p.y}L${f1(p.x + d * cos(a - half))} ${f1(p.y + d * sin(a - half))}L${f1(p.x + d * cos(a + half))} ${f1(p.y + d * sin(a + half))}Z`, class: 'view' }));
    if (id === 'phone' || id === sel) o.push(s('circle', { cx: p.tx, cy: p.ty, r: 6, class: 'focus' + (sel === id ? ' sel' : '') }));
  }
  for (const l of stands(shot)) {
    const q = deg(l.ty - l.y, l.tx - l.x), u = cos(q), v = sin(q), e = Math.max(8.5, Math.min(19, Math.hypot(l.tx - l.x, l.ty - l.y)));
    const X = l.x + e * u, Y = l.y + e * v;
    if (sel === l.gear) o.push(s('path', { d: `M${l.x} ${l.y}L${l.tx} ${l.ty}`, stroke: l.color, class: 'aim' }), s('circle', { cx: l.tx, cy: l.ty, r: 3.2, stroke: l.color, class: 'target' }));
    o.push(s('path', { d: `M${f1(l.x + 4.4 * u)} ${f1(l.y + 4.4 * v)}L${f1(X)} ${f1(Y)}`, stroke: l.color, 'stroke-width': 1.5 }),
      s('path', { d: `M${f1(X + 2.6 * u)} ${f1(Y + 2.6 * v)}L${f1(X - 1.9 * v)} ${f1(Y + 1.9 * u)}L${f1(X + 1.9 * v)} ${f1(Y - 1.9 * u)}Z`, fill: l.color }),
      s('circle', { cx: l.x, cy: l.y, r: 4.3, fill: l.color, class: 'lamp' + (sel === l.gear ? ' sel' : '') }),
      s('text', { x: l.x, y: l.y + 1.75, 'text-anchor': 'middle', class: 'mark', fill: isDark(l.color) ? '#fff' : '#14161d' }, gearOf(l)?.mark || '?'));
  }
  cams.forEach(([id, p], i) => {
    o.push(s('rect', { x: p.x - 2.6, y: p.y - 4, width: 5.2, height: 8, rx: 1.1, class: 'phone' + (sel === id ? ' sel' : ''), transform: `rotate(${deg(p.ty - p.y, p.tx - p.x).toFixed(0)} ${p.x} ${p.y})` }));
    if (cams.length > 1) o.push(s('text', { x: p.x, y: p.y + 1.6, 'text-anchor': 'middle', class: 'mark', fill: '#14161d' }, i + 1));
  });
  const grown = shot.props.find(q => q.id === sel);
  if (grown) o.push(s('rect', { x: grown.x + grown.w - 2.2, y: grown.y + grown.h - 2.2, width: 4.4, height: 4.4, rx: 1, class: 'corner' }));
  return o;
}
export const diagram = (shot, label) => s('svg', { viewBox: '0 0 100 98', class: 'r' + (room().show ? ' lit' : ''), role: 'img', 'aria-label': `Room from above for ${label}: phone and light positions` }, parts(shot));

// Drag surface: tap an item to pick it, drag it to move it, or drag its target to aim it.
export function dragDiagram(shot, changed) {
  let sel = 'phone', grab = null;
  const svg = s('svg', { viewBox: '0 0 100 98', class: 'r drag', tabindex: 0, role: 'application', 'aria-label': 'Room from above. Drag items, or press N for the next item and use the arrow keys.' });
  const draw = () => { svg.classList.toggle('lit', room().show); svg.replaceChildren(...parts(shot, sel)); };
  const at = e => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
  const item = id => cameras(shot).find(c => c[0] === id)?.[1] || stands(shot).find(l => l.gear === id) || shot.props.find(p => p.id === id);
  const fit = (v, lo, hi) => Math.round(Math.min(hi, Math.max(lo, v)) * 2) / 2;
  function size(t, x, y) {
    if (t.type === 'line') {
      const w = fit(x - t.x, 0, 99 - t.x), h = fit(y - t.y, 0, 97 - t.y);
      if (w >= h) { t.w = Math.max(6, w); t.h = 0; } else { t.w = 0; t.h = Math.max(6, h); }
    } else { t.w = fit(x - t.x, 5, 99 - t.x); t.h = fit(y - t.y, 5, 97 - t.y); }
    draw(); changed(sel);
  }
  function move(t, target, x, y) {
    if (target) { t.tx = fit(x, 3, 97); t.ty = fit(y, 3, 95); }
    else if (t.w != null) { t.x = fit(x, 1, 99 - t.w); t.y = fit(y, 1.6, 97 - t.h); }
    else { t.x = fit(x, 5, 95); t.y = fit(y, 5, 93); }
    // Keep a direction to point in.
    if (t.tx != null && Math.hypot(t.tx - t.x, t.ty - t.y) < 3) t.ty = t.y > 50 ? t.y - 4 : t.y + 4;
    draw(); changed(sel);
  }
  svg.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return;
    const [x, y] = at(e), near = (a, b) => Math.hypot(a - x, b - y);
    const cur = item(sel), body = [...cameras(shot), ...stands(shot).map(l => [l.gear, l])].map(([id, t]) => ({ id, t, d: near(t.x, t.y) })).filter(c => c.d < 7.5);
    if (cur?.tx != null) { const d = near(cur.tx, cur.ty); if (d < 7.5) body.push({ id: sel, t: cur, d, target: true }); }
    if (cur?.w != null) { const d = near(cur.x + cur.w, cur.y + cur.h); if (d < 5.5) body.push({ id: sel, t: cur, d, size: true }); }
    let hit = body.sort((a, b) => a.d - b.d)[0];
    if (!hit) {
      const pr = [...shot.props].reverse().find(q => x > q.x - 3 && x < q.x + q.w + 3 && y > q.y - 3 && y < q.y + q.h + 3);
      if (pr) hit = { id: pr.id, t: pr };
    }
    if (!hit) return;
    e.preventDefault(); svg.focus({ preventScroll: true });
    sel = hit.id;
    const t = hit.t, [ox, oy] = hit.target ? [t.tx, t.ty] : hit.size ? [t.x + t.w, t.y + t.h] : [t.x, t.y];
    grab = { ...hit, dx: ox - x, dy: oy - y };
    svg.setPointerCapture(e.pointerId);
    draw(); changed(sel);
  });
  svg.addEventListener('pointermove', e => { if (grab && e.isPrimary) { const [x, y] = at(e); grab.size ? size(grab.t, x + grab.dx, y + grab.dy) : move(grab.t, grab.target, x + grab.dx, y + grab.dy); } });
  for (const n of ['pointerup', 'pointercancel']) svg.addEventListener(n, () => { grab = null; });
  svg.addEventListener('keydown', e => {
    const ids = [...cameras(shot).map(c => c[0]), ...stands(shot).map(l => l.gear), ...shot.props.map(p => p.id)];
    if (e.key.toLowerCase() === 'n') { sel = ids[(ids.indexOf(sel) + 1) % ids.length]; draw(); changed(sel); return; }
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], t = item(sel);
    if (!k || !t) return;
    e.preventDefault();
    const aim = e.shiftKey && t.tx != null;
    move(t, aim, (aim ? t.tx : t.x) + k[0], (aim ? t.ty : t.y) + k[1]);
  });
  svg.redraw = id => { if (id) sel = id; if (!item(sel)) sel = 'phone'; draw(); return sel; };
  draw();
  return svg;
}
export function mirror(shot) {
  for (const t of [...cameras(shot).map(c => c[1]), ...shot.lights]) { t.x = 100 - t.x; t.tx = 100 - t.tx; }
  for (const p of shot.props) { p.x = 100 - p.x - p.w; if (p.turn % 2) p.turn = 4 - p.turn; }
}
export function quarterTurn(p) {
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
  p.turn = ((p.turn || 0) + 1) % 4;
  [p.w, p.h] = [p.h, p.w];
  p.x = Math.min(99 - p.w, Math.max(1, cx - p.w / 2));
  p.y = Math.min(97 - p.h, Math.max(1.6, cy - p.h / 2));
}
