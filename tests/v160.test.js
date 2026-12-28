// v160: Coach plays goes on from Misty to the Champion.
const { test, assert, D, SR, ADV, mon } = require('./lib');
const { bot } = require('./v149.test.js');
const { ROM, world } = require('./romworld.js');
const J = JSON.stringify, MON = 'PLAY.setSpeed = () => 0; lvlStart = () => 0; GL.party = [mon(1, { lv: 99 })]; S.roster = [{ pid: 1, s: 158, lv: 99, box: "party", key: "a", nat: 0 }]; S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: "caught" }])); cpReady = () => false; ';
/** Everything before that fight beaten. */
const upTo = bi => `S.run.beaten = CP_FIGHTS.filter(f => f.bi != null).map(f => f.bi).slice(0, CP_FIGHTS.filter(f => f.bi != null).findIndex(f => f.bi === ${bi})); `;
/** Every flag a step waits for, set, but those given. */
const flags = but => `Object.assign(Object.fromEntries([].concat(...Object.values(CPF)).map(f => [Array.isArray(f) ? f[1] : f, 1])), { 0x3B: 1 }, ${J(but || {})})`;

test('v160 bot: the list ends at the Champion, and every fight on it is a boss the page knows', () => {
  const run = bot(), f = JSON.parse(run('JSON.stringify(CP_FIGHTS.filter(f => f.bi != null).map(f => [f.bi, D.bosses[f.bi] ? D.bosses[f.bi].n : null]))'));
  assert(f.every(x => x[1]), J(f)); assert(new Set(f.map(x => x[0])).size === f.length, 'each once');
  const at = n => f.map(x => x[1]).lastIndexOf(n);
  for (const [a, b] of [['Misty', 'Lt. Surge'], ['Erika', 'Sabrina'], ['Sabrina', 'Koga'], ['Koga', 'Blaine'], ['Blaine', 'Clair'], ['Clair', 'Lorelei'], ['Lorelei', 'Lance']]) assert(f.findIndex(x => x[1] === a) < at(b), a + ' before ' + b);
  assert(f[f.length - 1][0] === 129 && run('CP_LAST.result') === 'champion');
  run('S.run.beaten = [130]'); assert(run('cpWon()') === 'champion', 'any of the Champion\'s three teams');
});
test('v160 bot: the way to someone is a goal to them, wherever they are, and a fight on the way isn\'t a failed try', () => {
  const run = bot(); run(MON + upTo(35));
  const g = run(`next(here(1, 81, ${flags()}))`); assert(g.kind === 'talk' && g.g === 3 && g.n === 28 && g.id === 3, J(g));
  for (let i = 0; i < 30; i++) { run(`next(here(3, 28, ${flags()})); CP.busy = 5; cpHands({ id: 5, ok: false, why: "script" })`); assert(run('CP.on') === true, i + ': ' + run('CP.why')); }
  for (let i = 0; i < 7; i++) run(`next(here(3, 28, ${flags()}))`); assert(run('CP.on') === false, 'but talking to them again and again with no battle stops it');
});
test('v160 bot: back from a Pokémon Center before Archer, the fossil in the way comes first', () => {
  const run = bot(); run(MON + upTo(9));
  let g = run(`next(here(16, 0, ${flags({ 0x2F: 0, 0x30: 0 })}))`); assert(g.kind === 'go' && g.g === 1 && g.n === 3 && J(g.near) === '[13,7]', J(g));
  g = run(`next(here(16, 0, ${flags()}))`); assert(g.g === 1 && g.n === 3 && g.x === 5 && g.y === 7, J(g));
  if (!ROM) return;
  const W = world(); W.set({ flags: [0x820] }); W.place(16, 0, 7, 6);
  assert(W.way([1, 3, 13, 7, 1]) && !W.way([1, 3, 5, 7]), 'the fossils bar the way to Archer');
  W.set({ flags: [0x2F, 0x30] }); W.place(16, 0, 7, 6); assert(W.way([1, 3, 5, 7]), 'not once they are gone');
});
test('v160 bot: no hunting in the Pokémon Tower before the Silph Scope', () => {
  const run = bot(); run(MON + upTo(44) + 'delete S.run.enc["Pokémon Tower"]');
  let g = run(`next(here(3, 4, ${flags()}))`); assert(!(g.g === 1 && g.n === 90), J(g));
  g = run(`next(here(3, 4, ${flags()}, { 359: 1 }))`); assert(g.kind === 'go' && g.g === 1 && g.n === 90, J(g));
});
test('v160 bot: a win the run\'s record doesn\'t have yet is taken from the game', () => {
  const s = require('fs').readFileSync(require('path').join(__dirname, '../app/coach/bot.js'), 'utf8');
  assert(/\.\.\.cpFoes\(\)\.map\(x => x\[1\]\)/.test(s) && /w\.flags\[f\] && !S\.run\.beaten\.includes\(i\)/.test(s));
  const run = bot(), f = JSON.parse(run('JSON.stringify(cpFoes())')); assert(f.some(x => x[0] === 6 && x[1] === 0x500 + 414) && f.some(x => x[0] === 131) && f.some(x => x[0] === 122), J(f));
});
test('v160 bot: the Mansion\'s switches, in and out again', () => {
  const run = bot(); run(MON + upTo(98));
  const at = (g, n, y, on, key) => { run(`CP.did = null; CP.tries.clear(); w = here(${g}, ${n}, ${flags({ 0x26C: on, 0x1A8: key })}, { 359: 1 }); w.me.y = ${y}`); const q = run('next(w)'); return [q.kind, q.g + '.' + q.n, q.x, q.y, q.id].join(); };
  assert(at(1, 59, 9, 0, 0) === 'look,1.61,12,5,', at(1, 59, 9, 0, 0)); assert(at(1, 61, 9, 1, 0) === 'go,1.62,,,');
  assert(at(1, 62, 28, 1, 0) === 'look,1.62,24,29,'); assert(at(1, 62, 28, 0, 0) === 'look,1.62,27,5,'); assert(at(1, 62, 6, 1, 0) === 'talk,.,,,6'.replace('.', 'undefined.undefined'), at(1, 62, 6, 1, 0));
  assert(at(1, 62, 6, 1, 1) === 'look,1.62,27,5,'); assert(at(1, 62, 6, 0, 1) === 'look,1.62,24,29,'); assert(at(1, 62, 28, 1, 1) === 'go,3.8,,,', at(1, 62, 28, 1, 1));
  const a = JSON.parse(run('JSON.stringify(cpAnswers())')), ans = q => a.find(x => new RegExp(x[0], 'i').test(q))[1];
  assert(ans('Caterpie evolves into Metapod?') === 0 && ans('There are nine certified leagues') === 1 && ans('Poliwag evolves three times?') === 1, 'the Gym\'s quiz');
});
test('v160 bot: Victory Road\'s boulders: Strength first, then on to the switch; past the last fight there they don\'t matter', () => {
  const run = bot(); run(MON + upTo(114));
  let g = run(`next(here(1, 39, ${flags({ 0x805: 0 })}, { 359: 1 }))`); assert(g.kind === 'talk' && g.n === 39 && g.id === 5, J(g));
  g = run(`next(here(1, 39, ${flags()}, { 359: 1 }))`); assert(g.kind === 'push' && g.id === 5 && g.x === 20 && g.y === 16, J(g));
  run(upTo(121)); g = run(`next(here(3, 42, ${flags()}, { 359: 1 }))`); assert(g.kind === 'go' && g.g === 1 && g.n === 75, J(g));
});
test('v160 bot: in the League it goes for the team that\'s there this time, and on without a Pokémon Center', () => {
  const run = bot(); run(MON + upTo(121)); run(`asked = null; cpReady = f => { asked = f.bi; return false; }; next(here(1, 75, ${flags()}, { 359: 1 }, { 0x513E: 1 }))`); assert(run('asked') === 122);
  run(`next(here(1, 75, ${flags()}, { 359: 1 }, { 0x513E: 0 }))`); assert(run('asked') === 121);
  run('GL.party[0].hp = 1; CP.w = here(1, 76, {}, {}, { 0x5129: 0 })'); assert(run('cpHeal([1, 76])') === false);
});

