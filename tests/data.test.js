const { D, E, test, assert, sid } = require('./lib');
test('data: species, moves, bosses and caps are present', () => {
  assert(D.species.length > 1300, 'species');
  assert(D.moves.length > 800, 'moves');
  assert(D.bosses.length === 153, 'Hardcore boss fights: ' + D.bosses.length);
  assert(D.caps.hardcore.slice(0, 4).join() === '16,23,28,36', 'first Hardcore caps');
  for (const b of D.bosses) for (const m of b.party) { assert(E.sp(m.s), `${b.n}: unknown species ${m.s}`); for (const id of m.mv) assert(E.mv(id), `${b.n}: unknown move ${id}`); }
});
test('data: Radical Red evolution levels come from the ROM', () => {
  const lv = n => D.evo[sid(n)][0][3];
  assert(lv('Rattata') === 'Level 16' && lv('Poochyena') === 'Level 16' && lv('Ivysaur') === 'Level 36', 'evolution levels');
  assert(D.mega[sid('Ampharos')][0][1] === sid('Ampharos-Mega'), 'Ampharosite gives Mega Ampharos');
});
test('data: encounters have separate day and night tables', () => {
  const r1 = D.areas.find(a => a.n === 'Route 1');
  const land = r1.parts[0].k.land;
  const names = t => land[t].map(r => E.sp(r[0]).n);
  assert(names('night').includes('Hoothoot') && !names('day').includes('Hoothoot'), 'Hoothoot only at night');
  assert(D.areas.length >= 70, 'areas');
});
test('data: move tutors and route trainers', () => {
  const tutorMoves = new Set(Object.values(D.learn).flatMap(L => L.u || []));
  assert(tutorMoves.size >= 120, 'tutor moves ' + tutorMoves.size);
  assert(Object.keys(D.trainers).length > 300, 'route trainers');
});
test('data: trainers you cannot walk past (tools/route_trainers.py)', () => {
  const W = require('../data/route_trainers.json');
  const anne = D.trainers['4'];
  assert(anne && anne.n === 'Anne' && anne.way === 1, 'Lass Anne blocks Viridian Forest');
  assert(W['4'].some(r => r.map === '1.0' && r.between.length), 'her line of sight cuts the forest in two');
  const forest = Object.values(D.trainers).filter(t => (t.a || []).includes('Viridian Forest'));
  assert(forest.length > 1 && forest.some(t => !t.way), 'other trainers in the forest can be walked around');
  for (const [tid, t] of Object.entries(D.trainers)) if (t.way) assert(W[tid], tid + ' flagged without the analysis');
});
test('data: 27 starters with tiers', () => {
  const T = require('../app/starters.json');
  assert(T.starters.length === 27, 'starters');
  assert(T.starters.every(s => 'SABCD'.includes(s.tier)), 'tiers');
  // the first fights are also played out whole, the starter alone against their team
  assert(T.starters.every(s => s.first != null && s.fights.filter(f => f[5] != null).length >= 4), 'first fights played out');
  const brock = s => s.fights.find(f => f[0] === 'Brock' && f[1] === 16);
  assert(T.starters.every(s => brock(s)[5] < 0.5), 'no starter beats Hardcore Brock alone');
});
test('data: gifts, items and TM locations from the map scripts', () => {
  const r4 = D.finds['Route 4'];
  assert(r4 && r4.i.some(([id]) => D.items[id].n === 'TM05'), 'TM05 on Route 4');
  assert(r4.g.some(([k, s]) => k === 'g' && E.sp(s).g === 'Magikarp'), 'Magikarp gift on Route 4');
  assert(D.finds['Viridian Forest'].g.some(([k, s]) => k === 's' && E.sp(s).g === 'Virizion'), 'static Virizion');
  assert(Object.keys(D.tmWhere).length >= 100, 'TM locations ' + Object.keys(D.tmWhere).length);
});
test('data: the care package cheat (SO2Toxic) by checkpoint, Hardcore lists', () => {
  const name = id => D.items[id] && D.items[id].n;
  const at = (area, after) => D.care.find(p => p.area === area && (after ? p.after === after : !p.after));
  assert(D.care.length === 17, 'seventeen packages (Fuchsia City hands over part on arrival, the rest after Brendan): ' + D.care.length);
  // checkpoints past a fight: the Rocket at the end of Nugget Bridge, the one behind the burgled house, Archer before
  // Mt. Moon's exit, Herman on Route 10's south end, Brendan in Fuchsia City; Pewter's aide waits past the gym guide
  const tr = (area, id) => D.care.find(p => p.area === area && p.tr === id);
  assert(tr('Route 24', 356) && tr('Route 24', 356).items.some(([id]) => name(id) === 'Wacan Berry'), 'Wacan Berry after the Nugget Bridge Rocket');
  assert(tr('Cerulean City', 355) && tr('Route 4', 46) && tr('Route 10', 163) && tr('Fuchsia City', 57), 'checkpoints behind a fight');
  assert(at('Pewter City', 'Boulder Badge'), "Pewter City's package after the Boulder Badge");
  assert(at('Route 2') && at('Route 2').items.some(([id]) => name(id) === 'Mystic Water'), 'the DexNav aide on Route 2 hands over the type items');
  assert(at('Cinnabar Island', 'Volcano Badge').items.some(([id]) => name(id) === 'Life Orb'), 'Life Orb after Blaine');
  assert(at('Pallet Town', 'Champion').items.some(([id]) => name(id) === 'Choice Band'), 'the Choice items only after the Champion');
  assert(tr('Fuchsia City', 57).items.some(([id]) => name(id) === 'Leftovers'), 'Leftovers in Fuchsia City, after Brendan');
  assert(D.care.some(p => p.area === 'Fuchsia City' && p.tr == null && p.items.some(([id]) => name(id) === 'Liechi Berry')), 'the berries when you arrive');
  const all = D.care.flatMap(p => p.items.map(([id]) => name(id)));
  for (const n of ['WeaknessPol.', 'Weakness Policy', 'Heat Rock', 'Throat Spray', 'Air Balloon', 'Protein']) assert(!all.includes(n), 'Hardcore leaves out ' + n);
});

