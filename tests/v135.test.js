// v135: what a line-by-line read of the code found. A plan that never finished, a save backup never tried again, what a
// crash of the game thread left broken, a run log written over, save files read wrong, the battle card without screens and
// terrain, plan odds that depended on the Boss tab, a partner's faints, two names for one Pokémon, a dead button and the
// badge count.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D, E, SIM, SR, sid, mid, mon } = require('./lib');
const APP = path.join(__dirname, '../app');
const read = f => fs.readFileSync(path.join(APP, f), 'utf8');
const tick = (n = 5) => new Promise(ok => { let k = n; const go = () => (k-- ? setImmediate(go) : ok()); go(); });

/** The page's coach/ and next/ scripts in one scope, with stand-ins for the browser. */
function scope() {
  const files = [...read('index.html').matchAll(/<script src="((?:coach|next)\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, addEventListener() {}, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  Object.assign(box, { __D: JSON.parse(JSON.stringify(D)), __E: E, __SIM: SIM, __SR: SR });
  const run = src => vm.runInContext(src, ctx);
  run(`D = __D; E = __E; SIM = __SIM; SR = __SR; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); paintSoon = () => {}; keepPlan = () => {}`);
  return run;
}

/** The planning thread (worker.js) with `n` helpers that all answer through `answer(job)`. */
function planner(n, answer) {
  const helpers = [], played = [];
  class Worker {
    constructor() { helpers.push(this); }
    postMessage(m) {
      if (m.kind === 'warm') setImmediate(() => this.onmessage({ data: { ready: true } }));
      else if (m.kind === 'job') setImmediate(() => this.onmessage({ data: Object.assign({ helper: true, id: m.id }, answer(m.job)) }));
    }
    terminate() {}
  }
  const box = { console, setTimeout: f => setImmediate(f), importScripts() {}, fetch: async () => ({ json: async () => ({}) }), navigator: { hardwareConcurrency: n + 4 }, Worker, postMessage() {} };
  box.self = box;
  const ctx = vm.createContext(box);
  vm.runInContext(read('worker.js'), ctx);
  box.__run = job => { played.push(job); return 'here ' + job; };
  vm.runInContext('SIM = { runJob: __run }; poolStart()', ctx);
  return { run: job => { box.__job = job; return vm.runInContext('RUNNER.run(__job)', ctx); }, played, helpers };
}
test('v135 a batch the helpers fail on is played on the planning thread, with any number of helpers', async () => {
  for (const n of [1, 2, 4]) {
    const p = planner(n, job => (job === 'bad' ? { error: 'no memory' } : { result: 'helper ' + job }));
    await tick();
    let got = null;
    Promise.all(['a', 'bad', 'b'].map(p.run)).then(r => { got = r; });
    await tick(60);
    assert(got && got[1] === 'here bad', `${n} helpers: ${got ? got.join() : 'never finished'}`);
    if (n > 1) assert(p.played.join() === 'bad', 'only the failed one is played here: ' + p.played.join());
  }
});

/** The Play screen's own functions, cut out of play.js, with stand-ins for the browser. */
function playParts() {
  const t = read('play.js');
  const cut = (a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i); assert(i >= 0 && j > i, 'play.js still has ' + a); return t.slice(i, j); };
  const sent = [], timers = [], notes = [];
  const code = `const PLAYS = false; let playing = true, running = false, worker, workerReady = 1, message, view, pendingSnap = null, snapId = 0, lastSnapshot = 0, rom = { sha1: 'x' }, actx = null, anode = null, settings = { sound: true, volume: 1 };
    let store, cloudBackup, known = new Set(), cloudIndex = [];
    const draw = () => {}, cleanup = () => {}, toast = () => {}, rememberPc = () => {}, pcFlagOf = () => null, summarize = () => ({ party: [], badges: 0 }), loadCloudIndex = async () => {};
    ${cut('function crashed(text)', 'function onWorker')} ${cut('/** Keeps the resume point', 'async function start(')} ${t.includes('let soundFor') ? cut('let soundFor', 'function pauseSound') : cut('async function startSound', 'function pauseSound')} ${cut('async function knownShas', '/** Every backup, newes')}
    return { crashed, snapshot, startSound, backup, set worker(w) { worker = w; }, set playing(v) { playing = v; }, set store(s) { store = s; }, set cloudBackup(f) { cloudBackup = f; }, get stuck() { return !!pendingSnap; } };`;
  class Chan { constructor() { this.port1 = {}; this.port2 = {}; } }
  class Node { constructor() { this.port = { postMessage() {} }; } connect() {} }
  class Ctx { constructor() { this.state = 'running'; this.audioWorklet = { addModule: async () => {} }; } }
  const RS = { slots: () => ({ latest: { base: 0, counter: 1 } }), sha1: async b => 'S' + b[0], trainerId: () => 1 };
  const P = new Function('root', 'MessageChannel', 'AudioWorkletNode', 'RS', 'PC', 'note', 'setTimeout', 'clearTimeout', code)(
    { AudioContext: Ctx }, Chan, Node, RS, null, s => notes.push(s), (f, ms) => { timers.push({ f, ms }); return timers.length; }, n => { if (timers[n - 1]) timers[n - 1].off = true; });
  return { P, sent, timers, notes, thread: n => ({ postMessage(m) { sent.push(n + ':' + m.type); }, terminate() {} }) };
}
test('v135 after the game thread crashes, resume points are saved again and the new thread has sound', async () => {
  const { P, sent, thread } = playParts();
  P.store = { put: async () => {} };
  P.worker = thread('first'); await P.startSound();
  const asked = P.snapshot();
  P.crashed('boom');
  await Promise.race([asked, tick(20)]);
  assert(!P.stuck, 'the snapshot it was asked for is over');
  P.worker = thread('second'); P.playing = true;
  await P.startSound(); await P.startSound();
  P.snapshot();
  assert(sent.filter(x => x === 'second:audioPort').length === 1, 'the new thread is connected to the speaker, once: ' + sent.join());
  assert(sent.includes('second:snapshot'), 'and asked for a resume point: ' + sent.join());
});
test('v135 a save neither this browser nor the account would take is tried again, and only counts once kept', async () => {
  const { P, timers, notes } = playParts(), bytes = new Uint8Array(0x20000);
  let local = 0, cloud = 0, room = false;
  P.store = { addSave: async () => { local++; if (!room) throw new Error('full'); }, saves: async () => [] };
  P.cloudBackup = async () => { cloud++; return 'local'; };
  assert(await P.backup(bytes, 'game') === null && /isn’t backed up yet/.test(notes[notes.length - 1]), 'not kept, and it says so');
  assert(timers.length === 1 && timers[0].ms === 30000, 'it tries again by itself');
  timers[0].f(); await tick();
  assert(local === 2 && timers.length === 2 && timers[1].ms === 60000, 'and again, later: ' + local);
  room = true;
  timers[1].f(); await tick();
  assert(local === 3 && await P.backup(bytes, 'game') === null && local === 3, 'kept: not backed up twice');
  // the same save twice at once is backed up once; one only the account took counts too
  const b2 = new Uint8Array(0x20000).fill(2); let n = 0;
  P.store = { addSave: async () => { n++; await tick(2); throw new Error('full'); }, saves: async () => [] };
  P.cloudBackup = async () => 'cloud';
  const two = await Promise.all([P.backup(b2, 'game'), P.backup(b2, 'game')]);
  assert(n === 1 && two.filter(Boolean).length === 1 && await P.backup(b2, 'game') === null, 'once: ' + n);
});
test('v135 the sound worklet takes a new game thread’s port and drops the old one’s', () => {
  let Cls = null;
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', read('emu/audio.js'))(class { constructor() { this.port = {}; } }, (n, c) => { Cls = c; }, 48000);
  const g = new Cls(), a = {}, b = {}, some = { data: { samples: new Int16Array(200), rate: 32768 } };
  g.port.onmessage({ data: { port: a } }); a.onmessage(some);
  assert(g.queue.length === 1, 'plays the first');
  g.port.onmessage({ data: { port: b } });
  assert(!a.onmessage && g.queue.length === 0, 'the first is let go');
  b.onmessage(some);
  assert(g.queue.length === 1, 'plays the second');
});

test('v135 run log: when the saved pages can’t be read nothing is written over them, and the new lines join them later', async () => {
  const run = scope();
  run(`var __w = [], __bad = true; store.loadRunLog = async () => { if (__bad) throw new Error('offline'); return Array.from({ length: 299 }, (_, i) => ({ k: 'old' + i })); };
    store.saveRunPage = (no, p, ev) => { __w.push({ no, p, n: ev.length, last: ev[ev.length - 1].k }); }; RLOG.no = null; runLog('one', {}); runLog('two', {})`);
  await run('runLogFlush()');
  assert(run('__w.length') === 0, 'nothing written: ' + run('JSON.stringify(__w)'));
  run(`__bad = false; runLog('three', {})`);
  await run('runLogFlush()');
  assert(run('JSON.stringify(__w)') === JSON.stringify([{ no: 1, p: 0, n: 300, last: 'one' }, { no: 1, p: 1, n: 2, last: 'three' }]), run('JSON.stringify(__w)'));
});
test('v135 run log: a new run started while the old one’s log loads keeps the old one’s last lines', async () => {
  const run = scope();
  run(`var __w = [], __go; store.loadRunLog = () => new Promise(ok => { __go = ok; }); store.saveRunPage = (no, p, ev) => { __w.push([no, p, ev.map(e => e.k).join()]); }; RLOG.no = null; runLog('last', {})`);
  const p = run('runLogFlush()'), go = run('__go');
  run(`S.run = newRun(2); runLog('first', {})`);
  go([{ k: 'old' }]); await p;
  assert(run('JSON.stringify(__w)') === JSON.stringify([[1, 0, 'old,last']]), run('JSON.stringify(__w)'));
});

/** A 128 KB save: slots = [{ counter, sections, party: [species], pc: [species] }], in Radical Red's layout. */
function saveFile(slots) {
  const buf = new Uint8Array(0x20000);
  const w16 = (o, v) => { buf[o] = v & 255; buf[o + 1] = v >> 8 & 255; }, w32 = (o, v) => { w16(o, v & 0xFFFF); w16(o + 2, v >>> 16); };
  slots.forEach((s, k) => {
    for (let id = 0; id < (s.sections || 14); id++) {
      const so = k * 0xE000 + id * 0x1000;
      w16(so + 0xFF4, id); w32(so + 0xFF8, 0x08012025); w32(so + 0xFFC, s.counter);
      if (id === 1) {
        buf[so + 0x34] = s.party.length;
        s.party.forEach((sp, i) => { const o = so + 0x38 + 100 * i; w32(o, 1000 + i); w32(o + 4, 77); w16(o + 32, sp); w32(o + 36, 8000); w16(o + 44, mid('Tackle')); buf[o + 84] = 20; w16(o + 86, 50); w16(o + 88, 50); });
      }
      if (id === 5) (s.pc || []).forEach((sp, i) => { const o = so + 4 + 58 * i; w32(o, 2000 + i); w32(o + 4, 77); buf[o + 8] = 0xFF; buf[o + 0x12] = 2; buf[o + 0x13] = 2; w16(o + 0x1C, sp); w32(o + 0x20, 8000); w16(o + 0x27, mid('Tackle')); });
    }
  });
  return buf.buffer;
}
const ten = ['Geodude', 'Zubat', 'Oddish', 'Ekans', 'Pidgey', 'Machop', 'Abra', 'Gastly', 'Onix', 'Krabby'].map(sid);
test('v135 save file: every boxed Pokémon is read, and a half-written save never beats the finished one', () => {
  const r = SR.read(saveFile([{ counter: 3, party: [sid('Pikachu')], pc: ten }, { counter: 2, party: [sid('Rattata')] }]));
  assert(r.boxes.map(m => m.s).join() === ten.join(), 'ten in the PC: ' + r.boxes.length);
  assert(r.boxes[0].box === 1 && r.boxes[0].mv.join() === String(mid('Tackle')), 'with its box and moves');
  const h = SR.read(saveFile([{ counter: 3, party: [sid('Pikachu')], pc: ten }, { counter: 4, sections: 9, party: [sid('Rattata')] }]));
  assert(h.counter === 3 && h.party[0].s === sid('Pikachu') && h.boxes.length === 10, 'the finished one: ' + h.counter);
  let why = ''; try { SR.read(saveFile([{ counter: 4, sections: 9, party: [] }])); } catch (e) { why = e.message; }
  assert(/No finished save/.test(why), 'none finished: ' + why);
});
test('v135 save file: a Pokémon that fainted stays fainted when a save with it is imported', () => {
  const run = scope(), m = (pid, box) => `{ pid: ${pid}, s: ${sid('Abra')}, lv: 20, nat: 0, ab: null, it: null, mv: [1], nick: '', box: '${box}' }`;
  run(`S.roster = [{ key: 'gone', pid: 5, s: ${sid('Abra')}, lv: 9, box: 'dead' }, { key: 'here', pid: 6, s: ${sid('Abra')}, lv: 9, box: 'party' }, { key: 'boxed', pid: 9, s: ${sid('Abra')}, lv: 9, box: 'party' }]`);
  const r = JSON.parse(run(`JSON.stringify(importMons([${m(5, 'party')}, ${m(6, 'party')}, ${m(7, 'box')}]))`));
  assert(r.dead === 1 && r.changed.length === 2, JSON.stringify(r));
  assert(run(`S.roster.map(x => x.pid + ':' + x.box + ':' + x.lv).join()`) === '5:dead:9,6:party:20,9:box:9,7:box:20', run(`S.roster.map(x => x.pid + ':' + x.box + ':' + x.lv).join()`));
});

test('v135 battle card: their screens and the terrain change your moves’ damage, as in the simulator', () => {
  const run = scope(), line = run('moveLine'), cc = mid('Close Combat');
  const st = SIM.newBattle([mon('Machamp', 50, { moves: ['Close Combat'] })], [mon('Snorlax', 52, { moves: ['Splash'] })]);
  const card = s => line(s, s.p.team[0], s.a.team[0], cc);
  const open = card(st); st.a.screens.reflect = 5; const shut = card(st);
  assert(shut.hi < 0.6 * open.hi && open.pKO > 0.5 && shut.pKO < 0.1, `${open.lo}-${open.hi} (${open.pKO}), with Reflect ${shut.lo}-${shut.hi} (${shut.pKO})`);
  // what a turn of it really takes, critical hits aside
  const s2 = SIM.cloneState(st), use = id => ({ choose: () => ({ type: 'move', id: mid(id) }), replace: () => null });
  s2.policies = { p: use('Close Combat'), a: use('Splash') };
  SIM.playTurn(s2, SIM.expectedDice());
  const took = 100 - 100 * s2.a.team[0].hp / s2.a.team[0].maxHp;
  assert(took >= shut.lo - 1 && took <= shut.hi + 1, `the simulator takes ${took.toFixed(0)}%`);
  const el = SIM.newBattle([mon('Raichu', 50, { moves: ['Thunderbolt'] })], [mon('Snorlax', 52, { moves: ['Splash'] })]);
  const t = s => line(s, s.p.team[0], s.a.team[0], mid('Thunderbolt')), dry = t(el); el.terrain = 'Electric';
  assert(t(el).hi > 1.2 * dry.hi, 'Electric Terrain counts');
});
test('v135 battle card: your own screens count in what their hit does', () => {
  const run = scope(), id = mid('Close Combat');
  const st = SIM.newBattle([mon('Snorlax', 50, { moves: ['Splash'] })], [mon('Machamp', 52, { moves: ['Close Combat'] })]);
  const say = () => run('threatText')(st, st.a.team[0], { type: 'move', id }), top = s => +/–(\d+)% of/.exec(s)[1];
  const open = top(say()); st.p.screens.reflect = 5;
  assert(top(say()) < 0.6 * open, open + ' to ' + top(say()));
});
test('v135 chances of a knockout: none of the field given is the same as before, and each part keeps its own answer', () => {
  const a = mon('Machamp', 50, {}), d = mon('Snorlax', 50, {}), cc = mid('Close Combat'), hp = E.maxHP(d), ko = f => E.damageDist(a, d, cc, null, hp, f)[hp];
  assert(ko() === ko({}) && ko() === ko({ terrain: null, defSide: null }), 'the same');
  assert(ko({ defSide: { isReflect: true } }) < ko() && ko() > 0 && ko({ defSide: { isLightScreen: true } }) === ko(), 'Reflect, not Light Screen');
});

test('v135 plan odds: your six as set up count for the plan’s own fight, whatever the Boss tab shows', () => {
  const run = scope(), b = D.bosses.findIndex(x => x.ms && /Misty/.test(x.n));
  run(`S.roster = ['Pikachu', 'Snorlax', 'Gengar'].map((n, i) => ({ key: 'abc'[i], pid: i + 1, s: D.species.find(x => x.n === n).i, lv: 20, nat: 0, it: null, mv: [], box: 'party' }));
    GL.party = [{ pid: 1 }, { pid: 2 }, { pid: 3 }]; planDiffs = () => [];
    var __R = { inputs: JSON.stringify(['x', ${b}, [], []]), lineup: [0, 1, 2], roster: [{ key: 'a' }, { key: 'b' }, { key: 'c' }], lead: 0, grid: [[], [], []], before: {}, setupBy: {}, odds: { pWin: 0.95, pNoLoss: 0.8, runs: 200 } };
    __R.real = { sig: realSig(realSpecs(__R), ${b}), odds: { pWin: 0.6, pNoLoss: 0.2, runs: 200 }, low: true }`);
  for (const on of [b, b + 1, null]) {
    run(`S.planBoss = ${on}`);
    assert(run('oddsNow(__R).pWin') === 0.6 && run('planStanding(__R).redo') === true && run('S.planBoss') === on, 'Boss tab on ' + on + ': ' + run('oddsNow(__R).pWin'));
  }
});

test('v135 the turn check: a partner trainer’s faint isn’t one of your losses', async () => {
  const team = p => [mon('Garchomp', 60, { moves: ['Dragon Claw', 'Iron Head'] }), Object.assign(mon('Abra', 5, { moves: ['Splash'] }), p ? { tr: 1, partner: true, key: 'ally0' } : { key: 'mine' })];
  const foes = [mon('Pikachu', 40, { moves: ['Swift'] }), mon('Raticate', 40, { moves: ['Swift'] })];
  const check = async (p, dead) => {
    const st = SIM.newBattle(team(p), foes, { doubles: true }), pl = SIM.doublesPlanner();
    st.policies = { p: pl, a: SIM.bossPolicy() }; SIM.begin(st, SIM.mulberry32(1));
    const acts = pl.chooseAll(st, 'p', SIM.mulberry32(3));
    if (dead) { st.p.team[1].hp = 0; st.p.team[1].fainted = true; }
    return (await SIM.checkActions(st, ['x', 'y'].map(key => ({ key, label: key, type: 'combo', acts })), { rounds: [8], seed: 5 })).list[0];
  };
  const his = await check(true), yours = await check(false);
  assert(yours.expLosses > 0.5, 'your Abra faints: ' + yours.expLosses);
  assert(his.expLosses === 0 && his.pNoLoss > 0.9, 'his is no loss of yours: ' + his.expLosses + ', ' + his.pNoLoss);
  const after = await check(true, true);
  assert(after.expLosses === 0, 'nor is one gone before this turn: ' + after.expLosses);
});

test('v135 names: the battle text’s "Marowak" and the Coach’s "Marowak-Alola" are one Pokémon everywhere', () => {
  const alola = D.species.find(s => s.n === 'Marowak-Alola'), bone = mid('Shadow Bone'), fire = mid('Flare Blitz');
  assert(alola.g === 'Marowak' && E.sameMon('Marowak', 'Marowak-Alola') && !E.sameMon('Marowak', 'Cubone') && E.sameMon('Bitey', 'bitey'), 'the names');
  const name = id => SIM.meta(id).name, miss = { mon: 'Marowak', predicted: name(fire), actual: name(bone), ok: false };
  assert((SIM.habitFrom([miss], 'Marowak-Alola', [bone, fire]) || {})[bone] === 1, 'a miss this battle counts');
  const run = scope();
  run(`noteHabit('normal', 9, 'Marowak', 'Shadow Bone'); noteHabit('normal', 9, 'Marowak-Alola', 'Shadow Bone')`);
  for (const n of ['Marowak', 'Marowak-Alola']) assert(run(`JSON.stringify(habitTally('normal', 9, '${n}'))`) === '{"Shadow Bone":2}', n + ': ' + run(`JSON.stringify(habitTally('normal', 9, '${n}'))`));
  assert(run(`habitTally('normal', 9, 'Cubone')`) === null, 'nobody else’s');
  run(`var __F = { name: 'Marowak-Alola', moves: [${bone}] }, __B = { turns: [{ lines: ['Rat used Tackle!', 'It doesn’t affect the opposing Marowak…'], foe: ['Marowak: ' + mvName(${bone})] }] }`);
  assert(run('[...noEffectMoves(__B, __F)].join()') === 'Tackle', 'a move that did nothing to it');
  assert(run('foeSeenMoves(__B, __F).length') === 1, 'a move it used');
  run(`S.run.memo.lessons = [{ k: 'killer', mon: 'Marowak', move: 'Shadow Bone', took: ['Rat'], n: 1 }]`);
  assert(run(`lessonLines(0, [{ s: ${alola.i} }]).length`) === 1, 'the lesson about it');
});
test('v135 names: a double battle’s call for a form is checked against what it did', () => {
  const run = scope();
  run(`S.example = true; var __B = { double: true, kind: 'trainer', checks: [], turns: [], calls: [], turnLines: ['The opposing Marowak used Shadow Bone!'], prompt: { turn: 1, at: Date.now() },
    adv: { preds: [{ mon: 'Marowak-Alola', name: 'Shadow Bone' }] } }; hpNow = () => ({}); closeTurn(__B)`);
  assert(run('__B.checks.length') === 1 && run('__B.checks[0].ok') === true, run('JSON.stringify(__B.checks)'));
});

test('v135 Routes: "Compare the species" opens the comparison', () => {
  const run = scope();
  run(`var __asked = [], __btn = { dataset: { best: D.areas[5].n } }; document = { getElementById: id => { __asked.push(id); return null; } }`);
  const wired = /\[data-best\]'\)\.forEach\(b => b\.onclick = (\(\) => .+?)\);\n/.exec(read('coach/routes.js'));
  assert(wired, 'the button is wired');
  run(`(b => (${wired[1]}))(__btn)()`);
  assert(run('__asked.join()') === run(`'best-' + encodeURIComponent(D.areas[5].n)`), 'it looks for its box: ' + run('__asked.join()'));
});
test('v135 no coach or next script declares the same function twice (the second replaces the first)', () => {
  for (const dir of ['coach', 'next']) for (const f of fs.readdirSync(path.join(APP, dir)).filter(x => x.endsWith('.js'))) {
    const names = [...read(dir + '/' + f).matchAll(/^ {0,2}(?:async )?function\*? ([\w$]+)/gm)].map(m => m[1]), twice = names.filter((n, i) => names.indexOf(n) !== i);
    assert(!twice.length, `${dir}/${f}: ${twice.join()}`);
  }
});
test('v135 the run tracker counts gym badges, not every fight that raises the cap', () => {
  const run = scope();
  run(`S.run.beaten = D.bosses.filter(b => ['Boulder Badge', 'Archer', 'Cascade Badge'].includes(b.ms)).map(b => b.i)`);
  assert(/>2 badges</.test(run('nxTracker()')) && run('milestonesDone()') > 2, run('nxTracker()'));
});
