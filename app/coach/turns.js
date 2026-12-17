/* Nuzlocke Coach UI (9 of 14): what happened, in the game's order, and the battle screen (stage.js).
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- what happened, in the game's order: who moved first, and how each move went ----------------
  const OUTCOME_LABEL = { hit: 'Hit', crit: 'Critical hit', miss: 'Missed', par: 'Fully paralyzed', slp: 'Fast asleep', frz: 'Frozen solid',
    conf: 'Hurt itself in confusion', flinch: 'Flinched', recharge: 'Had to recharge' };
  const CANT = ['par', 'slp', 'conf', 'flinch', 'recharge'];   // (frostbite, Radical Red's freeze, doesn't stop a Pokemon moving)
  /** The turn as the simulator played it: who acted in which order, and how each one's move went. */
  function turnOutcomes(nx) {
    const order = [], o = {};
    const rank = x => (x === 'hit' ? 0 : x === 'crit' ? 1 : x === 'miss' ? 2 : 3);   // can't-move beats a miss beats a crit
    for (const e of nx.events) {
      if (e.type !== 'outcome' || e.turn !== nx.turn) continue;
      if (!order.includes(e.side)) order.push(e.side);
      if (!o[e.side] || rank(e.o) > rank(o[e.side])) o[e.side] = e.o;
    }
    return { order, o };
  }
  /** Who should move first with these two moves, and why (priority, or Speed). */
  function firstMover(st, me, foe, pa, aa) {
    if (!pa || !aa || pa.type !== 'move' || aa.type !== 'move') return null;
    const pp = SIM.priorityOf(st, me, pa.id), pf = SIM.priorityOf(st, foe, aa.id);
    const sp = SIM.speed(st, me), sf = SIM.speed(st, foe);
    if (pp !== pf) return { side: pp > pf ? 'p' : 'a', why: 'priority', sp, sf };
    if (sp === sf) return { side: null, why: 'tie', sp, sf };
    return { side: (st.trickRoom ? sp < sf : sp > sf) ? 'p' : 'a', why: st.trickRoom ? 'trick room' : 'speed', sp, sf };
  }
  function speedLine(F, me, foe) {
    if (F.why === 'priority') return `${esc(shortName((F.side === 'p' ? me : foe).name))}’s move has priority.`;
    const tail = me.spec.exact ? '' : me.speRaw ? ', from who moved first earlier' : me.spec.iv ? ', estimated from an earlier battle'
      : ' (Minimal Grinding: perfect IVs, so this is exact)';
    return `Speed: their ${esc(shortName(foe.name))} ${F.sf}, yours ${F.sp}${tail}${F.why === 'trick room' ? '. Trick Room: the slower one moves first' : ''}.`;
  }
  /** Step 1: who moves first if you attack (switches always go first). */
  function orderHint(st, me, foe, pa, aa) {
    const myMove = pa && pa.type === 'move' ? pa : { type: 'move', id: (SIM.usable(me, st) || [])[0] };
    if (!myMove.id || !aa || aa.type !== 'move') return '';
    const F = firstMover(st, me, foe, myMove, aa);
    if (!F) return '';
    const you = pa && pa.type === 'move' ? 'You' : 'If you attack, you';
    const head = F.side === null ? 'Speed tie: either of you can move first.' : F.side === 'p' ? `${you} should move first.` : `${esc(shortName(foe.name))} should move first.`;
    return `<p class="small muted" style="margin:0">⚡ ${head} ${F.side === null ? '' : speedLine(F, me, foe)}</p>`;
  }
  /** What could have happened to this move: it moved (hit, crit, missed), or it couldn't (status, confusion, flinch). */
  function outcomeChoices(st, sd, m, a, foe, foeAct, foeFirst) {
    if (m.recharge) return ['recharge'];
    const mv = E.mv(a.id) || {};
    const atFoe = mv.k !== 'X' || [0, 8, 32].includes(mv.tg || 0);
    const out = ['hit'];
    if (mv.k !== 'X') out.push('crit');
    if (atFoe && mv.a > 0 && m.ability !== 'No Guard' && (!foe || foe.ability !== 'No Guard')) out.push('miss');
    const can = new Set();
    if (m.status === 'slp') can.add('slp');
    if (m.status === 'par') can.add('par');
    if (m.confused) can.add('conf');
    if (foeFirst && foeAct && foeAct.type === 'move' && foe) {
      for (const k of SIM.mayCause(foe, foeAct.id)) if (['par', 'slp', 'conf', 'flinch'].includes(k)) can.add(k);
      if (m.ability === 'Inner Focus') can.delete('flinch');
    }
    return out.concat(['slp', 'par', 'conf', 'flinch'].filter(k => can.has(k)));
  }
  function timelineHTML(st, nx) {
    const L = S.live;
    const acts = { p: L.acts.p[0], a: L.acts.a[0] };
    const who = { p: SIM.actives(st, 'p')[0], a: SIM.actives(st, 'a')[0] };
    const T = turnOutcomes(nx);
    const movers = ['p', 'a'].filter(sd => acts[sd] && acts[sd].type === 'move' && who[sd]);
    const order = T.order.filter(sd => movers.includes(sd)).concat(movers.filter(sd => !T.order.includes(sd)));
    let h = '';
    for (const sd of ['p', 'a']) if (acts[sd] && acts[sd].type === 'switch' && who[sd]) {
      const to = st[sd].team[acts[sd].to];
      h += `<div class="tl-row"><span class="tl-n">⇄</span>${icon(to.spec.s)}<span>${sd === 'p' ? 'You' : 'They'} switched to <b>${esc(shortName(to.name))}</b> (switches go first)</span></div>`;
    }
    if (movers.length === 2) {
      const F = firstMover(st, who.p, who.a, acts.p, acts.a);
      h += `<div class="tl-q"><span class="small">Who moved first?</span><div class="chips">${['a', 'p'].map(sd => `<button class="chipbtn" data-first="${sd}" aria-pressed="${order[0] === sd}">${icon(who[sd].spec.s)}${esc(shortName(who[sd].name))} <span class="small muted">${sd === 'a' ? 'theirs' : 'yours'}</span></button>`).join('')}</div>
        ${F ? `<span class="note">${F.side === null ? 'A speed tie: either can go first.' : speedLine(F, who.p, who.a)}</span>` : ''}</div>`;
    }
    order.forEach((sd, n) => {
      const m = who[sd], a = acts[sd], mv = E.mv(a.id) || { f: '?' };
      const o = T.o[sd];
      const fsd = sd === 'p' ? 'a' : 'p';
      const foeFirst = order.indexOf(fsd) >= 0 && order.indexOf(fsd) < n;
      const choices = outcomeChoices(st, sd, m, a, who[fsd], acts[fsd], foeFirst);
      const label = k => (k === 'hit' && mv.k === 'X' ? 'It worked' : OUTCOME_LABEL[k]);
      const sleepy = m.status === 'slp' ? 'Hit, Missed or Critical hit means it woke up.' : '';
      h += `<div class="tl-row"><span class="tl-n">${n + 1}</span>${icon(m.spec.s)}<span>${sd === 'a' ? 'Their' : 'Your'} <b>${esc(shortName(m.name))}</b> used <b>${esc(mv.f)}</b></span></div>`;
      h += o
        ? `<div class="chips tl-out">${choices.map(k => `<button class="chipbtn${CANT.includes(k) ? ' cant' : ''}" data-out="${sd}:${k}" aria-pressed="${k === o}">${esc(label(k))}</button>`).join('')}</div>${sleepy ? `<p class="note" style="margin:0 0 0 30px">${sleepy}</p>` : ''}`
        : `<div class="tl-out small muted">Fainted before it could move. <button class="btn small ghost" data-moved="${sd}">No, it moved</button></div>`;
    });
    return h ? `<div class="tl">${h}</div>` : '';
  }
  /** HP and status rows for whoever is on the field after the turn, and who came in for a fallen one. */
  function reportRows(nx) {
    const L = S.live, st = L.st;
    const pctNow = (side, i) => { const k = side + ':' + i; return k in L.hpEdits ? L.hpEdits[k] : pctExact(nx[side].team[i]); };
    const stNow = (side, i) => { const k = side + ':' + i; return k in L.statEdits ? L.statEdits[k] : (nx[side].team[i].status || ''); };
    const cnfNow = (side, i) => { const k = side + ':' + i; return k in (L.cnfEdits || {}) ? L.cnfEdits[k] : !!nx[side].team[i].confused; };
    // could it have been confused this turn? (their move can confuse)
    const confusable = side => { const os = side === 'p' ? 'a' : 'p', o = (L.acts[os] || [])[0], u = SIM.actives(st, os)[0]; return !!(o && o.type === 'move' && u && SIM.mayCause(u, o.id).has('conf')); };
    const hpRow = (side, i) => {
      const m = nx[side].team[i], nm = esc(shortName(m.name)), pct = pctNow(side, i);
      const val = side === 'p' ? Math.round(m.maxHp * pct / 100) : Math.round(pct);
      const max = side === 'p' ? m.maxHp : 100;
      const out = side === 'p' ? (val ? `${val}/${m.maxHp}` : 'fainted') : (val ? val + '%' : 'fainted');
      const cnf = cnfNow(side, i) || confusable(side);
      return `<div class="rp-mon">${icon(m.spec.s)}<div class="rp-name"><b>${nm}</b> <span class="muted small">${side === 'a' ? 'theirs' : 'yours'}</span></div>
        <div class="rp-st">${cnf ? `<button class="rp-cnf" data-cnf="${side}:${i}" aria-pressed="${cnfNow(side, i)}" aria-label="${nm}: confused">Confused</button>` : ''}<select class="inline" data-stat="${side}:${i}" aria-label="${nm}: status">${STATUS_OPTS.map(([k, l]) => `<option value="${k}" ${stNow(side, i) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="rp-hp"><button class="rp-nudge" data-nudge="${side}:${i}:-1" aria-label="${nm}: less HP">−</button><input type="range" min="0" max="${max}" step="1" value="${val}" data-hp="${side}:${i}" data-max="${max}" aria-label="${nm}: HP left${side === 'a' ? ', percent' : ''}"><button class="rp-nudge" data-nudge="${side}:${i}:1" aria-label="${nm}: more HP">+</button><output data-hpo="${side}:${i}">${out}</output></div></div>`;
    };
    const pivotRows = () => turnPivots(nx).map(p => {
      const key = p.side + ':' + p.slot, from = fieldedAt(p.side)[p.slot], fm = st[p.side].team[from];
      const cands = st[p.side].team.map((m, i) => i).filter(i => i !== from && !st[p.side].slots.includes(i) && !st[p.side].team[i].fainted);
      if (!fm || !cands.length) return '';
      if (!(key in (L.pivotDefault || {}))) (L.pivotDefault = L.pivotDefault || {})[key] = p.to;   // what the AI (or the Coach) would bring in
      const dflt = L.pivotDefault[key];
      const a = (L.acts[p.side] || [])[0];
      const how = p.why === 'forced out' ? 'was forced out' : `used ${esc(a && E.mv(a.id) ? E.mv(a.id).f : 'its move')} and went back`;
      const tagFor = i => (i === dflt ? (p.side === 'a' ? (p.why === 'forced out' ? 'random' : 'AI pick') : 'Coach pick') : '');
      return `<div class="rp-out"><div class="lbl">${p.side === 'a' ? 'Their' : 'Your'} ${esc(shortName(fm.name))} ${how}. Who came in?</div>
        <div class="chips">${cands.map(i => { const m = st[p.side].team[i]; return `<button class="chipbtn" data-pivotin="${key}:${i}" aria-pressed="${i === p.to}">${icon(m.spec.s)}${esc(shortName(m.name))}${tagFor(i) ? ` <span class="tag">${tagFor(i)}</span>` : ''}</button>`; }).join('')}</div></div>`;
    }).join('');
    const sendRows = side => finalAt(side, nx).map((cur, k) => {
      if (cur == null || !st[side].team[cur] || pctNow(side, cur) > 0) return '';
      const taken = new Set(fieldedAt(side).concat(finalAt(side, nx)));
      const cands = nx[side].team.map((m, i) => i).filter(i => !taken.has(i) && !st[side].slots.includes(i) && !nx[side].team[i].fainted && pctNow(side, i) > 0);
      if (!cands.length) return '';
      const key = side + ':' + k;
      const picks = side === 'a' ? aiChoicesAfter(nx, cur, k) : [coachReplace(nx, cur, k)];
      const chosen = key in L.sendout ? L.sendout[key] : (nx[side].slots[k] !== cur && cands.includes(nx[side].slots[k]) ? nx[side].slots[k] : picks[0]);
      return `<div class="rp-out"><div class="lbl">${esc(shortName(st[side].team[cur].name))} fainted. Who did ${side === 'a' ? 'they' : 'you'} send out?</div>
        <div class="chips">${cands.map(i => {
          const m = nx[side].team[i];
          const tag = side === 'a' ? (picks.length > 1 && picks.includes(i) ? 'coin flip' : picks[0] === i ? 'AI pick' : '') : (picks[0] === i ? 'Coach pick' : '');
          return `<button class="chipbtn" data-sendout="${key}:${i}" aria-pressed="${i === chosen}">${icon(m.spec.s)}${esc(shortName(m.name))}${tag ? ` <span class="tag">${tag}</span>` : ''}</button>`;
        }).join('')}</div>${side === 'a' && picks.length > 1 ? '<p class="note" style="margin:0">The engine flips a coin between equally good switch-ins, so either can come.</p>' : ''}</div>`;
    }).join('');
    const rows = side => [...new Set(fieldedAt(side).concat(finalAt(side, nx)))].filter(i => i != null && st[side].team[i]).map(i => hpRow(side, i)).join('');
    return pivotRows() + rows('a') + rows('p') + sendRows('a') + sendRows('p');
  }
  /** Doubles (and anything unusual): every question on one card. */
  function renderReportAll() {
    const L = S.live, box = $('#lv-report');
    if (!L || !box || !L.acts) return;
    const st = L.st;
    if (!L.prev) lvPreview();
    const nx = L.prev.nx;
    const singles = !L.doubles;
    const mine = SIM.actives(st, 'p'), theirs = SIM.actives(st, 'a');
    const they = singles
      ? theirs.map((m, k) => `<div class="rp-side"><div class="rp-q">${icon(m.spec.s)}<span>What did <b>${esc(shortName(m.name))}</b> do?</span></div>${actButtonsHTML(st, 'a', m, k, L.acts.a[k], predMarks(k))}</div>`).join('')
      : `<div class="rp-acts"><div><div class="small muted">You used</div>${mine.map((m, k) => actionSelect(st, 'p', m.slot, L.acts.p[k], 'lvp' + m.slot)).join('')}</div>
          <div><div class="small muted">They used</div>${theirs.map((m, k) => actionSelect(st, 'a', m.slot, L.acts.a[k], 'lva' + m.slot)).join('')}</div></div>`;
    const youDid = singles && L.acts.p[0] ? `<p class="small" style="margin:0">You: <b>${esc(actionLabel(st, 'p', L.acts.p[0]))}</b> <span class="muted">(tap a move or a switch above to change it)</span></p>` : '';
    box.innerHTML = `<div class="lbl">What happened this turn?</div>${they}${youDid}
      <div class="lbl">After the turn: set the HP to match your game</div>
      ${reportRows(nx)}
      ${singles ? `<details class="rp-words" ${L.wordsOpen ? 'open' : ''} hidden><summary>Or tell the Coach in your own words</summary>
        <textarea id="lv-words" rows="2" placeholder="e.g. Water Gun, Snubbull switched to Squirtle, it's at about half, I'm at 70%">${esc(L.words || '')}</textarea>
        <div class="row"><button class="btn small" id="lv-parse">Fill it in</button><span class="note" id="lv-parse-out" aria-live="polite">${esc(L.wordsNote || '')}</span></div></details>` : ''}
      <div class="row"><button class="btn primary" id="lv-next">Next turn</button><span class="note">The Coach plays it out, matches your numbers and gives you the next move.</span></div>`;
    wireReport();
    const mk = actKey(L.acts.p[0]);
    main.querySelectorAll('[data-mvpick]').forEach(o => o.setAttribute('aria-pressed', o.dataset.mvpick === mk ? 'true' : 'false'));
  }
  function wireReport() {
    const L = S.live, box = $('#lv-report'); if (!L || !box) return;
    const st = L.st;
    const reset = () => { L.prev = null; L.hpEdits = {}; L.statEdits = {}; L.cnfEdits = {}; L.sendout = {}; renderReport(); };
    // singles: tap what each side did
    box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
      const [side, k, kind, x] = b.dataset.act.split(':');
      const foe = side === 'p' ? 'a' : 'p';
      L.acts[side][+k] = kind === 's' ? { type: 'switch', to: +x, why: 'switch' } : { type: 'move', id: +x, z: kind === 'z', target: { side: foe, slot: (SIM.actives(st, foe)[0] || { slot: 0 }).slot } };
      if (!L.doubles) L.wiz = side === 'p' ? 'them' : 'hp';   // on to the next question
      reset();
    });
    box.querySelectorAll('[data-wiz]').forEach(b => b.onclick = () => { L.wiz = b.dataset.wiz; renderReport(); });
    // what happened: who moved first, and how each move went; the turn is played again that way
    box.querySelectorAll('[data-first]').forEach(b => b.onclick = () => {
      const sd = b.dataset.first, a = L.acts[sd][0], o = L.acts[sd === 'p' ? 'a' : 'p'][0];
      if (!a || b.getAttribute('aria-pressed') === 'true') return;
      a.first = true; if (o) o.first = false;
      reset();
    });
    box.querySelectorAll('[data-out]').forEach(b => b.onclick = () => {
      const [sd, k] = b.dataset.out.split(':'), a = L.acts[sd][0];
      if (!a || b.getAttribute('aria-pressed') === 'true') return;
      a.outcome = k;
      reset();
    });
    box.querySelectorAll('[data-moved]').forEach(b => b.onclick = () => {
      // it didn't faint before its move: the hit before it left it standing
      const sd = b.dataset.moved, o = L.acts[sd === 'p' ? 'a' : 'p'][0];
      if (o && o.type === 'move') { o.noKO = true; o.ko = false; }
      reset();
    });
    // doubles: the selects
    const readActs = () => {
      L.acts.p = SIM.actives(st, 'p').map(m => readAction(st, 'p', m.slot, 'lvp' + m.slot));
      L.acts.a = SIM.actives(st, 'a').map(m => readAction(st, 'a', m.slot, 'lva' + m.slot));
    };
    box.querySelectorAll('select[id^="lvp"], select[id^="lva"]').forEach(sel => sel.addEventListener('change', () => { readActs(); reset(); }));
    box.querySelectorAll('select[data-hastarget="1"]').forEach(sel => {
      const tg = $('#' + sel.id + '-t');
      const sync = () => { if (tg) tg.hidden = sel.value.startsWith('s:'); };
      sel.addEventListener('change', sync); sync();
    });
    const setHp = (inp, v) => {
      const key = inp.dataset.hp, max = +inp.dataset.max, side = key[0];
      v = Math.max(0, Math.min(max, Math.round(v)));
      inp.value = v;
      const out = box.querySelector(`[data-hpo="${key}"]`);
      const m = L.prev.nx[side].team[+key.split(':')[1]];
      if (out) out.textContent = v ? (side === 'p' ? `${v}/${m.maxHp}` : v + '%') : 'fainted';
      const before = key in L.hpEdits ? L.hpEdits[key] : pctExact(m);
      L.hpEdits[key] = side === 'p' ? 100 * v / m.maxHp : v;
      if ((L.hpEdits[key] === 0) !== (before === 0)) {
        // fainting (or not) changes who comes in, and who got to move: play the turn again with the knock-out as it was
        const o = !L.doubles && L.acts[side === 'p' ? 'a' : 'p'][0];
        if (o && o.type === 'move' && E.mv(o.id) && E.mv(o.id).k !== 'X' && +key.split(':')[1] === fieldedAt(side)[0]) {
          o.ko = L.hpEdits[key] === 0; o.noKO = !o.ko; L.prev = null;
        }
        renderReport();
      }
    };
    box.querySelectorAll('input[type=range][data-hp]').forEach(inp => {
      inp.addEventListener('input', () => { const out = box.querySelector(`[data-hpo="${inp.dataset.hp}"]`); const side = inp.dataset.hp[0]; if (out) out.textContent = +inp.value ? (side === 'p' ? `${inp.value}/${inp.dataset.max}` : inp.value + '%') : 'fainted'; });
      inp.addEventListener('change', () => setHp(inp, +inp.value));
    });
    box.querySelectorAll('[data-nudge]').forEach(b => b.onclick = () => {
      const [side, i, d] = b.dataset.nudge.split(':');
      const inp = box.querySelector(`input[data-hp="${side}:${i}"]`); if (inp) setHp(inp, +inp.value + +d);
    });
    box.querySelectorAll('[data-stat]').forEach(sel => sel.onchange = () => { L.statEdits[sel.dataset.stat] = sel.value; });
    box.querySelectorAll('[data-cnf]').forEach(b => b.onclick = () => {
      const on = b.getAttribute('aria-pressed') !== 'true';
      (L.cnfEdits = L.cnfEdits || {})[b.dataset.cnf] = on; b.setAttribute('aria-pressed', String(on));
    });
    box.querySelectorAll('[data-sendout]').forEach(b => b.onclick = () => { const [side, k, i] = b.dataset.sendout.split(':'); L.sendout[side + ':' + k] = +i; renderReport(); });
    box.querySelectorAll('[data-pivotin]').forEach(b => b.onclick = () => {
      const [side, k, i] = b.dataset.pivotin.split(':');
      (L.pivotIn = L.pivotIn || {})[side + ':' + k] = +i;
      L.prev = null; L.hpEdits = {}; L.statEdits = {}; L.cnfEdits = {}; L.sendout = {};   // play the turn again with that one coming in
      renderReport();
    });
    const words = box.querySelector('.rp-words');
    if (words) {
      words.addEventListener('toggle', () => { L.wordsOpen = words.open; });
      claudeSample().then(s => { if (s && words.isConnected) words.hidden = false; });   // only where this page can ask Claude
    }
    const ta = $('#lv-words'); if (ta) ta.addEventListener('input', () => { L.words = ta.value; });
    const parse = $('#lv-parse'); if (parse) parse.onclick = () => parseTurnWords(($('#lv-words') || {}).value || '');
    const nb = $('#lv-next'); if (nb) nb.onclick = applyReport;
  }
  function applyReport() {
    const L = S.live; if (!L || !L.prev) return;
    const st = L.st, nx = L.prev.nx;
    // HP as the Coach played the turn (average rolls), before your corrections: the log keeps both
    const simHp = { p: nx.p.team.map(m => (m.fainted ? 0 : Math.round(100 * m.hp / m.maxHp))), a: nx.a.team.map(m => (m.fainted ? 0 : Math.round(100 * m.hp / m.maxHp))) };
    // the AI check: did the boss do what the ported AI predicted?
    SIM.actives(st, 'a').forEach((m, k) => {
      const p = (L.pred || [])[k], a = L.acts.a[k];
      if (!p || !a) return;
      const same = p.type === a.type && (a.type === 'switch' ? p.to === a.to : p.id === a.id);
      const flagged = !same && !L.doubles && otherPicks(p).some(([key]) => key === actKey(a));
      const c = { turn: st.turn + 1, boss: D.bosses[L.bi].n, mon: m.name, predicted: actionLabel(st, 'a', p), actual: actionLabel(st, 'a', a), ok: same, at: Date.now() };
      if (flagged) c.flagged = true;
      L.checks.push(c);
      addAiCheck(c, same);
      if (!same && D.bosses[L.bi] && D.bosses[L.bi].id != null) noteHabit(modeNow(), D.bosses[L.bi].id, m.name, c.actual);   // (v87) remembered across runs
    });
    if (!S.example) store.saveRun();
    for (const [key, pct] of Object.entries(L.hpEdits)) {
      const [side, i] = key.split(':'); const m = nx[side].team[+i]; if (!m) continue;
      m.hp = Math.round(m.maxHp * pct / 100); if (pct > 0 && m.hp === 0) m.hp = 1;
      m.fainted = m.hp <= 0; if (m.fainted) m.status = '';
    }
    for (const [key, s] of Object.entries(L.statEdits)) {
      const [side, i] = key.split(':'); const m = nx[side].team[+i]; if (!m || m.fainted) continue;
      if (s === 'slp' && m.status !== 'slp') m.sleep = 2;   // put to sleep: a couple of turns, as the Coach counts it
      if (s !== 'slp') m.sleep = 0;
      if (s === 'tox' && m.status !== 'tox') m.toxic = 0;
      m.status = s;
    }
    for (const [key, on] of Object.entries(L.cnfEdits || {})) { const [side, i] = key.split(':'); const m = nx[side].team[+i]; if (m && !m.fainted) m.confused = on ? Math.max(m.confused || 0, 3) : 0; }
    // who is out now: whoever took the turn's hits in each slot (the starter, or the one that switched in) stays in if it
    // is still standing; if it fell, the one you said came out replaces it (else the AI's pick, or the Coach's for you)
    for (const side of ['p', 'a']) finalAt(side, nx).forEach((cur, k) => {
      const o = nx[side].team[cur]; if (!o) return;
      if (!o.fainted) {
        if (nx[side].slots[k] !== cur) { const was = nx[side].slots[k]; if (nx[side].team[was]) nx[side].team[was].slot = null; nx[side].slots[k] = cur; o.slot = k; }
        return;
      }
      const key = side + ':' + k;
      let to = key in L.sendout ? L.sendout[key] : (nx[side].slots[k] !== cur ? nx[side].slots[k] : null);
      if (to == null) to = side === 'a' ? aiChoicesAfter(nx, cur, k)[0] : coachReplace(nx, cur, k);
      const t2 = to != null ? nx[side].team[to] : null;
      if (t2 && !t2.fainted && (nx[side].slots[k] === to || !nx[side].slots.includes(to))) { nx[side].slots[k] = to; t2.slot = k; t2.firstTurn = true; }
    });
    // remember each of your faints and what took it (for the funeral): the simulator's record, or, for one you set by
    // hand, the move their Pokemon used this turn
    const recorded = nx.events.filter(e => e.type === 'faint' && e.side === 'p');
    const foeAct = L.acts.a[0], foeMon = SIM.actives(st, 'a')[0];
    const handCause = foeAct && foeAct.type === 'move' && foeMon ? `${shortName(foeMon.name)}'s ${E.mv(foeAct.id) ? E.mv(foeAct.id).f : 'attack'}` : '';
    const newly = nx.p.team.filter((m, i) => m.fainted && !(st.p.team[i] || {}).fainted)
      .map(m => recorded.find(e => e.key === m.key) || { type: 'faint', side: 'p', key: m.key, name: m.name, turn: st.turn + 1, cause: handCause });
    L.faints = (L.faints || []).concat(newly);
    speedLesson(st, nx);
    nx.policies = st.policies;
    // both sides out at once is a draw, and the game counts a draw as your loss (sim.js battleOver)
    if (!nx.p.team.some(m => !m.fainted)) { nx.over = true; nx.winner = 'a'; nx.draw = !nx.a.team.some(m => !m.fainted); }
    else if (!SIM.actives(nx, 'a').length && !nx.a.team.some(m => !m.fainted)) { nx.over = true; nx.winner = 'p'; }
    else { nx.over = false; nx.winner = null; }
    // the battle log: this turn, saved right away (a closed tab or a crash keeps everything up to here)
    if (!L.turns) L.turns = [];
    L.turns.push(turnRecord(L, st, nx, simHp));
    L.st = nx;
    saveFightLog(L);
    L.step = 'anim';
    L.anim = { from: SIM.snapshot(st), lines: L.prev.lines };
    L.prev = null; L.acts = null; L.hpEdits = {}; L.statEdits = {}; L.cnfEdits = {}; L.sendout = {}; L.pivotIn = {}; L.pivotDefault = {}; L.words = ''; L.wordsNote = '';
    refreshLive();
    if (liveStage && liveStage.alive && $('#lv-stage') && $('#lv-stage').firstElementChild) playLive(); else mountLiveStage();
  }
  /** Who moved first says something about your Pokémon's Speed (its IVs and EVs aren't known until you enter its real
   *  stats): when the order you saw contradicts the Speed the Coach assumed, it takes the closest Speed that explains it,
   *  for the rest of this battle and (as a Speed IV estimate) for later fights. */
  function speedLesson(st, nx) {
    const L = S.live; L.lesson = '';
    if (L.doubles) return;
    const pa = L.acts.p[0], aa = L.acts.a[0];
    if (!pa || !aa || pa.type !== 'move' || aa.type !== 'move' || !(pa.first || aa.first)) return;
    const me = SIM.actives(st, 'p')[0], foe = SIM.actives(st, 'a')[0];
    if (!me || !foe || st.trickRoom || SIM.priorityOf(st, me, pa.id) !== SIM.priorityOf(st, foe, aa.id)) return;
    const it = x => (x.item ? E.itemName(x.item) || '' : '');
    if (/Quick Claw|Custap|Lagging Tail|Full Incense/.test(it(me) + ' ' + it(foe)) || [me.ability, foe.ability].some(a => a === 'Quick Draw' || a === 'Stall')) return;
    const meFirst = !!pa.first;
    const sp = SIM.speed(st, me), sf = SIM.speed(st, foe);
    if (meFirst ? sp > sf : sp < sf) return;   // what the Coach expected
    if (sp === sf) { if (meFirst) L.lesson = `A speed tie with ${shortName(foe.name)}: either of you can move first.`; return; }
    const ivs = (me.spec.iv || [31, 31, 31, 31, 31, 31]).slice(), evs = (me.spec.ev || [0, 0, 0, 0, 0, 0]).slice();
    const rawWith = (iv, ev) => E.rawStats(Object.assign({}, me.spec, { iv: ivs.slice(0, 5).concat([iv]), ev: evs.slice(0, 5).concat([ev]) })).spe;
    const lo = rawWith(0, 0), hi = rawWith(31, 252), base = me.speRaw || E.rawStats(me.spec).spe;
    const eff = r => SIM.speed(st, Object.assign({}, me, { speRaw: r }));
    let r = null;
    if (meFirst) { for (let x = base + 1; x <= hi; x++) if (eff(x) >= sf) { r = x; break; } }   // a tie it won counts
    else { for (let x = base - 1; x >= lo; x--) if (eff(x) < sf) { r = x; break; } }
    const nm = shortName(me.name);
    if (r == null) { L.lesson = `${meFirst ? nm : shortName(foe.name)} moved first, which Speed can’t explain (a Quick Claw, or a speed tie?). The Coach keeps its numbers.`; return; }
    const m2 = nx.p.team[me.idx]; if (m2) m2.speRaw = r;
    L.lesson = meFirst ? `You moved first, so ${nm} is faster than the Coach assumed: it now counts its Speed as ${r}.`
      : `${shortName(foe.name)} moved first, so ${nm}’s Speed can’t be ${base}: the Coach now counts it as ${r} or less. Enter its real stats under Pokémon for exact numbers.`;
    // keep it for later fights, as a Speed IV (or EV) estimate, unless you entered its real stats
    const mon = S.roster.find(x => x.key === me.key);
    if (mon && !mon.statsAt && !S.example) {
      let iv = 31, ev = 0;
      if (meFirst) { ev = 0; while (ev < 252 && rawWith(31, ev) < r) ev += 4; }
      else { iv = 0; while (iv < 31 && rawWith(iv + 1, 0) <= r) iv++; }
      mon.iv = (mon.iv || [31, 31, 31, 31, 31, 31]).slice(); mon.iv[5] = iv;
      mon.ev = (mon.ev || [0, 0, 0, 0, 0, 0]).slice(); mon.ev[5] = ev;
      mon.ivGuess = true;
      store.saveMon(mon);
    }
  }
  /** "Water Gun, Snubbull at about half, it used Power-Up Punch": Claude turns the player's words into the report (singles). */
  async function parseTurnWords(text) {
    const L = S.live, out = $('#lv-parse-out');
    if (!L || !out) return;
    if (!text.trim()) { out.textContent = 'Write what happened first.'; return; }
    const sample = await claudeSample();
    if (!sample) { out.textContent = 'Typing it out needs Claude, which isn’t available on this page. Use the choices above.'; return; }
    const st = L.st;
    const me = SIM.actives(st, 'p')[0], foe = SIM.actives(st, 'a')[0];
    if (!me || !foe) return;
    const ctx = {
      your_pokemon_out: shortName(me.name), your_moves: SIM.usable(me, st).map(id => E.mv(id).f), your_hp_before: pctOf(me),
      your_other_pokemon: st.p.team.filter(m => !m.fainted && m.idx !== me.idx).map(m => shortName(m.name)),
      their_pokemon_out: shortName(foe.name), their_moves: foe.moves.map(id => E.mv(id).f), their_hp_before: pctOf(foe),
      their_other_pokemon: st.a.team.filter(m => !m.fainted && m.idx !== foe.idx).map(m => shortName(m.name)),
    };
    const prompt = 'A player is reporting one turn of a Pokémon battle to a battle tracker. Turn their words into data.\n\n'
      + 'The battle before this turn:\n' + JSON.stringify(ctx, null, 1) + '\n\n'
      + 'What the player wrote:\n<report>\n' + text.slice(0, 600) + '\n</report>\n\n'
      + 'Reply with only one JSON object with these keys, using null for anything the player didn\'t say:\n'
      + '{"you_used": a name from your_moves, or "switch:" followed by a name from your_other_pokemon,\n'
      + ' "they_used": a name from their_moves, or "switch:" followed by a name from their_other_pokemon,\n'
      + ' "your_hp": percent of HP your Pokémon on the field has left after the turn (the one you switched to, if you switched; 0 if it fainted),\n'
      + ' "their_hp": percent of HP their Pokémon on the field has left after the turn (the one they switched to, if they switched; 0 if it fainted),\n'
      + ' "your_status": one of "par", "brn", "psn", "tox", "slp", "frz", "none",\n'
      + ' "their_status": one of the same,\n'
      + ' "you_sent_out": a name from your_other_pokemon, if yours fainted and you sent one out,\n'
      + ' "they_sent_out": a name from their_other_pokemon, if theirs fainted and they sent one out}\n'
      + '"Half" means about 50, "a sliver" about 5, "full" 100. Example:\n'
      + '{"you_used":"Water Gun","they_used":"Power-Up Punch","your_hp":70,"their_hp":40,"your_status":null,"their_status":null,"you_sent_out":null,"they_sent_out":null}';
    out.textContent = 'Reading it…';
    const btn = $('#lv-parse'); if (btn) btn.disabled = true;
    try {
      const r = await sample.json(prompt, { modelTier: 'quick' });
      if (S.live !== L || L.st !== st) return;
      applyWords(r && typeof r === 'object' ? r : {});
    } catch (e) {
      const code = e && e.code;
      const msg = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code) ? 'Claude isn’t available for this page, so use the choices above.'
        : code === 'rate_limited' ? 'Claude is busy or you’ve reached your usage limit. Use the choices above.'
        : code === 'cancelled' ? '' : 'I couldn’t read that. Try other words, or use the choices above.';
      L.wordsNote = msg; const o = $('#lv-parse-out'); if (o) o.textContent = msg;
    } finally { const b = $('#lv-parse'); if (b) b.disabled = false; }
  }
  function applyWords(r) {
    const L = S.live, st = L.st;
    const me = SIM.actives(st, 'p')[0], foe = SIM.actives(st, 'a')[0];
    const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const act = (side, m, v) => {
      if (!v) return null;
      const s = String(v);
      if (/^switch:/i.test(s)) {
        const want = norm(s.slice(7));
        const idx = st[side].team.findIndex(x => !x.fainted && x.idx !== m.idx && norm(shortName(x.name)) === want);
        return idx >= 0 ? { type: 'switch', to: idx } : null;
      }
      const ids = side === 'p' ? SIM.usable(m, st) : m.moves;
      const id = ids.find(x => E.mv(x) && (norm(E.mv(x).f) === norm(s) || norm(E.mv(x).n) === norm(s)));
      return id ? { type: 'move', id, z: false, target: { side: side === 'p' ? 'a' : 'p', slot: 0 } } : null;
    };
    const got = [];
    const a1 = act('p', me, r.you_used), a2 = act('a', foe, r.they_used);
    if (a1) { L.acts.p[0] = a1; got.push(`you used ${actionLabel(st, 'p', a1)}`); }
    if (a2) { L.acts.a[0] = a2; got.push(`${shortName(foe.name)} used ${actionLabel(st, 'a', a2)}`); }
    L.prev = null; L.hpEdits = {}; L.statEdits = {}; L.sendout = {}; L.pivotIn = {}; L.pivotDefault = {};
    lvPreview();
    const pct = v => (v == null || v === '' || isNaN(+v) ? null : Math.max(0, Math.min(100, Math.round(+v))));
    const yh = pct(r.your_hp), th = pct(r.their_hp);
    const mi = fieldedAt('p')[0], fi = fieldedAt('a')[0];          // after a switch, the one that came in
    const myOut = st.p.team[mi] || me, theirOut = st.a.team[fi] || foe;
    if (yh != null) { L.hpEdits['p:' + mi] = yh; got.push(`${shortName(myOut.name)} ${yh ? yh + '%' : 'fainted'}`); }
    if (th != null) { L.hpEdits['a:' + fi] = th; got.push(`${shortName(theirOut.name)} ${th ? th + '%' : 'fainted'}`); }
    const stt = v => ({ par: 'par', brn: 'brn', psn: 'psn', tox: 'tox', slp: 'slp', frz: 'frz', none: '' })[String(v || '').toLowerCase()];
    if (stt(r.your_status) !== undefined) L.statEdits['p:' + mi] = stt(r.your_status);
    if (stt(r.their_status) !== undefined) L.statEdits['a:' + fi] = stt(r.their_status);
    const sent = (side, v) => {
      if (!v) return;
      const idx = st[side].team.findIndex(x => !x.fainted && norm(shortName(x.name)) === norm(v));
      if (idx >= 0) { L.sendout[side + ':0'] = idx; got.push(`${side === 'a' ? 'they' : 'you'} sent out ${shortName(st[side].team[idx].name)}`); }
    };
    sent('a', r.they_sent_out); sent('p', r.you_sent_out);
    L.wordsNote = got.length ? `Got it: ${got.join(', ')}. Check it below, then tap Next turn.` : 'I couldn’t match that to this battle. Use the choices above.';
    renderReport();
  }
  /** The lead the plan picked, when it's in your party; else your first Pokemon (two in a double battle). */
  function defaultLead(pp, n) {
    const res = S.planBoss != null ? planNow() : null;
    if (res) {
      const idx = [].concat(res.lead).map(i => pp.findIndex(m => m.key === res.roster[i].key)).filter(i => i >= 0);
      if (idx.length === n) return idx;
    }
    return [0, 1].slice(0, n);
  }
  function wireLiveBlock(bi) {
    const b = D.bosses[bi], n = b.dbl ? 2 : 1;
    const pp = party().length ? party() : alive();
    main.querySelectorAll('[data-lead]').forEach(btn => btn.onclick = () => {
      const i = +btn.dataset.lead; let cur = (S.liveLead || defaultLead(pp, n)).slice();
      cur = cur.includes(i) ? cur.filter(x => x !== i) : cur.concat(i).slice(-n);
      S.liveLead = cur.length ? cur : [i]; redrawLive(bi);
    });
    const start = $('#lv-start');
    if (start) start.onclick = () => { const lead = (S.liveLead || defaultLead(pp, n)).slice(0, n); liveStart(bi, n > 1 ? lead : lead[0]); redrawLive(bi); };
    wireLive();
    mountLiveStage();
  }
  // ---------------- the battle screen (stage.js) for live battles and plan replays ----------------
  let liveStage = null, planStage = null;
  /** Where a fight happens decides the backdrop: caves, the sea, gyms and buildings, or grass. */
  function terrainOf(b) {
    const loc = (b && b.loc && b.loc[0]) || '';
    if (/Mt\. Moon|Tunnel|Cave|Victory Road|Seafoam|Mt\. Ember|Icefall|Diglett|Chamber|Lost Cave|Altering/.test(loc)) return 'cave';
    if (/Route (19|20|21)$|Beach|Sea/.test(loc)) return 'water';
    if (/Silph|Hideout|Tower|League|S\.S\. Anne|Mansion|Power Plant|Warehouse|Game Corner|Dept|Plateau/.test(loc)) return 'indoor';
    if (b && /Leader|Elite Four|Champion/.test(b.cls) && !/^Route/.test(loc)) return 'indoor';
    return 'grass';
  }
  function stageOpts(b, doubles) {
    const fc = (SPR && SPR.frontCols) || 32;
    return { sprite: sid => { const e = sprEntry(sid); return e ? { f: e.f, b: e.b } : null; },
      sheets: { fc, fr: (SPR && SPR.frontRows) || 43, bc: fc, br: (SPR && SPR.backRows) || 43 },
      foe: b ? `${b.cls} ${b.n}` : 'The trainer', terrain: terrainOf(b), doubles: !!doubles };
  }
  function stopStages() {
    if (liveStage) { liveStage.destroy(); liveStage = null; }
    if (planStage) { planStage.destroy(); planStage = null; }
  }
  /** The live battle's screen: plays the opening or the turn just entered, else shows where things stand. */
  function mountLiveStage() {
    const host = $('#lv-stage'), L = S.live;
    if (!host || !L || !window.createStage) return;
    liveStage = window.createStage(host, stageOpts(D.bosses[L.bi], L.doubles));
    playLive();
  }
  function livePrompt() {
    const L = S.live, stage = liveStage; if (!L || !stage) return;
    const st = L.st;
    if (st.over) stage.text(st.winner === 'p' ? `${D.bosses[L.bi].n} was defeated!` : 'You have no Pokémon left to fight…');
    else { const me = SIM.actives(st, 'p'); stage.text(me.length === 1 ? `What will ${me[0].name.replace(/ \(.*\)$/, '')} do?` : 'What will your Pokémon do?'); }
  }
  /** Play what is queued on the battle screen (the opening, or the turn just entered), then ask for the next turn.
   *  Only the parts around the screen are redrawn, in place: the page doesn't jump. */
  function playLive() {
    const L = S.live, stage = liveStage;
    if (!stage || !L) return;
    if (!L.anim) { stage.show(SIM.snapshot(L.st)); livePrompt(); return; }
    const a = L.anim;
    stage.show(a.from);
    keepInView($('#lv-stage'));
    (async () => {
      if (a.intro) await stage.intro();
      await stage.play(a.lines);
      if (liveStage !== stage || !stage.alive || S.live !== L) return;   // the page moved on meanwhile
      L.anim = null;
      stage.show(SIM.snapshot(L.st), true);   // the HP you set, where it differs from the Coach's numbers
      if (L.step === 'anim') { L.step = 'choose'; refreshLive(); }
      livePrompt();
    })();
  }
  /** Redraw the live battle around the battle screen (its title and what's under it) without rebuilding the page. */
  function refreshLive() {
    const L = S.live, head = $('#lv-head'), below = $('#lv-below');
    if (!L || !head || !below) { render(); return; }
    head.innerHTML = liveHeadHTML();
    below.innerHTML = liveBelowHTML();
    wireLive();
  }
  /** Scroll only as far as needed to show the element (nothing when it's already on screen). */
  function keepInView(el) {
    if (!el) return;
    const r = el.getBoundingClientRect(), h = window.innerHeight || document.documentElement.clientHeight;
    if (r.top >= 0 && r.bottom <= h) return;
    el.scrollIntoView({ block: r.height > h ? 'start' : 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  function scrollToLive() { keepInView($('#lv-stage') || $('#live')); }
  function wireLive() {
    const L = S.live; if (!L) return;
    const st = L.st;
    const end = $('#lv-end'); if (end) end.onclick = () => { if (end.dataset.armed) { const bi = L.bi; dropLive('ended'); redrawLive(bi); } else { end.dataset.armed = '1'; end.textContent = 'Confirm: end it'; end.classList.add('primary'); } };
    const close = $('#lv-close'); if (close) close.onclick = () => { const bi = L.bi; dropLive('ended'); redrawLive(bi); };
    const beaten = $('#lv-beaten'); if (beaten) beaten.onclick = async () => { S.run.beaten.push(L.bi); await store.saveRun(); beaten.remove(); flash('Marked as beaten.'); };
    const dead = $('#lv-dead'); if (dead) dead.onclick = async () => {
      const b = D.bosses[L.bi];
      const fallen = [];
      for (const x of st.p.team.filter(m => m.fainted)) { const m = S.roster.find(r => r.key === x.key); if (m && m.box !== 'dead') { m.box = 'dead'; m.died = Object.assign({ at: Date.now(), before: b.n }, liveCause(m.key) || {}); fallen.push(m); await store.saveMon(m); } }
      dead.remove(); funeral(fallen);
    };
    main.querySelectorAll('select[data-hastarget="1"]').forEach(sel => {
      const t = $('#' + sel.id + '-t');
      const sync = () => { if (t) t.hidden = sel.value.startsWith('s:'); };
      sel.addEventListener('change', sync); sync();
    });
    const skipBtn = $('#lv-skip'); if (skipBtn) skipBtn.onclick = () => { if (liveStage) liveStage.skip(); };
    // the command box (singles): tapping a move is "I used this"
    main.querySelectorAll('[data-mvpick]').forEach(btn => btn.onclick = () => {
      if (!L.acts) return;
      const [kind, x] = btn.dataset.mvpick.split(':');
      L.acts.p[0] = kind === 's' ? { type: 'switch', to: +x, why: 'switch' } : { type: 'move', id: +x, z: false, target: { side: 'a', slot: 0 } };
      L.prev = null; L.hpEdits = {}; L.statEdits = {}; L.sendout = {}; L.pivotIn = {}; L.pivotDefault = {};
      renderReport();
    });
    if (L.step === 'choose' && !st.over) { lvActsInit(L); renderReport(); }
    const logb = $('#lv-log');
    if (logb) logb.onclick = () => {
      const b = D.bosses[L.bi], g = FLOW.groupOf(L.bi);
      const key = b.route ? 'tr:' + b.id : g ? g.first : L.bi;
      if (st.winner === 'p') { S.resultForm = { g: key, fainted: st.p.team.filter(m => m.fainted).map(m => m.key) }; setFightTab(key, 'result'); render(); keepInView($('#result')); }
      else openEndRun('wipe', b);
    };
  }
  function stepper(side, stat, val) {
    return `<div class="b"><span>${STAT_LABEL[stat]}</span><span class="stepper"><button type="button" data-boost="${side}:${stat}:-1" aria-label="Lower ${STAT_LABEL[stat]}">−</button><span>${val > 0 ? '+' + val : val}</span><button type="button" data-boost="${side}:${stat}:1" aria-label="Raise ${STAT_LABEL[stat]}">+</button></span></div>`;
  }
  function renderWhatIf(head) {
    const B = S.battle;
    if (B.boss == null) B.boss = S.planBoss != null ? S.planBoss : nextBoss();
    const p = party().length ? party() : alive();
    if (!p.length) {
      main.innerHTML = head + `<div class="empty">Add your Pokémon first (Menu → Pokémon).<button class="btn" id="bt-ex">Try an example team</button></div>`;
      $('#bt-ex').onclick = loadExample; return;
    }
    if (!B.me || !p.some(m => m.key === B.me)) B.me = p[0].key;
    const top = Math.max(...p.map(m => m.lv));
    const team = E.bossTeam(B.boss, top);
    if (B.them >= team.length) B.them = 0;
    const meM = p.find(m => m.key === B.me);
    const meSpec = specOf(meM, { hpPct: B.meHp, boosts: B.meBoost, status: B.meStatus, entry: false });
    const themSpec = Object.assign({}, team[B.them], { hpPct: B.themHp, boosts: B.themBoost, status: B.themStatus || (team[B.them].st ? E.STATUS_CODE[team[B.them].st] : ''), entry: false });
    let weather = B.weather === 'auto' ? (E.WEATHER_SETTERS[themSpec.ab] || E.WEATHER_SETTERS[meSpec.ab] || E.teamWeather(team) || null) : (B.weather === 'none' ? null : B.weather);
    const statusSel = (id, v) => `<select id="${id}" class="inline">${[['', 'Healthy'], ['par', 'Paralyzed'], ['brn', 'Burned'], ['psn', 'Poisoned'], ['tox', 'Badly poisoned'], ['slp', 'Asleep'], ['frz', 'Frostbite']].map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const arena = `<div class="arena"><div class="side">${front(meM.s, 'x2 flip')}<div class="plate"><b>${esc(monName(meM))}</b><span class="small">Lv ${meM.lv}</span>${hpBar(B.meHp)}</div></div>
      <div class="side">${front(team[B.them].s, 'x2')}<div class="plate"><b>${esc(E.sp(team[B.them].s).n)}</b><span class="small">Lv ${team[B.them].lv}</span>${hpBar(B.themHp)}</div></div></div>`;
    const quick = `<section class="section">
      <div class="field"><label for="bt-boss">Boss</label><select id="bt-boss" class="inline">${bossOptions(B.boss)}</select></div>
      ${arena}
      <div class="two">
      <div class="card"><div class="lbl">Their Pokémon</div><div class="chips">${team.map((t, j) => `<button class="chipbtn" data-them="${j}" aria-pressed="${j === B.them}">${icon(t.s)}${esc(E.sp(t.s).n)}</button>`).join('')}</div>
        <div class="field"><label for="bt-themhp">Their HP: ${B.themHp}%</label><input type="range" id="bt-themhp" min="1" max="100" value="${B.themHp}"></div></div>
      <div class="card"><div class="lbl">Your Pokémon</div><div class="chips">${p.map(m => `<button class="chipbtn" data-me="${esc(m.key)}" aria-pressed="${m.key === B.me}">${icon(m.s)}${esc(monName(m))}</button>`).join('')}</div>
        <div class="field"><label for="bt-mehp">Your HP: ${B.meHp}%</label><input type="range" id="bt-mehp" min="1" max="100" value="${B.meHp}"></div></div>
      </div></section>`;
    const changed = B.themStatus || B.meStatus || B.weather !== 'auto' || Object.values(B.themBoost).some(Boolean) || Object.values(B.meBoost).some(Boolean);
    const adjust = `<details class="more" id="bt-adjust" ${S.adjustOpen || changed ? 'open' : ''}><summary>Status, stat changes and weather${weather ? ' · ' + esc(weather) : ''}</summary>
      <div class="two" style="margin-top:8px">
      <div class="card"><div class="lbl">${esc(E.sp(themSpec.s).n)}</div><div class="row"><span class="lbl">Status</span>${statusSel('bt-themst', themSpec.status)}</div>
        <div class="boosts">${['atk', 'def', 'spa', 'spd', 'spe'].map(k => stepper('them', k, B.themBoost[k] || 0)).join('')}</div></div>
      <div class="card"><div class="lbl">${esc(monName(meM))}</div><div class="row"><span class="lbl">Status</span>${statusSel('bt-mest', B.meStatus)}</div>
        <div class="boosts">${['atk', 'def', 'spa', 'spd', 'spe'].map(k => stepper('me', k, B.meBoost[k] || 0)).join('')}</div></div>
      </div>
      <div class="row" style="margin-top:8px"><label class="lbl" for="bt-weather">Weather</label><select id="bt-weather" class="inline" style="width:auto">${[['auto', 'Auto (from abilities)'], ['none', 'None'], ['Sun', 'Sun'], ['Rain', 'Rain'], ['Sand', 'Sand'], ['Snow', 'Snow']].map(([k, l]) => `<option value="${k}" ${B.weather === k ? 'selected' : ''}>${l}</option>`).join('')}</select><button class="btn small ghost" id="bt-reset">Reset HP and changes</button></div>
    </details>`;
    let html = quick;
    // numbers
    const mySpe = E.speedOf(meSpec, weather), theirSpe = E.speedOf(themSpec, weather);
    const myRows = meSpec.mv.map(id => ({ id, d: E.damage(meSpec, themSpec, id, { weather }) }));
    const myHP = Math.max(1, Math.round(E.maxHP(meSpec) * B.meHp / 100));
    const theirRows = (themSpec.mv || []).map(id => {
      const d = E.damage(themSpec, meSpec, id, { weather, worst: true });
      const p1 = d ? E.faintChance(E.damageDist(themSpec, meSpec, id, weather, myHP), myHP, 1) : 0;
      return { id, d, p1 };
    });
    // options from the same planner the Plan tab simulates with: every attack, status or healing move, and every switch
    const mySpecs = p.map(m => specOf(m, { label: monName(m) }));
    const bossSpecs = team.map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
    const live = SIM.newBattle(mySpecs, bossSpecs, {});
    live.p.active = p.findIndex(m => m.key === B.me); live.a.active = B.them;
    const lm = live.p.team[live.p.active], lf = live.a.team[live.a.active];
    lm.hp = Math.max(1, Math.round(lm.maxHp * B.meHp / 100)); lf.hp = Math.max(1, Math.round(lf.maxHp * B.themHp / 100));
    Object.assign(lm.boosts, B.meBoost); Object.assign(lf.boosts, B.themBoost);
    lm.status = B.meStatus; lf.status = themSpec.status; lm.firstTurn = false; lf.firstTurn = false;
    if (weather) { live.weather = weather; live.weatherTurns = 5; }
    live.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
    live.turn = 3; lf.enteredTurn = 0; lm.enteredTurn = 0;
    const options = live.policies.p.evaluate(live, 'p');
    const theirPick = live.policies.a.choose(live, 'a', SIM.expectedDice(), true, true);
    const theirText = theirPick.type === 'switch' ? `switch to ${esc(E.sp(team[theirPick.to].s).n)} (${esc(theirPick.why || '')})`
      : `${theirPick.z ? 'Z-' : ''}${esc(E.mv(theirPick.id) ? E.mv(theirPick.id).f : '—')}`;
    const why = theirPick.scores ? `<details class="more"><summary>Why the boss picks this</summary><div class="small" style="display:grid;gap:2px;margin-top:4px">${theirPick.scores.slice().sort((a, b) => b.score - a.score).map(x =>
      `<div><span class="num">${x.score}</span> ${esc(E.mv(x.id).f)}${x.why && x.why.length ? ' <span class="muted">(' + esc(x.why.join('; ')) + ')</span>' : ''}</div>`).join('')}
      <div class="note">Every move starts at 100; the highest score is used, ties at random. Fighting style: ${esc(SIM.AI.STYLE_NAMES[theirPick.style] || theirPick.style || '—')}.</div></div></details>` : '';
    const rec = options[0];
    html += `<section class="section"><div class="card rec"><div class="lbl">Do this</div><h3>${rec ? esc(rec.label) : 'No options'}${rec ? ' ' + riskBadge(rec.risk) : ''}</h3>
      <p class="small" style="margin:0">${mySpe > theirSpe ? 'You move first' : mySpe === theirSpe ? 'Speed tie: either can move first' : 'They move first'} (Spe ${mySpe} vs ${theirSpe}; priority moves go first). The boss AI's pick: <b>${theirText}</b>.${rec && rec.type === 'switch' ? ` Coming in costs about ${Math.round(rec.entryPct || 0)}% HP.` : ''}</p>${why}
      <div class="answers">${options.slice(0, 4).map(o => `<div class="answer"><div class="top"><b>${esc(o.label)}</b>${riskBadge(o.risk)}</div>${o.mu && o.mu.best ? `<span class="small num">${esc(o.mu.best.moveName)} ${pct(o.mu.best.minPct)}–${pct(o.mu.best.maxPct)}%, KO in ${isFinite(o.mu.toKOthem) ? o.mu.toKOthem : '∞'}</span>` : ''}</div>`).join('')}</div>
      <p class="note" style="margin:0">Risk = chance the Pokémon you'd have in faints before it wins this matchup, counting every roll, crit, multi-hit count and miss. Options are ranked by expected losses for your whole team, so sometimes the pick is a sacrifice that sets up a free switch.</p></div></section>`;
    html += adjust;
    html += `<section class="section"><h2>Your moves</h2><div class="card"><table class="moves-out"><thead><tr><th>Move</th><th>Damage</th><th>Result</th></tr></thead><tbody>${myRows.map(r => {
      const m = E.mv(r.id);
      if (!r.d) return `<tr><td>${esc(m.f)}</td><td class="n">status</td><td class="muted">—</td></tr>`;
      return `<tr><td>${esc(m.f)}<div class="note">${esc(r.d.type)} · ${m.a ? m.a + '% acc' : 'never misses'}</div></td><td class="n">${pct(r.d.minPct)}–${pct(r.d.maxPct)}%</td><td>${esc(r.d.ko.text || '')}${r.d.sashed ? '<div class="notes">Focus Sash / Sturdy: survives at 1 HP</div>' : ''}${r.d.notes.length ? `<div class="notes">${r.d.notes.map(esc).join('<br>')}</div>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div></section>`;
    html += `<section class="section"><h2>Their moves on you</h2><div class="card"><table class="moves-out"><thead><tr><th>Move</th><th>Damage</th><th>KO you this turn</th></tr></thead><tbody>${theirRows.map(r => {
      const m = E.mv(r.id);
      if (!r.d) return `<tr><td>${esc(m.f)}</td><td class="n">status</td><td class="muted">—</td></tr>`;
      return `<tr><td>${esc(m.f)}<div class="note">${esc(r.d.type)} · ${m.a ? m.a + '% acc' : 'never misses'}${r.d.hits > 1 ? ' · up to ' + r.d.hits + ' hits' : ''}</div></td><td class="n">≤${pct(r.d.maxPct)}%<div class="note">crit ≤${pct(r.d.critMaxPct)}%</div></td><td class="n">${fmtRisk(r.p1)}</td></tr>`;
    }).join('')}</tbody></table>
    <p class="note" style="margin:0">Damage shown is the most a move can do (top roll, most hits). The KO column counts every roll, hit count, crit and miss.</p></div></section>`;
    html += realityHTML(meSpec, themSpec, weather, meM);
    main.innerHTML = head + html;
    wireBattle();
    wireReality(meSpec, themSpec, weather, meM);
  }
