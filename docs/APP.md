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
  install button and, in builds without Google sign-in, "Continue with Google", and keeps content clear of the phone's bars;
- turns the website's clean addresses (`/play/chess`) into the files the app holds (`/play/chess.html`) and back,
  so every page script still sees `/play/chess`.

`public/assets/js/app-shell.js` (loaded only in the app) handles the Android back button (closes a dialog, the
game-over card, the welcome or full screen first; from a tab's main page goes to Play; on Play leaves the app),
sends links to other websites to the phone's browser, colours the strips behind the phone's bars to match the page (`app/java/ScreenEdgesPlugin.java`),
and hides the launch screen once the page has drawn.

The service worker is not used in the app (the files are already on the phone).

The app runs at `https://boardgamesite.com` inside the phone (`server.hostname` in `capacitor.config.json`), served from its own
files. That makes the Firebase key's address limit, and the links people share from games, work as on the website.
Don't change it after release: saved progress is stored per address and would be lost.

## Google sign-in

Uses Android's own account picker through `@capacitor-firebase/authentication`, then signs in to the same Firebase account
as the website (`signInWithGoogle` in `firebase.js`). It is built in only when `app/google-services.json` exists; until then the button stays hidden.

1. Firebase console > Project settings > Your apps > Add app > Android. Package name `com.pixelartgames.boardgamesite`.
2. Add the SHA-1 from `app/tools/make-key.sh`. After the first upload to Play, also add the SHA-1 of Play's app signing key.
3. Download `google-services.json` **after** adding the SHA-1 and put it in `app/`. It holds identifiers, not secrets.

Test it with the signed APK (`boardgamesite-for-play-…`), not the plain test APK: Google checks the signing key.

## Reminders

`public/assets/js/app-reminders.js`. Scheduled on the phone from the progress saved there, about 7 pm: no server, no account,
works offline. Asked once after the first finished game; the switch is on the Me tab. At most one a day, none after a week away.

## Signed builds for Google Play

Run `bash app/tools/make-key.sh` once in your own Google Cloud Shell, then add two repository secrets
(GitHub > Settings > Secrets and variables > Actions): `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`.
Every build on `main` then also leaves `boardgamesite-for-play-…` with the AAB for Play and a signed APK for your own phone.
Keep a private backup of the key. What to enter in Play Console is in `docs/PLAY-LISTING.md`.

## Checks on a virtual phone

The workflow's `phone` job installs the test APK on an Android 15 emulator and runs `app/test/phone.mjs`: pages, back button, sign-in
server, reminders, outside links, offline play. Screenshots are in the `phone-screens-…` artifact.
