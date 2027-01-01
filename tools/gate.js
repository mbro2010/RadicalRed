// The gate: a new version against the live one, on saved cases, boss boxes and logged turns, before it's published.
//
//   node tools/gate.js make <logs> <set> [--boxes boxes.json] [--turns 160]      picks the turns (and adds boxes) for a set
//   node tools/gate.js run [set] --live <app folder> [--new <app folder>] [--parts cases,turns,plans] [--held] [--lanes 4]
//                      [--tries 4] [--only text] [--quick] [--out report.json]
//
// A set is a folder: cases.json (odd picks that were found, each with what counts as right), turns.json (positions from
// battle logs), plans.json (boxes, as tools/plan_bench.js makes them). They are play data, so a set, its results and its
// cache stay OUTSIDE this public repository (the tool refuses a folder inside it). tests/gate.test.js has a made-up set.
// No set named: the private run-data repository's, cloned next to this one (or RR_DATA).
// The live version is another copy of app/: git archive <commit> app | tar -x -C <folder>.
//
// What blocks (exit code 1):
//   cases   one marked "fixed" fails, or one that passes on the live version fails on the new one. "known" ones that fail
//           on both are listed and don't block
//   turns   where the two pick differently, both picks are played out on the same dice; a loss beyond the noise is played
//           again with more tries and battles, on both versions' simulators, and blocks when it's a loss on both
//   plans   both plans are played on dice neither saw; a loss gets more tries, then the new simulator, before it counts
//   time    planning more than 1.3 times as long, measured in the same run
// Doubles are shown, not blocking: the simulator's own doubles odds run high, so it can't judge them yet.
// A quarter of the turns and boxes are held back (--held runs those alone): look at them once, at the end.
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), crypto = require('crypto');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const { engine, helpers } = require('./plan_bench.js');

const MEASURE = 1;   // counts up when what is measured here changes: results kept from before are then left out
const REPO = path.resolve(__dirname, '..');
// where the player's own set is: the private run-data repository, cloned next to this one (RR_DATA names another place)
const HOME_SET = path.join(process.env.RR_DATA || path.join(REPO, '../radicalred-run-data'), 'set');
const hash = s => crypto.createHash('sha1').update(s).digest('hex');
const mean = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const seOf = v => { if (v.length < 2) return 0; const m = mean(v); return Math.sqrt(v.reduce((a, x) => a + (x - m) * (x - m), 0) / (v.length - 1) / v.length); };
const pc = x => (100 * x).toFixed(1);

// ---- positions: a turn of a battle, in a form any version can set up ----
// Kept: both teams as specs, and what has changed since the start. Each version builds the battle itself and gets the
// changes on top, HP as a share of the maximum, so a version that works out a stat differently still reads it.
const OWN = new Set(['spec', 'moves', 'name', 'key', 'side', 'idx', 'maxHp', 'hp', 'habit']);
function snapshot(st, meta) {
  const side = sd => {
    const extra = {}; for (const k of Object.keys(st[sd])) if (!['team', 'slots', 'active'].includes(k)) extra[k] = st[sd][k];
    return { slots: st[sd].slots, extra, team: st[sd].team.map(m => { const o = { pct: m.fainted ? 0 : m.hp / m.maxHp }; for (const k of Object.keys(m)) if (!OWN.has(k) && typeof m[k] !== 'function') o[k] = m[k]; return o; }) };
  };
  const top = {}; for (const k of Object.keys(st)) if (!['p', 'a', 'log', 'events', 'opts', 'policies', 'size'].includes(k) && typeof st[k] !== 'function') top[k] = st[k];
  return JSON.parse(JSON.stringify(Object.assign({}, meta, { you: st.p.team.map(m => m.spec), foe: st.a.team.map(m => m.spec), snap: { top, p: side('p'), a: side('a') } })));
}
function restore(pos, X) {
  const { SIM, E } = X, clean = s => { const o = Object.assign({}, s); for (const k of ['hpPct', 'boosts', 'entry', 'firstTurn', 'status']) delete o[k]; return o; };
  E.setMode(pos.mode === 'hardcore' ? 'hardcore' : 'normal', false);
  const st = SIM.newBattle(pos.you.map(clean), pos.foe.map(clean), { lead: pos.snap.p.slots[0] });
  Object.assign(st, JSON.parse(JSON.stringify(pos.snap.top)));
  for (const sd of ['p', 'a']) {
    const s = JSON.parse(JSON.stringify(pos.snap[sd]));
    Object.assign(st[sd], s.extra);
    st[sd].team.forEach((m, i) => { const { pct, ...rest } = s.team[i]; Object.assign(m, rest); m.hp = rest.fainted ? 0 : Math.max(1, Math.round(pct * m.maxHp)); });
    st[sd].slots.forEach((_, k) => { st[sd].slots[k] = s.slots[k]; });
  }
  // what the foe did against the calls so far: each version makes its own habits of it (as live.js does)
  if (pos.checks) for (const m of st.a.team) m.habit = SIM.habitFrom ? SIM.habitFrom(pos.checks, m.name, m.moves) : null;
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  return st;
}
const bare = (st, X) => { const s = X.SIM.cloneState(st); s.policies = null; return s; };
/** Every action open to you: each move with PP known to the battle, each switch. */
function actionsOf(st, X) {
  const me = st.p.team[st.p.slots[0]], out = [];
  for (const id of me.moves) out.push({ type: 'move', id, z: false });
  if (!me.trappedBy && !me.bound) st.p.team.forEach((m, i) => { if (!m.fainted && !st.p.slots.includes(i)) out.push({ type: 'switch', to: i }); });
  return out.map(a => tag(a, st, X));
}
const tag = (a, st, X) => Object.assign(a, { key: a.type === 'switch' ? 's:' + a.to : (a.z ? 'z:' : 'm:') + a.id, label: a.type === 'switch' ? 'Switch to ' + st.p.team[a.to].name : 'Use ' + (a.z ? 'Z-' : '') + X.E.mv(a.id).f });

