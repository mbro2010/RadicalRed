// v142: a set-up that finishes, and says so only when it's true. From the player's runs: all 15 party set-ups of 20 steps or
// more from v119 to v124 ended at their first stop with the rest left undone, "all set up" stood with a kept berry eaten,
// and plans counted a TM still lying on a route. A made-up game here takes the set-up's steps the way the game thread
// does, with a fault put into any of them.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D, E, ADV, SIM, sid, mid, nat, mon, bossSpecs } = require('./lib');
const APP = path.join(__dirname, '../app');
const item = n => +Object.keys(D.items).find(k => D.items[k].n === n);

function pageScope() {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="((?:coach|next)\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0, document: any, navigator: any, location: any,
    localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}), getComputedStyle: any, performance: any, history: any, screen: any,
    innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any, addEventListener: () => {}, removeEventListener: () => {} };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files.filter(f => f !== 'coach/runs.js').concat('coach/runs.js')) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  Object.assign(box, { __D: D, __E: E, __ADV: ADV, __SIM: SIM, __FLOW: require('../app/flow.js') });
  const run = src => vm.runInContext(src, ctx);
  run(`D = __D; E = __E; ADV = __ADV; SIM = __SIM; FLOW = __FLOW(D); store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon', 'savePlan']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {}; hasRelearner = () => true; following = () => true;`);
  return { run, box };
}

const NAMES = ['Charmander', 'Tentacool', 'Patrat', 'Phanpy', 'Morelull', 'Numel', 'Mightyena', 'Gyarados'];
const M = (...n) => n.map(mid);
/** A run, a plan for six of eight (two in the PC, items, order and moves to change) and a made-up game that plays the
 *  set-up's goals. fault(step, tries) may answer why the goal stops there (or { nolearn } / 'missed'). */
function world(o = {}) {
  const { run, box } = pageScope(), berry = item('Oran Berry'), ice = item('Nevermeltice'), magnet = item('Magnet');
  const G = { bag: new Map([[berry, 3], [ice, 1], [magnet, 1]]), log: [], goals: [], tries: new Map(), t: [], mons: NAMES.map((n, i) => ({ pid: 100 + i, s: sid(n), lv: 15, hp: 40, maxHp: 40, nat: nat('Bold'), it: i === 1 ? berry : 0, mv: M('Tackle', 'Growl', 'Ember', 'Bite') })) };
  G.party = G.mons.slice(0, 6).map(m => m.pid); G.pc = [106, 107];
  const at = pid => G.mons.find(m => m.pid === pid);
  const roster = () => G.mons.map((m, i) => ({ key: 'k' + i, pid: m.pid, s: m.s, lv: m.lv, nat: m.nat, ab: E.sp(m.s).a[0], it: m.it || null, mv: m.mv.slice(), box: G.party.includes(m.pid) ? 'party' : 'box', ord: i, iv: [31, 31, 31, 31, 31, 31], ev: [0, 0, 0, 0, 0, 0] }));
  // what the page knows, read from the game (the game thread sends it before each answer)
  const sync = () => { box.__r = roster(); box.__p = G.party.map(at).map(m => Object.assign({}, m, { mv: m.mv.slice(), it: m.it || 0 })); box.__c = G.pc.map(at).map(m => Object.assign({}, m, { mv: m.mv.slice(), boxNo: 1 })); box.__b = new Map(G.bag); box.__tm = new Set(o.tms || []);
    run('S.roster = __r; GL.party = __p; GL.pc = __c; GL.st = { bag: new Map([...__b]), tmCase: new Set([...__tm]), phase: "overworld" }; S.run.tms = [...__tm]'); };
  const give = (m, it) => { if (m.it) G.bag.set(m.it, (G.bag.get(m.it) || 0) + 1); m.it = it; if (it) G.bag.set(it, G.bag.get(it) - 1); };
  function play(g, id) {
    const out = { id, missed: [], nolearn: [], done: 0, at: 0, why: 'done' };
    for (const s of g.steps) {
      const m = at(s.pid), k = [s.op, s.pid, s.item || '', s.move || ''].join(':'), n = (G.tries.get(k) || 0) + 1; G.tries.set(k, n);
      const f = o.fault ? o.fault(s, n, G) : null;
      if (f && f.nolearn) { out.nolearn.push({ pid: s.pid, move: s.move, why: f.nolearn }); out.at++; continue; }
      if (f === 'lie') { out.done++; out.at++; continue; }   // said done, and it isn't
      if (f) { out.why = f; break; }
      if (!G.party.includes(s.pid) && s.op !== 'withdraw') { out.why = 'nomon'; break; }
      if (s.op === 'deposit') { G.party = G.party.filter(p => p !== s.pid); G.pc.push(s.pid); }
      else if (s.op === 'withdraw') { if (G.party.length >= 6) { out.why = 'full'; break; } G.pc = G.pc.filter(p => p !== s.pid); G.party.push(s.pid); }
      else if (s.op === 'take') give(m, 0);
      else if (s.op === 'give') { if (m.it !== s.item) { if (!(G.bag.get(s.item) > 0)) { out.missed.push(s.item); out.at++; continue; } give(m, s.item); } }
      else if (s.op === 'swap') { const a = G.party.indexOf(s.pid), b = G.party.indexOf(s.with); [G.party[a], G.party[b]] = [G.party[b], G.party[a]]; }
      else { const d = m.mv.includes(s.forget) ? s.forget : m.mv.find(x => !s.keep.includes(x)); m.mv = m.mv.map(x => (x === d ? s.move : x)); }
      out.done++; out.at++;
    }
    out.ok = out.why === 'done'; sync(); return out;
  }
  box.__pilot = g => { if (!g) return 0; G.goals.push(JSON.parse(JSON.stringify(g))); return G.goals.length; };
  box.__time = (f, ms) => { G.t.push(f); return G.t.length; };
  box.__nat = async (pid, n) => { const m = at(pid); if (o.natFault && o.natFault(G)) return { ok: false, why: 'map' }; m.nat = n; if (o.newPid) { m.pid = pid + 900; for (const L of [G.party, G.pc]) if (L.includes(pid)) L[L.indexOf(pid)] = m.pid; } sync(); return { ok: true, pid: m.pid }; };
  box.__log = (k, d) => G.log.push(Object.assign({ k }, d));
  run('PLAY = { inGame: true, speed: 1, setSpeed(v) { this.speed = v; }, pilot: g => __pilot(g), nature: (p, n) => __nat(p, n) }; setTimeout = __time; clearTimeout = () => {}; runLog = __log; capNow = () => 15; planRealSoon = () => {};');
  sync();
  // the plan: Mightyena and Gyarados in for Patrat and Numel, Gyarados leads; the Tentacool keeps its berry
  const six = [7, 0, 1, 3, 4, 6], was = roster(), want = was.map(m => ({ key: m.key, s: m.s, lv: 15, nat: m.nat, ab: m.ab, it: m.it, mv: m.mv.slice() }));
  Object.assign(want[7], { it: ice, mv: M('Tackle', 'Growl', 'Ember', 'Bite') }); Object.assign(want[0], { it: magnet, mv: M('Scratch', 'Growl', 'Ember', 'Bite'), nat: nat('Jolly') });
  Object.assign(want[3], { it: berry }); Object.assign(want[4], { it: berry }); Object.assign(want[6], { it: berry });
  if (o.want) o.want(want);
  const setup = six.map(i => ({ key: 'k' + i, nat: want[i].nat, natFrom: was[i].nat, it: want[i].it, itFrom: was[i].it, mv: want[i].mv, mvFrom: was[i].mv, teach: want[i].mv.filter(x => !was[i].mv.includes(x)).map((x, j) => Object.assign({ id: x, forget: was[i].mv.filter(y => !want[i].mv.includes(y))[j] }, o.teach || { lv: 1 })) }));
  box.__res = { lineup: six, lead: 7, odds: { pWin: 1, pNoLoss: 0.8, runs: 300 }, roster: was, before: Object.fromEntries(was.map(m => [m.key, { nat: m.nat, it: m.it, mv: m.mv.slice() }])), grid: was.map(() => []), script: null, close: [],
    setupBy: o.none ? {} : Object.fromEntries(setup.map(x => [x.key, x])), scored: six.map(i => Object.assign({}, want[i])), capped: {}, inputs: `["normal",${D.bosses.findIndex(b => b.id === 414)},` };
  run('RES = __res; Object.assign(RES, setupSources(RES)); healFill(RES)');
  /** The button, then every timer and answer until it's over. */
  const press = async () => {
    run(`setupParty(RES, ${D.bosses.findIndex(b => b.id === 414)})`);
    let seen = G.answered || 0;
    for (let k = 0; k < 400; k++) {
      await new Promise(r => setImmediate(r));
      if (G.goals.length > seen) { box.__m = play(G.goals[seen], ++seen); G.answered = seen; run('onSetup(__m)'); continue; }
      const t = G.t.splice(0); if (!t.length) { if (!run('!!GL.setup')) break; continue; } t.forEach(f => f());
    }
    G.answered = seen;
    run('healFill(RES)');
    return JSON.parse(run('JSON.stringify(setupState(RES))'));
  };
  return { run, box, G, sync, at, press, play, state: () => JSON.parse(run('healFill(RES); JSON.stringify(setupState(RES))')), end: () => G.log.filter(e => e.k === 'setupEnd').pop() };
}

