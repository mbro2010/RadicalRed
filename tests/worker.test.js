// The Play screen's game thread (app/emu/play-worker.js), run in Node with a fake screen and clock: how fast-forward
// is paced, and, with RR_ROM set to a Radical Red 4.1 ROM, the start pressed through the title and a whole new game up
// to a catch at 3x with a full party, the Pokémon going to the PC, an in-game save after it and that save continued. Nothing of the game
// is in the repository: the test plays from the ROM alone.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, SR } = require('./lib');

const EMU = path.join(__dirname, '../app/emu');
const ROM = process.env.RR_ROM && fs.existsSync(process.env.RR_ROM) ? process.env.RR_ROM : null;
const FRAME_MS = 1000 / 59.7275;

/** The worker in a sandbox: send(message), refresh() for one display refresh (requestAnimationFrame), and get(expr)
 *  to look at its variables. Its clock moves only when refresh() moves it. */
function workerSandbox() {
  const box = {
    clock: 0, raf: [], posted: [], presents: 0,
    console, WebAssembly, setTimeout, clearTimeout,
    performance: { now: () => box.clock },
    fetch: async () => ({ ok: true, status: 200, arrayBuffer: async () => fs.readFileSync(path.join(EMU, 'mgba.wasm')) }),
    ImageData: class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } },
  };
  box.self = box;
  const ctx = vm.createContext(box);
  box.importScripts = f => vm.runInContext(fs.readFileSync(path.join(EMU, f), 'utf8'), ctx, { filename: f });
  box.requestAnimationFrame = cb => { box.raf.push(cb); return box.raf.length; };
  box.postMessage = m => { if (m && (m.type === 'saved' || m.type === 'loaded' || m.type === 'error' || m.type === 'note')) box.posted.push(m); };
  vm.runInContext(fs.readFileSync(path.join(EMU, 'play-worker.js'), 'utf8'), ctx, { filename: 'play-worker.js' });
  const canvas = { width: 0, height: 0, getContext: () => ({ putImageData() { box.presents++; } }) };
  return {
    box, canvas,
    send: m => box.onmessage({ data: m }),
    get: expr => vm.runInContext(expr, ctx),
    set: (name, v) => { box.__v = v; vm.runInContext(`${name} = __v`, ctx); },
    refresh(ms) { box.clock += ms; const q = box.raf.splice(0); for (const cb of q) cb(box.clock); },
  };
}

/** A stand-in for the core that only counts frames. */
function fakeCore() {
  let n = 0;
  return {
    frame() { n++; }, audio: () => new Int16Array(0), savesSettled: () => 0, saveBusy: () => false,
    save: () => new Uint8Array(0x20000), frameCount: () => n, screen: o => o, read: (a, l) => new Uint8Array(l),
    x: { emu_audio_rate: () => 32768 },
  };
}

test('play worker: fast-forward shows the same number of frames in every picture (60, 90 and 120 Hz screens)', async () => {
  for (const [hz, speed, every, frames] of [[60, 3, 1, 3], [120, 3, 2, 3], [90, 3, 1, 2], [60, 2, 1, 2], [120, 2, 1, 1]]) {
    const w = workerSandbox();
    await w.send({ type: 'init', canvas: w.canvas });
    const core = fakeCore();
    w.set('core', core);
    w.send({ type: 'speed', speed });
    w.send({ type: 'run', on: true });
    const per = [];   // [refresh, frames] for each new picture
    let last = core.frameCount(), shown = w.box.presents;
    for (let i = 0; i < hz * 2; i++) {
      w.refresh(1000 / hz);
      if (w.box.presents !== shown) { per.push([i, core.frameCount() - last]); last = core.frameCount(); shown = w.box.presents; }
    }
    const steady = per.filter(([i]) => i >= hz).map(([, n]) => n);   // the second second: the refresh rate is known
    assert(steady.every(n => n === frames), `${hz} Hz at ${speed}x: frames per picture ${[...new Set(steady)].join(', ')} (want ${frames})`);
    assert(Math.abs(steady.length - hz / every) <= 1, `${hz} Hz at ${speed}x: ${steady.length} pictures in a second (want ${hz / every})`);
    const rate = steady.length * frames;
    assert(Math.abs(rate / (59.7275 * speed) - 1) < 0.04, `${hz} Hz at ${speed}x: ${rate.toFixed(1)} frames a second`);
  }
});

