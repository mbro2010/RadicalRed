/* (v84) Run success projection: the chance that this run beats every milestone fight and the Champion, from your own
 * past runs. Player's ask (Dec 15): "as I get encounters it projects the likelihood that I'll have a successful full run ... so I
 * know if things get too bad I can just reset".
 *
 * How it works:
 *  - The run is cut into stages: stage k is everything from milestone k (0 = the start) up to and including milestone
 *    k+1's fight; the last stage ends with the Champion. Each past run lived through some stages and ended (a wipe, or a
 *    quit, which counts as not finishing) in one, or won.
 *  - For every stage of every past run it rebuilds the state going in: how many Pokémon were alive and usable (caught by
 *    then, by where they were met, minus those that had died, by the fight or place they died before), and how many had
 *    died per stage so far. A small, heavily smoothed logistic model learns from those how likely a run is to end in a
 *    stage. Newer runs count more (half weight every 3 runs back), since the Coach and your play change.
 *  - The current run is then played forward many times: stage by stage, a draw against that chance, with deaths and new
 *    catches at your own past rates. The share that reaches the end is the projection.
 *  - The model is refit on resampled sets of your runs (a bootstrap); the spread of those answers is the range shown.
 *  - Past the furthest stage any run reached there is no data: those stages use the model as it stands at the last stage
 *    with data. The UI says so.
 *  - Optional: how well your Pokémon answer the next boss's team (a share 0..1, from matchups) moves the next stage's
 *    chance within 0.6x to 1.6x. That part is a judgment call, not learned, and the UI says so.
 *
 *   createOdds(D, FLOW) -> { stages, stageOfArea, stageOfDeath, records(history), fit(records), project(state, history, opts) }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createOdds = factory;
})(typeof self !== 'undefined' ? self : this, function createOdds(D, FLOW) {
  'use strict';
  // ---------------- the run's stages, from the flow ----------------
  const areaAt = new Map(), bossAt = new Map();   // area name -> stage; "Cls Name" and "Name" -> [stages]
  let STAGES = 0;
  {
    let ms = 0;
    for (const s of FLOW.steps) {
      if (s.kind === 'areas') for (const a of s.areas || []) { if (!areaAt.has(a)) areaAt.set(a, ms); }
      else if (s.kind === 'fight' && s.g) {
        for (const i of s.g.members || [s.g.first]) {
          const b = D.bosses[i]; if (!b) continue;
          for (const key of [b.n, `${b.cls || ''} ${b.n}`.trim()]) { const l = bossAt.get(key) || []; if (!l.includes(ms)) l.push(ms); bossAt.set(key, l); }
        }
        if (s.g.ms) ms++;
      } else if (s.kind === 'champion') {
        // the Champion closes the last stage
      }
    }
    STAGES = ms + 1;   // 16 milestones + the Champion = 17 stages
  }
  const FINAL = STAGES - 1;
  function stageOfArea(name) {
    if (!name) return null;
    if (/^starter$/i.test(name)) return 0;
    const n = String(name).replace(/\s*\((gift|trade|fossil|static|egg)\)\s*$/i, '').trim();
    return areaAt.has(n) ? areaAt.get(n) : null;
  }
  /** The stages a death's "before" (a boss as "Leader Erika" or "Erika", or a place) can be in. */
  function stagesOfName(before) {
    if (!before) return [];
    const n = String(before).trim();
    if (bossAt.has(n)) return bossAt.get(n).slice().sort((a, b) => a - b);
    const last = n.split(' ').slice(-1)[0];
    if (bossAt.has(last) && n.split(' ').length > 1) return bossAt.get(last).slice().sort((a, b) => a - b);
    const a = stageOfArea(n);
    return a == null ? [] : [a];
  }
  /** Each death's stage: by its fight or place, kept in time order (a death can't be in an earlier stage than one before
   *  it), never past the stage the run ended in. Returns the stages in the team's order (null for the living). */
  function stageOfDeath(team, ended) {
    const deaths = team.map((m, j) => ({ j, d: m && m.died })).filter(x => x.d && x.d.at).sort((a, b) => a.d.at - b.d.at);
    const out = team.map(() => null);
    let cur = 0;
    for (const x of deaths) {
      const c = stagesOfName(x.d.before);
      const pick = c.find(k => k >= cur);
      cur = Math.min(ended, pick != null ? pick : cur);
      out[x.j] = cur;
    }
    // a death with no time: its name alone
    team.forEach((m, j) => { if (m && m.died && !m.died.at && out[j] == null) { const c = stagesOfName(m.died.before); out[j] = Math.min(ended, c.length ? c[0] : ended); } });
    return out;
  }

  // ---------------- past runs as per-stage records ----------------
  const FAIL = { wipe: 1, quit: 1 };
  /** The runs worth learning from: a team, a known end (a crash tells nothing), one doc per run number. */
  function cleanHistory(history) {
    const byNo = new Map();
    for (const h of history || []) {
      if (!h || !Array.isArray(h.team) || !h.team.length || !h.progress) continue;
      if (!(h.result in FAIL) && h.result !== 'win') continue;
      const prev = byNo.get(h.no);
      if (!prev || h.team.length > prev.team.length) byNo.set(h.no, h);
    }
    return [...byNo.values()].sort((a, b) => (a.no || 0) - (b.no || 0));
  }
  /** Features of one stage going in: alive Pokémon (in sixes), deaths per stage so far, how far along the run is. */
  function feats(alive, deathsSoFar, k, kMax) {
    const kk = Math.min(k, kMax);
    return [1, Math.min(alive, 18) / 6, deathsSoFar / (k + 1), kk / FINAL];
  }
  function records(history) {
    const runs = cleanHistory(history);
    const top = runs.reduce((m, h) => Math.max(m, h.no || 0), 0);
    const recs = [];
    let kMax = 0;
    for (const h of runs) {
      const M = h.result === 'win' ? FINAL : Math.min(FINAL, h.progress.milestones || 0);
      kMax = Math.max(kMax, M);
    }
    for (const h of runs) {
      const won = h.result === 'win';
      const M = won ? FINAL : Math.min(FINAL, h.progress.milestones || 0);
      const w = Math.pow(0.5, ((top - (h.no || 0)) / 3));
      const caughtAt = h.team.map(m => { const s = stageOfArea(m && m.met); return s == null ? 0 : Math.min(s, M); });
      const diedAt = stageOfDeath(h.team, M);
      for (let k = 0; k <= M; k++) {
        const alive = h.team.filter((m, j) => caughtAt[j] <= k && !(diedAt[j] != null && diedAt[j] < k)).length;
        const dead = diedAt.filter(s => s != null && s < k).length;
        recs.push({ run: h.no, k, x: feats(alive, dead, k, kMax), y: !won && k === M ? 1 : 0, w });
      }
    }
    return { recs, runs, kMax };
  }

  // ---------------- the model: ridge-penalised logistic regression, fit by Newton's method ----------------
  const sig = z => 1 / (1 + Math.exp(-z));
  // the slopes' signs are fixed by common sense, not left to a dozen runs: more Pokémon alive can't make a run likelier to
  // end, more deaths per stage can't make it safer. A slope that fits the wrong way is held at 0 and the rest refit.
  const SIGN = [0, -1, 1, 0];
  function fit(recs, lambda) {
    let fixed = [false, false, false, false], b = fit1(recs, lambda, fixed);
    for (let t = 0; t < 3; t++) {
      const bad = b.map((v, i) => SIGN[i] && v * SIGN[i] < 0 && !fixed[i]);
      if (!bad.some(Boolean)) break;
      fixed = fixed.map((f, i) => f || bad[i]);
      b = fit1(recs, lambda, fixed);
    }
    return b;
  }
  function fit1(recs, lambda, fixed) {
    lambda = lambda == null ? 2 : lambda;
    const p = 4;
    let b = [0, 0, 0, 0];
    // start the intercept at the pooled rate, so the penalty pulls toward "your average" and not toward 50%
    const W = recs.reduce((s, r) => s + r.w, 0) || 1, Y = recs.reduce((s, r) => s + r.w * r.y, 0);
    const base = Math.min(0.95, Math.max(0.02, (Y + 0.5) / (W + 1)));
    const b0 = Math.log(base / (1 - base));
    b[0] = b0;
    for (let it = 0; it < 30; it++) {
      const g = [0, 0, 0, 0], H = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      for (const r of recs) {
        const z = r.x.reduce((s, v, i) => s + v * b[i], 0), q = sig(z), d = r.w * (r.y - q), h = r.w * q * (1 - q);
        for (let i = 0; i < p; i++) { g[i] += d * r.x[i]; for (let j = 0; j < p; j++) H[i][j] += h * r.x[i] * r.x[j]; }
      }
      // the penalty: slopes toward 0, the intercept (lightly) toward the pooled rate
      for (let i = 0; i < p; i++) { const pen = i === 0 ? 0.1 : lambda, c = i === 0 ? b0 : 0; g[i] -= pen * (b[i] - c); H[i][i] += pen; }
      for (let i = 0; i < p; i++) if (fixed[i]) { g[i] = 0; for (let j = 0; j < p; j++) { H[i][j] = i === j ? 1 : 0; H[j][i] = i === j ? 1 : 0; } }
      const step = solve(H, g);
      if (!step) break;
      let mx = 0;
      for (let i = 0; i < p; i++) { b[i] += step[i]; mx = Math.max(mx, Math.abs(step[i])); }
      if (mx < 1e-7) break;
    }
    return b;
  }
  function solve(A, y) {
    const n = y.length, M = A.map((r, i) => r.slice().concat(y[i]));
    for (let c = 0; c < n; c++) {
      let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-12) return null;
      [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  const hazard = (b, x) => sig(x.reduce((s, v, i) => s + v * b[i], 0));

  // ---------------- a small seeded random source, so the numbers don't jump on every screen paint ----------------
  function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  function poisson(r, lam) { if (lam <= 0) return 0; const L = Math.exp(-lam); let k = 0, p = 1; do { k++; p *= r(); } while (p > L && k < 50); return k - 1; }

  /** Rates from your recent runs (weighted like the model): deaths per stage and catches per stage. */
  function rates(runs) {
    let dW = 0, cW = 0, sW = 0;
    const top = runs.reduce((m, h) => Math.max(m, h.no || 0), 0);
    for (const h of runs) {
      const w = Math.pow(0.5, ((top - (h.no || 0)) / 3));
      const stages = Math.min(FINAL, h.progress.milestones || 0) + 1;
      dW += w * h.team.filter(m => m && m.died).length; cW += w * h.team.length; sW += w * stages;
    }
    return { deaths: sW ? dW / sW : 1, catches: sW ? cW / sW : 2 };
  }

  /** The projection for the run now.
   *  state: { milestones: beaten so far, alive: usable Pokémon now, dead: deaths so far, coverage: 0..1 or null (how
   *           many of the next boss's Pokémon one of yours wins against) }
   *  history: past hist docs (any order). opts: { sims, boots, seed }.
   *  Returns { p, lo, hi, next, toStage: [P(reach the end of stage k)], runs, kMax, honest: {...}, mult } or
   *  { none: reason } when there's nothing to learn from yet. */
  function project(state, history, opts) {
    opts = opts || {};
    const R = records(history);
    if (R.runs.length < 3) return { none: `The projection needs at least 3 finished runs to learn from; you have ${R.runs.length}.`, runs: R.runs.length };
    const k0 = Math.min(FINAL, Math.max(0, state.milestones || 0));
    const rt = rates(R.runs);
    const cov = state.coverage == null ? null : Math.max(0, Math.min(1, state.coverage));
    const mult = cov == null ? 1 : Math.max(0.6, Math.min(1.6, 1.6 - cov));
    const sims = opts.sims || 3000, bootSims = opts.bootSims || 400, boots = opts.boots || 40;
    const r = rng(opts.seed || 12345);
    // one model's answer: play the run forward `sims` times
    const run = (b, n, from) => {
      const sims = n;
      let finish = 0, nextOk = 0;
      const reach = new Array(STAGES).fill(0);
      for (let s = 0; s < sims; s++) {
        let alive = from.alive, dead = from.dead || 0, ok = true;
        for (let k = from.k; k < STAGES; k++) {
          if (alive <= 0) { ok = false; break; }
          let h = hazard(b, feats(alive, dead, k, R.kMax));
          if (k === from.k && from.mult !== 1) { const odds = h / (1 - h) * from.mult; h = odds / (1 + odds); }
          if (r() < h) { ok = false; break; }
          if (k === from.k) nextOk++;
          reach[k]++;
          const d = poisson(r, rt.deaths), c = poisson(r, rt.catches);
          dead += d; alive = alive - d + c;
        }
        if (ok) finish++;
      }
      return { p: finish / sims, next: nextOk / sims, reach: reach.map(x => x / sims) };
    };
    const now = { k: k0, alive: state.alive, dead: state.dead || 0, mult };
    const b = fit(R.recs);
    const main = run(b, sims, now);
    // a fresh run, for comparison: a starter and nothing else, at the start
    const fresh = k0 === 0 && !(state.dead > 0) ? null : run(b, sims, { k: 0, alive: 1, dead: 0, mult: 1 });
    // the bootstrap: refit on runs drawn with replacement, keep the spread
    const ps = [];
    for (let i = 0; i < boots; i++) {
      const pickRuns = R.runs.map(() => R.runs[Math.floor(r() * R.runs.length)]);
      const recs = [];
      pickRuns.forEach((h, n) => { for (const x of R.recs) if (x.run === h.no) recs.push(x); });
      if (!recs.some(x => x.y)) { ps.push(1); continue; }
      ps.push(run(fit(recs), bootSims, now).p);
    }
    ps.sort((a, b) => a - b);
    const q = f => ps[Math.min(ps.length - 1, Math.max(0, Math.round(f * (ps.length - 1))))];
    const won = R.runs.filter(h => h.result === 'win').length;
    return {
      p: main.p, lo: Math.min(q(0.1), main.p), hi: Math.max(q(0.9), main.p), next: main.next, reach: main.reach, k0, stages: STAGES, mult, coverage: cov,
      fresh: fresh ? fresh.p : null, coef: b,
      runs: R.runs.length, won, kMax: R.kMax, rates: rt,
      beyondData: k0 < STAGES && STAGES - 1 > R.kMax,
    };
  }
  return { stages: STAGES, stageOfArea, stagesOfName, stageOfDeath, records, fit, hazard, project, cleanHistory };
});
