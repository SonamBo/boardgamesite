// Serves public/ the way Firebase Hosting does (cleanUrls: /play/spades -> /play/spades.html),
// so the tests can load the built site without deploying it. Usage: node tests/server.mjs [port]
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.argv[2] || process.env.PORT || 8765);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };

async function file(p) { try { const s = await stat(p); return s.isFile() ? p : null; } catch { return null; } }

export function start(port = PORT) {
  const server = http.createServer(async (req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const base = normalize(join(ROOT, url));
    if (!base.startsWith(ROOT.replace(/\/$/, ''))) { res.writeHead(403); return res.end(); }
    const hit = (await file(base)) || (await file(base + '.html')) || (await file(join(base, 'index.html')));
    if (!hit) { res.writeHead(404, { 'Content-Type': 'text/html' }); return res.end(await readFile(join(ROOT, '404.html')).catch(() => 'Not found')); }
    res.writeHead(200, { 'Content-Type': TYPES[extname(hit)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(await readFile(hit));
  });
  return new Promise((ok) => server.listen(port, () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) start().then(() => console.log(`Serving public/ on http://localhost:${PORT}`));
