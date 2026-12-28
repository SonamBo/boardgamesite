// Online games between two tabs (online.js keeps the room in localStorage with &fake=1): what's offered after a game.
import { test, expect } from '@playwright/test';

const setup = (ctx) => ctx.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-onboarded', 'true'); });
const roomOf = (page) => new URL(page.url()).searchParams.get('room');
const wait = async (page) => { await expect(page.locator('#ol-copy')).toBeVisible(); return page.locator('.ol-link').inputValue(); };

// the buttons in the result window, as a player sees them
const choice = (page, name) => page.locator('#result.as-pop').getByRole('button', { name, exact: true });
const cell = (page, n) => page.locator('.ttt-cell').nth(n);

// the first player opens a game, the second joins by its link, and the first resigns
async function finished(context, game = 'tic-tac-toe') {
  await setup(context);
  const a = await context.newPage(), b = await context.newPage();
  const errors = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(e.message));
  await a.goto(`/play/${game}?fake=1`);
  await a.locator('#ol-start').click();
  const link = await wait(a);
  await b.goto(link);
  await expect(b.locator('#ol-resign')).toBeVisible();
  await expect(a.locator('#ol-resign')).toBeVisible();
  await a.locator('#ol-resign').click();
  // the result window opens on both sides, on top of everything
  for (const p of [a, b]) await expect(p.locator('#result.as-pop')).toBeVisible();
  return { a, b, errors, old: roomOf(a) };
}

