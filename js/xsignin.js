// The shared alyxyeen.com sign-in runs only on this page, so its script never shares a page with your plans or records.
const form = document.getElementById('form'), go = document.getElementById('go'), said = document.getElementById('said');
const home = './' + (sessionStorage.getItem('planner-back') || '');
document.getElementById('back').href = home;
const say = t => { said.textContent = t; };
const wait = s => s >= 3600 ? `${Math.ceil(s / 3600)} hours` : s >= 60 ? `${Math.ceil(s / 60)} minutes` : `${s} seconds`;

const gate = window.Gate;
if (!gate) say('Sign-in could not load. Check your connection, then reload this page.');
else if (await gate.token()) location.replace(home); // Already signed in on another alyxyeen.com site.
else {
  say(''); form.hidden = false;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    go.disabled = true; say('Checking.');
    let r;
    try { r = await gate.login(form.username.value.trim(), form.password.value); } catch { r = {}; }
    go.disabled = false; form.password.value = '';
    if (r.token) return location.replace(home);
    say(r.error === 'wrong' ? `Wrong username or password. Tries left: ${r.triesLeft}.` : r.retryAfter ? `Too many tries. Try again in ${wait(r.retryAfter)}.` : 'Couldn’t reach the sign-in server. Try again in a minute.');
  });
}
