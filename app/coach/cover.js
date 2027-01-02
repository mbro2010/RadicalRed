  // ---------------- (v174) a cover over the game while the Coach sets the party up ----------------
  // That part runs as fast as the device can (v171), so the picture jumps from menu to menu. On the Coach's own page a plain
  // card covers it meanwhile. It only hides the picture: touches go through it, and nothing waits for it. It goes the moment the
  // job ends, a battle starts, a question is the player's, or the game thread has got nowhere for STALL ms.
  const COVER = { SETUP: 'Setting Up Fight. One moment', CANDY: 'Leveling up Pokemon. One moment', STALL: 10000, moved: 0, seen: '' };
  /** What it says now ('' for no cover). P: the game thread's goal ({ id, kind, at }), or null. */
  function coverText(on, G, P, now) {
    const C = G.candy, busy = !!(G.setup || G.setupLvl || G.lvl || C || G.candyClosing || P && (P.kind === 'party' || P.kind === 'candy'));
    const sig = busy ? `${P ? P.id + ':' + P.at : ''}|${C ? C.pid + ':' + C.paused : ''}|${G.setup ? 's' : ''}` : '';
    if (sig !== COVER.seen) { COVER.seen = sig; COVER.moved = now; }
    if (!on || !busy || G.battle) return '';
    if (C && (C.manual || C.paused === 'move' || C.paused === 'evolving')) return '';   // a move or an evolution to settle by hand
    if (now - COVER.moved > COVER.STALL) return '';
    const candy = C ? !C.item : !G.setup && (G.setupLvl || G.lvl || G.candyClosing || P && P.kind === 'candy');
    return candy ? COVER.CANDY : COVER.SETUP;
  }
  function coverPaint() {
    const scr = document.querySelector('#play .play-screen'); if (!scr) return;
    const on = typeof CP !== 'undefined' && CP.on && !!PLAY && PLAY.inGame, t = coverText(on, GL, on ? PLAY.pilotNow : null, Date.now());
    let el = scr.querySelector('.cp-cover');
    if (!el) {
      if (!t) return;
      el = document.createElement('div'); el.className = 'cp-cover'; el.hidden = true; el.setAttribute('role', 'status');
      el.innerHTML = '<b></b><span class="cp-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
      scr.appendChild(el);
    }
    if (t && el.firstChild.textContent !== t) el.firstChild.textContent = t;
    if (el.hidden === !!t) el.hidden = !t;
  }
  setInterval(coverPaint, 100);
