// v125: from the player's run (Dec 20, before Terry): the party set-up stopped 'slow' with three TMs to teach (25 steps
// at fast-forward ran past four minutes of game time in all), and its retry took Mantine's Air Balloon twice (the TM
// step went through the Pokémon menu, where Take was picked for it). The time now counts from the last step done, and a
// TM step backs out of the Pokémon menu to the bag's TM Case.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert } = require('./lib');
const APP = path.join(__dirname, '../app');

/** The game thread with a made-up memory: w8/w16/w32 write it, tasks(...) sets the active tasks, keys(p, g) runs a goal. */
function game() {
  const posts = [];
  const box = { console, setTimeout, clearTimeout, performance: { now: () => 0 }, RRCore: { GBACore: class {}, W: 240, H: 160 } };
  box.self = box; box.postMessage = m => posts.push(m); box.importScripts = () => {};
  const ctx = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(APP, 'emu/play-worker.js'), 'utf8'), ctx, { filename: 'play-worker.js' });
  const ew = new Uint8Array(0x40000), iw = new Uint8Array(0x8000);
  const at = a => (a >= 0x03000000 ? [iw, a - 0x03000000] : [ew, a - 0x02000000]);
  const w8 = (a, v) => { const [m, o] = at(a); m[o] = v & 0xFF; }, w16 = (a, v) => { w8(a, v); w8(a + 1, v >> 8); }, w32 = (a, v) => { w16(a, v & 0xFFFF); w16(a + 2, (v >>> 16) & 0xFFFF); };
  box.__core = { read: (a, n) => { const [m, o] = at(a); return m.slice(o, o + n); } };
  vm.runInContext('core = __core;', ctx);
  const get = e => vm.runInContext(e, ctx);
  const tasks = (...fs2) => { for (let i = 0; i < 16; i++) { w32(get('CA.TASKS') + 40 * i, fs2[i] || 0); w8(get('CA.TASKS') + 40 * i + 4, fs2[i] ? 1 : 0); } };
  const party = mons => { mons.forEach(([pid, lv], i) => { w32(get('LA.PARTY') + 100 * i, pid); w8(get('LA.PARTY') + 100 * i + 84, lv); }); w8(get('LA.PARTY_N'), mons.length); };
  // a Rare Candy in the Items pocket (5 of them)
  w32(get('CA.POCKETS'), 0x02030000); w16(get('CA.POCKETS') + 4, 4); w16(0x02030000, get('CA.RARE_CANDY')); w16(0x02030002, 5);
  const keys = (p, g) => { box.__p = p; box.__g = g; get('pilot = __p; pilot.goal = __g'); return get(`${g.kind === 'forget' ? 'forgetKeys' : g.kind === 'party' ? 'setupKeys' : 'candyKeys'}(__p, __g, (k, n) => k)`); };
  const fresh = () => ({ id: 5, moves: 0, out: 0, frames: 0, presses: 0 });
  return { get, w8, w16, w32, tasks, party, keys, fresh, posts };
}

test('v125 set-up: a TM step never picks Take in the Pokémon menu; it backs out to the bag', () => {
  const G = game(), K = G.get('PA.K');
  G.party([[11, 56], [22, 56]]);
  G.w16(G.get('LA.PARTY') + 100 * 0 + 28, 0);   // the unencrypted kind: its moves read from +44
  G.w32(G.get('LA.CB2'), G.get('PA.CB2_PARTY'));
  const step = { op: 'tm', pid: 11, move: 521, item: 380 };
  const g = { kind: 'party', steps: [step] };
  // the party menu from Start (no item in use), the cursor on the TM's Pokémon: B, not A
  G.w8(G.get('CA.PARTY_ACTION'), 0); G.tasks(G.get('CA.T_PICK')); G.w8(G.get('PA.PARTY_SLOT'), 0);
  const p = Object.assign(G.fresh(), { si: 0, stepsDone: 0 });
  assert(G.keys(p, g) === K.B, 'out of the Pokémon menu');
  // its context menu up (Take in it): B, never Take
  G.tasks(G.get('PM.T_CTX'));
  assert(G.keys(Object.assign(G.fresh(), { si: 0, stepsDone: 0 }), g) === K.B, 'no Take for a TM step');
});

test('v125 set-up: the time limit counts from the last step done, not the whole set-up', () => {
  const G = game();
  const p = Object.assign(G.fresh(), { si: 3, stepsDone: 3, hold: 0, gap: 0, frames: 60 * 239, goal: { kind: 'party', steps: [] } });
  G.w32(G.get('LA.CB2'), 0);
  G.get('pilot = null'); const box = G.get('this'); box.__pp = p; G.get('pilot = __pp');
  G.posts.length = 0;
  for (let i = 0; i < 120; i++) G.get('pilotKeys()');
  assert(!G.posts.some(m => m.why === 'slow'), 'a step just done: the clock starts again');
  p.frames = 60 * 241;
  G.get('pilotKeys()');
  assert(G.posts.some(m => m.why === 'slow'), 'four minutes on one step: slow');
});
module.exports = { game };   // v163.test.js
