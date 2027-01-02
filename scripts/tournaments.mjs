// Gets Age of Sigmar tournament lists from Listhammer (https://listhammer.info), and writes
// the SQL that puts them in the tables of database/002-tournaments.sql.
//   node scripts/tournaments.mjs [since] > tournaments.sql
// "since" is a date such as 2026-12-01. Without it, this gets everything they list.
//
// Listhammer's robots.txt allows this for fan projects: weekly, on a Monday, and not far
// into the past. Keep the pause between pages, and credit them wherever the data is shown.
//
// Players' names, and the text they submitted, are never written out or logged.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
await import("../data.js");
await import("../rules.js");
const A = globalThis.AOS, D = globalThis.AOS_DATA;

const URL_ = "https://listhammer.info/api/recentLists?gameType=aos&page=";
const PAUSE = 2000, MOST_PAGES = 200;

// ---------- Reading a list ----------

// Other list builders lay a list out differently from the official app, and some are in
// French. This puts the parts we use into the app's layout, for rules.js to read. The
// player's own words at the top are left out, and the army comes from Listhammer.
const LABELS = [
  [/^(spell lore|savoir de sorts?)$/i, "Spell Lore"],
  [/^(prayer lore|savoir de pri[eè]res?)$/i, "Prayer Lore"],
  [/^(manifestation lore|savoir de manifestations?)$/i, "Manifestation Lore"],
  [/^(battle tactics?( cards?)?|tactiques de bataille)$/i, "Battle Tactics Cards"],
  [/^faction terrain$/i, "Faction Terrain"]
];
const SECTION = /^(roster regiment|general['’]s regiment|regiments? #?\d+|regiments? of renown|auxiliary units?|auxiliaries|faction terrain)$/i;
const FOOTER = /^(created|exported|generated|créé) (with|avec)\b/i;
const BULLET = /^[•*·‣●◦○~-]\s*/;
const SEASONAL = { aqshy: "Scourge of Aqshy", ghyran: "Scourge of Ghyran", soa: "Scourge of Aqshy", sog: "Scourge of Ghyran" };
const seasonal = (s) => s
  .replace(/^(.*?)\s*\(scourge of (aqshy|ghyran)\)/i, (_, n, r) => `${SEASONAL[r.toLowerCase()]}: ${n}`)
  .replace(/^(soa|sog)\s+/i, (_, r) => `${SEASONAL[r.toLowerCase()]}: `);

export function tidy(text, faction, formation) {
  const lines = text.replace(/[\u200b-\u200f\u2060-\u206f\ufeff]/g, "").replace(/\u00a0/g, " ").replace(/Dawner['’]s Triumph/gi, "Dawners Triumph")
    .split(/\r\n?|\n/).flatMap((l) => l.split(/\s+(?=• )/)).map((l) => l.trim());
  const end = lines.findIndex((l) => FOOTER.test(l));
  const head = [], body = [];
  let where = null, units = 0, limit = 2000, points = null, season = "", renown = false, last = null, terrain = "";
  for (const raw of end < 0 ? lines : lines.slice(0, end)) {
    const l = raw.replace(/^(\*\*|-{2,}|={2,})\s*(.*?)\s*(\*\*|-{2,}|={2,})$/, "$2").trim();
    if (!l || /^[\\`*=_–—-]+$/.test(l)) continue;
    if (SECTION.test(l)) { where = l.replace("#", "").replace(/^roster regiment$/i, "Regiment 1"); body.push(where); continue; }
    if (/^regiments$/i.test(l)) continue;
    if (!where) {
      const total = l.match(/(\d+)\s*\/\s*(\d+)(?:\s*(?:pts|points)\b.*)?$/i);
      if (total && points === null) { points = +total[1]; limit = +total[2]; }
      else if (points === null) { const one = l.match(/\((\d{3,4}) (?:points|pts)\)/i); if (one) points = +one[1]; }
      season ||= l.match(/general['’]s handbook \d{4}-\d{2}/i)?.[0] || "";
      renown ||= /^army of renown$/i.test(l);
      const [, name, value] = l.match(/^([^-–—:]+?)\s*[-–—:]\s*(.+)$/) || [];
      const label = name && LABELS.find(([re]) => re.test(name))?.[1];
      if (label === "Faction Terrain") terrain = value;
      else if (label) head.push(last = { label, value: value.replace(/^((?:spell|prayer|manifestation) lore): (.+)$/i, "$2 $1").replace(/\s*\((scourge of \w+|\d+ ?(pts|points)?)\)/gi, "") });
      else if (last?.label.startsWith("Battle") && BULLET.test(l)) last.value += `, ${l.replace(BULLET, "")}`;
      else last = null;
      continue;
    }
    if (BULLET.test(l)) {
      const s = l.replace(BULLET, "").replace(/(.)\s*\((?![^()]*\d+\s*(pts|points)?\)$)[^()]*\)$/i, "$1").trim();
      if (/^options:/i.test(s)) { for (const o of s.replace(/^options:\s*/i, "").split(/,\s*/)) body.push(`• ${o}`); }
      else if (/^faction terrain$/i.test(where)) body.push(s);
      else if (!/^(\d+\s*x?\s+)?champion$/i.test(s)) body.push(`• ${s}`);
      continue;
    }
    // A number in front is how many models it has: each unit has a line of its own.
    const unit = seasonal(l.replace(/^\d+\s*[x×]\s*/i, "").replace(/(\(\d+(?: ?(?:pts|points))?\)).*$/i, "$1"));
    if (/^(general|regiments? \d|aux)/i.test(where)) units++;
    body.push(unit);
  }
  if (terrain) body.push("Faction Terrain", terrain);
  const top = [`${points ?? 0}/${limit} pts`, [faction, formation].filter(Boolean).join(" | "), ...(renown ? ["Army of Renown"] : []), ...(season ? [season] : []), ...head.map((h) => `${h.label} - ${h.value}`)];
  return { text: [...top, ...body].join("\n"), units, points };
}

// The date of the points update a list was written for, or null if it can't be told.
// Lists are often locked a week or two before the event, so soon after an update the
// event's date doesn't say which points a list is on. If that's the newest update, the
// total does: it either matches what the list costs now, or it doesn't.
const LOCKED_BEFORE = 14; // days
function pointsFrom(list, written, readAll, date) {
  const all = D.points.filter((u) => !u.a || u.a.includes(list.army)).map((u) => u.date), before = all.filter((d) => d <= date), on = before.at(-1);
  if (!on || Date.parse(date) - Date.parse(on) >= LOCKED_BEFORE * 864e5) return on || null;
  if (on !== all.at(-1) || !readAll || written === null) return null;
  return A.points(list).total === written ? on : before.at(-2) || null;
}

// One of Listhammer's rows as rows for our tables, with no name in them.
export function convert(row) {
  const id = createHash("sha256").update(`listhammer:${row.listId}`).digest("hex").slice(0, 24);
  const list = {
    id, tournament_id: row.eventId, faction: row.faction || "Unknown", army_id: null, season: null, points_limit: null, points: null, points_from: null,
    wins: row.wins ?? 0, draws: row.draws ?? 0, losses: row.losses ?? 0, missed_units: 0, missed_options: 0
  };
  const out = { tournament: { id: row.eventId, name: row.eventName, starts_on: row.startDate, players: row.numberOfPlayers, rounds: row.numberOfRounds }, list, units: [], options: [] };
  const t = tidy(row.listText || "", row.faction, row.detachment);
  const l = A.parse(t.text).list;
  if (!l || !A.everyUnit(l).length) return out;
  const missed = A.parse(t.text).notes.filter((n) => n.startsWith("Couldn't find"));
  const read = l.regiments.reduce((n, g) => n + g.units.length, 0) + l.aux.length;
  Object.assign(list, { army_id: l.army, season: l.season, points_limit: l.limit, points: t.points, missed_units: Math.max(0, t.units - read) });
  list.missed_options = Math.max(0, missed.length - list.missed_units);
  list.points_from = pointsFrom(l, t.points, !list.missed_units && !list.missed_options, row.startDate.slice(0, 10));

  const add = (u, section, regiment, leads) => {
    const position = out.units.length + 1;
    out.units.push({
      list_id: id, position, unit_id: u.id, section, regiment, is_leader: leads, is_general: u.key === l.general, is_reinforced: u.x2,
      points: section === "renown" ? null : A.unitPoints(u)
    });
    for (const e of u.e) out.options.push({ list_id: id, option_id: e, unit_position: position });
  };
  l.regiments.forEach((g, i) => g.units.forEach((u, j) => add(u, "regiment", i + 1, j === 0)));
  for (const u of l.aux) add(u, "auxiliary", null, false);
  for (const u of l.renown?.units || []) add(u, "renown", null, false);
  for (const o of [l.formation, l.terrain, l.lores.spell, l.lores.prayer, l.lores.manifestation, l.renown?.id, ...l.cards])
    if (o) out.options.push({ list_id: id, option_id: o, unit_position: null });
  return out;
}

// ---------- Writing it ----------

const quote = (s) => `'${s.replace(/\\u0000/g, "").replace(/'/g, "''")}'`;
export function sql(rows) {
  const unique = (l) => [...new Map(l.map((r) => [r.id, r])).values()];
  const lists = unique(rows.map((r) => r.list)), ids = new Set(), mine = rows.filter((r) => !ids.has(r.list.id) && ids.add(r.list.id));
  const from = (table, l) => `from jsonb_populate_recordset(null::public.${table}, ${quote(JSON.stringify(l))})`;
  const save = (table, l) => {
    const c = Object.keys(l[0]);
    return `insert into public.${table} (${c.join(", ")}) select ${c.join(", ")} ${from(table, l)}
on conflict (id) do update set ${c.slice(1).map((k) => `${k} = excluded.${k}`).join(", ")}${table === "tournament_lists" ? ", imported_at = now()" : ""};`;
  };
  const fill = (table, l) => (l.length ? `insert into public.${table} select * ${from(table, l)};` : "");
  if (!lists.length) return "-- Nothing new.\n";
  return `begin;
set local standard_conforming_strings = on;
${save("tournaments", unique(rows.map((r) => r.tournament)))}
${save("tournament_lists", lists)}
delete from public.tournament_units where list_id in (select id ${from("tournament_lists", lists.map(({ id }) => ({ id })))});
delete from public.tournament_options where list_id in (select id ${from("tournament_lists", lists.map(({ id }) => ({ id })))});
${fill("tournament_units", mine.flatMap((r) => r.units))}
${fill("tournament_options", mine.flatMap((r) => r.options))}
commit;
`;
}

// Newest first, so it stops at the first page that's all older than "since".
export async function download(since = "", get = fetch, pause = PAUSE) {
  const rows = [];
  for (let page = 0; page < MOST_PAGES; page++) {
    if (page) await new Promise((r) => setTimeout(r, pause));
    const res = await get(URL_ + page);
    if (!res.ok) throw new Error(`Listhammer answered ${res.status} for page ${page}`);
    const { result, totalCount } = await res.json();
    if (!Array.isArray(result)) throw new Error("Listhammer's answer isn't in the layout this expects");
    if (!page && !result.length) throw new Error("Listhammer has no lists, which can't be right");
    for (const r of result) if (!r.listId || !r.eventId || !r.eventName || !/^\d{4}-\d\d-\d\d/.test(r.startDate)) throw new Error("A list from Listhammer is missing its id, event or date");
    rows.push(...result.filter((r) => r.startDate >= since));
    if (!result.length || result.every((r) => r.startDate < since) || (page + 1) * 25 >= totalCount) return rows;
  }
  throw new Error(`Listhammer has more than ${MOST_PAGES} pages`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const since = process.argv[2] || "";
  if (since && !/^\d{4}-\d\d-\d\d$/.test(since)) throw new Error("The date should look like 2026-12-01");
  const rows = (await download(since)).map(convert);
  process.stdout.write(sql(rows));
  const read = rows.filter((r) => r.list.army_id);
  console.error(`${rows.length} lists, ${read.length} read, ${read.filter((r) => !r.list.missed_units).length} of them with every unit`);
}
