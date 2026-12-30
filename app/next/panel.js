/* The Coach's layout (index.html; built as next.html), 2 of 3: the panel. One box in the game's own text-box look that says what matters now,
 * drawn from nxSignal() and nxView() (signal.js), and a bar under it (the action, the speed, ☰) where a thumb reaches.
 * Quiet by default: it changes in place, and only pops (the box comes in, the game's ▼ cursor bobs) when the subject
 * changes to something that matters, or danger appears. Swipe it away (down, or right when sideways) and it keeps
 * only its first line; swipe it back, or tap that line. A question from the Coach always opens it.
 * A classic script in the coach/ scripts' shared scope (after them, before coach/runs.js); top-level names start nx. */
'use strict';
  const NXP = { el: null, box: null, parts: {}, key: '', big: '', danger: false, hidden: false, popT: 0, wired: false };
  const NX_HIDE_KEY = 'rrcoach:next-hide';
  try { NXP.hidden = localStorage.getItem(NX_HIDE_KEY) === '1'; } catch (e) { NXP.hidden = false; }
  /** (v112) Upright, the panel's share of the height the game and the panel have (next.css --coach): set with the drag bar
   *  over the panel, kept on this device. 0.6 unless set; from 0.3 (the panel never under 190 px) to 0.75. */
  const NX_SIZE_KEY = 'rrcoach:next-panel';
  const NX_SIZE = { def: 0.6, min: 0.3, max: 0.75 };
  const nxSizeOf = v => { const x = +v; return isFinite(x) && x > 0 ? Math.min(NX_SIZE.max, Math.max(NX_SIZE.min, x)) : NX_SIZE.def; };
  /** Planning on the play screen (v51): the tabs over the panel. Now is the panel; the rest draw the Coach's own screens
   *  (the run's next step, the boss planner, the route catches, the party and the cap) into the panel, with the game
   *  running. #main moves in while one shows, and back to the ☰ screens' page (#nx-page) after. */
  const NX_TABS = [['coach', 'Now'], ['run', 'Next'], ['fight', 'Boss'], ['areas', 'Catches'], ['team', 'Party'], ['end', 'Run']];
  /** The Run tab (v53): End run and New run, each asked first, right on the play screen. */
  const NXE = { ask: null, res: 'quit', busy: false };
  function nxEndHTML() {
    const no = S.run.no || S.history.length + 1, r = runSummary(), nb = D.bosses[nextBoss()];
    const head = NXE.ask ? '' : `<div class="row"><h2 class="grow">Run #${no}</h2><span class="pill">${esc(MODE_NAME[modeNow()])}</span></div>
      <p class="small" style="margin:0">${r.milestones} of 16 milestones · cap ${r.cap} · ${S.roster.length} Pokémon (${r.fainted} fainted) · ${r.caught} caught</p>`;
    if (NXE.busy) return `<section class="card nx-end">${head}<p><b>Closing run #${no}…</b> Saving it to your history, then the game goes back to the title screen.</p></section>`;
    if (!NXE.ask) return `<section class="card nx-end">${head}
      <div class="row"><button class="btn" data-nx="end-ask" data-k="end">End run</button><button class="btn primary" data-nx="end-ask" data-k="new">New run</button></div>
      <p class="small muted" style="margin:0">Each asks first.</p></section>${typeof lessonsCardHTML === 'function' ? lessonsCardHTML() : ''}${nxOddsHTML()}${typeof progressChartHTML === 'function' ? progressChartHTML() : ''}`;
    return `<section class="card nx-end">${head}
      <p style="margin:0"><b>${NXE.ask === 'new' ? `End run #${no} and start run #${no + 1}?` : `End run #${no}?`}</b></p>
      <div class="row"><button class="btn primary" data-nx="end-go">Yes, end run #${no}</button><button class="btn" data-nx="end-no">Cancel</button></div>
      <span class="seg" role="group" aria-label="How it ended">${Object.entries(RESULT).map(([k, [l]]) => `<button data-nx="end-res" data-k="${k}" aria-pressed="${NXE.res === k}">${l}</button>`).join('')}</span>
      <p class="small" style="margin:0">Run #${no} goes into your history as it is now${nb ? ` (ended at ${esc(nb.n)})` : ''}. The game goes back to the title screen with no save loaded, so you can start a new save file, and run #${no + 1} starts empty. Your saves and backups all stay.</p></section>`;
  }
  /** (v84) Run success projection (odds.js): the chance this run beats every milestone and the Champion, learned from
   *  your past runs, with the range it could be in, the next milestone's chance, and how it compares with starting over. */
  const NXO = { odds: null, flow: null, key: '', html: '' };
  function nxOddsState() {
    const al = alive(), done = milestonesDone();
    // the next milestone fight (what ends this stage), the version this run meets
    let nbI = null, n = 0;
    for (const stp of FLOW.steps) if (stp.kind === 'fight' && stp.g && stp.g.ms) { if (n === done) { nbI = FLOW.chosenFight ? (() => { try { return FLOW.chosenFight(stp.g, S.run); } catch (e) { return stp.g.first; } })() : stp.g.first; break; } n++; }
    if (typeof nbI !== 'number' || !D.bosses[nbI]) nbI = null;
    const nb = nbI != null ? D.bosses[nbI] : null;
    // how many of the next boss's Pokémon one of yours (party or PC) wins against, one on one at the cap
    let coverage = null;
    if (nb && al.length) {
      try {
        const team = E.bossTeam(nbI, nb.cap);
        const specs = al.map(m => specOf(Object.assign({}, m, { lv: Math.max(m.lv, nb.cap) })));   // you level to the cap first
        const won = team.filter(t => specs.some(sp => E.matchup(sp, t).verdict !== 'lose')).length;
        coverage = team.length ? won / team.length : null;
      } catch (e) { coverage = null; }
    }
    return { milestones: done, alive: al.length, dead: S.roster.filter(m => m.box === 'dead').length, coverage, boss: nb ? nb.n : '' };
  }
  function nxOddsHTML() {
    if (S.example || typeof createOdds !== 'function' || !FLOW) return '';
    try {
      if (NXO.flow !== FLOW) { NXO.odds = createOdds(D, FLOW); NXO.flow = FLOW; NXO.key = ''; }
      const st = nxOddsState();
      const key = JSON.stringify([st.milestones, st.alive, st.dead, st.coverage, S.history.length, S.run.no]);
      if (key === NXO.key) return NXO.html;
      const P = NXO.odds.project(st, S.history, { seed: (S.run.no || 1) * 7919 + st.milestones });
      NXO.key = key;
      NXO.html = nxOddsCard(P, st);
      return NXO.html;
    } catch (e) { return `<section class="card"><div class="lbl">Run success projection</div><p class="small muted" style="margin:0">It couldn't be worked out (${esc(e && e.message || e)}).</p></section>`; }
  }
  const nxOddsPct = p => (p >= 0.995 ? 'over 99%' : p < 0.01 ? (p < 0.001 ? 'under 0.1%' : 'under 1%') : p < 0.1 ? `${(100 * p).toFixed(1)}%` : `${Math.round(100 * p)}%`);
  function nxOddsCard(P, st) {
    if (P.none) return `<section class="card"><div class="lbl">Run success projection</div><p class="small" style="margin:0">${esc(P.none)} It learns from how your runs went, so it shows up once there are a few.</p></section>`;
    const msNext = P.k0 + 1, last = P.stages - 1;
    const nextName = P.k0 >= last ? 'the Champion' : `milestone ${msNext}${st.boss ? ` (${esc(st.boss)})` : ''}`;
    const tone = P.fresh == null ? '' : P.p >= P.fresh * 1.25 ? 'safe' : P.p >= P.fresh * 0.8 ? 'ok' : 'lose';
    const vsFresh = P.fresh == null ? ''
      : tone === 'safe' ? `That's better than a fresh run, which would start at ${nxOddsPct(P.fresh)}: keep going.`
      : tone === 'ok' ? `That's about where a fresh run would start (${nxOddsPct(P.fresh)}).`
      : `That's below where a fresh run would start (${nxOddsPct(P.fresh)}). If you'd rather spend your time on a run with better odds, this is where starting over pays off.`;
    const furthest = P.kMax;
    const cov = P.coverage == null ? '' : ` Against ${esc(st.boss || 'the next boss')}, one of yours wins against ${Math.round(P.coverage * 100)}% of their team one on one, which moves that chance ${P.mult < 0.95 ? 'up' : P.mult > 1.05 ? 'down' : 'very little'} (my judgment, not learned from your runs).`;
    return `<section class="card nx-odds"><div class="lbl">Run success projection</div>
      <h3 style="margin:0">${nxOddsPct(P.p)} <span class="small muted">chance to beat the Champion</span>${tone ? ` <span class="verdict v-${tone}">${tone === 'safe' ? 'ahead' : tone === 'ok' ? 'even' : 'behind'}</span>` : ''}</h3>
      <p class="small" style="margin:0">Likely between ${nxOddsPct(P.lo)} and ${nxOddsPct(P.hi)}. ${vsFresh}</p>
      <p class="small" style="margin:0">Chance to beat ${nextName}: <b>${nxOddsPct(P.next)}</b>.${cov}</p>
      <p class="note" style="margin:0">From your ${P.runs} past run${P.runs === 1 ? '' : 's'} (${P.won ? `${P.won} won` : 'none won yet'}; quitting counts as not finishing; newer runs count more): where each one ended, how many Pokémon you had going into each stage and how fast they died. Right now: ${st.alive} alive, ${st.dead} fainted, ${P.k0} of 16 milestones. ${P.beyondData ? `No run has got past milestone ${furthest} yet, so the stages after that are guessed from how your runs went up to there. ` : ''}With this few runs it's a rough guide, and it gets sharper with every run you finish.</p></section>`;
  }
  async function nxEndGo() {
    if (NXE.busy) return;
    const fresh = NXE.ask === 'new', res = NXE.res, nb = endedAtBoss(), at = res === 'win' || !nb ? '' : `${nb.n} (cap ${nb.cap})`;
    NXE.busy = true; nxTab('end');
    try {
      const close = () => closeRun(res, at, fresh);
      if (PLAY && PLAY.inGame && PLAY.resetToTitle) await PLAY.resetToTitle(close); else await close();
      NXE.ask = null; NXE.busy = false;
      if (nxNoTabs()) nxHome(); else go('coach');
      flash(`Run #${S.run.no - 1} is in your history. Run #${S.run.no} starts empty: start a new save file on the title screen.`);
    } catch (e) {
      NXE.busy = false; nxTab('end');
      flash(`Ending the run didn’t finish (${esc((e && e.message) || String(e))}).`);
    }
  }
  const nxIsTab = scr => NX_TABS.some(([k]) => k === scr);
  function nxTab(scr) {
    if (!NXP.el && !nxDock()) return;
    const plan = NXP.plan, was = NXP.tab, nt = nxNoTabs();
    NXP.tab = scr;
    NXP.el.querySelectorAll('.nx-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.t === scr)));
    { const h = document.getElementById('play'), tabbed = scr !== 'coach'; if (h) h.classList.toggle('nx-tabbed', tabbed); }
    if (scr !== 'coach') nxFightPaint(null, nt);   // (v141) a planning screen opened mid-battle has the panel's own colours
    if (scr === 'coach') {
      if (main.parentNode === plan) { main.innerHTML = ''; const pg = document.getElementById('nx-page'); if (pg) pg.appendChild(main); }
      plan.hidden = true; NXP.box.hidden = false;
      return;
    }
    if (main.parentNode !== plan) plan.appendChild(main);
    main.hidden = false;
    if (scr === 'areas' && was !== 'areas' && GL.area && D.areas.some(a => a.n === GL.area)) S.openArea = GL.area;   // the route you're on, open
    const keep = was === scr ? plan.scrollTop : 0;
    if (nt) { const lh = plan.querySelector('.nx-lh'); lh.dataset.s = scr; lh.innerHTML = nxLookHead(nxQ()); }   // (v143) its name and Keep open, over it
    if (scr === 'end') main.innerHTML = nxEndHTML(); else if (scr === 'index') main.innerHTML = NXQ.idx = nxIndexHTML(); else if (scr === 'set') main.innerHTML = nxSetHTML(); else if (nxSixScreen(scr)) nxSixDraw(scr); else renderScreen(scr);
    if (scr === 'team' && typeof nxRunLine === 'function') main.insertAdjacentHTML('afterbegin', nxRunLine());   // the cap, the next boss
    NXP.box.hidden = true; plan.hidden = false; nxSixFit(); nxLookFit();
    plan.scrollTop = keep;
    // opened anew: straight to the step to do now, or the route you're on
    const to = was === scr ? null : scr === 'run' ? main.querySelector('#now') : scr === 'areas' && S.openArea ? main.querySelector(`details.area[data-area="${CSS.escape(S.openArea)}"]`) : null;
    if (to) plan.scrollTop = to.getBoundingClientRect().top - plan.getBoundingClientRect().top - 8;
  }
  const NX_FF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l8 6-8 6zM12 6l8 6-8 6z" fill="currentColor"/></svg>';
  const NX_FULL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="3"/></svg>';
  /** The panel, made once, in play.js's place for the Coach (.play-coach): the box, then the bar. */
  function nxDock() {
    if (NXP.el) return NXP;
    if (!ensurePlay()) return null;
    const el = PLAY.coachEl; if (!el) return null;
    el.innerHTML = `<button class="nx-grip" role="separator" aria-orientation="horizontal" aria-label="Drag to size the Coach's panel" aria-valuemin="${100 * NX_SIZE.min}" aria-valuemax="${100 * NX_SIZE.max}" title="Drag to make the Coach's panel bigger or smaller"></button>
    <div class="nx-panel">
      <div class="nx-tabs" role="tablist" aria-label="The Coach">${NX_TABS.map(([k, t]) => `<button class="nx-tab" role="tab" data-nx="tab" data-t="${k}" aria-selected="${k === 'coach'}">${t}</button>`).join('')}</div>
      <div class="nx-nb" hidden></div>
      <div class="nx-box" aria-live="polite">
        <button class="nx-head" data-nx="fold" aria-expanded="true" title="Swipe or tap to fold the Coach away">
          <span class="nx-ico" aria-hidden="true"></span><span class="nx-head-t"></span><span class="nx-fold" aria-hidden="true"></span>
        </button>
        <div class="nx-warn" hidden></div>
        <div class="nx-big"></div>
        <div class="nx-sub"></div>
        <div class="nx-pred" hidden></div>
        <div class="nx-body"></div>
        <span class="nx-cur" aria-hidden="true"></span>
      </div>
      <div class="nx-plan" role="tabpanel" hidden><div class="nx-lh"></div></div>
      <div class="nx-note" hidden></div>
      <div class="nx-bar">
        <div class="nx-acts"></div>
        ${document.fullscreenEnabled ? `<button class="nx-key nx-full-key" data-nx="full" aria-label="Full screen" title="Full screen">${NX_FULL}</button>` : ''}
        <button class="nx-key nx-menu-key" data-nx="menu" aria-haspopup="dialog" aria-controls="nx-menu" title="Menu: your run, team, plans, saves"><span class="bars" aria-hidden="true"></span><span class="nx-vh">Menu</span></button>
      </div>
    </div>`;
    // v54: fast-forward is a see-through key centred along the game's top edge, and Select sits beside Start; the room
    // they took goes to the Coach's box
    const G = el.closest('.play-game') || document, scr = G.querySelector('.play-screen');
    if (scr && !scr.querySelector('.nx-ff')) scr.insertAdjacentHTML('beforeend', `<button class="nx-ff" data-nx="ff" aria-pressed="false" title="Game speed: 1×, 2×, 3×">${NX_FF}<span>1×</span></button>`);
    // v55: Rare Candies' tap-to-stop banner, under fast-forward (v56: the party set-up's too)
    if (scr && !scr.querySelector('.nx-candy')) { scr.insertAdjacentHTML('beforeend', '<button class="nx-candy" role="status" hidden></button>'); scr.querySelector('.nx-candy').addEventListener('click', () => { if (typeof cpKeys === 'function') cpKeys(); candyStop(); setupStop(); }); }
    const sel = G.querySelector('.pad-half.left [data-k="SELECT"]'), st = G.querySelector('.pad-half.right [data-k="START"]');
    if (sel && st) { const ss = document.createElement('div'); ss.className = 'pad-ss'; st.before(ss); ss.append(sel, st); }
    NXP.el = el;
    NXP.bar = el.querySelector('.nx-nb');   // (v143) the bar of the look without tabs (moment.js)
    NXP.box = el.querySelector('.nx-box'); NXP.plan = el.querySelector('.nx-plan'); NXP.tab = 'coach';
    for (const k of ['warn', 'big', 'sub', 'pred', 'body', 'note']) NXP.parts[k] = el.querySelector('.nx-' + k);
    NXP.parts.ico = el.querySelector('.nx-ico'); NXP.parts.head = el.querySelector('.nx-head-t'); NXP.parts.acts = el.querySelector('.nx-acts');
    // play.js's speed line (Saving…, or what a slow device manages) moves into the box's top line
    const sp = document.querySelector('#play .play-speed'); if (sp) el.querySelector('.nx-head').insertBefore(sp, el.querySelector('.nx-fold'));
    el.addEventListener('click', nxPanelClick);
    el.addEventListener('change', onCoachChange);
    nxBindSwipe(NXP.box);
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { nxSixFit(); nxLookFit(); }).observe(NXP.plan);   // (v145), Look up's (v164)
    NXP.plan.addEventListener('scroll', nxPlanMore, { passive: true });
    try { document.fonts.load('400 13px "Sofia Sans"').then(nxSixFit, () => {}); } catch (e) { /* sized with what's there */ }
    nxFightDock(NXP.box);   // (v141) the fight screen's part (fight.js)
    nxBindGrip(el.querySelector('.nx-grip'));
    nxQBind(el); nxLookKey();
    nxFold(NXP.hidden, true);
    return NXP;
  }
  /** (v112) The panel's size (upright): set it on the page (next.css --coach) and, unless quiet, keep it on this device. */
  function nxSize(v, quiet) {
    const x = nxSizeOf(v), h = document.getElementById('play');
    NXP.size = x;
    if (h) h.style.setProperty('--coach', x.toFixed(3));
    const g = NXP.el && NXP.el.querySelector('.nx-grip');
    if (g) { g.setAttribute('aria-valuenow', String(Math.round(100 * x))); g.setAttribute('aria-valuetext', `Coach's panel ${Math.round(100 * x)}% of the height`); }
    if (!quiet) { try { localStorage.setItem(NX_SIZE_KEY, x.toFixed(3)); } catch (e) { /* this device only */ } }
  }
  /** (v112) The drag bar over the panel: the panel's top moves with the finger from where it went down (up: a bigger panel,
   *  a smaller game); the size is kept when the finger lifts. Arrow keys move it by a twentieth; a double tap goes back to the usual size. */
  function nxBindGrip(g) {
    if (!g) return;
    let saved = null;
    try { saved = localStorage.getItem(NX_SIZE_KEY); } catch (e) { /* this device only */ }
    nxSize(saved, true);
    let d = null;
    const done = () => { if (!d) return; d = null; g.classList.remove('nx-on'); nxSize(NXP.size); window.dispatchEvent(new Event('resize')); };
    g.addEventListener('pointerdown', e => {
      const coach = g.parentNode, game = coach && coach.closest('.play-game');
      if (!game || (e.pointerType === 'mouse' && e.button !== 0)) return;
      // the height the game and the panel share: from the game's top to the panel's bottom, less the gap between them
      const top = game.getBoundingClientRect().top, bottom = coach.getBoundingClientRect().bottom;
      d = { id: e.pointerId, y: e.clientY, from: NXP.size || NX_SIZE.def, room: Math.max(1, bottom - top - 18) };
      g.classList.add('nx-on');
      try { g.setPointerCapture(e.pointerId); } catch (err) { /* not captured: moves still come while over it */ }
      e.preventDefault();
    });
    g.addEventListener('pointermove', e => { if (d && e.pointerId === d.id) nxSize(d.from + (d.y - e.clientY) / d.room, true); });
    g.addEventListener('pointerup', done);
    g.addEventListener('pointercancel', done);
    g.addEventListener('lostpointercapture', done);
    g.addEventListener('keydown', e => {
      const step = e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowDown' ? -0.05 : 0;
      if (!step) return;
      e.preventDefault(); nxSize((NXP.size || NX_SIZE.def) + step); window.dispatchEvent(new Event('resize'));
    });
    g.addEventListener('dblclick', () => { nxSize(NX_SIZE.def); window.dispatchEvent(new Event('resize')); });
  }
  function nxPanelClick(e) {
    const b = e.target.closest('[data-pc],[data-nx]'); if (!b) return;
    if (b.dataset.pc) { if (nxNoTabs() && !nxQ().open) nxNow(); onCoachClick(e); if (nxQ().open === 'sixmore') nxOpen('fight'); if (NXP.tab === 'set') setTimeout(() => { if (NXP.tab === 'set') nxTab('set'); }, 50); return; }
    const what = b.dataset.nx;
    if (nxMomentClick(what, b)) return;
    if (what === 'fold') nxFold(!NXP.hidden);
    else if (what === 'tab') { if (NXP.hidden) nxFold(false); if (b.dataset.t === 'end') { S.screen = 'coach'; nxTab('end'); } else go(b.dataset.t); }
    else if (what === 'note') {   // (v119) a note's details open and close; closing starts its 12 seconds again
      const n = GL.notes.find(x => x.id === b.dataset.id); if (!n) return;
      n.open = !n.open; if (!n.open) n.at = Date.now();
      clearTimeout(NXP.noteT); NXP.noteT = 0; paintSoon(true);
    }
    else if (what === 'end-ask') { NXE.ask = b.dataset.k; nxTab('end'); }
    else if (what === 'end-res') { NXE.res = b.dataset.k; nxTab('end'); }
    else if (what === 'end-no') { NXE.ask = null; nxTab('end'); }
    else if (what === 'end-go') nxEndGo();
    else if (what === 'setup') {
      const bi = +b.dataset.bi, res = nxPlanOf(D.bosses[bi]).res;
      if (res && nxNoTabs() && !(nxQ().open === 'fight' && nxSixOn())) { nxHome(); nxNow(); }   // what it does shows as it goes
      if (res) setupParty(res, bi).catch(err => flash(`The party set-up wasn’t saved (${esc((err && err.message) || String(err))}).`));
    }
  }
  /** (v113) In a battle (a trainer's or a wild one) the tab row goes away while the battle card shows, and the card takes
   *  its room; Now comes first when the battle starts. A planning screen opened from ☰ mid-battle shows the tabs again
   *  (#play.nx-tabbed, set by nxTab), so Now is a tap away. The tabs return when the battle ends. */
  function nxFightTabs(on) {
    const h = document.getElementById('play');
    if (!h || h.classList.contains('nx-fight') === on) return;
    h.classList.toggle('nx-fight', on);
    if (nxNoTabs()) return;   // (v143) nxQStep says when a fight may close what you opened
    if (on && NXP.tab !== 'coach') setTimeout(() => go('coach'), 0);
  }
  /** Fold the box away to its first line (or open it again). */
  function nxFold(on, quiet) {
    NXP.hidden = !!on;
    if (!quiet) { try { localStorage.setItem(NX_HIDE_KEY, NXP.hidden ? '1' : '0'); } catch (e) { /* this device only */ } }
    const h = document.getElementById('play'); if (h) h.classList.toggle('nx-folded', NXP.hidden);
    const head = NXP.el && NXP.el.querySelector('.nx-head'); if (head) head.setAttribute('aria-expanded', String(!NXP.hidden));
    if (!quiet) { window.dispatchEvent(new Event('resize')); paintSoon(true); }   // the pad may move: play.js finds its buttons again
  }
  /** Down (upright) or right (sideways) folds it; up or left opens it. The box's top lines take the swipe; its body
   *  scrolls as usual. */
  function nxBindSwipe(box) {
    let s = null;
    box.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' || box.scrollTop > 2 || e.target.closest('.nx-body,.btn')) return; s = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
    box.addEventListener('pointerup', e => {
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y; s = null;
      const side = matchMedia('(orientation: landscape)').matches, d = side ? dx : dy, other = side ? dy : dx;
      if (Math.abs(d) < 36 || Math.abs(d) < 1.4 * Math.abs(other)) return;
      nxFold(d > 0);
      e.preventDefault();
      NXP.swiped = Date.now();
    });
    box.addEventListener('pointercancel', () => { s = null; });
    // a swipe ends with a click on the top line: that one isn't a tap
    box.addEventListener('click', e => { if (NXP.swiped && Date.now() - NXP.swiped < 400 && e.target.closest('.nx-head')) { e.stopPropagation(); NXP.swiped = 0; } }, true);
  }
  function nxSet(k, html) {
    const el = NXP.parts[k]; if (!el) return false;
    html = html || '';
    if (el._h === html) return false;
    el._h = html; el.innerHTML = html;
    if (k === 'warn' || k === 'pred' || k === 'note') el.hidden = !html;
    return true;
  }
  /** The bar's speed key shows the speed it's on. */
  function nxPaintBar() {
    const b = document.querySelector('.play-screen .nx-ff'); if (!b || !PLAY) return;
    const v = PLAY.speed || 1;
    b.setAttribute('aria-pressed', String(v > 1));
    b.querySelector('span').textContent = v + '×';
  }
  /** Draw the panel from the signal: only the parts that changed, and a pop only for what matters. */
  function nxPaint() {
    if (!NXP.el && !nxDock()) return;
    GL.lastPaint = Date.now();
    let sig, v; const nt = nxNoTabs(), now = Date.now();
    try { sig = nxSignal(); if (nt) sig = nxHappened(sig, now); v = sig.e ? nxHappenedView(sig) : nxView(sig); }
    catch (e) { sig = { mode: 'err', key: 'err', rank: 0 }; v = { ico: nxIco(null), head: 'The Coach', big: 'The Coach hit a snag', sub: esc(e && e.message || e) }; }
    // (v94) the run log: what the card tells you outside battle, each time that changes (the plan-again asks included)
    if (!GL.battle && sig.mode !== 'err') {
      const said = String((v.head || '') + ' | ' + (v.big || '') + (v.sub ? ' | ' + v.sub : '')).replace(/<br\s*\/?>/g, ' · ').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
      const same = said.replace(/\d+/g, '#');   // a number ticking (planning progress, HP) isn't a new call
      if (said && same !== GL.logCard) { GL.logCard = same; if (typeof runLog === 'function') runLog('card', { mode: sig.mode, says: said }); }
    }
    if (S.planning && !GL.planTick) GL.planTick = setTimeout(() => { GL.planTick = 0; paintSoon(true); }, 700);
    const box = NXP.box;
    if (sig.mode === 'ask' && NXP.hidden) nxFold(false, true);   // a question always opens the panel
    nxFightTabs(!!GL.battle);
    box.dataset.mode = sig.mode;
    box.dataset.tone = v.tone || ''; box.dataset.danger = sig.danger ? '1' : '';
    // folded away, the top line is the one thing to know (the big line), else what the box is about
    // (v141) in a battle, the fight screen (fight.js) takes the lines' place; folded away, its colour stays with the one line
    let fs = null; try { fs = nt ? nxMomentOf(sig, v) : nxFight(sig, v); } catch (e) { console.error(e); }   // never without a pick: the old lines show
    // (v143) without tabs: a moment that has to wait leaves the panel as it is, with the news in the bar over it
    const q = nt ? nxQPaint(sig, now) : null, wait = !!q && !q.open && q.news != null;
    if (nt) nxSixMark(sig, q);
    if (nt) nxBarPaint(fs ? nxBarHTML(fs, sig, q) : '', fs ? fs.tone : '');
    let bigChanged = false;
    if (!wait) {
      nxSet('ico', v.ico || ''); nxSet('head', NXP.hidden ? (fs ? esc(nxFoldLine(fs)) : (v.big || v.head || '').replace(/<br>/g, ' · ')) : fs ? esc(fs.head) : v.head || '');
      nxSet('warn', v.warn ? `<b class="nx-bang" aria-hidden="true"></b><span>${v.warn}</span>` : '');
      bigChanged = nxSet('big', v.big || '');
      nxSet('sub', v.sub || ''); nxSet('pred', v.pred || ''); const bodyChanged = nxSet('body', v.body || '');
      nxSet('acts', q && q.open ? (q.open === 'fight' && nxSixOn() ? nxSixActs() : '') : nxSixWord(v.act || ''));
      if (q && q.open) nxFightPaint(null, true); else nxFightPaint(fs, false, bodyChanged);
    }
    // a note from following the game (logged a catch, a faint…) with its Undo, for a few seconds
    // (v119) a note stays one or two lines: its details (one per line) open on a tap, and an open note stays until it's
    // closed (then fades 12 seconds later); the coach box keeps its room, so the plan is never covered
    const note = nxNoteNow();
    nxSet('note', note ? nxNoteHTML(note) : '');
    { const h = document.getElementById('play'); if (h) h.classList.toggle('nx-noted', !!note); if (NXP.tab !== 'coach') nxLookFit(); }   // (v143) Look up's six make room for it
    if (NXP.parts.note) NXP.parts.note.classList.toggle('nx-open', !!(note && note.open));
    if (note && !note.open && !NXP.noteT) NXP.noteT = setTimeout(() => { NXP.noteT = 0; paintSoon(true); }, 12100 - (Date.now() - note.at));
    const kind = wait ? '' : nxPopKind(NXP.key ? { key: NXP.key, danger: NXP.danger } : null, sig, bigChanged);
    if (kind) nxPop(kind);
    // a fight, a wild Pokémon, a question or danger brings Now back over a planning tab
    if (!nt && kind === 'pop' && NXP.tab !== 'coach' && (sig.danger || ['battle', 'wild', 'ask', 'learn'].includes(sig.mode))) setTimeout(() => go('coach'), 0);
    // the whole box scrolls (v54): with a long top line the body had no height left, and the odds row was out of reach
    if (!wait && sig.key !== NXP.key) box.scrollTop = 0;
    nxMore(box);
    if (!wait) { NXP.key = sig.key; NXP.danger = !!sig.danger; }
    nxPaintBar();
    { const cb = document.querySelector('.play-screen .nx-candy'), t = candyBanner() || setupBanner(); if (cb) { cb.hidden = !t; if (cb.innerHTML !== t) cb.innerHTML = t; } }
    candyAuto();
    lvlAsk();   // (v79) "Level up Pokémon?" when the level cap goes up (coach/candy.js)
    PLAY.overlay('');
    nxMarkMove(v);
    // the Coach battling for you reads the same context the old panel gave it (its next step and what to press)
    if (GL.pilot) { try { pilotStep(coachContext()); } catch (e) { pilotStop(`The Coach stopped battling for you (${esc(e && e.message || e)}).`); } }
  }
  /** (v119) The note to show: the newest, for 12 seconds, or for as long as its details are open. */
  function nxNoteNow() {
    const said = nxNoTabs() ? nxEventNotes() : null;   // (v143) one the panel says as a moment isn't a note too
    const n = !GL.ask && (said ? GL.notes.find(x => !said.has(x.id)) : GL.notes[0]);
    if (!n) return null;
    if (n.open) return n;
    return Date.now() - n.at < 12000 ? n : null;
  }
  /** (v119) A note: its summary (two lines at most), a Details / Hide key when it has more, its Undo, and when open its
   *  lines in a short list that scrolls on its own. */
  function nxNoteHTML(n) {
    const more = n.more && n.more.length ? n.more : null;
    // a long note with no list (more than two lines' worth) opens to its whole text the same way
    const long = !more && String(n.html).replace(/<[^>]*>/g, '').length > 110;
    const key = more || long ? `<button class="btn small ghost nx-note-more" data-nx="note" data-id="${n.id}" aria-expanded="${!!n.open}">${n.open ? 'Hide' : more ? `Details (${more.length})` : 'More'}</button>` : '';
    const undo = n.undo ? `<button class="btn small ghost" data-pc="undo" data-id="${n.id}">Undo</button>` : '';
    const list = more && n.open ? `<ul class="nx-note-list">${more.map(x => `<li>${x}</li>`).join('')}</ul>` : '';
    return `<span class="nx-note-t">${n.html}</span>${key}${undo}${list}`;
  }
  /** How the panel shows a new signal, given the last one (null at the start): 'pop' (the box comes in and the cursor
   *  bobs) for a new subject that matters (not a step down to walking) or danger appearing; 'bob' (the cursor only) for a
   *  new line on the same battle, wild Pokémon or move; '' (quiet) for the rest. */
  function nxPopKind(prev, sig, bigChanged) {
    const keyNew = !prev || sig.key !== prev.key;
    if (sig.danger && (keyNew || !prev.danger)) return 'pop';
    if (!prev) return '';
    if (keyNew) return sig.rank >= NX_RANK.route || sig.urgent ? 'pop' : '';
    return bigChanged && (sig.mode === 'battle' || sig.mode === 'wild' || sig.mode === 'learn') ? 'bob' : '';
  }
  /** When the box holds more than shows, its bottom edge fades out until you scroll to the end. */
  function nxMore(body) {
    if (!body.dataset.nxMore) { body.dataset.nxMore = '1'; body.addEventListener('scroll', () => nxMore(body), { passive: true }); }
    body.classList.toggle('nx-more', body.scrollHeight - body.clientHeight - body.scrollTop > 4);
  }
  function nxPop(kind) {
    const box = NXP.box;
    box.classList.remove('nx-pop', 'nx-bob'); void box.offsetWidth; box.classList.add('nx-' + kind);
    clearTimeout(NXP.popT); NXP.popT = setTimeout(() => box.classList.remove('nx-pop', 'nx-bob'), 2600);
  }
  /** The Coach's move marked on the game's own move menu while it is up: the bottom-left box, two moves by two, in the
   *  order the battle keeps them (Radical Red draws it where FireRed does: names from x 16 and 88, rows at y 120 and
   *  136 of the 240 x 160 screen). Your side's controller says when that menu takes input (live.js CTL.MOVE). Not in a
   *  double battle, where the menu is each battler's in turn. */
  function nxMarkMove(v) {
    const scr = document.querySelector('#play .play-screen'); if (!scr) return;
    let el = NXP.mark;
    if (!el || !el.isConnected) { el = NXP.mark = document.createElement('span'); el.className = 'nx-mark'; el.setAttribute('aria-hidden', 'true'); el.hidden = true; scr.appendChild(el); }
    const st = GL.st, me = GL.mons[0], B = GL.battle;
    const up = !!(v && v.mark != null && B && st && !st.double && LIVE && st.cb2 === LIVE.CB2.BATTLE && st.ctl === LIVE.CTL.MOVE && me && me.mv);
    const slot = up ? me.mv.indexOf(v.mark) : -1;
    if (String(slot) !== el.dataset.slot) el.dataset.slot = slot;
    el.hidden = slot < 0;
  }
