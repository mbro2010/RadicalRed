// Choosing the next action in a battle: the planner's scoring (HP lost, not HP left; a second switch in a row costs a
// free turn), switches a policy chooses start the switching cooldown, the live check that plays each action out to the
// end of the battle, and the replay counting moves tied for the AI's top score as its pick.
const { SIM, E, D, test, assert, mon, mid, bossSpecs } = require('./lib');
const R = require('../app/replay.js')(E, SIM);

// Normal Mode Bugsy at the cap (rain on Route 25): Lokix, Ledian, Scyther, Scizor
function normalBugsy(top) {
  const bi = D.bosses.findIndex(b => b.n === 'Bugsy' && b.id === 47), b = D.bosses[bi], saved = b.party;
  b.party = b.np.map(m => Object.assign({}, m, { nat: m.nat != null ? m.nat : 0, ab: m.ab || E.sp(m.s).a[0], iv: m.iv || [31, 31, 31, 31, 31, 31], mv: (m.mv || []).filter(id => E.mv(id)) }));
  try { return E.bossTeam(bi, top).map((m, i) => Object.assign({ key: 'b' + i, label: E.sp(m.s).n }, m)); } finally { b.party = saved; }
}
const label = (st, o) => (o.type === 'switch' ? 'switch:' + st.p.team[o.to].name : E.mv(o.id).f);

test('planner: finishes a weakened foe rather than switching to a healthy bench Pokemon (it counts HP lost, not HP left)', () => {
  E.setMode('normal', false);
  try {
    const six = ['Azumarill', 'Ariados', 'Staravia', 'Quagsire', 'Raticate', 'Pignite'].map(n => mon(n, 27));
    const st = SIM.newBattle(six, normalBugsy(27), { lead: 0 });
    st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(st, SIM.expectedDice());
    st.turn = 1;
    const me = SIM.act(st, 'p'), foe = SIM.act(st, 'a');
    assert(/Lokix/.test(foe.name), 'Lokix leads: ' + foe.name);
    // after turn 1: First Impression took Azumarill to 62%, Play Rough left Lokix at 29% with -1 Attack
    me.hp = Math.round(0.62 * me.maxHp); foe.hp = Math.round(0.29 * foe.maxHp); foe.boosts.atk = -1; foe.firstTurn = false; me.firstTurn = false;
    const opts = st.policies.p.evaluate(st, 'p');
    assert(opts[0].type === 'move', 'attack, not ' + opts.slice(0, 3).map(o => label(st, o) + ' ' + o.cost.toFixed(3)).join(', '));
    // (v92) Play Rough is a sure knockout before Lokix moves, which beats any switch whatever the HP count; the
    // scoring alone, with that rule off: counting HP lost still attacks...
    assert(opts[0].sureKO, 'a sure knockout: ' + label(st, opts[0]));
    const lost = SIM.plannerPolicy({ koFirst: false }).evaluate(st, 'p');
    assert(lost[0].type === 'move', 'counting HP lost attacks on its own: ' + label(st, lost[0]));
    // ...and the old way (HP left) sends in the full-HP Raticate: it ends the duel with more HP, having lost more
    const old = SIM.plannerPolicy({ hpLost: false, again: 0, koFirst: false, hpWeight: 0.15 }).evaluate(st, 'p');   // (v102) at the old weight
    assert(old[0].type === 'switch', 'counting HP left switches: ' + label(st, old[0]));
  } finally { E.setMode('hardcore', false); }
});

