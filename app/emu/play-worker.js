/* The Play screen's game thread. Runs the Game Boy Advance core (core.js + mgba.wasm) at the console's own pace,
 * 59.7275 frames a second, or faster while fast-forward is on; draws each shown frame on the page's canvas (handed over
 * as an OffscreenCanvas, or sent back as pixels where a browser can't hand one over); sends the sound straight to the
 * page's audio worklet; tells the page when the game has finished writing its save; and, for the live Coach, sends what
 * changed in the game's memory (where you are, your team, the battle). The page never sees the ROM
 * again after handing it over, and nothing here goes over the network except fetching mgba.wasm. */
'use strict';
self.importScripts('core.js');
try { self.importScripts('pc.js'); } catch (e) { /* no PC check then; the game runs all the same */ }
try { self.importScripts('hands.js'); } catch (e) { /* no Coach plays then; the game runs all the same */ }
const { GBACore, W, H } = self.RRCore;
const FRAME_MS = 1000 / 59.7275;
const ENGINE_VERSION = 'v176';   // the page shows it beside its own (play.js APP_VERSION): a stale copy shows as older

let core = null, booting = null;
let canvas = null, ctx = null, image = null, pixels32 = null;
let audioPort = null, audioOn = true;
let keys = 0, running = false, speed = 1, maxSpeed = false, saving = false;
// (v120) when the page last said which buttons are held (it says so again every 150 ms while one is), and how long a
// held button lasts without that (play.js keysBeat): a page too busy to pass on a lifted finger no longer keeps you walking
let keysAt = 0;
const KEY_HOLD = 700;
let due = 0, loopId = 0;
let framesThisSecond = 0, secondStart = 0, slowTicks = 0, emuMs = 0;
let audioChunks = [], audioLen = 0;

let live = null;   // { n, sent } while the page follows the game (the live Coach)

const post = (m, t) => self.postMessage(m, t || []);
const fail = (where, e) => post({ type: 'error', where, message: (e && e.message) || String(e) });

/** Compiles the core once. */
function boot() {
  if (!booting) {
    booting = (async () => {
      let module;
      try { module = await WebAssembly.compileStreaming(fetch('mgba.wasm')); }
      catch (e) {   // a server that doesn't label it application/wasm, or an older browser
        const r = await fetch('mgba.wasm');
        if (!r.ok) throw new Error('the emulator file did not load (HTTP ' + r.status + ')');
        module = await WebAssembly.compile(await r.arrayBuffer());
      }
      return module;
    })();
  }
  return booting;
}

function setCanvas(c) {
  canvas = c;
  ctx = canvas ? canvas.getContext('2d', { alpha: false }) : null;
  if (canvas) { canvas.width = W; canvas.height = H; }
  image = new ImageData(W, H);
  pixels32 = new Uint32Array(image.data.buffer);
}

/** Shows the core's latest frame: on our canvas, or back to the page as pixels. */
function present() {
  if (!core) return;
  core.screen(pixels32);
  if (ctx) ctx.putImageData(image, 0, 0);
  else { const copy = new Uint8ClampedArray(image.data); post({ type: 'frame', pixels: copy.buffer }, [copy.buffer]); }
}

/** Whether the game's sound is played now: at the console's own speed only (fast-forward, a save written at full
 *  speed and the start pressed through the title are silent). */
const audible = () => audioOn && speed === 1 && !maxSpeed && !rushing() && !saving && !bootFrames;

/** (v171) The Coach is setting your party up (the steps, the Rare Candies, a move picked): that part runs faster, whatever
 *  the speed is set to, and ends by itself with the goal. The presses go by the game's own frames, so none is missed however
 *  fast or slow it goes. (v175) At SPEED and with the picture as in any fast-forward, so it can be watched (it ran flat out
 *  before, at four pictures a second); a device that can't keep up runs what it manages (no more than BUDGET ms of it a picture, so it still looks alive). Frames
 *  nobody sees aren't drawn (SKIP). An evolution flashes, so that one still shows four pictures a second (SHOW). */
const RUSH = { KINDS: ['party', 'candy', 'forget'], SPEED: 5, SHOW: 250, BUDGET: 26, SKIP: 4, shown: 0 };
const rushing = () => !!pilot && !keys && RUSH.KINDS.includes(pilot.goal.kind);

function flushAudio(rate) {
  if (!audioLen) return;
  if (audioPort && audible()) {
    const out = new Int16Array(audioLen);
    let o = 0;
    for (const c of audioChunks) { out.set(c, o); o += c.length; }
    audioPort.postMessage({ rate, samples: out }, [out.buffer]);
  }
  audioChunks = []; audioLen = 0;
}

function runOne() {
  const t = performance.now();
  if (keys && t - keysAt > KEY_HOLD) keys = 0;   // (v120) the page stopped confirming the held buttons: let go
  if (rec && !pilot) recFrame(keys);   // (v89) your presses, for the cheat codes typed again later
  core.frame((pilot ? keys | pilotKeys() : keys) | (bootFrames ? bootKeys() : hands ? handsKeys() | (brisk && !pilot && !keys ? briskKeys() : 0) : 0));
  const s = core.audio();
  if (s.length && audible()) { audioChunks.push(s.slice()); audioLen += s.length; }
  if (core.savesSettled()) { const save = core.save(); post({ type: 'saved', save: save.buffer, frame: core.frameCount() }, [save.buffer]); }
  if (live) liveSample(false);
  if (textPatch && (core.frameCount() & 31) === 0) keepInstantText();
  if (pcDue && (core.frameCount() & 15) === 0) pcCheck();
  framesThisSecond++;
  emuMs += performance.now() - t;
}

/** One tick of the display: run the frames that are due, then show the last one. At the console's own speed the game
 *  follows the clock (`due`), so its sound keeps step with the speakers; it runs at most a few frames a tick, so a slow
 *  moment doesn't snowball. Fast-forward is silent, so where the display drives the loop it follows the screen instead
 *  (see pacing below); else (a timer drives it) each frame's worth of time runs `speed` frames. For max speed, a save
 *  being written and the start pressed through the title, it runs as many frames as fit: the same frames, sooner. */
function tick(now, refreshed) {
  if (!running || !core) return;
  saving = core.saveBusy();
  const rush = rushing() && !maxSpeed, flat = maxSpeed || saving || bootFrames > 0, spd = rush ? RUSH.SPEED : speed;
  if (now - due > 120) due = now;   // fell behind (a hidden page, a slow phone): carry on from here, don't race
  let n = 0;
  const t0 = performance.now(), budget = flat ? 11 : 30, cap = flat ? 64 : 4 * spd;
  if (core.skipFrames) core.skipFrames(rush ? RUSH.SKIP : 0);
  try {
    if (flat) { while (n < cap && performance.now() - t0 < budget) { runOne(); n++; if (saving && !maxSpeed && !bootFrames && !core.saveBusy()) break; } due = performance.now(); }
    else if (speed > 1 && refreshed && !rush) { n = fastFrames(); due = now; }
    else if (rush) while (due <= now + 2 && n < cap && performance.now() - t0 < RUSH.BUDGET) { runOne(); due += FRAME_MS / spd; n++; }
    else while (due <= now + 2 && n < cap) { for (let i = 0; i < spd; i++) runOne(); due += FRAME_MS; n += spd; }
    if (n && !(rush && t0 - RUSH.shown < RUSH.SHOW && rd32(LA.CB2) === CA.CB2_EVO)) { RUSH.shown = t0; present(); }
    if (n) { flushAudio(core.x.emu_audio_rate()); }
  } catch (e) { running = false; fail('run', e); return; }
  if (!flat && performance.now() - t0 > FRAME_MS) slowTicks++;
  if (now - secondStart >= 1000) {
    // msPerFrame is what one frame costs this device: 16.7 ms would be just fast enough, 4 ms leaves room for 4x
    post({ type: 'stats', fps: framesThisSecond * 1000 / (now - secondStart), msPerFrame: framesThisSecond ? emuMs / framesThisSecond : 0, slow: slowTicks, speed: maxSpeed ? 'max' : spd, saving });
    framesThisSecond = 0; slowTicks = 0; emuMs = 0; secondStart = now;
  }
}

// ---------------- pacing for fast-forward ----------------
// Each picture shows the same number of game frames, which is what makes fast-forward smooth. (Following the clock
// gave 2, 3 or 4 frames a picture at 3x on a 60 Hz screen, and 1 and 2 by turns at 120 Hz, and the picture jerked.)
// The screen's refresh is measured from requestAnimationFrame and snapped to the usual rates; then a picture lasts
// `every` refreshes (at most about 23 ms, so 45 or more pictures a second) and shows `frames` frames, chosen so the game
// runs within 4% of the speed picked: 3x is 3 frames each refresh at 60 Hz, 3 each second refresh at 120 Hz and 2 each
// refresh at 90 Hz. Where no whole number fits (144 Hz, 165 Hz), the fraction left over carries to the next picture.
const RATES = [60, 75, 90, 120, 144, 165, 240].map(r => 1000 / r);
const pace = { last: 0, gaps: [], refresh: 1000 / 60, key: '', every: 1, frames: 1, f: 1, count: 0, credit: 0 };
function noteRefresh(t) {
  const g = pace.last ? t - pace.last : 0;
  pace.last = t;
  if (!(g > 2 && g < 40)) return;
  pace.gaps.push(g);
  if (pace.gaps.length > 24) pace.gaps.shift();
  if (pace.gaps.length < 6) return;
  const s = pace.gaps.slice().sort((a, b) => a - b), med = s[s.length >> 1];
  const near = RATES.reduce((a, r) => (Math.abs(r - med) < Math.abs(a - med) ? r : a), RATES[0]);
  pace.refresh = Math.abs(near - med) / near < 0.06 ? near : med;
}
function pacePlan() {
  const key = speed + ':' + pace.refresh;
  if (key === pace.key) return;
  pace.key = key; pace.count = 0; pace.credit = 0;
  for (let every = 1; every * pace.refresh <= 23; every++) {
    const f = speed * every * pace.refresh / FRAME_MS, m = Math.round(f);
    if (m >= 1 && Math.abs(f - m) / f <= 0.04) { Object.assign(pace, { every, frames: m, f }); return; }
  }
  const every = Math.max(1, Math.round(FRAME_MS / pace.refresh));
  Object.assign(pace, { every, frames: 0, f: speed * every * pace.refresh / FRAME_MS });
}
/** Fast-forward on a display refresh: the frames for this picture (0 between pictures). */
function fastFrames() {
  pacePlan();
  if (++pace.count < pace.every) return 0;
  pace.count = 0;
  let n = pace.frames;
  if (!n) { pace.credit += pace.f; n = Math.floor(pace.credit); pace.credit -= n; }
  for (let i = 0; i < n; i++) runOne();
  return n;
}

// ---------------- Coach plays: the hands (hands.js) walk, talk and answer, one goal at a time ----------------
let brisk = false;  // the Coach has the controls: battle messages don't wait (briskKeys)
let hands = null;   // made at the page's first goal or look; the usual game never has them
/** (v158) Which of these trainers the game has as beaten: its own mark for each (flag 0x500 + the trainer's id). Reads only. */
function beatOf(ids) {
  try {
    const sb1 = core && !bootFrames ? rd32(LA.SB1_PTR) : 0;
    if (!(sb1 >= 0x02000000 && sb1 + 0x1000 < 0x02040000)) return { ok: false, beat: [] };
    const f = rd(sb1 + 0xEE0 + 0xA0, 0x60);   // 0x500 to 0x7FF
    return { ok: true, beat: (ids || []).filter(i => i >= 0 && i < 0x300 && f[i >> 3] >> (i & 7) & 1) };
  } catch (e) { return { ok: false, beat: [] }; }
}
function handsNow() {
  if (!hands && core && self.createHands) hands = self.createHands({ rd8: a => core.read(a, 1)[0], rd16, rd32, read: (a, n) => core.read(a, n), has: id => bagFind(3, id).n > 0 || bagFind(1, id).n > 0 });
  return hands;
}
function handsKeys() {
  let k = 0, r = null;
  try { k = hands.busy() ? hands.keys() : 0; r = hands.take(); } catch (e) { hands.stop('error'); r = hands.take(); }   // the hands never stop the game
  if (r) post(Object.assign({ type: 'hands' }, r));
  if (!pilot && hands.busy()) handsFrozen();   // (v176)
  return k;
}
/** (v150) Battle messages, brisk while the Coach plays: a message that waits for a button gets its B at once, and the
 *  second the game holds each message for (its waitmessage command, 64 frames) is cut to BR.SHOW. The move animations, HP
 *  bars and menus keep their own time. Nothing is pressed while you'd be choosing (a menu's controller is up) or while it
 *  asks something (the text ends in a question mark, or the script is at a Yes/No). The one write is the hold's own count
 *  (gPauseCounterBattle). */
const BR = { INSTR: 0x02023D74, EXEC: 0x02023BC8, HOLD: 0x02023E7C, WAIT: 0x12, SHOW: 20, ASK: [0x5A, 0x5B, 0x67, 0xF3], n: 0 };
function briskKeys() {
  if (rd32(LA.CB2) !== PA.CB2_BATTLE) { BR.n = 0; return 0; }
  const ip = rd32(BR.INSTR); if (!(ip >= 0x02000000 && ip < 0x0A000000)) return 0;
  const op = rd(ip, 1)[0], ctl = rd32(PA.CTRL);
  if (op === BR.WAIT && !rd32(BR.EXEC)) {
    const held = rd16(BR.HOLD), want = rd16(ip + 1);
    if (held >= BR.SHOW && held < want && want <= 0x100) { const e = core.ewram(), o = BR.HOLD - 0x02000000; e[o] = want & 0xFF; e[o + 1] = want >> 8; }
    return 0;
  }
  if (ctl === PA.ACT_MENU || ctl === PA.MOVE_MENU || BR.ASK.includes(op)) { BR.n = 0; return 0; }
  const t = rd(LA.TEXT, 200), end = t.indexOf(0xFF);
  if (end > 0 && t[end - 1] === 0xAC) { BR.n = 0; return 0; }
  return ++BR.n > 20 && BR.n % 10 < 2 ? PA.K.B : 0;
}
/** Where the player is, who's around, and the flags and bag items the page asks about. */
function look(m) {
  const out = { type: 'look', id: m.id, me: null, title: true, flags: {}, items: {}, vars: {} };
  try {
    const sb1 = core && !bootFrames ? rd32(LA.SB1_PTR) : 0;
    if (!handsNow() || !(sb1 >= 0x02000000 && sb1 + 0x1000 < 0x02040000)) return out;
    out.cb2 = rd32(LA.CB2);
    out.me = Object.assign(hands.me(), { repel: hands.repelSteps() }); out.people = hands.people().map(p => [p.id, p.x, p.y]);
    out.title = !(rd(LA.MAIN_STATE, 1)[0] >> 1 & 1) && out.cb2 !== CA.CB2_FIELD && rd32(LA.STORAGE_PTR) < 0x02000000;
    for (const f of m.flags || []) out.flags[f] = hands.flag(f);
    for (const v of m.vars || []) out.vars[v] = hands.rrVar(v);
    if (m.loot && out.me.free) out.loot = hands.loot(m.loot);   // (v164) what's worth picking up near here
    out.money = rd32(sb1 + 0x290); out.select = rd16(sb1 + 0x3D24);   // (v168) the Key Item on the Select button
    for (const [pocket, id] of m.items || []) out.items[id] = Math.max(0, bagFind(pocket, id).n || 0);
  } catch (e) { out.err = String(e && e.message || e); }
  return out;
}

// ---------------- speed patches (the ROM file itself is never changed) ----------------
// Skip the intro, the game's own way. Radical Red (like FireRed) loads the save when you leave the title screen: that
// is where it points the game at its PC boxes and reads them in, and seeds its random numbers. So the intro and title
// are not cut out of the game: from v42 to v45 a change to the ROM's copy did that (the copyright screen went straight
// to the main menu), the PC boxes were then never read in, catching with a full party showed a garbled box name and
// could crash the game, and saving wrote the junk boxes into the save. Instead, at a fresh start the emulator presses
// Start every 8 frames, as fast as it can and without sound, until the title screen hands over to the main menu
// (CB2_InitMainMenu): Continue / New Game is up in about a second, loaded exactly as when you press Start yourself.
// Instant text: Radical Red's text speeds are Slow, Mid and Instant (SaveBlock2 + 0x14, bits 0-2: 0, 1, 2); the game's
// own Instant setting is kept on (checked twice a second, never while the game writes its save). Move animations
// are left as they are.
let textPatch = false, skipOn = false, bootFrames = 0;
const BOOT_FRAMES = 1500, START = 8, MAIN_MENU = [0x0800C301, 0x0800C2D5];
/** The start pressed through the intro and title (bootFrames counts down; 0 when the main menu is up). */
function bootKeys() {
  if (MAIN_MENU.includes(rd32(LA.CB2)) || --bootFrames <= 0) { bootFrames = 0; return 0; }
  return (core.frameCount() & 7) < 2 ? START : 0;
}
/** One of the two writes to the game's memory (the other is the PC repair below, only ever on a damaged PC): one byte,
 *  the text speed. The pointers are read just before the write (nothing runs in between), and it waits until the save
 *  is in (the PC pointer is set) and isn't being written. */
function keepInstantText() {
  if (!core || bootFrames || core.saveBusy()) return;
  const sp = rd32(LA.STORAGE_PTR), p = rd32(LA.SB2_PTR);
  if (!(sp >= 0x02000000 && sp < 0x02040000) || !(p >= 0x02000000 && p + 0x20 <= 0x02040000)) return;
  const e = core.ewram(), o = p - 0x02000000 + 0x14;
  if ((e[o] & 7) !== 2) e[o] = (e[o] & ~7) | 2;
}

