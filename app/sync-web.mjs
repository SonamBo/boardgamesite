// Copies the built website (../public, made by `python3 build.py`) into www/, the folder Capacitor packs into the app.
// Leaves out what the app doesn't need: other-language copies of the site, search-engine files, and test pages.
import { cpSync, rmSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SRC = new URL('../public/', import.meta.url).pathname;
const OUT = new URL('./www/', import.meta.url).pathname;
const SKIP_DIRS = ['de', 'es', 'fr', 'pt', 'ru', 'arcadepod'];
const SKIP_FILES = /^(de|es|fr|pt|ru)\.html$|^sw\.js$|\.txt$|^sitemap.*\.xml$|^robots\.txt$|^404\.html$/;

if (!existsSync(join(SRC, 'assets/css/site.min.css'))) {
  console.error('public/ is not built yet: run `python3 build.py` in the repo root first.');
  process.exit(1);
}
rmSync(OUT, { recursive: true, force: true });
cpSync(SRC, OUT, {
  recursive: true,
  filter: (path) => {
    const rel = relative(SRC, path);
    if (!rel) return true;
    const top = rel.split(sep)[0];
    if (SKIP_DIRS.includes(top)) return false;
    if (!rel.includes(sep) && SKIP_FILES.test(rel)) return false;
    return !rel.split(sep).some((p) => p.startsWith('.'));
  }
});

let files = 0, bytes = 0;
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); const s = statSync(p); if (s.isDirectory()) walk(p); else { files++; bytes += s.size; } } })(OUT);
console.log(`www/ ready: ${files} files, ${(bytes / 1048576).toFixed(1)} MB`);
