// Plays the built site (public/) in Chrome. Run `python3 build.py` first, then `npm test` in tests/.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './specs',
  timeout: 120_000,
  fullyParallel: true,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:8765',
    viewport: { width: 1074, height: 802 },
  },
  projects: [
    { name: 'chrome', use: { browserName: 'chromium', launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {} } },
    // Safari's engine, for what it lays out differently. On GitHub, or here with WEBKIT=1 after `npx playwright install webkit`.
    ...(process.env.CI || process.env.WEBKIT ? [{ name: 'safari', testMatch: /turn-phone/, use: { browserName: 'webkit' } }] : []),
  ],
  webServer: { command: 'node server.mjs 8765', url: 'http://localhost:8765/', reuseExistingServer: true },
});
