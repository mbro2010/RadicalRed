// v152: Coach plays never hunts with a Repel working, heals at the nurse, has the Nature Change man change natures, and catches in Pallet Town and on Route 21.
const fs = require('fs'), path = require('path');
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const J = JSON.stringify, read = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8'), MON = 'GL.party = [mon(1)]; S.roster = [{ pid: 1, s: 158, lv: 15, box: "party", key: "a" }]; ';
const DONE = 'S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: "caught" }])); ';

test('v152 bot: with a Repel working it never hunts: the walk is a goal of its own, then off, then the grass', () => {
  const run = bot(); run(MON + DONE + 'delete S.run.enc["Pewter City"]; S.run.beaten = [3, 4]');
  let g = run('next(here(1, 0, { 0x1057: 1, 0x1045: 1 }))'); assert(g.kind === 'go' && g.n === 2, J(g));
  for (let i = 0; i < 8; i++) { g = run('next(here(3, 2, { 0x1057: 1, 0x1045: 1 }))'); assert(g.kind === 'skill', i + ': ' + J(g)); }
  for (let i = 0; i < 6; i++) { g = run('next(here(3, 2, { 0x1057: 1, 0x1045: 1 }))'); assert(!g || g.kind !== 'hunt', 'it won\'t go off: on without the catch, not to and fro: ' + J(g)); }
  const again = bot(); again(MON + DONE + 'delete S.run.enc["Pewter City"]; S.run.beaten = [3, 4]');
  for (let i = 0; i < 30; i++) { g = again('next(here(3, 2, { 0x1057: 1, 0x1045: 1 }))'); assert(g && g.kind === 'skill', 'once it took, the next time has its own tries: ' + J(g)); again('CP.hunts = {}; next(here(3, 2, { 0x1057: 1 }))'); }
});
test('v152 bot: an ordinary Repel is walked off before it looks for a Pokémon', () => {
  const run = bot(); run(MON + 'w = here(3, 19); w.me.repel = 12');
  let g = run('next(w)'); assert(g.kind === 'pace' && g.n === 19, J(g));
  run('w.me.repel = 0'); g = run('next(w)'); assert(g.kind === 'hunt', J(g));
});
test('v152 game thread: a hunt ends itself on the map it hunts on while either Repel works', () => {
  const h = read('emu/hands.js');
  assert(/gl\.kind === 'hunt' && mk === gl\.g \* 256 \+ gl\.n && \(flag\(A\.REPEL_ON\) \|\| repelSteps\(\)\)/.test(h) && h.indexOf("end(false, 'repel'") < h.indexOf('to and fro between two tiles'));
  assert(/repel: hands\.repelSteps\(\)/.test(read('emu/play-worker.js')));
});
test('v152 bot: in a Pokémon Center the nurse, for anyone hurt or a used PokéVial; in town the nurse before the Vial', () => {
  const run = bot(); run(MON + DONE);
  let g = run('next(here(5, 4, {}, {}, { 0x5129: 6, 0x512A: 6 }))'); assert(!g || !/Healing/.test(run('CP.say')), 'nobody hurt, the Vial full: on it goes');
  g = run('next(here(5, 4, {}, {}, { 0x5129: 5, 0x512A: 6 }))'); assert(g.kind === 'talk' && g.id === 1 && /Healing/.test(run('CP.say')), 'the Vial used: ' + J(g));
  run('GL.party[0].hp = 9'); g = run('next(here(6, 5))'); assert(g.kind === 'talk' && g.id === 3, 'hurt, in Pewter\'s: ' + J(g));
  const v = '{}, { 0x5129: 6, 0x512A: 6 }';
  run(`CP.w = here(3, 2, {}, ${v}); did.length = 0; cpHeal([3, 2])`); g = run('did[0]'); assert(g.kind === 'go' && g.g === 6 && g.n === 5, 'in Pewter City: ' + J(g));
  run(`CP.w = here(3, 20, {}, ${v}); did.length = 0; cpHeal([3, 20])`); g = run('did[0]'); assert(g.kind === 'skill' && run('CP.skill') === 2, 'on the road: ' + J(g));
});
test('v152 bot: the plan\'s natures from the man right of the nurse, one Pokémon at a time, by his own list', () => {
  const run = bot(); run('GL.party = [mon(1, { nat: 0 }), mon(2, { nat: 0 })]; S.roster = [{ pid: 1, s: 158, lv: 15, box: "party", key: "a", nat: 0 }, { pid: 2, s: 158, lv: 15, box: "party", key: "b", nat: 0 }]; want = D.natures.findIndex(n => n.n === "Jolly"); setupNats = () => S.roster.filter(m => m.key === "b" && m.nat !== want).map(m => [m, want])');
  run('did.length = 0'); assert(run('cpNatures({}, { i: 6, n: "Brock" }, [3, 2])') === true); let g = run('did[0]'); assert(g.kind === 'go' && g.g === 6 && g.n === 5 && run('CP.nat') === null, 'to the Center: ' + J(g));
  run('did.length = 0'); assert(run('cpNatures({}, { i: 6, n: "Brock" }, [6, 5])') === true); g = run('did[0]'); assert(g.kind === 'talk' && g.id === 8, J(g));
  assert(run('CP.nat.slot') === 1 && run('CP.nat.row') === 3, 'the second one, and Jolly is fourth on his list');
  run('did.length = 0; cpTalk(false)'); g = run('did[0]'); assert(g.one === 1 && g.answers.find(a => a[0] === 'Which nature')[1] === 3 && g.answers.find(a => a[0] === 'free of charge')[1] === 0, J(g.answers));
  run('S.roster[1].nat = want'); assert(run('cpNatures({}, { i: 6, n: "Brock" }, [6, 5])') === false && run('CP.nat') === null, 'then on');
  run('did.length = 0; cpTalk(false)'); assert(run('did[0].one') === null && run('did[0].answers').find(a => a[0] === 'free of charge')[1] === 1, 'asked by anyone else: no');
  assert(/setupParty\(res, b\.i, \{ natDone: 'man' \}\)/.test(read('coach/bot.js')) && /nats: !!\(opt && opt\.natDone === 'man'\)/.test(read('coach/setup.js')), 'the set-up leaves them to him');
});
test('v152 bot: Pallet Town by the Old Rod, from the water\'s edge, and Route 21\'s grass', () => {
  const run = bot(); run(MON + 'S.run.enc = { "Route 1": { r: "caught" }, "Viridian City": { r: "caught" } }; used = null; PLAY.pilot = g => { used = g; return 7; }');
  let g = run('next(here(3, 1))'); assert(g.kind === 'go' && g.g === 3 && g.n === 0, J(g));
  g = run('next(here(3, 0))'); assert(g.kind === 'go' && g.near.join() === '9,17' && run('used') === null, 'to the water: ' + J(g));
  run('w = here(3, 0); w.me.x = 9; w.me.y = 16'); g = run('next(w)'); assert(!g && run('used.kind') === 'use' && run('used.id') === 0x106 && run('used.pocket') === 1 && run('CP.hunts["Pallet Town"]') === 1, 'then the rod');
  run('S.run.enc["Pallet Town"] = { r: "failed" }'); g = run('next(here(3, 0))'); assert(g.kind === 'go' && g.n === 39, 'one encounter, caught or not: ' + J(g));
  g = run('next(here(3, 39))'); assert(g.kind === 'hunt' && g.n === 39, J(g));
  run('S.run.enc = { "Route 1": { r: "caught" }, "Route 21": { r: "caught" } }; cpExtra = () => false'); g = run('next(here(3, 1, { 0x240: 0 }))'); assert(g.kind === 'hunt' && g.n === 1, 'no rod: Pallet Town is left out: ' + J(g));
});