// ---------------- the PC: checked after every start, repaired if a v42-v45 session left it damaged (pc.js) ----------------
// After a load, a resume point or a reset, the first time the game is somewhere the PC can't be in use (on the map, or
// a battle's action menu) and its save isn't being written, the PC is checked once. Damaged (leftover memory where the
// boxes belong: a save or resume point from a v42-v45 session), it is repaired in place and the page is told, so it can
// say so and bring the boxed Pokémon back from a good backup ('pcRestore'). An in-game save then keeps the repair.
let pcLayout = null, pcDue = false;
const OVERWORLD = 0x080565B5;
const pcRead = (a, n) => core.read(a, n);
const pcWrite = (a, b) => core.ewram().set(b, a - 0x02000000);
/** The party's [personality, trainer] pairs (a Pokémon already there isn't brought back from a backup). */
function partyKeys() {
  const n = Math.min(6, rd(LA.PARTY_N, 1)[0]), out = [];
  for (let s = 0; s < n; s++) out.push([rd32(LA.PARTY + 100 * s), rd32(LA.PARTY + 100 * s + 4)]);
  return out;
}
function pcCheck() {
  if (!core || bootFrames || core.saveBusy()) return;
  const cb2 = rd32(LA.CB2);
  if (!(cb2 === OVERWORLD || (cb2 === PA.CB2_BATTLE && rd32(PA.CTRL) === PA.ACT_MENU))) return;
  if (rd32(LA.STORAGE_PTR) !== pcLayout.sp) return;   // the save isn't in yet
  pcDue = false;
  const fixed = self.RRPC.repair(pcRead, pcWrite, pcLayout);
  const sb2 = rd32(LA.SB2_PTR), tid = sb2 >= 0x02000000 && sb2 < 0x02040000 ? rd32(sb2 + 0x0A) : null;
  post({ type: 'pc', fixed, tid, frame: core.frameCount() });
}

