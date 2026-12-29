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
  /** The pick for this turn of a trainer battle: the played-out check's when it overrules, else the planner's. (v92) The
   *  same as the old layout's: none while the Coach is still thinking, then kept for the rest of the turn, so it never
   *  shows one move and changes to another a few seconds later (seen in a run). */
  function nxPick(B) { const adv = B && B.adv; return adv && adv.opts && adv.opts[0] ? turnPick(B) : null; }
  function nxSignal() {
    if (!PLAY || !PLAY.inGame) return { mode: 'start', key: 'start', rank: 0 };
    const st = GL.st;
    if (!st || st.phase === 'title' || !D || (st.phase === 'other' && !GL.area && !GL.party.some(Boolean))) return { mode: 'title', key: 'title', rank: 0 };
    const sig = (mode, key, more) => Object.assign({ mode, key: `${mode}:${key}`, rank: NX_RANK[mode] }, more);
    const L = GL.learn, B = GL.battle;
    // (v142) the set-up at work comes first, with its Stop: the moves it teaches and the questions that can wait hid it. One
    // of its Rare Candies' new moves that's yours to pick still shows
    if (!B && GL.setup) return sig('setup', GL.setup.at, { U: GL.setup });
    if (!B && GL.setupLvl && !(GL.candy && GL.candy.manual)) return GL.candy ? sig('candy', `${GL.candy.pid}:${GL.candy.paused || 'run'}`, { C: GL.candy }) : sig('setup', GL.setupLvl.at, { U: Object.assign({ steps: [] }, GL.setupLvl) });
    // (v97) a move to learn mid-battle still comes first; then the battle itself. An ask left open from before (e.g.
    // the level-to-cap question after Brock, still up when the game was reopened) waits until the battle is over, so it
    // no longer hides the battle card and its pick for a whole fight (Colton).
    if (L && !L.done) return sig('learn', `${L.pid}.${L.id}`, { L, urgent: true });
    if (B) {
      if (B.kind === 'wild') return sig('wild', B.started, { B });
      const pick = nxPick(B), risk = pick && pick.risk != null ? pick.risk : 0;
      return sig('battle', B.started, { B, pick, risk, danger: risk >= NX_DANGER, urgent: true });
    }
    if (GL.ask) return sig('ask', GL.ask.kind, { urgent: true });
    if (L && Date.now() - L.doneAt < 8000) return sig('learn', `${L.pid}.${L.id}`, { L, urgent: false });
    // Rare Candies to the cap (coach/candy.js): running, or offered after a catch
    if (GL.candy) return sig('candy', `${GL.candy.pid}:${GL.candy.paused || 'run'}`, { C: GL.candy });
    if (GL.lvl) return sig('candy', `lvl:${GL.lvl.n}:${GL.lvl.turn ? GL.lvl.turn.stage : ''}:${GL.lvl.waitUntil ? 'w' : ''}:${GL.lvl.backing ? 'b' : ''}:${GL.lvl.turn && /check$/.test(GL.lvl.turn.stage) && !GL.lvl.busy ? Math.floor((Date.now() - GL.lvl.turn.waitAt) / 3000) : ''}`, { V: GL.lvl });   // (v79) between Pokémon: the PC moves
    if (GL.candyOffer && !GL.candyOffer.auto && candyOfferOpen()) return sig('candy', `offer:${GL.candyOffer.pid}`, { O: GL.candyOffer });
    const T = GL.natureTalk;
    if (T && Date.now() - T.at < (T.kind === 'done' ? 10000 : 180000)) return sig('nature', T.kind, { T });
    const a = nxArea(), here = a && GL.inArea;
    const boss = here ? nxBossHere(a) : null;
    // (v93) Player's ask: "only plans one fight at a time". Once you've planned a fight, a town or a Center on the way with
    // another boss or trainer in it doesn't take the card over: the card stays on the planned fight until it's done.
    const lock = lockedFight();
    if (lock && here) {
      const mine = boss && sameFight(boss.i, lock.i) ? boss
        : bossesHere(a.n).concat(wayIn(a.n)).some(b => sameFight(b.i, lock.i)) ? lock : null;
      if (mine) return sig('boss', mine.i, { a, fight: mine });
    }
    if (boss && !lock) return sig('boss', boss.i, { a, fight: boss });
    if (nxEncounterOpen(a)) return sig('route', a.n, { a, fight: here ? wayIn(a.n)[0] || null : null });
    const way = here ? wayIn(a.n)[0] : null;
    if (way && !lock) return sig('boss', way.i, { a, fight: way });
    const other = lock ? boss || way : null;
    return sig('walk', `${a ? a.n : ''}${lock ? `:${lock.i}` : ''}${other ? `:${other.i}` : ''}`, { a, other });
  }

  // ---------------- the words ----------------
  // Each view: { tone, ico, head, warn, big, sub, pred, body, act, mark }. head is the box's small top line (what this is
  // about); big the one thing to know or do, under about 8 words; sub and pred one short line each; warn the danger
  // line that comes first; body what is worth a glance (the run tracker, the encounters, the checklist); act the
  // buttons, which go in the bar at the bottom of the panel; mark the move (its id) to point at on the game's move menu.
  const nxName = b => `${b.route ? esc(b.cls) + ' ' : ''}${esc(b.n)}`;
  const nxPct = p => `${Math.round(100 * p)}%`;
  /** (v141) A chance worked out from a few hundred battles: never written as sure either way. */
  const nxClean = (res, p) => (isEstimate(res) ? `about ${nxOdds(cleanSeen(res, p))} (estimate)` : nxOdds(p));   // (v161) a double battle's
  const nxOdds = p => (p >= 0.995 ? 'over 99%' : p < 0.005 ? 'under 1%' : nxPct(p));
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
    const top = Math.max(0, ...p.map(m => m.lv)), badges = badgesGot().size;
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
  const nxTone = p => (p >= 0.8 ? 'go' : !holdOff(p) ? '' : 'warn');
  /** (Dec 14, v67) What to grab in the area you're in, as a line for the card ('' when nothing, or you're only near it). */
  function nxTips(a) {
    if (!a || !GL.inArea || typeof areaTips !== 'function') return '';
    let T = null; try { T = areaTips(a.n); } catch (e) { T = null; }
    // (v83) the tower Marowak: a fight you can't run from, so the card says so before you walk up to it
    // (v108) it starts with +1 in every stat, and it's a fight you can plan like a trainer's (coach/runs.js towerMarowak)
    const tower = /Pok[eé]mon Tower/i.test(a.n) && !((S.run && S.run.tr) || {})[TOWER_MAROWAK]
      ? `<p class="nx-line small nx-tips">⚠ The Marowak at the top can’t be run from or caught, and it starts with +1 in every stat. Heal first, and plan it before you go up.</p>` : '';
    return tower + (T ? `<p class="nx-line small nx-tips">${esc(T.line)}</p>` : '');
  }
  /** Out in the world: the one next thing to do, then the run at a glance. */
  function nxWalkView(s) {
    const a = s.a, cap = capNow(), p = nxParty();
    const head = a ? `${GL.inArea ? '' : 'Near '}${esc(a.n)}${nxFloor(a)}` : 'Exploring';
    const hurt = nxHurt();
    const v = { ico: nxIco(nxLead()), head, body: nxTips(a) + nxTracker(), act: '' };
    const fight = planBoss() || D.bosses[nextBoss()];
    if (hurt.length) return Object.assign(v, { big: 'Heal your team', sub: `${nxHurtLine(hurt[0])} · Pokémon Centers are free`, tone: 'warn' });
    if (Math.max(0, ...p.map(m => m.lv)) > cap) return Object.assign(v, { big: `Over the level cap (${cap})`, sub: 'Check your levels before the next fight', tone: 'warn' });
    if (!fight) return Object.assign(v, { big: 'Explore and train up', sub: '' });
    const P = nxPlanOf(fight), fname = nxName(fight), at = ((fight.route ? fight.areas : fight.loc) || [])[0];
    // (v93) another fight here while the plan is on this one: say so, and leave switching to the player
    const other = s.other && !sameFight(s.other.i, fight.i) ? s.other : null;
    const swap = other ? `<button class="btn nx-act ghost" data-pc="plan" data-bi="${other.i}"${S.planning ? ' disabled' : ''}>Plan ${esc(other.n)} instead</button>` : '';
    if (other) v.body = `<p class="nx-line small">${nxName(other)} is here too. Your plan stays on ${esc(fight.n)} until that fight is done.</p>` + v.body;
    v.act = `<button class="btn nx-act" data-pc="fullplan" data-bi="${fight.i}">Plan for ${esc(fight.n)}</button>` + swap;
    if (P.busy) return Object.assign(v, { big: `${S.planning && S.planning.harder ? 'Thinking harder about' : 'Planning'} ${esc(fight.n)}… ${nxPct(P.frac)}`, sub: 'Your team as it is now' });
    if (P.res) {
      const st = planStanding(P.res);
      const items = prepItems(P.res).filter(x => !x.info), O = prepOpen(items), todo = O.todo, w = oddsNow(P.res).pWin;
      // (v95) a real drop in the odds is the only thing that asks to plan again; a difference is named, the plan stands
      if (st.redo) { v.act = `<button class="btn primary nx-act" data-pc="replan" data-bi="${fight.i}"${S.planning ? ' disabled' : ''}>Plan again</button>` + v.act; return Object.assign(v, { big: `Plan ${esc(fight.n)} again`, sub: esc(st.warn), tone: 'warn' }); }
      if (st.warn) v.warn = esc(st.warn);
      if (holdOff(w)) return Object.assign(v, { big: `Don’t fight ${esc(fight.n)} yet`, sub: `You win ${nxPct(w)}. ${esc(fixFirst(P.res, fight.i))}`, tone: 'warn' });
      if (O.next) return Object.assign(v, { big: `Next: ${O.next.txt.replace(/ ?<small>.*?<\/small>/g, '')}`, sub: `${items.length - todo.length} of ${items.length} done for ${fname}` });
      const lead = S.roster.find(r => r.key === planOrder(P.res)[0]);
      return Object.assign(v, { big: `Go fight ${fname}`, sub: `${at ? esc(at) + ' · ' : ''}${oddsNow(P.res).pNoLoss != null ? `nobody faints ${nxClean(P.res, oddsNow(P.res).pNoLoss)}, you win ${nxOdds(w)}` : `you win ${nxPct(w)}`}${lead ? ` · lead ${esc(monShort(lead))}` : ''}${O.short ? ` · ${O.short}` : ''}`, tone: 'go' });
    }
    // (v66) the plan waits for your yes
    v.act = `<button class="btn primary nx-act" data-pc="plan" data-bi="${fight.i}"${S.planning ? ' disabled' : ''}>Plan it</button><button class="btn nx-act" data-pc="fullplan" data-bi="${fight.i}">Full plan</button>` + swap;
    return Object.assign(v, { big: `Ready to plan for ${fname}?`, sub: at ? `${esc(at)} · your team as it is now` : 'Your team as it is now' });
  }
  /** (v118) " · B1F": the floor you're on, in an area with several that each have their own wild Pokémon ('' elsewhere). */
  function nxFloor(a) { const p = partHere(a); return p ? ` · ${esc(partName(a, p))}` : ''; }
  /** A new area with your first encounter open: what you can meet, and the call. */
  function nxRouteView(s) {
    const a = s.a;
    let C = null; try { C = catchFor(a); } catch (e) { C = null; }
    const o = C && (C.wait || C.pick);
    // (v118) on one floor of a cave: that floor's Pokémon and chances first, then the rest with the floors they're on
    const fl = C && !C.wait && !C.fossil ? partHere(a) : null;
    const all = o && o.ranked ? onThisFloor(a, o, fl) : null;
    const list = all ? all.slice(0, 8) : areaSpecies(a).slice(0, 8).map(sid => ({ sid, pct: null }));
    const mons = list.map(r => `<span class="nx-enc${r.dupe || r.away ? ' dupe' : ''}" title="${esc(spName(r.sid))}">${icon(r.sid)}<small><span class="nx-enc-n">${esc(spName(r.sid))} </span>${r.fossil ? '' : r.away ? (r.away.length ? esc(r.away.join(', ')) : 'other floors') : r.pct != null ? `${Math.round(r.pct)}%` : ''}${r.dupe ? ' · dupe' : ''}</small></span>`).join('');
    const floor = fl ? `<p class="nx-line small">${floorLine(a, fl, true)}</p>` : '';
    // (v118) one hoped for that isn't on this floor says where it is
    const hope = o && o.ranked ? o.ranked.filter(r => r.gain > 0.05).slice(0, 2).map(r => { const w = fl ? all.find(x => x.sid === r.sid) : null; return esc(spName(r.sid)) + (w && w.away && w.away.length ? ` (${esc(w.away.join(', '))})` : ''); }) : [];
    // (Dec 13, v61) a fossil trade here: the pick is yours to make, so say which one and why
    if (C && C.fossil) {
      const best = o.ranked.find(r => !r.dupe);
      return { ico: nxIco(best ? best.sid : null), head: `${esc(a.n)} · fossil trade`, big: best ? `Take ${esc(spName(best.sid))} from the fossil trade` : 'Every fossil here is a dupe',
        sub: 'It’s your encounter here', tone: 'go', body: `<p class="nx-line small">${catchLine(C)}</p>${mons ? `<div class="nx-encs">${mons}</div>` : ''}`,
        act: `<button class="btn nx-act ghost" data-pc="enc" data-v="skip" data-area="${esc(a.n)}">No encounter</button>` };
    }
    const big = C && C.wait ? 'Skip it for now: better later' : 'Find your first encounter here';
    const sub = C && C.wait ? `Come back ${C.wait.label === 'Surfing' ? 'with Surf' : `with the ${esc(C.wait.label)}`}`
      : hope.length ? `Hoping for ${hope.join(' or ')}` : 'The first wild Pokémon here counts';
    const way = s.fight ? `<p class="nx-line small">${nxName(s.fight)} is in the way here.</p>` : '';
    // (v71) name the better time whenever the route has day and night Pokémon, with why in a few words
    const time = C && C.timed && C.time !== 'any' ? `<p class="nx-line small">${C.time === 'day' ? 'Go by day (4 AM–5 PM)' : 'Go at night (5 PM–4 AM)'}${C.timeWhy ? `: ${esc(C.timeWhy)}${C.timeClear ? '' : ', a small edge'}` : ''}</p>` : '';
    // (Dec 14, v65) the encounter card hid "Heal your team": a run walked a 2% Camerupt into Route 9's Caitlin
    const hurt = nxHurt(), heal = hurt.length ? `Heal first: ${nxHurtLine(hurt[0])}${hurt.length > 1 ? ` and ${hurt.length - 1} more` : ''}` : '';
    let early = null; try { early = earlyCatch(a.n); } catch (e) { early = null; }   // (v132) Giovanni at Silph Co., before this encounter is spent
    return { ico: nxIco(list.length ? list[0].sid : null), head: `${esc(a.n)}${nxFloor(a)} · first encounter`, big, sub, tone: 'go', warn: heal,
      body: `${early ? `<p class="nx-line small">${esc(early.text)}</p>` : ''}${time}${way}${floor}${mons ? `<div class="nx-encs">${mons}</div>` : ''}${nxTips(a)}`,
      act: `${early && early.plan != null ? `<button class="btn primary nx-act" data-pc="plan" data-bi="${early.plan}"${S.planning ? ' disabled' : ''}>Plan ${esc(D.bosses[early.plan].n)}</button>` : ''}<button class="btn nx-act ghost" data-pc="enc" data-v="miss" data-area="${esc(a.n)}">I missed it</button><button class="btn nx-act ghost" data-pc="enc" data-v="skip" data-area="${esc(a.n)}">No encounter</button>` };
  }
  /** A boss (or a trainer you can't walk past) right here: the checklist, the win chance, set-up and the full plan. */
  function nxBossView(s) {
    const b = s.fight, P = nxPlanOf(b), team = E.bossTeam(b.i, gameTop()), hurt = nxHurt();
    const heal = hurt.length ? `Heal first: ${nxHurtLine(hurt[0])}${hurt.length > 1 ? ` and ${hurt.length - 1} more` : ''}` : '';
    const head = `${nxName(b)}${b.with ? ' and ' + esc(b.with) : ''}${b.dbl ? ' · double' : ''}${b.route ? ' · can’t be avoided' : ''}`;
    const foes = `<div class="nx-foes">${team.map(t => `<span class="nx-mon">${icon(t.s)}<small>${t.lv}</small></span>`).join('')}</div>`;
    const full = `<button class="btn nx-act" data-pc="fullplan" data-bi="${b.i}">Full plan</button>`, ico = nxIco(team.length ? team[0].s : null);
    if (P.busy) return { ico, head, warn: heal, big: `${S.planning && S.planning.harder ? 'Thinking harder about the fight' : 'Planning the fight'}… ${nxPct(P.frac)}`, sub: 'Your team as it is now, at the cap', body: foes, act: full };
    if (!P.res) {
      const make = `<button class="btn primary nx-act" data-pc="plan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Plan it</button>`;
      return { ico, head, warn: heal, big: `Ready to plan for ${esc(b.n)}?`, sub: `${esc(b.n)} is here · your team as it is now`, body: foes, act: make + full };
    }
    const res = P.res, st = planStanding(res), w = oddsNow(res).pWin, items = prepItems(res), O = prepOpen(items), todo = O.todo;
    const lead = S.roster.find(r => r.key === planOrder(res)[0]), hold = holdOff(w);
    const list = `<ul class="nx-check">${items.map(x => `<li class="${x.info ? 'info' : x.ok ? 'ok' : ''}"><span aria-hidden="true">${x.info ? 'i' : x.ok ? '✓' : ''}</span><span>${x.txt}</span></li>`).join('')}</ul>`;
    const can = setupInGame() ? !GL.battle && setupCan(res) : todo.length > 0;   // in the game: the PC, order, items, relearns, natures, levels
    // (v98) a set-up that stopped says why on the card, and the button carries on from where the game is
    const stop = can && typeof setupStopped === 'function' ? setupStopped(b.i) : null;
    const setup = can ? `<button class="btn primary nx-act" data-nx="setup" data-bi="${b.i}">${stop ? 'Carry on setting up' : 'Set up my party like this'}</button>` : '';
    const stopLine = stop ? `The set-up stopped: ${esc(stop.txt)}${stop.of ? ` (${stop.done} of ${stop.of} changes done)` : ''}` : '';
    const redo = st.redo ? `<button class="btn primary nx-act" data-pc="replan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Plan again</button>` : '';
    // (v103) a plan that still loses Pokémon can be planned again with the longer search (two to three times as long)
    const deep = st.redo ? '' : deepButtons(res, b.i, 'nx-act'), offer = !!res.better;   // (v147) a better team to take, or the search to stop or carry on
    const nIt = items.filter(x => !x.info).length;
    // (v132) what to fix first always shows: in the warning, or on its own line when something else has that place
    const fix = hold ? esc(fixFirst(res, b.i)) : '', other = heal || stopLine || (st.warn ? esc(st.warn) : '');
    // (v141) the chance nobody faints leads: "You win 100%" hid a 28% chance to lose one (Falkner), and a faint is for good
    const clean = cleanSeen(res, oddsNow(res).pNoLoss), top = !hold && clean != null;
    return { ico, head, tone: st.redo ? 'warn' : top && clean < 0.8 ? '' : nxTone(w),
      warn: other || fix,
      big: st.cant ? `Plan ${esc(b.n)} again: a TM is missing` : hold ? `Don’t fight yet: you win ${nxPct(w)}` : top ? `Nobody faints: ${isEstimate(res) ? 'about ' : ''}${nxOdds(clean)}` : `You win ${nxPct(w)}`, sub: st.cant ? 'Its odds counted on a TM you don’t have' : `${top ? `${isEstimate(res) ? 'An estimate · ' : ''}You win ${nxOdds(w)} · ` : ''}${lead ? `Lead with ${esc(monShort(lead))}` : ''}${todo.length ? `${lead ? ' · ' : ''}${nIt - todo.length} of ${nIt} done, ${O.next ? `next: ${O.next.short || O.next.txt.replace(/ ?<small>.*?<\/small>/g, '')}` : O.short}` : `${lead ? ' · ' : ''}all set up`}`,
      body: (fix && other ? `<p class="nx-line"><b>${fix}</b></p>` : '') + foes + (st.note ? `<p class="nx-line small">${esc(st.note)}</p>` : '') + [sureText(res, b.i), planWhyText(res), planEvenText(res), tmTipText(res)].filter(Boolean).map((x, i) => `<p class="nx-line small${offer && !i ? ' nx-must' : ''}">${esc(x)}</p>`).join('') + list,
      act: (offer ? deep : '') + (stop ? setup + redo.replace(' primary', '') : redo + (st.redo ? '' : offer ? setup.replace(' primary', '') : setup)) + (offer ? '' : deep) + full };   // (v144) a stopped set-up's Carry on always shows
  }
  /** A trainer battle: death risk first, their likely move, then your best move and its damage. */
  /** (v141) The line under a double battle's pick. The pick is kept for the turn after 8 to 14 seconds (dblRecs) while the
   *  check may still be running: then it says so, where dblCheckLine alone would say the battle is still being played out. */
  function nxDblLine(B) {
    const j = B.check; if (!j || !j.dbl || j.state !== 'running' || j.sig !== B.adv.sig) return dblCheckLine(B);
    return `${j.lead ? `Picked with the check ${nxPct(j.frac || 0)} done` : 'The check ran out of time, so this is the Coach’s first idea'}. It won’t change this turn.`;
  }
  function nxBattleView(s) {
    const B = s.B, adv = B.adv, t = B.t ? B.t.b : null;
    const head = `vs ${t ? esc(t.n) : B.scripted ? esc(B.scripted) : 'a trainer'}${B.turn ? ` · turn ${B.turn}` : ''}`;
    const foe = GL.enemy[LIVE.enemyAt(GL.enemy, ((GL.st && GL.st.idx) || [])[1] || 0)] || GL.enemy[0];   // the one on the field
    const v = { ico: nxIco(foe ? foe.s : null), head, tone: s.danger ? 'fight' : '', act: nxPilot(), body: nxBattleTeam() };   // red only in danger
    const down = sendInPick(B);
    if (down) return Object.assign(v, { big: `Send in ${esc(down.name)}`, sub: down.doomed ? 'None of yours can take its next hit: this one costs least' : down.why && down.why !== 'faint' ? `After ${esc(down.why)}: the Coach’s pick` : 'The Coach’s pick for this one' });
    if (adv && adv.err) return Object.assign(v, { big: 'The Coach couldn’t read this turn', sub: '' });
    // (v141) a double battle: the pair the played-out check settled on, kept for the turn (dblRecs), as the old layout
    // showed it. This card had shown the planner's first idea instead, so the check's better pair never reached the player
    // (seen in runs 15 and 17: no doubles turn has a shown pick in its log). Nothing while the check is still at work
    if (adv && adv.recs) {
      const recs = dblRecs(B), mate = adv.partnerOut ? `${esc(adv.partnerOut.join(' and '))}: your partner picks` : '';
      if (adv.preds && adv.preds.length) v.pred = predsLine(adv);
      if (!recs) return Object.assign(v, { big: 'Thinking through this turn…', sub: [dblCheckLine(B), mate].filter(Boolean).join('<br>') });
      return Object.assign(v, { recs, big: recs.map(x => `${esc(x.who)}: ${esc(x.label.replace(/^Use /, ''))}`).join('<br>'), sub: [esc(nxDblLine(B)), mate].filter(Boolean).join('<br>') });
    }
    const pick = s.pick;
    if (!pick && adv && adv.opts && adv.opts[0]) return Object.assign(v, { big: 'Thinking through this turn…', sub: 'The Coach plays the battle out from here before it picks' });   // (v92)
    if (!pick) return Object.assign(v, { big: 'Your move comes at the menu', sub: B.mode && B.mode !== modeNow() ? `Their team is the ${B.mode === 'normal' ? 'Normal' : 'Hardcore'} one` : '' });
    const me = adv.me || {}, nm = esc(me.name || 'Yours');
    if (s.risk >= NX_WARN) v.warn = `${nm} could faint: ${fmtPct(s.risk)}`;
    if (adv.goneAnyway && pick.type === 'move') v.warn = `${nm} likely faints whatever you pick, and no switch saves more: hit them hard first`;   // (v83)
    if (pick.type === 'switch') {
      if (me.asleep > 0) v.warn = `${nm} is asleep ${me.asleep} more turn${me.asleep === 1 ? '' : 's'}`;
      else if (me.drowsy) v.warn = `${nm} falls asleep this turn`;
      else if (adv.stay && adv.stay.risk >= 0.02) v.warn = `${nm} could faint staying in: ${fmtPct(adv.stay.risk)}`;
    }
    const hard = hardTurnLine(B, pick);   // (v95) asleep and staying in, or a lost position: why, and who to keep
    if (hard) v.warn = esc(hard);
    const d = pick.dmg;
    v.big = esc(pick.label);
    if (pick.type === 'move') v.mark = pick.id;   // marked on the game's own move menu
    v.sub = pick.type === 'switch' ? (pick.entryPct >= 1 ? `It takes about ${Math.round(pick.entryPct)}% coming in` : '')
      : d && !d.status ? (d.none ? 'No effect on it' : `${d.lo}–${d.hi}% of its HP${d.pKO >= 0.995 ? ', a KO' : d.pKO > 0.005 ? `, KO ${fmtPct(d.pKO)}` : ''}`) : '';
    const more = checkSoFar(B);   // (v99) the pick is the check's leader so far
    if (more) v.sub = v.sub ? `${v.sub} · ${more}` : more;
    v.pred = adv.predName ? `They’ll likely use ${esc(adv.predName)}${adv.predAlts && adv.predAlts.length ? ` (or ${esc(adv.predAlts[0].name)}${adv.predAlts[0].p > 0 ? ` ${Math.round(100 * adv.predAlts[0].p)}%` : ''})` : adv.predMaybe ? ` (maybe ${esc(adv.predMaybe)}${adv.predSeen ? ': it used it earlier' : ''})` : ''}` : adv.predSwitch ? `They’ll likely switch to ${esc(adv.predSwitch)}` : '';
    // (v83) what the one out holds, when it changes the fight
    const bmf = GL.mons && GL.mons[1], itId = bmf && bmf.s ? bmf.item : foe && foe.it, itn = itId ? E.itemName(itId) : null, note = itemNote(itn);   // the battle's own copy: a used-up item is gone
    if (note) v.pred = `${v.pred ? v.pred + '<br>' : ''}Holds ${esc(itn)}: ${esc(note)}`;
    return v;
  }
  /** A wild Pokémon: your encounter (weaken it, then a ball), a dupe, or run. */
  function nxWildView(s) {
    const B = s.B, foe = GL.enemy[0];
    if (!foe) return { ico: nxIco(null), head: 'A wild Pokémon', big: 'A wild Pokémon appeared', sub: '' };
    const call = encounterCall(B.area, foe.s, B.shiny, B.encOn, B.foePid), mine = call.kind === 'first' || call.kind === 'shiny';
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
    // (v79) while the Coach levels with Rare Candies and picks the moves itself, nothing to press
    const C = GL.candy, auto = C && C.pid === L.pid && C.moves && !C.manual;
    return Object.assign(v, { big, sub: auto ? 'The Coach picks it for you: no need to press anything' : say, pred: why });
  }
  /** The Nature Change: which nature to pick, or keep them all. */
  function nxNatureView() {
    const c = natureTalkContext(), n = c.next || {};
    const party = GL.party.filter(Boolean), want = party.map(g => ({ g, t: natureForChange(g) })).filter(x => x.t);
    if (GL.natureTalk.kind === 'done') return { ico: nxIco(nxLead()), head: 'Nature Change', big: 'Nature changed', sub: 'Read from your Pokémon’s stats' };
    // (v93) the changes are the planned fight's, and the card says which fight, with every change still to make
    let P = null; try { P = nextPlan(); } catch (e) { P = null; }
    const head = P && P.boss ? `Nature Change for ${esc(P.boss)}` : 'Nature Change';
    if (!want.length) return { ico: nxIco(nxLead()), head, big: n.big && /Weighing/.test(n.big) ? 'Weighing your natures…' : 'Keep your natures: say no', sub: P && P.boss ? `They already fit your plan for ${esc(P.boss)}` : '' };
    const f = want[0];
    const list = want.length > 1 ? `<ul class="nx-check">${want.map(x => `<li><span aria-hidden="true"></span><span>${esc(gameName(x.g))} → <b>${esc(D.natures[x.t.nat].n)}</b></span></li>`).join('')}</ul>` : '';
    return { ico: nxIco(f.g.s), head, tone: 'go', big: `${esc(gameName(f.g))}: pick ${esc(D.natures[f.t.nat].n)}`,
      sub: esc(natureText(f.t.nat).replace(/^\S+ \((.*)\)$/, '$1')), pred: want.length > 1 ? `${want.length} to change: then ${want.slice(1, 3).map(x => `${esc(gameName(x.g))} → ${esc(D.natures[x.t.nat].n)}`).join(', ')}${want.length > 3 ? '…' : ''}` : '', body: list };
  }
  /** The Coach's question, short, with the whole of it under. */
  function nxAskView() {
    const A = GL.ask;
    const big = { match: 'Log this game into your run?', lost: 'You lost. End the run?', gone: 'Pokémon missing from your game', lvlall: 'Level up Pokémon?', older: 'Your game is older than your run', mode: `Your game is on ${A.to === 'normal' ? 'Normal' : 'Hardcore'}` }[A.kind] || 'The Coach has a question';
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
    if (s.V) return { ico: nxIco(null), head: 'Level up Pokémon', big: `Your Pokémon to Lv ${s.V.to}`, tone: 'go',
      sub: s.V.backing ? `${s.V.n} of ${s.V.total} levelled. Putting your team back the way it was before it ends. Tap Stop again to end it now.`
        : s.V.turn && /check$/.test(s.V.turn.stage) && !s.V.busy && Date.now() - s.V.turn.waitAt > 3000 ? `${s.V.n} of ${s.V.total} so far. Checking the PC move in your party; if it doesn’t show soon, the Coach carries on with who came out or puts everyone back.`
        : s.V.waitUntil && s.V.waitUntil > Date.now() ? `${s.V.n} of ${s.V.total} so far. The game is busy (someone talking, a scene); the Coach tries again in a moment. Tap Stop to end it.`
        : `${s.V.n} of ${s.V.total} so far. Bringing PC Pokémon out or putting them back, checked in the game. Tap the banner or any button to stop.`,
      act: '<button class="btn nx-act" data-pc="candy-stop">Stop</button>' };
    const C = s.C, g = candyMon(C.pid), lv = g ? g.lv : C.from, nm = esc(C.name);
    const sub = C.paused === 'choose' || C.paused === 'check' ? `The Coach is picking ${nm}’s new move and checking it in the game.`
      : C.paused === 'move' ? `Your call: ${nm} is offered a new move. Answer it in the game; the Coach carries on after.`
      : C.paused === 'evolving' ? `${nm} is evolving and will be offered a new move: yours to answer. The Coach carries on after.`
      : `Pressing the game’s buttons on fast-forward${C.used ? ` · ${C.used} used` : ''}. Tap the banner or any button to stop.`;
    return { ico: nxIco(g ? g.s : null), head: GL.lvl ? `Level up Pokémon · ${GL.lvl.n} of ${GL.lvl.total}` : 'Rare Candies', big: `${nm}: Lv ${lv} → ${C.to}`, sub, tone: C.paused === 'move' || C.paused === 'evolving' ? 'warn' : 'go',
      act: '<button class="btn nx-act" data-pc="candy-stop">Stop</button>' };
  }
  /** The party set up in the game: what it's doing (the banner over the game says it too). */
  function nxSetupView(s) {
    const U = s.U, b = D.bosses[U.bi], lead = S.roster.find(m => m.key === planOrder(U.res)[0]);
    return { ico: nxIco(lead ? lead.s : null), head: 'Party set-up', big: b ? `Setting up for ${esc(b.n)}` : 'Setting up your party', tone: 'go',
      sub: `${listAnd([U.steps.some(x => x.op === 'withdraw') ? 'the PC' : '', U.steps.some(x => x.op === 'swap') ? 'order' : '', U.steps.some(x => x.op === 'take' || x.op === 'give') ? 'held items' : '', U.steps.some(x => x.op === 'relearn') ? 'moves from the Move Relearner' : ''].filter(Boolean)).replace(/^./, c => c.toUpperCase()) || 'Your party'}: ${U.steps.length ? `${U.steps.length} change${U.steps.length === 1 ? '' : 's'}, pressed on fast-forward and checked in the game` : 'checked against the plan'}. Tap the banner or any button to stop.`,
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
