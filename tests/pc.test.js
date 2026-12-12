// The PC boxes (app/emu/pc.js) on made-up memory and saves: a good PC is left alone, a damaged one (leftover memory
// where the boxes belong, as the v42-v45 intro skip left it) is found and repaired keeping every Pokémon, a save file's
// PC is read and judged, and Pokémon from a backup go back without doubling up.
const { test, assert } = require('./lib');
const PC = require('../app/emu/pc.js');

const EW = 0x02000000, L = PC.LAYOUT;
/** 256 KB of made-up EWRAM with the game's read and write. */
function memory() {
  const m = new Uint8Array(0x40000);
  return { m, read: (a, n) => m.slice(a - EW, a - EW + n), write: (a, b) => m.set(b, a - EW) };
}
/** A PC as a new game leaves it: Box1..Box25, the usual wallpapers, every slot empty. */
function freshPC(mem) {
  L.name.forEach((a, i) => mem.write(a, PC.defaultName(i)));
  L.wall.forEach((a, i) => mem.write(a, Uint8Array.of(PC.defaultWall(i))));
}
/** A boxed Pokémon in CFRU's 58-byte form: personality, trainer, nickname, language, flags, species, experience. */
function boxMon(pid, otid, species, exp) {
  const d = new Uint8Array(PC.MON), v = new DataView(d.buffer);
  v.setUint32(0, pid, true); v.setUint32(4, otid, true);
  d.set([0xCD, 0xD7, 0xD5, 0xE8, 0xFF], 8);   // "Scat"
  d[0x12] = 2; d[0x13] = 2;                   // English; has a species
  d.set([0xC7, 0xD5, 0xE8, 0xE8, 0xFF, 0xFF, 0xFF], 0x14);
  v.setUint16(0x1C, species, true); v.setUint32(0x20, exp, true);
  return d;
}
const slotAt = (bx, s) => L.box[bx] + s * PC.MON;
/** Leftover memory over the PC's main block (the current box, boxes 1-19, the names and wallpapers), as the bug left it:
 *  a repeating pattern like the one in a damaged save. */
function damage(mem) {
  const pat = [0x01, 0xCB, 0x01, 0xCB, 0xF4, 0xD8, 0xF4, 0xD8, 0x10, 0x3A, 0x10, 0x3A];
  for (let a = L.sp; a < L.sp + 0x83D0; a++) mem.m[a - EW] = pat[(a - L.sp) % pat.length];
}

test('PC: a new game\'s PC and a good one with Pokémon and a renamed box are left alone', () => {
  const mem = memory();
  freshPC(mem);
  let r = PC.check(mem.read, L);
  assert(!r.damaged && r.mons === 0 && r.names === 0 && r.walls === 0, 'a new game\'s PC: ' + JSON.stringify(r));
  mem.write(slotAt(0, 0), boxMon(0x11112222, 0x33334444, 772, 216));
  mem.write(slotAt(21, 29), boxMon(0x55556666, 0x33334444, 25, 1000));      // box 22 lives in SaveBlock1's spare room
  mem.write(L.name[3], Uint8Array.of(0xC0, 0xBB, 0xC3, 0xC8, 0xFF, 0, 0, 0, 0));   // Box 4 renamed "FAIN"
  mem.write(L.sp, Uint8Array.of(3));
  const before = mem.m.slice();
  r = PC.check(mem.read, L);
  assert(!r.damaged && r.mons === 2 && r.current === 3, 'a good PC: ' + JSON.stringify(r));
  assert(PC.repair(mem.read, mem.write, L) === null, 'nothing to repair');
  assert(mem.m.every((x, i) => x === before[i]), 'memory unchanged');
});

test('PC: leftover memory in the boxes is found and repaired; Pokémon in them and in boxes 20-25 are kept', () => {
  const mem = memory();
  freshPC(mem);
  damage(mem);
  const deposited = boxMon(0x0BADF00D, 0x33334444, 4, 560);   // put in the PC during a damaged session: a real Pokémon
  mem.write(slotAt(2, 4), deposited);
  mem.write(slotAt(24, 0), boxMon(0x77778888, 0x33334444, 7, 900));   // box 25, in SaveBlock2's spare room: not damaged
  const r = PC.check(mem.read, L);
  assert(r.damaged && r.names === 25 && r.junk > 500 && r.mons === 2 && r.gap > 0, 'found: ' + JSON.stringify(r));
  const fix = PC.repair(mem.read, mem.write, L);
  assert(fix && fix.names === 25 && fix.walls === 25 && fix.kept === 2 && fix.cleared === r.junk + r.loose, 'repaired: ' + JSON.stringify(fix));
  const after = PC.check(mem.read, L);
  assert(!after.damaged && after.junk === 0 && after.loose === 0 && after.gap === 0 && after.current === 0 && after.mons === 2, 'after: ' + JSON.stringify(after));
  assert(mem.read(slotAt(2, 4), PC.MON).every((x, i) => x === deposited[i]), 'the deposited Pokémon is untouched');
  assert(PC.nameOk(mem.read(L.name[0], 9), 0) && mem.read(L.name[24], 6).join() === [0xBC, 0xE3, 0xEC, 0xA3, 0xA6, 0xFF].join(), 'Box1 .. Box25');
  assert(L.wall.every((a, i) => mem.read(a, 1)[0] === PC.defaultWall(i)), 'the usual wallpapers');
});

