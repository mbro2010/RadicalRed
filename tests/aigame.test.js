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
  if (o.pBoosts) Object.assign(you.boosts, o.pBoosts);
  if (o.aBoosts) Object.assign(me.boosts, o.aBoosts);
  if (o.weather) { st.weather = o.weather; st.weatherTurns = 0; }
  you.firstTurn = me.firstTurn = false;
  const r = SIM.bossPolicy({ noSwitch: true }).choose(st, 'a', SIM.expectedDice(), true, true);
  // the AI's damage numbers for its own moves this turn, in move order (what the game keeps in its damage cache)
  const dmg = () => SIM.bossPolicy({ noSwitch: true }).choose(st, 'a', SIM.expectedDice(), 'debug', true).dbg.myDmg.join(' ');
  return { r, me, dmg, list: r.scores.map(s => s.score).join(' '), of: n => r.scores.find(s => E.mv(s.id).f === n) };
}
function normal(fn) { E.setMode('normal', false); try { fn(); } finally { E.setMode('hardcore'); } }
const WHITNEY = 49, BRENDAN = 50, TERRY = 432, MORTY = 52, ARCHER = 53, ETHAN = 144, LUCA = 285, GIOVANNI = 348;

test('ai (game, v117): a stat-lowering status move gets its bonus only when the drop can matter; a binding move +7 while the foe could switch', () => normal(() => {
  // Whitney's Togekiss with Air Slash, a status move and Thunder Wave, Mystical Fire; every number is the game's
  const kiss = second => team(WHITNEY, 36, 'Togekiss', { mv: moveIds(second === 'Leer2' ? ['Drill Peck', 'Leer', 'Thunder Wave', 'Mystical Fire'] : ['Air Slash', second, 'Thunder Wave', 'Mystical Fire']) });   // Leer2: with a physical attack
  const champ = (moves, o) => mon('Machamp', 36, Object.assign({ moves: moves || ['Cross Chop', 'Bulk Up', 'Rock Slide', 'Knock Off'] }, o));
  const jolt = () => mon('Jolteon', 36, { moves: ['Pin Missile', 'Double Kick', 'Thunderbolt', 'Agility'] });
  const of = (player, second, move, o) => scores(player, kiss(second), o).of(move).score;
  // Growl: Attack only matters to a foe with a physical move that uses it, and only down to -2
  assert(of([mon('Alakazam', 36, { moves: ['Psychic', 'Shadow Ball', 'Recover', 'Calm Mind'] }), mon('Onix', 36)], 'Growl', 'Growl') === 90, 'no physical move: 90');
  assert(of([champ(), mon('Onix', 36)], 'Growl', 'Growl') === 105, 'a physical attacker: 105');
  assert(of([champ(), mon('Onix', 36)], 'Growl', 'Growl', { pBoosts: { atk: -2 } }) === 100, 'already -2: 100');
  assert(of([champ(['Body Press', 'Bulk Up', 'Psychic', 'Ice Beam']), mon('Onix', 36)], 'Growl', 'Growl') === 100, 'only Body Press: 100');
  assert(of([mon('Kingler', 36, { ability: 'Hyper Cutter', moves: ['Crabhammer', 'Stomp', 'Harden', 'Rest'] }), mon('Onix', 36)], 'Growl', 'Growl') === 90, 'Hyper Cutter: 90');
  assert(of([mon('Exploud', 36, { ability: 'Soundproof', moves: ['Crunch', 'Stomp', 'Bulk Up', 'Rest'] }), mon('Onix', 36)], 'Growl', 'Growl') === 95, 'Soundproof: 10 off, bonus kept, 95');
  // a knockout it gets first keeps the bonus; one it gets moving second doesn't
  assert(of([champ(), mon('Onix', 36)], 'Growl', 'Growl', { pHp: 0.08 }) === 105, 'knocks out first: 105');
  assert(of([jolt(), mon('Onix', 36)], 'Growl', 'Growl', { pHp: 0.08 }) === 100 && of([jolt(), mon('Onix', 36)], 'Growl', 'Growl') === 105, 'knocks out second: 100 (105 without the knockout)');
  // Leer: only with a physical attack of its own; String Shot only on a foe at least as fast
  assert(of([champ(), mon('Onix', 36)], 'Leer', 'Leer') === 100 && of([champ(), mon('Onix', 36)], 'Leer2', 'Leer') === 105, 'Leer 100 with special attacks, 105 with Drill Peck');
  assert(of([mon('Snorlax', 36, { moves: ['Body Slam', 'Rest', 'Curse', 'Crunch'] }), mon('Onix', 36)], 'String Shot', 'String Shot') === 100 && of([jolt(), mon('Onix', 36)], 'String Shot', 'String Shot') === 106, 'String Shot 100 on a slower Snorlax, 106 on a faster Jolteon');
  // Fire Spin: +7 while the foe has someone to switch to and isn't a Ghost
  assert(of([champ(), mon('Onix', 36)], 'Fire Spin', 'Fire Spin') === 107, 'Fire Spin with a bench: 107');
  assert(of([champ()], 'Fire Spin', 'Fire Spin') === 100, 'the last one: 100');
  assert(of([mon('Haunter', 36, { moves: ['Shadow Ball', 'Sludge Bomb', 'Hypnosis', 'Dream Eater'] }), mon('Onix', 36)], 'Fire Spin', 'Fire Spin') === 100, 'a Ghost: 100');
}));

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

