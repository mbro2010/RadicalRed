// Plays whole nuzlocke runs in the battle simulator, the way the Coach would have you play them, and logs every fight.
//
//   node tools/run_player.js <out.jsonl> --runs 1-20 [--lanes 4] [--level quick|check|deep|light] [--miss 0.2] [--mode normal]
//
// One line a run, written as it ends; a run already in the file is left out, so a stopped batch carries on where it was.
// A run cut off partway carries on from its last finished fight (<out>.<run>.part, gone when the run ends).
// Run k is always the same run (its starter, encounters and dice come from k). Results stay OUTSIDE this public repository.
//
// The Coach's side is the page's own code (tests/page.js): who can go (level caps, dupes clause, one encounter an area),
// its moves, TMs, items and natures, the plan, and each turn's pick. The world's side: the encounter tables, the trainers'
// real teams, and the game's AI as ported (ai.js).
//   --level  light: a small plan and the planner's first idea every turn. quick: the page's plan, first ideas.
//            check: and each turn's pick played out, as on a phone. deep: and the deeper search behind a singles plan.
//   --watch 1: a line a fight as it goes. --fights 5: stop each run there.
//   --miss   in this share of their turns the foe does something the Coach's copy of the AI didn't expect. 0: the copy is
//            perfect, which no real game is (the logs: about three in four calls right).
// Left out: ordinary trainers you can walk past, wild battles, eggs, trials, items used up, slips in play.
const fs = require('fs'), path = require('path');
const { fork } = require('child_process');

const args = process.argv.slice(2), opt = {}, pos = [];
while (args.length) { const a = args.shift(); if (a.startsWith('--')) opt[a.slice(2)] = args.shift(); else pos.push(a); }
const O = { level: opt.level || 'quick', miss: +(opt.miss || 0), ...(opt.fights ? { fights: +opt.fights } : {}), mode: opt.mode === 'hardcore' ? 'hardcore' : 'normal' };

function world() {
  const L = require('../tests/lib'), { nextPage } = require('../tests/page'), P = nextPage();
  const { D, E, SIM, ADV } = L;
  P.box.createFlow = P.box.__FLOW; P.box.__mode = O.mode;
  P.run(`fixBossData(D); addRouteTrainers(); S.run = newRun(1, { mode: __mode, care: true }); syncMode(); GL.st = null; this.__S = S;
    this.__api = { planInputs, movePools, setupPool, fightOpts, planMade, tmsHave, capNow, syncMode, trainersNow, newRun, familyOf, prepClear: () => { CARE = null; }, flow: () => FLOW, setRun: r => { S.run = r; } };`);
  return { D, E, SIM, ADV, S: P.box.__S, api: P.box.__api, TIERS: require('../app/starters' + (O.mode === 'normal' ? '-normal' : '') + '.json') };
}

const PLAN = { light: { screenRuns: 4, leadRuns: 6, finalRuns: 60, passes: 1, firstLook: false, polish: 1 } };
const FULL = { screenRuns: 12, leadRuns: 24, finalRuns: 300, again: 0.75 };

