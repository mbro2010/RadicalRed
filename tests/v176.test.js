// v176: the PC keeps your last Pokémon that can fight; a menu that answers nothing is left; Coach plays' record when the
// browser's storage is full, and when the account's copy of the run is ahead of it. Made-up memory and runs only.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const J = JSON.stringify, APP = path.join(__dirname, '../app');

function game() {
  const posts = [], box = { console, setTimeout, clearTimeout, performance: { now: () => 0 }, RRCore: { GBACore: class {}, W: 240, H: 160 }, RRPC: { BOXES: 2, PER_BOX: 30, MON: 58, LAYOUT: { box: [0x02010000, 0x02011000] }, slot: (d, o) => (d[o + 0x1C] ? 'mon' : 'empty') } };
  box.self = box; box.postMessage = m => posts.push(m); box.importScripts = () => {};
  const ctx = vm.createContext(box); vm.runInContext(fs.readFileSync(path.join(APP, 'emu/play-worker.js'), 'utf8'), ctx);
  const ew = new Uint8Array(0x40000), iw = new Uint8Array(0x8000), at = a => (a >= 0x03000000 ? [iw, a - 0x03000000] : [ew, a - 0x02000000]);
  const w8 = (a, v) => { const [m, o] = at(a); m[o] = v & 255; }, w16 = (a, v) => { w8(a, v); w8(a + 1, v >> 8); }, w32 = (a, v) => { w16(a, v & 0xFFFF); w16(a + 2, v >>> 16); };
  let n = 0, loads = 0;
  box.__core = { frame() { n++; }, frameCount: () => n, audio: () => new Int16Array(0), savesSettled: () => 0, saveBusy: () => false, x: {}, ewram: () => ew, iwram: () => iw, save: () => new Uint8Array(4),
    read: (a, l) => { if (a < 0x02000000 || a >= 0x03008000) return new Uint8Array(l); const [m, o] = at(a); return m.slice(o, o + l); }, saveState: () => ({ e: ew.slice(), i: iw.slice() }), loadState(s) { loads++; ew.set(s.e); iw.set(s.i); } };
  vm.runInContext('core = __core;', ctx); const get = e => vm.runInContext(e, ctx);
  const party = l => { for (let i = 0; i < 6; i++) { const [pid, hp, egg] = l[i] || [0, 0]; const a = get('LA.PARTY') + 100 * i; w32(a, pid); w16(a + 86, hp); w8(a + 19, egg ? 4 : 0); } };
  const boxed = l => { for (let i = 0; i < 30; i++) { w32(0x02010000 + 58 * i, l[i] || 0); w16(0x02010000 + 58 * i + 0x1C, l[i] ? 158 : 0); } };
  const tasks = (...f) => { for (let i = 0; i < 16; i++) { w32(get('CA.TASKS') + 40 * i, f[i] || 0); w8(get('CA.TASKS') + 40 * i + 4, f[i] ? 1 : 0); } };
  const screen = v => w32(get('LA.CB2'), v);
  return { box, get, party, boxed, tasks, screen, w8, w16, posts, loads: () => loads, run: k => { for (let i = 0; i < k; i++) get('runOne()'); } };
}
const pc = (G, steps) => { G.screen(G.get('PC.CB2')); G.box.__s = steps; G.get(`pilot = newPilot(1, { kind: 'party', steps: __s }); setupKeys(pilot, pilot.goal, k => k)`); return G.get('pilot ? pilot.goal.steps.slice(pilot.si).map(s => s.op[0] + s.pid).join() + (pilot.done ? " " + pilot.why : "") : null'); };

