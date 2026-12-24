// The Coach's page scripts (coach/ and next/, as index.html lists them) in one shared scope, with the game data and a
// stand-in for the browser. For tests of what the panel says; nothing is drawn. el: a stand-in for getElementById.
const fs = require('fs'), path = require('path'), vm = require('vm');
const APP = path.join(__dirname, '..', 'app');
function nextPage(more) {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="((?:coach|next)\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const kept = {};
  const box = Object.assign({ console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: k => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); }, removeItem: k => { delete kept[k]; } },
    sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}), getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800,
    devicePixelRatio: 3, CSS: any, addEventListener() {}, removeEventListener() {}, MutationObserver: any }, more || {});
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box), run = src => vm.runInContext(src, ctx);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  const lib = require('./lib'); box.__L = lib; box.__FLOW = require('../app/flow.js'); box.__LIVE = require('../app/live.js'); box.__SR = require('../app/save.js');
  run(`D = __L.D; E = __L.E; SIM = __L.SIM; ADV = __L.ADV; FLOW = __FLOW(D); SR = __SR(D); LIVE = __LIVE(D, SR);
    store.ready = true; S.example = false; S.run = newRun(1); store.saveRun = () => {}; paintSoon = () => {}; render = () => {}; flash = () => {}; runLog = () => {};
    PLAY = { inGame: true, speed: 1, overlay() {} }; GL.st = { phase: 'overworld', balls: 5 };`);
  return { run, box, kept };
}
module.exports = { nextPage };
