# Tests

Automated checks for the card games. They load the built site in Chrome and play it.

```sh
python3 build.py          # from the repo root: builds public/
cd tests
npm ci
npx playwright install chromium
npx playwright test       # plays the 10 card games (about 1 minute)
node baseline.mjs out     # screenshots of every card game at 3 window sizes
```

- `server.mjs` serves `public/` the way Firebase Hosting does (clean URLs), so nothing needs deploying.
- The computer players' pauses run on a fake clock, so a full game takes seconds.
- `specs/known-bugs.spec.mjs` describes audit issues that are not fixed yet. Each is marked
  `test.fail()`: when a fix lands the test starts passing, Playwright reports it, and the
  `test.fail()` line is removed so the test guards against the bug coming back.

Every pull request runs these tests and gets its own preview link (see `.github/workflows/preview.yml`).
