// v119: the four fixes asked for on Dec 19, 2026. (1) The Nature Change man's one neutral nature is Bashful, so the Coach
// never asks for Hardy, Docile, Serious or Quirky, and a Pokémon that's neutral already counts as done. (2) The party
// set-up's note is one short line with its details one per line behind a tap, so it never pushes the plan out of sight.
// (3) TMs in the TM Case are taught by the set-up from the bag. (4) The plan's Pokémon under the cap are planned, named
// and levelled as they'll be at the cap (a Phanpy planned as the Donphan it becomes), and a run's own Pokémon of a
// species a trial lends is never taken for the loaner.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D, E, ADV, sid, mid, nat, mon } = require('./lib');

const APP = path.join(__dirname, '../app');
const NEUTRAL = ['Hardy', 'Docile', 'Serious', 'Bashful', 'Quirky'];
const nn = i => D.natures[i].n;

/** The Coach's page scripts (coach/ and next/, as index.html loads them) in one sandbox, as coach.test.js does. */
function pageScope() {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="((?:coach|next)\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any,
    addEventListener: () => {}, removeEventListener: () => {} };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files.filter(f => f !== 'coach/runs.js')) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  vm.runInContext(fs.readFileSync(path.join(APP, 'coach/runs.js'), 'utf8'), ctx, { filename: 'coach/runs.js' });
  const lib = require('./lib'); box.__D = lib.D; box.__E = lib.E; box.__ADV = lib.ADV; box.__mon = lib.mon;
  const run = src => vm.runInContext(src, ctx);
  run(`D = __D; E = __E; ADV = __ADV; store.ready = true; for (const k of ['saveRun', 'saveMon', 'addMon', 'deleteMon']) store[k] = async () => {};
    S.example = false; S.run = newRun(1); GL.decided = 'follow'; paintSoon = () => {}; runLog = () => {}; hasRelearner = () => true;`);
  return run;
}

// ---------------- 1. natures ----------------
test('v119 natures: Bashful is the one neutral nature asked for; one that\'s neutral already is kept', () => {
  assert(ADV.NATURE_CHANGE.length === 21 && ADV.NATURE_CHANGE.every(i => i >= 0), 'the Nature Change man\'s 21 natures');
  const neutral = ADV.NATURE_CHANGE.filter(i => !D.natures[i].u);
  assert(neutral.length === 1 && nn(neutral[0]) === 'Bashful', 'his one neutral nature is Bashful: ' + neutral.map(nn));
  assert(ADV.natSame(nat('Hardy'), nat('Bashful')) && ADV.natSame(nat('Quirky'), nat('Docile')) && !ADV.natSame(nat('Hardy'), nat('Adamant')), 'neutral natures battle alike');
  assert(nn(ADV.natAsk(nat('Hardy'))) === 'Bashful' && nn(ADV.natAsk(nat('Serious'))) === 'Bashful' && nn(ADV.natAsk(nat('Jolly'))) === 'Jolly', 'what to ask him for');
  const bi = D.bosses.findIndex(b => b.id === 414);   // Brock
  for (const [name, has] of [['Nidoqueen', 'Bold'], ['Nidoqueen', 'Hardy'], ['Phanpy', 'Quirky'], ['Wartortle', 'Adamant']]) {
    const spec = mon(name, 22, { nature: has });
    const r = ADV.natureAdvice(spec, bi, [], 3);
    const tried = r.ranked.map(x => nn(x.nat)).concat([nn(r.best.nat)]);
    // a neutral nature it doesn't have is never the advice; among the natures tried, the neutral one is its own or Bashful
    assert(!NEUTRAL.includes(nn(r.best.nat)) || nn(r.best.nat) === 'Bashful' || r.best.nat === spec.nat, `${name} (${has}): never ask for ${nn(r.best.nat)}`);
    assert(tried.filter(n => NEUTRAL.includes(n)).every(n => n === 'Bashful' || n === has), `${name} (${has}): only Bashful or its own neutral nature is weighed: ${tried}`);
  }
  // the plan's set-up: a nature change is never to a neutral nature it couldn't get, and never from neutral to neutral
  const team = require('./lib').bossSpecs(414);
  for (const has of ['Hardy', 'Bold', 'Serious']) {
    const r = ADV.planSetup([mon('Nidoqueen', 22, { nature: has, moves: ['Poison Sting', 'Scratch', 'Tail Whip', 'Double Kick'] })], team, [], { bestNature: true });
    const x = r.info[0];
    if (x.nat !== x.natFrom) {
      assert(!NEUTRAL.includes(nn(x.nat)) || nn(x.nat) === 'Bashful', `from ${has}: asks for ${nn(x.nat)}`);
      assert(!ADV.natSame(x.nat, x.natFrom), `from ${has}: no neutral-to-neutral change (${nn(x.nat)})`);
    }
  }
});

