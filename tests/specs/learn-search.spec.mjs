// Learn and search: a question sits above its options, the video is on both the lessons page and the guide, Learn
// starts with "Browse guides by type", and the search in the header finds everything on the site.
import { test, expect } from '@playwright/test';
import fs from 'fs';

const PHONE = { width: 390, height: 844 };
const LANGS = ['en', 'de', 'es', 'fr', 'pt', 'ru'];
const index = (l) => JSON.parse(fs.readFileSync(new URL(`../../public/assets/search/${l}.json`, import.meta.url), 'utf8'));
const box = (loc) => loc.boundingBox();

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-onboarded', 'true'); });
});
async function openSearch(page) {
  await page.locator('[data-search]:visible').click();
  await expect(page.locator('dialog.srch .srch-row').first()).toBeVisible();
  return page.locator('dialog.srch input');
}
const first = (page) => page.locator('.srch-row').first();

// ---------- Lessons ----------
for (const [name, size] of [['a phone', PHONE], ['a small phone', { width: 360, height: 640 }], ['a computer', { width: 1366, height: 820 }]]) {
  test(`a lesson's question is above its options and in view on ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/learn/hearts/hearts-aim-and-points');
    await page.locator('.lp-next:enabled').click();
    const q = page.locator('.lp-task'), last = page.locator('.lp-choice').last();
    await expect(q).toHaveText('How many points are there in each round?');
    await page.waitForTimeout(900);   // the page scrolls to it
    const qb = await box(q), fb = await box(page.locator('.lp-choice').first()), lb = await box(last), next = await box(page.locator('.lp-next'));
    expect(qb.y + qb.height).toBeLessThanOrEqual(fb.y);
    expect(qb.y).toBeGreaterThan(size.width < 900 ? 60 : 0);
    expect(lb.y + lb.height).toBeLessThanOrEqual(next.y);
    expect(next.y + next.height).toBeLessThanOrEqual(size.height);
    // the question is on the page once, not again in the bar at the bottom
    await expect(page.locator('.lp-feedback')).toHaveText('');
    await page.getByRole('button', { name: '26', exact: true }).click();
    await expect(page.locator('.lp-feedback')).toContainText('thirteen hearts');
  });
}

// ---------- Videos ----------
const VIDEOS = Object.keys(JSON.parse(fs.readFileSync(new URL('../../src/videos.json', import.meta.url), 'utf8')));
test('every game with a video has it on its guide, and on its lessons page when it has lessons', async ({ page }) => {
  const withLessons = VIDEOS.filter((g) => fs.existsSync(new URL(`../../src/courses/${g}.json`, import.meta.url)));
  expect(withLessons.length).toBeGreaterThanOrEqual(6);
  for (const g of VIDEOS) {
    await page.goto(`/learn/${g}`);
    await expect(page.locator('.guide-video .gv-play')).toBeVisible();
  }
  for (const g of withLessons) {
    await page.goto(`/learn/${g}/path`);
    await expect(page.locator('.pnode').first()).toBeAttached();
    await expect(page.locator('.lpath-intro .gv-play')).toBeInViewport();
    await expect(page.locator(`.lpath-links a[href="/learn/${g}"]`)).toBeVisible();
    const v = await box(page.locator('.guide-video')), l = await box(page.locator('.punit').first());
    expect(v.y + v.height).toBeLessThan(l.y);
  }
});
test('from Learn a tap on Hearts shows its video and its lessons; the video plays there', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.route(/youtube/, (r) => r.fulfill({ contentType: 'text/html', body: 'video' }));
  await page.goto('/learn');
  await page.locator('a[href="/learn/hearts/path"]').first().click();
  await expect(page.locator('.gv-play')).toBeInViewport();
  await expect(page.locator('.lpath-games [aria-current]')).toBeInViewport();
  await page.locator('.gv-play').click();
  await expect(page.locator('.guide-video iframe')).toHaveAttribute('src', /youtube/);
});
test('someone partway through a course still lands on their next lesson', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.addInitScript(() => localStorage.setItem('bgs-learn-hearts', JSON.stringify({ done: { 'hearts-aim-and-points': 1, 'passing-cards-in-hearts': 1, 'following-suit-in-hearts': 1, 'breaking-hearts': 1 }, xp: 80 })));
  await page.goto('/learn/hearts/path');
  await expect(page.locator('.pnode.cur')).toBeInViewport();
});

// ---------- Learn page ----------
for (const size of [PHONE, { width: 1366, height: 820 }]) {
  test(`Learn starts with the types, before the games (${size.width}px)`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/learn');
    await expect(page.locator('#ltypes-h')).toBeInViewport();
    expect((await box(page.locator('#ltypes-h'))).y).toBeLessThan((await box(page.locator('#paths-h'))).y);
    await page.locator('.cats a', { hasText: 'Cards' }).click();
    await expect(page.locator('#learn-cards')).toBeInViewport();
  });
}

// ---------- Search ----------
test('the search button is on every kind of page, on phones and computers, clear of its neighbours', async ({ page }) => {
  test.setTimeout(120000);
  for (const size of [{ width: 360, height: 640 }, PHONE, { width: 440, height: 900 }, { width: 768, height: 1024 }, { width: 920, height: 700 }, { width: 1366, height: 820 }]) {
    await page.setViewportSize(size);
    for (const url of ['/', '/learn', '/learn/hearts', '/learn/hearts/path', '/learn/hearts/breaking-hearts', '/play/chess', '/daily', '/dashboard', '/articles', '/games/cards', '/account', '/about', '/fr']) {
      await page.goto(url);
      const b = page.locator('[data-search]:visible');
      await expect(b, url).toHaveCount(1);
      const bad = await b.evaluate((e) => {
        scrollTo({ top: 0, behavior: 'instant' });   // a lesson scrolls to its board, taking the page's top links under the header
        const r = e.getBoundingClientRect(), hit = [];
        if (r.left < 0 || r.right > innerWidth || r.width < 38 || r.height < 38) hit.push('off the screen or too small');
        document.querySelectorAll('.brand, .stats-chip, .theme-toggle, .menu-toggle, .crumbs a, .back-link, .game-back, h1').forEach((o) => {
          const q = o.getBoundingClientRect();
          if (!q.width || o.classList.contains('sr-only')) return;
          const text = document.createRange(); text.selectNodeContents(o);
          const t = o.matches('h1') ? text.getBoundingClientRect() : q;
          if (t.left < r.right - 1 && t.right > r.left + 1 && t.top < r.bottom - 1 && t.bottom > r.top + 1) hit.push(o.className || o.tagName);
        });
        if (document.documentElement.scrollWidth > innerWidth + 1) hit.push('page scrolls sideways');
        return hit;
      });
      expect(bad, `${url} at ${size.width}`).toEqual([]);
    }
  }
});

for (const [typed, title, kind] of [
  ['hearts', 'Hearts', 'game'], ['HEARTS ', 'Hearts', 'game'], ['mahjong', 'Tile Match', 'game'], ['majong', 'Tile Match', 'game'],
  ['soduko', 'Sudoku', 'game'], ['solitare', 'Solitaire', 'game'], ['connect 4', 'Four in a Row', 'game'], ['liars dice', 'Liar’s Dice', 'game'],
  ['how to play hearts', 'How to Play Hearts', 'video'], ['hearts lessons', 'Hearts lessons', 'path'], ['hearts guide', 'How to play Hearts: strategy for a low score', 'guide'],
  ['en passant', 'En passant: the chess rule explained', 'lesson'], ['card games', 'Card games', 'type'], ['cards', 'Card games', 'type'],
  ['daily', 'Daily challenge', 'page'], ['log in', 'Your account', 'page'], ['slide & merge', 'Slide & Merge', 'game'], ['go', 'Go', 'game']
]) test(`searching "${typed}" finds ${title} first`, async ({ page }) => {
  await page.goto('/about');
  await (await openSearch(page)).fill(typed);
  await expect(first(page).locator('b')).toHaveText(title);
  await expect(first(page)).toHaveAttribute('data-k', kind);
});

test('search opens the page that is picked: by tap, by Enter and with the arrow keys', async ({ page }) => {
  await page.goto('/learn');
  await (await openSearch(page)).fill('spades');
  await page.locator('.srch-row[data-k="path"]').first().click();
  await expect(page).toHaveURL(/\/learn\/spades\/path$/);
  await page.waitForLoadState('load');
  await page.keyboard.press('/');
  const input = page.locator('dialog.srch input');
  await expect(input).toBeFocused();
  await expect(first(page)).toBeVisible();
  await page.keyboard.type('chess');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/play\/chess$/);
  await page.waitForLoadState('load');
  await page.keyboard.press('Control+k');
  await expect(first(page)).toBeVisible();
  await page.keyboard.type('hearts');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.srch-row').nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/learn\/hearts\/path$/);
});
test('Escape, the cross and a tap outside close the search; the game below is left alone', async ({ page }) => {
  await page.goto('/play/sudoku');
  const input = await openSearch(page);
  await input.fill('5');   // digits go in the box, not the grid
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.srch')).toBeHidden();
  await openSearch(page);
  await page.locator('.srch-x').click();
  await expect(page.locator('dialog.srch')).toBeHidden();
  await openSearch(page);
  await page.mouse.click(5, 400);
  await expect(page.locator('dialog.srch')).toBeHidden();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => localStorage.getItem(k).includes('majong')).length)).toBe(0);
});
test('typing during a game never moves its pieces', async ({ page }) => {
  await page.goto('/play/slide-merge');
  await page.waitForTimeout(500);
  const seen = () => page.locator('main').evaluate((m) => m.querySelector('[id*="board"], .sm-board, .grid')?.innerText);
  const before = await seen();
  const input = await openSearch(page);
  await input.fill('wasd');
  for (const k of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd']) await page.keyboard.press(k);
  expect(await seen()).toBe(before);
});
test('the top row can be clicked on a game page: search, streak and theme', async ({ page }) => {
  await page.goto('/play/mancala');
  const under = await page.locator('.topbar > *').evaluateAll((all) => all.map((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }));
  expect(under).toEqual([true, true, true]);
  await page.locator('.topbar .stats-chip').click();
  await expect(page).toHaveURL(/dashboard/);
});
test('nothing found says so and suggests a name; the typed words are shown as text', async ({ page }) => {
  await page.goto('/');
  const input = await openSearch(page);
  await input.fill('<img src=x>zzqq');
  await expect(page.locator('.srch-say')).toContainText('Nothing found for “<img src=x>zzqq”');
  await expect(page.locator('.srch-row')).toHaveCount(0);
  await input.fill('');
  await expect(page.locator('.srch-say')).toHaveText('Popular games');
});
test('a failed download explains itself and works on the next try', async ({ browser }) => {
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await page.addInitScript(() => localStorage.setItem('bgs-onboarded', 'true'));
  await page.route('**/assets/search/en.json', (r) => r.abort());
  await page.goto('/');
  await page.locator('[data-search]:visible').click();
  await expect(page.locator('.srch-say')).toContainText('couldn’t load');
  await page.keyboard.press('Escape');
  await page.unroute('**/assets/search/en.json');
  await openSearch(page);
});
test('the /search page takes a search in its address', async ({ page }) => {
  await page.goto('/search?q=klondike');
  await expect(first(page).locator('b')).toHaveText('Solitaire');
});
test('search speaks German on German pages, and marks pages that are in English', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/de');
  const input = await openSearch(page);
  await expect(input).toHaveAttribute('placeholder', /Spiele/);
  await input.fill('schach');
  await expect(first(page).locator('b')).toHaveText('Schach');
  await expect(first(page)).toHaveAttribute('href', /^\/de\//);
  await expect(page.locator('.srch-row').nth(1).locator('.srch-k')).toHaveText('Lektionen · Englisch');
});
test('a full-screen game is not interrupted by the search', async ({ page }) => {
  await page.addInitScript(() => { Element.prototype.requestFullscreen = undefined; });
  await page.goto('/play/chess');
  await page.evaluate(() => document.body.classList.add('maxed'));
  await page.keyboard.press('/');
  await page.waitForTimeout(400);
  await expect(page.locator('dialog.srch')).toHaveCount(0);
});

test('the search list covers the whole site, in every language', () => {
  const words = Object.keys(index('en').ui).sort();
  for (const l of LANGS) {
    const { ui, items, pop } = index(l);
    expect(Object.keys(ui).sort(), l).toEqual(words);
    expect(pop).toHaveLength(8);
    const n = (k) => items.filter((i) => i.k === k).length;
    expect([n('game'), n('guide')], l).toEqual([53, 53]);
    expect(n('video'), l).toBe(VIDEOS.length);
    expect(n('lesson'), l).toBeGreaterThan(150);
    expect(n('article'), l).toBe(fs.readdirSync(new URL('../../src/pages/articles', import.meta.url)).filter((f) => f.endsWith('.html')).length);
    expect(new Set(items.map((i) => i.u)).size, l).toBe(items.length);
  }
});
