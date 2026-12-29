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
  /** (v95) A plan belongs to its fight (and the difficulty), nothing else. Player's report: "I'll plan a fight then I do a bunch of the
   *  changes and it asks me to plan again". Until v94 the key held every Pokémon's level and EVs, so a battle on the
   *  walk, a Rare Candy or a catch quietly threw the plan away. Now only you (Plan again) or a finished fight replace it;
   *  what changed since is checked against it instead (planDiffs, planRecheck). */
  function planKey() {
    if (S.planBoss == null) return '';
    return JSON.stringify([modeNow(), S.planBoss]);
  }
  /** What the plan was worked out from: the fight, their team's levels and every Pokemon you could bring (levels, EVs).
   *  Kept on the plan (res.inputs) to say what changed since (keyDiff). */
  function planInputsKey() {
    if (S.planBoss == null) return '';
    const mons = underCap().slice().sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return JSON.stringify([modeNow(), S.planBoss, E.bossTeam(S.planBoss, planTop()).map(t => t.lv), mons.map(r => [r.key, r.s, r.lv, r.ab, r.iv, r.ev])]);
  }
  /** Your team exactly as it is, natures, items and who's in the party included: the one-on-one numbers and watched battles. */
  function teamKey() { return JSON.stringify([modeNow(), S.planBoss, alive().map(r => [r.key, r.s, r.lv, r.nat, r.ab, r.it, r.mv, r.box, r.iv, r.ev])]); }
  /** One-on-one numbers for the fight you're planning (cached until your team changes). */
  function matchups() {
    const key = teamKey();
    if (planCache.key !== key) planCache = { key, plan: E.planBoss(S.planBoss, alive().map(r => specOf(capForm(r))), party().map(r => r.key)) };
    return planCache.plan;
  }
  /** Everything after the battle plan: their team with your answers, the grid, movesets, Claude.
   *  compact: inside a run step, so the answers fold away too. */
  /** (v87) Before a boss: the one or two of theirs most likely to wipe you, the move that does it, and who stops it
   *  (in your party or your PC); attack types most of their team carries and who takes them; what the Coach remembers
   *  from your earlier tries at this trainer. */
  function threatHTML(P, compact) {
    if (!P || !P.team || !P.team.length) return '';
    const b = D.bosses[S.planBoss], roster = alive();
    const rows = roster.map(r => { const f = capForm(r); const sp = E.sp(f.s || r.s); return { name: monShort(r), party: r.box === 'party', types: sp.t, ab: f.ab || r.ab }; });
    const T = ADV.threatCheck(P, rows, { habits: n => habitTally(modeNow(), b.id, n) });
    const nParty = rows.filter(r => r.party).length;
    const lines = T.worst.map(f => {
      const n = f.loses === f.of ? (f.of > 1 ? `all ${f.of} of your party` : 'your only Pokémon') : `${f.loses} of your ${f.of}`;
      const beats = `<b>${esc(f.name)}</b> beats ${n} one on one${f.key ? ` (its ${esc(f.key)} does it)` : ''}.`;
      const verd = v => ({ safe: 'safely', ok: 'well enough', risky: 'but it’s risky', lose: '' }[v]);
      let then;
      if (f.level === 'none') then = `Nobody you have beats it safely.${f.bestParty ? ` Your best shot is <b>${esc(f.bestParty.name)}</b>, so keep it healthy for this one, or plan to wear it down with more than one Pokémon.` : ''}`;
      else if (f.level === 'box') then = `Your best answer is in your PC: <b>${esc(f.bestAll.name)}</b> beats it ${verd(f.bestAll.verdict)}. Put it in your party before the fight.`;
      else if (f.level === 'thin') then = `Only <b>${esc(f.bestParty.name)}</b> beats it, ${verd('risky')}.`;
      else then = `<b>${esc(f.bestParty.name)}</b> stops it ${verd(f.bestParty.verdict)}.`;
      return `<li class="${f.level === 'none' || f.level === 'box' ? 'warn' : ''}">${beats} ${then}</li>`;
    });
    for (const t of T.types) {
      // worth a line when it hits two of your party hard, or your party has no answer and your PC does
      if (t.partyStop.length > 1 || !(t.weak >= 2 || (!t.partyStop.length && t.boxStop.some(x => x.immune)))) continue;
      const all = t.users.length === t.of ? `all ${t.of} of their Pokémon` : `${t.users.length} of their ${t.of}`;
      const imm = t.boxStop.filter(x => x.immune), res = t.boxStop.filter(x => !x.immune);
      const fromBox = imm.length ? `In your PC, <b>${esc(imm[0].name)}</b> is immune to them.` : res.length ? `In your PC, <b>${esc(res[0].name)}</b> resists them.` : 'Nobody in your PC resists them either.';
      const inParty = t.partyStop.length ? `Only <b>${esc(t.partyStop[0].name)}</b> in your party ${t.partyStop[0].immune ? 'is immune to' : 'resists'} them.` : 'Nobody in your party resists them.';
      lines.push(`<li class="${t.partyStop.length || !t.boxStop.length ? '' : 'warn'}">${esc(t.type)} attacks on ${all} (${t.moves.map(esc).join(', ')}). ${inParty}${t.partyStop.length && !t.boxStop.length ? '' : ' ' + fromBox}</li>`);
    }
    // (v91) the lessons from earlier runs about this fight and its Pokémon come first
    if (typeof lessonLines === 'function') { try { lines.unshift(...lessonLines(S.planBoss, E.bossTeam(S.planBoss, b.cap || capNow()))); } catch (e) { /* no lessons */ } }
    { const l = lrnLine(b); if (l) lines.unshift(l); }   // (v154) and from the Coach's own runs
    // (v87) screens, Trick Room and Tailwind: what they change and who in your party deals with them
    const pt = party(), knows = names => pt.filter(r => (r.mv || []).some(id => E.mv(id) && names.includes(E.mv(id).f))).map(monShort);
    const kinds = [...new Set(T.field.map(f => f.kind))];
    for (const k of kinds) {
      const who = [...new Set(T.field.filter(f => f.kind === k).map(f => f.who))].map(esc).join(' and '), taunt = knows(['Taunt']);
      const stop = taunt.length ? ` ${esc(taunt[0])}'s Taunt stops it.` : '';
      if (k === 'reflect' || k === 'light' || k === 'veil') {
        const what = { reflect: 'Reflect (your physical hits do half for 5 turns)', light: 'Light Screen (your special hits do half for 5 turns)', veil: 'Aurora Veil (all your hits do half for 5 turns; it needs hail or snow)' }[k];
        const brk = knows(['Brick Break', 'Psychic Fangs', 'Raging Bull']);
        const side = k === 'reflect' ? 'special attackers' : k === 'light' ? 'physical attackers' : '';
        lines.push(`<li><b>${who}</b> sets ${what}.${side ? ` Your ${side} do better while it's up, or wait it out.` : ' Waiting it out or switching to a Pokémon that can take hits helps.'}${brk.length ? ` ${esc(brk[0])} can break it (Brick Break and the like).` : ''}${stop}</li>`);
      } else if (k === 'trickroom') {
        const slow = pt.slice().map(r => ({ r, s: (E.sp(r.s).s || [])[5] || 0 })).sort((a, b) => a.s - b.s).slice(0, 2).map(x => esc(monShort(x.r)));
        lines.push(`<li class="warn"><b>${who}</b> sets Trick Room: for 5 turns the slower Pokémon moves first.${slow.length ? ` Your slowest (${slow.join(', ')}) do best then.` : ''} Knocking it out before it sets up, or stalling 5 turns, also works.${stop}</li>`);
      } else if (k === 'tailwind') {
        lines.push(`<li><b>${who}</b> sets Tailwind: their side's Speed doubles for 4 turns, so the Coach's speed math changes while it blows.${stop}</li>`);
      }
    }
    const habits = T.foes.filter(f => f.habit.length).map(f => `${esc(f.name)}: ${f.habit.slice(0, 2).map(h => `${esc(h.move)} (${h.n}×)`).join(', ')}`);
    if (habits.length) lines.push(`<li>From your earlier tries, what they did when the Coach guessed something else: ${habits.join('; ')}. The Coach now expects these.</li>`);
    if (!lines.length) lines.push(`<li>None of their Pokémon beats most of your party one on one.</li>`);
    if (!nParty) return '';
    const body = `<ul class="threats">${lines.join('')}</ul>`;
    return compact ? `<div class="card threat-card"><div class="lbl">Threat check</div>${body}</div>` : `<section class="section"><h2>Threat check</h2>${body}</section>`;
  }
  function planExtrasHTML(P, compact) {
    const roster = alive();
    const threat = threatHTML(P, compact);
    const answers = P.team.map((t, j) => {
        const top = P.answers[j].slice(0, 3);
        const none = top.every(a => a.m.verdict === 'lose');
        return `<div class="card">${theirSetHTML(t)}<div class="answers">${top.map(answerHTML).join('')}</div>${none ? '<div class="banner">Nothing in your team beats this one safely. Look for a Pokémon that resists its moves or outspeeds and hits it super-effectively.</div>' : ''}</div>`;
      }).join('');
    let out = threat + (compact
      ? `<details class="more"><summary>Their team, one on one: your best answers</summary><div class="section" style="margin-top:8px">${answers}</div></details>`
      : `<section class="section"><h2>Their team and your answers</h2><p class="note" style="margin:0">One-on-one numbers for each of their Pokémon, with your best three answers.</p>${answers}</section>`);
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
    // (v97) a fight you've beaten isn't planned again by itself (e.g. the Boss tab still showed Miguel after he was
    // beaten, Plan again planned him and the party set-up pulled his six while Archer was the fight ahead): the tab moves
    // on to the planned fight, or the next one. One you pick yourself in the list stays.
    if (S.planBoss != null && S.run && D.bosses[S.planBoss] && typeof lockDone === 'function' && lockDone(D.bosses[S.planBoss], { k: Infinity }) && S.planPicked !== S.planBoss) {
      const nb = typeof planBoss === 'function' ? planBoss() : null;
      S.planBoss = nb ? nb.i : null;
    }
    if (S.planBoss == null) S.planBoss = nextBoss();
    const bi = S.planBoss;
    const b = D.bosses[bi];
    if (b.route) b.cap = capNow();
    const roster = alive();
    let html = `<section class="section">
      <div class="field"><label for="plan-boss">Fight</label><select id="plan-boss" class="inline">${bossOptions(bi)}</select></div>
      <div class="row small"><span class="pill cap">Cap ${fightCap(b)}</span>${b.ms ? `<span class="pill">Win: cap rises to ${b.capAfter}</span>` : ''}${b.dbl ? '<span class="pill warn">Double battle</span>' : ''}${b.wx ? `<span class="pill warn">${esc(WX_PILL[b.wx] || b.wx)} all battle</span>` : ''}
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
  function planTop() { return Math.max(1, ...underCap().map(m => m.lv)); }
  /** (Dec 13) The level cap for the fight you're planning. */
  function planCap() { return fightCap(D.bosses[S.planBoss]); }
  /** (v123) A fight's level cap: its own, or the cap you're on when you've passed it by (Giovanni beaten before Morty:
   *  the cap rose to 56, Rare Candies took the plan's six there, and a cap of 47 then left them all out of Morty's plan as
   *  "over the cap"). A beaten fight keeps its own, as it was fought. */
  function fightCap(b) {
    if (!b) return capNow();
    if (b.route || (S.run.beaten || []).includes(b.i)) return b.cap || capNow();
    return Math.max(b.cap || 0, capNow());
  }
  /** (Dec 13) Who the plan can use: your Pokémon at or under that cap (one caught above it, going ahead for encounters,
   *  can't battle there). Everyone, if none is under it. */
  function underCap() { const cap = planCap(), all = alive(), ok = all.filter(m => m.lv <= cap); return ok.length ? ok : all; }
  /** (Dec 14, v67) The player levels every catch to the cap with Rare Candies, so a Pokémon in your box under the cap is planned
   *  as it will be once you do: at the cap, evolved by level on the way (unless you stopped it evolving), knowing the
   *  moves the game teaches on the way while it has room (four known: it keeps its four, and the plan may teach the new
   *  ones, marked `up`). (v119) Your party too: "Set up my party like this" levels the plan's Pokémon to the cap with
   *  Rare Candies (coach/setup.js), so a plan is made, named and scored for what they'll be then (a Phanpy under the cap
   *  that reaches Donphan's level is planned as Donphan). Returns m itself when nothing changes. */
  const CAPFORM = new Map();
  function capForm(m, cap) {
    cap = cap || planCap();
    if (!m || m.box === 'dead' || !(m.lv < cap)) return m;
    const k = JSON.stringify([m.key, m.s, m.lv, m.mv, m.ab, !!m.noEvo, cap]);
    if (CAPFORM.has(k)) return CAPFORM.get(k);
    const f = Object.assign({}, fightForm(m, cap));
    const mv = (m.mv || []).filter(Boolean), up = [];
    let sp = m.s;
    for (let L = m.lv + 1; L <= cap; L++) {
      const to = m.noEvo ? m.s : evolvedBy(m.s, L);
      const lvl = ((D.learn[to] || {}).l || []).filter(([lv, id]) => (lv === L || (lv === 0 && to !== sp)) && E.mv(id));
      sp = to;
      for (const [, id] of lvl) {
        if (mv.includes(id) || up.some(x => x.id === id)) continue;
        if (mv.length < 4) mv.push(id); else up.push({ id, lv: L });
      }
    }
    f.mv = mv; f.capUp = up; f.capFrom = { s: m.s, lv: m.lv };
    if (CAPFORM.size > 300) CAPFORM.clear();
    CAPFORM.set(k, f);
    return f;
  }
  /** (v119) A Pokémon's name as the plan has it: the form it's planned as (what it evolves into on the way to the cap),
   *  else its own; a nickname stays. res: the plan, whose levelled forms (res.capped) are the ones it was made with. */
  function planShort(m, res) {
    if (!m) return '?';
    if (m.nick) return m.nick;
    const c = res && res.capped && res.capped[m.key];
    const s = c ? (m.lv < c.lv && (m.s === c.from.s || evolvedBy(c.from.s, m.lv) === m.s) ? c.s : m.s) : res ? m.s : capForm(m).s;
    return (E.sp(s) || E.sp(m.s) || {}).n || '?';
  }
  /** (v119) planShort with the species after a nickname, as monName has it. */
  function planName(m, res) {
    if (!m) return '?';
    const n = planShort(Object.assign({}, m, { nick: '' }), res);
    return m.nick ? `${m.nick} (${n})` : n;
  }
  /** (v67) The line under a box Pokémon the plan levelled: "Planned at Lv 34 as Venusaur: level it to the cap first". */
  function capFormNote(m, cap) {
    const f = capForm(m, cap);
    if (f === m) return '';
    return `Planned at Lv ${f.lv}${f.s !== m.s ? ' as ' + E.sp(f.s).n + ` (${E.sp(m.s).n} now)` : ''}: “Set up my party” levels it to the cap with Rare Candies`;
  }
  /** (Dec 13) The line that says who the plan left out for being over the cap ('' when nobody). */
  function overCapNote() {
    const cap = planCap(), over = alive().filter(m => m.lv > cap);
    if (!over.length || over.length === alive().length) return '';
    return `<p class="note" style="margin:0">Left out of this plan, over the level cap of ${cap}: ${over.map(m => `${esc(monName(m))} (Lv ${m.lv})`).join(', ')}.</p>`;
  }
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
    const roster = underCap().filter(m => !breaksRule(rule, capForm(m)));
    const top = planTop();
    const team = planTeam(S.planBoss);   // (v96) with their habits from earlier runs
    return { roster, specs: roster.map(r => specOf(capForm(r), { label: planName(r), keepItem: keepsItem(r) || undefined })), team, top };
  }
  /** The moves each Pokemon can have for the fight you're planning: what it knows, the level-up moves it has passed
   *  (from the Move Relearner, once you've won it in Cerulean), the TMs you have or can get right now (v66: none
   *  that only open further along) and move tutors if you asked for them. { key: [{ id, how, lv, tm, tutor, have, where }] } */
  function movePools(roster, all) {
    // (v142) only the TMs you have: a plan that counted one still lying on Route 2 could never be set up, and its odds
    // were for a team you didn't have. One worth fetching is said on its own (tmTip)
    const tms = all ? tmsByFight(S.planBoss) : tmsHave(), have = new Set(tmsHave()), rl = hasRelearner() !== false, out = {};
    for (const m0 of roster) {
      // (v67) a box Pokémon under the cap: as it will be at the cap (capForm), with the moves it learns on the way
      const m = capForm(m0), known = new Set(m.mv || []), up = new Map((m.capUp || []).map(x => [x.id, x.lv]));
      out[m0.key] = ADV.available(specOf(m), m.lv, tms).filter(x => known.has(x.id) || x.tm != null || x.tutor || (x.lv != null && (rl || up.has(x.id))))
        .map(x => (x.tm != null ? Object.assign({}, x, { have: have.has(x.tm), where: have.has(x.tm) ? '' : tmOnWay(x.tm, S.planBoss) })
          : up.has(x.id) && !(rl && x.lv <= m0.lv) ? Object.assign({}, x, { up: up.get(x.id) }) : Object.assign({}, x)));
    }
    return out;
  }
  /** (v142) A TM you can get now but don't have that would clearly help this plan's six (res.tmTip), looked for once after a
   *  plan that still loses Pokémon: the plan itself uses only what you have. */
  function tmTipSoon(bi, res) { setTimeout(() => { if (!S.planning && !GL.battle) tmTip(bi, res); }, 2500); }
  async function tmTip(bi, res) {
    if (!res || !res.odds || !(res.odds.pNoLoss < 0.95) || !Array.isArray(res.scored) || res.tmTip !== undefined || S.example) return;
    const keep = S.planBoss; S.planBoss = bi; let input, opts;
    try {
      const have = tmsHave(), six = res.scored; if (!tmsByFight(bi).some(t => !have.includes(t))) return;
      const recs = six.map(x => S.roster.find(m => m.key === x.key)); if (!recs.every(Boolean)) return;
      const by = new Map(planInputs().specs.map(x => [x.key, x])), fo = fightOpts(bi), at = i => res.lineup.indexOf(i), l = [].concat(res.lead).map(at);
      input = { six: six.map(x => Object.assign({}, by.get(x.key) || {}, x)), team: planTeam(bi), moves: movePools(recs, true), have };
      opts = Object.assign({ lead: fo.doubles && !fo.ally ? l : l[0] }, fo);
    } catch (e) { return; } finally { S.planBoss = keep; }
    res.tmTip = null;
    try {
      const { tip } = await inWorker({ kind: 'tmtip', input, opts: Object.assign({}, opts, { mode: modeNow(), cleared: !!S.run.postgame }) }, null, async () => ({ tip: await ADV.tmWorth(input, opts) }));
      if (tip) { res.tmTip = tip; keepPlan(bi, res); if (typeof runLog === 'function') runLog('tmTip', { f: (D.bosses[bi] || {}).n || null, tm: tmName(tip.tm), move: (E.mv(tip.id) || {}).f, clean: Math.round(100 * tip.clean), was: Math.round(100 * tip.was.clean) }); if (typeof paintSoon === 'function') paintSoon(true); }
    } catch (e) { /* only a tip */ }
  }
  /** (v142) The tip in a line ('' when there's none, or you have the TM by now: planning again uses it). */
  function tmTipText(res) {
    const t = res && res.tmTip, m = t && S.roster.find(r => r.key === t.key); if (!m) return '';
    const pc = v => Math.round(100 * v) + '%';
    if (tmsHave().includes(t.tm)) return `You have ${tmName(t.tm)} now: plan again to use it.`;
    return `Worth fetching: ${tmName(t.tm)} (${(E.mv(t.id) || {}).f}) for ${planShort(m, res)}, ${tmOnWay(t.tm) || 'not in your case yet'}. ${t.win - t.was.win > t.clean - t.was.clean ? `You win ${pc(t.win)} with it, ${pc(t.was.win)}` : `Nobody faints ${pc(t.clean)} with it, ${pc(t.was.clean)}`} without.`;
  }
  /** Where a move the plan teaches comes from, in words. */
  function teachHow(x) {
    // (v138) as your TM Case is now, not as it was when the plan was made
    if (x.tm != null) { const have = tmsHave().includes(x.tm), where = have ? '' : tmOnWay(x.tm) || x.where; return `${tmName(x.tm)}${have ? ', in your case' : where ? ', ' + where : ', not in your case yet'}`; }
    if (x.up) return `offered at Lv ${x.up} on the way to the cap`;
    if (x.lv != null) return hasRelearner() === false ? 'the Move Relearner, once you win his trial in Cerulean' : 'Move Relearner, in your party menu';
    if (x.tutor) return 'a move tutor';
    return '';
  }
  /** Held items the plan must leave alone: an Everstone on a Pokemon you've stopped evolving. */
  function keepsItem(m) { return !!(m.noEvo && m.it && /^Everstone$/.test(E.itemName(m.it) || '')); }
  /** The held items the plan may hand out, as [id, count]: the care package so far, your bag, what your Pokemon hold. */
  function setupPool() { const held = heldSet(); return [...itemPool()].filter(([id]) => held.has(id) && (D.items[id] || {}).c); }
  /** (v95) Does a plan still stand? Only while all of its six are still with you (alive, in your party or PC). Changes
   *  part-way done are progress on its checklist, not a new team; anything else that differs is named (planDiffs) and
   *  its odds are checked again on their own (planRecheck), and only a real drop asks you to plan again. */
  function planFits(res) {
    if (!res || !res.before || !res.lineup || !res.roster) return false;
    // (v128) a fight with a partner trainer on your side takes only your few: a plan made for more (before v128 the
    // Silph Co. battle with Brendan was planned as six of yours) doesn't stand
    const bi = planBossOf(res), b = bi != null ? D.bosses[bi] : null;
    if (b && b.ally && res.lineup.length > (b.bring || 3)) return false;
    const live = new Set(alive().map(m => m.key));
    return res.lineup.every(i => res.roster[i] && live.has(res.roster[i].key));
  }
  const mvSort = l => (l || []).slice().sort((a, b) => a - b).join('.');
  const mvList = l => (l || []).map(id => (E.mv(id) || {}).f || '?').join(', ');
  /** (v95) What differs from the plan in a way its checklist doesn't cover, in words, one line each: a move it neither
   *  had nor teaches ("Gyarados learned Bite; the plan has Aqua Tail"), a move the plan keeps that's gone, a nature
   *  that's neither, an item that's neither (an item on its way between two of the six is fine, and so is a better
   *  healing item). Teaching one of two planned moves, or one change of several, isn't a difference: it's progress. */
  function planDiffs(res) {
    if (!planFits(res)) return [];
    const live = new Map(alive().map(m => [m.key, m])), out = [];
    const keys = res.lineup.map(i => res.roster[i].key);
    const moving = new Set();   // items any of the six had or get: one of them may be carrying it across
    for (const k of keys) { const was = res.before[k] || {}, x = (res.setupBy || {})[k] || {}; if (was.it) moving.add(was.it); if (x.it) moving.add(x.it); }
    for (const k of keys) {
      const m = live.get(k), was = res.before[k] || {}, x = (res.setupBy || {})[k] || was, name = planShort(m, res);
      const goal = x.mv || was.mv, c = capWay(res, k, m);
      if (goal) {
        const ok = new Set([].concat(was.mv || [], goal, c ? c.mv.concat(c.up) : []));
        const extra = (m.mv || []).filter(id => !ok.has(id)), lost = goal.filter(id => !(m.mv || []).includes(id) && (was.mv || []).includes(id));
        if (extra.length) out.push(`${name} learned ${mvList(extra)}; the plan has ${mvList(goal)}`);
        else if (lost.length) out.push(`${name} forgot ${mvList(lost)}, which the plan uses`);
      }
      if (!(ADV.natSame(m.nat, was.nat) || ADV.natSame(m.nat, x.nat))) out.push(`${name} is ${(D.natures[m.nat] || {}).n || '?'}; the plan has ${(D.natures[x.nat != null ? x.nat : was.nat] || {}).n || '?'}`);
      const it = m.it || null, healOK = it != null && (x.heal || x.wasHeal) && ADV.healRank(it, m.s) >= 0;
      if (!(it === null || it === (was.it || null) || it === (x.it || null) || moving.has(it) || healOK)) out.push(`${name} holds ${E.itemName(it) || '?'}; the plan has ${x.it ? E.itemName(x.it) : 'nothing'}`);
    }
    return out;
  }
  /** (v94) Why a stored plan doesn't stand or differs, in words, for the run log. */
  function planMiss(res) {
    if (!res || !res.before) return 'no plan';
    if (!planFits(res)) {
      const live = new Set(alive().map(m => m.key));
      const gone = res.lineup.map(i => res.roster[i]).filter(r => r && !live.has(r.key)).map(r => r.nick || (E.sp(r.s) || {}).n || '?');
      return `${listAnd(gone)} ${gone.length === 1 ? 'isn’t' : 'aren’t'} on your team any more`;
    }
    return planDiffs(res).join('; ') || 'fits';
  }
  /** (v95) The six as they'll go in once you finish the plan's checklist from where you are: each planned change not made
   *  yet counts as made, and anything that differs from the plan counts as it is now. Specs, in the plan's order. */
  function plannedSpecs(res) {
    const live = new Map(alive().map(m => [m.key, m]));
    return res.lineup.map(i => {
      const k = res.roster[i].key, m = live.get(k), was = res.before[k] || {}, x = (res.setupBy || {})[k];
      if (!m) return null;
      const c = capWay(res, k, m);
      // (v97) one the plan levelled to the cap, on its way there: still the planned cap form (with its own nature and item)
      const t = c ? Object.assign({}, capForm(Object.assign({}, m, { s: c.from.s, lv: c.from.lv, ab: c.from.ab, mv: c.from.mv.slice(), box: 'box' }), c.lv), { nat: m.nat, it: m.it }) : Object.assign({}, m);
      const ok = new Set([].concat(was.mv || [], x && x.mv || [], c ? c.mv.concat(c.up) : []));
      if (x) {
        if (ADV.natSame(m.nat, was.nat) && x.nat != null) t.nat = x.nat;
        if ((m.it || null) === (was.it || null) || m.it == null) t.it = x.it || null;
        if (x.mv && (m.mv || []).every(id => ok.has(id))) t.mv = x.mv.slice();
      }
      if (c && !(x && x.mv) && !(m.mv || []).every(id => ok.has(id))) t.mv = (m.mv || []).slice();
      return specOf(c ? t : capForm(t), { label: planName(m, res), keepItem: keepsItem(m) || undefined });
    });
  }
  /** (v97) The cap form a plan levelled this one to, while it's still on its way there (between the level it had then
   *  and the cap, the same Pokémon or what it evolves into by then); null otherwise. */
  function capWay(res, k, m) {
    const c = res && res.capped && res.capped[k];
    if (!c || !m || !c.from || m.lv > c.lv || m.lv < c.from.lv) return null;
    if (m.s !== c.s && m.s !== c.from.s && evolvedBy(c.from.s, m.lv) !== m.s) return null;
    return c;
  }
  /** (v128) The fight a plan was made for (its inputs name it), or null. */
  /** (v161) A double battle costs more in the real game than in the simulated battles, even with the boss's moves and the
   *  damage as the game has them: over logged ones, losing nobody came out near the simulated chance squared. The page
   *  shows that for a double, called an estimate; plans are still compared on the simulated battles alone. */
  const isEstimate = res => !!(res && res.doubles);
  const cleanSeen = (res, p) => (p != null && isEstimate(res) ? p * p : p);
  function planBossOf(res) { const m = /^\["[^"]*",(\d+),/.exec((res && res.inputs) || ''); return m ? +m[1] : null; }
  /** (v128) A partner trainer's team on your side in this fight (Brendan's at Silph Co.), as the battles take it, or null. */
  function allyTeam(bi) {
    const a = (D.bosses[bi] || {}).ally;
    if (!a || !Array.isArray(a.party) || !a.party.length) return null;
    return a.party.map((m, i) => Object.assign({ key: 'ally' + i, label: E.sp(m.s).n }, m, { lv: m.lv != null ? m.lv : planTop(), nat: m.nat != null ? m.nat : 0,
      ab: E.canonAbility(m.ab || ((E.sp(m.s) || {}).a || [])[0] || null), fr: 255, ai: 7 }));
  }
  /** (v128) What a fight's battles need beyond the two teams: a double battle or not, and a partner's team with how many
   *  of yours go in (the battle simulator's doubles, ally and size). */
  function fightOpts(bi) {
    const b = D.bosses[bi] || {}, ally = b.dbl ? allyTeam(bi) : null;
    return ally ? { doubles: true, ally, size: b.bring || 3 } : { doubles: !!b.dbl };
  }
  /** (v128) The partner trainer's name for this fight (Brendan), or ''. */
  const allyName = bi => (((D.bosses[bi] || {}).ally || {}).n || '');
  /** (v95) The fight's team for a plan, at your level now. */
  // (v96) each with what it kept doing in your earlier runs, so a plan's battles expect it too
  function planTeam(bi) {
    const tid = (D.bosses[bi] || {}).id;
    return E.bossTeam(bi, planTop()).map((t, i) => {
      const label = E.sp(t.s).n, habit = typeof habitTally === 'function' ? SIM.priorHabit(habitTally(modeNow(), tid, label), t.mv) : null;
      return Object.assign({ key: 'b' + i, label }, t, habit ? { habit } : {});
    });
  }
  /** What a re-check is about: the six as they'll go in and their team's levels. The same as at planning time means the
   *  plan's own odds still hold. */
  function planSig(res, bi) {
    const sp = plannedSpecs(res);
    if (sp.some(x => !x)) return '';
    return JSON.stringify([modeNow(), bi, planTeam(bi).map(t => t.lv), sp.map(x => [x.s, x.lv, x.nat, x.it || null, x.mv, x.ab, x.ev || null])]);
  }
  /** (v95) Check a plan's odds again, quietly, when your team has changed since it was made (levels, a move it didn't
   *  plan, an item): the plan's six, lead and changes on the same 200 dice it was judged on. Only a real drop (more than
   *  7 points of wins, or 12 of clean wins) asks you to plan again; otherwise the card says the plan still holds. */
  const RECHECK = { busy: false, timer: 0 };
  function planRecheckSoon(bi) {
    if (RECHECK.timer) clearTimeout(RECHECK.timer);
    RECHECK.timer = setTimeout(() => { RECHECK.timer = 0; planRecheck(bi); }, 4000);
  }
  async function planRecheck(bi) {
    if (bi == null || RECHECK.busy || S.planning || S.example) return;
    if (typeof GL !== 'undefined' && GL.battle) { planRecheckSoon(bi); return; }
    const keep = S.planBoss; S.planBoss = bi;
    let key, res, sig, specs, team;
    try { key = planKey(); res = S.plans[key]; if (!planFits(res)) return; sig = planSig(res, bi); specs = plannedSpecs(res); team = planTeam(bi); }
    finally { S.planBoss = keep; }
    if (!sig) return;
    if (!res.sig0) res.sig0 = sig;   // a plan from before v95 keeps today as its start
    if (sig === res.sig0) { if (res.check) { delete res.check; keepPlan(bi, res); } return; }
    if (res.check && res.check.sig === sig) return;
    RECHECK.busy = true;
    const lead = res.doubles ? [].concat(res.lead).map(l => res.lineup.indexOf(l)) : res.lineup.indexOf(res.lead);
    const opts = Object.assign({ runs: (res.odds && res.odds.runs) || 200, seed: 11, from: 0, lead }, fightOpts(bi));   // (v96) as many battles as the plan's own odds
    try {
      const r = await inWorker({ kind: 'odds', specs, team, opts: Object.assign({}, opts, { mode: modeNow(), cleared: !!S.run.postgame }) }, null, () => SIM.simulateAsync(specs, team, opts));
      if (S.plans[key] !== res) return;
      const o = res.odds || {}, now = { pWin: r.pWin, pNoLoss: r.pNoLoss, runs: r.runs };
      const drop = now.pWin < (o.pWin || 0) - 0.07 || now.pNoLoss < (o.pNoLoss || 0) - 0.12;
      const why = [].concat(planDiffs(res), res.inputs ? [keyDiffNow(res, bi)] : []).filter(x => x && !/^the plan’s inputs changed$/.test(x));
      res.check = { sig, odds: now, drop, why: why.join('; '), at: Date.now() };
      keepPlan(bi, res);
      if (typeof runLog === 'function') runLog('planCheck', { f: (D.bosses[bi] || {}).n || null, win: Math.round(100 * now.pWin), clean: Math.round(100 * now.pNoLoss), was: Math.round(100 * (o.pWin || 0)), drop, why: res.check.why || undefined });
    } catch (e) { /* a failed check leaves the plan as it was */ }
    finally {
      RECHECK.busy = false;
      if (typeof paintSoon === 'function') paintSoon(true);
      if (S.screen === 'run' || S.screen === 'fight') render();
    }
  }
  // ---------------- (v127) the six as you've set them up, played again before the fight ----------------
  // The plan's odds were played with its own six (res.scored). Once the plan's six are all in your party, they're played
  // again as they really are in the game (natures, items, moves, levels, the order you have them in, your first one
  // leading) on fresh battles, and the card shows those odds; well under the plan's (7 points of wins, or 12 of no
  // losses) it says so and asks you to plan again. Before Terry in a run the plan said 64% no losses and the six as set
  // up lost nobody about 22 times in 100 (its Leftovers had been moved after the odds were made: healFill, v127).
  const REAL = { busy: false, timer: 0, seed: 211 };
  /** The plan's six as they are in your party now, or null when one of them isn't in your party. (v132) In the game's own
   *  party order, its first one leading: the run's records are in the order you caught them, so the check led with the
   *  wrong Pokémon (a six that wins 62% was shown as 32%). No game up: the plan's order, its lead first. */
  function realSpecs(res) {
    const keys = res.lineup.map(i => (res.roster[i] || {}).key), p = party();
    if (!keys.every(k => p.some(m => m.key === k))) return null;
    const few = keys.length < p.length && res.ally;   // (v142) with a partner you go in with your few, not the whole party
    const slots = GL.party.filter(Boolean).map(g => g.pid), slot = m => (m.pid ? slots.indexOf(m.pid) : -1);
    const order = p.every(m => slot(m) >= 0) ? null : planOrder(res), at = m => (order ? (order.includes(m.key) ? order.indexOf(m.key) : 99) : slot(m));
    return p.filter(m => !few || keys.includes(m.key)).sort((a, b) => at(a) - at(b)).map(m => specOf(m, { label: planName(m, res), keepItem: keepsItem(m) || undefined }));
  }
  const realSig = (specs, bi) => JSON.stringify([modeNow(), bi, planTeam(bi).map(t => t.lv), specs.map(x => [x.key, x.s, x.lv, x.nat, x.it || null, x.mv, x.ab, x.iv || null, x.ev || null])]);
  function planRealSoon(bi) {
    if (bi == null) return;
    REAL.wait = REAL.wait || new Map();   // (v142) one wait a fight: another fight's no longer took its place
    if (REAL.wait.get(bi)) clearTimeout(REAL.wait.get(bi));
    REAL.wait.set(bi, setTimeout(() => { REAL.wait.delete(bi); planReal(bi); }, 5000));
  }
  async function planReal(bi) {
    if (bi == null || S.example) return;
    if (REAL.busy || S.planning) { planRealSoon(bi); return; }   // (v142) after the one that's running: before, nothing asked again
    if (typeof GL !== 'undefined' && GL.battle) { planRealSoon(bi); return; }
    const keep = S.planBoss; S.planBoss = bi;
    let key, res, specs, team, sig;
    try { key = planKey(); res = S.plans[key]; if (!planFits(res)) return; specs = realSpecs(res); if (!specs) return; team = planTeam(bi); sig = realSig(specs, bi); }
    finally { S.planBoss = keep; }
    if (res.real && res.real.sig === sig) return;
    // (v132) half set up isn't the team you'd fight with. (v142) What's left that the set-up can't do is: then these are
    // the odds you'd go in with
    if (setupBusy() || (setupLeft(res) && setupCan(res) && GL.setupTried !== bi)) return;
    REAL.busy = true;
    // (v142) doubles too: your first two lead (one beside a partner trainer's)
    const fo = fightOpts(bi), opts = { runs: Math.max(200, (res.odds && res.odds.runs) || 200), seed: REAL.seed, from: 0, lead: fo.doubles && !fo.ally && specs.length > 1 ? [0, 1] : 0 };
    if (fo.doubles) opts.doubles = true;
    if (fo.ally) opts.ally = fo.ally;
    try {
      const r = await inWorker({ kind: 'odds', specs, team, opts: Object.assign({}, opts, { mode: modeNow(), cleared: !!S.run.postgame }) }, null, () => SIM.simulateAsync(specs, team, opts));
      if (S.plans[key] !== res) return;
      const o = res.odds || {}, now = { pWin: r.pWin, pNoLoss: r.pNoLoss, runs: r.runs };
      const low = now.pWin < (o.pWin || 0) - 0.07 || now.pNoLoss < (o.pNoLoss || 0) - 0.12;
      res.real = { sig, odds: now, low, at: Date.now() };
      keepPlan(bi, res);
      if (typeof runLog === 'function') runLog('planReal', { f: (D.bosses[bi] || {}).n || null, win: Math.round(100 * now.pWin), clean: Math.round(100 * now.pNoLoss),
        planWin: Math.round(100 * (o.pWin || 0)), planClean: Math.round(100 * (o.pNoLoss || 0)), low, six: specs.map(x => x.label) });
    } catch (e) { /* a failed check leaves the plan as it was */ }
    finally {
      REAL.busy = false;
      if (res.real && !realNow(res)) planRealSoon(bi);   // (v142) your party changed while these were played
      if (typeof paintSoon === 'function') paintSoon(true);
      if (S.screen === 'run' || S.screen === 'fight') render();
    }
  }
  /** (v127) The played-again odds of the six as you have them now, while your party is still as they were played. */
  function realNow(res) {
    if (!res || !res.real) return null;
    // (v135) for the fight the plan was made for: the cards also show it while the Boss tab is on another one
    const own = planBossOf(res), keep = S.planBoss, bi = own != null ? own : keep;
    S.planBoss = bi;
    try { const sp = realSpecs(res); return sp && realSig(sp, bi) === res.real.sig ? res.real : null; } catch (e) { return null; } finally { S.planBoss = keep; }
  }
  /** (v132) Whether the checklist still has something to do (the lead, an item, a move): with the game up only. */
  function setupLeft(res) {
    if (typeof prepItems !== 'function' || !GL.party.some(Boolean)) return false;
    try { return prepItems(res).some(x => !x.ok && !x.info); } catch (e) { return false; }
  }
  /** (v132) The odds that hold right now: the six as set up when they've been played again, the re-check when it found a
   *  drop, else the plan's own. */
  function oddsNow(res) {
    const st = planStanding(res), rl = realNow(res);
    return rl ? rl.odds : st.redo && res.check ? res.check.odds : res.odds;
  }
  // (v132) Under this chance to win, the Coach says not to fight yet. From 155 logged boss fights played again: all 148 at
  // 79% or more were won, 2 of the 7 at 68% or less, and none fell between.
  const HOLD_WIN = 0.75;
  const holdOff = win => win < HOLD_WIN;
  /** What to fix first when the odds are too low: the best catch played out for this fight (coach/routes.js), else what
   *  beats you most. Plain text. */
  function fixFirst(res, bi) {
    if (typeof catchJob === 'function' && !catchJob(bi)) catchSoon(bi);
    const c = typeof bestCatch === 'function' ? bestCatch(bi) : null;
    const now = oddsNow(res).pWin, say = x => `${aAn(x.name)} (${x.where}): ${Math.round(100 * x.win)}% with it`;
    if (c && c.win > now) {
      const f = c.cost ? bestCatch(bi, true) : null;   // one that's sold: the best one that costs nothing, too
      return `First: get ${say(c)}${f && f.win > now ? `, or ${say(f)}` : ''}`;
    }
    const t = topLoss(res);
    return t ? `First: find an answer to ${t[0]}, which beats you most` : 'First: catch help or get better moves';
  }
  function keyDiffNow(res, bi) { const keep = S.planBoss; S.planBoss = bi; try { return keyDiff(res.inputs, planInputsKey()); } finally { S.planBoss = keep; } }
  /** (v158) The TMs the plan teaches that aren't in your TM Case (nor the move known by now): it can't be set up as it is, and
   *  its odds count on a move you can't teach. [{ m, t }] A plan only ever uses the TMs you have (movePools), so these went
   *  since: an older save, or one your run had wrong. */
  function planNoTM(res) {
    if (!res || !res.setupBy || !planFits(res)) return [];
    const have = new Set(tmsHave());
    return res.lineup.flatMap(i => {
      const k = (res.roster[i] || {}).key, m = S.roster.find(r => r.key === k), x = res.setupBy[k];
      return m && x ? (x.teach || []).filter(t => t.tm != null && !have.has(t.tm) && !(m.mv || []).includes(t.id)).map(t => ({ m, t })) : [];
    });
  }
  /** (v95) In words, for the cards: how the plan stands against your team now. { warn, note, redo } where warn is a
   *  difference to fix or a real drop in odds (redo: plan again), note a quiet line that the plan still holds. */
  function planStanding(res) {
    if (!res) return { warn: '', note: '', redo: false };
    const no = planNoTM(res);
    if (no.length) {
      const tms = [...new Set(no.map(x => x.t.tm))].map(t => `${tmName(t)}${tmOnWay(t) ? ` (${tmOnWay(t)})` : ''}`);
      return { warn: `This plan teaches ${listAnd(no.map(({ m, t }) => `${planShort(m, res)} ${mvName(t.id)}`))}, but ${listAnd(tms)} ${tms.length > 1 ? 'aren’t' : 'isn’t'} in your TM Case, so its odds don’t hold. Plan again.`, note: '', redo: true, cant: true };
    }
    const diffs = planDiffs(res), c = res.check, pc = v => Math.round(100 * v) + '%';
    // (v127) your six as set up, played again: well under the plan's odds asks to plan again; else the card says so
    const rl = realNow(res);
    // (v144) while the set-up can still finish the team, that comes first: a party half set up plays worse than the plan
    const half = rl && rl.low && setupInGame() && GL.setupTried !== planBossOf(res) && setupLeft(res) && setupCan(res);
    if (rl && rl.low && !half) return { warn: `Your six as you’ve set them up: you win ${pc(rl.odds.pWin)} and lose nobody ${pc(cleanSeen(res, rl.odds.pNoLoss))} of the time, under the plan’s ${pc(res.odds.pWin)} and ${pc(cleanSeen(res, res.odds.pNoLoss))}. Plan again.`, note: '', redo: true, real: rl };
    if (c && c.drop) return { warn: `Your odds dropped to ${pc(c.odds.pWin)} (the plan had ${pc(res.odds.pWin)})${c.why ? ` after: ${c.why}` : ''}. Plan again.`, note: '', redo: true };
    if (diffs.length) return { warn: `Not in the plan: ${diffs.join('; ')}.${c && c.sig ? ` The odds still hold at ${pc(c.odds.pWin)}.` : ' Checking the odds again…'}`, note: '', redo: false };
    if (rl && !half) return { warn: '', note: `Your six as set up, played again: you win ${pc(rl.odds.pWin)} and lose nobody ${pc(cleanSeen(res, rl.odds.pNoLoss))} of the time.`, redo: false, real: rl };
    if (c) return { warn: '', note: `Your team changed since this plan${c.why ? ` (${c.why})` : ''}; checked again, you win ${pc(c.odds.pWin)}.`, redo: false };
    return { warn: '', note: '', redo: false };
  }
  /** (v95) Save a plan with the run (and keep it here), so a reload or resume keeps it. */
  function keepPlan(bi, res) {
    if (!res || typeof store === 'undefined' || !store.savePlan || !S.run) return;
    const slim = Object.assign({}, res, {
      roster: (res.roster || []).map(r => ({ key: r.key, s: r.s, nick: r.nick || '' })),
      grid: (res.grid || []).map(row => (row || []).map(m => ({ verdict: m.verdict, risk: m.risk || 0 }))),
      heal: undefined, boss: undefined, better: undefined, deep: res.better ? undefined : res.deep });
    store.savePlan(S.run.no, bi, modeNow(), slim);
  }
  /** (v95) On load: this run's saved plans back on the page. */
  let plansLoaded = null;
  async function plansOpen() {
    if (!S.run || S.example || plansLoaded === S.run.no) return;
    const no = S.run.no; plansLoaded = no;
    let docs = []; try { docs = await store.loadPlans(no); } catch (e) { docs = []; }
    if (!S.run || S.run.no !== no) return;
    for (const d of docs.slice().reverse()) {
      const key = JSON.stringify([d.mode, d.bi]);
      if (!S.plans[key] && d.res && d.res.lineup) S.plans[key] = d.res;
    }
    if (docs.length) { try { PWATCH.bi = null; planWatch(); } catch (e) { /* the log never stops the Coach */ } if (typeof paintSoon === 'function') paintSoon(true); render(); }
  }
  /** (v94) A plan key's parts, to say what changed between two: boss levels and every Pokémon the plan could bring. */
  function keyDiff(oldKey, newKey) {
    let a, b; try { a = JSON.parse(oldKey); b = JSON.parse(newKey); } catch (e) { return 'the plan’s inputs changed'; }
    const out = [];
    if (JSON.stringify(a[2]) !== JSON.stringify(b[2])) out.push('their levels changed');
    const A = new Map((a[3] || []).map(x => [x[0], x])), B = new Map((b[3] || []).map(x => [x[0], x]));
    const nm = x => { const r = S.roster.find(m => m.key === x[0]); return r ? monShort(r) : (E.sp(x[1]) || {}).n || '?'; };
    for (const [k, x] of B) {
      const y = A.get(k);
      if (!y) { out.push(`${nm(x)} joined`); continue; }
      if (y[1] !== x[1]) out.push(`${nm(x)} evolved`);
      if (y[2] !== x[2]) out.push(`${nm(x)} Lv ${y[2]} → ${x[2]}`);
      if (y[3] !== x[3]) out.push(`${nm(x)}'s ability changed`);
      if (JSON.stringify(y[5]) !== JSON.stringify(x[5])) out.push(`${nm(x)}'s EVs changed`);
      if (JSON.stringify(y[4]) !== JSON.stringify(x[4])) out.push(`${nm(x)}'s IVs changed`);
    }
    for (const [k, y] of A) if (!B.has(k)) out.push(`${nm(y)} left (fainted, over the cap or gone)`);
    return out.join('; ') || 'the plan’s inputs changed';
  }
  /** (v106, fix 6) What a plan is worked out from, apart from how your team is set up now (since v105 the plan doesn't
   *  hang on that): the fight and the level cap, their team (levels, and their habits from your earlier fights), every
   *  Pokémon you could bring as the plan has them (form, level, ability, IVs, EVs), the held items you own and the moves
   *  each can be taught (TMs, the Move Relearner, tutors). Plan again with the same basis keeps the plan. */
  function planBasis() {
    if (S.planBoss == null) return '';
    const bi = S.planBoss, rule = bossRule(bi);
    const roster = underCap().filter(m => !breaksRule(rule, capForm(m))).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const mons = roster.map(m => { const f = capForm(m); return [m.key, f.s, f.lv, f.ab || m.ab || null, m.iv || null, m.ev || null]; });
    const team = planTeam(bi).map(t => [t.s, t.lv, t.habit ? JSON.stringify(t.habit) : 0]);
    const pool = setupPool().map(([id, c]) => [+id, c]).sort((a, b) => a[0] - b[0]);
    const pools = movePools(roster);
    const moves = roster.map(m => [m.key, [...new Set((pools[m.key] || []).map(x => x.id))].sort((a, b) => a - b)]);
    return JSON.stringify([modeNow(), bi, planCap(), team, mons, pool, moves]);
  }
  /** (v106) What changed between two bases, in words ('' when nothing did, or for a plan from before v106). */
  function basisDiff(oldB, newB) {
    let a, b; try { a = JSON.parse(oldB); b = JSON.parse(newB); } catch (e) { return ''; }
    if (!Array.isArray(a) || !Array.isArray(b)) return '';
    const out = [], nm = k => { const r = S.roster.find(m => m.key === k); return r ? monShort(r) : 'one of yours'; };
    if (a[2] !== b[2]) out.push(`the level cap is ${b[2]} (was ${a[2]})`);
    const ta = a[3] || [], tb = b[3] || [];
    if (JSON.stringify(ta.map(t => t[0])) !== JSON.stringify(tb.map(t => t[0]))) out.push('their team changed');
    else if (JSON.stringify(ta.map(t => t[1])) !== JSON.stringify(tb.map(t => t[1])) && a[2] === b[2]) out.push('their levels changed');   // (with the cap: the cap says it)
    if (JSON.stringify(ta.map(t => t[2])) !== JSON.stringify(tb.map(t => t[2])) && JSON.stringify(ta.map(t => t[0])) === JSON.stringify(tb.map(t => t[0]))) out.push('the Coach learned more of their habits');
    const A = new Map((a[4] || []).map(x => [x[0], x])), B = new Map((b[4] || []).map(x => [x[0], x]));
    for (const [k, x] of B) {
      const y = A.get(k);
      if (!y) { out.push(`${nm(k)} joined`); continue; }
      if (y[1] !== x[1]) out.push(`${nm(k)} evolved`);
      else if (y[2] !== x[2] && !(a[2] !== b[2] && x[2] === b[2])) out.push(`${nm(k)} Lv ${y[2]} → ${x[2]}`);   // (at the new cap: the cap says it)
      if (y[3] !== x[3]) out.push(`${nm(k)}'s ability changed`);
      if (JSON.stringify(y.slice(4)) !== JSON.stringify(x.slice(4))) out.push(`${nm(k)}'s IVs or EVs changed`);
    }
    for (const [k] of A) if (!B.has(k)) out.push(`${nm(k)} left (fainted, over the cap or gone)`);
    const ia = new Map(a[5] || []), ib = new Map(b[5] || []), iname = id => E.itemName(id) || 'an item';
    const got = [...ib].filter(([id, c]) => c > (ia.get(id) || 0)).map(([id]) => iname(id)), lost = [...ia].filter(([id, c]) => c > (ib.get(id) || 0)).map(([id]) => iname(id));
    if (got.length) out.push(`you have ${listAnd(got)} now`);
    if (lost.length) out.push(`no more ${listAnd(lost)}`);
    const ma = new Map(a[6] || []);
    for (const [k, ids] of b[6] || []) {
      if (!A.has(k) || !ma.has(k)) continue;
      const was = new Set(ma.get(k)), now = new Set(ids);
      const add = ids.filter(id => !was.has(id)), gone = [...was].filter(id => !now.has(id));
      if (add.length) out.push(`${nm(k)} can learn ${listAnd(add.slice(0, 3).map(id => (E.mv(id) || {}).f || '?'))}${add.length > 3 ? ' and more' : ''}`);
      if (gone.length) out.push(`${nm(k)} can't learn ${listAnd(gone.slice(0, 3).map(id => (E.mv(id) || {}).f || '?'))} any more`);
    }
    return out.length > 8 ? out.slice(0, 7).join('; ') + `; and ${out.length - 7} more` : out.join('; ');
  }
  /** (v106, fix 6) Plan again (the plan page's and the card's button; harder: Think harder). When nothing the plan was
   *  worked out from has changed (planBasis) and its odds haven't dropped, the plan stands: another search on the same
   *  battles only reshuffles its close calls (seen before one fight: 80%, 58%, then 72%). Otherwise it plans again with
   *  the plan you have in the race (it stays unless the new pick is clearly better) and says what changed. Think harder
   *  always searches again, the plan you have in the race too. Returns the plan's promise, or null when it stood. */
  function planAgain(key, where, harder, quiet) {
    const res = S.plans[key], f = (D.bosses[S.planBoss] || {}).n || null;
    const old = res && planFits(res) && !planNoTM(res).length ? res : null;   // (v158) one it can't set up any more isn't in the race
    if (!harder && old && old.basis && old.basis === planBasis() && !(old.check && old.check.drop)) {
      runLog('planKept', { f, where, why: 'nothing changed' });
      flash(`Nothing that changes this fight has changed since this plan (your Pokémon, the level cap, your items and moves, what the Coach knows of ${f || 'them'}), so it stands.${res.deep || deepOn(S.planBoss) ? '' : ' Think harder searches longer.'}`);
      return null;
    }
    // (v147) Think harder is the deeper search on the plan you have (coach/deeper.js), where there's one to be had
    if (harder && old && deepCan(old)) { runLog('planHarder', { f, where }); return deepStart(key, S.planBoss, old); }
    runLog(harder ? 'planHarder' : 'planAgain', { f, where });
    delete S.plans[key];
    return runPlan(key, quiet, harder, old);
  }
  /** (v106) Why the plan was made again and how the plan you had did against the new pick on the same battles: kept
   *  (yours still did best, or the new one wasn't clearly better) or replaced. '' when neither applies. */
  function planWhyText(res) {
    if (!res) return '';
    const why = res.why ? `Planned again after: ${res.why}.` : '';
    const v = res.keptVs, pc = x => Math.round(100 * (x || 0));
    if (!v || !v.kept || !v.rival) return why;
    let how;
    if (res.keptAt) how = v.d && v.d.mean > 0
      ? `The best new plan won ${pc(v.rival.pWin)}% to your plan’s ${pc(v.kept.pWin)}% on the same ${v.n} battles: too close to call, so your plan stays.`
      : `Your plan still did best: it won ${pc(v.kept.pWin)}% on the same ${v.n} battles, the best new one ${pc(v.rival.pWin)}%.`;
    else how = `Your old plan won ${pc(v.kept.pWin)}% on the same ${v.n} battles; this one ${pc(v.rival.pWin)}%, clearly better.`;
    return why ? `${why} ${how}` : how;
  }
  /** (v109, fix 8) The calls the battles couldn't make, in a line: another lead, or another Pokémon in the six, that did as
   *  well as the plan's on the same battles, within the luck of the dice. '' when there's none, or where it can't
   *  matter (every option wins without a loss, or none wins). */
  function planEvenText(res) {
    const o = res && res.odds;
    if (!o || !(o.pWin > 0.01 && o.pNoLoss < 0.99)) return '';
    const keyOf = i => (res.roster && res.roster[i] ? res.roster[i].key : null);
    const nameOf = i => { const m = S.roster.find(r => r.key === keyOf(i)); return m ? planShort(m, res) : '?'; };
    const names = l => listAnd([].concat(l).map(nameOf));
    const out = [], close = res.close || [];
    const lead = close.find(c => c.kind === 'lead' && c.lead != null), six = close.find(c => c.kind === 'six' && Array.isArray(c.lineup));
    if (lead) out.push(`leading with ${names(lead.lead)}`);
    if (six) {
      const inn = six.lineup.filter(i => !res.lineup.includes(i)), gone = res.lineup.filter(i => !six.lineup.includes(i));
      if (inn.length && gone.length) out.push(`bringing ${names(inn)} instead of ${names(gone)}`);
    }
    return out.length ? `Even calls: ${listAnd(out)} did as well on the same battles. Either way is fine.` : '';
  }
  /** (v94) Watch the plan the Coach is working to (the locked fight, else the next one): log when it stops standing or
   *  differs from your team and why, and each of its changes as you make it. (v95) It also starts the quiet re-check of
   *  the odds when your team has changed since the plan. */
  const PWATCH = { bi: null, state: '', key: '', done: new Set() };
  function planWatch() {
    if (S.example) return;
    let b = null; try { b = planBoss(); } catch (e) { b = null; }
    if (!b) return;
    const key = planKeyFor(b.i), stored = key ? S.plans[key] : null;
    let state, why = '';
    if (!stored) state = 'none';
    else if (!planFits(stored)) { state = 'off'; why = planMiss(stored); }
    else { const d = planDiffs(stored); state = d.length ? 'differs' : 'ok'; why = d.join('; '); }
    if (b.i !== PWATCH.bi) PWATCH.done = new Set();
    if (typeof runLog === 'function' && (b.i !== PWATCH.bi || state !== PWATCH.state || (state !== 'ok' && why !== PWATCH.why))) {
      const words = { ok: 'the plan fits your team', none: 'no plan yet', differs: 'the plan stands; something differs from it', off: 'one of the plan’s six is gone: plan again' }[state];
      runLog('planState', { f: b.n, state, says: words, why: why || undefined });
    }
    Object.assign(PWATCH, { bi: b.i, state, why, key });
    if (state === 'ok' || state === 'differs') { planRecheckSoon(b.i); planRealSoon(b.i); }
    // each planned change, once done (moves, nature, held item), and how many are left
    if ((state === 'ok' || state === 'differs') && typeof runLog === 'function') {
      const res = stored, live = new Map(alive().map(m => [m.key, m]));
      let all = 0, done = 0; const fresh = [];
      for (const i of res.lineup) {
        const k = res.roster[i].key, m = live.get(k), x = (res.setupBy || {})[k], was = res.before[k] || {};
        if (!m || !x) continue;
        const name = planShort(m, res);
        const steps = [];
        if (x.mv && mvSort(x.mv) !== mvSort(was.mv)) for (const id of x.mv.filter(id => !(was.mv || []).includes(id))) steps.push(['mv' + id, `${name}: learn ${(E.mv(id) || {}).f || '?'}`, (m.mv || []).includes(id)]);
        if (x.nat != null && !ADV.natSame(x.nat, was.nat)) steps.push(['nat', `${name}: ${(D.natures[x.nat] || {}).n || '?'} nature`, ADV.natSame(m.nat, x.nat)]);
        if ((x.it || null) && x.it !== (was.it || null)) steps.push(['it', `${name}: hold ${E.itemName(x.it) || '?'}`, (m.it || null) === x.it]);
        for (const [f, words, ok] of steps) { all++; if (ok) { done++; const id = k + ':' + f; if (!PWATCH.done.has(id)) { PWATCH.done.add(id); fresh.push(words); } } }
      }
      if (fresh.length) runLog('planStep', { f: b.n, did: fresh, done: `${done} of ${all}` });
    }
  }
  /** (v69) Nobody goes into the fight empty-handed: each of the plan's six that would hold nothing gets the best
   *  healing item the run can spare (Leftovers, Sitrus Berry, Berry Juice, Oran Berry...: what's in your bag, or one a
   *  Pokemon you don't bring gives up). (v70) With the game running, "your bag" is the game's own bag, so the plan only
   *  hands out what you really carry: an item it picked that isn't there (a care package spot you haven't walked over yet)
   *  gives way to one you have, and the lineup says where the better one is. With none to spare, it says so plainly and
   *  names the next one. Done again whenever the bag changes. */
  /** (v119) A plan's natures as the Nature Change man has them: a neutral one is his Bashful, and a Pokémon that's
   *  neutral already keeps its own (plans made before v119 could ask for Hardy, which he doesn't offer). */
  function natFix(res) {
    for (const x of Object.values(res.setupBy || {})) {
      if (!x || x.nat == null) continue;
      if (x.natFrom != null && ADV.natSame(x.nat, x.natFrom)) x.nat = x.natFrom;
      else x.nat = ADV.natAsk(x.nat);
    }
    return res;
  }
  /** (v142) What each of the plan's six should be, for all of them and not only the ones it changes: one it leaves as it
   *  is gets an entry too (asIs), from the six exactly as their odds were played (res.scored), so the checklist and the
   *  set-up compare the whole team with the game. */
  function planGoal(res) {
    if (!res || !res.lineup || !res.roster || !Array.isArray(res.scored) || !res.before) return res;
    const set = res.setupBy = res.setupBy || {}, by = new Map(res.scored.map(x => [x.key, x]));
    for (const i of res.lineup) {
      const k = (res.roster[i] || {}).key, s = by.get(k), was = res.before[k];
      if (!s || !was || set[k]) continue;
      const c = (res.capped || {})[k], mv = (s.mv || []).slice();
      set[k] = { key: k, asIs: true, nat: s.nat, natFrom: was.nat, it: s.it || null, itFrom: was.it || null, mv, mvFrom: ((c && c.mv) || was.mv || mv).slice(), teach: [], gIt: 0, gNat: 0, gMv: 0 };
    }
    return res;
  }
  /** (v142) What a Pokémon of yours holds now (your run follows the game), or what it held when the plan was made. */
  function holdsNow(res, k) { const m = S.roster.find(x => x.key === k); return (m ? m.it : ((res.before || {})[k] || {}).it) || null; }
  function healFill(res) {
    if (!res || !res.lineup || !res.roster) return res;
    planGoal(res);
    natFix(res);
    // (v142) who of the six holds what counts too: a berry eaten in a battle leaves the bag as it was
    const sig = healSig() + '|' + res.lineup.map(i => holdsNow(res, (res.roster[i] || {}).key) || 0).join(',');
    if (res.heal === sig) return res;
    res.heal = sig;
    res.setupBy = res.setupBy || {};
    const set = res.setupBy, live = new Map(S.roster.map(m => [m.key, m]));
    const keys = planOrder(res).filter(k => live.has(k));
    // back to the plan's own picks (a bag change can make a different item the one to give). (v127) The plan's own pick
    // is the item its odds were played with (res.scored), a healing one included: before, one the advice had marked as
    // healing counted as handed out here and was given again below
    const scored = Array.isArray(res.scored) ? new Map(res.scored.map(x => [x.key, x])) : null;
    for (const k of Object.keys(set)) {
      const x = set[k];
      if (scored && scored.has(k) && !x.made) x.itPlan = scored.get(k).it || null;
      else if (!('itPlan' in x)) x.itPlan = x.heal || x.made ? null : (x.it || null);
      if (x.heal || x.wasHeal || x.made) x.wasHeal = true;   // a healing item handed out here (it may be on the Pokemon already)
      x.it = x.itPlan; delete x.heal; delete x.healNone; delete x.better; delete x.upgrade;
    }
    const left = new Map(setupPool());
    const take = id => { if (id == null) return false; const n = left.get(id) || 0; if (n <= 0) return false; left.set(id, n - 1); return true; };
    const holds = k => live.get(k).it || null;
    const isHeal = (id, sid) => id != null && ADV.healRank(id, sid) >= 0;
    // 1. the ones that keep what they hold (a healing item already given stays where it is)
    const keep = new Set();
    for (const k of keys) {
      const x = set[k], m = live.get(k), h = holds(k);
      if (h == null) continue;
      if (!x || x.it === h || (x.wasHeal && x.it == null && isHeal(h, m.s))) { if (x && x.it !== h) { x.it = h; x.heal = true; } take(h); keep.add(k); }
    }
    // 2. the plan's picks that come from somewhere: only if the item is really there
    for (const k of keys) {
      const x = set[k]; if (!x || keep.has(k) || x.it == null) continue;
      if (!take(x.it)) { x.upgrade = x.it; x.it = holds(k) != null && take(holds(k)) ? holds(k) : null; }
    }
    // 3. (v72) the best healing item for everyone who holds one or nothing: a weaker one (an Oran Berry while a Sitrus
    // Berry or Berry Juice sits in your bag) gives way to the best you have, the lead first, then in the order they come
    // in. An item that isn't for healing (the plan picked it because it wins more of the fight) stays, and so does a kept Everstone.
    // (v127) A healing item the plan picked itself, and that you have, stays where the plan put it: the plan's odds were
    // played with it there. Before v127 they were handed out again here, the lead first, after the odds were made:
    // Terry's plan put Leftovers on Swampert, this moved them to Cryogonal, and that six loses nobody about 26 times in
    // 100 against the 58 to 70 the plan was scored on.
    const slots = keys.filter(k => {
      const m = live.get(k), x = set[k], it = x ? x.it : holds(k);
      if (keepsItem(m)) return false;
      if (x && !x.made && !x.asIs && x.itPlan != null && x.it === x.itPlan) return false;
      return it == null || isHeal(it, m.s);   // an item that isn't for healing (one the plan picked to win more) stays
    });
    for (const k of slots) { const x = set[k], it = x ? x.it : holds(k); if (it != null) left.set(it, (left.get(it) || 0) + 1); }
    // which healing items go out: the best you have, one for each of them in order. Whoever already holds one of
    // those keeps it (no needless swaps); the rest go out best first, the lead first.
    const sludge = [...left.keys()].find(id => E.itemName(id) === 'Black Sludge');
    const poison = sid => ((E.sp(sid) || {}).t || []).includes('Poison');
    const pick = (pool, m) => {
      const sid = m.s, h = ADV.bestHeal(pool, m);
      // a Poison type takes the Black Sludge (it heals the same) and leaves the Leftovers for someone else
      return h != null && poison(sid) && E.itemName(h) === 'Leftovers' && sludge != null && (pool.get(sludge) || 0) > 0 ? sludge : h;
    };
    const chosen = new Map();
    for (const k of slots) { const h = pick(left, live.get(k)); if (h != null && take(h)) chosen.set(h, (chosen.get(h) || 0) + 1); }
    const giveOut = new Map();
    for (const k of slots) {
      const x = set[k], it = x ? x.it : holds(k);
      if (it != null && (chosen.get(it) || 0) > 0) { chosen.set(it, chosen.get(it) - 1); giveOut.set(k, it); }
    }
    for (const k of slots) {
      if (giveOut.has(k)) continue;
      const m = live.get(k);
      let h = pick(chosen, m);
      if (h != null) chosen.set(h, chosen.get(h) - 1);
      else if ((h = pick(left, m)) != null) take(h);
      giveOut.set(k, h);
    }
    for (const k of slots) {
      const m = live.get(k), x0 = set[k], was = x0 ? x0.it : holds(k), h = giveOut.get(k);
      const rk = h != null ? ADV.healRank(h, m) : -1, nb = h != null && rk > 0 ? nextHeal(m, rk) : null;
      if (h != null && h === was) { if (x0 && x0.heal && nb) x0.better = nb; continue; }   // it keeps what it has
      const x = x0 || (set[k] = { key: k, made: true, nat: m.nat, natFrom: m.nat, it: null, itFrom: m.it || null, mv: (m.mv || []).slice(), mvFrom: (m.mv || []).slice(), teach: [], gIt: 0, gNat: 0, gMv: 0 });
      if (h != null) { x.it = h; x.heal = true; if (nb) x.better = nb; }
      else { x.it = null; x.healNone = true; }
    }
    Object.assign(res, setupSources(res));
    return res;
  }
  function healSig() {
    const bag = typeof liveBag === 'function' ? liveBag() : null;
    return bag ? 'bag:' + [...bag].map(x => x.join('x')).sort().join(',') : 'nobag';
  }
  function healWhere(id) {
    const w = laterPool().get(id);
    return w ? (/^in /.test(w) ? `the care package spot ${w}` : w) : null;
  }
  /** The next healing item still to come (the care package; with the game running, also one you haven't walked over
   *  yet), for a Pokemon left with none, or one better than rank `than`: [name, where] or null. */
  function nextHeal(who, than) {
    let best = null, rk = than == null ? 1e9 : than;
    for (const [id, w] of laterPool()) { const r = ADV.healRank(id, who); if (r >= 0 && r < rk) { rk = r; best = [E.itemName(id), /^in /.test(w) ? `the care package spot ${w}` : w]; } }
    return best;
  }
  /** The plan for the fight you're on, if it still fits your team. */
  function planNow(key) { const res = S.plans[key || planKey()]; return planFits(res) ? healFill(res) : null; }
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
    const bag = liveBag();
    if (bag) for (const [id, n] of bag) free.set(id, { n, where: 'in your bag' });   // (v70) the game's own bag
    else {
      for (const [id, w] of care) if (held.has(id)) free.set(id, { n: 99, where: `care package, ${w}` });
      for (const id of S.run.bag || []) if (!free.has(id)) free.set(id, { n: 1, where: 'in your bag' });
    }
    // Pokemon that give up an item: ones you don't bring first, then any of the six the plan gives something else
    const giving = res.roster.filter(m => { const was = holdsNow(res, m.key); return was && (!sixKeys.has(m.key) || (set[m.key] || {}).it !== was); })
      .sort((a, b) => (sixKeys.has(a.key) ? 1 : 0) - (sixKeys.has(b.key) ? 1 : 0));
    const sources = {}, gives = {};
    for (const i of res.lineup) {
      const k = res.roster[i].key, x = set[k];
      if (!x || !x.it || holdsNow(res, k) === x.it) continue;   // (v142) as it is now, not as it was when planned
      const f = free.get(x.it);
      if (f && f.n > 0) { f.n--; sources[k] = f.where; continue; }
      const g = giving.findIndex(m => holdsNow(res, m.key) === x.it);
      if (g >= 0) { const m = giving[g]; sources[k] = `take it from ${monShort(m)}${sixKeys.has(m.key) ? '' : m.box === 'party' ? ' (you don’t bring it)' : ' (in your box)'}`; gives[m.key] = k; giving.splice(g, 1); }
      else sources[k] = 'one of your Pokémon holds it';
    }
    return { sources, gives };
  }
  /** Is your party this plan's six, in its order, with its items and natures? */
  function partyMatches(res) {
    const order = planOrder(res), p = party(), set = res.setupBy || {};
    if (p.length !== order.length || p.some((m, j) => m.key !== order[j])) return false;
    if (GL.party.some(Boolean)) return setupState(res).ready;   // (v142) with the game up, what the card says: an item that ran out isn't "set up"
    const mvKey = l => (l || []).slice().sort((a, b) => a - b).join('.');
    return p.every(m => { const x = set[m.key]; return !x || (ADV.natSame(m.nat, x.nat) && (m.it || null) === (x.it || null) && (!x.mv || mvKey(m.mv) === mvKey(x.mv))); });
  }
  function riskBadge(r) { return verdictBadge({ verdict: r <= 1e-9 ? 'safe' : r <= 0.05 ? 'ok' : r <= 0.35 ? 'risky' : 'lose', risk: r }); }
  const listAnd = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  /** Who to bring, in order, each with the held item and nature the plan gives it and a button to say you've done it. */
  function lineupHTML(res) {
    const order = planOrder(res), set = res.setupBy || {}, faces = (res.script && res.script.faces) || {};
    const leads = [].concat(res.lead).map(i => res.roster[i].key);
    const live = new Map(S.roster.map(m => [m.key, m]));
    // (v109, fix 8) a lead the battles couldn't tell from this one: said on the lead's row
    const evenLead = (res.odds && res.odds.pWin > 0.01 && res.odds.pNoLoss < 0.99 && (res.close || []).find(c => c.kind === 'lead' && c.lead != null)) || null;
    const evenNames = evenLead ? listAnd([].concat(evenLead.lead).map(i => { const r = res.roster[i], m = r && live.get(r.key); return m ? planShort(m, res) : '?'; })) : '';
    const cap = capNow(), src = res.sources || {}, gives = res.gives || {};
    const gone = new Map(prepItems(res).filter(x => x.gone && x.gone !== 'mv').map(x => [x.k, x]));
    const rows = order.map((k, j) => {
      const m = live.get(k); if (!m) return '';
      const x = set[k] || { nat: m.nat, natFrom: m.nat, it: m.it || null, itFrom: m.it || null };
      const isLead = leads.includes(k), f = faces[k] || [];
      const job = f.length ? `Takes on ${esc(listAnd(f))}` : 'In reserve: doesn’t come in, in the most likely battle. It’s there for when things go wrong.';
      const now = m.it || null;
      let item;
      const bagKnown = !!liveBag();
      const up = x.upgrade != null ? ` The plan’s first pick, ${esc(E.itemName(x.upgrade))}, isn’t in your bag yet${healWhere(x.upgrade) ? `: it’s at ${esc(healWhere(x.upgrade))}` : ''}.` : '';
      const better = x.better ? ` ${esc(x.better[0])} is better once you have it: ${esc(x.better[1])}.` : '';
      const healWhy = x.heal ? `<span class="muted"> · ${now == null ? 'so it doesn’t go in with nothing' : ADV.healRank(now, m.s) >= 0 ? 'the best healing item you have for it' : 'a healing item does more for it in this fight'}.${better}${up}</span>` : up ? `<span class="muted">${up}</span>` : '';
      const nh = !x.it && x.healNone ? nextHeal(m.s) : null;
      const noneTxt = bagKnown
        ? `nothing. You have no healing item in your bag${nh ? `; the next one is ${esc(nh[0])}, at ${esc(nh[1])}` : ''}.${up}`
        : nh ? `nothing to spare yet. ${esc(nh[0])} comes ${esc(nh[1])}; until then any Oran or Sitrus Berry you tick under Menu → Pokémon → Bag goes here` : 'nothing to spare: tick any Oran or Sitrus Berry you have under Menu → Pokémon → Bag, and it goes here';
      const out = gone.get(k);   // (v144) what the odds counted on ran out: said on its own row, no tick
      if (!out && (x.it || null) === (x.itFrom || null)) item = x.it ? `<span>Hold: keep <b>${esc(E.itemName(x.it))}</b></span>` : `<span>Hold: <span class="muted">${noneTxt}</span></span>`;
      else if (out && now === (x.it || null)) item = `<span>Hold: ${x.it ? `<b>${esc(E.itemName(x.it))}</b>` : 'nothing'} <span class="lc-warn">(${out.short})</span></span>`;
      else if (now === (x.it || null)) item = `<span>Hold: ${x.it ? `<b>${esc(E.itemName(x.it))}</b>` : 'nothing'} <span class="done">✓</span>${x.heal && better ? `<span class="muted">${better}</span>` : ''}</span>`;
      else if (x.it) item = `<span>Hold: <b>${esc(E.itemName(x.it))}</b> <span class="muted">(${esc(src[k] || 'from your bag')}${now ? `; instead of ${esc(E.itemName(now))}` : ''})</span>${healWhy}</span><button class="btn small" data-bpgive="${esc(k)}" data-v="${x.it}">Give it</button>`;
      else item = `<span>Hold: nothing <span class="muted">(its ${esc(E.itemName(now))} ${gives[k] && live.get(gives[k]) ? 'goes to ' + esc(monShort(live.get(gives[k]))) : 'comes off'})</span></span><button class="btn small" data-bpgive="${esc(k)}" data-v="0">Took it</button>`;
      let nat;
      if (ADV.natSame(x.nat, x.natFrom)) nat = `<span>Nature: keep <b>${esc(D.natures[m.nat].n)}</b></span>`;
      else if (ADV.natSame(m.nat, x.nat)) nat = `<span>Nature: <b>${esc(D.natures[x.nat].n)}</b> <span class="done">✓</span></span>`;
      else nat = `<span>Nature: <b>${esc(D.natures[x.nat].n)}</b> <span class="muted">(${esc(natureText(x.nat).replace(/^\S+ \((.*)\)$/, '$1'))}; now ${esc(D.natures[m.nat].n)})</span></span><button class="btn small" data-bpnat="${esc(k)}" data-v="${x.nat}">Changed it</button>`;
      let moves = '';
      const tch = (x.teach || []).filter(t => !(m.mv || []).includes(t.id) || (t.forget != null && (m.mv || []).includes(t.forget)));
      if (x.mv && x.mvFrom && x.mv.join('.') !== x.mvFrom.join('.')) {
        const done2 = (m.mv || []).slice().sort((a, b) => a - b).join('.') === x.mv.slice().sort((a, b) => a - b).join('.');
        moves = done2 ? `<span>Moves: ${x.mv.map(id => esc((E.mv(id) || {}).f || '?')).join(', ')} <span class="done">✓</span></span>`
          : `<span>${tch.map(t => `Teach <b>${esc(E.mv(t.id).f)}</b> <span class="muted">(${esc(teachHow(t))})</span>${t.forget != null ? ` replacing <b>${esc((E.mv(t.forget) || {}).f || '?')}</b>${ADV.deadMove(t.forget) ? ' <span class="muted">(does nothing)</span>' : lostForGood(m, t.forget)}` : ''}`).join('<br>')}</span><button class="btn small" data-bpmv="${esc(k)}">Taught it</button>`;
      }
      const tags = (isLead ? `<span class="tag lead">${res.doubles && !res.ally ? 'Leads' : 'Lead'}</span>${evenLead && j === 0 ? `<span class="tag">or ${esc(evenNames)}: even</span>` : ''}` : f.length ? '' : '<span class="tag">Reserve</span>')
        + (m.box === 'party' ? '' : '<span class="tag">in your box</span>') + (m.lv < cap ? `<span class="tag warn">under the cap (${cap})</span>` : '');
      const capLine = capFormNote(m, planCap());
      return `<li class="lu-row${isLead ? ' lead' : ''}" data-lu="${esc(k)}"><span class="lu-n" aria-hidden="true">${j + 1}</span>${icon(m.s)}<div class="lu-body">
        <div class="lu-top"><b>${esc(planName(m, res))}</b><span class="small muted">Lv ${m.lv}</span>${tags}</div>
        <div class="small">${job}</div>${capLine ? `<div class="lu-line small">${esc(capLine)}</div>` : ''}${moves ? `<div class="lu-line small">${moves}</div>` : ''}<div class="lu-line small">${item}</div><div class="lu-line small">${nat}</div></div></li>`;
    }).join('');
    const done = partyMatches(res), open = done ? null : prepOpen(prepItems(res));
    // (v144) no button when there's nothing left it could do
    const can = !done && (!setupInGame() || setupCan(res) || !!GL.battle);
    return `<div class="card lineup-card"><div class="lbl">Bring ${order.length === 6 ? 'these six' : 'these'}, in this order</div><ol class="lu">${rows}</ol>
      ${done ? '<p class="small" style="margin:0"><span class="done">✓</span> Your party is set up like this.</p>' : can ? '<div class="row"><button class="btn primary" id="bp-setup">Set up my party like this</button></div>' : `<p class="small" style="margin:0">${open.next ? 'The rest is yours to do: the Coach can’t press it' : `As close to the plan as it gets: ${open.short}`}.</p>`}
      <p class="note" style="margin:0">${res.ally ? `You bring ${res.lineup.length}, and ${esc(allyName(planBossOf(res)) || 'your partner')} brings their own three: the game’s AI picks their moves. Your lead goes in beside their first.` : res.doubles ? 'Your first two lead.' : 'The lead goes first in your party.'} After a faint you pick who comes in: this is the order of the most likely battle, and the Battle step re-plans every turn if it goes another way.${!can ? '' : ' The button sets this up here in the Coach (the rest go to your box); do the same in the game.'}</p>
      <p class="note" style="margin:0">Moves change only where it helps this fight, and a move that does nothing (Splash) always goes: old moves come back free from the Move Relearner, and TMs are reusable. Natures change only where it matters (Radical Red's Nature Change service is free). ${liveBag() ? 'Items come from what’s in your bag in the game right now.' : `Items come from what you have${S.run.care ? ', care package so far included' : ''}: tick yours under Menu → Pokémon → Bag.`}</p></div>`;
  }
  /** The plan against the alternatives on the same battles: your Pokemon as they are, changes it tried and dropped,
   *  and the options too close to call. */
  function planCompareHTML(res) {
    const o = res.odds, b0 = res.baseOdds, pc = v => Math.round(100 * v) + '%';
    const odds = x => `${pc(x.pNoLoss)} win with no losses, ${pc(x.pWin)} win`;
    const keyOf = i => (res.roster && res.roster[i] ? res.roster[i].key : null);
    const nameOf = i => { const m = S.roster.find(r => r.key === keyOf(i)); return m ? planShort(m, res) : '?'; };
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
          : c.use === 'none' ? 'Your Pokémon as they are' : c.use === 'moves' ? 'Only the new moves' : c.use === 'gear' ? 'Only the held items and natures'
          : c.use === 'some' ? (changeSummary(c.info) || 'Some of the changes') : 'All the changes';
        return `<div>${esc(what)}: ${odds(c.odds)} <span class="muted">(this plan: ${odds(c.vs)}; ${c.n} battles each)</span></div>`;
      };
      out.push(`<b>Even calls:</b> these did as well on the same battles, within the luck of the dice. Either way is fine.${close.map(line).join('')}`);
    }
    return out.map(t => `<p class="small" style="margin:0">${t}</p>`).join('');
  }
  /** "Gyarados: Aqua Fang for Splash; Oddish: Modest nature" */
  function changeSummary(info, res) {
    const out = [];
    for (const x of info || []) {
      const m = S.roster.find(r => r.key === x.key); if (!m) continue;
      const bits = [], from = x.mvFrom || [], to = x.mv || [];
      const added = to.filter(id => !from.includes(id)), gone = from.filter(id => !to.includes(id));
      added.forEach((id, j) => bits.push(`${(E.mv(id) || {}).f || '?'}${gone[j] != null ? ' for ' + ((E.mv(gone[j]) || {}).f || '?') : ''}`));
      if ((x.it || null) !== (x.itFrom || null)) bits.push(x.it ? E.itemName(x.it) : 'no held item');
      if (!ADV.natSame(x.nat, x.natFrom) && D.natures[x.nat]) bits.push(D.natures[x.nat].n + ' nature');
      if (bits.length) out.push(`${planShort(m, res)}: ${bits.join(', ')}`);
    }
    return out.join('; ');
  }
  function battlePlanHTML(key, bare) {
    const stored = S.plans[key];
    const res = planFits(stored) ? healFill(stored) : null;
    const running = S.planning && S.planning.key === key;
    let h = `<section class="section" id="bp">${bare ? '' : '<div class="head"><h2>Battle plan</h2><span class="muted small">Simulated with your Pokémon</span></div>'}`;
    if (!res) {
      h += `<div class="card">${stored ? `<p class="small" style="margin:0"><b>${esc(planMiss(stored))}.</b> Plan again to check the fight without them.</p>` : ''}
        <p class="small" style="margin:0">The Coach picks your six from your party and box and the order to send them in, then the moves, held item and nature for each from what you have (old moves from the Move Relearner, your TMs and the ones on your way). It plays the fight hundreds of times against the boss's exact team and AI, every option on the same dice so luck can't pick the winner: close calls get more battles, and a change is kept only if it beats your Pokémon as they are. Then it writes the turn-by-turn plan: what to click, when to switch, and any sacrifice the plan needs. Takes about 10–40 seconds on a phone.</p>
        ${running ? `<div class="progress"><span style="width:${Math.round(100 * S.planning.frac)}%"></span></div><div class="note" id="bp-status">${esc(S.planning.text || 'Starting…')}</div>` : `<div class="row"><button class="btn primary" id="bp-go">Plan this fight</button></div>${S.planning ? `<p class="small muted" style="margin:6px 0 0">The Coach is planning ${esc(S.planning.f || 'another fight')} now. Planning this one stops that.</p>` : ''}`}</div></section>`;
      return h;
    }
    const o = res.odds, b0 = res.baseOdds;
    const seen = cleanSeen(res, o.pNoLoss), est = isEstimate(res);
    const verdict = seen >= 0.9 ? 'Solid plan: you win without losing anyone in almost every simulated battle.'
      : seen >= 0.6 ? 'Workable, but things go wrong often enough to matter. Look at the dangers below.'
      : o.pWin >= 0.5 ? 'You usually win, but you usually lose a Pokémon doing it.'
      : 'Your team isn’t ready for this fight yet. Train, catch an answer to the dangers below, or rework movesets.';
    h += `<div class="card rec"><div class="odds">
        <div><span class="big">${Math.round(100 * seen)}%</span><span class="lbl">win, no losses${est ? ' (estimate)' : ''}</span></div>
        <div><span class="big">${Math.round(100 * o.pWin)}%</span><span class="lbl">win</span></div>
        <div><span class="big">${o.expLosses.toFixed(1)}</span><span class="lbl">Pokémon lost on average</span></div></div>
      <p class="small" style="margin:0">${esc(verdict)}</p>
      ${est ? `<p class="small muted" style="margin:0">Losing nobody is an estimate here: the simulated battles say ${Math.round(100 * o.pNoLoss)}%, and real double battles come out worse than simulated ones. The comparisons below use the simulated numbers.</p>` : ''}
      ${(st => st.warn ? `<div class="banner">${esc(st.warn)}</div>` : st.note ? `<p class="small muted" style="margin:0">${esc(st.note)}</p>` : '')(planStanding(res))}
      ${planCompareHTML(res)}
      <p class="note" style="margin:0">From ${o.runs} simulated battles against the boss AI ported from Radical Red's engine: the same move scores, fighting styles, targeting and switching rules.${res.battles ? ` ${res.battles.toLocaleString()} battles in all went into choosing, every option on the same dice, so the differences come from the options and not luck.` : ''}</p>
      ${overCapNote()}
      ${(t => t ? `<p class="small" style="margin:0"><b data-sure="1">${esc(t)}</b></p>` : '')(sureText(res, planBossOf(res)))}
      ${(t => t ? `<p class="note" style="margin:0">${esc(t)}</p>` : '')(planWhyText(res))}
      <div class="row"><button class="btn small" id="bp-redo"${S.planning ? ' disabled' : ''}>Plan again</button>${deepButtons(res, planBossOf(res), 'small').replace(/data-pc="/g, 'data-deep="')}</div></div>`;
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
  const workerJobs = new Map();   // job id -> { msg, onMessage(m), onFail(), sent }
  // (v120) When the worker last said anything (any job's progress or answer), and its restarts. Before, a job that heard
  // nothing of its own for 25 seconds declared the worker broken for the rest of the session and every job, plans
  // included, ran on the page from then on: a job queued behind a long plan on a phone could do that, and then each
  // plan froze the whole page (the pad's buttons too, so a direction stayed held until it was over). Now only a worker
  // that has said nothing at all for a minute while it has work counts as stuck, and it's started afresh with its jobs
  // sent again; only a second failure within ten minutes falls back to the page.
  const WORKER = { heard: 0, silence: 60000, fails: [], tick: 0 };
  /** The background worker, started on first use (null when workers are blocked or it broke). One worker runs every
   *  job (fight plans, route odds); messages go to the job by id. */
  function theWorker() {
    if (workerBroken || typeof Worker === 'undefined') return null;
    if (!planWorker) {
      try { planWorker = new Worker('worker.js'); } catch (e) { workerBroken = true; return null; }
      WORKER.heard = Date.now();
      planWorker.onmessage = ev => { WORKER.heard = Date.now(); const m = ev.data, j = m && workerJobs.get(m.id); if (j) j.onMessage(m); };
      planWorker.onerror = () => workerFailed();
    }
    return planWorker;
  }
  /** (v120) Every few seconds while jobs are out: a worker silent for a minute is stuck. */
  function workerWatch() {
    if (WORKER.tick) return;
    WORKER.tick = setInterval(() => {
      if (!workerJobs.size) { clearInterval(WORKER.tick); WORKER.tick = 0; return; }
      const since = Math.min(...[...workerJobs.values()].map(j => j.sent || Date.now()));
      if (Date.now() - Math.max(WORKER.heard, since) > WORKER.silence) workerFailed();
    }, 5000);
  }
  /** The worker crashed or went silent: started afresh with every job still out (v120); a second failure within ten
   *  minutes, or no worker to be had, runs them on the page instead. */
  function workerFailed() {
    try { if (planWorker) planWorker.terminate(); } catch (e) { /* already gone */ }
    planWorker = null;
    const now = Date.now();
    WORKER.fails = WORKER.fails.filter(t => now - t < 600000).concat([now]);
    const list = [...workerJobs.values()];
    if (WORKER.fails.length < 2) {
      const w = theWorker();
      if (w) {
        for (const j of list) { j.sent = now; try { w.postMessage(j.msg); } catch (e) { workerJobs.delete(j.id); j.onFail(); } }
        if (typeof runLog === 'function') runLog('worker', { restart: true, jobs: list.length });
        return;
      }
    }
    workerBroken = true;
    if (typeof runLog === 'function') runLog('worker', { broken: true, jobs: list.length });
    workerJobs.clear();
    for (const j of list) j.onFail();
  }
  function inWorker(msg, onProgress, onPage, ctl) {
    const w = theWorker();
    if (!w) return Promise.resolve().then(onPage);
    return new Promise((resolve, reject) => {
      const id = ++workerSeq;
      const end = () => { workerJobs.delete(id); };
      const onPageNow = () => Promise.resolve().then(onPage).then(resolve, reject);
      const full = Object.assign({ id }, msg);
      workerJobs.set(id, {
        id, msg: full, sent: Date.now(),
        onMessage(m) {
          if (m.result) { end(); resolve(m.result); }
          else if (m.error) { end(); if (m.error === 'stopped') reject(new Error('stopped')); else onPageNow(); }
          else if (onProgress) onProgress(m.progress, m.text, m.partial);   // (v99) partial: a live check's answer so far
        },
        onFail() { end(); onPageNow(); },
      });
      workerWatch();
      if (ctl) ctl.cancel = () => { if (!workerJobs.has(id)) return; end(); try { if (planWorker) planWorker.postMessage({ cancel: id }); } catch (e) { /* gone */ } reject(new Error('stopped')); };
      w.postMessage(full);
    });
  }
  function planInBackground(specs, team, opts, ctl) {
    const { onProgress, ...rest } = opts || {};
    const onPage = () => SIM.planFightTwice(specs, team, Object.assign({}, opts, { setup: opts && (opts.pool || opts.moves) ? (six, more) => ADV.planSetup(six, team, opts.pool || [], Object.assign({ moves: opts.moves || null, doubles: !!opts.doubles }, more)) : null }));
    return inWorker({ specs, team, opts: Object.assign({}, rest, { mode: modeNow(), cleared: !!S.run.postgame }) }, onProgress, onPage, ctl);
  }
  function wireBattlePlan() {
    const key = planKey();
    const go = $('#bp-go'); if (go) go.onclick = () => { lockPlan(S.planBoss); runPlan(key); };
    // (v106) Plan again keeps the plan when nothing it was worked out from has changed (planAgain)
    const redo = $('#bp-redo'); if (redo) redo.onclick = () => { planAgain(key, 'plan page'); };
    // (v103) planned again with the longer search
    main.querySelectorAll('[data-deep]').forEach(b => b.onclick = () => { const w = b.dataset.deep, bi = +b.dataset.bi;   // (v147)
      if (w === 'harder') { planAgain(key, 'plan page', true); render(); } else if (w === 'deepstop') { deepStop('you'); render(); } else deepTake(bi); });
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
    const su = $('#bp-setup'); if (su) su.onclick = () => setupParty(res, planBossOf(res));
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
    res.begun = Date.now();   // (v147)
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
    const doubles = !!D.bosses[S.planBoss].dbl, fo = fightOpts(S.planBoss);
    if (res && res.lineup) {
      const set = res.setupBy || {};
      const six = res.lineup.map(i => { const k = res.roster[i].key, sp = specs.find(x => x.key === k), x = set[k]; return sp && x ? Object.assign({}, sp, { nat: x.nat, it: x.it || null }, x.mv && x.mv.length ? { mv: x.mv.slice() } : {}) : sp; });
      return { key: 'plan:' + key, res, team, doubles, ally: fo.ally || null, planned: true, specs: six.filter(Boolean),
        lead: doubles ? [].concat(res.lead).map(l => res.lineup.indexOf(l)) : res.lineup.indexOf(res.lead) };
    }
    // (v128) with a partner trainer on your side, your first few (three) go in
    const p = (party().length ? party() : alive()).slice(0, fo.size || 6);
    return { key: teamKey(), res: null, team, doubles, ally: fo.ally || null, planned: false, specs: p.map(m => specOf(m, { label: monName(m) })), lead: fo.ally ? 0 : doubles ? [0, 1] : 0 };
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
    const base = { lead: T.lead, doubles: T.doubles, ally: T.ally || null, seed: (Math.floor(Math.random() * 4294967295) >>> 0) || 1 };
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
  /** The run log's line for a plan as made: its six, its lead, every change it asks for, and the six as they were played. */
  function planLog(res, bi, m) {
    const o = res.odds || {}, nm = i => { const r = res.roster[i]; const m = r && S.roster.find(x => x.key === r.key); return m ? planShort(m, res) : '?'; };
    runLog('plan', { f: (D.bosses[bi] || {}).n || null, win: Math.round(100 * (o.pWin || 0)), clean: Math.round(100 * (o.pNoLoss || 0)), harder: !!m.harder, deep: res.deep || undefined,
      six: res.lineup.map(nm), lead: [].concat(res.lead != null ? res.lead : []).map(nm), changes: changeSummary(res.setup || [], res) || 'none', quiet: !!m.quiet,
      // (v127) the six as their odds were played: nature, held item and moves
      scored: (res.scored || []).map(x => `${(E.sp(x.s) || {}).n || '?'} ${(D.natures[x.nat] || {}).n || '?'} @${x.it ? E.itemName(x.it) : 'nothing'}: ${(x.mv || []).map(id => (E.mv(id) || {}).f || '?').join(', ')}`) });
  }
  /** (v97) Who the plan levels to the cap (capForm), as they are now: levelling one there, evolving on the way and the moves
   *  it learns meanwhile are the plan coming true, not a new team (e.g. a Lv 5 Magikarp just caught, planned as the Lv 22
   *  Gyarados it became, set off a check after every Rare Candy and a "plan again"). */
  function planCapped(roster) {
    const capped = {};
    for (const r of roster) { const f = capForm(r); if (f !== r) capped[r.key] = { s: f.s, lv: f.lv, mv: (f.mv || []).slice(), up: (f.capUp || []).map(x => x.id), from: { s: r.s, lv: r.lv, ab: r.ab, mv: (r.mv || []).slice() } }; }
    return capped;
  }
  /** The planner's answer as the page keeps it. I: { roster, capped, basis, pbi (the fight), inputs } as the search began. */
  function planMade(res, I) {
    const { roster } = I, before = {}, setupBy = {};
    for (const r of roster) before[r.key] = { nat: r.nat, it: r.it || null, mv: (r.mv || []).slice() };
    for (const x of res.setup || []) setupBy[x.key] = x;
    Object.assign(res, { roster, before, setupBy, capped: I.capped, basis: I.basis });
    // (v127) the six as their odds were played, by roster key (SIM.planFight's scored, in lineup order)
    if (Array.isArray(res.scored)) res.scored = res.scored.map((x, j) => Object.assign({}, x, { key: (roster[res.lineup[j]] || {}).key || x.key }));
    Object.assign(res, setupSources(res));
    healFill(res);
    const keep = S.planBoss; S.planBoss = I.pbi;
    try { res.inputs = I.inputs || planInputsKey(); res.sig0 = planSig(res, I.pbi); } finally { S.planBoss = keep; }
    return res;
  }
  /** quiet: planned from the Play screen (nothing else on the page changes, no replay waits on the Fight screen).
   *  harder (v103): the longer search (Think harder: SIM.planFight's harder).
   *  old (v106): the plan you have (planAgain): it races the new pick on the same battles and stays unless that's clearly
   *  better; either way the plan says what changed since it was made. */
  async function runPlan(key, quiet, harder, old) {
    if (!S.planning || S.planning.key !== key) deepStop('another plan asked for');   // (v147)
    // (v122) a plan for another fight already running: the newest ask wins (the plan now locked on is this one). Before,
    // the ask was dropped without a word, and the fight you asked for sat at "no plan yet" while the other one finished
    if (S.planning) {
      if (S.planning.key === key) return;
      const was = S.planning, ask = S.planBoss;   // the fight asked for (the buttons put S.planBoss back after this call)
      was.superseded = true;
      if (was.ctl && was.ctl.cancel) was.ctl.cancel();
      if (was.done) await was.done;
      if (S.planning) return;
      const k0 = S.planBoss; S.planBoss = ask;
      try { return runPlan(key, quiet, harder, old); } finally { S.planBoss = k0; }   // reads the fight before its first wait
    }
    const pbi = S.planBoss;   // (v94) the fight being planned (the Play screen's buttons put S.planBoss back meanwhile)
    const { roster, specs, team } = planInputs();
    const keep = old ? planKept(old, roster) : null;   // (v106) the plan you have, in this roster, its changes counted as made
    const basisWas = old ? old.basis || null : null;
    let basis = ''; try { basis = planBasis(); } catch (e) { basis = ''; }   // what this plan is worked out from, as it starts
    const capped = planCapped(roster);
    const ctl = {};
    let doneNow; const done = new Promise(r => { doneNow = r; });
    S.planning = { key, frac: 0, text: harder ? 'Thinking harder…' : 'Starting…', harder: !!harder, ctl, done, f: (D.bosses[pbi] || {}).n || null };
    if (!quiet) render();
    try {
      const res = await planInBackground(specs, team, { ...fightOpts(S.planBoss), pool: setupPool(), moves: movePools(roster), harder: !!harder, again: HOLD_WIN, keep, seen: harder && PLAYS ? lrnTeam(modeNow(), (D.bosses[pbi] || {}).id, roster, 6) : null, onProgress: (frac, text) => {
        if (!S.planning || S.planning.ctl !== ctl) return;
        S.planning.frac = frac; S.planning.text = (harder ? 'Thinking harder: ' : '') + text;
        const bar = document.querySelector('#bp .progress span'); if (bar) bar.style.width = Math.round(100 * frac) + '%';
        const st = $('#bp-status'); if (st) st.textContent = S.planning.text;
      } }, ctl);
      const why = basisWas ? basisDiff(basisWas, basis) : '';
      if (res.kept && old) {
        // (v106) the plan you have still does best: it stays, with its odds and most likely run on today's battles
        Object.assign(old, { odds: res.odds, script: res.script, battles: res.battles, basis, why, keptVs: res.keptVs, keptAt: Date.now(), close: [], tried: null, gain: null, baseOdds: null },
          harder ? { harder: true } : {});
        delete old.check;
        for (const k of ['deep', 'sure', 'up', 'better', 'rounds']) delete old[k];   // (v147) those were for your team as it was
        { const k0 = S.planBoss; S.planBoss = pbi; try { old.inputs = planInputsKey(); old.sig0 = planSig(old, pbi); } finally { S.planBoss = k0; } }
        S.plans[key] = old;
        keepPlan(pbi, old);
        try { runLog('planKept', { f: (D.bosses[pbi] || {}).n || null, why: why || 'searched again', win: Math.round(100 * (res.odds.pWin || 0)),
          rival: res.keptVs ? Math.round(100 * res.keptVs.rival.pWin) : null, harder: !!harder }); PWATCH.bi = null; planWatch(); } catch (e) { /* the log never stops a plan */ }
        if (!quiet) S.autoWatch = key;
        return;
      }
      planMade(res, { roster, capped, basis, pbi });
      Object.assign(res, harder ? { harder: true } : {}, why ? { why } : {});
      S.plans[key] = res;
      const deeper = deepCan(res) && !deepSafe(res);   // (v147) what could still raise it waits for the deeper search then
      if (!deeper && typeof catchSoon === 'function' && holdOff((res.odds || {}).pWin)) catchSoon(pbi);   // (v132) what could still raise it
      keepPlan(pbi, res);   // (v95) saved with the run: a reload keeps it
      if (!deeper) tmTipSoon(pbi, res);
      if (!quiet) S.autoWatch = key;
      // (v94) the run log: the plan as made, its six and every change it asks for
      try {
        planLog(res, pbi, { harder: !!harder, quiet: !!quiet });
        PWATCH.bi = null; planWatch();
      } catch (e) { /* the log never stops a plan */ }
    } catch (e) {
      const stopped = S.planning && S.planning.ctl === ctl && S.planning.superseded;
      if (typeof runLog === 'function') runLog(stopped ? 'planStopped' : 'planFail', { f: (D.bosses[pbi] || {}).n || null, err: stopped ? 'another fight asked for' : String(e && e.message ? e.message : e).slice(0, 200) });
      if (old && !S.plans[key]) S.plans[key] = old;   // (v106) a failed or stopped Plan again leaves the plan you had
      if (stopped) { /* (v122) stopped for the fight asked for after it: no message */ }
      else if (!quiet) flash('Planning failed: ' + (e && e.message ? e.message : e));
      else if (typeof console !== 'undefined') console.warn('planning failed', e);
    } finally {
      const mine = !!(S.planning && S.planning.ctl === ctl), stood = S.plans[key];
      if (mine) S.planning = null;
      doneNow();
      // (v147) on the same press: the deeper search behind the plan just made (or kept), unless it's safe as it is
      if (mine && stood && planFits(stood) && !deepSafe(stood)) deepStart(key, pbi, stood);
      if (S.screen === 'run' || S.screen === 'fight') render();
    }
  }
  function movesetSection(P) {
    const p = party(); if (!p.length) return '';
    const pools = movePools(p, true), dbl = !!D.bosses[S.planBoss].dbl;
    const label = x => (x.tm != null ? teachHow(x) : x.lv != null ? `${x.how}, Move Relearner` : x.tutor ? 'Move Tutor' : x.how);
    return `<details class="more"><summary>Best moves for this fight</summary><div class="section" style="margin-top:8px">${p.map(m => {
      const known = (m.mv || []).filter(id => E.mv(id));
      const set = ADV.fourFor(specOf(m), P.team, pools[m.key] || [], known, dbl);
      const add = set.filter(x => !known.includes(x.id)), drop = known.filter(id => !set.some(x => x.id === id));
      return `<div class="card"><div class="mon-head"><span class="mon-name">${esc(monName(m))}</span><span class="lv">Lv ${m.lv}</span></div>
        <div class="moves">${set.length ? set.map(x => moveChip(x.id, known.includes(x.id) ? 'knows it' : label(x))).join('') : '<span class="muted small">No damaging moves found.</span>'}</div>
        ${add.length ? `<div class="small">${add.map((x, j) => `Teach <b>${esc(E.mv(x.id).f)}</b> <span class="muted">(${esc(label(x))})</span>${drop[j] != null ? ` replacing <b>${esc(E.mv(drop[j]).f)}</b>${ADV.deadMove(drop[j], dbl) ? ' <span class="muted">(does nothing)</span>' : ''}` : ''}`).join('<br>')}</div>` : '<div class="small muted">Its moves are already the best four for this fight.</div>'}</div>`;
    }).join('')}<p class="note">Its best four against this team from what it knows, its old level-up moves (Move Relearner), your TMs and the ones you can get now (yours are reusable; ones further along aren't counted until you can reach them) ${S.run.tutors ? 'and move tutors' : ''}: coverage first, then status and stat moves where they turn a matchup.${modeNow() === 'hardcore' ? ' Hardcore-banned moves are left out.' : ''} The battle plan above makes the same kind of choice for the six it brings, checked in simulated battles.</p></div></details>`;
  }
  function claudeSection() {
    return `<section class="section" id="claude-sec" hidden><div class="head"><h2>Game plan from Claude</h2></div>
      <div class="card"><p class="note" style="margin:0">Claude turns the calculations above into a written plan. It only sees these numbers, so check anything surprising with Quick check.</p>
      <div class="row"><button class="btn primary" id="claude-go">Write a game plan</button><button class="btn" id="claude-stop" hidden>Stop</button></div>
      <div class="claude-out" id="claude-out" hidden></div></div></section>`;
  }
  async function wirePlan(P) {
    const sel = $('#plan-boss'); if (sel) sel.onchange = () => { S.planBoss = +sel.value; S.planPicked = S.planBoss; S.battle.boss = S.planBoss; render(); };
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
    lines.push(`\nBoss: ${b.n} (${b.cls})${b.dbl ? ', double battle (the numbers below treat it as singles)' : ''}. Level cap ${fightCap(b)}.`);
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

