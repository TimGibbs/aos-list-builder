// node --test
import test from "node:test";
import assert from "node:assert/strict";
await import("./data.js");
await import("./rules.js");
const A = globalThis.AOS, D = globalThis.AOS_DATA;

const army = (n) => D.armies.find((a) => a.n === n).id;
const unit = (n, a) => (D.units.find((u) => u.n === n && (!a || u.f.includes(a))) || assert.fail(`no ${n}`)).id;
const start = (n, limit) => A.newList(army(n), limit);
const lead = (l, n) => (A.addRegiment(l, unit(n, l.army)), l.regiments.at(-1));
const join = (l, r, n) => (A.addMember(l, r.key, unit(n, l.army)), r.units.at(-1));
const aux = (l, n) => (A.addAux(l, unit(n, l.army)), l.aux.at(-1));
const errors = (l) => A.check(l).filter((i) => i.level === "error").map((i) => i.msg);
const todos = (l) => A.check(l).filter((i) => i.level === "todo").map((i) => i.msg);
const has = (msgs, re) => assert.ok(msgs.some((m) => re.test(m)), `${re} not in ${JSON.stringify(msgs)}`);
const none = (l) => assert.deepEqual(A.check(l).map((i) => i.msg), []);
const whyNot = (l, r, n) => A.blocked(l, (x) => A.addMember(x, r.key, unit(n, l.army)));
const give = (l, u, table, i = 0) => u.e.push(A.choices(l).tables.find((t) => t.n === table).o[i].id);

test("a plain legal list passes, with the right points", () => {
  const l = start("Stormcast Eternals");
  const r = lead(l, "Lord-Imperatant");
  const libs = join(l, r, "Liberators");
  A.setReinforced(l, libs.key, true);
  none(l);
  const p = (n) => D.units.find((u) => u.n === n).p;
  assert.equal(A.points(l).total, p("Lord-Imperatant") + 2 * p("Liberators"));
});

test("regiments hold 3 units, or 4 for the general, and there are at most 5", () => {
  const l = start("Stormcast Eternals", 9000);
  const g = lead(l, "Lord-Imperatant"), r = lead(l, "Lord-Imperatant");
  for (let i = 0; i < 3; i++) { join(l, g, "Liberators"); join(l, r, "Liberators"); }
  assert.match(whyNot(l, r, "Liberators"), /room for 3/);
  assert.equal(whyNot(l, g, "Liberators"), null);
  join(l, g, "Liberators");
  assert.match(whyNot(l, g, "Liberators"), /room for 4/);
  for (let i = 0; i < 3; i++) lead(l, "Lord-Imperatant");
  none(l);
  assert.match(A.blocked(l, (x) => A.addRegiment(x, unit("Lord-Imperatant"))), /more than 5/);
});

test("points limit, and half-limit for one unit", () => {
  const l = start("Soulblight Gravelords", 1000);
  assert.match(A.blocked(l, (x) => A.addRegiment(x, unit("Nagash, Supreme Lord of the Undead", l.army))), /half/);
  const r = lead(l, "Vampire Lord");
  for (let i = 0; i < 3; i++) join(l, r, "Blood Knights");
  l.limit = 500;
  assert.ok(A.points(l).total > 500);
  assert.deepEqual(A.check(l).map((i) => [i.level, i.id]), [["warn", "points"]], "a warning, not a broken rule");
  assert.equal(A.blocked(l, (x) => A.addAux(x, unit("Dire Wolves", l.army))), null);
});

test("auxiliary units cost 20, then 40, then 60 more", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(A.surcharge), [0, 0, 20, 60, 120]);
  const l = start("Skaven");
  lead(l, "Grey Seer");
  const before = A.points(l).total;
  aux(l, "Clanrats"); aux(l, "Clanrats");
  assert.equal(A.points(l).total - before, 2 * D.units.find((u) => u.n === "Clanrats").p + 20);
});