test('v160 items: early on an Oran Berry before a Shell Bell, later the other way round, and the Bell once the berries are out', () => {
  const id = n => +Object.keys(D.items).find(k => D.items[k].n === n), O = id('Oran Berry'), B = id('Shell Bell'), S = id('Sitrus Berry'), all = new Map([[B, 10], [O, 10]]);
  const low = mon('Mankey', 15), high = mon('Snorlax', 60);
  assert(ADV.bestHeal(all, low) === O && ADV.bestHeal(all, high) === B, 'by its HP');
  assert(ADV.bestHeal(new Map([[B, 10], [O, 0]]), low) === B, 'no berries left');
  assert(ADV.bestHeal(new Map([[B, 1], [O, 1], [S, 1]]), low) === S, 'a Sitrus Berry still first');
  assert(ADV.healRank(B, low) >= 0 && ADV.bestHeal(all, low.s) === B, 'asked for a species alone: as before');
});
test('v160 levels: the experience each level takes is Radical Red\'s own', () => {
  // read from the game's table: a point under the plain formula here and there, so a boxed Pokémon right at 85 read as 84
  assert(SR.expFor(3, 85) === 636934 && SR.expFor(3, 84) === 613664 && SR.expFor(0, 85) === 614125 && SR.expFor(2, 45) === 98414, J([SR.expFor(3, 85), SR.expFor(2, 45)]));
  assert(SR.levelFromExp(3, 636934) === 85 && SR.levelFromExp(3, 636933) === 84);
});
test('v160 data: the creator\'s battle before the Pokémon League', () => {
  const t = D.trainers['24']; assert(t && t.party.length === 6 && t.party[0].lv === 250 && t.party[0].mv.join() === '153' && t.a.join() === 'Pokémon League');
});

