// v136: battle rules the Coach had wrong, each asked of the game's own code first (tools/game_rules.py). Destiny Bond wears
// off, Mold Breaker gets through Sturdy, Flash Fire goes off, absorbing abilities and Soundproof stop status moves, what Life
// Orb costs with Sheer Force, a kick that crashes, what Hyper Cutter and Bad Company keep up, a Ghost's Curse, Refresh, and
// what a Substitute keeps off.
const { test, assert, E, SIM, D, SR, sid, mid, mon } = require('./lib');
const Live = require('../app/live.js');

/** A battle where each side uses the moves named, one a turn (the last one from then on), with the likeliest dice. */
function fight(mine, theirs, my, their, prep) {
  const st = SIM.newBattle([].concat(mine), [].concat(theirs), { record: true });
  const says = list => ({
    choose: (s, side) => ({ type: 'move', id: mid(list[Math.min(list.length - 1, s.turn - 1)]) }),
    replace: (s, side) => { const i = s[side].team.findIndex((m, k) => !m.fainted && !s[side].slots.includes(k)); return i < 0 ? null : i; },
  });
  st.policies = { p: says([].concat(my)), a: says([].concat(their)) };
  if (prep) prep(st.p.team[0], st.a.team[0], st);
  return { st, me: st.p.team[0], foe: st.a.team[0], turn: () => { SIM.playTurn(st, SIM.expectedDice()); return st; }, text: () => st.log.map(x => x.text).join(' | ') };
}
const wall = (o = {}) => mon('Blissey', 90, Object.assign({ moves: ['Splash', 'Protect', 'Tackle'] }, o));