test('v142 set-up: from two in the PC, wrong items, a nature, a move and the wrong order to all six as planned, and it says ready', async () => {
  const W = world(), before = W.state();
  assert(!before.ready && before.match < 6, 'not ready before: ' + JSON.stringify(before));
  assert(W.run('setupCan(RES)') === true, 'there is something to press');
  const st = await W.press();
  assert(st.ready && st.match === 6 && !st.left.length, 'all six: ' + JSON.stringify(st));
  assert(W.G.party[0] === 107 && W.at(107).it === item('Nevermeltice') && W.at(100).nat === nat('Jolly') && W.at(100).mv.includes(mid('Scratch')) && W.at(101).it === item('Oran Berry'), 'and in the game: the lead, items, nature, move, the berry kept');
  assert(W.end().why === 'done' && W.end().match === '6 of 6' && W.run('PLAY.speed') === 1 && W.run('setupStopped(' + W.run('GL.setupTried') + ')') === null, 'logged, the speed as it was, nothing on the card');
  assert(/All 6 match the plan/.test(W.run('GL.notes[0].html')), 'the note says so');
  assert(W.run('setupCan(RES)') === false, 'nothing left to press');
});

for (const op of ['deposit', 'withdraw', 'take', 'give', 'swap', 'relearn', 'tm']) for (const why of ['stuck', 'slow', 'pickodd', 'full']) {
  test(`v142 set-up: ${op} stopping once ('${why}') doesn't stop the rest`, async () => {
    let hit = 0;
    const W = world({ tms: op === 'tm' ? [3] : [], teach: op === 'tm' ? { tm: 3 } : { lv: 1 }, want: op === 'take' ? w => { w[1].it = null; w[7].it = item('Oran Berry'); } : null, fault: s => (s.op === op && !hit++ ? why : null) });
    if (op === 'take') { W.G.bag.set(item('Oran Berry'), 3); W.run('RES.gives = { k1: "k7" }'); }
    const st = await W.press();
    if (op !== 'take') assert(hit > 0, 'the fault was met');
    assert(st.ready, `ready after all: ${JSON.stringify(st.left)} ${JSON.stringify(W.G.log)}`);
  });
}

test('v142 set-up: a step that never works is left for the end, everything else is done, and it is named', async () => {
  const W = world({ fault: s => (s.op === 'relearn' ? 'relearnodd' : null) }), st = await W.press();
  assert(!st.ready && st.match === 5 && st.left.length === 1 && /learns Scratch/.test(st.left[0].short) && st.left[0].k === 'k0', 'five of six, and which: ' + JSON.stringify(st));
  assert(W.G.tries.get(`relearn:100::${mid('Scratch')}`) === 3, 'twice, and once more at the end: ' + JSON.stringify([...W.G.tries]));
  assert(W.G.party[0] === 107 && W.at(103).it === item('Oran Berry'), 'the order and items are done all the same');
  assert(W.end().match === '5 of 6' && W.end().skipped.some(x => /relearn relearnodd/.test(x)), 'in the log: ' + JSON.stringify(W.end()));
  assert(/5 of 6 match the plan; 1 thing left/.test(W.run('GL.notes[0].html')), W.run('GL.notes[0].html'));
});

test('v142 set-up: told done when it isn\'t so in the game, it is not believed, and it ends', async () => {
  const W = world({ fault: s => (s.op === 'give' && s.pid === 107 ? 'lie' : null) }), st = await W.press();
  assert(!st.ready && st.match === 5 && st.left.some(x => x.k === 'k7'), 'the item that isn\'t there is named: ' + JSON.stringify(st));
  assert(W.G.goals.length < 8, 'without going round and round: ' + W.G.goals.length);
});

test('v142 set-up: every step failing still ends, well inside its limit', async () => {
  const W = world({ fault: s => 'stuck' }), st = await W.press();
  assert(!st.ready && W.run('GL.setup') === null && W.G.goals.length <= 30, `${W.G.goals.length} goals`);
  assert(W.run('PLAY.speed') === 1, 'the speed as it was');
});

test('v142 set-up: your button, a battle and an odd PC still stop it at once; pressing again carries on', async () => {
  for (const why of ['you', 'battle', 'pcodd', 'busy']) {
    let on = true; const W = world({ fault: s => (on && s.op === (why === 'pcodd' ? 'withdraw' : 'give') ? why : null) });
    let st = await W.press(); const n = W.G.goals.length;
    assert(!st.ready && n === 1 && W.end().why === why, `${why}: one goal and no more (${n})`);
    assert(W.run('setupStopped(GL.setupTried).why') === why, 'said on the card');
    on = false; st = await W.press();
    assert(st.ready && W.run('GL.setupLast') === null, `${why}: the next press finishes it`);
  }
});

test('v142 set-up: no PC on the menu yet leaves the PC steps and does what it can for the ones in the party', async () => {
  const W = world({ fault: s => (s.op === 'deposit' || s.op === 'withdraw' ? 'nopc' : null) }), st = await W.press();
  assert(!st.ready && /out of your PC/.test(st.left[0].short) && W.at(100).it === item('Magnet') && W.at(103).it === item('Oran Berry') && W.at(100).mv.includes(mid('Scratch')), JSON.stringify(st.left));
});

test('v142 set-up: a Pokémon that can\'t be put away leaves no room for one from the PC, which isn\'t tried', async () => {
  const W = world({ fault: s => (s.op === 'deposit' && s.pid === 102 ? 'pickodd' : null) }), st = await W.press();
  assert(!st.ready && W.G.party.length === 6 && !W.G.party.includes(106) && ![...W.G.tries.keys()].some(k => /^withdraw:106/.test(k)) && W.at(100).mv.includes(mid('Scratch')), JSON.stringify([...W.G.tries]));
});

test('v142 set-up: a nature that couldn\'t be changed with a menu open is changed once the game is back on the map', async () => {
  const W = world({ natFault: G => G.goals.length === 0 }), st = await W.press();
  assert(st.ready && W.at(100).nat === nat('Jolly'), JSON.stringify(st.left));
});

test('v142 ready: what the plan keeps counts too, a berry eaten, a move or a nature gone, and one press puts it back', async () => {
  for (const none of [false, true]) {
    const W = world({ none }); if (!none) assert((await W.press()).ready, 'set up'); else { W.run('RES.setupBy = {}; healFill(RES)'); await W.press(); }
    assert(W.state().ready, 'all as planned (' + (none ? 'a plan that changes nothing' : 'set up') + '): ' + JSON.stringify(W.state().left));
    W.at(101).it = 0; W.G.bag.set(item('Oran Berry'), 0); W.sync();   // eaten in a battle on the way, and it was the last
    assert(!W.state().ready && W.state().match === 5 && /no Oran Berry left/.test(W.state().left[0].short) && W.run('setupCan(RES)') === false, 'none left: not "ready", and nothing to press: ' + JSON.stringify(W.state()));
    W.G.bag.set(item('Oran Berry'), 1); W.sync();
    let st = W.state();
    assert(!st.ready && st.match === 5 && st.left[0].k === 'k1' && /holds Oran Berry/.test(st.left[0].short), 'the eaten berry shows: ' + JSON.stringify(st));
    assert(W.run('setupCan(RES)') === true && (await W.press()).ready && W.at(101).it === item('Oran Berry'), 'and another from the bag goes on');
    W.at(103).mv = M('Tackle', 'Growl', 'Leer', 'Bite'); W.sync(); st = W.state();
    assert(!st.ready && /doesn’t have Ember any more/.test(st.left[0].short), 'a kept move gone that it can\'t learn itself: ' + JSON.stringify(st));
    W.at(103).mv = M('Tackle', 'Leer', 'Ember', 'Bite'); W.sync(); st = W.state();
    assert(!st.ready && /needs Growl back/.test(st.left[0].short), 'a kept move gone: ' + JSON.stringify(st));
    W.at(103).mv = M('Tackle', 'Growl', 'Ember', 'Bite'); W.at(103).nat = nat('Jolly'); W.sync(); st = W.state();
    assert(!st.ready && W.run('setupSteps(RES).length') === 0 && W.run('setupCan(RES)') === true, 'only a nature left: the button is there (it wasn\'t)');
    assert((await W.press()).ready && W.at(103).nat === nat('Bold'), 'changed back');
  }
});

