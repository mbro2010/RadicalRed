  // ---------------- (v147) the deeper search behind a quick plan, and how sure the pick is ----------------
  // "Can think harder just be the default? Like if it's better why not use it?" and, for what best means, "Nobody
  // faints". So a press on Plan it gives the quick plan as before, good to use at once, and then goes on by itself: a few
  // searches on other dice, and a playoff between their best teams and the plan you have (SIM.planDeep), counted by the
  // battles nobody faints in. Nothing starts without that press ("press first", Dec 14), and it's left out when the quick
  // plan is safe already. The plan on the screen changes only for a clearly better team, never in a battle or while the
  // Coach sets your party up, and once you've set up for it the better team is an offer, not a swap. It stops for the
  // fight itself, for another plan, and when you say so. Singles only: doubles odds run high, so they stay an estimate.
  const DEEP_SAFE = 0.97;   // this often nobody faints: nothing worth a longer search
  const deepSafe = res => !!(res && res.odds && res.odds.pNoLoss >= DEEP_SAFE);
  /** A plan the deeper search can work on (or carry on with, after a stop or a reload; another round is on new dice). */
  const deepCan = res => !!(res && res.odds && !planNoTM(res).length && !res.doubles && !res.better && !S.example && !workerBroken && typeof Worker !== 'undefined');
  const deepOn = bi => !!(S.deep && (bi == null || S.deep.bi === bi));
  const deepName = bi => (D.bosses[bi] || {}).n || null;
  /** The plan you have, in this roster, its changes counted as made. Null when one of its six is gone. */
  function planKept(old, roster) {
    if (!old || !planFits(old) || planNoTM(old).length) return null;   // (v158) nor when it teaches a TM you don't have
    try {
      const at = i => roster.findIndex(r => r.key === (old.roster[i] || {}).key);
      const idxs = old.lineup.map(at), lead = old.doubles ? [].concat(old.lead).map(at) : at(old.lead), specs = plannedSpecs(old);
      return idxs.every(i => i >= 0) && [].concat(lead).every(i => i >= 0) && specs.every(Boolean) ? { idxs, specs, lead } : null;
    } catch (e) { return null; }
  }
  /** Starts the deeper search on a plan (key, bi: its fight). Returns its promise, or null when there's nothing to do. */
  function deepStart(key, bi, res) {
    if (S.deep && S.deep.key === key) return null;
    if (!deepCan(res) || S.plans[key] !== res || S.planning || !theWorker()) return null;
    deepStop('replaced');
    const back = S.planBoss; S.planBoss = bi;
    let I, keep, basis = '', opts;
    try {
      I = planInputs(); keep = planKept(res, I.roster); basis = planBasis();
      opts = Object.assign({}, fightOpts(bi), { pool: setupPool(), moves: movePools(I.roster), keep, round: res.rounds || 0, mode: modeNow(), cleared: !!S.run.postgame });
      I = Object.assign(I, { pbi: bi, basis, capped: planCapped(I.roster), inputs: planInputsKey() });
    } finally { S.planBoss = back; }
    if (!keep) return null;
    const J = S.deep = { key, bi, res, frac: 0, text: '', ctl: {}, at: Date.now(), hold: false, done: null };
    J.tick = setInterval(() => deepTick(J), 1000);
    runLog('deep', { f: deepName(bi), clean: Math.round(100 * res.odds.pNoLoss) });
    return inWorker({ kind: 'deep', specs: I.specs, team: I.team, opts }, (frac, text) => { J.frac = frac; J.text = text; }, () => { throw new Error('no worker'); }, J.ctl)
      .then(r => { J.done = r; J.I = I; J.frac = 1; deepTick(J); }, e => { if (S.deep === J) { deepEnd(J); runLog('deepStop', { f: deepName(bi), why: String((e && e.message) || e).slice(0, 80) }); deepAfter(J); } });
  }
  /** Every second while it runs: it waits while a battle is on, stops for the fight it's for, and its answer goes on the
   *  plan once neither a battle nor a set-up is going on. */
  function deepTick(J) {
    if (S.deep !== J) return;
    if (S.plans[J.key] !== J.res || !planFits(J.res) || planNoTM(J.res).length) { deepStop('the plan is gone'); return; }
    const B = typeof GL !== 'undefined' && GL.battle;
    if (B && B.t && B.t.b && B.t.b.i === J.bi) { deepStop('the fight began'); return; }
    if (!!B !== J.hold) { J.hold = !!B; deepHold(J.hold); }
    const pct = Math.round(100 * J.frac) + (J.hold ? 'h' : '');
    if (pct !== J.said) {
      J.said = pct;
      const t = sureText(J.res, J.bi); document.querySelectorAll('[data-sure]').forEach(x => { if (S.planBoss === J.bi) x.textContent = t; });
      if (typeof paintSoon === 'function') paintSoon();
    }
    if (J.done && !B && !setupBusy()) { deepEnd(J); deepApply(J); deepAfter(J); }
  }
  function deepHold(on) { try { if (planWorker) planWorker.postMessage({ hold: on }); } catch (e) { /* no worker */ } }
  function deepEnd(J) { clearInterval(J.tick); if (J.hold) deepHold(false); if (S.deep === J) S.deep = null; }
  /** Stops it (another plan, the fight, your button). The plan you have stays as it is. */
  function deepStop(why) {
    const J = S.deep; if (!J) return false;
    deepEnd(J);
    if (J.ctl.cancel) J.ctl.cancel();
    runLog('deepStop', { f: deepName(J.bi), why, at: Math.round(100 * J.frac), secs: Math.round((Date.now() - J.at) / 1000) });
    if (typeof paintSoon === 'function') paintSoon(true);
    return true;
  }
  /** What waits for the pick to settle: a TM worth fetching, a catch that would help. */
  function deepAfter(J) {
    const res = S.plans[J.key];
    if (res) { tmTipSoon(J.bi, res); if (typeof catchSoon === 'function' && holdOff((res.odds || {}).pWin)) catchSoon(J.bi); }
    if (typeof paintSoon === 'function') paintSoon(true);
    if (S.screen === 'run' || S.screen === 'fight') render();
  }
  function deepApply(J) {
    const { key, bi, res, I } = J, r = J.done, o0 = res.odds, was = r.keptVs && r.keptVs.kept ? r.keptVs.kept : { pWin: o0.pWin, pNoLoss: o0.pNoLoss };
    const secs = Math.round((Date.now() - J.at) / 1000), S0 = r.sure || {}, nm = (rs, i) => ((rs[i] || {}).key || null);
    // the other six it was weighed against, by key: the roster's order can change
    const rival = S0.rival ? { keys: S0.rival.lineup.map(i => nm(I.roster, i)), odds: S0.rival.odds } : null;
    const sure = { state: S0.state, teams: S0.teams, sixes: S0.sixes, searches: S0.searches, n: S0.n, gap: S0.gap ? S0.gap.mean : null, rival };
    if (r.kept) {
      Object.assign(res, { odds: r.odds, script: r.script, battles: (res.battles || 0) + r.battles, sure, deep: true, rounds: (res.rounds || 0) + 1, up: null, close: (res.close || []).filter(c => c.kind === 'lead'), baseOdds: null, gain: null, tried: null });
      delete res.better;
      keepPlan(bi, res);
    } else {
      const neu = planMade(r, I);
      Object.assign(neu, { sure, deep: true, rounds: (res.rounds || 0) + 1, keptVs: null, up: { from: was.pNoLoss, fromWin: was.pWin, keys: res.lineup.map(i => nm(res.roster, i)) } });
      // you've begun setting up for the plan you have: the better team is yours to take
      if (res.begun) { res.better = neu; res.deep = true; }
      else { S.plans[key] = neu; keepPlan(bi, neu); planLog(neu, bi, {}); PWATCH.bi = null; planWatch(); }
    }
    runLog('deepDone', { f: deepName(bi), kept: !!r.kept, offered: !r.kept && !!res.begun, was: Math.round(100 * was.pNoLoss), clean: Math.round(100 * r.odds.pNoLoss), win: Math.round(100 * r.odds.pWin), sure: sure.state, teams: sure.teams, n: sure.n, secs });
  }
  /** Your yes to the better team found after you'd begun setting up. */
  function deepTake(bi) {
    const key = planKeyFor(bi), res = key ? S.plans[key] : null, neu = res && res.better;
    if (!neu || GL.battle || setupBusy()) { if (neu) flash('Once the Coach is done with your game: then press it again.'); return; }
    delete res.better;
    S.plans[key] = neu; keepPlan(bi, neu); GL.setupLast = null;
    runLog('deepTake', { f: deepName(bi) }); planLog(neu, bi, {});
    PWATCH.bi = null; planWatch();
    if (typeof paintSoon === 'function') paintSoon(true);
    if (S.screen === 'run' || S.screen === 'fight') render();
  }
  /** The one line on how sure the pick is (plain text; '' when there's nothing to say). */
  function sureText(res, bi) {
    if (!res || !res.odds) return '';
    const pc = v => Math.round(100 * (v || 0));
    if (deepOn(bi) && S.deep.res === res) return `Looking for a better team: ${pc(S.deep.frac)}%${S.deep.hold ? ', waiting for this battle' : ''}. This plan is good to use now.`;
    const sixOf = x => x.lineup.map(i => (x.roster[i] || {}).key).sort().join();
    // what it's better at: nobody faints, or (level there) the fight won more often
    const gain = (o, u) => pc(o.pNoLoss) > pc(u.from) ? ['nobody faints', pc(o.pNoLoss), pc(u.from)] : ['you win', pc(o.pWin), pc(u.fromWin)];
    if (res.better) { const g = gain(res.better.odds, res.better.up); return `${sixOf(res.better) === sixOf(res) ? 'A better way to set up these six turned up' : 'A better team turned up'}: ${g[0]} ${g[1]}% of the time, against ${g[2]}% with this one.`; }
    if (res.doubles) return 'An estimate: in doubles the real odds are often lower.';
    const s = res.sure; if (!s) return '';
    const live = new Map(S.roster.map(m => [m.key, m])), nameOf = k => (live.has(k) ? planShort(live.get(k), res) : '?'), mine = res.lineup.map(i => (res.roster[i] || {}).key);
    const swap = keys => { const inn = keys.filter(k => !mine.includes(k)), out = mine.filter(k => !keys.includes(k)); return inn.length ? `${listAnd(inn.map(nameOf))} instead of ${listAnd(out.map(nameOf))}` : ''; };
    const G = res.up ? gain(res.odds, res.up) : null, up = G ? `${res.up.keys.slice().sort().join() === mine.slice().sort().join() ? 'Better set-up for the same six found' : 'Better team found'}: ${G[0]} ${G[1]}% of the time, up from ${G[2]}%. ` : '';
    if (s.state === 'only' && res.roster.length <= res.lineup.length) return up.trim();   // nobody on the bench: nothing to be sure of
    if (s.state === 'only') return `${up}Clear pick: all ${s.searches} searches came back to these ${res.lineup.length === 6 ? 'six' : res.lineup.length}.`;
    if (s.state === 'clear') { const g = Math.round(100 * (s.gap || 0)); return `${up}Clear pick: the best of ${s.teams} teams${g > 0 ? `, ${g} point${g === 1 ? '' : 's'} ahead of the next six` : ''}.`; }
    const alt = s.rival ? swap(s.rival.keys) : '', w = s.rival && s.rival.odds.pWin - res.odds.pWin;
    // another one that wins more often and has a faint more often: a trade, and yours to make
    if (alt && w > 0.02 && res.odds.pNoLoss - s.rival.odds.pNoLoss > 0.02) return `${up}Best for nobody faints, ${pc(res.odds.pNoLoss)}% of the time. ${alt} wins more often (${pc(s.rival.odds.pWin)}% against ${pc(res.odds.pWin)}%), but there nobody faints only ${pc(s.rival.odds.pNoLoss)}% of the time.`;
    return `${up}Too close to call: ${alt ? `${alt} did about as well (${pc(s.rival.odds.pNoLoss)}% to ${pc(res.odds.pNoLoss)}%)` : 'another six did about as well'}. Either is fine.`;
  }
  /** The same in two or three words, for a title ('' when there's nothing to say, or it's a safe plan). */
  function sureShort(res, bi) {
    if (!res || !res.odds || res.doubles) return '';
    return deepOn(bi) && S.deep.res === res ? 'still looking' : res.better || !res.sure ? '' : { clear: 'clear pick', only: 'clear pick', close: 'close call' }[res.sure.state] || '';
  }
  /** What you can do about it: { pc (the button), t (its word), sub (what it means), main } or null: take the better team;
   *  stop looking; look further (after a stop or a reload). */
  function deepChoice(res, bi) {
    if (!res || !res.odds || planNoTM(res).length) return null;
    if (deepOn(bi) && S.deep.res === res) return { pc: 'deepstop', t: 'Stop looking', sub: 'For a better team' };
    if (res.better) return { pc: 'better', t: 'Use the better team', sub: 'Found since you set up', main: true };
    if (deepSafe(res) || (!deepCan(res) && res.harder)) return null;
    // once it's done, another round (new dice) only where there's still something to win
    return res.deep && res.odds.pNoLoss >= 0.9 ? null : { pc: 'harder', t: 'Think harder', sub: deepCan(res) ? 'Looks again while you play' : 'Takes 2 to 3 times as long' };
  }
  /** It as a button. */
  function deepButtons(res, bi, cls) {
    const c = deepChoice(res, bi); if (!c) return '';
    return `<button class="btn ${cls || ''}${c.main ? ' primary' : ' ghost'}" data-pc="${c.pc}" data-bi="${bi}"${S.planning ? ' disabled' : ''}>${c.t}</button>`;
  }
