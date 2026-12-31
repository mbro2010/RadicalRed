/* Replay a saved battle log (fightDoc in the coach/ scripts) through the simulator, one turn at a time from where the battle stood:
 *  - the AI: how likely the boss AI, as ported now, was to do what the boss did;
 *  - damage: whether each Pokemon's HP after the turn is inside the simulator's range for what happened (the lowest
 *    to the highest damage roll, with the misses, critical hits and turns lost that you reported);
 *  - order: whether the side you said moved first is the one the simulator moves first;
 *  - drift: whether the simulator still plays the turn the way it did during the battle.
 * Each turn is then played as you reported it, and HP, status, stat stages and who is out are set to what you saw (as
 * the live battle does), so every turn starts from the real position. Past runs (Battle logs) and
 * tools/replay_logs.js use it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createReplay = factory;
})(typeof self !== 'undefined' ? self : this, function createReplay(E, SIM) {
  'use strict';
  const D = E.D;
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const short = n => String(n || '').replace(/ \(.*\)$/, '');
  const speciesId = n => { const s = D.species.find(x => x && x.n === n) || D.species.find(x => x && norm(x.n) === norm(n)); return s ? s.i : null; };
  const moveId = n => { const m = D.moves.find(x => x && (x.f === n || x.n === n)) || D.moves.find(x => x && norm(x.f) === norm(n)); return m ? m.i : null; };
  const itemId = n => { if (!n) return null; for (const k in D.items) if (D.items[k] && D.items[k].n === n) return +k; for (const k in D.items) if (D.items[k] && norm(D.items[k].n) === norm(n)) return +k; return null; };   // (v169) "Silver Powder" is SilverPowder in the data
  const natId = n => { const i = D.natures.findIndex(x => x.n === n); return i >= 0 ? i : 0; };
  const FRUSTRATION = moveId('Frustration');
  const STAT_KEYS = ['atk', 'def', 'spa', 'spd', 'spe', 'acc', 'eva'];

  /** A logged Pokemon as a battle spec (the boss's get the map's weather and the AI flags, as bossTeam gives them). */
  function specOf(m, side, i, doc) {
    const s = speciesId(m.sp);
    if (s == null || !E.sp(s)) return null;
    const mv = (m.mv || []).map(moveId);
    if (mv.some(x => x == null)) return null;
    const o = { key: side + i, label: m.name || E.sp(s).n, s, lv: m.lv || 1, nat: natId(m.nat), ab: m.ab || (E.sp(s).a || [])[0] || null, it: itemId(m.it), mv };
    if (m.iv) o.iv = m.iv.slice();
    if (m.ev) o.ev = m.ev.slice();
    if (m.exact) o.exact = true;
    if (side === 'b') Object.assign(o, { fieldWx: doc.wx || null, ai: doc.ai != null ? doc.ai : 7, fr: mv.includes(FRUSTRATION) ? 0 : 255 });
    return o;
  }
  const splitLabel = s => { s = String(s || ''); const i = s.indexOf(': '); return i < 0 ? [null, s] : [s.slice(0, i), s.slice(i + 2)]; };
  const findMon = (team, name) => { let i = team.findIndex(m => short(m.name) === name || m.name === name); if (i < 0) i = team.findIndex(m => norm(short(m.name)) === norm(name)); return i; };
  /** "Lokix: Knock Off", "Pignite: switch to Staravia", "Z-Bloom Doom", "Round on Bibarel" (doubles) */
  function parseAct(st, side, label) {
    const [who, what] = splitLabel(label);
    if (!what || what === '—') return { who, a: null };
    const sw = /^switch to (.+)$/.exec(what);
    if (sw) { const to = findMon(st[side].team, sw[1]); return { who, a: to >= 0 ? { type: 'switch', to } : null }; }
    let txt = what, z = false, target = null;
    if (txt.startsWith('Z-') && moveId(txt) == null) { z = true; txt = txt.slice(2); }
    const on = / on (.+)$/.exec(txt);
    if (on && moveId(txt) == null) { target = on[1]; txt = txt.slice(0, on.index); }
    const id = moveId(txt);
    if (id == null) return { who, a: null };
    const a = { type: 'move', id };
    if (z) a.z = true;
    if (target && st.size > 1) for (const sd of ['a', 'p']) { const x = SIM.actives(st, sd).find(y => short(y.name) === target || y.name === target); if (x) { a.target = { side: sd, slot: x.slot }; break; } }
    return { who, a };
  }
  /** What the play-by-play says happened to each attacker: a miss, a critical hit, or a turn it couldn't move. */
  function outcomesOf(lines) {
    const out = new Map(); let last = null, m;
    for (const l of lines || []) {
      if ((m = /^(?:Your|Boss) (.+?) uses /.exec(l))) { last = m[1]; continue; }
      if ((m = /^(?:The opposing )?(.+?) used /.exec(l))) { last = m[1]; continue; }   // (v169) the game's own text
      if (l === 'A critical hit!' && last) { if (!out.has(last)) out.set(last, 'crit'); continue; }
      if ((m = /^(.+?)'s attack misses /.exec(l))) { out.set(m[1], 'miss'); continue; }
      if ((m = /^(?:The opposing )?(.+?)[’']s attack missed!$/.exec(l))) { out.set(m[1], 'miss'); continue; }
      if ((m = /^(?:The opposing )?(.+?) avoided the attack!$/.exec(l)) && last && last !== m[1]) { out.set(last, 'miss'); continue; }
      if ((m = /^(?:The opposing )?(.+?) is paralyzed! It can[’']t move!$/.exec(l))) { out.set(m[1], 'par'); continue; }
      if ((m = /^(.+?) is fast asleep\.$/.exec(l))) { out.set(m[1], 'slp'); continue; }
      if ((m = /^(.+?) flinched and couldn't move!$/.exec(l))) { out.set(m[1], 'flinch'); continue; }
      if ((m = /^(.+?) loses \d+% \(hurt itself in confusion\)$/.exec(l))) out.set(m[1], 'conf');
    }
    return out;
  }
  const keyOf = a => (!a ? '-' : a.type === 'switch' ? 's:' + a.to : (a.z ? 'z:' : 'm:') + a.id);
  const labelOf = (st, side, a) => (!a ? '—' : a.type === 'switch' ? 'switch to ' + short((st[side].team[a.to] || {}).name || '?') : (a.z ? 'Z-' : '') + ((E.mv(a.id) || {}).f || '?'));
  /** How often the boss AI picks each action here (its own luck: ties, random bonuses). Moves tied for the top score
   *  in a try share that try equally (the engine picks one of them at random), so a four-way tie reads as a quarter
   *  each, not as however the coin flips fell in a few tries. */
  function aiOdds(st, n) {
    const tally = new Map();
    const add = (a, p) => { const k = keyOf(a); const cur = tally.get(k) || { p: 0, a }; cur.p += p; tally.set(k, cur); };
    for (let i = 0; i < n; i++) {
      const probe = SIM.cloneState(st);
      probe.policies = st.policies;
      const a = st.policies.a.choose(probe, 'a', SIM.mulberry32(7919 * (st.turn + 1) + i), true, true);
      const sc = a && a.type === 'move' && Array.isArray(a.scores) ? a.scores.filter(x => x && x.id) : [];
      const top = sc.length ? Math.max(...sc.map(x => x.score)) : null;
      const tied = sc.filter(x => x.score === top);
      if (tied.length > 1 && tied.some(x => x.id === a.id)) for (const x of tied) add(x.id === a.id ? a : { type: 'move', id: x.id, z: false }, 1 / n / tied.length);
      else add(a, 1 / n);
    }
    return tally;
  }
  /** Who moves first by the simulator: priority, then speed (Trick Room turns speed around); 'tie' on equal speed. */
  function firstBySim(st, pa, aa) {
    const p = SIM.actives(st, 'p')[0], a = SIM.actives(st, 'a')[0];
    const pp = SIM.priorityOf(st, p, pa.id), ap = SIM.priorityOf(st, a, aa.id);
    const ps = SIM.speed(st, p), as = SIM.speed(st, a);
    let who;
    if (pp !== ap) who = pp > ap ? 'p' : 'a';
    else if (ps === as) who = 'tie';
    else who = (ps > as) !== !!st.trickRoom ? 'p' : 'a';
    return { who, ps, as, pp, ap, p, a };
  }
  /** Play the turn with these actions; whoever comes in after a faint or a pivot is who the log says came in. */
  function playWith(st, acts, t, dice) {
    const nx = SIM.cloneState(st);
    nx.opts.record = true;
    const outAfter = sd => ((t.out || {})[sd] || []);
    const ok = (s2, sd, to) => to != null && s2[sd].team[to] && !s2[sd].team[to].fainted && !s2[sd].slots.includes(to);
    const fixed = (sd, base) => ({
      chooseAll: () => acts[sd],
      choose: (s2, side, rng, e, pk, slot) => acts[sd][SIM.actives(s2, side).findIndex(x => x.slot === slot)] || acts[sd][0],
      replace: (s2, side, rng, why, slot) => { const to = outAfter(side)[slot || 0]; return ok(s2, side, to) ? to : base.replace(s2, side, rng, why, slot); },
      forced: (s2, side, slot) => { const to = outAfter(side)[slot || 0]; return ok(s2, side, to) ? to : null; },
    });
    nx.policies = { p: fixed('p', st.policies.p), a: fixed('a', st.policies.a) };
    const before = nx.log.length;
    SIM.playTurn(nx, dice);
    nx.policies = st.policies;
    return { nx, lines: nx.log.slice(before).map(l => l.text) };
  }
  const pctOf = m => (m.fainted ? 0 : 100 * m.hp / m.maxHp);
  const ALL16 = Array.from({ length: 16 }, (_, k) => k), ENDS = [0, 7, 15];
  /** The damage rolls to play a turn with: every roll for one side's hits and the lowest, middle and highest for the
   *  other's, both ways; only the middle when no one attacks. */
  function rollGrid(acts) {
    const hits = sd => (acts[sd] || []).some(a => a && a.type === 'move' && SIM.meta(a.id).cat !== 'X');
    const out = [], seen = new Set(), add = (p, a) => { const k = p + ',' + a; if (!seen.has(k)) { seen.add(k); out.push({ p, a }); } };
    const pr = hits('p') ? ALL16 : [7], ar = hits('a') ? ALL16 : [7];
    for (const p of pr) for (const a of (hits('a') ? ENDS : [7])) add(p, a);
    for (const a of ar) for (const p of (hits('p') ? ENDS : [7])) add(p, a);
    return out;
  }
  /** Set the battle to what the log says after the turn: HP, status, stat stages, who is out. */
  function correct(nx, t) {
    for (const sd of ['p', 'a']) ((t.hp || {})[sd] || []).forEach((pct, i) => {
      const m = nx[sd].team[i]; if (!m || pct == null) return;
      m.hp = Math.round(m.maxHp * pct / 100); if (pct > 0 && m.hp === 0) m.hp = 1;
      m.fainted = m.hp <= 0; if (m.fainted) m.status = '';
    });
    for (const sd of ['p', 'a']) nx[sd].team.forEach((m, i) => {
      if (m.fainted) return;
      const s = ((t.status || {})[sd] || [])[i] || '';
      if (s === (m.status || '')) return;
      if (s === 'slp') m.sleep = 2; else m.sleep = 0;
      if (s === 'tox') m.toxic = 0;
      m.status = s;
    });
    for (const sd of ['p', 'a']) {
      ((t.out || {})[sd] || []).forEach((to, k) => {
        const o = nx[sd].team[to]; if (!o || o.fainted || nx[sd].slots[k] === to) return;
        const was = nx[sd].slots[k]; if (nx[sd].team[was]) nx[sd].team[was].slot = null;
        nx[sd].slots[k] = to; o.slot = k;
      });
      SIM.actives(nx, sd).forEach((m, k) => {
        const txt = ((t.boosts || {})[sd] || [])[k] || '';
        const b = {}; for (const key of STAT_KEYS) b[key] = 0;
        for (const part of txt.split(/\s+/)) { const mm = /^([a-z]+)([+-]\d+)$/.exec(part); if (mm && mm[1] in b) b[mm[1]] = +mm[2]; }
        m.boosts = b;
      });
    }
    if (!nx.p.team.some(m => !m.fainted)) { nx.over = true; nx.winner = 'a'; }
    else if (!nx.a.team.some(m => !m.fainted)) { nx.over = true; nx.winner = 'p'; }
    else { nx.over = false; nx.winner = null; }
  }

  /** Check one saved battle. Returns { ok, why, turns, ai, dmg, order, drift } (see the top of this file). */
  function check(doc, opts) {
    const o = Object.assign({ samples: 24, slack: 1.5 }, opts || {});
    const res = { ok: false, why: '', fight: doc.fight || '?', turns: 0, ai: { n: 0, top: 0, possible: 0, miss: 0, list: [] }, dmg: { n: 0, ok: 0, list: [] }, order: { n: 0, ok: 0, list: [] }, drift: [] };
    const you = (doc.you || []).map((m, i) => specOf(m, 'p', i, doc)), foe = (doc.foe || []).map((m, i) => specOf(m, 'b', i, doc));
    if (!you.length || !foe.length || you.concat(foe).some(x => !x)) { res.why = 'a Pokémon or move in this log isn’t in the game data'; return res; }
    const turns = doc.turns || [];
    if (!turns.length) { res.why = 'no turns'; return res; }
    const doubles = !!doc.doubles;
    // the leads: who acted on turn 1
    const leadOf = (labels, team) => (labels || []).map(l => findMon(team, splitLabel(l)[0])).filter(i => i >= 0);
    const pl = leadOf(turns[0].you, you.map(s => ({ name: s.label })));
    let st = SIM.newBattle(you, foe, { doubles, lead: doubles ? pl : (pl[0] || 0), record: true });
    st.policies = { p: doubles ? SIM.doublesPlanner() : SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(st, SIM.expectedDice());
    for (const t of turns) {
      if (st.over) break;
      asLogged(st, t, t === turns[0]);
      // what each side did, in slot order
      const acts = { p: [], a: [] };
      let unread = null; const silent = {};
      for (const sd of ['p', 'a']) {
        const labels = (sd === 'p' ? t.you : t.foe) || [];
        SIM.actives(st, sd).forEach((m, k) => {
          const x = parseAct(st, sd, labels[k]);
          // (v169) knocked out before it could act: the log has nothing for it (whatever it meant to do, it didn't)
          if (!x.a && !labels[k] && !doubles && ((t.hp || {})[sd] || [])[st[sd].team.indexOf(m)] === 0) { const w = parseAct(st, sd, sd === 'a' ? (t.pred || [])[0] : null).a || { type: 'move', id: m.moves[0].id != null ? m.moves[0].id : m.moves[0] }; acts[sd][k] = w; silent[sd] = true; return; }
          if (!x.a) { unread = unread || labels[k] || '(nothing)'; return; }
          acts[sd][k] = x.a;
        });
      }
      if (unread) { res.why = `turn ${t.t}: couldn’t read “${unread}”`; break; }
      // what the play-by-play says happened (misses, critical hits, turns lost)
      const oc = outcomesOf(t.lines);
      for (const sd of ['p', 'a']) SIM.actives(st, sd).forEach((m, k) => { const f = oc.get(m.name) || oc.get(short(m.name)); if (f && acts[sd][k]) acts[sd][k] = Object.assign({}, acts[sd][k], { outcome: f }); });
      res.turns++;
      // the AI: would it have done that?
      if (!doubles && acts.a[0] && !silent.a) {
        const odds = aiOdds(st, o.samples), k = keyOf(acts.a[0]);
        const ranked = [...odds.entries()].sort((x, y) => y[1].p - x[1].p);
        const p = (odds.get(k) || { p: 0 }).p, topP = ranked.length ? ranked[0][1].p : 0;
        const kind = p > 0 && p >= topP - 1e-9 ? 'top' : p >= 0.1 ? 'possible' : 'miss';
        res.ai.n++; res.ai[kind]++;
        if (kind !== 'top') res.ai.list.push({ t: t.t, mon: short(SIM.actives(st, 'a')[0].name), did: labelOf(st, 'a', acts.a[0]), p, top: ranked.length ? labelOf(st, 'a', ranked[0][1].a) : '—', topP, kind, then: (t.pred || [])[0] || null });
      }
      // who moved first
      if (!doubles && t.first && acts.p[0] && acts.a[0] && acts.p[0].type === 'move' && acts.a[0].type === 'move') {
        const f = firstBySim(st, acts.p[0], acts.a[0]);
        const quick = m => ['Quick Claw', 'Custap Berry'].includes(E.itemName(m.item) || '') || m.ability === 'Quick Draw';
        const ok = f.who === 'tie' || f.who === t.first || quick(t.first === 'p' ? f.p : f.a);
        res.order.n++; if (ok) res.order.ok++;
        else res.order.list.push({ t: t.t, said: t.first, sim: f.who, you: short(f.p.name), foe: short(f.a.name), speeds: [f.ps, f.as], pri: [f.pp, f.ap] });
      }
      // damage: the log's HP against every damage roll of the hits it took (16), with its own side's lowest, middle
      // and highest (for drain and recoil). A berry at half HP or a drain makes the end of a turn uneven in the roll,
      // so each roll is played out.
      const runs = rollGrid(acts).map(r => playWith(st, acts, t, SIM.expectedDice(r)).nx);
      for (const sd of ['p', 'a']) st[sd].team.forEach((m0, i) => {
        const after = ((t.hp || {})[sd] || [])[i];
        if (after == null || m0.fainted) return;
        const was = pctOf(m0), hps = runs.map(nx => pctOf(nx[sd].team[i]));
        const top = Math.max(...hps), bottom = Math.min(...hps);
        if (Math.abs(after - was) < 0.5 && Math.abs(top - was) < 0.5 && Math.abs(bottom - was) < 0.5) return;   // untouched
        res.dmg.n++;
        if (after >= bottom - o.slack && after <= top + o.slack) { res.dmg.ok++; return; }
        res.dmg.list.push({ t: t.t, side: sd, mon: short(m0.name), was: Math.round(was), after, range: [Math.round(bottom), Math.round(top)], more: after < bottom });
      });
      // drift: does the simulator still play this turn the way it did then (average rolls)?
      const mid = playWith(st, acts, t, SIM.expectedDice());
      if (t.sim) for (const sd of ['p', 'a']) mid.nx[sd].team.forEach((m, i) => {
        const then = (t.sim[sd] || [])[i], now = Math.round(pctOf(m));
        if (then != null && Math.abs(then - now) > 2) res.drift.push({ t: t.t, side: sd, mon: short(m.name), then, now });
      });
      // on to the next turn from what really happened
      const nx = mid.nx;
      correct(nx, t);
      st = nx;
    }
    res.ok = !res.why;
    return res;
  }
  /** (v169) Where the turn began, as the log has it: at what HP it went in (the first turn: later ones have the turn before's end), and with which status and stat changes ("+1 Atk, -2 Def").
   *  The replay had to work those out itself, and one miss (a Growl's drop, a party that didn't start full) spoiled every
   *  damage range after it. */
  const STAGE = { Atk: 'atk', Def: 'def', SpA: 'spa', SpD: 'spd', Spe: 'spe', Acc: 'acc', Eva: 'eva' };
  function asLogged(st, t, first) {
    for (const sd of ['p', 'a']) ((t.start || {})[sd] || []).forEach((s, k) => {
      const m = SIM.actives(st, sd)[k]; if (!s || !m || norm(short(m.name)) !== norm(short(s.n))) return;
      if (s.st !== undefined || s.b !== undefined || s.hp != null) { const w = s.st || ''; if (w !== (m.status || '')) { m.status = w; if (w === 'slp') m.sleep = 2; if (w === 'tox') m.toxic = 0; } }
      if (first && s.hp > 0) m.hp = Math.max(1, Math.round(m.maxHp * s.hp / 100));
      for (const x in m.boosts) m.boosts[x] = 0;
      for (const [, n, w] of String(s.b || '').matchAll(/([+-]\d) (\w+)/g)) if (STAGE[w]) m.boosts[STAGE[w]] = +n;
    });
  }
  /** One line per part: "The AI: 9 of 12 its first pick (2 possible, 1 it wouldn't make) · ..." */
  function summary(r) {
    if (!r.ok && !r.turns) return 'Couldn’t replay this one: ' + r.why + '.';
    const bits = [];
    if (r.ai.n) bits.push(`The AI: ${r.ai.top} of ${r.ai.n} moves were its first pick${r.ai.possible ? `, ${r.ai.possible} more it makes sometimes` : ''}${r.ai.miss ? `, ${r.ai.miss} it wouldn't make` : ''}`);
    if (r.dmg.n) bits.push(`Damage: ${r.dmg.ok} of ${r.dmg.n} inside the simulator's range`);
    if (r.order.n) bits.push(`Who moved first: ${r.order.ok} of ${r.order.n} as the simulator has it`);
    if (r.drift.length) bits.push(`${r.drift.length} HP the simulator now works out differently than during the battle`);
    return bits.join(' · ') + (r.why ? ` (stopped at ${r.why})` : '');
  }
  /** The mismatches as plain lines. */
  function details(r) {
    const out = [];
    for (const x of r.ai.list) out.push(`Turn ${x.t}: ${x.mon} used ${x.did}; the AI ${x.p > 0 ? `does that ${Math.round(100 * x.p)}% of the time` : 'never does that'} here, and ${x.top} ${Math.round(100 * x.topP)}%.`);
    for (const x of r.dmg.list) out.push(`Turn ${x.t}: ${x.side === 'p' ? 'your' : 'their'} ${x.mon} went from ${x.was}% to ${x.after}%; the simulator has ${x.range[0]}–${x.range[1]}% for what happened${x.more ? ' (it took more: a critical hit, or a hit the simulator doesn’t expect)' : ' (it took less)'}.`);
    for (const x of r.order.list) out.push(`Turn ${x.t}: ${x.said === 'p' ? `your ${x.you}` : `their ${x.foe}`} moved first; the simulator has ${x.sim === 'p' ? `your ${x.you}` : `their ${x.foe}`} first (Speed ${x.speeds[0]} vs ${x.speeds[1]}${x.pri[0] !== x.pri[1] ? `, priority ${x.pri[0]} vs ${x.pri[1]}` : ''}).`);
    for (const x of r.drift) out.push(`Turn ${x.t}: ${x.side === 'p' ? 'your' : 'their'} ${x.mon} expected at ${x.now}% now, ${x.then}% during the battle.`);
    return out;
  }
  return { check, summary, details, parseAct, outcomesOf, specOf, aiOdds };
});