test('v119 natures: a stored plan that asked for Hardy asks for Bashful, and a Bashful Pokémon ticks it off', () => {
  const run = pageScope();
  const res = `({ lineup: [0], roster: [{ key: 'q' }], lead: 0, setupBy: { q: { nat: ${nat('Hardy')}, natFrom: ${nat('Bold')} }, r: { nat: ${nat('Hardy')}, natFrom: ${nat('Quirky')} }, j: { nat: ${nat('Jolly')}, natFrom: ${nat('Bold')} } } })`;
  const fixed = JSON.parse(run(`JSON.stringify(natFix(${res}).setupBy)`));
  assert(nn(fixed.q.nat) === 'Bashful', 'Hardy from Bold: ask for Bashful, ' + nn(fixed.q.nat));
  assert(nn(fixed.r.nat) === 'Quirky', 'neutral already: it keeps its own, ' + nn(fixed.r.nat));
  assert(nn(fixed.j.nat) === 'Jolly', 'any other nature as it was');
  // the checklist: the plan asks for Hardy (an old plan), the game shows Bashful: done
  const queen = sid('Nidoqueen');
  run(`S.roster = [{ key: 'q', pid: 5, s: ${queen}, lv: 27, box: 'party', nat: ${nat('Bashful')}, mv: [] }];
    GL.party = [{ pid: 5, s: ${queen}, lv: 27, nat: ${nat('Bashful')}, it: null, mv: [] }];`);
  const items = JSON.parse(run(`JSON.stringify(prepItems({ lineup: [0], roster: [{ key: 'q' }], lead: 0, setupBy: { q: { nat: ${nat('Hardy')}, natFrom: ${nat('Bold')} } } }))`));
  const natLine = items.find(x => /nature/.test(x.txt));
  assert(natLine && natLine.ok, 'Bashful counts for the plan\'s neutral nature: ' + JSON.stringify(items));
});

