const { E, D, ADV, test, assert, mon, bossSpecs, mid, sid } = require('./lib');
test('engine: type chart and damage', () => {
  assert(E.typeEff('Water', ['Fire']) === 2 && E.typeEff('Electric', ['Ground']) === 0, 'type chart');
  const sq = mon('Squirtle', 16, { nature: 'Modest', moves: ['Water Gun'] });
  const hippo = bossSpecs(414, 16)[0];
  const d = E.damage(sq, hippo, mid('Water Gun'));
  assert(d && d.minPct > 40 && d.maxPct < 80, 'Water Gun vs Hippopotas ' + (d && d.minPct));
});
test('engine: Hardcore bans', () => {
  assert(E.isBanned(mid('Protect'), 'Pikachu'), 'Protect is banned');
  assert(!E.isBanned(mid('Thunderbolt'), 'Pikachu'), 'Thunderbolt is fine');
});
test('engine: Z-Move damage is stronger than the plain move', () => {
  const r = bossSpecs(416, 36).find(m => /Rotom/.test(m.label));
  const golem = mon('Golem', 36);
  const plain = E.rawRolls(r, golem, mid('Blizzard'), {}), z = E.rawRolls(r, golem, mid('Blizzard'), { z: true });
  assert(z.rolls[15] > plain.rolls[15], 'Z-Blizzard hits harder');
});
test('engine: Hardcore ability changes (decoded from 0x09079584)', () => {
  const s = n => require('./lib').sid(n);
  assert(E.hardcoreAbility('Drizzle', s('Pelipper')) === 'Adaptability', 'Drizzle');
  assert(E.hardcoreAbility('Speed Boost', s('Ninjask')) === 'Infiltrator', 'Speed Boost');
  assert(E.hardcoreAbility('Sand Stream', 248) === 'Intimidate' && E.hardcoreAbility('Sand Stream', 579) === 'Solid Rock' && E.hardcoreAbility('Sand Stream', s('Hippowdon')) === 'Sand Force', 'Sand Stream by species');
  assert(E.hardcoreAbility('Contrary', 308) === 'Contrary' && E.hardcoreAbility('Contrary', s('Serperior')) === 'Bad Company', 'Contrary');
  assert(E.hardcoreAbility('Overgrow', 1) === 'Overgrow', 'others unchanged');
});
test('engine: a one-on-one matchup is played with the attack that wins it, not just the strongest one', () => {
  // Totodile at 16 vs Brock's Lunatone: Bite hits harder, but Aqua Jet moves first and wins
  const brock = D.bosses.findIndex(b => b.n === 'Brock');
  const lunatone = E.bossTeam(brock, 16).find(t => E.sp(t.s).n === 'Lunatone');
  const toto = mon('Totodile', 16, { ability: 'Sheer Force', moves: ['Scratch', 'Bite', 'Aqua Jet', 'Rage'] });
  const m = E.matchup(toto, lunatone);
  const onlyJet = E.matchup(Object.assign({}, toto, { mv: [mid('Aqua Jet')] }), lunatone);
  assert(m.risk <= onlyJet.risk + 1e-9, `adding moves never makes a matchup worse (${m.risk} vs ${onlyJet.risk})`);
  assert(m.best && m.best.moveName === 'Aqua Jet' && m.meFirst, 'picks Aqua Jet and moves first: ' + (m.best && m.best.moveName));
});
test('engine (v115): the race counts the chance my attack knocks them out sooner than its lowest roll', () => {
  // Body Slam's lowest roll leaves an 80% Alakazam standing, but most rolls knock it out: the slower Snorlax at 60% then
  // takes one Focus Blast, not two. The risk was the lowest roll's (two Focus Blasts landing, about 49%)
  const me = Object.assign(mon('Snorlax', 50, { moves: ['Body Slam'] }), { hpPct: 60 });
  const foe = hp => Object.assign(mon('Alakazam', 50, { moves: ['Focus Blast'] }), { hpPct: hp });
  const race = hp => E.matchup(me, foe(hp), { weather: null, entry: false });
  const full = race(95), most = race(80), some = race(85), none = race(60);
  assert(!full.meFirst && full.toKOthem === 2 && most.toKOthem === 2, 'two hits at the lowest roll, and Alakazam moves first');
  assert(Math.abs(full.risk - 0.49) < 0.01, 'no knockout in one hit: two Focus Blasts landing, ' + full.risk);
  assert(most.risk > 0 && most.risk < 0.6 * full.risk, 'most rolls knock out in one hit: ' + most.risk + ' (was ' + full.risk + ')');
  assert(none.risk < most.risk && most.risk < some.risk && some.risk < full.risk, 'the less HP they have, the less the risk: ' + [none.risk, most.risk, some.risk, full.risk].join(' '));
});
test('engine (v104): their threat is the move that leaves my best attack most at risk, not the one with the biggest top roll', () => {
  // a multi-hit move's top roll counts every hit landing: +2 Garchomp's Scale Shot (two to five hits) topped a sure-knockout
  // Earthquake, so Crabominable's risk came out at a third and the Coach said stay in; Earthquake knocked it out
  const crab = Object.assign(mon('Crabominable', 57, { ability: 'Hyper Cutter', moves: ['Ice Hammer', 'Ice Shard'] }), { hpPct: 88 });
  const chomp = Object.assign(mon('Garchomp', 57, { nature: 'Jolly', ability: 'Sand Veil', item: 'Yache Berry', moves: ['Swords Dance', 'Earthquake', 'Rock Slide', 'Scale Shot'] }), { hpPct: 53, boosts: { atk: 2 } });
  const all = E.matchup(crab, chomp, { weather: 'Sand', entry: false });
  const eq = E.matchup(crab, Object.assign({}, chomp, { mv: [mid('Earthquake')] }), { weather: 'Sand', entry: false });
  assert(all.threat && all.threat.moveName === 'Earthquake', 'the threat is Earthquake: ' + (all.threat && all.threat.moveName));
  assert(all.risk > 0.95 && Math.abs(all.risk - eq.risk) < 1e-9, `the risk is Earthquake's: ${all.risk} (Earthquake alone ${eq.risk})`);
  // another move for them never makes it safer: over some boss Pokemon against a few of mine, the risk with all their
  // moves is at least the risk with each one alone
  const mine = [crab, mon('Snorlax', 57, { moves: ['Body Slam', 'Ice Punch', 'High Horsepower', 'Crunch'] }), mon('Gyarados', 50, { moves: ['Waterfall', 'Bounce', 'Ice Fang', 'Crunch'] })];
  let pairs = 0;
  for (const id of ['giovanni', 'morty', 'erika']) {
    const bi = D.bosses.findIndex(b => b.n.toLowerCase() === id);
    if (bi < 0) continue;
    for (const foe of E.bossTeam(bi, D.bosses[bi].cap).slice(0, 4)) for (const me of mine) {
      const both = E.matchup(Object.assign({}, me, { lv: foe.lv }), foe, { weather: null });
      for (const m of foe.mv) {
        const one = E.matchup(Object.assign({}, me, { lv: foe.lv }), Object.assign({}, foe, { mv: [m] }), { weather: null });
        assert(both.risk >= one.risk - 1e-9 || !one.threat, `${E.sp(me.s).n} against ${E.sp(foe.s).n}: all moves ${both.risk}, ${E.mv(m).f} alone ${one.risk}`);
      }
      pairs++;
    }
  }
  assert(pairs >= 12, 'pairs checked: ' + pairs);
});
test('engine: a turn spent recharging (Hyper Beam) or charging (Solar Beam outside the sun) is a free hit for them', () => {
  const me = mon('Venusaur', 50, { moves: ['Solar Beam'] }), foe = mon('Snorlax', 50, { moves: ['Body Slam'] });
  const sun = E.matchup(me, foe, { weather: 'Sun' }), clear = E.matchup(me, foe, { weather: null });
  assert(sun.toKOthem === clear.toKOthem && clear.hitsTaken === sun.hitsTaken + clear.toKOthem, `a charge turn before each hit: ${sun.hitsTaken} in the sun, ${clear.hitsTaken} without`);
  const hb = E.matchup(mon('Snorlax', 50, { moves: ['Hyper Beam'] }), mon('Blissey', 50, { moves: ['Seismic Toss'] }), { weather: null });
  assert(hb.toKOthem > 1 && hb.hitsTaken >= 2 * hb.toKOthem - 2, `a recharge after each hit but the last: ${hb.toKOthem} hits, ${hb.hitsTaken} taken`);
});
test('advice: level-up move prompt (learn Bite over Scratch or Rage, keep Leer; skip a move that adds nothing)', () => {
  const { ADV } = require('./lib');
  const rival = D.bosses.findIndex(b => b.n === 'Terry');
  const toto = mon('Totodile', 13, { ability: 'Sheer Force', moves: ['Scratch', 'Leer', 'Aqua Jet', 'Rage'] });
  const a = ADV.learnAdvice(toto, mid('Bite'), rival, 2);
  // Scratch and Rage only repeat what Bite does (Rage weaker still); Leer first (their Defense down) makes Brock's
  // Lunatone and Varoom safer, Aqua Jet moves first
  assert(a.learn && [mid('Scratch'), mid('Rage')].includes(a.forget), 'learn Bite, forget Scratch or Rage: ' + JSON.stringify(a));
  const full = Object.assign({}, toto, { mv: [mid('Bite'), mid('Ice Fang'), mid('Aqua Jet'), mid('Crunch')] });
  // Scary Face (their Speed -2) lets it move first against Yanma and Lunatone; Bite only repeats Crunch
  const b = ADV.learnAdvice(full, mid('Scary Face'), rival, 2);
  assert(b.learn && b.forget === mid('Bite'), 'Scary Face replaces the redundant Bite: ' + JSON.stringify(b));
  const c = ADV.learnAdvice(full, mid('Splash'), rival, 2);
  assert(!c.learn, 'Splash adds nothing: ' + JSON.stringify(c));
  const free = ADV.learnAdvice(Object.assign({}, toto, { mv: [mid('Scratch')] }), mid('Bite'), rival, 2);
  assert(free.learn && free.forget == null, 'a free slot just learns it');
});

