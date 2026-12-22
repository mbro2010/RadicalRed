// Planner benchmark: how long a plan takes, stage by stage, and how good its six really is, on boxes from play logs.
//
//   node tools/plan_bench.js make <logs> <boxes.json> --runs 15,17 --fights "Erika,Lt. Surge,Edmond"
//   node tools/plan_bench.js run <boxes.json> [--app other/app] [--lanes 4] [--only Erika] [--seed 11] [--opts '{"passes":1}'] [--out results.jsonl]
//
// make: each box is every Pokémon of that run seen in a battle log before the fight, as last seen, at the fight's cap,
// less the ones that had fainted. What the logs don't have isn't in it: Pokémon never used, items never held, TMs never
// taught (so a box here is smaller than the real one). The boss is the one in the log. Boxes hold play data: keep them,
// like the logs, outside this public repository.
// run: the page's own settings (worker.js: 4 lanes, screenRuns 12, leadRuns 24, finalRuns 300, again 0.75), then the
// plan's six on 600 battles with dice it never saw (seed 5000). --app: another build's app folder, to compare two.
const fs = require('fs'), path = require('path'), os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

function engine(app) {
  const C = require('@smogon/calc'), D = require(path.join(app, 'rrdata.json'));
  const E = require(path.join(app, 'engine.js'))(C, D), SIM = require(path.join(app, 'sim.js'))(E), ADV = require(path.join(app, 'advice.js'))(E, SIM);
  return { D, E, SIM, ADV };
}

if (!isMainThread && workerData && workerData.planBench) {
  const { E, SIM } = engine(workerData.app);
  parentPort.on('message', m => {
    try { E.setMode(m.mode, false); parentPort.postMessage({ id: m.id, r: SIM.runJob(m.job) }); }
    catch (e) { parentPort.postMessage({ id: m.id, err: String((e && e.message) || e) }); }
  });
}

/** Helper threads for the simulator, as the page's worker has them. */
function helpers(app, n, mode) {
  const ws = [], idle = [], queue = [], wait = new Map(); let id = 0;
  const pump = () => { while (queue.length && idle.length) idle.pop().postMessage(queue.shift()); };
  for (let i = 0; i < n; i++) {
    const w = new Worker(__filename, { workerData: { planBench: true, app } }); ws.push(w); idle.push(w);
    w.on('message', m => { const p = wait.get(m.id); wait.delete(m.id); idle.push(w); if (m.err) p[1](new Error(m.err)); else p[0](m.r); pump(); });
  }
  return { lanes: () => n, run: job => new Promise((a, b) => { wait.set(++id, [a, b]); queue.push({ id, job, mode: mode() }); pump(); }), close: () => ws.forEach(w => w.terminate()) };
}

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** The boxes for some fights of some runs (see the top). */
function makeBoxes(fights, want, X) {
  const { D, E, ADV } = X;
  const by = (list, f) => { const m = new Map(); list.forEach((x, i) => { if (x) for (const n of f(x)) if (n && !m.has(norm(n))) m.set(norm(n), x.i != null ? x.i : i); }); return n => m.get(norm(n)); };
  const sp = by(D.species, x => [x.n]), mv = by(D.moves, x => [x.f, x.n]), nat = by(D.natures, x => [x.n]);
  const items = new Map(Object.keys(D.items).map(k => [norm((D.items[k] || {}).n), +k]));
  const strip = n => String(n || '').replace(/ \(.*\)$/, '');
  const spec = (m, key) => ({ key, label: m.name, s: sp(m.sp), lv: m.lv, nat: nat(m.nat) || 0, ab: m.ab, it: m.it ? items.get(norm(m.it)) || null : null, mv: (m.mv || []).map(mv).filter(x => x != null), iv: m.iv, ev: m.ev, exact: m.exact });
  const from = new Map();
  D.species.forEach(x => { if (x) for (const w of E.evoWays(x.i) || []) if (!from.has(w.to)) from.set(w.to, x.i); });
  const family = s => { for (let k = 0; from.has(s) && k < 5; k++) s = from.get(s); return s; };
  const out = [];
  for (const f of fights) {
    if (!want.runs.includes(f.run) || !want.fights.includes(f.fight) || f.trial) continue;
    if (out.some(b => b.run === f.run && b.fight === f.fight && b.bi === f.bi)) continue;
    E.setMode(f.mode === 'normal' ? 'normal' : 'hardcore', false);
    // one Pokémon is its family and IVs, which stay as it levels and evolves (IVs alone aren't enough: a run can have all 31s)
    const box = new Map(), dead = new Set(), idOf = m => family(sp(m.sp)) + '|' + (m.iv || []).join('.');
    for (const d of fights) {
      if (d.run !== f.run || d.started > f.started) continue;
      for (const m of d.you || []) if (m.iv) box.set(idOf(m), m);
      if (d.started < f.started && !d.trial) for (const x of d.faints || []) { const m = (d.you || []).find(y => strip(y.name) === strip(x.name)); if (m) dead.add(idOf(m)); }
    }
    const mons = [...box].filter(([k, m]) => !dead.has(k) && sp(m.sp) != null && m.lv <= f.cap).map(([, m], i) => Object.assign(spec(m, 'm' + i), { lv: f.cap }));
    const tms = new Set(), pool = new Map();
    for (const m of mons) {
      const L = D.learn[m.s] || { l: [], t: [] }, lvl = new Set((L.l || []).map(x => x[1]));
      for (const t of L.t || []) if (m.mv.includes(D.tms[t]) && !lvl.has(D.tms[t])) tms.add(t);
      if (m.it != null && (D.items[m.it] || {}).c) pool.set(m.it, (pool.get(m.it) || 0) + 1);
    }
    const moves = {}; for (const m of mons) moves[m.key] = ADV.available(m, f.cap, [...tms]);
    const boss = (f.foe || []).map((m, i) => Object.assign(spec(m, 'b' + i), { ai: f.ai != null ? f.ai : 7, fieldWx: f.wx || null, fr: 255 }));
    if (mons.length < 6 || boss.some(b => b.s == null)) continue;
    out.push({ run: f.run, fight: f.fight, bi: f.bi, mode: f.mode, doubles: !!f.doubles, cap: f.cap, specs: mons, team: boss, pool: [...pool], moves });
  }
  return out;
}

