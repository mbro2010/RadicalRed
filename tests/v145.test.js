// v145: the plan as six cards (redesign, version C): who, item, nature, moves, what still has to change in a box, one line
// of odds, one set-up button. Where the set-up stands comes from one place. The long plan is one switch away.
const fs = require('fs'), path = require('path');
const { test, assert } = require('./lib');
const { nextPage } = require('./page');
const eq = (a, b, m) => assert(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
const read = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8');
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** A page with a plan of three for the first boss: one to take out of the PC with a new move, one to hold a berry with
 *  another nature, one left as it is. */
function planned() {
  const P = nextPage();
  P.run(`var sp = n => D.species.find(x => x.n === n).i, mv = n => D.moves.find(m => m.f === n || m.n === n).i, berry = +Object.keys(D.items).find(k => E.itemName(+k) === 'Oran Berry');
    var SR0 = [['a', 'Pikachu', ['Thunder Shock', 'Quick Attack']], ['b', 'Mankey', ['Karate Chop', 'Low Kick']], ['c', 'Squirtle', ['Water Gun', 'Tackle']]];
    capNow = () => 16; lockDone = () => false; following = () => true; PLAY.nature = () => {};
    S.roster = SR0.map(([key, n, m], i) => ({ key, pid: 10 + i, s: sp(n), lv: 16, nat: 0, ab: E.sp(sp(n)).a[0], it: null, mv: m.map(mv), box: key === 'c' ? 'box' : 'party', ord: i }));
    var game = m => ({ pid: m.pid, s: m.s, lv: m.lv, hp: 30, maxHp: 30, status: '', nat: m.nat, it: m.it, mv: m.mv.slice() });
    GL.party = S.roster.slice(0, 2).map(game); GL.pc = [Object.assign(game(S.roster[2]), { it: 0, boxNo: 2, slot: 0, full: true })];
    var bi = D.bosses.findIndex(b => !b.route), ice = mv('Icy Wind');
    var RES = { odds: { pWin: 0.96, pNoLoss: 0.71, runs: 200, expLosses: 0.3, causes: { 'x': 9 } }, lineup: [2, 0, 1], lead: 2, roster: S.roster.map(m => ({ key: m.key, s: m.s, nick: '' })), grid: [[], [], []], script: { order: [], turns: [], faces: {} }, close: [], sources: { a: 'in your bag' }, gives: {}, capped: {},
      before: Object.fromEntries(S.roster.map(m => [m.key, { it: null, nat: 0, mv: m.mv.slice() }])), scored: S.roster.map(m => ({ key: m.key, it: null, nat: 0, mv: m.mv.slice() })),
      setupBy: { a: { key: 'a', nat: 3, natFrom: 0, it: berry, itFrom: null }, c: { key: 'c', nat: 0, natFrom: 0, it: null, itFrom: null, mv: [S.roster[2].mv[0], ice], mvFrom: S.roster[2].mv.slice(), teach: [{ id: ice, forget: S.roster[2].mv[1], lv: 15 }] } } };
    planNowFor = () => RES; healFill = r => r; planStanding = () => STAND; var STAND = { warn: '', note: '', redo: false }; S.planBoss = bi;`);
  return P;
}
const say = run => JSON.parse(run(`(() => { const x = nxSixSay(); return JSON.stringify({ title: x.title, odds: x.odds, left: x.st.left.length, ready: x.st.ready, can: x.st.can, match: x.st.match, html: nxSixHTML(), acts: nxSixActs() }); })()`));
/** The game now has the plan's team. */
const done = `GL.party = [2, 0, 1].map(i => { const m = S.roster[i], x = RES.setupBy[m.key] || {}; return Object.assign(game(m), { nat: x.nat || 0, it: x.it || null, mv: x.mv ? x.mv.slice() : m.mv.slice() }); }); S.roster.forEach(m => Object.assign(m, { box: 'party' }, (({ nat, it, mv }) => ({ nat, it, mv: mv.slice() }))(GL.party.find(g => g.pid === m.pid))));`;

test('v145 six: a card each with what the plan wants, a box round what has to change and nothing else, one button', () => {
  const { run } = planned(), x = say(run), cards = [...x.html.matchAll(/<li class="nx-card">([\s\S]*?)<\/li>/g)].map(m => m[1]), boxed = h => [...h.matchAll(/<mark>(.*?)<\/mark>/g)].map(m => m[1]);
  eq(cards.length, 3, 'one card each');
  assert(/Squirtle/.test(cards[0]) && /Lead/.test(cards[0]), 'the lead first: ' + text(cards[0]));
  eq(boxed(cards[0]), ['Box 2', 'Icy Wind'], 'what changes on it'); eq(boxed(cards[1]), [run('D.natures[3].n'), 'Oran Berry'], 'an item and a nature'); eq(boxed(cards[2]), [], 'left as it is');
  eq(text(x.odds).replace(/ ,/g, ','), 'Nobody faints 71%, you win 96%', 'one line of odds');
  assert(/data-nx="setup"/.test(x.acts) && x.acts.includes(`Set up my team, ${x.left} changes`) && /sixmore/.test(x.acts), 'the button counts them: ' + text(x.acts));
  assert(!/Turn by turn|can go wrong|simulated|undefined|NaN|null/i.test(text(x.html)), text(x.html));
});

test('v145 six: "ready" only when the game itself has all of it, a berry eaten or a move lost since included', () => {
  const { run } = planned(); run(done);
  let x = say(run); eq([x.ready, x.match, x.left, x.title], [true, 3, 0, 'All 3 are ready'], 'all of it'); assert(!/<mark>/.test(x.html) && /Done/.test(x.acts), x.acts);
  run('GL.party[2].mv = GL.party[2].mv.slice(1)'); x = say(run);
  eq([x.ready, x.match, x.left], [false, 2, 1], 'a move the plan kept is gone'); assert(/Mankey needs/.test(text(x.html)) && /<mark>Karate Chop/.test(x.html), text(x.html));
  run(done + 'GL.party[1].it = null'); x = say(run); eq([x.ready, x.match], [false, 2], 'the berry is eaten');
  run(done + 'GL.party = []'); x = say(run); eq([x.ready, x.match], [false, 0], 'nothing read from the game: never ready'); assert(/Waiting for your party/.test(x.html), text(x.html));
});

test('v145 six: where the set-up stands is asked in one place, and coach/setup.js’s own answer wins once it has one', () => {
  const { run } = planned();
  run(`setupState = () => ({ of: 3, match: 2, ready: false, busy: false, left: [{ txt: 'its word', short: 'its word' }] }); setupCan = () => false;`);
  const x = say(run); eq([x.match, x.left, x.can, x.title], [2, 1, false, '2 of 3 ready, 1 to do'], 'its numbers'); assert(/Left for you: its word/.test(text(x.html)) && !/data-nx="setup"/.test(x.acts), text(x.html));
  const six = read('next/six.js').replace(/^ ?\/?\*.*$/gm, ''), body = six.slice(six.indexOf('function nxSixState'), six.indexOf('// ---------------- the words'));
  assert(six.split(/setupState\(|prepItems\(|setupSteps\(|setupNats\(/).length === body.split(/setupState\(|prepItems\(|setupSteps\(|setupNats\(/).length, 'nothing outside nxSixState asks');
});

test('v145 six: what must not be missed still shows: a stop, odds that dropped, a fight to put off; Set up waits for a battle', () => {
  const { run } = planned();
  run(`GL.setupLast = { bi, why: 'stuck', txt: 'the cursor didn’t move', done: 1, of: 4, at: Date.now() }`); let x = say(run);
  assert(/The set-up stopped: the cursor didn’t move/.test(x.html) && /Carry on/.test(x.acts), text(x.html)); assert(/nx-lh-w">The set-up stopped partway/.test(run('nxSixTitle()')), 'short in the title, always in view');
  run(`GL.setupLast = null; STAND = { warn: 'Your odds dropped to 60%. Plan again.', note: '', redo: true }; RES.odds.pWin = 0.6; fixFirst = () => 'First: catch help'`); x = say(run);
  assert(/Your odds dropped to 60%/.test(x.html) && /Don’t fight yet\. First: catch help/.test(x.html) && /data-pc="replan"/.test(x.acts), text(x.html)); assert(/nx-lh-w">Don’t fight yet: you win 60%/.test(run('nxSixTitle()')), 'the one that matters most first: ' + run('nxSixTitle()'));
  run(`STAND = { warn: '', note: '', redo: false }; GL.battle = { kind: 'wild' }`); x = say(run); assert(!/data-nx="setup"/.test(x.acts) && /waits until this battle/.test(x.html), text(x.acts));
  run(`GL.battle = null; GL.setup = { at: 1, bi, steps: [], res: RES }`); x = say(run); assert(/^Setting up, \d of 3$/.test(x.title) && /setup-stop/.test(x.acts), x.title);
  run(`GL.setup = null; RES.odds.pNoLoss = 1; RES.odds.pWin = 1`); eq(say(run).odds, 'Nobody faints over 99%', 'never 100%, and no second number for the same thing');
});

test('v145 the long plan: one switch away, kept on the device; the tabs and the page outside a game keep it', () => {
  const { run, kept } = planned();
  eq([run('nxSixOn()'), run(`nxSixScreen('fight')`)], [true, true], 'the cards to begin with');
  assert(/data-nx="six-long"/.test(run('nxSixMoreHTML()')) && /Their team/.test(run('nxSixMoreHTML()')) && /Mark as beaten/.test(run('nxSixMoreHTML()')) && /Think harder/.test(run('nxSixMoreHTML()')), 'under More');
  run('nxSixLong(true)'); eq([run('nxSixOn()'), kept['rrcoach:coach-plan']], [false, 'long'], 'the long plan'); assert(/Six cards/.test(run(`nxLookHead(nxQOpen(nxQFresh(), 'fight', 0))`)), 'and the way back over it');
  run('nxSixLong(false)'); eq([run('nxSixOn()'), kept['rrcoach:coach-plan']], [true, 'six'], 'the cards again');
  run('NXQ.tabs = true'); eq(run('nxSixOn()'), false, 'the tabs keep the long plan'); run('NXQ.tabs = false; PLAY.inGame = false'); eq(run('nxSixOn()'), false, 'so does the page outside a game');
});

test('v145 What’s next: a fight’s plan step leads to the six instead of the long plan', () => {
  const { run } = planned(); run(`readyHTML = () => ''; battlePlanHTML = () => 'LONG'; howTheyFightHTML = prepHTML = theaterHTML = () => ''`);
  const six = run(`fightPanelHTML('k', 'plan', bi, 16, '')`); assert(/data-nx="six"/.test(six) && !/LONG/.test(six), text(six));
  run('nxSixLong(true)'); assert(/LONG/.test(run(`fightPanelHTML('k', 'plan', bi, 16, '')`)), 'the long plan when that’s on');
});

test('v145 six: all six in view, the cards first; only then smaller words; sideways the bar comes over the title for what matters', () => {
  const { run } = planned();
  eq(JSON.parse(run('JSON.stringify([nxSixStep(() => true), nxSixStep(k => k >= 2), nxSixStep(() => false)])')), [0, 2, 4], 'the first step that shows them all');
  run(`STAND = { warn: 'Your odds dropped to 60%. Plan again.', note: '', redo: true }`); assert(/^<ol class="nx-six">/.test(say(run).html), 'nothing over the cards but the title');
  const css = read('next/next.css'), land = css.slice(css.indexOf('/* your six (v145')); for (let k = 1; k < run('NX_SIX_STEPS'); k++) eq(land.split(`.nx-plan[data-six="${k}"] {`).length, 3, `step ${k}, upright and sideways`);
  const px = [...land.matchAll(/--c-type: ([\d.]+)px/g)].map(m => +m[1]); assert(Math.min(...px) >= 11, 'never under 11 px');
  assert(/\.nx-six-on\.nx-bar-idle \.nx-nb \{ display: none; \}/.test(land) && /data-nx="jump">Back/.test(run(`nxLookHead(nxQOpen(nxQFresh(), 'fight', 0))`)), 'the way back is in the title then');
  const idle = (sig, more) => run(`(() => { const on = {}; document = { getElementById: () => ({ classList: { toggle: (k, v) => { on[k] = v; } } }) }; ${more || ''}; nxSixMark(${JSON.stringify(sig)}, { open: 'fight' }); return on['nx-bar-idle']; })()`);
  eq([idle({ mode: 'walk' }), idle({ mode: 'boss' }), idle({ mode: 'battle' }), idle({ mode: 'wild' }), idle({ mode: 'ask' }), idle({ mode: 'candy' }), idle({ mode: 'setup' }, 'GL.setup = {}')], [true, true, false, false, false, false, true], 'a fight, a question or a job with its own Stop brings it');
});

// ---------------- what the check in the running game found (Dec 25) ----------------
test('v145 More: a row is never wider than the panel, however long the fights’ names in its list are', () => {
  const css = read('next/next.css');
  assert(/\.nx-rows \{[^}]*grid-template-columns: minmax\(0, 1fr\)/.test(css), 'the column is the panel’s, not its widest row’s');
  const sel = css.match(/\.nx-row select \{[^}]*\}/)[0]; assert(/min-width: 0/.test(sel) && /(^|[ ;{])width: \d+%/.test(sel), 'the list has a width of its own: ' + sel);
});

test('v145 six: one at today’s cap but under the level it was planned at isn’t ready', () => {
  const { run } = planned();
  run(done + `RES.capped = { b: { lv: 18, s: sp('Primeape'), from: { s: sp('Mankey'), lv: 16 }, mv: [], up: [] } }`);
  let x = say(run); eq([x.ready, x.match, x.title], [false, 2, '2 of 3 ready, 1 to do'], 'cap 16, planned at 18');
  assert(/<mark>Lv 18/.test(x.html) && /Mankey is planned at Lv 18, and your level cap is 16 now/.test(text(x.html)) && !/Primeape<\/b><span><em>✓/.test(x.html), text(x.html));
  run(`setupState = () => ({ of: 3, match: 3, ready: true, busy: false, left: [] })`); x = say(run); eq([x.ready, x.match], [false, 2], 'whoever answers for the set-up');
  run(`capNow = () => 18; GL.party.find(g => g.pid === 11).lv = 18`); x = say(run); eq([x.ready, x.match], [true, 3], 'at that level it is');
});

test('v145 follow: one just taken out of the PC is seen when the game counts it, not only when the party changes again', () => {
  const { run } = nextPage();
  run(`var read = []; LIVE = Object.assign({}, LIVE, { decodeStatus: x => Object.assign({ phase: 'overworld', balls: 0, badges: 0 }, x), party: (b, n) => { read.push(n); return [...b].slice(0, n).map(pid => ({ pid, s: 25, lv: 5, hp: 9, maxHp: 9, mv: [], status: '' })); } });
    syncTeam = watchLevels = noteHeal = () => {}; GL.tick = 1; GL.st = null; GL.party = [];
    onLive({ type: 'live', st: { partyN: 5 }, party: new Uint8Array([1, 2, 3, 4, 5, 6]).buffer });`);
  eq(run('GL.party.length'), 5, 'the game has written six and counts five');
  run(`onLive({ type: 'live', st: { partyN: 6 } })`); eq(run('GL.party.map(g => g.pid).join()'), '1,2,3,4,5,6', 'the count alone brings the sixth');
  run(`onLive({ type: 'live', st: { partyN: 6 } })`); eq(run('read.length'), 2, 'and nothing is read again without a change');
  run(`onLive({ type: 'live', st: { partyN: 0, phase: 'title' } })`); eq(run('GL.party.length'), 6, 'the title screen’s empty count empties nothing');
});

test('v145 set-up: "Check your PC" is only asked back on the map, and only when someone is really missing', () => {
  const { run } = planned();
  run(`var asked = [], waits = []; addNote = h => asked.push(h); setTimeout = f => { waits.push(f); return 1; }; var turn = () => { const w = waits; waits = []; w.forEach(f => f()); };
    const U = { census: new Set([10, 11, 12]) }; GL.pc = []; GL.st = { cb2: 1, phase: 'overworld' }; setupCensusCheck(U, 0); for (let i = 0; i < 6; i++) turn();`);
  eq(run('asked.length'), 0, 'the PC still open: not yet');
  run(`GL.party.push({ pid: 12 }); GL.st.cb2 = LIVE.CB2.OVERWORLD; for (let i = 0; i < 4; i++) turn();`); eq(run('asked.length + waits.length'), 0, 'back on the map with all of them: never');
  run(`GL.party.pop(); setupCensusCheck({ census: new Set([10, 11, 12]) }, 0); for (let i = 0; i < 4; i++) turn();`); assert(run('asked.length') === 1 && /Check your PC now/.test(run('asked[0]')), 'one really missing is still said');
});

test('v145 Keep open holds through More and their team, and back', () => {
  const { run } = nextPage();
  eq(JSON.parse(run(`(() => { let q = nxQKeep(nxQOpen(nxQFresh('walk'), 'fight', 0)); const o = []; for (const s of ['sixmore', 'foe', 'fight', 'areas', 'fight']) { q = nxQOpen(q, s, 1); o.push(q.keep); } return JSON.stringify(o); })()`)), [true, true, true, false, false], 'until another screen is opened');
});

// ---------------- joined with the deeper search (v148) ----------------
test('v148 six: how sure the pick is: two words in the title, the sentence under the cards, and one thing to do about it', () => {
  const { run } = planned(); run(`globalThis.Worker = function () {}; var more = () => nxSixMoreHTML(), title = () => nxSixTitle(); S.roster.push(Object.assign({}, S.roster[0], { key: 'd', pid: 20, s: sp('Pidgey'), box: 'box' }));`);
  assert(!/data-sure/.test(say(run).html) && /Think harder/.test(run('more()')) && /Looks again while you play/.test(run('more()')), 'a quick plan stopped short: nothing claimed, and it can look on');
  run(`RES.sure = { state: 'close', teams: 7, searches: 3, gap: 0.01, rival: { keys: ['a', 'b', 'd'], odds: { pWin: 0.95, pNoLoss: 0.7 } } }; RES.deep = true`);
  let x = say(run); assert(/<\/ol><p class="nx-six-s" data-sure>Too close to call: Pidgey instead of Squirtle did about as well \(70% to 71%\)\. Either is fine\.<\/p>/.test(x.html), x.html.slice(-500));
  assert(/you<\/i> win 96%<i class="nx-sure">, close call<\/i>/.test(run('title()')), run('title()')); assert(/data-nx="setup"/.test(x.acts), 'the set-up button as before');
  run(`RES.sure.state = 'clear'`); assert(/>, clear pick<\/i>/.test(run('title()')) && /Clear pick: the best of 7 teams/.test(say(run).html));
  // while it looks: one line, a Stop under More, and the set-up button free to use
  run(`delete RES.sure; delete RES.deep; S.deep = { key: 'k', bi, res: RES, frac: 0.4 }`); x = say(run);
  assert(/data-sure>Looking for a better team: 40%\. This plan is good to use now\./.test(x.html) && /still looking/.test(run('title()')) && /data-nx="setup"/.test(x.acts), text(x.html));
  assert(/data-pc="deepstop"[^>]*><b>Stop looking/.test(run('more()')) && !/Think harder/.test(run('more()')), text(run('more()')));
  // a better team after you've begun: taken with one press, or left; what's left of the set-up can still go on
  run(`S.deep = null; RES.deep = true; RES.better = { lineup: [0, 1, 3], roster: RES.roster.concat({ key: 'd' }), odds: { pWin: 0.99, pNoLoss: 0.86 }, up: { from: 0.71, fromWin: 0.96 } }`); x = say(run);
  assert(/A better team turned up: nobody faints 86% of the time, against 71% with this one/.test(x.html) && /^<button class="btn nx-act primary" data-pc="better"/.test(x.acts) && /data-nx="setup"[^>]*>Carry on</.test(x.acts), x.acts);
  run(`delete RES.better; RES.odds.pNoLoss = 0.98`); assert(!/Think harder/.test(run('more()')), 'a safe plan: nothing to offer');
  run(`RES.odds.pNoLoss = 0.71; RES.doubles = true`); x = say(run); assert(/An estimate: in doubles/.test(x.html) && !/pick|call/.test(run('title()')) && /2 to 3 times/.test(run('more()')), text(x.html));
});
test('v148 six: while it looks, only its own line is written again, never the cards', () => {
  const { run } = planned(); run(`S.deep = { key: 'k', bi, res: RES, frac: 0.4 }; var draws = 0; nxSixDraw = () => { draws++; NXSIX.html = nxSixHTML(); }; NXP.plan = { hidden: true, querySelector: () => null }; var q = nxQOpen(nxQFresh(), 'fight', 0); nxSixDraw(); draws = 0; S.deep.frac = 0.41; nxSixKeep(q)`);
  eq([run('draws'), run('/better team: 41%/.test(NXSIX.html)')], [0, true], 'its line');
  run(`GL.party[0].it = berry; nxSixKeep(q)`); eq(run('draws'), 1, 'a change in the game: the cards');
});
test('v148 six: the two words leave the title when they would take a second line from the cards', () => {
  const { run } = planned();
  const hidden = room => run(`(() => { const line = { get offsetHeight() { return tag.hidden || ${room} ? 18 : 36; } }, tag = { hidden: false, parentElement: line };
    const ol = { getBoundingClientRect: () => ({ bottom: 300 }) }; NXP.plan = { hidden: false, clientHeight: 400, scrollTop: 0, dataset: {}, getBoundingClientRect: () => ({ top: 0 }), querySelector: s => (s === '.nx-six' ? ol : /nx-sure/.test(s) ? tag : null) };
    nxSixFit(); return [tag.hidden, NXP.plan.dataset.six].join(); })()`);
  eq([hidden(true), hidden(false)], ['false,0', 'true,0'], 'kept with room, left out without');
});
