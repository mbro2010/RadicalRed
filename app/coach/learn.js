/* Nuzlocke Coach UI: what finished runs teach (v154), the Coach's own (Coach plays) and yours. The player's ask: "I basically want
 * it to self learn from doing its own runs to truly master the game first hand and take those findings to my runs".
 *
 * Each finished run leaves one small record: every trainer fight (its six, whether it won, what it had been told, who fell
 * to what, and how each of theirs moved against what the Coach expected), where the run ended, what it got stuck on.
 * Nothing is worked out for good: the lessons are read off the records each time, so a run more can confirm or undo one.
 *   - a habit: a trainer's Pokémon used a move the Coach didn't expect, in LRN.OWN separate runs for the Coach's own play and
 *     LRN.YOURS before it reaches your coach, and more often than it was wrongly expected there. It counts like a habit the
 *     Coach saw itself (core.js habitTally), at its lightest weight.
 *   - a hard fight: it took Pokémon or ended the run in that many runs. The Coach's own next plan for it is the longer
 *     search; your threat check says so.
 *   - a team that beat it: where the longer search starts one of its two looks. Never a pick by itself: it's played
 *     against the others on the same dice.
 *   - a snag: something it can do without that failed in its last two runs of this version is left out from the start.
 *   - (v166) who's in the way: a trainer without a plan of their own who cost the Coach's own run Pokémon, or ended it, is
 *     planned for on that stretch from the next run on (lrnMeets), and one lost run is enough for the longer search.
 * It can't learn a fight the game data doesn't have, a new way across a map, or a rule of the game: those are changes here.
 * Where: each page writes its own list in this browser (KEY + 'coach', KEY + 'you') and only reads the other's. Your page
 * also keeps the records in your account (logs/learned), one document a run, so they follow you to another device, and so
 * does the Coach's page with its own (v166). A classic script in the coach/ scripts' shared scope. */
