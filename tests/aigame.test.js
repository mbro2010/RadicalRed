// Boss AI positions checked against the game's own AI, run in an emulator (tools/game_ai.py): every score below is the
// game's. Normal mode, the boss's Pokemon first, both sides past their first turn out.
const { SIM, E, D, test, assert, mon } = require('./lib');
const { spec, battle, P, A } = require('./duel');

/** The boss's team at a level cap, with `name` leading (and `edit` applied to it). */
function team(bossId, lv, name, edit) {
  const bi = D.bosses.findIndex(b => b.id === bossId);
  let t = E.bossTeam(bi, lv).map((m, i) => Object.assign({ key: 'b' + i, label: E.sp(m.s).n }, m));
  const k = t.findIndex(m => E.sp(m.s).n === name);
  t = [t[k]].concat(t.filter((m, i) => i !== k));
  if (edit) t[0] = Object.assign({}, t[0], edit);
  return t;
}
const moveIds = names => names.map(n => { for (let i = 1; i < 2000; i++) if ((E.mv(i) || {}).f === n) return i; throw new Error(n); });
/** The boss's move scores in this position: { list: 'a b c d' in its move order, of(name) }. */
function scores(player, foes, o = {}) {
  const st = SIM.newBattle(player, foes, { doubles: false });
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  st.turn = 3;
  const you = st.p.team[0], me = st.a.team[0];
  if (o.pHp != null) you.hp = Math.max(1, Math.round(you.maxHp * o.pHp));
  if (o.aHp != null) me.hp = Math.max(1, Math.round(me.maxHp * o.aHp));
  if (o.pStatus) you.status = o.pStatus;
  you.firstTurn = me.firstTurn = false;
  const r = SIM.bossPolicy({ noSwitch: true }).choose(st, 'a', SIM.expectedDice(), true, true);
  return { r, me, list: r.scores.map(s => s.score).join(' '), of: n => r.scores.find(s => E.mv(s.id).f === n) };
}
function normal(fn) { E.setMode('normal', false); try { fn(); } finally { E.setMode('hardcore'); } }
const WHITNEY = 49, BRENDAN = 50, TERRY = 432;

test('ai (game): Roost loses 10 at full HP and 9 from 90%, and gains 7 when healing would outlast the foe (ShouldRecover)', () => normal(() => {
  // Whitney's Togekiss (Roost, Air Slash, Thunder Wave, Mystical Fire) against a Golem
  const golem = () => [mon('Golem', 36), mon('Onix', 36)];
  let s = scores(golem(), team(WHITNEY, 36, 'Togekiss'));
  assert(s.list === '97 109 96 100', 'full HP: the game scores 97 109 96 100, the Coach ' + s.list);
  s = scores(golem(), team(WHITNEY, 36, 'Togekiss'), { aHp: 0.9 });
  assert(s.of('Roost').score === 98, '90%: Roost 98 (-9 +7), the Coach ' + s.of('Roost').score);
  s = scores(golem(), team(WHITNEY, 36, 'Togekiss'), { aHp: 0.7 });
  assert(s.of('Roost').score === 107, '70%: Roost 107, the Coach ' + s.of('Roost').score);
  s = scores([mon('Golem', 60), mon('Onix', 36)], team(WHITNEY, 36, 'Togekiss'));
  assert(s.of('Roost').score === 90, 'a Golem that knocks it out even after Roost: 90, the Coach ' + s.of('Roost').score);
}));

test('ai (game): a 2-5 hit move counts as two hits in the AI\'s numbers (five with Skill Link)', () => normal(() => {
  // Rock Blast: about 35 a hit into Togekiss's 100 HP. Three hits would knock out (and turn Air Slash into a 116 "last chance")
  const s = scores([mon('Golem', 36, { moves: ['Rock Blast'] }), mon('Onix', 36)], team(WHITNEY, 36, 'Togekiss'));
  assert(s.list === '90 109 96 100', 'the game scores 90 109 96 100, the Coach ' + s.list);
}));

test('ai (game): after Self-Destruct or Explosion in a moveset, the AI judges the moves listed after it against half the Defense', () => normal(() => {
  // CalcStrongestMove keeps one damage record per Pokemon and the old-Explosion rule halves the Defense in it: Rock Slide
  // after both of them looks four times as strong, enough to knock Togekiss out (Air Slash becomes the last chance, 116)
  let s = scores([mon('Golem', 22, { moves: ['Self-Destruct', 'Explosion', 'Rock Slide'] }), mon('Onix', 36)], team(WHITNEY, 36, 'Togekiss'));
  assert(s.list === '97 116 96 100', 'the game scores 97 116 96 100, the Coach ' + s.list);
  s = scores([mon('Golem', 22, { moves: ['Rock Slide'] }), mon('Onix', 36)], team(WHITNEY, 36, 'Togekiss'));
  assert(s.list === '90 109 96 100', 'Rock Slide alone: 90 109 96 100, the Coach ' + s.list);
  // the full moveset (Bulldoze, Self-Destruct, Stealth Rock, Rock Blast): the halved Rock Blast is what makes Roost worth +7
  s = scores([mon('Golem', 36), mon('Onix', 36)], team(WHITNEY, 36, 'Togekiss'));
  assert(s.of('Roost').why.some(w => /heal/.test(w)), 'Roost gets the heal bonus: ' + JSON.stringify(s.of('Roost').why));
  // into a Ghost type the exploding move is never worked out, so it leaves nothing behind (Morty's Gengar)
  s = scores([mon('Golem', 22, { moves: ['Self-Destruct', 'Rock Slide'] }), mon('Onix', 36)], team(52, 47, 'Gengar'));
  const t = scores([mon('Golem', 22, { moves: ['Rock Slide'] }), mon('Onix', 36)], team(52, 47, 'Gengar'));
  assert(s.list === t.list && s.list === '100 109 100 105', 'the same as Rock Slide alone, 100 109 100 105: ' + s.list + ' / ' + t.list);
}));

