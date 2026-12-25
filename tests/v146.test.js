// v146: a move the Coach expects to fail (Sucker Punch into a Will-O-Wisp) no longer beats an attack that lands, and the
// risk of a move that locks yours in counts the other moves they could open with, not only the one guess.
const { test, assert, SIM, E, mon, mid } = require('./lib');

const evalAt = (you, foe, opts, guess) => {
  const st = SIM.newBattle(you, foe, { lead: 0 }), boss = SIM.bossPolicy();
  // the boss is expected to use `guess` (its own choice when there's none)
  st.policies = { p: SIM.plannerPolicy(opts), a: guess ? Object.assign({}, boss, { choose: (s, sd) => ({ type: 'move', id: SIM.usable(SIM.act(s, sd), s).includes(mid(guess)) ? mid(guess) : SIM.usable(SIM.act(s, sd), s)[0] }) }) : boss };
  SIM.begin(st, SIM.expectedDice());
  return { st, ev: st.policies.p.evaluate(st, 'p') };
};
const at = (ev, label) => ev.findIndex(x => x.label === label);
const wormadam = () => mon('Wormadam (Bug/Steel)', 27, { moves: ['Sucker Punch', 'Hidden Power', 'Silver Wind', 'Bug Bite'] });
const misdreavus = () => mon('Misdreavus', 24, { moves: ['Hex', 'Will-O-Wisp', 'Icy Wind', 'Shock Wave'] });

test('v146 Sucker Punch: expected to fail into Will-O-Wisp, it ranks under every attack that lands', () => {
  const { ev } = evalAt([wormadam()], [misdreavus()], {}, 'Will-O-Wisp'), sp = ev.find(x => x.label === 'Use Sucker Punch');
  assert(sp && sp.fails && sp.note, 'it knows the move fails, and says so on the card');
  for (const n of ['Hidden Power', 'Silver Wind', 'Bug Bite']) assert(at(ev, 'Use ' + n) < at(ev, 'Use Sucker Punch'), `${n} first: ` + ev.map(x => `${x.label} ${x.cost.toFixed(2)}`).join(', '));
  const old = evalAt([wormadam()], [misdreavus()], { sameTurn: false }, 'Will-O-Wisp').ev;
  assert(ev.find(x => x.label === 'Use Bug Bite').risk < old.find(x => x.label === 'Use Bug Bite').risk, 'an attack now is counted with the moves after it');
});

test('v146 Sucker Punch: the burn it lets in counts in its risk', () => {
  const risk = guess => evalAt([wormadam()], [misdreavus()], {}, guess).ev.find(x => x.label === 'Use Sucker Punch').risk;
  const foe = () => mon('Misdreavus', 24, { moves: ['Hex', 'Will-O-Wisp', 'Icy Wind', 'Shock Wave', 'Splash'] });
  const idle = evalAt([wormadam()], [foe()], {}, 'Splash').ev.find(x => x.label === 'Use Sucker Punch').risk;
  assert(risk('Will-O-Wisp') > idle + 0.05, `burned ${risk('Will-O-Wisp').toFixed(2)}, not burned ${idle.toFixed(2)}`);
});

test('v146 Sucker Punch: into an attack it works as before', () => {
  const now = evalAt([wormadam()], [misdreavus()], {}, 'Hex').ev, was = evalAt([wormadam()], [misdreavus()], { sameTurn: false }, 'Hex').ev;
  assert(!now.find(x => x.label === 'Use Sucker Punch').fails, 'they attack: it lands');
  assert(JSON.stringify(now.map(x => [x.label, x.cost])) === JSON.stringify(was.map(x => [x.label, x.cost])), 'and nothing else is counted differently');
});

test('v146 lock-in: the risk counts the moves they could use instead of the expected one', () => {
  const you = () => [mon('Gyarados', 27, { moves: ['Thrash', 'Bite'] })], foe = () => [mon('Octillery', 30, { nature: 'Adamant', moves: ['Splash', 'Rock Blast', 'Icy Wind'] })];
  const of = o => evalAt(you(), foe(), o, 'Splash').ev.find(x => x.label === 'Use Thrash');
  const one = of({ misread: 0 }), all = of({});
  assert(all.lock && all.lock.opened === mid('Splash'), 'the expected opening move is kept');
  assert(all.risk > one.risk, `with the other moves ${all.risk.toFixed(3)}, on the one guess ${one.risk.toFixed(3)}`);
  assert(all.risk <= one.risk * 0.75 + 0.25 + 1e-9, 'a quarter of the time at most');
});

test('v146 lock-in: with one move to use, there is nothing else to expect', () => {
  const of = o => evalAt([mon('Gyarados', 27, { moves: ['Thrash'] })], [mon('Octillery', 24, { moves: ['Rock Blast'] })], o).ev.find(x => x.label === 'Use Thrash').risk;
  assert(of({}) === of({ misread: 0 }), 'the same risk');
});