// ---------------- 2. the set-up's note ----------------
test('v119 note: the party set-up\'s note is one short line, its details one per line behind a tap', () => {
  const run = pageScope();
  const ids = ['Mudkip', 'Tentacool', 'Staravia', 'Fidough', 'Flaaffy', 'Pikachu', 'Phanpy'].map(sid);
  run(`S.roster = ${JSON.stringify(ids.map((s, i) => ({ key: 'k' + i, pid: i + 1, s, lv: 15, box: i < 6 ? 'party' : 'box', mv: [mid('Tackle'), mid('Growl'), mid('Ember'), mid('Bite')] })))};
    GL.party = S.roster.filter(m => m.box === 'party').map(m => ({ pid: m.pid, s: m.s, lv: 15, it: null, mv: m.mv.slice(), nat: 0 }));`);
  // a plan with things left for the player (moves to teach that aren't in the case)
  const res = `({ lineup: [0, 1, 2], roster: [{ key: 'k0' }, { key: 'k1' }, { key: 'k4' }], lead: 0, before: {}, gives: {}, grid: [[], [], []], script: null,
    setupBy: { k0: { mv: [${mid('Tackle')}, ${mid('Rest')}, ${mid('Ember')}, ${mid('Bite')}], mvFrom: [${mid('Tackle')}, ${mid('Growl')}, ${mid('Ember')}, ${mid('Bite')}], teach: [{ id: ${mid('Rest')}, tm: 43, forget: ${mid('Growl')} }], nat: ${nat('Naive')}, natFrom: 0 },
      k1: { mv: [${mid('Tackle')}, ${mid('Thief')}, ${mid('Ember')}, ${mid('Bite')}], mvFrom: [${mid('Tackle')}, ${mid('Growl')}, ${mid('Ember')}, ${mid('Bite')}], teach: [{ id: ${mid('Thief')}, tm: 45, forget: ${mid('Growl')} }] } } })`;
  run(`setupAfter(${res}, 9, [], { steps: [{ op: 'withdraw', pid: 1 }, { op: 'deposit', pid: 7 }], census: null }, [])`);
  const n = JSON.parse(run('JSON.stringify({ html: GL.notes[0].html, more: GL.notes[0].more })'));
  const text = n.html.replace(/<[^>]*>/g, '');
  assert(/^Party set up in the game: 9 changes\./.test(text) && text.length <= 140, 'one short line: ' + text);
  assert(Array.isArray(n.more) && n.more.length >= 4, 'its details, one per line: ' + JSON.stringify(n.more));
  assert(n.more.some(x => /^Out of the PC: /.test(x)) && n.more.some(x => /^Into the PC: /.test(x)) && n.more.filter(x => /^To do: /.test(x)).length >= 3, 'each change and each thing left on its own line: ' + JSON.stringify(n.more));
  // (v144) one taken out of the PC only for its item and put back, and one that stepped aside for it: neither has moved
  run(`setupAfter(${res}, 5, [], { steps: [{ op: 'deposit', pid: 2 }, { op: 'withdraw', pid: 7 }, { op: 'take', pid: 7 }, { op: 'deposit', pid: 7 }, { op: 'withdraw', pid: 2 }], census: null }, [])`);
  const still = JSON.parse(run('JSON.stringify(GL.notes.map(x => x.more || []))')), latest = still.find(x => x.length && !x.some(y => /^Out of the PC: /.test(y)));
  assert(latest && !latest.some(x => /the PC: |in the PC: /.test(x)), 'nobody moved: ' + JSON.stringify(still));
  run('GL.notes = GL.notes.filter(x => (x.more || []).some(y => /^Out of the PC: /.test(y)))');
  // in the panel: the line and a Details key; open, the list; it stays until it's closed
  run('GL.notes[0].at = 0');
  assert(run('nxNoteNow()') === null, 'closed, it fades after 12 seconds');
  run('GL.notes[0].open = true');
  assert(run('nxNoteNow() === GL.notes[0]'), 'open, it stays');
  const shut = run(`(() => { const x = Object.assign({}, GL.notes[0], { open: false }); return nxNoteHTML(x); })()`), open = run('nxNoteHTML(GL.notes[0])');
  assert(/Details \(\d+\)/.test(shut) && !/nx-note-list/.test(shut), 'closed: the summary and its Details key: ' + shut);
  assert(/<ul class="nx-note-list">(<li>[^]*?<\/li>){4,}<\/ul>/.test(open) && /Hide/.test(open), 'open: a list, one line each');
  // a long note with no details opens to its whole text the same way
  assert(/More/.test(run(`nxNoteHTML({ id: 'x', html: '${'word '.repeat(40)}', at: Date.now() })`)), 'a long note gets More');
  assert(!/More|Details/.test(run(`nxNoteHTML({ id: 'y', html: 'Caught Shinx.', at: Date.now() })`)), 'a short one doesn\'t');
  // the styles: two lines at most, and the list scrolls on its own inside a cap (smaller sideways)
  const css = fs.readFileSync(path.join(APP, 'next/next.css'), 'utf8');
  assert(/\.nx-note-t \{[^}]*-webkit-line-clamp: 2/.test(css) && /\.nx-note-list \{[^}]*max-height: min\(9em, 26vh\)[^}]*overflow-y: auto/.test(css), 'clamped, and the list scrolls');
  assert(/@media \(orientation: landscape\) \{ \.nx-note-list \{ max-height: min\(6\.5em, 22vh\)/.test(css), 'shorter sideways');
});

// ---------------- 3. TMs from the TM Case ----------------
test('v119 TMs: the set-up teaches the plan\'s TMs that are in the TM Case, from the bag, after the relearns', () => {
  const run = pageScope();
  run(`S.roster = [{ key: 'a', pid: 1, s: 1, lv: 20, box: 'party', mv: [33, 45, 22, 14] }];
    GL.party = [{ pid: 1, s: 1, it: null, mv: [33, 45, 22, 14] }];
    GL.st = { tmCase: new Set([5]) };`);
  const res = `({ lineup: [0], roster: [{ key: 'a' }], lead: 0, gives: {}, before: {},
    setupBy: { a: { mv: [33, 73, 92, 15], mvFrom: [33, 45, 22, 14], teach: [{ id: 73, lv: 7, forget: 45 }, { id: 92, tm: 5, forget: 22 }, { id: 15, tm: 6, forget: 14 }] } } })`;
  const steps = JSON.parse(run(`JSON.stringify(setupSteps(${res}))`));
  const tmItem = +Object.keys(D.items).find(k => D.items[k].n === 'TM06');
  assert(steps.length === 2 && steps[0].op === 'relearn' && steps[1].op === 'tm', 'the relearn, then the TM in the case: ' + JSON.stringify(steps));
  assert(steps[1].pid === 1 && steps[1].move === 92 && steps[1].item === tmItem && steps[1].forget === 22 && steps[1].keep.join() === '33,73,92,15', 'the TM\'s step: its item, the move it replaces, the plan\'s four');
  // a TM it couldn't teach isn't tried again this session; the note says why
  run(`setupNoLearn().set('1:92', 'notm')`);
  assert(!JSON.parse(run(`JSON.stringify(setupSteps(${res}))`)).some(x => x.op === 'tm'), 'not tried again');
  run(`GL.party[0].mv = [33, 73, 22, 14]; setupAfter(${res}, 1, [], { steps: [{ op: 'tm', pid: 1, move: 92 }] }, [{ pid: 1, move: 92, why: 'notm', tm: true }])`);
  assert(run(`GL.notes[0].more.some(x => /Not taught: .*\\(that TM isn’t in your TM Case\\)/.test(x))`), 'the note says why');
});

/** The game thread with a made-up memory: the party, the bag's pockets, the task list and the TM Case's list. */
function workerWithMemory() {
  const EMU = path.join(APP, 'emu');
  const box = { console, setTimeout, clearTimeout, performance: { now: () => 0 } };
  box.self = box; box.postMessage = () => {}; box.RRCore = { GBACore: class {}, W: 240, H: 160 };
  box.importScripts = () => {};
  const ctx = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(EMU, 'play-worker.js'), 'utf8'), ctx, { filename: 'play-worker.js' });
  const ew = new Uint8Array(0x40000), iw = new Uint8Array(0x8000);
  const at = a => (a >= 0x03000000 ? [iw, a - 0x03000000] : [ew, a - 0x02000000]);
  const mem = {
    read(a, n) { const [m, o] = at(a); return m.slice(o, o + n); },
    w8(a, v) { const [m, o] = at(a); m[o] = v & 0xFF; },
    w16(a, v) { mem.w8(a, v); mem.w8(a + 1, v >> 8); },
    w32(a, v) { mem.w16(a, v & 0xFFFF); mem.w16(a + 2, (v >>> 16) & 0xFFFF); },
  };
  box.__core = { read: mem.read };
  vm.runInContext('core = __core', ctx);
  const get = e => vm.runInContext(e, ctx);
  return { mem, get, box };
}