test('play worker: at normal speed the game keeps to the clock (one frame a refresh at 60 Hz, one every second refresh at 120 Hz)', async () => {
  for (const hz of [60, 120]) {
    const w = workerSandbox();
    await w.send({ type: 'init', canvas: w.canvas });
    const core = fakeCore();
    w.set('core', core);
    w.send({ type: 'run', on: true });
    for (let i = 0; i < hz * 4; i++) w.refresh(1000 / hz);
    const fps = core.frameCount() / 4;
    assert(Math.abs(fps - 59.7275) < 1.5, `${hz} Hz: ${fps} frames a second`);
  }
});

// ---------------- with the game ----------------
const KEY = { A: 1, B: 2, SELECT: 4, START: 8, RIGHT: 16, LEFT: 32, UP: 64, DOWN: 128, R: 256, L: 512 };
const ADDR = { CB2: 0x030030F4, SB1: 0x03005008, SB2: 0x0300500C, STORAGE: 0x03005010, CTRL: 0x03004FE0, PARTY_N: 0x02024029, PARTY: 0x02024284, POCKETS: 0x0203988C };
const CB2 = { OVERWORLD: 0x080565B5, BATTLE: 0x08011101 }, ACT_MENU = 0x0802E439;
// Gen 3 text, enough for names
const CH = {}; 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((c, i) => { CH[0xBB + i] = c; }); 'abcdefghijklmnopqrstuvwxyz'.split('').forEach((c, i) => { CH[0xD5 + i] = c; }); '0123456789'.split('').forEach((c, i) => { CH[0xA1 + i] = c; }); CH[0] = ' ';
const text = b => { let s = ''; for (const c of b) { if (c === 0xFF) break; s += CH[c] || '?'; } return s; };
// A new game up to the starter in Oak's lab (Hardcore, the first starter offered, the name the game suggests): presses
// and waits, in frames, at the console's speed. w = wait, a = mash A, U/D/L/R = walk tiles, t = turn, A/B/S = press.
const NEW_GAME = 'w300|A w120 A w120|A w200|a600|A w90|A S A w120|S w30|A w60 a400|S w20 A w90 a300|w60 R3 U4 w60|A w60|D A w90|A w90|D2 A w90|A w60|tD w10 A w90|tD w6 tD w6 A w60|A w40 A w40 A w60|A w40 A w60|A w60|A w60 A w60|A w60 A w60|A w50 A w50 A w60|A w60|tD w6 tD w6 A w50 A w50 A w50 A w50 A w60 A w60|A w80|A w90|A w90|A w90|tD w6 tD w6 tD w6 tD w6 A w90|tD w6 tD w6 tD w6 A w90|R3 U3 w90|L1 w120|R2 U1 w150|U1 w150|L1 w150|w60|A w60 A w60 A w60 A w60 A w60 A w60|D6 w60|L6 D1 w120|R6 U8 w120|U2 w120|A w60 A w60 A w60 A w60 A w60 A w60 A w60 A w60|w60 A w60 A w60 A w60 A w60 A w60 A w60 A w60 A w60|A w60 A w60 A w60 A w60 A w60 A w60 A w60 A w60|A w60 A w60 A w60 A w60 A w60|A w60 A w60 A w60 A w60 A w60 A w60|D1 R2 tU A w90|A w90|A w120 A w90|tD w6 A w90 A w60 A w60 A w60 A w60|B3 S w20 A w120|A w60 A w60 A w60 A w60 A w60|A w90 A w90|A w90 A w90 A w90|S w40|tD w8 tD w8 tD w8 A w90|A w300 A w60|w400 A w60 B w60';
// then the rival's battle (mash A), out of the lab and up into Route 1's grass
const TO_ROUTE_1 = 'D3 w60 A w60 A w60 A w60 A w60 A w200 B w30 L2 D5 w120 A w60 A w60 A w60 w300 A w120 A w120 A w40 w30 A w60 a2400 a3000 D6 w120 L4 U16 w60';

