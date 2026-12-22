// The scorecard (tools/scorecard.js) and the planner benchmark's boxes (tools/plan_bench.js), on made-up logs with
// every number worked out by hand.
const fs = require('fs'), os = require('os'), path = require('path');
const { test, assert, D } = require('./lib');
const S = require('../tools/scorecard.js');
const P = require('../tools/plan_bench.js');
const moves = S.moveTable(D), eq = (a, b, what) => assert(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const mon = (name, o) => Object.assign({ name, sp: name.replace(/ \(.*/, ''), lv: 20, nat: 'Hardy', ab: null, it: null, mv: ['Tackle'], iv: [31, 31, 31, 31, 31, 31], ev: [0, 0, 0, 0, 0, 0], exact: true }, o);
const turn = (t, o) => Object.assign({ t, secs: 5, start: { p: [{ n: 'Milotic (Fairy/Ground)', hp: 100 }], a: [{ n: 'Onix', hp: 100 }] }, you: ['Milotic (Fairy/Ground): Surf'], shown: 'Use Surf', calls: [{ k: 'pick', rec: 'Use Surf', risk: 0 }] }, o);
const T = 1000000;
const one = { run: 1, key: 'a', fight: 'Brock', mode: 'hardcore', cap: 20, doubles: false, started: T + 60000, ended: T + 120000, result: 'won',
  you: [mon('Milotic (Fairy/Ground)'), mon('Pidgey', { sp: 'Pidgey', it: 'Oran Berry' })], foe: [mon('Onix')],
  faints: [{ name: 'Milotic', turn: 3, cause: 'x' }, { name: 'Sceptile', turn: 2, cause: 'a partner’s' }],
  checks: [{ t: 1, mon: 'Onix', predicted: 'Rock Throw', actual: 'Screech', ok: false, flagged: false }, { t: 2, mon: 'Onix', predicted: 'Rock Throw', actual: 'Rock Throw', ok: true, flagged: false },
    { t: 3, mon: 'Onix', predicted: 'Tackle', actual: 'Rock Throw', ok: false, flagged: true }],
  turns: [turn(1, { calls: [{ k: 'pick', rec: 'Use Surf', risk: 100 }] }), turn(2, { secs: 9, shown: 'Switch to Pidgey', you: ['Milotic (Fairy/Ground): switch to Pidgey'], calls: [{ k: 'pick', rec: 'Switch to Pidgey', risk: 95 }] }), turn(3, { you: ['Milotic (Fairy/Ground): Tackle'], calls: [] })] };
const two = { run: 1, key: 'b', fight: 'Ann', mode: 'hardcore', cap: 20, doubles: true, started: T + 300000, ended: T + 400000, result: 'won', you: [mon('Pidgey')], foe: [mon('Onix')], faints: [],
  checks: [{ t: 1, mon: 'Onix', predicted: 'Rock Slide', actual: 'Rock Slide', ok: true }, { t: 2, mon: 'Onix', predicted: 'Surf', actual: 'Earthquake', ok: false }, { t: 3, mon: 'Onix', predicted: 'Surf', actual: 'Tackle', ok: false }], turns: [turn(1, { secs: 14 })] };
const page = { run: 1, page: 0, ev: [
  { k: 'open', v: 'v1', at: T }, { k: 'lock', f: 'Brock', at: T + 1000 }, { k: 'plan', f: 'Brock', win: 100, clean: 90, at: T + 5000 },
  { k: 'planHarder', f: 'Brock', at: T + 10000 }, { k: 'planKept', f: 'Brock', win: 100, at: T + 40000 },
  { k: 'team', d: ['Pidgey: learned Gust, forgot Tackle', 'Pidgey: to the party'], at: T + 41000 }, { k: 'team', d: ['Pidgey: learned Tackle, forgot Gust'], at: T + 42000 },
  { k: 'card', mode: 'setup', says: '', at: T + 43000 }, { k: 'setup', f: 'Brock', ops: 'dwrt', why: 'done', at: T + 49000 },
  { k: 'open', v: 'v2', at: T + 200000 }, { k: 'lock', f: 'Ann', at: T + 210000 }, { k: 'unlock', f: 'Ann', at: T + 211000 },
  { k: 'lock', f: 'Ann', at: T + 220000 }, { k: 'plan', f: 'Ann', win: 100, clean: 100, at: T + 230000 }] };
test('scorecard: reads, plans, waits, set-ups, risk and faints counted by hand', () => {
  const s = S.score([one, { data: two }, page], { moves }).all;
  eq(s.reads.singles, { n: 3, right: 1, second: 1, miss: 1 }, 'singles'); eq(s.reads.turn1, { n: 1, right: 0, second: 0, miss: 1 }, 'turn 1'); eq(s.reads.status, { n: 1, right: 0, second: 0, miss: 1 }, 'status');
  eq(s.reads.doubles, { n: 3, right: 1, second: 0, miss: 2 }, 'doubles'); eq(s.reads.spread, { called: 3, right: 1, some: 2, used: 2 }, 'spread');
  // the partner's faint isn't yours; a form in brackets is still yours
  eq(s.deaths, { singles: { fights: 1, lost: 1 }, doubles: { fights: 1, lost: 0 } }, 'faints');
  assert(s.plans.singles.n === 1 && s.plans.singles.said === 90 && s.plans.singles.clean === 0 && s.plans.singles.won === 1 && s.plans.singles.buckets['80-94'].n === 1, 'plans: ' + JSON.stringify(s.plans.singles));
  assert(s.plans.doubles.clean === 1 && s.plans.doubles.buckets['100'].n === 1, 'the double’s');
  // Plan 4 s and 10 s; the one left before its answer has none; Think harder apart
  assert(s.waits.n === 2 && s.waits.max === 10 && s.waits.minutes === 0.2 && s.waits.easy.n === 1, 'waits: ' + JSON.stringify(s.waits));
  eq(s.waits.harder, { n: 1, presses: 1, kept: 1, keptMinutes: 0.5 }, 'Think harder');
  assert(s.setups.n === 1 && s.setups.steps === 4 && s.setups.moveSteps === 2 && s.setups.minutes === 0.1 && s.setups.why.done === 1, 'set-ups');
  assert(s.setups.moveChanges === 2 && s.setups.swappedBack === 1, 'swapped back');
  // 100% on Milotic: down on turn 3, within three; 95% on Pidgey, who came in and lived
  eq([s.risk['100'], s.risk['90-99']], [{ n: 1, fainted: 1 }, { n: 1, fainted: 0 }], 'risk');
  eq(s.followed, { n: 3, same: 2 }, 'followed');
});
test('scorecard: by version, by run, and logs exported twice', () => {
  const s = S.score([one, one, Object.assign({}, one, { updated: 5 }), two, page, page], { moves, by: 'version' });
  assert(s.all.fights === 2 && s.by.v1.fights === 1 && s.by.v2.fights === 1, 'one each: ' + Object.keys(s.by));
  assert(S.score([one, two, page], { moves, runs: [2] }).all.fights === 0, 'another run');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-'));
  fs.writeFileSync(path.join(dir, 'a.jsonl'), JSON.stringify({ id: 1, data: one }) + '\n\nnot json\n' + JSON.stringify({ id: 2, data: two })); fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify([page]));
  const L = S.load([dir]); fs.rmSync(dir, { recursive: true });
  assert(L.fights.length === 2 && L.events.length === page.ev.length && L.bad.length === 1, 'files');
});
test('scorecard: against a baseline, only a change outside the noise is better or worse', () => {
  const c = S.compare({ 'a %': { v: 50, n: 1000, up: true }, 'b %': { v: 50, n: 10, up: true }, 'wait s': { v: 10, n: 9, up: false }, old: { v: 1, n: 1 } },
    { 'a %': { v: 60, n: 1000, up: true }, 'b %': { v: 60, n: 10, up: true }, 'wait s': { v: 20, n: 9, up: false }, fresh: { v: 1, n: 1 } });
  eq(c.map(x => x.verdict), ['better', 'same', 'worse', 'gone', 'new'], 'verdicts');
  assert(Object.keys(S.metrics(S.score([one, two, page], { moves }).all)).length > 10, 'numbers to hold it to');
});
test('plan benchmark: a box is who was seen alive before the fight, once each, at its cap', () => {
  const seen = ['Rattata', 'Pidgey', 'Caterpie', 'Weedle', 'Oddish'], early = { run: 1, key: '0', fight: 'Lass', mode: 'hardcore', cap: 12, started: 1, ended: 2, you: seen.map(n => mon(n, { lv: 10 })), foe: [], faints: [{ name: 'Weedle', turn: 1 }], turns: [] };
  const b = Object.assign({}, one, { fight: 'Brock', you: [mon('Raticate'), mon('Zubat', { it: 'Oran Berry' }), mon('Ekans')], faints: [] });
  const B = P.makeBoxes([early, b], { runs: [1], fights: ['Brock'] }, P.engine(path.join(__dirname, '../app')));
  // Rattata evolved: one of them; Weedle had fainted
  assert(B.length === 1 && B[0].specs.map(x => x.label).sort().join() === 'Caterpie,Ekans,Oddish,Pidgey,Raticate,Zubat', JSON.stringify(B.map(x => x.specs.map(y => y.label))));
  assert(B[0].specs.every(x => x.lv === 20 && B[0].moves[x.key].length) && B[0].pool.length === 1 && B[0].team[0].key === 'b0', 'cap, moves, items, boss');
});