// ---------------- the live Coach: what the game shows, read from its memory ----------------
// The Coach follows the game from a few reads of Radical Red's memory after each frame (addresses: app/live.js): what
// the game is doing, where you are, your party and PC boxes, the battle (both sides, the field, how it ended) and the
// battle's text as it appears, and the overworld's messages. Only what changed goes to the page; the page decodes it.
const LA = {
  SB1_PTR: 0x03005008, SB2_PTR: 0x0300500C, STORAGE_PTR: 0x03005010, CB2: 0x030030F4, MAIN_STATE: 0x03003529, FLAGS: 0x02022B4C, PARTY_N: 0x02024029,
  PARTY: 0x02024284, ENEMY: 0x0202402C, MONS: 0x02023BE4, BATTLERS_N: 0x02023BCC, PARTY_IDX: 0x02023BCE, OUTCOME: 0x02023E8A,
  OPP: 0x020386AE, WEATHER: 0x02023F1C, SOON: 0x02023F20, TERRAIN: 0x0203E028, SIDES: 0x02023DDE, TEXT: 0x0202298C, FIELD_TEXT: 0x02021D18,
  STATUS3: 0x02023DFC, POCKETS: 0x0203988C, TRIAL_FLAGS: 0x0203B25C,
  LAST_MOVES: 0x02023D98, DISABLE: 0x02023E0C, BSTRUCT_PTR: 0x02023FE8, NEWBS_PTR: 0x0203E038, RES_PTR: 0x02023FF4,
};
const BOX_BYTES = 4 + 14 * 30 * 80;
function fnv(b) { let h = 0x811c9dc5; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193); return h >>> 0; }
function rd(a, n) { return core.read(a, n); }
function rd32(a) { const b = rd(a, 4); return (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0; }
function rd16(a) { const b = rd(a, 2); return b[0] | b[1] << 8; }
/** The Poke Balls you carry: the item IDs in the bag's ball pocket, found through the game's own pocket table
 *  (gBagPockets: a slots pointer and a capacity for each of the five pockets; balls are the third). null when the table
 *  doesn't point at RAM yet (the title screen). */
function ballIds() {
  const t = rd(LA.POCKETS + 16, 8), p = (t[0] | t[1] << 8 | t[2] << 16 | t[3] << 24) >>> 0, cap = t[4];
  if (!(p >= 0x02000000 && cap > 0 && p + 4 * cap <= 0x02040000)) return null;
  const b = rd(p, 4 * cap), ids = [];
  for (let k = 0; k < cap; k++) { const id = b[4 * k] | b[4 * k + 1] << 8; if (id) ids.push(id); }
  return ids;
}
/** (v70) What's in the bag's Items and Berries pockets (the first and fifth of gBagPockets): [[item id, count], ...], so the
 *  coach plans held items from what you really carry. null when the table doesn't point at RAM yet (the title screen). */
function bagItems() {
  const out = [];
  for (const k of [0, 4]) {
    const t = rd(LA.POCKETS + 8 * k, 8), p = (t[0] | t[1] << 8 | t[2] << 16 | t[3] << 24) >>> 0, cap = t[4] | t[5] << 8;
    if (!(p >= 0x02000000 && cap > 0 && cap <= 1000 && p + 4 * cap <= 0x02040000)) return null;
    const b = rd(p, 4 * cap);
    for (let j = 0; j < cap; j++) { const id = b[4 * j] | b[4 * j + 1] << 8; if (id) out.push([id, b[4 * j + 2] | b[4 * j + 3] << 8]); }
  }
  return out;
}
/** (v86) What's in the TM Case (the fourth of gBagPockets): the item IDs, so the Coach knows which TMs you really have
 *  (Radical Red's TMs are reusable: the case only grows). null when the table doesn't point at RAM yet. */
function tmCaseIds() {
  const t = rd(LA.POCKETS + 8 * 3, 8), p = (t[0] | t[1] << 8 | t[2] << 16 | t[3] << 24) >>> 0, cap = t[4] | t[5] << 8;
  if (!(p >= 0x02000000 && cap > 0 && cap <= 1000 && p + 4 * cap <= 0x02040000)) return null;
  const b = rd(p, 4 * cap), ids = [];
  for (let j = 0; j < cap; j++) { const id = b[4 * j] | b[4 * j + 1] << 8; if (id) ids.push(id); }
  return ids;
}
/** What the battle keeps on each battler besides gBattleMons, in one buffer for live.js battleExtras: gLastMoves through
 *  gLockedMoves (0x28 bytes: the move each one used last, ..., the move a rampage or a two-turn move holds it to), then
 *  gDisableStructs (4 x 0x1C: Disable, Encore, Taunt, Charge's timer, a Substitute's HP), then the moves a Choice item
 *  holds each one to (gBattleStruct + 0xC8, 4 x u16), then the AI's switching cooldown for each battler (gNewBS + 0x1CD,
 *  4 x u8), then the moves the AI expected each battler to use against each other one the turn before (gNewBS + 0x20E,
 *  4 x 4 x u16), then gNewBS + 0x1C4: a byte the engine doesn't use in singles, the battlers whose AI chose to pivot
 *  instead of switching (ai.goodToPivot, one bit each) and the Pokemon each one means to pivot to (ai.pivotTo, 4 x u8,
 *  6 = none). Each part is left at 0 while its pointer isn't in RAM. */
function battleExtras() {
  const out = new Uint8Array(0x28 + 0x70 + 8 + 4 + 0x20 + 6 + 4);
  out.set(rd(LA.LAST_MOVES, 0x28), 0);
  out.set(rd(LA.DISABLE, 0x70), 0x28);
  const p = rd32(LA.BSTRUCT_PTR);
  if (p >= 0x02000000 && p + 0xC8 + 8 <= 0x02040000) out.set(rd(p + 0xC8, 8), 0x98);
  const n = rd32(LA.NEWBS_PTR);
  if (n >= 0x02000000 && n + 0x1CD + 4 <= 0x02040000) out.set(rd(n + 0x1CD, 4), 0xA0);
  if (n >= 0x02000000 && n + 0x20E + 0x20 <= 0x02040000) out.set(rd(n + 0x20E, 0x20), 0xA4);
  if (n >= 0x02000000 && n + 0x1C4 + 6 <= 0x02040000) out.set(rd(n + 0x1C4, 6), 0xC4);
  // (v136) gBattleResources->flags: bit 0 of each battler's word is Flash Fire, set off by a Fire move
  const r = rd32(LA.RES_PTR), fl = r >= 0x02000000 && r + 8 <= 0x02040000 ? rd32(r + 4) : 0;
  if (fl >= 0x02000000 && fl + 0x10 <= 0x02040000) for (let k = 0; k < 4; k++) out[0xCA + k] = rd(fl + 4 * k, 1)[0];
  return out;
}
/** One look at the game after a frame. The battle's text every frame (each message is there for a moment; the evolution
 *  scene after a level-up writes there too), the overworld's and party menu's message every 4 frames (it stays up until
 *  you press a button: Rare Candy and TM moves, the Nature Change); the rest every 8 frames; the PC every 4 seconds or
 *  so. force: send everything now. */
/** (v142) The status, the party and the PC sent again now, changed or not. */
function freshParty() {
  for (const k of ['st', 'party', 'pcb']) delete live.sent[k];
  live.n = 239;   // the next sample is one of those that read everything
  liveSample(false);
}
// ---------------- (v153) the recorder: where you walk, and your bag and money (coach/track.js keeps it) ----------------
// Read only. The tile you're on every 4 frames (a running step takes 8), packed as a start and the steps from it; sent
// when you change map, when it gets long, and when the game stops. The five bag pockets and the money every 2 seconds or so,
// sent when they change. A jump of more than 3 tiles on one map (a warp, a loaded game) starts a new walk.
const TRK = { walk: [], seg: null, x: 0, y: 0, inv: 0, cut: true };
function trackEnd() { if (TRK.seg && TRK.seg[4]) TRK.walk.push(TRK.seg); TRK.seg = null; }
function trackStep(d, n) {
  const s = TRK.seg, m = /([RLUD])(\d*)$/.exec(s[4]);
  s[4] = m && m[1] === d ? s[4].slice(0, m.index) + d + ((+m[2] || 1) + n) : s[4] + d + (n > 1 ? n : '');
}
function trackWalk() {
  const sb1 = rd32(LA.SB1_PTR); if (!(sb1 >= 0x02000000 && sb1 + 0x1000 < 0x02040000)) return;
  const b = rd(sb1, 6), x = (b[0] | b[1] << 8) << 16 >> 16, y = (b[2] | b[3] << 8) << 16 >> 16, g = b[4] << 24 >> 24, n = b[5] << 24 >> 24, s = TRK.seg;
  const dx = x - TRK.x, dy = y - TRK.y;
  if (!s || s[0] !== g || s[1] !== n || Math.abs(dx) + Math.abs(dy) > 3) { trackEnd(); TRK.seg = [g, n, x, y, '']; }
  else if (dx || dy) { if (dx) trackStep(dx > 0 ? 'R' : 'L', Math.abs(dx)); if (dy) trackStep(dy > 0 ? 'D' : 'U', Math.abs(dy)); if (s[4].length > 400) { trackEnd(); TRK.seg = [g, n, x, y, '']; } }
  TRK.x = x; TRK.y = y;
}
/** The money and all five pockets ([[pocket, item, count], ...]) when they changed, or null. */
function trackBag() {
  const sb1 = rd32(LA.SB1_PTR); if (!(sb1 >= 0x02000000 && sb1 + 0x1000 < 0x02040000)) return null;
  const items = [], money = rd32(sb1 + 0x290);
  for (let p = 0; p < 5; p++) {
    const ptr = rd32(LA.POCKETS + 8 * p), size = rd16(LA.POCKETS + 8 * p + 4);
    if (!(ptr >= 0x02000000 && size > 0 && size <= 1000 && ptr + 4 * size <= 0x02040000)) return null;
    const b = rd(ptr, 4 * size);
    for (let i = 0; i < size; i++) { const id = b[4 * i] | b[4 * i + 1] << 8; if (id) items.push([p, id, b[4 * i + 2] | b[4 * i + 3] << 8]); }
  }
  // by item, not by place in the bag (sorting it changes nothing)
  items.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const h = money + '|' + items.join(';'); if (h === TRK.inv) return null;
  TRK.inv = h; return { money, items };
}
/** What there is to send: every walk that's over (`all`: the one going on too), and the bag when it's time to look. */
function trackOut(all, bag) {
  if (all) trackEnd();
  const inv = bag ? trackBag() : null;
  if (!TRK.walk.length && !inv) return null;
  const out = { walk: TRK.walk, cut: TRK.cut || undefined }; if (inv) out.inv = inv;
  TRK.walk = []; TRK.cut = false; return out;
}
function liveSample(force) {
  const L = live;
  if (force) L.sent = {};
  L.n++;
  const cb2 = rd32(LA.CB2), ib = (rd(LA.MAIN_STATE, 1)[0] >> 1) & 1, battle = cb2 === 0x08011101 || ib === 1;
  const out = {}, keep = [];
  const changed = (k, bytes, h0) => { const h = h0 != null ? h0 : fnv(bytes); if (h === L.sent[k]) return false; L.sent[k] = h; out[k] = bytes.buffer; keep.push(bytes.buffer); return true; };
  // a message counts once it reads the same twice in a row: a frame can end while the game is partway through writing a
  // new one (a read once gave the first letters of "What will ..." over the end of the line before)
  const settled = (k, bytes) => { const h = fnv(bytes), was = L.seen[k]; L.seen[k] = h; if (force || h === was) changed(k, bytes, h); };
  if (!L.seen) L.seen = {};
  settled('text', rd(LA.TEXT, 200));
  if (force || L.n % 4 === 0) settled('ftext', rd(LA.FIELD_TEXT, 256));
  if (force || L.n % 8 === 0) {
    const sb1 = rd32(LA.SB1_PTR), sb1Ok = sb1 >= 0x02000000 && sb1 + 0x1000 < 0x02040000;
    const loc = sb1Ok ? rd(sb1 + 4, 2) : null, idx = rd(LA.PARTY_IDX, 8);
    const st = {
      cb2, ib, flags: rd32(LA.FLAGS), sb1Ok, g: loc ? loc[0] << 24 >> 24 : -1, n: loc ? loc[1] << 24 >> 24 : -1,
      partyN: rd(LA.PARTY_N, 1)[0], outcome: rd(LA.OUTCOME, 1)[0], opp: rd16(LA.OPP), nb: rd(LA.BATTLERS_N, 1)[0],
      idx: [0, 2, 4, 6].map(o => idx[o] | idx[o + 1] << 8), wx: rd16(LA.WEATHER), soon: battle ? [...rd(LA.SOON, 4)] : [0, 0, 0, 0],   // (v162) turns until a Future Sight comes down on each of the four spots
      terrain: rd(LA.TERRAIN, 1)[0],
      sides: [rd16(LA.SIDES), rd16(LA.SIDES + 2)], badges: sb1Ok ? rd(sb1 + 0xEE0 + 0x104, 1)[0] : 0,
      st3: battle ? [0, 1, 2, 3].map(k => rd32(LA.STATUS3 + 4 * k)) : [0, 0, 0, 0], balls: ballIds(), bag: bagItems(), tmc: tmCaseIds(), xf: rd16(LA.TRIAL_FLAGS),
      ctl: battle ? rd32(PA.CTRL) : 0,   // what your side's battle controller is doing: the action menu, the move menu, a message
      ctl2: battle ? rd32(PA.CTRL + 8) : 0,   // (v122) the same for your second battler in a double (battler 2): its send-in after a faint
    };
    const key = JSON.stringify(st);
    if (key !== L.sent.st) { L.sent.st = key; out.st = st; }
    changed('party', rd(LA.PARTY, 600));
    if (battle || force) { changed('enemy', rd(LA.ENEMY, 600)); changed('mons', rd(LA.MONS, 4 * 0x58)); changed('bx', battleExtras()); }
  }
  if (force || L.n % 240 === 0) {
    const sp = rd32(LA.STORAGE_PTR);
    if (sp >= 0x02000000 && sp + BOX_BYTES <= 0x02040000) changed('box', rd(sp, BOX_BYTES));
    // (v74) the PC as Radical Red really keeps it: 25 boxes of 30, each Pokémon in CFRU's packed 58 bytes, boxes 20-25
    // away from the rest (emu/pc.js LAYOUT). 'box' above reads it as FireRed's 80-byte, checksummed form, which never
    // matches, so the page never saw who is in your PC; the party set-up's PC moves need it
    const R = self.RRPC;
    if (R && sp === R.LAYOUT.sp) {
      const per = R.PER_BOX * R.MON, all = new Uint8Array(R.BOXES * per);
      R.LAYOUT.box.forEach((a, i) => all.set(rd(a, per), i * per));
      changed('pcb', all);
    }
  }
  // (v153) the recorder: only on the map, with the game's own save in place
  if (force) Object.assign(TRK, { walk: [], seg: null, inv: 0, cut: true });
  else if (cb2 === CA.CB2_FIELD && !battle) {
    if (L.n % 4 === 0) trackWalk();
    if (L.n % 120 === 60 || TRK.walk.length > 4) { const t = trackOut(L.n % 1200 === 60, L.n % 120 === 60); if (t) out.trk = t; }
  }
  if (Object.keys(out).length) post(Object.assign({ type: 'live', frame: core.frameCount(), battle }, out), keep);
}

// ---------------- the Coach battles for you: the buttons it presses ----------------
// The page sends one goal at a time: a move, a switch (or who to send in after a faint), run, or one press to move a
// message on. Each frame this reads which of the battle's menus is up and where its cursor is, presses the next button
// for 2 frames, lets 8 go by, and looks again; it tells the page once the game has taken the choice, or why it stopped.
// Any button you press stops it at once. Addresses (Radical Red 4.1, checked in the game): your battler's controller
// (gBattlerControllerFuncs[0]) is 0x0802E439 while the action menu takes input and 0x0802EA11 in the move menu; the
// action menu's cursor (Fight 0, Bag 1, Pokemon 2, Run 3) and the move menu's (the four moves, two by two) are
// gActionSelectionCursor and gMoveSelectionCursor; the battle's party menu (gMain's callback 0x0811EBA1) lays the party
// out in two columns, keeps it in RAM in the menu's order while it's open, and its cursor is gPartyMenu.slotId (7 is
// Cancel); picking a Pokemon there opens a small menu with Shift first.
const PA = {
  CTRL: 0x03004FE0, ACT_CUR: 0x02023FF8, MOVE_CUR: 0x02023FFC, PARTY_SLOT: 0x0203B0A9,
  TARGET_MENU: 0x090AB46D, TARGET: 0x03004FF4, ACT_MENU: 0x0802E439, MOVE_MENU: 0x0802EA11, CB2_BATTLE: 0x08011101, CB2_PARTY: 0x0811EBA1,
  K: { A: 1, B: 2, SELECT: 4, START: 8, RIGHT: 16, LEFT: 32, UP: 64, DOWN: 128, R: 256, L: 512 },
};
let pilot = null;   // { id, goal, hold, gap, key, frames, presses, moves, ... } while a goal is being carried out
// (v89) Your button presses while you type the cheat codes at Pallet Town's sign, frame by frame ([[keys, frames], ...]),
// so the Coach can press the same buttons on the same frames in a later run (the goal { kind: 'replay', runs }).
let rec = null;
function recFrame(k) {
  const r = rec.runs, last = r[r.length - 1];
  if (last && last[0] === k) last[1]++; else r.push([k, 1]);
  if (r.length > 8000) recStop();
}
function recStop() {
  const r = rec ? rec.runs : [];
  rec = null;
  while (r.length && !r[0][0]) r.shift();   // the wait before your first press and after your last don't count
  while (r.length && !r[r.length - 1][0]) r.pop();
  post({ type: 'rec', runs: r });
}
/** The recorded presses, one frame at a time; a battle starting ends it. */
function replayKeys(p, g) {
  if (rd32(LA.CB2) === PA.CB2_BATTLE) { pilotEnd(false, 'battle'); return 0; }
  const r = g.runs || [];
  let i = p.ri || 0, left = p.rl == null ? (r[0] ? r[0][1] : 0) : p.rl;
  while (i < r.length && left <= 0) { i++; left = r[i] ? r[i][1] : 0; }
  if (i >= r.length) { pilotEnd(true, 'done'); return 0; }
  p.ri = i; p.rl = left - 1;
  return r[i][0] & 0x3FF;
}
function pilotEnd(ok, why, more) {
  const p = pilot; if (!p) return;
  // (v159) a set-up that ends in a frozen game: back to the kept moment, and on from there unless it was you who stopped it
  if (p.goal && p.goal.kind === 'party' && !ok && why !== 'battle' && p.still >= FROZE.SURE) {
    const on = why !== 'you' && why !== 'replaced' && (p.froze || 0) < FROZE.TRIES;
    if (thaw(p, on) && on) return;
  }
  // (v176) the Rare Candies, ended by a menu that answered nothing: out of it and on, or out of it at least
  if (p.goal && ['candy', 'forget'].includes(p.goal.kind) && !ok && ['stuck', 'slow'].includes(why) && p.still >= FROZE.SURE && (p.froze || 0) < FROZE.TRIES && pilotUnstick(p)) return;
  // the map that stays locked a whole minute with no scene on, or doesn't open the Start menu
  if (p.goal && ['party', 'candy'].includes(p.goal.kind) && !ok && why === 'busy' && (p.froze || 0) < FROZE.TRIES) { p.noScene = true; if (pilotUnstick(p)) return; }
  pilot = null;
  // (v142) a set-up's answer comes after the party and the PC as they are now, so the page compares the plan with this
  // and not with a read from before the last step; at: the step it was on when it ended
  if (p.goal && p.goal.kind === 'party' && live && core) freshParty();
  post(Object.assign({ type: 'pilot', id: p.id, ok, why: why || null, at: p.si || 0, presses: p.presses, lv: p.lvSeen != null ? p.lvSeen : null, used: p.used || 0, done: p.stepsDone || 0, missed: p.missed || [], froze: p.seen || undefined }, more));
}
// (v159) Player's report: the game froze in the party menu in the middle of a set-up (both Pokémon of a swap off the screen, no
// button answered), and the resume point kept it frozen. What the game trips over isn't known: thousands of the same
// set-ups went through. So a set-up can't end in a frozen game any more: the whole machine is kept in memory before each
// step, at a moment the game takes buttons, and a game that hasn't changed at all for STILL frames (whatever is pressed;
// the longest wait in a set-up is about two seconds) goes back to it and tries that step again, a little later each time.
// A set-up only opens menus, so nothing but its own presses since then is undone. More than TRIES times at one step:
// left to the set-up's own limits, which end it back at the kept moment.
// (v176) It happened again, in the Rare Candies' party menu (which nothing guarded) and in the PC, and the kept moment froze
// again too. So the second time at a step, and for the Rare Candies at once, the game leaves the menu its own way: back
// to the map with what it calls when any menu closes (CB2_ReturnToField, 0x080567DD), from any of them, answering or not
// (unstick). That sets up the map, its tasks and its palettes anew, and keeps the party, the boxes and the bag as they are.
const FROZE = { STILL: 1200, SURE: 180, TRIES: 2, BACK: 0x080567DD, STATE: 0x03003528, FADE: 0x02037AB8, SCRIPT: 0x03000EA8, hs: null, hn: 0 };
/** What moves when a menu takes a button: which screen, its tasks, every cursor the set-up uses. */
function menuSig() {
  const h = [rd32(LA.CB2), activeTasks().join()];
  for (const [a, n] of [[PM.SLOT2 - 2, 6], [CA.MENU_CUR, 1], [PC.AREA, 2], [CA.BAG_ROW, 16], [CA.BAG_TOP, 16], [PM.POUCH_ROW, 4], [CA.ITEM, 2], [LA.PARTY_N, 1]]) h.push(rd(a, n).join('.'));
  const box = rd32(PC.CUR_BOX); if (box >= 0x02000000 && box < 0x02040000) h.push(rd(box, 1)[0]);
  for (let s = 0; s < 6; s++) h.push(rd(LA.PARTY + 100 * s, 4).join('.'), heldItem(s), (partyMoves(s) || []).join('.'));
  return h.join('|');
}
/** Keeps the whole machine before a step, once a step, when the game is waiting for a button (the map, or the party menu's list). */
function keepBefore(p) {
  if (p.keptAt === p.si) return;
  const cb2 = rd32(LA.CB2);
  if (cb2 === PA.CB2_PARTY) { const t = activeTasks(); if (!t.includes(CA.T_PICK) || t.includes(PM.T_CTX) || rd(CA.PARTY_ACTION, 1)[0] !== 0) return; }
  else if (cb2 !== CA.CB2_FIELD || p.presses) return;   // the map: only before the first press
  p.keptAt = p.si; p.froze = 0;
  try { p.kept = { state: core.saveState(), at: pilotCopy(p) }; } catch (e) { p.kept = null; }   // no memory for it: as before v159
}
const newPilot = (id, goal) => ({ id, goal, hold: 0, gap: 0, key: 0, frames: 0, presses: 0, moves: 0, out: 0, wait: 0, opens: 0, locked: 0, si: 0, stepsDone: 0, idle: 0, gone: 0, pages: 0, boxes: 0, pcMenuMoves: 0, pcArmed: null, rlOdd: 0, rlSince: 0, rlSt: -1, rlTries: 0 });
function pilotCopy(p) { const o = {}; for (const k in p) if (k !== 'kept' && k !== 'goal' && k !== 'seen') o[k] = p[k] && typeof p[k] === 'object' ? JSON.parse(JSON.stringify(p[k])) : p[k]; return o; }
/** Back to the kept moment: the game, and (again: true) the set-up as it was then. false: there is none, or it won't load. */
function thaw(p, again) {
  const k = p.kept; if (!k || !core) return false;
  const log = (p.seen = p.seen || []);
  if (log.length < 6) log.push({ at: p.si, cb2: rd32(LA.CB2).toString(16), act: rd(CA.PARTY_ACTION, 1)[0], tasks: activeTasks().map(t => t.toString(16)).join() });   // for the run log: where it froze
  frozeNote('back');
  try { core.loadState(k.state); } catch (e) { p.kept = null; return false; }
  if (!again) return true;
  const keep = { goal: p.goal, kept: k, seen: p.seen, froze: (p.froze || 0) + 1, presses: p.presses };
  for (const x of Object.keys(p)) delete p[x];
  Object.assign(p, pilotCopy(k.at), keep, { key: 0, hold: 0, gap: 40 + 37 * keep.froze, still: 0, sig: null });
  return true;
}
/** Everyone in the party and the boxes: a Pokémon on its way between the two is in neither. */
function everyone() {
  const out = [], R = self.RRPC;
  for (let s = 0; s < 6; s++) { const x = rd32(LA.PARTY + 100 * s); if (x) out.push(x); }
  if (R) for (let b = 0; b < R.BOXES; b++) { const d = rd(R.LAYOUT.box[b], R.PER_BOX * R.MON); for (let s = 0; s < R.PER_BOX; s++) { const o = R.MON * s; if (d[o + 0x1C] | d[o + 0x1D] << 8) out.push((d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0); } }
  return out;
}
/** Where the game froze, for the run log: the screen, its tasks, its fade, its own view of the buttons, and who held what. */
function frozeNote(how) {
  const hex = (a, n) => Array.from(rd(a, n)).map(x => x.toString(16).padStart(2, '0')).join('');
  post({ type: 'froze', how, goal: pilot ? pilot.goal.kind : 'hands', at: pilot ? pilot.si : 0, cb2: rd32(LA.CB2).toString(16), tasks: activeTasks().map(t => t.toString(16)).join(), act: rd(CA.PARTY_ACTION, 1)[0], slot: rd(PA.PARTY_SLOT, 1)[0], fade: hex(FROZE.FADE, 12), main: hex(0x030030F0, 64), keys });
}
/** (v176) Out of a menu that answers nothing, to the map. false: not one of those, or a Pokémon is between the party and a box. */
function unstick(p) {
  const cb2 = rd32(LA.CB2), t = activeTasks();
  if (!core.iwram || rd(LA.MAIN_STATE, 1)[0] & 2) return false;   // in a battle
  const menu = [PA.CB2_PARTY, CA.CB2_BAG, PM.CB2_POUCH, PC.CB2].includes(cb2) || (cb2 === CA.CB2_FIELD && (t.includes(CA.T_START) || (!!p && p.noScene && rd(FROZE.SCRIPT, 1)[0] === 2)));   // (2: no script runs)
  if (!menu || (cb2 === PA.CB2_PARTY && rd(PA.PARTY_SLOT - 1, 1)[0] & 15)) return false;   // a script's own party menu: it waits for its answer
  if (cb2 === PC.CB2) { if (p ? !p.all : !(t.includes(PC.T_MAIN) || t.includes(PC.T_MENU))) return false; if (p) { const now = new Set(everyone()); if (!p.all.every(x => now.has(x))) return false; } }
  frozeNote('map');
  const w = core.iwram(), e = core.ewram(), put = (m, o, v) => { for (let i = 0; i < 4; i++) m[o + i] = v >>> 8 * i & 0xFF; };
  put(w, LA.CB2 - 0x03000000, FROZE.BACK); w[FROZE.STATE - 0x03000000] = 0; e[FROZE.FADE + 7 - 0x02000000] &= 0x7F;
  let n = 0; for (let s = 0; s < 6; s++) if (rd32(LA.PARTY + 100 * s)) n++;   // the PC counts the party only on its way out
  e[LA.PARTY_N - 0x02000000] = n;
  return true;
}
/** The goal at hand out of the frozen menu, and on from the map with what it had done. */
function pilotUnstick(p) {
  if (!unstick(p)) return false;
  const keep = { si: p.si, stepsDone: p.stepsDone, presses: p.presses, used: p.used, lv0: p.lv0, lvSeen: p.lvSeen, sp0: p.sp0, missed: p.missed, nolearn: p.nolearn, kept: p.kept, keptAt: p.keptAt, seen: p.seen, all: p.all, done: p.done, why: p.why, froze: (p.froze || 0) + 1, gap: 90 };
  const q = newPilot(p.id, p.goal); for (const x of Object.keys(p)) delete p[x];
  for (const k in keep) if (keep[k] !== undefined) q[k] = keep[k];
  Object.assign(p, q); return true;
}
/** The same for the hands, who get out of whatever menu a page closed half way left open: one that answers nothing. */
function handsFrozen() {
  const cb2 = rd32(LA.CB2); if (![PA.CB2_PARTY, CA.CB2_BAG, PC.CB2].includes(cb2)) { FROZE.hs = null; FROZE.hn = 0; return; }
  if (core.frameCount() % 4) return;
  const sig = menuSig(); if (sig !== FROZE.hs) { FROZE.hs = sig; FROZE.hn = 0; return; }
  if ((FROZE.hn += 4) >= FROZE.STILL) { FROZE.hn = 0; unstick(null); }
}
/** Every frame of a set-up, and (v176) of the Rare Candies: true when the game was frozen and has just gone back. */
function frozen(p) {
  if (p.frames % 4) return false;
  const sig = menuSig();
  if (sig !== p.sig) { p.sig = sig; p.still = 0; return false; }
  p.still = (p.still || 0) + 4;
  if (p.still < FROZE.STILL || (p.froze || 0) >= FROZE.TRIES || rd32(LA.CB2) === CA.CB2_EVO) return false;   // (an evolution plays by itself)
  if (p.goal.kind !== 'party') return pilotUnstick(p);
  return (p.froze ? pilotUnstick(p) : false) || thaw(p, true);
}
/** One step on a grid of two columns toward `want`: the column first, then the row. */
function gridKey(at, want) {
  if ((at & 1) !== (want & 1)) return (want & 1) > (at & 1) ? PA.K.RIGHT : PA.K.LEFT;
  return (want >> 1) > (at >> 1) ? PA.K.DOWN : PA.K.UP;
}
/** The party slot holding the Pokemon with this personality (the party menu's slot while it's open), or -1. */
function partySlotOf(pid) {
  const n = Math.min(6, rd(LA.PARTY_N, 1)[0]);
  for (let s = 0; s < n; s++) if (rd32(LA.PARTY + 100 * s) === pid >>> 0) return s;
  return -1;
}
/** The keys to hold this frame for the goal (0 while it waits for the game). */
/** (v131) A cursor press toward an entry, counted against the goal's limit (p.moves; answers the count). In a list
 *  (`left`: the rows still to go) only a press that didn't bring the cursor nearer counts, so a long way down is no stop:
 *  before, a TM Case or a bag with more rows than the limit ended the goal 'stuck' halfway down. In a menu every press
 *  counts, as before. */
function cursorPress(p, left) {
  if (left == null || p.left == null || left >= p.left) p.moves++;
  p.left = left == null ? null : left;
  return p.moves;
}
function pilotKeys() {
  const p = pilot, K = PA.K, g = p.goal;
  p.frames++;
  if (g.kind === 'replay') return replayKeys(p, g);
  if (g.kind === 'party' && !p.all && g.steps.some(x => x.op === 'deposit' || x.op === 'withdraw')) p.all = everyone();
  if ((g.kind === 'party' || g.kind === 'candy' || g.kind === 'forget') && frozen(p)) return 0;
  if (p.hold > 0) { p.hold--; return p.key; }
  if (p.gap > 0) { p.gap--; return 0; }
  // (v125) the time is counted from the last step done (a set-up's step, a candy's level): a long set-up at fast-forward
  // (25 steps for Terry, Dec 20) ran past four minutes of game time in all and stopped 'slow' with its TMs not taught
  const prog = `${p.si || 0}|${p.stepsDone || 0}|${p.lvSeen == null ? '' : p.lvSeen}`;
  if (prog !== p.progAt) { p.progAt = prog; p.frames = 0; }
  if (p.frames > 60 * (g.kind === 'shop' ? 180 : g.kind === 'candy' || g.kind === 'forget' ? 240 : g.kind === 'party' ? 120 : g.fly ? 60 : 30)) { pilotEnd(false, 'slow', { done: p.stepsDone }); return 0; }
  const press = (k, gap) => { p.key = k; p.hold = 2; p.gap = gap || 8; p.presses++; return k; };
  if (g.kind === 'candy') return candyKeys(p, g, press);
  if (g.kind === 'use') return useKeys(p, g, press);
  if (g.kind === 'shop') return shopKeys(p, g, press);
  if (g.kind === 'forget') return forgetKeys(p, g, press);
  if (g.kind === 'party') { keepBefore(p); return setupKeys(p, g, press); }
  if (g.kind === 'press') { if (p.presses) { pilotEnd(true); return 0; } return press(K[g.key] || K.B, 6); }
  if (g.kind === 'pair') return pairKeys(p, g, press);
  const cb2 = rd32(LA.CB2), ctl = rd32(PA.CTRL), menu = ctl === PA.ACT_MENU || ctl === PA.MOVE_MENU;
  // the choice is in: once the battle carries on (your controller out of its menus for a moment), the game has taken it
  if (p.chosen && cb2 === PA.CB2_BATTLE && !menu) { if (++p.out >= 12) pilotEnd(true); return 0; }
  if (cb2 === PA.CB2_BATTLE && ctl === PA.ACT_MENU) {
    if (p.chosen) { pilotEnd(false, 'refused'); return 0; }
    if (g.kind === 'ball') { p.chosen = true; return press(K.L, 12); }   // Radical Red's own shortcut: L throws a ball at a wild Pokémon
    const want = { move: 0, switch: 2, run: 3 }[g.kind];
    if (want == null) { pilotEnd(false, 'menu'); return 0; }
    const at = rd(PA.ACT_CUR, 1)[0];
    if (at !== want) { if (++p.moves > 10) { pilotEnd(false, 'stuck'); return 0; } return press(gridKey(at, want)); }
    if (g.kind === 'run') p.chosen = true;
    return press(K.A, 12);
  }
  if (cb2 === PA.CB2_BATTLE && ctl === PA.MOVE_MENU) {
    if (p.chosen) { pilotEnd(false, 'refused'); return 0; }
    if (g.kind !== 'move') return press(K.B, 12);   // the move menu, but the goal is a switch or run: back out first
    const mv = rd(LA.MONS + 0x0C, 8), slot = [0, 1, 2, 3].findIndex(i => (mv[2 * i] | mv[2 * i + 1] << 8) === g.id);
    if (slot < 0) { pilotEnd(false, 'nomove'); return 0; }
    const at = rd(PA.MOVE_CUR, 1)[0];
    if (at !== slot) { if (++p.moves > 10) { pilotEnd(false, 'stuck'); return 0; } return press(gridKey(at, slot)); }
    p.chosen = true;
    return press(K.A, 12);
  }
  if (cb2 === PA.CB2_PARTY) {
    if (g.kind !== 'switch') { pilotEnd(false, 'party'); return 0; }
    if (!p.inParty) { p.inParty = true; p.gap = 30; return 0; }   // let the menu fade in and order the party
    if (p.chosen) { if (++p.wait > 150) pilotEnd(false, 'refused'); return 0; }   // still open well after Shift: it said no
    if (p.picked) { p.chosen = true; return press(K.A, 20); }   // the small menu: Shift is first
    const slot = partySlotOf(g.pid);
    if (slot < 0) { pilotEnd(false, 'nomon'); return 0; }
    const at = rd(PA.PARTY_SLOT, 1)[0];
    if (at !== slot) { if (++p.moves > 12) { pilotEnd(false, 'stuck'); return 0; } return press(at > 5 ? K.UP : gridKey(at, slot)); }
    p.picked = true;
    return press(K.A, 40);
  }
  return 0;   // a message, a fade, someone else's turn: wait
}

/** (v157) A double battle's turn: { kind: 'pair', acts: [{ k, kind: 'move', id, foe } | { k, kind: 'switch', pid }] }, k 0 your
 *  left battler, 1 your right one. The game asks each in turn (each has its own controller and cursors: battlers 0 and 2),
 *  the target after a move that needs one (gMultiUsePlayerCursor, battlers 1 and 3 theirs, 0 and 2 yours). `at` is the
 *  battler the move is aimed at. It answers once both choices are in and the turn is under way. */
function pairKeys(p, g, press) {
  const K = PA.K, cb2 = rd32(LA.CB2), ctl = [0, 1].map(k => rd32(PA.CTRL + 8 * k)), asks = c => c === PA.ACT_MENU || c === PA.MOVE_MENU || c === PA.TARGET_MENU;
  if (!p.in) p.in = [false, false];
  if (cb2 === PA.CB2_PARTY) {
    const a = g.acts.find(x => x.k === p.now);
    if (!a || a.kind !== 'switch') { pilotEnd(false, 'party'); return 0; }
    if (!p.inParty) { p.inParty = true; p.picked = false; p.wait = 0; p.gap = 30; return 0; }
    if (p.in[a.k]) { if (++p.wait > 150) pilotEnd(false, 'refused'); return 0; }
    if (p.picked) { p.in[a.k] = true; return press(K.A, 20); }
    const slot = partySlotOf(a.pid);
    if (slot < 0) { pilotEnd(false, 'nomon'); return 0; }
    const at = rd(PA.PARTY_SLOT, 1)[0];
    if (at !== slot) { if (++p.moves > 24) { pilotEnd(false, 'stuck'); return 0; } return press(at > 5 ? K.UP : gridKey(at, slot)); }
    p.picked = true;
    return press(K.A, 40);
  }
  p.inParty = false;
  if (cb2 !== PA.CB2_BATTLE) return 0;
  const k = ctl.findIndex(asks);
  if (k < 0) { if (g.acts.every(a => p.in[a.k]) && ++p.out >= 12) pilotEnd(true); return 0; }
  p.out = 0; p.now = k;
  const a = g.acts.find(x => x.k === k);
  if (!a) { pilotEnd(false, 'nopick'); return 0; }
  const c = ctl[k], cur = b => rd(b + 2 * k, 1)[0];
  if (c === PA.ACT_MENU) {
    if (p.in[k]) { pilotEnd(false, 'refused'); return 0; }
    const want = a.kind === 'switch' ? 2 : 0, at = cur(PA.ACT_CUR);
    if (at !== want) { if (++p.moves > 24) { pilotEnd(false, 'stuck'); return 0; } return press(gridKey(at, want)); }
    return press(K.A, 12);
  }
  if (a.kind !== 'move') return press(K.B, 12);
  if (c === PA.MOVE_MENU) {
    const mv = rd(LA.MONS + 0x58 * 2 * k + 0x0C, 8), slot = [0, 1, 2, 3].findIndex(i => (mv[2 * i] | mv[2 * i + 1] << 8) === a.id);
    if (slot < 0) { pilotEnd(false, 'nomove'); return 0; }
    if (p.in[k]) { pilotEnd(false, 'refused'); return 0; }
    const at = cur(PA.MOVE_CUR);
    if (at !== slot) { if (++p.moves > 24) { pilotEnd(false, 'stuck'); return 0; } return press(gridKey(at, slot)); }
    p.in[k] = true;   // a move that asks for its target comes back through the target menu
    return press(K.A, 14);
  }
  const at = rd(PA.TARGET, 1)[0];
  if (a.at != null && at !== a.at) { if (++p.moves > 24) { pilotEnd(false, 'stuck'); return 0; } return press(K.RIGHT, 10); }
  p.in[k] = true;
  return press(K.A, 14);
}

// ---------------- Rare Candies up to a level, anywhere out of battle (v55) ----------------
// The goal { kind: 'candy', pid, to, stopAt, evo }: from the map, Start -> Bag -> the Items pocket -> Rare Candy -> Use
// -> the Pokémon with that personality, again until it is level `to` (Radical Red keeps the party menu open between
// candies), then back out to the map. Each step reads which screen is up (the main callback and the game's active
// tasks) and where its cursor is, and checks the level after each candy. It stops when the game says no ("It won't
// have an effect because of the level cap": why 'cap'), when the candies run out ('nocandy'), and, with `stopAt`, once
// the level reaches `to` without closing the level-up message: the page asks for that when a move prompt comes next
// (that choice is the player's). `evo`: press A through an evolution (A never cancels one). Addresses (Radical Red
// 4.1, found in the game): the Start menu's cursor, item count and order (2 is the Bag) at 0x020370F4/F5/F6; the bag's
// pocket (0 Items) and, per pocket, its row on screen and rows scrolled past at 0x0203AD02/04/0A (gBagMenuState); the
// pockets' item lists (gBagPockets: pointer, size) at 0x0203988C, ids and counts as they are; the item menu's cursor
// (0 Use) at 0x0203ADE6; the item in use (gSpecialVar_ItemId) at 0x0203AD30; the party menu's action (3: use an item)
// at 0x0203B0AB; the tasks (gTasks: 16 of 40 bytes, function, active) at 0x03005090.
const CA = {
  CB2_FIELD: 0x080565B5, CB2_BAG: 0x08107EE1, CB2_EVO: 0x080CE711, TASKS: 0x03005090,
  START_CUR: 0x020370F4, START_N: 0x020370F5, START_ORDER: 0x020370F6, MENU_CUR: 0x0203ADE6, ITEM: 0x0203AD30,
  BAG_POCKET: 0x0203AD02, BAG_ROW: 0x0203AD04, BAG_TOP: 0x0203AD0A, POCKETS: 0x0203988C, PARTY_ACTION: 0x0203B0AB,
  RARE_CANDY: 0x44,
  T_START: 0x0806F1F1, T_BAG: 0x08108F0D, T_BAG_BUSY: 0x08108CFD, T_ITEM_MENU: 0x08109BE5, T_PICK: 0x0811FB29,
  T_LEVEL: 0x080B39DD, T_NO_EFFECT: 0x081255BD,
  // a move offered ("... wants to learn ...", its Yes/No, then on to the summary screen: one task after the other, with no
  // PM.T_YESNO) and the summary screen that picks the move to forget
  // T_STOP: "Stop trying to teach ...?", its text and its Yes/No (Yes first). No goes back to the question before it
  T_STOP: [0x0812613D, 0x08126171],
  T_PROMPT: [0x08125D89, 0x08125DBD, 0x08125E1D], CB2_SUMMARY: [0x08135C35, 0x08137EE9],
};
function activeTasks() {
  const b = rd(CA.TASKS, 16 * 40), out = [];
  for (let i = 0; i < 16; i++) if (b[40 * i + 4]) out.push((b[40 * i] | b[40 * i + 1] << 8 | b[40 * i + 2] << 16 | b[40 * i + 3] << 24) >>> 0);
  return out;
}
/** Where an item is in a pocket's list, and how many there are ({ at: -1 } when there are none). (v142) An empty slot isn't
 *  the end: giving the last berry of a kind leaves one, and the game only closes the gap when the pocket is opened. Before,
 *  every berry after it counted as not there. The slot is read again each frame, so a gap closing is followed. */
function bagFind(pocket, id) {
  const ptr = rd32(CA.POCKETS + 8 * pocket), size = rd16(CA.POCKETS + 8 * pocket + 4);
  if (ptr < 0x02000000 || ptr + 4 * size > 0x02040000) return { at: -1, n: 0 };
  const b = rd(ptr, 4 * size);
  for (let i = 0; i < size; i++) {
    const it = b[4 * i] | b[4 * i + 1] << 8;
    if (it === id) return { at: i, n: b[4 * i + 2] | b[4 * i + 3] << 8 };
  }
  return { at: -1, n: 0 };
}
/** The keys for a candy goal this frame (see above). p.done: the candies are in (why in p.why); then it backs out. */
function candyKeys(p, g, press) {
  const K = PA.K, cb2 = rd32(LA.CB2), t = activeTasks(), has = f => t.includes(f);
  // (v121) g.close: only back out of the bag and the menu that an earlier goal left open (g.stay, below); g.cur0: where
  // the player had the Start menu's cursor when the first of those goals opened it
  if (p.cur0 == null && g.cur0 != null) p.cur0 = g.cur0;
  if (g.close && !p.done) { p.done = true; p.why = 'done'; }
  const slot = g.close ? -1 : partySlotOf(g.pid), IT = g.item || CA.RARE_CANDY;
  // (v164) g.item: something it evolves with (a stone, the Link Cable) instead of candies, used once: done when it's another species
  if (g.item && slot >= 0) {
    const sp = rd16(LA.PARTY + 100 * slot + 32); if (p.sp0 == null) p.sp0 = sp;
    if (!p.done && sp !== p.sp0 && cb2 !== CA.CB2_EVO) { p.done = true; p.why = 'done'; }
  }
  if (slot < 0 && !g.close && cb2 !== CA.CB2_EVO) { pilotEnd(false, 'nomon'); return 0; }
  const lv = slot < 0 ? p.lvSeen : rd(LA.PARTY + 100 * slot + 84, 1)[0];
  if (p.lvSeen == null) p.lv0 = lv;
  if (lv !== p.lvSeen) { if (p.lvSeen != null && lv > p.lvSeen) p.used = (p.used || 0) + (lv - p.lvSeen); p.lvSeen = lv; p.moves = 0; }
  if (!p.done && !g.item && lv >= g.to) { p.done = true; p.why = 'done'; }
  const finish = why => { if (!p.done) { p.done = true; p.why = why; } };
  const move = (k, left) => { if (cursorPress(p, left) > 80) { pilotEnd(false, 'stuck'); return 0; } return press(k, 10); };
  if (cb2 === PA.CB2_BATTLE) { pilotEnd(false, 'battle'); return 0; }
  if (cb2 === CA.CB2_EVO) {   // an evolution: it plays by itself; A moves its messages on (B is never pressed here)
    if (!g.evo) { pilotEnd(false, 'evolving'); return 0; }
    return press(K.A, 30);
  }
  // (v79) g.auto: the Coach picks the new moves. A answers "Delete a move to make room?" Yes and moves on to the screen
  // that picks the move to forget; there it stops, and the page sends the pick (the 'forget' goal below)
  if (CA.CB2_SUMMARY.includes(cb2)) { pilotEnd(true, 'prompt'); return 0; }
  if (cb2 === PA.CB2_PARTY && CA.T_PROMPT.some(has)) {
    if (!g.auto) { pilotEnd(true, 'prompt'); return 0; }   // the player's choice
    // (v121) "Delete a move to make room for ...?" is up: it stops there, and the 'forget' goal answers it once the page
    // has picked (No keeps the four: "Stop trying to teach ...?" Yes; Yes goes on to the screen that picks the move)
    if (has(PM.T_YESNO)) { pilotEnd(true, 'prompt', { ask: true }); return 0; }
    if ((p.asks = (p.asks || 0) + 1) > 40) { pilotEnd(false, 'stuck'); return 0; }
    return press(K.A, 24);   // "... wants to learn ...": on to the question
  }
  if (cb2 === PA.CB2_PARTY && CA.T_STOP.some(has)) {   // (v144) "Stop trying to teach ...?": Yes, however it came up (B only goes round in a circle)
    if (has(CA.T_STOP[1]) && rd(CA.MENU_CUR, 1)[0] !== 0) return move(K.UP);
    if ((p.asks = (p.asks || 0) + 1) > 40) { pilotEnd(false, 'stuck'); return 0; }
    return press(K.A, 24);
  }
  if (cb2 === PA.CB2_PARTY) {
    if (rd(CA.PARTY_ACTION, 1)[0] !== 3 || rd16(CA.ITEM) !== IT) { if (p.done) return press(K.B, 20); pilotEnd(false, 'party'); return 0; }
    if (has(CA.T_PICK)) {
      if (p.capped) finish('cap');
      // (v121) g.stay: the next Pokémon's Rare Candies come straight after, so the party menu stays up with the Rare
      // Candy in hand (the next goal starts from here; a 'close' goal backs out once there's no one left)
      if (p.done && g.stay && !g.close && (p.why === 'done' || p.why === 'cap')) { pilotEnd(true, p.why, { open: true, cur0: p.cur0 != null ? p.cur0 : null }); return 0; }
      if (p.done) return press(K.B, 20);
      if (bagFind(0, IT).n <= 0) { finish('nocandy'); return press(K.B, 20); }
      const at = rd(PA.PARTY_SLOT, 1)[0];
      if (at !== slot) return move(at > 5 ? K.UP : gridKey(at, slot));
      return press(K.A, 24);
    }
    if (has(CA.T_NO_EFFECT)) { p.capped = true; return press(K.A, 20); }
    if (lv >= g.to && g.stopAt && !g.auto) { pilotEnd(true, 'prompt'); return 0; }   // a move prompt comes next: that's the player's
    return press(K.A, 20);   // the level-up message, a move learned by itself: on
  }
  if (cb2 === CA.CB2_BAG) {
    if (has(CA.T_BAG_BUSY)) return 0;   // the bag still opening
    if (has(CA.T_ITEM_MENU)) {
      if (p.done) return press(K.B, 16);
      const at = rd(CA.MENU_CUR, 1)[0];
      if (at !== 0) return move(K.UP);
      return press(K.A, 30);
    }
    if (!has(CA.T_BAG)) return 0;
    if (p.done) return press(K.B, 40);
    const pocket = rd16(CA.BAG_POCKET);
    if (pocket !== 0) return move(K.LEFT);
    const c = bagFind(0, IT);
    if (c.at < 0 || c.n <= 0) { finish('nocandy'); return press(K.B, 40); }
    const at = rd16(CA.BAG_ROW) + rd16(CA.BAG_TOP);   // the Items pocket's
    if (at !== c.at) return move(at < c.at ? K.DOWN : K.UP, Math.abs(at - c.at));
    return press(K.A, 24);
  }
  if (cb2 === CA.CB2_FIELD) return fieldKeys(p, 2, has, press, move, (ok, why) => pilotEnd(ok, why));
  return 0;   // a screen fading in or out: wait
}
/** (v163) The Poké Rider used: to the place on the fly map (its cursor: a pointer to x and y), A, and down there. */
const FM = { CB2: 0x080C08B5, TASK: 0x080C4F09, CURSOR: 0x020399E4 };
function flyKeys(p, to, press, cb2, t) {
  const K = PA.K, sb = rd32(0x03005008);
  p.sky = (p.sky || 0) + 1;
  if (cb2 === PA.CB2_BATTLE) { pilotEnd(false, 'battle'); return 0; }
  if (cb2 === FM.CB2) {
    p.map = true; p.sky = 0;
    if (!t.includes(FM.TASK)) return 0;   // fading in or out
    if (p.flew) { if (++p.flew > 120) { p.flew = 0; p.back = true; return press(K.B, 60); } return 0; }   // it won't take that place: out again
    if (p.back) return press(K.B, 60);
    const c = rd32(FM.CURSOR), x = rd16(c), y = rd16(c + 2), dx = to.at[0] - x, dy = to.at[1] - y;
    if (c < 0x02000000 || c > 0x0203FFFC || x > 40 || y > 40) return 0;
    if (dx || dy) { if (++p.moves > 90) { p.moves = 0; p.back = true; } return press(dx ? (dx > 0 ? K.RIGHT : K.LEFT) : dy > 0 ? K.DOWN : K.UP, 10); }
    p.flew = 1; return press(K.A, 20);
  }
  if (cb2 !== CA.CB2_FIELD) return 0;
  if (p.flew && rd(sb + 4, 1)[0] === to.g && rd(sb + 5, 1)[0] === to.n && !rd(0x03000F9C, 1)[0] && p.sky > 60) { pilotEnd(true, 'done'); return 0; }
  if (p.sky > (p.flew ? 900 : 180)) pilotEnd(false, p.back ? 'nospot' : 'nofly');   // "You can't use the PokéRide here.", or it backed out
  return 0;
}
/** (v151) The goal { kind: 'use', id }: from the map, Start -> Bag -> the Items pocket -> that item -> Use, for one that
 *  works on the spot (a Repel). Done once there's one fewer; then it backs out as the candies do. (v152) `pocket` 1: a Key
 *  Item used on the map (the Old Rod): it isn't used up, so it's done once the map is back after Use. (v168) `reg`: not used but put on
 *  the Select button (Register, the line under Use), then out again.
 *  (v163) `fly`: the Poké Rider, to { g, n, at: [x, y] } (hands.js FLY): then the cursor of the fly map to that place and A. */
/** (v164) { kind: 'shop', sell: [items], buy: [[row, item, how many]] }: someone in a shop has been spoken to ("May I help you?"
 *  Buy, Sell, See Ya!). Sells all it has of each item named (Down at one goes round to all of them), buys one at a time by its
 *  row in the shop's list, then See Ya!. An item the shop won't take or that costs too much is left after two tries. Every
 *  screen is known by its callback and task; answers { sold, bought, money }. */
const SH = { CB2_BUY: 0x0809ADE5, T_MENU: 0x0809AC11, T_LIST: 0x0809BBC1, T_BUY_N: 0x0809BD8D, T_SELL_N: 0x0810A85D, T_LISTMENU: 0x08106ECD };
function shopKeys(p, g, press) {
  const K = PA.K, cb2 = rd32(LA.CB2), t = activeTasks(), has = f => t.includes(f), money = () => rd32(rd32(LA.SB1_PTR) + 0x290);
  if (!p.st) { p.st = { try: {}, sold: [], bought: [], seen: false, quiet: 0 }; p.st.m0 = money(); }
  const q = p.st, count = id => bagFind(0, id).n;
  if (q.want && q.want.n !== count(q.want.id)) { (q.want.n > count(q.want.id) ? q.sold : q.bought).push(q.want.id); q.want = null; }
  const sell = (g.sell || []).filter(id => count(id) > 0 && (q.try[id] || 0) < 2), buy = (g.buy || []).filter(b => (q.try[b[1]] || 0) < b[2] + 1 && q.bought.filter(id => id === b[1]).length < b[2]);
  const move = (k, left) => { if (cursorPress(p, left) > 80) { pilotEnd(false, 'stuck'); return 0; } return press(k, 10); };
  if (cb2 === PA.CB2_BATTLE) { pilotEnd(false, 'battle'); return 0; }
  if (cb2 === CA.CB2_FIELD) {
    if (has(SH.T_MENU)) {
      q.seen = true; q.quiet = 0;
      const want = sell.length ? 1 : buy.length ? 0 : 2, at = rd(CA.MENU_CUR, 1)[0];
      if (at !== want) return move(at < want ? K.DOWN : K.UP);
      return press(K.A, 40);
    }
    if (!rd(FL.LOCKED, 1)[0]) { if (++q.quiet > 40) pilotEnd(q.seen, q.seen ? 'done' : 'noshop', { sold: q.sold, bought: q.bought, money: money() }); return 0; }
    q.quiet = 0;
    return press(K.A, 24);   // "May I help you?", "Please come again!"
  }
  if (cb2 === SH.CB2_BUY) {
    if (has(SH.T_LIST)) {
      if (!buy.length) return press(K.B, 40);
      let at = null;
      for (let i = 0; i < 16 && at == null; i++) { const a = CA.TASKS + 40 * i; if (rd(a + 4, 1)[0] && rd32(a) === SH.T_LISTMENU) at = rd16(a + 8 + 24) + rd16(a + 8 + 26); }
      if (at == null) return 0;
      const [row, id] = buy[0];
      if (at !== row) return move(at < row ? K.DOWN : K.UP, Math.abs(at - row));
      q.try[id] = (q.try[id] || 0) + 1; q.want = { id, n: count(id) };
      return press(K.A, 40);
    }
    return press(K.A, 30);   // how many (one), Yes, "Here you are!", "You don't have enough money."
  }
  if (cb2 === CA.CB2_BAG) {
    if (has(CA.T_BAG_BUSY)) return 0;
    if (has(CA.T_BAG)) {
      q.n = false;
      if (!sell.length) return press(K.B, 40);
      const pk = rd16(CA.BAG_POCKET); if (pk !== 0) return move(K.LEFT);
      const id = sell[0], c = bagFind(0, id), at = rd16(CA.BAG_ROW) + rd16(CA.BAG_TOP);
      if (at !== c.at) return move(at < c.at ? K.DOWN : K.UP, Math.abs(at - c.at));
      q.try[id] = (q.try[id] || 0) + 1; q.want = { id, n: c.n };
      return press(K.A, 40);
    }
    if (has(SH.T_SELL_N) && !q.n) { q.n = true; return press(K.DOWN, 16); }   // from one round to all of them
    return press(K.A, 30);
  }
  return 0;
}
function useKeys(p, g, press) {
  const K = PA.K, cb2 = rd32(LA.CB2), t = activeTasks(), has = f => t.includes(f), key = g.pocket === 1, c = bagFind(key ? 1 : 0, g.id);
  if (p.n0 == null) p.n0 = c.n;
  if (key && c.at < 0) { pilotEnd(false, 'none'); return 0; }
  if (g.fly && p.used && cb2 !== CA.CB2_BAG) return flyKeys(p, g.fly, press, cb2, t);
  if (key && p.used && cb2 !== CA.CB2_BAG) { if (cb2 === CA.CB2_FIELD || cb2 === PA.CB2_BATTLE) pilotEnd(true, 'done'); return 0; }
  if (g.reg && !p.done && rd16(rd32(LA.SB1_PTR) + 0x3D24) === g.id) { p.done = true; p.why = 'done'; }
  if (!key && !p.done && c.n < p.n0) { p.done = true; p.why = 'done'; }
  if (!key && !p.done && c.n <= 0) { p.done = true; p.why = 'none'; }
  const move = (k, left) => { if (cursorPress(p, left) > 80) { pilotEnd(false, 'stuck'); return 0; } return press(k, 10); };
  if (cb2 === PA.CB2_BATTLE) { pilotEnd(false, 'battle'); return 0; }
  if (cb2 === CA.CB2_BAG) {
    if (has(CA.T_BAG_BUSY)) return 0;
    if (has(CA.T_ITEM_MENU)) { if (p.done) return press(K.B, 16); const row = g.reg ? 1 : 0, cur = rd(CA.MENU_CUR, 1)[0]; if (cur !== row) return move(cur < row ? K.DOWN : K.UP); p.used = key && !g.reg; return press(K.A, 30); }
    if (key && p.used) return 0;   // the bag closing
    if (!has(CA.T_BAG)) return press(K.B, 24);   // "... used the Repel": on
    if (p.done) return press(K.B, 40);
    const pk = rd16(CA.BAG_POCKET), want = key ? 1 : 0;
    if (pk !== want) return move(pk < want ? K.RIGHT : K.LEFT);
    const top = key ? 2 : 0, at = rd16(CA.BAG_ROW + top) + rd16(CA.BAG_TOP + top);
    if (at !== c.at) return move(at < c.at ? K.DOWN : K.UP, Math.abs(at - c.at));
    return press(K.A, 24);
  }
  if (cb2 === CA.CB2_FIELD) return fieldKeys(p, 2, has, press, move, (ok, why) => pilotEnd(ok, why));
  return 0;
}
// ---------------- (v79) the move to forget, picked for you ----------------
// The goal { kind: 'forget', slot }: the summary screen that picks the move to forget is up (a Rare Candy or an
// evolution offered a move with four known, and A said Yes). slot 0-3 forgets that move; 4 is the new move itself, which
// keeps the four ("Stop trying to teach ...?" Yes). Where that screen keeps its cursor isn't known, so the goal finds it
// first, in the game's memory: Down, Down, Up, Up (or the other way round, from the bottom row), and the one byte that
// went 0-1-2-1-0 with them is the cursor. Only when exactly that is found (copies of it agreeing) does it move the
// cursor to `slot` and press A; anything else ends it with 'pickodd' and nothing chosen (the screen stays up for you).
// After the pick it presses only A (Yes is first on every question here; A never cancels an evolution) until the party
// menu picks a Pokémon again or the map is back: 'done', with the moves the game now has (moves: in party order).
const FG = { WAIT: 70, STEP: 26, MAX_COPIES: 3 };
const MOVE_NEW = 4;   // the summary screen's row for the new move itself (the forget goal's slot that keeps the four)
/** The Pokémon's four moves in its party slot (Radical Red keeps party data in order, unencrypted: the moves at +44),
 *  or null when the data is the vanilla, encrypted kind. */
function partyMoves(slot) {
  const o = LA.PARTY + 100 * slot, b = rd(o, 80);
  if ((b[28] | b[29] << 8) !== 0) return null;
  return [0, 1, 2, 3].map(i => b[44 + 2 * i] | b[45 + 2 * i] << 8);
}
const ramNow = () => { const a = rd(0x02000000, 0x40000), b = rd(0x03000000, 0x8000), out = new Uint8Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
const ramAddr = i => (i < 0x40000 ? 0x02000000 + i : 0x03000000 + i - 0x40000);
/** (v98) The summary screen's move pick, shared by the forget goal and the set-up's relearns: finds the screen's cursor
 *  (above), moves it to `slot` (0-3, or 4 the new move) and presses A, then sets q.chosen. q holds the search's own
 *  state; fail(why, more) ends it ('pickodd': the cursor wasn't found, nothing chosen; 'stuck'). */
function summaryPick(q, slot, press, fail) {
  const K = PA.K, cb2 = rd32(LA.CB2);
  if (q.cb2 !== cb2) { q.cb2 = cb2; q.still = 0; }
  if (++q.still < FG.WAIT && !q.snaps) return 0;   // the screen sliding in
  if (q.found == null) {
    if (!q.snaps) { q.snaps = [ramNow()]; q.dir = [K.DOWN, K.DOWN, K.UP, K.UP]; q.d = [1, 1, -1, -1]; return press(q.dir[0], FG.STEP); }
    const n = q.snaps.length;
    if (n <= 4) {
      q.snaps.push(ramNow());
      if (n < 4) return press(q.dir[n], FG.STEP);
    }
    // the bytes that moved with every press, by one, and are a row number (0-4) to start with
    const S = q.snaps, hits = [];
    for (let i = 0; i < S[0].length; i++) {
      if (S[0][i] > 4) continue;
      let ok = true;
      for (let k = 1; k < 5 && ok; k++) ok = S[k][i] === ((S[k - 1][i] + q.d[k - 1]) & 0xFF);
      if (ok) { hits.push(i); if (hits.length > 400) break; }
    }
    if (!hits.length && !q.flipped) {   // from the bottom row Down moves nowhere: the other way round
      q.flipped = true; q.snaps = [ramNow()]; q.dir = [K.UP, K.UP, K.DOWN, K.DOWN]; q.d = [-1, -1, 1, 1];
      return press(q.dir[0], FG.STEP);
    }
    // (v144) no clear answer (a press the screen didn't take, other bytes that happened to move the same way): twice more
    // from the start before it gives up; nothing has been chosen, and what fitted every time so far is what counts
    if (hits.length && q.fit) { const both = hits.filter(i => q.fit.includes(i)); if (both.length) hits.splice(0, hits.length, ...both); }
    if (!hits.length || hits.length > FG.MAX_COPIES || hits.some(i => S[4][i] !== S[4][hits[0]])) {
      if ((q.tries = (q.tries || 0) + 1) < 3) { if (hits.length) q.fit = hits.slice(); q.snaps = null; q.flipped = false; q.still = 0; return 0; }
      fail('pickodd', { hits: hits.length }); return 0;
    }
    q.found = ramAddr(hits[0]); q.snaps = null;
  }
  const at = rd(q.found, 1)[0];
  if (at > 4) { fail('pickodd', { at, found: q.found }); return 0; }
  if (at !== slot) { if (++q.moves > 12) { fail('stuck'); return 0; } return press(at < slot ? K.DOWN : K.UP, FG.STEP); }
  q.chosen = true;
  return press(K.A, 40);
}
function forgetKeys(p, g, press) {
  const K = PA.K, cb2 = rd32(LA.CB2), t = activeTasks(), has = f => t.includes(f);
  if (cb2 === PA.CB2_BATTLE) { pilotEnd(false, 'battle'); return 0; }
  const movesNow = () => { const slot = partySlotOf(g.pid); return slot >= 0 ? partyMoves(slot) : null; };
  const back = more => { pilotEnd(true, 'done', Object.assign({ moves: movesNow() }, more)); return 0; };
  if (p.mv0 === undefined) { const m = movesNow(); p.mv0 = m ? m.join('.') : null; }
  if (!p.chosen) {
    if (!CA.CB2_SUMMARY.includes(cb2)) {
      // (v121) started at "Delete a move to make room for ...?" (the candy goal stops there): keeping the four is No,
      // then "Stop trying to teach ...?" Yes (below, once chosen); forgetting one is Yes, then the summary screen's pick
      if (cb2 === PA.CB2_PARTY && CA.T_PROMPT.some(has)) {
        p.out = 0;
        if (!has(PM.T_YESNO)) { if ((p.texts = (p.texts || 0) + 1) > 40) { pilotEnd(false, 'stuck'); return 0; } return press(K.A, 24); }
        if (g.slot === MOVE_NEW) { p.chosen = true; p.saidNo = true; return press(K.B, 24); }
        if (rd(CA.MENU_CUR, 1)[0] !== 0) { if (++p.moves > 12) { pilotEnd(false, 'stuck'); return 0; } return press(K.UP, 10); }
        if ((p.yes = (p.yes || 0) + 1) > 6) { pilotEnd(false, 'stuck'); return 0; }
        p.moves = 0;
        return press(K.A, 40);
      }
      if (++p.out > 240) pilotEnd(false, 'pickodd');
      return 0;
    }
    return summaryPick(p, g.slot, press, (why, more) => pilotEnd(false, why, more));
  }
  // (v121) No didn't take (the question was answered Yes): the summary screen's own pick of the new move keeps the four
  if (CA.CB2_SUMMARY.includes(cb2) && p.saidNo && !(p.pk2 && p.pk2.chosen)) {
    p.pk2 = p.pk2 || {};
    return summaryPick(p.pk2, MOVE_NEW, press, (why, more) => pilotEnd(false, why, more));
  }
  // (v144) two moves at one level (Eevee's Bite and Swift at 17): after the first the game asks about the second straight
  // away. A answered that Yes too, so the summary screen came up again and was taken for a no (seen in the game, every
  // time). Now this pick is done there, and the page picks for the next move from its question. The question is known by
  // its own three tasks (CA.T_PROMPT: the text, its Yes/No, on to the summary screen), which "Stop trying to teach ...?"
  // and "... learned ...!" don't use; PM.T_YESNO, looked for before, is the held item's Yes/No and is never up here
  const asking = cb2 === PA.CB2_PARTY && CA.T_PROMPT.some(has);
  if (!asking) p.left = true;   // this move's own question is behind it
  else if (p.left) {
    const m = g.slot === MOVE_NEW ? null : movesNow();
    if (g.slot === MOVE_NEW || (m && p.mv0 != null && m.join('.') !== p.mv0)) return back({ next: true });
  }
  // (v144) learned, and it evolved at once (Eevee into Sylveon on learning Baby-Doll Eyes at 9), and the new form is offered
  // a move of its own: the summary screen up again after the evolution is that move's, not a no to this one
  if (cb2 === CA.CB2_EVO) p.evo = true;
  if (CA.CB2_SUMMARY.includes(cb2) && p.evo) {
    const m = g.slot === MOVE_NEW ? null : movesNow();
    if (g.slot === MOVE_NEW || (m && p.mv0 != null && m.join('.') !== p.mv0)) return back({ next: true });
  }
  // picked: the screen should close; back on it means the game said no (an HM, say): stop there for you
  if (CA.CB2_SUMMARY.includes(cb2)) { pilotEnd(false, 'pickodd', { again: true }); return 0; }
  if (cb2 === CA.CB2_EVO) return press(K.A, 30);
  if (cb2 === PA.CB2_PARTY) {
    if (has(CA.T_PICK)) return back();
    if (has(PM.T_YESNO) && rd(CA.MENU_CUR, 1)[0] !== 0) { if (++p.moves > 12) { pilotEnd(false, 'stuck'); return 0; } return press(K.UP, 10); }
    if ((p.presses2 = (p.presses2 || 0) + 1) > 60) { pilotEnd(false, 'stuck'); return 0; }
    return press(K.A, 24);
  }
  if (cb2 === CA.CB2_FIELD || cb2 === CA.CB2_BAG) return back();
  return 0;   // fading: wait
}
/** (v98) The script engine's lock: 1 while the player can't move (a scene, someone talking, a menu, the map fading in;
 *  emu/hands.js), and how long the map waits for it to end (frames), pressing Start once every so often. */
const FL = { LOCKED: 0x03000F9C, WAIT: 60 * 60, EVERY: 300 };
/** The map and its Start menu, for the goals that start there: Start, the entry `entry` (the menu's own ids: 1 Pokémon,
 *  2 Bag), A; once p.done, the cursor back where the player left it, B, and a wait for the map (back from the bag or the
 *  party menu the game fades the map in and then opens the Start menu again). end(ok, why) once it's all closed. */
function fieldKeys(p, entry, has, press, move, end) {
  const K = PA.K;
  if (has(CA.T_START)) {
    p.opens = 0; p.locked = 0;   // (v98) the menu is up: the next time the map needs Start, it gets its own tries
    const n = rd(CA.START_N, 1)[0], order = rd(CA.START_ORDER, n), want = order.indexOf(entry), at = rd(CA.START_CUR, 1)[0];
    const page = rd(PC.PAGE, 1)[0];   // Radical Red's second page (Right): DexNav, the PC
    if (p.cur0 == null && !page) p.cur0 = at;   // where the player left the cursor: put back when done
    if (p.done) { p.out = 0; if (page) return move(K.LEFT); if (p.cur0 != null && at !== p.cur0 && p.cur0 < n) return move(at < p.cur0 ? K.DOWN : K.UP); return press(K.B, 20); }
    if (want < 0) {
      if (entry >= PC.DEXNAV && !page && ++p.pages <= 4) return move(K.RIGHT);   // the second page needs the Pokédex
      if (entry < PC.DEXNAV && page) return move(K.LEFT);
      end(false, entry === PC.ENTRY ? 'nopc' : 'menu'); return 0;
    }
    if (at !== want) return move(at < want ? K.DOWN : K.UP);
    p.pages = 0;
    return press(K.A, 40);
  }
  if (p.done) {
    // (v98) the Move Relearner closes straight to the map, the Start menu's cursor left on Pokémon: the menu opened once
    // more (up to three tries) to put it back where the player had it
    const off = p.cur0 != null && rd(CA.START_CUR, 1)[0] !== p.cur0 && (p.curBack || 0) < 3;
    if (off && ++p.out >= 30 && !rd(FL.LOCKED, 1)[0]) { p.curBack = (p.curBack || 0) + 1; p.out = 0; return press(K.START, 40); }
    if (!off) ++p.out;
    if (p.out >= 90) end(p.why === 'done' || p.why === 'cap', p.why);
    return 0;
  }
  // (v98) a scene, someone talking, the map fading back in: the player can't move (the script engine's lock) and Start
  // does nothing. Before, its seven tries were spent in about a second and a half of that, and the set-up stopped
  // ('busy') with nothing done, though a moment later the game was free. Now it waits for the lock to end, up to a
  // minute of game time, with a Start now and then in case the lock reads wrong; 'busy' only after that
  if (rd(FL.LOCKED, 1)[0]) {
    if (++p.locked > FL.WAIT) { end(false, 'busy'); return 0; }
    return p.locked % FL.EVERY ? 0 : press(K.START, 40);
  }
  // the map: Start opens the menu; if it doesn't, the game is busy
  if (++p.opens > 6) { end(false, 'busy'); return 0; }
  return press(K.START, 40);
}

// ---------------- (v126) a nature, changed in the game's memory ----------------
// Radical Red's nature is the personality mod 25, and its Nature Change gives the Pokémon a new personality. This does
// the same: a new personality with the nature asked for that keeps all the rest of it the same: the low byte (gender,
// and its lowest bit the ability slot; the hidden ability is a flag of its own), shiny or not (trainer ID xor
// personality under 8), and no Unown (its letter comes from the personality). Radical Red keeps a Pokémon unencrypted
// with no checksum, so the personality is written as it is; one with a checksum (the vanilla, encrypted kind) is left
// alone. In the party the five stats it has worked out are written again for the new nature, after the old ones were
// checked against the game's own (so a formula that didn't fit writes nothing). On the map only, with nothing else
// pressing the game's buttons. { pid, nat, base: [hp, atk, def, spa, spd, spe] } -> { ok, pid, why }.
const NATURE = { UNOWN: 201 };
/** A personality with nature `nat` that keeps the low byte and shininess of `pid` (trainer `otid`), or null. */
function pidForNature(pid, otid, nat) {
  pid >>>= 0; otid >>>= 0;
  const tv = (otid >>> 16) ^ (otid & 0xFFFF), shiny = v => ((tv ^ (v >>> 16) ^ (v & 0xFFFF)) >>> 0) < 8, was = shiny(pid);
  const b0 = pid & 0xFF, b1 = (pid >>> 8) & 0xFF, hi0 = pid >>> 16;
  for (let j = 0; j < 256; j++) {
    const lo = (((b1 + j) & 0xFF) << 8) | b0;
    for (let k = 1; k <= 0x10000; k++) {
      const v = ((((hi0 + k) & 0xFFFF) << 16) | lo) >>> 0;
      if (v !== pid && v % 25 === nat && shiny(v) === was) return v;
    }
  }
  return null;
}
/** A Gen 3 stat (not HP) for base b, IV, EV and level, with the nature's raise (1), cut (-1) or neither (0). */
function statFor(b, iv, ev, lv, up) {
  const raw = Math.floor((2 * b + iv + Math.floor(ev / 4)) * lv / 100) + 5;
  return up > 0 ? Math.floor(raw * 110 / 100) : up < 0 ? Math.floor(raw * 90 / 100) : raw;
}
/** The five stats a party Pokémon at `a` has with nature `nat` (the game's order: Atk, Def, Spe, SpA, SpD), from its
 *  level, IVs, EVs and the species' base stats [hp, atk, def, spa, spd, spe]. */
function partyStatsFor(a, nat, base) {
  const lv = rd(a + 84, 1)[0], ivw = rd32(a + 72), e = rd(a + 56, 6);
  const iv = [ivw >>> 5 & 31, ivw >>> 10 & 31, ivw >>> 15 & 31, ivw >>> 20 & 31, ivw >>> 25 & 31];   // atk def spe spa spd
  const ev = [e[1], e[2], e[3], e[4], e[5]];
  const b = [base[1], base[2], base[5], base[3], base[4]];
  const up = Math.floor(nat / 5), down = nat % 5;
  return b.map((x, i) => statFor(x, iv[i], ev[i], lv, up === down ? 0 : i === up ? 1 : i === down ? -1 : 0));
}
function wrBytes(a, bytes) { core.ewram().set(bytes, a - 0x02000000); }
const u32b = v => [v & 0xFF, v >>> 8 & 0xFF, v >>> 16 & 0xFF, v >>> 24 & 0xFF];
function natureSet(m) {
  const nat = m.nat | 0, base = m.base;
  if (!core) return { ok: false, why: 'gone' };
  if (nat < 0 || nat > 24 || !Array.isArray(base) || base.length !== 6) return { ok: false, why: 'odd' };
  if (pilot) return { ok: false, why: 'busy' };
  if (rd32(LA.CB2) !== CA.CB2_FIELD) return { ok: false, why: 'map' };
  if (core.saveBusy && core.saveBusy()) return { ok: false, why: 'saving' };
  let a = -1, party = false;
  for (let s = 0; s < 6; s++) if (rd32(LA.PARTY + 100 * s) === m.pid >>> 0) { a = LA.PARTY + 100 * s; party = true; break; }
  if (a < 0) { const w = boxOf(m.pid); if (w) a = self.RRPC.LAYOUT.box[w.b] + self.RRPC.MON * w.s; }
  if (a < 0) return { ok: false, why: 'nomon' };
  const pid = rd32(a), otid = rd32(a + 4);
  if (pid % 25 === nat) return { ok: true, pid, same: true };
  if (party && rd16(a + 28)) return { ok: false, why: 'kind' };   // a checksum: the encrypted kind, left alone
  if (rd16(party ? a + 32 : a + 0x1C) === NATURE.UNOWN) return { ok: false, why: 'unown' };
  const v = pidForNature(pid, otid, nat);
  if (v == null) return { ok: false, why: 'odd' };
  let st = null;
  if (party) {
    const now = [90, 92, 94, 96, 98].map(o => rd16(a + o));
    if (partyStatsFor(a, pid % 25, base).join() !== now.join()) return { ok: false, why: 'stats' };
    st = partyStatsFor(a, nat, base);
  }
  wrBytes(a, u32b(v));
  if (st) st.forEach((x, i) => wrBytes(a + 90 + 2 * i, [x & 0xFF, x >>> 8 & 0xFF]));
  return { ok: rd32(a) === v, pid: v, was: pid, party };
}

// ---------------- the party's order and held items, anywhere out of battle (v56) ----------------
// The goal { kind: 'party', steps: [{ op: 'take', pid } | { op: 'give', pid, item } | { op: 'swap', pid, with }] }: from
// the map, Start -> Pokémon, then each step in the party menu: the Pokémon -> Item -> Take; -> Item -> Give -> the item
// in the bag (a berry: Key Items -> Berry Pouch -> the berry; "... is already holding ..." then Yes to switch the two);
// -> Switch -> the other Pokémon. A step already so in the game is skipped, and each one is checked in the game before
// the next (the held item; the two slots swapped). A give whose item isn't in the bag is skipped (answered in missed).
// (v98) { op: 'relearn', pid, move, forget, keep }: the move from the Move Relearner (below, RL).
// Then back out to the map. why: 'done', or where it stopped: 'nomon', 'menu', 'battle', 'busy', 'stuck', 'you',
// 'relearnodd', 'pickodd' (answered with done: the steps that took; nolearn: the relearns skipped, and why).
// Addresses (Radical Red 4.1, found in the game): the party menu's own state (sPartyMenuInternal, a pointer at
// 0x0203B09C): the Pokémon's menu's actions at +15 and how many at +23 (0 Summary, 1 Switch, 3 Item, 6 Nickname, 2
// Cancel; under Item: 4 Give, 5 Take, 18 Move, 9 Cancel), its cursor the generic menu's (0x0203ADE6); while switching
// the action (0x0203B0AB) is 8 and the second cursor is at 0x0203B0AA; the Berry Pouch (its main callback 0x0813CE01)
// keeps its row and rows scrolled past at 0x0203F378/7A, in pocket 4's order; tasks: the Pokémon's menu 0x08122C5D,
// the switch 0x08123271, messages 0x08123BF1, 0x081238FD ("already holding"), 0x08120329 (the text), Yes/No
// 0x08123931 (Yes first), the Berry Pouch's list 0x0813DA69. Radical Red keeps party data unencrypted with its
// checksum 0 (growth first: the held item at +34); one with a checksum is read the vanilla way.
const PM = {
  INTERNAL: 0x0203B09C, SLOT2: 0x0203B0AA, CB2_POUCH: 0x0813CE01, POUCH_ROW: 0x0203F378, POUCH_TOP: 0x0203F37A, BERRY_POUCH: 365,
  T_CTX: 0x08122C5D, T_SWAP: 0x08123271, T_MSG: [0x08123BF1, 0x081238FD, 0x08120329], T_YESNO: 0x08123931, T_POUCH: 0x0813DA69,
  A_SWITCH: 1, A_ITEM: 3, A_GIVE: 4, A_TAKE: 5, SWITCHING: 8,
  ORDERS: ['GAEM', 'GAME', 'GEAM', 'GEMA', 'GMAE', 'GMEA', 'AGEM', 'AGME', 'AEGM', 'AEMG', 'AMGE', 'AMEG', 'EGAM', 'EGMA', 'EAGM', 'EAMG', 'EMGA', 'EMAG', 'MGAE', 'MGEA', 'MAGE', 'MAEG', 'MEGA', 'MEAG'],
};
/** The item a party slot's Pokémon holds (0: none). */
function heldItem(slot) {
  const o = LA.PARTY + 100 * slot, b = rd(o, 80), u32 = i => (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0;
  let sum = 0; for (let i = 32; i < 80; i += 2) sum += b[i] | b[i + 1] << 8;
  const want = b[28] | b[29] << 8;
  if (!want || (sum & 0xFFFF) === want) return b[34] | b[35] << 8;   // as it is (Radical Red keeps no checksum: 0)
  const g = PM.ORDERS[u32(0) % 24].indexOf('G'), v = (u32(32 + 12 * g) ^ u32(0) ^ u32(4)) >>> 0;
  return v >>> 16;
}
/** Where an item is in the bag: { pocket, at } (pockets 0 Items, 1 Key Items, 2 Poké Balls, 4 the Berry Pouch), or null. */
function itemWhere(id) {
  for (const pocket of [0, 4, 1, 2]) { const f = bagFind(pocket, id); if (f.at >= 0 && f.n > 0) return { pocket, at: f.at }; }
  return null;
}
// v57: the PC, from anywhere: Start, Right (the menu's second page), PC opens the boxes (Move Pokémon). A deposit: the
// buttons row's Party Pokémon -> the Pokémon -> Store (its menu's third item) -> the box picker, which starts at the
// last box deposited to (Right to the next box with room). A withdrawal: the Pokémon's box made current (R/L), the
// cursor to its slot -> Withdraw (the third item). The menu is only answered with its cursor on that item and the
// Pokémon under the cursor the step's; then B, and "Continue Box operations?" No, to leave. Addresses (Radical Red 4.1,
// found in the game): the Start menu's page at 0x0203E054 (0 first, 1 second; its entries 9 DexNav, 10 PC, 12 Exit);
// the PC's main callback 0x0808CDC5; its cursor's area (0 the box, 1 the party panel, 2 the box's name, 3 the buttons
// row: 0 Party Pokémon, 1 Close Box) and position (a box slot 0-29, six to a row; a party slot) at 0x02039820/21; the
// current box at the PC pointer's first byte (0x02029314); tasks: input 0x0808D2BD, the Pokémon's menu 0x0808D879 (the
// generic menu's cursor), the box picker 0x0808DD89 (its box at the byte 0x244 into the picker's state, a pointer at
// 0x020397AC), Yes/No 0x0808ECE5.
const PC = {
  PAGE: 0x0203E054, DEXNAV: 9, ENTRY: 10, CB2: 0x0808CDC5, AREA: 0x02039820, POS: 0x02039821, CUR_BOX: 0x02029314,
  T_MAIN: 0x0808D2BD, T_MENU: 0x0808D879, T_PICK: 0x0808DD89, T_YESNO: 0x0808ECE5, ITEM: 2, PICK: 0x020397AC, PICK_BOX: 0x244,
};
/** Where a Pokémon is in the PC: { b, s } (box 0-24, slot 0-29), or null. */
function boxOf(pid) {
  const R = self.RRPC; if (!R) return null;
  for (let b = 0; b < R.BOXES; b++) {
    const d = rd(R.LAYOUT.box[b], R.PER_BOX * R.MON);
    for (let s = 0; s < R.PER_BOX; s++) {
      const o = R.MON * s;
      if ((d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0 === pid >>> 0 && (d[o + 0x1C] | d[o + 0x1D] << 8)) return { b, s };
    }
  }
  return null;
}
/** A Pokémon's party slot in the PC, where the party's count is only set on the way out: all six slots (a deposit
 *  closes the gap at once). */
function pcPartySlot(pid) {
  for (let s = 0; s < 6; s++) if (rd32(LA.PARTY + 100 * s) === pid >>> 0) return s;
  return -1;
}
/** How many empty slots a box has. */
function boxRoom(b) {
  const R = self.RRPC; if (!R) return 0;
  const d = rd(R.LAYOUT.box[b], R.PER_BOX * R.MON); let n = 0;
  for (let s = 0; s < R.PER_BOX; s++) if (R.slot(d, R.MON * s) === 'empty') n++;
  return n;
}
/** (v176) The PC doesn't take the last Pokémon of the party that can fight (the rest fainted or eggs): "That's your last
 *  Pokémon!", and the step stood there until it ran out. Levelling kept the lead back, a fainted one after a hard battle,
 *  so it put in everyone who could still fight. Whether this slot's Pokémon is that one. */
function lastFit(slot) {
  const fit = s => { const a = LA.PARTY + 100 * s; return !!rd32(a) && !!rd16(a + 86) && !(rd(a + 19, 1)[0] & 4); };
  return fit(slot) && ![0, 1, 2, 3, 4, 5].some(s => s !== slot && fit(s));
}
/** The PC step to do before this one then: the next withdrawal there's room for, or deposit of someone else. -1: none. */
function pcSooner(steps, i) {
  const room = [0, 1, 2, 3, 4, 5].some(s => !rd32(LA.PARTY + 100 * s)), seen = new Set([steps[i].pid]);
  for (let j = i + 1; j < steps.length; j++) {
    const s = steps[j]; if (s.op !== 'deposit' && s.op !== 'withdraw') return -1;
    if (seen.has(s.pid)) return -1; seen.add(s.pid);
    const at = pcPartySlot(s.pid);
    if (s.op === 'withdraw' ? at < 0 && room && !!boxOf(s.pid) : at >= 0 && !lastFit(at)) return j;
  }
  return -1;
}
/** The keys in the PC for a deposit or withdrawal (or out, once there's none to do). */
function pcKeys(p, s, has, press, move) {
  const K = PA.K, area = rd(PC.AREA, 1)[0], pos = rd(PC.POS, 1)[0], cur = rd(PC.CUR_BOX, 1)[0];
  // (v73) after A on Store / Withdraw, nothing more is pressed until the game shows that it did that: the box picker
  // (a deposit) or the Pokémon in the party (a withdrawal). Anything else (a Release question, a menu that wasn't the one
  // expected) and it stops where it is, pressing nothing, so no question is ever answered by mistake.
  if (p.pcArmed) {
    const A = p.pcArmed;
    const ok = A.op === 'deposit' ? has(PC.T_PICK) || (pcPartySlot(A.pid) < 0 && !!boxOf(A.pid)) : pcPartySlot(A.pid) >= 0;
    if (ok) p.pcArmed = null;
    else { if (++A.t > 240 || has(PC.T_YESNO)) pilotEnd(false, 'pcodd', { done: p.stepsDone }); return 0; }
  }
  const out = p.done || (s.op !== 'deposit' && s.op !== 'withdraw');
  if (has(PC.T_YESNO)) {   // after B: "Continue Box operations?" No; anything else, B (no)
    if (!out) return press(K.B, 20);
    const c = rd(CA.MENU_CUR, 1)[0];
    if (c !== 1) return move(K.DOWN);
    return press(K.A, 40);
  }
  if (has(PC.T_PICK)) {   // "Deposit in which Box?": it starts at the last box deposited to; the next with room
    if (out || s.op !== 'deposit') return press(K.B, 40);
    const at = rd(rd32(PC.PICK) + PC.PICK_BOX, 1)[0];
    if (boxRoom(at)) return press(K.A, 40);
    if (++p.boxes > 25) { p.done = true; p.why = 'pcfull'; return press(K.B, 40); }
    return move(K.RIGHT);
  }
  if (has(PC.T_MENU)) {
    const w = s.op === 'withdraw' ? boxOf(s.pid) : null;
    const mine = s.op === 'deposit' ? area === 1 && pos === pcPartySlot(s.pid) : !!w && area === 0 && w.b === cur && pos === w.s;
    if (out || !mine) return press(K.B, 20);
    const c = rd(CA.MENU_CUR, 1)[0];
    // (v73) the cursor only ever goes from the top down to Store / Withdraw (the third item), never past it toward
    // Mark and Release; if it's ever below it, or it takes more than a few moves, stop instead of hunting for it
    if (c > PC.ITEM || ++p.pcMenuMoves > 6) { pilotEnd(false, 'pcodd', { done: p.stepsDone }); return 0; }
    if (c !== PC.ITEM) return move(K.DOWN);
    p.pcMenuMoves = 0; p.pcArmed = { op: s.op, pid: s.pid, t: 0 }; p.boxes = 0;
    return press(K.A, 40);   // Store / Withdraw
  }
  if (!has(PC.T_MAIN)) { if (++p.idle > 240) { p.idle = 0; return press(K.B, 20); } return 0; }   // a message or a move: wait (B past a message)
  p.idle = 0; p.pcMenuMoves = 0;
  if (out) return press(K.B, 30);   // the party panel closes, then it asks
  if (s.op === 'deposit') {
    const slot = pcPartySlot(s.pid);
    if (area === 1) { if (pos !== slot) return move(pos < slot ? K.DOWN : K.UP); return press(K.A, 30); }
    if (area === 3) { if (pos !== 0) return move(K.LEFT); return press(K.A, 40); }   // Party Pokémon
    return move(K.UP);
  }
  const w = boxOf(s.pid);
  if (!w) return 0;   // on its way to the party
  if (area === 1) return press(K.B, 30);
  if (w.b !== cur) { if (area !== 0) return move(K.DOWN); return move((w.b - cur + 25) % 25 <= 12 ? K.R : K.L); }
  if (area !== 0) return move(K.DOWN);
  if (pos % 6 !== w.s % 6) return move(pos % 6 < w.s % 6 ? K.RIGHT : K.LEFT);
  if (pos !== w.s) return move(pos < w.s ? K.DOWN : K.UP);
  return press(K.A, 30);
}
/** The keys for a party goal this frame (see above). */
// (v98) { op: 'relearn', pid, move, forget, keep }: a move back from the Move Relearner, which Radical Red puts in the
// Pokémon's menu in the party menu (Move Relearn, the menu's action 7) once his trial in Cerulean is won. It opens
// FireRed's own relearner screen (main callback 0x080E4871): the move is picked in its list (the list menu task
// 0x08106ECD keeps the list in its data: the items at +0, how many at +12, rows scrolled past at +24, the row at +26;
// each item { name, its place in the relearnable moves }, Cancel 254), "Teach ...?" Yes; with four moves known, "Delete
// an older move?" Yes and the summary screen picks the move to forget (summaryPick): `forget` if it still knows it,
// else the first it knows that isn't in `keep` (the plan's four). Then A through the messages, and the game goes back
// to the map (the next step opens the party menu again). The screen's state is the first byte of its own heap block
// (the list's items sit 0x20 into it; the count at +0x1A; the relearnable move ids right after the items, whose
// number Radical Red changed). A move not in its list is skipped ("Give up?" Yes), and so are all of them when the
// menu has no Move Relearn: answered in nolearn [{ pid, move, why: 'nolist' | 'locked' | 'nofit' }].
const RL = {
  CB2: 0x080E4871, T_LIST: 0x08106ECD, A_RELEARN: 7, CANCEL: 254,
  IDLE: 4, TEACH_YN: 9, GIVEUP_YN: 13, DELETE_YN: 18, STOP_YN: 26,
  TEXT: [17, 19, 25, 30, 31, 32, 33],   // messages that wait for A (the last: "... learned ...!", then the map)
  SETTLE: 12, ODD: 900,
};
/** The relearner's list and state as the game has them: { state, at (the cursor), items: [move id per row; 0 Cancel] },
 *  or null while it isn't up (or doesn't read as expected). */
function relearnList() {
  const T = (() => { const b = rd(CA.TASKS, 16 * 40); for (let i = 0; i < 16; i++) if (b[40 * i + 4] && rd32(CA.TASKS + 40 * i) === RL.T_LIST) return CA.TASKS + 40 * i; return 0; })();
  if (!T) return null;
  const d = rd(T + 8, 28), u16 = o => d[o] | d[o + 1] << 8;
  const items = (d[0] | d[1] << 8 | d[2] << 16 | d[3] << 24) >>> 0, total = u16(12);
  if (items < 0x02000020 || items > 0x0203F000 || !total || total > 64) return null;
  const base = items - 0x20, head = rd(base, 0x20);
  if (head[0x1A] !== total) return null;
  // the relearnable moves: the first non-zero after the used items (the rest of the items are zero)
  const raw = rd(items, 8 * 80 + 2 * 80), w16 = o => raw[o] | raw[o + 1] << 8;
  let L = -1;
  for (let o = 8 * total; o < 8 * 80; o += 2) if (w16(o)) { L = o; break; }
  if (L < 0) return null;
  const learn = []; for (let k = 0; k < total - 1; k++) learn.push(w16(L + 2 * k));
  if (learn.some(id => !id || id > 0xFFF) || w16(L + 2 * (total - 1))) return null;
  const rows = [];
  for (let k = 0; k < total; k++) { const ix = raw[8 * k + 4]; rows.push(ix === RL.CANCEL ? 0 : learn[ix] || 0); }
  return { state: head[0], at: u16(24) + u16(26), rows };
}
/** The move slot (0-3) a relearn forgets: `forget` while it knows it, else the first it knows not in `keep`; -1 if none. */
function relearnForget(s, moves) {
  if (s.forget != null && moves.includes(s.forget)) return moves.indexOf(s.forget);
  return moves.findIndex(m => m && !(s.keep || []).includes(m));
}
/** The keys in the relearner screen for the step at hand (another step, or none left: out, teaching nothing). */
function relearnKeys(p, s, press, move, end, skip) {
  const K = PA.K, L = relearnList();
  if (!L) { if (++p.rlOdd > RL.ODD) return end(false, 'relearnodd'); return 0; }
  if (L.state !== p.rlSt) { p.rlSt = L.state; p.rlSince = 0; p.rlOdd = 0; }
  if (++p.rlSince < RL.SETTLE) return 0;   // a new state: let it draw (a Yes/No's cursor, a message)
  if (++p.rlOdd > RL.ODD) return end(false, 'relearnodd');   // a state that never moves on
  const mine = !p.done && s.op === 'relearn' && s.pid === p.rlPid;
  const yes = () => (rd(CA.MENU_CUR, 1)[0] !== 0 ? move(K.UP) : press(K.A, 24));
  const slot = partySlotOf(s.pid), moves = mine && slot >= 0 ? partyMoves(slot) : null;
  switch (L.state) {
    case RL.IDLE: {
      if (!mine) return press(K.B, 30);   // out: "Give up ...?" Yes
      const k = L.rows.indexOf(s.move);
      if (k < 0) { skip('nolist'); return press(K.B, 30); }
      if (L.at !== k) return move(L.at < k ? K.DOWN : K.UP, Math.abs(L.at - k));
      p.rlPicked = s.move;
      return press(K.A, 30);
    }
    case RL.TEACH_YN: return mine && p.rlPicked === s.move ? yes() : press(K.B, 24);
    case RL.GIVEUP_YN: return mine ? press(K.B, 24) : yes();
    case RL.DELETE_YN: {
      const f = moves ? relearnForget(s, moves) : -1;
      if (!mine || f < 0) { if (mine) skip('nofit'); return press(K.B, 24); }   // No: "Stop trying to teach ...?" next
      p.rlForget = f; p.pk = { moves: 0, after: 0 };
      return yes();
    }
    case RL.STOP_YN: return yes();   // "Stop trying to teach ...?" Yes: back to the list
    default: return RL.TEXT.includes(L.state) ? press(K.A, 24) : 0;   // a message: on; anything else (a fade): wait
  }
}
// ---------------- (v119) a TM taught from the TM Case ----------------
// { op: 'tm', pid, move, item, forget, keep }: from the map, Start -> Bag -> Key Items -> TM Case -> its first entry
// (Use), then in the TM Case the TM's row -> A, and A (never another key) through its menu's first entry (Use) and any
// message or Yes until the party menu opens to use that TM (the party menu's action 3 with the item read back as this
// TM: anything else is backed out of with B), the Pokémon -> A, then the party menu's own move prompts as for a Rare
// Candy ("Delete a move to make room?" Yes, the summary screen's pick of `forget`, or the first move not in `keep`).
// After it, the game goes back to the TM Case: the next TM step there, else B out. The TM Case's list is a ListMenu
// (the same list task as the Move Relearner's, RL.T_LIST: items +0, count +12, scroll +24, row +26) whose rows are the
// places in the bag's TM Case pocket (the fourth) and a last row Close (-2); it's only worked while it reads exactly
// so (a row for each TM in the pocket, each once), so another screen is never taken for it. Skipped and reported in
// nolearn: 'notm' (not in the TM Case), 'tmodd' (the TM Case went a way the Coach didn't expect), 'nofit'.
const TC = { CASE: 364, POCKET: 3, CLOSE: 0xFFFFFFFE, SETTLE: 14, PRESSES: 6, TRIES: 3, PARTY_USE: 3 };
/** The item ids in a bag pocket, in order (v142: past an empty slot too, see bagFind), or null while the table isn't in RAM. */
function pocketIds(pocket) {
  const ptr = rd32(CA.POCKETS + 8 * pocket), size = rd16(CA.POCKETS + 8 * pocket + 4);
  if (ptr < 0x02000000 || !size || size > 1000 || ptr + 4 * size > 0x02040000) return null;
  const b = rd(ptr, 4 * size), out = [];
  for (let i = 0; i < size; i++) { const it = b[4 * i] | b[4 * i + 1] << 8; if (it) out.push(it); }
  return out;
}
/** The TM Case's list as the game has it: { at (the cursor's row), rows: [TM item id per row; 0 the last, Close] },
 *  or null while it isn't up or doesn't read exactly as the TM Case's. */
function tmList() {
  const b = rd(CA.TASKS, 16 * 40);
  let T = 0;
  for (let i = 0; i < 16; i++) if (b[40 * i + 4] && rd32(CA.TASKS + 40 * i) === RL.T_LIST) { T = CA.TASKS + 40 * i; break; }
  if (!T) return null;
  const d = rd(T + 8, 28), u16 = o => d[o] | d[o + 1] << 8;
  const items = (d[0] | d[1] << 8 | d[2] << 16 | d[3] << 24) >>> 0, total = u16(12);
  const pocket = pocketIds(TC.POCKET);
  if (!pocket || !pocket.length || total !== pocket.length + 1 || items < 0x02000000 || items + 8 * total > 0x02040000) return null;
  const raw = rd(items, 8 * total), id = k => (raw[8 * k + 4] | raw[8 * k + 5] << 8 | raw[8 * k + 6] << 16 | raw[8 * k + 7] << 24) >>> 0;
  const rows = [], seen = new Set();
  for (let k = 0; k < total - 1; k++) { const j = id(k); if (j >= pocket.length || seen.has(j)) return null; seen.add(j); rows.push(pocket[j]); }
  if (id(total - 1) !== TC.CLOSE) return null;
  rows.push(0);
  const at = u16(24) + u16(26);
  return at < total ? { at, rows } : null;
}
/** The keys in the TM Case for the step at hand (another step, or none left: out with B, teaching nothing). */
function tmCaseKeys(p, s, L, press, move, skip) {
  const K = PA.K, mine = !p.done && s.op === 'tm';
  if (!mine) return press(K.B, 30);   // Close: back to the bag
  if (p.tmPick === s.item) {
    if (L.at !== L.rows.indexOf(s.item)) { p.tmPick = null; return 0; }   // the list moved after all: pick it again
    if (++p.tmSettle < TC.SETTLE) return 0;   // its menu (or a message) drawing
    if (++p.tmA > TC.PRESSES) { skip('tmodd'); return press(K.B, 30); }
    p.tmSettle = 0;
    return press(K.A, 30);   // Use (the menu's first entry), a message on, Yes: A only, never a cursor key
  }
  const k = L.rows.indexOf(s.item);
  if (k < 0) { skip('notm'); return press(K.B, 30); }
  if (L.at !== k) return move(L.at < k ? K.DOWN : K.UP, Math.abs(L.at - k));
  p.tmPick = s.item; p.tmA = 0; p.tmSettle = 0; p.tmForget = null; p.tmParty = false; p.pk = null;
  return press(K.A, 30);
}
function setupKeys(p, g, press) {
  const K = PA.K, cb2 = rd32(LA.CB2), t = activeTasks(), has = f => t.includes(f);
  const end = (ok, why, more) => { pilotEnd(ok, why, Object.assign({ done: p.stepsDone, nolearn: p.nolearn || [] }, more)); return 0; };
  const move = (k, left) => { if (cursorPress(p, left) > 60) return end(false, 'stuck'); return press(k, 10); };
  if (cb2 === PA.CB2_BATTLE) return end(false, 'battle');
  /** (v98) a relearn not done: noted (nolearn) and on to the next step */
  const noLearn = (s, why) => { (p.nolearn = p.nolearn || []).push({ pid: s.pid, move: s.move, why, tm: s.op === 'tm' || undefined }); p.si++; p.moves = 0; p.rlTries = 0; p.rlPicked = null; tmReset(); };
  /** (v119) a TM step's own state, cleared when the step is done or skipped */
  const tmReset = () => { p.tmLeft = 0; p.tmPick = null; p.tmA = 0; p.tmSettle = 0; p.tmForget = null; p.tmParty = false; p.tmTries = 0; p.tmPA = 0; };
  // the step at hand: what's already so in the game is done
  while (!p.done) {
    const s = g.steps[p.si];
    if (!s) { p.done = true; p.why = 'done'; break; }
    if (s.op === 'deposit' || s.op === 'withdraw') {
      const inParty = pcPartySlot(s.pid) >= 0;
      if (!inParty && !boxOf(s.pid)) { if (++p.gone > 180) { p.done = true; p.why = 'nomon'; } break; }   // moving between the two: wait
      p.gone = 0;
      if (!inParty && s.op === 'withdraw' && [0, 1, 2, 3, 4, 5].every(i => rd32(LA.PARTY + 100 * i))) { p.done = true; p.why = 'full'; break; }
      if (inParty && s.op === 'deposit' && !p.pcArmed && lastFit(pcPartySlot(s.pid))) {   // (v176)
        const j = pcSooner(g.steps, p.si);
        if (j < 0) { p.done = true; p.why = 'last'; break; }
        g.steps.splice(p.si, 0, g.steps.splice(j, 1)[0]); continue;
      }
      if (inParty !== (s.op === 'withdraw')) break;
      p.si++; p.stepsDone++; p.moves = 0; continue;
    }
    // (v98) in the PC the party's count is only set on the way out (a withdrawal there leaves it one short), so the
    // party is looked at slot by slot: before, the step after the PC's last withdrawal didn't find the Pokémon that
    // came out last and the set-up stopped there ('nomon'), with the items and the order not done
    const slotOf = cb2 === PC.CB2 ? pcPartySlot : partySlotOf;
    const a = slotOf(s.pid), b = s.op === 'swap' ? slotOf(s.with) : 0;
    if (a < 0 || b < 0) { p.done = true; p.why = 'nomon'; break; }
    if (s.op === 'relearn') {
      if (p.noRelearner) { noLearn(s, 'locked'); continue; }
      const mv = partyMoves(a);
      if (!mv) { p.done = true; p.why = 'odd'; break; }
      if (!mv.includes(s.move)) break;
      p.si++; p.stepsDone++; p.moves = 0; p.rlTries = 0; p.rlPicked = null;
      continue;
    }
    if (s.op === 'tm') {   // (v119) taught once the party has the move; skipped when the TM isn't in the case
      const mv = partyMoves(a);
      if (!mv) { p.done = true; p.why = 'odd'; break; }
      if (mv.includes(s.move)) { p.si++; p.stepsDone++; p.moves = 0; tmReset(); continue; }
      const pk = pocketIds(TC.POCKET), keyItems = pocketIds(1);
      if ((pk && !pk.includes(s.item)) || (keyItems && !keyItems.includes(TC.CASE))) { noLearn(s, 'notm'); continue; }
      break;
    }
    if (s.op === 'swap' && !p.sw) p.sw = { a, b };
    const so = s.op === 'swap' ? a === p.sw.b && b === p.sw.a : heldItem(a) === (s.op === 'take' ? 0 : s.item);
    if (!so) break;
    p.si++; p.stepsDone++; p.moves = 0; p.sw = null;
  }
  const s = g.steps[p.si] || {};
  const skip = () => { (p.missed = p.missed || []).push(s.item); p.si++; p.moves = 0; p.sw = null; };   // not in the bag
  const inPc = s.op === 'deposit' || s.op === 'withdraw';   // the PC's step: out of the party menu to it
  if (inPc && p.gone && !p.done) return 0;   // neither in the party nor the boxes this frame: wait and see
  if (cb2 === PC.CB2) return pcKeys(p, s, has, press, move);
  if (cb2 === RL.CB2) return relearnKeys(p, s, press, move, end, why => noLearn(s, why));
  if (CA.CB2_SUMMARY.includes(cb2) && p.pk && !p.pk.chosen && s.op === 'relearn' && s.pid === p.rlPid && p.rlForget != null) {
    return summaryPick(p.pk, p.rlForget, press, (why, more) => end(false, why, more));   // the move to forget, for the relearner
  }
  // (v120) a TM's "Delete a move?" can be answered (A, Yes is first) before the Coach saw its question: the summary
  // screen then opened with no move picked, and the last relearn's finished pick made it wait and stop ('pickodd', seen
  // in a run). The move it replaces is worked out here then, with a pick of its own
  if (CA.CB2_SUMMARY.includes(cb2) && s.op === 'tm' && !p.done && p.tmPick === s.item && p.tmForget == null) {
    const sl = partySlotOf(s.pid), mv = sl >= 0 ? partyMoves(sl) : null, f = mv ? relearnForget(s, mv) : -1;
    if (f < 0) { noLearn(s, 'nofit'); return press(K.B, 30); }
    p.tmForget = f; p.pk = { moves: 0, after: 0 };
  }
  if (CA.CB2_SUMMARY.includes(cb2) && p.pk && !p.pk.chosen && s.op === 'tm' && p.tmForget != null) {
    return summaryPick(p.pk, p.tmForget, press, (why, more) => end(false, why, more));   // (v119) the move a TM replaces
  }
  if (CA.CB2_SUMMARY.includes(cb2) && p.pk && p.pk.chosen) {   // picked: it closes (one that stays up said no: an HM)
    if (++p.pk.after > 120) return end(false, 'pickodd', { again: true });
    return 0;
  }
  if (cb2 === PA.CB2_PARTY) {
    // (v119) a TM from the TM Case: the party menu opened to use it, then its move prompts
    const tmMine = !p.done && s.op === 'tm' && p.tmPick === s.item;
    // (v144) a move prompt left open by a goal that ended on the summary screen (its pick didn't work out): "Delete a move to
    // make room?" No, then "Stop trying to teach ...?" Yes, and the menu is back. Before, nothing answered these two (B on
    // the second only asks the first again), and every round after it waited its two minutes there
    if (CA.T_STOP.some(has) || (!tmMine && CA.T_PROMPT.some(has))) {
      if (has(CA.T_PROMPT[2])) return 0;   // on its way to the summary screen
      if ((p.left = (p.left || 0) + 1) > 40) return end(false, 'tmodd');
      if (has(CA.T_PROMPT[1])) return press(K.B, 24);
      if (has(CA.T_STOP[1]) && rd(CA.MENU_CUR, 1)[0] !== 0) return move(K.UP);
      return press(K.A, 24);
    }
    if (tmMine && CA.T_PROMPT.some(has)) {
      if (has(PM.T_YESNO)) {
        if (rd(CA.MENU_CUR, 1)[0] !== 0) return move(K.UP);
        if (p.tmForget == null) {   // "Delete a move to make room for ...?": Yes with the move it replaces, else No
          const sl = partySlotOf(s.pid), mv = sl >= 0 ? partyMoves(sl) : null, f = mv ? relearnForget(s, mv) : -1;
          if (f < 0) { noLearn(s, 'nofit'); return press(K.B, 24); }   // No: "Stop trying to teach ...?" is answered Yes below
          p.tmForget = f; p.pk = { moves: 0, after: 0 };
        }
      }
      return press(K.A, 24);
    }
    if (tmMine && !has(PM.T_CTX) && !has(PM.T_SWAP)) {
      const act = rd(CA.PARTY_ACTION, 1)[0];
      if (has(CA.T_PICK) && !p.tmParty) {
        if (act !== TC.PARTY_USE || rd16(CA.ITEM) !== s.item) { noLearn(s, 'tmodd'); return press(K.B, 20); }   // not this TM: out
        const at = rd(PA.PARTY_SLOT, 1)[0], want = partySlotOf(s.pid);
        if (at !== want) return move(at > 5 ? K.UP : gridKey(at, want));
        p.tmParty = true; p.tmPA = 0;
        return press(K.A, 30);
      }
      if (p.tmParty) { if (++p.tmPA > 40) { noLearn(s, 'tmodd'); return press(K.B, 20); } return press(K.A, 24); }   // "... learned ...!": on
    }
    // (v119) a TM's party menu once its step is done or skipped ("... learned ...!", "Stop trying to teach ...?" Yes,
    // "... did not learn ..."): Yes and A on, B from its Pokémon list, back to the TM Case
    if (!tmMine && rd(CA.PARTY_ACTION, 1)[0] === TC.PARTY_USE && !has(PM.T_CTX)) {
      if (has(PM.T_YESNO)) { if (rd(CA.MENU_CUR, 1)[0] !== 0) return move(K.UP); return press(K.A, 24); }
      if ((p.tmLeft = (p.tmLeft || 0) + 1) > 60) return end(false, 'tmodd');
      return press(has(CA.T_PICK) ? K.B : K.A, 24);
    }
    if (has(PM.T_YESNO)) { if (rd(CA.MENU_CUR, 1)[0] !== 0) return move(K.UP); return press(K.A, 24); }   // "switch the two items?": Yes
    if (PM.T_MSG.some(has)) return press(K.A, 24);
    if (has(PM.T_SWAP)) return 0;
    const act = rd(CA.PARTY_ACTION, 1)[0], at = rd(PA.PARTY_SLOT, 1)[0];
    if (has(PM.T_CTX)) {
      // (v125) a TM step goes through the bag's TM Case, never this menu: with Take picked for it here (Give and Take are
      // the item steps' choices), a retry took Mantine's Air Balloon twice (Dec 20)
      if (p.done || inPc || s.op === 'tm' || at !== partySlotOf(s.pid)) return press(K.B, 20);
      const ptr = rd32(PM.INTERNAL), n = rd(ptr + 23, 1)[0], acts = Array.from(rd(ptr + 15, Math.min(8, n)));
      const sub = s.op === 'give' ? PM.A_GIVE : PM.A_TAKE;
      const want = s.op === 'swap' ? PM.A_SWITCH : s.op === 'relearn' ? RL.A_RELEARN : acts.includes(sub) ? sub : PM.A_ITEM;
      const i = acts.indexOf(want), cur = rd(CA.MENU_CUR, 1)[0];
      if (i < 0 && want === RL.A_RELEARN) { p.noRelearner = true; return press(K.B, 20); }   // not won yet: none of them
      if (i < 0) return end(false, 'menu');
      if (cur !== i) return move(cur < i ? K.DOWN : K.UP);
      if (want === PM.A_GIVE) p.giveFor = p.si;   // the bag that opens is this step's
      if (want === RL.A_RELEARN) {   // twice and still not in its screen (a message instead): it has nothing to relearn
        if (++p.rlTries > 2) { noLearn(s, 'nolist'); return press(K.B, 20); }
        p.rlPid = s.pid; p.rlPicked = null; p.rlForget = null; p.pk = null; p.rlSt = -1;
      }
      return press(K.A, 30);
    }
    if (!has(CA.T_PICK)) return 0;
    if (act === PM.SWITCHING) {   // the other Pokémon to switch with
      if (p.done || s.op !== 'swap') return press(K.B, 20);
      const at2 = rd(PM.SLOT2, 1)[0], to = partySlotOf(s.with);
      if (at2 !== to) return move(at2 > 5 ? K.UP : gridKey(at2, to));
      return press(K.A, 30);
    }
    if (act === TC.PARTY_USE && s.op !== 'give') return press(K.B, 20);   // (v119) a TM's party menu left from a step done: back to the TM Case
    if (act !== 0) return end(false, 'party');
    if (p.done || inPc || s.op === 'tm') return press(K.B, 20);   // (v125) a TM step: out to the Start menu, then the Bag
    if (s.op === 'give' && !itemWhere(s.item)) { skip(); return 0; }
    const want = partySlotOf(s.pid);
    if (at !== want) return move(at > 5 ? K.UP : gridKey(at, want));
    return press(K.A, 30);
  }
  if (cb2 === CA.CB2_BAG) {   // Give: the item, or the Berry Pouch for a berry; (v119) a TM: the TM Case
    if (has(CA.T_BAG_BUSY)) return 0;
    const tmStep = !p.done && s.op === 'tm' && p.tmFor === p.si;
    if (has(CA.T_ITEM_MENU)) {   // the TM Case's menu in the bag: its first entry opens it
      if (!tmStep) return press(K.B, 16);
      if (rd(CA.MENU_CUR, 1)[0] !== 0) return move(K.UP);
      return press(K.A, 30);
    }
    if (!has(CA.T_BAG)) return 0;
    if (!p.done && s.op === 'tm') {
      const c = bagFind(1, TC.CASE), pocket = rd16(CA.BAG_POCKET);
      if (c.at < 0) { noLearn(s, 'notm'); return 0; }
      if (pocket !== 1) return move(pocket < 1 ? K.RIGHT : K.LEFT);
      const at = rd16(CA.BAG_ROW + 2 * pocket) + rd16(CA.BAG_TOP + 2 * pocket);
      if (at !== c.at) return move(at < c.at ? K.DOWN : K.UP, Math.abs(at - c.at));
      if (p.tmFor !== p.si) { p.tmFor = p.si; p.tmTries = 0; }
      if (++p.tmTries > TC.TRIES) { noLearn(s, 'tmodd'); return 0; }   // opened over and over without the TM Case showing
      p.tmPick = null;
      return press(K.A, 30);
    }
    if (p.done || s.op !== 'give' || p.giveFor !== p.si) return press(K.B, 40);
    const w = itemWhere(s.item), pouch = w && w.pocket === 4 ? bagFind(1, PM.BERRY_POUCH).at : -1;
    if (!w || (w.pocket === 4 && pouch < 0)) { skip(); return press(K.B, 40); }
    const wantPocket = w.pocket === 4 ? 1 : w.pocket, wantAt = w.pocket === 4 ? pouch : w.at, pocket = rd16(CA.BAG_POCKET);
    if (pocket !== wantPocket) return move(pocket < wantPocket ? K.RIGHT : K.LEFT);
    const at = rd16(CA.BAG_ROW + 2 * pocket) + rd16(CA.BAG_TOP + 2 * pocket);
    if (at !== wantAt) return move(at < wantAt ? K.DOWN : K.UP, Math.abs(at - wantAt));
    return press(K.A, 40);
  }
  if (cb2 === PM.CB2_POUCH) {
    if (!has(PM.T_POUCH)) return 0;
    if (p.done || s.op !== 'give' || p.giveFor !== p.si) return press(K.B, 40);
    const f = bagFind(4, s.item);
    if (f.at < 0 || f.n <= 0) { skip(); return press(K.B, 40); }
    const at = rd16(PM.POUCH_ROW) + rd16(PM.POUCH_TOP);
    if (at !== f.at) return move(at < f.at ? K.DOWN : K.UP, Math.abs(at - f.at));
    return press(K.A, 40);
  }
  if (CA.CB2_SUMMARY.includes(cb2)) return press(K.B, 30);   // not ours: out
  if (cb2 === CA.CB2_FIELD) return fieldKeys(p, inPc ? PC.ENTRY : s.op === 'tm' && !p.done ? 2 : 1, has, press, move, end);
  if (cb2 !== CA.CB2_EVO) {   // (v119) the TM Case (it has no main callback the Coach knows: it's known by its list)
    const L = tmList();
    if (L) return tmCaseKeys(p, s, L, press, move, why => noLearn(s, why));
  }
  return 0;   // a screen fading in or out: wait
}

/** The loop: the display's own rhythm where workers have one (requestAnimationFrame), else a short timer. */
function loop() {
  const id = ++loopId;
  if (typeof self.requestAnimationFrame === 'function' && ctx) {
    pace.last = 0;
    const step = t => { if (id !== loopId || !running) return; if (rushing()) pace.last = 0; else noteRefresh(t); tick(performance.now(), true); self.requestAnimationFrame(step); };
    self.requestAnimationFrame(step);
  } else {
    const step = () => { if (id !== loopId || !running) return; tick(performance.now(), false); setTimeout(step, maxSpeed || bootFrames ? 0 : Math.max(1, Math.min(8, due - performance.now() - 1))); };
    setTimeout(step, 0);
  }
}

function setRunning(on) {
  if (on === running) return;
  running = on && !!core;
  if (running) { due = performance.now(); secondStart = due; framesThisSecond = 0; emuMs = 0; slowTicks = 0; loop(); }
  else {
    loopId++; audioChunks = []; audioLen = 0;
    // (v153) the game stops (you left the app, or paused): the recorder's last steps go to the page now
    if (live && core) { const t = trackOut(true, rd32(LA.CB2) === CA.CB2_FIELD); if (t) post({ type: 'live', frame: core.frameCount(), trk: t }); }
  }
}

self.onmessage = async ev => {
  const m = ev.data || {};
  try {
    switch (m.type) {
      case 'init':
        if (m.canvas) setCanvas(m.canvas); else setCanvas(null);
        if (m.audioPort) audioPort = m.audioPort;
        await boot();
        post({ type: 'ready', version: ENGINE_VERSION, offscreen: !!ctx, workerFrames: typeof self.requestAnimationFrame === 'function' });
        break;
      case 'audioPort': audioPort = m.port || null; break;
      case 'load': {
        // { rom: ArrayBuffer, save: ArrayBuffer | null, state: ArrayBuffer | null }
        setRunning(false);
        const module = await boot();
        if (core) { try { core.x.emu_unload(); } catch (e) { /* a fresh core below */ } }
        core = await GBACore.create(module); hands = null; brisk = false;
        const rom = new Uint8Array(m.rom);
        textPatch = !!(m.patches && m.patches.text);
        skipOn = !!(m.patches && m.patches.intro);
        core.load(rom, m.save ? new Uint8Array(m.save) : null);
        let resumed = false;
        if (m.state) { try { core.loadState(new Uint8Array(m.state)); resumed = true; } catch (e) { post({ type: 'note', message: 'The resume point did not fit this game, so it starts from the save.' }); } }
        bootFrames = skipOn && !resumed ? BOOT_FRAMES : 0;
        pcLayout = self.RRPC ? self.RRPC.layout(rom) : null; pcDue = !!pcLayout;
        present();
        post({ type: 'loaded', info: core.info(), resumed });
        if (live) liveSample(true);
        break;
      }
      case 'keys': keys = m.keys | 0; keysAt = performance.now(); if (keys && pilot && !m.beat) pilotEnd(false, 'you'); if (keys && hands) hands.stop('you'); break;
      case 'pilot':
        if (pilot) pilotEnd(false, 'replaced');
        if (m.goal && core) pilot = newPilot(m.id, m.goal);
        break;
      case 'hands':
        if (!handsNow()) { post({ type: 'hands', id: m.id, ok: false, why: 'nogame' }); break; }
        brisk = !!m.goal;
        if (m.goal) hands.start(Object.assign({}, m.goal, { hid: m.id, id: m.goal.id })); else hands.stop('stopped');
        break;
      case 'look': post(look(m)); break;
      case 'run': setRunning(!!m.on); break;
      case 'rec': if (m.on) rec = { runs: [] }; else if (rec) recStop(); else post({ type: 'rec', runs: [] }); break;   // (v89)
      case 'patches': textPatch = !!m.text; break;
      case 'speed':
        maxSpeed = m.speed === 'max';
        speed = maxSpeed ? 1 : Math.max(1, Math.min(8, m.speed | 0 || 1));
        due = performance.now();
        break;
      case 'sound': audioOn = !!m.on; break;
      case 'live': live = m.on ? { n: 0, sent: {} } : null; if (live && core) liveSample(true); break;
      case 'snapshot': {
        // the whole machine plus the save as it is now: resuming from both continues exactly here
        if (!core) { post({ type: 'snapshot', id: m.id, state: null }); break; }
        const state = core.saveState(), save = core.save();
        post({ type: 'snapshot', id: m.id, map: !pilot && rd32(LA.CB2) === OVERWORLD, state: state.buffer, save: save.buffer, frame: core.frameCount() }, [state.buffer, save.buffer]);
        break;
      }
      case 'save': {
        // the save as the game has written it so far
        if (!core) { post({ type: 'save', id: m.id, save: null }); break; }
        const save = core.save();
        post({ type: 'save', id: m.id, save: save.buffer }, [save.buffer]);
        break;
      }
      case 'reset': if (core) { core.reset(); bootFrames = skipOn ? BOOT_FRAMES : 0; pcDue = !!pcLayout; present(); if (live) liveSample(true); } break;
      case 'beat': post(Object.assign({ type: 'beat', id: m.id }, beatOf(m.ids))); break;   // (v158)
      case 'nature': post(Object.assign({ type: 'natured', id: m.id }, natureSet(m))); break;   // (v126)
      case 'pcRestore': {
        // Pokémon from a backup whose PC is good, after a repair (play.js: onPc); the game is where pcCheck left it
        let placed = null;
        if (core && pcLayout && !core.saveBusy() && rd32(LA.STORAGE_PTR) === pcLayout.sp) placed = self.RRPC.place(pcRead, pcWrite, pcLayout, m.mons || [], partyKeys());
        post({ type: 'pcRestored', id: m.id, placed });
        break;
      }
      case 'unload': setRunning(false); if (core) { core.x.emu_unload(); core = null; } break;
      default: break;
    }
  } catch (e) { fail(m.type, e); }
};
