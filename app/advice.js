/* Per-Pokemon advice: which nature to set (Radical Red has a free Nature Change service) and
 * when to learn which move, using exact level-up levels from the ROM and only TMs the player owns. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createAdvice = factory;
})(typeof self !== 'undefined' ? self : this, function createAdvice(E, SIM) {
  'use strict';
  const D = E.D;
  const VS = { safe: 3, ok: 2, risky: 1, lose: 0 };
  const OPT = { tutors: false };   // count move tutor moves as available (you still have to reach the tutor)
  function setOptions(o) { Object.assign(OPT, o || {}); }
  const CANDIDATE_NATURES = ['Adamant', 'Jolly', 'Modest', 'Timid', 'Bold', 'Impish', 'Calm', 'Careful', 'Brave', 'Quiet', 'Hasty', 'Naive', 'Hardy']
    .map(n => D.natures.findIndex(x => x.n === n)).filter(i => i >= 0);

  // the fights in the order the run takes them (flow.js: the story's order, or the run's own), one entry per fight:
  // { m: its versions (the rival's three teams...), pick: the version your run meets, post: after the Champion }.
  // null: the table's order.
  let ORDER = null, ORDER_AT = null, PICK = null;
  /** list: the fights in order ({ m, post, ... }, or plain boss indexes); pick(entry): the version your run meets. */
  function setOrder(list, pick) {
    PICK = typeof pick === 'function' ? pick : null;
    if (!Array.isArray(list) || !list.length) { ORDER = null; ORDER_AT = null; return; }
    ORDER = list.map(x => (typeof x === 'number' ? { m: [x], pick: x, post: false }
      : Array.isArray(x) ? { m: x.slice(), pick: x[0], post: false }
      : Object.assign({}, x, { m: x.m.slice(), pick: x.pick != null ? x.pick : x.m[0], post: !!x.post })));
    ORDER_AT = new Map();
    ORDER.forEach((g, k) => g.m.forEach(i => { if (!ORDER_AT.has(i)) ORDER_AT.set(i, k); }));
  }
  const isMajor = b => !!(b && (b.ms || b.cat === 'gym' || b.cat === 'e4'));
  /** Boss fights ahead that move the level cap (gyms, rival, admins, Elite Four), starting at fromIndex: one per fight
   *  (the version your run meets), and only past the Champion when the run is already there. */
  function upcomingMajor(fromIndex, count) {
    const out = [];
    const k = ORDER ? ORDER_AT.get(fromIndex) : undefined;
    if (k != null) {
      const post = ORDER[k].post;
      for (let j = k; j < ORDER.length && out.length < count; j++) {
        const g = ORDER[j];
        if (g.post && !post) break;
        let i = j === k ? fromIndex : g.pick;
        if (j !== k && PICK) { const p = PICK(g); if (p != null && g.m.includes(p)) i = p; }
        if (isMajor(D.bosses[i])) out.push(i);
      }
      return out;
    }
    // the table's order: a fight's versions sit together (same trainer, same cap): count them once
    let last = null;
    for (let i = Math.max(0, fromIndex); i < D.bosses.length && out.length < count; i++) {
      const b = D.bosses[i];
      if (!isMajor(b)) continue;
      const key = b.n + '|' + b.cls + '|' + b.cap;
      if (key === last) continue;
      last = key;
      out.push(i);
    }
    return out;
  }

  /** Moves available at `level`: level-up moves up to that level, owned TMs, and what it already knows. */
  function available(spec, level, ownedTMs) {
    const L = D.learn[spec.s];
    const s = E.sp(spec.s);
    const out = new Map();
    if (L) {
      for (const [lv, id] of L.l) if (lv <= level && E.mv(id) && !E.isBanned(id, s.g)) out.set(id, { id, how: lv === 0 ? 'on evolution' : `Lv ${lv}`, lv });
      for (const t of L.t) {
        if (!ownedTMs || !ownedTMs.includes(t)) continue;
        const id = D.tms[t];
        if (E.mv(id) && !out.has(id) && !E.isBanned(id, s.g)) out.set(id, { id, how: t < 120 ? `TM${String(t + 1).padStart(2, '0')}` : `HM${String(t - 119).padStart(2, '0')}`, tm: t });
      }
    }
    if (L && L.u && OPT.tutors) for (const id of L.u) if (E.mv(id) && !out.has(id) && !E.isBanned(id, s.g)) out.set(id, { id, how: 'Move Tutor', tutor: true });
    for (const id of spec.mv || []) if (!out.has(id) && E.mv(id)) out.set(id, { id, how: 'knows it' });
    return [...out.values()];
  }

  const clampB = v => Math.max(-6, Math.min(6, v));
  const STATUS_IMMUNE = { par: ['Electric'], brn: ['Fire'], psn: ['Poison', 'Steel'], tox: ['Poison', 'Steel'], frz: ['Ice'] };
  const verdictOf = r => (r <= 1e-9 ? 'safe' : r <= 0.05 ? 'ok' : r <= 0.35 ? 'risky' : 'lose');
  /** One on one against `foe`: attack straight away, or first use one of its status or stat moves (taking one free hit
   *  for it: sleep, paralysis, a burn, confusion, raising its own stats or lowering theirs), then attack, or heal once
   *  along the way (Recover, Roost, Synthesis, Wish...) when their hits are small. The plan with the least risk:
   *  { score, verdict, risk, via (the move used first, or null), hit (the attack it wins with), cost (hitCost of it) }.
   *  baseMu: E.matchup(spec with mv, foe, opts) when the caller has it already. */
  function duelPlan(spec, foe, mv, opts, baseMu) {
    const me = Object.assign({}, spec, { mv });
    const base = baseMu || E.matchup(me, foe, opts);
    const best = { score: VS[base.verdict] - base.risk, verdict: base.verdict, risk: base.risk, via: null, hit: base.best ? base.best.move.i : null, cost: hitCost(base.best) };
    if (!SIM || !SIM.statusEffect) return best;
    const t = base.threat, hp = E.maxHP(me);
    const hitPct = t ? 100 * (t.min + t.max) / 2 / hp : 0;
    const pFaint = !t ? 0 : t.min >= hp ? 1 : t.max >= hp ? (t.max - hp + 1) / Math.max(1, t.max - t.min + 1) : 0;
    const foeTypes = (E.sp(foe.s) || {}).t || [];
    const consider = (mu, r, via) => {
      const verdict = verdictOf(r), score = VS[verdict] - r;
      if (score > best.score + 0.05) Object.assign(best, { score, verdict, risk: r, via, hit: mu.best.move.i, cost: hitCost(mu.best) });
    };
    // healing once: half its HP back for one of their hits (Wish lands a turn later: their hits must be smaller still),
    // which plays like starting with that much more HP. Worth it only while each of their hits takes less than half.
    const healId = base.verdict !== 'safe' && t ? mv.find(id => roleOf(id) === 'heal') : null;
    if (healId != null && t.max < hp * (E.mv(healId).e === WISH_EFF ? 0.4 : 0.45)) {
      const me2 = Object.assign({}, me, { hpPct: Math.min(150, 150 - hitPct), entry: false });
      const mu = E.matchup(me2, Object.assign({}, foe, { entry: false }), Object.assign({}, opts, { entry: false }));
      if (mu.best && isFinite(mu.toKOthem)) consider(mu, mu.risk, healId);
    }
    for (const id of mv) {
      const fx = SIM.statusEffect(id), m = E.mv(id);
      if (!fx || fx.heal) continue;
      if (fx.status && (foe.status || (STATUS_IMMUNE[fx.status] || []).some(x => foeTypes.includes(x)) || E.typeEff(m.t, foeTypes) === 0)) continue;
      if (fx.status === 'slp' && ['Insomnia', 'Vital Spirit', 'Sweet Veil', 'Comatose'].includes(foe.ab)) continue;
      const me2 = Object.assign({}, me, { hpPct: Math.max(1, 100 - hitPct), boosts: Object.assign({}, me.boosts), entry: false });
      const foe2 = Object.assign({}, foe, { boosts: Object.assign({}, foe.boosts), entry: false });
      if (fx.self) for (const [k, v] of Object.entries(fx.self)) me2.boosts[k] = clampB((me2.boosts[k] || 0) + v);
      if (fx.foe && !['Clear Body', 'White Smoke', 'Full Metal Body'].includes(foe.ab)) for (const [k, v] of Object.entries(fx.foe)) foe2.boosts[k] = clampB((foe2.boosts[k] || 0) + v);
      if (fx.status) foe2.status = fx.status;
      const mu = E.matchup(me2, foe2, Object.assign({}, opts, { entry: false }));
      if (!mu.best || !isFinite(mu.toKOthem)) continue;   // still no way to knock it out: nothing gained
      let r = pFaint + (1 - pFaint) * SIM.statusRisk(mu, fx.status || (fx.conf ? 'conf' : ''));
      r = r * fx.acc + (1 - fx.acc) * Math.min(1, pFaint * 2 + base.risk);   // a miss is a hit taken for nothing
      consider(mu, r, id);
    }
    return best;
  }
  /** What a hit costs beyond what the matchup counts (one miss): points off for a move that misses one time in ten or
   *  more (a 50% move 3, 70% 1.8, 80% 1.2), and a little for recoil or a stat drop of its own. h: a damage() result. */
  const MISS_PTS = 6;
  function hitCost(h) {
    if (!h || !h.move) return 0;
    let c = 0;
    if (h.acc > 0 && h.acc < 90) c += MISS_PTS * (100 - h.acc) / 100;
    const mm = SIM && SIM.meta ? SIM.meta(h.move.i) : null;
    if (mm && (mm.recoil || mm.eff === 182 || mm.eff === 204)) c += 0.5;
    return c;
  }
  /** A whole moveset against a boss team: each of their Pokemon handled the best way it can (see duelPlan). */
  function setValue(spec, team, mv) {
    let v = 0;
    const per = [];
    for (const foe of team) {
      const P = duelPlan(spec, foe, mv);
      v += P.score;
      per.push(P);
    }
    return { v, per };
  }

  /** Greedy four-move pick that covers a boss team best (guaranteed damage × accuracy). */
  function bestSet(spec, team, pool, withStatus, prefer) {
    const scored = pool.filter(x => E.mv(x.id).k !== 'X').map(x => ({ ...x,
      per: team.map(t => { const d = E.damage(Object.assign({}, spec, { mv: [x.id] }), t, x.id); return d ? Math.min(100, d.minPct) * (d.acc ? d.acc / 100 : 1) : 0; }) }));
    const picked = [], bestPer = team.map(() => 0);
    for (let k = 0; k < 4; k++) {
      let top = null, gain = 0.5;
      for (const c of scored) {
        if (picked.includes(c)) continue;
        // a move it already has (prefer) wins a near tie: fewer changes from one fight to the next
        const g = c.per.reduce((s, v, j) => s + Math.max(0, v - bestPer[j]), 0) + (prefer && prefer.has(c.id) && c.per.some((v, j) => v > bestPer[j]) ? 3 : 0);
        if (g > gain) { gain = g; top = c; }
      }
      if (!top) break;
      picked.push(top);
      top.per.forEach((v, j) => { bestPer[j] = Math.max(bestPer[j], v); });
    }
    // fill the remaining slots: strongest remaining attacks (coverage first, then raw damage), preferring moves it already knows
    const rest = scored.filter(c => !picked.includes(c)).map(c => ({ c, total: c.per.reduce((a, b) => a + b, 0) + (c.how === 'knows it' ? 5 : 0) }))
      .sort((a, b) => b.total - a.total);
    for (const r of rest) { if (picked.length >= 4) break; if (r.total > 0) picked.push(r.c); }
    // keep a status move worth having (healing, a status condition, Yawn, Leech Seed) if there is room
    const USEFUL = new Set([1, 33, 66, 67, 167, 187, 84, 32, 132]);
    for (const x of pool) {
      if (picked.length >= 4) break;
      const m = E.mv(x.id);
      if (m && m.k === 'X' && USEFUL.has(m.e) && !picked.some(p => p.id === x.id)) picked.push(Object.assign({ status: true }, x));
    }
    if (!withStatus || !SIM) return picked;
    // then: would a status or stat move (Thunder Wave, Growl, Sleep Powder…), a move with a job (healing, phazing,
    // pivoting, clearing hazards, moving first) or another attack (one that doesn't miss or recharge) do more for this
    // fight than one of these? Each swap is weighed the way a level-up move is (fightValue: the matchups, what the hits
    // cost, the jobs) and kept for a real gain (2 points); up to two swaps.
    // (only jobs that can count against this team; other attacks only to replace one that misses or loses turns; never
    // a second plain attack of a type and kind it has already)
    const has = id => picked.some(p => p.id === id);
    const counts = rolesThatCount(Object.assign({}, spec, { mv: picked.map(x => x.id) }), team);
    const flaky = picked.some(x => unreliable(x.id, spec));
    const extra = !flaky ? [] : scored.filter(c => !picked.includes(c) && !roleOf(c.id) && !unreliable(c.id, spec) && c.per.some(v => v > 0))
      .sort((a, b) => b.per.reduce((s, v) => s + v, 0) - a.per.reduce((s, v) => s + v, 0)).slice(0, 4);
    const cands = pool.filter(x => !has(x.id) && !deadMove(x.id) && (roleOf(x.id) ? counts.has(roleOf(x.id)) : SIM.statusEffect(x.id) && !SIM.statusEffect(x.id).heal))
      .map(x => Object.assign({ status: E.mv(x.id).k === 'X' }, x)).concat(extra);
    const plainPair = set => set.some((x, i) => { const m = E.mv(x.id); return m.k !== 'X' && !roleOf(x.id) && set.some((y, j) => j > i && !roleOf(y.id) && E.mv(y.id).k === m.k && E.mv(y.id).t === m.t); });
    let cur = picked.slice(), curV = fightValue(spec, team, cur.map(x => x.id)).x;
    for (let round = 0; round < 2 && cands.length; round++) {
      let bestSwap = null;
      const pairBefore = plainPair(cur);
      for (const c of cands) {
        if (cur.some(p => p.id === c.id)) continue;
        const tries = cur.length < 4 ? [cur.concat(c)] : cur.map((p, k) => cur.slice(0, k).concat(c, cur.slice(k + 1)));
        for (const set of tries) {
          if (!set.some(x => E.mv(x.id).k !== 'X')) continue;   // it still needs a way to do damage
          if (!pairBefore && plainPair(set)) continue;
          const v = fightValue(spec, team, set.map(x => x.id)).x;
          if (v >= curV + 2 && (!bestSwap || v > bestSwap.v)) bestSwap = { set, v };
        }
      }
      if (!bestSwap) break;
      cur = bestSwap.set; curV = bestSwap.v;
    }
    return cur;
  }

  /** How well this Pokemon (at the boss's cap, with its best moves) handles a boss team. */
  function fightScore(spec, bossIndex, ownedTMs) {
    const b = D.bosses[bossIndex];
    const lv = Math.max(spec.lv, b.cap);
    const s = Object.assign({}, spec, { lv: Math.min(lv, b.cap) });
    const team = E.bossTeam(bossIndex, b.cap);
    const set = bestSet(s, team, available(s, s.lv, ownedTMs));
    const withMoves = Object.assign({}, s, { mv: set.map(x => x.id) });
    let score = 0;
    const per = team.map(t => {
      const m = E.matchup(withMoves, t);
      score += VS[m.verdict] - m.risk;
      return { foe: E.sp(t.s).n, verdict: m.verdict, risk: m.risk, faster: m.mySpeed > m.theirSpeed };
    });
    return { score, per, set };
  }

  /** What a species is by a level through level-up evolutions. */
  function evolvedBy(sid, lv) {
    let s = sid, guard = 0;
    while (guard++ < 4) {
      const next = (D.evo[s] || []).find(([to, method, param]) => E.LEVEL_EVO.has(method) && param <= lv && E.sp(to));
      if (!next) break;
      s = next[0];
    }
    return s;
  }
  const VS_OF = v => (v > 2.5 ? 'safe' : v > 1.5 ? 'ok' : v > 0.5 ? 'risky' : 'lose');
  /** What a Pokemon you could catch is worth in a boss fight: at the cap, evolved as far as it gets by then (by level, or
   *  with an item you can have by then: opts.items, a Set of item ids), with its best level-up moves (and opts.tms), one
   *  on one against each of their Pokemon in the fight's weather. You get one of its two regular abilities at random,
   *  so both are played and averaged. The best form: { as, item, per: [{ foe, v, verdict }], score, abilities, set }. */
  function prepValue(sid, bossIndex, opts) {
    opts = opts || {};
    const b = D.bosses[bossIndex], cap = b.cap;
    const forms = [{ as: evolvedBy(sid, cap), item: null }];
    // an item can evolve it, or the form it reaches by level on the way (Gloom with a Leaf Stone)
    const chain = [sid];
    for (let s = sid, k = 0; k < 4; k++) { const n = evolvedBy(s, cap); if (n === s) break; const step = (D.evo[s] || []).find(([to, m, p]) => E.LEVEL_EVO.has(m) && p <= cap && E.sp(to)); if (!step) break; s = step[0]; chain.push(s); }
    for (const s of chain) for (const w of E.evoWays(s)) {
      if (!w.item || !opts.items || !opts.items.has(w.item)) continue;
      const as = evolvedBy(w.to, cap);
      if (E.sp(as) && !forms.some(f => f.as === as)) forms.push({ as, item: w.item, from: s });
    }
    let best = null;
    for (const f of forms) {
      const s = E.sp(f.as);
      const abs = [...new Set((s.a || []).slice(0, 2).filter(Boolean).map(a => E.hardcoreAbility(a, f.as)))];
      if (!abs.length) abs.push(null);
      const runs = abs.map(ab => ({ ab, r: fightScore({ key: 'cand', s: f.as, lv: cap, nat: 0, ab, it: null, mv: [] }, bossIndex, opts.tms || []) }));
      const per = runs[0].r.per.map((x, k) => {
        const v = runs.reduce((a, y) => a + VS[y.r.per[k].verdict] - y.r.per[k].risk, 0) / runs.length;
        return { foe: x.foe, v, verdict: VS_OF(v) };
      });
      const score = per.reduce((a, x) => a + x.v, 0);
      const o = { as: f.as, item: f.item, from: f.from || null, per, score, abilities: runs.map(y => ({ ab: y.ab, score: y.r.score })), set: runs[0].r.set.map(x => x.id) };
      if (!best || score > best.score + 1e-9) best = o;
    }
    return best;
  }

  /** Rank natures for this Pokemon against the next big fights. */
  function natureAdvice(spec, fromBoss, ownedTMs, count) {
    const bosses = upcomingMajor(fromBoss, count || 3);
    const tried = Array.from(new Set(CANDIDATE_NATURES.concat(spec.nat != null ? [spec.nat] : [])));
    const results = tried.map(nat => {
      const s = Object.assign({}, spec, { nat });
      let total = 0;
      const fights = bosses.map(bi => { const f = fightScore(s, bi, ownedTMs); total += f.score; return { boss: bi, ...f }; });
      return { nat, total, fights };
    }).sort((a, b) => b.total - a.total);
    const current = results.find(r => r.nat === spec.nat);
    let best = results[0];
    // When no nature changes the fights much, fall back to the usual rule: raise the stat its best moves use
    // (or Speed, if a little more Speed would let it move first against these bosses), lower the attacking stat it doesn't use.
    let reason = 'Wins or saves the most matchups against these fights.';
    const second = results[1];
    if (!second || best.total - Math.min(...results.map(r => r.total)) < 0.25) {
      const sets = best.fights.flatMap(f => f.set).map(x => E.mv(x.id)).filter(m => m && m.k !== 'X');
      const phys = sets.filter(m => m.k === 'P').length, spec2 = sets.filter(m => m.k === 'S').length;
      const physical = phys >= spec2;
      // would +10% Speed let it move first against something it currently doesn't outspeed?
      const plain = Object.assign({}, spec, { nat: D.natures.findIndex(x => x.n === 'Hardy') });
      let flips = 0;
      for (const bi of bosses) {
        const b = D.bosses[bi];
        const at = Object.assign({}, plain, { lv: b.cap });
        const mine = E.speedOf(at, null);
        for (const tm of E.bossTeam(bi, b.cap)) { const theirs = E.speedOf(tm, null); if (mine <= theirs && Math.floor(mine * 1.1) > theirs) flips++; }
      }
      const pick = flips > 0 ? (physical ? 'Jolly' : 'Timid') : (physical ? 'Adamant' : 'Modest');
      const pr = results.find(r => D.natures[r.nat].n === pick) || results[0];
      best = pr;
      reason = flips > 0
        ? `No nature changes these fights much, but +Speed lets it move first against ${flips} more of their Pokémon. Its best moves are ${physical ? 'physical' : 'special'}.`
        : `No nature changes these fights much, so raise ${physical ? 'Attack' : 'Sp. Atk'} (its best moves are ${physical ? 'physical' : 'special'}) and lower the attacking stat it doesn't use.`;
    }
    // explain the difference between the best nature and the current one
    const changes = [];
    if (current && best.nat !== current.nat) {
      best.fights.forEach((f, k) => {
        f.per.forEach((p, j) => {
          const q = current.fights[k].per[j];
          if (VS[p.verdict] > VS[q.verdict]) changes.push(`${D.bosses[f.boss].n}'s ${p.foe}: ${q.verdict} → ${p.verdict}${p.faster && !q.faster ? ' (now faster)' : ''}`);
        });
      });
    }
    return { bosses, ranked: results.slice(0, 4), current, best, changes, reason };
  }

  // ---------------- moves: what to know now, and over the rest of the run ----------------
  // Moves that never do anything in a trainer battle, and those that only help a partner (nothing in a single battle).
  const DEAD = new Set(['Splash', 'Celebrate', 'Hold Hands', 'Happy Hour']);
  const PARTNER_ONLY = new Set(['Helping Hand', 'After You', 'Quash', 'Instruct', 'Decorate', 'Coaching', 'Aromatic Mist', 'Follow Me', 'Rage Powder', 'Spotlight']);
  /** A move that does nothing in battle: always worth replacing (doubles: whether a partner is there to help). */
  function deadMove(id, doubles) {
    const m = E.mv(id);
    if (!m) return true;
    return DEAD.has(m.f) || (!doubles && PARTNER_ONLY.has(m.f));
  }
  /** Whether the Coach can weigh what a move does: attacks, the status and stat moves the simulator plays (sleep,
   *  paralysis, burns, poison, confusion, stat changes), and the jobs roleOf knows (healing, phazing, pivoting...).
   *  Others (Protect, Substitute...) it can't judge. */
  function weighable(id) { const m = E.mv(id); return !!m && (m.k !== 'X' || !!(SIM && SIM.statusEffect && SIM.statusEffect(id)) || !!roleOf(id)); }

  /** This Pokemon as it will be at a fight: at the level cap, evolved by level on the way (unless you keep it from
   *  evolving), its ability in the same slot. */
  function atFight(spec, bi) {
    const cap = (D.bosses[bi] || {}).cap || spec.lv;
    const lv = Math.max(spec.lv, cap);
    const out = Object.assign({}, spec, { lv });
    const to = spec.noEvo ? spec.s : evolvedBy(spec.s, lv);
    if (to !== spec.s && E.sp(to)) {
      const from = (E.sp(spec.s).a || []), into = (E.sp(to).a || []);
      const norm = a => (a && E.canonAbility ? E.canonAbility(E.hardcoreAbility(a, spec.s)) : a);
      let slot = from.findIndex(a => a === spec.ab || norm(a) === spec.ab);
      if (slot < 0 || !into[slot]) slot = 0;
      const ab = into[slot] || spec.ab;
      out.s = to;
      out.ab = E.canonAbility ? E.canonAbility(E.hardcoreAbility(ab, to)) : ab;
      delete out.exact;
    }
    return out;
  }
  /** The big fights a moveset is judged on: the next `near` at full weight (what it needs now), then the rest of the
   *  run's to the Champion (what makes for the whole run) at FAR_W together, at most FAR_MAX of them spread evenly. */
  const FAR_W = 1.5, FAR_MAX = 8;
  function horizon(spec, fromBoss, near) {
    const all = upcomingMajor(fromBoss, 999);
    const n = Math.min(near || 3, all.length);
    let rest = all.slice(n);
    if (rest.length > FAR_MAX) rest = Array.from({ length: FAR_MAX }, (_, k) => rest[Math.round(k * (rest.length - 1) / (FAR_MAX - 1))]);
    const rows = all.slice(0, n).map(bi => ({ bi, w: 1, near: true })).concat(rest.map(bi => ({ bi, w: FAR_W / rest.length, near: false })));
    for (const h of rows) { h.at = atFight(spec, h.bi); h.team = E.bossTeam(h.bi, D.bosses[h.bi].cap); h.dbl = !!D.bosses[h.bi].dbl; }
    return rows;
  }
  // ---------------- the jobs moves do besides damage ----------------
  // effect numbers, the ROM's (as the engine runs them)
  const HEAL_EFF = new Set([32, 132, 179]);        // Recover, Roost, Slack Off...; Synthesis, Morning Sun, Shore Up...; Wish
  const ANSWER_EFF = new Set([28, 25, 222, 90]);   // Whirlwind, Roar, Dragon Tail, Circle Throw; Haze; Clear Smog; Encore
  const PIVOT_EFF = new Set([127, 153]);           // U-turn, Volt Switch, Flip Turn, Parting Shot, Baton Pass; Teleport
  const COUNTER_EFF = new Set([89, 144]);          // Counter, Metal Burst, Comeuppance; Mirror Coat
  const WISH_EFF = 179, SPIN_EFF = 129, KNOCK_EFF = 188, FAKE_EFF = 158, HAZARD_EFF = 112;
  const CHARGE_EFF = new Set([151, 145, 75, 39]), RECHARGE_EFF = 80;
  /** The job a move does besides its damage: 'heal', 'answer' (to a foe that has set up: phazing, Haze, Clear Smog,
   *  Encore), 'pivot', 'spin' (clears hazards: Rapid Spin, Defog, Mortal Spin), 'knock' (Knock Off), 'fakeout',
   *  'counter', 'priority' (an attack that moves first), or null. */
  function roleOf(id) {
    const m = E.mv(id);
    if (!m) return null;
    if (HEAL_EFF.has(m.e)) return 'heal';
    if (ANSWER_EFF.has(m.e)) return 'answer';
    if (PIVOT_EFF.has(m.e)) return 'pivot';
    if (m.e === SPIN_EFF) return 'spin';
    if (m.e === KNOCK_EFF && m.k !== 'X') return 'knock';
    if (m.e === FAKE_EFF) return 'fakeout';
    if (COUNTER_EFF.has(m.e)) return 'counter';
    if (m.k !== 'X' && (m.r || 0) > 0) return 'priority';
    return null;
  }
  // set-up moves the simulator doesn't play as stat moves: Curse (when it isn't a Ghost type), Belly Drum
  const SETUP_EXTRA = { Curse: { atk: 1, def: 1, spe: -1 }, 'Belly Drum': { atk: 6 } };
  /** One of their Pokemon's set-up move and its stat stages once it has used it: a +2 move once, a +1 move twice
   *  (Radical Red's AI sets up to +3 or +4 when it can). { id, boosts } or null. */
  function setupOf(foe) {
    const ghost = ((E.sp(foe.s) || {}).t || []).includes('Ghost');
    let best = null;
    for (const id of foe.mv || []) {
      const m = E.mv(id);
      if (!m || m.k !== 'X') continue;
      const fx = SETUP_EXTRA[m.f] && !(m.f === 'Curse' && ghost) ? SETUP_EXTRA[m.f] : SIM && SIM.statusEffect ? (SIM.statusEffect(id) || {}).self : null;
      if (!fx) continue;
      const up = Object.values(fx).reduce((s, v) => s + Math.max(0, v), 0);
      if (up > 0 && (!best || up > best.up)) best = { id, fx, up };
    }
    if (!best) return null;
    const times = Math.max(...Object.values(best.fx)) >= 2 ? 1 : 2;
    const boosts = Object.assign({}, foe.boosts);
    for (const [k, v] of Object.entries(best.fx)) boosts[k] = clampB((boosts[k] || 0) + v * times);
    return { id: best.id, boosts };
  }
  /** Whether an answer move works on this Pokemon: phazing not through Suction Cups or Guard Dog (Roar not through
   *  Soundproof either); Dragon Tail, Circle Throw and Clear Smog only where their type hits. */
  function answerWorks(id, foe) {
    const m = E.mv(id);
    if (m.e === 28 && (foe.ab === 'Suction Cups' || foe.ab === 'Guard Dog')) return false;
    if (m.f === 'Roar' && foe.ab === 'Soundproof') return false;
    return m.k === 'X' || E.typeEff(m.t, (E.sp(foe.s) || {}).t || []) > 0;
  }
  /** How a moveset deals with one of their Pokemon once it has set up (su: setupOf): 'beats' it boosted (a priority hit,
   *  a burn, a knockout before it moves...), 'answers' it (takes one of its boosted hits, then phazes it out, Hazes it,
   *  or Encores it while moving first), or null. */
  function handlesSetup(s, foe, su, mv) {
    const fb = Object.assign({}, foe, { boosts: su.boosts, entry: false });
    if (duelPlan(s, fb, mv, { entry: false }).verdict !== 'lose') return 'beats';
    const answers = mv.filter(id => roleOf(id) === 'answer' && answerWorks(id, foe));
    if (!answers.length) return null;
    const mu = E.matchup(s, fb, { entry: false }), t = mu.threat, hp = E.maxHP(s);
    const pFaint = !t ? 0 : t.min >= hp ? 1 : t.max >= hp ? (t.max - hp + 1) / Math.max(1, t.max - t.min + 1) : 0;
    if (pFaint > 0.35) return null;
    if (answers.every(id => E.mv(id).e === 90) && !(mu.mySpeed > mu.theirSpeed)) return null;
    return 'answers';
  }
  /** The jobs that can count in a fight at all (a move doing one is worth trying there): moving first always; healing
   *  when one of their Pokemon hits for under 45%; answers when one sets up; clearing hazards when one sets them;
   *  pivoting when one is faster; Knock Off when one holds an item worth taking; Counter behind Sturdy or a Focus Sash.
   *  (Fake Out alone never makes a real gain.) spec: with the moves it has. */
  function rolesThatCount(spec, team) {
    const out = new Set(['priority']);
    for (const foe of team) {
      const mu = E.matchup(spec, foe);
      if (mu.threat && mu.threat.maxPct < 45) out.add('heal');
      if (mu.theirSpeed > mu.mySpeed) out.add('pivot');
      if (setupOf(foe)) out.add('answer');
      if (setsHazards(foe)) out.add('spin');
      if (foe.it && KNOCK_WORTH.test(E.itemName(foe.it) || '')) out.add('knock');
    }
    if (spec.ab === 'Sturdy' || (spec.it && E.itemName(spec.it) === 'Focus Sash')) out.add('counter');
    return out;
  }
  const setsHazards = foe => foe.ab === 'Toxic Debris' || (foe.mv || []).some(id => (E.mv(id) || {}).e === HAZARD_EFF);
  const hazardOf = foe => { const id = (foe.mv || []).find(x => (E.mv(x) || {}).e === HAZARD_EFF); return id != null ? E.mv(id).f : 'Toxic Spikes'; };
  // held items Knock Off takes for good (not a Mega Stone, a Z-Crystal or an item that's part of the Pokemon)
  const KNOCK_WORTH = /^(Leftovers|Black Sludge|Sitrus Berry|Lum Berry|Figy Berry|Wiki Berry|Mago Berry|Aguav Berry|Iapapa Berry|Choice (Band|Specs|Scarf)|Eviolite|Assault Vest|Life Orb|Rocky Helmet|Heavy-Duty Boots|Weakness Policy|Booster Energy|Expert Belt|Light Clay)$/;

  const STEP = 10;   // one verdict step (safe, ok, risky, lose), in points
  // what a job is worth in one fight: [points for each of their Pokemon it helps against, at most]. About one verdict
  // step at most: it decides between moves that do as well in the matchups, and never outweighs a matchup lost.
  const ROLE_PTS = { heal: [2.5, 10], setup: [4, 10], pivot: [2, 6], knock: [1, 4], counter: [1, 3] };
  const SPIN_PTS = 4, FAKE_PTS = 1.5, DRAIN_PTS = 0.5;
  /** What a moveset is worth in one fight (its Pokemon as it will be there, `at`; their `team`): each of their Pokemon
   *  handled the best way it can (duelPlan), ten points a verdict step, plus the damage its best hit does, less the
   *  cost of the hit it wins with (hitCost: misses, recoil). Then the jobs its moves do for the whole fight (roles):
   *  healing through Pokemon whose hits take under 45% (40% for Wish); beating or answering their Pokemon once they've
   *  set up; clearing the hazards they set; switching out from a faster Pokemon it can't beat; Knock Off on an item
   *  worth taking; Fake Out; Counter behind Sturdy or a Focus Sash; a little for a draining move.
   *  { x (the total), base (the matchups alone), roles, per (each matchup: duelPlan's answer, foe, x) }. */
  function fightValue(at, team, mv) {
    const s = Object.assign({}, at, { mv });
    const has = new Set(mv.map(roleOf).filter(Boolean));
    const heals = mv.filter(id => roleOf(id) === 'heal'), wishOnly = heals.length && heals.every(id => E.mv(id).e === WISH_EFF);
    const sturdy = s.ab === 'Sturdy' || (s.it && E.itemName(s.it) === 'Focus Sash');
    const counters = mv.filter(id => roleOf(id) === 'counter').map(id => E.mv(id).f);
    const n = { heal: 0, setup: 0, pivot: 0, knock: 0, counter: 0 };
    let base = 0;
    const per = [];
    for (const foe of team) {
      const mu = E.matchup(s, foe), t = mu.threat, tPct = t ? t.maxPct : 0;
      const P = duelPlan(s, foe, mv, undefined, mu);
      let dmg = 0;
      for (const d of mu.myHits) dmg = Math.max(dmg, Math.min(100, d.minPct) * (d.acc ? d.acc / 100 : 1));
      // a miss only matters as far as the matchup can be won
      const x = STEP * P.score + dmg / 25 - P.cost * (1 - P.risk);
      base += x;
      per.push(Object.assign({ foe: E.sp(foe.s).n, x }, P));
      if (heals.length && t && tPct < (wishOnly ? 40 : 45)) n.heal++;
      if (has.has('pivot') && t && mu.mySpeed < mu.theirSpeed && P.verdict === 'lose' && tPct < 100) n.pivot++;
      if (has.has('knock') && foe.it && KNOCK_WORTH.test(E.itemName(foe.it) || '')) n.knock++;
      if (counters.length && sturdy && t && tPct >= 100 && counters.some(c => (c === 'Counter' ? t.move.k === 'P' : c === 'Mirror Coat' ? t.move.k === 'S' : true))) n.counter++;
      const su = setupOf(foe);
      if (su && handlesSetup(s, foe, su, mv)) n.setup++;
    }
    const roles = {};
    for (const [k, c] of Object.entries(n)) if (c) roles[k] = Math.min(ROLE_PTS[k][1], ROLE_PTS[k][0] * c);
    if (has.has('spin') && team.some(setsHazards)) roles.spin = SPIN_PTS;
    if (has.has('fakeout')) roles.fakeout = FAKE_PTS;
    if (SIM && SIM.meta && mv.some(id => { const m = E.mv(id); return m && m.k !== 'X' && (SIM.meta(id) || {}).drain; })) roles.drain = DRAIN_PTS;
    return { x: base + Object.values(roles).reduce((a, b) => a + b, 0), base, roles, per };
  }
  /** What a moveset is worth over a horizon (horizon()): fightValue in each fight, weighted. v: the weighted total;
   *  near: the next fights alone; per: each matchup ({ bi, near, w } with duelPlan's answer); fights: each fight's
   *  { bi, near, w, x, roles }. */
  function movesValue(mv, H) {
    let v = 0, near = 0;
    const per = [], fights = [];
    for (const h of H) {
      const f = fightValue(h.at, h.team, mv);
      v += h.w * f.x;
      if (h.near) near += f.x;
      fights.push({ bi: h.bi, near: h.near, w: h.w, x: f.x, roles: f.roles });
      for (const p of f.per) per.push(Object.assign({ bi: h.bi, near: h.near, w: h.w }, p));
    }
    return { v, near, per, fights };
  }
  const EPS = 0.05;
  const pctTxt = r => (r <= 1e-9 ? '0%' : r < 0.01 ? '<1%' : Math.round(100 * r) + '%');
  /** What changes between two valuations of the same horizon, in words: their Pokemon handled better in the next fights
   *  (verdict or risk), and a count for the rest of the run. */
  function changeText(after, before, max) {
    const d = after.per.map((p, k) => ({ p, q: before.per[k], d: (VS[p.verdict] - p.risk) - (VS[before.per[k].verdict] - before.per[k].risk) }));
    const better = d.filter(x => x.p.near && x.d > 0.02).sort((x, y) => y.d - x.d);
    const say = x => `${D.bosses[x.p.bi].n}'s ${x.p.foe} (${x.q.verdict === x.p.verdict ? `${pctTxt(x.q.risk)} → ${pctTxt(x.p.risk)} risk` : `${x.q.verdict} → ${x.p.verdict}`})`;
    const far = d.filter(x => !x.p.near), up = far.filter(x => x.d > 0.02).length, down = far.filter(x => x.d < -0.02).length;
    return { better, near: better.slice(0, max || 3).map(say), farUp: up, farDown: down, say };
  }
  const farText = (up, down) => (up || down ? `Later in the run: better against ${up} of their Pokémon${down ? `, worse against ${down}` : ''}.` : '');
  /** The gain from `before` to `after`, less what comes from risk changes under 2% that change no verdict: those alone
   *  never swap a move. */
  function solidGain(after, before) {
    let g = after.v - before.v;
    after.per.forEach((p, k) => {
      const q = before.per[k];
      if (p.verdict === q.verdict && Math.abs(p.risk - q.risk) < 0.02) g -= p.w * STEP * (q.risk - p.risk);
    });
    return g;
  }
  /** A move's attack power as it compares within a type: power times accuracy (No Guard: always hits), Technician on
   *  60 or less; 0 for one whose power varies (Return). */
  function plainPower(id, spec) {
    const m = E.mv(id);
    if (!m || m.k === 'X' || !(m.p > 1)) return 0;
    const acc = spec.ab === 'No Guard' || !m.a ? 100 : m.a;
    return m.p * (spec.ab === 'Technician' && m.p <= 60 ? 1.5 : 1) * acc / 100;
  }
  /** A duplicate: an attack with no other job (nor draining) whose type and kind (physical, special) another of the
   *  moves it would keep has, at least as strongly (Air Slash beside Hurricane, Water Pulse beside Scald). */
  function isDuplicate(id, others, spec) {
    const m = E.mv(id);
    if (!m || m.k === 'X' || roleOf(id) || (SIM && SIM.meta && (SIM.meta(id) || {}).drain)) return false;
    const p = plainPower(id, spec);
    return p > 0 && others.some(o => { const n = E.mv(o); return o !== id && n && n.k === m.k && n.t === m.t && plainPower(o, spec) >= p; });
  }
  // the jobs that keep a move when it's the last one doing it (unless the new move does it too, or the swap gains a
  // verdict step in the next fights)
  const KEEP_ROLES = new Set(['heal', 'answer', 'pivot', 'spin', 'priority']);
  /** Whether forgetting `id` (and learning newId: the option `o`, a movesValue) gives up the last move doing a job: one
   *  of KEEP_ROLES, the only attack of one of its own types (its STAB), or the only super-effective hit on one of the
   *  next fights' Pokemon where that matchup gets worse without it. { role, foe?, bi? } or null. */
  function lastOfRole(id, known, newId, H, o, now) {
    const m = E.mv(id), rest = known.filter(x => x !== id), nm = E.mv(newId);
    const role = roleOf(id);
    if (KEEP_ROLES.has(role) && !rest.some(x => roleOf(x) === role) && roleOf(newId) !== role) return { role };
    if (m.k === 'X') return null;
    const types = (E.sp((H[0] && H[0].at.s) || 0) || {}).t || [];
    const sameType = x => { const k = E.mv(x); return !!k && k.k !== 'X' && k.t === m.t; };
    if (types.includes(m.t) && !rest.some(sameType) && !sameType(newId)) return { role: 'stab' };
    let k = 0;
    for (const h of H) {
      for (const foe of h.team) {
        const at = k++;
        if (!h.near) continue;
        const ft = (E.sp(foe.s) || {}).t || [];
        const se = x => { const z = E.mv(x); return z && z.k !== 'X' && E.typeEff(z.t, ft) > 1; };
        if (!se(id) || rest.some(se) || se(newId)) continue;
        const p = o.per[at], q = now.per[at];
        if ((VS[p.verdict] - p.risk) < (VS[q.verdict] - q.risk) - 0.02) return { role: 'se', foe: q.foe, bi: h.bi };
      }
    }
    return null;
  }
  // why codes: what decided a level-up move (the coach's own runs tune their weights by them)
  const WHY_OF_ROLE = { heal: 'HEAL', answer: 'SETUP_ANSWER', pivot: 'PIVOT', spin: 'HAZARDS', priority: 'PRIORITY' };
  const ROLE_KEY = { heal: 'heal', answer: 'setup', pivot: 'pivot', spin: 'spin' };
  const rolePts = (o, key) => o.fights.reduce((s, f) => s + f.w * (f.roles[key] || 0), 0);
  /** Whether a move tends to cost turns or miss: under 90% accuracy, a recharge or a charge turn. */
  function unreliable(id, spec) {
    const m = E.mv(id);
    if (!m || m.k === 'X') return null;
    if (m.e === RECHARGE_EFF) return 'recharge';
    if (CHARGE_EFF.has(m.e) && !(spec.it && E.itemName(spec.it) === 'Power Herb')) return 'charge';
    if (m.a > 0 && m.a < 90 && spec.ab !== 'No Guard') return 'miss';
    return null;
  }

  /** A move offered at level-up: is it worth a slot, and which move should go? Every way of fitting it in is judged over
   *  the next big fights (what it needs now) and the rest of the run (what lasts), at each fight's level cap, evolved as
   *  it will be, by movesValue: the matchups, what the hits cost, and the jobs moves do (healing, answers to set-up,
   *  hazards, pivoting). A move that does nothing (Splash) always makes way; so does one that never makes a difference
   *  here, for any move that does. Otherwise a swap needs a real gain (2 points, from the next fights or 3+ later
   *  matchups, not just small risk changes), the last move doing a job stays (unless the new one does it too, or the
   *  swap gains a verdict step in the next fights), and a duplicate goes first when it's about as good.
   *  opts: a number (how many fights count as "now", 3 by default) or { near, relearner (the Move Relearner is in your
   *  party menu: skipping or forgetting costs nothing) }.
   *  Returns { learn, forget, gain, reason, why (HEAL, SETUP_ANSWER, PRIORITY, PIVOT, HAZARDS, COVERAGE, RELIABLE,
   *  DUPLICATE, FIGHT; KNOWN, DEAD, FREE), boss (the deciding fight, or null), line (the advice in a few words),
   *  short (just the why of it) }. */
  function learnAdvice(spec, newId, fromBoss, opts) {
    const o = typeof opts === 'number' ? { near: opts } : Object.assign({}, opts || {});
    const known = (spec.mv || []).filter(id => E.mv(id));
    const nm = E.mv(newId);
    const back = o.relearner ? ' If you change your mind, the Move Relearner in your party menu teaches it back for free.'
      : o.relearner === false ? ' Skipping it isn\'t for good: the Move Relearner (the trial in Cerulean) can teach it later.' : '';
    if (!nm) return { learn: false, forget: null, reason: '', why: 'KNOWN', boss: null, line: '', short: '' };
    if (known.includes(newId)) return { learn: false, forget: null, reason: 'It already knows it.', why: 'KNOWN', boss: null, line: `It already knows ${nm.f}.`, short: 'it knows it already.' };
    if (deadMove(newId)) return { learn: false, forget: null, reason: `${nm.f} does nothing in a battle like these.`, why: 'DEAD', boss: null, line: `Skip ${nm.f}: it does nothing.`, short: 'it does nothing.' };
    if (known.length < 4) return { learn: true, forget: null, reason: 'It has a free move slot.', why: 'FREE', boss: null, line: `Learn ${nm.f}: a slot is free.`, short: 'a slot is free.' };
    const H = horizon(spec, fromBoss, o.near || 3);
    const dbl = H.some(h => h.near && h.dbl);
    const nearNames = [...new Set(H.filter(h => h.near).map(h => D.bosses[h.bi].n))];
    const names = nearNames.join(', ').replace(/, ([^,]*)$/, ' and $1');
    const now = movesValue(known, H);
    const options = known.map(id => Object.assign({ forget: id }, movesValue(known.filter(x => x !== id).concat(newId), H))).sort((a, b) => b.v - a.v);
    const mvF = id => E.mv(id).f;
    // the advice in a few words (line: "Learn Synthesis, forget Double-Edge: it heals."; short: "it heals.")
    const done = (r, line) => Object.assign(r, { line, short: line.slice(line.indexOf(': ') + 2), reason: (r.reason + back).trim() });
    // 1) a move that does nothing in battle always makes way
    const dead = known.filter(id => deadMove(id, dbl));
    if (dead.length) {
      const best = options.find(x => dead.includes(x.forget));
      return done({ learn: true, forget: best.forget, gain: best.v - now.v, dead: true, why: 'DEAD', boss: null,
        reason: `${mvF(best.forget)} does nothing in battle, so anything is better.` + ' ' + reasonOf(best, now, nm, '') }, `Learn ${nm.f}, forget ${mvF(best.forget)}: it does nothing.`);
    }
    // the last move doing a job stays, unless the new move does it too or the swap gains a verdict step now
    for (const x of options) x.keeps = lastOfRole(x.forget, known, newId, H, x, now);
    const allowed = options.filter(x => !x.keeps || x.near - now.near >= STEP);
    let best = allowed[0] || null;
    // a duplicate goes first when it's about as good
    const dup = allowed.find(x => isDuplicate(x.forget, known.filter(y => y !== x.forget).concat(newId), spec) && x.v >= best.v - 1.5);
    if (dup) best = dup;
    if (best) {
      const gain = best.v - now.v, solid = solidGain(best, now);
      const c = changeText(best, now);
      // 2) a move that never makes a difference in these fights makes way for one that does
      const lost = now.v - movesValue(known.filter(x => x !== best.forget), H).v;
      const never = weighable(best.forget) && lost <= EPS && gain > EPS && solid > EPS;
      // 3) otherwise only for a real gain: 2 points, from the next fights or from 3+ later matchups (or a straight
      // upgrade: the move it forgets is a weaker one of the new move's type and kind)
      const upgrade = isDuplicate(best.forget, [newId], spec);
      const real = gain >= 2 && solid >= 2 && (best.near - now.near >= 2 || c.farUp >= 3 || upgrade);
      if (never || real) {
        const w = whyLearn(best, now, newId, known, spec, H, c);
        const lead = never ? (E.mv(best.forget).k === 'X' && !roleOf(best.forget) ? `${mvF(best.forget)} never changes how a matchup goes in these fights.` : `${mvF(best.forget)} never makes a difference in these fights: another of its moves always does more.`)
          : w.why === 'DUPLICATE' ? `${nm.f} does ${mvF(best.forget)}'s job better.` : '';
        const tail = never || w.why === 'DUPLICATE' ? '' : ` ${mvF(best.forget)} matters least.`;
        return done({ learn: true, forget: best.forget, gain, why: w.why, boss: w.boss, reason: (reasonOf(best, now, nm, lead) + tail).trim() }, `Learn ${nm.f}, forget ${mvF(best.forget)}: ${w.words}`);
      }
    }
    // skip: why not
    const top = options[0], gain = best ? best.v - now.v : top.v - now.v;
    const flaky = unreliable(newId, spec);
    if (flaky) {
      const words = flaky === 'recharge' ? 'it needs a turn to recharge.' : flaky === 'charge' ? 'it needs a turn to charge.' : nm.a <= 50 ? 'it misses half the time.' : `it misses ${100 - nm.a}% of the time.`;
      const long = flaky === 'recharge' ? `${nm.f} leaves it a turn to recharge after each hit: a free hit for them.` : flaky === 'charge' ? `${nm.f} spends a turn charging before each hit: a free hit for them.` : `${nm.f} misses ${100 - nm.a}% of the time, and a miss in a Nuzlocke can cost the Pokémon.`;
      return done({ learn: false, forget: null, gain, why: 'RELIABLE', boss: null, reason: `${long} What it knows does about as well against ${names}.` }, `Skip ${nm.f}: ${words}`);
    }
    if (top.keeps && top.v - now.v >= 2 && (!best || top !== best)) {
      const k = top.keeps, kept = mvF(top.forget);
      const why = k.role === 'se' || k.role === 'stab' ? 'COVERAGE' : WHY_OF_ROLE[k.role] || 'FIGHT';
      const hz = H.find(h => h.near && h.team.some(setsHazards));
      const words = k.role === 'spin' && hz ? `keep ${kept}, ${D.bosses[hz.bi].n} sets ${hazardOf(hz.team.find(setsHazards))}.` : `keep ${kept}, ${keepWords(k, kept)}`;
      return done({ learn: false, forget: null, gain, why, boss: k.bi != null ? k.bi : hz && k.role === 'spin' ? hz.bi : null,
        reason: `${nm.f} would do more than ${kept}, but ${kept} ${keepWords(k, kept, true)}` }, `Skip ${nm.f}: ${words}`);
    }
    return done({ learn: false, forget: null, gain, why: 'FIGHT', boss: H[0] ? H[0].bi : null, reason: `What it knows already does as well against ${names}, and over the rest of the run.` },
      `Skip ${nm.f}: its moves already do as well.`);
  }
  /** Why a kept move stays, in words (short, or as the rest of a sentence). */
  function keepWords(k, kept, long) {
    const t = {
      heal: ['it heals.', 'is its only way to heal.'], answer: ['it stops set-up sweepers.', 'is its only answer to a Pokémon that has set up.'],
      pivot: ['it switches out safely.', 'is its only way to switch out safely.'], spin: ['it clears hazards.', 'is its only way to clear hazards.'],
      priority: ['it moves first.', 'is its only move that goes first.'], stab: ['its only move of its type.', 'is its only attack of its own type.'],
      se: [`it beats ${k.foe}.`, `is its only super-effective hit on ${k.bi != null ? D.bosses[k.bi].n + "'s " : ''}${k.foe}.`],
    }[k.role] || ['it does a job.', 'does a job nothing else does.'];
    return long ? t[1] : t[0];
  }
  /** Why a swap is worth it: the code, the deciding fight and a few words. The new move's job when that's where the
   *  gain comes from; else the matchup it turns in the next fights (moving first, a super-effective hit, or just the
   *  fight); else a duplicate swapped for a stronger move; else the fight later in the run that gains most. */
  function whyLearn(best, now, newId, known, spec, H, c) {
    const role = roleOf(newId), key = ROLE_KEY[role], gain = best.v - now.v, nm = E.mv(newId);
    if (key) {
      const rg = rolePts(best, key) - rolePts(now, key);
      const viaGain = role === 'heal' ? c.better.filter(x => x.p.via === newId).length : 0;
      if (rg >= Math.min(2, gain / 2) || viaGain) {
        const fb = best.fights.filter(f => f.near && (f.roles[key] || 0) > 0)[0] || best.fights.find(f => (f.roles[key] || 0) > 0);
        const boss = fb ? fb.bi : null;
        const words = role === 'heal' ? 'it heals.' : role === 'answer' ? 'stops set-up sweepers.' : role === 'pivot' ? 'switches out safely.'
          : `clears ${boss != null ? hazardOf(H.find(h => h.bi === boss).team.find(setsHazards)) : 'hazards'}.`;
        return { why: WHY_OF_ROLE[role], boss, words };
      }
    }
    const top = c.better.find(x => x.p.hit === newId) || c.better[0];
    if (top) {
      const boss = top.p.bi, foe = top.p.foe;
      if (top.p.hit === newId && (nm.r || 0) > 0) return { why: 'PRIORITY', boss, words: 'it moves first.' };
      const fs = H.find(h => h.bi === boss).team.find(t => E.sp(t.s).n === foe);
      if (top.p.hit === newId && fs && E.typeEff(nm.t, (E.sp(fs.s) || {}).t || []) > 1) return { why: 'COVERAGE', boss, words: `hits ${foe} hard.` };
      if (isDuplicate(best.forget, known.filter(y => y !== best.forget).concat(newId), spec)) return { why: 'DUPLICATE', boss, words: 'same type, stronger.' };
      return { why: 'FIGHT', boss, words: `better against ${D.bosses[boss].n}.` };
    }
    if (isDuplicate(best.forget, known.filter(y => y !== best.forget).concat(newId), spec)) return { why: 'DUPLICATE', boss: null, words: 'same type, stronger.' };
    let far = null;
    best.fights.forEach((f, k) => { const d = f.w * (f.x - now.fights[k].x); if (!far || d > far.d) far = { d, bi: f.bi }; });
    return { why: 'FIGHT', boss: far ? far.bi : null, words: far ? `better against ${D.bosses[far.bi].n}.` : 'better over the run.' };
  }
  /** The reason, in words: why the old move goes (lead), then the new move's job, then what changes against the next
   *  fights and later. */
  function reasonOf(best, now, nm, lead) {
    const c = changeText(best, now);
    const viaNew = c.better.filter(x => x.p.via === nm.i);
    const parts = [lead];
    const role = roleOf(nm.i), key = ROLE_KEY[role];
    if (key) {
      const nf = best.fights.filter(f => f.near && (f.roles[key] || 0) > (now.fights.find(g => g.bi === f.bi).roles[key] || 0));
      const who = [...new Set(nf.map(f => D.bosses[f.bi].n))];
      const list = who.join(', ').replace(/, ([^,]*)$/, ' and $1');
      if (who.length) parts.push(role === 'heal' ? `${nm.f} heals it back up between hits from ${list}'s Pokémon that hit for under half its HP.`
        : role === 'answer' ? `${nm.f} handles ${list}'s Pokémon that set up (they can sweep a team once boosted).`
        : role === 'pivot' ? `${nm.f} gets it out safely from faster Pokémon it can't beat (${list}).`
        : `${list} set${who.length > 1 ? '' : 's'} hazards: ${nm.f} clears them.`);
    }
    if (nm.k === 'X' && viaNew.length) parts.push(`${role === 'heal' ? `Healing once with ${nm.f}` : `Using ${nm.f} first`} makes ${viaNew.length === 1 ? 'a matchup' : viaNew.length + ' matchups'} safer: ${viaNew.slice(0, 3).map(c.say).join(', ')}.`);
    else if (c.near.length) parts.push(`With ${nm.f} instead of ${E.mv(best.forget).f}: ${c.near.join(', ')}.`);
    const f = farText(c.farUp, c.farDown);
    if (f) parts.push(f);
    return parts.filter(Boolean).join(' ');
  }
  /** Four moves for one fight from a pool: the best set (bestSet: coverage, then status and stat moves that turn
   *  matchups), then, while there's room, the moves it knows that still do something here, then anything else from the
   *  pool that does something. A move that does nothing never stays when anything else is there. */
  // fourFor's answers, by everything they depend on (the plan screen asks again on every render): the last 200
  const FOUR_MEMO = new Map();
  function fourFor(at, team, pool, known, dbl) {
    const key = JSON.stringify([at, team, pool, known, !!dbl]);
    const hit = FOUR_MEMO.get(key);
    if (hit) return hit.map(x => Object.assign({}, x));
    const set = fourForRaw(at, team, pool, known, dbl);
    FOUR_MEMO.set(key, set);
    if (FOUR_MEMO.size > 200) FOUR_MEMO.delete(FOUR_MEMO.keys().next().value);
    return set.map(x => Object.assign({}, x));
  }
  function fourForRaw(at, team, pool, known, dbl) {
    const set = bestSet(at, team, pool, true, new Set(known)).slice(0, 4);
    const has = id => set.some(x => x.id === id);
    const dmg = id => team.reduce((s, t) => { const d = E.damage(Object.assign({}, at, { mv: [id] }), t, id); return s + (d ? Math.min(100, d.minPct) * (d.acc ? d.acc / 100 : 1) : 0); }, 0);
    const rank = x => (E.mv(x.id).k !== 'X' ? 2000 + dmg(x.id) : weighable(x.id) ? 1000 : 500) + (known.includes(x.id) ? 5000 : 0);
    const rest = pool.filter(x => !has(x.id) && !deadMove(x.id, dbl)).map(x => ({ x, r: rank(x) })).sort((a, b) => b.r - a.r);
    for (const { x } of rest) { if (set.length >= 4) break; set.push(x); }
    // nothing else at all: keep what it knows (even Splash) rather than an empty slot
    for (const id of known) { if (set.length >= 4) break; if (!has(id)) set.push({ id, how: 'knows it' }); }
    return set;
  }
  /** When to learn what: the best four before each of the next big fights (level-up moves it has by then, old ones from
   *  the Move Relearner, your TMs: ownedTMs, or a function bossIndex → the TMs you'll have by that fight), what to replace
   *  (moves that do nothing first), and the level-up moves still to come. Then "for the run": the four that do the most
   *  over the rest of the run's big fights. */
  function movePlan(spec, fromBoss, ownedTMs, count) {
    const bosses = upcomingMajor(fromBoss, count || 3);
    const s = E.sp(spec.s);
    const tmsAt = typeof ownedTMs === 'function' ? ownedTMs : () => ownedTMs;
    const steps = [];
    let prev = (spec.mv || []).filter(id => E.mv(id));
    for (const bi of bosses) {
      const b = D.bosses[bi];
      const at = atFight(spec, bi);
      const team = E.bossTeam(bi, b.cap);
      const pool = available(Object.assign({}, at, { mv: prev }), at.lv, tmsAt(bi));
      const set = fourFor(at, team, pool, prev, !!b.dbl);
      const ids = set.map(x => x.id);
      const add = set.filter(x => !prev.includes(x.id));
      const drop = prev.filter(id => !ids.includes(id));
      steps.push({ boss: bi, cap: b.cap, as: at.s, set, add: add.map(x => ({ ...x, alreadyPassed: x.lv != null && x.lv <= spec.lv && !(spec.mv || []).includes(x.id) })), drop,
        dead: drop.filter(id => deadMove(id, !!b.dbl)) });
      prev = ids;
    }
    // level-up moves still to come (exact levels), with Hardcore bans marked
    const L = D.learn[spec.s];
    const upcoming = L ? L.l.filter(([lv, id]) => lv > spec.lv && E.mv(id)).map(([lv, id]) => ({ lv, id, banned: E.isBanned(id, s.g) })) : [];
    return { steps, upcoming };
  }
  /** The run ahead in a few snapshots: the best four at a few of the later big fights (evenly spread to the Champion),
   *  from what it learns by then and the TMs (tmsAt(bossIndex): the TMs you can have by that fight). Moves that keep
   *  coming back are the ones that make the run. */
  function runMoves(spec, fromBoss, tmsAt, snaps) {
    const all = upcomingMajor(fromBoss, 999);
    if (all.length < 2) return { snaps: [], core: [] };
    const n = Math.min(snaps || 3, all.length - 1);
    const picks = Array.from({ length: n }, (_, k) => all[Math.round((k + 1) * (all.length - 1) / n)]);
    const out = [], seen = new Map();
    for (const bi of [...new Set(picks)]) {
      const b = D.bosses[bi], at = atFight(spec, bi);
      const team = E.bossTeam(bi, b.cap);
      const L = D.learn[at.s];
      const pool = available(at, at.lv, tmsAt ? tmsAt(bi) : []);
      // what it learns by then (its own list, and the moves it knows now)
      const set = fourFor(at, team, pool, (spec.mv || []).filter(id => E.mv(id)), !!b.dbl);
      out.push({ boss: bi, cap: b.cap, as: at.s, set });
      for (const x of set) seen.set(x.id, (seen.get(x.id) || 0) + 1);
      void L;
    }
    const core = [...seen.entries()].filter(([, c]) => c >= 2).map(([id]) => id);
    return { snaps: out, core };
  }

  /** Moves, held items and natures for the Pokemon you bring to one fight, as the plan brings them (same levels),
   *  judged one on one against their team: safe 3, ok 2, risky 1, lose 0, minus the chance of fainting.
   *  specs: the six as they are. team: their team. pool: [[itemId, count], ...], the held items you have (what your
   *  Pokemon hold included). opts.moves: { key: [{ id, how, tm, lv, tutor }] }, the moves each can have for this fight
   *  (what it knows, old level-up moves from the Move Relearner, TMs you'll have, tutors); without it, moves stay.
   *  Moves first (they decide which item and nature help): a few swaps at a time from its strongest options, weighed the
   *  way level-up moves are (fightValue: the matchups, what the hits cost, the jobs moves do), each kept only for a real
   *  gain (2 points), and a move that does nothing (Splash) always goes. Then items: everyone starts empty-handed
   *  and the biggest gains get their item first, as many as you have of each; a Pokemon keeps what it holds when nothing
   *  does better and nobody needs it more. Then natures, with those moves and items, only where one makes a real
   *  difference to this fight (the Nature Change service is free, but it's still a trip).
   *  Returns { specs, changed, info: [{ key, nat, it, mv, natFrom, itFrom, mvFrom, teach, gNat, gIt, gMv }] }. */
  function planSetup(specs, team, pool, opts) {
    const o = Object.assign({ natGain: 0.3, itemGain: 0.15, moveGain: 0.2 }, opts || {});
    const foes = team.map(t => Object.assign({}, t, { entry: true }));
    const dbl = !!o.doubles;
    const memo = new Map();
    /** v: the matchup points; c: a finer tie-break, the damage it deals per hit minus the damage it takes (in HP). */
    const rate = (spec, nat, it, mv) => {
      mv = mv || spec.mv || [];
      const k = spec.key + '|' + nat + '|' + (it || 0) + '|' + mv.join('.');
      if (memo.has(k)) return memo.get(k);
      let s = Object.assign({}, spec, { nat, it: it || null, mv, entry: true });
      const mega = it && SIM && SIM.heldForm ? SIM.heldForm({ spec: s, item: it }) : null;
      if (mega) s = Object.assign(s, { s: mega, ab: (E.sp(mega).a || [])[0] || s.ab });
      let v = 0, c = 0;
      for (const t of foes) {
        const mu = E.matchup(s, t);
        v += VS[mu.verdict] - mu.risk;
        c += ((mu.best ? (mu.best.minPct + mu.best.maxPct) / 2 : 0) - (mu.threat ? mu.threat.maxPct : 0)) / 100;
      }
      const r = { v, c };
      memo.set(k, r);
      return r;
    };
    const score = (spec, nat, it, mv) => rate(spec, nat, it, mv).v;
    // the moves are weighed the way level-up moves are (fightValue, in verdict steps: the matchups, what the hits cost,
    // the jobs moves do), the finer tie-break as rate has it
    const mvMemo = new Map();
    const rateMv = (spec, mv) => {
      const k = spec.key + '|' + spec.nat + '|' + (spec.it || 0) + '|' + mv.join('.');
      if (mvMemo.has(k)) return mvMemo.get(k);
      let s = Object.assign({}, spec, { mv, entry: true });
      const mega = s.it && SIM && SIM.heldForm ? SIM.heldForm({ spec: s, item: s.it }) : null;
      if (mega) s = Object.assign(s, { s: mega, ab: (E.sp(mega).a || [])[0] || s.ab });
      const r = { v: fightValue(s, foes, mv).x / STEP, c: rate(spec, spec.nat, spec.it || null, mv).c };
      mvMemo.set(k, r);
      return r;
    };
    const better = (x, y) => (Math.abs(x.v - y.v) > 0.005 ? x.v > y.v : x.c > y.c + 0.002);
    const info = specs.map(sp => ({ key: sp.key, nat: sp.nat, it: sp.it || null, mv: (sp.mv || []).slice(), natFrom: sp.nat, itFrom: sp.it || null, mvFrom: (sp.mv || []).slice(), teach: [], gNat: 0, gIt: 0, gMv: 0 }));
    // 1) moves, with the item and nature it has: start from what it knows; swap in its strongest options a move at a time
    // (at most three changes), keeping a swap only for a real gain. A move that does nothing makes way for anything.
    const work = specs.map(sp => Object.assign({}, sp));
    if (o.moves) specs.forEach((sp, k) => {
      const list = (o.moves[sp.key] || []).filter(x => E.mv(x.id) && !deadMove(x.id, dbl));
      if (!list.length) return;
      const at = Object.assign({}, sp, { entry: true });
      // its strongest options here: the attacks that do the most to their team, the status and stat moves the
      // simulator plays, and the moves with a job (healing, phazing, pivoting, clearing hazards)
      const dmg = x => foes.reduce((s, t) => { const d = E.damage(Object.assign({}, at, { mv: [x.id] }), t, x.id); return s + (d ? Math.min(100, d.minPct) * (d.acc ? d.acc / 100 : 1) : 0); }, 0);
      const attacks = list.filter(x => E.mv(x.id).k !== 'X').map(x => ({ x, d: dmg(x) })).filter(y => y.d > 0).sort((p, q) => q.d - p.d).slice(0, 8).map(y => y.x);
      const status = list.filter(x => E.mv(x.id).k === 'X' && ((SIM && SIM.statusEffect && SIM.statusEffect(x.id)) || roleOf(x.id))).slice(0, 6);
      const cands = attacks.concat(status);
      let cur = (sp.mv || []).filter(id => E.mv(id));
      let curR = rateMv(sp, cur);
      const deadNow = () => cur.filter(id => deadMove(id, dbl));
      for (let round = 0; round < 3; round++) {
        let best = null;
        for (const c of cands) {
          if (cur.includes(c.id)) continue;
          const tries = cur.length < 4 ? [cur.concat(c.id)] : cur.map((id, j) => cur.slice(0, j).concat(c.id, cur.slice(j + 1)));
          for (const mv of tries) {
            const r = rateMv(sp, mv);
            const gone = cur.find(id => !mv.includes(id)) || null;
            const forced = gone != null && deadMove(gone, dbl);   // replacing Splash: any gain counts, even none
            const ok = forced ? r.v >= curR.v - 1e-9 : r.v - curR.v >= o.moveGain;
            if (ok && (!best || better(r, best.r) || (forced && !best.forced))) best = { mv, r, forced };
          }
        }
        if (!best && deadNow().length && cands.some(c => !cur.includes(c.id))) {
          // nothing gains, but a move that does nothing still goes: the best of what's left by the finer measure
          const d = deadNow()[0], j = cur.indexOf(d);
          for (const c of cands) {
            if (cur.includes(c.id)) continue;
            const mv = cur.slice(0, j).concat(c.id, cur.slice(j + 1)), r = rateMv(sp, mv);
            if (!best || better(r, best.r)) best = { mv, r, forced: true };
          }
        }
        if (!best) break;
        cur = best.mv; curR = best.r;
      }
      const from = (sp.mv || []).filter(id => E.mv(id));
      if (cur.join('.') !== from.join('.')) {
        const how = new Map(list.map(x => [x.id, x]));
        const added = cur.filter(id => !from.includes(id)), gone = from.filter(id => !cur.includes(id));
        info[k].mv = cur;
        info[k].teach = added.map((id, j) => Object.assign({ id, forget: gone[j] != null ? gone[j] : null }, how.get(id) || {}));
        info[k].gMv = curR.v - rateMv(sp, from).v;
        work[k] = Object.assign({}, sp, { mv: cur });
      }
    });
    // 2) held items across the six (handing one over is easier than a trip to change a nature), with their moves
    const left = new Map((pool || []).filter(([, c]) => c > 0));
    const ids = [...left.keys()];
    const none = work.map(sp => score(sp, sp.nat, null));
    const pairs = [];
    work.forEach((sp, k) => { if (!sp.keepItem) for (const id of ids) pairs.push({ k, id, g: score(sp, sp.nat, id) - none[k] + (id === sp.it ? 0.05 : 0) }); });
    pairs.sort((a, b) => b.g - a.g);
    // an item you want kept where it is (an Everstone on a Pokemon you've stopped evolving) stays put
    work.forEach(sp => { if (sp.keepItem && sp.it && left.get(sp.it) > 0) left.set(sp.it, left.get(sp.it) - 1); });
    const got = new Map();
    for (const x of pairs) {
      if (x.g < o.itemGain || got.has(x.k) || !(left.get(x.id) > 0)) continue;
      got.set(x.k, x.id); left.set(x.id, left.get(x.id) - 1);
    }
    work.forEach((sp, k) => {
      if (sp.keepItem) info[k].it = sp.it || null;
      else if (got.has(k)) info[k].it = got.get(k);
      else if (sp.it && !left.has(sp.it)) info[k].it = sp.it;   // something the advice doesn't weigh: leave it be
      else if (sp.it && left.get(sp.it) > 0) { info[k].it = sp.it; left.set(sp.it, left.get(sp.it) - 1); }
      else info[k].it = null;
      info[k].gIt = score(sp, sp.nat, info[k].it) - score(sp, sp.nat, sp.it || null);
    });
    // 3) natures, with the moves and items they'll have, where one still makes a real difference: the natures people use
    // (and the one it has); on a tie, one that doesn't lower Speed, then the finer measure, then the usual order
    const usual = CANDIDATE_NATURES;
    work.forEach((sp, k) => {
      const tries = usual.includes(sp.nat) || sp.nat == null ? usual : [sp.nat].concat(usual);
      const it = info[k].it, base = score(sp, sp.nat, it);
      let best = null;
      tries.forEach((n, order) => {
        const r = rate(sp, n, it), slow = (D.natures[n] || {}).d === 'spe' ? 1 : 0;
        const b2 = !best || (Math.abs(r.v - best.v) > 0.005 ? r.v > best.v : slow !== best.slow ? slow < best.slow : Math.abs(r.c - best.c) > 0.002 ? r.c > best.c : order < best.order);
        if (b2) best = { n, v: r.v, c: r.c, slow, order };
      });
      if (best && best.n !== sp.nat && best.v - base >= o.natGain) { info[k].nat = best.n; info[k].gNat = best.v - base; }
    });
    const changed = info.some(x => x.nat !== x.natFrom || x.it !== x.itFrom || x.mv.join('.') !== x.mvFrom.join('.'));
    return { changed, info, specs: specs.map((sp, k) => Object.assign({}, sp, { nat: info[k].nat, it: info[k].it, mv: info[k].mv })) };
  }

  return { natureAdvice, movePlan, runMoves, learnAdvice, available, bestSet, fourFor, upcomingMajor, setOrder, fightScore, setOptions, duelPlan, setValue, planSetup, evolvedBy, prepValue, deadMove, weighable, atFight, horizon, movesValue, fightValue, roleOf, setupOf, hitCost };
});
