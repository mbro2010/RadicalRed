// v162: a Future Sight on its way is known to the live battle and never picked again; Coach plays' order and catches.
const { test, assert, D, E, SIM, mon, mid } = require('./lib');
const { bot } = require('./v149.test.js');
const { ROM, world } = require('./romworld.js');
const J = JSON.stringify, FS = mid('Future Sight');

test('v162 Future Sight: the text says it is coming, for which side and for how long', () => {
  const T = [['Slowbro used Future Sight!', 'Slowbro foresaw an attack!', 'The opposing Onix used Protect!'], ['Slowbro used Rest!'], ['Slowbro used Rest!', 'The opposing Onix took the Future Sight attack!']];
  const at = n => SIM.fieldTimers(T.slice(0, n)).future;
  assert(at(1).a.length === 1 && at(1).a[0].left === 2 && at(1).a[0].name === 'Slowbro' && at(1).a[0].move === FS && !at(1).p.length, J(at(1)));
  assert(at(2).a[0].left === 1 && !at(3).a.length, 'it hits at the end of the third turn');
  assert(!SIM.fieldTimers([['Slowbro used Future Sight!', 'But it failed!']]).future.a.length, 'a failed one is none');
  const f = SIM.fieldTimers([['The opposing Jirachi used Doom Desire!', 'The opposing Jirachi chose Doom Desire as its destiny!']]).future; assert(f.p.length === 1 && f.p[0].move === mid('Doom Desire') && !f.a.length, 'theirs, at you');
});
const pending = st => { st.a.future = { 0: { left: 2, side: 'p', key: st.p.team[0].key, move: FS, name: st.p.team[0].name } }; return st; };
test('v162 planner: no second Future Sight at one it is already coming down on, unless it knows nothing else', () => {
  const go = moves => { const st = SIM.newBattle([mon('Slowbro', 40, { moves }), mon('Snorlax', 40)], [mon('Machamp', 40, { moves: ['Karate Chop'], key: 'b0' }), mon('Onix', 40, { key: 'b1' })], {}); st.policies = { p: SIM.plannerPolicy(), a: SIM.bossPolicy() }; return st; };
  const has = st => st.policies.p.evaluate(st, 'p').some(x => x.type !== 'switch' && x.id === FS);
  assert(has(go(['Future Sight', 'Water Gun'])), 'a first one is on the list'); assert(!has(pending(go(['Future Sight', 'Water Gun']))), 'a second one isn\'t');
  assert(has(pending(go(['Future Sight']))), 'nothing else to use');
});
test('v162 planner: in a double the one it isn\'t coming down on can still be picked', () => {
  const four = [mon('Slowbro', 40, { moves: ['Future Sight', 'Water Gun'] }), mon('Snorlax', 40, { moves: ['Tackle'] })], foes = [mon('Machamp', 40, { moves: ['Karate Chop'], key: 'b0' }), mon('Machoke', 40, { moves: ['Karate Chop'], key: 'b1' })];
  const st = pending(SIM.newBattle(four, foes, { doubles: true, lead: [0, 1] })); st.policies = { p: SIM.doublesPlanner(), a: SIM.bossPolicy() };
  for (let i = 0; i < 3; i++) { const a = st.policies.p.chooseAll(st, 'p', () => 0.5)[0]; assert(!(a.type === 'move' && a.id === FS && a.target && a.target.slot === 0), J(a)); }
});
test('v162 planner: in a double, moves that hit everyone are still weighed', () => {
  const four = [mon('Charizard', 40, { moves: ['Scratch', 'Heat Wave'] }), mon('Snorlax', 40, { moves: ['Tackle'] })], foes = [mon('Tangela', 30, { moves: ['Growth'], key: 'b0' }), mon('Parasect', 30, { moves: ['Growth'], key: 'b1' })];
  const st = SIM.newBattle(four, foes, { doubles: true, lead: [0, 1] }); st.policies = { p: SIM.doublesPlanner(), a: SIM.bossPolicy() };
  const a = st.policies.p.chooseAll(st, 'p', () => 0.5)[0]; assert(a.type === 'move' && a.id === mid('Heat Wave'), J(a));
});
test('v162 live: the battle read from the game has it, on the spot it hits (a double: the game\'s own count for each)', () => {
  const run = bot(); run(`T = { name: 'Slowbro', key: 'p0', moves: [${FS}] }; sim2 = d => ({ doubles: d, p: { team: [T, { name: 'Onix', key: 'p1', moves: [33] }] }, a: { team: [] } })`);
  const f = (d, soon, left) => JSON.parse(run(`JSON.stringify(futureFor(sim2(${d}), 'a', [{ name: 'Slowbro', move: ${FS}, left: ${left} }], ${J(soon)}))`));
  assert(f(false, null, 2)[0].key === 'p0' && f(false, null, 2)[0].left === 2 && f(false, null, 2)[0].side === 'p');
  assert(f(true, [0, 0, 0, 2], 2)[1] && !f(true, [0, 0, 0, 2], 2)[0], 'their second'); assert(f(true, [0, 1, 0, 0], 1)[0]);
  assert(run('futureFor(sim2(false), "a", [], null)') === null);
});

