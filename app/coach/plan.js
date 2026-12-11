/* Nuzlocke Coach UI (7 of 14): the fight plan: simulated plan, the background worker, watching fights play out.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- PLAN ----------------
  function bossOptions(sel) {
    const cur = D.bosses[sel];
    const extra = cur && cur.route ? `<option value="${cur.i}" selected>${esc(cur.n)} (${esc(cur.cls)}) · ${esc((cur.areas || []).join(', '))}</option>` : '';
    return extra + D.bosses.filter(b => !b.route).map(b => `<option value="${b.i}" ${b.i === sel ? 'selected' : ''}>${S.run.beaten.includes(b.i) ? '✓ ' : ''}#${b.i + 1} ${esc(bossLabel(b))} · cap ${b.cap}</option>`).join('');
  }
  function theirSetHTML(t) {
    const s = E.sp(t.s);
    const mega = SIM.heldForm({ spec: t, item: t.it });
    return `<div class="slot">${icon(t.s, 'x2')}<div class="who"><b>${esc(s.n)}</b><div class="row" style="gap:6px">${typesHTML(s.t)}<span class="lv">Lv ${t.lv}</span>${t.rel != null ? `<span class="tag">your top ${t.rel ? (t.rel > 0 ? '+' : '−') + Math.abs(t.rel) : ''}</span>` : ''}${mega ? `<span class="tag ban">${/Mega/.test(E.sp(mega).n) ? 'Mega Evolves' : 'Changes form in battle'}: ${esc(E.sp(mega).n)}</span>` : ''}${/ Z$/.test(E.itemName(t.it) || '') ? '<span class="tag ban">Z-Move</span>' : ''}</div></div></div>
      <div class="small muted">${t.abr ? `${esc(t.abr.join(' or '))} (the game rolls it each battle)` : esc(t.ab)} · ${esc(E.itemName(t.it) || 'no item')} · ${esc(D.natures[t.nat].n)}${t.st ? ' · starts ' + esc({ 8: 'poisoned', 16: 'burned', 64: 'paralyzed', 128: 'badly poisoned' }[t.st] || 'statused') : ''}</div>
      <div class="moves">${t.mv.map(id => moveChip(id)).join('')}</div>`;
  }
  function answerHTML(a) {
    const m = a.m;
    const who = esc(monName(a.r));
    if (!m.best) return `<div class="answer"><div class="top"><b>${who}</b>${verdictBadge(m)}</div><span class="small muted">No damaging moves entered.</span></div>`;
    const hits = m.toKOthem === 1 ? 'one hit' : isFinite(m.toKOthem) ? `${m.toKOthem} hits` : 'can’t KO';
    const threat = m.threat ? `takes ${esc(m.threat.moveName)} up to ${pct(m.threat.maxPct)}% (crit ${pct(m.threat.critMaxPct)}%)` : 'they have no damaging move';
    return `<div class="answer"><div class="top"><b>${who}</b>${verdictBadge(m)}<span class="muted small">${m.meFirst ? 'moves first' : 'moves second'} · Spe ${m.mySpeed} vs ${m.theirSpeed}</span></div>
      <div class="small"><span class="num">${esc(m.best.moveName)} ${pct(m.best.minPct)}–${pct(m.best.maxPct)}%</span> (${hits})${m.accRisk ? ` · ${m.accRisk}% accurate` : ''}; ${threat}${m.weather ? ` · ${esc(m.weather)}` : ''}</div>
      ${m.best.notes.length ? `<div class="notes">${m.best.notes.map(esc).join('<br>')}</div>` : ''}</div>`;
  }
  let planCache = { key: '', plan: null };
  /** What a plan depends on: the fight, their team's levels and every Pokemon you could bring, but not natures and held
   *  items or who's in your party: the plan sets those for its six (planFits checks the six still match). */
  function planKey() {
    if (S.planBoss == null) return '';
    const mons = alive().slice().sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return JSON.stringify([modeNow(), S.planBoss, E.bossTeam(S.planBoss, planTop()).map(t => t.lv), mons.map(r => [r.key, r.s, r.lv, r.ab, r.iv, r.ev])]);
  }
  /** Your team exactly as it is, natures, items and who's in the party included: the one-on-one numbers and watched battles. */
  function teamKey() { return JSON.stringify([modeNow(), S.planBoss, alive().map(r => [r.key, r.s, r.lv, r.nat, r.ab, r.it, r.mv, r.box, r.iv, r.ev])]); }
  /** One-on-one numbers for the fight you're planning (cached until your team changes). */
  function matchups() {
    const key = teamKey();
    if (planCache.key !== key) planCache = { key, plan: E.planBoss(S.planBoss, alive().map(r => specOf(r)), party().map(r => r.key)) };
    return planCache.plan;
  }
  /** Everything after the battle plan: their team with your answers, the grid, movesets, Claude.
   *  compact: inside a run step, so the answers fold away too. */
  function planExtrasHTML(P, compact) {
    const roster = alive();
    const answers = P.team.map((t, j) => {
        const top = P.answers[j].slice(0, 3);
        const none = top.every(a => a.m.verdict === 'lose');
        return `<div class="card">${theirSetHTML(t)}<div class="answers">${top.map(answerHTML).join('')}</div>${none ? '<div class="banner">Nothing in your team beats this one safely. Look for a Pokémon that resists its moves or outspeeds and hits it super-effectively.</div>' : ''}</div>`;
      }).join('');
    let out = compact
      ? `<details class="more"><summary>Their team, one on one: your best answers</summary><div class="section" style="margin-top:8px">${answers}</div></details>`
      : `<section class="section"><h2>Their team and your answers</h2><p class="note" style="margin:0">One-on-one numbers for each of their Pokémon, with your best three answers.</p>${answers}</section>`;
    out += `<details class="more"><summary>Full matchup grid</summary><div class="tablewrap" style="margin-top:8px"><table class="grid"><thead><tr><th></th>${P.team.map(t => `<th>${esc(E.sp(t.s).n)}</th>`).join('')}</tr></thead><tbody>${
        roster.map((r, i) => `<tr><th>${esc(monName(r))}</th>${P.grid[i].map(m => {
          const cls = { safe: 'v-safe', ok: 'v-ok', risky: 'v-risky', lose: 'v-lose' }[m.verdict];
          const label = m.verdict === 'safe' ? 'safe' : m.verdict === 'lose' ? 'loses' : fmtRisk(m.risk);
          return `<td class="${cls}">${label}</td>`;
        }).join('')}</tr>`).join('')}</tbody></table></div></details>`;
    out += movesetSection(P);
    out += claudeSection();
    return out;
  }
  function renderPlan() {
    if (S.planBoss == null) S.planBoss = nextBoss();
    const bi = S.planBoss;
    const b = D.bosses[bi];
    if (b.route) b.cap = capNow();
    const roster = alive();
    let html = `<section class="section">
      <div class="field"><label for="plan-boss">Fight</label><select id="plan-boss" class="inline">${bossOptions(bi)}</select></div>
      <div class="row small"><span class="pill cap">Cap ${b.cap}</span>${b.ms ? `<span class="pill">Win: cap rises to ${b.capAfter}</span>` : ''}${b.dbl ? '<span class="pill warn">Double battle</span>' : ''}${b.wx ? `<span class="pill warn">${esc(WX_PILL[b.wx] || b.wx)} all battle</span>` : ''}
        <span class="grow"></span><button class="btn small" id="plan-beaten" ${S.example ? 'disabled' : ''}>${S.run.beaten.includes(b.i) ? 'Mark as not beaten' : 'Mark as beaten'}</button></div>
      ${weatherHTML(bi)}
      <p class="note" style="margin:0">Plan ahead for any fight here. For the next fight on your run, the run page has all of this in one place.</p>
    </section>`;
    if (!roster.length) {
      html += `<div class="empty">Add your Pokémon (Menu → Pokémon) and the Coach will plan this fight.<button class="btn" id="plan-ex">Try an example team</button></div>`;
      html += `<section class="section"><h2>Their team</h2>${D.bosses[bi].party.map((_, j) => `<div class="card">${theirSetHTML(E.bossTeam(bi, b.cap)[j])}</div>`).join('')}</section>`;
      html += howTheyFightHTML(bi, true) + prepHTML(bi, true);
      S.prepOpen = null;
      main.innerHTML = html; wirePlan(); wirePrep(); return;
    }
    main.innerHTML = html + '<div class="empty">Working out every matchup…</div>';
    wirePlan();
    setTimeout(() => {
      if (S.screen !== 'fight' || S.planBoss !== bi) return;   // you moved on meanwhile
      const P = matchups();
      main.innerHTML = html + howTheyFightHTML(bi) + prepHTML(bi, S.prepOpen === bi) + battlePlanHTML(planKey()) + theaterHTML() + planExtrasHTML(P, false)
        + `<section class="section" id="live"><div class="head"><h2>Play it live</h2></div>${liveBlockHTML(bi)}</section>`;
      wirePlan(P);
      wirePrep();
      if (S.prepOpen === bi) { S.prepOpen = null; keepInView($('#prep-card')); }
      wireTheater();
      wireLiveBlock(bi);
    }, 30);
  }
  // ---------------- the simulated battle plan ----------------
  /** Most boss levels follow your highest-level party Pokemon. The plan picks your party, so it plans for the
   *  highest level you have (it stays put when you set your party up the plan's way). */
  function planTop() { return Math.max(1, ...alive().map(m => m.lv)); }
  /** A boss's own rule about your party (Hardcore Clair: no Fairy types anywhere in it, nor Altaria, Absol or Audino with
   *  the Mega Stone that makes them Fairy; she won't battle otherwise). null when there's none. */
  function bossRule(bi) {
    const b = D.bosses[bi];
    const r = b && (D.rules || {})[b.id];
    return r && (!r.mode || r.mode === modeNow()) ? r : null;
  }
  function breaksRule(r, m) {
    if (!r) return false;
    const sp = E.sp(m.s);
    if (sp && (r.noTypes || []).some(t => sp.t.includes(t))) return true;
    return (r.noMegaStones || []).some(([s, it]) => sp && sp.g === s && m.it && E.itemName(m.it) === it);
  }
  function planInputs() {
    const rule = bossRule(S.planBoss);
    const roster = alive().filter(m => !breaksRule(rule, m));
    const top = planTop();
    const team = E.bossTeam(S.planBoss, top).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
    return { roster, specs: roster.map(r => specOf(r, { label: monName(r), keepItem: keepsItem(r) || undefined })), team, top };
  }
  /** The moves each Pokemon can have for the fight you're planning: what it knows, the level-up moves it has passed
   *  (from the Move Relearner, once you've won it in Cerulean), the TMs you'll have by then (in your case or on your
   *  way) and move tutors if you asked for them. { key: [{ id, how, lv, tm, tutor, have, where }] } */
  function movePools(roster) {
    const tms = tmsByFight(S.planBoss), have = new Set(tmsHave()), rl = hasRelearner() !== false, out = {};
    for (const m of roster) {
      const known = new Set(m.mv || []);
      out[m.key] = ADV.available(specOf(m), m.lv, tms).filter(x => known.has(x.id) || x.tm != null || x.tutor || (x.lv != null && rl))
        .map(x => (x.tm != null ? Object.assign({}, x, { have: have.has(x.tm), where: have.has(x.tm) ? '' : tmOnWay(x.tm, S.planBoss) }) : Object.assign({}, x)));
    }
    return out;
  }
  /** Where a move the plan teaches comes from, in words. */
  function teachHow(x) {
    if (x.tm != null) return `${tmName(x.tm)}${x.have ? ', in your case' : x.where ? ', ' + x.where : ''}`;
    if (x.lv != null) return hasRelearner() === false ? 'the Move Relearner, once you win his trial in Cerulean' : 'Move Relearner, in your party menu';
    if (x.tutor) return 'a move tutor';
    return '';
  }
  /** Held items the plan must leave alone: an Everstone on a Pokemon you've stopped evolving. */
  function keepsItem(m) { return !!(m.noEvo && m.it && /^Everstone$/.test(E.itemName(m.it) || '')); }
  /** The held items the plan may hand out, as [id, count]: the care package so far, your bag, what your Pokemon hold. */
  function setupPool() { const held = heldSet(); return [...itemPool()].filter(([id]) => held.has(id) && (D.items[id] || {}).c); }
  /** Does a plan still fit your team? Its six must have the natures and items they had or the plan gave them
   *  (or nothing, while an item is on its way to another of the six). Everyone else may hold anything. */
  function planFits(res) {
    if (!res || !res.before) return false;
    const live = new Map(alive().map(m => [m.key, m]));
    return res.lineup.every(i => {
      const k = res.roster[i].key, m = live.get(k);
      if (!m) return false;
      const was = res.before[k] || {}, set = (res.setupBy || {})[k] || was, it = m.it || null;
      const mvKey = l => (l || []).slice().sort((a, b) => a - b).join('.');
      const mvOK = !was.mv || mvKey(m.mv) === mvKey(was.mv) || (set.mv && mvKey(m.mv) === mvKey(set.mv));
      return mvOK && (m.nat === was.nat || m.nat === set.nat) && (it === (was.it || null) || it === (set.it || null) || it === null);
    });
  }
  /** The plan for the fight you're on, if it still fits your team. */
  function planNow(key) { const res = S.plans[key || planKey()]; return planFits(res) ? res : null; }
  /** The plan's six in the order you send them in: the lead first, then as they come in in the most likely battle,
   *  then the ones it keeps in reserve (best against their team first). Keys. */
  function planOrder(res) {
    const keys = res.lineup.map(i => res.roster[i].key), out = [];
    for (const k of [].concat(res.lead).map(i => res.roster[i].key).concat((res.script && res.script.order) || [])) if (keys.includes(k) && !out.includes(k)) out.push(k);
    const pts = k => (res.grid[res.roster.findIndex(r => r.key === k)] || []).reduce((s, m) => s + ({ safe: 3, ok: 2, risky: 1, lose: 0 }[m.verdict] || 0) - (m.risk || 0), 0);
    return out.concat(keys.filter(k => !out.includes(k)).sort((a, b) => pts(b) - pts(a)));
  }
  /** Where each item the plan hands out comes from (the care package, your bag, or another Pokemon that gives it up),
   *  and who gives theirs to whom. */
  function setupSources(res) {
    const set = res.setupBy || {}, sixKeys = new Set(res.lineup.map(i => res.roster[i].key));
    const free = new Map(), held = heldSet(), care = careState().now;
    for (const [id, w] of care) if (held.has(id)) free.set(id, { n: 99, where: `care package, ${w}` });
    for (const id of S.run.bag || []) if (!free.has(id)) free.set(id, { n: 1, where: 'in your bag' });
    // Pokemon that give up an item: ones you don't bring first, then any of the six the plan gives something else
    const giving = res.roster.filter(m => { const was = (res.before[m.key] || {}).it; return was && (!sixKeys.has(m.key) || (set[m.key] || {}).it !== was); })
      .sort((a, b) => (sixKeys.has(a.key) ? 1 : 0) - (sixKeys.has(b.key) ? 1 : 0));
    const sources = {}, gives = {};
    for (const i of res.lineup) {
      const k = res.roster[i].key, x = set[k];
      if (!x || !x.it || x.it === x.itFrom) continue;
      const f = free.get(x.it);
      if (f && f.n > 0) { f.n--; sources[k] = f.where; continue; }
      const g = giving.findIndex(m => (res.before[m.key] || {}).it === x.it);
      if (g >= 0) { const m = giving[g]; sources[k] = `take it from ${monShort(m)}${sixKeys.has(m.key) ? '' : m.box === 'party' ? ' (you don’t bring it)' : ' (in your box)'}`; gives[m.key] = k; giving.splice(g, 1); }
      else sources[k] = 'one of your Pokémon holds it';
    }
    return { sources, gives };
  }
  /** Is your party this plan's six, in its order, with its items and natures? */
  function partyMatches(res) {
    const order = planOrder(res), p = party(), set = res.setupBy || {};
    if (p.length !== order.length || p.some((m, j) => m.key !== order[j])) return false;
    const mvKey = l => (l || []).slice().sort((a, b) => a - b).join('.');
    return p.every(m => { const x = set[m.key]; return !x || (m.nat === x.nat && (m.it || null) === (x.it || null) && (!x.mv || mvKey(m.mv) === mvKey(x.mv))); });
  }
  function riskBadge(r) { return verdictBadge({ verdict: r <= 1e-9 ? 'safe' : r <= 0.05 ? 'ok' : r <= 0.35 ? 'risky' : 'lose', risk: r }); }
  const listAnd = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  /** Who to bring, in order, each with the held item and nature the plan gives it and a button to say you've done it. */
  function lineupHTML(res) {
    const order = planOrder(res), set = res.setupBy || {}, faces = (res.script && res.script.faces) || {};
    const leads = [].concat(res.lead).map(i => res.roster[i].key);
    const live = new Map(S.roster.map(m => [m.key, m]));
    const cap = capNow(), src = res.sources || {}, gives = res.gives || {};
    const rows = order.map((k, j) => {
      const m = live.get(k); if (!m) return '';
      const x = set[k] || { nat: m.nat, natFrom: m.nat, it: m.it || null, itFrom: m.it || null };
      const isLead = leads.includes(k), f = faces[k] || [];
      const job = f.length ? `Takes on ${esc(listAnd(f))}` : 'In reserve: doesn’t come in, in the most likely battle. It’s there for when things go wrong.';
      const now = m.it || null;
      let item;
      if ((x.it || null) === (x.itFrom || null)) item = x.it ? `<span>Hold: keep <b>${esc(E.itemName(x.it))}</b></span>` : '<span>Hold: <span class="muted">nothing you have helps here</span></span>';
      else if (now === (x.it || null)) item = `<span>Hold: ${x.it ? `<b>${esc(E.itemName(x.it))}</b>` : 'nothing'} <span class="done">✓</span></span>`;
      else if (x.it) item = `<span>Hold: <b>${esc(E.itemName(x.it))}</b> <span class="muted">(${esc(src[k] || 'from your bag')}${now ? `; instead of ${esc(E.itemName(now))}` : ''})</span></span><button class="btn small" data-bpgive="${esc(k)}" data-v="${x.it}">Give it</button>`;
      else item = `<span>Hold: nothing <span class="muted">(its ${esc(E.itemName(now))} ${gives[k] && live.get(gives[k]) ? 'goes to ' + esc(monShort(live.get(gives[k]))) : 'comes off'})</span></span><button class="btn small" data-bpgive="${esc(k)}" data-v="0">Took it</button>`;
      let nat;
      if (x.nat === x.natFrom) nat = `<span>Nature: keep <b>${esc(D.natures[m.nat].n)}</b></span>`;
      else if (m.nat === x.nat) nat = `<span>Nature: <b>${esc(D.natures[x.nat].n)}</b> <span class="done">✓</span></span>`;
      else nat = `<span>Nature: <b>${esc(D.natures[x.nat].n)}</b> <span class="muted">(${esc(natureText(x.nat).replace(/^\S+ \((.*)\)$/, '$1'))}; now ${esc(D.natures[m.nat].n)})</span></span><button class="btn small" data-bpnat="${esc(k)}" data-v="${x.nat}">Changed it</button>`;
      let moves = '';
      const tch = (x.teach || []).filter(t => !(m.mv || []).includes(t.id) || (t.forget != null && (m.mv || []).includes(t.forget)));
      if (x.mv && x.mvFrom && x.mv.join('.') !== x.mvFrom.join('.')) {
        const done2 = (m.mv || []).slice().sort((a, b) => a - b).join('.') === x.mv.slice().sort((a, b) => a - b).join('.');
        moves = done2 ? `<span>Moves: ${x.mv.map(id => esc((E.mv(id) || {}).f || '?')).join(', ')} <span class="done">✓</span></span>`
          : `<span>${tch.map(t => `Teach <b>${esc(E.mv(t.id).f)}</b> <span class="muted">(${esc(teachHow(t))})</span>${t.forget != null ? ` replacing <b>${esc((E.mv(t.forget) || {}).f || '?')}</b>${ADV.deadMove(t.forget) ? ' <span class="muted">(does nothing)</span>' : ''}` : ''}`).join('<br>')}</span><button class="btn small" data-bpmv="${esc(k)}">Taught it</button>`;
      }
      const tags = (isLead ? `<span class="tag lead">${res.doubles ? 'Leads' : 'Lead'}</span>` : f.length ? '' : '<span class="tag">Reserve</span>')
        + (m.box === 'party' ? '' : '<span class="tag">in your box</span>') + (m.lv < cap ? `<span class="tag warn">under the cap (${cap})</span>` : '');
      return `<li class="lu-row${isLead ? ' lead' : ''}" data-lu="${esc(k)}"><span class="lu-n" aria-hidden="true">${j + 1}</span>${icon(m.s)}<div class="lu-body">
        <div class="lu-top"><b>${esc(monName(m))}</b><span class="small muted">Lv ${m.lv}</span>${tags}</div>
        <div class="small">${job}</div>${moves ? `<div class="lu-line small">${moves}</div>` : ''}<div class="lu-line small">${item}</div><div class="lu-line small">${nat}</div></div></li>`;
    }).join('');
    const done = partyMatches(res);
    return `<div class="card lineup-card"><div class="lbl">Bring ${order.length === 6 ? 'these six' : 'these'}, in this order</div><ol class="lu">${rows}</ol>
      ${done ? '<p class="small" style="margin:0"><span class="done">✓</span> Your party is set up like this.</p>' : '<div class="row"><button class="btn primary" id="bp-setup">Set up my party like this</button></div>'}
      <p class="note" style="margin:0">${res.doubles ? 'Your first two lead.' : 'The lead goes first in your party.'} After a faint you pick who comes in: this is the order of the most likely battle, and the Battle step re-plans every turn if it goes another way.${done ? '' : ' The button sets this up here in the Coach (the rest go to your box); do the same in the game.'}</p>
      <p class="note" style="margin:0">Moves change only where it helps this fight, and a move that does nothing (Splash) always goes: old moves come back free from the Move Relearner, and TMs are reusable. Natures change only where it matters (Radical Red's Nature Change service is free). Items come from what you have${S.run.care ? ', care package so far included' : ''}: tick yours under Menu → Pokémon → Bag.</p></div>`;
  }
  /** The plan against the alternatives on the same battles: your Pokemon as they are, changes it tried and dropped,
   *  and the options too close to call. */
  function planCompareHTML(res) {
    const o = res.odds, b0 = res.baseOdds, pc = v => Math.round(100 * v) + '%';
    const odds = x => `${pc(x.pNoLoss)} win with no losses, ${pc(x.pWin)} win`;
    const keyOf = i => (res.roster && res.roster[i] ? res.roster[i].key : null);
    const nameOf = i => { const m = S.roster.find(r => r.key === keyOf(i)); return m ? monShort(m) : '?'; };
    const names = l => listAnd([].concat(l).map(nameOf));
    const sameL = (a, b) => [].concat(a).join(',') === [].concat(b).join(',');
    const swapTxt = l => { const inn = l.filter(i => !res.lineup.includes(i)), out = res.lineup.filter(i => !l.includes(i)); return inn.length ? `bringing ${names(inn)} instead of ${names(out)}` : ''; };
    const out = [];
    if (b0) {
      const g = res.gain, sure = g && g.mean > 2 * g.se;
      const how = [res.baseLineup && swapTxt(res.baseLineup), res.baseLead != null && !sameL(res.baseLead, res.lead) ? `leading with ${names(res.baseLead)}` : ''].filter(Boolean).join(', ');
      out.push(`That's with the moves, held items and natures below. As they are now${how ? ` (${how})` : ''}: ${odds(b0)}, on the same ${b0.runs} battles.${sure ? '' : ' A close call: the changes may not matter much here.'}`);
    } else if (res.tried && res.tried.info) {
      const t = res.tried, what = changeSummary(t.info);
      const worse = t.d && t.d.mean < -2 * t.d.se;
      if (what) out.push(`Also tried: ${esc(what)}. On the same ${t.odds.runs} battles that ${worse ? 'did worse' : 'did no better'} (${odds(t.odds)}, against ${odds(t.vs)} as they are), so your Pokémon stay as they are.`);
    }
    // toss-ups, where they mean something (not in a fight every option wins, or none does)
    const close = (res.close || []).filter(c => !(c.kind === 'setup' && c.use === 'none' && b0)).slice(0, 3);
    if (close.length && o.pWin > 0.01 && o.pNoLoss < 0.99) {
      const line = c => {
        const what = c.kind === 'lead' ? `Leading with ${names(c.lead)}` : c.kind === 'six' ? swapTxt(c.lineup).replace(/^b/, 'B') || 'Another six'
          : c.use === 'none' ? 'Your Pokémon as they are' : c.use === 'moves' ? 'Only the new moves' : c.use === 'gear' ? 'Only the held items and natures' : 'All the changes';
        return `<div>${esc(what)}: ${odds(c.odds)} <span class="muted">(this plan: ${odds(c.vs)}; ${c.n} battles each)</span></div>`;
      };
      out.push(`<b>Toss-ups:</b> these did about as well on the same battles, within the luck of the dice.${close.map(line).join('')}`);
    }
    return out.map(t => `<p class="small" style="margin:0">${t}</p>`).join('');
  }
  /** "Gyarados: Aqua Fang for Splash; Oddish: Modest nature" */
  function changeSummary(info) {
    const out = [];
    for (const x of info || []) {
      const m = S.roster.find(r => r.key === x.key); if (!m) continue;
      const bits = [], from = x.mvFrom || [], to = x.mv || [];
      const added = to.filter(id => !from.includes(id)), gone = from.filter(id => !to.includes(id));
      added.forEach((id, j) => bits.push(`${(E.mv(id) || {}).f || '?'}${gone[j] != null ? ' for ' + ((E.mv(gone[j]) || {}).f || '?') : ''}`));
      if ((x.it || null) !== (x.itFrom || null)) bits.push(x.it ? E.itemName(x.it) : 'no held item');
      if (x.nat !== x.natFrom && D.natures[x.nat]) bits.push(D.natures[x.nat].n + ' nature');
      if (bits.length) out.push(`${monShort(m)}: ${bits.join(', ')}`);
    }
    return out.join('; ');
  }
  function battlePlanHTML(key, bare) {
    const stored = S.plans[key];
    const res = planFits(stored) ? stored : null;
    const running = S.planning && S.planning.key === key;
    let h = `<section class="section" id="bp">${bare ? '' : '<div class="head"><h2>Battle plan</h2><span class="muted small">Simulated with your Pokémon</span></div>'}`;
    if (!res) {
      h += `<div class="card">${stored ? '<p class="small" style="margin:0"><b>A move, nature or held item changed since this plan.</b> Plan again to check the fight with them.</p>' : ''}
        <p class="small" style="margin:0">The Coach picks your six from your party and box and the order to send them in, then the moves, held item and nature for each from what you have (old moves from the Move Relearner, your TMs and the ones on your way). It plays the fight hundreds of times against the boss's exact team and AI, every option on the same dice so luck can't pick the winner: close calls get more battles, and a change is kept only if it beats your Pokémon as they are. Then it writes the turn-by-turn plan: what to click, when to switch, and any sacrifice the plan needs. Takes about 10–40 seconds on a phone.</p>
        ${running ? `<div class="progress"><span style="width:${Math.round(100 * S.planning.frac)}%"></span></div><div class="note" id="bp-status">${esc(S.planning.text || 'Starting…')}</div>` : '<div class="row"><button class="btn primary" id="bp-go">Plan this fight</button></div>'}</div></section>`;
      return h;
    }
    const o = res.odds, b0 = res.baseOdds;
    const verdict = o.pNoLoss >= 0.9 ? 'Solid plan: you win without losing anyone in almost every simulated battle.'
      : o.pNoLoss >= 0.6 ? 'Workable, but things go wrong often enough to matter. Look at the dangers below.'
      : o.pWin >= 0.5 ? 'You usually win, but you usually lose a Pokémon doing it.'
      : 'Your team isn’t ready for this fight yet. Train, catch an answer to the dangers below, or rework movesets.';
    h += `<div class="card rec"><div class="odds">
        <div><span class="big">${Math.round(100 * o.pNoLoss)}%</span><span class="lbl">win, no losses</span></div>
        <div><span class="big">${Math.round(100 * o.pWin)}%</span><span class="lbl">win</span></div>
        <div><span class="big">${o.expLosses.toFixed(1)}</span><span class="lbl">Pokémon lost on average</span></div></div>
      <p class="small" style="margin:0">${esc(verdict)}</p>
      ${planCompareHTML(res)}
      <p class="note" style="margin:0">From ${o.runs} simulated battles against the boss AI ported from Radical Red's engine: the same move scores, fighting styles, targeting and switching rules.${res.battles ? ` ${res.battles.toLocaleString()} battles in all went into choosing, every option on the same dice, so the differences come from the options and not luck.` : ''}</p>
      <div class="row"><button class="btn small" id="bp-redo">Plan again</button></div></div>`;
    h += lineupHTML(res);
    const causes = Object.entries(o.causes).sort((a, b) => b[1] - a[1]).slice(0, 4);
    if (causes.length) h += `<div class="card"><h3>What can go wrong</h3>${causes.map(([k, n]) => `<div class="small">${esc(k)} <span class="muted">· ${Math.round(100 * n / o.runs)}% of battles</span></div>`).join('')}</div>`;
    const sc = res.script;
    h += `<details class="more" open><summary>Turn by turn: the most likely way it goes</summary><ol class="script">${sc.turns.map(t => {
      const d = t.decision;
      const lines = t.lines.filter(l => !/^(Your|Boss) .* uses /.test(l.text) || true).map(l => `<div class="${l.kind === 'faint' ? 'ev faint' : l.kind === 'crit' ? 'ev crit' : 'ev'}">${esc(l.text)}</div>`).join('');
      if (!d) return `<li class="turn start"><div class="t-head"><b>Start</b></div>${lines}</li>`;
      return `<li class="turn ${t.sacrifice ? 'sac' : ''}"><div class="t-head"><b>Turn ${t.turn}</b> · your ${esc(d.you)} (${Math.round(100 * d.youHp)}%) vs their ${esc(d.foe)} (${Math.round(100 * d.foeHp)}%)</div>
        ${d.lines ? `<div class="t-do" style="display:grid;gap:2px">${d.lines.map(l => `<span>${esc(l)}</span>`).join('')}</div>` : `<div class="t-do">${esc(d.action)} ${riskBadge(d.risk || 0)}</div>`}
        ${t.sacrifice ? `<div class="banner">Planned sacrifice: ${esc(t.sacrifice)} is expected to faint here. Every other option was riskier for the rest of your team; its fall gives your next Pokémon a free switch-in.</div>` : ''}
        <div class="t-lines">${lines}</div></li>`;
    }).join('')}</ol>
    <p class="note">${sc.winner === 'p' ? `Ends in a win on turn ${sc.totalTurns}.` : sc.winner === 'a' ? 'In this line the boss wins.' : 'This line stalls out.'} Risk on each turn is the chance that the Pokémon you have in faints before it wins its fight. When something unexpected happens (a crit, a miss, a different move), play it live below: it re-plans from wherever you are.</p></details></section>`;
    return h;
  }
  // ---------------- planning in a background worker (falls back to the page if workers are blocked) ----------------
  let planWorker = null, workerBroken = false, workerSeq = 0;
  const workerJobs = new Map();   // job id -> { onMessage(m), onFail() }
  /** The background worker, started on first use (null when workers are blocked or it broke). One worker runs every
   *  job (fight plans, route odds); messages go to the job by id. */
  function theWorker() {
    if (workerBroken || typeof Worker === 'undefined') return null;
    if (!planWorker) {
      try { planWorker = new Worker('worker.js'); } catch (e) { workerBroken = true; return null; }
      planWorker.onmessage = ev => { const m = ev.data, j = m && workerJobs.get(m.id); if (j) j.onMessage(m); };
      planWorker.onerror = () => workerFailed();
    }
    return planWorker;
  }
  /** The worker crashed or never answered: every job still out runs on the page instead. */
  function workerFailed() {
    workerBroken = true;
    try { if (planWorker) planWorker.terminate(); } catch (e) { /* already gone */ }
    planWorker = null;
    const list = [...workerJobs.values()]; workerJobs.clear();
    for (const j of list) j.onFail();
  }
  /** One job in the background worker (msg: what to do), with progress; onPage(): the same work on the page, used when
   *  the worker can't. ctl.cancel(), when given, gives up on it (the promise rejects with 'stopped'). */
  function inWorker(msg, onProgress, onPage, ctl) {
    const w = theWorker();
    if (!w) return Promise.resolve().then(onPage);
    return new Promise((resolve, reject) => {
      const id = ++workerSeq;
      let started = false;
      const timer = setTimeout(() => { if (!started) workerFailed(); }, 25000);
      const end = () => { clearTimeout(timer); workerJobs.delete(id); };
      const onPageNow = () => Promise.resolve().then(onPage).then(resolve, reject);
      workerJobs.set(id, {
        onMessage(m) {
          started = true;
          if (m.result) { end(); resolve(m.result); }
          else if (m.error) { end(); if (m.error === 'stopped') reject(new Error('stopped')); else onPageNow(); }
          else if (onProgress) onProgress(m.progress, m.text);
        },
        onFail() { end(); onPageNow(); },
      });
      if (ctl) ctl.cancel = () => { if (!workerJobs.has(id)) return; end(); try { w.postMessage({ cancel: id }); } catch (e) { /* gone */ } reject(new Error('stopped')); };
      w.postMessage(Object.assign({ id }, msg));
    });
  }
  function planInBackground(specs, team, opts) {
    const { onProgress, ...rest } = opts || {};
    const onPage = () => SIM.planFight(specs, team, Object.assign({}, opts, { setup: opts && (opts.pool || opts.moves) ? six => ADV.planSetup(six, team, opts.pool || [], { moves: opts.moves || null, doubles: !!opts.doubles }) : null }));
    return inWorker({ specs, team, opts: Object.assign({}, rest, { mode: modeNow(), cleared: !!S.run.postgame }) }, onProgress, onPage);
  }
  function wireBattlePlan() {
    const key = planKey();
    const go = $('#bp-go'); if (go) go.onclick = () => runPlan(key);
    const redo = $('#bp-redo'); if (redo) redo.onclick = () => { delete S.plans[key]; runPlan(key); };
    const res = planNow(key); if (!res) return;
    main.querySelectorAll('[data-bpgive]').forEach(b => b.onclick = () => giveFromPlan(res, b.dataset.bpgive, +b.dataset.v || null));
    main.querySelectorAll('[data-bpnat]').forEach(b => b.onclick = async () => {
      const m = S.roster.find(x => x.key === b.dataset.bpnat); if (!m) return;
      m.nat = +b.dataset.v; flash(`${monShort(m)} is now ${D.natures[m.nat].n}.`); render(); await store.saveMon(m);
    });
    main.querySelectorAll('[data-bpmv]').forEach(b => b.onclick = async () => {
      const m = S.roster.find(x => x.key === b.dataset.bpmv), x = (res.setupBy || {})[b.dataset.bpmv]; if (!m || !x || !x.mv) return;
      m.mv = x.mv.slice(); flash(`${monShort(m)} now knows ${m.mv.map(id => E.mv(id).f).join(', ')}.`); render(); await store.saveMon(m);
    });
    const su = $('#bp-setup'); if (su) su.onclick = () => applyPlanSetup(res);
  }
  /** One of the plan's six gets its item (or takes its item off); whoever the item came from gives it up. */
  async function giveFromPlan(res, key, id) {
    const m = S.roster.find(x => x.key === key); if (!m) return;
    const touched = [m];
    if (id) for (const [giver, taker] of Object.entries(res.gives || {})) {
      const g = taker === key && S.roster.find(x => x.key === giver);
      if (g && g.it === id) { g.it = null; touched.push(g); }
    }
    m.it = id || null;
    flash(id ? `${monShort(m)} now holds ${E.itemName(id)}.` : `${monShort(m)} holds nothing now.`);
    render();
    for (const x of touched) await store.saveMon(x);
  }
  /** Everything at once: these six in your party in the plan's order (the rest to your box), with its items and natures. */
  async function applyPlanSetup(res) {
    const order = planOrder(res), set = res.setupBy || {}, touched = new Set();
    const find = k => S.roster.find(x => x.key === k);
    for (const giver of Object.keys(res.gives || {})) { const g = find(giver); if (g && g.it === (res.before[giver] || {}).it) { g.it = null; touched.add(g); } }
    const first = Math.min(0, ...S.roster.map(x => x.ord || 0)) - order.length - 1;
    order.forEach((k, j) => {
      const m = find(k); if (!m) return;
      const x = set[k]; if (x) { m.nat = x.nat; m.it = x.it || null; if (x.mv && x.mv.length) m.mv = x.mv.slice(); }
      m.box = 'party'; m.ord = first + j; touched.add(m);
    });
    for (const m of alive()) if (m.box === 'party' && !order.includes(m.key)) { m.box = 'box'; touched.add(m); }
    S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
    S.liveLead = null;
    flash('Party set up for this fight. Do the same in the game: lead first.');
    render();
    for (const m of touched) await store.saveMon(m);
  }
  // ---------------- watching fights play out: the most likely battle, a new one with real luck, one that goes wrong ----------------
  const theater = {};   // per fight and team: how the battles you watched went
  /** Who fights: the plan's six and lead when there is a plan, else your party as it is, your first Pokémon leading. */
  function theaterInputs() {
    const key = planKey();
    const res = planNow(key);
    const { specs, team } = planInputs();
    const doubles = !!D.bosses[S.planBoss].dbl;
    if (res && res.lineup) {
      const set = res.setupBy || {};
      const six = res.lineup.map(i => { const k = res.roster[i].key, sp = specs.find(x => x.key === k), x = set[k]; return sp && x ? Object.assign({}, sp, { nat: x.nat, it: x.it || null }, x.mv && x.mv.length ? { mv: x.mv.slice() } : {}) : sp; });
      return { key: 'plan:' + key, res, team, doubles, planned: true, specs: six.filter(Boolean),
        lead: doubles ? [].concat(res.lead).map(l => res.lineup.indexOf(l)) : res.lineup.indexOf(res.lead) };
    }
    const p = party().length ? party() : alive().slice(0, 6);
    return { key: teamKey(), res: null, team, doubles, planned: false, specs: p.map(m => specOf(m, { label: monName(m) })), lead: doubles ? [0, 1] : 0 };
  }
  function tallyText(x) { return `${x.n} simulated battle${x.n === 1 ? '' : 's'} watched for this fight: ${x.won} won, ${x.clean} without a loss.`; }
  function theaterHTML() {
    if (!alive().length) return '';
    const T = theaterInputs();
    if (!T.specs.length) return '';
    const o = T.res && T.res.odds;
    const tl = theater[T.key];
    return `<div class="card theater"><div class="lbl">Watch it play out</div>
      <div class="row">${T.res ? '<button class="btn primary" data-watch="likely">▶ Most likely battle</button>' : ''}
        <button class="btn${T.res ? ' small' : ' primary'}" data-watch="random">▶ ${T.res ? 'A new battle' : 'Simulate the battle'}</button>
        ${!o || o.pNoLoss < 0.999 ? '<button class="btn small" data-watch="bad">▶ One that goes wrong</button>' : ''}</div>
      <p class="note" style="margin:0">${T.planned ? 'The plan’s six and lead, with its items and natures' : 'Your party as it is now, your first Pokémon leading (plan the fight for the Coach’s six and lead)'}, with your moves, against their exact team. Every new battle has its own luck: damage rolls, critical hits, misses and the boss AI’s choices.</p>
      <div class="stage-host" id="th-stage" hidden></div>
      <div class="row small" id="th-ctl" hidden><button class="btn small" id="th-pause">Pause</button><button class="btn small" id="th-next">Next turn</button><button class="btn small" id="th-speed">Speed ${S.thSpeed || 1}×</button><button class="btn small ghost" id="th-close">Close</button></div>
      <div class="th-out" id="th-out" aria-live="polite">${tl ? `<div class="note">${tallyText(tl)}</div>` : ''}</div></div>`;
  }
  function wireTheater() {
    main.querySelectorAll('[data-watch]').forEach(b => b.onclick = () => watchBattle(b.dataset.watch));
    if (S.autoWatch && S.autoWatch === planKey() && $('[data-watch="likely"]')) { S.autoWatch = null; watchBattle('likely'); }
  }
  /** A battle with real luck, run on the page in small batches so it stays responsive; 'bad' looks for one you lose a Pokémon in. */
  async function sampleOnPage(T, mode, onProgress) {
    const tick = () => new Promise(r => setTimeout(r, 0));
    const base = { lead: T.lead, doubles: T.doubles, seed: (Math.floor(Math.random() * 4294967295) >>> 0) || 1 };
    await tick();
    if (mode !== 'bad') return SIM.sampleBattle(T.specs, T.team, base);
    let seed = base.seed, tried = 0;
    while (tried < 150) {
      const r = SIM.sampleBattle(T.specs, T.team, Object.assign({}, base, { seed, mode: 'bad', tries: 6 }));
      tried += r.script ? r.tries : 6;
      if (r.script) return Object.assign(r, { tries: tried });
      seed = r.seed; onProgress(tried); await tick();
    }
    return { script: null, tries: tried };
  }
  const usedMove = text => { const z = /Z-Move \(Z-(.+?)\)/.exec(text); return z ? z[1] : ((/ uses (.+)$/.exec(text) || [])[1] || ''); };
  function battleSummary(sc) {
    const lost = sc.faints || [];
    const head = sc.winner === 'p' ? `You won in ${sc.totalTurns} turns${lost.length ? '' : ' without losing anyone'}.` : sc.winner === 'a' ? `You lost on turn ${sc.totalTurns}.` : `Nobody won in ${sc.totalTurns} turns.`;
    return `<div class="th-sum"><b>${esc(head)}</b>${lost.length ? ` Fainted: ${lost.map(f => `${esc(f.name)} (turn ${f.turn}${f.cause ? ', ' + esc(f.cause) : ''})`).join(', ')}.` : ''}</div>`;
  }
  let theaterRun = 0;
  /** Play a battle on the battle screen as if someone were playing it: the move menu each turn, then the turn. */
  async function watchBattle(mode) {
    const T = theaterInputs();
    const host = $('#th-stage'), ctl = $('#th-ctl'), out = $('#th-out');
    if (!host || !T.specs.length || !window.createStage) return;
    const run = ++theaterRun;
    if (planStage) { planStage.destroy(); planStage = null; }
    let script = null, title = '';
    if (mode === 'likely') { script = T.res && T.res.script; title = 'The most likely battle: average damage rolls, no critical hits or misses.'; }
    else {
      out.innerHTML = `<div class="note">${mode === 'bad' ? 'Looking for a battle where something goes wrong…' : 'Simulating a battle…'}</div>`;
      const r = await sampleOnPage(T, mode, n => { if (run === theaterRun) out.innerHTML = `<div class="note">Looking for a battle where something goes wrong… ${n} tried</div>`; });
      if (run !== theaterRun || !$('#th-stage')) return;   // another battle started, or the page moved on
      if (!r.script) { out.innerHTML = `<div class="note">In ${r.tries} simulated battles you never lost a Pokémon.</div>`; return; }
      script = r.script;
      title = mode === 'bad' ? `A battle where something goes wrong (found ${r.tries === 1 ? 'on the first try' : `in ${r.tries} tries`}).` : 'A new simulated battle with its own luck.';
    }
    if (!script) return;
    const b = D.bosses[S.planBoss];
    host.hidden = false; ctl.hidden = false;
    const stage = planStage = window.createStage(host, stageOpts(b, T.doubles));
    stage.setSpeed(S.thSpeed || 1);
    let paused = false;
    const pauseBtn = $('#th-pause');
    pauseBtn.onclick = () => { paused = !paused; if (paused) stage.pause(); else stage.resume(); pauseBtn.textContent = paused ? 'Resume' : 'Pause'; };
    $('#th-next').onclick = () => { if (paused) { paused = false; stage.resume(); pauseBtn.textContent = 'Pause'; } stage.skip(); };
    $('#th-speed').onclick = () => { S.thSpeed = (S.thSpeed || 1) >= 3 ? 1 : (S.thSpeed || 1) + 1; stage.setSpeed(S.thSpeed); $('#th-speed').textContent = `Speed ${S.thSpeed}×`; };
    $('#th-close').onclick = () => { theaterRun++; stage.destroy(); if (planStage === stage) planStage = null; host.hidden = true; ctl.hidden = true; };
    out.innerHTML = `<div class="note">${esc(title)}</div>`;
    host.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const turns = script.turns || [];
    const first = turns.length && turns[0].lines.length ? turns[0].lines[0].snap : null;
    stage.show({ p: [], a: [], pl: first ? first.pl : [], al: first ? first.al : [] });
    await stage.intro();
    let last = null;
    for (const t of turns) {
      if (!stage.alive) return;
      const d = t.decision;
      stage.caption(d ? `Turn ${t.turn}: ${d.lines ? d.lines.join(' · ') : d.action}` : '');
      // singles: the move menu first, the cursor walking onto the move the Coach picked
      const firstMine = t.lines.find(l => l.who && l.who.side === 'p' && (l.kind === 'move' || l.kind === 'switch'));
      if (!T.doubles && d && last && firstMine && firstMine.kind === 'move') {
        const me = (last.p || []).find(e => e.i === firstMine.who.i);
        const moves = me && me.mv ? me.mv.map(id => E.mv(id)).filter(Boolean) : [];
        const name = usedMove(firstMine.text);
        const pick = moves.findIndex(m => m.f === name || m.n === name);
        if (pick >= 0) { stage.text(`What will ${me.n.replace(/ \(.*\)$/, '')} do?`); await stage.wait(380); await stage.menu(moves.map(m => ({ n: m.f, c: TYPE_COLORS[m.t] || '#888888' })), pick); }
      }
      await stage.play(t.lines);
      if (t.lines.length) last = t.lines[t.lines.length - 1].snap;
      await stage.wait(420);
    }
    if (!stage.alive || run !== theaterRun) return;
    stage.caption(script.winner === 'p' ? `You win in ${script.totalTurns} turns` : script.winner === 'a' ? 'The boss wins this one' : 'Nobody wins this one');
    await stage.say(script.winner === 'p' ? `${b.cls} ${b.n} was defeated!` : script.winner === 'a' ? 'You have no Pokémon left to fight…' : 'The battle stalls out.');
    if (mode !== 'likely') {
      const x = theater[T.key] || (theater[T.key] = { n: 0, won: 0, clean: 0 });
      x.n++; if (script.winner === 'p') { x.won++; if (!(script.faints || []).length) x.clean++; }
    }
    if ($('#th-out') === out) out.innerHTML = battleSummary(script) + (theater[T.key] ? `<div class="note">${tallyText(theater[T.key])}</div>` : '');
  }
  /** quiet: planned from the Play screen (nothing else on the page changes, no replay waits on the Fight screen). */
  async function runPlan(key, quiet) {
    if (S.planning) return;
    const { roster, specs, team } = planInputs();
    S.planning = { key, frac: 0, text: 'Starting…' };
    if (!quiet) render();
    try {
      const res = await planInBackground(specs, team, { doubles: !!D.bosses[S.planBoss].dbl, pool: setupPool(), moves: movePools(roster), onProgress: (frac, text) => {
        S.planning.frac = frac; S.planning.text = text;
        const bar = document.querySelector('#bp .progress span'); if (bar) bar.style.width = Math.round(100 * frac) + '%';
        const st = $('#bp-status'); if (st) st.textContent = text;
      } });
      const before = {}, setupBy = {};
      for (const r of roster) before[r.key] = { nat: r.nat, it: r.it || null, mv: (r.mv || []).slice() };
      for (const x of res.setup || []) setupBy[x.key] = x;
      Object.assign(res, { roster, before, setupBy });
      Object.assign(res, setupSources(res));
      S.plans[key] = res;
      if (!quiet) S.autoWatch = key;
    } catch (e) {
      if (!quiet) flash('Planning failed: ' + (e && e.message ? e.message : e));
      else if (typeof console !== 'undefined') console.warn('planning failed', e);
    } finally {
      S.planning = null;
      if (S.screen === 'run' || S.screen === 'fight') render();
    }
  }
  function movesetSection(P) {
    const p = party(); if (!p.length) return '';
    const pools = movePools(p), dbl = !!D.bosses[S.planBoss].dbl;
    const label = x => (x.tm != null ? teachHow(x) : x.lv != null ? `${x.how}, Move Relearner` : x.tutor ? 'Move Tutor' : x.how);
    return `<details class="more"><summary>Best moves for this fight</summary><div class="section" style="margin-top:8px">${p.map(m => {
      const known = (m.mv || []).filter(id => E.mv(id));
      const set = ADV.fourFor(specOf(m), P.team, pools[m.key] || [], known, dbl);
      const add = set.filter(x => !known.includes(x.id)), drop = known.filter(id => !set.some(x => x.id === id));
      return `<div class="card"><div class="mon-head"><span class="mon-name">${esc(monName(m))}</span><span class="lv">Lv ${m.lv}</span></div>
        <div class="moves">${set.length ? set.map(x => moveChip(x.id, known.includes(x.id) ? 'knows it' : label(x))).join('') : '<span class="muted small">No damaging moves found.</span>'}</div>
        ${add.length ? `<div class="small">${add.map((x, j) => `Teach <b>${esc(E.mv(x.id).f)}</b> <span class="muted">(${esc(label(x))})</span>${drop[j] != null ? ` replacing <b>${esc(E.mv(drop[j]).f)}</b>${ADV.deadMove(drop[j], dbl) ? ' <span class="muted">(does nothing)</span>' : ''}` : ''}`).join('<br>')}</div>` : '<div class="small muted">Its moves are already the best four for this fight.</div>'}</div>`;
    }).join('')}<p class="note">Its best four against this team from what it knows, its old level-up moves (Move Relearner), the TMs you'll have by this fight (yours are reusable) ${S.run.tutors ? 'and move tutors' : ''}: coverage first, then status and stat moves where they turn a matchup.${modeNow() === 'hardcore' ? ' Hardcore-banned moves are left out.' : ''} The battle plan above makes the same kind of choice for the six it brings, checked in simulated battles.</p></div></details>`;
  }
  function claudeSection() {
    return `<section class="section" id="claude-sec" hidden><div class="head"><h2>Game plan from Claude</h2></div>
      <div class="card"><p class="note" style="margin:0">Claude turns the calculations above into a written plan. It only sees these numbers, so check anything surprising with Quick check.</p>
      <div class="row"><button class="btn primary" id="claude-go">Write a game plan</button><button class="btn" id="claude-stop" hidden>Stop</button></div>
      <div class="claude-out" id="claude-out" hidden></div></div></section>`;
  }
  async function wirePlan(P) {
    const sel = $('#plan-boss'); if (sel) sel.onchange = () => { S.planBoss = +sel.value; S.battle.boss = S.planBoss; render(); };
    const ex = $('#plan-ex'); if (ex) ex.onclick = () => { loadExample(); };
    const bt = $('#plan-beaten');
    if (bt) bt.onclick = async () => {
      const i = S.planBoss;
      const group = variantsOf(i);
      S.run.beaten = S.run.beaten.includes(i) ? S.run.beaten.filter(x => !group.includes(x)) : Array.from(new Set(S.run.beaten.concat(group)));
      if (S.run.beaten.includes(i)) S.planBoss = nextBoss();
      render(); await store.saveRun();
    };
    if (!P) return;
    wireBattlePlan();
    const sample = await claudeSample();
    const sec = $('#claude-sec'); if (!sec) return;
    if (!sample) return;
    sec.hidden = false;
    let ctl = null;
    $('#claude-go').onclick = async () => {
      const out = $('#claude-out'); out.hidden = false; out.textContent = 'Thinking…';
      ctl = new AbortController();
      $('#claude-stop').hidden = false; $('#claude-go').disabled = true;
      try {
        await sample(planPrompt(P), { signal: ctl.signal, onText: ({ text }) => { out.textContent = text; } });
      } catch (e) {
        if (e.code === 'not_granted' || e.code === 'sampling_disabled') { sec.hidden = true; }
        else if (e.code !== 'cancelled') out.textContent = (e.text ? e.text + '\n\n' : '') + (e.code === 'rate_limited' ? 'Claude is busy or your usage limit is reached. Try again later.' : 'The plan was interrupted. Try again.');
      } finally { $('#claude-stop').hidden = true; $('#claude-go').disabled = false; }
    };
    $('#claude-stop').onclick = () => ctl && ctl.abort();
  }
  let samplePromise = null;
  function claudeSample() {
    if (!samplePromise) samplePromise = (window.claude && claude.use) ? claude.use('sample').catch(() => null) : Promise.resolve(null);
    return samplePromise;
  }
  function setLine(t) {
    const s = E.sp(t.s);
    return `${s.n} Lv ${t.lv}, ${t.ab}, ${E.itemName(t.it) || 'no item'}, ${D.natures[t.nat].n}; moves: ${(t.mv || []).map(id => E.mv(id).f).join(', ')}`;
  }
  function planPrompt(P) {
    const b = D.bosses[S.planBoss];
    const roster = alive();
    const lines = [];
    lines.push(`You are coaching a hardcore nuzlocke of Pokémon Radical Red 4.1 in ${modeNow() === 'normal' ? 'Normal Mode with Minimal Grinding' : 'Hardcore Mode'}. Rules: a fainted Pokémon is gone for good; no items in battle; set mode (no free switch after a KO); level caps. The boss AI leads with its first Pokémon and, after each KO, sends whichever of its Pokémon it judges best.`);
    lines.push(`\nBoss: ${b.n} (${b.cls})${b.dbl ? ', double battle (the numbers below treat it as singles)' : ''}. Level cap ${b.cap}.`);
    lines.push('Their team in order:');
    P.team.forEach((t, j) => lines.push(`${j + 1}. ${setLine(t)}`));
    lines.push('\nThe player\'s available Pokémon:');
    roster.forEach(r => lines.push(`- ${monName(r)}: ${setLine(r)}${r.box === 'party' ? ' (in party)' : ' (in box)'}`));
    lines.push('\nCalculated 1-on-1 matchups (Smogon damage calculator fed with the ROM\'s real stats; "risk" = chance the player\'s Pokémon faints before winning, assuming the boss uses its strongest move every turn and counting every roll, crit, multi-hit count and miss):');
    P.team.forEach((t, j) => {
      lines.push(`vs ${E.sp(t.s).n}:`);
      P.answers[j].slice(0, 4).forEach(a => {
        const m = a.m;
        if (!m.best) return;
        lines.push(`  ${monName(a.r)}: ${m.verdict === 'safe' ? 'safe (0% risk)' : m.verdict === 'lose' ? 'loses' : fmtRisk(m.risk) + ' risk'}; ${m.best.moveName} ${pct(m.best.minPct)}-${pct(m.best.maxPct)}% per hit, KO in ${isFinite(m.toKOthem) ? m.toKOthem : 'never'}; takes ${m.threat ? m.threat.moveName + ' up to ' + pct(m.threat.maxPct) + '% (crit ' + pct(m.threat.critMaxPct) + '%)' : 'nothing'}; ${m.meFirst ? 'moves first' : 'moves second'}${m.weather ? '; weather ' + m.weather : ''}`);
      });
    });
    lines.push(`\nCalculator's suggested six: ${P.chosen.map(i => monName(roster[i])).join(', ')}; lead ${monName(roster[P.lead])}.`);
    const sim = planNow();
    if (sim) {
      const o = sim.odds;
      lines.push(`\nSimulated plan (${o.runs} battles against the boss AI ported from the game's engine${sim.doubles ? ', double battle' : ''}): win with no losses ${Math.round(100 * o.pNoLoss)}%, win ${Math.round(100 * o.pWin)}%, average losses ${o.expLosses.toFixed(1)}. Bring, in this order: ${planOrder(sim).map(k => { const r = sim.roster.find(x => x.key === k), x = (sim.setupBy || {})[k]; return `${monName(r)} (${x && x.it ? 'holding ' + E.itemName(x.it) : r.it ? 'holding ' + E.itemName(r.it) : 'no item'}, ${D.natures[x ? x.nat : r.nat].n})`; }).join(', ')}; lead ${[].concat(sim.lead).map(i => monName(sim.roster[i])).join(' and ')}.`);
      lines.push('Most likely line, turn by turn:');
      for (const t of sim.script.turns) if (t.decision) lines.push(`  Turn ${t.turn}: ${t.decision.you} vs ${t.decision.foe}: ${t.decision.action} (risk ${fmtRisk(t.decision.risk || 0)})${t.sacrifice ? ' [planned sacrifice]' : ''}`);
      lines.push('Most common ways it goes wrong: ' + Object.entries(o.causes).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} (${Math.round(100 * n / o.runs)}%)`).join('; '));
    }
    lines.push('\nWrite a concise game plan in plain text (no markdown tables, under 250 words): which six to bring and why, the lead, how to handle each of their Pokémon, and the two biggest dangers. Use only the numbers above and never invent damage numbers. If nothing beats one of their Pokémon safely, say so plainly and suggest what kind of Pokémon or move would fix it.');
    return lines.join('\n');
  }

