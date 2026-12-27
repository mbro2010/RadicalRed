// v155: what keeps a Pokémon in (a binding move, Mean Look, Ingrain) and Leech Seed, read from the game; and a switch the game refuses.
const { D, SR, SIM, E, test, assert, mon, mid, sid } = require('./lib');
const { nextPage } = require('./page');
const { bot } = require('./v149.test.js');
const LIVE = require('../app/live.js')(D, SR);
const J = JSON.stringify;
test('v155 reader: the turns a binding move has left, Mean Look, Ingrain and Leech Seed from the game\'s flags', () => {
  const v = LIVE.volatileOf({ s: 1, status2: 0x8003, types: [0, 0] }, null, 0x80000);
  assert(v.bound === 4 && !v.trapped && !v.rooted && v.seededBy === null, 'as the game had it with Fire Spin and confusion: ' + J(v));
  const w = LIVE.volatileOf({ s: 1, status2: 0x04000000, types: [0, 0] }, null, 0x400 | 4 | 1); assert(w.bound === 0 && w.trapped && w.rooted && w.seededBy === 1, J(w));
});
const pair = () => { const st = SIM.newBattle([mon('Butterfree', 15, { moves: ['Gust'] }), mon('Squirtle', 15)], [mon('Clefairy', 15, { moves: ['Fire Spin', 'Growl'] })], { lead: 0 }); return [st, st.p.team[0]]; };
test('v155 sim: held for as long as the game holds it, hurt each turn but the last', () => {
  const [st, m] = pair(); SIM.holdFromGame(st, m, { bound: 3 }, null);
  assert(m.bound.name === 'Fire Spin' && m.bound.left === 3 && !SIM.canSwitch(st, m), J(m.bound));
  st.a.team[0].moves = [mid('Growl')]; m.moves = [mid('Harden')]; const seen = []; const use = n => ({ choose: () => ({ type: 'move', id: mid(n) }) }); st.policies = { p: use('Harden'), a: use('Growl') };
  for (let i = 0; i < 3; i++) { const hp = m.hp; SIM.playTurn(st, SIM.expectedDice()); seen.push([hp - m.hp > 0, SIM.canSwitch(st, m)]); }
  assert(J(seen) === J([[true, false], [true, false], [false, true]]), J(seen));
  const [s2, n] = pair(); SIM.holdFromGame(s2, n, { bound: 0, trapped: true, seededBy: 1 }); assert(!SIM.canSwitch(s2, n) && n.seeded && n.seededBy.side === 'a' && n.seededBy.slot === 0);
  const [s3, o] = pair(); SIM.holdFromGame(s3, o, { bound: 0, trapped: false, rooted: false, seededBy: null }); assert(SIM.canSwitch(s3, o) && !o.seeded, 'nothing holds it');
});
test('v155 autopilot: a refused switch: close the party menu, else as before', () => {
  const at = o => LIVE.pilotRule(Object.assign({ cb2: LIVE.CB2.PARTY, ctl: LIVE.CTL.PARTY, text: '', still: 900 }, o));
  assert(at({ shut: true }).goal.key === 'B' && at({ shut: true, still: 100 }) === null && at({}) === null && at({ sendIn: { pid: 7 } }).goal.pid === 7);
});
const page = () => { const p = nextPage(); p.run(`__g = (s, lv, mv, pid) => ({ pid, s, lv, nat: 0, ab: E.sp(s).a[0], it: null, mv: mv.map(n => D.moves.find(m => m.f === n).i), iv: [31, 31, 31, 31, 31, 31], ev: [0, 0, 0, 0, 0, 0], hp: 40, maxHp: 50, status: '' });
  __bm = g => ({ s: g.s, pid: g.pid, hp: g.hp, maxHp: g.maxHp, status: '', boosts: {}, item: null, status2: 0, mv: g.mv.slice(), pp: [] });
  GL.party = [__g(${sid('Butterfree')}, 15, ['Gust', 'Harden'], 1), __g(${sid('Squirtle')}, 15, ['Tackle'], 2)]; GL.enemy = [__g(${sid('Clefairy')}, 15, ['Metronome'], 3)];
  GL.mons = [__bm(GL.party[0]), __bm(GL.enemy[0])]; GL.st = { phase: 'battle', idx: [0, 0, 0, 0], nb: 2, st3: [0, 0, 0, 0] }; paintSoon = () => {};
  GL.battle = { kind: 'wild', turn: 3, turns: [], lines: ['Butterfree was trapped in the vortex!', 'Butterfree is hurt by Fire Spin!'], turnLines: [], prompt: { at: 1 } };
  can = () => { const s = gameBattle(); return SIM.canSwitch(s, s.p.team[0]); }`); return p.run; };
test('v155 page: no switch advised while the game holds yours in, and the advice is worked out again when that changes', () => {
  const run = page(); assert(run('can()') === true); const a = run('battleSig(gameBattle())');
  run('GL.mons[0].status2 = 0x8000'); assert(run('can()') === false && run('gameBattle().p.team[0].bound.name') === 'Fire Spin' && run('battleSig(gameBattle())') !== a);
  const labels = JSON.parse(run('refreshAdvice(true); JSON.stringify((GL.battle.adv.opts || []).map(o => o.type))')); assert(labels.length && !labels.includes('switch'), J(labels));
});
test('v155 page: the game refuses a switch for a reason the Coach can\'t see: no switches for that turn, and it hands over the second time', () => {
  const run = page(); run('stops = []; pilotStop = w => { stops.push(w); GL.pilot = null; }; go = () => { GL.pilot = GL.pilot || { B: GL.battle, tried: new Set() }; GL.pilot.busy = { id: 5, goal: { kind: "switch", pid: 2 } }; onPilot({ id: 5, ok: false, why: "refused" }); }; go()');
  assert(run('stops.length') === 0 && run('can()') === false && run('!!GL.pilot') === true);
  run('go()'); assert(run('stops.length') === 1, 'not round and round');
  run('GL.battle.turn = 4'); assert(run('can()') === true, 'the next turn it may try again');
});
test('v155 bot: every new run sets its party up afresh, however many came before on the same page', () => {
  const run = bot(); run('GL.party = [mon(1)]; S.roster = [{ pid: 1, s: 158, lv: 15, box: "party", key: "a" }]; CP.setups = new Map([["6|k", 2]]); CP.lvlSkip = "x"; cpFresh()');
  assert(run('CP.setups.size') === 0 && run('CP.lvlSkip') === null);
});
