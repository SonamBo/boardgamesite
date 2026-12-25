// Game thumbnails made from the real game: opens each game, takes a picture of its board or card table as the
// player sees it at the start, and saves it to thumbs-raw/<slug>.png. tests/thumbs.py then places each one on
// the thumbnail background (480 × 360) in public/assets/img/thumb/. The board used for playing isn't changed.
// Usage (after `python3 build.py`): node thumbs.mjs [slug …]   then   python3 thumbs.py
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { start } from './server.mjs';

// what to photograph on each page: the board itself, without the buttons under it
export const SHOTS = {
  chess: '#chess-board', checkers: '.board-wrap', 'russian-checkers': '.board-wrap', 'brazilian-checkers': '.board-wrap',
  go: '#go-board', reversi: '#board', 'four-in-a-row': '.board-col > .board-head + *',
  'five-in-a-row': '.board-fit > :first-child', 'nine-mens-morris': '.board-fit > :first-child', hex: '.board-fit > :first-child',
  mancala: '.board-fit > :first-child', backgammon: '.board-fit > :first-child', 'dots-and-boxes': '.board-fit > :first-child',
  'tic-tac-toe': '.board-fit > :first-child', ludo: '.board-fit > :first-child', 'snakes-and-ladders': '.board-fit > :first-child',
  sudoku: '#grid', mines: '#field', 'slide-merge': '#merge-board', 'sliding-tiles': '#slide-board', 'picture-logic': '#pic-grid',
  'box-pusher': '#box-board', 'peg-solitaire': '#peg-board', 'light-switch': '#ls-grid', 'tower-of-hanoi': '.hn-board', 'tile-match': '.tm-wrap',
  'five-dice': '.dice-tray', 'hot-dice': '.dice-felt.hd-play', 'liars-dice': '.dice-felt.ld-wrap', 'dice-poker': '.dice-felt.dp-wrap',
  'shut-the-box': '.dice-felt.sb-wrap', pig: '.dice-felt.pig-board', 'ship-captain-crew': '.dice-felt.scc-board',
  solitaire: '#table', freecell: '.card-table', spider: '.card-table', hearts: '.card-table', spades: '.card-table',
  'gin-rummy': '.card-table', 'crazy-eights': '.card-table', tripeaks: '.card-table', pyramid: '.card-table', golf: '.card-table'
};

