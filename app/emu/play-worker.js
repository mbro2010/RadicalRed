/* The Play screen's game thread. Runs the Game Boy Advance core (core.js + mgba.wasm) at the console's own pace,
 * 59.7275 frames a second, or faster while fast-forward is on; draws each shown frame on the page's canvas (handed over
 * as an OffscreenCanvas, or sent back as pixels where a browser can't hand one over); sends the sound straight to the
 * page's audio worklet; and tells the page when the game has finished writing its save. The page never sees the ROM
 * again after handing it over, and nothing here goes over the network except fetching mgba.wasm. */
'use strict';
self.importScripts('core.js');
const { GBACore, W, H } = self.RRCore;
const FRAME_MS = 1000 / 59.7275;

let core = null, booting = null;
let canvas = null, ctx = null, image = null, pixels32 = null;
let audioPort = null, audioOn = true;
let keys = 0, running = false, speed = 1, maxSpeed = false, saving = false;
let due = 0, loopId = 0;
let framesThisSecond = 0, secondStart = 0, slowTicks = 0, emuMs = 0;
let audioChunks = [], audioLen = 0;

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

function flushAudio(rate) {
  if (!audioLen) return;
  if (audioPort && audioOn && speed === 1 && !maxSpeed && !saving) {
    const out = new Int16Array(audioLen);
    let o = 0;
    for (const c of audioChunks) { out.set(c, o); o += c.length; }
    audioPort.postMessage({ rate, samples: out }, [out.buffer]);
  }
  audioChunks = []; audioLen = 0;
}

function runOne() {
  const t = performance.now();
  core.frame(keys);
  const s = core.audio();
  if (s.length && audioOn && speed === 1 && !maxSpeed && !saving) { audioChunks.push(s.slice()); audioLen += s.length; }
  if (core.savesSettled()) { const save = core.save(); post({ type: 'saved', save: save.buffer, frame: core.frameCount() }, [save.buffer]); }
  framesThisSecond++;
  emuMs += performance.now() - t;
}

/** One tick of the display: run the frames that are due by now (at most a few, so a slow moment doesn't snowball),
 *  then show the last one. Fast-forward runs `speed` frames per frame's worth of time, or as many as fit for max.
 *  While the game writes its save it runs as fast as it can too: the same frames, sooner. */
function tick(now) {
  if (!running || !core) return;
  saving = core.saveBusy();
  const flat = maxSpeed || saving;
  const period = flat ? 0 : FRAME_MS / speed;
  if (now - due > 120) due = now;   // fell behind (a hidden page, a slow phone): carry on from here, don't race
  let n = 0;
  const t0 = performance.now(), budget = flat ? 11 : 30, cap = flat ? 64 : 4 * speed;
  try {
    if (flat) { while (n < cap && performance.now() - t0 < budget) { runOne(); n++; if (saving && !maxSpeed && !core.saveBusy()) break; } due = performance.now(); }
    else while (due <= now + 2 && n < cap) { runOne(); due += period; n++; }
    if (n) { present(); flushAudio(core.x.emu_audio_rate()); }
  } catch (e) { running = false; fail('run', e); return; }
  if (!flat && performance.now() - t0 > FRAME_MS) slowTicks++;
  if (now - secondStart >= 1000) {
    // msPerFrame is what one frame costs this device: 16.7 ms would be just fast enough, 4 ms leaves room for 4x
    post({ type: 'stats', fps: framesThisSecond * 1000 / (now - secondStart), msPerFrame: framesThisSecond ? emuMs / framesThisSecond : 0, slow: slowTicks, speed: maxSpeed ? 'max' : speed, saving });
    framesThisSecond = 0; slowTicks = 0; emuMs = 0; secondStart = now;
  }
}

/** The loop: the display's own rhythm where workers have one (requestAnimationFrame), else a short timer. */
function loop() {
  const id = ++loopId;
  if (typeof self.requestAnimationFrame === 'function' && ctx) {
    const step = t => { if (id !== loopId || !running) return; tick(performance.now()); self.requestAnimationFrame(step); };
    self.requestAnimationFrame(step);
  } else {
    const step = () => { if (id !== loopId || !running) return; tick(performance.now()); setTimeout(step, maxSpeed ? 0 : Math.max(1, Math.min(8, due - performance.now() - 1))); };
    setTimeout(step, 0);
  }
}

function setRunning(on) {
  if (on === running) return;
  running = on && !!core;
  if (running) { due = performance.now(); secondStart = due; framesThisSecond = 0; emuMs = 0; slowTicks = 0; loop(); }
  else { loopId++; audioChunks = []; audioLen = 0; }
}

self.onmessage = async ev => {
  const m = ev.data || {};
  try {
    switch (m.type) {
      case 'init':
        if (m.canvas) setCanvas(m.canvas); else setCanvas(null);
        if (m.audioPort) audioPort = m.audioPort;
        await boot();
        post({ type: 'ready', offscreen: !!ctx, workerFrames: typeof self.requestAnimationFrame === 'function' });
        break;
      case 'audioPort': audioPort = m.port || null; break;
      case 'load': {
        // { rom: ArrayBuffer, save: ArrayBuffer | null, state: ArrayBuffer | null }
        setRunning(false);
        const module = await boot();
        if (core) { try { core.x.emu_unload(); } catch (e) { /* a fresh core below */ } }
        core = await GBACore.create(module);
        core.load(new Uint8Array(m.rom), m.save ? new Uint8Array(m.save) : null);
        let resumed = false;
        if (m.state) { try { core.loadState(new Uint8Array(m.state)); resumed = true; } catch (e) { post({ type: 'note', message: 'The resume point did not fit this game, so it starts from the save.' }); } }
        present();
        post({ type: 'loaded', info: core.info(), resumed });
        break;
      }
      case 'keys': keys = m.keys | 0; break;
      case 'run': setRunning(!!m.on); break;
      case 'speed':
        maxSpeed = m.speed === 'max';
        speed = maxSpeed ? 1 : Math.max(1, Math.min(8, m.speed | 0 || 1));
        due = performance.now();
        break;
      case 'sound': audioOn = !!m.on; break;
      case 'snapshot': {
        // the whole machine plus the save as it is now: resuming from both continues exactly here
        if (!core) { post({ type: 'snapshot', id: m.id, state: null }); break; }
        const state = core.saveState(), save = core.save();
        post({ type: 'snapshot', id: m.id, state: state.buffer, save: save.buffer, frame: core.frameCount() }, [state.buffer, save.buffer]);
        break;
      }
      case 'save': {
        // the save as the game has written it so far
        if (!core) { post({ type: 'save', id: m.id, save: null }); break; }
        const save = core.save();
        post({ type: 'save', id: m.id, save: save.buffer }, [save.buffer]);
        break;
      }
      case 'reset': if (core) { core.reset(); present(); } break;
      case 'unload': setRunning(false); if (core) { core.x.emu_unload(); core = null; } break;
      default: break;
    }
  } catch (e) { fail(m.type, e); }
};
