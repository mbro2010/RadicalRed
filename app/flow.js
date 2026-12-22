/* A run as one path, in the order you play it.
 *
 * Chapters follow Hardcore's level caps: each ends with the fight that raises the cap (a badge, an admin, a
 * rival). Inside a chapter come the areas to catch in and the fights, in story order. The fights and their order
 * are the boss table's (the game's own progression); fights with the same trainer and cap next to each other are
 * versions of one fight (the rival's three, a leader's alternate teams), except generic Grunts and Goons, who are
 * separate trainers. Areas are placed by FireRed's map order, checked against where each boss fight starts in the
 * ROM's scripts (every area comes before the fights held there) and the wild levels; areas with only fishing or
 * surfing come up once you'd have a rod (Radical Red hands out the Old Rod in Viridian City) or Surf. Nothing here
 * locks you in: an area can be logged from any step, and fights can be taken in another order.
 *
 * A run can change the order (run.route): a move puts an optional fight, or an area, right before another fight. The
 * Coach suggests such moves from the world data (what each optional fight opens, and what each place needs: tools/
 * world_logic.py), so the path follows the order you actually play (the south of Cerulean before Bugsy and Misty).
 *
 * Pure functions over the game data and a run's state, so the page and the tests share them. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createFlow = factory;
})(typeof self !== 'undefined' ? self : this, function createFlow(D, mode, routeIn) {
  'use strict';
  const ROD = 'rod', SURF = 'surf';
  // [area, the fight it comes before (trainer, level cap, which of that name at that cap), what you need there]
  const PLACES = [
    ['Route 1', 'Terry', 16], ['Viridian City', 'Terry', 16], ['Pallet Town', 'Terry', 16, 0, ROD], ['Route 21', 'Terry', 16], ['Route 22', 'Terry', 16],
    ['Route 2', 'Terry', 16], ['Viridian Forest', 'Terry', 16],          // open before the rival on Route 22
    ["Diglett's Cave", 'Falkner', 16], ['Pewter City', 'Falkner', 16],   // its Route 2 end (Lv 7) is open before Falkner
    ['Route 3', 'Sally', 23], ['Route 4', 'Miguel', 23], ['Mt. Moon', 'Miguel', 23],   // Route 4's west end is open before Mt. Moon
    ['Cerulean City', 'Terry', 28, 0, ROD],
    ['Route 24', 'Bugsy', 28], ['Route 25', 'Bugsy', 28],   // Route 24's grass is north of Nugget Bridge: after its trainers
    ['Route 5', 'Jeff', 36], ['Underground Path', 'Jeff', 36], ['Route 6', 'Jeff', 36],
    ['Vermilion City', 'Ann', 36, 0, ROD], ['S.S. Anne', 'Ann', 36, 0, ROD],
    ['Route 11', 'Whitney', 36],
    ['Route 9', 'Alicia', 44], ['Route 10', 'Dana', 44], ['Rock Tunnel', 'Dana', 44],
    ['Lavender Town', 'Aidan', 44], ['Route 8', 'Aidan', 44],
    ['Route 7', 'Mary', 44], ['Celadon City', 'Mary', 44, 0, ROD], ['Route 16', 'Mary', 44],
    ['Rocket Hideout', 'Grunt', 47, 1],
    ['Pokémon Tower', 'Ruth', 56],
    ['Route 12', 'Luca', 56], ['Route 17', 'William', 56], ['Route 18', 'William', 56], ['Route 13', 'Sebastian', 56],
    ['Route 14', 'Terry', 56], ['Route 15', 'Terry', 56], ['Fuchsia City', 'Terry', 56, 0, ROD], ['Route 19', 'Terry', 56, 0, ROD], ['Safari Zone', 'Terry', 56],
    ['Saffron City', 'Terry', 56], ['Silph Co.', 'Terry', 56],
    ['Power Plant', 'Kid', 68, 0, SURF],
    ['Route 20', 'Pryce', 73, 0, SURF], ['Seafoam Islands', 'Pryce', 73, 0, SURF],
    ['Cinnabar Island', 'May', 73, 0, SURF], ['Pokémon Mansion', 'Ted', 76, 0, SURF],
    ['Cerulean Cave', 'Grunt', 79],
    ['Route 23', 'Brendan', 82], ['Victory Road', 'Naomi', 85], ['Indigo Plateau', 'Lorelei', 85],
  ];
  // the Sevii Islands and everything else not listed: after the Champion (their wild Pokémon are at the last cap)
  const LONE = /^(Grunt|Goon)$/;
  const RIVAL_POS = { Squirtle: 0, Bulbasaur: 1, Charmander: 2 };   // order of the rival's three teams in each fight
  const CAPS = D.caps[mode === 'normal' ? 'normal' : 'hardcore'];   // the level caps of the difficulty played

  // ---- fights: the boss table in order, versions of one fight grouped ----
  const groups = [];
  for (const b of D.bosses) {
    if (b.route) continue;
    const g = groups[groups.length - 1];
    const last = g ? D.bosses[g.members[g.members.length - 1]] : null;
    const same = (x, y) => (x.mi != null && y.mi != null ? x.mi === y.mi : x.cap === y.cap);   // the same point of the run
    if (g && !LONE.test(b.n) && last.n === b.n && last.cls === b.cls && same(last, b) && last.i === b.i - 1) g.members.push(b.i);
    else groups.push({ first: b.i, members: [b.i] });
  }
  const groupOf = new Map();
  for (const g of groups) {
    for (const i of g.members) groupOf.set(i, g);
    g.ms = g.members.some(i => D.bosses[i].ms);
  }
  const champ = groups.find(g => D.bosses[g.first].cls === 'Champion');
  // A fight the story order puts before you can reach it (Radical Red's Cycling Road gate wants Erika's and Sabrina's
  // badges, so Route 16-18's trainers come after Sabrina) moves to right after the fight that opens it (the world data:
  // tools/world_logic.py). Fights are never moved earlier: those that open early are offered as they come up.
  const WORLD0 = (D.world || {})[mode === 'normal' ? 'normal' : 'hardcore'] || null;
  if (WORLD0 && WORLD0.seen) {
    const gOfT = new Map();
    for (const g of groups) for (const i of g.members) gOfT.set(D.bosses[i].id, g);
    const pos = new Map(groups.map((g, k) => [g, k]));
    const champAt = champ ? pos.get(champ) : groups.length;
    // the gate of a fight: the last milestone (badge or story fight) the world solver had won when it could first reach
    // it (the solver takes optional fights as soon as it can, so the fight just before isn't the gate; the milestone is)
    const takenAt = new Map((WORLD0.taken || []).map((t, k) => [t, k]));
    const gateOf = t => {
      const s = WORLD0.seen[t];
      if (s == null) return undefined;           // not worked out (after the Champion)
      if (s === 'start') return null;
      for (let k = takenAt.has(s) ? takenAt.get(s) : -1; k >= 0; k--) { const g = gOfT.get(WORLD0.taken[k]); if (g && g.ms) return g; }
      return null;
    };
    const opener = g => {
      let best = null;
      for (const i of g.members) {
        const o = gateOf(D.bosses[i].id);
        if (o === undefined) return null;
        if (o === null) return null;              // reachable before any milestone
        if (best == null || pos.get(o) < pos.get(best)) best = o;   // any version of the fight will do
      }
      return best;
    };
    const order = [], later = new Map();
    const place = g => { order.push(g); const d = later.get(g); if (d) { later.delete(g); d.forEach(place); } };
    for (const g of groups) {
      const o = opener(g);
      if (o && pos.get(o) > pos.get(g) && pos.get(o) < champAt && !g.ms) { if (!later.has(o)) later.set(o, []); later.get(o).push(g); g.after = o.first; continue; }
      place(g);
    }
    for (const d of later.values()) d.forEach(place);
    groups.length = 0; groups.push(...order);
  }
  function variantsOf(i) { const g = groupOf.get(i); return g ? g.members.slice() : [i]; }

  // ---- areas ----
  const areaByName = new Map(D.areas.map(a => [a.n, a]));
  const hasRows = t => Object.values(t).some(rows => rows && rows.length);
  /** Areas with wild Pokemon: the ones the first-encounter rule applies to. */
  function isWild(n) { const a = areaByName.get(n); return !!a && !a.fo && a.parts.some(p => Object.values(p.k).some(hasRows)); }
  function waterOnly(n) {
    const a = areaByName.get(n);
    return isWild(n) && a.parts.every(p => Object.entries(p.k).every(([k, t]) => k === 'water' || k === 'fish' || !hasRows(t)));
  }
  function anchor(name, cap, nth) {
    // PLACES name a fight by its Hardcore cap: the milestones before it say which, in either difficulty
    const hits = D.bosses.filter(b => !b.route && b.n === name && (b.mi != null ? D.caps.hardcore[b.mi] : b.cap) === cap);
    const b = hits[nth || 0];
    if (!b) throw new Error(`flow: no fight "${name}" at cap ${cap}`);
    return groupOf.get(b.i).first;
  }
  const place = new Map();   // area -> { before: first boss of the fight it precedes, need }
  for (const [n, name, cap, nth, need] of PLACES) if (areaByName.has(n)) place.set(n, { before: anchor(name, cap, nth), need: need || null });
  const postAreas = D.areas.map(a => a.n).filter(n => !place.has(n));
  /** What getting an encounter there takes, beyond walking in. */
  const rodAt = ((D.rods || {})['Old Rod'] || [])[0];
  function needOf(n) {
    if (waterOnly(n)) return rodAt ? `Only fishing or surfing here (Old Rod: ${rodAt})` : 'Only fishing or surfing here';
    const p = place.get(n);
    return p && p.need === SURF ? 'Needs Surf to reach' : '';
  }

  // ---- the run's own order (run.route): each move puts an optional fight (by a boss of it) or an area right before
  // another fight, after that fight's own areas; moves to one fight keep their order, and a later move of the same fight
  // or area replaces an earlier one. Milestones stay where the story has them, and nothing crosses the Champion.
  // [{ f: boss index, at: boss index } | { a: area name, at: boss index }] ----
  const firstOf = i => { const g = groupOf.get(+i); return g ? g.first : null; };
  // (v83) the order the game is really played in, by trainer id [fight, the fight it comes before]: Jeff on Route 6 before
  // Misty; Route 9, Rock Tunnel, Route 10 and Route 8 before Lt. Surge; the Hideout's second Grunt before its first. The
  // run's own moves come after these, so a move of yours still wins.
  const PLAYED = [[146, 415], [154, 416], [155, 416], [474, 416], [163, 416], [171, 416], [367, 366]];
  const byId = id => { const b = D.bosses.find(x => !x.route && x.id === id); return b ? b.i : null; };
  routeIn = PLAYED.map(([f, at]) => ({ f: byId(f), at: byId(at) })).filter(m => m.f != null && m.at != null)
    .concat(Array.isArray(routeIn) ? routeIn : []);
  const beyond = i => !!(champ && i > champ.first);        // the post-game
  const movedF = new Map(), movedA = new Map();             // fight (first boss) or area -> the fight it goes before
  for (const m of Array.isArray(routeIn) ? routeIn : []) {
    const at = m && m.at != null ? firstOf(m.at) : null;
    if (at == null) continue;
    if (m.f != null) {
      const f = firstOf(m.f), g = f != null ? groupOf.get(f) : null;
      if (!g || f === at || g.ms || g === champ || beyond(f) !== beyond(at)) continue;
      let a = at, loop = false;
      for (let n = 0; movedF.has(a) && n < groups.length; n++) { a = movedF.get(a); if (a === f) { loop = true; break; } }
      if (loop) continue;
      movedF.delete(f); movedF.set(f, at);
    } else if (m.a != null && place.has(m.a) && beyond(place.get(m.a).before) === beyond(at)) { movedA.delete(m.a); movedA.set(m.a, at); }
  }
  const route = [...movedF].map(([f, at]) => ({ f, at })).concat([...movedA].map(([a, at]) => ({ a, at })));
  const atAnchor = new Map();
  for (const m of Array.isArray(routeIn) ? routeIn : []) {
    // each move at its own fight: the next lines drop it where the item didn't stay (a built-in played move your own
    // route overrides, v83), so an item sits where its move to that fight put it, not where an earlier move did
    const f = m && m.f != null ? firstOf(m.f) : null, at0 = m && m.at != null ? firstOf(m.at) : null;
    const it = f != null && movedF.has(f) ? { f, at: at0 } : m && m.a != null && movedA.has(m.a) ? { a: m.a, at: at0 } : null;
    if (!it) continue;
    const l = atAnchor.get(it.at) || [];
    if (!l.some(x => (it.f != null ? x.f === it.f : x.a === it.a))) l.push(it);
    atAnchor.set(it.at, l);
  }
  // keep each item once, at its last move
  for (const l of atAnchor.values()) for (let k = l.length - 1; k >= 0; k--) { const it = l[k]; if ((it.f != null ? movedF.get(it.f) : movedA.get(it.a)) !== it.at) l.splice(k, 1); }
  for (const [at, l] of atAnchor) atAnchor.set(at, l.filter((it, k) => l.findIndex(x => (it.f != null ? x.f === it.f : x.a === it.a)) === k));

  // ---- the path ----
  const steps = [{ id: 'start', kind: 'start', ch: 0 }, { id: 'starter', kind: 'starter', ch: 0 }];
  let ch = 0;
  const areasAt = first => PLACES.map(p => p[0]).filter(n => place.has(n) && place.get(n).before === first && !movedA.has(n));
  // a fight brought forward takes what comes right before it along (Route 5 and 6 with Jeff); a fight put off leaves it
  // where it was (Route 24 and 25, and the south you went to first, stay before Misty when Bugsy waits)
  const storyPos = new Map(groups.map((g, k) => [g.first, k]));
  const putOff = f => movedF.has(f) && storyPos.get(movedF.get(f)) > storyPos.get(f);
  function emitBefore(g) {
    const post = beyond(g.first);
    const here = areasAt(g.first);
    if (here.length) steps.push({ id: 'areas@' + g.first, kind: 'areas', areas: here, ch, post });
    let run = null;      // moved areas next to each other share a step
    for (const it of atAnchor.get(g.first) || []) {
      if (it.a != null) {
        if (run) run.areas.push(it.a);
        else { run = { id: 'areas@' + g.first + ':' + it.a, kind: 'areas', areas: [it.a], ch, post, moved: true }; steps.push(run); }
      } else { run = null; emit(groupOf.get(it.f)); }
    }
  }
  function emit(g) {
    if (!putOff(g.first)) emitBefore(g);
    steps.push({ id: 'fight@' + g.first, kind: 'fight', g, ch, post: beyond(g.first), moved: movedF.has(g.first) });
    if (g.ms) ch++;
  }
  for (const g of groups) {
    if (champ && g.first > champ.first && !steps.some(s => s.kind === 'champion')) {
      steps.push({ id: 'champion', kind: 'champion', ch });
      ch++;
      if (postAreas.length) steps.push({ id: 'areas@post', kind: 'areas', areas: postAreas, ch, post: true });
    }
    if (!movedF.has(g.first)) emit(g);
    else if (putOff(g.first)) emitBefore(g);
  }
  if (!steps.some(s => s.kind === 'champion')) steps.push({ id: 'champion', kind: 'champion', ch });
  steps.forEach((s, k) => { s.k = k; if (s.post == null) s.post = false; });

  const chapters = [];
  for (const s of steps) {
    let c = chapters[s.ch];
    if (!c) {
      c = chapters[s.ch] = { k: s.ch, cap: CAPS[Math.min(s.ch, CAPS.length - 1)], steps: [], post: false, end: null };
    }
    c.steps.push(s.k);
    if (s.post) c.post = true;
    if (s.kind === 'fight' && s.g.ms) c.end = s.g;
  }
  for (const c of chapters) if (c.post) c.cap = CAPS[Math.min(chapters.filter(x => !x.post).length - 1, CAPS.length - 1)];
  function chapterTitle(c) {
    if (c.post) return 'After the Champion';
    if (!c.end) return 'Victory Road, the Elite Four and the Champion';
    const b = D.bosses[c.end.first];
    return /Badge/.test(b.ms) ? `${b.n} · ${b.ms}` : b.ms;
  }

  /** Which of a fight's teams you'll face: your pick, else the rival's from your starter, else the first. */
  function chosenFight(g, run, rivalLine) {
    const pick = run && run.variants ? run.variants[g.first] : null;
    if (pick != null && g.members.includes(pick)) return pick;
    if (g.members.length === 3 && D.bosses[g.first].cat === 'rival' && RIVAL_POS[rivalLine] != null) return g.members[RIVAL_POS[rivalLine]];
    return g.first;
  }

  /** Where a run stands: each step's state and the step to do now.
   *  run: { started, starter, beaten, skipped, passed, enc, postgame }; opts.starterKnown: a starter is on the team. */
  function progress(run, opts) {
    opts = opts || {};
    const beaten = new Set(run.beaten || []), skipped = new Set(run.skipped || []), passed = new Set(run.passed || []);
    const enc = run.enc || {};
    const out = steps.map(s => {
      const st = { step: s, done: false, won: false, skipped: false, passed: false, open: [] };
      if (s.kind === 'start') st.done = !!run.started || passed.has('start');
      else if (s.kind === 'starter') st.done = !!run.starter || !!opts.starterKnown || passed.has('starter');
      else if (s.kind === 'fight') {
        st.won = s.g.members.some(i => beaten.has(i));
        st.skipped = !st.won && skipped.has(s.g.first);
        st.done = st.won || st.skipped;
      } else if (s.kind === 'areas') {
        st.open = s.areas.filter(n => isWild(n) && !enc[n]);
        st.done = !st.open.length || passed.has(s.id);
      } else if (s.kind === 'champion') st.done = !!run.postgame;
      return st;
    });
    // anything before the last fight you've finished is behind you, as long as every milestone before that fight is
    // done too: an optional fight won early (the Dig Grunt before Misty) doesn't put Misty behind you
    let last = -1, msOk = true;
    out.forEach((st, k) => {
      if (st.step.kind !== 'fight') return;
      if (st.done && msOk) last = k;
      if (st.step.g.ms && !st.done) msOk = false;
    });
    out.forEach((st, k) => { if (k < last && !st.done) st.passed = true; });
    let current = out.findIndex(st => !st.done && !st.passed);
    if (current < 0) current = out.length;
    // the post-game only opens once you choose to keep going after the Champion
    const ci = out.findIndex(st => st.step.kind === 'champion');
    if (current < out.length && out[current].step.post && !run.postgame) current = ci;
    return { steps: out, current, last };
  }

  /** Areas from earlier steps that still have no encounter logged (some need a rod or Surf you didn't have yet). */
  function stillOpen(run, uptoStep) {
    const enc = run.enc || {};
    const out = [];
    for (const s of steps) {
      if (s.k >= uptoStep) break;
      if (s.kind === 'areas') for (const n of s.areas) if (isWild(n) && !enc[n] && !out.includes(n)) out.push(n);
    }
    return out;
  }

  // ---- what's open when, from the ROM's maps (tools/world_logic.py): earlier than the story order puts it ----
  const WORLD = (D.world || {})[mode === 'normal' ? 'normal' : 'hardcore'] || null;
  const stepOfTrainer = new Map();
  for (const s of steps) if (s.kind === 'fight') for (const i of s.g.members) stepOfTrainer.set(D.bosses[i].id, s.k);
  const groupOfTrainer = new Map();
  for (const g of groups) for (const i of g.members) groupOfTrainer.set(D.bosses[i].id, g);
  /** The step after which something opens (-1: from the start), or null when the world data doesn't say. */
  const stepAfter = t => (t === 'start' ? -1 : stepOfTrainer.has(t) ? stepOfTrainer.get(t) : null);
  /** The fight (trainer id) after which you can first meet wild Pokemon in an area, or null. */
  function areaOpensAfter(n) { return WORLD && WORLD.areas[n] != null ? WORLD.areas[n] : null; }
  /** Where you stand in the world: the fights you've won (and whether each is behind you). */
  function wonTrainers(run) {
    const won = new Set();
    for (const i of run.beaten || []) won.add(D.bosses[i] ? D.bosses[i].id : i);
    return won;
  }
  // ---- what you can reach with the fights you've won. The walk says after which fight it first found each boss, map and
  // way of meeting wild Pokemon (its gate); leaving each optional fight out showed what else each needs (WORLD.need,
  // mapNeed, spots: tools/world_logic.py with WL_NEEDS=1). Milestones come in story order: a place needs every
  // milestone the walk had won by its gate. ----
  const taken = (WORLD && WORLD.taken) || [];
  const rank = new Map(taken.map((t, k) => [t, k]));
  const rankOf = t => (rank.has(t) ? rank.get(t) : 1e9);
  const isMs = t => { const g = groupOfTrainer.get(t); return !!(g && g.ms); };
  const msTaken = taken.filter(isMs);
  const reqMemo = new Map(), spotMemo = new Map();
  /** Every fight (trainer id) you must win to reach a place first found after `gate` that needs `needs`. */
  function reqsOf(gate, needs) {
    if (gate == null) return null;
    const key = gate + '|' + (needs || []).join(',');
    if (spotMemo.has(key)) return spotMemo.get(key);
    const out = new Set();
    const add = r => {
      if (r == null || r === 'start' || out.has(r)) return;
      out.add(r);
      const rr = reqsOfFight(r);
      if (rr) rr.forEach(x => out.add(x));
    };
    add(gate);
    const k = rank.get(gate);
    if (k != null) for (const m of msTaken) if (rank.get(m) <= k) add(m);
    for (const r of needs || []) add(r);
    spotMemo.set(key, out);
    return out;
  }
  /** Every fight you must win to reach a boss's battle (null: the world data doesn't say). */
  function reqsOfFight(t) {
    if (reqMemo.has(t)) return reqMemo.get(t);
    reqMemo.set(t, new Set());          // a loop stops here
    const gate = WORLD && WORLD.seen ? WORLD.seen[t] : null;
    const r = gate == null ? null : reqsOf(gate, ((WORLD.need || {})[t]));
    reqMemo.set(t, r);
    return r;
  }
  const missing = (req, won) => (req == null ? null : [...req].filter(t => !won.has(t)).sort((a, b) => rankOf(a) - rankOf(b)));
  /** What you still have to win to reach a fight (any of its versions), an area's wild Pokemon, or a map: trainer ids in
   *  the order the walk won them; [] = you can now; null = the world data doesn't say. */
  function missingFight(g, won) {
    let best = null;
    for (const i of g.members) { const m = missing(reqsOfFight(D.bosses[i].id), won); if (m && (!best || m.length < best.length)) best = m; }
    return best;
  }
  function missingArea(n, won) {
    const sp = WORLD && WORLD.spots ? WORLD.spots[n] : null;
    if (!sp) { const t = areaOpensAfter(n); return t == null ? null : missing(reqsOf(t, null), won); }
    let best = null;
    for (const [gate, needs] of sp) { const m = missing(reqsOf(gate, needs), won); if (m && (!best || m.length < best.length)) best = m; }
    return best;
  }
  function missingMap(key, won) { return !WORLD || WORLD.maps[key] == null ? null : missing(reqsOf(WORLD.maps[key], (WORLD.mapNeed || {})[key]), won); }
  /** The fights you'll have won by a step of the path: the ones you have, and every fight on the path before it. */
  function wonBy(uptoStep, run) {
    const won = wonTrainers(run || {});
    for (const s of steps) {
      if (s.k >= uptoStep) break;
      if (s.kind === 'fight') for (const i of s.g.members) won.add(D.bosses[i].id);
    }
    return won;
  }
  /** Areas the story order puts later that you can already reach with an encounter by a step of the path, or reach once
   *  you win optional fights you can reach by then (the Dig Grunt in Cerulean, once Bill is helped, opens Route 5; then
   *  Jeff on Route 6 opens Vermilion City and Route 11, all before Misty).
   *  [{ area, via: null | trainer id of the last fight it needs, chain: the optional fights it needs, in order }] */
  function openEarly(run, uptoStep) {
    if (!WORLD) return [];
    const enc = run.enc || {};
    const won = wonBy(uptoStep, run);
    const out = [];
    for (const s of steps) {
      if (s.kind !== 'areas' || s.k <= uptoStep || (s.post && !run.postgame)) continue;
      for (const n of s.areas) {
        if (!isWild(n) || enc[n] || out.some(x => x.area === n)) continue;
        const m = missingArea(n, won);
        if (m == null || m.some(isMs)) continue;
        out.push({ area: n, via: m.length ? m[m.length - 1] : null, chain: m });
      }
    }
    return out;
  }
  /** When a map can first be reached: { after: trainer id or 'start', step } or null. */
  function mapOpens(key) {
    if (!WORLD || WORLD.maps[key] == null) return null;
    const t = WORLD.maps[key];
    return { after: t, step: stepAfter(t) };
  }
  /** Side quests, services and trials, each with the step after which its map opens (null: no world data). */
  function sideList() {
    const side = D.side || { extras: [], rematches: [], trials: [] };
    const when = keys => { const s = keys.map(k => mapOpens(k)).filter(Boolean).sort((a, b) => a.step - b.step)[0]; return s || null; };
    return {
      extras: side.extras.map(e => Object.assign({}, e, { open: when(e.m) })),
      rematches: side.rematches.map(r => Object.assign({}, r, { open: when([r.m]) })),
      trials: side.trials.map(t => Object.assign({}, t, { open: when([t.m]) })),
    };
  }

  // ---- where to go from here: the order is yours to choose ----
  const fightStepOf = g => steps.find(s => s.kind === 'fight' && s.g === g);
  const trainerOf = g => D.bosses[g.first].id;
  /** The fight a move goes before: the fight you're at, or the next one after the areas you're at. */
  function anchorAt(P) {
    for (let k = Math.min(P.current, P.steps.length - 1); k < P.steps.length; k++) if (P.steps[k].step.kind === 'fight' && !P.steps[k].done) return P.steps[k].step;
    return null;
  }
  /** What you can do now, and what each optional fight opens. { at: the step you're at, next: the next milestone's step,
   *  fights: [{ g, step, missing: optional fights to win first, ahead: later on the path than you are, beyond: after the
   *  next milestone, opens: { areas, fights, gifts } }], areas: [{ area, step }]: areas the path puts after the next
   *  milestone that you can already reach } */
  function options(run) {
    const P = progress(run);
    const won = wonTrainers(run);
    const at = anchorAt(P);
    const stepState = new Map(P.steps.map(st => [st.step, st]));
    const next = P.steps.find(st => st.step.kind === 'fight' && st.step.g.ms && !st.done);
    const cs = steps.find(s => s.kind === 'champion');
    const lim = next ? next.step.k : cs ? cs.k : steps.length;   // what's before this is already on your way
    const post = !!run.postgame, enc = run.enc || {};
    const side = s => !s.post || post;
    const fights = [];
    for (const g of groups) {
      const s = fightStepOf(g), st = s && stepState.get(s);
      if (!s || g.ms || g === champ || !side(s) || st.done) continue;
      const m = missingFight(g, won);
      if (m == null || m.some(isMs)) continue;
      fights.push({ g, step: s, missing: m, ahead: s.k > P.current, beyond: s.k > lim });
    }
    // what winning each opens (with the optional fights it needs first): areas, other fights, gifts
    const areaList = [];
    for (const s of steps) if (s.kind === 'areas' && side(s)) for (const n of s.areas) if (isWild(n) && !enc[n] && !areaList.some(x => x.n === n)) areaList.push({ n, s });
    const giftList = ((WORLD && WORLD.rewards) || []).filter(r => r.k === 'mon' || r.k === 'puzzle');
    const reach = w => ({
      areas: new Set(areaList.filter(x => { const m = missingArea(x.n, w); return m && !m.length; }).map(x => x.n)),
      fights: new Set(fights.filter(x => { const m = missingFight(x.g, w); return m && !m.length; }).map(x => x.g)),
      gifts: new Set(giftList.filter(r => { const m = missing(reqsOf(r.a, (WORLD.mapNeed || {})[r.m]), w); return m && !m.length; })),
    });
    const now = reach(won);
    for (const f of fights) {
      const w = new Set(won);
      for (const t of f.missing) w.add(t);
      const before = f.missing.length ? reach(w) : now;
      for (const i of f.g.members) w.add(D.bosses[i].id);
      const after = reach(w);
      f.opens = {
        areas: [...after.areas].filter(n => !before.areas.has(n)),
        fights: [...after.fights].filter(g => !before.fights.has(g) && g !== f.g),
        gifts: [...after.gifts].filter(r => !before.gifts.has(r)),
      };
    }
    const areas = areaList.filter(x => x.s.k > lim && now.areas.has(x.n)).map(x => ({ area: x.n, step: x.s }));
    return { P, at, next: next ? next.step : null, fights, areas };
  }
  // a boss team's top level when you fight it at a cap (its levels are fixed, or follow yours: you at the cap)
  const REL = mode === 'normal' ? -2 : 0;
  const partyOf = b => (mode === 'normal' && b.np && b.np.length ? b.np : b.hp || b.party || []);
  function topLevelAt(g, cap) {
    let top = 0;
    for (const i of g.members) for (const m of partyOf(D.bosses[i])) top = Math.max(top, m.lv != null ? m.lv : cap + (m.rel || 0) + REL);
    return top;
  }
  /** The Coach's pick of what to do before the next milestone: the optional fights the path puts after it that open
   *  somewhere new to catch (or a Pokemon gift), with the fights they need first, in the order you can do them, each
   *  followed by the areas it opens; and the areas you can already reach. Fights whose team would be over the level cap
   *  you'd have then are left for later (Normal Mode's Aidan, Lv 37, before Lt. Surge's cap of 34). They go right
   *  before the fight you're at, or after what they need that's already on your way (the Nugget Bridge before the Dig
   *  Grunt). { at: the fight they go before, after: the fights on your way they need first, items: [{ f } | { a }],
   *  fights: [{ g, opens }], areas, gifts } or null. */
  function suggest(run, O) {
    O = O || options(run);
    if (!O.at) return null;
    const enc = run.enc || {};
    const lim = O.next ? O.next.k : Infinity;
    const byG = new Map(O.fights.map(f => [f.g, f]));
    const useful = f => f.opens.areas.some(n => !enc[n] && isWild(n)) || f.opens.gifts.length;
    const needs = f => f.missing.map(t => byG.get(groupOfTrainer.get(t))).filter(Boolean);
    // the fights you'd bring forward, and what they need that's already on your way
    const move = new Set(), stay = new Set();
    // (v83) a fight the played order already puts on your way before the milestone (Jeff, before Misty) still comes
    // forward when it opens somewhere past the milestone (Vermilion, the S.S. Anne, Route 11)
    const past = n => { const s = steps.find(x => x.kind === 'areas' && x.areas.includes(n)); return !!s && s.k > lim; };
    const opensPast = f => f.ahead && f.step.k > O.at.k && f.opens.areas.some(past);
    for (const f of O.fights) {
      if (!(f.beyond || opensPast(f)) || !useful(f) || move.has(f)) continue;
      const pre = needs(f), mv = [f].concat(pre.filter(x => x.beyond));
      const cap = (chapters[O.at.ch] || {}).cap;
      if (cap != null && mv.some(x => topLevelAt(x.g, cap) > cap)) continue;
      mv.forEach(x => move.add(x));
      pre.filter(x => !x.beyond).forEach(x => stay.add(x));
    }
    // right before the fight you're at, or the first fight after what they need that's already on your way
    let k0 = O.at.k;
    for (const x of stay) if (x.step.k >= k0) k0 = x.step.k + 1;
    const doneAt = new Set(O.P.steps.filter(st => st.done).map(st => st.step));
    const at = k0 === O.at.k ? O.at : steps.find(s => s.kind === 'fight' && s.k >= k0 && !doneAt.has(s));
    if (!at || at.k > lim) return null;
    const chosen = [...move].sort((a, b) => rankOf(trainerOf(a.g)) - rankOf(trainerOf(b.g)));
    const items = [], areas = [], gifts = [];
    const ahead = n => { const s = steps.find(x => x.kind === 'areas' && x.areas.includes(n)); return !!s && s.k > lim; };
    // an area the story already puts right before a fight that comes later in this route stays there (Route 5 and 6
    // before Jeff, in the map's order); the rest go right after the fight that opens them
    const later = (n, k) => { const p = place.get(n); return !!p && chosen.slice(k + 1).some(f => f.g.first === p.before); };
    for (const x of O.areas) if (!areas.includes(x.area)) { items.push({ a: x.area }); areas.push(x.area); }
    chosen.forEach((f, k) => {
      items.push({ f: f.g.first });
      for (const n of f.opens.areas) {
        if (areas.includes(n) || !ahead(n) || enc[n]) continue;
        areas.push(n);
        if (!later(n, k)) items.push({ a: n });
      }
      for (const r of f.opens.gifts) if (!gifts.includes(r)) gifts.push(r);
    });
    if (!chosen.length && !areas.length) return null;
    const after = [...stay].filter(x => x.step.k < at.k).sort((a, b) => a.step.k - b.step.k).map(x => x.g);
    return { at, after, items, fights: chosen.map(f => ({ g: f.g, opens: f.opens })), areas, gifts };
  }
  /** The run's route with the suggestion added (each item right before the fight it goes before). */
  function withSuggestion(route, sug) {
    return (route || []).concat(sug.items.map(it => Object.assign({ at: sug.at.g.first }, it)));
  }
  /** Put an optional fight off: right before the milestone after the next one (a chapter later: more Pokemon by then). */
  function postpone(route, g) {
    const s = fightStepOf(g); if (!s || g.ms) return null;
    const ms = steps.filter(x => x.kind === 'fight' && x.g.ms && x.k > s.k && x.post === s.post);
    const to = ms[1] || ms[0];
    return to ? (route || []).concat([{ f: g.first, at: to.g.first }]) : null;
  }
  /** A fight won out of the path's order (an optional one further on): the route that puts it before where you are. */
  function wonEarly(route, run, g) {
    const s = fightStepOf(g); if (!s || g.ms) return null;
    const at = anchorAt(progress(run));
    if (!at || at.k >= s.k || at.g === g) return null;
    return (route || []).concat([{ f: g.first, at: at.g.first }]);
  }
  /** Back to the story's order. */
  const storyOrder = () => [];
  /** The milestones (badges, story fights) a fight must be won before, in the walk's order: [] when nothing needs it
   *  (Bugsy), null without the world data. */
  function neededFor(t) {
    if (!WORLD || !WORLD.seen) return null;
    return msTaken.filter(m => m !== t && (reqsOfFight(m) || new Set()).has(t));
  }
  /** Put a fight right before another one (fight it now: before the fight you're at). */
  function moveBefore(route, g, at) {
    const s = fightStepOf(g); if (!s || g.ms || !at || at === g) return null;
    return (route || []).concat([{ f: g.first, at: at.first }]);
  }

  // ---- everything you can get before a fight ----
  const speciesIds = new Set(D.species.map(s => s.i));
  /** Is a place found after fight t (that needs `needs`) open by a step: everything it needs is on the path before that
   *  step or won, or is an optional fight you can win by then (the Dig Grunt). */
  function gateOpen(t, uptoStep, won, needs) {
    if (t === 'start') return true;
    const w = wonBy(uptoStep, { beaten: [] });
    if (won) won.forEach(x => w.add(x));
    const m = missing(reqsOf(t, needs), w);
    return !!m && !m.some(isMs);
  }
  /** The TMs you can have before a step of the run (Radical Red's TMs are reusable: once you have one, any of your
   *  Pokemon can learn it). Map(TM index -> { after, map, area, how: 'found' | 'hidden' | 'gift' | 'shop', via }), the
   *  earliest way on your path (via null), else one an optional fight you can reach opens (via: its trainer id). */
  function tmsBefore(uptoStep, run) {
    const out = new Map();
    if (!WORLD || !WORLD.tms) return out;
    const won = wonBy(uptoStep, run || {});
    for (const [t, list] of Object.entries(WORLD.tms)) {
      for (const [after, map, how, area] of list) {
        const m = after === 'start' ? [] : missing(reqsOf(after, (WORLD.mapNeed || {})[map]), won);
        if (!m || m.some(isMs)) continue;
        const via = m.length ? m[m.length - 1] : null;
        const cur = out.get(+t);
        if (!cur || (cur.via != null && via == null) || (cur.how === 'shop' && how !== 'shop' && (via == null) === (cur.via == null))) out.set(+t, { after, map, area: area || null, how, via });
      }
    }
    return out;
  }
  /** (Dec 14, v66) What you still have to win before you can get a TM (its quickest way, shops included): trainer ids in
   *  the order the walk won them; [] = you can get it now; null = the world data doesn't say where it is. */
  function tmNeeds(t, uptoStep, run) {
    const list = WORLD && WORLD.tms ? WORLD.tms[t] : null;
    if (!list) return null;
    const won = wonBy(uptoStep, run || {});
    let best = null;
    for (const [after, map] of list) {
      const m = after === 'start' ? [] : missing(reqsOf(after, (WORLD.mapNeed || {})[map]), won);
      // the way that opens first: the one whose last fight comes earliest in the walk
      const at = x => (x.length ? rankOf(x[x.length - 1]) : -1);
      if (m && (!best || at(m) < at(best) || (at(m) === at(best) && m.length < best.length))) best = m;
    }
    return best;
  }
  /** Every Pokémon you can get before a step of the run, and where: wild ones in the areas on the path before it and in
   *  those that open earlier (grass, caves and Rock Smash; fishing once that rod is in reach; surfing only after the Soul
   *  Badge), and the gifts and eggs the world data reaches by then (tools/world_logic.py). An area's chance for a species
   *  is its best spot (part of the area, time of day). Areas you've had your encounter in are left out.
   *  { species: Map(sid -> [{ area, how, pct, lv, via }]), areas: Map(area -> via), items: Set of item ids found there }
   *  via: null on the path, true open early, or the trainer id of the optional fight that opens it. */
  /** (v132) The Celadon Game Corner's prize room (map 10.15, the script at 0x0904575D) sells these at Lv 30: you choose
   *  which, for $100,000 (twice that shiny), with its Hidden Ability if you ask. Open once Erika is beaten. The world walk
   *  follows only the first of its menu, so they are listed here. */
  const PRIZES = { area: 'Celadon City', after: 417, lv: 30, cost: 100000, mons: [147, 246, 398, 395, 500, 532, 496, 689, 686, 812, 999, 1177, 787, 1140, 1195] };
  function sourcesBefore(uptoStep, run) {
    run = run || {};
    const enc = run.enc || {}, won = wonTrainers(run);
    const areas = new Map(), by = wonBy(uptoStep, run);
    for (const s of steps) {
      if (s.k >= uptoStep) break;
      // (v132) only where the world walk says you can be by then: the path lists some areas before the badge that opens
      // them (Fuchsia and Routes 14, 15 and 19 before Silph Co., and the Super Rod with them)
      if (s.kind === 'areas' && !(s.post && !run.postgame)) for (const n of s.areas) if (!areas.has(n) && !(missingArea(n, by) || []).some(isMs)) areas.set(n, null);
    }
    for (const x of openEarly({ beaten: run.beaten || [], enc: {}, postgame: run.postgame }, uptoStep)) if (!areas.has(x.area)) areas.set(x.area, x.via == null ? true : x.via);
    const soul = steps.find(s => s.kind === 'fight' && s.g.members.some(i => D.bosses[i].ms === 'Soul Badge'));
    const surf = !!soul && soul.k < uptoStep;
    const rodOk = rod => { const w = ((D.rods || {})[rod] || [])[0]; return !w || areas.has(w); };
    const species = new Map();
    const add = (sid, src) => {
      if (!speciesIds.has(sid)) return;
      const l = species.get(sid) || [];
      const same = l.find(x => x.area === src.area && x.how === src.how);
      if (same) { same.pct = Math.max(same.pct, src.pct); same.lv = Math.max(same.lv || 0, src.lv || 0); } else l.push(src);
      species.set(sid, l);
    };
    for (const [n, via] of areas) {
      const a = areaByName.get(n);
      if (!a || a.fo || enc[n]) continue;
      for (const part of a.parts) for (const [kind, t] of Object.entries(part.k)) {
        if (kind === 'water' && !surf) continue;
        for (const rows of Object.values(t)) {
          // one time table of one spot: a species' slots add up
          const here = new Map();
          for (const r of rows || []) {
            if (kind === 'fish' && !rodOk(r[4])) continue;
            const key = r[0] + '|' + (r[4] || '');
            const x = here.get(key) || { sid: r[0], pct: 0, lv: 0, how: kind === 'fish' ? r[4] || 'fishing' : kind };
            x.pct += r[3]; x.lv = Math.max(x.lv, r[2]);
            here.set(key, x);
          }
          for (const x of here.values()) add(x.sid, { area: n, how: x.how, pct: Math.min(100, x.pct), lv: x.lv, via });
        }
      }
    }
    // gifts and eggs the world walk reaches by then; the area is where the ROM's scripts hand that species out
    for (const r of (WORLD && WORLD.rewards) || []) {
      if (r.k !== 'mon' || !gateOpen(r.a, uptoStep, won, (WORLD.mapNeed || {})[r.m])) continue;
      const [sid, lv, kind] = r.w;
      if (r.a === PRIZES.after && lv === PRIZES.lv && PRIZES.mons.includes(sid)) continue;   // sold, below
      const fk = kind === 'egg' ? 'e' : 'g';
      let area = null;
      for (const [n, f] of Object.entries(D.finds || {})) if ((f.g || []).some(([k2, s2, l2]) => k2 === fk && s2 === sid && (fk === 'e' || l2 === lv))) { area = n; break; }
      if (kind !== 'egg' && area && enc[area]) continue;   // (v132) a gift is its area's encounter; an egg counts where it hatches
      const m = missing(reqsOf(r.a, (WORLD.mapNeed || {})[r.m]), wonBy(uptoStep, run)) || [];
      add(sid, { area: area || 'a gift', how: kind === 'egg' ? 'egg' : 'gift', pct: 100, lv: lv || 1, via: m.length ? m[m.length - 1] : null });
    }
    if (WORLD && areas.has(PRIZES.area) && !enc[PRIZES.area] && gateOpen(PRIZES.after, uptoStep, won)) {
      for (const sid of PRIZES.mons) add(sid, { area: PRIZES.area, how: 'prize', pct: 100, lv: PRIZES.lv, cost: PRIZES.cost, via: areas.get(PRIZES.area) });
    }
    // items lying around (or sold) where you'll have been: what an item evolution can use
    const items = new Set();
    for (const [id, list] of Object.entries(D.itemWhere || {})) if (list.some(([n]) => areas.has(n))) items.add(+id);
    return { species, areas, items };
  }

  return { PRIZES, tmNeeds, steps, chapters, groups, champ, PLACES, postAreas, variantsOf, groupOf: i => groupOf.get(i) || null, isWild, waterOnly, needOf, placeOf: n => place.get(n) || null,
    chapterTitle, chosenFight, progress, stillOpen, RIVAL_POS, WORLD, openEarly, areaOpensAfter, mapOpens, sideList, stepAfter, sourcesBefore, tmsBefore, gateOpen,
    route, options, suggest, withSuggestion, postpone, wonEarly, storyOrder, neededFor, moveBefore, anchorAt, topLevelAt, missingFight, missingArea, missingMap, wonBy, groupOfTrainer: t => groupOfTrainer.get(t) || null };
});
