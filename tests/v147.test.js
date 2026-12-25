// v147: the deeper search is the default behind a quick plan, counted by the battles nobody faints in, with a playoff between
// the teams it finds, and the plan says how sure the pick is. "Can think harder just be the default?" "Nobody faints".
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert, D, E, ADV, SIM, sid, mid, mon } = require('./lib');
const { nextPage } = require('./page');
const APP = path.join(__dirname, '../app'), read = f => fs.readFileSync(path.join(APP, f), 'utf8');
const of = (n, lv, key) => { const m = mon(n, lv, {}); return Object.assign(m, { mv: D.learn[m.s].l.filter(x => x[0] <= lv).slice(-4).map(x => x[1]) }, key ? { key } : {}); };
const foes = (lv, ...n) => n.map(x => Object.assign(of(x, lv, 'b' + x), { ai: 7, fr: 255 }));
const team = (names, lv, more) => Object.assign({ specs: names.map(n => of(n, lv)), lead: 0, six: names.slice().sort().join(), changes: 0 }, more || {});
const GOOD = ['Graveler', 'Sandslash', 'Poliwhirl', 'Machoke', 'Kadabra', 'Golbat'], WEAK = ['Meowth', 'Rattata', 'Pidgey', 'Zubat', 'Oddish', 'Abra'];

