const { D, test, assert } = require('./lib');
const F = require('../app/flow.js')(D);
const name = s => (s.kind === 'fight' ? D.bosses[s.g.first].n : s.kind === 'areas' ? s.areas.join('+') : s.kind);

test('flow: every boss fight is on the path once, in the boss table order (unless the maps say it opens later)', () => {
  const fights = F.steps.filter(s => s.kind === 'fight');
  const seen = fights.flatMap(s => s.g.members);
  const all = D.bosses.filter(b => !b.route).map(b => b.i);
  assert(seen.slice().sort((a, b) => a - b).join() === all.join(), 'each fight once');
  assert(fights.length === F.groups.length, 'one step per fight');
  // in the table's order, except fights moved to right after the milestone that opens them, and those the order the
  // game is played in moves (v83)
  const kept = fights.filter(s => s.g.after == null && !s.moved).flatMap(s => s.g.members);
  assert(kept.join() === kept.slice().sort((a, b) => a - b).join(), 'the rest keep the table order');
  // (v83) that order: Jeff before Misty; Route 9, Rock Tunnel, Route 10 and Route 8's trainers before Lt. Surge; the
  // Rocket Hideout's second Grunt before its first
  const at = t => F.steps.findIndex(s => s.kind === 'fight' && s.g.members.some(i => D.bosses[i].id === t));
  for (const [t, before] of [[146, 415], [154, 416], [155, 416], [474, 416], [163, 416], [171, 416], [367, 366]])
    if (at(t) >= 0 && at(before) >= 0) assert(at(t) < at(before), `trainer ${t} before ${before}, as the game is played`);
  for (const s of fights.filter(x => x.g.after != null)) {
    const gate = F.steps.findIndex(x => x.kind === 'fight' && x.g.first === s.g.after);
    assert(gate >= 0 && gate < s.k, `${D.bosses[s.g.first].n} comes after the fight that opens it`);
  }
});
test("flow: Radical Red's gate on Routes 12 and 16 (Erika's and Sabrina's badges) moves their trainers after Sabrina", () => {
  if (!D.world || !D.world.hardcore) return;
  const fight = (n, id) => F.steps.findIndex(s => s.kind === 'fight' && s.g.members.some(i => D.bosses[i].id === id));
  const sabrina = F.steps.findIndex(s => s.kind === 'fight' && D.bosses[s.g.first].n === 'Sabrina');
  for (const id of [199, 250, 285, 477, 300, 206, 307]) assert(fight('', id) > sabrina, `trainer ${id} after Sabrina`);
  const giovanni = F.steps.findIndex(s => s.kind === 'fight' && D.bosses[s.g.first].id === 348);
  assert(giovanni > 0 && F.steps[giovanni].g.after == null, 'the Rocket Hideout stays where it is');
});
test('flow: versions of one fight are grouped, separate grunts are not', () => {
  const g = i => F.groupOf(i).members.length;
  const at = (n, cap, nth) => D.bosses.filter(b => !b.route && b.n === n && b.cap === cap)[nth || 0].i;
  assert(g(at('Terry', 16)) === 3, "the rival's three teams are one fight");
  assert(g(at('Pryce', 73)) === 3 && g(at('Bugsy', 28)) === 2, 'leader versions grouped');
  assert(g(at('Grunt', 47, 1)) === 1 && g(at('Grunt', 47, 2)) === 1, 'two Rocket Hideout grunts are two fights');
  assert(F.variantsOf(at('Terry', 16, 1)).length === 3, 'variantsOf');
});
test('flow: areas with wild Pokemon are placed once, in story order around the fights', () => {
  const placed = F.steps.filter(s => s.kind === 'areas').flatMap(s => s.areas);
  assert(new Set(placed).size === placed.length, 'each area once');
  for (const a of D.areas) assert(placed.includes(a.n), 'missing ' + a.n);
  const pos = n => F.steps.findIndex(s => s.kind === 'areas' && s.areas.includes(n));
  const fight = (n, cap) => F.steps.findIndex(s => s.kind === 'fight' && D.bosses[s.g.first].n === n && D.bosses[s.g.first].cap === cap);
  assert(pos('Route 1') < fight('Terry', 16) && pos('Viridian Forest') < fight('Sammy', 16), 'early game');
  assert(fight('Brock', 16) < pos('Route 3') && pos('Route 3') < fight('Sally', 23), 'Route 3 after Brock');
  assert(pos('Route 4') < fight('Miguel', 23) && pos('Route 4') === pos('Mt. Moon'), "Route 4's west end before Mt. Moon");
  assert(fight('Grunt', 28) < pos('Route 24') && pos('Route 24') < fight('Bugsy', 28) && fight('Misty', 28) > pos('Route 25'), "Route 24's grass past Nugget Bridge, before Bugsy and Misty");
  assert(pos('Pokémon Tower') < fight('Ruth', 56) && fight('Giovanni', 47) < pos('Pokémon Tower'), 'Pokémon Tower after the Hideout');
  assert(pos('Victory Road') < fight('Lorelei', 85), 'Victory Road before the Elite Four');
  // wild levels rise along the path for the main story's grass and caves
  const lv = n => { const a = D.areas.find(x => x.n === n); let hi = 0; for (const p of a.parts) for (const t of Object.values(p.k.land || {})) for (const r of t) hi = Math.max(hi, r[2]); return hi; };
  assert(lv('Route 1') < lv('Route 3') && lv('Route 3') < lv('Route 9') && lv('Route 9') < lv('Safari Zone') && lv('Safari Zone') < lv('Victory Road'), 'levels rise');
  assert(F.waterOnly('Pallet Town') && !F.waterOnly('Route 1'), 'water-only areas');
  assert(F.needOf('Cerulean City').startsWith('Only fishing or surfing here'), 'need note');
});
test('flow: chapters end with the fights that raise the level cap', () => {
  const main = F.chapters.filter(c => !c.post);
  assert(main.length === 17, 'one chapter per cap up to the Elite Four: ' + main.length);
  assert(main[0].cap === 16 && D.bosses[main[0].end.first].n === 'Brock', 'chapter 1 ends with Brock');
  assert(main[16].cap === 85 && !main[16].end, 'last chapter: Victory Road to the Champion');
  assert(F.chapterTitle(main[2]) === 'Misty · Cascade Badge', F.chapterTitle(main[2]));
  assert(F.steps[F.chapters[0].steps[0]].kind === 'start', 'starts with the run');
});
test('flow: progress finds the step to do now', () => {
  let p = F.progress({ beaten: [], enc: {} });
  assert(F.steps[p.current].kind === 'start', 'fresh run: start');
  p = F.progress({ started: 1, beaten: [], enc: {} });
  assert(F.steps[p.current].kind === 'starter', 'then the starter');
  p = F.progress({ started: 1, starter: 1, beaten: [], enc: {} });
  assert(name(F.steps[p.current]) === 'Route 1+Viridian City+Pallet Town+Route 21+Route 22+Route 2+Viridian Forest', 'then the first areas (Route 21\'s grass, Route 2 and Viridian Forest are open before the rival): ' + name(F.steps[p.current]));
  p = F.progress({ started: 1, starter: 1, beaten: [], enc: { 'Route 1': { r: 'caught' }, 'Viridian City': { r: 'failed' }, 'Pallet Town': { r: 'skipped' }, 'Route 21': { r: 'skipped' }, 'Route 22': { r: 'skipped' }, 'Route 2': { r: 'skipped' }, 'Viridian Forest': { r: 'skipped' } } });
  assert(name(F.steps[p.current]) === 'Terry', 'areas done: the rival');
  p = F.progress({ started: 1, starter: 1, beaten: [], enc: {}, passed: ['areas@0'] });
  assert(name(F.steps[p.current]) === 'Terry', 'moving on leaves areas open');
  assert(F.stillOpen({ enc: {} }, p.current).join() === 'Route 1,Viridian City,Pallet Town,Route 21,Route 22,Route 2,Viridian Forest', 'still open');
  const brock = D.bosses.find(b => b.n === 'Brock').i;
  p = F.progress({ started: 1, starter: 1, beaten: [brock], enc: {} });
  assert(name(F.steps[p.current]) === 'Route 3', 'after Brock: Route 3, earlier steps passed');
  const brockStep = F.steps.find(s => s.kind === 'fight' && s.g.members.includes(brock)).k;
  assert(p.steps.slice(0, brockStep).every(s => s.done || s.passed), 'every step before Brock is done or passed');
  assert(p.steps.slice(2, brockStep).every(s => s.passed), 'unlogged steps you went past count as passed');
  const sally = D.bosses.find(b => b.n === 'Sally').i;
  p = F.progress({ started: 1, starter: 1, beaten: [brock], skipped: [sally], passed: ['areas@' + sally], enc: {} });
  assert(name(F.steps[p.current]) === 'Route 4+Mt. Moon', 'skipping a fight moves on: ' + name(F.steps[p.current]));
  // the Champion: celebrate, and the post-game only when chosen
  const beatenAll = D.bosses.filter(b => !b.route && b.i <= F.champ.members[2]).map(b => b.i);
  p = F.progress({ started: 1, starter: 1, beaten: beatenAll, enc: {} });
  assert(F.steps[p.current].kind === 'champion', 'champion step');
  p = F.progress({ started: 1, starter: 1, beaten: beatenAll, enc: {}, postgame: true });
  assert(F.steps[p.current].post, 'post-game after choosing it');
});
test('flow: the rival team follows your starter', () => {
  const g = F.groupOf(D.bosses.find(b => b.n === 'Terry').i);
  const pick = line => D.bosses[F.chosenFight(g, {}, line)].v;
  assert(pick('Squirtle') === 'Squirtle' && pick('Bulbasaur') === 'Bulbasaur' && pick('Charmander') === 'Charmander', 'rival line');
  assert(F.chosenFight(g, { variants: { [g.first]: g.members[1] } }, 'Squirtle') === g.members[1], 'your pick wins');
});
test('flow: every area comes before the fights held there (fight places from the ROM scripts)', () => {
  const located = D.bosses.filter(b => b.loc && b.loc.length).length;
  assert(located >= 150, 'boss fights with a place: ' + located);
  const pos = n => F.steps.findIndex(s => s.kind === 'areas' && s.areas.includes(n));
  // Route 24's grass is north of Nugget Bridge: the bridge trainers come first
  const past = { 'Route 24': ['Cale', 'Ali', 'Timmy', 'Reli', 'Ethan', 'Grunt'] };
  for (const s of F.steps) if (s.kind === 'fight') for (const i of s.g.members) for (const a of D.bosses[i].loc || []) {
    const p = pos(a);
    if ((past[a] || []).includes(D.bosses[i].n)) { assert(p > s.k, `${a} after ${D.bosses[i].n}`); continue; }
    assert(p < 0 || p < s.k, `${a} is placed after ${D.bosses[i].n} (#${i}), who is fought there`);
  }
});
test('flow: water-only areas follow where Radical Red hands out the rods', () => {
  assert(D.rods['Old Rod'][0] === 'Viridian City' && D.rods['Good Rod'][0] === 'Vermilion City' && D.rods['Super Rod'][0] === 'Fuchsia City', 'rods from the ROM');
  const first = F.steps.find(s => s.kind === 'areas');
  assert(first.areas.includes('Pallet Town') && first.areas.includes('Viridian City'), 'Pallet Town fishing with the Old Rod from the start');
  assert(F.needOf('Pallet Town').includes('Old Rod: Viridian City'), F.needOf('Pallet Town'));
});

