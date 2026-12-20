/* Nuzlocke Coach UI (6 of 14): the care package, funerals, autocomplete, the editor sheet.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- the care package cheat (code SO2Toxic): items at checkpoints, read from the ROM ----------------
  let HELD_SET = null;
  function heldSet() { if (!HELD_SET) HELD_SET = new Set(heldItems().map(x => x.id)); return HELD_SET; }
  /** Where a package is on the run path (for ordering): its area's step, or the fight that wins its badge. */
  /** The run step of the fight a package comes after (pk.tr, a trainer id read from the game's scripts and maps:
   *  the Rocket at the end of Nugget Bridge, Archer before Mt. Moon's exit...), or -1. */
  /** (v70) Fights a package sits behind that the data leaves out (trainer ids): Route 3's (Sitrus Berry, Berry Juice,
   *  Lucky Egg...) only opens after Lass Sally. */
  const CARE_TR = { 'Route 3': 117 };
  const careTr = pk => pk.tr != null ? pk.tr : pk.after ? null : (CARE_TR[pk.area] != null ? CARE_TR[pk.area] : null);
  const careFightStep = (pk, P) => careTr(pk) == null ? -1
    : P.steps.findIndex(st => st.step.kind === 'fight' && st.step.g.members.some(i => D.bosses[i].id === careTr(pk)));
  function careOrder(pk, P) {
    const f = pk.after ? -1 : careFightStep(pk, P);
    const k = f >= 0 ? f + 0.5 : P.steps.findIndex(st => pk.after === 'Champion' ? st.step.kind === 'champion'
      : pk.after ? st.step.kind === 'fight' && st.step.g.members.some(i => D.bosses[i].ms === pk.after)
      : st.step.kind === 'areas' && st.step.areas.includes(pk.area));
    return k < 0 ? 1e9 : k;
  }
  /** Has the run reached this package? Its badge (or the Champion) is won; the fight it comes after is won, skipped
   *  or behind you; or else its area is behind you or has an encounter logged. */
  function carePassed(pk, P) {
    if (pk.after === 'Champion') return !!S.run.postgame || !!(FLOW.champ && FLOW.champ.members.some(i => S.run.beaten.includes(i)));
    if (pk.after) return D.bosses.some((b, i) => b.ms === pk.after && S.run.beaten.includes(i));
    const f = careFightStep(pk, P);
    if (f >= 0) return !!(P.steps[f].done || P.steps[f].passed || f < P.current);
    if ((S.run.enc || {})[pk.area]) return true;
    return P.steps.some((st, k) => k < P.current && st.step.kind === 'areas' && st.step.areas.includes(pk.area));
  }
  function careWhere(pk) {
    if (pk.after) return pk.after === 'Champion' ? 'from Mom after you become Champion' : `after the ${pk.after}`;
    const b = careTr(pk) != null && D.bosses.find(x => x.id === careTr(pk));
    return b ? `in ${pk.area}, after ${b.cls ? b.cls + ' ' : ''}${b.n}` : `in ${pk.area}`;
  }
  let CARE = null;
  /** The care package so far: packages in run order (got or not), items handed over (id -> where) and items still to come. */
  function careState() {
    const key = JSON.stringify([modeNow(), !!S.run.care, S.run.beaten, Object.keys(S.run.enc || {}), S.run.passed, S.run.skipped, !!S.run.postgame, !!S.run.started]);
    if (CARE && CARE.key === key) return CARE;
    const P = runProgress();
    const list = (D.care || []).map(pk => ({ pk, got: carePassed(pk, P), at: careOrder(pk, P) })).sort((a, b) => a.at - b.at);
    const now = new Map(), later = new Map();
    if (S.run.care) for (const x of list) for (const [id] of (modeNow() === 'normal' && x.pk.n ? x.pk.n : x.pk.items)) {
      if (x.got) { if (!now.has(id)) now.set(id, careWhere(x.pk)); }
      else if (!later.has(id)) later.set(id, careWhere(x.pk));
    }
    for (const id of now.keys()) later.delete(id);
    CARE = { key, list, now, later };
    return CARE;
  }
  function carePackagesHTML() {
    const C = careState();
    const next = C.list.find(x => !x.got);
    const names = pk => pk.items.map(([id, q]) => E.itemName(id) + (q !== 10 ? ` ×${q}` : '')).join(', ');
    return `<details class="more"><summary>Care package: ${C.list.filter(x => x.got).length} of ${C.list.length} so far${next ? ` · next ${esc(careWhere(next.pk))}` : ''}</summary>
      <div class="care-list">${C.list.map(x => `<div class="care-row${x.got ? ' got' : ''}"><span class="care-mark" aria-hidden="true">${x.got ? '✓' : '○'}</span><div><b>${esc(careWhere(x.pk).replace(/^in /, ''))}</b><span class="small muted"> ${esc(names(x.pk))}</span></div></div>`).join('')}</div>
      <p class="note" style="margin:0">${modeNow() === 'normal' ? 'Normal Mode with Minimal Grinding adds weather rocks, terrain seeds, Weakness Policy, Throat Spray, Air Balloon and Terrain Extender to Hardcore’s lists (no EV items: Minimal Grinding).' : 'Hardcore Mode leaves some items out (weather rocks, terrain seeds, Weakness Policy, Throat Spray, Air Balloon, Terrain Extender, EV items).'} Each checkpoint is a spot you walk over in that area. Some sit past a fight or a gym there (they count once that fight is behind you), and Mom's comes after the Champion.</p></details>`;
  }
  /** Items the advice may hand out: the care package so far, what you've ticked, and what your team holds. */
  /** (v70) The game's own bag (Items and Berries pockets) while the game runs: Map item id -> count, or null. */
  function liveBag() { const st = typeof GL !== 'undefined' && GL ? GL.st : null; return st && st.bag instanceof Map ? st.bag : null; }
  function itemPool() {
    const pool = new Map(), held = heldSet(), bag = liveBag();
    if (bag) { for (const [id, n] of bag) if (held.has(id)) pool.set(id, n); }   // (v70) what you really carry
    else {
      for (const id of careState().now.keys()) if (held.has(id)) pool.set(id, 10);
      for (const id of S.run.bag || []) pool.set(id, (pool.get(id) || 0) + 1);
    }
    for (const m of S.roster) if (m.it && m.box !== 'dead') pool.set(m.it, (pool.get(m.it) || 0) + 1);
    return pool;
  }
  /** Care package items that haven't come yet, for "better later" tips (id -> where it comes). */
  function laterPool() {
    const held = heldSet(), out = new Map(), bag = liveBag(), C = careState();
    // (v70) with the game's bag known, a package item you haven't picked up yet still counts as to come
    if (bag) for (const [id, w] of C.now) if (held.has(id) && !bag.has(id)) out.set(id, w);
    for (const [id, w] of C.later) if (held.has(id) && !out.has(id)) out.set(id, w);
    return out;
  }
  function itemFrom(id) { const bag = liveBag(); if (bag && bag.has(id)) return 'in your bag'; const w = bag ? null : careState().now.get(id); return w ? `care package, ${w}` : (S.run.bag || []).includes(id) ? 'in your bag' : 'one of your Pokémon holds it'; }
  /** The Pokemon as it will fight: at the level cap (or above) and evolved by then, unless you stopped its evolution. */
  function fightForm(m, cap) {
    const lv = Math.max(m.lv, cap);
    if (lv === m.lv) return m;
    const out = Object.assign({}, m, { lv });
    const to = m.noEvo ? m.s : evolvedBy(m.s, lv);
    if (to !== m.s && E.sp(to)) { const slot = E.sp(m.s).a.indexOf(m.ab); out.s = to; out.ab = E.sp(to).a[slot >= 0 ? slot : 0] || E.sp(to).a[0]; }
    return out;
  }
  function formNote(m, f) { return f === m ? '' : `at Lv ${f.lv}${f.s !== m.s ? ' as ' + E.sp(f.s).n : ''}`; }
  /** How one Pokemon holding one item does against a boss team (safe 3 ... lose 0, minus the chance of fainting). */
  function itemScore(m, it, team) {
    const VS = { safe: 3, ok: 2, risky: 1, lose: 0 };
    let spec = specOf(m, { it });
    const mega = it && SIM.heldForm({ spec, item: it });
    if (mega) spec = Object.assign({}, spec, { s: mega, ab: (E.sp(mega).a || [])[0] || spec.ab });
    return team.reduce((sum, t) => { const mu = E.matchup(Object.assign({}, spec, { entry: true }), Object.assign({}, t, { entry: true })); return sum + VS[mu.verdict] - mu.risk; }, 0);
  }

  /** A question over the page that waits for an answer: resolves with the data-answer of the button tapped. */
  function ask(html, cls) {
    return new Promise(resolve => {
      let el = $('#ask');
      if (!el) { el = document.createElement('div'); el.id = 'ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); overlayRoot().appendChild(el); }
      el.className = 'cele ask ' + (cls || '');
      el.innerHTML = `<div class="cele-card ask-card">${html}</div>`;
      el.hidden = false; void el.offsetWidth; el.classList.add('on');
      el.querySelectorAll('[data-answer]').forEach(b => b.onclick = ev => {
        ev.stopPropagation();
        el.classList.remove('on');
        setTimeout(() => { if (!el.classList.contains('on')) { el.hidden = true; el.innerHTML = ''; } }, 220);
        resolve(b.dataset.answer);
      });
      const first = el.querySelector('[data-answer].primary, [data-answer]'); if (first) first.focus({ preventScroll: true });
    });
  }
  /** "Totodile wants to learn Bite": learn it (and what to forget) or skip, with the Coach's advice. */
  async function offerMove(m, id, when) {
    const mv = E.mv(id), sp = E.sp(m.s);
    if (!mv || (m.mv || []).includes(id)) return;
    if (E.isBanned(id, sp.g)) return;   // Hardcore won't let your Pokemon learn it
    const nm = m.nick || sp.n;
    if ((m.mv || []).length < 4) { m.mv = (m.mv || []).concat(id); flash(`${nm} learned ${mv.f}!`); return; }
    const adv = ADV.learnAdvice(specOf(m), id, nextBoss(), { relearner: hasRelearner() });
    const answer = await ask(`<div class="cele-kicker">${esc(nm)} wants to learn ${esc(mv.f)}</div>
      <div class="moves" style="width:100%">${moveChip(id, when)}</div>
      <p class="small" style="margin:0;text-align:left"><b>Coach: ${esc(adv.line || (adv.learn ? `learn it and forget ${E.mv(adv.forget).f}.` : 'skip it.'))}</b> ${esc(adv.reason)}</p>
      <div class="lbl" style="justify-self:start">Forget which move?</div>
      <div class="cmd-moves" style="width:100%">${m.mv.map(x => { const k = E.mv(x); if (!k) return ''; const pick = adv.learn && adv.forget === x;
        return `<button class="mvbtn${pick ? ' pick' : ''}" data-answer="${x}" style="--t:${TYPE_COLORS[k.t] || '#888888'}"><span class="mvn">${esc(k.f)}</span><span class="mvm">${esc(k.t)} · ${k.k === 'X' ? 'status' : (k.p > 1 ? k.p : '—')}</span>${pick ? '<span class="cp">Coach pick</span>' : ''}</button>`; }).join('')}</div>
      <button class="btn${adv.learn ? '' : ' primary'}" data-answer="skip">Don't learn ${esc(mv.f)}</button>`);
    const before = m.mv.slice();
    if (answer === 'skip') { logMoveChoice(m.s, m.lv, id, before, adv, 'skipped', null); flash(`${nm} did not learn ${mv.f}.`); return; }
    const forget = +answer;
    logMoveChoice(m.s, m.lv, id, before, adv, 'learned', forget);
    m.mv = m.mv.map(x => (x === forget ? id : x));
    flash(`${nm} forgot ${E.mv(forget).f} and learned ${mv.f}!`);
  }
  /** The game's evolution scene: the sprite flashes between the two forms, faster and faster. Resolves false if stopped. */
  function evolveScene(m, to) {
    const from = E.sp(m.s), into = E.sp(to), nm = m.nick || from.n;
    return new Promise(resolve => {
      let el = $('#ask');
      if (!el) { el = document.createElement('div'); el.id = 'ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); overlayRoot().appendChild(el); }
      el.className = 'cele ask evo';
      el.innerHTML = `<div class="cele-card evo-card"><div class="evo-stage"><span class="evo-a">${front(m.s, 'x2')}</span><span class="evo-b">${front(to, 'x2')}</span></div>
        <div class="cele-text evo-text" aria-live="polite">What? ${esc(nm)} is evolving!</div>
        <div class="row" style="justify-content:center"><button class="btn small ghost" id="evo-stop">Stop it, keep ${esc(from.n)}</button></div></div>`;
      el.hidden = false; void el.offsetWidth; el.classList.add('on');
      const card = el.querySelector('.evo-card'), text = el.querySelector('.evo-text');
      let settled = false;
      const close = ok => { el.classList.remove('on'); setTimeout(() => { if (!el.classList.contains('on')) { el.hidden = true; el.innerHTML = ''; } }, 220); resolve(ok); };
      const timer = setTimeout(() => {
        if (settled) return; settled = true;
        card.classList.add('done');
        text.textContent = `Congratulations! Your ${nm} evolved into ${into.n}!`;
        const row = card.querySelector('.row'); row.innerHTML = '<button class="btn primary" id="evo-ok">Continue</button>';
        $('#evo-ok').onclick = () => close(true);
        $('#evo-ok').focus({ preventScroll: true });
      }, REDUCE ? 700 : 3700);
      $('#evo-stop').onclick = ev => {
        ev.stopPropagation();
        if (settled) return; settled = true; clearTimeout(timer);
        card.classList.add('stopped');
        text.textContent = `Huh? ${nm} stopped evolving!`;
        setTimeout(() => close(false), 1300);
      };
    });
  }
  /** Level up to `target` the way the game does: each level's new moves (with the Coach's advice), then any evolution. */
  async function levelUp(m, target, onLevel) {
    target = Math.max(1, Math.min(100, Math.round(target)));
    if (target <= m.lv) { m.lv = target; render(); await store.saveMon(m); return; }
    for (let L = m.lv + 1; L <= target; L++) {
      m.lv = L;
      if (onLevel) { onLevel(m); if (!REDUCE) await new Promise(r => setTimeout(r, 150)); }
      for (const id of movesAt(m.s, L)) await offerMove(m, id, `Lv ${L}`);
      if (!m.noEvo && levelEvolution(m.s, L)) {
        const to = await whichEvolution(m, L);
        if (to && await evolveScene(m, to)) {
          evolveMon(m, to);
          if (onLevel) onLevel(m);
          for (const id of movesAt(m.s, 0).concat(movesAt(m.s, L))) await offerMove(m, id, 'on evolving');
        } else m.noEvo = true;
      }
    }
    render();
    await store.saveMon(m);
  }
  async function levelPartyTo(cap) {
    const shown = new Map(party().map(m => [m.key, m.s]));
    const tick = m => {
      const evolved = shown.get(m.key) !== m.s; shown.set(m.key, m.s);
      main.querySelectorAll(`[data-edit="${CSS.escape(m.key)}"]`).forEach(b => {
        const lv = b.querySelector('.lv'); if (lv) { lv.textContent = 'Lv ' + m.lv; lv.classList.remove('tick'); void lv.offsetWidth; lv.classList.add('tick'); }
        if (!evolved) return;
        const nm = b.querySelector('.nm'); if (nm) nm.textContent = monShort(m);
        const ic = b.querySelector('.ico'); if (ic && icon(m.s, 'hop')) ic.outerHTML = icon(m.s, 'hop');
      });
    };
    for (const m of party().filter(x => x.lv < cap)) await levelUp(m, cap, tick);
  }

  /** One Pokemon at a glance: level ticker, moves, evolution, and the Coach's nature and held item for the next fight. */
  /** The summary, as the game's: Info (ability, nature, held item), Stats (yours, or your game's numbers), Moves; levels at the top. */
  function openMon(m) {
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    const owner = {}; sheet._owner = owner;   // late work for this sheet stops once another one opens
    const mine = () => sheet._owner === owner && !sheet.hidden;
    const close = () => { sheet._owner = null; sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; render(); };
    const nb = D.bosses[nextBoss()];
    let natureHTML = null, itemHTML = null, evoHTML = null, busy = false, editing = false, itemsOpen = false, natOpen = false, statNote = '', typed = null;
    let page = S.sumPage || 'info';
    function infoPage(sp) {
      const ab = E.abilityInfo(m.ab), hcAb = m.ab && E.hardcoreAbility(m.ab, m.s) !== m.ab ? ` <span class="tag ban">Hardcore: ${esc(E.hardcoreAbility(m.ab, m.s))}</span>` : '';
      const evo = evoSummary(m.s);
      const pool = [...itemPool().keys()].filter(id => E.itemName(id)).sort((a, b) => E.itemName(a).localeCompare(E.itemName(b)));
      const holder = id => S.roster.find(x => x !== m && x.it === id && x.box !== 'dead');
      return `<dl class="sum-kv">
          <dt>Ability</dt><dd>${esc(m.ab || '—')}${ab.x ? ' <span class="tag">Radical Red</span>' : ''}${hcAb}</dd>
          <dt>Nature</dt><dd><span class="grow">${esc(natureText(m.nat))}</span>${natInGameOk(m) ? `<button class="btn small${natOpen ? ' primary' : ''}" id="mo-nats" aria-expanded="${natOpen}">Change</button>` : ''}</dd>
          <dt>Item</dt><dd><span class="grow">${m.it ? `<b>${esc(E.itemName(m.it))}</b>` : 'None'}</span><button class="btn small${itemsOpen ? ' primary' : ''}" id="mo-items" aria-expanded="${itemsOpen}">${m.it ? 'Change' : 'Give an item'}</button></dd>
          ${m.met ? `<dt>Caught</dt><dd>${esc(m.met)}</dd>` : ''}
          ${evo.length ? `<dt>Evolves</dt><dd>${evo.map(esc).join('<br>')}${m.noEvo ? '<br><span class="muted">stopped: it won’t evolve</span>' : ''}</dd>` : ''}
        </dl>
        ${E.evoWays(m.s).length && m.box !== 'dead' ? `<div class="card" id="mo-evo"><div class="lbl">Evolve</div>${evoHTML || '<span class="note">Comparing what it can become for your team and box, across the rest of the run…</span>'}</div>` : ''}
        ${itemsOpen ? `<div class="card sum-items"><div class="lbl">Held item for ${esc(nb.cls)} ${esc(nb.n)}</div>
          <div id="mo-item">${itemHTML || '<span class="note">Trying held items against their team…</span>'}</div>
          <div class="lbl">Everything you can give it (${pool.length})</div>
          <div class="chips">${m.it ? `<button class="chipbtn" data-giveit="0">Take it off</button>` : ''}${pool.map(id => `<button class="chipbtn" data-giveit="${id}" aria-pressed="${m.it === id}">${esc(E.itemName(id))}${holder(id) ? ` <span class="small muted">(${esc(holder(id).nick || E.sp(holder(id).s).n)} has it)</span>` : ''}</button>`).join('') || '<span class="note">No items yet: the care package, your bag and what your team holds show up here.</span>'}</div></div>` : ''}
        ${natOpen && natInGameOk(m) ? `<div class="card"><div class="lbl">Change its nature in your game</div>
          <p class="small" style="margin:0">Like the Nature Change man: a new nature, with its gender, ability, shininess, IVs and EVs kept. On the map, with no menu open.</p>
          <div class="chips">${D.natures.map((n, i) => `<button class="chipbtn" data-gamenat="${i}" aria-pressed="${m.nat === i}" ${busy ? 'disabled' : ''}>${esc(natureText(i))}</button>`).join('')}</div></div>` : ''}
        <div class="card"><div class="lbl">Nature</div><div id="mo-nature">${natureHTML || '<span class="note">Working out the best nature for the next big fights…</span>'}</div></div>`;
    }
    function statsPage(sp) {
      const st = monStats(m), nat = D.natures[m.nat] || {}, iv = ivOf(m), ev = evOf(m), base = sp.s;
      const mark = k => (nat.u === k ? ' up' : nat.d === k ? ' down' : '');
      const arrow = k => (nat.u === k ? '<span class="sr up" aria-label="raised by its nature">▲</span>' : nat.d === k ? '<span class="sr down" aria-label="lowered by its nature">▼</span>' : '');
      const ivr = m.statsAt && m.statsAt.ivr;
      const ivText = i => (ivr ? (ivr[i][0] === ivr[i][1] ? String(ivr[i][0]) : `${ivr[i][0]}–${ivr[i][1]}`) : m.ivGuess && i === 5 ? `~${iv[i]}` : String(iv[i]));
      if (editing) {
        return `<p class="small" style="margin:0">Type the stats your game's summary shows for <b>${esc(m.nick || sp.n)}</b> at <b>Lv ${m.lv}</b> (${esc(D.natures[m.nat].n)}). The Coach works out its IVs from them.</p>
          <div class="sum-edit">${STATS6.map((k, i) => `<label class="${mark(k).trim()}"><span>${STAT_FULL[k]} ${arrow(k)}</span><input type="number" inputmode="numeric" min="1" max="999" data-st="${i}" value="${typed && typed[i] != null ? typed[i] : m.statsAt && m.statsAt.st && m.statsAt.lv === m.lv && m.statsAt.s === m.s ? m.statsAt.st[i] : st[k]}"></label>`).join('')}</div>
          ${statNote ? `<p class="note bad" style="margin:0">${statNote}</p>` : ''}
          <div class="row"><button class="btn primary" id="mo-stsave">Save</button><button class="btn ghost" id="mo-stcancel">Cancel</button></div>`;
      }
      const maxB = Math.max(...base);
      return `<table class="sum-stats"><thead><tr><th></th><th>Stat</th><th>Base</th><th>IV</th>${ev.some(Boolean) ? '<th>EV</th>' : ''}</tr></thead><tbody>
          ${STATS6.map((k, i) => `<tr class="${mark(k).trim()}"><th>${STAT_FULL[k]} ${arrow(k)}</th><td class="v">${st[k]}</td>
            <td><span class="bstat"><i style="width:${Math.round(100 * base[i] / Math.max(150, maxB))}%"></i></span><span class="small muted">${base[i]}</span></td>
            <td class="small">${ivText(i)}</td>${ev.some(Boolean) ? `<td class="small">${ev[i]}</td>` : ''}</tr>`).join('')}
        </tbody></table>
        <p class="note" style="margin:0">${esc(ivSource(m))}</p>
        <div class="row"><button class="btn${m.statsAt ? '' : ' primary'}" id="mo-stedit">${m.statsAt ? 'Update from my game' : 'Match my game’s numbers'}</button>${m.statsAt || m.ivGuess ? '<button class="btn ghost small" id="mo-streset">Back to perfect IVs</button>' : ''}</div>`;
    }
    function movesPage(sp) {
      const next = E.upcoming(m.s, m.lv).filter(u => !E.isBanned(u.id, sp.g)).slice(0, 4);
      const row = id => {
        const mv = E.mv(id); if (!mv) return '';
        const ban = E.isBanned(id, sp.g);
        return `<div class="sm-row" style="--t:${TYPE_COLORS[mv.t] || '#888888'}"><span class="sm-type">${esc(mv.t)}</span><b class="sm-n">${esc(mv.f)}</b>
          <span class="sm-meta">${mv.k === 'X' ? 'Status' : mv.k === 'P' ? 'Physical' : 'Special'} · ${mv.p > 1 ? 'Power ' + mv.p : '—'} · ${mv.a ? 'Acc ' + mv.a : 'never misses'}${ban ? ' · <span class="tag ban">banned in Hardcore</span>' : ''}</span></div>`;
      };
      return `<div class="sum-moves">${(m.mv || []).map(row).join('') || '<span class="muted small">No moves entered</span>'}</div>
        ${next.length ? `<p class="small" style="margin:0">Learns next: ${next.map(u => `<b>${esc(E.mv(u.id).f)}</b> at Lv ${u.lv}`).join(', ')}</p>` : ''}
        <div class="row"><button class="btn primary" id="mo-plan">Move plan: what to learn and teach</button><button class="btn" id="mo-editmv">Change moves</button></div>`;
    }
    function draw(tick) {
      if (sheet._owner !== owner) return;
      const sp = E.sp(m.s), cap = capNow();
      const tabs = [['info', 'Info'], ['stats', 'Stats'], ['moves', 'Moves']];
      const body = page === 'stats' ? statsPage(sp) : page === 'moves' ? movesPage(sp) : infoPage(sp);
      sheet.innerHTML = `<div class="inner sum">
        <div class="sum-band"><div class="sum-tabs" role="tablist" aria-label="Summary pages">${tabs.map(([k, l]) => `<button role="tab" data-page="${k}" aria-selected="${page === k}">${l}</button>`).join('')}</div>
          <button class="sum-x" id="mo-close" aria-label="Close the summary">✕</button></div>
        <div class="sum-hero">
          <div class="sum-pic">${front(m.s, 'x2')}</div>
          <div class="sum-id"><div class="sum-name">${esc(m.nick || sp.n)}</div>${m.nick ? `<div class="small muted">${esc(sp.n)}</div>` : ''}
            ${typesHTML(sp.t)}
            <div class="small">${m.it ? `Holds <b>${esc(E.itemName(m.it))}</b>` : 'No held item'} · ${m.box === 'party' ? 'in your party' : m.box === 'box' ? 'in your PC box' : 'fainted'}</div></div>
          <div class="ticker sum-lv" role="group" aria-label="Level">
            <button class="btn" id="mo-down" aria-label="One level down" ${busy ? 'disabled' : ''}>−</button><span class="lvbig">Lv ${m.lv}</span><button class="btn" id="mo-up" aria-label="One level up" ${busy ? 'disabled' : ''}>+</button>
            <button class="btn small" id="mo-cap" ${m.lv >= cap || busy ? 'disabled' : ''}>Level up to the cap (${cap})</button>
            ${m.noEvo && levelEvolution(m.s, m.lv) ? `<button class="btn small" id="mo-evolve">Evolve it now</button>` : ''}</div>
        </div>
        <div class="sum-page" role="tabpanel">${body}</div>
        <div class="row sum-acts"><button class="btn" id="mo-edit">Edit everything</button>
          <button class="btn" id="mo-box">${m.box === 'party' ? 'Move to box' : 'Move to party'}</button>
          ${m.box === 'party' && party()[0] !== m ? '<button class="btn" id="mo-lead">Make it the lead</button>' : ''}</div>
      </div>`;
      wire();
      if (tick) { const el = sheet.querySelector('.lvbig'); if (el) el.classList.add('tick'); }
    }
    function wire() {
      $('#mo-close').onclick = close;
      sheet.querySelectorAll('[data-page]').forEach(b => b.onclick = () => { page = S.sumPage = b.dataset.page; editing = false; statNote = ''; draw(); });
      const goTo = async target => { busy = true; natureHTML = itemHTML = null; draw(); await levelUp(m, target, () => draw(true)); busy = false; draw(); compute(); };
      $('#mo-up').onclick = () => goTo(m.lv + 1);
      $('#mo-down').onclick = () => goTo(m.lv - 1);
      $('#mo-cap').onclick = () => goTo(capNow());
      sheet.querySelectorAll('[data-evoway]').forEach(b => b.onclick = async () => {
        const [to, item] = b.dataset.evoway.split(':').map(Number);
        if (await evolveWith(m, to, item || null)) { evoHTML = natureHTML = itemHTML = null; compute(); }
        draw();
      });
      const ev = $('#mo-evolve'); if (ev) ev.onclick = async () => { const to = await whichEvolution(m, m.lv); if (to && await evolveScene(m, to)) { m.noEvo = false; evolveMon(m, to); for (const id of movesAt(m.s, 0)) await offerMove(m, id, 'on evolving'); await store.saveMon(m); } draw(); };
      $('#mo-edit').onclick = () => { sheet._owner = null; sheet.hidden = true; sheet.innerHTML = ''; openEditor(m); };
      $('#mo-box').onclick = async () => { if (m.box !== 'party' && party().length >= 6) { flash('Your party is full.'); return; } m.box = m.box === 'party' ? 'box' : 'party'; draw(); await store.saveMon(m); };
      const lead = $('#mo-lead'); if (lead) lead.onclick = async () => { m.ord = Math.min(...S.roster.map(x => x.ord || 0)) - 1; S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0)); draw(); flash(`${m.nick || E.sp(m.s).n} leads your party.`); await store.saveMon(m); };
      const items = $('#mo-items'); if (items) items.onclick = () => { itemsOpen = !itemsOpen; draw(); };
      const nb2 = $('#mo-nats'); if (nb2) nb2.onclick = () => { natOpen = !natOpen; draw(); };
      // (v126) in the game itself: a new personality with that nature, then the Coach's record
      const gameNat = async n => { busy = true; draw(); const ok = await natInGame(m, n); busy = false; if (ok) { natOpen = false; natureHTML = null; compute(); } draw(); return ok; };
      sheet.querySelectorAll('[data-gamenat]').forEach(b => b.onclick = () => gameNat(+b.dataset.gamenat));
      sheet.querySelectorAll('[data-setnat]').forEach(b => b.onclick = async () => { if (natInGameOk(m)) { await gameNat(+b.dataset.setnat); return; } m.nat = +b.dataset.setnat; natureHTML = null; if (m.statsAt) m.statsAt = Object.assign({}, m.statsAt, { st: null }); draw(); compute(); await store.saveMon(m); flash(`Nature set to ${D.natures[m.nat].n}.`); });   // IVs stay: a nature only changes the multiplier
      sheet.querySelectorAll('[data-giveit]').forEach(b => b.onclick = async () => { m.it = +b.dataset.giveit || null; itemHTML = null; itemsOpen = false; draw(); compute(); await store.saveMon(m); flash(`${m.nick || E.sp(m.s).n} now holds ${E.itemName(m.it) || 'nothing'}.`); });
      // stats: match the game's numbers
      const se = $('#mo-stedit'); if (se) se.onclick = () => { editing = true; statNote = ''; typed = null; draw(); const f = sheet.querySelector('[data-st="0"]'); if (f) f.focus(); };
      const sc = $('#mo-stcancel'); if (sc) sc.onclick = () => { editing = false; statNote = ''; typed = null; draw(); };
      sheet.querySelectorAll('[data-st]').forEach(inp => inp.addEventListener('input', () => { (typed = typed || [])[+inp.dataset.st] = inp.value; }));
      const sr = $('#mo-streset'); if (sr) sr.onclick = async () => { m.statsAt = null; m.iv = null; m.ev = null; m.ivGuess = false; draw(); await store.saveMon(m); };
      const ss = $('#mo-stsave'); if (ss) ss.onclick = async () => {
        const shown = STATS6.map((k, i) => Math.round(+((sheet.querySelector(`[data-st="${i}"]`) || {}).value || 0)));
        const fit = setStats(m, shown);
        const bad = STATS6.filter((k, i) => !fit[i]);
        if (bad.length) { statNote = `${bad.map(k => STAT_FULL[k]).join(', ')} ${bad.length === 1 ? 'doesn’t' : 'don’t'} fit a Lv ${m.lv} ${esc(E.sp(m.s).n)} with a ${esc(D.natures[m.nat].n)} nature. Check its level and nature (Info), then try again.`; draw(); return; }
        editing = false; statNote = ''; typed = null; natureHTML = itemHTML = null; draw(); compute();
        await store.saveMon(m);
        flash('Stats saved: every plan now uses its real IVs.');
      };
      const plan = $('#mo-plan'); if (plan) plan.onclick = () => { sheet._owner = null; sheet.hidden = true; sheet.innerHTML = ''; openAdvice(m); };
      const emv = $('#mo-editmv'); if (emv) emv.onclick = () => { sheet._owner = null; sheet.hidden = true; sheet.innerHTML = ''; openEditor(m); };
    }
    function compute() {
      setTimeout(() => {
        if (!mine()) return;
        const f = fightForm(m, capNow()), fn = formNote(m, f);
        const na = ADV.natureAdvice(specOf(f), nextBoss(), tmsHave(), 3);
        const best = na.best;
        natureHTML = best.nat === m.nat
          ? `<p class="small" style="margin:0"><b>${esc(D.natures[m.nat].n)} is already the best</b> for ${esc(na.bosses.map(i => D.bosses[i].n).join(', '))}.</p>`
          : `<p class="small" style="margin:0"><b>Coach: ${esc(natureText(best.nat))}.</b> ${esc(na.reason)}${na.changes.length ? ' ' + esc(na.changes.slice(0, 3).join('; ')) + '.' : ''}</p>
             <div class="row"><button class="btn small primary" data-setnat="${best.nat}">${natInGameOk(m) ? `Change it to ${esc(D.natures[best.nat].n)}` : `I changed it to ${esc(D.natures[best.nat].n)}`}</button><span class="note">${natInGameOk(m) ? 'The Coach changes it in your game.' : 'Radical Red’s Nature Changer does it in-game.'}</span></div>`;
        const team = E.bossTeam(nextBoss(), Math.max(f.lv, topLevel()));
        const base = itemScore(f, m.it || null, team);
        const tried = [...itemPool().keys()].filter(id => id !== m.it).map(id => ({ id, g: itemScore(f, id, team) - base })).filter(x => x.g > 0.15).sort((a, b) => b.g - a.g).slice(0, 3);
        const top = tried.length ? tried[0].g : 0;
        const later = [...laterPool()].map(([id, w]) => ({ id, w, g: itemScore(f, id, team) - base })).filter(x => x.g > top + 0.5).sort((a, b) => b.g - a.g)[0];
        itemHTML = tried.length
          ? `<div class="answers">${tried.map((x, k) => `<div class="answer"><div class="top"><b>${esc(E.itemName(x.id))}</b>${k === 0 ? '<span class="tag">Coach pick</span>' : ''}<span class="grow"></span><button class="btn small${k === 0 ? ' primary' : ''}" data-giveit="${x.id}">Give it</button></div>
              <span class="small muted">+${x.g.toFixed(1)} matchup points against their ${team.length}${m.it ? ` (instead of ${esc(E.itemName(m.it))})` : ''} · ${esc(itemFrom(x.id))}</span></div>`).join('')}</div>`
          : m.it ? `<p class="small" style="margin:0">${esc(E.itemName(m.it))} is as good as anything you have.</p>`
          : (() => {   // (v69) still: never into a fight with nothing; the best healing item you have
            const h = ADV.bestHeal(itemPool(), m.s);
            return h != null ? `<div class="answers"><div class="answer"><div class="top"><b>${esc(E.itemName(h))}</b><span class="tag">Coach pick</span><span class="grow"></span><button class="btn small primary" data-giveit="${h}">Give it</button></div>
              <span class="small muted">No item of yours changes these matchups, so it holds a healing one: it shouldn't go in with nothing · ${esc(itemFrom(h))}</span></div></div>`
              : liveBag() ? `<p class="small" style="margin:0">None of your items changes these matchups, and you have no healing item in your bag.${(() => { const n = nextHeal(m.s); return n ? ` The next one is ${esc(n[0])}, at ${esc(n[1])}.` : ''; })()}</p>`
              : '<p class="small" style="margin:0">None of your items changes these matchups. It should still hold a healing item: tick any Oran or Sitrus Berry you have under Menu → Pokémon → Bag.</p>';
          })();
        itemHTML += `${later ? `<p class="small" style="margin:0">Later: <b>${esc(E.itemName(later.id))}</b> (+${later.g.toFixed(1)}) comes ${esc(later.w)}.</p>` : ''}
          <p class="note" style="margin:0">${fn ? 'Judged ' + esc(fn) + ', the way it will fight. ' : ''}From what you have: ${liveBag() ? 'what’s in your bag in the game right now' : `${S.run.care ? 'the care package so far, ' : ''}items you've ticked under Pokémon`} and what your team holds.</p>`;
        draw();
        // then what it can become (a stone, another item, friendship...), best for your team first
        if (E.evoWays(m.s).length && m.box !== 'dead') setTimeout(() => {
          if (!mine()) return;
          let ch = null;
          try { ch = evoChoices(m); } catch (e) { ch = null; }
          evoHTML = ch ? evoChoicesHTML(m, ch) : '<span class="note">No big fight left to judge it against.</span>';
          draw();
        }, 30);
      }, 40);
    }
    draw();
    compute();
  }

  // ---------------- a funeral for each Pokemon that falls (Nuzlocke rules: gone for good) ----------------
  const EPITAPHS = ['It gave everything.', 'Gone, but not forgotten.', 'Fainted in the line of duty.', 'The Nuzlocke claims another.',
    'Its legend lives on.', 'Rest easy in Lavender Town.', 'A true partner to the end.', 'It took the hit so others could win.'];
  function epitaph(m) { let h = 0; for (const c of (m.nick || '') + m.key) h = (h * 31 + c.charCodeAt(0)) >>> 0; return EPITAPHS[h % EPITAPHS.length]; }
  /** What took it: the live battle's record of the faint if there is one ("Squirtle's Aqua Jet, turn 5"). */
  function liveCause(key) {
    const L = S.live; if (!L) return null;
    const ev = (L.faints || []).concat(L.st && L.st.events ? L.st.events : []);
    const e = ev.find(x => x.type === 'faint' && x.side === 'p' && x.key === key);
    return e ? { cause: e.cause || '', turn: e.turn } : null;
  }
  function deathLine(m) {
    const d = m.died || {};
    const by = d.cause ? `fell to ${d.cause}${d.turn ? ` on turn ${d.turn}` : ''}` : d.before ? `fell fighting ${d.before}` : 'fell in battle';
    return `Lv ${m.lv} · ${by}`;
  }
  function graveHTML(m, big) {
    return `<div class="grave${big ? ' big' : ''}"><div class="stone"><b>RIP</b><span class="gn">${esc(monShort(m))}</span><span class="gl">Lv ${m.lv}</span></div></div>`;
  }
  let funeralBusy = Promise.resolve();
  /** Mark them fainted (with what took them) and hold a funeral, one at a time, after any celebration on screen. */
  function funeral(mons) {
    mons = mons.filter(Boolean);
    if (!mons.length) return funeralBusy;
    funeralBusy = funeralBusy.then(async () => {
      await afterCele();
      for (let k = 0; k < mons.length; k++) {
        const m = mons[k];
        const more = k < mons.length - 1;
        const done = ask(`<div class="rip-scene" aria-hidden="true">
            <div class="rip-sky">${[0, 1, 2, 3, 4].map(i => `<i style="--i:${i}"></i>`).join('')}</div>
            <div class="rip-ghost">${front(m.s, 'x2')}</div>
            ${graveHTML(m, true)}
            <div class="rip-ground"></div>
            <div class="rip-flowers">${[0, 1, 2, 3].map(i => `<i style="--i:${i}"></i>`).join('')}</div>
            <div class="rip-candle"><i></i></div>
            <div class="rip-fs"></div></div>
          <div class="cele-text rip-title">Rest in peace, ${esc(monShort(m))}.</div>
          <div class="cele-sub">${esc(deathLine(m))}${S.run.no ? ` · Run #${S.run.no}` : ''}</div>
          <div class="rip-epitaph">“${esc(epitaph(m))}”</div>
          <div class="row" style="justify-content:center"><button class="btn" id="rip-f">Pay respects</button><button class="btn primary" data-answer="ok">${more ? `Next (${k + 2} of ${mons.length})` : 'Continue'}</button></div>`, 'is-rip');
        const f = $('#rip-f'), fs = $('#ask .rip-fs');
        if (f) f.onclick = ev => {
          ev.stopPropagation();
          if (!fs) return;
          const el = document.createElement('span'); el.className = 'rip-pop'; el.textContent = fs.childElementCount % 2 ? '♥' : 'F';
          el.style.left = (30 + Math.random() * 40) + '%';
          fs.appendChild(el); setTimeout(() => el.remove(), 1600);
        };
        await done;
      }
    });
    return funeralBusy;
  }
  // ---------------- autocomplete ----------------
  function attachSearch(input, list, source, onPick) {
    let items = [];
    const show = () => {
      items = source(input.value.trim().toLowerCase());
      if (!items.length) { list.hidden = true; list.innerHTML = ''; return; }
      list.innerHTML = items.map((it, i) => `<button type="button" data-i="${i}"><span>${it.label}</span><span class="sub">${it.sub || ''}</span></button>`).join('');
      list.hidden = false;
      list.querySelectorAll('button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
      list.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { const it = items[+b.dataset.i]; list.hidden = true; onPick(it); }));
    };
    input.addEventListener('input', show);
    input.addEventListener('focus', show);
    input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 120));
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && items[0]) { e.preventDefault(); list.hidden = true; onPick(items[0]); } });
  }
  function speciesSource(q) {
    if (!q) return [];
    const res = [];
    for (const s of D.species) {
      if (s.bo) continue;
      const n = s.n.toLowerCase(), g = s.g.toLowerCase();
      const rank = n.startsWith(q) || g.startsWith(q) ? 0 : (n.includes(q) || g.includes(q)) ? 1 : -1;
      if (rank >= 0) res.push({ rank, s });
    }
    res.sort((a, b) => a.rank - b.rank || a.s.n.length - b.s.n.length);
    return res.slice(0, 10).map(({ s }) => ({ id: s.i, label: esc(s.n), sub: esc(s.t.join('/')) }));
  }
  function itemSource(q) {
    if (!q) return [];
    const out = [];
    for (const [id, it] of Object.entries(D.items)) {
      const n = it.n.toLowerCase();
      if (n.startsWith(q) || (q.length > 2 && n.includes(q))) out.push({ id: +id, label: esc(it.n), sub: it.c && it.c !== it.n ? esc(it.c) : '' , r: n.startsWith(q) ? 0 : 1 });
    }
    return out.sort((a, b) => a.r - b.r).slice(0, 10);
  }
  function moveSource(speciesId, level) {
    return q => {
      const learn = speciesId ? E.learnable(speciesId, level) : [];
      const s = speciesId ? E.sp(speciesId) : null;
      const match = m => !q || m.f.toLowerCase().includes(q) || m.n.toLowerCase().includes(q);
      const known = learn.filter(x => match(E.mv(x.id))).sort((a, b) => (a.how.startsWith('Lv') ? 0 : 1) - (b.how.startsWith('Lv') ? 0 : 1));
      const res = known.slice(0, 12).map(x => ({ id: x.id, label: esc(E.mv(x.id).f), sub: esc(x.how) + (x.banned ? ' · banned' : '') }));
      if (q && res.length < 6) {
        for (const m of D.moves) {
          if (res.length >= 10) break;
          if (match(m) && !known.some(k => k.id === m.i)) res.push({ id: m.i, label: esc(m.f), sub: 'egg or event move?' + (s && E.isBanned(m.i, s.g) ? ' · banned' : '') });
        }
      }
      return res;
    };
  }

  // ---------------- editor sheet ----------------
  /** The moves a Pokemon starts with at a level, the way the game gives them (wild ones and trainers' without set moves):
   *  every learnset move up to its level in order, a move it already knows moving to the end, the last four kept. */
  function wildMoves(sid, lv) {
    const L = D.learn[sid]; if (!L) return [];
    const k = [];
    for (const [l, id] of L.l) if (l <= lv && E.mv(id)) { const at = k.indexOf(id); if (at >= 0) k.splice(at, 1); k.push(id); if (k.length > 4) k.shift(); }
    return k;
  }
  function openEditor(existing, prefill) {
    const m = existing ? JSON.parse(JSON.stringify(existing)) : { key: 'mon-' + uid(), s: null, lv: Math.max(5, capNow() - 3), nat: 0, ab: null, it: null, mv: [], box: party().length < 6 ? 'party' : 'box', nick: '', met: '' };
    if (!existing && prefill) {
      Object.assign(m, { s: prefill.s, lv: prefill.lv, met: prefill.met || '' });
      const sp = E.sp(prefill.s); m.ab = sp ? sp.a[0] : null; m.mv = wildMoves(prefill.s, prefill.lv);
    }
    const isNew = !existing;
    function draw() {
      const s = m.s ? E.sp(m.s) : null;
      const abil = s ? s.a.map((a, i) => a ? `<option value="${esc(a)}" ${m.ab === a ? 'selected' : ''}>${esc(a)}${i === 2 ? ' (hidden)' : ''}${E.hardcoreAbility(a, m.s) !== a ? ' → ' + esc(E.hardcoreAbility(a, m.s)) + ' in Hardcore' : ''}</option>` : '').join('') : '';
      const abInfo = m.ab ? E.abilityInfo(m.ab) : null;
      sheet.innerHTML = `<div class="inner">
        <div class="row"><h2 class="grow">${isNew ? 'Add a Pokémon' : 'Edit ' + esc(monName(existing))}</h2><button class="btn ghost" id="ed-cancel">Cancel</button></div>
        <div class="fields">
          <div class="field wide ac"><label for="ed-species">Species</label>
            <input id="ed-species" autocomplete="off" placeholder="Type a name, e.g. Charmander" value="${s ? esc(s.n) : ''}">
            <div class="ac-list" id="ed-species-list" hidden></div>
            ${s ? `<div class="row small">${typesHTML(s.t)}<span class="muted">Base ${s.s.join(' / ')}</span></div>` : ''}</div>
          <div class="field"><label for="ed-level">Level</label><input id="ed-level" type="number" min="1" max="100" inputmode="numeric" value="${m.lv}"></div>
          <div class="field"><label for="ed-nature">Nature</label><select id="ed-nature">${D.natures.map((n, i) => `<option value="${i}" ${m.nat === i ? 'selected' : ''}>${esc(natureText(i))}</option>`).join('')}</select></div>
          <div class="field"><label for="ed-ability">Ability</label><select id="ed-ability" ${s ? '' : 'disabled'}>${abil}</select></div>
          <div class="field ac"><label for="ed-item">Held item</label><input id="ed-item" autocomplete="off" placeholder="None" value="${esc(E.itemName(m.it) || '')}"><div class="ac-list" id="ed-item-list" hidden></div></div>
          ${abInfo && abInfo.d ? `<p class="note wide" style="margin:0">${esc(m.ab)}: ${esc(abInfo.d)}${abInfo.x ? ' (Radical Red ability)' : ''}</p>` : ''}
          ${[0, 1, 2, 3].map(i => `<div class="field ac"><label for="ed-mv${i}">Move ${i + 1}</label><input id="ed-mv${i}" autocomplete="off" placeholder="${s ? 'Search its moves' : 'Pick a species first'}" value="${m.mv[i] ? esc(E.mv(m.mv[i]).f) : ''}" ${s ? '' : 'disabled'}><div class="ac-list" id="ed-mv${i}-list" hidden></div>${m.mv[i] && s && E.isBanned(m.mv[i], s.g) ? '<span class="tag ban">Hardcore bans this move</span>' : ''}</div>`).join('')}
          <div class="field wide row" style="gap:6px">${s ? '<button class="btn small" id="ed-default">Fill its level-up moves</button>' : ''}<span class="note">Wild Pokémon know the last four moves they learned by level.</span></div>
          <div class="field"><label for="ed-nick">Nickname (optional)</label><input id="ed-nick" value="${esc(m.nick || '')}" maxlength="20"></div>
          <div class="field"><label for="ed-met">Caught at (optional)</label><input id="ed-met" value="${esc(m.met || '')}" maxlength="40" placeholder="Route 3"></div>
          <div class="field"><label for="ed-box">Where</label><select id="ed-box"><option value="party" ${m.box === 'party' ? 'selected' : ''}>Party</option><option value="box" ${m.box === 'box' ? 'selected' : ''}>Box</option><option value="dead" ${m.box === 'dead' ? 'selected' : ''}>Fainted</option></select></div>
        </div>
        ${s ? upcomingHTML(m) : ''}
        <div class="row"><button class="btn primary" id="ed-save" ${s ? '' : 'disabled'}>${isNew ? 'Add to team' : 'Save changes'}</button>${!isNew ? '<button class="btn ghost" id="ed-delete">Delete…</button>' : ''}<span class="note" id="ed-msg"></span></div>
      </div>`;
      wire();
    }
    function upcomingHTML(mm) {
      const up = E.upcoming(mm.s, mm.lv);
      if (!up.length) return '';
      const s = E.sp(mm.s);
      return `<div class="card"><h3>Learns next</h3><div class="moves">${up.map(u => moveChip(u.id, 'Lv ' + u.lv + (E.isBanned(u.id, s.g) ? ' · banned' : ''))).join('')}</div></div>`;
    }
    function readBasics() {
      const lv = parseInt($('#ed-level').value, 10); if (lv >= 1 && lv <= 100) m.lv = lv;
      m.nat = parseInt($('#ed-nature').value, 10) || 0;
      const ab = $('#ed-ability'); if (ab && !ab.disabled) m.ab = ab.value;
      m.nick = $('#ed-nick').value.trim(); m.met = $('#ed-met').value.trim(); m.box = $('#ed-box').value;
      if (!$('#ed-item').value.trim()) m.it = null;
    }
    function defaultMoves() { return wildMoves(m.s, m.lv); }
    function wire() {
      $('#ed-cancel').onclick = close;
      attachSearch($('#ed-species'), $('#ed-species-list'), speciesSource, it => {
        readBasics();
        const changed = m.s !== it.id; m.s = it.id;
        const s = E.sp(m.s);
        if (changed) { m.ab = s.a[0]; m.mv = defaultMoves(); }
        draw(); $('#ed-level').focus();
      });
      attachSearch($('#ed-item'), $('#ed-item-list'), itemSource, it => { readBasics(); m.it = it.id; draw(); });
      [0, 1, 2, 3].forEach(i => {
        const inp = $('#ed-mv' + i); if (!inp || inp.disabled) return;
        attachSearch(inp, $('#ed-mv' + i + '-list'), moveSource(m.s, m.lv), it => { readBasics(); m.mv[i] = it.id; m.mv = m.mv.filter(Boolean); draw(); });
        inp.addEventListener('change', () => { if (!inp.value.trim()) { readBasics(); m.mv.splice(i, 1); draw(); } });
      });
      $('#ed-level').addEventListener('change', () => { readBasics(); draw(); });
      $('#ed-ability') && $('#ed-ability').addEventListener('change', () => { readBasics(); draw(); });
      const df = $('#ed-default'); if (df) df.onclick = () => { readBasics(); m.mv = defaultMoves(); draw(); };
      const del = $('#ed-delete');
      if (del) del.onclick = () => {
        del.textContent = 'Confirm delete'; del.classList.add('primary');
        del.onclick = async () => { S.roster = S.roster.filter(x => x.key !== m.key); close(); render(); await store.deleteMon(m.key); };
      };
      const save = $('#ed-save');
      if (save) save.onclick = async () => {
        readBasics();
        if (!m.s) { $('#ed-msg').textContent = 'Pick a species first.'; return; }
        if (m.box === 'party' && (!existing || existing.box !== 'party') && party().length >= 6) m.box = 'box';
        if (S.example) { S.example = false; S.roster = []; }
        const idx = S.roster.findIndex(x => x.key === m.key);
        // stats typed for another species or nature no longer say anything about its IVs
        if (existing && existing.s !== m.s && (m.statsAt || m.ivGuess) && familyOf(existing.s) !== familyOf(m.s)) { m.statsAt = null; m.iv = null; m.ev = null; m.ivGuess = false; }
        const fell = m.box === 'dead' && (!existing || existing.box !== 'dead');
        if (fell && !m.died) m.died = { at: Date.now(), before: D.bosses[nextBoss()].n };
        if (idx >= 0) S.roster[idx] = m; else { m.ord = Date.now(); S.roster.push(m); }
        close();
        if (prefill && prefill.onSave) prefill.onSave(m);
        render();
        if (fell) funeral([m]);
        await store.saveMon(m);
      };
    }
    function close() { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; }
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    draw();
    if (isNew) setTimeout(() => $('#ed-species') && $('#ed-species').focus(), 50);
  }

