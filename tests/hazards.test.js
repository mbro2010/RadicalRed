// Poison and burn in the one-on-one race (E.matchup), Toxic Spikes as the game applies them, and what the planner
// makes of them: switch-ins and Pokemon sent in after a faint come in through the hazards, and a physical hit on a
// Toxic Debris foe costs the bench the Toxic Spikes it scatters.
const { SIM, E, test, assert, mon, mid } = require('./lib');

const race = (a, b, extra) => E.matchup(Object.assign({}, a, { entry: false }, extra || {}), Object.assign({}, b, { entry: false }), { entry: false });

test('matchup: poison, bad poison and burn tick in the race, from where bad poison\'s count is', () => {
  const pika = mon('Pikachu', 20, { moves: ['Thunder Shock', 'Quick Attack'] }), pidg = mon('Pidgeotto', 20, { moves: ['Gust', 'Wing Attack'] });
  const fine = race(pika, pidg, { hpPct: 45 }), psn = race(pika, pidg, { hpPct: 45, status: 'psn' });
  // (v115) poisoned, not quite sure to lose: a high roll or a crit can knock Pidgeotto out before the poison does
  assert(fine.risk < 0.5 && psn.risk > 0.95, `at 45%: ${fine.risk.toFixed(3)} healthy, ${psn.risk.toFixed(3)} poisoned`);
  const full = race(pika, pidg), fullPsn = race(pika, pidg, { status: 'psn' }), fullBrn = race(pika, pidg, { status: 'brn' });
  assert(fullPsn.hpLeftPct < fullBrn.hpLeftPct && fullBrn.hpLeftPct < full.hpLeftPct, `HP left: ${full.hpLeftPct.toFixed(0)} / burned ${fullBrn.hpLeftPct.toFixed(0)} / poisoned ${fullPsn.hpLeftPct.toFixed(0)}`);
  const tox0 = race(pika, pidg, { status: 'tox', toxic: 0 }), tox5 = race(pika, pidg, { status: 'tox', toxic: 5 });
  assert(tox0.risk < 0.05 && tox5.risk > 0.95, `bad poison from zero ${tox0.risk.toFixed(3)}, five turns in ${tox5.risk.toFixed(3)}`);
  const guard = race(Object.assign({}, pika, { ab: 'Magic Guard' }), pidg, { hpPct: 45, status: 'psn' });
  assert(Math.abs(guard.risk - fine.risk) < 1e-9, 'Magic Guard takes nothing');
  // their poison counts too: it takes fewer hits to knock them out
  const wart = mon('Wartortle', 20, { moves: ['Water Gun', 'Bite'] });
  const vsFine = E.matchup(Object.assign({}, pidg, { entry: false }), Object.assign({}, wart, { entry: false }), { entry: false });
  const vsPsn = E.matchup(Object.assign({}, pidg, { entry: false }), Object.assign({}, wart, { entry: false, status: 'psn' }), { entry: false });
  assert(vsPsn.toKOthem < vsFine.toKOthem, `hits to knock out a poisoned foe ${vsPsn.toKOthem}, a healthy one ${vsFine.toKOthem}`);
});

/** My lead, then `incoming` switched in (Toxic Spikes on my side first), against a foe that only uses Splash. */
function switchInto(incoming, layers, setup) {
  const st = SIM.newBattle([mon('Rattata', 30, { moves: ['Tackle'] }), incoming], [mon('Magikarp', 30, { moves: ['Splash'] })], { record: true });
  SIM.begin(st, SIM.expectedDice());
  st.p.hazards.tspikes = layers;
  if (setup) setup(st);
  st.policies = { p: { choose: () => ({ type: 'switch', to: 1 }), replace: () => null }, a: { choose: () => ({ type: 'move', id: mid('Splash') }), replace: () => null } };
  SIM.playTurn(st, SIM.expectedDice());
  return st;
}
test('sim: Toxic Spikes poison as the game does: not through Immunity, Pastel Veil, Safeguard or Misty Terrain; a Poison type soaks them up; a Lum Berry cures it at once', () => {
  assert(switchInto(mon('Raticate', 30), 1).p.team[1].status === 'psn', 'one layer: poison');
  assert(switchInto(mon('Raticate', 30), 2).p.team[1].status === 'tox', 'two layers: bad poison');
  assert(!switchInto(mon('Zangoose', 30, { ability: 'Immunity' }), 1).p.team[1].status, 'Immunity');
  assert(!switchInto(mon('Ponyta', 30, { ability: 'Pastel Veil' }), 1).p.team[1].status, 'Pastel Veil');
  assert(!switchInto(mon('Raticate', 30), 1, st => { st.p.safeguard = 5; }).p.team[1].status, 'Safeguard');
  assert(!switchInto(mon('Raticate', 30), 1, st => { st.terrain = 'Misty'; st.terrainTurns = 5; }).p.team[1].status, 'Misty Terrain');
  assert(!switchInto(mon('Pidgeotto', 30), 1).p.team[1].status, 'not grounded');
  assert(!switchInto(mon('Raticate', 30, { item: 'Lum Berry' }), 1).p.team[1].status, 'the Lum Berry cures it');
  const grimer = switchInto(mon('Grimer', 30), 2);
  assert(!grimer.p.team[1].status && grimer.p.hazards.tspikes === 0, 'a grounded Poison type soaks them up');
});