'use strict';
  const LRN = { KEY: 'rrcoach:learned:', OWN: 2, YOURS: 3, KEEP: 60, SIZE: 700000, cache: null };
  const lrnMine = () => (PLAYS ? 'coach' : 'you');
  function lrnRead(who) {
    try { const x = JSON.parse(localStorage.getItem(LRN.KEY + who) || 'null'); return x && x.v === 1 && Array.isArray(x.runs) ? x.runs.filter(r => r && r.id && Array.isArray(r.fights)) : []; } catch (e) { return []; }
  }
  /** Every record this page can see, each once, newest first. */
  function lrnRuns() {
    if (LRN.cache) return LRN.cache;
    const by = new Map(); for (const r of lrnRead('coach').concat(lrnRead('you'))) if (!by.has(r.id) || (by.get(r.id).at || 0) < (r.at || 0)) by.set(r.id, r);
    return (LRN.cache = [...by.values()].sort((a, b) => (b.at || 0) - (a.at || 0)));
  }
  /** These records onto this page's own list: the newest LRN.KEEP, and no more than LRN.SIZE characters. */
  function lrnWrite(more) {
    const by = new Map(lrnRead(lrnMine()).map(r => [r.id, r])); for (const r of more) by.set(r.id, r);
    const runs = [...by.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, LRN.KEEP);
    while (runs.length > 1 && JSON.stringify(runs).length > LRN.SIZE) runs.pop();
    try { localStorage.setItem(LRN.KEY + lrnMine(), JSON.stringify({ v: 1, runs })); } catch (e) { /* storage blocked */ }
    LRN.cache = null;
  }
  window.addEventListener && window.addEventListener('storage', e => { if (!e.key || e.key.startsWith(LRN.KEY)) LRN.cache = null; });

  // ---------------- what's kept of a run ----------------
  /** A fight's log (follow.js saveGameFight) in short, or null when it teaches nothing (wild, a trial, not played out). */
  function lrnFight(f) {
    if (!f || f.tid == null || f.trial || !['won', 'lost'].includes(f.result)) return null;
    const mv = {};
    for (const c of f.checks || []) {   // [used when something else was expected, expected when it used something else, called right]
      if (!c || !c.mon || !c.actual) continue;
      const M = mv[String(c.mon).toLowerCase()] || (mv[String(c.mon).toLowerCase()] = {}), at = n => M[n] || (M[n] = [0, 0, 0]);
      if (c.ok) at(c.actual)[2]++; else { at(c.actual)[0]++; if (c.predicted) at(c.predicted)[1]++; }
    }
    return { tid: f.tid, n: f.fight || '', md: f.mode === 'normal' ? 'normal' : 'hardcore', cap: f.cap || null, won: f.result === 'won', at: f.started || 0,
      leg: f.leg || null, map: f.map || null, un: f.un ? 1 : 0, six: (f.you || []).map(m => m.sp || m.name), fell: (f.faints || []).map(x => [x.name, x.cause || '']), mv };
  }
  /** One run's record. `fights`: its fight logs in short (lrnFight); `end`: { tid, n } of the fight it ended at, or null. */
  function lrnRecord(o) {
    return { id: `${o.src}-${o.started || 0}-${o.no || 0}`, src: o.src, no: o.no || null, at: Date.now(), v: typeof APP_VERSION !== 'undefined' ? APP_VERSION : (PLAY && PLAY.version) || '',
      res: o.res, end: o.end || null, mins: o.mins || null, fights: (o.fights || []).filter(Boolean), snags: o.snags || [], got: o.got || [] };
  }

  // ---------------- what the records say ----------------
  const lrnUse = () => (PLAYS ? { runs: lrnRuns(), need: LRN.OWN } : { runs: lrnRuns().filter(r => r.src === 'coach'), need: LRN.YOURS });   // your own runs are in your coach's memory already
  const lrnDropped = () => { const M = S.run && S.run.memo; return (M && M.lrnOff) || {}; };
  const lrnFights = (runs, mode, tid) => runs.flatMap(r => r.fights.filter(f => f.tid === tid && (f.md === mode || oneTeam(tid))).slice(-1).map(f => ({ f, r })));
  const lrnKey = (k, tid, a, b) => [k, tid, a || '', b || ''].join('|');
  /** The habits the records bear out for a trainer: [{ mon, move, runs, seen, against }]. */
  function lrnHabits(mode, tid) {
    const { runs, need } = lrnUse(), T = new Map(), off = lrnDropped();
    for (const { f } of lrnFights(runs, mode, tid)) for (const [mon, M] of Object.entries(f.mv || {})) for (const [move, [miss, wrong]] of Object.entries(M)) {
      const k = lrnKey('habit', tid, mon, move), x = T.get(k) || { key: k, mon, move, runs: 0, seen: 0, against: 0 };
      if (miss) x.runs++; x.seen += miss; x.against += wrong; T.set(k, x);
    }
    return [...T.values()].filter(x => x.runs >= need && x.seen > x.against && !off[x.key]);
  }
  /** Those, for one Pokémon, as a tally for core.js habitTally (2: the lightest a habit can count), or null. */
  function lrnTally(mode, tid, mon) {
    if (tid == null || S.example || !lrnRuns().length) return null;
    const out = {}; for (const x of lrnHabits(mode, tid)) if (E.sameMon(x.mon, mon)) out[x.move] = 2;
    return Object.keys(out).length ? out : null;
  }
  /** How a fight went in the records: { faced, hurt, ended, fell: [[what did it, runs]], six } when it was hard often enough, else null. */
  function lrnHard(mode, tid) {
    const { runs, need } = lrnUse(), all = lrnFights(runs, mode, tid); if (!all.length || lrnDropped()[lrnKey('hard', tid)]) return null;
    const bad = all.filter(x => !x.f.won || x.f.fell.length), by = new Map();
    if (bad.length < need && !(PLAYS && all.some(x => !x.f.won || x.f.un))) return null;   // (v166) for the Coach's own play one run it ended is enough, or one Pokémon lost without a plan
    for (const { f } of bad) for (const c of new Set(f.fell.map(x => x[1].replace(/ \(critical hit\)$/, '')).filter(Boolean))) by.set(c, (by.get(c) || 0) + 1);
    return { key: lrnKey('hard', tid), faced: all.length, hurt: bad.length, ended: all.filter(x => !x.f.won).length, fell: [...by].sort((a, b) => b[1] - a[1]).slice(0, 2) };
  }
  /** For the longer search: the six that beat this trainer losing the fewest, as places in this roster (four of them or
   *  more are here; the rest are filled in), or null. */
  function lrnTeam(mode, tid, roster, size) {
    const names = roster.map(r => (E.sp(r.s) || {}).n), n = size || 6; if (roster.length <= n) return null;
    let best = null;
    for (const { f } of lrnFights(lrnUse().runs, mode, tid)) {
      if (!f.won) continue;
      const at = [...new Set(f.six.map(s => names.indexOf(s)).filter(i => i >= 0))].slice(0, n), x = { at, lost: f.fell.length };
      if (at.length >= Math.min(4, n) && (!best || x.lost < best.lost || (x.lost === best.lost && at.length > best.at.length))) best = x;
    }
    if (!best) return null;
    for (let i = 0; best.at.length < n && i < roster.length; i++) if (!best.at.includes(i)) best.at.push(i);
    return best.at;
  }

  // ---------------- the Coach's own runs (bot.js) ----------------
  /** A fight of the Coach's own run ended: into the record it keeps with the run. */
  function lrnNote(doc) {
    if (!PLAYS) return;
    if (!S.run.lrn) S.run.lrn = lrnLeft(S.run).filter(f => f.at !== doc.started);   // a run begun before the Coach learned: what's left of its fights
    const f = lrnFight(Object.assign({ leg: typeof CP !== 'undefined' ? CP.leg : null, map: GL.st ? GL.st.g + '.' + GL.st.n : null, un: !lrnPlanned(doc.tid) }, doc)); if (f) S.run.lrn.push(f);
  }
  /** Whether Coach plays plans for that trainer before the fight anyway. */
  const lrnPlanned = tid => typeof cpFoes !== 'function' || cpFoes().some(x => x[1] === 0x500 + tid) || CP_FIGHTS.some(f => (f.meet || []).includes(tid));
  /** (v166) The fights this browser still has of a run, in short: the full logs of the last 25 battles, and the rest from its
   *  run log (who, the six, who fell to what; not what each of theirs used). They don't say what the run was on its way
   *  to: the next fight on the list stands in for it. */
  function lrnLeft(r) {
    let all = []; try { all = JSON.parse(localStorage.getItem(LS_KEY + ':fights') || '[]'); } catch (e) { all = []; }
    all = all.filter(f => f && f.run === r.no && (f.started || 0) >= (r.started || 0));
    const have = new Set(all.map(f => f.key)); all = all.concat(lrnLogged(r).filter(f => !have.has(f.key))).sort((a, b) => a.started - b.started);
    let next = null; const out = [];
    for (const f of all.slice().reverse()) { const un = !lrnPlanned(f.tid), L = !un && f.bi != null && lrnStop(f.bi); if (L) next = 'b:' + L.bi; out.unshift(lrnFight(Object.assign({}, f, { un, leg: un ? next : null }))); }
    return out.filter(Boolean);
  }
  /** The entry of the page's list a fight belongs to (a rival has three teams, one entry). */
  const lrnStop = bi => CP_FIGHTS.find(x => x.bi != null && bi >= x.bi && bi <= x.bi + (x.set ? 2 : x.two ? 1 : 0));
  /** A run's trainer fights from its run log, as fight logs. The log has names only: a name on the list is its first fight not
   *  yet had (a rival: each of the three teams it may have been), someone else goes by the area too. Unclear ones are left out. */
  function lrnLogged(r) {
    const ev = []; try { for (let p = 0; p < 200; p++) { const L = JSON.parse(localStorage.getItem(`${LS_KEY}:runlog:run-${r.no}-${p}`) || 'null'); if (!L) break; ev.push(...(L.ev || [])); } } catch (e) { /* what was read so far */ }
    const list = cpFoes().map(x => D.bosses[x[0]]), used = new Set(), out = []; let go = null;
    for (const e of ev) {
      if ((e.at || 0) < (r.started || 0)) continue;
      if (e.k === 'fight') { go = e; continue; }
      if (e.k !== 'fightEnd' || !go || go.f !== e.f) continue;
      const g = go; go = null; if (g.kind !== 'trainer' || e.trial || !['won', 'lost'].includes(e.res)) continue;
      const first = list.find(b => b.n === e.f && !used.has(b.i)), L = first && lrnStop(first.i), mine = !first ? [] : L && L.set ? [0, 1, 2].map(k => D.bosses[L.bi + k]) : [first];
      const others = D.bosses.filter(b => b.n === e.f && !list.includes(b) && !b.scripted && b.partOf == null && (b.areas || []).includes(g.area));
      const who = first && !others.length ? mine : !first && others.length === 1 ? others : [];
      for (const b of who) {
        used.add(b.i);
        out.push({ key: e.log || null, started: e.log ? parseInt(e.log, 10) || e.at : e.at, tid: b.id, bi: b.i, fight: b.n, mode: r.mode || 'normal', result: e.res, you: (g.team || []).map(t => ({ sp: String(t).replace(/ Lv \d+.*$/, '') })),
          faints: (e.faints || []).map(x => { const m = /^(.*?)(?: \((.*)\))?(?: turn \d+)?$/.exec(x) || []; return { name: m[1] || x, cause: m[2] || '' }; }) });
      }
    }
    return out;
  }
  /** Runs that ended before the Coach learned from them: a record each, from what's left. */
  function lrnCatchUp() {
    if (!PLAYS) return;
    const have = new Set(lrnRead('coach').map(r => r.id)), out = [];
    for (const h of S.history) {
      if (have.has(`coach-${h.started || 0}-${h.no || 0}`) || (h.started === S.run.started && !S.run.cpOver)) continue;   // (or still going on)
      const fights = lrnLeft(h); if (!fights.length) continue;
      const L = fights.filter(f => !f.won).pop();
      out.push(Object.assign(lrnRecord({ src: 'coach', started: h.started, no: h.no, res: h.result, mins: h.mins, end: h.result === 'wipe' && L ? { tid: L.tid, n: L.n } : null, fights }), { at: h.ended || Date.now() }));
    }
    if (out.length) { lrnWrite(out); lrnSync(); }
  }
  /** (v166) Who cost it Pokémon or the run on this leg (what Coach plays was on its way to: bot.js CP.leg) without a plan of
   *  their own, in its last five runs: planned for before it sets out. As [{ b: the fight, map, past: who that run had met before them }], in the order they came. */
  function lrnMeets(leg) {
    const out = new Map(), off = lrnDropped();
    for (const r of lrnUse().runs.slice(0, 5)) for (const f of r.fights) if (f.un && f.leg === leg && (!f.won || f.fell.length) && !out.has(f.tid) && !off[lrnKey('hard', f.tid)]) out.set(f.tid, { map: f.map, past: r.fights.slice(0, r.fights.indexOf(f)).map(x => x.tid) });
    return [...out].slice(0, 6).map(([tid, x]) => Object.assign(x, { b: D.bosses.find(b => b.id === tid) })).filter(x => x.b);
  }
  /** Its run is over (h: its place in the list of runs). */
  function lrnKeepOwn(h) {
    const L = GL.last, b = h.result === 'wipe' && L && L.result === 'lost' && L.t ? L.t.b : null;
    lrnWrite([lrnRecord({ src: 'coach', started: S.run.started, no: h.no, res: h.result, mins: h.mins, end: b ? { tid: b.id, n: b.n } : null, fights: S.run.lrn || [], snags: S.run.cpSnags || [], got: S.run.cpGot || [] })]); lrnSync();
  }
  /** What to leave out from the start: it failed in both of the last two runs of this version, and didn't work in either. */
  function lrnSnags() {
    const v = PLAY && PLAY.version, last = lrnRuns().filter(r => r.src === 'coach' && r.v === v).slice(0, LRN.OWN);
    if (last.length < LRN.OWN) return [];
    return (last[0].snags || []).filter(k => last.every(r => (r.snags || []).includes(k) && !(r.got || []).includes(k)));
  }

  // ---------------- your runs, and your account ----------------
  /** Your run ended (runs.js endRun): its record, for the Coach's own runs to learn from. */
  async function lrnKeepYours(h, wall) {
    try {
      const all = await store.loadFights(200), fights = all.filter(f => f.run === h.no && (f.started || 0) >= (h.started || 0) - 86400000).reverse().map(lrnFight).filter(Boolean);
      if (!fights.length) return;
      const r = lrnRecord({ src: 'you', started: h.started, no: h.no, res: h.result, end: wall ? { tid: wall.id, n: wall.n } : null, fights });
      lrnWrite([r]); await lrnSync();
    } catch (e) { /* the run ends all the same */ }
  }
  /** This page and your account (logs/learned): records only one of them has go to the other. (v166) Coach plays does it too,
   *  so what it learned on one device counts on the next: it sends its own runs only, and without the account it goes on
   *  with what this browser has (your page sends those when it's opened). */
  let lrnBusy = false, lrnAgain = false;
  async function lrnSync() {
    if (S.example || (!PLAYS && store.mode !== 'db')) return;
    if (lrnBusy) { lrnAgain = true; return; }
    lrnBusy = true;
    try {
      let col = null;
      if (PLAYS) { const a = await accountReal(); if (!a.writable) return; col = a.db.collection('data/users/' + a.id + '/logs/learned'); } else col = store.col.doc('logs').collection('learned');
      const snap = await col.orderBy('at', 'desc').limit(LRN.KEEP).get(), there = new Map(), got = [];
      for (const d of snap.docs) { const b = plain(d.data()); there.set(d.id, b.at || 0); try { got.push(JSON.parse(b.rec)); } catch (e) { /* not one of ours */ } }
      const here = lrnRuns(), oldest = got.length >= LRN.KEEP ? Math.min(...got.map(r => r.at || 0)) : 0;
      for (const r of here) if ((!PLAYS || r.src === 'coach') && (there.has(r.id) ? there.get(r.id) < (r.at || 0) : (r.at || 0) >= oldest)) await col.doc(r.id).set({ at: r.at || 0, src: r.src, v: 1, rec: JSON.stringify(r) });
      const have = new Map(here.map(r => [r.id, r.at || 0])), news = got.filter(r => r && r.id && Array.isArray(r.fights) && (!have.has(r.id) || have.get(r.id) < (r.at || 0)));   // (v166) a run recorded, then played further: its newer record
      if (news.length) lrnWrite(news);
    } catch (e) { /* the next visit tries again */ } finally { lrnBusy = false; if (lrnAgain) { lrnAgain = false; setTimeout(lrnSync, 1000); } }
  }

  /** (v166) Coach plays opened: runs that ended before it learned from them, then the account, before anything is pressed. */
  function lrnOpen() { if (!D || !E || !store.ready) { setTimeout(lrnOpen, 1000); return; } lrnCatchUp(); lrnSync(); }
  if (PLAYS && window.addEventListener) window.addEventListener('load', () => setTimeout(lrnOpen, 1500));

  // ---------------- on the page ----------------
  /** The lessons in use, in words: [{ key, html }], hard fights first. */
  function lrnList() {
    const { runs } = lrnUse(), seen = new Set(), hard = [], hab = [];
    for (const r of runs) for (const f of r.fights) {
      const mode = f.md, k = (oneTeam(f.tid) ? '' : mode) + f.tid; if (seen.has(k) || (!PLAYS && !oneTeam(f.tid) && mode !== modeNow())) continue; seen.add(k);
      const H = lrnHard(mode, f.tid), who = `<b>${esc(f.n)}</b>`;
      if (H) hard.push({ key: H.key, n: H.hurt, html: `${who} took Pokémon${H.ended ? ` or ended the run (${H.ended}×)` : ''} in ${H.hurt} of ${H.faced} runs${H.fell.length ? `, mostly with ${H.fell.map(x => esc(x[0])).join(' and ')}` : ''}.` });
      for (const x of lrnHabits(mode, f.tid)) hab.push({ key: x.key, n: x.runs, html: `${who}’s <b>${esc(x.mon.replace(/\b\w/g, c => c.toUpperCase()))}</b> used ${esc(x.move)} when the Coach expected something else, in ${x.runs} runs. The Coach now leans towards it.` });
    }
    const by = (a, b) => b.n - a.n, once = new Set(); return hard.sort(by).concat(hab.sort(by)).filter(x => !once.has(x.html) && once.add(x.html));   // (a rival's three teams read the same)
  }
  function lrnCardHTML() {
    if (S.example) return '';
    const L = lrnList(); if (!L.length) return '';
    const n = lrnUse().runs.length;
    return `<section class="card lessons"><div class="lbl">${PLAYS ? 'What the Coach has learned' : 'From the Coach’s own runs'}</div>
      <ul class="small" style="margin:0;padding-left:1.1em">${L.slice(0, 12).map(x => `<li><span>${x.html}</span> <button class="btn small ghost" data-lrn="${esc(x.key)}">Drop</button></li>`).join('')}</ul>
      <p class="small muted" style="margin:0">From ${n} run${n > 1 ? 's' : ''}${L.length > 12 ? `; ${L.length - 12} more in use` : ''}. ${PLAYS ? 'A fight that ended a run counts at once; the rest held up in two or more runs, or cost a Pokémon in a fight it had no plan for.' : `Each held up in at least ${lrnUse().need} of them.`}</p></section>`;
  }
  /** The threat check's line for a fight (plan.js), or ''. */
  function lrnLine(b) {
    const H = b && !PLAYS ? lrnHard(modeNow(), b.id) : null;
    return H ? `<li class="warn">In the Coach’s own runs this fight took Pokémon in ${H.hurt} of ${H.faced}${H.ended ? ` and ended ${H.ended}` : ''}${H.fell.length ? `, mostly with ${H.fell.map(x => esc(x[0])).join(' and ')}` : ''}.</li>` : '';
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-lrn]'); if (!b) return;
    e.preventDefault(); const M = memoOf(); (M.lrnOff || (M.lrnOff = {}))[b.dataset.lrn] = 1;
    flash('Dropped. The Coach won’t use that one.');
    if (typeof NXP !== 'undefined' && NXP.tab === 'end' && typeof nxTab === 'function') nxTab('end'); else render();
    store.saveRun();
  });