test('flow: Normal Mode chapters follow its level caps', () => {
  const createFlow = require('../app/flow.js');
  const F = createFlow(Object.assign({}, D, { bosses: D.bosses.map(b => Object.assign({}, b, { cap: D.caps.normal[b.mi] })) }), 'normal');
  assert(F.chapters[0].cap === 15 && F.chapters[1].cap === 22, 'normal chapter caps: ' + F.chapters.slice(0, 3).map(c => c.cap));
});
test('flow: the world data opens Route 5 early, behind the optional fight with the Dig Grunt in Cerulean (before Misty)', () => {
  if (!D.world || !D.world.hardcore) return;
  const FH = require('../app/flow.js')(D, 'hardcore');
  const misty = FH.steps.findIndex(s => s.kind === 'fight' && D.bosses[s.g.first].n === 'Misty' && D.bosses[s.g.first].cap === 28);
  const bugsy = FH.steps.findIndex(s => s.kind === 'fight' && D.bosses[s.g.first].n === 'Bugsy');
  const grunt = D.bosses.find(b => b.id === 356);
  const run = { beaten: [grunt.i], enc: {} };
  const early = FH.openEarly(run, bugsy);
  const r5 = early.find(x => x.area === 'Route 5');
  assert(r5 && r5.via === 355, 'Route 5 opens once you beat the Dig Grunt (#355)');
  assert(bugsy < misty, 'and that is before Misty');
  const done = FH.openEarly({ beaten: [grunt.i, D.bosses.find(b => b.id === 355).i], enc: {} }, bugsy).find(x => x.area === 'Route 5');
  assert(done && done.via == null, 'with the Dig Grunt beaten it is simply open');
});
test('flow: what you can get before Bugsy (Normal Mode): wild Pokémon on the way, the Dig Grunt\'s Route 5 Eevee, eggs, stones; not scripted gifts the world walk never reaches', () => {
  if (!D.world || !D.world.normal) return;
  const createFlow = require('../app/flow.js');
  const FN = createFlow(Object.assign({}, D, { bosses: D.bosses.map(b => Object.assign({}, b, { cap: D.caps.normal[b.mi] })) }), 'normal');
  const k = FN.steps.findIndex(s => s.kind === 'fight' && D.bosses[s.g.first].n === 'Bugsy');
  const S = FN.sourcesBefore(k, { beaten: [], enc: {} });
  const id = n => D.species.find(s => s.n === n).i;
  const at = n => S.species.get(id(n)) || [];
  assert(at('Natu').some(x => x.area === 'Viridian Forest' && x.how === 'land' && x.pct === 10), 'Natu, 10% in Viridian Forest');
  assert(at('Eevee').some(x => x.how === 'gift' && x.area === 'Route 5' && x.via === 355), 'the Day Care Eevee, once the Dig Grunt is beaten');
  assert(at('Mudkip').some(x => x.how === 'egg'), 'the Mudkip egg');
  assert(at('Magikarp').some(x => x.how === 'Old Rod'), 'fishing with the Old Rod (Viridian City)');
  assert(![...S.species.values()].flat().some(x => x.how === 'water'), 'no surfing before the Soul Badge');
  assert(!at('Dragapult').length && !at('Cobalion').length && !at('Lapras').length, 'no gift or one-time encounter the world walk does not reach by then');
  assert([93, 96, 97].every(i => S.items.has(i)) && !S.items.has(102), 'Sun, Thunder and Water Stones lie on Routes 3 and 4; the Ice Stone is only sold in Celadon');
  const used = FN.sourcesBefore(k, { beaten: [], enc: { 'Viridian Forest': { r: 'caught', s: id('Caterpie') } } });
  assert(!(used.species.get(id('Natu')) || []).length, 'an area you have had your encounter in drops out (Natu lives only there)');
});
test('advice: a catch is scored at the fight\'s cap, evolved as far as it gets (a stone counts when you can have one), each regular ability played', () => {
  const { E, ADV } = require('./lib');
  const bugsy = D.bosses.findIndex(b => b.n === 'Bugsy' && b.id === 47);
  const id = n => D.species.find(s => s.n === n).i;
  const natu = ADV.prepValue(id('Natu'), bugsy, { items: new Set() });
  assert(E.sp(natu.as).n === 'Xatu', 'Natu is a Xatu by Lv ' + D.bosses[bugsy].cap);
  assert(natu.per.length === E.bossTeam(bugsy, D.bosses[bugsy].cap).length, 'one matchup per boss Pokémon');
  const plain = ADV.prepValue(id('Eevee'), bugsy, { items: new Set() });
  const stone = ADV.prepValue(id('Eevee'), bugsy, { items: new Set([97]) });
  assert(plain.as === id('Eevee') && !plain.item, 'no stone in reach: it stays an Eevee');
  assert(E.sp(stone.as).n === 'Vaporeon' && stone.item === 97 && stone.score > plain.score, `a Water Stone in reach: Vaporeon (${stone.score.toFixed(1)} vs ${plain.score.toFixed(1)})`);
  const two = ADV.prepValue(id('Wattrel'), bugsy, {});
  assert(two.abilities.length === 2, 'both of Kilowattrel\'s abilities are played: ' + two.abilities.map(a => a.ab));
});

