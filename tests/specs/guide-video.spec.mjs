// The tutorial videos on the guides: nothing comes from YouTube until play is pressed, then the player replaces the picture.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const VIDEOS = JSON.parse(readFileSync(new URL('../../src/videos.json', import.meta.url), 'utf8'));

for (const [game, v] of Object.entries(VIDEOS)) {
  test(`${game}: the video loads only when play is pressed`, async ({ page }) => {
    const youtube = [];
    await page.route(/youtube|ytimg|googlevideo/, (r) => { youtube.push(r.request().url()); return r.fulfill({ contentType: 'text/html', body: 'player' }); });
    await page.goto('/learn/' + game, { waitUntil: 'load' });
    const play = page.locator('a.gv-play');
    await play.scrollIntoViewIfNeeded();
    await expect(play.locator('img')).toHaveJSProperty('naturalWidth', 1280);
    expect(youtube).toEqual([]);
    const before = await play.boundingBox();
    await play.click();
    const player = page.locator('.guide-video iframe');
    await expect(player).toHaveAttribute('src', new RegExp('^https://www\\.youtube-nocookie\\.com/embed/' + v.id + '\\?'));
    const after = await player.boundingBox();
    expect(Math.abs(after.height - before.height)).toBeLessThan(2);   // the page doesn't jump
    const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph'].find((x) => x['@type'] === 'VideoObject');
    expect(data.name).toBe(v.name);
    expect(data.embedUrl).toContain(v.id);
  });
}
