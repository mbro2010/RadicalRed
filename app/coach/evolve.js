/* Nuzlocke Coach UI (10 of 14): reality check and evolutions.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- reality check: does an observed hit match the numbers? ----------------
  function realityHTML(meSpec, themSpec, weather, meM) {
    const checks = S.run.checks || [];
    const bad = checks.filter(c => !c.ok);
    const opts = [...meSpec.mv.map(id => ['me:' + id, `Your ${monName(meM)}: ${E.mv(id).f}`]), ...(themSpec.mv || []).map(id => ['them:' + id, `Their ${E.sp(themSpec.s).n}: ${E.mv(id).f}`])]
      .filter(([k]) => E.mv(+k.split(':')[1]).k !== 'X');
    return `<section class="section"><details class="more" id="rc" ${S.rcOpen ? 'open' : ''}><summary>Reality check: did a hit match the numbers?</summary><div class="card check" style="margin-top:8px">
      <p class="small" style="margin:0">After a hit, enter how much HP it took (the bar's drop, in %). The Coach compares it with every possible roll for the current HP, boosts and weather above. A miss on the range points at something it doesn't know: an ability, item or effect.</p>
      <div class="fields"><div class="field wide"><label for="rc-move">Hit</label><select id="rc-move" class="inline">${opts.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div>
        <div class="field"><label for="rc-pct">HP lost (%)</label><input id="rc-pct" type="number" min="0" max="100" inputmode="decimal"></div>
        <div class="field"><span class="lbl">Critical hit?</span><label class="row small" style="flex-wrap:nowrap;gap:6px;padding:8px 0"><input type="checkbox" id="rc-crit"> Yes, it was a crit</label></div></div>
      <div class="row"><button class="btn" id="rc-go">Check</button><span id="rc-out" class="small"></span></div>
      ${checks.length ? `<div class="note">${checks.length} checked so far, ${bad.length} outside the predicted range.${bad.slice(-3).map(c => ` ${esc(c.t)}`).join(';')}</div>` : ''}
    </div></details></section>`;
  }
  function wireReality(meSpec, themSpec, weather) {
    const rc = $('#rc'); if (!rc) return;
    rc.addEventListener('toggle', () => { S.rcOpen = rc.open; });
    const go = $('#rc-go'); if (!go) return;
    go.onclick = () => {
      const v = $('#rc-move').value; if (!v) return;
      const [side, id] = v.split(':');
      const obs = parseFloat($('#rc-pct').value); if (!isFinite(obs)) { $('#rc-out').textContent = 'Enter the HP it lost.'; return; }
      const crit = $('#rc-crit').checked;
      const att = side === 'me' ? meSpec : themSpec, def = side === 'me' ? themSpec : meSpec;
      const d = E.damage(att, def, +id, { weather });
      if (!d) return;
      const lo = crit ? d.critMinPct : d.minPct, hi = crit ? d.critMaxPct : d.maxPct;
      const ok = obs >= Math.floor(lo) - 1 && obs <= Math.ceil(hi) + 1;
      $('#rc-out').innerHTML = ok ? `<span class="verdict v-safe">matches</span> predicted ${pct(lo)}–${pct(hi)}%` : `<span class="verdict v-lose">outside</span> predicted ${pct(lo)}–${pct(hi)}%. Check the HP, boosts, weather and item above; if they're right, something isn't modeled.`;
      const t = `${E.sp(att.s).n} ${E.mv(+id).f} → ${E.sp(def.s).n}: saw ${obs}%, expected ${pct(lo)}–${pct(hi)}%${crit ? ' (crit)' : ''}`;
      S.run.checks = (S.run.checks || []).concat([{ t, ok, at: Date.now() }]).slice(-50);
      if (!S.example) store.saveRun();
    };
  }
  function wireBattle() {
    const B = S.battle;
    $('#bt-boss').onchange = e => { B.boss = +e.target.value; B.them = 0; B.themHp = 100; B.themBoost = {}; B.themStatus = ''; render(); };
    main.querySelectorAll('[data-them]').forEach(b => b.onclick = () => { B.them = +b.dataset.them; B.themHp = 100; B.themBoost = {}; B.themStatus = ''; render(); });
    main.querySelectorAll('[data-me]').forEach(b => b.onclick = () => { B.me = b.dataset.me; B.meHp = 100; B.meBoost = {}; B.meStatus = ''; render(); });
    main.querySelectorAll('[data-boost]').forEach(b => b.onclick = () => {
      const [side, stat, d] = b.dataset.boost.split(':'); const obj = side === 'me' ? B.meBoost : B.themBoost;
      obj[stat] = Math.max(-6, Math.min(6, (obj[stat] || 0) + +d)); render();
    });
    let t = null;
    const slider = (id, key) => { const el = $(id); el.oninput = () => { el.previousElementSibling.textContent = (key === 'meHp' ? 'Your' : 'Their') + ' HP: ' + el.value + '%'; clearTimeout(t); t = setTimeout(() => { B[key] = +el.value; render(); }, 150); }; };
    slider('#bt-themhp', 'themHp'); slider('#bt-mehp', 'meHp');
    $('#bt-themst').onchange = e => { B.themStatus = e.target.value; render(); };
    $('#bt-mest').onchange = e => { B.meStatus = e.target.value; render(); };
    $('#bt-weather').onchange = e => { B.weather = e.target.value; render(); };
    const adj = $('#bt-adjust'); if (adj) adj.addEventListener('toggle', () => { S.adjustOpen = adj.open; });
    $('#bt-reset').onclick = () => { Object.assign(B, { themHp: 100, meHp: 100, themBoost: {}, meBoost: {}, themStatus: '', meStatus: '' }); render(); };
  }

  // ---------------- evolutions ----------------
  /** "Lv 36 → Venusaur", "Use a Fire Stone → Flareon": every way this species evolves, from the ROM (E.evoWays: no
   *  trade rows where Radical Red gives the evolution an item). */
  function evoSummary(sid) {
    return E.evoWays(sid).map(w => `${w.how.replace(/^Level (\d+)$/, 'Lv $1')} → ${E.sp(w.to).n}`);
  }
  let FAMILY = null;   // species id -> id of the first stage of its evolution family
  function familyOf(sid) {
    if (!FAMILY) {
      FAMILY = new Map();
      const parent = new Map();
      for (const [from, list] of Object.entries(D.evo)) for (const [to] of list) if (!parent.has(to)) parent.set(to, +from);
      for (const [from, list] of Object.entries(D.mega || {})) for (const [, to] of list) parent.set(to, +from);
      for (const sp of D.species) { let r = sp.i, guard = 0; while (parent.has(r) && guard++ < 6) r = parent.get(r); FAMILY.set(sp.i, r); }
    }
    return FAMILY.get(sid) || sid;
  }
  /** Evolution families you already have (for the dupes clause): every Pokemon caught, including fainted ones. */
  function ownedFamilies(exceptPid) {
    const set = new Set(S.roster.filter(m => exceptPid == null || m.pid !== exceptPid).map(m => familyOf(m.s)));
    for (const e of Object.values(S.run.enc || {})) if (e && e.r === 'caught' && e.s) set.add(familyOf(e.s));
    return set;
  }
  /** What this species is by a given level through level-up evolutions. */
  function evolvedBy(sid, lv) {
    let s = sid, guard = 0;
    while (guard++ < 4) {
      const next = (D.evo[s] || []).find(([, method, param]) => [4, 8, 9, 10, 11, 12, 13, 20, 21, 22, 23, 31, 32].includes(method) && param <= lv);
      if (!next) break;
      s = next[0];
    }
    return s;
  }

  // ---------------- evolving it yourself: a stone or another item, friendship, a move it knows... ----------------
  /** Where to get an item (the first places the ROM puts it) and whether your run has been there yet. */
  function itemSources(id, P) {
    const list = ((D.itemWhere || {})[id] || []).slice();
    if (!list.length) for (const [area, f] of Object.entries(D.finds || {})) {
      if ((f.sh || []).some(sh => sh.includes(id))) list.push([area, 'shop']);
      else { const it = (f.i || []).find(x => x[0] === id); if (it) list.push([area, { h: 'hidden', g: 'gift' }[it[2]] || 'found']); }
      if (list.length >= 4) break;
    }
    P = P || runProgress();
    return list.map(([area, how]) => {
      const k = P.steps.findIndex(st => st.step.kind === 'areas' && st.step.areas.includes(area));
      const now = (k >= 0 && k <= P.current) || !!(S.run.enc || {})[area];
      return { area, how, now, soon: !now && k > P.current && k <= P.current + 2 };
    });
  }
  const haveItem = id => { const bag = liveBag(); return bag ? bag.has(id) : (S.run.bag || []).includes(id) || careState().now.has(id); };   // (v70) the game's bag when it runs
  /** Each species it can become, judged as a catch is (candidateValue): against every big fight left in the run (v76;
   *  before, only the next two), each at its level cap, with its own nature, moves and your TMs, what it would win or
   *  save that the rest of your team and box don't (the gain), and its plain total for ties. Staying as it is, and
   *  evolving by level on its own, is one of the options. An evolution that needs a level it won't have by the next
   *  big fight waits (`later`). `majors` (the next two) is still what the item timing looks at. */
  function evoChoices(m) {
    const ways = E.evoWays(m.s);
    if (!ways.length) return null;
    const majors = nextMajors(2);
    if (!majors.length) return null;
    // (v76) Player's ask: "It should be recommending which eevee evolutions best fits my team and box pokemon for the entire
    // run not just Bugsy and Misty"
    const run = nextMajors(40);
    const team = typeof alive === 'function' ? alive().filter(x => x.key !== m.key).map(x => [x.key, x.s, x.lv, x.mv, x.it || 0]) : [];
    const ck = JSON.stringify([m.key, m.s, m.lv, m.nat, m.ab, m.mv, run, team]);
    if (EVOC.has(ck)) return EVOC.get(ck);
    const lvFirst = Math.max(m.lv, D.bosses[majors[0]].cap);
    const opts = [{ to: m.s, ways: [], stay: true }], later = [];
    for (const w of ways) {
      if (w.lv && w.lv > lvFirst) { if (!later.some(x => x.to === w.to)) later.push(w); continue; }
      const o = opts.find(x => x.to === w.to && !x.stay) || (opts.push({ to: w.to, ways: [] }), opts[opts.length - 1]);
      o.ways.push(w);
    }
    const slot = E.sp(m.s).a.indexOf(m.ab);
    // (v69) a level-up evolution that branches (Rockruff: by day, at night, at dusk) isn't "what staying gives":
    // staying means staying as it is, and the branches are ranked as choices
    const lvTargets = new Set(ways.filter(w => w.lv && (w.auto || w.method === 28)).map(w => w.to));
    const branchy = lvTargets.size > 1;
    const score = (o, fights, lvMin) => {
      o.gain = 0; o.total = 0; o.fills = []; o.as = []; o.helps = [];
      for (const bi of fights) {
        const g0 = o.gain;
        const b = D.bosses[bi], lv = Math.max(m.lv, b.cap, lvMin || 0);
        const as = o.stay && (m.noEvo || branchy) ? m.s : evolvedBy(o.to, lv), spA = E.sp(as);
        const f = ADV.fightScore(specOf(Object.assign({}, m, { s: as, lv, ab: spA.a[slot >= 0 ? slot : 0] || spA.a[0] })), bi, tmsByFight(bi));
        const base = teamAnswers(bi, m.key);
        f.per.forEach((x, k) => {
          const v = VSV[x.verdict] - x.risk, have = base[k] ? base[k].best : 0;
          if (v > have + 0.05) { o.gain += v - have; if (have < VSV.ok - 0.05 && v >= VSV.ok - 0.05) o.fills.push(x.foe); }
        });
        o.total += f.score; o.as.push(as);
        if (o.gain - g0 > 0.05) o.helps.push({ bi, gain: o.gain - g0 });
      }
      o.helps.sort((x, y) => y.gain - x.gain);
      o.fights = fights.length;
    };
    for (const o of opts) score(o, run);
    // a level-up evolution it reaches by these fights on its own is what staying gives
    const stay = opts[0];
    const rest = opts.filter(o => !o.stay && !(o.ways.every(w => w.auto) && o.as.join() === stay.as.join()));
    const ranked = [stay].concat(rest).sort((x, y) => (y.gain - x.gain) || (y.total - x.total));
    // (v69) evolutions it can't reach yet that branch: which one to go for when it gets there, judged against the
    // big fights at or past that level (v76: all of them; before, the first two), as that form, at that fight's cap
    let branch = null;
    const lt = [...new Set(later.map(w => w.to))];
    if (lt.length > 1) {
      const lvB = Math.min(...later.map(w => w.lv || 0).filter(Boolean)) || lvFirst;
      const ahead = run.filter(bi => (D.bosses[bi].cap || 0) >= lvB);
      const fights = ahead.length ? ahead : majors;
      const bopts = lt.map(to => ({ to, ways: later.filter(w => w.to === to) }));
      for (const o of bopts) score(o, fights, lvB);
      bopts.sort((x, y) => (y.gain - x.gain) || (y.total - x.total));
      branch = { lv: lvB, majors: fights, opts: bopts };
    }
    const out = { opts: ranked, majors, run, later, branch };
    if (EVOC.size > 40) EVOC.clear();
    EVOC.set(ck, out);
    return out;
  }
  const EVOC = new Map();
  /** (v76) The types the rest of your living team and box have (as they'll be by the next big fight), with who has
   *  each: what an evolution would add. */
  function teamTypes(m, cap) {
    const out = new Map();
    for (const x of (typeof alive === 'function' ? alive() : [])) {
      if (x.key === m.key) continue;
      const sp = E.sp(x.noEvo ? x.s : evolvedBy(x.s, Math.max(x.lv || 0, cap || 0)));
      for (const t of (sp && sp.t) || []) { if (!out.has(t)) out.set(t, []); out.get(t).push(x.nick || sp.n); }
    }
    return out;
  }
  /** (v76) For a "knows a Fairy-type move" (or "knows a move") evolution: how this one gets there. HTML-escaped. */
  function moveWayText(m, w) {
    if (/friendship/.test(w.how)) return `Friendship grows as it levels up, walks with you and holds a Soothe Bell${/by day|at night/.test(w.how) ? `; then level it up ${/by day/.test(w.how) ? 'by day' : 'at night'} (the game's clock: the Time Changer sets it)` : ''}.`;
    if (![17, 26].includes(w.method)) return '';
    const sp = E.sp(m.s), nm = esc(m.nick || sp.n), learn = ((D.learn[m.s] || {}).l) || [];
    const fit = id => { const v = E.mv(id); if (!v) return false; if (w.method === 26) return v.f === w.how.replace(/^Level up knowing /, ''); const t = (/knowing an? (\w+)-type/.exec(w.how) || [])[1]; return !!t && v.t === t; };
    const knows = (m.mv || []).find(fit);
    if (knows) return `${nm} knows ${esc(E.mv(knows).f)}: one level up does it.`;
    const past = learn.filter(([lv, id]) => lv <= m.lv && fit(id)).map(x => x[1]), next = learn.find(([lv, id]) => lv > m.lv && fit(id));
    if (past.length) return `Teach it ${esc(E.mv(past[past.length - 1]).f)} again at the Move Relearner, then one level up does it${next ? ` (or wait: it learns ${esc(E.mv(next[1]).f)} at Lv ${next[0]})` : ''}.`;
    if (next) return `It learns ${esc(E.mv(next[1]).f)} at Lv ${next[0]}; the next level up after that does it.`;
    return '';
  }
  /** (Dec 13) When to use an evolution item: now, unless staying as it is a few more levels teaches it an attack the new
   *  form never learns by the next big fights that would beat its best one (judged as the new form would use it: its
   *  types for the same-type bonus, accuracy counted). { now: true } or { lv, moves: [names] }. Moves it already knows
   *  carry over; with the Move Relearner the new form's Lv 1 moves count as learnable at once. */
  function stoneTiming(m, to, majors) {
    const lim = Math.max(m.lv, ...majors.map(i => D.bosses[i].cap || 0));
    const rl = hasRelearner() !== false, spTo = E.sp(to);
    if (!spTo) return null;
    const worth = id => { const v = E.mv(id); return v && v.k !== 'X' && v.p > 1 ? v.p * (spTo.t.includes(v.t) ? 1.5 : 1) * Math.min(100, v.a || 100) / 100 : 0; };
    const known = new Set(m.mv || []), mine = ((D.learn[m.s] || {}).l) || [], theirs = ((D.learn[to] || {}).l) || [];
    const newForm = new Set(theirs.filter(([lv]) => lv === 0 || (rl && lv <= m.lv) || (lv > m.lv && lv <= lim)).map(x => x[1]));
    const sp = E.sp(m.s), ok = id => E.mv(id) && !E.isBanned(id, sp.g);
    // the best attack the new form has, from here to the next big fights
    let best = 0;
    for (const id of known) best = Math.max(best, worth(id));
    for (const [lv, id] of theirs) if (ok(id) && (lv === 0 || (rl && lv <= m.lv) || (lv > m.lv && lv <= lim))) best = Math.max(best, worth(id));
    const miss = mine.filter(([lv, id]) => lv > m.lv && lv <= lim && ok(id) && !known.has(id) && !newForm.has(id) && worth(id) > best * 1.1);
    // (v69) one it could have learned already but doesn't know: the Move Relearner teaches it now, before the item
    // (the new form can't relearn it), unless the Relearner isn't open yet
    const relearn = rl ? [...new Set(mine.filter(([lv, id]) => lv > 0 && lv <= m.lv && ok(id) && !known.has(id) && !newForm.has(id) && worth(id) > best * 1.1).map(([, id]) => E.mv(id).f))].slice(0, 2) : [];
    if (!miss.length) return { now: true, relearn };
    const lv = Math.max(...miss.map(x => x[0]));
    const first = majors.length ? D.bosses[majors[0]] : null;
    return { lv, moves: [...new Set(miss.map(([, id]) => E.mv(id).f))], relearn, unevolvedFor: first && (first.cap || 0) < lv ? first.n : null };
  }
  /** (v70) Where to get an item, for "get it at ...": the places your run has been first, then the next ones. */
  function itemWhereText(id, P) {
    const src = itemSources(id, P); if (!src.length) return 'a place the game\'s maps don\'t show';
    const lab = x => `${x.area} (${HOW_LABEL[x.how] || x.how}${x.soon ? ', coming up next' : ''})`;
    const now = src.filter(x => x.now), soon = src.filter(x => x.soon), rest = src.filter(x => !x.now && !x.soon);
    return (now.length ? now : soon.length ? soon : rest).slice(0, 2).map(lab).join(' or ');
  }
  /** (v69) The exact moment to use the item, in words (HTML-escaped): "Use it now" or "at Lv 34, right after it learns
   *  Flamethrower", with a Move Relearner step first when it skipped a move the new form can't get. */
  function stoneWhenText(m, to, item, t, where) {
    const sp = E.sp(m.s), nm = esc(m.nick || sp.n), it = esc(E.itemName(item)), toN = esc(E.sp(to).n);
    // (v70) not in your bag yet: when to use it once you have it, and where it is
    if (where) {
      const rel0 = t.relearn && t.relearn.length ? ` Before using it, teach it ${esc(t.relearn.join(' and '))} at the Move Relearner: ${toN} can't get ${t.relearn.length > 1 ? 'them' : 'it'}.` : '';
      return t.now ? `<b>When: as soon as you have the ${it}.</b> Get it at ${esc(where)}. Waiting teaches ${nm} nothing better than ${toN} gets.${rel0}`
        : `<b>When: get the ${it} (${esc(where)}), then use it at Lv ${t.lv}${m.lv >= t.lv ? '' : ` (it's Lv ${m.lv} now)`}, right after it learns ${esc(t.moves.join(' and '))}.</b> ${toN} doesn't learn ${t.moves.length > 1 ? 'them' : 'it'} by the next big fights.${rel0}`;
    }
    const rel = t.relearn && t.relearn.length ? ` First teach it ${esc(t.relearn.join(' and '))} at the Move Relearner: ${toN} can't get ${t.relearn.length > 1 ? 'them' : 'it'}, and evolving keeps the moves it knows.` : '';
    if (t.now) return `<b>When: use the ${it} now${rel ? ', after the Move Relearner' : ''}.</b>${rel || ` Waiting teaches ${nm} nothing better than ${toN} gets.`}`;
    return `<b>When: use the ${it} at Lv ${t.lv}${m.lv >= t.lv ? '' : ` (it's Lv ${m.lv} now)`}, right after it learns ${esc(t.moves.join(' and '))}.</b> ${toN} doesn't learn ${t.moves.length > 1 ? 'them' : 'it'} by the next big fights, and evolving keeps the moves it knows.${t.unevolvedFor ? ` That means fighting ${esc(t.unevolvedFor)} as ${esc(sp.n)}.` : ''}${rel}`;
  }
  /** Short version for a list row: "now" or "at Lv 34 (after Flamethrower)". */
  function stoneWhenShort(m, to) {
    try {
      const majors = nextMajors(2); if (!majors.length) return '';
      const t = stoneTiming(m, to, majors); if (!t) return '';
      const rel = t.relearn && t.relearn.length ? `relearn ${t.relearn.join(' and ')} first, then ` : '';
      return t.now ? `${rel}use it now` : `${rel}use it at Lv ${t.lv}, after ${t.moves.join(' and ')}`;
    } catch (e) { return ''; }
  }
  /** The Evolve card on a Pokemon's summary: the options best first, how to make each happen, where its item is. */
  function evoChoicesHTML(m, ch) {
    const P = runProgress(), sp = E.sp(m.s);
    // what you can do now: stay, a way with no item (friendship, a move...), or an item you have or can get where you've been
    for (const o of ch.opts) o.ready = o.stay || o.ways.some(w => !w.auto && (!w.item || haveItem(w.item) || itemSources(w.item, P).some(x => x.now)));
    const now = ch.opts.filter(o => o.ready);
    const top = now[0], second = now[1];
    const clear = !!second && (top.gain - second.gain > 0.15 || (top.gain - second.gain > -0.01 && top.total - second.total > 0.5));
    const better = ch.opts.find(o => !o.ready && o.gain > top.gain + 0.15);
    const fights = ch.majors.map(i => D.bosses[i].n).join(' and ');
    const uniq = a => [...new Set(a)];
    const listAnd = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
    // (v76) the ranking's view: every big fight left in the run
    const run = ch.run || ch.majors, runN = run.length, runText = runN > 2 ? `the ${runN} big fights left` : fights;
    const cap0 = ch.majors.length ? D.bosses[ch.majors[0]].cap : m.lv, tt = teamTypes(m, cap0);
    const bossNames = o => uniq(o.helps.map(h => D.bosses[h.bi].n)).slice(0, 3);
    const typeLine = to => {
      const ts = (E.sp(to) || {}).t || [], fresh = ts.filter(t => !tt.has(t)), had = ts.filter(t => tt.has(t));
      const bits = [];
      if (fresh.length) bits.push(`${esc(fresh.join('/'))}: no one else on your team or in your box has it`);
      if (had.length) bits.push(had.map(t => `${esc(t)} like ${esc(listAnd(uniq(tt.get(t)).slice(0, 2)))}`).join('; '));
      return bits.length ? `<span class="small muted">Type: ${bits.join('. ')}.</span>` : '';
    };
    const stayName = o => { const last = o.as[o.as.length - 1]; return last !== m.s && E.sp(last) ? `Let it level up: ${E.sp(last).n} on its own` : `Keep it ${(/^[AEIOU]/.test(sp.n) ? 'an ' : 'a ')}${sp.n}`; };
    const a = n => (/^[AEIOU]/.test(n) ? 'an ' : 'a ') + n;
    const itemLine = w => {
      if (!w.item) return '';
      if (haveItem(w.item)) return `<span class="small">You have ${esc(a(E.itemName(w.item)))}.</span>`;
      const src = itemSources(w.item, P);
      if (!src.length) return `<span class="small muted">${esc(E.itemName(w.item))}: not found in the game's maps.</span>`;
      const now = src.filter(x => x.now), soon = src.filter(x => !x.now);
      return `<span class="small ${now.length ? '' : 'muted'}">${esc(E.itemName(w.item))}: ${now.length ? `get one at ${esc(now.map(x => `${x.area} (${HOW_LABEL[x.how] || x.how})`).join(', '))}` : `later, at ${esc(soon.slice(0, 2).map(x => `${x.area} (${HOW_LABEL[x.how] || x.how})`).join(', '))}`}</span>`;
    };
    // (Dec 13) when to use the item: now, or at the level where it has learned what the new form can't
    const timing = o => {
      const w = o.stay ? null : o.ways.find(x => x.item && !x.auto);
      if (!w) return '';
      const t = stoneTiming(m, o.to, ch.majors); if (!t) return '';
      return `<span class="small">${stoneWhenText(m, o.to, w.item, t, o.ready && haveItem(w.item) ? null : itemWhereText(w.item, P))}</span>`;
    };
    const row = (o, k) => {
      const name = o.stay ? stayName(o) : E.sp(o.to).n;
      const fills = uniq(o.fills);
      const bn = bossNames(o);
      const why = o.gain > 0.05 ? `+${o.gain.toFixed(1)} across ${esc(runText)}${bn.length ? `, most against ${esc(listAnd(bn))}` : ''}${fills.length ? ` · answers ${esc(fills.slice(0, 3).join(', '))}${fills.length > 3 ? ` and ${fills.length - 3} more` : ''}, which the rest of your team and box don't` : ''}`
        : `your team and box already cover what it would add across ${esc(runText)}`;
      const acts = o.stay ? '' : o.ways.filter(w => !w.auto).map(w => `<button class="btn small${o === top && clear ? ' primary' : ''}" data-evoway="${o.to}:${w.item || 0}">${w.item ? `I used ${esc(a(E.itemName(w.item)))}` : 'It evolved'}</button>`).join('');
      return `<div class="answer"><div class="top">${icon(o.stay ? o.as[o.as.length - 1] : o.to)}<b>${esc(name)}</b>${o === top && clear ? '<span class="tag">Best for your team</span>' : o.ready ? '' : `<span class="tag">${(() => { const w = o.ways.find(x => x.item); return w ? 'Needs ' + esc(a(E.itemName(w.item))) : 'Later'; })()}</span>`}<span class="grow"></span>${acts}</div>
        ${o.stay ? '' : `<span class="small">${esc(o.ways.map(w => w.how).join(', or '))}</span>`}
        <span class="small muted">${why}</span>${o.stay ? '' : typeLine(o.to)}${o.stay ? '' : o.ways.map(itemLine).filter(Boolean).join('')}${o.stay ? '' : o.ways.map(w => moveWayText(m, w)).filter(Boolean).map(t => `<span class="small">${t}</span>`).join('')}${timing(o)}</div>`;
    };
    const wayOf = o => o.ways.find(w => !w.auto) || o.ways[0];
    const head = (!second ? (top.stay ? `<p class="small" style="margin:0"><b>${esc(stayName(top))} for now</b>: ${ch.branch ? `it evolves at Lv ${ch.branch.lv}, and you choose which form.` : 'nothing you can do yet evolves it.'}</p>` : '')
      : clear ? `<p class="small" style="margin:0"><b>${top.stay ? esc(stayName(top)) + ' for now' : `Best for your team: ${esc(E.sp(top.to).n)}`}</b>${top.stay ? `: no evolution you can make now does more across ${esc(runText)}.` : ` (${esc(wayOf(top).how.replace(/^Use /, 'with ').replace(/^Level/, 'level'))}). ${top.gain > 0.05 ? `Across ${esc(runText)} it adds the most that your team and box don't have${bossNames(top).length ? `, above all against ${esc(listAnd(bossNames(top)))}` : ''}.` : `Your team and box already cover the run, so this is the one that's strongest on its own.`}`}</p>`
        : `<p class="small" style="margin:0">Across ${esc(runText)} these come out about even: pick the one you like.</p>`)
      + (better ? (() => {
        const w = wayOf(better), src = w.item ? itemSources(w.item, P) : [];
        const t = w.item ? stoneTiming(m, better.to, ch.majors) : null;
        const when = !t ? '' : t.now ? ' Use it as soon as you have it.' : ` Use it at Lv ${t.lv}, right after it learns ${esc(t.moves.join(' and '))}.`;
        return `<p class="small" style="margin:0">${second ? 'Even better later' : 'Best once you have it'}: <b>${esc(E.sp(better.to).n)}</b> ${esc(w.how.replace(/^Use /, 'with ').replace(/^Level/, 'by leveling'))}${!w.item && src.length ? ` (${esc(src[0].area)})` : ''}, +${better.gain.toFixed(1)} across ${esc(runText)}.${w.item ? ` Get it at ${esc(itemWhereText(w.item, P))}.` : ''}${when}</p>`;
      })() : '');
    // (v69) a branching evolution it can't reach yet (Rockruff at Lv 25): which form to go for, and why
    const br = ch.branch;
    const brHTML = !br ? '' : (() => {
      const fN = to => { const n = E.sp(to).n; return n === 'Lycanroc' ? 'Lycanroc (Midday)' : n.replace(/-(\w+)$/, ' ($1)'); };
      const bf = br.majors.length > 2 ? `the ${br.majors.length} big fights from Lv ${br.lv} on` : br.majors.map(i => D.bosses[i].n).join(' and ');
      const t = br.opts[0], n2 = br.opts[1];
      const even = n2 && Math.abs(t.gain - n2.gain) < 0.15 && Math.abs(t.total - n2.total) < 0.5;
      const fills = uniq(t.fills);
      const why = t.gain > 0.05 ? `+${t.gain.toFixed(1)} across ${esc(bf)}${bossNames(t).length ? `, most against ${esc(listAnd(bossNames(t)))}` : ''}${fills.length ? `, answers ${esc(fills.slice(0, 3).join(', '))}, which the rest of your team and box don't` : ''}`
        : `the strongest of them against ${esc(bf)}`;
      const how = uniq(t.ways.map(w => w.how)).join(', or ');
      const timed = t.ways.some(w => w.method === 28);
      return `<p class="small" style="margin:0"><b>When ${esc(m.nick || sp.n)} evolves at Lv ${br.lv}, go with ${esc(fN(t.to))}</b>: ${why}.${even ? ` ${esc(fN(n2.to))} comes out about as well, so pick the one you like.` : ''}</p>
        <p class="small" style="margin:0">How: ${esc(how.replace(/^Level/, 'level'))}.${timed ? ` Set the time before it reaches Lv ${br.lv}, Rare Candies included: it becomes whichever form the time says.` : ''}</p>
        <div class="answers">${br.opts.map((o, k) => `<div class="answer"><div class="top">${icon(o.to)}<b>${esc(fN(o.to))}</b>${k === 0 ? '<span class="tag">Best for your team</span>' : ''}</div>
          <span class="small">${esc(uniq(o.ways.map(w => w.how)).join(', or '))}</span>
          <span class="small muted">${o.gain > 0.05 ? `+${o.gain.toFixed(1)} across ${esc(bf)}` : `your team and box already cover what it would add across ${esc(bf)}`} · ${o.total.toFixed(0)} matchup points</span>${typeLine(o.to)}</div>`).join('')}</div>`;
    })();
    const laterRest = br ? [] : ch.later;
    return `${head}<div class="answers">${ch.opts.map(row).join('')}</div>${brHTML}
      ${laterRest.length ? `<p class="small muted" style="margin:0">Later: ${esc(uniq(laterRest.map(w => `${E.sp(w.to).n} (${w.how})`)).join('; '))}.</p>` : ''}
      <p class="note" style="margin:0">Judged like a catch: each form against the exact teams of ${esc(runText === fights ? fights : `${runText} (${listAnd(run.slice(0, 3).map(i => D.bosses[i].n))}${runN > 3 ? ` through ${D.bosses[run[runN - 1]].n}` : ''})`)}, each at its level cap, with ${esc(m.nick || sp.n)}'s nature, its moves, what it learns by then and your TMs, counting what it wins or saves that the rest of your team and box don't. Evolving keeps its moves; what it learns by level from then on is the new form's.</p>`;
  }
  /** The next big fights (badges, milestones, the Elite Four), one per fight: the version your run meets. */
  function nextMajors(n) {
    const out = [], seen = new Set();
    for (const i of ADV.upcomingMajor(nextBoss(), n * 4)) {
      const g = FLOW.groupOf(i), k = g ? g.first : i;
      if (seen.has(k)) continue;
      seen.add(k); out.push(g ? fightOf(g) : i);
      if (out.length >= n) break;
    }
    return out;
  }
  /** Use an item on it (or say it evolved another way): the game's scene, then its new moves. */
  async function evolveWith(m, to, item) {
    if (!(await evolveScene(m, to))) return false;
    m.noEvo = false; evolveMon(m, to);
    if (item && (S.run.bag || []).includes(item)) { S.run.bag = S.run.bag.filter(x => x !== item); await store.saveRun(); }
    for (const id of movesAt(m.s, 0)) await offerMove(m, id, 'on evolving');
    await store.saveMon(m);
    return true;
  }