/** What the card would say, once per try: the planner's options, the check's candidates, the check with that try's dice. */
function picks(pos, X, rounds, tries) {
  const out = [];
  for (const k of tries) {
    const st = restore(pos, X), ev = st.policies.p.evaluate(st, 'p'), c = X.SIM.candidateActions(st, 'p', { options: ev, sure: true });
    let a = c.length < 2 ? c[0] || ev[0] : X.SIM.checkActionsSync(bare(st, X), c, { rounds, zPick: 1.5, seed: 101 + st.turn + 997 * k }).pick;
    a = a.type === 'switch' ? { type: 'switch', to: a.to } : { type: 'move', id: a.id, z: !!a.z };
    out.push(Object.assign(tag(a, st, X), { looked: c.map(x => x.label) }));
  }
  return out;
}
/** Some actions played out n times each on the same dice: [{ key, label, clean, win, u, vs }] (vs: against the best). */
function played(pos, X, acts, n, seed) {
  const st = restore(pos, X), c = acts.map(a => Object.assign({}, a));
  if (c.length === 1) c.push(Object.assign({}, c[0], { key: c[0].key + '#' }));
  const r = X.SIM.checkActionsSync(bare(st, X), c, { rounds: [n, 0], z: 1e9, seed: seed || 40009 });
  return r.list.map(x => ({ key: x.key, label: x.label, clean: x.pNoLoss, win: x.pWin, u: x.u, vs: x.vs }));
}

const ENG = new Map();
const eng = app => { if (!ENG.has(app)) ENG.set(app, engine(app)); return ENG.get(app); };
/** The page's own settings, read from the version itself. */
function settings(app) {
  const read = f => { try { return fs.readFileSync(path.join(app, f), 'utf8'); } catch (e) { return ''; } };
  const live = read('coach/live.js'), w = read('worker.js'), num = (k, d) => { const m = new RegExp(k + ':\\s*(\\d+(?:\\.\\d+)?)').exec(w); return m ? +m[1] : d; };
  const m = /CHECK_ROUNDS = \[([\d, ]+)\]/.exec(live);
  return { rounds: m ? m[1].split(',').map(Number) : [8, 8, 16, 32], plan: { screenRuns: num('screenRuns', 12), leadRuns: num('leadRuns', 24), finalRuns: num('finalRuns', 300), again: 0.75 } };
}
const JOBS = {
  picks: j => picks(j.pos, eng(j.app), j.rounds, j.tries),
  played: j => played(j.pos, eng(j.app), j.acts, j.n, j.seed),
  table: j => { const X = eng(j.app); return played(j.pos, X, actionsOf(restore(j.pos, X), X), j.n, j.seed); },
};
if (!isMainThread && workerData && workerData.gate) parentPort.on('message', m => { try { parentPort.postMessage({ id: m.id, r: JOBS[m.job.kind](m.job) }); } catch (e) { parentPort.postMessage({ id: m.id, err: String((e && e.stack) || e) }); } });
function crew(n) {
  const ws = [], idle = [], queue = [], wait = new Map(); let id = 0;
  const pump = () => { while (queue.length && idle.length) idle.pop().postMessage(queue.shift()); };
  for (let i = 0; i < n; i++) { const w = new Worker(__filename, { workerData: { gate: true } }); ws.push(w); idle.push(w); w.on('message', m => { const p = wait.get(m.id); wait.delete(m.id); idle.push(w); if (m.err) p[1](new Error(m.err)); else p[0](m.r); pump(); }); }
  return { run: job => new Promise((a, b) => { wait.set(++id, [a, b]); queue.push({ id, job }); pump(); }), close: () => ws.forEach(w => w.terminate()) };
}

