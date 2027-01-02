// v149: "Coach plays" (plays.html): the Coach plays a new game by itself to Brock, on a page whose save, run and storage are its own.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert } = require('./lib');
const { nextPage } = require('./page');
const APP = path.join(__dirname, '../app'), read = f => fs.readFileSync(path.join(APP, f), 'utf8');
const P2 = '<script src="coach/awake.js"></script>\n<script src="coach/cover.js"></script>\n<script src="coach/bot.js"></script>\n';

test('v149 page: plays.html is index.html plus its own lines, so the two never drift apart', () => {
  const want = read('index.html').split('\n');
  const got = read('plays.html').replace(P2, '').replace('<script>window.COACH_PLAYS = true;</script>\n', '').replace('<link rel="stylesheet" href="next/plays.css">\n', '')
    .replace('  <div class="cp-bar" id="cp-bar" role="status"></div>\n', '').replace('<body class="nx cp">', '<body class="nx">').replace('<title>Coach plays · ', '<title>').split('\n');
  assert(got.length === want.length, `${got.length} lines, not ${want.length}`);
  got.forEach((l, i) => assert(l === want[i], `line ${i + 1}: ${l}`));
  assert(!read('index.html').includes('bot.js') && !read('index.html').includes('COACH_PLAYS'), 'your page never loads it');
});
test('v149 page: its run is kept under its own name, and your account is never asked for', async () => {
  let asked = 0;
  const { run, kept } = nextPage({ COACH_PLAYS: true, claude: { use: () => { asked++; return Promise.resolve(null); } } });
  assert(run('PLAYS') === true && run('LS_KEY') === 'rrcoach:plays' && run('followPref()') === true);
  const a = await run('account()'); assert(a.db === null && a.writable === false);
  run('store.saveLocal()');
  assert(Object.keys(kept).every(k => k.startsWith('rrcoach:plays')), Object.keys(kept).join());
  assert(asked === 0, 'account asked for ' + asked + ' times');
  const mine = nextPage(); assert(mine.run('PLAYS') === false && mine.run('LS_KEY') === 'rrcoach:v1');
});
test('v149 store: it reads your game file and settings, and writes nothing of yours', async () => {
  const src = read('play.js'), a = src.indexOf('  function playsStore('), b = src.indexOf('  function createPlay(', a);
  const make = new Function(src.slice(a, b) + '; return playsStore;')();
  const db = o => ({ o, get: async k => o[k], put: async (k, v) => { o[k] = v; }, del: async k => { delete o[k]; }, listSaves: async () => o.saves || [] });
  const yours = db({ rom: 'ROM', settings: { sound: true }, resume: 'YOURS', saves: ['yours'] }), before = JSON.stringify(yours.o), own = db({}), s = make(own, yours);
  assert(await s.get('rom') === 'ROM' && (await s.get('settings')).sound === true);
  assert(await s.get('resume') === undefined, 'your resume point is never seen');
  assert((await s.listSaves()).length === 0, 'nor your saves');
  await s.put('resume', 'MINE'); await s.put('settings', { sound: false }); await s.del('rom');
  assert(JSON.stringify(yours.o) === before, 'yours as they were'); assert(await s.get('resume') === 'MINE');
  assert(/PLAYS \? playsStore\(openStore\('rr-play-coach'\), yours\) : yours/.test(src) && /cloudP = PLAYS \? Promise\.resolve\(null\)/.test(src));
});
function bot() {   // tests/v150.test.js uses it too
  const pg = nextPage({ COACH_PLAYS: true }); vm.runInContext(read('coach/bot.js'), pg.box, { filename: 'bot.js' });
  pg.run(`window.createFlow = __FLOW; S.run = newRun(1, { mode: 'normal' }); syncMode(); S.roster = []; TIERS = { starters: [{ s: 158, name: 'Totodile', gen: 2, ball: 2, overall: 9 }, { s: 1, name: 'Bulbasaur', gen: 1, ball: 0, overall: 5 }] };
    did = []; PLAY = { inGame: true, speed: 1, overlay() {}, hands: g => { did.push(g); return did.length; }, pilot: () => 1, look: () => Promise.resolve(null) };
    CP.on = true; GL.pc = []; GL.st = { phase: 'overworld', balls: 5, g: 3, n: 1, badgeList: [] };
    here = (g, n, flags, items, vars) => ({ vars: Object.assign({ 0x5132: 0, 0x5129: 0, 0x512A: 0, 0x513B: 1 }, vars), me: { g, n, x: 1, y: 1, free: true, repel: 0, face: 'S' }, flags: Object.assign({ 0x1040: 1, 0x103F: 1, 0x109D: 1, 0x829: 1, 0x914: 1, 0x1047: 1, 0x1058: 0, 0x240: 1, 0x996: 1, 0x1CD: 1 }, flags), items: Object.assign({ 68: 900, 349: 0 }, items) });
    mon = (pid, more) => Object.assign({ pid, s: 158, lv: 15, hp: 40, maxHp: 40, mv: [33] }, more); next = w => { did.length = 0; CP.busy = 0; cpDecide(w); return did[0] || null; };`);
  return pg.run;
}
test('v149 bot: the codes, the best starter, the parcel, in that order', () => {
  const run = bot(); run('GL.party = []');
  let g = run('next(here(4, 1, { 0x1040: 0 }))'); assert(g.kind === 'look' && run('CP.type.join()') === 'Woyaopp', JSON.stringify(g));
  g = run('next(here(4, 1))'); assert(g.kind === 'go' && g.g === 3 && g.n === 19, JSON.stringify(g));
  g = run('next(here(4, 3))'); assert(g.kind === 'talk' && g.id === 6, 'Totodile\'s ball: ' + JSON.stringify(g));
  run('GL.party = [mon(1)]; S.roster = [{ pid: 1, s: 158, lv: 15, box: "party", key: "a" }]');
  g = run('next(here(4, 3, { 0x829: 0, 0x1058: 1 }))'); assert(g.g === 5 && g.n === 3, 'the Mart: ' + JSON.stringify(g));
  g = run('next(here(4, 3, { 0x829: 0, 0x1058: 1 }, { 349: 1 }))'); assert(g.kind === 'talk' && g.id === 4, JSON.stringify(g));
  const a = run('cpAnswers()'); assert(a.find(x => x[0].startsWith('preference'))[1] === 0 && a.find(x => x[0].startsWith('instead'))[1] === 0, 'Johto for Totodile');
});
test('v149 bot: one catch an area, everyone to the cap first, and no more hunting once each is used', () => {
  const run = bot(); run('GL.party = [mon(1, { lv: 6 })]; S.roster = [{ pid: 1, s: 158, lv: 6, box: "party", key: "a" }]; lvls = 0; lvlStart = () => { lvls++; }');
  let g = run('next(here(3, 1, {}, { 68: 0 }))'); assert(g.kind === 'talk' && g.id === 6, 'Rare Candies first: ' + JSON.stringify(g));
  g = run('next(here(3, 1))'); assert(!g && run('lvls') === 1, 'then levels');
  run('GL.party[0].lv = 15; S.roster[0].lv = 15');
  g = run('next(here(3, 1))'); assert(g.kind === 'hunt' && g.n === 1, 'the one of the city it is in (v167): ' + JSON.stringify(g)); run('S.run.enc = { "Viridian City": { r: "caught" } }');
  g = run('next(here(3, 1))'); assert(g.kind === 'go' && g.n === 19, 'Route 1: ' + JSON.stringify(g));
  g = run('next(here(3, 19))'); assert(g.kind === 'hunt' && g.n === 19, 'Route 1: ' + JSON.stringify(g));
  run('S.run.enc = { "Route 1": { r: "caught" }, "Pallet Town": { r: "caught" }, "Route 21": { r: "caught" }, "Viridian City": { r: "caught" }, "Route 22": { r: "failed" } }');
  g = run('next(here(3, 1))'); assert(g.kind === 'go' && g.n === 20, 'a failed catch counts too, so Route 2: ' + JSON.stringify(g));
  run('S.run.enc["Route 2"] = S.run.enc["Viridian Forest"] = { r: "caught" }; cpReady = () => false');
  g = run('next(here(1, 0))'); assert(g.kind === 'go' && g.g === 3 && g.n === 2, 'on through the forest: ' + JSON.stringify(g));
  run('S.run.beaten = [3, 4, 5]; S.run.enc["Pewter City"] = S.run.enc["Diglett\'s Cave"] = { r: "caught" }'); g = run('next(here(6, 2))'); assert(g.kind === 'talk' && g.id === 1, 'Brock: ' + JSON.stringify(g));
});
test('v149 bot: any button is yours at once, and the same step failing over and over stops it with where', () => {
  const run = bot(); run('cpKeys()'); assert(run('CP.on') === false && /controls/.test(run('CP.say')));
  run('CP.on = true; for (let i = 0; i < 3; i++) cpTried("x", 3, "why")'); assert(run('CP.on') === true);
  run('cpTried("x", 3, "why")'); assert(run('CP.on') === false && /stuck/.test(run('CP.say')) && /Map 3\.1/.test(run('CP.why')));
});
test('v149 game thread: the hands and the look answer only when asked, and never stop the game', () => {
  const w = read('emu/play-worker.js');
  assert(/let hands = null;/.test(w) && /: hands \? handsKeys\(\) \| \(brisk/.test(w), 'nothing pressed until a goal is asked for');
  assert(/if \(!PLAYS \|\| !worker/.test(read('play.js')), 'your page can\'t ask');
  assert(/catch \(e\) \{ hands\.stop\('error'\)/.test(w));
});
test('v149 store: Start over closes the game that is up before a new one starts', () => {
  const p = read('play.js'), a = p.indexOf('async playsStart(fresh)'), f = p.slice(a, p.indexOf('return playing;', a));
  assert(f.indexOf('await quit()') > 0 && f.indexOf('await quit()') < f.indexOf("store.del('resume')") && f.indexOf("store.del('resume')") < f.indexOf('await start('), f);
});
test('v149 page: every Stop on the screen stops the Coach, not just the battle or the set-up it is in', () => {
  assert(/'pilot-stop'\) \{ if \(typeof cpKeys === 'function'\) cpKeys\(\);/.test(read('coach/draw.js')));
  assert(/typeof cpKeys === 'function'\) cpKeys\(\); candyStop\(\); setupStop\(\);/.test(read('next/panel.js')));
});
module.exports = { bot };
