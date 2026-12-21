// v130: Silph Co. Giovanni ended three runs with a set-up sweep (Scale Shot or Swords Dance Garchomp, Shell Smash
// Torterra) while the box had Roar, Taunt, Whirlwind and Haze. The battle planner never weighed those moves, so the
// card never said them. Now it does: Roar and Haze once the foe has boosts to lose, Taunt on a set-up it expects,
// Encore right after a set-up move when you move first.
const { test, assert, SIM, E, mon } = require('./lib');

function start(mine, foe, boosts) {
  const st = SIM.newBattle(mine, [foe, foe2()], { lead: 0 });
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  SIM.begin(st, SIM.expectedDice());
  Object.assign(SIM.act(st, 'a').boosts, boosts || {});
  return st;
}
const foe2 = () => Object.assign(mon('Hippowdon', 58, { key: 'b1', moves: ['Earthquake', 'Slack Off'] }), { key: 'b1' });
const sd = () => Object.assign(mon('Garchomp', 58, { key: 'b0', moves: ['Swords Dance', 'Earthquake', 'Dragon Claw', 'Scale Shot'] }), { key: 'b0' });
const labels = opts => opts.map(o => o.label);

test('v130 sim: Roar is weighed against a boosted foe, and not against one with nothing to lose', () => {
  const mine = [mon('Skarmory', 57, { moves: ['Whirlwind', 'Brave Bird', 'Body Press', 'Roost'] }), mon('Snorlax', 57)];
  const calm = start(mine, sd()), up = start(mine, sd(), { atk: 2 });
  const a = SIM.plannerPolicy().evaluate(calm, 'p'), b = SIM.plannerPolicy().evaluate(up, 'p');
  assert(!labels(a).includes('Use Whirlwind'), 'no Whirlwind on a fresh Garchomp: ' + labels(a));
  const r = b.find(o => o.label === 'Use Whirlwind');
  // a Donphan that dies to two of its boosted hits doesn't get it: it would take the hit first (Roar goes last)
  const don = start([mon('Donphan', 57, { moves: ['Earthquake', 'Ice Shard', 'Roar', 'Body Press'] }), mon('Snorlax', 57)], Object.assign(mon('Garchomp', 58, { key: 'b0', moves: ['Swords Dance', 'Earthquake', 'Dragon Claw', 'Stone Edge'] }), { key: 'b0' }), { atk: 4 });
  assert(!labels(SIM.plannerPolicy().evaluate(don, 'p')).includes('Use Roar'), 'no Roar for a Donphan that a +4 Garchomp takes out in two');
  assert(r && r.anti === 'phaze' && /boosts/.test(r.note), 'Whirlwind on a +2 Garchomp: ' + labels(b));
  const off = SIM.plannerPolicy({ antiSetup: false }).evaluate(up, 'p');
  assert(!labels(off).includes('Use Whirlwind'), 'with the option off, as before v130');
});

test('v130 sim: Haze clears boosts; Taunt answers a set-up the AI is about to use', () => {
  const haze = start([mon('Toxapex', 57, { ability: 'Regenerator', moves: ['Haze', 'Scald', 'Recover', 'Toxic'] }), mon('Snorlax', 57)], sd(), { atk: 4 });
  const h = SIM.plannerPolicy().evaluate(haze, 'p').find(o => o.label === 'Use Haze');
  assert(h && h.anti === 'haze', 'Haze is an option against +4 Garchomp');
  // Corviknight against a Torterra the AI expects to Shell Smash
  const st = start([mon('Corviknight', 57, { moves: ['Taunt', 'Brave Bird', 'Body Press', 'Roost'] }), mon('Snorlax', 57)],
    Object.assign(mon('Torterra', 58, { key: 'b0', moves: ['Shell Smash', 'Wood Hammer', 'Headlong Rush', 'Stone Edge'] }), { key: 'b0' }));
  const ai = st.policies.a.choose(st, 'a', SIM.expectedDice(), false, true);
  assert(ai && ai.type === 'move' && E.mv(ai.id).f === 'Shell Smash', 'the AI is set to Shell Smash');
  const t = SIM.plannerPolicy().evaluate(st, 'p').find(o => o.label === 'Use Taunt');
  assert(t && t.anti === 'taunt' && /fails/.test(t.note), 'Taunt is weighed against the Shell Smash');
  assert(!SIM.plannerPolicy({ antiSetup: false }).evaluate(st, 'p').some(o => o.label === 'Use Taunt'), 'not before v130');
});
