// The Play screen's Game Boy Advance core: mGBA built for WebAssembly by emu/build.sh (app/emu/mgba.wasm), and the little
// bit of WASI it needs. There are no files and no environment: the game and its save are handed over in memory. The
// clock reads the phone's local time, so a game that keeps time sees the same hour My Boy would show it.
// Runs in the Play screen's worker and in node (tests).
(function (root) {
  'use strict';
  const EBADF = 8, ENOENT = 44;
  const W = 240, H = 160;

  function wasiImports(memory, log) {
    const view = () => new DataView(memory().buffer);
    const no = () => EBADF, none = () => ENOENT;
    let line = '';
    return {
      environ_sizes_get(countPtr, sizePtr) { const v = view(); v.setUint32(countPtr, 0, true); v.setUint32(sizePtr, 0, true); return 0; },
      environ_get() { return 0; },
      clock_time_get(id, precision, outPtr) {
        // 0 is the wall clock: local time, as mGBA turns it into the date with the C library's UTC-only localtime
        const ms = id === 0 ? Date.now() - new Date().getTimezoneOffset() * 60000 : performance.now();
        view().setBigUint64(outPtr, BigInt(Math.round(ms * 1e6)), true);
        return 0;
      },
      fd_write(fd, iovs, iovsLen, writtenPtr) {
        const v = view(), bytes = new Uint8Array(memory().buffer);
        let n = 0;
        for (let i = 0; i < iovsLen; i++) {
          const p = v.getUint32(iovs + 8 * i, true), len = v.getUint32(iovs + 8 * i + 4, true);
          line += String.fromCharCode.apply(null, bytes.subarray(p, p + len));
          n += len;
        }
        for (let k; (k = line.indexOf('\n')) >= 0; line = line.slice(k + 1)) if (log) log(line.slice(0, k));
        v.setUint32(writtenPtr, n, true);
        return 0;
      },
      fd_close: no, fd_fdstat_get: no, fd_filestat_get: no, fd_filestat_set_size: no, fd_filestat_set_times: no,
      fd_pread: no, fd_read: no, fd_readdir: no, fd_seek: no, fd_sync: no, fd_tell: no,
      fd_prestat_get: no, fd_prestat_dir_name: no,
      path_create_directory: none, path_filestat_get: none, path_open: none, path_remove_directory: none, path_unlink_file: none,
      proc_exit(code) { throw new Error('the emulator stopped (' + code + ')'); },
    };
  }

  /** GBA buttons, as bits of the mask frame() takes. */
  const KEYS = { A: 1, B: 2, SELECT: 4, START: 8, RIGHT: 16, LEFT: 32, UP: 64, DOWN: 128, R: 256, L: 512 };

  class GBACore {
    /** wasm: the bytes of mgba.wasm, a compiled WebAssembly.Module, or a Response to stream from. */
    static async create(wasm, opts) {
      let instance;
      const imports = { wasi_snapshot_preview1: wasiImports(() => instance.exports.memory, opts && opts.log) };
      if (wasm instanceof WebAssembly.Module) instance = await WebAssembly.instantiate(wasm, imports);
      else if (typeof Response !== 'undefined' && wasm instanceof Response) instance = (await WebAssembly.instantiateStreaming(wasm, imports)).instance;
      else instance = (await WebAssembly.instantiate(wasm, imports)).instance;
      return new GBACore(instance);
    }

    constructor(instance) {
      this.x = instance.exports;
      this.x._initialize();
      this.loaded = false;
    }

    /** The core's memory, as bytes. Make a fresh view after anything that can allocate: memory can grow. */
    bytes() { return new Uint8Array(this.x.memory.buffer); }

    /** Starts the game from the ROM's bytes, with the save's bytes or none (a new game). */
    load(rom, save) {
      const x = this.x;
      const romPtr = x.emu_alloc(rom.length);
      if (!romPtr) throw new Error('not enough memory for the game');
      this.bytes().set(rom, romPtr);
      let savePtr = 0;
      if (save && save.length) {
        savePtr = x.emu_alloc(save.length);
        this.bytes().set(save, savePtr);
      }
      const ok = x.emu_load(romPtr, rom.length, savePtr, savePtr ? save.length : 0);
      if (savePtr) x.emu_free(savePtr);
      if (!ok) throw new Error('the game would not start');
      this.loaded = true;
      this.screenPtr = x.emu_screen();
      this.ewramPtr = x.emu_ewram();
      this.iwramPtr = x.emu_iwram();
      this.savePtr = x.emu_save_data();
      this.audioRate = x.emu_audio_rate();
    }

    /** Runs one frame (1/59.73 s of game time) with the buttons in `keys` held. */
    frame(keys) { this.x.emu_run_frame(keys | 0); }

    /** (v171) Makes the picture of one frame in n + 1 only (0: every one). The game itself runs the same. */
    skipFrames(n) { if (this.x.emu_frameskip && n !== this.skipping) { this.skipping = n; this.x.emu_frameskip(n); } }

    reset() { this.x.emu_reset(); }

    /** The screen as RGBA into `out` (240*160*4 bytes), opaque. */
    screen(out) {
      const src = new Uint32Array(this.x.memory.buffer, this.screenPtr, W * H);
      const dst = new Uint32Array(out.buffer, out.byteOffset, W * H);
      for (let i = 0; i < W * H; i++) dst[i] = src[i] | 0xff000000;
      return out;
    }

    /** The sound made since the last call: interleaved stereo 16-bit samples at audioRate (a view: copy it to keep). */
    audio() {
      const n = this.x.emu_audio_read();
      return new Int16Array(this.x.memory.buffer, this.x.emu_audio_buffer(), 2 * n);
    }

    /** A copy of the save as the game has written it (128 KiB for Radical Red's flash). */
    save() {
      const size = this.x.emu_save_size() || 0x20000;
      return this.bytes().slice(this.savePtr, this.savePtr + size);
    }

    /** How many saves the game has finished writing since the last call. */
    savesSettled() { return this.x.emu_saves_settled(); }

    /** Whether the game is writing its save (or just wrote to it). */
    saveBusy() { return !!this.x.emu_save_busy(); }

    /** Reads `len` bytes at a GBA address in work RAM (0x02...), fast RAM (0x03...) or the ROM, as a copy. */
    read(address, len) {
      const region = address >>> 24, off = address & 0xffffff;
      if (region === 2 && off + len <= 0x40000) return this.bytes().slice(this.ewramPtr + off, this.ewramPtr + off + len);
      if (region === 3 && off + len <= 0x8000) return this.bytes().slice(this.iwramPtr + off, this.iwramPtr + off + len);
      const out = new Uint8Array(len);
      for (let i = 0; i < len; i++) out[i] = this.x.emu_read8(address + i);
      return out;
    }

    /** Live views of work RAM and fast RAM (valid until memory grows). */
    ewram() { return new Uint8Array(this.x.memory.buffer, this.ewramPtr, 0x40000); }
    iwram() { return new Uint8Array(this.x.memory.buffer, this.iwramPtr, 0x8000); }

    frameCount() { return this.x.emu_frame_count() >>> 0; }

    /** A snapshot of the whole machine (resume exactly where you were, together with the save from save()). */
    saveState() {
      const n = this.x.emu_state_size(), p = this.x.emu_alloc(n);
      if (!this.x.emu_state_save(p)) { this.x.emu_free(p); throw new Error('could not snapshot the game'); }
      const out = this.bytes().slice(p, p + n);
      this.x.emu_free(p);
      return out;
    }

    loadState(state) {
      const p = this.x.emu_alloc(state.length);
      this.bytes().set(state, p);
      const ok = this.x.emu_state_load(p);
      this.x.emu_free(p);
      if (!ok) throw new Error('that snapshot does not fit this game');
    }

    info() {
      return { saveType: this.x.emu_save_type(), saveSize: this.x.emu_save_size(), rtc: !!this.x.emu_has_rtc(), errors: this.x.emu_errors(), audioRate: this.audioRate };
    }
  }

  const api = { GBACore, KEYS, W, H, wasiImports };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RRCore = api;
})(typeof self !== 'undefined' ? self : this);
