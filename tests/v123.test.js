// v123: from the player's run (Dec 19): Giovanni beaten before Morty raised the level cap to 56, "Set up my party" took
// Morty's six there with Rare Candies, and Morty's plan, still at his own cap of 47, then left all six out as "over the
// cap" ("it says some pokemon are gone that arent"). A fight you've passed by is planned at the cap you're on.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert } = require('./lib');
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

test('v123 cap: a fight passed by (Morty after Giovanni) is planned at the cap you\'re on, so Lv 56 Pokémon stay in', () => {
  const { run } = page();
  const morty = run(`D.bosses.findIndex(b => b.n === 'Morty')`);
  run(`capNow = () => 56; S.run.beaten = []; S.planBoss = ${morty};
    S.roster = [{ key: 'a', s: 1, lv: 56, box: 'party' }, { key: 'b', s: 4, lv: 56, box: 'party' }, { key: 'c', s: 7, lv: 30, box: 'box' }, { key: 'd', s: 7, lv: 56, box: 'dead' }];`);
  assert(run('D.bosses[S.planBoss].cap') === 47 && run('planCap()') === 56, 'planned at 56: ' + run('planCap()'));
  assert(run(`underCap().map(m => m.key).join()`) === 'a,b,c', 'the Lv 56 ones are in: ' + run(`underCap().map(m => m.key).join()`));
  // before the cap rose (on the way to Morty, as usual): his own cap
  run('capNow = () => 47');
  assert(run('planCap()') === 47, 'his own cap at 47');
  // a fight already beaten keeps the cap it was fought at
  run(`capNow = () => 56; S.run.beaten = [${morty}]`);
  assert(run('planCap()') === 47, 'beaten: as fought');
});