test("only one unit fills each 0-1 option, and heroes need one", () => {
  const l = start("Skaven", 9000);
  const r = lead(l, "Arch-Warlock");
  assert.match(whyNot(l, r, "Clawlord"), /can't join/);
  join(l, r, "Clanrats");
  assert.match(whyNot(l, r, "Clanrats"), /taken/);
  assert.equal(whyNot(l, r, "Stormfiends"), null);
  const s = lead(l, "Grey Seer");
  join(l, s, "Clawlord");
  assert.match(whyNot(l, s, "Clawlord"), /taken/);
});

test("a non-Skryre hero leads one Skryre war machine and one weapon team", () => {
  const l = start("Skaven", 9000);
  const r = lead(l, "Grey Seer");
  join(l, r, "Doomwheel");
  assert.match(whyNot(l, r, "Warp Lightning Cannon"), /Skryre/);
  assert.equal(whyNot(l, r, "Ratling Guns"), null);
  const e = lead(l, "Warlock Engineer");
  join(l, e, "Doomwheel");
  assert.equal(whyNot(l, e, "Warp Lightning Cannon"), null);
});

test("unique units: one only, no reinforcing, no enhancements", () => {
  const l = start("Skaven", 9000);
  const r = lead(l, "Thanquol on Boneripper");
  assert.match(A.blocked(l, (x) => A.addRegiment(x, unit("Thanquol on Boneripper"))), /unique/);
  assert.deepEqual(A.tablesFor(l, r.units[0]), []);
  assert.match(A.blocked(l, (x) => A.setReinforced(x, r.units[0].key, true)), /reinforced/);
});

test("a Warmaster has to be general", () => {
  const l = start("Skaven", 9000);
  lead(l, "Grey Seer");
  const t = lead(l, "Thanquol on Boneripper");
  assert.equal(l.general, t.units[0].key, "taken on automatically");
  l.general = l.regiments[0].units[0].key;
  has(todos(l), /Warmaster must be your general/);
  l.general = t.units[0].key;
  assert.match(A.blocked(l, (x) => { x.general = x.regiments[0].units[0].key; }, true), /Warmaster/);
  const k = start("Skaven", 9000);
  lead(k, "Grey Seer");
  assert.match(A.blocked(k, (x) => A.addAux(x, unit("Thanquol on Boneripper"))), /must lead/);
});

test("compulsory companions come along and stay put", () => {
  const l = start("Daughters of Khaine");
  const r = lead(l, "Morathi-Khaine");
  assert.deepEqual(r.units.map((u) => A.unitOf(u).n), ["Morathi-Khaine", "The Shadow Queen"]);
  none(l);
  assert.ok(A.isCompanion(l, r.units[1].key));
  assert.match(A.blocked(l, (x) => A.remove(x, r.units[1].key)), /must have/);
  const k = start("Daughters of Khaine");
  lead(k, "Hag Queen");
  assert.match(A.blocked(k, (x) => A.addAux(x, unit("Morathi-Khaine"))), /compulsory|must lead/);
  assert.match(A.blocked(k, (x) => A.addAux(x, unit("The Shadow Queen"))), /only be in/);
});

test("command corps extras need the adjutants and use no place", () => {
  const l = start("Cities of Sigmar", 9000);
  const r = lead(l, "Freeguild Cavalier-Marshal");
  assert.match(whyNot(l, r, "Freeguild Command Corps Whisperblade"), /needs/);
  join(l, r, "Freeguild Command Corps Adjutants");
  for (let i = 0; i < 3; i++) join(l, r, "Freeguild Steelhelms");
  assert.equal(whyNot(l, r, "Freeguild Command Corps Whisperblade"), null);
  join(l, r, "Freeguild Command Corps Whisperblade");
  assert.match(whyNot(l, r, "Freeguild Command Corps Whisperblade"), /One/);
  none(l);
  A.remove(l, r.units.find((u) => /Adjutants/.test(A.unitOf(u).n)).key);
  assert.ok(!r.units.some((u) => /Whisper/.test(A.unitOf(u).n)));
});

test("Scourge of Aqshy and printed warscrolls of a unit don't mix", () => {
  const l = start("Ironjawz", 9000);
  const r = lead(l, "Megaboss");
  join(l, r, "Brutes");
  assert.match(whyNot(l, r, "Scourge of Aqshy: Brutes"), /same warscroll/);
});

test("last season's rules and Legends are left out", () => {
  const l = start("Stormcast Eternals");
  assert.ok(!A.choices(l).units.some((u) => /Scourge of Ghyran/.test(u.n)));
  assert.ok(!A.choices(l).units.some((u) => u.leg));
  assert.ok(A.choices({ ...l, legends: true }).units.some((u) => u.leg));
});

test("one trait and one artefact per army, across every table", () => {
  const l = start("Nighthaunt", 9000);
  const a = lead(l, "Knight of Shrouds"), b = lead(l, "Knight of Shrouds");
  const art = A.choices(l).tables.filter((t) => t.kind === "Artefact of power");
  assert.ok(art.length > 1);
  a.units[0].e.push(art[0].o[0].id);
  none(l);
  for (const t of art) assert.match(A.blocked(l, (x) => x.regiments[1].units[0].e.push(t.o[1].id)), /only have 1 artefact/);
  const trait = A.choices(l).tables.find((t) => t.kind === "Heroic trait");
  assert.equal(A.blocked(l, (x) => x.regiments[1].units[0].e.push(trait.o[0].id)), null);
  const harridans = join(l, b, "Dreadscythe Harridans");
  assert.deepEqual(A.tablesFor(l, harridans).map((t) => t.n), ["Crimes of the Condemned"]);
});

test("Realm-shaking Rampages: many units, never the same one twice", () => {
  const l = start("Sons of Behemat", 9000);
  const a = lead(l, "Warstomper Mega-Gargant").units[0], b = lead(l, "Warstomper Mega-Gargant").units[0];
  give(l, a, "Realm-Shaking Rampages"); give(l, b, "Realm-Shaking Rampages", 1);
  none(l);
  b.e = []; give(l, b, "Realm-Shaking Rampages");
  has(errors(l), /twice/);
});

test("Regiments of Renown: only allied ones, and no enhancements for most", () => {
  const l = start("Slaves to Darkness");
  lead(l, "Chaos Lord");
  const names = A.choices(l).renown.map((r) => r.n);
  assert.ok(names.includes("Nurgle's Gift") && !names.includes("The Blacktalons"));
  A.setRenown(l, D.renown.find((r) => r.n === "Nurgle's Gift").id);
  none(l);
  assert.equal(A.points(l).renown, 180);
  assert.deepEqual(A.tablesFor(l, l.renown.units[0]), []);
  const k = start("Blades of Khorne");
  lead(k, "Slaughterpriest");
  A.setRenown(k, D.renown.find((r) => r.n === "Godmarked Ascendant").id);
  assert.ok(A.tablesFor(k, k.renown.units[0]).length);
  assert.ok(!A.tablesFor(k, k.renown.units[0]).some((t) => t.n === "Sparks of Aqshy"));
  none(k);
  assert.deepEqual(A.choices(start("Barrow Legion")).renown, []);
});

test("one unit for each of another", () => {
  const l = start("Stormcast Eternals", 9000);
  const r = lead(l, "Knight-Draconis");
  join(l, r, "Stormdrake Guard (1 model)");
  assert.match(whyNot(l, r, "Stormdrake Guard (1 model)"), /for each/);
});

test("Armies of Renown: required units, generals and ratios", () => {
  const l = start("Envoys of Tepok", 9000);
  const s = lead(l, "Skink Starpriest");
  has(todos(l), /Include Blessed Tetaxi/);
  lead(l, "Blessed Tetaxi, Prophet of Tepok");
  none(l);
  aux(l, "Kroxigor");
  assert.match(A.blocked(l, (x) => A.addAux(x, unit("Kroxigor"))), /up to 1/);
  l.general = s.units[0].key;
  has(todos(l), /must be your general/);

  const i = start("The Iron March", 9000);
  lead(i, "Cannonade Cogfort");
  assert.match(A.blocked(i, (x) => A.addRegiment(x, unit("Mallus Forgepriest"))), /for each/);
  lead(i, "Conqueror Cogfort");
  assert.equal(A.blocked(i, (x) => A.addRegiment(x, unit("Mallus Forgepriest"))), null);
});

test("Armies of Renown: units that only lead there", () => {
  const l = start("The Clattering Procession", 9000);
  const r = lead(l, "Black Coach (Hero)");
  join(l, r, "Hexwraiths");
  none(l);
  assert.match(A.blocked(l, (x) => A.addRegiment(x, unit("Black Coach (Hero)"))), /only take one/);
  assert.match(A.blocked(l, (x) => A.addAux(x, unit("Black Coach (Hero)"))), /lead/);
  assert.match(A.blocked(l, (x) => A.addAux(x, unit("Scourge of Aqshy: Black Coach"))), /same warscroll/);
});

test("Big Waaagh! needs matching regiments that don't mix", () => {
  const l = start("Big Waaagh!", 9000);
  const r = lead(l, "Megaboss");
  has(todos(l), /as many regiments/);
  lead(l, "Killaboss with Stab-grot");
  none(l);
  assert.ok(whyNot(l, r, "Gutrippaz"));
  const k = lead(l, "Kragnos, the End of Empires");
  has(todos(l), /as many regiments/);
  join(l, k, "Gutrippaz");
  assert.match(whyNot(l, k, "Brutes"), /all Ironjawz or all/);
  lead(l, "Megaboss");
  none(l);
});

test("Wardens of the Chorrileum take one Eidolon", () => {
  const l = start("Wardens of the Chorrileum", 9000);
  lead(l, "Isharann Tidecaster");
  has(todos(l), /Eidolon/);
  lead(l, "Eidolon of Mathlann, Aspect of the Sea");
  none(l);
  for (const n of ["Sea", "Storm"]) assert.ok(A.blocked(l, (x) => A.addRegiment(x, unit(`Eidolon of Mathlann, Aspect of the ${n}`))));
});

test("weapon options follow the unit's size", () => {
  const l = start("Skaven", 9000);
  const r = lead(l, "Warlock Engineer");
  const u = join(l, r, "Stormfiends");
  none(l);
  A.setReinforced(l, u.key, true);
  none(l);
  const g = A.gearFor(l, u)[0];
  u.g[g.id] = { [g.o[0].id]: 1 };
  has(todos(l), /Pick/);
  u.g[g.id] = { [g.o[0].id]: 2, [g.o[1].id]: 1 };
  has(errors(l), /too many/);
});

test("every army can start: some hero leads, and leads legally", () => {
  for (const a of D.armies) {
    const l = A.newList(a.id, 9000);
    const leads = A.choices(l).units.filter(A.isHero).filter((u) => !A.blocked(l, (x) => A.addRegiment(x, u.id)));
    assert.ok(leads.length, `${a.n} has nobody to lead`);
  }
});

test("every named unit and option in the data exists", () => {
  const names = new Set(D.units.map((u) => u.b));
  for (const a of D.armies) for (const b of [...(a.must || []), ...(a.general || [])]) assert.ok(names.has(b), `${a.n}: ${b}`);
  for (const u of D.units) {
    for (const b of [u.per, u.with].filter(Boolean)) assert.ok(names.has(b), `${u.n}: ${b}`);
    for (const o of u.o || []) if (o.w) assert.ok(names.has(o.w), `${u.n}: ${o.w}`);
  }
});

test("random building through allowed changes never breaks a rule", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (const a of D.armies) for (const { id: season } of D.seasons) {
    const l = A.newList(a.id, 2000, undefined, season);
    const pool = A.choices(l).units;
    for (let i = 0; i < 40; i++) {
      const u = pool[rnd(pool.length)], how = rnd(4), which = rnd(99), r = l.regiments[rnd(l.regiments.length || 1)];
      const some = A.everyUnit(l)[rnd(A.everyUnit(l).length || 1)];
      const change = how === 0 && A.isHero(u) ? (x) => A.addRegiment(x, u.id)
        : how === 1 ? (x) => A.addAux(x, u.id)
        : how === 2 && some ? (x) => { const t = A.tablesFor(x, some)[0]; if (t) A.everyUnit(x).find((y) => y.key === some.key).e.push(t.o[which % t.o.length].id); }
        : r && ((x) => A.addMember(x, r.key, u.id));
      if (change && !A.blocked(l, change)) change(l);
    }
    assert.deepEqual(errors(l), [], a.n);
  }
});

