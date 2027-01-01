// Battle positions for checking the Coach's boss AI (app/ai.js) against the game's own AI (tools/game_ai.py).
//   NODE_PATH=... node tools/ai_cases.js data app/rrdata.json cases.json [hardcore|normal] [count] [seed] [max level cap] [--doubles]
// --doubles: the double battles instead, two of theirs against two of yours (one side sometimes down to one).
// A position: a singles boss fight, one of the boss's Pokemon out (the rest on the bench) against one to three
// Pokemon of yours at the level cap with the moves they learn by then; turn 1 at full HP, or a later turn with HP
// lost and sometimes a status. Each case has the Coach's choice (the expected dice and six random seeds) and the
// move scores, and everything the emulator needs to build the same position in the game's memory.
// Then:  python3 -I tools/game_ai.py cases.json out.json   and   node tools/ai_compare.js out.json
const fs = require('fs');
const path = require('path');
const C = require('@smogon/calc');
const DOUBLES = process.argv.includes('--doubles');
const [dataDir, appData, outFile, modeArg, countArg, seedArg, maxCapArg] = process.argv.slice(2).filter(a => a !== '--doubles');
const D = require(path.resolve(appData));
const E = require(path.resolve(__dirname, '../app/engine.js'))(C, D);
const SIM = require(path.resolve(__dirname, '../app/sim.js'))(E);
const MODE = modeArg === 'normal' ? 'normal' : 'hardcore';
E.setMode(MODE, false);
// the boss teams and caps of the chosen difficulty, as the app swaps them in (syncMode in app.js)
for (const b of D.bosses) {
  if (b.route) continue;
  if (!b.hp) {
    b.hp = b.party; b.hdbl = b.dbl;
    if (b.np) b.np = b.np.filter(m => E.sp(m.s)).map(m => Object.assign({}, m, { nat: m.nat != null ? m.nat : 0, ab: m.ab || E.sp(m.s).a[0], iv: m.iv || [31, 31, 31, 31, 31, 31], mv: (m.mv || []).filter(id => E.mv(id)) }));
  }
  const useNormal = MODE === 'normal' && b.np && b.np.length;
  b.party = useNormal ? b.np : b.hp;
  b.dbl = useNormal ? b.ndbl : b.hdbl;
  b.cap = D.caps[MODE][b.mi];
}
const ABILITIES = JSON.parse(fs.readFileSync(path.join(dataDir, 'abilities.json'), 'utf8'));
// battle abilities are one byte; a name past 255 (or the Coach's name for a clone) maps to the ID that works the same
const abilityId = name => {
  if (!name) return 0;
  const t = String(name).trim();
  let i = ABILITIES.findIndex((a, k) => k < 256 && a.trim() === t);
  if (i < 0) i = ABILITIES.findIndex((a, k) => k > 0 && k < 256 && E.canonAbility(a.trim()) === E.canonAbility(t));
  return i < 0 ? 0 : i;
};
const TYPE_ID = { Normal: 0, Fighting: 1, Flying: 2, Poison: 3, Ground: 4, Rock: 5, Bug: 6, Ghost: 7, Steel: 8, '???': 9, Fire: 10, Water: 11,
  Grass: 12, Electric: 13, Psychic: 14, Ice: 15, Dragon: 16, Dark: 17, Fairy: 23 };
const STATUS_BITS = { '': 0, brn: 0x10, psn: 0x8, par: 0x40, tox: 0x80, frz: 0x20, slp: 2 };
const WX = { Rain: 'rain', Sun: 'sun', Sand: 'sand', Hail: 'hail', Snow: 'hail' };

