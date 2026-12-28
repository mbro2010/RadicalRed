/* Nuzlocke Coach UI (5 of 14): the Team screen: stats, TMs, held items, per-Pokemon advice.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- TEAM ----------------
  // ---------------- stats as the game shows them: base, level, IVs, EVs, nature ----------------
  const STATS6 = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const STAT_FULL = { hp: 'HP', atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };
  function statOf(k, base, lv, iv, ev, nat) {
    const core = Math.floor((2 * base + iv + Math.floor(ev / 4)) * lv / 100);
    if (k === 'hp') return base === 1 ? 1 : core + lv + 10;
    const n = D.natures[nat] || {};
    return Math.floor((core + 5) * (n.u === k ? 110 : n.d === k ? 90 : 100) / 100);
  }
  const ivOf = m => (Array.isArray(m.iv) && m.iv.length === 6 ? m.iv : [31, 31, 31, 31, 31, 31]);
  const evOf = m => (Array.isArray(m.ev) && m.ev.length === 6 ? m.ev : [0, 0, 0, 0, 0, 0]);
  function monStats(m, lv) {
    const b = E.sp(m.s).s, iv = ivOf(m), ev = evOf(m);
    return Object.fromEntries(STATS6.map((k, i) => [k, statOf(k, b[i], lv || m.lv, iv[i], ev[i], m.nat)]));
  }
  /** The IVs (a range at low levels) and EVs that give the stats your game shows; null for a stat nothing explains. */
  function readStats(m, shown) {
    const b = E.sp(m.s).s;
    return STATS6.map((k, i) => {
      const v = shown[i];
      if (!(v > 0)) return null;
      const ok = [];
      for (let iv = 0; iv <= 31; iv++) if (statOf(k, b[i], m.lv, iv, 0, m.nat) === v) ok.push(iv);
      if (ok.length) return { lo: ok[0], hi: ok[ok.length - 1], ev: 0 };
      for (let ev = 4; ev <= 252; ev += 4) if (statOf(k, b[i], m.lv, 31, ev, m.nat) === v) return { lo: 31, hi: 31, ev };   // EVs from battles
      return null;
    });
  }
  /** Keep what the stats say: IVs in the middle of what fits (narrowed by earlier entries), EVs, and the numbers themselves. */
  function setStats(m, shown) {
    const fit = readStats(m, shown);
    if (fit.some(x => !x)) return fit;
    const prev = m.statsAt && m.statsAt.ivr;
    const ivr = fit.map((x, i) => {
      if (prev && prev[i] && !x.ev) { const lo = Math.max(x.lo, prev[i][0]), hi = Math.min(x.hi, prev[i][1]); if (lo <= hi) return [lo, hi]; }
      return [x.lo, x.hi];
    });
    m.iv = ivr.map(([lo, hi]) => Math.round((lo + hi) / 2));
    m.ev = fit.map(x => x.ev);
    m.statsAt = { lv: m.lv, s: m.s, st: shown.slice(), ivr };
    m.ivGuess = false;
    return fit;
  }
  /** Where its IVs come from, in words. */
  function ivSource(m) {
    if (m.statsAt) return `From your game's numbers at Lv ${m.statsAt.lv}.`;
    // Minimal Grinding (on in Hardcore too: its script sets both flags) gives every Pokemon you get perfect IVs and no EVs
    // (the game's code: 0x090786C0 and 0x090945F6)
    if (m.ivGuess) return 'Perfect IVs and no EVs (Minimal Grinding), except Speed: estimated from who moved first in a battle.';
    return 'Perfect IVs (31) and no EVs: Minimal Grinding, which Hardcore turns on too, gives every Pokémon you get these, so these numbers match your game.';
  }

  function monCard(m) {
    const s = E.sp(m.s); const ab = E.abilityInfo(m.ab);
    const moves = (m.mv || []).map(id => moveChip(id, E.isBanned(id, s.g) ? 'banned in Hardcore' : '')).join('');
    const over = m.lv > capNow() ? `<span class="tag ban">above cap ${capNow()}</span>` : '';
    const moveTo = m.box === 'party' ? 'box' : 'party';
    const evo = evoSummary(m.s);
    return `<div class="card" data-key="${esc(m.key)}">
      <div class="slot">${icon(m.s, 'x2')}<div class="who"><b>${esc(monName(m))}</b><div class="row" style="gap:6px">${typesHTML(s.t)}<span class="lv">Lv ${m.lv}</span>${over}${m.box === 'dead' ? '<span class="tag ban">fainted</span>' : ''}</div></div></div>
      <dl class="kv"><dt>Ability</dt><dd>${esc(m.ab || '—')}${ab.x ? ' <span class="tag">Radical Red ability</span>' : ''}${m.ab && E.hardcoreAbility(m.ab, m.s) !== m.ab ? ` <span class="tag ban">Hardcore: ${esc(E.hardcoreAbility(m.ab, m.s))}</span>` : ''}</dd>
        <dt>Item</dt><dd>${esc(E.itemName(m.it) || '—')}</dd><dt>Nature</dt><dd>${esc(natureText(m.nat))}</dd>${m.met ? `<dt>Caught</dt><dd>${esc(m.met)}</dd>` : ''}
        ${evo.length ? `<dt>Evolves</dt><dd>${evo.map(esc).join('<br>')}</dd>` : ''}</dl>
      <div class="moves">${moves || '<span class="muted small">No moves entered</span>'}</div>
      ${m.box === 'dead' ? '' : `<div class="row">
        <button class="btn small primary" data-act="mon">Level &amp; advice</button>
        <button class="btn small" data-act="edit">Edit</button>
        <button class="btn small" data-act="advice">Move plan</button>
        <button class="btn small" data-act="move" ${m.box !== 'party' && party().length >= 6 ? 'disabled title="Your party is full"' : ''}>To ${moveTo}</button>
        <button class="btn small ghost" data-act="faint">Fainted…</button>
      </div>`}
      ${m.box === 'dead' ? `<div class="row"><button class="btn small" data-act="edit">Edit</button><button class="btn small ghost" data-act="delete">Delete…</button></div>` : ''}
    </div>`;
  }
  function renderTeam() {
    const p = party(), box = S.roster.filter(m => m.box === 'box'), dead = S.roster.filter(m => m.box === 'dead');
    let html = '';
    if (S.example) html += `<div class="banner">This is an example team so you can see how the Coach works. Nothing here is saved. Add your first Pokémon to start your own.</div>`;
    if (!S.roster.length) {
      html += `<div class="empty"><h2>Add the Pokémon you have</h2>
        <p class="small" style="max-width:46ch;margin:0">Enter each Pokémon as you catch it: species, level, nature, ability, item and moves. The Coach then plans every Hardcore boss fight with them: lineup, lead and every turn.</p>
        <div class="row" style="justify-content:center"><button class="btn primary" data-act="add">Add a Pokémon</button><button class="btn" data-act="import">Import save file</button><button class="btn" data-act="example">Try an example team</button></div></div>`;
      main.innerHTML = html; wireTeam(); return;
    }
    if (!S.example && S.roster.length && !alive().length) html += `<div class="banner" style="display:grid;gap:8px"><b>Every Pokémon you had has fainted: that's a wipe.</b><span>Save this run to your history and start fresh in one step.</span><div><button class="btn primary" data-act="endrun">End this run…</button></div></div>`;
    // the party menu, as the game lays it out: the lead on the left, the other five on the right
    html += `<section class="section"><div class="pm" role="group" aria-label="Your party">
        <div class="pm-grid">${partySlotHTML(p[0], 0)}<div class="pm-rest">${[1, 2, 3, 4, 5].map(k => partySlotHTML(p[k], k)).join('')}</div></div>
        <div class="pm-msg"><span class="pm-say">${p.length ? 'Choose a Pokémon.' : 'No Pokémon in your party. Move some from your box.'}</span>
          <span class="pm-btns"><button class="pm-btn" data-act="add">Add</button><button class="pm-btn" data-act="import">Import save</button></span></div>
      </div></section>`;
    // (v84) filler moves (Leer, Growl, Supersonic, Scary Face...) in the party: each one is a slot a real attack could use
    if (!S.example && ADV.filler) {
      const rows = p.map(m => ({ m, f: (m.mv || []).filter(id => E.mv(id) && ADV.filler(id) === 2) })).filter(r => r.f.length);
      if (rows.length) html += `<section class="section"><div class="head"><h2>Moves to swap out</h2><span class="note">${rows.length} Pokémon</span></div>
        <div class="card">${rows.map(r => `<div class="row" data-key="${esc(r.m.key)}"><span class="grow small"><b>${esc(monName(r.m))}</b> knows ${r.f.map(id => esc(E.mv(id).f)).join(', ')}, which rarely help in a boss fight.</span><button class="btn small" data-act="advice">What to learn</button></div>`).join('')}
        <p class="note" style="margin:0">Its nature &amp; moves page plans all four moves for the next big fights, then the nature that fits them.</p></div></section>`;
    }
    if (box.length) html += `<section class="section"><div class="head"><h2>PC box</h2><span class="note">${box.length} Pokémon · tap one to see it</span></div>
      <div class="pc">${box.map(m => `<button class="pc-mon" data-mon="${esc(m.key)}" aria-label="${esc(monName(m))}, level ${m.lv}">${icon(m.s)}<span>Lv${m.lv}</span>${m.it ? '<i class="pm-held"></i>' : ''}</button>`).join('')}</div></section>`;
    if (dead.length) html += `<section class="section"><div class="head"><h2>Graveyard</h2></div><div class="graveyard">${dead.map(m => `<div class="grave-slot">${graveHTML(m)}<span class="small muted">${esc(deathLine(m))}</span></div>`).join('')}</div>
      <details class="more"><summary>Edit the fallen (${dead.length})</summary><div class="section" style="margin-top:8px">${dead.map(monCard).join('')}</div></details></section>`;
    html += tmCaseHTML();
    html += bagHTML();
    main.innerHTML = html;
    wireTeam();
    wireTMCase();
    wireBag();
    main.querySelectorAll('[data-mon]').forEach(b => b.onclick = () => { const m = S.roster.find(x => x.key === b.dataset.mon); if (m) openMon(m); });
  }
  /** One slot of the party menu: icon (with a held-item mark), name, level, HP bar and HP. */
  function partySlotHTML(m, k) {
    if (!m) return `<div class="pm-slot pm-empty" aria-hidden="true"></div>`;
    const sp = E.sp(m.s), hp = monStats(m).hp;
    return `<button class="pm-slot${k === 0 ? ' pm-lead' : ''}" data-mon="${esc(m.key)}" aria-label="${esc(monName(m))}, level ${m.lv}${m.it ? ', holds ' + esc(E.itemName(m.it)) : ''}">
      <span class="pm-ico">${icon(m.s)}${m.it ? '<i class="pm-held"></i>' : ''}</span>
      <span class="pm-name">${esc(m.nick || sp.n)}</span>
      <span class="pm-lv">Lv${m.lv}${m.lv > capNow() ? ' <span class="pm-over">over cap</span>' : ''}</span>
      <span class="pm-hp"><b>HP</b><span class="pm-bar"><i></i></span></span>
      <span class="pm-hpn">${hp}/${hp}</span>
    </button>`;
  }
  // ---------------- TMs: the ones in your case, and the ones you pick up on the way ----------------
  // Radical Red's TMs are reusable (Brock: "A TM is good for multiple uses"): once you have one, every Pokemon that can
  // learn it can. Where and when each can first be had comes from the game's scripts and the world walk (flow.tmsBefore).
  let TMMEMO = { key: '', at: new Map() };
  function tmSources(stepK) {
    const key = JSON.stringify([modeNow(), S.run.beaten, S.run.route || [], S.run.skipped || []]);
    if (TMMEMO.key !== key) TMMEMO = { key, at: new Map() };
    if (!TMMEMO.at.has(stepK)) TMMEMO.at.set(stepK, FLOW && FLOW.tmsBefore ? FLOW.tmsBefore(stepK, S.run) : new Map());
    return TMMEMO.at.get(stepK);
  }
  /** TMs picked up or handed over at places you've been (shops aren't: you buy those), less any you unticked. */
  let HAVEMEMO = { key: '', have: null, auto: null, by: new Map() };
  function tmMemo() {
    const key = JSON.stringify([modeNow(), S.run.beaten, S.run.passed || [], S.run.skipped || [], S.run.route || [], S.run.at || null, S.run.tms || [], S.run.tmNo || [], Object.keys(S.run.enc || {}).length]);
    if (HAVEMEMO.key !== key) HAVEMEMO = { key, have: null, auto: null, by: new Map() };
    return HAVEMEMO;
  }
  function tmsAuto() {
    const M = tmMemo();
    if (M.auto) return new Set(M.auto);
    const no = new Set(S.run.tmNo || []), out = new Set();
    if (FLOW) for (const [t, x] of tmSources(runProgress().current)) if (x.via == null && x.how !== 'shop' && !no.has(t)) out.add(t);
    M.auto = out;
    return new Set(out);
  }
  /** The TMs you have now: the ones you ticked or a save gave, and the ones picked up on the way. */
  function tmsHave() {
    const M = tmMemo();
    if (!M.have) { const out = tmsAuto(); for (const t of S.run.tms || []) out.add(t); M.have = [...out].sort((a, b) => a - b); }
    return M.have.slice();
  }
  /** (v86) The game's TM Case while it runs is the truth, as a save's is when you load one (coach/extras.js): every TM in
   *  it counts as yours, and a TM the Coach thought you'd picked up on the way but the case doesn't have is one you
   *  missed. inCase: a Set of TM indexes (v138: empty too). exact (v158): the TMs your run has and the case doesn't go too.
   *  Saves the run only when something changed. */
  let TMCASE_SIG = null;
  function syncTMCase(inCase, exact) {
    // (v138) and again when the Coach would count another TM as picked up (a new place reached) or the run is another one:
    // the case hadn't changed, so those guesses stayed
    const auto = [...tmsAuto()], sig = [S.run.no || 1, [...inCase].sort((a, b) => a - b).join('.'), auto.sort((a, b) => a - b).join('.'), (S.run.tms || []).join('.'), exact ? 1 : 0].join('|');
    if (sig === TMCASE_SIG) return false;
    TMCASE_SIG = sig;
    S.run.tmCaseAt = Date.now();
    const tms = [...new Set((exact ? [] : S.run.tms || []).concat([...inCase]))].sort((x, y) => x - y);
    const no = auto.filter(t => !inCase.has(t)).concat((S.run.tmNo || []).filter(t => !inCase.has(t))).filter((t, k, a) => a.indexOf(t) === k).sort((x, y) => x - y);
    if (tms.join('.') === (S.run.tms || []).join('.') && no.join('.') === (S.run.tmNo || []).join('.')) return false;
    S.run.tms = tms; S.run.tmNo = no;
    try { store.saveRun(); } catch (e) { /* saved with the next change */ }
    return true;
  }
  /** The TMs advice may use for a fight (boss index): yours, and the ones you can get right now, shops included.
   *  (Dec 14, v66) It suggested TMs from a city you couldn't reach yet. A TM that only opens further along waits
   *  (tmOpens says when), whichever fight it is for. */
  function tmsByFight(bi) {
    const M = tmMemo();
    if (!M.by.has('now')) {
      const out = new Set(tmsHave());
      if (FLOW) for (const [t, x] of tmSources(runProgress().current)) if (x.via == null) out.add(t);
      M.by.set('now', [...out].sort((a, b) => a - b));
    }
    return M.by.get('now').slice();
  }
  /** Where a TM you can get now but don't have is: "buy it in Pewter City", "a gift in ...", "pick it up on ...". */
  function tmOnWay(t) {
    const x = FLOW ? tmSources(runProgress().current).get(t) : null;
    if (!x || x.via != null) return '';
    const area = x.area || '';
    return x.how === 'shop' ? `buy it${area ? ' in ' + area : ''}` : x.how === 'gift' ? `a gift${area ? ' in ' + area : ''}` : `pick it up${area ? (/^Route \d/.test(area) ? ' on ' : ' in ') + area : ''}`;
  }
  /** (v66) When a TM you can't get yet opens: "opens after Misty", or after the optional fight it waits on.
   *  '' when you can get it now or the world data doesn't say. */
  function tmOpens(t) {
    const need = FLOW && FLOW.tmNeeds ? FLOW.tmNeeds(t, runProgress().current, S.run) : null;
    if (!need || !need.length) return '';
    const id = need[need.length - 1], bi = D.bosses.findIndex(x => x.id === id);
    if (bi < 0) return '';
    const b = D.bosses[bi], g = FLOW.groupOf(bi);
    return `opens after ${g && g.ms ? b.n : `${b.cls} ${b.n}${b.loc ? ' (' + b.loc[0] + ')' : ''}`}`;
  }
  /** Tick or untick a TM: an automatic one you untick is remembered as missed. */
  function setTM(t, on) {
    const set = new Set(S.run.tms || []), no = new Set(S.run.tmNo || []);
    if (on) { set.add(t); no.delete(t); } else { set.delete(t); if (tmsAuto().has(t) || tmSources(runProgress().current).has(t)) no.add(t); }
    S.run.tms = [...set].sort((a, b) => a - b); S.run.tmNo = [...no].sort((a, b) => a - b);
  }
  // ---------------- TM case: which TMs you own (move advice only uses these) ----------------
  function tmCaseHTML() {
    const auto = tmsAuto();
    const owned = new Set(tmsHave());
    return `<details class="more" id="tmcase" ${S.tmOpen ? 'open' : ''}><summary>TMs you have (${owned.size})</summary>
      <p class="note">${S.run.tmCaseAt ? 'Read from your TM Case while the game runs, so these are the TMs you really have.' : 'TMs lying around or handed over where you\'ve been are ticked for you (from the game\'s own scripts); untick any you missed, tick the ones you buy. While the game runs, your TM Case is read and replaces these guesses.'} Radical Red's TMs are reusable: one TM teaches every Pokémon that can learn it.</p>
      <label class="row small" style="flex-wrap:nowrap;gap:6px"><input type="checkbox" id="tutors" ${S.run.tutors ? 'checked' : ''}> <span>Also suggest move tutor moves (${'126'} tutors, read from the ROM; you still have to reach the tutor)</span></label>
      <input class="search" id="tm-filter" placeholder="Filter by move or number" style="margin:6px 0;width:100%">
      <div class="tmgrid">${D.tms.map((id, i) => {
        const m = E.mv(id); if (!m) return '';
        const label = i < 120 ? `TM${String(i + 1).padStart(2, '0')}` : `HM${String(i - 119).padStart(2, '0')}`;
        return `<label class="tm" data-q="${esc((label + ' ' + m.f).toLowerCase())}"><input type="checkbox" data-tm="${i}" ${owned.has(i) ? 'checked' : ''}><span class="num">${label}</span> <span>${esc(m.f)}${tmWhere(i) ? `<span class="note" style="display:block">${esc(tmWhere(i))}${auto.has(i) && !(S.run.tms || []).includes(i) ? ' · picked up on your way' : ''}</span>` : ''}</span>${E.isBanned(id, '') ? ' <span class="tag ban">banned</span>' : ''}</label>`;
      }).join('')}</div></details>`;
  }
  function wireTMCase() {
    const box = $('#tmcase'); if (!box) return;
    box.addEventListener('toggle', () => { S.tmOpen = box.open; });
    const tu = $('#tutors'); if (tu) tu.onchange = () => { S.run.tutors = tu.checked; ADV.setOptions({ tutors: tu.checked }); store.saveRun(); };
    const f = $('#tm-filter');
    f.addEventListener('input', () => { const q = f.value.trim().toLowerCase(); box.querySelectorAll('.tm').forEach(el => { el.hidden = q && !el.dataset.q.includes(q); }); });
    let t = null;
    box.querySelectorAll('[data-tm]').forEach(cb => cb.addEventListener('change', () => {
      setTM(+cb.dataset.tm, cb.checked);
      box.querySelector('summary').textContent = `TMs you have (${tmsHave().length})`;
      clearTimeout(t); t = setTimeout(() => store.saveRun(), 600);
    }));
  }
  // ---------------- held items you have (item advice only gives these) ----------------
  let HELD = null;
  function heldItems() {
    if (!HELD) HELD = Object.entries(D.items).filter(([id, x]) => x.c && tmOfItem(+id) == null && !/Ball$|Potion$|Revive|Heal$|Ether$|Elixir|Repel|Mail$|Fossil|Shard$|Nugget|Pearl$|Stardust|Mushroom|Wing$|Candy|Escape Rope|Flute$|Honey|Fresh Water|Soda Pop|Lemonade|Moomoo/.test(x.n))
      .map(([id, x]) => ({ id: +id, n: x.n })).sort((a, b) => a.n.localeCompare(b.n));
    return HELD;
  }
  function bagHTML() {
    const have = new Set(S.run.bag || []);
    const where = id => ((D.itemWhere || {})[id] || []).slice(0, 2).map(([a, how]) => `${a}${how !== 'found' ? ' (' + (HOW_LABEL[how] || how) + ')' : ''}`).join(', ');
    return `<label class="switch"><input type="checkbox" id="care-on" ${S.run.care ? 'checked' : ''}><span><b>I entered the care package code (SO2Toxic)</b><span class="note" style="display:block">Radical Red then hands you items at ${(D.care || []).length} checkpoints. The Coach suggests only what it has given you so far. (Woyaopp is the Rare Candy code: the youngster in Viridian City.)</span></span></label>
      ${S.run.care ? carePackagesHTML() : ''}
      <details class="more" id="bag" ${S.bagOpen ? 'open' : ''}><summary>Held items you have (${have.size})</summary>
      <p class="note">Tick the held items you own. Each fight then suggests which Pokémon should hold what.</p>
      <input class="search" id="bag-filter" placeholder="Filter items" style="margin:6px 0;width:100%">
      <div class="tmgrid">${heldItems().map(x => `<label class="tm" data-q="${esc(x.n.toLowerCase())}"><input type="checkbox" data-bag="${x.id}" ${have.has(x.id) ? 'checked' : ''}><span>${esc(x.n)}${where(x.id) ? `<span class="note" style="display:block">${esc(where(x.id))}</span>` : ''}</span></label>`).join('')}</div></details>`;
  }
  function wireBag() {
    const ai = $('#care-on'); if (ai) ai.onchange = async () => { S.run.care = ai.checked; CARE = null; flash(ai.checked ? 'Held-item tips now include the care package items you’ve got so far.' : 'Held-item tips now use only the items you’ve ticked.'); render(); await store.saveRun(); };
    const box = $('#bag'); if (!box) return;
    box.addEventListener('toggle', () => { S.bagOpen = box.open; });
    const f = $('#bag-filter');
    f.addEventListener('input', () => { const q = f.value.trim().toLowerCase(); box.querySelectorAll('.tm').forEach(el => { el.hidden = q && !el.dataset.q.includes(q); }); });
    let t = null;
    box.querySelectorAll('[data-bag]').forEach(cb => cb.addEventListener('change', () => {
      const id = +cb.dataset.bag; const set = new Set(S.run.bag || []);
      if (cb.checked) set.add(id); else set.delete(id);
      S.run.bag = [...set];
      box.querySelector('summary').textContent = `Held items you have (${S.run.bag.length})`;
      clearTimeout(t); t = setTimeout(() => store.saveRun(), 600);
    }));
  }
  /** Which of your Pokemon should hold which of your items for this fight: each item is tried on each Pokemon against the boss
   *  team (one-on-one matchups; Mega Stones as the Mega form), the best gains are assigned greedily, then the whole fight is
   *  simulated before and after. */
  // ---------------- per-Pokemon advice: nature and when to learn what ----------------
  function openAdvice(m) {
    document.body.style.overflow = 'hidden';
    sheet.hidden = false;
    sheet.innerHTML = `<div class="inner"><div class="row"><h2 class="grow">${esc(monName(m))}: nature &amp; moves</h2><button class="btn ghost" id="adv-close">Close</button></div><div class="empty">Testing natures and movesets against your next big fights…</div></div>`;
    const close = () => { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; };
    $('#adv-close').onclick = close;
    setTimeout(() => {
      const spec = specOf(m);
      const from = nextBoss();
      const tms = tmsHave();
      const na = ADV.natureAdvice(spec, from, tms, 3);
      // (v87) planned with the rest of your party, as Set up team does
      const mates = party().filter(x => x.key !== m.key).map(x => specOf(x));
      const mp = ADV.movePlan(spec, from, bi => tmsByFight(bi), 3, mates);
      const best = na.best, cur = na.current;
      const nat = i => natureText(i);
      const bossList = na.bosses.map(i => `${D.bosses[i].n} (cap ${D.bosses[i].cap})`).join(', ');
      const s = E.sp(m.s);
      let html = `<div class="inner"><div class="row"><h2 class="grow">${esc(monName(m))}: nature &amp; moves</h2><button class="btn ghost" id="adv-close">Close</button></div>
        <div class="card rec"><div class="lbl">Set its nature to</div><h3>${esc(nat(best.nat))}${best.nat === m.nat ? ' <span class="verdict v-safe">already set</span>' : ''}</h3>
          <p class="small" style="margin:0">${esc(na.reason)}${best.nat !== m.nat && cur ? ` Compared with ${esc(D.natures[m.nat].n)}: ${na.changes.length ? esc(na.changes.slice(0, 4).join('; ')) : 'fewer close calls, no matchup flips'}.` : ''}</p>
          <p class="note" style="margin:0">Tested against ${esc(bossList)}, at each fight's level cap with its best moves. Radical Red has a free Nature Change service, in the same menu as “Set Mon To Lvl Cap”.</p>
          <div class="chips">${na.ranked.map(r => `<span class="tag">${esc(D.natures[r.nat].n)} ${r.total.toFixed(1)}</span>`).join('')}</div></div>`;
      const evo = evoSummary(m.s);
      if (evo.length) {
        const lvEvo = (D.evo[m.s] || []).filter(([, method, param]) => [4, 8, 9, 10, 20, 21, 22, 23, 31, 32].includes(method) && param > m.lv);
        const when = lvEvo.map(([to, , param]) => {
          const by = na.bosses.find(i => D.bosses[i].cap >= param);
          return `${E.sp(to).n} at Lv ${param}${by != null ? ` (in time for ${D.bosses[by].n}, cap ${D.bosses[by].cap})` : ' (after the next big fights)'}`;
        });
        html += `<div class="card"><div class="lbl">Evolution</div><div class="small">${evo.map(esc).join('<br>')}</div>${when.length ? `<p class="note" style="margin:0">Next: ${esc(when.join('; '))}. Evolving changes its stats and moves, so check this page again afterwards.</p>` : ''}</div>`;
      }
      const rl = hasRelearner();
      const howTxt = (x, bi) => {
        if (x.tm != null) { const w = tms.includes(x.tm) ? '' : tmOnWay(x.tm, bi); return `with ${esc(x.how)}${tms.includes(x.tm) ? '' : w ? ` (${esc(w)})` : ' (not in your TM case yet)'}`; }
        if (x.lv != null && x.lv <= m.lv) return `(from the Move Relearner${rl ? ', in your party menu' : ', once you win his trial in Cerulean'}: ${x.lv ? `a Lv ${x.lv} move` : 'an evolution move'})`;
        if (x.lv != null) return `when it reaches Lv ${x.lv}`;
        if (x.tutor) return 'from a move tutor';
        return '(it knows it)';
      };
      html += `<section class="section"><h2>When to learn what</h2>${mp.steps.map(st => {
        const b = D.bosses[st.boss];
        const evolved = st.as !== m.s ? ` <span class="small muted">as ${esc(E.sp(st.as).n)}</span>` : '';
        return `<div class="card"><div class="mon-head"><span class="mon-name">Before ${esc(b.n)}${evolved}</span><span class="pill cap">cap ${st.cap}</span></div>
          <div class="moves">${st.set.map(x => moveChip(x.id, esc(x.how))).join('') || '<span class="muted small">No damaging moves available.</span>'}</div>
          ${st.add.length ? `<div class="small">${st.add.map(x => `Learn <b>${esc(E.mv(x.id).f)}</b> ${howTxt(x, st.boss)}`).join('<br>')}</div>` : '<div class="small muted">No change needed.</div>'}
          ${st.team ? `<div class="small">For your team: ${st.team.map(w => `<b>${esc(E.mv(w.add).f)}</b>${w.drop != null ? ` over ${esc(E.mv(w.drop).f)}` : ''}${w.foe ? `, so someone in your party handles ${esc(w.foe)}` : ''}`).join('; ')}.</div>` : ''}
          ${st.drop.length ? `<div class="small muted">Replace: ${st.drop.map(id => esc(E.mv(id).f) + (st.dead.includes(id) ? ' (does nothing in battle)' : ADV.filler && ADV.filler(id) === 2 ? ' (rarely helps in a boss fight)' : '')).join(', ')}</div>` : ''}</div>`;
      }).join('')}
        <p class="note" style="margin:0">${mates.length ? `Planned with the rest of your party (${mates.length}) as they are now: a move that covers a foe nobody else handles wins over one that only adds to what they already do. ` : ''}The best four for each fight from what it knows, every level-up move it has by then (${rl ? 'the Move Relearner is free and teaches any of them again' : 'the Move Relearner, won in the Cerulean trial, teaches old ones again for free'}) and your TMs, which you keep after teaching (Radical Red's TMs can be used again and again). A move that does nothing, like Splash, always goes.</p></section>`;
      const RM = ADV.runMoves(spec, from, () => tms, 3);
      if (RM.snaps.length) {
        html += `<section class="section"><h2>For the whole run</h2><div class="card">${RM.snaps.map(sn => `<div class="lbl">${esc(D.bosses[sn.boss].n)} (cap ${sn.cap})${sn.as !== m.s ? ` as ${esc(E.sp(sn.as).n)}` : ''}</div><div class="moves">${sn.set.map(x => moveChip(x.id, esc(x.how))).join('')}</div>`).join('')}
          ${RM.core.length ? `<p class="small" style="margin:0">Moves that keep coming back: <b>${RM.core.map(id => esc(E.mv(id).f)).join(', ')}</b>. They carry ${esc(s.n)} through the run, so keep them when you can.</p>` : ''}
          <p class="note" style="margin:0">Its best four at later big fights, from the moves it learns by then and your TMs.</p></div></section>`;
      }
      html += `<section class="section"><h2>Level-up moves still to come</h2><div class="card"><div class="moves">${mp.upcoming.length ? mp.upcoming.map(u => moveChip(u.id, `Lv ${u.lv}${u.banned ? ' · banned in Hardcore' : ''}`)).join('') : '<span class="muted small">None left.</span>'}</div>
        <p class="note" style="margin:0">When a level-up move is offered, the Coach says whether to take it. ${rl ? 'Skipping one costs nothing: the Move Relearner teaches it later.' : 'Skipping one isn\'t for good: the Move Relearner (the trial in Cerulean) teaches it later.'} If ${esc(s.n)} evolves, its move list changes, so check again after evolving.</p></div></section>`;
      const allTM = ADV.movePlan(spec, from, D.tms.map((_, i) => i), 3);
      const allRun = ADV.runMoves(spec, from, () => D.tms.map((_, i) => i), 3);
      const wanted = new Map();
      for (const stp of allTM.steps.concat(allRun.snaps)) for (const x of stp.set) if (x.tm != null && !tms.includes(x.tm) && !wanted.has(x.tm)) wanted.set(x.tm, { id: x.id, boss: D.bosses[stp.boss].n });
      if (wanted.size) html += `<section class="section"><h2>TMs worth getting</h2><div class="card">${[...wanted.entries()].map(([t, x]) => `<div class="small"><b>${tmName(t)} ${esc(E.mv(x.id).f)}</b> would make its best set for ${esc(x.boss)}${tmWhere(t) ? ` · <span class="muted">${esc(tmWhere(t))}${tmOpens(t) ? ', ' + esc(tmOpens(t)) : tmOnWay(t) ? ', you can get it now' : ''}</span>` : ' · <span class="muted">location not found in the map scripts</span>'}</div>`).join('')}
        <p class="note" style="margin:0">Where each TM is, read from the maps' scripts: items on the ground, hidden items, gifts and shops.</p></div></section>`;
      html += `<p class="note">Move advice uses ${tms.length} TM${tms.length === 1 ? '' : 's'} from your TM case. Tick TMs under Pokémon as you get them.</p></div>`;
      sheet.innerHTML = html;
      $('#adv-close').onclick = close;
    }, 30);
  }
  function wireTeam() {
    main.querySelectorAll('[data-act]').forEach(btn => btn.addEventListener('click', async () => {
      const act = btn.dataset.act;
      const card = btn.closest('[data-key]'); const m = card ? S.roster.find(x => x.key === card.dataset.key) : null;
      if (act === 'add') openEditor(null);
      else if (act === 'import') openImport();
      else if (act === 'endrun') openEndRun('wipe');
      else if (act === 'example') loadExample();
      else if (act === 'edit') openEditor(m);
      else if (act === 'mon') openMon(m);
      else if (act === 'advice') openAdvice(m);
      else if (act === 'move') { m.box = m.box === 'party' ? 'box' : 'party'; render(); await store.saveMon(m); }
      else if (act === 'faint') {
        btn.textContent = 'Confirm: mark as fainted'; btn.dataset.act = 'faint2'; btn.classList.add('primary');
        btn.addEventListener('click', async () => { m.box = 'dead'; m.died = { at: Date.now(), before: D.bosses[nextBoss()].n }; render(); funeral([m]); await store.saveMon(m); }, { once: true });
      } else if (act === 'delete') {
        btn.textContent = 'Confirm delete'; btn.dataset.act = 'delete2'; btn.classList.add('primary');
        btn.addEventListener('click', async () => { S.roster = S.roster.filter(x => x !== m); render(); await store.deleteMon(m.key); }, { once: true });
      }
    }));
  }
  function loadExample() {
    const find = n => D.species.find(s => s.n === n).i;
    const mvs = names => names.map(n => D.moves.find(m => m.f === n || m.n === n).i);
    const nat = n => D.natures.findIndex(x => x.n === n);
    S.example = true;
    S.roster = [
      { key: 'ex1', s: find('Squirtle'), lv: 16, nat: nat('Modest'), ab: 'Torrent', it: null, mv: mvs(['Water Gun', 'Bite', 'Rapid Spin', 'Water Pulse']), box: 'party' },
      { key: 'ex2', s: find('Pidgey'), lv: 15, nat: nat('Jolly'), ab: 'Keen Eye', it: null, mv: mvs(['Gust', 'Quick Attack', 'Tackle']), box: 'party' },
      { key: 'ex3', s: find('Mankey'), lv: 16, nat: nat('Adamant'), ab: 'Vital Spirit', it: null, mv: mvs(['Karate Chop', 'Low Kick', 'Fury Swipes']), box: 'party' },
      { key: 'ex4', s: find('Pikachu'), lv: 15, nat: nat('Timid'), ab: 'Static', it: null, mv: mvs(['ThunderShock', 'Quick Attack', 'Electro Ball']), box: 'party' },
    ];
    render();
  }

  // ---------------- keeping your team up to date: levels, new moves, evolutions, natures, held items ----------------
  const LEVEL_EVO = new Set([4, 8, 9, 10, 11, 12, 13, 20, 21, 22, 23, 31, 32]);
  /** Level-up moves a species learns at exactly this level (0: on evolving). */
  function movesAt(sid, lv) { const L = D.learn[sid]; return L ? [...new Set(L.l.filter(([l, id]) => l === lv && E.mv(id)).map(([, id]) => id))] : []; }
  /** What it can evolve into by leveling up to `lv` ([] if nothing). Some branch: day or night, male or female, Attack vs Defense. */
  function levelEvolutions(sid, lv) { return (D.evo[sid] || []).filter(([to, method, param]) => LEVEL_EVO.has(method) && param <= lv && E.sp(to)).map(([to, , , how]) => ({ to, how })); }
  function levelEvolution(sid, lv) { const l = levelEvolutions(sid, lv); return l.length ? l[0].to : null; }
  /** Which form it's evolving into: the only one, or the one the player saw (null: it didn't evolve). */
  async function whichEvolution(m, lv) {
    const opts = levelEvolutions(m.s, lv);
    if (opts.length < 2) return opts.length ? opts[0].to : null;
    const nm = m.nick || E.sp(m.s).n;
    const a = await ask(`<div class="cele-kicker">What? ${esc(nm)} is evolving!</div>
      <p class="small" style="margin:0">It can become ${opts.length === 2 ? 'either of these' : 'one of these'}. Which one is it turning into in your game?</p>
      <div class="evo-pick">${opts.map(o => `<button class="btn" data-answer="${o.to}">${icon(o.to, 'x2')}<span><b>${esc(E.sp(o.to).n)}</b><small>${esc(o.how)}</small></span></button>`).join('')}</div>
      <button class="btn ghost" data-answer="none">I stopped it</button>`);
    return a === 'none' ? null : +a;
  }
