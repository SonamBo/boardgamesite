// Search over the whole site: games, lessons, guides, videos, articles and pages. The button in the header opens it
// (site.js loads this file then), and /search has it as a page. The list is built by build.py into
// /assets/search/<lang>.json: { ui, pop, items: [{ t: title, u: address, k: kind, d: line under it, x: other words, g: game }] }.
import { track } from './firebase.js';

const LANG = ['es', 'fr', 'de', 'pt', 'ru'].includes(document.documentElement.lang) ? document.documentElement.lang : 'en';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// letters and numbers only, no accents or apostrophes, so "liars dice" finds Liar’s Dice and "echecs" finds Échecs
export const plain = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// ---------- Finding ----------
const SKIP = new Set(['how', 'to', 'the', 'a', 'an', 'of', 'in', 'on', 'for', 'is', 'i', 'and', 'with', 'do', 'you']);
// words people use for each kind of page
const KIND = { game: 'game games play', guide: 'guide rules learn strategy tips', path: 'lessons learn course path', lesson: 'lesson lessons learn', video: 'video watch youtube tutorial', type: 'game games type category', article: 'article read', page: '' };
const WEIGHT = { game: 30, type: 40, path: 15, guide: 12, video: 11, page: 10, lesson: 5, article: 5 };

export function prepare(items) {
  return items.map((it) => {
    const t = plain(it.t), x = plain(it.x || '');
    return { it, t, tw: t.split(' '), x, xw: x ? x.split(' ') : [], d: ' ' + plain(it.d || ''), k: KIND[it.k] || '' };
  });
}
function off(a, b, most) {   // edits between two words, giving up beyond `most`
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], prev2[j - 2] + 1);
      low = Math.min(low, row[j]);
    }
    if (low > most) return most + 1;
    prev2 = prev; prev = row;
  }
  return prev[b.length];
}
function wordScore(w, e, loose) {
  if (e.tw.includes(w)) return 34;
  if (e.tw.some((v) => v.startsWith(w))) return 28;
  if (e.xw.includes(w)) return 26;
  if (e.xw.some((v) => v.startsWith(w))) return 20;
  if (e.k.split(' ').some((v) => v && (v === w || (w.length > 2 && v.startsWith(w))))) return 8;
  if (w.length > 2 && e.t.replace(/ /g, '').includes(w)) return 12;
  if (w.length > 2 && e.d.includes(' ' + w)) return 5;
  if (loose && w.length > 3) {   // a slip of the fingers
    // one in a short word; two in a longer one that at least starts right ("soduko")
    const near = (v) => v.length > 3 && off(w, v, loose) <= (loose === 1 || (w.length > 5 && v[0] === w[0]) ? loose : 1);
    if (e.tw.some(near)) return e.tw.length === 1 ? 24 : 14;
    if (e.xw.some(near)) return 10;
  }
  return 0;
}
export function find(list, query, max = 40) {
  const q = plain(query);
  if (!q) return [];
  let words = q.split(' ');
  const useful = words.filter((w) => !SKIP.has(w));
  if (useful.length) words = useful;
  const joined = words.join(' '), run = (loose) => {
    const out = [];
    for (const e of list) {
      let s = 0;
      for (const w of words) { const n = wordScore(w, e, loose); if (!n) { s = 0; break; } s += n; }
      if (!s) continue;
      s /= words.length;
      if (e.t === q || e.t === joined) s += 60;
      else if (e.t.startsWith(joined) || e.t.startsWith(q)) s += 30;
      else if ((' ' + e.x + ' ').includes(' ' + joined + ' ')) s += 30;
      // "card games" wants the list of card games; "play chess" doesn't want a list that only mentions chess
      out.push([s + (e.it.k === 'type' && s < 24 ? 8 : WEIGHT[e.it.k] || 0) - (e.it.en ? 6 : 0), e.it]);
    }
    return out.sort((a, b) => b[0] - a[0] || a[1].t.length - b[1].t.length).slice(0, max).map((r) => r[1]);
  };
  // as typed; failing that, words one letter off, then two
  for (const loose of [0, 1, 2]) { const got = run(loose); if (got.length) return got; }
  return [];
}