test('planner (v103): after a faint it does not send in one that goes down before it moves; a pivot still may', () => {
  // the cost counts HP lost, so a Slowpoke at 15% looks cheap against a Golem's Earthquake: it is slower and every roll
  // knocks it out, so the Pidgeotto (immune) comes in instead, as the page has done since v83
  const team = [mon('Wartortle', 30), mon('Slowpoke', 30), mon('Pidgeotto', 30), mon('Charmeleon', 30)];
  const st = SIM.newBattle(team, [mon('Golem', 30, { moves: ['Earthquake', 'Rock Slide'] })], { lead: 0 });
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  SIM.begin(st, SIM.expectedDice());
  st.turn = 1;
  const slow = st.p.team[1];
  slow.hp = Math.round(0.15 * slow.maxHp);
  st.p.team[0].hp = 0; st.p.team[0].fainted = true;
  const name = i => st.p.team[i].name;
  const off = SIM.plannerPolicy({ doomSwap: false }).replace(st, 'p', null, 'faint');
  assert(name(off) === 'Slowpoke', 'without the rule the cost sends in the Slowpoke: ' + name(off));
  const on = SIM.plannerPolicy().replace(st, 'p', null, 'faint');
  assert(name(on) === 'Pidgeotto', 'the one that survives the hit comes in: ' + name(on));
  // after U-turn and the like the cost alone decides, as before
  assert(name(SIM.plannerPolicy().replace(st, 'p', null, 'pivot')) === 'Slowpoke', 'a pivot is unchanged');
});

test('planner (option megaAware, on since v115): a foe holding its Mega Stone is scored as the Mega; you can still switch out', () => {
  // A Gengar with its Gengarite Mega Evolves as it attacks, before any move, so this turn's hits are the Mega's: no more
  // Levitate (Earthquake lands), more Sp. Atk and Speed, and Shadow Tag. Switching out happens before it Mega Evolves,
  // so switches stay on the list. On since v115, with the race counting a knockout's chance (NOTES)
  E.setMode('normal', false);
  try {
    const gen = { moves: ['Shadow Ball', 'Sludge Wave', 'Focus Blast'], nature: 'Timid' };
    const battle = foe => {
      const st = SIM.newBattle([mon('Kangaskhan', 45, { moves: ['Body Slam', 'Earthquake'] }), mon('Venomoth', 45), mon('Machamp', 45), mon('Snorlax', 45)], [foe], { lead: 0 });
      st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
      SIM.begin(st, SIM.expectedDice());
      st.turn = 1;
      return st;
    };
    const st = battle(mon('Gengar', 45, Object.assign({ item: 'Gengarite' }, gen)));
    const ready = battle(mon('Gengar-Mega', 45, Object.assign({ ability: 'Shadow Tag' }, gen)));
    const eq = opts => opts.find(o => o.label === 'Use Earthquake');
    const off = SIM.plannerPolicy({ megaAware: false }).evaluate(st, 'p'), on = SIM.plannerPolicy().evaluate(st, 'p'), mega = SIM.plannerPolicy().evaluate(ready, 'p');
    const show = opts => opts.map(o => o.label + ' ' + (100 * o.risk).toFixed(1)).join(', ');
    assert(eq(off).risk > 0.99, 'off: Levitate, so Earthquake does nothing to it: ' + show(off));
    // (v104: Focus Blast, the threat now, knocks Kangaskhan out either way, so the risks match at 100%: what differs is
    // that Earthquake lands on the Mega and can knock it out, and not on the Gengar with Levitate)
    assert(Math.abs(eq(on).risk - eq(mega).risk) < 1e-9 && isFinite(eq(on).mu.toKOthem) && !isFinite(eq(off).mu.toKOthem),
      'on: scored as the Mega: ' + show(on) + ' / ' + show(mega) + `; Earthquake's hits to knock it out ${eq(on).mu.toKOthem}, off ${eq(off).mu.toKOthem}`);
    assert(!mega.some(o => o.type === 'switch') && on.filter(o => o.type === 'switch').length === 3, 'Shadow Tag traps only once it has Mega Evolved: ' + show(on));
    assert(SIM.act(st, 'a').name === 'Gengar' && !st.a.megaUsed && st.log.length === 0, 'the battle itself is left as it was');
  } finally { E.setMode('hardcore', false); }
});

