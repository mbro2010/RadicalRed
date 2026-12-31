// v168: Coach plays wins the Move Relearner's puzzle, trades the Bike Voucher for the Bicycle, and rides it.
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const { ROM, world } = require('./romworld.js');
const J = JSON.stringify, OBJ = 0x02036E38, AVATAR = 0x02037078, SELECT = 4;
const MON = 'PLAY.setSpeed = () => 0; lvlStart = () => 0; GL.party = [mon(1, { lv: 99 })]; S.roster = [{ pid: 1, s: 158, lv: 99, box: "party", key: "a", nat: 0 }]; S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: "caught" }])); cpReady = () => false; cpEvolve = () => false; cpRepel = () => false; cpClock = () => false; ';
const F = off => `Object.assign(Object.fromEntries([].concat(...Object.values(CPF)).map(f => [Array.isArray(f) ? f[1] : f, 1])), { 0x3B: 1, 0x1045: 0 }, Object.fromEntries([${off}].map(f => [f, 0])))`;
const next = (run, g, n, off, items) => { run(`CP.did = null; CP.hunts = {}; CP.leg = null; w = here(${g}, ${n}, ${F(off)}, ${items || '{ 360: 0 }'}, { 0x4031: 0, 0x5055: 1 }); w.select = 0`); return run('next(w)'); };
const REL = 0x1049, VOU = 0x241, BIKE = 0x271;

test('v168 bot: the Move Relearner\'s puzzle once Archer is beaten, wherever outdoors it is; not before, nor from inside a dungeon', () => {
  const run = bot(); run(MON + 'S.run.beaten = [3, 4, 5, 6, 7, 8, 9]');
  let q = next(run, 3, 22, [REL, VOU, BIKE, 0x234]); assert(q.kind === 'talk' && q.g === 7 && q.n === 8 && q.id === 2, J(q));
  q = next(run, 1, 1, [REL, VOU, BIKE, 0x234]); assert(!(q && q.g === 7 && q.n === 8), J(q));
  run('S.run.beaten = [3, 4, 5, 6, 7, 8]'); q = next(run, 3, 22, [REL, VOU, BIKE, 0x234]); assert(!(q && q.g === 7 && q.n === 8), J(q));
  q = next(run, 3, 3, [VOU, BIKE, 0x234]); assert(!(q && q.g === 7 && q.n === 8), 'done: ' + J(q));
});
test('v168 bot: the voucher past Route 6\'s Jeff, then the Bicycle, also for a run long past there', () => {
  const run = bot(), upTo = n => run(`S.run.beaten = CP_FIGHTS.slice(0, ${n}).filter(f => f.bi != null).map(f => f.bi)`), at23 = run('CP_FIGHTS.findIndex(f => f.bi === 23)'); run(MON);
  upTo(at23); let q = next(run, 3, 3, [VOU, BIKE]); assert(!(q && q.g === 9 && q.n === 3), J(q));
  for (const n of [at23 + 1, 40]) {
    upTo(n); q = next(run, 3, 5, [VOU, BIKE]); assert(q.kind === 'talk' && q.g === 9 && q.n === 3 && q.id === 1, J(q));
    q = next(run, 3, 5, [BIKE]); assert(q.kind === 'talk' && q.g === 7 && q.n === 6 && q.id === 1, J(q));
  }
  q = next(run, 3, 5, []); assert(!(q && q.g === 7 && q.n === 6), 'has it: ' + J(q));
});
test('v168 bot: the encounter of the map it is on still comes first', () => {
  const run = bot(); run(MON + 'S.run.beaten = [3, 4, 5, 6, 7, 8, 9]; delete S.run.enc["Route 4"]');
  const q = next(run, 3, 22, [REL, VOU, BIKE, 0x234]); assert(q.kind === 'hunt' && q.n === 22, J(q));
});
test('v168 bot: the Move Relearner counts as there only once the game says it is won', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../app/coach/core.js'), 'utf8'), f = src.match(/function hasRelearner\(\) \{[\s\S]*?\n {2}\}/)[0];
  const has = run => new Function('PLAYS', 'S', 'FLOW', 'D', f + ';return hasRelearner()')(true, { run }, { sideList: () => ({ trials: [{ tr: 6, open: { after: 1 } }] }) }, { bosses: [{ id: 1 }] });
  assert(has({ beaten: [0] }) === false && has({ beaten: [], cpRelearn: true }) === true);
});
test('v168 bot: the puzzle\'s moves, one opponent after the other', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../app/coach/bot.js'), 'utf8');
  const act = new Function(src.match(/const CP_TUTOR = .*;/)[0] + src.match(/function cpTutorAct[\s\S]*?\n {2}\}\n/)[0] + 'return cpTutorAct')(), all = () => true;
  const is = (a, m, t) => assert(a.move === m && a.to === t, J(a));
  is(act(480, 382, all, false, true), 252); is(act(480, 382, all, false, false), 371); is(act(480, 1091, all, false, false), undefined, 231); is(act(231, 1091, all, false, true), 89);
  is(act(769, 92, all, false, true), 361); is(act(769, 504, all, true, false), 361); is(act(769, 585, all, true, false), undefined, 480); is(act(480, 585, all, true, true), 252); is(act(480, 585, all, true, false), 470);
  is(act(769, 585, s => s !== 480, false, true), 361); is(act(769, 689, s => s !== 480, true, false), 361); is(act(480, 585, s => s === 480, false, false), 371);
});

