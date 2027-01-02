/* The Play screen: Radical Red running inside the Coach (step 1 of the built-in Coach).
 *
 * The game file stays on this device: it is picked with the file chooser, checked, kept in this browser's storage
 * (IndexedDB) for next time, and handed to the game thread (emu/play-worker.js). It is never uploaded or written to
 * the Coach's database.
 * Saves: a My Boy .sav is only read, never changed. Every save the game finishes writing is backed up twice: in this
 * browser and in the Coach's database under the viewer's own private path, packed small. Old backups are cleared
 * (RRSaves.cleanupPlan: each run keeps its newest 10 and its last save at each badge count; a save marked Keep and any
 * from before a PC repair always stay), and any can be swiped away, with an Undo. Any backup can be downloaded as a .zip holding the .sav, named for the game file so My Boy picks it up, or played
 * from. While playing, a resume point (the whole machine plus the save) is kept every 20 seconds and whenever the
 * screen is left or the page is hidden, so coming back carries on exactly where it was; it is one point only, always
 * the latest, never an extra save to go back to.
 * Controls: the touch pad (several fingers at once, slide between buttons), a keyboard, or a game controller. */
(function (root) {
  'use strict';
  const K = { A: 1, B: 2, SELECT: 4, START: 8, RIGHT: 16, LEFT: 32, UP: 64, DOWN: 128, R: 256, L: 512 };
  const GBA_FPS = 59.7275;
  const APP_VERSION = 'v174';   // shown in the menus and Settings with the game thread's own (emu/play-worker.js)
  const LOCAL_ONLY = 'Saved in this browser only, not your Claude account. Browsers can clear that (Safari on iPhone may when it closes).';

  // ---------------- this browser's storage (IndexedDB), with an in-memory stand-in where it's blocked ----------------
  function openStore(name) {
    let dbp = null;
    const mem = { kv: new Map(), saves: new Map() };
    let memory = false;
    function open() {
      if (!dbp) {
        dbp = new Promise((res, rej) => {
          let r;
          try { r = indexedDB.open(name, 1); } catch (e) { rej(e); return; }
          r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv'); if (!db.objectStoreNames.contains('saves')) db.createObjectStore('saves', { keyPath: 'at' }); };
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
          r.onblocked = () => rej(new Error('storage blocked'));
        }).catch(() => { memory = true; return null; });
      }
      return dbp;
    }
    const done = (t, out) => new Promise((res, rej) => { t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('storage write stopped')); });
    return {
      get memoryOnly() { return memory; },
      async get(key) {
        const db = await open(); if (!db) return mem.kv.get(key);
        const t = db.transaction('kv'); const r = t.objectStore('kv').get(key); return done(t, r);
      },
      async put(key, value) {
        const db = await open(); if (!db) { mem.kv.set(key, value); return; }
        const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(value, key); return done(t);
      },
      async del(key) {
        const db = await open(); if (!db) { mem.kv.delete(key); return; }
        const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(key); return done(t);
      },
      async addSave(rec) {
        const db = await open(); if (!db) { mem.saves.set(rec.at, rec); return; }
        const t = db.transaction('saves', 'readwrite'); t.objectStore('saves').put(rec); return done(t);
      },
      /** Newest first, without the bytes unless asked. */
      async saves(withBytes) {
        const db = await open();
        let all;
        if (!db) all = [...mem.saves.values()];
        else { const t = db.transaction('saves'); const r = t.objectStore('saves').getAll(); all = (await done(t, r)) || []; }
        all.sort((a, b) => b.at - a.at);
        return withBytes ? all : all.map(r => Object.assign({}, r, { bytes: undefined }));
      },
      async getSave(at) {
        const db = await open(); if (!db) return mem.saves.get(at);
        const t = db.transaction('saves'); const r = t.objectStore('saves').get(at); return done(t, r);
      },
      async delSaves(ats) {
        const db = await open(); if (!db) { ats.forEach(at => mem.saves.delete(at)); return; }
        const t = db.transaction('saves', 'readwrite'); const st = t.objectStore('saves'); ats.forEach(at => st.delete(at)); return done(t);
      },
    };
  }

  /** Coach plays' store: its own for everything, with the game file and settings read (never written) from yours. */
  function playsStore(own, yours) {
    const o = Object.create(own);
    o.get = async key => { const v = await own.get(key); return v === undefined && (key === 'rom' || key === 'settings') ? yours.get(key) : v; };
    return o;
  }
  function createPlay(env) {
    const RS = root.RRSaves, PC = root.RRPC;
    const D = env.D, SR = env.SR;
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const speciesName = new Map(D.species.map(s => [s.i, s.n]));
    // Coach plays (plays.html, env.plays): its game, saves and resume point live in a store of their own in this browser,
    // never your saves' and never your account's. From yours it only reads the game file and the sound and pad settings
    const PLAYS = !!env.plays, yours = openStore('rr-play');
    const store = PLAYS ? playsStore(openStore('rr-play-coach'), yours) : yours;
    const host = document.getElementById('play');
    if (!host || !RS) return null;

    let built = false, visible = false;
    let rom = null;                 // { name, size, sha1, known, title } of the game file in storage
    let romHeld = null;             // { sha1, bytes } of the game file as picked or read this visit: a start never reads it back twice
    let retry = null;               // { from, sha1 }: the start to go on with once the game file this browser lost is picked again
    let worker = null, workerReady = null, canvas = null, ctx2d = null;
    let playing = false, running = false, wantRun = false, loading = false;
    let padKeys = 0, kbKeys = 0, gpKeys = 0, sentKeys = -1;
    let pilotNow = null;             // (v174) the Coach's goal on the game thread, for the cover (coach/cover.js)
    let ff = 1, ffHold = false;      // the game speed you picked (1, 2 or 3); held fast-forward (Space, a pad's R2) is 2x
    const settings = { sound: true, volume: 0.8, pad: true, over: false, skipIntro: true, instantText: true };
    let actx = null, anode = null;
    let stats = null, lastSnapshot = 0, snapTimer = null, pendingSnap = null, snapId = 0;
    let known = null;               // the content hashes of saves already backed up
    let cloudIndex = null;          // the newest backups in the Coach's database: [{ id, at, counter, party, badges, from }]
    let view = 'setup';             // setup | game
    let panel = null;               // the open panel under the game: null | 'saves' | 'settings'
    let message = null;             // { kind: 'error' | 'note', text }
    let preview = null;             // a My Boy save being looked at before playing from it
    let confirmAsk = null;          // { text, yes, run }
    let toastTimer = null;
    let lastGame = null;            // whether the game screen was up at the last draw (the Coach is told when it changes)
    let held = false;               // paused from outside (a page that covers the game, such as the new layout's menu)
    let engine = null;              // the game thread's version, once it's running ('older' for one from before v48)
    let pcFlags = null;             // save hash -> 'ok' | 'damaged': whether a backup's PC boxes hold sense (pc.js)
    let saveRuns = null;            // save hash -> trainer ID, for backups made before they carried it: which run each is
    let cloudRepairs = [];          // the PC repairs the account knows of (any device): [{ at, tid }]
    const gone = new Set();         // backups swiped away and waiting out their Undo (by time), left out of every list

    // ---------------- what a save holds, in a line ----------------
    function summarize(bytes) {
      try {
        const r = SR.read(bytes);
        return { party: r.party.map(m => ({ s: m.s, lv: m.lv })), badges: r.badges.length, counter: r.counter };
      } catch (e) { return { party: [], badges: 0, counter: -1 }; }
    }
    const partyLine = p => (p && p.length ? p.map(m => `${speciesName.get(m.s) || '?'} ${m.lv}`).join(' · ') : 'no Pokémon yet');
    function when(at) {
      const d = new Date(at), now = new Date();
      const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      if (d.toDateString() === now.toDateString()) return `today ${t}`;
      const y = new Date(now); y.setDate(now.getDate() - 1);
      if (d.toDateString() === y.toDateString()) return `yesterday ${t}`;
      return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${t}`;
    }
    function ago(at) {
      const s = Math.max(0, (Date.now() - at) / 1000);
      if (s < 90) return 'just now';
      if (s < 3600) return `${Math.round(s / 60)} min ago`;
      if (s < 86400) return `${Math.round(s / 3600)} h ago`;
      return when(at);
    }
    const savName = () => (rom && rom.name ? rom.name.replace(/\.[^.]*$/, '') : 'Pokemon Radical Red') + '.sav';

    // ---------------- the Coach's database: backups under the viewer's own private path ----------------
    // Only for people who can save to their Claude account (the owner, and Editors): someone the Coach is shared with
    // by link or as a Viewer can't, so their saves stay in this browser and the page says so.
    let cloudP = null;
    function cloud() {
      if (!cloudP) {
        cloudP = PLAYS ? Promise.resolve(null) : (async () => {
          const at = (db, id) => { const base = 'data/users/' + id + '/play'; return { index: db.doc(base + '/meta/index'), saves: db.collection(base + '/saves') }; };
          if (env.account) { const a = await env.account(); return a && a.writable && a.db && a.id ? at(a.db, a.id) : null; }
          if (!(root.claude && root.claude.use)) return null;
          const [db, user] = await Promise.all([root.claude.use('db'), root.claude.use('user')]);
          const id = user ? await user.id().catch(() => null) : null;
          return db && id ? at(db, id) : null;
        })().catch(() => null);
      }
      return cloudP;
    }
    const listOf = d => (d && Array.isArray(d.saves) ? d.saves : []);
    const repairsOf = d => (d && Array.isArray(d.repairs) ? d.repairs : []);
    async function loadCloudIndex() {
      const c = await cloud(); if (!c) return null;
      try { const snap = await c.index.get(); const d = snap.exists ? snap.data() : null; cloudIndex = listOf(d); cloudRepairs = repairsOf(d); }
      catch (e) { cloudIndex = cloudIndex || null; }
      return cloudIndex;
    }
    /** Changes the account's list of backups: one change after another, each made to the list as it is now (another
     *  device may have changed it), so the list and the saves never cross. edit(saves, repairs, c) gets copies and
     *  returns { saves, repairs, after } (after runs once the list is written), or null to change nothing. Resolves to
     *  false without an account; rejects when the account can't be reached. */
    let cloudChain = Promise.resolve();
    function cloudEdit(edit) {
      const run = cloudChain.then(async () => {
        const c = await cloud(); if (!c) return false;
        const snap = await c.index.get(), d = snap.exists ? snap.data() : null;
        const out = await edit(listOf(d).map(e => Object.assign({}, e)), repairsOf(d).slice(), c);
        cloudIndex = listOf(d); cloudRepairs = repairsOf(d);
        if (!out) return true;
        const local = (await store.get('pcRepairs').catch(() => null)) || [];
        const repairs = mergeRepairs(out.repairs || cloudRepairs, local);
        const saves = out.saves.slice().sort((a, b) => b.at - a.at);
        await c.index.set({ saves, repairs });
        cloudIndex = saves; cloudRepairs = repairs;
        if (out.after) await out.after();
        return true;
      });
      cloudChain = run.catch(() => {});
      return run;
    }
    function cloudBackup(rec) {
      return cloudEdit(async (saves, repairs, c) => {
        const packed = await RS.pack(new Uint8Array(rec.bytes));
        const id = 's' + rec.at;
        await c.saves.doc(id).set({ at: rec.at, counter: rec.counter, sha: rec.sha, rom: rec.rom || null, from: rec.from, z: packed.z, data: packed.data });
        const list = saves.filter(e => e.id !== id);
        list.unshift({ id, at: rec.at, counter: rec.counter, sha: rec.sha, party: rec.party, badges: rec.badges, pc: rec.pc || null, run: rec.run == null ? null : rec.run, from: rec.from });
        return { saves: list, repairs };
      }).then(ok => (ok ? 'cloud' : 'local'), e => { note('Backing up to your account failed (' + ((e && e.code) || (e && e.message) || 'error') + '). It is still kept on this device.'); return 'local'; });
    }
    async function cloudBytes(id) {
      const c = await cloud(); if (!c) return null;
      const snap = await c.saves.doc(id).get();
      if (!snap.exists) return null;
      return RS.unpack(snap.data());
    }

    // ---------------- backups ----------------
    async function knownShas() {
      if (!known) {
        const k = new Set();
        (await store.saves(false).catch(() => [])).forEach(r => { if (r.sha) k.add(r.sha); });
        if (cloudIndex == null) await loadCloudIndex();
        (cloudIndex || []).forEach(e => { if (e.sha) k.add(e.sha); });
        known = known || k;
      }
      return known;
    }
    /** Backs up a save the game (or My Boy) finished writing, unless that same save is backed up already. Two saves
     *  are the same when their newest finished slot is: the 14 sectors the game reads back. */
    async function backup(bytes, from) {
      const info = RS.slots(bytes);
      if (!info.latest) return null;                     // still being written, or not a save at all
      const sha = await RS.sha1(bytes.subarray(info.latest.base, info.latest.base + 14 * 0x1000));
      const k = await knownShas();
      if (k.has(sha) || backing.has(sha)) return null;
      backing.add(sha);
      try { return await backupNew(bytes, from, info, sha); } finally { backing.delete(sha); }
    }
    // (v135) A save counts as backed up once it is kept somewhere (this browser or the account). It used to count before
    // either had it, so one that both refused was never tried again. Now it is, on its own: after 30 s, then 1, 2, 4...
    // minutes, at most 10 apart, the newest such save only.
    const backing = new Set();   // the content hashes of saves being backed up right now
    let backTimer = 0, backWait = 0;
    function backupLater(bytes, from) {
      clearTimeout(backTimer);
      backWait = Math.min(600000, backWait ? 2 * backWait : 30000);
      backTimer = setTimeout(() => { backTimer = 0; backup(bytes, from).then(r => { if (r) toast('Your last save is backed up now'); }).catch(() => backupLater(bytes, from)); }, backWait);
    }
    async function backupNew(bytes, from, info, sha) {
      const sum = summarize(bytes), pc = pcFlagOf(bytes), run = RS.trainerId(bytes);
      if (pc) rememberPc(sha, pc);
      const rec = { at: Date.now(), counter: info.latest.counter, sha, rom: rom && rom.sha1, party: sum.party, badges: sum.badges, pc, run, from, bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
      let here = true;
      try { await store.addSave(rec); } catch (e) { here = false; note('This browser wouldn’t keep the backup (' + (e && e.message) + ').'); }
      const where = await cloudBackup(rec);
      if (!here && where !== 'cloud') {
        note('This save isn’t backed up yet: neither this browser nor your account would take it. The Coach will try again by itself.');
        backupLater(new Uint8Array(rec.bytes), from);
        return null;
      }
      (await knownShas()).add(sha);
      clearTimeout(backTimer); backTimer = 0; backWait = 0;
      cleanup();
      return { rec, where };
    }
    /** Every backup, newest first: this browser's and the account's, as one list. A save is marked Keep if either copy
     *  is; one swiped away and waiting out its Undo is left out. */
    async function allSaves() {
      const local = await store.saves(false).catch(() => []);
      if (cloudIndex == null) await loadCloudIndex();
      const remoteAt = new Map((cloudIndex || []).map(e => [e.at, e]));
      const seen = new Set(local.map(r => r.at));
      const remote = (cloudIndex || []).filter(e => !seen.has(e.at)).map(e => Object.assign({ cloudOnly: true }, e));
      const flags = await loadPcFlags(), runs = await loadRuns();
      return local.map(r => { const c = remoteAt.get(r.at); return Object.assign({ inCloud: !!c }, r, c && c.keep ? { keep: true } : null); }).concat(remote)
        .filter(e => !gone.has(e.at))
        .map(e => {
          const x = Object.assign({}, e);
          if (!x.pc && x.sha && flags[x.sha]) x.pc = flags[x.sha];
          if (x.run == null && x.sha && runs[x.sha] != null) x.run = runs[x.sha];
          return x;
        })
        .sort((a, b) => b.at - a.at);
    }

    // ---------------- the PC boxes: damaged saves from v42-v45, found, repaired, brought back (emu/pc.js) ----------------
    /** 'ok' or 'damaged' for a save's PC boxes, null when it can't tell (not a finished save). */
    function pcFlagOf(bytes) {
      try { const p = PC && PC.fromSave(bytes); return p ? (p.clean ? 'ok' : 'damaged') : null; } catch (e) { return null; }
    }
    async function loadPcFlags() {
      if (!pcFlags) pcFlags = Object.assign({}, (await store.get('pcFlags').catch(() => null)) || {});
      return pcFlags;
    }
    function rememberPc(sha, flag) {
      if (!sha || !flag) return;
      loadPcFlags().then(f => { if (f[sha] === flag) return; f[sha] = flag; store.put('pcFlags', Object.assign({}, f)).catch(() => {}); });
    }
    async function loadRuns() {
      if (!saveRuns) saveRuns = Object.assign({}, (await store.get('saveRuns').catch(() => null)) || {});
      return saveRuns;
    }
    /** Reads, once a visit, what older backups don't carry (made before a version that noted it, or only in the
     *  account): whether the PC boxes are damaged, and which run (trainer ID) each is. The list redraws if one is
     *  damaged; then old backups are cleared. */
    let saveScan = null;
    function scanSaves() {
      if (!saveScan) {
        saveScan = (async () => {
          let found = false, newRuns = false;
          const flags = await loadPcFlags(), runs = await loadRuns();
          for (const s of await allSaves().catch(() => [])) {
            if ((s.pc && s.run != null) || !s.sha) continue;
            const bytes = await saveBytes(s).catch(() => null);
            if (!bytes) continue;
            const flag = s.pc || pcFlagOf(bytes), run = s.run != null ? s.run : RS.trainerId(bytes);
            if (flag && !s.pc) { rememberPc(s.sha, flag); flags[s.sha] = flag; if (flag === 'damaged') found = true; }
            if (run != null && s.run == null) { runs[s.sha] = run; newRuns = true; }
          }
          if (newRuns) await store.put('saveRuns', Object.assign({}, runs)).catch(() => {});
          if (found) redrawSaves();
          await cleanup();
        })().catch(() => {});
      }
      return saveScan;
    }
    /** The game thread repaired a damaged PC (m.fixed; null when the PC was fine). Says so, notes when (backups from
     *  before a repair are never cleaned up), and brings back the boxed Pokémon of the newest backup of this same game
     *  whose PC is good. */
    async function onPc(m) {
      if (!m || !m.fixed) return;
      const f = m.fixed, at = Date.now();
      try { const list = (await store.get('pcRepairs').catch(() => null)) || []; list.push({ at, tid: m.tid }); await store.put('pcRepairs', list.slice(-20)); } catch (e) { /* only a note */ }
      cloudEdit(saves => ({ saves })).catch(() => {});   // the account learns of it too, so no device clears what came before
      let from = null, brought = [];
      for (const s of await allSaves().catch(() => [])) {
        if (s.pc === 'damaged') continue;
        const bytes = await saveBytes(s).catch(() => null);
        const p = bytes && PC.fromSave(bytes);
        if (!p) continue;
        rememberPc(s.sha, p.clean ? 'ok' : 'damaged');
        if (!p.clean || (m.tid != null && p.tid !== m.tid)) continue;
        from = s;
        if (p.mons.length && worker && playing) {
          const r = await ask('pcRestore', { mons: p.mons.map(x => ({ box: x.box, slot: x.slot, data: x.data })) });
          brought = (r && r.placed) || [];
        }
        break;
      }
      const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
      let text = 'Your PC boxes were damaged by an old bug (the intro skip in versions 42 to 45), which is what garbled the box name and froze the game after a catch. Repaired: the box names, the wallpapers and ' +
        n(f.cleared, 'broken slot', 'broken slots') + (f.kept ? `, with the ${n(f.kept, 'Pokémon', 'Pokémon')} already in the boxes kept` : '') + '. ';
      if (brought.length) text += `Brought back from your backup of ${when(from.at)}: ${brought.map(b => `${speciesName.get(b.species) || 'a Pokémon'} (Box ${b.box + 1})`).join(', ')}. `;
      else if (from) text += `Your newest backup with good boxes (${when(from.at)}) had no Pokémon in the PC to bring back. `;
      else text += 'No backup of this game with good boxes was found, so the boxes start empty. ';
      text += 'Save in the game to keep the repair.';
      message = { kind: 'note', text, hold: true };
      if (built) setMessage();
      setRunning(false);
      if (panel === 'saves' || view === 'setup') draw();
    }
    async function saveBytes(entry) {
      if (!entry.cloudOnly) { const r = await store.getSave(entry.at); if (r && r.bytes) return new Uint8Array(r.bytes); }
      const id = entry.id || ('s' + entry.at);
      const b = await cloudBytes(id);
      if (!b) throw new Error('that backup could not be read');
      return b;
    }

    // ---------------- cleanup, Keep, and deleting a backup (with an Undo) ----------------
    /** Two lists of PC repairs as one, by time, the last 20. */
    function mergeRepairs(a, b) {
      const by = new Map();
      for (const r of [].concat(a || [], b || [])) if (r && r.at) by.set(r.at, { at: r.at, tid: r.tid == null ? null : r.tid });
      return [...by.values()].sort((x, y) => x.at - y.at).slice(-20);
    }
    async function allRepairs() {
      return mergeRepairs((await store.get('pcRepairs').catch(() => null)) || [], cloudRepairs);
    }
    /** Deletes backups from this browser and the account, through the app's own lists. auto: a cleanup, which leaves
     *  alone one that another device has just marked Keep. */
    async function removeSaves(list, auto) {
      const local = list.filter(s => !s.cloudOnly).map(s => s.at);
      if (local.length) await store.delSaves(local).catch(() => {});
      const ats = new Set(list.filter(s => s.cloudOnly || s.inCloud).map(s => s.at));
      if (!ats.size) return;
      await cloudEdit(async (saves, repairs, c) => {
        const drop = saves.filter(e => ats.has(e.at) && !(auto && e.keep));
        if (!drop.length) return null;
        const dropAt = new Set(drop.map(e => e.at));
        return { saves: saves.filter(e => !dropAt.has(e.at)), repairs, after: async () => {
          for (const e of drop) { try { await c.saves.doc(e.id || ('s' + e.at)).delete(); } catch (err) { /* off the list; the record stays */ } }
        } };
      }).catch(() => {});
    }
    /** Clears old backups (RRSaves.cleanupPlan). One at a time; the list redraws if any went. */
    let cleaning = Promise.resolve();
    function cleanup() {
      cleaning = cleaning.then(async () => {
        const all = await allSaves();
        const plan = RS.cleanupPlan(all, await allRepairs());
        if (!plan.drop.length) return;
        await removeSaves(plan.drop, true);
        redrawSaves();
      }).catch(() => {});
      return cleaning;
    }
    /** Marks a backup Keep (never cleared) or not, in this browser and in the account. */
    async function setKeep(entry, on) {
      if (!entry.cloudOnly) {
        const r = await store.getSave(entry.at).catch(() => null);
        if (r) { if (on) r.keep = true; else delete r.keep; await store.addSave(r).catch(() => {}); }
      }
      if (entry.cloudOnly || entry.inCloud) {
        await cloudEdit(async (saves, repairs) => {
          const e = saves.find(x => x.at === entry.at);
          if (!e || !!e.keep === on) return null;
          if (on) e.keep = true; else delete e.keep;
          return { saves, repairs };
        }).catch(() => note('Your account couldn’t be reached, so this is marked on this device only.'));
      }
    }
    /** The backups on screen, by time, as the list last drew them. */
    const shown = new Map();
    let undo = null;                // { list: [backup], timer }: swiped away, deleted for good when the Undo runs out
    function deleteSave(at) {
      const s = shown.get(at); if (!s) return false;
      if (s.keep) { showUndo('This save is marked Keep. Tap Keep to unmark it, then swipe it away.'); return false; }
      gone.add(at);
      if (!undo) undo = { list: [], timer: 0 };
      undo.list.push(s);
      clearTimeout(undo.timer);
      undo.timer = setTimeout(commitDeletes, 7000);
      const n = undo.list.length;
      showUndo(n === 1 ? `Deleted your save of ${when(s.at)}.` : `Deleted ${n} saves.`, true);
      return true;
    }
    async function commitDeletes() {
      const u = undo; undo = null; if (!u) return;
      clearTimeout(u.timer);
      hideUndo();
      await removeSaves(u.list, false);
      u.list.forEach(s => gone.delete(s.at));
    }
    function undoDeletes() {
      const u = undo; undo = null; if (!u) return;
      clearTimeout(u.timer);
      u.list.forEach(s => gone.delete(s.at));
      hideUndo();
      redrawSaves();
    }
    let undoHide = 0;
    function showUndo(text, canUndo) {
      const el = host.querySelector('.play-undo'); if (!el) return;
      el.innerHTML = `<span>${esc(text)}</span>${canUndo ? '<button class="btn small" data-p="undo-del">Undo</button>' : ''}`;
      el.hidden = false;
      clearTimeout(undoHide);
      if (!canUndo) undoHide = setTimeout(() => { if (!undo) hideUndo(); }, 3500);
    }
    function hideUndo() { const el = host.querySelector('.play-undo'); if (el) { el.hidden = true; el.innerHTML = ''; } }
    function redrawSaves() { if (!built) return Promise.resolve(); return view === 'setup' ? drawSetup() : panel === 'saves' ? drawPanel() : Promise.resolve(); }

    // ---------------- the game thread ----------------
    function newCanvas() {
      const box = host.querySelector('.play-screen');
      const old = box.querySelector('canvas');
      const c = document.createElement('canvas');
      c.width = 240; c.height = 160; c.setAttribute('aria-label', 'Game screen');
      if (old) old.replaceWith(c); else box.prepend(c);
      return c;
    }
    function ensureWorker() {
      if (workerReady) return workerReady;
      workerReady = new Promise((res, rej) => {
        try { worker = new Worker('emu/play-worker.js'); }
        catch (e) { rej(new Error('this browser can’t run the game thread (' + e.message + ')')); return; }
        canvas = newCanvas();
        let off = null;
        if (canvas.transferControlToOffscreen) { try { off = canvas.transferControlToOffscreen(); } catch (e) { off = null; } }
        if (!off) ctx2d = canvas.getContext('2d', { alpha: false });
        worker.onmessage = ev => onWorker(ev.data, res, rej);
        worker.onerror = ev => { const m = 'the game thread stopped (' + (ev.message || 'error') + ')'; rej(new Error(m)); crashed(m); };
        worker.postMessage({ type: 'init', canvas: off }, off ? [off] : []);
      });
      return workerReady;
    }
    function crashed(text) {
      playing = false; running = false;
      try { if (worker) worker.terminate(); } catch (e) { /* gone */ }
      worker = null; workerReady = null;
      // (v135) whatever was asked of it gets an answer, or its asker waits forever: a snapshot asked for as it stopped was
      // never answered, and no resume point was saved again until the page was opened afresh
      const asked = [...pending.values()]; pending.clear();
      for (const f of asked) f({ ok: false, why: 'gone', error: text });
      message = { kind: 'error', text: 'The game stopped: ' + text + '. Your last resume point and every backup are safe.' };
      view = 'setup';
      draw();
    }
    const pending = new Map();
    function ask(type, extra) {
      return new Promise(res => { const id = ++snapId; pending.set(id, res); worker.postMessage(Object.assign({ type, id }, extra || {})); });
    }
    function onWorker(m, ready, failed) {
      switch (m.type) {
        case 'ready': engine = m.version || 'older'; ready(m); break;
        case 'loaded': loading = false; if (pending.has('load')) { pending.get('load')(m); pending.delete('load'); } break;
        case 'frame': if (ctx2d) ctx2d.putImageData(new ImageData(new Uint8ClampedArray(m.pixels), 240, 160), 0, 0); break;
        case 'stats': stats = m; showSpeed(); break;
        case 'saved': onSaved(new Uint8Array(m.save)); break;
        case 'snapshot': case 'save': case 'pcRestored': case 'natured': case 'beat': if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } break;
        case 'pc': onPc(m).catch(() => {}); break;
        case 'note': note(m.message); break;
        case 'live': if (env.onLive) { try { env.onLive(m); } catch (e) { /* the Coach's trouble never stops the game */ } } break;
        case 'pilotAt': if (pilotNow && pilotNow.id === m.id) pilotNow.at = Date.now(); break;   // (v174) one step further
        case 'pilot': if (pilotNow && pilotNow.id === m.id) pilotNow = null; if (env.onPilot) { try { env.onPilot(m); } catch (e) { /* see above */ } } break;
        case 'hands': if (env.onHands) { try { env.onHands(m); } catch (e) { /* see above */ } } break;   // Coach plays
        case 'look': if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } break;
        case 'rec': if (env.onRec) { try { env.onRec(m); } catch (e) { /* see above */ } } break;   // (v89) the cheat codes
        case 'error':
          if (m.where === 'init') failed(new Error(m.message));
          else if (m.where === 'load') { loading = false; if (pending.has('load')) { pending.get('load')({ error: m.message }); pending.delete('load'); } }
          else crashed(m.message);
          break;
        default: break;
      }
    }

    let toldLocal = false;   // told this visit that saves stay in this browser
    async function onSaved(bytes) {
      const r = await backup(bytes, 'game').catch(() => null);
      if (!r) return;
      if (r.where !== 'cloud' && !toldLocal && !(await cloud())) {
        // nowhere but this browser, which can lose it (clearing site data; Safari can when it closes): say so once a visit
        toldLocal = true;
        message = { kind: 'note', text: LOCAL_ONLY + ' Download your save now and then so you can’t lose it.', action: ['dl-last', 'Download'] };
        if (built) setMessage();
      } else toast(r.where === 'cloud' ? 'Saved · backed up to your account' : 'Saved · backed up on this device');
      snapshot();
      if (panel === 'saves') drawPanel();
    }

    // ---------------- sound ----------------
    let soundFor = null;   // the game thread the sound is connected to
    async function startSound() {
      if (!settings.sound || !worker) return;
      try {
        if (!actx) {
          const AC = root.AudioContext || root.webkitAudioContext;
          if (!AC) return;
          actx = new AC({ latencyHint: 'interactive' });
          await actx.audioWorklet.addModule('emu/audio.js');
          anode = new AudioWorkletNode(actx, 'gba-sound', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
          anode.connect(actx.destination);
          anode.port.postMessage({ volume: settings.volume });
        }
        // (v135) each game thread gets its own line to the speaker: one started after a crash had none, so no sound
        if (anode && worker && soundFor !== worker) {
          const ch = new MessageChannel();
          anode.port.postMessage({ port: ch.port2 }, [ch.port2]);
          worker.postMessage({ type: 'audioPort', port: ch.port1 }, [ch.port1]);
          soundFor = worker;
        }
        if (actx.state === 'suspended') await actx.resume();
      } catch (e) {
        actx = null; anode = null; soundFor = null;
        note('Sound isn’t available here (' + (e && e.message) + '). The game runs without it.');
      }
    }
    function pauseSound() { if (actx && actx.state === 'running') actx.suspend().catch(() => {}); }

    // ---------------- running and pausing ----------------
    function sendKeys() {
      const k = (padKeys | kbKeys | gpKeys) & 0x3FF;
      if (k !== sentKeys && worker) {
        sentKeys = k; worker.postMessage({ type: 'keys', keys: k });
        if (k && env.onKeys) { try { env.onKeys(k); } catch (e) { /* the Coach's own business */ } }   // you pressed something: the Coach stops battling for you
      }
      keysBeat(k);
    }
    // (v120) While a button is held, the page says so again every 150 ms, and the game's thread lets go of any button the
    // page hasn't confirmed for 700 ms (emu/play-worker.js KEY_HOLD). Before, a button was held until the page said it
    // was let go: when the page was busy (a plan worked out on the page), the finger's lift waited behind it and the
    // player kept walking one way until it was over. Now the walk stops, and a finger still down presses again as soon
    // as the page answers.
    let beat = 0;
    function keysBeat(k) {
      if (k && !beat) beat = setInterval(() => { if (!sentKeys || !worker) { clearInterval(beat); beat = 0; return; } worker.postMessage({ type: 'keys', keys: sentKeys, beat: true }); }, 150);
      else if (!k && beat) { clearInterval(beat); beat = 0; }
    }
    /** (v120) Every finger and key let go (the page lost focus, or went to the background): nothing stays held. */
    function releaseAll() {
      fingers.clear(); padKeys = 0; kbKeys = 0; gpKeys = 0;
      if (zones) { for (const z of zones.list) z.el.classList.remove('on'); if (zones.dpad) ['up', 'down', 'left', 'right'].forEach(n => zones.dpad.el.classList.remove('on-' + n)); }
      sendKeys();
    }
    /** The speed the game runs at: the one you picked, or 2x while fast-forward is held. Always a fixed 2x or 3x, never
     *  "as fast as it goes" (that changes with what else the phone is doing). */
    const speedNow = () => Math.max(ff, ffHold ? 2 : 1);
    function sendSpeed() {
      const v = speedNow();
      if (worker) worker.postMessage({ type: 'speed', speed: v });
      host.querySelectorAll('[data-p="ff"]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === v ? 'true' : 'false'));
    }
    function setRunning(on) {
      on = on && playing && visible && !held && document.visibilityState !== 'hidden';
      if (on === running) return;
      running = on;
      if (worker) worker.postMessage({ type: 'run', on });
      if (on) { startSound(); if (!snapTimer) snapTimer = setInterval(() => snapshot(), 20000); pollPads(); }
      else { pauseSound(); clearInterval(snapTimer); snapTimer = null; padKeys = 0; kbKeys = 0; gpKeys = 0; sendKeys(); }
      const p = host.querySelector('.play-paused'); if (p) p.hidden = on || !playing || !!(message && message.hold);   // a message that holds the game has its own OK
      host.classList.toggle('paused', !on && playing);
    }
    /** Keeps the resume point: the whole machine and the save, so the next visit carries on exactly here. */
    function snapshot() {
      if (!playing || !worker || pendingSnap) return pendingSnap;
      pendingSnap = ask('snapshot').then(async m => {
        if (m && m.state && rom) {
          lastSnapshot = Date.now();
          try { await store.put('resume', { rom: rom.sha1, at: lastSnapshot, state: m.state, save: m.save }); } catch (e) { /* the next one may work */ }
          leftAt({ rom: rom.sha1, at: lastSnapshot });
        }
      }).finally(() => { pendingSnap = null; });
      return pendingSnap;
    }

    /** (v159) A second, older resume point: the game on the map just before the Coach sets the party up. The usual one is
     *  replaced every 20 seconds, so when a set-up froze the game it kept the frozen one. Kept only from the map (never
     *  from a menu, frozen or not). It isn't waited for: the set-up's own buttons come after it in the game thread. */
    function markBefore() {
      if (!playing || !worker || !rom) return;
      const sha1 = rom.sha1;
      ask('snapshot').then(async m => {
        if (m && m.state && m.map) await store.put('resume-before', { rom: sha1, at: Date.now(), state: m.state, save: m.save });
      }).catch(() => {});
    }
    /** (v159) That spot, when the resume point came soon enough after it to be of use: { at, state, save }. */
    async function beforeSpot(resume) {
      const b = resume ? await store.get('resume-before').catch(() => null) : null;
      return b && b.state && rom && b.rom === rom.sha1 && b.at < resume.at && resume.at - b.at < 30 * 60000 ? b : null;
    }

    /** (v158) When you last played here, kept apart from the resume point: a browser that drops or refuses the big one
     *  (it happens when space is short) used to leave only an older save on the start screen, without a word. */
    const LEFT = 'rr-left-v1' + (PLAYS ? '-plays' : '');
    function leftAt(v) {
      try {
        if (v === undefined) return JSON.parse(localStorage.getItem(LEFT) || 'null');
        if (v) localStorage.setItem(LEFT, JSON.stringify(v)); else localStorage.removeItem(LEFT);
      } catch (e) { /* no storage: nothing to say then */ }
      return null;
    }
    /** (v158) Another start is taking the resume point's place. A save the game finished just before the page closed can be
     *  in it alone: that is backed up first. */
    async function dropResume() {
      const r = await store.get('resume').catch(() => null);
      if (r && r.save) await backup(new Uint8Array(r.save), 'game').catch(() => null);
      await store.del('resume').catch(() => {});
      await store.del('resume-before').catch(() => {});
      leftAt(null);
    }
    /** (v158) The spot you left off at, when starting from this save (at: when it was made; null: not known) would drop it: { at }. */
    async function laterSpot(at) {
      if (playing) return { at: Date.now() };
      const r = await store.get('resume').catch(() => null);
      return r && r.state && rom && r.rom === rom.sha1 && !(at != null && at >= r.at) ? { at: r.at } : null;
    }
    const madeAt = s => (s && s.from === 'game' ? s.at : null);   // a file's backup says when it was loaded here, not when it was saved
    const lostText = l => `Your browser didn’t keep the spot you left off at (${esc(ago(l.at))}). This save is from before that, so what you did after it is gone.`;
    const dropText = (what, late) => `${what} is older than the spot you left off at (${ago(late.at)}). Playing from it drops that spot for good, with everything you did since that save.`;

    async function start(from) {
      // from: { save: Uint8Array | null, state: ArrayBuffer | null, label, at (v158: when that save or spot was made, if known) }
      message = null; preview = null; confirmAsk = null;
      loading = true; draw();
      try {
        await ensureWorker();
        const romBuf = await romData();
        const save = from.save ? from.save.slice(0, RS.SAVE_SIZE) : null;
        // a resume point can hold a save the game finished just before the page closed, too soon for its backup
        if (save && from.state) await backup(save.slice(), 'game').catch(() => null);
        const res = await new Promise(resolve => {
          pending.set('load', resolve);
          const msg = { type: 'load', rom: romBuf, save: save ? save.buffer : null, state: from.state || null, patches: { intro: !!settings.skipIntro, text: !!settings.instantText } };
          worker.postMessage(msg, [romBuf].concat(save ? [save.buffer] : []));
        });
        if (res.error) throw new Error(res.error);
        playing = true; view = 'game'; loading = false;
        sentKeys = -1; sendKeys(); sendSpeed();
        worker.postMessage({ type: 'sound', on: settings.sound });
        // the live Coach: a fresh look at this game, then what changes as you play
        if (env.onLive) { try { env.onLive({ type: 'live-reset', from: { kind: res.resumed ? 'resume' : from.save ? 'save' : 'new', at: from.at != null && (res.resumed || !from.state) ? from.at : null } }); } catch (e) { /* see above */ } worker.postMessage({ type: 'live', on: true }); }
        draw();
        if (res.resumed) toast('Carrying on where you left off');
        else if (from.label) toast(from.label);
        setRunning(true);
        snapshot();
      } catch (e) {
        loading = false; playing = false; view = 'setup';
        if (e && e.lost) {
          // the copy this browser kept is gone or unreadable: ask for the file, then go on with this same start
          rom = null; romHeld = null; retry = { from, sha1: e.sha1 || null };
          await store.del('rom').catch(() => {});
          message = { kind: 'note', text: e.unread ? 'This browser couldn’t read back the game file it kept (Safari sometimes can’t). Pick it again and the game starts.' : 'Pick the game file again and the game starts.' };
        } else message = { kind: 'error', text: 'The game didn’t start: ' + (e && e.message) + '.' };
        draw();
      }
    }
    /** A copy of the game file for the game thread: the one picked or read this visit, else the one this browser kept.
     *  It's kept as bytes now; older versions kept a Blob, which Safari can fail to read back ("The object can not be
     *  found here"). Throws an error marked `lost` when there's no copy to read, so the page asks for the file again. */
    async function romData() {
      if (romHeld && rom && romHeld.sha1 === rom.sha1) return romHeld.bytes.slice().buffer;
      const rec = await store.get('rom').catch(() => null);
      if (!rec || !(rec.bytes || rec.blob)) throw Object.assign(new Error('the game file isn’t in this browser any more'), { lost: true });
      let ab;
      try {
        ab = rec.bytes ? (rec.bytes instanceof ArrayBuffer ? rec.bytes : new Uint8Array(rec.bytes).slice().buffer) : await rec.blob.arrayBuffer();
        if (!ab || ab.byteLength < 0x200) throw new Error('it was empty');
      } catch (err) { throw Object.assign(new Error('this browser couldn’t read the game file it kept (' + (err && err.message) + ')'), { lost: true, unread: true, sha1: rec.sha1 }); }
      romHeld = { sha1: rec.sha1, bytes: new Uint8Array(ab) };
      return ab.slice(0);
    }
    async function quit() {
      if (playing) { setRunning(false); await snapshot(); }
      playing = false; view = 'setup'; panel = null;
      if (worker) worker.postMessage({ type: 'unload' });
      if (env.onLive) { try { env.onLive({ type: 'live-stop' }); } catch (e) { /* see above */ } }
      draw();
    }

    // ---------------- picking files ----------------
    function pickFile(accept) {
      return new Promise(res => {
        const input = document.createElement('input');
        input.type = 'file'; if (accept) input.accept = accept;
        input.style.display = 'none';
        input.addEventListener('change', () => { res(input.files && input.files[0] || null); input.remove(); });
        document.body.appendChild(input);
        input.click();
      });
    }
    async function pickRom() {
      const f = await pickFile('.gba,.bin,.txt,application/octet-stream,*/*');
      if (!f) return;
      message = { kind: 'note', text: 'Checking ' + f.name + '…' }; draw();
      try {
        const buf = new Uint8Array(await f.arrayBuffer());
        const chk = RS.checkRom(buf);
        if (!chk.ok) { message = { kind: 'error', text: chk.why }; draw(); return; }
        const sha1 = await RS.sha1(buf);
        const meta = { name: f.name, size: buf.length, sha1, known: RS.KNOWN_ROMS[sha1] || null, title: chk.title };
        romHeld = { sha1, bytes: buf };   // this visit plays from the pick itself
        try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist().catch(() => false); } catch (e) { /* best effort */ }
        // kept for next time as bytes, not a Blob: Safari can fail to read a Blob back
        let kept = true;
        try { await store.put('rom', Object.assign({ bytes: buf.buffer }, meta)); } catch (e) { kept = false; }
        if (rom && rom.sha1 !== sha1) await store.del('resume').catch(() => {});
        rom = meta;
        message = store.memoryOnly || !kept ? { kind: 'note', text: 'This browser won’t keep the game file, so you’ll pick it again next visit.' }
          : meta.known ? null : { kind: 'note', text: 'This isn’t the exact Radical Red 4.1 file the Coach was built from. It will run, but the Coach’s data may not match it.' };
        const go = retry && (!retry.sha1 || retry.sha1 === sha1) ? retry.from : null;
        retry = null;
        if (go) { start(go); return; }
        draw();
      } catch (e) { message = { kind: 'error', text: 'That file couldn’t be read (' + (e && e.message) + ').' }; draw(); }
    }
    async function pickSave() {
      const f = await pickFile('.sav,.srm,.fla,.sa1,.zip,application/zip,application/octet-stream,*/*');
      if (!f) return;
      try {
        let buf = new Uint8Array(await f.arrayBuffer()), name = f.name, from = 'myboy';
        if (RS.isZip(buf)) {
          // a download from here (or a zipped .sav): the save inside it
          const inner = await RS.unzipSave(buf);
          if (!inner) { message = { kind: 'error', text: 'No save in that .zip. Pick a .zip you downloaded from Saves here, or the .sav itself.' }; draw(); return; }
          buf = inner.data; name = inner.name; from = 'file';
        }
        if (buf.length < RS.SAVE_SIZE) { message = { kind: 'error', text: `That file is ${Math.round(buf.length / 1024)} KB; a Radical Red save is 128 KB. In My Boy it’s in the MyBoy/save folder, named like the game.` }; draw(); return; }
        const bytes = buf.slice(0, RS.SAVE_SIZE);
        const info = RS.slots(bytes);
        if (!info.latest) { message = { kind: 'error', text: 'No finished save in that file. Save in the game first, then pick the file again.' }; draw(); return; }
        preview = Object.assign({ name, bytes, from }, summarize(bytes));
        message = null; draw();
      } catch (e) { message = { kind: 'error', text: 'That save couldn’t be read (' + (e && e.message) + ').' }; draw(); }
    }
    async function playPreview() {
      const p = preview; if (!p) return;
      await dropResume();
      const r = await backup(p.bytes, p.from || 'myboy').catch(() => null);
      start({ save: p.bytes, label: (p.from === 'file' ? 'Playing from your save file' : 'Playing from your My Boy save') + (r ? ' (backed up)' : '') });
    }

    // ---------------- downloads ----------------
    async function download(entry) {
      let dl = null;
      try { dl = root.claude && root.claude.use ? await root.claude.use('downloads') : null; } catch (e) { dl = null; }
      if (!dl) { note('Downloading isn’t available here. Open the Coach in a browser to save the file.'); return; }
      try {
        const bytes = await saveBytes(entry);
        const d = new Date(entry.at), pad = n => String(n).padStart(2, '0');
        const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}`;
        const zip = RS.zipOne(savName(), bytes, d);
        await dl.save({ filename: `Radical Red save ${stamp}.zip`, data: new Blob([zip]) });
        toast('Downloaded. Load it here with Load a save file, or unzip it into MyBoy/save for My Boy.');
      } catch (e) {
        const code = e && e.code;
        if (code === 'declined') return;
        if (code === 'host_unavailable') note('This app can’t save files. Open the Coach in your browser (Chrome, or Safari on iPhone) to download your save' + ((await cloud()) ? '; your backups are in your account.' : '.'));
        else note('The download didn’t work (' + (code || (e && e.message)) + ').');
      }
    }

    // ---------------- the touch pad ----------------
    let zones = null;
    const DPAD_STICK = 12;   // degrees past the diagonal before the d-pad changes direction
    function measure() {
      const z = [];
      host.querySelectorAll('.pad-half [data-k]').forEach(el => {
        const r = el.getBoundingClientRect(); if (!r.width) return;
        z.push({ el, k: el.dataset.k, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2, round: el.classList.contains('pad-ab') });
      });
      const dp = host.querySelector('.dpad');
      const dr = dp ? dp.getBoundingClientRect() : null;
      zones = { list: z, dpad: dr && dr.width ? { el: dp, cx: dr.left + dr.width / 2, cy: dr.top + dr.height / 2, rad: dr.width / 2 } : null };
    }
    /** The buttons under one finger. A finger on a button's face is that button. The d-pad gives one direction at a
     *  time, never a diagonal (the game walks one way at a time, and up or down wins a diagonal, so a left pressed a
     *  little low walked down): the way the finger leans most, kept until it is clearly past the diagonal, so a thumb
     *  near 45° doesn't flick between two. Near a button, the nearest one counts (between A and B, the nearer). */
    function keysAt(x, y, f) {
      if (!zones) measure();
      for (const z of zones.list) if (x >= z.r.left && x <= z.r.right && y >= z.r.top && y <= z.r.bottom) { if (f) f.dir = 0; return K[z.k]; }
      const d = zones.dpad;
      if (d) {
        const dx = x - d.cx, dy = y - d.cy, dist = Math.hypot(dx, dy);
        if (dist <= d.rad * 0.16) { if (f) f.dir = 0; return 0; }
        if (dist < d.rad * 1.5) {
          const a = Math.atan2(dy, dx) * 180 / Math.PI;    // 0 right, 90 down
          const off = c => Math.abs(((a - c + 540) % 360) - 180);
          const ways = [[0, K.RIGHT], [90, K.DOWN], [180, K.LEFT], [-90, K.UP]];
          const held = f && f.dir ? ways.find(w => w[1] === f.dir) : null;
          if (held && off(held[0]) <= 45 + DPAD_STICK) return held[1];
          let best = ways[0];
          for (const w of ways) if (off(w[0]) < off(best[0])) best = w;
          if (f) f.dir = best[1];
          return best[1];
        }
      }
      if (f) f.dir = 0;
      let best = null, bestD = Infinity;
      for (const z of zones.list) {
        const m = z.round ? 14 : 10;
        if (x < z.r.left - m || x > z.r.right + m || y < z.r.top - m || y > z.r.bottom + m) continue;
        const dd = Math.hypot(x - z.cx, y - z.cy);
        if (dd < bestD) { bestD = dd; best = z; }
      }
      return best ? K[best.k] : 0;
    }
    const fingers = new Map();
    function padUpdate() {
      let k = 0;
      for (const p of fingers.values()) k |= keysAt(p.x, p.y, p);
      if (k !== padKeys) {
        padKeys = k;
        if (zones) {
          for (const z of zones.list) z.el.classList.toggle('on', !!(k & K[z.k]));
          if (zones.dpad) ['UP', 'DOWN', 'LEFT', 'RIGHT'].forEach(n => zones.dpad.el.classList.toggle('on-' + n.toLowerCase(), !!(k & K[n])));
        }
        sendKeys();
      }
    }
    function bindPad(area) {
      area.addEventListener('pointerdown', e => {
        if (!e.target.closest('.pad-half')) return;
        e.preventDefault();
        if (!fingers.size) measure();
        try { area.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (actx && actx.state === 'suspended' && running) actx.resume().catch(() => {});
        padUpdate();
      });
      area.addEventListener('pointermove', e => { const f = fingers.get(e.pointerId); if (!f) return; f.x = e.clientX; f.y = e.clientY; padUpdate(); });
      const up = e => { if (fingers.delete(e.pointerId)) padUpdate(); };
      area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up); area.addEventListener('lostpointercapture', up);
      area.addEventListener('contextmenu', e => e.preventDefault());
      root.addEventListener('resize', () => { zones = null; });
    }

    // ---------------- keyboard and game controllers ----------------
    const KEYMAP = { ArrowUp: K.UP, ArrowDown: K.DOWN, ArrowLeft: K.LEFT, ArrowRight: K.RIGHT, x: K.A, X: K.A, k: K.A, z: K.B, Z: K.B, j: K.B,
      a: K.L, A: K.L, q: K.L, s: K.R, S: K.R, w: K.R, Enter: K.START, Backspace: K.SELECT, Shift: K.SELECT };
    function keyOk(e) { return visible && playing && view === 'game' && !held && !e.altKey && !e.ctrlKey && !e.metaKey && !(e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')); }
    document.addEventListener('keydown', e => {
      if (!keyOk(e)) return;
      if (e.key === ' ') { e.preventDefault(); if (!ffHold) { ffHold = true; sendSpeed(); } return; }
      if (e.key === 'Tab') { e.preventDefault(); ff = ff >= 3 ? 1 : ff + 1; sendSpeed(); showSpeed(); return; }
      const k = KEYMAP[e.key]; if (!k) return;
      e.preventDefault(); kbKeys |= k; sendKeys();
    });
    document.addEventListener('keyup', e => {
      if (e.key === ' ') { if (ffHold) { ffHold = false; sendSpeed(); } return; }
      const k = KEYMAP[e.key]; if (!k) return;
      kbKeys &= ~k; sendKeys();
    });
    let padPoll = 0;
    function pollPads() {
      if (padPoll || !navigator.getGamepads) return;
      const step = () => {
        padPoll = 0;
        if (!running) return;
        let k = 0, hold = false, any = false;
        for (const g of navigator.getGamepads() || []) {
          if (!g || !g.connected) continue;
          any = true;
          const b = i => g.buttons[i] && g.buttons[i].pressed;
          if (b(1)) k |= K.A; if (b(0)) k |= K.B; if (b(4)) k |= K.L; if (b(5)) k |= K.R; if (b(8)) k |= K.SELECT; if (b(9)) k |= K.START;
          if (b(12) || g.axes[1] < -0.5) k |= K.UP; if (b(13) || g.axes[1] > 0.5) k |= K.DOWN; if (b(14) || g.axes[0] < -0.5) k |= K.LEFT; if (b(15) || g.axes[0] > 0.5) k |= K.RIGHT;
          if (b(7)) hold = true;
        }
        if (k !== gpKeys) { gpKeys = k; sendKeys(); }
        if (any && hold !== ffHold) { ffHold = hold; sendSpeed(); }
        if (any) padPoll = requestAnimationFrame(step);
      };
      padPoll = requestAnimationFrame(step);
    }
    root.addEventListener('gamepadconnected', () => { if (running) pollPads(); });

    // ---------------- page lifecycle ----------------
    root.addEventListener('blur', () => releaseAll());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { releaseAll(); if (playing) { setRunning(false); snapshot(); } }
      else if (visible && playing && !panelPauses()) setRunning(true);
    });
    root.addEventListener('pagehide', () => { if (playing) snapshot(); });
    const panelPauses = () => !!panel || held;

    // ---------------- drawing ----------------
    const ICON = {
      ff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l8 6-8 6zM12 6l8 6-8 6z" fill="currentColor"/></svg>',
      sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
      mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
      pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 6 4 4v2h-5v6l-1 1-1-1v-6H6v-2l4-4z" fill="currentColor"/></svg>',
      full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>',
      saves: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h11l3 3v13H5z" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/><path d="M8 4v5h7V4M8 20v-6h8v6" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
    };
    function build() {
      if (built) return;
      built = true;
      // one page for everything: the game (or, before it starts, how to start it), the touch pad and the Coach's panel
      // (the coach/ scripts fill .play-coach with the live strip and every screen of the Coach). The layout is CSS: in portrait the
      // panel sits between the game and the pad, in landscape beside the game with the pad at the screen's edges.
      host.innerHTML = `
        <div class="play-game">
          <div class="play-bar" hidden>
            <button class="btn small" data-p="quit">Stop</button>
            <span class="play-speed" aria-live="off"></span>
            <span class="play-tools">
              <span class="play-ffs" role="group" aria-label="Game speed">
                <button class="pbtn" data-p="ff" data-v="2" aria-pressed="false" title="Double speed (tap again for normal speed)">${ICON.ff}<span>2×</span></button>
                <button class="pbtn" data-p="ff" data-v="3" aria-pressed="false" title="Triple speed (tap again for normal speed)">${ICON.ff}<span>3×</span></button>
              </span>
              <button class="pbtn" data-p="sound" title="Sound">${ICON.sound}</button>
              <button class="pbtn" data-p="full" title="Full screen" hidden>${ICON.full}</button>
              <button class="btn small play-saves-btn" data-p="saves" title="Saves &amp; settings" aria-label="Saves and settings">${ICON.saves}<span>Saves</span></button>
            </span>
          </div>
          <div class="pad-half left">
            <div class="pad-sh" data-k="L">L</div>
            <div class="dpad" aria-label="D-pad"><i class="u"></i><i class="d"></i><i class="l"></i><i class="r"></i></div>
            <div class="pad-sm" data-k="SELECT">SELECT</div>
          </div>
          <div class="play-stage">
            <div class="play-msg" hidden></div>
            <div class="play-setup"></div>
            <div class="play-screen" hidden>
              <canvas width="240" height="160" aria-label="Game screen"></canvas>
              <div class="play-over" hidden aria-live="polite"></div>
              <div class="play-paused" hidden><button class="btn primary" data-p="resume">Tap to carry on</button></div>
              <div class="play-toast" hidden></div>
            </div>
          </div>
          <div class="play-coach" aria-label="Your Coach"></div>
          <div class="pad-half right">
            <div class="pad-sh" data-k="R">R</div>
            <div class="pad-abs"><div class="pad-ab b" data-k="B">B</div><div class="pad-ab a" data-k="A">A</div></div>
            <div class="pad-sm" data-k="START">START</div>
          </div>
        </div>
        <div class="play-panel" hidden></div>
        <div class="play-undo" role="status" aria-live="polite" hidden></div>`;
      bindPad(host.querySelector('.play-game'));
      host.addEventListener('click', onClick);
      bindSwipe();
      const full = host.querySelector('[data-p="full"]');
      if (full && document.fullscreenEnabled && host.requestFullscreen) full.hidden = false;
      document.addEventListener('fullscreenchange', () => { host.classList.toggle('fs', document.fullscreenElement === host); zones = null; });
      // (Dec 13) full screen on the first tap on a touch screen (a browser allows it only on a tap); once per visit, so
      // leaving full screen sticks. A tap can open only one thing: asking for full screen used it up, so a first tap on
      // "Pick the game file" opened no file picker. A tap on something that needs the tap itself (a file picker, the
      // Full screen button) is left alone, and full screen comes with the next tap that doesn't. Only on a page whose
      // menus and screens move into the Play section when it goes full screen (env.fullOnTap: the Coach's layout); on the
      // old layout its header, ☰ and tabs would be hidden behind the game (it keeps the Full screen button)
      if (env.fullOnTap && document.fullscreenEnabled && host.requestFullscreen && window.matchMedia && matchMedia('(pointer: coarse)').matches) {
        const OWN_TAP = '[data-p="rom"], [data-p="save"], [data-p="full"], [data-nx="full"], input[type="file"], label, .dropzone';
        const first = e => {
          if (e.target && e.target.closest && e.target.closest(OWN_TAP)) return;
          // (v151) Coach plays has nothing but its bar until its game is up, and the bar isn't in the Play section then: black
          if (PLAYS && view !== 'game' && !(e.target && e.target.closest && e.target.closest('[data-cp="go"], [data-cp="again"]'))) return;
          document.removeEventListener('pointerup', first, true);
          if (!document.fullscreenElement) host.requestFullscreen().catch(() => {});
        };
        document.addEventListener('pointerup', first, true);
      }
      root.addEventListener('orientationchange', () => { zones = null; });
    }
    function setMessage() {
      const el = host.querySelector('.play-msg');
      if (!message) { el.hidden = true; el.textContent = ''; return; }
      el.hidden = false;
      el.className = 'play-msg ' + (message.kind === 'error' ? 'err' : 'note');
      const act = message.action ? `<button class="btn small primary" data-p="${esc(message.action[0])}">${esc(message.action[1])}</button>` : '';
      el.innerHTML = `<span>${esc(message.text)}</span>${act}<button class="btn small" data-p="dismiss">OK</button>`;
    }
    function note(text) { message = { kind: 'note', text }; if (built) setMessage(); }
    function toast(text) {
      const el = host.querySelector('.play-toast'); if (!el) return;
      el.textContent = text; el.hidden = false;
      clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
    }
    function showSpeed() {
      const el = host.querySelector('.play-speed'); if (!el || !stats) return;
      const v = speedNow(), ffOn = v > 1;
      const pct = Math.round(100 * stats.fps / GBA_FPS / v);
      // quiet unless this device can't keep up (the speed buttons say which speed is on)
      const slow = !stats.saving && pct < (ffOn ? 90 : 97);
      el.textContent = stats.saving ? 'Saving…' : slow ? (ffOn ? `${v}× → ${(stats.fps / GBA_FPS).toFixed(1)}×` : `Speed ${pct}%`) : '';
      el.title = slow ? 'This device can’t keep up with this speed' : '';
      el.classList.toggle('slow', slow);
    }
    async function drawSetup() {
      const el = host.querySelector('.play-setup');
      if (loading) { const h = env.setupView ? env.setupView({ loading: true }) : null; el.innerHTML = h != null ? h : '<div class="card play-card"><b>Starting the game…</b></div>'; return; }
      if (!rom) {
        const rec = await store.get('rom').catch(() => null);
        if (rec) rom = { name: rec.name, size: rec.size, sha1: rec.sha1, known: rec.known, title: rec.title };
      }
      if (!rom && env.setupView) { const h = env.setupView({ rom: null }); if (h != null) { el.innerHTML = h; return; } }
      if (!rom) {
        el.innerHTML = `<div class="card play-card">
          <h2>Play Radical Red here</h2>
          <p>Pick your Radical Red game file (the .gba you play in My Boy). It stays on this device: it’s kept in this browser for next time and never uploaded. If your browser forgets it (Safari on iPhone may when it closes), just pick it again.</p>
          <div class="row"><button class="btn primary" data-p="rom">Pick the game file</button></div>
          <p class="small muted">The Coach checks it is a FireRed-based game first. Your My Boy saves are only ever copied in, never changed.</p>
        </div>`;
        return;
      }
      const resume = await store.get('resume').catch(() => null);
      const resumeOk = resume && resume.rom === rom.sha1 && resume.state;
      const before = resumeOk ? await beforeSpot(resume) : null;   // (v159)
      const saves = await allSaves().catch(() => []);
      if (saves.length) scanSaves();
      const last = saves[0] || null;
      // (v158) you played on after that save, and the browser no longer has the spot
      const left = resumeOk ? null : leftAt(), lost = left && last && left.rom === rom.sha1 && left.at - last.at > 60000 ? { at: left.at } : null;
      const romLine = `${esc(rom.known || rom.title || 'GBA game')} · ${esc(rom.name)}`;
      // another layout can draw the start its own way, with the same buttons (data-p) and the same backups
      if (env.setupView) {
        const h = env.setupView({ rom, resume: resumeOk ? { at: resume.at, sum: resume.save ? summarize(new Uint8Array(resume.save)) : null } : null, last, saves, preview, late: !!resumeOk, before: before ? { at: before.at } : null, lost: lost ? lostText(lost) : '', confirm: confirmAsk, romLine, when, ago, partyLine, savesList });
        if (h != null) { el.innerHTML = h; return; }
      }
      let body;
      if (preview) {
        body = `<div class="play-choice">
          <b>${esc(preview.name)}</b>
          <span>${esc(partyLine(preview.party))} · ${preview.badges} badge${preview.badges === 1 ? '' : 's'}</span>
          <div class="row"><button class="btn primary" data-p="preview-play">Play from this save</button><button class="btn" data-p="preview-cancel">Cancel</button></div>
          ${resumeOk ? `<span class="small">You left off here ${esc(ago(resume.at))}. Playing from this file drops that spot for good.</span>` : ''}
          <span class="small muted">It’s backed up first. The file itself is left as it is.</span></div>`;
      } else if (confirmAsk) {
        body = `<div class="play-choice"><b>${esc(confirmAsk.text)}</b><div class="row">${confirmAsk.stay ? '<button class="btn primary" data-p="resume-point">Carry on where you left off</button>' : ''}<button class="btn${confirmAsk.stay ? '' : ' primary'}" data-p="confirm-yes">${esc(confirmAsk.yes)}</button><button class="btn" data-p="confirm-no">Cancel</button></div></div>`;
      } else {
        const opts = [];
        if (lost) opts.push(`<p class="small">${lostText(lost)}</p>`);
        if (resumeOk) opts.push(`<button class="btn primary big" data-p="resume-point">Carry on where you left off<small>${esc(ago(resume.at))}</small></button>`);
        if (before) opts.push(`<button class="btn big" data-p="resume-before">Before the last party set-up<small>${esc(ago(before.at))} · if the game froze after it</small></button>`);
        if (last) opts.push(`<button class="btn ${resumeOk ? '' : 'primary '}big" data-p="last-save">Play from your last save<small>${esc(when(last.at))} · ${esc(partyLine(last.party))}</small></button>`);
        opts.push(`<button class="btn ${resumeOk || last ? '' : 'primary '}big" data-p="save">Load a save file<small>a .sav from My Boy, or a .zip you downloaded here</small></button>`);
        opts.push(`<button class="btn big" data-p="new">New game<small>start without a save</small></button>`);
        body = `<div class="play-opts">${opts.join('')}</div>`;
      }
      el.innerHTML = `<div class="card play-card">
        <h2>Play</h2>
        <p class="small muted">${romLine} <button class="linkbtn" data-p="rom">Change</button></p>
        ${body}
        ${saves.length ? `<details class="play-old"${oldOpen ? ' open' : ''}><summary>Your backups (${saves.length})</summary>${savesList(saves)}</details>` : ''}
      </div>`;
    }
    /** The backups as a list: each with Keep, Download and Play from here, and swiped sideways to delete it. */
    function savesList(saves) {
      shown.clear();
      saves.forEach(s => shown.set(s.at, s));
      return `<p class="small muted play-saves-hint">Each game keeps its newest 10 saves and its last save at each badge count; older ones are cleared. Keep holds on to one for good. Swipe a save sideways to delete it.</p>
      <ul class="play-saves">${saves.map(s => `<li data-at="${s.at}" tabindex="0" aria-keyshortcuts="Delete" aria-label="Your save of ${esc(when(s.at))}${s.keep ? ', kept' : ''}. Press Delete to delete it.">
        <span class="t"><span class="tt"><b>${esc(when(s.at))}</b> <span class="small muted">${s.from === 'myboy' ? 'from My Boy' : s.from === 'file' ? 'from a file' : 'saved in game'}${s.cloudOnly ? ' · in your account' : s.inCloud ? ' · also in your account' : ' · this device'}</span>${s.pc === 'damaged' ? ' <span class="tag ban" title="Its PC boxes hold leftover memory (the v42-v45 intro skip). Playing from it repairs them.">PC damaged</span>' : ''}</span>
        <button class="play-keep" data-p="keep" data-at="${s.at}" aria-pressed="${s.keep ? 'true' : 'false'}" title="${s.keep ? 'Kept for good: tap to let the cleanup clear it when it’s old' : 'Keep this save for good: the cleanup never clears it'}">${ICON.pin}<span>Keep</span></button></span>
        <span class="small">${esc(partyLine(s.party))} · ${s.badges || 0} badge${s.badges === 1 ? '' : 's'}</span>
        <span class="row"><button class="btn small" data-p="dl" data-at="${s.at}">Download</button><button class="btn small" data-p="from" data-at="${s.at}">Play from here</button></span>
      </li>`).join('')}</ul>`;
    }
    let listed = [];
    let oldOpen = false;            // the start's backups list is open (a redraw keeps it so)
    async function drawPanel() {
      const el = host.querySelector('.play-panel'); if (!el) return;
      if (!panel) { el.hidden = true; el.innerHTML = ''; return; }
      el.hidden = false;
      if (panel === 'saves') {
        listed = await allSaves().catch(() => []);
        if (listed.length) scanSaves();
        const acct = await cloud();
        el.innerHTML = `<div class="card">
          <div class="row spread"><b>Saves</b><button class="btn small" data-p="close">Close</button></div>
          <p class="small muted">${acct ? 'Every save you make in the game is backed up to your account and this device.'
            : esc(LOCAL_ONLY) + ' Download your saves to keep them safe.'} A download is a .zip: load it here with Load a save file, or unzip it into MyBoy/save for My Boy.</p>
          ${confirmAsk ? `<div class="play-choice"><b>${esc(confirmAsk.text)}</b><div class="row"><button class="btn primary" data-p="confirm-yes">${esc(confirmAsk.yes)}</button><button class="btn" data-p="confirm-no">Cancel</button></div></div>` : ''}
          ${listed.length ? savesList(listed) : '<p>No saves yet. Save in the game (Start, then Save) and it shows up here.</p>'}
          <div class="row"><button class="btn small" data-p="save">Load a save file</button><button class="btn small" data-p="settings">Settings</button></div>
        </div>`;
      } else if (panel === 'settings') {
        el.innerHTML = `<div class="card">
          <div class="row spread"><b>Settings</b><button class="btn small" data-p="close">Close</button></div>
          <label class="row">Volume <input type="range" min="0" max="1" step="0.05" value="${settings.volume}" data-s="volume"></label>
          <label class="row"><input type="checkbox" data-s="pad"${settings.pad ? ' checked' : ''}> Show the touch buttons</label>
          <label class="row"><input type="checkbox" data-s="over"${settings.over ? ' checked' : ''}> Show the Coach’s next step on the game screen</label>
          <label class="row"><input type="checkbox" data-s="instantText"${settings.instantText ? ' checked' : ''}> Instant text (the game’s own Instant text speed, kept on)</label>
          <label class="row"><input type="checkbox" data-s="skipIntro"${settings.skipIntro ? ' checked' : ''}> Skip the intro: straight to Continue or New Game (from the next start)</label>
          ${stats ? `<p class="small muted">This device runs a frame in ${stats.msPerFrame.toFixed(1)} ms (the game needs one every ${(1000 / GBA_FPS).toFixed(1)} ms).</p>` : ''}
          <p class="small muted">Keys: arrows, X = A, Z = B, A = L, S = R, Enter = Start, Backspace = Select, hold Space for 2×, Tab for 1×, 2× or 3×.</p>
          <p class="small muted play-ver">${esc(versionLine())}</p>
        </div>`;
      }
    }
    /** Saves and settings open over the whole page; the game waits meanwhile and carries on when they close. */
    async function showPanel() {
      if (panel) setRunning(false);
      await drawPanel();
      const el = host.querySelector('.play-panel');
      if (el) el.scrollTop = 0;
    }
    function draw() {
      if (!built) build();
      setMessage();
      const game = view === 'game';
      host.querySelector('.play-setup').hidden = game;
      host.querySelector('.play-screen').hidden = !game;
      host.querySelector('.play-bar').hidden = !game;
      host.classList.toggle('ingame', game);
      document.body.classList.toggle('ingame', game && visible);
      host.classList.toggle('nopad', !settings.pad);
      if (env.onView && game !== lastGame) { lastGame = game; try { env.onView(game); } catch (e) { /* the Coach's own business */ } }
      if (view === 'setup') drawSetup();
      else { drawPanel(); showSpeed(); const b = host.querySelector('[data-p="sound"]'); if (b) b.innerHTML = settings.sound ? ICON.sound : ICON.mute; }
      zones = null;
    }

    // ---------------- swiping a backup away ----------------
    let swipe = null, swiped = 0, swipedLi = null;
    /** A backup in a list slides with a finger (or a mouse) sideways; let go past a third of its width (or 120px) and it
     *  is deleted, with an Undo. Up and down still scroll the list. Delete or Backspace on a focused one does the same. */
    function bindSwipe() {
      const reset = li => { li.classList.remove('swiping'); li.style.transform = ''; li.style.opacity = ''; };
      host.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const li = e.target.closest('.play-saves li[data-at]'); if (!li) return;
        swipe = { li, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, on: false };
      });
      host.addEventListener('pointermove', e => {
        const w = swipe; if (!w || e.pointerId !== w.id) return;
        const dx = e.clientX - w.x, dy = e.clientY - w.y;
        if (!w.on) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }   // scrolling
          if (Math.abs(dx) < 14) return;
          w.on = true; w.li.classList.add('swiping');
          try { w.li.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
        }
        const kept = w.li.querySelector('.play-keep[aria-pressed="true"]');
        w.dx = kept ? dx / 4 : dx;   // a kept one only gives a little
        w.li.style.transform = `translateX(${w.dx}px)`;
        w.li.style.opacity = String(1 - Math.min(0.6, Math.abs(w.dx) / (w.li.offsetWidth || 1)));
      });
      const end = (e, cancel) => {
        const w = swipe; if (!w || e.pointerId !== w.id) return;
        swipe = null;
        if (!w.on) return;
        swiped = Date.now(); swipedLi = w.li;
        const width = w.li.offsetWidth || 1, kept = w.li.querySelector('.play-keep[aria-pressed="true"]');
        const far = !cancel && Math.abs(kept ? w.dx * 4 : w.dx) > Math.min(120, width / 3);
        if (!far || kept) { reset(w.li); if (far && kept) deleteSave(+w.li.dataset.at); return; }
        w.li.classList.remove('swiping');
        w.li.classList.add('going');
        w.li.style.transform = `translateX(${Math.sign(w.dx) * width}px)`;
        w.li.style.opacity = '0';
        const at = +w.li.dataset.at;
        setTimeout(() => { if (deleteSave(at)) redrawSaves(); else reset(w.li); }, 180);
      };
      host.addEventListener('pointerup', e => end(e, false));
      host.addEventListener('pointercancel', e => end(e, true));
      host.addEventListener('keydown', e => {
        if (e.key !== 'Delete' && e.key !== 'Backspace') return;
        const li = e.target.closest && e.target.closest('.play-saves li[data-at]');
        if (!li || e.target !== li) return;
        e.preventDefault(); e.stopPropagation();   // not the game's Select
        const next = li.nextElementSibling || li.previousElementSibling, nextAt = next && next.dataset.at;
        if (deleteSave(+li.dataset.at)) {
          Promise.resolve(redrawSaves()).then(() => { const n = nextAt && host.querySelector(`.play-saves li[data-at="${nextAt}"]`); if (n) n.focus(); });
        }
      });
      host.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('play-old')) oldOpen = e.target.open; }, true);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && undo) commitDeletes(); });
    }
    /** The backup a list button is for (by its time, so a list that changed since it was drawn can't mix them up). */
    async function savedAt(b) {
      const at = +b.dataset.at;
      return shown.get(at) || (await allSaves().catch(() => [])).find(s => s.at === at) || null;
    }
    async function onClick(e) {
      if (swipedLi && Date.now() - swiped < 450 && swipedLi.contains(e.target)) return;   // the click that ends a swipe
      const b = e.target.closest('[data-p]'); if (!b) return;
      const p = b.dataset.p;
      switch (p) {
        case 'dismiss': {
          const h = message && message.hold; message = null; setMessage();
          if (h && playing && visible && !panel && !held) setRunning(true);
          else if (h) { const pz = host.querySelector('.play-paused'); if (pz) pz.hidden = running || !playing; }
          break;
        }
        case 'dl-last': { message = null; setMessage(); const s = (await allSaves().catch(() => []))[0]; if (s) download(s); break; }
        case 'rom': pickRom(); break;
        case 'save': pickSave(); break;
        case 'preview-play': playPreview(); break;
        case 'preview-cancel': preview = null; draw(); break;
        case 'resume-point': {
          const r = await store.get('resume').catch(() => null);
          if (r && r.state) start({ save: new Uint8Array(r.save), state: r.state, at: r.at }); else { message = { kind: 'note', text: 'That resume point is gone; play from your last save instead.' }; draw(); }
          break;
        }
        case 'resume-before': {
          const r = await store.get('resume').catch(() => null), k = await beforeSpot(r);
          if (!k) { message = { kind: 'note', text: 'That spot is gone; carry on where you left off, or play from your last save.' }; draw(); break; }
          confirmAsk = { text: `Go back to just before the last party set-up (${ago(k.at)})? What you did after it is dropped for good.`, yes: 'Go back', stay: true, run: async () => { await dropResume(); start({ save: new Uint8Array(k.save), state: k.state, at: k.at }); } };
          draw();
          break;
        }
        case 'last-save': {
          const saves = await allSaves().catch(() => []);
          const s = saves[0]; if (!s) break;
          const run = async () => {
            try { const bytes = await saveBytes(s); await dropResume(); start({ save: bytes, at: madeAt(s), label: 'Playing from your save of ' + when(s.at) }); }
            catch (err) { message = { kind: 'error', text: 'That save couldn’t be loaded (' + err.message + ').' }; draw(); }
          };
          // (v158) the spot you left off at is later than the save: say so before it goes. It used to go without a word
          const late = await laterSpot(madeAt(s));
          if (!late) { await run(); break; }
          confirmAsk = { text: dropText(`Your save of ${when(s.at)}`, late), yes: 'Play from the save', stay: true, run };
          draw();
          break;
        }
        case 'new': {
          const saves = await allSaves().catch(() => []);
          if (saves.length || (await store.get('resume').catch(() => null))) {
            confirmAsk = { text: `Start a new game without a save? Your backups stay in the list.${(await laterSpot(null)) ? ' The spot you left off at is dropped for good.' : ''}`, yes: 'New game', run: async () => { await dropResume(); start({ save: null, label: 'New game' }); } };
            draw();
          } else start({ save: null, label: 'New game' });
          break;
        }
        case 'confirm-yes': { const c = confirmAsk; confirmAsk = null; if (c) await c.run(); else draw(); break; }
        case 'confirm-no': confirmAsk = null; if (view === 'game') { drawPanel(); if (!panel) setRunning(true); } else draw(); break;
        case 'quit': quit(); break;
        case 'resume': setRunning(true); break;
        case 'ff': { const v = +b.dataset.v || 2; ff = ff === v ? 1 : v; sendSpeed(); showSpeed(); break; }
        case 'sound':
          settings.sound = !settings.sound; saveSettings();
          if (worker) worker.postMessage({ type: 'sound', on: settings.sound });
          if (settings.sound) startSound(); else pauseSound();
          b.innerHTML = settings.sound ? ICON.sound : ICON.mute;
          break;
        case 'full':
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          else host.requestFullscreen().catch(() => note('Full screen isn’t allowed here.'));
          break;
        case 'saves': panel = panel === 'saves' ? null : 'saves'; confirmAsk = null; await showPanel(); if (!panel) setRunning(true); break;
        case 'settings': panel = 'settings'; showPanel(); break;
        case 'close': panel = null; confirmAsk = null; drawPanel(); setRunning(true); break;
        case 'dl': { const s = await savedAt(b); if (s) download(s); break; }
        case 'keep': {
          const s = await savedAt(b); if (!s) break;
          const on = !s.keep;
          s.keep = on;
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          await setKeep(s, on);
          const focused = document.activeElement === b;
          await redrawSaves();
          if (focused) { const k = host.querySelector(`.play-keep[data-at="${s.at}"]`); if (k) k.focus(); }
          break;
        }
        case 'undo-del': undoDeletes(); break;
        case 'from': {
          const s = await savedAt(b); if (!s) break;
          const late = await laterSpot(madeAt(s));   // (v158) as for your last save, above
          confirmAsk = {
            text: playing ? `Play from the save of ${when(s.at)}? The game restarts from it: where you are now is dropped for good, with everything you did since that save. Every backup stays.`
              : late ? `${dropText(`Your save of ${when(s.at)}`, late)} Every backup stays.` : `Play from the save of ${when(s.at)}? Every backup stays.`,
            yes: 'Play from it', stay: !playing && !!late,
            run: async () => {
              try { const bytes = await saveBytes(s); if (playing) await snapshot(); await dropResume(); panel = null; start({ save: bytes, at: madeAt(s), label: 'Playing from your save of ' + when(s.at) }); }
              catch (err) { message = { kind: 'error', text: 'That save couldn’t be loaded (' + err.message + ').' }; draw(); }
            },
          };
          if (view === 'game') { setRunning(false); drawPanel(); } else draw();
          break;
        }
        default: break;
      }
    }
    host.addEventListener('change', e => {
      const t = e.target.closest('[data-s]'); if (!t) return;
      const k = t.dataset.s;
      if (k === 'volume') { settings.volume = +t.value; if (anode) anode.port.postMessage({ volume: settings.volume }); }
      else if (k === 'pad') { settings.pad = t.checked; host.classList.toggle('nopad', !settings.pad); zones = null; if (env.onView) { try { env.onView(view === 'game'); } catch (err) { /* the Coach's own business */ } } }
      else if (k === 'over') { settings.over = t.checked; paintOver(); if (env.onView) { try { env.onView(view === 'game'); } catch (err) { /* the Coach's own business */ } } }
      else if (k === 'instantText') { settings.instantText = t.checked; if (worker) worker.postMessage({ type: 'patches', text: settings.instantText }); }
      else if (k === 'skipIntro') settings.skipIntro = t.checked;
      saveSettings();
    });
    host.addEventListener('input', e => { const t = e.target.closest('[data-s="volume"]'); if (t && anode) anode.port.postMessage({ volume: +t.value }); });
    function saveSettings() { store.put('settings', Object.assign({}, settings)).catch(() => {}); }
    /** "Coach v48 · game v48": this page's version and the game thread's, which can lag if a browser kept an old copy. */
    function versionLine() {
      if (!engine) return `Coach ${APP_VERSION}`;
      if (engine === APP_VERSION) return `Coach ${APP_VERSION} · game ${engine}`;
      return `Coach ${APP_VERSION} · game ${engine === 'older' ? 'from before v48' : engine}: reload the page to update it`;
    }
    /** The Coach's next step over the top of the game screen, when that's on (the Coach hands it over as HTML). */
    let overHtml = '';
    function paintOver() {
      if (!built) return;
      const el = host.querySelector('.play-over'); if (!el) return;
      const on = !!(settings.over && overHtml);
      if (el.innerHTML !== overHtml) el.innerHTML = overHtml;
      el.hidden = !on;
    }
    store.get('settings').then(v => { if (v && typeof v === 'object') { Object.assign(settings, v); delete settings.ffSpeed; paintOver(); } }).catch(() => {});

    return {
      /** The Play screen comes into view: build it, carry on if a game is going. */
      show() {
        if (visible) return;
        visible = true;
        host.hidden = false;
        document.body.classList.add('playing');
        draw();
        document.body.classList.toggle('ingame', view === 'game');
        if (playing) setRunning(true);
      },
      /** Another screen: pause and keep the resume point. */
      hide() {
        if (!visible) return;
        visible = false;
        host.hidden = true;
        document.body.classList.remove('playing', 'ingame');
        if (playing) { setRunning(false); snapshot(); }
      },
      get playing() { return playing; },
      /** Coach plays: its own game carries on where it was, or (fresh) a new one starts. false without a game file. */
      async playsStart(fresh) {
        if (!PLAYS || loading) return false;
        if (!rom) { draw(); return false; }
        const r = fresh ? null : await store.get('resume').catch(() => null);
        if (playing) await quit();   // the game that's up makes room first
        if (fresh) { await store.del('resume').catch(() => {}); await store.del('resume-before').catch(() => {}); }
        await start(r && r.state ? { save: new Uint8Array(r.save), state: r.state } : { save: null });
        return playing;
      },
      /** A clean start for a new run (v53): the game stops (its save goes into the backups), between() runs with no
       *  game up (the Coach closes the run then), then a new game with no save, at the title screen. Nothing of the old
       *  game reaches the new run; saves and backups all stay (the resume point is replaced: its save is backed up). */
      async resetToTitle(between) {
        if (playing) {
          setRunning(false);
          const m = await ask('snapshot').catch(() => null);
          if (m && m.save) await backup(new Uint8Array(m.save), 'game').catch(() => null);
        }
        playing = false; panel = null; confirmAsk = null;
        if (worker) worker.postMessage({ type: 'unload' });
        if (env.onLive) { try { env.onLive({ type: 'live-stop' }); } catch (e) { /* the Coach's own trouble */ } }
        if (between) await between();
        await store.del('resume').catch(() => {});
        await store.del('resume-before').catch(() => {});
        await start({ save: null, label: 'New game' });
      },
      /** This page's version and the game thread's, in a line (the menus show it). */
      get version() { return APP_VERSION; },
      get versionLine() { return versionLine(); },
      /** Whether the touch pad is wanted (the setting; it shows on touch screens with a game up). */
      get padOn() { return !!settings.pad; },
      /** For checks: the core's last speed report. */
      get stats() { return stats; },
      /** The Coach's panel on this page: the live strip and every screen (the coach/ scripts fill it). */
      get coachEl() { if (!built) build(); return host.querySelector('.play-coach'); },
      /** In portrait the panel's screens take the touch pad's place while one is open (the pad comes back when it
       *  closes); in landscape the pad stays at the screen's edges either way. */
      dockOpen(on) {
        if (!built) build();
        on = !!on;
        if (host.classList.contains('dock-open') === on) return;
        host.classList.toggle('dock-open', on);
        if (on && fingers.size) { fingers.clear(); padUpdate(); }
        zones = null;
      },
      /** Whether the game screen is up (a game running or paused here). */
      get inGame() { return view === 'game'; },
      /** Whether the Coach's next step shows over the game screen (a setting). */
      get overOn() { return !!settings.over; },
      setOver(on) { settings.over = !!on; saveSettings(); paintOver(); },
      /** What shows over the game screen when that's on: the Coach's next step, as HTML ('' for nothing). */
      overlay(html) { html = html || ''; if (html === overHtml) return; overHtml = html; paintOver(); },
      /** Pause the game while something covers it (on), carry on after (off): for another layout's pages over the game. */
      hold(on) {
        held = !!on;
        if (held) { if (running) { setRunning(false); snapshot(); } }
        else if (playing && visible && !panel) setRunning(true);
      },
      get held() { return held; },
      get soundOn() { return !!settings.sound; },
      /** The game speed picked (1, 2 or 3); fast-forward held down doesn't count. */
      get speed() { return ff; },
      setSpeed(v) { v = Math.round(+v); ff = v === 2 || v === 3 ? v : 1; sendSpeed(); showSpeed(); },
      /** The Coach battles for you: one goal for the game thread to carry out by pressing the game's buttons (a move, a
       *  switch, run, one press), or null to stop. Returns its id; the answer comes to env.onPilot. */
      pilot(goal) {
        if (!worker || view !== 'game') return 0;
        const id = ++snapId;
        pilotNow = goal ? { id, kind: goal.kind, at: Date.now() } : null;
        worker.postMessage({ type: 'pilot', id, goal: goal || null });
        return id;
      },
      /** (v174) The goal the game thread is on ({ id, kind, at: when it last got a step further }), or null. */
      get pilotNow() { return view === 'game' ? pilotNow : null; },
      /** (v159) The Coach is about to set the party up: the game as it is now is kept as a second resume point. */
      mark() { if (view === 'game') markBefore(); },
      /** Coach plays: one goal for the hands (emu/hands.js: walk, talk, answer), or null to stop. Returns its id; the
       *  answer comes to env.onHands. */
      hands(goal) {
        if (!PLAYS || !worker || view !== 'game') return 0;
        const id = ++snapId;
        worker.postMessage({ type: 'hands', id, goal: goal || null });
        return id;
      },
      /** Coach plays: where the game is ({ me, people, flags, items }). */
      look(what) { return PLAYS && worker && view === 'game' ? ask('look', what) : Promise.resolve(null); },
      /** (v158) Which of these trainers the game has as beaten (its own mark for each): { ok, beat: [ids] }. It only reads. */
      beat(ids) { return worker && view === 'game' ? ask('beat', { ids }) : Promise.resolve({ ok: false, beat: [] }); },
      /** (v126) A Pokémon's nature changed in the game's memory (party or PC): { ok, pid (its new personality), why }. */
      nature(pid, nat, base) {
        if (!worker || view !== 'game') return Promise.resolve({ ok: false, why: 'gone' });
        return ask('nature', { pid, nat, base });
      },
      /** (v89) Record your button presses (on), or stop and send them to env.onRec (off). */
      record(on) {
        if (!worker || view !== 'game') return false;
        worker.postMessage({ type: 'rec', on: !!on });
        return true;
      },
    };
  }

  root.createPlay = createPlay;
})(typeof self !== 'undefined' ? self : this);
