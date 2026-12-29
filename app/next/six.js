/* The Coach's layout, your six (v145, redesign version C): the plan as six cards (who, item, nature, moves) with what
 * still has to change in a box, one line of odds, and one set-up button. The turn-by-turn steps, the watched battles and
 * "What can go wrong" are left to the long plan (coach/plan.js renderPlan), one switch away under More. Drawing only: the
 * plan, its odds and the set-up are the coach/ scripts'. Without tabs, in the game; with the tabs the long plan stays.
 * Where the set-up stands comes from one place, nxSixState(): coach/setup.js's setupState() when it has one, else worked
 * out here from the checklist and the game's party.
 * A classic script in the coach/ scripts' shared scope, after moment.js; top-level names start nx. */
'use strict';
  const NX_PLAN_KEY = 'rrcoach:coach-plan';
  const NXSIX = { long: false, html: '', head: '' };
  try { NXSIX.long = localStorage.getItem(NX_PLAN_KEY) === 'long'; } catch (e) { /* this device only */ }
  /** The six cards show in place of the long plan. */
  const nxSixOn = () => nxNoTabs() && !NXSIX.long && !!(PLAY && PLAY.inGame);
  const nxSixScreen = scr => scr === 'foe' || scr === 'sixmore' || (scr === 'fight' && nxSixOn());
  function nxSixLong(on) {
    NXSIX.long = !!on;
    try { localStorage.setItem(NX_PLAN_KEY, on ? 'long' : 'six'); } catch (e) { /* this device only */ }
  }
  /** The fight it is for: the one you picked or are planning, never one you've beaten unless you picked it (renderPlan). */
  function nxSixBoss() {
    const b = D.bosses[S.planBoss];
    if (b && lockDone(b, { k: Infinity }) && S.planPicked !== S.planBoss) S.planBoss = null;
    if (S.planBoss == null) { const nb = planBoss(); S.planBoss = nb ? nb.i : nextBoss(); }
    const f = D.bosses[S.planBoss] || null;
    if (f && f.route) f.cap = capNow();
    return f;
  }

  // ---------------- the plan's six against the game ----------------
  const nxMvKey = l => (l || []).slice().sort((a, b) => a - b).join('.');
  /** What the plan wants one of the six to be: { it, nat, mv, lv } (from what it changes, else as its odds were played). */
  function nxSixGoal(res, m) {
    const k = m.key, x = (res.setupBy || {})[k], s = (Array.isArray(res.scored) ? res.scored : []).find(y => y.key === k), c = (res.capped || {})[k];
    const was = (res.before || {})[k] || m, from = x || s || was;
    return { it: from.it || null, nat: from.nat != null ? from.nat : m.nat, mv: (x && x.mv && x.mv.length ? x.mv : (s || was).mv || m.mv || []).filter(id => E.mv(id)), lv: c ? c.lv : null };
  }
  /** The same one as it is now: in the game's party, else in its PC, else as your run has it. */
  function nxSixNow(m) {
    const g = m.pid ? GL.party.find(x => x && x.pid === m.pid) : null;
    if (g) return { party: true, it: g.it || null, nat: g.nat, mv: g.mv || [], lv: g.lv };
    const p = m.pid ? (setupPc() || []).find(x => x.pid === m.pid) : null;
    return { party: false, boxNo: p ? p.boxNo : null, it: (p ? p.it : m.it) || null, nat: p && p.full && p.nat != null ? p.nat : m.nat, mv: p && p.full && p.mv ? p.mv : m.mv || [], lv: p && p.full && p.lv ? p.lv : m.lv };
  }
  /** What is not as planned on one: { out, it, nat, lv, capped, mv: [the moves it doesn't know yet], any }. capped: it is at
   *  today's level cap and the plan was made for a higher one, so it isn't the Pokémon the odds were played with yet. */
  function nxSixDiff(goal, now, cap) {
    const d = { out: !now.party, it: (goal.it || null) !== (now.it || null), nat: goal.nat != null && now.nat != null && !ADV.natSame(now.nat, goal.nat),
      lv: goal.lv != null && now.lv < goal.lv, capped: goal.lv != null && now.lv < goal.lv && now.lv >= cap, mv: goal.mv.filter(id => !now.mv.includes(id)) };
    d.any = d.out || d.it || d.nat || d.lv || d.mv.length > 0;
    return d;
  }
  /** Each of the six in the plan's order: [{ m, goal, now, d, lead }]. */
  function nxSixList(res) {
    const by = new Map(S.roster.map(m => [m.key, m])), leads = [].concat(res.lead).map(i => (res.roster[i] || {}).key), cap = capNow();
    return planOrder(res).map(k => by.get(k)).filter(Boolean).map(m => { const goal = nxSixGoal(res, m), now = nxSixNow(m); return { m, goal, now, d: nxSixDiff(goal, now, cap), lead: leads.includes(m.key) }; });
  }
  /** Where the set-up stands: { of, match, ready, busy, can, seen, left: [{ txt, short }] }. "ready" is only ever said of what
   *  was read from the game. This is the one place the six, their line and their button ask. */
  function nxSixState(res, list) {
    const seen = GL.party.some(Boolean), doable = () => { try { return typeof setupCan === 'function' ? setupCan(res) : setupSteps(res).length > 0 || setupNats(res).length > 0 || setupLvlWho(res).length > 0; } catch (e) { return false; } };
    let s;
    if (typeof setupState === 'function') s = setupState(res);
    else {
      list = list || nxSixList(res);
      const left = prepItems(res).filter(x => !x.ok && !x.info).map(x => ({ txt: x.txt, short: x.short || nxPlain(x.txt) })), nm = x => esc(planShort(x.m, res));
      // the checklist names only what the plan changes: something it keeps that the game has lost since (a berry eaten) too
      for (const x of list) {
        if (x.d.out) continue;
        const p = (res.setupBy || {})[x.m.key], add = t => left.push({ txt: t, short: nxPlain(t) });
        if (x.d.it && !(p && (p.it || null) !== (p.itFrom || null))) add(x.goal.it ? `${nm(x)} holds <b>${esc(E.itemName(x.goal.it) || '?')}</b>` : `${nm(x)} holds nothing`);
        if (x.d.nat && !(p && !ADV.natSame(p.nat, p.natFrom))) add(`${nm(x)}: <b>${esc(D.natures[x.goal.nat].n)}</b> nature`);
        const asked = p && p.mv && p.mvFrom && nxMvKey(p.mv) !== nxMvKey(p.mvFrom) ? ((p.teach || []).length ? p.teach.map(t => t.id) : p.mv.filter(id => !p.mvFrom.includes(id))) : [];
        const back = x.d.mv.filter(id => !asked.includes(id)); if (back.length) add(`${nm(x)} needs ${listAnd(back.map(id => `<b>${esc(mvName(id))}</b>`))} back`);
      }
      const front = GL.party.filter(Boolean).map(g => g.pid), leads = list.filter(x => x.lead), at = x => { const i = front.indexOf(x.m.pid); return i >= 0 && i < leads.length; };
      s = { of: list.length, match: seen ? list.filter(x => !x.d.any && (!x.lead || at(x))).length : 0, ready: seen && !left.length, busy: !!(GL.setup || GL.setupLvl), left };
    }
    // the checklist stops at today's cap: one the plan has at a higher level isn't ready until it gets there
    const under = (list || (list = nxSixList(res))).filter(x => x.d.capped && !x.d.out);
    if (under.length) s = Object.assign({}, s, { ready: false, match: Math.min(s.match, list.filter(x => !x.d.any).length), left: s.left.concat(under.map(x => { const t = `<b>${esc(monShort(x.m))}</b> is planned at Lv ${x.goal.lv}, and your level cap is ${capNow()} now`; return { k: x.m.key, wait: true, txt: t, short: nxPlain(t) }; })) });
    return Object.assign({}, s, { seen, can: !s.ready && !s.busy && !GL.battle && (setupInGame() ? doable() : s.left.length > 0) });
  }

  // ---------------- the words ----------------
  const nxCount = (n, t) => `${n} ${t}${n === 1 ? '' : 's'}`;
  /** Everything the screen, its title and its buttons say, for one fight. */
  function nxSixSay() {
    const b = nxSixBoss(); if (!b) return { title: 'My six', none: 'There’s no fight left to plan.' };
    const n = esc(b.n), P = nxPlanOf(b), title = `My six for ${n}`;
    if (!alive().length) return { b, title, none: 'Catch your first Pokémon, and the Coach picks your six from there.' };
    if (P.busy) return { b, title, busy: P.frac, harder: !!(S.planning && S.planning.harder) };
    if (!P.res) { const old = S.plans[P.key]; return { b, title, none: old && !planFits(old) ? `${esc(planMiss(old))}. Plan again without them.` : `The Coach picks your best six for ${n} from your party and box, with their items, natures and moves.`, go: true, again: !!old }; }
    const res = P.res, list = nxSixList(res), st = nxSixState(res, list), stand = planStanding(res), o = oddsNow(res), hold = holdOff(o.pWin), stop = st.busy || st.ready ? null : setupStopped(b.i);
    const todo = !st.can && st.seen && !st.ready && !GL.battle, at = st.busy ? `Setting up${st.seen ? `, ${st.match} of ${st.of}` : ''}` : st.ready ? (st.of === 6 ? 'All six are ready' : `All ${st.of} are ready`) : todo ? `${st.match} of ${st.of} ready, ${st.left.length} to do` : title;
    // (nobody faints is a win too, so over 99% of that needs no second number)
    const odds = stand.cant ? 'The odds don’t hold now' : o.pNoLoss == null ? `You win ${nxOdds(o.pWin)}` : `Nobody faints ${nxClean(res, o.pNoLoss)}${o.pNoLoss >= 0.995 ? '' : `, <i>you</i> win ${nxOdds(o.pWin)}`}`;
    // (v148) how sure the pick is (coach/deeper.js): two words in the title where there's room, the sentence under the cards
    const sure = stand.redo ? '' : sureText(res, b.i), tag = stand.redo || o !== res.odds ? '' : sureShort(res, b.i);
    const rule = bossRule(b.i), bad = rule ? alive().filter(m => breaksRule(rule, m)) : [];
    // each warning short for the title's line, where it's always in view, and whole under the cards; the first one that matters
    const warn = [stand.cant ? ['A TM is missing: plan again', esc(stand.warn)] : hold ? [`Don’t fight yet: you win ${nxOdds(o.pWin)}`, `Don’t fight yet. ${esc(fixFirst(res, b.i))}.`] : null, stand.redo && !stand.cant ? ['Your odds dropped: plan again', esc(stand.warn)] : null,
      bad.length ? ['Gym rule broken: see below', `Gym rule: put ${listAnd(bad.map(m => esc(monShort(m))))} in your PC before you talk to ${n}.`] : null,
      stop ? ['The set-up stopped partway', `The set-up stopped: ${esc(stop.txt)}.`] : null, stand.warn && !stand.redo ? ['Not all as planned: see below', esc(stand.warn)] : null].filter(Boolean);
    return { b, title: at, res, list, st, odds, warn, redo: stand.redo, stop, hold, sure, tag };
  }
  const nxSixTitle = () => { const x = nxSixSay(); return `${x.title}${x.odds ? (x.warn.length ? `<small class="nx-lh-w">${x.warn[0][0]}</small>` : `<small>${x.odds}${x.tag ? `<i class="nx-sure">, ${x.tag}</i>` : ''}</small>`) : ''}`; };
  /** What the title, the boxes and the button don't say yet ('' mostly). */
  function nxSixLine(x) {
    const st = x.st, wait = st.ready || st.busy ? '' : GL.battle ? 'The set-up waits until this battle is over.' : !st.seen ? 'Waiting for your party from the game.' : '';
    return [x.b.dbl ? 'Double battle: your first two lead together.' : '', wait].filter(Boolean).join(' ');
  }
  function nxSixCard(x, res, st, even) {
    const { m, goal, now, d } = x, box = (t, on) => (on ? `<mark>${t}</mark>` : t);
    const tags = [x.lead ? `<em>Lead${even ? ` or ${esc(even)}` : ''}</em>` : '', d.out ? box(now.boxNo ? `Box ${now.boxNo}` : 'In your PC', true) : '', d.lv ? box(`Lv ${goal.lv}`, true) : '',
      !d.any && !st.can && !st.ready && st.seen ? '<em>✓ Ready</em>' : ''].filter(Boolean).join(' ');
    return `<li class="nx-card"><p class="nx-card-n"><b>${esc(planShort(m, res))}</b>${tags ? `<span>${tags}</span>` : ''}</p>
      <p>${box(goal.nat != null && D.natures[goal.nat] ? esc(D.natures[goal.nat].n) : '?', d.nat)}, ${box(goal.it ? esc(E.itemName(goal.it) || '?') : 'no item', d.it)}. </p><p>${goal.mv.map(id => box(esc(mvName(id)), d.mv.includes(id))).join(', ') || 'No moves read yet'}</p></li>`;
  }
  /** A lead the battles couldn't tell from the plan's (planEvenText): its name, or ''. */
  function nxSixEven(res) {
    const o = res.odds, c = o.pWin > 0.01 && o.pNoLoss < 0.99 && (res.close || []).find(y => y.kind === 'lead' && y.lead != null);
    if (!c) return '';
    return listAnd([].concat(c.lead).map(i => { const m = S.roster.find(r => r.key === (res.roster[i] || {}).key); return m ? planShort(m, res) : ''; }).filter(Boolean));
  }
  function nxSixHTML() {
    const x = nxSixSay();
    if (x.busy != null) return `<p class="nx-six-od">${x.harder ? 'Thinking harder' : 'Picking your six'}: <b>${nxPct(x.busy)}</b></p><div class="progress"><span style="width:${Math.round(100 * x.busy)}%"></span></div><p class="nx-six-s">You can close this. The plan goes on while you play.</p>`;
    if (x.none) return `<p class="nx-six-od">${x.none}</p>`;
    const { res, list, st } = x, even = [].concat(res.lead).length === 1 ? nxSixEven(res) : '';
    const tip = typeof tmTipText === 'function' ? tmTipText(res) : '';   // a TM worth fetching (coach/plan.js, once it has one)
    // what the set-up can't do for you, with where each thing comes from; while it can, the boxes say it
    const mine = !st.can && !st.busy && !st.ready && st.seen ? `<p class="nx-six-od">${st.left.every(l => l.gone) ? 'Not as planned:' : 'Left for you:'}</p><ul class="nx-check">${st.left.map(l => `<li><span aria-hidden="true"></span><span>${l.txt}</span></li>`).join('')}</ul>` : '';
    return `<ol class="nx-six">${list.map(c => nxSixCard(c, res, st, c.lead ? even : '')).join('')}</ol>${x.warn.map(([, t]) => `<p class="nx-six-w">${t}</p>`).join('')}${x.warn.length ? `<p class="nx-six-s">${x.odds}.</p>` : ''}${x.sure ? `<p class="nx-six-s" data-sure>${esc(x.sure)}</p>` : ''}${nxSixLine(x) ? `<p class="nx-six-s">${nxSixLine(x)}</p>` : ''}${mine}${tip ? `<p class="nx-six-s">${esc(tip)}</p>` : ''}${overCapNote()}`;
  }
  /** Its buttons, in the panel's bar where the moment's own are. */
  function nxSixActs() {
    const x = nxSixSay(); if (!x.b) return '';
    const off = S.planning ? ' disabled' : '', more = '<button class="btn nx-act" data-nx="open" data-s="sixmore">More</button>', bi = `data-bi="${x.b.i}"`;
    if (x.busy != null) return more;
    if (x.none) return (x.go ? `<button class="btn primary nx-act" data-pc="${x.again ? 'replan' : 'plan'}" ${bi}${off}>${x.again ? 'Plan again' : 'Pick my six'}</button>` : '') + more;
    if (x.redo) return `<button class="btn primary nx-act" data-pc="replan" ${bi}${off}>Plan again</button>${more}`;
    if (x.st.busy) return `<button class="btn nx-act" data-pc="${nxMomentStop({ mode: GL.setup ? 'setup' : 'candy' })}">Stop</button>`;
    // a better team found once you'd begun setting up: yours to take, or to leave and carry on
    if (x.res.better) return deepButtons(x.res, x.b.i, 'nx-act') + (x.st.can ? `<button class="btn nx-act" data-nx="setup" ${bi}>Carry on</button>` : '') + more;
    if (x.st.can) return `<button class="btn primary nx-act" data-nx="setup" ${bi}>${x.stop ? 'Carry on' : `Set up my team, ${nxCount(x.st.left.filter(l => !l.wait).length, 'change')}`}</button>${more}`;
    return `${x.st.ready ? '<button class="btn primary nx-act" data-nx="jump">Done</button>' : ''}${more}`;
  }
  /** Under More: what the long plan had that you may still want. */
  function nxSixMoreHTML() {
    const b = nxSixBoss(); if (!b) return '';
    const P = nxPlanOf(b), res = P.res, bi = `data-bi="${b.i}"`, off = S.planning ? ' disabled' : '', deep = deepChoice(res, b.i), done = S.run.beaten.includes(b.i);
    const row = (attr, t, sub) => `<button class="nx-row" ${attr}><b>${t}</b><span>${sub}</span></button>`;
    const say = res ? [planWhyText(res), planEvenText(res)].filter(Boolean) : [];
    return `<div class="nx-rows">
      ${row('data-nx="open" data-s="foe"', 'Their team', 'Levels, items and moves')}
      ${deep ? row(`data-pc="${deep.pc}" ${bi}${off}`, deep.t, deep.sub) : ''}
      ${res ? row(`data-pc="replan" ${bi}${off}`, 'Plan again', 'If your team has changed') : ''}
      <label class="nx-row"><b>Another fight</b><select id="nx-six-pick">${bossOptions(b.i)}</select></label>
      ${row(`data-nx="six-beaten"${S.example ? ' disabled' : ''}`, done ? 'Mark as not beaten' : 'Mark as beaten', esc(b.n))}
      ${row('data-nx="six-long"', 'Show the long plan', 'Turn by turn, what can go wrong')}
    </div>${say.map(t => `<p class="nx-six-s">${esc(t)}</p>`).join('')}`;
  }
  /** Their six, the same way. */
  function nxFoeHTML() {
    const b = nxSixBoss(); if (!b) return '';
    const own = [b.wx ? `${WX_PILL[b.wx] || b.wx} all battle.` : '', b.dbl ? 'Double battle.' : ''].filter(Boolean).join(' ');
    return `${own ? `<p class="nx-six-od">${esc(own)}</p>` : ''}<ol class="nx-six">${E.bossTeam(b.i, gameTop()).map(t => {
      const mega = SIM.heldForm({ spec: t, item: t.it });
      return `<li class="nx-card"><p class="nx-card-n"><b>${esc((E.sp(t.s) || {}).n || '?')}</b><span><em>Lv ${t.lv}</em></span></p><p>${esc(t.abr ? t.abr.join(' or ') : t.ab || '?')}, ${esc(E.itemName(t.it) || 'no item')}. ${mega ? `Becomes ${esc(E.sp(mega).n)}. ` : ''}</p><p>${t.mv.filter(id => E.mv(id)).map(id => esc(mvName(id))).join(', ')}</p></li>`;
    }).join('')}</ol>`;
  }

  // ---------------- the panel's side of it (panel.js, moment.js) ----------------
  function nxSixDraw(scr) {
    main.innerHTML = NXSIX.html = scr === 'foe' ? nxFoeHTML() : scr === 'sixmore' ? nxSixMoreHTML() : nxSixHTML();
    const pick = document.getElementById('nx-six-pick');
    nxSixFit();
    if (pick) pick.onchange = () => { S.planBoss = +pick.value; S.planPicked = S.planBoss; if (S.battle) S.battle.boss = S.planBoss; nxOpen('fight'); };
  }
  /** A moment's "Full plan" button (signal.js) opens the six, so it says so. */
  const nxSixWord = act => (nxSixOn() ? act.replace('>Full plan</button>', '>My six</button>') : act);
  /** Its name over it (moment.js nxLookHead). */
  const nxSixHead = scr => (scr === 'fight' && nxSixOn() ? nxSixTitle() : scr === 'foe' && nxSixBoss() ? `${esc(nxSixBoss().n)}’s team` : '');
  /** With every paint while it's open: only what changed is drawn again, and never under an open list. */
  function nxSixKeep(q) {
    if (!q.open || !nxSixScreen(q.open) || (document.activeElement && document.activeElement.id === 'nx-six-pick')) return;
    const h = q.open === 'foe' ? NXSIX.html : q.open === 'sixmore' ? nxSixMoreHTML() : nxSixHTML();
    // how far the deeper search is changes every second or so: only its line then, not the cards
    const rest = t => t.replace(/( data-sure>)[^<]*/, '$1');
    if (rest(h) !== rest(NXSIX.html)) nxSixDraw(q.open);
    else if (h !== NXSIX.html) { NXSIX.html = h; const el = main.querySelector('[data-sure]'); if (el) el.textContent = nxSixSay().sure; }
    const lh = NXP.plan.querySelector('.nx-lh'), t = nxLookHead(q);
    if (lh && NXSIX.head !== t) { NXSIX.head = t; lh.innerHTML = t; nxSixFit(); }
  }
  // (Matt, Dec 24: "Fit all six first") all six cards in view without scrolling, however long their moves are: the first
  // step (next.css, data-six) at which the last card ends inside the panel. What is under the cards may scroll
  const NX_SIX_STEPS = 5;
  const nxSixStep = fits => { for (let k = 0; k < NX_SIX_STEPS; k++) if (fits(k)) return k; return NX_SIX_STEPS - 1; };
  function nxSixFit() {
    const el = NXP.plan, ol = el && !el.hidden && el.querySelector('.nx-six'); if (!ol || !el.clientHeight) return;
    // how sure the pick is, in the title only where it takes no second line from the cards (the sentence is under them)
    const tag = el.querySelector('.nx-lh .nx-sure'), line = tag && tag.parentElement;
    if (tag) { tag.hidden = true; const h = line.offsetHeight; tag.hidden = false; tag.hidden = line.offsetHeight > h; }
    const k = nxSixStep(k => { el.dataset.six = k; return ol.getBoundingClientRect().bottom - el.getBoundingClientRect().top + el.scrollTop <= el.clientHeight; });
    el.dataset.six = k;
  }
  /** Sideways the six have the bar's row too: their own title line has the way back, and the bar comes over it only for a
   *  fight, a wild Pokémon, a question or a job with a Stop of its own (nx-bar-idle: none of those). */
  function nxSixMark(sig, q) {
    const h = document.getElementById('play'), on = q.open === 'fight' && nxSixOn(); if (!h) return;
    h.classList.toggle('nx-six-on', on);
    h.classList.toggle('nx-bar-idle', on && !nxMomentUrgent(sig) && (!nxMomentStop(sig) || !!(GL.setup || GL.setupLvl)));
  }
  function nxSixClick(what, b) {
    if (what === 'six') { if (b.dataset.bi) S.planBoss = +b.dataset.bi; nxOpen('fight'); }
    else if (what === 'six-long') { nxSixLong(!NXSIX.long); nxOpen('fight'); }
    else if (what === 'six-beaten') {   // as the long plan's button does
      const i = S.planBoss, group = variantsOf(i), was = S.run.beaten.includes(i);
      S.run.beaten = was ? S.run.beaten.filter(x => !group.includes(x)) : [...new Set(S.run.beaten.concat(group))];
      if (!was) { S.planPicked = null; S.planBoss = nextBoss(); }
      nxOpen('fight'); store.saveRun();
    }
    else return false;
    return true;
  }
  /** The plan step of a fight on What's next: the way here, in place of the long plan. */
  const nxSixStepHTML = bi => `<div class="card"><p class="small" style="margin:0">Who to bring, their items, natures and moves, and the set-up are in one place.</p><div class="row"><button class="btn primary" data-nx="six" data-bi="${bi}">My six for ${esc(D.bosses[bi].n)}</button></div></div>`;
