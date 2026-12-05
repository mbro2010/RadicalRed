// The Play screen's emulator core (app/emu/mgba.wasm through app/emu/core.js). Without the game these check the core
// itself; with RR_ROM set to a Radical Red 4.1 ROM they also boot the game. The ROM is never part of the repository.
const fs = require('fs');
const path = require('path');
const { test, assert } = require('./lib');
const { GBACore, KEYS, wasiImports } = require('../app/emu/core.js');

const WASM = path.join(__dirname, '../app/emu/mgba.wasm');
const ROM = process.env.RR_ROM && fs.existsSync(process.env.RR_ROM) ? process.env.RR_ROM : null;
let module_ = null;
const core = async () => GBACore.create(module_ || (module_ = new WebAssembly.Module(fs.readFileSync(WASM))));

test('emulator: the core starts and has every export the Play screen calls; an empty file is refused', async () => {
  const c = await core();
  const src = fs.readFileSync(path.join(__dirname, '../app/emu/core.js'), 'utf8');
  const used = [...new Set(src.match(/emu_[a-z0-9_]+/g))];
  assert(used.length >= 20, `core.js calls ${used.length} exports`);
  const missing = used.filter(n => typeof c.x[n] !== 'function');
  assert(!missing.length, 'missing exports: ' + missing.join(', '));
  let refused = false;
  try { c.load(new Uint8Array(0), null); } catch (e) { refused = /would not start/.test(e.message); }
  assert(refused, 'an empty file is not a game');
});

test('emulator: the game clock reads the phone\'s local time', () => {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const wasi = wasiImports(() => memory);
  assert(wasi.clock_time_get(0, 0n, 8) === 0, 'clock read');
  const ms = Number(new DataView(memory.buffer).getBigUint64(8, true) / 1000000n);
  const local = Date.now() - new Date().getTimezoneOffset() * 60000;
  assert(Math.abs(ms - local) < 2000, `clock ${ms} vs local ${local}`);
});

test('emulator (needs RR_ROM): Radical Red boots to its title with flash save and clock; a snapshot replays exactly', async () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM to boot it)'); return; }
  const c = await core();
  c.load(fs.readFileSync(ROM), null);
  for (let i = 0; i < 1800; i++) { c.frame(0); c.audio(); }
  const px = c.screen(new Uint8Array(240 * 160 * 4));
  const colours = new Set(new Uint32Array(px.buffer));
  assert(colours.size > 16, `the title screen shows ${colours.size} colours`);
  const info = c.info();
  assert(info.saveType === 3 && info.saveSize === 0x20000, `flash 1M save (type ${info.saveType}, ${info.saveSize} bytes)`);
  assert(info.rtc && info.errors === 0, `clock ${info.rtc}, errors ${info.errors}`);
  // the same buttons from the same snapshot give the same picture
  const snap = c.saveState(), keys = [KEYS.START, 0, 0, KEYS.A, 0, KEYS.DOWN, 0, KEYS.A];
  const play = () => { for (const k of keys) for (let i = 0; i < 15; i++) { c.frame(k); c.audio(); } return c.screen(new Uint8Array(240 * 160 * 4)); };
  const first = play();
  c.loadState(snap);
  const again = play();
  assert(Buffer.compare(Buffer.from(first), Buffer.from(again)) === 0, 'replay from the snapshot matches');
});
