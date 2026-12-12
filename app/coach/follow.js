/* Nuzlocke Coach UI (2 of 14): playing along: battles, your team kept up to date from the game.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- PLAY ALONG: the Coach follows the game on the Play screen ----------------
  // The Play screen's game thread reads the game's memory and sends what changed (app/live.js decodes it). Under the game
  // screen the Coach says what matters right now: where you are and whether your encounter there is still open, the fight
  // ahead and your team; for a wild Pokémon, whether it's your encounter (catch it, a dupe, not your first) and which
  // moves can't knock it out; in a trainer battle, the move to make each turn and what their AI will most likely do. Tap
  // it for the details. It keeps your run up to date as you play (team, encounters, faints, wins, badges), each change
  // with an Undo, and asks first when the game's team isn't the run in your Coach.
  let LIVE = null;   // the decoder (live.js), made at boot
  const GL = {
    st: null, party: [], enemy: [], mons: [], box: null, fresh: true,
    area: null, inArea: false,     // the Coach area you're in (inside a house or a gym: the last one you were in)
    battle: null, last: null,      // the battle going on; how the last one ended (shown for a moment)
    lastWild: null, pendingCatch: null, planPick: null,
    notes: [], ask: null,          // what the Coach logged for you (newest first); a question for you
    decided: null,                 // this game: 'follow' (log it into your run), 'no', 'asking', or not yet known
    noFollow: new Set(),           // pids of games you said not to log (this visit)
    ignore: { pid: new Set(), dead: new Set() },   // what you undid, so it isn't logged again this visit
    loanPids: new Set(), loanNoted: false,         // Pokémon a trial lent you (seen this visit); whether the strip said so
    goneAsked: new Set(),                          // run Pokémon missing from the game that the Coach asked about (this visit)
    dock: false, html: '', sheetHtml: '', timer: 0, lastPaint: 0, noteTimer: 0, planTick: 0,   // dock: in portrait, a screen is open in the pad's place
    learn: null,                   // a move the game is offering right now, and the Coach's word on it
    offered: new Map(), grew: new Map(), levels: new Map(),   // per Pokémon: moves the game offered; levels it announced; level and form last seen
    natureTalk: null,              // the Nature Change talking ({ kind: 'offer' | 'pick' | 'done', at })
    textNow: '', ftextNow: '',     // the game's message right now: the battle's, and the overworld's and party menu's
    planWait: { key: '', at: 0, ran: 0 }, tick: 0,           // the next fight's plan, made once your team settles (a 1 s clock)
  };
  const FOLLOW_KEY = 'rrcoach:follow';
  function followPref() { try { return localStorage.getItem(FOLLOW_KEY) !== 'off'; } catch (e) { return true; } }
  function setFollowPref(on) { try { localStorage.setItem(FOLLOW_KEY, on ? 'on' : 'off'); } catch (e) { /* this device only */ } }
  /** Whether the Coach writes what happens in the game into your run right now. */
  function following() { return followPref() && GL.decided === 'follow' && store.ready; }
  const spName = s => (E.sp(s) || {}).n || '?';
  const gameName = g => g.nick || spName(g.s);
  const mapKey = st => (st ? st.g + '.' + st.n : '');
  const hpPctOf = (hp, max) => (max ? Math.round(100 * hp / max) : 0);
  const mvName = id => (E.mv(id) || {}).f || '?';

  /** Everything from the game thread comes in here: the status, your party and boxes, the battle and its text. */
  function onLive(m) {
    if (!LIVE || !m || !D) return;
    if (m.type === 'live-reset' || m.type === 'live-stop') { resetLive(m.type === 'live-stop'); return; }
    const prev = GL.st;
    if (m.st) GL.st = LIVE.decodeStatus(m.st);
    const st = GL.st;
    if (m.party) { GL.partyBefore = GL.partyRaw || null; GL.partyRaw = LIVE.party(new Uint8Array(m.party), st ? st.partyN : 6); GL.party = fieldOrder(GL.partyRaw); }
    if (m.enemy) GL.enemy = LIVE.enemyParty(new Uint8Array(m.enemy));
    // a wild Pokémon's data is often still being written as its battle starts (it reads empty): it is taken when it
    // comes (v54; before, the battle stayed without a foe, so a catch wasn't logged as the area's encounter)
    if (m.enemy && GL.battle && GL.battle.kind === 'wild' && GL.battle.foePid == null) wildFoe(GL.battle);
    if (m.mons) { const b = new Uint8Array(m.mons); GL.mons = [0, 1, 2, 3].map(k => LIVE.battler(b, k)); }
    if (m.bx) GL.bx = LIVE.battleExtras(new Uint8Array(m.bx));
    if (m.box) GL.box = LIVE.boxes(new Uint8Array(m.box));
    if (!st) return;
    let now = false;
    if (st.phase === 'overworld') {
      if (st.area) { if (st.area !== GL.area) { GL.area = st.area; now = true; } GL.inArea = true; } else GL.inArea = false;
    }
    if (m.st && st.balls > 0 && !S.run.balls) noteBalls();
    if (st.phase === 'battle' && !GL.battle) { startBattle(); now = true; }
    if (m.text) {
      const s = GL.textNow = LIVE.text(new Uint8Array(m.text));
      // a new move: the battle's level-ups and the evolution scene write here
      const lk = LIVE.learnLine(s);
      if (lk && onLearnText(lk, 'battle', GL.fresh)) now = true;
      if (GL.battle && st.phase === 'battle') {
        // the first look at a game can hold the last battle's final line; only a turn's prompt is sure to be this battle's
        const k = LIVE.battleLine(s);
        if (k && (!GL.fresh || k.kind === 'prompt') && onBattleText(k)) now = true;
      }
    }
    if (st.phase === 'battle') {   // how long the battle has shown the same thing (the Coach's autopilot waits on it)
      const seen = `${st.ctl}|${st.cb2}|${GL.textNow}`;
      if (seen !== GL.seenKey) { GL.seenKey = seen; GL.seenAt = Date.now(); }
    }
    if (m.ftext) {
      // the overworld's and party menu's message: Rare Candy and TM moves, the Move Relearner, the Nature Change
      const s = GL.ftextNow = LIVE.text(new Uint8Array(m.ftext));
      const lk = LIVE.learnLine(s);
      if (lk && onLearnText(lk, 'menu', GL.fresh)) now = true;
      const nk = GL.fresh ? null : LIVE.natureLine(s), was = GL.natureTalk ? GL.natureTalk.kind : null;
      // "Sure thing!" and "One second…" come between picking a nature and the change: the same talk
      const between = !nk && was === 'pick' && /^(Sure thing!|One second)/.test(s);
      if (!between) { GL.natureTalk = nk ? { kind: nk, at: Date.now(), map: mapKey(st) } : null; if (nk !== was) now = true; }
    }
    // the talk's last line stays in the buffer after it ends: leaving the place (the Pokémon Center) ends it too
    if (GL.natureTalk && st.phase === 'overworld' && mapKey(st) !== GL.natureTalk.map) { GL.natureTalk = null; now = true; }
    // YES to "Delete a move…?" opens the summary screen to pick the move to forget: no new line, but the game's screen changes
    const LN = GL.learn;
    if (LN && !LN.done && LN.stage === 'ask' && LN.cb2 != null && st.cb2 !== LN.cb2 && st.phase !== 'title') { LN.stage = 'forget'; now = true; }
    if (GL.battle && st.phase !== 'battle') { endBattle(); now = true; }
    GL.fresh = false;
    if (m.party || m.box || (m.st && !prev)) syncTeam(!!m.box);
    if (m.party) watchLevels();
    if (!GL.tick) GL.tick = setInterval(liveTick, 1000);   // the game sends nothing while you stand still: the waits run on a clock
    if (m.st && prev && st.badges !== prev.badges) syncBadges();
    if (GL.battle) noteFaints(GL.battle);
    // the advice for a turn stays as it was when the turn's prompt came up: the check compares it with what they did
    if (GL.battle && GL.battle.prompt && !GL.battle.turnLines.length && (m.mons || m.bx || m.enemy || m.party || m.st)) refreshAdvice(false);
    paintSoon(now);
  }
  /** Your party in the order the battle counts it (LIVE.battleOrder): while the battle's party menu is open the game
   *  keeps the party in the menu's order, and the battle's indexes (who is out) don't follow it. */
  function fieldOrder(p) {
    const B = GL.battle, st = GL.st;
    if (!B || !st || st.phase !== 'battle') return p;
    const r = LIVE.battleOrder(p, B.fieldKeys, st.cb2 === LIVE.CB2.PARTY);
    B.fieldKeys = r.keys;
    return r.party;
  }
  function resetLive(stopped) {
    if (GL.battle && GL.battle.check && GL.battle.check.ctl && GL.battle.check.ctl.cancel) GL.battle.check.ctl.cancel();
    Object.assign(GL, { st: null, party: [], partyRaw: null, bx: null, enemy: [], mons: [], box: null, fresh: true, battle: null, last: null, ask: null, decided: null, inArea: false, lastWild: null, pendingCatch: null, pilot: null, seenKey: '', seenAt: 0,
      learn: null, offered: new Map(), grew: new Map(), levels: new Map(), natureTalk: null, textNow: '', ftextNow: '', planPick: null });
    GL.ignore = { pid: new Set(), dead: new Set() };
    GL.loanPids = new Set(); GL.loanNoted = false; GL.goneAsked = new Set();
    if (stopped && GL.tick) { clearInterval(GL.tick); GL.tick = 0; }
    if (!stopped) paintSoon(true);
  }

  // ---------------- battles: who, the verdict, each turn ----------------
  /** The wild Pokémon of a battle that started before its data could be read. */
  function wildFoe(B) {
    const foe = GL.enemy[0]; if (!foe) return;
    Object.assign(B, { foeS: foe.s, foePid: foe.pid, shiny: isShiny(foe) });
    GL.lastWild = { pid: foe.pid, s: foe.s, area: B.area, at: Date.now() };
  }
  function startBattle() {
    const st = GL.st, foe = GL.enemy[0] || null;
    const t = st.trainer ? LIVE.trainerFor(st.opp, GL.enemy) : null;
    GL.last = null;
    if (GL.learn && GL.learn.done) GL.learn = null;
    GL.natureTalk = null;
    GL.battle = {
      kind: st.trainer ? 'trainer' : 'wild', area: st.area || GL.area, t, double: !!st.double,
      started: Date.now(), turn: 0, prompt: null, lines: [], turnLines: [], lastMsg: null, turns: [], checks: [], adv: null, check: null, fainted: new Set(),
      foeS: foe ? foe.s : null, foePid: foe ? foe.pid : null, shiny: foe ? isShiny(foe) : false, encOn: st.trainer ? null : encountersOn(),
      mode: t ? modeOfParty(t.b, GL.enemy) : null, trial: trialBattle(st),
      fieldKeys: GL.party.length ? LIVE.battleOrder(GL.party, null, st.cb2 === LIVE.CB2.PARTY).keys : null,
    };
    if (!st.trainer && foe) GL.lastWild = { pid: foe.pid, s: foe.s, area: GL.battle.area, at: Date.now() };
    const mode = GL.battle.mode;
    if (mode && mode !== modeNow() && !GL.modeAsked && !GL.ask) {
      GL.modeAsked = true;
      const name = x => (x === 'normal' ? 'Normal' : 'Hardcore');
      GL.ask = { kind: 'mode', to: mode, html: `${esc(t.b.n)} has the ${name(mode)} team, so this game is on ${name(mode)}. Your Coach is set to ${name(modeNow())}, which sets boss teams and level caps.`,
        buttons: [['mode', `Switch the Coach to ${name(mode)}`, true], ['dismiss', 'Not now']] };
    }
  }
  /** Your Pokémon that hit 0 HP during the battle (the game can put HP back after a loss, so this is kept as it happens). */
  function noteFaints(B) {
    const st = GL.st; if (!st || st.phase !== 'battle') return;
    for (let k = 0; k < Math.min(st.nb || 2, 4); k += 2) { const bm = GL.mons[k]; if (bm && bm.s && bm.maxHp > 0 && bm.hp === 0 && bm.pid) B.fainted.add(bm.pid); }
    for (const g of GL.party) if (g && g.maxHp > 0 && g.hp === 0 && g.pid) B.fainted.add(g.pid);
  }
  /** Shiny: the game's own test on the personality value and the trainer ID. */
  function isShiny(m) { const p = m.pid >>> 0, o = (m.otid || 0) >>> 0; return (((o >>> 16) ^ (o & 0xFFFF) ^ (p >>> 16) ^ (p & 0xFFFF)) >>> 0) < 8; }
  /** Which difficulty the game's trainer team matches: 'hardcore', 'normal' or null (can't tell). */
  function modeOfParty(b, enemy) {
    const sp = l => (l || []).map(m => m.s).join(','), have = enemy.map(m => m.s).join(',');
    const hc = !!b.party && sp(b.party) === have, nm = !!b.np && sp(b.np) === have;
    return hc && !nm ? 'hardcore' : nm && !hc ? 'normal' : null;
  }
  /** A line of battle text (from live.js battleLine): a new turn's prompt, or a message for the log. True: redraw now. */
  function onBattleText(k) {
    const B = GL.battle;
    if (k.kind === 'prompt') {
      // the same prompt again (back out of the fight menu, or your second Pokémon in a double battle): the same turn
      if (B.prompt && !B.turnLines.length) { B.prompt.who = k.who; return false; }
      closeTurn(B);
      if (GL.learn && GL.learn.done) GL.learn = null;   // the next turn's advice comes first now
      B.turn++;
      B.prompt = { who: k.who, turn: B.turn, at: Date.now() };
      B.adv = null; B.lastMsg = null;
      refreshAdvice(true);
      return true;
    }
    if (B.lastMsg === k.text) return false;   // the same message, redrawn
    B.lastMsg = k.text;
    B.lines.push(k.text); if (B.lines.length > 400) B.lines.shift();
    B.turnLines.push(k.text);
    return false;
  }
  /** HP of everyone (% of max) and who is out, as the saved fight logs keep them. */
  function hpNow() {
    const st = GL.st || {}, idx = st.idx || [];
    const pct = g => (g && g.maxHp > 0 ? Math.round(100 * g.hp / g.maxHp) : 0);
    const slots = GL.party.map((g, i) => (g ? i : -1)).filter(i => i >= 0);
    const hp = { p: slots.map(i => pct(GL.party[i])), a: GL.enemy.map(pct) }, out = { p: [], a: [] };
    for (let k = 0; k < Math.min(st.nb || 2, 4); k++) {
      const bm = GL.mons[k]; if (!bm || !bm.s) continue;
      const side = k % 2 ? 'a' : 'p', ti = side === 'p' ? slots.indexOf(idx[k]) : idx[k];
      if (ti == null || ti < 0 || ti >= hp[side].length) continue;
      out[side].push(ti); hp[side][ti] = pct(bm);
    }
    return { hp, out };
  }
  /** The turn just played: what each side did (from the battle text), against what the Coach expected their AI to do. */
  function closeTurn(B) {
    if (!B.prompt) { B.turnLines = []; return; }
    const lines = B.turnLines.slice(0, 60), adv = B.adv;
    const theirs = lines.map(l => /^The (?:opposing|wild) (.+?) used (.+?)!$/.exec(l)).filter(Boolean).map(x => ({ mon: x[1], move: x[2] }));
    const mine = lines.map(l => /^(?!The (?:opposing|wild) )(.+?) used (.+?)!$/.exec(l)).filter(Boolean).map(x => ({ mon: x[1], move: x[2] }));
    const rec = Object.assign({ t: B.prompt.turn, lines, you: mine.map(x => `${x.mon}: ${x.move}`), foe: theirs.map(x => `${x.mon}: ${x.move}`) }, hpNow());
    if (adv && adv.rec) rec.coach = adv.rec;
    if (adv && adv.predName) {
      rec.pred = [`${adv.predMon}: ${adv.predName}`];
      // the check counts turns where it used a move (a switch shows in the text differently)
      const did = theirs.find(x => x.mon === adv.predMon) || (B.double ? null : theirs[0]);
      if (did && B.kind === 'trainer') {
        const ok = did.move === adv.predName;
        B.checks.push({ turn: B.prompt.turn, mon: did.mon, predicted: adv.predName, actual: did.move, ok, flagged: !ok && ((adv.predAlts || []).some(x => x.name === did.move) || adv.predMaybe === did.move) });
      }
    }
    B.turns.push(rec);
    B.turnLines = [];
  }
  function endBattle() {
    const B = GL.battle, st = GL.st;
    GL.battle = null;
    GL.enemy = [];   // the next battle's foe is read afresh (an old one never stands in for it)
    if (GL.partyRaw) GL.party = GL.partyRaw;   // the party as the game keeps it now (the battle's order no longer counts)
    if (B.check && B.check.ctl && B.check.ctl.cancel) B.check.ctl.cancel();
    if (B.prompt) closeTurn(B);
    const result = st.phase === 'title' ? null : st.result;   // a reset ends a battle with no result
    GL.last = { kind: B.kind, result, t: B.t, foeS: B.foeS, at: Date.now(), checks: B.checks };
    if (!result || !following()) return;
    if (B.kind === 'wild' && result === 'caught') candyAfterCatch(B);   // Rare Candies to the cap (coach/candy.js)
    if (B.kind === 'trainer' && B.t) saveGameFight(B, result);
    const area = B.area, foe = B.foeS;
    // the wild Pokémon: your first encounter in this area, unless the dupes clause lets you skip it
    if (B.kind === 'wild' && area && foe != null) {
      // the Pokémon you just caught joins your team before the battle ends: it isn't a dupe of itself (v54: it was,
      // so a catch was never logged as the area's encounter)
      const call = encounterCall(area, foe, B.shiny, B.encOn, B.foePid);
      if (call.kind === 'noballs') addNote(`Wild ${esc(spName(foe))} on ${esc(area)}: no Poké Balls yet, so it didn’t count.`, null);
      // a shiny is a free catch (the shiny clause): caught or not, the area's encounter stays as it was
      if (call.kind === 'shiny') {
        if (result === 'caught') addNote(`Caught a shiny ${esc(spName(foe))}: the shiny clause keeps your encounter on ${esc(area)} ${call.e ? 'as it was' : 'open'}.`, null);
      } else if (call.kind === 'first') {
        if (result === 'caught') {
          const r = S.roster.find(x => x.pid === B.foePid);
          if (r) logCatch(area, r);
          else GL.pendingCatch = { area, pid: B.foePid, s: foe, at: Date.now() };
        } else if (result !== 'drew') {
          const prev = (S.run.enc || {})[area];
          setEnc(area, { s: foe, r: 'failed' });
          const how = { won: 'it fainted', ran: 'you ran', fled: 'it fled', lost: 'you lost', teleported: 'you teleported away', 'mon-teleported': 'it teleported away' }[result] || 'it got away';
          addNote(`Missed ${esc(spName(foe))} on ${esc(area)} (${how}): that was your encounter there.`, () => setEnc(area, prev || null));
        }
      }
    }
    // a trainer you beat: a boss and its milestone (a badge, the level cap), or a trainer along the way
    if (B.kind === 'trainer' && B.t && result === 'won') {
      const b = B.t.b;
      if (b.route) {
        if (!(S.run.tr || {})[b.id]) { setTrainer(b.id, 'won'); store.saveRun(); addNote(`Beat ${esc(b.cls)} ${esc(b.n)}.`, () => setTrainer(b.id, null)); }
      } else if (!S.run.beaten.includes(b.i)) {
        const g = FLOW && FLOW.groupOf ? FLOW.groupOf(b.i) : null, members = g ? g.members : [b.i];
        const before = S.run.beaten.slice(), route = S.run.route, at = S.run.at, capBefore = capNow();
        if (g) routeWon(g);
        S.run.beaten = [...new Set(S.run.beaten.concat(members))];
        S.run.at = null;
        store.saveRun();
        const capAfter = capNow();
        addNote(`Beat ${esc(b.cls)} ${esc(b.n)}${capAfter !== capBefore ? `: level cap ${capBefore} → <b>${capAfter}</b>` : ''}.`, () => { S.run.beaten = before; S.run.route = route; S.run.at = at; });
      }
    }
    // a trial's battle is fought with what it lent you: losing it costs your run nothing, and nothing of yours fainted
    if (B.trial) { if (result === 'lost') addNote('Trial lost: it was fought with lent Pokémon, so your run goes on. Try it again any time.', null); return; }
    if (result === 'lost') GL.ask = { kind: 'lost', html: `You lost${B.t ? ` to ${esc(B.t.b.n)}` : ''}. In a nuzlocke that ends the run.`, buttons: [['endrun', 'Record the end of this run', true], ['dismiss', 'Not now']] };
    markFainted(B);
  }
  /** Your Pokémon at 0 HP: fainted is gone in a nuzlocke. */
  function markFainted(B) {
    if (!following()) return;
    for (const g of GL.party) {
      if (!g || g.maxHp <= 0 || !(g.hp === 0 || (B && B.fainted && B.fainted.has(g.pid))) || GL.ignore.dead.has(g.pid) || isLoaner(g)) continue;
      const r = S.roster.find(x => x.pid === g.pid);
      if (!r || r.box === 'dead') continue;
      const was = r.box;
      r.box = 'dead';
      r.died = { at: Date.now(), before: B && B.t ? `${B.t.b.cls} ${B.t.b.n}` : (B && B.area) || GL.area || '' };
      if (B && B.kind === 'wild' && B.foeS != null) r.died.cause = `a wild ${spName(B.foeS)}`;
      store.saveMon(r);
      addNote(`${esc(monShort(r))} fainted: marked as dead.`, () => { r.box = was; delete r.died; GL.ignore.dead.add(g.pid); store.saveMon(r); });
    }
  }
  /** What a wild Pokémon means for your run here: 'first' (your encounter: catch it), 'dupe' (the dupes clause lets you
   *  skip it), 'done' (you had your encounter here), 'shiny' (the shiny clause: catch it anyway), 'noballs' (no Poké
   *  Balls yet, so it doesn't count), or 'none' (no area). on: whether encounters counted when the battle began. */
  function encounterCall(area, sid, shiny, on, exceptPid) {
    if (!area) return { kind: 'none' };
    if (!(on != null ? on : encountersOn())) return { kind: 'noballs' };
    const e = (S.run.enc || {})[area];
    if (shiny) return { kind: 'shiny', e };
    if (e) return { kind: 'done', e };
    if (S.run.dupes !== false && ownedFamilies(exceptPid).has(familyOf(sid))) return { kind: 'dupe' };
    return { kind: 'first' };
  }
  /** Encounters count once you have Poké Balls (Oak's, after the parcel): before that nothing can be caught. Once seen
   *  they count for the rest of the run (running out of balls later doesn't stop them). A run from before the bag was
   *  read counts as started once it has a catch or a badge. When the bag can't be read: they count, as before. */
  function encountersOn() {
    if (S.run.balls) return true;
    const n = GL.st ? GL.st.balls : null;
    return n > 0 || hadBalls() || n == null;
  }
  function hadBalls() {
    if (Object.values(S.run.enc || {}).some(e => e && e.r === 'caught')) return true;
    if (S.roster.some(r => r.met && r.met !== 'Starter' && D.areas.some(a => a.n === r.met))) return true;   // a wild catch (gifts say "(gift)")
    return !!(GL.st && (GL.st.badgeList || []).length);
  }
  /** Poké Balls in your bag for the first time this run: encounters count from here on. */
  function noteBalls() {
    if (S.run.balls || !GL.st || !(GL.st.balls > 0) || !following()) return;
    const quiet = hadBalls();
    S.run.balls = Date.now();
    store.saveRun();
    if (!quiet) addNote('You have Poké Balls: your encounters count from here on.', null);
  }
  /** A Pokémon you caught in an area is your encounter there, whatever was logged before it (one met before you had Poké
   *  Balls, say). Undo puts the old entry back and leaves it. */
  function reconcileEnc() {
    // a catch made where no encounter is logged (v53 and before missed them all: see endBattle) is that area's encounter
    for (const r of S.roster.slice().sort((a, b) => (a.ord || 0) - (b.ord || 0))) {
      if (!r.pid || r.shiny || !r.met || (GL.battle && GL.battle.foePid === r.pid) || (GL.pendingCatch && GL.pendingCatch.pid === r.pid) || (S.run.enc || {})[r.met] || (S.run.encKeep || []).includes(r.met) || !D.areas.some(a => a.n === r.met)) continue;
      setEnc(r.met, { s: r.s, r: 'caught', key: r.key });
      addNote(`${esc(r.met)}: your encounter is ${esc(monShort(r))}, which you caught there.`,
        () => { setEnc(r.met, null); S.run.encKeep = (S.run.encKeep || []).concat(r.met); store.saveRun(); });
    }
    for (const [area, e] of Object.entries(S.run.enc || {})) {
      if (!e || e.r !== 'failed' || (S.run.encKeep || []).includes(area)) continue;
      const r = S.roster.find(x => x.met === area && x.pid);
      if (!r) continue;
      setEnc(area, { s: r.s, r: 'caught', key: r.key });
      addNote(`${esc(area)}: your encounter is ${esc(monShort(r))}, which you caught there (the ${esc(e.s != null ? spName(e.s) : 'one')} before it didn’t count).`,
        () => { setEnc(area, e); S.run.encKeep = (S.run.encKeep || []).concat(area); store.saveRun(); });
    }
  }
  function logCatch(area, r) {
    GL.pendingCatch = null;
    const prev = (S.run.enc || {})[area];
    if (prev && prev.r === 'caught') return;
    setEnc(area, { s: r.s, r: 'caught', key: r.key });
    addNote(`Caught ${esc(monShort(r))} on ${esc(area)}: logged as your encounter there.`, () => setEnc(area, prev || null));
  }

  // ---------------- your team, kept up to date from the game ----------------
  /** The trials (Viridian, Cerulean, Celadon, Route 5) lend you their Pokémon for one battle: the game puts them in
   *  your party, keeps yours aside and gives them back after. Each lent Pokémon is known by its set (species, level and
   *  moves, as the trial hands it out); the trial's battle by its trainer. */
  const noLoans = { keys: new Set(), byMap: new Map(), trs: new Set() };
  const loanInfo = () => (LIVE ? LIVE.loans() : noLoans), lentSet = m => !!LIVE && LIVE.lentSet(m);
  /** A Pokémon in the game a trial lent you: its set is one a trial lends, or, while the game's trial flags are up on
   *  the trial's map, it is one of that trial's species (a level gained in its battle doesn't hide it). Once seen it
   *  stays known for this visit. */
  function isLoaner(g) {
    if (!g || !g.pid) return false;
    if (GL.loanPids.has(g.pid)) return true;
    const L = loanInfo(), st = GL.st, f = st && st.trial;
    let hit = lentSet(g);
    if (!hit && f && (f.pick || f.view || f.rent)) {
      const t = L.byMap.get(mapKey(st));
      hit = !!t && (t.kind === 'rental' ? f.rent : f.pick || f.view) && t.rentals.some(x => x.s === g.s);
    }
    if (hit) GL.loanPids.add(g.pid);
    return hit;
  }
  /** A trial's battle: its trainer (only trials use them), or you battle with Pokémon a trial lent you. */
  const trialBattle = st => !!(st && st.trainer && loanInfo().trs.has(st.opp)) || GL.party.some(isLoaner);
  /** Trial Pokémon logged into your run as gifts before the Coach knew they were only lent (they joined while they
   *  were in your party): off the team, in one note with an Undo (Undo keeps them for good). */
  function dropLoaners() {
    if (!store.ready || (store.mode === 'db' && !store.loaded) || S.example || !D) return;
    const keep = new Set(S.run.loanKeep || []);
    const lent = S.roster.filter(r => r.pid && !keep.has(r.pid) && (/ \(gift\)$/.test(r.met || '') || r.met === 'From your game') && lentSet(r));
    if (!lent.length) return;
    S.roster = S.roster.filter(r => !lent.includes(r));   // first: saved on this device, the whole team is written
    for (const r of lent) { GL.loanPids.add(r.pid); store.deleteMon(r.key); }
    addNote(`Took ${listAnd(lent.map(r => esc(monShort(r))))} off your team: a trial only lent ${lent.length > 1 ? 'them' : 'it'}.`, () => {
      for (const r of lent) { GL.loanPids.delete(r.pid); if (!S.roster.includes(r)) S.roster.push(r); store.saveMon(r); }
      S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      S.run.loanKeep = [...new Set((S.run.loanKeep || []).concat(lent.map(r => r.pid)))];
    });
    if (S.screen === 'coach') renderStatus(); else render();
  }
  /** Pokémon in your run that your game has in neither its party nor its PC (logged from another save, or a game started
   *  over): asked once, right after a fresh read of the PC, out in the overworld, never while a trial holds your team
   *  aside. Keep is remembered (one at the Day Care, or traded away, is still yours to keep). */
  function askGone(partyPids, boxPids) {
    const st = GL.st, f = (st && st.trial) || {};
    if (GL.ask || !GL.box || GL.battle || !following() || !st || st.phase !== 'overworld' || f.pick || f.view || f.rent) return;
    if (GL.party.some(g => g && isLoaner(g))) return;
    const have = new Set([...partyPids, ...boxPids]);
    if (!S.roster.some(r => r.pid && have.has(r.pid))) return;   // not your run's game
    const keep = new Set([...(S.run.goneKeep || []), ...(S.run.loanKeep || [])]);
    const gone = S.roster.filter(r => r.pid && r.box !== 'dead' && !have.has(r.pid) && !keep.has(r.pid) && !GL.goneAsked.has(r.pid));
    if (!gone.length) return;
    gone.forEach(r => GL.goneAsked.add(r.pid));
    const many = gone.length > 1, names = listAnd(gone.map(r => `${esc(monShort(r))} (Lv ${r.lv || '?'}${r.met ? ', ' + esc(r.met) : ''})`));
    GL.ask = { kind: 'gone', keys: gone.map(r => r.key),
      html: `${names} ${many ? 'are' : 'is'} in your run but not in your game’s party or PC: from another save, or a game started over? Take ${many ? 'them' : 'it'} off your team?`,
      buttons: [['remove', `Take ${many ? 'them' : 'it'} off`, true], ['keep', 'Keep (Day Care, traded…)']] };
    paintSoon(true);
  }
  /** Off your team, with an Undo. A starter from another save hands "Starter" to your game's own (logged as a gift). */
  function dropGone(rs) {
    if (!rs.length) return;
    S.roster = S.roster.filter(r => !rs.includes(r));
    for (const r of rs) { GL.ignore.pid.add(r.pid); store.deleteMon(r.key); }
    let moved = null;
    const fam = new Set(rs.filter(r => r.met === 'Starter').map(r => familyOf(r.s)));
    if (fam.size && !S.roster.some(r => r.met === 'Starter')) {
      const like = S.roster.filter(r => r.box !== 'dead' && / \(gift\)$/.test(r.met || '') && fam.has(familyOf(r.s)));
      if (like.length === 1) { moved = { r: like[0], met: like[0].met }; like[0].met = 'Starter'; store.saveMon(like[0]); }
    }
    addNote(`Took ${listAnd(rs.map(r => esc(monShort(r))))} off your team${moved ? `; your ${esc(monShort(moved.r))} is your starter` : ''}.`, () => {
      for (const r of rs) { GL.ignore.pid.delete(r.pid); if (!S.roster.includes(r)) S.roster.push(r); store.saveMon(r); }
      if (moved) { moved.r.met = moved.met; store.saveMon(moved.r); }
      S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      S.run.goneKeep = [...new Set((S.run.goneKeep || []).concat(rs.map(r => r.pid)))];
    });
    render();
  }
  /** Should the Coach log this game into your run? Yes when its team is your run's (or your run has no team yet);
   *  when it isn't, it asks first. Waits for your saved run to load. */
  function decideFollow() {
    if (GL.decided || !store.ready) return;
    const mons = GL.party.filter(Boolean).concat(GL.box || []).filter(g => !isLoaner(g));   // what a trial lent says nothing about whose game it is
    if (!mons.length) return;
    if (mons.some(g => GL.noFollow.has(g.pid))) { GL.decided = 'no'; return; }
    if (S.example || !S.roster.length) { GL.decided = 'follow'; return; }
    const pids = new Set(S.roster.map(m => m.pid).filter(Boolean));
    // or one of your run's under a new personality (a Nature Change), by where it was met
    if (mons.some(m => pids.has(m.pid) || S.roster.some(r => r.born && r.box !== 'dead' && LIVE.sameMon(r, m)))) { GL.decided = 'follow'; return; }
    GL.decided = 'asking';
    const like = GL.party.filter(Boolean).filter(g => !isLoaner(g) && claimFor(g)).length;
    const names = alive().slice(0, 4).map(m => esc(monShort(m))).join(', ');
    GL.ask = { kind: 'match', html: `This game isn’t linked to your Coach’s run #${S.run.no || 1}${names ? ` (${names})` : ''}.${like ? ` ${like} of its Pokémon look like yours: logging links them.` : ''} Log this game?`,
      buttons: [['follow', 'Log it in this run', true], ['newrun', 'New run for it'], ['nofollow', 'Just advise']] };
  }
  /** A Pokémon in your run you entered by hand (no link to a game yet) that this one from the game is: same species or
   *  family, the same nickname when both have one. */
  function claimFor(g) {
    const free = S.roster.filter(x => !x.pid && x.box !== 'dead');
    const nick = x => (x.nick || '').toLowerCase(), gn = (g.nick || '').toLowerCase();
    const fits = x => !nick(x) || nick(x) === gn;
    return free.find(x => x.s === g.s && fits(x)) || free.find(x => familyOf(x.s) === familyOf(g.s) && fits(x)) || null;
  }
  /** The stats the game shows (HP, Attack, Defense, Sp. Atk, Sp. Def, Speed), for a Pokémon in your party. */
  const shownStats = g => (g.stats ? [g.maxHp, g.stats.atk, g.stats.def, g.stats.spa, g.stats.spd, g.stats.spe] : null);
  function syncTeam(boxFresh) {
    const st = GL.st;
    if (!st || st.phase === 'title' || st.phase === 'other') return;
    decideFollow();
    if (!following()) return;
    if (S.example) { S.example = false; S.roster = []; }
    dropLoaners();
    // a trial's Pokémon are only lent (the game keeps your team aside meanwhile): they never join your run
    const lent = GL.party.filter(g => g && isLoaner(g));
    if (lent.length && !GL.loanNoted) { GL.loanNoted = true; addNote('Trial Pokémon are only lent, so the Coach leaves them out of your run.', null); }
    const party = GL.party.filter(g => g && !isLoaner(g)), box = (GL.box || []).filter(g => !isLoaner(g));
    if (!party.length && !box.length) return;
    const changed = new Set(), firstEver = !S.roster.length;
    const take = party.map(g => ({ g, where: 'party' })).concat(box.map(g => ({ g, where: 'box' })));
    // a game you played before the Coach followed it: everything comes in at once
    const importing = firstEver && (take.length > 1 || (st.badgeList || []).length > 0);
    const partyPids = new Set(party.map(g => g.pid)), boxPids = new Set(box.map(g => g.pid));
    let added = 0;
    for (const { g, where } of take) {
      if (!g.pid || GL.ignore.pid.has(g.pid)) continue;
      const fields = { s: g.s, lv: g.lv, nat: g.nat, ab: g.ab, it: g.it || null, mv: g.mv.slice(0, 4), nick: g.nick || '', iv: g.iv.slice(), ev: g.ev.slice(), ivGuess: false, born: LIVE.bornOf(g) };
      const stats = shownStats(g);
      let r = S.roster.find(x => x.pid === g.pid);
      if (!r && (r = claimFor(g))) { r.pid = g.pid; changed.add(r); }
      // a Nature Change gives it a new personality: it's still the one you had
      if (!r && !importing && !caughtNow(g) && (r = relinkRerolled(g, partyPids, boxPids))) changed.add(r);
      if (!r) {
        const met = importing ? 'From your game' : metFor(g, firstEver && !added);
        r = Object.assign({ key: 'mon-' + uid(), pid: g.pid, met, ord: Date.now() + added, box: where }, fields);
        if (isShiny(g)) r.shiny = true;   // the shiny clause: never an area's encounter
        if (stats) r.statsAt = { lv: g.lv, s: g.s, st: stats, ivr: g.iv.map(v => [v, v]) };
        S.roster.push(r); changed.add(r); added++;
        if (importing) continue;
        if (met === 'Starter') {
          if (!S.run.starter) S.run.starter = g.s;
          if (!S.run.started) S.run.started = Date.now();
          store.saveRun();
          addNote(`Your starter: ${esc(monShort(r))}. The Coach follows your run from here.`, () => removeMon(r));
        } else if (!(GL.pendingCatch && GL.pendingCatch.pid === g.pid) && !(GL.battle && GL.battle.foePid === g.pid)) {
          addNote(`${esc(monShort(r))} joined your team (${esc(met)}).`, () => removeMon(r));
        }
        if (GL.pendingCatch && GL.pendingCatch.pid === g.pid) logCatch(GL.pendingCatch.area, r);
        if (where === 'party') natureNoteLater(g);
        continue;
      }
      const sig = x => JSON.stringify([x.s, x.lv, x.nat, x.ab, x.it || null, x.mv, x.nick || '', x.box, x.iv || null, x.ev || null, x.born || null]);
      const before = sig(r), evolvedFrom = r.s !== g.s && r.box !== 'dead' ? r.s : null;
      if (r.nat != null && g.nat !== r.nat && r.box !== 'dead' && D.natures[g.nat]) addNote(`${esc(monShort(r))} is ${esc(D.natures[g.nat].n)} now.`, null);
      Object.assign(r, fields);
      if (stats) r.statsAt = { lv: g.lv, s: g.s, st: stats, ivr: g.iv.map(v => [v, v]) };
      if (r.box !== 'dead') r.box = where;
      if (sig(r) !== before) changed.add(r);
      if (evolvedFrom != null) addNote(`${esc(spName(evolvedFrom))} evolved into ${esc(spName(r.s))}!`, null);
    }
    if (importing && added) addNote(`Added your ${added} Pokémon from the game to your run.`, null);
    // copies logged before the Coach knew a Nature Change keeps the Pokémon (once the PC was read: none is still there)
    if (GL.box && !lent.length && !importing) for (const r of mergeRerolled(partyPids, boxPids)) changed.add(r);
    noteBalls();
    reconcileEnc();
    // in the Coach's party but not in the game's: it's in the box now (not while a trial holds your team aside)
    if (!lent.length) for (const r of S.roster) if (r.box === 'party' && !(r.pid && partyPids.has(r.pid))) { r.box = 'box'; changed.add(r); }
    // out of battle, a Pokémon at 0 HP fainted too (poison on the way)
    if (!GL.battle && !lent.length && party.some(g => g.maxHp > 0 && g.hp === 0)) markFainted(null);
    for (const r of changed) if (S.roster.includes(r)) store.saveMon(r);   // not a copy merged away just now
    if (changed.size) { if (S.screen === 'coach') renderStatus(); else render(); }
    if (boxFresh && !lent.length) askGone(partyPids, boxPids);
  }
  /** One the game has just now from a battle: caught, not one of yours with a new personality. */
  const caughtNow = g => !!((GL.battle && GL.battle.foePid === g.pid) || (GL.pendingCatch && GL.pendingCatch.pid === g.pid) || (GL.lastWild && GL.lastWild.pid === g.pid));
  /** Your run's Pokémon the game no longer has: in neither its party nor its PC (before the PC is read: last seen in your
   *  party, which is where the Nature Change takes them from). Not fainted ones, nor ones you said are different. */
  function goneFromGame(partyPids, boxPids) {
    return LIVE.goneFrom(S.roster.filter(x => !GL.ignore.pid.has(x.pid)), partyPids, boxPids, !!GL.box, new Set(S.run.apart || []));
  }
  /** Moves the game's fields of `from` (a Pokémon in the game) onto `keep` (the record you've had longest), and takes the
   *  other copies off your run: their encounters point at `keep`. Returns how to put it all back. */
  function mergeCopies(keep, from, drop) {
    const before = plain(keep), encBefore = Object.assign({}, S.run.enc || {}), gone = drop.slice();
    // the personalities the game no longer has (not the one `from` has now, when it's another record)
    const keys = new Set(gone.map(x => x.key)), oldPids = new Set([keep.pid].concat(gone.map(x => x.pid)).filter(p => p && !(from !== keep && p === from.pid)));
    if (from !== keep) {
      for (const k of ['pid', 's', 'lv', 'nat', 'ab', 'it', 'mv', 'nick', 'iv', 'ev', 'ivGuess', 'statsAt', 'born', 'box', 'died']) if (from[k] !== undefined) keep[k] = plain(from[k]);
      keep.noEvo = !!(keep.noEvo || from.noEvo);
    }
    S.roster = S.roster.filter(x => !keys.has(x.key));
    for (const x of gone) store.deleteMon(x.key);
    let encMoved = false;
    for (const [area, e] of Object.entries(S.run.enc || {})) if (e && keys.has(e.key)) { S.run.enc = Object.assign({}, S.run.enc, { [area]: Object.assign({}, e, { key: keep.key }) }); encMoved = true; }
    const keptBefore = (S.run.goneKeep || []).slice();
    S.run.goneKeep = (S.run.goneKeep || []).filter(p => !oldPids.has(p));
    if (encMoved || S.run.goneKeep.length !== keptBefore.length) store.saveRun();
    return () => {
      for (const k of Object.keys(keep)) if (k !== 'key') delete keep[k];
      Object.assign(keep, before);
      for (const x of gone) if (!S.roster.includes(x)) S.roster.push(x);
      S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      S.run.enc = encBefore; S.run.goneKeep = keptBefore;
      // you said they're different Pokémon: never merged again
      S.run.apart = [...new Set((S.run.apart || []).concat(keep.key, gone.map(x => x.key)))];
      store.saveMon(keep); for (const x of gone) store.saveMon(x);
      render();
    };
  }
  /** A Pokémon in the game with a personality your run doesn't know, that is one of yours the game no longer has (a
   *  Nature Change rolled it a new one): that record, now following the new personality. Copies of it from before (each
   *  change logged it again) go. Null when it isn't one of yours. */
  function relinkRerolled(g, partyPids, boxPids) {
    const gone = goneFromGame(partyPids, boxPids);
    let was = LIVE.rerolledFrom(g, gone);
    if (!was.length) {
      // its party slot a moment ago: the same Pokémon by all a Nature Change leaves alone, under the personality it had
      const raw = GL.partyRaw || [], i = raw.findIndex(x => x && x.pid === g.pid), prev = i >= 0 && GL.partyBefore ? GL.partyBefore[i] : null;
      const r = prev && LIVE.sameAsBefore(prev, g) ? gone.find(x => x.pid === prev.pid) : null;
      if (r) was = [r];
    }
    if (!was.length) return null;
    const keep = was[0], drop = was.slice(1), oldPid = keep.pid;
    const undo = mergeCopies(keep, keep, drop);
    keep.pid = g.pid;
    if (drop.length) addNote(`${esc(monShort(keep))}: ${drop.length + 1} copies in your run were the same Pokémon (each Nature Change gave it a new ID in the game). Merged into one.`, () => { undo(); keep.pid = oldPid; });
    return keep;
  }
  /** Copies already in your run from before the Coach knew a Nature Change keeps the Pokémon: one the game has, logged
   *  as new when its personality changed (a gift where you were, or "From your game"), and the records of it from
   *  before, which the game no longer has. Each is merged into the one you've had longest, with an Undo. */
  function mergeRerolled(partyPids, boxPids) {
    const gone = goneFromGame(partyPids, boxPids), out = new Set(), merged = [], undos = [];
    if (!gone.length) return out;
    const groups = LIVE.copiesToMerge(S.roster, p => partyPids.has(p) || boxPids.has(p), gone, new Set(S.run.apart || []));
    for (const { keep, from, drop } of groups) { undos.push(mergeCopies(keep, from, drop)); out.add(keep); merged.push(keep); }
    if (merged.length) addNote(`Merged the copies of ${listAnd(merged.map(r => `<b>${esc(monShort(r))}</b>`))} into ${merged.length > 1 ? 'one each' : 'one'}: a Nature Change gives a Pokémon a new ID in the game, so the Coach had logged ${merged.length > 1 ? 'them' : 'it'} again as new.`,
      () => undos.reverse().forEach(f => f()));
    return out;
  }
  /** Where a new Pokémon came from: the wild battle it was caught in, your starter, or a gift where you are. */
  function metFor(g, first) {
    if (first) return 'Starter';
    const w = (GL.battle && GL.battle.foePid === g.pid && GL.battle.area) || (GL.pendingCatch && GL.pendingCatch.pid === g.pid && GL.pendingCatch.area) || (GL.lastWild && GL.lastWild.pid === g.pid && GL.lastWild.area);
    return w || `${GL.area || 'Unknown'} (gift)`;
  }
  function removeMon(r) {
    S.roster = S.roster.filter(x => x !== r);
    GL.ignore.pid.add(r.pid);
    store.deleteMon(r.key);
  }
  /** Badges in the game that the run doesn't have yet: those gym leaders are beaten. */
  function syncBadges() {
    if (!following() || !GL.st) return;
    for (const k of GL.st.badgeList) {
      const b = D.bosses.find(x => x.ms === BADGES[k]);
      if (!b || S.run.beaten.includes(b.i)) continue;
      const g = FLOW && FLOW.groupOf ? FLOW.groupOf(b.i) : null, members = g ? g.members : [b.i], before = S.run.beaten.slice();
      S.run.beaten = [...new Set(S.run.beaten.concat(members))];
      store.saveRun();
      addNote(`${esc(BADGES[k])}: ${esc(b.n)} marked as beaten.`, () => { S.run.beaten = before; });
    }
  }
  /** A change the Coach made for you, with an Undo (undo: what reverts it, or null for news). */
  function addNote(html, undo) {
    GL.notes.unshift({ id: uid(), html, undo, at: Date.now() });
    GL.notes = GL.notes.slice(0, 12);
    clearTimeout(GL.noteTimer); GL.noteTimer = setTimeout(() => paintSoon(true), 12500);
    paintSoon(true);
  }
  async function undoNote(id) {
    const n = GL.notes.find(x => x.id === id); if (!n || !n.undo) return;
    n.undo(); n.undo = null; n.html = '<s>' + n.html + '</s> Undone.'; n.at = Date.now();
    await store.saveRun();
    paintSoon(true);
  }
  /** The battle's log, saved like the Coach's own live battles (Past runs lists them): both teams as the game has them,
   *  and each turn's text, HP afterwards, the Coach's pick and what it expected their AI to do. */
  function saveGameFight(B, result) {
    if (S.example || !B.turns.length) return;
    const b = B.t.b, now = Date.now();
    const team = list => list.map(g => ({ name: gameName(g), sp: spName(g.s), lv: g.lv, nat: (D.natures[g.nat] || {}).n || null, ab: g.ab || null,
      it: g.it ? E.itemName(g.it) || null : null, mv: g.mv.map(mvName), hp: g.maxHp, iv: g.iv.slice(), ev: g.ev.slice(), exact: true }));
    const doc = { key: B.started + '-g' + (S.run.no || 0), v: 1, run: S.run.no || null, mode: B.mode || modeNow(), fight: b.n, cls: b.cls || null, bi: b.i, tid: b.id,
      route: !!b.route, cap: capNow(), doubles: !!B.double, wx: (GL.st && GL.st.wx) || null, ai: 7, started: B.started, from: 'game',
      you: team(GL.party.filter(Boolean)), foe: team(GL.enemy), turns: B.turns,
      result: result === 'won' ? 'won' : result === 'lost' ? 'lost' : 'ended', updated: now, ended: now,
      faints: GL.party.filter(g => g && g.maxHp > 0 && g.hp === 0).map(g => ({ name: gameName(g), turn: null, cause: '' })),
      checks: B.checks.map(c => ({ t: c.turn, mon: c.mon, predicted: c.predicted, actual: c.actual, ok: !!c.ok, flagged: !!c.flagged })) };
    S.fightLogs = null;
    store.saveFight(doc);
  }