// ---------- Showing ----------
// the other words come with the list; these are for when it can't be fetched
const FAILED = {
  en: 'Search couldn’t load. Check your connection and try again.',
  de: 'Die Suche konnte nicht geladen werden. Prüf deine Verbindung und versuch es noch einmal.',
  es: 'No se pudo cargar la búsqueda. Revisa tu conexión e inténtalo de nuevo.',
  fr: 'La recherche n’a pas pu se charger. Vérifiez votre connexion et réessayez.',
  pt: 'Não foi possível carregar a busca. Verifique sua conexão e tente de novo.',
  ru: 'Не удалось загрузить поиск. Проверьте соединение и попробуйте ещё раз.'
};
let loading = null;
const load = () => (loading ||= fetch('/assets/search/' + LANG + '.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => ({ ...d, list: prepare(d.items) })).catch((e) => { loading = null; throw e; }));
const ICON = {
  game: '<path d="M7 8h10a4 4 0 0 1 4 4.5l-.6 3.4a2.4 2.4 0 0 1-4.2 1.1L15 15H9l-1.2 2a2.4 2.4 0 0 1-4.2-1.1L3 12.5A4 4 0 0 1 7 8zM8 10.5v3M6.5 12h3M16 11h.01M17.5 13h.01"/>',
  lesson: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
  video: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/>',
  page: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>'
};
const iconOf = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICON[{ path: 'lesson', guide: 'lesson', type: 'game', article: 'page' }[k] || k] || ICON.page) + '</svg>';

function build(box, close) {
  box.innerHTML = '<form class="srch-bar" role="search" action="/search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>' +
    '<input type="search" name="q" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" role="combobox" aria-expanded="false" aria-controls="srch-list" aria-autocomplete="list">' +
    (close ? '<button type="button" class="srch-x">✕</button>' : '') + '</form>' +
    '<p class="srch-say" role="status" aria-live="polite"></p><div id="srch-list" class="srch-list" role="listbox"></div>';
  const input = box.querySelector('input'), listEl = box.querySelector('.srch-list'), say = box.querySelector('.srch-say');
  let data = null, at = -1;
  const rows = () => [...listEl.querySelectorAll('a')];
  const mark = (n) => {
    const r = rows();
    at = r.length ? (n + r.length) % r.length : -1;
    r.forEach((a, i) => a.setAttribute('aria-selected', String(i === at)));
    if (at >= 0) { input.setAttribute('aria-activedescendant', r[at].id); r[at].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  };
  const row = (it, i) => '<a class="srch-row" role="option" aria-selected="false" id="srch-' + i + '" href="' + esc(it.u) + '" data-k="' + it.k + '">' +
    (it.g ? '<img src="/assets/img/thumb/' + it.g + '.webp" alt="" width="56" height="42" loading="lazy">' : '<span class="srch-ic">' + iconOf(it.k) + '</span>') +
    '<span class="srch-main"><b>' + esc(it.t) + '</b>' + (it.d ? '<small>' + esc(it.d) + '</small>' : '') + '</span>' +
    '<span class="srch-k">' + esc(data.ui[it.k]) + (it.en ? ' · ' + esc(data.ui.english) : '') + '</span></a>';
  const paint = () => {
    if (!data) return;
    const q = input.value.trim(), got = q ? find(data.list, q) : data.pop.map((u) => data.items.find((i) => i.u === u)).filter(Boolean);
    listEl.innerHTML = got.map(row).join('');
    listEl.scrollTop = 0;
    input.setAttribute('aria-expanded', String(!!got.length));
    say.textContent = !q ? data.ui.popular : got.length === 1 ? data.ui.one : got.length ? data.ui.found.replace('{n}', got.length >= 40 ? '40+' : got.length) : data.ui.none.replace('{q}', q);
    say.classList.toggle('none', !!q && !got.length);
    at = -1; input.removeAttribute('aria-activedescendant');
  };
  const start = () => data || load().then((d) => {
    data = d;
    input.placeholder = d.ui.hint; input.setAttribute('aria-label', d.ui.hint);
    box.querySelector('.srch-x')?.setAttribute('aria-label', d.ui.close);
    listEl.setAttribute('aria-label', d.ui.results);
    paint();
  }).catch(() => { say.textContent = FAILED[LANG]; });
  start();
  input.addEventListener('input', paint);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && close) { e.preventDefault(); close(); return; }   // in one press, even with text in the box
    if (e.key === 'ArrowDown') { e.preventDefault(); mark(at + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); mark(at - 1); }
  });
  box.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); const r = rows(); if (r.length && input.value.trim()) r[Math.max(0, at)].click(); });
  listEl.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    track('search_open_result', { kind: a.dataset.k });   // the kind of page only, never what was typed
    // already on that page (its video, say): just close and go there
    if (close && new URL(a.href).pathname === location.pathname) close();
  });
  if (close) box.querySelector('.srch-x').addEventListener('click', close);
  return { input, start };
}

let dlg = null;
export function openSearch() {
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'srch';
    dlg.setAttribute('aria-label', 'Search');
    document.body.appendChild(dlg);
    dlg.parts = build(dlg, () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });   // a tap outside
  }
  dlg.parts.start();   // tries again if the list couldn't be fetched last time
  if (!dlg.open) dlg.showModal();
  dlg.parts.input.focus();
  dlg.parts.input.select();
}

const page = document.getElementById('search-page');
if (page) {
  const { input } = build(page, null);
  input.value = new URLSearchParams(location.search).get('q') || '';
  input.focus();
}
