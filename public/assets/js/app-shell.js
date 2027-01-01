// Only loaded inside the Android app (see site.js). The website never runs this.
// Native bits come from Capacitor's bridge (window.Capacitor.Plugins), so no bundler is needed.
const C = window.Capacitor;
const P = (C && C.Plugins) || {};
const TAB_ROOTS = ['/daily', '/learn', '/dashboard', '/account'];

// ---------- The strips behind the phone's status and navigation bars match the page ----------
// The header's colour normally, the table's in a full-screen game; the clock and icons turn light or dark to suit.
let lastBar = '';
function paintBars() {
  const parts = (el) => (el ? getComputedStyle(el).backgroundColor.match(/[\d.]+/g) || [] : []).map(Number);
  const solid = (c) => c.length >= 3 && (c.length < 4 || c[3] > .9);
  const full = document.body.classList.contains('maxed') ? [34, 9, 15] : []; // the full-screen table's dark wine colour
  const c = [full, parts(document.querySelector('.sidebar')), parts(document.body), [255, 247, 236]].find(solid);
  const hex = '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  if (hex === lastBar) return;
  lastBar = hex;
  // DARK = light icons for a dark background, LIGHT = dark icons for a light one.
  // The colour goes on after the style, because setting the style repaints the strips.
  const color = () => P.ScreenEdges?.setColor?.({ color: hex })?.catch?.(() => {});
  const style = P.SystemBars?.setStyle?.({ style: c[0] * .3 + c[1] * .59 + c[2] * .11 < 140 ? 'DARK' : 'LIGHT' });
  if (style && style.then) style.then(color, color); else color();
}
paintBars();
const barWatch = new MutationObserver(() => { paintBars(); setTimeout(paintBars, 400); });
barWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
barWatch.observe(document.body, { attributes: true, attributeFilter: ['class'] });

// ---------- Android back button ----------
// 1) close whatever is open on top (a dialog, the game-over card, the welcome, full screen);
// 2) otherwise go back a page; from a tab's main page go to Play; on Play, leave the app.
const visible = (el) => el && !el.hidden && el.getClientRects().length > 0;
function closeTopLayer() {
  const dlg = [...document.querySelectorAll('dialog[open]')].pop();
  if (dlg) { dlg.dispatchEvent(new Event('cancel', { cancelable: true })); if (dlg.open) dlg.close(); return true; }
  const layer = [...document.querySelectorAll('.result.as-pop, [role="dialog"]')].filter(visible).pop();
  if (layer) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (visible(layer) && layer.matches('.result.as-pop, [role="dialog"]')) {
      const x = layer.querySelector('.result-x, [data-close], .close, [aria-label^="Close"], .onb-skip, [data-skip]');
      if (x) x.click();
    }
    return true;
  }
  if (document.body.classList.contains('maxed')) { document.getElementById('max-btn')?.click(); return true; }
  return false;
}
P.App?.addListener?.('backButton', ({ canGoBack }) => {
  if (closeTopLayer()) return;
  const path = location.pathname.replace(/\/$/, '') || '/';
  if (path === '/') { P.App.exitApp(); return; }
  if (TAB_ROOTS.includes(path)) { location.href = '/'; return; }
  if (canGoBack) history.back(); else location.href = '/';
});

// ---------- Links to other websites open in the phone's browser, not inside the app ----------
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href]');
  if (!a || e.defaultPrevented) return;
  let u; try { u = new URL(a.href, location.href); } catch (err) { return; }
  if (!/^https?:$/.test(u.protocol) || u.host === location.host) return;
  e.preventDefault();
  location.href = u.href; // Capacitor hands any page outside the app to the phone's browser
}, true);

// ---------- Google sign-in ----------
// The button shows only in builds that include Android's Google sign-in (see docs/APP.md).
if (P.FirebaseAuthentication) document.documentElement.classList.add('has-google');

// ---------- Sharing ----------
// Android's web view has no share sheet of its own; the games call navigator.share, so give them the phone's.
if (!navigator.share && P.Share) {
  navigator.share = ({ title, text, url } = {}) => P.Share.share({ title, text, url });
}

// ---------- Reminders ----------
import('/assets/js/app-reminders.js').then((m) => m.startReminders(P.LocalNotifications)).catch(() => {});

// ---------- Hide the launch screen once the page has drawn ----------
const hideSplash = () => P.SplashScreen?.hide?.({ fadeOutDuration: 200 }).catch?.(() => {});
if (document.readyState === 'complete') hideSplash(); else addEventListener('load', hideSplash, { once: true });
setTimeout(hideSplash, 2500); // never keep it up if something on the page is slow
