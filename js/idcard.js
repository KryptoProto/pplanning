// Turns the barcode on a US or Canadian license into fields. Layout: AAMVA DL/ID Card Design Standard.
let url, worker;
export function readBarcode(canvas) {
  const policy = !url && globalThis.trustedTypes?.createPolicy('planner-scan', { createScriptURL: u => { if (u !== 'js/scan.js') throw new TypeError(u); return u; } });
  return new Promise((ok, no) => {
    const end = f => { clearTimeout(t); worker?.terminate(); worker = null; f(); }, fail = () => end(() => no(new Error('The barcode reader could not start on this device. Type the details instead.')));
    const t = setTimeout(fail, 30000);
    try {
      worker = new Worker(url ||= policy ? policy.createScriptURL('js/scan.js') : 'js/scan.js');
      worker.onerror = fail;
      worker.onmessage = ({ data }) => data.failed ? fail() : end(() => ok(data.text ? parse(data.text) : null));
      const p = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      worker.postMessage({ pixels: p.data.buffer, width: p.width, height: p.height }, [p.data.buffer]);
    } catch { fail(); }
  });
}
export function parse(raw) {
  if (!/^@/.test(raw) || !/ANSI |AAMVA/.test(raw)) return null;
  const f = {};
  let type = '';
  for (let l of raw.split(/[\n\r\x1e\x1c]+/)) {
    const m = l.match(/^(?:ANSI |AAMVA)\d{10,12}(?:[A-Z]{2}\d{8})+(DL|ID|EN)?/);
    if (m) { type = m[1] || ''; l = l.slice(m[0].length); }
    const k = l.match(/^(?:DL|ID)?(D[A-D][A-Z])(.*)$/);
    if (k && !(k[1] in f)) f[k[1]] = k[2].trim().slice(0, 100);
  }
  const real = v => v && !/^(NONE|unavl|unavail)$/i.test(v) ? v : '';
  const date = v => {
    if (!/^\d{8}$/.test(v || '')) return '';
    const last = +v.slice(4), us = last >= 1900 && last <= 2100, [y, m, d] = us ? [v.slice(4), v.slice(0, 2), v.slice(2, 4)] : [v.slice(0, 4), v.slice(4, 6), v.slice(6)], t = new Date(Date.UTC(+y, m - 1, +d));
    return t.getUTCMonth() === m - 1 && t.getUTCDate() === +d ? `${y}-${m}-${d}` : '';
  };
  const whole = (f.DAA || '').split(','), first = real(f.DAC) || real((f.DCT || '').split(',')[0]) || real(whole[1]), last = real(f.DCS) || real(f.DAB) || real(whole[0]), middle = real(f.DAD) || real((f.DCT || '').split(',').slice(1).join(' ')) || real(whole[2]);
  const out = { name: [first, middle, last, real(f.DCU)].filter(Boolean).join(' ').replace(/\s+/g, ' '), first: first || '', last: last || '', dob: date(f.DBB), expiry: date(f.DBA), number: real(f.DAQ), issuer: [real(f.DAJ), real(f.DCG)].filter(Boolean).join(', '), type: type === 'ID' ? 'State ID' : 'Driver license' };
  return out.number || out.dob ? out : null;
}
// Filming in the US needs an ID that was issued in the US, so these are the only choices.
const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', AS: 'American Samoa', GU: 'Guam', MP: 'Northern Mariana Islands', PR: 'Puerto Rico', VI: 'US Virgin Islands' };
export const FEDERAL = 'United States', ID_TYPES = ['Driver license', 'State ID', 'US passport', 'US passport card', 'Permanent resident card', 'Other US government photo ID'], ISSUERS = [FEDERAL, ...Object.values(STATES)];
export const byFederal = type => /passport|permanent resident/i.test(type || '');
// The US issuer that some text means, or nothing if it isn't one. Barcodes say “CO, USA”, and older records were typed by hand.
export function usIssuer(t) {
  if (/^(?:the )?(?:USA?|U\.S\.(?:A\.)?|United States(?: of America)?)(?: department of state)?$/i.test((t || '').trim())) return FEDERAL;
  const s = (t || '').trim().replace(/[\s,]+(?:USA|US|U\.S\.A?\.?|United States(?: of America)?)$/i, '').replace(/^(?:the )?(?:state|commonwealth) of /i, '').trim();
  return STATES[s.toUpperCase()] || ISSUERS.find(x => x.toLowerCase() === s.toLowerCase()) || '';
}
const bare = s => (s || '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
// Lists where the typed details and the barcode disagree.
export function differs(r, scan = r.scan) {
  if (!scan) return [];
  const name = bare(r.legal), out = [];
  if ([scan.first, scan.last].some(x => x && !name.includes(bare(x)))) out.push(`The barcode’s name is ${scan.name}`);
  if (scan.dob && scan.dob !== r.dob) out.push('The barcode has a different date of birth');
  if (scan.number && bare(scan.number) !== bare(r.idNumber)) out.push('The barcode has a different ID number');
  if (scan.expiry && scan.expiry !== r.idExpiry) out.push('The barcode has a different expiry date');
  return out;
}