test('advice: status and stat moves count when they turn a fight (Sleep Powder over Growl; not where it still loses)', () => {
  const { ADV, SIM } = require('./lib');
  const brock = D.bosses.findIndex(b => b.n === 'Brock');
  const bulba = mon('Bulbasaur', 13, { moves: ['Tackle', 'Vine Whip', 'Growl', 'Leech Seed'] });
  const a = ADV.learnAdvice(bulba, mid('Sleep Powder'), brock, 2);
  assert(a.learn && a.forget === mid('Growl'), 'learn Sleep Powder, forget Growl: ' + JSON.stringify(a));
  assert(/Sleep Powder first/.test(a.reason), 'says Sleep Powder first is what helps: ' + a.reason);
  // a status move gets no credit in a race it can't win: no way to knock the foe out
  const lunatone = E.bossTeam(brock, 16).find(t => E.sp(t.s).n === 'Lunatone');
  const pika = mon('Pikachu', 16, { moves: ['Thunder Shock', 'Thunder Wave'] });
  const p = ADV.duelPlan(pika, Object.assign({}, lunatone, { ab: 'Levitate' }), pika.mv);
  assert(p.via == null || p.verdict !== 'lose', 'no credit for paralysis in a lost race: ' + JSON.stringify(p));
  // the odds behind it: a paralyzed foe that needs 2 hits in 2 chances lands both 56% of the time
  const r = SIM.statusRisk({ hitsTaken: 2, toKOme: 2, risk: 1 }, 'par');
  assert(Math.abs(r - 0.5625) < 1e-9, 'paralysis odds: ' + r);
});

