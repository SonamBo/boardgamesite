// Shared behaviour for every page: menu, cookie consent, accounts, forms, daily streak.
import { configured, startAnalytics, track, addEntry, recordConsent } from './firebase.js';
import { store } from './store.js';
import { noteToday, todayProgress, dailyStreak } from './daily.js';
import { streak, activeToday, totalXp } from './learn-progress.js';
import { startAccounts, openAccounts, currentUser } from './accounts.js';

export { store };
// inside the Android app: back button, system bars, outside links (see app-shell.js)
if (document.documentElement.classList.contains('in-app')) import('/assets/js/app-shell.js');

const CONTACT_EMAIL = 'pixelartgames000@gmail.com';

export function dateKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
export function yesterdayKey() {
  const d = new Date(); d.setDate(d.getDate() - 1); return dateKey(d);
}

// ---------- Light / dark theme ----------
// Light by default; dark ("Cosy Den") when the player picks it. Remembered on this device; layout.html applies it before paint.
function applyTheme(light) {
  const root = document.documentElement;
  if (light) root.dataset.theme = 'light'; else delete root.dataset.theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = light ? '#FFF7EC' : '#1D1411';
  document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
    b.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
    b.setAttribute('aria-pressed', String(light));
  });
}
applyTheme(document.documentElement.dataset.theme === 'light');
// Animation speed (game-ui.js): Off also turns off the boards' CSS animations (see [data-anim="off"] in site.css)
document.documentElement.dataset.anim = store.get('bgs-anim', 'normal');
// ---------- Search ----------
// The button is a link to /search; with this script it opens the search window instead, as do / and Ctrl or ⌘ K.
const search = () => import('/assets/js/search.js').then((m) => m.openSearch());
document.querySelectorAll('[data-search]').forEach((b) => b.addEventListener('click', (e) => {
  if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // open in a new tab as usual
  e.preventDefault();
  search().catch(() => { location.href = b.href; });
}));
document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  const k = e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey;
  if (!(k || (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey))) return;
  if (document.querySelector('dialog[open], .onb') || document.body.classList.contains('maxed')) return;
  e.preventDefault();
  search().catch(() => {});
});

document.querySelectorAll('[data-theme-toggle]').forEach((b) => b.addEventListener('click', () => {
  const light = document.documentElement.dataset.theme !== 'light';
  applyTheme(light);
  try { localStorage.setItem('bgs-theme', light ? 'light' : 'dark'); } catch (e) { /* private mode: this page only */ }
  track('theme_change', { theme: light ? 'light' : 'dark' });
}));

// ---------- Recently played games (for "Play again" on the home page) ----------
{
  const m = location.pathname.match(/^\/play\/([a-z0-9-]+)$/);
  if (m) {
    const recent = (store.get('bgs-recent', []) || []).filter((x) => x !== m[1]);
    store.set('bgs-recent', [m[1]].concat(recent).slice(0, 8));
  }
}

// ---------- Streak and XP chip (top right on desktop, top bar on phones) ----------
// The flame lights up once the player has done something today. Gems get their own slot here when they arrive.
function paintStats() {
  const days = streak(), lit = activeToday(), xp = totalXp();
  const gems = store.get('bgs-gems', null);
  document.querySelectorAll('[data-stats-chip]').forEach((chip) => {
    const s = chip.querySelector('.sc-streak');
    s.classList.toggle('lit', lit);
    s.querySelector('b').textContent = days;
    s.title = days ? days + '-day streak' + (lit ? '' : ': play today to keep it') : 'Start a streak today';
    chip.querySelector('.sc-xp b').textContent = xp >= 10000 ? Math.round(xp / 1000) + 'k' : xp;
    let g = chip.querySelector('.sc-gems');
    if (typeof gems === 'number') {
      if (!g) { g = document.createElement('span'); g.className = 'sc sc-gems'; g.title = 'Gems'; chip.appendChild(g); }
      g.innerHTML = '💎 <b>' + gems + '</b>';
    }
    chip.classList.add('ready');
    chip.setAttribute('aria-label', days + '-day streak, ' + xp + ' XP' + (typeof gems === 'number' ? ', ' + gems + ' gems' : '') + '. Open your progress');
  });
}
paintStats();
store.onChange((key) => { if (/^bgs-(learn-|activity|daily|puzzles|rating-|gems)/.test(key)) paintStats(); });
window.addEventListener('bgs-progress', paintStats);

