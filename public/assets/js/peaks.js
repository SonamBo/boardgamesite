// Shared engine for the "build on the waste pile" solitaires: TriPeaks, Golf and Pyramid.
// Each game describes its layout; this file handles the table, the deck, undo, saving and the end.
import { store } from './site.js';
import { setStatus, MASCOT, confirmNewGame, gameInProgress, hintButton, levelSwitch, addHintCount } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { clock, fmt, soloRecord, shake } from './solo.js';
import { Table, slotEl, placeSlot, rank, deck, roomBelow, fitWidth } from './cards.js';

export function cardGame(cfg) {
  const $ = (id) => document.getElementById(id);
  const area = $('area');
  const T = new Table(area);
  const stockSlot = slotEl(area, 'click stock', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>', cfg.deckLabel || 'Draw from the deck');
  const wasteSlot = slotEl(area, '');
  const timer = clock($('time'));
  const rec = soloRecord(cfg.key, { onPaint: (s, b) => { $('record').textContent = cfg.recordText(s, b, store); } });
  const g = { S: null, history: [], sel: null, started: false, done: false, won: false, L: {} };
  // Levels (Easy / Medium / Hard, or Golf's two): a level change starts a new game, after asking if one is under way
  if (cfg.levels && !cfg.levels.includes(store.get('bgs-' + cfg.slug + '-level', null))) store.set('bgs-' + cfg.slug + '-level', cfg.levels[cfg.defaultLevel || 0]);
  const getLevel = cfg.levels ? levelSwitch(cfg.slug, () => g.newGame(), cfg.levelNotes) : () => 'all';
  g.level = () => { const l = getLevel(); return cfg.levels && cfg.levels.includes(l) ? l : cfg.levels ? cfg.levels[cfg.defaultLevel || 0] : 'all'; };
  // Winnable deals come from a worker that tries shuffles until its solver finds a way to clear them
  let worker = null, dealId = 0;
  const winnableDeck = (level) => new Promise((resolve) => {
    const id = ++dealId;
    const fallback = () => import('./deal-worker-core.js').then((m) => resolve({ id, deck: m.findDeal(cfg.slug, level) }));
    try {
      if (!worker) worker = new Worker('/assets/js/deal-worker.js', { type: 'module' });
      const on = (e) => { if (e.data.id === id) { worker.removeEventListener('message', on); resolve(e.data); } };
      worker.addEventListener('message', on);
      worker.addEventListener('error', fallback, { once: true });
      worker.postMessage({ game: cfg.slug, level, id });
    } catch (e) { fallback(); }
  }).then((r) => (r.id === dealId ? r.deck : null));

  // The last 60 positions are saved with the game, so Undo still works after a reload. Undo never goes back
  // past a card drawn from the deck (drawing clears it), so it can't be used to look at what's coming.
  g.save = () => { if (g.S && g.started && !g.done) store.set(cfg.save, { S: g.S, elapsed: timer.elapsed(), history: g.history.slice(-60), scored: g.scored }); };
  g.push = () => { g.history.push(JSON.parse(JSON.stringify(g.S))); };
  g.start = () => {
    if (!g.started) { g.started = true; timer.start(0); rec.played(); track('game_start', { game: cfg.slug }); }
    else if (!timer.running) timer.start(timer.elapsed());   // a resumed game's clock waits for the first move
  };
  g.shake = (id) => { const el = T.els.get(id); if (el) shake(el, play); };
  g.status = setStatus;
  g.play = play;
  g.rank = rank;

  function measure() {
    const W = area.clientWidth;
    const L = g.L;
    const tall = (c) => { const ch = Math.round(c * 1.4); return cfg.bottomY({ ...L, cw: c, ch }) + ch + 4; };
    L.cw = fitWidth(Math.floor(Math.min(cfg.maxCw || 96, W / cfg.cols)), 28, roomBelow(area), tall);
    L.ch = Math.round(L.cw * 1.4);
    L.left = Math.floor((W - cfg.cols * L.cw) / 2);
    T.size(Math.round(L.cw * (cfg.scale || 1)));
  }
  g.render = () => {
    if (!g.S) return;
    T.hideAll();
    const L = g.L;
    const items = cfg.layout(g.S, L, g);
    items.forEach((it) => T.place(it.id, it.x, it.y, it));
    // stock and waste along the bottom
    const by = cfg.bottomY(L);
    const sx = L.left + (cfg.stockX || 0) * L.cw, wx = sx + L.cw + Math.round(L.cw * 0.3);
    // the deck and waste outlines are the size of the cards (Golf draws its cards a little smaller)
    const sw = Math.round(L.cw * (cfg.scale || 1)), sh = Math.round(sw * 1.4);
    placeSlot(stockSlot, sx, by, sw, sh);
    placeSlot(wasteSlot, wx, by, sw, sh);
    const canDraw = cfg.canDraw(g.S);
    stockSlot.classList.toggle('click', canDraw);
    // the turn-over arrow shows only when the empty deck really can be turned over (Pyramid, with passes left)
    stockSlot.classList.toggle('empty', !g.S.stock.length && canDraw);
    stockSlot.classList.toggle('spent', !g.S.stock.length && !canDraw);
    stockSlot.setAttribute('aria-label', g.S.stock.length ? (cfg.deckLabel || 'Draw from the deck') : canDraw ? 'Turn the deck over' : 'The deck is empty');
    g.S.stock.slice(-3).forEach((id, k, a) => T.place(id, sx + k * 3, by - k * 2, { up: false, z: 2 + k }));
    const w = g.S.waste;
    const open = cfg.wasteOpen || 1;   // how many waste cards can be played (Pyramid: the top two)
    w.slice(-3).forEach((id, k, a) => T.place(id, wx + k * Math.round(L.cw * (cfg.fanWaste ? 0.22 : 0)), by, { up: true, z: 5 + k, sel: g.sel === id, tab: k >= a.length - open && !!cfg.wasteTappable }));
    area.style.height = (by + L.ch + 4) + 'px';
    const note = $('stock-left');
    if (note) note.textContent = String(g.S.stock.length);
    $('undo').disabled = !g.history.length || g.won;
    if (cfg.afterRender) cfg.afterRender(g);
  };
  // mood: 'win', 'draw' or 'lose' for the mascot (Golf picks its own from the score)
  g.finish = (won, text, sub, mood) => {
    g.done = true; g.won = won;
    timer.stop();
    const t = timer.elapsed();
    let record = false;
    if (won) record = rec.won(cfg.bestLevel || (g.S && g.S.level) || 'all', t); else rec.lost();
    // a lost game can still be taken back with Undo, so it stays saved until a new game starts
    if (won) store.set(cfg.save, null); else store.set(cfg.save, { S: g.S, elapsed: t, history: g.history.slice(-60), scored: g.scored, over: true });
    g.render();
    setStatus(won || !g.history.length ? text : text + '. Undo to try another way', won ? '' : 'neutral');
    $('result-img').src = MASCOT[mood || (won ? 'win' : cfg.nearWin && cfg.nearWin(g.S) ? 'draw' : 'lose')];
    $('result-text').textContent = text;
    $('result-sub').textContent = sub + (won ? ' Time ' + fmt(t) + '.' + (record ? ' A new best time!' : '') : '');
    addHintCount($('result-sub'));
    $('result').hidden = false;
    play(won ? 'win' : 'lose', 0.1);
    track('game_end', { game: cfg.slug, result: won ? 'win' : 'lose' });
  };
  g.after = () => {
    g.render();
    const end = cfg.check(g.S, g);
    if (end) return;
    g.save();
  };

  area.addEventListener('click', (e) => {
    if (g.done || !g.S) return;
    if (e.target.closest('.stock') || (T.idFrom(e) != null && g.S.stock.includes(T.idFrom(e)))) {
      if (!cfg.canDraw(g.S)) { shake(stockSlot, play); setStatus(cfg.emptyDeck || 'The deck is empty', 'neutral'); return; }
      g.start(); g.sel = null;
      g.history = [];   // a drawn card can't be taken back
      cfg.draw(g.S);
      play('flip');
      return g.after();
    }
    const id = T.idFrom(e);
    if (id == null) { g.sel = null; return g.render(); }
    cfg.tap(id, g);
  });
  area.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.pc')) { e.preventDefault(); e.target.click(); } });
  // Hint: lights up a card you can play, or says to draw
  const hint = hintButton({
    label: 'Hint',
    shown: () => true,
    find: () => {
      if (g.done) return 'The game is over';
      if (!g.S) return null;
      const h = cfg.hint ? cfg.hint(g.S, g) : [];
      // a solver's hint: { remove: [ids] } or { draw }, with `lost` when the deal can no longer be won
      if (!Array.isArray(h)) {
        // Undo goes back only to the last card drawn, so it's worth suggesting only if the deal could still be won there
        const lost = h.lost && h.lost + (g.history.length && cfg.canWin(g.history[0]) !== false ? '. Undo to try another way' : '. Start a new game, or play on');
        if (lost) setTimeout(() => setStatus(lost, 'neutral'), 0);
        if (h.draw) return [stockSlot];
        if (h.ids && h.ids.length) return h.ids.map((id) => T.els.get(id));
        return lost || 'No moves left';
      }
      if (h.length) return h.map((id) => T.els.get(id));
      return cfg.canDraw(g.S) ? 'Nothing to play: draw from the deck' : 'No moves left';
    }
  });

  g.newGame = async () => {
    const level = g.level();
    let d = null;
    if (cfg.winnable) {
      g.dealing = true;
      if (!g.S) area.dataset.dealt = '0';   // the first deal is on its way (tests wait for it)
      setStatus('Shuffling a deal that can be won…', 'neutral');
      d = await winnableDeck(level);
      g.dealing = false;
      if (!d) return;   // a newer deal was asked for meanwhile
    }
    g.S = cfg.deal(d || deck(), level); g.S.level = level;
    area.dataset.dealt = '1';
    g.history = []; g.sel = null; g.started = false; g.done = false; g.won = false; g.scored = null;
    hint.reset();
    timer.reset();
    $('result').hidden = true;
    store.set(cfg.save, null);
    g.render();
    setStatus(cfg.intro, 'neutral');
  };
  function resume() {
    const s = store.get(cfg.save, null);
    if (!s || !s.S || !Array.isArray(s.S.stock) || !Array.isArray(s.S.waste)) return false;
    if (cfg.levels && s.S.level && s.S.level !== g.level()) document.querySelectorAll('[data-level]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === s.S.level)));
    g.S = s.S; g.history = Array.isArray(s.history) ? s.history.filter((h) => h && Array.isArray(h.stock)) : []; g.sel = null; g.started = true; g.done = false; g.won = false; g.scored = s.scored ?? null;
    // the clock shows the saved time and waits for the next move
    timer.start(Number(s.elapsed) || 0); timer.stop();
    g.render();
    setStatus('Your game is where you left it', 'neutral');
    if (s.over) cfg.check(g.S, g, true);   // a lost game: show the result again (Undo still works)
    return true;
  }
  window.addEventListener('pagehide', g.save);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') g.save(); });   // the clock pauses by itself
  $('undo').addEventListener('click', () => {
    if (!g.history.length || g.won) return;
    if (g.done) { g.done = false; $('result').hidden = true; timer.start(timer.elapsed()); }   // back from a lost position
    g.S = g.history.pop(); g.sel = null; play('card'); g.render(); setStatus(cfg.intro, 'neutral'); g.save();
  });
  $('new-game').addEventListener('click', async () => { if (!(await confirmNewGame())) return; play('shuffle'); g.newGame(); });
  $('again').addEventListener('click', () => { play('shuffle'); g.newGame(); });
  let raf = 0;
  window.addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { measure(); g.render(); }); });
  measure();
  if (!resume()) g.newGame();
  // a game under way asks before a new one replaces it; it already counts as played
  gameInProgress(() => g.started && !g.done, { note: 'It will count as played, not won.' });
  return g;
}