test('planner (option keepAnswer, off by default): my only answer to one of their Pokemon still to come is spent less', () => {
  // a logged Giovanni fight: against Garganacl, the planner switched into Salt Cure with the only one of the team that
  // handles the Garchomp behind it (every other one risks all against its Earthquake); Garchomp then swept. Here the
  // answer is an Air Balloon Infernape: with the option it is worth more, so a switch to Sceptile comes first; with it
  // off, nothing changes
  E.setMode('normal', false);
  try {
    const mine = [mon('Jynx', 57, { moves: ['Psychic', 'Freeze-Dry', 'Lovely Kiss', 'Fake Tears'] }),
      mon('Infernape', 57, { ability: 'Iron Fist', item: 'Air Balloon', nature: 'Jolly', moves: ['Low Kick', 'Dual Chop', 'Screech', 'Hone Claws'] }),
      mon('Beartic', 57, { moves: ['Icicle Crash', 'Close Combat', 'Superpower', 'Ice Shard'] }),
      mon('Snorlax', 57, { item: 'Leftovers', moves: ['Giga Impact', 'Ice Punch', 'High Horsepower', 'Belly Drum'] }),
      mon('Sceptile', 56, { moves: ['Petal Dance', 'Sleep Powder', 'Synthesis', 'Growth'] })];
    const foes = [mon('Garganacl', 57, { ability: 'Purifying Salt', item: 'Leftovers', nature: 'Impish', moves: ['Protect', 'Body Press', 'Salt Cure', 'Recover'] }),
      mon('Garchomp', 57, { ability: 'Sand Veil', item: 'Yache Berry', nature: 'Jolly', moves: ['Swords Dance', 'Earthquake', 'Rock Slide', 'Scale Shot'] })];
    const st = SIM.newBattle(mine, foes, { lead: 0 });
    st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(st, SIM.expectedDice());
    st.turn = 1;
    const off = SIM.plannerPolicy().evaluate(st, 'p'), on = SIM.plannerPolicy({ keepAnswer: 1 }).evaluate(st, 'p');
    const show = opts => opts.map(o => o.label + ' ' + o.cost.toFixed(3)).join(', ');
    const cost = (opts, label) => opts.find(o => o.label === label).cost;
    assert(off[0].label === 'Switch to Infernape', 'off: the answer first, as in the fight: ' + show(off));
    assert(on[0].label === 'Switch to Sceptile' && cost(on, 'Switch to Infernape') > cost(off, 'Switch to Infernape'), 'on: the answer costs more, Sceptile first: ' + show(on));
    assert(Math.abs(cost(on, 'Switch to Sceptile') - cost(off, 'Switch to Sceptile')) < 1e-9, 'a switch that risks nothing of the answer costs the same');
    assert(JSON.stringify(SIM.plannerPolicy({ keepAnswer: 0 }).evaluate(st, 'p').map(o => o.cost)) === JSON.stringify(off.map(o => o.cost)), 'off is the default');
  } finally { E.setMode('hardcore', false); }
});

