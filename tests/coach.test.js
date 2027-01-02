// The Coach's UI is one program split into plain scripts that share one scope (app/coach/*.js, loaded in order by
// index.html, and by old.html while the old layout is kept). These checks keep it that way: every file is loaded, core.js first and runs.js (the boot) last, each
// name is declared once, and nothing a file runs while it loads needs a later file.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert, sid } = require('./lib');
const lib = require('./lib');
const APP = path.join(__dirname, '..', 'app');

test('coach: the UI scripts load in order in one shared scope, each name declared once', () => {
  const onDisk = fs.readdirSync(path.join(APP, 'coach')).filter(f => f.endsWith('.js')).map(f => 'coach/' + f);
  const coachOf = page => [...fs.readFileSync(path.join(APP, page), 'utf8').matchAll(/<script src="(coach\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  // index.html, the old layout (old.html) while it is kept, and Coach plays (plays.html), the only one with the Coach's own player (bot.js, awake.js)
  for (const page of ['index.html', 'plays.html', 'old.html'].filter(p => fs.existsSync(path.join(APP, p)))) {
    const list = coachOf(page), want = onDisk.filter(f => page === 'plays.html' || !['coach/bot.js', 'coach/awake.js', 'coach/cover.js'].includes(f));
    assert(list.length === want.length && want.every(f => list.includes(f)), page + ' loads every coach file: ' + list.join(', '));
    assert(list[0] === 'coach/core.js' && list[list.length - 1] === 'coach/runs.js', page + ': core.js first, runs.js last: ' + list.join(', '));
    assert(!/<script src="app\.js">/.test(fs.readFileSync(path.join(APP, page), 'utf8')), page + ': the old single file is gone');
  }
  const files = coachOf('plays.html');
  // a stand-in for the page: any property, call or assignment works
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: any, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  const declared = new Map();
  for (const f of files) {
    const src = fs.readFileSync(path.join(APP, f), 'utf8');
    for (const m of src.matchAll(/^ {2}(?:async )?(?:function\*? |const |let |var )([A-Za-z_$][\w$]*)/gm)) {
      assert(!declared.has(m[1]) || declared.get(m[1]) === f, `${m[1]} is declared in ${declared.get(m[1])} and ${f}`);
      declared.set(m[1], f);
    }
    try { vm.runInContext(src, ctx, { filename: f }); } catch (e) { throw new Error(`${f} failed while loading: ${e.message}`); }
  }
  assert(declared.size > 500, 'the names were found: ' + declared.size);
});

test('coach: leaving the page pauses "Let the Coach battle" clocks, and coming back carries on from where they were', () => {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="(coach\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const page = { hidden: false, on: [] };
  const document = new Proxy({}, { get: (t, k) => (k === 'hidden' ? page.hidden : k === 'addEventListener' ? (type, fn) => { if (type === 'visibilitychange') page.on.push(fn); } : any[k]) });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document, navigator: any, location: any, localStorage: any, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  const fire = hidden => { page.hidden = hidden; page.on.forEach(fn => fn()); };
  const t0 = Date.now();
  const P = vm.runInContext(`GL.battle = { prompt: { at: ${t0} } }; GL.seenAt = ${t0}; GL.pilot = { B: GL.battle, busy: { id: 1, at: ${t0} }, noPick: ${t0}, tried: new Set() }; GL.pilot`, ctx);
  fire(true);
  vm.runInContext('pilotStep({})', ctx);   // hidden: it looks at nothing and gives up on nothing
  assert(vm.runInContext('GL.pilot', ctx) === P, 'still battling while the page is hidden');
  vm.runInContext(`GL.hidAt -= 60000`, ctx);   // a minute in another app
  fire(false);
  const GL = vm.runInContext('GL', ctx);
  for (const [name, at] of [['the press in flight', P.busy.at], ['the wait for a pick', P.noPick], ['the stillness before a B', GL.seenAt], ["the turn's prompt", GL.battle.prompt.at]])
    assert(at - t0 >= 60000 && at - t0 < 65000, `${name} doesn't count the minute away: ${at - t0} ms`);
  assert(!GL.hidAt, 'the clock is running again');
  fire(false);   // a second "shown" changes nothing
  assert(P.busy.at - t0 < 65000, 'no double shift');
});

test('coach: ending a run and starting a fresh one (v53): the old run goes to the history whole, the new one starts empty, nothing of the old game carries over; a run mixed up the v52 way is emptied', async () => {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="(coach\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: any, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  const run = src => vm.runInContext(src, ctx);
  // a run under way, its game followed; the store only records what is written
  run(`D = { bosses: [{ i: 0, n: 'Terry', cap: 16, cat: 'rival', ms: 0, party: [] }], areas: [{ n: 'Route 1' }] };
    nextBoss = () => 0; runSummary = () => ({ milestones: 1, cap: 22, beaten: 8, lastBeaten: 'Brock', caught: 2, missed: 1, areas: 5, fainted: 2, mode: 'normal' });
    var W = { hist: [], run: 0, del: [] };
    store.saveHist = async h => { W.hist.push(h); }; store.saveRun = async () => { W.run++; }; store.deleteMon = async k => { W.del.push(k); };
    S.example = false; S.history = [];
    S.run = Object.assign(newRun(8), { started: 1, beaten: [0, 1, 2], enc: { 'Route 1': { r: 'caught', s: 19 } } });
    S.roster = [{ key: 'mon-a', s: 1, lv: 15, box: 'party', met: 'Starter' }, { key: 'mon-b', s: 19, lv: 15, box: 'dead', met: 'Route 1', died: { at: 'x' } }];
    GL.decided = 'follow'; GL.area = 'Route 1'; GL.party = [{ s: 1 }]; GL.notes = [{ at: 1, html: 'Logged' }];`);
  await run(`closeRun('quit', 'Terry (cap 16)', true)`);
  const h = run('S.history[0]');
  assert(h && h.no === 8 && h.team.length === 2 && h.team[0].met === 'Starter' && h.progress.beaten === 8, 'run #8 is in the history with its own team: ' + JSON.stringify(h));
  assert(run('W.hist.length') === 1 && run('W.del.join()') === 'mon-a,mon-b', 'saved once, its Pokémon removed from the current run');
  assert(run('S.run.no') === 9 && run('S.roster.length') === 0 && run('S.run.beaten.length') === 0 && !Object.keys(run('S.run.enc') || {}).length, 'run #9 starts empty');
  assert(run('S.run.started') > 1, 'New run: run #9 has started');
  assert(run('GL.decided') === null && run('GL.party.length') === 0 && run('GL.area') === null && !run('GL.notes.length'), 'nothing of the old game is left to copy into the new run');
  // a run mixed up the v52 way: emptied; the run before (and any other) kept as it is
  const hist = [
    { id: 'a', no: 8, started: 100, ended: 1000, team: [{ s: 1, met: 'Starter' }, { s: 52, met: 'Route 1' }], progress: { beaten: 8 } },
    { id: 'b', no: 9, started: 1002, ended: 9000, team: [{ s: 52, met: 'From your game' }, { s: 1, met: 'From your game' }], progress: { beaten: 0 }, enc: { caught: 0 } },
    { id: 'c', no: 10, started: 9001, ended: 20000, team: [{ s: 1, met: 'From your game' }], progress: { beaten: 3 } },   // beat bosses: its own run
  ];
  const fixed = run(`mixedRunFixes(${JSON.stringify(hist)})`);
  assert(fixed.length === 1 && fixed[0].id === 'b' && fixed[0].team.length === 0 && fixed[0].starter === null && /run #8/.test(fixed[0].fixed), 'only run #9 is emptied: ' + JSON.stringify(fixed));
  assert(run(`mixedRunFixes(${JSON.stringify([hist[0], fixed[0]])})`).length === 0, 'and only once');
  // the game is reset in that order: stopped (its save backed up), the run closed, then a new game with no save
  const play = fs.readFileSync(path.join(APP, 'play.js'), 'utf8'), body = (play.match(/async resetToTitle\(between\) \{[\s\S]*?\n {6}\},/) || [''])[0];
  const at = k => body.indexOf(k);
  assert(at('backup(') > 0 && at('backup(') < at("type: 'unload'") && at("type: 'unload'") < at('await between()') && at('await between()') < at('start({ save: null'), 'stop and back up, close the run, then a new game:\n' + body);
});

/** The coach scripts loaded as index.html loads them, in a sandbox with stand-ins for the page; returns run(source). */
function coachScope() {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="(coach\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  const lib = require('./lib'); box.__D = lib.D; box.__E = lib.E; box.__SIM = lib.SIM; box.__mon = lib.mon; box.__ADV = lib.ADV;
  const run = src => vm.runInContext(src, ctx);
  return run;
}

test('coach: a catch marks that area\'s encounter as used (v54), and a catch logged nowhere before is put right', () => {
  const run = coachScope();
  const shinx = sid('Shinx'), area = 'Viridian City';
  assert(run('__D').areas.some(a => a.n === area), area + ' is an area');
  run(`D = __D; E = __E; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); S.run.balls = 1; GL.decided = 'follow'; paintSoon = () => {};
    S.roster = [{ key: 'mon-a', pid: 1, s: ${sid('Bulbasaur')}, lv: 6, box: 'party', met: 'Starter' },
      // the game puts the caught Pokémon in your party before its battle ends, so the Coach has it already
      { key: 'mon-b', pid: 77, s: ${shinx}, lv: 4, box: 'party', met: '${area}' }];
    GL.battle = { kind: 'wild', area: '${area}', foeS: ${shinx}, foePid: 77, shiny: false, encOn: true, checks: [], lines: [], turnLines: [], fainted: new Set() };
    GL.st = { phase: 'overworld', result: 'caught' };
    endBattle();`);
  const e = run(`S.run.enc['${area}']`);
  assert(e && e.r === 'caught' && e.s === shinx && e.key === 'mon-b', `${area}'s encounter is used by the Shinx caught there: ` + JSON.stringify(e));
  assert(run('GL.notes.some(n => /Caught .* logged as your encounter/.test(n.html))'), 'the Coach says so');
  // a catch from before the fix, in the run with no encounter logged for its area: put right; a gift is left alone
  run(`S.run.enc = {}; GL.notes = []; GL.battle = null;
    S.roster.push({ key: 'mon-c', pid: 9, s: ${sid('Pidgey')}, lv: 3, box: 'party', met: 'Route 1 (gift)' });
    reconcileEnc();`);
  assert(run(`S.run.enc['${area}'] && S.run.enc['${area}'].key`) === 'mon-b', 'the earlier catch is logged to its area');
  assert(Object.keys(run('S.run.enc')).length === 1, 'nothing else: ' + JSON.stringify(run('S.run.enc')));
});

test('coach: Rare Candies to the cap after a catch (v55): offered on your own runs, by itself when the Coach battled; they stop where a move with four known is offered', () => {
  const run = coachScope();
  const ponyta = sid('Ponyta'), hoothoot = sid('Hoothoot'), bulbasaur = sid('Bulbasaur');
  run(`D = __D; E = __E; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {};`);
  // Ponyta at 5 knows four moves and is offered a fifth move (172) at 8: the candies stop there for the player
  const p = run(`candyPlan({ s: ${ponyta}, lv: 5, mv: [45, 98, 23, 39] }, 15)`);
  assert(p.to === 8 && p.stopAt === true && p.move === 172, 'Ponyta stops at Lv 8: ' + JSON.stringify(p));
  assert(run(`candyPlan({ s: ${ponyta}, lv: 5, mv: [45, 98, 23] }, 8).stopAt`) === false, 'with three moves known, the move at 8 is learned by itself');
  // Bulbasaur evolves at 16 and Ivysaur offers nothing new there: no stop, and A goes through the evolution
  const b = run(`candyPlan({ s: ${bulbasaur}, lv: 15, mv: [33, 45, 73, 345] }, 16)`);
  assert(b.to === 16 && b.stopAt === false, 'Bulbasaur to 16 with no stop: ' + JSON.stringify(b));
  assert(run(`candyEvoRisk({ s: ${bulbasaur}, lv: 16, mv: [33, 45, 73, 345] })`) === false, 'no move offered by the evolution');
  // Hoothoot evolves at 16 into Noctowl, which is offered a move there: the plan stops, and A is never pressed through it
  assert(run(`candyPlan({ s: ${hoothoot}, lv: 15, mv: [33, 45, 73, 345] }, 20).to`) === 16, 'Hoothoot stops at its evolution\'s move');
  assert(run(`candyEvoRisk({ s: ${hoothoot}, lv: 16, mv: [33, 45, 73, 345] })`) === true, 'Noctowl\'s move at 16 is the player\'s choice');
  assert(run(`candyEvoRisk({ s: ${hoothoot}, lv: 16, mv: [33, 45, 73] })`) === false, 'unless a slot is free');
  // a catch: offered on your own run; levelled by itself when "Let the Coach battle" was on for that battle
  const caught = coach => run(`GL.candyOffer = null; S.run.enc = {};
    S.roster = [{ key: 'mon-a', pid: 1, s: ${bulbasaur}, lv: 6, box: 'party', met: 'Starter' }, { key: 'mon-b', pid: 77, s: ${ponyta}, lv: 4, box: 'party', met: 'Route 1' }];
    GL.battle = { kind: 'wild', area: 'Route 1', foeS: ${ponyta}, foePid: 77, shiny: false, encOn: true, checks: [], lines: [], turnLines: [], fainted: new Set() };
    GL.pilot = ${coach ? '{ B: GL.battle }' : 'null'};
    GL.st = { phase: 'overworld', result: 'caught' };
    endBattle(); JSON.stringify(GL.candyOffer)`);
  const mine = JSON.parse(caught(false)), coached = JSON.parse(caught(true));
  assert(mine && mine.pid === 77 && mine.auto === false, 'your catch gets the Level to cap offer: ' + JSON.stringify(mine));
  assert(coached && coached.pid === 77 && coached.auto === true, 'a catch the Coach battled for is levelled by itself: ' + JSON.stringify(coached));
});

test('coach: "Set up my party like this" in the game (v56): items handed over are taken first, every give comes from the bag, then the plan\'s order', () => {
  const run = coachScope();
  run(`D = __D; E = __E; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {};
    S.roster = [{ key: 'a', pid: 1, s: 1, lv: 10, box: 'party' }, { key: 'b', pid: 2, s: 4, lv: 10, box: 'party' }, { key: 'c', pid: 3, s: 7, lv: 10, box: 'party' }];
    GL.party = [{ pid: 1, s: 1, it: 139 }, { pid: 2, s: 4, it: null }, { pid: 3, s: 7, it: 110 }];`);
  // the plan brings c (lead) and a; c hands its item (110) to a, which held 139
  const res = `({ lineup: [0, 1], roster: [{ key: 'c' }, { key: 'a' }], lead: 0, script: null, grid: [[], []],
    setupBy: { a: { it: 110, itFrom: 139 }, c: { it: null, itFrom: 110 } }, gives: { c: 'a' }, before: {} })`;
  const steps = JSON.parse(run(`JSON.stringify(setupSteps(${res}))`));
  assert(JSON.stringify(steps) === JSON.stringify([{ op: 'take', pid: 3 }, { op: 'give', pid: 1, item: 110 }, { op: 'swap', pid: 1, with: 3 }, { op: 'swap', pid: 2, with: 1 }]),
    'take from c, give a the item, then c, a, b: ' + JSON.stringify(steps));
  // what's already so in the game needs no step
  run(`GL.party = [{ pid: 3, s: 7, it: null }, { pid: 1, s: 1, it: 110 }, { pid: 2, s: 4, it: null }]`);
  assert(run(`setupSteps(${res}).length`) === 0, 'set up already: nothing to press');
});

test('coach: a party set-up that stops (v98) goes back to the map and on (v142), and keeps on the card and in the run log what ended it', () => {
  const run = coachScope();
  run(`D = __D; E = __E; ADV = __ADV; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {}; healFill = r => r;
    S.roster = 'abcdefg'.split('').map((key, i) => ({ key, pid: i + 1, s: 1 + i, lv: 10, box: i < 6 ? 'party' : 'box' }));
    GL.party = [1, 2, 3, 4, 5, 6].map(pid => ({ pid, s: pid, it: null }));
    GL.pc = [{ pid: 7, s: 7, it: 0, boxNo: 2, slot: 4 }];
    __goals = []; __log = []; __t = [];
    PLAY = { inGame: true, speed: 1, setSpeed(v) { this.speed = v; }, pilot(g) { if (g) __goals.push(g); return g ? __goals.length : 0; } };
    runLog = (k, d) => __log.push(Object.assign({ k }, d));
    setTimeout = (f, ms) => { __t.push([f, ms]); return __t.length; }; clearTimeout = () => {};`);
  const res = `({ lineup: [0, 1], roster: [{ key: 'g' }, { key: 'a' }], lead: 0, script: null, grid: [[], []], setupBy: {}, gives: {}, before: {} })`;
  const tick = () => run(`__t.splice(0).forEach(([f]) => f())`), last = () => JSON.parse(run('JSON.stringify(__goals[__goals.length - 1])'));
  run(`__res = ${res}; setupParty(__res, 0)`);
  assert(run('__goals.length') === 1 && last().steps[0].op === 'deposit', 'the set-up is pressed in the game');
  // a snag at its second step: back to the map first (a goal with no steps), then the steps again from the game as it is
  run(`onSetup({ id: 1, ok: false, why: 'stuck', done: 1, at: 1 })`); tick();
  assert(run('__goals.length') === 2 && last().steps.length === 0, 'back to the map');
  run(`onSetup({ id: 2, ok: true, why: 'done', done: 0 })`); tick();
  assert(run('__goals.length') === 3 && last().steps.length > 0 && run('setupStopped(0)') === null, 'and on, nothing on the card meanwhile');
  // the player's own button ends it there: the reason stays on the card
  run(`onSetup({ id: 3, ok: false, why: 'you', done: 1, at: 1 })`); tick();
  assert(run('__goals.length') === 3 && run('GL.setup') === null, 'no other try');
  const L = JSON.parse(run('JSON.stringify(setupStopped(0))'));
  assert(L && L.why === 'you' && L.done === 2, 'the stop is kept for the card: ' + JSON.stringify(L));
  assert(run('setupStopped(1)') === null, 'only for its own fight');
  const log = JSON.parse(run('JSON.stringify(__log)')), rounds = log.filter(e => e.k === 'setup');
  assert(rounds.length === 2 && rounds.every(e => /^[dwtgs]+$/.test(e.ops) && e.ops.length === e.of) && rounds[0].round === 1 && rounds[1].round === 2 && rounds[0].ops.startsWith('dw') && /^withdraw:7/.test(rounds[0].at) && log[log.length - 1].k === 'setupEnd',
    'both rounds in the run log, each with its steps and where it stopped, then how it ended: ' + JSON.stringify(log));
  assert(/Party set-up for .+ stopped \(.+\) after 1 of \d+ changes/.test(run(`runLogText(__log.map(e => Object.assign({ at: 0 }, e)), 1)`)), 'the run log says it in words');
  // one that ends done clears the card
  run(`GL.party = [{ pid: 7, s: 7, it: null }, { pid: 1, s: 1, it: null }]; GL.pc = []; setupParty(__res, 0)`); tick();
  assert(run('setupStopped(0)') === null, 'done: nothing to say on the card');
});

test('coach: the party set-up teaches the plan\'s Move Relearner moves in the game (v98), each over the move the plan drops, and says which it couldn\'t', () => {
  const run = coachScope();
  run(`D = __D; E = __E; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {}; healFill = r => r; hasRelearner = () => true;
    S.roster = [{ key: 'a', pid: 1, s: 1, lv: 20, box: 'party', mv: [33, 45, 22, 14] }, { key: 'b', pid: 2, s: 4, lv: 20, box: 'party', mv: [10, 45, 52, 43] }];
    GL.party = [{ pid: 1, s: 1, it: null, mv: [33, 45, 22, 14] }, { pid: 2, s: 4, it: null, mv: [10, 45, 52, 43] }];
    __goals = []; __log = []; __t = [];
    PLAY = { inGame: true, speed: 1, setSpeed(v) { this.speed = v; }, pilot(g) { if (g) __goals.push(g); return g ? __goals.length : 0; } };
    runLog = (k, d) => __log.push(Object.assign({ k }, d));
    setTimeout = (f, ms) => { __t.push([f, ms]); return __t.length; };`);
  // a gets two old level-up moves back (the Move Relearner) and a TM; b a move on the way to the cap and a tutor's:
  // only a's two are pressed in the game, each with the move it replaces and the plan's four
  const res = `({ lineup: [0, 1], roster: [{ key: 'a' }, { key: 'b' }], lead: 0, script: null, grid: [[], []], gives: {}, before: {},
    setupBy: { a: { mv: [33, 73, 79, 92], mvFrom: [33, 45, 22, 14], teach: [{ id: 73, lv: 7, forget: 45 }, { id: 79, lv: 13, forget: 22 }, { id: 92, tm: 6, forget: 14 }] },
      b: { mv: [10, 98, 52, 108], mvFrom: [10, 45, 52, 43], teach: [{ id: 98, lv: 22, up: 22, forget: 45 }, { id: 108, tutor: true, forget: 43 }] } } })`;
  const keep = [33, 73, 79, 92], want = [{ op: 'relearn', pid: 1, move: 73, forget: 45, keep }, { op: 'relearn', pid: 1, move: 79, forget: 22, keep }];
  const steps = JSON.parse(run(`JSON.stringify(setupSteps(${res}))`));
  assert(JSON.stringify(steps) === JSON.stringify(want), 'a\'s two relearns, nothing else: ' + JSON.stringify(steps));
  run('hasRelearner = () => false');
  assert(run(`setupSteps(${res}).length`) === 0, 'before the trial in Cerulean: none (they stay on the checklist)');
  run('hasRelearner = () => true');
  // pressed in the game: Leech Seed taught, Sleep Powder not in the relearner's list
  run(`__res = ${res}; setupParty(__res, 0)`);
  assert(JSON.stringify(JSON.parse(run('JSON.stringify(__goals[0])')).steps) === JSON.stringify(want), 'the goal carries them');
  run(`GL.party[0].mv = [33, 73, 22, 14]; onSetup({ id: 1, ok: true, why: 'done', done: 1, missed: [], nolearn: [{ pid: 1, move: 79, why: 'nolist' }] })`);
  run(`__t.splice(0).forEach(([f]) => f())`);   // (v142) the next round: nothing left it can do
  run(`__t.splice(0).forEach(([f]) => f())`);
  const note = run(`GL.notes[0].html + ' ' + (GL.notes[0].more || []).join(' ')`), nm = id => run(`mvName(${id})`);   // (v119) the details are its lines
  assert(new RegExp(`Taught at the Move Relearner: .*${nm(73)}`).test(note) && new RegExp(`Not taught: .*${nm(79)} \\(it isn’t in the Move Relearner’s list\\)`).test(note), 'the note says which: ' + note);
  assert(run(`setupSteps(${res}).length`) === 0, 'not tried again: one taught, the other not in the list');
  const log = JSON.parse(run('JSON.stringify(__log)'));
  assert(log.length === 2 && log[0].ops === 'rr' && log[0].nolearn === 'nolist' && log[1].k === 'setupEnd', 'in the run log: ' + JSON.stringify(log));
  assert(/moves not taught \(not in its list\)/.test(run(`runLogText(__log.map(e => Object.assign({ at: 0 }, e)), 1)`)), 'and in its words');
});

test('coach (v117): the live battle has the Wish the text shows, keyed to the wisher\'s spot, until it comes true', () => {
  const run = coachScope(), lib = require('./lib');
  run('(x => { LIVE = x; })')(require(path.join(APP, 'live.js'))(lib.D, require(path.join(APP, 'save.js'))(lib.D)));   // the game read's helpers
  run(`D = __D; E = __E; SIM = __SIM; S.example = false; S.run = { postgame: false }; paintSoon = () => {};
    __g = (s, lv, mv, pid) => ({ pid, s, lv, nat: 0, ab: E.sp(s).a[0], it: null, mv: mv.map(n => D.moves.find(m => m.f === n).i), iv: [31, 31, 31, 31, 31, 31], ev: [0, 0, 0, 0, 0, 0], hp: 60, maxHp: 100, status: '' });
    __bm = g => ({ s: g.s, pid: g.pid, hp: g.hp, maxHp: g.maxHp, status: '', boosts: {}, item: null, status2: 0, mv: g.mv.slice(), pp: [] });
    GL.party = [__g(68, 30, ['Bulk Up', 'Cross Chop'], 1)]; GL.enemy = [__g(36, 30, ['Wish', 'Yawn', 'Swagger', 'Protect'], 2)];
    GL.mons = [__bm(GL.party[0]), __bm(GL.enemy[0])]; GL.st = { phase: 'battle', idx: [0, 0, 0, 0], nb: 2 };
    __B = GL.battle = { kind: 'trainer', turn: 2, turns: [{ lines: ['The opposing Clefable used Wish!', 'Machamp used Bulk Up!'] }], turnLines: [], prompt: { at: Date.now() } };`);
  const wish = () => JSON.parse(run('JSON.stringify((gameBattle() || {}).a && gameBattle().a.wish || null)'));
  const w = wish();
  assert(w && w[0] && w[0].left === 1 && w[0].name === 'Clefable' && w[0].hp === Math.floor(run('gameBattle().a.team[0].maxHp') / 2), 'coming for them at the end of this turn, half its HP: ' + JSON.stringify(w));
  run(`__B.turn = 3; __B.turns.push({ lines: ['The opposing Clefable used Yawn!', 'The opposing Clefable’s Wish came true!', 'The opposing Clefable regained health!'] })`);
  assert(!wish(), 'gone once it came true: ' + JSON.stringify(wish()));
});

test('coach: the played-out check decides each turn (v99): sure knockouts checked too, its leader shown as rounds finish, no vetoes, kept once done', async () => {
  const run = coachScope();
  run(`D = __D; E = __E; SIM = __SIM; S.example = false; S.run = { postgame: false }; paintSoon = () => {};
    __st = SIM.newBattle([__mon('Pikachu', 15, { moves: ['Growl', 'Thunder Shock'] }), __mon('Onix', 20, { moves: ['Rock Throw', 'Tackle'] })], [__mon('Pidgey', 10, { moves: ['Gust', 'Tackle'] })], { lead: 0 });
    __st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() };
    SIM.begin(__st, SIM.expectedDice());
    __st.p.team[0].hp = Math.ceil(__st.p.team[0].maxHp * 0.1); __st.a.team[0].hp = Math.ceil(__st.a.team[0].maxHp * 0.2);
    GL.mons = [{ s: 25, lv: 15 }]; GL.party = [{ pid: 1, s: 25, hp: 4 }, { pid: 2, s: 95, hp: 40 }];
    __B = GL.battle = { kind: 'trainer', turn: 1, turns: [], prompt: { at: Date.now() }, adv: { sig: 'x' } };
    inWorker = (msg, onP) => { __msg = msg; __onP = onP; return new Promise((res, rej) => { __res = res; __rej = rej; }); };
    startCheck(__B, __st);`);
  // a sure knockout (Thunder Shock on a 20% Pidgey before it moves) is played out too, on the study's rounds then 32
  const msg = JSON.parse(run('JSON.stringify(__msg)'));
  assert(msg.kind === 'live' && msg.input.cands.length >= 2 && msg.input.cands[0].label === 'Use Thunder Shock', 'the sure knockout and the rest go to the check: ' + msg.input.cands.map(c => c.label).join(', '));
  assert(JSON.stringify(msg.opts.rounds) === '[8,8,16,32]' && msg.opts.zPick === 1.5 && msg.opts.deeper && msg.opts.deeper.closeRound > 0, 'rounds of 8, 8, 16, then 32; zPick 1.5: ' + JSON.stringify(msg.opts));
  // (v101) the learned chooser is off on the page: the planner plays your side in the check's battles
  assert(!msg.opts.plannerOpts, 'the planner plays your side: ' + JSON.stringify(msg.opts.plannerOpts));
  run(`__c = __msg.input.cands; __B.adv.opts = __c.map((c, k) => Object.assign({}, c, { risk: k === 1 ? 0.9 : 0, sureKO: k === 0 }));
    __sw = __c.findIndex(c => c.type === 'switch');
    __row = c => ({ key: c.key, label: c.label, n: 8, pWin: 0.5, pNoLoss: 0.5, expLosses: 1, u: 0 })`);
  // no answer yet: thinking, and the Coach battling for you waits
  assert(run('thinking(__B)') && run('turnPick(__B)') === null && run('checking(__B)'), 'thinking until the first round is in');
  // the first round's leader: a switch away from the sure knockout (v92 kept the knockout), into one that likely faints
  // (v83 kept the safe pick): shown, not kept, and the Coach battling for you still waits
  run(`__onP(0.3, '', { partial: true, round: 1, pick: __c[__sw], list: __c.map(__row) })`);
  // (v129) ...unless the planner rates that switch likely to lose a Pokémon and its own pick safe: the early read waits
  // for the finished check then
  run('__B.adv.opts[__sw].risk = 0.9');
  assert(!run('thinking(__B)') && run('turnPick(__B).key') === run('__c[0].key') && run('checking(__B)'), 'an early read into a likely faint waits (v129)');
  run('__B.adv.opts[__sw].risk = 0.3');
  assert(!run('thinking(__B)') && run('turnPick(__B).key') === run('__c[__sw].key') && run('checking(__B)'), 'the leader so far is shown, no vetoes');
  assert(!run('lockedNow(__B)') && /Still playing it out… 30%/.test(run('checkSoFar(__B)')), 'not kept while it deepens; the card says so');
  run(`__onP(0.6, '', { partial: true, round: 2, pick: __c[0], list: __c.map(__row) })`);
  assert(run('turnPick(__B).key') === run('__c[0].key'), 'a new leader shows');
  // done: its pick for the rest of the turn; nothing to wait for
  run(`__res({ n: 64, pick: __c[__sw], best: __c[__sw], list: __c.map(__row), battles: 120 })`);
  await new Promise(r => setImmediate(r));
  assert(run('__B.check.state') === 'done' && run('turnPick(__B).key') === run('__c[__sw].key') && run('lockedNow(__B)') && !run('checking(__B)') && run('checkSoFar(__B)') === '', 'done: kept for the turn');
  const calls = JSON.parse(run('JSON.stringify(__B.calls)'));
  assert(calls.map(c => c.k + ':' + (c.by || '')).join(' ') === 'think: pick:held pick:lead pick:lead pick:check', 'the run log has each pick with where it came from: ' + JSON.stringify(calls));
  // a check with no answer after 20 seconds: the planner's pick, kept; one still deepening after 45: its leader, kept
  run(`__B.turn = 2; __B.check = { sig: 'x', state: 'running', frac: 0.1, at: Date.now() - 21000, lead: null }`);
  assert(!run('thinking(__B)') && run('turnPick(__B).key') === run('__c[0].key') && run('lockedNow(__B)'), 'no answer in 20 s: the planner\'s pick');
  run(`__B.turn = 3; __B.check = { sig: 'x', state: 'running', frac: 0.8, at: Date.now() - 46000, lead: { partial: true, round: 3, pick: __c[__sw], list: [] } }`);
  assert(run('turnPick(__B).key') === run('__c[__sw].key') && run('lockedNow(__B)') && !run('checking(__B)'), 'still deepening after 45 s: its leader, kept');
  assert(/c\.by === 'lead' \? ' \[check so far\]'/.test(fs.readFileSync(path.join(APP, 'coach/battle.js'), 'utf8')), 'the run log text names a leader so far');
});

test('coach: "Set up my party like this" brings the plan\'s Pokémon out of the PC (v57): room made first, items handed over before a deposit', () => {
  const run = coachScope();
  run(`D = __D; E = __E; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {};
    S.roster = 'abcdefg'.split('').map((key, i) => ({ key, pid: i + 1, s: 1 + i, lv: 10, box: i < 6 ? 'party' : 'box' }));
    GL.party = [1, 2, 3, 4, 5, 6].map(pid => ({ pid, s: pid, it: pid === 6 ? 300 : null }));
    GL.pc = [{ pid: 7, s: 7, it: 50, boxNo: 2, slot: 4 }];`);   // (v74) the PC as Radical Red stores it (coach/setup.js pcMons)
  // the plan brings g (lead, in the PC, to hold nothing) and a, which gets f's item; f stays behind
  const res = `({ lineup: [0, 1], roster: [{ key: 'g' }, { key: 'a' }], lead: 0, script: null, grid: [[], []],
    setupBy: { a: { it: 300, itFrom: null }, g: { it: null, itFrom: 50 } }, gives: { f: 'a' }, before: {} })`;
  const steps = JSON.parse(run(`JSON.stringify(setupSteps(${res}))`));
  const head = [{ op: 'take', pid: 6 }, { op: 'deposit', pid: 6 }, { op: 'withdraw', pid: 7 }, { op: 'take', pid: 7 }, { op: 'give', pid: 1, item: 300 }];
  assert(JSON.stringify(steps.slice(0, 5)) === JSON.stringify(head), 'f\'s item first, f into the PC, g out, g\'s item, a\'s: ' + JSON.stringify(steps));
  const ids = [1, 2, 3, 4, 5, 7];
  for (const x of steps.slice(5)) { assert(x.op === 'swap', 'then only swaps'); const i = ids.indexOf(x.pid), j = ids.indexOf(x.with); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  assert(ids[0] === 7 && ids[1] === 1, 'g leads, a second: ' + ids);
  // with room in the party, nobody goes in
  run(`GL.party = GL.party.slice(0, 4)`);
  const s2 = JSON.parse(run(`JSON.stringify(setupSteps(${res}))`));
  assert(!s2.some(x => x.op === 'deposit') && s2.some(x => x.op === 'withdraw' && x.pid === 7), 'room: only g comes out: ' + JSON.stringify(s2));
  // (v98) the PC is read every few seconds, so what a boxed Pokémon holds can be out of date: one that comes out gets
  // the plan's give all the same (the game thread skips it if it's already so), and a giver its take
  run(`GL.party = [1, 2, 3, 4, 5, 6].map(pid => ({ pid, s: pid, it: null })); GL.pc = [{ pid: 7, s: 7, it: 300, boxNo: 2, slot: 4 }]`);
  const res3 = `({ lineup: [0, 1], roster: [{ key: 'g' }, { key: 'a' }], lead: 0, script: null, grid: [[], []],
    setupBy: { g: { it: 300, itFrom: 50 } }, gives: {}, before: {} })`;
  const s3 = JSON.parse(run(`JSON.stringify(setupSteps(${res3}))`));
  assert(s3.some(x => x.op === 'withdraw' && x.pid === 7) && s3.some(x => x.op === 'give' && x.pid === 7 && x.item === 300), 'g comes out and gets its item, though the PC read says it has it: ' + JSON.stringify(s3));
  const res4 = `({ lineup: [0, 1], roster: [{ key: 'g' }, { key: 'a' }], lead: 0, script: null, grid: [[], []],
    setupBy: { a: { it: 300, itFrom: null }, g: { it: null, itFrom: 300 } }, gives: { g: 'a' }, before: {} })`;
  run(`GL.pc = [{ pid: 7, s: 7, it: 0, boxNo: 2, slot: 4 }]`);
  const s4 = JSON.parse(run(`JSON.stringify(setupSteps(${res4}))`));
  assert(s4.some(x => x.op === 'take' && x.pid === 7), 'g hands its item over: taken, though the PC read says it holds nothing: ' + JSON.stringify(s4));
  // a Pokémon of the plan that isn't in the game's PC (yet) stays on the checklist
  run(`GL.pc = []`);
  assert(!JSON.parse(run(`JSON.stringify(setupSteps(${res}))`)).some(x => x.op === 'withdraw'), 'not in the PC: no withdrawal');
});

test('v125 set-up: an item on a Pokémon in your box (Leftovers on a boxed Snorlax) is fetched: out of the PC, taken, back in', () => {
  const run = coachScope();
  run(`D = __D; E = __E; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {};
    S.roster = 'abcdefg'.split('').map((key, i) => ({ key, pid: i + 1, s: 1 + i, lv: 10, box: i < 6 ? 'party' : 'box' }));
    GL.party = [1, 2, 3, 4, 5, 6].map(pid => ({ pid, s: pid, it: pid === 6 ? 99 : null }));
    GL.pc = [{ pid: 7, s: 7, it: 234, boxNo: 3, slot: 2 }];`);
  // the plan brings a-f as they are; a gets g's Leftovers (g stays in the box)
  const res = `({ lineup: [0, 1, 2, 3, 4, 5], roster: 'abcdef'.split('').map(key => ({ key })), lead: 0, script: null, grid: [[], [], [], [], [], []],
    setupBy: { a: { it: 234, itFrom: null } }, gives: { g: 'a' }, before: { g: { it: 234 } } })`;
  const steps = JSON.parse(run(`JSON.stringify(setupSteps(${res}))`));
  const want = [{ op: 'deposit', pid: 6 }, { op: 'withdraw', pid: 7 }, { op: 'take', pid: 7 }, { op: 'deposit', pid: 7 }, { op: 'withdraw', pid: 6 }, { op: 'give', pid: 1, item: 234 }];
  assert(JSON.stringify(steps.slice(0, 6)) === JSON.stringify(want), 'full party: the last steps aside, g out, its item, g back, the last out, a gets it: ' + JSON.stringify(steps));
  assert(!steps.some(x => x.op === 'take' && x.pid === 6), 'the one that stepped aside keeps its own item');
  // with room in the party, nobody steps aside
  run(`GL.party = GL.party.slice(0, 5); S.roster[5].box = 'box'`);
  const res2 = `({ lineup: [0, 1, 2, 3, 4], roster: 'abcde'.split('').map(key => ({ key })), lead: 0, script: null, grid: [[], [], [], [], []],
    setupBy: { a: { it: 234, itFrom: null } }, gives: { g: 'a' }, before: { g: { it: 234 } } })`;
  const s2 = JSON.parse(run(`JSON.stringify(setupSteps(${res2}))`));
  const want2 = [{ op: 'withdraw', pid: 7 }, { op: 'take', pid: 7 }, { op: 'deposit', pid: 7 }, { op: 'give', pid: 1, item: 234 }];
  assert(JSON.stringify(s2.slice(0, 4)) === JSON.stringify(want2), 'room: g out, its item, g back, a gets it: ' + JSON.stringify(s2));
});

test('v126 nature: the summary\'s nature change and the set-up write it in the game, and the Coach keeps knowing the Pokémon', async () => {
  const run = coachScope();
  run(`D = __D; E = __E; ADV = __ADV; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {}; following = () => true;
    S.roster = 'abc'.split('').map((key, i) => ({ key, pid: 100 + i, s: 226, lv: 50, nat: 0, box: i < 2 ? 'party' : 'box' }));
    GL.party = [100, 101].map(pid => ({ pid, s: 226, nat: 0 })); GL.pc = [{ pid: 102, s: 226, it: 0, boxNo: 1, slot: 0 }];
    var __asked = []; PLAY = { inGame: true, speed: 3, setSpeed() {}, pilot: () => 0, nature: async (pid, nat, base) => { __asked.push([pid, nat, base.length]); return { ok: true, pid: pid + 1000 }; } };`);
  assert(run('natInGameOk(S.roster[0]) && natInGameOk(S.roster[2])'), 'party and PC: yes');
  assert(!run(`natInGameOk({ pid: 5, box: 'dead' })`), 'a fainted one: no');
  run(`GL.setup = { census: new Set([100, 101, 102]) }`);
  assert(await run('natInGame(S.roster[0], 5, true)'), 'done');
  assert(run('S.roster[0].pid === 1100 && S.roster[0].nat === 5 && GL.party[0].pid === 1100 && GL.setup.census.has(1100) && !GL.setup.census.has(100)'), 'its new personality kept everywhere the Coach looks');
  run('GL.setup = null');
  // the plan wants c (in the PC) Bold: the set-up's natures
  const res = `({ lineup: [0, 1], roster: [{ key: 'b' }, { key: 'c' }], lead: 0, setupBy: { b: { nat: 0, natFrom: 0 }, c: { nat: 5, natFrom: 0 } } })`;
  const nats = JSON.parse(run(`JSON.stringify(setupNats(${res}).map(([m, n]) => [m.key, n]))`));
  assert(JSON.stringify(nats) === '[["c",5]]', 'only c, to Bold: ' + JSON.stringify(nats));
  // a game that says no: the Coach's record stays as it was
  run(`PLAY.nature = async () => ({ ok: false, why: 'map' })`);
  assert(!(await run('natInGame(S.roster[1], 5, true)')) && run('S.roster[1].nat === 0 && S.roster[1].pid === 101'), 'no: nothing changed');
});

test('v127 plan: the healing items the plan was scored with stay where it put them; the six as set up is played again and a big drop asks to plan again', () => {
  const run = coachScope();
  const L = +Object.keys(lib.D.items).find(k => lib.D.items[k].n === 'Leftovers'), Sit = +Object.keys(lib.D.items).find(k => lib.D.items[k].n === 'Sitrus Berry');
  run(`D = __D; E = __E; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {}; keepPlan = () => {}; ADV = __ADV; setupSources = () => ({}); planDiffs = () => [];
    S.roster = [{ key: 'sw', s: ${sid('Swampert')}, lv: 56, nat: 0, it: ${Sit}, mv: [], box: 'party' }, { key: 'cr', s: ${sid('Cryogonal')}, lv: 56, nat: 0, it: null, mv: [], box: 'party' },
      { key: 'sn', s: ${sid('Snorlax')}, lv: 45, nat: 0, it: ${L}, mv: [], box: 'box' }];
    setupPool = () => [[${L}, 1], [${Sit}, 1]]; liveBag = () => null;`);
  // the plan: Cryogonal leads (it would get the best healing item first under the old hand-out), Swampert holds Leftovers
  const res = `({ lineup: [0, 1], roster: [{ key: 'cr' }, { key: 'sw' }], lead: 0, script: null, grid: [[], []], before: {},
    setupBy: { sw: { key: 'sw', it: ${L}, itFrom: ${Sit}, heal: true, nat: 0, natFrom: 0, mv: [], mvFrom: [] }, cr: { key: 'cr', it: ${Sit}, itFrom: null, heal: true, nat: 0, natFrom: 0, mv: [], mvFrom: [] } },
    scored: [{ key: 'cr', it: ${Sit} }, { key: 'sw', it: ${L} }], odds: { pWin: 0.96, pNoLoss: 0.64, runs: 200 } })`;
  run(`var __R = ${res}; healFill(__R)`);
  assert(run('__R.setupBy.sw.it') === L && run('__R.setupBy.cr.it') === Sit, 'Leftovers stay on Swampert, the Sitrus Berry on Cryogonal, as scored: ' + run('JSON.stringify(__R.setupBy)'));
  // the six as set up, played again: well under the plan asks to plan again; close to it says so quietly
  run(`S.planBoss = 0; planTeam = () => [{ lv: 52 }]; __R.real = { sig: realSig(realSpecs(__R), 0), odds: { pWin: 0.96, pNoLoss: 0.22, runs: 200 }, low: true }`);
  const st = JSON.parse(run('JSON.stringify(planStanding(__R))'));
  assert(st.redo && /lose nobody 22% of the time, under the plan’s 96% and 64%/.test(st.warn), 'a drop: ' + st.warn);
  run(`__R.real.low = false; __R.real.odds.pNoLoss = 0.6`);
  const st2 = JSON.parse(run('JSON.stringify(planStanding(__R))'));
  assert(!st2.redo && /played again: you win 96% and lose nobody 60%/.test(st2.note), 'close to the plan: a note: ' + st2.note);
  // the party changed since: the played-again odds no longer speak for it
  run(`S.roster[0].it = null`);
  assert(!run('realNow(__R)'), 'a different six than was played again: no word');
  // not all of the plan's six in the party: nothing to play again
  run(`S.roster[1].box = 'box'`);
  assert(run('realSpecs(__R)') === null, 'one of them in the PC: not yet');
});

test('coach: the faint log knows a Pokémon by the game\'s ten-letter spelling of its name (v104: a cut name counted a faint twice)', () => {
  const run = coachScope();
  run('D = __D; E = __E');
  const fl = sid('Fletchinder');
  assert(run(`faintNamed('Fletchindr', { s: ${fl}, nick: null })`), 'the game\'s spelling is the same Pokémon');
  assert(run(`faintNamed('Fletchinder', { s: ${fl}, nick: null })`), 'and the full name still is');
  assert(!run(`faintNamed('Snorlax', { s: ${fl}, nick: null })`), 'another name is not');
  run(`GL.party = [{ s: ${fl}, maxHp: 160, hp: 0 }]`);
  const out = JSON.parse(run(`JSON.stringify(faintsOf({ faintLog: [{ name: 'Fletchindr', turn: 7, cause: 'Earthquake' }], partyEnd: GL.party }))`));
  assert(out.length === 1 && out[0].cause === 'Earthquake', 'one faint, not two: ' + JSON.stringify(out));
});
test('coach (v106): Plan again keeps the plan when nothing it was made from has changed, and says what changed when something did', async () => {
  const run = coachScope();
  run('D = __D; E = __E');
  const { D: LD, mid } = require('./lib');
  const lefties = +Object.keys(LD.items).find(k => LD.items[k].n === 'Leftovers');
  const abra = sid('Abra'), kadabra = sid('Kadabra'), squirtle = sid('Squirtle');
  run(`var W = { runs: [], flash: [], log: [] };
    runPlan = async (key, quiet, harder, old) => { W.runs.push({ key, quiet: !!quiet, harder: !!harder, old: old ? old.id : null }); };
    flash = t => W.flash.push(t); runLog = k => W.log.push(k); planFits = r => !!r && !r.gone;
    S.planBoss = D.bosses.findIndex(b => b.n === 'Brock'); S.plans = {};
    S.roster = [{ key: 'a', s: ${abra}, lv: 20, box: 'party' }, { key: 'b', s: ${squirtle}, lv: 20, box: 'party' }];
    var BASIS = 'B1'; planBasis = () => BASIS;`);
  // nothing changed: the plan stands, nothing is searched
  run(`S.plans.k = { id: 'p1', basis: 'B1' }`);
  assert(run(`planAgain('k', 'card')`) === null && run('W.runs.length') === 0 && run('S.plans.k.id') === 'p1', 'the plan stands');
  assert(run('W.log.join()') === 'planKept' && /Nothing that changes this fight has changed/.test(run('W.flash[0]')), 'and it says so: ' + run('W.flash[0]'));
  // Think harder always searches again, with the plan you have in the race
  await run(`planAgain('k', 'card', true, true)`);
  assert(run('JSON.stringify(W.runs[0])') === JSON.stringify({ key: 'k', quiet: true, harder: true, old: 'p1' }) && !run('S.plans.k'), 'Think harder searches: ' + run('JSON.stringify(W.runs)'));
  // something changed, the odds dropped, or a plan from before v106: planned again, the plan you have in the race
  run(`S.plans.k = { id: 'p2', basis: 'B1' }; BASIS = 'B2'`); await run(`planAgain('k', 'plan page')`);
  run(`S.plans.k = { id: 'p3', basis: 'B2', check: { drop: true } }`); await run(`planAgain('k', 'plan page')`);
  run(`S.plans.k = { id: 'p4' }`); await run(`planAgain('k', 'plan page')`);
  run(`S.plans.k = { id: 'p5', basis: 'B2', gone: true }`); await run(`planAgain('k', 'plan page')`);
  assert(run('W.runs.map(x => x.old).join()') === 'p1,p2,p3,p4,', 'planned again each time, a plan that no longer fits not in the race: ' + run('JSON.stringify(W.runs)'));
  // what changed, in words
  const bi = run('S.planBoss');
  const base = (cap, mons, pool, moves) => JSON.stringify(['normal', bi, cap, [[74, cap, 0]], mons, pool, moves]);
  const was = base(20, [['a', abra, 20, 'Synchronize', null, null], ['b', squirtle, 20, 'Torrent', null, null]], [], [['a', [mid('Confusion')]], ['b', [mid('Water Gun')]]]);
  const now = base(22, [['a', kadabra, 22, 'Synchronize', null, null], ['b', squirtle, 21, 'Torrent', null, null], ['c', squirtle, 22, 'Torrent', null, null]], [[lefties, 1]],
    [['a', [mid('Confusion'), mid('Psybeam')]], ['b', [mid('Water Gun')]], ['c', [mid('Water Gun')]]]);
  const why = run(`basisDiff(${JSON.stringify(was)}, ${JSON.stringify(now)})`);
  assert(/the level cap is 22 \(was 20\)/.test(why) && /Abra evolved/.test(why) && /Squirtle Lv 20 → 21/.test(why) && /one of yours joined/.test(why), 'the Pokémon: ' + why);
  assert(/you have Leftovers now/.test(why) && /Abra can learn Psybeam/.test(why), 'items and moves: ' + why);
  assert(run(`basisDiff(${JSON.stringify(was)}, ${JSON.stringify(was)})`) === '' && run(`basisDiff('', ${JSON.stringify(was)})`) === '', 'nothing, or a plan from before v106: no words');
  // the plan page's line: kept, a near tie kept, replaced
  const v = (k, r, mean) => ({ n: 300, kept: { pWin: k }, rival: { pWin: r }, d: { mean, se: 0.02 } });
  assert(/^Planned again after: Kadabra joined\. Your plan still did best: it won 80% on the same 300 battles, the best new one 72%\.$/.test(run(`planWhyText({ why: 'Kadabra joined', keptAt: 1, keptVs: ${JSON.stringify(v(0.8, 0.72, -0.05))} })`)), 'kept');
  assert(/too close to call, so your plan stays/.test(run(`planWhyText({ keptAt: 1, keptVs: ${JSON.stringify(v(0.78, 0.8, 0.01))} })`)), 'a near tie: kept');
  assert(/Your old plan won 58% on the same 300 battles; this one 80%, clearly better/.test(run(`planWhyText({ keptVs: ${JSON.stringify(v(0.58, 0.8, 0.12))} })`)), 'replaced');
  assert(run(`planWhyText({ odds: {} })`) === '', 'a first plan: no line');
});
test('coach (v109): near-ties are called even, on the plan and on the battle card, not left as if one were sure', () => {
  const run = coachScope();
  run('D = __D; E = __E');
  const sn = sid('Snorlax'), lp = sid('Lapras'), gy = sid('Gyarados'), st = sid('Starmie');
  run(`S.roster = [{ key: 'sn', s: ${sn}, lv: 50, box: 'party' }, { key: 'lp', s: ${lp}, lv: 50, box: 'party' }, { key: 'gy', s: ${gy}, lv: 50, box: 'party' }, { key: 'st', s: ${st}, lv: 50, box: 'box' }]`);
  const res = c => JSON.stringify({ odds: { pWin: 0.8, pNoLoss: 0.4 }, roster: [{ key: 'sn' }, { key: 'lp' }, { key: 'gy' }, { key: 'st' }], lineup: [0, 1, 2], lead: 0, close: c });
  const lead = { kind: 'lead', lineup: [0, 1, 2], lead: 1 }, six = { kind: 'six', lineup: [0, 1, 3], lead: 0 };
  assert(run(`planEvenText(${res([lead, six])})`) === 'Even calls: leading with Lapras and bringing Starmie instead of Gyarados did as well on the same battles. Either way is fine.', 'the plan: ' + run(`planEvenText(${res([lead, six])})`));
  assert(run(`planEvenText(${res([])})`) === '', 'no even calls: no line');
  assert(run(`planEvenText(${JSON.stringify({ odds: { pWin: 1, pNoLoss: 1 }, roster: [{ key: 'sn' }, { key: 'lp' }], lineup: [0, 1], lead: 0, close: [lead] })})`) === '', 'not where every option wins without a loss');
  // the battle card: the pick and an action within the luck of the dice of it
  const bst = "{ turn: 3, p: { slots: [0], team: [{ hp: 100 }] }, a: { slots: [0], team: [{ hp: 80 }] } }";
  const card = list => run(`(() => { const st = ${bst}; return checkHTML({ st, playout: { sig: liveSig(st), state: 'done', res: { pick: { key: 'a' }, list: ${JSON.stringify(list)} } } }); })()`);
  const top = { key: 'a', label: 'Use Ice Hammer', n: 64, pWin: 0.62, expLosses: 1.2, vs: { mean: 0, se: 0, n: 64 } };
  const sw = { key: 'c', label: 'Switch to Lapras', n: 16, pWin: 0.3, expLosses: 2, vs: { mean: -0.3, se: 0.05, n: 16 } };
  const near = card([top, { key: 'b', label: 'Use Ice Shard', n: 64, pWin: 0.61, expLosses: 1.3, vs: { mean: -0.01, se: 0.02, n: 64 } }, sw]);
  assert(/About even with Ice Shard \(61%\) on the same battles: either is fine\./.test(near) && /Others: Switch to Lapras 30%/.test(near) && !/Others:[^<]*Ice Shard/.test(near), 'a near tie is called even: ' + near);
  const clear = card([top, { key: 'b', label: 'Use Ice Shard', n: 64, pWin: 0.5, expLosses: 1.8, vs: { mean: -0.12, se: 0.03, n: 64 } }, sw]);
  assert(!/About even/.test(clear) && /Others: Ice Shard 50% · Switch to Lapras 30%/.test(clear), 'a clear gap is not: ' + clear);
});
test('coach (v110): a planned loss is said as one, with what the other way would cost', () => {
  const run = coachScope();
  run('D = __D; E = __E');
  const B = (opts, pickKey, check) => `({ adv: { sig: 's1', me: { name: 'Ariados' }, opts: ${JSON.stringify(opts)} }, check: ${check ? JSON.stringify(check) : 'null'} })`;
  const stay = { type: 'move', id: 1, key: 'm:1', label: 'Use Megahorn', risk: 0.8 }, sw = { type: 'switch', to: 2, key: 's:2', label: 'Switch to Gyarados', risk: 0.3, entryPct: 45 };
  const line = (b, pick) => run(`hardTurnLine(${b}, ${JSON.stringify(pick)})`);
  const a = line(B([stay, sw]), { type: 'move', id: 1 });
  assert(a === 'Planned loss: Ariados likely faints (80%), the cheapest choice. Switching to Gyarados: takes about 45% coming in, faints 30%.', 'staying in: ' + a);
  const done = { sig: 's1', state: 'done', res: { list: [{ key: 'm:1', n: 64, pWin: 0.62 }, { key: 's:2', n: 64, pWin: 0.48 }] } };
  assert(/ Played out: staying wins 62%, switching 48%\.$/.test(line(B([stay, sw], null, done), { type: 'move', id: 1 })), 'with the played-out odds');
  const sac = Object.assign({}, sw, { sac: true, risk: 0.7 });
  assert(line(B([sac, stay]), { type: 'switch', to: 2 }) === 'Planned loss: Gyarados likely faints coming in (70%), the cheapest choice. Staying in: Ariados faints 80%.', 'a sacrifice switch-in');
  assert(line(B([Object.assign({}, stay, { risk: 0.3 }), sw]), { type: 'move', id: 1 }) === '', 'not a planned loss under 50%');
  assert(line(B([stay]), { type: 'move', id: 1 }) === '', 'nothing to switch to: no label');
});
