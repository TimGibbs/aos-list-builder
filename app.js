// The page: draws the open list and turns clicks into changes. The rules are in rules.js.
{
  const A = AOS, D = AOS_DATA, C = AOS_CLOUD, $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const num = (n) => n.toLocaleString("en-GB");
  const LORES = { spell: "Spell lore", prayer: "Prayer lore", manifestation: "Manifestation lore" };
  const STORE = "aos-lists-v1", OPEN = "aos-open-v1", PINS = "aos-pins-v1", FOLDS = "aos-folds-v1", ACCOUNT = "aos-account-v1", ASKED = "aos-asked-v1";
  const { TAGS } = A;

  // ---------- Saved lists ----------
  // { id: { id, t: last change, gone, list } }, kept in this browser. With accounts on, also:
  //   pub: it's public, and pubT: when that was last changed. Lists from before have neither.
  //   hold: a copy, which isn't published until it's changed
  //   live: the saved version is among the public lists
  //   fresh: has never been saved
  //   dirty: a draft, with changes that haven't been saved, and base: the list before them
  //   send: saved or deleted here, but the server doesn't have that yet

  const local = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast("This browser isn't letting the page save your lists"); } }
  };
  const usable = (r) => r && r.id && (r.gone || (r.list && A.armies.has(r.list.army) && A.everyUnit(r.list).every((u) => A.unitOf(u))));
  let saved = local.get(STORE) || {};
  // Lists from before there was anywhere to save them are drafts, and private until someone says otherwise.
  if (C.on) for (const r of Object.values(saved)) if (!r.gone && r.pub === undefined) Object.assign(r, { pub: false, pubT: 0, fresh: true, dirty: true });
  for (const r of Object.values(saved)) if (!r.gone && usable(r) && !r.list.on) A.stampOld(r.list, r.t);
  let openId = local.get(OPEN);
  const keep = () => local.set(STORE, saved);

  // ---------- Changes ----------

  const current = () => { const r = saved[openId]; return usable(r) && !r.gone ? r.list : null; };
  const undo = [];
  const expanded = new Set();
  function commit(list, quiet) {
    const r = saved[openId];
    if (!A.sameBuild(r.list, list)) A.stamp(list);
    saved[openId] = { ...r, id: openId, t: Date.now(), list, ...(C.on ? { hold: false, dirty: true, base: r.dirty ? r.base : r.list } : {}) };
    keep();
    if (!quiet) draw(); else if ($("save-slot")) $("save-slot").innerHTML = saveButton();
  }
  function change(f) {
    const list = structuredClone(current());
    undo.push({ id: openId, list: current() });
    if (undo.length > 50) undo.shift();
    f(list);
    commit(list);
  }
  const typed = (f) => { const l = structuredClone(current()); f(l); commit(l, true); };
  const show = (id) => { leaveIdeas(); openId = id; local.set(OPEN, id); undo.length = 0; expanded.clear(); draw(); scrollTo(0, 0); };
  // New lists are public, unless they're a copy of one that isn't.
  const create = (list, { pub = true, hold = false, dirty = true } = {}) => {
    const id = C.newId(), t = Date.now();
    if (!list.on) A.stamp(list);
    saved[id] = { id, t, list, ...(C.on ? { pub, pubT: t, hold, dirty, fresh: true } : {}) };
    keep(); show(id);
  };
  const unitIn = (list, key) => A.everyUnit(list).find((u) => u.key === key);

  let toastTimer;
  function toast(s) { $("toast").textContent = s; $("toast").className = "on"; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($("toast").className = ""), 2600); }

  // Each army has its tracker's colours, from themes.css.
  const theme = (a) => { const n = A.armies.get(a.of?.[0] || a.id).n; return `t-${n.toLowerCase().replace(/[^a-z]+/g, "-")}`; };
  function dress(a) {
    document.body.className = a ? theme(a) : "";
    document.querySelector("meta[name=theme-color]").content = getComputedStyle(document.body).getPropertyValue("--bg");
  }
  const FOOTER = "<footer>Unofficial fan tool. Warhammer and Age of Sigmar are trademarks of Games Workshop Ltd. This site is not affiliated with Games Workshop.</footer>";

  // ---------- Start page ----------

  const tagsOf = (list) => TAGS.filter((t) => list.tags?.includes(t));
  // A row of tags to switch on and off.
  const tagRow = (tags, on, act, title, why) => `<div class="tags" role="group" aria-label="${title}">${act === "only" ? `<span class="mute">Show</span>` : ""}${tags.map((t) => `<button class="text" id="${act}-${t}" data-do="${act}" data-tag="${t}" aria-pressed="${on.includes(t)}"${no(why)}>${t}</button>`).join("")}</div>`;
  let only = ""; // the tag to show lists for
  let size = 2000, legends = false, season = D.seasons.at(-1).id;
  const seasonSelect = (id, value) => `<select id="${id}">${[...D.seasons].reverse().map((s) => `<option value="${s.id}"${s.id === value ? " selected" : ""}>${s.id}</option>`).join("")}</select>`;
  const oldSeason = (id) => (id === D.seasons.at(-1).id ? "" : "Older seasons use today's points and battletomes, as the app data doesn't keep the old ones.");
  const armyName = (list) => { const a = A.armies.get(list.army); return a.of ? `${a.n}, ${a.of.map((id) => A.armies.get(id).n).join(" or ")}` : a.n; };
  const PIN = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 3h8M9 3v7l-3 4v1h12v-1l-3-4V3M12 15v6"/></svg>';
  const pins = () => (local.get(PINS) || []).filter((id) => A.armies.has(id));
  // The sections left open: a Grand Alliance's name, or "r-" and an army's id.
  const folds = new Set(local.get(FOLDS) || []);
  const fold = (id, title, body) => `<details data-fold="${id}"${folds.has(id) ? " open" : ""}><summary id="fold-${id}">${title}</summary>${body}</details>`;
  // An army and its pin. `at` tells apart the places one army can show in.
  const row = (a, at, pinned, sub) => `<div class="pick"><button class="army" id="army-${at}-${a.id}" data-do="start" data-id="${a.id}"><b>${esc(a.n)}</b>${sub ? esc(sub) : ""}</button><button class="pin" id="pin-${at}-${a.id}" data-do="pin" data-id="${a.id}" aria-pressed="${pinned.includes(a.id)}" aria-label="Pin ${esc(a.n)} to the top">${PIN}</button></div>`;
  const date = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
  const oldPoints = (list) => (A.outdated(list) ? `<small class="old">Not on current points</small>` : "");
  function pointsNotice(list, mine) {
    const o = A.outdated(list);
    if (!o) return "";
    const sum = o.was === null ? `It comes to ${num(o.now)} now.` : o.was === o.now ? `It still comes to ${num(o.now)}.` : `It was ${num(o.was)} points and is now ${num(o.now)}.`;
    return `<div class="old-points"><b>Not on current points</b><p>${mine ? "You last changed this" : "This was last changed"} on ${date(list.dated)}, on points from before the ${esc(o.update.n)} update (${date(o.update.date)}). ${sum}</p>${mine ? `<button class="text" id="repoint" data-do="repoint">Use current points</button>` : ""}</div>`;
  }
  const card = ({ id, list }) => `<li class="card ${theme(A.armies.get(list.army))}"><button class="open" id="open-${id}" data-do="open" data-id="${id}"><b>${esc(list.name || A.armies.get(list.army).n)}</b>${esc(armyName(list))}, ${num(A.points(list).total)}/${num(list.limit)}${A.seasonOf(list).id === D.seasons.at(-1).id ? "" : `, ${A.seasonOf(list).id}`}${tagsOf(list).length ? `<span class="tags">${tagsOf(list).map((t) => `<i>${t}</i>`).join(" ")}</span>` : ""}<small class="seen">${C.on ? `${seenBy(saved[id])}, ` : ""}${date(list.dated)}</small>${oldPoints(list)}</button><div class="acts">${unsaved(saved[id]) ? `<button class="text main" id="save-${id}" data-do="save-card" data-id="${id}">Save</button>` : ""}<button class="text" id="ren-${id}" data-do="rename" data-id="${id}">Rename</button><button class="text" id="copy-${id}" data-do="duplicate" data-id="${id}">Copy</button><button class="text" id="del-${id}" data-do="delete" data-id="${id}">Delete</button></div></li>`;
  function startPage() {
    const pinned = pins();
    const tops = pinned.map((id) => A.armies.get(id)).sort((a, b) => a.n.localeCompare(b.n));
    const all = Object.values(saved).filter((r) => !r.gone && usable(r)).sort((a, b) => b.t - a.t);
    const drafts = all.filter((r) => C.on && (unsaved(r) || r.send)), mine = all.filter((r) => !drafts.includes(r));
    const used = TAGS.filter((t) => mine.some((r) => tagsOf(r.list).includes(t)));
    if (!used.includes(only)) only = "";
    const stale = Object.values(saved).filter((r) => !r.gone && !usable(r)).length;
    const visible = D.armies.filter((a) => legends || !a.leg);
    dress();
    $("app").innerHTML = `
      <section class="band start">
        <h1>List Builder</h1><p>Age of Sigmar 4th edition</p>
        ${C.on ? `<div class="acts go"><button class="main" id="ideas" data-do="ideas">Search public lists</button>${account ? "" : `<button id="sign-in" data-do="sign-in">Sign in</button>`}</div>${accountLine()}` : ""}
        ${drafts.length ? `<h2>Not saved yet</h2><p class="note">Only in this browser until you save.</p><ul class="saved">${drafts.map(card).join("")}</ul>` : ""}
        ${mine.length ? `<h2>Your lists</h2>${C.on && !account ? `<p class="note">You saved these without an account. Sign in so you don't lose access to them if this browser's data is cleared.</p>` : ""}${used.length ? tagRow(used, [only], "only", "Show lists tagged") : ""}<ul class="saved">${mine.filter((r) => !only || tagsOf(r.list).includes(only)).map(card).join("")}</ul>` : ""}<h2>Start ${all.length ? "another" : "a list"}</h2>
        ${publicNote()}
        <button id="import" data-do="import">Import a list</button>
        ${stale ? `<p class="bad">${stale} saved ${stale > 1 ? "lists use" : "list uses"} units that aren't in this version of the data, so can't be opened.</p>` : ""}
        <div class="setup">
          <label for="size">Points <select id="size">${[1000, 1500, 2000, 2500, 3000].map((n) => `<option${n === size ? " selected" : ""}>${n}</option>`).join("")}</select></label>
          <label for="season">Season ${seasonSelect("season", season)}</label>
          <label for="legends"><input type="checkbox" id="legends"${legends ? " checked" : ""}> Allow Warhammer Legends</label>
          ${oldSeason(season) ? `<span class="mute">${esc(oldSeason(season))}</span>` : ""}
        </div>
      </section>
      <main class="band">${tops.length ? `<section class="alliance"><h2>Pinned</h2>${tops.map((a) => `<div class="card ${theme(a)}">${row(a, "top", pinned, a.of && `Army of Renown, ${a.of.map((id) => A.armies.get(id).n).join(" or ")}`)}</div>`).join("")}</section>` : ""}
      ${["Chaos", "Death", "Destruction", "Order"].map((ga) => fold(ga, `<h2>${ga}</h2>`, `<div class="alliance">${visible.filter((a) => a.ga === ga && !a.of).map((a) => {
        const renown = visible.filter((r) => r.of?.includes(a.id));
        return `<div class="card ${theme(a)}">${row(a, "home", pinned)}${renown.length ? fold(`r-${a.id}`, `${renown.length} ${renown.length > 1 ? "Armies" : "Army"} of Renown`, renown.map((r) => row(r, a.id, pinned)).join("")) : ""}</div>`;
      }).join("")}</div>`)).join("")}</main>${FOOTER}`;
  }

  // ---------- The open list ----------

  // A button that says why it does nothing, which a disabled one can't on a phone.
  const no = (why) => (why ? ` aria-disabled="true" title="${esc(why)}"` : "");

  const label = (r) => esc(r.n) + (r.p ? ` (${r.p})` : "");
  // A drop-down whose illegal entries are greyed out, with why.
  function choose(id, title, groups, value, attempt, none = "None") {
    const list = current();
    const option = (r) => {
      const why = r.id === value ? null : A.blocked(list, (l) => attempt(l, r.id));
      return `<option value="${r.id}"${r.id === value ? " selected" : ""}${why ? " disabled" : ""}>${label(r)}${why ? `: ${esc(why)}` : ""}</option>`;
    };
    return `<label class="field" for="${id}"><span>${esc(title)}</span><select id="${id}">${none === null ? "" : `<option value="">${none}</option>`}${groups.length > 1 ? groups.map((g) => `<optgroup label="${esc(g.n)}">${g.o.map(option).join("")}</optgroup>`).join("") : (groups[0]?.o || []).map(option).join("")}</select></label>`;
  }
  const setEnhancement = (u, type, id, tables) => {
    const ids = new Set(tables.filter((t) => t.type === type).flatMap((t) => t.o.map((o) => o.id)));
    u.e = u.e.filter((e) => !ids.has(e));
    if (id) u.e.push(id);
  };
  const setGear = (u, gid, oid, n) => { u.g[gid] = { ...u.g[gid], [oid]: n }; };
  const gearLines = (list, u) => A.gearFor(list, u).flatMap((g) => g.o.map((o) => [o, u.g[g.id]?.[o.id] || 0]).filter(([, n]) => n).map(([o, n]) => (n > 1 ? `${n} ` : "") + o.n));

  function options(list, u) {
    const tables = A.tablesFor(list, u);
    const types = [...new Set(tables.map((t) => t.type))];
    const enh = types.map((type) => {
      const own = tables.filter((t) => t.type === type);
      const value = u.e.find((id) => own.some((t) => t.o.some((o) => o.id === id)));
      return choose(`enh-${u.key}-${type.replace(/\W/g, "_")}`, own[0].kind || own[0].n, own, value, (l, id) => setEnhancement(unitIn(l, u.key), type, id, tables));
    });
    const gear = A.gearFor(list, u).map((g) => {
      const max = A.gearMax(g, u), picks = u.g[g.id] || {}, used = Object.values(picks).reduce((a, b) => a + b, 0);
      if (max === 1) return choose(`gear-${u.key}-${g.id}`, g.marks ? "Pledged to" : g.o.length > 1 ? "Armed with" : "Upgrade", [{ o: g.o }], g.o.find((o) => picks[o.id])?.id, (l, id) => { unitIn(l, u.key).g[g.id] = { [id]: 1 }; }, g.must ? null : "None");
      return g.o.map((o) => { const n = picks[o.id] || 0; return `<div class="field"><span>${esc(o.n)}</span><div class="step"><button id="less-${u.key}-${o.id}" data-do="gear" data-key="${u.key}" data-g="${g.id}" data-id="${o.id}" data-n="${n - 1}" aria-label="Fewer ${esc(o.n)}"${n ? "" : " disabled"}>−</button><output>${n} of ${max}</output><button id="more-${u.key}-${o.id}" data-do="gear" data-key="${u.key}" data-g="${g.id}" data-id="${o.id}" data-n="${n + 1}" aria-label="More ${esc(o.n)}"${used < max || (g.must && g.o.length > 1 && n < max) ? "" : " disabled"}>+</button></div></div>`; }).join("");
    });
    return [...enh, ...gear];
  }

  function unitRow(list, u, where) {
    const d = A.unitOf(u), leads = where === "lead", ally = where === "renown";
    const allNames = A.choices(list).tables.flatMap((t) => t.o);
    const picked = [...gearLines(list, u), ...u.e.map((id) => allNames.find((o) => o.id === id)).filter(Boolean).map((o) => o.n + (o.p ? ` (${o.p})` : ""))];
    const opts = options(list, u), open = expanded.has(u.key);
    const models = (d.m || 1) * (u.x2 ? 2 : 1);
    const [mv, hp, sv, ct, wd] = d.st;
    const canDouble = !ally && !d.one;
    const why = canDouble && !u.x2 && A.blocked(list, (l) => A.setReinforced(l, u.key, true));
    const again = !leads && !ally && !A.isCompanion(list, u.key) && A.blocked(list, (l) => where === "aux" ? A.addAux(l, u.id) : A.addMember(l, where, u.id)) === null;
    return `<div class="unit${leads ? " led" : ""}">
      <div class="line"><b>${models > 1 ? `${models} ` : ""}${esc(d.n.replace(/ \(Hero\)$/, ""))}</b><span class="pts">${ally ? "" : num(A.unitPoints(u))}</span></div>
      <small>Move ${esc(mv)}, Health ${esc(hp)}, Save ${esc(sv)}, Control ${esc(ct)}${wd === "-" ? "" : `, Ward ${esc(wd)}`}${d.going ? `. Moves to Legends on ${esc(d.going)}` : ""}</small>
      ${picked.length ? `<p class="picked">${picked.map(esc).join(", ")}</p>` : ""}
      <div class="acts">
        ${leads && list.general !== u.key ? `<button class="text" id="gen-${u.key}" data-do="general" data-key="${u.key}"${no(A.blocked(list, (l) => { l.general = u.key; }, true))}>Make general</button>` : ""}
        ${canDouble ? `<button class="text" id="x2-${u.key}" data-do="reinforce" data-key="${u.key}" aria-pressed="${u.x2}"${no(why)}>${u.x2 ? "Undo reinforce" : `Reinforce (+${d.p})`}</button>` : ""}
        ${opts.length ? `<button class="text" id="opt-${u.key}" data-do="expand" data-key="${u.key}" aria-expanded="${open}">${open ? "Close options" : "Options"}</button>` : ""}
        ${again ? `<button class="text" id="dup-${u.key}" data-do="again" data-where="${where}" data-id="${u.id}">Add another</button>` : ""}
        ${ally || A.isCompanion(list, u.key) ? "" : `<button class="text" id="rm-${u.key}" data-do="remove" data-key="${u.key}">Remove${leads ? " regiment" : ""}</button>`}
      </div>
      ${open ? `<div class="opts">${opts.join("")}</div>` : ""}
    </div>`;
  }

  function regiment(list, g) {
    const used = g.units.slice(1).filter(A.usesPlace).length, room = A.places(list, g), general = list.general === g.units[0].key;
    const extras = D.units.some((d) => d.host && A.inArmy(d, list) && g.units.some((u) => A.unitOf(u).b === d.host));
    return `<section class="reg"><div class="head"><h3>${general ? "General's regiment" : `${esc(A.unitOf(g.units[0]).n.replace(/ \(Hero\)$/, ""))}'s regiment`}</h3><span>${used} of ${room} units</span></div>
      ${g.units.map((u, i) => unitRow(list, u, i ? g.key : "lead")).join("")}
      ${used < room || extras ? `<button class="add" id="add-${g.key}" data-do="pick" data-what="${g.key}">Add a unit</button>` : ""}</section>`;
  }

  function side(list) {
    const c = A.choices(list), army = A.armies.get(list.army), cardLimit = A.seasonOf(list).cards || 0;
    const lores = Object.keys(LORES).filter((k) => c[k].length);
    return `<h2>Army choices</h2>
      ${c.formations.length ? choose("formation", "Battle formation", [{ o: c.formations }], list.formation, (l, id) => { l.formation = id; }) : ""}
      ${lores.map((k) => choose(k, LORES[k], [{ o: c[k] }], list.lores[k], (l, id) => { l.lores[k] = id; })).join("")}
      ${c.terrain.length ? choose("terrain", "Faction terrain", [{ o: c.terrain }], list.terrain, (l, id) => { l.terrain = id; }) : ""}
      ${cardLimit ? `<fieldset><legend>Battle tactics cards (${list.cards.length} of ${cardLimit})</legend>${c.cards.map((x) => { const on = list.cards.includes(x.id); return `<label class="tick" for="card-${x.id}"><input type="checkbox" id="card-${x.id}" data-card="${x.id}"${on ? " checked" : ""}${!on && list.cards.length >= cardLimit ? " disabled" : ""}>${esc(x.n)}</label>`; }).join("")}</fieldset>` : ""}
      ${list.army === A.SERAPHON ? `<fieldset><legend>Great Plan</legend><small>Pick 3 stages from the battletome. The app data doesn't list them, so these aren't checked.</small>${[0, 1, 2].map((i) => `<input id="stage-${i}" data-stage="${i}" aria-label="Stage ${i + 1}" placeholder="Stage ${i + 1}" value="${esc(list.stages[i])}">`).join("")}</fieldset>` : ""}
      <hr>
      <label class="field" for="list-season"><span>Season</span>${seasonSelect("list-season", A.seasonOf(list).id)}</label>
      ${oldSeason(A.seasonOf(list).id) ? `<small>${esc(oldSeason(A.seasonOf(list).id))}</small>` : ""}
      <label class="field" for="limit"><span>Points limit</span><input id="limit" type="number" inputmode="numeric" min="100" max="20000" step="50" value="${list.limit}"></label>
      ${army.leg ? "" : `<label class="tick" for="use-legends"><input type="checkbox" id="use-legends"${list.legends ? " checked" : ""}>Allow Warhammer Legends</label>`}
      ${totals(list)}`;
  }
  function totals(list) {
    const p = A.points(list);
    const rows = [["Units", p.units], ["Auxiliary surcharge", p.surcharge], ["Regiment of Renown", p.renown], ["Enhancements", p.enhancements], ["Battle formation", p.formation], ["Lores", p.lores], ["Terrain", p.terrain]].filter(([, n]) => n);
    return rows.length > 1 ? `<hr><div>${rows.map(([n, v]) => `<div class="line" style="display:flex;justify-content:space-between"><span>${n}</span><span>${num(v)}</span></div>`).join("")}</div>` : "";
  }

  const nextAux = (list) => A.surcharge(list, list.aux.length + 1) - A.surcharge(list);
  function listPage(list) {
    const army = A.armies.get(list.army), c = A.choices(list), total = A.points(list).total;
    const over = total - list.limit, issues = A.check(list), hints = A.hints(list), errors = issues.filter((i) => i.level === "error").length;
    const r = list.renown && A.renown.get(list.renown.id);
    const todo = issues.filter((i) => i.level === "todo").length;
    const status = errors ? `${errors} ${errors > 1 ? "rules" : "rule"} broken` : over > 0 ? "Over the points limit" : todo ? `${todo} ${todo > 1 ? "things" : "thing"} left to do` : "Valid list";
    const openRegiment = list.regiments.length < A.MAX_REGIMENTS;
    dress(army);
    $("app").innerHTML = `
      <header>
        <nav><button id="home" data-do="home">All lists</button><button id="undo" data-do="undo"${undo.length ? "" : " disabled"}>Undo</button><button id="text" data-do="text">Copy as text</button></nav>
        <div class="top"><div class="title"><label for="name">List name</label><input id="name" placeholder="Name this list" autocomplete="off" enterkeyhint="done" maxlength="80" value="${esc(list.name)}"><p>${esc(armyName(list))}, ${date(list.dated)}</p>${tagRow(TAGS, tagsOf(list), "tag", "Tags", C.on && saved[openId].fresh ? "Save this list to tag it" : "")}${visibility(saved[openId])}</div>
        <div class="sum"><strong>${num(total)}</strong> of ${num(list.limit)} points</div></div>
        <div class="meter"><i style="width:${Math.min(100, (total / list.limit) * 100)}%"></i></div>
      </header>
      <div id="status" class="band${over > 0 ? " over" : ""}" role="status"><div><span>${status}</span><span>${over > 0 ? `${num(over)} over` : `${num(list.limit - total)} left`}</span></div>${C.on ? `<div id="save-slot">${saveButton()}</div>` : ""}</div>
      <main class="band cols"><div>
        ${pointsNotice(list, true)}
        ${issues.length || hints.length ? `<ul class="issues">${issues.map((i) => `<li class="${i.level === "todo" ? "" : "bad"}"><b>${esc(i.msg)}</b></li>`).join("")}${hints.map((h) => `<li class="mute">${esc(h)}</li>`).join("")}</ul>` : ""}
        ${list.regiments.map((g) => regiment(list, g)).join("")}
        ${r ? `<section class="reg"><div class="head"><h3>${esc(r.n)}</h3><span>${num(A.points(list).renown)} points</span></div>${list.renown.units.map((u) => unitRow(list, u, "renown")).join("")}
          ${r.u.filter((x) => !x.min).map((x) => { const on = list.renown.units.some((u) => u.id === x.id); return `<label class="tick" for="ren-${x.id}"><input type="checkbox" id="ren-${x.id}" data-ren="${x.id}"${on ? " checked" : ""}>${esc(x.n)}${x.p ? ` (${x.p})` : ""}</label>`; }).join("")}
          <button class="text" id="rm-renown" data-do="no-renown">Remove Regiment of Renown</button></section>` : ""}
        ${list.aux.length ? `<section class="reg"><div class="head"><h3>Auxiliary units</h3><span>${A.surcharge(list) ? `+${A.surcharge(list)} points` : ""}</span></div>${list.aux.map((u) => unitRow(list, u, "aux")).join("")}</section>` : ""}
        <div class="new">
          <button class="main" id="add-regiment" data-do="pick" data-what="regiment"${openRegiment ? "" : " disabled"}>${openRegiment ? "Add a regiment" : "5 regiments, the most allowed"}</button>
          ${list.regiments.length ? `<button id="add-aux" data-do="pick" data-what="aux">Add an auxiliary unit${nextAux(list) ? ` (+${nextAux(list)})` : ""}</button>` : ""}
          ${!r && c.renown.length ? `<button id="add-renown" data-do="pick" data-what="renown">Add a Regiment of Renown</button>` : ""}
        </div>
      </div><aside>${side(list)}</aside></main>${FOOTER}`;
  }

  function draw() {
    const focus = document.activeElement?.id;
    const list = current();
    if (route() !== null) ideasPage(); else if (list) listPage(list); else startPage();
    if (focus && !$("picker").open) $(focus)?.focus({ preventScroll: true });
    if ($("picker").open && picking) drawPicker();
  }

  // ---------- Picking a unit ----------

  let picking = null, find = "";
  const KINDS = ["Hero", "Infantry", "Cavalry", "Beast", "Monster", "War Machine"];
  const PLURAL = { Hero: "Heroes", Infantry: "Infantry", Cavalry: "Cavalry", Beast: "Beasts", Monster: "Monsters", "War Machine": "War machines", Other: "Other" };
  const kindOf = (d) => KINDS.find((k) => A.has(d.k, k)) || "Other";
  function openPicker(what) {
    picking = what; find = "";
    const title = what === "regiment" ? "Pick a hero to lead" : what === "aux" ? "Add an auxiliary unit" : what === "renown" ? "Pick a Regiment of Renown" : "Add to the regiment";
    $("picker").innerHTML = `<div class="bar"><div><h2 id="picker-title">${title}</h2><button id="picker-close" data-do="close">Done</button></div><input id="find" type="search" placeholder="Search by name or keyword" aria-label="Search by name or keyword" autocomplete="off"></div><div class="body" id="found"></div>`;
    $("picker").showModal();
    if (matchMedia("(pointer:fine)").matches) $("find").focus(); else $("picker-close").focus();
    drawPicker();
  }
  function drawPicker() {
    const list = current(), c = A.choices(list), words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (s) => words.every((w) => s.toLowerCase().includes(w));
    const left = list.limit - A.points(list).total;
    const over = (r) => { const cost = (r.p || 0) + (picking === "aux" ? nextAux(list) : 0); return cost > left && cost ? `Takes you ${num(cost - left)} over` : ""; };
    const row = (r, sub, points, why) => `<button id="pick-${r.id}" data-do="take" data-id="${r.id}"${why ? " disabled" : ""}><span>${esc(r.n.replace(/ \(Hero\)$/, ""))}<small>${esc(why || [sub, over(r)].filter(Boolean).join(". "))}</small></span><span>${points}</span></button>`;
    const act = { regiment: A.addRegiment, aux: A.addAux, renown: A.setRenown }[picking] || ((l, id) => A.addMember(l, picking, id));
    let rows;
    if (picking === "renown") rows = c.renown.filter((r) => hit(`${r.n} ${r.u.map((u) => u.n).join(" ")}`)).map((r) => ({ kind: "", r, p: r.p, sub: r.u.map((u) => `${(u.min || u.max || 1) > 1 ? `${u.min || u.max} x ` : ""}${u.n}`).join(", ") }));
    else {
      const g = list.regiments.find((g) => g.key === picking);
      if (g) $("picker-title").textContent = `${A.unitOf(g.units[0]).n.replace(/ \(Hero\)$/, "")}: ${g.units.slice(1).filter(A.usesPlace).length} of ${A.places(list, g)} units`;
      rows = c.units.filter((u) => (picking !== "regiment" || A.isHero(u)) && (picking === "regiment" || !u.lead) && hit(`${u.n} ${u.k.join(" ")}`))
        .map((u) => ({ kind: kindOf(u), r: u, p: u.p, sub: [u.m > 1 ? `${u.m} models` : "", ...u.k.filter((k) => ["Unique", "Warmaster", "Wizard", "Priest"].includes(k)), u.going ? "moving to Legends" : ""].filter(Boolean).join(", ") }));
    }
    for (const x of rows) x.why = A.blocked(list, (l) => act(l, x.r.id));
    const yes = rows.filter((x) => !x.why), no = rows.filter((x) => x.why);
    const html = (l) => l.map((x) => row(x.r, x.sub, x.p, x.why)).join("");
    const wasOpen = $("found").querySelector("details")?.open;
    $("found").innerHTML = (picking === "renown" ? html(yes) : [...KINDS, "Other"].map((k) => { const l = yes.filter((x) => x.kind === k); return l.length ? `<h3>${PLURAL[k]}</h3>${html(l)}` : ""; }).join("")) +
      (yes.length ? "" : `<p style="padding-top:20px">${no.length ? "Nothing here can be added right now. See why below." : "No match."}</p>`) +
      (no.length ? `<details${wasOpen || (words.length && !yes.length) ? " open" : ""}><summary>${no.length} not allowed here</summary>${html(no)}</details>` : "");
  }

  function showText(list = current()) {
    picking = null;
    $("picker").innerHTML = `<div class="bar"><div><h2 id="picker-title">List as text</h2><button id="copy-text" data-do="copy">Copy</button><button id="picker-close" data-do="close">Done</button></div></div><textarea id="as-text" readonly aria-label="List as text"></textarea>`;
    $("as-text").value = A.text(list);
    $("picker").showModal();
  }

  function showImport() {
    picking = null;
    $("picker").innerHTML = `<div class="bar"><div><h2 id="picker-title">Import a list</h2><button class="main" id="import-go" data-do="read">Import</button><button id="picker-close" data-do="close">Cancel</button></div><p id="import-help">Paste a list exported from the Age of Sigmar app, or copied from here.</p>${publicNote()}</div><textarea id="as-text" aria-label="The list" aria-describedby="import-help" spellcheck="false"></textarea>`;
    $("picker").showModal();
    $("as-text").focus();
  }
  function readImport() {
    const { list, notes, error } = A.parse($("as-text").value);
    if (error) { $("import-help").textContent = error; $("import-help").className = "bad"; return $("as-text").focus(); }
    $("picker").close();
    create(list);
    if (!notes.length) return toast("List imported");
    $("picker").innerHTML = `<div class="bar"><div><h2 id="picker-title">Imported, with ${notes.length} ${notes.length > 1 ? "things" : "thing"} to check</h2><button id="picker-close" data-do="close">Done</button></div></div><div class="body"><ul class="issues">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div>`;
    $("picker").showModal();
  }

  // ---------- Accounts and syncing ----------

  let account = (C.on && local.get(ACCOUNT)) || null; // { uid, name }
  let trouble = "", limited = false, syncing = null, again = false;
  const live = (r) => usable(r) && !r.gone;
  // Nothing goes to the server until it's saved, deleted, or made public or private.
  const needsSend = (r) => !!r.send && !!(account || r.pub);
  // The browser only holds these until they're saved.
  const unsaved = (r) => C.on && !!r && live(r) && !!(r.dirty || r.fresh) && !r.send;
  const settled = { send: false, dirty: false, base: undefined, fresh: false };

  function sync() {
    if (!C.on) return Promise.resolve();
    for (const r of Object.values(saved)) if (r.send && live(r) && !needsSend(r)) saved[r.id] = { ...r, ...settled };
    keep();
    if (!account && !Object.values(saved).some(needsSend)) return Promise.resolve();
    if (syncing) { again = true; return syncing; }
    return (syncing = (async () => { do { again = false; await syncOnce(); } while (again); })().finally(() => { syncing = null; }));
  }
  async function syncOnce() {
    const before = trouble, seen = () => Object.values(saved).map((r) => `${r.id} ${r.live} ${!r.gone}`).join(), was = seen();
    let changed = false;
    trouble = ""; limited = false;
    try {
      await C.load();
      // Signed out elsewhere, or Google ended it: keep the lists here until they sign in again.
      if (account && C.account()?.uid !== account.uid) trouble = "sign-in";
      else {
        const { lists, all } = account ? await C.pull() : { lists: [] };
        // Anything the account doesn't have has to be saved to it as new.
        if (all) { const has = new Set(lists.map((r) => r.id)); for (const r of Object.values(saved)) if (live(r) && !r.fresh && !has.has(r.id)) saved[r.id] = { ...r, fresh: true, dirty: true, live: false }; }
        for (const r of lists) {
          const mine = saved[r.id], now = C.merge(mine, r);
          // A draft that's older than what another device saved is kept as a list of its own.
          if (mine && live(mine) && (mine.dirty || mine.send) && now.list !== mine.list && A.text(mine.list) !== (r.list && usable(r) ? A.text(r.list) : "")) {
            const id = `${r.id}-${Date.now().toString(36)}`.slice(-40);
            saved[id] = { id, t: mine.t, list: { ...mine.list, name: `${mine.list.name || "List"} (draft)`.slice(0, 80) }, pub: false, pubT: mine.t, dirty: true, fresh: true };
          }
          if (!mine || now.t !== mine.t || now.pub !== mine.pub) { changed = true; if (r.id === openId) undo.length = 0; }
          saved[r.id] = now;
        }
        for (const id of Object.keys(saved)) {
          const r = saved[id];
          if (!needsSend(r) || !(r.gone || usable(r))) continue;
          try {
            await C.push(r);
            const now = saved[id], live = !r.gone && !!r.pub && !r.hold && A.finished(r.list);
            // It may have been changed again while this was on its way.
            saved[id] = now === r ? { ...now, live, ...settled } : { ...now, live, fresh: false, base: now.dirty ? r.list : undefined, send: !!now.gone !== !!r.gone || now.pubT !== r.pubT };
            if (saved[id].send) again = true;
          } catch (e) {
            console.warn("Couldn't send a list", e);
            // Over the day's limit, so it goes back to being a draft.
            if (e.code === "limit") { saved[id] = { ...saved[id], send: false, dirty: true, fresh: true }; limited = true; }
            // Somebody else's list has this id, so give this one another.
            else if (e.code === "taken") { const to = C.newId(); saved[to] = { ...saved[id], id: to }; delete saved[id]; if (openId === id) local.set(OPEN, openId = to); again = true; }
            else trouble ||= e.code || "offline";
          }
        }
      }
    } catch (e) { console.warn("Couldn't sync", e); trouble = e.code || "offline"; }
    keep();
    const typing = document.activeElement?.matches("input:not([type=checkbox]),textarea");
    if ((changed || was !== seen() || before !== trouble || $("sync-state")) && !typing && (route() === null || trouble === "sign-in")) draw();
  }

  const TROUBLE = { "sign-in": "You've been signed out. Sign in again to save these to your account.", refused: "The server couldn't save a list. Your changes are safe in this browser." };
  function accountLine() {
    const unsent = Object.values(saved).some(needsSend);
    const drafts = Object.values(saved).filter(unsaved).length, state = trouble && unsent || trouble === "sign-in" ? TROUBLE[trouble] || "Couldn't reach the server. Your changes are safe in this browser, and will be sent later." : account ? (unsent ? "Saving to your account…" : drafts ? `${drafts} ${drafts > 1 ? "lists have" : "list has"} changes you haven't saved.` : "Your lists are saved to your account.") : "";
    return `<p class="who">${account ? `Signed in as ${esc(account.name)}. ` : ""}<span id="sync-state"${trouble && state ? ' class="bad"' : ""}>${state}</span></p>
      <div class="acts">${trouble === "sign-in" ? `<button class="text" id="sign-in" data-do="sign-in">Sign in again</button>` : ""}${account ? `<button class="text" id="sign-out" data-do="sign-out">Sign out</button><button class="text" id="delete-account" data-do="delete-account">Delete account</button>` : ""}<button class="text" id="about" data-do="about">Privacy</button></div>`;
  }
  const publicNote = () => (C.on ? `<p class="note">New lists are public. Once you save one that's finished and breaks no rules, anyone with an account can find it. You can save ${C.DAILY} new lists a day. ${account ? "You can make any list private." : "To make one private, sign in."}</p>` : "");

  const seenBy = (r) => (r.send ? "Waiting to be saved" : unsaved(r) ? (r.fresh ? "Unsaved draft" : "Unsaved changes") : r.pub ? (r.live ? "Public" : r.hold ? "Copy, not public until you change it" : "Not public yet") : "Private");
  function visibility(r) {
    if (!C.on) return "";
    const ok = A.finished(r.list), draft = unsaved(r) || r.fresh;
    const notYet = "finished, breaks no rules and is saved";
    const say = !r.pub ? (account ? "Private. Only you can see this list." : "Private, and only in this browser until you save it.")
      : r.live ? `Public. Anyone with an account can find this list, and anyone with its link can open it.${draft ? " They see it as you last saved it." : ""}`
      : r.hold ? "This is a copy. It will be public once you change it and save it."
      : !ok ? `This will be public once it's ${notYet}.` : draft ? "This will be public once you save it." : trouble ? "Waiting to be made public." : "Making this public…";
    return `<div class="vis"><span>${say}</span><div class="acts">${r.pub ? `<button class="text" id="link" data-do="link" data-id="${esc(r.id)}"${no(r.live ? "" : draft ? "Save this list to get a link" : "This list gets a link once it's public")}>Copy link</button>` : ""}${r.pub ? `<button class="text" id="private" data-do="private">Make private</button>` : `<button class="text" id="public" data-do="public">Make public</button>`}</div></div>`;
  }
  function setPublic(pub) {
    const r = saved[openId], t = Date.now();
    // On a list that's been saved this happens straight away, along with any other changes.
    saved[openId] = { ...r, t, pub, pubT: t, hold: false, send: !r.fresh, ...(pub ? {} : { live: false }) };
    keep(); draw();
    if (!r.fresh) sync().then(() => { if (limited) toast(LIMIT); });
  }

  const LIMIT = `You've saved ${C.DAILY} new lists today, the most allowed. This one is a draft in this browser, so save it tomorrow.`;
  function saveButton() {
    const r = saved[openId];
    if (!C.on || !r) return "";
    const can = unsaved(r);
    return `${can ? "<span>Not saved</span>" : ""}<button class="main" id="save" data-do="save"${can ? "" : " disabled"}>${can ? "Save" : r.send ? (trouble ? "Waiting" : "Saving…") : "Saved"}</button>`;
  }
  let asking = null; // the list a question about saving is for
  async function save(id) {
    if (trouble === "sign-in") return showSignIn("You've been signed out. Sign in again to save this list.");
    if (!account && !saved[id].pub) {
      asking = id;
      return dialog("Save this list?", `<p>Without an account, the lists you save are public. Anyone with an account can find them once they're finished.</p><p class="acts"><button class="main" id="save-public" data-do="save-public">Save as public</button><button id="save-sign-in" data-do="save-sign-in">Sign in to save it privately</button></p>`, "Cancel");
    }
    saved[id] = { ...saved[id], t: Date.now(), send: true };
    keep(); draw();
    await sync();
    const r = saved[id];
    if (!r || r.gone) return;
    draw();
    // Once, straight after someone sees what saving gets them.
    if (!account && !r.send && !r.dirty && !local.get(ASKED) && !$("picker").open) {
      local.set(ASKED, true);
      return showSignIn("Sign in with Google to open this list on your other devices, make it private and search everyone's public lists. Without an account, clearing this browser's data means you can't change or delete the lists you've saved.", "Saved", "Not now");
    }
    toast(limited && r.dirty ? LIMIT : r.send ? "Couldn't reach the server. It will be saved when you're back online." : r.live && A.finished(r.list) ? "Saved, and public" : "Saved");
  }
  function askToSave() {
    const r = saved[openId];
    dialog("Save your changes?", `<p>${esc(r.list.name || "This list")} has changes you haven't saved.</p><p class="acts"><button class="main" id="leave-save" data-do="leave-save">Save</button><button id="leave-discard" data-do="leave-discard">${r.fresh ? "Delete this list" : "Discard the changes"}</button></p>`, "Keep editing");
  }
  function discard() {
    const r = saved[openId], id = openId;
    $("picker").close();
    show(null);
    if (r.fresh) return actions.delete({ id });
    saved[id] = { ...r, list: r.base, dirty: false, base: undefined };
    keep(); draw(); toast("Changes discarded");
  }
  // Closing the tab. Phones often don't ask, but the draft is there next time.
  addEventListener("beforeunload", (e) => { const r = saved[openId]; if (!leaving && route() === null && ((unsaved(r) && r.dirty) || r?.send)) e.preventDefault(); });

  function dialog(title, body, close = "Done") {
    picking = null;
    $("picker").innerHTML = `<div class="bar"><div><h2 id="picker-title">${title}</h2><button id="picker-close" data-do="close">${close}</button></div></div><div class="body words">${body}<p class="bad" id="dialog-error" role="alert"></p></div>`;
    if (!$("picker").open) $("picker").showModal();
  }
  const failed = (e) => {
    console.warn(e);
    if ($("dialog-error")) $("dialog-error").textContent = "That didn't work. Check your connection and try again.";
  };
  function showSignIn(why = "Sign in to save your lists to an account, so they're on all your devices, and to search public lists.", title = "Sign in", close = "Cancel") {
    const n = Object.values(saved).filter(live).length;
    dialog(title, `<p>${why}</p>${n ? `<p>The ${n > 1 ? `${n} lists` : "list"} in this browser will be added to your account. Lists that aren't public now will stay private.</p>` : ""}<p><button class="main" id="google" data-do="google" disabled>Sign in with Google</button></p><p class="mute">Google shares your name, email address and profile picture. None of them are shown to anyone else. <button class="text" data-do="about">Privacy</button></p>`, close);
    C.load().then(() => { if ($("google")) $("google").disabled = false; }, failed);
  }
  async function signIn(button) {
    button.disabled = true;
    $("dialog-error").textContent = "";
    try { if (syncing) await syncing; leaving = true; await C.signIn(); } catch (e) { leaving = false; button.disabled = false; failed(e); }
  }
  let leaving = false; // on the way to Google, which isn't walking away from a draft
  // Back from Google.
  async function signedIn() {
    const had = account;
    try { if (!(await C.finishSignIn())) { draw(); toast("You weren't signed in"); return sync(); } } catch (e) { console.warn(e); draw(); return toast("Signing in didn't work. Check your connection and try again."); }
    account = C.account();
    local.set(ACCOUNT, account);
    // Everything here is new to the account, unless it's the one they were signed in to.
    if (had?.uid !== account.uid) for (const [id, r] of Object.entries(saved)) {
      // Another account's lists are already saved there, apart from any unsent changes.
      if (had ? r.gone || (!r.dirty && !r.send && usable(r)) : r.gone && !r.send) delete saved[id];
      else if (usable(r)) saved[id] = { ...r, pub: !!r.pub, pubT: r.pubT || 0, send: true };
    }
    keep();
    trouble = "";
    Object.assign(ideas, { found: null, next: null, error: "" });
    draw();
    toast(`Signed in as ${account.name}`);
    await sync();
    if (limited) toast(`Only ${C.DAILY} new lists can be saved a day. The rest are drafts, so save them tomorrow.`);
  }
  const forget = () => {
    for (const [id, r] of Object.entries(saved)) if (r.gone || usable(r)) delete saved[id];
    account = null; trouble = "";
    local.set(ACCOUNT, null); keep(); show(null);
  };
  async function signOut(b, el, lose) {
    const drafts = Object.values(saved).filter(unsaved);
    if (drafts.length && !lose) return dialog("Sign out and lose your changes?", `<p>These have changes you haven't saved: ${drafts.map((r) => esc(r.list.name || armyName(r.list))).join(", ")}.</p><p>Signing out takes your lists off this browser. To keep the changes, go back and save them first.</p><p><button class="main" id="sign-out-lose" data-do="sign-out-lose">Sign out without saving</button></p>`, "Cancel");
    if ($("picker").open) $("picker").close();
    await sync();
    if (trouble || Object.values(saved).some((r) => needsSend(r) && (r.gone || usable(r)))) {
      if (trouble === "sign-in") return showSignIn("Sign in again first, so that your latest changes are saved to your account.");
      return toast("Some changes aren't saved to your account yet, so you're still signed in");
    }
    try { await C.signOut(); forget(); toast("Signed out. Your lists are in your account."); } catch { toast("That didn't work. Try again."); }
  }
  function showDeleteAccount() {
    dialog("Delete your account?", `<p>This deletes your account and every list in it, public and private, on all your devices. It can't be undone.</p><p>To keep a list, open it and use Copy as text first.</p><p><button class="main" id="delete-yes" data-do="delete-account-yes" disabled>Delete my account and lists</button></p>`, "Cancel");
    C.load().then(() => { if ($("delete-yes")) $("delete-yes").disabled = false; }, failed);
  }
  async function deleteAccount(button) {
    button.disabled = true;
    try { if (syncing) await syncing; await C.deleteAccount(); forget(); $("picker").close(); toast("Your account and lists are deleted"); } catch (e) { button.disabled = false; failed(e); }
  }
  function showAbout() {
    dialog("Privacy", `
      <h3>Without an account</h3><p>Lists you save are kept in the site's database, and are public once they're finished. This browser holds your unsaved changes, and is the only place you can change or delete those lists from. If you clear this site's data you lose that, so sign in to keep control of them.</p>
      <h3>With an account</h3><p>Google gives this site your name, email address and profile picture. They're used only to sign you in. Lists you save go to your account, and private ones can only be opened by you and whoever runs this site.</p>
      <h3>Public lists</h3><p>Anyone with an account can find a public list, and anyone with its link can open it. They can see its name and tags, and copy it. It doesn't show who made it, so leave out anything personal. Making a list private or deleting it takes it out of the search, but not out of copies people have made.</p>
      <h3>Where it's kept</h3><p>In a database hosted by Supabase, which also receives your IP address when you search, save, sign in or open a public list. There are no adverts or tracking.</p>
      <h3>Statistics</h3><p>Whoever runs this site can use saved lists, public and private, to see things like which armies and units are popular.</p>
      <h3>Deleting it</h3><p>Delete account, on the start page, removes your account and every list in it. For anything else, <a href="https://github.com/TimGibbs/aos-list-builder/issues">ask on GitHub</a>.</p>`);
  }

  // ---------- Searching public lists ----------

  // "#ideas" is the search, and "#ideas/" and an id is one list. Null: neither.
  const route = () => { const m = C.on && location.hash.match(/^#ideas(?:\/([\w-]+))?$/); return m ? m[1] || "" : null; };
  function leaveIdeas() { if (route() !== null) history.pushState(null, "", location.pathname + location.search); }
  const ideas = { army: "", season: "", points: "", tag: "", units: [], name: "", typed: "", found: null, next: null, busy: false, error: "", one: null };
  let names;
  const pickable = () => (names ||= A.searchable().map((n) => ({ n, plain: ` ${A.slug(n)}` })));
  function ideaHints() {
    const q = A.slug(ideas.typed);
    if (q.length < 2) return "";
    const hit = pickable().filter((x) => q.split(" ").every((w) => x.plain.includes(` ${w}`))).slice(0, 6);
    return `${hit.map(({ n }) => `<button class="text" data-do="idea-unit" data-unit="${esc(n)}">With ${esc(n)}</button>`).join("")}<button class="text" data-do="idea-name">“${esc(ideas.typed.trim())}” in the list's name</button>`;
  }
  let asked = 0;
  async function searchIdeas(more) {
    const mine = ++asked;
    Object.assign(ideas, { busy: true, error: "" }, more ? {} : { found: null, next: null });
    draw();
    try {
      const { lists, next } = await C.search(ideas, more ? ideas.next : null);
      if (mine !== asked) return;
      ideas.found = [...(more ? ideas.found : []), ...lists]; ideas.next = next;
    } catch (e) { console.warn(e); if (mine !== asked) return; ideas.error = ideaError(e); }
    ideas.busy = false;
    if (route() === "") draw();
  }
  const ideaError = (e) => (e.code === "sign-in" ? "You've been signed out. Sign in again from Your lists." : "Couldn't reach the public lists. Check your connection and try again.");
  async function openIdea(sid) {
    ideas.one = { id: sid, busy: true };
    let got;
    try { got = (await C.one(sid)) || { id: sid, error: "This list isn't public at the moment, or uses units this version doesn't have." }; } catch (e) { console.warn(e); got = { id: sid, error: ideaError(e), retry: true }; }
    if (route() === sid) { ideas.one = got; draw(); }
  }

  const summary = (list) => `${esc(armyName(list))}, ${num(A.points(list).total)}/${num(list.limit)}, ${A.seasonOf(list).id}`;
  const short = (u) => A.unitOf(u).n.replace(/ \(Hero\)$/, "");
  const counted = (us) => { const n = new Map(); for (const u of us) n.set(short(u), (n.get(short(u)) || 0) + 1); return [...n].map(([s, c]) => (c > 1 ? `${c} x ${s}` : s)).join(", "); };
  const tagList = (list) => (tagsOf(list).length ? `<span class="tags">${tagsOf(list).map((t) => `<i>${t}</i>`).join(" ")}</span>` : "");
  function ideasPage() {
    const sid = route();
    if (sid) {
      if (ideas.one?.id !== sid) openIdea(sid);
      return ideaPage(ideas.one);
    }
    if (!account || trouble === "sign-in") {
      dress();
      $("app").innerHTML = `<section class="band start"><nav><button id="home" data-do="ideas-home">Your lists</button></nav><h1>Public lists</h1><p>Sign in to search everyone's public lists by army, season, points, tag, unit or name.</p><div class="acts go"><button class="main" id="sign-in" data-do="sign-in">Sign in</button></div></section>${FOOTER}`;
      return;
    }
    if (!ideas.found && !ideas.busy && !ideas.error) { searchIdeas(); return; }
    const pick = (k, title, any, rows) => `<label class="field" for="idea-${k}"><span>${title}</span><select id="idea-${k}" data-idea="${k}"><option value="">${any}</option>${rows}</select></label>`;
    const option = (k, v, n) => `<option value="${v}"${ideas[k] === String(v) ? " selected" : ""}>${esc(n)}</option>`;
    dress();
    $("app").innerHTML = `
      <section class="band start">
        <nav><button id="home" data-do="ideas-home">Your lists</button></nav>
        <h1>Public lists</h1><p>Newest first. Open one to see it in full or copy it.</p>
        <div class="filters">
          ${pick("army", "Army", "Any army", ["Chaos", "Death", "Destruction", "Order"].map((ga) => `<optgroup label="${ga}">${D.armies.filter((a) => a.ga === ga).sort((a, b) => a.n.localeCompare(b.n)).map((a) => option("army", a.id, a.n)).join("")}</optgroup>`).join(""))}
          ${pick("season", "Season", "Any season", [...D.seasons].reverse().map((s) => option("season", s.id, s.id)).join(""))}
          ${pick("points", "Points", "Any size", [1000, 1500, 2000, 2500, 3000].map((n) => option("points", n, n)).join(""))}
        </div>
        <label class="field" for="idea-find"><span>Unit or list name</span><input id="idea-find" type="search" autocomplete="off" enterkeyhint="search" value="${esc(ideas.typed)}" placeholder="Such as Liberators"></label>
        <div id="idea-hints" class="acts">${ideaHints()}</div>
        ${ideas.units.length || ideas.name ? `<div class="acts chosen">${ideas.units.map((n) => `<button class="text" aria-pressed="true" data-do="idea-drop" data-unit="${esc(n)}" aria-label="Remove ${esc(n)}">${esc(n)} ✕</button>`).join("")}${ideas.name ? `<button class="text" aria-pressed="true" data-do="idea-drop" aria-label="Remove the name">“${esc(ideas.name)}” in its name ✕</button>` : ""}</div>` : ""}
        ${tagRow(TAGS, [ideas.tag], "idea-tag", "Show lists tagged")}
      </section>
      <main class="band" aria-live="polite"><ul class="saved">${(ideas.found || []).map(({ id, list }) => `<li class="card ${theme(A.armies.get(list.army))}"><button class="open" id="idea-${esc(id)}" data-do="idea" data-id="${esc(id)}"><b>${esc(list.name || A.armies.get(list.army).n)}</b>${summary(list)}<small class="seen">${esc(counted(A.everyUnit(list)))}</small><small class="seen">${date(list.dated)}</small>${oldPoints(list)}${tagList(list)}</button></li>`).join("")}</ul>
      ${ideas.busy ? `<p class="wait">Searching…</p>` : ideas.error ? `<p class="wait bad">${ideas.error} <button class="text" data-do="idea-again">Try again</button></p>` : ideas.next ? `<div class="new"><button id="idea-more" data-do="idea-more">Show more</button></div>` : ideas.found?.length ? "" : `<p class="wait">No public lists match. Try taking something out of the search.</p>`}</main>${FOOTER}`;
  }
  function ideaPage(x) {
    const list = x?.list, nav = `<nav><button id="ideas-back" data-do="ideas-back">Search</button><button id="home" data-do="ideas-home">Your lists</button></nav>`;
    dress(list && A.armies.get(list.army));
    if (!list) { $("app").innerHTML = `<section class="band start">${nav}<p class="wait">${x?.error ? esc(x.error) : "Opening the list…"}${x?.retry ? ` <button class="text" data-do="idea-again">Try again</button>` : ""}</p></section>${FOOTER}`; return; }
    const c = A.choices(list), name = (l, id) => l.find((r) => r.id === id)?.n, extras = c.tables.flatMap((t) => t.o), issues = A.check(list), r = list.renown && A.renown.get(list.renown.id);
    const unit = (u, i, ally) => `<div class="unit${i === 0 ? " led" : ""}"><div class="line"><b>${(A.unitOf(u).m || 1) * (u.x2 ? 2 : 1) > 1 ? `${(A.unitOf(u).m || 1) * (u.x2 ? 2 : 1)} ` : ""}${esc(short(u))}</b><span class="pts">${ally ? "" : num(A.unitPoints(u))}</span></div>${[...(u.key === list.general ? ["General"] : []), ...(u.x2 ? ["Reinforced"] : []), ...gearLines(list, u), ...u.e.map((id) => name(extras, id))].length ? `<p class="picked">${esc([...(u.key === list.general ? ["General"] : []), ...(u.x2 ? ["Reinforced"] : []), ...gearLines(list, u), ...u.e.map((id) => name(extras, id))].join(", "))}</p>` : ""}</div>`;
    const group = (title, units, leads, ally) => `<section class="reg"><div class="head"><h3>${title}</h3></div>${units.map((u, i) => unit(u, leads ? i : 1, ally)).join("")}</section>`;
    const facts = [["Battle formation", name(c.formations, list.formation)], ...Object.keys(LORES).map((k) => [LORES[k], name(c[k], list.lores[k])]), ["Faction terrain", name(c.terrain, list.terrain)], ["Battle tactics cards", list.cards.map((id) => name(c.cards, id)).join(", ")], ["Great Plan", list.army === A.SERAPHON && list.stages.filter(Boolean).join(", ")]].filter(([, v]) => v);
    $("app").innerHTML = `
      <section class="band start">${nav}
        <h1>${esc(list.name || A.armies.get(list.army).n)}</h1><p>${summary(list)}${list.dated ? `, ${date(list.dated)}` : ""}</p>${tagList(list)}
        <div class="acts go"><button class="main" id="idea-take" data-do="idea-take">Copy to your lists</button><button id="idea-text" data-do="idea-text">Copy as text</button><button id="idea-link" data-do="link" data-id="${esc(x.id)}">Copy link</button></div>
        ${pointsNotice(list)}
        ${issues.length ? `<p class="bad">This was finished when it was made, but the points or rules have changed since: ${esc(issues[0].msg)}.</p>` : ""}
        ${facts.length ? `<dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
      </section>
      <main class="band cols one"><div>${list.regiments.map((g) => group(g.units[0].key === list.general ? "General's regiment" : `${esc(short(g.units[0]))}'s regiment`, g.units, true)).join("")}${r ? group(`${esc(r.n)}, ${num(A.points(list).renown)} points`, list.renown.units, false, true) : ""}${list.aux.length ? group("Auxiliary units", list.aux) : ""}</div></main>${FOOTER}`;
  }

  // ---------- Events ----------

  const actions = {
    start: (b) => create(A.newList(b.id, size, legends || undefined, season), { dirty: false }),
    open: (b) => show(b.id),
    // Keeps the tapped row still while the pinned section above it changes.
    pin: (b, { id }) => {
      const was = $(id).getBoundingClientRect().top, now = pins();
      local.set(PINS, now.includes(b.id) ? now.filter((x) => x !== b.id) : [...now, b.id]);
      draw();
      if ($(id)) scrollBy(0, $(id).getBoundingClientRect().top - was);
      else ($(`pin-home-${b.id}`) || document.querySelector(`[data-do=pin][data-id="${b.id}"]`))?.focus({ preventScroll: true });
    },
    tag: (b) => change((l) => { l.tags = TAGS.filter((t) => tagsOf(l).includes(t) !== (t === b.tag)); }),
    only: (b) => { only = only === b.tag ? "" : b.tag; draw(); },
    rename: (b) => { show(b.id); $("name").focus(); $("name").select(); },
    repoint: () => change(A.stamp),
    home: () => {
      const r = saved[openId];
      if (unsaved(r) && r.dirty) return askToSave();
      if (unsaved(r)) { delete saved[openId]; keep(); } // started, but nothing in it
      show(null);
    },
    "save-card": (b) => save(b.id),
    "save-public": () => { const id = asking, t = Date.now(); $("picker").close(); saved[id] = { ...saved[id], pub: true, pubT: t }; save(id); },
    "save-sign-in": () => showSignIn("Sign in to save this list privately."),
    save: () => save(openId),
    "leave-save": () => { const id = openId; $("picker").close(); show(null); save(id); },
    "leave-discard": discard,
    "sign-out-lose": () => signOut(null, null, true),
    duplicate: (b) => { const l = structuredClone(saved[b.id].list); l.name = `${l.name || A.armies.get(l.army).n} copy`; create(l, { pub: !!saved[b.id].pub, hold: true }); },
    delete: (b) => { const r = saved[b.id]; saved[b.id] = { id: b.id, t: Date.now(), gone: true, pub: r.pub, pubT: r.pubT, send: C.on && !r.fresh }; undoDelete = r; keep(); sync(); draw(); $("toast").innerHTML = `List deleted. <button class="text" data-do="restore" style="pointer-events:auto">Undo</button>`; $("toast").className = "on"; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($("toast").className = ""), 7000); },
    restore: () => { if (undoDelete) { const r = undoDelete; saved[r.id] = r.fresh || !C.on ? r : { ...r, t: Date.now(), live: false, send: true }; keep(); sync(); undoDelete = null; $("toast").className = ""; draw(); } },
    undo: () => { const u = undo.pop(); if (u) commit(u.list); },
    text: () => showText(),
    import: showImport,
    read: readImport,
    copy: () => navigator.clipboard.writeText($("as-text").value).then(() => toast("Copied"), () => { $("as-text").select(); toast("Select the text and copy it"); }),
    close: () => $("picker").close(),
    pick: (b) => openPicker(b.what),
    take: (b) => {
      const what = picking;
      if (what === "regiment") change((l) => A.addRegiment(l, b.id));
      else if (what === "aux") change((l) => A.addAux(l, b.id));
      else if (what === "renown") change((l) => A.setRenown(l, b.id));
      else change((l) => A.addMember(l, what, b.id));
      if (what === "regiment" || what === "renown") $("picker").close();
      else { toast(`${(D.units.find((u) => u.id === b.id)).n} added`); const g = current().regiments.find((g) => g.key === what); if (g && g.units.slice(1).filter(A.usesPlace).length >= A.places(current(), g) && !$("found").querySelector(":scope > button")) $("picker").close(); }
    },
    again: (b) => change((l) => (b.where === "aux" ? A.addAux(l, b.id) : A.addMember(l, b.where, b.id))),
    remove: (b) => change((l) => A.remove(l, b.key)),
    "no-renown": () => change((l) => A.setRenown(l, null)),
    general: (b) => change((l) => { l.general = b.key; }),
    reinforce: (b) => change((l) => A.setReinforced(l, b.key, !unitIn(l, b.key).x2)),
    expand: (b) => { expanded.has(b.key) ? expanded.delete(b.key) : expanded.add(b.key); draw(); },
    gear: (b) => change((l) => {
      const u = unitIn(l, b.key), g = A.gearFor(l, u).find((g) => g.id === b.g), n = +b.n;
      setGear(u, b.g, b.id, n);
      // Where every model must have one of the options, the others make up the number.
      let over = Object.values(u.g[b.g]).reduce((x, y) => x + y, 0) - A.gearMax(g, u);
      if (g.must) for (const o of g.o) if (o.id !== b.id) {
        const was = u.g[b.g][o.id] || 0, now = over > 0 ? Math.max(0, was - over) : was - over;
        u.g[b.g][o.id] = now; over -= was - now;
      }
    }),
    ideas: () => { location.hash = "ideas"; },
    "ideas-home": () => show(null),
    "ideas-back": () => { location.hash = "ideas"; },
    idea: (b) => { location.hash = `ideas/${b.id}`; },
    "idea-tag": (b) => { ideas.tag = ideas.tag === b.tag ? "" : b.tag; searchIdeas(); },
    "idea-unit": (b) => { if (!ideas.units.includes(b.unit)) ideas.units.push(b.unit); ideas.typed = ""; searchIdeas(); },
    "idea-name": () => { ideas.name = ideas.typed.trim(); ideas.typed = ""; searchIdeas(); },
    "idea-drop": (b) => { if (b.unit) ideas.units = ideas.units.filter((n) => n !== b.unit); else ideas.name = ""; searchIdeas(); },
    "idea-more": () => searchIdeas(true),
    "idea-again": () => { ideas.one = null; if (route()) draw(); else searchIdeas(); },
    "idea-take": () => { const l = structuredClone(ideas.one.list); create(l, { hold: true }); toast("Copied to your lists"); },
    "idea-text": () => showText(ideas.one.list),
    link: (b) => navigator.clipboard.writeText(`${location.href.split("#")[0]}#ideas/${b.id}`).then(() => toast("Link copied"), () => toast("This browser won't let the page copy")),
    public: () => setPublic(true),
    private: () => (account ? setPublic(false) : showSignIn("To make a list private, sign in. It's then saved to your account, where only you can see it.")),
    "sign-in": () => showSignIn(),
    google: (b, el) => signIn(el),
    "sign-out": signOut,
    about: showAbout,
    "delete-account": showDeleteAccount,
    "delete-account-yes": (b, el) => deleteAccount(el)
  };
  let undoDelete = null;

  addEventListener("click", (e) => {
    if (e.target === $("picker")) return $("picker").close();
    const b = e.target.closest("[data-do]");
    if (!b || b.disabled) return;
    if (b.getAttribute("aria-disabled")) toast(b.title); else actions[b.dataset.do](b.dataset, b);
  });
  addEventListener("toggle", (e) => {
    const id = e.target.dataset?.fold;
    if (!id) return;
    if (e.target.open) folds.add(id); else folds.delete(id);
    local.set(FOLDS, [...folds]);
  }, true);
  addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "idea-find") { ideas.typed = t.value; $("idea-hints").innerHTML = ideaHints(); }
    if (t.id === "find") { find = t.value; drawPicker(); }
    if (t.id === "name") typed((l) => { l.name = t.value; });
    if (t.dataset.stage) typed((l) => { l.stages[+t.dataset.stage] = t.value; });
  });
  addEventListener("change", (e) => {
    const t = e.target, v = t.value || null;
    if (t.dataset.idea) { ideas[t.dataset.idea] = t.value; searchIdeas(); }
    else if (t.id === "size") size = +t.value;
    else if (t.id === "season") { season = t.value; draw(); }
    else if (t.id === "list-season") change((l) => A.setSeason(l, t.value));
    else if (t.id === "legends") { legends = t.checked; draw(); }
    else if (t.id === "limit") { const n = Math.round(+t.value); if (n >= 100 && n <= 20000) change((l) => { l.limit = n; }); else draw(); }
    else if (t.id === "use-legends") change((l) => { l.legends = t.checked; });
    else if (t.id === "formation" || t.id === "terrain") change((l) => { l[t.id] = v; });
    else if (t.id in LORES) change((l) => { l.lores[t.id] = v; });
    else if (t.dataset.card) change((l) => { l.cards = t.checked ? [...l.cards, t.dataset.card] : l.cards.filter((c) => c !== t.dataset.card); });
    else if (t.dataset.ren) change((l) => { if (t.checked) l.renown.units.push(A.newUnit(l, t.dataset.ren)); else l.renown.units = l.renown.units.filter((u) => u.id !== t.dataset.ren); });
    else if (t.dataset.stage) draw();
    else if (t.id.startsWith("enh-")) { const [, key] = t.id.split("-"); change((l) => { const u = unitIn(l, key), tables = A.tablesFor(l, u); setEnhancement(u, tables.find((x) => t.id === `enh-${key}-${x.type.replace(/\W/g, "_")}`).type, v, tables); }); }
    else if (t.id.startsWith("gear-")) { const [, key, ...g] = t.id.split("-"); change((l) => { unitIn(l, key).g[g.join("-")] = v ? { [v]: 1 } : {}; }); }
  });
  addEventListener("keydown", (e) => { if (e.target.id === "name" && e.key === "Enter") e.target.blur(); if (e.target.id === "idea-find" && e.key === "Enter") $("idea-hints").querySelector("button")?.click(); });
  $("picker").addEventListener("close", () => { picking = null; });

  addEventListener("hashchange", () => { $("picker").close(); draw(); scrollTo(0, 0); });
  addEventListener("popstate", () => draw());
  addEventListener("online", () => sync());
  // Coming back fetches changes from other devices.
  addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });

  draw();
  if (C.returning()) signedIn(); else sync();

  // Browsers hold on to the page for a while, so look for a newer one on
  // opening it or coming back to it. index.html names each file's version.
  const versions = (doc) => [...doc.querySelectorAll("script[src],link[href]")].map((e) => e.getAttribute("src") || e.getAttribute("href")).filter((f) => f.includes("?v=")).join();
  const mine = versions(document);
  async function update() {
    if (!location.protocol.startsWith("http") || document.hidden) return;
    try {
      const res = await fetch(location.href, { cache: "no-cache" });
      if (!res.ok) return;
      const live = versions(new DOMParser().parseFromString(await res.text(), "text/html"));
      // Once for each version, and never under an open dialog, which may hold typing.
      if (live === mine || sessionStorage.getItem("aos-update") === live || document.querySelector("dialog[open]") || unsaved(saved[openId]) || syncing) return;
      sessionStorage.setItem("aos-update", live);
      location.reload();
    } catch { /* offline, or storage blocked: carry on with this version */ }
  }
  addEventListener("visibilitychange", update);
  update();
}
