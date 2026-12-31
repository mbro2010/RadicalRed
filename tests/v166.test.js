// v166: Coach plays' runs copied to the account, apart from yours (coach/archive.js), and learning from one lost run (learn.js). Made-up runs only.
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const { nextPage } = require('./page');
const J = JSON.stringify;
/** An outbox and an account to write to, both in memory: every write to the account is noted. */
const FAKE = `box1 = new Map(); wrote = []; acct = new Map([['run', { mine: 1 }], ['logs/fights/a', { mine: 1 }]]); refuse = null;
  arcStep = async (how, act) => { const r = act({ put: d => { box1.set(d.id, d); }, getAll: () => ({ result: [...box1.values()] }), delete: id => box1.delete(id), get: id => { const g = { result: box1.get(id) }; Promise.resolve().then(() => g.onsuccess()); return g; } }); await null; await null; return r ? r.result : undefined; };
  snapOf = l => ({ docs: l.map(([k, v]) => ({ id: k, data: () => v })) });
  colOf = p => ({ doc: id => ({ set: async b => { if (refuse && refuse(id)) throw { code: 'invalid_argument' }; wrote.push(p + '/' + id); acct.set(p + '/' + id, b); }, delete: async () => { wrote.push('-' + p + '/' + id); acct.delete(p + '/' + id); } }),
    where: (f, o, v) => ({ get: async () => snapOf([...acct].filter(([k, b]) => k.startsWith(p + '/') && b[f] === v).map(([k, b]) => [k.slice(p.length + 1), b])) }) });
  accountReal = async () => ({ writable: true, id: 'me', db: { collection: colOf } });`;
const AT = 'data/users/me/logs/coachruns/';
const log = (tid, o) => Object.assign({ key: 'k' + tid + '-' + (o && o.started || 5), run: 1, tid, fight: 'X' + tid, mode: 'normal', result: 'won', started: 5, you: [{ sp: 'Pidgey' }], foe: [], turns: [], faints: [], checks: [] }, o);

