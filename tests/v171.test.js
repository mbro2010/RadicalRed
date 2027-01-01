// v171: a small tree met on the bike is cut (it got on again before it could be); the faster party set-up is in worker.test.js.
const { test, assert } = require('./lib');
const { ROM, world } = require('./romworld.js');
const ME = 0x02036E38 + 15 * 0x24, TREE = 0x02036E38 + 9 * 0x24, AVATAR = 0x02037078, SELECT = 4;
if (ROM) {
  const u32 = o => require('fs').readFileSync(ROM).readUInt32LE(o) - 0x08000000;
  test('v171 hands: a tree on a long ride: off the bike, cut, and on again only past it', () => {
    const W = world(); W.set({ flags: [0x914, 0x821], items: [0x153] }); W.place(3, 27, 1, 8); W.w32(0x030030F4, 0x080565B5); W.w8(0x03000EA8, 2);
    W.w8(0x02025000 + 0x3D24, 360 & 255); W.w8(0x02025000 + 0x3D25, 360 >> 8); W.w8(0x02036DFC + 0x18, require('fs').readFileSync(ROM)[u32(u32(u32(0x5524C) + 12) + 4 * 27) + 0x18]);
    W.w8(ME + 0x18, 4); W.w8(AVATAR, 2);
    const go = () => W.H.start({ kind: 'go', g: 3, n: 28 }); go();
    let sel = 0, was = 0, cut = -1;
    for (let i = 0; i < 900 && cut < 0; i++) {
      const k = W.H.keys(); if (k === SELECT && was !== SELECT) { sel++; W.w8(AVATAR, sel % 2 ? 1 : 2); } was = k;
      if (k === 1) cut = i; if (!W.H.busy()) go();
    }
    assert(cut > 0 && sel === 1, `Select ${sel} times, A at ${cut}`);
    for (let i = 0; i < 60; i++) { if (!W.H.busy()) go(); assert(W.H.keys() !== SELECT, 'the game asks, a new walk starts: still on foot'); }
    W.place(3, 27, 3, 8); W.w8(ME + 0x18, 4); W.w8(TREE, 0); go(); let on = false; for (let i = 0; i < 40; i++) on = on || W.H.keys() === SELECT;
    assert(on, 'and on again past it');
  });
}
