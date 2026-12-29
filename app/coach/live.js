/* Nuzlocke Coach UI (3 of 14): between battles, each turn, the Coach battling for you.
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). Data: rrdata.json (from the ROM). Math: engine.js + @smogon/calc. */
'use strict';
  // ---------------- between battles: new moves, natures and the next fight's plan ----------------
  // When the game offers a move (a level-up in battle or the evolution scene, a Rare Candy or a TM in the party menu,
  // the Move Relearner), the strip says whether to learn it and what to forget, and which answer that is in the game's
  // own questions. Natures: the one each Pokémon battles with comes from its stats (app/live.js); the team section says
  // which would do better, and while you talk to the Nature Change the strip says which to pick for whom. The next
  // fight's plan is made when you say so (v66: it asks "Ready to plan for X?"); the sheet lists what to set up for it and ticks each thing off as
  // the game shows it done.
  let MOVE_BY_NAME = null;
  /** A move by the name the game writes ("ThunderShock": 12 letters at most) or its full name. */
  function moveByName(n) {
    if (!MOVE_BY_NAME) {
      MOVE_BY_NAME = new Map();
      for (const m of D.moves) if (m && E.mv(m.i)) for (const k of [m.n, m.f]) if (k && !MOVE_BY_NAME.has(k.toLowerCase())) MOVE_BY_NAME.set(k.toLowerCase(), m.i);
    }
    return n ? MOVE_BY_NAME.get(String(n).toLowerCase()) : undefined;
  }
  const namesOf = g => { const sp = E.sp(g.s) || {}; return [g.nick, sp.g, sp.n].filter(Boolean).map(x => x.toLowerCase()); };
  const partyNamed = who => (who ? GL.party.filter(g => g && namesOf(g).includes(who.toLowerCase())) : []);
  /** The party Pokémon a line about a new move means: the one with that name; without a name (or with several of it),
   *  the one with four moves that doesn't know the move, the one that learns it at its level first. */
  function learnerFor(who, id) {
    const named = partyNamed(who);
    if (named.length === 1) return named[0];
    const can = (named.length ? named : GL.party.filter(Boolean)).filter(g => g.mv.length >= 4 && !g.mv.includes(id));
    const atLevel = can.filter(g => movesAt(g.s, g.lv).includes(id) || movesAt(g.s, 0).includes(id));
    return atLevel.length === 1 ? atLevel[0] : can.length === 1 ? can[0] : null;
  }
  function seenOffer(pid, id) { let s = GL.offered.get(pid); if (!s) GL.offered.set(pid, s = new Set()); s.add(id); }
  const firstSentence = s => { s = String(s || ''); const k = s.indexOf('. '); return k > 0 ? s.slice(0, k + 1) : s; };
  /** A Pokémon from the game the way the Coach's advice takes it: your run's entry for it (its key, whether you keep it
   *  from evolving) with the game's own numbers. atCap: as it will be at the level cap, evolved by level on the way (how
   *  the Pokémon screen weighs natures). */
  function liveSpec(g, atCap) {
    const r = S.roster.find(x => x.pid === g.pid);
    const m = Object.assign({}, r || {}, { key: r ? r.key : 'g' + g.pid, s: g.s, lv: g.lv, nat: g.nat, ab: g.ab, it: g.it || null,
      mv: g.mv.slice(), iv: g.iv.slice(), ev: g.ev.slice(), statsAt: (r && r.statsAt) || true });
    return specOf(atCap ? fightForm(m, capNow()) : m);
  }
  /** Move or nature advice in the background worker (the page works it out when workers can't). The run's next big
   *  fights go with it as the page has them: their order, caps and teams (the difficulty and the run's own order). */
  function adviceJob(fn, args) {
    const list = ADV.upcomingMajor(args.from, 999);
    const order = list[0] === args.from ? list : [args.from].concat(list), bosses = {};
    for (const bi of order) { const b = D.bosses[bi]; if (b) bosses[bi] = { cap: b.cap, party: b.party, dbl: !!b.dbl }; }
    const onPage = () => (fn === 'learn' ? ADV.learnAdvice(args.spec, args.id, args.from, args.opts) : fn === 'wants' ? ADV.tmWantsFor(args.specs, args.from, args.all) : ADV.natureAdvice(args.spec, args.from, args.tms || [], args.count || 3));
    return inWorker({ kind: 'advice', input: Object.assign({ fn, order, bosses, tutors: !!S.run.tutors }, args), opts: { mode: modeNow(), cleared: !!S.run.postgame } }, null, onPage);
  }

  /** A line of the game's text about a new move (LIVE.learnLine). fresh: the first look at this game, when an old line
   *  can still be in the buffer: then only the game's questions count, and only when your party agrees. */
  function onLearnText(k, src, fresh) {
    const L = GL.learn;
    if (k.kind === 'grew') { if (!fresh) for (const g of partyNamed(k.who)) GL.grew.set(g.pid, k.lv); return false; }
    if (k.kind === 'ask' || k.kind === 'delete?') {
      const id = moveByName(k.move); if (id == null) return false;
      if (L && L.id === id && !L.done) { if (GL.st) L.cb2 = GL.st.cb2; if (L.stage === 'ask') return false; L.stage = 'ask'; return true; }   // asked again (the battle asks in three lines; "no" goes back)
      const g = learnerFor(k.who, id);
      if (!g || g.mv.includes(id) || g.mv.length < 4) return false;
      seenOffer(g.pid, id);
      GL.learn = { pid: g.pid, who: gameName(g), s: g.s, id, mvBefore: g.mv.slice(), stage: 'ask', adv: null, src, at: Date.now(), forgot: null, done: null, doneAt: 0, cb2: GL.st ? GL.st.cb2 : null };
      adviseLearn(GL.learn, g);
      return true;
    }
    if (fresh) return false;
    if (k.kind === 'learned' || k.kind === 'skipped') {
      const id = moveByName(k.move); if (id == null) return false;
      for (const g of partyNamed(k.who)) seenOffer(g.pid, id);
      if (!L || L.done || L.id !== id) return false;
      if (k.forgot) L.forgot = moveByName(k.forgot);
      endLearn(L, k.kind);
      return true;
    }
    if (!L || L.done) return false;
    if (k.kind === 'which') { L.stage = 'forget'; return true; }
    if (k.kind === 'stop?') { if (k.move && moveByName(k.move) !== L.id) return false; L.stage = 'stop'; return true; }
    if (k.kind === 'forgot') { const f = moveByName(k.move); if (f == null || !L.mvBefore.includes(f)) return false; L.forgot = f; L.stage = 'forget'; return true; }
    return false;
  }
  async function adviseLearn(L, g) {
    try { L.adv = await adviceJob('learn', { spec: liveSpec(g), id: L.id, from: nextBoss(), opts: { relearner: hasRelearner() } }); }
    catch (e) { L.adv = { err: String((e && e.message) || e) }; }
    if (GL.learn === L) paintSoon(true);
  }
  /** A level-up move decision, kept with the run (the last 100): the move, what it knew, the Coach's advice with its why
   *  code and deciding fight, and what you did. The coach's own runs (Phase 3) tune its weights from these. */
  function logMoveChoice(s, lv, id, mvBefore, adv, did, forgot) {
    if (S.example) return;
    const a = adv && !adv.err ? adv : null;
    S.run.moveLog = (S.run.moveLog || []).concat([{ t: Date.now(), s, lv, id, mv: (mvBefore || []).slice(), learn: a ? !!a.learn : null,
      forget: a && a.forget != null ? a.forget : null, why: a && a.why ? a.why : null, boss: a && a.boss != null ? a.boss : null,
      did, forgot: forgot != null ? forgot : null }]).slice(-100);
    store.saveRun();
  }
  function endLearn(L, how) {
    L.done = how; L.doneAt = Date.now();
    const lg = GL.party.find(x => x && x.pid === L.pid);
    logMoveChoice(L.s, lg ? lg.lv : null, L.id, L.mvBefore, L.adv, how, L.forgot);
    const a = L.adv && !L.adv.err ? L.adv : null, nm = esc(L.who), mn = esc(mvName(L.id));
    let txt;
    if (how === 'learned') {
      txt = `${nm} learned ${mn}${L.forgot != null ? ` and forgot ${esc(mvName(L.forgot))}` : ''}.`;
      if (a && !a.learn) txt += ' The Coach would have kept its moves (the Move Relearner can bring them back).';
      else if (a && a.forget != null && L.forgot != null && a.forget !== L.forgot) txt += ` The Coach’s pick to forget was ${esc(mvName(a.forget))}.`;
    } else {
      txt = `${nm} didn’t learn ${mn}.`;
      if (a && a.learn) txt += hasRelearner() === false ? ' The Move Relearner (the trial in Cerulean) can teach it later.' : ' The Move Relearner can still teach it.';
    }
    if (L.auto) txt = 'The Coach’s pick: ' + txt;   // (v79) picked by the Coach while it levelled
    addNote(txt, null);
  }
  /** A new move learned or given up without the line that says so (a party look comes first, or the line went by). */
  function checkLearnDone() {
    const L = GL.learn; if (!L || L.done) return;
    const g = GL.party.find(x => x && x.pid === L.pid);
    if (g && g.mv.includes(L.id)) { if (L.forgot == null) L.forgot = L.mvBefore.find(id => !g.mv.includes(id)); if (L.forgot === undefined) L.forgot = null; endLearn(L, 'learned'); paintSoon(true); }
    else if (!g || (Date.now() - L.at > 180000 && !stillAsking(L))) { GL.learn = null; paintSoon(true); }
  }
  /** The game's message is still its question about this move (you can leave it waiting as long as you like). */
  function stillAsking(L) {
    return [GL.textNow, GL.ftextNow].some(s => { const k = s ? LIVE.learnLine(s) : null; return !!k && ['ask', 'delete?', 'stop?', 'which'].includes(k.kind) && (!k.move || moveByName(k.move) === L.id); });
  }
  /** Each party Pokémon's level and form, to notice a level-up the game didn't announce (a level set by a script). */
  // ---------------- (v89) the PokéVial: 6 heals from the skills menu, refilled when Nurse Joy heals you ----------------
  // The game's own count isn't read (where Radical Red keeps it is unknown here), so the Coach counts: a heal of the
  // whole party out in the world, with no Nurse Joy talk around it, is one use; Nurse Joy's heal fills it back to 6.
  // A heal it can't tell apart (one Pokémon healed) isn't counted: the sheet has − and + to set it right.
  const VIAL_MAX = 6;
  const CENTER_RE = /take your pok[eé]mon for a few seconds|restored your pok[eé]mon to full health|hope to see you again/i;
  function vialOf() { const v = S.run.vial; return v && typeof v === 'object' ? v : null; }
  function vialSet(o) {
    const v = S.run.vial = Object.assign({ has: false, left: VIAL_MAX, at: null }, vialOf() || {}, o);
    v.left = Math.max(0, Math.min(VIAL_MAX, v.left | 0));
    if (typeof store !== 'undefined' && store.saveRun) store.saveRun();
    return v;
  }
  /** How many Pokémon a party read healed to full at once, when it leaves the whole party at full HP with no status
   *  (0 otherwise). Only Pokémon in both reads count, so taking one out of the PC isn't a heal. */
  function partyHealed(before, after) {
    if (!before || !after) return 0;
    const was = new Map(before.filter(g => g && g.pid != null).map(g => [g.pid, g]));
    let n = 0, both = 0;
    for (const g of after) {
      if (!g || !g.maxHp) continue;
      if (g.hp !== g.maxHp || g.status) return 0;
      const p = was.get(g.pid);
      if (!p || !p.maxHp) continue;
      both++;
      if (p.hp < p.maxHp || p.status) n++;
    }
    return both ? n : 0;
  }
  /** A party read out in the world: two or more Pokémon healed at once is Nurse Joy or the PokéVial (liveTick decides). */
  function noteHeal(before, after) {
    if (partyHealed(before, after) >= 2) GL.healAt = Date.now();
  }
  /** Nurse Joy talking: her heal fills the PokéVial. */
  function noteCenter(s) {
    if (!CENTER_RE.test(s || '')) return false;
    GL.centerAt = Date.now();
    const v = vialOf();
    if (v && v.has && v.left < VIAL_MAX) { vialSet({ left: VIAL_MAX, at: Date.now() }); flash('Nurse Joy refilled your PokéVial: 6 heals.'); return true; }
    return false;
  }
  /** A whole-party heal 12 seconds old with no Nurse Joy talk within 40 seconds of it: the PokéVial. */
  function settleHeal(now) {
    const at = GL.healAt;
    if (!at || now - at < 12000) return false;
    GL.healAt = 0;
    if (GL.centerAt && Math.abs(GL.centerAt - at) < 40000) return false;
    const v = vialOf(), left = Math.max(0, (v && v.has ? v.left : VIAL_MAX) - 1);
    vialSet({ has: true, left, at });
    flash(left ? `PokéVial used: ${left} of ${VIAL_MAX} heals left.` : 'That was the PokéVial’s last heal: a Pokémon Center refills it.');
    return true;
  }
  /** "PokéVial: 4 of 6 heals left", or null when you don't have it yet. */
  function vialLine() {
    const v = vialOf();
    if (!v || !v.has) return null;
    return v.left ? `PokéVial: ${v.left} of ${VIAL_MAX} heals left (skills menu)` : 'PokéVial empty: a Pokémon Center heals you and refills it';
  }
  function watchLevels() {
    for (const g of GL.party) {
      if (!g || isLoaner(g)) continue;
      const prev = GL.levels.get(g.pid);
      GL.levels.set(g.pid, { s: g.s, lv: g.lv });
      if (prev && g.lv > prev.lv && g.s === prev.s) { const pid = g.pid, from = prev.lv; setTimeout(() => missedMoves(pid, from), 2500); }
    }
    checkLearnDone();
  }
  /** Levels gained without the game announcing them (and so without offering their moves): the level-up moves it went
   *  past, with the Coach's word on the best one (the Move Relearner teaches them). */
  async function missedMoves(pid, fromLv) {
    const g = GL.party.find(x => x && x.pid === pid);
    if (!g || GL.battle || (GL.grew.get(pid) || 0) >= g.lv || (GL.learn && !GL.learn.done)) return;
    const seen = GL.offered.get(pid) || new Set(), missed = [];
    for (let lv = fromLv + 1; lv <= g.lv; lv++) for (const id of movesAt(g.s, lv)) if (!g.mv.includes(id) && !seen.has(id) && !missed.includes(id)) missed.push(id);
    if (!missed.length) return;
    for (const id of missed) seenOffer(pid, id);
    const spec = liveSpec(g), from = nextBoss();
    let best = null;
    for (const id of missed.slice(0, 6)) {
      let a = null;
      try { a = await adviceJob('learn', { spec, id, from, opts: { relearner: hasRelearner() } }); } catch (e) { a = null; }
      if (a && a.learn && (!best || (a.gain || 0) > (best.a.gain || 0))) best = { id, a };
    }
    const names = listAnd(missed.map(id => esc(mvName(id)))), nm = esc(gameName(g));
    const where = hasRelearner() === false ? 'once you win the Move Relearner (Cerulean)' : 'with the Move Relearner (party menu)';
    addNote(best ? `${nm} reached Lv ${g.lv} without being offered ${names}. Worth it: ${esc(mvName(best.id))}${best.a.forget != null ? ` for ${esc(mvName(best.a.forget))}` : ''}, ${where}.`
      : `${nm} reached Lv ${g.lv} without being offered ${names}. The Coach would keep its moves anyway.`, null);
  }
  function learnContext(L) {
    const g = GL.party.find(x => x && x.pid === L.pid), a = L.adv;
    const nm = esc(L.who), mn = esc(mvName(L.id)), ic = icon(g ? g.s : L.s);
    const fg = a && !a.err && a.forget != null ? esc(mvName(a.forget)) : '';
    const sheet = () => learnSheet(L) + (GL.battle ? battleSheet(GL.battle) : overworldSheet(GL.area ? D.areas.find(x => x.n === GL.area) : null));
    if (L.done) return { l1: L.done === 'learned' ? `📘 ${nm} learned <b>${mn}</b>${L.forgot != null ? ` · forgot ${esc(mvName(L.forgot))}` : ''}` : `📘 ${nm} didn’t learn ${mn}`, l2: '', icon: ic, sheet };
    if (!a) return { l1: `📘 ${nm} wants to learn <b>${mn}</b>`, l2: 'Weighing it against your next big fights…', icon: ic, tone: 'go', sheet };
    if (a.err) return { l1: `📘 ${nm} wants to learn <b>${mn}</b>`, l2: 'The Coach couldn’t weigh this move.', icon: ic, sheet };
    const l1 = a.learn ? `📘 Learn <b>${mn}</b>${fg ? `, forget <b>${fg}</b>` : ''}` : `📘 Skip <b>${mn}</b>: keep ${nm}’s moves`;
    // why, in a few words (the full reason is in the sheet)
    const why = a.short ? esc(a.short.charAt(0).toUpperCase() + a.short.slice(1)) : esc(firstSentence(a.reason));
    const say = L.stage === 'forget' ? (a.learn ? (fg ? `Pick ${fg} to forget.` : '') : 'Press B to keep its moves.')
      : L.stage === 'stop' ? (a.learn ? `Say NO, then YES${fg ? ` and pick ${fg}` : ''}.` : 'Say YES.')
      : (a.learn ? `Say YES${fg ? `, then pick ${fg}` : ''}.` : 'Say NO, then YES.');
    const next = { kicker: `${nm}’s new move`, big: say || (a.learn ? `Learn ${mn}` : `Skip ${mn}`), small: `${a.learn ? `Learn <b>${mn}</b>${fg ? `, forget <b>${fg}</b>` : ''}` : `Keep its moves`}: ${a.short ? esc(a.short) : esc(firstSentence(a.reason))}`, icon: ic, tone: 'go' };
    return { l1, l2: `${say} ${why}`.trim(), icon: ic, tone: 'go', sheet, next };
  }
  function learnSheet(L) {
    const a = L.adv;
    let h = `<section class="lc-sec"><h4>📘 ${esc(L.who)} ${L.done ? (L.done === 'learned' ? 'learned' : 'didn’t learn') : 'wants to learn'} ${esc(mvName(L.id))}</h4><div class="moves">${moveChip(L.id, 'new move')}</div>`;
    if (!a) h += '<p class="small muted">Weighing it against your next big fights…</p>';
    else if (a.err) h += '<p class="small">The Coach couldn’t weigh this move.</p>';
    else {
      h += `<p class="small"><b>${a.learn ? (a.forget != null ? `Learn it, forget ${esc(mvName(a.forget))}.` : 'Learn it.') : 'Skip it: keep the moves it has.'}</b> ${esc(a.reason || '')}</p>`;
      if (L.mvBefore.length) h += `<div class="lbl">Its moves now</div><div class="moves">${L.mvBefore.map(id => moveChip(id, a.learn && a.forget === id ? 'forget this' : 'keep')).join('')}</div>`;
    }
    return h + '</section>';
  }

  // ---- natures ----
  const NATURE = new Map();   // natureAdvice per Pokémon and fight: key -> { res (null while it's worked out), p }
  let natureQueue = Promise.resolve();
  const natureKey = (g, from) => JSON.stringify([modeNow(), from, capNow(), g.s, g.lv, g.ab, g.nat, g.mv, g.it || null, !!(S.roster.find(x => x.pid === g.pid) || {}).noEvo]);
  /** The Coach's nature advice for a party Pokémon: { res } (res null while the worker has it; one at a time). */
  function natureEntry(g) {
    const from = nextBoss(), key = natureKey(g, from);
    let e = NATURE.get(key);
    if (!e) {
      e = { res: null };
      NATURE.set(key, e);
      if (NATURE.size > 80) NATURE.delete(NATURE.keys().next().value);
      const spec = liveSpec(g, true), tms = tmsHave();
      e.p = natureQueue = natureQueue.then(() => adviceJob('nature', { spec, from, tms, count: 3 }))
        .then(res => { e.res = res; paintSoon(false); }, () => { e.res = { err: true }; });
    }
    return e;
  }
  /** A better nature for a party Pokémon over the next big fights: { nat, why, bosses } or null (keep it); undefined
   *  while the Coach works it out. */
  function natureTip(g) {
    const a = natureEntry(g).res;
    if (!a) return undefined;
    if (a.err || !a.best || ADV.natSame(a.best.nat, g.nat) || !D.natures[a.best.nat]) return null;
    return { nat: a.best.nat, why: a.changes && a.changes.length ? a.changes.slice(0, 2).join('; ') : a.reason, changes: a.changes || [], bosses: a.bosses || [] };
  }
  /** The nature to pick at the Nature Change: the plan's for the next fight when it changes one, else the best for the
   *  next big fights. null: keep it; undefined: still working it out. */
  function natureForChange(g) {
    const r = S.roster.find(x => x.pid === g.pid), res = nextPlan();
    const x = res && r && (res.setupBy || {})[r.key];
    if (x && !ADV.natSame(x.nat, x.natFrom)) return ADV.natSame(x.nat, g.nat) ? null : { nat: ADV.natAsk(x.nat), why: `the plan for ${res.boss}` };
    // (v93) one of the plan's six that the plan keeps as it is: keep it (a tip for later fights would fight the plan)
    if (res && r && res.lineup && res.roster && res.lineup.some(i => res.roster[i] && res.roster[i].key === r.key)) return null;
    const t = natureTip(g);
    return t && { nat: t.nat, why: t.why };
  }
  const bossNames = list => listAnd([...new Set(list.map(bi => (D.bosses[bi] || {}).n).filter(Boolean))]);
  /** When a Pokémon joins: a word on its nature once the Coach has worked it out (only when another one does better). */
  function natureNoteLater(g) {
    const e = natureEntry(g);
    Promise.resolve(e.p).then(() => {
      const t = natureTip(g);
      if (t) addNote(`${esc(gameName(g))} is ${esc(D.natures[g.nat].n)}: ${esc(D.natures[t.nat].n)} would do better against ${esc(bossNames(t.bosses))}${t.changes.length ? ` (${esc(t.changes.slice(0, 2).join('; '))})` : ''}. The Nature Change in Pokémon Centers is free.`, null);
    });
  }
  function natureTalkContext() {
    const party = GL.party.filter(Boolean), T = GL.natureTalk;
    if (T.kind === 'done') return { l1: '🔁 Nature changed', l2: 'The Coach reads the new one from your Pokémon’s stats.', icon: party[0] ? icon(party[0].s) : '', sheet: () => natureSheet() + overworldSheet(GL.area ? D.areas.find(x => x.n === GL.area) : null) };
    const tips = party.map(g => ({ g, t: natureForChange(g) }));
    const want = tips.filter(x => x.t), busy = tips.some(x => x.t === undefined);
    const l1 = want.length ? `🔁 Nature Change: ${want.slice(0, 3).map(x => `${esc(gameName(x.g))} → <b>${esc(D.natures[x.t.nat].n)}</b>`).join(' · ')}`
      : busy ? '🔁 Nature Change: the Coach is weighing your team’s natures…' : '🔁 Nature Change: keep your natures, they’re already the best ones';
    const l2 = want.length ? `${want.slice(0, 2).map(x => `${esc(D.natures[x.t.nat].n)}: ${esc(natureText(x.t.nat).replace(/^\S+ \((.*)\)$/, '$1'))}`).join(' · ')}${want.length < party.length ? ' · keep the rest' : ''}` : '';
    let NP = null; try { NP = nextPlan(); } catch (e) { NP = null; }
    const kick = NP && NP.boss ? `Nature Change for ${esc(NP.boss)}` : 'Nature Change';   // (v93) the planned fight's
    const next = want.length ? { kicker: kick, big: `${esc(gameName(want[0].g))}: pick <b>${esc(D.natures[want[0].t.nat].n)}</b>`, small: `${esc(natureText(want[0].t.nat))}${want.length > 1 ? ` · then ${want.slice(1, 3).map(x => `${esc(gameName(x.g))} → ${esc(D.natures[x.t.nat].n)}`).join(', ')}` : ''}`, icon: icon(want[0].g.s), tone: 'go' }
      : { kicker: kick, big: busy ? 'Weighing your team’s natures…' : 'Keep your natures', small: busy ? '' : 'They’re already the best ones for your next fights: say no.' };
    return { l1, l2, icon: want[0] ? icon(want[0].g.s) : party[0] ? icon(party[0].s) : '', tone: want.length ? 'go' : '', sheet: () => natureSheet() + overworldSheet(GL.area ? D.areas.find(x => x.n === GL.area) : null), next };
  }
  function natureSheet() {
    const party = GL.party.filter(Boolean); if (!party.length) return '';
    return `<section class="lc-sec"><h4>🔁 Natures</h4>${party.map(g => {
      const t = natureForChange(g);
      const now = `${esc(gameName(g))}: ${esc(natureText(g.nat))}`;
      return `<div class="lc-opt${t ? ' best' : ''}">${now}<br><small>${t === undefined ? 'Working it out…' : t ? `Change to <b>${esc(natureText(t.nat))}</b> for ${esc(t.why)}` : 'Keep it: no other nature does better in the next big fights.'}</small></div>`;
    }).join('')}<p class="small muted">The nature a Pokémon battles with is read from the stats your game shows.</p></section>`;
  }

  // ---- the next fight: a plan made on your yes, and what to set up for it ----
  /** The boss the strip and the plan are about: one in this area you haven't beaten, else the next on your path. */
  function planBoss() { return lockedFight() || planTargets()[0] || null; }
  /** (v93) Player's ask: "make it where it only plans one fight at a time". The fight you last planned stays the one the cards,
   *  the plan's checklist and the Nature Change are about, wherever you walk (into a town, a Center), until that fight
   *  is done: beaten, skipped, or behind you once you've beaten a level-cap boss since. Planning another fight moves
   *  it. null when there is none (the cards then go by where you are, as before). */
  function lockedFight() {
    const L = S.run && S.run.planLock; if (!L || !D || !D.bosses) return null;
    const b = D.bosses[L.bi];
    if (!b || lockDone(b, L)) {
      // (v94) the run log: why the plan let go of this fight
      if (typeof runLog === 'function') runLog('unlock', { f: b ? b.n : null, why: !b ? 'fight not found' : lockWhy(b, L) });
      S.run.planLock = null; return null;
    }
    if (b.route) b.cap = capNow();   // a route trainer is fought at the cap you're on (as wayIn has it)
    return b;
  }
  function lockDone(b, L) {
    const g = FLOW && !b.route ? FLOW.groupOf(b.i) : null, members = g ? g.members : [b.i];
    if (members.some(i => S.run.beaten.includes(i))) return true;
    if (b.route && (S.run.tr || {})[b.id]) return true;
    if ((S.run.skipped || []).includes(g ? g.first : b.i)) return true;
    return milestonesDone() > (L.k || 0);
  }
  function lockWhy(b, L) {
    const g = FLOW && !b.route ? FLOW.groupOf(b.i) : null, members = g ? g.members : [b.i];
    if (members.some(i => S.run.beaten.includes(i)) || (b.route && (S.run.tr || {})[b.id])) return 'beaten';
    if ((S.run.skipped || []).includes(g ? g.first : b.i)) return 'skipped';
    return 'a level-cap fight after it was beaten';
  }
  /** Lock the plan on fight bi (the Plan buttons; coach/plan.js runPlan). */
  function lockPlan(bi) {
    if (bi == null || !D.bosses[bi]) return;
    const was = S.run.planLock;
    if ((!was || was.bi !== bi) && typeof runLog === 'function') runLog('lock', { f: D.bosses[bi].n, from: was && D.bosses[was.bi] ? D.bosses[was.bi].n : undefined });
    S.run.planLock = { bi, k: milestonesDone(), at: Date.now() };
    if (typeof store !== 'undefined' && store.saveRun) store.saveRun();
  }
  /** Two fights are the same one: the same boss, or versions of it (the rival's teams). */
  function sameFight(i, j) {
    if (i === j) return true;
    const g = FLOW && FLOW.groupOf(i);
    return !!(g && g.members.includes(j));
  }
  /** The fights to get ready for, nearest first: a trainer here you can't walk past, the boss here, trainers you can't
   *  walk past on the way to your next boss, then that boss. */
  function planTargets() {
    const a = GL.area ? D.areas.find(x => x.n === GL.area) : null;
    const out = [];
    const add = b => { if (b && !out.includes(b)) out.push(b); };
    if (a) wayIn(a.n).forEach(add);
    if (a) bossesHere(a.n).forEach(add);
    areasToNext().forEach(n => wayIn(n).forEach(add));
    const nb = D.bosses[nextBoss()];
    if (nb && !nb.route) add(nb);
    return out;
  }
  /** Trainers in an area you can't walk past (their line of sight covers every way through; tools/route_trainers.py)
   *  that you haven't beaten, at this point of the game. */
  function wayIn(area) {
    const a = D.areas.find(x => x.n === area), tr = S.run.tr || {};
    const cap = capNow();
    // a route trainer is fought at your level cap now (as the run page's trainer fights do)
    return a ? trainersNow(a, cap).filter(b => b.way && !tr[b.id]).map(b => { b.cap = cap; return b; }) : [];
  }
  /** The areas on the run's path before the next boss (from the last fight before it). */
  function areasToNext() {
    if (!FLOW) return [];
    const g = FLOW.groupOf(nextBoss()), k = g ? FLOW.steps.findIndex(st => st.kind === 'fight' && st.g === g) : -1, out = [];
    for (let j = k - 1; j >= 0 && FLOW.steps[j].kind === 'areas'; j--) out.unshift(...FLOW.steps[j].areas);
    return out;
  }
  /** The plan for that boss, if it fits your team as it is now (with the boss's name, for words). */
  function nextPlan() {
    const b = planBoss(); if (!b) return null;
    const key = planKeyFor(b.i), res = key ? planNowFor(key) : null;
    return res ? Object.assign(res, { boss: b.n }) : null;
  }
  /** Plan the next fight in the background once your team has settled: on the Play screen, following your game, out of
   *  battle, about eight seconds after the last change to your team, and not more than once every 30 seconds. */
  function autoPlan() {
    // (Dec 14, v66) Player's ask: ask "Ready to plan for X?" and plan on their yes, not on its own. The cards ask (next/signal.js);
    // this only plans when S.autoPlan is switched on, which nothing does now.
    if (!S.autoPlan) return;
    if (!(PLAY && PLAY.inGame) || !following() || S.planning || GL.battle || (GL.learn && !GL.learn.done) || !GL.st || GL.st.phase !== 'overworld' || !alive().length) return;
    // the nearest fight without a plan for your team as it is (the first two: a trainer in the way, then the boss)
    const b = planTargets().slice(0, 2).find(x => { const k = planKeyFor(x.i); return k && !planNowFor(k); }); if (!b) return;
    const key = planKeyFor(b.i);
    const now = Date.now();
    if (GL.planWait.key !== key) { GL.planWait = { key, at: now, ran: GL.planWait.ran || 0 }; return; }
    if (now - GL.planWait.at < 8000 || now - GL.planWait.ran < 30000) return;
    GL.planWait.ran = now;
    const keep = S.planBoss;
    S.planBoss = b.i;
    runPlan(key, true).then(() => paintSoon(true));
    S.planBoss = keep;   // runPlan read it before its first wait
    paintSoon(true);
  }
  /** Once a second while the game runs (it sends nothing while you stand still): the plan that waits for your team to
   *  settle, a finished move prompt and the Nature Change talk going away, a move prompt that never finished. */
  function liveTick() {
    if (!GL.st || document.hidden) return;
    let now = false;
    autoPlan();
    if (GL.tmLess) tmCaseIn();   // (v158)
    boxTick();
    if (typeof olderTick === 'function') olderTick();   // (v158) coach/older.js
    const L = GL.learn;
    if (L && L.done && Date.now() - L.doneAt > 8000) { GL.learn = null; now = true; }
    else if (L && !L.done) checkLearnDone();
    const T = GL.natureTalk;
    if (T && Date.now() - T.at >= (T.kind === 'done' ? 10000 : 180000)) { GL.natureTalk = null; now = true; }
    if (settleHeal(Date.now())) now = true;
    if (now) paintSoon(true);
  }
  /** What to set up for a plan, each ticked off when the game shows it done: the plan's Pokémon in your party, its lead
   *  first, each one's held item, nature and moves as the plan gives them; and who's under the level cap. */
  function prepItems(res) {
    planGoal(res);
    const order = planOrder(res), set = res.setupBy || {}, src = res.sources || {};
    const byKey = new Map(S.roster.map(m => [m.key, m]));
    const six = order.map(k => byKey.get(k)).filter(Boolean);
    const inGame = m => (m && m.pid ? GL.party.find(g => g && g.pid === m.pid) || null : null);
    // (v142) k: whose step it is (its roster key), so the card can count by Pokémon (setupState, coach/setup.js)
    const items = [], nm = m => esc(planShort(m, res));   // (v119) by the form the plan has (Donphan, not the Phanpy it is now)
    const out = six.filter(m => !inGame(m));
    // (Dec 13) the PC swap names who: each one to take out and its box, and who in your party goes in to make room
    if (out.length) {
      const boxOf = m => { const g = m.pid ? (setupPc() || []).find(x => x.pid === m.pid) : null; return g && g.boxNo ? ` <small>(Box ${g.boxNo})</small>` : ''; };
      const sixPids = new Set(six.map(m => m.pid).filter(Boolean)), party = GL.party.filter(Boolean);
      const extra = party.filter(g => !sixPids.has(g.pid)), room = Math.max(0, party.length + out.length - 6);
      const away = !room || !extra.length ? '' : room >= extra.length ? `, and put ${listAnd(extra.map(g => `<b>${esc(gameName(g))}</b>`))} in the PC`
        : `, and put ${room} of ${listAnd(extra.map(g => `<b>${esc(gameName(g))}</b>`))} in the PC`;
      items.push({ ok: false, txt: `At the PC: take out ${listAnd(out.map(m => `<b>${nm(m)}</b>${boxOf(m)}`))}${away}`,
        short: `take ${listAnd(out.map(nm))} out of your PC`, ks: out.map(m => m.key) });
    } else items.push({ ok: true, txt: `Bring ${listAnd(six.map(nm))}` });
    const leads = [].concat(res.lead).map(i => res.roster[i] && byKey.get(res.roster[i].key)).filter(Boolean);
    if (!leads.length && six[0]) leads.push(six[0]);
    const front = GL.party.filter(Boolean).slice(0, leads.length).map(g => g.pid);
    if (leads.length) items.push({ ok: leads.every(m => m.pid && front.includes(m.pid)), txt: `Lead with ${listAnd(leads.map(m => `<b>${nm(m)}</b>`))} (${leads.length > 1 ? `the first ${leads.length}` : 'first'} in your party)`, ks: leads.map(m => m.key) });
    const mvKey = l => (l || []).slice().sort((p, q) => p - q).join('.');
    for (const m of six) {
      const x = set[m.key], g = inGame(m); if (!x) continue;
      // (v142) also what the plan keeps, when the game doesn't have it that way any more (a berry eaten since, a move or a
      // nature changed): before, only what the plan changes was looked at, and "all set up" stood with a held item gone
      if ((x.it || null) !== (x.itFrom || null) || (g && x.it && (g.it || null) !== x.it)) items.push({ k: m.key, ok: !!g && (g.it || null) === (x.it || null), txt: x.it ? `${nm(m)} holds <b>${esc(E.itemName(x.it) || '?')}</b>${src[m.key] ? ` <small>(${esc(src[m.key])})</small>` : ''}` : `${nm(m)} holds nothing <small>(its item goes to another)</small>` });
      if (x.nat != null && (!ADV.natSame(x.nat, x.natFrom) || (g && g.nat != null && !ADV.natSame(g.nat, x.nat)))) items.push({ k: m.key, ok: !!g && ADV.natSame(g.nat, x.nat), txt: `${nm(m)}: <b>${esc(D.natures[x.nat].n)}</b> nature <small>(${esc(natureText(x.nat).replace(/^\S+ \((.*)\)$/, '$1'))}; free at the Nature Change)</small>` });
      if (x.mv && x.mvFrom && mvKey(x.mv) !== mvKey(x.mvFrom)) {
        // (v95) one line for each move to teach, each ticked on its own: teaching one of two is progress, not a new team
        const gm = g ? g.mv || [] : [];
        const tch = (x.teach || []).length ? x.teach : x.mv.filter(id => !x.mvFrom.includes(id)).map(id => ({ id }));
        for (const t of tch) items.push({ k: m.key, ok: !!g && gm.includes(t.id) && (t.forget == null || !gm.includes(t.forget)), txt: `${nm(m)} learns <b>${esc(mvName(t.id))}</b>${t.forget != null ? ` over ${esc(mvName(t.forget))}${lostForGood(m, t.forget)}` : ''}${t.tm != null || t.lv != null || t.tutor || t.up ? ` <small>(${esc(teachHow(t))})</small>` : ''}`,
          short: `${nm(m)} learns ${esc(mvName(t.id))}${t.tm != null && !tmsHave().includes(t.tm) ? ` (${esc(teachHow(t))})` : ''}` });
      }
      // (v142) a move the plan keeps that it no longer knows
      // (v144) and one the Coach won't or can't teach it again (gone): on the Hardcore ban list it keeps to, or not among its
      // own moves. Before, "needs Howl back" stood there as a step to do, with no way to do it. (The game's own Move Relearner
      // did teach a Howl on one save: so it's the Coach that won't, never "the game can't")
      if (g) for (const t of goalMoves(res, m)) if (t.back && t.tm == null && t.lv == null) {
        const no = `${nm(m)} doesn’t have ${esc(mvName(t.id))} any more`;
        items.push({ k: m.key, ok: false, gone: 'mv', txt: `${no}, and the odds counted on it. ${E.isBanned(t.id, (E.sp(g.s) || {}).g) ? 'The Coach won’t teach it back: it’s on the Hardcore ban list' : 'The Coach has no way to teach it back now'}`, short: no });
      } else if (t.back) items.push({ k: m.key, ok: false, txt: `${nm(m)} needs <b>${esc(mvName(t.id))}</b> back${t.forget != null ? ` over ${esc(mvName(t.forget))}` : ''}${t.tm != null || t.lv != null ? ` <small>(${esc(teachHow(t))})</small>` : ''}`, short: `${nm(m)} needs ${esc(mvName(t.id))} back` });
    }
    // (v142) an item the odds counted on that you've run out of, with nothing as good in its place: nothing you can do about
    // it now (gone), and not as planned either, so nothing that counts these lines says "all set up"
    for (const m of six) {
      const x = set[m.key], want = x && x.itPlan; if (want == null || x.it === want) continue;
      const r = ADV.healRank(want, m), now = x.it == null ? -1 : ADV.healRank(x.it, m);
      if (r >= 0 && now >= 0 && now <= r) continue;
      const it = esc(E.itemName(want) || '?'), sw = x.it != null ? `, so it gets ${esc(E.itemName(x.it) || '?')}` : '';
      items.push({ k: m.key, ok: false, gone: want, who: nm(m), lack: `no ${it} left`, sub: x.it != null ? esc(E.itemName(x.it) || '?') : '', txt: `${nm(m)}: no <b>${it}</b> left${sw}. The odds counted on it`, short: `no ${it} left for ${nm(m)}${sw}` });
    }
    // (v119) the ones the plan levelled to the cap: a step of their own ("Set up my party" gives the Rare Candies), with
    // what each evolves into on the way; the rest under the cap, as before, only said
    const cap = capNow(), lvOf = m => (inGame(m) || m).lv, capped = res.capped || {};
    const lvlUp = six.filter(m => capped[m.key]);
    for (const m of lvlUp) {
      const c = capped[m.key], now = (E.sp((inGame(m) || m).s) || {}).n || '?', to = Math.min(c.lv, cap);
      items.push({ k: m.key, ok: lvOf(m) >= to, txt: `Level <b>${esc(monShort(m))}</b> to ${to}${c.s !== (inGame(m) || m).s ? ` <small>(${esc(now)} evolves into ${esc((E.sp(c.s) || {}).n || '?')})</small>` : ''} <small>(Rare Candies)</small>`,
        short: `level ${esc(monShort(m))} to ${to}` });
    }
    const under = six.filter(m => lvOf(m) < cap && !lvlUp.includes(m));
    if (under.length) items.push({ info: true, txt: `Under the level cap (${cap}): ${under.map(m => `${nm(m)} Lv ${lvOf(m)}`).join(', ')}` });
    return items;
  }
  /** (v142) What's open on that list: { todo: everything not as planned, next: the first thing you or the set-up can still
   *  do (null: none), short: what has run out, in words ('' when nothing has) }. */
  function prepOpen(items) {
    const todo = items.filter(x => !x.ok && !x.info), gone = todo.filter(x => x.gone);
    // (v144) the same thing out for several of them is said once: "no Sitrus Berry left for six of them", not six times
    const by = new Map(); for (const x of gone) { const k = x.lack || x.short; if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
    const say = xs => {
      if (xs.length < 2 || !xs[0].lack) return xs[0].short;
      const sub = xs.every(x => x.sub === xs[0].sub) ? xs[0].sub : '';
      return `${xs[0].lack} for ${xs.length > 3 ? `${['four', 'five', 'six'][xs.length - 4] || xs.length} of them` : listAnd(xs.map(x => x.who))}${sub ? `, so they get ${sub}` : ''}`;
    };
    return { todo, next: todo.find(x => !x.gone) || null, short: listAnd([...by.values()].map(say)) };
  }
  /** (v144) A move the Coach won't teach again once it's gone, in a few words behind it ('' for the rest). */
  const lostForGood = (m, id) => (m && E.isBanned(id, (E.sp(m.s) || {}).g) ? ' (on the Hardcore ban list, so the Coach won’t teach it back)' : '');

  // ---------------- each turn: the simulator's battle, built from the game ----------------
  /** The battle as the game has it right now, in the simulator: both teams (exact stats from the game's own values),
   *  who is out, HP, status, stat stages, held items, moves, weather, terrain and screens. null when it can't be built. */
  /** (v83) Whether battler k (who: side and team spot) is on its first turn out: true for the leads on turn 1, and for a
   *  Pokémon on the turn after it came in (by a switch, a pivot or a replacement). Fake Out and First Impression work only
   *  then, so a Fake Out user that came in mid-battle was never expected to use it (seen in a run). The turn being decided is the
   *  one whose prompt is up (no lines yet), else the next one. */
  function onFieldFirstTurn(B, k, who) {
    const deciding = B.prompt && !B.turnLines.length ? B.turn : B.turn + 1;
    B.inSince = B.inSince || {};
    const was = B.inSince[k];
    if (!was || was.who !== who) B.inSince[k] = { who, turn: deciding };
    return B.inSince[k].turn === deciding;
  }
  /** (v155) The binding move that holds this one, from the battle's text ("Dustox is hurt by Fire Spin!"), or null. */
  function bindName(B, m) {
    const own = m.side === 'p', key = E.plainName(m.name).slice(0, 10), lines = [].concat(B.lines || [], B.turnLines || []);
    for (let i = lines.length - 1; i >= 0; i--) {
      const x = /^(The (?:opposing|wild) )?(.+?) is hurt by (.+?)!$/.exec(lines[i]);
      if (x && !x[1] === own && E.plainName(x[2]).slice(0, 10) === key && BINDS.has(x[3])) return x[3];
    }
    return null;
  }
  const BINDS = new Set(['Bind', 'Wrap', 'Fire Spin', 'Clamp', 'Whirlpool', 'Sand Tomb', 'Magma Storm', 'Infestation', 'Snap Trap', 'Thunder Cage']);
  /** (v155) The game refused a switch this turn (the autopilot's: onPilot). */
  const refusedNow = B => !!(B && B.refused === B.turn && !(B.turnLines || []).length);
  /** (v162) What the text says is coming down on that side (fieldTimers), as the simulator keeps it: by the spot it hits.
   *  In a double the text doesn't name the spot, but the game counts the turns for each (soon). null: nothing coming. */
  function futureFor(sim, side, coming, soon) {
    if (!coming || !coming.length) return null;
    const from = side === 'p' ? 'a' : 'p', out = {}, k0 = side === 'p' ? 0 : 1, at = s => (soon || [])[k0 + 2 * s] || 0;
    for (const f of coming) {
      const free = [0, 1].slice(0, sim.doubles ? 2 : 1).filter(s => !out[s]); if (!free.length) break;
      const slot = free.find(s => at(s) === f.left), k = slot != null ? slot : free[0], key = E.plainName(f.name).slice(0, 10);   // the text cuts a name to 10 letters
      const by = sim[from].team.find(m => E.plainName(m.name).slice(0, 10) === key && m.moves.includes(f.move)) || sim[from].team.find(m => m.moves.includes(f.move));
      if (by) out[k] = { left: f.left, side: from, key: by.key, move: f.move, name: by.name };
    }
    return Object.keys(out).length ? out : null;
  }
  function gameBattle() {
    const st = GL.st, B = GL.battle;
    if (!st || !B) return null;
    const slotTo = [], pSpecs = [], aSpecs = [], party = [];
    const idx = (st.idx || [0, 0, 1, 1]).slice();
    const dbl = !!st.double && (st.nb || 2) >= 4;
    // (v83) a partner trainer on your side (Brendan with you against Archer and Ariana): its Pokémon aren't yours, so they
    // get no picks and are never a switch, and yours are named by the battle's own Pokémon, not by party order
    const mine = partnerSplit(dbl);
    GL.party.forEach((g, i) => { if (!g) return; slotTo[i] = pSpecs.length; const o = gameSpec(g, 'p', pSpecs.length); if (mine && !mine.has(g.pid)) { o.tr = 1; o.partner = true; } else if (mine) o.tr = 0; pSpecs.push(o); party.push(g); });
    GL.enemy.forEach((g, i) => aSpecs.push(gameSpec(g, 'a', i)));
    if (!pSpecs.length || !aSpecs.length) return null;
    // a battler of yours the party doesn't hold (the partner's, when the party read is your own): add it from the battle
    if (mine) for (const k of [0, 2]) {
      const bm = GL.mons[k]; if (!bm || !bm.s || !bm.pid) continue;
      const at = GL.party.findIndex(g => g && g.pid === bm.pid);
      if (at >= 0) { if (at !== idx[k]) idx[k] = at; continue; }
      const g = battlerAsMon(bm);
      const o = gameSpec(g, 'p', pSpecs.length); o.tr = 1; o.partner = true;
      slotTo[100 + k] = pSpecs.length; pSpecs.push(o); party.push(g); idx[k] = 100 + k;
    }
    const pPos = (dbl ? [idx[0], idx[2]] : [idx[0]]).map(i => (slotTo[i] != null ? slotTo[i] : -1));
    // (v64) their battlers by party slot: a partner trainer's Pokemon sit in slots 3-5, past a short first party
    const aPos = (dbl ? [idx[1], idx[3]] : [idx[1]]).map(i => (i == null ? -1 : LIVE.enemyAt(GL.enemy, i)));
    const pSlots = pPos.filter(i => i >= 0), aSlots = aPos.filter(i => i >= 0);
    if (!pSlots.length || !aSlots.length) return null;
    const w = st.wx || null, forGood = !!(w && (st.wxRaw & 0x154));   // rain, sand, sun or hail set for good (a map or an ability)
    const sim = SIM.newBattle(pSpecs, aSpecs, { doubles: dbl, lead: pSlots[0], weather: forGood ? w : null });
    for (const [side, slots] of [['p', pSlots], ['a', aSlots]]) {
      sim[side].team.forEach(m => { delete m.slot; });
      sim[side].slots = slots.slice();
      slots.forEach((i, k) => { sim[side].team[i].slot = k; });
    }
    // everyone: HP and status from the party
    sim.p.team.forEach((m, i) => applyMon(m, party[i]));
    sim.a.team.forEach((m, i) => applyMon(m, GL.enemy[i]));
    // who is out: what the battle holds (stat stages, items used up, confusion)
    for (let k = 0; k < Math.min(st.nb || 2, 4); k++) {
      const bm = GL.mons[k]; if (!bm || !bm.s) continue;
      const side = k % 2 ? 'a' : 'p', i = (side === 'a' ? aPos : pPos)[k >> 1];   // (v64) battler k's own Pokemon
      const m = i != null ? sim[side].team[i] : null;
      if (!m) continue;
      if (bm.maxHp > 0) { m.maxHp = bm.maxHp; m.hp = Math.min(bm.hp, bm.maxHp); m.fainted = bm.hp <= 0; }
      m.status = bm.status || ''; m.sleep = sleepTurns(bm); m.toxic = bm.toxic || 0;
      m.yawn = (st.yawn || [])[k] || 0;   // drowsy from Yawn: 1 = it falls asleep at the end of this turn
      for (const s of ['atk', 'def', 'spa', 'spd', 'spe', 'acc', 'eva']) m.boosts[s] = bm.boosts[s] || 0;
      m.item = bm.item || null;
      m.confused = bm.status2 & 0x7;
      const mv = bm.mv.filter(id => E.mv(id)); if (mv.length) m.moves = mv;
      m.firstTurn = onFieldFirstTurn(B, k, side + i);
      // what the battle holds it to or changed on it: its last move, Encore, Taunt, Disable, Torment, a Choice lock, a
      // Substitute, a rampage, a two-turn move, a recharge, its types
      SIM.fromGame(m, LIVE.volatileOf(bm, (GL.bx || [])[k], (st.st3 || [])[k]));
      // (Dec 14) PP left on each move, as the battle has it: a move at 0 PP is never suggested (Moonlight at 0 PP in a run)
      if (bm.pp && bm.pp.length === bm.mv.length) { m.ppLeft = {}; bm.mv.forEach((id, j) => { m.ppLeft[id] = bm.pp[j]; }); }
      // (Dec 14) the moves it has used since it came in (the battle keeps only the last one, so the Coach keeps the list
      // as it watches): Last Resort works once every other move has been used, so after Protect it's coming
      B.used = B.used || {}; B.usedWho = B.usedWho || [];
      const who = side + i, lm = ((GL.bx || [])[k] || {}).lastMove;
      if (B.usedWho[k] !== who) { B.used[who] = []; B.usedWho[k] = who; }
      if (lm && m.moves.includes(lm) && !B.used[who].includes(lm)) B.used[who].push(lm);
      m.usedMoves = B.used[who].length ? B.used[who].slice() : null;
      // the boss's spot that chose to pivot instead of switching (it won't switch by choice for the rest of the battle),
      // and the Pokemon it means to bring in with its next pivot
      const x = (GL.bx || [])[k];
      if (side === 'a' && x && x.goodToPivot && !dbl) {
        sim.a.goodToPivot = true;
        const foe = SIM.act(sim, 'p');
        if (x.pivotTo != null && sim.a.team[x.pivotTo] && foe) sim.a.pivotTo = { to: x.pivotTo, turn: sim.turn, foe: foe.key };
      }
    }
    // (v155) what keeps one in or drains it (a binding move, Mean Look, Ingrain, Leech Seed): a run had Fire Spin on its
    // Pokémon and the Coach went on advising a switch the game refuses
    for (let k = 0; k < Math.min(st.nb || 2, 4); k++) {
      const bm = GL.mons[k], side = k % 2 ? 'a' : 'p', i = (side === 'a' ? aPos : pPos)[k >> 1], m = bm && bm.s && i != null ? sim[side].team[i] : null;
      if (!m) continue;
      const v = LIVE.volatileOf(bm, null, (st.st3 || [])[k]);
      SIM.holdFromGame(sim, m, v, v.bound ? bindName(B, m) : null);
      // the game said no to a switch this turn, whatever the reason
      if (side === 'p' && refusedNow(B) && SIM.canSwitch(sim, m)) m.trappedBy = { side: 'a', idx: sim.a.slots[0] };
    }
    sim.weather = w; sim.weatherTurns = w ? (forGood ? 999 : 5) : 0;
    sim.terrain = st.terrainName || null; sim.terrainTurns = sim.terrain ? 5 : 0;
    ['p', 'a'].forEach((side, k) => { const sc = (st.screens || [])[k] || {}; sim[side].screens.reflect = sc.reflect ? 5 : 0; sim[side].screens.light = sc.light ? 5 : 0; });
    sim.turn = Math.max(0, (B.turn || 1) - 1);
    // (v86) entry hazards and Salt Cure, read from the battle's text (the game's read has neither), and each foe's habits
    // this battle where the model guessed wrong
    try {
      const lines = B.lines && B.lines.length ? B.lines : [].concat(...(B.turns || []).map(t => t.lines || []), B.turnLines || []);
      const fld = SIM.fieldFromText(lines);
      for (const side of ['p', 'a']) {
        sim[side].hazards = fld.hazards[side];
        for (const m of SIM.actives(sim, side)) if ([...fld.saltCured[side]].some(n => E.sameMon(n, m.name))) m.saltCure = true;
      }
      // (v87) Trick Room, Tailwind, Aurora Veil and how long screens have left, from the text turn by turn
      const tm = SIM.fieldTimers((B.turns || []).map(t => t.lines || []).concat(B.turnLines && B.turnLines.length ? [B.turnLines] : []));
      if (tm.trickRoom) sim.trickRoom = tm.trickRoom;
      for (const side of ['p', 'a']) {
        if (tm.tailwind[side]) sim[side].tailwind = tm.tailwind[side];
        if (tm.veil[side]) sim[side].screens.veil = tm.veil[side];
        for (const k of ['sea', 'swamp', 'rainbow']) if (tm[k][side]) sim[side][k] = tm[k][side];   // (v133) joined Pledge moves
        for (const k of ['reflect', 'light']) if (sim[side].screens[k] && tm[k][side]) sim[side].screens[k] = tm[k][side];
        const fut = futureFor(sim, side, tm.future[side], st.soon);
        if (fut) sim[side].future = fut;
        // (v117) a Wish not yet come true: it heals whoever is in the wisher's spot, half the wisher's HP
        const w = tm.wish[side];
        if (w) {
          // the text cuts a name to 10 letters; not found (a nickname): the one out now made it
          const key = E.plainName(w.name).slice(0, 10), named = x => x && E.plainName(x.name).slice(0, 10) === key;
          const at = Math.max(0, sim[side].slots.findIndex(i => named(sim[side].team[i])));
          const by = sim[side].team.find(named) || SIM.act(sim, side, at);
          if (by) sim[side].wish = { [at]: { left: w.left, hp: Math.max(1, Math.floor(by.maxHp / 2)), name: by.name } };
        }
      }
      // (v87) with what each did in your earlier runs against this trainer
      const tid = B.t && B.t.b ? B.t.b.id : null, md = B.mode || modeNow();
      for (const m of sim.a.team) m.habit = SIM.mergeHabits(SIM.habitFrom(B.checks, m.name, m.moves), SIM.priorHabit(habitTally(md, tid, m.name), m.moves));
    } catch (e) { /* the text can't be read: the field stays as the game gives it */ }
    // (v133) Truant: one that acted last turn loafs this turn, one that loafed acts (the game's read doesn't say which)
    try { for (const side of ['p', 'a']) for (const m of SIM.actives(sim, side)) if (m.ability === 'Truant') m.truantLoaf = truantNext(B, side, m.name); } catch (e) { /* no text: it may act */ }
    // (v84) switches you just made, read from the battle's text: the planner charges more for each switch in a row (the
    // foe gets a free turn each time), so it stops trading switches while a foe sets up
    if (!dbl) {
      const chain = switchChain(B), me = SIM.act(sim, 'p');
      if (chain && me && me.firstTurn) {
        me.enteredTurn = sim.turn - 1;
        sim.switchedTurn = Object.assign({}, sim.switchedTurn, { p: sim.turn - 1 });
        sim.swChain = Object.assign({}, sim.swChain, { p: chain });
      }
    }
    sim.policies = { p: dbl ? SIM.doublesPlanner() : SIM.plannerPolicy(), a: SIM.bossPolicy() };
    return sim;
  }
  /** (v133) Whether a Truant Pokémon loafs around this turn: it used a move last turn (and didn't come in after it). */
  function truantNext(B, side, name) {
    const ts = (B && B.turns) || [], lines = ts.length ? ts[ts.length - 1].lines || [] : [];
    const who = (side === 'a' ? 'The opposing ' : '') + name;
    let loaf = false;
    for (const l of lines) {
      if (l.startsWith(who + ' used ')) loaf = true;
      else if (l.startsWith(who + ' is loafing around')) loaf = false;
      else if (side === 'a' ? / (?:sent out|withdrew) /.test(l) && l.includes(name) : l.startsWith(name + ', ') && /come back/i.test(l)) loaf = false;
    }
    return loaf;
  }
  /** (v84) How many turns in a row, up to the last one, you switched by choice (the turn's text has your Pokémon called
   *  back and no move of yours): 0 when the last turn wasn't a switch. A replacement after a faint isn't a choice. */
  function switchChain(B) {
    const ts = (B && B.turns) || [];
    let n = 0;
    for (let j = ts.length - 1; j >= 0; j--) {
      const t = ts[j], lines = t.lines || [];
      const back = lines.some(l => /^(?!The (?:opposing|wild) ).+?(?:, come back!|Come back!)$/i.test(l));
      if (!back || (t.you && t.you.length)) break;
      n++;
    }
    return n;
  }
  /** (v83) Your own Pokémon's pids in a double battle that has a partner trainer on your side, or null for any other
   *  battle. Yours are the ones in your roster (or lent by a trial); a battler of yours that's neither is the partner's. */
  function partnerSplit(dbl) {
    if (!dbl || !S.roster || !S.roster.length || (GL.battle && GL.battle.kind !== 'trainer')) return null;
    const own = new Set(S.roster.map(r => r.pid).filter(x => x != null));
    for (const g of GL.party) if (g && g.pid && typeof isLoaner === 'function' && isLoaner(g)) own.add(g.pid);
    const out = [GL.mons[0], GL.mons[2]].filter(b => b && b.s && b.pid);
    const party = GL.party.filter(g => g && g.pid);
    if (!out.some(b => !own.has(b.pid)) && !party.some(g => !own.has(g.pid))) return null;
    if (!party.some(g => own.has(g.pid))) return null;   // none of the party is known as yours: the roster isn't in step
    return own;
  }
  /** A battler read from the battle as a party Pokémon (the partner's: no nature or IVs known, so neutral and 31s). */
  function battlerAsMon(bm) {
    const sp = E.sp(bm.s) || {};
    return { s: bm.s, pid: bm.pid, lv: bm.lv || 50, nat: 0, ab: (sp.a || [])[0] || null, it: bm.item || null, mv: (bm.mv || []).slice(),
      iv: [31, 31, 31, 31, 31, 31], ev: [0, 0, 0, 0, 0, 0], hp: bm.hp, maxHp: bm.maxHp, status: bm.status || '', partner: true };
  }
  function gameSpec(g, side, i) {
    const o = { key: side + i, s: g.s, lv: g.lv, nat: g.nat, ab: side === 'p' ? E.canonAbility(E.hardcoreAbility(g.ab, g.s)) : E.canonAbility(g.ab), it: g.it || null,
      mv: g.mv.filter(id => E.mv(id)), iv: g.iv.slice(), ev: g.ev.slice(), label: gameName(g), exact: true };
    if (side === 'a') {
      const t = GL.battle && GL.battle.t;
      // (v116) a scripted battle (the tower Marowak's) runs the basic AI: the game's GetAIFlags gives it 1
      o.ai = GL.battle && GL.battle.scripted ? 1 : 7; o.fieldWx = t ? t.b.wx || null : null;
      if (t && t.b.with && g.pi != null) o.tr = g.pi < 3 ? 0 : 1;   // (v64) two trainers: slots 0-2 the first's, 3-5 the partner's
      // Return and Frustration: trainers' Pokémon have the friendship their move wants
      o.fr = o.mv.some(id => mvName(id) === 'Frustration') ? 0 : 255;
    }
    return o;
  }
  function applyMon(m, g) {
    if (!m || !g) return;
    if (g.maxHp > 0) { m.maxHp = g.maxHp; m.hp = Math.min(g.hp, g.maxHp); m.fainted = g.hp <= 0; }
    m.status = g.status || ''; m.sleep = sleepTurns(g); m.toxic = g.toxic || 0;
  }
  /** The turns a sleeping Pokémon still sleeps through: the game takes one off its counter each time it tries to move
   *  and wakes it (and lets it move) when that reaches 0, so a counter of 3 is two turns asleep. */
  const sleepTurns = g => (g && g.status === 'slp' ? Math.max(0, (g.sleep || 0) - 1) : 0);
  const volSig = m => [m.lastMove, m.encore, m.encoreMove, m.taunt, m.disabled, m.disableTurns, m.torment, m.choiceMove, m.sub, m.rampage, m.charging, m.recharge, m.focus ? 1 : 0, m.destinyBond ? 1 : 0, m.cursed ? 1 : 0, m.flashFire ? 1 : 0, m.types.join(''), m.bound ? 'b' + m.bound.left : '', m.trappedBy ? 't' : '', m.ingrain ? 'i' : '', m.seeded ? 's' : ''].map(x => x || '').join('.');
  const battleSig = sim => [sim.turn, ...['p', 'a'].map(sd => sim[sd].slots.join('.') + ':' + sim[sd].team.map(m => (m.fainted ? 'x' : m.hp + (m.status || '') + (m.status === 'slp' ? m.sleep : '') + (m.yawn ? 'y' + m.yawn : '') + Object.values(m.boosts).join('') + (m.item || '') + (m.slot != null ? '~' + volSig(m) : ''))).join(','))].join('|');
  /** This turn's advice from the game's battle: your best options (with what each move does), what their AI will most
   *  likely do, and for a wild Pokémon you want, the moves that won't knock it out. */
  function refreshAdvice(force) {
    const B = GL.battle; if (!B || !B.prompt) return;
    let sim = null;
    try { sim = gameBattle(); } catch (e) { sim = null; }
    if (!sim) { if (force) B.adv = null; return; }
    const sig = battleSig(sim);
    if (!force && B.adv && B.adv.sig === sig) return;
    try { B.adv = adviseFrom(sim, B); } catch (e) { B.adv = { err: String(e && e.message || e) }; }
    B.adv.sig = sig;
    if (B.adv.opts && B.adv.opts[0] && typeof logCall === 'function') logCall(B, 'top', B.adv.opts[0]);   // (v94) the run log: each new top choice
    if (B.kind !== 'wild' && sim.size === 1 && B.adv.opts && B.adv.opts.length > 1) startCheck(B, sim);
    else if (B.kind !== 'wild' && sim.size > 1 && B.adv.recs && B.adv.recs.length) startCheckDoubles(B, sim);
  }
  /** How often their AI picks each action right now, from 24 tries with the game's coin flips (action key -> share). */
  function gameOdds(sim) {
    const tally = {}, n = 24;
    for (let i = 0; i < n; i++) {
      const a = sim.policies.a.choose(sim, 'a', SIM.mulberry32(7919 * (sim.turn + 1) + i), true, true);
      if (!a) continue;
      const k = actKey(a);
      const sc = a.type === 'move' && a.scores ? Object.values(a.scores).filter(x => x && x.id) : [];
      const top = sc.length ? Math.max(...sc.map(x => x.score)) : null, tied = sc.filter(x => x.score === top);
      if (tied.length > 1 && tied.some(x => x.id === a.id)) for (const x of tied) { const kk = x.id === a.id ? k : actKey({ type: 'move', id: x.id }); tally[kk] = (tally[kk] || 0) + 1 / n / tied.length; }
      else tally[k] = (tally[k] || 0) + 1 / n;
    }
    return tally;
  }
  /** (v92) Your moves the game said "It doesn't affect" this foe earlier in this battle (from the battle text): names. */
  function noEffectMoves(B, foe) {
    const out = new Set(); if (!B || !foe) return out;
    const lines = B.lines && B.lines.length ? B.lines : [].concat(...(B.turns || []).map(t => t.lines || []), B.turnLines || []);
    let used = null;
    for (const l of lines) {
      const u = /^(?!The (?:opposing|wild) )(.+?) used (.+?)!$/.exec(l);
      if (u) { used = u[2]; continue; }
      const n = /^It doesn[’']t affect (?:The|the) (?:opposing|wild) (.+?)[….]*$/.exec(l);
      if (n && used && E.sameMon(n[1], foe.name)) out.add(used);
      if (/ used .+!$/.test(l)) used = null;
    }
    return out;
  }
  /** (v92) Drops the moves the game already said do nothing to this foe (while anything else is left). */
  function dropNoEffect(opts, B, foe) {
    const none = noEffectMoves(B, foe);
    if (!none.size) return opts;
    const keep = opts.filter(x => !(x.type === 'move' && none.has(mvName(x.id))));
    return keep.length ? keep : opts;
  }
  function adviseFrom(sim, B) {
    const out = { turn: B.turn };
    const me = SIM.actives(sim, 'p'), them = SIM.actives(sim, 'a');
    if (!me.length || !them.length) return out;
    if (sim.size > 1) {
      const d = sim.policies.p.decide(sim, 'p');
      // (v83) the partner trainer's Pokémon: its trainer picks, so no pick for it
      out.recs = me.map((m, k) => ({ who: m.name, label: actionLabel(sim, 'p', d.acts[k]), act: dblAct(m, d.acts[k]), partner: !!(m.spec && m.spec.partner) })).filter(x => !x.partner);
      if (me.some(m => m.spec && m.spec.partner)) out.partnerOut = me.filter(m => m.spec && m.spec.partner).map(m => m.name);
      out.rec = out.recs.map(x => `${x.who}: ${x.label}`).join('; ');
      // (v96) what their AI will most likely do with each of theirs, so double battles get the same prediction check
      if (B.kind !== 'wild') out.preds = them.map((f, k) => {
        const a = (d.ai || [])[k];
        return a && a.type === 'move' ? { mon: f.name, name: mvName(a.id) } : a && a.type === 'switch' ? { mon: f.name, sw: (sim.a.team[a.to] || {}).name || '?' } : null;
      }).filter(Boolean);
      return out;
    }
    const m = me[0], foe = them[0];
    const opts = dropNoEffect(sim.policies.p.evaluate(sim, 'p'), B, foe);
    // (v83) every way of staying in faints it, and no switch costs less: hit them as hard as it can on the way out, not a
    // Recover that can't keep up (a run's Garganacl against Dusknoir)
    if (opts[0] && opts[0].type === 'move' && opts[0].risk >= 0.95) {
      const hitOf = x => { const d = moveLine(sim, m, foe, x.id); return d && !d.status && !d.none ? (d.lo + d.hi) / 2 : 0; };
      const best = opts.filter(x => x.type === 'move' && x.risk >= 0.95 && !x.sac).reduce((a, b) => (hitOf(b) > hitOf(a) ? b : a), opts[0]);
      if (best !== opts[0] && hitOf(best) > hitOf(opts[0])) { opts.splice(opts.indexOf(best), 1); opts.unshift(best); }
      out.goneAnyway = true;
    }
    // the top five, and always the best attack and the best switch (the played-out check may pick either)
    const shown = opts.slice(0, 5);
    for (const o of [opts.find(x => x.type === 'move'), opts.find(x => x.type === 'switch')]) if (o && !shown.includes(o)) shown.push(o);
    out.opts = shown.map(o => ({ type: o.type, id: o.id, z: !!o.z, to: o.to, label: o.label, risk: o.risk, key: actKey(o), entryPct: o.entryPct,
      dmg: o.type === 'move' ? moveLine(sim, m, foe, o.id) : null, note: o.note || null, sac: !!o.sac, thenTo: o.thenTo, then: o.then || null, sureKO: !!o.sureKO, likelyKO: o.likelyKO || 0 }));
    // (Dec 13) yours is locked into a move (Thrash, Outrage, Rollout…) or charging: the card says so
    const lk = SIM.lockInfo(m);
    if (lk && lk.move != null) out.locked = { move: mvName(lk.move), left: lk.left || 0, kind: lk.kind, rampage: E.mv(lk.move) && E.mv(lk.move).e === 27 };
    out.rec = opts[0] ? opts[0].label : '';
    // why a switch: what staying in costs (its best attack's risk), sleep and Yawn
    const stay = opts.find(x => x.type === 'move');
    out.stay = stay ? { label: stay.label, risk: stay.risk } : null;
    out.me = { name: shortName(m.name), asleep: m.status === 'slp' ? m.sleep || 0 : null, drowsy: m.yawn === 1 && !m.status };
    // (v95) asleep and still told to stay in: why staying beats a switch (e.g. Claydol asleep against Jumpluff)
    const sw = opts.find(x => x.type === 'switch');
    if (out.me.asleep > 0 && opts[0] && opts[0].type === 'move')
      out.sleepWhy = sw ? `${sw.sac || sw.risk >= 0.5 ? `switching only sends ${shortName(sim.p.team[sw.to].name)} into a hit (${Math.round(100 * sw.risk)}% it faints)` : `a switch costs more here`}, so staying in costs least` : 'and nothing can switch in';
    // (v95) a lost position: every choice loses the one out. Say so, don't feed it a second one, and name who to keep
    // for after (e.g. Steelix and Skarmory against +2 Kingambit)
    if (opts.length && opts.every(x => x.risk >= 0.95)) {
      let save = null;
      try { const i = sim.policies.p.replace(sim, 'p'); if (i != null && sim.p.team[i] && !sim.p.team[i].fainted) save = shortName(sim.p.team[i].name); } catch (e) { save = null; }
      out.lost = { save };
    }
    if (B.kind !== 'wild') {   // (v83) a trainer, or a scripted battle like the tower Marowak
      const a = sim.policies.a.choose(sim, 'a', SIM.expectedDice(), true, true);
      const odds = gameOdds(sim), key = actKey(a);
      out.predAlts = Object.entries(odds).filter(([k, p]) => k !== key && p >= 0.15).sort((x, y) => y[1] - x[1]).slice(0, 2)
        .map(([k, p]) => ({ name: keyLabel(sim, k), p }));
      if (a && a.type === 'move') {
        out.predName = mvName(a.id); out.predMon = foe.name;
        out.threat = threatText(sim, foe, a);
        const sc = a.scores ? Object.values(a.scores).filter(x => x && x.id).sort((x, y) => y.score - x.score) : [];
        const next = sc.find(x => x.id !== a.id);
        if (!out.predAlts.length && next && sc[0] && sc[0].score - next.score <= 3) out.predMaybe = mvName(next.id);
        // (v83) a move it already used in this battle that the model doesn't expect now (e.g. Destiny Bond, Tailwind,
        // Dark Void, Shed Tail came as surprises): it's named as a maybe, marked as seen
        if (!out.predAlts.length && !out.predMaybe) {
          const seen = foeSeenMoves(B, foe).filter(n => n !== out.predName && !['Fake Out', 'First Impression'].includes(n));
          if (seen.length) { out.predMaybe = seen[seen.length - 1]; out.predSeen = true; }
        }
      } else if (a && a.type === 'switch') out.predSwitch = (sim.a.team[a.to] || {}).name || '?';
    } else {
      // a wild Pokémon: what each of your moves does to it from the HP it has now
      out.catchMoves = SIM.usable(m, sim).map(id => moveLine(sim, m, foe, id)).filter(Boolean);
    }
    return out;
  }
  /** (v83) The moves this foe used earlier in this battle (from the battle text, and its moves since it came in), each
   *  once, that it still has. */
  function foeSeenMoves(B, foe) {
    const has = new Set((foe.moves || []).map(mvName)), out = [];
    for (const r of B.turns || []) for (const f of r.foe || []) {
      const x = /^(.+?): (.+)$/.exec(f);
      if (x && E.sameMon(x[1], foe.name) && has.has(x[2]) && !out.includes(x[2])) out.push(x[2]);
    }
    for (const id of foe.usedMoves || []) { const n = mvName(id); if (has.has(n) && !out.includes(n)) out.push(n); }
    return out;
  }
  /** One of your moves against them from the HP they have now: the damage (% of its max HP, as the game's HP bar shows
   *  it) and the chance it knocks them out, every roll, critical hits and accuracy counted. */
  function moveLine(sim, m, foe, id) {
    const mv = E.mv(id); if (!mv) return null;
    if (mv.k === 'X') return { id, name: mv.f, status: true };
    const att = SIM.specNow(m), def = SIM.specNow(foe);
    const f = SIM.fieldOpts(sim, 'a');   // (v135) their screens, the terrain and Cloud Nine count, as in the simulator
    const d = E.damage(att, def, id, f);
    if (!d) return { id, name: mv.f, status: true };
    if (d.max <= 0) return { id, name: mv.f, none: true, lo: 0, hi: 0, pKO: 0, safe: true };
    const hp = Math.max(1, foe.hp), pKO = E.damageDist(att, def, id, f.weather, hp, f)[hp] || 0;
    return { id, name: mv.f, lo: Math.round(d.minPct), hi: Math.round(d.maxPct), pKO, safe: pKO <= 0.0005, hits: Math.ceil(hp / Math.max(1, d.min)) };
  }
  /** Plays the rest of the battle out from here for the top few options (in the background worker), like the Coach's own
   *  live battles: the pick changes only when another clearly wins more. (v99) The check decides every turn: a sure
   *  knockout is played out too (sure), and the leader so far comes back as each round finishes (job.lead: the card shows
   *  it while the check deepens; the pick is kept for the turn once it's done). The bar stays 1.5 standard errors (zPick):
   *  at 1, with sure knockouts checked, chance now and then talked it out of a sure knockout (about one Pokémon more lost
   *  a fight on two late boss fights in the simulator). */
  function startCheck(B, sim) {
    const sig = B.adv.sig;
    if (B.check && B.check.sig === sig) return;
    if (B.check && B.check.ctl && B.check.ctl.cancel) B.check.ctl.cancel();
    let opts;
    try { opts = dropNoEffect(sim.policies.p.evaluate(sim, 'p'), B, SIM.actives(sim, 'a')[0]); } catch (e) { B.check = null; return; }
    // (v101) the learned chooser (SIM.learnedFirst, plannerOpts: { learned: true }) is off: level with the planner here
    // within the noise on fresh battles (NOTES, v101)
    const cands = SIM.candidateActions(sim, 'p', { options: opts, sure: true });
    if (cands.length < 2) { B.check = null; return; }
    const job = B.check = { sig, state: 'running', frac: 0, res: null, lead: null, ctl: {}, at: Date.now() };
    const plain = SIM.cloneState(sim); plain.policies = null; plain.log = []; plain.events = [];
    const input = { st: plain, cands: cands.map(c => ({ type: c.type, id: c.id, z: !!c.z, to: c.to, key: c.key, label: c.label })) };
    // (v99) the study's rounds (8, 8, then 16) give the first answers; one more round of 32 for the best and the planner's
    // own pick firms it up. (v96) deeper: on phones with cores to spare
    const o = { rounds: CHECK_ROUNDS, zPick: 1.5, seed: 101 + sim.turn, deeper: CHECK_DEEPER };
    const live = () => GL.battle === B && B.check === job;
    const onProgress = (frac, text, lead) => {
      if (!live()) return;
      job.frac = frac || 0;
      if (lead && lead.pick) { const was = job.lead && job.lead.pick.key; job.lead = lead; paintSoon(was !== lead.pick.key); } else paintSoon(false);
    };
    inWorker({ kind: 'live', input, opts: Object.assign({ mode: modeNow(), cleared: !!S.run.postgame }, o) }, onProgress,
      () => SIM.checkActions(input.st, input.cands, Object.assign({}, o, { onProgress, onRound: r => onProgress(job.frac, '', r), stop: () => !live() })), job.ctl)
      .then(res => { if (!live()) return; job.res = res; job.state = 'done'; paintSoon(true); })
      .catch(() => { if (live()) { job.state = 'failed'; paintSoon(true); } });
  }
  // (v99) the singles check's rounds (and with three or more helper threads, more battles a round with a close-call round)
  const CHECK_ROUNDS = [8, 8, 16, 32], CHECK_DEEPER = { rounds: [12, 12, 24, 48], closeRound: 48 };
  /** (v96) A double battle: the doubles planner's best few pairs of actions, each played out to the end of the battle on
   *  the same dice (like startCheck in singles). The card waits for it (8 seconds; v133: 14 when not even its first round
   *  is done), then keeps its pick for the turn: dblRecs. */
  function startCheckDoubles(B, sim) {
    const sig = B.adv.sig;
    if (B.check && B.check.sig === sig) return;
    if (B.check && B.check.ctl && B.check.ctl.cancel) B.check.ctl.cancel();
    let cands;
    try { cands = SIM.doublesCands(sim, 'p'); } catch (e) { B.check = null; return; }
    if (cands.length < 2) { B.check = null; return; }
    const me = SIM.actives(sim, 'p');
    const recsOf = cands.map(c => me.map((m, k) => ({ who: m.name, label: actionLabel(sim, 'p', c.acts[k]), act: dblAct(m, c.acts[k]), partner: !!(m.spec && m.spec.partner) })).filter(x => !x.partner));
    const job = B.check = { sig, dbl: true, state: 'running', frac: 0, res: null, lead: null, ctl: {}, at: Date.now(), recsOf, keys: cands.map(c => c.key) };
    const plain = SIM.cloneState(sim); plain.policies = null; plain.log = []; plain.events = [];
    const input = { st: plain, cands };
    const o = { rounds: [8, 8, 16], seed: 101 + sim.turn, maxTurns: 40, deeper: { rounds: [8, 12, 24], closeRound: 24 } };
    const live = () => GL.battle === B && B.check === job;
    // (v133) lead: the best pair as each round finishes, for when the time is up before the check is done
    const onProgress = (frac, text, lead) => { if (!live()) return; job.frac = frac || 0; if (lead && lead.pick) job.lead = lead; paintSoon(false); };
    inWorker({ kind: 'live', input, opts: Object.assign({ mode: modeNow(), cleared: !!S.run.postgame }, o) }, onProgress,
      () => SIM.checkActions(input.st, input.cands, Object.assign({}, o, { onProgress, onRound: r => onProgress(job.frac, '', r), stop: () => !live() })), job.ctl)
      .then(res => { if (!live()) return; job.res = res; job.state = 'done'; paintSoon(true); })
      .catch(() => { if (live()) { job.state = 'failed'; paintSoon(false); } });
  }
  /** (v96) The turn's picks in a double battle: null while the played-out check is still running (8 seconds, or
   *  v133 14 with no round finished yet), then the check's pair when it clearly wins more (else the planner's), kept for
   *  the rest of the turn. (v133) Out of time, the leader of the rounds it finished counts: before, all of it was dropped. */
  function dblRecs(B) {
    const adv = B.adv; if (!adv || !adv.recs) return null;
    const who = adv.recs.map(x => x.who).join('+'), L = B.lockedD;
    if (L && L.turn === B.turn && L.who === who) return L.recs;
    const j = B.check, mine = j && j.dbl && j.sig === adv.sig;
    if (mine && j.state === 'running' && Date.now() - (j.at || 0) < (j.lead ? 8000 : 14000)) return null;
    const res = mine ? (j.state === 'done' ? j.res : j.lead) : null;
    let recs = adv.recs, src = 'plan', key = mine && j.keys ? j.keys[0] : null;
    if (res && res.pick && res.pick.rank > 0 && j.recsOf[res.pick.rank]) { recs = j.recsOf[res.pick.rank]; src = 'check'; key = res.pick.key; }
    if (typeof logCall === 'function') logCall(B, 'pick', { label: recs.map(x => `${x.who}: ${x.label}`).join('; ') }, src);
    B.lockedD = { turn: B.turn, who, recs, src, key };
    return recs;
  }
  /** (v157) One battler's half of a doubles pick, as the game thread presses it (play-worker.js pairKeys): which of yours
   *  (k), the move and who it's aimed at (the battle's own number: theirs 1 and 3, yours 0 and 2), or who comes in. */
  function dblAct(m, a) {
    if (!a) return null;
    if (a.type === 'switch') { const g = GL.party.filter(Boolean)[a.to]; return g ? { k: m.slot || 0, kind: 'switch', pid: g.pid } : null; }
    return { k: m.slot || 0, kind: 'move', id: a.id, z: !!a.z, at: a.target && (E.mv(a.id) || {}).tg === 0 ? 2 * a.target.slot + (a.target.side === 'a' ? 1 : 0) : null };
  }
  /** (v96) One line on the doubles check for the card: how often the pick won when played out. */
  function dblCheckLine(B) {
    const j = B.check, adv = B.adv;
    if (!j || !j.dbl || !adv || j.sig !== adv.sig) return 'The Coach plays the battle out from here before it picks.';
    if (j.state === 'running') return `Playing the battle out from here… ${Math.round(100 * j.frac)}%`;
    if (j.state !== 'done' || !j.res || !j.res.list || !j.res.list.length) return 'The Coach looks one turn ahead here.';
    const L = B.lockedD, key = L && L.turn === B.turn && L.key ? L.key : j.keys[0];
    const row = j.res.list.find(x => x.key === key);
    if (!row) return 'The Coach looks one turn ahead here.';
    return `Played out ${row.n} times from here: this pair wins ${fmtPct(row.pWin)}.${L && L.src === 'check' ? ' It beat the Coach’s first idea.' : ''}`;
  }
  // ---------------- the Coach battles for you ----------------
  /** "Let the Coach battle": each time this battle waits on you, the Coach takes its own advice and presses the game's
   *  buttons for it (the game thread presses: play-worker.js pilotKeys; LIVE.pilotRule says when and what): the turn's
   *  pick once the played-out check is done (v99: CHECK_CAP at most), who to send in after a faint (the planner's pick), Run
   *  from a wild Pokémon that doesn't count, and a B for messages that wait for a button. It pauses on a question that's
   *  yours (a new move, a nickname) and carries on once you've answered; it stops when the battle ends, when you press a
   *  button or Stop, and when the step is yours to take (a double battle, a Z-Move, throwing a ball), saying why. */
  function pilotStart() {
    const B = GL.battle; if (!B || !PLAY || !PLAY.inGame || (B.double && !PLAYS)) return;   // (v157) doubles: Coach plays only for now
    GL.pilot = { B, busy: null, tried: new Set(), paused: null, at: Date.now() };
    GL.seenAt = Date.now();
    if (!GL.pilotTimer) GL.pilotTimer = setInterval(() => { if (GL.pilot) paintSoon(false); else { clearInterval(GL.pilotTimer); GL.pilotTimer = 0; } }, 300);
    paintSoon(true);
  }
  function pilotStop(why) {
    const P = GL.pilot; if (!P) return;
    GL.pilot = null;
    if (P.busy && PLAY) PLAY.pilot(null);
    if (why) addNote(why, null); else paintSoon(true);
  }
  /** Another app, or the screen off: play.js stops the game while the page is hidden, and the Coach's battle clocks stop
   *  with it (pilotStep doesn't run hidden). Back on the page they carry on from where they were, so a press in flight,
   *  the wait for a pick or the stillness before a B don't count the time away (they would give up, or press at once). */
  function pilotVisibility() {
    if (document.hidden) { if (!GL.hidAt) GL.hidAt = Date.now(); return; }
    if (!GL.hidAt) return;
    const away = Date.now() - GL.hidAt, P = GL.pilot, B = GL.battle;
    GL.hidAt = 0;
    if (GL.seenAt) GL.seenAt += away;
    if (B && B.prompt) B.prompt.at += away;
    if (!P) return;
    if (P.busy) P.busy.at += away;
    if (P.noPick) P.noPick += away;
    paintSoon(true);
  }
  document.addEventListener('visibilitychange', pilotVisibility);
  const PILOT_WHY = { refused: 'the game didn’t take that choice', nomove: 'that move isn’t on your Pokémon', nomon: 'that Pokémon isn’t in your party',
    stuck: 'a menu’s cursor didn’t move', slow: 'the game took too long', menu: 'a menu it didn’t expect came up', party: 'the party menu came up when it didn’t expect it' };
  /** The game thread's answer to a goal. */
  function onPilot(m) {
    if (typeof cpPilot === 'function' && cpPilot(m)) return;   // Coach plays (coach/bot.js)
    if (onCandy(m) || onSetup(m) || onCodes(m)) return;   // a Rare Candy goal's answer (coach/candy.js), a party set-up's (coach/setup.js)
    const P = GL.pilot; if (!P || !P.busy || P.busy.id !== m.id) return;
    const g = P.busy.goal; P.busy = null;
    if (g.kind === 'press') GL.seenAt = Date.now();   // the next press waits for the game to stay put again
    if (m.ok) { paintSoon(true); return; }
    if (m.why === 'replaced') return;
    if (m.why === 'you') { pilotStop('You pressed a button, so the Coach stopped battling for you.'); return; }
    // (v155) the game refused a switch (something holds yours in): close the menu and pick again without one, once a turn
    if (m.why === 'refused' && g.kind === 'switch' && !refusedNow(P.B) && !(P.B.turnLines || []).length) { P.B.refused = P.B.turn; GL.seenAt = Date.now(); refreshAdvice(true); paintSoon(true); return; }
    pilotStop(`The Coach stopped battling for you: ${PILOT_WHY[m.why] || 'the game went a way it didn’t expect'}. Over to you.`);
  }
  /** You pressed a button on the pad or the keyboard: the controls are yours again (not while it waits on a question of yours). */
  function onKeys() {
    if (typeof cpKeys === 'function') cpKeys();   // Coach plays (coach/bot.js): any button is you taking over
    if (GL.setup ? !GL.setup.busy : GL.setupLvl && !GL.candy && !GL.candyClosing) setupStop('you');   // (v142) between two rounds of the set-up: the game thread, with no goal then, wouldn't say so
    const P = GL.pilot; if (!P || P.paused) return;
    pilotStop('You pressed a button, so the Coach stopped battling for you.');
  }
  /** One look at the battle: what to press now, if anything (after each repaint, and every 300 ms while it's on). */
  function pilotStep(ctx) {
    const P = GL.pilot; if (!P || document.hidden) return;
    const B = GL.battle, st = GL.st;
    if (!PLAY || !PLAY.inGame) { pilotStop(null); return; }
    if (B !== P.B) { pilotStop(B ? null : 'The battle’s over, so the Coach handed the controls back.'); return; }
    if (P.busy) { if (Date.now() - P.busy.at > 40000) pilotStop('The game didn’t answer, so the Coach stopped battling for you.'); return; }
    if (!st || st.phase !== 'battle') return;
    // the battle's own step (the strip can be showing a new move's advice for a few seconds after it's learned)
    const bc = ctx.next && (ctx.next.act || ctx.next.sendIn) ? ctx : B.kind === 'wild' ? wildContext(B) : trainerContext(B);
    const next = bc.next || {};
    // (v99) it waits for the played-out check's answer (the card shows the leader so far meanwhile)
    const wait = B.kind !== 'wild' && (checking(B) || !!(B.double && B.adv && B.adv.recs && !dblRecs(B)));
    // (v157) a double: whichever of yours the game asks, and one goal for both
    const ctl = B.double && st.ctl2 && [LIVE.CTL.ACTION, LIVE.CTL.MOVE, LIVE.CTL.PARTY].includes(st.ctl2) ? st.ctl2 : st.ctl;
    if (PLAYS && B.double && B.adv && B.adv.recs) next.act = dblGoal(B);
    const r = LIVE.pilotRule({ ctl, cb2: st.cb2, text: GL.textNow, still: Date.now() - GL.seenAt, act: next.act || null, wait, sendIn: next.sendIn || null, shut: refusedNow(B) });
    // the menu is up and no pick comes (the Coach couldn't read the turn): give it 10 seconds, then hand over
    const atMenu = st.cb2 === LIVE.CB2.BATTLE && (ctl === LIVE.CTL.ACTION || ctl === LIVE.CTL.MOVE);
    if (atMenu && !next.act && !wait) { if (!P.noPick) P.noPick = Date.now(); else if (Date.now() - P.noPick > 10000) { pilotStop('The Coach has no pick for this turn, so the controls are yours.'); return; } }
    else P.noPick = 0;
    if (!r) return;
    if (r.pause) { if (P.paused !== r.pause) { P.paused = r.pause; paintSoon(true); } return; }
    if (r.stop) { pilotStop(esc(r.stop)); return; }
    const g = r.goal;
    if (P.paused) { P.paused = null; paintSoon(true); }
    if (g.kind !== 'press') {
      // the same choice twice at the same menu in one turn: the game didn't take it the first time
      const key = `${B.turn}:${st.cb2}:${g.kind}:${g.id || g.pid || ''}`;
      if (P.tried.has(key)) { pilotStop(`The game didn’t take ${esc(g.label || 'the Coach’s pick')}, so the Coach stopped battling for you.`); return; }
      P.tried.add(key);
    }
    const id = PLAY.pilot(g);
    if (!id) { pilotStop(null); return; }
    P.busy = { id, goal: g, at: Date.now() };
  }
  /** (v157) The turn's pair in a double as one goal, or null while it's thought through (or one half can't be pressed). */
  function dblGoal(B) {
    const recs = dblRecs(B); if (!recs) return null;
    const acts = recs.map(x => x.act);
    if (!acts.length || acts.some(a => !a)) return null;
    if (acts.some(a => a.z)) return { kind: 'you', why: 'The Coach’s pick here is a Z-Move: use it yourself (the Coach doesn’t press for Z-Moves yet).' };
    return { kind: 'pair', acts, id: JSON.stringify(acts), label: recs.map(x => `${x.who}: ${x.label}`).join('; ') };
  }
  /** Who to send in when yours is down and the party menu asks: the planner's pick against the foe that's out. */
  // (v82, Dec 14) A Volt Switch got no pick. Before, a pick came for a pivot only when the turn's
  // locked pick was that move with its "then send in" note; now any party menu that comes up mid-turn while yours is
  // still up counts (U-turn, Volt Switch, Flip Turn, Parting Shot, Teleport, Baton Pass, Shed Tail, Chilly Reception,
  // Eject Button, Eject Pack, Emergency Exit, Wimp Out), and doubles get a pick too (a faint or a pivot on either side).
  const PIVOT_LINE = /^(?!The (?:opposing|wild) )(.+?) used (U-turn|Volt Switch|Flip Turn|Parting Shot|Teleport|Baton Pass|Shed Tail|Chilly Reception)!$/;
  const OUT_LINE = /(?:went back to|is switched out with the Eject|Eject Button|Eject Pack|Emergency Exit|Wimp Out|come back!)/;
  function midTurnSwitch(B) {
    const lines = B.turnLines || [];
    if (!lines.length) return null;
    for (let k = lines.length - 1; k >= 0; k--) {
      const m = PIVOT_LINE.exec(lines[k]); if (m) return { why: 'move', who: m[1], move: m[2] };
      if (OUT_LINE.test(lines[k]) && !/^The (?:opposing|wild) /.test(lines[k])) return { why: 'item', line: lines[k] };
    }
    return { why: 'menu' };   // the party menu with the turn under way and yours still up: the game asks who comes in
  }
  function sendInPick(B) {
    const st = GL.st, dbl = !!B.double;
    // (v122) in a double the send-in for your right-hand battler is asked by its own controller (battler 2): before, only
    // the left one's was read, so a faint on the right got no pick ("it doesn't tell me who to send in")
    const right = dbl && st && st.ctl2 === LIVE.CTL.PARTY && st.ctl !== LIVE.CTL.PARTY;
    if (!st || st.cb2 !== LIVE.CB2.PARTY || (st.ctl !== LIVE.CTL.PARTY && !right)) return null;
    const both = dbl ? [GL.mons[0], GL.mons[2]] : [GL.mons[0]];
    const mine = both.filter(m => m && m.s);
    if (!mine.length) return null;
    const down = mine.some(m => m.hp <= 0);
    // the battle slot being filled: the right one when its controller asks, else the first of yours that's down
    const k = right ? 1 : Math.max(0, both.findIndex(m => m && m.s && m.hp <= 0));
    // yours is still up: a pick only when the turn is under way (the switch menu at the start of a turn is your own choice)
    const L = B.locked, planned = !dbl && L && L.turn === B.turn && L.pick && L.pick.type === 'move' && L.pick.then ? L.pick : null;
    const mid = down ? null : midTurnSwitch(B);
    if (!down && !mid && !planned) return null;
    const pivot = !down;
    const key = `${pivot ? 'pivot|' : ''}${dbl ? `d${k}|` : ''}${B.turn}|${(B.turnLines || []).length}|${GL.party.map(g => (g ? `${g.pid}:${g.hp}` : '-')).join(',')}|${GL.enemy.map(g => g.hp).join(',')}`;
    if (B.sendIn && B.sendIn.key === key) return B.sendIn.pick;
    let pick = null;
    try {
      const party = GL.party.filter(Boolean), out = new Set(mine.map(m => m.pid).filter(x => x != null));
      // (v133) both of yours down: the right one's pick isn't the one just named for the left
      if (dbl && !pivot && k === 1 && both[0] && both[0].hp <= 0 && B.sendIn && B.sendIn.pick && B.sendIn.k === 0 && B.sendIn.turn === B.turn) out.add(B.sendIn.pick.pid);
      const own = partnerSplit(dbl);   // (v83) never the partner trainer's Pokémon
      const ok = g => g && g.hp > 0 && !out.has(g.pid) && (!own || own.has(g.pid));
      const fromPlan = planned && planned.thenTo != null ? party[planned.thenTo] : null;
      let g = ok(fromPlan) ? fromPlan : null;
      if (!g) {
        const sim = gameBattle();
        const to = sim ? sim.policies.p.replace(sim, 'p', SIM.mulberry32(1), pivot ? 'pivot' : 'faint', dbl ? Math.min(k, sim.p.slots.length - 1) : 0) : null;
        g = to != null && ok(party[to]) ? party[to] : null;
        // the planner had none (or named one that's out): the healthiest one on the bench
        if (!g) g = party.filter(ok).sort((x, y) => y.hp / (y.maxHp || 1) - x.hp / (x.maxHp || 1))[0] || null;
      }
      // (v83) Giovanni (Dec 15): Lapras came in at 1% against Garchomp and the Coach said attack; it went down before it
      // moved. One that can't take a hit and can't hit first gives way to one that can; if none can, the card says so.
      let doomed = false;
      if (g) {
        const fate = sendInFate(party, g);
        if (fate && fate.doomed) {
          const alt = party.filter(x => ok(x) && x !== g).map(x => ({ x, f: sendInFate(party, x) })).filter(y => y.f && !y.f.doomed)
            .sort((a, b) => a.f.risk - b.f.risk)[0];
          if (alt) g = alt.x; else doomed = true;
        }
      }
      if (g) pick = { pid: g.pid, s: g.s, name: gameName(g), why: pivot ? (mid && mid.move) || (planned && planned.label.replace(/^Use /, '')) || 'switch' : 'faint', doomed };
    } catch (e) { pick = null; }
    B.sendIn = { key, pick, k, turn: B.turn };
    return pick;
  }
  /** (v133) in a double, against whichever foe is worse for it.
   *  (v83) How one of yours fares coming in now against the foe that's out: doomed when it can't survive the hit and can't
   *  move first (hazards and the foe's boosts counted): every damage roll of its best hit knocks it out first. */
  function sendInFate(party, g) {
    const sim = gameBattle(); if (!sim) return null;
    const i = party.indexOf(g), b = sim.p.team[i], foes = SIM.actives(sim, 'a').filter(f => f && !f.fainted);
    if (!b || !foes.length) return null;
    const hz = SIM.hazardDamage ? SIM.hazardDamage(sim, 'p', b) : 0, left = b.hp - hz;
    if (left <= 0) return { risk: 1, doomed: true };
    const bs = Object.assign(SIM.specNow(b), { entry: true, hpPct: 100 * left / b.maxHp });
    const pct = 100 * left / b.maxHp;
    // doomed: it goes down to their hit, every damage roll, before it moves
    return foes.map(foe => {
      const mu = E.matchup(bs, Object.assign(SIM.specNow(foe), { entry: false }), Object.assign({ weather: sim.weather, entry: true }, SIM.muField(sim, 'p'))), th = mu.threat;
      return { risk: mu.risk, doomed: !mu.meFirst && !!th && th.minPct >= pct };
    }).reduce((x, y) => (y.doomed > x.doomed || (y.doomed === x.doomed && y.risk > x.risk) ? y : x));
  }
  /** The autopilot's bar: the button that starts it, or what it's doing and Stop. */
  function pilotHTML(cls) {
    const B = GL.battle, P = GL.pilot;
    if (!B || !PLAY || !PLAY.inGame || B.double) return '';
    const wrap = h => (cls ? `<section class="${cls}">${h}</section>` : h);
    if (!P) return wrap(`<div class="nx-acts"><button class="btn primary nx-auto" data-pc="pilot">▶ Let the Coach battle</button></div>`);
    return wrap(`<div class="nx-acts nx-auto-on" role="status"><span class="nx-auto-what">${P.paused ? `⏸ Your call: ${esc(P.paused)} The Coach carries on after.` : '🤖 The Coach is battling for you. Any button takes over.'}</span><button class="btn small" data-pc="pilot-stop">Stop</button></div>`);
  }
  /** (v99) Where this turn's played-out check is: 'wait' (running, no answer yet: CHECK_FIRST at most), 'lead' (running,
   *  with a leader so far: CHECK_CAP at most, then what it has counts as its answer), 'done', or 'none' (no check this
   *  turn, it failed, or it's another turn's). */
  const CHECK_FIRST = 20000, CHECK_CAP = 45000;
  function checkState(B) {
    const adv = B.adv, j = B.check;
    if (!adv || !j || j.dbl || j.sig !== adv.sig) return 'none';
    if (j.state === 'done') return j.res ? 'done' : 'none';
    if (j.state !== 'running') return 'none';
    const t = Date.now() - (j.at || 0);
    if (j.lead) return t < CHECK_CAP ? 'lead' : 'done';
    return t < CHECK_FIRST ? 'wait' : 'none';
  }
  const lockedNow = B => { const L = B.locked; return !!L && L.turn === B.turn; };
  /** (Dec 13) Still thinking: the played-out check for this turn has no answer yet. The card shows "Thinking…" instead
   *  of a pick that might change a moment later. (v99) Only until its first round is in (it used to wait for the whole
   *  check, 8 seconds at most, then keep the planner's pick). */
  function thinking(B) {
    const adv = B.adv;
    if (!adv || !adv.opts || lockedNow(B)) return false;
    return checkState(B) === 'wait';
  }
  /** (v99) While the check is still deepening (the pick shown is its leader so far): a short line for the card. */
  function checkSoFar(B) {
    if (lockedNow(B) || checkState(B) !== 'lead') return '';
    return `Still playing it out… ${Math.round(100 * (B.check.frac || 0))}%`;
  }
  /** (v99) The check is still at work on this turn (the card shows its leader so far): the Coach battling for you waits
   *  for its answer. */
  function checking(B) {
    const adv = B.adv;
    if (!adv || !adv.opts || lockedNow(B)) return false;
    const s = checkState(B);
    return s === 'wait' || s === 'lead';
  }
  /** (Dec 13) The turn's pick: thought through first (null while thinking), then kept for the rest of the turn so it
   *  doesn't flip when the screen re-reads. It's dropped only if the Pokemon out changes or the pick can't be done any
   *  more (a switch to one that fainted). */
  function turnPick(B) {
    const adv = B.adv; if (!adv || !adv.opts || !adv.opts[0]) return null;
    const party = GL.party.filter(Boolean), me = GL.mons[0], who = me && me.s ? `${me.s}:${me.lv}` : '';
    const L = B.locked;
    if (L && L.turn === B.turn && L.who === who) {
      const o = adv.opts.find(x => x.key === L.key) || L.pick;
      const gone = o.type === 'switch' && (!party[o.to] || party[o.to].hp <= 0);
      if (!gone) return o;
    }
    if (thinking(B)) { if (typeof logCall === 'function') logCall(B, 'think'); return null; }
    const cs = checkState(B), chk = checkedPick(B), pick = chk || adv.opts[0];
    // (v94) the run log: the pick the card shows, and when (a pick dropped and picked again later in the turn shows too).
    // (v99) 'lead': the check's leader so far, while it deepens
    // (v129) 'held': the planner's safe pick kept while the check's early read leans to one likely to lose a Pokémon
    const held = cs === 'lead' && !chk && B.check && B.check.lead && B.check.lead.pick && B.check.lead.pick.key !== (adv.opts[0] || {}).key;
    if (typeof logCall === 'function') logCall(B, 'pick', pick, held ? 'held' : cs === 'lead' ? 'lead' : chk ? 'check' : L && L.turn === B.turn ? 'again' : 'plan');
    // (v99) kept for the rest of the turn once the check is done (until then the leader can still change)
    if (cs !== 'lead') B.locked = { turn: B.turn, who, key: pick.key, pick };
    return pick;
  }
  /** (v95) What the card says when the turn is hard: asleep and still staying in (why), or a lost position (say so, don't
   *  feed it a second Pokémon, and who to keep for after). '' when neither. The battle as a whole counts as lost when the
   *  played-out check finds no line that wins even 3 times in 100. */
  function hardTurnLine(B, pick) {
    const adv = B.adv; if (!adv || !pick) return '';
    const nm = (adv.me && adv.me.name) || 'Yours', bits = [];
    if (adv.me && adv.me.asleep > 0 && pick.type === 'move' && adv.sleepWhy)
      bits.push(`${nm} is asleep (${adv.me.asleep} more turn${adv.me.asleep === 1 ? '' : 's'}) and can’t move: ${adv.sleepWhy}`);
    if (adv.lost) {
      const j = B.check, allLose = j && j.state === 'done' && j.sig === adv.sig && j.res && j.res.list && j.res.list.length && j.res.list.every(x => x.pWin < 0.03);
      bits.push(`${nm} faints whatever you pick${pick.type === 'move' ? ', and switching only loses a second one' : ''}${adv.lost.save ? `. Keep ${adv.lost.save} for after: it does best against this one` : ''}`);
      if (allLose) bits.push('From here every line likely loses the battle: hit as hard as you can, or reset');
    }
    if (!bits.length) { const sac = sacrificeLine(B, pick); if (sac) bits.push(sac); }
    return bits.join('. ');
  }
  /** (v110) A planned loss, said as one: the pick likely costs a Pokémon (staying in at 50% or more, or a switch-in the
   *  planner marked a sacrifice), and what the other way would cost: the best switch's hit coming in and its chance to
   *  faint, or staying in's, and the played-out battles' odds for both once the check has them. '' otherwise. */
  function sacrificeLine(B, pick) {
    const adv = B.adv, opts = (adv && adv.opts) || [];
    if (!pick || !opts.length) return '';
    const nm = (adv.me && adv.me.name) || 'Yours', pc = p => `${Math.round(100 * p)}%`;
    const po = opts.find(o => o.key === actKey(pick)) || null;
    const done = checkState(B) === 'done' && B.check.res && B.check.res.list ? B.check.res.list : null;
    const won = o => { const r = done && o ? done.find(x => x.key === o.key) : null; return r && r.n ? r.pWin : null; };
    const odds = (a, la, b, lb) => (won(a) != null && won(b) != null ? ` Played out: ${la} wins ${pc(won(a))}, ${lb} ${pc(won(b))}.` : '');
    const who = o => shortName(o.label.replace(/^Switch to /, ''));
    if (pick.type === 'move' && po && po.risk >= 0.5) {
      const sw = opts.find(o => o.type === 'switch');
      if (!sw) return '';
      const hit = [sw.entryPct >= 1 ? `takes about ${Math.round(sw.entryPct)}% coming in` : '', sw.risk >= 0.05 ? `faints ${pc(sw.risk)}` : ''].filter(Boolean).join(', ') || 'costs more';
      return `Planned loss: ${nm} likely faints (${pc(po.risk)}), the cheapest choice. Switching to ${who(sw)}: ${hit}.${odds(po, 'staying', sw, 'switching')}`;
    }
    if (pick.type === 'switch' && po && po.sac) {
      const stay = opts.find(o => o.type === 'move');
      return `Planned loss: ${who(po)} likely faints coming in (${pc(po.risk)}), the cheapest choice.${stay ? ` Staying in: ${nm} faints ${pc(stay.risk)}.` : ''}${odds(po, 'switching', stay, 'staying')}`;
    }
    return '';
  }
  /** The played-out check's pick when it overrules the planner's (null otherwise): its answer once done, its leader so far
   *  while it runs. (v99) The check decides: no more vetoes over it (v83 a pick that likely faints, v92 away from a sure
   *  knockout, v95 a likely knockout into a switch). Played out over whole battles they cost more than they saved: on
   *  four late boss fights (8 battles each) the planner alone won 0.53 of the time and lost 4.4 Pokémon a fight, the
   *  check every turn 0.94 and 1.7. Its own bars stay: a sacrifice has to win clearly, and the pick is the planner's unless
   *  another beats it by more than the noise. */
  /** (v129) A pick the planner rates safe (under SAFE_RISK to faint) swapped for one it rates likely to lose a Pokémon
   *  (RISKY_RISK or more, or a sacrifice), or for one the planner didn't list (its risk unknown). */
  const SAFE_RISK = 0.5, RISKY_RISK = 0.8;
  function riskySwap(top, o) {
    if (!top || !(top.risk < SAFE_RISK)) return false;
    return !o || !!o.sac || !(o.risk < RISKY_RISK);
  }
  function checkedPick(B) {
    const j = B.check, adv = B.adv, s = checkState(B);
    if (!adv || !adv.opts || (s !== 'done' && s !== 'lead')) return null;
    const res = j.state === 'done' ? j.res : j.lead;
    if (!res || !res.pick) return null;
    const p = res.pick, top = adv.opts[0];
    if (!top || p.key === top.key) return null;
    const o = adv.opts.find(x => x.key === p.key) || null;
    // (v129) the check's early read (its leader after a round or two of a few battles) doesn't swap a pick the planner
    // rates safe for one it rates likely to lose this Pokémon (or the one coming in): only its finished answer can. A run
    // ended this way at Giovanni: Hypnosis (27%) swapped half a second in for a switch into Torterra's second Shell Smash
    // (95%); played out, Hypnosis lost nobody 31% of the time, the switch 4%. In the player's logs 9 of 1,079 turns showed
    // such an early swap, and 3 of them lost a Pokémon that turn or the next
    if (s === 'lead' && riskySwap(top, o)) return null;
    return o || { type: p.type, id: p.id, z: !!p.z, to: p.to, label: p.label, key: p.key, dmg: null };
  }