test('ai (game): Thunder Wave and Glare lose 2 against a foe that\'s slower already (Nuzzle doesn\'t)', () => normal(() => {
  const kiss = moves => team(WHITNEY, 36, 'Togekiss', { mv: moveIds(moves) });
  let s = scores([mon('Snorlax', 22, { moves: ['Tackle'] }), mon('Onix', 36)], kiss(['Roost', 'Thunder Wave', 'Mystical Fire', 'Dazzling Gleam']));
  assert(s.list === '90 103 100 102', 'slower Snorlax: the game scores 90 103 100 102, the Coach ' + s.list);
  s = scores([mon('Pidgeot', 36, { moves: ['Tackle'] }), mon('Onix', 36)], kiss(['Roost', 'Thunder Wave', 'Mystical Fire', 'Dazzling Gleam']));
  assert(s.list === '90 106 100 102', 'faster Pidgeot: 90 106 100 102, the Coach ' + s.list);
  s = scores([mon('Snorlax', 22, { moves: ['Tackle'] }), mon('Onix', 36)], kiss(['Roost', 'Nuzzle', 'Mystical Fire', 'Air Slash']));
  assert(s.of('Nuzzle').score === 106, 'Nuzzle keeps its 106, the Coach ' + s.of('Nuzzle').score);
}));

test('ai (game): every boss judges its Pokemon as the Mega it would become (Mega stats, ability and types; its Speed stays)', () => normal(() => {
  // Terry's Blastoise holds Blastoisinite: as Mega Blastoise (Mega Launcher) Dark Pulse and Aura Sphere knock out a Torkoal at 55%
  const player = () => [mon('Torkoal', 56), mon('Golem', 56)];
  let s = scores(player(), team(TERRY, 56, 'Blastoise'), { pHp: 0.55 });
  assert(s.list === '105 109 109 109', 'the game scores 105 109 109 109, the Coach ' + s.list);
  assert(E.sp(s.me.spec.s).n === 'Blastoise' && !('speRaw' in s.me), 'the Mega view is undone after the choice');
  s = scores(player(), team(TERRY, 56, 'Blastoise', { it: null }), { pHp: 0.4 });
  assert(s.list === '105 109 100 100', 'without the stone: 105 109 100 100, the Coach ' + s.list);
}));

test('ai (game): Knock Off scores +3 when the foe has an item it can lose and Knock Off isn\'t its only knockout', () => normal(() => {
  const crawdaunt = () => team(BRENDAN, 36, 'Crawdaunt');
  let s = scores([mon('Poliwrath', 36, { item: 'Wacan Berry' }), mon('Golem', 36)], crawdaunt());
  assert(s.list === '80 80 105 100', 'Wacan Berry: the game scores 80 80 105 100, the Coach ' + s.list);
  s = scores([mon('Poliwrath', 36), mon('Golem', 36)], crawdaunt());
  assert(s.list === '80 80 102 100', 'no item: 80 80 102 100, the Coach ' + s.list);
  s = scores([mon('Poliwrath', 36, { item: 'Iron Ball' }), mon('Golem', 36)], crawdaunt());
  assert(s.list === '80 80 102 100', 'Iron Ball: 80 80 102 100, the Coach ' + s.list);
}));

test('sim: Knock Off can\'t take a Mega Stone from the Pokemon it belongs to, or a Z-Crystal', () => {
  let st = battle([spec('Mew', 100, ['Knock Off'])], [spec('Blastoise', 100, ['Splash'], { key: 'Foe', item: 'Blastoisinite', nature: 'Brave' })], { p: ['Knock Off'], a: ['Splash'] });
  assert(A(st).item && E.itemName(A(st).item) === 'Blastoisinite', 'the stone stays: ' + E.itemName(A(st).item));
  st = battle([spec('Mew', 100, ['Knock Off'])], [spec('Snorlax', 100, ['Splash'], { key: 'Foe', item: 'Normalium Z', nature: 'Brave' })], { p: ['Knock Off'], a: ['Splash'] });
  assert(A(st).item && E.itemName(A(st).item) === 'Normalium Z', 'the crystal stays');
  st = battle([spec('Mew', 100, ['Knock Off'])], [spec('Snorlax', 100, ['Splash'], { key: 'Foe', item: 'Blastoisinite', nature: 'Brave' })], { p: ['Knock Off'], a: ['Splash'] });
  assert(!A(st).item, 'someone else\'s Mega Stone comes off');
  void P;
});