// ---- the run's own order: what you can do before the next badge, and the Coach's pick ----
const createFlow = require('../app/flow.js');
/** A run standing at Bugsy: everything before him won or walked past. */
function atBugsy(F0) {
  const bugsy = F0.steps.find(s => s.kind === 'fight' && D.bosses[s.g.first].n === 'Bugsy');
  const beaten = [];
  for (const s of F0.steps) { if (s.k >= bugsy.k) break; if (s.kind === 'fight') beaten.push(...s.g.members); }
  return { bugsy, run: { beaten, passed: F0.steps.filter(s => s.kind === 'areas' && s.k < bugsy.k).map(s => s.id), enc: {}, started: 1, starter: 1 } };
}
const stepOf = (F, t) => F.steps.findIndex(s => s.kind === 'fight' && s.g.members.some(i => D.bosses[i].id === t));
const msStep = (F, name) => F.steps.findIndex(s => s.kind === 'fight' && s.g.ms && !s.post && D.bosses[s.g.first].n === name);
const areaStep = (F, n) => F.steps.findIndex(s => s.kind === 'areas' && s.areas.includes(n));
test('flow: at Bugsy the Coach suggests the south first: the Dig Grunt, Routes 5 and 6, Jeff, then Vermilion and Route 11, all before Misty (both modes)', () => {
  if (!D.world || !D.world.hardcore || !D.world.normal) return;
  for (const mode of ['hardcore', 'normal']) {
    const F0 = createFlow(D, mode, []);
    const { bugsy, run } = atBugsy(F0);
    const sug = F0.suggest(run);
    assert(sug && sug.at === bugsy, `${mode}: a suggestion before Bugsy`);
    assert(sug.gifts.some(r => r.k === 'mon' && r.w[0] === 133), `${mode}: the Day Care Eevee is on the way`);
    const F = createFlow(D, mode, F0.withSuggestion([], sug));
    const grunt = stepOf(F, 355), jeff = stepOf(F, 146), b = F.steps.findIndex(s => s.kind === 'fight' && s.g.first === bugsy.g.first), misty = msStep(F, 'Misty');
    const order = [grunt, areaStep(F, 'Route 5'), areaStep(F, 'Route 6'), jeff, areaStep(F, 'Vermilion City'), areaStep(F, 'Route 11'), b, misty];
    assert(order.every((k, i) => k >= 0 && (i === 0 || k >= order[i - 1])) && grunt < jeff && jeff < b, `${mode}: in order, ${order.join(' ≤ ')}`);
    assert(F.steps[grunt].ch === F.steps[misty].ch && F.steps[jeff].ch === F.steps[misty].ch, `${mode}: fought in Misty's chapter, at her cap`);
    const P = F.progress(run);
    assert(P.current === grunt, `${mode}: next, the Dig Grunt`);
    assert(!F.suggest(run), `${mode}: nothing more to bring forward`);
  }
});
test('flow: putting Bugsy off moves only him, to just before the badge after Misty; what you did before him stays where it was', () => {
  if (!D.world || !D.world.hardcore) return;
  for (const mode of ['hardcore', 'normal']) {
    const F0 = createFlow(D, mode, []);
    const { bugsy, run } = atBugsy(F0);
    const route = F0.withSuggestion([], F0.suggest(run));
    const F1 = createFlow(D, mode, route);
    const later = F1.postpone(route, F1.groupOf(bugsy.g.first));
    const F = createFlow(D, mode, later);
    const b = F.steps.findIndex(s => s.kind === 'fight' && s.g.first === bugsy.g.first), misty = msStep(F, 'Misty');
    const next = F.steps.find(s => s.kind === 'fight' && s.g.ms && s.k > misty);
    assert(b > misty && b < next.k && F.steps[b].ch === next.ch, `${mode}: Bugsy now comes just before ${D.bosses[next.g.first].n}`);
    for (const n of ['Route 24', 'Route 25', 'Route 5', 'Vermilion City', 'Route 11']) assert(areaStep(F, n) >= 0 && areaStep(F, n) < misty, `${mode}: ${n} stays before Misty`);
    assert(stepOf(F, 355) < misty && stepOf(F, 146) < misty, `${mode}: so do the Dig Grunt and Jeff`);
    // and you're at the next thing on your way: the Dig Grunt
    assert(F.progress(run).current === stepOf(F, 355), `${mode}: next, the Dig Grunt`);
  }
});
test('flow: an optional fight won out of order: Misty is still ahead of you, and your path puts the fight where you won it', () => {
  if (!D.world || !D.world.hardcore) return;
  const F0 = createFlow(D, 'hardcore', []);
  const { bugsy, run } = atBugsy(F0);
  const grunt = F0.groupOfTrainer(355);
  const route = F0.wonEarly([], run, grunt);
  run.beaten = run.beaten.concat(grunt.members);
  const P0 = F0.progress(run);
  assert(P0.current === bugsy.k, 'in the story order you are still at Bugsy: Misty and everything before her is not behind you');
  assert(route && route.length === 1 && route[0].at === bugsy.g.first, 'the Dig Grunt goes before Bugsy');
  const F = createFlow(D, 'hardcore', route);
  const P = F.progress(run);
  assert(stepOf(F, 355) < P.current && P.steps[stepOf(F, 355)].done, 'won, and behind you');
  assert(P.steps[P.current].step.kind === 'fight' && P.steps[P.current].step.g.first === bugsy.g.first, 'next, Bugsy');
});
test("flow: a route never moves a milestone, never crosses the Champion, and a loop is ignored", () => {
  const F0 = createFlow(D, 'hardcore', []);
  const misty = F0.steps[msStep(F0, 'Misty')].g, bugsy = F0.steps.find(s => s.kind === 'fight' && D.bosses[s.g.first].n === 'Bugsy').g;
  const post = F0.steps.find(s => s.kind === 'fight' && s.post && !s.g.ms);
  const jeff = F0.groupOfTrainer(146);
  // (v83) the route always holds the order the game is played in (F0.route); a move that isn't allowed leaves it as it is
  const same = r => JSON.stringify(r) === JSON.stringify(F0.route);
  assert(same(createFlow(D, 'hardcore', [{ f: misty.first, at: bugsy.first }]).route), 'a badge stays where the story has it');
  if (post) assert(same(createFlow(D, 'hardcore', [{ f: post.g.first, at: bugsy.first }]).route), 'a post-game fight stays after the Champion');
  const loop = createFlow(D, 'hardcore', [{ f: jeff.first, at: bugsy.first }, { f: bugsy.first, at: jeff.first }]);
  assert(loop.route.filter(m => m.f === jeff.first).map(m => m.at).join() === String(bugsy.first) && !loop.route.some(m => m.f === bugsy.first),
    'the move that would loop is dropped');
  assert(loop.steps.filter(s => s.kind === 'fight').length === F0.steps.filter(s => s.kind === 'fight').length, 'every fight still once');
});
test('advice: the big fights ahead follow the run\'s order (with the Dig Grunt brought before Bugsy, Bugsy and Misty come next)', () => {
  const { ADV } = require('./lib');
  if (!D.world || !D.world.hardcore) return;
  const F0 = createFlow(D, 'hardcore', []);
  const { run } = atBugsy(F0);
  const F = createFlow(D, 'hardcore', F0.withSuggestion([], F0.suggest(run)));
  const gruntBi = F.groupOfTrainer(355).first;
  ADV.setOrder(F.steps.filter(s => s.kind === 'fight').map(s => ({ m: s.g.members, post: !!s.post })));
  try {
    const next = ADV.upcomingMajor(gruntBi, 4).map(i => D.bosses[i].n);   // one per fight, not each of its versions
    assert(next[0] === 'Bugsy' && next[1] === 'Misty', `Bugsy then Misty, not ${next}`);
    assert(new Set(next).size === next.length, 'each fight once: ' + next);
  } finally { ADV.setOrder(null); }
});
test('flow: what each optional fight is needed for (the walk without it): nothing needs Bugsy; the Dig Grunt, Jeff and the S.S. Anne are needed before Lt. Surge', () => {
  for (const mode of ['hardcore', 'normal']) {
    if (!D.world || !D.world[mode] || !D.world[mode].need) return;
    const F = createFlow(D, mode, []);
    const surge = D.bosses.find(b => b.ms === 'Thunder Badge' && !b.route).id;
    const bugsy = D.bosses.find(b => b.n === 'Bugsy' && !b.route).id;
    assert(F.neededFor(bugsy).length === 0, `${mode}: nothing needs Bugsy`);
    for (const t of [355, 146, 126]) assert(F.neededFor(t).includes(surge), `${mode}: #${t} is needed before Lt. Surge`);
    assert(!F.neededFor(355).includes(D.bosses.find(b => b.ms === 'Cascade Badge' && !b.route).id), `${mode}: but not before Misty`);
  }
});

