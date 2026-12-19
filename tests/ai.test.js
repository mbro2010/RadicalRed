const { SIM, E, D, test, assert, mon, bossSpecs, mid } = require('./lib');
function battle(player, boss, opts) { const st = SIM.newBattle(player, boss, opts || {}); st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() }; st.turn = 1; return st; }
test('ai: takes a knockout that moves first (+9)', () => {
  const rotom = bossSpecs(416, 36).find(m => /Rotom/.test(m.label));
  const st = battle([mon('Golem', 36), mon('Venusaur', 36)], [rotom]);
  const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
  const top = r.scores.find(s => s.id === r.id);
  assert(top.score >= 109, 'KO move scored ' + top.score);
});
test('ai: Z-Move when the plain move would not surely knock out', () => {
  const rotom = bossSpecs(416, 36).find(m => /Rotom/.test(m.label));
  const st = battle([mon('Golem', 36), mon('Venusaur', 36)], [rotom]);
  const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
  assert(r.z === true && E.mv(r.id).f === 'Blizzard', 'expected Z-Blizzard, got ' + E.mv(r.id).f + (r.z ? ' (Z)' : ''));
});
test('ai: switches to a Pokemon that absorbs the predicted move', () => {
  const st = battle([mon('Squirtle', 16, { nature: 'Modest', moves: ['Water Gun', 'Bite', 'Rapid Spin', 'Water Pulse'] })], bossSpecs(414, 16));
  const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
  assert(r.type === 'switch' && /absorbs/.test(r.why), 'expected an absorb switch, got ' + JSON.stringify(r).slice(0, 80));
});
test('ai: Mega Evolves on its first move', () => {
  const amph = bossSpecs(416, 36).find(m => /Ampharos/.test(m.label));
  const st = SIM.runBattle([mon('Golem', 36)], [amph], { expected: true, record: true });
  assert(st.events.some(e => e.type === 'mega'), 'Mega Evolution happened');
});
test('ai: fighting styles', () => {
  const rotom = bossSpecs(416, 36).find(m => /Rotom/.test(m.label));
  const st = battle([mon('Golem', 36)], [rotom]);
  assert(SIM.AI.fightingStyle(st, st.a.team[0]) === 'setup', 'Rotom-Frost with Nasty Plot is a set-up sweeper');
});
// The positions below were checked against the game's own AI, run in an emulator (tools/game_ai.py): the scores are
// the game's
test('ai: Route 22 rival, Snubbull vs Totodile: Power-Up Punch and Thunder Wave tie at 105 (Covet 102, Fire Fang 100), as in the game', () => {
  const team = E.bossTeam(1, 16).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
  const st = battle([mon('Totodile', 16), mon('Pidgey', 15)], team);
  const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
  const score = n => r.scores.find(s => E.mv(s.id).f === n);
  const got = ['Power-Up Punch', 'Thunder Wave', 'Covet', 'Fire Fang'].map(n => score(n).score).join(' ');
  assert(got === '105 105 102 100', 'the game scores them 105 105 102 100, the Coach ' + got);
  assert(score('Power-Up Punch').why.some(w => /raises Attack/.test(w)), 'Power-Up Punch gets the setup bonus: ' + JSON.stringify(score('Power-Up Punch').why));
  // a tie is a coin flip: a logged Thunder Wave was one side of it
  const picks = new Set();
  for (let seed = 1; seed <= 30; seed++) { const x = st.policies.a.choose(st, 'a', SIM.mulberry32(seed), false, true); if (x.type === 'move') picks.add(E.mv(x.id).f); }
  assert(picks.has('Power-Up Punch') && picks.has('Thunder Wave'), 'either one: ' + [...picks]);
});
test('ai: replacements on equal scores are a coin flip unless one would faint (CalcMostSuitableMonToSwitchInto)', () => {
  const lead = bossSpecs(414, 16)[0];
  const twin = k => Object.assign({}, bossSpecs(414, 16)[1], { key: 'twin' + k, label: 'Twin ' + k });
  const st = SIM.newBattle([mon('Squirtle', 16)], [lead, twin(1), twin(2)], {});
  st.a.team[0].fainted = true; st.a.team[0].hp = 0;
  const choices = SIM.AI.switchChoices(st, 'a');
  assert(choices.length === 2 && choices.includes(1) && choices.includes(2), 'both twins are possible: ' + JSON.stringify(choices));
  const picked = new Set();
  for (let seed = 1; seed < 40; seed++) picked.add(SIM.bossPolicy().replace(st, 'a', SIM.mulberry32(seed), 'faint', 0));
  assert(picked.has(1) && picked.has(2), 'a coin flip picks either: ' + [...picked].join(','));
});
test('ai: switches out when only bad moves are left (Snubbull to Squirtle against a paralyzed Tentacool, as in a logged battle)', () => {
  const rival = D.bosses.findIndex(b => b.n === 'Terry' && b.party.some(m => E.sp(m.s).n === 'Squirtle'));
  const team = E.bossTeam(rival, 16).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
  const st = battle([mon('Tentacool', 16, { moves: ['Acid', 'Water Gun', 'Wrap', 'Supersonic'] }), mon('Charmeleon', 16)], team);
  let r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
  // the game: Covet 102, the rest 100, and it stays in
  assert(r.type === 'move' && E.mv(r.id).f === 'Covet', 'turn 1: Covet, its strongest move, and no switch: ' + JSON.stringify(r).slice(0, 60));
  SIM.actives(st, 'p')[0].status = 'par';
  r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
  assert(r.type === 'switch' && st.a.team[r.to].name === 'Squirtle' && /only bad moves/.test(r.why), 'then every attack is resisted: switch to Squirtle, got ' + JSON.stringify(r).slice(0, 80));
});
test('ai: the switching cooldown (2 after a chosen switch, 1 after a replacement, cleared when the player switches)', () => {
  const st = SIM.newBattle([mon('Tentacool', 16), mon('Charmeleon', 16)], bossSpecs(414, 16), {});
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  st.turn = 3;
  SIM.switchIn(st, 'a', 1, SIM.expectedDice(), 'switch', 0);
  assert(SIM.actives(st, 'a')[0].swCooldown === 2, 'a chosen switch sets 2');
  SIM.switchIn(st, 'p', 1, SIM.expectedDice(), 'switch', 0);
  assert(SIM.actives(st, 'a')[0].swCooldown === 0, 'the player switching in clears it');
  SIM.switchIn(st, 'a', 2, SIM.expectedDice(), 'replace', 0);
  assert(SIM.actives(st, 'a')[0].swCooldown === 1, 'a replacement after a faint sets 1');
});
// Normal Mode Bugsy: Lokix, Ledian, Scyther, Scizor
function normalBugsy(top) {
  const bi = D.bosses.findIndex(b => b.n === 'Bugsy' && b.id === 47), b = D.bosses[bi], saved = b.party;
  b.party = b.np.map(m => Object.assign({}, m, { nat: m.nat != null ? m.nat : 0, ab: m.ab || E.sp(m.s).a[0], iv: m.iv || [31, 31, 31, 31, 31, 31], mv: (m.mv || []).filter(id => E.mv(id)) }));
  try { return E.bossTeam(bi, top).map((m, i) => Object.assign({ key: 'b' + i, label: E.sp(m.s).n }, m)); } finally { b.party = saved; }
}
test('ai: a damager that can\'t knock out U-turns to a teammate that resists everything, half the time (ShouldSaveSweeperForLater; Bugsy)', () => {
  E.setMode('normal', false);
  try {
    const boss = normalBugsy(27);
    const team = ['Gyarados', 'Grimer', 'Solrock'].map(n => mon(n, 27));
    const scizor = boss.findIndex(m => m.label === 'Scizor');
    let uturn = 0, to = new Set();
    for (let seed = 1; seed <= 60; seed++) {
      const st = SIM.newBattle(team, boss, {});
      st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
      const rng = SIM.mulberry32(seed);
      SIM.begin(st, rng); st.turn = 1;
      const r = st.policies.a.choose(st, 'a', rng, false, true);
      if (r.type === 'move' && E.mv(r.id).f === 'U-turn') { uturn++; to.add(r.pivotTo); }
    }
    assert(uturn >= 12 && uturn <= 48, 'Lokix U-turns about half the time: ' + uturn + '/60');
    assert(to.size === 1 && to.has(scizor), 'to Scizor, which resists everything Gyarados has: ' + [...to]);
    const st = SIM.newBattle(team, boss, {});
    st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(st, SIM.expectedDice()); st.turn = 1;
    const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
    assert(E.mv(r.id).f === 'First Impression', 'without the coin flip: First Impression');
    assert(!r.scores.find(s => E.mv(s.id).f === 'First Impression').why.some(w => /Fake Out/.test(w)), 'First Impression gets no Fake Out bonus (that is Fake Out\'s alone)');
  } finally { E.setMode('hardcore'); }
});
test('ai: it pivots when it expects you to switch (none of your moves would do anything)', () => {
  const st = battle([mon('Rattata', 20, { moves: ['Tackle', 'Quick Attack'] }), mon('Pidgey', 20)], [mon('Gengar', 30, { moves: ['U-turn', 'Shadow Ball'] }), mon('Snorlax', 30)]);
  SIM.begin(st, SIM.expectedDice());
  const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
  const u = r.scores.find(s => E.mv(s.id).f === 'U-turn');
  assert(u.why.some(w => /pivot/.test(w)), 'U-turn scored as a pivot: ' + JSON.stringify(u.why));
});
test('ai: no second Wish while one is coming; Future Sight not while one is on its way', () => {
  const st = battle([mon('Machamp', 30)], [mon('Togekiss', 30, { moves: ['Wish', 'Air Slash', 'Future Sight'] }), mon('Snorlax', 30)]);
  SIM.begin(st, SIM.expectedDice());
  const scores = () => { const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true); return n => r.scores.find(s => E.mv(s.id).f === n).score; };
  const before = scores();
  st.a.wish = { 0: { left: 1, hp: 50, name: 'Togekiss' } };
  st.p.future = { 0: { left: 2, side: 'a', key: 'x', move: mid('Future Sight'), name: 'Togekiss' } };
  const after = scores();
  assert(after('Wish') === 90 && after('Future Sight') === before('Future Sight') - 10, 'both lose 10: Wish ' + after('Wish') + ', Future Sight ' + before('Future Sight') + ' -> ' + after('Future Sight'));
});
test('ai (v117): a Wish read from the battle text keeps the live read off a second Wish until the first comes true', () => {
  // the game's read has no Wish: the battle's text gives it. The turn it is made and the next one, a second is never the read
  const T = [['The opposing Clefable used Wish!', 'Machamp used Bulk Up!'],
    ['The opposing Clefable used Yawn!', 'The opposing Clefable made Machamp drowsy!', 'The opposing Clefable’s Wish came true!', 'The opposing Clefable regained health!']];
  const w1 = SIM.fieldTimers(T.slice(0, 1)).wish, w2 = SIM.fieldTimers(T).wish;
  assert(w1.a && w1.a.left === 1 && w1.a.name === 'Clefable' && !w1.p, 'one coming for them at the end of the next turn: ' + JSON.stringify(w1));
  assert(!w2.a && !w2.p, 'gone once it came true: ' + JSON.stringify(w2));
  assert(!SIM.fieldTimers([['Togekiss used Wish!', 'But it failed!']]).wish.p, 'a failed Wish is no Wish');
  assert(SIM.fieldTimers([['Togekiss used Wish!']]).wish.p, 'yours counts too');
  const st = battle([mon('Machamp', 30, { moves: ['Bulk Up', 'Cross Chop'] })], [mon('Clefable', 30, { moves: ['Wish', 'Yawn', 'Swagger', 'Protect'] }), mon('Snorlax', 30)]);
  SIM.begin(st, SIM.expectedDice());
  const foe = SIM.act(st, 'a'); foe.hp = Math.round(foe.maxHp * 0.55);
  const pick = () => E.mv(st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true).id).f;
  const before = pick();
  st.a.wish = { [foe.slot]: { left: w1.a.left, hp: Math.floor(foe.maxHp / 2), name: foe.name } };   // as the live battle sets it
  assert(before === 'Wish' && pick() !== 'Wish', 'Wish, then not while one is coming: ' + before + ' -> ' + pick());
});
// Two logged positions, under the smart AI that every trainer runs (the game ignores the trainer table's AI flags)
function normalMon(bossId, name, lv) {
  const b = D.bosses.find(x => x.id === bossId);
  const m = b.np.find(x => E.sp(x.s).n === name);
  return Object.assign({ key: 'b-' + name, label: name }, m, { lv, nat: m.nat != null ? m.nat : 0, ab: m.ab || E.sp(m.s).a[0], iv: m.iv || [31, 31, 31, 31, 31, 31] });
}
test('ai: Reli\'s Togetic vs Raticate: Thunder Wave 106, Air Slash 102, the rest 100, as in the game', () => {
  E.setMode('normal', false);
  try {
    const st = battle([mon('Raticate', 27)], [normalMon(122, 'Togetic', 25)]);
    const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
    const got = ['Thunder Wave', 'Air Slash', 'Draining Kiss', 'Magical Leaf'].map(n => r.scores.find(s => E.mv(s.id).f === n).score).join(' ');
    assert(got === '106 102 100 100', 'the game scores them 106 102 100 100, the Coach ' + got);
    assert(r.type === 'move' && E.mv(r.id).f === 'Thunder Wave', 'it opens with Thunder Wave');
  } finally { E.setMode('hardcore'); }
});
test('ai: Bugsy\'s Lokix vs Glameow: U-turn to Scizor 103 over First Impression 102, as in the game', () => {
  E.setMode('normal', false);
  try {
    const st = battle([mon('Glameow', 27)], [normalMon(47, 'Lokix (Bug/Dark)', 25), normalMon(47, 'Scizor', 25)]);
    const r = st.policies.a.choose(st, 'a', SIM.expectedDice(), true, true);
    const got = ['U-turn', 'First Impression', 'Knock Off', 'Leech Life'].map(n => r.scores.find(s => E.mv(s.id).f === n).score).join(' ');
    assert(got === '103 102 100 100' || got === '109 102 100 100', 'the game scores them 103 (or 109, when it means to switch) 102 100 100, the Coach ' + got);
    assert(r.type === 'move' && E.mv(r.id).f === 'U-turn' && r.pivotTo === 1, 'U-turn to Scizor: ' + JSON.stringify(r).slice(0, 80));
  } finally { E.setMode('hardcore'); }
});
// Radical Red's ShouldSwitch gives up a quarter of the time before any of its checks (found by running the game's code)
test('ai: a switch it would make, it skips a quarter of the time (AIRandom() % 4 == 0 in Radical Red\'s ShouldSwitch)', () => {
  const rival = D.bosses.findIndex(b => b.n === 'Terry' && b.party.some(m => E.sp(m.s).n === 'Squirtle'));
  const team = E.bossTeam(rival, 16).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
  const st = battle([mon('Tentacool', 16, { moves: ['Acid', 'Water Gun', 'Wrap', 'Supersonic'] }), mon('Charmeleon', 16)], team);
  SIM.actives(st, 'p')[0].status = 'par';
  let stays = 0;
  for (let seed = 1; seed <= 200; seed++) if (st.policies.a.choose(st, 'a', SIM.mulberry32(seed), false, true).type !== 'switch') stays++;
  assert(stays >= 25 && stays <= 80, 'it stays in about a quarter of the time: ' + stays + '/200');
});
// AI_TrySwitchOrUseItem drops a switch when gNewBS->ai.goodToPivot is set for that spot, and Radical Red never clears the
// bit once the switch check has chosen a pivot move over switching: the boss keeps its Pokemon in for the rest of the battle
test('ai: once it has chosen to pivot instead of switching, that spot no longer switches by choice, and pivots score +9', () => {
  const rival = D.bosses.findIndex(b => b.n === 'Terry' && b.party.some(m => E.sp(m.s).n === 'Squirtle'));
  const team = E.bossTeam(rival, 16).map((t, i) => Object.assign({ key: 'b' + i, label: E.sp(t.s).n }, t));
  const st = battle([mon('Tentacool', 16, { moves: ['Acid', 'Water Gun', 'Wrap', 'Supersonic'] }), mon('Charmeleon', 16)], team);
  SIM.actives(st, 'p')[0].status = 'par';
  st.a.goodToPivot = true;
  for (let seed = 1; seed <= 60; seed++) assert(st.policies.a.choose(st, 'a', SIM.mulberry32(seed), false, true).type !== 'switch', 'no switch by choice (seed ' + seed + ')');
  E.setMode('normal', false);
  try {
    const st2 = battle([mon('Glameow', 27)], [normalMon(47, 'Lokix (Bug/Dark)', 25), normalMon(47, 'Scizor', 25)]);
    st2.a.goodToPivot = true;
    st2.a.pivotTo = { to: 1, turn: 0, foe: SIM.act(st2, 'p').key };
    const r = st2.policies.a.choose(st2, 'a', SIM.expectedDice(), true, true);
    assert(r.scores.find(s => E.mv(s.id).f === 'U-turn').score === 109 && r.pivotTo === 1, 'U-turn scores 109, to Scizor: ' + JSON.stringify(r).slice(0, 80));
    // the Pokemon it meant to pivot to is dropped once the foe it was picked against is replaced (gNewBS->ai.pivotTo)
    SIM.switchIn(st2, 'p', 0, 0);
    assert(st2.a.pivotTo === null && st2.a.goodToPivot === true, 'pivotTo dropped when the foe comes in; the flag stays');
  } finally { E.setMode('hardcore'); }
});

