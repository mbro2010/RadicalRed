// The live game reader (app/live.js): what the Play screen's game thread reads from the game's memory, decoded into the
// Coach's terms. Every byte here is made up in the test (text, Pokemon records, battlers, a status block), so no game
// file is needed; the layouts are the ones the reader documents.
const { D, SR, test, assert, sid, mid } = require('./lib');
const LIVE = require('../app/live.js')(D, SR);

// ---------------- helpers ----------------
const w16 = (b, o, v) => { b[o] = v & 255; b[o + 1] = v >> 8 & 255; };
const w32 = (b, o, v) => { w16(b, o, v & 0xFFFF); w16(b, o + 2, v >>> 16); };
/** A string in the game's own text encoding, ended with 0xFF. Only what the tests use: letters, digits, space, ! ? . ’ - , … é */
function enc(s) {
  const out = [];
  for (const c of s) {
    const k = c.charCodeAt(0);
    if (c >= 'A' && c <= 'Z') out.push(0xBB + k - 65);
    else if (c >= 'a' && c <= 'z') out.push(0xD5 + k - 97);
    else if (c >= '0' && c <= '9') out.push(0xA1 + k - 48);
    else if (c === ' ') out.push(0x00);
    else if (c === '\n') out.push(0xFE);
    else out.push({ '!': 0xAB, '?': 0xAC, '.': 0xAD, '’': 0xB4, '-': 0xAE, ',': 0xB8, '…': 0xB0, 'é': 0x1B, '¶': 0xFB }[c]);   // ¶: a new page
  }
  out.push(0xFF);
  return out;
}
const ORDERS = ['GAEM', 'GAME', 'GEAM', 'GEMA', 'GMAE', 'GMEA', 'AGEM', 'AGME', 'AEGM', 'AEMG', 'AMGE', 'AMEG', 'EGAM', 'EGMA', 'EAGM', 'EAMG', 'EMGA', 'EMAG', 'MGAE', 'MGEA', 'MAGE', 'MAEG', 'MEGA', 'MEAG'];
/** Writes one Pokemon record at o: the 80 bytes every Pokemon has (as Radical Red writes them, or encrypted the vanilla
 *  way), plus the party part (status, level, HP, stats) when party is given. Returns the checksum it stored. */
function putMon(b, o, m, party) {
  w32(b, o, m.pid); w32(b, o + 4, m.otid);
  if (m.nick) enc(m.nick).slice(0, 10).forEach((x, i) => { b[o + 8 + i] = x; });
  const sub = new Uint8Array(48), order = m.encrypted ? ORDERS[m.pid % 24] : 'GAEM', at = k => 12 * order.indexOf(k);
  w16(sub, at('G'), m.s); w16(sub, at('G') + 2, m.item || 0); w32(sub, at('G') + 4, m.exp || 1000); sub[at('G') + 10] = m.ball || 0;
  sub[at('M') + 1] = m.metAt || 0; w16(sub, at('M') + 2, m.metLv || 0);
  m.mv.forEach((id, k) => w16(sub, at('A') + 2 * k, id));
  const [hp, atk, def, spa, spd, spe] = m.iv || [31, 31, 31, 31, 31, 31];
  w32(sub, at('M') + 4, (hp | atk << 5 | def << 10 | spe << 15 | spa << 20 | spd << 25) >>> 0);
  const [ehp, eatk, edef, espa, espd, espe] = m.ev || [0, 0, 0, 0, 0, 0];
  [ehp, eatk, edef, espe, espa, espd].forEach((v, i) => { sub[at('E') + i] = v; });
  let sum = 0;
  for (let i = 0; i < 48; i += 2) sum += sub[i] | sub[i + 1] << 8;
  w16(b, o + 28, m.badSum ? (sum + 1) & 0xFFFF : sum & 0xFFFF);
  const key = m.encrypted ? (m.pid ^ m.otid) >>> 0 : 0;
  for (let i = 0; i < 48; i += 4) w32(b, o + 32 + i, ((sub[i] | sub[i + 1] << 8 | sub[i + 2] << 16 | sub[i + 3] << 24) ^ key) >>> 0);
  if (party) {
    w32(b, o + 80, party.status || 0);
    b[o + 84] = party.lv; w16(b, o + 86, party.hp); w16(b, o + 88, party.maxHp);
    const st = party.stats || {};
    ['atk', 'def', 'spe', 'spa', 'spd'].forEach((k, i) => w16(b, o + 90 + 2 * i, st[k] || 0));
  }
  return sum & 0xFFFF;
}

// ---------------- text ----------------
test('live: game text decodes, with line breaks as spaces and control codes dropped', () => {
  const b = new Uint8Array([
    ...enc('What will\nAaaa do?').slice(0, -1),   // no end byte yet
    0xFF, 0xBB, 0xBB,                             // anything after the end byte is not read
  ]);
  assert(LIVE.text(b) === 'What will Aaaa do?', 'prompt text: ' + LIVE.text(b));
  // a colour change (0xFC 0x01 + 1 byte) and a text-speed pause (0xFC 0x08 + 1 byte) inside the text, and a placeholder (0xFD + 1)
  const c = new Uint8Array([0xFC, 0x01, 0x02, ...enc('The').slice(0, -1), 0x00, 0xFC, 0x08, 0x10, 0xFD, 0x02, ...enc(' used Tackle!')]);
  assert(LIVE.text(c) === 'The used Tackle!', 'control codes: ' + LIVE.text(c));
  // start and max: read a window of the buffer only
  const d = new Uint8Array([0xBB, 0xBC, 0xBD, 0xBE, 0xFF]);
  assert(LIVE.text(d, 1, 2) === 'BC', 'window: ' + LIVE.text(d, 1, 2));
  assert(LIVE.text(new Uint8Array([0xFF])) === '', 'empty');
});