test('planner (v103): a sure knockout no longer jumps above a switch the cost prefers; the check still plays both out', () => {
  // Golem leading into Archer's Glimmet: Magnitude and Bulldoze are sure knockouts, and the cost puts a switch to
  // Starmie first. v92 moved the knockout above it (option koReorder); over 25 boss fights, where that changed the
  // planner's pick the switch did better more often (14 positions to 5), so the cost decides now. Here the knockout is
  // right, and the check, which plays every candidate out, takes one: it drops the switch after 8 battles as clearly
  // behind, and (v103) a dropped pick the best is ahead of doesn't come back as the pick (before, the wider bar of its
  // fewer battles kept it). (v115) Without Haunter: with it, and the race counting a knockout's chance, the switch is
  // level with Bulldoze over 600 battles each; here Bulldoze is 0.11 ahead.
  // (v156) Starmie at 40% HP: with the boss AI's scores put right the healthy one is level too (0.03 over 600)
  const bi = D.bosses.findIndex(b => b.id === 46), lv = D.bosses[bi].cap;
  const st = SIM.newBattle(['Golem', 'Starmie', 'Snorlax'].map(n => mon(n, lv)), bossSpecs(46), { lead: 0 });
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  SIM.begin(st, SIM.expectedDice());
  st.p.team[1].hp = Math.round(st.p.team[1].maxHp * 0.4);
  assert(SIM.act(st, 'a').name === 'Glimmet', 'Glimmet leads: ' + SIM.act(st, 'a').name);
  const now = SIM.plannerPolicy().evaluate(st, 'p'), old = SIM.plannerPolicy({ koReorder: true }).evaluate(st, 'p');
  const label = o => o.label + ' ' + o.cost.toFixed(3) + (o.sureKO ? ' (sure)' : '');
  assert(now[0].type === 'switch' && now.some(o => o.sureKO), 'the cost puts a switch first: ' + now.slice(0, 3).map(label).join(', '));
  assert(old[0].sureKO, 'with koReorder the sure knockout goes first: ' + old.slice(0, 3).map(label).join(', '));
  const cands = SIM.candidateActions(st, 'p', { options: now, sure: true });
  assert(cands.some(c => c.type === 'move' && now.find(o => o.sureKO && o.id === c.id)), 'a sure knockout is among the candidates');
  const r = SIM.checkActionsSync(st, cands, { rounds: [8, 8, 16], seed: 103 });
  const sw = r.list.find(x => x.label === now[0].label);
  assert(sw && sw.n < r.n, 'the switch is dropped: ' + r.list.map(x => x.label + ' n' + x.n).join(', '));
  assert(r.pick && r.pick.type === 'move', 'the check takes a knockout over the switch: ' + r.list.map(x => x.label + ' ' + x.u.toFixed(2)).join(', '));
});

test('planner: switching again right after a switch costs more (another free turn for the boss); moves cost the same', () => {
  const st = SIM.newBattle([mon('Wartortle', 20), mon('Pidgeotto', 20), mon('Mankey', 20)], [mon('Geodude', 18), mon('Zubat', 18)], { lead: 0 });
  const plan = SIM.plannerPolicy();
  st.policies = { p: { choose: () => ({ type: 'switch', to: 1, why: 'plan' }), replace: plan.replace }, a: SIM.bossPolicy() };
  SIM.begin(st, SIM.expectedDice());
  SIM.playTurn(st, SIM.expectedDice());
  assert(SIM.act(st, 'p').name === 'Pidgeotto' && st.switchedTurn && st.switchedTurn.p === st.turn, 'switched to Pidgeotto by choice');
  st.policies.p = plan;
  const a = SIM.plannerPolicy({ again: 0 }).evaluate(st, 'p'), b = SIM.plannerPolicy({ again: 0.25 }).evaluate(st, 'p');
  const key = o => (o.type === 'switch' ? 's' + o.to : 'm' + o.id + (o.z ? 'z' : ''));
  const costA = new Map(a.map(o => [key(o), o.cost]));
  for (const o of b) {
    const d = o.cost - costA.get(key(o));
    if (o.type === 'switch') assert(Math.abs(d - 0.25) < 1e-9, 'a switch costs 0.25 more: ' + d);
    else assert(Math.abs(d) < 1e-9, 'a move costs the same: ' + d);
  }
  // a turn later it's no longer "just switched"
  SIM.playTurn(st, SIM.expectedDice());
  if (!st.over && SIM.act(st, 'p').name === 'Pidgeotto') {
    const c = SIM.plannerPolicy({ again: 0 }).evaluate(st, 'p'), d = SIM.plannerPolicy({ again: 0.25 }).evaluate(st, 'p');
    const cc = new Map(c.map(o => [key(o), o.cost]));
    assert(d.every(o => Math.abs(o.cost - cc.get(key(o))) < 1e-9), 'no extra cost a turn later');
  }
});

