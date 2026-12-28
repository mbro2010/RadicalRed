/* Nuzlocke Coach UI (11 of 14): routes: what to catch, TMs worth picking up, catches for a fight.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- ROUTES: first encounter per area ----------------
  const METHOD_LABEL = { land: 'Grass / cave', water: 'Surfing', rock: 'Rock Smash', fish: 'Fishing' };
  function gameTimeNow() { const h = new Date().getHours(); return h >= 4 && h < 17 ? 'day' : 'night'; }
  function areaSpecies(a) {
    const out = new Set();
    for (const part of a.parts) for (const t of Object.values(part.k)) for (const rows of Object.values(t)) for (const r of rows) out.add(r[0]);
    return [...out];
  }
  // (v118) Floors. A cave is several maps with a wild table each (Mt. Moon's 1F, B1F and B2F), and the game's sign only
  // ever says the area's name. The data names each map's floor (rrdata.json `f`, tools/build_app_data.js FLOORS), and the
  // game's map says which one you're on.
  /** The part of an area a map (group, number) is, or null. */
  function partAt(a, g, n) { return a && g != null ? a.parts.find(p => p.g === g && p.m === n) || null : null; }
  /** A part's name: its floor, else its place in the list. */
  function partName(a, p) { return p.f || `Part ${a.parts.indexOf(p) + 1} of ${a.parts.length}`; }
  /** The part of this area you're standing on now, by the game's map, when the area has more than one (else null). */
  function partHere(a) {
    if (!a || a.parts.length < 2 || typeof GL === 'undefined' || !GL.st || !GL.inArea || GL.area !== a.n) return null;
    return partAt(a, GL.st.g, GL.st.n);
  }
  /** One part's chance of each species for one of catchAdvice's ways of meeting them (its time of day and method): sid -> %. */
  function partChances(p, o) {
    const P = runProgress(), out = new Map();
    let total = 0;
    for (const [kind, t] of Object.entries(p.k)) {
      const rows = t.any || (o.time === 'any' ? null : t[o.time]) || t.day || t.night || [];
      for (const r of rows) if (methodOpen(kind, kind === 'fish' ? r[4] : null, P).label === o.label) { out.set(r[0], (out.get(r[0]) || 0) + r[3]); total += r[3]; }
    }
    for (const [sid, v] of out) out.set(sid, total ? v / total * 100 : 0);
    return out;
  }
  /** The ranked species of a way of meeting them, as you'd meet them on the part you're on: that part's own species
   *  first with its own chances, then the rest marked with the floors they're on (`away`). Unchanged off a known part. */
  function onThisFloor(a, o, here) {
    if (!here || !o || !o.ranked) return o && o.ranked ? o.ranked : [];
    const mine = partChances(here, o), at = a.parts.filter(p => p !== here).map(p => [p, partChances(p, o)]);
    const on = o.ranked.filter(r => mine.has(r.sid)).map(r => Object.assign({}, r, { pct: mine.get(r.sid) }));
    const off = o.ranked.filter(r => !mine.has(r.sid)).map(r => Object.assign({}, r, { away: at.filter(([, c]) => c.has(r.sid)).map(([p]) => partName(a, p)) }));
    return on.concat(off);
  }
  /** "You're on B1F (of 1F, B1F, B2F). Each floor has its own wild Pokémon: …": what the list under it shows (short: the
   *  panel's one line, its top line already naming the floor). */
  /** What an area's parts are called: floors (all named 1F, B1F...) or parts. */
  function partWord(a) { return a.parts.every(p => /^B?\d+F$/.test(p.f || '')) ? 'floor' : 'part'; }
  function floorLine(a, here, short) {
    const word = partWord(a);
    if (short) return `Each ${word} has its own Pokémon: these are ${esc(partName(a, here))}’s.`;   // the panel's one line
    const all = a.parts.length <= 5 ? ` (of ${a.parts.map(p => esc(partName(a, p))).join(', ')})` : '';
    return `You’re on <b>${esc(partName(a, here))}</b>${all}. Each ${word} has its own wild Pokémon: the chances are this ${word}’s, and the others say where they are.`;
  }
  /** (Dec 13, v61) Fossil Pokémon an area hands out as a choice (Vermilion City's shard trade: Omanyte, Kabuto, Lileep and
   *  the rest at Lv 25, from rrdata.json's gifts there). The player takes one as that area's encounter. [] where there's no choice. */
  const FOSSIL_NAMES = new Set(['Omanyte', 'Kabuto', 'Aerodactyl', 'Lileep', 'Anorith', 'Cranidos', 'Shieldon', 'Tirtouga', 'Archen', 'Tyrunt', 'Amaura', 'Dracozolt', 'Arctozolt', 'Dracovish', 'Arctovish']);
  function fossilGifts(a) {
    const fd = a && (D.finds || {})[a.n || a];
    if (!fd) return [];
    const out = [];
    for (const [k, sid, lv] of fd.g || []) if (k === 'g' && E.sp(sid) && FOSSIL_NAMES.has(E.sp(sid).n) && !out.some(x => x.sid === sid)) out.push({ sid, lv: lv || 5 });
    return out.length > 1 ? out : [];
  }
  function areaHasTime(a) { return a.parts.some(p => Object.values(p.k).some(t => t.day || t.night)); }
  function routeTrainers(a) { return D.bosses.filter(b => b.route && (b.areas || []).includes(a.n)); }
  /** The highest fixed level in a trainer's team (null when every level follows yours). */
  function trainerTopLv(b) { const lv = b.party.filter(m => m.lv != null).map(m => m.lv); return lv.length ? Math.max(...lv) : null; }
  /** Trainers here you'd fight at this level cap: the rest (a gym you come back to, the sea routes) wait for later. */
  function trainersNow(a, cap) { return routeTrainers(a).filter(b => { const t = trainerTopLv(b); return t == null || t <= cap + 4; }); }
  function areaCard(a, need, pin) {
    const e = (S.run.enc || {})[a.n];
    const owned = ownedFamilies();
    let status = a.fo || !areaSpecies(a).length ? '' : '<span class="tag">not yet</span>';
    if (e && e.r === 'caught') status = `${icon(e.s)}<span class="verdict v-safe">${esc(E.sp(e.s) ? E.sp(e.s).n : 'caught')}</span>`;
    else if (e && e.r === 'failed') status = `${e.s ? icon(e.s) : ''}<span class="verdict v-lose">missed${e.s && E.sp(e.s) ? ': ' + esc(E.sp(e.s).n) : ''}</span>`;
    else if (e && e.r === 'skipped') status = '<span class="verdict v-ok">skipped</span>';
    const open = !!pin || S.openArea === a.n;
    let body = '';
    if (open) {
      const here = partHere(a);   // (v118) each floor by name, and the one you're on
      a.parts.forEach(part => {
        const label = a.parts.length > 1 ? `<div class="lbl">${esc(partName(a, part))}${part === here ? ' · <b>you’re here</b>' : ''}</div>` : '';
        let inner = '';
        for (const [kind, t] of Object.entries(part.k)) {
          const rows = mergedRows(t);
          if (!rows.length) continue;
          inner += `<div class="lbl">${METHOD_LABEL[kind] || kind}</div><div class="enc">${encRowsMerged(rows, owned, a.n)}</div>`;
        }
        if (inner) body += label + inner;
      });
      const tr = routeTrainers(a);
      if (tr.length) body += `<div class="lbl">Trainers here (${tr.length})</div><div class="enc">${tr.map(b => `<div class="enc-row" style="grid-template-columns:1fr auto">
          <div><div class="nm">${esc(b.cls)} ${esc(b.n)}${b.dbl ? ' <span class="tag">double</span>' : ''}</div>
          <div class="team-icons">${b.party.map(m => `<span class="t">${icon(m.s) || esc(E.sp(m.s).n)}<span>${m.lv != null ? 'Lv ' + m.lv : 'top' + (m.rel ? (m.rel > 0 ? '+' : '−') + Math.abs(m.rel) : '')}</span></span>`).join('')}</div></div>
          <button class="btn small" data-plan="${b.i}">Plan</button></div>`).join('')}</div>`;
      const fd = (D.finds || {})[a.n];
      if (fd) {
        const seen = new Set();
        const gifts = fd.g.filter(([k, sid, lv]) => { const key = k + (E.sp(sid) || {}).n + lv; if (seen.has(key) || !E.sp(sid)) return false; seen.add(key); return true; });
        const KIND = { g: 'gift', s: 'one-time encounter', e: 'egg' };
        const fosIds = new Set(fossilGifts(a).map(x => x.sid));   // (v61) taking one of these is your encounter here
        if (gifts.length) body += `<div class="lbl">Gifts and one-time encounters</div><div class="enc">${gifts.map(([k, sid, lv]) => `<div class="enc-row">${icon(sid)}<div><div class="nm">${esc(E.sp(sid).n)} ${typesHTML(E.sp(sid).t)}</div><div class="meta">${FLOW && a.n === FLOW.PRIZES.area && lv === FLOW.PRIZES.lv && FLOW.PRIZES.mons.includes(sid) ? `Game Corner, $${FLOW.PRIZES.cost.toLocaleString('en-US')}` : KIND[k] || k}${lv ? ' · Lv ' + lv : ''}</div></div>
            ${fosIds.has(sid) && !e ? `<button class="btn small" data-gift="${sid}" data-lv="${lv || 5}" data-area="${esc(a.n)}" data-fossil="1">Took it</button>` : `<button class="btn small" data-gift="${sid}" data-lv="${lv || 5}" data-area="${esc(a.n)}">Add</button>`}</div>`).join('')}</div>`;
        const owned = new Set(tmsHave());
        const tmsHere = [...new Set(fd.i.map(([id]) => tmOfItem(id)).concat((fd.sh || []).flat().map(id => tmOfItem(id))).filter(t => t != null))];
        const notable = [...new Set(fd.i.filter(([id]) => tmOfItem(id) == null && NOTABLE_ITEM.test(E.itemName(id) || '')).map(([id]) => E.itemName(id)))];
        const rest = fd.i.filter(([id]) => tmOfItem(id) == null && !NOTABLE_ITEM.test(E.itemName(id) || ''));
        if (tmsHere.length || notable.length || rest.length) body += `<div class="lbl">Items here</div><div class="chips">${tmsHere.map(t => `<button class="chipbtn" data-tmown="${t}" aria-pressed="${owned.has(t)}" title="Tap when you have it">${tmName(t)} ${esc(E.mv(D.tms[t]) ? E.mv(D.tms[t]).f : '')}</button>`).join('')}${notable.map(n => `<span class="tag">${esc(n)}</span>`).join(' ')}</div>
          ${tmsHere.length && party().length ? `<div class="small tm-wants" data-tmwants="${esc(tmsHere.join(','))}">${tmWantsLine(tmsHere)}</div>` : ''}
          ${rest.length ? `<details><summary class="small muted">${rest.length} other item${rest.length > 1 ? 's' : ''}</summary><div class="small muted">${[...new Set(rest.map(([id]) => E.itemName(id)))].map(esc).join(', ')}</div></details>` : ''}
          ${tmsHere.length ? '<div class="note">Tap a TM once you have it: it goes into your TM case and move advice starts using it.</div>' : ''}`;
        const shopTMs = [...new Set(fd.sh.flat().map(id => tmOfItem(id)).filter(t => t != null))];
        const shopNotable = [...new Set(fd.sh.flat().filter(id => tmOfItem(id) == null && NOTABLE_ITEM.test(E.itemName(id) || '')).map(id => E.itemName(id)))];
        if (fd.sh.length) body += `<div class="lbl">Shops and exchanges (${fd.sh.length})</div><div class="small">${shopTMs.length ? `TMs: ${shopTMs.map(t => `${tmName(t)} ${esc(E.mv(D.tms[t]) ? E.mv(D.tms[t]).f : '')}`).join(', ')}. ` : ''}${shopNotable.length ? `Held items and stones: ${shopNotable.slice(0, 18).map(esc).join(', ')}${shopNotable.length > 18 ? '…' : ''}.` : ''}${!shopTMs.length && !shopNotable.length ? 'Basic supplies.' : ''}</div>`;
      }
      const pks = S.run.care ? (D.care || []).filter(pk => pk.area === a.n && !pk.after) : [];
      if (pks.length) body += `<div class="lbl">Care package here (SO2Toxic)</div><div class="small">${pks.map(pk => pk.items.map(([id, q]) => esc(E.itemName(id)) + (q !== 10 ? ' ×' + q : '')).join(', ')).join('; ')}</div>`;
      body += `<div class="row"><button class="btn small" data-best="${esc(a.n)}">Why? Compare the species</button>${e ? `<button class="btn small ghost" data-undo="${esc(a.n)}">Undo this encounter</button>` : `<button class="btn small ghost" data-skip="${esc(a.n)}">No encounter here</button>`}</div>
        <div id="best-${encodeURIComponent(a.n)}"></div>`;
    }
    const advise = !e && !a.fo && areaSpecies(a).length && (S.screen === 'run' || open);
    return `<details class="card area ${e ? 'done' : ''}" data-area="${esc(a.n)}" ${pin ? 'data-pin="1"' : ''} ${open ? 'open' : ''}><summary><span class="nm">${esc(a.n)}</span><span class="st">${status}</span>
      <span class="note">${a.fo || !areaSpecies(a).length ? 'no wild Pokémon · gifts and items' : `${areaSpecies(a).length} species`}${routeTrainers(a).length ? ' · ' + routeTrainers(a).length + (routeTrainers(a).length === 1 ? ' trainer' : ' trainers') : ''}${need ? ' · ' + esc(need) : ''}</span>
      ${advise ? catchLineHTML(a) : ''}</summary><div class="body">${body}</div></details>`;
  }
  function renderRoutes() {
    const enc = S.run.enc || {};
    const order = FLOW ? FLOW.steps.filter(s => s.kind === 'areas').flatMap(s => s.areas) : D.areas.map(a => a.n);
    const areas = order.map(n => D.areas.find(a => a.n === n)).filter(Boolean);
    const wild = areas.filter(a => !a.fo && areaSpecies(a).length);
    const doneN = wild.filter(a => enc[a.n]).length, caught = Object.values(enc).filter(e => e && e.r === 'caught').length;
    const list = S.routeFilter === 'todo' ? areas.filter(a => (!enc[a.n] && !a.fo && areaSpecies(a).length) || a.n === S.openArea) : areas;
    main.innerHTML = `<section class="section">
      <div class="card"><div class="row"><h2 class="grow">All areas</h2><span class="pill">${doneN}/${wild.length} done · ${caught} caught</span></div>
        <p class="small" style="margin:0">Nuzlocke rule: only the first Pokémon you meet in each area counts. Open an area, then tap <b>Caught</b> on what you got (it goes into your party with its level and the moves a wild one knows) or <b>✕</b> if it fainted or fled. Encounter tables, levels and odds are read from the ROM, including the separate day and night tables.</p>
        <div class="row small"><span class="seg" role="group" aria-label="Show"><button data-filter="todo" aria-pressed="${S.routeFilter === 'todo'}">Still to do</button><button data-filter="all" aria-pressed="${S.routeFilter !== 'todo'}">All areas, items and gifts</button></span>
          <label class="row" style="gap:6px;flex-wrap:nowrap"><input type="checkbox" id="dupes" ${S.run.dupes !== false ? 'checked' : ''}> <span>Dupes clause: mark species you already have</span></label></div></div>
      ${list.map(a => areaCard(a, FLOW ? FLOW.needOf(a.n) : '')).join('') || '<div class="empty">Every area is done. Switch to “All areas” to review them.</div>'}
    </section>`;
    wireRoutes();
  }
  function setEnc(area, val) {
    if (S.example) { S.example = false; S.roster = []; }
    S.run.enc = Object.assign({}, S.run.enc || {});
    if (val) S.run.enc[area] = val; else delete S.run.enc[area];
    store.saveRun();
  }
  function wireRoutes() {
    fillCatch();
    main.querySelectorAll('details.area').forEach(d => d.addEventListener('toggle', () => {
      if (d.dataset.pin) return;   // an area's own page keeps it open
      if (d.open && S.openArea !== d.dataset.area) { S.openArea = d.dataset.area; render(); const el = main.querySelector(`details.area[data-area="${CSS.escape(S.openArea)}"]`); if (el) el.scrollIntoView({ block: 'nearest' }); }
      else if (!d.open && S.openArea === d.dataset.area) S.openArea = null;
    }));
    main.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { S.routeFilter = b.dataset.filter; render(); });

    const du = $('#dupes'); if (du) du.onchange = () => { S.run.dupes = du.checked; store.saveRun(); render(); };
    main.querySelectorAll('[data-got]').forEach(b => b.onclick = () => {
      const sid = +b.dataset.got, area = b.dataset.area;
      openEditor(null, { s: sid, lv: +b.dataset.lv, met: area, onSave: m => { setEnc(area, { s: sid, r: 'caught', key: m.key }); celebrateCatch(m.s, m.box); } });
    });
    main.querySelectorAll('[data-fail]').forEach(b => b.onclick = () => { setEnc(b.dataset.area, { s: +b.dataset.fail, r: 'failed', at: Date.now() }); render(); });
    main.querySelectorAll('[data-skip]').forEach(b => b.onclick = () => { setEnc(b.dataset.skip, { r: 'skipped', at: Date.now() }); render(); });
    main.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { setEnc(b.dataset.undo, null); render(); });
    main.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => { S.planBoss = +b.dataset.plan; go('fight'); });
    main.querySelectorAll('[data-best]').forEach(b => b.onclick = () => compareSpecies(D.areas.find(a => a.n === b.dataset.best)));
    main.querySelectorAll('[data-gift]').forEach(b => b.onclick = () => b.dataset.fossil
      ? openEditor(null, { s: +b.dataset.gift, lv: +b.dataset.lv, met: b.dataset.area, onSave: m => { setEnc(b.dataset.area, { s: +b.dataset.gift, r: 'caught', key: m.key }); celebrateCatch(m.s, m.box); } })
      : openEditor(null, { s: +b.dataset.gift, lv: +b.dataset.lv, met: `${b.dataset.area} (gift)`, onSave: m => { if (!(S.run.enc || {})[b.dataset.area]) setEnc(b.dataset.area, { s: +b.dataset.gift, r: 'caught', key: m.key }); celebrateCatch(m.s, 'gift'); } }));
    main.querySelectorAll('[data-tmown]').forEach(b => b.onclick = () => {
      const t = +b.dataset.tmown, on = !tmsHave().includes(t);
      setTM(t, on); b.setAttribute('aria-pressed', on);
      store.saveRun();
    });
  }
  /** Encounter planner: which species here would help most in the big fights ahead (v77: more of them; was the next two). */
  // ---------------- what to catch: team-aware, by encounter method, and whether to wait for a rod or Surf ----------------
  const VSV = { safe: 3, ok: 2, risky: 1, lose: 0 };
  /** How well your living Pokemon answer each Pokemon in a boss fight (the best of your party and box, at the fight's cap). */
  const ANSWERS = new Map();
  function teamAnswers(bi, skip) {
    const b = D.bosses[bi];
    const key = JSON.stringify([bi, skip || '', alive().map(m => [m.key, m.s, m.lv, m.nat, m.ab, m.it || 0, m.mv])]);
    if (ANSWERS.has(key)) return ANSWERS.get(key);
    const team = E.bossTeam(bi, b.cap);
    const mine = alive().filter(m => m.key !== skip).map(m => ({ m, spec: specOf(fightForm(m, b.cap)) }));
    const out = team.map(foe => {
      let best = 0, who = null;
      for (const x of mine) { const mu = E.matchup(Object.assign({}, x.spec, { entry: true }), Object.assign({}, foe, { entry: true })); const v = VSV[mu.verdict] - mu.risk; if (v > best) { best = v; who = x.m; } }
      return { foe, best, who };
    });
    if (ANSWERS.size > 240) ANSWERS.clear();
    ANSWERS.set(key, out);
    return out;
  }
  /** Your team against the next big fights: the Pokemon you have no safe answer to, and attack types most of your party is weak to. */
  function teamGaps(majors) {
    const gaps = [];
    for (const bi of majors) for (const a of teamAnswers(bi)) if (a.best < VSV.ok - 0.05) gaps.push({ bi, s: a.foe.s });
    const p = (party().length ? party() : alive()).map(m => E.sp(fightForm(m, D.bosses[majors[0]].cap).s)).filter(Boolean);
    const types = new Map();
    for (const bi of majors) for (const foe of E.bossTeam(bi, D.bosses[bi].cap)) for (const id of foe.mv) { const mv = E.mv(id); if (mv && mv.k !== 'X' && mv.p > 1) types.set(mv.t, true); }
    const weak = [...types.keys()].map(t => ({ t, n: p.filter(sp => E.typeEff(t, sp.t) >= 2).length })).filter(x => p.length && x.n >= Math.max(2, Math.ceil(p.length / 2))).sort((x, y) => y.n - x.n).slice(0, 3);
    return { gaps, weak, size: p.length };
  }
  /** How a species would add to your team in a boss fight, at its cap and evolved by then: the matchups it would win or save
   *  that your team doesn't already cover (and its plain total, for ties). */
  const CANDS = new Map();
  function candidateValue(sid, bi) {
    const b = D.bosses[bi];
    const key = sid + '|' + bi + '|' + tmsByFight(bi).join(',');
    let f = CANDS.get(key);
    if (!f) {
      const as = evolvedBy(sid, b.cap), sp = E.sp(as);
      const spec = { key: 'cand', s: as, lv: b.cap, nat: 0, ab: E.hardcoreAbility(sp.a[0], as), it: null, mv: [] };
      f = Object.assign({ as }, ADV.fightScore(spec, bi, tmsByFight(bi)));
      if (CANDS.size > 8000) CANDS.clear();
      CANDS.set(key, f);
    }
    const ans = teamAnswers(bi);
    let gain = 0; const fills = [];
    f.per.forEach((x, k) => { const v = VSV[x.verdict] - x.risk, have = ans[k] ? ans[k].best : 0; if (v > have + 0.05) { gain += v - have; if (have < VSV.ok - 0.05 && v >= VSV.ok - 0.05) fills.push(x.foe); } });
    return { as: f.as, gain, total: f.score, fills };
  }
  /** When each way of meeting Pokemon opens: grass now; a rod once you've reached where it's handed out; Surf after the Soul Badge. */
  function methodOpen(kind, rod, P) {
    if (kind === 'land') return { now: true, label: 'Grass / cave', at: P.current };
    if (kind === 'rock') return { now: true, label: 'Rock Smash', at: P.current };
    if (kind === 'fish') {
      const where = ((D.rods || {})[rod] || [])[0];
      const k = where ? P.steps.findIndex(st => st.step.kind === 'areas' && st.step.areas.includes(where)) : -1;
      const now = k < 0 || k <= P.current || !!(S.run.enc || {})[where];
      return { now, label: rod, where, at: k < 0 ? P.current : k, why: where ? `the ${rod} (${where})` : `the ${rod}`, when: where ? `from ${where}` : '' };
    }
    // water: Surf, usable outside battle after the Soul Badge
    const soul = D.bosses.findIndex(b => b.ms === 'Soul Badge');
    const k = P.steps.findIndex(st => st.step.kind === 'fight' && st.step.g.members.includes(soul));
    return { now: S.run.beaten.some(i => D.bosses[i].ms === 'Soul Badge'), label: 'Surfing', at: k < 0 ? P.current : k + 1, why: 'Surf (after the Soul Badge)', when: 'after the Soul Badge' };
  }
  /** The big fights after a point on the run path: (v77) every one left, up to RUN_FIGHTS (was: the next two). Player's ask
   *  (Dec 14): picks should fit "my team and box pokemon for the entire run not just Bugsy and Misty". */
  const RUN_FIGHTS = 40;
  function majorsFrom(stepIndex, n) {
    const beaten = new Set(S.run.beaten), skipped = new Set(S.run.skipped || []);
    const st = FLOW.steps.slice(Math.max(stepIndex, runProgress().current)).find(s => s.kind === 'fight' && !s.g.members.some(i => beaten.has(i)) && !skipped.has(s.g.first));
    return ADV.upcomingMajor(st ? st.g.first : nextBoss(), n || RUN_FIGHTS);
  }
  /** Both time tables of a method merged: one row per species, with its chance by day and by night. */
  function mergedRows(t) {
    if (t.any) return t.any.map(([sid, lo, hi, pct, rod]) => ({ sid, lo, hi, rod, day: pct, night: pct, any: true }));
    const out = new Map();
    for (const time of ['day', 'night']) for (const [sid, lo, hi, pct, rod] of (t[time] || [])) {
      const k = sid + '|' + (rod || '');
      const r = out.get(k) || { sid, lo, hi, rod, day: 0, night: 0 };
      r.lo = Math.min(r.lo, lo); r.hi = Math.max(r.hi, hi); r[time] += pct;
      out.set(k, r);
    }
    return [...out.values()].sort((x, y) => (y.day + y.night) - (x.day + x.night));
  }
  function encRowsMerged(rows, owned, area) {
    return rows.map(r => {
      const sp = E.sp(r.sid); if (!sp) return '';
      const dupe = S.run.dupes !== false && owned.has(familyOf(r.sid));
      const when = r.any || r.day === r.night ? `${r.day}%` : !r.night ? `${r.day}% by day only` : !r.day ? `${r.night}% at night only` : `${r.day}% day · ${r.night}% night`;
      return `<div class="enc-row ${dupe ? 'dupe' : ''}">${icon(r.sid)}<div><div class="nm">${esc(sp.n)} ${typesHTML(sp.t)}${dupe ? '<span class="tag">dupe</span>' : ''}</div>
        <div class="meta">Lv ${r.lo === r.hi ? r.lo : r.lo + '–' + r.hi} · ${when}${r.rod ? ' · ' + esc(r.rod) : ''}${dupe ? '' : prepTagHTML(r.sid)}</div></div>
        <div class="row" style="gap:4px;flex-wrap:nowrap"><button class="btn small" data-got="${r.sid}" data-lv="${r.hi}" data-area="${esc(area)}">Caught</button><button class="btn small ghost" data-fail="${r.sid}" data-area="${esc(area)}" aria-label="Didn't catch ${esc(sp.n)}">✕</button></div></div>`;
    }).join('');
  }
  /** What to do on a route: the best time of day, catch now or come back with a rod or Surf, and who to hope for. Every
   *  way of meeting Pokemon here is judged by what its species would add to your team and box in every big fight left (v78; was two)
   *  (for one you'll only have later, the two big fights after that). */
  function catchAdvice(a) {
    const P = runProgress(), owned = ownedFamilies();
    /** (v77) A species you could get, across those fights: what it adds that your team and box don't (gain, and where:
     *  helps, most first), its plain total, the foes only it answers, and what it is by the last of them. */
    function runValue(sid, majors) {
      let gain = 0, sum = 0, as = sid; const fills = [], helps = [];
      for (const bi of majors) {
        const v = candidateValue(sid, bi); gain += v.gain; sum += v.total; as = v.as;
        fills.push(...v.fills.map(n => `${n} (${D.bosses[bi].n})`));
        if (v.gain > 0.05) helps.push({ bi, gain: v.gain });
      }
      helps.sort((x, y) => y.gain - x.gain);
      return { gain, sum, as, fills, helps };
    }
    // (Dec 13, v61) a fossil you pick is the encounter here: rank them the same way, best for every big fight left
    const fos = fossilGifts(a);
    if (fos.length) {
      const majors = majorsFrom(P.current);
      const ranked = fos.map(({ sid, lv }) => {
        const { gain, sum, as, fills, helps } = runValue(sid, majors);
        const dupe = S.run.dupes !== false && owned.has(familyOf(sid));
        return { sid, as, lv, pct: 100, fossil: true, gain: dupe ? 0 : gain, sum, fills, helps, dupe };
      }).sort((x, y) => (x.dupe - y.dupe) || (y.gain - x.gain) || (y.sum - x.sum));
      const o = { time: 'any', label: 'Fossil trade', fossil: true, open: { now: true, label: 'Fossil trade', at: P.current }, majors, ranked, expect: ranked.length ? ranked[0].gain : 0 };
      return { opts: [o], pick: o, wait: null, time: 'any', timed: false, body: 0, far: 0, fossil: true };
    }
    const times = areaHasTime(a) ? ['day', 'night'] : ['any'];
    const opts = [];
    for (const time of times) {
      const groups = new Map();
      for (const part of a.parts) for (const [kind, t] of Object.entries(part.k)) {
        const rows = t.any || (time === 'any' ? null : t[time]) || t.day || t.night || [];
        for (const r of rows) {
          const open = methodOpen(kind, kind === 'fish' ? r[4] : null, P);
          const g = groups.get(open.label) || { open, rows: new Map() };
          g.rows.set(r[0], (g.rows.get(r[0]) || 0) + r[3]);
          groups.set(open.label, g);
        }
      }
      for (const [label, g] of groups) {
        // (v78) wild catches look at every big fight left too (v77: the next eight; before, two). The player chose this, knowing a
        // new route takes a few seconds longer to score the first time.
        const majors = majorsFrom(g.open.now ? P.current : g.open.at);
        const total = [...g.rows.values()].reduce((x, y) => x + y, 0) || 1;
        const ranked = [...g.rows.entries()].map(([sid, pct]) => {
          const { gain, sum, as, fills, helps } = runValue(sid, majors);
          const dupe = S.run.dupes !== false && owned.has(familyOf(sid));
          return { sid, as, pct: pct / total * 100, gain: dupe ? 0 : gain, sum, fills, helps, dupe };
        }).sort((x, y) => (x.dupe - y.dupe) || (y.gain - x.gain) || (y.sum - x.sum));
        opts.push({ time, label, open: g.open, majors, ranked, expect: ranked.reduce((s, r) => s + r.pct / 100 * r.gain, 0) });
      }
    }
    const byExpect = (x, y) => y.expect - x.expect;
    const now = opts.filter(o => o.open.now).sort(byExpect), later = opts.filter(o => !o.open.now).sort(byExpect);
    const bestNow = now[0] || null, bestLater = later[0] || null;
    let time = 'any', timeClear = false, timeWhy = '';
    if (times.length > 1 && bestNow) {
      const at = t => Math.max(0, ...now.filter(o => o.time === t).map(o => o.expect));
      const d = at('day'), n = at('night');
      if (Math.abs(d - n) > Math.max(0.3, 0.1 * Math.max(d, n))) { time = d > n ? 'day' : 'night'; timeClear = true; }
      else {
        // (v71) no big difference: still name the better time. Tie-breaks: what the catch adds to your team, then how
        // strong the pool is against the next bosses, then fewer dupes.
        const best = t => now.filter(o => o.time === t).sort(byExpect)[0];
        // and last, the best Pokémon that only this time has (or has more of)
        const pctOf = (x, sid) => { const r = x && x.ranked.find(r => r.sid === sid); return r ? r.pct : 0; };
        const score = (o, other) => !o ? [0, 0, 0, 0] : [o.expect, o.ranked.reduce((s, r) => s + (r.dupe ? 0 : r.pct / 100 * r.sum), 0),
          o.ranked.reduce((s, r) => s + (r.dupe ? 0 : r.pct), 0), Math.max(0, ...o.ranked.filter(r => !r.dupe && r.pct > pctOf(other, r.sid) + 0.5).map(r => r.sum))];
        const sd = score(best('day'), best('night')), sn = score(best('night'), best('day'));
        const k = [0, 1, 2, 3].find(i => Math.abs(sd[i] - sn[i]) > (i === 2 ? 2 : Math.max(0.01, 0.02 * Math.max(Math.abs(sd[i]), Math.abs(sn[i])))));
        if (k != null) time = sd[k] > sn[k] ? 'day' : 'night';
      }
      if (time !== 'any') timeWhy = timeReason(now.filter(o => o.time === time).sort(byExpect)[0], now.filter(o => o.time !== time).sort(byExpect)[0], time);
      // (v118) its chances are the whole area's: a cave's floor shows its own beside it
      if (timeWhy && a.parts.length > 1 && /%/.test(timeWhy)) timeWhy += ` over all its ${partWord(a)}s`;
    }
    const pick = bestNow ? (time === 'any' ? bestNow : now.find(o => o.time === time) || bestNow) : null;
    // Waiting means fighting the next bosses without this Pokémon. With a small team a body now is worth a lot, and the
    // further away the rod or Surf is, the better the later catch has to be. Only a much better one, with a team of 4+.
    const n = alive().length;
    // (v77) gains now add up over every fight left, not two: the worth of a body now and of the wait scale with them
    const per = Math.max(1, ((pick || bestLater || {}).majors || []).length / 2);
    const body = (n <= 2 ? 3 : n <= 3 ? 2 : n <= 5 ? 1 : 0.4) * per;
    const chOf = k => ((FLOW.steps[Math.min(k, FLOW.steps.length - 1)] || {}).ch || 0);
    const far = bestLater ? Math.max(0, chOf(bestLater.open.at) - chOf(P.current)) : 0;
    const wait = bestLater && (!pick || (n >= 4 && bestLater.expect > (pick.expect + body) * 1.5 + 0.5 * far * per)) ? bestLater : null;
    return { opts, pick, wait, time, timed: times.length > 1, timeClear, timeWhy, body, far };
  }
  /** (v71) Why one time of day beats the other, in a few words: the best catch it makes likelier ("Oddish: 30% at night,
   *  0% by day"), or fewer dupes, or a stronger pool. */
  function timeReason(o, other, time) {
    if (!o) return '';
    const pctIn = (x, sid) => { const r = x && x.ranked.find(r => r.sid === sid); return r ? r.pct : 0; };
    const other_ = time === 'day' ? 'at night' : 'by day', here = time === 'day' ? 'by day' : 'at night';
    const good = o.ranked.filter(r => !r.dupe && r.pct - pctIn(other, r.sid) >= 5).sort((x, y) => (y.gain - x.gain) || (y.sum - x.sum))[0];
    if (good) return `${E.sp(good.sid).n} is likelier (${Math.round(good.pct)}% ${here}, ${Math.round(pctIn(other, good.sid))}% ${other_})`;
    const dup = x => x ? x.ranked.reduce((s, r) => s + (r.dupe ? r.pct : 0), 0) : 0;
    if (dup(other) - dup(o) >= 5) return `fewer dupes (${Math.round(dup(o))}% ${here}, ${Math.round(dup(other))}% ${other_})`;
    const t = o.ranked.filter(r => !r.dupe && r.pct > pctIn(other, r.sid) + 0.5).sort((p, q) => q.sum - p.sum)[0];
    if (t) return `its best Pokémon for the next bosses, ${E.sp(t.sid).n}, is ${Math.round(t.pct)}% ${here}${pctIn(other, t.sid) ? ` and ${Math.round(pctIn(other, t.sid))}% ${other_}` : ` and not there ${other_}`}`;
    return `the Pokémon ${here} do a little better against ${o.majors.map(i => D.bosses[i].n).join(' and ') || 'the next bosses'}`;
  }
  const TIME_TEXT = { day: 'Go by day (4 AM–5 PM on your phone’s clock)', night: 'Go at night (5 PM–4 AM on your phone’s clock)', any: 'Any time of day' };
  /** (v71) Why that time of day, as a sentence after the verdict. Every route with day and night Pokémon names one. */
  const timeWhyText = C => C.time === 'any' ? (C.timed ? ' Day and night are as good as each other here.' : ' The same Pokémon show up day and night here.')
    : C.timeWhy ? ` ${C.time === 'day' ? 'Day' : 'Night'} is better here: ${esc(C.timeWhy)}${C.timeClear ? '' : ', though only a little'}.` : '';
  /** The verdict for a route, in one or two sentences. */
  function catchLine(C) {
    if (C.fossil) return fossilLine(C);
    const hope = o => o.ranked.filter(r => r.gain > 0.05).slice(0, 2).map(r => `${E.sp(r.sid).n} (${Math.round(r.pct)}%)`);
    if (C.wait) {
      const h = hope(C.wait);
      return `<b>Skip for now:</b> come back ${C.wait.label === 'Surfing' ? 'with Surf, after the Soul Badge' : `with the ${esc(C.wait.label)}${C.wait.open.where ? ` (from ${esc(C.wait.open.where)})` : ''}`}${h.length ? `, hoping for ${esc(h.join(' or '))}` : ''}.`;
    }
    if (!C.pick) return 'Nothing to meet here yet.';
    const h = hope(C.pick);
    const better = C.opts.filter(o => !o.open.now).sort((x, y) => y.expect - x.expect)[0];
    const small = better && better.expect > C.pick.expect * 1.3 + 0.4 * Math.max(1, C.pick.majors.length / 2) && alive().length < 4 ? ` Better ones come ${better.label === 'Surfing' ? 'with Surf' : `with the ${esc(better.label)}`}, but your team is small: take one now.` : '';
    const how = C.pick.label === 'Grass / cave' ? '' : C.pick.label === 'Surfing' ? ' by surfing' : ` with the ${esc(C.pick.label)}`;
    if (!h.length) return `<b>${TIME_TEXT[C.time]}: catch now${how}.</b>${timeWhyText(C)} Nothing here covers a gap in your team, but a backup is better than nothing.${small}`;
    return `<b>${TIME_TEXT[C.time]}: catch now${how}.</b>${timeWhyText(C)} Hoping for ${esc(h.join(' or '))}.${small}`;
  }
  /** (Dec 13, v61) The fossil to take, and why, in a sentence or two (v77: across the whole run). */
  function fossilWhy(r) {
    const u = [...new Set(r.fills.map(x => x.replace(/ \(.*\)$/, '')))];
    const most = [...new Set((r.helps || []).map(h => D.bosses[h.bi].n))].slice(0, 3);
    if (r.gain > 0.05) return `it adds the most that your team and box don’t have${most.length ? `, above all against ${esc(listAnd3(most))}` : u.length ? `: it answers ${esc(u.length > 3 ? u.slice(0, 3).join(', ') + ` and ${u.length - 3} more` : listAnd3(u))}, which they can’t handle safely` : ''}`;
    return 'your team and box already cover what any of them would add, and it is the strongest of them on its own';
  }
  /** (v77) Whether a species' types are new for your team and box. */
  function newTypesText(sid) {
    if (typeof teamTypes !== 'function') return '';
    const tt = teamTypes({ key: '\u0000cand' }, 0), ts = (E.sp(sid) || {}).t || [];
    const fresh = ts.filter(t => !tt.has(t)), had = ts.filter(t => tt.has(t));
    const bits = [];
    if (fresh.length) bits.push(`${fresh.join('/')} is new for your team and box`);
    if (had.length) bits.push(had.map(t => `${t} like ${listAnd3([...new Set(tt.get(t))].slice(0, 2))}`).join('; '));
    return bits.length ? ` Type: ${esc(bits.join('. '))}.` : '';
  }
  function fossilLine(C) {
    const o = C.pick, rows = o.ranked.filter(r => !r.dupe);
    if (!rows.length) return '<b>Fossil trade: every fossil here is a dupe.</b> The dupes clause lets you skip them.';
    const best = rows[0], next = rows[1];
    const fights = o.majors.length > 2 ? `the ${o.majors.length} big fights left` : esc(runFightsText(o.majors));
    const evo = best.as !== best.sid ? ` It becomes ${esc(E.sp(best.as).n)} along the way.` : '';
    return `<b>Take ${esc(E.sp(best.sid).n)} from the fossil trade: it’s your encounter here.</b> Across ${fights}, ${fossilWhy(best)}.${newTypesText(best.as)}${evo}${next ? ` Next best: ${esc(E.sp(next.sid).n)}${next.gain > 0.05 ? ` (+${next.gain.toFixed(1)}, against +${best.gain.toFixed(1)})` : ''}.` : ''}`;
  }
  /** (v77) "the 35 big fights left (Bugsy through Clair)" */
  const runFightsText = (majors, next) => !majors.length ? 'the fights ahead' : majors.length <= 2 ? majors.map(i => D.bosses[i].n).join(' and ')
    : `the ${next ? 'next ' : ''}${majors.length} big fights${next ? '' : ' left'} (${D.bosses[majors[0]].n} through ${D.bosses[majors[majors.length - 1]].n})`;
  const listAnd3 = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const CATCH = new Map();
  function catchKey(a) { return a.n + '|' + JSON.stringify([modeNow(), alive().map(m => [m.s, m.lv, m.mv]), S.run.beaten, Object.keys(S.run.enc || {}), tmsHave().length, S.run.dupes !== false]); }
  function catchFor(a) { const k = catchKey(a); if (!CATCH.has(k)) { if (CATCH.size > 200) CATCH.clear(); CATCH.set(k, catchAdvice(a)); } return CATCH.get(k); }
  /** Fill in the verdicts on the page, one route at a time, so it stays responsive. */
  // ---------------- TMs worth picking up: the ones your party's best moves use ----------------
  let WANTS = { key: '', map: null, busy: false };
  const wantsKey = () => JSON.stringify([modeNow(), nextBoss(), party().map(m => [m.s, m.lv, m.mv, m.nat, m.ab, !!m.noEvo]), S.run.tutors]);
  /** For each of your party: the TMs in its best four for the next big fights and later in the run (any TM, had or not).
   *  Map(TM index -> [{ key, name, boss }]). */
  // (v124) worked out in the background worker (adviceJob 'wants'), never on the page: it took seconds on a phone, and
  // it ran the first time you walked into a town or route with something to pick up after your team had changed
  function tmWants(then) {
    const key = wantsKey();
    if (WANTS.key === key && WANTS.map) { if (then) then(WANTS.map); return Promise.resolve(WANTS.map); }
    if (WANTS.job && WANTS.job.key === key) return WANTS.job.p.then(m => { if (then) then(m); return m; });
    const mons = party(), all = D.tms.map((_, i) => i), from = nextBoss();
    const p = adviceJob('wants', { specs: mons.map(m => specOf(m)), from, all }).then(rows => {
      const out = new Map();
      for (const [tm, who] of rows || []) out.set(tm, who.map(([i, boss]) => ({ key: mons[i].key, name: monShort(mons[i]), boss: (D.bosses[boss] || {}).n || '' })));
      return out;
    }, () => new Map()).then(out => {
      if (WANTS.job && WANTS.job.p === p) WANTS = { key, map: out, busy: false, job: null };
      if (then) then(out);
      return out;
    });
    WANTS.job = { key, p }; WANTS.busy = true;
    return p;
  }
  /** "Worth picking up: TM77 Thunder Punch (Gyarados for Misty)", or a placeholder filled in after the page shows. */
  function tmWantsLine(list) {
    if (WANTS.key !== wantsKey() || !WANTS.map) { setTimeout(fillWants, 30); return '<span class="muted">Checking which of these TMs your team would use…</span>'; }
    const have = new Set(tmsHave());
    const rows = list.filter(t => WANTS.map.has(t)).map(t => `<b>${tmName(t)} ${esc((E.mv(D.tms[t]) || {}).f || '')}</b>${have.has(t) ? ' (you have it)' : ''}: ${WANTS.map.get(t).slice(0, 3).map(w => `${esc(w.name)} for ${esc(w.boss)}`).join(', ')}`);
    return rows.length ? `Worth picking up: ${rows.join('; ')}.` : '<span class="muted">None of these TMs would make your party\'s best moves for the fights ahead.</span>';
  }
  /** (Dec 14, v67) Player's ask: say what to grab when you walk into a new area (a TM on the S.S. Anne got missed). What's here to
   *  pick up or be given (TMs first, the ones your party would use at the front, then held items and stones), and the
   *  shop's TMs your party would use. TMs your save showed in your case and items in your bag are left out.
   *  { line: plain text, n } or null when there's nothing worth saying. */
  let TIPWANT = '';
  function areaTips(name) {
    const fd = (D.finds || {})[name];
    if (!fd) return null;
    const HOW = { f: 'on the ground', h: 'hidden', g: 'given' };
    const inCase = new Set(S.run.tms || []), bag = new Set(S.run.bag || []);
    const fresh = WANTS.key === wantsKey() && WANTS.map;
    if (!fresh && party().length && TIPWANT !== wantsKey() && !WANTS.busy) {
      // work out once which TMs your party would use, then show the card again
      TIPWANT = wantsKey();
      tmWants(() => { if (typeof paintSoon === 'function') paintSoon(true); });
    }
    const wants = fresh ? WANTS.map : new Map();
    const tms = new Map(), items = new Map();
    for (const [id, , how] of fd.i || []) {
      const t = tmOfItem(id);
      if (t != null) { if (!inCase.has(t) && !tms.has(t)) tms.set(t, HOW[how] || ''); continue; }
      const n = E.itemName(id) || '';
      if (NOTABLE_ITEM.test(n) && !bag.has(id) && !items.has(n)) items.set(n, HOW[how] || '');
    }
    const shop = [...new Set((fd.sh || []).flat().map(id => tmOfItem(id)).filter(t => t != null && wants.has(t) && !inCase.has(t) && !tms.has(t)))];
    const tmTxt = t => `${tmName(t)} ${(E.mv(D.tms[t]) || {}).f || ''}`.trim();
    const order = [...tms.keys()].sort((a, b) => (wants.has(b) ? 1 : 0) - (wants.has(a) ? 1 : 0));
    const parts = order.map(t => `${tmTxt(t)}${tms.get(t) ? ' (' + tms.get(t) + ')' : ''}${wants.has(t) ? ` for ${wants.get(t)[0].name}` : ''}`)
      .concat([...items].map(([n, how]) => `${n}${how ? ' (' + how + ')' : ''}`))
      .concat(shop.map(t => `${tmTxt(t)} (sold here) for ${wants.get(t)[0].name}`));
    if (!parts.length) return null;
    const shown = parts.slice(0, 4);
    return { line: `Grab here: ${shown.join(', ')}${parts.length > shown.length ? ` and ${parts.length - shown.length} more (Routes)` : ''}`, n: parts.length };
  }
  function fillWants() {
    if (!main.querySelector('[data-tmwants]')) return;   // (v124) a job already running for the same team is shared (tmWants)
    tmWants(() => main.querySelectorAll('[data-tmwants]').forEach(el => { el.innerHTML = tmWantsLine(el.dataset.tmwants.split(',').map(Number)); }));
  }
  function fillCatch() {
    const el = main.querySelector('[data-adv][data-pending="1"]');
    if (!el) return;
    setTimeout(() => {
      if (!el.isConnected) { fillCatch(); return; }
      const a = D.areas.find(x => x.n === el.dataset.adv);
      const html = a ? catchLine(catchFor(a)) + prepLine(a) : '';
      main.querySelectorAll(`[data-adv="${CSS.escape(el.dataset.adv)}"]`).forEach(x => { x.innerHTML = html; x.dataset.pending = '0'; });
      fillCatch();
    }, 20);
  }
  function catchLineHTML(a) {
    const k = catchKey(a);
    return CATCH.has(k) ? `<span class="adv" data-adv="${esc(a.n)}" data-pending="0">${catchLine(CATCH.get(k))}${prepLine(a)}</span>` : `<span class="adv" data-adv="${esc(a.n)}" data-pending="1"><span class="muted">Working out what to hope for here…</span></span>`;
  }
  /** The details behind a verdict: each way of meeting Pokemon here, by time of day, best species first. */
  function compareSpecies(a) {
    const box = document.getElementById('best-' + encodeURIComponent(a.n)); if (!box) return;
    box.innerHTML = '<div class="note">Comparing every species here…</div>';
    setTimeout(() => {
      if (!box.isConnected) return;
      const C = catchFor(a);
      if (!C.opts.length) { box.innerHTML = '<p class="small" style="margin:0">No wild Pokémon here.</p>'; return; }
      const covers = r => { const u = [...new Set(r.fills.map(x => x.replace(/ \(.*\)$/, '')))]; return u.length > 2 ? `${u.slice(0, 2).join(', ')} and ${u.length - 2} more` : u.join(' and '); };
      const fmt = r => `<div class="slot catch-row">${icon(r.sid)}<div class="who"><span class="cr-n"><b>${esc(E.sp(r.sid).n)}</b>${r.as !== r.sid ? `<span class="small muted"> → ${esc(E.sp(r.as).n)}</span>` : ''}${r.dupe ? ' <span class="tag">dupe</span>' : ''}</span>
        <span class="small muted">${Math.round(r.pct)}% · ${r.fills.length ? 'answers ' + esc(covers(r)) : r.gain > 0.05 ? 'adds to what you have' : 'nothing your team and box lack'}</span></div><span class="num">${r.gain > 0.05 ? '+' + r.gain.toFixed(1) : '—'}</span></div>`;
      const when = o => (o.time === 'any' ? '' : o.time === 'day' ? ' · day' : ' · night');
      box.innerHTML = `<div class="card catch-card" style="box-shadow:none;border-width:2px">
        ${C.opts.slice().sort((x, y) => (y.open.now - x.open.now) || (y.expect - x.expect)).map(o => `<details class="more" ${o === C.pick || o === C.wait ? 'open' : ''}><summary>${esc(o.label)}${when(o)}${o.open.now ? '' : ` · later${o.open.when ? ', ' + esc(o.open.when) : ''}`} · expected +${o.expect.toFixed(1)}</summary>
          <div class="section" style="margin-top:6px">${o.ranked.slice(0, 4).map(fmt).join('')}<div class="small muted">Judged across ${esc(runFightsText(o.majors))}, with your team and box.</div></div></details>`).join('')}
        <p class="note" style="margin:0">The number is what a species adds to your team and box across the rest of the run: matchups against those bosses' exact teams that it wins or saves and your Pokémon don't, at the level cap, evolved by level-up where it would be by then. “Expected” weighs each species by how often it appears.</p></div>`;
    }, 30);
  }
  /** Your team's gaps for the catch step: what the next big fights have that you can't answer yet. */
  function gapsHTML() {
    if (!alive().length) return '';
    const majors = ADV.upcomingMajor(nextBoss(), 2);
    if (!majors.length) return '';
    const G = teamGaps(majors);
    const byBoss = majors.map(bi => ({ bi, list: G.gaps.filter(g => g.bi === bi) })).filter(x => x.list.length);
    return `<div class="gaps"><div class="lbl">Your team vs ${majors.map(i => esc(D.bosses[i].n)).join(' and ')}: no safe answer yet to</div>
      ${byBoss.length ? byBoss.map(x => { const n = E.bossTeam(x.bi, D.bosses[x.bi].cap).length; return `<div class="gap-row"><b class="small">${esc(D.bosses[x.bi].n)}</b><span class="gap-icons">${x.list.map(g => `<span title="${esc(E.sp(g.s).n)}" role="img" aria-label="${esc(E.sp(g.s).n)}">${icon(g.s)}</span>`).join('')}</span><span class="small muted">${x.list.length === n ? `all ${n}` : `${x.list.length} of ${n}`}${x.list.length <= 2 ? ': ' + x.list.map(g => esc(E.sp(g.s).n)).join(', ') : ''}</span></div>`; }).join('') : '<div class="small">nobody: you have a safe answer to every Pokémon in both fights.</div>'}
      ${G.weak.length ? `<div class="small">Weak spots: ${G.weak.map(w => `${typeChip(w.t)} ${w.n} of ${G.size} weak`).join(', ')}.</div>` : ''}
      <div class="note">Each route below says what to hope for there, judged against this.</div></div>`;
  }

  // ---------------- what to catch for a fight: everything you can get before it, ranked against its team ----------------
  const PREPV = new Map();   // fight, difficulty, your TMs and the items in reach -> { vals: Map(sid -> ADV.prepValue), running, wait }
  const MEET_LABEL = { land: 'grass', rock: 'Rock Smash', water: 'surfing' };
  const PF_WORD = { safe: 'beats it safely', ok: 'beats it', risky: 'risky', lose: 'loses' };
  /** The step on the run path a fight is on (-1: not on it). */
  function stepOfFight(bi) { const g = FLOW.groupOf(bi); return g ? FLOW.steps.findIndex(s => s.kind === 'fight' && s.g === g) : -1; }
  /** Everything you can still get before a fight (flow.js sourcesBefore) and the scores worked out so far. */
  function prepState(bi) {
    const k = stepOfFight(bi);
    if (k < 0) return null;
    const src = FLOW.sourcesBefore(k, S.run);
    const jk = [modeNow(), bi, tmsByFight(bi).join(','), [...src.items].sort((a, b) => a - b).join(',')].join('|');
    let job = PREPV.get(jk);
    if (!job) { job = { vals: new Map(), running: false, wait: [] }; PREPV.set(jk, job); if (PREPV.size > 8) PREPV.delete(PREPV.keys().next().value); }
    return { bi, src, job, todo: [...src.species.keys()].filter(sid => !job.vals.has(sid)) };
  }
  /** Score what's left a slice at a time (a couple of hundred species: the page stays responsive), then call done. */
  function prepFill(bi, done) {
    const P = prepState(bi); if (!P) return;
    if (!P.todo.length) { if (done) done(); return; }
    if (done) P.job.wait.push(done);
    if (P.job.running) return;
    P.job.running = true;
    const total = P.src.species.size, opts = { items: P.src.items, tms: tmsByFight(bi) };
    const slice = () => {
      const t = performance.now();
      while (P.todo.length && performance.now() - t < 35) {
        const sid = P.todo.shift();
        let v = null;
        try { v = ADV.prepValue(sid, bi, opts); } catch (e) { v = null; }
        P.job.vals.set(sid, v);
      }
      document.querySelectorAll(`[data-prep-progress="${bi}"]`).forEach(el => { el.textContent = `Scoring ${total - P.todo.length} of ${total} Pokémon…`; });
      if (P.todo.length) { setTimeout(slice, 0); return; }
      P.job.running = false;
      P.job.wait.splice(0).forEach(f => { try { f(); } catch (e) { /* the page moved on */ } });
    };
    setTimeout(slice, 0);
  }
  /** The ranking: what each would add to your team in this fight (matchups it wins or saves that your Pokémon don't; with
   *  no team yet, all of them), dupes last. null while it's still being worked out. */
  function prepRows(bi) {
    const P = prepState(bi); if (!P || P.todo.length) return null;
    const ans = alive().length ? teamAnswers(bi) : [];
    const owned = ownedFamilies();
    const rows = [];
    for (const [sid, where] of P.src.species) {
      const v = P.job.vals.get(sid); if (!v) continue;
      let gain = 0; const fills = [];
      v.per.forEach((x, k) => { const have = ans[k] ? ans[k].best : 0; if (x.v > have + 0.05) { gain += x.v - have; if (have < VSV.ok - 0.05 && x.v >= VSV.ok - 0.05) fills.push(x.foe); } });
      const dupe = S.run.dupes !== false && owned.has(familyOf(sid));
      rows.push({ sid, v, where, gain: dupe ? 0 : gain, fills, dupe });
    }
    rows.sort((a, b) => (a.dupe - b.dupe) || (b.gain - a.gain) || (b.v.score - a.v.score));
    return { rows, src: P.src };
  }
  function trainerLabel(id) { const b = D.bosses.find(x => x.id === id); return b ? `${b.cls} ${b.n}${b.loc ? ' (' + b.loc[0] + ')' : ''}` : 'an optional fight'; }
  /** Where to get one: the area, how and how often, and what opens the area if it's off the path. */
  function prepWhere(x) {
    const via = x.via === true ? ', open early' : x.via != null ? `, once you beat ${trainerLabel(x.via)}` : '';
    if (x.how === 'prize') return `${x.area} Game Corner, $${x.cost.toLocaleString('en-US')}${via}`;
    if (x.how === 'gift' || x.how === 'egg') return `${x.area} ${x.how}${via}`;
    return `${x.area} · ${MEET_LABEL[x.how] || x.how} ${x.pct}%${via}`;
  }
  const aAn = n => (/^[AEIOU]/.test(n) ? 'an ' : 'a ') + n;
  function prepRowHTML(r, src, team) {
    const v = r.v, sp = E.sp(r.sid), to = E.sp(v.as);
    const itemAt = v.item ? ((D.itemWhere || {})[v.item] || []).find(([n]) => src.areas.has(n)) : null;
    const evo = v.as !== r.sid ? ` → ${to.n}${v.item ? ` with ${aAn(E.itemName(v.item))}${itemAt ? ' (' + itemAt[0] + ')' : ''}` : ''}` : '';
    const ab = v.abilities.length > 1 && Math.abs(v.abilities[0].score - v.abilities[1].score) > 1.5 ? v.abilities.slice().sort((a, b) => b.score - a.score)[0].ab : null;
    const where = r.where.slice().sort((a, b) => (b.pct - a.pct) || ((a.via != null) - (b.via != null))).slice(0, 3).map(prepWhere).join('; ');
    const foes = v.per.map((x, k) => `<span class="pf v-${x.verdict}" title="${esc(x.foe)}: ${PF_WORD[x.verdict]}" role="img" aria-label="${esc(x.foe)}: ${PF_WORD[x.verdict]}">${icon(team[k] ? team[k].s : 0) || esc(x.foe)}</span>`).join('');
    return `<div class="slot catch-row prep-row">${icon(r.sid)}<div class="who"><span class="cr-n"><b>${esc(sp.n)}</b>${evo ? `<span class="small muted">${esc(evo)}</span>` : ''}${r.dupe ? ' <span class="tag">dupe</span>' : ''}</span>
      <span class="small muted">${esc(where)}</span>
      <span class="prep-foes">${foes}</span>${ab ? `<span class="small">Much better with ${esc(ab)} (you get one of its two abilities at random).</span>` : ''}</div>
      <span class="num">${r.gain > 0.05 ? '+' + r.gain.toFixed(1) : '—'}</span></div>`;
  }
  /** Which team the list is for: in a fight with versions, the one you picked here, else the one you'll face. */
  function prepVersion(bi) {
    const g = FLOW.groupOf(bi);
    if (!g || g.members.length < 2) return bi;
    const pick = (S.prepVer || {})[g.first];
    return pick != null && g.members.includes(pick) ? pick : fightOf(g);
  }
  function prepBodyHTML(bi) {
    const b = D.bosses[bi], g = FLOW.groupOf(bi), R = prepRows(bi);
    const team = E.bossTeam(bi, b.cap);
    const vers = g && g.members.length > 1 ? `<div class="chips" role="group" aria-label="Which team">${g.members.map(i => `<button class="chipbtn" data-prepver="${i}" data-g="${g.first}" aria-pressed="${i === bi}">${esc(variantLabel(g, i))} (${E.bossTeam(i, D.bosses[i].cap).length})</button>`).join('')}</div>` : '';
    const wx = b.wx ? { Rain: ', in the rain', Sun: ', in harsh sun', Sand: ', in the sandstorm' }[b.wx] || '' : '';
    const intro = `<p class="small" style="margin:0">Everything you can still get before ${esc(b.n)} (wild Pokémon on the routes before ${esc(b.n)} and those you can reach early, gifts and eggs), ranked by what each would add to ${alive().length ? 'your team' : 'a team'} here: one on one against each of ${esc(b.n)}’s Pokémon at the level cap (Lv ${b.cap})${wx}, evolved as far as it gets by then, with its own level-up moves${tmsByFight(bi).length ? ' and the TMs you can get now' : ''}.</p>`;
    if (!R) return vers + intro + `<p class="note" data-prep-progress="${bi}" style="margin:0">Scoring every Pokémon you can get…</p>`;
    const shown = S.prepAll ? R.rows : R.rows.slice(0, 12);
    const tagOn = S.run.prep === (g ? g.first : bi);
    return vers + catchPlayedHTML(bi) + intro + `<div class="prep-legend small muted"><span class="pf v-safe">safe</span><span class="pf v-ok">wins</span><span class="pf v-risky">risky</span><span class="pf v-lose">loses</span> against each of their Pokémon, in order: ${team.map(t => esc(E.sp(t.s).n)).join(', ')}</div>
      <div class="section" style="gap:6px">${shown.map(r => prepRowHTML(r, R.src, team)).join('') || '<div class="small">Nothing left to catch before this fight.</div>'}</div>
      <div class="row">${R.rows.length > 12 ? `<button class="btn small" id="prep-all">${S.prepAll ? 'Show the top 12' : `Show all ${R.rows.length}`}</button>` : ''}${S.example ? '' : `<button class="btn small${tagOn ? ' primary' : ''}" data-preptag="${g ? g.first : bi}" aria-pressed="${tagOn}">${tagOn ? `Marked on the routes ✓` : 'Mark these on the routes'}</button>`}</div>
      <p class="note" style="margin:0">The number is what it adds: matchups against this team it wins or saves that ${alive().length ? 'your Pokémon don’t' : 'nothing else covers yet'}. Neutral nature; both of its regular abilities are played and averaged, since you get one at random; a stone or other item counts when you can find it before the fight.${tagOn ? ' Each route’s card now says which of these it has.' : ''}</p>`;
  }
  /** The card on a fight's page and on Plan any fight. Scoring starts when you open it. */
  function prepHTML(bi, open) {
    if (!FLOW || stepOfFight(bi) < 0) return '';
    const v = prepVersion(bi), b = D.bosses[v];
    return `<details class="more card prep-card" id="prep-card" data-prep="${v}" ${open ? 'open' : ''}><summary>What to catch for ${esc(b.n)}</summary><div class="prep-body">${open ? prepBodyHTML(v) : ''}</div></details>`;
  }
  /** Fill the card (once its scores are in) and wire its buttons. */
  function wirePrep() {
    const card = $('#prep-card'); if (!card) return;
    const fill = () => {
      if (!card.isConnected || !card.open) return;
      const bi = +card.dataset.prep, body = card.querySelector('.prep-body');
      body.innerHTML = prepBodyHTML(bi);
      body.querySelectorAll('[data-prepver]').forEach(btn => btn.onclick = () => { S.prepVer = Object.assign({}, S.prepVer, { [btn.dataset.g]: +btn.dataset.prepver }); card.dataset.prep = btn.dataset.prepver; fill(); });
      const all = body.querySelector('#prep-all'); if (all) all.onclick = () => { S.prepAll = !S.prepAll; fill(); };
      const tag = body.querySelector('[data-preptag]');
      if (tag) tag.onclick = () => { const g = +tag.dataset.preptag; S.run.prep = S.run.prep === g ? null : g; store.saveRun(); fill(); flash(S.run.prep != null ? `Each route now shows its best catches for ${D.bosses[g].n}.` : 'Route marks off.'); };
      const cr = body.querySelector('[data-catchrun]'); if (cr) cr.onclick = () => { catchRun(+cr.dataset.catchrun); fill(); };
      if (!prepRows(bi)) prepFill(bi, fill);
    };
    card.addEventListener('toggle', fill);
    if (card.open) fill();
  }
  // ---------------- (v132) the catches still open, played out in the fight ----------------
  // The list above ranks by one-on-one matchups, which says little about who turns a whole fight (checked against
  // battles: a rank correlation of 0.4 to 0.6, with two of the best catches given nothing). So once a fight has a plan,
  // each catch still open goes in for each of its six on the same battles (SIM.catchOdds).
  const CATCHES = new Map();   // key -> { state: 'running' | 'done' | 'none' | 'failed', frac, base, rows: [{ sid, win, out, w }] }
  const CATCH_MAX = 40;
  function catchPlan(bi) { const k = planKeyFor(bi), res = k ? planNowFor(k) : null; return res && res.odds && !res.doubles && Array.isArray(res.scored) && res.scored.length === 6 ? res : null; }
  function catchKey2(bi, res) { return JSON.stringify([modeNow(), bi, res.scored, [].concat(res.lead), Object.keys(S.run.enc || {}).sort(), S.run.beaten.length, tmsHave().length, alive().length]); }
  function catchJob(bi) { const res = catchPlan(bi); return res ? CATCHES.get(catchKey2(bi, res)) || null : null; }
  /** The way to get it that comes up most often. */
  const catchWay = list => list.slice().sort((a, b) => (b.pct - a.pct) || ((a.via != null) - (b.via != null)))[0];
  const CATCH_WAIT = new Set();
  function catchSoon(bi) { if (CATCH_WAIT.has(bi)) return; CATCH_WAIT.add(bi); setTimeout(() => { CATCH_WAIT.delete(bi); if (!S.planning && !GL.battle) catchRun(bi); }, 1500); }
  async function catchRun(bi) {
    const res = FLOW && !S.example ? catchPlan(bi) : null; if (!res || stepOfFight(bi) < 0) return;
    const key = catchKey2(bi, res); if (CATCHES.has(key)) return;
    const job = { state: 'running', frac: 0, base: null, rows: [] };
    CATCHES.set(key, job); if (CATCHES.size > 6) CATCHES.delete(CATCHES.keys().next().value);
    const paint = () => { if (typeof paintSoon === 'function') paintSoon(true); const c = $('#prep-card'); if (c && c.open && +c.dataset.prep === bi) c.dispatchEvent(new Event('toggle')); };
    try {
      await new Promise(done => prepFill(bi, done));
      const P = prepState(bi), b = D.bosses[bi], cap = fightCap(b), owned = ownedFamilies(), rule = bossRule(bi), rl = hasRelearner() !== false, tms = tmsByFight(bi);
      const list = [];
      for (const [sid, where] of P.src.species) {
        const v = P.job.vals.get(sid), w = catchWay(where);
        if (!v || !w || w.pct < 10 || (S.run.dupes !== false && owned.has(familyOf(sid)))) continue;
        list.push({ sid, v, w });
      }
      list.sort((x, y) => y.v.score - x.v.score);
      const cands = [], moves = {};
      for (const { sid, v } of list.slice(0, CATCH_MAX)) {
        // both of its abilities when they'd play differently (you get one at random)
        const two = v.abilities.length > 1 && Math.abs(v.abilities[0].score - v.abilities[1].score) > 1.5;
        const specs = v.abilities.slice(0, two ? 2 : 1).map((x, k) => specOf({ key: `c${sid}.${k}`, s: v.as, lv: cap, nat: 0, ab: x.ab, it: null, mv: wildMoves(v.as, cap), iv: [31, 31, 31, 31, 31, 31] }, { label: E.sp(v.as).n }))
          .filter(sp => !rule || !breaksRule(rule, sp));
        for (const sp of specs) moves[sp.key] = ADV.available(sp, cap, tms).filter(x => x.tm != null || x.tutor || sp.mv.includes(x.id) || (x.lv != null && rl));
        if (specs.length) cands.push({ id: sid, specs });
      }
      if (!cands.length) { job.state = 'none'; paint(); return; }
      const keep = S.planBoss; S.planBoss = bi; let team; try { team = planTeam(bi).map(t => Object.assign({}, t)); } finally { S.planBoss = keep; }
      const input = { six: res.scored, lead: Math.max(0, res.lineup.indexOf([].concat(res.lead)[0])), team, cands, pool: setupPool(), moves };
      const onProgress = f => { job.frac = f; document.querySelectorAll(`[data-catch-progress="${bi}"]`).forEach(el => { el.textContent = `Playing out what you can still catch… ${Math.round(100 * f)}%`; }); };
      const r = await inWorker({ kind: 'catches', input, opts: { mode: modeNow(), cleared: !!S.run.postgame } }, onProgress, () => SIM.catchOdds(ADV.readyCatches(input), { onProgress }));
      const by = new Map(list.map(x => [x.sid, x]));
      const nameOf = k => { const m = S.roster.find(x => x.key === k); return m ? planShort(m, res) : '?'; };
      job.base = r.base; job.tried = cands.length;
      job.rows = r.rows.map(x => ({ sid: x.id, as: by.get(x.id).v.as, w: by.get(x.id).w, win: x.win, clean: x.clean, out: nameOf(x.out) }));
      job.state = 'done';
      if (typeof runLog === 'function') runLog('catches', { f: b.n, win: Math.round(100 * r.base.win), best: job.rows.slice(0, 4).map(x => `${E.sp(x.sid).n} ${Math.round(100 * x.win)}% (${x.w.area})`) });
    } catch (e) { job.state = 'failed'; }
    paint();
  }
  /** What a catch is worth: what it adds to your chance to win, times how often you'd get it. */
  const catchWorth = (job, r) => (r.win - job.base.win) * Math.min(1, r.w.pct / 100);
  /** The catch to go for first in a fight, when one adds at least 5 points: { sid, name, where, win } or null. */
  function bestCatch(bi, free) {
    const job = catchJob(bi); if (!job || job.state !== 'done') return null;
    const r = job.rows.filter(x => x.win >= job.base.win + 0.05 && !(free && x.w.cost)).sort((a, b) => catchWorth(job, b) - catchWorth(job, a))[0];
    return r ? { sid: r.sid, name: E.sp(r.sid).n, where: prepWhere(r.w), win: r.win, cost: r.w.cost || 0 } : null;
  }
  function catchPlayedHTML(bi) {
    const b = D.bosses[bi], res = catchPlan(bi), job = res ? catchJob(bi) : null;
    if (b.dbl) return '';
    if (!res) return `<p class="small" style="margin:0">Plan ${esc(b.n)} first and the Coach can play these catches out in the whole fight, which says more than the matchups below.</p>`;
    if (!job) return `<div class="row"><button class="btn small primary" data-catchrun="${bi}">Play out the catches in the whole fight</button></div>`;
    if (job.state === 'running') return `<p class="note" data-catch-progress="${bi}" style="margin:0">Playing out what you can still catch… ${Math.round(100 * job.frac)}%</p>`;
    if (job.state !== 'done') return `<p class="small" style="margin:0">${job.state === 'none' ? 'Nothing new you can still catch before this fight.' : 'The catches couldn’t be played out.'}</p>`;
    const rows = job.rows.filter(x => x.win >= job.base.win + 0.05).sort((x, y) => catchWorth(job, y) - catchWorth(job, x));
    if (!rows.length) return `<p class="small" style="margin:0">Played out in the whole fight, nothing you can still catch helps much (your planned six wins ${Math.round(100 * job.base.win)}%).</p>`;
    return `<div class="small"><b>Played out in the whole fight</b> (your planned six wins ${Math.round(100 * job.base.win)}%):</div>
      ${rows.map(r => `<div class="slot catch-row">${icon(r.sid)}<div class="who"><span class="cr-n"><b>${esc(E.sp(r.sid).n)}</b>${r.as !== r.sid ? `<span class="small muted"> → ${esc(E.sp(r.as).n)}</span>` : ''}</span><span class="small muted">${esc(prepWhere(r.w))} · in for ${esc(r.out)}</span></div><span class="num" style="margin-left:auto">${Math.round(100 * r.win)}%</span></div>`).join('')}
      <p class="note" style="margin:0">Best first, counting how often you’d get it. Each area is one encounter: gifts count, and an egg counts where it hatches.</p>`;
  }
  // ---- Giovanni at Silph Co., before the encounters that could help are spent ----
  const EARLY_BOSS = 349;   // his trainer id there
  /** That fight, from when Celadon City opens until it's won; else null. */
  function earlyBoss() {
    if (!FLOW || S.example) return null;
    const b = D.bosses.find(x => x.id === EARLY_BOSS && !x.route); if (!b || S.run.beaten.includes(b.i)) return null;
    const t = FLOW.areaOpensAfter('Celadon City');
    return t === 'start' || S.run.beaten.some(i => D.bosses[i] && D.bosses[i].id === t) ? b : null;
  }
  /** For an area whose encounter is still open: what it could do against him. { text, plan: his index when there's no plan yet } or null. */
  function earlyCatch(name) {
    const b = earlyBoss(); if (!b || (S.run.enc || {})[name]) return null;
    const src = prepState(b.i); if (!src || !src.src.areas.has(name)) return null;
    const who = `${b.n} at Silph Co.`, res = catchPlan(b.i);
    if (!res) return { text: `Before you use this encounter: plan ${who} now, and the Coach shows which catch helps most.`, plan: b.i };
    if (!holdOff(res.odds.pWin)) return null;
    const job = catchJob(b.i);
    if (!job) { catchSoon(b.i); return { text: `Playing out what helps against ${who}…`, plan: null }; }
    if (job.state === 'running') return { text: `Playing out what helps against ${who}… ${Math.round(100 * job.frac)}%`, plan: null };
    if (job.state !== 'done') return null;
    const here = job.rows.filter(r => r.w.area === name && r.w.how !== 'egg' && r.win >= job.base.win + 0.05).sort((x, y) => catchWorth(job, y) - catchWorth(job, x)).slice(0, 2);
    if (here.length) return { text: `For ${who} (you win ${Math.round(100 * job.base.win)}% now): ${here.map(r => `${E.sp(r.sid).n} makes it ${Math.round(100 * r.win)}% (${r.w.cost ? 'Game Corner, $' + r.w.cost.toLocaleString('en-US') : `${MEET_LABEL[r.w.how] || r.w.how}${r.w.how === 'gift' ? '' : ` ${r.w.pct}%`}`})`).join('; ')}.`, plan: null };
    return { text: `Against ${who}, nothing here helps much.`, plan: null };
  }
  // ---- the fight you're getting ready for, marked on the routes ----
  /** The fight you asked the routes to mark (its version you'll face), unless it's behind you. */
  function prepTarget() {
    if (S.run.prep == null || !FLOW) return null;
    const g = FLOW.groupOf(S.run.prep);
    if (!g || g.members.some(i => S.run.beaten.includes(i))) return null;
    return prepVersion(g.first);
  }
  /** The top picks for that fight, by species: rank (1 = best), once its scores are in; else starts them and redraws. */
  function prepRanks() {
    const bi = prepTarget(); if (bi == null) return null;
    const R = prepRows(bi);
    if (!R) { prepFill(bi, () => { if (S.screen === 'run' || S.screen === 'areas') render(); }); return null; }
    const out = new Map();
    let k = 0;
    for (const r of R.rows) { if (r.dupe || r.gain <= 0.05) continue; if (++k > 12) break; out.set(r.sid, k); }
    return { bi, ranks: out };
  }
  function prepTagHTML(sid) {
    const P = prepRanks(); if (!P || !P.ranks.has(sid)) return '';
    return `<span class="tag prep" title="One of the best catches for ${esc(D.bosses[P.bi].n)}">#${P.ranks.get(sid)} for ${esc(D.bosses[P.bi].n)}</span>`;
  }
  /** One line on a route: which of the top picks for that fight live here. */
  function prepLine(a) {
    const P = prepRanks(); if (!P) return '';
    const here = areaSpecies(a).filter(sid => P.ranks.has(sid)).sort((x, y) => P.ranks.get(x) - P.ranks.get(y));
    if (!here.length) return '';
    return ` <span class="prep-line">For ${esc(D.bosses[P.bi].n)}: ${here.slice(0, 3).map(sid => `<b>${esc(E.sp(sid).n)}</b> (#${P.ranks.get(sid)})`).join(', ')}.</span>`;
  }

