// v173: in a double battle the faster of the boss's two chooses first and the other knows its pick, and what Trick Room and
// Teleport are worth there. As Radical Red's own AI has them (tools/game_ai.py); the teams are made up.
const { SIM, E, mon, mid, test, assert } = require('./lib');
const battle = (theirs, mine, o = {}) => {
  const st = SIM.newBattle(mine, theirs, { doubles: true });
  st.policies = { p: SIM.doublesPlanner(), a: SIM.bossPolicy() }; st.trickRoom = o.trick || 0;
  return st;
};
const m = (n, moves, o) => mon(n, 50, Object.assign({ moves }, o));
const all = st => SIM.bossPolicy().chooseAll(st, 'a', SIM.expectedDice(), true, true);
const score = (r, move, slot = 0) => r.byTarget.find(t => t.slot === slot).scores.find(s => s.id === mid(move)).score;
const quick = () => [m('Jolteon', ['Tackle'], { key: 'f0' }), m('Aerodactyl', ['Tackle'], { key: 'f1' })];
const TR = ['Trick Room', 'Psychic', 'Shadow Ball', 'Energy Ball'];

test('v173 doubles: the faster of the boss\'s two picks first, the other knows it, and the answers stay in their places', () => {
  const slow = k => m('Slowbro', ['Trick Room', 'Psychic', 'Surf', 'Ice Beam'], { key: k }), fast = k => m('Gardevoir', TR, { key: k });
  for (const [team, first] of [[[slow('a'), fast('b')], 1], [[fast('a'), slow('b')], 0]]) {
    const r = all(battle(team, quick()));
    assert(r.length === 2 && r[0].byTarget[0].scores.some(s => s.id === team[0].mv[1]), 'answers by place');
    assert(score(r[first], 'Trick Room') === 119, `the faster one: ${score(r[first], 'Trick Room')}`);
    assert(score(r[1 - first], 'Trick Room') === 99, `the slower one knows it's being set: ${score(r[1 - first], 'Trick Room')}`);
    assert(r[first].id === mid('Trick Room') && r[1 - first].id !== mid('Trick Room'), 'one of them sets it');
  }
});
test('v173 doubles: Trick Room goes by the average Speed of each side, and is never turned off when it helps them', () => {
  const pair = () => [m('Gardevoir', TR, { key: 'a' }), m('Snorlax', ['Body Slam', 'Earthquake', 'Crunch'], { key: 'b' })];
  // slower than one of yours, but not than the two together
  const mixed = [m('Jolteon', ['Tackle'], { key: 'f0' }), m('Shuckle', ['Tackle'], { key: 'f1' })];
  const slowFoes = [m('Shuckle', ['Tackle'], { key: 'f0' }), m('Torkoal', ['Tackle'], { key: 'f1' })];
  assert(score(all(battle(pair(), quick()))[0], 'Trick Room') === 119, 'slower on average');
  const r = all(battle(pair(), mixed))[0];
  assert(score(r, 'Trick Room', 0) === score(r, 'Trick Room', 1), 'the same against either');
  assert(score(all(battle(pair(), slowFoes))[0], 'Trick Room') === 80, 'faster on average');
  assert(score(all(battle(pair(), quick(), { trick: 3 }))[0], 'Trick Room') === 80, 'already up and helping them');
});
test('v173 doubles: Teleport is worth something only while Trick Room is up', () => {
  const team = () => [m('Porygon2', ['Teleport', 'Trick Room', 'Ice Beam', 'Thunderbolt'], { key: 'a' }), m('Snorlax', ['Body Slam', 'Earthquake', 'Crunch'], { key: 'b' }), m('Rhydon', ['Earthquake'], { key: 'c' })];
  assert(score(all(battle(team(), quick()))[0], 'Teleport') === 100, 'without it');
  assert(score(all(battle(team(), quick(), { trick: 3 }))[0], 'Teleport') === 109, 'with it');
});
