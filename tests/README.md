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

## Computer levels

`node levels.mjs` (no install or build needed) plays the site’s own engines against each other in Node (about 5 minutes): each
level must beat the one below it, and Chess's Easy and Medium must not give pieces away. The games are seeded,
so every run is the same. `node levels.mjs chess c4` runs only the named checks. Pull requests run it too.

## Load speed

`node speed.mjs` (after `python3 build.py`) loads the home page and four game pages on a slowed connection
(300 ms round trip, 1.6 Mbit/s, first visit, gzip as on Firebase) and prints requests, kilobytes and the
time until the page is ready. Run it before and after a change that could affect loading.

## Game thumbnails

The thumbnails of the board and card games are pictures of the real games. After changing how a board or the
cards look, run `node thumbs.mjs [slug …]` (after `python3 build.py`) and then `python3 thumbs.py`: the first
photographs each game's board in Chrome, the second puts it on the thumbnail background in
`public/assets/img/thumb/`.
