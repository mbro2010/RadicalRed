// Where to next by the odds (sim.js routeOdds): each way you could go is played out to the next big fight on the same
// luck. A fight lost on the way ends the run, a catch is one draw from its table (no family twice: the dupes clause),
// and the six and lead come from the matchups (quickPick).
const { SIM, E, test, assert, mon, bossSpecs } = require('./lib');

const team = lv => [mon('Wartortle', lv, { moves: ['Water Gun', 'Bite', 'Rapid Spin', 'Withdraw'] }), mon('Pidgeotto', lv, { moves: ['Gust', 'Quick Attack', 'Sand Attack', 'Wing Attack'] }),
  mon('Mankey', lv, { moves: ['Karate Chop', 'Low Kick', 'Fury Swipes'] })].map((m, i) => Object.assign(m, { key: 'k' + i }));
const sammy = () => bossSpecs(104, 16);   // Bug Catcher Sammy: an easy big fight for a Lv 20+ team
const brock = () => bossSpecs(414, 16);

test('route odds: going the same way twice meets the same battles, and the fights on the way are played with your team now', async () => {
  const now = team(20), mine = team(24);
  const r = await SIM.routeOdds({ now, fights: [{ team: brock() }], big: { team: sammy() }, options: [{ mine, steps: [] }, { mine, steps: [] }] }, { runs: 16 });
  assert(r.options[0].u.length === 16 && r.options[0].u.join() === r.options[1].u.join(), 'same way, same battles: ' + r.options[0].u + ' / ' + r.options[1].u);
  assert(r.options[0].pWin > 0.5, 'Lv 24 beats Sammy most of the time: ' + r.options[0].pWin);
  assert(r.fights.length === 1 && r.fights[0].runs === 16 && r.fights[0].pWin < r.options[0].pWin, 'Brock with the team now is the harder fight: ' + JSON.stringify(r.fights[0].pWin));
  assert(r.options[0].way.pLoss === 0 && r.options[0].way.pEnd === 0, 'nothing on the way');
});

test('route odds: a fight lost on the way ends the run, and the way is behind going straight', async () => {
  const now = team(9), mine = team(24);
  const r = await SIM.routeOdds({ now, fights: [{ team: brock() }], big: { team: sammy() }, options: [{ mine, steps: [] }, { mine, steps: [{ fight: 0 }] }] }, { runs: 16 });
  const [straight, way] = r.options;
  assert(r.fights[0].pWin === 0, 'Lv 9 never beats Hardcore Brock: ' + r.fights[0].pWin);
  assert(way.way.pEnd === 1 && way.pWin === 0 && way.u.every(u => u === -1), 'the run ends on the way: ' + JSON.stringify(way.way));
  const d = SIM.paired(way.u, straight.u);
  assert(straight.pWin > 0.5 && d.mean < -2 * d.se, 'going straight comes out ahead: ' + JSON.stringify(d));
});

test('route odds: catches join for the big fight, one draw per area, and a family already caught on the way is not caught again', async () => {
  const now = team(20), mine = team(20);
  const row = (n, k, p) => ({ spec: Object.assign(mon(n, 20), { key: 'c' + k }), p, fam: n });
  const p1 = { pool: 0, rows: [row('Ivysaur', 0, 1)] }, p2 = { pool: 1, rows: [row('Ivysaur', 1, 1)] }, p3 = { pool: 2, rows: [row('Machoke', 2, 1)] };
  const r = await SIM.routeOdds({ now, fights: [], big: { team: brock() }, options: [
    { mine, steps: [] }, { mine, steps: [p1] }, { mine, steps: [p1, p2] }, { mine, steps: [p1, p3] },
  ] }, { runs: 16 });
  const [none, one, dupe, two] = r.options;
  assert(one.u.join() === dupe.u.join(), 'a second Ivysaur is a dupe: the same battles as one catch');
  assert(one.pWin >= none.pWin && two.pWin >= one.pWin, `more Pokemon for Brock help: ${none.pWin} -> ${one.pWin} -> ${two.pWin}`);
  assert(two.pWin > none.pWin, 'Ivysaur and Machoke against Brock: ' + none.pWin + ' -> ' + two.pWin);
});

test('route odds: the quick six covers their team from the matchups, and the lead is one of the six', () => {
  const names = ['Wartortle', 'Pidgeotto', 'Mankey', 'Ivysaur', 'Machoke', 'Geodude', 'Pikachu', 'Rattata'];
  const specs = names.map((n, i) => Object.assign(mon(n, 16), { key: 'k' + i })), foes = brock();
  const grid = specs.map(sp => foes.map(b => E.matchup(Object.assign({}, sp, { entry: true }), Object.assign({}, b, { entry: true }))));
  const q = SIM.quickPick(grid, false);
  assert(q.idxs.length === 6 && new Set(q.idxs).size === 6 && q.idxs.includes(q.lead), JSON.stringify(q));
  assert(!q.idxs.includes(names.indexOf('Rattata')) || !q.idxs.includes(names.indexOf('Pikachu')), 'the weakest against Rock and Ground stay home: ' + q.idxs.map(i => names[i]));
  const small = SIM.quickPick(grid.slice(0, 3), false);
  assert(small.idxs.join() === '0,1,2', 'three Pokemon: all of them');
  assert(SIM.quickPick([], false) === null, 'nobody: no pick');
});