test('engine: Normal Mode drops Hardcore\'s move bans and ability changes; level-following bosses come 2 lower', () => {
  const ban = D.bans.moves[0];
  const rel = D.bosses.findIndex(b => b.party.some(m => m.rel != null));
  const relMon = D.bosses[rel].party.findIndex(m => m.rel != null);
  try {
    assert(E.isBanned(ban, 'Pikachu') && E.hardcoreAbility('Drizzle', sid('Politoed')) === 'Adaptability', 'Hardcore rules');
    const hard = E.bossTeam(rel, 30)[relMon].lv;
    E.setMode('normal');
    assert(!E.isBanned(ban, 'Pikachu') && E.hardcoreAbility('Drizzle', sid('Politoed')) === 'Drizzle', 'no Hardcore rules in Normal');
    assert(E.bossTeam(rel, 30)[relMon].lv === hard - 2, 'two levels lower outside Hardcore');
    E.setMode('normal', true);
    assert(E.bossTeam(rel, 30)[relMon].lv === hard, 'not once the game is cleared');
  } finally { E.setMode('hardcore'); }
});
test('advice: the plan\'s setup hands out held items by biggest gain, as many as you have, then natures only where they matter', () => {
  const { ADV } = require('./lib');
  const item = n => +Object.keys(D.items).find(k => D.items[k].n === n);
  const team = bossSpecs(414);   // Brock
  // (at 13 Mystic Water turns some of its matchups; with the game's exact rolls a level-16 Wartortle wins the same ones
  // without it, and (v115) with the race counting a knockout's chance a level-14 one does)
  const wart = mon('Wartortle', 13, { moves: ['Water Gun', 'Bite', 'Rapid Spin', 'Withdraw'] });
  const mankey = (key, o) => mon('Mankey', 16, Object.assign({ key, moves: ['Karate Chop', 'Low Kick', 'Fury Swipes'] }, o));
  // one Mystic Water and one Black Belt: each goes where it wins matchups
  let r = ADV.planSetup([wart, mankey('M1')], team, [[item('Mystic Water'), 1], [item('Black Belt'), 1]]);
  const by = k => r.info.find(x => x.key === k);
  assert(r.changed, 'something changes');
  assert(by('Wartortle').it === item('Mystic Water'), 'Wartortle holds Mystic Water: ' + by('Wartortle').it);
  assert(by('M1').it === item('Black Belt'), 'Mankey holds Black Belt: ' + by('M1').it);
  // only one Black Belt for two Mankey
  r = ADV.planSetup([mankey('M1'), mankey('M2')], team, [[item('Black Belt'), 1]]);
  assert(r.info.filter(x => x.it === item('Black Belt')).length === 1, 'one Black Belt handed out');
  // nothing better: it keeps what it holds; an item it must keep stays even when something is better
  r = ADV.planSetup([mankey('M1', { item: 'Oran Berry' })], team, [[item('Oran Berry'), 1]]);
  assert(r.info[0].it === item('Oran Berry'), 'keeps its Oran Berry');
  r = ADV.planSetup([Object.assign(mankey('M1', { item: 'Everstone' }), { keepItem: true })], team, [[item('Everstone'), 1], [item('Black Belt'), 1]]);
  assert(r.info[0].it === item('Everstone'), 'Everstone stays on a Pokemon you stopped evolving');
  // a nature changes only with a real gain, the specs carry the setup, and nothing changes with nothing to give
  r = ADV.planSetup([wart, mankey('M1')], team, [[item('Mystic Water'), 1], [item('Black Belt'), 1]]);
  for (const x of r.info) assert(x.nat === x.natFrom || x.gNat >= 0.3, `${x.key}: a nature change needs a real gain (${x.gNat})`);
  r.specs.forEach((s, k) => assert(s.it === r.info[k].it && s.nat === r.info[k].nat, 'specs carry the setup'));
  const strong = mon('Wartortle', 16, { nature: 'Modest', moves: ['Water Gun', 'Bite', 'Rapid Spin', 'Withdraw'] });
  assert(!ADV.planSetup([strong], team, []).changed || ADV.planSetup([strong], team, []).info[0].gNat >= 0.3, 'no change without a gain');
});
test('engine: crit odds count items and abilities (the Leek Stick), accuracy counts Hustle, priority counts Gale Wings; Rollout adds up', () => {
  const m = n => D.moves.find(x => x.f === n);
  const item = n => +Object.keys(D.items).find(k => D.items[k].n === n);
  const farf = mon('Farfetch’d-Galar', 20, { item: 'Leek Stick', moves: ['Slam'] });
  const target = mon('Rattata', 20);
  assert(Math.abs(E.critChanceOf(farf, target, m('Slam')) - 0.5) < 1e-9, 'Leek Stick on Galarian Farfetch’d: crits half the time');
  assert(Math.abs(E.critChanceOf(Object.assign({}, target, { it: item('Scope Lens') }), target, m('Tackle')) - 1 / 8) < 1e-9, 'Scope Lens: 1 in 8');
  assert(E.critChanceOf(target, mon('Shellder', 20, { ability: 'Shell Armor' }), m('Slash')) === 0, 'Shell Armor: no crits');
  assert(Math.abs(E.accuracyOf(mon('Rufflet', 12, { ability: 'Hustle' }), target, m('Aerial Ace')) - 1) < 1e-9, 'Aerial Ace never misses, Hustle or not');
  assert(Math.abs(E.accuracyOf(mon('Rufflet', 12, { ability: 'Hustle' }), target, m('Rock Tomb')) - m('Rock Tomb').a / 100 * 0.8) < 1e-9, 'Hustle: physical moves 20% less accurate');
  assert(E.priorityOfMove(mon('Talonflame', 50, { ability: 'Gale Wings' }), m('Brave Bird')) === 1, 'Gale Wings at full HP: +1');
  assert(E.priorityOfMove(Object.assign(mon('Talonflame', 50, { ability: 'Gale Wings' }), { hpPct: 90 }), m('Brave Bird')) === 0, 'not below full HP');
  // Rollout's hits double, so a matchup needs fewer of them than its first hit suggests
  const geo = mon('Geodude', 15, { moves: ['Rollout'] }), bliss = mon('Chansey', 30, { moves: ['Pound'] });
  const d = E.damage(geo, bliss, m('Rollout').i);
  assert(d.seq && d.seq.length === 5 && d.seq[1] > d.seq[0] && d.seq[4] > 10 * d.seq[0], 'Rollout grows: ' + (d.seq || []).join(','));
  const mu = E.matchup(geo, bliss);
  assert(mu.toKOthem < Math.ceil(d.cur / d.min), 'fewer hits than the first one says');
  // Normal Mode's regular-table trainers get the species' ability and a neutral nature
  const any = D.bosses.findIndex(b => (b.np || []).some(x => x.ab == null));
  if (any >= 0) { const b = D.bosses[any], saved = b.party; b.party = b.np; const t = E.bossTeam(any, 20); b.party = saved; assert(t.every(x => x.ab && x.nat != null), 'abilities and natures filled in'); }
});