test('flow: TMs come with exact timing (Rock Tomb after Brock, Volt Switch after Lt. Surge, shops once reached)', () => {
  if (!D.world || !D.world.hardcore || !D.world.hardcore.tms) return;
  const FH = createFlow(D, 'hardcore', []);
  const tm = n => D.tms.findIndex(id => (D.moves[id - 1] || {}).f === n);
  const brock = msStep(FH, 'Brock'), surge = msStep(FH, 'Lt. Surge'), bugsy = FH.steps.findIndex(s => s.kind === 'fight' && D.bosses[s.g.first].n === 'Bugsy');
  assert(!FH.tmsBefore(brock, {}).has(tm('Rock Tomb')), 'no Rock Tomb before Brock');
  const after = FH.tmsBefore(brock + 1, {}).get(tm('Rock Tomb'));
  assert(after && after.how === 'gift' && after.via == null, 'Brock hands it over: ' + JSON.stringify(after));
  assert(!FH.tmsBefore(surge, {}).has(tm('Volt Switch')) && FH.tmsBefore(surge + 1, {}).has(tm('Volt Switch')), 'Volt Switch with the Thunder Badge');
  const atBug = FH.tmsBefore(bugsy, {});
  const ap = atBug.get(tm('Aerial Ace'));
  assert(ap && ap.how === 'shop' && ap.area === 'Cerulean City', 'Aerial Ace is sold in Cerulean before Bugsy: ' + JSON.stringify(ap));
  const bb = atBug.get(tm('Brick Break'));
  assert(bb && bb.via != null, 'Brick Break needs an optional fight first: ' + JSON.stringify(bb));
});
