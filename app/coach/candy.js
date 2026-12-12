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
  function candyStart(pid, auto) {
    const g = candyMon(pid);
    GL.candyOffer = null;
    if (!g || !PLAY || !PLAY.inGame || GL.battle) return;
    const to = capNow();
    if (g.lv >= to) { addNote(`${esc(gameName(g))} is already at the level cap (${to}).`, null); return; }
    GL.candy = { pid, name: gameName(g), from: g.lv, to, auto: !!auto, busy: null, paused: null, used: 0, speed: PLAY.speed, at: Date.now() };
    if (PLAY.speed < 3) PLAY.setSpeed(3);
    if (!GL.candyTimer) GL.candyTimer = setInterval(() => { if (GL.candy) candyStep(); else { clearInterval(GL.candyTimer); GL.candyTimer = 0; } }, 500);
    candyGo();
  }
  /** One goal for the game thread: candies up to the next stop. */
  function candyGo() {
    const C = GL.candy; if (!C || C.busy) return;
    const g = candyMon(C.pid);
    if (!g) { candyEnd('nomon'); return; }
    const plan = candyPlan(g, C.to);
    const id = PLAY && PLAY.pilot({ kind: 'candy', pid: C.pid, to: plan.to, stopAt: plan.stopAt, evo: !candyEvoRisk(g) });
    if (!id) { candyEnd('gone'); return; }
    C.busy = { id, at: Date.now() };
    paintSoon(true);
  }
  /** Every half second while it runs: after a stop for you, carry on once the question is answered. */
  function candyStep() {
    const C = GL.candy; if (!C || C.busy || !C.paused || document.hidden) return;
    if (GL.battle) { candyEnd('battle'); return; }
    if (Date.now() - C.pausedAt < 1500) return;
    if (GL.learn && !GL.learn.done) return;   // the move prompt is up: yours
    if (C.paused === 'evolving' && GL.st && GL.st.cb2 === CANDY_EVO_CB2) return;
    candyGo();
  }
  /** The game thread's answer (from onPilot): true when it was a candy goal's. */
  function onCandy(m) {
    const C = GL.candy; if (!C || !C.busy || C.busy.id !== m.id) return false;
    C.busy = null;
    C.used += m.used || 0;
    if (m.why === 'replaced') return true;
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
    if (PLAY && PLAY.speed !== C.speed) PLAY.setSpeed(C.speed);
    const g = candyMon(C.pid), lv = g ? g.lv : C.from, nm = esc(C.name), n = C.used;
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
  function candyStop() { if (GL.candy) candyEnd('stop'); }
  /** After each repaint: a catch made while the Coach battled is levelled once you're back on the map. */
  function candyAuto() {
    const O = GL.candyOffer;
    if (!O || !O.auto || GL.candy || GL.battle || !GL.st || GL.st.phase !== 'overworld' || !candyOfferOpen()) return;
    if (!O.mapAt) { O.mapAt = Date.now(); return; }
    if (Date.now() - O.mapAt > 1500) candyStart(O.pid, true);
  }
  /** What the banner over the game says while it runs ('' when it doesn't). */
  function candyBanner() {
    const C = GL.candy; if (!C) return '';
    const g = candyMon(C.pid), lv = g ? g.lv : C.from;
    if (C.paused === 'move') return `⏸ Your call: ${esc(C.name)}’s new move. The Coach carries on after.`;
    if (C.paused === 'evolving') return `⏸ ${esc(C.name)} is evolving, with a new move to choose. The Coach carries on after.`;
    return `Rare Candies: ${esc(C.name)} Lv ${lv} → ${C.to} · Tap to stop`;
  }
