// The maps of the game as they stand in the ROM, for asking hands.js for a way without playing (needs RR_ROM).
const fs = require('fs'), path = require('path');
const ROM = process.env.RR_ROM && fs.existsSync(process.env.RR_ROM) ? process.env.RR_ROM : null;
/** { H: hands.js on a made-up memory, place(g, n, x, y), set({ flags, items, vars }), way(goal, opts) } */
function world() {
  const rom = fs.readFileSync(ROM), items = new Set(), ram = new Uint8Array(0x60000), SB1 = 0x02025000;
  const ad = a => (a >= 0x03000000 ? 0x40000 + (a - 0x03000000 & 0x1ffff) % 0x20000 : a - 0x02000000);
  const r8 = a => (a >= 0x08000000 ? rom[a - 0x08000000] | 0 : ram[ad(a)] | 0), r16 = a => r8(a) | r8(a + 1) << 8, r32 = a => (r16(a) | r16(a + 2) << 16) >>> 0;
  const w8 = (a, v) => { ram[ad(a)] = v; }, w16 = (a, v) => { w8(a, v & 255); w8(a + 1, v >> 8 & 255); }, w32 = (a, v) => { w16(a, v & 65535); w16(a + 2, v >>> 16); };
  const H = require(path.join(__dirname, '../app/emu/hands.js'))({ rd8: r8, rd16: r16, rd32: r32, read: (a, n) => Uint8Array.from({ length: n }, (_, i) => r8(a + i)), has: id => items.has(id) });
  w32(0x03005008, SB1);
  function set({ flags = [], items: it = [], vars = {} }) {
    for (const f of flags) { const a = f >= 0x900 ? 0x0203B174 + (f - 0x900 >> 3) : SB1 + 0xEE0 + (f >> 3); w8(a, r8(a) | 1 << (f & 7)); }
    it.forEach(i => items.add(i));
    for (const [k, v] of Object.entries(vars)) w16(+k >= 0x5000 ? 0x0203B374 + 2 * (k - 0x5000) : SB1 + 0x1000 + 2 * (k - 0x4000), v);
  }
  function place(g, n, x, y) {
    w8(SB1 + 4, g); w8(SB1 + 5, n); const m = H.mapOf(g, n), h = r32(r32(r32(0x0805524C) + 4 * g) + 4 * n); w32(0x02036DFC, r32(h));
    const W = m.w + 15, HH = m.h + 14, P = 0x02031DFC; w32(0x03005040, W); w32(0x03005044, HH); w32(0x03005048, P);
    for (let i = 0; i < W * HH; i++) w16(P + 2 * i, 0x3ff);
    for (let yy = 0; yy < m.h; yy++) for (let xx = 0; xx < m.w; xx++) w16(P + 2 * (xx + 7 + (yy + 7) * W), m.tiles[xx + yy * m.w]);
    const O = 0x02036E38, at = (a, X, Y) => { w16(a + 0x10, X + 7); w16(a + 0x12, Y + 7); w16(a + 0x14, X + 7); w16(a + 0x16, Y + 7); };
    for (let i = 0; i < 16 * 0x24; i++) w8(O + i, 0);
    w8(0x02037078 + 4, 15); const p = O + 0x24 * 15; w8(p, 1); at(p, x, y); w8(p + 0xB, m.tiles[x + y * m.w] >> 12 || 3); w8(p + 0x18, 1);
    const e = H.entered(m); let i = 0;
    for (const [k, t] of e.tiles) { const [xx, yy] = k.split(',').map(Number), q = P + 2 * (xx + 7 + (yy + 7) * W); w16(q, (r16(q) & 0xf000) | (t[1] ? 0xc00 : 0) | t[0]); }
    for (const o of m.objects) {
      if (i > 14 || (o.flag && H.flag(o.flag))) continue;
      const q = e.at.get(o.id) || [o.x, o.y], a = O + 0x24 * i++; w8(a, 1); w8(a + 5, o.gfx); w8(a + 6, o.move); w8(a + 7, o.trainer); w8(a + 8, o.id); w8(a + 9, n); w8(a + 0xA, g); at(a, q[0], q[1]);
      w8(a + 0x18, { 7: 2, 9: 3, 10: 4 }[o.move] || 1); w8(a + 0x1D, o.sight);
    }
  }
  /** The maps a way leads over, [g.n, ...], or null; next to (x, y) with `near`. */
  function way([g, n, x, y, near]) {
    const w = H.findWay((k, a, b) => k === g * 256 + n && (x == null || (near ? Math.abs(a - x) + Math.abs(b - y) === 1 : a === x && b === y))); if (!w) return null;
    return [...new Set(w.steps.map(s => s.from[0]).concat(w.end[0]))].map(k => (k >> 8) + '.' + (k & 255));
  }
  return { H, set, place, way, w8, w32 };
}
module.exports = { ROM, world };
