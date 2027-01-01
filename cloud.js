// Accounts and public lists. This is the only file that knows about Supabase: app.js
// uses the functions at the end, and the database's side is in database/.
// Supabase is only contacted once it's needed, so other visitors never reach it.
(() => {
  const config = globalThis.AOS_SUPABASE, LIBRARY = "vendor/supabase-2.121.0.js";
  const DAILY = 20, PAGE = 25; // both also in database/001-setup.sql, which is what enforces them
  const MOVE = "aos-move-v1", LEFT = "aos-signing-in-v1";
  let db, session = null;

  const fail = (code, cause) => Object.assign(new Error(code), { code, cause });
  const KNOWN = ["sign-in", "limit", "taken"];
  const check = ({ data, error }) => {
    if (!error) return data;
    throw fail(KNOWN.includes(error.message) ? error.message : error.code ? "refused" : "offline", error);
  };
  const call = async (name, args) => check(await db.rpc(name, args));

  let loading;
  const load = () => (loading ||= (async () => {
    if (!globalThis.supabase) await new Promise((yes, no) => {
      const s = document.createElement("script");
      Object.assign(s, { src: LIBRARY, onload: yes, onerror: () => { s.remove(); no(fail("offline")); } });
      document.head.append(s);
    });
    db ||= supabase.createClient(config.url, config.key, { auth: { flowType: "pkce" } });
    const { data, error } = await db.auth.getSession();
    if (error && error.name === "AuthRetryableFetchError") throw fail("offline", error);
    session = data?.session || null;
    db.auth.onAuthStateChange((_, now) => { session = now; });
  })().catch((e) => { loading = null; throw e; }));

  // An account is a Google sign-in. Without one, a browser that publishes a list gets
  // an anonymous id, so that it can change or remove that list later.
  const account = () => {
    const u = session?.user;
    return u && !u.is_anonymous ? { uid: u.id, name: u.user_metadata?.full_name || u.user_metadata?.name || u.email || "your account" } : null;
  };

  const newId = () => `l${Date.now().toString(36)}${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("")}`;

  // One list, as this browser and the account each have it. The newest version wins.
  // Whether it's public is settled apart from that, by whichever changed it last, so
  // that editing on one device can't undo making it private on another.
  // `dirty` is changes not saved yet, and `send` is something still to be sent.
  function merge(mine, theirs) {
    if (!mine) return theirs;
    const newer = theirs.t > mine.t || (theirs.t === mine.t && !mine.dirty);
    const body = newer ? theirs : mine;
    const see = (mine.pubT || 0) > (theirs.pubT || 0) ? mine : theirs;
    return {
      id: mine.id, t: body.t, list: body.list, gone: body.gone, hold: body.hold, pub: see.pub, pubT: see.pubT, live: theirs.live && !!see.pub,
      dirty: !newer && !!mine.dirty, base: !newer && mine.dirty ? theirs.list : undefined, send: newer ? see === mine : !!mine.send
    };
  }

  // ---------- Lists ----------

  let seen = null, seenFor = null; // the newest change fetched so far
  async function pull() {
    const { uid } = account();
    if (seenFor !== uid) { seen = null; seenFor = uid; }
    const all = !seen, rows = [];
    // The API gives at most 1,000 rows at a time.
    for (let from = 0; ; from += 1000) {
      const got = check(await db.rpc("my_lists", { p_since: seen }).order("id").range(from, from + 999));
      rows.push(...got);
      if (got.length < 1000) break;
    }
    // A few seconds' overlap, in case two devices saved at once.
    for (const r of rows) { const at = new Date(new Date(r.updated_at) - 5000).toISOString(); if (!seen || at > seen) seen = at; }
    return { all, lists: rows.map((r) => ({
      id: r.id, t: r.edited_ms, list: r.is_deleted ? undefined : r.body, gone: r.is_deleted, pub: r.is_public, pubT: r.visibility_ms, hold: r.is_copy,
      live: r.is_public && r.is_finished && !r.is_copy && !r.is_deleted
    })) };
  }

  // Saves or deletes one list. Needs an account unless the list is public.
  async function push(r) {
    if (!session) {
      const { data, error } = await db.auth.signInAnonymously();
      if (error) throw fail(error.status === 429 ? "limit" : error.status ? "refused" : "offline", error);
      session = data.session;
    }
    if (r.gone) return call("delete_list", { p_id: r.id, p_edited: r.t });
    return call("save_list", {
      p_id: r.id, p_body: r.list, p_points: AOS.points(r.list).total, p_public: !!r.pub, p_finished: AOS.finished(r.list), p_copy: !!r.hold,
      p_edited: r.t, p_visibility: r.pubT || 0
    });
  }

  const read = (id, body) => { const list = AOS.clean(body); return list && { id, list }; };
  // Public lists that match everything asked for, newest first.
  async function search({ army, season, points, tag, units, name }, after) {
    await load();
    const rows = await call("search_lists", {
      p_army: army || null, p_season: season || null, p_points: +points || null, p_tag: tag || null, p_contains: units?.length ? units : null, p_name: name || null,
      p_before: after?.published_at || null, p_before_id: after?.id || null
    });
    return { lists: rows.map((r) => read(r.id, r.body)).filter(Boolean), next: rows.length === PAGE ? rows.at(-1) : null };
  }
  async function one(id) {
    await load();
    const body = await call("get_list", { p_id: id });
    return body && read(id, body);
  }

  // ---------- Signing in and out ----------

  // Goes to Google and comes back to this page, where finishSignIn takes over.
  async function signIn() {
    if (session?.user.is_anonymous) localStorage.setItem(MOVE, await call("start_move"));
    localStorage.setItem(LEFT, location.hash || "#");
    const { error } = await db.auth.signInWithOAuth({ provider: config.provider || "google", options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } } });
    if (error) throw fail("refused", error);
  }
  const returning = () => !!config && localStorage.getItem(LEFT) !== null && /[?&#](code|error)=/.test(location.search + location.hash);
  // Gives true if they're now signed in, or false if they turned back.
  async function finishSignIn() {
    const back = localStorage.getItem(LEFT);
    try {
      await load();
      const move = localStorage.getItem(MOVE);
      if (account() && move) await call("finish_move", { p_code: move });
      return !!account();
    } finally {
      localStorage.removeItem(LEFT);
      localStorage.removeItem(MOVE);
      history.replaceState(null, "", location.pathname + (back.startsWith("#ideas") ? back : ""));
    }
  }
  async function signOut() {
    const { error } = await db.auth.signOut({ scope: "local" });
    if (error) throw fail("offline", error);
    session = null; seenFor = null;
  }
  async function deleteAccount() {
    await call("delete_account");
    await signOut().catch(() => {});
    session = null; seenFor = null;
  }

  globalThis.AOS_CLOUD = { on: !!config, DAILY, load, account, newId, merge, pull, push, search, one, signIn, returning, finishSignIn, signOut, deleteAccount };
})();
