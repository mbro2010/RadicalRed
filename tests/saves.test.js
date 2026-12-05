// The Play screen's file handling (app/emu/saves.js): checking a game file's header, telling a finished save from one
// the game is still writing, the .zip for My Boy, and packing saves for the backups. Everything here is made up in the
// test (a header, a save's sector layout); no game file is needed.
const crypto = require('crypto');
const { test, assert } = require('./lib');
const RS = require('../app/emu/saves.js');

const SECTOR = 0x1000;

/** A GBA header: the title, game code and maker, the fixed 0x96 byte and the complement check over 0xA0..0xBC. */
function header(title, code, opts = {}) {
  const b = new Uint8Array(opts.size || 0x400);
  const put = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  put(0xA0, title.slice(0, 12)); put(0xAC, code); put(0xB0, '01');
  b[0xB2] = 0x96;
  let c = 0;
  for (let i = 0xA0; i < 0xBD; i++) c = (c - b[i]) & 0xFF;
  b[0xBD] = (c - 0x19) & 0xFF;
  if (opts.badCheck) b[0xBD] ^= 0xFF;
  return b;
}

/** Writes one save slot the way the game does: 14 sectors, section ids rotated by `rotate`, all with one counter. */
function writeSlot(save, base, counter, rotate = 0, only = 14) {
  const v = new DataView(save.buffer);
  for (let k = 0; k < only; k++) {
    const o = base + k * SECTOR;
    for (let i = 0; i < 0xF80; i++) save[o + i] = (counter * 31 + k * 7 + i) & 0xFF;   // stand-in section data
    v.setUint16(o + 0xFF4, (k + rotate) % 14, true);
    v.setUint32(o + 0xFF8, 0x08012025, true);
    v.setUint32(o + 0xFFC, counter, true);
  }
}
const emptySave = () => new Uint8Array(RS.SAVE_SIZE).fill(0xFF);

test('saves: a FireRed-based game passes the header check; other files are refused with a reason', () => {
  const ok = RS.checkRom(header('POKEMON FIRE', 'BPRE'));
  assert(ok.ok && ok.code === 'BPRE' && ok.title === 'POKEMON FIRE', JSON.stringify(ok));
  const other = RS.checkRom(header('POKEMON EMER', 'BPEE'));
  assert(!other.ok && /different game/.test(other.why) && other.code === 'BPEE', JSON.stringify(other));
  const broken = RS.checkRom(header('POKEMON FIRE', 'BPRE', { badCheck: true }));
  assert(!broken.ok && /header/.test(broken.why), 'a header that does not check out');
  assert(!RS.checkRom(new Uint8Array(100)).ok, 'too small');
  assert(!RS.checkRom(new Uint8Array(0x200)).ok, 'all zeros is not a game');
});

test('saves: the newest finished slot is the save; a slot the game is still writing is not', () => {
  assert(RS.slots(emptySave()).latest === null, 'an empty flash has no save');
  assert(RS.slots(new Uint8Array(1000)).latest === null, 'too short');
  // the first save goes to slot B (counter 1), the next to slot A (counter 2), sectors rotated as the game does
  const s = emptySave();
  writeSlot(s, 14 * SECTOR, 1, 3);
  let r = RS.slots(s);
  assert(r.latest && r.latest.base === 14 * SECTOR && r.latest.counter === 1, 'first save in slot B: ' + JSON.stringify(r.latest));
  writeSlot(s, 0, 2, 5);
  r = RS.slots(s);
  assert(r.latest.base === 0 && r.latest.counter === 2, 'second save in slot A: ' + JSON.stringify(r.latest));
  assert(r.slots.every(x => x.complete && x.sections === 14), 'both slots whole');
  // saving again rewrites slot B: halfway through, B holds sectors with counter 3 and some with counter 1
  writeSlot(s, 14 * SECTOR, 3, 1, 6);
  r = RS.slots(s);
  assert(r.latest.base === 0 && r.latest.counter === 2, 'mid-save, the last finished save still counts: ' + JSON.stringify(r.latest));
  assert(!r.slots[1].complete, 'slot B is not finished');
  writeSlot(s, 14 * SECTOR, 3, 1);
  r = RS.slots(s);
  assert(r.latest.base === 14 * SECTOR && r.latest.counter === 3, 'finished: ' + JSON.stringify(r.latest));
  // a slot with a section twice (one missing) is not whole
  const d = emptySave();
  writeSlot(d, 0, 4);
  new DataView(d.buffer).setUint16(5 * SECTOR + 0xFF4, 2, true);
  assert(RS.slots(d).latest === null, 'a repeated section');
  // a sector without the signature is not part of a save
  const g = emptySave();
  writeSlot(g, 0, 4);
  new DataView(g.buffer).setUint32(7 * SECTOR + 0xFF8, 0, true);
  assert(RS.slots(g).latest === null, 'a missing signature');
});

