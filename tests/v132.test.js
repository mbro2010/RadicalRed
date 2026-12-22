// v132: beating a boss the run can still prepare for. The pre-boss check leads with the Pokémon that's first in the
// game's party (the run's records are in catch order, and a six that wins 62% was shown as 32%) and waits for the set-up
// to finish; a partner trainer's Pokémon stay out of the run; gifts and hatched eggs are their area's encounter; only
// places you can reach count; under 75% the Coach says not to fight yet and what to fix first; and what you can still
// catch is played out in the whole fight.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D, E, SIM, sid, mon } = require('./lib');
const createFlow = require('../app/flow.js');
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
  box.__D = JSON.parse(JSON.stringify(D)); box.__E = E;
  const run = src => vm.runInContext(src, ctx);
  run(`D = __D; E = __E; fixBossData(D); store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); paintSoon = () => {}; keepPlan = () => {}; LIVE = { bornOf: g => g.born || null, loans: () => ({ keys: new Set(), byMap: new Map(), trs: new Set() }), lentSet: () => false }`);
  return run;
}
const three = `S.roster = [{ key: 'a', pid: 1, s: ${sid('Pikachu')}, lv: 50, nat: 0, it: null, mv: [], box: 'party' }, { key: 'b', pid: 2, s: ${sid('Snorlax')}, lv: 50, nat: 0, it: null, mv: [], box: 'party' },
  { key: 'c', pid: 3, s: ${sid('Gengar')}, lv: 50, nat: 0, it: null, mv: [], box: 'party' }];
  var __R = { lineup: [0, 1, 2], roster: [{ key: 'a' }, { key: 'b' }, { key: 'c' }], lead: 1, script: null, grid: [[], [], []], before: {}, setupBy: {}, scored: [], odds: { pWin: 0.8, pNoLoss: 0.5, runs: 200, causes: {} } };`;