test('v119 TMs: the game thread reads the TM Case\'s list only when it is exactly the case\'s, and works it', () => {
  const { mem, get, box } = workerWithMemory();
  const TASKS = get('CA.TASKS'), T_LIST = get('RL.T_LIST'), POCKETS = get('CA.POCKETS'), PARTY = get('LA.PARTY'), K = get('PA.K');
  const tm = n => +Object.keys(D.items).find(k => D.items[k].n === n);
  const inCase = [tm('TM01'), tm('TM06'), tm('TM46')];
  // the TM Case pocket (the fourth) and the Key Items pocket with the TM Case
  const pk = (p, ptr, ids) => { mem.w32(POCKETS + 8 * p, ptr); mem.w16(POCKETS + 8 * p + 4, 20); ids.forEach((id, i) => { mem.w16(ptr + 4 * i, id); mem.w16(ptr + 4 * i + 2, 1); }); };
  pk(3, 0x02030000, inCase); pk(1, 0x02030100, [361, 364]);
  // the list task: items (name pointer, id = place in the pocket; Close is -2), its count, scroll and row
  const items = 0x02031000, rows = [2, 0, 1];   // the case shows them in its own order: TM46, TM01, TM06
  rows.forEach((j, k) => { mem.w32(items + 8 * k, 0x08000000); mem.w32(items + 8 * k + 4, j); });
  mem.w32(items + 8 * 3, 0x08000000); mem.w32(items + 8 * 3 + 4, 0xFFFFFFFE);
  mem.w32(TASKS, T_LIST); mem.w8(TASKS + 4, 1);
  mem.w32(TASKS + 8, items); mem.w16(TASKS + 8 + 12, 4); mem.w16(TASKS + 8 + 24, 0); mem.w16(TASKS + 8 + 26, 0);
  const L = JSON.parse(get('JSON.stringify(tmList())'));
  assert(L && L.at === 0 && JSON.stringify(L.rows) === JSON.stringify([tm('TM46'), tm('TM01'), tm('TM06'), 0]), 'the rows as the case shows them: ' + JSON.stringify(L));
  // anything else isn't taken for it: a count that doesn't match the pocket, a row twice, no Close
  mem.w16(TASKS + 8 + 12, 3); assert(get('tmList()') === null, 'a count off by one: not the case'); mem.w16(TASKS + 8 + 12, 4);
  mem.w32(items + 4, 0); assert(get('tmList()') === null, 'a row twice: not the case'); mem.w32(items + 4, 2);
  mem.w32(items + 8 * 3 + 4, 3); assert(get('tmList()') === null, 'no Close: not the case'); mem.w32(items + 8 * 3 + 4, 0xFFFFFFFE);
  // its keys: down to TM06 (the third row), then A; on picking, only A (its menu's Use, a message, Yes)
  const keys = [];
  box.__press = (k, n) => { keys.push(k); return k; };
  box.__p = { done: false, moves: 0 }; box.__s = { op: 'tm', pid: 9, move: 92, item: tm('TM06') };
  const step = () => get('tmCaseKeys(__p, __s, tmList(), __press, k => __press(k, 10), why => { __p.skipped = why; })');
  step(); assert(keys.pop() === K.DOWN, 'down toward TM06');
  mem.w16(TASKS + 8 + 26, 2); step(); assert(keys.pop() === K.A && get('__p.tmPick') === tm('TM06'), 'A on it');
  for (let i = 0; i < 200 && !get('__p.skipped'); i++) step();
  assert(keys.length > 1 && keys.slice(0, -1).every(k => k === K.A), 'then only A: ' + keys);
  assert(get('__p.skipped') === 'tmodd' && keys[keys.length - 1] === K.B, 'and it gives up (B) after a few presses with no party menu');
  // not the set-up's TM step: B out of the case
  keys.length = 0; box.__p = { done: true, moves: 0 }; step(); assert(keys.pop() === K.B, 'done: B out');
  // a TM not in the case: skipped as notm, and B
  keys.length = 0; box.__p = { done: false, moves: 0 }; box.__s = { op: 'tm', pid: 9, move: 1, item: tm('TM02') }; step();
  assert(get('__p.skipped') === 'notm' && keys.pop() === K.B, 'not in the case: skipped');
  // in the party menu to use it: the item read back must be this TM, else B and it's skipped
  const party = (slot, pid, moves) => { mem.w32(PARTY + 100 * slot, pid); moves.forEach((m, i) => mem.w16(PARTY + 100 * slot + 44 + 2 * i, m)); };
  party(0, 9, [33, 45, 22, 14]); mem.w8(get('LA.PARTY_N'), 1);
  mem.w32(get('LA.CB2'), get('PA.CB2_PARTY'));
  mem.w32(TASKS, get('CA.T_PICK')); mem.w8(TASKS + 4, 1);
  mem.w8(get('CA.PARTY_ACTION'), 3); mem.w16(get('CA.ITEM'), tm('TM01')); mem.w8(get('PA.PARTY_SLOT'), 0);
  keys.length = 0; box.__s = { op: 'tm', pid: 9, move: 92, item: tm('TM06'), forget: 22, keep: [33, 45, 92, 14] };
  box.__g = { kind: 'party', steps: [box.__s] };
  const setup = () => get('setupKeys(__p, __g, __press)');
  box.__p = { done: false, moves: 0, si: 0, stepsDone: 0, tmPick: tm('TM06') };
  setup(); assert(keys.pop() === K.B && get('__p.nolearn[0].why') === 'tmodd', 'another TM in the party menu: B, and skipped');
  mem.w16(get('CA.ITEM'), tm('TM06'));
  box.__p = { done: false, moves: 0, si: 0, stepsDone: 0, tmPick: tm('TM06') };
  setup(); assert(keys.pop() === K.A && get('__p.tmParty') === true, 'this TM: A on the Pokémon');
  // once it knows the move, the step is done
  party(0, 9, [33, 45, 92, 14]); setup();
  assert(get('__p.stepsDone') === 1, 'taught: the step is done');
});

