// v120: the freezes the player saw while plans were worked out, and a pad direction that stayed held. A job queued behind
// a long plan used to declare the planner's background thread broken for good after 25 seconds of hearing nothing, and
// from then on every plan ran on the page: the whole page froze while it did, the pad's lifted finger included. Now a
// worker is only stuck after a minute of silence and is started again with its jobs; a held button lasts only while the
// page keeps confirming it; and the TM Case's forget-a-move screen gets its own pick.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D } = require('./lib');
const APP = path.join(__dirname, '../app');

function pageScope(extra) {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="((?:coach|next)\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = Object.assign({ console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any, addEventListener() {}, removeEventListener() {} }, extra || {});
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  const lib = require('./lib'); box.__D = lib.D; box.__E = lib.E; box.__ADV = lib.ADV;
  const run = src => vm.runInContext(src, ctx);
  run(`D = __D; E = __E; ADV = __ADV; store.ready = true; S.example = false; S.run = newRun(1); runLog = (k, d) => (__log = (typeof __log === 'undefined' ? [] : __log)).push(Object.assign({ k }, d));`);
  return { run, box };
}

test('v120 worker: a job queued behind a long plan doesn\'t send every plan to the page; a silent worker is started again', async () => {
  const made = [], ticks = [];
  class FakeWorker { constructor() { this.posted = []; made.push(this); } postMessage(m) { this.posted.push(m); } terminate() { this.dead = true; } }
  let now = 1000;
  const { run, box } = pageScope({ Worker: FakeWorker, setInterval: f => { ticks.push(f); return ticks.length; }, clearInterval: () => {} });
  box.__now = () => now; run('Date.now = () => __now()');
  run(`__a = inWorker({ kind: 'plan' }, null, () => 'page'); __b = inWorker({ kind: 'advice' }, null, () => 'page');`);
  assert(made.length === 1 && made[0].posted.length === 2, 'both jobs go to the one worker');
  // the plan keeps talking; the advice behind it hears nothing of its own for 40 seconds: nothing is declared broken
  const w = made[0], idA = w.posted[0].id, idB = w.posted[1].id;
  for (let s = 5; s <= 40; s += 5) { now += 5000; w.onmessage({ data: { id: idA, progress: s / 100, text: '' } }); ticks.forEach(f => f()); }
  assert(made.length === 1 && !w.dead && run('workerBroken') === false, 'a busy worker is still the worker');
  // the plan's answer comes, and then the advice's
  w.onmessage({ data: { id: idA, result: { odds: 1 } } }); w.onmessage({ data: { id: idB, result: { best: 1 } } });
  assert(JSON.stringify(await run('__a')) === '{"odds":1}' && JSON.stringify(await run('__b')) === '{"best":1}', 'both answered by the worker');
  // a worker that says nothing at all for a minute with work out: started again, its job sent again, not run on the page
  run(`__c = inWorker({ kind: 'plan', n: 3 }, null, () => 'page')`);
  now += 61000; ticks.forEach(f => f());
  assert(made.length === 2 && w.dead && made[1].posted.length === 1 && made[1].posted[0].n === 3, 'a new worker gets the job: ' + made.length);
  made[1].onmessage({ data: { id: made[1].posted[0].id, result: { odds: 2 } } });
  assert(JSON.stringify(await run('__c')) === '{"odds":2}', 'and answers it');
  assert(run(`__log.some(e => e.k === 'worker' && e.restart)`), 'the run log says so');
  // a second failure within ten minutes: the page after all
  run(`__d = inWorker({ kind: 'plan', n: 4 }, null, () => 'page')`);
  now += 61000; ticks.forEach(f => f());
  assert(await run('__d') === 'page' && run('workerBroken') === true, 'twice in ten minutes: the page');
});

