// The list-building rules: each season's Army Composition plus each army's own limits.
// No page code here, so the tests can run it in Node. Needs data.js first.
//
// A list looks like this (units always carry a unique `key`):
//   { army, season, limit, legends, formation, general, terrain, lores: {spell, prayer, manifestation},
//     regiments: [{ key, units: [leader, ...] }], aux: [unit],
//     renown: { id, units: [unit] }, cards: [id], stages: [text, text, text],
//     dated, on, paid: see "Which points a list was made on" }
//   unit: { key, id, x2: reinforced, e: [enhancement ids], g: { gearGroupId: { optionId: count } } }
(() => {
  const D = globalThis.AOS_DATA;
  const index = (l) => new Map(l.map((r) => [r.id, r]));
  const armies = index(D.armies), units = index(D.units), renown = index(D.renown);
  const armyId = (n) => D.armies.find((a) => a.n === n)?.id;
  const IRONJAWZ = armyId("Ironjawz"), KRULEBOYZ = armyId("Kruleboyz"), SERAPHON = armyId("Seraphon");
  const MAX_REGIMENTS = 5;
  // Lists saved before there was a choice of season were for this one.
  const FIRST = "2026-27", latest = D.seasons.at(-1);
  const seasonOf = (list) => D.seasons.find((s) => s.id === (list.season || FIRST)) || latest;
  const inSeason = (r, s) => !r.s || r.s.includes(s.id);
  const GODLINGS = ["Dexcessa, the Talon of Slaanesh", "Synessa, the Voice of Slaanesh"];

  const has = (l, v) => !!l && l.includes(v);
  const count = (l, f) => l.filter(f).length;
  const unitOf = (u) => units.get(u.id) || renownUnit(u.id);
  const renownUnits = new Map(D.renown.flatMap((r) => r.u.map((u) => [u.id, u])));
  const renownUnit = (id) => renownUnits.get(id);
  const isHero = (d) => has(d.k, "Hero");
  // Printed and seasonal versions, and "can lead" versions, are one unit type.
  const family = (d) => d.b.replace(/ \(Hero\)$/, "");
  const compulsory = (d) => (d.o || []).filter((o) => o.q === "one");

  const inArmy = (d, list) => has(d.f, list.army) && (!d.leg || list.legends) && inSeason(d, seasonOf(list));
  const isWarmaster = (d, army) => has(d.k, "Warmaster") || has(army.warmasters, d.n);

  const fielded = (list) => [...list.regiments.flatMap((r) => r.units), ...list.aux];
  const everyUnit = (list) => [...fielded(list), ...(list.renown?.units || [])];

  // ---------- What an army can pick from ----------

  const open = (l, list) => (l || []).filter((r) => !r.leg || list.legends);
  // An army's options in one season. Only units and Regiments of Renown cost points
  // in 2024-25, so the rest lose their price there.
  const views = new Map();
  function view(army, season) {
    const id = `${army} ${season.id}`, a = armies.get(army);
    const price = (r) => (season.free ? { ...r, p: undefined } : r);
    const now = (l) => (l || []).filter((r) => inSeason(r, season));
    const table = (t, universal) => ({ ...t, universal, o: t.o.map(price) });
    if (!views.has(id)) views.set(id, {
      formations: now(a.formations).map(price),
      terrain: now(a.terrain).map(price),
      tables: [...now(a.tables).map((t) => table(t, false)), ...now(D.tables).map((t) => table(t, true))],
      lores: [...now(a.lores), ...now(D.lores)].map(price),
      cards: now(D.cards),
      renown: now(D.renown).filter((r) => has(r.f, army))
    });
    return views.get(id);
  }
  function choices(list) {
    const a = view(list.army, seasonOf(list)), { lores } = a;
    return {
      formations: open(a.formations, list),
      terrain: open(a.terrain, list),
      spell: lores.filter((l) => l.kind === "spell"),
      prayer: lores.filter((l) => l.kind === "prayer"),
      manifestation: lores.filter((l) => l.kind === "manifestation"),
      tables: open(a.tables, list),
      cards: a.cards,
      renown: open(a.renown, list),
      units: D.units.filter((u) => inArmy(u, list))
    };
  }

  function canTake(table, d, universalOk = true) {
    if (has(d.k, "Unique") || (!universalOk && table.universal)) return false;
    if (table.x?.some((k) => has(d.k, k))) return false;
    if (table.w) return table.w.includes(d.b);
    return !table.k?.length || table.k.some((k) => has(d.k, k));
  }
  const inRenown = (list, u) => !!list.renown?.units.some((x) => x.key === u.key);
  const tablesFor = (list, u) => {
    const ally = inRenown(list, u);
    if (ally && !renown.get(list.renown.id).joins) return [];
    return choices(list).tables.filter((t) => canTake(t, unitOf(u), !ally));
  };
  const gearFor = (list, u) => (unitOf(u).g || []).filter((g) => !g.marks || (armies.get(list.army).marks && !inRenown(list, u)));
  const gearMax = (g, u) => (u.x2 && g.maxR) || g.max;

  // ---------- Points ----------

  const unitPoints = (u) => (unitOf(u).p || 0) * (u.x2 ? 2 : 1);
  const surcharge = (list, n = list.aux.length) => (n ? ((seasonOf(list).surcharge || 0) * n * (n - 1)) / 2 : 0);
  const enhancementPoints = (list, u) => {
    const all = choices(list).tables.flatMap((t) => t.o);
    return (u.e || []).reduce((n, id) => n + (all.find((o) => o.id === id)?.p || 0), 0);
  };
  function points(list) {
    const c = choices(list);
    const p = (l, id) => l.find((r) => r.id === id)?.p || 0;
    const extras = new Map(c.tables.flatMap((t) => t.o).map((o) => [o.id, o.p || 0]));
    const r = list.renown && renown.get(list.renown.id);
    const parts = {
      units: fielded(list).reduce((n, u) => n + unitPoints(u), 0),
      surcharge: surcharge(list),
      renown: r ? r.p + list.renown.units.reduce((n, u) => n + (r.u.find((x) => x.id === u.id)?.p || 0), 0) : 0,
      enhancements: everyUnit(list).flatMap((u) => u.e || []).reduce((n, id) => n + (extras.get(id) || 0), 0),
      formation: p(c.formations, list.formation),
      terrain: p(c.terrain, list.terrain),
      lores: ["spell", "prayer", "manifestation"].reduce((n, k) => n + p(c[k], list.lores[k]), 0)
    };
    return { ...parts, total: Object.values(parts).reduce((a, b) => a + b, 0) };
  }

  // ---------- Regiments ----------

  function optionTakes(o, d, list) {
    if ((o.rf && o.rf !== list.army) || !inSeason(o, seasonOf(list))) return false;
    if (o.f && !has(d.f, o.f)) return false;
    if (o.w && o.w !== d.b) return false;
    return !o.k?.some((k) => !has(d.k, k)) && !o.x?.some((k) => has(d.k, k));
  }

  // Which members can't be placed. Each "0-1" option holds one unit, so a unit
  // that fits several may have to move over to make room for another.
  function misfits(leader, members, list) {
    const options = leader.o || [];
    const holder = new Map();
    const place = (m, tried) => options.some((o, i) => {
      if (tried.has(i) || !optionTakes(o, unitOf(m), list)) return false;
      if (o.q === "any") return true;
      tried.add(i);
      if (holder.has(i) && !place(holder.get(i), tried)) return false;
      holder.set(i, m);
      return true;
    });
    return members.filter((m) => !place(m, new Set()));
  }
  const places = (list, r) => (list.general === r.units[0]?.key ? 4 : 3);
  const usesPlace = (u) => !unitOf(u).host;

  const matches = (rule, d) => (!rule.f || rule.f.every((f) => has(d.f, f))) && (!rule.k || rule.k.every((k) => has(d.k, k))) && (!rule.w || rule.w.includes(d.b));
  const describe = (rule) => rule.w ? rule.w.join(" or ") : [...(rule.f || []).map((f) => armies.get(f).n), ...(rule.k || [])].join(" ");

  // ---------- Checking a list ----------

  // Everything wrong with a list. "error": breaks a rule. "todo": not finished yet.
  // "warn": over the points limit, which is allowed while building but isn't legal.
  // `n` is how badly, so that blocked() can tell if a change makes it worse.
  function check(list) {
    const army = armies.get(list.army), season = seasonOf(list), cardLimit = season.cards || 0;
    const out = [];
    const add = (level, id, msg, at, n = 1) => out.push({ level, id, msg, at, n });
    const error = (...a) => add("error", ...a), todo = (...a) => add("todo", ...a);
    const all = fielded(list);
    const defs = all.map(unitOf);
    const c = choices(list);

    // Points (1.2)
    const spent = points(list).total;
    if (spent > list.limit) add("warn", "points", `${spent - list.limit} points over the ${list.limit} limit`, null, spent - list.limit);
    for (const u of all) if (unitPoints(u) > list.limit / 2) error(`half:${u.key}`, `${unitOf(u).n} costs more than half the points limit`, u.key);
    const r = list.renown && renown.get(list.renown.id);
    if (r && list.renown.units.length === 1 && r.u.length === 1 && r.p > list.limit / 2) error("half:renown", `${r.n} costs more than half the points limit`);

    // Regiments (3.1)
    if (!list.regiments.length) todo("regiments", "Add a regiment");
    if (list.regiments.length > MAX_REGIMENTS) error("regiments", `No more than ${MAX_REGIMENTS} regiments`, null, list.regiments.length);
    for (const g of list.regiments) {
      const [lead, ...members] = g.units;
      const L = unitOf(lead);
      if (!isHero(L)) error(`leader:${g.key}`, `${L.n} can't lead a regiment`, lead.key);
      const used = count(members, usesPlace), room = places(list, g);
      if (used > room) error(`size:${g.key}`, `${L.n}'s regiment has room for ${room} units`, lead.key, used - room);
      for (const o of compulsory(L)) if (!members.some((m) => unitOf(m).b === o.w)) error(`needs:${lead.key}:${o.w}`, `${L.n} must have ${o.w} in their regiment`, lead.key);
      const joining = members.filter(usesPlace);
      const out = new Set(misfits(L, joining, list));
      for (const m of joining) {
        const d = unitOf(m);
        if (d.lead) error(`join:${m.key}`, `${d.n} has to lead its own regiment`, m.key);
        else if (out.has(m)) error(`join:${m.key}`, joining.some((x) => x !== m) && !misfits(L, [m], list).length ? `${L.n}'s one place for ${d.n} is taken` : `${d.n} can't join ${L.n}'s regiment`, m.key);
        if (compulsory(d).length) error(`lead:${m.key}`, `${d.n} has to lead a regiment to bring ${compulsory(d).map((o) => o.w).join(" and ")}`, m.key);
      }
      for (const m of members.filter((m) => !usesPlace(m))) {
        const d = unitOf(m);
        if (!members.some((x) => unitOf(x).b === d.host)) error(`host:${m.key}`, `${d.n} needs ${d.host} in the same regiment`, m.key);
        if (count(members, (x) => unitOf(x).b === d.b) > 1) error(`host2:${g.key}:${d.b}`, `One ${d.n} per regiment`, m.key, count(members, (x) => unitOf(x).b === d.b));
      }
      if (!has(L.k, "Skryre")) for (const k of ["War Machine", "Weapon Team"]) {
        const n = count(members, (m) => has(unitOf(m).k, "Skryre") && has(unitOf(m).k, k));
        if (n > 1) error(`skryre:${g.key}:${k}`, `Only a Skryre hero can lead more than one Skryre ${k.toLowerCase()}`, lead.key, n);
      }
    }

    // The general (3.2)
    const general = list.regiments.find((g) => g.units[0].key === list.general)?.units[0];
    if (list.regiments.length && !general) todo("general", "Pick a general");
    const warmasters = all.filter((u) => isWarmaster(unitOf(u), army));
    if (general && warmasters.length && !warmasters.includes(general)) todo("warmaster", `A Warmaster must be your general: ${[...new Set(warmasters.map((u) => unitOf(u).n))].join(" or ")}`, general.key);
    if (warmasters.length && !warmasters.some((w) => list.regiments.some((g) => g.units[0] === w))) error("warmaster-leads", `${unitOf(warmasters[0]).n} is a Warmaster, so must lead a regiment`, warmasters[0].key);

    // Every unit
    for (const u of all) {
      const d = unitOf(u);
      if (!inArmy(d, list)) error(`army:${u.key}`, has(d.f, list.army) ? `${d.n} ${inSeason(d, season) ? "is a Warhammer Legends unit" : `isn't in the ${season.id} season`}` : `${d.n} can't be in ${army.n}`, u.key);
      if (u.x2 && d.one) error(`x2:${u.key}`, `${d.n} can't be reinforced`, u.key);
      if (d.with && !list.regiments.some((g) => g.units.slice(1).includes(u) && unitOf(g.units[0]).b === d.with)) error(`with:${u.key}`, `${d.n} can only be in ${d.with}'s regiment`, u.key);
    }
    for (const u of list.aux) {
      const d = unitOf(u);
      if (compulsory(d).length) error(`aux:${u.key}`, `${d.n} has compulsory regiment options, so can't be auxiliary`, u.key);
      else if (d.lead) error(`aux:${u.key}`, `${d.n} has to lead a regiment`, u.key);
      else if (d.host) error(`aux:${u.key}`, `${d.n} needs ${d.host} in the same regiment`, u.key);
    }

    // Limits on how many of a unit
    const allDefs = everyUnit(list).map(unitOf);
    for (const b of new Set(allDefs.filter((d) => has(d.k, "Unique")).map((d) => d.b))) {
      const n = count(allDefs, (d) => d.b === b);
      if (n > 1) error(`unique:${b}`, `${b} is unique, so you can only take one`, null, n);
    }
    for (const f of new Set(defs.map(family))) {
      const versions = new Set(defs.filter((d) => family(d) === f).map((d) => d.n.replace(/ \(Hero\)$/, "")));
      if (versions.size > 1) error(`version:${f}`, `Every ${f} must use the same warscroll, printed or seasonal`, null, versions.size);
    }
    for (const d of new Set(defs.filter((d) => d.per))) {
      const n = count(defs, (x) => x === d), cap = count(defs, (x) => x.b === d.per);
      if (n > cap) error(`per:${d.n}`, `You can take one ${d.n} for each ${d.per}`, null, n - cap);
    }
    for (const name of army.solo || []) {
      const n = count(defs, (d) => d.n === name);
      if (n > 1) error(`solo:${name}`, `You can only take one ${name}`, null, n);
    }
    for (const names of army.oneOf || []) {
      const got = names.filter((n) => defs.some((d) => d.n === n));
      if (got.length > 1) error(`oneof:${names}`, `You can't take both ${got.join(" and ")}`, null, got.length);
    }
    for (const [i, x] of (army.ratios || []).entries()) {
      const n = count(defs, (d) => matches(x.of, d)), cap = x.per ? x.n * count(defs, (d) => matches(x.per, d)) : x.n;
      if (n > cap) error(`ratio:${i}`, x.per ? `You can take ${x.n} ${describe(x.of)} for each ${describe(x.per)}` : `You can take up to ${x.n} ${describe(x.of)}`, null, n - cap);
    }

    // Armies of Renown: who must be there, and who must be general
    const either = army.n === "Wardens of the Chorrileum";
    const missing = (army.must || []).filter((b) => !defs.some((d) => d.b === b));
    if (either && missing.length === army.must.length) todo("must", `Include ${army.must.join(" or ")}`);
    if (either && count(defs, (d) => army.must.includes(d.b)) > 1) error("must2", "You can only take one Eidolon of Mathlann", null, count(defs, (d) => army.must.includes(d.b)));
    if (!either) for (const b of missing) todo(`must:${b}`, `Include ${b}`);
    for (const b of army.general || []) if (defs.some((d) => d.b === b) && (!general || unitOf(general).b !== b)) {
      if (!list.regiments.some((g) => unitOf(g.units[0]).b === b)) error(`lead:${b}`, `${b} must be your general, so must lead a regiment`);
      else if (general) todo("must-general", `${b} must be your general`);
    }
    if (army.n === "Big Waaagh!") bigWaaagh(list, error, todo);
    if (army.n === "Court of the Godlings") for (const g of list.regiments)
      if (GODLINGS.every((b) => g.units.some((u) => unitOf(u).b === b))) error(`godlings:${g.key}`, "Dexcessa and Synessa can't be in the same regiment", g.units[0].key);

    // Enhancements (4.1)
    const taken = new Map();
    for (const u of everyUnit(list)) {
      const mine = tablesFor(list, u), types = new Map();
      for (const id of u.e || []) {
        const t = c.tables.find((t) => t.o.some((o) => o.id === id));
        if (!t || !mine.includes(t)) { error(`enh:${u.key}:${id}`, `${unitOf(u).n} can't have that enhancement`, u.key); continue; }
        const name = t.kind || t.n;
        types.set(t.type, (types.get(t.type) || 0) + 1);
        if (types.get(t.type) > 1) error(`enh2:${u.key}:${t.type}`, `${unitOf(u).n} has more than one ${name.toLowerCase()}`, u.key, types.get(t.type));
        const got = taken.get(t.type) || taken.set(t.type, { max: t.max, name, ids: [] }).get(t.type);
        got.ids.push(id);
      }
    }
    for (const [type, t] of taken) {
      if (t.ids.length > t.max) error(`table:${type}`, `Your army can only have ${t.max} ${t.name.toLowerCase()}`, null, t.ids.length);
      if (new Set(t.ids).size < t.ids.length) error(`twice:${type}`, `You can't take the same ${t.name.toLowerCase()} twice`, null, t.ids.length - new Set(t.ids).size);
    }

    // Weapon and other unit options
    for (const u of everyUnit(list)) for (const [gid, picks] of Object.entries(u.g || {})) {
      const g = gearFor(list, u).find((g) => g.id === gid);
      const n = Object.values(picks).reduce((a, b) => a + b, 0);
      if (!g) { if (n) error(`gear:${u.key}:${gid}`, `${unitOf(u).n} can't take that option`, u.key); }
      else if (n > gearMax(g, u)) error(`gear:${u.key}:${gid}`, `${unitOf(u).n} has too many ${g.o.map((o) => o.n).join(" or ")}`, u.key, n);
    }
    for (const u of everyUnit(list)) for (const g of gearFor(list, u)) {
      const n = Object.values(u.g?.[g.id] || {}).reduce((a, b) => a + b, 0);
      if (g.must && n < gearMax(g, u)) todo(`arm:${u.key}:${g.id}`, `Pick ${g.o.map((o) => o.n).join(" or ")} for ${unitOf(u).n}`, u.key);
    }

    // Regiment of Renown (3.5), formation, terrain, lores and cards
    if (r) {
      if (!c.renown.includes(r)) error("renown", inSeason(r, season) ? `${r.n} can't join ${army.n}` : `${r.n} isn't in the ${season.id} season`);
      for (const x of r.u) {
        const n = count(list.renown.units, (u) => u.id === x.id);
        if (n < (x.min || 0) || n > (x.max ?? 1)) error(`renown:${x.id}`, `${r.n} has the wrong number of ${x.n}`, null, n);
      }
      if (!list.renown.units.length) todo("renown-empty", `Pick at least one unit for ${r.n}`);
    }
    const known = (id, l, what) => id && !l.some((x) => x.id === id) && error(`pick:${what}`, `That ${what} isn't available to ${army.n}`);
    known(list.formation, c.formations, "battle formation");
    known(list.terrain, c.terrain, "terrain feature");
    for (const k of ["spell", "prayer", "manifestation"]) known(list.lores[k], c[k], `${k} lore`);
    for (const id of list.cards) known(id, c.cards, "battle tactics card");
    if (list.cards.length > cardLimit) error("cards", `You can only take ${cardLimit} battle tactics cards`, null, list.cards.length);
    if (new Set(list.cards).size < list.cards.length) error("cards2", "Your battle tactics cards must be different");
    if (list.army === SERAPHON && count(list.stages || [], (s) => s.trim()) < 3) todo("stages", "Write down 3 stages of the Great Plan");
    return out;
  }

  // Ironjawz and Kruleboyz heroes lead equal numbers of regiments and don't mix
  // units. Kragnos can lead for either side.
  function bigWaaagh(list, error, todo) {
    const sides = (d) => [IRONJAWZ, KRULEBOYZ].filter((f) => has(d.f, f));
    const led = { [IRONJAWZ]: 0, [KRULEBOYZ]: 0 };
    let wild = 0;
    for (const g of list.regiments) {
      const both = g.units.map((u) => sides(unitOf(u)));
      const left = both.reduce((a, b) => a.filter((f) => b.includes(f)));
      if (!left.length) error(`mixed:${g.key}`, "A Big Waaagh! regiment is all Ironjawz or all Kruleboyz", g.units[0].key);
      else if (left.length === 2) wild++;
      else led[left[0]]++;
    }
    const gap = Math.abs(led[IRONJAWZ] - led[KRULEBOYZ]);
    if (gap > wild || (gap + wild) % 2) todo("waaagh", "Lead as many regiments with Ironjawz heroes as with Kruleboyz heroes");
  }

  // Useful to know, but the list is legal without it.
  function hints(list) {
    const cardLimit = seasonOf(list).cards || 0, c = choices(list), out = [], left = list.limit - points(list).total;
    if (c.formations.length && !list.formation) out.push("No battle formation picked");
    if (list.cards.length < cardLimit) out.push(`${list.cards.length} of ${cardLimit} battle tactics cards picked`);
    if (left >= 50 && list.regiments.length) out.push("50 or more points unspent gives you 1 extra command point in the first battle round");
    return out;
  }

  // Why a change isn't allowed, or null if it is. Only what the change makes
  // worse counts, so a list with a problem can still be worked on.
  // `strict` also refuses a change that leaves something new to do.
  function blocked(list, change, strict) {
    const before = new Map(check(list).filter((i) => i.level === "error" || (strict && i.level === "todo")).map((i) => [i.id, i.n]));
    const next = structuredClone(list);
    change(next);
    const worse = check(next).filter((i) => (i.level === "error" || (strict && i.level === "todo")) && i.n > (before.get(i.id) || 0));
    return worse[0]?.msg || null;
  }

  // ---------- Changing a list ----------

  let last = 0;
  const key = () => `${Date.now().toString(36)}${(last++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  // Starts with the first of any options the unit has to choose between.
  function newUnit(list, id) {
    const u = { key: key(), id, x2: false, e: [], g: {} };
    for (const g of gearFor(list, u)) if (g.must) u.g[g.id] = { [g.o[0].id]: gearMax(g, u) };
    return u;
  }
  const newList = (army, limit = 2000, legends = !!armies.get(army).leg, season = latest.id) => ({
    army, season, limit, legends, name: "", formation: null, general: null, terrain: null,
    lores: { spell: null, prayer: null, manifestation: null }, regiments: [], aux: [], renown: null, cards: [], stages: ["", "", ""]
  });
  // Drops the picks the new season doesn't have. Units stay, and check() points out
  // any that aren't legal in it.
  function setSeason(list, id) {
    list.season = id;
    const c = choices(list), keep = (l, x) => (l.some((r) => r.id === x) ? x : null);
    list.formation = keep(c.formations, list.formation);
    list.terrain = keep(c.terrain, list.terrain);
    for (const k in list.lores) list.lores[k] = keep(c[k], list.lores[k]);
    list.cards = list.cards.filter((x) => keep(c.cards, x));
    for (const u of everyUnit(list)) u.e = u.e.filter((e) => tablesFor(list, u).some((t) => t.o.some((o) => o.id === e)));
  }
  function addRegiment(list, id) {
    const lead = newUnit(list, id), d = units.get(id);
    const companions = compulsory(d).map((o) => newUnit(list, D.units.find((u) => u.b === o.w && inArmy(u, list)).id));
    list.regiments.push({ key: key(), units: [lead, ...companions] });
    const now = unitOf(list.regiments.map((g) => g.units[0]).find((u) => u.key === list.general) || lead);
    const army = armies.get(list.army);
    const rank = (x) => (has(army.general, x.b) ? 2 : isWarmaster(x, army) ? 1 : 0);
    if (!list.general || rank(d) > rank(now)) list.general = lead.key;
  }
  const addMember = (list, regimentKey, id) => list.regiments.find((g) => g.key === regimentKey).units.push(newUnit(list, id));
  const addAux = (list, id) => list.aux.push(newUnit(list, id));
  function setRenown(list, id) {
    const r = id && renown.get(id);
    list.renown = r ? { id, units: [] } : null;
    if (r) for (const x of r.u) for (let i = 0; i < (x.min || 0); i++) list.renown.units.push(newUnit(list, x.id));
  }
  function setReinforced(list, unitKey, x2) {
    const u = everyUnit(list).find((u) => u.key === unitKey);
    const was = new Map(gearFor(list, u).map((g) => [g.id, gearMax(g, u)]));
    u.x2 = x2;
    for (const g of gearFor(list, u)) {
      const picks = u.g[g.id], max = gearMax(g, u);
      if (!picks || was.get(g.id) === max) continue;
      const scale = max / was.get(g.id);
      for (const id in picks) picks[id] = Math.floor(picks[id] * scale);
      let spare = g.must ? max - Object.values(picks).reduce((a, b) => a + b, 0) : 0;
      if (spare > 0) picks[g.o[0].id] = (picks[g.o[0].id] || 0) + spare;
    }
  }
  function remove(list, unitKey) {
    const g = list.regiments.find((g) => g.units.some((u) => u.key === unitKey));
    if (g?.units[0].key === unitKey) {
      list.regiments = list.regiments.filter((x) => x !== g);
      if (list.general === unitKey) list.general = null;
      if (!list.general && list.regiments.length) {
        const army = armies.get(list.army), leads = list.regiments.map((x) => x.units[0]);
        list.general = (leads.find((u) => has(army.general, unitOf(u).b)) || leads.find((u) => isWarmaster(unitOf(u), army)) || leads[0]).key;
      }
    } else if (g) {
      const gone = unitOf(g.units.find((u) => u.key === unitKey));
      g.units = g.units.filter((u) => u.key !== unitKey && unitOf(u).host !== gone.b);
    }
    list.aux = list.aux.filter((u) => u.key !== unitKey);
    if (list.renown) list.renown.units = list.renown.units.filter((u) => u.key !== unitKey);
  }
  const isCompanion = (list, unitKey) => list.regiments.some((g) => g.units.some((u, i) => i && u.key === unitKey && compulsory(unitOf(g.units[0])).some((o) => o.w === unitOf(u).b)));

  // ---------- The list as text ----------
  // Laid out as the official app exports a list, so each can read the other's.

  const FOOTER = /^(created|exported|generated) with\b/i;
  const RANK = ["Artefact of power", "Heroic trait"];
  const rank = (t) => (RANK.indexOf(t.type) + RANK.length + 1) % (RANK.length + 1);
  const sorted = (l) => [...l].sort((a, b) => unitOf(a).n.localeCompare(unitOf(b).n, "en"));
  const WARCLANS = [IRONJAWZ, KRULEBOYZ, armyId("Bonesplitterz")];

  function text(list) {
    const c = choices(list), army = armies.get(list.army);
    const cost = (r) => r.n + (r.p ? ` (${r.p} Points)` : "");
    const pick = (l, id) => l.find((x) => x.id === id);
    const and = (l) => l.join(", ").replace(/, ([^,]*)$/, " and $1");
    const unitText = (u) => {
      const d = unitOf(u), p = unitPoints(u);
      const gear = gearFor(list, u).flatMap((g) => g.o.map((o) => [o.n, u.g?.[g.id]?.[o.id]]).filter(([, n]) => n).map(([o, n]) => `${n} ${o}`));
      const extras = c.tables.flatMap((t) => t.o.filter((o) => has(u.e, o.id)).map((o) => [rank(t), o])).sort((a, b) => a[0] - b[0]).map(([, o]) => o.n + (o.p ? ` - (${o.p}) Points` : ""));
      return [d.n.replace(/ \(Hero\)$/, "") + (p && !inRenown(list, u) ? ` (${p})` : ""), ...(u.key === list.general ? ["General"] : []), ...(u.x2 ? ["Reinforced"] : []), ...(d.leg ? ["Legends"] : []), ...gear, ...extras].join("\n• ");
    };
    const first = list.regiments.find((g) => g.units[0].key === list.general);
    const regiments = [first, ...list.regiments.filter((g) => g !== first)].filter(Boolean)
      .map((g, i) => [g === first ? "General's Regiment" : `Regiment ${first ? i : i + 1}`, ...[g.units[0], ...sorted(g.units.slice(1))].map(unitText)].join("\n")).join("\n---\n");
    const r = list.renown && renown.get(list.renown.id);
    const parents = army.of || [army.id];
    const from = parents.every((id) => WARCLANS.includes(id)) ? "Orruk Warclans" : army.of ? armies.get(army.of[0]).n : `Grand Alliance ${army.ga}`;
    const formation = pick(c.formations, list.formation), terrain = pick(c.terrain, list.terrain);
    const lore = (k) => { const l = pick(c[k], list.lores[k]); return l && `${k[0].toUpperCase()}${k.slice(1)} Lore - ${cost(l)}`; };
    const cards = list.cards.map((id) => pick(c.cards, id)?.n).filter(Boolean);
    const drops = list.regiments.length + list.aux.length + (r ? 1 : 0);
    return [
      `${list.name.trim()} ${points(list).total}/${list.limit} pts`.trim(),
      [[from, army.n, formation && cost(formation)].filter(Boolean).join(" | "), army.of && "Army of Renown", seasonOf(list).n,
        list.aux.length && `Auxiliaries: ${list.aux.length} (+${surcharge(list)} Points)`, drops && `Drops: ${drops}`,
        lore("spell"), lore("prayer"), lore("manifestation"), cards.length && `Battle Tactics Cards: ${and(cards)}`].filter(Boolean).join("\n"),
      regiments,
      r && ["Regiments of Renown", `${r.n} (${points(list).renown})`, ...list.renown.units.map(unitText)].join("\n"),
      list.aux.length && ["Auxiliary Units", ...sorted(list.aux).map(unitText)].join("\n"),
      terrain && `Faction Terrain\n${terrain.n}${terrain.p ? ` (${terrain.p})` : ""}`,
      "Created with AoS List Builder"
    ].filter(Boolean).join("\n-----\n");
  }

  // ---------- Reading a list from text ----------

  const plain = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[‘’`´]/g, "'").toLowerCase().replace(/[^a-z0-9']+/g, " ").trim();
  const bare = (s) => s.replace(/\s*(-\s*)?\(\+?\d+\)?\s*(points|pts)?\)?\s*$/i, "").trim();
  const RENAMED = { fyreslayers: "Khazalite Holds" }; // old name: what the data calls it now
  const SECTIONS = [[/^regiments?( \d+)?$|^general's regiment$/, "regiment"], [/^regiments? of renown$/, "renown"], [/^auxiliary units?$|^auxiliaries$/, "aux"], [/^faction terrain$/, "terrain"]];

  // Reads the official app's export, or ours. Gives { list, notes }, where notes
  // say what couldn't be read, or { error } if it isn't a list for a known army.
  // It doesn't refuse illegal lists: check() reports those as usual.
  function parse(source) {
    const lines = source.replace(/\u00a0/g, " ").split(/\r\n?|\n/).map((l) => l.trim());
    const end = lines.findIndex((l) => FOOTER.test(l));
    const body = (end < 0 ? lines : lines.slice(0, end)).filter((l) => l && !/^\\?[-–—_=]{2,}$/.test(l) && !/^```/.test(l));
    const section = (l) => SECTIONS.find(([re]) => re.test(plain(l)))?.[1];
    let start = body.findIndex(section);
    if (start < 0) start = body.length;
    const head = body.slice(0, start), notes = [];

    // The name can hold anything, even new lines, so it ends where the points start.
    const at = head.findIndex((l) => /\d+\s*\/\s*\d+\s*(pts|points)\b/i.test(l));
    const sums = at >= 0 && head[at].match(/^(.*?)(\d+)\s*\/\s*(\d+)\s*(?:pts|points)\b/i);
    const name = sums ? [...head.slice(0, at), sums[1]].join(" ").trim() : "";
    const rest = sums ? head.slice(at + 1) : head;

    // The most specific army named wins: "Cities of Sigmar | Allies of the Free Cities".
    const parts = rest.flatMap((l) => l.split("|")).map((s) => plain(bare(s)));
    const named = D.armies.filter((a) => parts.includes(plain(a.n)));
    const was = parts.find((p) => RENAMED[p]);
    // A battle formation can share its name with an Army of Renown.
    const formation = (a) => !parts.includes("army of renown") && named.some((b) => b.formations?.some((f) => plain(f.n) === plain(a.n)));
    const army = named.find((a) => a.of && !formation(a)) || named.find((a) => !a.of) || named[0] || (was && armies.get(armyId(RENAMED[was])));
    if (!army) return { error: "Couldn't tell which army this is. Paste the whole list, including the lines at the top." };
    const list = newList(army.id, sums ? +sums[3] : 2000, !!army.leg);
    list.name = name.slice(0, 80);
    if (was && !named.length) notes.push(`Fyreslayers are now part of ${army.n}, so this is a ${army.n} list`);

    const written = rest.map((l) => plain(l).match(/^general's handbook (\d{4}) (\d{2})/)).find(Boolean);
    const season = written && D.seasons.find((s) => s.id === `${written[1]}-${written[2]}`);
    if (season) list.season = season.id;
    else if (written) notes.push(`General's Handbook ${written[1]}-${written[2]} isn't in this data, so this uses ${latest.id}`);

    list.legends = true; // so that Legends can be found; settled at the end
    const c = choices(list);
    const miss = (s) => notes.push(`Couldn't find "${bare(s)}"`);
    const find = (l, s) => { const p = plain(bare(s)); return l.find((r) => plain(r.n) === p); };
    // "A, B and C", where a name can have an "and" of its own.
    function findAll(l, s) {
      let left = ` ${plain(s.replace(/\(\+?\d+( points)?\)/gi, ","))} `;
      const got = [];
      for (const r of [...l].sort((a, b) => b.n.length - a.n.length)) {
        const i = left.indexOf(` ${plain(r.n)} `);
        if (i >= 0) { got.push([i, r]); left = left.replace(` ${plain(r.n)} `, ` ${"#".repeat(plain(r.n).length)} `); }
      }
      if (left.replace(/#+|\band\b/g, "").trim()) notes.push(`Couldn't find all of "${s}"`);
      return got.sort((a, b) => a[0] - b[0]).map(([, r]) => r);
    }

    for (const l of rest) {
      const [, what, value] = l.match(/^(spell lore|prayer lore|manifestation lore|battle tactics? cards?)\s*[-–—:]\s*(.+)$/i) || [];
      if (/^battle/i.test(what)) list.cards = findAll(c.cards, value).map((r) => r.id);
      else if (what) {
        const k = what.split(" ")[0].toLowerCase(), got = findAll(c[k], value);
        list.lores[k] = got[0]?.id || null;
        if (got.length > 1) notes.push(`Kept ${got[0].n} only, as you can take one ${k} lore`);
      } else if (/^general's handbook/i.test(l.replace(/’/g, "'"))) {
        // Dealt with above.
      } else if (!/^(drops|auxiliaries|points)\b/i.test(l) && !/^(army of renown|\d+ points limit)$/i.test(l)) {
        for (const s of l.split("|")) {
          const p = plain(bare(s)), f = find(c.formations, s);
          if (f) list.formation = f.id;
          else if (p !== plain(army.n) && !army.of?.some((id) => plain(armies.get(id).n) === p) && p !== was && !/^grand alliance|^orruk warclans$/.test(p)) miss(s);
        }
      }
    }

    // An army can have two versions of a unit, one only for leading a regiment.
    function findUnit(s, leads) {
      const old = /^scourge of (ghyran|aqshy):?\s+/i, hero = (u) => plain(u.n.replace(/ \(Hero\)$/, ""));
      const among = (q) => c.units.filter((u) => plain(u.n) === q || hero(u) === q);
      let got = among(plain(bare(s)));
      if (!got.length && old.test(s)) {
        got = among(plain(bare(s.replace(old, ""))));
        if (got.length) notes.push(`${bare(s)} isn't in the ${seasonOf(list).id} season, so this uses ${got[0].n}`);
      }
      const fits = (u) => (leads ? isHero(u) : !u.lead && !/ \(Hero\)$/.test(u.n));
      return got.find((u) => fits(u) && !u.leg) || got.find(fits) || got[0];
    }
    const blank = (id) => ({ key: key(), id, x2: false, e: [], g: {} });

    let where = null, unit = null, regiment = null, r = null;
    function detail(l) {
      const s = l.replace(/^[•*·‣●◦-]\s*/, ""), p = plain(s);
      if (!unit || p === "legends") return;
      if (p === "general") {
        if (regiment?.units[0] === unit) list.general = unit.key;
        else notes.push(`${unitOf(unit).n} is marked as general but doesn't lead a regiment`);
      } else if (p === "reinforced") unit.x2 = true;
      else {
        const [, n, option] = s.match(/^(\d+)\s*[x×]?\s+(.+)$/i) || [null, 1, s];
        const extra = tablesFor(list, unit).flatMap((t) => t.o).find((o) => plain(o.n) === plain(bare(s)));
        // Older exports can name two weapons where the data now lists one.
        const named = (o) => ` ${plain(bare(option))} `.includes(` ${plain(o.n)} `);
        const groups = gearFor(list, unit).map((g) => [g, find(g.o, option) || g.o.find(named)]).filter(([, o]) => o);
        const spare = ([g]) => Object.values(unit.g[g.id] || {}).reduce((a, b) => a + b, 0) < gearMax(g, unit);
        const [g, o] = groups.find(spare) || groups[0] || [];
        if (extra) unit.e.push(extra.id);
        else if (o) unit.g[g.id] = { ...unit.g[g.id], [o.id]: (unit.g[g.id]?.[o.id] || 0) + +n };
        else notes.push(`Couldn't find "${bare(s)}" for ${unitOf(unit).n}`);
      }
    }
    function addRenownUnit(s) {
      const x = find(renown.get(list.renown.id).u, s);
      if (x) list.renown.units.push(unit = blank(x.id));
      return !!x;
    }
    for (const l of body.slice(start)) {
      const s = section(l);
      if (s) {
        where = s; unit = regiment = null;
        if (s === "regiment") list.regiments.push(regiment = { key: key(), units: [] });
        continue;
      }
      if (/^[•*·‣●◦]/.test(l) || (/^-/.test(l) && where !== "renown")) { detail(l); continue; }
      const line = l.replace(/^-\s*/, "");
      unit = null;
      if (where === "terrain") {
        const t = find(c.terrain, line);
        if (!t) miss(line);
        else if (list.terrain) notes.push(`Kept one ${armies.get(list.army).n} terrain feature, the most you can take`);
        else list.terrain = t.id;
      } else if (where === "renown") {
        // A Regiment of Renown can share its name with its only unit.
        if (r && bare(line) === line && addRenownUnit(line)) continue;
        const next = find(c.renown, line.replace(/\s+\d+$/, ""));
        if (next && list.renown) { notes.push(`Left out ${next.n}, as you can take one Regiment of Renown`); r = null; }
        else if (next) { r = next; list.renown = { id: r.id, units: [] }; }
        else if (!r && !list.renown) miss(line);
        else if (r && !addRenownUnit(line)) notes.push(`Couldn't find "${bare(line)}" in ${r.n}`);
      } else {
        const [, n, rest] = line.match(/^(\d+)\s*[x×]\s*(.+)$/i) || [null, 1, line];
        const d = findUnit(rest, where === "regiment" && !regiment.units.length);
        if (!d) { miss(line); continue; }
        for (let i = 0; i < Math.min(+n, 20); i++) (where === "aux" ? list.aux : regiment.units).push(unit = blank(d.id));
      }
    }
    list.regiments = list.regiments.filter((g) => g.units.length);
    if (r && !list.renown.units.length) setRenown(list, r.id);

    const old = (l, id) => l.find((x) => x.id === id)?.leg;
    list.legends = !!army.leg || everyUnit(list).some((u) => unitOf(u).leg) || !!list.renown && !!renown.get(list.renown.id).leg || !!old(c.formations, list.formation) || !!old(c.terrain, list.terrain);
    const now = points(list).total;
    if (sums && now !== +sums[2]) notes.push(`The text says ${sums[2]} points, but this comes to ${now}${season && season !== latest ? ", as only the latest points are kept" : ""}`);
    return { list, notes: [...new Set(notes)] };
  }

  // ---------- Public lists ----------

  const TAGS = ["Tournament", "Competitive", "Friendly", "Narrative", "Doubles"]; // only labels: they change no rules
  const finished = (list) => !check(list).length;

  // ---------- Which points a list was made on ----------
  // A list has `dated`, the day it last changed, `on`, the date of the points update it
  // used, and `paid`, what it came to. The update is kept rather than worked out from the
  // day, because the data here can be behind for a while after an update comes out.

  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const updatesFor = (army) => D.points.filter((u) => !u.a || u.a.includes(army));
  function stamp(list, now = Date.now()) {
    Object.assign(list, { dated: day(now), on: updatesFor(list.army).at(-1).date, paid: points(list).total });
  }
  // For a list from before these were kept.
  function stampOld(list, changed) {
    Object.assign(list, { dated: day(changed), on: updatesFor(list.army).filter((u) => u.date <= day(changed)).at(-1)?.date || D.points[0].date });
  }
  // The newest update a list isn't on, and what the list came to before and after. Null if it's current.
  function outdated(list) {
    const update = updatesFor(list.army).at(-1);
    return list.on && list.on < update.date ? { update, was: list.paid ?? null, now: points(list).total } : null;
  }
  // Whether two versions are the same apart from things that can't affect points.
  function sameBuild(a, b) {
    const bare = ({ name, tags, stages, dated, on, paid, ...l }) => JSON.stringify(l);
    return bare(a) === bare(b);
  }

  // A list someone else made can hold anything, so this builds a new one from only
  // what the data knows. Gives null for a list this version of the data can't show.
  function clean(x) {
    try {
      const army = armies.get(x.army);
      if (!army || !D.seasons.some((s) => s.id === x.season)) return null;
      const list = newList(army.id, Math.min(20000, Math.max(100, Math.round(+x.limit) || 2000)), x.legends === true, x.season);
      const words = (s, n) => (typeof s === "string" ? s.slice(0, n) : "");
      const c = choices(list), known = (l, id) => (l.some((r) => r.id === id) ? id : null);
      const extras = c.tables.flatMap((t) => t.o), general = { key: null };
      const copy = (u, all) => {
        if (!all.has(u.id)) throw new Error("unknown unit");
        const mine = { key: key(), id: u.id, x2: u.x2 === true, e: [...new Set(u.e || [])].filter((e) => known(extras, e)), g: {} };
        if (u.key === x.general) general.key = mine.key;
        return mine;
      };
      const gear = (mine, u) => {
        for (const g of gearFor(list, mine)) for (const o of g.o) {
          const n = Math.floor(+u.g?.[g.id]?.[o.id]);
          if (n > 0 && n <= 99) mine.g[g.id] = { ...mine.g[g.id], [o.id]: n };
        }
      };
      const take = (us, most, all, into) => { for (const u of us.slice(0, most)) { const m = copy(u, all); into.push(m); gear(m, u); } };
      list.name = words(x.name, 80);
      list.tags = TAGS.filter((t) => has(x.tags, t));
      list.formation = known(c.formations, x.formation);
      list.terrain = known(c.terrain, x.terrain);
      for (const k in list.lores) list.lores[k] = known(c[k], x.lores?.[k]);
      list.cards = (x.cards || []).slice(0, 5).filter((id) => known(c.cards, id));
      list.stages = [0, 1, 2].map((i) => words(x.stages?.[i], 80));
      for (const r of x.regiments.slice(0, MAX_REGIMENTS)) {
        const g = { key: key(), units: [] };
        take(r.units, 10, units, g.units);
        if (g.units.length) list.regiments.push(g);
      }
      take(x.aux || [], 40, units, list.aux);
      if (x.renown) {
        const r = renown.get(x.renown.id);
        if (!r) return null;
        list.renown = { id: r.id, units: [] };
        take(x.renown.units, 20, index(r.u), list.renown.units);
      }
      list.general = general.key;
      const date = (s) => (/^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(new Date(s)) ? s : undefined);
      if (date(x.dated) && date(x.on)) Object.assign(list, { dated: x.dated, on: x.on, paid: Number.isInteger(x.paid) ? x.paid : undefined });
      return list;
    } catch { return null; }
  }

  // Words to compare, with case, accents and punctuation out of the way.
  const slug = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const unitName = (d) => (d.b ? family(d) : d.n);
  // Every name a list can be searched for by, once each.
  const searchable = () => [...new Set([...D.units.map(unitName), ...D.renown.flatMap((r) => [r.n, ...r.u.map((u) => unitName(unitOf(u)))])])].sort((a, b) => a.localeCompare(b, "en"));

  globalThis.AOS = {
    armies, renown, unitOf, isHero, has, inArmy, isWarmaster, choices, tablesFor, gearFor, gearMax, unitPoints, enhancementPoints, surcharge, points, places, usesPlace,
    check, hints, blocked, newList, newUnit, addRegiment, addMember, addAux, setRenown, setReinforced, setSeason, seasonOf, remove, isCompanion, everyUnit, text, parse,
    TAGS, finished, stamp, stampOld, outdated, sameBuild, clean, unitName, searchable, slug, SERAPHON, MAX_REGIMENTS
  };
})();