// boards that start empty get a few moves first (yours, and the computer's replies), so the picture shows a game
// under way: the n-th clickable point of the board, as a fraction of how many there are
const MOVES = {
  reversi: [0.3, 0.6, 0.2, 0.7, 0.5],
  'tic-tac-toe': [0.5, 0.0], go: [0.4, 0.62, 0.3], 'five-in-a-row': [0.5, 0.52, 0.47],
  hex: [0.5, 0.45, 0.6]
};
// dice games are photographed after a roll, so the dice show their faces: the buttons to press, in order
const ROLLS = {
  'five-dice': ['#roll'], 'hot-dice': ['#roll', '.hd-play button.die:has-text("Score")'], 'dice-poker': ['#roll'], 'shut-the-box': ['#sb-roll'], pig: ['#roll'],
  'ship-captain-crew': ['#roll']
};
// boards much taller than the thumbnail's 4:3: only their top, this many times as tall as wide
const CLIP = { 'five-dice': 0.72 };
// boards whose picture isn't a plain rectangle (rounded corners): photographed on a transparent page
const CUTOUT = new Set(['sudoku', 'mines', 'slide-merge', 'sliding-tiles', 'picture-logic', 'go', 'four-in-a-row', 'nine-mens-morris', 'dots-and-boxes', 'tic-tac-toe', 'mancala', 'hex', 'checkers', 'russian-checkers', 'brazilian-checkers', 'box-pusher', 'peg-solitaire', 'light-switch', 'tower-of-hanoi', 'tile-match']);
// boards whose frame is drawn around them (a shadow, not a border): photographed with this much room on each side
const ROOM = { 'peg-solitaire': 13, 'light-switch': 8, 'tower-of-hanoi': 7, 'tile-match': 7 };
// a roll that shows the game well: rolled again on a new page until this is true (Pig: not a 1, which ends the
// turn; Ship, Captain and Crew: the ship, captain and crew found, so no die is greyed out)
const READY = {
  pig: () => document.getElementById('pot').textContent.trim() !== '0',
  'ship-captain-crew': () => !document.querySelector('.die.dim')
};
// the three Checkers games start alike, so each picture shows a moment of its own game (squares 0–63 from the top):
// a gold king and a jump coming up; a flying king on the long diagonal; three black pieces in one capture
const at = (gold, black, kings) => { const b = Array(64).fill(0); gold.forEach((i) => { b[i] = 1; }); black.forEach((i) => { b[i] = -1; }); kings.forEach((i) => { b[i] *= 2; }); return b; };
const SAVED = {
  'nine-mens-morris': ['bgs-morris-game', { side: 'first', me: 1, moves: ['4', '10', '3', '5', '8', '1', '0', '21', '7', '6', '12', '19', '17x6', '6'] }],
  'dots-and-boxes': ['bgs-dots-game', { n: 4, side: 'first', first: 1, lines: 'h:2:1 h:1:3 h:0:2 v:2:1 v:1:0 h:0:3 v:3:1 v:3:4 v:2:0 h:1:1 h:4:3 h:0:0 v:1:4 v:0:2 v:0:3 h:1:2 v:0:4 h:4:2 h:3:2 v:3:3 h:3:3 v:3:2 v:3:0 v:2:3 h:1:0 v:1:3 h:3:0 h:2:0 v:2:4 h:2:3'.split(' ') }],
  'four-in-a-row': ['bgs-c4-game', ['.......', '.......', '...2...', '..212..', '.2112.1', '.1221.1'].join('').split('').map((c) => Number(c) || 0)],
  checkers: ['bgs-ck-game', at([3, 40, 42, 46, 49, 51, 53, 58, 62], [1, 7, 8, 12, 14, 17, 21, 26, 33], [3])],
  'russian-checkers': ['bgs-rck-game', at([35, 44, 46, 51, 53, 56, 58, 60, 62], [1, 3, 5, 7, 10, 12, 14, 19, 23, 24], [35])],
  'brazilian-checkers': ['bgs-bck-game', at([42, 46, 51, 53, 56, 58, 60, 62], [1, 3, 5, 7, 12, 14, 17, 19, 33], [])]
};
// Puzzles come back by themselves, without asking: a game under way for each
const pic = '..###...../.##.#...../#####...../..###...../..###....#/..########/..########/..#######./...#####../....#.#...'.split('/').map((row) => [...row].map((c) => (c === '#' ? 1 : 0)));
const runs = (line) => (line.join('').match(/1+/g) || ['']).map((r) => r.length);
const GIVEN = '11001.000100111000011000010100010001100101001100010001010000110000111001000010011';
const PUZZLES = {
  sudoku: ['bgs-sdk-game', { level: 'medium', solution: [...'534678912672195348198342567859761423426853791713924856961537284287419635345286179'].map(Number),
    puzzle: [...'534678912672195348198342567859761423426853791713924856961537284287419635345286179'].map((d, i) => (GIVEN[i] === '1' ? Number(d) : 0)),
    grid: [...'534678912672195348198342567859761423426853791713924856961537284287419635345286179'].map((d, i) => (GIVEN[i] === '1' || [2, 12, 20, 30, 41, 50, 66].includes(i) ? Number(d) : 0)), notes: Array(81).fill(0), hints: 0, elapsed: 60000, history: [] }],
  mines: ['bgs-mines-game', { level: 'easy', fair: true, seed: 1, startC: 40, hints: 0, elapsed: 30000, mines: [2, 5, 12, 17, 28, 34, 47, 60, 66, 75], flags: [12, 17, 28, 34, 60],
    open: [13, 14, 15, 20, 21, 22, 23, 24, 29, 30, 31, 32, 33, 38, 39, 40, 41, 42, 48, 49, 50, 51, 57, 58, 59] }],
  'slide-merge': ['bgs-merge-game', { grid: [[2, 4, 0, 2], [8, 16, 4, 0], [128, 64, 32, 8], [256, 512, 1024, 2048]], score: 20480, won: true, keepGoing: true }],
  'sliding-tiles': ['bgs-slide-game', { level: 'medium', tiles: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 12, 13, 14, 11, 15], moves: 40, elapsed: 60000 }],
  'box-pusher': ['bgs-box-game', { id: '24', player: 30, boxes: [22, 31, 47, 59], moves: 3, pushes: 1 }],
  'peg-solitaire': ['bgs-peg-game', { pegs: [...'0011100000100011000111101111111110100111000011100'].map((v, i) => v === '1' && (Math.floor(i / 7) > 1 && Math.floor(i / 7) < 5 || i % 7 > 1 && i % 7 < 5)), elapsed: 60000 }],
  'light-switch': ['bgs-lights-game', { level: 'medium', lights: [...'0100111100010100011110010'].map((v) => v === '1'), moves: 2, par: 7, elapsed: 20000 }],
  'tower-of-hanoi': ['bgs-hanoi-game', { n: 4, pegs: [[4, 3], [2], [1]], moves: 2, elapsed: 20000 }],
  'picture-logic': ['bgs-pic-game', { level: 'medium', elapsed: 60000, P: { n: 10, pic, rowClues: pic.map(runs), colClues: pic[0].map((_, c) => runs(pic.map((row) => row[c]))) }, state: pic.flat().map((v, i) => (i < 70 || i > 90 ? (v ? 1 : 0) : 0)) }]
};
const slugs = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS);
const server = await start(8791);
await mkdir('thumbs-raw', { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await browser.newContext({ viewport: { width: 1074, height: 802 }, deviceScaleFactor: 2 });
await ctx.addInitScript(() => { localStorage.setItem('bgs-consent', JSON.stringify('no')); localStorage.setItem('bgs-anim', JSON.stringify('off')); });
for (const slug of slugs) {
  let page;
  for (let tries = 0; tries < 20; tries++) {
    page = await ctx.newPage();
    if (SAVED[slug]) await page.addInitScript(([k, board]) => localStorage.setItem(k, JSON.stringify({ ...(Array.isArray(board) ? { board } : board), quiet: 0, seen: {}, toMove: 1, lastPath: null, mode: 'cpu', me: 1 })), SAVED[slug]);
    if (PUZZLES[slug]) await page.addInitScript(([k, g]) => { localStorage.setItem(k, JSON.stringify(g)); if (g.level) localStorage.setItem({ 'bgs-sdk-game': 'bgs-sdk-level', 'bgs-mines-game': 'bgs-mines-level', 'bgs-slide-game': 'bgs-slide-level', 'bgs-pic-game': 'bgs-pic-level' }[k], JSON.stringify(g.level)); }, PUZZLES[slug]);
    await page.goto('http://localhost:8791/play/' + slug, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    if (SAVED[slug]) await page.click('.resume-card [data-r="1"]');
    for (const sel of ROLLS[slug] || []) {
      await page.locator(sel).click().catch(() => {});
      await page.waitForTimeout(2200);
    }
    if (!READY[slug] || await page.evaluate(READY[slug])) break;
    await page.close();
  }
  // no hover rings, selection or focus outlines in the picture
  await page.mouse.move(0, 0);
  await page.addStyleTag({ content: '*:focus { outline: none !important; } .resume-card { display: none !important; } #pic-grid { background: #FFFBF3; border-radius: 10px; } #pic-grid .pic-clue { background: none !important; color: #2E1B10 !important; }' });
  const el = page.locator(SHOTS[slug]).first();
  for (const f of MOVES[slug] || []) {
    // Reversi: only the squares where a move is possible
    const pts = el.locator(slug === 'reversi' ? '.can' : 'button, [role="button"], .hit');
    const n = await pts.count();
    if (n) await pts.nth(Math.min(n - 1, Math.floor(f * n))).click({ force: true }).catch(() => {});
    await page.waitForTimeout(1800);
  }
  await page.mouse.move(0, 0);
  if (CLIP[slug]) {
    await el.scrollIntoViewIfNeeded();
    const r = await el.boundingBox();
    await page.screenshot({ path: `thumbs-raw/${slug}.png`, animations: 'disabled', clip: { x: r.x, y: r.y, width: r.width, height: r.width * CLIP[slug] } });
  } else if (CUTOUT.has(slug)) {
    // clear the page behind the board (its parents only, never the board or its pieces)
    await el.evaluate((node) => { for (let n = node.parentElement; n; n = n.parentElement) n.style.setProperty('background', 'transparent', 'important'); });
    const room = ROOM[slug] || 0, r = await el.boundingBox();
    if (room) await page.addStyleTag({ content: '.board-head, .tm-bar, .peg-tools, .board-hint { visibility: hidden !important; } .board-fit { overflow: visible !important; }' });
    if (room) await page.screenshot({ path: `thumbs-raw/${slug}.png`, animations: 'disabled', omitBackground: true, clip: { x: r.x - room, y: r.y - room, width: r.width + 2 * room, height: r.height + 2 * room } });
    else await el.screenshot({ path: `thumbs-raw/${slug}.png`, animations: 'disabled', omitBackground: true });
  } else await el.screenshot({ path: `thumbs-raw/${slug}.png`, animations: 'disabled' });
  console.log('shot', slug);
  await page.close();
}
await browser.close();
server.close();
