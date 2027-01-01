/* The Coach's hands in the overworld ("Coach plays"). They run in the game thread (play-worker.js) next to the emulator:
 * each frame they read where the player is, the map and the people on it from Radical Red's memory, and carry out one
 * goal at a time (walk to a place on any map, talk to someone, look at a tile, pace in the grass, get through what the
 * game says), pressing the buttons a player would. The page decides the goals (coach/bot.js, only on plays.html);
 * battles are the battle autopilot's. A button the player presses ends the goal (why 'you').
 *
 * Memory (FireRed 1.0, which Radical Red keeps for all of these; checked in the emulator):
 *   gSaveBlock1Ptr 0x03005008 -> +0 x, +2 y (s16, map tiles), +4 map group, +5 map number; flags from +0xEE0
 *   gObjectEvents 0x02036E38, 16 x 0x24: +0 flags (bit 0 active), +5 graphics, +6 movement type, +7 trainer type,
 *     +8 local id, +9 map number, +0xA map group, +0xB elevation (low nibble), +0x10 x, +0x12 y (map tiles + 7),
 *     +0x14 the tile it left, +0x18 facing (low nibble: 1 south, 2 north, 3 west, 4 east), +0x1D sight range
 *   gPlayerAvatar 0x02037078: +0 flags (8 surfing), +4 the player's object
 *   gMapHeader 0x02036DFC: +0 layout, +4 events, +0xC connections (ROM pointers, see tools/world_maps.py)
 *   gBackupMapLayout 0x03005040: width, height, tiles (u16: metatile 0-9, collision 10-11, elevation 12-15), the map
 *     with 7 tiles of the maps next to it around it, so (x, y) on the map is (x + 7, y + 7) here
 *   the script engine: 0x03000EA8 status (0 running, 1 waiting, 2 done), 0x03000F9C 1 while the player can't move
 *   gTasks 0x03005090, 16 x 40: +0 function, +4 active
 *   gMapGroups: the ROM word at 0x0805524C points to it
 * The walking rules are the world walker's (tools/world_logic.py), which follow pokefirered's field_player_avatar.c:
 * collision bits, elevation, walls on one side of a tile, one-way ledges, water, doors and stairs, map seams. */