test('ai (game): the AI\'s damage record carries the target\'s Defense from move to move (a -1 counts again for each later move)', () => normal(() => {
  // CalcStrongestMove works its moves out in order in one damage record, and each one applies the target's Defense
  // stage, Eviolite, Fur Coat, Marvel Scale, sand and the like to the Defense the move before left there
  const kiss = () => team(WHITNEY, 36, 'Togekiss', { mv: moveIds(['Swords Dance', 'Pyro Ball', 'Close Combat', 'Thunder Punch']) });
  const passimian = () => [mon('Passimian', 36, { moves: ['Tackle'] }), mon('Onix', 36)];
  const want = { 0: ['105 100 102 100', '0 16 16 11'], '-1': ['105 100 102 100', '0 24 36 34'], '-2': ['105 100 100 102', '0 31 62 77'], 1: ['105 102 100 100', '0 11 8 4'] };
  for (const [d, [list, dmg]] of Object.entries(want)) {
    const s = scores(passimian(), kiss(), { pBoosts: { def: +d } });
    assert(s.list === list && s.dmg() === dmg, `Defense ${d}: the game scores ${list} on ${dmg}, the Coach ${s.list} on ${s.dmg()}`);
  }
  // Eviolite's 1.5x compounds the same way: Close Combat and Thunder Punch fall behind Pyro Ball
  let s = scores([mon('Machoke', 36, { moves: ['Tackle'] }), mon('Onix', 36)], kiss());
  assert(s.list === '105 100 102 100' && s.dmg() === '0 19 19 13', 'no Eviolite: 105 100 102 100 on 0 19 19 13, the Coach ' + s.list + ' on ' + s.dmg());
  s = scores([mon('Machoke', 36, { moves: ['Tackle'], item: 'Eviolite' }), mon('Onix', 36)], kiss());
  assert(s.list === '105 102 100 100' && s.dmg() === '0 13 9 4', 'Eviolite: 105 102 100 100 on 0 13 9 4, the Coach ' + s.list + ' on ' + s.dmg());
}));

