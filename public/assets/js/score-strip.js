// The score strip in full screen: the side panel is out of sight there, so its scores, moves or clock show in a
// small bar beside the menu button. It copies the panel (one source for the numbers) and follows it as it changes.
// With two sides, the one to move has the gold cell. Games that show it all on the board itself have no strip.

// the board already says it: Mancala's stores, Reversi's bar, Hot Dice's and Pig's bars, Five Dice's card
const ON_BOARD = '.mc-board, .rv-players, .hd-wrap, .pig-board, .scorecard, .sb-record';
// shorter names than the panel's, to fit beside the menu
const SHORT = { 'Tiles left': 'Tiles', 'Pairs to take': 'Pairs', 'Pegs left': 'Pegs', 'Letters left': 'Letters', 'Words left': 'Words' };
// games where a side is a colour on the board: a dot beside each name says which
const COLOURS = '.go-board, .gm-players, .pc-cap, .bg-board, #bg-log';
const SKIP = ['lit'];   // Light Switch: the lights are in plain view

const text = (el) => el.textContent.trim();
const shown = (el) => !el.closest('[hidden]');

function cells() {
  const panel = document.querySelector('.panel');
  if (!panel || document.querySelector(ON_BOARD)) return [];
  const out = [];
  const level = panel.querySelector('.bx-levels #level');   // Box Pusher
  if (level) out.push({ name: 'Level', value: text(level) });
  panel.querySelectorAll('.solo-stats p').forEach((p) => {
    const b = p.querySelector('b'), s = p.querySelector('span');
    if (b && s && shown(p) && !SKIP.includes(b.id)) out.push({ name: SHORT[text(s)] || text(s), value: text(b) });
  });
  // two sides: "12 pieces" and "Captures 3" give the number; the word they share goes in front
  const sides = [...panel.querySelectorAll('.players .player')].filter((r) => shown(r) && /\d/.test(r.querySelector('small')?.textContent || ''));
  if (sides.length) {
    const parts = sides.map((r) => { const t = text(r.querySelector('small')).split('·')[0], n = t.match(/[-−]?\d[\d.,]*/)[0]; return { r, n, word: t.replace(n, '').replace(/[\s:]+$/, '').trim() }; });
    const words = parts.map((p) => p.word).sort((a, b) => b.length - a.length);
    if (words[0] && words.every((w) => w && words[0].startsWith(w))) out.push({ lead: words[0][0].toUpperCase() + words[0].slice(1) });
    parts.forEach(({ r, n }) => {
      const dot = document.querySelector(COLOURS) && r.querySelector('.dot'), st = dot && getComputedStyle(dot);
      out.push({ name: text(r.querySelector('b')), value: n, dot: st ? [st.backgroundColor, st.backgroundImage] : null, on: /\bturn-(you|cpu)\b/.test(r.className) });
    });
  }
  const bag = panel.querySelector('#lt-bag');   // Letter Tiles
  if (bag) out.push({ name: 'Bag', value: text(bag) });
  const foot = panel.querySelectorAll('#score-bags').length ? panel.querySelectorAll('#score-foot td') : [];   // Spades: the two teams
  if (foot.length) panel.querySelectorAll('.trick-panel thead th').forEach((th, i) => { if (i && foot[i]) out.push({ name: text(th), value: text(foot[i]) }); });
  const rank = panel.querySelector('#hv-rank');   // Letter Hive
  if (rank) out.push({ name: text(rank), value: text(panel.querySelector('#hv-score')) });
  return out.map((c) => (c.value ? { ...c, value: c.value.replace(/\s*\/\s*/, '/') } : c));
}

export function setupStrip() {
  const panel = document.querySelector('.panel');
  if (!panel || !(cells().length || panel.querySelector('#score-bags'))) return;
  const strip = document.createElement('div');
  strip.className = 'score-strip';
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Score');
  document.body.appendChild(strip);
  document.body.classList.add('has-strip');
  let last = '';
  const add = (to, tag, cls, t) => { const e = document.createElement(tag); if (cls) e.className = cls; if (t != null) e.textContent = t; to.appendChild(e); return e; };
  const paint = () => {
    if (!document.body.classList.contains('maxed')) return;
    const list = cells(), now = JSON.stringify(list) + innerWidth;
    if (now === last) return;
    last = now;
    strip.textContent = '';
    strip.hidden = !list.length;
    list.forEach((c) => {
      const s = add(strip, 'span', c.lead ? 'lead' : c.on ? 'on' : '');
      if (c.lead) { s.textContent = c.lead; return; }
      if (c.dot) { const d = add(s, 'i', 'side'); [d.style.backgroundColor, d.style.backgroundImage] = c.dot; }
      add(s, 'em', '', c.name);
      s.append(' ');
      add(s, 'b', '', c.value);
    });
    // narrow screens: smaller type, then no shared word, then smaller still
    strip.classList.remove('tight', 'bare', 'tiny');
    const tooWide = () => strip.scrollWidth > strip.clientWidth + 1 || [...strip.querySelectorAll('em')].some((e) => e.scrollWidth > e.clientWidth + 1);
    for (const k of ['tight', 'bare', 'tiny']) if (tooWide()) strip.classList.add(k);
  };
  let due = 0;
  const soon = () => { cancelAnimationFrame(due); due = requestAnimationFrame(paint); };
  new MutationObserver(soon).observe(panel, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  window.addEventListener('resize', soon);
  new MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}
