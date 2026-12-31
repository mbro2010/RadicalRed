/* Nuzlocke Coach UI (14 of 14): past runs, and boot.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- RUNS: the current run, starting over, past runs and the starter tier list ----------------
  const RESULT = { wipe: ['Wiped out', 'v-lose'], quit: ['Gave up', 'v-risky'], crash: ['Game crashed', 'v-ok'], win: ['Won', 'v-safe'] };
  const fmtDate = t => (t ? new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
  function lastBeatenMajor() {
    let last = null;
    for (const b of D.bosses) if (!b.route && S.run.beaten.includes(b.i) && (b.ms || b.cat === 'gym' || b.cat === 'e4' || b.cat === 'rival')) last = b;
    return last;
  }
  /** (Dec 13) The fight the run ended at: the trainer you're battling now or last lost to, else the next fight. */
  function endedAtBoss() {
    const B = GL.battle, L = GL.last;
    if (B && B.kind === 'trainer' && B.t && B.t.b) return B.t.b;
    if (L && L.kind === 'trainer' && L.result === 'lost' && L.t && L.t.b && Date.now() - L.at < 6 * 3600000) return L.t.b;
    return D.bosses[nextBoss()] || null;
  }
  function runSummary() {
    const enc = Object.values(S.run.enc || {});
    const last = lastBeatenMajor();
    return {
      milestones: milestonesDone(), cap: capNow(), beaten: S.run.beaten.length, lastBeaten: last ? last.n : null,
      caught: enc.filter(e => e && e.r === 'caught').length, missed: enc.filter(e => e && e.r === 'failed').length, areas: enc.length,
      alive: alive().length, fainted: S.roster.filter(m => m.box === 'dead').length, mode: modeNow(),
    };
  }
  function teamIcons(team) {
    return `<div class="team-icons">${team.map(m => `<span class="t" style="${m.box === 'dead' ? 'opacity:.45;filter:grayscale(1)' : ''}" title="${esc((E.sp(m.s) || {}).n || '')}">${icon(m.s) || esc((E.sp(m.s) || {}).n || '?')}<span>${m.box === 'dead' ? '✝' : 'Lv ' + m.lv}</span></span>`).join('')}</div>`;
  }
  let TIERS = null, tiersLoading = null;
  function loadTiers() {
    if (TIERS || tiersLoading) return tiersLoading;
    const want = modeNow();
    tiersLoading = fetch(want === 'normal' ? 'starters-normal.json' : 'starters.json').then(r => (r.ok ? r.json() : null)).then(v => { if (modeNow() !== want) return; TIERS = v; if (S.screen === 'runs' || S.screen === 'run') render(); }).catch(() => { TIERS = { error: true }; });
    return tiersLoading;
  }
  const TIER_COLORS = { S: '#e0523e', A: '#e8963a', B: '#e8c22c', C: '#5bb36a', D: '#5b8fd6' };
  /** (v90) What gear the ranking counted for a starter: its Mega, the held items and TMs its best sets used, and where
   *  it stood before gear was counted. */
  function gearRows(pick) {
    const g = pick.gear; if (!g) return '';
    const rows = [];
    if (g.mega) rows.push(`<dt>Mega</dt><dd>${esc(E.sp(g.mega.to).n)} with the ${esc(E.itemName(g.mega.stone) || 'Mega Stone')}, from the cap ${g.mega.cap} fights on (${g.mega.fights} fights)</dd>`);
    if (g.items.length) rows.push(`<dt>Held items</dt><dd>${g.items.map(([id, n]) => `${esc(E.itemName(id) || '?')} (${n} fight${n > 1 ? 's' : ''})`).join(', ')}</dd>`);
    if (g.tms.length) rows.push(`<dt>TMs it used</dt><dd>${g.tms.map(([id]) => esc(E.mv(id) ? E.mv(id).f : '?')).join(', ')}</dd>`);
    if (pick.was) rows.push(`<dt>Before gear</dt><dd>#${pick.was.rank}, tier ${esc(pick.was.tier)} (now #${pick.rank}, tier ${esc(pick.tier)})</dd>`);
    return rows.join('');
  }
  function tierListHTML(choose) {
    if (!TIERS) { loadTiers(); return '<div class="empty">Loading the starter tier list…</div>'; }
    if (TIERS.error || !TIERS.starters) return '<div class="empty">The starter tier list didn’t load.</div>';
    const pick = S.tierPick != null ? TIERS.starters.find(x => x.s === S.tierPick) : null;
    const byFirst = S.tierSort === 'first' && TIERS.starters[0].first != null;
    const firstRows = byFirst ? `<ol class="first-rank">${TIERS.starters.slice().sort((a, b) => b.first - a.first).map(x => {
        const ff = (x.fights || []).filter(f => f[5] != null);
        return `<li><button class="chipbtn" data-tier="${x.s}" aria-pressed="${S.tierPick === x.s}">${icon(x.s)}${esc(x.name)}</button><span class="small muted">${ff.map(f => `${esc(f[0])} ${(f[5] * f[4]).toFixed(1)}/${f[4]}`).join(' · ')}</span></li>`;
      }).join('')}</ol>` : '';
    const rows = byFirst ? firstRows : ['S', 'A', 'B', 'C', 'D'].map(t => {
      const list = TIERS.starters.filter(x => x.tier === t);
      if (!list.length) return '';
      return `<div class="tier"><span class="tl" style="background:${TIER_COLORS[t]}">${t}</span><div class="chips">${list.map(x =>
        `<button class="chipbtn" data-tier="${x.s}" aria-pressed="${S.tierPick === x.s}">${icon(x.s)}${esc(x.name)}</button>`).join('')}</div></div>`;
    }).join('');
    let detail = '';
    if (pick) {
      const bar = (v, label) => `<div class="small" style="display:grid;grid-template-columns:7.5em 1fr 3em;gap:6px;align-items:center"><span>${label}</span><div class="progress"><span style="width:${Math.max(0, Math.min(100, 100 * (v + 1) / 4))}%"></span></div><span class="num">${v.toFixed(2)}</span></div>`;
      const fightLine = f => `${esc(f.name)} (cap ${f.cap}): ${f.handles.toFixed(f.handles % 1 ? 1 : 0)} of ${f.size}`;
      detail = `<div class="card" style="box-shadow:none;border-width:2px">
        <div class="slot">${front(pick.stages[pick.stages.length - 1].s)}<div class="who"><b>#${pick.rank} ${esc(pick.name)} <span class="tag">tier ${pick.tier}</span></b>
          <span class="small">${pick.stages.map((st, k) => `${esc(E.sp(st.s).n)}${k ? ' (Lv ' + st.lv + ')' : ''}`).join(' → ')}</span>
          <div class="row" style="gap:4px">${typesHTML(pick.types)}<span class="small muted">Gen ${pick.gen} · ${esc(pick.type)} ball · final base total ${pick.bst}</span></div></div></div>
        ${pick.first != null ? bar(pick.first, 'First fights') : ''}${bar(pick.early, 'Early game')}${bar(pick.late, 'Rest of the run')}
        ${(pick.fights || []).some(f => f[5] != null) ? `<div class="small"><b>The first fights, alone</b> (one on one from full HP · against their whole team, no items):
          <ul class="first-fights">${(pick.fights || []).filter(f => f[5] != null).map(f => `<li><b>${esc(f[0])}</b> (cap ${f[1]}): beats ${(+f[3]).toFixed(f[3] % 1 ? 1 : 0)} of ${f[4]} one on one · knocks out ${(f[5] * f[4]).toFixed(1)} of ${f[4]} in a row</li>`).join('')}</ul>
          <span class="muted">Your catches have to cover the rest.</span></div>` : ''}
        <dl class="kv"><dt>Nature</dt><dd>${esc(pick.nature)} tested best (set it free with the Nature Change service)</dd>
          <dt>Ability</dt><dd>${esc(pick.ability || '—')}${pick.hidden ? ` · hidden: ${esc(pick.hidden)}` : ''}</dd>
          <dt>Rival</dt><dd>He takes the ${esc(pick.rival)} line, so his ${esc(pick.rival)} fights are the ones scored here</dd>
          <dt>Key moves</dt><dd>${pick.keyMoves.map(k => esc(E.mv(k.id) ? E.mv(k.id).f : '?') + (k.tm != null ? ' (TM)' : k.lv === 0 ? ' (on evolving)' : k.lv ? ` (Lv ${k.lv})` : '')).join(', ')}</dd>${gearRows(pick)}
          <dt>Best vs</dt><dd>${pick.best.map(fightLine).join('<br>')}</dd>
          <dt>Struggles vs</dt><dd>${pick.worst.map(fightLine).join('<br>')}</dd></dl>
        ${choose ? `<div class="row"><button class="btn primary" data-choose="${pick.s}">Choose ${esc(pick.name)}</button><span class="note">Then set the nature and ability you got.</span></div>` : ''}
      </div>`;
    }
    return `<div class="card"><p class="small" style="margin:0">All 27 starters Oak's Lab offers (the generation setting changes the three balls), ranked for ${esc(MODE_NAME[modeNow()])} from the game's data. Each one is tested at every major fight's level cap up to the Champion (${TIERS.fights} fights), evolved by level as it would be by then, with its best nature and its best moves${TIERS.gear ? ' from leveling and the TMs you can get by then, holding the best held item you can reach by then, and Mega Evolved once its Mega Stone is somewhere you can reach' : ' from leveling'}, one-on-one against each of the boss's Pokémon. The first fights (the rival, Falkner, Brock and Archer) are also played out whole, the starter alone against their whole team, and count 40%: a nuzlocke ends at its first wipe, and that's when your starter is most of your team. Tap one for details.</p>
      <div class="row small"><span class="seg" role="group" aria-label="Rank by"><button data-tiersort="run" aria-pressed="${!byFirst}">Whole run</button><button data-tiersort="first" aria-pressed="${byFirst}">First fights</button></span>${byFirst ? '<span class="muted">Their Pokémon knocked out in a row, alone, no items</span>' : ''}</div>
      ${rows}${detail}
      <p class="note" style="margin:0">Scores run from 3 (beats every boss Pokémon safely) to −1 (loses to all of them); one Pokémon alone rarely beats a whole boss team, so even the best sit near 1. TMs and tutors aren't assumed, so Pokémon that rely on them can do better than this.</p></div>`;
  }
  /** What your runs say: where you lose Pokemon, how each starter did, who you rely on, encounter luck, the AI check. */
  /** (v91) The prediction record: how often the trainer did what the Coach expected, for this version of the Coach (the
   *  one that counts: every version changes the AI), this run, and all older versions folded into one line. Misses
   *  shown are this version's, newest first. */
  function predictionRecordHTML(AC) {
    const ver = coachVer(), V = (AC.vers || {})[ver] || { n: 0, ok: 0 }, R = (AC.runs || {})[String(S.run.no || 0)];
    const pc = (a, b) => Math.round(100 * a / b);
    // older: everything not counted under this version (other versions, checks from before versions were kept, before v66)
    const old = { n: AC.n - V.n + ((AC.before && AC.before.n) || 0), ok: AC.ok - V.ok + ((AC.before && AC.before.ok) || 0) };
    const mine = (AC.misses || []).filter(c => c.ver === ver).slice(-3).reverse();
    return `<div><div class="lbl">Prediction record</div>
      <div class="small">${V.n ? `This version (${esc(ver)}): the trainer did what the Coach predicted <b>${V.ok} of ${V.n}</b> times (${pc(V.ok, V.n)}%).` : `No battles with this version (${esc(ver)}) yet: your next trainer battle starts its count.`}</div>
      ${R && R.n ? `<div class="small">This run: ${R.ok} of ${R.n} (${pc(R.ok, R.n)}%).</div>` : ''}
      ${mine.map(c => `<div class="small muted">Missed: ${c.boss ? esc(c.boss) + "'s " : ''}${esc(c.mon)} used ${esc(c.actual)}, the Coach predicted ${esc(c.predicted)}.</div>`).join('')}
      ${old.n > 0 ? `<div class="small muted">Older versions of the Coach, together: ${old.ok} of ${old.n} (${pc(old.ok, old.n)}%).</div>` : ''}
      ${V.n >= 10 && V.n - V.ok >= 3 ? '<div class="note">If you send me the misses, I can check them against the engine and tighten the AI.</div>' : ''}</div>`;
  }
  function insightsHTML() {
    const H = S.history || [];
    const AC = S.run.aiChecks ? aiTally() : null;
    if (!H.length && !(AC && (AC.n || AC.before))) return '';
    const parts = [];
    if (H.length) {
      const ms = H.map(h => (h.progress || {}).milestones || 0);
      const wins = H.filter(h => h.result === 'win').length;
      parts.push(`<div class="small">${H.length} finished run${H.length > 1 ? 's' : ''}: ${wins} won, average ${(ms.reduce((a, b) => a + b, 0) / H.length).toFixed(1)} of 16 milestones, best ${Math.max(...ms)}.</div>`);
      // where Pokemon fall
      const deaths = new Map(), ends = new Map();
      for (const h of H) {
        for (const m of h.team || []) if (m.box === 'dead') { const k = (m.died && m.died.before) || 'unknown'; deaths.set(k, (deaths.get(k) || 0) + 1); }
        if (h.result !== 'win' && h.endedAt) ends.set(h.endedAt, (ends.get(h.endedAt) || 0) + 1);
      }
      const top = [...deaths.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      if (top.length) parts.push(`<div><div class="lbl">Where your Pokémon fall</div>${top.map(([k, n]) => `<div class="small">${k === 'unknown' ? 'Unrecorded' : 'Before ' + esc(k)}: ${n} lost</div>`).join('')}</div>`);
      const topEnds = [...ends.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      if (topEnds.length) parts.push(`<div><div class="lbl">Runs ended at</div>${topEnds.map(([k, n]) => `<div class="small">${esc(k)}: ${n} run${n > 1 ? 's' : ''}</div>`).join('')}</div>`);
      // starters you used, against the tier list
      const st = new Map();
      for (const h of H) if (h.starter) { const x = st.get(h.starter) || { n: 0, ms: 0, wins: 0 }; x.n++; x.ms += (h.progress || {}).milestones || 0; if (h.result === 'win') x.wins++; st.set(h.starter, x); }
      if (st.size) {
        const tierOf = sid => (TIERS && TIERS.starters ? (TIERS.starters.find(t => t.s === sid) || {}).tier : null);
        parts.push(`<div><div class="lbl">Your starters</div>${[...st.entries()].sort((a, b) => b[1].ms / b[1].n - a[1].ms / a[1].n).map(([sid, x]) =>
          `<div class="slot">${icon(+sid)}<div class="who"><span class="small"><b>${esc(E.sp(+sid) ? E.sp(+sid).n : '?')}</b>${tierOf(+sid) ? ` · tier ${tierOf(+sid)}` : ''}</span><span class="small muted">${x.n} run${x.n > 1 ? 's' : ''}, average ${(x.ms / x.n).toFixed(1)} milestones${x.wins ? `, ${x.wins} won` : ''}</span></div></div>`).join('')}</div>`);
      }
      // who you rely on
      const used = new Map();
      for (const h of H) for (const m of h.team || []) { const k = E.sp(m.s) ? E.sp(m.s).g : m.s; const x = used.get(k) || { s: m.s, n: 0, alive: 0 }; x.n++; if (m.box !== 'dead') x.alive++; used.set(k, x); }
      const favs = [...used.values()].filter(x => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 6);
      if (favs.length) parts.push(`<div><div class="lbl">Pokémon you keep using</div><div class="team-icons">${favs.map(x => `<span class="t">${icon(x.s)}<span>${x.n} runs, ${Math.round(100 * x.alive / x.n)}% lived</span></span>`).join('')}</div></div>`);
      const caught = H.reduce((a, h) => a + ((h.enc || {}).caught || 0), 0), missed = H.reduce((a, h) => a + ((h.enc || {}).missed || 0), 0);
      if (caught + missed) parts.push(`<div class="small">Encounters: ${caught} caught, ${missed} missed (${Math.round(100 * caught / (caught + missed))}% caught).</div>`);
    }
    if (AC && (AC.n || AC.before)) parts.push(predictionRecordHTML(AC));
    return `<section class="section"><div class="head"><h2>Insights</h2></div><div class="card" style="gap:10px">${parts.join('')}</div></section>`;
  }
  function renderRuns() {
    const own = typeof cpRunsHTML === 'function' ? cpRunsHTML() : null;   // Coach plays (coach/bot.js): its own runs, on its own page
    const r = runSummary();
    const runNo = S.run.no || S.history.length + 1;
    const wins = S.history.filter(h => h.result === 'win').length;
    const best = S.history.slice().sort((a, b) => ((b.progress || {}).milestones || 0) - ((a.progress || {}).milestones || 0))[0];
    let html = `<section class="section"><div class="card rec"><div class="row"><h2 class="grow">Run #${runNo}</h2><span class="pill">${S.example ? 'example team' : 'started ' + fmtDate(S.run.started || (S.roster.length ? Math.min(...S.roster.map(m => m.ord || Date.now())) : null))}</span></div>
      <dl class="kv"><dt>Progress</dt><dd>${r.milestones} of 16 milestones · cap ${r.cap}${r.lastBeaten ? ` · last beat ${esc(r.lastBeaten)}` : ''}</dd>
        <dt>Encounters</dt><dd>${r.caught} caught, ${r.missed} missed, ${r.areas} areas done</dd>
        <dt>Team</dt><dd>${r.alive} alive, ${r.fainted} fainted</dd></dl>
      ${S.roster.length ? teamIcons(S.roster) : '<p class="small muted" style="margin:0">No Pokémon yet. Pick a starter below, or add one under Pokémon.</p>'}
      <div class="row"><button class="btn primary" id="run-end" ${S.example || (!S.roster.length && !S.run.beaten.length) ? 'disabled' : ''}>End this run…</button><button class="btn" data-go="run">Back to the run</button>
        <span class="note">Saves it to your history, then clears your party, boxes, encounters, beaten bosses and TMs for a fresh start. Your settings stay.</span></div></div></section>`;
    { const lc = lessonsCardHTML() + lrnCardHTML() + progressChartHTML(); if (lc) html += `<section class="section">${lc}</section>`; }
    html += insightsHTML();
    html += `<section class="section"><div class="head"><h2>Starter tier list</h2></div>${tierListHTML(false)}</section>`;
    html += `<section class="section"><div class="head"><h2>Past runs</h2>${S.history.length ? `<span class="muted small">${S.history.length} run${S.history.length > 1 ? 's' : ''} · ${wins} won${best && best.progress ? ` · furthest: ${best.progress.milestones} milestones (run #${best.no})` : ''}</span>` : ''}</div>
      ${S.history.length ? S.history.map(h => {
        const [label, cls] = RESULT[h.result] || ['Ended', 'v-ok'];
        const p = h.progress || {};
        const days = h.started && h.ended ? Math.max(1, Math.round((h.ended - h.started) / 86400000)) : null;
        const deaths = (h.team || []).filter(m => m.box === 'dead');
        return `<div class="card" data-hist="${esc(h.id)}"><div class="row"><b class="grow" style="font-family:var(--font-display);font-size:18px">Run #${h.no || '?'}</b><span class="tag">${h.mode === 'normal' ? 'Normal' : 'Hardcore'}</span><span class="verdict ${cls}">${label}</span></div>
          <div class="small">${fmtDate(h.started)} – ${fmtDate(h.ended)}${days ? ` · ${days} day${days > 1 ? 's' : ''}` : ''}${h.starter && E.sp(h.starter) ? ` · starter ${esc(E.sp(h.starter).n)}` : ''}</div>
          <dl class="kv"><dt>Reached</dt><dd>${p.milestones || 0} of 16 milestones · cap ${p.cap || '—'}${p.lastBeaten ? ` · last beat ${esc(p.lastBeaten)}` : ''}</dd>
            ${h.endedAt ? `<dt>Ended at</dt><dd>${esc(h.endedAt)}</dd>` : ''}
            <dt>Encounters</dt><dd>${(h.enc || {}).caught || 0} caught, ${(h.enc || {}).missed || 0} missed</dd>
            ${deaths.length ? `<dt>Lost</dt><dd>${deaths.map(m => `${esc((E.sp(m.s) || {}).n || '?')}${m.died && m.died.before ? ` (before ${esc(m.died.before)})` : ''}`).join(', ')}</dd>` : ''}
            ${h.notes ? `<dt>Notes</dt><dd>${esc(h.notes)}</dd>` : ''}</dl>
          ${teamIcons(h.team || [])}
          <div class="row"><button class="btn small ghost" data-delhist="${esc(h.id)}">Delete…</button></div></div>`;
      }).join('') : '<div class="empty">Finished runs show up here: how far you got, your team, who fell and where.</div>'}</section>`;
    if (own != null) html = own;
    html += runLogHTML() + battleLogsHTML();
    main.innerHTML = html;
    const end = $('#run-end'); if (end) end.onclick = () => openEndRun(alive().length ? 'quit' : 'wipe');
    const fl = $('#fl-load');
    if (fl) fl.onclick = async () => {
      S.fightLogs = 'loading'; renderRuns();
      try { S.fightLogs = await store.loadFights(); } catch (e) { S.fightLogs = { error: (e && e.code) || 'error' }; }
      if (S.screen === 'runs') renderRuns();
    };
    // (v94) the run log: loaded when you ask, with a button to copy it for a review
    const rl = $('#rl-load');
    if (rl) rl.onclick = async () => {
      S.runLogView = 'loading'; renderRuns();
      try { await runLogFlush(); S.runLogView = { ev: await store.loadRunLog(S.run.no || 0) }; } catch (e) { S.runLogView = { error: (e && e.code) || 'error' }; }
      if (S.screen === 'runs') renderRuns();
    };
    const rc = $('#rl-copy');
    if (rc) rc.onclick = () => { const pre = $('#rl-text'); if (pre && navigator.clipboard) navigator.clipboard.writeText(pre.textContent).then(() => flash('Copied the run log.'), () => flash('Couldn’t copy: select the text instead.')); };
    // a log's text is filled in when you open it (a long list stays light)
    main.querySelectorAll('details[data-fl]').forEach(el => el.addEventListener('toggle', () => {
      const pre = el.querySelector('pre'), d = Array.isArray(S.fightLogs) ? S.fightLogs.find(x => x.key === el.dataset.fl) : null;
      if (el.open && pre && d && !pre.textContent) pre.textContent = fightText(d);
    }));
    // replay a log through the simulator: the AI's picks, damage ranges, who moved first (replay.js)
    main.querySelectorAll('[data-flcheck]').forEach(b => b.onclick = () => {
      const d = Array.isArray(S.fightLogs) ? S.fightLogs.find(x => x.key === b.dataset.flcheck) : null;
      const out = b.closest('details').querySelector('.fl-check'); if (!d || !out || !RP) return;
      b.disabled = true; out.hidden = false; out.textContent = 'Replaying…';
      setTimeout(() => {
        let r = null;
        try { r = RP.check(d); } catch (e) { out.textContent = 'Couldn’t replay it: ' + (e && e.message ? e.message : e); b.disabled = false; return; }
        const lines = RP.details(r);
        out.innerHTML = `<p style="margin:4px 0">${esc(RP.summary(r))}</p>${lines.length ? `<ul style="margin:4px 0;padding-left:18px">${lines.slice(0, 30).map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : '<p class="muted" style="margin:4px 0">Everything matched.</p>'}
          <p class="note" style="margin:4px 0">Each turn is replayed from where the battle stood, as you reported it. "Its first pick" is what the boss AI as ported now does most often there; a damage range covers every damage roll, without critical hits you didn't report.</p>`;
        b.disabled = false;
      }, 30);
    });
    wireTiers();
    main.querySelectorAll('[data-delhist]').forEach(b => b.onclick = () => {
      if (b.dataset.armed) { const id = b.dataset.delhist; S.history = S.history.filter(h => h.id !== id); renderRuns(); store.deleteHist(id); return; }
      b.dataset.armed = '1'; b.textContent = 'Confirm delete'; b.classList.add('primary');
    });
  }
  /** (v94) Past runs → Run log: this run's events (plans, team changes, fights, faints, the card's calls), oldest first. */
  function runLogHTML() {
    const V = S.runLogView;
    let body;
    if (!V) body = `<div class="row"><button class="btn" id="rl-load">Show run log</button><span class="note">Everything around your battles this run, in order: plans made and dropped (and why), each planned change as you made it, team changes, the card's calls, fights and faints.</span></div>`;
    else if (V === 'loading') body = '<p class="small muted" style="margin:0">Loading…</p>';
    else if (V.error) body = `<p class="small" style="margin:0">Couldn’t load it (${esc(V.error)}).</p>`;
    else body = `<div class="row"><button class="btn small" id="rl-copy">Copy</button><span class="note">${V.ev.length} events this run.</span></div><pre class="fightlog" id="rl-text">${esc(runLogText(V.ev, S.run.no || 0))}</pre>`;
    return `<section class="section"><div class="head"><h2>Run log</h2></div><div class="card">${body}<p class="small muted" style="margin:0">${trackLine()}</p></div></section>`;
  }
  const FIGHT_RESULT = { won: 'won', lost: 'lost', draw: 'draw (a loss)', ended: 'left unfinished', open: 'in progress', caught: 'caught', ran: 'ran', fled: 'it fled' };
  /** Past runs: your saved battle logs, loaded when you ask, newest first; each opens to its turn-by-turn text. */
  function battleLogsHTML() {
    const F = S.fightLogs;
    let body;
    if (!F) body = `<div class="row"><button class="btn" id="fl-load">Show battle logs</button><span class="note">Every battle you play live in the Coach is saved here turn by turn: what both sides did, what the Coach expected, HP after each turn.</span></div>`;
    else if (F === 'loading') body = '<p class="small muted" style="margin:0">Loading…</p>';
    else if (F.error) body = `<p class="small" style="margin:0">Couldn’t load them (${esc(F.error)}).</p>`;
    else if (!F.length) body = '<p class="small muted" style="margin:0">No battle logs yet. Play a fight live in the Coach and every turn you report is saved here.</p>';
    else body = F.map(d => `<details data-fl="${esc(d.key)}"><summary class="small"><b>${esc(d.fight || '?')}</b> · run #${esc(d.run || '?')} · ${fmtDate(d.started)} · ${(d.turns || []).length} turn${(d.turns || []).length === 1 ? '' : 's'} · ${esc(FIGHT_RESULT[d.result] || d.result || '')}</summary>${RP && !d.wild && !d.scripted ? `<div class="row"><button class="btn small" data-flcheck="${esc(d.key)}">Check against the simulator</button></div><div class="small fl-check" hidden></div>` : ''}<pre class="fightlog"></pre></details>`).join('');
    return `<section class="section"><div class="head"><h2>Battle logs</h2>${Array.isArray(F) && F.length ? `<span class="muted small">${F.length} saved</span>` : ''}</div><div class="card">${body}</div></section>`;
  }
  function wireTiers() {
    main.querySelectorAll('[data-tier]').forEach(b => b.onclick = () => { S.tierPick = S.tierPick === +b.dataset.tier ? null : +b.dataset.tier; render(); });
    main.querySelectorAll('[data-tiersort]').forEach(b => b.onclick = () => { S.tierSort = b.dataset.tiersort; render(); });
    main.querySelectorAll('[data-choose]').forEach(b => b.onclick = () => {
      const sid = +b.dataset.choose;
      openEditor(null, { s: sid, lv: 5, met: 'Starter', onSave: m => { S.run.starter = sid; if (!S.run.started) S.run.started = Date.now(); S.tierPick = null; store.saveRun(); celebrateCatch(m.s, 'starter'); } });
    });
  }
  /** End the run: how it ended and where, saved to your history; the next run starts fresh. at: the fight it ended at. */
  function openEndRun(preset, at) {
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    const close = () => { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; };
    let result = preset || 'wipe';
    const nb = at || endedAtBoss();
    const majors = D.bosses.filter(b => !b.route && (b.ms || b.cat === 'gym' || b.cat === 'e4' || b.cat === 'rival')).filter((b, k, arr) => k === arr.findIndex(x => x.n === b.n && x.cap === b.cap));
    function draw() {
      const r = runSummary();
      const no = S.run.no || S.history.length + 1;
      sheet.innerHTML = `<div class="inner"><div class="row"><h2 class="grow">Start run #${no + 1}</h2><button class="btn ghost" id="er-close">Cancel</button></div>
        <div class="card"><div class="lbl">How did run #${no} end?</div>
          <span class="seg" role="group" aria-label="Result">${Object.entries(RESULT).map(([k, [l]]) => `<button data-res="${k}" aria-pressed="${result === k}">${l}</button>`).join('')}</span>
          <div class="field"><label for="er-at">Where</label><select id="er-at" class="inline">
            <option value="">—</option>
            ${(nb && !majors.some(b => b.n === nb.n && b.cap === nb.cap) ? [nb] : []).concat(majors).map(b => `<option value="${esc(b.n)} (cap ${b.cap})" ${b.n === nb.n && b.cap === nb.cap ? 'selected' : ''}>${esc(b.n)} (${esc(b.cls)}, cap ${b.cap})</option>`).join('')}
            <option value="A route or wild battle">A route or wild battle</option><option value="Somewhere else">Somewhere else</option></select></div>
          <div class="field"><label for="er-notes">Notes (optional)</label><textarea id="er-notes" rows="3" style="padding:8px 10px;border-radius:10px;border:1px solid var(--line);background:var(--surface)" placeholder="What went wrong, what to try next time"></textarea></div>
          <p class="small" style="margin:0">Run #${no} goes into your history: ${r.milestones} milestones, cap ${r.cap}, ${S.roster.length} Pokémon (${r.fainted} fainted), ${r.caught} catches. Run #${no + 1} starts right away with the same rules, at choosing your starter.</p>
          <div class="row"><button class="btn primary" id="er-go">Save run #${no} and start run #${no + 1}</button></div></div></div>`;
      $('#er-close').onclick = close;
      sheet.querySelectorAll('[data-res]').forEach(b => b.onclick = () => { result = b.dataset.res; const n = $('#er-notes').value, at = $('#er-at').value; draw(); $('#er-notes').value = n; $('#er-at').value = at; });
      $('#er-go').onclick = async () => {
        const btn = $('#er-go'); btn.disabled = true; btn.textContent = 'Saving…';
        await endRun(result, $('#er-at').value, $('#er-notes').value.trim());
        S.run.started = Date.now();          // the next run starts now: straight to choosing a starter
        await store.saveRun();
        close(); go('run'); scrollToNow();
        celebrate(`<div class="cele-kicker">Run #${S.run.no} begins!</div><div class="cele-sub">Run #${S.run.no - 1} is in your history. Now choose your starter.</div>`, 2600, 'is-start');
      };
    }
    draw();
  }
  /** Closes the run cleanly (v53): what the game was doing is forgotten first (the Coach stops battling, following
   *  starts over), the run goes into the history, and the next one starts empty. The layout calls it between stopping
   *  the game and starting a new one at the title screen (play.js resetToTitle), so nothing of the old game reaches
   *  the new run. fresh: the new run has started (New run) rather than only the old one ended (End run). */
  async function closeRun(result, endedAt, fresh) {
    if (GL.pilot) pilotStop('');
    if (GL.candy) candyEnd('stop');
    if (GL.setup || GL.setupLvl) setupStop();
    GL.candyOffer = null;
    resetLive(true);
    GL.area = null; GL.notes = []; GL.ask = null;
    await endRun(result, endedAt, '');
    if (fresh) S.run.started = Date.now();
    await store.saveRun();
  }
  /** A run started while the last run's game was still up (v52 and before) took that game's team as its own: every
   *  Pokémon "From your game", the species the run before ended with, nothing beaten, started within a minute of the
   *  last run's end. Those runs are emptied (v53); the run before keeps its own record. Returns the fixed entries. */
  function mixedRunFixes(history) {
    const byEnd = history.slice().sort((a, b) => (a.ended || 0) - (b.ended || 0)), out = [];
    for (let i = 1; i < byEnd.length; i++) {
      const h = byEnd[i], prev = byEnd[i - 1], team = h.team || [];
      if (h.fixed || !team.length || !prev.ended || !h.started || h.started < prev.ended || h.started - prev.ended > 60000) continue;
      if ((h.progress && h.progress.beaten) || !team.every(m => /^From your game$/i.test(m.met || ''))) continue;
      const left = (prev.team || []).map(m => m.s);
      if (!team.every(m => { const k = left.indexOf(m.s); if (k < 0) return false; left.splice(k, 1); return true; })) continue;
      out.push(Object.assign({}, h, { team: [], starter: null, enc: { caught: 0, missed: 0, areas: 0 },
        fixed: `v53: emptied; its team was run #${prev.no}'s, copied in from the game still on screen` }));
    }
    return out;
  }
  /** On load: empty such runs (saved by the app, so the account's record is put right once). */
  function fixMixedRuns() {
    if (S.example || !S.history.length) return;
    for (const h of mixedRunFixes(S.history)) {
      const i = S.history.findIndex(x => x.id === h.id); if (i < 0) continue;
      S.history[i] = h; store.saveHist(h);
      flash(`Run #${h.no} had the run before's team copied in by mistake. It's empty now; that team stays with the run before.`);
    }
  }
  async function endRun(result, endedAt, notes) {
    const r = runSummary();
    const no = S.run.no || S.history.length + 1;
    const starter = S.run.starter || (S.roster.find(m => /starter/i.test(m.met || '')) || {}).s || null;
    const h = {
      id: uid(), no, result, endedAt: endedAt || '', notes: notes || '', starter,
      started: S.run.started || (S.roster.length ? Math.min(...S.roster.map(m => m.ord || Date.now())) : Date.now()), ended: Date.now(),
      progress: { milestones: r.milestones, cap: r.cap, beaten: r.beaten, lastBeaten: r.lastBeaten }, mode: r.mode,
      enc: { caught: r.caught, missed: r.missed, areas: r.areas },
      // (Dec 13) each area's encounter by name: caught, missed (failed) or skipped, and the species
      encList: Object.entries(S.run.enc || {}).filter(([, e]) => e).map(([area, e]) => ({ area, r: e.r || null, s: e.s != null ? e.s : null })),
      team: S.roster.map(m => ({ s: m.s, lv: m.lv, nick: m.nick || '', box: m.box, met: m.met || '', died: m.died || null })),
    };
    // (v91) what this run teaches, kept in the memo for the next runs; the card shows them
    try { const wb = h.result !== 'win' ? endedAtBoss() : null; lrnKeepYours(h, wb); h.lessons = learnFromRun(h, wb && !wb.route ? wb : null, h.started).map(x => x.key); } catch (e) { h.lessons = []; }
    S.history = [h].concat(S.history);
    await store.saveHist(h);
    const keys = S.roster.map(m => m.key);
    S.roster = [];
    S.run = newRun(no + 1, S.run);
    if (S.live) dropLive('ended');
    S.focus = null; S.resultForm = null; S.openStep = null; S.extraArea = null; S.openChapters = new Set(); lastNow = null;
    S.plans = {}; planCache = { key: '', plan: null }; S.planBoss = null; S.tierPick = null;
    S.battle = { boss: null, them: 0, me: null, themHp: 100, meHp: 100, themBoost: {}, meBoost: {}, weather: 'auto', themStatus: '', meStatus: '' };
    for (const k of keys) await store.deleteMon(k);
    await store.saveRun();
  }

  /** Regular trainers on each route become plannable fights after the bosses (they never count as progress). */
  function addRouteTrainers() {
    D.routeStart = D.bosses.length;
    const trials = new Set(((D.side && D.side.trials) || []).map(t => t.tr));   // a trial's trainer battles with the trial's team, not its own
    for (const [tid, t] of Object.entries(D.trainers || {})) {
      if (trials.has(+tid)) continue;
      const party = t.party.filter(m => E.sp(m.s)).map(m => ({ s: m.s, lv: m.lv, rel: m.rel, iv: m.iv || [31, 31, 31, 31, 31, 31], ev: m.ev || null,
        nat: m.nat != null ? m.nat : 0, ab: m.ab || E.sp(m.s).a[0], abr: m.abr || undefined, it: m.it || null, mv: (m.mv || []).filter(id => E.mv(id)) }));
      if (!party.length) continue;
      D.bosses.push({ i: D.bosses.length, id: +tid, n: t.n, cls: t.cls, cat: 'trainer', dbl: t.dbl, cap: null, party, route: true, areas: t.a, ai: t.ai, wx: t.wx, way: t.way || 0 });
    }
    const mw = towerMarowak(); if (mw) D.bosses.push(Object.assign({ i: D.bosses.length }, mw));
  }
  /** (v108, fix 9) The Pokémon Tower's Marowak: the scripted battle at the top (no running, no Poké Balls), as the game had
   *  it in two runs' battle logs at cap 56: Marowak-Alola Lv 58, Jolly, Bone Zone, Thick Club, all IVs 31, 252 HP EVs,
   *  and +1 in every stat from the first turn (startBoosts). Planned like a trainer you can't walk past on the tower; done
   *  once beaten (S.run.tr['tower-marowak'], which the live battle sets). null if the data lacks any of it. (v116) It
   *  runs the basic AI (ai: 1): the game's GetAIFlags gives a scripted wild battle flags 1 (ai.js tryToKill). */
  const TOWER_MAROWAK = 'tower-marowak';
  function towerMarowak() {
    const byName = (list, n) => { const x = list.find(m => m && (m.f === n || m.n === n)); return x ? (x.i != null ? x.i : list.indexOf(x)) : null; };
    const mv = ['Bonemerang', 'Shadow Bone', 'Fire Punch', 'Thunder Punch'].map(n => byName(D.moves || [], n));
    const it = +Object.keys(D.items || {}).find(k => D.items[k].n === 'Thick Club') || null, nat = (D.natures || []).findIndex(x => x.n === 'Jolly');
    const sp = E.sp(1039);
    if (!sp || sp.n !== 'Marowak-Alola' || mv.some(id => id == null || !E.mv(id)) || !it || nat < 0 || !D.areas.some(a => a.n === 'Pokémon Tower')) return null;
    return { id: TOWER_MAROWAK, n: 'Marowak', cls: 'Ghost', cat: 'trainer', dbl: 0, cap: null, route: true, scripted: true, areas: ['Pokémon Tower'], ai: 1, wx: null, way: 1,
      party: [{ s: 1039, lv: 58, rel: null, iv: [31, 31, 31, 31, 31, 31], ev: [252, 0, 0, 0, 0, 0], nat, ab: 'Bone Zone', it, mv,
        startBoosts: { atk: 1, def: 1, spa: 1, spd: 1, spe: 1 } }] };
  }

  /** (Dec 13, v62, from in-game battle logs) Viridian Forest's boss is Lass Anne, not Bug Catcher Sammy. The data
   *  had Sammy (trainer 104) as the forest's boss with a made-up hard team; in the game he has one Lv 9 Grubbin (his
   *  regular team, np), and Lass Anne (trainer 4: Stufful, Clefairy with a Life Orb, Audino) is the fight that stands in
   *  your way and gives the Infinite Repel. Anne takes Sammy's boss slot (same index, milestone and cap), and Sammy
   *  becomes a regular trainer there with his real team. Runs that beat "boss 4" beat the forest's boss either way. */
  function fixBossData(D) {
    pairDoubles(D);
    const b = D.bosses.find(x => x.id === 104 && x.n === 'Sammy' && !x.route), anne = (D.trainers || {})['4'];
    if (!b || !anne || anne.n !== 'Anne') return;
    const sammy = (b.np && b.np.length ? b.np : b.party).map(m => Object.assign({}, m));
    Object.assign(b, { id: 4, n: 'Anne', cls: 'Lass', party: anne.party.map(m => Object.assign({}, m)), np: null, dbl: anne.dbl || 0, ndbl: anne.dbl || 0, ai: anne.ai || 7, way: anne.way || 1 });
    delete D.trainers['4'];   // no second Anne among the route trainers
    if (!D.trainers['104']) D.trainers['104'] = { n: 'Sammy', cls: 'Bug Catcher', dbl: 0, a: (b.loc || ['Viridian Forest']).slice(), party: sammy, ai: 7 };
  }

  /** (Dec 13, v63/v64, from in-game battle logs) On the S.S. Anne two pairs of trainers battle you together,
   *  each pair as one double battle: Lass Ann (126) with Gentleman Brooks (482), and Sailor Edmond (134) with Sailor
   *  Trevor (135). The data had them as four single battles. The first trainer's boss becomes the double with both
   *  teams (leads first: the first trainer's, then the partner's), each Pokemon marked with its trainer (tr 0 or 1) so
   *  the simulator refills each slot from its own trainer's Pokemon only; the partner's own entry leaves the fight list
   *  (it stays in the table so saved runs' boss numbers hold). */
  // (v83, from a battle log) Silph Co.'s Rocket Admins Archer (53) and Ariana (54) battle you together, with Brendan on your side
  // (v128) and with Brendan's team on your side: you bring three, he brings his three (trainer 55 in the game's own party
  // tables, the same in both modes), and the game's AI plays his. Levels as the game has them (rel null).
  const BRENDAN_SILPH = { n: 'Brendan', cls: 'PkMn Trainer', bring: 3, party: [
    { s: 312, lv: 55, rel: null, iv: [31, 31, 31, 31, 31, 31], nat: 15, ab: 'Intimidate', it: 147, mv: [362, 459, 202, 78] },
    { s: 372, lv: 55, rel: null, iv: [31, 31, 31, 31, 31, 31], nat: 10, ab: 'Punk Rock', it: 217, mv: [53, 57, 374, 304] },
    { s: 279, lv: 55, rel: null, iv: [31, 30, 31, 30, 31, 30], nat: 10, ab: 'Unburden', it: 554, mv: [72, 225, 374, 237] }] };
  // (v165) Giovanni in Cerulean Cave, alone against you and Lance (trainer 39 in the same tables, the same in both modes)
  const LANCE_CAVE = { n: 'Lance', cls: 'Champion', bring: 3, party: [
    { s: 1179, lv: 83, rel: null, iv: [31, 31, 31, 31, 31, 31], nat: 11, ab: 'Clear Body', it: 213, mv: [615, 685, 85, 53] },
    { s: 536, lv: 83, rel: null, iv: [31, 31, 31, 31, 31, 31], nat: 15, ab: 'Telepathy', it: 711, mv: [692, 370, 449, 53] },
    { s: 397, lv: 82, rel: null, iv: [31, 31, 31, 31, 31, 31], nat: 11, ab: 'Intimidate', it: 569, mv: [38, 358, 53, 304] }] };
  const DOUBLE_PAIRS = [[126, 'Ann', 482, 'Brooks'], [134, 'Edmond', 135, 'Trevor'], [53, 'Archer', 54, 'Ariana', BRENDAN_SILPH]];
  function pairDoubles(D) {
    const cave = D.bosses.find(x => x.id === 69 && x.n === 'Giovanni' && !x.route);
    if (cave && !cave.ally) Object.assign(cave, { dbl: 1, ndbl: 1, bring: LANCE_CAVE.bring, ally: { n: LANCE_CAVE.n, cls: LANCE_CAVE.cls, party: LANCE_CAVE.party.map(m => Object.assign({}, m)) } });
    for (const [ia, na, ib, nb, ally] of DOUBLE_PAIRS) {
      const a = D.bosses.find(x => x.id === ia && x.n === na && !x.route), b = D.bosses.find(x => x.id === ib && x.n === nb && !x.route);
      if (!a || !b || a.dbl || a.ndbl) continue;
      const both = (p, q) => {
        if (!(p && p.length) || !(q && q.length)) return p;
        const A = p.map(m => Object.assign({}, m, { tr: 0 })), B = q.map(m => Object.assign({}, m, { tr: 1 }));
        return [A[0], B[0], ...A.slice(1), ...B.slice(1)];
      };
      const hard = both(a.party, b.party), norm = a.np && a.np.length && b.np && b.np.length ? both(a.np, b.np) : null;
      Object.assign(a, { party: hard, np: norm, dbl: 1, ndbl: 1, with: `${b.cls} ${b.n}`, v: a.v || b.v, nv: a.nv || b.nv });
      if (ally) Object.assign(a, { ally: { n: ally.n, cls: ally.cls, party: ally.party.map(m => Object.assign({}, m)) }, bring: ally.bring });
      Object.assign(b, { route: true, areas: [], partOf: a.i });   // fought only alongside its partner
    }
  }

  // ---------------- (v91) lessons from each run, the progress chart ----------------
  /** Lessons the Coach takes from a run when it ends (player's ask, Dec 12: "lessons learned" card after each run, applied to the
   *  next run automatically, each one droppable). They live in the run memo, so they go into every new run with it:
   *  - wall: the fight that ended a run. The threat check for that boss opens with it in the next runs.
   *  - killer: a Pokémon's move that took yours. The threat check for any boss with that Pokémon names it, and who
   *    in your party resists it.
   *  - habit: what a trainer's Pokémon did when the Coach guessed something else (the v87 memory). The Coach already
   *    expects these; dropping one takes it out of that memory too.
   *  At most LESSON_MAX, newest first; the same lesson again counts up instead of repeating. */
  const LESSON_MAX = 12;
  function lessonsOf() { const M = memoOf(); if (!Array.isArray(M.lessons)) M.lessons = []; return M.lessons; }
  /** "Marowak's Bonemerang (critical hit)" → { mon, move }; null for anything else (poison, recoil, a fall with no record). */
  function causeOf(c) { const m = /^(.+?)'s (.+?)(?: \(critical hit\))?$/.exec(String(c || '')); return m ? { mon: m[1], move: m[2] } : null; }
  let MOVE_IDS = null;
  const moveIdByName = n => { if (!MOVE_IDS) { MOVE_IDS = new Map(); for (const m of D.moves || []) if (m && m.f) MOVE_IDS.set(m.f.toLowerCase(), m.i); } return MOVE_IDS.get(String(n || '').toLowerCase()) || null; };
  /** What run h (just ended; wall: the boss it ended at, or null) teaches. Merges them into the memo's lessons and
   *  returns the new or counted-up ones, for the card. */
  function learnFromRun(h, wall, sinceAt) {
    const found = [], mode = h.mode || modeNow();
    if (wall && h.result !== 'win') found.push({ k: 'wall', key: `wall:${mode}:${wall.id}`, mode, tid: wall.id, boss: `${wall.cls ? wall.cls + ' ' : ''}${wall.n}` });
    const kills = new Map();
    for (const m of h.team || []) {
      if (m.box !== 'dead' || !m.died) continue;
      const c = causeOf(m.died.cause); if (!c) continue;
      const key = `killer:${c.mon.toLowerCase()}:${c.move.toLowerCase()}`;
      const x = kills.get(key) || { k: 'killer', key, mon: c.mon, move: c.move, took: [], before: m.died.before || '' };
      x.took.push(E.sp(m.s) ? E.sp(m.s).n : '?'); kills.set(key, x);
    }
    found.push(...[...kills.values()].sort((a, b) => b.took.length - a.took.length).slice(0, 3));
    // the habits this run added: the most-seen two
    const M = memoOf(), hs = [];
    for (const [hk, T] of Object.entries(M.habits || {})) {
      if ((M.at[hk] || 0) < (sinceAt || 0)) continue;
      const tid = +hk.split(':')[1], b = D.bosses.find(x => x.id === tid);
      for (const [mon, H] of Object.entries(T || {})) for (const [move, n] of Object.entries(H || {})) if (n >= 2) hs.push({ k: 'habit', key: `habit:${hk}:${mon}:${move}`, hk, mon, move, seen: n, boss: b ? `${b.cls ? b.cls + ' ' : ''}${b.n}` : '' });
    }
    found.push(...hs.sort((a, b) => b.seen - a.seen).slice(0, 2));
    const L = lessonsOf(), out = [];
    for (const f of found) {
      const had = L.find(x => x.key === f.key);
      if (had) { had.n = (had.n || 1) + 1; had.run = h.no; had.at = Date.now(); if (f.took) had.took = f.took; if (f.seen) had.seen = f.seen; out.push(had); }
      else { const x = Object.assign({ n: 1, run: h.no, at: Date.now() }, f); L.unshift(x); out.push(x); }
    }
    L.sort((a, b) => (b.at || 0) - (a.at || 0));
    if (L.length > LESSON_MAX) L.length = LESSON_MAX;
    return out;
  }
  /** One lesson in words (HTML-escaped), and what the Coach does with it. */
  function lessonText(x) {
    const times = x.n > 1 ? ` (${x.n} runs)` : '';
    if (x.k === 'wall') return `<b>${esc(x.boss)}</b> ended run #${esc(String(x.run))}${times}. Its threat check now opens with that, so you see which of their Pokémon to answer before you go in.`;
    if (x.k === 'killer') return `<b>${esc(x.mon)}'s ${esc(x.move)}</b> took ${esc((x.took || []).join(' and ') || 'one of yours')}${x.before ? ` (before ${esc(x.before)})` : ''}${times}. Any boss with a ${esc(x.mon)} now names it in the threat check, with who in your party resists it.`;
    if (x.k === 'habit') return `<b>${esc(x.mon.replace(/\b\w/g, c => c.toUpperCase()))}</b>${x.boss ? ` (${esc(x.boss)})` : ''} used ${esc(x.move)} ${x.seen} times when the Coach guessed something else. The Coach now expects it.`;
    return '';
  }
  /** Drop one lesson (and, for a habit, that habit in the Coach's memory). */
  function dropLesson(key) {
    const L = lessonsOf(), i = L.findIndex(x => x.key === key); if (i < 0) return false;
    const x = L[i]; L.splice(i, 1);
    if (x.k === 'habit') { const T = (memoOf().habits || {})[x.hk], H = T && T[x.mon]; if (H) { delete H[x.move]; if (!Object.keys(H).length) delete T[x.mon]; } }
    return true;
  }
  /** The card: the lessons from the run that just ended (first, with its number), then the others still in use. */
  function lessonsCardHTML() {
    if (S.example) return '';
    const L = (S.run.memo && Array.isArray(S.run.memo.lessons)) ? S.run.memo.lessons : [];
    if (!L.length) return '';
    const lastNo = (S.run.no || 1) - 1, fresh = L.filter(x => x.run === lastNo), rest = L.filter(x => x.run !== lastNo);
    const row = x => `<li><span>${lessonText(x)}</span> <button class="btn small ghost" data-lesson="${esc(x.key)}">Drop</button></li>`;
    return `<section class="card lessons"><div class="lbl">${fresh.length ? `Lessons from run #${lastNo}` : 'Lessons the Coach is using'}</div>
      ${fresh.length ? `<ul class="small" style="margin:0;padding-left:1.1em">${fresh.map(row).join('')}</ul>` : ''}
      ${rest.length ? `${fresh.length ? '<div class="small muted">From earlier runs, still in use:</div>' : ''}<ul class="small" style="margin:0;padding-left:1.1em">${rest.map(row).join('')}</ul>` : ''}
      <p class="small muted" style="margin:0">The Coach uses these in your next runs on its own. Drop any you don't want.</p></section>`;
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-lesson]'); if (!b) return;
    e.preventDefault();
    if (!dropLesson(b.dataset.lesson)) return;
    flash('Dropped. The Coach won’t use that lesson.');
    if (typeof NXP !== 'undefined' && NXP.tab === 'end' && typeof nxTab === 'function') nxTab('end'); else render();
    await store.saveRun();
  });
  /** The threat check's lines from lessons, for boss bi against its team (plan.js). */
  function lessonLines(bi, team) {
    const L = (S.run.memo && Array.isArray(S.run.memo.lessons)) ? S.run.memo.lessons : [];
    if (!L.length) return [];
    const b = D.bosses[bi], out = [], mode = modeNow();
    const wall = L.find(x => x.k === 'wall' && x.mode === mode && x.tid === b.id);
    if (wall) out.push(`<li class="warn">This fight ended run #${esc(String(wall.run))}${wall.n > 1 ? ` (and ${wall.n - 1} run${wall.n > 2 ? 's' : ''} before)` : ''}. Check that each of their Pokémon below has an answer before you go in.</li>`);
    const names = new Set((team || []).map(t => E.plainName(E.sp(t.s) ? E.sp(t.s).n : '')));
    const pt = party();
    for (const x of L.filter(x => x.k === 'killer' && names.has(E.plainName(x.mon)))) {
      const mv = E.mv(moveIdByName(x.move)), type = mv && mv.t;
      let who = '';
      if (type && pt.length) {
        const res = pt.filter(r => { const f = capForm(r); const sp = E.sp(f.s || r.s); return sp && E.typeEff(type, sp.t) < 1; }).map(monShort);
        who = res.length ? ` In your party, ${res.slice(0, 2).map(esc).join(' and ')} ${res.length > 1 ? 'resist' : 'resists'} it.` : ` Nobody in your party resists ${esc(type)} moves.`;
      }
      out.push(`<li class="warn">Last time, <b>${esc(x.mon)}'s ${esc(x.move)}</b> took ${esc((x.took || []).join(' and ') || 'one of yours')}.${who}</li>`);
    }
    return out;
  }
  /** (v91) How far each run got, boss by boss: one row per run (this one first, then the last 11), one square per
   *  milestone in order, filled when beaten, the one it ended at marked. */
  function progressChartHTML() {
    const ms = [];
    for (const b of D.bosses) if (b.ms && !b.route && ms[b.mi] == null) ms[b.mi] = b;
    const list = ms.filter(Boolean), N = list.length;
    if (!N) return '';
    const rows = [{ no: S.run.no || S.history.length + 1, k: milestonesDone(), now: true }]
      .concat(S.history.slice(0, 11).map(h => ({ no: h.no, k: (h.progress || {}).milestones || 0, result: h.result, endedAt: h.endedAt || '' })));
    if (rows.length < 2 && !rows[0].k) return '';
    const cell = (r, i) => {
      const done = i < r.k, end = !r.now && r.result !== 'win' && i === r.k;
      const b = list[i], tip = `${b.n}${/Badge/.test(b.ms) ? ' · ' + b.ms : ''}`;
      const bg = done ? 'var(--safe)' : end ? 'var(--lose)' : r.now && i === r.k ? 'var(--ok-soft)' : 'var(--chip)';
      return `<span title="${esc(tip)}" style="display:inline-block;width:12px;height:14px;border-radius:2px;background:${bg};${r.now && i === r.k ? 'outline:2px solid var(--ok);outline-offset:-2px;' : ''}"></span>`;
    };
    const tail = r => r.now ? `now: next is ${esc(list[Math.min(r.k, N - 1)].n)}` : r.result === 'win' ? 'won' : `ended at ${esc(r.endedAt || (list[r.k] || list[N - 1]).n)}`;
    const ends = new Map(); for (const r of rows) if (!r.now && r.result !== 'win') { const n = (list[r.k] || list[N - 1]).n; ends.set(n, (ends.get(n) || 0) + 1); }
    const wall = [...ends.entries()].sort((a, b) => b[1] - a[1])[0];
    const best = rows.slice(1).sort((a, b) => b.k - a.k)[0];
    const marks = list.map((b, i) => (i % 4 === 0 ? `<span style="display:inline-block;width:${4 * 14 - 2}px;font-size:10px" class="muted">${esc(b.n)}</span>` : '')).join('');
    return `<section class="card run-chart"><div class="lbl">How far each run got</div>
      <div style="overflow-x:auto"><div style="display:grid;grid-template-columns:auto auto 1fr;gap:4px 8px;align-items:center;min-width:max-content">
        <span></span><span style="display:flex;gap:2px;white-space:nowrap">${marks}</span><span></span>
        ${rows.map(r => `<span class="small num"${r.now ? ' style="font-weight:700"' : ''}>#${esc(String(r.no))}</span><span style="display:flex;gap:2px">${list.map((b, i) => cell(r, i)).join('')}</span><span class="small muted">${r.k} of ${N} · ${tail(r)}</span>`).join('')}
      </div></div>
      <p class="small muted" style="margin:0">Green: beaten · red: where the run ended · outlined: your next milestone.${best ? ` Furthest: run #${esc(String(best.no))} (${best.k} of ${N}).` : ''}${wall && wall[1] > 1 ? ` ${wall[1]} runs ended at ${esc(wall[0])}.` : ''}</p></section>`;
  }

  // ---------------- boot ----------------
  async function boot() {
    if (!window.calc || !window.createEngine || !window.createSim || !window.createAdvice || !window.createFlow) { main.innerHTML = '<div class="empty">The damage calculator didn’t load. Check your connection and reload.</div>'; return; }
    try {
      const r = await fetch('rrdata.json'); if (!r.ok) throw new Error('HTTP ' + r.status);
      D = await r.json();
    } catch (e) { main.innerHTML = `<div class="empty">The game data didn’t load (${esc(e.message)}). Reload to try again.</div>`; return; }
    fixBossData(D);
    E = window.createEngine(window.calc, D);
    SIM = window.createSim(E);
    ADV = window.createAdvice(E, SIM);
    STR = window.createStrategy ? window.createStrategy(E, SIM) : null;
    RP = window.createReplay ? window.createReplay(E, SIM) : null;
    SR = window.createSaveReader ? window.createSaveReader(D) : null;
    LIVE = window.createLive ? window.createLive(D, SR) : null;
    FLOW = window.createFlow(D);
    addRouteTrainers();
    loadTiers();
    const sprites = fetch('sprites/index.json').then(r => (r.ok ? r.json() : null)).catch(() => null);
    SPR = await Promise.race([sprites, new Promise(res => setTimeout(() => res(null), 4000))]);
    if (!SPR) sprites.then(v => { if (v) { SPR = v; render(); } });
    render();
    store.init();
  }
  boot();