test('play worker (needs RR_ROM): a catch at 3x with a full party goes to Box 1; the names stay, the game carries on, and Continue on its save reads it all back', async () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM to play it)'); return; }
  const w = workerSandbox();
  await w.send({ type: 'init', canvas: w.canvas });
  await w.send({ type: 'load', rom: fs.readFileSync(ROM).buffer.slice(0), save: null, state: null, patches: { intro: true, text: true } });
  w.send({ type: 'live', on: true });
  w.send({ type: 'run', on: true });
  const core = w.get('core');
  const rd = (a, n) => core.read(a, n), rd32 = a => { const b = rd(a, 4); return (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0; };
  const refresh = () => w.refresh(FRAME_MS);
  const frames = n => { const end = core.frameCount() + n; for (let i = 0; core.frameCount() < end; i++) { refresh(); if (i > 4 * n + 100) throw new Error('the game stopped running'); } };
  const keys = k => w.send({ type: 'keys', keys: k });
  const hold = (k, n) => { keys(k); frames(n); keys(0); };
  const until = (cond, max, what) => { const end = core.frameCount() + max; while (!cond()) { if (core.frameCount() > end) throw new Error('waited too long for ' + what); refresh(); } };
  const play = script => {
    for (const tok of script.split(/[\s|]+/).filter(Boolean)) {
      let m;
      if ((m = /^w(\d+)$/.exec(tok))) frames(+m[1]);
      else if ((m = /^a(\d+)$/.exec(tok))) { for (let f = 0; f < +m[1]; f += 20) { hold(KEY.A, 4); frames(16); } }
      else if ((m = /^([UDLR])(\d*)$/.exec(tok))) { hold({ U: KEY.UP, D: KEY.DOWN, L: KEY.LEFT, R: KEY.RIGHT }[m[1]], 16 * (+m[2] || 1)); frames(4); }
      else if ((m = /^([ABS])(\d*)$/.exec(tok))) { for (let i = 0; i < (+m[2] || 1); i++) { hold({ A: KEY.A, B: KEY.B, S: KEY.START }[m[1]], 5); frames(20); } }
      else if ((m = /^t([UDLR])$/.exec(tok))) { hold({ U: KEY.UP, D: KEY.DOWN, L: KEY.LEFT, R: KEY.RIGHT }[m[1]], 3); frames(8); }
      else throw new Error('bad step ' + tok);
    }
  };

  // the start: Start pressed through the intro and title; the ROM as it is; the PC pointed at
  until(() => w.get('bootFrames') === 0, 3000, 'the main menu');
  assert(rd32(0x080EC81C) === 0x080EC5B9, 'the game runs the ROM unchanged');
  assert(core.frameCount() < 600, `the main menu is up after ${core.frameCount()} frames`);
  assert(rd32(ADDR.STORAGE) >= 0x02000000, 'the game has pointed at its PC boxes');

  play(NEW_GAME);
  play(TO_ROUTE_1);
  const sb1 = rd32(ADDR.SB1), loc = rd(sb1 + 4, 2);
  assert(rd32(ADDR.CB2) === CB2.OVERWORLD && loc[0] === 3 && loc[1] === 19, `on Route 1 (map ${loc[0]}.${loc[1]})`);

  // set up for the test, between frames as the app's own write is: 20 Poké Balls, and the party filled to six with
  // copies of the starter, so the catch goes to the PC
  const e = core.ewram(), t = rd(ADDR.POCKETS + 16, 8), balls = (t[0] | t[1] << 8 | t[2] << 16 | t[3] << 24) - 0x02000000;
  e.set([4, 0, 20, 0], balls);
  for (let k = 1; k < 6; k++) e.copyWithin(ADDR.PARTY - 0x02000000 + 100 * k, ADDR.PARTY - 0x02000000, ADDR.PARTY - 0x02000000 + 100);
  e[ADDR.PARTY_N - 0x02000000] = 6;
  const sb2 = rd32(ADDR.SB2), sp = rd32(ADDR.STORAGE);
  const name = text(rd(sb2, 8)), boxNames = () => Array.from({ length: 14 }, (_, i) => text(rd(sp + 0x8344 + 9 * i, 9)));
  const before = boxNames();
  assert(name.length >= 1 && !/\?/.test(name), `the player's name reads "${name}"`);
  assert(before.every((n, i) => n === 'Box' + (i + 1)), 'the PC boxes are named ' + before.join(', '));
  const inBox = () => { const b = rd(sp + 4, 30 * 80); let n = 0; for (let s = 0; s < 30; s++) if (b[80 * s] | b[80 * s + 1] | b[80 * s + 2] | b[80 * s + 3]) n++; return n; };
  assert(inBox() === 0, 'Box 1 starts empty');

  // at 3x: walk the grass until a wild Pokémon, throw balls (L) until it's caught, say no to a nickname
  w.send({ type: 'speed', speed: 3 });
  for (let i = 0; rd32(ADDR.CB2) !== CB2.BATTLE; i++) {
    if (i > 300) throw new Error('no wild Pokémon');
    hold(i & 1 ? KEY.DOWN : KEY.UP, 12); frames(9);
  }
  // A on "A wild ... appeared!" until the battle menu takes input (checked before each press, so A never picks Fight)
  until(() => { const at = rd32(ADDR.CTRL) === ACT_MENU; keys(!at && core.frameCount() % 30 < 3 ? KEY.A : 0); return at; }, 3000, 'the battle menu');
  keys(0);
  let throws = 0;
  while (rd32(ADDR.CTRL) === ACT_MENU) {
    if (++throws > 25) throw new Error('could not catch it');
    hold(KEY.L, 6); frames(30);
    const end = core.frameCount() + 2400;
    while (rd32(ADDR.CTRL) !== ACT_MENU && rd32(ADDR.CB2) === CB2.BATTLE && core.frameCount() < end) { if (core.frameCount() % 60 < 3 && inBox()) break; refresh(); }
    if (inBox()) break;
  }
  until(() => { if (core.frameCount() % 24 < 3) keys(KEY.B); else keys(0); return rd32(ADDR.CB2) === CB2.OVERWORLD; }, 6000, 'the overworld after the catch');
  keys(0); frames(60);

  assert(text(rd(rd32(ADDR.SB2), 8)) === name, 'the player\'s name is the same');
  assert(rd32(ADDR.STORAGE) === sp, 'the PC is where it was');
  assert(boxNames().join() === before.join(), 'the box names are the same: ' + boxNames().join(', '));
  assert(inBox() === 1, `the Pokémon went to Box 1 (${inBox()} there)`);
  assert(rd32(ADDR.CB2) === CB2.OVERWORLD, 'the game is back on the map');
  const px = core.screen(new Uint8Array(240 * 160 * 4)), colours = new Set(new Uint32Array(px.buffer));
  assert(colours.size > 16, `the screen shows ${colours.size} colours`);

  // an in-game save (Start, Save, yes, overwrite); then that save in a fresh game thread, through the title to
  // Continue: the PC is read back in with the Pokémon in Box 1 and the same names
  const caught = rd32(sp + 4);
  w.box.posted.length = 0;
  hold(KEY.START, 6); frames(45);
  hold(KEY.A, 6); frames(90); hold(KEY.A, 6); frames(240); hold(KEY.A, 6);
  until(() => w.box.posted.some(m => m.type === 'saved'), 6000, 'the save');
  const savedBytes = new Uint8Array(w.box.posted.filter(m => m.type === 'saved').pop().save);
  assert(!w.box.posted.some(m => m.type === 'error'), 'no errors');
  const saved = SR.read(savedBytes);
  assert(saved.party.length === 6, `the save has ${saved.party.length} in the party`);

  const w2 = workerSandbox();
  await w2.send({ type: 'init', canvas: w2.canvas });
  await w2.send({ type: 'load', rom: fs.readFileSync(ROM).buffer.slice(0), save: savedBytes.buffer.slice(0), state: null, patches: { intro: true, text: true } });
  w2.send({ type: 'run', on: true });
  const c2 = w2.get('core'), rd2 = a => { const b = c2.read(a, 4); return (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0; };
  for (let i = 0; w2.get('bootFrames') > 0; i++) { if (i > 3000) throw new Error('no main menu'); w2.refresh(FRAME_MS); }
  for (let i = 0; i < 90; i++) w2.refresh(FRAME_MS);
  w2.send({ type: 'keys', keys: KEY.A }); for (let i = 0; i < 6; i++) w2.refresh(FRAME_MS); w2.send({ type: 'keys', keys: 0 });
  for (let i = 0; rd2(ADDR.CB2) !== CB2.OVERWORLD; i++) { if (i > 2000) throw new Error('Continue did not reach the map'); w2.refresh(FRAME_MS); }
  const sp2 = rd2(ADDR.STORAGE);
  assert(text(c2.read(rd2(ADDR.SB2), 8)) === name, 'after Continue the player\'s name is the same');
  assert(Array.from({ length: 14 }, (_, i) => text(c2.read(sp2 + 0x8344 + 9 * i, 9))).join() === before.join(), 'after Continue the box names are the same');
  assert(rd2(sp2 + 4) === caught, 'after Continue the caught Pokémon is in Box 1');
  assert(!w2.box.posted.some(m => m.type === 'error'), 'no errors after Continue');
});
