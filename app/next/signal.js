/* The Coach's layout (index.html; built as next.html), 1 of 3: the one game-state signal, and the panel's words for each state.
 * nxSignal() reads what the Coach already follows (GL: the game's status, party, battle and messages; the run) and says
 * what the panel is about right now: one mode, a key that changes only when the subject does, its rank (how much it
 * matters), and whether there is danger. nxView() turns that into the panel's few short lines. The panel (panel.js)
 * draws only from these: nothing else decides what shows, and there are no tabs to switch.
 * Modes, first match wins: start (no game up) · title (the game isn't in the world yet) · ask (the Coach needs an
 * answer) · learn (a new move) · battle / wild · nature (the Nature Change) · boss (a boss you haven't beaten is in this
 * area) · route (your first encounter here is open and can be had now) · boss again for a trainer here you can't walk past · walk.
 * A classic script in the coach/ scripts' shared scope (after them, before coach/runs.js); top-level names start nx. */
'use strict';
  const NX_RANK = { start: 0, title: 0, walk: 1, route: 2, boss: 3, nature: 3, candy: 3, setup: 3, wild: 4, battle: 4, learn: 5, ask: 6 };
  /** A faint risk from this many up gets the warning line in a battle; past NX_DANGER it pops. */
  const NX_WARN = 0.05, NX_DANGER = 0.35;
  const nxArea = () => (GL.area && D ? D.areas.find(x => x.n === GL.area) || null : null);
  /** Your first encounter in this area is still to come, counts (you have Poké Balls) and can be had now: grass or a
   *  cave, or a rod or Surf you already have (a town with only water waits for Surf, and is just walking until then). */
  function nxEncounterOpen(a) {
    if (!(a && GL.inArea && !a.fo && areaSpecies(a).length && !(S.run.enc || {})[a.n] && encountersOn())) return false;
    try { return !!catchFor(a).pick; } catch (e) { return true; }
  }
  /** The boss in this area that is up now, in the version the run expects (the rival's team from your starter, or
   *  your pick): one fought at the level cap you're on. A later visit's (the 8th gym in a town you walk through at
   *  the start) is not the subject yet. */
  function nxBossHere(a) {
    const k = milestonesDone();
    for (const b of bossesHere(a.n)) {
      const at = D.caps[modeNow()].indexOf(b.cap);   // its milestone, by this difficulty's caps (a moved fight: its chapter's)
      if (at > k) continue;
      const g = FLOW && FLOW.groupOf(b.i), i = g ? fightOf(g) : b.i;
      return D.bosses[i] && !S.run.beaten.includes(i) ? D.bosses[i] : b;
    }
    return null;
  }
  /** "Let the Coach battle", or what it is doing: the old page's, without its emoji. */
  const nxPilot = () => pilotHTML().replace(/(\u{1F916}|\u23F8)\uFE0F? ?/gu, '');
  /** The pick for this turn of a trainer battle: the played-out check's when it overrules, else the planner's. */
  function nxPick(B) { const adv = B && B.adv; return adv && adv.opts && adv.opts[0] ? checkedPick(B) || adv.opts[0] : null; }
  function nxSignal() {
    if (!PLAY || !PLAY.inGame) return { mode: 'start', key: 'start', rank: 0 };
    const st = GL.st;
    if (!st || st.phase === 'title' || !D || (st.phase === 'other' && !GL.area && !GL.party.some(Boolean))) return { mode: 'title', key: 'title', rank: 0 };
    const sig = (mode, key, more) => Object.assign({ mode, key: `${mode}:${key}`, rank: NX_RANK[mode] }, more);
    if (GL.ask) return sig('ask', GL.ask.kind, { urgent: true });
    const L = GL.learn;
    if (L && (!L.done || Date.now() - L.doneAt < 8000)) return sig('learn', `${L.pid}.${L.id}`, { L, urgent: !L.done });
    const B = GL.battle;
    if (B) {
      if (B.kind === 'wild') return sig('wild', B.started, { B });
      const pick = nxPick(B), risk = pick && pick.risk != null ? pick.risk : 0;
      return sig('battle', B.started, { B, pick, risk, danger: risk >= NX_DANGER, urgent: true });
    }
    // Rare Candies to the cap (coach/candy.js): running, or offered after a catch
    if (GL.candy) return sig('candy', `${GL.candy.pid}:${GL.candy.paused || 'run'}`, { C: GL.candy });
    if (GL.candyOffer && !GL.candyOffer.auto && candyOfferOpen()) return sig('candy', `offer:${GL.candyOffer.pid}`, { O: GL.candyOffer });
    if (GL.setup) return sig('setup', GL.setup.at, { U: GL.setup });   // the party set up in the game (coach/setup.js)
    const T = GL.natureTalk;
    if (T && Date.now() - T.at < (T.kind === 'done' ? 10000 : 180000)) return sig('nature', T.kind, { T });
    const a = nxArea(), here = a && GL.inArea;
    const boss = here ? nxBossHere(a) : null;
    if (boss) return sig('boss', boss.i, { a, fight: boss });
    if (nxEncounterOpen(a)) return sig('route', a.n, { a, fight: here ? wayIn(a.n)[0] || null : null });
    const way = here ? wayIn(a.n)[0] : null;
    if (way) return sig('boss', way.i, { a, fight: way });
    return sig('walk', a ? a.n : '', { a });
  }

  // ---------------- the words ----------------
  // Each view: { tone, ico, head, warn, big, sub, pred, body, act, mark }. head is the box's small top line (what this is
  // about); big the one thing to know or do, under about 8 words; sub and pred one short line each; warn the danger
  // line that comes first; body what is worth a glance (the run tracker, the encounters, the checklist); act the
  // buttons, which go in the bar at the bottom of the panel; mark the move (its id) to point at on the game's move menu.
  const nxName = b => `${b.route ? esc(b.cls) + ' ' : ''}${esc(b.n)}`;
  const nxPct = p => `${Math.round(100 * p)}%`;
  /** The panel's small picture: the Pokémon it is about, or a drawn Poké Ball when there is none (no emoji: the game
   *  has none either). */
  const nxIco = sid => (sid != null && icon(sid)) || '<span class="nx-ball" aria-hidden="true"></span>';
  /** Your lead as the game has it (the run's party when the game hasn't said yet). */
  function nxLead() { const g = GL.party.find(x => x && x.hp > 0) || GL.party.find(Boolean); return g ? g.s : (party()[0] || {}).s; }
  /** Your party as the game has it (the run's when the game hasn't said yet). */
  function nxParty() {
    const g = GL.party.filter(Boolean);
    if (g.length) return g.map(x => ({ s: x.s, lv: x.lv, hp: x.hp, max: x.maxHp, st: x.status, name: gameName(x) }));
    return party().map(m => ({ s: m.s, lv: m.lv, hp: null, max: null, st: null, name: monShort(m) }));
  }
  /** Your party, a picture each with its level and HP bar. */
  function nxTeam(p, cap) {
    return p.map(m => {
      const pc = m.max ? Math.max(0, Math.min(100, Math.round(100 * m.hp / m.max))) : null;
      return `<span class="nx-mon${m.max && m.hp === 0 ? ' out' : ''}${m.lv > cap ? ' over' : ''}" title="${esc(m.name)} Lv ${m.lv}${m.max ? `, ${m.hp}/${m.max} HP` : ''}">${icon(m.s)}<small>${m.lv}</small>${pc == null ? '' : `<i class="nx-hp"><b class="${pc <= 20 ? 'lo' : pc <= 50 ? 'mid' : ''}" style="width:${pc}%"></b></i>`}</span>`;
    }).join('');
  }
  /** In a battle, under the advice (upright only: the CSS hides it sideways): your party's HP. */
  function nxBattleTeam() {
    const team = nxTeam(nxParty(), capNow());
    return team ? `<div class="nx-bteam"><div class="nx-team">${team}</div></div>` : '';
  }
  /** The run tracker: party HP, the graveyard, the level cap and badges. */
  function nxTracker() {
    const cap = capNow(), p = nxParty(), dead = S.roster.filter(m => m.box === 'dead');
    const team = nxTeam(p, cap);
    const top = Math.max(0, ...p.map(m => m.lv)), badges = milestonesDone();
    const facts = [`<span class="nx-fact${top > cap ? ' bad' : ''}">Cap ${cap}${top > cap ? ': over it' : ''}</span>`,
      `<span class="nx-fact">${badges} badge${badges === 1 ? '' : 's'}</span>`,
      dead.length ? `<span class="nx-fact nx-grave" title="${esc(dead.map(monShort).join(', '))}">${dead.slice(-4).map(m => icon(m.s)).join('')}${dead.length} lost</span>` : ''];
    return `<div class="nx-track">${team ? `<div class="nx-team">${team}</div>` : ''}<div class="nx-facts">${facts.join('')}</div></div>`;
  }
  /** The plan for a fight once it's made (null before), and whether it is being made right now. */
  function nxPlanOf(b) {
    const key = planKeyFor(b.i), res = key ? planNowFor(key) : null;
    return { key, res: res && res.odds ? res : null, busy: !!(S.planning && S.planning.key === key), frac: S.planning ? S.planning.frac || 0 : 0 };
  }
  /** Your Pokémon that want a Pokémon Center: under half HP, or with a status. */
  const nxHurt = () => GL.party.filter(g => g && g.maxHp > 0 && g.hp > 0 && (g.hp / g.maxHp < 0.5 || g.status));
  const nxHurtLine = g => `${esc(gameName(g))} ${g.status ? esc(g.status.toUpperCase()) : `${g.hp}/${g.maxHp} HP`}`;
  const nxTone = p => (p >= 0.8 ? 'go' : p >= 0.6 ? '' : 'warn');
  /** Out in the world: the one next thing to do, then the run at a glance. */
  function nxWalkView(s) {
    const a = s.a, cap = capNow(), p = nxParty();
    const head = a ? `${GL.inArea ? '' : 'Near '}${esc(a.n)}` : 'Exploring';
    const hurt = nxHurt();
    const v = { ico: nxIco(nxLead()), head, body: nxTracker(), act: '' };
    const fight = planBoss() || D.bosses[nextBoss()];
    if (hurt.length) return Object.assign(v, { big: 'Heal your team', sub: `${nxHurtLine(hurt[0])} · Pokémon Centers are free`, tone: 'warn' });
    if (Math.max(0, ...p.map(m => m.lv)) > cap) return Object.assign(v, { big: `Over the level cap (${cap})`, sub: 'Check your levels before the next fight', tone: 'warn' });
    if (!fight) return Object.assign(v, { big: 'Explore and train up', sub: '' });
    const P = nxPlanOf(fight), fname = nxName(fight), at = ((fight.route ? fight.areas : fight.loc) || [])[0];
    v.act = `<button class="btn nx-act" data-pc="fullplan" data-bi="${fight.i}">Plan for ${esc(fight.n)}</button>`;
    if (P.busy) return Object.assign(v, { big: `Planning ${esc(fight.n)}… ${nxPct(P.frac)}`, sub: 'Your team as it is now' });
    if (P.res) {
      const items = prepItems(P.res).filter(x => !x.info), todo = items.filter(x => !x.ok), w = P.res.odds.pWin;
      if (todo.length) return Object.assign(v, { big: todo[0].txt.replace(/ ?<small>.*?<\/small>/g, ''), sub: `Step ${items.length - todo.length + 1} of ${items.length} for ${fname}` });
      if (w < 0.6) { const t = topLoss(P.res); return Object.assign(v, { big: `Get stronger before ${esc(fight.n)}`, sub: `You win ${nxPct(w)}${t ? `; ${esc(t[0])} hurts most` : ''}`, tone: 'warn' }); }
      const lead = S.roster.find(r => r.key === planOrder(P.res)[0]);
      return Object.assign(v, { big: `Go fight ${fname}`, sub: `${at ? esc(at) + ' · ' : ''}you win ${nxPct(w)}${lead ? ` · lead ${esc(monShort(lead))}` : ''}`, tone: 'go' });
    }
    return Object.assign(v, { big: `Next: ${fname}`, sub: at ? esc(at) : '' });
  }
  /** A new area with your first encounter open: what you can meet, and the call. */
  function nxRouteView(s) {
    const a = s.a;
    let C = null; try { C = catchFor(a); } catch (e) { C = null; }
    const o = C && (C.wait || C.pick);
    const list = o && o.ranked ? o.ranked.slice(0, 8) : areaSpecies(a).slice(0, 8).map(sid => ({ sid, pct: null }));
    const mons = list.map(r => `<span class="nx-enc${r.dupe ? ' dupe' : ''}" title="${esc(spName(r.sid))}">${icon(r.sid)}<small><span class="nx-enc-n">${esc(spName(r.sid))} </span>${r.pct != null ? `${Math.round(r.pct)}%` : ''}${r.dupe ? ' · dupe' : ''}</small></span>`).join('');
    const hope = o && o.ranked ? o.ranked.filter(r => r.gain > 0.05).slice(0, 2).map(r => esc(spName(r.sid))) : [];
    const big = C && C.wait ? 'Skip it for now: better later' : 'Find your first encounter here';
    const sub = C && C.wait ? `Come back ${C.wait.label === 'Surfing' ? 'with Surf' : `with the ${esc(C.wait.label)}`}`
      : hope.length ? `Hoping for ${hope.join(' or ')}` : 'The first wild Pokémon here counts';
    const way = s.fight ? `<p class="nx-line small">${nxName(s.fight)} is in the way here.</p>` : '';
    const time = C && C.timed && C.time !== 'any' ? `<p class="nx-line small">${C.time === 'day' ? 'Go by day (4 AM–5 PM)' : 'Go at night (5 PM–4 AM)'}</p>` : '';
    return { ico: nxIco(list.length ? list[0].sid : null), head: `${esc(a.n)} · first encounter`, big, sub, tone: 'go',
      body: `${time}${way}${mons ? `<div class="nx-encs">${mons}</div>` : ''}`,
      act: `<button class="btn nx-act ghost" data-pc="enc" data-v="miss" data-area="${esc(a.n)}">I missed it</button><button class="btn nx-act ghost" data-pc="enc" data-v="skip" data-area="${esc(a.n)}">No encounter</button>` };
  }
  /** A boss (or a trainer you can't walk past) right here: the checklist, the win chance, set-up and the full plan. */
  function nxBossView(s) {
    const b = s.fight, P = nxPlanOf(b), team = E.bossTeam(b.i, gameTop()), hurt = nxHurt();
    const heal = hurt.length ? `Heal first: ${nxHurtLine(hurt[0])}` : '';
    const head = `${nxName(b)}${b.dbl ? ' · double' : ''}${b.route ? ' · can’t be avoided' : ''}`;
    const foes = `<div class="nx-foes">${team.map(t => `<span class="nx-mon">${icon(t.s)}<small>${t.lv}</small></span>`).join('')}</div>`;
    const full = `<button class="btn nx-act" data-pc="fullplan" data-bi="${b.i}">Full plan</button>`, ico = nxIco(team.length ? team[0].s : null);
    if (P.busy) return { ico, head, warn: heal, big: `Planning the fight… ${nxPct(P.frac)}`, sub: 'Your team as it is now, at the cap', body: foes, act: full };
    if (!P.res) {
      const make = `<button class="btn primary nx-act" data-pc="plan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Make the plan</button>`;
      return { ico, head, warn: heal, big: `${esc(b.n)} is here`, sub: following() ? 'The plan comes once your team settles' : 'No plan yet for your team', body: foes, act: make + full };
    }
    const res = P.res, w = res.odds.pWin, items = prepItems(res), todo = items.filter(x => !x.ok && !x.info);
    const lead = S.roster.find(r => r.key === planOrder(res)[0]), t = w < 0.6 ? topLoss(res) : null;
    const list = `<ul class="nx-check">${items.map(x => `<li class="${x.info ? 'info' : x.ok ? 'ok' : ''}"><span aria-hidden="true">${x.info ? 'i' : x.ok ? '✓' : ''}</span><span>${x.txt}</span></li>`).join('')}</ul>`;
    const can = setupInGame() ? !GL.battle && setupSteps(res).length > 0 : todo.length > 0;   // in the game: its order and items
    const setup = can ? `<button class="btn primary nx-act" data-nx="setup" data-bi="${b.i}">Set up my party like this</button>` : '';
    return { ico, head, tone: nxTone(w),
      warn: heal || (t ? `Get stronger first: ${esc(t[0])} hurts most` : ''),
      big: `You win ${nxPct(w)}`, sub: `${lead ? `Lead with ${esc(monShort(lead))}` : ''}${todo.length ? `${lead ? ' · ' : ''}${todo.length} thing${todo.length === 1 ? '' : 's'} to set up` : `${lead ? ' · ' : ''}all set up`}`,
      body: foes + list, act: setup + full };
  }
  /** A trainer battle: death risk first, their likely move, then your best move and its damage. */
  function nxBattleView(s) {
    const B = s.B, adv = B.adv, t = B.t ? B.t.b : null;
    const head = `vs ${t ? esc(t.n) : 'a trainer'}${B.turn ? ` · turn ${B.turn}` : ''}`;
    const foe = GL.enemy[((GL.st && GL.st.idx) || [])[1] || 0] || GL.enemy[0];   // the one on the field
    const v = { ico: nxIco(foe ? foe.s : null), head, tone: s.danger ? 'fight' : '', act: nxPilot(), body: nxBattleTeam() };   // red only in danger
    const down = sendInPick(B);
    if (down) return Object.assign(v, { big: `Send in ${esc(down.name)}`, sub: 'The Coach’s pick for this one' });
    if (adv && adv.err) return Object.assign(v, { big: 'The Coach couldn’t read this turn', sub: '' });
    if (adv && adv.recs) return Object.assign(v, { big: adv.recs.map(x => `${esc(x.who)}: ${esc(x.label.replace(/^Use /, ''))}`).join('<br>'), sub: 'Doubles: the Coach looks one turn ahead' });
    const pick = s.pick;
    if (!pick) return Object.assign(v, { big: 'Your move comes at the menu', sub: B.mode && B.mode !== modeNow() ? `Their team is the ${B.mode === 'normal' ? 'Normal' : 'Hardcore'} one` : '' });
    const me = adv.me || {}, nm = esc(me.name || 'Yours');
    if (s.risk >= NX_WARN) v.warn = `${nm} could faint: ${fmtPct(s.risk)}`;
    if (pick.type === 'switch') {
      if (me.asleep > 0) v.warn = `${nm} is asleep ${me.asleep} more turn${me.asleep === 1 ? '' : 's'}`;
      else if (me.drowsy) v.warn = `${nm} falls asleep this turn`;
      else if (adv.stay && adv.stay.risk >= 0.02) v.warn = `${nm} could faint staying in: ${fmtPct(adv.stay.risk)}`;
    }
    const d = pick.dmg;
    v.big = esc(pick.label);
    if (pick.type === 'move') v.mark = pick.id;   // marked on the game's own move menu
    v.sub = pick.type === 'switch' ? (pick.entryPct >= 1 ? `It takes about ${Math.round(pick.entryPct)}% coming in` : '')
      : d && !d.status ? (d.none ? 'No effect on it' : `${d.lo}–${d.hi}% of its HP${d.pKO >= 0.995 ? ', a KO' : d.pKO > 0.005 ? `, KO ${fmtPct(d.pKO)}` : ''}`) : '';
    v.pred = adv.predName ? `They’ll likely use ${esc(adv.predName)}${adv.predAlts && adv.predAlts.length ? ` (or ${esc(adv.predAlts[0].name)}${adv.predAlts[0].p > 0 ? ` ${Math.round(100 * adv.predAlts[0].p)}%` : ''})` : adv.predMaybe ? ` (maybe ${esc(adv.predMaybe)})` : ''}` : adv.predSwitch ? `They’ll likely switch to ${esc(adv.predSwitch)}` : '';
    return v;
  }
  /** A wild Pokémon: your encounter (weaken it, then a ball), a dupe, or run. */
  function nxWildView(s) {
    const B = s.B, foe = GL.enemy[0];
    if (!foe) return { ico: nxIco(null), head: 'A wild Pokémon', big: 'A wild Pokémon appeared', sub: '' };
    const call = encounterCall(B.area, foe.s, B.shiny, B.encOn), mine = call.kind === 'first' || call.kind === 'shiny';
    const head = `Wild ${esc(spName(foe.s))} Lv ${foe.lv}${mine ? (call.kind === 'shiny' ? ' · shiny!' : ' · your encounter') : ''}`;
    const v = { ico: nxIco(foe.s), head, tone: mine ? 'go' : '', act: nxPilot(), body: nxBattleTeam() };
    if (foe.maxHp > 0 && foe.hp === 0) return Object.assign(v, { big: 'It fainted', sub: mine ? 'That was your encounter here' : 'Not your encounter: nothing lost' });
    const down = sendInPick(B);
    if (down) return Object.assign(v, { big: `Send in ${esc(down.name)}`, sub: 'The Coach’s pick against it' });
    const n = wildNext(B, call, foe);
    if (mine) {
      const adv = B.adv, hit = adv && adv.catchMoves ? adv.catchMoves.filter(x => !x.status && !x.none) : [];
      const pct = foe.maxHp > 0 ? Math.round(100 * foe.hp / foe.maxHp) : 100, safe = hit.filter(x => x.safe).sort((x, y) => y.hi - x.hi);
      const weaken = pct > 50 && safe.length ? safe[0] : null;
      return Object.assign(v, { big: weaken ? `Weaken it: ${esc(weaken.name)}` : 'Throw a Poké Ball', mark: weaken ? weaken.id : null,
        sub: weaken ? `${weaken.lo}–${weaken.hi}% a hit, never a KO` : `It has ${pct}% HP: catch it now`,
        warn: !weaken && hit.length && !safe.length && pct > 50 ? 'Every attack could knock it out' : '' });
    }
    const why = { noballs: 'No Poké Balls yet: it doesn’t count', dupe: 'A dupe: it doesn’t count', done: 'You’ve had your encounter here' }[call.kind] || '';
    return Object.assign(v, { big: n && n.big === 'Run' ? 'Run' : 'Run, or knock it out', sub: why });
  }
  /** A new move on offer: learn it (and what to forget), or skip it. */
  function nxLearnView(s) {
    const L = s.L, a = L.adv, g = GL.party.find(x => x && x.pid === L.pid), mn = esc(mvName(L.id));
    const v = { ico: nxIco(g ? g.s : L.s), head: `${esc(L.who)}’s new move`, tone: 'go' };
    if (L.done) return Object.assign(v, { big: L.done === 'learned' ? `${esc(L.who)} learned ${mn}` : `${esc(L.who)} skipped ${mn}`, sub: L.forgot != null ? `Forgot ${esc(mvName(L.forgot))}` : '', tone: '' });
    if (!a) return Object.assign(v, { big: `Weighing ${mn}…`, sub: 'Against your next big fights' });
    if (a.err) return Object.assign(v, { big: `${mn}: the Coach couldn’t weigh it`, sub: '' });
    const fg = a.forget != null ? esc(mvName(a.forget)) : '';
    const big = a.learn ? `Learn ${mn}${fg ? `, forget ${fg}` : ''}` : `Skip ${mn}`;
    const say = L.stage === 'forget' ? (a.learn ? (fg ? `Pick ${fg} to forget` : '') : 'Press B to keep its moves')
      : L.stage === 'stop' ? (a.learn ? `Say NO, then YES${fg ? `, pick ${fg}` : ''}` : 'Say YES')
      : (a.learn ? `Say YES${fg ? `, then pick ${fg}` : ''}` : 'Say NO, then YES');
    const why = a.short ? esc(a.short.charAt(0).toUpperCase() + a.short.slice(1)) : '';
    return Object.assign(v, { big, sub: say, pred: why });
  }
  /** The Nature Change: which nature to pick, or keep them all. */
  function nxNatureView() {
    const c = natureTalkContext(), n = c.next || {};
    const party = GL.party.filter(Boolean), want = party.map(g => ({ g, t: natureForChange(g) })).filter(x => x.t);
    if (GL.natureTalk.kind === 'done') return { ico: nxIco(nxLead()), head: 'Nature Change', big: 'Nature changed', sub: 'Read from your Pokémon’s stats' };
    if (!want.length) return { ico: nxIco(nxLead()), head: 'Nature Change', big: n.big && /Weighing/.test(n.big) ? 'Weighing your natures…' : 'Keep your natures: say no', sub: '' };
    const f = want[0];
    return { ico: nxIco(f.g.s), head: 'Nature Change', tone: 'go', big: `${esc(gameName(f.g))}: pick ${esc(D.natures[f.t.nat].n)}`,
      sub: esc(natureText(f.t.nat).replace(/^\S+ \((.*)\)$/, '$1')), pred: want.length > 1 ? `Then ${want.slice(1, 3).map(x => `${esc(gameName(x.g))} → ${esc(D.natures[x.t.nat].n)}`).join(', ')}` : '' };
  }
  /** The Coach's question, short, with the whole of it under. */
  function nxAskView() {
    const A = GL.ask;
    const big = { match: 'Log this game into your run?', lost: 'You lost. End the run?', gone: 'Pokémon missing from your game', mode: `Your game is on ${A.to === 'normal' ? 'Normal' : 'Hardcore'}` }[A.kind] || 'The Coach has a question';
    return { ico: nxIco(null), head: 'The Coach asks', big, sub: '', tone: 'warn', body: `<p class="nx-line">${A.html}</p>`,
      act: A.buttons.map(([v, l, p]) => `<button class="btn nx-act${p ? ' primary' : ''}" data-pc="ask" data-v="${v}">${esc(l)}</button>`).join('') };
  }
  /** Rare Candies: the offer after a catch, or what they're doing (the banner over the game says it too). */
  function nxCandyView(s) {
    const cap = capNow();
    if (s.O) {
      const g = candyMon(s.O.pid), nm = esc(gameName(g));
      return { ico: nxIco(g.s), head: 'New catch', big: `Level ${nm} to ${cap}`, tone: 'go',
        sub: `Lv ${g.lv} now. The Coach uses Rare Candies from your bag, pressing the buttons on fast-forward; tap the banner or any button to stop.`,
        act: `<button class="btn primary nx-act" data-pc="candy" data-pid="${g.pid}">Level to cap</button><button class="btn ghost nx-act" data-pc="candy-no">Not now</button>` };
    }
    const C = s.C, g = candyMon(C.pid), lv = g ? g.lv : C.from, nm = esc(C.name);
    const sub = C.paused === 'move' ? `Your call: ${nm} is offered a new move. Answer it in the game; the Coach carries on after.`
      : C.paused === 'evolving' ? `${nm} is evolving and will be offered a new move: yours to answer. The Coach carries on after.`
      : `Pressing the game’s buttons on fast-forward${C.used ? ` · ${C.used} used` : ''}. Tap the banner or any button to stop.`;
    return { ico: nxIco(g ? g.s : null), head: 'Rare Candies', big: `${nm}: Lv ${lv} → ${C.to}`, sub, tone: C.paused ? 'warn' : 'go',
      act: '<button class="btn nx-act" data-pc="candy-stop">Stop</button>' };
  }
  /** The party set up in the game: what it's doing (the banner over the game says it too). */
  function nxSetupView(s) {
    const U = s.U, b = D.bosses[U.bi], lead = S.roster.find(m => m.key === planOrder(U.res)[0]);
    return { ico: nxIco(lead ? lead.s : null), head: 'Party set-up', big: b ? `Setting up for ${esc(b.n)}` : 'Setting up your party', tone: 'go',
      sub: `${U.steps.some(x => x.op === 'withdraw') ? 'The PC, order' : 'Order'} and held items: ${U.steps.length} change${U.steps.length === 1 ? '' : 's'}, pressed on fast-forward and checked in the game. Tap the banner or any button to stop.`,
      act: '<button class="btn nx-act" data-pc="setup-stop">Stop</button>' };
  }
  function nxView(s) {
    switch (s.mode) {
      case 'title': return { ico: nxIco(null), head: 'Your Coach', big: GL.st && GL.st.phase === 'title' ? 'Continue your game to begin' : 'Your Coach is ready', sub: 'It follows you once you’re out playing' };
      case 'ask': return nxAskView();
      case 'learn': return nxLearnView(s);
      case 'battle': return nxBattleView(s);
      case 'wild': return nxWildView(s);
      case 'nature': return nxNatureView(s);
      case 'candy': return nxCandyView(s);
      case 'setup': return nxSetupView(s);
      case 'boss': return nxBossView(s);
      case 'route': return nxRouteView(s);
      default: return nxWalkView(s);
    }
  }