test('v176 PC: with a fainted lead kept back, someone comes out before the last that can fight goes in', () => {
  const G = game(); G.party([[1, 0], [2, 30]]); G.boxed([7, 8, 3]);
  assert(pc(G, [{ op: 'deposit', pid: 2 }, { op: 'withdraw', pid: 7 }, { op: 'withdraw', pid: 8 }]) === 'w7,d2,w8', 'the withdrawal first');
  G.party([[1, 20, true], [2, 30]]); assert(pc(G, [{ op: 'deposit', pid: 2 }, { op: 'withdraw', pid: 7 }]) === 'w7,d2', 'an egg can\'t fight either');
  G.party([[1, 10], [2, 30]]); assert(pc(G, [{ op: 'deposit', pid: 2 }, { op: 'withdraw', pid: 7 }]) === 'd2,w7', 'a healthy lead: as it was');
  G.party([[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 9]]); assert(pc(G, [{ op: 'deposit', pid: 6 }, { op: 'deposit', pid: 5 }, { op: 'withdraw', pid: 7 }]) === 'd5,d6,w7', 'a full party: a fainted one in first');
  G.party([[1, 0], [2, 30]]); assert(pc(G, [{ op: 'deposit', pid: 2 }]) === 'd2 last', 'nobody else: it stops and says so');
  assert(pc(G, [{ op: 'deposit', pid: 2 }, { op: 'take', pid: 1 }, { op: 'withdraw', pid: 7 }]) === 'd2,t1,w7 last', 'never past a step of another kind');
});

test('v176 frozen: a Rare Candy menu that answers nothing is left for the map, and the goal goes on', () => {
  const G = game(); G.party([[1, 20], [2, 20]]); G.w8(G.get('LA.PARTY_N'), 2); G.screen(G.get('PA.CB2_PARTY')); G.tasks(G.get('CA.T_PICK')); G.w8(G.get('CA.PARTY_ACTION'), 3); G.w16(G.get('CA.ITEM'), 0x44);
  G.w8(G.get('FROZE.FADE') + 7, 0x80); G.w8(G.get('CA.POCKETS') + 3, 2); G.w8(G.get('CA.POCKETS') + 2, 3); G.w8(G.get('CA.POCKETS') + 4, 2); G.w16(0x02030000, 0x44); G.w16(0x02030002, 5);
  G.box.onmessage({ data: { type: 'pilot', id: 4, goal: { kind: 'candy', pid: 2, to: 50 } } }); G.run(1500);
  assert(G.get('rd32(LA.CB2)') === 0x080567DD && G.get('rd(FROZE.FADE + 7, 1)[0]') === 0, 'back to the map, its fade let go: ' + G.get('rd32(LA.CB2).toString(16)'));
  assert(!G.posts.some(m => m.type === 'pilot') && G.get('pilot.id') === 4 && G.get('pilot.froze') === 1, 'and still at it');
  const f = G.posts.find(m => m.type === 'froze'); assert(f && f.goal === 'candy' && f.cb2 === '811eba1' && f.main.length === 128, J(f));
});
test('v176 frozen: a menu left open by a closed page is left too; never a battle, a scene\'s own party menu, or a Pokémon on its way', () => {
  const G = game(), T = (more) => { G.screen(G.get('PA.CB2_PARTY')); G.w8(G.get('PA.PARTY_SLOT') - 1, 0); G.w8(G.get('LA.MAIN_STATE'), 0); more && more(); };
  G.get(`hands = { busy: () => true, keys: () => 0, take: () => null, stop() {} }`); G.party([[1, 20]]);
  T(); G.run(1300); assert(G.get('rd32(LA.CB2)') === 0x080567DD && G.get('rd(LA.PARTY_N, 1)[0]') === 1);
  T(() => G.w8(G.get('PA.PARTY_SLOT') - 1, 3)); G.run(1300); assert(G.get('rd32(LA.CB2)') !== 0x080567DD, 'a scene asks for a Pokémon');
  T(() => G.w8(G.get('LA.MAIN_STATE'), 2)); G.run(1300); assert(G.get('rd32(LA.CB2)') !== 0x080567DD, 'in a battle');
  G.boxed([7]); T(); G.screen(G.get('PC.CB2')); G.get('p1 = newPilot(1, { kind: "party", steps: [] }); p1.all = everyone()'); G.party([]);
  assert(G.get('unstick(p1)') === false, 'between the party and a box'); G.party([[1, 20]]); assert(G.get('unstick(p1)') === true);
});

/** A browser's storage with room for `max` characters. */
const STORE = max => `localStorage = (() => { const o = {}; const size = () => Object.keys(o).reduce((n, k) => n + k.length + o[k].length, 0), def = (k, f) => Object.defineProperty(o, k, { value: f, enumerable: false });
  def('getItem', k => (Object.keys(o).includes(k) ? o[k] : null)); def('removeItem', k => { delete o[k]; }); def('setItem', (k, v) => { const was = o[k]; delete o[k]; if (size() + k.length + String(v).length > ${max}) { if (was !== undefined) o[k] = was; throw new Error('QuotaExceededError'); } o[k] = String(v); }); return o; })();`;
