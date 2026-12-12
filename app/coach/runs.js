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
          <dt>Key moves</dt><dd>${pick.keyMoves.map(k => esc(E.mv(k.id) ? E.mv(k.id).f : '?') + (k.lv === 0 ? ' (on evolving)' : k.lv ? ` (Lv ${k.lv})` : '')).join(', ')}</dd>
          <dt>Best vs</dt><dd>${pick.best.map(fightLine).join('<br>')}</dd>
          <dt>Struggles vs</dt><dd>${pick.worst.map(fightLine).join('<br>')}</dd></dl>
        ${choose ? `<div class="row"><button class="btn primary" data-choose="${pick.s}">Choose ${esc(pick.name)}</button><span class="note">Then set the nature and ability you got.</span></div>` : ''}
      </div>`;
    }
    return `<div class="card"><p class="small" style="margin:0">All 27 starters Oak's Lab offers (the generation setting changes the three balls), ranked for ${esc(MODE_NAME[modeNow()])} from the game's data. Each one is tested at every major fight's level cap up to the Champion (${TIERS.fights} fights), evolved by level as it would be by then, with its best level-up moves and nature, one-on-one against each of the boss's Pokémon. The first fights (the rival, Falkner, Brock and Archer) are also played out whole, the starter alone against their whole team, and count 40%: a nuzlocke ends at its first wipe, and that's when your starter is most of your team. Tap one for details.</p>
      <div class="row small"><span class="seg" role="group" aria-label="Rank by"><button data-tiersort="run" aria-pressed="${!byFirst}">Whole run</button><button data-tiersort="first" aria-pressed="${byFirst}">First fights</button></span>${byFirst ? '<span class="muted">Their Pokémon knocked out in a row, alone, no items</span>' : ''}</div>
      ${rows}${detail}
      <p class="note" style="margin:0">Scores run from 3 (beats every boss Pokémon safely) to −1 (loses to all of them); one Pokémon alone rarely beats a whole boss team, so even the best sit near 1. TMs and tutors aren't assumed, so Pokémon that rely on them can do better than this.</p></div>`;
  }
  /** What your runs say: where you lose Pokemon, how each starter did, who you rely on, encounter luck, the AI check. */
  function insightsHTML() {
    const H = S.history || [];
    const AC = S.run.aiChecks;
    if (!H.length && !(AC && AC.n)) return '';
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
    if (AC && AC.n) {
      parts.push(`<div><div class="lbl">AI check (all your live battles)</div><div class="small">The boss did what the ported AI predicted ${AC.ok} of ${AC.n} times (${Math.round(100 * AC.ok / AC.n)}%).</div>
        ${(AC.misses || []).slice(-3).reverse().map(c => `<div class="small muted">${esc(c.boss)}: ${esc(c.mon)} used ${esc(c.actual)}, predicted ${esc(c.predicted)}</div>`).join('')}
        ${AC.n >= 10 ? '<div class="note">If you send me the misses, I can check them against the engine and tighten the AI.</div>' : ''}</div>`);
    }
    return `<section class="section"><div class="head"><h2>Insights</h2></div><div class="card" style="gap:10px">${parts.join('')}</div></section>`;
  }
  function renderRuns() {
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
    html += battleLogsHTML();
    main.innerHTML = html;
    const end = $('#run-end'); if (end) end.onclick = () => openEndRun(alive().length ? 'quit' : 'wipe');
    const fl = $('#fl-load');
    if (fl) fl.onclick = async () => {
      S.fightLogs = 'loading'; renderRuns();
      try { S.fightLogs = await store.loadFights(); } catch (e) { S.fightLogs = { error: (e && e.code) || 'error' }; }
      if (S.screen === 'runs') renderRuns();
    };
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
  const FIGHT_RESULT = { won: 'won', lost: 'lost', draw: 'draw (a loss)', ended: 'left unfinished', open: 'in progress' };
  /** Past runs: your saved battle logs, loaded when you ask, newest first; each opens to its turn-by-turn text. */
  function battleLogsHTML() {
    const F = S.fightLogs;
    let body;
    if (!F) body = `<div class="row"><button class="btn" id="fl-load">Show battle logs</button><span class="note">Every battle you play live in the Coach is saved here turn by turn: what both sides did, what the Coach expected, HP after each turn.</span></div>`;
    else if (F === 'loading') body = '<p class="small muted" style="margin:0">Loading…</p>';
    else if (F.error) body = `<p class="small" style="margin:0">Couldn’t load them (${esc(F.error)}).</p>`;
    else if (!F.length) body = '<p class="small muted" style="margin:0">No battle logs yet. Play a fight live in the Coach and every turn you report is saved here.</p>';
    else body = F.map(d => `<details data-fl="${esc(d.key)}"><summary class="small"><b>${esc(d.fight || '?')}</b> · run #${esc(d.run || '?')} · ${fmtDate(d.started)} · ${(d.turns || []).length} turn${(d.turns || []).length === 1 ? '' : 's'} · ${esc(FIGHT_RESULT[d.result] || d.result || '')}</summary>${RP ? `<div class="row"><button class="btn small" data-flcheck="${esc(d.key)}">Check against the simulator</button></div><div class="small fl-check" hidden></div>` : ''}<pre class="fightlog"></pre></details>`).join('');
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
    const nb = at || D.bosses[nextBoss()];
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
    if (GL.setup) setupEnd('stop');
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
      team: S.roster.map(m => ({ s: m.s, lv: m.lv, nick: m.nick || '', box: m.box, met: m.met || '', died: m.died || null })),
    };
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
  }

  // ---------------- boot ----------------
  async function boot() {
    if (!window.calc || !window.createEngine || !window.createSim || !window.createAdvice || !window.createFlow) { main.innerHTML = '<div class="empty">The damage calculator didn’t load. Check your connection and reload.</div>'; return; }
    try {
      const r = await fetch('rrdata.json'); if (!r.ok) throw new Error('HTTP ' + r.status);
      D = await r.json();
    } catch (e) { main.innerHTML = `<div class="empty">The game data didn’t load (${esc(e.message)}). Reload to try again.</div>`; return; }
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
