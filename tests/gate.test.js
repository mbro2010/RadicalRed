// The gate (tools/gate.js): its verdicts on made-up numbers, and a made-up set run on the app as it is.
const fs = require('fs'), os = require('os'), path = require('path');
const { test, assert, mon, mid } = require('./lib');
const G = require('../tools/gate.js');
const APP = path.join(__dirname, '../app');
// its own copy of the engine: setting up a saved position sets the difficulty, and the tests after this one share lib's
const X = require('../tools/plan_bench.js').engine(APP), { SIM } = X;
const eq = (a, b, what) => assert(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);

/** A made-up fight a few turns in: HP, a status, boosts, hazards, a fainted Pokémon and a second one out. */
function midway() {
  const you = [mon('Pikachu', 20, { moves: ['Thunder Shock', 'Quick Attack'] }), mon('Geodude', 20, { moves: ['Rock Throw', 'Tackle'] }), mon('Oddish', 20, { moves: ['Absorb'] })];
  const foe = [mon('Pidgey', 18, { moves: ['Gust', 'Tackle'] }), mon('Zubat', 18, { moves: ['Bite', 'Astonish'] })];
  const st = SIM.newBattle(you, foe, { lead: 1 }); st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() }; SIM.begin(st, SIM.mulberry32(1));
  st.turn = 4; st.p.hazards.sr = 1; st.a.active = 1;
  const [, geo, odd] = st.p.team; geo.hp = Math.round(geo.maxHp * 0.6); geo.status = 'par'; geo.boosts.atk = -1; odd.hp = 0; odd.fainted = true; st.a.team[0].hp = 0; st.a.team[0].fainted = true;
  return st;
}

test('gate: a saved position comes back as it was', () => {
  const st = midway(), pos = JSON.parse(JSON.stringify(G.snapshot(st, { mode: 'normal' }))), b = G.restore(pos, X);
  eq([b.turn, b.p.active, b.a.active, b.p.hazards.sr], [4, 1, 1, 1], 'turn, who is out, rocks');
  for (const sd of ['p', 'a']) eq(b[sd].team.map(m => [m.name, m.hp, m.status, m.fainted, m.boosts.atk]), st[sd].team.map(m => [m.name, m.hp, m.status, m.fainted, m.boosts.atk]), sd);
  eq(b.policies.p.evaluate(b, 'p').map(x => [x.label, x.risk]), st.policies.p.evaluate(st, 'p').map(x => [x.label, x.risk]), 'and the planner reads it the same');
  eq(G.actionsOf(b, X).map(a => a.label), ['Use Rock Throw', 'Use Tackle', 'Switch to Pikachu'], 'every action, not the fainted one');
});

test('gate: a foe\'s surprises so far are read by the version being graded', () => {
  const pos = G.snapshot(midway(), { mode: 'normal', checks: [{ mon: 'Zubat', actual: 'Bite', ok: false }] });
  eq(G.restore(pos, X).a.team[1].habit, SIM.habitFrom(pos.checks, 'Zubat', [mid('Bite'), mid('Astonish')]), 'the habit');
});

test('gate: what blocks and what doesn\'t', () => {
  eq([['known', false, false], ['known', false, true], ['known', true, false], ['fixed', true, true], ['fixed', false, false], ['fixed', true, false]].map(x => G.caseVerdict(...x)),
    ['known', 'now right', 'BLOCKS', 'ok', 'BLOCKS', 'BLOCKS'], 'cases');
  eq([[-0.05, 0.01], [-0.05, 0.04], [-0.005, 0], [0.05, 0.01], [0, 0]].map(([d, se]) => G.beyond(d, se, 0.01)), ['worse', 'same', 'same', 'better', 'same'], 'differences');
});

test('gate: play data can\'t go in the repository', () => {
  assert(G.inRepo(path.join(__dirname, 'set')) && G.inRepo('.') === !path.relative(path.join(__dirname, '..'), process.cwd()).startsWith('..'), 'a folder in it');
  assert(!G.inRepo(os.tmpdir()), 'one outside it');
});

