// v161: what the boss picks in a double battle, and a hit's damage there, as Radical Red's own code has them. The positions
// are made up (tools/ai_cases.js --doubles); tests/doubles_ai.json holds the game's own scores and picks for them, taken by
// running its AI in an emulator (tools/game_ai.py). Made again with the two tools when the game data changes.
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { SIM, E, D, mon, mid, test, assert } = require('./lib');
const R = path.join(__dirname, '..');
const J = JSON.stringify;
const lead = (mine, theirs, o = {}) => {
  const st = SIM.newBattle(mine, theirs, { doubles: true });
  st.policies = { p: SIM.doublesPlanner(), a: SIM.bossPolicy() }; st.turn = o.turn || 1;
  return st;
};
const m = (n, moves, o) => mon(n, 50, Object.assign({ moves }, o));
/** The scores of the k-th of theirs against each of yours: [{ move: score }] by slot. */
const scores = (st, k = 0) => SIM.bossPolicy().chooseAll(st, 'a', SIM.expectedDice(), true, true)[k].byTarget.map(t => Object.fromEntries(t.scores.map(s => [E.mv(s.id).f, s.score])));

test('v161 doubles: the boss\'s scores and picks are the game\'s own on 60 made-up positions', () => {
  const game = require('./doubles_ai.json'), out = path.join(os.tmpdir(), `dbl_ai_${process.pid}.json`);
  execFileSync(process.execPath, [path.join(R, 'tools/ai_cases.js'), path.join(R, 'data'), path.join(R, 'app/rrdata.json'), out, 'hardcore', String(game.length), '11', '100', '--doubles'], { cwd: R });
  const cases = JSON.parse(fs.readFileSync(out, 'utf8')); fs.unlinkSync(out);
  let same = 0, all = 0, picks = 0, n = 0;
  cases.forEach((c, i) => {
    const g = game[i]; let j = 0;
    assert(J([c.aActive, c.pActive]) === J(g.on), `position ${i} isn't the one the game was asked about: make doubles_ai.json again`);
    g.m.forEach((x, k) => {
      if (!x) return;
      const y = c.coach[j++], ms = c.a[c.aActive[k]].moves;
      assert(J(ms) === J(x.mv), `position ${i}: other moves`);
      for (const t of y.targets) (x.s[t.slot] || []).forEach((v, q) => {
        const s = t.scores.find(z => z.id === ms[q]); if (!v || !s) return;
        const p = Math.max(0, s.score); all++; if (p >= v[0] && p <= v[1]) same++;
      });
      const mine = {}; for (const s of c.seeded) { const z = String(s[j - 1]).startsWith('sw') ? 'sw' : s[j - 1]; mine[z] = (mine[z] || 0) + 1 / c.seeded.length; }
      n++; for (const z in x.pick) picks += Math.min(x.pick[z], mine[z] || 0);
    });
  });
  assert(all > 800 && same / all > 0.92, `scores the same: ${same} of ${all}`);
  assert(picks / n > 0.7, `picks in common: ${(picks / n).toFixed(3)}`);
});
test('v161 doubles: a hit on two does 75%, a screen stops a third with both out, and the abilities next to them count', () => {
  const roll = (from, to, move, set) => {
    const st = lead([m('Snorlax', ['Hyper Voice', 'Body Slam']), m('Mew', ['Splash'], { key: 'mate', ability: (set && set.mate) || 'Synchronize' })], [m('Snorlax', ['Splash'], { key: 'f0' }), m('Mew', ['Splash'], { key: 'f1', ability: (set && set.foeMate) || 'Synchronize' })]);
    if (set && set.screen) st.a.screens.reflect = 5;
    if (set && set.alone) { st.a.team[1].hp = 0; st.a.team[1].fainted = true; }
    const a = st.p.team[0], d = st.a.team[0], id = mid(move);
    return E.rawRolls(SIM.specNow(a), SIM.specNow(d), id, Object.assign({}, SIM.fieldOpts(st, 'a'), SIM.pairOpts(st, a, d, id))).rolls[7];
  };
  const near = (x, y) => Math.abs(x - y) <= 2;
  const voice = roll(0, 0, 'Hyper Voice', { alone: true }), slam = roll(0, 0, 'Body Slam');
  assert(near(roll(0, 0, 'Hyper Voice'), voice * 0.75), 'two targets');
  assert(near(roll(0, 0, 'Body Slam', { screen: true }), slam * 2 / 3), 'Reflect, both out');
  assert(near(roll(0, 0, 'Body Slam', { screen: true, alone: true }), slam / 2), 'Reflect, one left');
  assert(near(roll(0, 0, 'Body Slam', { foeMate: 'Friend Guard' }), slam * 0.75), 'Friend Guard');
  assert(near(roll(0, 0, 'Body Slam', { mate: 'Power Spot' }), slam * 1.3), 'Power Spot');
  const quake = ability => { const st = lead([m('Snorlax', ['Earthquake'], { key: 'q' }), m('Mew', ['Splash'], { key: 'mate', ability })], [m('Snorlax', ['Splash'], { key: 'f0' }), m('Mew', ['Splash'], { key: 'f1' })]), a = st.p.team[0], d = st.p.team[1], id = mid('Earthquake'); return E.rawRolls(SIM.specNow(a), SIM.specNow(d), id, SIM.pairOpts(st, a, d, id)).rolls[7]; };
  assert(quake('Telepathy') === 0 && quake('Synchronize') > 0, 'Telepathy');
  const one = SIM.newBattle([m('Snorlax', ['Body Slam'])], [m('Mew', ['Splash'], { key: 'f0' })], {});
  assert(SIM.pairOpts(one, one.p.team[0], one.a.team[0], mid('Body Slam')) === null, 'nothing in a single battle');
});
test('v161 doubles: a move aimed at one foe goes to the one it knocks out, and never at its own partner', () => {
  const st = lead([m('Snorlax', ['Body Slam'], { key: 'a' }), m('Gyarados', ['Waterfall'], { key: 'b' })], [m('Raichu', ['Thunderbolt', 'Quick Attack', 'Iron Tail', 'Brick Break'], { key: 'f0' }), m('Mew', ['Splash'], { key: 'f1' })], { turn: 3 });
  let on = 0; for (let s = 1; s <= 40; s++) { const a = SIM.bossPolicy().chooseAll(st, 'a', SIM.mulberry32(s), true)[0]; if (a.type === 'move' && a.id === mid('Thunderbolt')) { assert(a.target.side === 'p'); on += a.target.slot === 1; } }
  assert(on >= 38, `Thunderbolt at Gyarados ${on} of 40`);
});
test('v161 doubles: two different Pledges side by side, and a Lightning Rod next to the target', () => {
  const pair = second => scores(lead([m('Snorlax', ['Splash'], { key: 'a' }), m('Mew', ['Splash'], { key: 'b' })], [m('Blastoise', ['Water Pledge', 'Tackle'], { key: 'f0' }), m('Charizard', [second, 'Tackle'], { key: 'f1' })]))[0]['Water Pledge'];
  assert(pair('Fire Pledge') === pair('Ember') + 20, `${pair('Fire Pledge')} ${pair('Ember')}`);
  const rod = ability => scores(lead([m('Snorlax', ['Splash'], { key: 'a' }), m('Raichu', ['Splash'], { key: 'b', ability })], [m('Magneton', ['Thunderbolt', 'Tackle'], { key: 'f0' }), m('Mew', ['Splash'], { key: 'f1' })]))[0].Thunderbolt;
  assert(rod('Lightning Rod') <= rod('Static') - 20, `${rod('Lightning Rod')} ${rod('Static')}`);
});
test('v161: Draco Barrage hits a Fairy type, and a Mega takes the ability in the same slot', () => {
  const db = D.moves.find(x => x.f === 'DracoBarrage');
  const r = E.rawRolls(m('Garchomp', ['Tackle']), m('Clefable', ['Splash']), db.i, {}).rolls;
  assert(r[7] > 0, 'no damage');
  const mega = D.species.find(s => s.g === 'Absol' && s.n !== 'Absol');
  const ab = own => { const st = SIM.newBattle([m('Absol', ['Splash'], { ability: own })], [m('Mew', ['Splash'], { key: 'f' })], {}), me = st.p.team[0]; return SIM.formAbility(me, mega.i); };
  const list = E.sp(mega.i).a, own = E.sp(D.species.find(s => s.n === 'Absol').i).a;
  own.forEach((a, k) => { if (a && list[k]) assert(ab(a) === list[k], `${a}: ${ab(a)}, not ${list[k]}`); });
});
test('v161 page: in a double battle the chance nobody faints is shown as an estimate, under the simulated one', () => {
  const { nextPage } = require('./page'), { run } = nextPage();
  const card = dbl => JSON.parse(run(`(() => { const keep = [S.roster, planNowFor], b = bossesHere('Route 22')[0];
    S.roster = [{ key: 'a', s: 25, lv: 6, pid: 1, box: 'party' }]; planNowFor = () => ({ doubles: ${dbl}, odds: { pWin: 1, pNoLoss: .9, causes: {} }, lineup: [0], lead: 0, roster: [{ key: 'a' }], grid: [[]], setupBy: {}, sources: {}, before: {} });
    try { GL.battle = null; GL.area = 'Route 22'; GL.inArea = true; const v = nxBossView({ fight: b }); return JSON.stringify({ big: v.big, sub: v.sub }); } finally { S.roster = keep[0]; planNowFor = keep[1]; } })()`));
  const one = card(false), two = card(true);
  assert(/^Nobody faints: 90%/.test(one.big) && !/stimate/.test(one.sub), J(one));
  assert(/^Nobody faints: about 81%/.test(two.big) && /^An estimate/.test(two.sub), J(two));
  assert(run('nxClean({ doubles: true }, .9)') === 'about 81% (estimate)' && run('nxClean({}, .9)') === '90%');
});