test('v142 ready: the last berry eaten and none left gives way to what there is, never "ready" with a hole', async () => {
  const W = world(); await W.press();
  W.G.bag.set(item('Oran Berry'), 0); W.at(101).it = 0; W.G.bag.set(item('Sitrus Berry'), 1); W.sync();
  assert(!W.state().ready, 'not ready'); const st = await W.press();
  assert(st.ready && W.at(101).it === item('Sitrus Berry'), 'the Sitrus Berry in the bag goes on: ' + JSON.stringify(st.left));
});

test('v142 plan: only TMs in your case count; one you could fetch is asked about on its own', async () => {
  const { run } = pageScope(), t = D.learn[sid('Patrat')].t[0];
  run(`S.planBoss = 0; tmsHave = () => []; tmsByFight = () => [${t}]; S.roster = [{ key: 'p', s: ${sid('Patrat')}, lv: 15, nat: 0, ab: null, mv: [${mid('Tackle')}], box: 'party' }]; planCap = () => 15;`);
  assert(run('movePools(S.roster).p.some(x => x.tm != null)') === false && run('movePools(S.roster, true).p.some(x => x.tm != null)') === true, 'the plan\'s pool has none, the question has it');
});

test('v142 tip: a TM you could fetch that clearly wins more is said, one you have or one that changes nothing isn\'t, and the plan\'s worker always answers', async () => {
  const team = bossSpecs(414).slice(0, 3), six = [mon('Wartortle', 24, { moves: ['Tackle', 'Tail Whip'] }), mon('Rattata', 24, { moves: ['Tackle'] }), mon('Pidgey', 24, { moves: ['Gust'] })];
  const tm = D.tms.indexOf(mid('Surf')), moves = Object.fromEntries(six.map((s, i) => [s.key, s.mv.map(id => ({ id })).concat(i ? [] : [{ id: mid('Surf'), tm }])])), o = { runs: 60, screen: 20, lead: 0 };
  const r = await ADV.tmWorth({ six, team, moves, have: [] }, o);
  assert(r && r.tm === tm && r.key === six[0].key && r.win > r.was.win + 0.5, 'Surf against rocks: ' + JSON.stringify(r));
  assert(await ADV.tmWorth({ six, team, moves, have: [tm] }, o) === null, 'one you have is no detour');
  // the plan's worker: an answer the page's own handling takes as one, also when there's no tip (a bare null left the job
  // open for good, and the page then took its worker for broken)
  const posts = [], box = { console, setTimeout, clearTimeout, fetch: async () => ({ json: async () => D }), importScripts() {}, createEngine: () => E, createSim: () => SIM, createAdvice: () => ADV, calc: {}, postMessage: m => posts.push(m) };
  box.self = box; vm.runInContext(fs.readFileSync(path.join(APP, 'worker.js'), 'utf8'), vm.createContext(box), { filename: 'worker.js' });
  try { await box.onmessage({ data: { id: 3, kind: 'tmtip', input: { six, team, moves, have: [tm] }, opts: Object.assign({}, o, { mode: null, cleared: false }) } }); }
  finally { SIM.setRunner(null); }
  const last = posts[posts.length - 1]; assert(last.id === 3 && last.result && last.result.tip === null, JSON.stringify(last));
  // on the plan: said while you don't have it, and "plan again" once you do
  const { run, box: b } = pageScope(); b.__t = r;
  run(`S.roster = [{ key: 'Wartortle', s: ${sid('Wartortle')}, lv: 24, mv: [], box: 'party' }]; tmsHave = () => []; tmOnWay = () => 'on Route 2'; __t = Object.assign({}, __t, { key: 'Wartortle' })`);
  assert(/Worth fetching: [TH]M\d+ \(Surf\) for Wartortle, on Route 2\. You win \d+% with it, \d+% without\./.test(run('tmTipText({ tmTip: __t })')), run('tmTipText({ tmTip: __t })'));
  run(`tmsHave = () => [${tm}]`); assert(/plan again to use it/.test(run('tmTipText({ tmTip: __t })')) && run('tmTipText({})') === '' && run('tmTipText({ tmTip: null })') === '', 'once you have it');
});

test('v142 odds as you are: worked out also when something is left that the set-up can\'t do, never halfway through it, and for doubles with both leads', async () => {
  const W = world({ fault: s => (s.op === 'relearn' ? 'relearnodd' : null) });
  W.run(`__asked = []; inWorker = async m => { __asked.push(JSON.parse(JSON.stringify(m))); return { runs: 200, pWin: 0.9, pNoLoss: 0.5 }; }; planFits = () => true; keepPlan = () => {}; S.plans = { x: RES }; planKey = () => 'x'; planTeam = () => [{ lv: 15 }]; REAL.busy = false;`);
  const bi = D.bosses.findIndex(b => b.id === 414);
  await W.run(`planReal(${bi})`); assert(W.run('__asked.length') === 0, 'nothing set up yet: not the team you\'d go in with');
  const st = await W.press(); assert(!st.ready, 'one move left');
  await W.run(`planReal(${bi})`); const a = W.run('__asked')[0];
  assert(a && a.kind === 'odds' && a.specs.length === 6 && a.specs[0].key === 'k7' && !a.specs.find(x => x.key === 'k0').mv.includes(mid('Scratch')) && a.opts.lead === 0, 'the six as they are, without the move it couldn\'t learn');
  const dbl = D.bosses.findIndex(b => b.dbl && !b.ally); W.run(`__asked = []; RES.real = null; GL.setupTried = ${dbl}`);
  await W.run(`planReal(${dbl})`); const d = W.run('__asked')[0];
  assert(d && d.opts.doubles === true && JSON.stringify(d.opts.lead) === '[0,1]', 'doubles: ' + JSON.stringify(d && d.opts));
});

test('v142 worker: a set-up\'s answer says which step it stopped at, and the party and PC as they are now come first', () => {
  const src = fs.readFileSync(path.join(APP, 'emu/play-worker.js'), 'utf8'), posts = [];
  const box = { console, setTimeout, clearTimeout, performance: { now: () => 0 }, RRCore: { GBACore: class {}, W: 240, H: 160 } };
  box.self = box; box.postMessage = m => posts.push(m); box.importScripts = () => {};
  const ctx = vm.createContext(box); vm.runInContext(src, ctx, { filename: 'play-worker.js' });
  box.__core = { read: (a, n) => new Uint8Array(n), frameCount: () => 1 };
  vm.runInContext('core = __core; live = { n: 5, sent: {} }; liveSample(true);', ctx); posts.length = 0;
  vm.runInContext(`pilot = { id: 9, goal: { kind: 'party', steps: [{}, {}, {}] }, si: 2, stepsDone: 2, presses: 0 }; pilotEnd(false, 'stuck');`, ctx);
  assert(posts.length === 2 && posts[0].type === 'live' && posts[0].party && posts[0].st && posts[1].type === 'pilot' && posts[1].at === 2 && posts[1].why === 'stuck', JSON.stringify(posts.map(p => [p.type, p.at, p.why])));
});

test('v142 set-up: a button you press between two rounds stops it too', () => {
  const W = world(); W.run(`setupParty(RES, 0, { natDone: true }); GL.setup.busy = null; onKeys()`);
  assert(W.run('GL.setup') === null && W.run('setupStopped(0).why') === 'you' && W.run('PLAY.speed') === 1, 'stopped by you');
  const n = W.G.goals.length; W.G.t.splice(0).forEach(f => f());
  assert(W.G.goals.length === n, 'and no round after it');
});