test('live: battle lines: the move prompt, battle messages, and what the battle screen also draws (ignored)', () => {
  const p = LIVE.battleLine('What will Gator do?');
  assert(p && p.kind === 'prompt' && p.who === 'Gator', 'prompt');
  const m = LIVE.battleLine('The opposing Corphish used Harden!');
  assert(m && m.kind === 'msg' && m.text === 'The opposing Corphish used Harden!', 'message');
  assert(LIVE.battleLine('It’s super effective!').kind === 'msg', 'message with an apostrophe');
  assert(LIVE.battleLine('Scratch') === null, 'a move name in the fight menu');
  assert(LIVE.battleLine('PP 35/35') === null, 'PP');
  assert(LIVE.battleLine('TYPE/NORMAL') === null, 'type box');
  assert(LIVE.battleLine('Scratcill Aaaa do?') === null, 'a move name written over the prompt');
  assert(LIVE.battleLine('Corphish Lv7') === null, 'a name in the HP box (no end mark)');
  assert(LIVE.battleLine('') === null && LIVE.battleLine(null) === null, 'nothing');
});

// ---------------- status, weather, terrain, badges ----------------
// ---------------- a new move, and the Nature Change ----------------
test('live: the game offering a move, in the battle, party menu (Rare Candy, TMs) and Move Relearner wordings', () => {
  // the lines as the game shows them (its own line breaks), names filled in the way the game fills them
  const L = s => LIVE.learnLine(LIVE.text(new Uint8Array(enc(s))));
  const eq = (s, want) => { const got = L(s); assert(JSON.stringify(got) === JSON.stringify(want), s.replace(/\n/g, ' ') + ' -> ' + JSON.stringify(got)); };
  // battle (a level-up, or the evolution scene)
  eq('Gator grew to\nLv. 8!', { kind: 'grew', who: 'Gator', lv: 8 });
  eq('Gator is trying to\nlearn Rage.', { kind: 'ask', who: 'Gator', move: 'Rage' });
  eq('But, Gator can’t learn\nmore than four moves.', null);
  eq('Delete a move to make\nroom for Rage?', { kind: 'delete?', move: 'Rage' });
  eq('1, 2, and… … … Poof!', null);
  eq('Gator forgot\nScratch.', { kind: 'forgot', who: 'Gator', move: 'Scratch' });
  eq('Gator learned\nRage!', { kind: 'learned', who: 'Gator', move: 'Rage', forgot: null });
  eq('Stop learning\nRage?', { kind: 'stop?', move: 'Rage' });
  eq('Gator did not learn\nRage.', { kind: 'skipped', who: 'Gator', move: 'Rage' });
  // party menu: Rare Candy and TMs
  eq('Gator was elevated to\nLv. 14.', { kind: 'grew', who: 'Gator', lv: 14 });
  eq('Gator wants to learn the\nmove Bite.\nHowever, Gator already\nknows four moves.\nShould a move be deleted and\nreplaced with Bite?', { kind: 'ask', who: 'Gator', move: 'Bite' });
  eq('Which move should be forgotten?', { kind: 'which' });
  eq('1, 2, and… … … Poof!\nGator forgot how to\nuse Scratch.\nAnd...', { kind: 'forgot', who: 'Gator', move: 'Scratch' });
  eq('Stop trying to teach\nBite?', { kind: 'stop?', move: 'Bite' });
  eq('Gator did not learn the\nmove Bite.', { kind: 'skipped', who: 'Gator', move: 'Bite' });
  eq('Gator learned the move\nBite from a TM.', { kind: 'learned', who: 'Gator', move: 'Bite', forgot: null, tm: true });
  eq('Gator learned the move\nBite from a TM and forgot\nthe move Scratch.', { kind: 'learned', who: 'Gator', move: 'Bite', forgot: 'Scratch', tm: true });
  // the Move Relearner
  eq('Gator is trying to learn\nBite.\nBut Gator can’t learn more\nthan four moves.\nDelete an older move to make\nroom for Bite?', { kind: 'ask', who: 'Gator', move: 'Bite' });
  eq('Give up trying to teach a new\nmove to Gator?', { kind: 'stop?', who: 'Gator' });
  eq('Gator forgot Scratch.\nAnd…\nGator\nlearned Bite.', { kind: 'learned', who: 'Gator', move: 'Bite', forgot: 'Scratch' });
  // the rest of a battle is not about moves to learn
  for (const s of ['What will Gator do?', 'Gator used Scratch!', 'The wild Smoliv fainted!', 'Gator gained 17 Exp. Points!', 'Scratch', 'PP', 'Gator and Bite are not\ncompatible.']) eq(s, null);
});
test('live: the Nature Change talking: the offer, which nature, done', () => {
  const N = s => LIVE.natureLine(LIVE.text(new Uint8Array(enc(s))));
  assert(N('We can change a Pokémon’s nature\nfree of charge! Interested?') === 'offer', 'offer');
  assert(N('Which nature would you like?') === 'pick', 'pick');
  // the lines as the ROM has them (a new page before "We hope"); "Sure thing!" and "One second…" come between
  assert(N('Thank you, the nature has been\nchanged!¶We hope to see you again!') === 'done', 'done');
  assert(N('Sure thing!') === null && N('One second…') === null, 'the lines in between are the page’s to keep');
  assert(N('Welcome to our Pokémon Center!') === null, 'other talk');
});
test('live: the nature a Pokemon battles with comes from the stats the game worked out', () => {
  // a Lv 8 Totodile with a Quiet personality (+Sp. Atk, -Speed); its stats as the game shows them
  const iv = [0, 17, 28, 21, 8, 30], ev = [0, 0, 0, 2, 0, 0], s = sid('Totodile'), quiet = D.natures.findIndex(n => n.n === 'Quiet'), adamant = D.natures.findIndex(n => n.n === 'Adamant');
  const at = (stats, pidNat) => {
    const b = new Uint8Array(100);
    putMon(b, 0, { pid: pidNat + 25 * 1000, otid: 0x1234, s, mv: [mid('Scratch')], iv, ev, exp: 300 }, { lv: 8, hp: 26, maxHp: 26, stats });
    return LIVE.party(b, 1)[0];
  };
  const m = at({ atk: 16, def: 17, spa: 14, spd: 13, spe: 12 }, quiet);
  assert(m.nat === quiet && m.pidNat === quiet, 'stats that fit its personality: ' + m.nat);
  // the same personality, but stats worked out with Adamant (+Attack, -Sp. Atk): the Nature Change was used
  const c = at({ atk: 17, def: 17, spa: 11, spd: 13, spe: 14 }, quiet);
  assert(c.nat === adamant && c.pidNat === quiet, 'stats of another nature win: ' + c.nat);
  // stats no nature explains (not worked out yet): the personality's
  const z = at({ atk: 99, def: 1, spa: 1, spd: 1, spe: 1 }, quiet);
  assert(z.nat === quiet, 'no fit: the personality nature, ' + z.nat);
  // neutral stats from a personality that isn't neutral: the first neutral nature
  const n = at({ atk: 16, def: 17, spa: 13, spd: 13, spe: 14 }, quiet);
  assert(D.natures[n.nat] && !D.natures[n.nat].u, 'neutral stats read as a neutral nature: ' + n.nat);
});

