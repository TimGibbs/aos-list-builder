# AoS list builder

An army list builder for Warhammer Age of Sigmar. It blocks choices that break a rule and says why. Going over the points limit is allowed, with a warning.

It's a plain web page with no build step: open `index.html`, or host the folder anywhere, such as GitHub Pages. Lists and pinned armies are saved in the browser you make them in, and lists can also be saved to an account and shared (see below).

## Tags

You can tag a list as Tournament, Competitive, Friendly, Narrative or Doubles, and show only the lists with one tag. Tags are labels: they don't change the rules, and they aren't part of the exported text.

## Seasons

You can build for the 2024-25, 2025-26 or 2026-27 General's Handbook. Each has its own seasonal units, enhancements, formations, lores and battle tactics cards. In 2024-25, only units and Regiments of Renown cost points, and auxiliary units have no surcharge.

**Older seasons aren't a full record of how the game was.** The app's data only keeps the latest points and the current battletomes, so those are used in every season.

## Accounts and public lists

These need a [Supabase](https://supabase.com/) project, named in `config.js`. Without one, lists are only saved in the browser and none of this shows.

- **Saving:** nothing is sent until you press Save. Leaving a list with unsaved changes asks whether to save or discard them. If the page is closed instead, they're kept in the browser and shown under Not saved yet. Tags and links only work once a list is saved. Deleting a saved list, or making it public or private, happens straight away.
- **Public by default:** a new list can be found once you save it, as long as it's finished and breaks no rules, with or without an account. Lists made before this existed are unsaved drafts, and nothing is published until you save them.
- **Accounts:** signing in with Google saves your lists to your account, lets you make a list private, and lets you search everyone's public lists by army, season, points, tag, unit or name. Anyone with a link to a public list can open it without an account.
- **Daily limit:** each person can save 20 new lists a day (UTC). To change that, change `DAILY` in `cloud.js` and `daily_limit` in `database/001-setup.sql`, then run that file again. Someone without an account can get round it by clearing their browser's data, up to Supabase's own limit on new visitors from one address.
- **Deleting:** you can delete your account and every list in it from the start page.

### Setting it up

1. Create a Supabase project. In its SQL editor, run `database/001-setup.sql`, then `database/names.sql`.
2. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), set up the app for **External** users and publish it. Under **Clients**, create a **Web application** client. Its authorized JavaScript origin is the site's address without the path, and its redirect URI is the callback URL shown on Supabase's Google page.
3. In Supabase, under **Authentication > Sign In / Providers**, turn on **Google** with that client's ID and secret, and turn on **anonymous sign-ins**.
4. Under **Authentication > URL Configuration**, set the Site URL to the page's full address, ending in `/`, and add the same address to the redirect URLs.
5. Put the project's URL and publishable key in `config.js`, and run `node scripts/stamp.mjs`. Neither is secret. Never put the secret or `service_role` key here, or the Google client secret.

A free project pauses after about a week with no use, and has no automatic backups.

### Asking your own questions

In the SQL editor, `stats.lists`, `stats.list_units` and `stats.list_options` have the saved lists with names filled in and nothing about who made them. They include private and unfinished lists, which `is_public` and `is_finished` tell apart. `on_current_points` is false for a list made before the newest points update.

```sql
-- The most used units in each army, and how often they're reinforced
select army, unit, count(distinct list_id) as lists, round(100 * avg(is_reinforced::int)) as percent_reinforced
from stats.list_units
where season = '2026-27' and is_finished
group by army, unit
order by army, lists desc;

-- How many points go on each unit, on average, in lists that take it
select unit, round(avg(spent)) as points, count(*) as lists
from (select list_id, unit, sum(points) as spent from stats.list_units where is_finished group by list_id, unit) as per_list
group by unit
order by lists desc;

-- Battle formations by army
select army, option as formation, count(*) as lists
from stats.list_options
where kind = 'Battle formation'
group by army, option
order by army, lists desc;
```

To take down someone's public list: `update lists set is_public = false, visibility_ms = 9999999999999 where id = '...'`. The id is the end of its link.

### Tournament lists

