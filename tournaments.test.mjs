// node --test. The lists here are made up, in the layouts people submit.
import test from "node:test";
import assert from "node:assert/strict";
import { convert, download, sql } from "./scripts/tournaments.mjs";
const D = globalThis.AOS_DATA;

const row = (listText, more) => ({
  listId: "abc123", eventId: "ev1", eventName: "Bob's GT", playerName: "Jane Placeholder", playerId: "p9", faction: "Skaven", detachment: "Claw-horde",
  listText, wins: 4, draws: 0, losses: 1, numberOfPlayers: 30, numberOfRounds: 5, startDate: "2026-12-12", ...more
});
const name = (id) => D.units.find((u) => u.id === id)?.n;
const shape = (r) => r.units.map((u) => [name(u.unit_id), u.section, u.regiment, u.is_leader, u.is_general, u.is_reinforced]);
const APP = `Jane Placeholder jane@example.com 2000/2000 pts
-----
Grand Alliance Chaos | Skaven | Claw-horde
General's Handbook 2026-27
Drops: 2
Spell Lore - Lore of Ruin
Battle Tactics Cards: Blazing Onslaught and Siege of Ashes
-----
General's Regiment
Clawlord (70)
• General
Stormvermin (220)
• Reinforced
---
Regiment 1
Scourge of Aqshy: Grey Seer on Screaming Bell (330)
Clanrats (150)
-----
Faction Terrain
Gnawhole
-----
Created with Warhammer Age of Sigmar: The App`;
const WANT = [
  ["Clawlord", "regiment", 1, true, true, false], ["Stormvermin", "regiment", 1, false, false, true],
  ["Scourge of Aqshy: Grey Seer on Screaming Bell", "regiment", 2, true, false, false], ["Clanrats", "regiment", 2, false, false, false]
];

test("every layout gives the same list", () => {
  const app = convert(row(APP));
  assert.deepEqual(shape(app), WANT);
  assert.deepEqual([app.list.points, app.list.points_limit, app.list.season, app.list.missed_units, app.list.missed_options], [2000, 2000, "2026-27", 0, 0]);
  assert.equal(app.options.length, 5);
  const warNexus = `Hello 12345\n-----\nSkaven | Claw-horde\nPoints: 2000/2000 points\nDrops: 2 drops\nBattle Tactics: Blazing Onslaught / Siege of Ashes\nSpell Lore: Lore of Ruin\nFaction Terrain: Gnawhole\n-----\nGeneral's Regiment\n1x Clawlord (70)\n• General\n20x Stormvermin (220)\n• Reinforced\n---\nRegiment 1\nSoA Grey Seer on Screaming Bell (330)\n20x Clanrats (150)\nCreated with War Nexus 1.1.4`;
  const octolith = `=== A NAME ===\nFaction : Skaven\nFormation: Claw-horde\nPoints : 2000 / 2000\nDrops : 2\nTactiques de bataille : Blazing Onslaught, Siege of Ashes\nSavoir de sorts : Lore of Ruin\n\n** REGIMENTS **\n--- General's Regiment ---\nClawlord (70 pts)\n~ General\nStormvermin (220 pts)\n~ Reinforced\n\n--- Regiment #1 ---\nGrey Seer on Screaming Bell (Scourge of Aqshy) (330 pts)\nClanrats (150 pts) aka the lads\n\n** FACTION TERRAIN **\n~ Gnawhole (0 pts)\n\nCréé avec 0ctolith`;
  for (const t of [warNexus, octolith]) {
    const r = convert(row(t));
    assert.deepEqual(shape(r), WANT);
    assert.deepEqual(r.options, app.options);
    assert.deepEqual(r.list, app.list);
  }
});

test("regiments without a number are still apart", () => {
  const r = convert(row(APP.replace("General's Regiment", "Roster Regiment").replace("Regiment 1", "Roster Regiment")));
  assert.deepEqual([shape(r), r.list.missed_units], [WANT, 0]);
});

test("points are ours, except the total", () => {
  const r = convert(row(APP.replace("Clanrats (150)", "Clanrats (999)")));
  assert.equal(r.units[3].points, D.units.find((u) => u.n === "Clanrats").p);
});

test("nothing about the player is kept", () => {
  const out = sql([convert(row(APP.replace("Clanrats (150)", "Clanrats (150)\nJane Placeholder's unit (10)")))]);
  for (const s of ["Jane", "Placeholder", "example.com", "abc123", "p9"]) assert.ok(!out.includes(s), s);
});

test("what can't be read is counted, and the result still kept", () => {
  assert.equal(convert(row(APP.replace("Clanrats (150)", "Rat King (150)"))).list.missed_units, 1);
  for (const t of [null, "List was uploaded as an image"]) {
    const r = convert(row(t));
    assert.deepEqual([r.list.army_id, r.list.wins, r.units.length], [null, 4, 0]);
  }
});

test("it stops at the first page that's all too old, and on a bad answer", async () => {
  const asked = [], page = (d) => ({ totalCount: 100, result: [row(APP, { startDate: d })] });
  const get = (pages) => async (url) => (asked.push(url), { ok: true, json: async () => pages[asked.length - 1] });
  const rows = await download("2026-12-01", get([page("2026-12-12"), page("2026-11-01"), page("2026-10-01")]), 0);
  assert.deepEqual([rows.length, asked.length], [1, 2]);
  await assert.rejects(download("", async () => ({ ok: false, status: 500 }), 0), /500/);
  await assert.rejects(download("", async () => ({ ok: true, json: async () => ({ result: [], totalCount: 0 }) }), 0), /no lists/);
});

test("a list is dated by its event, or by its total soon after an update", () => {
  const saved = D.points.splice(0, D.points.length, { date: "2030-01-01", n: "A" }, { date: "2030-03-01", n: "B" }, { date: "2030-06-01", n: "C" });
  const on = (date, text = APP) => convert(row(text, { startDate: date })).list.points_from;
  const costs = (n) => APP.replace("2000/2000", `${n}/2000`);
  const A = globalThis.AOS, now = A.points(A.parse(APP).list).total;
  try {
    assert.equal(on("2030-02-28"), "2030-01-01");
    assert.equal(on("2030-03-05"), null, "B isn't the newest, so its prices aren't known");
    assert.equal(on("2030-03-15"), "2030-03-01");
    assert.equal(on("2030-06-03", costs(now)), "2030-06-01");
    assert.equal(on("2030-06-03", costs(now + 10)), "2030-03-01");
    assert.equal(on("2030-06-03", costs(now).replace("Clanrats (150)", "Rat King (150)")), null);
    assert.equal(on("2030-06-15", costs(now + 10)), "2030-06-01");
  } finally { D.points.splice(0, D.points.length, ...saved); }
});
