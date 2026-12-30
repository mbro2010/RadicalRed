// v164: Coach plays picks up items and TMs near its way, evolves with items (bought if need be) and at the right time of
// day, and sells what's only worth its price.
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const { ROM, world } = require('./romworld.js');
const J = JSON.stringify;
const FL = `Object.assign(Object.fromEntries([].concat(...Object.values(CPF)).map(f => [Array.isArray(f) ? f[1] : f, 1])), { 0x3B: 1, 0x1045: 1 })`;
const MON = `PLAY.setSpeed = () => 0; lvlStart = () => 0; store.saveRun = () => 0; used = null; went = null; cpUse = g => { used = g; }; candyStart = (pid, a, o) => { went = [pid, o]; return true; };
  CP.on = true; cpReady = () => false; cpBury = () => false; lvlWho = () => ({ party: [], pc: [] }); GL.pc = [];
  GL.party = [mon(1, { lv: 99 }), mon(2, { lv: 99 })]; S.roster = [{ pid: 1, s: 158, lv: 99, box: 'party', key: 'a', nat: 0 }, { pid: 2, s: 44, lv: 99, box: 'party', key: 'b', nat: 0 }];
  want = {}; cpEvoWant = m => want[m.pid] || null;`;
const W = (items, more) => `Object.assign(here(3, 6, ${FL}, ${J(items)}, {}), ${J(more || {})})`;

