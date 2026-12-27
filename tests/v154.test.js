// v154: what finished runs teach (coach/learn.js): the Coach's own runs, and yours. Made-up runs only.
const { test, assert } = require('./lib');
const { nextPage } = require('./page');
const J = JSON.stringify;
/** A page with these records on the Coach's list and on yours; TID: a trainer with one team, MON one of its Pokémon. */
function page(coach, you) {
  const p = nextPage();
  p.box.L1 = JSON.stringify({ v: 1, runs: coach || [] }); p.box.L2 = JSON.stringify({ v: 1, runs: you || [] });
  p.run('S.run.mode = "normal"; localStorage.setItem(LRN.KEY + "coach", L1); localStorage.setItem(LRN.KEY + "you", L2); LRN.cache = null');
  return p;
}
const fight = (o, mv) => Object.assign({ tid: 104, n: 'Sammy', md: 'normal', cap: 15, won: true, at: 1, six: [], fell: [], mv: mv || {} }, o);
const runOf = (i, fights, more) => Object.assign({ id: 'coach-' + i, src: 'coach', no: i, at: 100 + i, v: 'x', res: 'brock', end: null, fights, snags: [], got: [] }, more);
const missed = { grubbin: { 'Bug Bite': [1, 0, 0], Tackle: [0, 1, 0] } }, right = { grubbin: { Tackle: [0, 0, 2] } }, wrongly = { grubbin: { 'Bug Bite': [0, 2, 0], Tackle: [2, 0, 0] } };

