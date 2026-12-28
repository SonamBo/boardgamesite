// The Russian game pages: every word on them, and every message the games show while they're played, is in Russian.
import { test, expect } from '@playwright/test';

const setup = (page) => page.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-onboarded', 'true'); });
const GAMES = { shahmaty: 'Шахматы', shashki: 'Русские шашки', sudoku: 'Судоку', pauk: 'Пасьянс Паук', madzhong: 'Маджонг' };
// names that stay in Latin letters, and chess and checkers moves
const LATIN = /BoardGameSite|YouTube|Pixel Art Games|Stockfish|GPL|X-Wing|XY-Wing|Backspace|XP|Esc|Tab \w{3}|\?room=|\b[KQRBN]?[a-h]?[1-8]?[x×-]?[a-h][1-8](=[QRBN])?[+#]?|O-O(-O)?/g;
// English words anywhere in the page's text or labels (the language list is in its own languages)
const english = (page) => page.evaluate((re) => {
  const out = new Set(), latin = new RegExp(re, 'g');
  const add = (t) => { if (t && /[A-Za-z]{2}/.test(t.replace(latin, ''))) out.add(t.trim().slice(0, 100)); };
  for (const e of document.querySelectorAll('body, body *')) {
    if (e.closest('script, style, noscript, [hreflang], input')) continue;
    for (const n of e.childNodes) if (n.nodeType === 3) add(n.nodeValue);
    for (const a of ['aria-label', 'title', 'alt', 'placeholder']) add(e.getAttribute(a));
  }
  return [...out];
}, LATIN.source);
const allRussian = async (page) => { await page.waitForTimeout(80); expect(await english(page)).toEqual([]); };

for (const [slug, h1] of Object.entries(GAMES)) {
  test(`${slug}: opens in Russian, with no English and nothing off the side of a phone`, async ({ page }) => {
    await setup(page);
    await page.goto('/ru/igry/' + slug);
    await expect(page.locator('h1')).toHaveText(h1);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await page.waitForTimeout(600);
    await allRussian(page);
    // full screen and its menu too
    await page.locator('#max-btn').click();
    await page.locator('#max-menu-btn').click();
    await allRussian(page);
    await page.reload();
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 700 });
      // Russian letters come from the device's own font, which can be wider or narrower, so spaced-out letters have to fit too
      for (const spacing of ['0', '0.06em']) {
        await page.evaluate((v) => { document.body.style.letterSpacing = v; document.querySelectorAll('button').forEach((b) => { b.style.letterSpacing = v; }); }, spacing);
        await page.waitForTimeout(200);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px, letters ${spacing} apart`).toBeLessThanOrEqual(0);
      }
    }
  });
}

test('the Russian home page and search lead to the Russian games', async ({ page }) => {
  await setup(page);
  await page.goto('/ru');
  for (const slug of Object.keys(GAMES)) await expect(page.locator(`#games a[href="/ru/igry/${slug}"]`).first()).toBeAttached();
  await page.locator('[data-search]:visible').click();
  await page.locator('.srch input').fill('шашки');
  await expect(page.locator('.srch-row[href="/ru/igry/shashki"]')).toBeVisible();
});

// taps a piece that can move, then one of the squares its label says it can go to
const step = (page) => page.evaluate(async () => {
  if (document.querySelector('#result:not([hidden])')) return 'end';
  const all = [...document.querySelectorAll('#chess-board button, #board button')];
  const label = (b) => b.getAttribute('aria-label') || '';
  const wait = () => new Promise((r) => setTimeout(r, 5));
  let to = all.filter((b) => /можно пойти сюда/.test(label(b)));
  if (!to.length) for (const b of all.filter((x) => /, (бел|чёрн|золот)/.test(label(x))).sort(() => Math.random() - 0.5)) {
    b.click(); await wait();
    to = all.filter((x) => /можно пойти сюда/.test(label(x)));
    if (to.length) break;
  }
  if (!to.length) return 'none';
  const take = to.filter((x) => x.querySelector('.cap'));   // captures first, so a chess game doesn't go on for ever
  const from = take.length ? take : to;
  from[Math.floor(Math.random() * from.length)].click();
  await wait();
  document.querySelector('#promo:not([hidden]) button')?.click();
  return 'ok';
});
for (const slug of ['shahmaty', 'shashki']) {
  test(`${slug}: a two-player game to the end shows only Russian`, async ({ page }) => {
    await setup(page);
    await page.addInitScript(() => localStorage.setItem('bgs-anim', '"off"'));
    await page.goto('/ru/igry/' + slug);
    await page.locator('[data-opponent="friend"]').click();
    for (let k = 0, end = Date.now() + 90000; Date.now() < end; k++) {
      const r = await step(page);
      if (k % 40 === 0) await allRussian(page);
      if (r === 'end') break;
      if (r === 'none') await page.waitForTimeout(40);
    }
    await expect(page.locator('#result')).toBeVisible();
    await allRussian(page);
  });
  test(`${slug}: resigning to the computer and the game review show only Russian`, async ({ page }) => {
    await setup(page);
    await page.goto('/ru/igry/' + slug);
    await page.locator('[data-level="easy"]').click();
    for (let moves = 0, k = 0; moves < 3 && k < 60; k++) { if (await step(page) === 'ok') moves++; await page.waitForTimeout(250); }
    await expect(page.locator('#status')).toHaveText(/Ваш ход/);
    // the computer's reply can still be sliding in, or it answers a capture: ask again until it's our turn
    await expect(async () => {
      await page.locator('#hint').click();
      await expect(page.locator('#status')).toContainText('Подсказка:', { timeout: 2000 });
    }).toPass({ timeout: 30000 });
    await allRussian(page);
    await page.locator('#resign').click();
    await allRussian(page);
    await page.locator('button:visible', { hasText: /^Сдаться$/ }).last().click();
    await expect(page.locator('#result-text')).toHaveText('Вы сдались');
    await allRussian(page);
  });
  test(`${slug}: an online game shows only Russian to both players`, async ({ context }) => {
    const a = await context.newPage(), b = await context.newPage();
    for (const p of [a, b]) await setup(p);
    await a.goto(`/ru/igry/${slug}?fake=1`);
    await a.locator('#ol-start').click();
    await expect(a.locator('#ol-copy')).toHaveText('Скопировать ссылку');
    await allRussian(a);
    await b.goto(await a.locator('.ol-link').inputValue());
    await expect(b.locator('#ol-resign')).toBeVisible();
    for (const p of [a, b]) await allRussian(p);
    await b.locator('#ol-resign').click();
    await expect(a.locator('#result.as-pop')).toBeVisible();
    await expect(a.locator('#result .ol-end button')).toHaveText(['Реванш', 'Сыграть с кем-то ещё']);
    await expect(a.locator('#result-sub')).toContainText('Соперник сдался');
    for (const p of [a, b]) await allRussian(p);
  });
}

test('sudoku: hints, clashes and the end of the puzzle are in Russian on every level', async ({ page }) => {
  await setup(page);
  await page.goto('/ru/igry/sudoku');
  for (const level of ['easy', 'medium', 'hard', 'expert']) {
    await page.locator(`[data-level="${level}"]`).click();
    await page.waitForTimeout(500);
    for (let k = 0; k < 82 && await page.locator('#result').isHidden(); k++) {
      await page.locator('#hint').click({ force: true });
      if (k % 8 === 0) { await expect(page.locator('#status')).toHaveText(/^(Подсказка: строка \d, столбец \d — цифра \d\.|Решено)/); await allRussian(page); }
    }
    await expect(page.locator('#result-text')).toHaveText('Судоку решено!');
    await allRussian(page);
    await page.locator('#again').click();
  }
});

test('spider: every mix of suits and levels, a hint and a wrong tap are in Russian', async ({ page }) => {
  await setup(page);
  await page.goto('/ru/igry/pauk');
  for (const suits of ['easy', 'medium', 'hard']) for (const level of ['easy', 'medium', 'hard']) {
    await page.locator(`[data-suits="${suits}"]`).click();
    await page.locator(`[data-level="${level}"]`).click();
    await expect(page.locator('#status')).toHaveText(/^(1 масть|2 масти|4 масти), (лёгкий|средний|сложный) расклад: /, { timeout: 15000 });
    await allRussian(page);
  }
  await page.locator('#hint').click();
  await expect(page.locator('#status')).toContainText('Подсказка', { timeout: 20000 });
  await allRussian(page);
});

test('mahjong: hints, a shuffle and a cleared table are in Russian', async ({ page }) => {
  await setup(page);
  await page.goto('/ru/igry/madzhong');
  await page.evaluate(() => document.querySelector('.tm-tile:not(.free):not([hidden])').click());
  await expect(page.locator('#status')).toContainText('закрыта');
  for (let k = 0; k < 60 && await page.locator('#result').isHidden(); k++) {
    if (k === 5) await page.locator('#shuffle').click();
    await page.locator('#hint').click({ force: true });
    if (k % 8 === 0) await allRussian(page);
    await page.evaluate(() => document.querySelectorAll('.tm-tile.hint').forEach((t) => t.click()));
  }
  await expect(page.locator('#result-text')).toHaveText('Пирамида разобрана!');
  await expect(page.locator('#result-sub')).toHaveText(/^Все 72 фишки за \d+:\d\d\. .*Перемешиваний: 1\. Подсказок: 36\.$/);
  await allRussian(page);
});
