// Accounts and public lists, kept in Firebase. No page code: app.js draws it.
// Firebase is only loaded once it's needed, so other visitors never contact it.
//
// users/{uid}/lists/{id}: an account's own lists, which only it can read.
// shared/{sid}: a public list, { uid, list, has: { term: true }, t }.
// users/{uid}: how many lists they've made today, { at, made, list, sid }, naming the newest.
(() => {
  const config = globalThis.AOS_FIREBASE, SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
  const PAGE = 25, DAILY = 20; // DAILY is also in firestore.rules, which is what enforces it
  let auth, db, A, F; // A and F: the sign-in and database halves of Firebase

  let loading;
  const load = () => (loading ||= (async () => {
    const [app, a, f] = await Promise.all(["app", "auth", "firestore-lite"].map((n) => import(`${SDK}firebase-${n}.js`)));
    const it = app.initializeApp(config);
    const local = config.emulator;
    A = a; F = f;
    auth = A.getAuth(it); db = F.getFirestore(it);
    if (local) { A.connectAuthEmulator(auth, `http://${local.auth}`, { disableWarnings: true }); F.connectFirestoreEmulator(db, ...local.firestore.split(":")); }
    await auth.authStateReady();
  })().catch((e) => { loading = null; throw e; }));

  // An account is a Google sign-in. Without one, a browser that publishes a list gets
  // an anonymous id, so that it can change or remove that list later.
  const account = () => {
    const u = auth?.currentUser;
    return u && !u.isAnonymous ? { uid: u.uid, name: u.displayName || u.providerData[0]?.displayName || u.email || "your account" } : null;
  };

  // Ids count down from a far-off time, so that the database's own order is newest first.
  const newSid = () => `${String(9999999999999 - Date.now()).padStart(13, "0")}-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("")}`;

  // ---------- Merging ----------

  // One list, as this browser and the account each have it. The newest version wins.
  // Whether it's public is settled apart from that, by whichever changed it last, so
  // that editing on one device can't undo making it private on another.
  // `dirty` is changes not saved yet, and `send` is something still to be sent.
  function merge(mine, theirs) {
    if (!mine) return { ...theirs, live: !!theirs.sid };
    const newer = theirs.t > mine.t || (theirs.t === mine.t && !mine.dirty);
    const body = newer ? theirs : mine;
    const out = { id: mine.id, t: body.t, list: body.list, gone: body.gone, hold: body.hold, dirty: !newer && !!mine.dirty, send: !newer && !!mine.send, drop: mine.drop };
    if (out.dirty) out.base = theirs.list;
    const see = (mine.pubT || 0) > (theirs.pubT || 0) ? mine : theirs;
    Object.assign(out, { pub: see.pub, pubT: see.pubT, sid: see.sid });
    if (see === mine && newer) out.send = true;
    if (see === mine && theirs.sid && theirs.sid !== mine.sid) out.drop = theirs.sid;
    if ((out.gone || !out.pub) && out.sid) { out.drop = out.sid; out.sid = null; }
    if (out.drop && out.drop === out.sid) out.drop = null;
    if (out.drop) out.send = true;
    out.live = !!out.sid && out.sid === theirs.sid;
    return out;
  }

  // ---------- An account's lists ----------

  let seen = null, seenFor = null; // the newest change fetched so far
  async function pull() {
    const { uid } = account();
    if (seenFor !== uid) { seen = null; seenFor = uid; }
    const lists = F.collection(db, "users", uid, "lists");
    const got = await F.getDocs(seen ? F.query(lists, F.where("at", ">", seen)) : lists);
    const out = [], all = !seen;
    for (const d of got.docs) {
      const { list, at, ...r } = d.data();
      if (!seen || at.toMillis() > seen.toMillis()) seen = at;
      out.push({ ...r, id: d.id, list: list ? JSON.parse(list) : undefined });
    }
    return { lists: out, all };
  }

  // Saves one list: to the account if there is one, and to the public lists if `post`.
  // A list that's new to either counts towards the day's limit.
  async function push(r, post) {
    if (!auth.currentUser) await A.signInAnonymously(auth);
    const made = (account() && r.fresh) || (post && !r.live);
    if (!made) return write(r, post);
    const got = await F.getDoc(F.doc(db, "users", auth.currentUser.uid)), was = got.exists() ? got.data() : null;
    const today = was && was.at.toDate().toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);
    if (today && was.made >= DAILY) throw Object.assign(new Error("No more new lists today"), { code: "limit" });
    try { await write(r, post, today ? was.made + 1 : 1); } catch (e) {
      // This device's clock may have the wrong day, so try it as the other one.
      if (e.code !== "permission-denied" || !was) throw e;
      if (!today && was.made >= DAILY) throw Object.assign(e, { code: "limit" });
      await write(r, post, today ? 1 : was.made + 1);
    }
  }
  async function write(r, post, made) {
    const { uid } = auth.currentUser, batch = F.writeBatch(db), now = F.serverTimestamp();
    if (made) batch.set(F.doc(db, "users", uid), { at: now, made, list: r.id, sid: r.sid || null });
    if (account()) batch.set(F.doc(db, "users", uid, "lists", r.id), {
      t: r.t, at: now, gone: !!r.gone, pub: !!r.pub, pubT: r.pubT || 0, hold: !!r.hold, sid: r.sid || null, ...(r.gone ? {} : { list: JSON.stringify(r.list) })
    });
    if (post) batch.set(F.doc(db, "shared", r.sid), { uid, t: now, list: JSON.stringify(r.list), has: Object.fromEntries(AOS.terms(r.list).map((k) => [k, true])) });
    if (r.drop) batch.delete(F.doc(db, "shared", r.drop));
    await batch.commit();
  }

  // ---------- Public lists ----------

  const read = (d) => { let list = null; try { list = AOS.clean(JSON.parse(d.data().list)); } catch { /* not a list */ } return list && { sid: d.id, list }; };
  // Lists with every one of the terms, newest first. Each term is its own equality
  // check, which the database can combine freely without an index for each mix.
  async function search(terms, after) {
    await load();
    const got = await F.getDocs(F.query(F.collection(db, "shared"), ...terms.map((k) => F.where(new F.FieldPath("has", k), "==", true)), ...(after ? [F.startAfter(after)] : []), F.limit(PAGE)));
    // The terms came from whoever made the list, so check them against what's in it.
    const lists = got.docs.map(read).filter((x) => x && terms.every((k) => AOS.terms(x.list).includes(k)));
    return { lists, next: got.size === PAGE ? got.docs.at(-1) : null };
  }
  async function one(sid) {
    await load();
    const d = await F.getDoc(F.doc(db, "shared", sid));
    return d.exists() ? read(d) : null;
  }

  // ---------- Signing in and out ----------

  const google = () => { const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" }); return p; };
  // Call load() first: a browser only allows the pop-up straight after a tap.
  // Gives { moved: true } if this browser's public lists had to be taken down, because
  // the Google account already existed and can't take over the anonymous one.
  async function signIn() {
    if (!auth.currentUser?.isAnonymous) { await A.signInWithPopup(auth, google()); return {}; }
    try { await A.linkWithPopup(auth.currentUser, google()); return {}; } catch (e) {
      const known = e.code === "auth/credential-already-in-use" && A.GoogleAuthProvider.credentialFromError(e);
      if (!known) throw e;
      await clear(F.query(F.collection(db, "shared"), F.where("uid", "==", auth.currentUser.uid), F.limit(50)));
      await A.signInWithCredential(auth, known);
      return { moved: true };
    }
  }
  async function clear(query) {
    for (;;) {
      const got = await F.getDocs(query);
      if (!got.size) return;
      const batch = F.writeBatch(db);
      for (const d of got.docs) batch.delete(d.ref);
      await batch.commit();
    }
  }
  async function deleteAccount() {
    const user = auth.currentUser;
    await A.reauthenticateWithPopup(user, google()); // or Google may refuse the last step
    await clear(F.query(F.collection(db, "shared"), F.where("uid", "==", user.uid), F.limit(50)));
    await clear(F.query(F.collection(db, "users", user.uid, "lists"), F.limit(50)));
    await A.deleteUser(user);
    seenFor = null;
  }

  globalThis.AOS_CLOUD = { on: !!config, DAILY, load, account, newSid, merge, pull, push, search, one, signIn, signOut: () => { seenFor = null; return A.signOut(auth); }, deleteAccount };
})();
