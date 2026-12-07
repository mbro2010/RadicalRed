/* The Play screen's file handling, kept apart from the page so the tests can run it: checking a game file is a GBA
 * ROM (and which), telling a finished in-game save from one the game is still writing, packing saves small for the
 * backups, and wrapping a save in a .zip for My Boy (the download list takes .zip, not .sav).
 *
 * A finished save: FireRed's flash holds two slots of 14 sectors; each save rewrites the older slot, sector by sector,
 * each with a footer (section id at 0xFF4, signature 0x08012025 at 0xFF8, save counter at 0xFFC). While the game is
 * writing, the slot it is writing has some sectors with the new counter and some with the old (or none), so a slot
 * counts as finished only when all 14 sections are there, once each, with one counter. The newest finished slot is
 * the save. Radical Red's engine also writes sectors 30 and 31 after the slot; the Play screen waits for the core to say
 * the writing has stopped before it backs up, so those are in the backup too. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RRSaves = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SECTOR = 0x1000, SIG = 0x08012025, SAVE_SIZE = 0x20000;
  /** Game files the Coach's data was read from, by SHA-1. */
  const KNOWN_ROMS = { '964f951a0fdaf209e4ea1344883ef0d557bb3a80': 'Radical Red 4.1' };

  const u16 = (b, o) => b[o] | b[o + 1] << 8;
  const u32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
  const ascii = (b, o, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = b[o + i]; if (c >= 32 && c < 127) s += String.fromCharCode(c); } return s.trim(); };

  /** Is this a GBA game, and is it FireRed-based (as Radical Red is)? { ok, title, code, why }. */
  function checkRom(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b.length < 0x200) return { ok: false, why: 'This file is too small to be a GBA game.' };
    if (b.length > 0x2000000) return { ok: false, why: 'This file is bigger than any GBA game (32 MB).' };
    let c = 0;
    for (let i = 0xA0; i < 0xBD; i++) c = (c - b[i]) & 0xFF;
    const headerOk = b[0xB2] === 0x96 && ((c - 0x19) & 0xFF) === b[0xBD];
    const title = ascii(b, 0xA0, 12), code = ascii(b, 0xAC, 4);
    if (!headerOk) return { ok: false, title, code, why: 'This file isn’t a GBA game (its header doesn’t check out). Pick the .gba file you play in My Boy.' };
    if (code !== 'BPRE') return { ok: false, title, code, why: `This is a different game (${title || 'unnamed'}, ${code || 'no code'}). Radical Red is built on FireRed (BPRE).` };
    return { ok: true, title, code };
  }

  /** Both save slots ({ base, counter, complete, sections }) and the newest finished one ({ base, counter }) or null. */
  function slots(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const out = [];
    if (b.length < SAVE_SIZE) return { slots: out, latest: null };
    for (const base of [0, 14 * SECTOR]) {
      const seen = new Set(), counters = new Set();
      let sections = 0;
      for (let k = 0; k < 14; k++) {
        const o = base + k * SECTOR;
        if (u32(b, o + 0xFF8) !== SIG) continue;
        const id = u16(b, o + 0xFF4);
        if (id > 13 || seen.has(id)) continue;
        seen.add(id); counters.add(u32(b, o + 0xFFC)); sections++;
      }
      const complete = sections === 14 && counters.size === 1;
      out.push({ base, complete, sections, counter: counters.size ? Math.max(...counters) : -1 });
    }
    const done = out.filter(s => s.complete).sort((x, y) => y.counter - x.counter);
    return { slots: out, latest: done.length ? { base: done[0].base, counter: done[0].counter } : null };
  }

  const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
  function crc32(b) { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ -1) >>> 0; }

  /** A .zip holding one file, stored as is (a save barely shrinks, and every unzip tool reads stored files). */
  function zipOne(name, data, when) {
    const d = data instanceof Uint8Array ? data : new Uint8Array(data);
    const nameBytes = new TextEncoder().encode(name);
    const t = when || new Date();
    const dosTime = (t.getHours() << 11) | (t.getMinutes() << 5) | (t.getSeconds() >> 1);
    const dosDate = ((Math.max(1980, t.getFullYear()) - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate();
    const crc = crc32(d);
    const local = new Uint8Array(30 + nameBytes.length), central = new Uint8Array(46 + nameBytes.length), end = new Uint8Array(22);
    const lv = new DataView(local.buffer), cv = new DataView(central.buffer), ev = new DataView(end.buffer);
    lv.setUint32(0, 0x04034B50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true); lv.setUint32(14, crc, true);
    lv.setUint32(18, d.length, true); lv.setUint32(22, d.length, true); lv.setUint16(26, nameBytes.length, true); lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    cv.setUint32(0, 0x02014B50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, d.length, true); cv.setUint32(24, d.length, true); cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, 0, true);
    central.set(nameBytes, 46);
    ev.setUint32(0, 0x06054B50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true);
    ev.setUint32(12, central.length, true); ev.setUint32(16, local.length + d.length, true);
    const out = new Uint8Array(local.length + d.length + central.length + end.length);
    out.set(local, 0); out.set(d, local.length); out.set(central, local.length + d.length); out.set(end, local.length + d.length + central.length);
    return out;
  }

  function toBase64(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromBase64(str) {
    const s = atob(str), out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  async function pipe(bytes, stream) {
    const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await out.arrayBuffer());
  }
  /** gzip where the browser has CompressionStream; otherwise the bytes as they are (marked so they read back). */
  async function pack(bytes) {
    if (typeof CompressionStream === 'function') return { z: 'gzip', data: toBase64(await pipe(bytes, new CompressionStream('gzip'))) };
    return { z: 'none', data: toBase64(bytes) };
  }
  async function unpack(p) {
    const raw = fromBase64(p.data);
    return p.z === 'gzip' ? pipe(raw, new DecompressionStream('gzip')) : raw;
  }

  async function sha1(bytes) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
    return Array.from(h, x => x.toString(16).padStart(2, '0')).join('');
  }

  /** Whether these bytes are a .zip (they start with a zip file header). */
  const isZip = b => !!b && b.length > 30 && b[0] === 0x50 && b[1] === 0x4B && b[2] === 3 && b[3] === 4;
  /** The save inside a .zip, as { name, data }: its .sav (or .srm, .fla, .sa1) file, else the first file the size of a
   *  save; null when it holds none. Reads files stored as they are (the Coach's own downloads), and deflated ones where
   *  the browser can inflate them. */
  async function unzipSave(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let end = -1;   // the end record, within the last 22 bytes plus room for a comment
    for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xFFFF); i--) if (v.getUint32(i, true) === 0x06054B50) { end = i; break; }
    if (end < 0) return null;
    const files = [];
    for (let k = 0, n = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true); k < n && p + 46 <= b.length; k++) {
      if (v.getUint32(p, true) !== 0x02014B50) break;
      const nl = v.getUint16(p + 28, true);
      files.push({ method: v.getUint16(p + 10, true), csize: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), off: v.getUint32(p + 42, true),
        name: new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)) });
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    const leaf = f => f.name.split('/').pop();
    const real = files.filter(f => leaf(f) && !/^__MACOSX\//.test(f.name) && !leaf(f).startsWith('._'));
    const pick = real.find(f => /\.(sav|srm|fla|sa1)$/i.test(f.name)) || real.find(f => f.size >= SAVE_SIZE);
    if (!pick || pick.off + 30 > b.length || v.getUint32(pick.off, true) !== 0x04034B50) return null;
    const at = pick.off + 30 + v.getUint16(pick.off + 26, true) + v.getUint16(pick.off + 28, true);
    const raw = b.subarray(at, at + pick.csize);
    if (pick.method === 0) return { name: leaf(pick), data: raw.slice() };
    let inflate = null;
    try { if (pick.method === 8 && typeof DecompressionStream === 'function') inflate = new DecompressionStream('deflate-raw'); } catch (e) { inflate = null; }
    if (!inflate) throw new Error('this browser can’t open that kind of .zip; unzip it first and pick the .sav');
    return { name: leaf(pick), data: await pipe(raw, inflate) };
  }

  return { SAVE_SIZE, KNOWN_ROMS, checkRom, slots, crc32, zipOne, toBase64, fromBase64, pack, unpack, sha1, isZip, unzipSave };
});
