# AoS list builder

An army list builder for Warhammer Age of Sigmar, General's Handbook 2026-27. It blocks choices that break a rule and says why. Going over the points limit is allowed, with a warning.

It's a plain web page with no build step or dependencies: open `index.html`, or host the folder anywhere, such as GitHub Pages. Lists are saved in the browser you make them in.

## Import and export

**Copy as text** lays a list out the way the official app's export does. **Import a list** reads that layout back, from the app or from here. It accepts lists that break a rule, and tells you about anything it couldn't match, such as a unit that has since left the game.

The app's export leaves out some things, such as the stages of a Seraphon Great Plan, so those need filling in again after an import.

## Files

| File | What it is |
| --- | --- |
| `data.js` | Names, points, stats, keywords and list-building limits, with our own ids. No rules text. |
| `rules.js` | The list-building rules, and reading and writing lists as text. No page code. |
| `app.js`, `index.html`, `style.css` | The page. |
| `rules.test.mjs` | Tests for the rules. |
| `scripts/build-data.mjs` | Makes `data.js` from the app's data dump and the list of our ids, neither of which is kept here. |

## Updating the data

```
node scripts/build-data.mjs path/to/dump.json path/to/ids.json
node --test
```

This adds an id to `ids.json` for anything new. Keep that file: saved lists rely on the ids staying the same.

An unofficial fan project. Warhammer Age of Sigmar belongs to Games Workshop.
