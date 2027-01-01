// v165: Coach plays plans for who stops it on the way: Marowak's ghost in the Pokémon Tower, and the bosses of Routes 12
// and 13, the Pokémon Mansion and Victory Road.
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const { ROM, world } = require('./romworld.js');
const fs = require('fs'), J = JSON.stringify;
const FL = but => `Object.assign(Object.fromEntries([].concat(...Object.values(CPF)).map(f => [Array.isArray(f) ? f[1] : f, 1])), { 0x3B: 1, 0x1045: 1 }, ${J(but || {})})`;
const MON = `if (!D.bosses.some(b => b.id === TOWER_MAROWAK)) D.bosses.push({ i: D.bosses.length, id: TOWER_MAROWAK, n: 'Marowak', route: true, scripted: true });
  PLAY.setSpeed = () => 0; lvlStart = () => 0; store.saveRun = () => 0; CP.on = true; cpBury = () => false; cpEvolve = () => false; cpLoot = () => false; lvlWho = () => ({ party: [], pc: [] }); GL.pc = [];
  GL.party = [mon(1, { lv: 99 })]; S.roster = [{ pid: 1, s: 158, lv: 99, box: 'party', key: 'a', nat: 0 }]; S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: 'caught' }])); S.run.tr = {};
  asked = []; cpReady = (f, b) => { asked.push(b.id); return true; };`;
const upTo = i => `S.run.beaten = CP_FIGHTS.slice(0, ${i}).filter(f => f.bi != null).map(f => f.bi);`;

