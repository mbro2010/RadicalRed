// v122: from the player's run (Dec 19). "The planning feature isn't working right now": a plan asked for while another
// fight's plan was still running was dropped without a word (the fight moved to the new one, which then sat at "no plan
// yet"); now the newest ask stops the other plan and starts. "When pokemon faint during doubles it doesn't tell me who
// to send in": the send-in for the right-hand battler is asked by its own controller, which the Coach didn't read. And
// Pancham's evolution read as Lv 17 (the data's level and type swapped): it's Lv 32 with a Dark type in the party.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D } = require('./lib');
const APP = path.join(__dirname, '../app');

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
  run(`D = __D; E = __E; ADV = __ADV; store.ready = true; S.example = false; S.run = newRun(1); store.saveRun = () => {}; paintSoon = () => {}; render = () => {}; flash = m => (__flash = m);
    __log = []; runLog = (k, d) => __log.push(Object.assign({ k }, d));`);
  return { run, box };
}

test('v122 planning: a plan asked for while another fight\'s plan runs stops that one and starts', async () => {
  const { run } = page();
  run(`__calls = []; planInputs = () => ({ roster: [], specs: [], team: [] }); planBasis = () => 'b'; setupPool = () => []; movePools = () => ({});
    keepPlan = () => {}; healFill = r => r; setupSources = () => ({}); planInputsKey = () => 'i'; planSig = () => 's'; changeSummary = () => 'none'; planWatch = () => {};
    planInBackground = (specs, team, opts, ctl) => new Promise((resolve, reject) => {
      const c = { boss: S.planBoss, resolve, ctl }; __calls.push(c);
      ctl.cancel = () => reject(new Error('stopped'));
    });
    S.plans = {}; S.planBoss = 3; __p1 = runPlan('k3', true); S.planBoss = 0;`);
  assert(run('__calls.length') === 1 && run('__calls[0].boss') === 3 && run('S.planning.key') === 'k3', 'the first plan runs');
  // the player asks for another fight (the card's button: the fight set, runPlan, then put back)
  run(`S.planBoss = 5; __p2 = runPlan('k5', true); S.planBoss = 0;`);
  await new Promise(r => setImmediate(r));
  assert(run('__calls.length') === 2 && run('__calls[1].boss') === 5 && run('S.planning && S.planning.key') === 'k5', 'the second plan runs for the fight asked for: ' + run('JSON.stringify(__calls.map(c => c.boss))'));
  assert(run(`__log.some(e => e.k === 'planStopped')`) && run('typeof __flash') === 'undefined', 'the first one stopped, quietly');
  run(`__calls[1].resolve({ odds: { pWin: 1, pNoLoss: 1 }, lineup: [], lead: 0, setup: [] })`);
  await run('__p2');
  assert(run('!!S.plans.k5') && run('S.planning') === null, 'the plan asked for is made');
  // asking again for the same fight while it runs is still nothing new
  run(`S.planBoss = 5; __p3 = runPlan('k6', true); S.planBoss = 0; __p4 = runPlan('k6', true);`);
  assert(run('__calls.length') === 3, 'one plan for one ask');
});

test('v122 doubles: a faint on your right-hand side gets the Coach\'s send-in pick', () => {
  const { run } = page();
  run(`LIVE = { CB2: { PARTY: 0x0811EBA1, BATTLE: 0x08011101 }, CTL: { PARTY: 0x08030685, IDLE: 0x0802E3B5, ACTION: 0x0802E439, MOVE: 0x0802EA11 } }; partnerSplit = () => null; if (!SIM) SIM = { mulberry32: () => () => 0.5, actives: () => [] };
    GL.party = [{ pid: 1, n: 'A', s: 1, hp: 50, maxHp: 100 }, { pid: 2, n: 'B', s: 1, hp: 0, maxHp: 100 }, { pid: 3, n: 'C', s: 1, hp: 90, maxHp: 100 }, { pid: 4, n: 'D', s: 1, hp: 40, maxHp: 100 }];
    GL.mons = [{ s: 1, pid: 1, hp: 50 }, null, { s: 1, pid: 2, hp: 0 }, null]; GL.enemy = [{ hp: 10 }];
    __k = null; gameBattle = () => ({ p: { slots: [0, 1], team: [] }, policies: { p: { replace: (sim, side, d, why, k) => { __k = k; return 3; } } } });
    GL.st = { cb2: LIVE.CB2.PARTY, ctl: LIVE.CTL.IDLE, ctl2: LIVE.CTL.PARTY, double: true };`);
  const pick = JSON.parse(run(`JSON.stringify(sendInPick({ double: true, turn: 4 }))`));
  assert(pick && pick.pid === 4 && pick.why === 'faint' && run('__k') === 1, 'the pick for the right-hand slot: ' + JSON.stringify(pick) + ' k ' + run('__k'));
  // the game's own pick screen for the left one is read as before
  run(`GL.mons = [{ s: 1, pid: 2, hp: 0 }, null, { s: 1, pid: 1, hp: 50 }, null]; GL.st = { cb2: LIVE.CB2.PARTY, ctl: LIVE.CTL.PARTY, ctl2: LIVE.CTL.IDLE, double: true };`);
  assert(JSON.parse(run(`JSON.stringify(sendInPick({ double: true, turn: 5 }))`)).pid === 4 && run('__k') === 0, 'left as before');
  // the game thread sends the second battler's controller
  assert(/ctl2: battle \? rd32\(PA\.CTRL \+ 8\) : 0/.test(fs.readFileSync(path.join(APP, 'emu/play-worker.js'), 'utf8')), 'ctl2 sent');
});
