// v121: the Rare Candy levelling, from the player's run (Dec 19, "Level up Pokémon?" to 34): it closed the bag and the
// menus and opened them again for every Pokémon, and it answered a move it didn't want with Yes and then backed out of
// the forget-a-move screen. Now the party menu stays up with the Rare Candy between Pokémon (closed once before the PC
// moves and at the end), and a move the Coach doesn't want is No, then "Stop trying to teach ...?" Yes. Also: a PC
// Pokémon that showed up in the party late is levelled before the turn's Pokémon go back, and each move is noted once.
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
  const keys = (p, g) => { box.__p = p; box.__g = g; get('pilot = __p; pilot.goal = __g'); return get(`${g.kind === 'forget' ? 'forgetKeys' : 'candyKeys'}(__p, __g, (k, n) => k)`); };
  const fresh = () => ({ id: 5, moves: 0, out: 0, frames: 0, presses: 0 });
  return { get, w8, w16, w32, tasks, party, keys, fresh, posts };
}

test('v121 game: with more to level, the party menu stays up with the Rare Candy; the next goal starts from it', () => {
  const G = game(), K = G.get('PA.K');
  G.party([[11, 34], [22, 27]]);
  G.w32(G.get('LA.CB2'), G.get('PA.CB2_PARTY')); G.w8(G.get('CA.PARTY_ACTION'), 3); G.w16(G.get('CA.ITEM'), G.get('CA.RARE_CANDY'));
  G.tasks(G.get('CA.T_PICK')); G.w8(G.get('PA.PARTY_SLOT'), 0);
  // the first one is at the cap: without stay it backs out (B), with stay it ends there and says the menu is open
  assert(G.keys(G.fresh(), { kind: 'candy', pid: 11, to: 34, auto: true }) === K.B, 'no stay: B out');
  const p = G.fresh(); p.cur0 = 1;
  assert(G.keys(p, { kind: 'candy', pid: 11, to: 34, auto: true, stay: true }) === 0, 'stay: no key');
  const end = G.posts.pop();
  assert(end.type === 'pilot' && end.ok && end.why === 'done' && end.open === true && end.cur0 === 1, 'done, open: ' + JSON.stringify(end));
  // the next Pokémon's goal on the same screen: the cursor to its slot (slot 1 is to the right), then A; never B
  assert(G.keys(G.fresh(), { kind: 'candy', pid: 22, to: 34, auto: true, stay: true }) === K.RIGHT, 'to the next Pokémon');
  G.w8(G.get('PA.PARTY_SLOT'), 1);
  assert(G.keys(G.fresh(), { kind: 'candy', pid: 22, to: 34, auto: true, stay: true }) === K.A, 'a Rare Candy on it');
  // the close goal: B out of the party menu, and it keeps the player's Start menu cursor
  const c = G.fresh();
  assert(G.keys(c, { kind: 'candy', close: true, cur0: 1 }) === K.B && c.cur0 === 1, 'close: B, the cursor remembered');
});

test('v121 game: a move offered with four known stops at the question; No keeps the four, Yes goes to the pick', () => {
  const G = game(), K = G.get('PA.K');
  G.party([[11, 30]]);
  G.w32(G.get('LA.CB2'), G.get('PA.CB2_PARTY')); G.w8(G.get('CA.PARTY_ACTION'), 3); G.w16(G.get('CA.ITEM'), G.get('CA.RARE_CANDY'));
  // "... wants to learn ..." still printing: A on; "Delete a move to make room?" up: it stops there, nothing pressed
  G.tasks(G.get('CA.T_PROMPT[0]'));
  assert(G.keys(G.fresh(), { kind: 'candy', pid: 11, to: 34, auto: true }) === K.A, 'the message: on');
  G.tasks(G.get('CA.T_PROMPT[1]'), G.get('PM.T_YESNO')); G.w8(G.get('CA.MENU_CUR'), 0);
  assert(G.keys(G.fresh(), { kind: 'candy', pid: 11, to: 34, auto: true }) === 0, 'no key at the question');
  const end = G.posts.pop();
  assert(end.ok && end.why === 'prompt' && end.ask === true, 'prompt: ' + JSON.stringify(end));
  // keep the four: No (B), then "Stop trying to teach ...?" Yes (A, Yes is first), then the party menu again: done
  const p = G.fresh();
  assert(G.keys(p, { kind: 'forget', pid: 11, slot: 4 }) === K.B && p.saidNo && p.chosen, 'No');
  G.tasks(G.get('PM.T_YESNO')); G.w8(G.get('CA.MENU_CUR'), 1);
  assert(G.keys(p, { kind: 'forget', pid: 11, slot: 4 }) === K.UP, 'the cursor to Yes');
  G.w8(G.get('CA.MENU_CUR'), 0);
  assert(G.keys(p, { kind: 'forget', pid: 11, slot: 4 }) === K.A, '"Stop trying to teach?" Yes');
  G.tasks(G.get('CA.T_PICK'));
  G.keys(p, { kind: 'forget', pid: 11, slot: 4 });
  const done = G.posts.pop();
  assert(done.ok && done.why === 'done', 'done: ' + JSON.stringify(done));
  // if the No didn't take and the forget screen came up anyway: its own pick of the new move, not a stop
  G.w32(G.get('LA.CB2'), G.get('CA.CB2_SUMMARY[0]')); G.tasks();
  const q = G.fresh(); q.chosen = true; q.saidNo = true;
  G.posts.length = 0;
  G.keys(q, { kind: 'forget', pid: 11, slot: 4 });
  assert(!G.posts.length && q.pk2, 'the summary\'s pick of the new move');
  // forget one: Yes (the cursor up to it first), then the summary screen's pick
  G.w32(G.get('LA.CB2'), G.get('PA.CB2_PARTY')); G.tasks(G.get('CA.T_PROMPT[1]'), G.get('PM.T_YESNO')); G.w8(G.get('CA.MENU_CUR'), 1);
  const r = G.fresh();
  assert(G.keys(r, { kind: 'forget', pid: 11, slot: 2 }) === K.UP, 'to Yes');
  G.w8(G.get('CA.MENU_CUR'), 0);
  assert(G.keys(r, { kind: 'forget', pid: 11, slot: 2 }) === K.A && !r.chosen, 'Yes, then the summary screen picks');
});