test('v142 log: each press ends in one line with how many match and what\'s left, a fight says how the six went in, and the scorecard counts both', () => {
  const { run, box } = pageScope(), ev = [{ k: 'setup', f: 'Brock', ops: 'dw', of: 2, done: 1, why: 'stuck', round: 1, at: 1000 }, { k: 'setup', f: 'Brock', ops: 'w', of: 1, done: 1, why: 'done', round: 2, at: 2000 },
    { k: 'setupEnd', f: 'Brock', why: 'done', rounds: 2, secs: 9, match: '6 of 6', at: 3000 }, { k: 'setupEnd', f: 'Ann', why: 'done', rounds: 3, secs: 20, match: '5 of 6', left: ['Pidgey learns Gust'], skipped: ['relearn relearnodd'], at: 4000 }, { k: 'setupEnd', f: 'Bo', why: 'you', rounds: 1, secs: 2, at: 4500 },
    { k: 'fight', f: 'Brock', plan: 'fits', match: '6 of 6', team: [], at: 5000 }, { k: 'fight', f: 'Ann', plan: 'fits', match: '5 of 6', off: ['Pidgey learns Gust'], team: [], at: 6000 }, { k: 'fight', f: 'Wild', plan: 'none', team: [], at: 7000 }];
  box.__ev = ev; const txt = run('runLogText(__ev, 1)');
  assert(/\(round 2\): done after 1 of 1/.test(txt) && /for Ann over after 3 rounds, 20 s: 5 of 6 match the plan; left: Pidgey learns Gust; gave up on: relearn relearnodd/.test(txt) && /Fight: Ann · plan fits · 5 of 6 as planned \(Pidgey learns Gust\)/.test(txt), txt);
  const s = require('../tools/scorecard.js').score([{ run: 1, page: 0, ev }], { moves: require('../tools/scorecard.js').moveTable(D) }).all.setups;
  assert(JSON.stringify([s.jobs, s.fought]) === JSON.stringify([{ n: 3, matched: 1, named: 2 }, { n: 2, asPlanned: 1 }]), JSON.stringify([s.jobs, s.fought]));
});

// ---------------- what the check in the running game found (Dec 24) ----------------
/** The game thread's worker with its bag in a made-up memory: pockets is { pocket: [[item, count], ...] }, [0, 0] an empty slot. */
function bagWorker(pockets) {
  const box = { console, setTimeout, clearTimeout, performance: { now: () => 0 }, RRCore: { GBACore: class {}, W: 240, H: 160 }, postMessage() {}, importScripts() {} };
  box.self = box; const ctx = vm.createContext(box); vm.runInContext(fs.readFileSync(path.join(APP, 'emu/play-worker.js'), 'utf8'), ctx, { filename: 'play-worker.js' });
  const mem = new Uint8Array(0x40000), w32 = (a, v) => { for (let i = 0; i < 4; i++) mem[a - 0x02000000 + i] = v >>> (8 * i); }, base = vm.runInContext('CA.POCKETS', ctx);
  let at = 0x02030000;
  for (let k = 0; k < 5; k++) { const L = pockets[k] || [], size = 20; w32(base + 8 * k, at); w32(base + 8 * k + 4, size); L.forEach(([id, n], i) => w32(at + 4 * i, id | n << 16)); at += 4 * size; }
  box.__core = { read: (a, n) => mem.slice(a - 0x02000000, a - 0x02000000 + n) }; vm.runInContext('core = __core', ctx);
  return src => JSON.parse(vm.runInContext(`JSON.stringify(${src})`, ctx));
}
test('v142 bag: a slot left empty by the last berry of a kind doesn\'t hide the ones after it, nor does one in the other pockets', () => {
  const oran = item('Oran Berry'), sit = item('Sitrus Berry'), run = bagWorker({ 0: [[0, 0], [68, 7]], 1: [[360, 1], [0, 0], [364, 1], [365, 1]], 3: [[289, 1], [0, 0], [291, 1]], 4: [[0, 0], [oran, 3], [0, 0], [sit, 1]] });
  assert(JSON.stringify(run(`[itemWhere(${oran}), itemWhere(${sit}), bagFind(4, ${sit}).n]`)) === '[{"pocket":4,"at":1},{"pocket":4,"at":3},1]', 'both berries: ' + JSON.stringify(run(`[itemWhere(${oran}), itemWhere(${sit})]`)));
  assert(run('bagFind(0, CA.RARE_CANDY).n') === 7 && run('bagFind(1, PM.BERRY_POUCH).at') === 3 && run('pocketIds(1).includes(TC.CASE)') && JSON.stringify(run('pocketIds(3)')) === '[289,291]', 'the Rare Candies, the Berry Pouch, the TM Case, the TMs');
  assert(run('itemWhere(999)') === null && run('bagFind(4, 0).n') === 0, 'one you don\'t have still isn\'t there');
});

test('v142 ready: every screen says the same when an item ran out for a worse one: 5 of 6, what\'s missing, never "set up"', async () => {
  const sit = item('Sitrus Berry'), juice = item('Berry Juice');
  const W = world({ want: w => { w[1].it = sit; } }); W.G.bag.set(sit, 1); W.sync(); W.run('RES.heal = null; healFill(RES)');
  assert((await W.press()).ready && W.at(101).it === sit, 'set up with it');
  W.run(`planNowFor = planNow = () => RES; planKeyFor = () => 'x'; planFits = () => true; S.plans = { x: RES }; planBoss = () => D.bosses[planBossOf(RES)]; capNow = () => 15;`);
  const says = () => W.run(`(() => { const b = D.bosses[planBossOf(RES)], v = nxBossView({ fight: b, a: null }), w = nxWalkView({ a: null }), o = overworldContext(); return [v.sub, w.big + ' / ' + w.sub, o.l2, bossBlock(b, true), partyMatches(RES) ? 'set up like this' : ''].join(String.fromCharCode(10)); })()`);
  assert(/all set up/.test(says()) && /set up like this/.test(says()) && /Go fight/.test(says()), 'all of them say so when it is: ' + says());
  W.at(101).it = 0; W.G.bag.set(sit, 0); W.G.bag.set(juice, 1); W.sync();   // eaten, none left: Berry Juice is what there is
  W.state(); await W.press(); const st = W.state();
  const t = says();
  assert(!/all set up|set up like this|set up for this plan/i.test(t) && (t.match(/no (<b>)?Sitrus Berry/g) || []).length >= 4, 'none of them says ready, each says why: ' + t);
  assert(W.at(101).it === juice && st.match === 5 && !st.ready && st.left.length === 1 && st.left[0].gone === sit && /no Sitrus Berry left for .+, so it gets Berry Juice/.test(st.left[0].short), JSON.stringify(st));
  assert(/Go fight/.test(t) && !/Next: /.test(t.split('\n')[1]), 'and nothing you can\'t do is put to you as the next step: ' + t);
  assert(/5 of 6 match the plan; no Sitrus Berry left/.test(W.run('GL.notes[0].html')) && !/already matches/.test(W.run('GL.notes[0].html')), W.run('GL.notes[0].html'));
});

test('v142 words: a press that changes nothing says "already matches" only when it does', async () => {
  const W = world(); await W.press(); await W.press();
  assert(W.run('GL.notes[0].html') === 'Your party already matches the plan.', W.run('GL.notes[0].html'));
  const X = world({ tms: [], teach: { tm: 3 }, want: w => { for (const m of w) { m.it = null; m.nat = nat('Bold'); } } }); await X.press(); await X.press();
  const n = X.run('GL.notes[0].html'); assert(/^Nothing more the Coach could change\. 5 of 6 match the plan; 1 thing left/.test(n), n);
});

/** The Rare Candies' part of a set-up, answered by hand: the first of the plan's six under the cap 28. */
function levelling() {
  const W = world(); W.run('RES.capped = {}; capNow = () => 28; candyClose = then => { if (then) then({ ok: true, why: "done" }); return false; }');
  W.G.mons.forEach((m, i) => { if (i !== 7) m.lv = 28; }); W.sync();
  return W;
}
const settle = async (W, on) => { for (let k = 0; k < 60; k++) { await new Promise(r => setImmediate(r)); if (on && on()) return; const seen = W.G.answered || 0;
  if (W.G.goals.length > seen) { const g = W.G.goals[seen]; if (g.kind !== 'party') return; W.box.__m = W.play(g, seen + 1); W.G.answered = seen + 1; W.run('onSetup(__m)'); continue; }
  const t = W.G.t.splice(0); if (!t.length) return; t.forEach(f => f()); } };
