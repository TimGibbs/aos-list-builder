// The page: draws the open list and turns clicks into changes. The rules are in rules.js.
{
  const A = AOS, D = AOS_DATA, $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const num = (n) => n.toLocaleString("en-GB");
  const LORES = { spell: "Spell lore", prayer: "Prayer lore", manifestation: "Manifestation lore" };
  const STORE = "aos-lists-v1", OPEN = "aos-open-v1", PINS = "aos-pins-v1", FOLDS = "aos-folds-v1";
  const TAGS = ["Tournament", "Competitive", "Friendly", "Narrative", "Doubles"]; // only labels: they change no rules

  // ---------- Saved lists ----------
  // { id: { id, t: last change, gone, list } }, kept in this browser only.

  const local = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast("This browser isn't letting the page save your lists"); } }
  };
  const usable = (r) => r && r.id && (r.gone || (r.list && A.armies.has(r.list.army) && A.everyUnit(r.list).every((u) => A.unitOf(u))));
  let saved = local.get(STORE) || {};
  let openId = local.get(OPEN);
  const keep = () => local.set(STORE, saved);

  // ---------- Changes ----------

  const current = () => { const r = saved[openId]; return usable(r) && !r.gone ? r.list : null; };
  const undo = [];
  const expanded = new Set();
  function commit(list, quiet) {
    saved[openId] = { ...saved[openId], id: openId, t: Date.now(), list };
    keep();
    if (!quiet) draw();
  }
  function change(f) {
    const list = structuredClone(current());
    undo.push({ id: openId, list: current() });
    if (undo.length > 50) undo.shift();
    f(list);
    commit(list);
  }
  const typed = (f) => { const l = structuredClone(current()); f(l); commit(l, true); };
  const show = (id) => { openId = id; local.set(OPEN, id); undo.length = 0; expanded.clear(); draw(); scrollTo(0, 0); };
  const create = (list) => { const id = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`; saved[id] = { id, t: Date.now(), list }; keep(); show(id); };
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
  const tagRow = (tags, on, act, title) => `<div class="tags" role="group" aria-label="${title}">${act === "only" ? `<span class="mute">Show</span>` : ""}${tags.map((t) => `<button class="text" id="${act}-${t}" data-do="${act}" data-tag="${t}" aria-pressed="${on.includes(t)}">${t}</button>`).join("")}</div>`;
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
  function startPage() {
    const pinned = pins();
    const tops = pinned.map((id) => A.armies.get(id)).sort((a, b) => a.n.localeCompare(b.n));
    const mine = Object.values(saved).filter((r) => !r.gone && usable(r)).sort((a, b) => b.t - a.t);
    const used = TAGS.filter((t) => mine.some((r) => tagsOf(r.list).includes(t)));
    if (!used.includes(only)) only = "";
    const stale = Object.values(saved).filter((r) => !r.gone && !usable(r)).length;
    const visible = D.armies.filter((a) => legends || !a.leg);
    dress();
    $("app").innerHTML = `
      <section class="band start">
        <h1>List Builder</h1><p>Age of Sigmar 4th edition</p>
        ${mine.length ? `<h2>Your lists</h2>${used.length ? tagRow(used, [only], "only", "Show lists tagged") : ""}<ul class="saved">${mine.filter((r) => !only || tagsOf(r.list).includes(only)).map(({ id, list }) => `<li class="card ${theme(A.armies.get(list.army))}"><button class="open" id="open-${id}" data-do="open" data-id="${id}"><b>${esc(list.name || A.armies.get(list.army).n)}</b>${esc(armyName(list))}, ${num(A.points(list).total)}/${num(list.limit)}${A.seasonOf(list).id === D.seasons.at(-1).id ? "" : `, ${A.seasonOf(list).id}`}${tagsOf(list).length ? `<span class="tags">${tagsOf(list).map((t) => `<i>${t}</i>`).join(" ")}</span>` : ""}</button><div class="acts"><button class="text" id="ren-${id}" data-do="rename" data-id="${id}">Rename</button><button class="text" id="copy-${id}" data-do="duplicate" data-id="${id}">Copy</button><button class="text" id="del-${id}" data-do="delete" data-id="${id}">Delete</button></div></li>`).join("")}</ul><h2>Start another</h2>` : "<h2>Start a list</h2>"}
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
        <div class="top"><div class="title"><label for="name">List name</label><input id="name" placeholder="Name this list" autocomplete="off" enterkeyhint="done" maxlength="80" value="${esc(list.name)}"><p>${esc(armyName(list))}</p>${tagRow(TAGS, tagsOf(list), "tag", "Tags")}</div>
        <div class="sum"><strong>${num(total)}</strong> of ${num(list.limit)} points</div></div>
        <div class="meter"><i style="width:${Math.min(100, (total / list.limit) * 100)}%"></i></div>
      </header>
      <div id="status" class="band${over > 0 ? " over" : ""}" role="status"><span>${status}</span><span>${over > 0 ? `${num(over)} over` : `${num(list.limit - total)} left`}</span></div>
      <main class="band cols"><div>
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
    if (list) listPage(list); else startPage();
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

  function showText() {
    picking = null;
    $("picker").innerHTML = `<div class="bar"><div><h2 id="picker-title">List as text</h2><button id="copy-text" data-do="copy">Copy</button><button id="picker-close" data-do="close">Done</button></div></div><textarea id="as-text" readonly aria-label="List as text"></textarea>`;
    $("as-text").value = A.text(current());
    $("picker").showModal();
  }

  function showImport() {
    picking = null;
    $("picker").innerHTML = `<div class="bar"><div><h2 id="picker-title">Import a list</h2><button class="main" id="import-go" data-do="read">Import</button><button id="picker-close" data-do="close">Cancel</button></div><p id="import-help">Paste a list exported from the Age of Sigmar app, or copied from here.</p></div><textarea id="as-text" aria-label="The list" aria-describedby="import-help" spellcheck="false"></textarea>`;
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

  // ---------- Events ----------

  const actions = {
    start: (b) => create(A.newList(b.id, size, legends || undefined, season)),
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
    home: () => show(null),
    duplicate: (b) => { const l = structuredClone(saved[b.id].list); l.name = `${l.name || A.armies.get(l.army).n} copy`; create(l); },
    delete: (b) => { const r = saved[b.id]; saved[b.id] = { id: b.id, t: Date.now(), gone: true }; undoDelete = r; keep(); draw(); $("toast").innerHTML = `List deleted. <button class="text" data-do="restore" style="pointer-events:auto">Undo</button>`; $("toast").className = "on"; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($("toast").className = ""), 7000); },
    restore: () => { if (undoDelete) { saved[undoDelete.id] = { ...undoDelete, t: Date.now() }; keep(); undoDelete = null; $("toast").className = ""; draw(); } },
    undo: () => { const u = undo.pop(); if (u) commit(u.list); },
    text: showText,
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
    })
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
    if (t.id === "find") { find = t.value; drawPicker(); }
    if (t.id === "name") typed((l) => { l.name = t.value; });
    if (t.dataset.stage) typed((l) => { l.stages[+t.dataset.stage] = t.value; });
  });
  addEventListener("change", (e) => {
    const t = e.target, v = t.value || null;
    if (t.id === "size") size = +t.value;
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
  addEventListener("keydown", (e) => { if (e.target.id === "name" && e.key === "Enter") e.target.blur(); });
  $("picker").addEventListener("close", () => { picking = null; });

  draw();

  // Browsers hold on to the page for a while, so look for a newer one on
  // opening it or coming back to it. index.html names each file's version.
  const versions = (doc) => [...doc.querySelectorAll("script[src],link[href]")].map((e) => e.getAttribute("src") || e.getAttribute("href")).join();
  const mine = versions(document);
  async function update() {
    if (!location.protocol.startsWith("http") || document.hidden) return;
    try {
      const res = await fetch(location.href, { cache: "no-cache" });
      if (!res.ok) return;
      const live = versions(new DOMParser().parseFromString(await res.text(), "text/html"));
      // Once for each version, and never under an open dialog, which may hold typing.
      if (live === mine || sessionStorage.getItem("aos-update") === live || document.querySelector("dialog[open]")) return;
      sessionStorage.setItem("aos-update", live);
      location.reload();
    } catch { /* offline, or storage blocked: carry on with this version */ }
  }
  addEventListener("visibilitychange", update);
  update();
}