test('live: status word: sleep turns, poison, burn, frostbite, paralysis, toxic count', () => {
  assert(LIVE.status1(0).status === '', 'healthy');
  const s = LIVE.status1(3); assert(s.status === 'slp' && s.sleep === 3, 'sleep 3');
  assert(LIVE.status1(0x8).status === 'psn', 'poison');
  assert(LIVE.status1(0x10).status === 'brn', 'burn');
  assert(LIVE.status1(0x20).status === 'frz', 'frostbite');
  assert(LIVE.status1(0x40).status === 'par', 'paralysis');
  const t = LIVE.status1(0x80 | 2 << 8); assert(t.status === 'tox' && t.toxic === 2, 'toxic, second turn');
  assert(LIVE.status1((0x80000000 | 0x40) >>> 0).status === 'par', 'high bits do not matter');
});

test('live: weather (temporary and for good), terrain and badges', () => {
  for (const [w, want] of [[0, null], [0x1, 'Rain'], [0x2, 'Rain'], [0x4, 'Rain'], [0x8, 'Sand'], [0x10, 'Sand'], [0x20, 'Sun'], [0x40, 'Sun'], [0x80, 'Snow'], [0x100, 'Snow']]) {
    assert(LIVE.weather(w) === want, `weather 0x${w.toString(16)}: ${LIVE.weather(w)}`);
  }
  // the Coach treats 0x154 as weather for good (rain 0x4, sand 0x10, sun 0x40, hail 0x100): set by the map, not a move
  assert([0x4, 0x10, 0x40, 0x100].every(w => w & 0x154) && [0x1, 0x2, 0x8, 0x20, 0x80].every(w => !(w & 0x154)), 'for-good mask');
  assert(LIVE.terrain(0) === null && LIVE.terrain(1) === 'Electric' && LIVE.terrain(2) === 'Grassy' && LIVE.terrain(3) === 'Misty' && LIVE.terrain(4) === 'Psychic', 'terrain');
  assert(LIVE.terrain(0x101) === 'Electric', 'terrain reads the low byte');
  assert(LIVE.badges(0).length === 0 && LIVE.badges(0b101).join() === '0,2' && LIVE.badges(0xFF).join() === '0,1,2,3,4,5,6,7', 'badges');
});

// ---------------- where you are, what the game is doing ----------------
test('live: map to Coach area; what the game is doing', () => {
  assert(LIVE.areaAt(3, 19) === 'Route 1', 'Route 1: ' + LIVE.areaAt(3, 19));
  assert(LIVE.areaAt(1, 0) === 'Viridian Forest' && LIVE.areaAt(1, 127) === 'Viridian Forest', 'both parts of Viridian Forest');
  assert(LIVE.areaAt(255, 255) === null, 'a map the Coach has no area for');
  // every map part of every area leads back to an area (the first area that lists it)
  for (const a of D.areas) for (const p of a.parts || []) assert(LIVE.areaAt(p.g, p.m), `part ${p.g}.${p.m} of ${a.n}`);
  const { CB2 } = LIVE;
  assert(LIVE.phase(null) === 'other', 'nothing yet');
  assert(LIVE.phase({ cb2: CB2.TITLE }) === 'title' && LIVE.phase({ cb2: CB2.MAIN_MENU }) === 'title', 'title and Continue menu');
  assert(LIVE.phase({ cb2: CB2.BATTLE }) === 'battle' && LIVE.phase({ cb2: CB2.OVERWORLD, ib: 1 }) === 'battle', 'battle');
  assert(LIVE.phase({ cb2: CB2.OVERWORLD, sb1Ok: true }) === 'overworld', 'overworld');
  assert(LIVE.phase({ cb2: CB2.OVERWORLD, sb1Ok: false }) === 'other', 'save block not readable yet');
});

