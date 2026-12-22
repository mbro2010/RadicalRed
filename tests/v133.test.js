// v133: double battles. The check behind the card also plays out switching each of yours (or both) out, two Pledge moves
// that join are played as the game does, Truant's loafing turn is read from the battle's text, the check's leader counts
// when time runs out, and the send-in pick for the right-hand battler isn't the one just named for the left.
const fs = require('fs');
const path = require('path');
const { test, assert, D, E, SIM, mon, mid } = require('./lib');
const vm = require('vm');
const APP = path.join(__dirname, '../app');
function page() {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="((?:coach|next)\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any, addEventListener() {}, removeEventListener() {} };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  const lib = require('./lib'); box.__D = lib.D; box.__E = lib.E; box.__ADV = lib.ADV;
  const run = src => vm.runInContext(src, ctx);
  run(`D = __D; E = __E; ADV = __ADV; store.ready = true; S.example = false; S.run = newRun(1); store.saveRun = () => {}; paintSoon = () => {}; render = () => {}; flash = m => (__flash = m);
    __log = []; runLog = (k, d) => __log.push(Object.assign({ k }, d));`);
  return { run, box };
}
const none = { type: 'move', id: mid('Splash') };
const joined = (mv, foe) => {
  const st = SIM.newBattle([mon('Snorlax', 60, { moves: ['Splash'] }), mon(foe || 'Blissey', 60, { moves: ['Splash'] })],
    [mon('Simisear', 40, { moves: [mv[0]] }), mon('Simisage', 40, { moves: [mv[1]] })], { doubles: true });
  st.opts.record = true;
  const at = i => ({ type: 'move', id: mid(mv[i]), target: { side: 'p', slot: 0 } });
  st.policies = { p: { chooseAll: () => [none, none], replace: () => null }, a: { chooseAll: () => [at(0), at(1)], replace: () => null } };
  SIM.playTurn(st, SIM.expectedDice());
  return st;
};
test('v133 Pledges: Fire and Grass join into one Fire move and a sea of fire that hurts all but Fire types', () => {
  const st = joined(['Fire Pledge', 'Grass Pledge']), [lax, bliss] = st.p.team;
  const moves = st.events.filter(e => e.type === 'move' && e.side === 'a');
  assert(moves.length === 1 && moves[0].move === mid('Fire Pledge'), 'one move: ' + JSON.stringify(moves));
  assert(st.p.sea === 3 && !st.a.sea, 'three more turns on your side: ' + st.p.sea);
  assert(bliss.maxHp - bliss.hp === Math.floor(bliss.maxHp / 8), 'an eighth for the one that wasn’t hit');
  assert(lax.hp < lax.maxHp * 7 / 8, 'the other took the hit too');
  const f = joined(['Fire Pledge', 'Grass Pledge'], 'Arcanine').p.team[1];
  assert(f.hp === f.maxHp, 'a Fire type isn’t hurt');
});
test('v133 Pledges: Grass and Water make a swamp (a quarter of the Speed), Water and Fire a rainbow; the same two don’t join', () => {
  const s = joined(['Water Pledge', 'Grass Pledge']);
  assert(s.p.swamp === 3 && !s.p.sea, 'swamp');
  const fast = SIM.speed(s, s.p.team[1]); s.p.swamp = 0;
  assert(fast === Math.floor(SIM.speed(s, s.p.team[1]) / 4), 'a quarter');
  const r = joined(['Fire Pledge', 'Water Pledge']);
  assert(r.a.rainbow === 3 && !r.p.rainbow, 'a rainbow on their own side');
  const same = joined(['Fire Pledge', 'Fire Pledge']);
  assert(!same.p.sea && same.events.filter(e => e.type === 'move' && e.side === 'a').length === 2, 'two of the same: two moves');
});
test('v133 Pledges: the sea of fire is read from the battle’s text', () => {
  const t = ['The two moves are joined! It’s a combined move!', 'A sea of fire enveloped your team!'];
  assert(SIM.fieldTimers([t]).sea.p === 3 && SIM.fieldTimers([t, [], []]).sea.p === 1 && SIM.fieldTimers([t, [], [], []]).sea.p === 0, 'four turns');
  const w = SIM.fieldTimers([['A swamp enveloped the opposing team!']]);
  assert(w.swamp.a === 3 && !w.swamp.p && !w.sea.a, 'a swamp on theirs');
  assert(!SIM.fieldTimers([['Go! Swampert!', 'Swampert used Muddy Water!']]).swamp.p, 'Swampert is no swamp');
});
test('v133 doubles: a sleeping one’s switch is among the pairs played out, after the planner’s own four', () => {
  const st = SIM.newBattle([mon('Raichu', 40, { moves: ['Thunderbolt', 'Quick Attack'] }), mon('Nidoqueen', 40, { moves: ['Cut', 'Sludge Bomb', 'Superpower', 'Dig'] }),
    mon('Steelix', 40, { moves: ['Iron Tail'] }), mon('Snorlax', 40, { moves: ['Body Slam'] })],
  [mon('Hypno', 42, { moves: ['Psychic'] }), mon('Aerodactyl', 42, { moves: ['Rock Slide'] })], { doubles: true });
  const q = st.p.team[1]; q.status = 'slp'; q.sleep = 2;
  st.policies = { p: SIM.doublesPlanner(), a: SIM.bossPolicy() };
  const four = SIM.doublesPlanner({ top: 4 }).decide(st, 'p').top, c = SIM.doublesCands(st, 'p');
  assert(c.length > four.length && c.length <= 9 && new Set(c.map(x => x.key)).size === c.length, 'more, none twice: ' + c.length);
  four.forEach((x, i) => assert(x.combo.every((a, k) => a.type === c[i].acts[k].type && a.id === c[i].acts[k].id && a.to === c[i].acts[k].to), 'the planner’s ' + i));
  const out = k => new Set(c.filter(x => x.acts[k].type === 'switch' && x.acts[1 - k].type === 'move').map(x => x.acts[k].to));
  assert(out(1).size === 2 && out(0).size >= 1, 'both switch-ins for the sleeping one, and the other’s');
  assert(c.some(x => x.acts.every(a => a.type === 'switch') && x.acts[0].to !== x.acts[1].to), 'both out');
});
test('v133 doubles: out of time, the check’s leader so far is the pick; with none yet the card waits a little longer', () => {
  const { run } = page();
  run(`logCall = () => {}; __B = (ago, lead) => ({ turn: 3, adv: { sig: 's', recs: [{ who: 'A', label: 'Cut' }, { who: 'B', label: 'Dig' }] },
    check: { dbl: true, sig: 's', state: 'running', at: Date.now() - ago, lead, keys: ['k0', 'k1'], recsOf: [[{ who: 'A', label: 'Cut' }, { who: 'B', label: 'Dig' }], [{ who: 'A', label: 'Cut' }, { who: 'B', label: 'switch to C' }]] } });
    __L = { pick: { rank: 1, key: 'k1' } };`);
  const got = src => JSON.parse(run(`JSON.stringify(dblRecs(${src}))`));
  assert(got('__B(5000, __L)') === null && got('__B(10000, null)') === null, 'still waiting');
  assert(got('__B(9000, __L)')[1].label === 'switch to C', 'the leader');
  assert(got('__B(15000, null)')[1].label === 'Dig', 'nothing played out: the planner’s');
});
test('v133 doubles: Truant loafs after a turn it moved, read from the text', () => {
  const { run } = page();
  const next = (lines, side, name) => { run(`__t = ${JSON.stringify({ turns: lines.map(l => ({ lines: l })) })}`); return run(`truantNext(__t, '${side || 'a'}', '${name || 'Slaking'}')`); };
  assert(next([['The opposing Slaking used Body Slam!']]) === true, 'it moved: it loafs');
  assert(next([['The opposing Slaking used Body Slam!'], ['The opposing Slaking is loafing around!']]) === false, 'it loafed: it moves');
  assert(next([]) === false && next([['Slaking used Body Slam!']]) === false && next([['Slaking used Body Slam!']], 'p') === true, 'whose it is');
});
test('v133 doubles: both of yours down, the right one’s send-in isn’t the one named for the left', () => {
  const { run } = page();
  run(`LIVE = { CB2: { PARTY: 1, BATTLE: 2 }, CTL: { PARTY: 5, IDLE: 6 } }; partnerSplit = () => null; if (!SIM) SIM = { mulberry32: () => () => 0.5, actives: () => [] };
    GL.party = [1, 2, 3, 4].map(pid => ({ pid, n: 'P' + pid, s: 1, hp: pid < 3 ? 0 : 30 * pid, maxHp: 200 })); GL.enemy = [{ hp: 10 }];
    GL.mons = [{ s: 1, pid: 1, hp: 0 }, null, { s: 1, pid: 2, hp: 0 }, null];
    gameBattle = () => ({ p: { slots: [0, 1], team: [] }, policies: { p: { replace: () => 3 } } }); __B = { double: true, turn: 4 }; GL.st = { cb2: 1, ctl: 5, ctl2: 6 };`);
  assert(JSON.parse(run('JSON.stringify(sendInPick(__B))')).pid === 4, 'left');
  run('GL.st = { cb2: 1, ctl: 6, ctl2: 5 }');
  assert(JSON.parse(run('JSON.stringify(sendInPick(__B))')).pid === 3, 'right: the other one');
});
test('v133 buttons: the small ones under the card carry their own background', () => {
  const css = fs.readFileSync(path.join(APP, 'next/next.css'), 'utf8');
  assert(/\.nx-act\.ghost \{[^}]*background: var\(--surface\); color: var\(--ink\)/.test(css), 'background and ink');
});
test('v133 doubles: a copied battle keeps who stands where', () => {
  const four = side => ['Raichu', 'Snorlax', 'Steelix', 'Gyarados'].map((n, i) => mon(n, 40, { key: side + i, moves: ['Tackle'] }));
  const st = SIM.newBattle(four('p'), four('b'), { doubles: true });
  for (const sd of ['p', 'a']) for (const slots of [[1, 3], [2, 0], [1, 0]]) {
    st[sd].slots = slots.slice(); slots.forEach((i, k) => { st[sd].team[i].slot = k; });
    const c = SIM.cloneState(st);
    slots.forEach((i, k) => assert(c[sd].team[i].slot === k && SIM.act(c, sd, k).key === c[sd].team[i].key, `${sd} ${slots}: ${i} is in ${c[sd].team[i].slot}`));
    // and a move aimed at the left one hits it
    if (sd !== 'a') continue;
    c.policies = { p: { chooseAll: () => [0, 1].map(() => ({ type: 'move', id: mid('Tackle'), target: { side: 'a', slot: 0 } })), replace: () => null }, a: { chooseAll: () => [none, none], replace: () => null } };
    const at = c.a.team[slots[0]], by = c.a.team[slots[1]];
    SIM.playTurn(c, SIM.expectedDice());
    assert(at.hp < at.maxHp && by.hp === by.maxHp, 'the left one was hit');
  }
});