test('saves: the .zip for My Boy holds the save as is, with the right CRC and directory', () => {
  assert(RS.crc32(new TextEncoder().encode('123456789')) === 0xCBF43926, 'CRC-32 check value');
  const save = new Uint8Array(RS.SAVE_SIZE);
  for (let i = 0; i < save.length; i++) save[i] = (i * 7 + (i >> 9)) & 0xFF;
  const name = 'Pokemon Radical Red.sav';
  const z = RS.zipOne(name, save, new Date(2026, 0, 2, 3, 4, 6));
  const v = new DataView(z.buffer);
  const n = new TextEncoder().encode(name).length;
  assert(v.getUint32(0, true) === 0x04034B50, 'local header');
  assert(v.getUint16(8, true) === 0, 'stored, not compressed');
  assert(v.getUint32(14, true) === RS.crc32(save), 'CRC in the local header');
  assert(v.getUint32(18, true) === save.length && v.getUint32(22, true) === save.length, 'sizes');
  assert(new TextDecoder().decode(z.subarray(30, 30 + n)) === name, 'file name');
  assert(Buffer.compare(Buffer.from(z.subarray(30 + n, 30 + n + save.length)), Buffer.from(save)) === 0, 'the save, byte for byte');
  const end = z.length - 22;
  assert(v.getUint32(end, true) === 0x06054B50, 'end record');
  const cdOff = v.getUint32(end + 16, true), cdLen = v.getUint32(end + 12, true);
  assert(cdOff === 30 + n + save.length && cdOff + cdLen === end, 'directory where the end record says');
  assert(v.getUint32(cdOff, true) === 0x02014B50 && v.getUint32(cdOff + 42, true) === 0, 'directory entry points at the file');
  assert(v.getUint16(cdOff + 12, true) === ((3 << 11) | (4 << 5) | 3), 'DOS time');
  assert(v.getUint16(cdOff + 14, true) === (((2026 - 1980) << 9) | (1 << 5) | 2), 'DOS date');
});

test('saves: backups pack small and unpack to the same bytes; hashes match', async () => {
  const save = emptySave();
  writeSlot(save, 0, 9, 4);
  const p = await RS.pack(save);
  assert(p.z === 'gzip' && typeof p.data === 'string', 'gzip where the runtime has it');
  assert(p.data.length < 60000, `packed to ${p.data.length} characters`);
  const back = await RS.unpack(p);
  assert(Buffer.compare(Buffer.from(back), Buffer.from(save)) === 0, 'round trip');
  const plain = await RS.unpack({ z: 'none', data: RS.toBase64(save) });
  assert(Buffer.compare(Buffer.from(plain), Buffer.from(save)) === 0, 'unpacked backups read back too');
  const big = crypto.randomBytes(100000);
  assert(Buffer.compare(Buffer.from(RS.fromBase64(RS.toBase64(big))), big) === 0, 'base64 across chunks');
  assert(await RS.sha1(save) === crypto.createHash('sha1').update(save).digest('hex'), 'SHA-1');
  assert(RS.KNOWN_ROMS['964f951a0fdaf209e4ea1344883ef0d557bb3a80'] === 'Radical Red 4.1', 'the game the data was read from');
});