test('live: a status block decodes into area, battle kind, outcome, weather, terrain, badges and screens', () => {
  const { CB2, FLAG } = LIVE;
  const st = LIVE.decodeStatus({ cb2: CB2.BATTLE, ib: 1, sb1Ok: true, g: 3, n: 19, flags: FLAG.TRAINER | FLAG.DOUBLE, outcome: 1, wx: 0x40 | 0x20, terrain: 2, badges: 0b11, sides: [0x1, 0x2] });
  assert(st.phase === 'battle' && st.area === 'Route 1', 'phase and area');
  assert(st.trainer && st.double, 'trainer double battle');
  assert(st.result === 'won', 'outcome');
  assert(st.wxRaw === 0x60 && st.wx === 'Sun' && (st.wxRaw & 0x154) === 0x40, 'weather, raw bits kept for the for-good check');
  assert(st.terrainName === 'Grassy', 'terrain');
  assert(st.badgeList.join() === '0,1', 'badges');
  assert(st.screens[0].reflect && !st.screens[0].light && !st.screens[1].reflect && st.screens[1].light, 'Reflect yours, Light Screen theirs');
  const wild = LIVE.decodeStatus({ cb2: CB2.BATTLE, sb1Ok: true, g: 1, n: 0, flags: 0, outcome: 7 });
  assert(!wild.trainer && !wild.double && wild.result === 'caught' && wild.area === 'Viridian Forest' && wild.wx === null && wild.wxRaw === 0, 'wild catch');
  const title = LIVE.decodeStatus({ cb2: CB2.TITLE, g: 3, n: 19 });
  assert(title.phase === 'title' && title.area === null && title.result === null, 'no area on the title screen');
  for (const [k, v] of Object.entries(LIVE.OUTCOME)) assert(LIVE.decodeStatus({ outcome: +k }).result === v, 'outcome ' + k);
  // Yawn's countdown: bits 11-12 of each battler's status word 3 (2 when it hits, 1 on the turn it falls asleep)
  const yawn = LIVE.decodeStatus({ cb2: CB2.BATTLE, sb1Ok: true, g: 1, n: 0, flags: 0, st3: [0x0800, 0x1000 | 0x4, 0, 0] });
  assert(yawn.yawn.join() === '1,2,0,0', 'Yawn countdown: ' + yawn.yawn.join());
  assert(LIVE.decodeStatus({ cb2: CB2.BATTLE, sb1Ok: true, g: 1, n: 0, flags: 0 }).yawn.join() === '0,0,0,0', 'no status word 3: no Yawn');
  // the Poke Balls you carry: the ball pocket's item IDs, kept only when they are balls; null when the bag wasn't read
  const ball = id => +Object.keys(D.items).find(k => D.items[k].n === id);
  assert(LIVE.decodeStatus({ cb2: CB2.OVERWORLD, sb1Ok: true, g: 3, n: 19, balls: [ball('Poké Ball'), ball('Great Ball'), 0x8001] }).balls === 2, 'two kinds of ball');
  assert(LIVE.decodeStatus({ cb2: CB2.OVERWORLD, sb1Ok: true, g: 3, n: 19, balls: [] }).balls === 0, 'no balls');
  assert(LIVE.decodeStatus({ cb2: CB2.TITLE }).balls === null, 'bag not read');
});

test('live: the trials’ flags decode from the two bytes of added flags the game thread sends', () => {
  const { CB2 } = LIVE;
  const at = xf => LIVE.decodeStatus({ cb2: CB2.OVERWORLD, sb1Ok: true, g: 5, n: 2, xf }).trial;
  const none = at(0);
  assert(!none.pick && !none.rent && !none.view, 'no trial');
  assert(at(0x0004).pick && !at(0x0004).rent && !at(0x0004).view, 'flag 0x1042: picking Pokemon for a trial battle');
  assert(at(0x0800).rent && !at(0x0800).pick, 'flag 0x104B: a rental battle');
  assert(at(0x0100).view && at(0x4000).view && at(0x4100).view, 'flags 0x1048 and 0x104E: looking at what a trial lends');
  const next = at(0x0002 | 0x0008 | 0x0200 | 0x1000 | 0x8000);
  assert(!next.pick && !next.rent && !next.view, 'the flags beside them are not the trials’');
  const old = LIVE.decodeStatus({ cb2: CB2.OVERWORLD, sb1Ok: true, g: 5, n: 2 }).trial;
  assert(!old.pick && !old.rent && !old.view, 'a status block without the flags');
});

test('live: a Pokemon a trial lends is known by its set (species, level, moves in any order), not by species alone', () => {
  const L = LIVE.loans();
  assert([...L.trs].sort((a, b) => a - b).join() === '5,6,7,14', 'the trials’ trainers: ' + [...L.trs].join());
  assert(['5.2', '7.8', '10.14', '17.0'].every(m => L.byMap.has(m)), 'each trial by its map');
  let n = 0;
  for (const t of D.side.trials) for (const r of t.rentals) {
    // as the game holds it: four move slots, empty ones 0, in any order
    assert(LIVE.lentSet({ s: r.s, lv: r.lv, mv: r.mv.slice().reverse().concat([0, 0, 0, 0]).slice(0, 4) }), `${t.area}: lent ${r.s}`);
    n++;
  }
  assert(n === 24, 'six from each of the four trials: ' + n);
  // Viridian's Skarmory as the game's party holds it, beside one of your own
  const sk = D.side.trials.find(t => t.area === 'Viridian City').rentals.find(r => r.s === sid('Skarmory'));
  assert(sk && sk.lv === 5, 'Viridian lends a level 5 Skarmory');
  const b = new Uint8Array(LIVE.PARTY_SIZE * 6);
  putMon(b, 0, { pid: 0x2468ACE1, otid: 0x00011357, s: sk.s, mv: sk.mv }, { lv: 5, hp: 20, maxHp: 20 });
  putMon(b, LIVE.PARTY_SIZE, { pid: 0x2468ACE3, otid: 0x00011357, s: sk.s, mv: [mid('Peck'), mid('Leer')] }, { lv: 5, hp: 20, maxHp: 20 });
  const p = LIVE.party(b, 2);
  assert(p[0] && p[0].s === sk.s && p[0].lv === 5, 'read back');
  assert(LIVE.lentSet(p[0]), 'the trial’s Skarmory');
  assert(!LIVE.lentSet(p[1]), 'a Skarmory of your own (its own moves)');
  assert(!LIVE.lentSet(Object.assign({}, p[0], { lv: 6 })), 'the same moves at another level');
  assert(!LIVE.lentSet(Object.assign({}, p[0], { s: sid('Pidgey') })), 'the same moves on another species');
  assert(!LIVE.lentSet(null), 'nothing');
});

// ---------------- Pokemon: party, enemy party, PC ----------------
test('live: party Pokemon with HP, status and the stats the game computed; both record layouts', () => {
  const b = new Uint8Array(LIVE.PARTY_SIZE * 6);
  putMon(b, 0, { pid: 0x12345679, otid: 0xABCDEF01, s: sid('Totodile'), mv: [mid('Scratch'), mid('Leer')], iv: [0, 17, 28, 21, 8, 30], ev: [4, 0, 0, 0, 0, 252], nick: 'Gator' },
    { lv: 6, hp: 16, maxHp: 22, status: 0x40, stats: { atk: 13, def: 13, spe: 11, spa: 10, spd: 10 } });
  putMon(b, LIVE.PARTY_SIZE, { pid: 0x0BADBEE4, otid: 1, s: sid('Pidgey'), mv: [mid('Tackle')], encrypted: true }, { lv: 5, hp: 0, maxHp: 19, status: 3 });
  const p = LIVE.party(b, 3);
  assert(p.length === 3, 'one entry per counted slot');
  const [a, c] = p;
  assert(a && a.s === sid('Totodile') && a.lv === 6 && a.hp === 16 && a.maxHp === 22, 'first: species, level, HP');
  assert(a.status === 'par' && a.stats.atk === 13 && a.stats.spe === 11 && a.stats.hp === 22, 'status and stats');
  assert(a.iv.join() === '0,17,28,21,8,30' && a.ev.join() === '4,0,0,0,0,252', 'IVs and EVs in hp atk def spa spd spe order');
  assert(a.nick === 'Gator' && a.pid === 0x12345679 && a.otid === 0xABCDEF01, 'nickname, personality, trainer id');
  assert(c && c.s === sid('Pidgey') && c.hp === 0 && c.status === 'slp' && c.sleep === 3, 'second (encrypted): fainted, asleep');
  assert(p[2] === null, 'empty slot');
  assert(LIVE.party(b, 0).length === 0 && LIVE.party(b, 9).length === 6, 'count is clamped to 0..6');
});