test('advice: a move that does nothing always makes way (Splash on Gyarados), and one is never learned', () => {
  const { ADV } = require('./lib');
  const bugsy = D.bosses.findIndex(b => b.n === 'Bugsy');
  const gy = mon('Gyarados', 22, { moves: ['Splash', 'Tackle', 'Bite', 'Leer'], ability: 'Intimidate' });
  for (const nw of ['Twister', 'Ice Fang']) {
    const a = ADV.learnAdvice(gy, mid(nw), bugsy, { relearner: true });
    assert(a.learn && a.forget === mid('Splash'), `${nw} replaces Splash: ` + JSON.stringify(a));
    assert(/Splash does nothing/.test(a.reason) && /Move Relearner/.test(a.reason), 'says why, and that it can be relearned: ' + a.reason);
  }
  const sp = ADV.learnAdvice(Object.assign({}, gy, { mv: [mid('Tackle'), mid('Bite'), mid('Leer'), mid('Thrash')] }), mid('Splash'), bugsy);
  assert(!sp.learn, 'never learn Splash: ' + JSON.stringify(sp));
  assert(ADV.deadMove(mid('Splash')) && ADV.deadMove(mid('Celebrate')) && ADV.deadMove(mid('Helping Hand')) && !ADV.deadMove(mid('Helping Hand'), true), 'dead moves (Helping Hand only alone)');
  // the move plan never keeps Splash when anything else is there
  const mp = ADV.movePlan(gy, bugsy, [], 2);
  assert(mp.steps.every(st => !st.set.some(x => x.id === mid('Splash'))), 'the plan drops Splash: ' + mp.steps.map(st => st.set.map(x => E.mv(x.id).f).join('/')).join(' | '));
  assert(mp.steps[0].dead.includes(mid('Splash')), 'and says it does nothing');
});

