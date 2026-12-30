// v163: Coach plays drops a catch that has closed (the S.S. Anne once it has sailed), stops being sent back for ever, and
// flies with the Poké Rider where that's quicker.
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const { ROM, world } = require('./romworld.js');
const J = JSON.stringify;
const MON = 'PLAY.setSpeed = () => 0; lvlStart = () => 0; GL.party = [mon(1, { lv: 99 })]; S.roster = [{ pid: 1, s: 158, lv: 99, box: "party", key: "a", nat: 0 }]; cpReady = () => false; store.saveRun = () => 0; used = null; cpUse = g => { used = g; }; ';
const flags = `Object.assign(Object.fromEntries([].concat(...Object.values(CPF)).map(f => [Array.isArray(f) ? f[1] : f, 1])), { 0x3B: 1, 0x1045: 1 })`;
const ANNE = `S.run.beaten = [3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 27, 28]; S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: 'caught' }])); delete S.run.enc['S.S. Anne'];`;

test('v163 bot: the S.S. Anne is a catch until it has sailed, and never again after', () => {
  const run = bot(); run(MON + ANNE);
  const say = ship => run(`next(here(3, 5, ${flags}, { 359: 1 }, { 0x407E: ${ship} })); CP.say`);
  assert(/S\.S\. Anne/.test(say(0)), say(0)); assert(!/S\.S\. Anne/.test(say(3)), 'sailed: ' + say(3));
  assert(run('Object.values(CPV).includes(0x407E)'), 'the variable is one of those it reads');
});
test('v163 bot: a catch it is sent back from three times running, or has no way to, is left out; a fight stops the run', () => {
  for (const why of ['script', 'noway']) {
    const run = bot(); run(MON + ANNE + 'CP.on = true;');
    const go = () => run(`next(here(3, 5, ${flags}, { 359: 1 }, { 0x407E: 0 })); CP.say`);
    const back = () => run(`CP.on = true; CP.busy = 7; cpHands({ id: 7, ok: false, why: '${why}', at: { g: 3, n: 5, x: 23, y: 33 } })`);
    for (let i = 0; i < 3; i++) { assert(/S\.S\. Anne/.test(go()), i + ': ' + go()); back(); }
    assert(!/S\.S\. Anne/.test(go()) && run('CP.on'), why + ' three times: on without it: ' + go());
  }
  const run = bot(); run(MON + 'CP.on = true;');
  const f = (x, g) => run(`cpDo('To someone…', ${J(g || { kind: 'go', g: 3, n: 5, x: 1, y: 1 })}); CP.busy = 7; cpHands({ id: 7, ok: false, why: 'script', at: { g: 3, n: 5, x: ${x}, y: 1 } })`);
  for (let i = 0; i < 11; i++) f(5); f(6); for (let i = 0; i < 11; i++) f(5); assert(run('CP.on'), 'not in a row: on');
  f(5); assert(!run('CP.on') && /stuck/.test(run('CP.say')), 'twelve in a row at the same spot: it says so: ' + run('CP.say'));
});
test('v163 bot: flying: the Poké Rider to the town the hands ask for, no try lost, and on foot after three that failed', () => {
  const run = bot(); run(MON + 'CP.on = true; PLAY.pilot = g => { used = g; return 9; }; cpUse = goal => { CP.pilot = PLAY.pilot(goal); CP.busy = -1; };');
  const fly = () => run(`did.length = 0; cpDo('To someone…', { kind: 'talk', g: 3, n: 5, id: 1, opts: { sight: 9 } }); CP.talk = 'talk:1'; CP.tries.set('talk:1', 2); CP.busy = 7; cpHands({ id: 7, ok: false, why: 'fly', at: { g: 3, n: 5, x: 1, y: 1 }, to: { g: 3, n: 2, at: [4, 4], name: 'Pewter City' } })`);
  fly(); assert(run('did[0].opts.fly && did[0].opts.sight === 9'), J(run('did[0]')));
  assert(run('used.id') === 363 && run('used.pocket') === 1 && J(run('used.fly.at')) === '[4,4]' && /Flying to Pewter City/.test(run('CP.say')) && run('CP.tries.get("talk:1")') === 1, J(run('used')));
  const end = ok => run(`cpPilot({ id: 9, ok: ${ok} })`);
  end(false); fly(); end(false); fly(); end(true); assert(run('CP.busy') === 0 && !run('CP.noFly'), 'one that flew starts the count again');
  for (let i = 0; i < 3; i++) { fly(); end(false); }
  assert(run('CP.noFly'), 'three in a row'); run(`did.length = 0; cpDo('x', { kind: 'go', g: 3, n: 5 })`); assert(!run('did[0].opts'), 'on foot');
});
test('v163 game thread: the fly map: the cursor to the town, A, done once down there; backs out of a town it won\'t take', () => {
  const { game } = require('./v125.test.js');
  const G = game(), K = G.get('PA.K'), box = G.get('this'), CUR = 0x02003000, SB = 0x02025000;
  G.w32(0x020399E4, CUR); G.w32(0x03005008, SB);
  const at = (g, n) => { G.w8(SB + 4, g); G.w8(SB + 5, n); }, press = k => k, p = G.fresh();
  box.__to = { g: 3, n: 2, at: [4, 4] }; box.__p = p; box.__press = press; G.get('pilot = __p');
  const step = () => G.get('flyKeys(__p, __to, __press, rd32(LA.CB2), activeTasks())');
  at(3, 5); G.w32(G.get('LA.CB2'), G.get('FM.CB2')); G.tasks(); assert(step() === 0, 'fading in');
  G.tasks(G.get('FM.TASK')); G.w16(CUR, 6); G.w16(CUR + 2, 5); assert(step() === K.LEFT); G.w16(CUR, 4); assert(step() === K.UP); G.w16(CUR + 2, 4); assert(step() === K.A && p.flew);
  G.w32(G.get('LA.CB2'), G.get('CA.CB2_FIELD')); G.posts.length = 0; for (let i = 0; i < 100; i++) step(); assert(!G.posts.length, 'still on the way');
  at(3, 2); step(); assert(G.posts.some(m => m.type === 'pilot' && m.ok), J(G.posts));
  const q = box.__p = G.fresh(); G.get('pilot = __p'); G.w32(G.get('LA.CB2'), G.get('FM.CB2')); at(3, 5); assert(step() === K.A); let k = 0; for (let i = 0; i < 130 && k !== K.B; i++) k = step(); assert(k === K.B, 'out of the map again');
  G.w32(G.get('LA.CB2'), G.get('CA.CB2_FIELD')); G.posts.length = 0; for (let i = 0; i < 1000 && !G.posts.length; i++) step(); assert(G.posts.some(m => m.type === 'pilot' && !m.ok && m.why === 'nospot'), J(G.posts));
});
const TOWNS = [0x890, 0x891, 0x892, 0x893, 0x894, 0x895, 0x896, 0x8A2, 0x8A3];
test('v163 ways (needs RR_ROM): flying where it is quicker and the town has been visited, on foot where it isn\'t', () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM)'); return; }
  const make = (items, fl) => { const W = world(); W.set({ flags: [0x829, 0x820, 0x821, 0x2F, 0x30, 0x234, 0x237].concat(fl), items: [0x153].concat(items) }); return W; };
  const way = (W, from, [g, n], opts) => { W.place(...from); const w = W.H.findWay(k => k === g * 256 + n, Object.assign({ fly: true }, opts)); const f = w && w.steps.find(s => s.kind === 'fly'); return w ? (f ? f.via[5] : 'on foot') : 'none'; };
  const V = [9, 1, 7, 6], all = make([363], TOWNS);
  assert(way(all, V, [6, 2]) === 'Pewter City', 'to Brock: ' + way(all, V, [6, 2]));
  assert(way(all, V, [3, 24]) === 'on foot', 'Route 6 is next door'); assert(way(all, V, [6, 2], { fly: false }) === 'on foot', 'not when told not to');
  assert(way(make([], TOWNS), V, [6, 2]) === 'on foot', 'no Poké Rider'); assert(way(make([363], TOWNS.filter(f => f !== 0x892)), V, [6, 2]) !== 'Pewter City', 'never been there');
  // indoors it walks out first; the hands then ask for the flight, with the place on the fly map
  all.w32(0x030030F4, 0x080565B5); all.w8(0x03000EA8, 2);   // on the map, nobody talking
  all.place(...V); all.H.start({ kind: 'go', g: 6, n: 2, opts: { fly: true } }); for (let i = 0; i < 5; i++) all.H.keys(); assert(!all.H.take(), 'indoors: walking');
  for (const g of [{ kind: 'go', g: 6, n: 2, opts: { fly: true } }, { kind: 'talk', g: 6, n: 2, id: 1, opts: { fly: true } }]) {
    all.place(3, 5, 15, 8); all.H.start(g); for (let i = 0; i < 9; i++) all.H.keys(); const r = all.H.take(); assert(r && r.why === 'fly' && r.to.n === 2 && J(r.to.at) === '[4,4]', J(r));
  }
});
test('v163 ways (needs RR_ROM): the ship is the only catch that closes: the rest can still be reached once it has sailed', () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM)'); return; }
  const run = bot(), list = JSON.parse(run('JSON.stringify(CP_CATCH.map(c => [c[0], c[1], c[3] || null]))')), F = JSON.parse(run('JSON.stringify([].concat(...CP_FIGHTS.filter(f => f.bi != null && f.bi <= 38).map(f => 0x500 + D.bosses[f.bi].id)))'));
  for (const [ship, from] of [[0, [9, 1, 7, 6]], [3, [9, 1, 7, 6]], [3, [7, 3, 7, 6]], [3, [10, 12, 7, 6]]]) for (const items of [[0x153], [0x153, 363]]) {
    const W = world(); W.set({ flags: [0x829, 0x820, 0x821, 0x822, 0x823, 0x2F, 0x30, 0x234, 0x233, 2, 0x237].concat(F, TOWNS), items, vars: { 0x407E: ship } });
    for (const [area, [g, n], water] of list) {
      W.place(...from); const w = W.H.findWay((k, x, y) => k === g * 256 + n && (!water || Math.abs(x - water[0]) + Math.abs(y - water[1]) === 1), { fly: true });
      assert(!!w === !(ship === 3 && area === 'S.S. Anne'), `${area} from ${from}, ship ${ship}: ${w ? 'a way' : 'no way'}`);
    }
  }
});
test('v163 ways (needs RR_ROM): surfing starts from the ground, never off a cliff (Cerulean Cave)', () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM)'); return; }
  const W = world(); W.set({ flags: [0x820, 0x821, 0x822, 0x823, 0x824, 0x825], items: [0x155] }); W.place(1, 72, 34, 8);
  const w = W.H.findWay(k => k === 3 * 256 + 3); assert(w, 'a way out');
  const on = w.steps.filter((s, i) => !s.from[4] && (w.steps[i + 1] ? w.steps[i + 1].from : w.end)[4]); assert(on.length && on.every(s => s.from[3] === 3), J(on));
});