test('ai (game): a tie for the strongest move settled by a stat drop leaves the winner out of the damage record', () => normal(() => {
  // Giovanni's Infernape into a Passimian at -1 Defense: at +1 Attack, Close Combat and Thunder Punch both knock out on
  // the record's numbers; Thunder Punch wins the tie (no stat drop) and isn't kept, so read again it doesn't knock out:
  // +2 strongest move, not +9
  const ape = () => team(GIOVANNI, 46, 'Infernape', { mv: moveIds(['Swords Dance', 'Pyro Ball', 'Close Combat', 'Thunder Punch']), it: +Object.keys(D.items).find(k => D.items[k].n === 'Focus Sash') });
  const passimian = () => [mon('Passimian', 47, { nature: 'Sassy', moves: ['Close Combat', 'Rock Slide', 'Iron Tail', 'Double-Edge'] }), mon('Onix', 47)];
  const want = { 0: '105 100 109 100', 1: '105 100 109 102', 3: '100 100 109 102' };
  for (const [atk, list] of Object.entries(want)) {
    const s = scores(passimian(), ape(), { pHp: 141 / 165, pBoosts: { def: -1, spd: -1 }, aBoosts: { atk: +atk } });
    assert(s.list === list, `Attack +${atk}: the game scores ${list}, the Coach ${s.list}`);
  }
}));

test('ai (game): a Shadow Tag that only the AI\'s temporary Mega view gives doesn\'t trap (Ghost Curse +5, not +7)', () => normal(() => {
  const gengar = edit => team(MORTY, 47, 'Gengar', Object.assign({ mv: moveIds(['Shadow Ball', 'Curse', 'Sludge Bomb', 'Focus Blast']) }, edit));
  const machoke = () => [mon('Machoke', 47, { moves: ['Earthquake', 'Tackle'] }), mon('Onix', 47)];
  let s = scores(machoke(), gengar());
  assert(s.list === '100 105 102 100', 'holding Gengarite: the game scores 100 105 102 100, the Coach ' + s.list);
  for (const ab of ['Shadow Tag', 'Arena Trap']) {
    s = scores(machoke(), gengar({ it: null, ab }));
    assert(s.list === '100 107 109 100', `a real ${ab}: 100 107 109 100, the Coach ${s.list}`);
  }
}));

test('ai (game): against a foe it expects to switch out, no knockout bonus, and Pursuit +3', () => normal(() => {
  // Machoke can't touch a Levitate Gengar, so the AI expects it to switch: Shadow Ball and Sludge Bomb knock it out but
  // only one gets +2 (strongest move, a coin flip between them). Trapped by a real Shadow Tag it can't switch: +9 each
  const gengar = edit => team(MORTY, 47, 'Gengar', Object.assign({ mv: moveIds(['Shadow Ball', 'Curse', 'Sludge Bomb', 'Focus Blast']), it: null }, edit));
  const machoke = () => [mon('Machoke', 47, { moves: ['Earthquake', 'Tackle'] }), mon('Onix', 47)];
  let s = scores(machoke(), gengar(), { pHp: 0.3 });
  const sb = s.of('Shadow Ball').score, sl = s.of('Sludge Bomb').score;
  assert(sb + sl === 202 && Math.max(sb, sl) === 102 && s.of('Curse').score === 105 && s.of('Focus Blast').score === 100, 'the game scores 102 105 100 100 (or 100 105 102 100), the Coach ' + s.list);
  s = scores(machoke(), gengar({ ab: 'Shadow Tag' }), { pHp: 0.3 });
  assert(s.list === '109 107 109 100', 'trapped: 109 107 109 100, the Coach ' + s.list);
  // Archer's Houndoom against a Kadabra with only Psychic moves (expected to switch), and one with Shadow Ball
  const houndoom = () => team(ARCHER, 56, 'Houndoom', { it: null });
  s = scores([mon('Kadabra', 56, { moves: ['Psychic', 'Confusion'] }), mon('Onix', 56)], houndoom());
  assert(s.list === '103 102 100 100', 'walled Kadabra: the game scores 103 102 100 100, the Coach ' + s.list);
  s = scores([mon('Kadabra', 56, { moves: ['Shadow Ball', 'Psychic'] }), mon('Onix', 56)], houndoom());
  assert(s.list === '100 109 100 100', 'Kadabra with Shadow Ball: 100 109 100 100, the Coach ' + s.list);
}));

