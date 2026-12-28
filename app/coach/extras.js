/* Nuzlocke Coach UI (13 of 14): side quests and services, importing from a save file.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- SIDE QUESTS & SERVICES ----------------
  function renderSide() {
    const L = FLOW.sideList();
    const monLine = m => `${esc(E.sp(m.s).n)}${m.lv ? ` Lv ${m.lv}` : ''}${m.it ? ` @ ${esc(E.itemName(m.it))}` : ''}${m.ab ? ` · ${esc(m.ab)}` : ''}<span class="muted"> · ${m.mv.map(id => esc((E.mv(id) || {}).f || '?')).join(', ')}</span>`;
    let h = `<div class="card"><h2>Side quests &amp; services</h2><p class="small" style="margin:0">Everything on the side, read from the game's own map scripts: trials with a prize, skills, gifts, rematches, and the people who change natures, IVs, EVs and moves. Each says where it is and when your run can first reach it (worked out from the game's maps, not the story order).</p></div>`;
    h += `<div class="section"><div class="lbl">Trials: borrowed Pokémon, a real prize</div>`;
    for (const t of L.trials) {
      const solved = t.sol && t.sol[0];
      const how = solved
        ? `<div class="lbl" style="margin-top:6px">How to win${solved.odds != null ? ` (won ${Math.round(100 * solved.odds)}% of replays with real dice)` : ''}</div>
          <p class="small" style="margin:0">Take <b>${solved.lineup.map(esc).join(', ')}</b>, leading with ${esc(solved.lineup[0])}. ${solved.sure !== false ? 'It wins whatever he picks each turn:' : 'No line wins against every move he could pick: on half his turns his AI picks any move that isn’t useless, at random. This line does best in the Coach’s replays:'}</p>
          <ol class="small">${solved.turns.map(tt => `<li><b>${esc(tt.you)}</b><div class="muted">${tt.log.map(esc).join(' · ')}</div></li>`).join('')}</ol>`
        : t.bets && t.bets.length ? '<p class="small">Every Pokémon on both sides only knows Metronome: it is luck, so save before you bet.</p>'
          : t.odds != null ? `<p class="small">With all six, the Coach's planner wins about ${Math.round(100 * t.odds)}% of the time. Nothing of yours is at stake: try again as often as you like.</p>` : '';
      h += `<details class="card more"><summary><b>${esc(trialName(t))}</b> · ${esc(t.area)}${trialPrize(t) ? ` · ${esc(trialPrize(t))}` : ''}<div class="small muted">${esc(opensText(t.open))}</div></summary>
        <p class="small">${t.kind === 'puzzle' ? `Pick ${t.pick} of the ${t.rentals.length} Pokémon he lends you. His Pokémon come out in order and he never switches. A draw (your last Pokémon and his go down together) counts as a loss.` : 'He lends you all six.'}</p>
        <div class="lbl">Yours to ${t.kind === 'puzzle' ? 'pick from' : 'use'}</div><div class="small">${t.rentals.map(monLine).join('<br>')}</div>
        <div class="lbl" style="margin-top:6px">His team</div><div class="small">${t.opp.map(monLine).join('<br>')}</div>
        ${how}
        ${t.hint ? `<p class="small muted">His hint after a loss: “${esc(stripCodes(t.hint))}”</p>` : ''}
        ${t.bets && t.bets.length ? `<p class="small">Bets: ${t.bets.map(b => `$${b.bet.toLocaleString()} wins $${b.win.toLocaleString()}`).join(', ')}</p>` : ''}</details>`;
    }
    h += `</div>`;
    for (const kind of ['skill', 'item', 'gift', 'service', 'codes']) {
      const list = L.extras.filter(e => e.k === kind);
      if (!list.length) continue;
      h += `<div class="section"><div class="lbl">${esc(KIND_TITLES[kind])}</div>${list.map(e => `<div class="card"><b>${esc(e.n)}</b> · ${esc(e.area)}
        <div class="small">${esc(e.what)}</div><div class="small muted">Takes: ${esc(e.takes)}${e.open ? ` · ${esc(opensText(e.open))}` : ''}</div></div>`).join('')}</div>`;
    }
    if (L.rematches.length) {
      h += `<div class="section"><div class="lbl">Leader rematches</div><p class="small" style="margin:0">Once you have their badge, these trainers battle again when you carry the item, for a prize.</p>
        ${L.rematches.map(r => { const b = D.bosses.find(x => x.id === r.tr); return `<div class="card"><b>${esc(b ? `${b.cls} ${b.n}` : 'Trainer ' + r.tr)}</b> · ${esc(r.area)}${b ? ` · cap ${b.cap}` : ''}
          <div class="small">Needs the ${r.needs.map(esc).join(' and the ')} · gives ${r.gives.map(esc).join(', ')}</div></div>`; }).join('')}</div>`;
    }
    main.innerHTML = h;
  }
  function trialPrize(t) {
    if (t.prize && t.prize.unlocks && t.prize.unlocks.length) return t.prize.unlocks.join(', ');
    if (t.prize && t.prize.mons && t.prize.mons.length) return t.prize.mons.map(m => `${E.sp(m.s).n} (Lv ${m.lv})`).join(', ');
    if (t.bets && t.bets.length) return 'double your bet';
    return '';
  }
  function trainersPageHTML(pg) {
    const a = pg.area, list = trainersNow(a, pg.cap);
    const later = routeTrainers(a).filter(b => !list.includes(b));
    const done = list.filter(b => trainerState(b)).length;
    return `<div class="card rec"><div class="lbl">Trainers</div><h2>Trainers on ${esc(a.n)}</h2>
        <p class="small" style="margin:0">Plan each one you have to fight and play it turn by turn, like a boss. Walked around one? Mark it skipped. ${done ? `${done} of ${list.length} done.` : ''}</p></div>
      <div class="section">${list.map(b => {
        const stt = trainerState(b), team = E.bossTeam(b.i, topLevel());
        return `<div class="card trainer ${stt}"><div class="row"><b class="grow">${esc(b.cls)} ${esc(b.n)}${b.dbl ? ' <span class="tag">double</span>' : ''}</b>${stt === 'won' ? '<span class="verdict v-safe">won</span>' : stt === 'skipped' ? '<span class="verdict v-ok">skipped</span>' : ''}</div>
          <div class="team-icons">${team.map(m => `<span class="t">${icon(m.s)}<span>Lv ${m.lv}</span></span>`).join('')}</div>
          <div class="row">${stt ? `<button class="btn small ghost" data-trundo="${b.id}">Undo</button>` : `<button class="btn small primary" data-trfight="${b.i}">Plan and fight</button><button class="btn small" data-trwon="${b.id}">Already beat it</button><button class="btn small ghost" data-trskip="${b.id}">Skipped it</button>`}</div></div>`;
      }).join('')}</div>
      ${later.length ? `<p class="note" style="margin:0">Later here: ${later.length} more trainer${later.length === 1 ? '' : 's'} (Lv ${Math.min(...later.map(trainerTopLv))}–${Math.max(...later.map(trainerTopLv))}), for when you come back stronger.</p>` : ''}`;
  }
  // a fight in three parts, one at a time: the plan (who to bring, in what order, with which items and natures), the battle, the result
  const FIGHT_TABS = [['plan', 'Plan'], ['battle', 'Battle'], ['result', 'Result']];
  function setFightTab(key, tab) { S.fightTab = Object.assign({}, S.fightTab, { [key]: tab }); }
  function fightTab(key, bi) {
    if (S.resultForm && S.resultForm.g === key) return 'result';
    const t = (S.fightTab || {})[key];
    if (t && FIGHT_TABS.some(([k]) => k === t)) return t;
    return S.live && S.live.bi === bi ? 'battle' : 'plan';
  }
  function fightTabsHTML(key, tab) {
    return `<div class="ftabs" role="tablist" aria-label="This fight, step by step">${FIGHT_TABS.map(([k, l], i) => `<button role="tab" class="ftab${k === tab ? ' on' : ''}" aria-selected="${k === tab}" data-ftab="${k}" data-fkey="${esc(String(key))}"><span class="n">${i + 1}</span>${l}</button>`).join('')}</div>`;
  }
  function fightPanelHTML(key, tab, bi, cap, result) {
    const nextBtn = (t, l) => `<div class="pnav"><span></span><button class="btn primary" data-ftab="${t}" data-fkey="${esc(String(key))}">${l} →</button></div>`;
    if (tab === 'plan' && typeof nxSixOn === 'function' && nxSixOn() && alive().length) return readyHTML(cap) + nxSixStepHTML(bi) + nextBtn('battle', 'Next: the battle');   // (v145) the six cards, not the long plan
    if (tab === 'plan') return readyHTML(cap) + howTheyFightHTML(bi) + prepHTML(bi, !alive().length) + (alive().length ? battlePlanHTML(planKey(), true) + theaterHTML() + '<div id="fight-more" class="section"><div class="note">Working out every matchup…</div></div>' : '<div class="empty">Add your Pokémon first.</div>') + nextBtn('battle', 'Next: the battle');
    if (tab === 'battle') return `<section class="section" id="live">${liveBlockHTML(bi)}</section>` + (S.live && S.live.bi === bi && !S.live.st.over ? '' : nextBtn('result', 'Next: log the result'));
    return `<div id="result">${result}</div>`;
  }
  function trainerFightHTML(bi, a) {
    const b = D.bosses[bi];
    b.cap = capNow();
    S.planBoss = bi;
    const key = 'tr:' + b.id, tab = fightTab(key, bi);
    const team = E.bossTeam(bi, topLevel());
    return `<div class="card rec fight-head" id="fight-page" data-fkey="${esc(key)}">
        <div class="row"><button class="linkbtn" id="tr-back">← All trainers on ${esc(a.n)}</button></div>
        <div class="lbl">Trainer</div><div class="row"><h2 class="grow">${esc(b.cls)} ${esc(b.n)}</h2>${b.dbl ? '<span class="pill warn">Double battle</span>' : ''}</div>
        <div class="vs-team">${team.map((m, k) => `<span class="vs-mon" style="--k:${k}" title="${esc(E.sp(m.s).n)}">${front(m.s, 's48') || icon(m.s)}<span>Lv ${m.lv}</span></span>`).join('')}</div></div>
      ${fightTabsHTML(key, tab)}${fightPanelHTML(key, tab, bi, capNow(), trainerResultHTML(b))}`;
  }
  function trainerResultHTML(b) {
    const key = 'tr:' + b.id, F = S.resultForm && S.resultForm.g === key ? S.resultForm : null;
    if (!F) return `<div class="card"><p class="small" style="margin:0">When it's over, log it. Pokémon that fainted are gone for good.</p>
      <div class="row"><button class="btn primary" id="res-won">I won</button><button class="btn" id="res-skip">I skipped it</button><button class="btn ghost" id="res-lost">I lost (run over)</button></div></div>`;
    const p = party().length ? party() : alive();
    return `<div class="card rec"><div class="lbl">You won! Did any of your Pokémon faint? Tap them.</div>
      <div class="chips">${p.map(m => `<button class="chipbtn" data-fainted="${esc(m.key)}" aria-pressed="${F.fainted.includes(m.key)}">${icon(m.s)}${esc(monShort(m))}</button>`).join('')}</div>
      <div class="row"><button class="btn primary" id="res-save">${F.fainted.length ? `Save: won, ${F.fainted.length} fainted` : 'Save: won, nobody fainted'}</button><button class="btn ghost" id="res-cancel">Cancel</button></div></div>`;
  }
  function setTrainer(id, v) { S.run.tr = Object.assign({}, S.run.tr || {}); if (v) S.run.tr[id] = v; else delete S.run.tr[id]; }
  async function logTrainer(b, fainted) {
    setTrainer(b.id, 'won');
    const dead = [];
    for (const key of fainted) { const m = S.roster.find(x => x.key === key); if (m && m.box !== 'dead') { m.box = 'dead'; m.died = Object.assign({ at: Date.now(), before: `${b.cls} ${b.n}` }, liveCause(key) || {}); dead.push(m); } }
    if (S.live && S.live.bi === b.i) dropLive('won');
    S.resultForm = null; S.trainerBi = null;
    render();
    flash(`Beat ${b.cls} ${b.n}.`);
    funeral(dead);
    for (const m of dead) await store.saveMon(m);
    await store.saveRun();
  }
  /** Start over: save this run to your history (how and where it ended) and begin the next one at step 1. */
  function startNewRun() {
    // with a game up, the layout asks on the play screen and resets the game too (v53)
    if (window.RRNext && RRNext.endRun && PLAY && PLAY.inGame) { RRNext.endRun('new'); return; }
    if (!S.roster.length && !S.run.beaten.length && !S.run.started) { flash('This run hasn’t started yet: start it below.'); go('run'); return; }
    openEndRun('wipe');
  }
  function runHeadHTML() {
    const r = runSummary();
    const no = S.run.no || S.history.length + 1;
    const box = S.roster.filter(m => m.box === 'box').length;
    return `<section class="card runhead">
      <div class="row"><h2 class="grow">Run #${no}</h2><span class="pill">${esc(MODE_NAME[modeNow()])}</span><span class="pill">${r.milestones} of 16 milestones</span></div>
      ${badgesHTML()}
      ${party().length ? partyStrip(r.cap) : ''}
      ${wallHTML()}
      <div class="row small"><span class="muted grow">${S.roster.length ? `${party().length}/6 in party · ${box} in box · ${r.fainted} fainted · ${r.caught} caught` : 'No Pokémon yet'}</span><button class="btn small ghost" data-go="team">Pokémon</button>${S.run.started || S.roster.length ? '<button class="btn small ghost" data-go="newrun">Start a new run</button>' : ''}${S.run.started ? `<button class="btn small ghost" data-modeswitch="1">Difficulty: ${modeNow() === 'normal' ? 'Normal' : 'Hardcore'}</button>` : ''}</div>
    </section>`;
  }
  /** The fight your recent runs ended at, when it's still ahead in this one: { bi (the version you'll face), runs }. */
  function lastWall() {
    if (!FLOW || S.example) return null;
    const ends = (S.history || []).filter(h => h.result !== 'win' && h.endedAt && (h.mode || 'hardcore') === modeNow()).slice(0, 3);
    for (const h of ends) {
      const m = /^(.*) \(cap (\d+)\)$/.exec(h.endedAt); if (!m) continue;
      const gs = FLOW.groups.filter(g => D.bosses[g.first].n === m[1] && !g.members.some(i => S.run.beaten.includes(i)));
      const g = gs.find(x => D.bosses[x.first].cap === +m[2]) || gs[0];
      if (!g) continue;
      const runs = ends.filter(x => (x.endedAt || '').startsWith(m[1] + ' (')).map(x => x.no).filter(Boolean).sort((a, b) => a - b);
      return { bi: fightOf(g), g, runs };
    }
    return null;
  }
  function wallHTML() {
    const W = lastWall(); if (!W) return '';
    const b = D.bosses[W.bi], tagged = S.run.prep === W.g.first;
    const which = W.runs.length > 1 ? `Runs ${W.runs.map(n => '#' + n).join(' and ')} ended at ${esc(b.n)}.` : W.runs.length ? `Run #${W.runs[0]} ended at ${esc(b.n)}.` : `Your last run ended at ${esc(b.n)}.`;
    return `<div class="row small wall"><span class="grow">${which}${tagged ? ` Routes show the best catches for ${esc(b.n)}.` : ''}</span><button class="btn small${tagged ? ' ghost' : ''}" data-prepfor="${W.bi}">What to catch for ${esc(b.n)}</button></div>`;
  }
  function wipeHTML() {
    const no = S.run.no || S.history.length + 1;
    return `<div class="card rec lost"><h2>Run over</h2><p class="small" style="margin:0">Every Pokémon you had has fainted. Save run #${no} to your history and start run #${no + 1}.</p>
      <div class="row"><button class="btn primary" id="wipe-end">Save and start run #${no + 1}</button></div></div>`;
  }
  function pathHTML(P, wiped, lines) {
    const cur = P.current < P.steps.length ? P.steps[P.current] : null;
    const curCh = cur ? cur.step.ch : FLOW.chapters.length - 1;
    const open = S.openChapters || (S.openChapters = new Set());
    let h = '';
    for (const c of FLOW.chapters) {
      if (c.post && !S.run.postgame) continue;
      if (c.k > curCh + 1) break;
      const sts = c.steps.map(k => P.steps[k]);
      const endB = c.end ? D.bosses[c.end.first] : null;
      const title = `<span class="ch-cap">Cap ${c.cap}</span>${endB && /Badge/.test(endB.ms) ? badgeSVG(endB.ms, !S.run.beaten.some(i => c.end.members.includes(i))) : ''}<span class="ch-t">${esc(FLOW.chapterTitle(c))}</span>`;
      if (c.k < curCh) {
        const won = sts.filter(s => s.won).length;
        const lost = S.roster.filter(m => m.died && sts.some(s => s.step.kind === 'fight' && s.step.g.first === m.died.fight)).length;
        h += `<details class="chap done" data-ch="${c.k}" ${open.has(c.k) ? 'open' : ''}><summary>${title}<span class="ch-sum">✓ ${won} won${lost ? ` · ✝ ${lost}` : ''}</span></summary><ol class="path">${sts.map(s => stepHTML(s, false)).join('')}</ol></details>`;
      } else if (c.k === curCh) {
        h += `<section class="chap now"><div class="ch-head">${title}</div><ol class="path">${sts.map(s => lines ? stepHTML(s, false, P, s === cur) : stepHTML(s, s === cur && !wiped, P)).join('')}</ol></section>`;
      } else {
        const nf = sts.filter(s => s.step.kind === 'fight').length;
        const na = sts.filter(s => s.step.kind === 'areas').reduce((n, s) => n + s.step.areas.filter(a => FLOW.isWild(a)).length, 0);
        h += `<div class="chap next"><div class="ch-head">${title}</div><p class="small muted" style="margin:0">Next chapter: ${nf} fight${nf === 1 ? '' : 's'}${na ? ` and ${na} new area${na === 1 ? '' : 's'}` : ''}.</p></div>`;
      }
    }
    return h;
  }
  function stepHTML(st, isNow, P, here) {
    const s = st.step;
    if (isNow) return `<li class="step now${entering ? ' enter' : ''}" id="now"><span class="dot" aria-hidden="true"></span><div class="now-body">${stepBodyHTML(st, P)}</div></li>`;
    if (here) return `<li class="step here"><span class="dot" aria-hidden="true"></span><div class="line">${stepLineHTML(st)} <span class="tag">you are here</span></div></li>`;
    const state = st.done ? 'done' : st.passed ? 'passed' : 'todo';
    const canOpen = (st.done || st.passed) && (s.kind === 'areas' || s.kind === 'fight');
    const opened = canOpen && S.openStep === s.id;
    const line = stepLineHTML(st);
    return `<li class="step ${state}"><span class="dot" aria-hidden="true"></span>${canOpen
      ? `<button class="line linebtn" data-openstep="${esc(s.id)}" aria-expanded="${opened}">${line}</button>` : `<div class="line">${line}</div>`}${opened ? `<div class="now-body">${reviewHTML(st)}</div>` : ''}</li>`;
  }
  function areaChipHTML(n) {
    const e = (S.run.enc || {})[n];
    if (!FLOW.isWild(n)) return `<span class="achip finds">${esc(n)}</span>`;
    if (!e) return `<span class="achip">${esc(n)}</span>`;
    if (e.r === 'caught') return `<span class="achip caught">${e.s ? icon(e.s) : ''}${esc(n)}</span>`;
    if (e.r === 'failed') return `<span class="achip failed">${e.s ? icon(e.s) : ''}${esc(n)} ✕</span>`;
    return `<span class="achip">${esc(n)} –</span>`;
  }
  function stepLineHTML(st) {
    const s = st.step;
    if (s.kind === 'start') return S.run.started ? `Run started ${esc(fmtDate(S.run.started))}` : 'Start the run';
    if (s.kind === 'starter') { const sp = S.run.starter ? E.sp(S.run.starter) : null; return sp ? `${icon(S.run.starter)}<span>Starter: <b>${esc(sp.n)}</b></span>` : st.done || st.passed ? 'Starter' : 'Choose your starter'; }
    if (s.kind === 'champion') return 'Beat the Champion';
    if (s.kind === 'areas') return `<span class="achips">${s.areas.map(areaChipHTML).join('')}</span>`;
    const b = D.bosses[fightOf(s.g)];
    const res = st.won ? '<span class="verdict v-safe">won</span>' : st.skipped ? '<span class="verdict v-ok">skipped</span>' : st.passed ? '<span class="verdict v-ok">not logged</span>' : '';
    const lost = st.won ? S.roster.filter(m => m.died && m.died.fight === s.g.first).length : 0;
    return `<span class="grow"><b>${esc(b.n)}</b> <span class="muted small">${esc(b.cls)}${b.loc ? ' · ' + esc(b.loc[0]) : ''}</span>${b.dbl ? ' <span class="tag">double</span>' : ''}${s.g.ms ? ' <span class="tag capup">cap ↑</span>' : ''}</span>${res}${lost ? `<span class="verdict v-lose">✝ ${lost}</span>` : ''}`;
  }
  /** A finished step, opened again: fix an encounter, or undo a result. */
  function reviewHTML(st) {
    const s = st.step;
    if (s.kind === 'areas') return s.areas.map(n => areaCard(D.areas.find(a => a.n === n), FLOW.needOf(n))).join('');
    const b = D.bosses[fightOf(s.g)];
    if (st.passed && !st.done) return `<div class="row small"><span class="grow muted">You went past ${esc(b.n)} without logging it.</span><button class="btn small" data-markwon="${s.g.first}">I beat it</button><button class="btn small ghost" data-markskip="${s.g.first}">I skipped it</button></div>`;
    return `<div class="row small"><span class="grow muted">${st.won ? `Beaten.` : 'Skipped.'} Undo it if that was a mistake (Pokémon marked as fainted stay fainted; fix them under Pokémon).</span><button class="btn small ghost" data-undofight="${s.g.first}">${st.won ? 'Undo the win' : 'Undo the skip'}</button></div>`;
  }
  function stepBodyHTML(st, P) {
    const s = st.step;
    if (s.kind === 'start') return startHTML();
    if (s.kind === 'starter') return starterHTML();
    if (s.kind === 'areas') return areasHTML(st, P);
    if (s.kind === 'fight') return fightHTML(st, P);
    return championHTML();
  }
  function startHTML() {
    const no = S.run.no || S.history.length + 1;
    const H = S.history;
    const best = H.length ? Math.max(...H.map(h => (h.progress || {}).milestones || 0)) : 0;
    return `<div class="card rec"><h2>Start run #${no}</h2>
      <p class="small" style="margin:0">The Coach takes you through the run in order: choose your starter, log the first encounter on each route, then for each fight get your team ready, plan it, play it turn by turn and log how it went. Then the next routes and the next fight, until you win or wipe.</p>
      <div class="lbl">Difficulty: what you picked in the game</div>
      <div class="seg mode-pick" role="group" aria-label="Difficulty"><button data-mode="hardcore" aria-pressed="${modeNow() === 'hardcore'}">Hardcore</button><button data-mode="normal" aria-pressed="${modeNow() === 'normal'}">Normal + Minimal Grinding</button></div>
      <p class="note" style="margin:0">${modeNow() === 'normal' ? 'Normal Mode with Minimal Grinding: the regular boss teams (Brock has 4 Pokémon), level caps 15, 22, 27, 34…, no boss EVs, every move and ability allowed.' : 'Hardcore Mode: its own boss teams (Brock has 6 Pokémon), level caps 16, 23, 28, 36…, no boss EVs, 82 moves banned and some of your abilities changed.'} Nuzlocke rules either way: a fainted Pokémon is gone, no items in battle, set mode, level caps.</p>
      <div class="lbl">Rules</div>
      <label class="row small" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" id="r-dupes" ${S.run.dupes !== false ? 'checked' : ''}> Dupes clause: flag Pokémon from families you already caught</label>
      <label class="row small" style="flex-wrap:nowrap;gap:8px"><input type="checkbox" id="r-tutors" ${S.run.tutors ? 'checked' : ''}> Move tutors: let move advice suggest tutor moves</label>
      <div class="row"><button class="btn primary" id="run-start">Start run #${no}</button><button class="btn" id="run-import">Already playing? Import your save</button></div>
      ${H.length ? `<p class="note" style="margin:0">${H.length} past run${H.length > 1 ? 's' : ''}, furthest ${best} of 16 milestones. <button class="linkbtn" data-go="runs">See past runs</button></p>` : ''}</div>`;
  }
  function starterHTML() {
    return `<div class="card rec"><h2>Choose your starter</h2><p class="small" style="margin:0">Your starter carries the early game. These are all 27 that Oak's Lab offers, ranked for ${modeNow() === 'normal' ? 'Normal Mode' : 'Hardcore'} against the game's own boss teams. Tap one for details, then choose it.</p></div>
      ${tierListHTML(true)}
      <div class="row"><button class="btn small ghost" id="st-skip">Already have your team? Skip this</button></div>`;
  }
  function championHTML() {
    const no = S.run.no || S.history.length + 1;
    return `<div class="card rec"><h2>You beat the Champion!</h2><p class="small" style="margin:0">Run #${no} is a win. Save it to your history, or keep going into the post-game: the Sevii Islands and the fights after the Champion.</p>
      <div class="row"><button class="btn primary" id="win-save">Save run #${no} as a win</button><button class="btn" id="win-more">Keep going</button></div></div>`;
  }
  function areasHTML(st, P) {
    const s = st.step;
    const nextF = P.steps.slice(s.k + 1).find(x => x.step.kind === 'fight');
    const nb = nextF ? D.bosses[fightOf(nextF.step.g)] : null;
    const wild = s.areas.filter(n => FLOW.isWild(n));
    const older = FLOW.stillOpen(S.run, s.k).filter(n => !s.areas.includes(n));
    const title = s.post ? 'Areas after the Champion' : wild.length <= 4 ? wild.join(', ').replace(/, ([^,]*)$/, ' and $1') : 'New areas';
    const card = n => areaCard(D.areas.find(a => a.n === n), FLOW.needOf(n));
    let h = `<div class="card rec"><div class="lbl">Catch</div><h2>${esc(title)}</h2>
      <p class="small" style="margin:0">Only your first encounter in each area counts. Open an area and tap <b>Caught</b> on what you got (it joins your team with the level and moves a wild one has), or <b>✕</b> if it fainted or fled. Gifts, one-time encounters and items are listed in each area.</p>
      ${s.post ? '' : gapsHTML()}</div>`;
    h += s.areas.map(card).join('');
    if (older.length) h += `<details class="more" id="older" ${S.olderOpen ? 'open' : ''}><summary>Still open from earlier (${older.length})</summary><div class="section" style="margin-top:8px">${older.map(card).join('')}</div></details>`;
    h += otherAreaHTML(s, older);
    h += `<div class="row"><button class="btn primary" id="step-next" data-id="${esc(s.id)}">Move on${nb ? `: next, ${esc(nb.n)}` : ''}</button>
      <span class="note">${st.open.length === 1 ? 'An area without an encounter stays open for later, under “Still open”.' : `Areas without an encounter (${st.open.length}) stay open for later, under “Still open”.`}</span></div>`;
    return h;
  }
  function otherAreaHTML(s, older) {
    const shown = new Set(s.areas.concat(older));
    const enc = S.run.enc || {};
    const order = FLOW.steps.filter(x => x.kind === 'areas').flatMap(x => x.areas).filter(n => FLOW.isWild(n) && !enc[n] && !shown.has(n));
    const extra = S.extraArea && !shown.has(S.extraArea) ? D.areas.find(a => a.n === S.extraArea) : null;
    if (!order.length && !extra) return '';
    return `<div class="field"><label for="other-area">Caught something in another area?</label><select id="other-area" class="inline"><option value="">Pick the area…</option>${order.map(n => `<option ${S.extraArea === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      ${extra ? areaCard(extra, FLOW.needOf(extra.n)) : ''}`;
  }
  function variantLabel(g, i) {
    const b = D.bosses[i];
    if (b.v) return 'with ' + b.v;
    const parties = g.members.map(j => D.bosses[j].party.map(m => m.s));
    const n = Math.max(...parties.map(x => x.length));
    for (let k = 0; k < n; k++) if (new Set(parties.map(x => x[k])).size > 1) { const sp = b.party[k] ? E.sp(b.party[k].s) : null; return sp ? (k ? 'has ' : 'leads with ') + sp.n : 'smaller team'; }
    return 'version ' + (g.members.indexOf(i) + 1);
  }
  function variantHTML(g, bi) {
    const rival = D.bosses[g.first].cat === 'rival' && g.members.length === 3;
    const label = rival ? (starterEntry() ? "Your rival's team, from your starter (change it if you see another)" : "Your rival's team depends on your starter: pick the one you see") : `This fight has ${g.members.length} versions: pick the one you see`;
    return `<div class="lbl">${esc(label)}</div><div class="chips">${g.members.map(i => `<button class="chipbtn" data-variant="${i}" data-g="${g.first}" aria-pressed="${i === bi}">${esc(variantLabel(g, i))}</button>`).join('')}</div>`;
  }
  function focusHTML(st, g) {
    const pathB = D.bosses[fightOf(st.step.g)];
    if (g !== st.step.g) return `<div class="row small"><span class="muted grow">Out of order: ${esc(pathB.n)} is next on the path.</span><button class="linkbtn" id="focus-clear">Back to ${esc(pathB.n)}</button></div>`;
    const beaten = new Set(S.run.beaten), skipped = new Set(S.run.skipped || []);
    const later = FLOW.steps.filter(x => x.kind === 'fight' && x.k > st.step.k && !x.post && !x.g.members.some(i => beaten.has(i)) && !skipped.has(x.g.first)).map(x => x.g).slice(0, 30);
    if (!later.length) return '';
    return `<details class="more small"><summary>Fighting someone else first?</summary><select id="focus-fight" class="inline" style="margin-top:6px"><option value="">Pick the fight…</option>${later.map(x => { const b = D.bosses[fightOf(x)]; return `<option value="${x.first}">${esc(b.n)} (${esc(b.cls)}${b.loc ? ', ' + esc(b.loc[0]) : ''}, cap ${b.cap})</option>`; }).join('')}</select></details>`;
  }
  /** Before you plan: party Pokemon under the level cap and evolutions that are due (nothing when all is set).
   *  Natures and held items come with the plan, for the six it picks. */
  /** How their AI plays this fight, and what to exploit (strategy.js): the fight as a whole, then each of their Pokemon. */
  function howTheyFightHTML(bi, open) {
    if (!STR) return '';
    let r;
    try { r = STR.bossNotes(bi, topLevel()); } catch (e) { return ''; }
    // (v84) a combo's starter: which of your Pokémon leads best against it (wins the matchup, best if it moves first)
    const lead = n => {
      if (n.k !== 'combo' || n.starter == null || S.example) return '';
      try {
        const foe = E.bossTeam(bi, D.bosses[bi].cap)[n.starter];
        if (!foe) return '';
        const VSR = { safe: 3, ok: 2, risky: 1, lose: 0 };
        const best = alive().map(m => { const mu = E.matchup(specOf(m), foe); return { m, mu, v: VSR[mu.verdict] - mu.risk + (mu.mySpeed > mu.theirSpeed ? 0.5 : 0) }; })
          .filter(x => x.mu.verdict !== 'lose').sort((a, b) => b.v - a.v)[0];
        if (!best) return ' None of yours wins that matchup one on one yet.';
        return ` Your best answer to ${E.sp(foe.s).n}: ${monName(best.m)}${best.m.box === 'box' ? ' (in your PC)' : ''} (${best.mu.verdict}${best.mu.mySpeed > best.mu.theirSpeed ? ', moves first' : ''}).`;
      } catch (e) { return ''; }
    };
    const li = n => `<li class="k-${n.k}">${esc(n.t + lead(n))}</li>`;
    return `<details class="more card" id="how-they-fight"${open ? ' open' : ''}><summary>How they fight, and what to exploit</summary><div class="hows">
      <ul>${r.team.map(li).join('')}</ul>
      ${r.mons.map(m => `<div><div class="mon-h">${icon(m.s)}<b>${esc(m.name)}</b><span class="lv">Lv ${m.lv}</span></div><ul>${m.notes.map(li).join('')}</ul></div>`).join('')}
      <h3>Exploits: how their AI decides</h3><ul>${r.exploits.map(li).join('')}</ul>
      <p class="note" style="margin:0">From their sets and the boss AI's own rules (the engine Radical Red is built on); Radical Red may change details its public source doesn't show.</p>
    </div></details>`;
  }
  function readyHTML(cap) {
    const p = party();
    if (!p.length) return '';
    const under = p.filter(m => m.lv < cap);
    const evo = p.map(m => ({ m, to: evolvedBy(m.s, m.lv) })).filter(x => x.to !== x.m.s && E.sp(x.to));
    // evolutions you make happen with an item you have, or can get where your run has been
    const P = runProgress();
    const byItem = p.filter(m => !m.noEvo).map(m => ({ m, ways: E.evoWays(m.s).filter(w => w.item && (haveItem(w.item) || itemSources(w.item, P).some(x => x.now || x.soon))) })).filter(x => x.ways.length);   // (v70) also an item just ahead (Route 4's Water Stone from Route 3)
    if (!under.length && !evo.length && !byItem.length) return '';
    return `<div class="card" id="ready"><div class="lbl">Before you plan</div>
      ${under.length ? `<div class="row"><button class="btn small" id="to-cap">Level ${under.length === p.length ? 'everyone' : esc(under.map(monShort).join(', '))} up to ${cap}</button><span class="note">the cap. The plan works with the levels the Coach has; new moves and evolutions come up as you go.</span></div>` : ''}
      ${evo.map(x => `<div class="evo-row">${icon(x.to)}<span>${esc(monName(x.m))} evolves into <b>${esc(E.sp(x.to).n)}</b> by Lv ${x.m.lv}.</span><button class="btn small" data-evolve="${esc(x.m.key)}" data-to="${x.to}">Evolve</button></div>`).join('')}
      ${byItem.map(x => `<div class="evo-row">${icon(x.m.s)}<span>${esc(monName(x.m))} can evolve: ${x.ways.map(w => { const t = stoneWhenShort(x.m, w.to), get = haveItem(w.item) ? '' : `get it at ${itemWhereText(w.item, P)}`; return `${esc(E.itemName(w.item))} → <b>${esc(E.sp(w.to).n)}</b>${t || get ? ` (${esc([get, haveItem(w.item) ? t : t.replace(/^use it now$/, 'use it as soon as you have it')].filter(Boolean).join('; '))})` : ''}`; }).join(', ')}.</span><button class="btn small" data-evopick="${esc(x.m.key)}">${x.ways.length > 1 || E.evoWays(x.m.s).length > 1 ? 'Which one?' : 'Should I?'}</button></div>`).join('')}</div>`;
  }
  function resultHTML(g, bi) {
    const b = D.bosses[bi];
    const F = S.resultForm && S.resultForm.g === g.first ? S.resultForm : null;
    if (!F) return `<div class="card"><p class="small" style="margin:0">When the fight is over, log how it went. Pokémon that fainted are gone for good${b.ms ? `; a win raises the level cap to ${b.capAfter}` : ''}.</p>
      <div class="row"><button class="btn primary" id="res-won">I won</button>${g.ms ? '' : '<button class="btn" id="res-skip">I skipped it</button>'}<button class="btn ghost" id="res-lost">I lost (run over)</button></div></div>`;
    const p = party().length ? party() : alive();
    return `<div class="card rec"><div class="lbl">You won! Did any of your Pokémon faint? Tap them.</div>
      <div class="chips">${p.map(m => `<button class="chipbtn" data-fainted="${esc(m.key)}" aria-pressed="${F.fainted.includes(m.key)}">${icon(m.s)}${esc(monShort(m))}</button>`).join('')}</div>
      <div class="row"><button class="btn primary" id="res-save">${F.fainted.length ? `Save: won, ${F.fainted.length} fainted` : 'Save: won, nobody fainted'}</button><button class="btn ghost" id="res-cancel">Cancel</button></div></div>`;
  }
  function fightHTML(st) {
    const g = S.focus != null && FLOW.groupOf(S.focus) ? FLOW.groupOf(S.focus) : st.step.g;
    const bi = fightOf(g);
    S.planBoss = bi;   // the plan, the matchups, held items and the live battle all work on this fight
    const b = D.bosses[bi];
    const cap = capNow();
    const team = E.bossTeam(bi, topLevel());
    let h = `<div class="card rec fight-head" id="fight-page" data-fkey="${g.first}">
      <div class="lbl">${g === st.step.g ? (b.ms ? 'Next fight · raises the level cap' : 'Next fight') : 'Fighting out of order'}</div>
      <div class="row"><h2 class="grow">${esc(b.n)}</h2>${b.dbl ? '<span class="pill warn">Double battle</span>' : ''}</div>
      <div class="small muted">${esc(b.cls)}${b.loc ? ' · ' + esc(b.loc.join(', ')) : ''} · cap ${cap}${b.ms ? ` · a win raises it to ${b.capAfter}` : ''}</div>
      <div class="vs-team">${team.map((m, k) => `<span class="vs-mon" style="--k:${k}" title="${esc(E.sp(m.s).n)}">${front(m.s, 's48') || icon(m.s)}<span>Lv ${m.lv}</span></span>`).join('')}</div>
      ${g.members.length > 1 ? variantHTML(g, bi) : ''}
      ${ruleHTML(bi)}
      ${weatherHTML(bi)}
      ${focusHTML(st, g)}
    </div>`;
    if (g === st.step.g && !st.done) h += whereNextHTML(st, true);
    const tab = fightTab(g.first, bi);
    h += fightTabsHTML(g.first, tab);
    h += fightPanelHTML(g.first, tab, bi, cap, resultHTML(g, bi));
    // what else you could do before this fight: areas and side quests the story order puts later
    if (g === st.step.g) h += `<div class="section">${earlyHTML(st.step, FLOW.stillOpen(S.run, st.step.k))}${sideNowHTML(st.step)}</div>`;
    return h;
  }
  /** The weather of the map the fight is on (rain on Route 25 for Bugsy, harsh sun on Cinnabar Island for Blaine...): the
   *  battle starts with it and it lasts until a weather ability or move replaces it. */
  const WX_PILL = { Rain: 'Rain', Sun: 'Harsh sun', Sand: 'Sandstorm' };
  const WX_LINE = {
    Rain: 'Water moves do 1.5x and Fire moves half; Thunder and Hurricane never miss; Swift Swim doubles Speed.',
    Sun: 'Fire moves do 1.5x and Water moves half; Solar Beam needs no charge turn; Chlorophyll doubles Speed.',
    Sand: 'Everything but Rock, Ground and Steel types loses 1/16 of its HP each turn (Focus Sash and Sturdy break); Rock types get 1.5x Sp. Def.',
  };
  function weatherHTML(bi) {
    const b = D.bosses[bi];
    if (!b || !b.wx) return '';
    const where = (b.loc && b.loc[0]) || (b.areas && b.areas[0]) || 'This place';
    return `<div class="banner warn" style="margin-top:8px"><b>${esc(WX_PILL[b.wx] || b.wx)} all battle:</b> ${esc(where)}'s weather starts the fight. ${esc(WX_LINE[b.wx] || '')} A weather ability or move replaces it for 5 turns, then the sky stays clear. The plan and its odds assume it.</div>`;
  }
  /** The boss's rule, and who in your party breaks it (box them before you talk to the boss). */
  function ruleHTML(bi) {
    const r = bossRule(bi);
    if (!r) return '';
    const bad = alive().filter(m => breaksRule(r, m));
    return `<div class="banner warn" style="margin-top:8px"><b>Gym rule:</b> ${esc(r.text)}${bad.length ? `<br>Put these in your PC before you talk to ${esc(D.bosses[bi].n)}: <b>${bad.map(m => esc(monShort(m))).join(', ')}</b>. The plan leaves them out.` : ' Your team is fine.'}</div>`;
  }
  function evolveMon(m, to) {
    const from = E.sp(m.s), into = E.sp(to);
    const slot = from ? from.a.indexOf(m.ab) : 0;
    m.s = to; m.ab = (into.a[slot >= 0 ? slot : 0]) || into.a[0];
  }
  /** You won a fight further on in your path (an optional one): your path now has it where you are. */
  function routeWon(g) {
    const r = FLOW.wonEarly(S.run.route, S.run, g);
    if (r) S.run.route = r;
  }
  async function logWin(g, bi, fainted) {
    const b = D.bosses[bi];
    const capBefore = capNow();
    routeWon(g);
    S.run.beaten = [...new Set(S.run.beaten.concat(g.members))];
    const dead = [];
    for (const key of fainted) { const m = S.roster.find(x => x.key === key); if (m && m.box !== 'dead') { m.box = 'dead'; m.died = Object.assign({ at: Date.now(), before: b.n, fight: g.first }, liveCause(key) || {}); dead.push(m); } }
    if (S.live && g.members.includes(S.live.bi)) dropLive('won');
    S.resultForm = null; S.focus = null; S.openStep = null; S.extraArea = null; S.run.at = null; S.view = null;
    const cap = capNow();
    render();
    if (FLOW.champ && g.first === FLOW.champ.first) celebrateHoF();
    else celebrateWin(b, capBefore, cap, dead);
    funeral(dead);
    for (const m of dead) await store.saveMon(m);
    await store.saveRun();
  }
  function wireRun() {
    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
    wirePrep();
    main.querySelectorAll('[data-prepfor]').forEach(b => b.onclick = () => { S.planBoss = +b.dataset.prepfor; S.prepOpen = S.planBoss; go('fight'); });
    on('#ex-clear', () => { S.example = false; S.roster = []; render(); });
    main.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { const m = S.roster.find(x => x.key === b.dataset.edit); if (m) openMon(m); });
    main.querySelectorAll('details.chap').forEach(d => d.addEventListener('toggle', () => { const k = +d.dataset.ch; if (d.open) S.openChapters.add(k); else S.openChapters.delete(k); }));
    main.querySelectorAll('[data-openstep]').forEach(b => b.onclick = () => { S.openStep = S.openStep === b.dataset.openstep ? null : b.dataset.openstep; render(); });
    main.querySelectorAll('[data-undofight]').forEach(b => b.onclick = () => {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirm: undo'; b.classList.add('primary'); return; }
      const g = FLOW.groupOf(+b.dataset.undofight);
      S.run.beaten = S.run.beaten.filter(i => !g.members.includes(i));
      S.run.skipped = (S.run.skipped || []).filter(i => i !== g.first);
      S.openStep = null; render(); store.saveRun();
    });
    main.querySelectorAll('[data-markwon]').forEach(b => b.onclick = () => { const g = FLOW.groupOf(+b.dataset.markwon); routeWon(g); S.run.beaten = [...new Set(S.run.beaten.concat(g.members))]; S.openStep = null; render(); store.saveRun(); });
    main.querySelectorAll('[data-route]').forEach(b => b.onclick = () => {
      const how = b.dataset.route;
      if (how === 'off') { const O = FLOW.options(S.run), sug = FLOW.suggest(S.run, O); S.run.sugOff = sug ? JSON.stringify(sug.items) : null; render(); store.saveRun(); return; }
      if (how === 'story') { S.run.route = FLOW.storyOrder(); S.run.at = null; S.view = null; flash('Back to the story’s order.'); render(); keepInView($('#pager')); store.saveRun(); return; }
      const sug = FLOW.suggest(S.run);
      if (!sug) return;
      S.run.route = FLOW.withSuggestion(S.run.route, sug); S.run.sugOff = null; S.run.at = null; S.view = null; S.focus = null;
      render();
      const nb = D.bosses[nextBoss()];
      flash(`Your route is set: next, ${nb.n}${nb.loc && nb.loc.length ? ' in ' + nb.loc[0] : ''}.`);
      keepInView($('#pager')); store.saveRun();
    });
    main.querySelectorAll('[data-later]').forEach(b => b.onclick = () => {
      const g = FLOW.groupOf(+b.dataset.later), r = g && FLOW.postpone(S.run.route, g);
      if (!r) return;
      S.run.route = r; S.run.at = null; S.view = null; S.focus = null; S.resultForm = null;
      render();
      const s = FLOW.steps.find(x => x.kind === 'fight' && x.g === g), after = s && FLOW.steps.slice(s.k + 1).find(x => x.kind === 'fight' && x.g.ms);
      flash(`${D.bosses[fightOf(g)].n} can wait: it's now just before ${after ? D.bosses[fightOf(after.g)].n : 'the next badge'} (cap ${D.bosses[g.first].cap}).`);
      keepInView($('#pager')); store.saveRun();
    });
    main.querySelectorAll('[data-markskip]').forEach(b => b.onclick = () => { S.run.skipped = [...new Set((S.run.skipped || []).concat(+b.dataset.markskip))]; S.openStep = null; render(); store.saveRun(); });
    on('#wipe-end', () => openEndRun('wipe'));
    on('#win-save', () => openEndRun('win', D.bosses[FLOW.champ.first]));
    on('#win-more', () => { S.run.postgame = true; render(); store.saveRun(); });
    // start
    const du = $('#r-dupes'); if (du) du.onchange = () => { S.run.dupes = du.checked; store.saveRun(); };
    const tu = $('#r-tutors'); if (tu) tu.onchange = () => { S.run.tutors = tu.checked; ADV.setOptions({ tutors: S.run.tutors }); store.saveRun(); };
    on('#run-start', () => { if (S.example) { S.example = false; S.roster = []; } S.run.started = Date.now(); render(); store.saveRun(); });
    main.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { if (b.dataset.mode === modeNow()) return; S.run.mode = b.dataset.mode; render(); store.saveRun(); });
    main.querySelectorAll('[data-modeswitch]').forEach(b => b.onclick = () => {
      // changing the difficulty mid-run: the boss teams and level caps change with it
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = `Confirm: switch to ${modeNow() === 'normal' ? 'Hardcore' : 'Normal + Minimal Grinding'}`; b.classList.add('primary'); return; }
      S.run.mode = modeNow() === 'normal' ? 'hardcore' : 'normal'; flash(`Difficulty: ${MODE_NAME[modeNow()]}. Boss teams and level caps changed with it.`); render(); store.saveRun();
    });
    on('#run-import', () => openImport());
    // starter
    wireTiers();
    on('#st-skip', () => { S.run.passed = [...new Set((S.run.passed || []).concat('starter'))]; render(); store.saveRun(); });
    // areas
    wireRoutes();
    const older = $('#older'); if (older) older.addEventListener('toggle', () => { S.olderOpen = older.open; });
    const early = $('#early'); if (early) early.addEventListener('toggle', () => { S.earlyOpen = early.open; });
    const sidenow = $('#sidenow'); if (sidenow) sidenow.addEventListener('toggle', () => { S.sideOpen = sidenow.open; });
    const oa = $('#other-area'); if (oa) oa.onchange = () => { S.extraArea = oa.value || null; S.openArea = oa.value || null; render(); };
    on('#step-next', () => { const id = $('#step-next').dataset.id; S.run.passed = [...new Set((S.run.passed || []).concat(id))]; S.extraArea = null; S.openArea = null; render(); store.saveRun(); });
    wireFight();
  }
  function wireFight() {
    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
    // trainers on a route: fight one, or mark it beaten or skipped
    main.querySelectorAll('[data-trfight]').forEach(b => b.onclick = () => { S.trainerBi = +b.dataset.trfight; render(); keepInView($('#pager')); });
    main.querySelectorAll('[data-trwon]').forEach(b => b.onclick = () => { setTrainer(+b.dataset.trwon, 'won'); render(); store.saveRun(); });
    main.querySelectorAll('[data-trskip]').forEach(b => b.onclick = () => { setTrainer(+b.dataset.trskip, 'skipped'); render(); store.saveRun(); });
    main.querySelectorAll('[data-trundo]').forEach(b => b.onclick = () => { setTrainer(+b.dataset.trundo, null); render(); store.saveRun(); });
    on('#tr-back', () => { S.trainerBi = null; S.resultForm = null; render(); keepInView($('#pager')); });
    if (!$('#fight-page')) return;   // no fight on the page
    main.querySelectorAll('[data-ftab]').forEach(b => b.onclick = () => { setFightTab(b.dataset.fkey, b.dataset.ftab); render(); keepInView($('#fight-page')); });
    const bi = S.planBoss;
    const tb = D.bosses[bi];
    if (tb && tb.route) {
      // a route trainer: its result is kept with the run, it never moves the level cap
      on('#res-won', () => { S.resultForm = { g: 'tr:' + tb.id, fainted: [] }; render(); });
      on('#res-skip', () => { setTrainer(tb.id, 'skipped'); S.trainerBi = null; S.resultForm = null; render(); store.saveRun(); });
      on('#res-lost', () => openEndRun('wipe', tb));
      main.querySelectorAll('[data-fainted]').forEach(c => c.onclick = () => { const F = S.resultForm, k = c.dataset.fainted; F.fainted = F.fainted.includes(k) ? F.fainted.filter(x => x !== k) : F.fainted.concat(k); render(); });
      on('#res-cancel', () => { S.resultForm = null; render(); });
      on('#res-save', () => logTrainer(tb, S.resultForm.fainted.slice()));
    }
    const g = FLOW.groupOf(bi) || { first: bi, members: [bi] };
    main.querySelectorAll('[data-variant]').forEach(b => b.onclick = () => { S.run.variants = Object.assign({}, S.run.variants, { [b.dataset.g]: +b.dataset.variant }); render(); store.saveRun(); });
    const ff = $('#focus-fight'); if (ff) ff.onchange = () => { if (!ff.value) return; S.focus = +ff.value; S.resultForm = null; render(); scrollToNow(); };
    on('#focus-clear', () => { S.focus = null; S.resultForm = null; render(); scrollToNow(); });
    on('#to-cap', () => levelPartyTo(capNow()));
    main.querySelectorAll('[data-evopick]').forEach(b => b.onclick = () => { const m = S.roster.find(x => x.key === b.dataset.evopick); if (m) { S.sumPage = 'info'; openMon(m); } });
    main.querySelectorAll('[data-evolve]').forEach(b => b.onclick = async () => {
      const m = S.roster.find(x => x.key === b.dataset.evolve); if (!m) return;
      const from = monName(m); evolveMon(m, +b.dataset.to); flash(`${from} evolved into ${E.sp(m.s).n}. Check its moves and ability.`); render(); await store.saveMon(m);
    });
    wireBattlePlan();
    wireTheater();
    wireLiveBlock(bi);
    if (!(tb && tb.route)) {
      on('#res-won', () => { S.resultForm = { g: g.first, fainted: [] }; render(); });
      on('#res-skip', () => { S.run.skipped = [...new Set((S.run.skipped || []).concat(g.first))]; S.focus = null; S.resultForm = null; S.run.at = null; render(); store.saveRun(); });
      on('#res-lost', () => openEndRun('wipe', D.bosses[bi]));
      main.querySelectorAll('[data-fainted]').forEach(c => c.onclick = () => { const F = S.resultForm, k = c.dataset.fainted; F.fainted = F.fainted.includes(k) ? F.fainted.filter(x => x !== k) : F.fainted.concat(k); render(); });
      on('#res-cancel', () => { S.resultForm = null; render(); });
      on('#res-save', () => logWin(g, bi, S.resultForm.fainted.slice()));
    }
    // one-on-one matchups and movesets once the page is up
    const key = planKey();
    setTimeout(() => {
      const box = $('#fight-more');
      if (box && S.screen === 'run' && S.planBoss === bi && planKey() === key) {
        const P = matchups();
        box.innerHTML = planExtrasHTML(P, true);
        wirePlan(P);
      }
    }, 30);
  }

  // ---------------- import from a save file ----------------
  const BADGES = ['Boulder Badge', 'Cascade Badge', 'Thunder Badge', 'Rainbow Badge', 'Soul Badge', 'Marsh Badge', 'Volcano Badge', 'Earth Badge'];
  /** The Pokémon read from a save, into the run: ones already in it updated (matched by the game's personality value), the
   *  rest added. (v135) One that fainted stays fainted: it's still in the save, and it used to be added again, alive.
   *  Returns { changed: the records, dead: how many were left as they are }. */
  function importMons(take) {
    const changed = [];
    let partyCount = 0, dead = 0;
    for (const t of take) {
      const same = t.pid ? S.roster.filter(r => r.pid === t.pid) : [];
      let m = same.find(r => r.box !== 'dead') || null;
      if (!m && same.length) { dead++; continue; }
      const fields = { s: t.s, lv: t.lv, nat: t.nat, ab: t.ab, it: t.it, mv: t.mv.slice(0, 4), nick: t.nick || (m && m.nick) || '', pid: t.pid };
      if (m) Object.assign(m, fields);
      else { m = Object.assign({ key: 'mon-' + uid(), met: 'Imported', ord: Date.now() + changed.length }, fields); S.roster.push(m); }
      m.box = t.box === 'party' && partyCount < 6 ? 'party' : (m.box === 'party' && t.box !== 'party' ? 'box' : t.box === 'party' ? 'box' : m.box || 'box');
      if (m.box === 'party') partyCount++;
      changed.push(m);
    }
    // anything else still marked as in the party goes to the box, so the party matches the game
    for (const r of S.roster) if (r.box === 'party' && !changed.includes(r)) r.box = 'box';
    return { changed, dead };
  }
  function openImport() {
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    const close = () => { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; };
    let parsed = null;
    function draw(msg) {
      const p = parsed;
      sheet.innerHTML = `<div class="inner"><div class="row"><h2 class="grow">Import from your save file</h2><button class="btn ghost" id="im-close">Close</button></div>
        <div class="card"><p class="small" style="margin:0">In My Boy!, save in-game, then export the save: menu → <b>Export save</b> (it makes a <b>.sav</b> file). Pick that file here. Nothing is uploaded: the file is read on your phone.</p>
          <div class="dropzone"><input type="file" id="im-file" accept=".sav,.srm,.sa1,application/octet-stream"><span class="note">Beta: Radical Red's save layout was read from the engine source, not yet checked against a real save. Check the preview before importing.</span></div>
          ${msg ? `<div class="banner">${esc(msg)}</div>` : ''}</div>
        ${p ? `<div class="card"><h3>Your party (${p.party.length})</h3>${p.party.map(m => { const sp = E.sp(m.s); return `<div class="slot">${icon(m.s, 'x2')}<div class="who"><b>${esc(m.nick ? m.nick + ' (' + sp.n + ')' : sp.n)}</b>
              <span class="small">Lv ${m.lv} · ${esc(natureText(m.nat))} · ${esc(m.ab || '')}${m.it ? ' · ' + esc(E.itemName(m.it)) : ''}</span>
              <span class="small muted">${m.mv.map(id => esc(E.mv(id) ? E.mv(id).f : '?')).join(', ')}</span></div>${m.maxHp ? `<div style="width:90px">${hpBar(100 * m.hp / m.maxHp)}</div>` : ''}</div>`; }).join('') || '<p class="muted small">No party Pokémon found.</p>'}
            <p class="small" style="margin:0">PC boxes: ${p.boxes.length} Pokémon. Badges: ${p.badges.length}.${p.bag ? ` Bag: ${p.bag.filter(x => tmOfItem(x.id) != null).length} TMs and ${p.bag.filter(x => tmOfItem(x.id) == null && (D.items[x.id] || {}).c).length} held items.` : ''}</p>
            ${p.bag ? '<label class="row small"><input type="checkbox" id="im-bag" checked> Also import your TMs and held items (beta)</label>' : ''}
            ${p.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
            <label class="row small"><input type="checkbox" id="im-boxes" ${p.boxes.length ? '' : 'disabled'}> Also import the ${p.boxes.length} Pokémon in your PC boxes</label>
            <label class="row small"><input type="checkbox" id="im-badges" checked ${p.badges.length ? '' : 'disabled'}> Mark the gyms of your ${p.badges.length} badges as beaten</label>
            <div class="row"><button class="btn primary" id="im-go">Import</button><span class="note">Pokémon already in the Coach are updated (matched by the game's personality value); the rest are added. Nothing is deleted.</span></div></div>` : ''}
      </div>`;
      $('#im-close').onclick = close;
      $('#im-file').onchange = async ev => {
        const f = ev.target.files[0]; if (!f) return;
        try { parsed = SR.read(await f.arrayBuffer()); draw(''); }
        catch (e) { parsed = null; draw(e.message || String(e)); }
      };
      const go = $('#im-go');
      if (go) go.onclick = async () => {
        if (S.example) { S.example = false; S.roster = []; }
        const { changed, dead } = importMons(p.party.map(m => Object.assign({}, m, { box: 'party' })).concat($('#im-boxes').checked ? p.boxes.map(m => Object.assign({}, m, { box: 'box' })) : []));
        if ($('#im-bag') && $('#im-bag').checked && p.bag) {
          const inCase = new Set(p.bag.map(x => tmOfItem(x.id)).filter(t => t != null));
          // (v158) and the ones your run had that the case doesn't are gone too
          S.run.tms = [...new Set((inCase.size ? [] : S.run.tms || []).concat([...inCase]))].sort((x, y) => x - y);
          // the save's TM case is the truth: TMs the Coach thought you'd picked up but your case doesn't have, you missed
          if (inCase.size) S.run.tmNo = [...tmsAuto()].filter(t => !inCase.has(t)).concat(S.run.tmNo || []).filter((t, k, a) => a.indexOf(t) === k).sort((x, y) => x - y);
          S.run.bag = [...new Set((S.run.bag || []).concat(p.bag.filter(x => tmOfItem(x.id) == null && (D.items[x.id] || {}).c).map(x => x.id)))];
        }
        if ($('#im-badges').checked) for (const k of p.badges) { const b = D.bosses.find(x => x.ms === BADGES[k]); if (b && !S.run.beaten.includes(b.i)) S.run.beaten.push(b.i); }
        close(); render();
        for (const m of S.roster) await store.saveMon(m);
        await store.saveRun();
        flash(`Imported ${changed.length} Pokémon from your save.${dead ? ` ${dead} that fainted ${dead === 1 ? 'stays' : 'stay'} in the graveyard.` : ''}`);
      };
    }
    draw('');
  }

