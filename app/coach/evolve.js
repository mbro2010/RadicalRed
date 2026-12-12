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
      return { area, how, now: (k >= 0 && k <= P.current) || !!(S.run.enc || {})[area] };
    });
  }
  const haveItem = id => (S.run.bag || []).includes(id) || careState().now.has(id);
  /** Each species it can become, judged as a catch is (candidateValue): against the next two big fights, at the level
   *  cap, with its own nature, moves and your TMs, what it would win or save that the rest of your team doesn't (the
   *  gain), and its plain total for ties. Staying as it is, and evolving by level on its own, is one of the options.
   *  An evolution that needs a level it won't have by the first of those fights waits (`later`). */
  function evoChoices(m) {
    const ways = E.evoWays(m.s);
    if (!ways.length) return null;
    const majors = nextMajors(2);
    if (!majors.length) return null;
    const lvFirst = Math.max(m.lv, D.bosses[majors[0]].cap);
    const opts = [{ to: m.s, ways: [], stay: true }], later = [];
    for (const w of ways) {
      if (w.lv && w.lv > lvFirst) { if (!later.some(x => x.to === w.to)) later.push(w); continue; }
      const o = opts.find(x => x.to === w.to && !x.stay) || (opts.push({ to: w.to, ways: [] }), opts[opts.length - 1]);
      o.ways.push(w);
    }
    const slot = E.sp(m.s).a.indexOf(m.ab);
    for (const o of opts) {
      o.gain = 0; o.total = 0; o.fills = []; o.as = [];
      for (const bi of majors) {
        const b = D.bosses[bi], lv = Math.max(m.lv, b.cap);
        const as = o.stay && m.noEvo ? m.s : evolvedBy(o.to, lv), spA = E.sp(as);
        const f = ADV.fightScore(specOf(Object.assign({}, m, { s: as, lv, ab: spA.a[slot >= 0 ? slot : 0] || spA.a[0] })), bi, tmsByFight(bi));
        const base = teamAnswers(bi, m.key);
        f.per.forEach((x, k) => {
          const v = VSV[x.verdict] - x.risk, have = base[k] ? base[k].best : 0;
          if (v > have + 0.05) { o.gain += v - have; if (have < VSV.ok - 0.05 && v >= VSV.ok - 0.05) o.fills.push(x.foe); }
        });
        o.total += f.score; o.as.push(as);
      }
    }
    // a level-up evolution it reaches by these fights on its own is what staying gives
    const stay = opts[0];
    const rest = opts.filter(o => !o.stay && !(o.ways.every(w => w.auto) && o.as.join() === stay.as.join()));
    const ranked = [stay].concat(rest).sort((x, y) => (y.gain - x.gain) || (y.total - x.total));
    return { opts: ranked, majors, later };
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
    const stayName = o => { const last = o.as[o.as.length - 1]; return last !== m.s && E.sp(last) ? `Let it level up: ${E.sp(last).n} on its own` : `Keep it a ${sp.n}`; };
    const a = n => (/^[AEIOU]/.test(n) ? 'an ' : 'a ') + n;
    const itemLine = w => {
      if (!w.item) return '';
      if (haveItem(w.item)) return `<span class="small">You have ${esc(a(E.itemName(w.item)))}.</span>`;
      const src = itemSources(w.item, P);
      if (!src.length) return `<span class="small muted">${esc(E.itemName(w.item))}: not found in the game's maps.</span>`;
      const now = src.filter(x => x.now), soon = src.filter(x => !x.now);
      return `<span class="small ${now.length ? '' : 'muted'}">${esc(E.itemName(w.item))}: ${now.length ? `get one at ${esc(now.map(x => `${x.area} (${HOW_LABEL[x.how] || x.how})`).join(', '))}` : `later, at ${esc(soon.slice(0, 2).map(x => `${x.area} (${HOW_LABEL[x.how] || x.how})`).join(', '))}`}</span>`;
    };
    const row = (o, k) => {
      const name = o.stay ? stayName(o) : E.sp(o.to).n;
      const fills = uniq(o.fills);
      const why = o.gain > 0.05 ? `+${o.gain.toFixed(1)} against ${esc(fights)}${fills.length ? ` · answers ${esc(fills.slice(0, 3).join(', '))}${fills.length > 3 ? ` and ${fills.length - 3} more` : ''}, which the rest of your team doesn't` : ''}` : `adds nothing your team lacks against ${esc(fights)}`;
      const acts = o.stay ? '' : o.ways.filter(w => !w.auto).map(w => `<button class="btn small${o === top && clear ? ' primary' : ''}" data-evoway="${o.to}:${w.item || 0}">${w.item ? `I used ${esc(a(E.itemName(w.item)))}` : 'It evolved'}</button>`).join('');
      return `<div class="answer"><div class="top">${icon(o.stay ? o.as[o.as.length - 1] : o.to)}<b>${esc(name)}</b>${o === top && clear ? '<span class="tag">Best for your team</span>' : o.ready ? '' : '<span class="tag">Later</span>'}<span class="grow"></span>${acts}</div>
        ${o.stay ? '' : `<span class="small">${esc(o.ways.map(w => w.how).join(', or '))}</span>`}
        <span class="small muted">${why}</span>${o.stay ? '' : o.ways.map(itemLine).filter(Boolean).join('')}</div>`;
    };
    const wayOf = o => o.ways.find(w => !w.auto) || o.ways[0];
    const head = (!second ? (top.stay ? `<p class="small" style="margin:0"><b>${esc(stayName(top))} for now</b>: nothing you can do yet evolves it.</p>` : '')
      : clear ? `<p class="small" style="margin:0"><b>${top.stay ? esc(stayName(top)) + ' for now' : `Best for your team: ${esc(E.sp(top.to).n)}`}</b>${top.stay ? `: no evolution you can make now does more against ${esc(fights)}.` : ` (${esc(wayOf(top).how.replace(/^Use /, 'with ').replace(/^Level/, 'level'))}).`}</p>`
        : `<p class="small" style="margin:0">Against ${esc(fights)} these come out about even: pick the one you like.</p>`)
      + (better ? (() => {
        const w = wayOf(better), src = w.item ? itemSources(w.item, P) : [];
        return `<p class="small" style="margin:0">${second ? 'Even better later' : 'Later'}: <b>${esc(E.sp(better.to).n)}</b> ${esc(w.how.replace(/^Use /, 'with ').replace(/^Level/, 'by leveling'))}${src.length ? ` (${esc(src[0].area)})` : ''}, +${better.gain.toFixed(1)} against ${esc(fights)}.</p>`;
      })() : '');
    return `${head}<div class="answers">${ch.opts.map(row).join('')}</div>
      ${ch.later.length ? `<p class="small muted" style="margin:0">Later: ${esc(uniq(ch.later.map(w => `${E.sp(w.to).n} (${w.how})`)).join('; '))}.</p>` : ''}
      <p class="note" style="margin:0">Judged like a catch: each form against ${esc(fights)}'s exact teams at the level cap, with ${esc(m.nick || sp.n)}'s nature, its moves, what it learns by then and your TMs, counting what it wins or saves that the rest of your team doesn't. Evolving keeps its moves; what it learns by level from then on is the new form's.</p>`;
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

