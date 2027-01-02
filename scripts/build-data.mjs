// Turns the app's dump.json into the data the list builder needs.
//   node scripts/build-data.mjs [dump.json] [ids.json] [output file]
// Names, points, keywords and list-building limits only: no rules text.
// Everything gets an id of our own. ids.json remembers which is which, so ids stay
// the same from one version to the next and saved lists keep working. It's updated
// here with an id for anything new, so save it with the dump: it can't be remade.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomInt } from "node:crypto";

const [src = "../aos-rules-data/source/dump.json", idsFile = "../aos-rules-data/list-builder/ids.json", out = "data.js"] = process.argv.slice(2);
const dump = JSON.parse(readFileSync(src, "utf8"));
const db = dump.data;

const byId = (t) => new Map(db[t].map((r) => [r.id, r]));
const group = (t, key) => {
  const m = new Map();
  for (const r of db[t]) (m.get(r[key]) || m.set(r[key], []).get(r[key])).push(r);
  return (id) => m.get(id) || [];
};
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== "" && v !== false && !(Array.isArray(v) && !v.length)));
const byName = (a, b) => a.n.localeCompare(b.n);
const clean = (s) => s.replace(/\*+|&#x20;/g, "").replace(/\s+/g, " ").trim();

const factions = byId("faction_keyword");
const keywords = byId("keyword");
const warscrolls = byId("warscroll");
const publications = byId("publication");
// The seasons the dump has, oldest first. The surcharge on auxiliary units is only
// in the written rules, which brought it in with the 2025-26 season.
const seasons = db.battlepack.map((b) => {
  const id = b.name.match(/\d{4}-\d{2}$/)[0];
  return { pack: b.id, id, n: b.name, cards: b.battleTacticsCardLimit ?? 0, free: b.noEnhancementsCostInArmyBuilder, surcharge: id > "2024-25" ? 20 : 0 };
}).sort((a, b) => a.id.localeCompare(b.id));

// Seasonal rules (Scourge of Ghyran and so on) are only legal in their own season.
// Gives the seasons something is limited to, or undefined if it's legal in them all.
const when = (pubIds) => {
  const packs = pubIds.map((id) => publications.get(id)?.requiresRosterBattlepackId);
  if (!packs.length || packs.some((p) => !p)) return undefined;
  return seasons.filter((s) => packs.includes(s.pack)).map((s) => s.id);
};
const kw = (rows) => rows.map((r) => keywords.get(r.keywordId).name);
// Rules that name a unit count its seasonal version too (Scourge of Aqshy Warscrolls).
const base = (name) => name.replace(/^Scourge of (Aqshy|Ghyran):? /, "");
const isOldSeason = (name) => /^Scourge of Ghyran/.test(name || "");

const wsKeywords = group("warscroll_keyword", "warscrollId");
const wsFactions = group("warscroll_faction_keyword", "warscrollId");
const wsPublications = group("warscroll_publication", "warscrollId");
const wsOptions = group("warscroll_regiment_option", "warscrollId");
const optRequired = group("warscroll_regiment_option_required_keyword", "warscrollRegimentOptionId");
const optExcluded = group("warscroll_regiment_option_excluded_keyword", "warscrollRegimentOptionId");
const wsGear = group("option_group", "warscrollId");
const gearOptions = group("option", "optionGroupId");
const gearWeapons = group("option_weapon", "optionId");
const weapons = byId("warscroll_weapon");

// ---------- Units ----------

const MAGNATE = "The Magnate's Crew";

function regimentOption(o) {
  const r = {
    t: clean(o.optionText),
    q: o.childQuantity,
    f: o.requiredFactionKeywordId,
    rf: o.requiredRosterFactionKeywordId,
    w: o.requiredWarscrollId && base(warscrolls.get(o.requiredWarscrollId).name),
    s: isOldSeason(warscrolls.get(o.requiredWarscrollId)?.name) ? wsWhen({ id: o.requiredWarscrollId }) : undefined,
    k: kw(optRequired(o.id)),
    x: kw(optExcluded(o.id))
  };
  // Three profiles leave "non-HERO" off an option their siblings have it on.
  // A hero only joins a regiment when a profile says so (Army Composition 3.1).
  const broad = !r.w && !r.k.length && !r.rf;
  if (broad && !r.x.includes("Hero") && factions.get(r.f)?.name !== MAGNATE) r.x.push("Hero");
  return tidy(r);
}

// An option naming a seasonal unit goes if there's one for the unit's printed version,
// as that covers both. If not, it only counts in that season.
const spare = (o, all) => {
  const name = warscrolls.get(o.requiredWarscrollId)?.name || "";
  return isOldSeason(name) && all.some((x) => x !== o && warscrolls.get(x.requiredWarscrollId)?.name === base(name));
};

const untitled = [];
function gear(g, w) {
  const marks = g.optionGroupType === "marksOfChaos";
  const text = clean(g.name);
  const fallback = text.match(/with an? ([A-Z][^.]*)\.$/)?.[1];
  const options = gearOptions(g.id).map((o) => ({
    id: o.id,
    n: o.otherWarscrollOption || (o.markOfChaos && o.markOfChaos[0].toUpperCase() + o.markOfChaos.slice(1)) ||
      gearWeapons(o.id).map((x) => weapons.get(x.weaponId).name).filter((n) => !/^(Gun Butt|Clubbing Blows)$/.test(n)).join(" and ") || fallback
  }));
  if (options.some((o) => !o.n)) return untitled.push(w.name), null;
  return tidy({ id: g.id, marks, must: g.enforced, max: g.limit, maxR: g.reinforcedLimit, o: options.sort(byName) });
}

const toUnit = (w) => {
  const k = kw(wsKeywords(w.id));
  return tidy({
    id: w.id,
    n: w.name,
    b: base(w.name),
    p: w.points ?? 0,
    m: w.modelCount,
    k: k.sort(),
    f: wsFactions(w.id).map((x) => x.factionKeywordId).filter((id) => !/^Grand Alliance/.test(factions.get(id).name)),
    leg: w.isLegends,
    s: wsWhen(w),
    going: /will move to Warhammer Legends on ([^.]*)/.exec(w.notes || "")?.[1],
    // Profiles that only exist so that a unit can lead a regiment.
    lead: w.hiddenFromReference && k.includes("Hero"),
    one: w.cannotBeReinforced || k.includes("Unique"),
    per: w.limitingWarscrollId && base(warscrolls.get(w.limitingWarscrollId).name),
    with: w.requiredPrimaryHeroWarscrollId && base(warscrolls.get(w.requiredPrimaryHeroWarscrollId).name),
    o: wsOptions(w.id).filter((o, i, all) => !spare(o, all)).sort((a, b) => a.displayOrder - b.displayOrder).map(regimentOption),
    g: wsGear(w.id).map((g) => gear(g, w)).filter(Boolean),
    st: [w.move, w.health, w.save, w.control, w.wardSave].map((x) => x || "-")
  });
};

const wsWhen = (w) => when(wsPublications(w.id).map((p) => p.publicationId));
const legal = db.warscroll.filter((w) => !w.isSpearhead);
const isTerrain = (w) => kw(wsKeywords(w.id)).includes("Faction Terrain");
const fieldable = legal.filter((w) => w.points != null && !isTerrain(w));
// Units that ride along with a non-hero unit and don't use up a place.
const units = fieldable.map(toUnit).sort(byName);
for (const host of units.filter((u) => u.o && !u.k.includes("Hero")))
  for (const o of host.o) units.filter((u) => u.b === o.w).forEach((u) => (u.host = host.b));
units.filter((u) => u.o && !u.k.includes("Hero")).forEach((u) => delete u.o);

// ---------- Faction rules ----------

const groupPubs = group("ability_group_publication", "abilityGroupId");
const groupWhen = (g) => when(groupPubs(g.id).map((p) => p.publicationId));
const abilitiesOf = group("ability", "abilityGroupId");
const groupKeywords = group("ability_group_required_keyword", "abilityGroupId");
const groupExcluded = group("ability_group_excluded_keyword", "abilityGroupId");
const groupWarscrolls = group("ability_group_required_warscroll", "abilityGroupId");
const named = (r) => tidy({ id: r.id, n: clean(r.name), p: r.points });

const TYPES = { heroicTraits: "Heroic trait", artefactsOfPower: "Artefact of power", otherEnhancements: "" };
const table = (g) => {
  const required = groupWarscrolls(g.id).map((r) => base(warscrolls.get(r.warscrollId).name));
  const k = kw(groupKeywords(g.id));
  return tidy({
    id: g.id,
    n: clean(g.name),
    type: TYPES[g.abilityGroupType] || g.id, // one each of traits and artefacts, whichever table they're from
    kind: TYPES[g.abilityGroupType],
    // A unit needs any one of these keywords.
    k: k.length || g.abilityGroupType === "otherEnhancements" ? k : ["Hero"],
    x: kw(groupExcluded(g.id)),
    w: [...new Set(required)],
    max: g.abilityGroupType === "otherEnhancements" ? g.rosterLevelLimit ?? 99 : 1,
    leg: g.isLegends,
    s: groupWhen(g),
    o: abilitiesOf(g.id).sort((a, b) => a.displayOrder - b.displayOrder).map(named)
  });
};
const enhancementGroups = db.ability_group.filter((g) => g.abilityGroupType in TYPES);

const spells = group("lore_ability", "loreId");
const spellKeywords = group("lore_ability_keyword", "loreAbilityId");
const loreKind = (l) => {
  const k = spells(l.id).flatMap((s) => kw(spellKeywords(s.id)));
  return k.includes("Summon") ? "manifestation" : k.includes("Prayer") ? "prayer" : "spell";
};
const lore = (l) => tidy({ ...named(l), kind: loreKind(l), s: when([l.publicationId]) });
const lores = db.lore;

const restricted = group("faction_keyword_restriction_group_restricted_warscroll", "restrictionGroupId");
const names = (t, id) => db[t].filter((r) => r.factionKeywordId === id).map((r) => warscrolls.get(r.warscrollId).name);
const part = (t, id) => db[`faction_keyword_roster_option_${t}`].filter((r) => r.factionKeywordRosterOptionId === id);
const unitRule = (side, id) => tidy({
  f: part(`${side}_faction_keyword`, id).map((r) => r.factionKeywordId),
  k: kw(part(`${side}_keyword`, id)),
  w: part(`${side}_warscroll`, id).map((r) => base(warscrolls.get(r.warscrollId).name))
});

// Armies of Renown that the dump files under "Orruk Warclans", which isn't a playable faction.
const ORRUKS = {
  "Big Waaagh!": ["Ironjawz", "Kruleboyz"],
  "Krazogg’s Grunta Stampede": ["Ironjawz"],
  "Zoggrok's Ironmongerz": ["Ironjawz"],
  "Murkvast Menagerie": ["Kruleboyz"]
};
const idOf = (name) => db.faction_keyword.find((f) => f.name === name).id;
const alliance = (f) => {
  while (f.parentFactionKeywordId) f = factions.get(f.parentFactionKeywordId);
  return f.name.replace("Grand Alliance ", "");
};

const armies = db.faction_keyword.filter((f) => !/^Grand Alliance/.test(f.name) && !f.excludedFactionSelection).map((f) => {
  const parent = f.armyOfRenown && factions.get(f.parentFactionKeywordId);
  const of = f.armyOfRenown && (ORRUKS[f.name]?.map(idOf) || (parent.excludedFactionSelection ? null : [parent.id]));
  if (of === null) throw new Error(`${f.name} needs a playable faction`);
  return tidy({
    id: f.id,
    n: f.name,
    ga: alliance(f),
    of,
    leg: f.isLegends,
    marks: (f.name === "Slaves to Darkness" || parent?.name === "Slaves to Darkness") && !f.hideMarksOfChaosSelector,
    formations: db.battle_formation.filter((b) => b.factionId === f.id).map((b) => tidy({ ...named(b), leg: b.isLegends, s: when([b.publicationId]) })).sort(byName),
    tables: enhancementGroups.filter((g) => g.factionId === f.id).map(table),
    lores: lores.filter((l) => l.factionId === f.id).map(lore).sort(byName),
    terrain: legal.filter((w) => isTerrain(w) && wsFactions(w.id).some((x) => x.factionKeywordId === f.id)).map((w) => tidy({ ...named(w), leg: w.isLegends, s: wsWhen(w) })).sort(byName),
    must: [...new Set(names("roster_faction_keyword_required_warscroll", f.id).map(base))],
    general: [...new Set(names("roster_faction_keyword_required_general_warscroll", f.id).map(base))],
    // A lone name can be taken once. In a longer list only one of the names can be used.
    solo: db.faction_keyword_restriction_group.filter((g) => g.factionKeywordId === f.id && restricted(g.id).length === 1).map((g) => warscrolls.get(restricted(g.id)[0].warscrollId).name),
    oneOf: db.faction_keyword_restriction_group.filter((g) => g.factionKeywordId === f.id && restricted(g.id).length > 1)
      .map((g) => restricted(g.id).map((r) => warscrolls.get(r.warscrollId).name)).filter((l) => l.length > 1),
    ratios: db.faction_keyword_roster_option.filter((r) => r.factionKeywordId === f.id).map((r) => tidy({ n: r.limitedInstances, per: r.limitingInstances && unitRule("limiting", r.id), of: unitRule("limited", r.id) })),
    warmasters: db.warscroll_conditional_keyword.filter((c) => c.requiredRosterFactionKeywordId === f.id && keywords.get(c.keywordId).name === "Warmaster").map((c) => warscrolls.get(c.warscrollId).name)
  });
}).sort(byName);

// ---------- Regiments of Renown ----------

const renownUnits = group("ability_group_regiment_of_renown_linked_warscroll", "abilityGroupId");
const renownFactions = group("ability_group_regiment_of_renown_permitted_faction_keyword", "abilityGroupId");
const renown = db.ability_group.filter((g) => g.abilityGroupType === "regimentOfRenown").map((g) => tidy({
  id: g.id,
  n: clean(g.name),
  p: g.regimentOfRenownPointsCost ?? 0,
  leg: g.isLegends,
  s: groupWhen(g),
  f: renownFactions(g.id).map((r) => r.factionKeywordId),
  // Its units count as the army's own faction, so can take its enhancements.
  joins: g.gainsRosterFactionKeyword,
  u: renownUnits(g.id).map((r) => {
    const { id, n, b, m, k, g: gearList, st } = toUnit(warscrolls.get(r.warscrollId));
    return tidy({ id, n, b, m, k, g: gearList, st, min: r.minCount, max: r.maxCount, p: r.warscrollCost });
  }).sort(byName)
})).sort(byName);

// The dump doesn't say when its points are from, so points-updates.json does, oldest
// first. Give an update "armies", a list of names, if it only changed theirs.
const pointsUpdates = JSON.parse(readFileSync(new URL("../points-updates.json", import.meta.url), "utf8")).map((u) => tidy({
  date: u.date, n: u.name, a: u.armies?.map((n) => (armies.find((a) => a.n === n) || unknown(n)).id)
}));
function unknown(n) { throw new Error(`points-updates.json has an army called ${n}, which isn't in the data`); }

const data = {
  points: pointsUpdates,
  seasons: seasons.map(({ pack, ...s }) => tidy(s)),
  cards: db.battle_tactic_card.map((c) => ({ ...named(c), s: [seasons.find((s) => s.pack === c.battlepackId).id] })).sort(byName),
  lores: lores.filter((l) => !l.factionId).map(lore).sort(byName),
  tables: enhancementGroups.filter((g) => g.isUniversalEnhancement).map(table),
  armies,
  units: units.filter((u) => u.f),
  renown
};
// One record per line, so a new app version gives a readable diff.
const lines = Object.entries(data).map(([k, v]) => `${JSON.stringify(k)}:${Array.isArray(v) ? `[\n${v.map((r) => JSON.stringify(r)).join(",\n")}\n]` : JSON.stringify(v)}`);

const ids = existsSync(idsFile) ? JSON.parse(readFileSync(idsFile, "utf8")) : {};
const used = new Set(Object.values(ids)), known = used.size;
const LETTERS = "bcdfghjklmnpqrstvwxz";
const pick = (from, n) => Array.from({ length: n }, () => from[randomInt(from.length)]).join("");
function ownId(theirs) {
  while (!ids[theirs]) {
    const id = pick(LETTERS, 1) + pick(`${LETTERS}0123456789`, 5);
    if (!used.has(id)) used.add(ids[theirs] = id);
  }
  return ids[theirs];
}
const text = lines.join(",\n").replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, ownId);