/** The page's scripts (as tests/v120.test.js loads them), with a made-up game thread (PLAY.pilot). */
function page() {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="((?:coach|next)\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any, addEventListener() {}, removeEventListener() {} };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  const lib = require('./lib'); box.__D = lib.D; box.__E = lib.E; box.__ADV = lib.ADV;
  const run = src => vm.runInContext(src, ctx);
  run(`D = __D; E = __E; ADV = __ADV; store.ready = true; S.example = false; S.run = newRun(1); store.saveRun = () => {}; paintSoon = () => {}; addNote = (h) => (__notes = (typeof __notes === 'undefined' ? [] : __notes)).push(h);
    __sent = []; PLAY = { inGame: true, speed: 3, setSpeed() {}, pilot(g) { if (!g) return 0; __sent.push(g); return __sent.length; } };`);
  return { run };
}

test('v121 page: the levelling keeps the menu open between Pokémon and closes it before the PC moves', () => {
  const { run } = page();
  run(`GL.party = [{ pid: 11, s: 1, lv: 27, mv: [33, 0, 0, 0], hp: 10 }, { pid: 22, s: 4, lv: 27, mv: [10, 0, 0, 0], hp: 10 }]; capNow = () => 34;`);
  run(`candyStart(11, true, { moves: true, lvl: true, stay: true })`);
  assert(run('__sent[0].kind') === 'candy' && run('__sent[0].stay') === true, 'the goal stays open');
  // the game thread's answer: done, the menu open; the next one's goal carries the Start menu's cursor on
  run(`GL.candy.lvl = false; onCandy({ type: 'pilot', id: 1, ok: true, why: 'done', used: 7, open: true, cur0: 2 })`);
  assert(run('GL.candyOpen && GL.candyOpen.cur0') === 2, 'open noted');
  run(`candyStart(22, true, { moves: true, lvl: true, stay: true })`);
  assert(run('__sent[1].cur0') === 2 && run('GL.candyOpen') === null, 'the next goal starts from the open menu');
  run(`GL.candy.lvl = false; onCandy({ type: 'pilot', id: 2, ok: true, why: 'done', used: 7, open: true, cur0: 2 })`);
  // the PC moves: the menu is closed first, then the moves go
  run(`GL.lvl = { turn: { stage: 'level' }, at: Date.now(), lastStep: Date.now(), levelled: [], used: 0, picked: 0, sp0: new Map(), skipped: [] }; lvlPilot([{ op: 'deposit', pid: 22 }], 'backcheck');`);
  assert(run('__sent[2].close') === true && run('__sent.length') === 3, 'close first: ' + run('JSON.stringify(__sent[2])'));
  run(`onCandy({ type: 'pilot', id: 3, ok: true, why: 'done' })`);
  assert(run('__sent[3].kind') === 'party' && run('GL.lvl.turn.stage') === 'backcheck', 'then the PC moves');
});

test('v121 page: a PC Pokémon that came out late is levelled before they go back', () => {
  const { run } = page();
  run(`document = { hidden: false }; capNow = () => 34; __lc = []; lvlCandy = pid => __lc.push(pid); lvlPilot = (st, nx) => (__pc = nx);
    GL.party = [{ pid: 1, s: 1, lv: 34, mv: [], hp: 5 }, { pid: 7, s: 4, lv: 22, mv: [], hp: 5 }]; GL.partyPids = [1, 7];
    GL.lvl = { to: 34, phase: 'pc', tried: new Set(), at: Date.now(), lastStep: Date.now(), levelled: [], used: 0, picked: 0, sp0: new Map(), skipped: [],
      turn: { stage: 'level', batch: [7, 9], temp: [], left: [], seen: [9], order: [1] } };`);
  run('lvlTick0()');
  assert(run('JSON.stringify(__lc)') === '[7]', 'the late one is levelled: ' + run('JSON.stringify(__lc)'));
  run('lvlTick0()');
  assert(run('typeof __pc') === 'string' && run('__pc') === 'backcheck', 'then they go back');
});

test('v121 page: a move the strip already noted is not noted (or logged) a second time', () => {
  const { run } = page();
  run(`__lm = []; logMoveChoice = (...a) => __lm.push(a); __notes = [];
    GL.party = [{ pid: 11, s: 1, lv: 30, mv: [1, 2, 3, 4], hp: 10 }];
    GL.candy = { pid: 11, name: 'X', s0: 1, to: 34, moves: true, picked: 0, paused: 'check', pausedAt: Date.now() - 3000,
      pick: { id: 9, slot: 4, forget: null, mvBefore: [1, 2, 3, 4], L: { done: 'skipped' }, s: 1, lv: 30, moves: [1, 2, 3, 4] } };
    candyGo = () => (__go = 1); candyCheck(GL.candy);`);
  assert(run('__lm.length') === 0 && run('__notes.length') === 0 && run('__go') === 1, 'once: ' + run('__lm.length') + ' ' + run('__notes.length'));
});