// ---------------- the playoff ----------------
test('v147 playoff: a clearly better team takes the plan\'s place, and the pick is clear', async () => {
  const foe = foes(30, 'Arbok', 'Magnemite', 'Staryu'), P = await SIM.playoff([team(WEAK, 24, { own: true }), team(GOOD, 26)], foe, { rounds: [20, 40, 80] });
  assert(P.pick.i === 1 && P.sure === 'clear' && P.odds.pNoLoss > P.ownOdds.pNoLoss && P.vsOwn && P.vsOwn.beats, JSON.stringify([P.pick.i, P.sure, P.odds.pNoLoss, P.ownOdds]));
});
test('v147 playoff: the same team twice is too close to call: the plan you have stays; between new ones, the fewest changes', async () => {
  const foe = foes(34, 'Arbok', 'Magnemite', 'Staryu'), a = team(GOOD, 26, { changes: 5 }), b = team(GOOD, 26, { changes: 1, six: 'other' });
  let P = await SIM.playoff([Object.assign({}, b, { own: true, changes: 9 }), a], foe, { rounds: [20, 40] });
  assert(P.pick.own && P.sure === 'close' && !P.vsOwn, JSON.stringify([P.pick.i, P.sure]));
  P = await SIM.playoff([a, b], foe, { rounds: [20, 40] });
  assert(P.pick.i === 1 && P.sure === 'close', 'one change, not five: ' + P.pick.i);
});
test('v147 playoff: nobody faints first; a lost fight counts as five with a faint', () => {
  const src = read('sim.js'), a = src.indexOf('  const WIN_WORTH ='), f = src.slice(a, src.indexOf('  /** entries: [{', a));
  const [face, W] = new Function('paired', f + '; return [faceOff, WIN_WORTH];')((x, y, n) => { const d = x.slice(0, n).map((v, i) => v - y[i]), m = d.reduce((s, v) => s + v, 0) / n; return { mean: m, se: Math.sqrt(d.reduce((s, v) => s + (v - m) ** 2, 0) / (n - 1) / n), n }; });
  const mk = (win, clean) => { const c = [], v = []; for (let i = 0; i < 1000; i++) { c.push(i % 100 < clean ? 1 : 0); v.push(c[i] + W * (i % 100 < win ? 1 : 0)); } return { c, v }; };
  assert(face(mk(99, 80), mk(99, 60), 1000, 2).beats && face(mk(99, 60), mk(99, 80), 1000, 2).loses, 'more clean fights, the same wins');
  assert(face(mk(93, 55), mk(94, 46), 1000, 2).beats, 'nine points cleaner for one point of wins (seen on a saved fight)');
  const t = face(mk(90, 85), mk(99, 80), 1000, 2); assert(!t.beats && !t.loses, 'five points cleaner for nine points of wins: a trade, so neither: the plan you have stays');
  const g = face(mk(82, 30), mk(75, 38), 1000, 2); assert(!g.beats && !g.loses, 'seven points of wins never take eight points of nobody faints (seen on a saved fight)');
  assert(face(mk(99, 80), mk(90, 79), 1000, 2).beats, 'as clean, and it wins more: better');
});
test('v147 deeper search: its answer is a plan as the page knows them, on battles the searches haven\'t seen, and it can be stopped', async () => {
  const box = ['Meowth', 'Poliwhirl', 'Sandslash', 'Golbat', 'Kadabra', 'Machoke', 'Graveler', 'Mankey'].map(n => of(n, 26)), foe = foes(33, 'Arbok', 'Magnemite', 'Staryu');
  const setup = (six, o) => ADV.planSetup(six, foe, [], o), weak = [0, 1, 3, 4, 5, 7], o = { setup, screenRuns: 2, leadRuns: 4, finalRuns: 16, rounds: [20, 40], searches: 2, seed: 11 };
  let last = 0; const said = [];
  const r = await SIM.planDeep(box, foe, Object.assign({}, o, { keep: { idxs: weak, specs: weak.map(i => box[i]), lead: 0 }, onProgress: (f, t) => { assert(f >= last - 1e-9 && f <= 1, 'forward only'); last = f; said.push(t); } }));
  assert(r.sure && r.sure.teams >= 2 && r.sure.searches === 3 && r.deep && said.some(t => /^Playoff of the best/.test(t)) && last === 1, JSON.stringify(r.sure));
  assert(r.odds.runs >= 20 && r.lineup.length === 6 && r.lineup.includes([].concat(r.lead)[0]) && r.script && r.finalists === undefined, 'a whole plan');
  if (!r.kept) r.lineup.forEach((i, k) => { const s = r.scored[k], x = r.setup && r.setup[k], m = box[i]; assert(s.key === m.key && (x ? x.mv.join() === s.mv.join() && x.nat === s.nat : s.mv.join() === m.mv.join()), m.key + ': what it asks for is what was played'); });
  // nothing clearly ahead of the plan you have (so wide a margin that nothing can be): it stays, and that is a whole answer too
  const k = await SIM.planDeep(box, foe, Object.assign({}, o, { z: 99, keep: { idxs: weak, specs: weak.map(i => box[i]), lead: 0 } }));
  assert(k.kept && k.lineup.join() === weak.join() && k.lead === 0 && k.size === 6 && k.deep && k.script && k.odds.runs >= 20 && k.sure && k.keptVs, JSON.stringify([k.kept, k.lineup, k.sure]));
  let e = null; try { await SIM.planDeep(box, foe, Object.assign({}, o, { stop: () => true })); } catch (x) { e = x; }
  assert(e && e.message === 'stopped', 'stops');
});
test('v147 worker: the deeper search\'s battles go after everyone else\'s, and wait while a battle is on', () => {
  const src = read('worker.js'), line = /const nextJob = .+;/.exec(src)[0], POOL = { hold: false, queue: [{ n: 1, low: true }, { n: 2, low: false }, { n: 3, low: true, noHelper: true }] };
  const next = new Function('POOL', line + ' return nextJob;')(POOL);
  assert(next(() => true) === 1, 'a turn\'s check first'); POOL.queue.splice(1, 1);
  assert(next(() => true) === 0 && next(j => j.noHelper) === 1, 'then its own'); POOL.hold = true;
  assert(next(() => true) === -1, 'none in a battle');
  assert(/kind === 'deep'/.test(src) && /low: true, stop: \(\) => stopped\.has\(id\)/.test(src), 'the worker marks them');
});