test('PC: a box name without an end, or with bytes the keyboard can\'t make, is damaged; a current box past 25 too', () => {
  for (const bad of [[0xBC, 0xE3, 0xEC, 0xBC, 0xE3, 0xEC, 0xBC, 0xE3, 0xEC], [0x01, 0x51, 0xFF, 0, 0, 0, 0, 0, 0], [0xFF, 0, 0, 0, 0, 0, 0, 0, 0]]) {
    const mem = memory(); freshPC(mem);
    mem.write(L.name[7], Uint8Array.from(bad));
    assert(PC.check(mem.read, L).damaged, 'name ' + bad.join(','));
  }
  const mem = memory(); freshPC(mem);
  mem.write(L.sp, Uint8Array.of(25));
  assert(PC.check(mem.read, L).damaged, 'current box 26');
});

/** A save file with one finished slot (and an older one when asked) holding this PC memory. */
function saveWith(mem, tid, counter, older) {
  const s = new Uint8Array(0x20000), v = new DataView(s.buffer);
  const write = (base, ctr) => {
    for (let k = 0; k < 14; k++) {
      const o = (base + k) * 0x1000;
      v.setUint16(o + 0xFF4, k, true); v.setUint32(o + 0xFF8, 0x08012025, true); v.setUint32(o + 0xFFC, ctr, true);
      if (k === 0) v.setUint32(o + 0x0A, tid, true);
      if (k >= 5) s.set(mem.m.subarray(L.sp - EW + (k - 5) * 3968, L.sp - EW + (k - 5) * 3968 + (k < 13 ? 3968 : 424)), o);
    }
  };
  write(0, counter);
  if (older) { write(14, counter - 1); for (let k = 5; k < 14; k++) s.fill(0x5A, (14 + k) * 0x1000, (14 + k) * 0x1000 + 100); }
  return s;
}

test('PC: a save file\'s PC is read (newest slot) and judged; a damaged one says so', () => {
  const mem = memory(); freshPC(mem);
  mem.write(slotAt(0, 0), boxMon(0x11112222, 0x33334444, 772, 216));
  mem.write(slotAt(17, 29), boxMon(0x99990000, 0x33334444, 1, 100));   // the last slot the save keeps as memory
  const good = PC.fromSave(saveWith(mem, 0xABCD1234, 7, true));
  assert(good && good.clean && good.counter === 7 && good.tid === 0xABCD1234, 'good: ' + JSON.stringify(good && { clean: good.clean, counter: good.counter }));
  assert(good.mons.length === 2 && good.mons[0].box === 0 && good.mons[0].slot === 0 && good.mons[0].species === 772 && good.mons[1].box === 17 && good.mons[1].slot === 29, 'its Pokémon');
  damage(mem);
  const bad = PC.fromSave(saveWith(mem, 0xABCD1234, 8));
  assert(bad && !bad.clean && bad.junk > 0, 'damaged');
  assert(PC.fromSave(new Uint8Array(0x20000)) === null, 'no finished save: null');
});

test('PC: Pokémon from a backup go back to their own slot, else the first free one, and never twice', () => {
  const mem = memory(); freshPC(mem);
  const a = boxMon(0x11112222, 0x33334444, 772, 216), b = boxMon(0x22223333, 0x33334444, 10, 50), c = boxMon(0x44445555, 0x33334444, 13, 50);
  mem.write(slotAt(0, 0), boxMon(0x0A0A0A0A, 0x33334444, 1, 10));   // something else is in Box 1 slot 1 now
  const mons = [{ box: 0, slot: 0, data: a }, { box: 4, slot: 2, data: b }, { box: 1, slot: 0, data: c }];
  const placed = PC.place(mem.read, mem.write, L, mons, [[0x44445555, 0x33334444]]);   // c is in the party
  assert(placed.length === 2, 'two placed: ' + JSON.stringify(placed));
  assert(placed[0].box === 0 && placed[0].slot === 1 && placed[1].box === 4 && placed[1].slot === 2, 'where: ' + JSON.stringify(placed));
  assert(PC.place(mem.read, mem.write, L, mons, []).length === 1, 'again: only the one that was in the party');
  assert(PC.place(mem.read, mem.write, L, mons, []).length === 0, 'and then none');
});

test('PC: the layout is read only from Radical Red 4.1\'s own tables', () => {
  const rom = new Uint8Array(0x1148A80), v = new DataView(rom.buffer);
  assert(PC.layout(rom) === null, 'another ROM: no layout');
  for (let i = 0; i < 25; i++) { v.setUint32(0x1148930 + 4 * i, L.box[i], true); v.setUint32(0x1148994 + 4 * i, L.name[i], true); v.setUint32(0x11489F8 + 4 * i, L.wall[i], true); }
  assert(PC.layout(rom) === L, 'Radical Red 4.1: its layout');
});
