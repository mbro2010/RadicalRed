/* Nuzlocke Coach UI (4 of 14): drawing the page.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- drawing ----------------
  function paintSoon(now) {
    if (!PLAY) return;
    if (now) { clearTimeout(GL.timer); GL.timer = 0; paintCoach(); return; }
    if (GL.timer) return;
    GL.timer = setTimeout(() => { GL.timer = 0; paintCoach(); }, Math.max(0, 300 - (Date.now() - GL.lastPaint)));
  }
  function paintCoach() {
    if (window.RRNext) { if (D) RRNext.paint(); return; }   // the layout (index.html, app/next/) draws its own panel
    const d = DOCK; if (!d || !D) return;
    GL.lastPaint = Date.now();
    const showSheet = sheetShown();
    let live, sheet = null, next = null, ctx = null;
    try {
      ctx = coachContext();
      live = liveHTML(ctx);
      next = ctx.next || null;
      // in a battle the hand-over button sits right under the card's top line, so it shows without scrolling
      if (next && GL.battle) next = Object.assign({}, next, { lead: pilotHTML() });
      if (showSheet) sheet = `${ctx.sheet ? ctx.sheet() : ''}${followHTML()}`;
    } catch (e) {
      live = `<div class="lc"><div class="lc-strip"><span class="lc-text"><span class="lc-l1">The Coach hit a snag: ${esc(e && e.message || e)}</span></span></div></div>`;
      if (showSheet) sheet = followHTML();
    }
    if (S.planning && !GL.planTick) GL.planTick = setTimeout(() => { GL.planTick = 0; paintSoon(true); }, 700);
    if (live !== GL.html) { d.live.innerHTML = live; GL.html = live; }
    // the next step: a card in the panel's free space while the pad is up in portrait, and over the game when that's on
    const card = next && padMode() && !GL.dock ? nextHTML(next) : '';
    if (card !== GL.nextHtml) {
      d.next.innerHTML = card; d.next.hidden = !card; GL.nextHtml = card;
      // a new step starts at its top line, even if the last one was scrolled
      const big = next ? next.big : '';
      if (big !== GL.nextBig) { d.next.scrollTop = 0; GL.nextBig = big; }
    }
    PLAY.overlay(next && PLAY.inGame ? overHTML(next) : '');
    if (sheet != null && sheet !== GL.sheetHtml) { d.sheet.innerHTML = sheet; GL.sheetHtml = sheet; }
    if (GL.pilot && ctx) { try { pilotStep(ctx); } catch (e) { pilotStop(`The Coach stopped battling for you (${esc(e && e.message || e)}).`); } }
  }
  /** The next step as a card: what to do in big letters, why under it. */
  function nextHTML(n) {
    return `<div class="nx${n.tone ? ' ' + n.tone : ''}">
      <div class="nx-top"><span class="nx-kick">${n.kicker || 'Next step'}</span><button class="nx-over" data-pc="over" aria-pressed="${!!PLAY.overOn}" title="Show the next step on the game screen too">On the game</button></div>
      ${n.lead || ''}
      <button class="nx-main" data-pc="sheet">${n.icon ? `<span class="nx-ico" aria-hidden="true">${n.icon}</span>` : ''}<span class="nx-text"><span class="nx-big">${n.big}</span>${n.small ? `<span class="nx-small">${n.small}</span>` : ''}</span></button>
      ${n.extra || ''}
    </div>`;
  }
  /** The next step over the game screen: one short line. */
  function overHTML(n) { return `<span class="po-kick">${n.kicker || 'Next'}</span> <span class="po-big">${n.big}</span>`; }
  function liveHTML(ctx) {
    const note = !GL.ask && GL.notes[0] && Date.now() - GL.notes[0].at < 12000 ? GL.notes[0] : null;
    const open = sheetShown(), chev = padMode() ? (open ? '▴' : '▾') : open ? '' : '›';
    return `<div class="lc">
      <button class="lc-strip${ctx.tone ? ' ' + ctx.tone : ''}" data-pc="sheet" aria-expanded="${open}">
        <span class="lc-ico" aria-hidden="true">${ctx.icon || ''}</span>
        <span class="lc-text"><span class="lc-l1">${ctx.l1}</span>${ctx.l2 ? `<span class="lc-l2">${ctx.l2}</span>` : ''}</span>
        <span class="lc-chev" aria-hidden="true">${chev}</span>
      </button>
      ${GL.ask ? `<div class="lc-ask"><span>${GL.ask.html}</span><span class="lc-btns">${GL.ask.buttons.map(([v, l, p]) => `<button class="btn small${p ? ' primary' : ''}" data-pc="ask" data-v="${v}">${esc(l)}</button>`).join('')}</span></div>` : ''}
      ${note ? `<div class="lc-note"><span>${note.html}</span>${note.undo ? `<button class="btn small ghost" data-pc="undo" data-id="${note.id}">Undo</button>` : ''}</div>` : ''}
    </div>`;
  }
  /** What the strip says now, and what the sheet shows. */
  function coachContext() {
    const st = GL.st;
    if (!st) return { l1: PLAY && PLAY.inGame ? 'Your Coach follows along once the game is going.' : '🎮 Start your game: the Coach follows along.', l2: 'Where you are and your encounter there, the fight ahead and its plan, the best move in every battle.', sheet: () => overworldSheet(null) };
    if (st.phase === 'title') return { l1: 'Your Coach is ready.', l2: 'Load your game: it follows where you go, who you meet and every battle.' };
    // a move on offer comes first (in a battle it comes once their Pokémon has fainted: nothing else to decide then)
    if (GL.learn && !(GL.setup && !GL.battle) && (!GL.learn.done || Date.now() - GL.learn.doneAt < 8000)) return learnContext(GL.learn);
    if (GL.battle) return GL.battle.kind === 'wild' ? wildContext(GL.battle) : trainerContext(GL.battle);
    if (GL.natureTalk && Date.now() - GL.natureTalk.at < (GL.natureTalk.kind === 'done' ? 10000 : 180000)) return natureTalkContext();
    return overworldContext();
  }
  function overworldContext() {
    const a = GL.area ? D.areas.find(x => x.n === GL.area) : null;
    const cap = capNow(), party = GL.party.filter(Boolean), top = Math.max(0, ...party.map(g => g.lv));
    const here = a ? bossesHere(a.n) : [];
    const fl = partHere(a);   // (v118) the floor you're on, where the area has several with their own wild Pokémon
    let l1 = a ? `${GL.inArea ? '' : 'Near '}<b>${esc(a.n)}</b>${fl ? ' ' + esc(partName(a, fl)) : ''}` : '<b>Exploring</b>';
    const enc = a ? encStatus(a) : '';
    if (enc) l1 += ` · ${enc}`;
    const bits = [];
    const pb = planBoss(), pkey = pb ? planKeyFor(pb.i) : '', pres = pkey ? planNowFor(pkey) : null;
    if (pb && pb.route) bits.push(a && wayIn(a.n).includes(pb) ? `⚔️ <b>${esc(pb.cls)} ${esc(pb.n)}</b> is in your way here` : `Next: <b>${esc(pb.cls)} ${esc(pb.n)}</b> (${esc((pb.areas || [])[0] || '')}, can’t be avoided)`);
    else if (here.length) bits.push(`⚔️ <b>${esc(here[0].n)}</b> is here`);
    else { const nb = D.bosses[nextBoss()]; if (nb) bits.push(`Next: <b>${esc(nb.n)}</b>`); }
    if (S.planning && S.planning.key === pkey) bits.push(`planning ${Math.round(100 * (S.planning.frac || 0))}%`);
    else if (pres && pres.odds) {
      const lead = S.roster.find(r => r.key === planOrder(pres)[0]);
      const O = prepOpen(prepItems(pres)), todo = O.todo.length;
      // (Dec 13) the first thing to set up, named (not just a count)
      const first = O.next ? `next: ${O.next.short || O.next.txt}` : O.short;
      const all = prepItems(pres).filter(x => !x.info).length, st = planStanding(pres);
      bits.push(`${st.cant ? '' : `win ${Math.round(100 * oddsNow(pres).pWin)}%`}${lead ? ` · lead ${esc(monShort(lead))}` : ''}${todo ? ` · ${all - todo} of ${all} done, ${first}` : ' · all set up'}`);
      if (st.redo) bits.push(`<b class="lc-warn">${st.cant ? 'a TM is missing' : 'odds dropped'}: plan again</b>`);
    }
    bits.push(top > cap ? `<b class="lc-warn">over the level cap (${cap})</b>` : `cap ${cap}`);
    const hurt = party.filter(g => g.maxHp > 0 && g.hp > 0 && g.hp / g.maxHp < 0.5);
    if (hurt.length) bits.push(`heal ${esc(gameName(hurt[0]))} (${hurt[0].hp}/${hurt[0].maxHp} HP)`);
    { const v = vialOf(); if (v && v.has && !v.left) bits.push('PokéVial empty: a Pokémon Center refills it'); }   // (v89)
    const last = GL.last && Date.now() - GL.last.at < 9000 ? lastLine(GL.last) : '';
    return { l1: last || l1, l2: bits.join(' · '), icon: party[0] ? icon(party[0].s) : '', sheet: () => overworldSheet(a), next: overworldNext(a, party, pb || here[0] || D.bosses[nextBoss()], pkey, pres) };
  }
  /** The one thing to do next out in the world: heal, your encounter here, then the next fight: each thing its plan
   *  needs set up, one at a time as the plan lists them (each ticks itself off when the game shows it done), then go. */
  function overworldNext(a, party, fight, pkey, pres) {
    const fname = fight ? `${fight.route ? esc(fight.cls) + ' ' : ''}${esc(fight.n)}` : '';
    const at = fight ? ((fight.route ? fight.areas : fight.loc) || [])[0] : null;
    const hurt = party.filter(g => g.maxHp > 0 && g.hp > 0 && (g.hp / g.maxHp < 0.5 || g.status));
    if (hurt.length) {   // (v89) with the PokéVial, heal where you stand; empty, a Center refills it
      const v = vialOf(), how = v && v.has ? (v.left ? `use the PokéVial (skills menu): ${v.left} of ${VIAL_MAX} heals left` : 'your PokéVial is empty: a Pokémon Center heals you and refills it') : 'Pokémon Centers heal for free';
      return { kicker: 'Next step', big: v && v.has && v.left ? 'Heal with the PokéVial' : 'Heal your team', small: `${hurt.slice(0, 3).map(g => `${esc(gameName(g))} ${g.status ? esc(g.status.toUpperCase()) : `${g.hp}/${g.maxHp} HP`}`).join(' · ')} · ${how}`, icon: icon(hurt[0].s) };
    }
    { const cs = codesNext(); if (cs) return cs; }   // (v89) the cheat codes at the start of a run
    if (a && GL.inArea && !a.fo && areaSpecies(a).length && !(S.run.enc || {})[a.n] && encountersOn())
      return { kicker: `${esc(a.n)} · your encounter`, big: 'Find your encounter here', small: 'The first wild Pokémon you meet here is the one that counts: the Coach says whether to catch it.', tone: 'go' };
    if (!fight) return null;
    if (S.planning && S.planning.key === pkey) return { kicker: `Next: ${fname}`, big: `Planning the fight… ${Math.round(100 * (S.planning.frac || 0))}%`, small: 'Your team as it is now, at the level cap.' };
    if (pres && pres.odds) {
      const st = planStanding(pres);
      const items = prepItems(pres).filter(x => !x.info), O = prepOpen(items), todo = O.todo, p = oddsNow(pres).pWin, win = `you win ${Math.round(100 * p)}%`;
      if (st.redo) return { kicker: `${fname}: plan again`, big: st.cant ? 'It teaches a TM you don’t have' : 'Your odds dropped since this plan', tone: 'warn', small: esc(st.warn) };
      if (O.next) return { kicker: `Get ready for ${fname} · ${items.length - todo.length} of ${items.length} done`, big: `Next: ${O.next.txt}`, small: `${st.warn ? esc(st.warn) + ' ' : ''}Set up as the plan says, ${win}.${holdOff(p) ? ' Even then don’t fight yet: ' + esc(fixFirst(pres, fight.i)) + '.' : ''} Each step ticks itself off when your game shows it.` };
      if (holdOff(p)) {
        return { kicker: `${fname}: you win only ${Math.round(100 * p)}%`, big: 'Don’t fight yet', tone: 'warn', small: `${esc(fixFirst(pres, fight.i))}. Then plan again.` };
      }
      const lead = S.roster.find(r => r.key === planOrder(pres)[0]);
      return { kicker: `Ready for ${fname}`, big: `Go fight ${fname}${at ? ` <small>(${esc(at)})</small>` : ''}`, small: `${win}${lead ? ` · lead with ${esc(monShort(lead))}` : ''}${O.short ? ` · ${O.short}` : ''}`, tone: 'go' };
    }
    return { kicker: 'Next fight', big: `${fname}${at ? ` <small>(${esc(at)})</small>` : ''}`, small: 'Open Fights to plan it.' };
  }
  function lastLine(L) {
    const t = L.t ? L.t.b : null;
    const ok = (L.checks || []).filter(c => c.ok).length, n = (L.checks || []).length;
    const ai = n ? ` · their AI did what the Coach expected ${ok} of ${n} turns` : '';
    if (L.kind === 'trainer' && t) return L.result === 'won' ? `🏆 Beat <b>${esc(t.n)}</b>${ai}` : L.result === 'lost' ? `Lost to <b>${esc(t.n)}</b>` : '';
    if (L.kind === 'wild' && L.foeS != null) return L.result === 'caught' ? `🎉 Caught <b>${esc(spName(L.foeS))}</b>` : L.result === 'won' ? `${esc(spName(L.foeS))} fainted` : L.result === 'ran' ? 'Got away safely' : '';
    return '';
  }
  function encStatus(a) {
    if (a.fo || !areaSpecies(a).length) return '';
    const e = (S.run.enc || {})[a.n];
    if (!e && !encountersOn()) return 'encounters start once you have Poké Balls';
    if (!e) return '<span class="lc-good">your encounter here is open</span>';
    if (e.r === 'caught') return `caught ${esc(e.s != null ? spName(e.s) : 'one')} here`;
    if (e.r === 'failed') return `missed${e.s != null ? ' ' + esc(spName(e.s)) : ''} here`;
    return 'skipped here';
  }
  /** Bosses you haven't beaten whose fight is in this area (not the trainers along the way). */
  // (Dec 13) only fights open now: one whose level cap is above yours (a leader's rematch later in the game) waits
  function bossesHere(area) { const cap = capNow(); return D.bosses.filter(b => !b.route && (b.loc || []).includes(area) && !S.run.beaten.includes(b.i) && !(S.run.skipped || []).includes(b.i) && !(b.cap > cap)); }
  function overworldSheet(a) {
    let h = '';
    if (a && areaSpecies(a).length && !a.fo) {
      const e = (S.run.enc || {})[a.n], fl = partHere(a);
      h += `<section class="lc-sec"><h4>${esc(a.n)}${fl ? ' ' + esc(partName(a, fl)) : ''}: your encounter</h4>`;
      const fix = (v, label) => `<button class="btn small ghost" data-pc="enc" data-v="${v}" data-area="${esc(a.n)}">${label}</button>`;
      if (e) h += `<p class="small">${e.r === 'caught' ? `You caught ${esc(e.s != null ? spName(e.s) : 'one')} here.` : e.r === 'failed' ? `You missed ${e.s != null ? esc(spName(e.s)) : 'it'} here.` : 'You skipped this area.'}</p><div class="lc-btns">${fix('undo', 'Undo this encounter')}</div>`;
      else {
        if (!encountersOn()) h += '<p class="small">Your encounters start once Oak gives you Poké Balls: wild Pokémon before that don’t count.</p>';
        let C = null; try { C = catchFor(a); } catch (err) { C = null; }
        if (C) {
          h += `<p class="small">${catchLine(C)}</p>`;
          const o = C.wait || C.pick;
          // (v118) on a floor: its own Pokémon and chances first, then the others with the floors they're on
          if (o && o.ranked && fl && !C.wait) h += `<p class="small">${floorLine(a, fl)}</p>`;
          const rk = o && !C.wait ? onThisFloor(a, o, fl) : o ? o.ranked : null;
          if (rk) h += `<div class="lc-list">${rk.slice(0, 8).map(r => `<span class="lc-mon${r.dupe || r.away ? ' dupe' : ''}">${icon(r.sid)}<span>${esc(spName(r.sid))} <small>${r.fossil ? (r === o.ranked.find(x => !x.dupe) ? 'take this' : 'fossil') : r.away ? (r.away.length ? esc(r.away.join(', ')) : 'other floors') : Math.round(r.pct) + '%'}${r.dupe ? ' · dupe' : ''}</small></span></span>`).join('')}</div>`;
        }
        h += `<div class="lc-btns">${fix('miss', 'I missed it here')}${fix('skip', 'No encounter here')}</div>`;
      }
      h += '</section>';
    }
    const here = a ? bossesHere(a.n) : [], way = a ? wayIn(a.n) : [];
    const nb = D.bosses[nextBoss()];
    // the fights to get ready for: one you picked from the trainers here, a trainer in your way, the boss
    const fights = [], add = b => { if (b && !fights.includes(b)) fights.push(b); };
    const picked = GL.planPick != null ? D.bosses[GL.planPick] : null;
    if (picked && !(picked.route ? (S.run.tr || {})[picked.id] : S.run.beaten.includes(picked.i))) add(picked);
    planTargets().slice(0, 2).forEach(add);
    here.forEach(add);
    if (!fights.length && nb) add(nb);
    for (const b of fights.slice(0, 3)) h += bossBlock(b, here.includes(b) || way.includes(b));
    const lvTop = gameTop();
    const rt = a ? trainersNow(a, capNow()).filter(b => !(S.run.tr || {})[b.id]) : [];
    if (rt.length) h += `<section class="lc-sec"><h4>Trainers here</h4>${rt.slice(0, 12).map(b => `<div class="lc-row"><b>${esc(b.cls)} ${esc(b.n)}${b.way ? ' <small class="lc-warn">can’t be avoided</small>' : ''}</b><span class="lc-team">${E.bossTeam(b.i, lvTop).map(t => `${icon(t.s)}<small>${t.lv}</small>`).join('')}</span><button class="btn small ghost" data-pc="plan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Plan</button></div>`).join('')}</section>`;
    h += vialHTML();
    h += teamHTML();
    return h;
  }
  /** (v89) The PokéVial's count, with − and + for a heal the Coach couldn't tell apart. */
  function vialHTML() {
    const v = vialOf(), btn = (k, label, dis) => `<button class="btn small ghost" data-pc="vial" data-v="${k}"${dis ? ' disabled' : ''}>${label}</button>`;
    if (!v || !v.has) return `<section class="lc-sec"><h4>PokéVial</h4><p class="small">Once you have it (the Viridian City trial), the Coach counts its 6 heals: each heal of your whole party out in the world uses one, and Nurse Joy fills it back up.</p><div class="lc-btns">${btn('have', 'I have the PokéVial')}</div></section>`;
    return `<section class="lc-sec"><h4>PokéVial: ${v.left} of ${VIAL_MAX} heals left</h4><p class="small">${v.left ? 'Use it from the skills menu.' : 'Empty: a Pokémon Center heals you and refills it.'} If the count is off (it can’t tell a one-Pokémon heal from a potion), set it here.</p><div class="lc-btns">${btn('-1', 'One less', !v.left)}${btn('+1', 'One more', v.left >= VIAL_MAX)}${btn('none', 'I don’t have it')}</div></section>`;
  }
  /** A boss: their team at your level, and the plan's odds once you've made it (it runs here, in the background). */
  function bossBlock(b, here) {
    const team = E.bossTeam(b.i, gameTop());
    const key = planKeyFor(b.i), res = key ? planNowFor(key) : null;
    let plan;
    if (S.planning && S.planning.key === key) plan = `<p class="small">${S.planning.harder ? 'Thinking harder' : 'Planning'} for your team as it is now… ${Math.round(100 * (S.planning.frac || 0))}%</p>`;
    else if (res && res.odds) {
      const order = planOrder(res).map(k => S.roster.find(r => r.key === k)).filter(Boolean);
      const items = prepItems(res), todo = items.filter(x => !x.ok && !x.info).length;
      const st = planStanding(res);
      plan = `${st.warn ? `<p class="small lc-warn">⚠️ ${esc(st.warn)}</p>` : st.note ? `<p class="small muted">${esc(st.note)}</p>` : ''}<p class="small"><b>The plan:</b> ${st.cant ? '' : `you win ${Math.round(100 * res.odds.pWin)}% (${isEstimate(res) ? 'about ' : ''}${Math.round(100 * cleanSeen(res, res.odds.pNoLoss))}% with nobody fainting${isEstimate(res) ? ', an estimate' : ''}). `}Lead with <b>${esc(order[0] ? monShort(order[0]) : '?')}</b>${order.length > 1 ? `, then ${esc(order.slice(1).map(monShort).join(', '))}` : ''}.</p>
${lowOdds(res)}
${(t => t ? `<p class="small muted">${esc(t)}</p>` : '')(planWhyText(res))}${(t => t ? `<p class="small"><b>${esc(t)}</b></p>` : '')(sureText(res, b.i))}${(t => t ? `<p class="small muted">${esc(t)}</p>` : '')(planEvenText(res))}
        <div class="lbl">${todo ? `Get ready: ${items.filter(x => !x.info).length - todo} of ${items.filter(x => !x.info).length} done (each one ticks itself off when your game shows it done)` : 'You’re set up for this plan'}</div>
        <ul class="lc-prep">${items.map(x => `<li class="${x.info ? 'info' : x.ok ? 'ok' : ''}"><span aria-hidden="true">${x.info ? 'ℹ️' : x.ok ? '✅' : '⬜'}</span><span>${x.txt}</span></li>`).join('')}</ul>
        <div class="lc-btns"><button class="btn small" data-pc="replan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Plan again</button>${deepButtons(res, b.i, 'small')}<button class="btn small ghost" data-pc="fullplan" data-bi="${b.i}">The whole plan</button></div>`;
    } else if (!alive().length) plan = '';
    else if (following()) plan = `<p class="small">Ready to plan for ${esc(b.n)}?</p><button class="btn small" data-pc="plan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Plan it</button>`;
    else plan = `<p class="small">No plan yet for your team as it is now.</p><button class="btn small" data-pc="plan" data-bi="${b.i}"${S.planning ? ' disabled' : ''}>Make the plan</button>`;
    // (v108) the tower Marowak: not a trainer's line of sight but the battle at the top; (v116) with the basic AI (b.ai 1)
    const why = b.scripted ? `<p class="small muted">The battle at the top of the tower: no running, no Poké Balls, and it starts with +1 in every stat.${b.ai === 1 ? ' It battles with the basic AI: on about half its turns it goes for a knockout or its strongest move, on the rest any move.' : ' It battles with the smart AI.'}</p>`
      : b.route ? `<p class="small muted">${b.way ? 'Their line of sight covers every way through, so you’ll have to fight them.' : 'A trainer here.'}${b.ai & 4 ? ' They battle with the smart AI.' : ''}</p>` : '';
    return `<section class="lc-sec"><h4>${here ? '⚔️ ' : 'Next: '}${esc(b.cls)} ${esc(b.n)}${b.with ? ' and ' + esc(b.with) : ''}${b.dbl ? ' (double battle)' : ''}${b.route && !here ? ` <small>${esc((b.areas || [])[0] || '')}</small>` : ''}</h4>
      <div class="lc-team">${team.map(t => `<span>${icon(t.s)}<small>${esc(spName(t.s))} ${t.lv}</small></span>`).join('')}</div>${why}${plan}</section>`;
  }
  /** When the plan loses more often than not: what beats you most, and what to do before walking in. */
  /** What knocks your team out most often in the plan's played-out battles ("Rollout", say), or null. */
  function topLoss(res) {
    const by = new Map();
    for (const [k, n] of Object.entries((res.odds && res.odds.causes) || {})) { const c = k.replace(/^[^:]*: /, '').replace(/ \(critical hit\)$/, ''); by.set(c, (by.get(c) || 0) + n); }
    const top = [...by].sort((a, b) => b[1] - a[1])[0];
    return top || null;
  }
  function lowOdds(res) {
    if (!res.odds) return '';
    const w = oddsNow(res).pWin; if (!holdOff(w)) return '';
    return `<p class="small lc-warn">⚠️ <b>Don’t fight yet</b>: you win ${Math.round(100 * w)}%. ${esc(fixFirst(res, planBossOf(res)))}. Then plan again.</p>`;
  }
  /** Your highest level in the game's party: trainers' levels follow it (planTop when the game hasn't said yet; the level
   *  cap with no team at all). */
  function gameTop() { const l = GL.party.filter(Boolean).map(g => g.lv); return l.length ? Math.max(...l) : alive().length ? planTop() : capNow(); }
  function planKeyFor(bi) { const keep = S.planBoss; S.planBoss = bi; try { return planKey(); } finally { S.planBoss = keep; } }
  function planNowFor(key) { try { return planNow(key); } catch (e) { return null; } }
  function teamHTML() {
    const party = GL.party.filter(Boolean);
    if (!party.length) return '';
    const cap = capNow();
    return `<section class="lc-sec"><h4>Your team</h4>${party.map(g => {
      const t = natureTip(g), nat = D.natures[g.nat] ? D.natures[g.nat].n : '?';
      const nl = t === undefined ? `${esc(nat)}` : t ? `${esc(nat)} · <b>${esc(D.natures[t.nat].n)}</b> would do better against ${esc(bossNames(t.bosses))}` : `${esc(nat)}: the best nature for its next fights`;
      return `<div class="lc-row">${icon(g.s)}<span class="lc-nm">${esc(gameName(g))} <small>Lv ${g.lv}${g.lv > cap ? ' · over the cap' : ''}${g.status ? ' · ' + esc(g.status.toUpperCase()) : ''}</small><small class="lc-mv">${nl}</small></span>${hpBar(hpPctOf(g.hp, g.maxHp))}<small class="lc-hp">${g.hp}/${g.maxHp}</small></div>`;
    }).join('')}<p class="small muted">Natures come from the stats your game shows; changing one is free at the Nature Change in Pokémon Centers.</p></section>`;
  }
  function followHTML() {
    const on = followPref();
    const now = !on ? 'off' : GL.decided === 'follow' ? (store.ready ? 'logging this game into your run' : 'waiting for your saved run to load') : GL.decided === 'no' ? 'only advising (not logging this game)' : GL.decided === 'asking' ? 'waiting for your answer above' : 'waiting for your team to show up';
    const list = GL.notes.slice(0, 6).map(n => `<li><span>${n.html}${n.more ? `<br><small>${n.more.join('<br>')}</small>` : ''}</span>${n.undo ? `<button class="btn small ghost" data-pc="undo" data-id="${n.id}">Undo</button>` : ''}</li>`).join('');
    return `<section class="lc-sec"><h4>Following your game</h4>
      <label class="lc-check small"><input type="checkbox" data-pc="follow"${on ? ' checked' : ''}> Log what happens into your run: team, encounters, faints, wins and badges</label>
      <p class="small muted">Now: ${now}.</p>${list ? `<ul class="lc-log">${list}</ul>` : ''}</section>`;
  }
  function wildContext(B) {
    const foe = GL.enemy[0];
    if (!foe) return { l1: 'A wild Pokémon…', l2: '' };
    const call = encounterCall(B.area, foe.s, B.shiny, B.encOn, B.foePid);
    const name = `Wild <b>${esc(spName(foe.s))}</b> Lv ${foe.lv}`;
    // knocked out: the battle still runs on (experience, level-ups, new moves) but there's nothing to catch
    if (foe.maxHp > 0 && foe.hp === 0) return { l1: `${name} · fainted`, l2: call.kind === 'first' || call.kind === 'shiny' ? 'That was your encounter here.' : '', icon: icon(foe.s), sheet: () => battleSheet(B),
      next: { kicker: `Wild ${esc(spName(foe.s))}`, big: 'It fainted', small: call.kind === 'first' || call.kind === 'shiny' ? 'That was your encounter here.' : 'Not your encounter here: nothing lost.', icon: icon(foe.s) } };
    const verdict = call.kind === 'first' ? '<span class="lc-good">your encounter here: catch it!</span>'
      : call.kind === 'shiny' ? '<span class="lc-good">shiny! Catch it (shiny clause)</span>'
      : call.kind === 'dupe' ? 'a dupe: you can skip it'
      : call.kind === 'noballs' ? 'no Poké Balls yet: it doesn’t count'
      : call.kind === 'done' ? `not your encounter (${call.e.r === 'caught' ? 'you caught ' + esc(call.e.s != null ? spName(call.e.s) : 'one') : call.e.r === 'failed' ? 'you missed it' : 'you skipped'} here)` : '';
    const adv = B.adv;
    let l2 = '';
    if ((call.kind === 'first' || call.kind === 'shiny') && adv && adv.catchMoves) {
      const hit = adv.catchMoves.filter(x => !x.status && !x.none), safe = hit.filter(x => x.safe), risky = hit.filter(x => !x.safe);
      l2 = safe.length ? [`safe: ${safe.map(x => `${esc(x.name)} ${x.lo}–${x.hi}%`).join(', ')}`, risky.length ? `careful: ${risky.slice(0, 2).map(x => `${esc(x.name)} KOs ${fmtPct(x.pKO)}`).join(', ')}` : ''].filter(Boolean).join(' · ')
        : hit.length ? `no safe attack left (${risky.slice(0, 2).map(x => `${esc(x.name)} KOs ${fmtPct(x.pKO)}`).join(', ')}): throw a ball` : '';
    } else if (call.kind === 'noballs') l2 = 'Your encounters start once Oak gives you Poké Balls. Run, or knock it out for experience.';
    else if (call.kind === 'dupe' || call.kind === 'done') l2 = 'Run, or knock it out for experience.';
    const down = sendInPick(B);
    const next = down ? { kicker: `Wild ${esc(spName(foe.s))} Lv ${foe.lv}`, big: `Send in <b>${esc(down.name)}</b>`, small: 'The Coach’s pick against it.', icon: icon(down.s), sendIn: down } : wildNext(B, call, foe);
    return { l1: `${name} · ${verdict}`, l2, icon: icon(foe.s), tone: call.kind === 'first' || call.kind === 'shiny' ? 'go' : '', sheet: () => battleSheet(B), next };
  }
  /** A wild Pokémon's next step: catch it (weaken it first with a move that can't knock it out), or run. */
  function wildNext(B, call, foe) {
    const k = `Wild ${esc(spName(foe.s))} Lv ${foe.lv}`, ic = icon(foe.s);
    if (call.kind === 'first' || call.kind === 'shiny') {
      const adv = B.adv, hit = adv && adv.catchMoves ? adv.catchMoves.filter(x => !x.status && !x.none) : [];
      const pct = foe.maxHp > 0 ? Math.round(100 * foe.hp / foe.maxHp) : 100, safe = hit.filter(x => x.safe).sort((x, y) => y.hi - x.hi);
      const weaken = pct > 50 && safe.length ? safe[0] : null;
      return { kicker: `${k} · ${call.kind === 'shiny' ? 'shiny!' : 'your encounter'}`, big: weaken ? `Weaken it: <b>${esc(weaken.name)}</b>` : 'Throw a Poké Ball', tone: 'go', icon: ic,
        small: weaken ? `${weaken.lo}–${weaken.hi}% a hit, never a knockout · then throw a ball` : `It has ${pct}% HP${hit.length && !safe.length ? ' and every attack could knock it out' : ''}: catch it now`,
        act: weaken ? { kind: 'move', id: weaken.id, label: `Use ${weaken.name}` } : { kind: 'you', why: 'Time to throw a Poké Ball: that one’s yours (the Coach doesn’t open the bag yet).' } };
    }
    const run = { kind: 'run', label: 'Run' };
    if (call.kind === 'noballs') return { kicker: k, big: 'Run', small: 'It doesn’t count: your encounters start once you have Poké Balls.', icon: ic, act: run };
    if (call.kind === 'dupe') return { kicker: k, big: 'Run', small: 'A dupe: it doesn’t count, so you can skip it (or knock it out for experience).', icon: ic, act: run };
    if (call.kind === 'done') return { kicker: k, big: 'Run', small: 'Not your encounter here: you’ve had yours (or knock it out for experience).', icon: ic, act: run };
    return { kicker: k, big: 'Run, or knock it out for experience', small: '', icon: ic, act: run };
  }
  function trainerContext(B) {
    const t = B.t ? B.t.b : null;
    const who = t ? `<b>${esc(t.n)}</b>` : B.scripted ? `<b>${esc(B.scripted)}</b>` : 'a trainer';
    const adv = B.adv;
    const vs = `vs ${who}${B.turn ? ` · turn ${B.turn}` : ''}`;
    let l1 = vs, l2 = '';
    if (adv && adv.err) l2 = 'The Coach couldn’t read this turn.';
    else if (adv && adv.recs && !dblRecs(B)) l2 = 'Thinking through this turn…';
    else if (adv && adv.recs) { l1 = `→ ${dblRecs(B).map(x => `${esc(x.who)}: <b>${esc(x.label)}</b>`).join(' · ')} · ${vs}`; if (adv.preds && adv.preds.length) l2 = predsLine(adv); }
    else if (adv && adv.opts && adv.opts[0] && !turnPick(B)) l2 = 'Thinking through this turn…';
    else if (adv && adv.opts && adv.opts[0]) {
      const pick = turnPick(B);
      l1 = `→ <b>${esc(pick.label.replace(/^Use /, ''))}</b> · ${vs}`;
      if (pick.type === 'switch') l2 = switchWhy(adv, pick);
      const pred = adv.predName ? `They’ll likely use <b>${esc(adv.predName)}</b>${adv.predAlts.length ? ` (or ${adv.predAlts.map(x => `${esc(x.name)} ${Math.round(100 * x.p)}%`).join(', ')})` : adv.predMaybe ? ` (maybe ${esc(adv.predMaybe)}${adv.predSeen ? ': it used it earlier' : ''})` : ''}`
        : adv.predSwitch ? `They’ll likely switch to <b>${esc(adv.predSwitch)}</b>` : '';
      if (pred) l2 += `${l2 ? ' · ' : ''}${pred}`;
      const d = pick.dmg;
      if (d && !d.status) l2 += `${l2 ? ' · ' : ''}${d.none ? `${esc(d.name)} has no effect` : `${esc(d.name)} does ${d.lo}–${d.hi}%${d.pKO >= 0.995 ? ', a KO' : d.pKO > 0.005 ? `, KO ${fmtPct(d.pKO)}` : ''}`}`;
      // (Dec 13) what to know about the pick: it locks you in, drops Sp. Atk, who to send in after U-turn, a sacrifice
      if (pick.note) l2 = `⚠ ${esc(pick.note)}${l2 ? ' · ' + l2 : ''}`;
      if (adv.locked) l2 = `🔒 ${lockedLine(adv)}${l2 ? ' · ' + l2 : ''}`;
      const hard = hardTurnLine(B, pick);   // (v95) asleep and staying in, or a lost position
      if (hard) l2 = `⚠ ${esc(hard)}${l2 ? ' · ' + l2 : ''}`;
      const more = checkSoFar(B);   // (v99) the pick is the check's leader so far
      if (more) l2 += `${l2 ? ' · ' : ''}${more}`;
    } else if (!B.prompt) l2 = B.mode && B.mode !== modeNow() ? `This team is the ${B.mode === 'normal' ? 'Normal' : 'Hardcore'} mode one; your Coach is set to ${modeNow() === 'normal' ? 'Normal' : 'Hardcore'}.` : 'Advice comes when you pick your move.';
    const fi = LIVE.enemyAt(GL.enemy, ((GL.st && GL.st.idx) || [])[1] || 0), foe = GL.enemy[fi] || GL.enemy[0];
    let next;
    const kick = `vs ${who}${B.turn ? ` · turn ${B.turn}` : ''}`, down = sendInPick(B);
    if (down) next = { kicker: kick, big: `Send in <b>${esc(down.name)}</b>`, small: foe ? (down.doomed ? `⚠ None of yours can take a hit from ${esc(spName(foe.s))} and hit first: this is the one you lose least with.` : `${down.why && down.why !== 'faint' ? `After ${esc(down.why)}: t` : 'T'}he Coach’s pick against ${esc(spName(foe.s))}.`) : '', tone: 'fight', icon: icon(down.s), sendIn: down };
    else if (adv && adv.recs && !dblRecs(B)) next = { kicker: kick, big: 'Thinking through this turn…', small: 'The Coach plays the battle out from here before it picks.', tone: 'fight', icon: foe ? icon(foe.s) : '' };
    else if (adv && adv.recs) next = { kicker: kick, big: dblRecs(B).map(x => `${esc(x.who)}: <b>${esc(x.label)}</b>`).join('<br>'), small: [adv.partnerOut ? `${esc(adv.partnerOut.join(' and '))} is your partner’s: its trainer picks its moves.` : '', adv.preds && adv.preds.length ? predsLine(adv) : '', esc(dblCheckLine(B))].filter(Boolean).join(' · '), tone: 'fight',
      act: { kind: 'you', why: 'Double battles are yours to play for now: the Coach shows its picks for both of yours.' } };
    else if (adv && adv.opts && adv.opts[0] && !turnPick(B)) next = { kicker: kick, big: 'Thinking through this turn…', small: 'The Coach plays the battle out from here before it picks.', tone: 'fight', icon: foe ? icon(foe.s) : '' };
    else if (adv && adv.opts && adv.opts[0]) {
      const pick = turnPick(B), sw = pick.type === 'switch' && pick.to != null ? GL.party.filter(Boolean)[pick.to] : null;
      next = { kicker: kick, big: esc(pick.label) + (pick.then ? `, then send in <b>${esc(pick.then)}</b>` : ''), small: l2, tone: 'fight', icon: sw ? icon(sw.s) : foe ? icon(foe.s) : '',
        act: pick.type === 'switch' ? (sw ? { kind: 'switch', pid: sw.pid, label: pick.label } : null)
          : pick.z ? { kind: 'you', why: 'The Coach’s pick here is a Z-Move: use it yourself (the Coach doesn’t press for Z-Moves yet).' }
          : { kind: 'move', id: pick.id, label: pick.label } };
    }
    else next = { kicker: kick, big: adv && adv.err ? 'The Coach couldn’t read this turn' : 'Your move comes when you pick it', small: l2, tone: 'fight', icon: foe ? icon(foe.s) : '' };
    return { l1, l2, icon: foe ? icon(foe.s) : '', tone: 'fight', sheet: () => battleSheet(B), next };
  }
  /** (v96) Their likely moves in a double battle, one for each of theirs. */
  function predsLine(adv) {
    return 'They’ll likely use ' + adv.preds.map(p => p.name ? `<b>${esc(p.name)}</b> (${esc(p.mon)})` : `a switch to <b>${esc(p.sw)}</b> (${esc(p.mon)})`).join(' and ');
  }
  /** (Dec 13) Yours is locked into a move: Thrash, Outrage, Petal Dance (then confused), Rollout, Uproar, Bide. */
  function lockedLine(adv) {
    const L = adv.locked, nm = esc((adv.me && adv.me.name) || 'Yours');
    if (L.kind === 'charging') return `${nm} is charging ${esc(L.move)}: it goes off this turn`;
    return `${nm} is locked into ${esc(L.move)}${L.rampage ? ' and gets confused when it ends' : ''}: no switching or other moves until then`;
  }
  /** Why the Coach says switch: the one you have out is asleep or about to be, or staying in could cost it. */
  function switchWhy(adv, pick) {
    const me = adv.me || {}, nm = esc(me.name || 'yours');
    const bits = [];
    if (me.asleep > 0) bits.push(`${nm} is asleep (${me.asleep} more turn${me.asleep === 1 ? '' : 's'})`);
    else if (me.drowsy) bits.push(`${nm} falls asleep at the end of this turn (Yawn): switching out stops it`);
    if (adv.stay && adv.stay.risk >= 0.02) bits.push(`staying in, ${nm} could faint (${fmtPct(adv.stay.risk)})`);
    if (pick.entryPct >= 1) bits.push(`${esc(pick.label.replace(/^Switch to /, ''))} takes about ${Math.round(pick.entryPct)}% coming in`);
    return bits.join(' · ');
  }
  function battleSheet(B) {
    const adv = B.adv;
    let h = pilotHTML('lc-sec');
    if (adv && adv.opts) {
      const pick = turnPick(B);
      h += `<section class="lc-sec"><h4>Turn ${B.turn}: your options</h4>${adv.opts.map((o, k) => {
        const d = o.dmg, best = pick ? o.key === pick.key : false;
        return `<div class="lc-opt${best ? ' best' : ''}"><b>${esc(o.label)}</b> ${riskBadge(o.risk)}${d && !d.status ? `<small> ${d.none ? 'no effect' : `${d.lo}–${d.hi}% of its HP${d.pKO > 0.005 ? ` · KO ${fmtPct(d.pKO)}` : d.hits ? ` · about ${d.hits} hits` : ''}`}</small>` : d && d.status ? '<small> no damage</small>' : ''}${o.note ? `<small> · ⚠ ${esc(o.note)}</small>` : ''}</div>`;
      }).join('')}`;
      const j = B.check;
      if (j && j.sig === adv.sig) {
        if (j.state === 'running') h += `<p class="small muted">🎲 Playing the battle out from here… ${Math.round(100 * j.frac)}%${j.lead && j.lead.list && j.lead.list.length ? `. So far: ${j.lead.list.slice(0, 3).map(x => `${esc(x.label.replace(/^Use /, ''))} wins ${fmtPct(x.pWin)}`).join(' · ')}` : ''}</p>`;
        else if (j.state === 'done' && j.res && j.res.list && j.res.list.length) h += `<p class="small">🎲 Played out ${j.res.list[0].n} times from here: ${j.res.list.slice(0, 3).map(x => `${esc(x.label.replace(/^Use /, ''))} wins ${fmtPct(x.pWin)}`).join(' · ')}.${pick && pick.key !== adv.opts[0].key ? ' The pick is the one that wins more.' : ''}</p>`;
      }
      if (adv.threat) h += `<p class="small">Their likely move: ${adv.threat}</p>`;
      h += '</section>';
    } else if (adv && adv.recs) {
      const recs = dblRecs(B);
      h += `<section class="lc-sec"><h4>Turn ${B.turn}</h4>${recs ? recs.map(x => `<div class="lc-opt best"><b>${esc(x.who)}: ${esc(x.label)}</b></div>`).join('') : '<p class="small muted">Thinking through this turn…</p>'}<p class="small muted">${esc(dblCheckLine(B))}</p>${adv.preds && adv.preds.length ? `<p class="small">${predsLine(adv)}</p>` : ''}</section>`;
    }
    if (B.kind === 'wild' && adv && adv.catchMoves) h += `<section class="lc-sec"><h4>Your moves against it</h4>${adv.catchMoves.map(x => x.status ? `<div class="lc-opt"><b>${esc(x.name)}</b> <small>no damage</small></div>` : x.none ? `<div class="lc-opt"><b>${esc(x.name)}</b> <small>no effect</small></div>` : `<div class="lc-opt"><b>${esc(x.name)}</b> <small>${x.lo}–${x.hi}% of its HP · ${x.safe ? 'can’t knock it out' : `knocks it out ${fmtPct(x.pKO)}`}</small></div>`).join('')}</section>`;
    if (GL.enemy.length) h += `<section class="lc-sec"><h4>${B.kind === 'wild' ? 'The wild Pokémon' : B.scripted ? 'It can’t be run from or caught' : 'Their team'}</h4>${GL.enemy.map(g => `<div class="lc-row">${icon(g.s)}<span class="lc-nm">${esc(spName(g.s))} <small>Lv ${g.lv}${g.it ? ' · ' + esc(E.itemName(g.it) || '') : ''}${g.ab ? ' · ' + esc(g.ab) : ''}</small><small class="lc-mv">${g.mv.map(id => esc(mvName(id))).join(' · ')}</small></span>${hpBar(hpPctOf(g.hp, g.maxHp))}</div>`).join('')}</section>`;
    if (B.lines.length) h += `<section class="lc-sec"><h4>Battle log</h4><ol class="lc-lines">${B.lines.slice(-12).map(l => `<li>${esc(l)}</li>`).join('')}</ol></section>`;
    if (B.checks.length) { const ok = B.checks.filter(c => c.ok).length; h += `<p class="small muted">Their AI did what the Coach expected ${ok} of ${B.checks.length} time${B.checks.length === 1 ? '' : 's'}.</p>`; }
    return h;
  }
  async function onCoachClick(e) {
    const b = e.target.closest('[data-pc]'); if (!b || b.tagName === 'INPUT') return;
    const what = b.dataset.pc;
    if (what === 'over') { PLAY.setOver(!PLAY.overOn); GL.nextHtml = null; paintSoon(true); return; }
    if (what === 'pilot') { pilotStart(); return; }
    if (what === 'candy') { candyStart(Number(b.dataset.pid), false); return; }
    if (what === 'candy-no') { GL.candyOffer = null; paintSoon(true); return; }
    if (what === 'candy-stop') { candyStop(); return; }
    if (what === 'setup-stop') { setupStop(); return; }
    if (what === 'pilot-stop') { if (typeof cpKeys === 'function') cpKeys(); pilotStop('Stopped: the controls are yours.'); return; }
    if (what === 'sheet') {   // the strip: the Coach's tab (in portrait, again: back to the pad)
      if (padMode() && GL.dock && S.screen === 'coach') { GL.dock = false; paintTabs(); paintSoon(true); }
      else go('coach');
      return;
    }
    if (what === 'tab') {
      const k = b.dataset.tab;
      if (k === 'pad' || (padMode() && GL.dock && tabOf(S.screen) === k && S.screen === k)) { GL.dock = false; paintTabs(); paintSoon(true); return; }
      go(k);
      return;
    }
    if (what === 'undo') { await undoNote(b.dataset.id); renderStatus(); return; }
    if (what === 'codes') { codesClick(b.dataset.v); return; }   // (v89)
    if (what === 'vial') {   // (v89)
      const k = b.dataset.v, v = vialOf();
      if (k === 'have') vialSet({ has: true, left: VIAL_MAX });
      else if (k === 'none') vialSet({ has: false, left: VIAL_MAX });
      else if (v) vialSet({ left: v.left + (k === '+1' ? 1 : -1) });
      GL.nextHtml = null; paintSoon(true); return;
    }
    if (what === 'plan' || what === 'replan' || what === 'harder') {
      if (S.planning) return;
      const keep = S.planBoss, tb = D.bosses[+b.dataset.bi];
      if (tb && tb.route) tb.cap = capNow();
      GL.planPick = +b.dataset.bi;
      S.planBoss = +b.dataset.bi;
      lockPlan(+b.dataset.bi);   // (v93) this is the fight the cards and the Nature Change stay on until it's done
      const key = planKey();
      // (v106) Plan again keeps the plan when nothing it was worked out from has changed, else races it against the new
      // pick (planAgain). (v103) Think harder: planned again with the longer search (two to three times as long)
      Promise.resolve(what === 'plan' ? runPlan(key, true) : planAgain(key, 'card', what === 'harder', true)).then(() => paintSoon(true));
      S.planBoss = keep;   // runPlan read it before its first wait
      paintSoon(true);
      return;
    }
    if (what === 'deepstop') { deepStop('you'); paintSoon(true); return; }   // (v147)
    if (what === 'better') { deepTake(+b.dataset.bi); return; }
    if (what === 'fullplan') { S.planBoss = +b.dataset.bi; go('fight'); return; }
    if (what === 'enc') {   // set an area's encounter by hand when the Coach got it wrong
      const area = b.dataset.area, prev = (S.run.enc || {})[area] || null, v = b.dataset.v;
      setEnc(area, v === 'undo' ? null : v === 'skip' ? { r: 'skipped', at: Date.now() } : { r: 'failed', at: Date.now() });
      if (v === 'undo') S.run.encKeep = (S.run.encKeep || []).filter(x => x !== area);
      addNote(v === 'undo' ? `Your encounter on ${esc(area)} is open again.` : v === 'skip' ? `No encounter on ${esc(area)}.` : `Missed your encounter on ${esc(area)}.`, () => setEnc(area, prev));
      paintSoon(true);
      return;
    }
    if (what === 'ask') {
      const v = b.dataset.v, ask = GL.ask; GL.ask = null;
      if (ask && ask.kind === 'match') {
        if (v === 'follow') { GL.decided = 'follow'; syncTeam(); syncBadges(); }
        else if (v === 'newrun') { GL.decided = null; startNewRun(); }
        else { GL.decided = 'no'; for (const g of GL.party) if (g) GL.noFollow.add(g.pid); }
      } else if (ask && ask.kind === 'lost' && v === 'endrun') startNewRun();
      else if (ask && ask.kind === 'gone') {
        const rs = S.roster.filter(r => ask.keys.includes(r.key));
        if (v === 'remove') dropGone(rs);
        else { S.run.goneKeep = [...new Set((S.run.goneKeep || []).concat(rs.map(r => r.pid)))]; store.saveRun(); }
      }
      else if (ask && ask.kind === 'older') olderAnswer(ask, v);   // (v158) coach/older.js
      else if (ask && ask.kind === 'lvlall') lvlAnswer(ask, v);   // (v79) "Level up Pokémon?" (coach/candy.js)
      else if (ask && ask.kind === 'mode' && v === 'mode') { S.run.mode = ask.to; store.saveRun(); render(); addNote(`The Coach is on ${ask.to === 'normal' ? 'Normal + Minimal Grinding' : 'Hardcore'} now, like your game.`, null); }
      paintSoon(true);
    }
  }
  function onCoachChange(e) {
    const t = e.target.closest('[data-pc="follow"]'); if (!t) return;
    setFollowPref(t.checked);
    if (t.checked) { if (GL.decided === 'no') { GL.decided = null; GL.noFollow.clear(); } syncTeam(); syncBadges(); }
    paintSoon(true);
  }
  const SCREENS = { coach: 'The Coach', run: 'Your run', team: 'Pokémon', areas: 'All areas', fight: 'Plan any fight', more: 'More', side: 'Side quests & services', check: 'Quick check', runs: 'Past runs & starters' };
  function go(screen) {
    if (screen === 'newrun') { toggleMenu(false); startNewRun(); return; }
    if (screen === 'play') screen = 'coach';
    S.screen = SCREENS[screen] ? screen : 'coach';
    GL.dock = true;   // in portrait the screen takes the pad's place (🎮 brings it back)
    toggleMenu(false);
    render();
    main.classList.remove('screen-in'); void main.offsetWidth; main.classList.add('screen-in');
    toScreenTop();
  }
  /** The top of the screen just opened: the panel's own scroll with a game up, else the page's (the tabs in sight). */
  function toScreenTop() {
    if (!DOCK) { window.scrollTo(0, 0); return; }
    if (PLAY && PLAY.inGame) { DOCK.body.scrollTop = 0; window.scrollTo(0, 0); return; }
    const r = DOCK.tabs.getBoundingClientRect();
    if (r.top < 0 || r.top > innerHeight - 80) window.scrollBy(0, r.top - 90);
  }
  function toggleMenu(open) {
    const menu = $('#menu'), btn = $('#menu-btn'); if (!menu || !btn) return;
    const on = open == null ? menu.hidden : open;
    menu.hidden = !on; btn.setAttribute('aria-expanded', on ? 'true' : 'false');
    const ver = $('#menu-ver'); if (on && ver && PLAY) ver.textContent = PLAY.versionLine;
  }
  document.addEventListener('click', e => {
    const g = e.target.closest('[data-go]');
    if (g) { e.preventDefault(); go(g.dataset.go); return; }
    if (e.target.closest('#menu-btn')) { toggleMenu(); return; }
    if (!e.target.closest('#menu')) toggleMenu(false);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleMenu(false); });

  function render() {
    if (!D) return;
    syncMode();
    stopStages();
    renderStatus();
    if (!SCREENS[S.screen]) S.screen = 'coach';
    // the Play page holds every screen: the panel beside or under the game (or, if it didn't load, the page as before)
    const d = dock();
    if (d) { PLAY.show(); paintTabs(); }
    const scr = d || S.screen !== 'coach' ? S.screen : 'run';
    document.querySelectorAll('#menu [data-go]').forEach(b => b.setAttribute('aria-current', b.dataset.go === scr ? 'page' : 'false'));
    if (window.RRNext) { RRNext.render(scr); return; }   // the new layout opens screens over the game
    if (d && scr === 'coach') { main.hidden = true; d.sheet.hidden = false; GL.sheetHtml = ''; paintSoon(true); return; }
    if (d) { d.sheet.hidden = true; paintSoon(false); }
    main.hidden = false;
    renderScreen(scr);
  }
  /** One of the Coach's screens, drawn into #main. */
  function renderScreen(scr) {
    if (scr === 'run') renderRun();
    else if (scr === 'team') renderTeam();
    else if (scr === 'areas') renderRoutes();
    else if (scr === 'fight') renderPlan();
    else if (scr === 'runs') renderRuns();
    else if (scr === 'side') renderSide();
    else if (scr === 'more') renderMore();
    else renderWhatIf('');
  }

