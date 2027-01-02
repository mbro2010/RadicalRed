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
    st: null, party: [], enemy: [], mons: [], box: null, pc: null, fresh: true,
    area: null, inArea: false,     // the Coach area you're in (inside a house or a gym: the last one you were in)
    battle: null, last: null,      // the battle going on; how the last one ended (shown for a moment)
    lastWild: null, pendingCatch: null, planPick: null,
    notes: [], ask: null,          // what the Coach logged for you (newest first); a question for you
    decided: null,                 // this game: 'follow' (log it into your run), 'no', 'asking', or not yet known
    noFollow: new Set(),           // pids of games you said not to log (this visit)
    ignore: { pid: new Set(), dead: new Set() },   // what you undid, so it isn't logged again this visit
    loanPids: new Set(), partnerPids: new Set(), loanNoted: false,         // Pokémon a trial lent you (seen this visit); whether the strip said so
    goneAsked: new Set(),                          // run Pokémon missing from the game that the Coach asked about (this visit)
    dock: false, html: '', sheetHtml: '', timer: 0, lastPaint: 0, noteTimer: 0, planTick: 0,   // dock: in portrait, a screen is open in the pad's place
    learn: null,                   // a move the game is offering right now, and the Coach's word on it
    offered: new Map(), grew: new Map(), levels: new Map(),   // per Pokémon: moves the game offered; levels it announced; level and form last seen
    natureTalk: null,              // the Nature Change talking ({ kind: 'offer' | 'pick' | 'done', at })
    textNow: '', ftextNow: '',     // the game's message right now: the battle's, and the overworld's and party menu's
    planWait: { key: '', at: 0, ran: 0 }, tick: 0,           // the next fight's plan, made once your team settles (a 1 s clock)
  };
  const FOLLOW_KEY = 'rrcoach:follow';
  function followPref() { if (PLAYS) return true; try { return localStorage.getItem(FOLLOW_KEY) !== 'off'; } catch (e) { return true; } }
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
    if (m.type === 'live-reset' || m.type === 'live-stop') { resetLive(m.type === 'live-stop'); GL.from = m.from ? Object.assign({ till: Date.now() }, m.from) : null; return; }
    if (m.trk) { try { trackIn(m.trk); } catch (e) { /* the recorder's trouble never stops the Coach */ } if (!m.st && !m.party && !m.text && !m.ftext && !m.pcb && !m.box && !m.enemy && !m.mons && !m.bx) return; }
    const prev = GL.st;
    if (m.st) GL.st = LIVE.decodeStatus(m.st);
    const st = GL.st;
    // (v145) the game puts a Pokémon in your party first and counts it later (on leaving the PC): with only the count new,
    // the same bytes are read again. Before, the one just taken out stayed unseen, and a set-up stopped there said
    // "Check your PC now: Furret isn't in your party or boxes" with nothing lost
    if (m.st && !m.party && GL.partyRaw && st.phase === 'overworld' && st.partyN > 0 && st.partyN !== GL.partyRead) m = Object.assign({}, m, { party: GL.partyBytes });
    if (m.party) {
      GL.partyRead = st ? st.partyN : 6;
      GL.partyBefore = GL.partyRaw || null; GL.partyRaw = LIVE.party(new Uint8Array(m.party), st ? st.partyN : 6); GL.party = fieldOrder(GL.partyRaw);
      // (v81) who the game has in the party by personality alone, also one that doesn't read as a full Pokémon
      const pb = GL.partyBytes = new Uint8Array(m.party), pn = Math.max(0, Math.min(6, st ? st.partyN : 6));
      GL.partyPids = []; for (let i = 0; i < pn; i++) { const o = 100 * i, pid = (pb[o] | pb[o + 1] << 8 | pb[o + 2] << 16 | pb[o + 3] << 24) >>> 0; if (pid) GL.partyPids.push(pid); }
    }
    if (m.enemy) GL.enemy = LIVE.enemyParty(new Uint8Array(m.enemy), !!(st && st.trainer && st.double));   // (v64) a partner's Pokemon too
    // a wild Pokémon's data is often still being written as its battle starts (it reads empty): it is taken when it
    // comes (v54; before, the battle stayed without a foe, so a catch wasn't logged as the area's encounter)
    if (m.enemy && GL.battle && GL.battle.kind === 'wild' && GL.battle.foePid == null) wildFoe(GL.battle);
    if (m.mons) { const b = new Uint8Array(m.mons); GL.mons = [0, 1, 2, 3].map(k => LIVE.battler(b, k)); }
    if (m.bx) GL.bx = LIVE.battleExtras(new Uint8Array(m.bx));
    // (v75) the old read took the PC for FireRed's 80-byte form, which Radical Red doesn't use: it found no one, so every
    // Pokémon of yours in a box was asked about as gone. Your boxes now come from the Radical Red read (pcb, all 25)
    if (m.box && !self.RRPC) GL.box = LIVE.boxes(new Uint8Array(m.box));
    if (m.pcb) { GL.pc = pcMons(new Uint8Array(m.pcb)); GL.box = GL.pc.filter(g => g.full); }   // (v74) who's in your PC (coach/setup.js)
    if (!st) return;
    let now = false;
    if (st.phase === 'overworld') {
      if (st.area) { if (st.area !== GL.area) { GL.area = st.area; now = true; } GL.inArea = true; } else GL.inArea = false;
    }
    if (m.st && st.balls > 0 && !S.run.balls) noteBalls();
    // (v86) coach/team.js. (v138) An empty TM Case counts too, once you're in the game (not on the title screen): before, a
    // new run's free TMs along the way counted as yours until the first one was picked up
    if (m.st) tmCaseIn();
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
      const seen = `${st.ctl}|${st.ctl2 || 0}|${st.cb2}|${GL.textNow}`;
      if (seen !== GL.seenKey) { GL.seenKey = seen; GL.seenAt = Date.now(); }
    }
    if (m.ftext) {
      // the overworld's and party menu's message: Rare Candy and TM moves, the Move Relearner, the Nature Change
      const fprev = GL.ftextNow;
      const s = GL.ftextNow = LIVE.text(new Uint8Array(m.ftext));
      if (!GL.fresh && s !== fprev && noteCenter(s)) now = true;   // (v89) Nurse Joy refills the PokéVial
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
    if (m.party || m.box || m.pcb || (m.st && !prev)) syncTeam(!!m.pcb);
    if (m.party) watchLevels();
    if (m.party && !GL.fresh && st.phase === 'overworld' && !GL.battle) { noteHeal(GL.partyBefore, GL.partyRaw); trackHeal(GL.partyBefore, GL.partyRaw); }   // (v89) the PokéVial
    if (!GL.tick) GL.tick = setInterval(liveTick, 1000);   // the game sends nothing while you stand still: the waits run on a clock
    if (m.st && prev && st.badges !== prev.badges) syncBadges();
    if (GL.battle) noteFaints(GL.battle);
    // the advice for a turn stays as it was when the turn's prompt came up: the check compares it with what they did
    if (GL.battle && GL.battle.prompt && !GL.battle.turnLines.length && (m.mons || m.bx || m.enemy || m.party || m.st)) refreshAdvice(false);
    paintSoon(now);
  }
  /** The game's TM Case, into your run (coach/team.js). (v158) Out walking or in a battle of your run's game it's the truth both
   *  ways: a TM your run has and the case doesn't goes (an older save, one ticked by mistake), once it reads the same for two
   *  seconds. Elsewhere (the title screen, a game not logged) TMs are only added, as before. */
  function tmCaseIn() {
    const st = GL.st; if (!st || !st.tmCase || typeof syncTMCase !== 'function') return;
    const sure = following() && (st.phase === 'overworld' || st.phase === 'battle');
    if (!st.tmCase.size && !sure) return;
    const less = sure && (S.run.tms || []).some(t => !st.tmCase.has(t)) ? [...st.tmCase].join('.') : null;
    if (less == null) GL.tmLess = null; else if (!GL.tmLess || GL.tmLess.sig !== less) GL.tmLess = { sig: less, at: Date.now() };
    syncTMCase(st.tmCase, !!GL.tmLess && Date.now() - GL.tmLess.at >= 2000);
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
    Object.assign(GL, { st: null, party: [], partyRaw: null, bx: null, enemy: [], mons: [], box: null, pc: null, fresh: true, battle: null, last: null, ask: null, decided: null, inArea: false, lastWild: null, pendingCatch: null, pilot: null, seenKey: '', seenAt: 0,
      learn: null, offered: new Map(), grew: new Map(), levels: new Map(), natureTalk: null, textNow: '', ftextNow: '', planPick: null, healAt: 0, centerAt: 0, codes: null,
      from: null, olderDone: false, olderWait: false, olderSince: 0, olderSig: '', tmLess: null, boxOwed: false });
    GL.ignore = { pid: new Set(), dead: new Set() };
    GL.loanPids = new Set(); GL.partnerPids = new Set(); GL.loanNoted = false; GL.goneAsked = new Set();
    if (stopped && GL.tick) { clearInterval(GL.tick); GL.tick = 0; }
    if (!stopped) paintSoon(true);
  }

  // ---------------- battles: who, the verdict, each turn ----------------
  /** The wild Pokémon of a battle that started before its data could be read. */
  function wildFoe(B) {
    const foe = GL.enemy[0]; if (!foe || staleFoe(foe)) return;
    Object.assign(B, { foeS: foe.s, foePid: foe.pid, shiny: isShiny(foe) });
    markScripted(B, foe);
    if (B.areaKnown) learnSec(foe, B.area); else { const a = areaBySec(foe); if (a) { B.area = a; mapIsArea(a); } }
    GL.lastWild = { pid: foe.pid, s: foe.s, area: B.area, at: Date.now() };
  }
  /** (v83, Dec 15) The Pokémon Tower's Marowak is a scripted battle (no running, no
   *  Poké Balls) but the Coach read it as a wild one and offered Run or a ball, with no fight plan. Now a Marowak in the
   *  Pokémon Tower, or any battle the game flags as the tower's ghost, is a fight: the Coach plans every turn against the
   *  moves, item and level it reads from the game, and its encounter for the tower stays open. */
  const SCRIPTED_SPECIES = new Set([105, 1039]);   // Marowak, Marowak-Alola
  function scriptedFoe(st, foe, area) {
    if (!foe || st.trainer) return null;
    const tower = /Pok[eé]mon Tower/i.test(area || '');
    if (SCRIPTED_SPECIES.has(foe.s) && (tower || st.ghost)) return 'the tower Marowak';
    return null;
  }
  function markScripted(B, foe) {
    if (!B || B.kind === 'trainer') return;
    const who = scriptedFoe(GL.st || {}, foe, B.area || GL.area);
    if (who) { B.kind = 'scripted'; B.scripted = who; B.encOn = null; }
  }
  /** (Dec 14, v68) The game's foe slot still holding the last battle's Pokémon as a new wild battle starts: one you
   *  caught (it's yours now) or the last wild one. A new wild Pokémon is never either. It's read again when it comes. */
  function staleFoe(foe) {
    if (!foe || !foe.pid) return true;
    if (GL.lastWild && GL.lastWild.pid === foe.pid) return true;
    return S.roster.some(r => r.pid === foe.pid) || GL.party.some(g => g && g.pid === foe.pid);
  }
  /** (v68) A wild battle on a map the data doesn't list, named by its map section: that map is this area from now on. */
  function mapIsArea(area) {
    const st = GL.st;
    if (st && st.g != null && LIVE.learnMap && LIVE.learnMap(st.g, st.n, area) && st.phase === 'overworld') { st.area = area; GL.area = area; GL.inArea = true; }
  }
  // (Dec 14, v68) The game's map sections for Kanto (FireRed's numbering, which Radical Red keeps: your catches' own
  // met places match it). Every map of a route has its route's section, so this names Route 2's, Route 4's and
  // Diglett's Cave's other maps from the first battle there. Before v68 the Coach only knew a section once it had seen
  // it on a map it lists, so early in a run a catch on another map went to the last area you were in.
  const KANTO_SEC = (() => {
    const t = { 0x58: 'Pallet Town', 0x59: 'Viridian City', 0x5A: 'Pewter City', 0x5B: 'Cerulean City', 0x5C: 'Lavender Town', 0x5D: 'Vermilion City',
      0x5E: 'Celadon City', 0x5F: 'Fuchsia City', 0x60: 'Cinnabar Island', 0x61: 'Indigo Plateau', 0x62: 'Saffron City', 0x63: 'Route 4', 0x64: 'Route 10',
      0x7E: 'Viridian Forest', 0x7F: 'Mt. Moon', 0x80: 'S.S. Anne', 0x81: 'Underground Path', 0x82: 'Underground Path', 0x83: "Diglett's Cave",
      0x84: 'Victory Road', 0x85: 'Rocket Hideout', 0x86: 'Silph Co.', 0x87: 'Pokémon Mansion', 0x88: 'Safari Zone', 0x8A: 'Rock Tunnel',
      0x8B: 'Seafoam Islands', 0x8C: 'Pokémon Tower', 0x8D: 'Cerulean Cave', 0x8E: 'Power Plant' };
    for (let i = 1; i <= 25; i++) t[0x64 + i] = 'Route ' + i;
    return t;
  })();
  const secArea = k => { const n = KANTO_SEC[k]; return n && D.areas.some(a => a.n === n) ? n : null; };
  /** (v68) Where the game says a Pokémon of yours was met, when that is one of the area's own wild Pokémon at a level
   *  it has there (its family, so an evolved one counts): a catch there, not a gift. Null otherwise. */
  function wildMetArea(s, born) {
    if (!born || born[1] == null || born[1] >= 0xFD) return null;
    const name = areaBySec({ metAt: born[1] }); if (!name) return null;
    const a = D.areas.find(x => x.n === name), fam = familyOf(s), lv = born[2] | 0;
    if (!a) return null;
    for (const p of a.parts) for (const t of Object.values(p.k || {})) for (const rows of Object.values(t)) for (const r of rows)
      if (familyOf(r[0]) === fam && lv >= r[1] && lv <= r[2]) return name;
    return null;
  }
  // (Dec 14, v65) Some routes are several maps in the game (Route 2, Route 4, Diglett's Cave) under one name, and the
  // Coach's data has only the maps with their own encounter table. On another map of the same route a wild battle used
  // to take the last area you were in, which can be the wrong one. Every map of a route shares the game's map section,
  // and a wild Pokémon carries the section where it was met: learned on the maps the Coach knows (and from your
  // catches), it names the area on one it doesn't. 0xFD-0xFF are trades, gifts and the like, never a place.
  const SEC = new Map();
  const secOf = g => (g && g.metAt != null && g.metAt < 0xFD ? g.metAt : null);
  function learnSec(g, area) { const k = secOf(g); if (k != null && area) SEC.set(k, area); }
  function areaBySec(g) {
    const k = secOf(g); if (k == null) return null;
    const fixed = secArea(k); if (fixed) return fixed;   // (v68)
    if (SEC.has(k)) return SEC.get(k);
    const met = new Set(S.roster.filter(r => r.born && r.born[1] === k && r.met && D.areas.some(a => a.n === r.met)).map(r => r.met));
    return met.size === 1 ? [...met][0] : null;
  }
  function startBattle() {
    const st = GL.st;
    let foe = GL.enemy[0] || null;
    if (!st.trainer && foe && staleFoe(foe)) foe = null;   // (v68) the last battle's Pokémon: wait for this one
    if (!st.trainer && foe && st.area) learnSec(foe, st.area);
    const bySec = !st.trainer && !st.area ? areaBySec(foe) : null;
    const t = st.trainer ? LIVE.trainerFor(st.opp, GL.enemy) : null;
    GL.last = null;
    if (GL.learn && GL.learn.done) GL.learn = null;
    GL.natureTalk = null;
    GL.battle = {
      kind: st.trainer ? 'trainer' : 'wild', area: st.area || bySec || GL.area, areaKnown: !!st.area, t, double: !!st.double,
      started: Date.now(), turn: 0, prompt: null, lines: [], turnLines: [], lastMsg: null, turns: [], checks: [], adv: null, check: null, fainted: new Set(),
      foeS: foe ? foe.s : null, foePid: foe ? foe.pid : null, shiny: foe ? isShiny(foe) : false, encOn: st.trainer ? null : encountersOn(),
      mode: t ? modeOfParty(t.b, GL.enemy) : null, trial: trialBattle(st),
      fieldKeys: GL.party.length ? LIVE.battleOrder(GL.party, null, st.cb2 === LIVE.CB2.PARTY).keys : null,
    };
    markScripted(GL.battle, foe);
    // (v94) the run log: the fight starting, your team as it goes in, and the plan for it as it stands
    try {
      const B0 = GL.battle, mon = g => `${gameName(g)} Lv ${g.lv}${D.natures[g.nat] ? ' ' + D.natures[g.nat].n : ''}${g.it ? ' @' + (E.itemName(g.it) || '?') : ''}: ${g.mv.map(mvName).join(', ')} (${g.maxHp > 0 ? Math.round(100 * g.hp / g.maxHp) : 0}%)`;
      const e = { f: t ? t.b.n : foe ? `Wild ${spName(foe.s)}` : 'Wild', kind: B0.kind, area: B0.area || undefined, team: GL.party.filter(Boolean).map(mon) };
      if (t && typeof planKeyFor === 'function') { const key = planKeyFor(t.b.i), res = key ? S.plans[key] : null; e.plan = !res ? 'none' : !planFits(res) ? 'off: ' + planMiss(res) : planDiffs(res).length ? 'stands, but: ' + planMiss(res) : 'fits'; if (res && res.check) e.planCheck = `${Math.round(100 * res.check.odds.pWin)}% on recheck${res.check.drop ? ' (dropped)' : ''}`; }
      // (v142) how the six you go in with stand against the plan, and each thing that's off
      if (e.plan && e.plan !== 'none' && !/^off/.test(e.plan)) { try { const st = setupState(S.plans[planKeyFor(t.b.i)]); e.match = `${st.match} of ${st.of}`; if (st.left.length) e.off = st.left.map(x => x.short); } catch (err) { /* the rest is still logged */ } }
      if (t) runLog('fight', e); else B0.logStart = e;   // a wild one is logged only if its fight log is kept (endBattle)
    } catch (err) { /* the log never stops a battle */ }
    if (bySec) mapIsArea(bySec);   // (v68) named by its map section: that map is this area from now on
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
  /** Which difficulty the game's trainer team matches: 'hardcore', 'normal' or null (can't tell).
   *  (v139) A trainer with one team in both (route trainers, Lass Anne) says nothing about the difficulty: matching it
   *  read as Hardcore, asked whether the game was on Hardcore and filed the battle there. The Hardcore team is b.hp once
   *  the Coach has set a difficulty (core.js syncDifficulty: b.party is then the team of the one it's on). */
  function modeOfParty(b, enemy) {
    if (!b.np || !b.np.length) return null;
    // (v64) in any order: a double with two trainers lists the partner's Pokemon after the first trainer's, the boss data leads with both
    const sp = l => (l || []).map(m => m.s).sort((x, y) => x - y).join(','), have = sp(enemy);
    const hc = sp(b.hp || b.party) === have, nm = !!b.np && sp(b.np) === have;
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
      B.prompt = { who: k.who, turn: B.turn, at: Date.now(), state: fieldNow() };
      B.calls = [];   // (v94) every pick the Coach showed this turn, with when (the run log for reviews)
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
      const side = k % 2 ? 'a' : 'p', ti = side === 'p' ? slots.indexOf(idx[k]) : LIVE.enemyAt(GL.enemy, idx[k]);
      if (ti == null || ti < 0 || ti >= hp[side].length) continue;
      out[side].push(ti); hp[side][ti] = pct(bm);
    }
    return { hp, out };
  }
  /** (v94) Who is out at the start of a turn, as the Coach saw it: HP, status (sleep turns left), confusion and stat
   *  stages. Kept with each turn of the fight log, so a review sees what the advice was based on. */
  function fieldNow() {
    const st = GL.st || {}, out = { p: [], a: [] };
    const STG = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', acc: 'Acc', eva: 'Eva' };
    for (let k = 0; k < Math.min(st.nb || 2, 4); k++) {
      const bm = GL.mons[k]; if (!bm || !bm.s) continue;
      const x = { n: spName(bm.s), hp: bm.maxHp > 0 ? Math.round(100 * bm.hp / bm.maxHp) : 0 };
      if (bm.status) x.st = bm.status + (bm.status === 'slp' && bm.sleep ? ' ' + Math.max(0, bm.sleep - 1) : '');
      if (bm.confused) x.conf = 1;
      const b = Object.entries(bm.boosts || {}).filter(e => e[1]).map(e => `${e[1] > 0 ? '+' : ''}${e[1]} ${STG[e[0]] || e[0]}`);
      if (b.length) x.b = b.join(', ');
      out[k % 2 ? 'a' : 'p'].push(x);
    }
    return out;
  }
  /** (v94) The turn's text read for what each side did besides using a move: switches (yours and theirs), who came in
   *  after a faint or a pivot (U-turn, Volt Switch, Eject Button...), and who couldn't move and why. The logs had none of
   *  these (e.g. Terry's turn 4 showed only "Kingambit: Knock Off", with no sign you'd switched to Steelix). */
  function turnActs(lines) {
    const you = [], foe = [], sent = { p: [], a: [] }, cant = { p: [], a: [] }, out = { p: null, a: null }, fainted = { p: false, a: false }, used = { p: new Set(), a: new Set() };
    const strip = n => n.replace(/^The (?:opposing|wild) /, '');
    const sideOf = n => (/^The (?:opposing|wild) /.test(n) ? 'a' : 'p');
    const comeIn = (side, name) => {
      const o = out[side];
      if (o && !o.pivot) (side === 'p' ? you : foe).push(`${o.name}: switch to ${name}`);
      else sent[side].push(o ? `${name} (after ${o.name}'s ${o.pivot})` : `${name}${fainted[side] ? ' (after a faint)' : ''}`);
      out[side] = null;
    };
    lines.forEach((l, i) => {
      let m;
      if ((m = /^(.+?) used (.+?)!$/.exec(l))) { const sd = sideOf(m[1]); used[sd].add(strip(m[1])); out[sd] = null; used[sd].last = { name: strip(m[1]), move: m[2] }; return; }
      if ((m = /^(.+?) fainted!$/.exec(l))) { fainted[sideOf(m[1])] = true; return; }
      if ((m = /^(?!The (?:opposing|wild) )([^,]+?), .*[Cc]ome back!$/.exec(l)) || (m = /^Come back, (.+?)!$/.exec(l))) {
        const last = used.p.last, pivot = last && last.name === m[1] && i > 0 ? last.move : null; out.p = { name: m[1], pivot }; return;
      }
      if ((m = /^(?:Go!|Do it!|Go for it,|You['’]re in charge,|Get ['’]em,|Your (?:foe|opponent)['’]s weak! Get ['’]em,) (.+?)!$/.exec(l))) { comeIn('p', m[1]); return; }
      if ((m = /^The (?:opposing|wild) (.+?) went back to .+!$/.exec(l)) || (m = /^.+ withdrew (.+?)!$/.exec(l))) {
        const last = used.a.last, pivot = last && last.name === m[1] ? last.move : null; out.a = { name: m[1], pivot }; return;
      }
      if ((m = /^(?!You )(.+) sent out (.+?)!$/.exec(l))) { comeIn('a', m[2]); return; }
      const why = [[/^(.+?) is fast asleep\.?$/, 'asleep'], [/^(.+?) flinched!?$/, 'flinched'], [/^(.+?) is frozen solid!?$/, 'frozen'], [/^(.+?) must recharge!?$/, 'recharging'],
        [/^(.+?) is paralyzed! It can['’]t move!?$/, 'fully paralyzed'], [/^(.+?) is loafing around!?$/, 'loafing (Truant)'], [/^(.+?) can['’]t move!?$/, "couldn't move"]];
      for (const [re, what] of why) if ((m = re.exec(l))) { cant[sideOf(m[1])].push(`${strip(m[1])}: ${what}`); return; }
      if (/^It hurt itself in (?:its|their) confusion!$/.test(l) && i > 0 && (m = /^(.+?) is confused!$/.exec(lines[i - 1]))) cant[sideOf(m[1])].push(`${strip(m[1])}: hurt itself in confusion`);
    });
    // one that went out with nobody in yet (the next turn's text has the newcomer): still a switch
    for (const sd of ['p', 'a']) if (out[sd] && !out[sd].pivot) (sd === 'p' ? you : foe).push(`${out[sd].name}: switch out`);
    return { you, foe, sent, cant };
  }
  /** (v94) A pick the Coach showed this turn: the planner's top choice each time it worked the turn out again ('top'),
   *  the pick the card settled on ('pick': the planner's, or the played-out check's), and 'think' while it was still
   *  checking. Only changes are kept, each with the seconds since the turn's prompt. */
  function logCall(B, k, o, src) {
    if (!B || !B.prompt || S.example) return;
    const L = B.calls || (B.calls = []); if (L.length >= 24) return;
    const rec = k === 'think' ? null : o ? o.label || null : null;
    const last = L.slice().reverse().find(x => x.k === k);
    if (last && last.rec === rec) return;
    const e = { s: Math.round((Date.now() - B.prompt.at) / 100) / 10, k, rec };
    if (o && o.sureKO) e.ko = 1;
    if (o && typeof o.risk === 'number') e.risk = Math.round(100 * o.risk);
    if (src) e.by = src;
    L.push(e);
  }
  /** The turn just played: what each side did (from the battle text), against what the Coach expected their AI to do. */
  function closeTurn(B) {
    if (!B.prompt) { B.turnLines = []; return; }
    const lines = B.turnLines.slice(0, 60), adv = B.adv;
    const theirs = lines.map(l => /^The (?:opposing|wild) (.+?) used (.+?)!$/.exec(l)).filter(Boolean).map(x => ({ mon: x[1], move: x[2] }));
    const mine = lines.map(l => /^(?!The (?:opposing|wild) )(.+?) used (.+?)!$/.exec(l)).filter(Boolean).map(x => ({ mon: x[1], move: x[2] }));
    const rec = Object.assign({ t: B.prompt.turn, lines, you: mine.map(x => `${x.mon}: ${x.move}`), foe: theirs.map(x => `${x.mon}: ${x.move}`) }, hpNow());
    if (adv && adv.rec) rec.coach = adv.rec;
    // (v94) switches, newcomers, who couldn't move, the turn's start and every pick shown, with when
    const acts = turnActs(lines);
    rec.you = rec.you.concat(acts.you); rec.foe = rec.foe.concat(acts.foe);
    if (acts.sent.p.length || acts.sent.a.length) rec.sent = acts.sent;
    if (acts.cant.p.length || acts.cant.a.length) rec.cant = acts.cant;
    if (B.prompt.state) rec.start = B.prompt.state;
    rec.at = B.prompt.at; rec.secs = Math.round((Date.now() - B.prompt.at) / 1000);
    if (B.locked && B.locked.turn === B.prompt.turn && B.locked.pick) rec.shown = B.locked.pick.label || null;
    if ((B.calls || []).length) rec.calls = B.calls.slice();
    B.calls = [];
    if (adv && adv.predName) {
      rec.pred = [`${adv.predMon}: ${adv.predName}`];
      // the check counts turns where it used a move (a switch shows in the text differently)
      const did = theirs.find(x => E.sameMon(x.mon, adv.predMon)) || (B.double ? null : theirs[0]);
      if (did && B.kind !== 'wild') {
        const ok = did.move === adv.predName;
        B.checks.push({ turn: B.prompt.turn, mon: did.mon, predicted: adv.predName, actual: did.move, ok, flagged: !ok && ((adv.predAlts || []).some(x => x.name === did.move) || adv.predMaybe === did.move) });
        // (Dec 14, v66) battles read from the game count in the prediction record too (it only had reported turns)
        if (!S.example && !B.trial) addAiCheck({ turn: B.prompt.turn, boss: (B.t && B.t.b && B.t.b.n) || B.scripted || '', mon: did.mon, predicted: adv.predName, actual: did.move, ok, at: Date.now() }, ok);
        // (v87) and the Coach remembers it for your next try at this trainer
        if (!S.example && !ok && !B.trial && B.t && B.t.b) noteHabit(B.mode || modeNow(), B.t.b.id, did.mon, did.move);
        // (v108) the tower Marowak's too, under the name its plan knows it by (the battle text calls it plain "Marowak")
        else if (!S.example && !ok && B.scripted) noteHabit(B.mode || modeNow(), TOWER_MAROWAK, adv.predMon || did.mon, did.move);
      }
    } else if (adv && adv.preds && adv.preds.length && B.kind !== 'wild') {
      // (v96) a double battle: each of theirs it expected a move from, against the move it used
      rec.pred = adv.preds.filter(p => p.name).map(p => `${p.mon}: ${p.name}`);
      for (const p of adv.preds) {
        const did = p.name && theirs.find(x => E.sameMon(x.mon, p.mon));
        if (!did) continue;
        const ok = did.move === p.name;
        B.checks.push({ turn: B.prompt.turn, mon: did.mon, predicted: p.name, actual: did.move, ok, flagged: false, dbl: true });
        if (!S.example && !B.trial) addAiCheck({ turn: B.prompt.turn, boss: (B.t && B.t.b && B.t.b.n) || B.scripted || '', mon: did.mon, predicted: p.name, actual: did.move, ok, at: Date.now() }, ok);
        if (!S.example && !ok && !B.trial && B.t && B.t.b) noteHabit(B.mode || modeNow(), B.t.b.id, did.mon, did.move);
      }
    }
    // (Dec 13) yours that fainted this turn, with the turn and the foe's move that did it, for the fight's log
    B.faintLog = B.faintLog || [];
    lines.forEach((l, k) => {
      const f = /^(?!The (?:opposing|wild) )(.+?) fainted!$/.exec(l); if (!f || B.faintLog.some(x => x.name === f[1])) return;
      let cause = '';
      // the nearest line before it that hurt this one: poison, weather and the like, or else the foe's move
      for (let j = k - 1; j >= 0 && !cause; j--) {
        const why = /^(?!The (?:opposing|wild) )(.+?) (?:is hurt by|was hurt by|is buffeted by|is damaged by|is struck by) (.+?)!$/.exec(lines[j]);
        if (why && why[1] === f[1]) { cause = why[2]; break; }
        // (v92) its own confusion (a run logged these as "Audino's Wish", "Audino's Protect" or nothing)
        if (/^It hurt itself in (?:its|their) confusion!$/.test(lines[j]) && j > 0 && lines[j - 1] === `${f[1]} is confused!`) { cause = 'hurt itself in confusion'; break; }
        const u = /^The (?:opposing|wild) (.+?) used (.+?)!$/.exec(lines[j]); if (u) cause = `${u[1]}'s ${u[2]}`;
      }
      B.faintLog.push({ name: f[1], turn: B.prompt.turn, cause });
    });
    B.turns.push(rec);
    B.turnLines = [];
  }
  function endBattle() {
    const B = GL.battle, st = GL.st;
    // (Dec 13) the battle's teams as they stood at its end, for its log (the foe's is cleared just below)
    if (B) { B.foeEnd = GL.enemy.slice(); B.partyEnd = GL.party.filter(Boolean).slice(); B.trial = isTrialFight(B); }
    GL.battle = null;
    GL.enemy = [];   // the next battle's foe is read afresh (an old one never stands in for it)
    if (GL.partyRaw) GL.party = GL.partyRaw;   // the party as the game keeps it now (the battle's order no longer counts)
    if (B.check && B.check.ctl && B.check.ctl.cancel) B.check.ctl.cancel();
    if (B.prompt) closeTurn(B);
    const result = st.phase === 'title' ? null : st.result;   // a reset ends a battle with no result
    GL.last = { kind: B.kind, result, t: B.t, foeS: B.foeS, at: Date.now(), checks: B.checks, trial: B.trial || undefined };
    if (!result || !following()) return;
    if (B.scripted && result === 'won' && !(S.run.tr || {})[TOWER_MAROWAK]) { setTrainer(TOWER_MAROWAK, 'won'); store.saveRun(); }
    if (B.kind === 'wild' && result === 'caught') candyAfterCatch(B);   // Rare Candies to the cap (coach/candy.js)
    if (B.kind === 'trainer' && B.t) saveGameFight(B, result);
    else if (B.kind !== 'trainer' && wildWorthLog(B, result)) saveGameFight(B, result);
    // (v94) the run log: how the fight ended, who fell and why, and where its turn-by-turn log is
    try {
      const keep = B.kind === 'trainer' || wildWorthLog(B, result) || result === 'caught';
      if (keep) {
        if (B.logStart) runLog('fight', B.logStart);
        runLog('fightEnd', { f: B.t ? B.t.b.n : B.scripted || (B.foeS != null ? `Wild ${spName(B.foeS)}` : 'Wild'), res: result, turns: (B.turns || []).length,
          faints: B.trial ? [] : faintsOf(B).map(x => `${x.name}${x.cause ? ' (' + x.cause + ')' : ''}${x.turn ? ' turn ' + x.turn : ''}`), trial: B.trial || undefined, log: B.turns && B.turns.length ? B.started + '-g' + (S.run.no || 0) : undefined });
      }
    } catch (err) { /* the log never stops the Coach */ }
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
          setEnc(area, { s: foe, r: 'failed', at: Date.now() });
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
    if (result === 'lost' && encountersOn()) GL.ask = { kind: 'lost', html: `You lost${B.t ? ` to ${esc(B.t.b.n)}` : ''}. In a nuzlocke that ends the run.`, buttons: [['endrun', 'Record the end of this run', true], ['dismiss', 'Not now']] };
    markFainted(B);
    if (PLAYS) arcRun();   // (v176) who fell is in the account's copy too: it used to go before they were marked
  }
  /** Your Pokémon at 0 HP: fainted is gone in a nuzlocke. */
  function markFainted(B) {
    if (!following()) return;
    // (Dec 13) nuzlocke rules start with your first Poké Balls: a faint before then (the first rival battle) doesn't count
    if (!encountersOn()) return;
    for (const g of GL.party) {
      if (!g || g.maxHp <= 0 || !(g.hp === 0 || (B && B.fainted && B.fainted.has(g.pid))) || GL.ignore.dead.has(g.pid) || isLoaner(g)) continue;
      const r = S.roster.find(x => x.pid === g.pid);
      if (!r || r.box === 'dead') continue;
      const was = r.box;
      r.box = 'dead';
      r.died = { at: Date.now(), before: B && B.t ? `${B.t.b.cls} ${B.t.b.n}` : (B && B.area) || GL.area || '' };
      if (B && B.kind === 'wild' && B.foeS != null) r.died.cause = `a wild ${spName(B.foeS)}`;
      if (B && B.scripted) { r.died.before = B.scripted; r.died.cause = B.scripted; }
      store.saveMon(r);
      runLog('died', { mon: monShort(r), before: r.died.before || undefined, cause: r.died.cause || (B && (B.faintLog || []).find(x => faintNamed(x.name, g)) || {}).cause || undefined });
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
    // (v132) a gift is the encounter of the place you got it, and an egg of the place it hatched (the game's met place is
    // both): logged when nothing is there yet. One with no such place (a trade, a record from before v66) isn't guessed.
    const gifts = [];
    for (const r of S.roster.slice().sort((a, b) => (a.ord || 0) - (b.ord || 0))) {
      const area = giftArea(r);
      if (!area || (S.run.enc || {})[area] || (S.run.encKeep || []).includes(area)) continue;
      setEnc(area, { s: r.s, r: 'caught', key: r.key }); gifts.push([area, r]);
    }
    if (gifts.length) addNote(`${listAnd(gifts.map(([area, r]) => `${esc(area)}: ${esc(monShort(r))}`))} logged as your encounter${gifts.length > 1 ? 's' : ''} there (gifts count, and eggs where they hatch).`, () => {
      for (const [area] of gifts) setEnc(area, null);
      S.run.encKeep = (S.run.encKeep || []).concat(gifts.map(x => x[0])); store.saveRun();
    });
    for (const [area, e] of Object.entries(S.run.enc || {})) {
      if (!e || e.r !== 'failed' || (S.run.encKeep || []).includes(area)) continue;
      const r = S.roster.find(x => x.met === area && x.pid);
      if (!r) continue;
      setEnc(area, { s: r.s, r: 'caught', key: r.key });
      addNote(`${esc(area)}: your encounter is ${esc(monShort(r))}, which you caught there (the ${esc(e.s != null ? spName(e.s) : 'one')} before it didn’t count).`,
        () => { setEnc(area, e); S.run.encKeep = (S.run.encKeep || []).concat(area); store.saveRun(); });
    }
  }
  /** (v132) The area a gift or a hatched egg is the encounter of (the game's met place), or null. */
  function giftArea(r) {
    if (!r || !r.pid || r.shiny || !/ \(gift\)$/.test(r.met || '') || !r.born || r.born[1] == null || r.born[1] >= 0xFD) return null;
    return secArea(r.born[1]);
  }
  /** (Dec 14, v68) Your Pokémon logged as a gift that the game says you met in the wild: on a route's map the Coach's
   *  data doesn't list (Route 2's, say), before v68 a catch there went down as a gift where you'd last been, and the
   *  route stayed open. Each goes back to where you caught it, with an Undo. */
  function fixWildGifts() {
    const out = [];
    for (const r of S.roster) {
      if (r.shiny || !/ \(gift\)$/.test(r.met || '') || (S.run.giftKeep || []).includes(r.key)) continue;
      const area = wildMetArea(r.s, r.born);
      if (!area) continue;
      const was = r.met;
      r.met = area; out.push(r);
      addNote(`${esc(monShort(r))} was caught on ${esc(area)}, not a gift: the game says it was met there.`,
        () => { r.met = was; S.run.giftKeep = (S.run.giftKeep || []).concat(r.key); store.saveMon(r); store.saveRun(); render(); });
    }
    return out;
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
  /** (v119) One of yours for sure: a record in your run with its personality (not one logged as a gift, which a lent
   *  Pokémon could have been), or met under your own trainer ID (the one your starter and catches have). */
  function ownMon(g) {
    if (S.roster.some(r => r.pid === g.pid && !/ \(gift\)$/.test(r.met || '') && r.met !== 'From your game')) return true;
    const b = LIVE && LIVE.bornOf ? LIVE.bornOf(g) : null;
    if (!b) return false;
    const mine = S.roster.filter(r => r.born && r.met && !/ \(gift\)$/.test(r.met) && r.met !== 'From your game').map(r => r.born[0] >>> 0);
    return mine.length > 0 && mine.includes(b[0] >>> 0);
  }
  function isLoaner(g) {
    if (!g || !g.pid) return false;
    if (GL.loanPids.has(g.pid)) return true;
    const L = loanInfo(), st = GL.st, f = st && st.trial;
    let hit = lentSet(g);
    // (v119) by species only for a Pokémon that isn't already yours: the Cerulean trial lends a Phanpy, and a run's own
    // Phanpy in the party there was taken for the loaner, so its level-ups and its evolution into Donphan were never
    // logged and the plan kept calling it Phanpy
    if (!hit && f && (f.pick || f.view || f.rent) && !ownMon(g)) {
      const t = L.byMap.get(mapKey(st));
      hit = !!t && (t.kind === 'rental' ? f.rent : f.pick || f.view) && t.rentals.some(x => x.s === g.s);
    }
    if (hit) GL.loanPids.add(g.pid);
    return hit;
  }
  /** (v132) A partner trainer's Pokémon: in a battle fought beside one (Brendan at Silph Co.) the game puts the partner's
   *  three in your party's last three places until it ends. They joined the run as gifts, and the next plan picked them. By their
   *  set (the partner's own party, whichever version of it), or anyone new in those places while that battle is on; never
   *  one the run knows. Kept apart from a trial's loans: the battle itself is still your run's. */
  let PARTNER_SETS = null;
  const partnerKey = m => (m.lv || 0) + '/' + (m.mv || []).filter(Boolean).slice().sort((a, b) => a - b).join('.');
  function partnerSet(m) {
    if (!PARTNER_SETS || PARTNER_SETS.D !== D) PARTNER_SETS = { D, keys: new Set(D.bosses.filter(b => b.ally).flatMap(b => b.ally.party).filter(t => t.lv != null && (t.mv || []).length).map(partnerKey)) };
    return !!m && PARTNER_SETS.keys.has(partnerKey(m));
  }
  function isPartnerMon(g) {
    if (!g || !g.pid) return false;
    if (GL.partnerPids.has(g.pid)) return true;
    const b = GL.battle && GL.battle.t ? GL.battle.t.b : null;
    if (S.roster.some(r => r.pid === g.pid)) return false;
    const hit = partnerSet(g) || !!(b && b.ally && GL.party.findIndex(x => x && x.pid === g.pid) >= 3 && !ownMon(g));
    if (hit) GL.partnerPids.add(g.pid);
    return hit;
  }
  /** A trial's battle: its trainer (only trials use them), or you battle with Pokémon a trial lent you. */
  const trialBattle = st => !!(st && st.trainer && loanInfo().trs.has(st.opp)) || GL.party.some(isLoaner);
  /** (v97) A battle that was a trial's, however it is checked: its flag from the start, its trainer (the trial's own, as
   *  the Teacher's Shedinja puzzle for the PokéVial), or a lent Pokémon on your side at its end. Such a fight is the
   *  trial's, not your run's: no deaths, no lessons, no move-read stats. */
  const isTrialFight = B => !!B && (!!B.trial || !!(B.t && B.t.b && B.t.b.id != null && ((D.side && D.side.trials) || []).some(t => t.tr === B.t.b.id)) || (B.partyEnd || []).some(g => g && isLoaner(g)));
  /** Trial Pokémon logged into your run as gifts before the Coach knew they were only lent (they joined while they
   *  were in your party): off the team, in one note with an Undo (Undo keeps them for good). */
  function dropLoaners() {
    if (!store.ready || (store.mode === 'db' && !store.loaded) || S.example || !D) return;
    const keep = new Set(S.run.loanKeep || []);
    const gifts = S.roster.filter(r => r.pid && !keep.has(r.pid) && (/ \(gift\)$/.test(r.met || '') || r.met === 'From your game'));
    dropPartners(gifts.filter(r => partnerSet(r) && !lentSet(r)));
    const lent = gifts.filter(lentSet);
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
  /** (v132) A partner's Pokémon logged into the run as gifts before the Coach knew them: off the team, with an Undo. */
  function dropPartners(list) {
    if (!list.length) return;
    S.roster = S.roster.filter(r => !list.includes(r));
    for (const r of list) { GL.partnerPids.add(r.pid); store.deleteMon(r.key); }
    addNote(`Took ${listAnd(list.map(r => esc(monShort(r))))} off your team: your partner’s, only there for that battle.`, () => {
      for (const r of list) { GL.partnerPids.delete(r.pid); if (!S.roster.includes(r)) S.roster.push(r); store.saveMon(r); }
      S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      S.run.loanKeep = [...new Set((S.run.loanKeep || []).concat(list.map(r => r.pid)))];
    });
  }
  /** Pokémon in your run that your game has in neither its party nor its PC (logged from another save, or a game started
   *  over): asked once, right after a fresh read of the PC, out in the overworld, never while a trial holds your team
   *  aside. Keep is remembered (one at the Day Care, or traded away, is still yours to keep). */
  function askGone(partyPids, boxPids) {
    const st = GL.st, f = (st && st.trial) || {};
    if (!PLAYS && !GL.olderDone && PLAY && PLAY.beat && Date.now() - (GL.olderSince || Date.now()) < 30000) { GL.boxOwed = true; return; }   // (v158) first whether the whole game is older (coach/older.js)
    if (GL.ask || !GL.box || GL.battle || !following() || !st || st.phase !== 'overworld' || f.pick || f.view || f.rent) return;
    // (Dec 14, v66) only out walking, never with the PC (or any other screen) open: moving a Pokémon in the PC holds it
    // outside both the party and the boxes for a moment, which read as missing
    // (the walking screen's address is checked once seen: should it differ in a build, the two reads below still hold)
    if (st.cb2 === LIVE.CB2.OVERWORLD) GL.owSeen = true;
    else if (GL.owSeen) { GL.goneSeen = null; return; }
    if (GL.party.some(g => g && isLoaner(g))) return;
    const have = new Set([...partyPids, ...boxPids]);
    if (!S.roster.some(r => r.pid && have.has(r.pid))) return;   // not your run's game
    const keep = new Set([...(S.run.goneKeep || []), ...(S.run.loanKeep || [])]);
    const gone = S.roster.filter(r => r.pid && r.box !== 'dead' && !have.has(r.pid) && !keep.has(r.pid) && !GL.goneAsked.has(r.pid));
    if (!gone.length) { GL.goneSeen = null; return; }
    // (v66) the same ones missing on two fresh reads of the PC at least 3 seconds apart, out walking both times
    const sig = gone.map(r => r.pid).sort().join(','), now = Date.now(), seen = GL.goneSeen;
    if (!seen || seen.sig !== sig) { GL.goneSeen = { sig, at: now }; return; }
    if (now - seen.at < 3000) return;
    GL.goneSeen = null;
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
    // (v158) an encounter whose Pokémon isn't in this game didn't happen in it: the area is open again
    const keys = new Set(rs.map(r => r.key)), opened = Object.entries(S.run.enc || {}).filter(([, e]) => e && keys.has(e.key));
    for (const [a] of opened) setEnc(a, null);
    let moved = null;
    const fam = new Set(rs.filter(r => r.met === 'Starter').map(r => familyOf(r.s)));
    if (fam.size && !S.roster.some(r => r.met === 'Starter')) {
      const like = S.roster.filter(r => r.box !== 'dead' && / \(gift\)$/.test(r.met || '') && fam.has(familyOf(r.s)));
      if (like.length === 1) { moved = { r: like[0], met: like[0].met }; like[0].met = 'Starter'; store.saveMon(like[0]); }
    }
    addNote(`Took ${listAnd(rs.map(r => esc(monShort(r))))} off your team${moved ? `; your ${esc(monShort(moved.r))} is your starter` : ''}.`, () => {
      for (const r of rs) { GL.ignore.pid.delete(r.pid); if (!S.roster.includes(r)) S.roster.push(r); store.saveMon(r); }
      for (const [a, e] of opened) setEnc(a, e);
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
    // (v158) starting from a save, the PC is first read on the title screen and not sent again while nothing in it changes:
    // taken in once you're out walking (boxTick). Before, a boxed Pokémon kept its later level after an older save
    if (boxFresh) GL.boxOwed = !!st && (st.phase === 'title' || st.phase === 'other');
    if (!st || st.phase === 'title' || st.phase === 'other') return;
    decideFollow();
    if (!following()) return;
    if (S.example) { S.example = false; S.roster = []; }
    dropLoaners();
    // a trial's Pokémon are only lent (the game keeps your team aside meanwhile): they never join your run
    const lent = GL.party.filter(g => g && isLoaner(g));
    if (lent.length && !GL.loanNoted) { GL.loanNoted = true; addNote('Trial Pokémon are only lent, so the Coach leaves them out of your run.', null); }
    const party = GL.party.filter(g => g && !isLoaner(g) && !isPartnerMon(g)), box = (GL.box || []).filter(g => !isLoaner(g));
    if (!party.length && !box.length) return;
    const changed = new Set(), firstEver = !S.roster.length, teamLog = [];
    const take = party.map(g => ({ g, where: 'party' })).concat(box.map(g => ({ g, where: 'box' })));
    // a game you played before the Coach followed it: everything comes in at once
    const importing = firstEver && (take.length > 1 || (st.badgeList || []).length > 0);
    // (v75) every one in the PC counts as there, also one whose full record didn't read
    const partyPids = new Set(party.map(g => g.pid)), boxPids = new Set(box.map(g => g.pid).concat((GL.pc || []).map(g => g.pid)));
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
        r = Object.assign({ key: 'mon-' + uid(), pid: g.pid, met, ord: Date.now() + added, got: Date.now(), box: where }, fields);
        if (isShiny(g)) r.shiny = true;   // the shiny clause: never an area's encounter
        if (stats) r.statsAt = { lv: g.lv, s: g.s, st: stats, ivr: g.iv.map(v => [v, v]) };
        S.roster.push(r); changed.add(r); added++;
        if (!importing) teamLog.push(`${monShort(r)}: joined (${met}), Lv ${r.lv}, ${where === 'party' ? 'in the party' : 'in the box'}`);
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
      const snap = { s: r.s, lv: r.lv, nat: r.nat, ab: r.ab, it: r.it || null, mv: (r.mv || []).slice(), box: r.box };
      const before = sig(r), evolvedFrom = r.s !== g.s && r.box !== 'dead' ? r.s : null;
      if (r.nat != null && g.nat !== r.nat && g.lv >= r.lv && r.box !== 'dead' && D.natures[g.nat]) addNote(`${esc(monShort(r))} is ${esc(D.natures[g.nat].n)} now.`, null);
      Object.assign(r, fields);
      if (stats) r.statsAt = { lv: g.lv, s: g.s, st: stats, ivr: g.iv.map(v => [v, v]) };
      if (r.box !== 'dead') r.box = where;
      if (sig(r) !== before) {
        changed.add(r);
        // (v94) the run log: what changed on it, in words (EVs alone aren't worth a line)
        if (r.box !== 'dead' || snap.box !== 'dead') { const d = monDiff(snap, r); if (d.length) teamLog.push(`${monShort(r)}: ${d.join('; ')}`); }
      }
      if (evolvedFrom != null && g.lv >= snap.lv) addNote(`${esc(spName(evolvedFrom))} evolved into ${esc(spName(r.s))}!`, null);
    }
    if (importing && added) addNote(`Added your ${added} Pokémon from the game to your run.`, null);
    // copies logged before the Coach knew a Nature Change keeps the Pokémon (once the PC was read: none is still there)
    if (GL.box && !lent.length && !importing) for (const r of mergeRerolled(partyPids, boxPids)) changed.add(r);
    noteBalls();
    for (const r of fixWildGifts()) changed.add(r);
    reconcileEnc();
    // in the Coach's party but not in the game's: it's in the box now (not while a trial holds your team aside)
    if (!lent.length) for (const r of S.roster) if (r.box === 'party' && !(r.pid && partyPids.has(r.pid))) { r.box = 'box'; changed.add(r); }
    // out of battle, a Pokémon at 0 HP fainted too (poison on the way)
    if (!GL.battle && !lent.length && party.some(g => g.maxHp > 0 && g.hp === 0)) markFainted(null);
    for (const r of changed) if (S.roster.includes(r)) store.saveMon(r);   // not a copy merged away just now
    // (v94) the run log: team changes between and during fights, the party's order, and whether the plan still fits
    if (teamLog.length) runLog('team', { d: teamLog, inBattle: GL.battle ? 1 : undefined });
    if (!GL.battle && !lent.length) {
      const order = party.map(g => { const r = S.roster.find(x => x.pid === g.pid); return r ? monShort(r) : gameName(g); }).join(', ');
      if (GL.logOrder != null && order !== GL.logOrder) runLog('order', { party: order });
      GL.logOrder = order;
    }
    if (changed.size && typeof planWatch === 'function') { try { planWatch(); } catch (e) { /* the log never stops the Coach */ } }
    if (changed.size) { if (S.screen === 'coach') renderStatus(); else render(); }
    if (boxFresh && !lent.length) askGone(partyPids, boxPids);
  }
  /** (v158) Once a second: a PC read that came too early taken in, and, after starting from a save, the second look askGone
   *  waits for (the PC is only sent when it changes, so it seldom came). */
  function boxTick() {
    const st = GL.st;
    if (!st || st.phase !== 'overworld' || GL.battle || !GL.box || !following() || Date.now() < (GL.goneHold || 0)) return;
    if (GL.boxOwed || (GL.goneSeen && GL.from && GL.from.kind === 'save' && Date.now() - GL.goneSeen.at >= 3000)) syncTeam(true);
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
    if (!w && GL.area && fossilGifts(GL.area).some(x => x.sid === g.s)) return GL.area;   // (v61) the fossil trade is your encounter here
    if (w) return w;
    // (v68) not matched to the battle: the game's own met place and level, when they are a catch there. A catch sent to
    // the PC (a full party) only shows when the PC is read, often a route later: a run's Route 2 Sentret was logged as
    // a Viridian Forest gift, and the Route 2 catch waiting for it had been dropped by the next battle.
    const wild = wildMetArea(g.s, LIVE.bornOf(g));
    const b = LIVE.bornOf(g);
    return wild || `${(b && secArea(b[1])) || GL.area || 'Unknown'} (gift)`;   // (v132) the game's own place: a gift handed over (an egg hatched) there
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
  /** A note from following the game, for a few seconds (with its Undo). (v119) `more`: its details, one line each, shown
   *  only when the note is tapped open (the summary stays one or two lines, so the plan stays in view). */
  function addNote(html, undo, more) {
    GL.notes.unshift({ id: uid(), html, undo, at: Date.now(), more: more && more.length ? more : null });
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
  /** (v95) Whether a name in the battle text is this Pokémon. The text names a regional form without its region
   *  ("Graveler" for Graveler-Alola) and a changed type without its label ("Carnivine" for "Carnivine (Poison/Steel)":
   *  a run recorded that one's faint twice), and uses the nickname when it has one. (v104) A name longer than the game's
   *  ten letters is the game's own short spelling ("Fletchindr" for Fletchinder; a name cut that way once counted a faint twice). */
  function faintNamed(name, g) {
    const up = s => String(s || '').toUpperCase().trim(), n = gameName(g);
    const base = n.replace(/ \(.*\)$/, '');
    return [n, g.nick, base, base.replace(/-[A-Za-z]+$/, ''), ((E && E.sp(g.s)) || {}).g].filter(Boolean).map(up).includes(up(name));
  }
  /** (Dec 13) Yours that fainted in the battle: from its text, turn by turn (with the move that did it), and anyone at
   *  0 HP at the end that the text missed. */
  function faintsOf(B) {
    const out = (B.faintLog || []).slice();
    for (const g of B.partyEnd || GL.party.filter(Boolean)) {
      if (!g || g.maxHp <= 0 || g.hp !== 0) continue;
      const n = gameName(g);
      // (Dec 14, v65) the battle text names a regional form without its region ("Graveler" for Graveler-Alola): one faint, not two
      if (!out.some(x => faintNamed(x.name, g))) out.push({ name: n, turn: null, cause: '' });
    }
    return out;
  }
  /** The battle's log, saved like the Coach's own live battles (Past runs lists them): both teams as the game has them,
   *  and each turn's text, HP afterwards, the Coach's pick and what it expected their AI to do. */
  /** (v83) Which wild battles to keep a log of: a scripted one always, and a wild one that cost you or took a while
   *  (any of yours fainted, you lost, or it ran 3 turns or more). A quick catch or run isn't worth a log. */
  function wildWorthLog(B, result) {
    if (B.scripted) return true;
    return result === 'lost' || (B.faintLog || []).length > 0 || (B.fainted && B.fainted.size > 0) || (B.turns || []).length >= 3;
  }
  function saveGameFight(B, result) {
    if (S.example || !B.turns.length) return;
    // (v83) wild and scripted battles get a log too (the tower Marowak's wasn't saved): no boss, so no bi or tid.
    // (v108) The tower Marowak is a fight you can plan now: its log goes with that fight (bi, tid)
    const tm = B.scripted ? D.bosses.find(x => x.id === TOWER_MAROWAK) : null;
    const now = Date.now(), b = B.t ? B.t.b : { n: B.scripted ? 'Marowak (Pokémon Tower)' : `Wild ${B.foeS != null ? spName(B.foeS) : 'Pokémon'}`, cls: B.scripted ? 'Scripted' : 'Wild', i: tm ? tm.i : null, id: tm ? tm.id : null, route: false };
    const team = list => list.map(g => ({ name: gameName(g), sp: spName(g.s), lv: g.lv, nat: (D.natures[g.nat] || {}).n || null, ab: g.ab || null,
      it: g.it ? E.itemName(g.it) || null : null, mv: g.mv.map(mvName), hp: g.maxHp, iv: g.iv.slice(), ev: g.ev.slice(), exact: true }));
    const doc = { key: B.started + '-g' + (S.run.no || 0), v: 1, run: S.run.no || null, mode: B.mode || modeNow(), fight: b.n, cls: b.cls || null, bi: b.i, tid: b.id,
      route: !!b.route, cap: capNow(), doubles: !!B.double, wx: (GL.st && GL.st.wx) || null, ai: B.scripted ? 1 : 7, started: B.started, from: 'game',
      you: team(B.partyEnd || GL.party.filter(Boolean)).map((x, i) => Object.assign(x, { pid: (B.partyEnd || GL.party.filter(Boolean))[i].pid || null })), foe: team(B.foeEnd && B.foeEnd.length ? B.foeEnd : GL.enemy), turns: B.turns,
      result: result === 'won' ? 'won' : result === 'lost' ? 'lost' : 'ended', updated: now, ended: now,
      faints: faintsOf(B),
      checks: B.checks.map(c => ({ t: c.turn, mon: c.mon, predicted: c.predicted, actual: c.actual, ok: !!c.ok, flagged: !!c.flagged })) };
    if (!B.t) { doc.wild = !B.scripted; doc.scripted = !!B.scripted; doc.area = B.area || null; if (['caught', 'ran', 'fled'].includes(result)) doc.result = result; }
    // (v97) a trial's fight (lent Pokémon): kept as a log, but what fell was lent, not yours
    if (B.trial) { doc.trial = true; doc.loanFaints = doc.faints; doc.faints = []; }
    S.fightLogs = null;
    lrnNote(doc);   // (v154) the Coach's own runs learn from it (learn.js)
    store.saveFight(doc);
    if (PLAYS) arcRun();   // (v166) and how the run stands
  }