test('v136 Destiny Bond lasts until its user moves again, and fails the turn after it worked', () => {
  const f = fight(mon('Gengar', 50, { moves: ['Destiny Bond', 'Splash'] }), [mon('Snorlax', 60, { moves: ['Splash', 'Crunch'] }), mon('Magikarp', 5, { moves: ['Splash'] })], ['Destiny Bond', 'Splash'], ['Splash', 'Crunch']);
  f.turn(); assert(f.me.destinyBond, 'up after the turn it was used');
  f.turn(); assert(f.me.fainted && !f.foe.fainted, 'Gengar used Splash first, so Snorlax stays up: ' + f.text());
  const g = fight(mon('Gengar', 50, { moves: ['Destiny Bond'] }), wall(), 'Destiny Bond', 'Splash');
  g.turn(); g.turn(); assert(!g.me.destinyBond, 'twice in a row fails');
  g.turn(); assert(g.me.destinyBond, 'and works again after that');
});
test('v136 Mold Breaker gets through Sturdy, not through a Focus Sash', () => {
  const hit = (ab, o) => { const f = fight(mon('Haxorus', 100, { ability: ab, moves: ['Earthquake'] }), [mon('Magnezone', 40, Object.assign({ moves: ['Splash'] }, o)), wall()], 'Earthquake', 'Splash'); f.turn(); return f.st.a.team[0].hp; };
  assert(hit('Mold Breaker', { ability: 'Sturdy' }) === 0, 'Mold Breaker');
  assert(hit('Unnerve', { ability: 'Sturdy' }) === 1, 'Sturdy holds against anyone else');
  assert(hit('Mold Breaker', { ability: 'Analytic', item: 'Focus Sash' }) === 1, 'the Sash holds');
  const a = mon('Haxorus', 100, { ability: 'Mold Breaker', moves: ['Earthquake'] }), z = mon('Magnezone', 40, { ability: 'Sturdy', moves: ['Splash'] });
  assert(E.damage(a, z, mid('Earthquake')).sashed === false, 'the damage card says so too');
  assert(E.breaksMold('Pressure', mid('Sunsteel Strike')) && !E.breaksMold('Pressure', mid('Tackle')), 'Sunsteel Strike ignores abilities');
});
test('v136 a Fire move sets Flash Fire off: its own Fire moves hit 1.5 times as hard until it leaves', () => {
  const f = fight(mon('Arcanine', 50, { ability: 'Flash Fire', moves: ['Flamethrower', 'Splash'] }), wall({ moves: ['Flamethrower', 'Splash'] }), ['Splash', 'Flamethrower'], ['Flamethrower', 'Splash']);
  f.turn(); assert(f.me.flashFire && f.me.hp === f.me.maxHp, 'no damage and going');
  const max = s => Math.max(...E.rawRolls(s, SIM.specNow(f.foe), mid('Flamethrower'), {}).rolls);
  const on = max(SIM.specNow(f.me)), off = max(Object.assign(SIM.specNow(f.me), { flashFire: false }));
  assert(on >= off * 1.4 && on <= off * 1.6, `${off} to ${on}`);
  const w = fight(mon('Arcanine', 50, { ability: 'Flash Fire', moves: ['Splash'] }), wall({ moves: ['Will-O-Wisp'] }), 'Splash', 'Will-O-Wisp');
  w.turn(); assert(w.me.flashFire && !w.me.status, 'Will-O-Wisp does it too');
});
test('v136 absorbing abilities and Soundproof stop status moves, and the planner knows', () => {
  const after = (ab, sp, move) => { const f = fight(mon('Jolteon', 50, { moves: [move] }), mon(sp, 50, { ability: ab, moves: ['Splash'] }), move, 'Splash', (m, t) => { t.hp = Math.floor(t.maxHp / 2); }); const hp = f.foe.hp; f.turn(); return { t: f.foe, healed: f.foe.hp - hp }; };
  let r = after('Volt Absorb', 'Lanturn', 'Thunder Wave'); assert(!r.t.status && r.healed === Math.floor(r.t.maxHp / 4), 'Volt Absorb heals a quarter: ' + r.healed);
  r = after('Lightning Rod', 'Marowak', 'Thunder Wave'); assert(!r.t.status && r.t.boosts.spa === 1, 'Lightning Rod');
  r = after('Sap Sipper', 'Azumarill', 'Sleep Powder'); assert(!r.t.status && r.t.boosts.atk === 1, 'Sleep Powder into Sap Sipper');
  r = after('Sap Sipper', 'Azumarill', 'Leech Seed'); assert(!r.t.seeded && r.t.boosts.atk === 1, 'Leech Seed into Sap Sipper');
  r = after('Soundproof', 'Electrode', 'Growl'); assert(r.t.boosts.atk === 0, 'Growl into Soundproof');
  r = after('Soundproof', 'Electrode', 'Sing'); assert(!r.t.status, 'Sing into Soundproof');
  r = after('Thick Fat', 'Azumarill', 'Sleep Powder'); assert(r.t.status === 'slp', 'nothing else changes');
  const st = SIM.newBattle([mon('Jolteon', 50, { moves: ['Thunder Wave'] })], [mon('Snorlax', 50, { ability: 'Volt Absorb', moves: ['Splash'] })], {});
  assert(!SIM.canStatus(st, st.a.team[0], 'par', 'Thunder Wave', st.p.team[0]), 'canStatus');
  st.p.team[0].ability = 'Mold Breaker'; assert(SIM.canStatus(st, st.a.team[0], 'par', 'Thunder Wave', st.p.team[0]), 'Mold Breaker gets it through');
});
test('v136 Life Orb with Sheer Force costs HP on the moves Sheer Force leaves alone', () => {
  const left = (ab, move) => { const f = fight(mon('Nidoking', 50, { ability: ab, item: 'Life Orb', moves: [move] }), wall(), move, 'Splash'); f.turn(); return f.me.maxHp - f.me.hp; };
  const tenth = left('Rivalry', 'Earthquake');
  assert(tenth > 0 && left('Sheer Force', 'Earthquake') === tenth, 'Earthquake costs a tenth');
  assert(left('Sheer Force', 'Rock Slide') === 0 && left('Sheer Force', 'Sludge Bomb') === 0, 'boosted moves are free');
});
test('v136 a High Jump Kick into a Ghost or Protect costs half its HP; Magic Guard and a hit cost nothing', () => {
  const lost = (move, foe, their, ab) => { const f = fight(mon('Hitmonlee', 50, { ability: ab || 'Unburden', moves: [move] }), foe, move, their); f.turn(); return f.me.maxHp - f.me.hp; };
  const half = Math.floor(fight(mon('Hitmonlee', 50, {}), wall(), 'Splash', 'Splash').me.maxHp / 2), ghost = mon('Gengar', 50, { moves: ['Splash'] });
  for (const m of ['High Jump Kick', 'Jump Kick', 'Axe Kick']) assert(lost(m, ghost, 'Splash') === half, m + ' into a Ghost');
  assert(lost('High Jump Kick', wall(), 'Protect') === half, 'into Protect');
  assert(lost('High Jump Kick', ghost, 'Splash', 'Magic Guard') === 0 && lost('High Jump Kick', wall(), 'Splash') === 0 && lost('Close Combat', ghost, 'Splash') === 0, 'no crash');
});
test('v136 Hyper Cutter keeps its Attack (Charm, King\'s Shield), not its Defense', () => {
  const b = (move, ab) => { const f = fight(mon('Clefable', 50, { moves: [move] }), mon('Kingler', 50, { ability: ab, moves: ['Splash'] }), move, 'Splash'); f.turn(); return f.foe.boosts; };
  assert(b('Charm', 'Hyper Cutter').atk === 0 && b('Charm', 'Shell Armor').atk === -2, 'Charm');
  assert(b('Screech', 'Hyper Cutter').def === -2, 'Screech');
});
test('v136 Bad Company stops the drops of its own moves, in battle and in the damage of a second use', () => {
  const b = (move, ab) => { const f = fight(mon('Serperior', 50, { ability: ab, moves: [move] }), wall(), move, 'Splash'); f.turn(); return Object.values(f.me.boosts).reduce((x, y) => x + y, 0); };
  assert(b('Leaf Storm', 'Bad Company') === 0 && b('Close Combat', 'Bad Company') === 0, 'no drop');
  assert(b('Leaf Storm', 'Overgrow') === -2 && b('Close Combat', 'Overgrow') === -2, 'anyone else drops');
  assert(b('Growl', 'Bad Company') === 0, 'nothing of its own');
  const seq = ab => E.damage(mon('Serperior', 50, { ability: ab, moves: ['Leaf Storm'] }), wall(), mid('Leaf Storm')).seq;
  assert(seq('Overgrow') && !seq('Bad Company'), 'the second Leaf Storm is as strong as the first');
});
test('v136 a Ghost\'s Curse takes a quarter of the foe\'s HP a turn, and costs nothing when it fails', () => {
  const f = fight(mon('Gengar', 50, { moves: ['Curse'] }), wall(), 'Curse', 'Splash');
  f.turn(); assert(f.me.hp === f.me.maxHp - Math.floor(f.me.maxHp / 2), 'half its own HP');
  assert(f.foe.cursed && f.foe.hp === f.foe.maxHp - Math.floor(f.foe.maxHp / 4), 'a quarter of theirs');
  const hp = f.me.hp; f.turn(); assert(f.me.hp === hp && f.foe.maxHp - f.foe.hp === 2 * Math.floor(f.foe.maxHp / 4), 'a second one fails, the first goes on');
});
test('v136 Refresh cures its user, not the team, and not sleep', () => {
  const f = fight([mon('Blissey', 50, { moves: ['Refresh'] }), mon('Snorlax', 50)], wall(), 'Refresh', 'Splash', (m, t, st) => { m.status = 'psn'; st.p.team[1].status = 'brn'; });
  f.turn(); assert(!f.st.p.team[0].status && f.st.p.team[1].status === 'brn', f.st.p.team.map(m => m.status || 'ok').join());
});
test('v136 a Substitute keeps Charm, Leech Seed and Intimidate off', () => {
  const f = fight(mon('Venusaur', 50, { moves: ['Charm', 'Leech Seed', 'Growl'] }), wall(), ['Charm', 'Leech Seed', 'Growl'], 'Splash', (m, t) => { t.sub = 40; });
  f.turn(); f.turn(); assert(f.foe.boosts.atk === 0 && !f.foe.seeded, 'Charm and Leech Seed');
  f.turn(); assert(f.foe.boosts.atk === -1, 'Growl is a sound: it gets through');
});
test('v136 Sheer Force leaves the added effects of its other moves; Axe Kick may confuse', () => {
  const may = (ab, move) => [...SIM.mayCause({ ability: ab, moves: [] }, mid(move))].sort().join();
  assert(may('Sheer Force', 'Sludge Bomb') === '' && may('Rivalry', 'Sludge Bomb').includes('psn'), 'Sludge Bomb loses its poison: ' + may('Rivalry', 'Sludge Bomb'));
  assert(may('Unburden', 'Axe Kick') === 'conf', 'Axe Kick: ' + may('Unburden', 'Axe Kick'));
});
test('v136 your Intimidate does nothing to a Clear Body foe in a matchup', () => {
  const me = mon('Arcanine', 50, { ability: 'Intimidate', moves: ['Flare Blitz'] });
  const max = (ab, entry) => E.matchup(me, mon('Metagross', 50, { ability: ab, moves: ['Earthquake'] }), { entry }).theirHits[0].max;
  assert(max('Clear Body', true) === max('Clear Body', false), 'Clear Body');
  assert(max('Light Metal', true) < max('Light Metal', false), 'anyone else hits softer');
});
test('v136 a live battle knows of Destiny Bond, a curse and Flash Fire from the game\'s memory', () => {
  const L = Live(D, SR);
  const b = new Uint8Array(0xCE); b[0xCB] = 1;
  const x = L.battleExtras(b); assert(x[1].flashFire === true && x[0].flashFire === false, 'the flag of the second battler');
  assert(L.battleExtras(new Uint8Array(0xCA))[1].flashFire === null, 'an older buffer says nothing');
  const v = L.volatileOf({ s: sid('Arcanine'), status2: 0x02000000 | 0x10000000, types: [10, 10] }, x[1], 0);
  assert(v.destinyBond && v.cursed && v.flashFire, JSON.stringify(v));
  const st = SIM.newBattle([mon('Arcanine', 50, { ability: 'Flash Fire' })], [wall()], {}), m = SIM.fromGame(st.p.team[0], v);
  assert(m.destinyBond && m.cursed && SIM.specNow(m).flashFire, 'and the simulator starts from it');
});