test('v160 ways (needs RR_ROM): from Misty to the Champion there is one for every step', () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM)'); return; }
  const W = world(), ok = (from, to, has) => { W.place(...from); const w = W.way(to); assert(w, `no way from ${from} to ${to}`); if (has) assert(w.includes(has), `${from} to ${to}: over ${w}`); return w; };
  W.set({ flags: [0x820, 0x821, 0x237, 0x822, 0x823, 0x26D, 0x2A5], items: [0x153] });
  ok([1, 42, 12, 3], [1, 45, 16, 14, 1], '1.46');   // the Rocket Hideout: the arrows, an item in the way, the lift
  W.set({ flags: [0x23C, 0x23D, 0x2A6, 0x3E] }); ok([3, 6, 20, 20], [1, 51], '1.58');   // Silph Co.
  W.set({ items: [0x192] }); ok([3, 10, 40, 20], [1, 57]);
  W.set({ flags: [0x824, 0x54], items: [0x155, 0x156, 0x158] });
  const sea = ok([3, 7, 20, 20], [3, 8, 8, 4]); assert(!sea.includes('1.83'), 'not through the Seafoam Islands');
  W.set({ flags: [0x825, 0x826, 0x979] }); ok([3, 8, 20, 5], [1, 72]); ok([1, 72, 33, 20], [1, 72, 3, 6], '1.73');
  W.set({ flags: [0x827, 0x805] });
  const push = (from, id, x, y) => { W.place(...from); assert(W.H.pushWay(id, x, y), `boulder ${id} to ${x},${y}`); };
  push([1, 39, 11, 19], 5, 20, 16); W.set({ vars: { 0x4064: 100 } }); push([1, 40, 2, 9], 11, 2, 19); W.set({ vars: { 0x4065: 100 } }); push([1, 41, 34, 10], 10, 7, 7); W.set({ vars: { 0x4067: 100 } });
  push([1, 41, 8, 7], 8, 34, 18); push([1, 40, 34, 19], 12, 14, 19); W.set({ vars: { 0x4066: 100 } }); ok([1, 40, 15, 19], [3, 9]); ok([13, 0, 11, 15], [1, 75]);
});

test('v160 (needs RR_ROM): the barrier before Giovanni in the Rocket Hideout is open once both Grunts are beaten, seen from outside too', () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM)'); return; }
  const W = world(), m = W.H.mapOf(1, 45), solid = () => [...W.H.entered(m).tiles.values()].filter(t => t[1]).length;
  assert(solid() > 0, 'shut to begin with');
  W.set({ flags: [0x66e] }); assert(solid() > 0, 'one Grunt is not enough');
  W.set({ flags: [0x66f] }); assert(solid() === 0, 'open after both');
});
