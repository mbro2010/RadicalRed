// Replaying saved battle logs (app/replay.js): a log written the way the live battle writes it, from a simulated
// battle, replays with no mismatches; a changed HP, a move the AI wouldn't pick and a wrong "moved first" are caught.
const { SIM, E, D, test, assert, mon, bossSpecs } = require('./lib');
const R = require('../app/replay.js')(E, SIM);
const short = n => String(n || '').replace(/ \(.*\)$/, '');

/** Play a battle with average luck, as the live battle does, and log it the way the coach/ scripts do (fightHead, turnRecord). */
function logOf(mine, foes, maxTurns) {
  const st0 = SIM.newBattle(mine, foes, { lead: 0, record: true });
  st0.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
  SIM.begin(st0, SIM.expectedDice());
  const team = sd => st0[sd].team.map(m => ({ name: m.name, sp: E.sp(m.spec.s).n, lv: m.spec.lv, nat: (D.natures[m.spec.nat] || {}).n || null, ab: m.ability || null,
    it: m.spec.it ? E.itemName(m.spec.it) : null, mv: m.spec.mv.map(id => E.mv(id).f), hp: m.maxHp, iv: m.spec.iv ? m.spec.iv.slice() : undefined, ev: m.spec.ev ? m.spec.ev.slice() : undefined }));
  const doc = { fight: 'Brock', mode: 'hardcore', wx: null, ai: 7, doubles: false, you: team('p'), foe: team('a'), turns: [] };
  let st = st0;
  while (!st.over && st.turn < maxTurns) {
    const nx = SIM.cloneState(st); nx.policies = st.policies; nx.opts.record = true;
    const before = nx.log.length, evBefore = nx.events.length;
    SIM.playTurn(nx, SIM.expectedDice());
    const evs = nx.events.slice(evBefore), ev = evs.find(e => e.type === 'decide');
    const lab = (sd, a, key) => `${short(st[sd].team.find(m => m.key === key).name)}: ${a.type === 'switch' ? 'switch to ' + short(st[sd].team[a.to].name) : (a.z ? 'Z-' : '') + E.mv(a.id).f}`;
    const hp = sd => nx[sd].team.map(m => (m.fainted ? 0 : Math.round(100 * m.hp / m.maxHp)));
    const t = { t: nx.turn, you: [lab('p', ev.p, ev.pm)], foe: [lab('a', ev.a, ev.am)], pred: [lab('a', ev.a, ev.am)], sim: { p: hp('p'), a: hp('a') }, hp: { p: hp('p'), a: hp('a') },
      out: { p: nx.p.slots.slice(), a: nx.a.slots.slice() }, lines: nx.log.slice(before).map(l => l.text) };
    const moves = evs.filter(e => e.type === 'move');
    if (ev.p.type === 'move' && ev.a.type === 'move' && moves.length) t.first = moves[0].side;
    const status = sd => nx[sd].team.map(m => (m.fainted ? '' : m.status || ''));
    if ([...status('p'), ...status('a')].some(Boolean)) t.status = { p: status('p'), a: status('a') };
    const boosts = sd => SIM.actives(nx, sd).map(m => Object.entries(m.boosts || {}).filter(([, v]) => v).map(([k, v]) => k + (v > 0 ? '+' : '') + v).join(' '));
    const bo = { p: boosts('p'), a: boosts('a') };
    if ([...bo.p, ...bo.a].some(Boolean)) t.boosts = bo;
    doc.turns.push(t);
    st = nx;
  }
  return doc;
}
const brockLog = () => logOf([mon('Wartortle', 22, { moves: ['Water Gun', 'Bite', 'Rapid Spin', 'Withdraw'] }), mon('Pidgeotto', 22, { moves: ['Gust', 'Quick Attack', 'Sand Attack', 'Wing Attack'] }), mon('Mankey', 22, { moves: ['Karate Chop', 'Low Kick', 'Fury Swipes'] })], bossSpecs(414, 16), 40);

