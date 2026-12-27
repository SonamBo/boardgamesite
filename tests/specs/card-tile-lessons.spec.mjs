// Spider's later lessons, and the Golf, TriPeaks, Pyramid and Tile Match courses, played from start to finish on
// the page; free play with Hint and Start over; and the lists and guides that lead to them.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { RULES } from '../../public/assets/js/lesson-rules.js';

const load = (g) => JSON.parse(readFileSync(new URL(`../../src/courses/${g}.json`, import.meta.url), 'utf8'));
const NEW = ['golf', 'tripeaks', 'pyramid', 'tile-match'];
const at = (page, name) => page.locator(`.lp-board [data-at="${name}"]`);

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-onboarded', 'true'); localStorage.setItem('bgs-anim', '"off"'); });
});
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });

// tap what a move's name says: a card, two cards or tiles ('6S+7H'), or a card and a column ('9S-t2')
async function make(page, name) {
  for (const n of name.split(/[+-]/)) {
    // a column with cards in it: tap its bottom card, as a person would
    const col = /^t(\d+)$/.exec(n);
    await (col ? page.locator(`.sl-col:nth-child(${col[1]}) [data-at]`).last() : at(page, n)).click({ timeout: 5000, position: { x: 10, y: 6 } });
  }
}

for (const [game, only] of [...NEW.map((g) => [g]), ['spider', ['uncover-hidden-cards-spider', 'order-of-moves-spider', 'when-to-deal-spider', 'two-suit-spider', 'four-suit-spider']]]) {
  const course = load(game), A = RULES[course.board];
  for (const lesson of course.units.flatMap((u) => u.lessons).filter((l) => !only || only.includes(l.slug))) {
    test(`${course.name}: ${lesson.title} can be finished on a phone`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/learn/${game}/${lesson.slug}`);
      let S = null;
      for (const s of lesson.steps) {
        if (s.position) S = A.load(s.position);
        const good = (x) => (s.accept ? s.accept.includes(x.name) : A.apply(S, x).f[s.goal]);
        if (s.free) for (const name of A.solve(S)) await make(page, name);
        else if (s.type === 'move') { const x = A.list(S).find(good); await make(page, x.name); S = A.apply(S, x).s; }
        if (s.type === 'tap') for (const t of s.targets) await at(page, t).click();
        if (s.type === 'choice') await page.getByRole('button', { name: s.options[s.answer], exact: true }).click();
        await page.locator('.lp-next:enabled').click();
      }
      await expect(page.locator('.lp-done-title')).toBeVisible();
      await expect.poll(() => page.evaluate((g) => localStorage.getItem('bgs-learn-' + g) || '', game)).toContain(lesson.slug);
    });
  }
}

test('a wrong choice is put back, and says why', async ({ page }) => {
  await page.goto('/learn/pyramid/pyramid-which-partner');
  await page.locator('.lp-next:enabled').click();
  await make(page, 'AD+QH');
  await expect(page.locator('.lp-feedback')).toContainText('no Queen to go with');
  await expect(at(page, 'AD')).toBeVisible();
  await expect(page.locator('.lp-next')).toBeDisabled();
  await make(page, 'AH+QH');
  await expect(page.locator('.lp-next')).toBeEnabled();
});
test('two cards that don’t make 13 are let go, and covered cards can’t be picked', async ({ page }) => {
  await page.goto('/learn/pyramid/pyramid-pairs-and-deck');
  await page.locator('.lp-next:enabled').click();
  await at(page, '6D').click({ position: { x: 10, y: 6 } });   // covered
  await expect(page.locator('.pk-lesson .pc.sel')).toHaveCount(0);
  await make(page, 'QH+2S');
  await expect(page.locator('.pk-lesson .pc.sel')).toHaveCount(0);
  await expect(page.locator('.pk-area .pc')).toHaveCount(6);
});
test('TriPeaks keeps covered cards face down', async ({ page }) => {
  await page.goto('/learn/tripeaks/tripeaks-rules');
  await expect(page.locator('.pk-area .pc.back')).toHaveCount(18);
  await expect(page.locator('.pk-area button.pc')).toHaveCount(10);
});

for (const [game, slug, skip] of [['golf', 'golf-longest-run', 3], ['tile-match', 'tile-match-dead-ends', 3]]) {
  test(`${game}: Hint alone clears the table, and Start over puts it back`, async ({ page }) => {
    const course = load(game), lesson = course.units.flatMap((u) => u.lessons).find((l) => l.slug === slug), A = RULES[course.board];
    await page.goto(`/learn/${game}/${slug}`);
    let S = null;
    for (const s of lesson.steps.slice(0, skip)) {
      if (s.position) S = A.load(s.position);
      if (s.type === 'move') { const x = A.list(S).find((y) => A.apply(S, y).f[s.goal]); await make(page, x.name); S = A.apply(S, x).s; }
      if (s.type === 'choice') await page.getByRole('button', { name: s.options[s.answer], exact: true }).click();
      await page.locator('.lp-next:enabled').click();
    }
    const pieces = page.locator('.pk-area .pc, .tm-lesson .tm-tile'), all = await pieces.count();
    const hint = async () => {
      await page.locator('.lp-hint').click();
      const names = await page.locator('.lp-board [data-mark="hint"]').evaluateAll((l) => l.map((e) => e.dataset.at));
      for (const n of names) await at(page, n).click();
    };
    await hint();
    expect(await pieces.count()).toBeLessThan(all);
    await page.locator('.lp-retry').click();
    await expect(pieces).toHaveCount(all);
    for (let k = 0; k < 40 && await page.locator('.lp-next').isDisabled(); k++) await hint();
    await expect(page.locator('.lp-next')).toBeEnabled();
  });
}
test('running out of moves starts the table again', async ({ page }) => {
  await page.goto('/learn/golf/golf-longest-run');
  await page.locator('.lp-next:enabled').click(); await make(page, '6D');
  await page.locator('.lp-next:enabled').click(); await make(page, '8D');
  await page.locator('.lp-next:enabled').click();
  await make(page, '10D'); await make(page, '9H'); await make(page, '8C');
  await expect(page.locator('.lp-feedback')).toContainText('No moves left');
  await expect(page.locator('.pk-area .pc')).toHaveCount(8);
  await expect(page.locator('.lp-next')).toBeDisabled();
});

test('the game pages, guides, Learn, teachers page and search all lead to the lessons', async ({ page }) => {
  test.setTimeout(90000);
  for (const g of [...NEW, 'spider']) {
    await page.goto('/play/' + g);
    await expect(page.getByRole('link', { name: 'Start the lessons' })).toHaveAttribute('href', `/learn/${g}/path`);
    await page.goto('/learn/' + g);
    await expect(page.locator(`a[href^="/learn/${g}/"]`).first()).toBeVisible();
  }
  await page.goto('/learn');
  for (const g of NEW) await expect(page.locator(`a[href="/learn/${g}/path"]`).first()).toBeAttached();
  await page.goto('/teachers');
  const cells = await page.locator('.teach-table td').allInnerTexts();
  for (const g of [...NEW, 'spider']) { const c = load(g), n = c.units.reduce((a, u) => a + u.lessons.length, 0); expect(cells.join(' ')).toContain(`${c.name} (${n})`); }
  await page.goto('/search?q=golf lessons');
  await expect(page.locator('.srch-row b').first()).toHaveText('Golf lessons');
});
