// v159: a set-up can't leave the game frozen (the game thread goes back to just before the step and tries again), and a
// second resume point from before the set-up. The game here is made up: memory that answers no button.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert } = require('./lib');
const EMU = path.join(__dirname, '../app/emu'), APP = path.join(__dirname, '../app');

function worker() {
  const box = { posted: [], console, WebAssembly, setTimeout, clearTimeout, performance: { now: () => 0 }, requestAnimationFrame: () => 0, ImageData: class { constructor(w, h) { this.data = new Uint8ClampedArray(w * h * 4); } } };
  box.self = box; const ctx = vm.createContext(box);
  box.importScripts = (...fs_) => fs_.forEach(f => vm.runInContext(fs.readFileSync(path.join(EMU, f), 'utf8'), ctx));
  box.postMessage = m => box.posted.push(m);
  vm.runInContext(fs.readFileSync(path.join(EMU, 'play-worker.js'), 'utf8'), ctx);
  const get = e => vm.runInContext(e, ctx), ew = new Uint8Array(0x40000), iw = new Uint8Array(0x8000);
  const wr32 = (a, v) => { const m = a >>> 24 === 2 ? ew : iw, o = a & 0xFFFFFF; for (let i = 0; i < 4; i++) m[o + i] = v >>> 8 * i & 0xFF; };
  let n = 0, loads = 0, saves = 0;
  box.__core = {
    frame() { n++; }, audio: () => new Int16Array(0), savesSettled: () => 0, saveBusy: () => false, frameCount: () => n, ewram: () => ew,
    save: () => new Uint8Array(4), x: { emu_audio_rate: () => 32768 },
    read: (a, l) => (a >>> 24 === 2 ? ew.slice(a & 0xFFFFFF, (a & 0xFFFFFF) + l) : a >>> 24 === 3 ? iw.slice(a & 0xFFFFFF, (a & 0xFFFFFF) + l) : new Uint8Array(l)),
    saveState() { saves++; return { e: ew.slice(), i: iw.slice() }; }, loadState(s) { loads++; ew.set(s.e); iw.set(s.i); },
  };
  get('core = __core');
  const task = f => { iw[get('CA.TASKS') - 0x03000000 + 4] = f ? 1 : 0; wr32(get('CA.TASKS'), f || 0); };
  const party = pids => { ew[get('LA.PARTY_N') - 0x02000000] = pids.length; pids.forEach((p, i) => wr32(get('LA.PARTY') + 100 * i, p)); };
  wr32(get('LA.CB2'), get('PA.CB2_PARTY')); task(get('CA.T_PICK')); party([11, 22, 33]);
  return { box, get, task, party, run: k => { for (let i = 0; i < k; i++) get('runOne()'); }, loads: () => loads, saves: () => saves, answer: () => box.posted.filter(m => m.type === 'pilot').pop() };
}
const go = w => w.box.onmessage({ data: { type: 'pilot', id: 5, goal: { kind: 'party', steps: [{ op: 'swap', pid: 11, with: 22 }, { op: 'swap', pid: 11, with: 33 }] } } });

test('v159 a game that freezes in the middle of a swap goes back to before it and the set-up carries on', () => {
  const w = worker(); go(w); w.run(4);
  assert(w.saves() === 1, 'the game is kept before the step');
  w.task(0); w.run(1100); assert(w.loads() === 0 && !w.answer(), 'a long wait alone is nothing');
  w.run(300);
  assert(w.loads() === 1 && w.get('activeTasks()').includes(w.get('CA.T_PICK')), 'frozen: back to the party list');
  assert(!w.answer(), 'and the set-up is still on');
  w.run(100); w.party([22, 11, 33]); w.run(60); w.party([22, 33, 11]); w.run(60);   // the swaps take now
  assert(w.get('pilot.stepsDone') === 2 && w.get('pilot.si') === 2, 'both steps done');
});

test('v159 it tries a step again twice, then stops with the game back at the kept moment', () => {
  const w = worker(); go(w);
  for (let i = 0; i < 12000 && !w.answer(); i++) { if (w.get('pilot.presses') > 0) w.task(0); w.run(1); }
  const a = w.answer(); assert(a && !a.ok && a.why === 'slow', JSON.stringify(a));
  assert(w.loads() === 3 && a.froze.length === 3, 'two more tries, and the last one put back: ' + w.loads());
  assert(w.get('activeTasks()').includes(w.get('CA.T_PICK')), 'the game takes buttons again');
});

test('v159 stopping a frozen set-up yourself puts the game back too; stopping a moving one touches nothing', () => {
  let w = worker(); go(w); w.run(4); w.task(0); w.run(400);
  w.box.onmessage({ data: { type: 'pilot', id: 6, goal: null } });
  assert(w.loads() === 1 && w.answer() && w.answer().why === 'replaced', 'back, and stopped');
  w = worker(); go(w); w.run(40); w.box.onmessage({ data: { type: 'pilot', id: 6, goal: null } });
  assert(w.loads() === 0, 'nothing undone');
});

function page(o) {
  const src = fs.readFileSync(path.join(APP, 'play.js'), 'utf8'), a = src.indexOf('    /** (v159) A second, older resume point'), b = src.indexOf('    /** (v158) When you last played here, kept apart');
  const kv = o.kv || {}, box = { Date: { now: () => o.now || 0 }, kv };
  vm.createContext(box);
  vm.runInContext(`const playing = true, worker = {}, rom = { sha1: 'R' }; const ask = async () => (${JSON.stringify(o.snap || null)}); const store = { get: async k => kv[k], put: async (k, v) => { kv[k] = v; } }; ${src.slice(a, b)}`, box);
  return { kv, run: e => vm.runInContext(e, box) };
}
test('v159 the second resume point is kept only from the map, and offered only near the usual one', async () => {
  let p = page({ now: 1000, snap: { state: 'S', save: 'V', map: true } }); p.run('markBefore()'); await new Promise(r => setTimeout(r, 5));
  assert(p.kv['resume-before'] && p.kv['resume-before'].at === 1000 && p.kv['resume-before'].rom === 'R');
  p = page({ kv: { 'resume-before': 'OLD' }, snap: { state: 'S', save: 'V', map: false } }); p.run('markBefore()'); await new Promise(r => setTimeout(r, 5));
  assert(p.kv['resume-before'] === 'OLD', 'from a menu, frozen or not, the good one stays');
  p = page({ kv: { 'resume-before': { rom: 'R', at: 1000, state: 'S' } } });
  assert(await p.run('beforeSpot({ at: 61000 })'), 'a minute later: offered');
  assert(!(await p.run('beforeSpot({ at: 3e6 })')), 'long after: not');
  assert(!(await p.run('beforeSpot(null)')) && !(await p.run('beforeSpot({ at: 900 })')), 'nor without a later spot');
});
