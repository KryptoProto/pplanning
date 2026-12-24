// Google's sign-in script runs only on this page, so it never shares a page with your plans or records.
import { GOOGLE_CLIENT_ID, SCOPE } from './config.js';

const go = document.getElementById('go'), said = document.getElementById('said'), back = document.getElementById('back');
const home = './' + (sessionStorage.getItem('planner-back') || '');
back.href = home;
const say = t => { said.textContent = t; };
let client;

const script = document.createElement('script');
script.src = 'https://accounts.google.com/gsi/client';
script.onerror = () => say('Google sign-in could not load. Check your connection, then reload this page. Your plans are still on this device.');
script.onload = () => {
  client = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID, scope: SCOPE, login_hint: sessionStorage.getItem('planner-account') || undefined,
    callback: r => {
      if (r.error || !r.access_token) return say('Google did not finish signing you in. Try again.');
      if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return say('The planner needs the Google Drive box ticked to save your plans. Try again and tick it.');
      sessionStorage.setItem('planner-token', JSON.stringify({ token: r.access_token, until: Date.now() + (Number(r.expires_in) - 60) * 1000 }));
      location.replace(home);
    },
    error_callback: e => say(e.type === 'popup_failed_to_open' ? 'Your browser blocked the Google window. Allow pop-ups for this site, then try again.' : 'The Google window closed before you finished. Try again when you’re ready.'),
  });
  go.disabled = false;
};
document.head.append(script);
go.addEventListener('click', () => { say(''); client.requestAccessToken(); });
