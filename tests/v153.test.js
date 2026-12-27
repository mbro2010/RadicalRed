// v153: the recorder: where you walk, heals, items and shopping, kept with the run (coach/track.js; the game thread's trackWalk and trackBag).
const fs = require('fs'), path = require('path');
const { test, assert } = require('./lib');
const { nextPage } = require('./page');
const J = JSON.stringify, read = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8');
/** The game thread's part, on made-up memory: { at(g, n, x, y), bag(money, [[pocket, id, count]]), W }. */
function thread() {
  const w = read('emu/play-worker.js'), src = w.slice(w.indexOf('const TRK = {'), w.indexOf('function liveSample(force)'));
  const mem = new Uint8Array(0x40000), SB = 0x02001000, PT = 0x02000100, o = a => a - 0x02000000;
  const w16 = (a, v) => { mem[o(a)] = v & 255; mem[o(a) + 1] = v >> 8 & 255; }, w32 = (a, v) => { w16(a, v & 0xFFFF); w16(a + 2, v >>> 16); };
  const rd = (a, n) => mem.slice(o(a), o(a) + n), rd16 = a => mem[o(a)] | mem[o(a) + 1] << 8, rd32 = a => (rd16(a) | rd16(a + 2) << 16) >>> 0;
  w32(0x02000000, SB); for (let p = 0; p < 5; p++) { w32(PT + 8 * p, 0x02010000 + 0x400 * p); w16(PT + 8 * p + 4, 20); }
  const W = new Function('rd', 'rd16', 'rd32', 'LA', src + '; return { trackWalk, trackBag, trackOut };')(rd, rd16, rd32, { SB1_PTR: 0x02000000, POCKETS: PT });
  return { W, before: () => Buffer.from(mem).toString('hex'), at: (g, n, x, y) => { w16(SB, x); w16(SB + 2, y); mem[o(SB) + 4] = g; mem[o(SB) + 5] = n; W.trackWalk(); },
    bag: (money, list) => { w32(SB + 0x290, money); mem.fill(0, 0x10000, 0x10000 + 0x1400); const k = [0, 0, 0, 0, 0]; for (const [p, id, n] of list) { const a = 0x02010000 + 0x400 * p + 4 * k[p]++; w16(a, id); w16(a + 2, n); } } };
}
test('v153 game thread: a walk is its start and its steps, a new one on each map and after a jump', () => {
  const { W, at } = thread();
  for (const [x, y] of [[5, 5], [6, 5], [7, 5], [7, 5], [7, 4], [9, 4], [8, 4]]) at(3, 1, x, y);
  at(5, 4, 7, 8); at(5, 4, 7, 7); at(5, 4, 1, 1);
  const o = W.trackOut(true, false); assert(J(o.walk) === J([[3, 1, 5, 5, 'R2UR2L'], [5, 4, 7, 8, 'U']]) && o.cut === true, J(o));
  assert(W.trackOut(true, false) === null, 'nothing twice');
});
test('v153 game thread: the bag and the money when they change, whatever the order; memory is only read', () => {
  const { W, bag, before } = thread(); bag(3000, [[0, 13, 2], [2, 4, 5]]);
  const was = before(), a = W.trackOut(false, true); assert(a.inv.money === 3000 && J(a.inv.items) === '[[0,13,2],[2,4,5]]', J(a)); assert(before() === was);
  bag(3000, [[2, 4, 5], [0, 13, 2]]); assert(W.trackOut(false, true) === null, 'sorted: the same bag');
  bag(2400, [[0, 13, 4], [2, 4, 5]]); assert(W.trackOut(false, true).inv.money === 2400);
  const w = read('emu/play-worker.js'), src = w.slice(w.indexOf('const TRK = {'), w.indexOf('function liveSample(force)')); assert(!/ewram|wrBytes|\.write/.test(src));
});
const page = more => { const p = nextPage(more); p.run('GL.decided = "follow"; GL.st = { phase: "overworld", g: 3, n: 1 }; saved = []; store.saveTrack = (no, id, d) => { saved.push([no, id, JSON.parse(JSON.stringify(d))]); return Promise.resolve(); }'); return p.run; };
test('v153 page: what changed in the bag, what was paid, and where; a loaded save is a jump, not a purchase', () => {
  const run = page();
  run('trackIn({ cut: true, walk: [[3, 1, 5, 5, "R2U"]], inv: { money: 3000, items: [[0, 13, 2], [2, 4, 5]] } }); trackIn({ inv: { money: 2400, items: [[0, 13, 4]] } })');
  let ev = JSON.parse(run('JSON.stringify(TRK.ev)')); assert(ev.length === 3 && ev[0][0] === 'w' && ev[1][0] === 'i' && J(ev[2].slice(2)) === J([3, 1, -600, { '0:13': 2, '2:4': -5 }]), J(ev));
  assert(run('TRK.steps') === 3 && /3 steps/.test(run('trackLine()')));
  run('trackIn({ cut: true, inv: { money: 9000, items: [] } })'); ev = JSON.parse(run('JSON.stringify(TRK.ev)')); assert(ev[3][0] === 'c' && ev[4][0] === 'i' && ev.length === 5, J(ev));
});
test('v153 page: only your run\'s game: held until the Coach knows whose it is, let go if it isn\'t', () => {
  const run = page(); run('GL.decided = null; trackIn({ walk: [[3, 1, 5, 5, "R"]] })'); assert(run('TRK.ev.length') === 0 && run('TRK.wait.length') === 1);
  run('GL.decided = "follow"; trackIn({ walk: [[3, 1, 6, 5, "R"]] })'); assert(run('TRK.ev.length') === 2 && run('TRK.wait.length') === 0);
  run('GL.decided = null; trackIn({ walk: [[3, 1, 5, 5, "R"]] }); GL.decided = "no"; trackIn({ walk: [[3, 1, 6, 5, "R"]] })'); assert(run('TRK.ev.length') === 2 && run('TRK.wait.length') === 0);
});
test('v153 page: documents of their own per visit, a new one when it is long and for a new run, none read back', () => {
  const run = page(); run('for (let i = 0; i < 700; i++) trackIn({ walk: [[3, 1, i, 5, "R5U3L2D9R5U3L2D9"]] }); trackFlush()');
  assert(run('saved.length') === 2 && run('saved[0][2].page') === 0 && run('saved[1][2].page') === 1 && run('JSON.stringify(saved[0][2].ev).length') < 25000);
  assert(run('saved[0][2].ev.length + saved[1][2].ev.length') === 700, 'every line in one of them'); assert(/^trk-1-/.test(run('saved[0][1]')));
  run('trackFlush()'); assert(run('saved.length') === 2, 'nothing new: nothing written');
  run('trackIn({ walk: [[3, 1, 1, 1, "U"]] }); S.run.no = 2; trackIn({ walk: [[4, 1, 1, 1, "U"]] }); trackFlush()'); assert(run('saved[2][0]') === 1 && run('saved[3][0]') === 2, 'the last steps stay with the run they were in');
});
test('v153 page: a heal, and who did it', () => {
  const run = page(); run('p = (a, b) => [{ pid: 1, hp: a, maxHp: 40 }, { pid: 2, hp: b, maxHp: 30 }]; trackHeal(p(10, 30), p(30, 30)); trackHeal(p(10, 3), p(40, 30)); GL.centerAt = Date.now(); trackHeal(p(10, 3), p(40, 30)); trackHeal(p(40, 30), p(20, 30))');
  assert(J(run('TRK.ev').map(e => e[6])) === J(['item', 'vial', 'nurse']), J(run('TRK.ev')));
});
test('v153 store: under logs/tracks in your account; in this browser only the last three runs', async () => {
  const p = nextPage(), put = []; p.box.sink = put;
  p.run('store.mode = "db"; store.col = { doc: a => ({ collection: b => ({ doc: id => ({ set: body => { sink.push([a, b, id, body]); return Promise.resolve(); } }) }) }) }; store.saveTrack(3, "trk-3-a-0", { page: 0, at: 1, ev: [["w", 0]] })');
  await p.run('store.tq'); assert(put.length === 1 && put[0].slice(0, 3).join('/') === 'logs/tracks/trk-3-a-0' && put[0][3].run === 3 && put[0][3].ev === '[["w",0]]', J(put));
  const q = nextPage(); q.run('store.mode = "local"');
  if (q.run('typeof Object.keys(localStorage)') === 'object') for (const no of [1, 2, 3, 4]) q.run(`store.saveTrack(${no}, "trk-${no}-a-0", { page: 0, at: 1, ev: [] })`);
  assert(q.kept[Object.keys(q.kept).find(k => /:trk:trk-4-a-0$/.test(k))], J(Object.keys(q.kept)));
});