// A made-up list, laid out line for line as the official app lays one out.
const EXPORT = `Rats & friends 2000/2000 pts
-----
Grand Alliance Chaos | Skaven | Warpcog Convocation
General's Handbook 2026-27
Auxiliaries: 2 (+20 Points)
Drops: 5
Spell Lore - Lore of Ruin
Manifestation Lore - Manifestations of Doom
Battle Tactics Cards: Blazing Onslaught and Siege of Ashes
-----
General's Regiment
Verminlord Warpseer (320)
• General
• Foulhide
Clanrats (150)
Stormfiends (470)
• Reinforced
• 2 Grinderfists
• 1 Doomflayer Gauntlets
• 1 Shock Gauntlets
• 2 Warpfire Projectors
---
Regiment 1
Arch-Warlock (140)
-----
Regiments of Renown
Lord Skaldior's Chosen (530)
Chaos Lord on Daemonic Mount
Chaos Knights
Chaos Warriors
-----
Auxiliary Units
Clanrats (150)
Clanrats (150)
-----
Faction Terrain
Gnawhole
-----
Created with Warhammer Age of Sigmar: The App
App: v1.36.0 (1) | Data: v466`;
const shape = (s) => s.split(/\nCreated/)[0].replace(/ \(\+?\d+( Points)?\)| - \(\d+\) Points|\d+\/\d+ pts/g, "");

