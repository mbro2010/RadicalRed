// v126: the player asked for a nature button ("Add a nature button"), so the Coach changes a nature in the game's
// memory, the way Radical Red's Nature Change man does (a new personality), and the party set-up does the plan's natures
// first. These check the game thread's part on a made-up memory.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert } = require('./lib');
const APP = path.join(__dirname, '../app');

function game() {
  const posts = [];
  const box = { console, setTimeout, clearTimeout, performance: { now: () => 0 }, RRCore: { GBACore: class {}, W: 240, H: 160 } };
  box.self = box; box.postMessage = m => posts.push(m); box.importScripts = () => {};
  const ctx = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(APP, 'emu/play-worker.js'), 'utf8'), ctx, { filename: 'play-worker.js' });
  const ew = new Uint8Array(0x40000), iw = new Uint8Array(0x8000);
  const at = a => (a >= 0x03000000 ? [iw, a - 0x03000000] : [ew, a - 0x02000000]);
  const w8 = (a, v) => { const [m, o] = at(a); m[o] = v & 0xFF; }, w16 = (a, v) => { w8(a, v); w8(a + 1, v >> 8); }, w32 = (a, v) => { w16(a, v & 0xFFFF); w16(a + 2, (v >>> 16) & 0xFFFF); };
  box.__core = { read: (a, n) => { const [m, o] = at(a); return m.slice(o, o + n); }, ewram: () => ew, saveBusy: () => false };
  vm.runInContext('core = __core;', ctx);
  const get = e => vm.runInContext(e, ctx);
  const r16 = a => { const [m, o] = at(a); return m[o] | m[o + 1] << 8; }, r32 = a => (r16(a) | r16(a + 2) << 16) >>> 0;
  return { get, w8, w16, w32, r16, r32, ew, posts, box };
}
// Mantine's base stats as the Coach's data has them: hp, atk, def, spa, spd, spe
const BASE = [85, 40, 70, 90, 140, 70];
/** A party Pokémon in slot 0: Radical Red's unencrypted kind, with its five stats as the game works them out. */
function mantine(G, pid, otid, nat) {
  const A = G.get('LA.PARTY');
  G.w32(A, pid); G.w32(A + 4, otid); G.w16(A + 28, 0); G.w16(A + 32, 226); G.w8(G.get('LA.PARTY_N'), 1);
  G.w8(A + 84, 56);
  const iv = { atk: 20, def: 31, spe: 12, spa: 25, spd: 30 };
  G.w32(A + 72, (31 | iv.atk << 5 | iv.def << 10 | iv.spe << 15 | iv.spa << 20 | iv.spd << 25) >>> 0);
  [0, 4, 252, 0, 0, 252].forEach((e, i) => G.w8(A + 56 + i, e));   // hp atk def spe spa spd
  const st = G.get(`partyStatsFor(${A}, ${nat}, ${JSON.stringify(BASE)})`);
  st.forEach((x, i) => G.w16(A + 90 + 2 * i, x));
  return A;
}

test('v126 nature: the new personality has the nature asked for and keeps gender, the ability bit and shininess', () => {
  const G = game();
  for (const [pid, otid] of [[0x12345678, 0x0BADF00D], [0xA1B2C3D4, 0x00010002], [0x0000FFFF, 0xFFFF0000]]) {
    for (let nat = 0; nat < 25; nat++) {
      const v = G.get(`pidForNature(${pid}, ${otid}, ${nat})`);
      if (pid % 25 === nat) continue;
      assert(v != null && v % 25 === nat, `nature ${nat}`);
      assert((v & 0xFF) === (pid & 0xFF), 'the low byte (gender, ability slot) kept');
    }
  }
  // a shiny one stays shiny: trainer ID xor personality under 8
  const otid = 0x00010002, pid = ((0x1234 ^ 1 ^ 2 ^ 3) << 16 | 0x1234) >>> 0;
  const sh = v => (((otid >>> 16) ^ (otid & 0xFFFF) ^ (v >>> 16) ^ (v & 0xFFFF)) >>> 0) < 8;
  assert(sh(pid), 'the test Pokémon is shiny');
  for (let nat = 0; nat < 25; nat++) { if (pid % 25 === nat) continue; const v = G.get(`pidForNature(${pid}, ${otid}, ${nat})`); assert(v != null && v % 25 === nat && sh(v) && (v & 0xFF) === (pid & 0xFF), 'shiny, nature ' + nat); }
});

test('v126 nature: a party Pokémon gets the new personality and its stats for the new nature; nothing else changes', () => {
  const G = game();
  G.w32(G.get('LA.CB2'), G.get('CA.CB2_FIELD'));
  const pid0 = 0x12345678, bold = 5, A = mantine(G, pid0, 0x0BADF00D, pid0 % 25);
  const before = G.ew.slice(A - 0x02000000, A - 0x02000000 + 100);
  const r = G.get(`natureSet({ pid: ${pid0}, nat: ${bold}, base: ${JSON.stringify(BASE)} })`);
  assert(r.ok && r.pid % 25 === bold && G.r32(A) === r.pid, 'Bold now: ' + JSON.stringify(r));
  const want = G.get(`partyStatsFor(${A}, ${bold}, ${JSON.stringify(BASE)})`);
  assert([90, 92, 94, 96, 98].map(o => G.r16(A + o)).join() === want.join(), 'the stats for Bold');
  assert(want[1] > before[92] + (before[93] << 8), 'Defense went up');
  const after = G.ew.slice(A - 0x02000000, A - 0x02000000 + 100);
  for (let i = 0; i < 100; i++) if (!(i < 4 || (i >= 90 && i < 100))) assert(after[i] === before[i], 'byte ' + i + ' kept');
  // the same nature again: nothing to do
  assert(G.get(`natureSet({ pid: ${r.pid}, nat: ${bold}, base: ${JSON.stringify(BASE)} })`).same, 'already Bold');
});

test('v126 nature: nothing is written off the map, with stats that don\'t fit, or on the encrypted kind', () => {
  const G = game();
  const pid0 = 0x12345678, A = mantine(G, pid0, 0x0BADF00D, pid0 % 25);
  const call = () => G.get(`natureSet({ pid: ${pid0}, nat: 5, base: ${JSON.stringify(BASE)} })`);
  G.w32(G.get('LA.CB2'), G.get('PA.CB2_BATTLE'));
  assert(call().why === 'map' && G.r32(A) === pid0, 'in battle: no');
  G.w32(G.get('LA.CB2'), G.get('CA.CB2_FIELD'));
  G.w16(A + 92, G.r16(A + 92) + 3);
  assert(call().why === 'stats' && G.r32(A) === pid0, 'stats the Coach can\'t account for: no');
  G.w16(A + 92, G.r16(A + 92) - 3); G.w16(A + 28, 0x1234);
  assert(call().why === 'kind' && G.r32(A) === pid0, 'a checksum: no');
  G.w16(A + 28, 0);
  assert(G.get(`natureSet({ pid: 99, nat: 5, base: ${JSON.stringify(BASE)} })`).why === 'nomon', 'not in the game: no');
  G.get('pilot = { goal: { kind: "party" } }');
  assert(call().why === 'busy', 'while it presses buttons: no');
});
