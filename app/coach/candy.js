/* Nuzlocke Coach UI: Rare Candies to the level cap, pressed in the game (Phase 2, v55).
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). */
'use strict';
  // ---------------- Rare Candies up to the level cap ----------------
  // After a catch the Coach can bring the new Pokémon to the level cap with Rare Candies from your bag, anywhere out of
  // battle: the game thread presses the buttons (play-worker.js candyKeys: Start, Bag, Rare Candy, Use, the Pokémon,
  // again) on fast-forward and checks the level after each candy. On your own runs the Now panel offers "Level to cap";
  // a catch made while "Let the Coach battle" was on is levelled by itself. A banner over the game says what it's
  // doing; tapping it, Stop or any button stops it. It stops for you where the game will offer a move with four already
  // known (that choice is yours: the Coach's advice shows) and carries on once you've answered; the game's own level
  // cap ("It won't have an effect…") and an empty bag end it.
  const CANDY_EVO_CB2 = 0x080CE711;   // the evolution scene
  const CANDY_WHY = { stuck: 'a menu’s cursor didn’t move', slow: 'the game took too long', menu: 'the Start menu had no Bag',
    party: 'the party menu wasn’t the Rare Candy’s', nomon: 'that Pokémon isn’t in your party', gone: 'the game isn’t up' };
  /** The level-based evolutions of a species at a level: [species, sure] (sure: a plain "Level N"; the others hang on
   *  something else, a time of day, a stat, a gender). */
  function candyEvos(sp, L) {
    return (D.evo[sp] || []).filter(e => /^Level \d+/.test(String(e[3])) && e[2] <= L).map(e => [e[0], /^Level \d+$/.test(String(e[3]))]);
  }
  /** Where Rare Candies from `g`'s level to `to` have to stop for the player: the first level where the game will offer
   *  a move while four are known (any form it may be by then). { to, stopAt, move } */
  function candyPlan(g, to) {
    let forms = [g.s];
    const known = (g.mv || []).filter(Boolean);
    for (let L = (g.lv || 1) + 1; L <= to; L++) {
      const next = new Set();
      for (const sp of forms) {
        const ev = candyEvos(sp, L);
        if (!ev.some(([, sure]) => sure)) next.add(sp);
        for (const [to2] of ev) next.add(to2);
      }
      forms = [...next];
      const offered = new Set();
      for (const sp of forms) for (const [lv, m] of ((D.learn[sp] || {}).l || [])) if (lv === L && !known.includes(m)) offered.add(m);
      if (known.length + offered.size > 4) return { to: L, stopAt: true, move: [...offered][0] };
      known.push(...offered);
    }
    return { to, stopAt: false, move: null };
  }
  /** Whether an evolution due at `g`'s level would offer a move with four known (A through it would answer it). */
  function candyEvoRisk(g) {
    const known = (g.mv || []).filter(Boolean);
    if (known.length < 4) return false;
    return candyEvos(g.s, g.lv).some(([sp]) => ((D.learn[sp] || {}).l || []).some(([lv, m]) => lv === g.lv && !known.includes(m)));
  }
  const candyMon = pid => GL.party.find(x => x && x.pid === pid) || null;
  /** (v81) The party by personality, as the game has it: also a Pokémon the Coach can't read in full. */
  const lvlIds = () => (Array.isArray(GL.partyPids) && GL.partyPids.length ? GL.partyPids.slice() : GL.party.filter(Boolean).map(g => g.pid));
  /** (v81) A party Pokémon the Coach can't read: its first bytes, so the log says what the game had there. */
  function lvlUnread(pid) {
    const b = GL.partyBytes, i = (GL.partyPids || []).indexOf(pid); if (!b || i < 0) return { pid };
    const o = 100 * i, u16 = k => b[o + k] | b[o + k + 1] << 8;
    return { pid, s: u16(32), mv: [u16(44), u16(46), u16(48), u16(50)], lv: b[o + 84], hp: u16(86), egg: (b[o + 19] >> 2) & 1 };
  }
  /** A Pokémon you just caught: offered "Level to cap" (levelled by itself when the Coach was battling for you). */
  function candyAfterCatch(B) {
    if (!B || B.foePid == null) return;
    GL.candyOffer = { pid: B.foePid, auto: !!(GL.pilot && GL.pilot.B === B), at: Date.now() };
  }
  /** The offer, while it stands: the Pokémon in your party under the cap, on the map, within 10 minutes. */
  function candyOfferOpen() {
    const O = GL.candyOffer; if (!O) return false;
    const g = candyMon(O.pid);
    if (!g || g.lv >= capNow() || Date.now() - O.at > 600000) { GL.candyOffer = null; return false; }
    return true;
  }
  /** opts (v79): moves, the Coach picks each new move itself (the 'forget' goal); lvl, one of "Level up Pokémon?"'s
   *  (its notes are the whole run's, at the end). */
  function candyStart(pid, auto, opts) {
    opts = opts || {};
    const g = candyMon(pid);
    GL.candyOffer = null;
    if (!g || !PLAY || !PLAY.inGame || GL.battle) return;
    const to = capNow();
    if (g.lv >= to && !opts.item) { addNote(`${esc(gameName(g))} is already at the level cap (${to}).`, null); return; }
    GL.candy = { pid, name: gameName(g), from: g.lv, s0: g.s, to, auto: !!auto, busy: null, paused: null, used: 0, speed: PLAY.speed, at: Date.now(),
      moves: !!opts.moves, lvl: !!opts.lvl, setup: !!opts.setup, stay: !!opts.stay, item: opts.item || 0, manual: false, picked: 0 };
    if (PLAY.speed < 3) PLAY.setSpeed(3);
    if (!GL.candyTimer) GL.candyTimer = setInterval(() => { if (GL.candy) candyStep(); else { clearInterval(GL.candyTimer); GL.candyTimer = 0; } }, 150);
    candyGo();
  }
  /** One goal for the game thread: candies up to the next stop. */
  function candyGo() {
    const C = GL.candy; if (!C || C.busy) return;
    const g = candyMon(C.pid);
    if (!g) { candyEnd('nomon'); return; }
    const plan = candyPlan(g, C.to);
    // (v79) the Coach picks the moves: straight to the cap, through every evolution (A never cancels one)
    const goal = C.moves && !C.manual ? { kind: 'candy', pid: C.pid, to: C.to, stopAt: false, evo: true, auto: true }
      : { kind: 'candy', pid: C.pid, to: plan.to, stopAt: plan.stopAt, evo: !candyEvoRisk(g) };
    // (v121) more Pokémon to level after this one: the party menu stays up with the Rare Candy, and this goal starts
    // from it when the last one left it open
    if (C.stay) goal.stay = true;
    if (GL.candyOpen) { if (GL.candyOpen.cur0 != null) goal.cur0 = GL.candyOpen.cur0; GL.candyOpen = null; }
    if (C.item) {   // (v164) an evolution item: once it's another species only the menus are left to close
      if (g.s !== C.s0) { goal.close = true; } else goal.item = C.item;
    }
    const id = PLAY && PLAY.pilot(goal);
    if (!id) { candyEnd('gone'); return; }
    C.busy = { id, at: Date.now() };
    paintSoon(true);
  }
  /** Every half second while it runs: after a stop for you, carry on once the question is answered. */
  function candyStep() {
    const C = GL.candy; if (!C || C.busy || !C.paused || document.hidden) return;
    if (GL.battle) { candyEnd('battle'); return; }
    if (C.paused === 'choose') { candyChoose(C); return; }
    if (C.paused === 'check') { candyCheck(C); return; }
    if (Date.now() - C.pausedAt < 1500) return;
    if (GL.learn && !GL.learn.done) return;   // the move prompt is up: yours
    if (C.paused === 'evolving' && GL.st && GL.st.cb2 === CANDY_EVO_CB2) return;
    candyGo();
  }
  /** The game thread's answer (from onPilot): true when it was a candy goal's. */
  function onCandy(m) {
    const K = GL.candyClosing;
    if (K && K.id === m.id) { GL.candyClosing = null; if (m.why !== 'replaced' && K.then) K.then(m); return true; }
    if (onLvl(m)) return true;
    const C = GL.candy; if (!C || !C.busy || C.busy.id !== m.id) return false;
    const was = C.busy;
    C.busy = null;
    if (m.why === 'replaced') return true;
    if (was.forget) {   // (v79) the move picked on the game's screen
      if (m.ok) { C.paused = 'check'; C.pausedAt = Date.now(); C.pick.moves = Array.isArray(m.moves) ? m.moves.filter(Boolean) : null; paintSoon(true); return true; }
      if (m.why === 'pickodd') { candyManual(C, C.pick && C.pick.id, 'the Coach couldn’t work the screen that picks the move to forget'); return true; }
      candyEnd(m.why || 'odd');
      return true;
    }
    C.used += m.used || 0;
    if (m.open) GL.candyOpen = { at: Date.now(), cur0: m.cur0 != null ? m.cur0 : null };
    if (m.why === 'prompt' && C.moves && !C.manual) { C.paused = 'choose'; C.pausedAt = Date.now(); paintSoon(true); return true; }
    if (m.why === 'prompt' || m.why === 'evolving') { C.paused = m.why === 'evolving' ? 'evolving' : 'move'; C.pausedAt = Date.now(); paintSoon(true); return true; }
    C.paused = null;
    candyEnd(m.why || (m.ok ? 'done' : 'odd'));
    return true;
  }
  /** It's over: the speed as it was, and a note of how it went. */
  function candyEnd(why) {
    const C = GL.candy; if (!C) return;
    GL.candy = null;
    if (C.busy && PLAY) PLAY.pilot(null);
    if (C.lvl) { lvlAfterCandy(C, why); paintSoon(true); return; }   // (v79) "Level up Pokémon?" says how it all went
    if (C.setup) { setupLvlAfter(C, why); paintSoon(true); return; }   // (v119) the party set-up's: it says how it all went
    if (PLAY && PLAY.speed !== C.speed) PLAY.setSpeed(C.speed);
    const g = candyMon(C.pid), lv = g ? g.lv : C.from, nm = esc(C.name), n = C.used;
    if (C.item) { addNote(g && g.s !== C.s0 ? `${nm} evolved into ${esc(spName(g.s))} (${esc(E.itemName(C.item))}).` : `The ${esc(E.itemName(C.item))} didn’t evolve ${nm}.`, null); paintSoon(true); return; }
    const used = n ? ` (${n} Rare Cand${n === 1 ? 'y' : 'ies'})` : '';
    const say = {
      done: `${nm} is Lv ${lv} now${used}.`,
      cap: `The game’s level cap stops ${nm} at Lv ${lv}${used}.`,
      nocandy: `Out of Rare Candies: ${nm} is Lv ${lv}${used}. With the Woyaopp code on, the youngster in Viridian City sells them.`,
      busy: 'The game was busy (someone talking, a scene), so no Rare Candies were used. Try again on the map.',
      battle: `A battle started, so the Rare Candies stopped: ${nm} is Lv ${lv}${used}.`,
      you: `You pressed a button, so the Coach stopped: ${nm} is Lv ${lv}${used}.`,
      stop: `Stopped: ${nm} is Lv ${lv}${used}.`,
    }[why];
    addNote(say || `The Coach stopped giving Rare Candies: ${CANDY_WHY[why] || 'the game went a way it didn’t expect'}. ${nm} is Lv ${lv}${used}.`, null);
    paintSoon(true);
  }
  /** (v121) The party menu and the bag that the last Rare Candies left open (C.stay) are closed, then then(m) (the
   *  game thread's answer). false when nothing was open (then runs at once). */
  function candyClose(then) {
    const O = GL.candyOpen; GL.candyOpen = null;
    const id = O && PLAY && PLAY.inGame && !GL.battle ? PLAY.pilot(Object.assign({ kind: 'candy', close: true }, O.cur0 != null ? { cur0: O.cur0 } : null)) : 0;
    if (!id) { if (then) then({ ok: true, why: 'done' }); return false; }
    GL.candyClosing = { id, then: then || null, at: Date.now() };
    return true;
  }
  /** (v121) A close that the game never answered (half a minute) is let go. */
  function candyClosingNow() {
    const K = GL.candyClosing; if (!K) return false;
    if (Date.now() - K.at < 30000) return true;
    GL.candyClosing = null; if (K.then) K.then({ ok: false, why: 'stall' });
    return false;
  }
  function candyStop() { if (GL.candy) candyEnd('stop'); else if (GL.lvl) lvlEnd('stop'); }
  /** After each repaint: a catch made while the Coach battled is levelled once you're back on the map. */
  function candyAuto() {
    const O = GL.candyOffer;
    if (!O || !O.auto || GL.candy || GL.battle || !GL.st || GL.st.phase !== 'overworld' || !candyOfferOpen()) return;
    if (!O.mapAt) { O.mapAt = Date.now(); return; }
    if (Date.now() - O.mapAt > 1500) candyStart(O.pid, true);
  }
  /** What the banner over the game says while it runs ('' when it doesn't). */
  function candyBanner() {
    const C = GL.candy, V = GL.lvl;
    if (!C) return V ? `Levelling your Pokémon to ${V.to}: PC moves · Tap to stop` : '';
    const g = candyMon(C.pid), lv = g ? g.lv : C.from;
    if (C.paused === 'choose' || C.paused === 'check') return `${esc(C.name)}: the Coach is picking its new move · Tap to stop`;
    if (C.paused === 'move') return `⏸ Your call: ${esc(C.name)}’s new move. The Coach carries on after.`;
    if (C.paused === 'evolving') return `⏸ ${esc(C.name)} is evolving, with a new move to choose. The Coach carries on after.`;
    return `${V ? `(${V.n} of ${V.total}) ` : ''}Rare Candies: ${esc(C.name)} Lv ${lv} → ${C.to} · Tap to stop`;
  }


  // ---------------- (v79) new moves picked by the Coach ----------------
  // With C.moves the candy goal answers "Delete a move to make room?" Yes and stops on the screen that picks the move to
  // forget. Here the Coach works out which move the game is offering (the game's own words when the strip caught them,
  // else the one move the Pokémon learns at its new level or on evolving), asks its advice (the same as the strip's: the
  // run's next big fights), and has the game thread pick it: one of the four to forget, or the new move itself to keep
  // the four. Then it checks the moves in the game before it carries on. Anything it can't be sure of is left to you,
  // with the Coach's pick in a note, and that Pokémon's later moves are yours too.
  const MOVE_KEEP = 4;   // the summary screen's row for the new move itself
  async function candyChoose(C) {
    if (C.choosing || Date.now() - C.pausedAt < 400) return;   // the party read after the level-up first (v171: 400 ms is 20 game frames or more even at 1x; it's read every 8)
    C.choosing = true;
    try {
      const g = candyMon(C.pid);
      if (!g || (g.mv || []).filter(Boolean).length < 4) return candyManual(C, null, 'the Coach couldn’t read its moves');
      const was = C.asked && C.asked.at === g.s + ':' + g.lv ? C.asked.ids : [];   // (v144) the strip can still be on the move just answered
      const L = GL.learn && !GL.learn.done && GL.learn.pid === C.pid && !was.includes(GL.learn.id) ? GL.learn : null;
      let id = L ? L.id : null;
      if (id == null) {
        const at = movesAt(g.s, g.lv), evo = g.s !== C.s0 || (C.sSeen != null && C.sSeen !== g.s) ? movesAt(g.s, 0) : [];
        // (v144) the ones it was already asked about at this level are answered; the game goes through the rest in its list's order
        const offered = [...new Set(at.concat(evo))].filter(m => !g.mv.includes(m) && !was.includes(m));
        if (offered.length === 1 || (offered.length && was.length && !evo.length)) id = offered[0];
      }
      C.sSeen = g.s;
      if (id == null) return candyManual(C, null, 'the Coach couldn’t tell which move the game is offering');
      // (v119) levelled for a plan (the party set-up): the plan's moves decide. A move the plan has is learned over the
      // first it doesn't keep; any other is skipped (the set-up's second round teaches the rest from the Move Relearner)
      let adv = C.setup ? setupLvlPick(g, id) : null;
      if (!adv) adv = L && L.adv && !L.adv.err ? L.adv : null;
      if (!adv) { try { adv = await adviceJob('learn', { spec: liveSpec(g), id, from: nextBoss(), opts: { relearner: hasRelearner() } }); } catch (e) { adv = null; } }
      if (GL.candy !== C || C.paused !== 'choose') return;
      if (!adv || adv.err) return candyManual(C, id, 'the Coach’s advice didn’t come');
      const slot = adv.learn ? g.mv.indexOf(adv.forget) : MOVE_KEEP;
      if (slot < 0) return candyManual(C, id, 'the move the Coach would forget isn’t one it knows');
      if (!C.asked || C.asked.at !== g.s + ':' + g.lv) C.asked = { at: g.s + ':' + g.lv, ids: [] };
      C.asked.ids.push(id);
      C.pick = { id, slot, forget: slot < MOVE_KEEP ? g.mv[slot] : null, mvBefore: g.mv.slice(), adv, L, s: g.s, lv: g.lv, at: Date.now() };
      // (v121) the strip's own ending of this move (it may see the game's line first) says it was the Coach's pick
      if (L) { L.auto = true; L.adv = adv; }
      const pid = PLAY && PLAY.pilot({ kind: 'forget', pid: C.pid, slot });
      if (!pid) { candyEnd('gone'); return; }
      C.paused = null; C.busy = { id: pid, at: Date.now(), forget: true };
      paintSoon(true);
    } finally { C.choosing = false; }
  }
  /** It's yours: the screen stays up for you, with the Coach's pick in a note when it has one. */
  function candyManual(C, id, why) {
    if (GL.candy !== C) return;
    C.manual = true; C.paused = 'move'; C.pausedAt = Date.now();
    const P = C.pick && C.pick.id === id ? C.pick : null, nm = esc(C.name);
    const pick = P ? (P.slot < MOVE_KEEP ? ` The Coach’s pick: forget ${esc(mvName(P.forget))} for ${esc(mvName(P.id))}.` : ` The Coach’s pick: keep its four moves (don’t learn ${esc(mvName(P.id))}).`) : '';
    addNote(`Your call on ${nm}’s new move: ${esc(why)}.${pick} Pick it in the game; the Coach carries on after, and leaves ${nm}’s other new moves to you.`, null);
    paintSoon(true);
  }
  /** After the pick: the game's moves as they are now (the game thread's own read, else the party's), checked against
   *  the pick before the candies carry on. A different move gone stops it all. */
  function candyCheck(C) {
    const P = C.pick, g = candyMon(C.pid); if (!P) { C.paused = null; candyGo(); return; }
    if (!g) { candyEnd('nomon'); return; }
    const wait = Date.now() - C.pausedAt;
    const now = P.moves && P.moves.length ? P.moves : wait > 2500 ? (g.mv || []).filter(Boolean) : null;
    if (!now) return;
    const before = P.mvBefore.filter(Boolean), nm = esc(C.name), mn = esc(mvName(P.id));
    const same = a => a.length === before.length && before.every(x => a.includes(x));
    const ok = P.slot < MOVE_KEEP ? now.includes(P.id) && !now.includes(P.forget) && before.filter(x => x !== P.forget).every(x => now.includes(x)) : same(now) && !now.includes(P.id);
    if (!ok) {
      if (P.moves && P.moves.length && wait < 6000) { P.moves = null; return; }   // the party's read next, once it's in
      if (wait < 6000) return;
      const lost = before.filter(x => !now.includes(x));
      addNote(lost.length && !lost.includes(P.forget) ? `${nm} forgot ${listAnd(lost.map(x => esc(mvName(x))))}, not the move the Coach picked, so it stopped. The Move Relearner (party menu) can teach a level-up move back.`
        : `The Coach couldn’t confirm ${nm}’s new move in the game, so it stopped. Look at ${nm}’s moves before you carry on.`, null);
      candyEnd(lost.length ? 'wrongmove' : 'nocheck');
      return;
    }
    C.picked++;
    const did = P.slot < MOVE_KEEP ? 'learned' : 'skipped';
    if (P.L && !P.L.done && GL.learn === P.L) { P.L.forgot = P.forget; P.L.auto = true; endLearn(P.L, did); }
    else if (P.L && P.L.done) { /* (v121) the strip ended it already, with its log line and note: not twice */ }
    else {
      logMoveChoice(P.s, P.lv, P.id, P.mvBefore, P.adv, did, P.forget);
      if (!C.setup) addNote(P.slot < MOVE_KEEP ? `The Coach’s pick: ${nm} learned ${mn} and forgot ${esc(mvName(P.forget))}.` : `The Coach’s pick: ${nm} kept its four moves (not ${mn}).`, null);
    }
    C.pick = null; C.paused = null;
    candyGo();
  }

  // ---------------- (v79) "Level up Pokémon?": everyone to the new level cap ----------------
  // Player's ask (Dec 14): when the level cap goes up, ask "Level up Pokémon?" and, on Yes, level the party and then the PC's
  // Pokémon to the cap with Rare Candies, picking their new moves and letting every evolution happen. The party goes
  // first, one Pokémon at a time (the Rare Candies above, with C.moves). Then the PC, in turns: room is made in the party
  // (the last of your party go into the PC for the turn, never all of them), the turn's PC Pokémon come out, each is
  // levelled, they go back in and your own come back out, in their order. The PC moves are the party set-up's (v73/v74:
  // the game thread checks each one in the game; it never releases anyone), and the Coach checks your party after each
  // move and everyone in your party and boxes at the end. Fainted Pokémon (your run's graveyard), eggs and PC Pokémon
  // your run doesn't know are left as they are. Any surprise stops it, and the note says who is where.
  const LVL_WHY = { pcodd: 'your party didn’t change the way the Coach expected after a PC move', wrongmove: 'a different move was forgotten',
    nocheck: 'it couldn’t confirm a new move', odd: 'the game went a way it didn’t expect', error: 'it hit a snag in its own steps',
    busy: 'the game stayed busy (someone talking, a scene)', stall: 'it stopped hearing back from the game',
    noout: 'the Pokémon it asked the PC for didn’t show up in your party' };
  /** (v80) What each levelling did, step by step, kept with the run (the last 60 lines), so a stop can be looked into later. */
  function lvlNote(ev, more) {
    const L = S.run.lvlLog = Array.isArray(S.run.lvlLog) ? S.run.lvlLog : [];
    L.push(Object.assign({ t: Date.now(), ev }, more || null));
    if (GL.lvl) GL.lvl.lastStep = Date.now();
    if (L.length > 60) L.splice(0, L.length - 60);
  }
  /** (v80) Something in the Coach's own steps threw: it stops, says so, and keeps the message in the log. */
  function lvlFail(e) {
    const msg = String(e && e.message || e).slice(0, 160);
    lvlNote('error', { msg, at: String(e && e.stack || '').split('\n').slice(1, 3).join(' | ').slice(0, 240) });
    if (GL.lvl) { try { lvlEnd('error'); return; } catch (e2) { GL.lvl = null; } }
    S.run.lvlAsked = null; GL.lvlAskHold = Date.now() + 60000;
    store.saveRun();
    addNote(`The Coach couldn’t start levelling your Pokémon (it hit a snag: ${esc(msg)}). It asks again in a minute.`, null);
    flash('The Coach couldn’t start levelling your Pokémon. It asks again in a minute.');
    paintSoon(true);
  }
  /** (v144) The level Rare Candies can reach: your run's cap, or the game's own when it stopped one lower (a badge the
   *  Coach counted that the game doesn't). Forgotten once you've beaten someone else, or the cap changes. */
  const lvlRefKey = () => `${capNow()}:${(S.run.beaten || []).length}`;
  function lvlRefuse(lv) { const R = GL.lvlRefused, key = lvlRefKey(); GL.lvlRefused = { key, lv: R && R.key === key ? Math.max(R.lv, lv) : lv }; }
  function lvlTop() { const cap = capNow(), R = GL.lvlRefused; return R && R.key === lvlRefKey() ? Math.min(cap, R.lv) : cap; }
  /** Who is under the cap: { party, pc, unknown } (unknown: PC Pokémon your run has no record of, left alone). */
  function lvlWho(cap) {
    const rec = pid => S.roster.find(x => x.pid === pid) || null, wait = pid => !!(GL.lvl && GL.lvlHold && GL.lvlHold.has(pid));   // (v164) Coach plays: whoever evolves at another time of day
    const inParty = new Set(GL.party.filter(Boolean).map(g => g.pid));
    const party = GL.party.filter(g => g && !(g.hp === 0) && !(typeof isLoaner === 'function' && isLoaner(g)) && g.lv < cap && !wait(g.pid) && !((rec(g.pid) || {}).box === 'dead'));
    let unknown = 0;
    const pc = (GL.pc || []).filter(g => {
      if (!g.full || !(g.lv < cap) || inParty.has(g.pid) || wait(g.pid)) return false;
      const r = rec(g.pid);
      if (!r) { unknown++; return false; }
      return r.box !== 'dead';
    });
    return { party, pc, unknown };
  }
  /** After each repaint: the question, once for each level cap, when someone is under it and you're on the map. */
  function lvlAsk() {
    if (GL.ask || GL.lvl || GL.candy || GL.setup || GL.setupLvl || GL.battle || !PLAY || !PLAY.inGame || !following() || !GL.st || GL.st.phase !== 'overworld' || !GL.pc) return;
    if ((GL.learn && !GL.learn.done) || S.example || (GL.lvlAskHold && Date.now() < GL.lvlAskHold)) return;
    const to = lvlTop(); if (S.run.lvlAsked === to || S.run.lvlAsked === capNow()) return;
    const who = lvlWho(to), n = who.party.length + who.pc.length;
    if (!n) return;
    if (!GL.lvlAskWait || GL.lvlAskWait.to !== to) { GL.lvlAskWait = { to, at: Date.now() }; return; }
    if (Date.now() - GL.lvlAskWait.at < 3000) return;
    const names = a => listAnd(a.slice(0, 4).map(g => esc(gameName(g))).concat(a.length > 4 ? [`${a.length - 4} more`] : []));
    const bits = [];
    if (who.party.length) bits.push(`${names(who.party)} in your party`);
    if (who.pc.length) bits.push(`${names(who.pc)} in your PC`);
    const last = GL.lvlLast && Date.now() - GL.lvlLast.at < 30 * 60000 ? `Last try stopped: ${esc(GL.lvlLast.why)}. ` : '';
    GL.ask = { kind: 'lvlall', to, html: `${last}The level cap is ${to}. Under it: ${bits.join('; ')}. On Yes the Coach uses your Rare Candies, picks each new move and lets every evolution happen${who.pc.length ? ', bringing the PC’s Pokémon out a few at a time and putting them back' : ''}.`,
      buttons: [['yes', 'Yes', true], ['no', 'Not now']] };
    paintSoon(true);
  }
  /** The answer (coach/draw.js): asked for this cap either way; Yes starts it. */
  function lvlAnswer(ask, v) {
    S.run.lvlAsked = ask.to;
    lvlNote(v === 'yes' ? 'yes' : 'notnow', { to: ask.to });
    store.saveRun();
    if (v === 'yes') { try { lvlStart(); } catch (e) { lvlFail(e); } }
  }
  function lvlStart() {
    // (v80) a Yes that can't start now says so where you'll see it, and the question comes back later
    const cant = (why, msg) => { lvlNote('cant', { why }); S.run.lvlAsked = null; GL.lvlAskHold = Date.now() + 60000; store.saveRun(); addNote(msg, null); flash(msg); paintSoon(true); };
    if (!PLAY || !PLAY.inGame || GL.battle) { cant(GL.battle ? 'battle' : 'nogame', 'The Coach levels your Pokémon on the map, out of battle. It asks again in a minute.'); return; }
    if (GL.candy || GL.setup || GL.lvl) { cant('busy', 'One thing at a time: the Coach is already pressing the game’s buttons. It asks again in a minute.'); return; }
    const to = lvlTop(), who = lvlWho(to), total = who.party.length + who.pc.length;
    lvlNote('start', { to, party: who.party.length, pc: who.pc.length, unknown: who.unknown, inParty: GL.party.filter(Boolean).length });
    if (!total) { addNote(`Everyone is at the level cap (${to}) already.`, null); return; }
    const sp0 = new Map(GL.party.filter(Boolean).concat(GL.pc || []).map(g => [g.pid, g.s]));
    GL.lvl = { to, speed: PLAY.speed, census: GL.pc ? setupCensus() : null, sp0, tried: new Set(), levelled: [], picked: 0, used: 0,
      phase: 'party', turn: null, turns: 0, busy: null, stop: null, n: 0, total, unknown: who.unknown, at: Date.now(), lastStep: Date.now(), skipped: [] };
    if (PLAY.speed < 3) PLAY.setSpeed(3);
    if (!GL.lvlTimer) GL.lvlTimer = setInterval(() => { if (GL.lvl) lvlTick(); else { clearInterval(GL.lvlTimer); GL.lvlTimer = 0; } }, 200);
    paintSoon(true);
    lvlTick();
  }
  /** One Pokémon's Rare Candies are over (candyEnd): on to the next, or it all stops. */
  function lvlAfterCandy(C, why) {
    const V = GL.lvl; if (!V) return;
    V.used += C.used || 0; V.picked += C.picked || 0;
    if (why === 'cap') { const g = candyMon(C.pid); if (g && g.lv < capNow()) lvlRefuse(g.lv); }
    lvlNote('candied', { s: C.s0, why, used: C.used || 0 });
    // (v80) the game was busy (a scene, someone talking: Start did nothing): wait a moment and try that one again
    if (why === 'busy' && !C.used && (V.busyTries || 0) < 6) {
      V.busyTries = (V.busyTries || 0) + 1; V.n--; V.waitUntil = Date.now() + 3000;
      if (V.turn && V.turn.stage === 'level') V.turn.left.unshift(C.pid); else V.tried.delete(C.pid);
      return;
    }
    if (why === 'done' || why === 'cap') { if (!V.levelled.includes(C.pid)) V.levelled.push(C.pid); return; }
    lvlEnd(why);
  }
  /** Each half second: the next step when nothing is running. */
  function lvlTick() { try { lvlTick0(); } catch (e) { lvlFail(e); } }
  function lvlTick0() {
    const V = GL.lvl; if (!V || document.hidden) return;
    // (v81) a PC move the game never answered: stop and say so instead of showing it as still running
    if (V.busy && !GL.candy && Date.now() - (V.lastStep || V.at) > 90000) { lvlEnd('stall'); return; }
    if (V.busy || GL.candy || candyClosingNow()) return;
    if (GL.battle) { lvlEnd('battle'); return; }
    if (V.waitUntil) { if (Date.now() < V.waitUntil) return; V.waitUntil = 0; paintSoon(true); }
    // (v81) nothing has happened for a while and nothing is running: say so and stop, rather than look busy
    if (Date.now() - (V.lastStep || V.at) > 30000) { lvlEnd('stall'); return; }
    const T = V.turn, ids = lvlIds();
    if (T && T.resend) { const r = T.resend; T.resend = null; lvlPilot(r.steps, r.next); return; }   // (v80) after the game was busy
    if (!T) {
      if (V.stop) { lvlEnd(V.stop); return; }
      const who = lvlWho(V.to);
      if (V.phase === 'party') {
        const g = who.party.find(x => !V.tried.has(x.pid));
        if (g) { V.tried.add(g.pid); lvlCandy(g.pid); return; }
        V.phase = 'pc';
      }
      const queue = who.pc.filter(x => !V.tried.has(x.pid));
      if (!queue.length) { lvlEnd('done'); return; }
      // a turn: room in the party (your last ones into the PC for now, at least one stays), then who comes out
      const room = 6 - ids.length, outN = room > 0 ? 0 : Math.min(ids.length - 1, queue.length, 5);
      const temp = ids.slice(ids.length - outN), batch = queue.slice(0, room + outN).map(x => x.pid);
      if (!batch.length) { lvlEnd('full'); return; }
      batch.forEach(pid => V.tried.add(pid));
      V.turn = { order: ids, temp, batch, stage: 'out', left: [], waitAt: 0 };
      lvlPilot(temp.slice().reverse().map(pid => ({ op: 'deposit', pid })).concat(batch.map(pid => ({ op: 'withdraw', pid }))), 'outcheck');
      return;
    }
    if (T.stage === 'outcheck') {
      // (v81) checked by who the game holds (personality), not by who the Coach can read in full: in v80 one Pokémon
      // that came out didn't read, so the check never passed and nothing happened until you pressed Stop
      const here = T.batch.filter(p => ids.includes(p)), still = T.temp.filter(p => ids.includes(p)), wait = Date.now() - T.waitAt;
      const all = here.length === T.batch.length && !still.length;
      if (!all && wait > 2500 && !T.logged) {
        T.logged = true;
        lvlNote('waitout', { missing: T.batch.filter(p => !ids.includes(p)), still, unread: ids.filter(p => !candyMon(p)).map(lvlUnread) });
      }
      if (all || (wait > 8000 && here.length)) {
        if (!all) lvlNote('partial', { here: here.length, of: T.batch.length });
        T.stage = 'level'; T.left = here.slice();
      } else { if (wait > 12000) lvlEnd('noout'); return; }
    }
    if (T.stage === 'level') {
      if (V.stop) T.left = [];
      // (v121) one that came out of the PC late (the party read behind the game) is levelled too before they go back
      if (!T.left.length && !V.stop) {
        const late = T.batch.filter(p => ids.includes(p) && !(T.seen || []).includes(p) && (candyMon(p) || { lv: 0 }).lv < V.to);
        if (late.length) { lvlNote('late', { n: late.length }); T.left = late; }
      }
      const pid = T.left.shift();
      if (pid != null) (T.seen = T.seen || []).push(pid);
      if (pid != null) {
        const g = candyMon(pid);
        if (!g) { lvlNote('skip', lvlUnread(pid)); if (!V.skipped.includes(pid)) V.skipped.push(pid); return; }   // (v81) left as it is
        if (g.lv < V.to) lvlCandy(pid);
        return;
      }
      // everyone who came out goes back (the game thread skips one that's in the PC already), then your own come back
      lvlPilot(T.batch.map(pid => ({ op: 'deposit', pid })).concat(T.temp.map(pid => ({ op: 'withdraw', pid }))), 'backcheck');
      return;
    }
    if (T.stage === 'backcheck') {
      const sameSet = ids.length === T.order.length && T.order.every(p => ids.includes(p));
      if (sameSet && ids.every((p, i) => p === T.order[i])) { V.turn = null; V.turns++; lvlNote('back', { turns: V.turns }); return; }
      if (sameSet && !T.swapped) {   // all back, another order: put it right
        T.swapped = true;
        const cur = ids.slice(), steps = [];
        for (let j = 0; j < cur.length; j++) {
          if (cur[j] === T.order[j]) continue;
          const k = cur.indexOf(T.order[j]);
          steps.push({ op: 'swap', pid: cur[j], with: T.order[j] });
          [cur[j], cur[k]] = [cur[k], cur[j]];
        }
        lvlPilot(steps, 'backcheck');
        return;
      }
      if (Date.now() - T.waitAt > 12000) { lvlNote('backodd', { ids, order: T.order }); V.backing = true; lvlEnd(V.stop || 'pcodd'); }
    }
  }
  function lvlCandy(pid) {
    const V = GL.lvl; V.n++;
    lvlNote('candy', { pid });
    candyStart(pid, true, { moves: true, lvl: true, stay: true });
    if (!GL.candy) lvlEnd('odd');
  }
  /** PC moves for the turn, as the party set-up presses them (play-worker.js setupKeys). */
  function lvlPilot(steps, next) {
    const V = GL.lvl, T = V.turn;
    // (v121) the PC moves start from the map: the party menu left open for the Rare Candies is closed first
    if (GL.candyOpen && steps.length) {
      lvlNote('close', { next });
      candyClose(m => { if (GL.lvl !== V) return; if (m.ok) lvlPilot(steps, next); else lvlEnd(m.why || 'odd'); });
      return;
    }
    T.stage = next; T.waitAt = Date.now();
    if (!steps.length) return;
    const id = PLAY && PLAY.pilot({ kind: 'party', steps });
    lvlNote('pc', { next, steps: steps.map(x => x.op[0]).join(''), id: id || 0 });
    if (!id) { lvlEnd('gone'); return; }
    V.busy = { id, steps, next, at: Date.now() };
    paintSoon(true);
  }
  /** The game thread's answer to a PC move (from onCandy): true when it was ours. */
  function onLvl(m) {
    const V = GL.lvl; if (!V || !V.busy || V.busy.id !== m.id) return false;
    const was = V.busy;
    V.busy = null;
    lvlNote('pcans', { ok: !!m.ok, why: m.why || null, done: m.done || 0 });
    if (m.why === 'replaced') return true;
    // (v80) the game was busy (Start did nothing): the same moves again in a moment (the steps already done are skipped)
    if (m.why === 'busy' && V.turn && (V.busyTries || 0) < 6) {
      V.busyTries = (V.busyTries || 0) + 1; V.waitUntil = Date.now() + 3000;
      V.turn.resend = { steps: was.steps, next: was.next };
      paintSoon(true);
      return true;
    }
    if (!m.ok || (m.why && m.why !== 'done')) { lvlEnd(m.why || 'odd'); return true; }
    if (V.turn) V.turn.waitAt = Date.now();
    V.busyTries = 0;
    return true;
  }
  /** It's over: the speed as it was, and one note on how it went (who is where, if it stopped halfway through a turn). */
  function lvlEnd(why) {
    const V = GL.lvl; if (!V) return;
    // out of Rare Candies with PC Pokémon out: put them back first, then end
    // (v81) stopped partway through a turn (you pressed Stop, out of Rare Candies, a snag): first everyone goes back
    // where they were, then it ends. Pressing Stop again ends it at once
    const T0 = V.turn;
    if (T0 && !V.backing && ['outcheck', 'level'].includes(T0.stage) && !['battle', 'gone', 'error', 'stall'].includes(why)) {
      V.backing = true; V.stop = why; T0.left = []; T0.stage = 'level'; T0.resend = null; V.waitUntil = 0;
      if (V.busy && PLAY) { PLAY.pilot(null); V.busy = null; }
      if (GL.candy) { const C = GL.candy; C.lvl = false; GL.candy = null; if (C.busy && PLAY) PLAY.pilot(null); }
      lvlNote('putback', { why });
      paintSoon(true);
      return;
    }
    GL.lvl = null;
    lvlNote('end', { why, levelled: V.levelled.length, used: V.used, turns: V.turns });
    if (GL.candyOpen) { if (['you', 'battle', 'gone'].includes(why)) GL.candyOpen = null; else candyClose(null); }   // (v121)
    // (v80) nobody levelled and you didn't stop it: the question comes back in a minute, to try again
    const again = !V.levelled.length && !['you', 'stop', 'done', 'nocandy'].includes(why);
    if (again) { S.run.lvlAsked = null; GL.lvlAskHold = Date.now() + 60000; }
    store.saveRun();
    if (V.busy && PLAY) PLAY.pilot(null);
    if (GL.candy) { const C = GL.candy; C.lvl = false; GL.candy = null; if (C.busy && PLAY) PLAY.pilot(null); }
    if (PLAY && PLAY.speed !== V.speed) PLAY.setSpeed(V.speed);
    const name = pid => { const g = GL.party.find(x => x && x.pid === pid) || (GL.pc || []).find(x => x.pid === pid); const r = S.roster.find(x => x.pid === pid); return esc(g ? gameName(g) : r ? monShort(r) : 'a Pokémon'); };
    const n = V.levelled.length, bits = [];
    const whyTxt = LVL_WHY[why] || SETUP_WHY[why] || CANDY_WHY[why] || ({ battle: 'a battle started', you: 'you pressed a button', stop: 'you stopped it' })[why] || 'the game went a way it didn’t expect';
    const head = why === 'done' ? `Everyone is levelled to the cap (${V.to})`
      : why === 'nocandy' ? 'Out of Rare Candies'
      : `The Coach stopped levelling your Pokémon (${esc(whyTxt)})`;
    // (v80) the reason stays on the next "Level up Pokémon?" question too, since the note fades after a few seconds
    if (why !== 'done') GL.lvlLast = { why: whyTxt, n: V.levelled.length, at: Date.now() };
    bits.push(`${head}: ${n} Pokémon levelled${V.used ? ` with ${V.used} Rare Cand${V.used === 1 ? 'y' : 'ies'}` : ''}${V.picked ? `, ${V.picked} new move${V.picked === 1 ? '' : 's'} picked by the Coach` : ''}.`);
    const evolved = [];
    for (const g of GL.party.filter(Boolean).concat(GL.pc || [])) { const s0 = V.sp0.get(g.pid); if (s0 != null && s0 !== g.s && !evolved.some(x => x[0] === g.pid)) evolved.push([g.pid, s0, g.s]); }
    if (evolved.length) bits.push(`Evolved: ${listAnd(evolved.map(([, a, b]) => `${esc(spName(a))} into ${esc(spName(b))}`))}.`);
    if (why === 'nocandy') bits.push('With the Woyaopp code on, the youngster in Viridian City sells them.');
    const T = V.turn;
    if (T && why !== 'done') {
      const ids = GL.party.filter(Boolean).map(g => g.pid);
      const outNow = T.batch.filter(p => ids.includes(p)), inNow = T.temp.filter(p => !ids.includes(p));
      if (outNow.length) bits.push(`Out of your PC right now: ${listAnd(outNow.map(name))}.`);
      if (inNow.length) bits.push(`In your PC for now, from your party: ${listAnd(inNow.map(name))}.`);
    }
    if (V.unknown) bits.push(`${V.unknown} PC Pokémon your run has no record of ${V.unknown === 1 ? 'was' : 'were'} left as ${V.unknown === 1 ? 'it was' : 'they were'}.`);
    if (V.skipped && V.skipped.length) bits.push(`The Coach couldn’t read ${listAnd(V.skipped.map(name))} in your party, so ${V.skipped.length === 1 ? 'it wasn’t' : 'they weren’t'} levelled (only put back).`);
    if (again) bits.push('The Coach asks “Level up Pokémon?” again in a minute.');
    addNote(bits.join(' '), null);
    flash(why === 'done' ? `Everyone is levelled to the cap (${V.to}).` : why === 'nocandy' ? `Out of Rare Candies: ${n} Pokémon levelled.` : `The Coach stopped levelling your Pokémon: ${whyTxt}.${again ? ' It asks again in a minute.' : ''}`);
    if (V.census && (V.turns || T)) setupCensusCheck({ census: V.census }, 0);
    paintSoon(true);
  }
