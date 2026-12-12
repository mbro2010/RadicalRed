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
      <p class="small muted" style="margin:0">Each asks first.</p></section>`;
    return `<section class="card nx-end">${head}
      <p style="margin:0"><b>${NXE.ask === 'new' ? `End run #${no} and start run #${no + 1}?` : `End run #${no}?`}</b></p>
      <div class="row"><button class="btn primary" data-nx="end-go">Yes, end run #${no}</button><button class="btn" data-nx="end-no">Cancel</button></div>
      <span class="seg" role="group" aria-label="How it ended">${Object.entries(RESULT).map(([k, [l]]) => `<button data-nx="end-res" data-k="${k}" aria-pressed="${NXE.res === k}">${l}</button>`).join('')}</span>
      <p class="small" style="margin:0">Run #${no} goes into your history as it is now${nb ? ` (ended at ${esc(nb.n)})` : ''}. The game goes back to the title screen with no save loaded, so you can start a new save file, and run #${no + 1} starts empty. Your saves and backups all stay.</p></section>`;
  }
  async function nxEndGo() {
    if (NXE.busy) return;
    const fresh = NXE.ask === 'new', res = NXE.res, nb = D.bosses[nextBoss()], at = res === 'win' || !nb ? '' : `${nb.n} (cap ${nb.cap})`;
    NXE.busy = true; nxTab('end');
    try {
      const close = () => closeRun(res, at, fresh);
      if (PLAY && PLAY.inGame && PLAY.resetToTitle) await PLAY.resetToTitle(close); else await close();
      NXE.ask = null; NXE.busy = false;
      go('coach');
      flash(`Run #${S.run.no - 1} is in your history. Run #${S.run.no} starts empty: start a new save file on the title screen.`);
    } catch (e) {
      NXE.busy = false; nxTab('end');
      flash(`Ending the run didn’t finish (${esc((e && e.message) || String(e))}).`);
    }
  }
  const nxIsTab = scr => NX_TABS.some(([k]) => k === scr);
  function nxTab(scr) {
    if (!NXP.el && !nxDock()) return;
    const plan = NXP.plan, was = NXP.tab;
    NXP.tab = scr;
    NXP.el.querySelectorAll('.nx-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.t === scr)));
    if (scr === 'coach') {
      if (main.parentNode === plan) { main.innerHTML = ''; const pg = document.getElementById('nx-page'); if (pg) pg.appendChild(main); }
      plan.hidden = true; NXP.box.hidden = false;
      return;
    }
    if (main.parentNode !== plan) plan.appendChild(main);
    main.hidden = false;
    if (scr === 'areas' && was !== 'areas' && GL.area && D.areas.some(a => a.n === GL.area)) S.openArea = GL.area;   // the route you're on, open
    const keep = was === scr ? plan.scrollTop : 0;
    if (scr === 'end') main.innerHTML = nxEndHTML(); else renderScreen(scr);
    if (scr === 'team' && typeof nxRunLine === 'function') main.insertAdjacentHTML('afterbegin', nxRunLine());   // the cap, the next boss
    NXP.box.hidden = true; plan.hidden = false;
    plan.scrollTop = keep;
    // opened anew: straight to the step to do now, or the route you're on
    const to = was === scr ? null : scr === 'run' ? main.querySelector('#now') : scr === 'areas' && S.openArea ? main.querySelector(`details.area[data-area="${CSS.escape(S.openArea)}"]`) : null;
    if (to) plan.scrollTop = to.getBoundingClientRect().top - plan.getBoundingClientRect().top - 8;
  }
  const NX_FF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l8 6-8 6zM12 6l8 6-8 6z" fill="currentColor"/></svg>';
  /** The panel, made once, in play.js's place for the Coach (.play-coach): the box, then the bar. */
  function nxDock() {
    if (NXP.el) return NXP;
    if (!ensurePlay()) return null;
    const el = PLAY.coachEl; if (!el) return null;
    el.innerHTML = `<div class="nx-panel">
      <div class="nx-tabs" role="tablist" aria-label="The Coach">${NX_TABS.map(([k, t]) => `<button class="nx-tab" role="tab" data-nx="tab" data-t="${k}" aria-selected="${k === 'coach'}">${t}</button>`).join('')}</div>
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
      <div class="nx-plan" role="tabpanel" hidden></div>
      <div class="nx-note" hidden></div>
      <div class="nx-bar">
        <div class="nx-acts"></div>
        <button class="nx-key nx-menu-key" data-nx="menu" aria-haspopup="dialog" aria-controls="nx-menu" title="Menu: your run, team, plans, saves"><span class="bars" aria-hidden="true"></span><span class="nx-vh">Menu</span></button>
      </div>
    </div>`;
    // v54: fast-forward is a see-through key centred along the game's top edge, and Select sits beside Start; the room
    // they took goes to the Coach's box
    const G = el.closest('.play-game') || document, scr = G.querySelector('.play-screen');
    if (scr && !scr.querySelector('.nx-ff')) scr.insertAdjacentHTML('beforeend', `<button class="nx-ff" data-nx="ff" aria-pressed="false" title="Game speed: 1×, 2×, 3×">${NX_FF}<span>1×</span></button>`);
    // v55: Rare Candies' tap-to-stop banner, under fast-forward (v56: the party set-up's too)
    if (scr && !scr.querySelector('.nx-candy')) { scr.insertAdjacentHTML('beforeend', '<button class="nx-candy" role="status" hidden></button>'); scr.querySelector('.nx-candy').addEventListener('click', () => { candyStop(); setupStop(); }); }
    const sel = G.querySelector('.pad-half.left [data-k="SELECT"]'), st = G.querySelector('.pad-half.right [data-k="START"]');
    if (sel && st) { const ss = document.createElement('div'); ss.className = 'pad-ss'; st.before(ss); ss.append(sel, st); }
    NXP.el = el;
    NXP.box = el.querySelector('.nx-box'); NXP.plan = el.querySelector('.nx-plan'); NXP.tab = 'coach';
    for (const k of ['warn', 'big', 'sub', 'pred', 'body', 'note']) NXP.parts[k] = el.querySelector('.nx-' + k);
    NXP.parts.ico = el.querySelector('.nx-ico'); NXP.parts.head = el.querySelector('.nx-head-t'); NXP.parts.acts = el.querySelector('.nx-acts');
    // play.js's speed line (Saving…, or what a slow device manages) moves into the box's top line
    const sp = document.querySelector('#play .play-speed'); if (sp) el.querySelector('.nx-head').insertBefore(sp, el.querySelector('.nx-fold'));
    el.addEventListener('click', nxPanelClick);
    el.addEventListener('change', onCoachChange);
    nxBindSwipe(NXP.box);
    nxFold(NXP.hidden, true);
    return NXP;
  }
  function nxPanelClick(e) {
    const b = e.target.closest('[data-pc],[data-nx]'); if (!b) return;
    if (b.dataset.pc) { onCoachClick(e); return; }
    const what = b.dataset.nx;
    if (what === 'fold') nxFold(!NXP.hidden);
    else if (what === 'tab') { if (NXP.hidden) nxFold(false); if (b.dataset.t === 'end') { S.screen = 'coach'; nxTab('end'); } else go(b.dataset.t); }
    else if (what === 'end-ask') { NXE.ask = b.dataset.k; nxTab('end'); }
    else if (what === 'end-res') { NXE.res = b.dataset.k; nxTab('end'); }
    else if (what === 'end-no') { NXE.ask = null; nxTab('end'); }
    else if (what === 'end-go') nxEndGo();
    else if (what === 'setup') {
      const bi = +b.dataset.bi, res = nxPlanOf(D.bosses[bi]).res;
      if (res) setupParty(res, bi).catch(err => flash(`The party set-up wasn’t saved (${esc((err && err.message) || String(err))}).`));
    }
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
    let sig, v;
    try { sig = nxSignal(); v = nxView(sig); }
    catch (e) { sig = { mode: 'err', key: 'err', rank: 0 }; v = { ico: nxIco(null), head: 'The Coach', big: 'The Coach hit a snag', sub: esc(e && e.message || e) }; }
    if (S.planning && !GL.planTick) GL.planTick = setTimeout(() => { GL.planTick = 0; paintSoon(true); }, 700);
    const box = NXP.box;
    if (sig.mode === 'ask' && NXP.hidden) nxFold(false, true);   // a question always opens the panel
    box.dataset.mode = sig.mode;
    box.dataset.tone = v.tone || ''; box.dataset.danger = sig.danger ? '1' : '';
    // folded away, the top line is the one thing to know (the big line), else what the box is about
    nxSet('ico', v.ico || ''); nxSet('head', NXP.hidden ? (v.big || v.head || '').replace(/<br>/g, ' · ') : v.head || '');
    nxSet('warn', v.warn ? `<b class="nx-bang" aria-hidden="true"></b><span>${v.warn}</span>` : '');
    const bigChanged = nxSet('big', v.big || '');
    nxSet('sub', v.sub || ''); nxSet('pred', v.pred || ''); nxSet('body', v.body || '');
    nxSet('acts', v.act || '');
    // a note from following the game (logged a catch, a faint…) with its Undo, for a few seconds
    const note = !GL.ask && GL.notes[0] && Date.now() - GL.notes[0].at < 12000 ? GL.notes[0] : null;
    nxSet('note', note ? `<span>${note.html}</span>${note.undo ? `<button class="btn small ghost" data-pc="undo" data-id="${note.id}">Undo</button>` : ''}` : '');
    if (note && !NXP.noteT) NXP.noteT = setTimeout(() => { NXP.noteT = 0; paintSoon(true); }, 12100 - (Date.now() - note.at));
    const kind = nxPopKind(NXP.key ? { key: NXP.key, danger: NXP.danger } : null, sig, bigChanged);
    if (kind) nxPop(kind);
    // a fight, a wild Pokémon, a question or danger brings Now back over a planning tab
    if (kind === 'pop' && NXP.tab !== 'coach' && (sig.danger || ['battle', 'wild', 'ask', 'learn'].includes(sig.mode))) setTimeout(() => go('coach'), 0);
    // the whole box scrolls (v54): with a long top line the body had no height left, and the odds row was out of reach
    if (sig.key !== NXP.key) box.scrollTop = 0;
    nxMore(box);
    NXP.key = sig.key; NXP.danger = !!sig.danger;
    nxPaintBar();
    { const cb = document.querySelector('.play-screen .nx-candy'), t = candyBanner() || setupBanner(); if (cb) { cb.hidden = !t; if (cb.innerHTML !== t) cb.innerHTML = t; } }
    candyAuto();
    PLAY.overlay('');
    nxMarkMove(v);
    // the Coach battling for you reads the same context the old panel gave it (its next step and what to press)
    if (GL.pilot) { try { pilotStep(coachContext()); } catch (e) { pilotStop(`The Coach stopped battling for you (${esc(e && e.message || e)}).`); } }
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
