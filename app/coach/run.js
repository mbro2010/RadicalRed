/* Nuzlocke Coach UI (12 of 14): your run, one screen at a time, and where to next.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- YOUR RUN: the whole run as one path, step by step ----------------
  // Start → starter → catch on the new routes → the next fight (get ready, plan, play it, log it) → new routes → …
  // Steps you've done fold into one line; the step to do now is open; chapters follow the level caps (flow.js).
  let lastNow = null;
  function starterEntry() { return TIERS && TIERS.starters && S.run.starter ? TIERS.starters.find(x => x.s === S.run.starter) || null : null; }
  /** Which team you'll face in a fight with versions: your pick, else your rival's from your starter. */
  function fightOf(g) { const st = starterEntry(); return FLOW.chosenFight(g, S.run, st ? st.rival : null); }
  function topLevel() { const p = party().length ? party() : alive(); return Math.max(1, ...p.map(m => m.lv)); }
  function runProgress() { return FLOW.progress(S.run, { starterKnown: S.roster.some(m => /starter/i.test(m.met || '')) }); }
  function scrollToNow() { const el = $('#now'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  function monShort(m) { return m.nick || (E.sp(m.s) || {}).n || '?'; }
  function partyStrip(cap) {
    return `<div class="party-strip">${party().map(m => `<button class="pmon" data-edit="${esc(m.key)}" aria-label="Edit ${esc(monName(m))}">${icon(m.s, 'hop')}<span class="nm">${esc(monShort(m))}</span><span class="lv${m.lv > cap ? ' over' : m.lv < cap ? ' under' : ''}">Lv ${m.lv}</span></button>`).join('')}</div>`;
  }

  let entering = false;
  // ---------------- the run, one screen at a time ----------------
  // Each step of the path becomes pages: the start, your starter, then each new area (and its trainers) on a page of
  // its own, then the fight (get ready, plan, battle, result). Back and Next walk them; your place is saved with the run.
  function runPages(P) {
    const pages = [];
    const cur = P.current < P.steps.length ? P.steps[P.current] : null;
    const curCh = cur ? cur.step.ch : -1;
    P.steps.forEach((st, k) => {
      const s = st.step;
      if ((k > P.current && s.ch !== curCh) || (s.post && !S.run.postgame && s.kind !== 'champion')) return;
      const base = { k, st, ch: s.ch };
      if (s.kind === 'areas') {
        for (const n of s.areas) {
          const a = D.areas.find(x => x.n === n); if (!a) continue;
          pages.push(Object.assign({ id: 'area:' + n, kind: 'area', area: a, label: n }, base));
          const cap = (FLOW.chapters[s.ch] || {}).cap || capNow();
          if (trainersNow(a, cap).length) pages.push(Object.assign({ id: 'trainers:' + n, kind: 'trainers', area: a, cap, label: 'Trainers: ' + n }, base));
        }
      } else if (s.kind === 'fight') pages.push(Object.assign({ id: s.id, kind: 'fight', label: D.bosses[fightOf(s.g)].n }, base));
      else pages.push(Object.assign({ id: s.id, kind: s.kind, label: s.kind === 'start' ? 'Start' : s.kind === 'starter' ? 'Starter' : 'Champion' }, base));
    });
    return { pages, cur };
  }
  const trainerState = b => ((S.run.tr || {})[b.id] || '');
  function pageDone(pg) {
    if (pg.kind === 'area') return !FLOW.isWild(pg.area.n) || !!(S.run.enc || {})[pg.area.n];
    if (pg.kind === 'trainers') return trainersNow(pg.area, pg.cap).every(b => trainerState(b));
    return pg.st.done || pg.st.passed;
  }
  /** Where you are: your saved place in the step you're on, else its first page still to do. */
  function herePage(pages, P) {
    const inStep = pages.filter(pg => pg.k === P.current);
    const at = inStep.find(pg => pg.id === S.run.at);
    if (at) return pages.indexOf(at);
    const todo = inStep.find(pg => !pageDone(pg)) || inStep[0];
    return todo ? pages.indexOf(todo) : pages.length - 1;
  }
  function renderRun() {
    if (!store.ready && !S.example) { main.innerHTML = '<div class="empty">Loading your run…</div>'; return; }
    const P = runProgress();
    const R = runPages(P), pages = R.pages;
    const here = herePage(pages, P);
    let vi = S.view ? pages.findIndex(pg => pg.id === S.view) : -1;
    if (vi < 0 || vi >= here) { vi = here; S.view = null; }
    const pg = pages[vi];
    entering = lastNow !== (pg && pg.id);
    const wiped = !S.example && S.roster.length > 0 && !alive().length;
    let html = '';
    if (S.example) html += `<div class="banner" style="display:grid;gap:8px"><span>This is the example team: nothing is saved and it isn't part of a run.</span><div><button class="btn small" id="ex-clear">Clear the example</button></div></div>`;
    html += runHeadHTML();
    if (wiped) html += wipeHTML();
    if (pg) {
      html += pagerHTML(pages, vi, here, P);
      html += `<section class="runpage${entering ? ' enter' : ''}" id="now" data-page="${esc(pg.id)}">${pageBodyHTML(pg, P)}</section>`;
      html += pageNavHTML(pages, vi, here, P);
    }
    html += `<details class="more overview" id="overview" ${S.overviewOpen ? 'open' : ''}><summary>The whole run, step by step</summary>${pathHTML(P, wiped, true)}</details>`;
    main.innerHTML = html;
    wireRun();
    wirePages(pages, vi, here, P);
    if (lastNow != null && pg && lastNow !== pg.id) setTimeout(() => keepInView($('#pager')), 60);
    lastNow = pg ? pg.id : null;
  }
  /** Chapter, where this page sits in it (a dot per page), and its name. */
  function pagerHTML(pages, vi, here, P) {
    const pg = pages[vi];
    const c = FLOW.chapters[pg.ch];
    const inCh = pages.filter(x => x.ch === pg.ch);
    const dots = inCh.map(x => {
      const i = pages.indexOf(x);
      const cls = i === vi ? 'on' : i === here ? 'here' : pageDone(x) || i < here ? 'done' : '';
      return `<button class="pdot ${cls}" data-goto="${esc(x.id)}" aria-label="${esc(x.label)}" ${i > here ? 'disabled' : ''}></button>`;
    }).join('');
    const n = inCh.indexOf(pg) + 1;
    return `<div class="pager" id="pager"><div class="row"><span class="ch-cap">Cap ${c ? c.cap : capNow()}</span><span class="grow small muted">${c ? esc(FLOW.chapterTitle(c)) : ''}</span><span class="small muted">${n} of ${inCh.length}</span></div>
      <div class="pdots">${dots}</div>${vi < here ? `<div class="row small"><span class="grow muted">Looking back: you're at <b>${esc(pages[here].label)}</b>.</span><button class="btn small" data-goto="${esc(pages[here].id)}">Back to where you are</button></div>` : ''}</div>`;
  }
  function pageBodyHTML(pg, P) {
    if (pg.kind === 'start') return startHTML();
    if (pg.kind === 'starter') return starterHTML();
    if (pg.kind === 'champion') return championHTML();
    if (pg.kind === 'area') return areaPageHTML(pg, P);
    if (pg.kind === 'trainers') return S.trainerBi != null && D.bosses[S.trainerBi] && (D.bosses[S.trainerBi].areas || []).includes(pg.area.n) ? trainerFightHTML(S.trainerBi, pg.area) : trainersPageHTML(pg);
    if (pg.st.done || pg.st.passed) return `<div class="card"><h2>${esc(pg.label)}</h2>${reviewHTML(pg.st)}</div>`;
    return fightHTML(pg.st, P);
  }
  /** Back and Next: Next on the page you're at moves you on (an area left without an encounter stays open for later). */
  function pageNavHTML(pages, vi, here, P) {
    const pg = pages[vi];
    const back = vi > 0 ? `<button class="btn" data-pnav="back" aria-label="Back to ${esc(pages[vi - 1].label)}">← Back</button>` : '<span></span>';
    // a fight moves on when you log it; the start and the starter when you've done them
    if (vi === here && (pg.kind === 'fight' || pg.kind === 'start' || pg.kind === 'starter' || pg.kind === 'champion')) return vi > 0 ? `<div class="pnav">${back}</div>` : '';
    if (S.trainerBi != null && pg.kind === 'trainers') return '';
    const next = pages[vi + 1];
    const nextLabel = vi < here ? (next ? next.label : '') : next ? next.label : (() => { const nf = P.steps.slice(P.current + 1).find(x => x.step.kind === 'fight'); return nf ? D.bosses[fightOf(nf.step.g)].n : 'the next step'; })();
    const why = vi === here && pg.kind === 'area' && FLOW.isWild(pg.area.n) && !(S.run.enc || {})[pg.area.n] ? '<span class="note">No encounter logged here: it stays open for later.</span>' : '';
    return `<div class="pnav">${back}<button class="btn primary" data-pnav="next">Next: ${esc(nextLabel)} →</button></div>${why}`;
  }
  function wirePages(pages, vi, here, P) {
    const pg = pages[vi];
    const go2 = id => { const i = pages.findIndex(x => x.id === id); if (i < 0) return; S.trainerBi = null; if (i >= here) { S.view = null; if (pages[i].k === P.current) S.run.at = id; } else S.view = id; render(); keepInView($('#pager')); };
    main.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => go2(b.dataset.goto));
    main.querySelectorAll('[data-pnav]').forEach(b => b.onclick = () => {
      if (b.dataset.pnav === 'back') { if (vi > 0) go2(pages[vi - 1].id); return; }
      if (vi < here) { go2(pages[vi + 1].id); return; }
      // moving on from where you are
      const next = pages[vi + 1];
      if (next && next.k === pg.k) { S.run.at = next.id; S.view = null; S.trainerBi = null; render(); keepInView($('#pager')); store.saveRun(); return; }
      if (pg.st.step.kind === 'areas') S.run.passed = [...new Set((S.run.passed || []).concat(pg.st.step.id))];
      S.run.at = null; S.view = null; S.trainerBi = null; S.extraArea = null; S.openArea = null;
      render(); keepInView($('#pager')); store.saveRun();
    });
    const ov = $('#overview'); if (ov) ov.addEventListener('toggle', () => { S.overviewOpen = ov.open; });
  }
  function areaPageHTML(pg, P) {
    const a = pg.area, s = pg.st.step;
    const wild = FLOW.isWild(a.n);
    const older = FLOW.stillOpen(S.run, s.k).filter(n => !s.areas.includes(n));
    const card = (n, pin) => areaCard(D.areas.find(x => x.n === n), FLOW.needOf(n), pin);
    const first = s.areas.find(n => FLOW.isWild(n)) === a.n;
    let h = `<p class="small muted" style="margin:0">${wild ? 'Only your first encounter here counts: tap <b>Caught</b> on what you got, or <b>✕</b> if it fainted or fled. Not here yet, or waiting for a rod or Surf? Tap Next: it stays open for later.' : 'No wild Pokémon here: just items, gifts and one-time encounters.'}</p>`;
    if (first && pg.k === P.current) h += whereNextHTML(pg.st, false);
    h += card(a.n, true);
    if (wild && !s.post) h += `<details class="more small"><summary>What your team still needs</summary>${gapsHTML()}</details>`;
    if (older.length && first) h += `<details class="more" id="older" ${S.olderOpen ? 'open' : ''}><summary>Still open from earlier (${older.length})</summary><div class="section" style="margin-top:8px">${older.map(n => card(n)).join('')}</div></details>`;
    if (first) h += earlyHTML(s, older) + sideNowHTML(s);
    if (first) h += otherAreaHTML(s, older);
    return h;
  }
  /** Areas the story order puts later that you can already reach (the ROM's maps say so), some behind an optional fight. */
  function earlyHTML(s, older) {
    const here = s.areas || [];
    const early = FLOW.openEarly(S.run, s.k).filter(x => !here.includes(x.area) && !older.includes(x.area));
    if (!early.length) return '';
    const chains = [...new Set(early.filter(x => x.chain.length).map(x => x.chain.join(',')))];
    const open = early.filter(x => !x.chain.length);
    let body = '';
    if (open.length) body += `<p class="small" style="margin:0">You can already walk there and meet wild Pokémon, though the story takes you later:</p>${open.map(x => areaCard(D.areas.find(a => a.n === x.area), FLOW.needOf(x.area))).join('')}`;
    for (const c of chains) {
      const ts = c.split(',').map(Number), list = early.filter(x => x.chain.join(',') === c).map(x => x.area);
      const who = ts.map(t => `<b>${esc(trainerName(t))}</b>`).join(', then ');
      body += `<p class="small" style="margin:8px 0 0">Win the optional fight${ts.length > 1 ? 's' : ''} with ${who} and these open: ${list.map(esc).join(', ')}.</p>${list.map(n => areaCard(D.areas.find(a => a.n === n), FLOW.needOf(n))).join('')}`;
    }
    return `<details class="more" id="early" ${S.earlyOpen ? 'open' : ''}><summary>Open early (${early.length}): you don't have to go in order</summary><div class="section" style="margin-top:8px">${body}</div></details>`;
  }
  /** "Rocket Grunt (Cerulean City)": a fight by its trainer id. */
  function trainerName(t) { const b = D.bosses.find(x => x.id === t); return b ? `${b.cls} ${b.n}${b.loc && b.loc.length ? ` (${b.loc[0]})` : ''}` : 'a fight'; }
  /** A gift the world data reaches: the Pokemon, and where the ROM's scripts hand it out. */
  function giftText(r) {
    if (r.k === 'puzzle') return TRIAL_NAMES[r.w] || 'a puzzle battle';
    const [sid, lv, kind] = r.w, sp = E.sp(sid);
    const fk = kind === 'egg' ? 'e' : 'g';
    let area = null;
    for (const [n, f] of Object.entries(D.finds || {})) if ((f.g || []).some(([k2, s2, l2]) => k2 === fk && s2 === sid && (fk === 'e' || l2 === lv))) { area = n; break; }
    return `${kind === 'egg' ? `${sp ? sp.n : '?'} egg` : `${sp ? sp.n : '?'}${lv ? ` Lv ${lv}` : ''}`}${area ? ` (${area})` : ''}`;
  }
  /** Gifts worth listing: Pokemon, and trials that aren't the same gift again. */
  function giftsShown(list) {
    const mons = list.filter(r => r.k === 'mon');
    return mons.concat(list.filter(r => r.k === 'puzzle' && !mons.some(m => m.m === r.m)));
  }
  function teamLevels(bi) {
    const t = E.bossTeam(bi, topLevel()).map(m => m.lv);
    const lo = Math.min(...t), hi = Math.max(...t);
    return `${t.length} Pokémon, Lv ${lo}${hi > lo ? '–' + hi : ''}`;
  }
  // ---------------- Where to next, by the odds: each way you could go, played out to the next big fight ----------------
  const ROUTE_RUNS = 120;
  let ROUTE = { key: '' };   // { key, state: 'building' | 'running' | 'done' | 'failed' | 'none', frac, text, meta, res, ctl }
  const pause = () => new Promise(r => setTimeout(r, 0));
  /** A simulated chance as a whole percent ("<1" and ">99" when it isn't quite 0 or 100). */
  const pc = p => { const x = 100 * p; return x <= 0 ? '0' : x >= 100 ? '100' : x < 1 ? '<1' : x > 99 ? '>99' : String(Math.round(x)); };
  /** How an option did against going straight on the same battles: 1 ahead, -1 behind, 0 too close to call. */
  function routeCall(R, id) {
    if (!R || R.state !== 'done') return null;
    const i = R.meta.options.findIndex(m => m.id === id);
    if (i <= 0) return null;
    const d = SIM.paired(R.res.options[i].u, R.res.options[0].u);
    return { i, r: R.res.options[i], base: R.res.options[0], way: d.mean > 2 * d.se && d.mean > 0.01 ? 1 : d.mean < -2 * d.se && d.mean < -0.01 ? -1 : 0 };
  }
  /** One line for the route card: what the Coach's route does to your odds in the next big fight. */
  function routeVerdictHTML(R) {
    if (!R || !R.state || R.state === 'none' || R.state === 'failed') return '';
    if (R.state !== 'done') return '<span class="muted">Working out what this route does to your odds in the next big fight…</span>';
    const c = routeCall(R, 'route'), big = D.bosses[R.meta.big];
    if (!c) return '';
    if (R.res.options.every(o => o.pWin < 0.05)) return `<b>By the odds:</b> whichever way you go, your team as it is now doesn’t beat ${esc(big.n)} yet. It needs stronger Pokémon or better moves before the badge (your battle plan for it works the six and lead out in full).`;
    const from = pc(c.base.pWin), to = pc(c.r.pWin);
    return c.way > 0 ? `<b>By the odds:</b> this route raises your chance to beat ${esc(big.n)} from ${from}% to ${to}%, the risk on the way included.`
      : c.way < 0 ? `<b>By the odds:</b> this route lowers your chance to beat ${esc(big.n)} from ${from}% to ${to}%: the fights on the way cost more than what they open. Going straight is safer for now.`
      : `<b>By the odds:</b> this route makes little difference to your chance to beat ${esc(big.n)} (${from}% going straight, ${to}% this way).`;
  }
  /** One of yours (or a catch, or a gift) as it would go into a big fight: at the cap, evolved by level by then, with its
   *  best four for that fight (ADV.fourFor) from what it knows, the level-up moves it learns on the way there (and the
   *  older ones once you have the Move Relearner), the TMs you'd have (tms) and tutors. */
  function readyFor(spec, bi, team, tms) {
    const at = ADV.atFight(spec, bi);
    const known = (at.mv || []).filter(id => E.mv(id));
    const rl = hasRelearner() !== false;
    const pool = ADV.available(at, at.lv, tms).filter(x => known.includes(x.id) || x.tm != null || x.tutor || (x.lv != null && (rl || x.lv > spec.lv)));
    const set = ADV.fourFor(at, team, pool, known, !!D.bosses[bi].dbl);
    return Object.assign({}, at, { mv: set.length ? set.map(x => x.id) : known });
  }
  /** What the odds for Where to next depend on. */
  function routeKey(O, sug, hand) {
    return JSON.stringify([modeNow(), O.next.g.first, sug ? sug.items : null, hand ? hand.first : null, tmsHave(), S.run.dupes !== false, !!S.run.tutors,
      S.run.beaten.slice().sort((a, b) => a - b), Object.keys(S.run.enc || {}).sort(),
      alive().map(m => [m.key, m.s, m.lv, m.nat, m.ab, m.it || 0, m.mv, m.noEvo ? 1 : 0, m.iv || 0, m.ev || 0])]);
  }
  /** What to play out (SIM.routeOdds): your Pokemon as they are now; the optional fights on the way (their levels as
   *  they'd be now); the next big fight with yours at its cap; and each way you could go: straight there; the Coach's
   *  route (each fight, the catches in the areas it opens with the method and time your Coach picks there, dupes left
   *  out, its gifts and the TMs it opens); only the catches that need no fight; the optional fight you're at, now.
   *  { input, meta } or null. Works a little at a time so the page stays responsive. */
  async function routeInput(O, sug, hand) {
    const big = fightOf(O.next.g), B = D.bosses[big], cap = B.cap;
    const live = alive();
    if (!live.length) return null;
    const top = planTop();
    const teamOf = (bi, lv) => E.bossTeam(bi, lv).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
    const bigTeam = teamOf(big, cap), bigRule = bossRule(big);
    const now = live.map(m => specOf(m, { label: monName(m) }));
    const step = FLOW.steps.find(st => st.kind === 'fight' && st.g === O.next.g);
    const src = step ? tmSources(step.k) : new Map(), base = tmsByFight(big);
    // the TMs by the big fight, and those the fights on a route open (a TM behind an optional fight)
    const tmsWith = ts => { const out = new Set(base); for (const [t, x] of src) if (x.via != null && ts.has(x.via)) out.add(t); return [...out].sort((a, b) => a - b); };
    const mineMemo = new Map();
    const mineWith = async tms => {
      const k = tms.join(',');
      if (!mineMemo.has(k)) { const out = []; for (const sp of now) { out.push(readyFor(sp, big, bigTeam, tms)); await pause(); } mineMemo.set(k, out); }
      return mineMemo.get(k);
    };
    const fights = [], fightAt = new Map(), meta = { big, cap, fights: [], options: [], runs: ROUTE_RUNS };
    const addFight = g => {
      if (!fightAt.has(g)) {
        const bi = fightOf(g), rule = bossRule(bi);
        fights.push({ team: teamOf(bi, top), ...fightOpts(bi), ban: rule ? now.filter(sp => breaksRule(rule, sp)).map(sp => sp.key) : [] });
        meta.fights.push({ g: g.first, bi });
        fightAt.set(g, fights.length - 1);
      }
      return fightAt.get(g);
    };
    const poolIds = new Map();
    const poolOf = async (n, tms) => {
      const a = D.areas.find(x => x.n === n);
      if (!a || !FLOW.isWild(n) || (S.run.enc || {})[n]) return null;
      let C = null;
      try { C = catchFor(a); } catch (e) { return null; }
      await pause();
      const o = C && C.pick;
      if (!o) return null;
      const rows = [];
      // (Dec 13, v61) a fossil trade is a pick: plan with the best one, for sure
      const pickFrom = o.fossil ? o.ranked.filter(r => !r.dupe).slice(0, 1) : o.ranked;
      for (const r of pickFrom) {
        const sp = E.sp(r.sid);
        if (!sp || r.dupe || !r.pct) continue;
        // you get one of its two regular abilities at random
        const abs = [...new Set((sp.a || []).slice(0, 2).filter(Boolean))];
        if (!abs.length) abs.push(null);
        for (const [k, ab] of abs.entries()) {
          const spec = readyFor({ key: `c${r.sid}.${k}`, label: sp.n, s: r.sid, lv: cap, nat: 0, ab: ab && E.canonAbility(E.hardcoreAbility(ab, r.sid)), it: null, mv: wildMoves(r.sid, cap) }, big, bigTeam, tms);
          if (!(bigRule && breaksRule(bigRule, spec))) rows.push({ spec, p: r.pct / 100 / abs.length, fam: familyOf(r.sid) });
          await pause();
        }
      }
      if (!poolIds.has(n)) poolIds.set(n, poolIds.size);
      return rows.length ? { pool: poolIds.get(n), rows } : null;
    };
    const giftOf = (r, tms) => {
      const [sid, lv] = r.w, sp = E.sp(sid);
      if (!sp) return null;
      const at = Math.max(1, lv || 1);
      const spec = readyFor({ key: 'g' + sid, label: sp.n, s: sid, lv: at, nat: 0, ab: E.canonAbility(E.hardcoreAbility(sp.a[0], sid)), it: null, mv: wildMoves(sid, at) }, big, bigTeam, tms);
      return bigRule && breaksRule(bigRule, spec) ? null : spec;
    };
    const options = [];
    const baseMine = await mineWith(base);
    options.push({ mine: baseMine, steps: [] });
    meta.options.push({ id: 'straight' });
    if (sug && sug.items.length) {
      const tms = tmsWith(new Set(sug.fights.map(f => D.bosses[f.g.first].id)));
      const steps = [], free = [];
      let fought = false;
      for (const it of sug.items) {
        if (it.f != null) {
          const f = sug.fights.find(x => x.g.first === it.f);
          if (!f) continue;
          steps.push({ fight: addFight(f.g) });
          fought = true;
          for (const r of f.opens.gifts) if (r.k === 'mon') { const g = giftOf(r, tms); if (g) steps.push({ gift: g }); }
        } else {
          const x = await poolOf(it.a, tms);
          if (x) steps.push(x);
          if (!fought) { const y = tms.join() === base.join() ? x : await poolOf(it.a, base); if (y) free.push(y); }
        }
      }
      if (steps.length) { options.push({ mine: await mineWith(tms), steps }); meta.options.push({ id: 'route' }); }
      if (fought && free.length) { options.push({ mine: baseMine, steps: free }); meta.options.push({ id: 'free' }); }
    }
    if (hand) {
      const tms = tmsWith(new Set([D.bosses[hand.first].id]));
      const f = O.fights.find(x => x.g === hand);
      const steps = [{ fight: addFight(hand) }];
      if (f) {
        for (const n of f.opens.areas) { const x = await poolOf(n, tms); if (x) steps.push(x); }
        for (const r of f.opens.gifts) if (r.k === 'mon') { const g = giftOf(r, tms); if (g) steps.push({ gift: g }); }
      }
      options.push({ mine: await mineWith(tms), steps });
      meta.options.push({ id: 'now', g: hand.first });
    }
    const ban = bigRule ? baseMine.filter(sp => breaksRule(bigRule, sp)).map(sp => sp.key) : [];
    return { input: { now, fights, big: { team: bigTeam, doubles: !!B.dbl, ...(B.i != null ? fightOpts(B.i) : {}), ban }, options }, meta };
  }
  /** The odds for what Where to next shows now: the ones worked out already, or a new job (the old one is dropped).
   *  The page is painted again (paintRoute) when they're in. */
  function routeOddsFor(O, sug, hand) {
    if (!O.next || !alive().length || (!sug && !hand)) return null;
    const key = routeKey(O, sug, hand);
    if (ROUTE.key === key) return ROUTE;
    if (ROUTE.ctl && ROUTE.ctl.cancel) ROUTE.ctl.cancel();
    const job = ROUTE = { key, state: 'building', frac: 0, text: '', ctl: {} };
    setTimeout(async () => {
      if (ROUTE !== job) return;
      try {
        const built = await routeInput(O, sug, hand);
        if (ROUTE !== job) return;
        if (!built || built.input.options.length < 2) { job.state = 'none'; paintRoute(); return; }
        job.meta = built.meta; job.state = 'running';
        paintRoute();
        const opts = { runs: ROUTE_RUNS, seed: 23 };
        const onProgress = (frac, text) => { if (ROUTE !== job) return; job.frac = frac; job.text = text; paintRouteProgress(); };
        job.res = await inWorker({ kind: 'route', input: built.input, opts: Object.assign({ mode: modeNow(), cleared: !!S.run.postgame }, opts) }, onProgress,
          () => SIM.routeOdds(built.input, Object.assign({}, opts, { onProgress, stop: () => ROUTE !== job })), job.ctl);
        if (ROUTE !== job) return;
        job.state = 'done';
      } catch (e) {
        if (ROUTE !== job) return;
        job.state = 'failed'; job.text = String((e && e.message) || e);
      }
      paintRoute();
    }, 60);
    return job;
  }
  /** Show the odds where the page has room for them (the odds card, and each fight's line). */
  function paintRoute() {
    const box = document.getElementById('ro-box');
    if (box) box.innerHTML = routeOddsHTML(ROUTE);
    document.querySelectorAll('[data-frisk]').forEach(el => { el.innerHTML = fightRiskHTML(ROUTE, +el.dataset.frisk); });
    document.querySelectorAll('[data-rverdict]').forEach(el => { el.innerHTML = routeVerdictHTML(ROUTE); });
    // the button the odds favor leads
    const take = document.querySelector('[data-route="take"]'), c = routeCall(ROUTE, 'route');
    if (take) take.classList.toggle('primary', !(c && c.way < 0));
    const later = document.querySelector('[data-later]'), n = routeCall(ROUTE, 'now');
    if (later) later.classList.toggle('primary', !!(n && n.way < 0));
  }
  function paintRouteProgress() {
    const bar = document.querySelector('#ro-box .progress span');
    if (bar) bar.style.width = Math.round(100 * (ROUTE.frac || 0)) + '%';
    const st = document.getElementById('ro-status');
    if (st) st.textContent = `Playing it out: ${ROUTE.text || ''}`;
  }
  /** A fight on the way, with your team as it is now: how often you win, and lose a Pokemon (or more). */
  function fightRiskHTML(R, first) {
    if (!R || !R.state) return '';
    if (R.state === 'building' || R.state === 'running') return R.meta && !R.meta.fights.some(f => f.g === first) ? '' : '<span class="muted">Working out the risk with your team now…</span>';
    if (R.state !== 'done') return '';
    const j = R.meta.fights.findIndex(f => f.g === first);
    if (j < 0) return '';
    const o = R.res.fights[j], loss = 1 - o.pNoLoss;
    const tag = holdOff(o.pWin) ? ['v-lose', 'Too risky now'] : loss > 0.35 ? ['v-risky', 'Risky'] : loss > 0.05 ? ['v-ok', 'Some risk'] : ['v-safe', 'Safe'];
    return `With your team as it is now: you win <b>${pc(o.pWin)}%</b> of the time and lose a Pokémon in <b>${pc(loss)}%</b> <span class="verdict ${tag[0]}">${tag[1]}</span>`;
  }
  /** The odds card: each way you could go, how often you then win the next big fight (and without losing anyone), what
   *  the fights on the way cost, and which comes out ahead on the same battles. */
  function routeOddsHTML(R) {
    if (!R || !R.state || R.state === 'none') return '';
    const big = R.meta ? D.bosses[R.meta.big] : null;
    const head = `<div class="lbl">Odds against ${big ? esc(big.n) : 'the next big fight'}${big && big.ms && /Badge/.test(big.ms) ? ` (${esc(big.ms)})` : ''}, each way you could go</div>`;
    if (R.state === 'building' || R.state === 'running') {
      return `<div class="card">${head}<div class="progress" style="margin-top:8px"><span style="width:${Math.round(100 * (R.frac || 0))}%"></span></div>
        <div class="small muted" id="ro-status">${R.state === 'building' ? 'Getting your team ready…' : `Playing it out: ${esc(R.text || '')}`}</div></div>`;
    }
    if (R.state === 'failed') return `<div class="card">${head}<p class="small muted" style="margin:4px 0 0">Couldn’t work out the odds (${esc(R.text || 'unknown error')}).</p></div>`;
    const meta = R.meta, res = R.res, base = res.options[0];
    const nameOf = first => esc(D.bosses[fightOf(FLOW.groupOf(first))].n);
    const label = m => (m.id === 'straight' ? `Straight to ${esc(big.n)}, with your team as it is` : m.id === 'route' ? 'Your Coach’s route first'
      : m.id === 'free' ? 'Only the catches that need no fight' : `Fight ${nameOf(m.g)} now`);
    const diff = (a, b) => { const d = Math.round(100 * (a - b)); return d ? ` <span class="small ${d > 0 ? 'pos' : 'neg'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</span>` : ''; };
    const clean = r => (r.pClean != null ? r.pClean : r.pNoLoss);
    const rows = meta.options.map((m, i) => {
      const r = res.options[i];
      const way = r.way && (r.way.pLoss > 0 || r.way.pEnd > 0) ? `<div class="small muted">On the way you lose a Pokémon in ${pc(r.way.pLoss)}% of runs${r.way.pEnd > 0 ? ` and the whole run in ${pc(r.way.pEnd)}%` : ''}.</div>` : '';
      return `<div class="ro-row" style="display:flex;gap:8px;align-items:baseline;margin-top:8px"><div class="grow"><b class="small">${label(m)}</b>${way}</div>
        <div class="small" style="text-align:right;white-space:nowrap"><b>${pc(r.pWin)}%</b> win${i ? diff(r.pWin, base.pWin) : ''}<br><span class="muted">${pc(clean(r))}% with no losses</span></div></div>`;
    }).join('');
    const say = [];
    if (res.options.every(o => o.pWin < 0.05)) say.push(`Every way loses to ${esc(big.n)} with your team as it is now: it needs stronger Pokémon or better moves before the badge.`);
    else meta.options.forEach((m, i) => {
      if (!i) return;
      const c = routeCall(R, m.id), ahead = c.way > 0, behind = c.way < 0;
      if (m.id === 'route') say.push(ahead ? 'Your Coach’s route comes out ahead: what it opens is worth more than what the fights on the way risk.'
        : behind ? 'Going straight comes out ahead: the fights on the way cost more than what they open.' : 'The route and going straight come out about the same.');
      else if (m.id === 'free') say.push(ahead ? 'The catches you can reach without a fight are worth taking either way.' : behind ? 'Even the catches that need no fight don’t help here.' : 'The catches that need no fight make little difference on their own.');
      else if (m.id === 'now') say.push(ahead ? `Fighting ${nameOf(m.g)} now helps your odds against ${esc(big.n)}.` : behind ? `${nameOf(m.g)} can wait: fighting it now lowers your odds against ${esc(big.n)}.` : `Fighting ${nameOf(m.g)} now makes little difference to your odds against ${esc(big.n)}.`);
    });
    return `<div class="card">${head}${rows}${say.length ? `<p class="small" style="margin:10px 0 0">${say.join(' ')}</p>` : ''}
      <p class="note" style="margin:8px 0 0">Each way is played out ${meta.runs} times on the same luck: the fights on the way with your Pokémon as they are now (whoever faints there is gone, and a loss ends the run), then ${esc(big.n)} with everyone at the level cap (${meta.cap}), evolved by level and with their best four moves from what they can have by then, TMs included. A catch is drawn by how often each species appears, with the method and time your Coach picks there (dupes left out). Who goes in comes from the matchups; the battle plan for each fight works that out in full. A +/− by a chance to win is how many points better or worse than going straight; “ahead” and “behind” count the Pokémon lost too, and only when the difference is bigger than the luck in that many battles.</p></div>`;
  }
  /** Where to next: the story's order isn't the only one. What you can reach before the next milestone that the story puts
   *  later (the Coach's pick: optional fights that open somewhere new to catch or a gift, in the order you can do them),
   *  and for an optional fight at hand, whether it can wait (Bugsy: nothing needs him). onFight: the fight page. */
  function whereNextHTML(st, onFight) {
    if (!FLOW.WORLD || st.step.post) return '';
    let O = null, sug = null;
    try { O = FLOW.options(S.run); sug = FLOW.suggest(S.run, O); } catch (e) { return ''; }
    if (!O || !O.at) return '';
    const nextB = O.next ? D.bosses[fightOf(O.next.g)] : null;
    const nextName = nextB ? `${nextB.n}${nextB.ms && /Badge/.test(nextB.ms) ? ` (${nextB.ms})` : ''}` : 'the next badge';
    // an optional fight at hand (not one your route just brought here), and whether the next badge needs it first
    const g = onFight && !st.step.moved ? st.step.g : null;
    const atHand = g && !g.ms && g === O.at.g ? g : null;
    const handNeed = atHand ? FLOW.neededFor(D.bosses[atHand.first].id) : null;
    const blocks = !!(handNeed && O.next && handNeed.includes(D.bosses[O.next.g.first].id));
    // the odds each way you could go (worked out off the page; painted in when they're in)
    const sugOn = sug && S.run.sugOff !== JSON.stringify(sug.items);
    const R = routeOddsFor(O, sugOn ? sug : null, atHand && !blocks ? atHand : null);
    let h = '';
    // the Coach's pick
    if (sug) {
      const key = JSON.stringify(sug.items);
      const off = S.run.sugOff === key;
      const gifts = giftsShown(sug.gifts);
      const fightLine = f => {
        const bi = fightOf(f.g), b = D.bosses[bi];
        const opens = f.opens.areas.filter(n => FLOW.isWild(n) && !(S.run.enc || {})[n]);
        const gs = giftsShown(f.opens.gifts);
        return `<li><b>${esc(b.cls)} ${esc(b.n)}</b>${b.loc && b.loc.length ? ` <span class="muted">· ${esc(b.loc[0])}</span>` : ''} <span class="muted small">· ${esc(teamLevels(bi))}</span>
          ${opens.length || gs.length ? `<div class="small">Opens ${opens.map(esc).join(', ')}${opens.length && gs.length ? '; ' : ''}${gs.length ? gs.map(r => `<span style="white-space:nowrap">${r.k === 'mon' ? icon(r.w[0]) : ''}<b>${esc(giftText(r))}</b></span>`).join(', ') : ''}</div>` : ''}
          <div class="small" data-frisk="${f.g.first}">${fightRiskHTML(R, f.g.first)}</div></li>`;
      };
      const list = [];
      for (const it of sug.items) {
        if (it.f != null) { const f = sug.fights.find(x => x.g.first === it.f); if (f) list.push(fightLine(f)); }
        else list.push(`<li>${esc(it.a)} <span class="muted small">· catch here</span></li>`);
      }
      const nAreas = sug.areas.filter(n => FLOW.isWild(n)).length;
      const sum = `Before ${esc(nextName)}, you can already reach ${nAreas} new area${nAreas === 1 ? '' : 's'}${gifts.length ? ` and ${gifts.map(r => esc(r.k === 'mon' ? E.sp(r.w[0]).n : TRIAL_NAMES[r.w] || 'a trial')).join(', ')}` : ''}`;
      h += `<details class="more card rec" id="where-next" ${off ? '' : 'open'}><summary><b>Where to next:</b> ${sum}</summary>
        <p class="small" style="margin:8px 0 0">The story's order isn't the only one. Your Coach's pick: ${sug.after.length ? `after ${sug.after.length > 1 ? `the ${sug.after.length} fights on your way up to ` : ''}${esc(trainerName(D.bosses[sug.after[sug.after.length - 1].first].id))}, ` : ''}do these before ${esc(D.bosses[fightOf(sug.at.g)].n)}, in this order${sug.fights.length ? ' (each fight opens the next places)' : ''}:</p>
        <ol class="small" style="margin:6px 0 0;padding-left:20px">${list.join('')}</ol>
        ${R ? `<p class="small" data-rverdict style="margin:8px 0 0">${routeVerdictHTML(R)}</p>` : ''}
        <div class="row" style="margin-top:8px"><button class="btn ${(routeCall(R, 'route') || {}).way < 0 ? '' : 'primary '}small" data-route="take">Take this route</button>${off ? '' : '<button class="btn small ghost" data-route="off">Not now</button>'}</div></details>`;
    }
    // an optional fight at hand: can it wait?
    if (atHand) {
      const bi = fightOf(g), b = D.bosses[bi];
      const need = handNeed;
      const fixed = b.party.every(m => m.lv != null);
      const lines = [];
      if (need && !need.length) lines.push('Nothing later needs this fight: you can come back for it any time.');
      else if (need && need.length) lines.push(`You need it before ${esc(trainerName(need[0]))}.`);
      if (fixed) lines.push(`Their team is fixed (${esc(teamLevels(bi))})${nextB && nextB.capAfter ? `: after ${esc(nextB.n)} your cap goes up to ${nextB.capAfter}, so it only gets easier` : ''}.`);
      else lines.push(`Their levels follow yours (${esc(teamLevels(bi))} now): waiting won't lower them, but you'll have more Pokémon, moves and TMs.`);
      if (alive().length) {
        const ans = teamAnswers(bi), good = ans.filter(a => a.best >= VSV.ok - 0.05).length;
        lines.push(`One on one at the level cap, you have a good answer to ${good} of their ${ans.length}.`);
      }
      if (R) lines.push(`<span data-frisk="${g.first}">${fightRiskHTML(R, g.first)}</span>`);
      const later = blocks ? null : FLOW.postpone(S.run.route, g);
      h += `<div class="card" id="can-wait"><div class="lbl">Optional fight</div>${lines.map(l => `<p class="small" style="margin:4px 0 0">${l}</p>`).join('')}
        ${later ? `<div class="row" style="margin-top:8px"><button class="btn ${(routeCall(R, 'now') || {}).way < 0 ? 'primary ' : ''}small" data-later="${g.first}">Fight ${esc(b.n)} later</button><span class="note">moves it to just before the badge after ${esc(nextB ? nextB.n : 'the next one')}</span></div>` : ''}</div>`;
    }
    if (R) h += `<div id="ro-box">${routeOddsHTML(R)}</div>`;
    if ((S.run.route || []).length) h += `<div class="row small"><span class="grow muted">Your run follows your own order.</span><button class="linkbtn" data-route="story">Back to the story's order</button></div>`;
    return h;
  }
  /** Side quests, services and trials whose place opens around here (and nothing you've already passed). */
  function sideNowHTML(s) {
    if (!FLOW.WORLD) return '';
    const L = FLOW.sideList();
    const now = x => x.open && x.open.step < s.k;
    const fresh = x => now(x) && x.open.step >= (FLOW.progress(S.run).last || -1) - 1;
    const items = L.trials.filter(now).map(t => ({ name: trialName(t), area: t.area, what: trialPrize(t) }))
      .concat(L.extras.filter(e => fresh(e) && ['skill', 'gift', 'trial'].includes(e.k)).map(e => ({ name: e.n, area: e.area, what: e.takes })));
    const seen = new Set();
    const list = items.filter(x => !seen.has(x.name) && seen.add(x.name));
    if (!list.length) return '';
    return `<details class="more" id="sidenow" ${S.sideOpen ? 'open' : ''}><summary>Side quests you can do now (${list.length})</summary><div class="section" style="margin-top:8px">
      ${list.map(x => `<div class="small"><b>${esc(x.name)}</b> · ${esc(x.area)}${x.what ? ` · ${esc(x.what)}` : ''}</div>`).join('')}
      <div class="row" style="margin-top:6px"><button class="btn small" data-go="side">All side quests and services</button></div></div></details>`;
  }
  const TRIAL_NAMES = { 7: 'PokéVial trial', 6: 'Move Relearner trial', 5: 'Day Care rental battle (Eevee)', 14: 'Metronome bet' };
  function trialName(t) { return TRIAL_NAMES[t.tr] || `${t.kind === 'puzzle' ? 'Puzzle' : 'Rental'} battle`; }
  /** "Open from the start", "Opens after Leader Misty (Cerulean City)": when a place opens in your run (the ROM's maps). */
  function opensText(o) {
    if (!o) return '';
    if (o.after === 'start') return 'Open from the start';
    const b = D.bosses.find(x => x.id === o.after);
    return b ? `Opens after ${b.cls} ${b.n}${b.loc && b.loc.length ? ` (${b.loc[0]})` : ''}` : '';
  }
  const KIND_TITLES = { skill: 'Skills and key unlocks', gift: 'Gifts you can earn', service: 'Services', codes: 'Cheat codes', item: 'Items' };
  const stripCodes = t => String(t || '').replace(/\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim();