// Saved lists are flagged by the newest update, so new prices need a new entry.
if (existsSync(out)) {
  const before = {}, after = {};
  new Function("globalThis", readFileSync(out, "utf8"))(before);
  new Function("globalThis", `globalThis.AOS_DATA = {${text}}`)(after);
  const prices = ({ AOS_DATA: d }) => new Map([d, ...d.armies].flatMap((a) => [...(a.tables || []).flatMap((t) => t.o), ...(a.lores || []), ...(a.formations || []), ...(a.terrain || [])])
    .concat(d.units, d.renown).map((r) => [r.id, r]));
  const was = prices(before), changed = [...prices(after).values()].filter((r) => was.has(r.id) && (was.get(r.id).p || 0) !== (r.p || 0));
  if (changed.length && before.AOS_DATA.points?.at(-1).date === pointsUpdates.at(-1).date) {
    console.error(`${changed.length} prices have changed, such as ${changed[0].n}. Add the update's date to points-updates.json, then run this again.`);
    process.exit(1);
  }
}
writeFileSync(idsFile, `${JSON.stringify(ids, Object.keys(ids).sort(), 1)}\n`);
writeFileSync(out, `globalThis.AOS_DATA = {\n${text}\n};\n`);
console.log(`${used.size - known} new ids, ${used.size} in all`);
console.log(`${armies.length} armies, ${data.units.length} units, ${renown.length} Regiments of Renown`);
console.log(`Weapon options the dump doesn't name: ${[...new Set(untitled)].join(", ") || "none"}`);