test('after an online game there are three choices: Rematch, Play someone else and Leave', async ({ context }) => {
  const { a, b, errors } = await finished(context);
  for (const p of [a, b]) {
    await expect(choice(p, 'Rematch')).toBeVisible();
    await expect(choice(p, 'Play someone else')).toBeVisible();
    await expect(p.locator('#again')).toBeHidden();   // Play again would only reset this player's board
  }
  await expect(a.locator('#result-text')).toHaveText('You resigned');
  await expect(b.locator('#result-text')).toHaveText('You win!');
  // with the window closed they're in the bar and beside the board
  await b.locator('.result-peek').click();
  await expect(b.locator('.end-bar button')).toHaveText(['Rematch', 'Play someone else', 'Show result']);
  await expect(b.locator('#online-box .ol-row button')).toHaveText(['Rematch', 'Play someone else', 'Leave']);
  expect(errors).toEqual([]);
});
for (const game of ['tic-tac-toe', 'chess', 'hex', 'crazy-eights']) {
  test(`${game}: Play someone else gives a new link that a third player can join`, async ({ context }) => {
    const { a, b, errors, old } = await finished(context, game);
    await choice(b, 'Play someone else').click();   // the player who joined can bring in somebody too
    const link = await wait(b);
    await expect(b.locator('#result')).toBeHidden();
    await expect(b.locator('.result-scrim')).toBeHidden();
    expect(roomOf(b)).not.toBe(old);
    expect(link).toContain(roomOf(b));
    // the other player's finished game is left alone
    await expect(choice(a, 'Rematch')).toBeVisible();
    expect(roomOf(a)).toBe(old);
    const c = await context.newPage();
    await c.goto(link);
    await expect(c.locator('#ol-resign')).toBeVisible();
    await expect(b.locator('#ol-resign')).toBeVisible();
    await expect(b.locator('#status')).toContainText('Your move');   // whoever makes the link starts
    // and a rematch asked for by the old player doesn't pull this one out of the new game
    const now = roomOf(b);
    await choice(a, 'Rematch').click();
    await wait(a);
    await b.waitForTimeout(400);
    expect(roomOf(b)).toBe(now);
    await expect(b.locator('#ol-resign')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test('Rematch still brings both players into the next game', async ({ context }) => {
  const { a, b, old } = await finished(context);
  await choice(a, 'Rematch').click();
  for (const p of [a, b]) await expect(p.locator('#ol-resign')).toBeVisible();
  expect(roomOf(a)).toBe(roomOf(b));
  expect(roomOf(a)).not.toBe(old);
});
test('after Play someone else, Cancel goes back to the ordinary game', async ({ context }) => {
  const { a } = await finished(context);
  await choice(a, 'Play someone else').click();
  await wait(a);
  await a.locator('#ol-leave').click();
  await expect(a.locator('#ol-start')).toBeVisible();
  await expect(a.locator('#new-game')).toBeVisible();
  expect(roomOf(a)).toBeNull();
});
test('the three buttons fit a small phone', async ({ context }) => {
  const { a } = await finished(context);
  await a.setViewportSize({ width: 320, height: 640 });
  for (const name of ['Rematch', 'Play someone else']) {
    const r = await choice(a, name).boundingBox();
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(320);
    expect(r.y + r.height).toBeLessThanOrEqual(640);
  }
  await a.locator('.result-peek').click();
  for (const b of await a.locator('#online-box .ol-row button').all()) {
    const r = await b.boundingBox();
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(320);
    expect(r.height).toBeGreaterThanOrEqual(43);
  }
});

test('a game played to its end offers them too, and on a phone the new link comes into view', async ({ context }) => {
  await setup(context);
  const a = await context.newPage(), b = await context.newPage();
  for (const p of [a, b]) await p.setViewportSize({ width: 390, height: 844 });
  await a.goto('/play/tic-tac-toe?fake=1');
  await a.locator('#ol-start').click();
  await b.goto(await wait(a));
  await expect(b.locator('#ol-resign')).toBeVisible();
  // X takes the top row
  for (const [p, n] of [[a, 0], [b, 3], [a, 1], [b, 4], [a, 2]]) {
    await expect(p.locator('#status')).toContainText('Your move');
    await cell(p, n).click();
  }
  for (const p of [a, b]) await expect(choice(p, 'Play someone else')).toBeVisible();
  await choice(b, 'Play someone else').click();
  await wait(b);
  await expect(b.locator('#ol-copy')).toBeInViewport();
});
test('Play someone else from full screen comes out of it to show the link', async ({ context }) => {
  const { a } = await finished(context);
  await a.locator('.result-peek').click();
  await a.locator('#max-btn').click();
  await expect(a.locator('body')).toHaveClass(/maxed/);
  await a.locator('.end-bar button', { hasText: 'Play someone else' }).click();
  await wait(a);
  await expect(a.locator('body')).not.toHaveClass(/maxed/);
});
test('the players list says who is who on both sides, and goes back afterwards', async ({ context }) => {
  const { a, b } = await finished(context, 'five-in-a-row');
  const names = (p) => p.locator('[data-name="p1"], [data-name="p2"]');
  await expect(names(a)).toHaveText(['You', 'Friend']);
  await expect(names(b)).toHaveText(['Friend', 'You']);
  await b.locator('.result-peek').click();
  await b.locator('#ol-leave').click();
  await expect(names(b)).toHaveText(['You', 'Computer']);
});
test('in Tic Tac Toe your own side is on top of the players list, with its mark', async ({ context }) => {
  const { b } = await finished(context);
  await expect(b.locator('[data-name="p1"], [data-name="p2"]')).toHaveText(['You', 'Friend']);
  await expect(b.locator('#online-box')).toContainText('You are O');
  await expect(b.locator('#mark-you svg circle')).toHaveCount(1);   // the O
});

for (const game of ['mancala', 'tic-tac-toe']) test(`${game}: the player who joined sees their friend marked as playing first`, async ({ context }) => {
  await setup(context);
  const a = await context.newPage(), b = await context.newPage();
  await a.goto(`/play/${game}?fake=1`);
  await a.locator('#ol-start').click();
  await b.goto(await wait(a));
  await expect(b.locator('#ol-resign')).toBeVisible();
  await expect(b.locator('#status')).toContainText('Waiting for');
  await expect(b.locator('#row-cpu')).toHaveClass(/turn-cpu/);
  await expect(b.locator('#row-you')).not.toHaveClass(/turn-you/);
  await expect(b.locator('#row-cpu')).toContainText('Friend');
  await expect(a.locator('#row-you')).toHaveClass(/turn-you/);
});
