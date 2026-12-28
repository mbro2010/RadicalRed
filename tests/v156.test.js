// v156: the boss's move read, checked against the game's own AI (tools/game_ai.py): every score below is the game's.
// Normal mode, made-up positions, both sides past their first turn out.
const { SIM, E, D, SR, test, assert, mon } = require('./lib');
const LIVE = require('../app/live.js')(D, SR);
function setUp(player, boss, o = {}) {
  const st = SIM.newBattle(player.map((m, i) => Object.assign({ key: 'p' + i }, m)), boss.map((m, i) => Object.assign({ key: 'a' + i }, m)), { doubles: false });
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  st.turn = 3;
  const you = st.p.team[0], me = st.a.team[0];
  if (o.pHp != null) you.hp = Math.max(1, Math.round(you.maxHp * o.pHp));
  if (o.aHp != null) me.hp = Math.max(1, Math.round(me.maxHp * o.aHp));
  if (o.pStatus) { you.status = o.pStatus; you.toxic = o.pStatus === 'tox' ? 1 : 0; }
  you.firstTurn = me.firstTurn = false;
  return st;
}
const normal = fn => { E.setMode('normal', false); try { fn(); } finally { E.setMode('hardcore'); } };
const B = (n, lv, moves, o) => mon(n, lv, Object.assign({ moves }, o));
const you = B('Eevee', 15, ['Tackle', 'Headbutt', 'Growl', 'Bite']), bench = B('Pidgey', 15, ['Gust']);
const CASES = {
  varoom: [[you, bench], [B('Varoom', 15, ['Bulldoze', 'Gyro Ball', 'Toxic', 'Protect']), bench], { aHp: 0.3 }],
  focus: [[you, bench], [B('Rattata', 15, ['Quick Attack', 'Focus Energy', 'Hyper Fang', 'Pursuit']), bench], {}],
  screens: [[you, bench], [B('Electabuzz', 15, ['Shock Wave', 'Thunder Wave', 'Swift', 'Light Screen']), bench], {}],
  part: [[you, bench], [B('Persian', 15, ['Swift', 'Water Pulse', 'Parting Shot', 'Shock Wave']), bench], {}],
  help: [[you, bench], [B('Growlithe', 15, ['Helping Hand', 'Bite', 'Flame Wheel', 'Haze']), bench], {}],
  boom: [[you, bench], [B('Voltorb', 15, ['Self-Destruct', 'Swift', 'Spark', 'Charge Beam']), bench], { pHp: 0.1 }],
  tie: [[you, bench], [B('Onix', 15, ['Rock Tomb', 'Bulldoze']), bench], {}],
  roost: [[B('Phanpy', 15, ['Ice Shard', 'Rollout', 'Rapid Spin', 'Growl'], { nature: 'Adamant', item: 'Never-Melt Ice' }), bench], [B('Rufflet', 15, ['Aerial Ace', 'Rock Tomb', 'Rock Smash', 'Roost']), B('Magnemite', 15, ['Spark', 'Tackle'])], { aHp: 0.3, pHp: 0.6 }],
  parting: [[you, bench], [B('Persian', 15, ['Swift', 'Water Pulse', 'Parting Shot', 'Shock Wave']), B('Geodude', 15, ['Rock Throw', 'Tackle'])], {}],
  mag: [[you, bench], [B('Phanpy', 15, ['Magnitude', 'Ice Shard', 'Rollout', 'Flail']), bench], {}],
};
const list = (k, status) => { const [p, a, o] = CASES[k]; return SIM.bossPolicy({ noSwitch: true }).choose(setUp(p, a, Object.assign({}, o, { pStatus: status || '' })), 'a', SIM.expectedDice(), true, true).scores.map(s => s.score).join(' '); };

test('ai (game, v156): Protect waits out plain poison, never bad poison', () => normal(() => {
  assert(list('varoom') === '102 100 105 100' && list('varoom', 'psn') === '102 100 90 107' && list('varoom', 'tox') === '102 100 90 100', [list('varoom'), list('varoom', 'psn'), list('varoom', 'tox')].join(' | '));
}));
test('ai (game, v156): Focus Energy, a first screen, Helping Hand alone, Haze, Parting Shot and Magnitude score as in the game', () => normal(() => {
  assert(list('focus') === '100 105 102 100', 'Focus Energy ' + list('focus'));
  assert(list('screens') === '102 101 100 115', 'Light Screen ' + list('screens'));
  assert(list('part') === '102 100 81 100', 'Parting Shot ' + list('part'));
  assert(list('help') === '90 100 102 100', 'Helping Hand, Haze ' + list('help'));
  assert(list('mag') === '100 102 100 100', 'Magnitude ' + list('mag'));
}));
test('ai (game, v156): Self-Destruct is 4 behind when another attack knocks out too', () => normal(() => {
  assert(list('boom') === '105 109 109 109', list('boom'));
}));
test('ai (game, v156): two equal attacks share the odds, whichever comes first in the move list', () => normal(() => {
  const [p, a, o] = CASES.tie, n = {};
  for (let i = 0; i < 80; i++) { const m = E.mv(SIM.bossPolicy({ noSwitch: true }).choose(setUp(p, a, o), 'a', SIM.mulberry32(50 + i), true, true).id).f; n[m] = (n[m] || 0) + 1; }
  assert(n['Rock Tomb'] >= 20 && n.Bulldoze >= 20, JSON.stringify(n));
}));
test('ai (game, v156): it stays in to heal when it is fast enough, instead of dodging a knockout by switching', () => normal(() => {
  const [p, a, o] = CASES.roost;
  const share = moves => { let n = 0; for (let i = 0; i < 80; i++) { const b = moves ? [Object.assign({}, a[0], { mv: a[0].mv.slice(0, 3) }), a[1]] : a; n += SIM.bossPolicy().choose(setUp(p, b, o), 'a', SIM.mulberry32(50 + i), true, true).type === 'switch'; } return n / 80; };
  const withRoost = share(false), without = share(true);
  assert(withRoost < 0.45 && without > 0.6, `switches ${withRoost} with Roost, ${without} without`);
}));
test('live (v156): Focus Energy is read from the game and put into the battle', () => {
  const v = LIVE.volatileOf({ s: 1, status2: 0x00100000, types: [0, 0] }, null, 0), w = LIVE.volatileOf({ s: 1, status2: 0, types: [0, 0] }, null, 0);
  assert(v.focus === true && w.focus === false, JSON.stringify([v.focus, w.focus]));
});
module.exports = { CASES, setUp };
