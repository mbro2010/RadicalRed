// v172: Coach plays buys the three eggs there are and hatches each where nothing wild lives.
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const { ROM, world } = require('./romworld.js');
const J = JSON.stringify, SOLD = [0x97E, 0x97F, 0x99E];
const start = beaten => {
  const run = bot();
  run(`PLAY.setSpeed = () => 0; PLAY.pilot = g => { pil.push(g); return pil.length; }; pil = []; GL.party = [1, 2, 3, 4, 5, 6].map(p => mon(p, { lv: 99 })); S.roster = GL.party.map(g => ({ pid: g.pid, s: 158, lv: 99, box: 'party', key: 'k' + g.pid, nat: 0 }));
    S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: 'caught' }])); S.run.beaten = ${J(beaten)}; cpEvolve = () => false; cpErrands = () => false;
    eggParty = pid => { const b = new Uint8Array(600); if (pid) { b[500] = pid; b[532] = 1; b[519] = 6; } GL.partyBytes = b; };
    step = (g, n, f, money, it) => { const w = here(g, n, Object.assign({ 0x97E: 0, 0x97F: 0, 0x99E: 0, 0x26D: 0, 0x2A6: 0 }, f), Object.assign({ 363: 0 }, it)); w.money = money == null ? 9000 : money; pil.length = did.length = 0; CP.busy = 0; const r = cpEggs(w, m => m[0] === g && m[1] === n); return { r, go: did[0] || null, pil: pil[0] || null }; }; eggParty(0)`);
  return run;
};
test('v172 bot: an egg in Cerulean City with $5,000 and a free place in the party; straight into the PC', () => {
  const run = start([9]);
  let q = run('step(3, 3)'); assert(q.pil && J(q.pil.steps) === '[{"op":"deposit","pid":6}]', 'room first: ' + J(q));
  run('GL.party.pop()'); q = run('step(3, 3)'); assert(q.go.kind === 'talk' && q.go.g === 7 && q.go.n === 2 && q.go.id === 2, J(q));
  assert(!run('step(3, 3, {}, 4999)').r && !run('step(3, 3, { 0x97E: 1 })').r && !run('step(3, 2, { 0x99E: 1 })').r, 'no money, sold, and not back to it on foot');
  const a = run('cpAnswers()'), of = t => a.find(x => new RegExp(x[0], 'i').test(t))[1];
  assert(of('Hi there! You’re a trainer, arent you? I have an egg sent to me by a friend. Would you like it for 5000?') === 0 && of('Which one would you like?') === 1, 'yes, the Paldean one');
  run('eggParty(9)'); q = run('step(7, 2, { 0x97E: 1 })'); assert(J(q.pil.steps) === '[{"op":"deposit","pid":9}]', 'not hatched on the way: ' + J(q));
});
test('v172 bot: out of the PC only where it is to hatch, each place once, in the order they open', () => {
  const run = start([9, 22]), all = `{ ${SOLD.map(f => f + ': 1')} }`; run('GL.pc = [{ pid: 9, egg: true }, { pid: 10, egg: true }]');
  let q = run(`step(3, 3, ${all})`); assert(q.go.kind === 'go' && q.go.g === 1 && q.go.n === 30, J(q));
  q = run(`step(1, 30, ${all})`); assert(J(q.pil.steps) === '[{"op":"deposit","pid":6},{"op":"withdraw","pid":9}]', J(q));
  run('GL.party.pop(); GL.pc.shift(); eggParty(9)'); q = run(`step(1, 30, ${all})`); assert(q.go.kind === 'pace' && q.go.hatch && q.go.n === 30, J(q));
  run('eggParty(0); S.run.enc["Underground Path"] = { r: "caught" }'); assert(!run(`step(3, 3, ${all})`).r, 'Lavender Town isn\'t open yet');
  run('S.run.beaten.push(35)'); q = run(`step(3, 3, ${all})`); assert(q.go.g === 3 && q.go.n === 4, J(q));
  assert(!run(`step(1, 41, ${all})`).r, 'not out of a dungeon for it');
});
test('v172 bot: no more eggs than places left; from another town only once it flies', () => {
  const run = start([9, 22, 23]); run('GL.party.pop()');
  assert(!run('step(3, 6, { 0x97E: 1 })').r); let q = run('step(3, 6, { 0x97E: 1 }, 9000, { 363: 1 })'); assert(q.go.g === 3 && q.go.n === 5 && q.go.id === 9, J(q));
  run('for (const n of CP_NEST) S.run.enc[n[0]] = { r: "caught" }'); assert(!run('step(3, 3, {}, 9000, { 363: 1 })').r, 'nowhere left');
});
if (ROM) test('v172 hands: to and fro with an egg in the party, until it has hatched', () => {
  const W = world(), P = 0x02024284; W.place(1, 30, 5, 5); W.w32(0x030030F4, 0x080565B5); W.w8(0x03000EA8, 2); W.w8(P + 32, 1); W.w8(P + 19, 6);
  W.H.start({ kind: 'pace', hatch: true, g: 1, n: 30 }); let moved = false; for (let i = 0; i < 60; i++) moved = moved || !!(W.H.keys() & 0xF0);
  assert(moved && W.H.busy(), 'walks'); W.w8(P + 19, 2); W.H.keys(); assert(!W.H.busy(), 'over');
});
