// v128: the player, on the Silph Co. battle with Archer and Ariana: "I can only bring three pokemon and the Brendan AI
// does the other 3." The Coach planned it as six of yours. Now Brendan's team (trainer 55 in the game's own parties) is
// on your side: you bring three, his first leads beside yours, the game's AI plays his, and his faints aren't yours.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D, E, SIM, mon, sid } = require('./lib');
const APP = path.join(__dirname, '../app');

function coachScope() {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="(coach\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  // a copy of the data: fixBossData changes it, and the other tests share theirs
  box.__D = JSON.parse(JSON.stringify(D)); box.__E = E;
  const run = src => vm.runInContext(src, ctx);
  run('D = __D; E = __E; fixBossData(D)');
  return run;
}
const archer = () => D.bosses.findIndex(b => b.id === 53 && b.n === 'Archer' && !b.route);

test('v128 coach: the Silph Co. battle has Brendan on your side, you bring three, and a plan made for six no longer stands', () => {
  const run = coachScope();
  const bi = archer();
  const b = JSON.parse(run(`JSON.stringify(D.bosses[${bi}])`));
  assert(b.dbl && b.with === 'Rocket Admin Ariana' && b.bring === 3, 'a double with Ariana, three of yours: ' + JSON.stringify({ dbl: b.dbl, w: b.with, bring: b.bring }));
  assert(b.ally && b.ally.n === 'Brendan' && b.ally.party.map(m => E.sp(m.s).n).join() === 'Masquerain,Exploud,Sceptile', 'Brendan brings Masquerain, Exploud and Sceptile');
  const fo = JSON.parse(run(`JSON.stringify(fightOpts(${bi}))`));
  assert(fo.doubles && fo.size === 3 && fo.ally.length === 3 && fo.ally.every(m => m.lv === 55 && m.ai === 7 && /^ally\d$/.test(m.key)), 'the battles get his team at Lv 55: ' + JSON.stringify(fo.ally.map(m => [m.key, m.lv])));
  assert(fo.ally[2].it && /Sceptilite/.test(E.itemName(fo.ally[2].it)) && fo.ally[0].ab === 'Intimidate', 'his Sceptile Mega Evolves; Masquerain has Intimidate');
  // another double battle with two trainers on their side and nobody on yours: no partner
  const ann = run(`D.bosses.findIndex(x => x.n === 'Ann' && x.dbl && !x.route)`);
  assert(ann >= 0 && JSON.stringify(JSON.parse(run(`JSON.stringify(fightOpts(${ann}))`))) === '{"doubles":true}', 'Lass Ann and Gentleman Brooks: no partner');
  // a plan of six for this fight (as before v128) doesn't stand; one of three does
  run(`S.roster = 'abcdef'.split('').map((k, i) => ({ key: k, s: ${sid('Pikachu')}, lv: 50, box: i < 3 ? 'party' : 'box' })); S.run = newRun(1);`);
  const fits = n => run(`planFits({ inputs: JSON.stringify(['normal', ${bi}, []]), before: {}, roster: S.roster.map(m => ({ key: m.key })), lineup: [${[...Array(n).keys()]}] })`);
  assert(!fits(6) && fits(3), 'six: plan again; three: it stands');
  assert(run(`planBossOf({ inputs: JSON.stringify(['normal', ${bi}, [1]]) })`) === bi, 'the plan names its fight');
});