(function (root) {
  'use strict';

  const A = {
    SB1: 0x03005008, OBJ: 0x02036E38, OBJ_SIZE: 0x24, AVATAR: 0x02037078, HEADER: 0x02036DFC, VMAP: 0x03005040,
    SCRIPT: 0x03000EA8, LOCKED: 0x03000F9C, TASKS: 0x03005090, CB2: 0x030030F4, MAP_GROUPS: 0x0805524C,
    CB2_OVERWORLD: 0x080565B5, CB2_BATTLE: 0x08011101,
    // what the game says: its text (gStringVar4), the open menu (+2: its cursor), the tasks that wait on a menu, a
    // yes/no box and the naming screen, and the naming screen's own state (a pointer: +0x1800 what's typed, +0x1E10
    // what it's doing, 2 when it takes keys, +0x1E22 its page of keys, +0x1E23 its cursor's sprite)
    // the party menu (its cursor: 0-5 the Pokémon, two to a row, 6 OK, 7 Cancel) and Radical Red's own variables (0x5000 on)
    PARTY: 0x02024284, CB2_PARTY: 0x0811EBA1, CB2_BAG: 0x08107EE1, T_PICK: 0x0811FB29, T_PICKED: 0x090B6231, PARTY_SLOT: 0x0203B0A9, VARS: 0x0203B374,
    // (v152) the game's own variables (from 0x4000) in the save block, the ordinary Repel's steps left among them, and Infinite Repel being on
    VARS_SB1: 0x1000, REPEL_STEPS: 0x4020, REPEL_ON: 0x1045, LOOKING: 0x1048,
    TEXT: 0x02021D18, MENU: 0x0203ADE4, T_CHOICE: 0x0809CC99, T_YESNO: 0x0809CE55, T_LIST: 0x080CBB29, T_LISTMENU: 0x08106ECD, T_NAMING: 0x0809DD89, NAMING: 0x0203998C,
  };
  const CHARS = { 0: ' ', 0xAB: '!', 0xAC: '?', 0xAD: '.', 0xAE: '-', 0xB0: '…', 0xB4: '’', 0xB8: ',', 0xBA: '/', 0xF0: ':', 0x1B: 'é' };
  for (let i = 0; i < 10; i++) CHARS[0xA1 + i] = String(i);
  for (let i = 0; i < 26; i++) { CHARS[0xBB + i] = String.fromCharCode(65 + i); CHARS[0xD5 + i] = String.fromCharCode(97 + i); }
  const CTRL_ARGS = { 1: 1, 2: 1, 3: 1, 4: 3, 5: 1, 6: 1, 8: 1, 11: 2, 12: 1, 13: 1, 14: 1, 16: 2, 17: 1, 18: 1, 19: 1, 20: 1 };
  const PAGES = [['ABCDEF.', 'GHIJKL,', 'MNOPQRS', 'TUVWXYZ'], ['abcdef.', 'ghijkl,', 'mnopqrs', 'tuvwxyz'], ['01234', '56789']];
  const PAGE_AT = { 0: 2, 1: 0, 2: 1 };   // the game's number for each page: checked in the game
  const KEY = { A: 1, B: 2, SELECT: 4, START: 8, RIGHT: 16, LEFT: 32, UP: 64, DOWN: 128, R: 256, L: 512 };
  const DIRS = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
  const OPP = { N: 'S', S: 'N', W: 'E', E: 'W' };
  const DKEY = { N: KEY.UP, S: KEY.DOWN, W: KEY.LEFT, E: KEY.RIGHT };
  const FACE = { 1: 'S', 2: 'N', 3: 'W', 4: 'E' };
  const SURFABLE = new Set([0x10, 0x11, 0x12, 0x15, 0x50, 0x51, 0x52, 0x53]);
  const WATERFALL = 0x13, COUNTER = 0x80;
  const LEDGE = { 0x38: 'E', 0x39: 'W', 0x3A: 'N', 0x3B: 'S', 0x3E: 'S', 0x3F: 'S' };
  const WALL = { N: new Set([0x32, 0x34, 0x35]), S: new Set([0x33, 0x36, 0x37]), E: new Set([0x30, 0x34, 0x36]), W: new Set([0x31, 0x35, 0x37]) };
  const WARP_BEH = new Set([0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x69, 0x6A, 0x6B, 0x6C, 0x6D, 0x6E, 0x6F, 0x71]);
  const ARROW = { 0x62: 'E', 0x63: 'W', 0x64: 'N', 0x65: 'S', 0x6C: 'E', 0x6D: 'W', 0x6E: 'E', 0x6F: 'W' };   // arrow mats and side stairs: stand on it, then press this way
  const GRASS = new Set([0x02, 0x03, 0x07]);
  const CONN = { 1: 'S', 2: 'N', 3: 'W', 4: 'E' };
  const WANDERS = new Set([2, 3, 4, 5, 6]);
  for (let k = 0x19; k < 0x35; k++) WANDERS.add(k);
  // (v160) things in the way a field move clears, by their picture: the badge and the HM it takes (the game's own table)
  const CLEARS = { 95: [0x821, 0x153], 96: [0x825, 0x158], 92: [], 208: [] };   // the small tree: Cut (Cascade Badge), the rock: Rock Smash; items on the floor: picked up
  const can = (gfx, flag, mem) => { const c = CLEARS[gfx]; return !!c && (!c.length || flag(c[0]) && !!mem.has && mem.has(c[1])); };
  // (v160) triggers that send you back: while the variable is at the first number, unless you have all of the flags: the
  // gym town's gate (its own badge), the S.S. Anne's sailor, Saffron's four thirsty guards (the Tea), Routes 12 and 16
  // (Erika's and Sabrina's badges)
  // (v163) the sailor also turns everyone back once the ship has sailed (SAILED: that variable at that number), ticket or not
  const SAILED = [0x4053, 0x407E, 3];
  const STOPS = { 0x4053: [0, [0x234]], 0x4062: [0, [0x2A6]], 0x5055: [0, [0x823, 0x825], [3 * 256 + 30, 25 * 256 + 1]] };   // (the last: only on these maps)
  // (v160) lifts: the cab, its panel, what it needs, and where each line of its menu lets you out (their scripts' setdynamicwarp)
  const LIFTS = {
    [256 + 46]: { panel: [0, 2], need: 0x2A5, floors: [[1, 42, 24, 25], [1, 43, 28, 16], [1, 45, 20, 23]] },   // Rocket Hideout (the Lift Key)
    [256 + 58]: { panel: [0, 2], floors: [47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57].map((n, i) => [1, n, [22, 22, 22, 22, 22, 20, 23, 22, 24, 13, 13][i], 3]) },   // Silph Co.
  };
  // (v163) the Poké Rider (from Terry, once beaten by the Nugget Bridge in Cerulean City) flies you to a town you've been to, from anywhere outdoors in Kanto:
  // the town's flag, where you come down (all read in the game), and its place on the fly map (`at`: the page passes it on)
  const RIDER = 363, FLY_COST = 120, FLY_BIKE = 200;   // menu, map and flight take about as long as running this many tiles
  const FLY = [[0x890, 0, 6, 8, [4, 11], 'Pallet Town'], [0x891, 1, 26, 27, [4, 8], 'Viridian City'], [0x892, 2, 17, 26, [4, 4], 'Pewter City'], [0x893, 3, 22, 20, [14, 3], 'Cerulean City'], [0x894, 4, 6, 5, [18, 6], 'Lavender Town'],
    [0x895, 5, 15, 7, [14, 9], 'Vermilion City'], [0x896, 6, 48, 12, [11, 6], 'Celadon City'], [0x897, 7, 25, 32, [12, 12], 'Fuchsia City'], [0x898, 8, 14, 12, [4, 14], 'Cinnabar Island'], [0x899, 9, 11, 7, [2, 3], 'Indigo Plateau'],
    [0x89A, 10, 24, 39, [14, 6], 'Saffron City'], [0x8A2, 22, 12, 6, [8, 3], 'Route 4'], [0x8A3, 28, 13, 21, [18, 3], 'Route 10']];
  // (v168) the Bicycle on the Select button (Radical Red keeps that at 0x3D24 of the save block, not FireRed's 0x296): with B held twice as fast as running, on maps whose header lets you ride. Worth it from this many tiles on
  const BICYCLE = 360, SELECTED = 0x3D24, RIDEABLE = 0x18, RIDE_MIN = 14;
  const outdoors = k => k >> 8 === 3 && ((k & 255) <= 10 || (k & 255) >= 19 && (k & 255) <= 44);
  // floor tiles that slide you: on until one turns you, one stops you, or something is in the way
  const SPIN = { 0x54: 'E', 0x55: 'W', 0x56: 'N', 0x57: 'S' }, SPIN_STOP = 0x58;
  const SHUN = new Set([83, 84, 85, 86, 87].map(n => 256 + n).concat(3 * 256 + 35));   // the Seafoam Islands: currents and holes carry you off the way (Cinnabar Island is also reached from Pallet Town); (v168) Cycling Road rolls you south
  const SURF = [0x824, 0x155];   // the Soul Badge and HM03: facing water and pressing A asks to surf
  const CARD_KEY = 0x192, KEY_DOORS = [0x27A, 0x28D];   // Silph Co.'s doors: each a sign whose script looks at its own flag, then for the Card Key
  // the bytes after each script command a map's own script can hold on the way in (tools/script_walk.py)
  const SCRIPT_LEN = { 0x00: 0, 0x01: 0, 0x16: 4, 0x17: 4, 0x18: 4, 0x19: 4, 0x1A: 4, 0x21: 4, 0x22: 4, 0x23: 4, 0x25: 2, 0x26: 4, 0x28: 2, 0x29: 2, 0x2A: 2, 0x2B: 2, 0x3F: 7, 0x42: 4, 0x43: 0, 0x47: 4, 0x53: 2, 0x55: 2, 0x57: 6, 0x59: 4, 0x60: 2, 0x61: 2, 0x62: 2, 0x63: 6, 0x64: 2, 0x65: 3, 0xA2: 8, 0xA3: 0, 0xA4: 2, 0xA6: 1, 0xA7: 2, 0xAF: 4, 0xB0: 4, 0xD0: 2 };
  // (v164) the bytes after each command a script that hands something over can hold (any other ends the look, gives())
  const GIVE_LEN = Object.assign({}, SCRIPT_LEN, { 0x08: 1, 0x0F: 5, 0x15: 8, 0x1B: 2, 0x1C: 2, 0x27: 0, 0x2C: 4, 0x2D: 0, 0x2F: 2, 0x30: 0, 0x31: 2, 0x32: 0, 0x33: 3, 0x34: 2, 0x35: 0, 0x37: 1, 0x38: 1, 0x48: 2, 0x49: 4, 0x4F: 6, 0x50: 8, 0x51: 2, 0x52: 4, 0x54: 4, 0x56: 4, 0x58: 4, 0x5A: 0, 0x5B: 3, 0x66: 0, 0x67: 4, 0x68: 0, 0x69: 0, 0x6A: 0, 0x6B: 0, 0x6C: 0, 0x6D: 0, 0x7D: 3, 0x7F: 3, 0x80: 3, 0x81: 3, 0x82: 3, 0x83: 3, 0x84: 3, 0x85: 5, 0xA0: 0, 0xC5: 0, 0xC7: 1 });
  const BATTLE_LEN = { 0: 12, 1: 16, 2: 16, 3: 8, 4: 16, 5: 12, 6: 20, 7: 16, 8: 20, 9: 12 };
  // how far (in steps) it's worth going for something: a TM, HM or anything not named here 150 / 100; balls, medicine, berries and the
  // like, which the Coach hardly uses, only next to its way
  // (v167) which ways someone can look, by how they move (tools/world_logic.py FACING; any other looks all round)
  const LOOKS = { 7: 'N', 8: 'S', 9: 'W', 10: 'E', 13: 'SN', 14: 'WE', 15: 'NW', 16: 'NE', 17: 'SW', 18: 'SE', 19: 'SNW', 20: 'SNE', 21: 'NWE', 22: 'SWE' };
  const AUTO_RUN = 0x914, SIGHT = 300, SLIP = 60, SLIP_WAIT = 600;
  const REACH = id => (id >= 2 && id <= 86 && !(id >= 48 && id <= 51) && id !== 68 || id >= 133 && id <= 175 ? 40 : id >= 289 && id <= 346 || id >= 376 && id <= 445 ? 150 : 100);
  const UNDEF = 0x3FF, WILD = 0x8000;   // WILD (v157): wild Pokémon appear there on foot (the tile's encounter type is 1): grass, and a cave's floor

  function createHands(mem) {
    const { rd8, rd16, rd32 } = mem;
    const s16 = v => (v << 16) >> 16;
    const s8 = v => (v << 24) >> 24;

    // ---------------- the maps, from the ROM ----------------
    const maps = new Map();
    const attrCache = new Map();
    function attrs(ts, count) {
      if (!ts) return null;
      const k = ts + ':' + count;
      if (attrCache.has(k)) return attrCache.get(k);
      const p = rd32(ts + 0x14), out = new Uint16Array(count);
      if (p >= 0x08000000) for (let i = 0; i < count; i++) { const a = rd32(p + 4 * i); out[i] = a & 0x1FF | ((a >>> 24 & 7) === 1 ? WILD : 0); }
      attrCache.set(k, out);
      return out;
    }
    function headerOf(g, n) {
      const groups = rd32(A.MAP_GROUPS);
      const grp = rd32(groups + 4 * g);
      return grp >= 0x08000000 ? rd32(grp + 4 * n) : 0;
    }
    /** One map as the ROM has it: size, tiles with their behavior, people, doors, triggers, signs, seams. */
    function mapOf(g, n) {
      const key = g * 256 + n;
      if (maps.has(key)) return maps.get(key);
      const h = headerOf(g, n);
      if (!(h >= 0x08000000)) { maps.set(key, null); return null; }
      const lay = rd32(h), w = rd32(lay), ht = rd32(lay + 4), data = rd32(lay + 12);
      const prim = attrs(rd32(lay + 16), 640), sec = attrs(rd32(lay + 20), 384);
      const tiles = new Uint16Array(w * ht), beh = new Uint16Array(w * ht), wild = new Uint8Array(w * ht);
      for (let i = 0; i < w * ht; i++) {
        const t = rd16(data + 2 * i), mt = t & 0x3FF, b = mt < 640 ? (prim ? prim[mt] : 0) : (sec ? sec[mt - 640] || 0 : 0);
        tiles[i] = t;
        beh[i] = b & 0x1FF; wild[i] = b & WILD ? 1 : 0;
      }
      const ev = rd32(h + 4);
      const nObj = rd8(ev), nWarp = rd8(ev + 1), nCoord = rd8(ev + 2), nBg = rd8(ev + 3);
      const objects = [], warps = [], coords = [], bgs = [];
      for (let k = 0, p = rd32(ev + 4); k < Math.min(nObj, 64); k++) {
        const o = p + 24 * k;
        objects.push({ id: rd8(o), gfx: rd8(o + 1), x: s16(rd16(o + 4)), y: s16(rd16(o + 6)), elev: rd8(o + 8), move: rd8(o + 9), trainer: rd16(o + 0xC), sight: rd16(o + 0xE), script: rd32(o + 0x10), flag: rd16(o + 0x14) });
      }
      for (let k = 0, p = rd32(ev + 8); k < Math.min(nWarp, 64); k++) {
        const o = p + 8 * k;
        warps.push({ x: s16(rd16(o)), y: s16(rd16(o + 2)), elev: rd8(o + 4), toWarp: rd8(o + 5), to: [rd8(o + 7), rd8(o + 6)] });
      }
      for (let k = 0, p = rd32(ev + 12); k < Math.min(nCoord, 64); k++) {
        const o = p + 16 * k;
        coords.push({ x: s16(rd16(o)), y: s16(rd16(o + 2)), elev: rd8(o + 4), v: rd16(o + 6), value: rd16(o + 8), script: rd32(o + 12) });
      }
      for (let k = 0, p = rd32(ev + 16); k < Math.min(nBg, 64); k++) {
        const o = p + 12 * k;
        bgs.push({ x: s16(rd16(o)), y: s16(rd16(o + 2)), elev: rd8(o + 4), kind: rd8(o + 5), data: rd32(o + 8) });
      }
      const connections = [];
      const con = rd32(h + 12);
      if (con >= 0x08000000) {
        const cnt = rd32(con), arr = rd32(con + 4);
        if (cnt < 16 && arr >= 0x08000000) for (let k = 0; k < cnt; k++) {
          const e = arr + 12 * k;
          connections.push({ dir: CONN[rd32(e)], offset: rd32(e + 4) | 0, to: [rd8(e + 8), rd8(e + 9)] });
        }
      }
      const warpAt = new Map();
      warps.forEach((wp, i) => warpAt.set(wp.x + ',' + wp.y, i));
      // what the map's own script does as you come in (type 3) and as it loads (type 1)
      const onEnter = [];
      for (let p = rd32(h + 8), k = 0; p >= 0x08000000 && k < 16 && rd8(p); k++, p += 5) if (rd8(p) === 3 || rd8(p) === 1) onEnter.push(word(p + 1));
      const m = { g, n, w, h: ht, tiles, beh, wild, objects, warps, coords, bgs, connections, warpAt, onEnter, doors: new Map(), attr: mt => (mt < 640 ? (prim ? prim[mt] : 0) : (sec ? sec[mt - 640] || 0 : 0)) & 0x1FF };
      for (const b of bgs) if (b.kind < 5 && b.data >= 0x08000000) for (let i = 0; i < 14; i++) if (rd8(b.data + i) === 0x2B) { const f = half(b.data + i + 1); if (f >= KEY_DOORS[0] && f <= KEY_DOORS[1]) m.doors.set(b.x + ',' + b.y, f); break; }
      maps.set(key, m);
      return m;
    }

    const half = a => rd8(a) | rd8(a + 1) << 8, word = a => (half(a) | half(a + 2) << 16) >>> 0;   // scripts aren't aligned
    /** (v160) What a map's own script changes before you see it: people put somewhere else, doors opened (setobjectxyperm,
     *  setmetatile), by the flags and variables as they are now. Only what those hang on is followed; it stops at the
     *  first command it doesn't know. { at: Map(id -> [x, y]), tiles: Map('x,y' -> [metatile, solid]) } */
    function entered(m) {
      const at = new Map(), tiles = new Map(), vars = new Map();
      const val = v => (v < 0x4000 ? v : vars.has(v) ? vars.get(v) : v < 0x4010 || v >= 0x8000 ? 0 : rrVar(v));
      for (const p0 of m.onEnter) {
        let p = p0, cmp = 0; const back = [];
        const test = c => (c === 0 ? cmp < 0 : c === 1 ? cmp === 0 : c === 2 ? cmp > 0 : c === 3 ? cmp <= 0 : c === 4 ? cmp >= 0 : cmp !== 0);
        for (let n = 0; n < 1500 && p >= 0x08000000 && p < 0x0A000000; n++) {
          const op = rd8(p);
          if (op === 2) break;
          if (op === 3) { if (!back.length) break; p = back.pop(); continue; }
          if (op === 4) { back.push(p + 5); p = word(p + 1); continue; }
          if (op === 5) { p = word(p + 1); continue; }
          if (op === 6) { p = test(rd8(p + 1)) ? word(p + 2) : p + 6; continue; }
          if (op === 7) { if (test(rd8(p + 1))) { back.push(p + 6); p = word(p + 2); } else p += 6; continue; }
          if (op === 0x16) vars.set(half(p + 1), half(p + 3));
          else if (op === 0x19 || op === 0x1A) vars.set(half(p + 1), val(half(p + 3)));
          else if (op === 0x21 || op === 0x22) cmp = Math.sign(val(half(p + 1)) - (op === 0x21 ? half(p + 3) : val(half(p + 3))));
          else if (op === 0x2B) cmp = flag(half(p + 1)) ? 0 : -1;
          else if (op === 0x60) cmp = flag(0x500 + val(half(p + 1))) ? 0 : -1;   // a trainer beaten: the barrier before Giovanni in the Rocket Hideout
          else if (op === 0x17) vars.set(half(p + 1), val(half(p + 1)) + half(p + 3) & 0xFFFF);
          else if (op === 0x63) at.set(half(p + 1), [val(half(p + 3)), val(half(p + 5))]);
          else if (op === 0xA2) tiles.set(val(half(p + 1)) + ',' + val(half(p + 3)), [half(p + 5), half(p + 7)]);
          const len = SCRIPT_LEN[op]; if (len == null) break;
          p += 1 + len;
        }
      }
      return { at, tiles };
    }

    // ---------------- where the player is, and what's around ----------------
    function flag(f) {
      const sb1 = rd32(A.SB1);
      if (f >= 0x900) return f < 0x1900 && !!(rd8(0x0203B174 + (f - 0x900 >> 3)) >> (f & 7) & 1);   // Radical Red's own
      if (!(sb1 >= 0x02000000)) return false;
      return !!(rd8(sb1 + 0xEE0 + (f >> 3)) >> (f & 7) & 1);
    }
    /** One of Radical Red's own variables (0x5000-0x51FF), or of the game's (0x4000-0x40FF). */
    const rrVar = v => rd16(v >= 0x5000 ? A.VARS + 2 * (v - 0x5000) : rd32(A.SB1) + A.VARS_SB1 + 2 * (v - 0x4000));
    /** The steps an ordinary Repel still has (0: none is working). */
    const repelSteps = () => rd16(rd32(A.SB1) + A.VARS_SB1 + 2 * (A.REPEL_STEPS - 0x4000));
    function playerObj() { return A.OBJ + A.OBJ_SIZE * (rd8(A.AVATAR + 4) & 15); }
    /** The player: map, tile (where it stands or is stepping to), height, facing, surfing, and whether it can move. */
    function me() {
      const sb1 = rd32(A.SB1), o = playerObj();
      return {
        g: s8(rd8(sb1 + 4)), n: s8(rd8(sb1 + 5)),
        x: s16(rd16(o + 0x10)) - 7, y: s16(rd16(o + 0x12)) - 7, px: s16(rd16(o + 0x14)) - 7, py: s16(rd16(o + 0x16)) - 7,
        z: rd8(o + 0xB) & 15, face: FACE[rd8(o + 0x18) & 15] || 'S', surf: !!(rd8(A.AVATAR) & 8), ride: !!(rd8(A.AVATAR) & 6),
        moving: !!(rd32(o) & 0x40) && !(rd32(o) & 0x80),
        free: rd32(A.CB2) === A.CB2_OVERWORLD && !rd8(A.LOCKED) && rd8(A.SCRIPT) === 2,
      };
    }
    /** The people on the map now (not the player): where they stand, the tile they just left, which way they face. */
    function people() {
      const out = [], po = playerObj();
      for (let i = 0; i < 16; i++) {
        const a = A.OBJ + A.OBJ_SIZE * i;
        if (a === po || !(rd32(a) & 1)) continue;
        out.push({ slot: i, id: rd8(a + 8), gfx: rd8(a + 5), move: rd8(a + 6), trainer: rd8(a + 7), g: rd8(a + 0xA), n: rd8(a + 9),
          x: s16(rd16(a + 0x10)) - 7, y: s16(rd16(a + 0x12)) - 7, px: s16(rd16(a + 0x14)) - 7, py: s16(rd16(a + 0x16)) - 7,
          z: rd8(a + 0xB) & 15, face: FACE[rd8(a + 0x18) & 15] || 'S', sight: rd8(a + 0x1D), hidden: !!(rd32(a) & 0x2000) });
      }
      return out;
    }
    /** That person of the map you're on (over a seam someone of the last map can still be in memory, with an id of theirs). */
    const who = (id, p) => people().find(q => q.id === id && q.g === (p.g & 255) && q.n === (p.n & 255));
    /** A boulder of the map you're on, in view or not: out of view, where the game keeps it (its copy of the map's people,
     *  which a push writes to); null once its flag hides it (down a hole). */
    function boulder(id, p) {
      const o = who(id, p); if (o) return o;
      for (let i = 0, a = rd32(A.SB1) + 0x8E0; i < 64; i++, a += 24) {
        if (rd8(a) !== id) continue;
        const f = rd16(a + 20); if (f && flag(f)) return null;
        const x = s16(rd16(a + 4)), y = s16(rd16(a + 6)); return { id, x, y, px: x, py: y, far: true };
      }
      return null;
    }
    /** The map as the game has it in memory now (setmetatile changes, the seams with the maps next to it). */
    function liveGrid() {
      const w = rd32(A.VMAP), h = rd32(A.VMAP + 4), p = rd32(A.VMAP + 8);
      const lay = rd32(A.HEADER);
      const prim = attrs(rd32(lay + 16), 640), sec = attrs(rd32(lay + 20), 384);
      const raw = mem.read(p, 2 * w * h), tiles = new Uint16Array(w * h), beh = new Uint16Array(w * h);
      for (let i = 0; i < w * h; i++) {
        const t = raw[2 * i] | raw[2 * i + 1] << 8, mt = t & 0x3FF;
        tiles[i] = t;
        beh[i] = (mt === UNDEF ? 0 : mt < 640 ? (prim ? prim[mt] : 0) : (sec ? sec[mt - 640] || 0 : 0)) & 0x1FF;
      }
      return { w, h, tiles, beh };
    }

    // ---------------- finding the way ----------------
    // A place is (map, x, y, height). The search goes tile by tile on this map (as the game has it in memory) and on
    // the maps beyond (as the ROM has them), through doors, stairs and seams, like the world walker.
    function trainerOf(m, id) {
      const t = m && m.objects.find(o => o.id === id);
      if (!t || !(t.script >= 0x08000000)) return null;
      return rd8(t.script) === 0x5C ? rd16(t.script + 2) : null;
    }
    /** (v167) The tiles the trainers of a map who haven't been beaten could see you on, from where they stand: 'x,y' → [{ id,
     *  look, turns }] (look: the way they'd be facing for it; turns: they look about, so it can be crossed while they look
     *  elsewhere). Those of the map you're on who are in view stand where the game has them; the others, and those of other
     *  maps, where the map puts them (v160). Until v167 the ones out of view on your own map were left out, and the way led
     *  right through them. */
    function sightTiles(m, live, at) {
      const out = new Map();
      for (const o of m.objects) {
        if (!o.trainer || !o.sight) continue;
        const q = live && live.find(l => l.id === o.id);
        if (!q && o.flag && flag(o.flag)) continue;
        const tid = trainerOf(m, o.id); if (tid != null && flag(0x500 + tid)) continue;
        const [ox, oy] = q ? [q.x, q.y] : at && at.get(o.id) || [o.x, o.y], looks = o.trainer === 3 ? 'NSWE' : LOOKS[o.move] || 'NSWE', turns = looks.length > 1 && o.trainer !== 3;
        for (const d of looks) for (let k = 1; k <= Math.min(o.sight, 8); k++) {
          const x = ox + DIRS[d][0] * k, y = oy + DIRS[d][1] * k;
          if (x < 0 || y < 0 || x >= m.w || y >= m.h || m.tiles[x + y * m.w] >> 10 & 3) break;
          const key = x + ',' + y; if (!out.has(key)) out.set(key, []); out.get(key).push({ id: o.id, look: d, turns });
        }
      }
      return out;
    }
    /** What a step into those tiles costs the search, in steps: a fight it could do without. Less for one it can slip past. */
    const sightCost = (e, opts) => (e ? opts.sight || (e.some(x => !x.turns) ? SIGHT : SLIP) : 0);
    /** (v167) Before a step into the sight of someone who looks about: wait outside it until they've just turned away (they
     *  keep to a side for at least half a second, a step takes a quarter). true: wait. Not for ever: after a while on it goes. */
    function slipping(gl, p, mk, x, y) {
      const m = mapOf(p.g, p.n), all = m && sightTiles(m, people().filter(q => q.g === (p.g & 255) && q.n === (p.n & 255)));
      const next = all && all.get(x + ',' + y); if (!next || next.some(e => !e.turns)) { gl.slip = null; return false; }
      const now = all.get(p.x + ',' + p.y) || [], ids = next.map(e => e.id);
      if (now.some(e => ids.includes(e.id))) { gl.calm = true; return false; }   // already in it: on, and out the other side
      const face = next.map(e => (who(e.id, p) || {}).face || '-').join(''), key = mk + ':' + x + ',' + y;
      if (!gl.slip || gl.slip.key !== key) gl.slip = { key, face, n: 0, go: 0 };
      const looked = next.some((e, i) => face[i] === e.look), turned = face !== gl.slip.face; gl.slip.face = face;
      gl.slip.n++; if (looked) gl.slip.go = 0; else if (turned) gl.slip.go = gl.slip.n + 16;   // long enough for the step to start
      gl.calm = true;
      return gl.slip.n <= SLIP_WAIT && (looked || !(gl.slip.n <= gl.slip.go));
    }
    /** Every way out of a tile: [direction, map, x, y, height, kind] (kind: step, jump, door, seam). */
    function exits(ctx, mk, x, y, z, surf) {
      const out = [];
      const m = ctx.map(mk);
      if (!m) return out;
      const here = ctx.tile(mk, x, y);
      const through = (d, map, k, tx, ty, arrow) => {   // a door, stairs or mat: you come out at the warp it names
        const wp = map.warps[map.warpAt.get(tx + ',' + ty)], lift = wp.to[0] === 127 && LIFTS[k];
        if (lift && (!lift.need || flag(lift.need))) {
          for (const [g, n, x1, y1] of lift.floors) { const t = ctx.tile(g * 256 + n, x1, y1); out.push([d, g * 256 + n, x1, y1, t && t.elev !== 0 && t.elev !== 15 ? t.elev : 3, 'door', false, { k, x: tx, y: ty, arrow }]); }
          return true;
        }
        const dk = wp.to[0] * 256 + wp.to[1], dm = ctx.map(dk);
        if (wp.to[0] === 127 || !dm || wp.toWarp >= dm.warps.length) return false;
        const dw = dm.warps[wp.toWarp], dt = ctx.tile(dk, dw.x, dw.y);
        out.push([d, dk, dw.x, dw.y, dt && dt.elev !== 0 && dt.elev !== 15 ? dt.elev : 3, 'door', false, { k, x: tx, y: ty, arrow }]);
        return true;
      };
      // a mat or side stairs: you stand on it, and pressing its way takes you through
      if (ARROW[here.beh] && m.warpAt.has(x + ',' + y)) through(ARROW[here.beh], m, mk, x, y, ARROW[here.beh]);
      for (const d of 'NSWE') {
        const [dx, dy] = DIRS[d];
        let nk = mk, nx = x + dx, ny = y + dy, kind = 'step';
        let nm = m;
        if (!ctx.inside(mk, nx, ny)) {
          // over the seam into the next map
          const c = m.connections.find(cn => cn.dir === d);
          if (!c) continue;
          const t = ctx.map(c.to[0] * 256 + c.to[1]);
          if (!t) continue;
          let tx, ty;
          if (d === 'S') { tx = nx - c.offset; ty = 0; } else if (d === 'N') { tx = nx - c.offset; ty = t.h - 1; } else if (d === 'W') { tx = t.w - 1; ty = ny - c.offset; } else { tx = 0; ty = ny - c.offset; }
          if (tx < 0 || ty < 0 || tx >= t.w || ty >= t.h) continue;
          nk = c.to[0] * 256 + c.to[1]; nx = tx; ny = ty; nm = t; kind = 'seam';
        }
        const nt = ctx.tile(nk, nx, ny);
        if (!nt || nt.mt === UNDEF) continue;
        if (WALL[d].has(here.beh) || WALL[OPP[d]].has(nt.beh)) continue;
        if (LEDGE[nt.beh] === d && !surf) {
          const jx = nx + dx, jy = ny + dy;
          if (!ctx.inside(nk, jx, jy) || ctx.blocked(nk, jx, jy)) continue;
          const jt = ctx.tile(nk, jx, jy);
          if (jt.col) continue;
          out.push([d, nk, jx, jy, jt.elev !== 0 && jt.elev !== 15 ? jt.elev : z, 'jump', false]);
          continue;
        }
        const warpHere = nm.warpAt.has(nx + ',' + ny) && WARP_BEH.has(nt.beh);
        if (ctx.blocked(nk, nx, ny)) continue;
        if (SPIN[nt.beh]) {   // it slides you: where it lets you go
          let sx = nx, sy = ny, sd = SPIN[nt.beh], n = 0;
          for (; n < 80; n++) {
            const ax = sx + DIRS[sd][0], ay = sy + DIRS[sd][1], at = ctx.inside(nk, ax, ay) ? ctx.tile(nk, ax, ay) : null;
            if (!at || at.col || ctx.blocked(nk, ax, ay)) break;
            sx = ax; sy = ay;
            if (at.beh === SPIN_STOP) break;
            if (SPIN[at.beh]) sd = SPIN[at.beh];
          }
          if (n < 80) out.push([d, nk, sx, sy, z, 'slide', false]);
          continue;
        }
        const door = nt.col && ctx.opens(nk, nx, ny);
        const water = SURFABLE.has(nt.beh) || nt.beh === WATERFALL;
        if (water) {
          if (!ctx.canSurf || nt.beh === WATERFALL || nt.col) continue;   // (a rock in the water)
          if (!surf && z !== 3) continue;   // (v163) the game lets you surf from the ground (height 3) only, not off a cliff
          out.push([d, nk, nx, ny, 1, kind, true]);
          continue;
        }
        if (nt.col && !warpHere && !door) continue;
        if (surf) { if (nt.elev !== 3) continue; }
        else if (z !== 0 && z !== 15 && nt.elev !== 0 && nt.elev !== 15 && nt.elev !== z) continue;
        const nz = nt.elev === 15 ? z : nt.elev;
        if (warpHere && !ARROW[nt.beh] && through(d, nm, nk, nx, ny, null)) continue;
        out.push([d, nk, nx, ny, nz, kind, false]);
      }
      return out;
    }
    /** What the search needs: tiles and who stands where, from memory for the map you're on and the ROM elsewhere. */
    function searchContext(opts) {
      const p = me(), mk = p.g * 256 + p.n, grid = liveGrid(), m = mapOf(p.g, p.n);
      const here = people().filter(q => q.g === (p.g & 255) && q.n === (p.n & 255)), occupied = new Set(), clear = new Set(), seen = new Map();
      const into = k => { let e = seen.get(k); if (!e) { const mm = mapOf(k >> 8, k & 255); try { e = entered(mm); } catch (x) { e = { at: new Map(), tiles: new Map() }; } seen.set(k, e); } return e; };
      const cuts = o => can(o.gfx, flag, mem);
      const far = new Map(), sees = (k, x, y) => { let e = far.get(k); if (!e) { const mm = mapOf(k >> 8, k & 255); e = opts.trainers === 'fight' || !mm ? new Map() : sightTiles(mm, k === mk ? here : null, into(k).at); far.set(k, e); } return e.get(x + ',' + y) || null; };
      // the Pokémon walking behind you isn't one of the map's own people, and it steps out of your way
      for (const q of here) { if (m && !m.objects.some(o => o.id === q.id)) continue; if (cuts(q)) { clear.add(q.x + ',' + q.y); continue; } occupied.add(q.x + ',' + q.y); if (q.px !== q.x || q.py !== q.y) occupied.add(q.px + ',' + q.py); }
      // (v160) those out of view aren't in memory: where the map puts them, or a way past a tree or a guard looks open until you get there
      if (m) { const at = into(mk).at; for (const o of m.objects) { if (here.some(q => q.id === o.id) || o.flag && flag(o.flag) || WANDERS.has(o.move)) continue; const [x, y] = at.get(o.id) || [o.x, o.y]; if (Math.abs(x - p.x) < 8 && Math.abs(y - p.y) < 6) continue; (cuts(o) ? clear : occupied).add(x + ',' + y); } }
      const ctx = {
        canSurf: !!opts.surf || flag(SURF[0]) && !!mem.has && mem.has(SURF[1]), sees, occupied, grid, home: mk,
        opens: ctxDoor,
        clear: (k, x, y) => (k === mk ? clear.has(x + ',' + y) : mapOf(k >> 8, k & 255).objects.some(o => o.x === x && o.y === y && cuts(o))),
        map: k => (k === mk ? { w: m.w, h: m.h, warps: m.warps, warpAt: m.warpAt, connections: m.connections, live: true } : mapOf(k >> 8, k & 255)),
        inside(k, x, y) {
          if (k === mk) return x + 7 >= 0 && y + 7 >= 0 && x + 7 < grid.w && y + 7 < grid.h && x >= -7 && y >= -7;
          const mm = mapOf(k >> 8, k & 255); return !!mm && x >= 0 && y >= 0 && x < mm.w && y < mm.h;
        },
        tile(k, x, y) {
          if (k === mk) {
            if (x < 0 || y < 0 || x >= m.w || y >= m.h) return null;   // the strips of the maps next door: crossed as seams
            const i = (x + 7) + (y + 7) * grid.w, t = grid.tiles[i];
            return { mt: t & 0x3FF, col: t >> 10 & 3, elev: t >> 12, beh: grid.beh[i] };
          }
          const mm = mapOf(k >> 8, k & 255);
          if (!mm || x < 0 || y < 0 || x >= mm.w || y >= mm.h) return null;
          const i = x + y * mm.w, t = mm.tiles[i], e = into(k).tiles.get(x + ',' + y);
          if (e) return { mt: e[0], col: e[1] ? 1 : 0, elev: t >> 12, beh: mm.attr(e[0]) };
          return { mt: t & 0x3FF, col: t >> 10 & 3, elev: t >> 12, beh: mm.beh[i] };
        },
        blocked(k, x, y) {
          for (const c of mapOf(k >> 8, k & 255).coords) if (c.x === x && c.y === y && STOPS[c.v] && c.value === STOPS[c.v][0] && (!STOPS[c.v][2] || STOPS[c.v][2].includes(k)) && rrVar(c.v) === c.value && (!STOPS[c.v][1].every(flag) || c.v === SAILED[0] && rrVar(SAILED[1]) === SAILED[2])) return true;
          if (k === mk) return occupied.has(x + ',' + y);
          const mm = mapOf(k >> 8, k & 255);
          const at = into(k).at;
          return !!mm && mm.objects.some(o => { const q = at.get(o.id); return (q ? q[0] : o.x) === x && (q ? q[1] : o.y) === y && !WANDERS.has(o.move) && !(o.flag && flag(o.flag)) && !cuts(o); });
        },
      };
      // the map you're on: its own size for "inside" (the seams are found through connections)
      const inside = ctx.inside;
      ctx.inside = (k, x, y) => (k === mk ? x >= 0 && y >= 0 && x < m.w && y < m.h : inside(k, x, y));
      return { ctx, p, mk };
    }
    /** The cheapest way from where the player is to any place `done` accepts (A*-less Dijkstra: maps are small).
     *  (v163) With opts.fly and the Poké Rider, flying is a step of its own from the first place outdoors (kind 'fly').
     *  Steps cost 1; a trainer's sight SIGHT, or SLIP if they look about (v167; 40 before), grass 2, a trigger tile 8. */
    function findWay(done, opts = {}) {
      const { ctx, p, mk } = searchContext(opts);
      const start = [mk, p.x, p.y, p.z, p.surf];
      const key = s => s[0] + ':' + s[1] + ':' + s[2] + ':' + s[3] + ':' + (s[4] ? 1 : 0);
      const dist = new Map([[key(start), 0]]), prev = new Map();
      // a small binary heap
      const heap = [[0, start]];
      const push = it => { heap.push(it); let i = heap.length - 1; while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r < heap.length && heap[r][0] < heap[s][0]) s = r; if (s === i) break; [heap[i], heap[s]] = [heap[s], heap[i]]; i = s; } } return top; };
      let found = null, expanded = 0, sky = !!opts.fly && !!mem.has && mem.has(RIDER);
      while (heap.length && expanded < (opts.budget || 250000)) {
        const [c, s] = pop();
        const k = key(s);
        if (c > dist.get(k)) continue;
        expanded++;
        if (opts.max && c > opts.max) break;
        if (done(s[0], s[1], s[2], s, c)) { found = s; break; }
        if (sky && outdoors(s[0]) && !s[4]) {   // the nearest place outdoors: from any other it costs the same, plus the walk
          sky = false;
          for (const f of FLY) {
            if (!flag(f[0])) continue;
            const dk = 3 * 256 + f[1], t = ctx.tile(dk, f[2], f[3]), ns = [dk, f[2], f[3], t && t.elev !== 0 && t.elev !== 15 ? t.elev : 3, false], nkey = key(ns), nc = c + (selected() ? FLY_BIKE : FLY_COST);
            if (!dist.has(nkey) || nc < dist.get(nkey)) { dist.set(nkey, nc); prev.set(nkey, [k, s, null, 'fly', f]); push([nc, ns]); }
          }
        }
        for (const e of exits(ctx, s[0], s[1], s[2], s[3], s[4])) {
          const [d, nk, nx, ny, nz, kind, surf, via] = e;
          if (SHUN.has(nk) && !SHUN.has(mk)) continue;
          if (opts.not && nk === opts.not[0] && nx === opts.not[1] && ny === opts.not[2]) continue;
          if (opts.calm && (kind === 'jump' || kind === 'slide' || (via && LIFTS[via.k]) || opts.stay && nk !== mk || fires(nk, nx, ny) || ctx.sees(nk, nx, ny))) continue;
          let cost = kind === 'jump' ? 2 : 1;
          if (opts.calm && opts.wild && !surf) { const wm = mapOf(nk >> 8, nk & 255); if (wm && wm.wild[nx + ny * wm.w]) cost += opts.wild; }
          if (ctx.clear(nk, nx, ny) || ctx.opens(nk, nx, ny)) cost += 8;
          if (nk === mk) {
            const t = ctx.tile(nk, nx, ny);
            if (t && GRASS.has(t.beh)) cost += opts.grass == null ? 2 : opts.grass;
            const mm = mapOf(nk >> 8, nk & 255);
            if (mm.coords.some(cv => cv.x === nx && cv.y === ny)) cost += 8;
          }
          cost += sightCost(ctx.sees(nk, nx, ny), opts);
          const ns = [nk, nx, ny, nz, surf];
          const nkey = key(ns), nc = c + cost;
          if (!dist.has(nkey) || nc < dist.get(nkey)) { dist.set(nkey, nc); prev.set(nkey, [k, s, d, kind, via]); push([nc, ns]); }
        }
      }
      if (!found) return null;
      // back to the start: the steps on this map until the first door or seam
      const steps = [];
      let k = key(found);
      while (prev.has(k)) { const [pk, ps, d, kind, via] = prev.get(k); steps.unshift({ d, kind, via, from: ps }); k = pk; }
      return { steps, end: found, cost: dist.get(key(found)) };
    }

    /** (v164) Whether stepping there starts something: a trigger whose variable is at its number now. */
    const fires = (k, x, y) => mapOf(k >> 8, k & 255).coords.some(c => c.x === x && c.y === y && c.v >= 0x4000 && c.script >= 0x08000000 && rrVar(c.v) === c.value);
    /** (v164) The item someone (or an item ball) would hand over if you talked to them now, by their script and the flags
     *  and variables as they are: null when it's nothing, already given, asks something first, costs something, or a
     *  battle comes with it. It follows the script the way the game would and stops at whatever it can't know. */
    function gives(p0) {
      const vars = new Map(), back = [], rom = a => a >= 0x08000000 && a < 0x0A000000;
      const val = v => (v < 0x4000 ? v : vars.has(v) ? vars.get(v) : v >= 0x8000 || v < 0x4010 ? null : v < 0x4100 || v >= 0x5000 && v < 0x5200 ? rrVar(v) : null);
      let p = p0, cmp = null, got = null;
      const test = c => (c === 0 ? cmp < 0 : c === 1 ? cmp === 0 : c === 2 ? cmp > 0 : c === 3 ? cmp <= 0 : c === 4 ? cmp >= 0 : cmp !== 0);
      for (let n = 0; n < 500 && rom(p); n++) {
        const op = rd8(p);
        if (op === 2) return got;
        if (op === 3) { if (!back.length) return got; p = back.pop(); continue; }
        if (op === 4) { back.push(p + 5); p = word(p + 1); continue; }
        if (op === 5) { p = word(p + 1); continue; }
        if (op === 6 || op === 7) { if (cmp == null) return got; const yes = test(rd8(p + 1)); if (yes && op === 7) back.push(p + 6); p = yes ? word(p + 2) : p + 6; continue; }
        if (op === 9) {
          const c = rd8(p + 1);
          if (c === 0 || c === 1) { got = got || vars.get(0x8000) || null; vars.set(0x800D, 1); } else if (c === 5) return got; else if (c > 6) return null;
          p += 2; continue;
        }
        if (op === 0x5C) { const L = BATTLE_LEN[rd8(p + 1)]; if (L == null || !flag(0x500 + half(p + 2))) return null; p += 2 + L; continue; }
        if (op === 0x44) { got = got || val(half(p + 1)); vars.set(0x800D, 1); p += 5; continue; }
        if (op === 0x46 || op === 0x47) { const it = val(half(p + 1)); vars.set(0x800D, op === 0x46 ? 1 : it && mem.has && mem.has(it) ? 1 : 0); p += 5; continue; }
        // a price, a trade, a Pokémon or an egg, a wild battle, somewhere else: not for this
        if (op === 0x45 || op === 0x79 || op === 0x7A || op === 0x91 || op >= 0xB3 && op <= 0xB7 || op >= 0x39 && op <= 0x41) return null;
        if (op === 0x23 || op === 0x25 || op === 0x24) vars.set(0x800D, null);
        else if (op === 0x26) vars.set(half(p + 1), null);
        else if (op === 0x16) vars.set(half(p + 1), half(p + 3));
        else if (op === 0x19 || op === 0x1A) vars.set(half(p + 1), val(half(p + 3)));
        else if (op === 0x17) { const v = val(half(p + 1)); vars.set(half(p + 1), v == null ? null : v + half(p + 3) & 0xFFFF); }
        else if (op === 0x21 || op === 0x22) { const a = val(half(p + 1)), b = op === 0x21 ? half(p + 3) : val(half(p + 3)); cmp = a == null || b == null ? null : Math.sign(a - b); }
        else if (op === 0x2B) cmp = flag(half(p + 1)) ? 0 : -1;
        else if (op === 0x60) cmp = flag(0x500 + (val(half(p + 1)) || 0)) ? 0 : -1;
        const len = op === 0x23 ? 4 : op === 0x24 ? 4 : GIVE_LEN[op];
        if (len == null) return got;
        p += 1 + len;
      }
      return got;
    }
    /** (v164) What there is to pick up on a map now: item balls and people with something for you, and hidden items; and the
     *  shops asked for. [{ key, g, n, id | x, y, item, at: [x, y], z, still }] */
    function lootOn(k, opts) {
      const g = k >> 8, n = k & 255, m = mapOf(g, n), out = []; if (!m) return out;
      const skip = opts.skip || [], at = entered(m).at;
      for (const o of m.objects) {
        const key = `${g}.${n}.${o.id}`; if (o.flag && flag(o.flag) || !(o.script >= 0x08000000) || skip.includes(key)) continue;
        const shop = (opts.shops || []).some(x => x[0] === g && x[1] === n && x[2] === o.id), item = shop ? 0 : gives(o.script);
        if (item || shop) out.push({ key, g, n, id: o.id, item, shop, at: at.get(o.id) || [o.x, o.y], z: o.elev, still: !WANDERS.has(o.move) });
      }
      for (const b of m.bgs) {   // hidden: the item, its flag (0x3E8 on) and how many are in the sign's data
        const key = `${g}.${n}.${b.x},${b.y}`; if (b.kind !== 7 || skip.includes(key) || flag(0x3E8 + (b.data >>> 16 & 0xFF))) continue;
        if (b.data & 0xFFFF && !(b.data >>> 31)) out.push({ key, g, n, x: b.x, y: b.y, item: b.data & 0xFFFF, at: [b.x, b.y], z: b.elev, still: true });
      }
      return out;
    }
    /** (v164) The nearest of those worth the way (REACH), by a calm way: out of trainers' sight, over no ledge, no trigger,
     *  no lift, round the grass while no Repel works (wild). With where to stand (`from`) and the cost; null: nothing near. */
    function loot(opts = {}) {
      const seen = new Map(); let hit = null;
      const o2 = Object.assign({ calm: true, sight: 1000, max: 150 }, opts);
      const spots = k => {
        let S = seen.get(k); if (S) return S;
        S = new Map(); seen.set(k, S);
        for (const t of lootOn(k, opts)) for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0], [0, 2], [0, -2], [2, 0], [-2, 0]]) {
          const x = t.at[0] + dx, y = t.at[1] + dy; if (!beside(t.g, t.n, x, y, t.at[0], t.at[1])) continue;
          const q = x + ',' + y; if (!S.has(q)) S.set(q, []); S.get(q).push(t);
        }
        return S;
      };
      const level = (a, b) => !a || !b || a === 15 || b === 15 || a === b;
      const w = findWay((k, x, y, s, c) => { hit = (spots(k).get(x + ',' + y) || []).find(t => c <= (t.shop ? 100 : REACH(t.item)) && !s[4] && level(s[3], t.z)) || null; return !!hit; }, o2);
      return w && hit ? { key: hit.key, g: hit.g, n: hit.n, id: hit.id, x: hit.x, y: hit.y, item: hit.item, shop: hit.shop || false, from: hit.still ? [w.end[1], w.end[2]] : null, cost: w.cost } : null;
    }

    /** (v160) How to push the boulder `id` of the map you're on to (tx, ty) (a floor switch, or a hole: Victory Road):
     *  the directions to walk, one a tile; the boulder goes along where you walk into it. Out of trainers' sight when
     *  there is such a way. null: none (leaving the map puts the boulders back). */
    function pushWay(id, tx, ty) {
      const { ctx, p, mk } = searchContext({ trainers: 'avoid' }), o = boulder(id, me()), m = mapOf(p.g, p.n);
      if (!o) return null;
      const w = m.w, N = w * m.h, open = new Uint8Array(N), lv = new Uint8Array(N), seen = new Uint8Array(N);
      for (let y = 0; y < m.h; y++) for (let x = 0; x < w; x++) {
        const i = x + y * w, t = ctx.tile(mk, x, y), me_ = x === p.x && y === p.y;
        if (!t || t.mt === UNDEF || t.col || SURFABLE.has(t.beh) || LEDGE[t.beh]) continue;
        if (!(x === o.x && y === o.y) && !me_ && ctx.occupied.has(x + ',' + y)) continue;
        open[i] = m.warpAt.has(x + ',' + y) && !me_ && !ARROW[t.beh] ? 2 : 1; lv[i] = t.elev;
        if (ctx.sees(mk, x, y)) seen[i] = 1;
      }
      const level = (a, b) => !lv[a] || !lv[b] || lv[a] === 15 || lv[b] === 15 || lv[a] === lv[b];
      const goal = tx + ty * w, step = { N: -w, S: w, W: -1, E: 1 };
      for (const shy of [true, false]) {
        const from = new Map(), s0 = (o.x + o.y * w) * N + p.x + p.y * w, line = [s0]; from.set(s0, null);
        for (let h = 0; h < line.length; h++) {
          const s = line[h], b = Math.floor(s / N), at = s % N;
          if (b === goal) { const out = []; for (let k = s; from.get(k); k = from.get(k)[0]) out.unshift(from.get(k)[1]); return out; }
          for (const d of 'NSWE') {
            const to = at + step[d]; if (open[to] !== 1 && to !== b || !level(at, to) || shy && seen[to] && !seen[at]) continue;
            let nb = b;
            if (to === b) { nb = b + step[d]; if (!open[nb] || open[nb] === 2 && nb !== goal || !level(b, nb)) continue; }
            const ns = nb * N + to; if (!from.has(ns)) { from.set(ns, [s, d]); line.push(ns); }
          }
          if (line.length > 600000) break;
        }
      }
      return null;
    }
    /** One frame of pushing: the next tile of that way, worked out again after every one. */
    function pushing(gl, p) {
      const o = boulder(gl.id, p);
      if (!o || (o.x === gl.x && o.y === gl.y)) { if (p.moving) return 0; end(true, 'pushed'); return 0; }
      if (p.moving || o.x !== o.px || o.y !== o.py) { gl.still = 0; return 0; }
      if (riding() && select(gl, p, true)) return held;   // (v168) boulders are pushed on foot
      const at = [p.x, p.y, o.x, o.y].join();
      if (at !== gl.at) {
        if (!gl.way || !gl.way.length || gl.next !== at) { gl.way = pushWay(gl.id, gl.x, gl.y); if (!gl.way) { end(false, 'noway'); return 0; } }
        gl.at = at; gl.still = 0; gl.d = gl.way.shift();
        if (gl.d == null) { end(false, 'blocked'); return 0; }
        const [dx, dy] = DIRS[gl.d], hit = p.x + dx === o.x && p.y + dy === o.y;
        gl.next = [p.x + dx, p.y + dy, o.x + (hit ? dx : 0), o.y + (hit ? dy : 0)].join();
      }
      if (++gl.still > 90) { gl.at = null; gl.way = null; if (++gl.tries > 6) { end(false, 'blocked'); return 0; } }
      held = DKEY[gl.d]; return held;
    }

    // ---------------- goals ----------------
    // goal kinds (from the page): { kind: 'go', g, n, x, y } stand on a tile; { kind: 'go', g, n } get onto that map; { kind: 'go', g, n, near: [x, y] } next to
    // a tile, facing it; { kind: 'talk', id } talk to a person here; { kind: 'look', x, y } press A at a tile next to you (south: from below it);
    // { kind: 'push', id, x, y } push that boulder there (Strength is on: talk to one first);
    // { kind: 'press', key }; { kind: 'wait', n }; { kind: 'hunt', g, n } walk to the nearest grass of that map and pace
    // there until something happens (a wild Pokémon: why 'script');
    // { kind: 'through', answers: [[pattern, row], ...], type: [words] } gets through what the game says until you can
    // move again (or a battle starts): A for each message; a menu's answer is the first pattern its question matches
    // (row: its line in the menu, 0 the top; a list of rows answers it that many times, one after the other; none fits: why 'ask', with the question and the menu's cursor); a naming
    // screen takes the next of `type` (none left: whatever it suggests); `pick` is who to enter, in order, when it asks you to
    // choose Pokémon (their places in the party menu).
    // (`one`: the place in the party of the one Pokémon to pick when a person asks for one.)
    // { kind: 'pace', g, n }: up and down on plain ground there until an ordinary Repel has worn off (v152); a hunt never
    // paces with a Repel working (why: 'repel').
    // { kind: 'skill', answers } opens the skills menu (L: Auto Run, Infinite Repel, PokéVial, Time Changer) and goes on as
    // 'through' (none came up: why 'nomenu'). Each ends with { ok, why } (why: 'arrived', 'blocked', 'noway',
    // 'script' when the game took over on the way, 'slow').
    let goal = null, held = 0, gap = 0, tap = 0, report = null;
    function end(ok, why, extra) { const g = goal; goal = null; held = 0; report = Object.assign({ id: g && (g.hid != null ? g.hid : g.id), ok, why, at: where(), frames: g ? g.frames : 0 }, extra || {}); }
    function where() { try { const p = me(); return { g: p.g, n: p.n, x: p.x, y: p.y, face: p.face }; } catch (e) { return null; } }
    function start(g) { goal = Object.assign({ frames: 0, still: 0, plan: null, idx: 0, tries: 0, last: null, phase: 'go' }, g); held = 0; gap = 0; tap = 0; }
    function take() { const r = report; report = null; return r; }

    /** Whether you can talk from (x, y) to (tx, ty): next to it, or across a counter (the Center's, a shop's). */
    function beside(g, n, x, y, tx, ty) {
      const dx = Math.abs(x - tx), dy = Math.abs(y - ty);
      if (dx + dy === 1) return true;
      if (!(dx === 2 && !dy) && !(dy === 2 && !dx)) return false;
      const m = mapOf(g, n);
      return !!m && m.beh[(x + tx) / 2 + (y + ty) / 2 * m.w] === COUNTER;
    }
    /** The ways from (x, y) that stay in the grass of map (g, n), on tiles you can stand on and with nothing that starts there. */
    function grassWays(g, n, x, y, bare, shy) {   // bare: on plain ground instead (behaviour 0); shy (v167): the tiles trainers see, left out
      const m = mapOf(g, n), ok = (a, b) => !(shy && shy.has(a + ',' + b)) && a >= 0 && b >= 0 && a < m.w && b < m.h && (bare ? m.beh[a + b * m.w] === 0 && !m.wild[a + b * m.w] : !!m.wild[a + b * m.w]) && !(m.tiles[a + b * m.w] >> 10 & 3) && !m.warpAt.has(a + ',' + b) && !m.coords.some(c => c.x === a && c.y === b);
      return m && ok(x, y) ? Object.keys(DIRS).filter(d => ok(x + DIRS[d][0], y + DIRS[d][1])) : [];
    }
    function targetOf(gl) {
      const mk = gl.g * 256 + gl.n;
      if (gl.off3) return (k, x, y) => k === mk && Math.abs(x - gl.off3[0]) + Math.abs(y - gl.off3[1]) >= 3;
      if (gl.kind === 'hunt' || gl.kind === 'pace') { const shy = gl.bold ? null : gl.shy || (gl.shy = sightTiles(mapOf(gl.g, gl.n), null, null)); return (k, x, y) => k === mk && grassWays(gl.g, gl.n, x, y, gl.kind === 'pace', shy).length > 0; }
      if (gl.near) {
        const [tx, ty] = gl.near;
        return (k, x, y) => k === mk && beside(gl.g, gl.n, x, y, tx, ty);
      }
      if (gl.maps) { const all = new Set(gl.maps.map(m => m[0] * 256 + m[1])); return k => all.has(k); }   // (v160) whichever of these is nearest
      if (gl.x == null) return k => k === mk;   // anywhere on that map
      return (k, x, y) => k === mk && x === gl.x && y === gl.y;
    }
    function replan(gl, p) {
      const done = targetOf(gl);
      let way = findWay(done, gl.opts || {});
      if (!way && !gl.bold && (gl.kind === 'hunt' || gl.kind === 'pace')) { gl.bold = true; way = findWay(targetOf(gl), gl.opts || {}); }   // (v167) none out of trainers' sight
      if (!way) return false;
      gl.plan = way.steps; gl.end = way.end; gl.idx = 0; gl.planAt = p.g * 256 + p.n;
      return true;
    }
    /** The keys to press this frame (0 = none), and the goal moves on. */
    function keys() {
      if (!goal) return 0;
      const gl = goal;
      gl.frames++;
      if (gl.frames > (gl.limit || 60 * 120)) { end(false, 'slow'); return 0; }
      if (tap > 0) { tap--; return held; }
      if (gap > 0) { gap--; return 0; }
      let p;
      try { p = me(); } catch (e) { end(false, 'read'); return 0; }
      if (gl.kind === 'press') { held = KEY[gl.key] || 0; tap = 3; gap = gl.gap || 10; gl.kind = 'pressed'; return held; }
      if (gl.kind === 'pressed') { end(true, 'pressed'); return 0; }
      if (gl.kind === 'wait') { if (gl.frames >= (gl.n || 60)) end(true, 'waited'); return 0; }
      if (gl.kind === 'skill') {
        if (!p.free) { gl.kind = 'through'; return 0; }
        if (++gl.tries > 4) { end(false, 'nomenu'); return 0; }
        return press('L', 45);
      }
      if (gl.kind === 'through') return through(gl, p);
      if (!p.free) {
        // the game has taken over: through a door that's expected (wait for the next map); anything else is the page's
        held = 0;
        if (gl.doorAt && gl.frames - gl.doorAt < 240) return 0;
        if (gl.pressedA) { end(true, 'talked'); return 0; }
        if (gl.started || ++gl.still > 30) { end(false, 'script'); }
        return 0;
      }
      gl.started = true;
      // between two maps where you are and the map can be out of step for a few frames: nothing pressed until they agree
      try { const k = gl.kind === 'push' ? pushing(gl, p) : gl.kind === 'talk' || gl.kind === 'look' ? facing(gl, p) : walking(gl, p); gl.off = 0; return k; }
      catch (e) { held = 0; if ((gl.off = (gl.off || 0) + 1) > 120) end(false, 'read', { err: String(e && e.message || e).slice(0, 120) }); return 0; }
    }
    /** (v172) An egg in the party: `pace` with `hatch` walks until there's none (20 to 40 steps; the game's own scene ends it). */
    const eggs = () => [0, 1, 2, 3, 4, 5].some(i => rd16(A.PARTY + 100 * i + 32) && rd8(A.PARTY + 100 * i + 19) & 4);
    const selected = () => rd16(rd32(A.SB1) + SELECTED) === BICYCLE, riding = () => !!(rd8(A.AVATAR) & 6);
    /** (v168) On to the Bicycle for a long stretch, and off it where it's in the way: before someone it slips past on foot
     *  (to fish and to push boulders too: walking, pushing). true while it stops for that or presses Select. */
    let offAt = '';
    function saddle(gl, p, mk, i) {
      const on = riding(); if (!on && (offAt === p.g + ':' + p.n + ':' + p.x + ',' + p.y || gl.foot || p.surf || !selected() || gl.kind === 'hunt' || gl.kind === 'pace')) return false;
      if (on && !gl.calm || !on && gl.rideAt === mk + ':' + i) return false;
      if (!on) {
        if (!rd8(A.HEADER + RIDEABLE)) return false;
        let n = i; const S = gl.plan, slow = sightTiles(mapOf(p.g, p.n), null, null);
        for (; n < S.length && n - i < RIDE_MIN; n++) { const s = S[n]; if (s.kind === 'door' || s.kind === 'fly' || s.kind === 'slide') break; if (s.from[0] === mk && (slow.get(s.from[1] + ',' + s.from[2]) || []).some(e => e.turns)) break; }
        if (n - i < RIDE_MIN) { gl.rideAt = mk + ':' + i; return false; }
      }
      return select(gl, p, on);
    }
    /** Select, once standing still. After three presses that did nothing it goes on foot. */
    function select(gl, p, on) {
      held = 0; if (p.moving) return true;
      if (gl.selOn !== on) { gl.selOn = on; gl.sel = 0; }
      if ((gl.sel || 0) >= 3 && !on) { gl.foot = true; return false; }
      if ((gl.sel || 0) >= 6) return false;
      // (v171) where it got off for something (a tree to cut, water, a door) it stays off until it has moved on, whatever
      // goal comes next: with a long road behind a tree it got on again before it cut it, and off, and on, for good
      offAt = on ? p.g + ':' + p.n + ':' + p.x + ',' + p.y : '';
      gl.sel = (gl.sel || 0) + 1; gl.still = 0; press('SELECT', 24); return true;
    }
    /** One frame of walking a goal: hold the key for the step that starts on the tile the player is on (or stepping
     *  to, so the next step's key is down as this one ends and the walk doesn't stop at corners); let go before the
     *  last tile so you don't walk past it. */
    const ctxDoor = (k, x, y) => { const f = mapOf(k >> 8, k & 255).doors.get(x + ',' + y); return !!f && flag(CARD_KEY) && !flag(f); };
    function walking(gl, p) {
      const mk = p.g * 256 + p.n, done = targetOf(gl);
      // (v152) never to and fro in the grass with a Repel working: nothing would come. The page turns it off first, or
      // walks it off ({ kind: 'pace' }: up and down out of the grass until the ordinary one's steps are used up)
      if (gl.kind === 'hunt' && mk === gl.g * 256 + gl.n && (flag(A.REPEL_ON) || repelSteps())) { if (p.moving) { held = 0; return 0; } end(false, 'repel', { steps: repelSteps() }); return 0; }
      if (gl.kind === 'pace' && (gl.hatch ? !eggs() : !repelSteps())) { if (p.moving) { held = 0; return 0; } end(true, 'off'); return 0; }
      if ((gl.kind === 'hunt' || gl.kind === 'pace') && done(mk, p.x, p.y)) {   // to and fro between two tiles of grass
        const at = p.x + ',' + p.y;
        if (at !== gl.paceAt || gl.still > 45) {
          const ways = grassWays(p.g, p.n, p.x, p.y, gl.kind === 'pace', gl.bold ? null : gl.shy), back = gl.pace && OPP[gl.pace];
          gl.pace = gl.still > 45 ? ways[(ways.indexOf(gl.pace) + 1) % ways.length] : ways.includes(back) ? back : ways[0];
          gl.paceAt = at; gl.still = 0;
        } else gl.still++;
        held = DKEY[gl.pace];
        return held;
      }
      if (done(mk, p.x, p.y)) {
        if (p.moving) { held = 0; return 0; }
        if (gl.near) {
          if (riding() && select(gl, p, true)) return held;   // (v168) off the bike to fish
          const d = dirTo(p, gl.near[0], gl.near[1]);
          if (p.face !== d) { held = DKEY[d]; tap = 1; gap = 6; return held; }
        }
        end(true, 'arrived'); return 0;
      }
      if (!gl.plan || gl.planAt !== mk) {
        if (gl.tries++ > 40) { end(false, 'blocked'); return 0; }
        if (!replan(gl, p)) { end(false, 'noway'); return 0; }
      }
      let d = null, step = null;
      const i = gl.plan.findIndex(s => s.from[0] === mk && s.from[1] === p.x && s.from[2] === p.y);
      if (rd8(A.AVATAR) & 0x40) { held = 0; return 0; }   // the floor is sliding you
      if (i >= 0) { step = gl.plan[i]; d = step.d; }
      else {
        if (p.moving) return held;
        else { gl.plan = null; held = 0; return 0; }
      }
      if (step.kind === 'fly') {   // (v163) the bag is the page's to open
        if (p.moving) { held = 0; return 0; }
        end(false, 'fly', { to: { g: 3, n: step.via[1], at: step.via[4], name: step.via[5] } }); return 0;
      }
      if (step.kind === 'slide' && p.moving && gl.last !== mk + ':' + p.x + ',' + p.y) { held = 0; return 0; }   // stand still first
      gl.calm = false;
      if (step.kind === 'step' && !(gl.opts && gl.opts.trainers === 'fight') && slipping(gl, p, mk, p.x + DIRS[d][0], p.y + DIRS[d][1])) { if (riding()) saddle(gl, p, mk, i); else held = 0; gl.still = 0; return held; }
      if (saddle(gl, p, mk, i)) return held;
      if (step.kind === 'door') gl.doorAt = gl.frames;
      if (step.kind === 'door' && LIFTS[mk]) {   // out of a lift: only to the floor it was sent to last
        const to = gl.plan[i + 1] ? gl.plan[i + 1].from : gl.end, w = rd32(A.SB1) + 0x14;
        if (to[0] !== s8(rd8(w)) * 256 + s8(rd8(w + 1)) || to[1] !== s16(rd16(w + 4)) || to[2] !== s16(rd16(w + 6))) {
          if (p.moving) { held = 0; return 0; }
          end(false, 'lift', { row: LIFTS[mk].floors.findIndex(f => f[0] * 256 + f[1] === to[0]), panel: LIFTS[mk].panel }); return 0;
        }
      }
      // the same tile for a while with a key down: someone stepped in the way; plan again
      const at = mk + ':' + p.x + ',' + p.y;
      if (at === gl.last) gl.still++; else { gl.still = 0; gl.last = at; }
      if (gl.still > 45) { gl.still = 0; gl.plan = null; held = 0; gap = 12; gl.tries++; return 0; }
      // (v160) a small tree on the way: face it and press A; the game asks, and the page answers yes
      if (gl.still > 4 && !p.moving) {
        const [dx, dy] = DIRS[d], o = people().find(q => q.x === p.x + dx && q.y === p.y + dy && can(q.gfx, flag, mem));
        const g = !p.surf && liveGrid(), wet = g && SURFABLE.has(g.beh[p.x + dx + 7 + (p.y + dy + 7) * g.w]);
        if ((o || wet || ctxDoor(mk, p.x + dx, p.y + dy)) && p.face === d) { if (riding() && select(gl, p, true)) return held; gl.still = 0; gl.plan = null; return press('A', 30); }
      }
      held = DKEY[d] | (gl.calm && flag(AUTO_RUN) || riding() ? KEY.B : 0);   // (v168) on the bike B is its fast gear, 4 frames a tile (6 without, 8 running); (v167) walking: someone who looks about turns round at once when a runner comes near
      return held;
    }
    // ---------------- what the game says ----------------
    const tasks = () => { const out = new Set(); for (let i = 0; i < 16; i++) if (rd8(A.TASKS + 40 * i + 4)) out.add(rd32(A.TASKS + 40 * i)); return out; };
    const press = (k, wait, down) => { held = KEY[k]; tap = (down || 3) - 1; gap = wait; return held; };
    /** An open list you scroll: the line its cursor is on (rows scrolled past + the row on screen) and how many it has. */
    function listTask() {
      for (let i = 0; i < 16; i++) {
        const t = A.TASKS + 40 * i;
        if (rd8(t + 4) && rd32(t) === A.T_LISTMENU) return { at: rd16(t + 8 + 24) + rd16(t + 8 + 26), n: rd16(t + 8 + 12) };
      }
      return null;
    }
    /** The message the game shows (gStringVar4), as plain text. */
    function said() {
      const b = mem.read(A.TEXT, 600); let out = '';
      for (let i = 0; i < b.length && b[i] !== 0xFF; i++) {
        const c = b[i];
        if (c === 0xFC) { i += 1 + (CTRL_ARGS[b[i + 1]] || 0); continue; }
        if (c === 0xFD) { i++; continue; }
        out += c === 0xFE || c === 0xFA || c === 0xFB ? ' ' : CHARS[c] || '';
      }
      return out.replace(/\s+/g, ' ').trim();
    }
    function through(gl, p) {
      const cb2 = rd32(A.CB2), T = tasks();
      if (cb2 === A.CB2_BATTLE) { end(true, 'battle'); return 0; }
      if (T.has(A.T_NAMING)) return naming(gl);
      if (cb2 === A.CB2_PARTY && gl.one != null) return pickOne(gl);
      // (v157) the party menu with something said in it (a move to learn, left half way when the page was closed): through it too
      if (cb2 === A.CB2_PARTY && gl.pick && !(T.has(A.T_PICK) || T.has(A.T_PICKED) || (gl.pk && gl.pk.menu) || flag(A.LOOKING))) gl.odd = (gl.odd || 0) + 1; else gl.odd = 0;
      // your own Pokémon menu (the kind a Rare Candy or Start opens, gPartyMenu.menuType 0), nobody to choose: out of it
      if (cb2 === A.CB2_PARTY && gl.pick && T.has(A.T_PICK) && !(rd8(A.PARTY_SLOT - 1) & 15)) { gl.own = (gl.own || 0) + 1; if (gl.own > 30) { gl.bail = true; return press('B', 40); } return 0; }
      if (cb2 === A.CB2_PARTY && gl.pick && gl.odd < 180) return picking(gl, T);
      if (cb2 === A.CB2_BAG) { gl.bail = true; return press('B', 30); }   // and out of the bag behind it, and the Start menu
      gl.nm = null; if (cb2 !== A.CB2_PARTY) gl.pk = null;
      if (T.has(A.T_CHOICE) || T.has(A.T_YESNO) || T.has(A.T_LIST)) {
        gl.open = 0;
        let at = rd8(A.MENU + 2);
        if (T.has(A.T_LIST)) { const l = listTask(); if (!l) return 0; at = l.at; }
        if (!gl.menu) { gl.menu = { n: 0 }; }
        if (++gl.menu.n < 12) return 0;   // the menu is drawn, and the last press let go
        const q = said();
        // (v157) the question and the cursor have to hold still before a press: both can still be the last menu's for a moment
        if (q !== gl.menu.q || at !== gl.menu.at) { gl.menu.q = q; gl.menu.at = at; gl.menu.same = 0; return 0; }
        if (++gl.menu.same < 6) return 0;
        const a0 = (gl.answers || []).find(([re, row]) => new RegExp(re, 'i').test(q) && !(Array.isArray(row) && !row.length)), a = a0 && [a0[0], Array.isArray(a0[1]) ? a0[1][0] : a0[1]];
        if (!a) { end(false, 'ask', { q, cur: at, yesno: T.has(A.T_YESNO) }); return 0; }
        if (gl.menu.moves > 24) { end(false, 'menu', { q }); return 0; }
        if (at !== a[1]) { gl.menu.moves = (gl.menu.moves || 0) + 1; return press(at < a[1] ? 'DOWN' : 'UP', 8); }
        gl.menu = null; (gl.said = gl.said || []).push([q, a[1]]); if (Array.isArray(a0[1])) a0[1].shift();
        return press('A', 20);
      }
      gl.menu = null;
      if (p.free) { if (++gl.open >= 24) end(true, 'free', { said: gl.said || [] }); return 0; }
      gl.open = 0;
      return press(gl.bail ? 'B' : 'A', 9);
    }
    /** (v152) One Pokémon asked for ("Which Pokémon?": the Nature Change): the cursor to its place in the party, then A. */
    function pickOne(gl) {
      const P = gl.po || (gl.po = { n: 0, moves: 0 });
      if (P.done || ++P.n < 40) return 0;   // it fades in, or out again
      const at = rd8(A.PARTY_SLOT), want = gl.one;
      if (at !== want) {
        if (++P.moves > 40) { end(false, 'menu', { q: 'Choose a Pokémon' }); return 0; }
        return press(at > 5 || (at >> 1) > (want >> 1) ? 'UP' : (at >> 1) < (want >> 1) ? 'DOWN' : at < want ? 'RIGHT' : 'LEFT', 12);
      }
      P.done = true;
      return press('A', 40);
    }
    /** Choosing Pokémon for a battle: the cursor to each, A and Enter (the small menu's first line), then OK. */
    function picking(gl, T) {
      const P = gl.pk || (gl.pk = { i: 0, n: 0, moves: 0, back: 0 });
      // (v157) a trial's "View Your Team": the same screen, but nobody can be entered ("Not Able"), so out of it again
      // (B, then yes to leaving; the next B in case a small menu was open)
      if (flag(A.LOOKING)) {
        if (++P.n < 60) return 0;
        if (++P.back > 12) { end(false, 'menu', { q: 'View Your Team' }); return 0; }
        return press(P.back % 3 === 2 ? 'A' : 'B', 50);
      }
      if (P.menu) { P.menu = false; P.i++; return press('A', 40); }   // the small menu has a task of its own
      if (!(T.has(A.T_PICK) || T.has(A.T_PICKED)) || ++P.n < 30) return 0;   // it fades in (after the first choice the list has another task)
      const at = rd8(A.PARTY_SLOT), want = P.i < gl.pick.length ? gl.pick[P.i] : 6;
      if (at !== want) {
        if (++P.moves > 40) { end(false, 'menu', { q: 'Choose Pokémon' }); return 0; }
        return press(at > 5 || want < 6 && (at >> 1) > (want >> 1) ? 'UP' : want > 5 || (at >> 1) < (want >> 1) ? 'DOWN' : at < want ? 'RIGHT' : 'LEFT', 12);
      }
      if (want < 6) P.menu = true; else gl.pk = null;
      return press('A', 40);
    }
    /** A word on the naming screen: the page of keys it's on, the cursor to the letter, A; then Start and A. */
    function naming(gl) {
      const n = rd32(A.NAMING), N = gl.nm || (gl.nm = { word: (gl.type && gl.type.length ? gl.type.shift() : null), n: 0, moves: 0 });
      if (++N.n < 40) return 0;   // it fades in
      if (N.word == null || N.done) { if (++N.moves > 60) { end(false, 'typing'); return 0; } N.done = true; return N.moves & 1 ? press('START', 14) : press('A', 30); }
      const typed = mem.read(n + 0x1800, 16), want = [...N.word];
      let i = 0; while (i < want.length && CHARS[typed[i]] === want[i]) i++;
      if (i === want.length && typed[i] === 0xFF) { N.done = true; N.moves = 0; return 0; }
      if (++N.moves > 40 * want.length) { end(false, 'typing', { word: N.word }); return 0; }
      if (typed[i] !== 0xFF) return press('B', 10);   // a wrong letter
      const c = want[i], pg = PAGES.findIndex(k => k.some(row => row.includes(c)));
      if (pg < 0) { end(false, 'typing', { word: N.word }); return 0; }
      if (rd8(n + 0x1E10) !== 2) return 0;   // the keys are being changed over
      const now = PAGE_AT[rd8(n + 0x1E22)];
      if (now !== pg) return press('SELECT', 30);
      const y = PAGES[pg].findIndex(row => row.includes(c)), x = PAGES[pg][y].indexOf(c), spr = 0x0202063C + 0x44 * rd8(n + 0x1E23), cx = rd16(spr + 0x2E), cy = rd16(spr + 0x30);
      if (cy !== y) return press(cy < y ? 'DOWN' : 'UP', 7);
      if (cx !== x) return press(cx < x ? 'RIGHT' : 'LEFT', 7);
      return press('A', 12);
    }
    function dirTo(p, x, y) { return x > p.x ? 'E' : x < p.x ? 'W' : y > p.y ? 'S' : 'N'; }
    /** Talk to a person or look at a tile: get next to it, face it, press A once; then the game's script runs. */
    function facing(gl, p) {
      let tx = gl.x, ty = gl.y;
      if (gl.g == null) { gl.g = p.g; gl.n = p.n; }   // the map you asked for it on: the way there can lead through another one
      const here = p.g === gl.g && p.n === gl.n;
      if (gl.kind === 'talk' && !here) {
        const at = mapOf(gl.g, gl.n).objects.find(o => o.id === gl.id);
        if (!at || at.flag && flag(at.flag)) { end(false, 'nobody'); return 0; }
        tx = at.x; ty = at.y;
      } else if (gl.kind === 'talk') {
        // someone out of view isn't in memory: where the map puts them, until they come into view
        const at = mapOf(p.g, p.n).objects.find(o => o.id === gl.id);
        const them = who(gl.id, p) || (at && Math.abs(at.x - p.x) + Math.abs(at.y - p.y) > 5 && !(at.flag && flag(at.flag)) ? at : null);
        if (!them) { end(false, 'nobody'); return 0; }
        tx = them.x; ty = them.y;
      }
      // (v164) something hidden: your own Pokémon walks a step behind you, and standing on the spot it would be spoken to
      // instead. So the way there never leads over the spot, and with either of you on it, first a few steps away
      if (gl.hidden && !(gl.opts && gl.opts.not)) gl.opts = Object.assign({}, gl.opts, { not: [gl.g * 256 + gl.n, tx, ty] });
      if (gl.hidden && here) {
        const m = mapOf(p.g, p.n), d3 = Math.abs(p.x - tx) + Math.abs(p.y - ty);
        // (v168) off the bike in good time: on it a turn is a step, and here that's onto the spot (and your Pokémon is back beside you)
        if (d3 <= 6 && riding() && select(gl, p, true)) { gl.foot = true; if (gl.sub) gl.sub.foot = true; return held; }
        if (d3 >= 3) gl.back = null;
        else if (!d3 || people().some(q => q.x === tx && q.y === ty && !m.objects.some(o => o.id === q.id))) gl.back = gl.back || { kind: 'go', g: gl.g, n: gl.n, off3: [tx, ty], plan: null, tries: 0, still: 0, opts: Object.assign({}, gl.opts, { not: null }) };
        if (gl.back) {
          gl.back.frames = gl.frames; const k = walking(gl.back, p);
          if (!goal) { goal = gl; if (report && !report.ok) { const r = report; report = null; end(false, r.why); } else report = null; }
          return k;
        }
      }
      const spot = gl.from || (gl.south ? [tx, ty + 1] : null);   // a sign you read from below; (v164) `from`: the tile to do it from
      if (!here || (spot ? p.x !== spot[0] || p.y !== spot[1] : !beside(p.g, p.n, p.x, p.y, tx, ty))) {
        // walk next to it first
        if (!gl.sub || gl.sub.tx !== tx || gl.sub.ty !== ty) gl.sub = { tx, ty, kind: 'go', g: gl.g, n: gl.n, near: spot ? null : [tx, ty], x: spot && spot[0], y: spot && spot[1], plan: null, idx: 0, tries: 0, still: 0, foot: gl.foot, opts: gl.opts };
        if (gl.sub.tries > 40) { end(false, 'blocked'); return 0; }
        gl.sub.frames = gl.frames;
        const k = walking(gl.sub, p); if (gl.sub.doorAt) gl.doorAt = gl.sub.doorAt;   // (v164) a door on the way is waited for, as on any walk
        if (!goal) { goal = gl; if (report && !report.ok) { const r = report; report = null; end(false, r.why, r.panel ? { row: r.row, panel: r.panel } : r.to ? { to: r.to } : null); } else report = null; }
        return k;
      }
      const d = dirTo(p, tx, ty);
      if (p.moving) return 0;
      if (p.face !== d) {
        if (riding() && select(gl, p, true)) return held;   // (v168)
        if (gl.hidden && (gl.stood = (gl.stood || 0) + 1) < 16) return 0;   // (v164) straight off a step a turn is another step, and here that's onto the spot: stand first
        gl.stood = 0; held = DKEY[d]; tap = 2; gap = 8; return held;
      }
      if (gl.pressedA) { end(true, 'talked'); return 0; }
      gl.pressedA = true; held = KEY.A; tap = 3; gap = 4;
      return held;
    }

    return { start, keys, take, me, entered, pushWay, repelSteps, people, mapOf, findWay, liveGrid, flag, rrVar, loot, lootOn, gives, busy: () => !!goal, stop: why => { if (goal) end(false, why || 'stopped'); } };
  }

  root.createHands = createHands;
  if (typeof module === 'object' && module.exports) module.exports = createHands;
})(typeof self !== 'undefined' ? self : this);
