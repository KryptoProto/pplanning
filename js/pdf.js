// Writes simple PDF pages: text, signatures and rules on US Letter paper. Nothing leaves the device.
const W = 612, H = 792, M = 54, FOOT = 64;
const R = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, ...Array(10).fill(556), 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const B = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, ...Array(10).fill(556), 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const WIDE = { '‘': [222, 278], '’': [222, 278], '“': [333, 500], '”': [333, 500], '–': [556, 556], '—': [1000, 1000], '…': [1000, 1000], '•': [350, 350], '°': [400, 400] };
const HIGH = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';
const code = ch => { const c = ch.codePointAt(0); if (c >= 32 && c < 127 || c >= 160 && c < 256) return c; const i = HIGH.indexOf(ch); return ch !== '\0' && i >= 0 ? 128 + i : -1; };
export const plain = t => [...t].every(ch => code(ch) >= 0);
const wide = (t, size, bold) => { let w = 0; for (const ch of t) { const c = ch.normalize('NFD').charCodeAt(0); w += WIDE[ch]?.[+bold] ?? (bold ? B : R)[c - 32] ?? 1000; } return w * size / 1000; };
const n = v => +v.toFixed(2);
const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0));
const literal = t => '(' + [...t].map(ch => { const c = code(ch); return c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 127 ? String.fromCharCode(c) : '\\' + c.toString(8); }).join('') + ')';

function wrap(text, max, measure) {
  const out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (let word of para.split(/ +/)) {
      if (measure(line ? `${line} ${word}` : word) <= max) { line = line ? `${line} ${word}` : word; continue; }
      if (line) out.push(line);
      while (measure(word) > max) { let k = [...word].length - 1; while (k > 1 && measure([...word].slice(0, k).join('')) > max) k--; out.push([...word].slice(0, k).join('')); word = [...word].slice(k).join(''); }
      line = word;
    }
    out.push(line);
  }
  return out;
}
// toDataURL runs at once. toBlob waits for the browser to be idle, which adds up over a page of lines.
const jpeg = async c => Uint8Array.from(atob(c.toDataURL('image/jpeg', .92).split(',')[1]), x => x.charCodeAt(0));

export class Pdf {
  constructor(o) { this.o = o; this.pages = []; this.images = []; this.page(); }
  page() { this.ops = []; this.pages.push(this.ops); this.y = H - M; }
  room(h) { if (this.y - h < FOOT) this.page(); }
  space(h) { this.y -= h; }
  rule() { this.room(8); this.ops.push(`.6 w .55 G ${M} ${n(this.y)} m ${W - M} ${n(this.y)} l S`); this.y -= 10; }
  put(t, x, y, size, bold, grey) { this.ops.push(`BT ${grey ?? 0} g /${bold ? 'B' : 'R'} ${size} Tf ${n(x)} ${n(y)} Td ${literal(t)} Tj ET`); }
  async text(t, { size = 10.5, bold = false, indent = 0, after = 5, grey, keep = 0 } = {}) {
    t = String(t ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').normalize('NFC');
    const lead = size * 1.36, x = M + indent, max = W - M - x;
    if (plain(t.replace(/\n/g, ''))) {
      const lines = wrap(t, max, s => wide(s, size, bold));
      this.room(Math.min(lines.length, 3) * lead + keep);
      for (const l of lines) { this.room(lead); this.put(l, x, this.y - size, size, bold, grey); this.y -= lead; }
    } else { // Names in other alphabets are drawn with the device's own fonts, so they look right.
      const k = 4, font = `${bold ? 700 : 400} ${size * k}px Helvetica, Arial, sans-serif`, c = document.createElement('canvas'), g = c.getContext('2d');
      g.font = font;
      for (const l of wrap(t, max, s => g.measureText(s).width / k)) {
        c.width = Math.max(1, Math.ceil(Math.min(max, g.measureText(l).width / k + 2) * k)); c.height = Math.ceil(lead * k);
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = grey ? '#666' : '#000'; g.font = font; g.fillText(l, 0, size * k);
        this.room(lead + keep); this.draw(await jpeg(c), c.width, c.height, x, this.y - lead, c.width / k, lead); this.y -= lead; g.font = font;
      }
    }
    this.y -= after;
  }
  draw(data, w, h, x, y, pw, ph) { this.images.push({ data, w, h }); this.ops.push(`q ${n(pw)} 0 0 ${n(ph)} ${n(x)} ${n(y)} cm /I${this.images.length} Do Q`); }
  async picture(src, width, max = 400) {
    const i = new Image(); i.src = src;
    try { await i.decode(); } catch { throw new Error('A signature could not be read, so no PDF was made.'); }
    const w = i.naturalWidth || 300, h = i.naturalHeight || 100, k = Math.max(1, 900 / w), c = document.createElement('canvas'), g = c.getContext('2d'), ph = Math.min(max, width * h / w);
    c.width = w * k; c.height = h * k; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
    this.room(ph + 6); this.draw(await jpeg(c), c.width, c.height, M, this.y - ph, ph * w / h, ph); this.y -= ph + 6;
  }
  // The details inside the file say only what kind of document it is, never who it is about.
  blob() {
    const parts = [], at = [], head = 6 + this.images.length; let size = 0;
    const add = d => { const b = typeof d === 'string' ? bytes(d) : d; parts.push(b); size += b.length; };
    const obj = (id, dict, data) => { at[id] = size; add(`${id} 0 obj\n${dict}\n`); if (data) { add('stream\n'); add(data); add('\nendstream\n'); } add('endobj\n'); };
    add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    const pid = i => head + i * 2;
    obj(1, '<< /Type /Catalog /Pages 2 0 R /Lang (en-US) /ViewerPreferences << /DisplayDocTitle true >> >>');
    obj(2, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${pid(i)} 0 R`).join(' ')}] >>`);
    for (const [id, f] of [[3, 'Helvetica'], [4, 'Helvetica-Bold']]) obj(id, `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
    obj(5, `<< /Title ${literal(this.o.title)} >>`);
    this.images.forEach((m, i) => obj(6 + i, `<< /Type /XObject /Subtype /Image /Width ${m.w | 0} /Height ${m.h | 0} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${m.data.length} >>`, m.data));
    const names = this.images.map((_, i) => `/I${i + 1} ${6 + i} 0 R`).join(' ');
    this.pages.forEach((ops, i) => {
      this.ops = ops;
      this.put(`${this.o.foot}. Page ${i + 1} of ${this.pages.length}.`, M, 36, 8.5, false, .35);
      if (this.o.band) this.put(this.o.band, M, H - 34, 9, true, .35);
      const s = bytes(ops.join('\n'));
      obj(pid(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /R 3 0 R /B 4 0 R >> /XObject << ${names} >> >> /Contents ${pid(i) + 1} 0 R >>`);
      obj(pid(i) + 1, `<< /Length ${s.length} >>`, s);
    });
    const start = size;
    add(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map(v => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }
}