test('live: the enemy party ends at its first empty slot (wild battles leave the count at 0)', () => {
  const b = new Uint8Array(LIVE.PARTY_SIZE * 6);
  putMon(b, 0, { pid: 77, otid: 5, s: sid('Corphish'), mv: [mid('Bubble'), mid('Harden')] }, { lv: 7, hp: 23, maxHp: 23 });
  putMon(b, LIVE.PARTY_SIZE, { pid: 78, otid: 5, s: sid('Treecko'), mv: [mid('Pound')] }, { lv: 8, hp: 24, maxHp: 24 });
  putMon(b, LIVE.PARTY_SIZE * 3, { pid: 79, otid: 5, s: sid('Pidgey'), mv: [mid('Tackle')] }, { lv: 3, hp: 1, maxHp: 1 });   // after a gap
  const e = LIVE.enemyParty(b);
  assert(e.length === 2 && e[0].s === sid('Corphish') && e[1].s === sid('Treecko') && e[1].lv === 8, 'two, in order');
  assert(LIVE.enemyParty(new Uint8Array(10)).length === 0, 'short buffer');
});

test('live: PC boxes read only records that add up to their checksum, with box and slot', () => {
  const b = new Uint8Array(4 + 14 * 30 * 80);
  const at = (box, slot) => 4 + ((box - 1) * 30 + slot) * 80;
  putMon(b, at(1, 0), { pid: 7, otid: 9, s: sid('Geodude'), mv: [mid('Tackle')] });
  putMon(b, at(1, 5), { pid: 0x2468ACE1, otid: 0x13579BDF, s: sid('Oddish'), mv: [mid('Absorb')], encrypted: true });
  putMon(b, at(3, 29), { pid: 11, otid: 9, s: sid('Zubat'), mv: [mid('Leech Life')] });
  putMon(b, at(2, 0), { pid: 12, otid: 9, s: sid('Rattata'), mv: [mid('Tackle')], badSum: true });   // not a Pokemon
  const bx = LIVE.boxes(b);
  assert(bx.length === 3, 'three good records: ' + bx.length);
  const by = s => bx.find(m => m.s === sid(s));
  assert(by('Geodude').boxNo === 1 && by('Geodude').slot === 0, 'box 1 slot 0');
  assert(by('Oddish').boxNo === 1 && by('Oddish').slot === 5, 'encrypted record');
  assert(by('Zubat').boxNo === 3 && by('Zubat').slot === 29, 'last slot of box 3');
  assert(!by('Rattata'), 'bad checksum is skipped');
  const one = new Uint8Array(80);
  putMon(one, 0, { pid: 1, otid: 2, s: sid('Pidgey'), mv: [mid('Tackle')] });
  assert(LIVE.checksumOk(one, 0), 'checksum as written');
  assert(!LIVE.checksumOk(new Uint8Array(80), 0), 'an empty slot is never a Pokemon');
});

// ---------------- battlers ----------------
test('live: a battler: species, HP, level, stats, stat stages, moves and PP, item, status, confusion', () => {
  const S = LIVE.MON_SIZE, b = new Uint8Array(S * 2), o = S;   // battler 1 (the foe's first slot)
  w16(b, o, sid('Corphish'));
  [20, 25, 15, 18, 16].forEach((v, i) => w16(b, o + 2 + 2 * i, v));   // atk def spe spa spd
  [mid('Bubble'), mid('Harden'), 0, 0].forEach((v, i) => w16(b, o + 0x0C + 2 * i, v));
  [6, 6, 8, 6, 6, 6, 5, 6].forEach((v, i) => { b[o + 0x18 + i] = v; });   // hp atk def+2 spe spa spd acc-1 eva
  b[o + 0x20] = 4; b[o + 0x21] = 11; b[o + 0x22] = 11;
  b[o + 0x24] = 30; b[o + 0x25] = 29;
  w16(b, o + 0x28, 17); b[o + 0x2A] = 7; w16(b, o + 0x2C, 23); w16(b, o + 0x2E, 0);
  w32(b, o + 0x48, 0xCAFEBABE); w32(b, o + 0x4C, 0x40); w32(b, o + 0x50, 0x2);
  const x = LIVE.battler(b, 1);
  assert(x.s === sid('Corphish') && x.hp === 17 && x.maxHp === 23 && x.lv === 7 && x.item === null, 'basics');
  assert(x.stats.atk === 20 && x.stats.def === 25 && x.stats.spe === 15 && x.stats.spa === 18 && x.stats.spd === 16, 'stats');
  assert(x.boosts.atk === 0 && x.boosts.def === 2 && x.boosts.acc === -1 && x.boosts.eva === 0, 'stat stages, 0 neutral');
  assert(x.mv.join() === [mid('Bubble'), mid('Harden')].join() && x.pp.join() === '30,29', 'moves and PP');
  assert(x.status === 'par' && x.confused && x.pid === 0xCAFEBABE && x.types.join() === '11,11', 'status, confusion, personality, types');
  assert(LIVE.battler(b, 0).s === 0 && !LIVE.battler(b, 0).confused, 'an empty battler slot reads as species 0');
  assert(LIVE.battler(b, 2) === null, 'past the end');
});

