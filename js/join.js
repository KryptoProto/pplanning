// What a co-star sees from their invitation link.
import { h, field, longDate, listText, toast, saveFile } from './ui.js';
import { vault, adultOn, idValidOn, filmDate, shootOf, now, log, applyAnswers } from './records.js';
import { validEmail } from './footage.js';
import { performerSigns, releasePdf, pdfName } from './release.js';
import { formBody, unanswered, signPad, sampleId } from './form.js';

const at = new Map();
export function joinPage(id, render) {
  const r = vault.records.find(x => x.id === id);
  if (!r || (r.sentAt && at.get(id) !== 6)) return [h('main', { class: 'band' }, h('h1', null, 'This link has been used'), h('p', { class: 'sub' }, 'Ask the person who sent it for a new one.'), h('a', { class: 'btn', href: '#/records' }, 'Back to records'))];
  const form = vault.form, doc = shootOf(r), date = filmDate(r), a = r.answers;
  if (!r.sentAt && at.get(id) === 6) at.delete(id); // A new version starts from the beginning.
  if (!r.sentAt && doc) a.date = doc.date || '';
  const step = at.get(id) || 0;
  const go = n => { at.set(id, n); render(); scrollTo({ top: 0, behavior: 'instant' }); };
  const errors = h('div', { role: 'alert' });
  const stop = list => { errors.replaceChildren(...(list.length ? [h('p', { class: 'care' }, list.join(' '))] : [])); if (list.length) errors.scrollIntoView({ block: 'center' }); return list.length > 0; };
  const names = ['Start', 'Your details', 'Shot list', 'Release', 'Photo ID', 'Sign'];
  const page = (title, intro, body, next, label = 'Next') => [
    h('header', { class: 'joinhead' }, h('div', null, h('p', null, step ? `Step ${step} of 5: ${names[step]}` : 'Invitation'), step > 0 && h('div', { class: 'steps' }, [1, 2, 3, 4, 5].map(i => h('i', { class: i <= step ? 'on' : null }))))),
    h('main', { class: 'band form join' }, h('h1', null, title), intro && h('p', { class: 'sub' }, intro), body, errors, h('div', { class: 'row' }, step > 0 && h('button', { type: 'button', class: 'quiet', onclick: () => go(step - 1) }, 'Back'), h('button', { type: 'button', class: 'main', onclick: next }, label)),
      h('p', { class: 'saved' }, 'Practice mode. Use made-up details only. Nothing is saved or sent.'))];

  if (step === 0) return page(`Hi ${r.invitee}`, null, [
    h('p', null, `${a.producer} has invited you to a shoot${date ? ` on ${longDate(date)}` : ''}. Before filming, please read the release, sign it and add a photo of your ID.`),
    h('ul', { class: 'pl' }, h('li', null, 'Have your government photo ID with you. Bring the original to the shoot too.'), h('li', null, 'You can say no to any shot, now or during filming.'), h('li', null, 'Your answers and ID are locked on your phone before they are sent. Only the producer can open them.'), h('li', null, 'You get your own copy of the signed release.')),
  ], () => go(1), 'Start');

  if (step === 1) return page('Your details', 'Write your legal name exactly as it appears on your ID.', [
    field('Legal name', r.legal, v => { r.legal = v; a.performer = v; }), field('Date of birth', r.dob, v => { r.dob = v; }, { type: 'date' }),
    field('Stage names', a.stage, v => { a.stage = v; }), field('Any other names you have used', r.otherNames, v => { r.otherNames = v; }, { rows: 2, hint: 'Maiden name, nicknames and aliases.' }),
    field('Google account email, for the footage', r.email, v => { r.email = v.trim(); }, { type: 'email', hint: 'Optional. Footage is shared only with this address, so use an account that nobody else opens.' }),
  ], () => {
    const e = [];
    if (!r.legal.trim()) e.push('Add your legal name.');
    if (!r.dob) e.push('Add your date of birth.'); else if (!adultOn(r.dob, date || now().slice(0, 10))) e.push('You must be 18 or older on the filming date. You can’t take part, and nothing has been sent.');
    if (r.email && !validEmail(r.email)) e.push('Check your email address, or leave it empty.');
    r.others = [a.stage, r.otherNames].filter(Boolean).join(', ');
    if (!stop(e)) go(2);
  });

  if (step === 2) return page('Shot list', 'Tell the producer how you feel about each shot. You can change your mind at any time, including during filming.', [
    h('ul', { class: 'lights' }, (doc?.shots || []).map((x, i) => h('li', null, h('b', null, `${i + 1}. ${x.name || 'Untitled shot'}`), h('fieldset', { class: 'choice' }, h('legend', { class: 'hide' }, `Shot ${i + 1}`), h('div', null, [['ok', 'OK with me'], ['talk', 'Talk first'], ['no', 'No']].map(([v, t]) =>
      h('label', null, h('input', { type: 'radio', name: 's' + i, checked: r.shots[x.id] === v, onchange: () => { r.shots[x.id] = v; } }), h('span', null, t)))))))),
    !doc?.shots.length && h('p', null, 'The producer has not added any shots yet.'),
  ], () => { const left = (doc?.shots || []).map((x, i) => !r.shots[x.id] && i + 1).filter(Boolean); if (!stop(left.length ? [`Choose an answer for shot ${listText(left.map(String))}.`] : [])) go(3); });

  if (step === 3) return page(form.title, 'Read every point. Ask the producer about anything that isn’t clear before you sign.', [
    h('div', { class: 'sheet' }, formBody(form, a, 'costar'))],
  () => { const u = unanswered(form, a); if (!stop(u.length ? [`Still to answer: ${u.join('; ')}.`] : [])) go(4); });

  if (step === 4) {
    const shot = side => h('div', { class: 'idslot' }, r[side] ? sampleId(r, side) : h('p', null, `${side === 'front' ? 'Front' : 'Back'} of the ID`), h('button', { type: 'button', class: r[side] ? 'quiet' : 'main', onclick: () => { r[side] = true; render(); } }, r[side] ? 'Retake' : `Add sample ${side}`));
    return page('Photo ID', 'In the finished site this opens your camera. For now it adds a sample card.', [
      h('div', { class: 'ids' }, shot('front'), shot('back')),
      field('ID type', r.idType, v => { r.idType = v; }, { placeholder: 'Passport, driver license, state ID' }), field('Issued by', r.idIssuer, v => { r.idIssuer = v; }, { placeholder: 'State or country' }),
      field('ID number', r.idNumber, v => { r.idNumber = v; }), field('Expiry date', r.idExpiry, v => { r.idExpiry = v; }, { type: 'date' })],
    () => {
      const e = [['front', 'Add the front of your ID.'], ['back', 'Add the back of your ID.'], ['idType', 'Add the ID type.'], ['idIssuer', 'Add who issued it.'], ['idNumber', 'Add the ID number.'], ['idExpiry', 'Add the expiry date.']].filter(([k]) => !r[k]).map(x => x[1]);
      if (r.idExpiry && !idValidOn(r.idExpiry, date || now().slice(0, 10))) e.push('This ID expires before the filming date. Use one that will still be valid.');
      if (!stop(e)) go(5);
    });
  }
  if (step === 5) {
    let image = null, initials = r.signed?.initials || '';
    return page('Sign', form.sign.text, [
      h('details', { class: 'fold' }, h('summary', null, 'Read the release again'), h('div', { class: 'sheet' }, formBody(form, a, 'read'))),
      field(form.sign.initials[0], initials, v => { initials = v; }, { class: 'short' }), signPad(form.sign.performer, v => { image = v; }),
      h('p', { class: 'sub' }, 'The date and time are added when you send.')],
    async () => {
      const e = []; if (!a.date) e.push('The producer hasn’t set the filming date yet, so this can’t be signed.'); if (!initials.trim()) e.push('Add your initials.'); if (!image) e.push('Draw your signature.');
      if (stop(e)) return;
      await performerSigns(r, { image, initials: initials.trim() }); r.sentAt = r.signed.at;
      log(r, 'Details, ID and signed release received'); applyAnswers(r); go(6);
    }, 'Sign and send');
  }
  return [h('main', { class: 'band form join' }, h('h1', null, 'All sent'), h('p', null, `Thank you, ${r.invitee}. ${a.producer} will check your details and sign the release too.`),
    h('ul', { class: 'pl' }, h('li', null, 'Bring your original ID to the shoot. Filming can’t start until it has been checked.'), h('li', null, 'Your copy has the release without the age record. It shows only your signature until the producer signs too.'), h('li', null, 'You can still change your mind about any shot.')),
    h('div', { class: 'row' }, h('button', { class: 'main', onclick: async () => { try { await saveFile(pdfName(r, r.version, 'release'), await releasePdf(r)); } catch (e) { toast(e.message); } } }, 'Save my copy'), h('a', { class: 'quiet', href: '#/records', onclick: () => at.delete(id) }, 'Go back to the producer’s side')))];
}