test('v132 check: the six go in as the game has them, the first in its party leading; with no game up, the plan’s lead', () => {
  const run = coachScope();
  run(three);
  run(`GL.party = [{ pid: 3 }, { pid: 1 }, { pid: 2 }]`);
  assert(run(`realSpecs(__R).map(x => x.key).join()`) === 'c,a,b', 'the game’s order: ' + run(`realSpecs(__R).map(x => x.key).join()`));
  run(`GL.party = []`);
  assert(run(`realSpecs(__R)[0].key`) === 'b', 'no game: the plan’s lead first');
});
test('v132 check: half set up isn’t played again', () => {
  const run = coachScope();
  run(three);
  run(`GL.party = [{ pid: 3, s: 1, lv: 50 }, { pid: 1, s: 1, lv: 50 }, { pid: 2, s: 1, lv: 50 }]`);
  assert(run('setupLeft(__R)'), 'the lead still to put first');
  run(`GL.party = [GL.party[2], GL.party[0], GL.party[1]]`);
  assert(!run('setupLeft(__R)'), 'all set up: ' + run('JSON.stringify(prepItems(__R))'));
});
test('v132 hold off: under 75% the Coach says so and names what to fix first', () => {
  const run = coachScope();
  assert(run('holdOff(0.74) && holdOff(0.68) && !holdOff(0.75) && !holdOff(0.79)'), 'the cut-off');
  run(three);
  run(`catchJob = () => ({}); bestCatch = () => null; planDiffs = () => []; __R.odds = { pWin: 0.6, pNoLoss: 0.1, runs: 200, causes: { "Pikachu: Garchomp's Earthquake": 40, "Gengar: Garchomp's Earthquake (critical hit)": 9, 'Snorlax: Stealth Rock': 12 } }`);
  assert(run('fixFirst(__R, 0)') === "First: find an answer to Garchomp's Earthquake, which beats you most", run('fixFirst(__R, 0)'));
  run(`bestCatch = () => ({ name: 'Poliwag', where: 'Celadon City · Good Rod 60%', win: 0.78 })`);
  assert(/^First: get a Poliwag \(Celadon City · Good Rod 60%\): 78% with it$/.test(run('fixFirst(__R, 0)')), run('fixFirst(__R, 0)'));
  run(`bestCatch = (bi, free) => (free ? { name: 'Poliwag', where: 'Good Rod', win: 0.7 } : { name: 'Gible', where: 'Game Corner, $100,000', win: 0.8, cost: 100000 })`);
  assert(run('fixFirst(__R, 0)') === 'First: get a Gible (Game Corner, $100,000): 80% with it, or a Poliwag (Good Rod): 70% with it', run('fixFirst(__R, 0)'));
  run(`bestCatch = () => ({ name: 'Poliwag', where: 'Good Rod', win: 0.55 })`);
  assert(/^First: find an answer/.test(run('fixFirst(__R, 0)')), 'a catch that wins less than now isn’t offered');
});
test('v132 partner: Brendan’s three in the party’s last places never join the run, and ones logged before come off', () => {
  const run = coachScope();
  run(`GL.party = [{ pid: 1 }, null, null, { pid: 91, s: ${sid('Sceptile')}, lv: 55, mv: [1] }].map(x => x || { pid: 5 }); S.roster = [{ key: 'a', pid: 1 }]; GL.battle = { t: { b: D.bosses.find(b => b.ally) } }`);
  assert(run('isPartnerMon(GL.party[3]) && !isPartnerMon(GL.party[0]) && !isLoaner(GL.party[3])'), 'the fourth is his, yours is yours, and it isn’t a trial');
  run('GL.battle = null');
  assert(run('isPartnerMon(GL.party[3])') && !run('isPartnerMon({ pid: 77, s: 1, lv: 9, mv: [2] })'), 'still known after the battle; a new one of yours isn’t');
  run(`const al = D.bosses.find(b => b.ally).ally.party[0]; S.roster = [{ key: 'x', pid: 50, s: al.s, lv: al.lv, mv: al.mv.slice(), met: 'Pewter City (gift)', box: 'box' }, { key: 'y', pid: 51, s: al.s, lv: 20, mv: al.mv.slice(), met: 'Route 1', box: 'box' }]; dropLoaners()`);
  assert(run(`S.roster.map(r => r.key).join()`) === 'y', 'his Masquerain logged as a gift comes off; yours stays');
});
test('v132 encounters: a gift counts where you got it, an egg where it hatched; one already logged stands, and Undo holds', () => {
  const run = coachScope();
  // 0x5E: Celadon City, 0x62: Saffron City (the game's map sections); 0xFE: a trade
  run(`S.run.enc = { 'Celadon City': { s: 1, r: 'caught', key: 'q' } };
    S.roster = [{ key: 'g', pid: 1, s: 4, met: 'Celadon City (gift)', born: [9, 0x5E, 5, 4] }, { key: 'e', pid: 2, s: 7, met: 'Celadon City (gift)', born: [9, 0x62, 0, 4] },
      { key: 't', pid: 3, s: 1, met: 'Route 4 (gift)', born: [9, 0xFE, 5, 4] }, { key: 'o', pid: 4, s: 1, met: 'Route 5 (gift)' }]; reconcileEnc()`);
  const enc = JSON.parse(run('JSON.stringify(S.run.enc)'));
  assert(enc['Celadon City'].key === 'q' && enc['Saffron City'].key === 'e' && Object.keys(enc).length === 2, JSON.stringify(enc));
  run('GL.notes[0].undo(); reconcileEnc()');
  assert(!run(`S.run.enc['Saffron City']`), 'undone: not logged again');
  run(`GL.area = 'Pewter City'`);
  assert(run(`metFor({ pid: 9, s: 1, born: [9, 0x62, 0, 4] }, false)`) === 'Saffron City (gift)', 'the game’s own place names it');
});
test('v132 sources: before Silph Co. no place that opens after it, no Super Rod, and no gift from an area already used', () => {
  const F = createFlow(D);
  const g = F.groupOf(D.bosses.findIndex(b => b.id === 349 && !b.route)), k = F.steps.find(s => s.kind === 'fight' && s.g === g).k;
  const a = F.sourcesBefore(k, { beaten: [], enc: {} });
  for (const n of ['Fuchsia City', 'Route 14', 'Route 15', 'Route 19', 'Safari Zone']) assert(!a.areas.has(n), n + ' isn’t open yet');
  for (const n of ['Celadon City', 'Route 5', 'Route 12']) assert(a.areas.has(n), n + ' is');
  const all = [...a.species.values()].flat();
  assert(!all.some(x => x.how === 'Super Rod') && all.some(x => x.how === 'Good Rod' && x.area === 'Celadon City'), 'rods');
  assert(all.some(x => x.how === 'gift' && x.area === 'Celadon City'), 'a Celadon gift');
  const prizes = all.filter(x => x.how === 'prize');
  assert(prizes.length === 15 && prizes.every(x => x.cost === 100000 && x.area === 'Celadon City') && !(a.species.get(sid('Larvitar')) || []).some(x => x.how === 'gift'), 'the Game Corner’s 15, each with its price: ' + prizes.length);
  const erika = F.steps.find(s => s.kind === 'fight' && s.g.members.some(i => D.bosses[i].id === 417)).k;
  assert(![...F.sourcesBefore(erika, { beaten: [], enc: {} }).species.values()].flat().some(x => x.how === 'prize'), 'none before Erika');
  const b = [...F.sourcesBefore(k, { beaten: [], enc: { 'Celadon City': { r: 'caught' } } }).species.values()].flat();
  assert(!b.some(x => x.area === 'Celadon City' && x.how !== 'egg'), 'Celadon used: no gift or fishing there');
});
test('v132 catches: the one that turns the fight comes out ahead, on fresh battles', async () => {
  const m = (key, n, lv, moves) => mon(n, lv, { key, moves });
  const six = ['a', 'b'].map(k => m(k, 'Rattata', 20, ['Tackle'])), team = [m('t', 'Onix', 30, ['Rock Throw'])];
  const input = { six, lead: 0, team, cands: [{ id: 1, specs: [m('p', 'Pidgey', 20, ['Gust'])] }, { id: 2, specs: [m('s', 'Vaporeon', 40, ['Water Gun', 'Surf'])] }] };
  const r = await SIM.catchOdds(input, { runs: 40, top: 2 }), again = await SIM.catchOdds(input, { runs: 40, top: 2 });
  assert(r.rows[0].id === 2 && r.rows[0].win > 0.9 && r.base.win < 0.1, JSON.stringify(r));
  assert(JSON.stringify(r) === JSON.stringify(again), 'the same dice, the same answer');
});
test('v132 plan: one that wins too rarely is searched again on other dice; a good one costs nothing more', async () => {
  const roster = ['Rattata', 'Pidgey', 'Caterpie', 'Weedle', 'Zubat', 'Oddish', 'Ekans'].map((n, i) => mon(n, 12, { key: 'r' + i }));
  const easy = [mon('Magikarp', 5, { key: 't' })], hard = [mon('Tyranitar', 60, { key: 't' })], o = { screenRuns: 2, leadRuns: 2, finalRuns: 8, passes: 1 };
  const e1 = await SIM.planFight(roster, easy, o), e2 = await SIM.planFightTwice(roster, easy, Object.assign({ again: 0.75 }, o));
  assert(e1.odds.pWin >= 0.75 && JSON.stringify(e1) === JSON.stringify(e2), 'the same plan, the same battles: ' + e1.battles + ' / ' + e2.battles);
  const h1 = await SIM.planFight(roster, hard, o), h2 = await SIM.planFightTwice(roster, hard, Object.assign({ again: 0.75 }, o));
  assert(h1.odds.pWin < 0.75 && h2.battles > h1.battles && h2.lineup.length === 6 && !h2.kept && !h2.keptVs, 'searched twice, no word of a plan you never had: ' + h1.battles + ' / ' + h2.battles);
});