test('v147 worker: a plan and its deeper search through the real worker, a battle in between, and a cancel', async () => {
  const lib = require('./lib'), posts = [], box = { console, setTimeout, clearTimeout, setInterval, clearInterval, navigator: { hardwareConcurrency: 1 }, performance, importScripts() {}, calc: null, postMessage: m => posts.push(m),
    fetch: async () => ({ json: async () => JSON.parse(JSON.stringify(lib.D)) }), createEngine: () => lib.E, createSim: () => lib.SIM, createAdvice: () => lib.ADV };
  box.self = box; require('vm').runInContext(read('worker.js'), require('vm').createContext(box), { filename: 'worker.js' });
  const mons = ['Meowth', 'Poliwhirl', 'Sandslash', 'Golbat', 'Kadabra', 'Machoke', 'Mankey'].map(n => of(n, 26)), foe = foes(30, 'Arbok', 'Staryu'), o = { mode: 'hardcore', pool: [], moves: null, screenRuns: 2, leadRuns: 4, finalRuns: 16 };
  const ask = m => { box.onmessage({ data: m }); }, answer = async id => { for (;;) { const a = posts.find(x => x.id === id && (x.result || x.error)); if (a) return a; await new Promise(r => setTimeout(r, 5)); } };
  try {
    ask({ id: 1, kind: 'plan', specs: mons, team: foe, opts: o }); const q = await answer(1); assert(q.result && q.result.lineup.length === 6, JSON.stringify(q).slice(0, 200));
    const r = q.result, keep = { idxs: r.lineup, lead: r.lead, specs: r.scored.map(x => Object.assign({}, mons.find(m => m.key === x.key), x)) }, more = Object.assign({}, o, { keep, rounds: [20, 40], sureRuns: 40, searches: 1 });
    ask({ id: 2, kind: 'deep', specs: mons, team: foe, opts: Object.assign({ z: 99 }, more) }); await new Promise(r => setTimeout(r, 60));
    ask({ hold: true }); const at = posts.length; await new Promise(r => setTimeout(r, 400)); const b = posts.length; await new Promise(r => setTimeout(r, 400));
    assert(posts.length === b && !posts.some(x => x.id === 2 && x.result), 'a battle on: it stands still ' + [at, b, posts.length]);
    ask({ hold: false }); const d = await answer(2);
    assert(d.result && d.result.kept && d.result.lineup.join() === r.lineup.join() && d.result.odds.runs >= 20 && d.result.sure, 'the plan you have stays, as an answer: ' + JSON.stringify(d).slice(0, 300));
    ask({ id: 3, kind: 'deep', specs: mons, team: foe, opts: more }); await new Promise(r => setTimeout(r, 60)); ask({ cancel: 3 }); const c = await answer(3);
    assert(c.error === 'stopped', 'cancelled: ' + JSON.stringify(c).slice(0, 200));
  } finally { lib.SIM.setRunner(null); lib.E.setMode('hardcore'); }
});

