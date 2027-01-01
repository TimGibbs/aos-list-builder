# AoS list builder

An army list builder for Warhammer Age of Sigmar. It blocks choices that break a rule and says why. Going over the points limit is allowed, with a warning.

It's a plain web page with no build step or dependencies: open `index.html`, or host the folder anywhere, such as GitHub Pages. Lists and pinned armies are saved in the browser you make them in.

## Tags

You can tag a list as Tournament, Competitive, Friendly, Narrative or Doubles, and show only the lists with one tag. Tags are labels: they don't change the rules, and they aren't part of the exported text.

## Seasons

You can build for the 2024-25, 2025-26 or 2026-27 General's Handbook. Each has its own seasonal units, enhancements, formations, lores and battle tactics cards. In 2024-25, only units and Regiments of Renown cost points, and auxiliary units have no surcharge.

**Older seasons aren't a full record of how the game was.** The app's data only keeps the latest points and the current battletomes, so those are used in every season.

## Import and export

**Copy as text** lays a list out the way the official app's export does. **Import a list** reads that layout back, from the app or from here. It accepts lists that break a rule, and tells you about anything it couldn't match, such as a unit that has since left the game.

The app's export leaves out some things, such as the stages of a Seraphon Great Plan, so those need filling in again after an import.

## Files

| File | What it is |
| --- | --- |
| `data.js` | Names, points, stats, keywords and list-building limits, with our own ids. No rules text. |
| `rules.js` | The list-building rules, and reading and writing lists as text. No page code. |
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