test('advice: the big fights ahead count each fight once (the rival\'s three teams are one fight)', () => {
  const { ADV } = require('./lib');
  const bugsy = D.bosses.findIndex(b => b.n === 'Bugsy');
  const next = ADV.upcomingMajor(bugsy, 6).map(i => D.bosses[i].n);
  assert(next[0] === 'Bugsy' && next[1] !== 'Bugsy', 'Bugsy once: ' + next);
  const H = ADV.horizon(mon('Gyarados', 22), bugsy, 3);
  assert(H.filter(h => h.near).length === 3 && H.some(h => !h.near), 'three fights now, the rest of the run later: ' + H.length);
  assert(Math.abs(H.filter(h => !h.near).reduce((s, h) => s + h.w, 0) - 1.5) < 1e-9, 'the rest of the run weighs like one and a half fights');
});

test('advice: the plan picks moves too (Thunder Punch from a TM you have; Splash goes), then items and natures', () => {
  const { ADV, bossSpecs } = require('./lib');
  const bugsy = D.bosses.findIndex(b => b.n === 'Bugsy');
  const team = bossSpecs(D.bosses[bugsy].id);
  const six = [mon('Gyarados', 28, { moves: ['Splash', 'Tackle', 'Bite', 'Leer'], ability: 'Intimidate', key: 'gy' }),
    mon('Pikachu', 28, { moves: ['Thunder Shock', 'Growl', 'Quick Attack', 'Tail Whip'], key: 'pk' })];
  const tpunch = D.tms.indexOf(mid('Thunder Punch'));
  const moves = {};
  for (const sp of six) moves[sp.key] = ADV.available(sp, sp.lv, [tpunch]);
  const r = ADV.planSetup(six, team, [], { moves });
  const gy = r.info.find(x => x.key === 'gy'), pk = r.info.find(x => x.key === 'pk');
  assert(!gy.mv.includes(mid('Splash')) && gy.teach.some(t => t.forget === mid('Splash')), 'Splash goes: ' + JSON.stringify(gy));
  assert(pk.mv.includes(mid('Thunder Punch')) && pk.teach.some(t => t.tm === tpunch), 'teaches Thunder Punch with the TM: ' + JSON.stringify(pk));
  assert(r.changed && r.specs.find(x => x.key === 'pk').mv.includes(mid('Thunder Punch')), 'the plan fights with them');
  // (v100) the other sets of four it weighed come back too, for the plan to play, each with what teaching it takes;
  // and how many of each held item there are
  for (const x of r.info) for (const a of x.alts || []) {
    assert(a.mv.length && a.mv.join() !== x.mv.join() && a.mv.join() !== x.mvFrom.join(), 'another set: ' + JSON.stringify(a));
    assert(a.teach.every(t => t.id && !x.mvFrom.includes(t.id) && a.mv.includes(t.id)), 'what it takes: ' + JSON.stringify(a.teach));
  }
  assert(r.info.some(x => (x.alts || []).length), 'some other set was weighed');
  const lefties = +Object.keys(D.items).find(k => D.items[k].n === 'Leftovers');
  assert(ADV.planSetup(six, team, [[lefties, 2]], { moves }).counts[lefties] === 2, 'item counts');
  // without move pools, moves stay
  const r2 = ADV.planSetup(six, team, [], {});
  assert(r2.info.every(x => x.mv.join() === x.mvFrom.join()), 'no pools: moves stay');
});
test('engine: Metronome draws from the game\'s own list: no banned move, no Z-Move or Max Move, and its damage is the average over that pool', () => {
  const banned = new Set(D.moveLists.metronomeBanned);
  assert(banned.size > 50 && banned.has(mid('Metronome')) && banned.has(mid('Sheer Cold')) && banned.has(mid('Protect')), 'the ROM ban list: ' + banned.size);
  const pool = E.metronomePool();
  assert(pool.length > 600 && pool.every(id => id > 0 && id <= 1003 && !banned.has(id) && E.mv(id)), 'pool: ' + pool.length);
  assert(pool.includes(mid('Tackle')) && pool.includes(mid('Splash')) && !pool.includes(mid('Metronome')), 'what it can and cannot call');
  const user = mon('Clefable', 30, { moves: ['Metronome'], item: 'Life Orb', ability: 'Magic Guard' });
  const target = mon('Growlithe', 25, { moves: ['Flame Wheel'] });
  const d = E.damage(user, target, mid('Metronome'));
  assert(d && d.metronome && d.meanPct > 5 && d.minPct <= d.meanPct && d.meanPct <= d.maxPct, 'a real threat: ' + JSON.stringify({ min: d.minPct, mean: d.meanPct, max: d.maxPct }));
  const mu = E.matchup(Object.assign({}, target, { hpPct: 20 }), user);
  assert(mu.threat && mu.risk > 0.3, 'a low Pokemon is at risk from it: ' + mu.risk);
  const stand = E.metronomeStandIn(user, target, null);
  assert(pool.includes(stand) || stand === mid('Splash'), 'the stand-in move for expected battles comes from the pool');
});
test('engine: turns asleep and Yawn count in a matchup (asleep longer is riskier; Insomnia ignores Yawn; a sleeping foe hits back less)', () => {
  const foe = mon('Machop', 18, { moves: ['Karate Chop', 'Low Kick'] });
  const base = mon('Growlithe', 22, { moves: ['Flame Wheel', 'Bite'], ability: 'Flash Fire' });
  const at = x => E.matchup(Object.assign({}, base, x), foe);
  const awake = at({}), s0 = at({ status: 'slp', sleepLeft: 0 }), s1 = at({ status: 'slp', sleepLeft: 1 }), s2 = at({ status: 'slp', sleepLeft: 2 });
  assert(awake.risk < 0.01 && s0.risk === awake.risk, 'waking now is like awake: ' + awake.risk + ' ' + s0.risk);
  assert(s1.risk > s0.risk && s2.risk > s1.risk && s2.hitsTaken > awake.hitsTaken, `riskier the longer it sleeps: ${s0.risk} ${s1.risk} ${s2.risk}`);
  const drowsy = at({ yawn: 1 });
  assert(drowsy.risk > 0.3 && drowsy.hitsTaken > awake.hitsTaken, 'drowsy: it falls asleep before it wins: ' + drowsy.risk);
  const ins = mon('Growlithe', 22, { moves: ['Flame Wheel', 'Bite'], ability: 'Insomnia' });
  assert(E.matchup(Object.assign({}, ins, { yawn: 1 }), foe).risk === E.matchup(ins, foe).risk, 'Insomnia: Yawn does nothing');
  const vsSleeper = E.matchup(base, Object.assign({}, foe, { status: 'slp', sleepLeft: 2 }));
  assert(vsSleeper.hitsTaken < awake.hitsTaken, 'a sleeping foe lands fewer hits: ' + vsSleeper.hitsTaken);
});