test('v128 sim: a partner on your side leads beside yours, its trainer plays it, and its faints aren\'t your losses', () => {
  const bi = archer();
  // the coach's data as the page has it (fixBossData), for their six
  const run = coachScope();
  const team = JSON.parse(run(`JSON.stringify(E.bossTeam(${bi}, 56))`));
  const foes = JSON.parse(run(`JSON.stringify((() => { const b = D.bosses[${bi}]; return (b.np || b.party).map((m, i) => Object.assign({ key: 'b' + i, label: E.sp(m.s).n }, m, { lv: m.lv || 55, nat: m.nat || 0, ab: E.canonAbility(m.ab || E.sp(m.s).a[0]), ai: 7 })); })())`));
  assert(team.length === 3 && foes.length === 6 && foes.filter(m => m.tr === 1).length === 3, 'their six, two trainers');
  const ally = JSON.parse(run(`JSON.stringify(fightOpts(${bi}).ally)`));
  const mine = [mon('Mewtwo', 100, { key: 'm1', moves: ['Psystrike', 'Aura Sphere', 'Ice Beam', 'Flamethrower'] }), mon('Arceus', 100, { key: 'm2', moves: ['Extreme Speed', 'Earthquake', 'Shadow Claw', 'Recover'] }),
    mon('Blissey', 100, { key: 'm3' })];
  const st = SIM.runBattle(mine, foes, { doubles: true, ally, lead: 1, seed: 3, record: true });
  assert(st.p.team.length === 6 && st.p.team.slice(3).every(m => m.spec.partner && m.spec.tr === 1) && st.p.team.slice(0, 3).every(m => m.spec.tr === 0 && !m.spec.partner), 'yours trainer 0, his trainer 1');
  const lead = st.events.find(e => e.type === 'lead');
  assert(lead.pAll.join() === 'm2,ally0', 'your lead (Arceus) beside his first (Masquerain): ' + lead.pAll.join());
  // his never switch by your planner's hand, and only his come in for his slot
  const sw = st.events.filter(e => e.type === 'decide').flatMap(e => e.acts.filter(a => a.side === 'p' && a.a.type === 'switch'));
  assert(sw.every(a => (a.slot === 1) === (st.p.team[a.a.to].spec.tr === 1)), 'each slot is refilled from its own trainer');
  // a weak partner: his go down, yours win cleanly: no losses counted
  const weak = [{ key: 'w0', label: 'Magikarp', s: sid('Magikarp'), lv: 5, nat: 0, ab: 'Swift Swim', mv: E.sp(sid('Magikarp')) ? [D.moves.find(x => x.f === 'Splash').i] : [], ai: 7 }];
  const r = SIM.simulate(mine, foes, { doubles: true, ally: weak, runs: 12, seed: 5 });
  assert(r.wins === 12, 'Mewtwo, Arceus and Blissey at Lv 100 win: ' + r.wins);
  assert(!Object.keys(r.lossBy).includes('w0') && r.noLoss >= 10, 'the Magikarp going down isn\'t a loss of yours: ' + JSON.stringify(r.lossBy) + ' clean ' + r.noLoss);
});

test('v128 sim: the planner picks three of yours and one lead when a partner brings the rest', async () => {
  const run = coachScope();
  const bi = archer();
  const foes = JSON.parse(run(`JSON.stringify((() => { const b = D.bosses[${bi}]; return (b.np || b.party).map((m, i) => Object.assign({ key: 'b' + i, label: E.sp(m.s).n }, m, { lv: m.lv || 55, nat: m.nat || 0, ab: E.canonAbility(m.ab || E.sp(m.s).a[0]), ai: 7 })); })())`));
  const ally = JSON.parse(run(`JSON.stringify(fightOpts(${bi}).ally)`));
  const roster = ['Swampert', 'Gyarados', 'Snorlax', 'Lucario', 'Togekiss'].map((n, i) => mon(n, 56, { key: 'r' + i }));
  const res = await SIM.planFight(roster, foes, { doubles: true, ally, size: 3, screenRuns: 2, leadRuns: 2, finalRuns: 8, passes: 1, ready: false });
  assert(res.ally && res.size === 3 && res.lineup.length === 3, 'three of yours: ' + res.lineup.length);
  assert(typeof res.lead === 'number' && res.lineup.includes(res.lead), 'one lead, one of the three: ' + JSON.stringify(res.lead));
  assert(res.scored.length === 3 && res.odds.runs >= 8, 'the three as scored, with their odds');
  // without a partner the same fight is six of yours (five here) with two leads
  const solo = await SIM.planFight(roster, foes, { doubles: true, screenRuns: 2, leadRuns: 2, finalRuns: 8, passes: 1, ready: false });
  assert(!solo.ally && solo.lineup.length === 5 && [].concat(solo.lead).length === 2, 'no partner: everyone, two leads');
});