test("the app's export is read, and written back in the same layout", () => {
  const { list: l, notes } = A.parse(EXPORT);
  assert.deepEqual(notes.filter((n) => !/^The text says/.test(n)), []);
  assert.equal(l.name, "Rats & friends");
  assert.equal(l.limit, 2000);
  assert.equal(l.regiments.length, 2);
  assert.equal(l.general, l.regiments[0].units[0].key);
  assert.equal(l.aux.length, 2);
  assert.equal(l.renown.units.length, 3);
  assert.equal(l.cards.length, 2);
  const fiends = l.regiments[0].units[2];
  assert.ok(fiends.x2);
  assert.deepEqual(Object.values(fiends.g).map((g) => Object.values(g)), [[2], [1, 1], [2]]);
  assert.equal(shape(A.text(l)), shape(EXPORT));
});

test("the older and phone layouts are read too", () => {
  const want = A.text(A.parse(EXPORT).list);
  const same = (s) => assert.equal(A.text(A.parse(s).list), want);
  same(EXPORT.replace(/\n/g, "\r\n"));
  same(EXPORT.replace(/^• (\d) /gm, "• $1x "));
  same(EXPORT.replace(/•/g, "*"));
  same(EXPORT.replace(/'/g, "’"));
  same(EXPORT.replace(/^-+$/gm, "").replace("Grand Alliance Chaos | Skaven | Warpcog Convocation", "Skaven\nWarpcog Convocation").replace("Cards: Blazing Onslaught and", "Cards: Blazing Onslaught,"));
});

test("import says what it couldn't read, and keeps the rest", () => {
  const { list, notes } = A.parse(EXPORT.replace("Arch-Warlock (140)", "Arch-Warlock (140)\nRat King (90)\n• Big Hat").replace("2026-27", "2030-31").replace("• Foulhide", "• Shiny Hat"));
  has(notes, /Couldn't find "Rat King"/);
  has(notes, /Couldn't find "Shiny Hat" for Verminlord Warpseer/);
  has(notes, /2030-31/);
  assert.equal(list.regiments[1].units.length, 1);
  for (const s of ["", "hello", "{}", "A | B\nRegiment 1\nClanrats"]) assert.ok(A.parse(s).error, s);
});

test("every unit, option, lore and Regiment of Renown survives export and import", () => {
  for (const a of D.armies) for (const { id: season } of D.seasons) {
    const l = A.newList(a.id, 2000, true, season), c = A.choices(l);
    l.name = "1/2 and | half";
    for (const u of c.units) if (A.isHero(u)) A.addRegiment(l, u.id); else A.addAux(l, u.id);
    for (const u of A.everyUnit(l)) {
      if (!A.unitOf(u).one) A.setReinforced(l, u.key, true);
      for (const g of A.gearFor(l, u)) u.g[g.id] = { [g.o.at(-1).id]: A.gearMax(g, u) };
      for (const t of new Map(A.tablesFor(l, u).map((t) => [t.type, t])).values()) u.e.push(t.o.at(-1).id);
    }
    for (const f of [...c.renown, null]) {
      if (f) A.setRenown(l, f.id); else A.setRenown(l, null);
      const i = f ? c.renown.indexOf(f) : 0, at = (x) => x[i % x.length]?.id || null;
      l.formation = at(c.formations); l.terrain = at(c.terrain); l.cards = c.cards.length ? [at(c.cards), c.cards[(i + 1) % c.cards.length].id] : [];
      for (const k in l.lores) l.lores[k] = at(c[k]);
      const text = A.text(l), back = A.parse(text);
      assert.deepEqual(back.notes, [], `${a.n}, ${f?.n}`);
      assert.equal(A.text(back.list), text);
    }
  }
});

test("each season has its own rules and options", () => {
  const list = (season) => A.newList(army("Skaven"), 2000, undefined, season);
  const names = (l, k) => A.choices(l)[k].map((r) => r.n);
  const [l24, l25, l26] = ["2024-25", "2025-26", "2026-27"].map(list);
  const seasonal = (l, which) => names(l, "units").some((n) => n.startsWith(`Scourge of ${which}`));
  assert.deepEqual([l24, l25, l26].map((l) => [seasonal(l, "Ghyran"), seasonal(l, "Aqshy")]), [[false, false], [true, false], [false, true]]);
  assert.deepEqual([l24, l25, l26].map((l) => A.choices(l).cards.length), [0, 6, 7]);
  for (const l of [l24, l25, l26]) for (let i = 0; i < 3; i++) aux(l, "Clanrats");
  assert.deepEqual([l24, l25, l26].map((l) => A.points(l).surcharge), [0, 60, 60]);
  // Only units and Regiments of Renown cost points in 2024-25.
  for (const a of D.armies) {
    const c = A.choices(A.newList(a.id, 2000, true, "2024-25"));
    for (const o of [...c.formations, ...c.terrain, ...c.spell, ...c.prayer, ...c.manifestation, ...c.tables.flatMap((t) => t.o)]) assert.ok(!o.p, `${a.n}: ${o.n}`);
  }
});

test("changing season drops picks it doesn't have and flags its units", () => {
  const l = A.newList(army("Skaven"), 2000, undefined, "2025-26");
  lead(l, "Scourge of Ghyran Grey Seer on Screaming Bell");
  l.cards = A.choices(l).cards.slice(0, 2).map((c) => c.id);
  none(l);
  A.setSeason(l, "2026-27");
  assert.deepEqual(l.cards, []);
  has(errors(l), /isn't in the 2026-27 season/);
  // Lists from before there was a choice.
  delete l.season;
  assert.equal(A.seasonOf(l).id, "2026-27");
});

test("import picks up the season", () => {
  const { list, notes } = A.parse(`2000/2000 pts
Grand Alliance Chaos | Skaven
General's Handbook 2025-26
Battle Tactics Cards: Intercept and Recover and Master The Paths
-----
General's Regiment
Scourge of Ghyran Grey Seer on Screaming Bell (1)
• General`);
  assert.equal(list.season, "2025-26");
  assert.equal(list.cards.length, 2);
  assert.equal(notes.length, 1);
  has(notes, /only the latest points/);
});

test("index.html links the current version of every file", async () => {
  const { page, stamp } = await import("./scripts/stamp.mjs");
  assert.equal(page(), stamp(page()), "run node scripts/stamp.mjs");
});

// ---------- Public lists ----------

await import("./config.js");
await import("./cloud.js");
const C = globalThis.AOS_CLOUD;
const finishedList = () => {
  const l = start("Stormcast Eternals");
  const r = lead(l, "Lord-Imperatant");
  A.setReinforced(l, join(l, r, "Liberators").key, true);
  aux(l, "Liberators");
  give(l, r.units[0], A.choices(l).tables.find((t) => A.tablesFor(l, r.units[0]).includes(t)).n);
  l.name = "Thunder & Lightning"; l.tags = ["Friendly"];
  return l;
};
const keyless = (l) => JSON.parse(JSON.stringify(A.text(l)));

test("cleaning a public list keeps all of it", () => {
  const l = finishedList(), c = A.clean(JSON.parse(JSON.stringify(l)));
  assert.equal(keyless(c), keyless(l));
  assert.deepEqual(c.tags, l.tags);
  assert.equal(A.points(c).total, A.points(l).total);
  assert.ok(A.finished(c));
});

test("cleaning a public list takes nothing it doesn't know", () => {
  const bad = '"><img src=x onerror=alert(1)>', l = finishedList();
  l.regiments[0].key = l.regiments[0].units[0].key = l.general = bad;
  l.formation = l.terrain = l.lores.spell = bad; l.cards = [bad]; l.tags = [bad]; l.extra = bad; l.limit = bad;
  l.regiments[0].units[0].g = { [bad]: { [bad]: 1 } }; l.regiments[0].units[0].e = [bad];
  const c = A.clean(l);
  assert.ok(c && !JSON.stringify(c).includes("onerror"));
  assert.equal(c.general, c.regiments[0].units[0].key);
  for (const x of [null, 1, {}, { ...l, army: bad }, { ...l, season: bad }, { ...l, regiments: 3 }, { ...l, aux: [{ id: bad }] }, { ...l, renown: { id: bad } }]) assert.equal(A.clean(x), null);
});

test("every unit can be searched for by a name people would type", () => {
  const names = A.searchable();
  for (const n of ["Liberators", "Big Drogg Fort-Kicka", "Gatebreaker Mega-Gargant"]) assert.ok(names.includes(n), n);
  assert.ok(!names.some((n) => /^Scourge of|\(Hero\)/.test(n)), "one name for every version of a unit");
  assert.equal(A.slug("Dúrthu’s Wrath-Blade"), "durthus wrath blade");
});

test("the newest version of a list wins, and making it private always sticks", () => {
  const mine = { id: "x", t: 5, list: 1, pub: true, pubT: 1, live: true, dirty: true };
  const theirs = { id: "x", t: 3, list: 2, pub: true, pubT: 1, live: true };
  const draft = C.merge(mine, theirs), old = C.merge(mine, { ...theirs, t: 9 });
  assert.deepEqual([draft.list, draft.base, draft.dirty], [1, 2, true]);
  assert.deepEqual([old.list, old.dirty, old.send], [2, false, false]);
  const off = C.merge(mine, { ...theirs, pub: false, pubT: 4, live: false });
  assert.deepEqual([off.list, off.dirty, off.pub, off.live], [1, true, false, false], "a draft here keeps, but doesn't republish");
  const hid = C.merge({ ...mine, t: 2, dirty: false, send: true, pub: false, pubT: 8 }, theirs);
  assert.deepEqual([hid.list, hid.pub, hid.live, hid.send], [2, false, false, true], "hidden here, edited there");
  const gone = C.merge({ id: "x", t: 9, gone: true, pub: true, pubT: 1, send: true }, theirs);
  assert.deepEqual([gone.gone, gone.send], [true, true]);
  assert.equal(C.merge(undefined, theirs), theirs);
});

test("the database files match the page", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  const file = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  const { sql } = await import("./scripts/build-names.mjs");
  assert.equal(file("database/names.sql"), sql, "run node scripts/build-names.mjs");
  assert.match(file("database/001-setup.sql"), new RegExp(`daily_limit constant int := ${C.DAILY};`));
  assert.ok(existsSync(new URL(file("cloud.js").match(/LIBRARY = "(.+?)"/)[1], import.meta.url)));
});

test("a list made before the newest points update is flagged until it changes", () => {
  const l = finishedList(), newest = D.points.at(-1);
  A.stamp(l);
  assert.deepEqual([l.on, l.paid, A.outdated(l)], [newest.date, A.points(l).total, null]);
  Object.assign(l, { dated: "2026-10-03", on: "2026-09-23", paid: 190 });
  assert.deepEqual(A.outdated(l), { update: newest, was: 190, now: A.points(l).total });
  assert.deepEqual(A.outdated(A.clean(JSON.parse(JSON.stringify(l)))), A.outdated(l), "kept in a public list");
  assert.equal(A.clean({ ...l, on: "<b>" }).on, undefined);
  const renamed = structuredClone(l); renamed.name = "x"; renamed.tags = ["Doubles"];
  assert.ok(A.sameBuild(l, renamed));
  aux(renamed, "Liberators");
  assert.ok(!A.sameBuild(l, renamed));
  const old = finishedList();
  A.stampOld(old, Date.parse("2026-10-03T12:00:00Z"));
  assert.deepEqual([old.on, A.outdated(old).was], ["2026-09-23", null]);
});

test("an update that changed one army only flags that army", () => {
  const l = finishedList(); A.stamp(l);
  const other = { date: "2099-01-01", n: "Battletome", a: [army("Skaven")] };
  D.points.push(other);
  try { assert.equal(A.outdated(l), null); other.a = [l.army]; assert.equal(A.outdated(l).update, other); } finally { D.points.pop(); }
});