// ---------------- the page ----------------
/** A page with a plan for a fight, and a worker that answers when told to. */
function world(clean, more) {
  const { run, box } = nextPage(), bi = D.bosses.findIndex(b => b.id === 414), sent = [];
  box.Worker = function () { this.postMessage = m => sent.push(m); this.terminate = () => {}; };
  const names = ['Charmander', 'Tentacool', 'Patrat', 'Phanpy', 'Morelull', 'Numel', 'Mightyena', 'Gyarados'];
  box.__R = names.map((n, i) => Object.assign(of(n, 15), { key: 'k' + i, pid: 100 + i, box: i < 6 ? 'party' : 'box' }));
  const plan = Object.assign({ lineup: [0, 1, 2, 3, 4, 5], lead: 0, odds: { runs: 300, pWin: 0.97, pNoLoss: clean, expLosses: 0.3, causes: {}, lossBy: {} }, script: { turns: [], faces: {} }, setup: null, scored: box.__R.slice(0, 6).map(m => ({ key: m.key, s: m.s, lv: m.lv, nat: m.nat, ab: m.ab, it: null, mv: m.mv })), close: [], battles: 100, grid: [] }, more || {});
  box.__P = plan;
  run(`S.roster = __R; S.planBoss = ${bi}; __logs = []; runLog = (k, x) => __logs.push([k, x]); keepPlan = () => {}; planWatch = () => {}; tmTipSoon = () => { __tips++; }; __tips = 0; catchSoon = () => {}; prepItems = () => []; healFill = r => r; KEY = planKey();`);
  const wait = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
  const job = kind => sent.filter(m => m.id && (m.kind || 'plan') === kind).pop();
  const answer = async (m, result) => { box.__M = { data: { id: m.id, result } }; run('planWorker.onmessage(__M)'); await wait(); };
  const deepRes = (kept, o) => Object.assign({ lineup: kept ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 6], lead: 0, kept, odds: { runs: 1000, pWin: 0.99, pNoLoss: kept ? clean : 0.9, expLosses: 0.1, causes: {}, lossBy: {} }, keptVs: { n: 1000, kept: { pWin: 0.97, pNoLoss: clean }, d: { mean: 0, se: 0, n: 1000 } }, script: { turns: [], faces: {} }, setup: null, scored: [0, 1, 2, 3, 4, 6].map(i => box.__R[i]).map(m => ({ key: m.key, s: m.s, lv: m.lv, nat: m.nat, ab: m.ab, it: null, mv: m.mv })), close: [], battles: 9000, grid: [], deep: true,
    sure: { state: 'clear', teams: 7, sixes: 3, searches: 4, n: 1000, gap: { mean: 0.06, se: 0.01, n: 1000 }, rival: { lineup: kept ? [0, 1, 2, 3, 4, 6] : [0, 1, 2, 3, 4, 5], odds: { pWin: 0.97, pNoLoss: 0.7 } } } }, o || {});
  const press = async () => { run(`__p = runPlan(KEY, true)`); await wait(); await answer(job('plan'), JSON.parse(JSON.stringify(plan))); };
  return { run, box, bi, sent, wait, job, answer, deepRes, press, tick: () => run('S.deep && deepTick(S.deep)'), text: () => run(`sureText(S.plans[KEY], ${bi})`), btn: () => run(`deepButtons(S.plans[KEY], ${bi})`) };
}
test('v147 page: the quick plan is there at once, the deeper search goes on by itself, and a clearly better team takes its place', async () => {
  const W = world(0.7); assert(!W.sent.length, 'nothing before a press');
  await W.press(); const j = W.job('deep');
  assert(j && j.opts.keep && j.opts.keep.idxs.length === 6 && W.run('!!S.plans[KEY] && !S.planning && !!S.deep'), 'a plan to use, and the search behind it');
  assert(/^Looking for a better team: 0%\. This plan is good to use now\.$/.test(W.text()) && /deepstop/.test(W.btn()) && W.run('__tips') === 0, W.text());
  await W.answer(j, W.deepRes(false));
  assert(W.run('S.deep') === null && W.run('S.plans[KEY].lineup.join()') === '0,1,2,3,4,6' && W.run('__tips') === 1, 'swapped');
  assert(/^Better team found: nobody faints 90% of the time, up from 70%\. Clear pick: the best of 7 teams, 6 points ahead of the next six\.$/.test(W.text()) && W.btn() === '', W.text() + W.btn());
  // done, and still losing some: Think harder is another round, on new dice
  W.run('S.plans[KEY].odds.pNoLoss = 0.8'); assert(/harder/.test(W.btn())); W.run(`planAgain(KEY, 'card', true, true)`); await W.wait();
  const k = W.job('deep'); assert(k !== j && k.opts.round === 1 && (j.opts.round || 0) === 0, 'round ' + k.opts.round);
});
test('v147 page: when nothing beats it the plan stays and says how sure it is', async () => {
  const W = world(0.7); await W.press(); await W.answer(W.job('deep'), W.deepRes(true));
  assert(W.run('S.plans[KEY].lineup.join()') === '0,1,2,3,4,5' && W.run('S.plans[KEY].odds.runs') === 1000 && /^Clear pick: the best of 7 teams, 6 points/.test(W.text()), W.text());
  const V = world(0.7); await V.press(); const r = V.deepRes(true); r.sure.state = 'close'; r.sure.rival.odds.pNoLoss = 0.69; await V.answer(V.job('deep'), r);
  assert(/^Too close to call: Mightyena instead of Numel did about as well \(69% to 70%\)\. Either is fine\.$/.test(V.text()), V.text());
  const T = world(0.38); await T.press(); const x = T.deepRes(true); x.sure.state = 'close'; x.odds.pNoLoss = 0.38; x.odds.pWin = 0.75; x.sure.rival.odds = { pWin: 0.82, pNoLoss: 0.3 }; await T.answer(T.job('deep'), x);
  assert(T.text() === 'Best for nobody faints, 38% of the time. Mightyena instead of Numel wins more often (82% against 75%), but there nobody faints only 30% of the time.', T.text());
  const U = world(0.7); await U.press(); const q = U.deepRes(true); q.sure.state = 'only'; q.sure.rival = null; await U.answer(U.job('deep'), q);
  assert(/all 4 searches came back to these six/.test(U.text()), U.text());
});
test('v147 page: a safe plan isn\'t searched any deeper, nor a double; Think harder isn\'t offered where it can\'t help', async () => {
  const W = world(0.99); await W.press(); assert(!W.job('deep') && W.run('S.deep') == null && W.text() === '' && W.btn() === '' && W.run('__tips') === 1, 'safe');
  const V = world(0.7, { doubles: true, lead: [0, 1] }); await V.press(); assert(!V.job('deep') && /estimate/.test(V.text()) && /harder/.test(V.btn()), V.text());
});
test('v147 page: once you set up for the plan, a better team is an offer you take, never a swap', async () => {
  const W = world(0.7); await W.press(); W.run('S.plans[KEY].begun = 1'); await W.answer(W.job('deep'), W.deepRes(false));
  assert(W.run('S.plans[KEY].lineup.join()') === '0,1,2,3,4,5' && /^A better team turned up: nobody faints 90% of the time, against 70% with this one\.$/.test(W.text()) && /data-pc="better"/.test(W.btn()), W.text());
  const act = W.run(`nxBossView({ fight: D.bosses[${W.bi}], a: null }).act`); assert(/^<button class="btn nx-act primary" data-pc="better"/.test(act), act);
  W.run(`deepTake(${W.bi})`); assert(W.run('S.plans[KEY].lineup.join()') === '0,1,2,3,4,6' && /^Better team found/.test(W.text()), 'taken');
});
test('v147 page: it waits for other battles and set-ups, stops for the fight itself, for another plan and when you say so', async () => {
  let W = world(0.7); await W.press(); W.run('GL.battle = { kind: "wild" }'); W.tick();
  assert(W.sent[W.sent.length - 1].hold === true && /waiting for this battle/.test(W.text()), W.text());
  await W.answer(W.job('deep'), W.deepRes(false)); assert(W.run('S.plans[KEY].lineup.join()') === '0,1,2,3,4,5', 'not in a battle');
  W.run('GL.battle = null; GL.setup = { job: {} }'); W.tick(); assert(W.run('S.plans[KEY].lineup.join()') === '0,1,2,3,4,5', 'not in a set-up');
  W.run('GL.setup = null'); W.tick(); assert(W.run('S.plans[KEY].lineup.join()') === '0,1,2,3,4,6' && W.sent.some(m => m.hold === false), 'then');
  W = world(0.7); await W.press(); W.run(`GL.battle = { kind: "trainer", t: { b: D.bosses[${W.bi}] } }`); W.tick(); await W.wait();
  assert(W.run('S.deep') == null && W.sent.some(m => m.cancel) && W.run('!!S.plans[KEY]') && W.run('__logs.some(x => x[0] === "deepStop" && /fight began/.test(x[1].why))'), 'the fight');
  assert(/data-pc="harder"/.test(W.btn()), 'and can be carried on after');
  W = world(0.7); await W.press(); W.run('deepStop("you")'); await W.wait(); assert(W.run('S.deep') == null && W.run('!!S.plans[KEY]') && W.text() === '', 'you');
  W.run(`planAgain(KEY, 'card', true, true)`); await W.wait(); assert(W.run('!!S.deep && !!S.plans[KEY]') && W.sent.filter(m => m.kind === 'deep').length === 2, 'Think harder goes on with the plan you have');
  const other = D.bosses.findIndex((b, i) => i > W.bi && b.id); W.run(`S.planBoss = ${other}; runPlan(planKey(), true); S.planBoss = ${W.bi}`); await W.wait(); assert(W.run('S.deep') == null, 'another plan');
});
test('v147 page: the words fit what was found: the same six set up another way, and nobody on the bench', async () => {
  const W = world(0.7); await W.press(); const r = W.deepRes(false); Object.assign(r, { lineup: [0, 1, 2, 3, 4, 5], scored: JSON.parse(JSON.stringify(W.box.__P.scored)) }); await W.answer(W.job('deep'), r);
  assert(/^Better set-up for the same six found: nobody faints 90%/.test(W.text()), W.text());
  W.run('S.plans[KEY].up = null; S.plans[KEY].sure.state = "only"; S.plans[KEY].roster.length = 6'); assert(W.text() === '', W.text());
});