const MON = 'PLAY.setSpeed = () => 0; lvlStart = () => 0; GL.party = [mon(1, { lv: 99 })]; S.roster = [{ pid: 1, s: 158, lv: 99, box: "party", key: "a", nat: 0 }]; cpReady = () => false; ';
const flags = but => `Object.assign(Object.fromEntries([].concat(...Object.values(CPF)).map(f => [Array.isArray(f) ? f[1] : f, 1])), { 0x3B: 1, 0x1045: 1 }, ${J(but || {})})`;
test('v162 bot: Bill, then every catch that opens, then Misty; Route 9\'s two before Lt. Surge', () => {
  const run = bot(); run(MON);
  // played through on paper: each catch it goes for counts as made, each fight as won; what comes, in order
  const seen = JSON.parse(run(`(() => { S.run.beaten = [3]; S.run.enc = {}; const out = []; let won = null; cpReady = (f, b) => { won = f; return true; };
    const catching = CP_CATCH.map(c => c[0]); let tick = false;
    for (let i = 0; i < 90; i++) { won = null; CP.skip.add('fossil'); const w = here(3, 99, ${flags({ 0x234: 0, 0x237: 0 })}, { 359: 1 }, { 0x4031: 2 }); if (tick) w.flags[0x234] = 1; if (out.includes('Cut')) w.flags[0x237] = 1; CP.tries.clear();
      const g = next(w), say = CP.say;
      if (won) { S.run.beaten.push(won.bi); out.push(D.bosses[won.bi].n); if (won.bi === 31) break; continue; }
      const a = catching.find(c => !S.run.enc[c] && say.includes(c)); if (a) { S.run.enc[a] = { r: 'caught' }; out.push(a); continue; }
      if (/Bill/.test(say)) { tick = true; out.push('Bill'); continue; } if (/Cut/.test(say)) { out.push('Cut'); continue; }
      out.push('?' + say); break; }
    return JSON.stringify(out); })()`));
  const at = n => { const i = seen.indexOf(n); assert(i >= 0, n + ' missing: ' + J(seen)); return i; };
  for (const [a, b] of [["Diglett's Cave", 'Falkner'], ['Cerulean City', 'Terry'], ['Bill', 'Route 5'], ['Route 24', 'Misty'], ['Route 25', 'Misty'], ['Route 5', 'Jeff'], ['Route 6', 'Jeff'], ['Jeff', 'Vermilion City'], ['Vermilion City', 'Misty'], ['S.S. Anne', 'Misty'], ['Route 11', 'Misty'],
    ['Misty', 'Cut'], ['Cut', 'Alicia'], ['Route 9', 'Lt. Surge'], ['Route 10', 'Lt. Surge'], ['Rock Tunnel', 'Lt. Surge']]) assert(at(a) < at(b), `${a} before ${b}: ${J(seen)}`);
  assert(seen[seen.length - 1] === 'Lt. Surge' && !seen.some(x => x[0] === '?'), J(seen));
});
test('v162 bot: fishing from any side of the water, and Vermilion City\'s encounter is the fossil trade, once', () => {
  const run = bot(); run(MON + `used = null; cpUse = g => { used = g; }; S.run.beaten = [3, 4, 5, 6, 7, 8, 9]; S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: 'caught' }])); delete S.run.enc['Cerulean City']`);
  const w = (g, n, x, y, face, items) => run(`w = here(${g}, ${n}, ${flags({ 0x1045: 0 })}, ${J(items || {})}); Object.assign(w.me, { x: ${x}, y: ${y}, face: '${face}' })`);
  w(3, 3, 10, 5, 'S'); let g = run('used = null; next(w)'); assert(g.kind === 'go' && J(g.near) === '[10,4]', J(g));
  w(3, 3, 10, 5, 'N'); run('next(w)'); assert(run('used && used.id') === 0x106, 'the Old Rod, facing the water');
  // the trade
  run(`S.run.beaten.push(13, 14, 15, 16, 17, 18, 22, 23); S.run.enc['Cerulean City'] = { r: 'caught' }; delete S.run.enc['Vermilion City']; catchFor = () => ({ pick: { ranked: [{ sid: 140, dupe: true }, { sid: 461 }, { sid: 388 }] } }); store.saveRun = () => 0`);
  const S4 = { 48: 1, 49: 10, 50: 10, 51: 10 };
  w(3, 5, 5, 5, 'S', S4); g = run('next(w)'); assert(g.kind === 'go' && g.g === 9 && g.n === 3, 'to the Fan Club: ' + J(g));
  w(9, 3, 5, 9, 'S', S4); g = run('next(w)'); assert(g.kind === 'talk' && g.id === 8 && run('CP.fossil') === 1, 'one Red Shard is too few for Cranidos: the next best, Lileep: ' + run('CP.fossil'));
  assert(run('cpAnswers().find(x => new RegExp(x[0], "i").test("Which fossil Pokémon would you like?"))[1]') === 1);
  w(9, 3, 5, 9, 'S', Object.assign({}, S4, { 51: 9 })); g = run('next(w)'); assert(!g, 'he has his shard: it waits for the page to notice, and never trades again: ' + J(g));
  run('S.run.cpTrade.at -= 20000'); run('next(w)'); assert(run('S.run.enc["Vermilion City"].s') === 388, 'and notes it itself');
  run(`delete S.run.enc['Vermilion City']; S.run.cpTrade = null; CP.skip.add('fossil')`); w(3, 5, 5, 5, 'S', S4); g = run('next(w)'); assert(g.kind === 'go' && J(g.near) === '[24,26]', 'he won\'t trade: fish there: ' + J(g));
});
test('v162 ways (needs RR_ROM): the new order can be walked, there and back', () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM)'); return; }
  const W = world(), way = (from, to) => { W.place(...from); return W.way(to); }, ok = (from, to) => assert(way(from, to), `no way from ${from} to ${to}`), no = (from, to, why) => assert(!way(from, to), why);
  const C = [7, 3, 7, 6], V = [9, 1, 7, 6];
  ok([6, 5, 7, 6], [1, 36, 19, 22]); ok([1, 36, 19, 22], [6, 1]);   // Diglett's Cave with nothing beaten
  W.set({ flags: [0x820, 0x2F, 0x30, 0x500 + 414, 0x500 + 46] });
  ok(C, [3, 3, 10, 5]); ok(C, [3, 43]); ok(C, [30, 0]); no(C, [3, 23], 'the way south is shut before Bill\'s ticket');
  W.set({ flags: [0x234, 0x233, 2] });   // Bill's ticket, and no badge from Misty
  ok(C, [3, 3, 33, 7]); ok([3, 3, 33, 7], [3, 23, 27, 5]); ok([3, 23, 27, 5], [3, 24, 19, 16]); ok(C, [9, 3, 2, 8]); ok(V, [1, 4, 31, 7]); ok(V, [3, 29, 18, 9]); ok([3, 29, 18, 9], [7, 5]);
  W.set({ flags: [0x237], items: [0x153] }); no(C, [3, 28], 'a small tree needs Misty\'s badge as well as Cut'); no(V, [9, 6], 'and so does Lt. Surge\'s Gym');
  W.set({ flags: [0x821] }); ok(V, [3, 27, 17, 2]); ok(V, [3, 28, 6, 9]); ok(V, [1, 81, 16, 2]); ok([1, 81, 16, 2], [9, 6]);
  const water = (g, n, x, y) => { const m = W.H.mapOf(g, n), i = x + y * m.w; assert(m.beh[i] === 0x15 && !(m.tiles[i] >> 10 & 3), `open water at ${x},${y} of ${g}.${n}`); }; water(3, 3, 10, 4); water(1, 4, 30, 7); water(3, 5, 24, 26);
});
