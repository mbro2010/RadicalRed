// v134: faster plans. The planner's battles go to the helper threads even when there are only a few of them, the answers
// don't depend on how many helpers there are, and the first look leaves the slow options out early.
const { test, assert, D, E, SIM, mon, mid } = require('./lib');

const moves = { Snorlax: ['Body Slam', 'Earthquake'], Gengar: ['Shadow Ball', 'Sludge Bomb'], Starmie: ['Surf', 'Ice Beam'], Arcanine: ['Flare Blitz', 'Extreme Speed'],
  Magneton: ['Thunderbolt', 'Flash Cannon'], Machamp: ['Close Combat', 'Rock Slide'], Venusaur: ['Giga Drain', 'Sludge Bomb'], Dragonair: ['Outrage', 'Waterfall'] };
const box = () => Object.keys(moves).map(n => Object.assign(mon(n, 40, { moves: moves[n] }), { label: n }));
const foes = () => [mon('Gyarados', 43, { moves: ['Waterfall', 'Crunch'] }), mon('Alakazam', 43, { moves: ['Psychic', 'Shadow Ball'] }), mon('Tyranitar', 44, { moves: ['Crunch', 'Rock Slide'] }),
  mon('Metagross', 44, { moves: ['Meteor Mash', 'Earthquake'] })];
const quick = { screenRuns: 4, leadRuns: 6, finalRuns: 12, passes: 1 };
// helpers that answer in the wrong order, as real ones may; what they were asked to play is kept
const helpers = async (n, f) => {
  const jobs = [];
  SIM.setRunner({ lanes: () => n, run: job => { jobs.push(job); return new Promise(ok => setTimeout(() => ok(SIM.runJob(JSON.parse(JSON.stringify(job)))), jobs.length % 3)); } });
  try { return { r: await f(), jobs }; } finally { SIM.setRunner(null); }
};
const answer = r => JSON.stringify([r.lineup, r.lead, r.odds || r.win, r.battles]);

test('v134 even one small batch of battles goes to the helpers', async () => {
  const o = { runs: 4, seed: 9 }, a = box().slice(0, 6);
  const alone = await SIM.simulateAsync(a, foes(), o);
  const { r, jobs } = await helpers(3, () => SIM.simulateAsync(a, foes(), o));
  assert(jobs.length === 1 && jobs[0].opts.runs === 4, 'one job for the four: ' + jobs.length);
  assert(JSON.stringify(alone.u) === JSON.stringify(r.u), 'the same battles');
});

test('v134 a plan is the same with helpers as without', async () => {
  const alone = await SIM.planFight(box(), foes(), quick);
  const { r, jobs } = await helpers(3, () => SIM.planFight(box(), foes(), quick));
  assert(alone.lineup.length === 6, 'six picked');
  assert(answer(alone) === answer(r), answer(alone) + ' / ' + answer(r));
  assert(jobs.length > 10, 'the helpers played: ' + jobs.length);
});

test('v134 the first look plays fewer battles; Think harder leaves it off', async () => {
  const count = async o => { const { jobs } = await helpers(3, () => SIM.planFight(box(), foes(), Object.assign({}, quick, o))); return jobs.reduce((n, j) => n + j.opts.runs, 0); };
  const on = await count({}), off = await count({ firstLook: false });
  assert(on < off, on + ' battles against ' + off);
  // Think harder's own settings win over what's asked for, so asking for the first look there changes nothing
  const src = require('fs').readFileSync(require('path').join(__dirname, '../app/sim.js'), 'utf8');
  assert(/PLAN_HARDER = \{[^}]*firstLook: false/.test(src), 'off in Think harder');
});

test('v134 the engine keeps two Pokémon apart that differ in one thing', () => {
  // the damage cache's short keys: each change must reach the numbers, and going back must give the first answer again
  const foe = mon('Snorlax', 50, {}), dmg = ch => E.rawRolls(Object.freeze(Object.assign(mon('Gyarados', 50, { moves: ['Waterfall'] }), ch || {})), foe, mid('Waterfall'), {}).rolls.join();
  const first = dmg();
  for (const ch of [{ lv: 49 }, { status: 'brn' }, { boosts: { atk: 1 } }, { iv: [0, 0, 0, 0, 0, 0] }, { nat: mon('Gyarados', 50, { nature: 'Adamant' }).nat }]) assert(dmg(ch) !== first, 'not told apart: ' + JSON.stringify(ch));
  assert(dmg() === first, 'and the first answer comes back');
});
