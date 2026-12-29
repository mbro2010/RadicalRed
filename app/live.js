/* The Coach follows the game: what the Play screen's game thread reads from Radical Red's memory, decoded into the
 * Coach's own terms. Where you are (the map, as one of the Coach's areas), your party and PC boxes, whether a battle is
 * on and against whom, both sides of the battle as the game has them (HP, status, stat stages, the field), the battle's
 * text as it is shown, and how the battle ended.
 *
 * Addresses are Radical Red 4.1's (a FireRed base with CFRU), each checked in the running game: the save blocks behind
 * their pointers, gPlayerParty and gEnemyParty, gBattleMons, gBattlerPartyIndexes, gBattleTypeFlags,
 * gTrainerBattleOpponent_A, gBattleOutcome and gDisplayedStringBattle; the weather, terrain and side statuses are the
 * ones the game's own damage and AI code read when the Coach was checked against them.
 *
 * Works in the page and in Node (tests): createLive(D, SR) with the game data and the save reader (save.js). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createLive = factory;
})(typeof self !== 'undefined' ? self : this, function createLive(D, SR) {
  'use strict';

  /** Where the game thread reads (it sends these blocks; see app/emu/play-worker.js). */
  const ADDR = {
    SB1_PTR: 0x03005008, STORAGE_PTR: 0x03005010, CB2: 0x030030F4, MAIN_STATE: 0x03003529,
    FLAGS: 0x02022B4C, PARTY_N: 0x02024029, PARTY: 0x02024284, ENEMY: 0x0202402C,
    MONS: 0x02023BE4, BATTLERS_N: 0x02023BCC, PARTY_IDX: 0x02023BCE, OUTCOME: 0x02023E8A, OPP: 0x020386AE,
    WEATHER: 0x02023F1C, TERRAIN: 0x0203E028, SIDES: 0x02023DDE, TEXT: 0x0202298C,
    FIELD_TEXT: 0x02021D18,   // gStringVar4: the overworld's and the party menu's message (talking, Rare Candy, TMs)
    STATUS3: 0x02023DFC,      // gStatuses3, one word per battler: bits 11-12 are Yawn's countdown (2 when it hits, 1 = asleep at this turn's end)
    POCKETS: 0x0203988C,      // gBagPockets: { slots pointer, capacity } for items, key items, Poke Balls, TMs, berries
    TRIAL_FLAGS: 0x0203B25C,  // two bytes of the game's added flags (from 0x0203B054, a bit per flag): the trials' flags 0x1042-0x104E
  };
  /** The trials' flags in those two bytes (the trial scripts set them): 0x1042 while you pick Pokemon for a trial battle
   *  (Viridian, Cerulean), 0x104B for a rental battle (Celadon, Route 5), 0x1048 and 0x104E while you look at the six
   *  Pokemon a trial lends. */
  const TRIAL = { PICK: 0x0004, RENT: 0x0800, VIEW: 0x0100 | 0x4000 };
  /** What the game is doing (gMain.callback2). */
  const CB2 = { TITLE: 0x08078B9D, MAIN_MENU: 0x0800C2D5, OVERWORLD: 0x080565B5, BATTLE: 0x08011101, PARTY: 0x0811EBA1 };
  const FLAG = { DOUBLE: 0x1, LINK: 0x2, TRAINER: 0x8, SAFARI: 0x80, OLD_MAN: 0x200, GHOST: 0x8000 };
  /** What your side's battle controller does (gBattlerControllerFuncs[0], the status's `ctl`): takes input in the action
   *  menu (Fight, Bag, Pokemon, Run), takes input in the move menu, waits on the party menu (gMain's callback is then
   *  CB2.PARTY), sits idle (between messages, and under some messages that wait for a button: "X fainted!"), shows a
   *  message (and stays there while some wait for a button: "The wild X fainted!", "gained Exp. Points!"). */
  const CTL = { ACTION: 0x0802E439, MOVE: 0x0802EA11, PARTY: 0x08030685, IDLE: 0x0802E3B5, MSG: 0x08030611 };
  /** gBattleOutcome. */
  const OUTCOME = { 1: 'won', 2: 'lost', 3: 'drew', 4: 'ran', 5: 'teleported', 6: 'fled', 7: 'caught', 8: 'no-balls', 9: 'forfeited', 10: 'mon-teleported' };
  const MON_SIZE = 0x58, PARTY_SIZE = 100, BOX_MON = 80, BOXES = 14, PER_BOX = 30;

  // ---------------- the game's text ----------------
  const CH = {};
  '0123456789'.split('').forEach((c, i) => { CH[0xA1 + i] = c; });
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((c, i) => { CH[0xBB + i] = c; });
  'abcdefghijklmnopqrstuvwxyz'.split('').forEach((c, i) => { CH[0xD5 + i] = c; });
  Object.assign(CH, {
    0x00: ' ', 0x01: 'À', 0x02: 'Á', 0x03: 'Â', 0x04: 'Ç', 0x05: 'È', 0x06: 'É', 0x07: 'Ê', 0x08: 'Ë', 0x09: 'Ì', 0x0B: 'Î', 0x0C: 'Ï',
    0x0D: 'Ò', 0x0E: 'Ó', 0x0F: 'Ô', 0x10: 'Œ', 0x11: 'Ù', 0x12: 'Ú', 0x13: 'Û', 0x14: 'Ñ', 0x15: 'ß', 0x16: 'à', 0x17: 'á', 0x19: 'ç',
    0x1A: 'è', 0x1B: 'é', 0x1C: 'ê', 0x1D: 'ë', 0x1E: 'ì', 0x20: 'î', 0x21: 'ï', 0x22: 'ò', 0x23: 'ó', 0x24: 'ô', 0x25: 'œ', 0x26: 'ù',
    0x27: 'ú', 0x28: 'û', 0x29: 'ñ', 0x2D: '&', 0x2E: '+', 0x34: 'Lv', 0x35: '=', 0x36: ';', 0x51: '¿', 0x52: '¡', 0x5A: 'Í', 0x5B: '%',
    0x5C: '(', 0x5D: ')', 0x68: 'â', 0x6F: 'í', 0x85: '<', 0x86: '>', 0xAB: '!', 0xAC: '?', 0xAD: '.', 0xAE: '-', 0xAF: '·', 0xB0: '…',
    0xB1: '“', 0xB2: '”', 0xB3: '‘', 0xB4: '’', 0xB5: '♂', 0xB6: '♀', 0xB7: '₽', 0xB8: ',', 0xB9: '×', 0xBA: '/', 0xF0: ':',
    0xF1: 'Ä', 0xF2: 'Ö', 0xF3: 'Ü', 0xF4: 'ä', 0xF5: 'ö', 0xF6: 'ü',
  });
  // the bytes after a 0xFC control code that belong to it (colours, pauses, sounds...)
  const CTRL_ARGS = { 0x01: 1, 0x02: 1, 0x03: 1, 0x04: 3, 0x05: 1, 0x06: 1, 0x08: 1, 0x0B: 2, 0x0C: 1, 0x0D: 1, 0x0E: 1, 0x10: 2, 0x11: 1, 0x12: 1, 0x13: 1, 0x14: 1 };
  /** Game text to a string: line breaks (0xFE) and scrolls become spaces; control codes are dropped. */
  function text(b, start, max) {
    const o = start || 0, end = Math.min(b.length, o + (max || b.length));
    let s = '';
    for (let i = o; i < end; i++) {
      const x = b[i];
      if (x === 0xFF) break;
      if (x === 0xFC) { i += 1 + (CTRL_ARGS[b[i + 1]] || 0); continue; }
      if (x === 0xFD || x === 0xF7 || x === 0xF8 || x === 0xF9) { i++; continue; }
      if (x === 0xFE || x === 0xFA || x === 0xFB) { s += ' '; continue; }
      if (CH[x] != null) s += CH[x];
    }
    return s.replace(/\s+/g, ' ').trim();
  }

  /** What a line of battle text is: the prompt for your move ('prompt', with whose turn it is), a battle message
   *  ('msg'), or something else the battle screen also draws through the same buffer (a move name in the fight menu,
   *  PP, a name in the HP box): null. */
  function battleLine(s) {
    if (!s) return null;
    const p = /^What will (.+) do\?$/.exec(s);
    if (p) return { kind: 'prompt', who: p[1] };
    // battle messages are sentences: several words, ending with ! . ? or …
    if (!/\s/.test(s) || !/[!.?…]$/.test(s)) return null;
    if (/^(PP|TYPE)\b/.test(s)) return null;
    // a move name the fight menu wrote over the start of the prompt ("Scratcill Aaaa do?")
    if (/ do\?$/.test(s)) return null;
    return { kind: 'msg', text: s };
  }

  // ---------------- the Coach battles for you ----------------
  /** What the autopilot does now in a battle, from what the game shows. v: { ctl, cb2 (your battle controller and gMain's
   *  callback), text (the battle's message now), still (ms since ctl, cb2 and text last changed, or since its last press),
   *  act (the next step at the action menu: { kind: 'move', id } | { kind: 'switch', pid } | { kind: 'run' } |
   *  { kind: 'you', why } when it's yours to take; null while the advice is worked out), wait (the advice may still change:
   *  the played-out check is running), sendIn ({ pid } when yours is down and the party menu asks who's next) }.
   *  Returns { goal } for the game thread to carry out, { pause: question } when the game asks something that's yours to
   *  answer (a new move, a nickname), { stop: why } when the step is yours, or null to wait. A message the game leaves
   *  up for 1.5 seconds (it waits for a button: "X fainted!", the level-up box, the end of the battle) gets a B, which
   *  only moves messages on: the game's questions end with "?" and get none, except "Will you change Pokémon?" when a
   *  trainer sends the next one in (no: the next turn's advice covers switching). */
  function pilotRule(v) {
    const ctl = v.ctl, cb2 = v.cb2, text = v.text || '', still = v.still || 0;
    if (cb2 === CB2.BATTLE && (ctl === CTL.ACTION || ctl === CTL.MOVE)) {
      if (!v.act || v.wait) return null;
      if (v.act.kind === 'you') return { stop: v.act.why };
      return { goal: v.act };
    }
    // (v155) a switch the game refused leaves the party menu open (a hold: "can't be switched out!"): close it and pick again
    if (cb2 === CB2.PARTY && v.shut) return still >= 600 ? { goal: { kind: 'press', key: 'B' } } : null;
    if (cb2 === CB2.PARTY && ctl === CTL.PARTY) return v.sendIn ? { goal: { kind: 'switch', pid: v.sendIn.pid } } : null;
    if (cb2 !== CB2.BATTLE) return null;
    if (/\?$/.test(text) && !/ do\?$/.test(text)) {
      if (/change Pokémon\?$/.test(text)) return still >= 600 ? { goal: { kind: 'press', key: 'B' } } : null;
      return { pause: text };
    }
    return still >= 1500 ? { goal: { kind: 'press', key: 'B' } } : null;
  }

  // ---------------- a new move, and the Nature Change ----------------
  /** What a line of the game's text says about learning a move, in the battle's wording (a level-up in battle, or the
   *  evolution scene), the party menu's (Rare Candy, a TM) or the Move Relearner's:
   *   ask: the game offers `move` to `who`, who knows four already (it asks whether to forget one);
   *   delete?: the battle's "Delete a move to make room for…?" (who was named in the line before);
   *   which: it asks which move to forget (the summary screen comes up);
   *   stop?: whether to give up on the move (you said no);
   *   skipped, learned (forgot: the move it replaced, when the line says so), forgot: how it ended;
   *   grew: a level-up (lv).
   *  null for anything else. Names are as the game writes them (nicknames; move names cut to 12 letters). */
  function learnLine(s) {
    if (!s) return null;
    let m;
    if ((m = /^(.+?) is trying to learn (.+?)\.(?: But |$)/.exec(s))) return { kind: 'ask', who: m[1], move: m[2] };
    if ((m = /^(.+?) wants to learn the move (.+?)\. However,/.exec(s))) return { kind: 'ask', who: m[1], move: m[2] };
    if ((m = /^Delete (?:a|an older) move to make room for (.+)\?$/.exec(s))) return { kind: 'delete?', move: m[1] };
    if (/^Which move should be forgotten\?$/.test(s)) return { kind: 'which' };
    if ((m = /^Stop (?:learning|trying to teach) (.+)\?$/.exec(s))) return { kind: 'stop?', move: m[1] };
    if ((m = /^Give up trying to teach a new move to (.+)\?$/.exec(s))) return { kind: 'stop?', who: m[1] };
    if ((m = /^(.+?) did not learn (?:the move )?(.+)\.$/.exec(s))) return { kind: 'skipped', who: m[1], move: m[2] };
    if ((m = /^(.+?) learned the move (.+?) from a TM(?: and forgot the move (.+?))?\.$/.exec(s))) return { kind: 'learned', who: m[1], move: m[2], forgot: m[3] || null, tm: true };
    if ((m = /^(.+?) forgot (.+?)\. And\W*(.+?) learned (.+?)[.!]$/.exec(s))) return { kind: 'learned', who: m[3], move: m[4], forgot: m[2] };
    if ((m = /^(?:1, 2, and.*Poof! )?(.+?) forgot (?:how to use )?(.+?)\.(?: And\W*)?$/.exec(s))) return { kind: 'forgot', who: m[1], move: m[2] };
    if ((m = /^(.+?) learned (.+?)[.!]$/.exec(s))) return { kind: 'learned', who: m[1], move: m[2], forgot: null };
    if ((m = /^(.+?) (?:grew to|was elevated to) Lv\. ?(\d+)[.!]$/.exec(s))) return { kind: 'grew', who: m[1], lv: +m[2] };
    return null;
  }
  /** Radical Red's free Nature Change (in Pokémon Centers) talking: 'offer', 'pick' (which nature?), 'done'; else null. */
  function natureLine(s) {
    if (!s) return null;
    if (/change a Pok.mon.s nature free of charge/.test(s)) return 'offer';
    if (/^Which nature would you like\?/.test(s)) return 'pick';
    if (/the nature has been changed/.test(s)) return 'done';
    return null;
  }
  let SPECIES = null;
  /** The nature a Pokemon's stats show. The game works its stats out with the nature it uses, and the Nature Change may
   *  not touch the personality value the nature usually comes from: the personality's nature when the stats fit it, else
   *  the one they fit (the first neutral one when they show no nature), else the personality's (no stats yet). */
  function natureOf(m) {
    if (!SPECIES) SPECIES = new Map((D.species || []).map(x => [x.i, x]));
    const sp = SPECIES.get(m.s), st = m.stats, nats = D.natures || [];
    if (!sp || !sp.s || !st || !(m.lv >= 1) || !Array.isArray(m.iv) || !Array.isArray(m.ev)) return m.nat;
    const K = [['atk', 1], ['def', 2], ['spa', 3], ['spd', 4], ['spe', 5]];
    const fits = n => {
      const N = nats[n]; if (!N) return false;
      return K.every(([k, i]) => {
        const core = Math.floor((2 * sp.s[i] + m.iv[i] + Math.floor(m.ev[i] / 4)) * m.lv / 100);
        return Math.floor((core + 5) * (N.u === k ? 110 : N.d === k ? 90 : 100) / 100) === st[k];
      });
    };
    if (fits(m.nat)) return m.nat;
    for (let n = 0; n < nats.length; n++) if (fits(n)) return n;
    return m.nat;
  }

  // ---------------- the same Pokemon under a new personality ----------------
  let FAMILY = null;
  /** The first stage of a species' evolution family (a Mega form counts as its base form). */
  function familyOf(sid) {
    if (!FAMILY) {
      FAMILY = new Map();
      const parent = new Map();
      for (const [from, list] of Object.entries(D.evo || {})) for (const [to] of list) if (!parent.has(to)) parent.set(to, +from);
      for (const [from, list] of Object.entries(D.mega || {})) for (const [, to] of list) parent.set(to, +from);
      for (const sp of D.species || []) { let r = sp.i, guard = 0; while (parent.has(r) && guard++ < 6) r = parent.get(r); FAMILY.set(sp.i, r); }
    }
    return FAMILY.get(sid) || sid;
  }
  /** What a Pokemon keeps for good once it's met: its trainer's ID, and where, at what level and in which ball it was
   *  met. Radical Red's Nature Change gives a Pokemon a new personality value (the Coach's ID for it), so this is what
   *  still says which one it is. Null for a record from before the Coach read it. */
  function bornOf(g) {
    return g && g.ot != null && g.metAt != null ? [g.ot >>> 0, g.metAt | 0, g.metLv | 0, g.ball | 0] : null;
  }
  /** A personality's gender for a species: 'M', 'F', or null (genderless). */
  function genderOf(s, pid) {
    if (!SPECIES) SPECIES = new Map((D.species || []).map(x => [x.i, x]));
    const sp = SPECIES.get(s), gd = sp ? sp.gd : null;
    if (gd == null || gd === 255) return null;
    if (gd === 0) return 'M';
    if (gd === 254) return 'F';
    return ((pid >>> 0) & 0xFF) < gd ? 'F' : 'M';
  }
  /** Could `was` (a Pokemon in your run) be `now` (one in the game, or a later record of one) with a new personality?
   *  Where both know where it was met, that decides (with its family). A record from before
   *  then has to fit everything the Nature Change keeps: family, gender, the ability bit, IVs and nickname, and it has
   *  no more levels or EVs than now. */
  function sameMon(was, now) {
    if (!was || !now || !was.pid || !now.pid || was.pid === now.pid) return false;
    if (familyOf(was.s) !== familyOf(now.s)) return false;
    const a = was.born || bornOf(was), b = now.born || bornOf(now);
    // (v158) also at a lower level: a save from before its Nature Change and the levels since. Before, a team loaded from an
    // older save was added again beside the one your run had
    if (a && b) return a.join() === b.join();
    if ((was.lv || 0) > (now.lv || 0)) return false;
    if (((was.pid ^ now.pid) & 1) !== 0) return false;
    if (![was.s, now.s].some(s => genderOf(s, was.pid) === genderOf(s, now.pid))) return false;
    if (Array.isArray(was.iv) && Array.isArray(now.iv) && !was.ivGuess && !now.ivGuess && was.iv.join() !== now.iv.join()) return false;
    if (Array.isArray(was.ev) && Array.isArray(now.ev) && was.ev.some((v, i) => v > (now.ev[i] || 0))) return false;
    const nick = x => (x.nick || '').toLowerCase();
    return !nick(was) || !nick(now) || nick(was) === nick(now);
  }
  /** The Pokemon a party slot had a moment ago, now under a new personality: all a Nature Change leaves alone is the
   *  same (species, trainer, experience, IVs, EVs and moves). */
  function sameAsBefore(prev, g) {
    if (!prev || !g || !prev.pid || !g.pid || prev.pid === g.pid) return false;
    const eq = (a, b) => Array.isArray(a) && Array.isArray(b) && a.join() === b.join();
    return prev.s === g.s && prev.ot === g.ot && prev.exp != null && prev.exp === g.exp && eq(prev.iv, g.iv) && eq(prev.ev, g.ev) && eq(prev.mv, g.mv);
  }
  const byOrd = (a, b) => (a.ord || 0) - (b.ord || 0);
  /** Your run's Pokemon the game no longer has: in neither its party nor its PC (with the PC not read yet: last seen in
   *  your party, where a Nature Change takes them from). Not fainted ones, nor ones you said are different (`apart`:
   *  record keys). */
  function goneFrom(roster, partyPids, boxPids, boxRead, apart) {
    return roster.filter(x => x.pid && x.box !== 'dead' && !partyPids.has(x.pid) && !(apart && apart.has(x.key))
      && (boxRead ? !boxPids.has(x.pid) : x.box === 'party'));
  }
  /** The records of `g` (in the game, with a personality your run doesn't know) from before a Nature Change gave it
   *  a new one, oldest first; empty when it's new. `gone`: goneFrom's. */
  function rerolledFrom(g, gone) { return gone.filter(x => sameMon(x, g)).sort(byOrd); }
  /** Copies logged before the Coach knew a Nature Change keeps the Pokemon: a record the game has that the Coach took
   *  for new when it saw it (as a gift where you were, or "From your game"), and the records of it from before, which
   *  the game no longer has. [{ keep: the oldest of those, from: the one in the game, drop: the rest, then from }]. A
   *  record that could be either of two in the game is left alone. */
  function copiesToMerge(roster, inGame, gone, apart) {
    const fresh = roster.filter(y => y.pid && inGame(y.pid) && !(apart && apart.has(y.key)) && (/ \(gift\)$/.test(y.met || '') || y.met === 'From your game'));
    const fits = new Map(gone.map(x => [x, fresh.filter(y => (x.ord || 0) < (y.ord || 0) && sameMon(x, y))]));
    const out = [];
    for (const y of fresh.slice().sort(byOrd)) {
      const was = gone.filter(x => fits.get(x).length === 1 && fits.get(x)[0] === y).sort(byOrd);
      if (was.length) out.push({ keep: was[0], from: y, drop: was.slice(1).concat(y) });
    }
    return out;
  }

  // ---------------- small readers ----------------
  const u16 = (b, o) => b[o] | b[o + 1] << 8;
  const u32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
  const s16 = (b, o) => (u16(b, o) << 16) >> 16;

  /** A Pokemon's status from its status word: '', slp, psn, brn, frz (frostbite in Radical Red), par, tox; sleep turns. */
  function status1(w) {
    w = w >>> 0;
    if (w & 0x7) return { status: 'slp', sleep: w & 0x7 };
    if (w & 0x80) return { status: 'tox', toxic: (w >> 8) & 0xF };
    if (w & 0x8) return { status: 'psn' };
    if (w & 0x10) return { status: 'brn' };
    if (w & 0x20) return { status: 'frz' };
    if (w & 0x40) return { status: 'par' };
    return { status: '' };
  }
  /** Battle weather (temporary or for good) in the Coach's names. */
  function weather(w) {
    w = w & 0xFFFF;
    if (w & 0x7) return 'Rain';
    if (w & 0x18) return 'Sand';
    if (w & 0x60) return 'Sun';
    if (w & 0x180) return 'Snow';
    return null;
  }
  const TERRAIN = { 1: 'Electric', 2: 'Grassy', 3: 'Misty', 4: 'Psychic' };
  function terrain(t) { return TERRAIN[t & 0xFF] || null; }

  // ---------------- where you are ----------------
  let AREA_AT = null;
  /** The Coach's area for a map (group, number), or null for a map the Coach has no area for (a house, a gatehouse). */
  function areaAt(g, n) {
    if (!AREA_AT) {
      AREA_AT = new Map();
      for (const a of D.areas || []) for (const p of a.parts || []) { const k = p.g + '.' + p.m; if (!AREA_AT.has(k)) AREA_AT.set(k, a.n); }
    }
    const k = g + '.' + n;
    if (AREA_AT.has(k)) return AREA_AT.get(k);
    const l = learnedMaps()[k];   // (Dec 14, v68) another map of a split route, learned from a wild Pokémon met there
    return l && (D.areas || []).some(a => a.n === l) ? l : null;
  }
  // (Dec 14, v68) Route 2, Route 4 and Diglett's Cave are several maps in the game under one name; rrdata.json lists
  // only some of them. A wild battle on one it doesn't list names the area by the game's map section (coach/follow.js),
  // and that map is kept here on this device, so walking there again shows the route by its name.
  const MAP_KEY = 'rr-coach-maps-v1';
  let LEARNED = null;
  function learnedMaps() {
    if (!LEARNED) {
      LEARNED = {};
      try { if (typeof localStorage !== 'undefined') LEARNED = JSON.parse(localStorage.getItem(MAP_KEY) || '{}') || {}; } catch (e) { LEARNED = {}; }
    }
    return LEARNED;
  }
  /** Remember a map the data doesn't list as part of an area. Never changes a map the data has. */
  function learnMap(g, n, area) {
    if (g == null || n == null || !area || !(D.areas || []).some(a => a.n === area)) return false;
    areaAt(0, 0);   // builds the data's table
    const k = g + '.' + n, L = learnedMaps();
    if (AREA_AT.has(k) || L[k] === area) return false;
    L[k] = area;
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(MAP_KEY, JSON.stringify(L)); } catch (e) { /* kept for this visit */ }
    return true;
  }

  // ---------------- what the game thread sends ----------------
  /** The status block: { cb2, ib, flags, sb1Ok, g, n, partyN, outcome, opp, nb, idx, wx, terrain, sides, badges } as
   *  plain numbers. What the game is doing: 'title' (the title screen or the Continue menu), 'battle', 'overworld' (or a
   *  menu on top of it), or 'other'. */
  function phase(st) {
    if (!st) return 'other';
    if (st.cb2 === CB2.TITLE || st.cb2 === CB2.MAIN_MENU) return 'title';
    if (st.cb2 === CB2.BATTLE || st.ib) return 'battle';
    if (!st.sb1Ok) return 'other';
    return 'overworld';
  }
  /** The badges earned (0 Boulder .. 7 Earth) from the badge flags byte. */
  function badges(byte) { const out = []; for (let k = 0; k < 8; k++) if (byte >> k & 1) out.push(k); return out; }

  /** One party Pokemon with what the party slot adds: current HP, max HP, status, the stats the game computed. */
  function partyMon(b, o) {
    const m = SR.readMon(b, o, true);
    if (!m) return null;
    const st = status1(u32(b, o + 80));
    m.status = st.status; if (st.sleep) m.sleep = st.sleep; if (st.toxic) m.toxic = st.toxic;
    m.stats = { hp: u16(b, o + 88), atk: u16(b, o + 90), def: u16(b, o + 92), spe: u16(b, o + 94), spa: u16(b, o + 96), spd: u16(b, o + 98) };
    m.otid = u32(b, o + 4);
    // the nature it battles with: what its stats show (a Nature Change may leave the personality's nature behind)
    m.pidNat = m.nat;
    m.nat = natureOf(m);
    return m;
  }
  /** Your party: up to `n` Pokemon in party order (eggs and empty slots are null). */
  function party(b, n) {
    const out = [];
    const count = Math.max(0, Math.min(6, n == null ? 6 : n));
    for (let i = 0; i < count; i++) out.push(b.length >= (i + 1) * PARTY_SIZE ? partyMon(b, i * PARTY_SIZE) : null);
    return out;
  }
  /** The other side's party: slots until the first empty one (the game leaves its count at 0 in wild battles). Each
   *  keeps its party slot as pi. (Dec 13, v64) Two trainers battling you together keep their Pokemon in slots 0-2 (the
   *  first trainer) and 3-5 (the partner): when the first has fewer than three (Lass Ann's two), slots 3-5 are read too,
   *  so the partner's Pokemon (Gentleman Brooks') aren't lost. partner: a trainer double battle (only then). */
  function enemyParty(b, partner) {
    const out = [];
    const at = i => (b.length >= (i + 1) * PARTY_SIZE ? partyMon(b, i * PARTY_SIZE) : null);
    let i = 0;
    for (; i < 6; i++) { const m = at(i); if (!m) break; m.pi = i; out.push(m); }
    if (partner && i > 0 && i < 3) for (let k = 3; k < 6; k++) { const m = at(k); if (!m) break; m.pi = k; out.push(m); }
    return out;
  }
  /** Where the enemy party slot pi (gBattlerPartyIndexes) is in the list enemyParty read (-1: not read). */
  function enemyAt(enemy, pi) { return (enemy || []).findIndex((g, i) => (g.pi != null ? g.pi : i) === pi); }
  /** The PC: every Pokemon in the boxes with its box (1-14) and slot. A box Pokemon's data must add up to its checksum,
   *  so a slot the game uses for something else is never read as a Pokemon. */
  function boxes(b) {
    const out = [];
    for (let bx = 0; bx < BOXES; bx++) for (let j = 0; j < PER_BOX; j++) {
      const o = 4 + (bx * PER_BOX + j) * BOX_MON;
      if (o + BOX_MON > b.length) break;
      if (!checksumOk(b, o)) continue;
      const m = SR.readMon(b, o, false);
      if (m) out.push(Object.assign(m, { boxNo: bx + 1, slot: j }));
    }
    return out;
  }
  /** A box or party Pokemon's 48 bytes of data add up to the checksum stored with it (as written, or decrypted). */
  function checksumOk(b, o) {
    const pid = u32(b, o), otid = u32(b, o + 4);
    if (!pid && !otid) return false;
    const want = u16(b, o + 28);
    const sum = key => { let s = 0; for (let i = 0; i < 48; i += 4) { const v = (u32(b, o + 32 + i) ^ key) >>> 0; s += (v & 0xFFFF) + (v >>> 16); } return s & 0xFFFF; };
    return sum(0) === want || sum((pid ^ otid) >>> 0) === want;
  }

  /** One battler as the battle has it: species, HP, level, stat stages (0 is neutral here), moves and their PP, item,
   *  status; personality to match it to a party slot. */
  function battler(b, k) {
    const o = k * MON_SIZE;
    if (b.length < o + MON_SIZE) return null;
    const stage = i => b[o + 0x18 + i] - 6;
    const mv = [0, 1, 2, 3].map(i => u16(b, o + 0x0C + 2 * i));
    const st = status1(u32(b, o + 0x4C));
    return {
      s: u16(b, o), hp: u16(b, o + 0x28), lv: b[o + 0x2A], maxHp: u16(b, o + 0x2C), item: u16(b, o + 0x2E) || null,
      stats: { atk: u16(b, o + 2), def: u16(b, o + 4), spe: u16(b, o + 6), spa: u16(b, o + 8), spd: u16(b, o + 0xA) },
      boosts: { atk: stage(1), def: stage(2), spe: stage(3), spa: stage(4), spd: stage(5), acc: stage(6), eva: stage(7) },
      mv: mv.filter(Boolean), pp: [0, 1, 2, 3].map(i => b[o + 0x24 + i]).slice(0, mv.filter(Boolean).length),
      types: [b[o + 0x21], b[o + 0x22]], abilityId: b[o + 0x20], pid: u32(b, o + 0x48),
      status: st.status, sleep: st.sleep || 0, toxic: st.toxic || 0, status2: u32(b, o + 0x50),
      confused: !!(u32(b, o + 0x50) & 0x7),
    };
  }

  // the game's type numbers (Fairy is 23 in Radical Red; 9 is the typeless "???")
  const TYPE_NAME = ['Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', '???', 'Fire', 'Water',
    'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'];
  TYPE_NAME[23] = 'Fairy';
  /** What the battle keeps on each battler besides its gBattleMons entry (the worker's bx, play-worker.js battleExtras):
   *  the move it used last, the move a rampage or a two-turn move holds it to (gLockedMoves), the move its Choice item
   *  holds it to, and from gDisableStructs its disabled move and the turns left, its Encore move and turns left, Taunt's
   *  turns left, the turns its charge lasts (Charge, Electromorphosis, Wind Power: 1 = it ends this turn) and its
   *  Substitute's HP; then the boss AI's switching cooldown (gNewBS->ai.switchingCooldown: above 0 the turn after a
   *  Pokemon comes in, when most of its switch checks don't run), and the move the AI expected it to use the turn
   *  before (gNewBS + 0x20E: it won't switch in a teammate to absorb a move it expected last turn too if that move
   *  wasn't used), and whether the AI chose to pivot instead of switching it (gNewBS->ai.goodToPivot, which Radical Red
   *  never clears: that spot no longer switches by choice) and the Pokemon it means to pivot to (party index, or null).
   *  Move 0 (and the game's 0xFFFF) is none. null when the buffer is short; an older one without the cooldown reads it
   *  as 0. */
  function battleExtras(b) {
    if (!b || b.length < 0xA0) return null;
    const mv = (o) => { const id = u16(b, o); return id && id !== 0xFFFF ? id : null; };
    const out = [];
    for (let k = 0; k < 4; k++) {
      const d = 0x28 + k * 0x1C;
      out.push({
        lastMove: mv(2 * k), lockedMove: mv(0x20 + 2 * k), choiceMove: mv(0x98 + 2 * k),
        disabledMove: mv(d + 4), disableTurns: b[d + 0x0B] & 0xF, encoreMove: mv(d + 6), encoreTurns: b[d + 0x0E] & 0xF,
        subHp: b[d + 0x0A], tauntTurns: b[d + 0x13] & 0xF, chargeTurns: b[d + 0x12] & 0xF,
        swCooldown: b.length >= 0xA4 ? b[0xA0 + k] : 0,
        // what the AI expected this battler to use against the one across from it, the turn before
        aiPredPrev: b.length >= 0xC4 ? mv(0xA4 + 8 * k + 2 * (k ^ 1)) : null,
        goodToPivot: b.length >= 0xCA ? !!(b[0xC5] & (1 << k)) : false,
        pivotTo: b.length >= 0xCA && b[0xC6 + k] < 6 ? b[0xC6 + k] : null,
        flashFire: b.length >= 0xCE ? !!(b[0xCA + k] & 1) : null,   // (v136) a Fire move set its Flash Fire off
      });
    }
    return out;
  }
  /** A battler's state beyond its stats, from the game's flags and the extras above, as plain facts for the simulator
   *  (sim.js fromGame): status2 (Torment 0x80000000, Substitute 0x01000000, a recharge after Hyper Beam 0x400000, held
   *  by a move 0x1000 with a rampage's uses left in 0xC00) and status3 (up in the air 0x40, under ground 0x80, under
   *  water 0x40000, vanished by Phantom Force or Shadow Force 0x02000000, charged 0x200: its next Electric move hits
   *  twice as hard), and its types as the battle has them now. (v155) What keeps it in, too: a binding move's turns left
   *  (status2 0xE000, Fire Spin: seen in the game), Mean Look and the like (0x04000000), Ingrain (status3 0x400); and Leech
   *  Seed (status3 0x4, the battler it feeds in 0x3). */
  function volatileOf(bm, x, st3) {
    if (!bm) return null;
    const s2 = bm.status2 >>> 0, s3 = (st3 || 0) >>> 0;
    const v = {
      torment: !!(s2 & 0x80000000), recharge: !!(s2 & 0x400000), sub: s2 & 0x01000000 ? Math.max(1, (x && x.subHp) || 0) : 0,
      held: s2 & 0x1000 && x ? x.lockedMove : null, rampage: (s2 >>> 10) & 3,
      invuln: s3 & 0x40 ? 'air' : s3 & 0x80 ? 'under' : s3 & 0x40000 ? 'water' : s3 & 0x02000000 ? 'gone' : null,
      focus: !!(s2 & 0x00100000),   // (v156) Focus Energy
      destinyBond: !!(s2 & 0x02000000), cursed: !!(s2 & 0x10000000),   // (v136)
      bound: (s2 >>> 13) & 7, trapped: !!(s2 & 0x04000000), rooted: !!(s3 & 0x400), seededBy: s3 & 4 ? s3 & 3 : null,   // (v155)
      charged: s3 & 0x200 ? Math.max(1, (x && x.chargeTurns) || 0) : 0,
      types: [...new Set((bm.types || []).map(t => TYPE_NAME[t]).filter(t => t && t !== '???'))], s: bm.s,
    };
    if (x) Object.assign(v, {
      lastMove: x.lastMove, choiceMove: x.choiceMove, taunt: x.tauntTurns,
      encore: x.encoreMove ? x.encoreTurns : 0, encoreMove: x.encoreTurns ? x.encoreMove : null,
      disabled: x.disableTurns ? x.disabledMove : null, disableTurns: x.disabledMove ? x.disableTurns : 0,
      swCooldown: x.swCooldown || 0, aiPredPrev: x.aiPredPrev || null,
    }, x.flashFire == null ? null : { flashFire: x.flashFire });
    return v;
  }

  /** Your party in the order a battle counts it. While the battle's party menu is open, Radical Red keeps the party in
   *  the menu's order (the Pokémon that's out first) and puts it back when the menu closes; the battle's indexes (who is
   *  out) count in the order the party had when the battle began. keys: the personalities in that order (null: none yet);
   *  menuOpen: the party menu is open now. A party holding the same Pokémon comes back in the battle's order; any other
   *  party is taken as it is, and its order becomes the battle's unless the menu is open. Returns { party, keys }. */
  function battleOrder(p, keys, menuOpen) {
    const k = p.map(g => (g ? String(g.pid) : '-'));
    if (new Set(k).size !== k.length) return { party: p, keys };
    const same = keys && keys.length === k.length && keys.slice().sort().join() === k.slice().sort().join();
    if (!same) return { party: p, keys: menuOpen ? keys || null : k };
    const at = new Map(k.map((x, i) => [x, p[i]]));
    return { party: keys.map(x => at.get(x)), keys };
  }

  /** The trainer you're fighting, as one of the Coach's fights: the game's trainer number names it; the team it sent
   *  confirms it. Bosses first (a leader is also listed among the route trainers of its town), then route trainers.
   *  Returns { bi, b, match } (match: how many of the game's Pokemon are in the Coach's team for it, by species) or
   *  null for a trainer the Coach doesn't have. */
  function trainerFor(id, enemy) {
    if (!id) return null;
    const list = D.bosses.filter(b => b.id === id);
    if (!list.length) return null;
    const have = (enemy || []).map(m => m.s);
    const score = b => {
      const sets = [b.party || [], b.np || []].map(p => p.map(m => m.s));
      return Math.max(...sets.map(s => have.filter(x => s.includes(x)).length));
    };
    list.sort((x, y) => (x.route ? 1 : 0) - (y.route ? 1 : 0) || score(y) - score(x));
    let b = list[0];
    // (v83) a trainer fought only alongside a partner (Ariana with Archer): the paired fight is the partner's entry
    if (b.partOf != null && D.bosses[b.partOf]) b = D.bosses[b.partOf];
    return { bi: b.i, b, match: score(b), of: have.length };
  }

  // ---------------- the trials' Pokemon: only lent ----------------
  /** What the trials lend you (rrdata side.trials, from data/trials.json): a key for each lent Pokemon's set as the trial
   *  hands it out (species, level, its moves in any order), each trial by its map ("group.number"), and the trials'
   *  trainers (only the trials battle with them). */
  function loans() {
    if (loans.v) return loans.v;
    const trials = ((D.side && D.side.trials) || []).filter(t => Array.isArray(t.rentals) && t.rentals.length);
    const keys = new Set(), byMap = new Map(), trs = new Set();
    for (const t of trials) {
      for (const r of t.rentals) keys.add(loanKey(r.s, r.lv, r.mv));
      if (t.m) byMap.set(t.m, t);
      if (t.tr) trs.add(t.tr);
    }
    return (loans.v = { keys, byMap, trs });
  }
  const loanKey = (s, lv, mv) => s + '/' + lv + '/' + (mv || []).filter(Boolean).slice().sort((a, b) => a - b).join(',');
  /** Whether a Pokemon (in the party, the PC, or logged in a run) has a set that a trial lends. */
  const lentSet = m => !!m && loans().keys.has(loanKey(m.s, m.lv, m.mv));

  /** Decodes a status block's numbers (what the game thread sends as st). */
  function decodeStatus(st) {
    const out = Object.assign({}, st);
    out.phase = phase(st);
    out.area = out.phase === 'overworld' || out.phase === 'battle' ? areaAt(st.g, st.n) : null;
    out.trainer = !!(st.flags & FLAG.TRAINER);
    out.double = !!(st.flags & FLAG.DOUBLE);
    out.ghost = !!(st.flags & FLAG.GHOST);   // (v83) the Pokémon Tower's scripted battles
    out.result = OUTCOME[st.outcome] || null;
    out.wxRaw = st.wx || 0;
    out.wx = weather(st.wx || 0);
    out.terrainName = terrain(st.terrain || 0);
    out.badgeList = badges(st.badges || 0);
    // side statuses: Reflect and Light Screen on your side (0) and theirs (1)
    const sides = st.sides || [0, 0];
    out.screens = sides.map(v => ({ reflect: !!(v & 0x1), light: !!(v & 0x2) }));
    // each battler's Yawn countdown (0: not drowsy)
    out.yawn = (st.st3 || [0, 0, 0, 0]).map(v => (v >>> 11) & 3);
    out.soon = st.soon || [0, 0, 0, 0];   // (v162) turns until a Future Sight comes down on each spot
    // the Poke Balls you carry (the ball pocket's item IDs; null: the bag couldn't be read yet)
    out.balls = Array.isArray(st.balls) ? st.balls.filter(id => D.items[id] && / Ball$/.test(D.items[id].n)).length : null;
    // (v70) the bag's Items and Berries pockets: a Map of item ID -> count (null: the bag couldn't be read yet)
    out.bag = Array.isArray(st.bag) ? st.bag.filter(x => Array.isArray(x) && D.items[x[0]]).reduce((m, [id, n]) => m.set(id, (m.get(id) || 0) + Math.max(1, Math.min(n, 999))), new Map()) : null;
    // (v86) the TM Case: the TMs you have (indexes into D.tms, HMs after the 120 TMs; null: it couldn't be read yet)
    out.tmCase = Array.isArray(st.tmc) ? st.tmc.reduce((set, id) => { const x = /^(TM|HM)(\d+)$/.exec((D.items[id] || {}).n || ''); if (x) set.add(x[1] === 'TM' ? +x[2] - 1 : 119 + +x[2]); return set; }, new Set()) : null;
    // a trial's flags: picking its Pokemon for a battle, a rental battle, looking at what it lends
    const xf = st.xf || 0;
    out.trial = { pick: !!(xf & TRIAL.PICK), rent: !!(xf & TRIAL.RENT), view: !!(xf & TRIAL.VIEW) };
    return out;
  }

  return {
    ADDR, CB2, CTL, FLAG, OUTCOME, TRIAL, MON_SIZE, PARTY_SIZE, pilotRule,
    text, battleLine, learnLine, natureLine, natureOf, status1, weather, terrain, areaAt, learnMap, phase, badges, partyMon, party,
    enemyParty, enemyAt, boxes, checksumOk, battler, battleExtras, volatileOf, battleOrder, TYPE_NAME, trainerFor, decodeStatus, loans, lentSet, u16, u32, s16,
    familyOf, bornOf, genderOf, sameMon, sameAsBefore, goneFrom, rerolledFrom, copiesToMerge,
  };
});
