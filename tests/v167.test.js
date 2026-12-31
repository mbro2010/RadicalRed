// v167: Coach plays goes round the trainers it can go round, and an area's encounter comes before its items.
const { test, assert, mon } = require('./lib');
const { bot } = require('./v149.test.js');
const { ROM, world } = require('./romworld.js');
const J = JSON.stringify, OBJ = 0x02036E38;
const MON = 'PLAY.setSpeed = () => 0; lvlStart = () => 0; GL.party = [mon(1, { lv: 99 })]; S.roster = [{ pid: 1, s: 158, lv: 99, box: "party", key: "a", nat: 0 }]; S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: "caught" }])); cpReady = () => false; cpEvolve = () => false; cpRepel = () => false; cpClock = () => false; ';
const F = 'Object.assign(Object.fromEntries([].concat(...Object.values(CPF)).map(f => [Array.isArray(f) ? f[1] : f, 1])), { 0x3B: 1, 0x1045: 0 })';
const LOOT = (g, n) => `{ key: "${g}.${n}.9", g: ${g}, n: ${n}, id: 9, item: 13, from: [5, 5], shop: false, cost: 9 }`;
const next = (run, g, n, loot) => { run(`CP.did = null; CP.hunts = {}; CP.leg = null; w = here(${g}, ${n}, ${F}); w.loot = ${loot || 'null'}`); return run('next(w)'); };

test('v167 bot: the encounter of the map it is on comes before the items there, and the items after it', () => {
  const run = bot(); run(MON + 'S.run.beaten = [3, 4, 5, 6, 7]; delete S.run.enc["Route 3"]');
  let q = next(run, 3, 21, LOOT(3, 21)); assert(q.kind === 'hunt' && q.g === 3 && q.n === 21, J(q));
  run('S.run.enc["Route 3"] = { r: "caught" }'); q = next(run, 3, 21, LOOT(3, 21)); assert(q.kind === 'talk' && q.id === 9 && q.n === 21, J(q));
});
test('v167 bot: items of a map whose encounter is still to come wait for it; those of the map it is on don\'t', () => {
  const run = bot(); run(MON + 'S.run.beaten = [3, 4, 5, 6, 7]; delete S.run.enc["Route 4"]');
  let q = next(run, 3, 21, LOOT(3, 22)); assert(q.kind === 'go' && q.g === 3 && q.n === 22, 'on to the encounter: ' + J(q));
  q = next(run, 3, 21, LOOT(3, 21)); assert(q.kind === 'talk' && q.id === 9, J(q));
});
test('v167 bot: of several encounters open, the one of the map it is on is first', () => {
  const run = bot(); run(MON + 'S.run.beaten = [3, 4, 5, 6, 7]; delete S.run.enc["Route 3"]; delete S.run.enc["Mt. Moon"]');
  let q = next(run, 1, 1); assert(q.kind === 'hunt' && q.n === 1, J(q)); q = next(run, 3, 22); assert(q.kind === 'go' && q.n === 21, J(q));
});
test('v167 bot: an encounter given up on, or no Balls left, holds no items back', () => {
  const run = bot(); run(MON + 'S.run.beaten = [3, 4, 5, 6, 7]; delete S.run.enc["Route 3"]');
  run(`w = here(3, 21, ${F}); w.loot = ${LOOT(3, 21)}; at = m => m[0] === 3 && m[1] === 21`);
  assert(run('cpCatchFirst(w, at)') === true); run('CP.hunts["Route 3"] = 99'); assert(run('cpCatchFirst(w, at)') === false);
  run('CP.hunts = {}; GL.st.balls = 0'); assert(run('cpCatchFirst(w, at)') === false);
});

if (ROM) {
  const inLine = (m, id, look, s) => { const o = m.objects.find(q => q.id === id), D = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] }; for (const d of look) for (let k = 1; k <= o.sight; k++) if (o.x + D[d][0] * k === s[1] && o.y + D[d][1] * k === s[2]) return true; return false; };
  test('v167 hands: trainers out of view on your own map are gone round too', () => {
    const LOOK = { 7: 'N', 8: 'S', 9: 'W', 10: 'E' }, res = {}, W = world(), m = W.H.mapOf(1, 1);
    W.place(1, 1, 5, 7); for (let i = 0; i < 15; i++) W.w8(OBJ + 0x24 * i, 0);   // Mt. Moon 1F, nobody in view
    for (const o of ['fight', 'avoid']) { const w = W.H.findWay((k, x, y) => k === 257 && Math.abs(x - 18) + Math.abs(y - 37) === 1, { trainers: o }); assert(w, 'a way'); res[o] = m.objects.filter(q => q.trainer && LOOK[q.move] && w.steps.some(s => inLine(m, q.id, LOOK[q.move], s.from))).length; }
    assert(res.fight === 2 && res.avoid === 0, J(res));
  });
  test('v167 hands: someone who looks about: it waits outside their sight until they have just turned away', () => {
    const W = world(), m = W.H.mapOf(1, 82), o = m.objects.find(q => q.trainer && q.move === 1 && q.sight), i = m.objects.filter(q => !(q.flag && W.H.flag(q.flag))).indexOf(o);
    const free = (x, y) => x > 0 && y > 0 && x < m.w && y < m.h && !(m.tiles[x + y * m.w] >> 10 & 3) && !m.objects.some(q => q.x === x && q.y === y);
    // a tile beside their line, with the line's tile next to it and beyond
    const D = { S: [0, 1, 1], N: [0, -1, 2], W: [-1, 0, 3], E: [1, 0, 4] }; let at = null;
    for (const d of 'SNWE') for (let k = 1; k <= o.sight && !at; k++) { const lx = o.x + D[d][0] * k, ly = o.y + D[d][1] * k; if (!free(lx, ly)) break; for (const e of 'SNWE') { const x = lx - D[e][0], y = ly - D[e][1]; if (x !== o.x && y !== o.y && free(x, y)) { at = { d, x, y, lx, ly }; break; } } }
    assert(at, 'such a tile');
    W.set({ flags: [0x914] }); W.place(1, 82, at.x, at.y); const a = OBJ + 0x24 * i, face = n => W.w8(a + 0x18, n), away = Object.keys(D).find(k => k !== at.d);
    W.w32(0x030030F4, 0x080565B5); W.w8(0x03000EA8, 2); assert(W.H.me().free, 'free to walk');
    face(D[at.d][2]); W.H.start({ kind: 'go', g: 1, n: 82, x: at.lx, y: at.ly });
    for (let k = 0; k < 20; k++) assert(!W.H.keys(), 'waits while they look');
    face(D[away][2]); for (let k = 0; k < 11; k++) assert(W.H.keys() & 2, 'goes as they turn, holds the keys until the step starts, and walks (B, with Auto Run on)');
    for (let k = 0; k < 20; k++) W.H.keys(); assert(!W.H.keys(), 'not once they may turn back'); let n = 0; for (let k = 0; k < 700; k++) n += W.H.keys() ? 1 : 0; assert(n > 20, 'nor for ever');
  });
}
