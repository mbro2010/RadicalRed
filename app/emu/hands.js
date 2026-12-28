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
    CB2_PARTY: 0x0811EBA1, CB2_BAG: 0x08107EE1, T_PICK: 0x0811FB29, T_PICKED: 0x090B6231, PARTY_SLOT: 0x0203B0A9, VARS: 0x0203B374,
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
      const m = { g, n, w, h: ht, tiles, beh, wild, objects, warps, coords, bgs, connections, warpAt };
      maps.set(key, m);
      return m;
    }

    // ---------------- where the player is, and what's around ----------------
    function flag(f) {
      const sb1 = rd32(A.SB1);
      if (f >= 0x900) return f < 0x1900 && !!(rd8(0x0203B174 + (f - 0x900 >> 3)) >> (f & 7) & 1);   // Radical Red's own
      if (!(sb1 >= 0x02000000)) return false;
      return !!(rd8(sb1 + 0xEE0 + (f >> 3)) >> (f & 7) & 1);
    }
    /** One of Radical Red's own variables (0x5000-0x51FF). */
    const rrVar = v => rd16(A.VARS + 2 * (v - 0x5000));
    /** The steps an ordinary Repel still has (0: none is working). */
    const repelSteps = () => rd16(rd32(A.SB1) + A.VARS_SB1 + 2 * (A.REPEL_STEPS - 0x4000));
    function playerObj() { return A.OBJ + A.OBJ_SIZE * (rd8(A.AVATAR + 4) & 15); }
    /** The player: map, tile (where it stands or is stepping to), height, facing, surfing, and whether it can move. */
    function me() {
      const sb1 = rd32(A.SB1), o = playerObj();
      return {
        g: s8(rd8(sb1 + 4)), n: s8(rd8(sb1 + 5)),
        x: s16(rd16(o + 0x10)) - 7, y: s16(rd16(o + 0x12)) - 7, px: s16(rd16(o + 0x14)) - 7, py: s16(rd16(o + 0x16)) - 7,
        z: rd8(o + 0xB) & 15, face: FACE[rd8(o + 0x18) & 15] || 'S', surf: !!(rd8(A.AVATAR) & 8),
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
    /** Tiles the undefeated trainers here can see: stepping on one starts their battle. */
    function sightTiles(m, here, grid, avoid) {
      const out = new Map();
      for (const p of people()) {
        if (!p.trainer || !p.sight) continue;
        const tid = trainerOf(m, p.id);
        if (tid != null && flag(0x500 + tid)) continue;
        const [dx, dy] = DIRS[p.face];
        for (let k = 1; k <= Math.min(p.sight, 8); k++) {
          const x = p.x + dx * k, y = p.y + dy * k, vi = (x + 7) + (y + 7) * grid.w;
          if (x + 7 < 0 || y + 7 < 0 || x + 7 >= grid.w || y + 7 >= grid.h || (grid.tiles[vi] >> 10 & 3)) break;
          out.set(x + ',' + y, { id: p.id, tid });
        }
      }
      return out;
    }
    /** Every way out of a tile: [direction, map, x, y, height, kind] (kind: step, jump, door, seam). */
    function exits(ctx, mk, x, y, z, surf) {
      const out = [];
      const m = ctx.map(mk);
      if (!m) return out;
      const here = ctx.tile(mk, x, y);
      const through = (d, map, k, tx, ty, arrow) => {   // a door, stairs or mat: you come out at the warp it names
        const wp = map.warps[map.warpAt.get(tx + ',' + ty)], dk = wp.to[0] * 256 + wp.to[1], dm = ctx.map(dk);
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
        const water = SURFABLE.has(nt.beh) || nt.beh === WATERFALL;
        if (water) {
          if (!ctx.canSurf || nt.beh === WATERFALL) continue;
          out.push([d, nk, nx, ny, 1, kind, true]);
          continue;
        }
        if (nt.col && !warpHere) continue;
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
      const here = people(), occupied = new Set();
      // the Pokémon walking behind you isn't one of the map's own people, and it steps out of your way
      for (const q of here) { if (m && !m.objects.some(o => o.id === q.id)) continue; occupied.add(q.x + ',' + q.y); if (q.px !== q.x || q.py !== q.y) occupied.add(q.px + ',' + q.py); }
      const sights = opts.trainers === 'fight' ? new Map() : sightTiles(m, p, grid, opts);
      const ctx = {
        canSurf: !!opts.surf, sights, occupied, grid, home: mk,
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
          const i = x + y * mm.w, t = mm.tiles[i];
          return { mt: t & 0x3FF, col: t >> 10 & 3, elev: t >> 12, beh: mm.beh[i] };
        },
        blocked(k, x, y) {
          if (k === mk) return occupied.has(x + ',' + y);
          const mm = mapOf(k >> 8, k & 255);
          return !!mm && mm.objects.some(o => o.x === x && o.y === y && !WANDERS.has(o.move) && !(o.flag && o.flag < 0x900 && flag(o.flag)));
        },
      };
      // the map you're on: its own size for "inside" (the seams are found through connections)
      const inside = ctx.inside;
      ctx.inside = (k, x, y) => (k === mk ? x >= 0 && y >= 0 && x < m.w && y < m.h : inside(k, x, y));
      return { ctx, p, mk };
    }
    /** The cheapest way from where the player is to any place `done` accepts (A*-less Dijkstra: maps are small).
     *  Steps cost 1; a trainer's sight costs 40 (avoid unneeded fights), grass 2 (wild Pokémon; at 8 it went round a few tiles of the forest into a trainer's sight), a trigger tile 8. */
    function findWay(done, opts = {}) {
      const { ctx, p, mk } = searchContext(opts);
      const start = [mk, p.x, p.y, p.z, p.surf];
      const key = s => s[0] + ':' + s[1] + ':' + s[2] + ':' + s[3] + ':' + (s[4] ? 1 : 0);
      const dist = new Map([[key(start), 0]]), prev = new Map();
      // a small binary heap
      const heap = [[0, start]];
      const push = it => { heap.push(it); let i = heap.length - 1; while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r < heap.length && heap[r][0] < heap[s][0]) s = r; if (s === i) break; [heap[i], heap[s]] = [heap[s], heap[i]]; i = s; } } return top; };
      let found = null, expanded = 0;
      while (heap.length && expanded < (opts.budget || 60000)) {
        const [c, s] = pop();
        const k = key(s);
        if (c > dist.get(k)) continue;
        expanded++;
        if (done(s[0], s[1], s[2], s)) { found = s; break; }
        for (const e of exits(ctx, s[0], s[1], s[2], s[3], s[4])) {
          const [d, nk, nx, ny, nz, kind, surf, via] = e;
          let cost = kind === 'jump' ? 2 : 1;
          if (nk === mk) {
            if (ctx.sights.has(nx + ',' + ny)) cost += 40;
            const t = ctx.tile(nk, nx, ny);
            if (t && GRASS.has(t.beh)) cost += opts.grass == null ? 2 : opts.grass;
            const mm = mapOf(nk >> 8, nk & 255);
            if (mm.coords.some(cv => cv.x === nx && cv.y === ny)) cost += 8;
          }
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

    // ---------------- goals ----------------
    // goal kinds (from the page): { kind: 'go', g, n, x, y } stand on a tile; { kind: 'go', g, n } get onto that map; { kind: 'go', g, n, near: [x, y] } next to
    // a tile, facing it; { kind: 'talk', id } talk to a person here; { kind: 'look', x, y } press A at a tile next to you;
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
    function end(ok, why, extra) { const g = goal; goal = null; held = 0; report = Object.assign({ id: g && (g.hid != null ? g.hid : g.id), ok, why, at: where() }, extra || {}); }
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
    function grassWays(g, n, x, y, bare) {   // bare: on plain ground instead (behaviour 0)
      const m = mapOf(g, n), ok = (a, b) => a >= 0 && b >= 0 && a < m.w && b < m.h && (bare ? m.beh[a + b * m.w] === 0 && !m.wild[a + b * m.w] : !!m.wild[a + b * m.w]) && !(m.tiles[a + b * m.w] >> 10 & 3) && !m.warpAt.has(a + ',' + b) && !m.coords.some(c => c.x === a && c.y === b);
      return m && ok(x, y) ? Object.keys(DIRS).filter(d => ok(x + DIRS[d][0], y + DIRS[d][1])) : [];
    }
    function targetOf(gl) {
      const mk = gl.g * 256 + gl.n;
      if (gl.kind === 'hunt' || gl.kind === 'pace') return (k, x, y) => k === mk && grassWays(gl.g, gl.n, x, y, gl.kind === 'pace').length > 0;
      if (gl.near) {
        const [tx, ty] = gl.near;
        return (k, x, y) => k === mk && beside(gl.g, gl.n, x, y, tx, ty);
      }
      if (gl.x == null) return k => k === mk;   // anywhere on that map
      return (k, x, y) => k === mk && x === gl.x && y === gl.y;
    }
    function replan(gl, p) {
      const done = targetOf(gl);
      const way = findWay(done, gl.opts || {});
      if (!way) return false;
      gl.plan = way.steps; gl.idx = 0; gl.planAt = p.g * 256 + p.n;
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
      try { const k = gl.kind === 'talk' || gl.kind === 'look' ? facing(gl, p) : walking(gl, p); gl.off = 0; return k; }
      catch (e) { held = 0; if ((gl.off = (gl.off || 0) + 1) > 120) end(false, 'read', { err: String(e && e.message || e).slice(0, 120) }); return 0; }
    }
    /** One frame of walking a goal: hold the key for the step that starts on the tile the player is on (or stepping
     *  to, so the next step's key is down as this one ends and the walk doesn't stop at corners); let go before the
     *  last tile so you don't walk past it. */
    function walking(gl, p) {
      const mk = p.g * 256 + p.n, done = targetOf(gl);
      // (v152) never to and fro in the grass with a Repel working: nothing would come. The page turns it off first, or
      // walks it off ({ kind: 'pace' }: up and down out of the grass until the ordinary one's steps are used up)
      if (gl.kind === 'hunt' && mk === gl.g * 256 + gl.n && (flag(A.REPEL_ON) || repelSteps())) { if (p.moving) { held = 0; return 0; } end(false, 'repel', { steps: repelSteps() }); return 0; }
      if (gl.kind === 'pace' && !repelSteps()) { if (p.moving) { held = 0; return 0; } end(true, 'off'); return 0; }
      if ((gl.kind === 'hunt' || gl.kind === 'pace') && done(mk, p.x, p.y)) {   // to and fro between two tiles of grass
        const at = p.x + ',' + p.y;
        if (at !== gl.paceAt || gl.still > 45) {
          const ways = grassWays(p.g, p.n, p.x, p.y, gl.kind === 'pace'), back = gl.pace && OPP[gl.pace];
          gl.pace = gl.still > 45 ? ways[(ways.indexOf(gl.pace) + 1) % ways.length] : ways.includes(back) ? back : ways[0];
          gl.paceAt = at; gl.still = 0;
        } else gl.still++;
        held = DKEY[gl.pace];
        return held;
      }
      if (done(mk, p.x, p.y)) {
        if (p.moving) { held = 0; return 0; }
        if (gl.near) {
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
      if (i >= 0) { step = gl.plan[i]; d = step.d; }
      else {
        if (p.moving) return held;
        else { gl.plan = null; held = 0; return 0; }
      }
      if (step.kind === 'door') gl.doorAt = gl.frames;
      // the same tile for a while with a key down: someone stepped in the way; plan again
      const at = mk + ':' + p.x + ',' + p.y;
      if (at === gl.last) gl.still++; else { gl.still = 0; gl.last = at; }
      if (gl.still > 45) { gl.still = 0; gl.plan = null; held = 0; gap = 12; gl.tries++; return 0; }
      held = DKEY[d];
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
      if (gl.kind === 'talk') {
        // someone out of view isn't in memory: where the map puts them, until they come into view
        const at = mapOf(p.g, p.n).objects.find(o => o.id === gl.id);
        const who = people().find(q => q.id === gl.id) || (at && Math.abs(at.x - p.x) + Math.abs(at.y - p.y) > 5 && !(at.flag && flag(at.flag)) ? at : null);
        if (!who) { end(false, 'nobody'); return 0; }
        tx = who.x; ty = who.y;
      }
      if (!beside(p.g, p.n, p.x, p.y, tx, ty)) {
        // walk next to it first
        if (!gl.sub || gl.sub.tx !== tx || gl.sub.ty !== ty) gl.sub = { tx, ty, kind: 'go', g: p.g, n: p.n, near: [tx, ty], plan: null, idx: 0, tries: 0, still: 0, opts: gl.opts };
        if (gl.sub.tries > 40) { end(false, 'blocked'); return 0; }
        const k = walking(gl.sub, p);
        if (!goal) { goal = gl; if (report && !report.ok) { const r = report; report = null; end(false, r.why); } else report = null; }
        return k;
      }
      const d = dirTo(p, tx, ty);
      if (p.moving) return 0;
      if (p.face !== d) { held = DKEY[d]; tap = 2; gap = 8; return held; }
      if (gl.pressedA) { end(true, 'talked'); return 0; }
      gl.pressedA = true; held = KEY.A; tap = 3; gap = 4;
      return held;
    }

    return { start, keys, take, me, repelSteps, people, mapOf, findWay, liveGrid, flag, rrVar, busy: () => !!goal, stop: why => { if (goal) end(false, why || 'stopped'); } };
  }

  root.createHands = createHands;
  if (typeof module === 'object' && module.exports) module.exports = createHands;
})(typeof self !== 'undefined' ? self : this);