// ---- making a set from logs ----
/** The positions of a log's singles turns, replayed as app/replay.js does (each turn starts from what really happened). */
function positionsOf(doc0, X) {
  // One that fainted, flinched or slept before it could act has no action in the log, and the replay stops there: most
  // fights ended after a turn or two, so only their first turns were ever graded. It gets Splash (nothing happens); the
  // turn's end is set from the log either way.
  const idle = (l, st) => (l && l.length ? l : [`${((st || [])[0] || {}).n || '?'}: Splash`]);
  // The phone's log writes stat stages at each turn's start ("-1 Atk, +2 Spe"), the replay reads them at a turn's end
  // ("atk-1 spe+2"): without this every logged Intimidate was lost, and an Octillery at -1 Attack hit half as hard again.
  const STAGE = { atk: 'atk', def: 'def', spatk: 'spa', spa: 'spa', spdef: 'spd', spd: 'spd', speed: 'spe', spe: 'spe', acc: 'acc', accuracy: 'acc', eva: 'eva', evasion: 'eva' };
  const stages = l => (l || []).map(m => String((m && m.b) || '').split(',').map(x => { const q = /^\s*([+-]\d+)\s+(.+?)\s*$/.exec(x), k = q && STAGE[q[2].toLowerCase().replace(/[^a-z]/g, '')]; return k ? k + q[1] : ''; }).filter(Boolean).join(' '));
  const T0 = doc0.turns || [], next = i => (T0[i + 1] || {}).start;
  const doc = Object.assign({}, doc0, { turns: T0.map((t, i) => Object.assign({}, t, { you: idle(t.you, (t.start || {}).p), foe: idle(t.foe, (t.start || {}).a) }, !t.boosts && next(i) ? { boosts: { p: stages(next(i).p), a: stages(next(i).a) } } : {})) });
  const starts = new Map(doc.turns.map(t => [t.t, t.start])), out = [], SIM = Object.assign({}, X.SIM); let last = -1;
  SIM.bossPolicy = (...a) => { const b = X.SIM.bossPolicy(...a), o = Object.assign({}, b); o.choose = (st, sd, ...r) => {
    if (st.turn !== last) { last = st.turn; out.push(snapshot(st, { mode: doc.mode === 'normal' ? 'normal' : 'hardcore', checks: (doc.checks || []).filter(c => c.t <= st.turn).map(c => ({ mon: c.mon, predicted: c.predicted, actual: c.actual, ok: !!c.ok })) })); }
    return b.choose(st, sd, ...r); }; return o; };
  X.E.setMode(doc.mode === 'normal' ? 'normal' : 'hardcore', false);
  const r = require(path.join(REPO, 'app/replay.js'))(X.E, SIM).check(doc, { samples: 1 });
  // only positions that stand as the log has them: who is out, and their HP
  const fits = p => { const s = starts.get(p.snap.top.turn + 1); if (!s) return true;
    return ['p', 'a'].every(sd => { const l = (s[sd] || [])[0]; if (!l) return true; const k = p.snap[sd].slots[0], m = p.snap[sd].team[k], sp = (sd === 'p' ? p.you : p.foe)[k];
      return X.E.sameMon(l.n, sp.label) && (l.hp == null || Math.abs(100 * m.pct - l.hp) <= 3); }); };
  return { list: out.filter(fits), all: out.length, why: r.why };
}
/** Up to `want` turns from boss fights, a few a fight, the same ones each time; a quarter held back, whole fights at a time. */
function pickTurns(fights, X, want, perFight) {
  const all = [];
  for (const d of fights) {
    if (d.doubles || d.trial || d.route || !(d.turns || []).length) continue;
    const id = `${d.run}|${d.fight}|${d.started}`; let list = [];
    try { list = positionsOf(d, X).list; } catch (e) { continue; }
    list = list.filter(p => { try { const st = restore(p, X); return !st.over && X.SIM.candidateActions(st, 'p', { options: st.policies.p.evaluate(st, 'p'), sure: true }).length > 1; } catch (e) { return false; } });
    list.map(p => ({ p, h: hash(id + '|' + p.snap.top.turn) })).sort((a, b) => (a.h < b.h ? -1 : 1)).slice(0, perFight || 3)
      .forEach(({ p, h }) => all.push({ h, id: `run ${d.run} ${d.fight} turn ${p.snap.top.turn + 1}`, held: parseInt(hash(id).slice(0, 4), 16) % 4 === 0, pos: p }));
  }
  return all.sort((a, b) => (a.h < b.h ? -1 : 1)).slice(0, want).map(({ h, ...x }) => x);
}

