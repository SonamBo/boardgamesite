# BoardGameSite Android app

The app is the website's own pages packed into an Android app with [Capacitor](https://capacitorjs.com) (version 8).
Games, lessons and the chess engine run on the phone, so they work offline; sign-in, leaderboards and online play need internet.

## How it is built

Everything happens in GitHub Actions (`.github/workflows/android.yml`), on every push to `main` (or to an `app-*` branch)
that changes the pages, and from the Actions tab (Run workflow):

1. `python3 build.py` builds the site into `public/`, as for the website.
2. `app/sync-web.mjs` copies `public/` into `app/www/`, leaving out the other-language copies, search-engine files and the service worker.
3. `npx cap add android` makes a fresh Android project in `app/android/` (not kept in git), the icons and launch screen
   come from `app/assets/`, and `npx cap sync` puts the pages inside it.
4. Gradle builds the APK. The version number goes up by one each build; the version name is the date.

The test APK is under the run's **Artifacts** (a zip with `app-debug.apk` inside). To try it on an Android phone:
download it on the phone, open it, and allow installing from that source when asked.

## App mode on the website

`src/layout.html` has a small script in every page's head. Inside the app (Capacitor present) it:

- adds `in-app` to `<html>`: `site.css` then hides the footer, newsletter, "Watch" and SEO intro blocks, the
  install button and (until native sign-in is added) "Continue with Google", and keeps content clear of the phone's bars;
- turns the website's clean addresses (`/play/chess`) into the files the app holds (`/play/chess.html`) and back,
  so every page script still sees `/play/chess`.

`public/assets/js/app-shell.js` (loaded only in the app) handles the Android back button (closes a dialog, the
game-over card, the welcome or full screen first; from a tab's main page goes to Play; on Play leaves the app),
sends links to other websites to the phone's browser, matches the status bar icons to the light/dark theme,
and hides the launch screen once the page has drawn.

The service worker is not used in the app (the files are already on the phone).

## Still to do (later phases)

- Native Google sign-in (phase 2), push reminders (phase 3), a signed release build for Play (phase 4), Play listing (phase 5).