test('v154 lessons: a habit reaches your coach after three of the Coach\'s runs, not two, and lightly', () => {
  assert(page([1, 2].map(i => runOf(i, [fight({}, missed)]))).run('habitTally("normal", 104, "Grubbin")') === null, 'two runs: noted only');
  const p = page([1, 2, 3].map(i => runOf(i, [fight({}, missed)])));
  assert(J(p.run('habitTally("normal", 104, "Grubbin")')) === J({ 'Bug Bite': 2 }), J(p.run('habitTally("normal", 104, "Grubbin")')));
  p.run('noteHabit("normal", 104, "Grubbin", "Bug Bite"); noteHabit("normal", 104, "Grubbin", "Bug Bite"); noteHabit("normal", 104, "Grubbin", "Bug Bite")');
  assert(p.run('habitTally("normal", 104, "Grubbin")')['Bug Bite'] === 3, 'the larger of the two, not the sum');
  assert(p.run('S.run.memo.habits["normal:104"].grubbin["Bug Bite"]') === 3, 'your own memory isn\'t written to');
});
test('v154 lessons: a later run undoes one; the same run twice, or your own, doesn\'t make three', () => {
  const three = [1, 2, 3].map(i => runOf(i, [fight({}, missed)]));
  assert(page(three.concat([4, 5].map(i => runOf(i, [fight({}, wrongly)])))).run('habitTally("normal", 104, "Grubbin")') === null, 'expected wrongly more often than it came: gone');
  assert(page(three.slice(0, 2).concat(three[1])).run('habitTally("normal", 104, "Grubbin")') === null);
  assert(page(three.slice(0, 2), [Object.assign({}, three[2], { id: 'you-9', src: 'you' })]).run('habitTally("normal", 104, "Grubbin")') === null, 'yours are in your coach\'s memory already');
});
test('v154 lessons: dropping one takes it out of the predictions and the card', () => {
  const p = page([1, 2, 3].map(i => runOf(i, [fight({ fell: [['Pidgey', 'Grubbin\'s Bug Bite']] }, missed)])));
  assert(/From the Coach’s own runs/.test(p.run('lrnCardHTML()')) && p.run('lrnList().length') === 2, p.run('lrnCardHTML()'));
  assert(/took Pokémon in 3 of 3/.test(p.run('lrnLine({ id: 104 })')), p.run('lrnLine({ id: 104 })'));
  p.run('memoOf().lrnOff = Object.fromEntries(lrnList().map(x => [x.key, 1]))');
  assert(p.run('lrnCardHTML()') === '' && p.run('lrnLine({ id: 104 })') === '' && p.run('habitTally("normal", 104, "Grubbin")') === null);
  assert(page([]).run('lrnCardHTML()') === '', 'nothing learned: no card');
});
test('v154 records: a fight in short, wild ones and trials left out', () => {
  const p = page(); p.box.f = { tid: 104, fight: 'Sammy', mode: 'normal', result: 'won', started: 5, you: [{ sp: 'Pidgey' }], faints: [{ name: 'Pidgey', cause: 'Grubbin\'s Bug Bite' }],
    checks: [{ mon: 'Grubbin', predicted: 'Tackle', actual: 'Bug Bite', ok: false }, { mon: 'Grubbin', predicted: 'Bug Bite', actual: 'Bug Bite', ok: true }] };
  const x = p.run('lrnFight(f)'); assert(J(x.mv) === J({ grubbin: { 'Bug Bite': [1, 0, 1], Tackle: [0, 1, 0] } }) && x.won && J(x.six) === '["Pidgey"]' && x.fell[0][1] === 'Grubbin\'s Bug Bite', J(x));
  assert(p.run('lrnFight(Object.assign({}, f, { tid: null }))') === null && p.run('lrnFight(Object.assign({}, f, { trial: true }))') === null);
});
test('v154 records: each page writes only its own list, the newest sixty', () => {
  const p = page([runOf(1, [fight({}, missed)])]), was = p.run('localStorage.getItem(LRN.KEY + "coach")');
  p.box.many = Array.from({ length: 70 }, (_, i) => Object.assign(runOf(i, []), { id: 'you-' + i, src: 'you' })); p.run('lrnWrite(many)');
  assert(p.run('localStorage.getItem(LRN.KEY + "coach")') === was); const r = p.run('lrnRead("you")'); assert(r.length === 60 && r[0].id === 'you-69', r.length);
  p.run('localStorage.setItem(LRN.KEY + "coach", "{broken")'); p.run('LRN.cache = null'); assert(p.run('lrnRuns().length') === 60, 'a broken list is no list');
});
test('v154 account: records go both ways once, and nothing of the Coach\'s page is written', async () => {
  const p = page([runOf(1, [fight({}, missed)])]), docs = new Map([['coach-7', { at: 107, rec: J(runOf(7, [fight({}, missed)])) }]]), sets = []; p.box.docs = docs; p.box.sets = sets;
  p.run(`col = { orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...docs].map(([id, b]) => ({ id, data: () => b })) }) }) }), doc: id => ({ set: async b => { sets.push(id); docs.set(id, b); } }) };
    store.mode = 'db'; store.col = { doc: () => ({ collection: () => col }) }; S.example = false`);
  await p.run('lrnSync()'); assert(J(sets) === '["coach-1"]', J(sets)); assert(J(p.run('lrnRead("you").map(r => r.id)')) === '["coach-7"]');
  assert(p.run('lrnRuns().length') === 2 && p.run('lrnRead("coach").length') === 1);
  await p.run('lrnSync()'); assert(sets.length === 1, 'the second time: nothing to send');
});
test('v154 planner: a six that won before is only where the longer search starts, most of it still here', () => {
  const p = page([runOf(1, [fight({ six: ['Pidgey', 'Rattata', 'Caterpie', 'Weedle', 'Ekans', 'Pikachu'] })]), runOf(2, [fight({ six: ['Zubat'], won: false, fell: [['a', 'b']] })]), runOf(3, [])]);
  p.run('id = n => D.species.find(x => x && x.n === n).i; R = ["Zubat", "Ekans", "Pidgey", "Oddish", "Weedle", "Paras", "Rattata", "Diglett"].map(n => ({ s: id(n) }))');
  assert(J(p.run('lrnTeam("normal", 104, R, 6)')) === '[2,6,4,1,0,3]', J(p.run('lrnTeam("normal", 104, R, 6)')));
  assert(p.run('lrnTeam("normal", 104, R.slice(0, 6), 6)') === null, 'no bench: nothing to choose'); assert(p.run('lrnTeam("normal", 104, R.slice(3).concat(R.slice(0, 2)), 6)') === null, 'too few of them here');
});
