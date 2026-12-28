/* Nuzlocke Coach UI: "Coach plays" (plays.html only): the Coach plays a new game by itself, for now from the title screen
 * through Mt. Moon to Misty's badge (v157; to Brock's before).
 * Its game, save and run are its own (core.js PLAYS, play.js playsStore): your saves, your run and your account are never
 * read or written on that page. Each step it looks at the game as it is (the flags, the bag, the team), decides the one
 * thing to do next and has the game thread do it: walking, talking and answering are the hands' (emu/hands.js), fights
 * are "Let the Coach battle"'s, party set-ups and Rare Candies the Coach's own (setup.js, candy.js). Nothing is kept
 * about where it was, so it carries on from any point. Any button you press stops it; Carry on goes on from there.
 * The rules: the first encounter of each area only, dupes and shiny clauses, everyone to the level cap right after a
 * catch, no fight that can be walked around, and a lost battle ends the run. */
'use strict';
  const CP = { on: false, busy: 0, say: '', why: null, over: false, timer: 0, thinking: false, tries: new Map(), last: '', wild: null, hunts: {}, answer: null, healed: 0, log: [], w: null, soft: null, skip: new Set() };
  const CPF = { GRIND: 0x1032, DEX: 0x829, RUN: 0x914, REPEL: 0x1057, REPEL_ON: 0x1045, VIAL: 0x1047, CLOCK: 0x1058, ROD: 0x240, GLASSES: 0x996, BALL: 0x1CD, FOSSIL: [0x2F, 0x30], CODES: [['Woyaopp', 0x1040], ['SO2Toxic', 0x103F], ['EZCatch', 0x109D]] };
  const CPI = { CANDY: 0x44, PARCEL: 349, REPEL: 0x56, ROD: 0x106 };
  /** Radical Red's variables: the time of day you set (1 day, 2 night, 0 the clock's), the PokéVial's uses left and how
   *  many a nurse fills it to, and whether you've been in Viridian's Pokémon Center. */
  const CPV = { CLOCK: 0x5132, VIAL: 0x5129, FULL: 0x512A, CENTER: 0x513B };
  /** The skills menu's lines (L on the map). */
  const CPS = { RUN: 0, REPEL: 1, VIAL: 2, CLOCK: 3 };
  const CANDY_MAX = 900;   // what the youngster gives before the bag is full (400 a talk, by the hundred)
  /** The maps it goes to: [group, number]. */
  const CPM = { ROOM: [4, 1], PALLET: [3, 0], LAB: [4, 3], ROUTE1: [3, 19], VIRIDIAN: [3, 1], MART: [5, 3], CENTER1: [5, 4], TEACHER: [5, 2], ROUTE22: [3, 41], ROUTE2: [3, 20], FOREST: [1, 0], PEWTER: [3, 2], CENTER2: [6, 5], MUSEUM: [6, 1], GYM: [6, 2], ROUTE21: [3, 39],
    ROUTE3: [3, 21], ROUTE4: [3, 22], CENTER4: [16, 0], MOON1: [1, 1], MOONB1: [1, 2], MOONB2: [1, 3], CERULEAN: [3, 3], CENTER5: [7, 3], GYM2: [7, 5] };
  /** The Pokémon Centers it uses: the nurse and, to her right, the man who changes natures (their numbers on those maps). */
  const CP_CENTERS = [{ map: CPM.CENTER1, town: CPM.VIRIDIAN, nurse: 1, man: 5 }, { map: CPM.CENTER2, town: CPM.PEWTER, nurse: 3, man: 8 },
    { map: CPM.CENTER4, town: CPM.ROUTE4, nurse: 1, man: 7 }, { map: CPM.CENTER5, town: CPM.CERULEAN, nurse: 1, man: 8 }];
  /** The areas to catch in on the way, in that order: in the grass, or by fishing (where to stand by the water, and the
   *  water it faces). (v152) Pallet Town has only its water, and Route 21's grass is just south of it, no Surf needed. */
  const CP_CATCH = [['Route 1', CPM.ROUTE1], ['Pallet Town', CPM.PALLET, 0, [9, 17]], ['Route 21', CPM.ROUTE21], ['Viridian City', CPM.VIRIDIAN], ['Route 22', CPM.ROUTE22], ['Route 2', CPM.ROUTE2], ['Viridian Forest', CPM.FOREST], ['Pewter City', CPM.PEWTER, 4],   // a third entry: only after that fight
    ['Route 3', CPM.ROUTE3, 7], ['Route 4', CPM.ROUTE4, 7], ['Mt. Moon', CPM.MOON1, 7]];   // (Cerulean City's water can't be reached from the road)
  /** What it picks up on the way, each once: how it knows it has it, where, and who to talk to (none: being there is
   *  enough). One that won't work is left out after a few tries; the run goes on without it. */
  const CP_EXTRAS = [
    { key: 'center', say: 'Into Viridian’s Pokémon Center, to come back to…', have: w => w.vars[CPV.CENTER], map: CPM.CENTER1 },
    { key: 'candy', say: 'Filling the bag with Rare Candies…', have: w => w.items[CPI.CANDY] >= CANDY_MAX || CP.stocked || w.items[CPI.CANDY] >= 60 && Object.keys(S.run.enc || {}).length > 1, map: CPM.VIRIDIAN, id: 6, max: 5 },
    { key: 'vial', say: 'The PokéVial puzzle…', have: w => w.flags[CPF.VIAL], map: CPM.TEACHER, id: 1, max: 5 },
    { key: 'glasses', say: 'Taking the Wise Glasses…', have: w => w.flags[CPF.GLASSES], map: CPM.TEACHER, id: 2 },
    { key: 'rod', say: 'Getting the Old Rod from the Fishing Guru…', have: w => w.flags[CPF.ROD], map: CPM.VIRIDIAN, id: 12 },
    { key: 'repel', say: 'Picking up a Repel for the forest…', have: w => w.flags[CPF.BALL], map: CPM.VIRIDIAN, id: 9 },
  ];
  /** The PokéVial puzzle (rrdata's trial solutions: wins whatever the Shedinja do): who to enter, by their places in the
   *  menu, and what each does. Skarmory lays Spikes and makes room for Gible, whose Iron Barbs and the Spikes take five;
   *  Fletchling's Brave Bird takes the last. */
  const CP_PUZZLE = { pick: [1, 2, 5], SPIKES: { s: 227, id: 191 }, BARBS: { s: 496, id: 317 }, LAST: { s: 769, id: 361 } };
  /** The fights on the way (bosses by their place in the list): where each is, and who to talk to, or where to step (at)
   *  to start it (neither: they stop you). refill: a Pokémon Center is next door, so it goes in with the PokéVial full.
   *  Terry in Cerulean City, the five on the Nugget Bridge and Bugsy can all be walked around. */
  const CP_FIGHTS = [{ bi: 3, to: CPM.PEWTER, from: CPM.FOREST }, { bi: 4, to: CPM.PEWTER, from: CPM.FOREST }, { bi: 5, to: CPM.MUSEUM, id: 6, refill: true }, { bi: 6, to: CPM.GYM, id: 1, refill: true },
    { bi: 7, to: CPM.ROUTE3, id: 4, refill: true }, { bi: 8, to: CPM.MOONB2, at: [14, 11], refill: true }, { bi: 9, to: CPM.MOONB2, at: [5, 7] }, { bi: 21, to: CPM.GYM2, id: 3, refill: true }];
  /** How far it plays: this badge, and the names of the ends it can have. */
  const CP_LAST = { badges: 2, result: 'misty', name: 'Misty' };
  const cpWon = () => S.run.beaten.includes(21) ? 'misty' : S.run.beaten.includes(6) ? 'brock' : null;
  const cpGo = ([g, n], more) => Object.assign({ kind: 'go', g, n }, more || {});

  // ---------------- on, off, and what the line above the game says ----------------
  function cpPaint() {
    const el = document.getElementById('cp-bar'); if (!el) return;
    const game = !!(PLAY && PLAY.inGame), panel = document.querySelector('#play .nx-panel'), home = document.querySelector('.nx-wrap');
    // with the game up the line is the first thing in the Coach's panel (the page's top is out of the way then)
    if (game && panel && el.parentNode !== panel) panel.prepend(el); else if (!game && home && el.parentNode !== home) home.insertBefore(el, document.getElementById('play'));
    const btn = CP.on ? '<button class="btn small" data-cp="stop">Stop</button>'
      : (CP.over || S.run.cpOver) && cpFurther() ? '<button class="btn small primary" data-cp="go">On to Misty</button><button class="btn small" data-cp="new">New run</button>'
      : CP.over || S.run.cpOver ? '<button class="btn small primary" data-cp="again">New run</button>'
      : game || S.roster.length ? '<button class="btn small primary" data-cp="go">Carry on</button><button class="btn small" data-cp="new">New run</button>'
      : '<button class="btn small primary" data-cp="go">Coach plays</button>';
    const html = CP.ask && !CP.on ? `<span class="cp-say">End run ${S.run.no || 1} and start a new one?<small>It goes on the list of the Coach’s runs, and its save is replaced.</small></span><button class="btn small primary" data-cp="again">New run</button><button class="btn small" data-cp="keep">Keep this run</button>`
      : `<span class="cp-say">${CP.on ? '🤖 ' : ''}${esc(CP.say || 'The Coach plays a new game by itself, up to Misty. Any button takes over.')}${CP.why ? `<small>${esc(CP.why)}</small>` : ''}</span>${btn}${CP.on ? '' : `<button class="btn small ghost" data-go="runs">Its runs${S.history.length ? ` (${S.history.length})` : ''}</button>`}${CP.on || game ? '' : '<a class="btn small ghost" href="index.html">Back</a>'}`;
    if (el.innerHTML !== html && CP.html !== html) { CP.html = html; el.innerHTML = html; }
  }
  function cpSay(say, why) { if (say !== CP.say) { CP.log.push([Date.now(), say]); if (CP.log.length > 200) CP.log.shift(); } CP.say = say; CP.why = why || null; cpPaint(); }
  function cpStop(say, why, over) {
    CP.on = false; CP.busy = 0; CP.over = !!over;
    if (over) { S.run.cpOver = true; cpKeep(GL.st && GL.st.badgeList && GL.st.badgeList.length >= CP_LAST.badges ? CP_LAST.result : 'wipe'); store.saveRun(); }
    if (CP.timer) { clearInterval(CP.timer); CP.timer = 0; }
    if (PLAY) PLAY.hands(null);
    cpSay(say, why);
  }
  /** This run onto the Coach's own list (S.history on this page, kept in this browser apart from yours), once: how it
   *  ended, its starter, team, catches and who fell, and how long the Coach played. The last 60 are kept. */
  function cpKeep(result) {
    const r = runSummary(), no = S.run.no || 1, was = S.history.find(h => h.id === S.run.cpKept), more = S.run.cpMore, L = GL.last, st = S.run.cpStarter || S.run.starter || (S.roster.find(m => /starter/i.test(m.met || '')) || {}).s || null;
    const h = { id: was ? was.id : uid(), no, result: was && !more ? was.result : result, endedAt: was && !more ? was.endedAt : result === 'wipe' && L && L.result === 'lost' ? (L.t && L.t.b ? L.t.b.n : 'a wild Pokémon') : '', notes: '', starter: st,
      started: S.run.started || (S.roster.length ? Math.min(...S.roster.map(m => m.ord || Date.now())) : Date.now()), ended: was && !more ? was.ended : Date.now(), mins: Math.round((S.run.cpMs || 0) / 60000),
      progress: { milestones: r.milestones, cap: r.cap, beaten: r.beaten, lastBeaten: r.lastBeaten, brock: S.run.beaten.includes(6) }, mode: r.mode, enc: { caught: r.caught, missed: r.missed, areas: r.areas },
      encList: Object.entries(S.run.enc || {}).filter(([, e]) => e).map(([area, e]) => ({ area, r: e.r || null, s: e.s != null ? e.s : null })),
      team: S.roster.map(m => ({ s: m.s, lv: m.lv, nick: m.nick || '', box: m.box, met: m.met || '', died: m.died || null })) };
    S.history = [h].concat(S.history.filter(x => x.id !== h.id)).slice(0, 60);
    S.run.cpKept = h.id; S.run.cpMore = false; if (!was || more) lrnKeepOwn(h); store.saveLocal();
    if (st) cpUsed([...new Set(cpUsed().concat(st))]);
  }
  /** (v157) A run that stopped because it had got as far as the Coach played then (Brock), with more to play now. */
  const cpFurther = () => { const h = S.run.cpOver && S.history.find(x => x.id === S.run.cpKept); return !!(h && h.result === 'brock' && CP_LAST.result !== 'brock'); };
  /** You pressed a button: the controls are yours. */
  function cpKeys() { if (CP.on) cpStop('You have the controls.', 'Carry on lets the Coach go on from here.'); }
  async function cpStart(fresh) {
    if (CP.on) return;
    if (!ensurePlay() || !store.ready) { cpSay('One moment…'); setTimeout(() => cpStart(fresh), 500); return; }   // the page is still opening
    if (!fresh && cpFurther()) { S.run.cpOver = false; S.run.cpMore = true; store.saveRun(); }   // (v157) one that ended at Brock's badge goes on from there
    if (S.run.cpOver || (!PLAY.inGame && !S.roster.length)) fresh = true;   // nothing to carry on: a new game, with a run of its own
    if (fresh) cpFresh();
    if (fresh || !PLAY.inGame) { if (!(await PLAY.playsStart(fresh))) { cpSay('Pick your game file first.'); return; } }
    Object.assign(CP, { on: true, over: false, busy: 0, thinking: false, last: '', why: null });
    CP.tries.clear(); CP.skip.clear(); CP.ask = false;
    for (const k of lrnSnags()) CP.skip.add(k);   // (v154) what failed in its last two runs
    PLAY.hands({ kind: 'wait', n: 1 });   // the game thread knows the Coach has the controls (battle messages go by faster)
    cpSay('Starting…');
    if (!CP.timer) CP.timer = setInterval(cpTick, 250);
  }
  /** A new run of the Coach's own. Its last three runs' logs and plans stay in this browser; older ones go, so they can't
   *  fill the storage your own page uses too. */
  function cpFresh() {
    if (S.roster.length) cpKeep(cpWon() === CP_LAST.result ? CP_LAST.result : S.run.cpOver ? 'wipe' : 'quit');   // the run before goes on the list, if it isn't there
    try {
      const old = (S.run.no || 0) - 2, mine = new RegExp(`^${LS_KEY}:(?:runlog:run-|plans:)(\\d+)`);
      for (const k of Object.keys(localStorage)) { const m = mine.exec(k); if (m && +m[1] < old) localStorage.removeItem(k); }
    } catch (e) { /* storage blocked */ }
    const no = S.roster.length || S.history.length ? Math.max(S.run.no || 0, ...S.history.map(h => h.no || 0)) + 1 : 1;
    S.roster = []; const off = S.run.memo && S.run.memo.lrnOff; S.run = newRun(no, { mode: 'normal', memo: off ? { v: 1, habits: {}, at: {}, seeded: true, lrnOff: off } : null });
    S.plans = {}; S.planBoss = null;
    S.run.started = Date.now();
    S.run.skipped = [0];   // the rival's early battle on Route 22 can be walked around
    syncMode();   // Normal's teams and level caps (the page may have opened on the other difficulty)
    CP.hunts = {}; CP.healed = 0; CP.stocked = false;
    CP.setups = new Map(); CP.lvlSkip = null;   // (v155) kept from the runs before, the third run on had no set-ups: no items, and nobody out of the box for the fallen
    store.saveRun();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cp]'); if (!b) return;
    const ask = b.dataset.cp === 'new'; CP.ask = ask;   // one question first, so a slip doesn't end a run
    if (ask || b.dataset.cp === 'keep') { cpPaint(); return; }
    if (b.dataset.cp === 'stop') { pilotStop(null); candyStop(); setupStop(); cpStop('Stopped.', 'Carry on lets the Coach go on from here.'); }
    else cpStart(b.dataset.cp === 'again');
  });

  // ---------------- one thing at a time ----------------
  const cpBusy = () => !!(GL.candy || GL.candyClosing || GL.setup || GL.setupLvl || GL.lvl || (S.planning && CP.planning));
  /** The game thread's answer to a goal of the hands. */
  function cpHands(m) {
    if (!CP.on || m.id !== CP.busy) return;
    CP.busy = 0; CP.did = m;
    if (m.why === 'you') { cpKeys(); return; }
    if (CP.soft) {   // something it can do without: left out after a few tries
      const k = CP.soft; CP.soft = null;
      if (m.why === 'script' && (CP.waylaid = (CP.waylaid || 0) + 1) < 60) CP.tries.set('x:' + k, (CP.tries.get('x:' + k) || 1) - 1);   // a wild Pokémon on the way: not its fault
      if (m.why === 'ask' || m.why === 'menu' || m.why === 'typing') { CP.skip.add(k); PLAY.hands({ kind: 'press', key: 'B' }); }
      return;
    }
    if (m.why === 'ask' || m.why === 'menu' || m.why === 'typing') { cpStop('The Coach is stuck: the game asked something it has no answer for.', m.q || m.why); return; }
    if (!m.ok && !['script', 'stopped', 'replaced', 'nobody'].includes(m.why)) cpTried('hands:' + m.why + ':' + CP.last, 4, `It couldn’t get there (${m.why}).`);
  }
  /** The same thing again and again without getting anywhere: stop and say where. */
  function cpTried(key, max, why) {
    const n = (CP.tries.get(key) || 0) + 1; CP.tries.set(key, n);
    if (n <= max) return false;
    const st = GL.st;
    cpStop(`The Coach is stuck${GL.area ? ` (${GL.area})` : ''}: ${CP.say.replace(/…$/, '')}.`, `${why || 'Trying again didn’t help.'}${st ? ` Map ${st.g}.${st.n}.` : ''}`);
    return true;
  }
  function cpDo(say, goal) {
    CP.last = JSON.stringify([goal.kind, goal.g, goal.n, goal.x, goal.y, goal.id]);
    CP.soft = null; cpSay(say);
    CP.busy = PLAY.hands(goal) || 0;
    CP.busyAt = Date.now();
  }
  async function cpTick() {
    const now = Date.now(), gone = now - (CP.tickAt || now); CP.tickAt = now;
    if (CP.on && !document.hidden && gone < 60000) S.run.cpMs = (S.run.cpMs || 0) + gone;   // how long it has played (saved with the run)
    if (!CP.on || CP.thinking || document.hidden) return;
    CP.thinking = true;
    try { await cpStep(); } catch (e) { cpStop('The Coach hit a snag in its own steps.', String(e && e.message || e).slice(0, 160)); if (typeof console !== 'undefined') console.warn('coach plays', e); }
    finally { CP.thinking = false; }
  }
  async function cpStep() {
    if (!PLAY || !PLAY.inGame) { cpStop('The game stopped.', null); return; }
    const L = GL.last;
    if (L && L.result === 'lost' && !L.trial && L.at !== CP.lostAt && S.run.balls) {
      CP.lostAt = L.at; GL.ask = null;
      cpStop(`The run is over: lost to ${L.t && L.t.b ? L.t.b.n : 'a wild Pokémon'}.`, `${S.roster.length} caught, ${S.roster.filter(m => m.box === 'dead').length} fainted.`, true); return;
    }
    if (GL.battle) { CP.busy = 0; cpBattle(); return; }
    CP.wild = null;
    if (CP.busy || cpBusy()) return;
    S.run.lvlAsked = capNow();   // it levels by itself (cpDecide): no need to ask
    if (GL.ask && GL.ask.kind !== 'lost') GL.ask = null;
    const w = await PLAY.look({ flags: [CPF.GRIND, CPF.DEX, CPF.RUN, CPF.REPEL, CPF.REPEL_ON, CPF.VIAL, CPF.CLOCK, CPF.ROD, CPF.GLASSES, CPF.BALL, ...CPF.FOSSIL, ...CPF.CODES.map(c => c[1])], vars: Object.values(CPV), items: [[0, CPI.CANDY], [1, CPI.PARCEL], [0, CPI.REPEL]] });
    if (!CP.on || !w || GL.battle || CP.busy || cpBusy()) return;
    const title = !GL.st || GL.st.phase === 'title' || !w.me;
    if (title || !w.me.free) { cpTalk(title); return; }
    CP.waits = 0; CP.w = w;
    cpDecide(w);
  }
  /** What to say to whoever is asking (the first line that fits; the row of the menu). */
  function cpAnswers() {
    const best = cpStarter(), gen = best ? best.gen : 1;
    return [['without any custom options', 1], ['option would you like to customize', [1, 3]], ['cheat code', 0],
      ['preference on which region', gen > 1 ? 0 : 1], ['instead of Kanto', Math.max(0, gen - 2)], ['nickname', 1],
      ['skill would you like', CP.skill == null ? 0 : CP.skill], ['time of day would you like', CP.clock || 0],
      // the Nature Change man: his first service, yes, then the nature on his list
      ['free of charge', CP.nat ? 0 : 1], ['Which nature', CP.nat ? CP.nat.row : 20],
      // the aide's three questions, and the PokéVial puzzle: Start Battle, and again until the tries are used up
      ['night specific evolution', 1], ['night-time encounters start', 0], ['final version', 2],
      ['What would you like to do', 3], ['Should a move be (deleted|forgotten)|delete an older move|delete a move', 1], ['stop (trying to teach|learning)', 0],
      ['attempt this trial another time', (CP.tries.get('puzzle') || 0) < 4 ? 0 : 1], ['.', 0]];
  }
  /** The game is talking (or it's the title and Oak's welcome): through it. */
  function cpTalk(title) {
    if (title && !CP.titleAt) CP.titleAt = Date.now();
    cpDo(title ? 'Starting a new game…' : CP.say || 'Talking…', { kind: 'through', pick: CP_PUZZLE.pick, one: CP.nat ? CP.nat.slot : null, answers: cpAnswers(), type: CP.type && CP.type.length ? CP.type : ['Coach', 'Terry'], limit: 60 * 300 });
    CP.type = null;
  }
  /** This run's starter: the best on the Coach's tier list (for this difficulty) that its runs haven't used yet; once all
   *  27 have had a run, round again. Settled at the start of the run and kept with it. */
  function cpStarter() {
    if (!TIERS || TIERS.error || !TIERS.starters) { loadTiers(); return null; }
    const all = TIERS.starters.slice().sort((a, b) => b.overall - a.overall), mine = S.run.cpStarter && all.find(x => x.s === S.run.cpStarter);
    if (mine) return mine;
    let used = cpUsed(); if (all.every(x => used.includes(x.s))) { used = []; cpUsed([]); }
    const pick = all.find(x => !used.includes(x.s));
    S.run.cpStarter = pick.s; store.saveRun();
    return pick;
  }
  /** The starters its runs have used since the last time round (kept in this browser). */
  function cpUsed(set) {
    try { if (set) localStorage.setItem(LS_KEY + ':starters', JSON.stringify(set)); return JSON.parse(localStorage.getItem(LS_KEY + ':starters') || '[]'); } catch (e) { return set || []; }
  }

  // ---------------- what to do next, from the game as it is ----------------
  function cpDecide(w) {
    CP.nat = null;
    const here = [w.me.g, w.me.n], at = m => here[0] === m[0] && here[1] === m[1];
    const party = GL.party.filter(Boolean), has = CPF.CODES.filter(c => !w.flags[c[1]]).map(c => c[0]);
    if (!cpStarter()) return;   // the tier list is on its way
    CP.tries.delete('x:skill:' + (w.flags[CPF.REPEL_ON] ? 'on' : 'off'));   // (v152) it took: the next time gets its own tries
    if (!w.flags[CPF.RUN] && cpSkill('run', CPS.RUN, 'Turning on Auto Run…')) return;
    // the start: the codes typed at the console in the bedroom, the starter, the rival, the parcel
    if (!party.length) {
      if (has.length && at(CPM.ROOM)) {
        if (cpTried('codes:' + has.length, 5, 'The cheat codes didn’t take.')) return;
        CP.type = has; cpDo(`Typing in the cheat codes (${has.join(', ')})…`, { kind: 'look', x: 6, y: 5 }); return;
      }
      if (at(CPM.LAB)) { const s = cpStarter(); cpDo(`Taking ${s.name} as the starter…`, { kind: 'talk', id: 4 + s.ball }); return; }
      cpDo('Off to Professor Oak…', cpGo(CPM.ROUTE1, { x: 12, y: 36 })); return;
    }
    if (S.run.cpStarter && S.run.cpTook !== S.run.cpStarter) { S.run.cpTook = S.run.starter = S.run.cpStarter; cpUsed([...new Set(cpUsed().concat(S.run.cpStarter))]); store.saveRun(); }
    // the aide in the lab: the Time Changer, for three questions (past the rival, who stops you on the way)
    if (at(CPM.LAB) && !w.flags[CPF.CLOCK] && cpExtra('clock', 6)) { CP.soft = null; cpDo('Asking Oak’s aide for the Time Changer…', { kind: 'talk', id: 1 }); CP.soft = 'clock'; return; }
    if (!w.flags[CPF.DEX]) {
      if (!w.items[CPI.PARCEL]) { cpDo(at(CPM.LAB) ? 'Out of the lab…' : 'To Viridian City for Oak’s parcel…', cpGo(CPM.MART)); return; }
      if (at(CPM.LAB)) cpDo('Giving Oak his parcel…', { kind: 'talk', id: 4 }); else cpDo('Taking the parcel back to Oak…', cpGo(CPM.LAB));
      return;
    }
    if (GL.st.badgeList && GL.st.badgeList.length >= CP_LAST.badges) { cpStop(`Through ${CP_LAST.name}! That’s as far as the Coach plays for now.`, cpTally(), true); return; }
    if (cpNurse(w, here)) return;
    // what's worth picking up in Viridian City (the Rare Candies the first code brings among it), each once
    if (w.items[CPI.CANDY] >= CANDY_MAX) CP.stocked = true;
    for (const x of CP_EXTRAS) {
      if (x.have(w)) { const G = S.run.cpGot || (S.run.cpGot = []); if (!G.includes(x.key)) G.push(x.key); }   // it worked (learn.js)
      if (x.have(w) || at(CPM.FOREST) || S.run.beaten.includes(3) || !cpExtra(x.key, (x.max || 3) + (at(x.map) ? 0 : 3))) continue;
      cpDo(x.say, at(x.map) && x.id ? { kind: 'talk', id: x.id } : cpGo(x.map)); CP.soft = x.key; return;
    }
    // everyone to the level cap
    if (!GL.pc) return;   // the PC is read every few seconds
    const under = lvlWho(lvlTop());
    if (under.party.length + under.pc.length && !(CP.lvlSkip === lvlRefKey())) {
      if (w.items[CPI.CANDY] < 60) { if (at(CPM.VIRIDIAN)) cpDo('Getting Rare Candies…', { kind: 'talk', id: 6 }); else cpDo('To Viridian City for Rare Candies…', cpGo(CPM.VIRIDIAN)); return; }
      if ((CP.tries.get('lvl') || 0) >= 4) { CP.lvlSkip = lvlRefKey(); CP.tries.delete('lvl'); return; }
      CP.tries.set('lvl', (CP.tries.get('lvl') || 0) + 1);
      cpSay(`Rare Candies: everyone to level ${lvlTop()}…`); lvlStart(); return;
    }
    CP.tries.delete('lvl');
    if (cpBury()) return;
    // a catch in each area with grass
    for (const [area, map, after, water] of CP_CATCH) {
      if (after && !S.run.beaten.includes(after)) continue;
      if ((S.run.enc || {})[area] || (CP.hunts[area] || 0) >= 30 || (water && !w.flags[CPF.ROD])) continue;
      if (!(GL.st.balls > 0)) break;
      if (cpWorn(0.35) && cpHeal(here)) return;
      // Infinite Repel stays on for the walk there and goes off on the map it hunts on. (v152) With one working it never
      // looks for a Pokémon: the walk there is a goal of its own, and an ordinary Repel is walked off first
      if (!at(map)) {
        if (cpRepel(w, true)) return;
        cpDo(`To ${area} for its first encounter…`, cpGo(map)); return;
      }
      if (w.flags[CPF.REPEL_ON]) { if (!cpRepel(w, false)) CP.hunts[area] = 99; return; }   // it won't go off: on without this catch
      if (w.me.repel) { if (cpTried('pace:' + area, 6, 'The Repel didn’t wear off.')) return; cpDo(`Walking off the Repel (${w.me.repel} steps left)…`, { kind: 'pace', g: map[0], n: map[1] }); return; }
      if (!water && cpClock(area, w)) return;
      if (water && !(w.me.x === water[0] && w.me.y === water[1] - 1 && w.me.face === 'S')) { cpDo(`To the water in ${area}…`, cpGo(map, { near: water })); return; }
      CP.hunts[area] = (CP.hunts[area] || 0) + 1;
      if (water) { cpSay(`Fishing for the first encounter in ${area}…`); cpUse({ kind: 'use', id: CPI.ROD, pocket: 1 }); return; }
      cpDo(`Looking for the first encounter on ${area}…`, { kind: 'hunt', g: map[0], n: map[1] }); return;
    }
    if (cpRepel(w, true)) return;
    const f = CP_FIGHTS.find(x => !S.run.beaten.includes(x.bi)), b = f && D.bosses[f.bi];
    if (!f) { if (!cpTried('nofight', 20)) return; return; }
    if (cpReady(f, b, here)) return;
    // the forest before Anne (she gives the Infinite Repel): the ordinary one from Viridian City, used where the grass
    // that can't be walked round begins (its 100 steps are enough from there)
    if (at(CPM.FOREST) && w.items[CPI.REPEL] > 0 && !w.flags[CPF.REPEL]) {
      if (w.me.y > 30 && cpExtra('spot', 12)) { cpDo('On the way through Viridian Forest…', cpGo(CPM.FOREST, { x: 40, y: 24 })); CP.soft = 'spot'; return; }
      if (cpExtra('spray', 3)) { cpSay('Using a Repel for the long grass…'); cpUse({ kind: 'use', id: CPI.REPEL }); return; }
    }
    if (f.id == null && !f.at) { cpDo(`On the way through Viridian Forest: ${b.n} is next…`, cpGo(f.to)); return; }
    if (!at(f.to)) { cpDo(`To ${b.n}…`, cpGo(f.to)); return; }
    // the two fossils stand in the way past Miguel: one is yours, and he takes the other
    if (f.bi === 9 && !CPF.FOSSIL.some(x => w.flags[x])) { if (!cpTried('fossil', 8, 'The fossil didn’t go into the bag.')) cpDo('Taking a fossil…', w.me.n === f.to[1] && Math.abs(w.me.x - 13) + Math.abs(w.me.y - 7) === 1 ? { kind: 'talk', id: 1 } : cpGo(f.to, { near: [13, 7] })); return; }   // the walk can lead through another floor
    if (cpTried('talk:' + f.bi, 5, `${b.n} didn’t start a battle.`)) return;
    if (f.at) { cpDo(`On to ${b.n}…`, cpGo(f.to, { x: f.at[0], y: f.at[1] })); return; }
    cpDo(`Challenging ${b.n}…`, { kind: 'talk', id: f.id });
  }
  /** Whether to try something it can do without once more: `max` tries, then it's left out for this session. */
  function cpExtra(key, max) {
    if (CP.skip.has(key)) return false;
    const n = (CP.tries.get('x:' + key) || 0) + 1; CP.tries.set('x:' + key, n);
    if (n > max) { CP.skip.add(key); if (CP_EXTRAS.some(x => x.key === key)) (S.run.cpSnags || (S.run.cpSnags = [])).push(key); return false; }
    return true;
  }
  /** Infinite Repel on or off, when it has it and it isn't so already. true while that's what it does; a few tries each
   *  time (they start again once it took, cpDecide). */
  function cpRepel(w, on) {
    if (!w.flags[CPF.REPEL] || !!w.flags[CPF.REPEL_ON] === on) return false;
    if ((CP.tries.get('x:skill:' + (on ? 'on' : 'off')) || 0) >= 8) return false;
    CP.skip.delete('skill:' + (on ? 'on' : 'off'));
    return cpSkill(on ? 'on' : 'off', CPS.REPEL, on ? 'Infinite Repel on…' : 'Infinite Repel off: there’s a Pokémon to catch here…');
  }
  /** Something from the bag, used on the map (the game thread's 'use'). */
  function cpUse(goal) { CP.pilot = PLAY.pilot(goal); CP.pilotAt = Date.now(); CP.busy = -1; }
  const cpVialUsed = w => !!(w && w.flags[CPF.VIAL] && w.vars[CPV.VIAL] < w.vars[CPV.FULL]);
  /** (v152) In a Pokémon Center with anyone hurt, or the PokéVial used: to the nurse, who sees to both. */
  function cpNurse(w, here) {
    const c = cpCenterAt(here);
    if (!c || !(cpHurt() || cpVialUsed(w))) { CP.tries.delete('x:nurse'); return false; }
    if (!cpExtra('nurse', 5)) return false;
    cpDo('Healing at the Pokémon Center…', { kind: 'talk', id: c.nurse }); return true;
  }
  const cpCenterAt = here => CP_CENTERS.find(c => c.map[0] === here[0] && c.map[1] === here[1]) || null;
  /** The nearest Pokémon Center from here: Pewter City's once it's through the forest (v157: Route 4's past Sally,
   *  Cerulean City's past Archer), else Viridian City's. */
  const cpCenter = here => cpCenterAt(here) || (S.run.beaten.includes(9) ? CP_CENTERS[3] : S.run.beaten.includes(7) && !(here[0] === 3 && here[1] === 2) && here[0] !== 6 ? CP_CENTERS[2] : null) || CP_CENTERS[S.run.beaten.includes(6) || (S.run.beaten.includes(4) && (S.run.enc || {})['Viridian Forest']) || here[0] === 6 || (here[0] === 3 && here[1] === 2) ? 1 : 0];
  /** (v152) The plan's natures, changed by the man right of the nurse, one Pokémon of the party at a time. The run's
   *  record follows the new personality he gives it by itself (follow.js relinkRerolled). true while that's what it does. */
  function cpNatures(res, b, here) {
    CP.nat = null;
    for (const [m, nat] of setupNats(res)) {
      const slot = GL.party.findIndex(g => g && g.pid === m.pid), row = ADV.NATURE_CHANGE.indexOf(ADV.natAsk(nat)), g = GL.party[slot];
      if (slot < 0 || row < 0 || ADV.natSame(g.nat, nat) || CP.skip.has(`nat:${b.i}:${m.key}`)) continue;
      const c = cpCenter(here);
      if (!cpCenterAt(here)) { if (!cpExtra('tonat:' + b.i, 12)) return false; cpDo(`To the Pokémon Center: the plan for ${b.n} wants other natures…`, cpGo(c.map)); return true; }
      if (!cpExtra(`nat:${b.i}:${m.key}`, 3)) continue;
      cpDo(`Nature Change: ${monShort(m)} to ${D.natures[ADV.natAsk(nat)].n}…`, { kind: 'talk', id: c.man });
      CP.nat = { slot, row, pid: m.pid }; return true;
    }
    return false;
  }
  /** A line of the skills menu (L); `key` says what it's for, so each use gets its own few tries. */
  function cpSkill(key, row, say) {
    if (!cpExtra('skill:' + key, key === 'run' ? 12 : key === 'on' || key === 'off' ? 8 : 4)) return false;
    CP.skill = row;
    cpDo(say, { kind: 'skill', answers: cpAnswers() }); CP.soft = 'skill:' + key;
    return true;
  }
  /** The time of day the catch advice wants in an area, set with the Time Changer. true while that's what it does. */
  function cpClock(area, w) {
    if (!w.flags[CPF.CLOCK] || CP.skip.has('skill:clock:' + area)) return false;
    let C = null; const a = D.areas.find(x => x.n === area);
    try { C = a && catchFor(a); } catch (e) { C = null; }
    const want = C && C.time === 'day' ? 1 : C && C.time === 'night' ? 2 : 0;
    if (!want || w.vars[CPV.CLOCK] === want) return false;
    CP.clock = want - 1;
    return cpSkill('clock:' + area, CPS.CLOCK, `Setting the time to ${C.time} for ${area}…`);
  }
  const cpTally = () => `${S.roster.length} Pokémon, ${S.roster.filter(m => m.box === 'dead').length} fainted.`;
  /** Fainted Pokémon go into the PC. */
  function cpBury() {
    const dead = GL.party.filter(g => g && (S.roster.find(r => r.pid === g.pid) || {}).box === 'dead');
    if (!dead.length || dead.length >= GL.party.filter(Boolean).length) return false;
    if (cpTried('bury', 6, 'A fainted Pokémon didn’t go into the PC.')) return true;
    cpSay('Putting the fainted in the PC…');
    CP.pilot = PLAY.pilot({ kind: 'party', steps: dead.map(g => ({ op: 'deposit', pid: g.pid })) });
    CP.planning = false; CP.pilotAt = Date.now();
    CP.busy = -1;
    return true;
  }
  /** The game thread's answer to a goal the Coach's other parts didn't ask for (from onPilot): true when it was ours. */
  function cpPilot(m) {
    if (!CP.pilot || m.id !== CP.pilot) return false;
    CP.pilot = 0; if (CP.busy === -1) CP.busy = 0;
    if (CP.wild && CP.wild.id === m.id) CP.wild.id = 0;
    return true;
  }
  /** Whether the party has less than this share of its health. */
  function cpWorn(share) {
    const p = GL.party.filter(g => g && g.maxHp > 0); if (!p.length) return false;
    return p.reduce((n, g) => n + g.hp, 0) / p.reduce((n, g) => n + g.maxHp, 0) < share || p.some(g => g.hp === 0);
  }
  const cpHurt = () => GL.party.some(g => g && g.maxHp > 0 && (g.hp < g.maxHp || g.status));
  /** To the nearest Pokémon Center and its nurse, or the PokéVial out on the road. true when that's what it does now. */
  function cpHeal(here) {
    const c = cpCenter(here), in_ = !!cpCenterAt(here);
    if (cpTried('heal', 12, 'The Pokémon Center didn’t heal the team.')) return true;
    const town = here[0] === c.map[0] || (here[0] === c.town[0] && here[1] === c.town[1]);   // the Center is in this town: the nurse, not the PokéVial
    if (!town && CP.w && CP.w.flags[CPF.VIAL] && CP.w.vars[CPV.VIAL] > 0 && cpSkill('heal:' + CP.w.vars[CPV.VIAL], CPS.VIAL, `Healing with the PokéVial (${CP.w.vars[CPV.VIAL]} left)…`)) return true;
    if (in_) cpDo('Healing at the Pokémon Center…', { kind: 'talk', id: c.nurse });
    else cpDo('To the Pokémon Center…', cpGo(c.map));
    return true;
  }
  /** Healed, planned and set up for the next fight. true while there's still something to do for that. */
  function cpReady(f, b, here) {
    const inForest = here[0] === 1 && here[1] === 0, second = f.bi === 4 && inForest;   // between the forest's two fights: only a worn team goes back
    if (second ? cpWorn(0.6) : cpHurt() && !(inForest && !cpWorn(0.6))) return cpHeal(here);
    CP.tries.delete('heal');
    // a Center next door (or on the way): there with the PokéVial full
    if (f.refill && !cpCenterAt(here) && !(here[0] === 1 && here[1] > 0) && cpVialUsed(CP.w) && cpExtra('refill:' + f.bi, 4)) { cpDo('To the Pokémon Center, to fill up the PokéVial…', cpGo(cpCenter(here).map)); return true; }
    const k0 = S.planBoss; S.planBoss = b.i; const key = planKey(); S.planBoss = k0;
    let res = null; try { res = planNowFor(key); } catch (e) { res = null; }
    if (!res) {
      if (cpTried('plan:' + b.i, 3, 'The fight plan failed.')) return true;
      cpSay(`Planning for ${b.n}…`); CP.planning = true;
      S.planBoss = b.i; lockPlan(b.i);
      // (v154) a fight that took Pokémon in two runs or more gets the longer search, one half of it from a six that won
      runPlan(key, true, !b.dbl && !!lrnHard(modeNow(), b.id)).catch(() => {}).then(() => { CP.planning = false; });
      return true;
    }
    if (S.deep && S.deep.bi === b.i) { if (!CP.deepAt) CP.deepAt = Date.now(); if (Date.now() - CP.deepAt < 45000) { cpSay(`Planning for ${b.n}: a closer look…`); return true; } deepStop('coach plays'); }
    CP.deepAt = 0;
    const sig = b.i + '|' + key, done = CP.setups || (CP.setups = new Map());
    if (setupCan(res, true) && (done.get(sig) || 0) < 2) {
      done.set(sig, (done.get(sig) || 0) + 1);
      cpSay(`Setting the party up for ${b.n}…`); setupParty(res, b.i, { natDone: 'man' }); return true;
    }
    return cpNatures(res, b, here);
  }

  // ---------------- in battle ----------------
  function cpBattle() {
    const B = GL.battle, st = GL.st;
    if (B.trial && !(B.kind === 'wild')) { cpPuzzle(B, st); return; }
    const wild = B.kind === 'wild';
    if (!wild) {
      cpSay(`Battling ${B.t && B.t.b ? B.t.b.n : 'a trainer'}…`);
      if (!GL.pilot) { if (CP.pilots !== B) { CP.pilots = B; CP.starts = 0; } if (++CP.starts > 40) { cpStop('The Coach is stuck in this battle.', null); return; } pilotStart(); return; }
      if (GL.pilot.paused) cpAnswer(GL.textNow);
      return;
    }
    if (GL.pilot) pilotStop(null);
    if (B.foeS == null || !GL.enemy[0]) return;
    const W = cpTurn(B); if (!W) return;
    const call = encounterCall(B.area, B.foeS, B.shiny, B.encOn, B.foePid), take = (call.kind === 'first' || call.kind === 'shiny') && st.balls > 0;
    cpSay(`${take ? 'Catching' : 'Running from'} a wild ${spName(B.foeS)}…`);
    cpPress(W, { kind: take ? 'ball' : 'run' }, sendInPick(B));
  }
  /** What it has pressed in this battle ({ B, id, n }), or null while a press is on its way. */
  function cpTurn(B) {
    const W = CP.wild && CP.wild.B === B ? CP.wild : (CP.wild = { B, id: 0, n: 0 });
    if (W.id) { if (Date.now() - W.at > 40000) W.id = 0; return null; }
    return W;
  }
  /** The next press of a battle it plays without the autopilot: this act at the menu, this Pokémon when one is asked for. */
  function cpPress(W, act, sendIn) {
    const st = GL.st, r = LIVE.pilotRule({ ctl: st.ctl, cb2: st.cb2, text: GL.textNow, still: Date.now() - GL.seenAt, act, wait: false, sendIn });
    if (!r) return;
    if (r.pause) { cpAnswer(r.pause); return; }
    if (!r.goal) return;
    if (++W.n > 120) { cpStop('The Coach is stuck in this battle.', null); return; }
    W.id = CP.pilot = PLAY.pilot(r.goal); W.at = Date.now();
    if (r.goal.kind === 'press') GL.seenAt = Date.now();
  }
  /** The PokéVial puzzle's battle, with the three it lends (CP_PUZZLE). */
  function cpPuzzle(B, st) {
    cpSay('The PokéVial puzzle: Spikes, then Gible, then Fletchling…');
    if (GL.pilot) pilotStop(null);
    const W = cpTurn(B); if (!W) return;
    if (!W.seen) { W.seen = true; CP.tries.set('puzzle', (CP.tries.get('puzzle') || 0) + 1); }
    const Z = CP_PUZZLE, up = x => GL.party.find(g => g && g.s === x.s && g.hp > 0), out = GL.mons[0] && GL.mons[0].s;
    const menu = st.ctl === LIVE.CTL.ACTION || st.ctl === LIVE.CTL.MOVE, gible = up(Z.BARBS);
    let act = null;
    if (out === Z.SPIKES.s) act = (W.spikes || 0) < 1 || !gible ? { kind: 'move', id: Z.SPIKES.id } : { kind: 'switch', pid: gible.pid };
    else if (out === Z.BARBS.s) act = { kind: 'move', id: Z.BARBS.id }; else if (out === Z.LAST.s) act = { kind: 'move', id: Z.LAST.id };
    const n = W.n; cpPress(W, act, up(Z.LAST) || gible || up(Z.SPIKES));
    if (menu && act && act.id === Z.SPIKES.id && W.n > n) W.spikes = (W.spikes || 0) + 1;
  }
  /** A question in battle: no nicknames; a new move by the Coach's advice. */
  function cpAnswer(text) {
    const now = Date.now(), A = CP.answer && CP.answer.text === text ? CP.answer : (CP.answer = { text, from: now, at: 0 });
    if (now - A.at < 900 || now - A.from < 500) return;
    const press = key => { A.at = now; CP.pilot = PLAY.pilot({ kind: 'press', key }); };
    const k = LIVE.learnLine(text), N = GL.learn;
    if (k && (k.kind === 'delete?' || k.kind === 'ask')) {
      const adv = N && !N.done ? N.adv : null;
      if (N && !N.done && !adv && now - A.from < 20000) return;
      const g = N ? GL.party.find(x => x && x.pid === N.pid) : null, slot = adv && adv.learn && g ? g.mv.indexOf(adv.forget) : -1;
      CP.forget = slot >= 0 ? { pid: N.pid, slot } : null;
      press(slot >= 0 ? 'A' : 'B'); return;
    }
    if (k && k.kind === 'which') {
      if (!CP.forget) { press('B'); return; }
      if (GL.st.cb2 === LIVE.CB2.BATTLE) return;
      A.at = now + 8000; CP.pilot = PLAY.pilot(Object.assign({ kind: 'forget' }, CP.forget)); return;
    }
    if (k && k.kind === 'stop?') { press('A'); return; }
    press(/nickname/i.test(text) ? 'B' : 'A');
  }
  // ---------------- the Coach's own runs, to look back at (Past runs on this page: runs.js renderRuns) ----------------
  const CP_ENDS = { misty: ['Beat Misty', 'v-safe'], brock: ['Beat Brock', 'v-safe'], wipe: ['Lost', 'v-lose'], quit: ['Stopped', 'v-risky'] };
  function cpRunsHTML() {
    const H = S.history, n = s => esc((E.sp(s) || {}).n || '?'), won = H.filter(h => h.result === 'brock' || h.result === 'misty' || (h.progress && h.progress.brock)).length;
    const live = S.roster.length && !S.run.cpKept ? `<div class="card"><div class="row"><b class="grow cp-run-t">Run ${S.run.no || 1}</b><span class="verdict v-ok">Going on</span></div>${teamIcons(S.roster)}</div>` : '';
    return `${lrnCardHTML()}<section class="section"><div class="head"><h2>The Coach’s runs</h2><span class="muted small">${H.length ? `${H.length} run${H.length > 1 ? 's' : ''} · ${won} through Brock` : ''}</span></div>
      <p class="small muted" style="margin:0">The runs the Coach played by itself. They’re kept on this page only; your own runs are on your Coach page, untouched.</p>${live}
      ${H.map(h => { const [label, cls] = CP_ENDS[h.result] || ['Ended', 'v-ok'], dead = (h.team || []).filter(m => m.box === 'dead');
    return `<div class="card" data-hist="${esc(h.id)}"><div class="row"><b class="grow cp-run-t">Run ${h.no || '?'}</b><span class="verdict ${cls}">${label}</span></div>
          <div class="small">${fmtDate(h.ended)}${h.starter ? ` · starter ${n(h.starter)}` : ''}${h.mins ? ` · ${h.mins} min` : ''}</div>
          <dl class="kv">${h.endedAt ? `<dt>Lost to</dt><dd>${esc(h.endedAt)}</dd>` : ''}<dt>Catches</dt><dd>${(h.encList || []).map(e => `${esc(e.area)}: ${e.s != null ? n(e.s) : '?'}${e.r === 'caught' ? '' : ' (got away)'}`).join(', ') || 'none'}</dd>
            <dt>Fainted</dt><dd>${dead.length ? dead.map(m => `${n(m.s)}${m.died && m.died.before ? ` (before ${esc(m.died.before)})` : ''}`).join(', ') : 'nobody'}</dd></dl>
          ${teamIcons(h.team || [])}<div class="row"><button class="btn small ghost" data-delhist="${esc(h.id)}">Delete…</button></div></div>`; }).join('') || (live ? '' : '<div class="empty">Nothing yet. Each run the Coach finishes shows up here.</div>')}</section>`;
  }
  cpPaint();
  setInterval(cpPaint, 1000);   // the game can stop or start from the page's other buttons
