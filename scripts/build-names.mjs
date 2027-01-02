// Makes database/names.sql from data.js, so that the database can show names
// instead of ids, and search by unit.
//   node scripts/build-names.mjs
import { writeFileSync } from "node:fs";
await import("../data.js");
await import("../rules.js");
const { AOS: A, AOS_DATA: D } = globalThis;

const text = (s) => `'${String(s).replace(/'/g, "''")}'`;
const int = (n) => (Number.isInteger(n) ? n : "null");
const options = new Map(), units = new Map();
const option = (kind, rows) => { for (const r of rows || []) options.set(r.id, [text(r.id), text(kind), text(r.n), int(r.p)]); };
const LORE = { spell: "Spell lore", prayer: "Prayer lore", manifestation: "Manifestation lore" };
for (const a of [D, ...D.armies]) {
  for (const t of a.tables || []) option(t.kind || t.n, t.o);
  for (const k in LORE) option(LORE[k], (a.lores || []).filter((l) => l.kind === k));
  option("Battle formation", a.formations);
  option("Faction terrain", a.terrain);
}
option("Battle tactics card", D.cards);
option("Regiment of Renown", D.renown);
for (const u of D.renown.flatMap((r) => r.u)) units.set(u.id, [text(u.id), text(u.n), text(A.unitName(u)), "null"]);
for (const u of D.units) units.set(u.id, [text(u.id), text(u.n), text(A.unitName(u)), int(u.p)]);
const armies = D.armies.map((a) => [text(a.id), text(a.n), text(a.ga), `'{${(a.of || []).join(",")}}'`]);

const updates = D.points.map((u) => [text(u.date), text(u.n), u.a ? `'{${u.a.join(",")}}'` : "null"]);

const fill = (table, columns, rows) => `insert into public.${table} (${columns.join(", ")}) values
${rows.map((r) => `(${r.join(",")})`).join(",\n")}
on conflict (${columns[0]}) do update set ${columns.slice(1).map((c) => `${c} = excluded.${c}`).join(", ")};
`;
export const sql = `-- Made by scripts/build-names.mjs. Run it in the SQL editor after 001-setup.sql, and again
-- whenever data.js changes. Prices are today's: saved lists keep the ones they had.
${fill("points_updates", ["date", "name", "army_ids"], updates)}
${fill("armies", ["id", "name", "alliance", "parents"], armies)}
${fill("units", ["id", "name", "family", "points"], [...units.values()])}
${fill("options", ["id", "kind", "name", "points"], [...options.values()])}`;

if (process.argv[1]?.endsWith("build-names.mjs")) writeFileSync(new URL("../database/names.sql", import.meta.url), sql);