// ---------------- which fight ----------------
test('live: the trainer number names the Coach fight; the team sent confirms it (bosses first, then route trainers)', () => {
  // the app adds the route trainers after the bosses at start-up (route: true); do the same on a copy
  const bosses = D.bosses.map(b => Object.assign({}, b));
  for (const [tid, t] of Object.entries(D.trainers)) bosses.push({ i: bosses.length, id: +tid, n: t.n, cls: t.cls, party: t.party, route: true });
  const L = require('../app/live.js')(Object.assign({}, D, { bosses }), SR);
  const brock = bosses.find(b => b.n === 'Brock' && !b.route);
  const hard = L.trainerFor(brock.id, brock.party.map(m => ({ s: m.s })));
  assert(hard && hard.bi === brock.i && hard.match === brock.party.length && hard.of === brock.party.length, 'Brock, Hardcore team');
  const normal = L.trainerFor(brock.id, brock.np.map(m => ({ s: m.s })));
  assert(normal && normal.bi === brock.i && normal.match === brock.np.length, 'Brock, Normal team');
  const lass = bosses.find(b => b.route && b.party.length >= 2);
  const r = L.trainerFor(lass.id, lass.party.map(m => ({ s: m.s })));
  assert(r && r.bi === lass.i && r.b.route && r.match === lass.party.length, 'a route trainer');
  assert(L.trainerFor(0, []) === null && L.trainerFor(65000, []) === null, 'no trainer, or one the Coach does not have');
  // a leader also listed among its town's route trainers: the boss wins, whatever the order in the list
  const twin = { i: bosses.length, id: brock.id, n: 'Brock', cls: 'Leader', party: brock.party, route: true };
  const L2 = require('../app/live.js')(Object.assign({}, D, { bosses: [twin, ...bosses] }), SR);
  assert(L2.trainerFor(brock.id, brock.party.map(m => ({ s: m.s }))).bi === brock.i, 'boss before its route copy');
});

// ---------------- the battle's extras: what the game holds each battler to ----------------
test('live: the battle extras: last move, the move a rampage or a two-turn move holds, Choice lock, Disable, Encore, Taunt, Substitute', () => {
  const b = new Uint8Array(0xA0), d0 = 0x28, d1 = 0x28 + 0x1C;
  w16(b, 0, mid('Encore')); w16(b, 2, mid('Outrage'));               // gLastMoves: battler 0, battler 1
  w16(b, 0x22, mid('Outrage'));                                       // gLockedMoves: battler 1 is held to Outrage
  w16(b, d0 + 4, mid('Spark')); b[d0 + 0x0B] = 0x44;                  // Disable on Spark, 4 turns (the high nibble is the start value)
  w16(b, d0 + 6, mid('Low Kick')); b[d0 + 0x0E] = 0x32;               // Encore on Low Kick, 2 turns left of 3
  b[d0 + 0x0A] = 27; b[d0 + 0x13] = 0x33;                             // a 27 HP substitute; Taunt, 3 turns
  w16(b, 0x98, mid('Spark')); w16(b, 0x9A, 0xFFFF);                   // Choice-locked moves: battler 0 Spark, battler 1 none
  b[d1 + 0x0E] = 0x30;                                                // battler 1: an Encore timer of 0 is no Encore
  const x = LIVE.battleExtras(b);
  assert(x.length === 4 && x[0].lastMove === mid('Encore') && x[1].lastMove === mid('Outrage') && x[1].lockedMove === mid('Outrage'), 'last and locked moves');
  assert(x[0].disabledMove === mid('Spark') && x[0].disableTurns === 4 && x[0].encoreMove === mid('Low Kick') && x[0].encoreTurns === 2, 'Disable and Encore');
  assert(x[0].subHp === 27 && x[0].tauntTurns === 3 && x[0].choiceMove === mid('Spark') && x[1].choiceMove === null, 'Substitute, Taunt, Choice (0xFFFF is none)');
  assert(x[1].encoreTurns === 0 && x[2].lastMove === null && x[3].lockedMove === null, 'nothing on the others');
  assert(LIVE.battleExtras(new Uint8Array(0x40)) === null, 'a short buffer reads as nothing');
  // gNewBS + 0x1C4 copied to 0xC4: an unused byte, the goodToPivot bits (one per battler), then pivotTo per battler (6 = none)
  const p = new Uint8Array(0xCA); p[0xC5] = 0x02; p[0xC6] = 6; p[0xC7] = 3; p[0xC8] = 6; p[0xC9] = 6;
  const px = LIVE.battleExtras(p);
  assert(px[1].goodToPivot === true && px[1].pivotTo === 3 && px[0].goodToPivot === false && px[0].pivotTo === null, 'pivot bit and target');
  assert(x[1].goodToPivot === false && x[1].pivotTo === null, 'an older, shorter buffer has no pivot');
  // as facts for the simulator
  const v0 = LIVE.volatileOf({ s: sid('Luxray'), status2: 0x80000000 | 0x01000000, types: [13, 17] }, x[0], 0x80000);
  assert(v0.torment && v0.sub === 27 && !v0.recharge && v0.held === null && v0.invuln === null, 'Torment and a Substitute from status2');
  assert(v0.encore === 2 && v0.encoreMove === mid('Low Kick') && v0.disabled === mid('Spark') && v0.disableTurns === 4 && v0.taunt === 3, 'Encore, Disable, Taunt');
  assert(v0.types.join() === 'Electric,Dark' && v0.s === sid('Luxray'), 'types by name');
  const v1 = LIVE.volatileOf({ s: sid('Dragonite'), status2: 0x1800, types: [16, 2] }, x[1], 0);
  assert(v1.held === mid('Outrage') && v1.rampage === 2, 'a rampage with two uses left (status2 0x1000 | 2 << 10)');
  const dig = LIVE.volatileOf({ s: sid('Garchomp'), status2: 0x1000, types: [16, 4] }, Object.assign({}, x[1], { lockedMove: mid('Dig') }), 0x80080);
  assert(dig.held === mid('Dig') && dig.rampage === 0 && dig.invuln === 'under', 'under ground (status3 0x80)');
  const vanish = LIVE.volatileOf({ s: sid('Gengar'), status2: 0x1000, types: [7, 3] }, x[1], 0x02000000);
  assert(vanish.invuln === 'gone' && LIVE.volatileOf({ s: 1, status2: 0, types: [0, 0] }, x[1], 0x40).invuln === 'air', 'vanished (0x02000000); in the air (0x40)');
  const beam = LIVE.volatileOf({ s: sid('Snorlax'), status2: 0x400000, types: [11, 11] }, null, 0);
  assert(beam.recharge && beam.types.join() === 'Water' && !('lastMove' in beam), 'a recharge; one type once; nothing more without the extras');
  assert(LIVE.volatileOf({ s: 1, status2: 0, types: [9, 9] }, null, 0).types.length === 0 && LIVE.volatileOf({ s: 1, status2: 0, types: [23, 8] }, null, 0).types.join() === 'Fairy,Steel', 'typeless; Fairy is 23');
});

