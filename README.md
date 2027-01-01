# AoS list builder

An army list builder for Warhammer Age of Sigmar. It blocks choices that break a rule and says why. Going over the points limit is allowed, with a warning.

It's a plain web page with no build step or dependencies: open `index.html`, or host the folder anywhere, such as GitHub Pages. Lists and pinned armies are saved in the browser you make them in, and lists can also be saved to an account and shared (see below).

## Tags

You can tag a list as Tournament, Competitive, Friendly, Narrative or Doubles, and show only the lists with one tag. Tags are labels: they don't change the rules, and they aren't part of the exported text.

## Seasons

You can build for the 2024-25, 2025-26 or 2026-27 General's Handbook. Each has its own seasonal units, enhancements, formations, lores and battle tactics cards. In 2024-25, only units and Regiments of Renown cost points, and auxiliary units have no surcharge.

**Older seasons aren't a full record of how the game was.** The app's data only keeps the latest points and the current battletomes, so those are used in every season.

## Accounts and public lists

These need a Firebase project, named in `config.js`. Without one, lists are only saved in the browser and none of this shows.

- **Saving:** nothing is sent until you press Save. Until then changes are a draft in your browser, and leaving the list asks what to do with them. Deleting a saved list, or making it public or private, happens straight away.
- **Daily limit:** each person can save 20 new lists a day (UTC). To change that, change `DAILY` in `cloud.js` and the same number in `firestore.rules`. Someone without an account can get round it by clearing their browser's data.
- **Public by default:** a new list is published when you save it, if it's finished and breaks no rules, with or without an account. Lists made before this existed stay private until you choose Make public.
- **Accounts:** signing in with Google saves your lists to your account, lets you make a list private, and lets you search everyone's public lists by army, season, points, tag, unit or name. Anyone with a link to a public list can open it without an account.
- **Deleting:** you can delete your account and every list in it from the start page.

To set up Firebase:

1. Create a project in the [Firebase console](https://console.firebase.google.com/) on the free Spark plan. Analytics isn't needed.
2. In **Authentication > Sign-in method**, turn on **Google** and **Anonymous**. In **Authentication > Settings > Authorized domains**, add the site's domain.
3. In **Firestore**, create a database in production mode, then paste `firestore.rules` into its **Rules** tab and publish.
4. In **Project settings > Your apps**, add a web app and copy its `firebaseConfig` values into `config.js`. They aren't secret.
5. Run `node scripts/stamp.mjs`.

`firestore.rules` decides who can read and change what. Changing it here doesn't change the live rules, so paste it in again each time.

To take down someone's public list, delete it from the `shared` collection in the console. Its id is the end of its link.

## Import and export

**Copy as text** lays a list out the way the official app's export does. **Import a list** reads that layout back, from the app or from here. It accepts lists that break a rule, and tells you about anything it couldn't match, such as a unit that has since left the game.

The app's export leaves out some things, such as the stages of a Seraphon Great Plan, so those need filling in again after an import.

## Files

| File | What it is |
| --- | --- |
| `data.js` | Names, points, stats, keywords and list-building limits, with our own ids. No rules text. |
| `rules.js` | The list-building rules, and reading and writing lists as text. No page code. |
| `cloud.js`, `config.js` | Accounts and public lists, and the Firebase project they use. No page code. |
| `firestore.rules` | Who can read and change what in the database. |
| `app.js`, `index.html`, `style.css` | The page. It has the same look as [aos-trackers](https://github.com/TimGibbs/aos-trackers). |
| `themes.css` | Each faction's colours, made from aos-trackers by `scripts/build-themes.mjs`. |
| `icons/` | The site icon. `icon.svg` is for browser tabs and `home-screen.svg` for phone home screens. If you change one, export its PNG again: `icon-32.png` or `home-screen-180.png`. |
| `rules.test.mjs` | Tests for the rules. |
| `scripts/build-data.mjs` | Makes `data.js` from the app's data dump and the list of our ids, neither of which is kept here. |

## Updating the data

```
node scripts/build-data.mjs path/to/dump.json path/to/ids.json
node scripts/stamp.mjs
node --test
```

This adds an id to `ids.json` for anything new. Keep that file: saved lists rely on the ids staying the same.

If the trackers' colours change, run `node scripts/build-themes.mjs path/to/aos-trackers`.

After changing any script or stylesheet, run `node scripts/stamp.mjs`. It updates the version of each file in `index.html`, so people get the new one straight away. `node --test` fails if you forget.

An unofficial fan project. Warhammer Age of Sigmar belongs to Games Workshop.