test('sim: a switch a policy chooses starts the switching cooldown, whatever reason it gives', () => {
  const st = SIM.newBattle([mon('Wartortle', 20, { moves: ['Water Gun'] })], [mon('Geodude', 18, { moves: ['Rock Throw'] }), mon('Zubat', 18)], { lead: 0 });
  st.policies = { p: SIM.plannerPolicy(), a: { choose: () => ({ type: 'switch', to: 1, why: 'Geodude would lose: its own words' }), replace: () => null } };
  SIM.begin(st, SIM.expectedDice());
  SIM.playTurn(st, SIM.expectedDice());
  const z = SIM.act(st, 'a');
  assert(z.name === 'Zubat' && st.switchedTurn && st.switchedTurn.a === st.turn, 'the boss switched by choice');
  assert(z.swCooldown === 1, 'cooldown 2, one turn passed: ' + z.swCooldown);
});

test('check: playing each action out picks the one that wins more, on the same dice every time', () => {
  // Pikachu at 10% moves first; Thunder Shock knocks Pidgey out, Growl lets Pidgey knock Pikachu out
  const make = () => {
    const st = SIM.newBattle([mon('Pikachu', 15, { moves: ['Growl', 'Thunder Shock'] }), mon('Onix', 20, { moves: ['Rock Throw', 'Tackle'] })], [mon('Pidgey', 10, { moves: ['Gust', 'Tackle'] })], { lead: 0 });
    st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(st, SIM.expectedDice());
    st.p.team[0].hp = Math.ceil(st.p.team[0].maxHp * 0.1); st.a.team[0].hp = Math.ceil(st.a.team[0].maxHp * 0.2);
    return st;
  };
  const st = make();
  const cands = [{ type: 'move', id: mid('Growl'), label: 'Use Growl', key: 'm:' + mid('Growl') }, { type: 'move', id: mid('Thunder Shock'), label: 'Use Thunder Shock', key: 'm:' + mid('Thunder Shock') }];
  const r1 = SIM.checkActionsSync(st, cands, { rounds: [8, 8, 16] });
  assert(r1.pick.label === 'Use Thunder Shock', 'Thunder Shock over the planner\'s (here: Growl) pick: ' + r1.pick.label);
  const ts = r1.list.find(x => x.label === 'Use Thunder Shock'), gr = r1.list.find(x => x.label === 'Use Growl');
  assert(ts.pWin === 1 && ts.expLosses === 0 && gr.expLosses > 0.5, JSON.stringify(r1.list));
  assert(SIM.act(st, 'p').hp === Math.ceil(st.p.team[0].maxHp * 0.1) && !st.over, 'the battle it checked is untouched');
  const r2 = SIM.checkActionsSync(make(), cands, { rounds: [8, 8, 16] });
  assert(JSON.stringify(r1.list) === JSON.stringify(r2.list), 'same seed, same answer');
  // (v92) Thunder Shock knocks Pidgey out before it moves: a sure knockout, so there is nothing to play out
  assert(SIM.candidateActions(make(), 'p').length === 0, 'a sure knockout first: nothing to check');
  // (v99) the live battle checks it too (sure): the sure knockout first, and the check keeps it here
  const sure = SIM.candidateActions(make(), 'p', { sure: true });
  assert(sure.length >= 2 && sure[0].label === 'Use Thunder Shock', 'sure: checked as well: ' + sure.map(c => c.label).join(', '));
  assert(SIM.checkActionsSync(make(), sure, { rounds: [8, 8, 16, 32] }).pick.key === sure[0].key, 'keeps the sure knockout');
  // without that rule the planner already picks Thunder Shock, so the check keeps it; nothing to check in doubles or
  // when the move is forced
  const auto = SIM.candidateActions(make(), 'p', { plannerOpts: { koFirst: false } });
  assert(auto.length >= 2 && auto[0].label === 'Use Thunder Shock', 'the planner\'s own pick first: ' + auto.map(c => c.label).join(', '));
  assert(SIM.checkActionsSync(make(), auto, { rounds: [8, 8, 16] }).pick.key === auto[0].key, 'keeps the planner\'s pick');
  const dbl = SIM.newBattle([mon('Pikachu', 15), mon('Onix', 20)], [mon('Pidgey', 10), mon('Rattata', 10)], { doubles: true });
  assert(SIM.candidateActions(dbl, 'p').length === 0, 'none in doubles');
});