test('live: the party in the battle\'s order while the battle\'s party menu has it in the menu\'s order', () => {
  const p = [{ pid: 11 }, { pid: 22 }, { pid: 33 }];
  const first = LIVE.battleOrder(p, null, false);
  assert(first.party === p && first.keys.join() === '11,22,33', 'the first look sets the order');
  const menu = LIVE.battleOrder([p[2], p[0], p[1]], first.keys, true);
  assert(menu.party.map(g => g.pid).join() === '11,22,33' && menu.keys === first.keys, 'the menu\'s order goes back to the battle\'s');
  assert(LIVE.battleOrder(p, null, true).keys === null, 'with the menu open at the first look, no order is taken');
  const caught = LIVE.battleOrder([p[0], p[1], p[2], { pid: 44 }], first.keys, false);
  assert(caught.party.length === 4 && caught.keys.join() === '11,22,33,44', 'a different party is taken as it is');
  const twin = [{ pid: 5 }, { pid: 5 }];
  assert(LIVE.battleOrder(twin, ['5', '5'], true).party === twin, 'two with one personality: left alone');
});

// ---------------- the same Pokemon under a new personality (Radical Red's Nature Change) ----------------
/** A personality with this nature, gender byte below or above the species' threshold, and ability bit. */
function pidWith(nature, female, bit, from) {
  for (let p = from || 0x1000; ; p++) if (p % 25 === nature && (p & 1) === bit && ((p & 0xFF) < 127) === female) return p;
}
test('live: each Pokemon comes with what a Nature Change keeps: trainer ID, where, at what level and in which ball it was met', () => {
  const b = new Uint8Array(LIVE.PARTY_SIZE);
  putMon(b, 0, { pid: 0x0BADF00D, otid: 0x12345678, s: sid('Pidgey'), mv: [mid('Tackle')], exp: 4321, metAt: 0x59, metLv: 3, ball: 4 }, { lv: 7, hp: 24, maxHp: 24 });
  const m = LIVE.party(b, 1)[0];
  assert(m.ot === 0x12345678 && m.metAt === 0x59 && m.metLv === 3 && m.ball === 4 && m.exp === 4321, 'read: ' + JSON.stringify([m.ot, m.metAt, m.metLv, m.ball, m.exp]));
  assert(LIVE.bornOf(m).join() === [0x12345678, 0x59, 3, 4].join(), 'its identity: ' + LIVE.bornOf(m));
  assert(LIVE.bornOf({ pid: 1, s: m.s }) === null, 'a record from before the reader knew: none');
});

test('live: a Nature Change\'s new personality is still the same Pokemon; a different one is not', () => {
  const s = sid('Pidgeotto'), iv = [31, 31, 31, 31, 31, 31], ev = [0, 0, 0, 0, 0, 0];
  const was = { key: 'mon-a', s, lv: 15, nat: 18, pid: pidWith(18, true, 0), iv, ev, nick: '', box: 'party', ord: 1, met: 'Route 9' };
  const now = { s, lv: 15, nat: 8, pid: pidWith(8, true, 0, was.pid + 1), iv, ev, nick: '' };
  assert(LIVE.sameMon(was, now), 'new nature, same gender and ability bit: the same one');
  assert(LIVE.sameMon(Object.assign({}, was, { s: sid('Pidgey'), lv: 12 }), now), 'it evolved and grew since: still the same');
  assert(!LIVE.sameMon(was, Object.assign({}, now, { pid: pidWith(8, false, 0) })), 'another gender: a different one');
  assert(!LIVE.sameMon(was, Object.assign({}, now, { pid: pidWith(8, true, 1) })), 'another ability bit: a different one');
  assert(!LIVE.sameMon(was, Object.assign({}, now, { lv: 14 })), 'fewer levels than before: a different one');
  assert(!LIVE.sameMon(was, Object.assign({}, now, { s: sid('Spearow') })), 'another family: a different one');
  assert(LIVE.sameMon(was, Object.assign({}, now, { ev: [0, 4, 0, 0, 0, 0] })), 'more EVs since is fine');
  assert(!LIVE.sameMon(Object.assign({}, was, { ev: [0, 8, 0, 0, 0, 0] }), now), 'EVs it has lost: a different one');
  assert(!LIVE.sameMon(Object.assign({}, was, { nick: 'Ace' }), Object.assign({}, now, { nick: 'Bolt' })), 'another nickname: a different one');
  assert(!LIVE.sameMon(was, Object.assign({}, now, { pid: was.pid })), 'the same personality is not a new one');
  // the party slot a moment ago: everything the Nature Change leaves alone is the same
  const before = { pid: was.pid, s, ot: 7, exp: 3375, iv, ev, mv: [mid('Gust'), mid('Quick Attack')] };
  const after = Object.assign({}, before, { pid: now.pid });
  assert(LIVE.sameAsBefore(before, after), 'the same slot, a new personality: the same one');
  assert(!LIVE.sameAsBefore(before, Object.assign({}, after, { exp: 3376 })), 'other experience: another one');
  assert(!LIVE.sameAsBefore(before, Object.assign({}, after, { mv: [mid('Gust')] })), 'other moves: another one');
  assert(!LIVE.sameAsBefore(before, before), 'the same personality: nothing changed');
  // where both know where it was met, that decides
  const born = [0x2222, 0x60, 9, 4];
  assert(LIVE.sameMon(Object.assign({}, was, { born }), Object.assign({}, now, { ot: 0x2222, metAt: 0x60, metLv: 9, ball: 4, pid: pidWith(8, false, 1) })), 'met in the same place: the same, whatever the personality says');
  assert(!LIVE.sameMon(Object.assign({}, was, { born }), Object.assign({}, now, { ot: 0x2222, metAt: 0x61, metLv: 9, ball: 4 })), 'met somewhere else: a different one');
});

