// v124: from the player's run (Dec 19): "It's still intermittently freezing when entering new towns and routes." The
// card's "Grab here" line (the TMs on this map your party would use) was worked out on the page: about 2.5 s cold in
// Node (seconds more on a phone), and again whenever the team had changed, the first time you walked into a map with
// something to pick up. It's worked out in the background worker now; the page only asks and fills the line in.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D, E, ADV, sid, mon } = require('./lib');
const lib0 = { spec: (n, lv) => mon(n, lv) };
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

test('v124 TMs worth picking up: worked out by the worker (the page only asks), the same answer as before', async () => {
  const { run } = page();
  run(`__jobs = []; adviceJob = (fn, args) => new Promise(res => __jobs.push({ fn, args, res }));
    S.roster = [{ key: 'a', s: ${sid('Gyarados')}, lv: 30, mv: [], box: 'party', nat: 0, ab: 'Intimidate' }];
    __mp = ADV.movePlan; __rm = ADV.runMoves; ADV.movePlan = () => { throw new Error('page work'); }; ADV.runMoves = () => { throw new Error('page work'); };`);
  run(`__p = tmWants()`);
  assert(run('__jobs.length') === 1 && run('__jobs[0].fn') === 'wants' && run('__jobs[0].args.specs.length') === 1, 'one job to the worker, nothing on the page');
  run(`tmWants()`);
  assert(run('__jobs.length') === 1, 'the same team: the one job is shared');
  run(`__jobs[0].res([[5, [[0, 3]]]])`);
  await run('__p');
  run('ADV.movePlan = __mp; ADV.runMoves = __rm;');
  assert(run('WANTS.map.get(5)[0].key') === 'a' && run('WANTS.map.get(5)[0].boss') === D.bosses[3].n && run('WANTS.busy') === false, 'the map with names: ' + run('JSON.stringify([...WANTS.map])'));
  // the worker's routine gives what the page's did
  const specs = [lib0.spec('Gyarados', 30), lib0.spec('Venusaur', 30)];
  const all = D.tms.map((_, i) => i), from = 3;
  const got = new Map(ADV.tmWantsFor(specs, from, all));
  const want = new Map();
  specs.forEach((s, i) => { const mp = ADV.movePlan(s, from, all, 2), rm = ADV.runMoves(s, from, () => all, 2); for (const st of mp.steps.concat(rm.snaps)) for (const x of st.set) if (x.tm != null) { const l = want.get(x.tm) || []; if (!l.some(y => y[0] === i)) l.push([i, st.boss]); want.set(x.tm, l); } });
  assert(JSON.stringify([...got]) === JSON.stringify([...want]) && got.size > 0, 'same TMs: ' + got.size);
  // the worker answers the 'wants' job
  assert(/input\.fn === 'wants' \? ADV\.tmWantsFor\(input\.specs, input\.from, input\.all\)/.test(fs.readFileSync(path.join(APP, 'worker.js'), 'utf8')), 'worker.js');
});