test('v176 storage: when it is full, the run\'s own record still gets in; what goes first can best be done without', () => {
  const run = bot(); run(STORE(6000)); run(`S.run.no = 3; fill = (k, n) => localStorage.setItem(LS_KEY + ':' + k, JSON.stringify({ run: 3, page: 0, ev: ['x'.repeat(n)] }));
    localStorage.setItem('rrcoach:v1', 'y'.repeat(500)); fill('trk:3-1', 900); fill('runlog:run-2-0', 900); fill('runlog:run-3-0', 900); fill('runlog:run-3-1', 900); fill('runlog:run-3-2', 900);
    S.roster = Array.from({ length: 12 }, (_, i) => ({ key: 'm' + i, s: 158, lv: 5, box: 'box', nick: 'n'.repeat(40) })); store.mode = 'local'; store.note = ''; store.saveLocal()`);
  assert(run('JSON.parse(localStorage.getItem(LS_KEY)).roster.length') === 12 && run('store.note') === '', 'saved');
  assert(run('localStorage.getItem("rrcoach:v1").length') === 500, 'yours is never touched');
  assert(run('localStorage.getItem(LS_KEY + ":trk:3-1")') === null && run('!!localStorage.getItem(LS_KEY + ":runlog:run-3-2")'), run('Object.keys(localStorage).join()'));
  run(`S.roster.push(...Array.from({ length: 24 }, (_, i) => ({ key: 'q' + i, s: 158, lv: 5, box: 'box', nick: 'n'.repeat(40) }))); store.saveLocal()`);
  assert(run('JSON.parse(localStorage.getItem(LS_KEY)).roster.length') === 36 && run('localStorage.getItem(LS_KEY + ":runlog:run-2-0")') === null, run('store.note'));
});
test('v176 storage: a log page that made room keeps its place; a record that can\'t be saved says so', async () => {
  const run = bot(); run(STORE(900)); run(`S.run.no = 1; store.mode = 'local'; said = []; flash = m => said.push(m);
    for (const p of [0, 1]) localStorage.setItem(LS_KEY + ':runlog:run-1-' + p, JSON.stringify({ run: 1, page: p, ev: Array.from({ length: p ? 1 : 20 }, () => ({ at: 1, k: 'card' })) })); lsRoom(LS_KEY)`);
  const ev = await run('store.loadRunLog(1)'); assert(ev.length === 21 && ev[0].k === 'cut' && ev[20].k === 'card', J(ev.length));
  run(`S.roster = [{ key: 'a', nick: 'n'.repeat(2000) }]; store.saveLocal(); store.saveLocal()`);
  assert(run('said.length') === 1 && /full/.test(run('said[0]')), 'once, not every time: ' + run('said.join()'));
});

const ACCT = `acct = new Map(); ARC.back = false; arcStep = async (how, act) => { act({ get: () => ({}), getAll: () => ({}), put() {} }); return how === 'readonly' ? [] : undefined; };
  snapOf = l => ({ docs: l.map(([k, v]) => ({ id: k, data: () => v })) });
  accountReal = async () => ({ writable: true, id: 'me', db: { collection: () => ({ doc: id => ({ get: async () => ({ exists: acct.has(id), data: () => acct.get(id) }) }), where: (f, o, v) => ({ get: async () => snapOf([...acct].filter(x => x[1][f] === v)) }) }) } });`;
