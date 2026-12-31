// v169: Mega Kangaskhan's two strikes, Electromorphosis' charge, and the replay of logs Coach plays saves. Made-up battles.
const { SIM, E, D, C, test, assert, mon, mid } = require('./lib');
const go = (mine, foes, p, a, set, rng) => {
  const st = SIM.newBattle(mine, foes, { record: true });
  if (set) set(st);
  const act = m => ({ choose: (s, sd) => ({ type: 'move', id: mid(m) }), replace: (s, sd) => s[sd].team.findIndex((x, i) => !x.fainted && !s[sd].slots.includes(i)) });
  st.policies = { p: act(p), a: act(a) };
  SIM.playTurn(st, rng || SIM.expectedDice());
  return st;
};
const kang = (moves, o) => mon('Kangaskhan-Mega', 40, Object.assign({ ability: 'Parental Bond', moves }, o || {}));
const wall = (o, moves) => mon('Snorlax', 60, Object.assign({ moves: moves || ['Growl'] }, o || {}));

test('v169 sim: Parental Bond: Power-Up Punch raises Attack once for each strike', () => {
  let st = go([wall()], [kang(['Power-Up Punch'])], 'Rest', 'Power-Up Punch', null);
  assert(st.a.team[0].boosts.atk === 2, 'two strikes, +2: ' + st.a.team[0].boosts.atk);
  st = go([wall()], [mon('Machamp', 40, { ability: 'Guts', moves: ['Power-Up Punch'] })], 'Rest', 'Power-Up Punch');
  assert(st.a.team[0].boosts.atk === 1, 'one strike, +1');
});
test('v169 sim: Parental Bond: a Focus Sash and Sturdy don\'t outlast the second strike', () => {
  for (const o of [{ item: 'Focus Sash' }, { ability: 'Sturdy' }]) {
    const st = go([mon('Rattata', 10, Object.assign({ moves: ['Growl'] }, o)), wall()], [kang(['Body Slam'])], 'Growl', 'Body Slam');
    assert(st.p.team[0].fainted, JSON.stringify(o));
    const one = go([mon('Rattata', 10, Object.assign({ moves: ['Growl'] }, o)), wall()], [mon('Machamp', 40, { ability: 'Guts', moves: ['Body Slam'] })], 'Growl', 'Body Slam');
    assert(one.p.team[0].hp === 1, 'one strike leaves 1 HP');
  }
});
test('v169 sim: what a hit brings comes once a strike: Rocky Helmet and Stamina', () => {
  let st = go([wall({ item: 'Rocky Helmet' })], [kang(['Body Slam'])], 'Growl', 'Body Slam');
  const k = st.a.team[0]; assert(k.maxHp - k.hp === 2 * Math.floor(k.maxHp / 6), `twice a sixth: ${k.maxHp - k.hp} of ${k.maxHp}`);
  st = go([wall({ ability: 'Stamina' })], [kang(['Body Slam'])], 'Growl', 'Body Slam');
  assert(st.p.team[0].boosts.def === 2, 'Stamina twice');
  st = go([wall({ ability: 'Stamina' })], [mon('Machamp', 40, { ability: 'Guts', moves: ['Body Slam'] })], 'Growl', 'Body Slam');
  assert(st.p.team[0].boosts.def === 1, 'and once for one');
});
test('v169 sim: Parental Bond: each strike has its chance to paralyze (Body Slam about half the time, not 3 in 10)', () => {
  let n = 0; const N = 400;
  for (let i = 0; i < N; i++) if (go([wall()], [kang(['Body Slam'])], 'Growl', 'Body Slam', null, SIM.mulberry32(i * 7919 + 1)).p.team[0].status === 'par') n++;
  assert(n > N * 0.42 && n < N * 0.6, `${n} of ${N}`);
});
test('v169 sim: Electromorphosis\' charge lasts through the next turn, used or not', () => {
  const b = mon('Bellibolt', 40, { ability: 'Electromorphosis', moves: ['Discharge'] }), f = wall({ lv: 60 }, ['Tackle']);
  const st = SIM.newBattle([b], [f], { record: true }), m = st.p.team[0];
  st.policies = { p: { choose: () => ({ type: 'move', id: mid('Discharge') }), replace: () => null }, a: { choose: () => ({ type: 'move', id: mid('Tackle') }), replace: () => null } };
  m.charged = 2; SIM.playTurn(st, SIM.expectedDice());
  assert(m.charged > 0, 'still charged after its own Discharge');
});
test('v169 replay: a turn starts where the log says it did, and a Pokémon knocked out before it acted doesn\'t stop it', () => {
  const R = require('../app/replay.js')(E, SIM);
  const sheet = (n, lv, mv, o) => Object.assign({ sp: n, name: n, lv, nat: 'Hardy', ab: null, it: null, mv, iv: [10, 10, 10, 10, 10, 10], ev: [0, 0, 0, 0, 0, 0], exact: true }, o || {});
  const you = [sheet('Machamp', 40, ['Karate Chop', 'Leer'])], foe = [sheet('Rattata', 5, ['Tackle']), sheet('Snorlax', 40, ['Rest', 'Tackle'])];
  const spec = R.specOf(you[0], 'p', 0, {}), def = R.specOf(foe[1], 'b', 1, {}), max = SIM.makeMon(def).maxHp;
  const at = b => { const r = E.rawRolls(Object.assign({}, spec, { boosts: { atk: b } }), def, mid('Karate Chop'), {}).rolls; return 80 - 100 * r[7] / max; };
  const doc = { mode: 'normal', you, foe, turns: [
    { t: 1, you: ['Machamp: Karate Chop'], foe: [], pred: ['Rattata: Tackle'], lines: [], hp: { p: [100], a: [0, 80] }, out: { p: [0], a: [1] }, start: { p: [{ n: 'Machamp', hp: 100 }], a: [{ n: 'Rattata', hp: 100 }] } },
    { t: 2, you: ['Machamp: Karate Chop'], foe: ['Snorlax: Tackle'], lines: [], hp: { p: [null], a: [0, Math.round(at(-2))] }, out: { p: [0], a: [1] }, start: { p: [{ n: 'Machamp', hp: 90, b: '-2 Atk' }], a: [{ n: 'Snorlax', hp: 80 }] } }] };
  const r = R.check(doc);
  assert(r.ok && r.turns === 2, 'both turns read: ' + r.why);
  assert(!r.dmg.list.some(x => x.side === 'a' && x.t === 2), 'at -2 Attack and from 80%: ' + JSON.stringify(r.dmg.list));
  const o = R.outcomesOf(['The opposing Grovyle used Leaf Blade!', 'A critical hit!', 'Pawmo used Spark!', 'Grovyle avoided the attack!']);
  assert(o.get('Grovyle') === 'crit' && o.get('Pawmo') === 'miss', 'the game\'s own text');
  assert(R.specOf(sheet('Machamp', 40, ['Leer'], { it: 'Silver Powder' }), 'p', 0, {}).it != null, 'an item by the game\'s name');
});
