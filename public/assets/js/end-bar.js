// The bar shown once a game is over and its result window is closed: the result, Play again (or whatever the
// result window's own button says), Show result and All games. In full screen it sits at the top, where the
// status was; on phones and tablets at the bottom, within reach. On a wide page the side panel has these already
// (see .end-bar in site.css). Buttons beside the board that can't do anything any more fade out.

const T = (s) => (window.BGS_T ? window.BGS_T(s) : s);

// Buttons that still work after the end: Undo where the game allows it (it turns its own button off where it
// doesn't), starting the level or a chosen deal again, and looking closer at the board.
const STILL_WORKS = /^(new|undo|restart|zoom|deal|pick|review|sort|flip|prev|next)/;

let bar = null, faded = [];

export function fadeTools() {
  freeTools();
  const col = document.querySelector('.board-col, .sol-wrap');
  if (!col) return;
  faded = [...col.querySelectorAll('button[id], form button, .wg-keys button, [data-dir], [data-key], input[type="text"]')].filter((b) => !b.closest('.board-head, .result, .sol-options, #area, [role="grid"], .resume-card') && !STILL_WORKS.test(b.id) && !b.hasAttribute('aria-disabled'));
  faded.forEach((b) => { b.classList.add('ended-off'); b.setAttribute('aria-disabled', 'true'); });
}
export function freeTools() {
  faded.forEach((b) => { b.classList.remove('ended-off'); b.removeAttribute('aria-disabled'); });
  faded = [];
}
document.addEventListener('click', (e) => { if (e.target.closest?.('.ended-off')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

export function showBar(box, onShowResult) {
  hideBar();
  // an online game: Rematch and Play someone else, not the game's own Play again (it would only reset this board)
  const online = document.body.classList.contains('online') ? [...box.querySelectorAll('.ol-end .btn')] : [];
  const own = online[0] || box.querySelector('#again') || [...box.querySelectorAll('.btn')].find((b) => !b.hidden);
  bar = document.createElement('div');
  bar.className = 'end-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', T('The game is over'));
  const text = document.createElement('b');
  text.textContent = (box.querySelector('#result-text') || {}).textContent || '';
  bar.appendChild(text);
  const add = (label, cls, act) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.textContent = label;
    b.addEventListener('click', act);
    bar.appendChild(b);
    return b;
  };
  const again = own && !own.hidden && add(own.textContent.trim(), 'main', () => own.click());
  if (online[1]) add(online[1].textContent.trim(), '', () => online[1].click());
  const show = add(T('Show result'), '', onShowResult);
  const daily = new URLSearchParams(location.search).get('mode') === 'daily';
  const all = document.createElement('a');
  all.href = daily ? '/daily' : (document.querySelector('.tabbar a') || {}).href || '/';
  all.textContent = T(daily ? 'Today’s challenges' : 'All games');
  bar.appendChild(all);
  document.body.appendChild(bar);
  document.body.classList.add('has-end-bar');
  if (getComputedStyle(bar).display !== 'none') (again || show).focus({ preventScroll: true });
  window.dispatchEvent(new Event('endbar'));   // full screen makes room for it
}
export function hideBar() {
  if (!bar) return;
  bar.remove(); bar = null;
  document.body.classList.remove('has-end-bar');
  window.dispatchEvent(new Event('endbar'));
}