`database/002-tournaments.sql` adds tables for tournament lists and results from [Listhammer](https://listhammer.info), kept apart from saved lists and never shown on the page. Thank you to Listhammer for letting fan projects use its data. If you show any of it, credit them.

To set it up:

1. Run `database/002-tournaments.sql` in the SQL editor, after `names.sql`.
2. In Supabase, press **Connect** and copy the **Session pooler** connection string, with your database password in it.
3. In this repository's **Settings > Secrets and variables > Actions**, add it as a secret named `DATABASE_URL`. It gives full access to the database, so don't put it anywhere else.
4. Under **Actions > Tournament lists**, press **Run workflow**. The first run gets everything Listhammer has.

After that it runs every Monday, and goes back three weeks before the newest event it has, to pick up corrections. GitHub pauses scheduled runs in a public repository after 60 days without a commit, and the same page turns them back on. The next run catches up on what was missed.

- **Only successful lists:** Listhammer shows players who lost one game at most, at singles events with 5 or more rounds and 16 or more players. These lists can say what's popular among them, but not which units win more often.
- **No player names:** names, and the text a player submitted, aren't stored. Nor is Listhammer's own id for a list, only a hash of it.
- **Prices are ours:** a unit's points are from `data.js` when it was imported, even if the list says otherwise. A list's total is the one written on it.
- **Older points are flagged:** `on_current_points` is false for a list from before the newest points update. Lists are often locked before an event, so for two weeks after an update the list's total decides: it's current if it matches what the list costs now. It's null where that can't be told, such as a list that couldn't all be read.
- **Some parts can't be read:** a unit that has left the game, a typing mistake, or a list that was uploaded as a picture. `missed_units = 0 and army is not null` keeps the lists where every unit was read.

```sql
-- The share of each army's tournament lists that take each unit
with lists as (select * from stats.tournament_lists where army is not null and missed_units = 0),
  totals as (select army, count(*) as total from lists group by army)
select u.army, u.family as unit, count(distinct u.list_id) as lists, round(100.0 * count(distinct u.list_id) / t.total) as percent
from stats.tournament_units u join lists l on l.id = u.list_id join totals t on t.army = u.army
group by u.army, u.family, t.total
order by u.army, lists desc;
```

### Moving to another database

The tables are standard Postgres, and everything about them is in `database/`. To grow on Supabase, upgrade the project. To go elsewhere, copy the data with `pg_dump`. What depends on Supabase is the accounts at the top of `001-setup.sql`, and `cloud.js`, which is the only file on the page that talks to it. Accounts are the harder part, as people would need matching to their new sign-ins.

## Points updates

Each list shows the day it last changed. It also keeps which points update it was made on, so one from before the newest update is marked "Not on current points", with what it came to then and now. Changing it, or choosing Use current points, clears that.

The app's data doesn't say when its points are from, so `points-updates.json` lists each update. When prices change, `build-data.mjs` stops until you add the new one. If an update only changed some armies, give it `"armies": ["Army name"]`, so that other lists aren't marked.

## Import and export

**Copy as text** lays a list out the way the official app's export does. **Import a list** reads that layout back, from the app or from here. It accepts lists that break a rule, and tells you about anything it couldn't match, such as a unit that has since left the game.

The app's export leaves out some things, such as the stages of a Seraphon Great Plan, so those need filling in again after an import.

## Files

| File | What it is |
| --- | --- |
| `data.js` | Names, points, stats, keywords and list-building limits, with our own ids. No rules text. |
| `points-updates.json` | The date of each points update. |
| `rules.js` | The list-building rules, and reading and writing lists as text. No page code. |
| `cloud.js`, `config.js` | Accounts and public lists, and the Supabase project they use. No page code. |
| `database/` | The tables, who can do what with them, and the names of every army, unit and option. |
| `vendor/` | Supabase's own library, unchanged, under the MIT licence. |
| `app.js`, `index.html`, `style.css` | The page. It has the same look as [aos-trackers](https://github.com/TimGibbs/aos-trackers). |
| `themes.css` | Each faction's colours, made from aos-trackers by `scripts/build-themes.mjs`. |
| `icons/` | The site icon. `icon.svg` is for browser tabs and `home-screen.svg` for phone home screens. If you change one, export its PNG again: `icon-32.png` or `home-screen-180.png`. |
| `rules.test.mjs`, `tournaments.test.mjs` | Tests for the rules, and for reading tournament lists. |
| `scripts/build-data.mjs` | Makes `data.js` from the app's data dump and the list of our ids, neither of which is kept here. |
| `scripts/tournaments.mjs` | Gets tournament lists from Listhammer. `.github/workflows/tournaments.yml` runs it every Monday. |

## Updating the data

```
node scripts/build-data.mjs path/to/dump.json path/to/ids.json
node scripts/build-names.mjs
node scripts/stamp.mjs
node --test
```

Then run the new `database/names.sql` in Supabase, so that searching and statistics know about new units.

This adds an id to `ids.json` for anything new. Keep that file: saved lists rely on the ids staying the same.

If the trackers' colours change, run `node scripts/build-themes.mjs path/to/aos-trackers`.

After changing any script or stylesheet, run `node scripts/stamp.mjs`. It updates the version of each file in `index.html`, so people get the new one straight away. `node --test` fails if you forget.

An unofficial fan project. Warhammer Age of Sigmar belongs to Games Workshop.
