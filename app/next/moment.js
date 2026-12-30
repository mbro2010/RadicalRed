/* The Coach's layout, no tabs (v143, redesign version B): one panel that shows the moment and changes by itself, and
 * Look up for everything else, two taps away. The game stays in view and running the whole time.
 * nxQStep() decides when the panel may change: at once when nobody has touched the Coach for 5 seconds, else the news
 * waits in the bar on top and nothing under it moves. A screen you opened gives way only to a fight, a wild Pokémon, a
 * question or a loss, after the same 5 seconds; "Keep open" stops even that. What comes first stays nxSignal()'s order.
 * nxHappened() adds what just happened (a win, a catch, a faint, a new cap) as moments of their own, from the notes the
 * Coach already makes (follow.js), Undo included. nxMomentOf() says any view the fight screen's way (fight.js).
 * "Back to the tabs" in Look up's Settings (kept on this device) brings back the tab row, the ☰ menu and the panel under it.
 * A classic script in the coach/ scripts' shared scope, after fight.js; top-level names start nx. */
'use strict';
  const NX_TABS_KEY = 'rrcoach:coach-look';
  const NXQ = { tabs: false, q: null, moved: 0, timer: 0, bar: '', idx: '', seen: null, ev: [] };
  try { NXQ.tabs = localStorage.getItem(NX_TABS_KEY) === 'tabs'; } catch (e) { /* this device only */ }
  /** The look without tabs: on unless you went back to them. */
  const nxNoTabs = () => !NXQ.tabs;

  // ---------------- when the panel may change: plain functions of a small state ----------------
  // { live: the moment it shows, open: the screen you opened (null: none), keep: held open, news: the moment that waits,
  //   urgent: it may close an opened screen, touch: your last touch on the Coach, change: when it last changed by itself }
  const NX_QUIET = 5000, NX_DEAD = 500;
  const nxQFresh = live => ({ live: live || '', open: null, keep: false, news: null, urgent: false, touch: -1e9, change: -1e9 });
  /** The game is at this moment now: the state after it. */
  function nxQStep(q, key, urgent, now) {
    if (key === q.live) return q.news ? Object.assign({}, q, { news: null, urgent: false }) : q;
    q = Object.assign({}, q, { news: key, urgent: !!urgent });
    if (q.open && (q.keep || !q.urgent)) return q;
    if (now - q.touch < NX_QUIET) return q;
    return Object.assign(q, { live: key, news: null, urgent: false, open: null, keep: false, change: now });
  }
  /** Milliseconds until the waiting news may show (null: nothing waits, or it waits for you). */
  const nxQWait = (q, now) => (q.news == null || (q.open && (q.keep || !q.urgent)) ? null : Math.max(0, q.touch + NX_QUIET - now));
  /** You opened a screen, went back to the moment, or held a screen open. */
  const nxQGroup = scr => (['fight', 'foe', 'sixmore'].includes(scr) ? 'six' : scr);   // (v145) My six, their team and More are one thing to hold open
  const nxQOpen = (q, scr, now) => Object.assign({}, q, { open: scr, keep: !!scr && q.keep && nxQGroup(q.open) === nxQGroup(scr), touch: now });
  const nxQBack = (q, now) => Object.assign({}, q, { open: null, keep: false, live: q.news == null ? q.live : q.news, news: null, urgent: false, touch: now });
  const nxQKeep = q => Object.assign({}, q, { keep: !!q.open && !q.keep });
  /** A tap so soon after the panel changed by itself was meant for what was there before. */
  const nxQDead = (q, now) => now - q.change < NX_DEAD;
  /** What counts as the same moment: a Rare Candy or set-up job is one, however often its own steps change. */
  const nxMomentKey = s => (s.mode === 'candy' ? (s.O ? s.key : 'candy') : s.mode === 'setup' ? 'setup' : s.key);
  /** What may close a screen you opened: a fight, a wild Pokémon, a question (a new move is one) or a loss. */
  const nxMomentUrgent = s => ['battle', 'wild', 'ask', 'learn', 'lost'].includes(s.mode);
  /** The Coach is pressing the game's buttons for you: its Stop stays in reach whatever is open. */
  const nxMomentStop = s => (GL.pilot ? 'pilot-stop' : s.mode === 'candy' && !s.O ? 'candy-stop' : s.mode === 'setup' ? 'setup-stop' : '');

  // ---------------- what just happened ----------------
  const NX_EV_ORDER = { lost: 0, badge: 1, after: 2, caught: 3 };
  /** One of the Coach's notes (follow.js) as something that happened, or null for the rest (they stay notes). */
  function nxEventOf(n) {
    const t = nxPlain(n.html); let m;
    if (!n.undo) return null;
    if ((m = /^(.+) fainted: marked as dead\.$/.exec(t))) return { kind: 'lost', who: [m[1]], notes: [n] };
    if ((m = /^Beat (.+?)(?:: level cap (\d+) → (\d+))?\.$/.exec(t))) return Object.assign({ who: [m[1]], notes: [n] }, m[2] ? { kind: 'badge', from: +m[2], to: +m[3] } : { kind: 'after' });
    if ((m = /^Caught (.+) on (.+): logged as your encounter there\.$/.exec(t))) return { kind: 'caught', who: [m[1]], area: m[2], notes: [n] };
    return null;
  }
  /** Take in the notes made since the last look. What came with one battle is said once: a loss names the fight it was in,
   *  a win with a loss in it isn't also a win on its own, and a new cap comes after the loss. */
  function nxTakeNotes(now) {
    const first = !NXQ.seen, seen = NXQ.seen || new Set(), fresh = GL.notes.filter(n => !seen.has(n.id));
    NXQ.seen = new Set(GL.notes.map(n => n.id));
    for (const n of fresh.reverse()) {
      const e = first && now - n.at > 3000 ? null : nxEventOf(n); if (!e) continue;
      Object.assign(e, { id: n.id, at: n.at, area: e.area || GL.area || '' });
      const near = NXQ.ev.filter(x => Math.abs(x.at - e.at) < 5000), lost = near.find(x => x.kind === 'lost');
      if (e.kind === 'lost' && lost) { lost.who.push(...e.who); lost.notes.push(n); continue; }
      if (e.kind === 'lost') { const win = near.find(x => x.kind === 'badge' || x.kind === 'after'); if (win) { e.beat = win.who[0]; if (win.kind === 'after') NXQ.ev.splice(NXQ.ev.indexOf(win), 1); } }
      else if ((e.kind === 'after' || e.kind === 'badge') && lost) { lost.beat = e.who[0]; if (e.kind === 'after') continue; }
      if (e.kind === 'caught') e.clean = true; else e.clean = !GL.party.some(g => g && g.maxHp > 0 && g.hp === 0);
      NXQ.ev.push(e);
    }
    NXQ.ev.sort((a, b) => (Math.abs(a.at - b.at) < 5000 ? NX_EV_ORDER[a.kind] - NX_EV_ORDER[b.kind] : a.at - b.at));
  }
  /** The signal, or what just happened in its place while you're out walking. It stays until the next thing: another
   *  place or battle, your OK, or (a plain win or a catch) 45 seconds. */
  function nxHappened(sig, now) {
    nxTakeNotes(now);
    if (!NXQ.ev.length) return sig;
    if (sig.mode === 'battle' || sig.mode === 'wild' || sig.mode === 'start' || sig.mode === 'title') { NXQ.ev = []; return sig; }
    if (!['walk', 'route', 'boss'].includes(sig.mode)) return sig;   // a question, a new move, a job: first, then this
    for (;;) {
      const e = NXQ.ev[0]; if (!e) return sig;
      e.notes = e.notes.filter(n => n.undo);   // undone: it didn't happen
      if (e.kind === 'lost') e.who = e.notes.map(n => nxEventOf(n).who[0]);
      if (!e.shown) { e.shown = now; e.base = sig.key; }
      if (sig.key !== e.base && now - e.shown < 4000) e.base = sig.key;   // the run catching up with the win
      if (e.notes.length && sig.key === e.base && !((e.kind === 'after' || e.kind === 'caught') && now - e.shown > 45000)) return { mode: e.kind, key: `${e.kind}:${e.id}`, rank: 3, e, urgent: e.kind === 'lost' };
      NXQ.ev.shift();
    }
  }
  /** Its words, as a view (signal.js nxView). */
  function nxHappenedView(s) {
    const e = s.e, who = esc(e.who[0] || ''), ico = nxIco(nxLead());
    const ok = '<button class="btn primary nx-act" data-nx="ev-ok">OK</button>';
    const undo = (n, t) => `<button class="btn nx-act ghost" data-pc="undo" data-id="${n.id}">${t}</button>`;
    if (e.kind === 'lost') {
      const r = S.roster.find(m => m.box === 'dead' && monShort(m) === e.who[0] && m.died), in1 = r && r.died.before;
      return { ico, head: e.beat ? `You beat ${esc(e.beat)}, but lost ${e.who.length > 1 ? e.who.length : 'one'}.` : `You lost ${e.who.length > 1 ? e.who.length : 'one'}.`, tone: 'gone',
        big: e.who.length > 1 ? `${e.who.length} are gone` : `${who} is gone`,
        sub: e.who.length > 1 ? `${listAnd(e.who.map(esc))} fainted, so they’re out of your run.` : `It fainted${in1 && !e.beat ? ` against ${esc(in1)}` : ''}, so it’s out of your run.`,
        act: ok + e.notes.map(n => undo(n, e.notes.length > 1 ? `${esc(nxEventOf(n).who[0])} didn’t faint` : 'That didn’t happen')).join('') };
    }
    if (e.kind === 'caught') {
      const r = S.roster.find(m => monShort(m) === e.who[0]);
      return { ico, head: `Caught on ${esc(e.area)}.`, tone: 'go', big: who, sub: `It’s your catch for this area${r && r.lv ? `, at level ${r.lv}` : ''}.`, act: ok + undo(e.notes[0], 'Undo') };
    }
    const hurt = nxHurt(), heal = hurt.length ? `Heal before your next fight: ${nxHurtLine(hurt[0])}${hurt.length > 1 ? ` and ${hurt.length - 1} more` : ''}` : '';
    if (e.kind === 'badge') {
      const nb = D.bosses[nextBoss()];
      return { ico, head: `You beat ${who}.`, tone: 'go', big: `Level cap ${e.to}`, sub: `It was ${e.from}.${nb ? ` ${esc(nb.n)} is next.` : ''}`, pred: heal, body: nxTracker(), act: ok + undo(e.notes[0], 'Undo') };
    }
    return { ico, head: `You beat ${who}.`, tone: 'go', big: e.clean ? 'Nobody fainted' : `Beat ${who}`, sub: heal, body: nxTracker(), act: ok + undo(e.notes[0], 'Undo') };
  }
  /** The note to show: not one the panel is saying as a moment. */
  const nxEventNotes = () => new Set(NXQ.ev.flatMap(e => e.notes.map(n => n.id)));

  // ---------------- any view, said the fight screen's way ----------------
  /** The model fight.js draws: a fight's own, or any other view's words with its body (the encounters, the checklist, the
   *  party) under them. Blue: go on. Yellow: something to see to first. Navy: neither. Black: one is gone. */
  function nxMomentOf(s, v) {
    const f = nxFight(s, v); if (f) return f;
    const tone = v.tone === 'gone' ? 'gone' : v.tone === 'warn' || v.warn || s.mode === 'ask' || (s.mode === 'learn' && !s.L.done) ? 'care' : v.tone === 'go' ? 'safe' : 'plain';
    return { moment: true, tone, head: nxPlain(v.head).replace(/ · /g, ', '), think: false, verb: '', name: nxPlain(v.big), risk: '', why: nxPlain(v.warn),
      lines: [v.sub, v.pred].map(x => nxPlain(x).split(' · ').map(t => t.charAt(0).toUpperCase() + t.slice(1)).join('. ')).filter(Boolean), alt: '', teams: false, halves: null };
  }
  /** The bar: what the game is at now, with its risk in words, and the way to it. */
  function nxBarHTML(M, s, q) {
    if (!q.open && q.news == null) return '';
    const name = nxFoldLine(Object.assign({}, M, { risk: '' })), who = (s.mode === 'battle' || s.mode === 'wild') && M.head ? M.head.split(/, (?:turn|your)|\. (?=Final|Still)/)[0] + ': ' : '';
    const stop = nxMomentStop(s);
    return `<button class="nx-nb-go" data-nx="jump"><b>${esc(who + (M.think ? 'still checking' : name))}</b>${M.risk && !M.think ? `<i>${esc(M.risk.replace(/ to faint$/, ''))}</i>` : ''}<span>${q.news == null ? 'Back' : 'Show'}</span></button>${stop ? `<button class="nx-nb-stop" data-pc="${stop}">Stop</button>` : ''}`;
  }

  // ---------------- Look up: everything else ----------------
  const NX_LOOK = { index: 'Look up', fight: 'My six', areas: 'Catches', team: 'Party', run: 'What’s next', end: 'Run', set: 'Settings', side: 'Side quests', check: 'Quick check', runs: 'Past runs', more: 'More', foe: 'Their team', sixmore: 'More' };
  /** The screens the coach/ scripts don't know (their own go() never names them): a redraw leaves them open. */
  const nxOwnScreen = scr => scr === 'index' || scr === 'set' || scr === 'end' || scr === 'foe' || scr === 'sixmore';
  function nxIndexHTML() {
    const b = planBoss() || D.bosses[nextBoss()] || null, P = b ? nxPlanOf(b) : null, a = nxArea(), hurt = nxHurt().length, r = runSummary();
    let six = b ? `Not planned yet for ${esc(b.n)}` : 'No fight to plan';
    if (P && P.busy) six = `Planning ${esc(b.n)}, ${nxPct(P.frac)}`;
    else if (P && P.res) { const O = prepOpen(prepItems(P.res)), left = O.todo.filter(x => !x.gone).length; six = left ? `${left} change${left === 1 ? '' : 's'} before ${esc(b.n)}` : `Ready for ${esc(b.n)}${O.short ? `, but ${O.short}` : ''}`; }
    const tile = (scr, sub) => `<button class="nx-tile" data-nx="open" data-s="${scr}"><b>${NX_LOOK[scr]}</b><span>${sub}</span></button>`;
    return `<div class="nx-tiles">${tile('fight', six)}${tile('areas', nxEncounterOpen(a) ? `${esc(a.n)} is still open` : `${r.caught} caught so far`)}${tile('team', hurt ? `${hurt} need${hurt === 1 ? 's' : ''} healing` : `${nxParty().length} with you, ${r.fainted} lost`)}
      ${tile('run', nextBoss() != null && D.bosses[nextBoss()] ? `Next: ${esc(D.bosses[nextBoss()].n)}` : 'Every step, in order')}${tile('end', `Run ${S.run.no || 1}, ${badgesGot().size} badge${badgesGot().size === 1 ? '' : 's'}, cap ${r.cap}`)}${tile('set', 'Saves, sound, side quests')}</div>`;
  }
  // (v164) all six of Look up in view without scrolling, however short the panel is (a phone with the browser's bars showing): the
  // first step (next.css, data-look) at which they end inside it. Three across, then without its title, then shorter tiles,
  // then without the note under them (the bar over them says the same and has its Stop)
  const NX_LOOK_STEPS = 6;
  function nxLookFit() {
    const el = NXP.plan, t = el && !el.hidden && el.querySelector('.nx-tiles');
    if (el && !t) delete el.dataset.look;
    if (t && el.clientHeight) for (let k = 0; k < NX_LOOK_STEPS; k++) { el.dataset.look = k; if (t.getBoundingClientRect().bottom - el.getBoundingClientRect().top + el.scrollTop + 4 <= el.clientHeight) break; }
    nxPlanMore();
  }
  /** More below, in whatever is open: its last lines fade out, so it doesn't look like the end. */
  function nxPlanMore() { const el = NXP.plan; if (el) el.classList.toggle('nx-more', !el.hidden && el.scrollHeight - el.clientHeight - el.scrollTop > 6); }
  /** What the ☰ menu held that the six don't: nothing in it is lost. */
  function nxSetHTML() {
    const game = !!(PLAY && PLAY.inGame), row = (attr, t, sub) => `<button class="nx-row" ${attr}><b>${t}</b><span>${sub}</span></button>`;
    const saved = S.example ? 'Example team, not saved' : store.mode === 'db' ? 'Your run is saved to your account' : store.mode === 'local' ? 'Your run is saved on this device only' : 'Loading your run…';
    return `<div class="nx-rows">
      ${game && document.fullscreenEnabled ? row('data-nx="full"', 'Full screen', document.fullscreenElement ? 'On' : 'Off') : ''}
      ${row('data-nx="saves"', 'Saves and game settings', 'Pauses the game')}
      ${game ? row(`data-nx="sound" aria-pressed="${!!PLAY.soundOn}"`, 'Sound', PLAY.soundOn ? 'On' : 'Off') : ''}
      ${row('data-go="side"', 'Side quests and services', 'Trials, gifts, tutors')}
      ${row('data-go="check"', 'Quick check', 'Any matchup')}
      ${row('data-go="runs"', 'Past runs and starters', `${S.history.length} past run${S.history.length === 1 ? '' : 's'}`)}
      ${row('data-nx="tabs-look"', 'Back to the tabs', 'The look before this one')}
      ${game ? row('data-nx="quit"', 'Stop playing', 'Back to the start page') : ''}
    </div>${followHTML()}
    <p class="small muted">${esc(saved)}${store.note ? `. ${esc(store.note)}` : ''}${PLAY ? `<br>${esc(PLAY.versionLine)}` : ''}</p>${nxOldLink()}`;
  }
  /** Over an opened screen: its name, and Keep open. */
  const nxLookHead = q => `<h2>${nxSixHead(q.open) || NX_LOOK[q.open] || ''}</h2>${q.open === 'foe' || q.open === 'sixmore' ? '<button class="nx-keep" data-nx="six">My six</button>' : q.open === 'fight' && !nxSixOn() ? '<button class="nx-keep" data-nx="six-long">Six cards</button>' : ''}${q.open === 'index' ? '' : `<button class="nx-keep" data-nx="keep" aria-pressed="${q.keep}">${q.keep ? 'Kept open' : 'Keep open'}</button>${q.open === 'fight' && nxSixOn() ? '<button class="nx-keep nx-back" data-nx="jump">Back</button>' : ''}`}`;

  // ---------------- the panel's side of it (panel.js, shell.js) ----------------
  const nxQ = () => NXQ.q || (NXQ.q = nxQFresh());
  /** Open one of the screens in the panel; the game plays on. */
  function nxOpen(scr) {
    if (NXP.hidden) nxFold(false, true);
    NXQ.q = nxQOpen(nxQ(), scr, Date.now());
    if (nxOwnScreen(scr)) { S.screen = 'coach'; nxTab(scr); } else go(scr);
    paintSoon(true);
  }
  /** Back to the moment. */
  function nxHome() {
    NXQ.q = nxQBack(nxQ(), Date.now());
    S.screen = 'coach'; nxTab('coach'); paintSoon(true);
  }
  /** What you just pressed is what the panel should show next: no 5 seconds' wait for it. */
  const nxNow = () => { nxQ().touch = -1e9; };
  /** Tabs, or none, on this device. */
  function nxSetTabs(on) {
    NXQ.tabs = !!on;
    try { localStorage.setItem(NX_TABS_KEY, on ? 'tabs' : 'none'); } catch (e) { /* this device only */ }
    NXQ.q = nxQFresh(); NXQ.ev = []; NXQ.seen = null;
    nxLookKey(); nxBarPaint('');
    if (NXP.el) { S.screen = 'coach'; nxTab('coach'); nxFightPaint(null); }
    paintSoon(true);
  }
  /** The key at the panel's bottom right: Look up, or ☰ with the tabs. */
  function nxLookKey() {
    const h = document.getElementById('play'), b = NXP.el && NXP.el.querySelector('.nx-menu-key'), nt = nxNoTabs();
    if (h) h.classList.toggle('nx-nt', nt);
    if (!b) return;
    b.dataset.nx = nt ? 'index' : 'menu';
    b.title = nt ? 'Look up: your six, catches, party, what’s next, the run, settings' : 'Menu: your run, team, plans, saves';
    if (nt) { b.removeAttribute('aria-haspopup'); b.removeAttribute('aria-controls'); } else { b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-controls', 'nx-menu'); }
    b.innerHTML = nt ? 'Look up' : '<span class="bars" aria-hidden="true"></span><span class="nx-vh">Menu</span>';
  }
  function nxBarPaint(html, tone) {
    const el = NXP.bar, h = document.getElementById('play'); if (!el) return;
    if (NXQ.bar !== html) { NXQ.bar = html; el.innerHTML = html; el.hidden = !html; if (h) h.classList.toggle('nx-bar-on', !!html); }
    el.dataset.tone = tone || '';
    // over a moment it covers that moment's top line and no more
    const hd = html && nxQ().open == null && NXP.box && NXP.box.querySelector('.nx-head'), px = hd && hd.offsetHeight ? hd.offsetTop + hd.offsetHeight + 3 : 0;
    el.style.height = px ? px + 'px' : '';
  }
  /** The state with this paint's signal in it; a screen it closed goes back to the moment, and news that waits is looked
   *  at again when its time is up. */
  function nxQPaint(sig, now) {
    const was = nxQ(), q = NXQ.q = nxQStep(was, nxMomentKey(sig), nxMomentUrgent(sig), now);
    if (was.open && !q.open) { S.screen = 'coach'; nxTab('coach'); }
    clearTimeout(NXQ.timer);
    if (q.open === 'index') { const h = nxIndexHTML(); if (h !== NXQ.idx) { NXQ.idx = h; main.innerHTML = h; nxLookFit(); } }   // the six lines keep up
    nxSixKeep(q);   // (v145) and your six cards
    const w = nxQWait(q, now); if (w != null) NXQ.timer = setTimeout(() => paintSoon(true), w + 30);
    return q;
  }
  /** Your touches on the Coach (never the game's pad): the 5 seconds start again, and a tap just after a change is dropped. */
  function nxQBind(el) {
    const touch = () => { NXQ.moved = Date.now(); if (nxNoTabs()) nxQ().touch = NXQ.moved; };
    for (const k of ['pointerdown', 'wheel', 'keydown', 'input']) el.addEventListener(k, touch, { passive: true, capture: true });
    el.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || e.buttons) touch(); }, { passive: true, capture: true });
    el.addEventListener('scroll', () => { if (Date.now() - NXQ.moved < 1500) touch(); }, { passive: true, capture: true });   // a flick still rolling, not the panel's own scroll
    el.addEventListener('click', e => { if (nxNoTabs() && nxQDead(nxQ(), Date.now()) && e.target.closest('button,a') && !e.target.closest('[data-nx="full"]')) { e.stopPropagation(); e.preventDefault(); } }, true);
  }
  /** The panel's own buttons for this. */
  function nxMomentClick(what, b) {
    const q = nxQ();
    if (what === 'index') { if (q.open === 'index') nxHome(); else nxOpen('index'); }
    else if (what === 'open') { if (b.dataset.s === 'fight' && nxSixOn()) S.planBoss = S.planPicked = null; nxOpen(b.dataset.s); }   // (v145) My six is for the fight ahead
    else if (what === 'jump') nxHome();
    else if (what === 'keep') { NXQ.q = nxQKeep(q); b.parentNode.innerHTML = nxLookHead(NXQ.q); const k = NXP.plan.querySelector('.nx-keep'); if (k) k.focus({ preventScroll: true }); paintSoon(true); }
    else if (nxSixClick(what, b)) { /* (v145) six.js */ }
    else if (what === 'ev-ok') { NXQ.ev.shift(); nxNow(); paintSoon(true); }
    else return false;
    return true;
  }
