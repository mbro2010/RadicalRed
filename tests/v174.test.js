// v174: on Coach plays a plain card covers the game while the party is set up at full speed (coach/cover.js).
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert } = require('./lib');
const SRC = fs.readFileSync(path.join(__dirname, '../app/coach/cover.js'), 'utf8');
function setup() {
  const ctx = vm.createContext({ setInterval() {}, document: {}, Date });
  vm.runInContext(SRC + ';this.say=coverText;this.C=COVER', ctx);
  return ctx;
}
const SET = 'Setting Up Fight. One moment', CAN = 'Leveling up Pokemon. One moment';
const party = { id: 1, kind: 'party', at: 0 }, candy = { id: 2, kind: 'candy', at: 0 };

test('v174 cover: the words for the set-up and for the Rare Candies, and nothing else', () => {
  const { say } = setup(), on = (G, P) => say(true, G, P, 0);
  assert(on({}, null) === '' && on({}, { id: 1, kind: 'shop', at: 0 }) === '' && on({}, { id: 1, kind: 'move', at: 0 }) === '', 'walking, shopping, battling');
  assert(on({ setup: {} }, party) === SET && on({ setup: {} }, null) === SET, 'the set-up, and the pause between two rounds');
  assert(on({}, party) === SET, 'one Pokemon in or out of the PC');
  assert(on({ candy: { paused: null }, setupLvl: {} }, candy) === CAN && on({ setupLvl: {} }, null) === CAN && on({ lvl: {} }, party) === CAN, 'the Rare Candies, and between two Pokemon');
  for (const paused of ['choose', 'check']) assert(on({ candy: { paused } }, null) === CAN, 'the Coach picks the move itself');
  assert(on({ candy: { paused: null, item: 95 } }, candy) === SET, 'an evolution stone');
});
test('v174 cover: gone for a battle, when the Coach stops, and when something is the player\'s to settle', () => {
  const { say } = setup(), G = { candy: { paused: null } };
  assert(say(false, G, candy, 0) === '' && say(true, { ...G, battle: {} }, candy, 0) === '', 'stopped, a battle');
  for (const C of [{ paused: 'move' }, { paused: 'evolving' }, { paused: null, manual: true }]) assert(say(true, { candy: C }, null, 0) === '', JSON.stringify(C));
});
test('v174 cover: gone when it gets nowhere, back when it moves on, however long the whole job', () => {
  const { say, C } = setup(), G = { setup: {} }, P = { ...party };
  for (let t = 0; t <= 60000; t += 1000) { P.at = t; assert(say(true, G, P, t) === SET, 'steps done on the way'); }
  assert(say(true, G, P, 60000 + C.STALL) === SET && say(true, G, P, 60001 + C.STALL) === '', 'stuck');
  P.at = 90000; assert(say(true, G, P, 90000) === SET, 'on again');
});
test('v174 cover: it hides the picture only: touches go through, and it loads on Coach plays alone', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8');
  assert(/\.cp-cover \{[^}]*pointer-events: none/.test(read('next/plays.css')));
  assert(read('plays.html').includes('coach/cover.js') && !read('index.html').includes('cover.js') && !read('index.html').includes('plays.css'));
});