test('data: Normal Mode with Minimal Grinding (its boss records, its own caps and care package)', () => {
  // every boss fight has its Normal Mode team and its place in the milestones
  assert(D.bosses.every(b => Array.isArray(b.np) && b.np.length && b.mi >= 0 && b.mi <= 16), 'normal teams and milestone index');
  assert(D.caps.normal.slice(0, 4).join() === '15,22,27,34', 'normal caps ' + D.caps.normal.slice(0, 4));
  // outside Hardcore the game takes the Normal boss records first (0x1126340): Falkner has a Flittle there
  const falkner = D.bosses.find(b => b.n === 'Falkner');
  assert(falkner.np.map(m => E.sp(m.s).g).join() === 'Rufflet,Wattrel,Flittle', 'Normal Falkner: ' + falkner.np.map(m => E.sp(m.s).n));
  const brock = D.bosses.find(b => b.n === 'Brock');
  assert(brock.party.length === 6 && brock.np.length === 4, 'Hardcore Brock has 6, Normal Brock 4');
  assert(brock.np.map(m => E.sp(m.s).g).join() === 'Geodude,Varoom,Onix,Archen', 'Normal Brock: ' + brock.np.map(m => E.sp(m.s).n));
  assert(brock.np.every(m => !m.ev && m.nat != null), 'Minimal Grinding: no EVs; records carry natures');
  assert(D.bosses.every(b => b.np.every(m => !m.iv || (m.iv.length === 6 && m.iv.every(v => v >= 0 && v <= 31)))), 'IVs in range');
  // the rival's team follows your starter in Normal Mode too (Squirtle, Bulbasaur, Charmander lines)
  const rivals = D.bosses.filter(b => b.cat === 'rival' && b.mi === 0).slice(0, 3);
  assert(rivals.map(b => b.nv).join() === 'Squirtle,Bulbasaur,Charmander', 'rival lines ' + rivals.map(b => b.nv));
  // the care package: Normal with Minimal Grinding adds weather rocks and terrain seeds, never EV items
  const name = id => D.items[id] && D.items[id].n;
  const fuchsia = D.care.filter(p => p.area === 'Fuchsia City');
  assert(fuchsia.some(p => p.n.some(([id]) => name(id) === 'Damp Rock')) && !fuchsia.some(p => p.items.some(([id]) => name(id) === 'Damp Rock')), 'Damp Rock in Normal only');
  assert(D.care.every(p => p.n.length >= p.items.length), 'Normal lists hold Hardcore\'s');
  const N = require('../app/starters-normal.json');
  assert(N.starters.length === 27 && N.mode === 'normal' && N.starters.every(s => 'SABCD'.includes(s.tier)), 'Normal tier list');
});
test('data: trials, side quests and boss rules from the ROM scripts', () => {
  if (!D.side) return;
  const t = D.side.trials;
  assert(t.length === 4, 'four trials (PokéVial, Move Relearner, Day Care Eevee, Metronome bet)');
  const vial = t.find(x => x.tr === 7);
  assert(vial.kind === 'puzzle' && vial.pick === 3 && vial.rentals.length === 6 && vial.opp.length === 6, 'Viridian: pick 3 of 6 against six Shedinja');
  assert(vial.sol.length && vial.sol[0].odds === 1, 'a line that wins against anything the Shedinja do');
  // Cerulean: the game's hint (lead Buneary, with Fletchling); after Phanpy faints you send in Fletchling, not Buneary.
  // Its trainer runs the smart AI like every trainer (the table's AI flags 1 don't apply), and this line beats every pick
  const relearner = t.find(x => x.tr === 6);
  assert(relearner.sol.length && relearner.sol[0].lineup[0] === 'Buneary' && relearner.sol[0].lineup.includes('Fletchling') && relearner.sol[0].odds >= 0.9,
    'Cerulean: a line led by Buneary, with Fletchling, that wins 90%+ with real dice');
  assert(relearner.sol[0].sure === true && vial.sol[0].sure === true, 'both lines win whatever the AI picks');
  assert(relearner.sol[0].turns.some(x => /send in Fletchling/.test(x.you)), 'and it says who to send in after a faint');
  assert(t.find(x => x.tr === 5).prize.mons[0].s === 133, 'the Day Care man gives an Eevee');
  const ids = new Set(D.side.extras.map(e => e.id));
  for (const id of ['inf-repel', 'time-changer', 'pc-services', 'codes', 'egg-seller', 'hp-ivs', 'ability-swap']) assert(ids.has(id), 'extra ' + id);
  assert(D.side.rematches.some(r => r.tr === 48 && r.needs.includes('Mega Ring') && r.gives.some(g => /Finizen/.test(g))), "Misty's Mega Ring rematch gives a Finizen");
  assert(D.rules && D.rules[74] && D.rules[74].noTypes.includes('Fairy'), "Hardcore Clair's no-Fairy rule");
});
test('data: the world walk reaches the post-game: the Sevii Islands, the Pokémon Tower top floor, Gian; and the follower quests', () => {
  if (!D.world || !D.world.hardcore) return;
  const maps = require('../data/maps.json');
  for (const mode of ['hardcore', 'normal']) {
    const w = D.world[mode], walk = require(`../data/world_${mode}.json`);
    // every fight of the run is reached but two no map script starts (Sheila, Ariana's first fight)
    const missed = walk.neverReached.flat().sort((a, b) => a - b);
    assert(missed.join() === '54,269', `${mode}: fights never reached ${missed}`);
    const met = new Set(w.taken);
    // the post-game Pokemon Tower floor behind the patrolling Gengar, with Runan, Samantha, Symes and Morty
    assert(w.maps['1.126'] && [124, 82, 113, 28].every(id => met.has(id)), `${mode}: the tower's top floor and its four trainers`);
    // the Sevii Islands open after the Champion (the ferry is C code: special 0x17B)
    for (const isl of ['One Island', 'Two Island', 'Three Island']) {
      const m = maps.find(x => x.name === isl);
      assert(m && w.maps[m.group + '.' + m.num], `${mode}: ${isl} is reached`);
    }
    // Gian's battle in Saffron needs a Swampert walking behind you (flag 0x1055, var 0x5130) and the Z-Power Ring
    assert(met.has(35), `${mode}: Gian is met`);
  }
  const ids = new Set(D.side.extras.map(e => e.id));
  for (const id of ['follower', 'lucario-fan', 'yamper-fan', 'sharpedo-stone', 'mudkip-fan']) assert(ids.has(id), 'follower quest ' + id);
  assert(D.side.rematches.some(r => r.tr === 35 && r.needs.includes('Z-Power Ring') && r.gives.some(g => /Cosmog/.test(g))), "Gian's Z-Power Ring battle gives a Cosmog");
});
test("data: people a map's load script moves: Cerulean's policeman blocks the burgled house until Bill's S.S. Ticket, a Rocket guards Silph Co. until Mr. Fuji", () => {
  if (!D.world || !D.world.hardcore) return;
  for (const mode of ['hardcore', 'normal']) {
    const w = D.world[mode];
    // Cerulean's on-transition script (0x8166477) moves the policeman to the house's door while flag 0x234 (the S.S. Ticket) is clear
    assert(w.seen[355] === 356, `${mode}: the Dig Grunt is first reached after the Nugget Bridge Rocket (Bill is past him), not on arrival: ${w.seen[355]}`);
    assert(w.maps['7.1'] === 356, `${mode}: the burgled house opens with Bill: ${w.maps['7.1']}`);
    // Saffron's (0x8167365) puts a Rocket at Silph Co.'s door while flag 0x23C (Mr. Fuji rescued) is clear
    assert(w.maps['1.47'] === 371, `${mode}: Silph Co. after the Pokémon Tower's last Rocket: ${w.maps['1.47']}`);
  }
});
test('data: evolutions you make happen: stones and items (Radical Red turns every trade into an item), and the branches', () => {
  const id = n => D.species.find(s => s.n === n).i, nm = sid => E.sp(sid).n;
  const ways = n => E.evoWays(id(n)).map(w => `${nm(w.to)}:${w.how}`);
  assert(ways('Clamperl').join() === 'Huntail:Use a Water Stone,Gorebyss:Use a Sun Stone', 'Clamperl: ' + ways('Clamperl'));
  assert(ways('Haunter').join() === 'Gengar:Use a Link Cable', 'Haunter: the Link Cable, not a trade: ' + ways('Haunter'));
  assert(E.evoWays(id('Kirlia')).some(w => w.auto && w.lv === 30 && nm(w.to) === 'Gardevoir') && ways('Kirlia').includes('Gallade:Use a Dawn Stone'), 'Kirlia: Lv 30 or a Dawn Stone');
  assert(ways('Eevee').length === 8 && ways('Eevee').includes('Glaceon:Use an Ice Stone') && ways('Eevee').includes('Sylveon:Level up knowing a Fairy-type move'), 'Eevee: eight ways');
  assert(E.evoWays(id('Pancham'))[0].lv === 32 && E.evoWays(id('Pancham'))[0].how === 'Level 32 with a Dark-type Pokémon in the party', 'Pancham: Lv 32 with a Dark type in the party: ' + JSON.stringify(E.evoWays(id('Pancham'))[0]));
  const trades = Object.keys(D.evo).flatMap(k => E.evoWays(+k).filter(w => /^Trade/.test(w.how)).map(w => nm(+k) + '→' + nm(w.to)));
  assert(!trades.length, 'evolutions that would still need a trade: ' + trades);
  // where the stones are: Celadon's department store sells them all
  for (const st of ['Fire Stone', 'Water Stone', 'Thunder Stone', 'Leaf Stone', 'Sun Stone', 'Moon Stone', 'Dusk Stone', 'Dawn Stone', 'Shiny Stone', 'Ice Stone']) {
    const iid = +Object.keys(D.items).find(k => E.itemName(+k) === st);
    assert(iid && (D.itemWhere[iid] || []).length, `${st}: somewhere to get it`);
  }
});
