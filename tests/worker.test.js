// The Play screen's game thread (app/emu/play-worker.js), run in Node with a fake screen and clock: how fast-forward
// is paced, and, with RR_ROM set to a Radical Red 4.1 ROM, the start pressed through the title and a whole new game up
// to a catch at 3x with a full party, the Pokémon going to the PC, an in-game save after it and that save continued;
// then the damage the v42-v45 intro skip did to the PC, made the way it was made, found and repaired from a save and
// from a resume point, the boxed Pokémon brought back from the good save, and another full-party catch going to the
// PC. Nothing of the game is in the repository: the test plays from the ROM alone.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, SR, D, E } = require('./lib');
const PCM = require('../app/emu/pc.js');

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
  box.importScripts = (...files) => { for (const f of files) vm.runInContext(fs.readFileSync(path.join(EMU, f), 'utf8'), ctx, { filename: f }); };
  box.requestAnimationFrame = cb => { box.raf.push(cb); return box.raf.length; };
  box.postMessage = m => { if (m && ['saved', 'loaded', 'error', 'note', 'ready', 'pc', 'pcRestored', 'pilot', 'natured'].includes(m.type)) box.posted.push(m); };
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

test('v175 play worker: the party set-up and its Rare Candies run at 5x whatever the speed, drawn as they go; an evolution shows four pictures a second', async () => {
  for (const hz of [60, 120]) for (const speed of [1, 3]) for (const kind of ['party', 'candy', 'forget', 'move', 'evolving']) {
    const w = workerSandbox(); await w.send({ type: 'init', canvas: w.canvas });
    const core = fakeCore(), skips = []; core.skipFrames = n => { if (skips[skips.length - 1] !== n) skips.push(n); };
    if (kind === 'evolving') core.read = (a, l) => { const b = new Uint8Array(l); if (a === 0x030030F4 && l === 4) b.set([0x11, 0xE7, 0x0C, 0x08]); return b; };
    w.set('core', core); w.get('pilotKeys = () => 0'); w.send({ type: 'speed', speed }); w.send({ type: 'run', on: true });
    const secs = n => { const f = core.frameCount(), p = w.box.presents; for (let i = 0; i < n * hz; i++) w.refresh(1000 / hz); return [(core.frameCount() - f) / n / 59.7275, (w.box.presents - p) / n]; };
    secs(1);
    w.get(`pilot = { id: 1, goal: { kind: '${kind === 'evolving' ? 'candy' : kind}' } }`);
    const [ran, shown] = secs(4), at = `${kind} at ${hz} Hz, ${speed}x: ${ran.toFixed(2)}x, ${shown} pictures`;
    if (kind === 'move') { assert(Math.abs(ran / speed - 1) < 0.05 && !skips.includes(4), `a battle keeps its speed: ${at}`); continue; }
    assert(Math.abs(ran / 5 - 1) < 0.03, at);
    assert(kind === 'evolving' ? shown >= 3 && shown <= 5 : shown > 50, at);
    assert(skips[skips.length - 1] === 4, 'the frames in between are not drawn');
    w.get('pilot = null'); const [after] = secs(2);
    assert(Math.abs(after / speed - 1) < 0.07 && skips[skips.length - 1] === 0, `its own speed again once it is over: ${after}`);
  }
});
test('v175 play worker: a device too slow for 5x sets the party up as fast as it can, and still shows it', async () => {
  for (const [ms, least] of [[5, 2.7], [8, 1.9]]) {
    const w = workerSandbox(); await w.send({ type: 'init', canvas: w.canvas });
    const core = fakeCore(), f = core.frame; core.frame = () => { f(); w.box.clock += ms; };
    w.set('core', core); w.get('pilotKeys = () => 0'); w.send({ type: 'run', on: true });
    w.get(`pilot = { id: 1, goal: { kind: 'party' } }`);
    const t0 = w.box.clock; let p = 0; while (w.box.clock - t0 < 4000) { w.refresh(1000 / 60 - w.box.clock % (1000 / 60)); p++; }
    const x = core.frameCount() / ((w.box.clock - t0) / 1000) / 59.7275, pics = w.box.presents / 4;
    assert(x > least && x < 1000 / 59.7275 / ms + 0.1 && pics >= 14, `${ms} ms a frame: ${x.toFixed(2)}x, ${pics} pictures a second`);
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

test('play worker: each of its top-level names is declared once (a second function of the same name replaces the first)', () => {
  const src = fs.readFileSync(path.join(EMU, 'play-worker.js'), 'utf8');
  const names = [...src.matchAll(/^(?:async )?(?:function\*? |const |let |var )([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
  const twice = names.filter((n, i) => names.indexOf(n) !== i);
  assert(names.length > 20 && !twice.length, 'declared twice: ' + twice.join(', '));
});
test('play worker: says its version, the same as the page\'s', async () => {
  const w = workerSandbox();
  await w.send({ type: 'init', canvas: w.canvas });
  const ready = w.box.posted.find(m => m.type === 'ready');
  const page = /APP_VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, '../app/play.js'), 'utf8'));
  assert(ready && page && ready.version === page[1], `the game thread says ${ready && ready.version}, the page ${page && page[1]}`);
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

/** Plays a game thread from the test: frames at the console's pace, buttons held for some frames, waits, and the
 *  token scripts above. */
function driver(w) {
  const core = w.get('core');
  const rd = (a, n) => core.read(a, n), rd32 = a => { const b = rd(a, 4); return (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0; };
  const refresh = () => w.refresh(FRAME_MS);
  const frames = n => { const end = core.frameCount() + n; for (let i = 0; core.frameCount() < end; i++) { refresh(); if (i > 4 * n + 100) throw new Error('the game stopped running'); } };
  const keys = k => w.send({ type: 'keys', keys: k });
  // (v120) the game thread lets go of a button not confirmed for 0.7 s: confirmed while it's held, as the page does
  const hold = (k, n) => { keys(k); for (; n > 8; n -= 8) { frames(8); w.send({ type: 'keys', keys: k, beat: true }); } frames(n); keys(0); };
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
  // Box 1's Pokémon (58 bytes each, CFRU's packed form) and the 25 box names, read the way pc.js lays them out
  const inBox = () => { const b = rd(PCM.LAYOUT.box[0], 30 * PCM.MON); let n = 0; for (let s = 0; s < 30; s++) if (b[PCM.MON * s] | b[PCM.MON * s + 1] | b[PCM.MON * s + 2] | b[PCM.MON * s + 3]) n++; return n; };
  const boxNames = () => PCM.LAYOUT.name.map(a => text(rd(a, 9)));
  const pc = () => PCM.check(rd, PCM.LAYOUT);
  return { core, rd, rd32, refresh, frames, keys, hold, until, play, inBox, boxNames, pc };
}
/** At 3x: walk the grass until a wild Pokémon, throw balls (L) until it's caught (one more in Box 1), say no to a
 *  nickname and come back to the map. */
function catchToPC(w, d) {
  const { core, rd32, frames, keys, hold, until, refresh, inBox } = d;
  const had = inBox();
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
    // the starter at full HP before each throw: a wild Pokémon that broke out of ball after ball could knock it out, and the
    // catch then ended in running away with nothing in the box
    { const e = core.ewram(), at = 0x02023BE4 - 0x02000000; e[at + 0x28] = e[at + 0x2C]; e[at + 0x29] = e[at + 0x2D]; }
    hold(KEY.L, 6); frames(30);
    const end = core.frameCount() + 2400;
    while (rd32(ADDR.CTRL) !== ACT_MENU && rd32(ADDR.CB2) === CB2.BATTLE && core.frameCount() < end) { if (core.frameCount() % 60 < 3 && inBox() > had) break; refresh(); }
    if (inBox() > had) break;
  }
  until(() => { if (core.frameCount() % 24 < 3) keys(KEY.B); else keys(0); return rd32(ADDR.CB2) === CB2.OVERWORLD; }, 6000, 'the overworld after the catch');
  keys(0); frames(60);
  w.send({ type: 'speed', speed: 1 });
}
const screenColours = core => new Set(new Uint32Array(core.screen(new Uint8Array(240 * 160 * 4)).buffer)).size;
const BOX_NAMES = Array.from({ length: 25 }, (_, i) => 'Box' + (i + 1)).join();

test('play worker (needs RR_ROM): a catch at 3x with a full party goes to Box 1; the names stay, the game carries on, and Continue on its save reads it all back; a PC damaged the v42-v45 way is repaired from a save and from a resume point, its Pokémon brought back, and the next catch goes to the PC', async () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM to play it)'); return; }
  const w = workerSandbox();
  await w.send({ type: 'init', canvas: w.canvas });
  await w.send({ type: 'load', rom: fs.readFileSync(ROM).buffer.slice(0), save: null, state: null, patches: { intro: true, text: true } });
  w.send({ type: 'live', on: true });
  w.send({ type: 'run', on: true });
  const d = driver(w), { core, rd, rd32, frames, hold, until, play, inBox, boxNames } = d;

  // the start: Start pressed through the intro and title; the ROM as it is; the PC pointed at
  until(() => w.get('bootFrames') === 0, 3000, 'the main menu');
  assert(rd32(0x080EC81C) === 0x080EC5B9, 'the game runs the ROM unchanged');
  assert(core.frameCount() < 600, `the main menu is up after ${core.frameCount()} frames`);
  assert(rd32(ADDR.STORAGE) >= 0x02000000, 'the game has pointed at its PC boxes');

  play(NEW_GAME);
  play(TO_ROUTE_1);
  const sb1 = rd32(ADDR.SB1), loc = rd(sb1 + 4, 2);
  assert(rd32(ADDR.CB2) === CB2.OVERWORLD && loc[0] === 3 && loc[1] === 19, `on Route 1 (map ${loc[0]}.${loc[1]})`);
  const firstCheck = w.box.posted.find(m => m.type === 'pc');
  assert(firstCheck && !firstCheck.fixed, 'a new game\'s PC is checked and left alone');
  // v138: a new game's TM Case reads as empty (not as one that can't be read), and a TM put in it is seen at once
  assert(JSON.stringify(w.get('tmCaseIds()')) === '[]', 'the TM Case is empty: ' + JSON.stringify(w.get('tmCaseIds()')));
  {
    const e0 = core.ewram(), tm = +Object.keys(D.items).find(k => D.items[k].n === 'TM44'), at = rd32(ADDR.POCKETS + 8 * 3) - 0x02000000, was = Array.from(e0.slice(at, at + 4));
    e0.set([tm & 0xFF, tm >> 8, 1, 0], at);
    assert(w.get('tmCaseIds()').join() === String(tm), 'TM44 in it');
    e0.set(was, at);
  }

  // v55: Rare Candies up to a level, pressed by the game thread from the map (Start, Bag, the Items pocket, Rare Candy,
  // Use, the starter, again, then back out to the map), each candy checked by the level; 5 put in the bag for it
  {
    const e0 = core.ewram(), items = rd32(ADDR.POCKETS) - 0x02000000;
    let at = 0; while (e0[items + 4 * at] | e0[items + 4 * at + 1] << 8) at++;
    for (let k = 0; k < 8; k++) e0.set([13 + k, 0, 1, 0], items + 4 * at++);   // eight other items first: the candies are below the bag's first screen
    e0.set([0x44, 0, 5, 0], items + 4 * at);
    const pid = rd32(ADDR.PARTY), lv0 = rd(ADDR.PARTY + 84, 1)[0], to = lv0 + 3;
    const cur0 = rd(0x020370F4, 1)[0];   // the Start menu's cursor, put back after
    w.box.posted.length = 0;
    w.send({ type: 'speed', speed: 3 });
    w.send({ type: 'pilot', id: 77, goal: { kind: 'candy', pid, to, stopAt: false, evo: true } });
    until(() => w.box.posted.some(m => m.type === 'pilot'), 60 * 240, 'the Rare Candies');
    const r = w.box.posted.find(m => m.type === 'pilot'), lv1 = rd(ADDR.PARTY + 84, 1)[0], left = e0[items + 4 * at + 2];
    assert(r.ok && (r.why === 'done' || r.why === 'prompt'), `the candies went in (${r.why}, after ${r.presses} presses)`);
    const menu = () => { const b = rd(0x03005090, 640); for (let i = 0; i < 16; i++) if (b[40 * i + 4] && rd32(0x03005090 + 40 * i) === 0x0806F1F1) return true; return false; };
    assert(r.why !== 'done' || (lv1 === to && rd32(ADDR.CB2) === CB2.OVERWORLD && !menu()), `to Lv ${to} and back on the map with the Start menu closed (Lv ${lv1})`);
    assert(r.why !== 'done' || rd(0x020370F4, 1)[0] === cur0, `the Start menu's cursor is back where it was (${cur0})`);
    assert(lv1 > lv0 && 5 - left === lv1 - lv0 && r.used === lv1 - lv0, `one candy a level: Lv ${lv0} -> ${lv1}, ${5 - left} used`);
    w.send({ type: 'speed', speed: 1 });
    if (r.why === 'prompt') { for (let i = 0; i < 40 && rd32(ADDR.CB2) !== CB2.OVERWORLD; i++) { hold(KEY.B, 4); frames(30); } }
  }

  // v56: the party set up in the game: a second Pokémon (the starter's copy, its own personality); a Nugget (Items) and
  // an Oran Berry (the Berry Pouch) given, the Nugget switched over to the other (the berry goes back), an item not in
  // the bag skipped, the two switched, an item taken; each checked in the game
  {
    let e0 = core.ewram(); const P = ADDR.PARTY - 0x02000000, pocket = k => rd32(ADDR.POCKETS + 8 * k) - 0x02000000;   // (v159) and again after each set-up: keeping the machine before a step can grow the core's memory
    e0.copyWithin(P + 100, P, P + 100); e0[P + 100] ^= 0x5A; e0[ADDR.PARTY_N - 0x02000000] = 2;
    const put = (k, id, n) => { const b = pocket(k); let i = 0; while (e0[b + 4 * i] | e0[b + 4 * i + 1] << 8) { if ((e0[b + 4 * i] | e0[b + 4 * i + 1] << 8) === id) return; i++; } e0.set([id & 255, id >> 8, n, 0], b + 4 * i); };
    put(0, 110, 2); put(4, 139, 3); put(1, 365, 1);   // 2 Nuggets, 3 Oran Berries, the Berry Pouch
    const count = (k, id) => { const b = pocket(k); for (let i = 0; e0[b + 4 * i] | e0[b + 4 * i + 1] << 8; i++) if ((e0[b + 4 * i] | e0[b + 4 * i + 1] << 8) === id) return e0[b + 4 * i + 2]; return 0; };
    const oran0 = count(4, 139), held = s => rd(ADDR.PARTY + 100 * s + 34, 2), item = s => held(s)[0] | held(s)[1] << 8;
    const p0 = rd32(ADDR.PARTY), p1 = rd32(ADDR.PARTY + 100), cur0 = rd(0x020370F4, 1)[0];
    e0[P + 34] = 0; e0[P + 35] = 0; e0[P + 134] = 0; e0[P + 135] = 0;
    w.box.posted.length = 0;
    w.send({ type: 'speed', speed: 3 });
    w.send({ type: 'pilot', id: 78, goal: { kind: 'party', steps: [{ op: 'give', pid: p0, item: 139 }, { op: 'give', pid: p1, item: 110 }, { op: 'give', pid: p0, item: 110 },
      { op: 'give', pid: p1, item: 300 }, { op: 'swap', pid: p0, with: p1 }, { op: 'take', pid: p1 }] } });
    until(() => w.box.posted.some(m => m.type === 'pilot'), 60 * 240, 'the party set-up'); e0 = core.ewram();
    w.send({ type: 'speed', speed: 1 });
    const r = w.box.posted.find(m => m.type === 'pilot');
    assert(r.ok && r.why === 'done' && r.done === 5 && JSON.stringify(r.missed) === '[300]', 'five changes, the missing item skipped: ' + JSON.stringify(r));
    assert(rd32(ADDR.PARTY) === p1 && rd32(ADDR.PARTY + 100) === p0, 'the two switched');
    assert(item(0) === 0 && item(1) === 110, `the first holds nothing, the second the Nugget (${item(0)}, ${item(1)})`);
    assert(count(4, 139) === oran0 && count(0, 110) === 1, `the berry went back to the pouch (${count(4, 139)} of ${oran0}); the Nugget taken is back in the bag (${count(0, 110)})`);
    const menu = () => { const b = rd(0x03005090, 640); for (let i = 0; i < 16; i++) if (b[40 * i + 4] && rd32(0x03005090 + 40 * i) === 0x0806F1F1) return true; return false; };
    assert(rd32(ADDR.CB2) === CB2.OVERWORLD && !menu() && rd(0x020370F4, 1)[0] === cur0, 'back on the map, the Start menu closed, its cursor where it was');
    e0[ADDR.PARTY_N - 0x02000000] = 1;   // as it was: the starter alone (now the copy, the same Pokémon)
  }

  // v57: the PC from anywhere (Start, Right, PC): a second Pokémon put in Box 1 and taken out again, each checked in
  // the game; then back on the map with the Start menu closed on its first page
  {
    let e0 = core.ewram(); const P = ADDR.PARTY - 0x02000000, box1 = PCM.LAYOUT.box[0];
    // the second page needs the Pokédex (flag 0x829, in the save's flags at 0xEE0) and flag 0x91E (Radical Red's own,
    // from 0x0203B174 for flags 0x900 on); this new game has neither yet
    const F1 = rd32(0x03005008) + 0xEE0 + (0x829 >> 3) - 0x02000000, F2 = 0x0203B174 + (0x1E >> 3) - 0x02000000, f0 = [e0[F1], e0[F2]];
    e0[F1] |= 1 << (0x829 & 7); e0[F2] |= 1 << (0x91E & 7);
    e0.copyWithin(P + 100, P, P + 100); e0[P + 100] ^= 0x33; e0[ADDR.PARTY_N - 0x02000000] = 2;
    const p1 = rd32(ADDR.PARTY + 100), cur0 = rd(0x020370F4, 1)[0];
    const inParty = pid => [0, 1, 2, 3, 4, 5].some(s => rd32(ADDR.PARTY + 100 * s) === pid);
    const run = (id, steps) => {
      w.box.posted.length = 0;
      w.send({ type: 'speed', speed: 3 });
      w.send({ type: 'pilot', id, goal: { kind: 'party', steps } });
      until(() => w.box.posted.some(m => m.type === 'pilot'), 60 * 240, 'the PC'); e0 = core.ewram();
      w.send({ type: 'speed', speed: 1 });
      return w.box.posted.find(m => m.type === 'pilot');
    };
    let r = run(79, [{ op: 'deposit', pid: p1 }]);
    assert(r.ok && r.why === 'done' && r.done === 1, 'the deposit: ' + JSON.stringify(r));
    assert(!inParty(p1) && rd32(box1) === p1 && rd(ADDR.PARTY_N, 1)[0] === 1, 'it went to Box 1, the party is one again');
    const menu = () => { const b = rd(0x03005090, 640); for (let i = 0; i < 16; i++) if (b[40 * i + 4] && rd32(0x03005090 + 40 * i) === 0x0806F1F1) return true; return false; };
    assert(rd32(ADDR.CB2) === CB2.OVERWORLD && !menu() && rd(0x0203E054, 1)[0] === 0 && rd(0x020370F4, 1)[0] === cur0, 'back on the map, the Start menu closed on its first page, its cursor where it was');
    r = run(80, [{ op: 'withdraw', pid: p1 }]);
    assert(r.ok && r.why === 'done' && r.done === 1, 'the withdrawal: ' + JSON.stringify(r));
    assert(rd32(ADDR.PARTY + 100) === p1 && rd(ADDR.PARTY_N, 1)[0] === 2 && !rd32(box1), 'it\'s back in the party, Box 1 empty again');
    r = run(81, [{ op: 'withdraw', pid: p1 }, { op: 'deposit', pid: 0x12345678 }]);
    assert(!r.ok && r.why === 'nomon' && r.done === 1, 'one already so, one not in the game: ' + JSON.stringify(r));
    e0[ADDR.PARTY_N - 0x02000000] = 1; e0[F1] = f0[0]; e0[F2] = f0[1];   // as it was (the Start menu without the Pokédex: Save fourth)
  }

  // v98: a set-up as the Coach sends one for a full party with three to swap (dep, wd, dep, wd, dep, wd), then a swap
  // with the Pokémon that came out last. In the PC the party's count is only set on the way out, so that swap used to
  // stop the set-up ('nomon'); and a scene at the start (the player locked) used to spend its Start presses in a second
  // and a half ('busy'). Now it waits for the scene and finds the party slot by slot.
  {
    let e0 = core.ewram(); const P = ADDR.PARTY - 0x02000000;
    const F1 = rd32(0x03005008) + 0xEE0 + (0x829 >> 3) - 0x02000000, F2 = 0x0203B174 + (0x1E >> 3) - 0x02000000, f0 = [e0[F1], e0[F2]];
    e0[F1] |= 1 << (0x829 & 7); e0[F2] |= 1 << (0x91E & 7);
    const fill = salt => { for (let k = 1; k < 6; k++) { e0.copyWithin(P + 100 * k, P, P + 100); e0[P + 100 * k] ^= salt + k; } e0[ADDR.PARTY_N - 0x02000000] = 6; };
    const party = () => [0, 1, 2, 3, 4, 5].map(s => rd32(ADDR.PARTY + 100 * s));
    // scene: frames the player is held (the script engine's lock, 0x03000F9C, set before the goal and let go after)
    const run = (id, steps, scene) => {
      w.box.posted.length = 0;
      w.send({ type: 'speed', speed: 3 });
      let free = scene ? core.frameCount() + scene : 0;
      if (scene) core.iwram()[0xF9C] = 1;
      w.send({ type: 'pilot', id, goal: { kind: 'party', steps } });
      until(() => { if (free && core.frameCount() >= free) { core.iwram()[0xF9C] = 0; free = 0; } return w.box.posted.some(m => m.type === 'pilot'); }, 60 * 240, 'the set-up');
      w.send({ type: 'speed', speed: 1 });
      return w.box.posted.find(m => m.type === 'pilot');
    };
    fill(0x40);
    const boxed = party().slice(3);
    let r = run(82, boxed.map(pid => ({ op: 'deposit', pid })));   // three in the PC to take out again below
    assert(r.ok && r.why === 'done' && r.done === 3, 'three put in the PC: ' + JSON.stringify(r));
    fill(0x70);
    const p0 = party();
    const steps = [{ op: 'deposit', pid: p0[5] }, { op: 'withdraw', pid: boxed[0] }, { op: 'deposit', pid: p0[4] }, { op: 'withdraw', pid: boxed[1] },
      { op: 'deposit', pid: p0[3] }, { op: 'withdraw', pid: boxed[2] }, { op: 'swap', pid: p0[0], with: boxed[2] }];
    r = run(83, steps);
    assert(r.ok && r.why === 'done' && r.done === steps.length, 'all seven, the swap with the last one out of the PC too: ' + JSON.stringify(r));
    const p1 = party();
    assert(p1[0] === boxed[2] && p1.includes(boxed[0]) && p1.includes(boxed[1]) && p1.includes(p0[0]) && !p1.includes(p0[3]) && !p1.includes(p0[4]) && !p1.includes(p0[5]) && rd(ADDR.PARTY_N, 1)[0] === 6,
      'the three out of the PC, the last one now first: ' + p1.map(x => x.toString(16)).join(' '));
    // the other way round, with a scene holding the player for 600 frames first
    const back = [{ op: 'deposit', pid: boxed[0] }, { op: 'withdraw', pid: p0[3] }, { op: 'deposit', pid: boxed[1] }, { op: 'withdraw', pid: p0[4] },
      { op: 'deposit', pid: boxed[2] }, { op: 'withdraw', pid: p0[5] }, { op: 'swap', pid: p1[1], with: p0[5] }];
    const f0r = core.frameCount();
    r = run(84, back, 600);
    assert(r.ok && r.why === 'done' && r.done === back.length, 'it waited for the scene, then did all seven: ' + JSON.stringify(r));
    assert(core.frameCount() - f0r > 600, `it took longer than the scene (${core.frameCount() - f0r} frames)`);
    const p2 = party();
    assert([p0[0], p0[3], p0[4], p0[5]].every(x => p2.includes(x)) && !boxed.some(x => p2.includes(x)) && p2[0] === p0[5] && p2[5] === p1[1],
      'the first three back, the swap made (deposits close the gaps, so the one swapped was first by then): ' + [p1, p2].map(a => a.map(x => x.toString(16)).join(' ')).join(' / '));
    // as it was: the starter alone, the PC's three back out of the way (Box 1 cleared), the flags put back
    for (let s = 0; s < 30; s++) e0.fill(0, PCM.LAYOUT.box[0] + PCM.MON * s - 0x02000000, PCM.LAYOUT.box[0] + PCM.MON * (s + 1) - 0x02000000);
    e0.copyWithin(P, P + 100 * p2.indexOf(p0[0]), P + 100 * p2.indexOf(p0[0]) + 100);
    for (let k = 1; k < 6; k++) e0.fill(0, P + 100 * k, P + 100 * (k + 1));
    e0[ADDR.PARTY_N - 0x02000000] = 1; e0[F1] = f0[0]; e0[F2] = f0[1];
  }

  // v98: moves back from the Move Relearner, from the party menu (the Pokémon -> Move Relearn, which Radical Red shows
  // once its own flag 0x1049 is set: the trial in Cerulean won). Before that every relearn is skipped ('locked'); after
  // it, the starter at Lv 30 gets two moves into free slots, one over a named move (the summary screen picks it), and a
  // move not in the relearner's list is skipped ('nolist'); each checked in the party data, then back on the map
  {
    let e0 = core.ewram(); const P = ADDR.PARTY - 0x02000000, FR = 0x0203B174 + (0x749 >> 3) - 0x02000000, fr0 = e0[FR];
    const was = e0.slice(P, P + 100), pid = rd32(ADDR.PARTY), sp = rd(ADDR.PARTY + 32, 2), species = sp[0] | sp[1] << 8;
    const moves = () => [0, 1, 2, 3].map(k => { const b = rd(ADDR.PARTY + 44 + 2 * k, 2); return b[0] | b[1] << 8; });
    const run = (id, steps) => {
      w.box.posted.length = 0;
      w.send({ type: 'speed', speed: 3 });
      w.send({ type: 'pilot', id, goal: { kind: 'party', steps } });
      until(() => w.box.posted.some(m => m.type === 'pilot'), 60 * 240, 'the relearns'); e0 = core.ewram();
      w.send({ type: 'speed', speed: 1 });
      return w.box.posted.find(m => m.type === 'pilot');
    };
    // a level with moves to relearn, its experience to match (the summary screen that picks the move to forget never
    // finishes opening on a Pokémon whose experience is under its level)
    const x30 = SR.expFor((E.sp(species) || {}).gr, 30);
    e0[P + 84] = 30; e0.set([x30 & 255, x30 >> 8 & 255, x30 >> 16 & 255, 0], P + 36);
    e0.fill(0, P + 48, P + 52);   // two moves known, two slots free
    const known = moves(), L = D.learn[species] || { l: [] };
    const can = [...new Set(L.l.filter(([l, id]) => l >= 2 && l <= 30 && !known.includes(id)).map(([, id]) => id))];
    const bad = [33, 45, 1, 10, 52].find(id => !known.includes(id) && !L.l.some(([, x]) => x === id));
    assert(known[0] && known[1] && can.length >= 3 && bad, `the starter (species ${species}) knows ${known.join(',')} and can relearn ${can.join(',')}`);
    let r = run(85, [{ op: 'relearn', pid, move: can[0], forget: null, keep: [] }, { op: 'relearn', pid, move: can[1], forget: null, keep: [] }]);
    assert(r.ok && r.why === 'done' && r.done === 0 && r.nolearn.length === 2 && r.nolearn.every(x => x.why === 'locked'), 'no Move Relearn in the menu yet: both skipped: ' + JSON.stringify(r));
    assert(moves().join() === known.join(), 'its moves as they were');
    e0[FR] |= 1 << (0x749 & 7);
    const cur0 = rd(0x020370F4, 1)[0];
    const steps = [{ op: 'relearn', pid, move: can[0], forget: null, keep: [] }, { op: 'relearn', pid, move: bad, forget: known[0], keep: [] },
      { op: 'relearn', pid, move: can[1], forget: null, keep: [] }, { op: 'relearn', pid, move: can[2], forget: known[1], keep: [] }];
    r = run(86, steps);
    assert(r.ok && r.why === 'done' && r.done === 3 && r.nolearn.length === 1 && r.nolearn[0].move === bad && r.nolearn[0].why === 'nolist', 'three taught, the one not in its list skipped: ' + JSON.stringify(r));
    assert(moves().join() === [known[0], can[2], can[0], can[1]].join(), `two into the free slots, one over ${known[1]}: ${moves().join(',')}`);
    const menu = () => { const b = rd(0x03005090, 640); for (let i = 0; i < 16; i++) if (b[40 * i + 4] && rd32(0x03005090 + 40 * i) === 0x0806F1F1) return true; return false; };
    assert(rd32(ADDR.CB2) === CB2.OVERWORLD && !menu() && rd(0x020370F4, 1)[0] === cur0, `back on the map, the Start menu closed, its cursor where it was (${rd32(ADDR.CB2).toString(16)}, ${menu()}, ${rd(0x020370F4, 1)[0]} for ${cur0})`);
    e0.set(was, P); e0[FR] = fr0;   // as it was
  }

  // v119, v125: TMs taught from the TM Case (Start, Bag, Key Items, TM Case, the TM, Use, the Pokémon) in one set-up with
  // two in the party: one over a named move, one over the first move not in `keep`, one to the second Pokémon; a move
  // Hardcore bans is refused by the game ("Not Able!") and skipped ('tmodd'), a TM not in the case is skipped ('notm');
  // the held items stay, the TMs aren't used up, and the game is back on the map
  {
    let e0 = core.ewram(); const P = ADDR.PARTY - 0x02000000, pocket = k => rd32(ADDR.POCKETS + 8 * k) - 0x02000000;
    const was = e0.slice(P, P + 200), bag = [1, 3].map(k => [pocket(k), e0.slice(pocket(k), pocket(k) + 4 * 60)]);
    const sp = rd(ADDR.PARTY + 32, 2), species = sp[0] | sp[1] << 8;
    const itemOf = t => +Object.keys(D.items).find(id => D.items[id].n === (t < 120 ? 'TM' + String(t + 1).padStart(2, '0') : 'HM' + String(t - 119).padStart(2, '0')));
    const known = [33, 45, 75, 77], tms = D.learn[species].t.filter(t => itemOf(t) && !known.includes(D.tms[t]) && !D.bans.cond.includes(D.tms[t]));
    const ok = tms.filter(t => !D.bans.moves.includes(D.tms[t])), no = tms.filter(t => D.bans.moves.includes(D.tms[t]));
    assert(ok.length >= 4 && no.length, `the starter (species ${species}) can learn ${ok.length} TMs, and ${no.length} that Hardcore bans`);
    const put = (k, id) => { const b = pocket(k); let i = 0; while (e0[b + 4 * i] | e0[b + 4 * i + 1] << 8) i++; e0.set([id & 255, id >> 8, 1, 0], b + 4 * i); };
    put(1, 364); for (const t of [...ok.slice(0, 3), no[0], ...ok.slice(4, 9)]) put(3, itemOf(t));   // every one but ok[3]
    known.forEach((m, k) => { e0.set([m & 255, m >> 8], P + 44 + 2 * k); e0[P + 52 + k] = 5; });
    e0.copyWithin(P + 100, P, P + 100); e0[P + 100] ^= 0x5A; e0[ADDR.PARTY_N - 0x02000000] = 2;
    e0.set([139, 0], P + 34); e0.set([110, 0], P + 134);   // an Oran Berry and a Nugget held
    const p0 = rd32(ADDR.PARTY), p1 = rd32(ADDR.PARTY + 100), cur0 = rd(0x020370F4, 1)[0], tmBag = () => Array.from(rd(pocket(3) + 0x02000000, 4 * 12)).join(), bag0 = tmBag();
    const moves = s => [0, 1, 2, 3].map(k => { const b = rd(ADDR.PARTY + 100 * s + 44 + 2 * k, 2); return b[0] | b[1] << 8; }), mv = t => D.tms[t];
    const tm = (pid, t, forget, keep) => ({ op: 'tm', pid, move: mv(t), item: itemOf(t), forget, keep: keep || [] });
    w.box.posted.length = 0;
    w.send({ type: 'speed', speed: 3 });
    w.send({ type: 'pilot', id: 87, goal: { kind: 'party', steps: [tm(p0, ok[2], 45), tm(p0, no[0], 33), tm(p1, ok[1], 77), tm(p0, ok[3], 33), tm(p0, ok[0], null, [33, mv(ok[2]), 77])] } });
    until(() => w.box.posted.some(m => m.type === 'pilot'), 60 * 240, 'the TMs'); e0 = core.ewram();
    w.send({ type: 'speed', speed: 1 });
    const r = w.box.posted.find(m => m.type === 'pilot');
    assert(r.ok && r.why === 'done' && r.done === 3 && r.nolearn.map(x => x.move + x.why).join() === `${mv(no[0])}tmodd,${mv(ok[3])}notm`, 'three taught, the banned one and the one not in the case skipped: ' + JSON.stringify(r));
    assert(moves(0).join() === [33, mv(ok[2]), mv(ok[0]), 77].join() && moves(1).join() === [33, 45, 75, mv(ok[1])].join(), `each over the right move: ${moves(0).join()} / ${moves(1).join()}`);
    assert(rd(ADDR.PARTY + 34, 1)[0] === 139 && rd(ADDR.PARTY + 134, 1)[0] === 110 && tmBag() === bag0, 'the held items and the TM Case as they were');
    const menu = () => { const b = rd(0x03005090, 640); for (let i = 0; i < 16; i++) if (b[40 * i + 4] && rd32(0x03005090 + 40 * i) === 0x0806F1F1) return true; return false; };
    assert(rd32(ADDR.CB2) === CB2.OVERWORLD && !menu() && rd(0x020370F4, 1)[0] === cur0, 'back on the map, the Start menu closed, its cursor where it was');
    e0.set(was, P); for (const [at, b] of bag) e0.set(b, at); e0[ADDR.PARTY_N - 0x02000000] = 1;   // as it was
  }

  // v131: long lists: a full TM Case (all 128, the HMs first) with a TM far down it taught, then one near the top, and an Items
  // pocket of 100 with a Nugget given from its end, then a Rare Candy used from its top. Before, the set-up stopped 'stuck' after 60
  // cursor presses in one step (80 for the Rare Candies), wherever in the list that was
  {
    let e0 = core.ewram(); const P = ADDR.PARTY - 0x02000000, pocket = k => rd32(ADDR.POCKETS + 8 * k) - 0x02000000, name = id => (D.items[id] || {}).n || '';
    const was = e0.slice(P, P + 100), bag = [[0, 450], [1, 75], [3, 128]].map(([k, n]) => [pocket(k), e0.slice(pocket(k), pocket(k) + 4 * n)]);
    const fill = (k, ids) => { ids.forEach((id, i) => e0.set([id & 255, id >> 8, 1, 0], pocket(k) + 4 * i)); e0.fill(0, pocket(k) + 4 * ids.length, pocket(k) + 4 * ids.length + 4); };
    const itemOf = t => +Object.keys(D.items).find(id => name(id) === (t < 120 ? 'TM' + String(t + 1).padStart(2, '0') : 'HM' + String(t - 119).padStart(2, '0')));
    const sp = rd(ADDR.PARTY + 32, 2), species = sp[0] | sp[1] << 8, pid = rd32(ADDR.PARTY);
    const known = [33, 45, 75, 77], ok = D.learn[species].t.filter(t => !known.includes(D.tms[t]) && !D.bans.moves.includes(D.tms[t]) && !D.bans.cond.includes(D.tms[t]) && t < 120);
    fill(1, [364]); fill(3, D.tms.map((_, t) => itemOf(t)));
    fill(0, Object.keys(D.items).map(Number).filter(id => id > 12 && id !== 68 && id !== 110 && !/^(TM|HM)\d|Ball|Berry/.test(name(id)) && (D.items[id].c || id < 112)).slice(0, 98).concat([110, 68]));
    known.forEach((m, k) => { e0.set([m & 255, m >> 8], P + 44 + 2 * k); e0[P + 52 + k] = 5; });
    e0.set([0, 0], P + 34);
    const near = ok[0], far = ok[ok.length - 1], step = (t, forget) => ({ op: 'tm', pid, move: D.tms[t], item: itemOf(t), forget, keep: [] });
    assert(far - near > 65, `the two TMs are ${far - near} rows apart`);
    const run = goal => {
      w.box.posted.length = 0;
      w.send({ type: 'speed', speed: 3 }); w.send({ type: 'pilot', id: 89, goal });
      until(() => w.box.posted.some(m => m.type === 'pilot'), 60 * 400, 'the long lists'); e0 = core.ewram(); w.send({ type: 'speed', speed: 1 });
      return w.box.posted.find(m => m.type === 'pilot');
    };
    let r = run({ kind: 'party', steps: [{ op: 'give', pid, item: 110 }, step(far, 45), step(near, 33)] });
    const mv = [0, 1, 2, 3].map(k => { const b = rd(ADDR.PARTY + 44 + 2 * k, 2); return b[0] | b[1] << 8; });
    assert(r.ok && r.why === 'done' && r.done === 3 && r.presses > 300, 'the Nugget and both TMs in one go: ' + JSON.stringify(r));
    assert(mv.join() === [D.tms[near], D.tms[far], 75, 77].join() && rd(ADDR.PARTY + 34, 1)[0] === 110, 'each over the right move, the Nugget held: ' + mv.join());
    // the bag's cursor is on the last rows now: the Rare Candy goes first, all the way back up; at a level with no new move after it
    const lv = [11, 12, 13, 10, 9].find(l => !D.learn[species].l.some(([x]) => x === l + 1)), x = SR.expFor(E.sp(species).gr, lv);
    e0[P + 84] = lv; e0.set([x & 255, x >> 8 & 255, x >> 16 & 255, 0], P + 36);
    fill(0, [68].concat(Array.from({ length: 98 }, (_, i) => rd(pocket(0) + 0x02000000 + 4 * i, 2)).map(b => b[0] | b[1] << 8)));
    r = run({ kind: 'candy', pid, to: lv + 1, stopAt: false, evo: true });
    assert(r.ok && r.why === 'done' && r.used === 1 && r.presses > 90 && rd(ADDR.PARTY + 84, 1)[0] === lv + 1, 'the Rare Candy at the other end of the bag: ' + JSON.stringify(r));
    assert(rd32(ADDR.CB2) === CB2.OVERWORLD, 'back on the map');
    e0.set(was, P); for (const [at, b] of bag) e0.set(b, at);   // as it was
  }

  // v126: the nature button: a Pokémon's nature written in the game (a new personality) in the party and in the PC. The
  // game works a Pokémon's stats out again when it comes out of the PC: they have to be the ones the Coach wrote
  {
    let e0 = core.ewram(); const P = ADDR.PARTY - 0x02000000, box1 = PCM.LAYOUT.box[0];
    const F1 = rd32(0x03005008) + 0xEE0 + (0x829 >> 3) - 0x02000000, F2 = 0x0203B174 + (0x1E >> 3) - 0x02000000, f0 = [e0[F1], e0[F2]];
    e0[F1] |= 1 << (0x829 & 7); e0[F2] |= 1 << (0x91E & 7);
    const sp = rd(ADDR.PARTY + 32, 2), species = sp[0] | sp[1] << 8, base = E.sp(species).s, x50 = SR.expFor(E.sp(species).gr, 50);
    e0.copyWithin(P + 100, P, P + 100); e0[P + 100] ^= 0x33; e0[ADDR.PARTY_N - 0x02000000] = 2;
    e0[P + 184] = 50; e0.set([x50 & 255, x50 >> 8 & 255, x50 >> 16 & 255, 0], P + 136);   // Lv 50, so each nature shows in the stats
    const stats = () => [86, 88, 90, 92, 94, 96, 98].map(o => { const b = rd(ADDR.PARTY + 100 + o, 2); return b[0] | b[1] << 8; }), pid1 = () => rd32(ADDR.PARTY + 100);
    const pc = op => {
      const pid = op === 'deposit' ? pid1() : rd32(box1);
      w.box.posted.length = 0;
      w.send({ type: 'speed', speed: 3 }); w.send({ type: 'pilot', id: 88, goal: { kind: 'party', steps: [{ op, pid }] } });
      until(() => w.box.posted.some(m => m.type === 'pilot'), 60 * 240, 'the PC'); e0 = core.ewram(); w.send({ type: 'speed', speed: 1 });
      const r = w.box.posted.find(m => m.type === 'pilot'); assert(r.ok && r.done === 1, op + ': ' + JSON.stringify(r));
    };
    const nature = (pid, nat) => { w.box.posted.length = 0; w.send({ type: 'nature', id: 1, pid, nat, base }); return w.box.posted.find(m => m.type === 'natured'); };
    pc('deposit'); pc('withdraw');   // the game's own stats at Lv 50
    const neutral = {};
    for (const nat of [3, 10, 0, 15]) {   // Adamant, Timid, Hardy, Modest
      const p = pid1(), r = nature(p, nat), mine = stats().join();
      assert(r.ok && r.party && pid1() === r.pid && r.pid % 25 === nat && (r.pid & 255) === (p & 255), `nature ${nat} in the party: ` + JSON.stringify(r));
      pc('deposit'); pc('withdraw');
      assert(stats().join() === mine, `nature ${nat}: the stats written are the game's own (${mine}; the game's ${stats().join()})`);
      neutral[nat] = stats();
    }
    assert(neutral[3][2] > neutral[0][2] && neutral[3][5] < neutral[0][5] && neutral[15][5] > neutral[0][5] && neutral[10][4] > neutral[0][4], 'Adamant raises Attack and lowers Sp. Atk, Modest raises Sp. Atk, Timid Speed');
    pc('deposit');
    const inBoxPid = rd32(box1), rb = nature(inBoxPid, 3);
    assert(rb.ok && !rb.party && rd32(box1) === rb.pid && rb.pid % 25 === 3, 'Adamant in the PC: ' + JSON.stringify(rb));
    pc('withdraw');
    assert(pid1() === rb.pid && stats().join() === neutral[3].join(), `out of the PC with Adamant's stats (${stats().join()})`);
    assert(rd32(ADDR.CB2) === CB2.OVERWORLD, 'back on the map');
    e0.fill(0, P + 100, P + 200); e0[ADDR.PARTY_N - 0x02000000] = 1; e0[F1] = f0[0]; e0[F2] = f0[1];   // as it was
  }

  // set up for the test, between frames as the app's own write is: 20 Poké Balls, and the party filled to six with
  // copies of the starter, so the catch goes to the PC
  const e = core.ewram(), t = rd(ADDR.POCKETS + 16, 8), balls = (t[0] | t[1] << 8 | t[2] << 16 | t[3] << 24) - 0x02000000;
  e.set([4, 0, 20, 0], balls);
  for (let k = 1; k < 6; k++) e.copyWithin(ADDR.PARTY - 0x02000000 + 100 * k, ADDR.PARTY - 0x02000000, ADDR.PARTY - 0x02000000 + 100);
  e[ADDR.PARTY_N - 0x02000000] = 6;
  const sb2 = rd32(ADDR.SB2), sp = rd32(ADDR.STORAGE);
  const name = text(rd(sb2, 8));
  assert(name.length >= 1 && !/\?/.test(name), `the player's name reads "${name}"`);
  assert(boxNames().join() === BOX_NAMES, 'the PC boxes are named ' + boxNames().join(', '));
  assert(inBox() === 0, 'Box 1 starts empty');

  catchToPC(w, d);
  assert(text(rd(rd32(ADDR.SB2), 8)) === name, 'the player\'s name is the same');
  assert(rd32(ADDR.STORAGE) === sp, 'the PC is where it was');
  assert(boxNames().join() === BOX_NAMES, 'the box names are the same: ' + boxNames().join(', '));
  assert(inBox() === 1, `the Pokémon went to Box 1 (${inBox()} there)`);
  assert(rd32(ADDR.CB2) === CB2.OVERWORLD, 'the game is back on the map');
  assert(screenColours(core) > 16, `the screen shows ${screenColours(core)} colours`);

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
  const good = PCM.fromSave(savedBytes);
  assert(good.mons.length && saved.boxes.map(m => m.box - 1 + ':' + m.s).join() === good.mons.map(m => m.box + ':' + m.species).join(), 'the save-file import reads the same PC (v135): ' + saved.boxes.length + ' of ' + good.mons.length);
  assert(good && good.clean && good.mons.length === 1 && good.mons[0].box === 0 && good.mons[0].slot === 0, 'the save\'s PC is good, with the Pokémon in Box 1');

  /** A fresh game thread on a save (and a resume point), through the title to Continue when it starts fresh. */
  const startOn = async (save, state) => {
    const wx = workerSandbox();
    await wx.send({ type: 'init', canvas: wx.canvas });
    await wx.send({ type: 'load', rom: fs.readFileSync(ROM).buffer.slice(0), save: save.buffer.slice(0), state: state ? state.buffer.slice(0) : null, patches: { intro: true, text: true } });
    wx.send({ type: 'run', on: true });
    const dx = driver(wx);
    if (!state) {
      dx.until(() => wx.get('bootFrames') === 0, 3000, 'the main menu');
      dx.frames(90); dx.hold(KEY.A, 6);
      dx.until(() => dx.rd32(ADDR.CB2) === CB2.OVERWORLD, 2000, 'Continue to reach the map');
    }
    dx.until(() => wx.box.posted.some(m => m.type === 'pc'), 600, 'the PC check');
    return { wx, dx, check: wx.box.posted.find(m => m.type === 'pc') };
  };
  const s2 = await startOn(savedBytes);
  assert(text(s2.dx.rd(s2.dx.rd32(ADDR.SB2), 8)) === name, 'after Continue the player\'s name is the same');
  assert(s2.dx.boxNames().join() === BOX_NAMES, 'after Continue the box names are the same');
  assert(s2.dx.rd32(PCM.LAYOUT.box[0]) === caught, 'after Continue the caught Pokémon is in Box 1');
  assert(s2.check && !s2.check.fixed, 'a good PC is checked and left alone');
  assert(!s2.wx.box.posted.some(m => m.type === 'error'), 'no errors after Continue');

  // ---- the damage, made the way v42-v45 made it: the old intro skip, a ROM patch that went around the title screen
  // (where the game reads the PC in), then Continue and an in-game save, on a plain core as those versions ran it
  const { GBACore } = require('../app/emu/core.js');
  const oldRom = new Uint8Array(fs.readFileSync(ROM)); oldRom.set([0x01, 0xC3, 0x00, 0x08], 0xEC81C);
  const c3 = await GBACore.create(new WebAssembly.Module(fs.readFileSync(path.join(EMU, 'mgba.wasm'))));
  c3.load(oldRom, savedBytes.slice());
  const r3 = a => { const b = c3.read(a, 4); return (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0; };
  const run3 = (n, k) => { for (let i = 0; i < n; i++) { c3.frame(k || 0); c3.audio(); } };
  for (let i = 0; r3(ADDR.CB2) !== 0x0800C2D5 && r3(ADDR.CB2) !== 0x0800C301; i++) { if (i > 1500) throw new Error('the old skip did not reach the main menu'); run3(1); }
  run3(60); run3(6, KEY.A);
  for (let i = 0; r3(ADDR.CB2) !== CB2.OVERWORLD; i++) { if (i > 2000) throw new Error('the old Continue did not reach the map'); run3(1); }
  run3(120);
  assert(PCM.check((a, n) => c3.read(a, n), PCM.LAYOUT).damaged, 'the old intro skip leaves the PC damaged');
  const damagedState = c3.saveState();
  // Start, down to Save (the cursor starts on Pokémon after a Continue: Pokémon, Bag, the player, Save), yes, overwrite
  run3(6, KEY.START); run3(45); for (let k = 0; k < 3; k++) { run3(6, KEY.DOWN); run3(12); }
  run3(6, KEY.A); run3(90); run3(6, KEY.A); run3(240); run3(6, KEY.A);
  for (let i = 0; !c3.savesSettled(); i++) { if (i > 4000) throw new Error('the old save did not finish'); run3(1); }
  const damagedSave = c3.save().slice();
  const bad = PCM.fromSave(damagedSave);
  assert(bad && !bad.clean && bad.tid === good.tid, 'its in-game save carries the damage');

  // from the damaged save: repaired once the game is on the map; the page brings the Pokémon back from the good save
  const s3 = await startOn(damagedSave);
  const fix = s3.check.fixed;
  assert(fix && fix.names === 25 && fix.cleared > 0 && fix.kept === 0, 'the damaged save\'s PC is repaired: ' + JSON.stringify(fix));
  assert(s3.check.tid === good.tid, 'the game thread names the trainer, to match a backup');
  assert(!s3.dx.pc().damaged && s3.dx.boxNames().join() === BOX_NAMES, 'after the repair the PC is good: ' + s3.dx.boxNames().join(', '));
  s3.wx.send({ type: 'pcRestore', id: 7, mons: good.mons.map(m => ({ box: m.box, slot: m.slot, data: m.data })) });
  const back = s3.wx.box.posted.find(m => m.type === 'pcRestored');
  assert(back && back.id === 7 && back.placed && back.placed.length === 1 && back.placed[0].box === 0 && back.placed[0].slot === 0, 'the Pokémon is back in Box 1: ' + JSON.stringify(back));
  assert(s3.dx.rd32(PCM.LAYOUT.box[0]) === caught && s3.dx.inBox() === 1, 'the caught Pokémon is in Box 1 again');
  assert(text(s3.dx.rd(s3.dx.rd32(ADDR.SB2), 8)) === name, 'the player\'s name is the same');

  // and with a full party, the next catch goes to the PC: Box 1, after the one brought back
  catchToPC(s3.wx, s3.dx);
  assert(s3.dx.inBox() === 2, `the new Pokémon went to Box 1 (${s3.dx.inBox()} there)`);
  assert(s3.dx.boxNames().join() === BOX_NAMES, 'the box names are the same after the catch');
  assert(!s3.dx.pc().damaged, 'the PC is still good');
  assert(text(s3.dx.rd(s3.dx.rd32(ADDR.SB2), 8)) === name, 'the player\'s name is the same after the catch');
  s3.dx.frames(120);
  assert(s3.dx.rd32(ADDR.CB2) === CB2.OVERWORLD && screenColours(s3.dx.core) > 16, 'the game is on the map, not a black screen');
  assert(!s3.wx.box.posted.some(m => m.type === 'error'), 'no errors');

  // from a resume point made in a damaged session: repaired as soon as the game runs (it was on the map)
  const s4 = await startOn(damagedSave, damagedState);
  assert(s4.check.fixed && s4.check.fixed.names === 25, 'the damaged resume point\'s PC is repaired: ' + JSON.stringify(s4.check.fixed));
  assert(!s4.dx.pc().damaged && s4.dx.boxNames().join() === BOX_NAMES, 'after the repair the PC is good');
});