async function bench(b, X, pool, o) {
  X.E.setMode(b.mode === 'normal' ? 'normal' : 'hardcore', false);
  X.SIM.setRunner(pool);
  const stages = {}; let phase = 'start', at = performance.now(); const t0 = at;
  const mark = p => { const now = performance.now(); stages[phase] = (stages[phase] || 0) + now - at; phase = p; at = now; };
  const setup = async (six, more) => X.ADV.planSetup(six, b.team, b.pool, Object.assign({ moves: b.moves, doubles: b.doubles }, more));
  const res = await X.SIM.planFightTwice(b.specs, b.team, { screenRuns: 12, leadRuns: 24, finalRuns: 300, again: 0.75, seed: o.seed || 11, doubles: b.doubles, setup, ...(o.opts || {}),
    onProgress: (f, t) => { const p = String(t).split(':').slice(0, -1).join(':') || String(t); if (p !== phase) mark(p); } });
  mark('');
  const s = (performance.now() - t0) / 1000, six = res.scored || res.lineup.map(i => b.specs[i]);
  const lead = Array.isArray(res.lead) ? res.lead.map(l => res.lineup.indexOf(l)) : res.lineup.indexOf(res.lead);
  const held = await X.SIM.simulateAsync(six, b.team, { runs: 600, seed: 5000, lead, doubles: b.doubles });
  const r3 = x => Math.round(1000 * x) / 1000;
  return { run: b.run, fight: b.fight, bi: b.bi, box: b.specs.length, s: Math.round(10 * s) / 10, battles: res.battles, said: [r3(res.odds.pWin), r3(res.odds.pNoLoss)], held: [r3(held.pWin), r3(held.pNoLoss), r3(held.expLosses)],
    six: res.lineup.map(i => b.specs[i].label), lead: [].concat(res.lead).map(i => b.specs[i].label), stages: Object.fromEntries(Object.entries(stages).filter(x => x[1] >= 100).map(([k, v]) => [k, Math.round(v / 100) / 10])) };
}

module.exports = { makeBoxes, bench, engine, helpers };

if (isMainThread && require.main === module) (async () => {
  const args = process.argv.slice(2), opt = {}, pos = [];
  while (args.length) { const a = args.shift(); if (a.startsWith('--')) opt[a.slice(2)] = args.shift(); else pos.push(a); }
  const here = path.join(__dirname, '../app');
  if (pos[0] === 'make' && pos.length === 3 && opt.runs && opt.fights) {
    const d = require('./scorecard.js').load([pos[1]]);
    const B = makeBoxes(d.fights, { runs: opt.runs.split(',').map(Number), fights: opt.fights.split(',').map(s => s.trim()) }, engine(here));
    fs.writeFileSync(pos[2], JSON.stringify(B));
    for (const b of B) console.log(`run ${b.run} ${b.fight}${b.doubles ? ' (double)' : ''}: ${b.specs.length} in the box, cap ${b.cap}, ${b.pool.length} items`);
  } else if (pos[0] === 'run' && pos[1]) {
    const B = JSON.parse(fs.readFileSync(pos[1], 'utf8')).filter(b => !opt.only || opt.only.split(',').includes(b.fight));
    const app = opt.app ? path.resolve(opt.app) : here, X = engine(app); let mode = 'hardcore';
    const n = +(opt.lanes || 4); if (n > os.cpus().length) console.log(`only ${os.cpus().length} cores for ${n} lanes: the times will read high`);
    const pool = helpers(app, n, () => mode), all = [];
    for (const b of B) { mode = b.mode === 'normal' ? 'normal' : 'hardcore'; const r = await bench(b, X, pool, { seed: +(opt.seed || 11), opts: opt.opts ? JSON.parse(opt.opts) : null }); all.push(r); console.log(JSON.stringify(r)); if (opt.out) fs.appendFileSync(opt.out, JSON.stringify(r) + '\n'); }
    pool.close();
    const t = all.map(x => x.s).sort((a, b) => a - b); if (t.length) console.log(`${t.length} plans: median ${t[t.length >> 1]} s, longest ${t[t.length - 1]} s, ${Math.round(t.reduce((a, b) => a + b, 0))} s in all`);
  } else { console.log('usage: node tools/plan_bench.js make <logs> <boxes.json> --runs 15,17 --fights "Erika,Morty" | run <boxes.json> [--app dir] [--lanes 4] [--only Erika] [--out results.jsonl]'); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
