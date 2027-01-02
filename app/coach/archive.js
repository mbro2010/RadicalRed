/* Nuzlocke Coach UI: the Coach's own runs (Coach plays) kept in your account (v166), so what went wrong can be looked at
 * without copying anything out of the phone. The player's words: "Yes, save its runs".
 *
 * Where: data/users/<you>/logs/coachruns, a collection of its own. Your runs, fights and logs are elsewhere (logs/fights,
 * logs/runs, the documents above them) and are neither read nor written here. (v176) Only the run's first document is read
 * back, when Coach plays carries on a run whose record in this browser is behind it (arcBack).
 *   <rid>            the run: kind 'run', how it ended, team, catches, how far (rid: 'c' + when it started)
 *   <rid>-f-<key>    one battle's log, as Coach plays keeps it: kind 'fight'
 *   <rid>-l-<page>   a page of its run log: kind 'log'
 * How: Coach plays puts each document in an outbox in this browser (IndexedDB, so it can't fill the storage the pages
 * share), and whichever of the two pages can reach the account sends it and takes it out. The newest ARC.KEEP runs keep
 * their battles and logs; older ones keep their first document. A classic script in the coach/ scripts' shared scope. */
'use strict';
  const ARC = { DB: 'rrcoach-outbox', KEEP: 25, LS: 'rrcoach:plays', DONE: 'rrcoach:plays:kept', db: null, busy: false, timer: 0, state: '' };
  function arcOpen() {
    if (!ARC.db) ARC.db = new Promise((res, rej) => {
      if (typeof indexedDB === 'undefined') { rej(new Error('none')); return; }
      const r = indexedDB.open(ARC.DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = r.onblocked = () => { ARC.db = null; rej(r.error || new Error('blocked')); };
    });
    return ARC.db;
  }
  /** One step on the outbox: do(store) gives a request (or nothing); its result once the whole step is safely in. */
  async function arcStep(how, act) {
    const db = await arcOpen();
    return new Promise((res, rej) => { const t = db.transaction('docs', how), r = act(t.objectStore('docs')); t.oncomplete = () => res(r ? r.result : undefined); t.onerror = t.onabort = () => rej(t.error || new Error('outbox')); });
  }
  const arcRid = started => 'c' + (started || 0);
  function arcPut(id, body, wait) {
    return arcStep('readwrite', s => { s.put({ id, at: Date.now() + Math.random(), body: plain(Object.assign({ v: 1, updated: Date.now() }, body)) }); }).then(() => arcSoon(wait || 4000), () => { /* no outbox in this browser: the run goes on */ });
  }
  /** Send in ms, or sooner if that was already due. */
  function arcSoon(ms) {
    const due = Date.now() + ms; if (ARC.timer && ARC.due <= due) return;
    clearTimeout(ARC.timer); ARC.due = due; ARC.timer = setTimeout(() => { ARC.timer = 0; arcSend(); }, ms);
  }
  /** What's in the outbox, into the account, oldest first; what couldn't go stays for the next time (or the other page). */
  async function arcSend() {
    if (ARC.busy) { arcSoon(5000); return; } ARC.busy = true;
    let again = 0;
    try {
      const all = (await arcStep('readonly', s => s.getAll())).sort((a, b) => a.at - b.at); if (!all.length) return;
      const a = await accountReal(); if (!a.writable) { ARC.state = 'waits'; return; }
      const col = a.db.collection('data/users/' + a.id + '/logs/coachruns'); let over = false;
      let bad = 0;
      for (const d of all) {
        try { await col.doc(d.id).set(d.body); } catch (e) { again = 300000; if (++bad > 2) throw e; continue; }   // one it won't take doesn't hold up the rest
        await arcStep('readwrite', s => { const g = s.get(d.id); g.onsuccess = () => { if (g.result && g.result.at === d.at) s.delete(d.id); }; });   // a newer one put there meanwhile stays
        if (d.body.kind === 'run' && d.body.result) over = true;
      }
      ARC.state = bad ? 'waits' : 'saved'; if (over) await arcTrim(col);
    } catch (e) { ARC.state = 'waits'; again = 300000; } finally { ARC.busy = false; }
    if (again) arcSoon(again);
  }
  /** Past the newest ARC.KEEP runs, only the first document stays. Only ever what this file wrote. */
  async function arcTrim(col) {
    const snap = await col.where('kind', '==', 'run').get(), runs = snap.docs.map(d => ({ id: d.id, b: d.data() })).filter(x => /^c\d+$/.test(x.id)).sort((x, y) => (y.b.started || 0) - (x.b.started || 0));
    for (const x of runs.slice(ARC.KEEP).filter(y => !y.b.trimmed)) {
      const mine = await col.where('rid', '==', x.id).get();
      for (const d of mine.docs) if (d.id !== x.id && d.id.startsWith(x.id + '-')) await col.doc(d.id).delete();
      await col.doc(x.id).set(Object.assign(plain(x.b), { trimmed: true }));
    }
  }

  // ---------------- what goes in ----------------
  function arcFight(doc) { if (!S.run.started) return; const rid = arcRid(S.run.started); return arcPut(`${rid}-f-${doc.key}`, Object.assign({}, doc, { kind: 'fight', rid })); }
  function arcLog(no, page, body) {
    const h = S.run.no === no ? S.run : S.history.find(x => x.no === no); if (!h || !h.started) return;
    const up = h.logUp && page >= h.logUp.from ? h.logUp.by : 0;   // (v176) after pages only the account has
    const rid = arcRid(h.started); arcPut(`${rid}-l-${page + up}`, Object.assign({}, body, { kind: 'log', rid }), 60000);   // written over every few seconds while it plays: sent once a minute at most
  }
  /** The run itself: h, its place on the Coach's list once it's over; while it goes on, what it has so far. */
  function arcRun(h, run, roster) {
    run = run || S.run; const o = h || { no: run.no, started: run.started, result: null, starter: run.cpStarter || run.starter || null, mode: run.mode || 'normal', progress: { beaten: (run.beaten || []).length },
      encList: Object.entries(run.enc || {}).filter(([, e]) => e).map(([area, e]) => ({ area, r: e.r || null, s: e.s != null ? e.s : null })), team: (roster || S.roster).map(m => ({ s: m.s, lv: m.lv, nick: m.nick || '', box: m.box, met: m.met || '', died: m.died || null })) };
    if (!o.started) return Promise.resolve();
    return arcPut(arcRid(o.started), Object.assign({}, o, { kind: 'run', rid: arcRid(o.started), app: typeof APP_VERSION !== 'undefined' ? APP_VERSION : (PLAY && PLAY.version) || null, beaten: h && run.started !== h.started ? null : run.beaten || [], stopped: CP_WHY() }));
  }
  /** (v176) The record this browser has of the run can be behind (its storage was full): what the account, or the outbox, knows
   *  of the same run and this one doesn't is taken in, before anything newer is sent over it. Once a page. */
  function arcBack() { return ARC.now || (ARC.now = arcBack0().finally(() => { ARC.now = null; })); }
  async function arcBack0() {
    if (!PLAYS || ARC.back || !S.run.started || S.run.cpOver || !S.roster.length) return 0;
    const id = arcRid(S.run.started), started = S.run.started, all = [];
    try { const d = await arcStep('readonly', s => s.get(id)); if (d && d.body) all.push(d.body); } catch (e) { /* no outbox */ }
    let col = null;
    try { const a = await accountReal(); if (a.db && a.id) { col = a.db.collection('data/users/' + a.id + '/logs/coachruns'); const d = await col.doc(id).get(), b = d && d.exists !== false && d.data(); if (b) all.push(plain(b)); ARC.back = true; } } catch (e) { /* not now */ }
    if (S.run.started !== started) return 0;
    const since = arcSince();
    let n = 0; for (const b of all.sort((x, y) => (x.updated || 0) - (y.updated || 0))) n += arcTake(b);
    if (n || all.some(b => b.kind === 'run' && b.started === started && !b.result && b.updated > since + 5000)) {   // behind: who was beaten and who fell in the battles since then
      const fights = new Map();
      try { for (const d of await arcStep('readonly', s => s.getAll())) if (d.body && d.body.rid === id && d.body.kind === 'fight') fights.set(d.id, d.body); } catch (e) { /* no outbox */ }
      try { if (col) for (const d of (await col.where('rid', '==', id).get()).docs) { const b = d.data(); if (b && b.kind === 'fight' && !fights.has(d.id)) fights.set(d.id, plain(b)); } } catch (e) { ARC.back = false; }
      if (S.run.started !== started) return 0;
      for (const f of [...fights.values()].sort((a, b) => (a.ended || 0) - (b.ended || 0))) if ((f.ended || 0) > since) {
        if (f.result === 'won' && !f.trial && D.bosses.some(b => b.i === f.bi && !b.route) && !S.run.beaten.includes(f.bi)) { S.run.beaten.push(f.bi); n++; }
        n += arcFell(f);
      }
    }
    if (n && col && !S.run.logUp) {   // the log goes on after the pages only the account has
      try {
        let from = 0; while (localStorage.getItem(`${LS_KEY}:runlog:run-${S.run.no}-${from}`)) from++;
        let to = from; while (from && to < from + 60) { const d = await col.doc(`${id}-l-${to}`).get(); if (!d || d.exists === false || !d.data()) break; to++; }
        if (to > from && S.run.started === started) S.run.logUp = { from, by: to - from };
      } catch (e) { /* the log only */ }
    }
    if (n) { runLog('back', { n }); store.saveRun(); render(); }
    return n;
  }
  /** The last thing this browser's record of the run knows of. */
  const arcSince = () => store.savedAt || Math.max(0, ...S.roster.map(m => (m.died && m.died.at) || 0));   // one from before v176 doesn't say when it was saved
  /** Who fell in a battle, by its log: in the turn someone fainted, whose health went to 0 in the party as it went in. That
   *  tells apart two with the same name, and a partner's Pokémon (in the last three places, in a battle fought together). */
  function arcFell(f) {
    if (f.trial || f.result === 'lost') return 0;
    let n = 0;
    for (const x of f.faints || []) {
      const i = (f.turns || []).findIndex(t => t.t === x.turn), hp = k => (f.turns[k] && f.turns[k].hp && f.turns[k].hp.p) || [], a = nameKey(x.name);
      const named = y => nameKey(y.name).startsWith(a.slice(0, 5)) || nameKey(y.sp).startsWith(a.slice(0, 5)), out = k => (f.turns[k] && f.turns[k].out && f.turns[k].out.p) || [];
      const now = k => hp(i)[k] === 0 && !(i > 0 && hp(i - 1)[k] === 0), late = k => hp(i)[k] > 0 && hp(i + 1)[k] === 0 && out(i - 1).includes(k) && !out(i).includes(k);   // the turn's health can be from just before it fell: then it left the field, and has none the turn after
      let at = i < 0 ? -1 : (f.you || []).findIndex((y, k) => now(k) && named(y)); if (at < 0 && i >= 0) at = (f.you || []).findIndex((y, k) => late(k) && named(y));
      const y = at < 0 ? null : f.you[at]; if (!y) continue;
      const live = S.roster.filter(r => r.box !== 'dead'), m = (y.pid && live.find(r => r.pid === y.pid)) || (y.pid ? null : live.find(r => spName(r.s) === y.sp && (!r.nick || r.nick === y.name || y.name === y.sp)));
      if (!m) continue;
      m.box = 'dead'; m.died = { at: f.ended || Date.now(), before: `${f.cls || ''} ${f.fight || ''}`.trim() }; if (x.cause) m.died.cause = x.cause;
      runLog('died', { mon: monShort(m), before: m.died.before, cause: x.cause || undefined, late: 1 }); n++;
    }
    return n;
  }
  const nameKey = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  /** What a newer first document of this run has that the record here doesn't: who was beaten, encounters, who fainted. */
  function arcTake(b) {
    if (!b || b.kind !== 'run' || b.started !== S.run.started || b.result || (store.savedAt && !(b.updated > store.savedAt + 5000))) return 0;
    let n = 0;
    const won = (b.beaten || []).filter(i => !S.run.beaten.includes(i)); if (won.length) { S.run.beaten = [...new Set(S.run.beaten.concat(won))]; n += won.length; }
    const enc = S.run.enc || (S.run.enc = {}); for (const e of b.encList || []) if (e.area && !enc[e.area]) { enc[e.area] = { r: e.r, s: e.s }; n++; }
    // the document has no personalities: one that fainted is known by where it was met, then by its name and species
    for (const t of (b.team || []).filter(x => x.box === 'dead' && x.met)) {
      const same = l => l.filter(r => r.met === t.met), dead = same(S.roster.filter(r => r.box === 'dead')), live = same(S.roster.filter(r => r.box !== 'dead'));
      if (dead.length >= same(b.team.filter(x => x.box === 'dead')).length || !live.length) continue;
      const m = live.find(r => r.s === t.s && (r.nick || '') === (t.nick || '')) || live.find(r => r.s === t.s) || (live.length === 1 ? live[0] : null); if (!m) continue;
      m.box = 'dead'; m.died = t.died || { at: b.updated, before: '' }; n++;
    }
    return n;
  }
  const CP_WHY = () => (typeof CP !== 'undefined' && CP.over === false && !CP.on ? `${CP.say || ''} ${CP.why || ''}`.trim() || null : null);
  /** Runs played before this was here: whatever this browser still has of them, once. Works from either page, and only
   *  reads what Coach plays keeps. */
  async function arcOld() {
    const get = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
    const v = get(ARC.LS); if (!v || !v.run) return;
    const done = get(ARC.DONE) || {}, H = v.history || [], runs = H.slice(); if ((v.roster || []).length && !H.some(h => h.started === v.run.started)) runs.push(null);
    try {
      for (const h of runs) {
        const r = h || v.run, rid = arcRid(r.started); if (!r.started || done[rid] || (!h && r.saved)) continue;   // (v176) a run saved since sends itself, and what the account has of it may be newer
        await arcStep('readwrite', s => {
          const put = (id, body) => s.put({ id, at: Date.now() + Math.random(), body: plain(Object.assign({ v: 1, updated: Date.now() }, body)) });
          put(rid, h ? Object.assign({}, h, { kind: 'run', rid, beaten: h.started === v.run.started ? v.run.beaten || [] : null, part: true })
            : { kind: 'run', rid, no: r.no, started: r.started, result: null, starter: r.cpStarter || r.starter || null, mode: r.mode || 'normal', beaten: r.beaten || [], team: v.roster.map(m => ({ s: m.s, lv: m.lv, box: m.box, met: m.met || '', died: m.died || null })), part: true });
          for (const f of get(ARC.LS + ':fights') || []) if (f && f.run === r.no && (f.started || 0) >= r.started) put(`${rid}-f-${f.key}`, Object.assign({}, f, { kind: 'fight', rid }));
          for (let p = 0; p < 200; p++) { const L = get(`${ARC.LS}:runlog:run-${r.no}-${p}`); if (!L) break; if (!L.cut) put(`${rid}-l-${p}`, Object.assign({}, L, { kind: 'log', rid })); }
        });
        done[rid] = 1; localStorage.setItem(ARC.DONE, JSON.stringify(done));
      }
    } catch (e) { /* no outbox here: tried again next time */ }
  }
  window.addEventListener && window.addEventListener('load', () => setTimeout(() => { arcBack().catch(() => 0).then(arcOld).then(() => arcSoon(1000)); }, 6000));