test('v166 account: a run, its battles and its log go to a collection of their own, and nothing else is written', async () => {
  const run = bot(); run(FAKE); run(`S.run.started = 100; S.roster = [{ s: 158, lv: 5, box: 'party', key: 'a' }]; f1 = ${J(log(104))}`);
  await run('arcFight(f1)'); await run('arcRun()'); run('arcLog(1, 0, { run: 1, page: 0, ev: [{ k: "x" }] })'); await run('Promise.resolve()'); await run('arcSend()');
  const ids = run('wrote.slice().sort().join()'); assert(ids === [AT + 'c100', AT + 'c100-f-k104-5', AT + 'c100-l-0'].join(), ids);
  assert(run('box1.size') === 0 && run('ARC.state') === 'saved');
  assert(run('acct.get("run").mine === 1 && acct.get("logs/fights/a").mine === 1'));
});
test('v166 account: what couldn\'t be sent waits in this browser, and one it won\'t take doesn\'t hold up the rest', async () => {
  const run = bot(); run(FAKE); run(`S.run.started = 100; f1 = ${J(log(104))}; f2 = ${J(log(105))}; ok = accountReal; accountReal = async () => ({ writable: false })`);
  await run('arcFight(f1)'); await run('arcFight(f2)'); await run('arcSend()'); assert(run('box1.size') === 2 && run('wrote.length') === 0 && run('ARC.state') === 'waits');
  run('accountReal = ok; refuse = id => /k104/.test(id)'); await run('arcSend()');
  assert(run('wrote.join()') === AT + 'c100-f-k105-5' && run('box1.size') === 1, run('wrote.join()'));
});
test('v166 account: past the newest runs only the first document stays, and only this collection is touched', async () => {
  const run = bot(); run(FAKE); run(`ARC.KEEP = 2; for (let i = 1; i <= 3; i++) { acct.set('${AT}c' + i, { kind: 'run', rid: 'c' + i, started: i }); acct.set('${AT}c' + i + '-f-1', { kind: 'fight', rid: 'c' + i }); }`);
  await run(`arcTrim(colOf('${AT.slice(0, -1)}'))`);
  assert(run('wrote.join()') === `-${AT}c1-f-1,${AT}c1`, run('wrote.join()')); assert(run(`acct.get('${AT}c1').trimmed`) === true);
});
test('v166 account: what this browser still has of an earlier run goes too, once, from either page', async () => {
  for (const pg of [nextPage({ COACH_PLAYS: true }), nextPage()]) {
    pg.run(FAKE); pg.box.V = J({ roster: [], run: { no: 2, started: 900, beaten: [3] }, history: [{ id: 'h', no: 1, started: 100, ended: 800, result: 'wipe', endedAt: 'X9' }] }); pg.box.F = J([log(9, { result: 'lost', started: 700 }), log(8, { run: 7, started: 700 })]);
    pg.run(`localStorage.setItem('rrcoach:plays', V); localStorage.setItem('rrcoach:plays:fights', F); localStorage.setItem('rrcoach:plays:runlog:run-1-0', '{"run":1,"page":0,"ev":[]}')`);
    const before = J(pg.kept); await pg.run('arcOld()');
    assert(pg.run('[...box1.keys()].sort().join()') === 'c100,c100-f-k9-700,c100-l-0', pg.run('[...box1.keys()].join()'));
    pg.run('box1.clear()'); await pg.run('arcOld()'); assert(pg.run('box1.size') === 0, 'once');
    const k = Object.assign({}, pg.kept); delete k['rrcoach:plays:kept']; assert(J(k) === before, 'nothing of the run changed');
  }
});
test('v166 lessons: one lost run is enough for the Coach\'s own next plan; yours still wait for three', () => {
  const rec = J({ v: 1, runs: [{ id: 'coach-1-1', src: 'coach', no: 1, at: 1, fights: [{ tid: 104, n: 'S', md: 'normal', won: false, at: 1, six: [], fell: [['Pidgey', 'Tackle']], mv: {} }], snags: [], got: [] }] });
  const go = pg => { pg.box.L1 = rec; pg.run('S.run.mode = "normal"; localStorage.setItem(LRN.KEY + "coach", L1); LRN.cache = null'); return pg.run('lrnHard("normal", 104)'); };
  assert(go(nextPage({ COACH_PLAYS: true })).ended === 1); assert(go(nextPage()) === null);
});
test('v166 lessons: a run lost before the Coach learned gets a record from the battles still kept, once', () => {
  const run = bot(); run(`F = ${J(J([log(104, { started: 200 }), log(105, { result: 'lost', started: 300, faints: [{ name: 'Pidgey', cause: 'Tackle' }] })]))}; localStorage.setItem(LS_KEY + ':fights', F);
    S.history = [{ id: 'h', no: 1, started: 100, ended: 400, result: 'wipe' }]; LRN.cache = null; lrnCatchUp(); lrnCatchUp()`);
  const r = run('lrnRead("coach")'); assert(r.length === 1 && r[0].fights.length === 2 && r[0].end.tid === 105 && r[0].at === 400, J(r));
});
test('v166 lessons: someone who cost a run Pokémon without a plan is planned for on that stretch the next time', () => {
  const run = bot(); const tid = run('(b => { const known = new Set(cpFoes().map(x => x[0])); return D.bosses.find(b => !b.route && !known.has(b.i) && !lrnPlanned(b.id)).id; })()');
  run(`f = CP_FIGHTS.find(x => x.bi === 21); CP.leg = cpLeg(f); GL.st = { g: 9, n: 9 }; S.run.lrn = null; S.run.started = 1; S.run.no = 1; lrnNote(${J(log(tid, { started: 3, faints: [{ name: 'Pidgey', cause: 'Tackle' }] }))})`);
  assert(run('S.run.lrn[0].un === 1 && S.run.lrn[0].leg === "b:21" && S.run.lrn[0].map === "9.9"'), run('JSON.stringify(S.run.lrn)'));
  run('lrnWrite([lrnRecord({ src: "coach", started: 1, no: 1, res: "wipe", fights: S.run.lrn })]); S.run = newRun(2); far = () => false; there = () => true');
  assert(run('cpNextMeet(f, far).id') === tid && run('cpNextMeet(f, there)') === null, 'before it gets there');
  assert(run('cpNextMeet(CP_FIGHTS.find(x => x.bi === 30), far)') === null, 'only on that stretch');
  run(`b = cpNextMeet(f, far); b.route ? S.run.tr = { [b.id]: 'won' } : S.run.beaten.push(b.i)`); assert(run('cpNextMeet(f, far)') === null, 'once beaten, no more');
  // on the way to the tower's ghost: whoever the lost run met first is planned for first
  const order = first => { run(`S.run = newRun(3); localStorage.removeItem(LRN.KEY + 'coach'); LRN.cache = null; g = CP_FIGHTS.find(x => x.do === cpGhost); hit = (t, un) => ({ tid: t, n: 'x', md: 'normal', won: true, at: 1, leg: 'd:cpGhost', map: '1.92', un, six: [], fell: [['Pidgey', '']], mv: {} });
    lrnWrite([lrnRecord({ src: 'coach', started: 1, no: 1, res: 'wipe', fights: ${first} ? [hit(${tid}, 1), hit('tower-marowak', 0)] : [hit('tower-marowak', 0), hit(${tid}, 1)] })])`); return run('cpNextMeet(g, far).id'); };
  run(`if (!D.bosses.some(b => b.id === TOWER_MAROWAK)) D.bosses.push({ i: D.bosses.length, id: TOWER_MAROWAK, n: 'Marowak', route: true, scripted: true })`);
  const o = [order(true), order(false)]; assert(o[0] === tid && o[1] === 'tower-marowak', J(o));
});
test('v166 lessons: where the full battle logs are gone, the run log still says who, with whom and who fell', () => {
  const run = bot(), nm = run('D.bosses[CP_FIGHTS.find(x => x.set).bi].n'), ids = run('(b => [0, 1, 2].map(k => D.bosses[b + k].id))(CP_FIGHTS.find(x => x.set).bi)');
  const ev = (f, o, at) => [{ at, k: 'fight', f, kind: 'trainer', area: 'Nowhere', team: ['Pidgey Lv 12 Bold @Oran Berry: Tackle (100%)'] }, Object.assign({ at: at + 1, k: 'fightEnd', f, res: 'won', turns: 2, faints: [], log: at + '-g1' }, o)];
  run.call(null, `localStorage.setItem(LS_KEY + ':runlog:run-1-0', ${J(J({ ev: [].concat(ev('Brock', {}, 200), ev('Nobody Known', {}, 250), ev(nm, { res: 'lost', faints: ['Pidgey (Grubbin\'s Bug Bite (critical hit)) turn 3', 'Pidgey turn 4'] }, 300)) }))});
    S.history = [{ id: 'h', no: 1, started: 100, ended: 400, result: 'wipe', mode: 'normal' }]; LRN.cache = null; lrnCatchUp()`);
  const r = run('lrnRead("coach")')[0]; assert(r && r.fights.length === 4 && r.fights[0].won && J(r.fights[0].six) === '["Pidgey"]', J(r));
  assert(J(r.fights.slice(1).map(f => f.tid)) === J(ids) && J(r.fights[1].fell) === J([['Pidgey', 'Grubbin\'s Bug Bite (critical hit)'], ['Pidgey', '']]), J(r.fights[1]));
  assert(ids.every(i => run(`!!lrnHard("normal", ${i})`)) && run('lrnList().filter(x => x.key.startsWith("hard")).length') === 1, 'planned for longer, whichever team they have; said once');
});
/** Two browsers, one account: logs/learned of the account in memory. */
const device = (acct, rec, up) => {
  const pg = nextPage({ COACH_PLAYS: true, setTimeout: () => 0 }); pg.box.acct = acct; pg.box.up = up; pg.box.L1 = rec ? J({ v: 1, runs: rec }) : null;
  pg.run(`S.run.mode = 'normal'; if (L1) localStorage.setItem(LRN.KEY + 'coach', L1); LRN.cache = null;
    accountReal = async () => (up.on ? { writable: true, id: 'me', db: { collection: p => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...acct].map(([id, b]) => ({ id, data: () => b })) }) }) }), doc: id => ({ set: async b => { if (p !== 'data/users/me/logs/learned') throw 0; up.n++; acct.set(id, b); } }) }) } } : { writable: false })`);
  return pg;
};
test('v166 sharing: what Coach plays learned on one device counts on another, each run once, and only its own runs go up', async () => {
  const rec = (id, src, tid) => ({ id, src, no: 1, at: 1, res: 'wipe', fights: [{ tid, n: 'S', md: 'normal', won: false, at: 1, six: [], fell: [['Pidgey', 'Tackle']], mv: {} }], snags: [], got: [] });
  const acct = new Map(), up = { on: true, n: 0 }, a = device(acct, [rec('coach-1-1', 'coach', 104), rec('you-1-1', 'you', 105)], up), b = device(acct, [rec('coach-2-1', 'coach', 106)], up);
  await a.run('lrnSync()'); await b.run('lrnSync()'); await a.run('lrnSync()'); await b.run('lrnSync()');
  assert([...acct.keys()].sort().join() === 'coach-1-1,coach-2-1' && up.n === 2, [...acct.keys()].join() + up.n);
  assert(b.run('lrnHard("normal", 104).faced') === 1 && a.run('lrnHard("normal", 106).faced') === 1 && b.run('lrnRuns().length') === 2);
  a.box.L1 = J({ v: 1, runs: [Object.assign(rec('coach-1-1', 'coach', 107), { at: 9 })] }); a.run("localStorage.setItem(LRN.KEY + 'coach', L1); LRN.cache = null"); await a.run('lrnSync()'); await b.run('lrnSync()');
  assert(up.n === 3 && b.run('!!lrnHard("normal", 107) && !lrnHard("normal", 104) && lrnRuns().length') === 2, 'played further since: the newer record on both');
  up.on = false; const c = device(acct, [rec('coach-3-1', 'coach', 104)], up); await c.run('lrnSync()'); assert(c.run('lrnRuns().length') === 1 && !!c.run('lrnHard("normal", 104)') && up.n === 3, 'without the account: this browser\'s own');
});
