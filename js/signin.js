// Sends you to Google and finishes when you come back. Nothing of Google's runs inside the planner.
import { begin, finish } from './keeper.js';

const go = document.getElementById('go'), said = document.getElementById('said'), back = document.getElementById('back');
const home = './' + (sessionStorage.getItem('planner-back') || '');
back.href = home;
let hint = sessionStorage.getItem('planner-account');
const say = t => { said.textContent = t; }, params = new URLSearchParams(location.search);

go.addEventListener('click', async () => {
  go.disabled = true; say('');
  try { await begin(hint); } catch { go.disabled = false; say('This browser blocked the sign-in. Turn off private browsing, then try again.'); }
});
addEventListener('pageshow', e => { if (e.persisted) go.disabled = false; });
if (params.has('code') || params.has('error')) {
  history.replaceState(null, '', 'signin.html');
  say('Finishing your sign-in.');
  try { await finish(params); location.replace(home); } catch (e) { hint = null; say(e.message); go.textContent = 'Try again'; go.disabled = false; }
} else go.disabled = false;