test('v120 pad: a held button is let go when the page stops confirming it; the page confirms while it\'s held', () => {
  const box = { console, setTimeout, clearTimeout, performance: { now: () => box.clock }, clock: 0, RRCore: { GBACore: class {}, W: 240, H: 160 } };
  box.self = box; box.postMessage = () => {}; box.importScripts = () => {};
  const ctx = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(APP, 'emu/play-worker.js'), 'utf8'), ctx, { filename: 'play-worker.js' });
  const got = [];
  box.__core = { frame: k => got.push(k), audio: () => new Int16Array(0), savesSettled: () => 0, saveBusy: () => false, frameCount: () => got.length, read: (a, n) => new Uint8Array(n), x: { emu_audio_rate: () => 32768 } };
  vm.runInContext('core = __core; live = false;', ctx);
  box.onmessage({ data: { type: 'keys', keys: 64 } });   // Up
  box.clock = 100; vm.runInContext('runOne()', ctx);
  assert(got.pop() === 64, 'held while confirmed');
  box.clock = 600; box.onmessage({ data: { type: 'keys', keys: 64, beat: true } });
  box.clock = 1200; vm.runInContext('runOne()', ctx);
  assert(got.pop() === 64, 'still held: the page said so again');
  box.clock = 2000; vm.runInContext('runOne()', ctx);
  assert(got.pop() === 0, 'nothing heard for 800 ms: let go');
  // the page side: it says so again every 150 ms while a button is held, and stops once nothing is
  const play = fs.readFileSync(path.join(APP, 'play.js'), 'utf8');
  assert(/function keysBeat\(k\) \{[^]*?setInterval\([^]*?beat: true[^]*?\}, 150\)/.test(play) && /keysBeat\(k\);/.test(play), 'the page\'s beat');
  assert(/root\.addEventListener\('blur', \(\) => releaseAll\(\)\)/.test(play) && /visibilityState === 'hidden'\) \{ releaseAll\(\);/.test(play), 'leaving the page lets every button go');
});

test('v120 worker threads: one more core is left to the game and the page', () => {
  const src = fs.readFileSync(path.join(APP, 'worker.js'), 'utf8');
  const fn = new Function('self', src.match(/function helperCount\(\) \{[^]*?\n\}/)[0] + '\nreturn helperCount();');
  const n = hc => fn({ navigator: { hardwareConcurrency: hc } });
  assert(n(8) === 4 && n(6) === 2 && n(4) === 0 && n(16) === 4, 'helpers: 8 cores 4, 6 cores 2, 4 cores none: ' + [n(8), n(6), n(4), n(16)]);
});

test('v120 run log: an evolution is named by its species (not "Porygon2" for Donphan)', () => {
  const { run } = pageScope();
  const phanpy = D.species.find(s => s.n === 'Phanpy').i, donphan = D.species.find(s => s.n === 'Donphan').i;
  const d = JSON.parse(run(`JSON.stringify(monDiff({ s: ${phanpy}, lv: 22, mv: [], box: 'party' }, { s: ${donphan}, lv: 27, mv: [], box: 'party' }))`));
  assert(d[0] === 'evolved into Donphan', d.join('; '));
});

test('v120 TMs: the forget-a-move screen reached without the Coach seeing the question gets its own pick', () => {
  const box = { console, setTimeout, clearTimeout, performance: { now: () => 0 }, RRCore: { GBACore: class {}, W: 240, H: 160 } };
  box.self = box; box.postMessage = () => {}; box.importScripts = () => {};
  const ctx = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(APP, 'emu/play-worker.js'), 'utf8'), ctx, { filename: 'play-worker.js' });
  const ew = new Uint8Array(0x40000), iw = new Uint8Array(0x8000);
  const at = a => (a >= 0x03000000 ? [iw, a - 0x03000000] : [ew, a - 0x02000000]);
  const w8 = (a, v) => { const [m, o] = at(a); m[o] = v & 0xFF; }, w16 = (a, v) => { w8(a, v); w8(a + 1, v >> 8); }, w32 = (a, v) => { w16(a, v & 0xFFFF); w16(a + 2, (v >>> 16) & 0xFFFF); };
  box.__core = { read: (a, n) => { const [m, o] = at(a); return m.slice(o, o + n); } };
  vm.runInContext('core = __core', ctx);
  const get = e => vm.runInContext(e, ctx);
  const PARTY = get('LA.PARTY');
  w32(PARTY, 9); [33, 45, 22, 14].forEach((m, i) => w16(PARTY + 44 + 2 * i, m)); w8(get('LA.PARTY_N'), 1);
  w32(get('LA.CB2'), get('CA.CB2_SUMMARY[1]'));
  box.__s = { op: 'tm', pid: 9, move: 92, item: 294, forget: 22, keep: [33, 45, 92, 14] };
  box.__g = { kind: 'party', steps: [box.__s] };
  // a relearn's finished pick is still there from before
  box.__p = { done: false, moves: 0, si: 0, stepsDone: 0, tmPick: 294, tmForget: null, pk: { chosen: true, after: 0 } };
  box.__press = (k, n) => k;
  get('setupKeys(__p, __g, __press)');
  assert(get('__p.tmForget') === 2 && get('__p.pk.chosen') !== true, 'the TM\'s own pick: the move it replaces (slot 2), a fresh search');
});