// ---------------- 4. levels and evolutions ----------------
test('v119 levels: a party Pokémon under the cap is planned, named and checked off as what it becomes at the cap', () => {
  const run = pageScope();
  const phanpy = sid('Phanpy'), donphan = sid('Donphan');
  assert(E.sp(donphan) && (D.evo[phanpy] || []).some(e => e[0] === donphan), 'Phanpy evolves into Donphan by level');
  const bi = D.bosses.findIndex(b => b.cap >= 27 && b.cap <= 30);
  run(`S.planBoss = ${bi}; capNow = () => ${D.bosses[bi].cap};
    S.roster = [{ key: 'p', pid: 4, s: ${phanpy}, lv: 22, box: 'party', ab: E.sp(${phanpy}).a[0], nat: 0, mv: [${mid('Rapid Spin')}, ${mid('Ice Shard')}, ${mid('Magnitude')}, ${mid('Rollout')}] }];
    GL.party = [{ pid: 4, s: ${phanpy}, lv: 22, hp: 50, maxHp: 50, it: null, nat: 0, mv: S.roster[0].mv.slice() }];`);
  const f = JSON.parse(run('JSON.stringify(capForm(S.roster[0]))'));
  assert(f.s === donphan && f.lv === D.bosses[bi].cap, 'in your party, planned at the cap as Donphan: ' + JSON.stringify([f.s, f.lv]));
  assert(run('planShort(S.roster[0])') === 'Donphan', 'and named Donphan');
  const res = `({ lineup: [0], roster: [{ key: 'p' }], lead: 0, setupBy: { p: {} }, capped: { p: { s: ${donphan}, lv: ${D.bosses[bi].cap}, mv: [], up: [], from: { s: ${phanpy}, lv: 22, mv: [] } } } })`;
  let items = JSON.parse(run(`JSON.stringify(prepItems(${res}))`));
  const lvl = items.find(x => /^Level /.test(x.txt));
  assert(lvl && !lvl.ok && /Phanpy evolves into Donphan/.test(lvl.txt) && /Rare Candies/.test(lvl.txt), 'a checklist step to level it, saying what it becomes: ' + JSON.stringify(items));
  assert(/Lead with <b>Donphan<\/b>/.test(items.map(x => x.txt).join(' ')), 'the plan names it Donphan: ' + items.map(x => x.txt).join(' | '));
  // in the game it evolved and reached the cap: the record follows the game, the step is ticked
  run(`GL.party[0].s = ${donphan}; GL.party[0].lv = ${D.bosses[bi].cap}; S.roster[0].s = ${donphan}; S.roster[0].lv = ${D.bosses[bi].cap};`);
  items = JSON.parse(run(`JSON.stringify(prepItems(${res}))`));
  assert(items.find(x => /^Level /.test(x.txt)).ok, 'levelled: ticked');
  assert(run('planShort(S.roster[0])') === 'Donphan', 'still Donphan');
});