async function playRun(no, X, onFight, part) {
  const { D, E, SIM, ADV, S, api, TIERS } = X, dice = SIM.mulberry32((no * 2654435761) >>> 0 || 1), roll = n => Math.floor(dice() * n), one = l => l[roll(l.length)];
  const t0 = process.cpuUsage(), log = [], kept = part ? part.read() : []; let cpu0 = 0;
  // ---- a new run ----
  api.setRun(api.newRun(1, { mode: O.mode, care: true })); S.roster = []; S.plans = {}; S.planBoss = null; api.syncMode(); api.prepClear();
  const FLOW = api.flow(), R = S.run; let keyNo = 0;
  const lastMoves = (s, lv) => { const k = []; for (const [l, id] of (D.learn[s] || { l: [] }).l) if (l > 0 && l <= lv && E.mv(id)) { const at = k.indexOf(id); if (at >= 0) k.splice(at, 1); k.push(id); if (k.length > 4) k.shift(); } return k; };
  const add = (s, lv, met) => { const ab = E.sp(s).a.slice(0, 2).filter(Boolean), m = { key: 'm' + (++keyNo), s, lv, nat: roll(25), ab: one(ab), it: null, mv: lastMoves(s, lv), iv: [31, 31, 31, 31, 31, 31], box: 'box', met }; S.roster.push(m); return m; };
  // the Coach's own starter list, one of its two best tiers
  const list = TIERS.starters.slice().sort((a, b) => b.overall - a.overall).slice(0, 10), st = one(list);
  R.starter = st.s; R.started = 1; R.passed = ['start', 'starter']; add(st.s, 5, 'Starter'); const starter = st.name;

  const owned = () => new Set(S.roster.map(m => api.familyOf(m.s)));
  /** One encounter in each area you can be in by this step; dupes are rolled again. Gifts and the prize room count as the area's. */
  function encounters(step, cap) {
    const src = FLOW.sourcesBefore(step.k, R), by = new Map();
    for (const [sid, l] of src.species) for (const x of l) {
      if (R.enc[x.area] || x.how === 'egg' || (typeof x.via === 'number')) continue;
      if ((x.lv || 1) > cap) continue;
      const a = by.get(x.area) || {}; (a[x.how] = a[x.how] || []).push({ sid, pct: x.pct, lv: x.lv || 1 }); by.set(x.area, a);
    }
    for (const [area, how] of by) {
      const rods = ['Super Rod', 'Good Rod', 'Old Rod'].filter(k => how[k]), kinds = Object.keys(how).filter(k => !/Rod|water|gift|prize/.test(k));
      const pick = how.prize ? 'prize' : kinds.length ? one(kinds) : how.water ? 'water' : rods[0] || (how.gift ? 'gift' : null); if (!pick) continue;
      const mine = owned(), ok = how[pick].filter(x => !mine.has(api.familyOf(x.sid))); if (!ok.length) { if (pick !== 'gift' && pick !== 'prize') R.enc[area] = { r: 'dupes' }; continue; }
      let c;
      if (pick === 'prize') c = ok.sort((a, b) => E.sp(b.sid).s.reduce((x, y) => x + y) - E.sp(a.sid).s.reduce((x, y) => x + y))[0];
      else { let r = dice() * ok.reduce((s, x) => s + x.pct, 0); c = ok.find(x => (r -= x.pct) < 0) || ok[ok.length - 1]; }
      R.enc[area] = { r: 'caught', s: c.sid }; add(c.sid, c.lv, area);
    }
    // what an item, friendship or a move evolves, once you can have it; by level the plan does it itself
    for (const m of S.roster) if (m.box !== 'dead') for (let g = 0; g < 3; g++) {
      const lv = Math.max(m.lv, cap), ways = (E.evoWays(m.s) || []).filter(w => !w.auto && (w.item ? src.items.has(w.item) : [1, 2, 3, 17, 18, 26, 28].includes(w.method)) && (w.lv || (w.item ? 0 : 20)) <= lv);
      if (!ways.length) break;
      const to = ways.map(w => w.to).sort((a, b) => E.sp(b).s.reduce((x, y) => x + y) - E.sp(a).s.reduce((x, y) => x + y))[0], slot = E.sp(m.s).a.indexOf(m.ab);
      m.s = to; m.ab = E.sp(to).a[slot >= 0 ? slot : 0] || E.sp(to).a[0];
    }
    // items found or given on the way
    for (const n of src.areas.keys()) if (!gone.has(n)) { gone.add(n); for (const [id, k, h] of (D.finds[n] || {}).i || []) if (h !== 'h') for (let i = 0; i < k; i++) R.bag.push(id); }
  }
  const gone = new Set();

  async function fight(bi, step, route) {
    const b = D.bosses[bi]; if (b.route) b.cap = api.capNow();
    const cap = b.cap;
    S.planBoss = bi;
    const was = kept[log.length];   // played before the run was cut off: the fight as it went, and everyone as it left them
    if (was) { if (was.e.bi !== bi) throw new Error(`run ${no} can't carry on: fight ${log.length} was ${was.e.n}, now ${b.n}`); log.push(was.e); S.roster.splice(0, S.roster.length, ...was.roster); cpu0 = was.cpu - process.cpuUsage(t0).user / 1e6; return was.e.won; }
    for (const m of S.roster) { m.it = null; if (m.box !== 'dead') m.box = 'box'; }   // everything back in the bag; the plan hands it out again
    const I = api.planInputs(), fo = api.fightOpts(bi), pool = api.setupPool(), moves = api.movePools(I.roster), seed = 11;
    const setup = (six, more) => ADV.planSetup(six, I.team, pool, Object.assign({ moves, doubles: !!fo.doubles }, more));
    const c0 = process.cpuUsage(); let deep = null;
    const kind = route ? 'light' : O.level;
    const base = Object.assign({}, kind === 'light' ? PLAN.light : FULL, fo, { setup, seed });
    let res = await SIM.planFightTwice(I.specs, I.team, base);
    const odds0 = res.odds, planCpu = process.cpuUsage(c0).user / 1e6;
    if (kind === 'deep' && !fo.doubles && res.odds.pNoLoss < 0.97) {
      const keep = { idxs: res.lineup, specs: res.scored.map(x => Object.assign({}, I.specs.find(r => r.key === x.key), x)), lead: res.lead };
      const r2 = await SIM.planDeep(I.specs, I.team, Object.assign({}, base, { keep })); deep = { kept: !!r2.kept, was: res.odds.pNoLoss, now: r2.odds.pNoLoss };
      if (r2.kept) res.odds = r2.odds; else res = r2;
    }
    const deepCpu = process.cpuUsage(c0).user / 1e6 - planCpu;
    const made = api.planMade(Object.assign({}, res, { odds: res.odds }), { roster: I.roster, capped: {}, basis: '', pbi: bi, inputs: 'run' });
    const byKey = new Map(I.specs.map(x => [x.key, x])), scored = made.scored || res.lineup.map(i => I.specs[i]);
    const six = scored.map(x => { const s = Object.assign({}, byKey.get(x.key), x), g = (made.setupBy || {})[x.key]; if (!s.it && g && g.it) s.it = g.it; return s; });
    // the set-up: levels, moves and natures stay with them afterwards
    for (const s of six) { const m = S.roster.find(r => r.key === s.key); Object.assign(m, { s: s.s, lv: s.lv, nat: s.nat, ab: s.ab, mv: (s.mv || []).slice(), box: 'party' }); }
    const at = i => res.lineup.indexOf(i), lead = Array.isArray(res.lead) ? res.lead.map(at) : at(res.lead);
    const c1 = process.cpuUsage(), B = battle(six, I.team, fo, lead, (no * 1000003 + bi * 7919) >>> 0, kind);
    const dead = B.dead.map(d => { const m = S.roster.find(r => r.key === d.key); if (m) m.box = 'dead'; return Object.assign({ n: m ? E.sp(m.s).n : d.key }, d); });
    const e = { bi, n: b.n, cls: b.cls, cap, k: route ? 'route' : b.ms ? 'ms' : 'opt', dbl: !!fo.doubles, ally: !!fo.ally, box: I.specs.length, six: six.map(s => E.sp(s.s).n), said: [r3(odds0.pWin), r3(odds0.pNoLoss)], ...(deep ? { deep } : {}), final: [r3(res.odds.pWin), r3(res.odds.pNoLoss), r3(res.odds.expLosses)],
      won: B.won, end: B.end, turns: B.turns, dead, reads: B.reads, missed: B.missed, left: B.left, cpu: [r1(planCpu), r1(deepCpu), r1(process.cpuUsage(c1).user / 1e6)] };
    if (!B.won) e.theirs = B.theirs;
    if (dead.length || !B.won) e.set = six.map(s => [E.sp(s.s).n, s.lv, D.natures[s.nat].n, s.ab, s.it ? E.itemName(s.it) : null, (s.mv || []).map(id => E.mv(id).f).join('/')].join(' | '));   // what went in, where it went wrong
    log.push(e); if (part) part.add({ e, roster: S.roster, cpu: cpu0 + process.cpuUsage(t0).user / 1e6 }); if (onFight) onFight(e);
    return B.won;
  }

  /** One battle, one roll of the dice. The foe's AI is the port; in `miss` of its turns it does something else it could. */
  function battle(six, team, fo, lead, seed, kind) {
    const odd = SIM.mulberry32((seed ^ 0x5bd1e995) >>> 0 || 1), ai = SIM.bossPolicy(), reads = { s: [0, 0], d: [0, 0] }, missed = {};
    let real = null, rng = null;   // the battle itself (the looks ahead play on copies of it, where the foe is the plain copy of the AI)
    /** What this foe really does, against what the copy of its AI says it will. */
    const really = (st, m, a, said) => {
      let did = a;
      if (O.miss && odd() < O.miss && !m.charging && !m.rampage && !m.recharge) {
        const other = SIM.usable(m, st).filter(id => !(a.type === 'move' && a.id === id));
        if (other.length) { did = { type: 'move', id: other[Math.floor(odd() * other.length)] }; if (a.target) did.target = a.target; }
      }
      const ok = said.type === did.type && (did.type === 'switch' || said.id === did.id), k = st.size > 1 ? 'd' : 's'; reads[k][0]++; if (ok) reads[k][1]++; else { const w = `${m.name}: ${said.type === 'switch' ? 'switch' : SIM.meta(said.id).name} > ${did.type === 'switch' ? 'switch' : SIM.meta(did.id).name}`; missed[w] = (missed[w] || 0) + 1; }
      return did;
    };
    const foe = Object.assign({}, ai, {
      choose(st, side, r, explain, peek, slot) {
        if (st !== real || r !== rng || peek) return ai.choose(st, side, r, explain, peek, slot);
        const said = ai.choose(st, side, SIM.expectedDice(), false, true, slot);
        return really(st, SIM.actives(st, side)[0], ai.choose(st, side, r, explain, peek, slot), said);
      },
      chooseAll(st, side, r, peek, explain) {
        if (st !== real || r !== rng || peek) return ai.chooseAll(st, side, r, peek, explain);
        const said = ai.chooseAll(st, side, SIM.expectedDice(), true), acts = ai.chooseAll(st, side, r, peek, explain);
        return acts.map((a, k) => (a && said[k] ? really(st, SIM.actives(st, side)[k], a, said[k]) : a));
      },
    });
    const check = kind === 'check' || kind === 'deep', dbl = !!fo.doubles;
    const me = dbl ? (check ? SIM.checkedDoublesPolicy({ check: { rounds: [8, 12, 24], closeRound: 24 } }) : SIM.doublesPlanner()) : check ? SIM.checkedPolicy({ sure: true, check: { rounds: [12, 12, 24, 48], closeRound: 48, zPick: 1.5 } }) : SIM.plannerPolicy();
    const start = (st, r) => { if (!real) { real = st; rng = r; } }, you = Object.assign({}, me);   // yours pick first each turn, so the first call has the real battle
    you.choose = (st, side, r, ...x) => { start(st, r); return me.choose(st, side, r, ...x); };
    if (me.chooseAll) you.chooseAll = (st, side, r) => { start(st, r); return me.chooseAll(st, side, r); };
    const st = SIM.runBattle(six, team, { seed, lead, doubles: dbl, ally: fo.ally || null, player: you, ai: foe, maxTurns: 100 });
    const down = st.events.filter(e => e.type === 'faint' && e.side === 'p').map(e => ({ key: e.key, turn: e.turn != null ? e.turn : null, by: String(e.cause || '').slice(0, 60) })).filter(x => six.some(s => s.key === x.key));
    return { won: st.winner === 'p', end: st.winner, turns: st.turn, dead: down, reads, missed, left: st.a.team.filter(m => !m.fainted).length, theirs: st.a.team.map(m => [m.name, Math.round(100 * m.hp / m.maxHp)]) };
  }

  let ended = null, last = null, stopped = false;
  for (const step of FLOW.steps) {
    if (step.post) break;
    if (step.kind !== 'fight') continue;
    api.syncMode();
    const bi = FLOW.chosenFight(step.g, R, st.rival), b = D.bosses[bi];
    encounters(step, Math.max(b.cap, api.capNow()));
    // trainers whose sight you can't get round, on the way
    for (const n of (FLOW.steps[step.k - 1] || {}).areas || []) {
      const a = D.areas.find(x => x.n === n); if (!a) continue;
      for (const r of api.trainersNow(a, api.capNow()).filter(x => x.way && !R.tr[x.id])) { R.tr[r.id] = 1; if (!(await fight(r.i, step, true))) { ended = r; break; } }
      if (ended) break;
    }
    if (ended) break;
    last = b;
    if (!(await fight(bi, step, false))) { ended = b; break; }
    R.beaten.push(...step.g.members); api.prepClear();
    if (O.fights && log.length >= O.fights) { stopped = true; break; }
  }
  const cpu = cpu0 + process.cpuUsage(t0).user / 1e6;
  return { run: no, v: 1, o: O, starter, done: !ended && !stopped, end: ended ? { bi: ended.i, n: ended.n, cap: ended.cap, route: !!ended.route } : null, last: last && last.i, fights: log.length, deaths: log.reduce((s, x) => s + x.dead.length, 0), caught: S.roster.length, from: S.roster.map(m => m.met), alive: S.roster.filter(m => m.box !== 'dead').length, cpu: Math.round(cpu), log };
}
const r3 = x => Math.round(1000 * x) / 1000, r1 = x => Math.round(10 * x) / 10;