if (ROM) {
  const rider = (g, n, x, y, sel = 360) => {
    const W = world(); W.set({ flags: [0x914] }); W.place(g, n, x, y); W.w32(0x030030F4, 0x080565B5); W.w8(0x03000EA8, 2); W.w8(0x02025000 + 0x3D24, sel & 255); W.w8(0x02025000 + 0x3D25, sel >> 8);
    const rom = require('fs').readFileSync(ROM), u = o => rom.readUInt32LE(o) - 0x08000000; W.w8(0x02036DFC + 0x18, rom[u(u(0x5524C) + 4 * g) >= 0 ? u(u(u(0x5524C) + 4 * g) + 4 * n) + 0x18 : 0]); return W;
  };
  const keys = (W, n) => { const o = []; for (let i = 0; i < n; i++) o.push(W.H.keys()); return o; };
  test('v168 hands: a long way outdoors: Select, then the way with B held; short ones, indoors and without it on foot', () => {
    let W = rider(3, 3, 22, 20); W.H.start({ kind: 'go', g: 3, n: 22, x: 70, y: 10 }); let k = keys(W, 10); assert(k.includes(SELECT), 'gets on: ' + k);
    W.w8(AVATAR, 2); k = keys(W, 60); assert(!k.slice(20).includes(SELECT) && k.some(x => x & 2 && x & 0xF0), 'rides with B held: ' + k);
    W = rider(3, 3, 22, 20); W.H.start({ kind: 'go', g: 3, n: 3, x: 22, y: 22 }); assert(!keys(W, 20).includes(SELECT), 'two tiles: on foot');
    W = rider(3, 3, 22, 20, 0); W.H.start({ kind: 'go', g: 3, n: 22, x: 70, y: 10 }); assert(!keys(W, 20).includes(SELECT), 'no Bicycle on Select');
    W = rider(1, 57, 5, 16); W.H.start({ kind: 'go', g: 3, n: 22, x: 70, y: 10 }); assert(!keys(W, 20).includes(SELECT), 'not allowed there');
  });
  test('v168 hands: three presses that don\'t get it on: on foot from there', () => {
    const W = rider(3, 3, 22, 20); W.H.start({ kind: 'go', g: 3, n: 22, x: 70, y: 10 }); const k = keys(W, 160), n = k.filter((x, i) => x === SELECT && k[i - 1] !== SELECT).length;
    assert(n === 3 && k.slice(-20).some(x => x & 0xF0), n + ': ' + k.slice(-20));
  });
  test('v168 hands: off the bike to fish', () => {
    const W = rider(3, 3, 10, 5); W.w8(AVATAR, 2); W.H.start({ kind: 'go', g: 3, n: 3, near: [10, 4] }); assert(keys(W, 10).includes(SELECT));
  });
  test('v168 hands: off the bike to turn to something beside it, and well before a hidden item', () => {
    let W = rider(3, 3, 22, 20); W.w8(AVATAR, 2); W.H.start({ kind: 'look', g: 3, n: 3, x: 21, y: 20 }); let k = keys(W, 6); assert(k[0] === SELECT && !k.some(x => x & 0xF0), 'no step instead of a turn: ' + k);
    W = rider(3, 3, 22, 20); W.w8(AVATAR, 2); W.H.start({ kind: 'look', g: 3, n: 3, x: 22, y: 15, hidden: true }); k = keys(W, 6); assert(k[0] === SELECT, 'five tiles off: ' + k);
    W.w8(AVATAR, 0); assert(!keys(W, 60).includes(SELECT), 'and on foot from there');
  });
  test('v168 hands: no way goes over Cycling Road', () => {
    const W = world(); W.set({ flags: [0x890, 0x896], items: [360], vars: { 0x5055: 1 } }); W.place(3, 6, 20, 20); const w = W.way([3, 7]); assert(!w || !w.includes('3.35'), J(w));
  });
}
