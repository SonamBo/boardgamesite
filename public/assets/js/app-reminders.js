// Reminders in the Android app. They are scheduled on the phone itself from the progress saved there:
// no server, no account needed, and they work offline. Every page load plans them again, so playing today
// moves the "streak ends" reminder to tomorrow. At most one a day, and they stop after a week away.
import { store } from './store.js';
import { streak, activeToday } from './learn-progress.js';

const PREF = 'bgs-app-reminders';     // 'on' | 'off' | not set = not asked yet
const PLAYED = 'bgs-app-played';      // a game has been finished in the app
const IDS = [101, 102, 103];
const CHANNEL = 'reminders';
const HOUR = 19;                      // 7 pm, the phone's own time
let N = null;

const at = (daysAhead, now) => { const d = new Date(now); d.setDate(d.getDate() + daysAhead); d.setHours(HOUR, 0, 0, 0); return d; };

// What to send and when, from today's streak. Kept apart from the phone so it can be tested.
export function plan(now = new Date(), days = streak(), today = activeToday()) {
  const list = [];
  // first evening that has nothing played yet: today if there's time, otherwise tomorrow
  const first = !today && at(0, now) - now > 5 * 60000 ? 0 : 1;
  if (days > 0 && (today || first === 0)) {
    list.push({ when: at(first, now), title: 'Your ' + days + '-day streak ends tonight', body: 'One quick game or puzzle keeps it going.', url: '/daily' });
  } else {
    list.push({ when: at(1, now), title: 'Today’s 3 challenges are ready', body: 'Can you solve them all?', url: '/daily' });
  }
  list.push({ when: at(first + 2, now), title: 'Three new challenges today', body: 'A fresh set every day. Start a new streak?', url: '/daily' });
  list.push({ when: at(first + 6, now), title: 'Fancy a game?', body: 'Chess, Solitaire, Sudoku and 50 more are waiting.', url: '/' });
  return list;
}

const clear = () => N.cancel({ notifications: IDS.map((id) => ({ id })) }).catch(() => {});

async function schedule() {
  if (!N || store.get(PREF, null) !== 'on') return;
  const perm = await N.checkPermissions();
  await clear();
  if (perm.display !== 'granted') return;
  await N.createChannel({ id: CHANNEL, name: 'Streaks and daily challenges', importance: 3 }).catch(() => {});
  await N.schedule({ notifications: plan().map((r, i) => ({
    id: IDS[i], title: r.title, body: r.body, channelId: CHANNEL, extra: { url: r.url },
    // "about 7 pm" is fine: exact times need a permission that would send the player to Android's settings
    isExactNotification: false,
    schedule: { at: r.when, allowWhileIdle: true, isExactNotification: false }
  })) });
}

// Returns whether reminders are now on (the player can still say no to Android's own question).
async function turn(on) {
  if (!on) { store.set(PREF, 'off'); await clear(); return false; }
  const perm = await N.requestPermissions();
  if (perm.display !== 'granted') { store.set(PREF, 'off'); return false; }
  store.set(PREF, 'on');
  await schedule();
  return true;
}

// Asked once, after the first finished game, when the result card has been closed.
function ask() {
  if (store.get(PREF, null) || !store.get(PLAYED, null) || document.querySelector('.app-ask')) return;
  if (document.querySelector('dialog[open], .result.as-pop, .onb, .optin-ask, .consent') || document.body.matches('.in-lesson, .maxed')) return;
  const card = document.createElement('div');
  card.className = 'app-ask card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Reminders');
  card.innerHTML = '<img src="/assets/img/fox-wave-sm.webp" alt="" width="64" height="64">' +
    '<div><b>Want a nudge to keep your streak?</b><p>One notification in the evening, only on days you haven’t played.</p>' +
    '<div class="app-ask-btns"><button type="button" class="btn btn-gold" data-yes>Yes, remind me</button><button type="button" class="btn btn-outline" data-close>No thanks</button></div></div>';
  const done = (on) => { card.remove(); turn(on).catch(() => {}); };
  card.querySelector('[data-yes]').addEventListener('click', () => done(true));
  card.querySelector('[data-close]').addEventListener('click', () => done(false));
  document.body.appendChild(card);
}

function wireSwitch() {
  const box = document.getElementById('app-reminders-box'), sw = document.getElementById('app-reminders');
  if (!box || !sw) return;
  const msg = document.getElementById('app-reminders-msg');
  box.hidden = false;
  N.checkPermissions().then((p) => { sw.checked = store.get(PREF, null) === 'on' && p.display === 'granted'; }).catch(() => {});
  sw.addEventListener('change', async () => {
    const want = sw.checked;
    sw.disabled = true;
    const on = await turn(want).catch(() => false);
    sw.disabled = false; sw.checked = on;
    msg.textContent = want && !on ? 'Notifications are switched off for BoardGameSite in your phone’s settings. Turn them on there, then try again.' : on ? 'Done. We’ll remind you in the evening.' : 'Done. No more reminders.';
  });
}

export function startReminders(plugin) {
  if (!plugin) return;
  N = plugin;
  N.addListener('localNotificationActionPerformed', (e) => {
    const url = e && e.notification && e.notification.extra && e.notification.extra.url;
    if (typeof url === 'string' && /^\/[a-z/-]*$/.test(url)) location.href = url;
  });
  wireSwitch();
  schedule().catch(() => {});
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') schedule().catch(() => {}); });
  // the game-over card opening means a game was finished; closing it is the moment to ask
  let open = document.body.classList.contains('result-open');
  new MutationObserver(() => {
    const now = document.body.classList.contains('result-open');
    if (now && !open) store.set(PLAYED, 1);
    if (!now && open) setTimeout(ask, 700);
    open = now;
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  setTimeout(ask, 1500);
}