const behind = more => {
  const run = bot(); run(ACCT); run(`S.run.started = 100; S.run.no = 1; S.run.beaten = [3]; S.run.enc = { A: { r: 'caught', s: 158 } }; store.savedAt = 1000; store.mode = 'local'; died = []; runLog = (k, d) => died.push([k, d]);
    S.roster = [{ key: 'a', pid: 1, s: 158, nick: 'Coach', lv: 9, box: 'party', met: 'A' }, { key: 'b', pid: 2, s: 1, nick: 'Coach', lv: 9, box: 'party', met: 'B' }, { key: 'c', pid: 3, s: 25, nick: '', lv: 9, box: 'box', met: 'C' }];
    acct.set('c100', { kind: 'run', rid: 'c100', started: 100, updated: 90000, beaten: [3, 5], encList: [{ area: 'A', r: 'caught', s: 158 }, { area: 'D', r: 'caught', s: 7 }], team: [{ s: 158, nick: 'Coach', box: 'party', met: 'A' }, { s: 1, nick: 'Coach', box: 'party', met: 'B' }, { s: 25, nick: '', box: 'dead', met: 'C', died: { at: 5, before: 'X' } }] });
    acct.set('c100-f-9', { kind: 'fight', rid: 'c100', result: 'won', cls: 'Leader', fight: 'Y', ended: 89000, faints: [{ name: 'Coach', turn: 2, cause: 'Z' }, { name: 'Pidgey', turn: 2, cause: 'Z' }],
      you: [{ name: 'Coach', sp: spName(158) }, { name: 'Coach', sp: spName(1) }, { name: 'Pidgey', sp: 'Pidgey' }], turns: [{ t: 1, hp: { p: [50, 50, 50] } }, { t: 2, hp: { p: [20, 0, 0] } }] });
    acct.set('c100-f-8', { kind: 'fight', rid: 'c100', result: 'won', ended: 900, faints: [{ name: 'Coach', turn: 1 }], you: [{ name: 'Coach', sp: spName(158) }], turns: [{ t: 1, hp: { p: [0] } }] }); ${more || ''}`);
  return run;
};
test('v176 record: a run the account knows more of is brought up to it: wins, catches, and who fell, the right one of two with a name', async () => {
  const run = behind(); const n = await run('arcBack()');
  assert(J(run('S.run.beaten')) === '[3,5]' && run('S.run.enc.D.s') === 7, J(run('S.run')));
  assert(run('S.roster.map(r => r.box).join()') === 'party,dead,dead' && run('S.roster[1].died.before') === 'Leader Y' && n === 4, run('JSON.stringify(S.roster)') + n);
  assert((await run('arcBack()')) === 0, 'once');
});
test('v176 record: one whose health reached 0 in the log a turn late is still found, not the other of its name', async () => {
  const run = behind('f = acct.get("c100-f-9"); f.faints = [{ name: "Coach", turn: 2 }]; f.you.reverse(); f.turns = [{ t: 1, out: { p: [1, 2] }, hp: { p: [50, 50, 50] } }, { t: 2, out: { p: [0, 2] }, hp: { p: [50, 20, 50] } }, { t: 3, out: { p: [0] }, hp: { p: [50, 0, 0] } }];');
  await run('arcBack()'); assert(run('S.roster.map(r => r.box).join()') === 'party,dead,dead', run('JSON.stringify(S.roster)'));
});
test('v176 record: nothing is taken from an older copy, another run or one that\'s over', async () => {
  for (const more of ['store.savedAt = 90000;', 'acct.get("c100").started = 7;', 'acct.get("c100").result = "wipe";']) { const run = behind(more); assert((await run('arcBack()')) === 0 && run('S.run.beaten.length') === 1 && run('S.roster.every(r => r.box !== "dead")'), more); }
});
test('v176 record: the log goes on after the pages only the account has', async () => {
  const run = behind('localStorage.setItem(LS_KEY + ":runlog:run-1-0", "{}"); for (const p of [0, 1, 2]) acct.set("c100-l-" + p, { kind: "log", rid: "c100" }); sent = []; arcPut = id => sent.push(id);');
  await run('arcBack()'); run('arcLog(1, 0, {}); arcLog(1, 1, {})'); assert(run('sent.join()') === 'c100-l-0,c100-l-3', run('sent.join()'));
});
test('v176 bot: the fainted go into the PC before anyone is levelled', () => {
  const run = bot(); run(`GL.party = [mon(1, { lv: 6, hp: 0 }), mon(2, { lv: 6 })]; S.roster = [{ pid: 1, s: 158, lv: 6, box: 'dead', key: 'a' }, { pid: 2, s: 158, lv: 6, box: 'party', key: 'b' }]; lvls = 0; lvlStart = () => { lvls++; }; pil = []; PLAY.pilot = g => { pil.push(g); return 1; }`);
  run('next(here(3, 1))'); assert(run('lvls') === 0 && run('JSON.stringify(pil[0].steps)') === '[{"op":"deposit","pid":1}]', run('JSON.stringify(pil)'));
});
