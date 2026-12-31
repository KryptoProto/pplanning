// What a co-star sees from their invitation link.
import * as locker from './locker.js';
import { draw, redraw } from './photos.js';
import { readBarcode, differs, usIssuer, byFederal, ID_TYPES, ISSUERS, FEDERAL } from './idcard.js';
import { h, field, select, longDate, listText, toast, saveFile, pickFile } from './ui.js';
import { vault, formFor, adultOn, idValidOn, filmDate, shootOf, now, log, applyAnswers, shotFacts, extraFacts, extraSigned, SAID } from './records.js';
import { wantsExtra } from './formparts.js';
import { validEmail } from './footage.js';
import { performerSigns, releasePdf, pdfName } from './release.js';
import { formBody, shotBody, extraBody, unanswered, signPad, idPhoto, paperButton } from './form.js';

export const at = new Map(), LAST = 6; // The step where they sign and finish. The one after it says thank you.
const NOT_US = 'This needs an ID issued in the US, such as a driver license, state ID or US passport.';
// A value from an older record stays in the list, so opening the page never changes it.
export const idKind = (value, set) => select('ID type', [['', 'Choose one'], ...[...new Set([...ID_TYPES, value].filter(Boolean))].map(x => [x, x])], value || '', set);
export const idFrom = (value, set) => select('Issued by', [['', 'Choose a state, or United States'], ...[...new Set([...ISSUERS, value].filter(Boolean))].map(x => [x, x])], value || '', set);
// Where ID photos and answers go. On your own device that is the vault. A co-star's phone brings its own.
const here = { add: (jpeg, r) => locker.addPhoto(jpeg, r.shoot), save: () => locker.sweep(), drop: id => locker.dropPhoto(id) };
// The photo is redrawn first, so its location is gone, then encrypted before it is kept.
async function addId(r, side, note, keep) {
  const f = await pickFile('image/*');
  if (!f) return false;
  note('Locking the photo');
  const pic = await redraw(await draw(f), 2600, .82), was = r[side];
  r[side] = await keep.add(pic.data, r); await keep.save();
  if (typeof was === 'string') await keep.drop(was);
  if (side === 'back') {
    note('Reading the barcode');
    let got = null;
    try { got = await readBarcode(pic.canvas); } catch (e) { toast(e.message); return true; }
    r.scan = got;
    if (got) { for (const [k, v] of [['idType', got.type], ['idIssuer', usIssuer(got.issuer) || got.issuer], ['idNumber', got.number], ['idExpiry', got.expiry]]) if (v) r[k] = v; toast(got.issuer && !usIssuer(got.issuer) ? NOT_US : 'Details filled in from the barcode. Check them against the card.'); }
    else toast('No barcode could be read. Type the details below, or take a closer, sharper photo.');
  }
  return true;
}
// `away` is set when this runs on a co-star's own phone, from their link.
export function joinPage(id, render, away) {
  const r = away ? away.r : vault.records.find(x => x.id === id), keep = away || here;
  if (!r || (r.sentAt && at.get(id) !== LAST + 1)) return [h('main', { class: 'band' }, h('h1', null, 'This link has been used'), h('p', { class: 'sub' }, 'Ask the person who sent it for a new one.'), h('a', { class: 'btn', href: '#/records' }, 'Back to records'))];
  const form = formFor(r), doc = away ? away.doc : shootOf(r), date = away ? away.doc.date : filmDate(r), a = r.answers;
  if (!r.sentAt && at.get(id) === LAST + 1) at.delete(id); // A new version starts from the beginning.
  if (!r.sentAt && doc) a.date = doc.date || '';
  // The site's own form is a step only when the footage may go there.
  const also = () => wantsExtra(form, a), step = at.get(id) === 5 && !also() ? LAST : at.get(id) || 0, extra = form.extra;
  const go = n => { at.set(id, n); away?.save(); render(); scrollTo({ top: 0, behavior: 'instant' }); };
  const errors = h('div', { role: 'alert' }), leftOut = () => (doc?.shots || []).map((x, i) => !r.shots[x.id] && String(i + 1)).filter(Boolean);
  // Links made before shot answers were part of the release are signed the way they were made.
  const shown = () => away?.doc.plain ? null : shotFacts(doc);
  const stop = list => { errors.replaceChildren(...(list.length ? [h('p', { class: 'care' }, list.join(' '))] : [])); if (list.length) errors.scrollIntoView({ block: 'center' }); return list.length > 0; };
  const names = ['Start', 'Your details', 'Shot list', 'Release', 'Photo ID', ...(also() ? [extra.name] : []), 'Sign'], steps = names.length - 1, nth = Math.min(step, steps), before = step === LAST && !also() ? 4 : step - 1;
  const page = (title, intro, body, next, label = 'Next') => [
    h('header', { class: 'joinhead' }, h('div', null, h('p', null, step ? `Step ${nth} of ${steps}: ${names[nth]}` : 'Invitation'), step > 0 && h('div', { class: 'steps' }, names.slice(1).map((_, i) => h('i', { class: i < nth ? 'on' : null }))))),
    h('main', { class: 'band form join' }, h('h1', null, title), intro && h('p', { class: 'sub' }, intro), body, errors, h('div', { class: 'row' }, step > 0 && h('button', { type: 'button', class: 'quiet', onclick: () => go(before) }, 'Back'), h('button', { type: 'button', class: 'main', onclick: next }, label)),
      h('p', { class: 'saved' }, vault.demo ? 'Practice mode. Use made-up details only. Nothing is saved or sent.' : away ? 'Everything you enter is encrypted on this phone. Nothing is sent until you sign.' : 'Everything you enter is encrypted on this device.'),
      vault.handed && h('button', { type: 'button', class: 'quiet', onclick: () => locker.lock() }, 'Stop, and lock this device’s records'))];

  if (step === 0) return page(`Hi ${r.invitee}`, null, [
    h('p', null, `${a.producer} has invited you to a shoot${date ? ` on ${longDate(date)}` : ''}. Before filming, please read the release, sign it and add a photo of your ID.`),
    h('ul', { class: 'pl' }, h('li', null, 'Have your US photo ID with you: a driver license, state ID or US passport. Bring the original to the shoot too.'), h('li', null, 'You can say no to any shot, now or during filming.'), h('li', null, vault.demo || away ? 'Your answers and ID are locked on your phone before they are sent. Only the producer can open them.' : 'Your answers and ID photos are encrypted. Only the producer’s passphrase opens them.'), h('li', null, 'You get your own copy of the signed release.'),
      away && h('li', null, `The producer keeps your release and ID details as the records for this shoot. This link is only for you. It works once, until ${longDate(away.until)}.`)),
  ], () => go(1), 'Start');

  if (step === 1) return page('Your details', 'Write your legal name exactly as it appears on your ID.', [
    field('Legal name', r.legal, v => { r.legal = v; a.performer = v; }), field('Date of birth', r.dob, v => { r.dob = v; }, { type: 'date' }),
    field('Stage names', a.stage, v => { a.stage = v; }), field('Any other names you have used', r.otherNames, v => { r.otherNames = v; }, { rows: 2, hint: 'Maiden name, nicknames and aliases.' }),
    field('Google account email, for the footage', r.email, v => { r.email = v.trim(); }, { type: 'email', hint: 'Optional. Footage is shared only with this address, so use an account that nobody else opens.' }),
  ], () => {
    const e = [];
    if (!r.legal.trim()) e.push('Add your legal name.');
    if (!r.dob) e.push('Add your date of birth.'); else if (!adultOn(r.dob, date || now().slice(0, 10))) e.push('You must be 18 or older on the filming date. You can’t take part.');
    if (r.email && !validEmail(r.email)) e.push('Check your email address, or leave it empty.');
    r.others = [a.stage, r.otherNames].filter(Boolean).join(', ');
    if (!stop(e)) go(2);
  });

  if (step === 2) return page('Shot list', 'Tell the producer how you feel about each shot. You can change your mind at any time, including during filming.', [
    h('ul', { class: 'lights' }, (doc?.shots || []).map((x, i) => h('li', null, h('b', null, `${i + 1}. ${x.name || 'Untitled shot'}`), x.what && h('p', null, x.what), h('fieldset', { class: 'choice' }, h('legend', { class: 'hide' }, `Shot ${i + 1}`), h('div', null, Object.entries(SAID).map(([v, t]) =>
      h('label', null, h('input', { type: 'radio', name: 's' + i, checked: r.shots[x.id] === v, onchange: () => { r.shots[x.id] = v; } }), h('span', null, t)))))))),
    !doc?.shots.length && h('p', null, 'The producer has not added any shots yet.'),
  ], () => { const left = leftOut(); if (!stop(left.length ? [`Choose an answer for shot ${listText(left)}.`] : [])) go(3); });

  if (step === 3) return page(form.title, 'Read every point. Ask the producer about anything that isn’t clear before you sign.', [
    paperButton(), h('div', { class: 'sheet' }, formBody(form, a, 'costar'))],
  () => { const u = unanswered(form, a); if (!stop(u.length ? [`Still to answer: ${u.join('; ')}.`] : [])) go(4); });

  if (step === 4) {
    const shot = side => h('div', { class: 'idslot' }, r[side] ? idPhoto(r, side, away?.photo) : h('p', null, `${side === 'front' ? 'Front' : 'Back'} of the ID`), h('button', { type: 'button', class: r[side] ? 'quiet' : 'main', onclick: async e => {
      if (vault.demo) { r[side] = true; return render(); }
      const b = e.currentTarget, was = b.textContent; b.disabled = true;
      try { if (await addId(r, side, t => { b.textContent = t; }, keep)) return render(); } catch (x) { toast(x.message); }
      b.disabled = false; b.textContent = was;
    } }, r[side] ? 'Retake' : vault.demo ? `Add sample ${side}` : `Photograph the ${side}`));
    return page('Photo ID', vault.demo ? 'On the live site this opens your camera. For now it adds a sample card.' : 'Take a new photo instead of choosing one, so no copy stays in your photo library. The barcode on the back of a US license fills in the details for you.', [
      h('div', { class: 'ids' }, shot('front'), shot('back')),
      differs(r).length > 0 && h('div', { class: 'care' }, h('b', null, 'Check your details'), h('p', null, differs(r).join('. ') + '. Go back to correct anything you typed wrong.')),
      idKind(r.idType, v => { r.idType = v; if (byFederal(v) && r.idIssuer !== FEDERAL) { r.idIssuer = FEDERAL; render(); } }), idFrom(r.idIssuer, v => { r.idIssuer = v; }),
      field('ID number', r.idNumber, v => { r.idNumber = v; }), field('Expiry date', r.idExpiry, v => { r.idExpiry = v; }, { type: 'date' })],
    () => {
      const e = [['front', 'Add the front of your ID.'], ['back', 'Add the back of your ID. For a passport, photograph the signature page.'], ['idType', 'Add the ID type.'], ['idIssuer', 'Add who issued it.'], ['idNumber', 'Add the ID number.'], ['idExpiry', 'Add the expiry date.']].filter(([k]) => !r[k]).map(x => x[1]);
      if (r.idExpiry && !idValidOn(r.idExpiry, date || now().slice(0, 10))) e.push('This ID expires before the filming date. Use one that will still be valid.');
      if (r.idIssuer && !usIssuer(r.idIssuer)) e.push(NOT_US);
      if (!stop(e)) go(also() ? 5 : LAST);
    });
  }
  // Their ID details are already in it, so there's nothing to type twice. Changing any of them later asks for this signature again.
  if (step === 5) {
    let sig = null;
    const facts = extraFacts(r), signed = extraSigned(r);
    if (!signed) r.extra = null;
    return page(extra.name, 'This form comes from the site. It’s separate from the producer’s release, so it has its own signature. Your details are filled in from the last step.', [
      paperButton(), h('div', { class: 'sheet' }, extraBody(extra, { facts, ...(signed && { signed: r.extra.signed }) })),
      signed ? h('button', { type: 'button', class: 'quiet', onclick: () => { r.extra = null; render(); } }, 'Sign again') : [signPad(extra.sign, v => { sig = v; }, r.legal), h('p', { class: 'sub' }, 'The date is added when you sign.')]],
    () => {
      if (!signed && stop(sig ? [] : ['Add your signature, and tick the box if there is one.'])) return;
      if (!signed) r.extra = { facts, signed: { ...sig, at: now() } };
      go(LAST);
    }, signed ? 'Next' : 'Sign and continue');
  }
  if (step === LAST) {
    let sig = null, initials = r.signed?.initials || '';
    return page('Sign', form.sign.text, [
      h('details', { class: 'fold' }, h('summary', null, 'Read the release again'), paperButton(), h('div', { class: 'sheet' }, formBody(form, a, 'read'), shotBody(shown()?.map(x => ({ ...x, said: r.shots[x.id] }))), also() && r.extra && extraBody(extra, r.extra))),
      shown()?.length > 0 && h('p', { class: 'sub' }, 'Your answer to each shot is part of what you sign.'),
      field(form.sign.initials[0], initials, v => { initials = v; }, { class: 'short' }), signPad(form.sign.performer, v => { sig = v; }, a.performer),
      h('p', { class: 'sub' }, 'The date and time are added when you sign.')],
    async () => {
      const e = []; if (!a.date) e.push('The producer hasn’t set the filming date yet, so this can’t be signed.'); if (!initials.trim()) e.push('Add your initials.'); if (!sig) e.push('Add your signature, and tick the box if there is one.');
      const left = leftOut(); if (left.length) e.push(`Go back to the shot list and answer shot ${listText(left)}.`);
      if (also() && !extraSigned(r)) e.push(`Go back and sign the ${extra.name}.`);
      if (stop(e)) return;
      if (!also()) r.extra = null;
      await performerSigns(r, { ...sig, initials: initials.trim() }, shown()); r.sentAt = r.signed.at;
      if (away) return away.finish();
      log(r, 'Details, ID and signed release received'); applyAnswers(r);
      try { await locker.sweep(); } catch (x) { return toast(x.message); }
      go(LAST + 1);
    }, vault.demo || away ? 'Sign and send' : 'Sign');
  }
  return [h('main', { class: 'band form join' }, h('h1', null, vault.demo ? 'All sent' : 'All done'), h('p', null, `Thank you, ${r.invitee}. ${a.producer} will check your details and sign the release too.`),
    h('ul', { class: 'pl' }, h('li', null, 'Bring your original ID to the shoot. Filming can’t start until it has been checked.'), h('li', null, 'Your copy has the release without the age record. It shows only your signature until the producer signs too.'), h('li', null, 'You can still change your mind about any shot.')),
    h('div', { class: 'row' }, h('button', { class: 'main', onclick: async () => { try { await saveFile(pdfName(r, r.version, 'release'), await releasePdf(r)); } catch (e) { toast(e.message); } } }, 'Save my copy'), vault.handed ? h('button', { class: 'quiet', onclick: () => { at.delete(id); locker.lock(); } }, 'Finish and lock') : h('a', { class: 'quiet', href: '#/records', onclick: () => at.delete(id) }, 'Go back to the producer’s side')))];
}
