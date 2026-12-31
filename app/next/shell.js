/* The Coach's layout (index.html; built as next.html), 3 of 3: the page around the game. The start (a save picker: one tap carries on, the rest
 * behind "Other saves"), the ☰ menu and the screens it opens over the paused game, the speed button, and a controller
 * hiding the touch pad. In the game, the planning screens (Next, Boss, Catches, Party) draw in the panel instead (panel.js). It hands the coach/ scripts their
 * hooks (window.RRNext): the panel (panel.js), the screens, the start screen.
 * A classic script in the coach/ scripts' shared scope, loaded after them and before coach/runs.js (the boot); its
 * top-level names start with nx. The old layout (old.html, until 2026-12-26) never loads app/next/, so there the Coach
 * draws as before. */
'use strict';
  const NXS = { page: null, menu: false, others: false, ctl: false };
  const nxById = id => document.getElementById(id);
  const NX_TITLES = { run: 'Your run', team: 'Pokémon', areas: 'All areas', fight: 'Plan any fight', side: 'Side quests & services', check: 'Quick check', runs: 'Past runs & starters', more: 'More' };
  const NX_HOST = () => nxById('play');
  /** The ☰ menu links to the old layout (old.html) for two weeks after the switch (v50, 2026-12-12): through Dec 26. */
  const NX_OLD_UNTIL = new Date(2026, 11, 27).getTime();
  const nxOldLink = () => (Date.now() < NX_OLD_UNTIL ? '<a class="btn ghost" href="old.html">Old layout, until Dec 26</a>' : '');

  // ---------------- the start: carry on in one tap ----------------
  /** A save's party as a row of icons, with its badges. */
  function nxPartyRow(sum) {
    if (!sum || !sum.party || !sum.party.length) return '';
    const mons = sum.party.map(m => `<span class="nx-pm">${icon(m.s)}<small>${m.lv}</small></span>`).join('');
    return `<span class="nx-party">${mons}<span class="nx-badges">${sum.badges || 0} badge${sum.badges === 1 ? '' : 's'}</span></span>`;
  }
  /** What the start shows (play.js asks; data-p buttons are play.js's own, so a start works exactly as on the old page). */
  function nxStartView(m) {
    if (m.loading) return '<div class="nx-start"><div class="nx-go nx-go-wait"><span class="nx-go-text"><span class="nx-go-big">Starting the game…</span></span></div></div>';
    if (!m.rom) {
      return `<div class="nx-start"><div class="card nx-pick">
        <h2>Pick your game file</h2>
        <p>The Radical Red .gba you play in My Boy. It stays on this device and is never uploaded.</p>
        <button class="btn primary nx-wide" data-p="rom">Pick the game file</button>
        <p class="small muted">If your browser forgets it (Safari may when it closes), pick it again.</p>
      </div></div>`;
    }
    let top;
    if (m.preview) {
      top = `<div class="card nx-pick"><h2>${esc(m.preview.name)}</h2>
        <p>${esc(m.partyLine(m.preview.party))} · ${m.preview.badges} badge${m.preview.badges === 1 ? '' : 's'}</p>
        <div class="row"><button class="btn primary" data-p="preview-play">Play from this save</button><button class="btn" data-p="preview-cancel">Cancel</button></div>
        ${m.late ? `<p class="small">You left off here ${esc(m.ago(m.resume.at))}. Playing from this file drops that spot for good.</p>` : ''}
        <p class="small muted">It’s backed up first. The file itself is left as it is.</p></div>`;
    } else if (m.confirm) {
      top = `<div class="card nx-pick"><p><b>${esc(m.confirm.text)}</b></p>
        <div class="row">${m.confirm.stay ? '<button class="btn primary" data-p="resume-point">Carry on where you left off</button>' : ''}<button class="btn${m.confirm.stay ? '' : ' primary'}" data-p="confirm-yes">${esc(m.confirm.yes)}</button><button class="btn" data-p="confirm-no">Cancel</button></div></div>`;
    } else if (m.resume || m.last) {
      const r = m.resume, sum = r ? r.sum || (m.last && { party: m.last.party, badges: m.last.badges }) : { party: m.last.party, badges: m.last.badges };
      top = `<button class="nx-go" data-p="${r ? 'resume-point' : 'last-save'}">
        <span class="nx-go-text"><span class="nx-go-big">Continue</span>
        <span class="nx-go-sub">${r ? `Where you left off, ${esc(m.ago(r.at))}` : `Your save from ${esc(m.when(m.last.at))}`}</span>
        ${nxPartyRow(sum)}</span><span class="nx-go-arrow" aria-hidden="true"></span></button>${m.lost ? `<p class="nx-line">${m.lost}</p>` : ''}`;
    } else {
      top = `<button class="nx-go" data-p="new"><span class="nx-go-text"><span class="nx-go-big">New game</span><span class="nx-go-sub">No saves yet. Have one from My Boy? Open Other saves.</span></span><span class="nx-go-arrow" aria-hidden="true"></span></button>`;
    }
    const other = [];
    if (m.before) other.push(`<button class="btn big" data-p="resume-before">Before the last party set-up<small>${esc(m.ago(m.before.at))} · if the game froze after it</small></button>`);   // (v159)
    if (m.resume && m.last) other.push(`<button class="btn big" data-p="last-save">Your last save<small>${esc(m.when(m.last.at))} · ${esc(m.partyLine(m.last.party))}</small></button>`);
    other.push('<button class="btn big" data-p="save">Load a save file<small>a .sav from My Boy, or a .zip you downloaded here</small></button>');
    if (m.resume || m.last) other.push('<button class="btn big" data-p="new">New game<small>start without a save; your backups stay</small></button>');
    const list = m.saves && m.saves.length ? `<h3>Backups (${m.saves.length})</h3>${m.savesList(m.saves)}` : '';
    return `<div class="nx-start">${top}
      ${m.preview || m.confirm ? '' : `<button class="linkbtn nx-others-btn" data-nx="others" aria-expanded="${NXS.others}" aria-controls="nx-others">Other saves</button>`}
      ${m.preview || m.confirm || PLAYS ? '' : '<a class="btn big nx-plays" href="plays.html">Coach plays<small>Watch the Coach play a new game by itself, up to the Champion. Your saves and your run stay as they are.</small></a>'}
      <div class="card nx-others" id="nx-others"${NXS.others && !m.preview && !m.confirm ? '' : ' hidden'}>
        <div class="play-opts">${other.join('')}</div>${list}
        <p class="small muted">${m.romLine} <button class="linkbtn" data-p="rom">Change</button></p>
      </div>
      ${nxRunLine()}</div>`;
  }
  /** The run in one line under the start: where it stands. */
  function nxRunLine() {
    if (!D || !E) return '';
    const nb = D.bosses[nextBoss()], dead = S.roster.filter(m => m.box === 'dead').length;
    return `<p class="nx-runline small">Run ${S.run.no || 1} · ${MODE_NAME[modeNow()]} · cap ${capNow()}${nb ? ` · next: ${esc(nb.n)}` : ''}${dead ? ` · ${dead} lost` : ''}</p>`;
  }

  // ---------------- the ☰ menu ----------------
  function nxMenuHTML() {
    const nb = D ? D.bosses[nextBoss()] : null, game = !!(PLAY && PLAY.inGame);
    const saved = S.example ? 'Example team, not saved' : store.mode === 'db' ? 'Saved to your account' : store.mode === 'local' ? (store.why === 'view' ? 'Saved in this browser only (view access)' : 'Saved on this device only') : 'Loading your run…';
    const item = (go, label, sub) => `<button data-go="${go}">${label}<small>${sub}</small></button>`;
    return `<div class="nx-menu-in">
      <div class="nx-menu-top"><h2>Menu</h2><button class="btn small" data-nx="close">Close</button></div>
      ${D ? `<p class="nx-status">Cap ${capNow()} · ${MODE_NAME[modeNow()]}${nb ? ` · next: ${esc(nb.n)}` : ''}<br><span class="${store.mode === 'db' ? '' : 'nx-status-warn'}">${esc(saved)}</span>${store.note ? ` · ${esc(store.note)}` : ''}</p>` : ''}
      <nav class="nx-menu-list" aria-label="The Coach">
        ${item('run', 'Your run', 'every step and fight, in order')}
        ${item('team', 'Pokémon', 'your team, the box and the graveyard')}
        ${item('fight', 'Plan any fight', 'the full plan for any boss')}
        ${item('areas', 'All areas', 'encounters and trainers everywhere')}
        ${item('side', 'Side quests & services', 'trials, gifts, tutors, where they are')}
        ${item('check', 'Quick check', 'any matchup: damage and speed')}
        ${item('runs', 'Past runs & starters', 'your runs so far, starter ranks')}
      </nav>
      <div class="nx-menu-game">
        <button class="btn" data-nx="saves">Saves &amp; settings</button>
        <button class="btn" data-nx="tabs-look">${nxNoTabs() ? 'Back to the tabs' : 'Coach without tabs'}</button>
        ${nxNoTabs() ? '' : `<button class="btn" data-nx="look" aria-pressed="${nxLookNew()}">Fight screen: ${nxLookNew() ? 'new' : 'old'}</button>`}
        ${game ? `<button class="btn" data-nx="sound" aria-pressed="${!!PLAY.soundOn}">Sound ${PLAY.soundOn ? 'on' : 'off'}</button>
        ${document.fullscreenEnabled ? `<button class="btn" data-nx="full">${document.fullscreenElement ? 'Leave full screen' : 'Full screen'}</button>` : ''}
        <button class="btn" data-nx="quit">Stop playing</button>` : ''}
      </div>
      ${D ? followHTML() : ''}
      <div class="nx-menu-foot"><button class="btn ghost" data-go="newrun">Start a new run</button>${nxOldLink()}</div>
      ${PLAY ? `<p class="nx-ver small muted">${esc(PLAY.versionLine)}</p>` : ''}
    </div>`;
  }
  /** Open or close the menu. keep: something else covers the game next (a screen, the saves panel), so closing doesn't
   *  let the game run for a moment in between. */
  function nxMenu(open, keep) {
    const el = nxById('nx-menu'); if (!el) return;
    NXS.menu = open == null ? !NXS.menu : !!open;
    if (NXS.menu) { el.innerHTML = nxMenuHTML(); el.hidden = false; nxHold(); const c = el.querySelector('[data-nx="close"]'); if (c) c.focus(); }
    else { el.hidden = true; el.innerHTML = ''; if (!keep) nxHold(); }
  }
  /** The game waits while the menu or a screen covers it. */
  function nxHold() { if (PLAY && PLAY.hold) PLAY.hold(!!(NXS.menu || NXS.page)); }
  /** A button of play.js's own (in its bar, which this layout hides): the same action as on the old page. */
  function nxPlayBtn(p) { const b = NX_HOST() && NX_HOST().querySelector(`[data-p="${p}"]`); if (b) b.click(); }

  // ---------------- the screens: over the paused game, with a way back ----------------
  function nxOpenPage(scr) {
    const el = nxById('nx-page'); if (!el) return;
    const first = NXS.page !== scr;
    NXS.page = scr;
    if (NXS.menu) nxMenu(false, true);
    nxById('nx-page-title').textContent = NX_TITLES[scr] || SCREENS[scr] || '';
    main.hidden = false;
    renderScreen(scr);
    el.hidden = false;
    nxHold();
    if (first) { el.scrollTop = 0; const b = el.querySelector('[data-nx="back"]'); if (b) b.focus({ preventScroll: true }); }
  }
  function nxClosePage() {
    const el = nxById('nx-page'); if (!el || el.hidden) { NXS.page = null; return; }
    el.hidden = true; NXS.page = null; main.innerHTML = '';
    nxHold();
  }

  // ---------------- the speed button, a controller ----------------
  function nxSpeed() { if (!PLAY) return; PLAY.setSpeed(PLAY.speed >= 3 ? 1 : PLAY.speed + 1); nxPaintBar(); }
  function nxPads() {
    let any = false;
    try { for (const g of navigator.getGamepads ? navigator.getGamepads() : []) if (g && g.connected) any = true; } catch (e) { any = false; }
    if (any === NXS.ctl) return;
    NXS.ctl = any;
    document.body.classList.toggle('nx-ctl', any);
    window.dispatchEvent(new Event('resize'));   // play.js finds its buttons again
    if (PLAY && PLAY.inGame) flash(any ? 'Controller connected: the touch pad is hidden.' : 'Controller gone: the touch pad is back.');
  }
  window.addEventListener('gamepadconnected', nxPads);
  window.addEventListener('gamepaddisconnected', nxPads);

  // ---------------- clicks and keys ----------------
  document.addEventListener('click', async e => {
    const g = e.target.closest('[data-go]');
    // the coach's own handler opens the screen (the game stays held across); one that opens none lets it carry on
    if (g && NXS.menu) { nxMenu(false, true); setTimeout(nxHold, 0); }
    const b = e.target.closest('[data-nx]'); if (!b) return;
    const what = b.dataset.nx;
    if (what === 'menu') nxMenu();
    else if (what === 'close') nxMenu(false);
    else if (what === 'back') go('coach');
    else if (what === 'ff') nxSpeed();
    else if (what === 'others') {
      NXS.others = !NXS.others;
      const box = nxById('nx-others'); if (box) box.hidden = !NXS.others;
      b.setAttribute('aria-expanded', String(NXS.others));
      if (NXS.others && box) box.scrollIntoView({ block: 'nearest', behavior: REDUCE ? 'auto' : 'smooth' });
    }
    else if (what === 'saves') { nxPlayBtn('saves'); nxMenu(false); }   // the saves panel first: it keeps the game paused
    else if (what === 'sound') { nxPlayBtn('sound'); if (NXP.tab === 'set') nxTab('set'); else nxMenu(true); }
    else if (what === 'look') { nxSetLook(nxLookNew() ? 'old' : 'new'); nxMenu(true); }   // (v141) the way back to the panel as it was
    else if (what === 'tabs-look') { const menu = NXS.menu; nxSetTabs(nxNoTabs()); if (menu) nxMenu(!(PLAY && PLAY.inGame)); }   // (v143) tabs or none
    else if (what === 'full') { nxMenu(false); nxPlayBtn('full'); }
    else if (what === 'quit') { nxMenu(false); nxPlayBtn('quit'); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (NXS.menu) nxMenu(false);
    else if (NXS.page) go('coach');
    else if (nxNoTabs() && nxQ().open) nxHome();
  });
  // the menu holds the "Following your game" section: its Undo and checkbox are the coach's (data-pc)
  { const m = nxById('nx-menu'); if (m) { m.addEventListener('click', e => { if (e.target.closest('[data-pc]')) { onCoachClick(e); setTimeout(() => { if (NXS.menu) nxMenu(true); }, 50); } }); m.addEventListener('change', onCoachChange); } }
  // full screen is the Play section: the menu and the screens go inside it, and back after
  document.addEventListener('fullscreenchange', () => {
    const root = document.fullscreenElement || document.body;
    for (const id of ['nx-menu', 'nx-page']) { const el = nxById(id); if (el && el.parentNode !== root) root.appendChild(el); }
  });
  // before the game data loads, the boot writes trouble into #main (hidden here, inside the screens' page): show it
  { const ld = nxById('nx-loading');
    if (ld && window.MutationObserver) new MutationObserver(() => { if (!D && main.textContent.trim()) ld.innerHTML = main.innerHTML; }).observe(main, { childList: true, subtree: true }); }

  // ---------------- the hooks the coach/ scripts call (core.js, draw.js) ----------------
  window.RRNext = {
    /** Options for play.js: the start screen is drawn here. */
    playEnv: { setupView: nxStartView, fullOnTap: true },   // fullOnTap: this layout's menu and screens follow full screen (above)
    /** The panel on the Play page (built once). */
    dock() {
      const d = nxDock();
      if (d && !d.wired) { d.wired = true; nxPads(); const ld = nxById('nx-loading'); if (ld) ld.hidden = true; }
      return d;
    },
    paint() { nxPaint(); },
    /** End run or New run (☰'s "Start a new run" in the game): the Run tab, asking first. */
    endRun(k) { NXE.ask = k || 'new'; if (nxNoTabs()) { nxClosePage(); nxOpen('end'); return; } if (NXP.hidden) nxFold(false); nxClosePage(); S.screen = 'coach'; nxTab('end'); },
    /** A screen from the menu (or the Coach itself: the panel, no screen). */
    render(scr) {
      // (v143) without tabs every screen draws in the panel, the game running; a redraw leaves what you opened open
      if (nxNoTabs() && PLAY && PLAY.inGame) {
        nxClosePage();
        const q = nxQ(), to = scr !== 'coach' && NX_TITLES[scr] ? scr : nxOwnScreen(q.open) ? q.open : null;
        if (to) { if (q.open !== to) NXQ.q = nxQOpen(q, to, Date.now()); nxTab(to); } else { if (q.open) NXQ.q = nxQBack(q, Date.now()); nxTab('coach'); }
        paintSoon(true); return;
      }
      if (scr === 'coach' || !NX_TITLES[scr]) { nxClosePage(); nxTab('coach'); paintSoon(true); return; }
      // in the game, the planning screens draw in the panel (the game runs on); the rest open over the paused game
      if (PLAY && PLAY.inGame && nxIsTab(scr)) { nxClosePage(); nxTab(scr); return; }
      nxTab('coach');
      nxOpenPage(scr);
    },
    /** The game came up or went: the panel says what fits now; sideways, the d-pad shows for a moment. */
    onView(game) {
      document.body.classList.toggle('nx-game', !!game);
      if (!game) { NXQ.q = nxQFresh(); NXQ.ev = []; NXQ.seen = null; nxBarPaint(''); }
      if (!game && NXP.tab && NXP.tab !== 'coach') { S.screen = 'coach'; nxTab('coach'); }
      if (!game && NXS.page) nxHold();
      paintSoon(true);
    },
  };