// ---- the page's own scripts, for cases about what it says ----
function page(app) {
  const X = eng(app), files = [...fs.readFileSync(path.join(app, 'index.html'), 'utf8').matchAll(/<script src="((?:coach|next)\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0, document: any, navigator: any, location: any,
    localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}), getComputedStyle: any, performance: any, history: any, screen: any,
    innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any, addEventListener: () => {}, removeEventListener: () => {} };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files.filter(f => f !== 'coach/runs.js').concat(files.filter(f => f === 'coach/runs.js'))) vm.runInContext(fs.readFileSync(path.join(app, f), 'utf8'), ctx, { filename: f });
  // its own copy of the data: the page changes it as it loads
  box.__D = JSON.parse(fs.readFileSync(path.join(app, 'rrdata.json'), 'utf8')); box.__E = X.E; box.__ADV = X.ADV;
  const run = src => vm.runInContext(src, ctx);
  run('D = __D; E = __E; ADV = __ADV; store.ready = true; paintSoon = () => {}; runLog = () => {}; S.example = false; S.run = newRun(1);');
  return run;
}
const PAGES = new Map(), pageOf = app => { if (!PAGES.has(app)) PAGES.set(app, page(app)); return PAGES.get(app); };

// ---- cases ----
/** Which team the page says a trainer's party is ('hardcore', 'normal' or null), for every boss with one team or two. */
function caseMode(app) {
  const r = pageOf(app)(`(() => { fixBossData(D); const wrong = [], two = []; const key = l => l.map(m => m.s).sort((x, y) => x - y).join();
    for (const b of D.bosses) { const np = b.np && b.np.length ? b.np : null;
      if (!np) { if (modeOfParty({ party: b.party, np: b.np }, b.party) != null) wrong.push(b.n); continue; }
      if (key(np) === key(b.party)) continue;
      if (modeOfParty(b, b.party) !== 'hardcore' || modeOfParty(b, np) !== 'normal') two.push(b.n); }
    return JSON.stringify({ wrong, two }); })()`), x = JSON.parse(r);
  return { ok: !x.wrong.length && !x.two.length, says: x.wrong.length ? `one team on file, read as a difficulty: ${x.wrong.slice(0, 4).join(', ')}` : x.two.length ? `can't tell its two teams apart: ${x.two.slice(0, 4).join(', ')}` : 'no false question; bosses with two teams are told apart' };
}
/** The boss card for a plan that wins but may lose someone: the chance nobody faints has to be on its first two lines. */
function caseCard(app, c) {
  const run = pageOf(app); run(`(() => { const no = () => [], res = { odds: { pWin: ${c.win}, pNoLoss: ${c.clean} } };
    const set = { nxPlanOf: () => ({ res }), oddsNow: () => res.odds, planStanding: () => ({}), prepItems: no, planOrder: no, nxHurt: no, gameTop: () => 15, setupSteps: no, setupInGame: () => false, nxIco: () => '', icon: () => '', planWhyText: () => '', planEvenText: () => '' };
    globalThis.__set = set; E = Object.assign({}, __E, { bossTeam: () => [] });
    return 1; })()`);
  for (const k of ['nxPlanOf', 'oddsNow', 'planStanding', 'prepItems', 'planOrder', 'nxHurt', 'gameTop', 'setupSteps', 'setupInGame', 'nxIco', 'icon', 'planWhyText', 'planEvenText']) try { run(`${k} = __set.${k}`); } catch (e) { /* a constant: it stays */ }
  const txt = run(`(() => {
    const v = nxBossView({ fight: Object.assign({}, D.bosses[0]) }); E = __E; return v.big + ' | ' + v.sub; })()`).replace(/<[^>]+>/g, '');
  const want = [c.clean, 1 - c.clean].map(x => Math.round(100 * x) + '%');
  return { ok: want.some(w => txt.includes(w)), says: txt };
}
function caseLearn(app, c) {
  const { ADV, E } = eng(app); E.setMode(c.mode === 'hardcore' ? 'hardcore' : 'normal', false);
  const r = ADV.learnAdvice(c.spec, c.move, c.from, c.opts || {}), forget = r.learn && r.forget != null ? r.forget : null;
  return { ok: c.want === 'skip' ? !r.learn : !(c.keep || []).includes(forget), says: r.line };
}
async function caseTurn(app, c, o) {
  const got = (await Promise.all(Array.from({ length: c.tries || 12 }, (_, k) => o.crew.run({ kind: 'picks', app, pos: c.pos, rounds: settings(app).rounds, tries: [k] })))).flat();
  const table = await o.table(c), at = new Map(table.map(x => [x.key, x])), metric = c.by === 'win' ? 'win' : 'clean', best = table.reduce((a, b) => (b[metric] > a[metric] ? b : a));
  const count = {}; for (const g of got) count[g.label] = (count[g.label] || 0) + 1;
  const lost = mean(got.map(g => best[metric] - (at.has(g.key) ? at.get(g.key)[metric] : 0))), never = (c.never || []).filter(n => count[n]);
  return { ok: lost <= (c.within != null ? c.within : 0.05) && !never.length, lost, says: `${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}; ${pc(lost)} points behind the best (${best.label}, ${pc(best[metric])}%)${never.length ? `; never wanted: ${never.join(', ')}` : ''}` };
}