test('ai (game): Substitute scores +5 for a staller when the foe can\'t act or its expected hit is small (ShouldUseSubstitute)', () => normal(() => {
  const golem = () => [mon('Golem', 28, { moves: ['Rock Slide', 'Earthquake'] }), mon('Onix', 26)];
  let s = scores([mon('Pidgeotto', 26, { moves: ['Tackle', 'Gust'] }), mon('Onix', 26)], team(ETHAN, 24, 'Salandit'));
  assert(s.list === '104 105 100 102', 'Ethan\'s Salandit against a weak Pidgeotto: the game scores 104 105 100 102, the Coach ' + s.list);
  s = scores(golem(), team(ETHAN, 24, 'Salandit'));
  assert(s.list === '104 100 100 102', 'against Golem\'s Earthquake: 104 100 100 102, the Coach ' + s.list);
  s = scores(golem(), team(ETHAN, 24, 'Salandit'), { pStatus: 'slp' });
  assert(s.list === '90 105 100 102', 'against a sleeping Golem: 90 105 100 102, the Coach ' + s.list);
  s = scores([mon('Snorlax', 50, { moves: ['Tackle'] }), mon('Onix', 50)], team(LUCA, 52, 'Walrein'), { aHp: 0.4 });
  assert(s.list === '102 105 100 90', 'Luca\'s Walrein at 40% against a Tackle: 102 105 100 90, the Coach ' + s.list);
  s = scores([mon('Machamp', 56, { moves: ['Close Combat', 'Tackle'] }), mon('Onix', 50)], team(LUCA, 52, 'Walrein'));
  assert(s.list === '102 100 100 100', 'against Machamp: 102 100 100 100, the Coach ' + s.list);
}));

test('ai (game): of the moves that knock out first, a later one with more priority takes over; sure hits get no say of their own', () => normal(() => {
  // Terry's Blastoise (no stone) against a Torkoal at 15%: Water Pulse, Aqua Jet and Dark Pulse all knock it out first
  const torkoal = () => [mon('Torkoal', 50), mon('Golem', 56)];
  const blastoise = (moves, ab) => team(TERRY, 56, 'Blastoise', Object.assign({ it: null, mv: moveIds(moves) }, ab ? { ab } : {}));
  let s = scores(torkoal(), blastoise(['Shell Smash', 'Water Pulse', 'Aqua Jet', 'Dark Pulse']), { pHp: 0.15 });
  assert(s.list === '105 100 109 109', 'Aqua Jet replaces Water Pulse, Dark Pulse joins it: the game scores 105 100 109 109, the Coach ' + s.list);
  s = scores(torkoal(), blastoise(['Shell Smash', 'Aqua Jet', 'Water Pulse', 'Dark Pulse']), { pHp: 0.15 });
  assert(s.list === '105 109 109 109', 'Aqua Jet first: all three, 105 109 109 109, the Coach ' + s.list);
  s = scores(torkoal(), blastoise(['Shell Smash', 'Water Pulse', 'Aqua Jet', 'Dark Pulse'], 'No Guard'), { pHp: 0.15 });
  assert(s.list === '105 100 109 109', 'No Guard changes nothing: 105 100 109 109, the Coach ' + s.list);
  // Thunder in rain is a sure hit, but the AI rates it at its 70% here, so only Thunderbolt gets the +9
  s = scores([mon('Gyarados', 50), mon('Golem', 56)], blastoise(['Shell Smash', 'Thunderbolt', 'Thunder', 'Water Pulse']), { pHp: 0.25, weather: 'Rain' });
  assert(s.of('Thunderbolt').score === 109 && s.of('Thunder').score < 109, 'rain: Thunderbolt 109, Thunder 100 or 102 (the game: 109, 102), the Coach ' + s.list);
}));
