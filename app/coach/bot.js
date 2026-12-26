/* Nuzlocke Coach UI: "Coach plays" (plays.html only): the Coach plays a new game by itself, for now from the title screen
 * to Brock's badge.
 * Its game, save and run are its own (core.js PLAYS, play.js playsStore): your saves, your run and your account are never
 * read or written on that page. Each step it looks at the game as it is (the flags, the bag, the team), decides the one
 * thing to do next and has the game thread do it: walking, talking and answering are the hands' (emu/hands.js), fights
 * are "Let the Coach battle"'s, party set-ups and Rare Candies the Coach's own (setup.js, candy.js). Nothing is kept
 * about where it was, so it carries on from any point. Any button you press stops it; Carry on goes on from there.
 * The rules: the first encounter of each area only, dupes and shiny clauses, everyone to the level cap right after a
 * catch, no fight that can be walked around, and a lost battle ends the run. */
'use strict';
  const CP = { on: false, busy: 0, say: '', why: null, over: false, timer: 0, thinking: false, tries: new Map(), last: '', wild: null, hunts: {}, answer: null, healed: 0, log: [] };
  const CPF = { GRIND: 0x1032, DEX: 0x829, CODES: [['Woyaopp', 0x1040], ['SO2Toxic', 0x103F], ['EZCatch', 0x109D]] };
  const CPI = { CANDY: 0x44, PARCEL: 349 };
  /** The maps it goes to: [group, number]. */
  const CPM = { ROOM: [4, 1], PALLET: [3, 0], LAB: [4, 3], ROUTE1: [3, 19], VIRIDIAN: [3, 1], MART: [5, 3], CENTER1: [5, 4], ROUTE22: [3, 41], ROUTE2: [3, 20], FOREST: [1, 0], PEWTER: [3, 2], CENTER2: [6, 5], MUSEUM: [6, 1], GYM: [6, 2] };
  /** The areas with grass on the way, in the order it catches there. */
  const CP_CATCH = [['Route 1', CPM.ROUTE1], ['Route 22', CPM.ROUTE22], ['Route 2', CPM.ROUTE2], ['Viridian Forest', CPM.FOREST]];
  /** The fights on the way (bosses by their place in the list): where each is, and who to talk to (none: they stop you). */
  const CP_FIGHTS = [{ bi: 3, to: CPM.PEWTER, from: CPM.FOREST }, { bi: 4, to: CPM.PEWTER, from: CPM.FOREST }, { bi: 5, to: CPM.MUSEUM, id: 6 }, { bi: 6, to: CPM.GYM, id: 1 }];
  const cpGo = ([g, n], more) => Object.assign({ kind: 'go', g, n }, more || {});

  // ---------------- on, off, and what the line above the game says ----------------
  function cpPaint() {
    const el = document.getElementById('cp-bar'); if (!el) return;
    const game = !!(PLAY && PLAY.inGame), panel = document.querySelector('#play .nx-panel'), home = document.querySelector('.nx-wrap');
    // with the game up the line is the first thing in the Coach's panel (the page's top is out of the way then)
    if (game && panel && el.parentNode !== panel) panel.prepend(el); else if (!game && home && el.parentNode !== home) home.insertBefore(el, document.getElementById('play'));
    const btn = CP.on ? '<button class="btn small" data-cp="stop">Stop</button>'
      : CP.over ? '<button class="btn small primary" data-cp="again">Start over</button>'
      : `<button class="btn small primary" data-cp="go">${game || (S.roster.length && !S.run.cpOver) ? 'Carry on' : 'Coach plays'}</button>`;
    const html = `<span class="cp-say">${CP.on ? '🤖 ' : ''}${esc(CP.say || 'The Coach plays a new game by itself, up to Brock. Any button takes over.')}${CP.why ? `<small>${esc(CP.why)}</small>` : ''}</span>${btn}${CP.on || game ? '' : '<a class="btn small ghost" href="index.html">Back</a>'}`;
    if (el.innerHTML !== html && CP.html !== html) { CP.html = html; el.innerHTML = html; }
  }
  function cpSay(say, why) { if (say !== CP.say) { CP.log.push([Date.now(), say]); if (CP.log.length > 200) CP.log.shift(); } CP.say = say; CP.why = why || null; cpPaint(); }
  function cpStop(say, why, over) {
    CP.on = false; CP.busy = 0; CP.over = !!over;
    if (over) { S.run.cpOver = true; store.saveRun(); }
    if (CP.timer) { clearInterval(CP.timer); CP.timer = 0; }
    if (PLAY) PLAY.hands(null);
    cpSay(say, why);
  }
  /** You pressed a button: the controls are yours. */
  function cpKeys() { if (CP.on) cpStop('You have the controls.', 'Carry on lets the Coach go on from here.'); }
  async function cpStart(fresh) {
    if (CP.on) return;
    if (!ensurePlay() || !store.ready) { cpSay('One moment…'); setTimeout(() => cpStart(fresh), 500); return; }   // the page is still opening
    if (S.run.cpOver || (!PLAY.inGame && !S.roster.length)) fresh = true;   // nothing to carry on: a new game, with a run of its own
    if (fresh) cpFresh();
    if (fresh || !PLAY.inGame) { if (!(await PLAY.playsStart(fresh))) { cpSay('Pick your game file first.'); return; } }
    Object.assign(CP, { on: true, over: false, busy: 0, thinking: false, last: '', why: null });
    CP.tries.clear();
    cpSay('Starting…');
    if (!CP.timer) CP.timer = setInterval(cpTick, 250);
  }
  /** A new run of the Coach's own. Its last three runs' logs and plans stay in this browser; older ones go, so they can't
   *  fill the storage your own page uses too. */
  function cpFresh() {
    try {
      const old = (S.run.no || 0) - 2, mine = new RegExp(`^${LS_KEY}:(?:runlog:run-|plans:)(\\d+)`);
      for (const k of Object.keys(localStorage)) { const m = mine.exec(k); if (m && +m[1] < old) localStorage.removeItem(k); }
    } catch (e) { /* storage blocked */ }
    S.roster = []; S.run = newRun((S.run.no || 0) + 1, { mode: 'normal' }); S.plans = {}; S.planBoss = null;
    S.run.skipped = [0];   // the rival's early battle on Route 22 can be walked around
    syncMode();   // Normal's teams and level caps (the page may have opened on the other difficulty)
    CP.hunts = {}; CP.healed = 0;
    store.saveRun();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cp]'); if (!b) return;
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
    cpSay(say);
    CP.busy = PLAY.hands(goal) || 0;
    CP.busyAt = Date.now();
  }
  async function cpTick() {
    if (!CP.on || CP.thinking || document.hidden) return;
    CP.thinking = true;
    try { await cpStep(); } catch (e) { cpStop('The Coach hit a snag in its own steps.', String(e && e.message || e).slice(0, 160)); if (typeof console !== 'undefined') console.warn('coach plays', e); }
    finally { CP.thinking = false; }
  }
  async function cpStep() {
    if (!PLAY || !PLAY.inGame) { cpStop('The game stopped.', null); return; }
    const L = GL.last;
    if (L && L.result === 'lost' && L.at !== CP.lostAt && S.run.balls) {
      CP.lostAt = L.at; GL.ask = null;
      cpStop(`The run is over: lost to ${L.t && L.t.b ? L.t.b.n : 'a wild Pokémon'}.`, `${S.roster.length} caught, ${S.roster.filter(m => m.box === 'dead').length} fainted.`, true); return;
    }
    if (GL.battle) { CP.busy = 0; cpBattle(); return; }
    CP.wild = null;
    if (CP.busy || cpBusy()) return;
    S.run.lvlAsked = capNow();   // it levels by itself (cpDecide): no need to ask
    if (GL.ask && GL.ask.kind !== 'lost') GL.ask = null;
    const w = await PLAY.look({ flags: [CPF.GRIND, CPF.DEX, ...CPF.CODES.map(c => c[1])], items: [[0, CPI.CANDY], [1, CPI.PARCEL]] });
    if (!CP.on || !w || GL.battle || CP.busy || cpBusy()) return;
    const title = !GL.st || GL.st.phase === 'title' || !w.me;
    if (title || !w.me.free) { cpTalk(title); return; }
    CP.waits = 0;
    cpDecide(w);
  }
  /** What to say to whoever is asking (the first line that fits; the row of the menu). */
  function cpAnswers() {
    const best = cpStarter(), gen = best ? best.gen : 1;
    return [['without any custom options', 1], ['option would you like to customize', [1, 3]], ['cheat code', 0],
      ['preference on which region', gen > 1 ? 0 : 1], ['instead of Kanto', Math.max(0, gen - 2)], ['nickname', 1], ['.', 0]];
  }
  /** The game is talking (or it's the title and Oak's welcome): through it. */
  function cpTalk(title) {
    if (title && !CP.titleAt) CP.titleAt = Date.now();
    cpDo(title ? 'Starting a new game…' : CP.say || 'Talking…', { kind: 'through', answers: cpAnswers(), type: CP.type && CP.type.length ? CP.type : ['Coach', 'Terry'], limit: 60 * 300 });
    CP.type = null;
  }
  /** The starter the Coach's tier list puts first (for this difficulty). */
  function cpStarter() {
    if (!TIERS || TIERS.error || !TIERS.starters) { loadTiers(); return null; }
    return TIERS.starters.slice().sort((a, b) => b.overall - a.overall)[0];
  }

  // ---------------- what to do next, from the game as it is ----------------
  function cpDecide(w) {
    const here = [w.me.g, w.me.n], at = m => here[0] === m[0] && here[1] === m[1];
    const party = GL.party.filter(Boolean), has = CPF.CODES.filter(c => !w.flags[c[1]]).map(c => c[0]);
    if (!cpStarter()) return;   // the tier list is on its way
    // the start: the codes typed at the console in the bedroom, the starter, the rival, the parcel
    if (!party.length) {
      if (has.length && at(CPM.ROOM)) {
        if (cpTried('codes:' + has.length, 5, 'The cheat codes didn’t take.')) return;
        CP.type = has; cpDo(`Typing in the cheat codes (${has.join(', ')})…`, { kind: 'look', x: 6, y: 5 }); return;
      }
      if (at(CPM.LAB)) { const s = cpStarter(); cpDo(`Taking ${s.name} as the starter…`, { kind: 'talk', id: 4 + s.ball }); return; }
      cpDo('Off to Professor Oak…', cpGo(CPM.ROUTE1, { x: 12, y: 36 })); return;
    }
    if (!w.flags[CPF.DEX]) {
      if (!w.items[CPI.PARCEL]) { cpDo(at(CPM.LAB) ? 'Out of the lab…' : 'To Viridian City for Oak’s parcel…', cpGo(CPM.MART)); return; }
      if (at(CPM.LAB)) cpDo('Giving Oak his parcel…', { kind: 'talk', id: 4 }); else cpDo('Taking the parcel back to Oak…', cpGo(CPM.LAB));
      return;
    }
    if (GL.st.badgeList && GL.st.badgeList.length) { cpStop('Through Brock! That’s as far as the Coach plays for now.', cpTally(), true); return; }
    // the Rare Candies the first code brings (the youngster in Viridian City), then everyone to the level cap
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
    for (const [area, map] of CP_CATCH) {
      if ((S.run.enc || {})[area] || (CP.hunts[area] || 0) >= 30) continue;
      if (!(GL.st.balls > 0)) break;
      if (cpWorn(0.35) && cpHeal(here)) return;
      if (at(map)) CP.hunts[area] = (CP.hunts[area] || 0) + 1;
      cpDo(`Looking for the first encounter on ${area}…`, { kind: 'hunt', g: map[0], n: map[1] }); return;
    }
    const f = CP_FIGHTS.find(x => !S.run.beaten.includes(x.bi)), b = f && D.bosses[f.bi];
    if (!f) { if (!cpTried('nofight', 20)) return; return; }
    if (cpReady(f, b, here)) return;
    if (f.id == null) { cpDo(`On the way through Viridian Forest: ${b.n} is next…`, cpGo(f.to)); return; }
    if (!at(f.to)) { cpDo(`To ${b.n}…`, cpGo(f.to)); return; }
    if (cpTried('talk:' + f.bi, 5, `${b.n} didn’t start a battle.`)) return;
    cpDo(`Challenging ${b.n}…`, { kind: 'talk', id: f.id });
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
  /** To the nearest Pokémon Center and its nurse. true when that's what it does now. */
  function cpHeal(here) {
    const north = S.run.beaten.includes(4) && S.run.enc['Viridian Forest'] || here[0] === 6 || (here[0] === 3 && here[1] === 2), c = north ? CPM.CENTER2 : CPM.CENTER1;
    if (cpTried('heal', 12, 'The Pokémon Center didn’t heal the team.')) return true;
    if (here[0] === c[0] && here[1] === c[1]) cpDo('Healing at the Pokémon Center…', { kind: 'talk', id: north ? 3 : 1 });
    else cpDo('To the Pokémon Center…', cpGo(c));
    return true;
  }
  /** Healed, planned and set up for the next fight. true while there's still something to do for that. */
  function cpReady(f, b, here) {
    const inForest = here[0] === 1 && here[1] === 0, second = f.bi === 4 && inForest;   // between the forest's two fights: only a worn team goes back
    if (second ? cpWorn(0.6) : cpHurt() && !(inForest && !cpWorn(0.6))) return cpHeal(here);
    CP.tries.delete('heal');
    const k0 = S.planBoss; S.planBoss = b.i; const key = planKey(); S.planBoss = k0;
    let res = null; try { res = planNowFor(key); } catch (e) { res = null; }
    if (!res) {
      if (cpTried('plan:' + b.i, 3, 'The fight plan failed.')) return true;
      cpSay(`Planning for ${b.n}…`); CP.planning = true;
      S.planBoss = b.i; lockPlan(b.i);
      runPlan(key, true).catch(() => {}).then(() => { CP.planning = false; });
      return true;
    }
    if (S.deep && S.deep.bi === b.i) { if (!CP.deepAt) CP.deepAt = Date.now(); if (Date.now() - CP.deepAt < 45000) { cpSay(`Planning for ${b.n}: a closer look…`); return true; } deepStop('coach plays'); }
    CP.deepAt = 0;
    const sig = b.i + '|' + key, done = CP.setups || (CP.setups = new Map());
    if (setupCan(res) && (done.get(sig) || 0) < 2) {
      done.set(sig, (done.get(sig) || 0) + 1);
      cpSay(`Setting the party up for ${b.n}…`); setupParty(res, b.i); return true;
    }
    return false;
  }

  // ---------------- in battle ----------------
  function cpBattle() {
    const B = GL.battle, st = GL.st;
    if (B.double) { cpStop('A double battle: the Coach doesn’t press for those yet.', null); return; }
    const wild = B.kind === 'wild';
    if (!wild) {
      cpSay(`Battling ${B.t && B.t.b ? B.t.b.n : 'a trainer'}…`);
      if (!GL.pilot) { if (CP.pilots !== B) { CP.pilots = B; CP.starts = 0; } if (++CP.starts > 40) { cpStop('The Coach is stuck in this battle.', null); return; } pilotStart(); return; }
      if (GL.pilot.paused) cpAnswer(GL.textNow);
      return;
    }
    if (GL.pilot) pilotStop(null);
    if (B.foeS == null || !GL.enemy[0]) return;
    const W = CP.wild && CP.wild.B === B ? CP.wild : (CP.wild = { B, id: 0, n: 0 });
    if (W.id) { if (Date.now() - W.at > 40000) W.id = 0; return; }
    const call = encounterCall(B.area, B.foeS, B.shiny, B.encOn, B.foePid), take = (call.kind === 'first' || call.kind === 'shiny') && st.balls > 0;
    cpSay(`${take ? 'Catching' : 'Running from'} a wild ${spName(B.foeS)}…`);
    const r = LIVE.pilotRule({ ctl: st.ctl, cb2: st.cb2, text: GL.textNow, still: Date.now() - GL.seenAt, act: { kind: take ? 'ball' : 'run' }, wait: false, sendIn: sendInPick(B) });
    if (!r) return;
    if (r.pause) { cpAnswer(r.pause); return; }
    if (!r.goal) return;
    if (++W.n > 120) { cpStop('The Coach is stuck in this battle.', null); return; }
    W.id = CP.pilot = PLAY.pilot(r.goal); W.at = Date.now();
    if (r.goal.kind === 'press') GL.seenAt = Date.now();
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
  cpPaint();
  setInterval(cpPaint, 1000);   // the game can stop or start from the page's other buttons