test('replay: a battle log replays turn by turn with no mismatches when nothing was off', () => {
  const doc = brockLog();
  assert(doc.turns.length >= 3, 'a few turns: ' + doc.turns.length);
  const r = R.check(doc);
  assert(r.ok && r.turns === doc.turns.length, 'every turn replayed: ' + r.why + ' ' + r.turns + '/' + doc.turns.length);
  assert(r.dmg.n > 0 && r.dmg.ok === r.dmg.n, 'damage inside the range: ' + JSON.stringify(r.dmg.list));
  assert(r.ai.n === r.turns && r.ai.miss === 0, 'the AI would make every move: ' + JSON.stringify(r.ai.list));
  assert(r.order.ok === r.order.n, 'who moved first: ' + JSON.stringify(r.order.list));
  assert(!r.drift.length, 'no drift: ' + JSON.stringify(r.drift));
  assert(/The AI: \d+ of \d+/.test(R.summary(r)) && /Damage: \d+ of \d+/.test(R.summary(r)), R.summary(r));
});
test('replay: a changed HP, a move the AI wouldn\'t pick and the wrong side moving first are caught', () => {
  const doc = brockLog();
  // their Pokemon took far less than the lowest roll on the first turn something hit it (and nothing healed it after)
  const k = doc.turns.findIndex((t, i) => !t.lines.some(l => / restores /.test(l)) && t.hp.a.some((v, j) => v > 0 && v < (i ? doc.turns[i - 1].hp.a[j] : 100)));
  assert(k >= 0, 'a turn where they take damage');
  const j = doc.turns[k].hp.a.findIndex((v, jj) => v > 0 && v < (k ? doc.turns[k - 1].hp.a[jj] : 100));
  const hurt = JSON.parse(JSON.stringify(doc));
  hurt.turns[k].hp.a[j] = Math.min(100, (k ? doc.turns[k - 1].hp.a[j] : 100));
  const r1 = R.check(hurt);
  assert(r1.dmg.list.some(x => x.t === doc.turns[k].t && x.side === 'a' && !x.more), 'took less than the lowest roll: ' + JSON.stringify(r1.dmg.list));
  // the boss did something else on turn 1: one of its moves it never picks there
  const first = doc.turns[0], lead = doc.foe[0], did = first.foe[0].split(': ')[1];
  const other = lead.mv.find(m => m !== did && m !== 'Protect');
  const odd = JSON.parse(JSON.stringify(doc));
  odd.turns[0].foe = [short(lead.name) + ': ' + other];
  odd.turns = odd.turns.slice(0, 1);
  const r2 = R.check(odd);
  assert(r2.ai.n === 1 && r2.ai.top === 0 && r2.ai.list[0].did === other, 'not its first pick: ' + JSON.stringify(r2.ai));
  // the wrong side moving first
  const t = doc.turns.findIndex(x => x.first);
  if (t >= 0) {
    const flip = JSON.parse(JSON.stringify(doc));
    flip.turns[t].first = flip.turns[t].first === 'p' ? 'a' : 'p';
    const r3 = R.check(flip);
    assert(r3.order.ok === r3.order.n - 1 || r3.order.list.length === 0, 'one turn in the wrong order (or a speed tie): ' + JSON.stringify(r3.order));
  }
  assert(R.details(r1).some(l => /went from/.test(l)), 'the mismatch in words: ' + R.details(r1).join(' | '));
});
test('replay: reads actions and the play-by-play (Z-Moves, targets in doubles, misses, critical hits, turns lost)', () => {
  const st = SIM.newBattle([mon('Pikachu', 30, { moves: ['Thunderbolt', 'Quick Attack'] }), mon('Pidgeotto', 30)], [mon('Geodude', 30, { moves: ['Rock Throw'] }), mon('Onix', 30)], { doubles: true });
  assert(R.parseAct(st, 'p', 'Pikachu: Thunderbolt on Geodude').a.target.side === 'a', 'a target in doubles');
  assert(R.parseAct(st, 'p', 'Pikachu: Z-Thunderbolt').a.z === true, 'a Z-Move');
  assert(R.parseAct(st, 'p', 'Pikachu: switch to Pidgeotto').a.to === 1, 'a switch');
  assert(R.parseAct(st, 'p', 'Pikachu: Hyper Mega Blast').a === null, 'an unknown move');
  const oc = R.outcomesOf(['Your Pikachu uses Thunderbolt', 'A critical hit!', "Geodude's attack misses Pikachu", 'Onix is paralyzed! It can\'t move!', 'Pidgeotto flinched and couldn\'t move!']);
  assert(oc.get('Pikachu') === 'crit' && oc.get('Geodude') === 'miss' && oc.get('Onix') === 'par' && oc.get('Pidgeotto') === 'flinch', JSON.stringify([...oc]));
});