// ---------- Mobile menu ----------
const sidebar = document.querySelector('.sidebar');
const toggle = document.querySelector('.menu-toggle');
if (sidebar && toggle) {
  toggle.addEventListener('click', () => {
    const open = sidebar.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  });
}

// ---------- Home-screen app ----------
// Offline helper: only on the real site (not in previews).
const APP_HOSTS = /(^|\.)boardgamesite\.com$|\.web\.app$|\.firebaseapp\.com$|^localhost$|^127\.0\.0\.1$/;
if ('serviceWorker' in navigator && APP_HOSTS.test(location.hostname) && !document.documentElement.classList.contains('in-app')) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
// "Install app" buttons (sidebar, account page), shown only when the browser offers installing.
const installBtns = [...document.querySelectorAll('#install-app, [data-install-app]')];
const installBoxes = [...document.querySelectorAll('[data-install-app-box]')];
const showInstall = (on) => { installBtns.forEach((b) => { b.hidden = !on; }); installBoxes.forEach((b) => { b.hidden = !on; }); };
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  showInstall(true);
});
installBtns.forEach((btn) => btn.addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  const choice = await installPrompt.userChoice.catch(() => null);
  track('app_install_prompt', { outcome: choice ? choice.outcome : 'unknown' });
  installPrompt = null;
  showInstall(false);
}));
window.addEventListener('appinstalled', () => {
  showInstall(false);
  track('app_installed');
});

// ---------- Footer year ----------
document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = String(new Date().getFullYear()); });

// ---------- Cookie consent → analytics ----------
const consent = store.get('bgs-consent', null);
if (consent === 'yes') startAnalytics();
if (consent === null && configured) showConsent();

function showConsent() {
  const box = document.createElement('div');
  box.className = 'consent';
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', 'Cookie choice');
  box.innerHTML =
    '<p>We use analytics cookies to see which games people enjoy. ' +
    '<a href="/privacy">Privacy Policy</a></p>' +
    '<div class="btns"><button type="button" class="btn btn-outline" data-c="no">Decline</button>' +
    '<button type="button" class="btn btn-gold" data-c="yes">Accept</button></div>';
  box.addEventListener('click', (e) => {
    const choice = e.target.closest('button')?.dataset.c;
    if (!choice) return;
    store.set('bgs-consent', choice);
    recordConsent(choice);
    if (choice === 'yes') startAnalytics();
    box.remove();
  });
  document.body.appendChild(box);
}

// ---------- Analytics: guide → game clicks, and script errors ----------
// Which pages send people on to a game (the guides and lessons are where most search visits land).
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a) return;
  let u; try { u = new URL(a.href, location.href); } catch (err) { return; }
  if (u.origin !== location.origin) return;
  const m = u.pathname.replace(/^\/(es|fr|de|pt|ru)(?=\/)/, '').match(/^\/play\/([a-z0-9-]+)/);
  if (m) track('play_link_click', { game: m[1], from_path: location.pathname.slice(0, 90) });
});
let errorsSent = 0;
function reportError(msg, src) {
  if (errorsSent >= 5) return; // a broken page can fire thousands; five is enough to see it
  errorsSent++;
  track('js_error', { message: String(msg || '').slice(0, 100), file: String(src || '').split('/').pop().split('?')[0].slice(0, 40), page: location.pathname.slice(0, 90) });
}
window.addEventListener('error', (e) => reportError(e.message, e.filename));
window.addEventListener('unhandledrejection', (e) => reportError(e.reason && (e.reason.message || e.reason), 'promise'));

// ---------- Accounts ----------
// Buttons with data-open-accounts open the sign-up / log-in dialog (or the account page once signed in).
// data-open-accounts="sidebar-login" opens it on the log-in tab.
document.addEventListener('click', (e) => {
  const opener = e.target.closest('[data-open-accounts]');
  if (!opener) return;
  e.preventDefault();
  sidebar?.classList.remove('open');
  if (currentUser()) { location.href = '/account'; return; }
  const from = opener.dataset.openAccounts || 'button';
  openAccounts(/login/.test(from) ? 'login' : 'signup', from);
});
startAccounts();

