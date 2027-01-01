# Google Play listing: what to paste where

Graphics are in `app/store/`: `icon-512.png`, `feature-graphic-1024x500.png`, and seven phone screenshots (1080 x 1920) in order.

## Create app

- App name: **BoardGameSite: 53 Games**
- Default language: English (United States)
- App or game: Game. Free or paid: Free
- Package name (from the first upload): `com.pixelartgames.boardgamesite`

## Main store listing

**Short description** (80 characters at most)

> Chess, Solitaire, Ludo, Sudoku and more. Learn, play offline, keep a streak.

**Full description**

> 53 board, card, dice, word and puzzle games in one free app. No ads and no account needed.
>
> PLAY
> • Board: Chess, Checkers, Go, Reversi, Mancala, Four in a Row, Hex, Nine Men's Morris
> • Cards: Solitaire, FreeCell, Spider, Hearts, Spades, Gin Rummy, Crazy Eights
> • Puzzles: Sudoku, Mines, Picture Logic, Slide & Merge, Tile Match
> • Dice: Ludo, Backgammon, Snakes and Ladders, Five Dice, Liar's Dice
> • Words: Five-Letter Guess, Word Search, Hangman, Letter Hive, Word Ladder
>
> LEARN
> Never played Chess or Go? Short, hands-on lessons take you from the rules to winning ideas, one step at a time, on a real board.
>
> EVERY DAY
> Three new challenges a day, the same for everyone. Keep your streak going, with an evening reminder if you want one.
>
> YOUR WAY
> • Play the computer, pass the phone to a friend, or send a link to play some games online
> • Games and lessons work without internet
> • Light and dark themes
> • Create a free account to keep your progress on all your devices

**Category:** Board. **Tags:** Board, Card, Puzzle, Casual (pick from the list shown).
**Contact email:** pixelartgames000@gmail.com. **Website:** https://boardgamesite.com

## App content (Policy)

| Question | Answer |
|---|---|
| Privacy policy | https://boardgamesite.com/privacy |
| Ads | No, the app has no ads |
| App access | All functionality is available without special access |
| Target age | 13 and over (13-15, 16-17, 18+). Not directed at children |
| News app / Government / Health / Financial | No |
| Advertising ID | No (check the Play Console warning after the first upload agrees) |

**Content rating** (category: Game). No violence, sexual content, language, drugs or fear. Gambling: no; the dice and card games use no money, betting or prizes. Users can interact: **Yes** (online play with a friend by link, and names on leaderboards; there is no chat). Shares location with other users: No. Digital purchases: No.

## Data safety

- Collects or shares user data: **Yes**. Encrypted in transit: **Yes**.
- Account creation: email and password, and Google sign-in (OAuth).
- Delete account address: https://boardgamesite.com/delete-account
- Shared with third parties: **No** (Google Firebase and Brevo only process it for us).

| Data | Collected | Required? | Why |
|---|---|---|---|
| Name | Yes | Optional | Account management, App functionality |
| Email address | Yes | Optional | Account management, Developer communications |
| User IDs | Yes | Optional | Account management, App functionality |
| Approximate location | Yes | Optional | Analytics (only if the player accepts analytics) |
| App interactions | Yes | Optional | Analytics, App functionality (saved record) |
| Diagnostics | Yes | Optional | Analytics |
| Device or other IDs | Yes | Optional | Analytics |
| Other user-generated content (contact form messages) | Yes | Optional | Developer communications |

These answers describe the app as built in January 2027. Check them again if ads, purchases or new data are added. You are the one declaring them, so read them through first.

## Releasing

1. Internal testing first: create a release, upload `app-release.aab` from the `boardgamesite-for-play-…` artifact, add your own email as a tester.
2. Then Test and release > App integrity > App signing: copy the **SHA-1 of the app signing key** and add it to the Android app in Firebase. Without this, Google sign-in fails in the version people install from Play.
3. Closed testing: if the developer account is a personal one made after 13 November 2023, at least 12 testers must stay opted in for 14 days in a row before you can apply for production. Ask 15 to 20 people.
4. Apply for production.
