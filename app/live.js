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
  };
  /** What the game is doing (gMain.callback2). */
  const CB2 = { TITLE: 0x08078B9D, MAIN_MENU: 0x0800C2D5, OVERWORLD: 0x080565B5, BATTLE: 0x08011101 };
  const FLAG = { DOUBLE: 0x1, LINK: 0x2, TRAINER: 0x8, SAFARI: 0x80, OLD_MAN: 0x200, GHOST: 0x8000 };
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
    return AREA_AT.get(g + '.' + n) || null;
  }

  // ---------------- what the game thread sends ----------------
  /** The status block: { cb2, ib, flags, g, n, x, y, partyN, outcome, opp, nb, idx, wx, terrain, sides, badges } as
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
    return m;
  }
  /** Your party: up to `n` Pokemon in party order (eggs and empty slots are null). */
  function party(b, n) {
    const out = [];
    const count = Math.max(0, Math.min(6, n == null ? 6 : n));
    for (let i = 0; i < count; i++) out.push(b.length >= (i + 1) * PARTY_SIZE ? partyMon(b, i * PARTY_SIZE) : null);
    return out;
  }
  /** The other side's party: slots until the first empty one (the game leaves its count at 0 in wild battles). */
  function enemyParty(b) {
    const out = [];
    for (let i = 0; i < 6 && b.length >= (i + 1) * PARTY_SIZE; i++) { const m = partyMon(b, i * PARTY_SIZE); if (!m) break; out.push(m); }
    return out;
  }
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
    const b = list[0];
    return { bi: b.i, b, match: score(b), of: have.length };
  }

  /** Decodes a status block's numbers (what the game thread sends as st). */
  function decodeStatus(st) {
    const out = Object.assign({}, st);
    out.phase = phase(st);
    out.area = out.phase === 'overworld' || out.phase === 'battle' ? areaAt(st.g, st.n) : null;
    out.trainer = !!(st.flags & FLAG.TRAINER);
    out.double = !!(st.flags & FLAG.DOUBLE);
    out.result = OUTCOME[st.outcome] || null;
    out.wxRaw = st.wx || 0;
    out.wx = weather(st.wx || 0);
    out.terrainName = terrain(st.terrain || 0);
    out.badgeList = badges(st.badges || 0);
    // side statuses: Reflect and Light Screen on your side (0) and theirs (1)
    const sides = st.sides || [0, 0];
    out.screens = sides.map(v => ({ reflect: !!(v & 0x1), light: !!(v & 0x2) }));
    return out;
  }

  return {
    ADDR, CB2, FLAG, OUTCOME, MON_SIZE, PARTY_SIZE,
    text, battleLine, status1, weather, terrain, areaAt, phase, badges, partyMon, party, enemyParty, boxes, checksumOk,
    battler, trainerFor, decodeStatus, u16, u32, s16,
  };
});