test('live: copies logged before are merged into the one you have had longest; anything unsure is left alone', () => {
  const s = sid('Oddish'), iv = [31, 31, 31, 31, 31, 31], ev = [0, 0, 0, 0, 0, 0];
  const rec = (key, o) => Object.assign({ key, s, lv: 15, iv, ev, nick: '', box: 'box', died: null }, o);
  const first = rec('mon-1', { pid: pidWith(24, false, 1), nat: 24, lv: 6, met: 'Starter', ord: 1 });
  const second = rec('mon-2', { pid: pidWith(15, false, 1, first.pid + 1), nat: 15, met: 'Cerise Town (gift)', ord: 2 });
  const inGame = rec('mon-3', { pid: pidWith(20, false, 1, second.pid + 1), nat: 20, met: 'Cerise Town (gift)', ord: 3, box: 'party' });
  const other = rec('mon-4', { s: sid('Zubat'), pid: pidWith(3, false, 0), nat: 3, met: 'Route 9', ord: 4, box: 'party' });
  const dead = rec('mon-5', { pid: pidWith(5, false, 1), nat: 5, met: 'Route 8', ord: 0, box: 'dead' });
  const roster = [first, second, inGame, other, dead];
  const party = new Set([inGame.pid, other.pid]), box = new Set();
  const gone = LIVE.goneFrom(roster, party, box, true, new Set());
  assert(gone.map(r => r.key).join() === 'mon-1,mon-2', 'gone from the game: ' + gone.map(r => r.key));
  const groups = LIVE.copiesToMerge(roster, p => party.has(p) || box.has(p), gone, new Set());
  assert(groups.length === 1 && groups[0].keep === first && groups[0].from === inGame && groups[0].drop.map(r => r.key).join() === 'mon-2,mon-3',
    'one group, kept as the first record: ' + JSON.stringify(groups.map(g => [g.keep.key, g.from.key, g.drop.map(r => r.key)])));
  // the one the game has, seen fresh (its personality new to the run): the records it was, oldest first
  assert(LIVE.rerolledFrom(inGame, gone).map(r => r.key).join() === 'mon-1,mon-2', 'the records it was');
  // before the PC is read, only one last seen in the party can be gone
  const unread = LIVE.goneFrom(roster, party, box, false, new Set());
  assert(unread.length === 0, 'PC not read, none last seen in the party: none gone');
  // you said they're different: never merged
  assert(LIVE.copiesToMerge(roster, p => party.has(p), LIVE.goneFrom(roster, party, box, true, new Set(['mon-1', 'mon-2'])), new Set()).length === 0, 'kept apart');
  // a real catch (not logged as a gift) is never someone's copy
  const caught = Object.assign({}, inGame, { met: 'Route 9' });
  assert(LIVE.copiesToMerge([first, second, caught, other], p => party.has(p), gone, new Set()).length === 0, 'a catch stays its own');
  // two in the game it could be: left alone
  const twin = rec('mon-6', { pid: pidWith(20, false, 1, inGame.pid + 1), nat: 20, met: 'Cerise Town (gift)', ord: 5, box: 'party' });
  const both = new Set([inGame.pid, twin.pid, other.pid]);
  assert(LIVE.copiesToMerge(roster.concat(twin), p => both.has(p), gone, new Set()).length === 0, 'unsure: left alone');
});


test('live: the Coach battling for you: what it does at each point of a battle', () => {
  const { CB2, CTL } = LIVE;
  const at = o => LIVE.pilotRule(Object.assign({ cb2: CB2.BATTLE, ctl: CTL.IDLE, text: '', still: 0 }, o));
  const act = { kind: 'move', id: 33, label: 'Use Tackle' };
  // the action and move menus: the Coach's pick, once its played-out check is done
  assert(at({ ctl: CTL.ACTION, act }).goal === act, 'the pick at the action menu');
  assert(at({ ctl: CTL.MOVE, act }).goal === act, 'the pick at the move menu');
  assert(at({ ctl: CTL.ACTION, act, wait: true }) === null, 'waits for the check');
  assert(at({ ctl: CTL.ACTION }) === null, 'no pick yet: nothing pressed');
  assert(at({ ctl: CTL.ACTION, act: { kind: 'you', why: 'Throw a ball.' } }).stop === 'Throw a ball.', 'hands back what it does not do');
  // the party menu after a faint: who goes in
  assert(LIVE.pilotRule({ cb2: CB2.PARTY, ctl: CTL.PARTY, sendIn: { pid: 7 } }).goal.pid === 7, 'sends in the pick');
  assert(LIVE.pilotRule({ cb2: CB2.PARTY, ctl: CTL.PARTY }) === null, 'no pick: waits');
  // messages go on with B once they have stood still a moment
  assert(at({ text: 'Tackle missed!', still: 600 }) === null, 'not yet');
  assert(at({ text: 'Tackle missed!', still: 1500 }).goal.key === 'B', 'B to go on');
  // questions are yours, except keeping your Pokémon in when theirs faints
  assert(at({ text: 'Delete a move to make room for Tackle?' }).pause, 'a new move is your call');
  assert(at({ text: 'Give a nickname to the caught Mew?', still: 5000 }).pause, 'so is a nickname');
  assert(at({ text: 'Will you change Pokémon?', still: 300 }) === null && at({ text: 'Will you change Pokémon?', still: 600 }).goal.key === 'B', 'stays in');
  // outside a battle it does nothing
  assert(LIVE.pilotRule({ cb2: CB2.OVERWORLD, ctl: 0, text: 'Hello!', still: 9000, act }) === null, 'not in a battle');
});