test('v142 levels: a game cap under the run\'s levels nobody, says so and doesn\'t try again; the set-up and its Stop show throughout', async () => {
  const W = levelling(); W.run('setupParty(RES, 0)');
  W.run(`GL.learn = { pid: 107, id: 5, who: 'Gyarados', at: 0 }; GL.ask = { kind: 'lvl', html: '', buttons: [] }; GL.st.phase = 'overworld'; GL.area = 'x'`);
  await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  assert(W.run('!!GL.setup') && W.run('nxSignal().mode') === 'setup' && /setup-stop/.test(W.run('nxView(nxSignal()).act')), 'over a move and a question: ' + W.run('nxSignal().mode'));
  await settle(W, () => W.run('!!GL.setupLvl && !GL.candy'));
  assert(W.run('nxSignal().mode') === 'setup' && /setup-stop/.test(W.run('nxView(nxSignal()).act')) && /Setting up/.test(W.run('setupBanner()')), 'between two Rare Candies: ' + W.run('nxSignal().mode'));
  await settle(W);
  assert(W.G.goals[W.G.goals.length - 1].kind === 'candy' && W.run('nxSignal().mode') === 'candy', 'the Rare Candies, still not the move or the question');
  W.G.answered = W.G.goals.length; W.run(`onCandy({ id: ${W.G.goals.length}, ok: true, why: 'cap', used: 0 })`);
  await settle(W);
  const n = W.run(`GL.notes[0].html + ' ' + (GL.notes[0].more || []).join(' ')`);
  assert(!/levelled/i.test(n) && /game’s own level cap stopped Gyarados at Lv 15, under your run’s 28/.test(n), n);
  assert(W.run('setupLvlWho(RES).length') === 0 && W.run('setupCan(RES)') === false, 'not offered again under this cap');
  W.run('capNow = () => 32'); assert(W.run('setupLvlWho(RES).length') > 0, 'under a new cap it is');
});

test('v142 levels: a move screen left open after them is backed out of and the rest looked at again, never closed as done over an open menu', async () => {
  for (const stuck of [false, true]) {
    const W = levelling(); W.run('setupParty(RES, 0)'); await settle(W);
    // it hands the move over, then fails twice; the game is still in a menu
    for (let k = 0; k < 2; k++) { W.G.answered = W.G.goals.length; W.run(`onCandy({ id: ${W.G.goals.length}, ok: false, why: 'stuck', used: 2 })`); await settle(W, () => W.run('!!GL.setup')); if (!k) await settle(W); }
    const n0 = W.G.goals.length;
    if (stuck) { for (let k = 0; k < 12 && W.run('!!GL.setup'); k++) { const seen = W.G.answered; if (W.G.goals.length > seen) { W.G.answered = seen + 1; W.run(`onSetup({ id: ${seen + 1}, ok: false, why: 'stuck', done: 0, at: 0 })`); } else W.G.t.splice(0).forEach(f => f()); } }
    await settle(W); await settle(W);
    assert(W.G.goals.slice(n0 - 1).some(g => g.kind === 'party' && !g.steps.length), 'back to the map first');
    const e = W.end(); assert(e && e.why === (stuck ? 'stuck' : 'left'), JSON.stringify(e));
    assert(W.run('setupStopped(0).why') === e.why, 'the card says it isn\'t finished, with Carry on');
  }
});

test('v142 levels: your button or Stop between two Rare Candies, or before the moves after them, ends it', async () => {
  for (const how of ['onKeys()', 'setupStop()']) for (const when of ['!!GL.setupLvl && !GL.candy', '!!GL.setup && GL.setup.job.open']) {
    const W = levelling(); W.run('setupParty(RES, 0)'); await settle(W, () => W.run(when));
    if (!W.run(when)) { W.G.answered = W.G.goals.length; W.G.mons[7].lv = 28; W.sync(); W.run(`onCandy({ id: ${W.G.goals.length}, ok: true, why: 'done', used: 13 })`); await settle(W, () => W.run(when)); }
    assert(W.run(when), when); W.run(how); const n = W.G.goals.length;
    assert(!W.run('!!(GL.setup || GL.setupLvl)'), `${how} ${when}: over`); await settle(W); assert(W.G.goals.length === n && W.end().why === (how === 'onKeys()' ? 'you' : 'stop'), JSON.stringify(W.end()));
  }
});

test('v142 set-up: a button that doesn\'t name the fight still belongs to the plan\'s own', async () => {
  const W = world(); W.run('setupParty(RES)'); await settle(W);
  assert(W.end().f === D.bosses.find(b => b.id === 414).n && W.G.log.filter(e => e.k === 'setup').every(e => e.f), JSON.stringify(W.end()));
});

test('v142 odds as you are: one asked for while another is running, or for another fight, is still worked out', async () => {
  const W = world(); await W.press(); const bi = D.bosses.findIndex(b => b.id === 414), t = [];
  W.box.__t2 = (f, ms) => { t.push(f); return t.length; };
  W.run(`setTimeout = __t2; delete planRealSoon; __asked = []; __go = []; inWorker = m => { __asked.push(m); return new Promise(r => __go.push(() => r({ runs: 200, pWin: 0.9, pNoLoss: 0.5 }))); }; planFits = () => true; keepPlan = () => {}; S.plans = { x: RES }; planKey = () => 'x'; planTeam = () => [{ lv: 15 }]; REAL.busy = false; REAL.wait = null;`);
  const S0 = fs.readFileSync(path.join(APP, 'coach/plan.js'), 'utf8'), a = S0.indexOf('  function planRealSoon(bi) {'); W.run(`planRealSoon = ${S0.slice(a, S0.indexOf('  async function planReal(', a)).trim()}`);
  const first = W.run(`planReal(${bi})`); assert(W.run('__asked.length') === 1, 'one running');
  W.at(103).nat = nat('Jolly'); W.sync(); W.run(`GL.setupTried = ${bi}; planReal(${bi}); planRealSoon(${bi + 1})`);
  assert(t.length === 2, 'both wait their turn');
  W.run('__go[0]()'); await first; await new Promise(r => setImmediate(r));
  t.splice(0).forEach(f => f()); assert(W.run('__asked.length') === 2, 'asked again for the party as it is now: ' + W.run('__asked.length'));
});

// ---------------- what the second check found (v144) ----------------
/** The game thread's forget goal against a made-up game that asks about one move after another at the same level. offers: move
 *  ids; stops where a real one would: "Delete a move ...?", the summary screen, "Stop trying ...?", then the next offer. Its
 *  tasks are the ones traced in the game: the question is three of its own, one after the other (the text, printing under
 *  0x08120329, its Yes/No, on to the summary screen), and never PM.T_YESNO; "Stop trying ...?" and the messages use others. */