test('v165 bot: Marowak’s ghost is planned for after Ruth, before the way up to 7F', () => {
  const run = bot(); run(MON); const i = run('CP_FIGHTS.findIndex(f => f.do === cpGhost)'); run(upTo(i));
  assert(run(`D.bosses[CP_FIGHTS[${i - 1}].bi].n`) === 'Ruth' && run(`D.bosses[CP_FIGHTS[${i + 1}].bi].n`) === 'Grunt');
  const ask = v => { run(`asked = []; cpDecide(here(1, 92, ${FL()}, { 359: 1 }, { 0x4059: ${v} }))`); return run('asked')[0]; };
  assert(ask(0) === 'tower-marowak', J(run('asked'))); assert(ask(1) === 369, 'beaten: the Grunt next: ' + J(run('asked')));
  run('cpReady = (f, b) => { asked.push(b.id); return false; }'); run(`did = []; cpDo = (say, g) => did.push([say, g]); asked = []; cpDecide(here(1, 92, ${FL()}, { 359: 1 }, { 0x4059: 0 }))`);
  assert(J(run('asked')) === '["tower-marowak"]' && /ghost on the stairs/.test(run('did')[0][0]), J(run('did')));
});
test('v165 bot: those on the way are planned for in turn, and no longer once past them', () => {
  const run = bot(); run(MON); const i = run('CP_FIGHTS.findIndex(f => f.bi === 85)'), W = (g, n) => `here(${g}, ${n}, Object.assign(${FL()}, { 0x246: 1 }), { 359: 1 }, { 0x4059: 1 })`; run(upTo(i));   // 0x246: Silph Co.'s Lapras taken (v172 goes for it first)
  const ask = (g, n) => { run(`asked = []; cpDecide(${W(g, n)})`); return run('asked')[0]; };
  assert(ask(3, 30) === 285, 'Luca first: ' + J(run('asked'))); run('S.run.beaten.push(cpMeets(285).i)'); assert(ask(3, 30) === 477);
  assert(ask(3, 7) === 57, 'in Fuchsia City: Brendan’s own plan');
  assert(run('cpFoes().some(x => x[1] === 0x500 + 285)') && run('cpFoes().every(x => x[1] >= 0x500)'), 'the game’s own record of them counts too');
  assert(run('CP_FIGHTS.flatMap(f => f.meet || []).every(id => cpMeets(id))'), 'each is a fight the page knows');
});
test('v165 bot: no plan for someone on the way doesn’t stop the run, and natures don’t send it back', () => {
  const src = fs.readFileSync(require('path').join(__dirname, '../app/coach/bot.js'), 'utf8');
  assert(/f\.meet \? !cpExtra\('plan:' \+ b\.i, 3\) : cpTried\('plan:'/.test(src) && /return f\.meet && !f\.nat \? false : cpNatures/.test(src));
});
test('v165 bot: the list needs nothing from files that load after it', () => {
  const src = fs.readFileSync(require('path').join(__dirname, '../app/coach/bot.js'), 'utf8'), i = src.indexOf('const CP_FIGHTS = ['), list = src.slice(i, src.indexOf('}];', i));
  assert(!/TOWER_MAROWAK/.test(list) && bot()("TOWER_MAROWAK") === 'tower-marowak', 'runs.js comes after bot.js on the page');
});
test('v165 coach: Lance fights beside you against Giovanni in Cerulean Cave, and his three are never yours', () => {
  const run = bot(), b = JSON.parse(run("(() => { const X = { bosses: JSON.parse(JSON.stringify(D.bosses)) }; pairDoubles(X); return JSON.stringify(X.bosses.find(b => b.id === 69 && !b.route)); })()")); assert(b.dbl && b.ndbl && b.bring === 3 && b.ally.n === 'Lance' && b.ally.party.length === 3 && !b.with, J(b).slice(0, 200));
  const src = fs.readFileSync(require('path').join(__dirname, '../app/coach/follow.js'), 'utf8'); assert(/D\.bosses\.filter\(b => b\.ally\)\.flatMap/.test(src), 'whoever is an ally there is told apart by his set');
});
test('v165 bot: the PokéVial is used again after a refill, however often; in Victory Road a scratch never means walking out', () => {
  const run = bot(); run(MON); run('went = []; cpDo = say => went.push(say); CP.tries.clear(); CP.skip.clear()');
  const W = n => `CP.w = here(3, 42, ${FL()}, {}, { 0x5129: ${n}, 0x512A: 6 })`;
  for (let i = 0; i < 9; i++) { run(W(6)); run(`CP.tries.delete('heal'); cpHeal([3, 42])`); run(W(5)); run(`CP.tries.delete('heal'); cpHeal([3, 42])`); }
  assert(run('went.length') === 18 && run('went.every(x => /PokéVial/.test(x))'), J(run('went.slice(-3)')));
  run(W(6)); run(`went = []; for (let i = 0; i < 5; i++) { CP.tries.delete('heal'); cpHeal([3, 42]); }`); assert(/Pokémon Center/.test(run('went[4]')), 'one that doesn’t take is still given up');
  assert(run('CP_FIGHTS.filter(f => [114, 115, 120].includes(f.bi)).every(f => f.cave)') && !run('cpVialGood()')); run(W(5)); assert(run('cpVialGood()'));
});
test('v165 bot: out for natures, it sees to them before going back in', () => {
  const run = bot(); run(MON); const i = run('CP_FIGHTS.findIndex(f => f.do === cpHole)'); run(upTo(i)); run(`S.run.beaten.push(...CP_VICTORY.map(id => cpMeets(id).i)); did = []; cpDo = (say, g) => did.push(say); said = []; cpNatures = (res, b) => { said.push(b.n); return true; }; CP.errand = [{}, { n: 'X' }]`);
  const w = `Object.assign(here(3, 1, ${FL()}, { 359: 1 }, { 0x4059: 1, 0x4064: 100, 0x4065: 100, 0x4067: 100, 0x4066: 100 }), {})`;
  run(`cpDecide(${w})`); assert(J(run('said')) === '["X"]' && !run('did.length'), J(run('did')));
  run(`CP.errand = null; cpDecide(${w})`); assert(run('said.length') === 1 && run('did.length') === 1, 'none left: on with the step');
});
test('v165 the game (needs RR_ROM): each of them stands where it says', () => {
  if (!ROM) return; const W = world(), run = bot(), R = fs.readFileSync(process.env.RR_ROM);
  const on = (g, n) => W.H.mapOf(g, n).objects.filter(o => o.script > 0x8000000 && R[o.script & 0x1ffffff] === 0x5C).map(o => R.readUInt16LE((o.script & 0x1ffffff) + 2));
  const all = [[3, 30], [3, 31], [1, 62], [1, 41]].flatMap(m => on(...m));
  for (const id of JSON.parse(run('JSON.stringify(CP_FIGHTS.flatMap(f => f.meet || []))'))) assert(id === 'tower-marowak' || all.includes(id), id + ' not there');
});
