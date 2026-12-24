/* The Coach's layout, the fight screen (v141, redesign version A): in a battle the pick fills the panel and the panel's
 * colour is its risk, always with the word and the percent beside it. Grey with only the pick's outline while the
 * played-out check is still at work, so one that can still change never looks final.
 * nxFight() turns what the panel already says (signal.js: nxSignal, nxView) into a short model; nxFightHTML() draws it;
 * nxFitCall() sizes the pick to its room. Nothing here chooses a move. "Fight screen: Old" in ☰ (kept on this device)
 * goes back to the panel as it was; nothing else in the panel depends on this file.
 * A classic script in the coach/ scripts' shared scope, after signal.js; top-level names start nx. */
'use strict';
  const NX_LOOK_KEY = 'rrcoach:fight-look';
  const NXF = { look: 'new', ctx: null, html: '', tone: '' };
  try { if (localStorage.getItem(NX_LOOK_KEY) === 'old') NXF.look = 'old'; } catch (e) { /* this device only */ }
  const nxLookNew = () => NXF.look === 'new' || nxNoTabs();   // (v143) without tabs there is only this one (moment.js)
  function nxSetLook(v) {
    NXF.look = v === 'old' ? 'old' : 'new';
    try { localStorage.setItem(NX_LOOK_KEY, NXF.look); } catch (e) { /* this device only */ }
    paintSoon(true);
  }

  // ---------------- what it says ----------------
  /** Panel words as plain text: no tags, the entities esc() makes back as characters. */
  const nxPlain = h => String(h || '').replace(/[.]?<br\s*\/?>/g, '. ').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  /** A pick's label in two parts, the small line and the big one: "Use Flare Blitz", "Switch to Bronzong", and a double
   *  battle's "switch to Cy" and "Cut on Geodude" (whose plain moves have no "Use"). */
  function nxCall(label) {
    const t = String(label || '').replace(/ \(your Z-Move\)$/, ''), m = /^(use|switch to) (.+)$/i.exec(t);
    return m ? { verb: /^s/i.test(m[1]) ? 'Switch to' : 'Use', name: m[2] } : { verb: '', name: t };
  }
  /** A risk in words and colour: the same steps as the warning and the danger line (signal.js). */
  const nxRiskTone = r => (r == null ? 'plain' : r < NX_WARN ? 'safe' : r < NX_DANGER ? 'care' : 'bad');
  const nxRiskWord = r => (r < NX_WARN ? 'Low risk' : r < NX_DANGER ? 'Some risk' : 'High risk');
  /** A hard turn's warning (live.js: hardTurnLine, sacrificeLine) without what the screen already says beside it: the faint
   *  chance, what the switch costs ("If not that"), and a reason given twice. Its advice and odds stay word for word. */
  function nxShortWarn(t) {
    const played = /^Planned loss: .*, the cheapest choice\..*?(?:Played out: (\w)(.*))?$/.exec(t);
    if (played) return `Planned loss, the cheapest choice.${played[1] ? ` ${played[1].toUpperCase()}${played[2]}` : ''}`;
    if (!/faints whatever you pick/.test(t)) return t;
    return t.replace(/( and can’t move): .*?, so staying in costs least\./, '$1.').replace(/( for after): it does best against this one/, '$1');
  }
  /** The next best choice, from the played-out check when it's done (its own list, best first), else the planner's. */
  function nxSecond(B, pick) {
    const adv = B.adv, j = B.check, key = pick.key || actKey(pick);
    const res = j && !j.dbl && j.state === 'done' && j.sig === adv.sig && j.res && j.res.list ? j.res.list : null;
    const o = res ? res.find(x => x.key !== key) : adv.opts.find(x => x.key !== key);
    if (!o) return null;
    const q = adv.opts.find(x => x.key === o.key), risk = q ? q.risk : null;
    return { label: String(o.label || (q && q.label) || '').replace(/^Use /, '').replace(/^Switch/, 'switch'), risk };
  }
  /** The fight screen for this signal and view, or null when the panel draws as it did. Text only, nothing escaped yet:
   *  { tone, head, think, verb, name, risk, why, lines, alt, teams, halves }. */
  function nxFight(s, v) {
    if (!nxLookNew() || (NXP.tab !== 'coach' && !nxNoTabs()) || !s.B || (s.mode !== 'battle' && s.mode !== 'wild')) return null;
    const B = s.B, adv = B.adv, words = [v.sub, v.pred].map(nxPlain).filter(Boolean), head = nxPlain(v.head).replace(/^vs /, '').replace(/ · /g, ', ').replace(/^[a-z]/, c => c.toUpperCase());
    const M = { tone: 'plain', head, think: false, verb: '', name: '', risk: '', why: '', lines: [], alt: '', teams: true, halves: null };
    const plain = () => Object.assign(M, { name: nxPlain(v.big), lines: [nxPlain(v.warn)].concat(words).filter(Boolean) });
    const send = /^Send in (.+)$/.exec(nxPlain(v.big));
    if (send) return Object.assign(M, { verb: 'Send in', name: send[1], lines: words });
    if (s.mode === 'wild') {
      const w = /^Weaken it: (.+)$/.exec(nxPlain(v.big));
      plain();
      if (w) return Object.assign(M, { tone: 'safe', verb: 'Weaken it with', name: w[1] });
      return Object.assign(M, { tone: v.warn ? 'care' : v.tone === 'go' ? 'safe' : 'plain' });
    }
    if (adv && adv.err) return plain();
    if (adv && adv.recs) {   // a double battle: one half each
      const half = x => Object.assign({ who: x.who }, nxCall(x.label));
      if (!v.recs) return Object.assign(M, { tone: 'wait', think: true, head: `${head}. Still checking.`, halves: adv.recs.map(half), lines: words });
      return Object.assign(M, { head: `${head}. Final pick.`, halves: v.recs.map(half), lines: words });
    }
    const pick = s.pick, first = adv && adv.opts && adv.opts[0];
    if (!pick && !first) return plain();
    const far = B.check && B.check.frac > 0 ? `, ${Math.round(100 * B.check.frac)}% done` : '';
    if (!pick) return Object.assign(M, { tone: 'wait', think: true, head: `${head}. Still checking${far}.`, risk: 'Not final. This can still change.' }, nxCall(first.label));
    const more = checkSoFar(B), r = pick.risk;
    Object.assign(M, nxCall(pick.label));
    // the played-out check still deepening: its leader so far, which can still change
    if (more) return Object.assign(M, { tone: 'wait', think: true, head: `${head}. Still checking${far}.`, risk: 'Not final. This can still change.', lines: [nxPlain(v.pred)].filter(Boolean) });
    M.head = `${head}. Final pick.`;
    M.tone = nxRiskTone(r);
    if (r != null) M.risk = `${nxRiskWord(r)}: ${fmtPct(r)} to faint`;
    // the warning line, unless it only repeats the risk
    const warn = nxPlain(v.warn), own = `${nxPlain((adv.me || {}).name || 'Yours')} could faint: ${fmtPct(s.risk)}`;
    M.why = warn === own ? '' : nxShortWarn(warn);
    M.lines = words;
    const alt = /faints whatever you pick/.test(M.why) ? null : nxSecond(B, pick);   // nothing saves it: no other way out to name
    if (alt && alt.label) M.alt = `If not that: ${alt.label}${alt.risk != null ? `, ${fmtPct(alt.risk)} to faint` : ''}`;
    return M;
  }

  /** Folded away, the one line left: the pick, and its risk in words, since the colour alone would have to say it. */
  function nxFoldLine(M) {
    const one = x => [x.who ? x.who + ':' : '', x.who && x.verb ? x.verb.toLowerCase() : x.verb === 'Use' ? '' : x.verb, x.name].filter(Boolean).join(' ');
    return `${M.think ? 'Not final: ' : ''}${M.halves ? M.halves.map(one).join(', ') : one(M)}${M.risk && !M.think ? `. ${M.risk}` : ''}`;
  }

  // ---------------- how it looks ----------------
  const nxPips = l => `<span class="nx-pips">${l.map(g => `<i><b style="width:${g.maxHp ? Math.max(g.hp > 0 ? 6 : 0, Math.round(100 * g.hp / g.maxHp)) : 0}%"></b></i>`).join('')}</span>`;
  function nxFightTeams() {
    const mine = GL.party.filter(g => g && g.maxHp), theirs = GL.enemy.filter(g => g && g.maxHp), up = l => `${l.filter(g => g.hp > 0).length} of ${l.length} left`;
    if (!mine.length || !theirs.length) return '';
    return `<div class="nx-sides"><span aria-label="Yours: ${up(mine)}">Yours${nxPips(mine)}</span><span aria-label="Theirs: ${up(theirs)}">Theirs${nxPips(theirs)}</span></div>`;
  }
  const nxCallHTML = (x, think, say) => `${x.verb ? `<span class="nx-verb${x.verb === 'Use' ? ' nx-use' : ''}">${esc(x.verb)}</span>` : ''}<span class="nx-call${think ? ' nx-hollow' : ''}${say ? ' nx-say' : ''}" data-t="${esc(x.name)}">${esc(x.name)}</span>`;
  function nxFightHTML(M) {
    const why = M.why ? `<p>${esc(M.why)}</p>` : '', lines = M.lines.map((t, i) => `<p class="nx-ln${i === (M.halves ? 0 : M.lines.length - 1) ? ' nx-last' : ''}">${esc(t)}</p>`).join(''), alt = M.alt ? `<p class="nx-alt">${esc(M.alt)}</p>` : '';
    if (M.halves) return `<div class="nx-halves">${M.halves.map(x => `<div class="nx-half"><p>${esc(x.who)}${x.verb ? `: ${x.verb.toLowerCase()}` : ''}</p>${nxCallHTML({ name: x.name }, M.think)}</div>`).join('')}</div>${M.think ? '<p class="nx-risk">Not final. This can still change.</p>' : ''}${lines}`;
    // at high risk the way out comes before the reasons, so it's in view without scrolling
    return `${nxCallHTML(M, M.think, M.moment)}${M.risk ? `<p class="nx-risk">${esc(M.risk)}</p>` : ''}${M.tone === 'bad' ? alt + why + lines : why + lines + alt}${M.teams ? nxFightTeams() : ''}`;
  }
  /** The biggest type for a pick in w by h: on one line, or on two when that makes it clearly bigger. width(text) is its
   *  width set at 100 px. Returns { lines, size }. */
  function nxFitCall(text, w, h, width, max) {
    const top = max || 132, fit = (l, k) => Math.min(top, 100 * w / Math.max(1, ...l.map(width)), h / k / 0.92);
    let best = { lines: [text], size: fit([text], 1) };
    const at = text.indexOf(' on ');   // a double battle's "Thunder Punch on Omanyte" breaks before its target, never inside the move
    for (let i = at > 0 ? at : text.indexOf(' '); i > 0; i = at > 0 ? -1 : text.indexOf(' ', i + 1)) {
      const l = [text.slice(0, i), text.slice(i + 1)], size = fit(l, 2);
      if (size > 1.15 * best.size || (best.lines.length === 2 && size > best.size)) best = { lines: l, size };
    }
    return { lines: best.lines, size: Math.max(22, Math.floor(best.size)) };
  }
  const NX_CALL_FONT = '"Sofia Sans Extra Condensed", "Arial Narrow", sans-serif';
  function nxWidth(t) {
    try {
      if (!NXF.ctx) NXF.ctx = document.createElement('canvas').getContext('2d');
      NXF.ctx.font = `800 100px ${NX_CALL_FONT}`;
      const x = NXF.ctx.measureText(t).width; if (x > 0) return x;
    } catch (e) { /* no canvas: about right */ }
    return 42 * t.length;
  }
  // the height each pick needs before the rest gives way, by step (next.css, data-tight): 1 smaller words, the HP bars on
  // one line, 2 no bars, 3 no damage line and smaller still, 4 no guess at their move. The pick, its risk, the warning and
  // the way out always stay
  const NX_ROOM = [46, 40, 36, 30, 28];
  /** The first step at which every pick has its room, asked from the roomiest; the last when none does. */
  const nxTight = roomAt => { const i = NX_ROOM.findIndex((need, k) => roomAt(k) >= need); return i < 0 ? NX_ROOM.length - 1 : i; };
  /** Size the picks: the room the box has once everything else in it is counted, shared out between them. The words give
   *  way before the box has to scroll (a long warning on a phone held sideways). */
  function nxFightFit() {
    const el = NXP.fs, box = NXP.box; if (!el || el.hidden || !box.clientHeight) return;
    const calls = [...el.querySelectorAll('.nx-call')]; if (!calls.length) return;
    if (calls[0].classList.contains('nx-say')) { nxSayFit(el, box, calls[0]); return; }
    const w = calls[0].clientWidth - 4;
    for (const c of calls) c.style.fontSize = '0px';
    const roomAt = k => { el.dataset.tight = k; return (box.clientHeight - (el.offsetTop + el.offsetHeight) - 4) / calls.length; };
    const k = nxTight(roomAt), room = Math.max(NX_ROOM[NX_ROOM.length - 1], roomAt(k));
    for (const c of calls) {
      const F = nxFitCall(c.dataset.t, w, room, nxWidth);
      c.style.fontSize = F.size + 'px';
      c.innerHTML = F.lines.map(esc).join('<br>');
    }
  }
  /** (v143) A moment's line in w by h: the biggest type at which its words, wrapped, fit both ways (96 px at most, 22 at
   *  least). Returns { lines, size }. */
  function nxSayLines(text, w, h, width) {
    const words = text.split(' '), ws = words.map(width), sp = width(' ');
    for (let size = 96; ; size = Math.max(22, size - 2)) {
      const room = 100 * w / size, lines = []; let at = 0, over = false;
      words.forEach((t, i) => {
        if (ws[i] > room) over = true;
        if (lines.length && at + sp + ws[i] <= room) { lines[lines.length - 1] += ' ' + t; at += sp + ws[i]; } else { lines.push(t); at = ws[i]; }
      });
      if (size <= 22 || (!over && lines.length * size * 0.92 <= h)) return { lines, size };
    }
  }
  // the type a moment's line needs before the rest gives way, by step (next.css, data-fit): 1 smaller words and only what is
  // still to do of a checklist, 2 no pictures of teams, no facts and no tips, 3 no side notes, 4 the smallest words, no
  // checklist and one row of encounters, 5 (a note under the panel too) no encounters where a side note says more. The line,
  // its warning and what to do always stay; the whole of it is in Look up
  const NX_SAY = [40, 36, 34, 30, 26, 22];
  /** The first step at which the line gets its type; the last when none does. */
  const nxSayStep = sizeAt => { const i = NX_SAY.findIndex((need, k) => sizeAt(k) >= need); return i < 0 ? NX_SAY.length - 1 : i; };
  function nxSayFit(el, box, c) {
    el.dataset.tight = 0; c.style.fontSize = '0px';
    const body = NXP.parts.body, w = c.clientWidth - 4, F = [];
    for (const x of box.querySelectorAll('.nx-tips')) {
      const must = x.textContent.startsWith('⚠');   // the tower Marowak: never dropped
      x.classList.toggle('nx-must', must);
    }
    const k = nxSayStep(k => {
      box.dataset.fit = k;
      const last = body && body.offsetHeight ? body : el, room = box.clientHeight - (last.offsetTop + last.offsetHeight) - 4;
      F[k] = nxSayLines(c.dataset.t, w, Math.min(150, room), nxWidth);
      return F[k].lines.length * F[k].size * 0.92 <= room + 1 ? F[k].size : 0;
    });
    c.style.fontSize = F[k].size + 'px';
    c.innerHTML = F[k].lines.map(esc).join('<br>');
  }
  /** Draw it, or put the panel back (M null). Called with every paint: only what changed is touched. look: a screen you
   *  opened without tabs, which has the panel's plain dark colour. */
  function nxFightPaint(M, look, again) {
    const h = document.getElementById('play'); if (!NXP.fs || !h) return;
    const tone = M ? M.tone : look ? 'look' : '', html = M ? nxFightHTML(M) : '';
    if (tone !== NXF.tone) { NXF.tone = tone; h.classList.toggle('nx-fs-on', !!tone); if (tone) h.dataset.nxTone = tone; else delete h.dataset.nxTone; }
    h.classList.toggle('nx-mo', !!(M && M.moment));
    if (html === NXF.html) { if (again && html) nxFightFit(); return; }
    NXF.html = html; NXP.fs.hidden = !html; NXP.fs.innerHTML = html;
    if (html) nxFightFit();
  }
  /** The part it draws in, and when it has to be sized again. */
  function nxFightDock(box) {
    const el = document.createElement('div'); el.className = 'nx-fs'; el.hidden = true; el.dataset.tight = 0;
    box.querySelector('.nx-head').after(el); NXP.fs = el;
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => nxFightFit()).observe(box); else window.addEventListener('resize', nxFightFit);
    try { document.fonts.load(`800 40px ${NX_CALL_FONT}`).then(nxFightFit, () => {}); } catch (e) { /* sized with what's there */ }
  }