let seed = +(seedArg || 1) >>> 0;
const rnd = () => {                                   // mulberry32
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = a => a[Math.floor(rnd() * a.length)];
const chance = p => rnd() < p;

function levelMoves(s, lv) {
  const k = [];
  for (const [l, id] of (D.learn[s] || { l: [] }).l) if (l <= lv && E.mv(id)) { const at = k.indexOf(id); if (at >= 0) k.splice(at, 1); k.push(id); if (k.length > 4) k.shift(); }
  return k;
}
const attacks = mv => mv.some(id => { const m = E.mv(id); return m && m.k !== 'X' && m.p > 1; });
const POOL = D.species.filter(s => s && s.s && s.t && s.t.every(t => TYPE_ID[t] != null) && s.a && s.a[0] && D.learn[s.i] && !/Mega|Primal|Gmax|Eternamax|Ultra/.test(s.n));
const MAX_CAP = +(maxCapArg || 100);   // only fights up to this level cap
const fights = D.bosses.map((b, i) => i).filter(i => { const b = D.bosses[i]; return !b.route && !!b.dbl === DOUBLES && !/ & /.test(b.n) && b.party && b.party.length && b.cap && b.cap <= MAX_CAP && (!process.env.ONLY || new RegExp(process.env.ONLY).test(b.n)); });   // ONLY=name: those fights alone

function playerSpec(lv, k) {
  for (let tries = 0; tries < 50; tries++) {
    const s = pick(POOL), mv = levelMoves(s.i, lv);
    if (!attacks(mv)) continue;
    const ab = MODE === 'hardcore' ? E.hardcoreAbility(s.a[0], s.i) : s.a[0];
    return { key: 'p' + k, label: s.n, s: s.i, lv, nat: Math.floor(rnd() * 25), ab, it: null, mv };
  }
  throw new Error('no player Pokemon');
}
function gameSide(m) {
  const spec = m.spec, st = E.rawStats(Object.assign({}, spec, { ab: null }));
  const b = m.boosts || {};
  return {
    species: spec.s, level: spec.lv, nature: spec.nat || 0, iv: spec.iv || null, stats: [st.hp, st.atk, st.def, st.spe, st.spa, st.spd],
    hp: m.hp, moves: m.moves.slice(0, 4), types: m.types.map(t => TYPE_ID[t]), ability: abilityId(m.ability), abilityName: m.ability,
    item: m.item || 0, status1: m.status === 'slp' ? Math.max(1, m.sleep || 2) : STATUS_BITS[m.status || ''],
    stages: { atk: b.atk || 0, def: b.def || 0, spa: b.spa || 0, spd: b.spd || 0, spe: b.spe || 0 },
  };
}

/** A double battle's position: the Coach's choice for both of theirs, and its scores against each of yours. */
function doublesCase(i) {
  const bi = pick(fights), b = D.bosses[bi];
  const team = E.bossTeam(bi, b.cap).map((t, k) => Object.assign({ key: 'b' + k, label: E.sp(t.s).n }, t));
  const mine = Array.from({ length: 2 + Math.floor(rnd() * 3) }, (_, j) => playerSpec(b.cap, j));
  const st = SIM.newBattle(mine, team, { doubles: true });
  st.policies = { p: SIM.doublesPlanner(), a: SIM.bossPolicy() };
  const first = Math.floor(rnd() * team.length);
  st.a.slots = team.length > 1 ? [first, (first + 1 + Math.floor(rnd() * (team.length - 1))) % team.length] : [0];
  const later = chance(0.6);
  st.turn = later ? 3 : 1;
  const out = SIM.actives(st, 'a').concat(SIM.actives(st, 'p'));
  for (const m of out) {
    m.firstTurn = !later;
    if (!later) continue;
    m.hp = Math.max(1, Math.round(m.maxHp * (0.15 + 0.85 * rnd())));
    if (chance(0.12)) { m.status = pick(['par', 'brn', 'psn', 'slp']); if (m.status === 'slp') m.sleep = 2; }
  }
  if (later && chance(0.1)) { const m = pick(out); m.hp = 0; m.fainted = true; }
  if (later && chance(0.15)) st.trickRoom = 1 + Math.floor(rnd() * 4);
  const act = sd => [0, 1].map(k => { const t = st[sd].slots[k], m = t != null && st[sd].team[t]; return m && !m.fainted ? t : null; });
  let coach, seeded = [];
  try {
    const key = r => (r.type === 'switch' ? 'sw' + r.to : r.id + '>' + (r.target ? r.target.slot : 0));
    coach = st.policies.a.chooseAll(st, 'a', SIM.expectedDice(), true, true).map(r => ({ key: key(r), style: r.style, targets: (r.byTarget || []).map(x => ({ slot: x.slot, scores: x.scores, facts: x.facts })) }));
    for (let s = 1; s <= 24; s++) seeded.push(st.policies.a.chooseAll(st, 'a', SIM.mulberry32(1000 * i + s), true).map(key));
  } catch (e) { coach = { error: String(e && e.stack || e) }; }
  return { id: i, double: true, mode: MODE, boss: bi, tid: b.id, name: b.n, turn: st.turn, weather: WX[st.weather] || '', weatherPerm: !!st.weather, trick: st.trickRoom || 0,
    p: st.p.team.map(gameSide), pActive: act('p'), a: st.a.team.map(gameSide), aActive: act('a'), coach, seeded };
}

const N = +(countArg || 300);
const cases = [];
if (DOUBLES) for (let i = 0; i < N; i++) cases.push(doublesCase(i));
else for (let i = 0; i < N; i++) {
  const bi = pick(fights), b = D.bosses[bi];
  const team = E.bossTeam(bi, b.cap).map((t, k) => Object.assign({ key: 'b' + k, label: E.sp(t.s).n }, t));
  const k = Math.floor(rnd() * team.length);
  const pn = 1 + Math.floor(rnd() * 3);
  const mine = Array.from({ length: pn }, (_, j) => playerSpec(b.cap, j));
  const st = SIM.newBattle(mine, team, {});
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  st.a.active = k;
  const later = chance(0.5);
  st.turn = later ? 3 : 1;
  const me = st.a.team[k], you = st.p.team[0];
  for (const m of [me, you]) m.firstTurn = !later;
  if (later) {
    me.hp = Math.max(1, Math.round(me.maxHp * (0.2 + 0.8 * rnd())));
    you.hp = Math.max(1, Math.round(you.maxHp * (0.2 + 0.8 * rnd())));
    if (chance(0.2)) { you.status = pick(['par', 'brn', 'psn', 'slp']); if (you.status === 'slp') you.sleep = 2; }
  }
  let coach, seeded = [];
  try {
    const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), 'debug', true);
    const sc = SIM.bossPolicy({ noSwitch: true }).choose(st, 'a', SIM.expectedDice(), true, true);
    coach = { type: r.type, id: r.id || null, to: r.to != null ? r.to : null, why: r.why || null, style: sc.style, dbg: r.dbg || null,
      scores: (sc.scores || []).map(s => ({ id: s.id, score: s.score, why: s.why })) };
    for (let s = 1; s <= 6; s++) {
      const x = st.policies.a.choose(st, 'a', SIM.mulberry32(1000 * i + s), false, true);
      seeded.push(x.type === 'switch' ? { type: 'switch', to: x.to } : { type: 'move', id: x.id });
    }
  } catch (e) { coach = { error: String(e && e.stack || e) }; }
  cases.push({
    id: i, mode: MODE, boss: bi, tid: b.id, name: b.n, ai: b.ai != null ? b.ai : 7, turn: st.turn,
    weather: WX[st.weather] || '', weatherPerm: !!st.weather,
    p: st.p.team.map(gameSide), pActive: 0, a: st.a.team.map(gameSide), aActive: k,
    coach, seeded, debug: true,
  });
}
fs.writeFileSync(outFile, JSON.stringify(cases));
console.log(cases.length, 'cases,', MODE, '→', outFile, '| Coach errors:', cases.filter(c => c.coach.error).length);
