// Load-time check on a slow connection, for comparing the site before and after a speed change.
// Serves public/ with gzip (as Firebase Hosting does) and loads each page in Chrome with the network slowed to
// "slow 4G" (300 ms round trip, 1.6 Mbit/s), first visit, nothing cached. Prints the median of 3 loads.
// Usage (after `python3 build.py`): node speed.mjs [page …]   e.g. node speed.mjs / /play/solitaire
import { chromium } from '@playwright/test';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' };
const ZIP = /\.(html|js|css|json|svg|webmanifest)$/;
const isFile = async (p) => { try { return (await stat(p)).isFile() ? p : null; } catch { return null; } };
const server = http.createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const base = normalize(join(ROOT, url));
  const hit = (await isFile(base)) || (await isFile(base + '.html')) || (await isFile(join(base, 'index.html')));
  if (!hit) { res.writeHead(404); return res.end(); }
  let body = await readFile(hit);
  const head = { 'Content-Type': TYPES[extname(hit)] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
  if (ZIP.test(hit) && /gzip/.test(req.headers['accept-encoding'] || '')) { body = gzipSync(body); head['Content-Encoding'] = 'gzip'; }
  res.writeHead(200, head); res.end(body);
});
await new Promise((ok) => server.listen(8790, ok));

// what "ready" means on each kind of page: the thing the visitor came for is drawn
const READY = { '/': '.games a, .game-card', '/play/solitaire': '#area .pc.face', '/play/spades': '#area .pc.face', '/play/chess': '#chess-board button', '/play/sudoku': '#grid .sdk-cell' };
const pages = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(READY);
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log('page'.padEnd(18), 'requests', ' KB', '  DOM ready', '  ready', '  load');
for (const path of pages) {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const ctx = await browser.newContext({ viewport: { width: 1074, height: 802 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('bgs-consent', JSON.stringify('no')); } catch (e) { /* ignore */ } });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 200 * 1024, uploadThroughput: 94 * 1024 });
    let bytes = 0, count = 0;
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; count++; });
    const t0 = Date.now();
    await page.goto('http://localhost:8790' + path, { waitUntil: 'domcontentloaded' });
    const dom = Date.now() - t0;
    await page.waitForSelector(READY[path] || 'body', { state: 'attached', timeout: 60000 });
    const ready = Date.now() - t0;
    await page.waitForLoadState('load');
    const load = Date.now() - t0;
    await page.waitForTimeout(300);
    runs.push({ dom, ready, load, bytes, count });
    await ctx.close();
  }
  const m = (k) => median(runs.map((r) => r[k]));
  console.log(path.padEnd(18), String(m('count')).padStart(8), String(Math.round(m('bytes') / 1024)).padStart(4), (m('dom') / 1000).toFixed(1).padStart(9) + ' s', (m('ready') / 1000).toFixed(1).padStart(6) + ' s', (m('load') / 1000).toFixed(1).padStart(5) + ' s');
}
await browser.close();
server.close();
