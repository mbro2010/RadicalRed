// v137: Think harder looks for new teams: two searches on dice the plan hasn't seen (one from the plan's six, one starting
// over), and the plan you have stays unless a new one is clearly ahead on the same battles.
const { test, assert, SIM, mon } = require('./lib');

const moves = { Snorlax: ['Body Slam', 'Earthquake'], Gengar: ['Shadow Ball', 'Sludge Bomb'], Starmie: ['Surf', 'Ice Beam'], Arcanine: ['Flare Blitz', 'Extreme Speed'],
  Magneton: ['Thunderbolt', 'Flash Cannon'], Machamp: ['Close Combat', 'Rock Slide'], Venusaur: ['Giga Drain', 'Sludge Bomb'], Dragonair: ['Outrage', 'Waterfall'] };
const weak = { Caterpie: ['Tackle'], Weedle: ['Poison Sting'], Magikarp: ['Splash'], Pidgey: ['Gust'], Rattata: ['Tackle'], Sunkern: ['Absorb'] };
const make = (o, lv) => Object.keys(o).map(n => Object.assign(mon(n, lv, { moves: o[n] }), { label: n, key: n }));
const foes = () => [mon('Gyarados', 43, { moves: ['Waterfall', 'Crunch'] }), mon('Tyranitar', 44, { moves: ['Crunch', 'Rock Slide'] })];
const small = () => make(moves, 40).slice(0, 7), easy = () => [mon('Rattata', 5, { moves: ['Tackle'] })];
const quick = { screenRuns: 2, leadRuns: 2, finalRuns: 12 };
const keepOf = (box, idxs, lead) => ({ idxs, specs: idxs.map(i => box[i]), lead: lead == null ? idxs[0] : lead });
const seeds = async f => {
  const seen = new Set();
  SIM.setRunner({ lanes: () => 3, run: job => { seen.add(job.opts.seed); return Promise.resolve(SIM.runJob(JSON.parse(JSON.stringify(job)))); } });
  try { return { r: await f(), seen }; } finally { SIM.setRunner(null); }
};

test('v137 Think harder plays battles the plan has not seen', async () => {
  const box = small(), keep = keepOf(box, [0, 1, 2, 3, 4, 5]);
  const plan = await seeds(() => SIM.planFightTwice(box, foes(), Object.assign({ again: 1.1 }, quick)));
  const hard = await seeds(() => SIM.planFightTwice(box, foes(), Object.assign({ again: 1.1, harder: true, keep }, quick)));
  assert(hard.seen.size === 2, 'two searches: ' + [...hard.seen]);
  assert([...hard.seen].every(s => !plan.seen.has(s)), 'none of the plan’s dice: ' + [...hard.seen] + ' / ' + [...plan.seen]);
});

test('v137 Think harder leaves a poor six, and says how the two did', async () => {
  // the plan in the race brings the six weak ones; the strong ones sit on the bench
  const box = make(weak, 12).concat(make(moves, 40)), said = [];
  const r = await SIM.planFightTwice(box, foes(), Object.assign({ harder: true, keep: keepOf(box, [0, 1, 2, 3, 4, 5]), onProgress: (f, t) => said.push([f, t]) }, quick));
  const strong = r.lineup.filter(i => i >= 6).length;
  assert(!r.kept && strong >= 4, 'a new six, ' + strong + ' strong ones in it');
  assert(r.keptVs && r.keptVs.rival.pWin > r.keptVs.kept.pWin && r.keptVs.d.mean > 0, 'and how it did against the old one: ' + JSON.stringify(r.keptVs));
  assert(said.some(x => /^Building on your plan/.test(x[1])) && said.some(x => /^Starting over/.test(x[1])), 'says which search it is on');
  assert(said.every((x, i) => !i || Math.floor(x[0] * 2) >= Math.floor(said[i - 1][0] * 2)), 'the bar does not go back to the first half');
});

test('v137 a plan the new ones do not clearly beat stays', async () => {
  const box = make(moves, 60);   // far above it: any six wins without a loss
  const r = await SIM.planFightTwice(box, easy(), Object.assign({ harder: true, keep: keepOf(box, [2, 3, 4, 5, 6, 7]) }, quick));
  assert(r.kept && r.lineup.join() === '2,3,4,5,6,7' && r.lead === 2, 'the plan you had: ' + r.lineup + ' lead ' + r.lead);
  assert(r.script && r.odds.runs > 0, 'with its odds and its likely run');
});

test('v137 Think harder without a plan, in doubles, and with a partner', async () => {
  const box = small();
  const none = await SIM.planFightTwice(box, easy(), Object.assign({ harder: true }, quick));
  assert(none.lineup.length === 6 && !none.kept && none.keptVs == null, 'no plan to compare with');
  const two = await SIM.planFightTwice(box, easy(), Object.assign({ harder: true, doubles: true, keep: keepOf(box, [0, 1, 2, 3, 4, 5], [0, 1]) }, quick));
  assert(two.lineup.length === 6 && [].concat(two.lead).length === 2, 'a pair leads: ' + two.lead);
  const ally = [mon('Swampert', 42, { moves: ['Surf', 'Earthquake'] }), mon('Sceptile', 42, { moves: ['Giga Drain'] })];
  const three = await SIM.planFightTwice(box, easy(), Object.assign({ harder: true, doubles: true, ally, size: 3, keep: keepOf(box, [0, 1, 2]) }, quick));
  assert(three.lineup.length === 3, 'three beside a partner: ' + three.lineup);
});
