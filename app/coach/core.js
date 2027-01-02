/* Nuzlocke Coach UI (1 of 14): constants, small helpers, difficulty, storage, account saves, messages, screens, the Play page's panel.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  const TYPE_COLORS = { Normal: '#a8a77a', Fire: '#ee8130', Water: '#6390f0', Electric: '#f7d02c', Grass: '#7ac74c', Ice: '#96d9d6',
    Fighting: '#c22e28', Poison: '#a33ea1', Ground: '#e2bf65', Flying: '#a98ff3', Psychic: '#f95587', Bug: '#a6b91a', Rock: '#b6a136',
    Ghost: '#735797', Dragon: '#6f35fc', Dark: '#705746', Steel: '#b7b7ce', Fairy: '#d685ad', '???': '#68a090' };
  const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const STAT_LABEL = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };
  const $ = (sel, root) => (root || document).querySelector(sel);
  const main = $('#main');
  const sheet = $('#sheet');

  let D = null, E = null, SIM = null, ADV = null, SR = null, FLOW = null, STR = null, RP = null;
  /** A fresh run's state: beaten bosses, skipped fights, areas moved past, the team picked in fights with versions. */
  function newRun(no, keep) {
    keep = keep || {};
    return { beaten: [], tms: [], enc: {}, dupes: keep.dupes !== false, checks: [], tutors: !!keep.tutors, no, started: null, starter: null,
      aiChecks: keep.aiChecks || null, memo: keep.memo || null, vial: null, codesRec: keep.codesRec || null, codesDone: false, bag: [], skipped: [], passed: [], variants: {}, postgame: false, care: !!keep.care, tr: {}, at: null,
      mode: keep.mode === 'normal' ? 'normal' : 'hardcore', prep: keep.prep != null ? keep.prep : null, route: [], sugOff: null, tmNo: [] };
  }
  /** The prediction record (did the trainer do what the Coach expected their AI to do), across your runs.
   *  (Dec 14, v66) It only counted battles you reported turn by turn, so battles read from the game never added to it;
   *  and its count reached back to older versions of the Coach's AI. It starts again here: the old count is kept apart
   *  (`before`), each check carries its run, and misses are shown from the run you're on. */
  function aiTally() {
    let AC = S.run.aiChecks;
    if (!AC || typeof AC !== 'object') AC = S.run.aiChecks = { v: 2, n: 0, ok: 0, misses: [], runs: {} };
    if (AC.v !== 2) {
      const before = AC.n ? { n: AC.n | 0, ok: AC.ok | 0 } : null;
      AC = S.run.aiChecks = { v: 2, n: 0, ok: 0, misses: [], runs: {} };
      if (before) AC.before = before;
    }
    if (!AC.runs || typeof AC.runs !== 'object') AC.runs = {};
    if (!Array.isArray(AC.misses)) AC.misses = [];
    if (!AC.vers || typeof AC.vers !== 'object') AC.vers = {};   // (v91) by Coach version: { v91: { n, ok } }
    return AC;
  }
  /** (v91) The Coach version a check is made with (the page's own). */
  const coachVer = () => (typeof PLAY !== 'undefined' && PLAY && PLAY.version) || 'unknown';
  /** Add one turn's check (c: { boss, mon, predicted, actual, turn, at }) to the record. */
  function addAiCheck(c, ok) {
    const AC = aiTally(), r = String(S.run.no || 0), R = AC.runs[r] || (AC.runs[r] = { n: 0, ok: 0 });
    const ver = coachVer(), V = AC.vers[ver] || (AC.vers[ver] = { n: 0, ok: 0 });
    AC.n++; R.n++; V.n++;
    if (ok) { AC.ok++; R.ok++; V.ok++; }
    else AC.misses = AC.misses.concat([Object.assign({ run: S.run.no || null, ver }, c)]).slice(-60);
    const vk = Object.keys(AC.vers);
    if (vk.length > 12) vk.sort((a, b) => (parseInt(a.slice(1)) || 0) - (parseInt(b.slice(1)) || 0)).slice(0, vk.length - 12).forEach(k => { AC.oldVers = AC.oldVers || { n: 0, ok: 0 }; AC.oldVers.n += AC.vers[k].n; AC.oldVers.ok += AC.vers[k].ok; delete AC.vers[k]; });
    const keys = Object.keys(AC.runs);
    if (keys.length > 30) keys.sort((a, b) => a - b).slice(0, keys.length - 30).forEach(k => delete AC.runs[k]);
    return AC;
  }
  /** (v87) What the Coach remembers across runs: each trainer's Pokémon's habits, the moves they used when the model
   *  guessed something else (memo.habits['normal:349'].garchomp['Scale Shot'] = 4). It goes with you into every new run,
   *  so the next try at a boss starts from what it did last time. */
  function memoOf() {
    let M = S.run.memo;
    if (!M || typeof M !== 'object' || M.v !== 1) M = S.run.memo = { v: 1, habits: {}, at: {}, seeded: false };
    if (!M.habits || typeof M.habits !== 'object') M.habits = {};
    if (!M.at || typeof M.at !== 'object') M.at = {};
    return M;
  }
  const habitKey = (mode, tid) => (mode === 'normal' ? 'normal' : 'hardcore') + ':' + tid;
  /** (v139) Whether a trainer has the same team in both difficulties (route trainers, and a boss with no Normal team). */
  const oneTeam = tid => { const b = D && D.bosses ? D.bosses.find(x => x.id === tid && !x.route) : null; return !!(D && D.bosses) && !(b && b.np && b.np.length); };
  /** One miss: trainer tid's Pokémon mon used move when the model guessed another. */
  function noteHabit(mode, tid, mon, move, when) {
    if (tid == null || tid === '' || !mon || !move) return;
    const M = memoOf(), k = habitKey(mode, tid), T = M.habits[k] || (M.habits[k] = {}), m = String(mon).toLowerCase();
    const H = T[m] || (T[m] = {});
    H[move] = Math.min(9, (H[move] | 0) + 1);
    // a Pokémon's tally stays small: past 16 misses it halves, so newer habits win over old ones
    if (Object.values(H).reduce((a, b) => a + b, 0) > 16) for (const x of Object.keys(H)) { H[x] = H[x] >> 1; if (!H[x]) delete H[x]; }
    M.at[k] = Math.max(M.at[k] || 0, when || Date.now());
    const keys = Object.keys(M.habits);
    if (keys.length > 150) keys.sort((a, b) => (M.at[a] || 0) - (M.at[b] || 0)).slice(0, keys.length - 150).forEach(x => { delete M.habits[x]; delete M.at[x]; });
  }
  /** The tally for one trainer's Pokémon ({move name: misses}), or null. */
  function habitTally(mode, tid, mon) {
    const own = habitOwn(mode, tid, mon), more = lrnTally(mode, tid, mon);   // (v154) and what finished runs bear out (learn.js)
    if (!own || !more) return own || more;
    const out = Object.assign({}, own); for (const [mv, n] of Object.entries(more)) out[mv] = Math.max(out[mv] || 0, n);
    return out;
  }
  function habitOwn(mode, tid, mon) {
    const M = S.run.memo; if (!M || !M.habits || tid == null) return null;
    // (v139) a trainer with one team in both difficulties: up to v138 its habits were kept under Hardcore whatever your
    // game was on, so both are read
    const all = (oneTeam(tid) ? ['normal', 'hardcore'] : [mode]).map(x => M.habits[habitKey(x, tid)]).filter(Boolean);
    if (!all.length) return null;
    // (v135) kept under the name the battle text gave ("Marowak"), asked for by the Coach's ("Marowak-Alola"): either finds it
    const at = all.flatMap(T => Object.keys(T).filter(k => E.sameMon(k, mon)).map(k => T[k]));
    if (at.length < 2) return at[0] || null;
    const out = {}; for (const H of at) for (const [mv, n] of Object.entries(H)) out[mv] = Math.min(9, (out[mv] || 0) + n);
    return out;
  }
  /** Once: what the battle logs already saved say (runs before v87), so the memory doesn't start empty. */
  let seeding = false;
  async function seedHabits() {
    if (S.example || seeding || (S.run.memo && S.run.memo.seeded)) return;
    seeding = true;
    try {
      const logs = await store.loadFights();
      const M = memoOf(); if (M.seeded) return;
      for (const f of logs.slice().reverse()) {
        if (f.tid == null || !Array.isArray(f.checks) || f.trial) continue;   // (v97) a trial's fight teaches nothing about your run
        for (const c of f.checks) if (c && !c.ok) noteHabit(f.mode, f.tid, c.mon, c.actual, f.started);
      }
      M.seeded = true;
      store.saveRun();
    } catch (e) { /* no logs: it fills from your next battles */ } finally { seeding = false; }
  }
  let SPR = null;   // sprite index (sprites/index.json); without it the page simply shows no sprites
  const S = {
    roster: [], run: newRun(1), history: [], screen: 'coach', routeFilter: 'todo', openArea: null, encTime: null, planBoss: null, example: false, plans: {}, planning: null,
    battle: { boss: null, them: 0, me: null, themHp: 100, meHp: 100, themBoost: {}, meBoost: {}, weather: 'auto', themStatus: '', meStatus: '' },
  };

  // ---------------- small helpers ----------------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function textOn(hex) { const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16); return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1b1b1b' : '#ffffff'; }
  function typeChip(t) { const c = TYPE_COLORS[t] || '#888888'; return `<span class="type" style="background:${c};color:${textOn(c)}">${esc(t)}</span>`; }
  function typesHTML(ts) { return `<span class="types">${ts.map(typeChip).join('')}</span>`; }
  function sprEntry(sid) {
    if (!SPR) return null;
    let e = SPR.species[sid];
    if (!e) { const sp = E.sp(sid); const base = sp && D.species.find(x => x.g === sp.g && SPR.species[x.i]); e = base ? SPR.species[base.i] : null; }
    return e;
  }
  function icon(sid, cls) {
    const e = sprEntry(sid); if (!e || e.i == null) return '';
    const c = SPR.iconCols;
    return `<span class="ico ${cls || ''}" style="--x:${e.i % c};--y:${Math.floor(e.i / c)};--icols:${c}" aria-hidden="true"></span>`;
  }
  function front(sid, cls) {
    const e = sprEntry(sid); if (!e || e.f == null) return '';
    const c = SPR.frontCols;
    return `<span class="spr ${cls || ''}" style="--x:${e.f % c};--y:${Math.floor(e.f / c)};--fcols:${c}" aria-hidden="true"></span>`;
  }
  const tmName = t => (t < 120 ? `TM${String(t + 1).padStart(2, '0')}` : `HM${String(t - 119).padStart(2, '0')}`);
  const tmOfItem = id => { const m = /^(TM|HM)(\d+)$/.exec(E.itemName(id) || ''); return m ? (m[1] === 'TM' ? +m[2] - 1 : 119 + +m[2]) : null; };
  const HOW_LABEL = { found: 'found', hidden: 'hidden', gift: 'given', shop: 'sold' };
  function tmWhere(t, max) {
    const list = (D.tmWhere || {})[t] || [];
    if (!list.length) return '';
    const shown = list.slice(0, max || 3).map(([a, how]) => `${a}${how && how !== 'found' ? ' (' + (HOW_LABEL[how] || how) + ')' : ''}`);
    return shown.join(', ') + (list.length > shown.length ? ` +${list.length - shown.length}` : '');
  }
  const NOTABLE_ITEM = /ite$|ite [XY]$| Z$|Stone$|^(Leftovers|Life Orb|Choice |Focus Sash|Eviolite|Assault Vest|Rocky Helmet|Expert Belt|Muscle Band|Wise Glasses|Light Clay|Heavy-Duty Boots|Black Sludge|Air Balloon|Weakness Policy|Sitrus Berry|Lum Berry|Scope Lens|Razor Claw|King's Rock|Quick Claw|Shell Bell|Mystic Water|Charcoal|Miracle Seed|Magnet|Never-Melt Ice|Black Belt|Poison Barb|Soft Sand|Sharp Beak|Twisted Spoon|SilverPowder|Hard Stone|Spell Tag|Dragon Fang|BlackGlasses|Metal Coat|Silk Scarf|Pixie Plate|Loaded Dice|Punch Glove|Mega Ring|Ability|Exp\. Share|Covert Cloak|Clear Amulet)/;
  function hpBar(p) { p = Math.max(0, Math.min(100, p)); return `<div class="hp"><span>HP</span><div class="track"><i class="${p <= 20 ? 'lo' : p <= 50 ? 'mid' : ''}" style="width:${p}%"></i></div></div>`; }
  function pct(x) { return x >= 99.95 ? '100' : x.toFixed(x < 10 ? 1 : 0); }
  function fmtRisk(r) { if (r <= 0) return '0%'; if (r < 0.001) return '<0.1%'; return (100 * r).toFixed(r < 0.1 ? 1 : 0) + '%'; }
  function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function natureText(i) { const n = D.natures[i]; if (!n) return ''; return n.u ? `${n.n} (+${STAT_LABEL[n.u]} −${STAT_LABEL[n.d]})` : `${n.n} (neutral)`; }
  function monName(m) { const s = E.sp(m.s); return m.nick ? `${m.nick} (${s.n})` : s.n; }
  function verdictBadge(m) {
    if (m.verdict === 'safe') return '<span class="verdict v-safe">Safe</span>';
    if (m.verdict === 'ok') return `<span class="verdict v-ok">${fmtRisk(m.risk)} risk</span>`;
    if (m.verdict === 'risky') return `<span class="verdict v-risky">${fmtRisk(m.risk)} risk</span>`;
    return '<span class="verdict v-lose">Loses</span>';
  }
  function moveChip(id, extra) {
    const m = E.mv(id); if (!m) return '';
    const c = TYPE_COLORS[m.t] || '#888888';
    const cat = { P: 'Phys', S: 'Spec', X: 'Status' }[m.k];
    return `<div class="mv"><span class="bar" style="background:${c}"></span><span class="txt"><span class="nm">${esc(m.f)}</span><span class="meta">${esc(m.t)} · ${cat}${m.p ? ' · ' + (m.p === 1 ? 'var' : m.p) : ''}${extra ? ' · ' + extra : ''}</span></span></div>`;
  }
  // your Pokemon battle with Hardcore's ability changes applied
  function specOf(m, extra) {
    const o = { key: m.key, s: m.s, lv: m.lv, nat: m.nat, ab: E.canonAbility(E.hardcoreAbility(m.ab, m.s)), it: m.it || null, mv: (m.mv || []).filter(Boolean) };
    if (Array.isArray(m.iv) && m.iv.length === 6) o.iv = m.iv.slice();
    if (Array.isArray(m.ev) && m.ev.length === 6 && m.ev.some(Boolean)) o.ev = m.ev.slice();
    if (m.statsAt) o.exact = true;
    if (m.noEvo) o.noEvo = true;
    return Object.assign(o, extra || {});
  }
  function alive() { return S.roster.filter(m => m.box !== 'dead'); }
  function party() { return S.roster.filter(m => m.box === 'party'); }
  function milestonesDone() { return D.bosses.filter(b => b.ms && S.run.beaten.includes(b.i)).length; }
  function capNow() { return D.caps[modeNow()][Math.min(milestonesDone(), 17)]; }
  // ---------------- difficulty: Hardcore Mode, or Normal Mode with Minimal Grinding (nuzlocke rules either way) ----------------
  const modeNow = () => (S.run && S.run.mode === 'normal' ? 'normal' : 'hardcore');
  const MODE_NAME = { hardcore: 'Hardcore', normal: 'Normal · Minimal Grinding' };
  let appliedMode = null, appliedRoute = null;
  /** Put the difficulty's boss teams, level caps and rules in place: Normal Mode builds its bosses from the regular
   *  trainer table (b.np), Hardcore from its own table (b.party as loaded); caps by milestone (b.mi). */
  function syncMode() {
    const mode = modeNow(), key = mode + (S.run && S.run.postgame ? '+' : '');
    const rkey = JSON.stringify((S.run && S.run.route) || []);
    if (!D || (appliedMode === key && appliedRoute === rkey)) return;
    if (appliedMode !== key) syncDifficulty(mode, key);
    // the run's own order (run.route): a fight it moves is fought at the cap of the chapter it moves to
    appliedRoute = rkey;
    FLOW = window.createFlow(D, mode, (S.run && S.run.route) || []);
    const caps = D.caps[mode];
    for (const b of D.bosses) if (!b.route) b.cap = caps[b.mi];
    for (const st of FLOW.steps) if (st.kind === 'fight' && !st.g.ms && !st.post) { const c = FLOW.chapters[st.ch]; if (c) for (const i of st.g.members) D.bosses[i].cap = c.cap; }
    ADV.setOrder(FLOW.steps.filter(st => st.kind === 'fight').map(st => ({ m: st.g.members, post: !!st.post, g: st.g })), e => fightOf(e.g),
      e => !!(S.run && e.m.some(i => S.run.beaten.includes(i))));
    // matchups and catch advice worked out for fights at other caps or in another order
    ANSWERS.clear(); CANDS.clear(); CATCH.clear(); PREPV.clear(); planCache = { key: '', plan: null };
  }
  function syncDifficulty(mode, key) {
    if (appliedMode && appliedMode.replace('+', '') !== mode && S.live) dropLive('ended');   // a battle set up for the other difficulty
    appliedMode = key;
    E.setMode(mode, !!(S.run && S.run.postgame));
    const caps = D.caps[mode];
    for (const b of D.bosses) {
      if (b.route) continue;
      if (!b.hp) {
        b.hp = b.party; b.hdbl = b.dbl; b.hv = b.v;
        // the regular trainer table leaves some natures and abilities to the game (a fixed personality value, a random
        // slot): neutral nature and the first ability, as for route trainers
        if (b.np) b.np = b.np.filter(m => E.sp(m.s)).map(m => Object.assign({}, m, { nat: m.nat != null ? m.nat : 0, ab: m.ab || E.sp(m.s).a[0],
          iv: m.iv || [31, 31, 31, 31, 31, 31], mv: (m.mv || []).filter(id => E.mv(id)) }));
      }
      b.party = mode === 'normal' && b.np && b.np.length ? b.np : b.hp;
      b.dbl = mode === 'normal' && b.np && b.np.length ? b.ndbl : b.hdbl;
      if (b.cat === 'rival') b.v = mode === 'normal' ? (b.nv || b.hv) : b.hv;
      b.cap = caps[b.mi];
      if (b.ms) b.capAfter = caps[b.mi + 1];
    }
    // everything worked out for the other difficulty
    CATCH.clear(); CANDS.clear(); CARE = null; planCache = { key: '', plan: null }; S.plans = {};
    TIERS = null; tiersLoading = null;
  }
  /** The next fight on the path (in the run's order): the first you haven't beaten or skipped. */
  function nextBoss() {
    const skipped = new Set(S.run.skipped || []), beaten = new Set(S.run.beaten);
    if (FLOW) {
      // (Dec 13) bosses are checkpoints: a fight before the last level-cap boss you beat is behind you
      let from = 0;
      FLOW.steps.forEach((s, k) => { if (s.kind === 'fight' && s.g.ms && s.g.members.some(i => beaten.has(i))) from = k + 1; });
      const st = FLOW.steps.find((s, k) => k >= from && s.kind === 'fight' && !s.g.members.some(i => beaten.has(i)) && !skipped.has(s.g.first));
      if (st) return st.g.members.find(i => !beaten.has(i));
    }
    const b = D.bosses.find(b => !b.route && !beaten.has(b.i) && !(FLOW && skipped.has((FLOW.groupOf(b.i) || {}).first)));
    return b ? b.i : D.routeStart - 1;
  }
  /** The Move Relearner in your party menu (won for good in the Cerulean trial): true once the run has passed the trainer
   *  that opens the trial's house, false before, null when the world data can't tell. */
  function hasRelearner() {
    if (PLAYS) return !!S.run.cpRelearn;   // (v168) Coach plays reads it from the game: only once its puzzle is won
    if (!FLOW || !FLOW.sideList) return null;
    const t = (FLOW.sideList().trials || []).find(x => x.tr === 6);
    if (!t || !t.open) return null;
    if (t.open.after === 'start') return true;
    return S.run.beaten.some(i => D.bosses[i].id === t.open.after);
  }
  /** Versions of one fight (the rival's three teams, a leader's alternates); separate Grunts stay separate (flow.js). */
  function variantsOf(i) { return FLOW ? FLOW.variantsOf(i) : [i]; }
  function bossLabel(b) { return `${b.n} (${b.cls})${b.with ? ' and ' + b.with : ''}${b.v ? ' · has ' + b.v : ''}${b.dbl ? ' · double' : ''}`; }

  // ---------------- storage: your account (db), or this device ----------------
  // Coach plays (plays.html) keeps its own run, in this browser only: your runs are never read or written there
  const PLAYS = typeof window !== 'undefined' && window.COACH_PLAYS === true;
  const LS_KEY = PLAYS ? 'rrcoach:plays' : 'rrcoach:v1';
  /** A stable string for a document body (key order doesn't matter), to recognize the echo of this page's own write. */
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(x => canon(x === undefined ? null : x)).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  /** Database snapshots are frozen: the app only ever keeps its own plain copies. */
  const plain = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
  function runFromDoc(run, histLen) {
    return { beaten: Array.isArray(run.beaten) ? run.beaten.slice() : [], tms: Array.isArray(run.tms) ? run.tms.slice() : [], tmNo: Array.isArray(run.tmNo) ? run.tmNo.slice() : [],
      enc: run.enc && typeof run.enc === 'object' ? Object.assign({}, run.enc) : {}, dupes: run.dupes !== false, checks: Array.isArray(run.checks) ? run.checks.slice(-50) : [], tutors: !!run.tutors,
      moveLog: Array.isArray(run.moveLog) ? run.moveLog.slice(-100) : [],
      no: run.no || (histLen + 1), started: run.started || null, starter: run.starter || null, aiChecks: run.aiChecks || null, memo: run.memo && typeof run.memo === 'object' ? plain(run.memo) : null, vial: run.vial && typeof run.vial === 'object' ? plain(run.vial) : null, codesRec: run.codesRec && Array.isArray(run.codesRec.runs) ? plain(run.codesRec) : null, codesDone: !!run.codesDone, bag: Array.isArray(run.bag) ? run.bag.slice() : [],
      skipped: Array.isArray(run.skipped) ? run.skipped.slice() : [], passed: Array.isArray(run.passed) ? run.passed.slice() : [],
      variants: run.variants && typeof run.variants === 'object' ? Object.assign({}, run.variants) : {}, postgame: !!run.postgame, care: run.care != null ? !!run.care : run.anyItems !== false,
      tr: run.tr && typeof run.tr === 'object' ? Object.assign({}, run.tr) : {}, at: run.at || null, mode: run.mode === 'normal' ? 'normal' : 'hardcore',
      prep: Number.isInteger(run.prep) ? run.prep : null,
      // (v79) the level cap "Level up Pokémon?" was last asked for; (v80) only an answer from v80 on counts (v79's Yes could
      // start nothing, so that cap is asked again), and lvlLog: what the last levelling did, step by step (for a look later)
      lvlAsked: run.lvlV === 81 && Number.isInteger(run.lvlAsked) ? run.lvlAsked : null,   // (v81) v80's answer is asked again too
      lvlLog: Array.isArray(run.lvlLog) ? run.lvlLog.slice(-60) : [],
      route: Array.isArray(run.route) ? run.route.filter(m => m && typeof m === 'object' && m.at != null).map(m => Object.assign({}, m)) : [],
      sugOff: typeof run.sugOff === 'string' ? run.sugOff : null,
      encKeep: Array.isArray(run.encKeep) ? run.encKeep.slice() : [], giftKeep: Array.isArray(run.giftKeep) ? run.giftKeep.slice() : [], loanKeep: Array.isArray(run.loanKeep) ? run.loanKeep.slice() : [], olderKeep: Array.isArray(run.olderKeep) ? run.olderKeep.slice() : [],
      goneKeep: Array.isArray(run.goneKeep) ? run.goneKeep.slice() : [], apart: Array.isArray(run.apart) ? run.apart.slice() : [],
      balls: run.balls || null,
      // (v94) the fight you planned (v93's lock): it wasn't saved to your account, so a reload let it go
      planLock: run.planLock && Number.isInteger(run.planLock.bi) ? Object.assign({}, run.planLock) : null };
  }
  // ---------------- whether the Coach can save to this person's Claude account ----------------
  /** The owner always can, and so can people it's shared with as Editors. Someone it's shared with by link, or as a
   *  Viewer, can use it but not save to their account (a write there is refused), so the Coach keeps their runs and
   *  game saves in their browser instead. The platform says which where it can; where it says nothing (people from
   *  outside the owner's account), one small write to their own private space tells. */
  let accountP = null;
  const REFUSED = ['invalid_argument', 'not_granted', 'permission_denied', 'unauthenticated', 'not_writer'];
  const account = () => (PLAYS ? Promise.resolve({ db: null, id: null, writable: false, why: null }) : accountReal());   // Coach plays keeps its run in this browser; only copies of it go to the account (archive.js)
  function accountReal() {
    if (!accountP) accountP = (async () => {
      let db = null, user = null;
      try { if (window.claude && claude.use) { [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); } } catch (e) { db = null; }
      const id = user ? await user.id().catch(() => null) : null;
      if (!db || !id) return { db: null, id: null, writable: false, why: db || user ? 'none' : null };
      try {
        if (typeof user.isOwner === 'function' && await user.isOwner()) return { db, id, writable: true };
        if (typeof user.can === 'function' && (await user.can('data.write')) === true) return { db, id, writable: true };
      } catch (e) { /* no answer: the write below decides */ }
      const writable = await canWriteOwn(db, id);
      return { db, id, writable, why: writable ? null : 'view' };
    })();
    return accountP;
  }
  async function canWriteOwn(db, id) {
    const ref = db.doc('data/users/' + id + '/probe');
    try { await Promise.race([ref.set({ at: Date.now() }), new Promise((res, rej) => setTimeout(() => rej({ code: 'timeout' }), 8000))]); }
    catch (e) { return !(e && REFUSED.includes(e.code)); }   // anything else (offline, busy) isn't a no: try as before
    await ref.delete().catch(() => {});
    return true;
  }
  /** (v176) Something into this browser's storage. Coach plays' logs, plans and recordings once filled it, and the run's own
   *  record was then silently not saved any more: reopened, the run was an hour back. When it's full, Coach plays makes
   *  room with what it can best do without (lsRoom), as often as it takes. false when it still doesn't fit. */
  function lsPut(key, val) {
    for (let n = 0; ; n++) {
      try { localStorage.setItem(key, val); return true; } catch (e) { if (!PLAYS || n > 400 || !lsRoom(key)) return false; }
    }
  }
  /** One thing less of Coach plays' own in the storage, for `key` to fit: the recordings, earlier runs' logs and plans, the
   *  older half of the battles, this run's older plans and log pages (all but a page's place, so the next ones keep theirs).
   *  The account has the battles and the logs (archive.js). A recording only ever takes another's place. false: nothing left. */
  function lsRoom(key) {
    const pre = LS_KEY + ':', no = (S.run && S.run.no) || 0, get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
    const keys = Object.keys(localStorage).filter(k => k.startsWith(pre) && k !== key), num = k => (/(\d+)(?:-(\d+))?$/.exec(k) || []).slice(1).map(x => +x || 0);
    const old = l => l.sort((a, b) => num(a)[0] - num(b)[0] || num(a)[1] - num(b)[1]), drop = k => { localStorage.removeItem(k); return true; };
    const trk = old(keys.filter(k => k.startsWith(pre + 'trk:'))); if (trk.length) return drop(trk[0]);
    if (key.startsWith(pre + 'trk:')) return false;
    const logs = old(keys.filter(k => k.startsWith(pre + 'runlog:'))), plans = old(keys.filter(k => k.startsWith(pre + 'plans:')));
    const was = logs.concat(plans).filter(k => num(k)[0] < no); if (was.length) return drop(was[0]);
    const fk = pre + 'fights', f = key !== fk && get(fk);
    if (Array.isArray(f) && f.length > 6) { localStorage.removeItem(fk); try { localStorage.setItem(fk, JSON.stringify(f.slice(-Math.ceil(f.length / 2)))); } catch (e) { /* not even that */ } return true; }
    for (const k of plans) { const p = get(k), ids = p ? Object.keys(p).sort((a, b) => (p[a].updated || 0) - (p[b].updated || 0)) : []; if (ids.length > 3) { delete p[ids[0]]; localStorage.removeItem(k); try { localStorage.setItem(k, JSON.stringify(p)); } catch (e) { /* not even that */ } return true; } }
    for (const k of logs.slice(0, -1)) { const L = get(k); if (L && !L.cut) { localStorage.removeItem(k); try { localStorage.setItem(k, JSON.stringify({ run: L.run, page: L.page, cut: (L.ev || []).length, ev: [] })); } catch (e) { /* not even that */ } return true; } }
    return false;
  }
  const store = {
    mode: 'loading', ready: false, col: null, unsub: null, timer: null, note: '', why: null,
    loaded: false,
    mine: new Map(),   // document id -> canon() of this page's last write to it (null: deleted)
    async init() {
      const a = await account();
      if (a.writable) {
        this.mode = 'db';
        this.col = a.db.collection('data/users/' + a.id);
        this.timer = setTimeout(() => { this.note = 'Your saved team hasn’t loaded yet. Check your connection.'; renderStatus(); }, 10000);
        this.unsub = this.col.onSnapshot(snap => {
          clearTimeout(this.timer); this.note = '';
          if (!this.loaded) {
            // the first load (and a copy cached from an earlier visit before it): take everything, unless the page
            // has already saved something since
            if (!this.mine.size) this.applyAll(snap);
            if (!snap.metadata || !snap.metadata.fromCache) this.loaded = true;
            this.ready = true;
            render();
            dropLoaners();
            if (this.loaded) { fixMixedRuns(); seedHabits(); setTimeout(lrnSync, 15000); runLogOpen(); if (typeof plansOpen === 'function') plansOpen(); }
            return;
          }
          // after that, what's on the page is the truth: the echoes of its own saves are ignored (replacing the run
          // mid-way through starting a new one, or a battle turn, broke both), and only changes made elsewhere,
          // such as on another device, are applied, one document at a time
          let changed = false;
          for (const ch of snap.docChanges()) {
            const d = ch.doc;
            if (d.metadata && d.metadata.hasPendingWrites) continue;
            const body = ch.type === 'removed' ? null : d.data();
            if (this.mine.has(d.id) && this.mine.get(d.id).includes(body == null ? null : canon(body))) continue;   // one of its own recent saves, even an older one arriving late
            if (this.applyDoc(d.id, body)) changed = true;
          }
          if (changed) render();
        }, err => { clearTimeout(this.timer); this.ready = true; this.note = 'Saving to your account stopped working (' + err.code + '). Reload to try again.'; render(); });
      } else {
        this.mode = 'local'; this.why = a.why;
        this.ready = true;
        try { const v = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); if (v) { S.roster = v.roster || []; S.history = v.history || []; this.savedAt = (v.run || {}).saved || 0; S.run = Object.assign(newRun(S.history.length + 1), v.run || {}); ADV.setOptions({ tutors: S.run.tutors }); } } catch (e) { /* storage blocked */ }
        render();
        dropLoaners();
        runLogOpen();
        if (typeof plansOpen === 'function') plansOpen();
      }
    },
    applyAll(snap) {
      const roster = [], history = [];
      let run = { beaten: [] };
      snap.docs.forEach(d => {
        const v = plain(d.data()); if (!v) return;
        if (d.id === 'run') run = Object.assign(run, v);
        else if (d.id.startsWith('mon-')) roster.push(Object.assign(v, { key: d.id }));
        else if (d.id.startsWith('hist-')) history.push(Object.assign(v, { id: d.id.slice(5) }));
      });
      S.history = history.sort((a, b) => (b.ended || 0) - (a.ended || 0));
      roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      if (!S.example || roster.length) { S.roster = roster; S.example = false; }
      S.run = runFromDoc(run, history.length);
      ADV.setOptions({ tutors: S.run.tutors });
    },
    /** A change made elsewhere to one document: the run, one Pokemon or one past run. Returns whether anything changed. */
    applyDoc(id, body) {
      if (id === 'run') { if (!body) return false; S.run = runFromDoc(plain(body), S.history.length); ADV.setOptions({ tutors: S.run.tutors }); return true; }
      if (id.startsWith('mon-')) {
        const i = S.roster.findIndex(m => m.key === id);
        if (!body) { if (i < 0) return false; S.roster.splice(i, 1); return true; }
        const m = Object.assign(plain(body), { key: id });
        if (i >= 0) S.roster[i] = m; else { S.roster.push(m); S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0)); }
        return true;
      }
      if (id.startsWith('hist-')) {
        const hid = id.slice(5), i = S.history.findIndex(h => h.id === hid);
        if (!body) { if (i < 0) return false; S.history.splice(i, 1); return true; }
        const h = Object.assign(plain(body), { id: hid });
        if (i >= 0) S.history[i] = h; else S.history.push(h);
        S.history.sort((a, b) => (b.ended || 0) - (a.ended || 0));
        return true;
      }
      return false;
    },
    /** Write one document, remembering what was written so its echo isn't mistaken for a change from elsewhere. */
    remember(id, v) { const a = (this.mine.get(id) || []).concat([v]).slice(-12); this.mine.set(id, a); },
    async put(id, body) { this.remember(id, canon(body)); await this.col.doc(id).set(body); },
    async drop(id) { this.remember(id, null); await this.col.doc(id).delete(); },
    saveLocal() {
      if (PLAYS && typeof ARC !== 'undefined' && ARC.back) S.run.saved = Date.now();   // once it's known to be up to the account's (arcBack)
      if (lsPut(LS_KEY, JSON.stringify({ roster: S.roster, run: S.run, history: S.history }))) { if (this.full) { this.full = 0; this.note = ''; } return; }
      this.note = 'This browser blocked saving.';
      if (PLAYS && !(Date.now() - (this.full || 0) < 300000)) { this.full = Date.now(); flash('The Coach can’t save its run on this device: the browser’s storage is full or blocked. Make some space before you close it.'); }
    },
    async saveHist(h) {
      if (this.mode === 'db') { try { const body = plain(Object.assign({}, h, { id: undefined })); await this.put('hist-' + h.id, body); } catch (e) { flash('Couldn’t save the run to your history (' + e.code + ').'); } }
      else this.saveLocal();
    },
    async deleteHist(id) {
      if (this.mode === 'db') { try { await this.drop('hist-' + id); } catch (e) { flash('Couldn’t delete (' + e.code + ').'); } }
      else this.saveLocal();
    },
    async saveMon(m) {
      if (S.example) return;
      const body = { s: m.s, nick: m.nick || '', lv: m.lv, nat: m.nat, ab: m.ab, it: m.it || null, mv: m.mv, box: m.box, met: m.met || '', ord: m.ord || Date.now(), got: m.got || null, pid: m.pid || null, died: m.died || null, noEvo: !!m.noEvo,
        iv: m.iv || null, ev: m.ev || null, ivGuess: !!m.ivGuess, statsAt: m.statsAt || null, born: m.born || null };
      if (this.mode === 'db') { try { await this.put(m.key, plain(body)); } catch (e) { flash('Couldn’t save to your account (' + e.code + ').'); } }
      else this.saveLocal();
    },
    async deleteMon(key) {
      if (S.example) return;
      if (this.mode === 'db') { try { await this.drop(key); } catch (e) { flash('Couldn’t delete (' + e.code + ').'); } }
      else this.saveLocal();
    },
    /** The battle logs: a folder of their own under your account (logs/fights), so the page doesn't load them on every
     *  visit. One document per live battle, rewritten after each turn you report; one write at a time. */
    fq: Promise.resolve(), fightNote: false,
    fightsCol() { return this.col.doc('logs').collection('fights'); },
    saveFight(doc) {
      if (S.example) return this.fq;
      if (PLAYS) arcFight(doc);
      if (this.mode !== 'db') {
        try { const k = LS_KEY + ':fights', all = JSON.parse(localStorage.getItem(k) || '[]').filter(d => d.key !== doc.key); all.push(doc); lsPut(k, JSON.stringify(all.slice(-25))); } catch (e) { /* storage blocked */ }
        return this.fq;
      }
      const body = plain(doc);
      this.fq = this.fq.then(() => this.fightsCol().doc(doc.key).set(body)).catch(e => {
        if (!this.fightNote) { this.fightNote = true; flash('Couldn’t save this battle’s log (' + ((e && e.code) || 'error') + ').'); }
      });
      return this.fq;
    },
    /** (v94) The run log: what happened between and around the battles (plans, team changes, fights, faints), in pages
     *  of 300 events under logs/runs, so no one write grows too big. */
    runsCol() { return this.col.doc('logs').collection('runs'); },
    rq: Promise.resolve(), runNote: false,
    saveRunPage(no, page, ev) {
      if (S.example) return this.rq;
      const id = `run-${no}-${page}`, body = { run: no, page, updated: Date.now(), v: 1, ev: plain(ev) };
      if (this.mode !== 'db') {
        if (PLAYS) arcLog(no, page, body);
        lsPut(LS_KEY + ':runlog:' + id, JSON.stringify(body));
        return this.rq;
      }
      this.rq = this.rq.then(() => this.runsCol().doc(id).set(body)).catch(e => {
        if (!this.runNote) { this.runNote = true; flash('Couldn’t save the run log (' + ((e && e.code) || 'error') + ').'); }
      });
      return this.rq;
    },
    /** (v153) The recorder's documents (track.js), under logs/tracks. In this browser (no account, or Coach plays) only the
     *  last three runs' are kept, up to about a megabyte. */
    tracksCol() { return this.col.doc('logs').collection('tracks'); },
    tq: Promise.resolve(),
    saveTrack(no, id, doc) {
      if (S.example) return this.tq;
      const body = Object.assign({ run: no, updated: Date.now(), v: 1 }, doc, { ev: JSON.stringify(doc.ev) });   // as text: lists in lists aren't kept by every store
      if (this.mode !== 'db') {
        try {
          const pre = LS_KEY + ':trk:', mine = Object.keys(localStorage).filter(k => k.startsWith(pre)).sort((a, b) => (JSON.parse(localStorage.getItem(a)).updated || 0) - (JSON.parse(localStorage.getItem(b)).updated || 0));
          let size = mine.reduce((n, k) => n + localStorage.getItem(k).length, 0);
          for (const k of mine) if (k !== pre + id && (size > 1e6 || +k.slice(pre.length).split('-')[1] < no - 2)) { size -= localStorage.getItem(k).length; localStorage.removeItem(k); }
          lsPut(pre + id, JSON.stringify(body));
        } catch (e) { /* storage blocked */ }
        return this.tq;
      }
      this.tq = this.tq.then(() => this.tracksCol().doc(id).set(body)).catch(() => { /* the next save tries again with all of the page */ TRK.dirty = true; });
      return this.tq;
    },
    /** (v95) Player's report: "I'll plan a fight then I do a bunch of the changes and it asks me to plan again". Plans used to live
     *  only while the page was open; now each one is saved with the run (logs/plans, one document per fight), so a
     *  reload or a resume keeps it. */
    plansCol() { return this.col.doc('logs').collection('plans'); },
    pq: Promise.resolve(),
    savePlan(no, bi, mode, res) {
      if (S.example || no == null) return this.pq;
      const id = `plan-${no}-${mode}-${bi}`, body = { run: no, bi, mode, updated: Date.now(), v: 1, res: plain(res) };
      if (this.mode !== 'db') {
        try { const k = LS_KEY + ':plans:' + no, all = JSON.parse(localStorage.getItem(k) || '{}'); all[id] = body; lsPut(k, JSON.stringify(all)); } catch (e) { /* storage blocked */ }
        return this.pq;
      }
      this.pq = this.pq.then(() => this.plansCol().doc(id).set(body)).catch(() => { /* the plan still works on this page */ });
      return this.pq;
    },
    /** This run's saved plans: [{ bi, mode, res }], newest first. */
    async loadPlans(no) {
      let docs = [];
      if (this.mode !== 'db') { try { docs = Object.values(JSON.parse(localStorage.getItem(LS_KEY + ':plans:' + no) || '{}')); } catch (e) { docs = []; } }
      else { const snap = await this.plansCol().orderBy('updated', 'desc').limit(30).get(); docs = snap.docs.map(d => plain(d.data())); }
      return docs.filter(d => d && d.run === no && d.res).sort((a, b) => b.updated - a.updated);
    },
    /** This run's log pages saved so far, in order: events, oldest first. */
    async loadRunLog(no) {
      let pages = [];
      if (this.mode !== 'db') {
        for (let p = 0; p < 200; p++) { let v = null; try { v = JSON.parse(localStorage.getItem(LS_KEY + ':runlog:' + `run-${no}-${p}`) || 'null'); } catch (e) { v = null; } if (!v) break; if (v.cut) v.ev = Array.from({ length: v.cut }, () => ({ at: 0, k: 'cut' })); pages.push(v); }
      } else {
        const snap = await this.runsCol().orderBy('updated', 'desc').limit(80).get();
        pages = snap.docs.map(d => plain(d.data())).filter(d => d && d.run === no);
      }
      pages.sort((a, b) => a.page - b.page);
      return [].concat(...pages.map(d => d.ev || []));
    },
    /** Your saved battle logs, newest first. */
    async loadFights(n) {
      if (this.mode !== 'db') { try { return JSON.parse(localStorage.getItem(LS_KEY + ':fights') || '[]').reverse(); } catch (e) { return []; } }
      const snap = await this.fightsCol().orderBy('started', 'desc').limit(n || 100).get();
      return snap.docs.map(d => Object.assign(plain(d.data()), { key: d.id }));
    },
    async saveRun() {
      if (S.example) return;
      if (!S.run.started && S.roster.length) S.run.started = Math.min(...S.roster.map(m => m.ord || Date.now()));
      if (this.mode === 'db') { try { await this.put('run', plain({ beaten: S.run.beaten, tms: S.run.tms || [], enc: S.run.enc || {}, dupes: S.run.dupes !== false, moveLog: (S.run.moveLog || []).slice(-100), checks: (S.run.checks || []).slice(-50), tutors: !!S.run.tutors, aiChecks: S.run.aiChecks || null, memo: S.run.memo || null, vial: S.run.vial || null, codesRec: S.run.codesRec || null, codesDone: !!S.run.codesDone, bag: S.run.bag || [],
        no: S.run.no || 1, started: S.run.started || null, starter: S.run.starter || null,
        skipped: S.run.skipped || [], passed: S.run.passed || [], variants: S.run.variants || {}, postgame: !!S.run.postgame, care: !!S.run.care, tr: S.run.tr || {}, at: S.run.at || null, mode: modeNow(),
        prep: S.run.prep != null ? S.run.prep : null, route: S.run.route || [], sugOff: S.run.sugOff || null, tmNo: S.run.tmNo || [],
        encKeep: S.run.encKeep || [], giftKeep: S.run.giftKeep || [], loanKeep: S.run.loanKeep || [], olderKeep: S.run.olderKeep || [], goneKeep: S.run.goneKeep || [], apart: S.run.apart || [], balls: S.run.balls || null, lvlAsked: Number.isInteger(S.run.lvlAsked) ? S.run.lvlAsked : null, lvlV: 81, lvlLog: (S.run.lvlLog || []).slice(-60), planLock: S.run.planLock || null })); } catch (e) { flash('Couldn’t save progress (' + e.code + ').'); } }
      else this.saveLocal();
    },
  };
  // ---------------- (v94) the run log: everything a review of the run needs ----------------
  /** Player's ask (Dec 16): "add some updates where all of the details of the run is logged for review". Each fight already has
   *  its own log (logs/fights); this one keeps the rest, in order, saved with your account: when the Coach opened (and
   *  which version), every fight's start (your team as it went in) and end, every change to your team between fights
   *  (levels, moves, items, natures, evolutions, party order, box), plans made, locked, let go, and whether the plan
   *  still fits your team (and if not, exactly what differs), each planned change as it gets done, the card's call when
   *  it changes, and every faint with its cause. Text only, in the Coach's own words. */
  const RLOG = { no: null, ev: [], loaded: false, loading: false, dirty: new Set(), timer: 0, opened: false };
  const RPAGE = 300;
  function runLog(k, data) {
    if (S.example || typeof store === 'undefined' || !store.ready) return;
    const no = (S.run && S.run.no) || 0;
    if (RLOG.no !== no) { if (RLOG.no != null) runLogFlush(); Object.assign(RLOG, { no, ev: [], loaded: false, loading: false, dirty: new Set(), base: 0 }); }
    RLOG.ev.push(Object.assign({ at: Date.now(), k }, data || {}));
    if (RLOG.loaded) RLOG.dirty.add(Math.floor((RLOG.ev.length - 1) / RPAGE));
    if (!RLOG.timer) RLOG.timer = setTimeout(runLogFlush, 3000);
  }
  /** The Coach opened (once a page load): which version, so a review knows what was running. */
  const APP_VERSION_OF = () => (typeof APP_VERSION !== 'undefined' ? APP_VERSION : (PLAY && PLAY.version) || null);
  function runLogOpen() {
    if (RLOG.opened) return; RLOG.opened = true;
    runLog('open', { v: typeof APP_VERSION !== 'undefined' ? APP_VERSION : (PLAY && PLAY.version) || null });
  }
  async function runLogFlush() {
    RLOG.timer = 0;
    if (typeof store === 'undefined' || !store.ready || RLOG.no == null) { RLOG.timer = setTimeout(runLogFlush, 3000); return; }
    const no = RLOG.no;
    if (!RLOG.loaded) {
      if (RLOG.loading) return;
      RLOG.loading = true;
      const mine = RLOG.ev;
      let old = null;
      try { old = await store.loadRunLog(no); } catch (e) { old = null; }
      if (RLOG.no !== no) { if (old) runLogTail(no, old, mine); return; }   // a new run began meanwhile: this one's last lines
      // (v135) the log so far couldn't be read: keep what's new and try again, writing nothing. It used to carry on as if
      // the log were empty, and the first page was written over with the few new lines
      if (!old) { RLOG.loading = false; RLOG.timer = setTimeout(runLogFlush, 30000); return; }
      const fresh = RLOG.ev;
      RLOG.ev = old.concat(fresh);
      RLOG.loaded = true; RLOG.loading = false;
      for (let i = old.length; i < RLOG.ev.length; i++) RLOG.dirty.add(Math.floor(i / RPAGE));
    }
    for (const p of [...RLOG.dirty].sort((a, b) => a - b)) store.saveRunPage(no, p, RLOG.ev.slice(p * RPAGE, (p + 1) * RPAGE));
    RLOG.dirty.clear();
  }
  /** Write the lines that came after the saved ones, on the pages they belong to. */
  function runLogTail(no, old, fresh) {
    const all = old.concat(fresh); if (!fresh.length) return;
    for (let p = Math.floor(old.length / RPAGE); p * RPAGE < all.length; p++) store.saveRunPage(no, p, all.slice(p * RPAGE, (p + 1) * RPAGE));
  }
  /** A Pokémon as the run log names it: "Snorlax (Lv 41)". */
  const logMon = m => `${(m && (m.nick || (E && E.sp(m.s) ? E.sp(m.s).n : '?'))) || '?'}`;   // (v120) by species id (D.species is a list)
  /** What changed on one of your Pokémon, as words: "Lv 40 → 41", "learned Bite, forgot Splash", "item Sitrus Berry →
   *  Leftovers", "nature Modest → Bold", "evolved into Gyarados", "to the box". */
  function monDiff(a, b) {
    const out = [], mvN = id => ((E && E.mv(id)) || {}).f || '?', itN = id => (id ? (E && E.itemName(id)) || '?' : 'nothing'), natN = n => (D.natures[n] || {}).n || '?';
    if (a.s !== b.s) out.push(`evolved into ${(E.sp(b.s) || {}).n || '?'}`);   // (v120) it said "evolved into Porygon2" for Donphan: D.species is a list, not by id
    if (a.lv !== b.lv) out.push(`Lv ${a.lv} → ${b.lv}`);
    const am = a.mv || [], bm = b.mv || [], add = bm.filter(x => !am.includes(x)), gone = am.filter(x => !bm.includes(x));
    if (add.length || gone.length) out.push([add.length ? 'learned ' + add.map(mvN).join(', ') : '', gone.length ? 'forgot ' + gone.map(mvN).join(', ') : ''].filter(Boolean).join(', '));
    if ((a.it || null) !== (b.it || null)) out.push(`item ${itN(a.it)} → ${itN(b.it)}`);
    if (a.nat !== b.nat && a.nat != null) out.push(`nature ${natN(a.nat)} → ${natN(b.nat)}`);
    if (a.ab !== b.ab && a.ab != null) out.push(`ability ${a.ab} → ${b.ab}`);
    if (a.box !== b.box) out.push(b.box === 'party' ? 'to the party' : b.box === 'dead' ? 'fainted' : 'to the box');
    return out;
  }
  // ---------------- messages and celebrations ----------------
  const REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let toastTimer = null;
  /** Overlays (the Pokémon sheet, messages, celebrations, questions) go where they can be seen: inside whatever is full
   *  screen (the Play page, which holds every screen), else the page. */
  const overlayRoot = () => document.fullscreenElement || document.body;
  function homeOverlays() { const root = overlayRoot(); for (const id of ['sheet', 'toast', 'cele', 'ask']) { const el = document.getElementById(id); if (el && el.parentNode !== root) root.appendChild(el); } }
  document.addEventListener('fullscreenchange', homeOverlays);
  /** A message in a game-style text box that slides up from the bottom, then goes away. */
  function flash(msg) {
    let el = $('#toast');
    if (!el) {
      el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status');
      el.onclick = () => el.classList.remove('on');
      overlayRoot().appendChild(el);
    }
    el.textContent = msg;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 4500);
  }
  let celeTimer = null;
  /** A moment worth marking (a catch, a win, the Hall of Fame), over the page; tap or wait to go on. */
  function celebrate(html, ms, cls) {
    let el = $('#cele');
    if (!el) {
      el = document.createElement('div'); el.id = 'cele'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-live', 'polite');
      el.onclick = () => closeCele();
      overlayRoot().appendChild(el);
    }
    el.className = 'cele ' + (cls || '');
    el.innerHTML = `<div class="cele-card">${html}<span class="cele-tap">Tap to continue</span></div>`;
    el.hidden = false; void el.offsetWidth; el.classList.add('on');
    clearTimeout(celeTimer); celeTimer = setTimeout(closeCele, REDUCE ? Math.min(ms, 2600) : ms);
  }
  let celeWaiters = [];
  function closeCele() {
    const el = $('#cele'); if (!el) return;
    el.classList.remove('on'); clearTimeout(celeTimer);
    setTimeout(() => { if (!el.classList.contains('on')) { el.hidden = true; el.innerHTML = ''; } }, 260);
    const w = celeWaiters; celeWaiters = []; setTimeout(() => w.forEach(f => f()), 280);
  }
  /** Resolves once no celebration is on screen. */
  function afterCele() { const el = $('#cele'); return el && el.classList.contains('on') ? new Promise(r => celeWaiters.push(r)) : Promise.resolve(); }
  function celebrateCatch(sid, how) {
    const sp = E.sp(sid); if (!sp) return;
    const line = how === 'starter' ? `You chose ${sp.n}!` : how === 'gift' ? `You received ${sp.n}!` : `Gotcha! ${sp.n} was caught!`;
    const sub = how === 'starter' ? 'Your partner for this run.' : how === 'box' ? 'Sent to your box.' : 'Added to your party.';
    celebrate(`<div class="catch-scene"><div class="catch-mon">${front(sid, 'x2')}</div><div class="pball" aria-hidden="true"><i></i></div>
        <div class="stars" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map(k => `<i style="--k:${k}"></i>`).join('')}</div></div>
      <div class="cele-text">${esc(line)}</div><div class="cele-sub">${esc(sub)}</div>`, 3600, 'is-catch');
  }
  function celebrateWin(b, capBefore, capAfter, dead) {
    const badge = b.ms && /Badge/.test(b.ms) ? b.ms : null;
    celebrate(`<div class="cele-kicker">${esc(b.cls)} ${esc(b.n)} was defeated!</div>
      ${badge ? `<div class="badge-big">${badgeSVG(badge)}</div><div class="cele-text">You earned the ${esc(badge)}!</div>` : `<div class="cele-text">${b.ms ? 'Milestone cleared!' : 'Victory!'}</div>`}
      ${capAfter !== capBefore ? `<div class="capchg">Level cap <b class="from">${capBefore}</b> → <b class="to">${capAfter}</b></div>` : ''}
      ${dead.length ? `<div class="lost">${dead.map(m => `<span class="t">${icon(m.s)}<span>${esc(monShort(m))}</span></span>`).join('')}<span class="small muted">fainted</span></div>` : '<div class="cele-sub">No losses.</div>'}`,
    badge || capAfter !== capBefore ? 4400 : 2600, 'is-win');
  }
  function celebrateHoF() {
    const team = party().length ? party() : alive().slice(0, 6);
    celebrate(`<div class="cele-kicker">Welcome to the Hall of Fame!</div>
      <div class="hof">${team.map((m, k) => `<span class="hof-mon" style="--k:${k}">${front(m.s)}<span>${esc(monShort(m))}<small>Lv ${m.lv}</small></span></span>`).join('')}</div>
      <div class="cele-text">Run #${S.run.no || S.history.length + 1} beat the Champion.</div>`, 7000, 'is-hof');
  }
  /** The eight gym badges as small shapes in their colors (off: an outline). */
  function badgeSVG(name, off) {
    const k = BADGES.indexOf(name);
    const star = (n, r1, r2) => Array.from({ length: n * 2 }, (_, i) => { const a = Math.PI * i / n - Math.PI / 2, r = i % 2 ? r2 : r1; return `${(12 + r * Math.cos(a)).toFixed(1)},${(12 + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
    const shapes = [
      '<path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z"/>',
      '<path d="M12 2c4 6 7 9.5 7 13a7 7 0 0 1-14 0c0-3.5 3-7 7-13z"/>',
      `<polygon points="${star(8, 11, 5)}"/>`,
      '<circle class="p1" cx="12" cy="6.5" r="5"/><circle class="p2" cx="17.5" cy="12" r="5"/><circle class="p3" cx="12" cy="17.5" r="5"/><circle class="p4" cx="6.5" cy="12" r="5"/><circle class="c" cx="12" cy="12" r="3"/>',
      '<path d="M12 21C5 15 2 11.5 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 3.5-3 7-10 13z"/>',
      '<circle cx="12" cy="12" r="10"/><circle class="c" cx="12" cy="12" r="4.5"/>',
      '<path d="M12 1c2.5 4.5 7 7.5 7 13a7 7 0 0 1-14 0c0-3 1.4-5.2 3-6.8.3 2 1.3 3.2 2.4 3.6C9.6 7.6 10.5 4 12 1z"/>',
      '<path d="M12 1l9 11-9 11-9-11z"/>',
    ];
    return `<svg viewBox="0 0 24 24" class="badge b${k}${off ? ' off' : ''}" role="img" aria-label="${esc(name)}${off ? ' (not yet)' : ''}">${shapes[k] || '<circle cx="12" cy="12" r="10"/>'}</svg>`;
  }
  /** The gym badges you have, by name. (Milestones are more: the big fights that raise the level cap without one.) */
  const badgesGot = () => new Set(D.bosses.filter(b => b.ms && /Badge/.test(b.ms) && S.run.beaten.includes(b.i)).map(b => b.ms));
  function badgesHTML() {
    const got = badgesGot();
    return `<div class="badges" aria-label="Badges: ${got.size} of 8">${BADGES.map(n => badgeSVG(n, !got.has(n))).join('')}</div>`;
  }

  function renderStatus() {
    const el = $('#status'); if (!el || !D) return;
    const nb = D.bosses[nextBoss()];
    const where = S.example ? '<span class="pill warn">Example team, not saved</span>'
      : store.mode === 'db' ? '<span class="pill">Saved to your account</span>'
      : store.mode === 'local' ? `<span class="pill warn">${store.why === 'view' ? 'Saved in this browser only (view access)' : 'Saved on this device only'}</span>` : '<span class="pill">Loading…</span>';
    const ml = $('#mode-line'); if (ml) ml.textContent = `Radical Red 4.1 · ${MODE_NAME[modeNow()]}`;
    el.innerHTML = `<span class="pill cap">Cap ${capNow()}</span><span class="pill">${modeNow() === 'normal' ? 'Normal' : 'Hardcore'}</span><span class="pill">Next: ${esc(nb.n)}</span>${where}` +
      (store.note ? `<span class="pill warn">${esc(store.note)}</span>` : '');
  }

  // ---------------- screens: your run, and the tools in the menu ----------------
  let PLAY = null;
  function ensurePlay() {
    // the layout (index.html, app/next/) adds its own options, such as how the start screen looks
    if (!PLAY && window.createPlay) { try { PLAY = window.createPlay(Object.assign({ D, SR, onLive, onView, account, onPilot, onKeys, onRec, onFroze: m => runLog('froze', Object.assign({}, m, { type: undefined, v: APP_VERSION_OF() })), plays: PLAYS, onHands: m => { if (typeof cpHands === 'function') cpHands(m); } }, window.RRNext ? RRNext.playEnv : null)); } catch (e) { PLAY = null; } }
    return PLAY;
  }
  // ---------------- the Play page's panel: the live strip, the tabs, and the screen open in them ----------------
  // The Play page is the Coach's only page: the game (or how to start it) and this panel, under the game in portrait,
  // beside it in landscape. The strip on top follows the game; the tabs open every screen of the Coach in the panel, so
  // the game stays where it is. In portrait on a phone a screen takes the touch pad's place while it's open; 🎮, or
  // tapping the open tab again, brings the pad back.
  const TABS = [['pad', '🎮'], ['coach', 'Coach'], ['run', 'Run'], ['team', 'Team'], ['areas', 'Areas'], ['fight', 'Fights'], ['more', 'More']];
  const MORE_SCREENS = ['side', 'check', 'runs'];
  let DOCK = null;
  /** The panel, made once: the strip, the tabs, and the body holding the Coach's sheet and the screens (#main). */
  function dock() {
    if (window.RRNext) return RRNext.dock();   // the layout (index.html, app/next/) has its own panel; old.html docks
    if (DOCK) return DOCK;
    if (!ensurePlay()) return null;
    const el = PLAY.coachEl; if (!el) return null;
    el.innerHTML = '<div class="pc-live"></div><nav class="pc-tabs" aria-label="The Coach"></nav><div class="pc-next" hidden></div><div class="pc-body"><div class="pc-sheet" hidden></div></div>';
    const body = el.querySelector('.pc-body');
    body.appendChild(main);
    DOCK = { el, live: el.querySelector('.pc-live'), tabs: el.querySelector('.pc-tabs'), next: el.querySelector('.pc-next'), body, sheet: el.querySelector('.pc-sheet') };
    el.dataset.wired = '1';
    el.addEventListener('click', onCoachClick);
    el.addEventListener('change', onCoachChange);
    const mq = window.matchMedia ? matchMedia('(orientation: portrait)') : null;
    // turning the phone upright brings the pad back (in landscape it's always there)
    if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (mq.matches) GL.dock = false; paintTabs(); paintSoon(true); });
    return DOCK;
  }
  /** Portrait on a phone with a game up: the panel's screens and the touch pad take turns. */
  function padMode() { return !!(PLAY && PLAY.inGame && PLAY.padOn && window.matchMedia && matchMedia('(orientation: portrait) and (pointer: coarse)').matches); }
  const tabOf = scr => (MORE_SCREENS.includes(scr) ? 'more' : scr);
  /** Whether the Coach's sheet is on screen (its tab is open, and in portrait the pad isn't up instead). */
  const sheetShown = () => S.screen === 'coach' && (!padMode() || GL.dock);
  function paintTabs() {
    const d = DOCK; if (!d) return;
    const pm = padMode(), cur = pm && !GL.dock ? 'pad' : tabOf(S.screen);
    const html = TABS.filter(([k]) => k !== 'pad' || pm).map(([k, label]) => `<button class="pc-tab${k === 'pad' ? ' pad' : ''}" data-pc="tab" data-tab="${k}" aria-pressed="${k === cur}"${k === 'pad' ? ' aria-label="Touch pad" title="Back to the touch pad"' : ''}>${label}</button>`).join('');
    if (d.tabs.innerHTML !== html) d.tabs.innerHTML = html;
    PLAY.dockOpen(!!GL.dock);
  }
  /** The game screen came up or went away: the pad comes up with the game, and the panel says what fits now. */
  function onView(game) {
    GL.dock = false;
    if (window.RRNext) { RRNext.onView(game); return; }
    if (!DOCK) return;
    paintTabs();
    paintSoon(true);
    if (!game && S.screen === 'coach') { main.hidden = true; DOCK.sheet.hidden = false; }
  }
  /** The More tab: the Coach's other screens. */
  function renderMore() {
    main.innerHTML = `<section class="card more-list">
      <h2 style="margin:0">More</h2>
      <button class="btn big" data-go="side">Side quests &amp; services<small>trials, gifts, tutors and services, and where they are</small></button>
      <button class="btn big" data-go="check">Quick check<small>any matchup: damage both ways and who moves first</small></button>
      <button class="btn big" data-go="runs">Past runs &amp; starters<small>your runs so far and how each starter does</small></button>
      <button class="btn big" data-go="newrun">Start a new run<small>end this run and start over</small></button>
      ${PLAY && PLAY.inGame ? '<button class="btn big" data-p="saves">Saves &amp; settings<small>your backups, a save for My Boy, sound and the touch pad</small></button>' : ''}
      ${PLAY ? `<p class="small muted more-ver">${esc(PLAY.versionLine)}</p>` : ''}
    </section>`;
  }