/** The planner's options for my lead against `foe` (two more behind it), with my bench behind mine and Toxic Spikes on
 *  my side. */
function options(lead, benchMons, foe, layers, setup) {
  const st = SIM.newBattle([lead].concat(benchMons), [foe, mon('Geodude', 20, { moves: ['Tackle'] }), mon('Zubat', 20, { moves: ['Bite'] })], {});
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  SIM.begin(st, SIM.expectedDice());
  st.turn = 1;
  st.p.hazards.tspikes = layers || 0;
  for (const m of st.p.team.concat(st.a.team)) m.firstTurn = false;
  if (setup) setup(st);
  return { st, list: st.policies.p.evaluate(st, 'p') };
}
const costOf = (r, pred) => (r.list.find(pred) || {}).cost;
test('planner: a physical hit on a Toxic Debris foe costs the bench the Toxic Spikes it scatters; a special hit doesn\'t', () => {
  const lead = () => mon('Raticate', 28, { moves: ['Crunch', 'Shadow Ball'] });
  const bench = () => [mon('Primeape', 28), mon('Graveler', 28), mon('Pidgeotto', 28), mon('Grimer', 28)];
  const glimmet = ab => mon('Glimmet', 24, { ability: ab, moves: ['Mud Shot'] });
  const debris = options(lead(), bench(), glimmet('Toxic Debris')), plain = options(lead(), bench(), glimmet('Corrosion'));
  const phys = r => costOf(r, o => o.type === 'move' && o.id === mid('Crunch')), spec = r => costOf(r, o => o.type === 'move' && o.id === mid('Shadow Ball'));
  // Primeape and Graveler would be poisoned coming in; Pidgeotto flies over them, Grimer soaks them up
  assert(Math.abs(phys(debris) - phys(plain) - 2 * 0.05) < 1e-6, `Crunch costs two bench Pokemon's poison more: ${(phys(debris) - phys(plain)).toFixed(4)}`);
  assert(Math.abs(spec(debris) - spec(plain)) < 1e-6, 'Shadow Ball is special: no Toxic Spikes');
});
test('planner: switching in counts Toxic Spikes\' poison; a Poison type soaking them up wins the bench\'s cost back', () => {
  const lead = () => mon('Wartortle', 28, { moves: ['Water Gun'] });
  const bench = () => [mon('Raticate', 28, { moves: ['Crunch', 'Hyper Fang'] }), mon('Grimer', 28, { moves: ['Sludge', 'Mud-Slap'] }), mon('Primeape', 28)];
  const foe = () => mon('Pidgeotto', 26, { moves: ['Gust'] });
  const toRat = o => o.type === 'switch' && o.to === 1, toGrimer = o => o.type === 'switch' && o.to === 2;
  const none = options(lead(), bench(), foe(), 0), one = options(lead(), bench(), foe(), 1);
  assert(costOf(one, toRat) > costOf(none, toRat), `Raticate comes in poisoned: ${costOf(none, toRat).toFixed(3)} -> ${costOf(one, toRat).toFixed(3)}`);
  // Grimer takes the spikes away from Raticate and Primeape (two Pokemon's poison, 0.05 each)
  assert(costOf(one, toGrimer) < costOf(none, toGrimer) - 0.08, `Grimer soaks them up: ${costOf(none, toGrimer).toFixed(4)} -> ${costOf(one, toGrimer).toFixed(4)}`);
});
test('planner: bad poison counting up makes staying in riskier; a switch starts its count again', () => {
  const lead = () => mon('Raticate', 28, { moves: ['Crunch'] });
  const bench = () => [mon('Primeape', 28)];
  const foe = () => mon('Pidgeotto', 26, { moves: ['Gust'] });
  const stay = r => r.list.find(o => o.type === 'move');
  const early = options(lead(), bench(), foe(), 0, st => { const m = SIM.act(st, 'p'); m.status = 'tox'; m.toxic = 0; });
  const late = options(lead(), bench(), foe(), 0, st => { const m = SIM.act(st, 'p'); m.status = 'tox'; m.toxic = 6; });
  assert(stay(late).risk > stay(early).risk, `staying in: ${stay(early).risk.toFixed(3)} with the count at 0, ${stay(late).risk.toFixed(3)} at 6`);
  // Primeape badly poisoned on the bench: switching it in starts its count again
  const benchTox = n => options(lead(), bench(), foe(), 0, st => { st.p.team[1].status = 'tox'; st.p.team[1].toxic = n; });
  const sw = r => r.list.find(o => o.type === 'switch');
  assert(Math.abs(sw(benchTox(0)).cost - sw(benchTox(6)).cost) < 1e-9, 'the switch-in\'s count starts at zero either way');
});
