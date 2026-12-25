/* Runs the fight planner (and the route odds, the live battle's play-it-out check, and the Play screen's move and nature
   advice) off the page's main thread, so the page stays responsive while it simulates hundreds of battles. */
// the calculator's bundles attach themselves to window.calc
self.window = self;
self.importScripts(
  'https://cdn.jsdelivr.net/npm/@smogon/calc@0.12.0/dist/data/production.min.js',
  'https://cdn.jsdelivr.net/npm/@smogon/calc@0.12.0/dist/production.min.js',
  'damage.js', 'engine.js', 'ai.js', 'sim.js', 'advice.js');
let SIM = null, E = null, ADV = null, DATA = null, ready = null;
function init() {
  if (!ready) ready = fetch('rrdata.json').then(r => r.json()).then(D => { DATA = D; E = self.createEngine(self.calc, D); SIM = self.createSim(E); ADV = self.createAdvice(E, SIM); });
  return ready;
}
const stopped = new Set();   // jobs the page has given up on (a newer one replaced them)

// ---- (v96) helper threads: copies of this worker that play batches of battles, so a plan or a turn check uses several
// of the phone's cores. Each batch's battles are the same whichever thread plays them, so the answers don't change.
// This worker plays batches too. No helpers (one core, or a browser without workers in workers): it all runs here.
let mode = null, cleared = false;
const POOL = { made: false, helpers: [], queue: [], local: false, hold: false };
// (v147) which batch goes next: the deeper search's (low) wait for everyone else's, and for as long as a battle is on (hold)
const nextJob = ok => { const f = low => POOL.queue.findIndex(j => ok(j) && !!j.low === low); const k = f(false); return k >= 0 || POOL.hold ? k : f(true); };
function helperCount() {
  const hc = (self.navigator && self.navigator.hardwareConcurrency) || 1;
  // (v120) the page, the game's own thread and this one keep a core each, and one more is left free: with every other
  // core playing battles a phone's game and buttons stuttered while a plan ran
  return Math.max(0, Math.min(4, hc - 4));
}
function poolStart() {
  if (POOL.made) return;
  POOL.made = true;
  if (typeof Worker === 'undefined') return;
  for (let i = 0; i < helperCount(); i++) {
    let w;
    try { w = new Worker('worker.js'); } catch (e) { break; }
    const h = { w, ready: false, dead: false, job: null };
    w.onmessage = ev => {
      const m = ev.data || {};
      if (m.ready) { h.ready = true; pump(); return; }
      if (!m.helper || !h.job || m.id !== h.job.id) return;
      const j = h.job; h.job = null;
      if (m.error) POOL.queue.unshift(Object.assign(j, { noHelper: true }));   // try it here instead
      else j.resolve(m.result);
      pump();
    };
    w.onerror = () => {
      h.dead = true; h.ready = false;
      try { w.terminate(); } catch (e) { /* gone */ }
      if (h.job) { POOL.queue.unshift(h.job); h.job = null; }
      pump();
    };
    w.postMessage({ kind: 'warm' });
    POOL.helpers.push(h);
  }
}
let jobSeq = 0;
function pump() {
  // drop batches nobody wants any more
  POOL.queue = POOL.queue.filter(j => { if (j.stop && j.stop()) { j.reject(new Error('stopped')); return false; } return true; });
  for (const h of POOL.helpers) {
    if (!h.ready || h.dead || h.job) continue;
    const k = nextJob(j => !j.noHelper);
    if (k < 0) break;
    const j = POOL.queue.splice(k, 1)[0];
    h.job = j;
    try { h.w.postMessage({ kind: 'job', id: j.id, job: j.job, mode, cleared }); } catch (e) { h.job = null; j.noHelper = true; POOL.queue.unshift(j); }
  }
  // this thread plays batches too while fewer than two helpers are ready (a batch here holds up the helpers' answers)
  // (v135) and, however many are ready, the batches a helper failed on: no helper takes those again, so with two or more
  // ready nobody played them and the plan never finished
  const mine = () => (POOL.helpers.filter(h => h.ready && !h.dead).length < 2 ? nextJob(() => true) : nextJob(j => j.noHelper));
  if (!POOL.local && POOL.queue.length && mine() >= 0) {
    POOL.local = true;
    setTimeout(() => {
      const at = mine(), j = at >= 0 ? POOL.queue.splice(at, 1)[0] : null;
      if (j) {
        if (j.stop && j.stop()) j.reject(new Error('stopped'));
        else { try { j.resolve(SIM.runJob(j.job)); } catch (e) { j.reject(e); } }
      }
      POOL.local = false;
      pump();
    }, 0);
  }
}
let waiting = [];
const wake = () => { const w = waiting; waiting = []; w.forEach(f => f()); };
const RUNNER = {
  wait: () => (POOL.hold ? new Promise(r => waiting.push(r)) : null),
  lanes: () => Math.max(1, POOL.helpers.filter(h => !h.dead).length),
  run: (job, stop, low) => new Promise((resolve, reject) => { POOL.queue.push({ id: ++jobSeq, job, stop, low: !!low, resolve, reject }); pump(); }),
};

