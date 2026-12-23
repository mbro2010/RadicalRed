// v138: an empty TM Case is believed too. Before, the free TMs along the way counted as yours until the first one was in
// the case (and again at each new place), so a plan asked for moves from TMs you didn't have.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D, E } = require('./lib');

const APP = path.join(__dirname, '../app');

/** The Coach's page scripts (coach/ and next/, as index.html loads them) in one sandbox, as coach.test.js does. */
function pageScope() {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="((?:coach|next)\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any,
    addEventListener: () => {}, removeEventListener: () => {} };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files.filter(f => f !== 'coach/runs.js')) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  vm.runInContext(fs.readFileSync(path.join(APP, 'coach/runs.js'), 'utf8'), ctx, { filename: 'coach/runs.js' });
  const lib = require('./lib'); box.__D = lib.D; box.__E = lib.E; box.__ADV = lib.ADV; box.__mon = lib.mon;
  const run = src => vm.runInContext(src, ctx);
  run(`D = __D; E = __E; ADV = __ADV; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {}; runLog = () => {}; hasRelearner = () => true;`);
  return run;
}

/** The page with a run where two free TMs lie on the way (5 on a route, 6 in a forest) and one is sold (7); the game's
 *  status comes in as the game thread sends it. */
function withGame() {
  const run = pageScope();
  run(`FLOW = {}; var WAY = new Map([[5, { how: 'found', area: 'Route 2', via: null }], [6, { how: 'found', area: 'Viridian Forest', via: null }], [7, { how: 'shop', area: 'Pewter City', via: null }]]);
    tmSources = () => WAY; runProgress = () => ({ current: 0 }); var PHASE = 'overworld', CASE = [];
    LIVE = { decodeStatus: x => ({ phase: PHASE, tmCase: CASE && new Set(CASE), partyN: 0, balls: 0 }) };
    var tick = () => { try { onLive({ st: {} }); } catch (e) { /* the rest of the page isn't up here */ } return tmsHave().join(); };`);
  return run;
}

test('v138 TMs: with an empty TM Case none on the way count as yours', () => {
  const run = withGame();
  assert(run('tmsHave().join()') === '5,6', 'without the game: the ones along the way, as a guess');
  assert(run('tick()') === '', 'the game shows an empty case: none are yours');
  assert(run('tmsByFight(0).join()') === '5,6,7', 'the ones you can get now are still open to a plan');
  assert(/Read from your TM Case/.test(run(`tmCaseHTML()`)), 'and the list says it was read');
});

test('v138 TMs: a case that isn\'t there yet is not taken for an empty one', () => {
  const run = withGame();
  assert(run(`PHASE = 'title'; tick()`) === '5,6', 'the title screen');
  assert(run(`PHASE = 'overworld'; CASE = null; tick()`) === '5,6', 'a case that can\'t be read');
  assert(run(`GL.decided = 'no'; CASE = []; tick()`) === '5,6', 'a game the Coach isn\'t following');
});

test('v138 TMs: one you pick up is yours at once, and a new place adds no guesses', () => {
  const run = withGame();
  run('tick()');
  assert(run('CASE = [5]; tick()') === '5', 'picked up: yours');
  assert(run(`WAY = new Map([...WAY, [8, { how: 'found', area: 'Route 3', via: null }]]); S.run.beaten = [0]; tick()`) === '5', 'a TM at the next place isn\'t yours until it\'s in the case');
  assert(run(`S.run = newRun(2); CASE = []; tick()`) === '', 'nor in the next run');
});

test('v138 TMs: a plan already made says where to pick the TM up, as things are now', () => {
  const run = withGame();
  run('tick()');
  const how = () => run(`teachHow({ id: 156, tm: 5, have: true, where: '' })`);
  assert(/^TM06, pick it up on Route 2$/.test(how()), 'not "in your case": ' + how());
  assert(/pick it up in Viridian Forest/.test(run(`teachHow({ id: 527, tm: 6, have: true })`)) && /buy it in Pewter City/.test(run(`teachHow({ id: 1, tm: 7 })`)), 'the forest\'s and the shop\'s');
  run(`S.roster = [{ key: 'a', pid: 1, s: 1, lv: 20, box: 'party', mv: [33, 45, 22, 14] }]; GL.party = [{ pid: 1, s: 1, lv: 20, it: null, mv: [33, 45, 22, 14] }];
    var RES = { lineup: [0], roster: [{ key: 'a' }], lead: 0, gives: {}, before: {}, setupBy: { a: { mv: [33, 156, 22, 14], mvFrom: [33, 45, 22, 14], teach: [{ id: 156, tm: 5, have: true, forget: 45 }] } } };`);
  const next = () => run(`prepItems(RES).find(x => /learns/.test(x.txt)).short`);
  assert(/pick it up on Route 2/.test(next()), 'the next step says so too: ' + next());
  run('CASE = [5]; tick()');
  assert(/in your case/.test(how()) && !/pick it up/.test(next()), 'picked up: just teach it: ' + how() + ' / ' + next());
});
