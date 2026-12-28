// v158: a save older than the run. A warning before a later spot goes, an offer to roll the run back, the TM Case both ways,
// and a plan that teaches a TM you don't have. Made-up runs only.
const { D, test, assert, mid, sid } = require('./lib');
const { nextPage } = require('./page');
const fs = require('fs'), path = require('path');
const J = JSON.stringify, src = f => fs.readFileSync(path.join(__dirname, '..', 'app', f), 'utf8');
const nm = n => D.bosses.find(b => b.n === n);
// a run that has beaten the first eight fights (Misty's badge among them), three on the way, with two catches and a faint
const page = () => {
  const p = nextPage();
  p.run(`WON = []; for (const b of D.bosses) { const g = FLOW.groupOf(b.i); if (WON.length < 12 && !WON.includes(b.i)) WON.push(...(g ? g.members : [b.i])); }
    ID = i => D.bosses[i].id; T0 = 1e12; saves = 0; dels = []; notes = []; logs = [];
    store.saveRun = () => { saves++; }; store.saveMon = () => {}; store.deleteMon = k => dels.push(k); runLog = (k, d) => logs.push(k); addNote = (html, undo, more) => notes.push({ html, undo, more });
    S.run = Object.assign(newRun(3), { beaten: WON.slice(), tr: { 89: 'won', 91: 'won', 700: 'won', 'tower-marowak': 'won' }, enc: { 'Route 1': { s: 16, r: 'caught', key: 'a' }, 'Route 3': { s: 21, r: 'caught', key: 'c' }, 'Route 4': { s: 23, r: 'failed', at: T0 + 50 }, 'Route 2': { s: 13, r: 'failed' } } });
    S.roster = [{ key: 'a', pid: 1, s: 16, lv: 12, box: 'party', mv: [33], ord: T0 - 90 }, { key: 'b', pid: 2, s: 1, lv: 14, box: 'dead', mv: [33], ord: T0 - 80, died: { at: T0 + 20, before: 'x' } }, { key: 'c', pid: 3, s: 21, lv: 9, box: 'box', mv: [64], ord: T0 + 40 }];
    GL.decided = 'follow'; GL.party = [{ pid: 1, s: 16, lv: 11, hp: 20, maxHp: 30, mv: [33] }, { pid: 2, s: 1, lv: 13, hp: 9, maxHp: 30, mv: [33] }]; GL.box = []; GL.pc = []; followPref = () => true;
    GL.st = { phase: 'overworld', balls: 5, cb2: LIVE.CB2.OVERWORLD, badgeList: [], trial: {} };
    has = n => new Set(WON.slice(0, n).map(ID)); UP = new Set([1, 2]); from = { kind: 'save', at: T0, till: T0 + 1000 };
    diff = (n, tr, f, badges) => olderDiff(new Set([...has(n), ...(tr || [])]), badges || [], new Set([1, 2]), UP, f === undefined ? from : f);
    brief = d => d && JSON.stringify([d.shown.length, d.tr, d.mons.map(r => r.key), d.faints.map(r => r.key), d.enc.sort()]);`);
  return p.run;
};
test('v158 older save: what the run has that the game does not, by the game\'s own marks and the save\'s time', () => {
  const run = page();
  const d = JSON.parse(run('brief(diff(WON.length - 3, [89]))'));
  assert(d[0] >= 1 && J(d[1]) === '["91","700"]' && J(d[2]) === '["c"]' && J(d[3]) === '["b"]' && J(d[4]) === '["Route 3","Route 4"]', J(d));
  assert(d[0] === 1, 'one fight, whichever of its three teams it was');
  assert(run('diff(WON.length, [89, 91, 700]).shown.length') === 0, 'all beaten: no win is missing');
});
test('v158 older save: nothing to say when the game has it all, and never for one odd win', () => {
  const run = page(); run('S.run.tr = {}; S.roster = S.roster.slice(0, 1); S.run.enc = {}');
  assert(run('diff(WON.length)') === null, 'level');
  assert(run('olderDiff(new Set(WON.filter(i => i !== 5).map(ID)), [], null, UP, from)') === null, 'one in the middle is not an older save');
  assert(run('diff(10, [], { kind: "resume", at: T0 })') === null && run('diff(10).shown.length') === 1, 'nor the last one after carrying on');
  assert(run('diff(9, [], { kind: "resume", at: T0 }).shown.length') === 2, 'two are, also when it was loaded on an earlier visit');
  assert(run('S.run.postgame = true; diff(0)') === null, 'nor after the League, which takes its own marks off');
});
test('v158 older save: a badge the game has is a leader beaten, whatever the mark says', () => {
  const run = page(); run(`S.run.beaten = [${nm('Brock').i}]; S.run.tr = {}; S.run.enc = {}; S.roster = S.roster.slice(0, 1)`);
  assert(run('olderDiff(new Set(), [0], null, UP, from)') === null && run('olderDiff(new Set(), [], null, UP, from).shown.length') === 1);
});
test('v158 older save: without the save\'s time only what can be told is offered', () => {
  const run = page(); run(`G = D.bosses[9]; S.roster[1].died = { at: T0 + 20, before: G.cls + ' ' + G.n }`);
  const d = JSON.parse(run('brief(diff(2, [89, 91, 700], { kind: "resume", at: null }))'));
  assert(d[0] > 1 && !d[2].length && J(d[3]) === '["b"]' && !d[4].length, 'a faint in a fight that is not won in this game, no guess at the rest: ' + J(d));
});
test('v158 older save: asked once out walking, changes nothing by itself, rolls back on Yes, and Undo puts it all back', () => {
  const run = page();
  run(`GL.from = from; PLAY.beat = ids => ({ then: f => f({ ok: true, beat: ids.filter(i => has(WON.length - 3).has(i) || i === 89) }) }); was = JSON.stringify([S.run.beaten, S.run.tr, S.run.enc, S.roster])`);
  run('GL.battle = {}; olderTick(); GL.battle = null'); assert(run('!GL.ask && !GL.olderSig'), 'never in a battle');
  run('olderTick()'); assert(run('!GL.ask'), 'one look is not enough'); run('olderTick()');
  assert(run('GL.ask.kind') === 'older' && run('JSON.stringify([S.run.beaten, S.run.tr, S.run.enc, S.roster]) === was') && /Roll your run back/.test(run('GL.ask.html')), run('GL.ask.html'));
  assert(/older than your run/.test(run('nxAskView().big')));
  run('olderAnswer(GL.ask, "rollback"); GL.ask = null');
  assert(run('S.run.beaten.join() === WON.slice(0, 10).join()') && J(run('Object.keys(S.run.tr).join()')) === '"89,tower-marowak"' && run('Object.keys(S.run.enc).sort().join()') === 'Route 1,Route 2', 'wins, trainers, encounters');
  assert(run('S.roster.length') === 2 && run('S.roster[1].box') === 'party' && !run('S.roster[1].died') && run('dels.join()') === 'c' && run('nextBoss()') === 10, 'the catch goes, the faint is undone, the next fight is one of those');
  assert(/Route 2/.test(run('notes[0].more.join()')), 'what it can\'t date is said');
  run('olderTick(); olderTick()'); assert(run('!GL.ask'), 'not asked again');
  run('notes[0].undo()'); assert(run('S.run.beaten.length === WON.length && S.roster.length === 3 && S.roster[1].box === "dead" && !!S.roster[1].died && Object.keys(S.run.enc).length === 4 && Object.keys(S.run.tr).length === 4'), 'Undo');
  run('GL.olderDone = false; olderTick(); olderTick()'); assert(run('!GL.ask'), 'an Undo is a No to asking again');
});
test('v158 older save: Leave my run as it is changes nothing and is not asked again; the run keeps that', () => {
  const run = page(); run(`GL.from = from; PLAY.beat = ids => ({ then: f => f({ ok: true, beat: [...has(2)] }) }); olderTick(); olderTick(); n = S.run.beaten.length; olderAnswer(GL.ask, 'keep'); GL.ask = null; GL.olderDone = false; olderTick(); olderTick()`);
  assert(run('S.run.beaten.length === n && runFromDoc(JSON.parse(JSON.stringify(S.run)), 0).olderKeep.length > 0')); assert(run('!GL.ask'), 'asked again: ' + run('GL.ask && GL.ask.html'));
  run('GL.olderDone = false; S.run.olderKeep = []; PLAY.beat = ids => ({ then: f => f({ ok: false, beat: [] }) }); olderTick(); olderTick()'); assert(run('!GL.ask'), 'marks that could not be read say nothing');
  run('S.roster.forEach(r => { r.pid += 100; }); PLAY.beat = ids => ({ then: f => f({ ok: true, beat: [] }) }); olderTick(); olderTick()'); assert(run('!GL.ask'), 'another game\'s save is not this run\'s');
});
test('v158 TM Case: the truth both ways in the game, after two seconds the same; only added to elsewhere', () => {
  const run = page(); run('S.run.tms = [3, 5]; GL.st.tmCase = new Set([3, 8]); GL.ask = null; tmCaseIn()');
  assert(run('S.run.tms.join()') === '3,5,8', 'not at the first look'); run('GL.tmLess.at -= 2500; tmCaseIn()'); assert(run('S.run.tms.join()') === '3,8' && !run('tmsHave().includes(5)'));
  run('tmCaseIn()'); assert(run('GL.tmLess') === null);
  run('GL.st.tmCase = new Set(); GL.st.phase = "title"; tmCaseIn(); GL.tmLess = null; tmCaseIn()'); assert(run('S.run.tms.join()') === '3,8', 'an empty read on the title screen takes nothing');
  run('GL.st.phase = "overworld"; GL.decided = "no"; GL.st.tmCase = new Set([9]); tmCaseIn()'); assert(run('S.run.tms.includes(3)'), 'nor does a game that isn\'t logged');
});
const plan = () => {
  const run = page(); run(`S.roster = [S.roster[0]]; S.planBoss = 5; S.run.tms = [4]; S.run.tmNo = []; tmsAuto = () => new Set(); TMMV = D.tms[4];
    R = { roster: [{ key: 'a', s: 16 }], lineup: [0], lead: 0, before: { a: { mv: [33], nat: S.roster[0].nat, it: null } }, setupBy: { a: { key: 'a', mv: [33, TMMV], mvFrom: [33], teach: [{ id: TMMV, tm: 4, have: true }] } }, odds: { pWin: 0.97, pNoLoss: 0.93 }, deep: true }; tmOnWay = () => ''; Worker = function () {}`);
  return run;
};
test('v158 plan: a TM it teaches that is not in your case asks to plan again, and says why', () => {
  const run = plan(); assert(run('planStanding(R).cant') === undefined && !run('planNoTM(R).length'), 'fine with the TM');
  run('S.run.tms = []'); const st = JSON.parse(run('JSON.stringify(planStanding(R))'));
  assert(st.redo && st.cant && /isn’t in your TM Case/.test(st.warn) && /odds don’t hold/.test(st.warn), J(st));
  assert(run('deepChoice(R, 5)') === null && run('deepCan(R)') === false, 'no longer search on a plan that can\'t be set up');
  run('S.roster[0].mv = [33, TMMV]'); assert(!run('planNoTM(R).length'), 'taught already: it stands');
});
test('v158 plan: the new plan never carries on with the old one\'s missing TM', () => {
  const run = plan(); run('plannedSpecs = () => [{}]'); assert(run('!!planKept(R, [{ key: "a" }])') === true);
  run('S.run.tms = []'); assert(run('planKept(R, [{ key: "a" }])') === null);
  run('S.plans = { k: R }; got = []; runPlan = (k, q, h, old) => got.push(old); planAgain("k", "x"); S.plans = { k: R }; planAgain("k", "x", true)'); assert(run('got.length === 2 && got.every(x => x === null)'), 'plain and Think harder');
  assert(!run(`(movePools([S.roster[0]]).a || []).some(x => x.tm === 4)`), 'nor can the search pick it');
});
test('v158 start: every way of starting from a save goes through the warning, and the spot\'s own save is backed up', () => {
  const p = src('play.js'), s = src('next/shell.js');
  const drops = p.match(/store\.del\('resume'\)/g).length; assert(drops === 4, 'only a new game file, dropResume, a new run and Coach plays\' own drop it: ' + drops);
  assert(/case 'last-save': \{[\s\S]{0,700}laterSpot\(madeAt\(s\)\)/.test(p) && /case 'from': \{[\s\S]{0,300}laterSpot\(madeAt\(s\)\)/.test(p));
  assert(/m\.confirm\.stay/.test(s) && /m\.lost/.test(s) && /m\.late/.test(s), 'the start screen shows them');
});
test('v158 team: a Pokémon at a lower level under another personality, met in the same way, is the one you have', () => {
  const run = page(); const S0 = `{ s: ${sid('Rattata')}, nat: 1, ab: null, it: null, mv: [33], iv: [1, 1, 1, 1, 1, 1], ev: [0, 0, 0, 0, 0, 0]`;
  run(`born = [7, 101, 3, 4]; was = Object.assign(${S0} }, { pid: 50, lv: 27, born }); now = Object.assign(${S0} }, { pid: 61, lv: 15, born })`);
  assert(run('LIVE.sameMon(was, now)') === true && run('LIVE.sameMon(was, Object.assign({}, now, { born: [7, 101, 4, 4] }))') === false);
  assert(run('delete was.born; delete now.born; LIVE.sameMon(was, now)') === false, 'with no met place, fewer levels is another one');
});
test('v158 team: a PC read on the title screen is taken in once you are out walking, and the one missing is asked about', () => {
  const run = page(); run(`got = []; sync0 = syncTeam; GL.st.phase = 'title'; syncTeam(true)`); assert(run('GL.boxOwed') === true);
  run(`syncTeam = b => { got.push(b); GL.boxOwed = false; }; boxTick()`); assert(run('got.length') === 0, 'not on the title screen');
  run(`GL.st.phase = 'overworld'; boxTick(); boxTick()`); assert(run('got.length') === 1);
  run(`GL.from = { kind: 'save' }; GL.goneSeen = { sig: 'x', at: Date.now() - 4000 }; boxTick(); GL.from.kind = 'resume'; boxTick()`); assert(run('got.length') === 2, 'the second look only after starting from a save');
});
