/* Radical Red's PC boxes in the game's memory: where they are, whether they hold sense, and a repair.
 *
 * Why: from v42 to v45 the intro skip went around the title screen, where the game reads the PC in from the save, so
 * those sessions had leftover memory where the PC belongs, and an in-game save wrote it into the save file. A catch
 * with a full party then showed a garbled box name, "Someone's PC was full", and could crash the game. v46 fixed the
 * start, but a save or a resume point made in those sessions still carries the damage. The game thread checks the PC
 * after every start (play-worker.js: pcCheck) and repairs it here; the page then brings back the boxed Pokémon from the
 * newest backup of the same game whose PC is good (fromSave + place).
 *
 * The layout (Radical Red 4.1, read from its code: the box functions jump to CFRU code that looks up three tables).
 * 25 boxes of 30. A boxed Pokémon is 58 bytes, CFRU's packed form (personality, trainer, nickname, language, flags,
 * trainer name, markings, then species at 0x1C, item, experience at 0x20, ...; no checksum). Boxes 1-19 follow the PC
 * pointer's first byte (the current box) at 0x02029318, 1740 bytes each; 20-25 sit in spare room elsewhere. The names
 * of boxes 1-14 are at 0x02031658 (9 bytes each, as in FireRed), those of 15-25 just before them, backwards; the
 * wallpapers (0-15) of 1-14 at 0x020316D6, of 15-25 at 0x0203143C. Between those wallpapers and names, 430 bytes the
 * game leaves at zero. In the save file the PC's sections 5-12, and the first 424 bytes of 13, are the memory from the
 * PC pointer on, byte for byte (boxes 1-18 and the first 14 slots of 19); the rest is packed elsewhere.
 * Works in the page, the game thread and Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RRPC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const BOXES = 25, PER_BOX = 30, MON = 58, NAME = 9, WALLS = 16;
  const SP = 0x02029314;                                   // where the PC pointer (0x03005010) points
  const ROM_TABLES = { box: 0x01148930, name: 0x01148994, wall: 0x011489F8 };   // file offsets of the three tables
  const SPECIES_MAX = 1536, EXP_MAX = 2000000;              // Radical Red's species ids go to 1375
  const SAVE_RAW = 8 * 3968 + 424;                          // the save's bytes that are the PC's memory as it is

  // Radical Red 4.1's own tables, as its ROM has them (layout() checks the ROM says the same)
  const BOX_AT = [0x02029318, 0x020299E4, 0x0202A0B0, 0x0202A77C, 0x0202AE48, 0x0202B514, 0x0202BBE0, 0x0202C2AC, 0x0202C978,
    0x0202D044, 0x0202D710, 0x0202DDDC, 0x0202E4A8, 0x0202EB74, 0x0202F240, 0x0202F90C, 0x0202FFD8, 0x020306A4, 0x02030D70,
    0x0203CB44, 0x0203D210, 0x0203D8DC, 0x02027434, 0x02027B00, 0x02024638];
  const NAME_AT = Array.from({ length: BOXES }, (_, i) => i < 14 ? 0x02031658 + NAME * i : 0x02031658 - NAME * (i - 13));
  const WALL_AT = Array.from({ length: BOXES }, (_, i) => i < 14 ? 0x020316D6 + i : 0x0203143C + i - 14);
  const LAYOUT = { sp: SP, box: BOX_AT, name: NAME_AT, wall: WALL_AT, gap: [0x02031447, 0x020315F5] };

  const u16 = (b, o) => b[o] | b[o + 1] << 8;
  const u32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;

  /** The PC's layout if this ROM is Radical Red 4.1 (its three tables match), else null: nothing is checked then. */
  function layout(rom) {
    if (!rom || rom.length < ROM_TABLES.wall + 4 * BOXES) return null;
    for (let i = 0; i < BOXES; i++) {
      if (u32(rom, ROM_TABLES.box + 4 * i) !== BOX_AT[i] || u32(rom, ROM_TABLES.name + 4 * i) !== NAME_AT[i] || u32(rom, ROM_TABLES.wall + 4 * i) !== WALL_AT[i]) return null;
    }
    return LAYOUT;
  }

  /** One slot: 'empty' (all zero), 'mon' (a Pokémon), 'loose' (no species, so the game sees it empty, but not cleared)
   *  or 'junk' (something that isn't a Pokémon). */
  function slot(b, o) {
    let any = false;
    for (let i = 0; i < MON; i++) if (b[o + i]) { any = true; break; }
    if (!any) return 'empty';
    const species = u16(b, o + 0x1C);
    if (!species) return 'loose';
    const flags = b[o + 0x13], lang = b[o + 0x12];
    return species < SPECIES_MAX && (flags & 3) === 2 && lang >= 1 && lang <= 7 && u32(b, o + 0x20) <= EXP_MAX ? 'mon' : 'junk';
  }
  /** A box name the game's keyboard could have made: up to 8 letters, digits, spaces and punctuation, then the end. */
  function nameOk(b, o) {
    for (let i = 0; i < NAME; i++) {
      const c = b[o + i];
      if (c === 0xFF) return i > 0;
      if (!(c === 0 || (c >= 0xA1 && c <= 0xEE) || c === 0xF0)) return false;
    }
    return false;
  }
  /** "Box1" .. "Box25", as a new game names them. */
  function defaultName(i) {
    const out = new Uint8Array(NAME), digits = String(i + 1);
    out.set([0xBC, 0xE3, 0xEC]);
    for (let k = 0; k < digits.length; k++) out[3 + k] = 0xA1 + +digits[k];
    out[3 + digits.length] = 0xFF;
    return out;
  }
  /** A new game's wallpapers: 0 1 0 1 4 5 4 5 8 9 8 9 12 13 12 13 0 1 ... */
  const defaultWall = i => (i % WALLS) & ~2;

  /** What the PC holds now. read(address, length) gives a copy of the game's memory. */
  function check(read, L) {
    const r = { current: read(L.sp, 1)[0], names: 0, walls: 0, mons: 0, junk: 0, loose: 0, gap: 0 };
    L.name.forEach(a => { if (!nameOk(read(a, NAME), 0)) r.names++; });
    L.wall.forEach(a => { if (read(a, 1)[0] >= WALLS) r.walls++; });
    L.box.forEach(a => {
      const b = read(a, PER_BOX * MON);
      for (let s = 0; s < PER_BOX; s++) { const k = slot(b, s * MON); if (k === 'mon') r.mons++; else if (k === 'junk') r.junk++; else if (k === 'loose') r.loose++; }
    });
    if (L.gap) { const g = read(L.gap[0], L.gap[1] - L.gap[0]); for (const x of g) if (x) r.gap++; }
    r.damaged = r.current >= BOXES || r.names > 0 || r.walls > 0 || r.junk > 0;
    return r;
  }

  /** Repairs a damaged PC in place; null when it is fine. Keeps every Pokémon, clears the slots that aren't one, names
   *  the boxes that have no proper name Box1..Box25, goes back to Box 1, and resets the wallpapers if any is out of
   *  range. write(address, bytes) writes to the game's memory. */
  function repair(read, write, L) {
    const before = check(read, L);
    if (!before.damaged) return null;
    const out = { current: before.current, names: 0, walls: 0, cleared: 0, kept: 0 };
    const head = read(L.sp, 4);
    head[0] = 0; head[1] = head[2] = head[3] = 0;   // the current box was leftover memory too: Box 1
    write(L.sp, head);
    L.name.forEach((a, i) => { if (!nameOk(read(a, NAME), 0)) { write(a, defaultName(i)); out.names++; } });
    // the leftover memory that damaged the PC damaged every wallpaper with it: one out of range resets them all
    if (before.walls) L.wall.forEach((a, i) => { write(a, Uint8Array.of(defaultWall(i))); out.walls++; });
    const zero = new Uint8Array(MON);
    L.box.forEach(a => {
      const b = read(a, PER_BOX * MON);
      for (let s = 0; s < PER_BOX; s++) {
        const k = slot(b, s * MON);
        if (k === 'junk' || k === 'loose') { write(a + s * MON, zero); out.cleared++; } else if (k === 'mon') out.kept++;
      }
    });
    if (L.gap && before.gap) write(L.gap[0], new Uint8Array(L.gap[1] - L.gap[0]));
    return out;
  }

  /** The PC as a save file has it: the trainer (to match a backup to the game), the current box, whether the PC holds
   *  sense, and the boxed Pokémon in the part of the PC the save keeps as memory (boxes 1-18, 19's first 14 slots).
   *  null when the file has no finished save. */
  function fromSave(bytes) {
    if (!bytes || bytes.length < 0x1C000) return null;
    const pick = base => {
      const at = {}; let counter = -1;
      for (let s = 0; s < 14; s++) {
        const o = (base + s) * 0x1000, id = u16(bytes, o + 0xFF4);
        if (u32(bytes, o + 0xFF8) !== 0x08012025 || id > 13 || at[id] != null) return null;
        const c = u32(bytes, o + 0xFFC);
        if (counter >= 0 && c !== counter) return null;
        counter = c; at[id] = o;
      }
      return { at, counter };
    };
    const a = pick(0), b = pick(14);
    const slotOf = a && b ? (b.counter > a.counter ? b : a) : a || b;
    if (!slotOf) return null;
    const mem = new Uint8Array(SAVE_RAW);
    for (let id = 5; id <= 13; id++) {
      const off = (id - 5) * 3968, n = Math.min(3968, SAVE_RAW - off);
      mem.set(bytes.subarray(slotOf.at[id], slotOf.at[id] + n), off);
    }
    const out = { counter: slotOf.counter, tid: u32(bytes, slotOf.at[0] + 0x0A), current: mem[0], junk: 0, mons: [] };
    for (let bx = 0; bx < BOXES; bx++) {
      const base = BOX_AT[bx] - SP;
      if (base < 0 || base >= SAVE_RAW) continue;
      for (let s = 0; s < PER_BOX; s++) {
        const o = base + s * MON;
        if (o + MON > SAVE_RAW) break;
        const k = slot(mem, o);
        if (k === 'mon') out.mons.push({ box: bx, slot: s, species: u16(mem, o + 0x1C), data: mem.slice(o, o + MON) });
        else if (k === 'junk') out.junk++;
      }
    }
    out.clean = out.current < BOXES && out.junk === 0;
    return out;
  }

  /** Puts Pokémon from a backup into the PC: each into its own box and slot if that's empty, else the first empty slot
   *  of its box, else of any box. One the party or the PC already has (same personality and trainer) is left out.
   *  party: the party's [personality, trainer] pairs. Returns where each went. */
  function place(read, write, L, mons, party) {
    const key = (b, o) => u32(b, o) + ':' + u32(b, o + 4);
    const have = new Set((party || []).map(p => (p[0] >>> 0) + ':' + (p[1] >>> 0)));
    const boxes = L.box.map(a => read(a, PER_BOX * MON));
    boxes.forEach(b => { for (let s = 0; s < PER_BOX; s++) if (slot(b, s * MON) === 'mon') have.add(key(b, s * MON)); });
    const free = (bx, s) => slot(boxes[bx], s * MON) === 'empty';
    const placed = [];
    for (const m of mons || []) {
      const d = m.data instanceof Uint8Array ? m.data : new Uint8Array(m.data);
      if (d.length !== MON || slot(d, 0) !== 'mon' || have.has(key(d, 0))) continue;
      let at = null;
      if (m.box >= 0 && m.box < BOXES && m.slot >= 0 && m.slot < PER_BOX && free(m.box, m.slot)) at = [m.box, m.slot];
      for (let s = 0; !at && m.box >= 0 && m.box < BOXES && s < PER_BOX; s++) if (free(m.box, s)) at = [m.box, s];
      for (let bx = 0; !at && bx < BOXES; bx++) for (let s = 0; !at && s < PER_BOX; s++) if (free(bx, s)) at = [bx, s];
      if (!at) break;
      write(L.box[at[0]] + at[1] * MON, d);
      boxes[at[0]].set(d, at[1] * MON);
      have.add(key(d, 0));
      placed.push({ box: at[0], slot: at[1], species: u16(d, 0x1C) });
    }
    return placed;
  }

  return { BOXES, PER_BOX, MON, LAYOUT, layout, slot, nameOk, defaultName, defaultWall, check, repair, fromSave, place };
});