/** The fights of a run still going, one a line; the settings it began with come first, and other settings start it again. */
function partOf(file) {
  const head = JSON.stringify({ o: Object.assign({}, O, { fights: undefined }) });
  return {
    read() {
      const l = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [], ok = [];
      if (l[0] === head) for (const x of l.slice(1)) try { ok.push(JSON.parse(x)); } catch (e) { break; }   // the last line may be cut short
      fs.writeFileSync(file, [head, ...ok.map(x => JSON.stringify(x))].join('\n') + '\n'); return ok;
    },
    add(x) { fs.appendFileSync(file, JSON.stringify(x) + '\n'); },
  };
}

if (process.send && process.env.RUN_PLAYER) {
  const X = world();
  process.on('message', async no => { if (no == null) process.exit(0); try { process.send({ no, r: await playRun(no, X, opt.watch ? e => process.send({ no, e }) : null, partOf(`${pos[0]}.${no}.part`)) }); } catch (e) { process.send({ no, err: String((e && e.stack) || e) }); } });
  process.send({ ready: true });
} else if (require.main === module) {
  const out = pos[0], m = /^(\d+)-(\d+)$/.exec(opt.runs || '');
  if (!out || !m) { console.log('usage: node tools/run_player.js <out.jsonl> --runs 1-20 [--lanes 4] [--level light|quick|check|deep] [--miss 0.2] [--mode normal|hardcore]'); process.exit(1); }
  if (path.resolve(out).startsWith(path.resolve(__dirname, '..') + path.sep)) { console.error('Results stay outside this public repository.'); process.exit(1); }
  const have = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l).run; } catch (e) { return null; } }) : []);
  const todo = []; for (let k = +m[1]; k <= +m[2]; k++) if (!have.has(k)) todo.push(k);
  for (let i = 0; i < Math.min(+(opt.lanes || 4), todo.length); i++) {
    const w = fork(__filename, process.argv.slice(2), { env: Object.assign({}, process.env, { RUN_PLAYER: '1' }) });
    const next = () => { if (todo.length) w.send(todo.shift()); else if (w.connected) w.send(null); };
    w.on('message', x => {
      if (x.e) { const e = x.e; console.log(`  ${x.no}: ${e.n}@${e.cap}${e.dbl ? '*' : ''} ${e.k}, box ${e.box}, said ${e.final.slice(0, 2).join('/')}, ${e.won ? 'won' : 'LOST'} in ${e.turns}, ${e.dead.length} down, reads ${e.reads.s.join()} ${e.reads.d.join()}, cpu ${e.cpu.join('/')}`); return; }
      if (x.r) { fs.appendFileSync(out, JSON.stringify(x.r) + '\n'); fs.rmSync(`${out}.${x.no}.part`, { force: true }); console.log(`run ${x.no}: ${x.r.starter}, ${x.r.done ? 'finished' : !x.r.end ? 'stopped' : 'lost to ' + x.r.end.n + '@' + x.r.end.cap}, ${x.r.fights} fights, ${x.r.deaths} deaths, ${x.r.cpu} s`); }
      if (x.err) console.log(`run ${x.no} broke: ${x.err.slice(0, 600)}`);
      next();
    });
  }
}
module.exports = { world, playRun };