test('gate: a made-up set, run on the app against a worse copy of it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-')), bad = path.join(dir, 'app'), set = path.join(dir, 'set');
  try {
    fs.mkdirSync(set); fs.cpSync(APP, bad, { recursive: true, filter: f => !/sprites/.test(f) });
    // the worse copy: its check throws away the planner's options and always takes the weakest attack it knows
    const f = path.join(bad, 'sim.js'), src = fs.readFileSync(f, 'utf8'), cut = src.replace('function candidateActions(st, side, opts) {', 'function candidateActions(st, side, opts) { if (opts && opts.sure) { const id = act(st, side || "p").moves.slice().sort((a, b) => (meta(a).bp || 0) - (meta(b).bp || 0))[0]; return [{ type: "move", id, z: false, key: "m:" + id, label: meta(id).name }]; }');
    assert(cut !== src, 'the copy is changed'); fs.writeFileSync(f, cut);
    const you = [mon('Pikachu', 20, { moves: ['Growl', 'Thunderbolt'] })], foe = [mon('Gyarados', 20, { moves: ['Bite'] })];
    const st = SIM.newBattle(you, foe, { lead: 0 }); st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() }; SIM.begin(st, SIM.mulberry32(1));
    const pos = G.snapshot(st, { mode: 'normal' });
    fs.writeFileSync(path.join(set, 'cases.json'), JSON.stringify([{ id: 'the strong move', kind: 'turn', status: 'fixed', by: 'win', tries: 2, pos }]));
    fs.writeFileSync(path.join(set, 'turns.json'), JSON.stringify([{ id: 'one', held: false, pos }, { id: 'two', held: true, pos }]));
    const o = { live: APP, now: bad, tries: 2, lanes: 2, log: () => {} };
    const r = await G.run(set, o);
    eq(r.blocks, ['case: the strong move', 'turn: one'], 'the worse copy is stopped');
    eq([r.turns.n, r.turns.worse], [1, 1], 'the held back turn wasn\'t looked at');
    // a change to the page alone: its picks are the same, but what the page says is still checked on both
    const pg = path.join(dir, 'page'), sig = path.join(pg, 'next/signal.js'); fs.cpSync(APP, pg, { recursive: true, filter: f => !/sprites/.test(f) });
    fs.writeFileSync(path.join(set, 'cases.json'), JSON.stringify([{ id: 'card', kind: 'card', status: 'known', win: 1, clean: 0.72 }]));
    fs.writeFileSync(sig, fs.readFileSync(sig, 'utf8').replace('top = !hold && clean != null', 'top = false'));   // as before v141, the live side here
    eq((await G.run(set, Object.assign({}, o, { live: pg, now: APP, parts: ['cases'] }))).cases[0].verdict, 'now right', 'a page-only change');
    fs.writeFileSync(path.join(set, 'cases.json'), JSON.stringify([{ id: 'the strong move', kind: 'turn', status: 'fixed', by: 'win', tries: 2, pos }]));
    const same = await G.run(set, Object.assign({}, o, { now: APP }));
    eq([same.blocks, same.turns.changed, same.cases[0].verdict], [[], 0, 'ok'], 'the app against itself passes');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('gate: a turn where one couldn\'t act doesn\'t end the replay; a position that isn\'t as logged is left out', () => {
  const sheet = (n, hp, mv) => ({ name: n, sp: n, lv: 20, nat: 'Hardy', ab: null, it: null, mv, hp });
  const st = (p, a) => ({ p: [{ n: 'Geodude', hp: p }], a: [{ n: 'Pidgey', hp: a }] }), hp = (p, a) => ({ p: [p], a: [a] }), out = { p: [0], a: [0] };
  const geo = mon('Geodude', 20, { moves: ['Tackle'] }), doc = { fight: 'Made up', mode: 'normal', wx: null, ai: 7, doubles: false, checks: [],
    you: [sheet('Geodude', SIM.makeMon(geo).maxHp, ['Tackle'])], foe: [sheet('Pidgey', SIM.makeMon(mon('Pidgey', 20, { moves: ['Tackle'] })).maxHp, ['Tackle'])],
    turns: [{ t: 1, you: ['Geodude: Tackle'], foe: [], start: st(100, 100), hp: hp(100, 70), out }, { t: 2, you: ['Geodude: Tackle'], foe: ['Pidgey: Tackle'], start: st(100, 70), hp: hp(95, 40), out },
      { t: 3, you: ['Geodude: Tackle'], foe: ['Pidgey: Tackle'], start: st(95, 90), hp: hp(90, 10), out }] };
  const r = G.positionsOf(doc, X);
  eq([r.list.map(p => p.snap.top.turn + 1), r.all], [[1, 2], 3], 'turns 1 and 2, not 3, whose HP isn\'t the log\'s: ' + r.why);
});
test('gate: the stat stages the log writes at a turn\'s start are in the position', () => {
  const start = (b, c) => ({ p: [{ n: 'Geodude', hp: 100, b }], a: [{ n: 'Pidgey', hp: 100, b: c }] }), hp = { p: [100], a: [100] }, out = { p: [0], a: [0] };
  const spec = (name, lv, mv) => { const m = mon(name, lv, { moves: mv }); return { name, sp: name, lv, nat: 'Hardy', ab: m.ab, it: null, mv, hp: 40, iv: [31, 31, 31, 31, 31, 31], ev: [0, 0, 0, 0, 0, 0], exact: true }; };
  const t = (n, s) => ({ t: n, you: ['Geodude: Splash'], foe: ['Pidgey: Splash'], start: s, hp, out });
  const doc = { fight: 'Made up', mode: 'normal', you: [spec('Geodude', 15, ['Tackle', 'Splash'])], foe: [spec('Pidgey', 15, ['Tackle', 'Splash'])], turns: [t(1, start()), t(2, start('+2 Def, -1 Spe', '-1 Atk')), t(3, start())] };
  const b = G.positionsOf(doc, X).list.map(p => [p.snap.p.team[0].boosts, p.snap.a.team[0].boosts]);
  eq([b[0][1].atk, b[1][0].def, b[1][0].spe, b[1][1].atk, b[2][1].atk], [0, 2, -1, -1, 0], 'as each turn began');
});
