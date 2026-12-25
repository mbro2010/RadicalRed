/* Nuzlocke Coach UI: the party set up for a fight in the game itself: its order and held items (Phase 2, v56), who
 * comes out of the PC (v57) and the moves the plan has back from the Move Relearner (v98).
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). */
'use strict';
  // ---------------- "Set up my party like this", pressed in the game ----------------
  // With the game up and followed, the boss checklist's "Set up my party like this" has the game thread press the
  // buttons (play-worker.js setupKeys: Start, Pokémon, then Item -> Take / Give and Switch in the party menu) on
  // fast-forward, anywhere out of battle, under the same tap-to-stop banner as the Rare Candies. The steps: first the
  // items of the Pokémon that hand theirs over are taken (so every give comes from the bag), then the plan's Pokémon in
  // the PC come out (Start, Right, PC: Radical Red's PC works anywhere; with a full party the last of the others go in
  // to make room), then each Pokémon gets the item the plan gives it, then the party is put in the plan's order (lead
  // first), then (v98) each move the plan has back from the Move Relearner is taught there (the Pokémon -> Move Relearn
  // in the party menu, over the move the plan drops). The game thread checks each step in the game before the next;
  // (v119) then each TM the plan teaches that's in your TM Case is taught from the bag; once the party is read again
  // the Coach says what's still to do (a nature, a TM you don't have yet, a tutor's move). Without a game up
  // it still only notes the set-up in your run (applyPlanSetup, coach/plan.js).
  const SETUP_WHY = { battle: 'a battle started', busy: 'the game stayed busy for a minute (someone talking, a scene)', nomon: 'a Pokémon of the plan isn’t in your party',
    stuck: 'a menu’s cursor didn’t move', menu: 'a menu wasn’t the one expected', party: 'the party menu was in another mode', slow: 'it took too long',
    gone: 'the game isn’t up', you: 'you pressed a button', stop: 'you stopped it', full: 'your party was full',
    nopc: 'the PC isn’t on the Start menu yet', pcfull: 'every PC box is full',
    relearnodd: 'the Move Relearner’s screen didn’t go the way the Coach expected', pickodd: 'the Coach couldn’t work the screen that picks the move to forget (pick it yourself, or press B)',
    tmodd: 'the TM Case went a way the Coach didn’t expect',
    pcodd: 'the PC showed something the Coach didn’t expect, so it pressed nothing more. Look at the screen before you press anything: if it asks a question, answer No' };
  /** (v74) Who's in your PC: [{ pid, s, it, boxNo, slot }] from the game thread's 'pcb' (all 25 boxes, each Pokémon in
   *  CFRU's packed 58 bytes: personality at 0, species at 0x1C, held item at 0x1E; emu/pc.js). Before v74 the set-up
   *  looked for your PC Pokémon in GL.box, which reads FireRed's 80-byte form and so never found one in Radical Red:
   *  the plan named a PC move, but the button left it out and only did the items and the order. */
  function pcMons(b) {
    const R = self.RRPC || (typeof RRPC !== 'undefined' ? RRPC : null); if (!R) return null;
    const out = [], per = R.PER_BOX * R.MON, u16 = o => b[o] | b[o + 1] << 8;
    for (let bx = 0; bx < R.BOXES; bx++) for (let j = 0; j < R.PER_BOX; j++) {
      const o = bx * per + j * R.MON;
      if (o + R.MON > b.length) return out;
      if (R.slot(b, o) !== 'mon') continue;
      const pid = (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0, it = u16(o + 0x1E);
      // (v75) and the rest of it (level, moves, IVs, where it was met...) for the Coach's team, where it reads
      const full = typeof SR !== 'undefined' && SR && SR.readPacked ? SR.readPacked(b, o) : null;
      out.push(Object.assign(full || {}, { pid, s: u16(o + 0x1C), it: it || 0, boxNo: bx + 1, slot: j, full: !!full }));
    }
    return out;
  }
  /** Your PC as the set-up sees it (null until the game thread has read it, a few seconds after the game starts). */
  const setupPc = () => GL.pc || null;
  /** (v73) Every Pokémon in the party and the boxes, by pid: taken before the set-up and checked after it. */
  const setupCensus = () => new Set(GL.party.filter(Boolean).concat(setupPc() || []).map(g => g.pid));
  /** The game's party: [{ pid, it }] in slot order (eggs left out). */
  const setupParty0 = () => GL.party.filter(Boolean).map(g => ({ pid: g.pid, it: g.it || 0 }));
  /** (v98) The relearns the game said no to this session ("pid:move" -> why), left out of the next set-ups so the
   *  button doesn't try them again and again: no Move Relearn in the menu yet, a move not in its list. */
  const setupNoLearn = () => GL.noLearn || (GL.noLearn = new Map());
  /** The moves a Pokémon knows in the game (its party entry, else its PC one), or null while unknown. */
  const gameMoves = pid => { const g = GL.party.find(x => x && x.pid === pid) || (setupPc() || []).find(x => x.pid === pid); return g && g.mv ? g.mv : null; };
  /** The steps for the game thread: the items of the party's Pokémon that hand theirs over (or hold nothing) taken,
   *  the plan's Pokémon in the PC brought out (v57; to make room, the last of the others go in, never fewer than one
   *  left), then the rest of the takes, the gives, swaps into the plan's order, and (v98) the plan's moves from the Move
   *  Relearner (level-up moves it has passed; not TMs, tutors or moves still to come on the way to the cap). */
  function setupSteps(res) {
    const set = res.setupBy || {}, byKey = new Map(S.roster.map(m => [m.key, m])), pidOf = k => (byKey.get(k) || {}).pid;
    const boxIt = new Map((setupPc() || []).map(g => [g.pid, g.it || 0]));
    let cur = setupParty0();   // the party as the steps leave it: [{ pid, it }]
    const has = pid => cur.some(g => g.pid === pid), itOf = pid => (cur.find(g => g.pid === pid) || {}).it || 0;
    const team = planOrder(res).map(pidOf).filter(pid => pid != null && (has(pid) || boxIt.has(pid)));
    const holdsNone = new Set(planOrder(res).filter(k => set[k] && !set[k].it && (set[k].it || null) !== (set[k].itFrom || null)).map(pidOf));
    const givers = new Set(Object.keys(res.gives || {}).map(pidOf).concat([...holdsNone]).filter(pid => pid != null));
    const steps = [], take = pid => { steps.push({ op: 'take', pid }); cur.find(g => g.pid === pid).it = 0; };
    for (const g of cur) if (givers.has(g.pid) && g.it) take(g.pid);
    const out = team.filter(pid => !has(pid)), spare = cur.filter(g => !team.includes(g.pid)).reverse();
    const dep = spare.slice(0, Math.max(0, cur.length + out.length - 6)), wd = out.slice(0, 6 - cur.length + dep.length);
    // (v98) what a PC Pokémon holds is read every few seconds, so it can be out of date (a run's set-up left a give out
    // because the Coach still saw the item on it): one that comes out gets its take and its give all the same; the
    // game thread skips a step that's already so in the game
    const fromPc = new Set();
    while (wd.length) {
      if (cur.length < 6) { const pid = wd.shift(); steps.push({ op: 'withdraw', pid }); cur.push({ pid, it: boxIt.get(pid) }); fromPc.add(pid); }
      else { const pid = dep.shift().pid; steps.push({ op: 'deposit', pid }); cur = cur.filter(g => g.pid !== pid); }
    }
    for (const g of cur) if (givers.has(g.pid) && (g.it || fromPc.has(g.pid))) take(g.pid);   // what came out of the PC
    // (v125) a Pokémon in your box that hands its item over (Leftovers on a boxed Snorlax): out of the PC, its item
    // taken, back in. With a full party, the last of the party steps into the PC for it and comes back out after.
    // Before v125 its item was never taken, so the give that needed it was skipped.
    for (const pid of givers) {
      if (has(pid) || !boxIt.get(pid)) continue;
      const tmpG = cur.length < 6 ? null : cur[cur.length - 1], tmp = tmpG ? tmpG.pid : null;
      if (tmp != null) { steps.push({ op: 'deposit', pid: tmp }); cur = cur.filter(g => g.pid !== tmp); }
      steps.push({ op: 'withdraw', pid }); cur.push({ pid, it: boxIt.get(pid) });
      take(pid);
      steps.push({ op: 'deposit', pid }); cur = cur.filter(g => g.pid !== pid);
      if (tmp != null) { steps.push({ op: 'withdraw', pid: tmp }); cur.push(tmpG); }
    }
    for (const k of planOrder(res)) {
      const x = set[k], pid = pidOf(k);
      if (x && x.it && has(pid) && (x.it || null) !== (x.itFrom || null) && (fromPc.has(pid) || itOf(pid) !== x.it)) steps.push({ op: 'give', pid, item: x.it });
    }
    const ids = cur.map(g => g.pid), order = team.filter(has), goal = order.concat(ids.filter(p => !order.includes(p)));
    for (let j = 0; j < ids.length; j++) {
      if (ids[j] === goal[j]) continue;
      const k = ids.indexOf(goal[j]);
      steps.push({ op: 'swap', pid: ids[j], with: goal[j] });
      [ids[j], ids[k]] = [ids[k], ids[j]];
    }
    // (v98) each relearned move with the move it replaces (forget) and the plan's four (keep: if it no longer knows
    // `forget`, the game thread replaces the first move it knows that the plan drops)
    if (hasRelearner() !== false) for (const k of planOrder(res)) {
      const x = set[k], pid = pidOf(k);
      if (!x || !x.mv || !has(pid)) continue;
      const gm = gameMoves(pid) || [];
      for (const t of x.teach || []) {
        if (t.lv == null || t.tm != null || t.tutor || t.up || gm.includes(t.id) || setupNoLearn().has(pid + ':' + t.id)) continue;
        steps.push({ op: 'relearn', pid, move: t.id, forget: t.forget != null ? t.forget : null, keep: x.mv.slice() });
      }
    }
    // (v119) each TM the plan teaches that's in your TM Case, from the bag (Radical Red's TMs are reusable), last
    for (const k of planOrder(res)) {
      const x = set[k], pid = pidOf(k);
      if (!x || !x.mv || !has(pid)) continue;
      const gm = gameMoves(pid) || [];
      for (const t of x.teach || []) {
        if (t.tm == null || gm.includes(t.id) || !tmInCase(t.tm) || setupNoLearn().has(pid + ':' + t.id)) continue;
        const item = tmItem(t.tm); if (item == null) continue;
        steps.push({ op: 'tm', pid, move: t.id, item, forget: t.forget != null ? t.forget : null, keep: x.mv.slice() });
      }
    }
    return steps;
  }
  /** (v119) Whether a TM (its index) is in your TM Case: as the game shows it while it runs, else as your run has it. */
  function tmInCase(t) {
    const c = GL.st && GL.st.tmCase;
    return c && c.size ? c.has(t) : (S.run.tms || []).includes(t);
  }
  /** (v119) The bag's item id of a TM (its index), or null. */
  let TM_ITEMS = null;
  function tmItem(t) {
    if (!TM_ITEMS) { TM_ITEMS = new Map(); for (const id of Object.keys(D.items)) { const k = tmOfItem(+id); if (k != null && !TM_ITEMS.has(k)) TM_ITEMS.set(k, +id); } }
    return TM_ITEMS.has(t) ? TM_ITEMS.get(t) : null;
  }
  // ---------------- (v126) a nature, changed in the game itself ----------------
  const NAT_WHY = { gone: 'the game isn’t up', busy: 'the Coach is pressing the game’s buttons right now', map: 'the game has to be on the map, with no menu open',
    saving: 'the game is saving', nomon: 'the Coach couldn’t find it in your party or PC', kind: 'it’s stored in a way the Coach doesn’t change',
    unown: 'Unown’s letter comes from the same number as its nature', stats: 'its stats in the game didn’t match what the Coach worked out, so it changed nothing',
    odd: 'something about it didn’t add up, so it changed nothing' };
  /** Whether a Pokémon of yours can have its nature changed in the game from here: the game up and followed, and it in
   *  your party or PC. */
  const natInGameOk = m => !!(m && m.pid && (m.box === 'party' || m.box === 'box') && setupInGame() && PLAY.nature);
  /** Its nature changed in the game (a new personality, as the Nature Change man gives it; play-worker.js natureSet),
   *  then in your run: the new personality, so the Coach still knows it, and the nature. Says why when it can't. */
  async function natInGame(m, nat, quiet) {
    if (!natInGameOk(m)) return false;
    const r = await PLAY.nature(m.pid, nat, E.sp(m.s).s);
    if (!r || !r.ok) { if (!quiet) flash(`The Coach couldn’t change ${monShort(m)}’s nature: ${NAT_WHY[(r && r.why) || 'odd'] || NAT_WHY.odd}.`); return false; }
    const old = m.pid;
    if (r.pid && r.pid !== old) {
      m.pid = r.pid;
      for (const g of (GL.party || []).concat(GL.pc || [])) if (g && g.pid === old) { g.pid = r.pid; g.nat = nat; }
      for (const U of [GL.setup, GL.setupLvl, GL.lvl]) if (U && U.census && U.census.has(old)) { U.census.delete(old); U.census.add(r.pid); }
    }
    m.nat = nat;
    if (m.statsAt) m.statsAt = Object.assign({}, m.statsAt, { st: null });
    await store.saveMon(m);
    runLog('nature', { mon: monShort(m), nat: D.natures[nat].n });
    if (!quiet) flash(`${monShort(m)} is ${D.natures[nat].n} now, in your game too.`);
    return true;
  }
  /** The plan's natures for its Pokémon in your party or PC that don't have them yet: [[record, nature]]. */
  function setupNats(res) {
    const set = res.setupBy || {}, byKey = new Map(S.roster.map(m => [m.key, m]));
    return planOrder(res).map(k => [byKey.get(k), set[k]]).filter(([m, x]) => m && x && x.nat != null && m.nat !== x.nat && natInGameOk(m)).map(([m, x]) => [m, x.nat]);
  }
  /** The game is up, followed and on the map: the set-up can be pressed in it. */
  const setupInGame = () => !!(PLAY && PLAY.inGame && following());
  /** The button: in the game when it's up (the PC, order, items, relearned moves and (v119) TMs from your TM Case;
   *  natures and tutors stay on the checklist), else noted in your run as before. */
  function setupParty(res, bi, opt) {
    if (!setupInGame()) return applyPlanSetup(res);
    if (!(opt && opt.retry)) GL.setupLast = null;
    if (GL.battle) { flash('After the battle: the Coach sets your party up once you’re back on the map.'); return Promise.resolve(); }
    if (GL.candy || GL.setup || GL.setupLvl || GL.lvl) { flash('One thing at a time: the Coach is already pressing the game’s buttons.'); return Promise.resolve(); }
    // (v74) a PC move needs your PC read first (every few seconds while the game runs)
    if (!setupPc() && prepItems(res).some(x => !x.ok && x.short && /out of your PC/.test(x.short))) { flash('The Coach is still reading your PC: try again in a few seconds.'); return Promise.resolve(); }
    // (v126) the plan's natures first, written in the game's memory (no buttons pressed); then the steps, from the game
    // as the new natures left it
    const nats = opt && opt.natDone ? [] : setupNats(res);
    if (nats.length) return (async () => {
      const done = [];
      for (const [m, n] of nats) if (await natInGame(m, n, true)) done.push(`${monShort(m)} ${D.natures[n].n}`);
      if (done.length) flash(`Natures changed in your game: ${done.join(', ')}.`);
      if (done.length < nats.length) flash('The Coach couldn’t change every nature: they change on the map, with no menu open. The rest stay on the checklist.');
      return setupParty(res, bi, Object.assign({}, opt || {}, { natDone: true }));
    })();
    const steps = setupSteps(res);
    if (!steps.length) {
      GL.setupLast = null;
      // (v119) nothing to press but some of the six under the cap: straight to the Rare Candies
      if (!(opt && opt.lvlRound) && setupLvlStart({ res, bi, steps: [], speed: PLAY.speed, retry: 0 }, 0, [], [])) return Promise.resolve();
      if (opt && opt.speed != null && PLAY && PLAY.speed !== opt.speed) PLAY.setSpeed(opt.speed);
      setupAfter(res, 0, [], opt && opt.lvlRound ? { steps: [], pre: opt.pre } : null);
      return Promise.resolve();
    }
    GL.setup = { res, bi, steps, speed: opt && opt.speed != null ? opt.speed : PLAY.speed, busy: null, at: Date.now(), census: setupPc() ? setupCensus() : null, retry: (opt && opt.retry) || 0,
      lvlRound: !!(opt && opt.lvlRound), pre: (opt && opt.pre) || null };
    if (PLAY.speed < 3) PLAY.setSpeed(3);
    const id = PLAY.pilot({ kind: 'party', steps });
    if (!id) { setupEnd('gone'); return Promise.resolve(); }
    GL.setup.busy = { id };
    paintSoon(true);
    return Promise.resolve();
  }
  /** The game thread's answer (from onPilot): true when it was the set-up's. */
  function onSetup(m) {
    const U = GL.setup; if (!U || !U.busy || U.busy.id !== m.id) return false;
    U.busy = null;
    if (m.why === 'replaced') return true;
    setupEnd(m.why || (m.ok ? 'done' : 'odd'), m);
    return true;
  }
  /** (v98) Stops that a fresh start from the map gets past (a cursor that didn't move, a menu not the one expected):
   *  the set-up starts once more on its own, its steps worked out again from the game as it is then. */
  const SETUP_AGAIN = new Set(['stuck', 'menu', 'party', 'nomon', 'odd']);
  /** It's over: the speed as it was, what was done, and (once the game's party is read again) what's left. */
  function setupEnd(why, m) {
    const U = GL.setup; if (!U) return;
    GL.setup = null;
    if (U.busy && PLAY) PLAY.pilot(null);
    if (PLAY && PLAY.speed !== U.speed) PLAY.setSpeed(U.speed);
    const done = (m && m.done) || 0, missed = (m && m.missed) || [], nolearn = (m && m.nolearn) || [];
    for (const x of nolearn) setupNoLearn().set(x.pid + ':' + x.move, x.why);
    const b = D.bosses[U.bi], txt = SETUP_WHY[why] || 'the game went a way the Coach didn’t expect';
    // (v98) every set-up goes in the run log, how it ended included, so a stop can be looked into after
    runLog('setup', { f: b ? b.n : null, why, done, of: U.steps.length, ops: U.steps.map(x => x.op[0]).join(''), retry: U.retry || 0, missed: missed.length || undefined, nolearn: nolearn.length ? nolearn.map(x => x.why).join(',') : undefined });
    if (why !== 'done' && SETUP_AGAIN.has(why) && !U.retry) {
      addNote(`The party set-up hit a snag (${esc(txt)}) after ${done} of ${U.steps.length} change${U.steps.length === 1 ? '' : 's'}: it starts again from the map.`, null);
      setTimeout(() => {
        if (GL.setup || GL.candy || GL.lvl || GL.battle || !setupInGame()) { setupAfter(U.res, -1, missed, U, nolearn); return; }
        GL.setupLast = { bi: U.bi, why, txt, done, of: U.steps.length, at: Date.now() };   // shown if the second try stops too
        setupParty(U.res, U.bi, { retry: 1, lvlRound: U.lvlRound, pre: U.pre, speed: U.speed });
      }, 2500);
      paintSoon(true);
      return;
    }
    // (v98) a stop stays on the card (the checklist's warning line, with Carry on) until the next set-up or the fight,
    // not only in a note that fades: "it sometimes just stops"
    GL.setupLast = why === 'done' ? null : { bi: U.bi, why, txt, done, of: U.steps.length, at: Date.now() };
    if (why !== 'done') addNote(`The party set-up stopped (${esc(txt)}) after ${done} of ${U.steps.length} change${U.steps.length === 1 ? '' : 's'}.`, null);
    // (v119) then the plan's Pokémon under the cap get their Rare Candies, and the set-up runs once more for their moves
    if (why === 'done' && !U.lvlRound && setupLvlStart(U, done, missed, nolearn)) { paintSoon(true); return; }
    setTimeout(() => setupAfter(U.res, why === 'done' ? done : -1, missed, U, nolearn), 1500);
    paintSoon(true);
  }
  /** (v98) The last set-up's stop for this fight, while it's worth saying (null once it's done or a fight starts). */
  function setupStopped(bi) {
    const L = GL.setupLast;
    if (!L || GL.setup || GL.battle || (bi != null && L.bi !== bi) || Date.now() - L.at > 10 * 60000) return null;
    return L;
  }
  /** After the game's party is read again: your run takes the game's order, and the Coach says how it went. */
  function setupAfter(res, done, missed, U, nolearn) {
    // (v119) after the Rare Candies, the set-up's second round: the first round's changes and stops count too
    const P = U && U.pre;
    if (P) {
      done = Math.max(0, done) + (P.done || 0); missed = (P.missed || []).concat(missed || []); nolearn = (P.nolearn || []).concat(nolearn || []);
      U = Object.assign({}, U, { steps: (P.steps || []).concat(U.steps || []), census: U.census || P.census || null });
    }
    const ids = setupParty0().map(g => g.pid), base = Math.min(0, ...S.roster.map(x => x.ord || 0)) - ids.length - 1;
    ids.forEach((pid, j) => { const m = S.roster.find(x => x.pid === pid && x.box !== 'dead'); if (m && m.ord !== base + j) { m.ord = base + j; store.saveMon(m); } });
    S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
    const left = prepItems(res).filter(x => !x.ok && !x.info);
    const gone = missed.map(id => esc(E.itemName(id) || 'an item')).filter((x, i, a) => a.indexOf(x) === i);
    // (v119) one short line, and the details one per line behind a tap: the old note was one long paragraph that
    // pushed the plan out of sight (sideways it filled the panel)
    const bits = [];
    let head = done > 0 ? `Party set up in the game: ${done} change${done === 1 ? '' : 's'}.`
      : done === 0 && !(nolearn || []).length ? 'Your party already matches the plan.' : done === 0 ? 'Nothing in the party needed changing.' : 'The party set-up stopped partway.';
    if (gone.length) bits.push(`Not in your bag: ${listAnd(gone)}.`);
    // (v98) the moves taught at the Move Relearner, and the ones it couldn't teach, and why
    const nameOf = pid => { const m = S.roster.find(x => x.pid === pid); return m ? monShort(m) : 'a Pokémon'; };
    const taught = (U ? U.steps : []).filter(x => x.op === 'relearn' && (gameMoves(x.pid) || []).includes(x.move));
    if (taught.length) bits.push(`Taught at the Move Relearner: ${listAnd(taught.map(x => `${esc(nameOf(x.pid))}’s ${esc(mvName(x.move))}`))}.`);
    const tmTaught = (U ? U.steps : []).filter(x => x.op === 'tm' && (gameMoves(x.pid) || []).includes(x.move));
    if (tmTaught.length) bits.push(`Taught from the TM Case: ${listAnd(tmTaught.map(x => `${esc(nameOf(x.pid))}’s ${esc(mvName(x.move))}`))}.`);
    const NOLEARN = { locked: 'there’s no Move Relearn in your party menu until you win his trial in Cerulean', nolist: 'it isn’t in the Move Relearner’s list', nofit: 'the Coach couldn’t tell which move it replaces',
      notm: 'that TM isn’t in your TM Case', tmodd: 'the TM Case went a way the Coach didn’t expect, so teach it yourself' };
    for (const why of Object.keys(NOLEARN)) {
      const xs = (nolearn || []).filter(x => x.why === why);
      if (xs.length) bits.push(`Not taught: ${listAnd(xs.map(x => `${esc(nameOf(x.pid))}’s ${esc(mvName(x.move))}`))} (${NOLEARN[why]}).`);
    }
    // (v73) checked in the game: the plan's Pokémon in the party, and nobody missing from the party and boxes
    const pc = U ? U.steps.filter(x => x.op === 'withdraw' || x.op === 'deposit') : [];
    if (pc.length) {
      const inParty = new Set(setupParty0().map(g => g.pid));
      const outOk = pc.filter(x => x.op === 'withdraw' && inParty.has(x.pid)), inOk = pc.filter(x => x.op === 'deposit' && !inParty.has(x.pid));
      if (outOk.length) bits.push(`Out of the PC: ${listAnd(outOk.map(x => esc(nameOf(x.pid))))}.`);
      if (inOk.length) bits.push(`Into the PC: ${listAnd(inOk.map(x => esc(nameOf(x.pid))))}.`);
      const notOut = pc.filter(x => x.op === 'withdraw' && !inParty.has(x.pid));
      if (notOut.length) bits.push(`Still in the PC: ${listAnd(notOut.map(x => esc(nameOf(x.pid))))}.`);
    }
    if (U && U.census && pc.length) setupCensusCheck(U, 0);
    if (P && P.lines) bits.unshift(...P.lines);
    if (P && P.lvN) head += ` ${P.lvN} levelled to the cap.`;
    for (const x of left) bits.push(`To do: ${x.txt}`);
    if (left.length) head += ` ${left.length} thing${left.length === 1 ? '' : 's'} left for you (ticked off on the plan’s checklist as you do them).`;
    if (done >= 0 || bits.length) addNote(head, null, bits);
    paintSoon(true);
  }
  /** (v73) After PC moves: is everyone still in the party or the boxes? The boxes are read every few seconds, so one
   *  that seems missing is looked for again twice before the Coach says so. */
  function setupCensusCheck(U, tries) {
    if (!setupPc() || !setupInGame()) return;
    // (v145) not while the PC or another screen is still open: the game counts its party on the way out
    if (GL.st && LIVE && GL.st.cb2 !== LIVE.CB2.OVERWORLD) { setTimeout(() => setupCensusCheck(U, tries), 5000); return; }
    const now = setupCensus(), lost = [...U.census].filter(pid => !now.has(pid));
    if (!lost.length) return;
    if (tries < 2) { setTimeout(() => setupCensusCheck(U, tries + 1), 5000); return; }
    const names = lost.map(pid => { const m = S.roster.find(x => x.pid === pid); return esc(m ? monShort(m) : 'a Pokémon'); });
    addNote(`Check your PC now: ${listAnd(names)} ${lost.length === 1 ? 'isn’t' : 'aren’t'} in your party or boxes as the Coach reads them after the set-up.`, null);
    paintSoon(true);
  }
  // ---------------- (v119) the plan's Pokémon levelled to the cap, as part of the set-up ----------------
  // Plans are made for the six as they'll be at the cap (capForm, coach/plan.js: evolved on the way), and the player's
  // rule is a catch goes to the cap at once. So after the set-up's own steps, each of the six in your party under the
  // cap gets Rare Candies up to it (coach/candy.js, evolutions let happen), its new moves picked by the plan (a move the
  // plan has is learned over one it doesn't; any other is skipped), and then the set-up runs once more, so the moves the
  // plan teaches from the Move Relearner and the TM Case are put right on the evolved Pokémon.
  /** The six's personalities in your party under the cap, the plan's levelled ones first. */
  function setupLvlWho(res) {
    const cap = capNow(), byKey = new Map(S.roster.map(m => [m.key, m]));
    return planOrder(res).map(k => byKey.get(k)).filter(m => m && m.pid && m.box !== 'dead').map(m => GL.party.find(g => g && g.pid === m.pid))
      .filter(g => g && g.hp !== 0 && g.lv < cap).map(g => g.pid);
  }
  /** Starts the Rare Candies after the set-up's steps (true), or there's nobody to level (false). */
  function setupLvlStart(U, done, missed, nolearn) {
    if (!U || !U.res || !PLAY || !PLAY.inGame || GL.battle) return false;
    const queue = setupLvlWho(U.res);
    if (!queue.length) return false;
    GL.setupLvl = { res: U.res, bi: U.bi, speed: U.speed, queue, levelled: [], used: 0, sp0: new Map(GL.party.filter(Boolean).map(g => [g.pid, g.s])), done, missed, nolearn, steps: U.steps || [], census: U.census || null, at: Date.now() };
    runLog('setupLvl', { n: queue.length, to: capNow() });
    setTimeout(setupLvlNext, 800);
    return true;
  }
  /** The next one's Rare Candies, or (nobody left) the set-up once more for the moves. */
  function setupLvlNext() {
    const V = GL.setupLvl; if (!V) return;
    if (GL.battle) { setupLvlEnd('battle'); return; }
    const pid = V.queue.shift();
    // (v121) nobody left: the party menu the Rare Candies left open is closed first
    if (pid == null) { if (GL.candyOpen) candyClose(() => { if (GL.setupLvl === V) setupLvlEnd('done'); }); else setupLvlEnd('done'); return; }
    const g = GL.party.find(x => x && x.pid === pid);
    if (!g || g.lv >= capNow()) { setupLvlNext(); return; }
    candyStart(pid, true, { moves: true, setup: true, stay: true });
    if (!GL.candy) setupLvlEnd('odd');
  }
  /** (v119) A move the game offers one being levelled for the plan: { learn, forget } as the advice has it, from the
   *  plan's four (null when the plan has no moves for it: the usual advice then). */
  function setupLvlPick(g, id) {
    const V = GL.setupLvl; if (!V || !g) return null;
    const m = S.roster.find(r => r.pid === g.pid), x = m && (V.res.setupBy || {})[m.key];
    const want = x && x.mv ? x.mv : null; if (!want) return null;
    if (!want.includes(id)) return { learn: false, forget: null, plan: true, why: 'the plan’s moves' };
    const drop = (g.mv || []).find(mv => mv && !want.includes(mv));
    return drop != null ? { learn: true, forget: drop, plan: true, why: 'the plan’s moves' } : { learn: false, forget: null, plan: true, why: 'the plan’s moves' };
  }
  /** One Pokémon's Rare Candies are over (candyEnd): on to the next, or it stops there. */
  function setupLvlAfter(C, why) {
    const V = GL.setupLvl; if (!V) return;
    V.used += C.used || 0;
    if (why === 'done' || why === 'cap') { V.levelled.push(C.pid); setTimeout(setupLvlNext, 600); return; }
    setupLvlEnd(why);
  }
  /** It's over: what was levelled (and evolved) goes in the set-up's note, and the set-up runs once more for the moves. */
  function setupLvlEnd(why) {
    const V = GL.setupLvl; if (!V) return;
    GL.setupLvl = null;
    if (GL.candyOpen) { if (['you', 'battle', 'gone'].includes(why)) GL.candyOpen = null; else candyClose(null); }   // (v121)
    const name = pid => { const g = GL.party.find(x => x && x.pid === pid); const r = S.roster.find(x => x.pid === pid); return esc(g ? gameName(g) : r ? monShort(r) : 'a Pokémon'); };
    const pre = [];
    if (V.levelled.length) pre.push(`Levelled to ${capNow()}: ${listAnd(V.levelled.map(name))}${V.used ? ` (${V.used} Rare Cand${V.used === 1 ? 'y' : 'ies'})` : ''}.`);
    const evolved = GL.party.filter(g => g && V.sp0.has(g.pid) && V.sp0.get(g.pid) !== g.s).map(g => `${esc(spName(V.sp0.get(g.pid)))} into ${esc(spName(g.s))}`);
    if (evolved.length) pre.push(`Evolved: ${listAnd(evolved)}.`);
    if (why === 'nocandy') pre.push('Out of Rare Candies, so not everyone reached the cap. With the Woyaopp code on, the youngster in Viridian City sells them.');
    else if (why !== 'done') pre.push(`The Rare Candies stopped (${esc(CANDY_WHY[why] || ({ battle: 'a battle started', you: 'you pressed a button', stop: 'you stopped it', busy: 'the game was busy' })[why] || 'the game went a way the Coach didn’t expect')}).`);
    runLog('setupLvl', { why, levelled: V.levelled.length, used: V.used });
    const P = { lines: pre, lvN: V.levelled.length, done: V.done, missed: V.missed, nolearn: V.nolearn, steps: V.steps, census: V.census };
    const go = ['done', 'cap', 'nocandy'].includes(why) && !GL.battle && setupInGame();
    if (!go) {
      if (PLAY && PLAY.speed !== V.speed) PLAY.setSpeed(V.speed);
      setupAfter(V.res, 0, [], { steps: [], pre: P }, []);
      return;
    }
    // the moves (the evolved Pokémon's own level-up moves came with the candies): the set-up once more, after a moment
    // for the game's party to be read again
    setTimeout(() => {
      if (GL.setup || GL.candy || GL.candyClosing || GL.battle || !setupInGame()) { if (PLAY && PLAY.speed !== V.speed) PLAY.setSpeed(V.speed); setupAfter(V.res, 0, [], { steps: [], pre: P }, []); return; }
      setupParty(V.res, V.bi, { lvlRound: true, speed: V.speed, pre: P });
    }, 1500);
  }
  function setupStop() { if (GL.setup) setupEnd('stop'); }
  /** What the banner over the game says while it runs ('' when it doesn't). */
  function setupBanner() {
    const U = GL.setup; if (!U) return '';
    return `Setting up your party: ${U.steps.length} change${U.steps.length === 1 ? '' : 's'} · Tap to stop`;
  }

  // ---------------- (v89) the cheat codes, typed for you at the start of a run ----------------
  // Radical Red takes its codes (EZCatch, Woyaopp, SO2Toxic) at a sign in Pallet Town, on the game's own keyboard. Where
  // the game keeps that keyboard isn't known here, so the Coach can't type them from scratch: you type them once while it
  // records your button presses frame by frame (play-worker.js recFrame), and in every run after it presses the same
  // buttons on the same frames (the goal { kind: 'replay' }), from the same spot: standing at the sign, facing it.
  const CODES = 'EZCatch, Woyaopp and SO2Toxic';
  const CODES_WHY = { battle: 'a battle started', you: 'you pressed a button', slow: 'it took too long', gone: 'the game isn’t up' };
  /** A recording worth keeping: [[keys, frames], ...] with some presses, under 10 minutes. */
  function codesOk(runs) {
    if (!Array.isArray(runs) || !runs.length || runs.length > 8000) return false;
    let total = 0, pressed = 0;
    for (const r of runs) {
      if (!Array.isArray(r) || r.length !== 2 || !Number.isInteger(r[0]) || !Number.isInteger(r[1]) || r[0] < 0 || r[0] > 0x3FF || r[1] < 1) return false;
      total += r[1]; if (r[0]) pressed++;
    }
    return pressed >= 3 && total <= 60 * 600;
  }
  /** The step at the start of a run (no badges yet, in Pallet Town) until your codes are in. */
  function codesNext() {
    const C = GL.codes, st = GL.st;
    if (C && C.rec) return { kicker: 'Cheat codes · recording', big: `Type ${CODES} at the sign`, small: 'The Coach is recording your button presses. Tap Done once the last code is in.', tone: 'go',
      extra: `<div class="lc-btns"><button class="btn small primary" data-pc="codes" data-v="done">Done</button><button class="btn small ghost" data-pc="codes" data-v="cancel">Cancel</button></div>` };
    if (C && C.busy) return { kicker: 'Cheat codes', big: 'Typing your codes…', small: 'Press any button to stop.' };
    if (S.run.codesDone || !st || st.phase !== 'overworld' || (st.badges | 0) || !GL.inArea || GL.area !== 'Pallet Town') return null;
    const btn = (v, label, p) => `<button class="btn small${p ? ' primary' : ' ghost'}" data-pc="codes" data-v="${v}">${label}</button>`;
    if (S.run.codesRec) return { kicker: 'Start of your run', big: 'Type your cheat codes', small: `Stand at the code sign in Pallet Town, facing it, and the Coach types ${CODES} the way you did.`,
      extra: `<div class="lc-btns">${btn('type', 'Type my codes', true)}${btn('have', 'They’re in')}${btn('rerecord', 'Record again')}</div>` };
    return { kicker: 'Start of your run', big: 'Enter your cheat codes', small: `At the code sign in Pallet Town: ${CODES}. Stand facing it and tap Record, then type them yourself once: from your next run on, the Coach types them for you.`,
      extra: `<div class="lc-btns">${btn('rec', 'Record', true)}${btn('have', 'They’re in')}</div>` };
  }
  function codesDone(note) {
    S.run.codesDone = true; S.run.care = true;   // SO2Toxic is the care package code
    if (typeof CARE !== 'undefined') CARE = null;
    store.saveRun();
    if (note) addNote(note, null);
    paintSoon(true);
  }
  /** The buttons on the step. */
  function codesClick(v) {
    const st = GL.st;
    if (v === 'have') { codesDone('Cheat codes noted as in: held-item tips include the care package from here.'); return; }
    if (v === 'rec' || v === 'rerecord') {
      if (!PLAY || !PLAY.record(true)) { flash('Start the game first.'); return; }
      GL.codes = { rec: true, map: st ? st.g + '.' + st.n : null, at: Date.now() };
      paintSoon(true); return;
    }
    if (v === 'cancel') { GL.codes = null; if (PLAY) PLAY.record(false); paintSoon(true); return; }
    if (v === 'done') { if (GL.codes) GL.codes.stop = true; if (!PLAY || !PLAY.record(false)) { GL.codes = null; paintSoon(true); } return; }
    if (v === 'type') {
      const R = S.run.codesRec; if (!R || !codesOk(R.runs)) { flash('There’s no recording to type from: tap Record and type them once.'); return; }
      if (R.map && st && R.map !== st.g + '.' + st.n) { flash('Go to the code sign in Pallet Town and stand facing it first.'); return; }
      const speed = PLAY.speed;
      PLAY.setSpeed(3);
      const id = PLAY.pilot({ kind: 'replay', runs: R.runs });
      if (!id) { PLAY.setSpeed(speed); flash('Start the game first.'); return; }
      GL.codes = { busy: { id }, speed };
      paintSoon(true);
    }
  }
  /** The recording, from the game thread (on Done). */
  function onRec(m) {
    const C = GL.codes; GL.codes = null;
    if (!C || !C.stop) { paintSoon(true); return; }   // cancelled
    if (!codesOk(m.runs)) { addNote('Nothing usable was recorded (no presses, or over 10 minutes), so nothing was saved. Tap Record and try again.', null); paintSoon(true); return; }
    S.run.codesRec = { runs: m.runs, map: C.map, at: Date.now() };
    codesDone('Recorded. From your next run on, the Coach types your codes for you at the sign.');
  }
  /** The game thread's answer to typing them (from onPilot): true when it was this. */
  function onCodes(m) {
    const C = GL.codes; if (!C || !C.busy || C.busy.id !== m.id) return false;
    GL.codes = null;
    if (PLAY && PLAY.speed !== C.speed) PLAY.setSpeed(C.speed);
    if (m.why === 'replaced') return true;
    if (m.ok) codesDone(`Typed ${CODES}. Look at the sign’s answers on screen: if one didn’t take, type that one yourself.`);
    else { addNote(`Typing your codes stopped (${esc(CODES_WHY[m.why] || 'the game went a way the Coach didn’t expect')}). Stand at the sign facing it and try again, or type them yourself.`, null); paintSoon(true); }
    return true;
  }
