/* Nuzlocke Coach UI (8 of 14): the live battle: the log, the Coach's checked pick, the turn report.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- PLAY IT LIVE: turn by turn, with the AI check ----------------
  const pctOf = m => Math.round(100 * m.hp / m.maxHp);
  const pctExact = m => 100 * m.hp / m.maxHp;   // the report keeps your HP exact (you see the numbers in the game)
  function liveStart(bi, lead) {
    const b = D.bosses[bi];
    const doubles = !!b.dbl;
    const mine = party().length ? party() : alive();
    const specs = mine.map(m => specOf(m, { label: monName(m) }));
    const top = Math.max(...mine.map(m => m.lv));
    const bossSpecs = E.bossTeam(bi, top).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
    const st = SIM.newBattle(specs, bossSpecs, { doubles, lead, record: true });
    // (v87) what this trainer's Pokémon did in your earlier runs
    st.a.team.forEach(m => { m.habit = SIM.priorHabit(habitTally(modeNow(), b.id, m.name), m.moves); });
    st.policies = { p: doubles ? SIM.doublesPlanner() : SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(st, SIM.expectedDice());
    // the opening plays on the battle screen: an empty field, then both sides send out their leads
    const intro = { p: [], a: [], pl: st.p.team.map(() => 1), al: st.a.team.map(() => 1) };
    if (S.live) dropLive('ended');   // starting a battle ends the one before (its log is kept)
    S.live = { bi, doubles, st, step: 'choose', turns: [], checks: [], next: null, pred: null, anim: { from: intro, lines: st.log.slice(), intro: true } };
    S.live.head = fightHead(S.live);
  }
  // ---------------- the battle log: every live battle, turn by turn, saved to your account ----------------
  /** The log's header, taken when the battle starts: the run, the fight, its weather and AI, and both teams as the
   *  Coach has them (species, level, nature, ability, item, moves, and the stats you entered). */
  function fightHead(L) {
    const b = D.bosses[L.bi], st = L.st, now = Date.now();
    const team = sd => st[sd].team.map(m => {
      const s = m.spec || {};
      const o = { name: m.name, sp: (E.sp(s.s) || {}).n || '?', lv: s.lv, nat: (D.natures[s.nat] || {}).n || null, ab: m.ability || null,
        it: s.it ? E.itemName(s.it) || null : null, mv: (s.mv || []).map(id => (E.mv(id) || {}).f || '?'), hp: m.maxHp };
      if (s.iv) o.iv = s.iv.slice();
      if (s.ev) o.ev = s.ev.slice();
      if (s.exact) o.exact = true;
      return o;
    });
    const ai = (st.a.team[0] && st.a.team[0].spec || {}).ai;
    return { key: now + '-r' + (S.run.no || 0), v: 1, run: S.run.no || null, mode: modeNow(), fight: b.n, cls: b.cls || null, bi: L.bi, tid: b.id != null ? b.id : null,
      route: !!b.route, cap: capNow(), doubles: !!L.doubles, wx: st.fieldWx || null, ai: ai != null ? ai : null, started: now, you: team('p'), foe: team('a') };
  }
  /** One reported turn: what each side did and what the Coach expected the boss to do, who moved first (if you said),
   *  the Coach's play-by-play of it, HP afterwards (the Coach's average-roll guess and what you reported), who is out,
   *  status and stat changes, and anything you typed. */
  function turnRecord(L, st, nx, simHp) {
    const hpOf = sd => sd.team.map(m => (m.fainted ? 0 : Math.round(100 * m.hp / m.maxHp)));
    const who = (side, k) => { const m = SIM.actives(st, side)[k]; return m ? shortName(m.name) : '?'; };
    const acts = (side, list) => (list || []).map((a, k) => who(side, k) + ': ' + actionLabel(st, side, a));
    const t = { t: st.turn + 1, you: acts('p', L.acts.p), foe: acts('a', L.acts.a), pred: acts('a', L.pred), sim: simHp, hp: { p: hpOf(nx.p), a: hpOf(nx.a) },
      out: { p: nx.p.slots.slice(), a: nx.a.slots.slice() }, lines: (L.prev.lines || []).map(l => l.text).filter(Boolean).slice(0, 40) };
    const pa = L.acts.p[0], aa = L.acts.a[0];
    if (pa && pa.first) t.first = 'p'; else if (aa && aa.first) t.first = 'a';
    if (nx.weather) t.wx = nx.weather;
    const status = sd => nx[sd].team.map(m => (m.fainted ? '' : m.status || ''));
    if ([...status('p'), ...status('a')].some(Boolean)) t.status = { p: status('p'), a: status('a') };
    const boosts = sd => SIM.actives(nx, sd).map(m => Object.entries(m.boosts || {}).filter(([, v]) => v).map(([k, v]) => k + (v > 0 ? '+' : '') + v).join(' '));
    const bo = { p: boosts('p'), a: boosts('a') };
    if ([...bo.p, ...bo.a].some(Boolean)) t.boosts = bo;
    if (L.words) t.words = String(L.words).slice(0, 400);
    return t;
  }
  /** Save the live battle's log: rewritten after every turn you report, and once more when the battle is left (won,
   *  lost, or ended before the finish). */
  function saveFightLog(L, why) {
    if (!L || !L.head || S.example || !(L.turns || []).length) return;
    S.fightLogs = null;   // the list on Past runs reloads next time
    store.saveFight(fightDoc(L, why));
  }
  function fightDoc(L, why) {
    const st = L.st;
    const result = st.over ? (st.draw ? 'draw' : st.winner === 'p' ? 'won' : 'lost') : (why || 'open');
    if (result !== 'open' && !L.endedAt) L.endedAt = Date.now();
    const doc = Object.assign({}, L.head, { turns: L.turns, result, updated: Date.now(), ended: L.endedAt || null,
      faints: (L.faints || []).map(f => ({ name: f.name || '', turn: f.turn || null, cause: f.cause || '' })),
      checks: (L.checks || []).map(c => ({ t: c.turn, mon: c.mon, predicted: c.predicted, actual: c.actual, ok: !!c.ok, flagged: !!c.flagged })) });
    return doc;
  }
  /** Leave the live battle, saving its log first. why: how it ended when the battle itself didn't say (won, ended). */
  function dropLive(why) {
    const L = S.live; S.live = null;
    if (L && L.playout && L.playout.ctl && L.playout.ctl.cancel) L.playout.ctl.cancel();
    saveFightLog(L, why);
  }
  /** A saved battle as plain text, turn by turn. */
  function fightText(d) {
    const mon = m => `${m.name} Lv${m.lv}${m.nat ? ' ' + m.nat : ''}${m.it ? ' @' + m.it : ''}${m.ab ? ' (' + m.ab + ')' : ''}${m.hp ? ' ' + m.hp + ' HP' : ''}: ${(m.mv || []).join(', ')}`;
    const out = [`${d.fight}${d.cls ? ' (' + d.cls + ')' : ''} · run #${d.run || '?'} · ${d.mode === 'normal' ? 'Normal' : 'Hardcore'} · cap ${d.cap}${d.wx ? ' · ' + d.wx + ' all battle' : ''} · ${fmtDate(d.started)}`];
    out.push('You:', ...(d.you || []).map(m => '  ' + mon(m)), 'Them:', ...(d.foe || []).map(m => '  ' + mon(m)));
    // who is out and their HP, plus anyone who fainted this turn
    const hpLine = (t, prev, sd, team) => {
      const out = t.out[sd] || [], bits = out.map(i => `${(team[i] || {}).name || '?'} ${t.hp[sd][i]}%`);
      team.forEach((m, i) => { if (t.hp[sd][i] === 0 && !out.includes(i) && (!prev || prev[sd][i] !== 0)) bits.push(m.name + ' fainted'); });
      return bits.join(', ');
    };
    let prev = null;
    for (const t of d.turns || []) {
      const exp = (t.pred || []).join(' / '), did = (t.foe || []).join(' / ');
      out.push(`Turn ${t.t}${t.first ? (t.first === 'p' ? ' (you moved first)' : ' (they moved first)') : ''}: ${(t.you || []).join(' / ')}  |  ${did}${exp && exp !== did ? `  (Coach expected ${exp})` : ''}`);
      // (v94) what the Coach saw at the start of the turn, each pick it showed (seconds into the turn), who couldn't move
      const side = l => (l || []).map(x => `${x.n} ${x.hp}%${x.st ? ' ' + x.st : ''}${x.conf ? ' confused' : ''}${x.b ? ' (' + x.b + ')' : ''}`).join(', ');
      if (t.start) out.push(`  start: you ${side(t.start.p)}; them ${side(t.start.a)}`);
      if ((t.calls || []).length) out.push(`  coach: ${t.calls.map(c => `${c.k === 'think' ? 'thinking…' : (c.k === 'top' ? 'top ' : '') + (c.rec || '?') + (c.ko ? ' [sure KO]' : '') + (c.by === 'check' ? ' [played-out check]' : c.by === 'lead' ? ' [check so far]' : c.by === 'held' ? ' [kept: the early read was riskier]' : c.by === 'again' ? ' [picked again]' : '')} @${c.s}s`).join(' → ')}${t.shown ? `; card showed ${t.shown}` : ''}${t.secs != null ? `; turn took ${t.secs}s` : ''}`);
      else if (t.coach) out.push(`  coach: ${t.coach}`);
      if (t.cant) out.push(`  couldn't move: ${[].concat(t.cant.p || [], (t.cant.a || []).map(x => 'their ' + x)).join(', ')}`);
      if (t.sent) out.push(`  came in: ${[].concat(t.sent.p || [], (t.sent.a || []).map(x => 'their ' + x)).join(', ')}`);
      out.push(`  after: you ${hpLine(t, prev, 'p', d.you || [])}; them ${hpLine(t, prev, 'a', d.foe || [])}${t.wx ? ' · ' + t.wx : ''}`);
      if (t.words) out.push(`  you said: ${t.words}`);
      prev = t.hp;
    }
    out.push(`Result: ${d.result}${(d.faints || []).length ? ' · fainted: ' + d.faints.map(f => f.name + (f.cause ? ' (' + f.cause + ')' : '')).join(', ') : ''}${d.trial ? ' · trial fight with lent Pokémon (not part of your run)' : ''}`);
    return out.join('\n');
  }
  /** (v97) A trial's own trainer, by name (the run log keeps names only): the Teacher's PokéVial puzzle and the like. */
  const trialFoe = n => !!n && ((D.side && D.side.trials) || []).some(t => t.tr != null && D.bosses.some(b => b.id === t.tr && b.n === n && b.cls === 'Friendly'));
  /** (v94) The run log as text: one line per event, oldest first, for a review (Past runs → Run log). */
  function runLogText(ev, no) {
    const tm = at => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`; };
    const line = e => {
      switch (e.k) {
        case 'open': return `Coach opened (${e.v || '?'})`;
        case 'fight': return `Fight: ${e.f}${e.area ? ' on ' + e.area : ''}${e.plan ? ' · plan ' + e.plan : ''}${e.match ? ` · ${e.match} as planned` : ''}${e.off ? ` (${e.off.join('; ')})` : ''}\n    team: ${(e.team || []).join(' | ')}`;
        case 'fightEnd': return e.trial || trialFoe(e.f) ? `Fight over: ${e.f} · ${e.res} in ${e.turns} turn${e.turns === 1 ? '' : 's'} · trial fight with lent Pokémon (not part of your run)` : `Fight over: ${e.f} · ${e.res} in ${e.turns} turn${e.turns === 1 ? '' : 's'}${(e.faints || []).length ? ' · fainted: ' + e.faints.join(', ') : ''}`;
        case 'team': return `Team${e.inBattle ? ' (in battle)' : ''}: ${(e.d || []).join(' · ')}`;
        case 'order': return `Party order: ${e.party}`;
        case 'died': return `Died: ${e.mon}${e.before ? ' at ' + e.before : ''}${e.cause ? ' (' + e.cause + ')' : ''}`;
        case 'plan': return `Planned ${e.f}${e.quiet ? ' (from the card)' : ''}: ${e.win}% win, ${e.clean}% no losses · bring ${(e.six || []).join(', ')}${(e.lead || []).length ? ' · lead ' + e.lead.join(', ') : ''} · changes: ${e.changes}${(e.scored || []).length ? `\n    scored with: ${e.scored.join(' | ')}` : ''}`;
        case 'planFail': return `Planning ${e.f} failed: ${e.err}`;
        case 'older': return `This game is older than the run: without ${(e.wins || []).join(', ') || 'no win'}${e.tr ? `, ${e.tr} trainers` : ''}${(e.mons || []).length ? `; not caught: ${e.mons.join(', ')}` : ''}${(e.faints || []).length ? `; not fainted: ${e.faints.join(', ')}` : ''}`;   // (v158)
        case 'rollback': return `Run rolled back to match the game: ${(e.wins || []).join(', ') || 'no win'}${e.tr ? `, ${e.tr} trainers` : ''} not beaten${(e.mons || []).length ? `; off the team: ${e.mons.join(', ')}` : ''}${(e.faints || []).length ? `; alive again: ${e.faints.join(', ')}` : ''}`;
        case 'nature': return `Nature changed in the game: ${e.mon} is ${e.nat} now`;   // (v126)
        case 'planStopped': return `Planning ${e.f} stopped: ${e.err || 'another fight asked for'}`;   // (v122)
        case 'planAgain': return `You pressed Plan again for ${e.f} (${e.where})`;
        case 'planState': return `Plan for ${e.f}: ${e.says}${e.why ? ' (' + e.why + ')' : ''}`;
        case 'planReal': return `Plan for ${e.f}, your six as set up (${(e.six || []).join(', ')}) played again: win ${e.win}%, no losses ${e.clean}% (plan had ${e.planWin}% and ${e.planClean}%)${e.low ? ': well under, asks to plan again' : ''}`;   // (v127)
        case 'planCheck': return `Plan for ${e.f} checked again: win ${e.win}% (plan had ${e.was}%), clean ${e.clean}%${e.drop ? ', dropped: asks to plan again' : ', still holds'}${e.why ? ' after ' + e.why : ''}`;
        case 'planStep': return `Plan step done for ${e.f}: ${(e.did || []).join('; ')} (${e.done})`;
        case 'lock': return `Plan locked on ${e.f}${e.from ? ' (was ' + e.from + ')' : ''}`;
        case 'unlock': return `Plan lock on ${e.f} let go: ${e.why}`;
        case 'card': return `Card: ${e.says}`;
        case 'setup': return `Party set-up${e.f ? ' for ' + e.f : ''}${e.retry ? ' (second try)' : ''}${e.round > 1 ? ` (round ${e.round})` : ''}: ${e.why === 'done' ? 'done' : 'stopped (' + ((typeof SETUP_WHY !== 'undefined' && SETUP_WHY[e.why]) || e.why) + ')'} after ${e.done} of ${e.of} changes${e.ops ? ' [' + e.ops + ']' : ''}${e.missed ? ' · ' + e.missed + ' item' + (e.missed === 1 ? '' : 's') + ' not in the bag' : ''}${e.nolearn ? ' · moves not taught (' + e.nolearn.split(',').map(w => ({ locked: 'no Move Relearn yet', nolist: 'not in its list', nofit: 'nothing to replace', notm: 'TM not in the case', tmodd: 'the TM Case went another way' })[w] || w).join(', ') + ')' : ''}`;
        case 'setupEnd': return `Party set-up${e.f ? ' for ' + e.f : ''} over after ${e.rounds} round${e.rounds === 1 ? '' : 's'}, ${e.secs} s${e.why !== 'done' ? ` (${(typeof SETUP_WHY !== 'undefined' && SETUP_WHY[e.why]) || e.why})` : ''}: ${e.match || '?'} match the plan${e.left ? `; left: ${e.left.join('; ')}` : ''}${e.skipped ? `; gave up on: ${e.skipped.join(', ')}` : ''}`;
        case 'tmTip': return `Worth fetching for ${e.f}: ${e.tm} (${e.move}), nobody faints ${e.clean}% with it, ${e.was}% without`;
        case 'setupLvl': return e.why ? `Rare Candies for the plan: ${e.why === 'done' ? 'done' : 'stopped (' + e.why + ')'}, ${e.levelled} levelled with ${e.used} Rare Cand${e.used === 1 ? 'y' : 'ies'}` : `Rare Candies for the plan: ${e.n} to level to ${e.to}`;
        case 'worker': return e.broken ? `The planner's background thread failed twice: ${e.jobs} job${e.jobs === 1 ? '' : 's'} ran on the page` : `The planner's background thread went quiet and was started again (${e.jobs} job${e.jobs === 1 ? '' : 's'} sent again)`;
        default: return `${e.k}: ${JSON.stringify(e)}`;
      }
    };
    return [`Run #${no} log · ${ev.length} events`].concat(ev.map(e => `${tm(e.at)}  ${line(e)}`)).join('\n');
  }
  function actionLabel(st, side, a) {
    if (!a) return '—';
    if (a.type === 'switch') return `switch to ${st[side].team[a.to].name}`;
    const m = E.mv(a.id);
    const t = a.target && st.size > 1 && (m || {}).tg === 0 ? (SIM.actives(st, a.target.side).find(x => x.slot === a.target.slot) || {}).name : null;
    return `${a.z ? 'Z-' : ''}${m ? m.f : '?'}${t ? ' on ' + t : ''}`;
  }
  /** Options for one battler: its usable moves (and Z-Move), switches, and targets in doubles. */
  function actionSelect(st, side, slot, chosen, idp) {
    const m = SIM.actives(st, side).find(x => x.slot === slot);
    const opts = [];
    const moves = side === 'p' || SIM.lockInfo(m) ? SIM.usable(m, st) : m.moves;
    for (const id of moves) {
      const mv = E.mv(id); if (!mv) continue;
      opts.push([`m:${id}`, mv.f]);
      if (side === 'p' && SIM.zKind(st, m, id) === 'type') opts.push([`z:${id}`, `Z-${mv.f} (Z-Move)`]);
    }
    if (SIM.canSwitch(st, m)) st[side].team.forEach((x, i) => { if (!x.fainted && !st[side].slots.includes(i)) opts.push([`s:${i}`, `Switch to ${x.name}`]); });
    const cur = chosen ? (chosen.type === 'switch' ? `s:${chosen.to}` : `${chosen.z ? 'z' : 'm'}:${chosen.id}`) : '';
    const foes = SIM.actives(st, side === 'p' ? 'a' : 'p');
    const tSel = st.size > 1 && foes.length > 1 ? `<select class="inline" id="${idp}-t" style="width:auto">${foes.map(f => `<option value="${f.slot}" ${chosen && chosen.target && chosen.target.slot === f.slot ? 'selected' : ''}>on ${esc(f.name)}</option>`).join('')}</select>` : '';
    return `<div class="row" style="gap:6px">${icon(m.spec.s)}<b class="small" style="min-width:5.5em">${esc(m.name)}</b><select class="inline" id="${idp}" style="width:auto;max-width:100%" data-hastarget="${tSel ? 1 : 0}">${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${tSel}</div>`;
  }
  function readAction(st, side, slot, idp) {
    const v = ($('#' + idp) || {}).value || '';
    const [k, x] = v.split(':');
    if (k === 's') return { type: 'switch', to: +x, why: 'switch' };
    const foeSide = side === 'p' ? 'a' : 'p';
    const tEl = $('#' + idp + '-t');
    const foes = SIM.actives(st, foeSide);
    const tslot = tEl ? +tEl.value : (foes[0] ? foes[0].slot : 0);
    return { type: 'move', id: +x, z: k === 'z', target: { side: foeSide, slot: tslot } };
  }
  /** The live battle for one fight: pick your lead, then turn by turn (recommendation, what happened, check). */
  function liveBlockHTML(bi) { return `<div id="lv-body">${liveBodyHTML(bi)}</div>`; }
  /** Redraw the whole live block in place (starting or ending a battle, picking leads): the page stays where it is. */
  function redrawLive(bi) {
    const body = $('#lv-body');
    if (!body) { render(); return; }
    if (liveStage) { liveStage.destroy(); liveStage = null; }
    body.outerHTML = liveBlockHTML(bi);
    wireLiveBlock(bi);
  }
  function liveBodyHTML(bi) {
    const pp = party().length ? party() : alive();
    if (!pp.length) return '<div class="empty">Add your Pokémon first (Menu → Pokémon).</div>';
    if (!S.live || S.live.bi !== bi) {
      const b = D.bosses[bi];
      const n = b.dbl ? 2 : 1;
      const other = S.live ? D.bosses[S.live.bi] : null;
      const lead = S.liveLead || defaultLead(pp, n);
      return `<div class="card">
        <div class="lbl">${b.dbl ? 'Your two leads (double battle)' : 'Your lead'}</div>
        <div class="chips">${pp.map((m, i) => `<button class="chipbtn" data-lead="${i}" aria-pressed="${lead.includes(i)}">${icon(m.s)}${esc(monName(m))}</button>`).join('')}</div>
        <p class="small" style="margin:0">Each turn the Coach recommends your move${n > 1 ? 's' : ''} and shows what the boss AI will most likely do. Then tell it what actually happened: it fills in its prediction, so usually you only nudge the HP bars. It re-plans from there, and it keeps score of how often the boss AI did what it predicted.</p>
        ${other ? `<p class="note" style="margin:0">Starting ends your live battle against ${esc(other.n)}.</p>` : ''}
        <div class="row"><button class="btn primary" id="lv-start">Start the battle</button></div></div>`;
    }
    return `<div id="lv-head">${liveHeadHTML()}</div><div class="stage-host" id="lv-stage"></div><div id="lv-below">${liveBelowHTML()}</div>`;
  }
  function liveHeadHTML() {
    const L = S.live, b = D.bosses[L.bi];
    return `<div class="row"><h3 class="grow" style="font-family:var(--font-display);font-size:18px">vs ${esc(b.n)} · turn ${L.st.turn + 1}</h3><button class="btn small ghost" id="lv-end">End battle</button></div>`;
  }
  /** Under the battle screen: the turn report, the turn playing, or how the battle ended. */
  /** What's on the field that the report doesn't ask about: weather, terrain, hazards, screens, and effects still to come
   *  (a Wish, Future Sight or Doom Desire, perish counts, a Healing Wish waiting). */
  function fieldLineHTML(st) {
    const bits = [], turns = n => `${n} turn${n === 1 ? '' : 's'}`;
    const W = { Sun: 'Harsh sun', Rain: 'Rain', Sand: 'Sandstorm', Snow: 'Snow' };
    if (st.weather) bits.push(`${W[st.weather] || st.weather} (${turns(st.weatherTurns)} left)`);
    if (st.terrain) bits.push(`${st.terrain} Terrain (${turns(st.terrainTurns)} left)`);
    if (st.trickRoom) bits.push(`Trick Room (${turns(st.trickRoom)} left)`);
    const when = n => (n <= 1 ? 'at the end of this turn' : n === 2 ? 'at the end of next turn' : `in ${n} turns`);
    for (const side of ['a', 'p']) {
      const sd = st[side], whose = side === 'a' ? 'their' : 'your';
      const hz = sd.hazards || {}, laid = [];
      if (hz.sr) laid.push('Stealth Rock');
      if (hz.spikes) laid.push(`Spikes ×${hz.spikes}`);
      if (hz.tspikes) laid.push(`Toxic Spikes ×${hz.tspikes}`);
      if (hz.web) laid.push('Sticky Web');
      if (laid.length) bits.push(`${laid.join(', ')} on ${whose} side`);
      const sc = sd.screens || {};
      for (const [k, n] of [['reflect', 'Reflect'], ['light', 'Light Screen'], ['veil', 'Aurora Veil']]) if (sc[k]) bits.push(`${n} on ${whose} side (${turns(sc[k])})`);
      if (sd.tailwind) bits.push(`Tailwind on ${whose} side (${turns(sd.tailwind)})`);
      for (const [slot, w] of Object.entries(sd.wish || {})) { const t = SIM.actives(st, side).find(x => x.slot === +slot); bits.push(`${shortName(w.name)}'s Wish heals ${t ? shortName(t.name) + ' (or whoever is in)' : 'whoever comes in'} ${when(w.left)}`); }
      for (const [slot, f] of Object.entries(sd.future || {})) { const t = SIM.actives(st, side).find(x => x.slot === +slot); bits.push(`${shortName(f.name)}'s ${(E.mv(f.move) || {}).f || 'Future Sight'} hits ${whose} ${t ? shortName(t.name) + ' (or whoever is in)' : 'side'} ${when(f.left)}`); }
      for (const [, hwName] of Object.entries(sd.healWish || {})) bits.push(`${hwName} will fully heal ${whose} next Pokémon that comes in hurt`);
      for (const m of SIM.actives(st, side)) if (m.perish != null) bits.push(`${shortName(m.name)} faints ${m.perish <= 0 ? 'at the end of this turn' : `in ${turns(m.perish + 1)}`} (Perish Song)`);
    }
    return bits.length ? `<p class="small lv-field" style="margin:0 0 6px">🌐 ${bits.map(esc).join(' · ')}</p>` : '';
  }
  function liveBelowHTML() {
    const L = S.live, st = L.st, b = D.bosses[L.bi];
    let html = (L.lesson ? `<p class="note lv-lesson">${esc(L.lesson)}</p>` : '') + (st.over ? '' : fieldLineHTML(st));
    if (st.over) {
      const won = st.winner === 'p';
      const fallen = st.p.team.filter(m => m.fainted);
      const n = L.checks.length, ok = L.checks.filter(c => c.ok).length;
      html += `<div class="card rec"><h3>${won ? 'You won!' : 'The battle is over.'}</h3>
        <p class="small" style="margin:0">The boss AI did what the Coach predicted ${ok} of ${n} time${n === 1 ? '' : 's'}.</p>
        ${fallen.length ? `<p class="small" style="margin:0">Fainted: ${fallen.map(m => esc(m.name)).join(', ')}.</p>` : ''}
        ${L.head && (L.turns || []).length && !S.example ? `<details class="small"><summary>Turn-by-turn log (saved ${store.mode === 'db' ? 'to your account' : 'in this browser'}; Past runs lists them all)</summary><pre class="fightlog">${esc(fightText(fightDoc(L)))}</pre></details>` : ''}
        <div class="row">${S.screen === 'run' ? `<button class="btn primary" id="lv-log">${won ? `Log the win${fallen.length ? ` and ${fallen.length} fainted` : ''}` : 'Log the loss'}</button>` : `${won && !S.run.beaten.includes(L.bi) && !b.route ? `<button class="btn primary" id="lv-beaten">Mark ${esc(b.n)} as beaten</button>` : ''}
          ${fallen.length && !S.example ? `<button class="btn" id="lv-dead">Mark ${fallen.length} fainted Pokémon as dead</button>` : ''}`}
          <button class="btn ghost" id="lv-close">Close</button></div></div>`;
    } else if (L.step === 'choose') {
      // recommendation and the AI's likely move
      let recs, pred, alts = '', opts = null;
      if (L.doubles) {
        const d = st.policies.p.decide(st, 'p');
        recs = d.acts; pred = d.ai;
        alts = d.alts.slice(1).map(x => `<div class="small muted">or: ${x.combo.map(a => esc(actionLabel(st, 'p', a))).join(' + ')}</div>`).join('');
      } else {
        opts = st.policies.p.evaluate(st, 'p');
        recs = opts[0] ? [opts[0].type === 'switch' ? { type: 'switch', to: opts[0].to } : { type: 'move', id: opts[0].id, z: !!opts[0].z }] : [];
        // the check below may have changed the pick after playing the battle out
        const ck = liveCheck(L, opts);
        if (ck && ck.state === 'done' && ck.pick) recs = [ck.pick];
        pred = [st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true)];
        L.predOdds = sampleBoss(st);
        alts = opts.slice(1, 3).map(x => `<div class="small muted">or: ${esc(x.label)} ${riskBadge(x.risk)}</div>`).join('');
      }
      L.pred = pred; L.recs = recs;
      const mine = SIM.actives(st, 'p'), theirs = SIM.actives(st, 'a');
      L.opts = opts;
      if (L.doubles) html += `<div class="card rec"><div class="lbl">Do this</div>
        ${mine.map((m, k) => `<h3>${esc(m.name)}: ${esc(actionLabel(st, 'p', recs[k]))}</h3>`).join('')}${alts}
        <p class="small" style="margin:0">The boss AI will most likely use: ${theirs.map((m, k) => predictionHTML(st, m, pred[k])).join('; ')}.</p></div>`;
      html += `<div class="card report${L.doubles ? '' : ' wiz'}" id="lv-report"></div>`;
    } else if (L.step === 'anim') {
      html += `<div class="card"><div class="row"><span class="grow small muted">Playing the turn the Coach expects. Tap the screen to skip.</span><button class="btn small" id="lv-skip">Skip</button></div></div>`;
    }
    const n = L.checks.length, ok = L.checks.filter(c => c.ok).length, fl = L.checks.filter(c => c.flagged).length;
    if (n) html += `<p class="note">AI check this fight: ${ok} of ${n} boss moves predicted${fl ? `, and ${fl} more were a coin flip the Coach flagged` : ''}.${L.checks.filter(c => !c.ok && !c.flagged).slice(-2).map(c => ` Turn ${c.turn}: ${esc(c.mon)} used ${esc(c.actual)}, not ${esc(c.predicted)}.`).join('')}</p>`;
    return html;
  }
  // ---------------- the Coach's pick, checked by playing the battle out from here ----------------
  /** The planner picks by looking at each one-on-one; the check plays each of its best few actions out to the end of
   *  the battle, many times on the same dice (the boss AI with its real coin flips, the planner after that), and keeps
   *  the planner's pick unless another one clearly wins more. In the worker when there is one. */
  const liveSig = st => [st.turn, ...['p', 'a'].map(sd => st[sd].slots.join('.') + ':' + st[sd].team.map(m => (m.fainted ? 'x' : m.hp + (m.status || ''))).join(','))].join('|');
  function liveCheck(L, opts) {
    const st = L.st;
    if (L.doubles || st.over || !opts || opts.length < 2) return null;
    const sig = liveSig(st);
    if (L.playout && L.playout.sig === sig) return L.playout;
    if (L.playout && L.playout.ctl && L.playout.ctl.cancel) L.playout.ctl.cancel();
    const cands = SIM.candidateActions(st, 'p', { options: opts });
    if (cands.length < 2) { L.playout = null; return null; }
    const job = L.playout = { sig, turn: st.turn, state: 'running', frac: 0, res: null, pick: null, ctl: {}, cands };
    const plain = SIM.cloneState(st); plain.policies = null; plain.log = []; plain.events = [];
    const input = { st: plain, cands: cands.map(c => ({ type: c.type, id: c.id, z: !!c.z, to: c.to, key: c.key, label: c.label })) };
    const o = { rounds: [16, 16, 32], seed: 101 + st.turn, deeper: { rounds: [24, 24, 48], closeRound: 48 } };   // (v96) deeper: on phones with cores to spare
    const onProgress = frac => { if (L.playout !== job) return; job.frac = frac || 0; paintCheck(false); };
    setTimeout(() => {
      if (L.playout !== job || S.live !== L) return;
      inWorker({ kind: 'live', input, opts: Object.assign({ mode: modeNow(), cleared: !!S.run.postgame }, o) }, onProgress,
        () => SIM.checkActions(input.st, input.cands, Object.assign({}, o, { onProgress, stop: () => L.playout !== job || S.live !== L })), job.ctl)
        .then(res => {
          if (L.playout !== job || S.live !== L) return;
          job.res = res; job.state = 'done';
          const rec = (L.recs || [])[0], p = res.pick;
          if (p && rec && actKey(rec) !== p.key) {
            const a = p.type === 'switch' ? { type: 'switch', to: p.to } : { type: 'move', id: p.id, z: !!p.z };
            job.pick = a; job.from = rec;
            // you haven't picked anything else yet: the new pick becomes the answer to step 1
            if (L.acts && L.actsTurn === st.turn && actKey(L.acts.p[0]) === actKey(rec)) { L.acts.p[0] = a; L.prev = null; }
            L.recs = [a];
          }
          paintCheck(true);
        })
        .catch(e => { if (L.playout !== job) return; job.state = /stopped/.test(String(e && e.message)) ? 'stopped' : 'failed'; paintCheck(false); });
    }, 30);
    return job;
  }
  function paintCheck(done) {
    const L = S.live; if (!L) return;
    if (done && L.step === 'choose' && (L.wiz || 'you') === 'you') { renderReport(); return; }
    const el = document.getElementById('lv-check'); if (el) el.innerHTML = checkHTML(L);
  }
  /** What the check found, in a line: the pick's odds from here, and the others it tried. */
  function checkHTML(L) {
    const j = L.playout;
    if (!j || j.sig !== liveSig(L.st)) return '';
    if (j.state === 'running') return `<span class="muted">🎲 Playing the battle out from here to check this… ${Math.round(100 * j.frac)}%</span>`;
    if (j.state !== 'done' || !j.res || !j.res.list.length) return '';
    const res = j.res, pc = p => (p >= 0.995 ? '100%' : p > 0 && p < 0.01 ? '<1%' : Math.round(100 * p) + '%');
    const row = k => res.list.find(x => x.key === k);
    const top = row(res.pick.key) || res.list[0];
    const more = x => (x.expLosses < 0.05 ? 'no more losses' : `${x.expLosses.toFixed(1)} more fainted on average`);
    const was = j.from ? row(actKey(j.from)) : null;
    const s = was ? `Changed after playing the rest of the battle out ${top.n} times: with ${esc(top.label.replace(/^Use /, ''))} you win ${pc(top.pWin)} (${more(top)}); with ${esc(was.label.replace(/^Use /, ''))} only ${pc(was.pWin)}.`
      : `The rest of the battle, played out ${top.n} times from here: you win ${pc(top.pWin)} (${more(top)}).`;
    // (v109, fix 8) within the luck of the dice of the pick (2 standard errors of their paired difference, on most of its battles)
    const evenTo = x => x !== top && x.vs && top.vs && x.n >= Math.min(top.n, 16) && Math.abs(x.vs.mean - top.vs.mean) <= 2 * Math.max(x.vs.se || 0, top.vs.se || 0, 0.005);
    const even = res.list.filter(x => evenTo(x) && (!j.from || x.key !== actKey(j.from))).slice(0, 2);
    const evenTxt = even.length ? ` About even with ${even.map(x => `${esc(x.label.replace(/^Use /, ''))} (${pc(x.pWin)})`).join(' and ')} on the same battles: either is fine.` : '';
    const others = res.list.filter(x => x !== top && !even.includes(x) && (!j.from || x.key !== actKey(j.from))).slice(0, 3).map(x => `${esc(x.label.replace(/^Use /, ''))} ${pc(x.pWin)}`).join(' · ');
    return `🎲 ${s}${evenTxt}${others ? ` <span class="muted">Others: ${others}.</span>` : ''}`;
  }
  // ---------------- the turn report: what happened, in taps or in words; the Coach re-plans from it ----------------
  const STATUS_OPTS = [['', 'OK'], ['par', 'PAR'], ['brn', 'BRN'], ['psn', 'PSN'], ['tox', 'TOX'], ['slp', 'SLP'], ['frz', 'FRB']];   // FRB: frostbite, Radical Red's freeze
  const shortName = n => String(n || '').replace(/ \(.*\)$/, '');
  /** The boss's likely move, why the AI likes it, and how close the next choice is (a tie is a coin flip in the engine). */
  /** What their move does to your Pokemon from the HP it has now: every damage roll, critical hits and their accuracy.
   *  "73–95% of Grookey's HP; a critical hit knocks it out (4%)". */
  /** (v83) What a foe's held item does in a few words, for the items that change a fight (e.g. Drampa's Normal Gem
   *  and Garchomp's Yache Berry came as surprises); '' for the rest. */
  const RESIST_OF = { 'Occa Berry': 'Fire', 'Passho Berry': 'Water', 'Wacan Berry': 'Electric', 'Rindo Berry': 'Grass', 'Yache Berry': 'Ice',
    'Chople Berry': 'Fighting', 'Kebia Berry': 'Poison', 'Shuca Berry': 'Ground', 'Coba Berry': 'Flying', 'Payapa Berry': 'Psychic',
    'Tanga Berry': 'Bug', 'Charti Berry': 'Rock', 'Kasib Berry': 'Ghost', 'Haban Berry': 'Dragon', 'Colbur Berry': 'Dark', 'Babiri Berry': 'Steel',
    'Roseli Berry': 'Fairy' };
  function itemNote(name) {
    if (!name) return '';
    let m;
    if ((m = /^(\w+) Gem$/.exec(name))) return `its first ${m[1]} move hits 1.5× as hard`;
    if (RESIST_OF[name]) return `halves your first super-effective ${RESIST_OF[name]} hit`;
    if (name === 'Chilan Berry') return 'halves your first Normal hit';
    if (name === 'Air Balloon') return 'Ground moves miss it until it’s hit';
    if (name === 'Focus Sash') return 'lives through one knockout hit from full HP';
    if (['Figy Berry', 'Wiki Berry', 'Mago Berry', 'Aguav Berry', 'Iapapa Berry'].includes(name)) return 'heals a third once it’s at a quarter HP';
    if (name === 'Sitrus Berry') return 'heals a quarter once it’s at half HP';
    if (name === 'Weakness Policy') return 'a super-effective hit raises its Attack and Sp. Atk sharply';
    if (name === 'White Herb') return 'undoes its stat drops once';
    if (name === 'Rocky Helmet') return 'contact moves hurt yours';
    if (name === 'Life Orb') return 'its hits are 1.3× as hard';
    if (/^Choice /.test(name)) return 'locked into its first move';
    return '';
  }
  function threatText(st, foe, a) {
    if (!a || a.type !== 'move' || st.size > 1) return '';
    const mv = E.mv(a.id), me = SIM.actives(st, 'p')[0];
    if (!mv || (mv.k === 'X' && !E.isMetronome(a.id)) || !me || me.fainted) return '';
    const att = SIM.specNow(foe), def = SIM.specNow(me);
    const f = SIM.fieldOpts(st, 'p'), d = E.damage(att, def, a.id, f);   // (v135) your screens and the terrain count
    if (!d || d.max <= 0) return '';
    const hp = me.hp, dist = E.damageDist(att, def, a.id, f.weather, Math.max(1, hp), f);
    const pKO = dist[Math.max(1, hp)];
    if (d.metronome) return `Metronome calls a random move: about ${Math.round(d.meanPct)}% of ${esc(shortName(me.name))}'s HP on average, up to ${Math.round(d.maxPct)}% or more (1 in 10)${pKO > 0.0005 ? `; it knocks it out ${fmtPct(pKO)} of the time` : ''}.`;
    const rng = `${Math.round(d.minPct)}–${Math.round(d.maxPct)}% of ${esc(shortName(me.name))}'s HP${me.hp < me.maxHp ? ` (it has ${Math.round(100 * hp / me.maxHp)}%)` : ''}`;
    let ko;
    if (pKO <= 0.0005) ko = 'it can’t knock it out';
    else if (d.max < hp) ko = `only a critical hit knocks it out (${fmtPct(pKO)})`;
    else if (d.min >= hp) ko = `knocks it out unless it misses (${fmtPct(pKO)})`;
    else ko = `knocks it out ${fmtPct(pKO)} of the time (high rolls and critical hits)`;
    // (v83) a hit that raises its Speed (Scale Shot, Flame Charge...): it gets faster every time it lands one
    const sb = (SIM.meta(a.id) || {}).name === 'Scale Shot' || [96].includes(mv.e) ? (foe.boosts && foe.boosts.spe) || 0 : null;
    const speedUp = sb != null ? ` Each one raises its Speed${sb > 0 ? ` (already +${sb})` : ''}, so it outspeeds more of your team every time.` : '';
    // (v83) the item that makes this hit harder (a Gem, Life Orb, a type booster), named
    const it = foe.item ? E.itemName(foe.item) : null, boosted = it && (d.notes || []).some(n => n.startsWith('Gem') || n.includes(it));
    return `${esc(mv.f)}${boosted ? ` (with its ${esc(it)})` : ''}: ${rng}; ${ko}.${speedUp}`;
  }
  const fmtPct = p => (p >= 0.995 ? '100%' : p < 0.01 ? (p < 0.001 ? '<0.1%' : (100 * p).toFixed(1) + '%') : Math.round(100 * p) + '%');
  /** How often the boss AI picks each action right now, from 24 tries with real dice (action key -> share). The engine
   *  flips coins: a sweeper it can save for later leaves half the time (by U-turn when it has one), a sleeping Pokemon
   *  switches half the time, equal scores are a coin flip. */
  function sampleBoss(st) {
    const tally = {}, n = 24, pivots = {};
    for (let i = 0; i < n; i++) {
      const a = st.policies.a.choose(st, 'a', SIM.mulberry32(7919 * (st.turn + 1) + i), true, true);
      const k = actKey(a);
      // moves tied for its top score share the try: the engine picks one of them at random
      const sc = a.type === 'move' && Array.isArray(a.scores) ? a.scores.filter(x => x && x.id) : [];
      const top = sc.length ? Math.max(...sc.map(x => x.score)) : null, tied = sc.filter(x => x.score === top);
      if (tied.length > 1 && tied.some(x => x.id === a.id)) for (const x of tied) { const kk = x.id === a.id ? k : actKey({ type: 'move', id: x.id }); tally[kk] = (tally[kk] || 0) + 1 / n / tied.length; }
      else tally[k] = (tally[k] || 0) + 1 / n;
      if (a.pivotTo != null) pivots[k] = a.pivotTo;   // who it U-turns (Volt Switches...) to when it picks that
    }
    S.live.predPivot = pivots;
    return tally;
  }
  function keyLabel(st, k) {
    const [kind, x] = k.split(':');
    if (kind === 's') return 'switch to ' + shortName((st.a.team[+x] || {}).name || '?');
    return (kind === 'z' ? 'Z-' : '') + ((E.mv(+x) || {}).f || '?');
  }
  /** Other picks the sampled odds give at least 15% (their key and share), most likely first. */
  function otherPicks(a) {
    const odds = S.live && !S.live.doubles ? S.live.predOdds : null;
    return odds ? Object.entries(odds).filter(([k, p]) => k !== actKey(a) && p >= 0.15).sort((x, y) => y[1] - x[1]) : [];
  }
  function predictionHTML(st, m, a) {
    const main = `<b>${esc(m.name)}: ${esc(actionLabel(st, 'a', a))}</b>`;
    const odds = otherPicks(a).slice(0, 2).map(([k, p]) => `, or <b>${esc(keyLabel(st, k))}</b> about ${Math.round(100 * p)}% of the time`).join('');
    const sc = a && a.scores ? Object.values(a.scores).filter(x => x && x.id).sort((x, y) => y.score - x.score) : [];
    if (!a || a.type !== 'move' || sc.length < 2) return main + odds;
    if (odds) {
      const top = sc.find(x => x.id === a.id) || sc[0];
      const why = (top.why || []).map(w => w.replace(/^[+-]\d+\s*/, '')).filter(Boolean).join(', ');
      return main + (why ? ` <span class="muted">(${esc(why)})</span>` : '') + odds + ' <span class="muted">(the engine flips a coin here)</span>';
    }
    const top = sc.find(x => x.id === a.id) || sc[0], next = sc.find(x => x.id !== top.id);
    const why = (top.why || []).map(w => w.replace(/^[+-]\d+\s*/, '')).filter(Boolean).join(', ');
    let s = main + (why ? ` <span class="muted">(${esc(why)})</span>` : '');
    if (next && next.score === top.score) s += `, or <b>${esc(E.mv(next.id).f)}</b>: a coin flip`;
    else if (next && top.score - next.score <= 3) s += `, maybe <b>${esc(E.mv(next.id).f)}</b>`;
    return s;
  }
  function lvActsInit(L) {
    if (L.acts && L.actsTurn === L.st.turn) return;
    L.acts = { p: (L.recs || []).slice(), a: (L.pred || []).map(a => (a ? { type: a.type, id: a.id, to: a.to, z: !!a.z, target: a.target, pivotTo: a.pivotTo } : null)) };
    L.actsTurn = L.st.turn; L.hpEdits = {}; L.statEdits = {}; L.cnfEdits = {}; L.sendout = {}; L.pivotIn = {}; L.pivotDefault = {}; L.prev = null; L.wiz = 'you';
  }
  /** The turn as entered, played out with average rolls: the report starts from this (HP, status, who is out). */
  function lvPreview() {
    const L = S.live, st = L.st;
    const nx = SIM.cloneState(st);
    nx.opts.record = true;
    // who came in after a U-turn, Volt Switch, Baton Pass, Teleport (or a Roar or Dragon Tail): what you said, else the
    // AI's own pick for the boss and the Coach's for you
    const pin = L.pivotIn || {};
    const said = (s2, side, slot) => { const k = side + ':' + (slot || 0); return k in pin && !s2[side].team[pin[k]].fainted && !s2[side].slots.includes(pin[k]) ? pin[k] : null; };
    const fixed = (acts, base) => ({ chooseAll: () => acts, choose: (s2, side, rng, e, pk, slot) => acts[SIM.actives(s2, side).findIndex(x => x.slot === slot)] || acts[0],
      replace: (s2, side, rng, why, slot) => {
        if (why === 'pivot') {
          const k = said(s2, side, slot);
          if (k != null) return k;
          const a = acts[0];
          const to = a && (a.pivotTo != null ? a.pivotTo : (L.predPivot || {})[actKey(a)]);
          if (side === 'a' && to != null && !s2.a.team[to].fainted && !s2.a.slots.includes(to)) return to;
        }
        return base.replace(s2, side, rng, why, slot);
      },
      forced: (s2, side, slot) => said(s2, side, slot) });
    nx.policies = { p: fixed(L.acts.p, st.policies.p), a: fixed(L.acts.a, st.policies.a) };
    const before = nx.log.length;
    SIM.playTurn(nx, SIM.expectedDice());
    L.prev = { nx, lines: nx.log.slice(before) };
  }
  /** Who the boss AI would send in for a fallen Pokémon (several when it's a coin flip), and who the Coach would send for you. */
  function aiChoicesAfter(nx, orig, k) { const probe = SIM.cloneState(nx); probe.a.slots[k] = orig; return SIM.AI.switchChoices(probe, 'a'); }
  function coachReplace(nx, orig, k) { const probe = SIM.cloneState(nx); probe.p.slots[k] = orig; return S.live.st.policies.p.replace(probe, 'p', SIM.expectedDice(), 'faint', k); }
  /** This turn's pivots in the preview (U-turn, Volt Switch, Flip Turn, Parting Shot, Baton Pass, Teleport, Shed Tail,
   *  Chilly Reception, and Roar or Dragon Tail dragging one in): side, slot, who came in and why. */
  function turnPivots(nx) {
    return nx.events.filter(e => e.turn === nx.turn && e.type === 'switch' && (e.why === 'pivot' || e.why === 'forced out'))
      .map(e => ({ side: e.side, slot: e.slot || 0, to: nx[e.side].team.findIndex(m => m.key === e.to), why: e.why })).filter(p => p.to >= 0);
  }
  /** Who is in each slot once the turn is over: the last one a pivot brought in, else the one that took the turn's hits. */
  function finalAt(side, nx) {
    const f = fieldedAt(side);
    for (const p of turnPivots(nx)) if (p.side === side) f[p.slot] = p.to;
    return f;
  }
  /** Which Pokemon took this turn's hits in each slot: the one that switched in, else the one that started. */
  function fieldedAt(side) {
    const L = S.live, st = L.st;
    return st[side].slots.map((orig, k) => { const a = (L.acts[side] || [])[k]; return a && a.type === 'switch' && st[side].team[a.to] ? a.to : orig; });
  }
  /** Marks for their choices: the AI's pick, and moves within 3 points of it ("maybe"), or tied with it ("coin flip"). */
  function predMarks(k) {
    const a = (S.live.pred || [])[k], marks = {};
    if (!a) return marks;
    if (a.type === 'switch') { marks['s:' + a.to] = 'likely'; for (const [key, p] of otherPicks(a)) marks[key] = `${Math.round(100 * p)}%`; return marks; }
    const sc = a.scores ? Object.values(a.scores).filter(x => x && x.id).sort((x, y) => y.score - x.score) : [];
    const top = sc.find(x => x.id === a.id) || sc[0];
    const tied = top ? sc.filter(x => x.id !== a.id && x.score === top.score) : [];
    marks['m:' + a.id] = tied.length ? 'coin flip' : 'likely';
    for (const x of sc) if (x.id !== a.id && top && top.score - x.score <= 3) marks['m:' + x.id] = x.score === top.score ? 'coin flip' : 'maybe';
    for (const [key, p] of otherPicks(a)) marks[key] = `${Math.round(100 * p)}%`;
    return marks;
  }
  function actKey(a) { return !a ? '' : a.type === 'switch' ? 's:' + a.to : (a.z ? 'z:' : 'm:') + a.id; }
  /** What a Pokemon did this turn, as buttons: its moves, then a switch to one of its team. */
  function actButtonsHTML(st, side, m, k, chosen, marks, extra) {
    const cur = actKey(chosen);
    extra = extra || {};
    const moves = side === 'p' || SIM.lockInfo(m) ? SIM.usable(m, st) : m.moves;
    const mvBtn = (v, mv, label) => `<button class="mvbtn${extra.pick === v ? ' pick' : ''}" data-act="${side}:${k}:${v}" aria-pressed="${cur === v}" style="--t:${TYPE_COLORS[mv.t] || '#888888'}"><span class="mvn">${esc(label)}</span><span class="mvm">${esc(mv.t)} · ${mv.k === 'X' ? 'status' : (mv.p > 1 ? mv.p : '—')}${extra.meta && extra.meta(v) ? ' · ' + esc(extra.meta(v)) : ''}</span>${marks[v] ? `<span class="cp">${esc(marks[v])}</span>` : ''}</button>`;
    let h = `<div class="cmd-moves">${moves.map(id => { const mv = E.mv(id); return mv ? mvBtn('m:' + id, mv, mv.f) : ''; }).join('')}`;
    if (side === 'p') h += moves.filter(id => SIM.zKind(st, m, id) === 'type').map(id => mvBtn('z:' + id, E.mv(id), 'Z-' + E.mv(id).f)).join('');
    h += '</div>';
    const bench = SIM.canSwitch(st, m) ? st[side].team.map((x, i) => i).filter(i => !st[side].team[i].fainted && !st[side].slots.includes(i)) : [];
    const held = lockNote(st, m);
    if (held) h += `<p class="small lock-note" style="margin:0">🔒 ${held}</p>`;
    if (bench.length) h += `<div class="rp-swrow"><span class="small muted">${side === 'a' ? 'Or they switched to' : 'Or you switched to'}</span><div class="chips">${bench.map(i => {
      const v = 's:' + i, x = st[side].team[i];
      return `<button class="chipbtn" data-act="${side}:${k}:${v}" aria-pressed="${cur === v}">${icon(x.spec.s)}${esc(shortName(x.name))}${marks[v] ? ` <span class="tag">${esc(marks[v])}</span>` : extra.meta && extra.meta(v) ? ` <span class="small muted">${esc(extra.meta(v))}</span>` : ''}</button>`;
    }).join('')}</div></div>`;
    return h;
  }
  const riskText = r => (r == null ? '' : r <= 1e-9 ? 'safe' : r >= 0.995 ? 'loses' : fmtRisk(r) + ' risk');
  const turnsWord = n => `${n} more turn${n === 1 ? '' : 's'}`;
  /** Why a Pokemon can't choose freely this turn (locked into a move, charging, bound or trapped), or ''. */
  function lockNote(st, m) {
    if (!m || m.fainted) return '';
    const L = SIM.lockInfo(m), name = esc(shortName(m.name)), mv = L && L.move ? esc((E.mv(L.move) || {}).f || '') : '';
    if (L) {
      if (L.kind === 'rollout') return `${name} is locked into ${mv}: this is hit ${L.hit + 1} of 5, twice as strong as the last. It can't switch or use another move until it misses or lands the fifth hit.`;
      if (L.kind === 'rampage') return `${name} is locked into ${mv} (${turnsWord(L.left)}); then it becomes confused. No switching meanwhile.`;
      if (L.kind === 'uproar') return `${name} is locked into Uproar (${turnsWord(L.left)}). Nobody can fall asleep meanwhile.`;
      if (L.kind === 'bide') return `${name} is storing energy with Bide; it hits back with twice the damage it takes.`;
      if (L.kind === 'charging') return `${name} is charging ${mv}: it lets it loose this turn and can't switch.`;
      if (L.kind === 'recharge') return `${name} must recharge this turn.`;
    }
    if (SIM.canSwitch(st, m)) return '';
    if (m.bound) return `${name} is caught in ${esc(m.bound.name)} (${turnsWord(m.bound.left)}): it can't switch out and loses 1/${m.bound.frac} of its HP each turn.`;
    if (m.trappedBy) return `${name} is trapped and can't switch out while the one that trapped it stays in.`;
    const t = SIM.actives(st, m.side === 'p' ? 'a' : 'p').find(f => ['Shadow Tag', 'Arena Trap', 'Magnet Pull'].includes(f.ability));
    return t ? `${esc(shortName(t.name))}'s ${esc(t.ability)} keeps ${name} from switching out.` : `${name} can't switch out.`;
  }
  /** A warning for a move that would lock this Pokemon in (Rollout, Outrage, Uproar, Bide), or ''. */
  function lockWarn(m, id) {
    const mv = E.mv(id), name = esc(shortName(m.name));
    if (!mv) return '';
    if (mv.e === 117) return `${esc(mv.f)} locks ${name} in: up to five hits, each twice as strong as the one before. No switching and no other move until it misses or the fifth hit lands.`;
    if (mv.e === 27) return `${esc(mv.f)} locks ${name} in for 2–3 turns, then it becomes confused. No switching meanwhile.`;
    if (mv.e === 159) return `Uproar locks ${name} in for 2–5 turns.`;
    if (mv.e === 26) return `Bide locks ${name} in for three turns.`;
    return '';
  }
  /** Singles: one question at a time. 1. what you did (the Coach's pick first), 2. what they did, 3. HP after the turn. */
  function renderReport() {
    const L = S.live, box = $('#lv-report');
    if (!L || !box || !L.acts) return;
    if (L.doubles) return renderReportAll();
    const st = L.st;
    if (!L.prev) lvPreview();
    const nx = L.prev.nx;
    const me = SIM.actives(st, 'p')[0], foe = SIM.actives(st, 'a')[0];
    if (!me || !foe) return renderReportAll();
    const step = L.wiz || 'you';
    const STEPS = [['you', 'Your move'], ['them', 'Their move'], ['hp', 'What happened']];
    const bar = `<div class="wiz-steps" role="tablist">${STEPS.map(([k, l], i) => `<button class="wiz-step${k === step ? ' on' : ''}" role="tab" aria-selected="${k === step}" data-wiz="${k}"><span class="n">${i + 1}</span>${l}</button>`).join('')}</div>`;
    let body = '';
    if (step === 'you') {
      const opts = L.opts || [], rec = (L.recs || [])[0];
      const riskOf = v => { const [kind, x] = v.split(':'); const o = opts.find(q => (kind === 's' ? q.type === 'switch' && q.to === +x : q.type !== 'switch' && q.id === +x && !!q.z === (kind === 'z'))); return o ? riskText(o.risk) : ''; };
      const recKey = actKey(rec);
      const recOpt = opts.find(q => actKey(q.type === 'switch' ? { type: 'switch', to: q.to } : { type: 'move', id: q.id, z: !!q.z }) === recKey) || opts[0];
      body = `<div class="wiz-q">What did you do with <b>${esc(shortName(me.name))}</b>?</div>
        ${rec ? `<p class="small wiz-tip">Coach: <b>${esc(actionLabel(st, 'p', rec))}</b>${recOpt ? ' ' + riskBadge(recOpt.risk) : ''}</p>` : ''}
        ${L.playout && L.playout.sig === liveSig(st) ? `<p class="small" id="lv-check" style="margin:0">${checkHTML(L)}</p>` : ''}
        ${rec && rec.type === 'move' && !SIM.lockInfo(me) && lockWarn(me, rec.id) ? `<p class="small lock-note" style="margin:0">⚠ ${lockWarn(me, rec.id)}</p>` : ''}
        ${actButtonsHTML(st, 'p', me, 0, L.acts.p[0], recKey ? { [recKey]: 'Coach pick' } : {}, { pick: recKey, meta: riskOf })}
        <p class="small muted" style="margin:0">${esc(shortName(foe.name))} will most likely use ${predictionHTML(st, foe, (L.pred || [])[0]).replace(/^<b>[^:]*: /, '<b>')}.</p>
        ${threatText(st, foe, (L.pred || [])[0]) ? `<p class="small" style="margin:0">💥 ${threatText(st, foe, (L.pred || [])[0])}</p>` : ''}
        ${lockNote(st, foe) ? `<p class="small lock-note" style="margin:0">🔒 ${lockNote(st, foe)}</p>` : ''}
        ${orderHint(st, me, foe, L.acts.p[0], L.acts.a[0])}`;
    } else if (step === 'them') {
      body = `<div class="wiz-q">What did <b>${esc(shortName(foe.name))}</b> do?</div>
        ${actButtonsHTML(st, 'a', foe, 0, L.acts.a[0], predMarks(0))}
        <details class="rp-words" ${L.wordsOpen ? 'open' : ''} hidden><summary>Or tell the Coach in your own words</summary>
          <textarea id="lv-words" rows="2" placeholder="e.g. Water Gun, Snubbull switched to Squirtle, it's at about half, I'm at 70%">${esc(L.words || '')}</textarea>
          <div class="row"><button class="btn small" id="lv-parse">Fill it in</button><span class="note" id="lv-parse-out" aria-live="polite">${esc(L.wordsNote || '')}</span></div></details>`;
    } else {
      body = `<div class="wiz-q">What happened?</div>
        ${timelineHTML(st, nx)}
        <div class="lbl" style="margin-top:6px">HP after the turn</div>
        <p class="small muted" style="margin:0">The bars show what the Coach worked out from the above. Move one only if your game shows something else.</p>
        ${reportRows(nx)}
        <button class="btn primary wiz-go" id="lv-next">Next turn</button>`;
    }
    box.innerHTML = bar + body;
    wireReport();
  }