test('v119 levels: after its own steps the set-up gives the plan\'s Pokémon under the cap Rare Candies, then runs once more for the moves', () => {
  const run = pageScope();
  const phanpy = sid('Phanpy'), donphan = sid('Donphan');
  run(`capNow = () => 27; healFill = r => r; __goals = []; __t = [];
    PLAY = { inGame: true, speed: 1, setSpeed(v) { this.speed = v; }, pilot(g) { if (g) __goals.push(g); return g ? __goals.length : 0; } };
    setTimeout = (f, ms) => { __t.push([f, ms]); return __t.length; }; following = () => true;
    S.roster = [{ key: 'p', pid: 4, s: ${phanpy}, lv: 22, box: 'party', mv: [1, 2, 3, 4] }, { key: 'm', pid: 5, s: 1, lv: 27, box: 'party', mv: [1, 2, 3, 4] }];
    GL.party = [{ pid: 5, s: 1, lv: 27, hp: 9, it: null, mv: [1, 2, 3, 4] }, { pid: 4, s: ${phanpy}, lv: 22, hp: 9, it: null, mv: [1, 2, 3, 4] }];`);
  const res = `({ lineup: [0, 1], roster: [{ key: 'p' }, { key: 'm' }], lead: 0, gives: {}, before: {}, setupBy: { p: { mv: [1, 2, 3, ${mid('Knock Off')}] } } })`;
  run(`__res = ${res}; setupParty(__res, 0)`);
  assert(run('__goals.length') === 1 && run('__goals[0].kind') === 'party', 'its own steps first (the order)');
  run(`GL.party.reverse(); onSetup({ id: 1, ok: true, why: 'done', done: 1 })`);
  run(`__t.splice(0).forEach(([f]) => f())`);   // (v142) the next round: compared with the game, nothing left to press
  assert(run('!!GL.setupLvl && GL.setupLvl.queue.join()') === '4', 'then the one under the cap is queued for Rare Candies');
  run(`__t.splice(0).forEach(([f]) => f())`);
  assert(run('GL.candy && GL.candy.pid') === 4 && run('GL.candy.setup') === true && run('__goals[1].kind') === 'candy', 'its Rare Candies, the plan\'s');
  // the plan decides the moves offered on the way: one it has is learned over one it doesn't keep; any other skipped
  run('GL.party[0].mv = [1, 2, 3, 4]');
  assert(run(`JSON.stringify(setupLvlPick(GL.party[0], ${mid('Knock Off')}))`) === JSON.stringify({ learn: true, forget: 4, plan: true, why: 'the plan’s moves' }), 'the plan\'s move: learned over the one it drops');
  assert(run(`setupLvlPick(GL.party[0], ${mid('Slam')}).learn`) === false, 'another: skipped');
  // levelled and evolved: the set-up runs once more (its moves), and the note says what happened
  run(`GL.party[0].s = ${donphan}; GL.party[0].lv = 27; GL.candy.used = 5; candyEnd('done')`);
  run(`__t.splice(0).forEach(([f]) => f())`);   // the next one: nobody left
  run(`__t.splice(0).forEach(([f]) => f())`);   // the set-up once more
  assert(run('GL.setupLvl') === null, 'the levelling is over');
  const last = JSON.parse(run('JSON.stringify(__goals[__goals.length - 1])'));
  assert(last.kind === 'party' || run('GL.notes.length') > 0, 'the set-up ran once more (or had nothing left to press)');
  if (run('GL.setup')) run(`onSetup({ id: __goals.length, ok: true, why: 'done', done: 0 })`);
  for (let k = 0; k < 4 && !run('GL.notes.length'); k++) run(`__t.splice(0).forEach(([f]) => f())`);   // (v142) one more look at the game, then the note
  const n = JSON.parse(run('JSON.stringify(GL.notes[0])'));
  assert(/1 levelled to the cap/.test(n.html) && n.more.some(x => /Levelled to 27: /.test(x)) && n.more.some(x => /Evolved: Phanpy into Donphan/.test(x)), 'the note: levelled and evolved: ' + JSON.stringify(n));
  assert(run('PLAY.speed') === 1, 'the speed as it was');
});

test('v119 trials: a run\'s own Pokémon of a species a trial lends isn\'t taken for the loaner', () => {
  const run = pageScope();
  const phanpy = sid('Phanpy');
  run(`LIVE = { lentSet: () => false, loans: () => ({ byMap: new Map([['3.3', { kind: 'pick', rentals: [{ s: ${phanpy} }] }]]), trs: new Set(), keys: new Set() }),
      bornOf: g => (g.ot != null ? [g.ot, 1, 5, 4] : null) };
    GL.st = { g: 3, n: 3, trial: { pick: 1 } }; GL.loanPids = new Set();
    S.roster = [{ key: 'p', pid: 44, s: ${phanpy}, lv: 22, box: 'box', met: 'Route 2', born: [1234, 1, 5, 4] }];`);
  assert(run(`isLoaner({ pid: 44, s: ${phanpy}, ot: 1234 })`) === false, 'your own Phanpy (its record): not lent');
  assert(run(`isLoaner({ pid: 45, s: ${phanpy}, ot: 1234 })`) === false, 'one with your trainer ID: not lent');
  assert(run(`isLoaner({ pid: 46, s: ${phanpy}, ot: 999 })`) === true, 'the trial\'s Phanpy: lent');
});
