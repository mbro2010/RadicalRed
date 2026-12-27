// v150: what the player saw missing from "Coach plays": the skills menu, everything free in Viridian City, a new starter every run, its own list of runs, quicker battle messages.
const fs = require('fs'), path = require('path');
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const { nextPage } = require('./page');
const APP = path.join(__dirname, '../app'), read = f => fs.readFileSync(path.join(APP, f), 'utf8');
const J = JSON.stringify, MON = 'GL.party = [mon(1)]; S.roster = [{ pid: 1, s: 158, lv: 15, box: "party", key: "a" }]';

test('v150 bot: Auto Run first of all, from the skills menu', () => {
  const run = bot(); run('GL.party = []');
  const g = run('next(here(4, 1, { 0x914: 0, 0x1040: 0 }))');
  assert(g.kind === 'skill' && g.answers.find(a => /skill would you like/.test(a[0]))[1] === 0, J(g));
});
test('v150 bot: the aide\'s Time Changer while it\'s in the lab, and the run goes on if he won\'t', () => {
  const run = bot(); run(MON);
  let g = run('next(here(4, 3, { 0x829: 0 }))'); assert(g.kind === 'talk' && g.id === 1, J(g));
  for (let i = 0; i < 8; i++) g = run('next(here(4, 3, { 0x829: 0 }))');
  assert(run('CP.on') === true && g.kind === 'go', 'after a few tries it leaves him: ' + J(g));
});
test('v150 bot: 900 Rare Candies, the PokéVial, the glasses, the Old Rod and the Pokémon Center, each until it has them', () => {
  const run = bot(); run(MON);
  let g = run('next(here(3, 1, {}, { 68: 400 }))'); assert(g.kind === 'talk' && g.id === 6, 'still short: ' + J(g));
  g = run('next(here(3, 1, {}, {}, { 0x513B: 0 }))'); assert(g.kind === 'go' && g.g === 5 && g.n === 4, 'the Center: ' + J(g));
  g = run('next(here(3, 1, { 0x1047: 0 }))'); assert(g.kind === 'go' && g.g === 5 && g.n === 2, 'the teacher: ' + J(g));
  g = run('next(here(5, 2, { 0x1047: 0 }))'); assert(g.kind === 'talk' && g.id === 1, J(g));
  g = run('next(here(5, 2, { 0x996: 0 }))'); assert(g.kind === 'talk' && g.id === 2, J(g));
  g = run('next(here(3, 1, { 0x240: 0 }))'); assert(g.kind === 'talk' && g.id === 12, J(g));
});
test('v150 bot: Infinite Repel off to hunt and on to travel; the time of day the catch advice asks for', () => {
  const run = bot(); run(MON + '; lvlStart = () => {}; catchFor = () => ({ time: "night" })');
  let g = run('next(here(3, 19, { 0x1057: 1, 0x1045: 1 }))'); assert(g.kind === 'skill' && run('CP.skill') === 1, 'repel off: ' + J(g));
  g = run('next(here(3, 19, { 0x1058: 1 }))'); assert(g.kind === 'skill' && run('CP.skill') === 3 && run('CP.clock') === 1, 'night: ' + J(g));
  g = run('next(here(3, 19, { 0x1058: 1 }, {}, { 0x5132: 2 }))'); assert(g.kind === 'hunt', 'already night: ' + J(g));
  run('S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: "caught" }])); cpReady = () => false; S.run.beaten = [3, 4]');
  g = run('next(here(1, 0, { 0x1057: 1 }))'); assert(g.kind === 'skill' && run('CP.skill') === 1, 'repel on: ' + J(g));
});
test('v150 bot: Pewter City\'s catch waits until the forest\'s last fight is won', () => {
  const run = bot(); run(MON + '; S.run.enc = Object.fromEntries(CP_CATCH.filter(c => !c[2]).map(c => [c[0], { r: "caught" }])); cpReady = () => false');
  let g = run('next(here(1, 0))'); assert(g.kind !== 'hunt' && !(g.g === 3 && g.n === 2 && /encounter/.test(run('CP.say'))), J(g));
  run('S.run.beaten = [3, 4]'); g = run('next(here(3, 2))'); assert(g.kind === 'hunt' && g.n === 2, J(g));
});
test('v150 bot: a different starter every run until all have had one', () => {
  const run = bot(); run('S.run.no = 1');
  assert(run('cpStarter().s') === 158); run('cpUsed([158])');
  assert(run('cpStarter().s') === 158, 'settled for the run');
  run('S.run = newRun(2, { mode: "normal" })'); assert(run('cpStarter().s') === 1, 'the next run takes the next one');
  run('cpUsed([158, 1]); S.run = newRun(3, { mode: "normal" })'); assert(run('cpStarter().s') === 158 && run('cpUsed().length') === 0, 'round again');
});
test('v150 bot: its runs go on its own list, once each, and nothing is learned or written for yours', () => {
  const run = bot(); run(MON + '; learned = 0; learnFromRun = () => { learned++; }; S.run.cpStarter = 158; S.run.beaten = [3]; cpKeep("wipe"); cpKeep("wipe")');
  assert(run('S.history.length') === 1 && run('S.history[0].starter') === 158 && run('S.history[0].result') === 'wipe' && run('learned') === 0);
  run('cpFresh()'); assert(run('S.history.length') === 1 && run('S.run.no') === 2 && run('S.roster.length') === 0, 'the next is run 2');
  const html = run('cpRunsHTML()'); assert(/The Coach’s runs/.test(html) && /starter Totodile/.test(html) && />Lost</.test(html), html.slice(400, 1400));
  assert(nextPage().run('typeof cpRunsHTML') === 'undefined', 'your page has your runs only');
});
test('v150 bot: losing the PokéVial puzzle isn\'t losing the run', () => {
  assert(/L\.result === 'lost' && !L\.trial/.test(read('coach/bot.js')) && /trial: B\.trial \|\| undefined/.test(read('coach/follow.js')));
});
test('v150 game thread: battle messages are only brisk while the Coach has the controls', () => {
  const w = read('emu/play-worker.js');
  assert(/let brisk = false;/.test(w) && /brisk = !!m\.goal;/.test(w) && /brisk && !pilot && !keys \? briskKeys\(\)/.test(w));
  const f = w.slice(w.indexOf('const BR = {'), w.indexOf('/** Where the player is, who'));
  let mem = {}, ew = new Uint8Array(0x40000), text = [0xBB, 0xAB, 0xFF], cb2 = 9, ctl = 0;
  const go = new Function('rd', 'rd16', 'rd32', 'LA', 'PA', 'core', f + '; return briskKeys;')(
    (a, n) => a === 1 ? Uint8Array.from(text) : Uint8Array.from([mem.op]), a => a === 0x02023E7C ? mem.held : 64,
    a => a === 7 ? cb2 : a === 8 ? ctl : a === 0x02023D74 ? 0x08001000 : mem.exec || 0, { CB2: 7, TEXT: 1 },
    { CB2_BATTLE: 9, CTRL: 8, ACT_MENU: 1, MOVE_MENU: 2, K: { B: 2 } }, { ewram: () => ew });
  const presses = n => { let k = 0; for (let i = 0; i < n; i++) k += go() ? 1 : 0; return k; };
  mem = { op: 0x12, held: 5 }; go(); assert(ew[0x23E7C] === 0, 'a message shows for a moment first');
  mem.held = 20; assert(go() === 0 && ew[0x23E7C] === 64, 'then its wait is over');
  mem = { op: 0x10 }; assert(presses(60) > 0, 'one that waits for a button gets it');
  ctl = 1; assert(presses(60) === 0, 'never at your menus'); ctl = 0;
  text = [0xBB, 0xAC, 0xFF]; assert(presses(60) === 0, 'never on a question'); text = [0xBB, 0xAB, 0xFF];
  mem = { op: 0x67 }; assert(presses(60) === 0, 'nor at a Yes/No'); mem = { op: 0x10 };
  cb2 = 3; assert(presses(60) === 0, 'only in battle');
});
