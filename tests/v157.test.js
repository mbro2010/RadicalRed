// v157: Coach plays goes on from Brock through Mt. Moon to Misty, and presses in double battles.
const fs = require('fs'), path = require('path');
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const J = JSON.stringify, read = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8'), MON = 'PLAY.setSpeed = () => 0; lvlStart = () => 0; GL.party = [mon(1, { lv: 99 })]; S.roster = [{ pid: 1, s: 158, lv: 99, box: "party", key: "a", nat: 0 }]; ';
const DONE = 'S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: "caught" }])); ';

test('v157 bot: every fight up to Misty has its place in the list, in order, and the optional ones are left out', () => {
  const run = bot(), f = JSON.parse(run('JSON.stringify(CP_FIGHTS.map(f => f.bi))'));
  assert(J(f) === J([3, 4, 5, 6, 7, 8, 9, 21]), J(f));
  const n = JSON.parse(run('JSON.stringify(CP_FIGHTS.map(f => D.bosses[f.bi].n))'));
  assert(/Sally/.test(n[4]) && /Miguel/.test(n[5]) && /Archer/.test(n[6]) && /Misty/.test(n[7]), J(n));
});
test('v157 bot: a badge is not the end any more: it stops after the second', () => {
  const s = read('coach/bot.js');
  assert(/CP_LAST = \{ badges: 2, result: 'misty'/.test(s) && /badgeList\.length >= CP_LAST\.badges\) \{ cpStop/.test(s));
  assert(!/cpStop\('A double battle/.test(s), 'and doubles don\'t stop it');
});
test('v157 bot: a run that ended at Brock\'s badge can go on; a lost one can\'t', () => {
  const run = bot();
  run('S.history = [{ id: "h1", result: "brock" }, { id: "h2", result: "wipe" }]; S.run.cpOver = true; S.run.cpKept = "h1"'); assert(run('cpFurther()') === true);
  run('S.run.cpKept = "h2"'); assert(run('cpFurther()') === false);
  run('S.run.cpKept = "h1"; S.run.cpOver = false'); assert(run('cpFurther()') === false);
});
test('v157 bot: the Pokémon Center to use moves along with it', () => {
  const run = bot(); const at = (b, h) => { run(`S.run.beaten = ${J(b)}`); return JSON.parse(run(`JSON.stringify(cpCenter(${J(h)}).map)`)).join(); };
  assert(at([3, 4, 5, 6], [3, 21]) === '6,5', 'Route 3 before Sally: Pewter City\'s');
  assert(at([3, 4, 5, 6, 7], [1, 3]) === '16,0', 'Mt. Moon: Route 4\'s'); assert(at([3, 4, 5, 6, 7, 8, 9], [3, 3]) === '7,3', 'Cerulean City\'s');
});
test('v157 bot: past Miguel it takes a fossil before Archer', () => {
  const run = bot(); run(MON + DONE + 'S.run.beaten = [3, 4, 5, 6, 7, 8]; cpReady = () => false; cpHeal = () => false');
  let g = run('next(here(1, 3))'); assert(g.kind === 'go' && g.near.join() === '13,7' && /fossil/.test(run('CP.say')), J(g));
  run('w = here(1, 3); w.me.x = 13; w.me.y = 8'); g = run('next(w)'); assert(g.kind === 'talk' && g.id === 1, J(g));
  g = run('next(here(1, 3, { 0x2F: 1 }))'); assert(g.kind === 'go' && /Archer/.test(run('CP.say')), J(g));
});

// ---------- the presses in a double, against a made-up battle memory ----------
const W = read('emu/play-worker.js'), fn = W.slice(W.indexOf('function pairKeys('), W.indexOf('// ---------------- Rare Candies up to a level, anywhere'));
const PA = { K: { A: 1, B: 2, RIGHT: 16, LEFT: 32, UP: 64, DOWN: 128 }, CTRL: 0x1000, ACT_MENU: 11, MOVE_MENU: 12, TARGET_MENU: 13, CB2_PARTY: 21, CB2_BATTLE: 20, ACT_CUR: 0x2000, MOVE_CUR: 0x2010, TARGET: 0x2020, PARTY_SLOT: 0x2030 };
const LA = { CB2: 0x3000, MONS: 0x4000 };
/** A little battle: two menus in turn, each with four moves (ids 101-104, 201-204); a move over 103 asks for no target. */
function game(goal, opt) {
  const g = Object.assign({ cb2: 20, who: 0, menu: 11, act: [0, 0], mv: [0, 0], target: 1, slot: 0, done: [], end: null }, opt), p = { moves: 0, wait: 0, out: 0 };
  const rd32 = a => a === LA.CB2 ? g.cb2 : a === PA.CTRL + 8 * g.who && g.who < 2 ? g.menu : 5;
  const rd = (a, n) => { if (a >= LA.MONS) { const k = (a - LA.MONS - 0x0C) / 0xB0, o = new Uint8Array(8); for (let i = 0; i < 4; i++) o[2 * i] = 101 + 100 * k + i; return o; }
    return [a === PA.TARGET ? g.target : a === PA.PARTY_SLOT ? g.slot : a >= PA.MOVE_CUR ? g.mv[(a - PA.MOVE_CUR) / 2] : g.act[(a - PA.ACT_CUR) / 2]].slice(0, n); };
  const gridKey = (at, to) => (at >> 1) !== (to >> 1) ? (to > at ? 128 : 64) : to > at ? 16 : 32;
  const f = new Function('PA', 'LA', 'rd32', 'rd', 'gridKey', 'partySlotOf', 'pilotEnd', fn + '; return pairKeys;')(PA, LA, rd32, rd, gridKey, pid => pid - 900, (ok, why) => { g.end = [ok, why]; });
  const step = (c, k) => k === 128 ? c + 2 : k === 64 ? c - 2 : k === 16 ? c + 1 : k === 32 ? c - 1 : c, next = x => { g.done.push(x); g.who++; g.menu = 11; g.target = 1; if (g.back != null) g.cb2 = 20; };
  for (let i = 0; i < 400 && !g.end; i++) {
    const k = f(p, goal, x => x); if (!k) continue;
    if (g.cb2 === 21) { if (k === 1) { if (g.small) { g.small = 0; g.cb2 = 20; next(['switch', g.slot]); } else g.small = 1; } else g.slot = step(g.slot, k); continue; }
    if (g.menu === 11) { if (k === 1) { if (g.act[g.who] === 2) g.cb2 = 21; else g.menu = 12; } else g.act[g.who] = step(g.act[g.who], k); }
    else if (g.menu === 12) { if (k === 1) { const id = 101 + 100 * g.who + g.mv[g.who]; if (id % 100 < 4) g.menu = 13; else next(['move', id]); } else g.mv[g.who] = step(g.mv[g.who], k); }
    else if (k === 1) next(['move', 101 + 100 * g.who + g.mv[g.who], g.target]); else if (k === 16) g.target = [2, 3, 0, 1][g.target];
  }
  return g;
}
test('v157 doubles: both moves pressed in turn, each at its own target', () => {
  const g = game({ acts: [{ k: 0, kind: 'move', id: 103, at: 3 }, { k: 1, kind: 'move', id: 202, at: 1 }] });
  assert(J(g.done) === J([['move', 103, 3], ['move', 202, 1]]) && g.end[0] === true, J([g.done, g.end]));
});
test('v157 doubles: a move that needs no target, then a switch', () => {
  const g = game({ acts: [{ k: 0, kind: 'move', id: 104, at: null }, { k: 1, kind: 'switch', pid: 903 }] });
  assert(J(g.done) === J([['move', 104], ['switch', 3]]) && g.end[0] === true, J([g.done, g.end]));
});
test('v157 doubles: with one of yours down only the other is asked', () => {
  const g = game({ acts: [{ k: 1, kind: 'move', id: 201, at: 3 }] }, { who: 1 });
  assert(J(g.done) === J([['move', 201, 3]]) && g.end[0] === true, J([g.done, g.end]));
});
test('v157 doubles: a move it hasn\'t got ends the goal instead of pressing something else', () => {
  const g = game({ acts: [{ k: 0, kind: 'move', id: 150 }, { k: 1, kind: 'move', id: 201 }] }); assert(!g.done.length && J(g.end) === J([false, 'nomove']), J(g.end));
});
test('v157 doubles: the presses are for Coach plays only', () => {
  const l = read('coach/live.js'); assert(/B\.double && !PLAYS\)\) return/.test(l) && /if \(PLAYS && B\.double && B\.adv && B\.adv\.recs\) next\.act = dblGoal\(B\)/.test(l));
});
test('v157 hands: out of a trial\'s "View Your Team" again, and a menu has to hold still before a press', () => {
  const h = read('emu/hands.js'); assert(/if \(flag\(A\.LOOKING\)\)/.test(h) && /LOOKING: 0x1048/.test(h) && /\+\+gl\.menu\.same < 6/.test(h));
});
