// v131: the party set-up and the Rare Candies stopped ('stuck') partway down a long list (a TM Case or a bag with more
// rows than the limit of cursor presses). In a list only a press that doesn't bring the cursor nearer counts now. The
// long lists themselves are in worker.test.js, in the real game; this checks what still has to stop.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert } = require('./lib');

function presser() {
  const box = { console, setTimeout, clearTimeout, performance: { now: () => 0 }, RRCore: { GBACore: class {}, W: 240, H: 160 } };
  box.self = box; box.postMessage = () => {}; box.importScripts = () => {};
  const ctx = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../app/emu/play-worker.js'), 'utf8'), ctx, { filename: 'play-worker.js' });
  return (p, left) => { box.__p = p; box.__l = left; return vm.runInContext('cursorPress(__p, __l)', ctx); };
}

test('v131 long lists: a cursor on its way down a list never reaches the limit; one that stays put or goes back and forth does', () => {
  const press = presser();
  let p = { moves: 0 };
  for (let left = 449; left > 0; left--) press(p, left);
  assert(p.moves === 1, `449 rows down, all moving: ${p.moves} counted`);
  p = { moves: 0 };
  for (let left = 300, i = 0; left > 0; i++) { press(p, left); if (i % 10) left--; }   // one press in ten lost
  assert(p.moves > 20 && p.moves < 60, `one press in ten lost over 300 rows: ${p.moves} counted, under the limit`);
  p = { moves: 0 };
  let n = 0; while (press(p, 12) <= 60) n++;
  assert(n === 60, `a cursor that doesn't move stops after 60 presses (${n})`);
  p = { moves: 0 }; n = 0; while (press(p, n & 1 ? 5 : 4) <= 60 && n < 1000) n++;
  assert(n < 130, `back and forth without getting there stops too (${n} presses)`);
});
test('v131 long lists: in a menu every press counts, as before, and a new list starts afresh', () => {
  const press = presser();
  const p = { moves: 0 };
  for (let i = 0; i < 10; i++) press(p);
  assert(p.moves === 10, 'ten presses in a menu: ' + p.moves);
  press(p, 40); press(p, 39); press(p); press(p, 60); press(p, 59);
  assert(p.moves === 13, 'a list opened, a menu, another list opened: one each, the rest free: ' + p.moves);
});