self.onmessage = async ev => {
  const { id, kind, specs, team, opts, input, cancel } = ev.data;
  if (cancel != null) { stopped.add(cancel); wake(); pump(); return; }
  if (ev.data.hold != null) { POOL.hold = !!ev.data.hold; if (!POOL.hold) wake(); pump(); return; }   // (v147) a battle is on: the deeper search waits
  // a helper: get ready, then play the batches it's given
  if (kind === 'warm') { try { await init(); self.postMessage({ ready: true }); } catch (e) { self.close(); } return; }
  if (kind === 'job') {
    try {
      await init();
      if (E.setMode) E.setMode(ev.data.mode, ev.data.cleared);
      self.postMessage({ helper: true, id, result: SIM.runJob(ev.data.job) });
    } catch (e) { self.postMessage({ helper: true, id, error: String((e && e.message) || e) }); }
    return;
  }
  try {
    await init();
    mode = opts && opts.mode; cleared = !!(opts && opts.cleared);
    if (E.setMode) E.setMode(mode, cleared);   // the difficulty: Hardcore's ability changes apply only there
    poolStart();
    SIM.setRunner(RUNNER);
    self.postMessage({ id, progress: 0, text: 'Starting…' });
    // Where to next: how each way you could go changes the odds in the next big fight
    if (kind === 'route') {
      const res = await SIM.routeOdds(input, Object.assign({}, opts, { onProgress: (frac, text) => self.postMessage({ id, progress: frac, text }), stop: () => stopped.has(id) }));
      self.postMessage({ id, result: res });
      return;
    }
    // a move the game offers at level-up, or a Pokemon's best nature: judged on the run's next big fights as the page
    // has them (their order, caps and teams: the difficulty and the run's own order applied)
    if (kind === 'advice') {
      for (const [bi, b] of Object.entries(input.bosses || {})) if (DATA.bosses[bi]) Object.assign(DATA.bosses[bi], b);
      ADV.setOrder(input.order || null);
      ADV.setOptions({ tutors: !!input.tutors });
      const res = input.fn === 'learn' ? ADV.learnAdvice(input.spec, input.id, input.from, input.opts || {})
        : input.fn === 'wants' ? ADV.tmWantsFor(input.specs, input.from, input.all)   // (v124)
        : ADV.natureAdvice(input.spec, input.from, input.tms || [], input.count || 3);
      self.postMessage({ id, result: JSON.parse(JSON.stringify(res)) });
      return;
    }
    // (v95) a plan's odds checked again with your team as it is now (the same dice it was judged on)
    if (kind === 'odds') {
      const r = await SIM.simulateAsync(specs, team, opts);
      self.postMessage({ id, result: { runs: r.runs, pWin: r.pWin, pNoLoss: r.pNoLoss, expLosses: r.expLosses } });
      return;
    }
    // (v142) whether a TM you could fetch would clearly help the plan's six
    if (kind === 'tmtip') { self.postMessage({ id, result: { tip: await ADV.tmWorth(input, opts) } }); return; }
    // (v132) what each catch still open would do for the plan's six, each at its best for the fight
    if (kind === 'catches') {
      const res = await SIM.catchOdds(ADV.readyCatches(input), Object.assign({}, opts, { onProgress: (frac, text) => self.postMessage({ id, progress: frac, text }), stop: () => stopped.has(id) }));
      self.postMessage({ id, result: res });
      return;
    }
    // the live battle: each of the Coach's best few actions played out from the battle as it stands
    if (kind === 'live') {
      // (v96) with three or more helper threads the check plays more battles (opts.deeper) in about the same time
      const deep = opts && opts.deeper && RUNNER.lanes() >= 3 ? opts.deeper : null;
      // (v99) the leader so far goes back as each round finishes (partial), so the card can show it while the check deepens
      let frac = 0;
      const res = await SIM.checkActions(SIM.cloneState(input.st), input.cands, Object.assign({}, opts, deep || {}, {
        onProgress: f => { frac = f; self.postMessage({ id, progress: f, text: '' }); },
        onRound: r => self.postMessage({ id, progress: frac, text: '', partial: r }),
        stop: () => stopped.has(id) }));
      self.postMessage({ id, result: res });
      return;
    }
    // moves, held items and natures for the six it picks, from the moves each can have and the items you have
    const setup = opts && (opts.pool || opts.moves) ? (six, more) => ADV.planSetup(six, team, opts.pool || [], Object.assign({ moves: opts.moves || null, doubles: !!opts.doubles }, more)) : null;
    // (v96) with three or more helper threads a plan plays more battles for each choice (surer picks, tighter odds)
    const more = RUNNER.lanes() >= 3 ? { screenRuns: 12, leadRuns: 24, finalRuns: 300 } : {};
    const tell = (frac, text) => { at = [frac, text]; self.postMessage({ id, progress: frac, text }); };
    let at = [0, 'Starting…'];
    // (v147) the deeper search behind a quick plan: its battles go last, and it says it's alive while a battle holds it up
    if (kind === 'deep') {
      const alive = setInterval(() => { if (POOL.hold) self.postMessage({ id, progress: at[0], text: at[1] }); }, 15000);
      try {
        const res = await SIM.planDeep(specs, team, Object.assign({}, more, opts, { setup, low: true, stop: () => stopped.has(id), onProgress: tell }));
        self.postMessage({ id, result: JSON.parse(JSON.stringify(res)) });
      } finally { clearInterval(alive); }
      return;
    }
    const res = await SIM.planFightTwice(specs, team, Object.assign({}, more, opts, { setup, stop: () => stopped.has(id), onProgress: tell }));
    self.postMessage({ id, result: JSON.parse(JSON.stringify(res)) });
  } catch (e) {
    self.postMessage({ id, error: String((e && e.message) || e) });
  } finally {
    stopped.delete(id);
  }
};
