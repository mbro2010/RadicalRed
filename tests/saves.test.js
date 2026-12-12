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

/** A .zip of several files, each stored or deflated, with an optional comment after the end record. */
function zipMany(entries, comment = '') {
  const zlib = require('zlib');
  const locals = [], centrals = [];
  let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name), data = Buffer.from(e.data || []);
    const body = e.deflate ? zlib.deflateRawSync(data) : data;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034B50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(e.deflate ? 8 : 0, 8);
    lh.writeUInt32LE(RS.crc32(data), 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014B50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(e.deflate ? 8 : 0, 10);
    ch.writeUInt32LE(RS.crc32(data), 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, body); centrals.push(ch, name);
    off += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals), c = Buffer.from(comment);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054B50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16); end.writeUInt16LE(c.length, 20);
  return new Uint8Array(Buffer.concat([...locals, cd, end, c]));
}

test('saves: a downloaded .zip loads back: the save inside, stored or deflated, past other files', async () => {
  const save = emptySave();
  writeSlot(save, 0, 12, 3);
  const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
  // the Coach's own download
  const own = RS.zipOne('Pokemon Radical Red.sav', save, new Date(2026, 11, 7, 9, 30));
  assert(RS.isZip(own) && !RS.isZip(save), 'a zip is told from a save');
  const back = await RS.unzipSave(own);
  assert(back && back.name === 'Pokemon Radical Red.sav' && same(back.data, save), 'the download reads back byte for byte');
  assert(RS.slots(back.data).latest.counter === 12, 'and is a finished save');
  // zipped again by a phone or a computer: a folder, macOS extras, deflated, a comment at the end
  const z = zipMany([
    { name: 'saves/' },
    { name: '__MACOSX/saves/._Radical Red.sav', data: [0, 5, 22, 7] },
    { name: 'saves/readme.txt', data: Buffer.from('my run'), deflate: true },
    { name: 'saves/Radical Red.sav', data: save, deflate: true },
  ], 'zipped on a phone');
  const got = await RS.unzipSave(z);
  assert(got && got.name === 'Radical Red.sav' && same(got.data, save), 'the deflated save from the folder: ' + (got && got.name));
  // a save-sized file with another name is still found; a zip without a save gives nothing
  const odd = await RS.unzipSave(zipMany([{ name: 'note.txt', data: Buffer.from('hi') }, { name: 'backup.bin', data: save }]));
  assert(odd && odd.name === 'backup.bin' && same(odd.data, save), 'a 128 KB file is taken as the save');
  assert(await RS.unzipSave(zipMany([{ name: 'note.txt', data: Buffer.from('hi') }])) === null, 'no save in it');
  assert(await RS.unzipSave(new Uint8Array([0x50, 0x4B, 3, 4, 1, 2, 3])) === null, 'a cut-off zip');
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

test('saves: the trainer ID comes from section 0 of the newest finished slot', () => {
  const s = emptySave();
  assert(RS.trainerId(s) === null, 'no save, no trainer');
  writeSlot(s, 14 * SECTOR, 1, 3);
  // section 0 sits at sector (14 - 3) of slot B when the ids are rotated by 3
  const put = (o, v) => new DataView(s.buffer).setUint32(o, v, true);
  put(14 * SECTOR + 11 * SECTOR + 0x0A, 0x12345678);
  assert(RS.trainerId(s) === 0x12345678, 'slot B: ' + RS.trainerId(s));
  writeSlot(s, 0, 2, 5);
  put(9 * SECTOR + 0x0A, 0x0BADF00D);
  assert(RS.trainerId(s) === 0x0BADF00D, 'the newer slot A wins: ' + RS.trainerId(s));
});

test('saves: cleanup keeps each run’s newest 10, its last save at each badge count, kept saves and those before a PC repair', () => {
  const H = 3600e3, t0 = 1e12;
  // run 1: 30 saves an hour apart, the badge count going up every 5 saves (0..5); run 2: 12 saves
  const mk = (run, i, badges, extra) => Object.assign({ at: t0 + (run === 1 ? i : 100 + i) * H, run, badges, pc: 'ok' }, extra);
  let saves = [];
  for (let i = 0; i < 30; i++) saves.push(mk(1, i, Math.floor(i / 5)));
  for (let i = 0; i < 12; i++) saves.push(mk(2, i, 0));
  let plan = RS.cleanupPlan(saves, []);
  const kept = run => saves.filter(s => s.run === run && plan.why.has(s.at)).map(s => (s.at - t0) / H - (run === 1 ? 0 : 100));
  // run 1: saves 20..29 are the newest 10 (badges 4 and 5); then the newest at badge counts 3, 2, 1, 0: saves 19, 14, 9, 4
  assert(JSON.stringify(kept(1)) === JSON.stringify([4, 9, 14, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29]), 'run 1 kept ' + kept(1));
  assert(plan.why.get(t0 + 29 * H) === 'latest' && plan.why.get(t0 + 19 * H) === 'badge 3', 'reasons: ' + [...plan.why.values()].slice(0, 3));
  // run 2: its newest 10, all with no badges (the newest of those is among them)
  assert(JSON.stringify(kept(2)) === JSON.stringify([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), 'run 2 kept ' + kept(2));
  assert(plan.drop.length === 30 - 14 + 2, 'dropped ' + plan.drop.length);

  // a save marked Keep stays, however old
  saves[0].keep = true;
  plan = RS.cleanupPlan(saves, []);
  assert(plan.why.get(saves[0].at) === 'kept' && !plan.drop.includes(saves[0]), 'kept');
  // a PC repair at hour 12 protects every save before it, of any run
  plan = RS.cleanupPlan(saves, [{ at: t0 + 12 * H, tid: 1 }]);
  for (let i = 0; i < 12; i++) assert(plan.why.has(t0 + i * H), 'before the repair: ' + i);
  assert(!plan.why.has(t0 + 13 * H), 'after the repair, cleared as usual');
  // a damaged backup counts as a repair to come: it and everything before it stay
  saves[7].pc = 'damaged';
  plan = RS.cleanupPlan(saves, []);
  for (let i = 0; i <= 7; i++) assert(plan.why.has(t0 + i * H), 'up to the damaged one: ' + i);
  assert(!plan.why.has(t0 + 8 * H), 'after it, cleared');
  saves[7].pc = 'ok';
  // a save whose run or PC isn't read yet stays
  saves[2].run = null; saves[3].pc = null;
  plan = RS.cleanupPlan(saves, []);
  assert(plan.why.get(saves[2].at) === 'not read yet' && plan.why.get(saves[3].at) === 'not read yet', 'unread ones stay');
  // ten saves or fewer: nothing goes
  assert(RS.cleanupPlan(saves.slice(0, 10).map(s => Object.assign({}, s, { run: 9, pc: 'ok', keep: false })), []).drop.length === 0, 'ten stay');
  assert(RS.cleanupPlan([], []).drop.length === 0, 'nothing to clear');
});
