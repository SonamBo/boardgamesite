// Screenshots of the card games (or GAMES=…) at three window sizes, for before/after comparison of layout work.
// Usage (after `python3 build.py`): node baseline.mjs [outDir] [baseURL]
// With no baseURL it serves public/ itself; pass a preview link to capture a deployed copy instead.
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { start } from './server.mjs';

const out = process.argv[2] || 'baseline-out';
let base = process.argv[3];
let server;
if (!base) { server = await start(8766); base = 'http://localhost:8766'; }

const CARDS = ['solitaire', 'freecell', 'spider', 'hearts', 'spades', 'gin-rummy', 'crazy-eights', 'tripeaks', 'pyramid', 'golf'];
// GAMES=chess,sudoku node baseline.mjs … captures other games; GAMES=all adds the boards named in the UX review.
const GAMES = process.env.GAMES === 'all' ? [...CARDS, 'chess', 'checkers', 'russian-checkers', 'go', 'sudoku', 'reversi', 'backgammon']
  : process.env.GAMES ? process.env.GAMES.split(',') : CARDS;
const SIZES = { desktop: [1074, 802], laptop: [805, 601], phone: [390, 844] };

await mkdir(out, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
for (const [name, [width, height]] of Object.entries(SIZES)) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem('bgs-consent', JSON.stringify('no')); } catch (e) { /* ignore */ } });
  for (const slug of GAMES) {
    const page = await ctx.newPage();
    await page.goto(`${base}/play/${slug}`, { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${slug}-${name}.png` });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
server?.close();
console.log(`Saved ${GAMES.length * Object.keys(SIZES).length} screenshots to ${out}/`);
