// v140: the turn check plays out every attack of the one that's out, not only the quick estimate's best four, and one
// surprise from a foe no longer makes it a sure bet to do it again.
const { test, assert, SIM, mon, mid } = require('./lib');

/** A battle where the bench gives the quick estimate plenty of switches to rank above the attacks. */
function battle(moves) {
  const you = [mon('Butterfree', 20, { moves })].concat(['Geodude', 'Magnemite', 'Staryu', 'Growlithe', 'Machop'].map(n => mon(n, 24)));
  const st = SIM.newBattle(you, [mon('Onix', 24, { moves: ['Rock Throw', 'Tackle'] })], { lead: 0 });
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() }; SIM.begin(st, SIM.mulberry32(1));
  return st;
}

test('v140 check: every attack is played out, however low the quick estimate ranks it', () => {
  const st = battle(['Confusion', 'Gust', 'Struggle Bug', 'Sleep Powder']), ev = st.policies.p.evaluate(st, 'p');
  const c = SIM.candidateActions(st, 'p', { options: ev, sure: true }), has = n => c.some(x => x.type === 'move' && x.id === mid(n));
  assert(ev.slice(0, 4).some(x => x.type === 'switch'), 'switches rank high here: ' + ev.map(x => x.label).join());
  for (const n of ['Confusion', 'Gust', 'Struggle Bug']) assert(has(n), n + ' is looked at: ' + c.map(x => x.label).join());
  assert(new Set(c.map(x => x.key)).size === c.length, 'none twice');
  assert(c[0].key === SIM.actionKey(ev[0]), 'the planner\'s own pick stays first');
});

test('v140 habits: one surprise is a nudge; two, or two repeats after it, are a habit', () => {
  const mv = [mid('Roost'), mid('Aerial Ace')], hit = (actual, ok) => ({ mon: 'Rufflet', actual, ok }), of = l => SIM.habitFrom(l, 'Rufflet', mv);
  assert(of([hit('Aerial Ace', true)]) === null, 'a right call is no habit');
  assert(of([hit('Roost', false)])[mv[0]] === 1, 'one');
  assert(of([hit('Roost', false), hit('Aerial Ace', true), hit('Roost', false)])[mv[0]] === 6, 'two');
  assert(of([1, 2, 3, 4].map(() => hit('Roost', false)))[mv[0]] === 8, 'never more than 8');
  assert(of([hit('Roost', false), hit('Aerial Ace', false)])[mv[1]] === 1, 'each move on its own');
  assert(of([hit('Roost', false), hit('Roost', true)])[mv[0]] === 1, 'one repeat adds nothing');
  assert(of([hit('Roost', false), hit('Roost', true), hit('Roost', true)])[mv[0]] === 6, 'two repeats after it are a habit too');
  assert(of([hit('Roost', true), hit('Roost', true), hit('Roost', false)])[mv[0]] === 1, 'only what came after the surprise');
});