test('check: an action clearly behind gets no more battles; the last round is the best against the planner\'s pick', () => {
  E.setMode('normal', false);
  try {
    const six = ['Azumarill', 'Ariados', 'Staravia', 'Quagsire', 'Raticate', 'Pignite'].map(n => mon(n, 27));
    const st = SIM.newBattle(six, normalBugsy(27), { lead: 0 });
    st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(st, SIM.expectedDice());
    const cands = SIM.candidateActions(st, 'p');
    assert(cands.length >= 3, 'a few to check: ' + cands.map(c => c.label).join(', '));
    // as it runs: one clearly behind after a round stops there; the pick played the most battles
    const res = SIM.checkActionsSync(st, cands, { rounds: [6, 6, 12] });
    const ns = res.list.map(x => x.n), most = Math.max(...ns);
    assert(res.list.find(x => x.label === res.pick.label).n === most, 'the pick played the most: ' + ns.join(','));
    assert(res.list.filter(x => x.n === 24).length <= 2, 'at most two get the last round: ' + ns.join(','));
    assert(res.list.every(x => x.pWin >= 0 && x.pWin <= 1 && x.pNoLoss <= x.pWin + 1e-9 && x.expLosses >= 0), 'odds are odds');
    assert(res.battles === ns.reduce((a, b) => a + b, 0), 'battles counted: ' + res.battles);
    // with no early stop, every action plays the first two rounds and exactly two play the last: the best so far and
    // the planner's own pick (or the runner-up)
    const all = SIM.checkActionsSync(st, cands, { rounds: [6, 6, 12], z: 99 });
    const n2 = all.list.map(x => x.n);
    assert(n2.filter(n => n === 24).length === 2 && n2.every(n => n === 24 || n === 12), 'two get the last round: ' + n2.join(','));
  } finally { E.setMode('hardcore', false); }
});

test('check (v99): the leader so far comes back as each round finishes, and the answer is the same with or without it', async () => {
  E.setMode('normal', false);
  try {
    const six = ['Azumarill', 'Ariados', 'Staravia', 'Quagsire', 'Raticate', 'Pignite'].map(n => mon(n, 27));
    const st = SIM.newBattle(six, normalBugsy(27), { lead: 0 });
    st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(st, SIM.expectedDice());
    const cands = SIM.candidateActions(st, 'p', { sure: true });
    const o = { rounds: [4, 4, 8, 8], z: 99, zPick: 1 };
    const seen = [];
    const res = await SIM.checkActions(st, cands, Object.assign({ onRound: r => seen.push(r) }, o));
    assert(seen.length === 3 && seen.every((r, k) => r.partial && r.round === k + 1 && r.pick && r.list.length === cands.length), 'one answer so far after each round but the last: ' + seen.map(r => r.round).join(','));
    assert(seen[0].list.every(x => x.n === 4) && seen[2].list.every(x => x.n === 16), 'each from the battles played so far');
    assert(!res.partial && res.round == null, 'the last answer is the whole one');
    const plain = SIM.checkActionsSync(st, cands, o);
    assert(JSON.stringify(plain) === JSON.stringify(res), 'the same answer without onRound');
  } finally { E.setMode('hardcore', false); }
});

test('replay: moves tied for the AI\'s top score share each try (a three-way tie is a third each)', () => {
  const st = SIM.newBattle([mon('Caterpie', 5, { moves: ['Tackle'] }), mon('Onix', 20)], [mon('Rattata', 20, { moves: ['Tackle', 'Scratch', 'Pound'] })], {});
  st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  SIM.begin(st, SIM.expectedDice());
  st.p.team[0].hp = 1;   // anything knocks it out: all three score the same
  const odds = R.aiOdds(st, 24);
  const ps = [...odds.values()].map(x => x.p);
  assert(odds.size === 3 && ps.every(p => Math.abs(p - 1 / 3) < 1e-9), 'a third each: ' + JSON.stringify([...odds.entries()].map(([k, v]) => [k, v.p])));
});