test('v164 bot: an evolution item it has is used at once, on someone in the party', () => {
  const run = bot(); run(MON); run('want[2] = { item: 98, to: 45 }');
  assert(run(`cpEvolve(${W({ 98: 1 })})`) && J(run('went')) === J([2, { moves: true, item: 98 }]), J(run('went')));
});
test('v164 bot: someone in the PC comes out first, the last of a full party making room', () => {
  const run = bot(); run(MON); run(`want[9] = { item: 94, to: 316 }; S.roster.push({ pid: 9, s: 315, lv: 99, box: 'box', key: 'c', nat: 0 }); GL.party = [1, 2, 3, 4, 5, 6].map(p => mon(p, { lv: 99 }))`);
  assert(run(`cpEvolve(${W({ 94: 1 })})`)); assert(J(run('used.steps')) === J([{ op: 'deposit', pid: 6 }, { op: 'withdraw', pid: 9 }]), J(run('used')));
});
test('v164 bot: what is missing is bought on Celadon 4F in one go, only once Celadon has been visited and with the money', () => {
  const run = bot(); run(MON); run('want[1] = { item: 87, to: 1 }; want[2] = { item: 98, to: 45 }');
  assert(run(`did.length = 0; cpEvolve(${W({}, { money: 9000 })})`)); assert(J(run('[did[0].g, did[0].n, did[0].id]')) === '[10,3,3]', J(run('did[0]')));
  assert(J(run('CP.shop.buy')) === J([[8, 87, 1], [2, 98, 1]]), J(run('CP.shop')));
  run('CP.busy = 7; cpHands({ id: 7, ok: true, why: "talked", at: { g: 10, n: 3, x: 1, y: 1 } })'); assert(run('used && used.kind') === 'shop', 'at the counter: ' + J(run('used')));
  assert(!run(`cpEvolve(${W({}, { money: 100 })})`), 'no money');
  assert(run(`cpEvolve(${W({ 110: 1 }, { money: 0 })})`) && run('CP.shop.buy.length') === 1, 'a Nugget pays for one');
  assert(!run(`w0 = ${W({}, { money: 9000 })}; w0.flags[0x896] = 0; cpEvolve(w0)`), 'not been to Celadon');
});
test('v164 bot: an item or TM near the way is fetched, a clerk is only sold to; three failed tries and it is left', () => {
  const run = bot(); run(MON);
  const go = l => run(`did.length = 0; CP.shop = null; cpLoot(${W({}, { loot: l })})`), ball = { key: '3.6.4', g: 3, n: 6, id: 4, item: 289, from: [5, 5], shop: false };
  assert(go(ball) && run('did[0].kind') === 'talk' && run('did[0].id') === 4 && run('did[0].opts.calm'), J(run('did[0]')));
  assert(go({ key: '3.6.1,2', g: 3, n: 6, x: 1, y: 2, item: 110, from: [1, 3] }) && run('did[0].kind') === 'look' && run('did[0].hidden'), J(run('did[0]')));
  assert(go({ key: '7.7.1', g: 7, n: 7, id: 1, item: 0, shop: true, from: [2, 5] }) && !run('CP.shop.buy.length') && run('CP.shop.sell.includes(110)') && run('did[0].opts.calm'), 'and by no lift: ' + J(run('did[0]')));
  go(ball); go(ball); assert(!go(ball), 'left after three'); assert(run('CP.skip.has("loot:3.6.4")'));
  assert(!run('CP_SELL.some(i => [103, 104, 105, 111].includes(i))'), 'mushrooms and Heart Scales are kept');
});
test('v164 bot: the clock is set for whoever evolves by day or night, and the others wait their turn', () => {
  const run = bot(); run(MON); run(`times = { 1: 2, 2: 1 }; cpEvoTime = m => times[m.pid]; set = null; cpSkill = k => { set = k; return true; }; lvlTop = () => 47; U = { party: GL.party, pc: [] }; w1 = ${W({ 359: 1 })};`);
  run('w1.vars[CPV.CLOCK] = 1'); assert(!run('cpEvoClock(w1, U)') && run('set') === null && run('GL.lvlHold.has(1) && !GL.lvlHold.has(2)'), 'day now: the night one waits');
  run('times = { 1: 2, 2: 0 }; w1.vars[CPV.CLOCK] = 1'); assert(run('cpEvoClock(w1, U)') && run('CP.clock') === 1, 'to night');
});
test('v164 levelling: whoever waits for another time of day is left out of this round only', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../app/coach/candy.js'), 'utf8'), i = src.indexOf('function lvlWho(');
  assert((src.slice(i, i + 1600).match(/wait\(g\.pid\)/g) || []).length === 2, 'party and PC');
});
test('v164 near (needs RR_ROM): what can be reached is found, with TMs from further off; nothing over a hidden spot', () => {
  if (!ROM) { console.log('     (skipped: set RR_ROM to a Radical Red 4.1 ROM)'); return; }
  const w = world(); w.set({ flags: [0x820, 0x829], items: [] }); w.place(3, 2, 17, 20);
  const got = [], skip = []; for (let i = 0; i < 12; i++) { const t = w.H.loot({ skip, max: 400 }); if (!t) break; got.push(t); skip.push(t.key); }
  assert(got.some(t => t.x === 6 && t.y === 3 && t.item === 110), 'the hidden Nugget: ' + J(got)); assert(got.every(t => t.from), 'each with where to do it from');
  assert(!w.H.loot({ skip, max: 400 }), 'then nothing');
  const all = w.H.loot({ skip: [], max: 400 }); assert(all.key === got[0].key, 'the same again');
  const way = w.H.findWay((k, x, y) => k === 3 * 256 + 2 && x === 5 && y === 3, { not: [3 * 256 + 2, 6, 3] }); assert(way && !way.steps.some(s => s.from[1] === 6 && s.from[2] === 3), 'round it');
});
test('v164 game thread: the counter: sells, buys the row asked for, and leaves', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../app/emu/play-worker.js'), 'utf8');
  for (const a of ['0x0809ADE5', '0x0809AC11', '0x0809BBC1', '0x0809BD8D', '0x0810A85D']) assert(new RegExp(a, 'i').test(src), a);
  assert(/!p\.done && !g\.item && lv >= g\.to/.test(src), 'an evolution item works at the level cap too');
});
test('v164 bot: out of the Mansion basement from the rooms where its TMs are, too', () => {
  const run = bot(); run(MON);
  const at = (x, y) => run(`w2 = ${W({})}; w2.me = { g: 1, n: 62, x: ${x}, y: ${y} }; cpMansion(w2, m => m === CPM.MANSIONB)[1]`);
  for (const [x, y] of [[5, 21], [5, 8], [33, 18]]) assert(at(x, y).x === 27 && at(x, y).y === 5, x + ',' + y + ': ' + J(at(x, y)));
  assert(at(14, 28).kind === 'go' && at(33, 23).kind === 'go', 'on the way out');
});
test('v164 Look up: the first step at which all six end inside the panel, and a fade where there is more', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm'), read = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8');
  const src = read('next/moment.js'), i = src.indexOf('const NX_LOOK_STEPS'), j = src.indexOf("/** What the ☰ menu held", i), cut = src.slice(i, src.lastIndexOf('\n', j));
  const at = (room, tiles = true) => {
    const cls = new Set(), tall = [200, 140, 110, 100, 94, 94], el = { dataset: {}, hidden: false, scrollTop: 0, scrollHeight: 0, get clientHeight() { return room + (this.dataset.look === 5 ? 40 : 0); }, getBoundingClientRect: () => ({ top: 10 }),
      querySelector: () => (tiles ? { getBoundingClientRect: () => ({ bottom: 10 + tall[el.dataset.look] }) } : null), classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } };
    const box = { NXP: { plan: el } }; vm.createContext(box); vm.runInContext(cut + '\nnxLookFit();', box); el.scrollHeight = 500; vm.runInContext('nxPlanMore()', box); return [el.dataset.look, cls.has('nx-more')];
  };
  for (const [room, k] of [[300, 0], [150, 1], [120, 2], [105, 3], [98, 4], [70, 5], [20, 5]]) assert(at(room)[0] === k, room + ' px: ' + J(at(room)));
  assert(at(300)[1], 'more below: a fade'); assert(at(300, false)[0] === undefined, 'only Look up is stepped');
  const css = read('next/next.css'); for (let k = 2; k < 6; k++) assert(css.includes(`data-look="${k}"`), 'a look for step ' + k);
});
test('v164 full screen: a key in the bar, left alone by the first tap, first in Settings', () => {
  const fs = require('fs'), path = require('path'), read = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8');
  assert(/nx-full-key" data-nx="full" aria-label="Full screen"/.test(read('next/panel.js')));
  assert(/OWN_TAP = '[^;]*\[data-nx="full"\]/.test(read('play.js')), 'a first tap on it would go in and straight out again');
  const m = read('next/moment.js'), set = m.slice(m.indexOf('function nxSetHTML')); assert(set.indexOf('data-nx="full"') < set.indexOf('data-nx="saves"'));
});