test('engine: healing items count in a matchup: berries and Leftovers lower the risk, Unnerve and Klutz stop them', () => {
  const VS = { safe: 3, ok: 2, risky: 1, lose: 0 };
  const team = bossSpecs(110);
  const score = (m, foes) => foes.reduce((s, t) => { const mu = E.matchup(Object.assign({}, m, { entry: true }), Object.assign({}, t, { entry: true })); return s + VS[mu.verdict] - mu.risk; }, 0);
  const none = score(mon('Charmeleon', 27), team), sitrus = score(mon('Charmeleon', 27, { item: 'Sitrus Berry' }), team);
  const oran = score(mon('Charmeleon', 27, { item: 'Oran Berry' }), team);
  assert(sitrus > none + 1 && oran > none && sitrus > oran, `Sitrus ${sitrus.toFixed(2)} > Oran ${oran.toFixed(2)} > none ${none.toFixed(2)}`);
  // a foe with Unnerve keeps the berry uneaten; Klutz can't use it
  const unnerved = team.map(t => Object.assign({}, t, { ab: 'Unnerve' })), plain = team.map(t => Object.assign({}, t, { ab: 'Pressure' }));
  assert(Math.abs(score(mon('Charmeleon', 27, { item: 'Sitrus Berry' }), unnerved) - score(mon('Charmeleon', 27), unnerved)) < 1e-9, 'Unnerve: no berry');
  assert(score(mon('Charmeleon', 27, { item: 'Sitrus Berry' }), plain) > score(mon('Charmeleon', 27), plain), 'without Unnerve it helps');
  const klutz = Object.assign(mon('Lopunny', 40, { item: 'Leftovers' }), { ab: 'Klutz' }), noItem = Object.assign(mon('Lopunny', 40), { ab: 'Klutz' });
  const foe = Object.assign(mon('Machoke', 40), { entry: true });
  assert(E.matchup(Object.assign({}, klutz, { entry: true }), foe).risk === E.matchup(Object.assign({}, noItem, { entry: true }), foe).risk, 'Klutz: no Leftovers');
  // the foe's own Leftovers take more hits to get through
  const me = Object.assign(mon('Blastoise', 40, { moves: ['Water Gun'] }), { entry: true });
  const bare = E.matchup(me, Object.assign(mon('Golem', 40), { entry: true })), lefties = E.matchup(me, Object.assign(mon('Golem', 40, { item: 'Leftovers' }), { entry: true }));
  assert(lefties.toKOthem >= bare.toKOthem && lefties.toKOthem > 0, `Leftovers: ${bare.toKOthem} -> ${lefties.toKOthem} hits`);
});

test('advice: the fight setup hands over a healing berry where it helps instead of leaving it empty-handed', () => {
  const id = n => +Object.keys(D.items).find(k => D.items[k].n === n);
  const team = bossSpecs(110);
  const plan = ADV.planSetup([Object.assign({ key: 'a' }, mon('Charmeleon', 27))], team, [[id('Sitrus Berry'), 1]], {});
  assert(plan.info[0].it === id('Sitrus Berry') && plan.info[0].gIt > 1, 'Sitrus Berry given, gain ' + plan.info[0].gIt.toFixed(2));
});