function forgetGame(offers, o = {}) {
  const box = { console, setTimeout, clearTimeout, performance: { now: () => 0 }, RRCore: { GBACore: class {}, W: 240, H: 160 }, postMessage: m => box.posts.push(m), importScripts() {}, posts: [] };
  box.self = box; const ctx = vm.createContext(box); vm.runInContext(fs.readFileSync(path.join(APP, 'emu/play-worker.js'), 'utf8'), ctx, { filename: 'play-worker.js' });
  const get = src => vm.runInContext(src, ctx), ew = new Uint8Array(0x40000), iw = new Uint8Array(0x8000), CA = get('CA'), PM = get('PM'), PA = get('PA'), LA = get('LA'), K = PA.K;
  const at = a => (a >= 0x03000000 ? [iw, a - 0x03000000] : [ew, a - 0x02000000]), w = (a, v, n) => { const [m, i] = at(a); for (let k = 0; k < n; k++) m[i + k] = v >>> (8 * k); };
  const G = { state: 'ask', n: 0, cur: 0, mv: [10, 11, 12, 13], t: 0, CUR: 0x02011111, get, box, log: [] };
  const P0 = LA.PARTY; w(P0, 777, 4); w(LA.PARTY_N != null ? LA.PARTY_N : 0x02024029, 1, 1);
  const draw = () => {
    w(LA.CB2, G.state === 'sum' ? CA.CB2_SUMMARY[0] : G.state === 'evo' ? CA.CB2_EVO : PA.CB2_PARTY, 4);
    const tasks = { ask: [0x08125D89, 0x08120329], askyn: [0x08125DBD], tosum: [0x08125E1D], stop: [0x0812613D, 0x08120329], stopyn: [0x08126171], msg: [0x08125C01, 0x08120329], pick: [CA.T_PICK] }[G.state] || [];
    assert(!tasks.includes(PM.T_YESNO));
    for (let i = 0; i < 16; i++) { w(CA.TASKS + 40 * i, tasks[i] || 0, 4); w(CA.TASKS + 40 * i + 4, tasks[i] ? 1 : 0, 1); }
    w(CA.MENU_CUR, 0, 1); w(G.CUR, G.cur, 1); w(CA.PARTY_ACTION, 3, 1); w(CA.ITEM, CA.RARE_CANDY, 2); G.mv.forEach((m, i) => w(P0 + 44 + 2 * i, m, 2));
  };
  const next = () => { G.n++; if (o.evo) { G.state = 'evo'; G.t = 0; return; } G.state = 'msg'; G.after = G.n < offers.length ? 'ask' : 'pick'; };
  G.key = k => { if (!k) return; G.log.push(G.state + ':' + (k === K.A ? 'A' : k === K.B ? 'B' : '^v'));
    if (G.state === 'msg') { if (k === K.A) G.state = G.after; }
    else if (G.state === 'evo') { if (k === K.A && ++G.t === 5) { G.cur = 0; G.state = G.n < offers.length ? 'sum' : 'pick'; } }   // it evolves, and the new form's own move is asked about in that scene
    else if (G.state === 'pick') { if (k === K.B) G.state = 'left'; }
    else if (G.state === 'sum' && o.deaf && --o.deaf === 0) { /* a press the screen didn't take */ }
    else if (G.state === 'sum' && k === K.B) G.state = 'stop';   // out of it without a pick: "Stop trying to teach ...?"
    else if (G.state === 'ask') { if (k === K.A) G.state = 'askyn'; }
    else if (G.state === 'askyn') { if (k === K.A) { G.state = 'tosum'; G.t = 30; } else if (k === K.B) G.state = 'stop'; }
    else if (G.state === 'stop') { if (k === K.A) G.state = 'stopyn'; }
    else if (G.state === 'stopyn') { if (k === K.A) next(); else if (k === K.B) G.state = 'ask'; }
    else if (G.state === 'sum') { if (k === K.DOWN) G.cur = Math.min(4, G.cur + 1); else if (k === K.UP) G.cur = Math.max(0, G.cur - 1);
      else if (k === K.A) { if (G.cur === 4) G.state = 'stop'; else { G.mv[G.cur] = offers[G.n]; next(); } } } };
  box.__core = { read: (a, n) => { const [m, i] = at(a); return m.slice(i, i + n); } }; box.__G = G;
  get('core = __core; partySlotOf = pid => (pid === 777 ? 0 : -1); live = null;');
  /** One goal, a press at a time (each held off for as many frames as it asks). */
  G.goal = slot => { box.posts.length = 0; box.__g = slot == null ? { kind: 'candy', pid: 777, to: 28, auto: true, evo: true, stay: true } : { kind: 'forget', pid: 777, slot }; get('pilot = { id: 1, goal: __g, moves: 0, out: 0, presses: 0 }; __p = pilot; __gap = 0');
    for (let f = 0; f < 4000 && !box.posts.length; f++) { if (G.state === 'tosum' && --G.t <= 0) { G.state = 'sum'; G.cur = 0; } draw(); const k = get('__gap > 0 ? (__gap--, 0) : pilot ? (__g.kind === "candy" ? candyKeys : forgetKeys)(__p, __g, (k, gap) => { __gap = gap; return k; }) : 0'); G.key(k); }
    return box.posts[0]; };
  /** The set-up's way back to the map (a goal with no steps), until the party menu is left. */
  G.out = goal => { box.posts.length = 0; box.__g = goal || { kind: 'party', steps: [] }; get('pilot = { id: 2, goal: __g, moves: 0, out: 0, presses: 0, si: 0, stepsDone: 0 }; __p = pilot; __gap = 0');
    for (let f = 0; f < 4000 && !box.posts.length && G.state !== 'left'; f++) { if (G.state === 'tosum' && --G.t <= 0) { G.state = 'sum'; G.cur = 0; } draw(); G.key(get('__gap > 0 ? (__gap--, 0) : pilot ? (__g.kind === "candy" ? candyKeys : setupKeys)(__p, __g, (k, gap) => { __gap = gap; return k; }) : 0')); }
    return G.state; };
  return G;
}
test('v144 set-up: a move prompt left open (its pick didn\'t work out) is answered on the way back to the map, wherever it was left', () => {
  for (const state of ['sum', 'stop', 'stopyn', 'ask', 'askyn']) {
    const G = forgetGame([91]); G.state = state;   // Dig, from the TM Case
    assert(G.out() === 'left' && G.mv.join() === '10,11,12,13', `left on ${state}: ${G.state} ${G.log.slice(0, 12).join(' ')}`);
  }
  // Rare Candies closing the menu, with one up
  const C = forgetGame([91]); C.state = 'stop'; assert(C.out({ kind: 'candy', close: true }) === 'left', C.state + ' ' + C.log.slice(0, 12).join(' '));
});
test('v144 card: how far a set-up got when you stopped it in the middle of a round comes from the game', async () => {
  const W = world(), n = W.run('setupSteps(RES).length'), bi = D.bosses.findIndex(b => b.id === 414); W.run(`setupParty(RES, ${bi})`); await new Promise(r => setImmediate(r));
  for (let i = 0; i < 6 && !W.G.goals.length; i++) { W.G.t.splice(0).forEach(f => f()); await new Promise(r => setImmediate(r)); }
  const id = W.G.goals.length; W.run(`setupStop(); onSetup({ id: ${id}, ok: false, why: 'replaced', done: 3, at: 3 })`);
  const L = JSON.parse(W.run(`(() => { const L = setupStopped(${bi}); return JSON.stringify({ why: L.why, done: L.done, of: L.of }); })()`));
  assert(L.why === 'stop' && L.done === 3 && L.of === W.G.goals[id - 1].steps.length && L.of > 3 && n > 3, JSON.stringify([L, n, id]));
});
test('v144 set-up: the screen that picks the move to forget not taking a press is tried again, not handed over', () => {
  for (const deaf of [1, 2, 3, 4]) { const G = forgetGame([44], { deaf }), a = G.goal(null); assert(a.ok, 'at its screen'); const r = G.goal(2); assert(r && r.ok && r.moves.join() === '10,11,44,13', `press ${deaf} lost: ${JSON.stringify(r)}`); }
});
test('v144 levels: one that evolves on the move it learned (Eevee at 9, into Sylveon) is asked about the new form\'s own move next, not handed over', () => {
  for (const second of [2, 4]) {
    const G = forgetGame([608, 584], { evo: true }); assert(G.goal(null).why === 'prompt');
    const a = G.goal(1); assert(a && a.ok && a.next === true && a.moves.join() === '10,608,12,13' && G.state === 'sum', `the first, done: ${JSON.stringify(a)} ${G.log.slice(-8).join(' ')}`);
    assert(G.goal(null).why === 'prompt', 'its screen is still up');
    const b = G.goal(second); assert(b && b.ok && b.moves.join() === (second === 2 ? '10,608,584,13' : '10,608,12,13'), JSON.stringify(b));
  }
});
test('v144 levels: two moves offered at one level (Eevee\'s Bite and Swift at 17) are two picks, not a screen that failed', () => {
  for (const [first, second] of [[1, 2], [4, 1], [1, 4], [4, 4]]) {
    const G = forgetGame([44, 129]), want = [10, 11, 12, 13];
    const a = G.goal(first); if (first < 4) want[first] = 44;
    assert(a && a.ok && a.next === true && G.n === 1 && G.state === 'ask' && a.moves.join() === want.join(), `${first}: done at the next move's question: ${JSON.stringify(a)} ${G.log.join(' ')}`);
    const c = G.goal(null); assert(c && c.ok && c.why === 'prompt' && G.state === 'sum' && G.n === 1, `the Rare Candies go on to its screen: ${JSON.stringify(c)}`);
    const b = G.goal(second); if (second < 4) want[second] = 129;
    assert(b && b.ok && !b.next && G.state === 'pick' && b.moves.join() === want.join(), `then ${second}: ${JSON.stringify(b)} ${G.log.slice(-12).join(' ')}`);
  }
  const G = forgetGame([44]), r = G.goal(4); assert(r.ok && !r.next && G.state === 'pick' && r.moves.join() === '10,11,12,13', 'one move kept out: "Stop trying ...?" isn\'t taken for a second one: ' + JSON.stringify(r));
});
test('v144 levels: the page picks the second move by its place in the list when the game\'s words weren\'t caught', async () => {
  const { run, box } = pageScope(), bite = mid('Bite'), swift = mid('Swift'), eevee = sid('Eevee'), four = M('Covet', 'Growl', 'Headbutt', 'Quick Attack');
  box.__g = []; run(`PLAY = { inGame: true, speed: 3, setSpeed() {}, pilot: g => { __g.push(g); return __g.length; } }; capNow = () => 28; GL.party = [{ pid: 9, s: ${eevee}, lv: 17, hp: 9, nat: 0, mv: ${JSON.stringify(four)} }]; S.roster = [{ key: 'e', pid: 9, s: ${eevee}, lv: 17, box: 'party', mv: [] }];
    GL.setupLvl = { res: { setupBy: { e: { mv: [${four[0]}, ${four[1]}, ${four[2]}, ${bite}] } } }, queue: [], levelled: [], refused: [], failed: [], again: new Set(), used: 0 }; __c = () => GL.candy = Object.assign(GL.candy || { pid: 9, name: 'Eevee', s0: ${eevee}, from: 5, to: 28, moves: true, setup: true }, { paused: 'choose', pausedAt: 0 });`);
  await run('candyChoose(__c())');
  assert(box.__g.length === 0 && run('GL.candy.manual') === true, 'two at once and no words for either: still yours the first time');
  run(`GL.candy = null; __c(); GL.learn = { pid: 9, id: ${bite}, done: null }`); await run('candyChoose(GL.candy)');
  assert(box.__g[0].slot === 3 && run('GL.candy.pick.id') === bite, 'Bite over Quick Attack, by the plan');
  run(`GL.learn = null; GL.party[0].mv = [${four[0]}, ${four[1]}, ${four[2]}, ${bite}]; __c()`); await run('candyChoose(GL.candy)');
  assert(box.__g[1] && box.__g[1].slot === 4 && run('GL.candy.pick.id') === swift, 'then Swift, which the plan doesn\'t have: ' + JSON.stringify(box.__g));
  run(`GL.learn = { pid: 9, id: ${bite}, done: null }; GL.candy.asked.ids = [${bite}]; __c()`); await run('candyChoose(GL.candy)');
  assert(box.__g[2] && box.__g[2].slot === 4 && run('GL.candy.pick.id') === swift, 'also with the strip still on Bite: ' + JSON.stringify(box.__g));
});
test('v144 set-up: a nature changed late gives a new number, and the set-up still knows it: nobody "still in the PC", no "Check your PC now"', async () => {
  let no = 2;   // the menu open at the start: the two natures wait until the end
  const W = world({ newPid: true, natFault: () => no-- > 0, want: w => { w[7].nat = nat('Adamant'); }, fault: s => (s.op === 'relearn' ? { nolearn: 'nolist' } : null) });
  await W.press(); const notes = () => W.run('GL.notes.map(n => [n.html].concat(n.more || n.bits || []).join(" ")).join(" | ")');
  assert(W.G.party.includes(1007) && W.G.party.includes(1000) && W.at(1007).nat === nat('Adamant'), 'both changed at the end: ' + W.G.party);
  for (let i = 0; i < 8; i++) { W.G.t.splice(0).forEach(f => f()); await new Promise(r => setImmediate(r)); }
  const say = JSON.stringify(W.run('GL.notes'));
  assert(!/Still in the PC|Check your PC|a Pokémon/.test(say) && /Out of the PC: [^.]*Gyarados/.test(say) && /Not taught: Charmander’s Scratch/.test(say), say);
  assert(W.G.goals.filter(g => g.steps.some(s => s.op === 'relearn')).length <= 2, 'and what couldn\'t be taught isn\'t tried all over again');
  // changed by hand in the seconds between the set-up's end and its last look
  W.run(`var asked = []; addNote = h => asked.push(h); setupCensusCheck(GL.setupEnded, 0);`); await W.run(`natInGame(S.roster.find(m => m.pid === 101), ${nat('Timid')}, true)`);
  W.run('setupCensusCheck(GL.setupEnded, 2)'); assert(W.run('asked.length') === 0, 'followed too');
  W.G.party.pop(); W.sync(); W.run('setupCensusCheck(GL.setupEnded, 2)'); assert(/Check your PC now/.test(W.run('asked[0]')), 'one really missing is still said');
});
test('v144 levels: "Level up Pokémon?" isn\'t asked for a level the game itself won\'t allow, until you beat someone', () => {
  const { run } = pageScope();
  run(`capNow = () => 28; GL.party = [{ pid: 1, s: 1, lv: 15, hp: 9 }, { pid: 2, s: 4, lv: 15, hp: 9 }]; GL.pc = []; S.roster = [];`);
  assert(run('lvlWho(lvlTop()).party.length') === 2, 'both under your run\'s cap'); run('lvlRefuse(15)');
  assert(run('lvlTop()') === 15 && run('lvlWho(lvlTop()).party.length') === 0, 'the game stops at 15: nobody to ask about');
  run('GL.party[1].lv = 12'); assert(run('lvlWho(lvlTop()).party.length') === 1, 'one under that still can');
  run('S.run.beaten.push(3)'); assert(run('lvlTop()') === 28, 'and after a win it\'s open again');
});
test('v144 ready: a kept move that Hardcore won\'t let it learn again is said as gone for good, not as a step to do; teaching over one says so first', async () => {
  const howl = mid('Howl'), W = world({ want: w => { w[6].mv = M('Tackle', 'Howl', 'Ember', 'Bite'); } });   // Hardcore is what the tests run on
  W.G.mons[6].mv = M('Tackle', 'Howl', 'Ember', 'Bite'); W.sync(); W.run('RES.setupBy.k6.mvFrom = RES.setupBy.k6.mv.slice(); RES.setupBy.k6.teach = []; RES.before.k6.mv = RES.setupBy.k6.mv.slice()');
  await W.press(); assert(W.state().ready, JSON.stringify(W.state()));
  W.at(106).mv = M('Tackle', 'Growl', 'Ember', 'Bite'); W.sync(); const st = W.state();   // another fight's plan taught over it
  assert(!st.ready && st.left.length === 1 && st.left[0].gone && /Mightyena doesn’t have Howl any more, .*The Coach won’t teach it back: it’s on the Hardcore ban list/.test(st.left[0].txt), JSON.stringify(st));
  assert(W.run('setupCan(RES)') === false && W.run('prepOpen(prepItems(RES)).next') === null, 'nothing to press, and nothing asked of you');
  const h = W.run('lineupHTML(RES)'); assert(/As close to the plan as it gets: Mightyena doesn’t have Howl any more/.test(h) && !/Hold: <b>Oran Berry<\/b> <span class="lc-warn">/.test(h), h.slice(-900));
  W.at(106).mv = M('Tackle', 'Howl', 'Ember', 'Bite'); W.sync(); W.run(`RES.setupBy.k6 = Object.assign({}, RES.setupBy.k6, { mvFrom: ${JSON.stringify(M('Tackle', 'Howl', 'Ember', 'Bite'))}, mv: ${JSON.stringify(M('Tackle', 'Crunch', 'Ember', 'Bite'))}, teach: [{ id: ${mid('Growl')}, lv: 1, forget: ${howl} }] }); RES.setupBy.k6.mv[1] = ${mid('Growl')}`);
  assert(/learns <b>Growl<\/b> over Howl \(on the Hardcore ban list, so the Coach won’t teach it back\)/.test(JSON.stringify(W.state().left.map(x => x.txt)).replace(/\\"/g, '"')), 'before it goes: ' + JSON.stringify(W.state().left));
});
test('v144 card: one berry out for all six is said once, and a set-up stopped before its first change counts nothing', () => {
  const { run } = pageScope(), gone = (who, lack, sub) => ({ ok: false, gone: 1, who, lack, sub, short: `${lack} for ${who}${sub ? `, so it gets ${sub}` : ''}` });
  const say = xs => { run.x = 0; return run(`prepOpen(${JSON.stringify(xs)}).short`); };
  const s = 'no Sitrus Berry left', six = ['A', 'B', 'C', 'D', 'E', 'F'];
  assert(say(six.map(n => gone(n, s, 'Oran Berry'))) === 'no Sitrus Berry left for six of them, so they get Oran Berry', say(six.map(n => gone(n, s, 'Oran Berry'))));
  assert(say([gone('A', s, ''), gone('B', s, 'Oran Berry')]) === 'no Sitrus Berry left for A and B', 'different ones instead: only what ran out');
  assert(say([gone('A', s, 'Oran Berry')]) === 'no Sitrus Berry left for A, so it gets Oran Berry', 'one: as before');
  const src = fs.readFileSync(path.join(APP, 'next/signal.js'), 'utf8').match(/const stopLine = .*;/)[0], line = o => new Function('stop', 'esc', src + ' return stopLine;')(o, x => x);
  assert(line({ txt: 'you stopped it', done: 0, of: 0 }) === 'The set-up stopped: you stopped it' && line({ txt: 'x', done: 3, of: 9 }) === 'The set-up stopped: x (3 of 9 changes done)', line({ txt: 'x', done: 0, of: 0 }));
});
test('v144 plan page: a berry that ran out is on its own row with no tick, and there\'s no set-up button with nothing left to press', async () => {
  const sit = item('Sitrus Berry'), juice = item('Berry Juice'), W = world({ want: w => { w[1].it = sit; } }); W.G.bag.set(sit, 1); W.sync(); W.run('RES.heal = null; healFill(RES)');
  assert(/bp-setup/.test(W.run('lineupHTML(RES)')), 'before: the button'); await W.press(); assert(/Your party is set up like this/.test(W.run('lineupHTML(RES)')), 'set up');
  W.at(101).it = 0; W.G.bag.set(sit, 0); W.G.bag.set(juice, 1); W.sync(); W.state();
  assert(/bp-setup/.test(W.run('lineupHTML(RES)')), 'the Berry Juice still to give: the button'); await W.press();
  const h = W.run('lineupHTML(RES)'), row = h.slice(h.indexOf('data-lu="k1"'), h.indexOf('</li>', h.indexOf('data-lu="k1"')));
  assert(/Hold: <b>Berry Juice<\/b> <span class="lc-warn">\(no Sitrus Berry left/.test(row) && !/Berry Juice<\/b> <span class="done">/.test(row), row);
  assert(!/bp-setup/.test(h) && !/set up like this/.test(h) && /As close to the plan as it gets: no Sitrus Berry left/.test(h), h.slice(-900));
  // the coach without tabs says the same, in Look up and on the moment itself
  const bi = D.bosses.findIndex(b => b.id === 414); W.run(`planBoss = () => D.bosses[${bi}]; nxPlanOf = () => ({ res: RES })`);
  const look = W.run('nxIndexHTML()'), M = JSON.parse(W.run(`(() => { const s = { mode: 'boss', fight: D.bosses[${bi}], a: null }, v = nxBossView(s); return JSON.stringify({ M: nxMomentOf(s, v), act: v.act, body: v.body }); })()`));
  assert(/Ready for [^<]+, but no Sitrus Berry left/.test(look) && !/ changes? before/.test(look), look);
  assert(/no Sitrus Berry left/.test(M.M.lines.join(' ')) && !/data-nx="setup"/.test(M.act) && !/all set up/i.test(JSON.stringify(M)), JSON.stringify(M));
});
test('v144 card: a set-up you stopped shows Carry on, not "Plan again" over the half-finished party\'s odds', async () => {
  let on = true; const W = world({ fault: s => (on && s.op === 'relearn' ? 'you' : null) }), bi = D.bosses.findIndex(b => b.id === 414);
  W.run(`planNowFor = planNow = () => RES; planKeyFor = () => 'x'; planKey = () => 'x'; planFits = () => true; planDiffs = () => []; keepPlan = () => {}; S.plans = { x: RES }; planTeam = () => [{ lv: 15 }]; REAL.busy = false; __n = 0; inWorker = async () => { __n++; return { runs: 200, pWin: 0.9, pNoLoss: 0.4 }; };`);
  await W.press(); await W.run(`planReal(${bi})`);
  const act = () => W.run(`nxBossView({ fight: D.bosses[${bi}], a: null }).act`);
  assert(W.run('__n') === 0 && W.run('planStanding(RES).redo') === false && /Carry on setting up/.test(act()) && !/replan/.test(act()), 'half finished: its odds aren\'t worked out: ' + act());
  // odds kept from before (a reload) don't take its place either
  W.run(`RES.real = { sig: realSig(realSpecs(RES), ${bi}), odds: { pWin: 0.9, pNoLoss: 0.4, runs: 200 }, low: true }`);
  assert(W.run('planStanding(RES).redo') === false && /Carry on/.test(act()), 'nor old ones');
  W.run('RES.check = { drop: true, sig: 1, odds: { pWin: 0.5 } }'); assert(/^<button class="btn primary nx-act" data-nx="setup"/.test(act()) && /replan/.test(act()), 'a real drop: both, Carry on first'); W.run('RES.check = null');
  on = false; await W.press(); await W.run(`planReal(${bi})`);
  assert(W.run('__n') === 1 && W.run('planStanding(RES).redo') === true && /replan/.test(act()), 'all done and still lower: then it asks to plan again');
});

// ---------------- (v144) the plan's search looks at its six again once their moves, items and lead are settled ----------------
/** Eight made-up Pokémon against three, with TMs in the bag (the saved boxes hold none): what the page hands the planner. */
function tmBox() {
  const of = (n, lv, key) => { const m = mon(n, lv, {}); return Object.assign(m, { mv: D.learn[m.s].l.filter(x => x[0] <= lv).slice(-4).map(x => x[1]) }, key ? { key } : {}); };
  const box = ['Meowth', 'Poliwhirl', 'Sandslash', 'Golbat', 'Kadabra', 'Machoke', 'Graveler', 'Mankey'].map(n => of(n, 26)), foe = ['Arbok', 'Magnemite', 'Staryu'].map(n => Object.assign(of(n, 32, 'b' + n), { ai: 7, fr: 255 }));
  const tms = [...new Set(box.flatMap(m => D.learn[m.s].t || []))].filter((t, i) => i % 9 === 0).slice(0, 6), pool = [[item('Oran Berry'), 1], [item('Sitrus Berry'), 1], [item('Magnet'), 1]];
  const moves = Object.fromEntries(box.map(m => [m.key, ADV.available(m, 26, tms)]));
  return { box, foe, tms, pool, moves, setup: (six, o) => ADV.planSetup(six, foe, pool, Object.assign({ moves }, o)) };
}
test('v144 plan: with TMs in the bag, what the plan says to do is exactly the six its odds were played with, only from what you own', async () => {
  const B = tmBox(), own = new Set(B.tms); let looked = false;
  for (const seed of [11, 22]) {
    const r = await SIM.planFight(B.box, B.foe, { setup: B.setup, screenRuns: 4, leadRuns: 6, finalRuns: 24, seed, onProgress: (f, t) => { if (/Looking at your six once more/.test(t)) looked = true; } });
    const used = new Map();
    r.lineup.forEach((i, k) => {
      const m = B.box[i], s = r.scored[k], x = r.setup && r.setup[k];
      assert(s.key === m.key, 'in lineup order'); if (s.it) used.set(s.it, (used.get(s.it) || 0) + 1);
      if (!x) { assert(s.mv.join() === m.mv.join() && s.nat === m.nat, m.key + ': no changes, none played'); return; }
      assert(x.key === s.key && x.nat === s.nat && (x.it || null) === (s.it || null) && x.mv.join() === s.mv.join(), `${m.key}: ${JSON.stringify(x)} against ${JSON.stringify(s)}`);
      assert(x.natFrom === m.nat && (x.itFrom || null) === (m.it || null) && x.mvFrom.join() === m.mv.join(), m.key + ': from what it is now');
      for (const id of s.mv) if (!m.mv.includes(id)) { const t = x.teach.find(y => y.id === id); assert(t && (t.tm == null || own.has(t.tm)), `${m.key} learns ${E.mv(id).f}: how, and only a TM you have: ${JSON.stringify(x.teach)}`); }
    });
    for (const [id, n] of used) assert(n <= (new Map(B.pool).get(id) || 0), `${n} of ${E.itemName(id)}`);
    assert(r.lineup.includes([].concat(r.lead)[0]) && new Set(r.lineup).size === 6, 'a lead from its six');
  }
  assert(looked, 'it looked at its six again');
});
test('v144 plan: four moves with one that knocks out its own user are always weighed against the same without it', () => {
  const m = mon('Primeape', 34, { moves: ['Low Kick'] }), foe = ['Gyarados', 'Starmie', 'Kadabra'].map(n => mon(n, 36, {})), ids = M('Low Kick', 'Final Gambit', 'Rock Slide', 'Karate Chop', 'Scratch');
  const x = ADV.planSetup([m], foe, [], { moves: { [m.key]: ids.map(id => ({ id })) }, fresh: true }).info[0], boom = mid('Final Gambit');
  if (x.mv.includes(boom)) assert((x.alts || []).some(a => !a.mv.includes(boom) && a.mv.length >= 3), JSON.stringify(x)); else assert(false, 'the made-up case should pick it: ' + JSON.stringify(x.mv.map(i => E.mv(i).f)));
});