// ---------- Forms ----------
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function setMsg(el, text, isError) {
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('error', !!isError);
}

function wireNewsletter(form) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = form.querySelector('input[type=email]');
    const msg = form.querySelector('.form-msg');
    const btn = form.querySelector('button[type=submit]');
    const email = input.value.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) { setMsg(msg, 'Please enter a valid email address.', true); input.focus(); return; }
    if (!configured) { setMsg(msg, 'Signups open very soon. For now, email ' + CONTACT_EMAIL + '.', true); return; }
    btn.disabled = true;
    try {
      await addEntry('newsletter', { email, source: form.dataset.newsletter || 'home' });
      form.reset();
      setMsg(msg, 'You’re on the list. We’ll be in touch when something new lands.');
      track('newsletter_signup', { source: form.dataset.newsletter || 'home' });
    } catch (err) {
      setMsg(msg, 'Something went wrong. Please try again in a moment.', true);
    } finally {
      btn.disabled = false;
    }
  });
}
document.querySelectorAll('form[data-newsletter]').forEach(wireNewsletter);

const contact = document.querySelector('form[data-contact]');
if (contact) {
  contact.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = contact.querySelector('.form-msg');
    const btn = contact.querySelector('button[type=submit]');
    const name = contact.name.value.trim();
    const email = contact.email.value.trim();
    const message = contact.message.value.trim();
    if (!name) { setMsg(msg, 'Please add your name.', true); contact.name.focus(); return; }
    if (!EMAIL_RE.test(email)) { setMsg(msg, 'Please enter a valid email address.', true); contact.email.focus(); return; }
    if (!message) { setMsg(msg, 'Please write a message.', true); contact.message.focus(); return; }
    if (!configured) { setMsg(msg, 'The form isn’t switched on yet. Please email ' + CONTACT_EMAIL + '.', true); return; }
    btn.disabled = true;
    try {
      await addEntry('messages', { name: name.slice(0, 100), email, message: message.slice(0, 5000) });
      contact.reset();
      setMsg(msg, 'Thanks! Your message is in. We usually reply within a few days.');
      track('contact_submit');
    } catch (err) {
      setMsg(msg, 'Something went wrong. Please email ' + CONTACT_EMAIL + ' instead.', true);
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- Daily challenge (3 games a day, see daily.js) ----------
noteToday();
window.addEventListener('pagehide', noteToday);   // a daily game finished on this page still counts for the streak
const streakEl = document.querySelector('[data-streak]');
if (streakEl) {
  const p = todayProgress(), s = dailyStreak();
  streakEl.textContent = p.done
    ? p.done + ' of ' + p.total + ' done today' + (s > 1 ? ' · ' + s + '-day streak' : '')
    : (s ? s + '-day streak · keep it going' : 'Today: ' + p.games.map((g) => g.name).join(', '));
}
// A game opened in its daily mode leads back to today's challenges.
if (new URLSearchParams(location.search).get('mode') === 'daily') {
  const back = document.querySelector('a.back');
  if (back) { back.href = '/daily'; back.lastChild.textContent = ' Today’s challenges'; }
}

// ---------- Game over: the result card pops up over the game ----------
// Which scene to play comes from the fox the game put on the card (see MASCOT in game-ui.js).
function resultKind(box) {
  const src = (box.querySelector('img') || {}).src || '';
  return /trophy/.test(src) ? 'win' : /shrug/.test(src) ? 'lose' : 'draw';
}
function loadScene(kind, host) {
  return import('/assets/js/celebrate.js').then((m) => m.celebrate(kind, host)).catch(() => () => {});
}
// Every game shows its result in #result. On its own that sits in the side panel (below the board on a phone),
// so a game could end without the player noticing. When it appears, it now floats over the game in a window,
// with the board dimmed around it, after a short pause so the last move is seen. The end-of-game scene
// (fireworks for a win) plays inside that window. "See the board" puts the card back in the panel,
// and a bar with Play again, Show result and All games takes its place (end-bar.js).
// Solitaire keeps its card in #sol-result over the table; it shows that, and the same window pops up.
const resultBox = document.getElementById('result');
if (resultBox) {
  const solWrap = resultBox.closest('.sol-result');
  const trigger = solWrap || resultBox;
  const scrim = document.createElement('div');
  scrim.className = 'result-scrim';
  scrim.hidden = true;
  document.body.appendChild(scrim);
  const peek = document.createElement('button');
  peek.type = 'button';
  peek.className = 'link-btn result-peek';
  peek.textContent = 'See the board';
  resultBox.appendChild(peek);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'result-x';
  close.setAttribute('aria-label', 'Close and see the board');
  close.textContent = '✕';
  resultBox.prepend(close);
  let endScene = null;
  // While it pops up, the card lives at the end of the page: in full screen the side panel it sits in is hidden,
  // and the card must show above the full-screen table. It goes back to its place when docked.
  const home = { parent: resultBox.parentNode, next: resultBox.nextSibling };
  // over: the game has ended and no new one has started, whether or not the window is open
  let over = false, bar = null;
  const endBar = () => (bar ||= import('/assets/js/end-bar.js').catch(() => null));
  const ended = () => {
    over = true;
    endBar().then((m) => { if (m && over) { m.hideBar(); if (!resultBox.dataset.live) m.fadeTools(); } });
  };
  const restarted = () => { over = false; if (bar) bar.then((m) => { if (m && !over) { m.hideBar(); m.freeTools(); } }); };
  // closing the window by hand leaves the finished board: the bar takes over
  const leave = () => { dock(); if (over) endBar().then((m) => { if (m && over && !resultBox.classList.contains('as-pop')) m.showBar(resultBox, again); }); };
  const again = () => { if (solWrap) solWrap.hidden = false; else pop(); };
  let ownHide = 0;   // Solitaire: this file hid the card, so a new game didn't start
  const dock = () => {
    if (resultBox.parentNode === document.body) home.parent.insertBefore(resultBox, home.next && home.next.parentNode === home.parent ? home.next : null);
    resultBox.classList.remove('as-pop', 'cele-win', 'cele-lose', 'cele-draw'); scrim.hidden = true; document.body.classList.remove('result-open');
    if (endScene) { endScene(); endScene = null; }
    // Solitaire's overlay would cover the table again: closing the window shows the board
    if (solWrap) { solWrap.classList.remove('popped'); if (!solWrap.hidden) { ownHide++; solWrap.hidden = true; } }
  };
  const pop = () => {
    ended();
    if (resultBox.parentNode !== document.body) { home.parent = resultBox.parentNode; home.next = resultBox.nextSibling; document.body.appendChild(resultBox); }
    resultBox.classList.add('as-pop'); scrim.hidden = false; document.body.classList.add('result-open');
    if (solWrap) solWrap.classList.add('popped');
    // the end-of-game scene: a stage with fireworks for a win, a quieter one for a loss or a draw
    const kind = resultKind(resultBox);
    resultBox.classList.add('cele-' + kind);
    loadScene(kind, resultBox).then((stop) => { if (resultBox.classList.contains('as-pop')) endScene = stop; else stop(); });
    setTimeout(() => ([...resultBox.querySelectorAll('.btn')].find((b) => b.offsetWidth) || resultBox).focus({ preventScroll: true }), 700);
  };
  let was = !trigger.hidden;
  new MutationObserver(() => {
    const shown = !trigger.hidden;
    if (shown && !was) pop(); else if (!shown && was) dock();
    if (!shown) { if (ownHide) ownHide = 0; else restarted(); }
    was = shown;
  }).observe(trigger, { attributes: true, attributeFilter: ['hidden'] });
  [scrim, peek, close].forEach((el) => el.addEventListener('click', leave));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && resultBox.classList.contains('as-pop')) leave(); });
  // a button inside the card that starts a new game (Play again, Next level...) closes it as well
  resultBox.addEventListener('click', (e) => { if (e.target.closest('.btn')) dock(); });
}