// ---- plans ----
const sameSet = (a, b) => a.slice().sort().join() === b.slice().sort().join();
async function plan(app, judge, b, seed, o) {
  const X = eng(app), J = eng(judge), mode = b.mode === 'hardcore' ? 'hardcore' : 'normal';
  X.E.setMode(mode, false); J.E.setMode(mode, false);
  const pool = helpers(app, o.lanes, () => mode); let r, s;
  try {
    X.SIM.setRunner(pool);
    const setup = async (six, more) => X.ADV.planSetup(six, b.team, b.pool, Object.assign({ moves: b.moves, doubles: !!b.doubles }, more)), t0 = performance.now();
    r = await X.SIM.planFightTwice(b.specs, b.team, Object.assign({}, settings(app).plan, { seed, doubles: !!b.doubles, setup }));
    s = (performance.now() - t0) / 1000;
  } finally { X.SIM.setRunner(null); pool.close(); }
  // the six as the plan sets them up (versions before `scored` say it in setup)
  const by = r.setupBy || {}, info = new Map((r.setup || []).map(x => [x.key, x]));
  const was = k => b.specs.find(x => x.key === k), six = (r.scored || r.lineup.map(i => { const x = by[b.specs[i].key] || info.get(b.specs[i].key); return x ? Object.assign({}, b.specs[i], { nat: x.nat, it: x.it, mv: x.mv }) : b.specs[i]; })).map(x => Object.assign({}, x, { label: was(x.key).label }));
  const at = l => r.lineup.indexOf(l), lead = Array.isArray(r.lead) ? (b.doubles ? r.lead.map(at) : at(r.lead[0])) : at(r.lead);
  const jp = helpers(judge, o.lanes, () => mode); let out;
  try {
    J.SIM.setRunner(jp);
    const play = t => J.SIM.simulateAsync(t, b.team, { runs: o.battles, seed: 91001, lead, doubles: !!b.doubles }), h = await play(six);
    const changes = [];
    six.forEach((sp, k) => { const w = was(sp.key), name = w.label;
      if (sp.nat !== w.nat) changes.push({ k, name, what: 'nature', undo: { nat: w.nat } });
      if ((sp.it || null) !== (w.it || null)) changes.push({ k, name, what: 'item', undo: { it: w.it || null }, optional: !w.it });
      if (!sameSet(sp.mv, w.mv)) changes.push({ k, name, what: 'moves', undo: { mv: w.mv } }); });
    if (o.needless) for (const c of changes) { const t = six.slice(); t[c.k] = Object.assign({}, t[c.k], c.undo); const d = J.SIM.paired(h.u, (await play(t)).u); c.buys = d.mean; c.needless = !c.optional && d.mean <= Math.max(0.002, d.se); }
    out = { seed, s, clean: h.pNoLoss, win: h.pWin, said: r.odds.pNoLoss, lead: [].concat(lead).map(i => six[i].label).join(' + '), changes: changes.length, needless: changes.filter(c => c.needless).map(c => `${c.name}'s ${c.what}`) };
  } finally { J.SIM.setRunner(null); jp.close(); }
  return out;
}
async function casePlan(app, c, o) {
  const P = []; for (const seed of c.seeds || [11, 22, 33]) P.push(await o.plan(app, c.box, seed, Object.assign({ needless: !!c.noNeedless }, c.judge === 'new' ? { judge: o.now } : {})));   // judge: 'new' where the live version's own battles are what was wrong
  const low = Math.min(...P.map(x => x.clean)), avg = mean(P.map(x => x.clean)), nn = P.flatMap(x => x.needless || []);
  const ok = (c.minClean == null || low >= c.minClean) && (c.avgClean == null || avg >= c.avgClean) && (!c.noNeedless || !nn.length);
  return { ok, says: `nobody faints ${P.map(x => pc(x.clean)).join(', ')}%${c.judge === 'new' ? `, won ${P.map(x => pc(x.win)).join(', ')}% (on the new version's battles; leads ${P.map(x => x.lead).join(', ')})` : ''}; changes ${P.map(x => x.changes).join(', ')}${c.noNeedless ? `; buy nothing: ${nn.length ? nn.join(', ') : 'none'}` : ''}` };
}

// ---- the verdicts (plain numbers in, so the tests can check them) ----
/** A case: does it stop the new version? status 'fixed' must pass; anything that passes live must still pass. */
const caseVerdict = (status, live, now) => (now ? (live ? 'ok' : 'now right') : status === 'fixed' ? 'BLOCKS' : live ? 'BLOCKS' : 'known');
/** Per-try differences (new less live, in the battle's utility): worse beyond the noise, better beyond it, or the same. */
const beyond = (d, se, floor) => (d < -floor && d < -2 * se ? 'worse' : d > floor && d > 2 * se ? 'better' : 'same');

const allWorse = d => d.length >= 20 && mean(d) < -0.002 && mean(d) < -2 * seOf(d);

async function run(set, o) {
  const live = path.resolve(o.live), now = path.resolve(o.now), log = o.log || console.log, parts = o.parts || ['cases', 'turns', 'plans'];
  const read = f => { const p = path.join(set, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : []; };
  const want = x => !o.only || String(x.id || x.fight).toLowerCase().includes(o.only.toLowerCase());
  const id = app => hash(['sim.js', 'ai.js', 'engine.js', 'advice.js', 'rrdata.json', 'worker.js', 'coach/live.js'].map(f => { const p = path.join(app, f); return fs.existsSync(p) ? hash(fs.readFileSync(p)) : ''; }).join() + MEASURE).slice(0, 12);
  const ids = { [live]: id(live), [now]: id(now) }, dir = path.join(set, 'cache'), same = ids[live] === ids[now], alone = live === now;   // same: they pick and plan alike (a page-only change); alone: one version, nothing to compare
  fs.mkdirSync(dir, { recursive: true });
  const cached = async (key, make) => { const p = path.join(dir, hash(JSON.stringify(key)) + '.json'); if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')); const v = await make(); fs.writeFileSync(p, JSON.stringify(v)); return v; };
  const jobs = crew(o.lanes), lanes = o.lanes, rep = { cases: [], turns: null, plans: [], blocks: [], notes: [] };
  const fresh = new Set();
  const ctx = {
    crew: { run: j => cached([ids[j.app], j], () => jobs.run(j)) },
    table: c => cached(['table', ids[live], c.pos, 400], () => jobs.run({ kind: 'table', app: live, pos: c.pos, n: 400 })),
    now,
    plan: (app, b, seed, m) => { const battles = 1000, judge = (m && m.judge) || live, k = ['plan', ids[app], ids[judge], b, seed, !!(m && m.needless), battles, lanes]; return cached(k, () => { if (judge === live) fresh.add(app + '|' + b.id + '|' + seed); return plan(app, judge, b, seed, { lanes, battles, needless: m && m.needless }); }); },
  };
  try {
    if (parts.includes('cases')) for (const c of read('cases.json').filter(want)) {
      const f = { mode: caseMode, card: caseCard, learn: caseLearn, turn: caseTurn, plan: casePlan }[c.kind];
      if (!f) throw new Error(`case ${c.id}: no kind ${c.kind}`);
      const onPage = c.kind === 'mode' || c.kind === 'card', a = await f(live, c, ctx), b = alone || (same && !onPage) ? a : await f(now, c, ctx), v = caseVerdict(c.status, a.ok, b.ok);
      rep.cases.push({ id: c.id, status: c.status, live: a, now: b, verdict: v });
      if (v === 'BLOCKS') rep.blocks.push(`case: ${c.id}`);
      log(`case   ${v.padEnd(9)} ${c.id}\n         live ${a.ok ? 'right' : 'wrong'}: ${a.says}${alone ? '' : `\n         new  ${b.ok ? 'right' : 'wrong'}: ${b.says}`}`);
    }
    const mine = l => l.filter(x => !!x.held === !!o.held && want(x));
    if (parts.includes('turns')) {
      const T = mine(read('turns.json')), K = Array.from({ length: o.tries }, (_, k) => k), res = [];
      let done = 0;
      const both = (t, tries) => Promise.all([live, now].map(app => ctx.crew.run({ kind: 'picks', app, pos: t.pos, rounds: settings(app).rounds, tries })));
      // the average gain over the tries where they differ, played on one simulator
      const gain = async (t, A, B, n, judge) => {
        const pairs = new Map(); A.forEach((a, k) => { const b = B[k]; if (a.key !== b.key) { const key = a.key + '|' + b.key; const p = pairs.get(key) || { a, b, w: 0 }; p.w++; pairs.set(key, p); } });
        let d = 0, v = 0, clean = 0;
        for (const p of pairs.values()) { const r = await ctx.crew.run({ kind: 'played', app: judge, pos: t.pos, acts: [p.a, p.b].map(({ looked, ...x }) => x), n }); const x = r.find(q => q.key === p.a.key), y = r.find(q => q.key === p.b.key), w = p.w / A.length, vs = x.vs.mean || x.vs.se ? x.vs : y.vs; d += w * (y.u - x.u); clean += w * (y.clean - x.clean); v += w * vs.se; }
        return { d, se: v, clean, pairs: [...pairs.values()].map(p => `${p.a.label} -> ${p.b.label} (${p.w} of ${A.length})`) };
      };
      await Promise.all(T.map(async t => {
        const [A, B] = await both(t, K); let g = await gain(t, A, B, 100, live), v = beyond(g.d, g.se, 0.01), other = null;
        if (v === 'worse') {
          const more = K.concat(Array.from({ length: 12 }, (_, k) => K.length + k)), [A2, B2] = await both(t, more);
          g = await gain(t, A2, B2, 400, live); v = beyond(g.d, g.se, 0.01);
          if (v === 'worse' && !same) { other = await gain(t, A2, B2, 400, now); if (beyond(other.d, other.se, 0.01) !== 'worse') v = 'unsure'; }
        }
        res.push({ id: t.id, v, ...g, other: other && other.d, again: n2 => (g.pairs.length ? gain(t, A, B, n2, now) : null) }); if (++done % 20 === 0) log(`turns  ${done} of ${T.length}`);
      }));
      const n = k => res.filter(x => x.v === k).length, changed = res.filter(x => x.pairs.length), d = res.map(x => x.clean);
      rep.turns = { n: res.length, changed: changed.length, better: n('better'), worse: n('worse'), unsure: n('unsure'), clean: mean(d), se: seOf(d), list: changed.sort((a, b) => a.d - b.d) };
      log(`turns  ${res.length} positions: ${changed.length} picks changed, ${n('better')} better, ${n('worse')} worse, ${n('unsure')} the two simulators disagree on; nobody faints ${mean(d) >= 0 ? '+' : ''}${pc(mean(d))} points a turn (noise ${pc(seOf(d))})`);
      for (const x of rep.turns.list.filter(x => x.v !== 'same')) log(`         ${x.v}: ${x.id}: ${x.pairs.join(', ')}, nobody faints ${pc(x.clean)} points`);
      for (const x of res.filter(x => x.v === 'worse')) rep.blocks.push(`turn: ${x.id}`);
      for (const x of res.filter(x => x.v === 'unsure')) rep.notes.push(`look at ${x.id}: worse on the live simulator only`);
      if (allWorse(d)) {   // on the new version's simulator too, or it's the simulators that differ
        const e = await Promise.all(res.map(async x => { const g = same ? null : await x.again(100); return g ? g.clean : same ? x.clean : 0; }));
        if (allWorse(e)) rep.blocks.push(`turns: worse in all (${pc(mean(d))} points a turn, ${pc(mean(e))} on the new simulator)`);
        else rep.notes.push(`turns are worse in all on the live simulator (${pc(mean(d))} points a turn), not on the new one (${pc(mean(e))})`);
      }
    }
    if (parts.includes('plans')) {
      const times = { live: [], now: [] };
      for (const b of mine(read('plans.json'))) {
        const A = [], B = []; const more = async seeds => { for (const s of seeds) { A.push(await ctx.plan(live, b, s)); B.push(same ? A[A.length - 1] : await ctx.plan(now, b, s)); if (!same && fresh.has(live + '|' + b.id + '|' + s) && fresh.has(now + '|' + b.id + '|' + s)) { times.live.push(A[A.length - 1].s); times.now.push(B[B.length - 1].s); } } };
        await more(o.quick ? [11] : [11, 22]);
        const diff = (a = A, c = B) => { const d = c.map((x, k) => x.clean - a[k].clean); return { d: mean(d), se: Math.max(seOf(d), Math.sqrt(2 * 0.25 / 1000 / d.length) * 0.5) }; };
        if (diff().d < -0.01 && !b.doubles) await more([33, 44, 55]);
        const g = diff(); let v = beyond(g.d, g.se, 0.01);
        if (v === 'worse' && !b.doubles) {   // the same plans, played on the new version's simulator
          const A2 = [], B2 = []; for (const x of A) { A2.push(await ctx.plan(live, b, x.seed, { judge: now })); B2.push(await ctx.plan(now, b, x.seed, { judge: now })); }
          const h = diff(A2, B2); if (beyond(h.d, h.se, 0.01) !== 'worse') { v = 'unsure'; rep.notes.push(`look at the plan for ${b.id}: worse on the live simulator only`); }
        }
        rep.plans.push({ id: b.id, doubles: !!b.doubles, v, d: g.d, se: g.se, live: A, now: B });
        if (v === 'worse' && !b.doubles) rep.blocks.push(`plan: ${b.id}`);
        log(`plan   ${(b.doubles ? '(double) ' : '') + b.id}: nobody faints ${A.map(x => pc(x.clean)).join(', ')}%${same ? '' : ` -> ${B.map(x => pc(x.clean)).join(', ')}% ${v}`}; changes ${A.map(x => x.changes).join(', ')}${same ? '' : ` -> ${B.map(x => x.changes).join(', ')}`}; ${A.map(x => x.s.toFixed(0)).join(', ')} s${same ? '' : ` -> ${B.map(x => x.s.toFixed(0)).join(', ')} s`}`);
      }
      const S = rep.plans.filter(x => !x.doubles).map(x => x.d);
      if (S.length >= 5 && mean(S) < -0.002 && mean(S) < -2 * seOf(S)) rep.blocks.push('plans: worse in all');
      if (times.now.length) { const r = mean(times.now) / mean(times.live); rep.time = r; log(`time   plans take ${r.toFixed(2)} times as long`); if (r > 1.3) rep.blocks.push(`time: plans take ${r.toFixed(2)} times as long`); }
      else if (!same) rep.notes.push('plan times not compared: one side came from the cache');
    }
  } finally { jobs.close(); }
  if (same && !alone) log('note   the two pick and plan with the same files, so every pick and plan is the same: only what the page says can differ');
  const known = rep.cases.filter(c => c.verdict === 'known').length;
  for (const n of rep.notes) log('note   ' + n);
  const full = !o.only && !o.quick && ['cases', 'turns', 'plans'].every(p => parts.includes(p));
  log(rep.blocks.length ? `\nDON'T PUBLISH:\n  ${rep.blocks.join('\n  ')}` : alone ? `\nOne version only: nothing to compare. ${known} known bad case${known === 1 ? '' : 's'}.` : `\nNothing got worse. ${known} known bad case${known === 1 ? '' : 's'} left.${full ? (o.held ? '' : ' Now run it with --held.') : ' (Only part of the gate ran.)'}`);
  return rep;
}

module.exports = { snapshot, restore, picks, played, actionsOf, positionsOf, pickTurns, settings, caseVerdict, beyond, run, inRepo: p => !path.relative(REPO, path.resolve(p)).startsWith('..') };

if (isMainThread && require.main === module) (async () => {
  const args = process.argv.slice(2), opt = {}, pos = [];
  while (args.length) { const a = args.shift(); if (!a.startsWith('--')) pos.push(a); else if (['--held', '--quick'].includes(a)) opt[a.slice(2)] = true; else opt[a.slice(2)] = args.shift(); }
  const set = (pos[0] === 'make' ? pos[2] : pos[1]) || (pos[0] === 'run' ? HOME_SET : null);
  if (pos[0] === 'run' && set && !fs.existsSync(set)) { console.log(`no set at ${set}: clone the private run-data repository next to this one, or name a set`); process.exit(2); }
  if (set && module.exports.inRepo(set)) { console.log('A set is play data and this repository is public: keep the set outside it.'); process.exit(2); }
  if (pos[0] === 'make' && set) {
    const X = engine(path.join(REPO, 'app')), d = require('./scorecard.js').load([pos[1]]); fs.mkdirSync(set, { recursive: true });
    const T = pickTurns(d.fights, X, +(opt.turns || 160)); fs.writeFileSync(path.join(set, 'turns.json'), JSON.stringify(T));
    console.log(`${T.length} turns, ${T.filter(t => t.held).length} of them held back`);
    if (opt.boxes) { const B = JSON.parse(fs.readFileSync(opt.boxes, 'utf8')).map(b => { const id = `run ${b.run} ${b.fight} ${b.bi}`; return Object.assign(b, { id, held: parseInt(hash(id).slice(0, 4), 16) % 4 === 0 }); }); fs.writeFileSync(path.join(set, 'plans.json'), JSON.stringify(B)); console.log(`${B.length} boxes, ${B.filter(t => t.held).length} of them held back`); }
  } else if (pos[0] === 'run' && set && opt.live) {
    const rep = await run(set, { live: opt.live, now: opt.new || path.join(REPO, 'app'), parts: opt.parts ? opt.parts.split(',') : null, held: opt.held, quick: opt.quick, only: opt.only, tries: +(opt.tries || 4), lanes: +(opt.lanes || 4) });
    if (opt.out) { if (module.exports.inRepo(opt.out)) console.log('report not written: keep it outside this repository'); else fs.writeFileSync(opt.out, JSON.stringify(rep, null, 1)); }
    process.exit(rep.blocks.length ? 1 : 0);
  } else { console.log('usage: node tools/gate.js make <logs> <set> [--boxes boxes.json] | run [set] --live <app folder> [--new <app folder>] [--parts cases,turns,plans] [--held] [--quick] [--only text] [--out report.json]'); process.exit(2); }
})().catch(e => { console.error(e); process.exit(2); });
