// v139: a trainer with the same team in both difficulties says nothing about the difficulty. Before, matching it read as
// Hardcore: the Coach asked whether the game was on Hardcore, and filed the battle and the foe's habits there.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert } = require('./lib');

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
  const lib = require('./lib'); box.__D = JSON.parse(JSON.stringify(lib.D)); box.__E = lib.E; box.__ADV = lib.ADV; box.__mon = lib.mon;
  const run = src => vm.runInContext(src, ctx);
  run(`D = __D; E = __E; ADV = __ADV; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {}; runLog = () => {}; hasRelearner = () => true;`);
  return run;
}

const team = l => `${l}.map(m => ({ s: m.s }))`;

test('v139 difficulty: no trainer with one team reads as a difficulty, and bosses with two are still told apart', () => {
  const run = pageScope(); run('fixBossData(D)');
  const read = () => JSON.parse(run(`(() => { const key = l => l.map(m => m.s).sort((x, y) => x - y).join(), out = { one: 0, two: 0, bad: [] };
    for (const b of D.bosses) { const hp = b.hp || b.party, np = b.np;
      if (!np || !np.length) { out.one++; if (modeOfParty(b, ${team('hp')}) !== null) out.bad.push(b.n); continue; }
      if (key(np) === key(hp)) { if (modeOfParty(b, ${team('hp')}) !== null) out.bad.push(b.n); continue; }
      out.two++; if (modeOfParty(b, ${team('hp')}) !== 'hardcore' || modeOfParty(b, ${team('np')}) !== 'normal') out.bad.push(b.n); }
    return JSON.stringify(out); })()`));
  const a = read(); assert(a.one >= 1 && a.two > 100 && !a.bad.length, 'as loaded: ' + JSON.stringify(a));
  // and once the Coach has set a difficulty, on either one (b.party is then that difficulty's team)
  for (const m of ['normal', 'hardcore']) {
    run(`E.setMode = () => {}; try { syncDifficulty('${m}', '${m}'); } catch (e) { /* the page's own caches aren't up here */ }`);
    const x = read(); assert(x.two > 100 && !x.bad.length, m + ': ' + JSON.stringify(x));
  }
  assert(run(`modeOfParty({ party: [{ s: 1 }] }, [{ s: 1 }])`) === null, 'a route trainer');
});

test('v139 habits: what a one-team trainer did is found, wherever it was filed; two teams stay apart', () => {
  const run = pageScope(); run('fixBossData(D)');
  run(`var ONE = D.bosses.find(b => !b.np || !b.np.length).id, TWO = D.bosses.find(b => b.np && b.np.length).id;
    noteHabit('hardcore', ONE, 'Stufful', 'Bite', 1); noteHabit('normal', ONE, 'Stufful', 'Bite', 2); noteHabit('normal', ONE, 'Stufful', 'Tackle', 2);
    noteHabit('hardcore', 9999, 'Rattata', 'Bite', 1); noteHabit('hardcore', TWO, 'Onix', 'Bind', 1);`);
  assert(run(`JSON.stringify(habitTally('normal', ONE, 'Stufful'))`) === '{"Bite":2,"Tackle":1}', 'added up');
  assert(run(`JSON.stringify(habitTally('normal', 9999, 'Rattata'))`) === '{"Bite":1}', 'a route trainer');
  assert(run(`habitTally('normal', TWO, 'Onix')`) === null && run(`JSON.stringify(habitTally('hardcore', TWO, 'Onix'))`) === '{"Bind":1}', 'a boss with two teams');
});
