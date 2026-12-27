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
 * Where: each page writes its own list in this browser (KEY + 'coach', KEY + 'you') and only reads the other's. Your page
 * also keeps the records in your account (logs/learned), one document a run, so they follow you to another device; the
 * Coach's page never touches your account. A classic script in the coach/ scripts' shared scope. */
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
      six: (f.you || []).map(m => m.sp || m.name), fell: (f.faints || []).map(x => [x.name, x.cause || '']), mv };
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
    if (bad.length < need) return null;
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
  function lrnNote(doc) { if (!PLAYS) return; const f = lrnFight(doc); if (f) (S.run.lrn || (S.run.lrn = [])).push(f); }
  /** Its run is over (h: its place in the list of runs). */
  function lrnKeepOwn(h) {
    const L = GL.last, b = h.result === 'wipe' && L && L.result === 'lost' && L.t ? L.t.b : null;
    lrnWrite([lrnRecord({ src: 'coach', started: S.run.started, no: h.no, res: h.result, mins: h.mins, end: b ? { tid: b.id, n: b.n } : null, fights: S.run.lrn || [], snags: S.run.cpSnags || [], got: S.run.cpGot || [] })]);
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
  /** Your page and your account (logs/learned): records only one of them has go to the other. */
  let lrnBusy = false;
  async function lrnSync() {
    if (PLAYS || S.example || store.mode !== 'db' || lrnBusy) return;
    lrnBusy = true;
    try {
      const col = store.col.doc('logs').collection('learned'), snap = await col.orderBy('at', 'desc').limit(LRN.KEEP).get(), there = new Set(), got = [];
      for (const d of snap.docs) { const b = plain(d.data()); there.add(d.id); try { got.push(JSON.parse(b.rec)); } catch (e) { /* not one of ours */ } }
      const here = lrnRuns(), oldest = got.length >= LRN.KEEP ? Math.min(...got.map(r => r.at || 0)) : 0;
      for (const r of here) if (!there.has(r.id) && (r.at || 0) >= oldest) await col.doc(r.id).set({ at: r.at || 0, src: r.src, v: 1, rec: JSON.stringify(r) });
      const have = new Set(here.map(r => r.id)), news = got.filter(r => r && r.id && Array.isArray(r.fights) && !have.has(r.id));
      if (news.length) lrnWrite(news);
    } catch (e) { /* the next visit tries again */ } finally { lrnBusy = false; }
  }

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
    const by = (a, b) => b.n - a.n; return hard.sort(by).concat(hab.sort(by));
  }
  function lrnCardHTML() {
    if (S.example) return '';
    const L = lrnList(); if (!L.length) return '';
    const n = lrnUse().runs.length;
    return `<section class="card lessons"><div class="lbl">${PLAYS ? 'What the Coach has learned' : 'From the Coach’s own runs'}</div>
      <ul class="small" style="margin:0;padding-left:1.1em">${L.slice(0, 12).map(x => `<li><span>${x.html}</span> <button class="btn small ghost" data-lrn="${esc(x.key)}">Drop</button></li>`).join('')}</ul>
      <p class="small muted" style="margin:0">From ${n} run${n > 1 ? 's' : ''}${L.length > 12 ? `; ${L.length - 12} more in use` : ''}. Each held up in at least ${lrnUse().need} of them.</p></section>`;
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
