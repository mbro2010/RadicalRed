// v170: the screen stays on while the Coach plays (coach/awake.js): the browser's lock, or a video behind the game.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert } = require('./lib');
const SRC = fs.readFileSync(path.join(__dirname, '../app/coach/awake.js'), 'utf8');
const turn = () => new Promise(r => setTimeout(r, 0));
function setup(grant) {
  const box = { kids: [], prepend(v) { v.parentNode = box; box.kids.push(v); } }, w = { asked: 0, released: 0, locks: [] };
  const doc = { hidden: false, addEventListener() {}, getElementById: () => box, createElement: () => ({ paused: true, setAttribute() {}, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; }, remove() { box.kids.splice(box.kids.indexOf(this), 1); this.parentNode = null; } }) };
  const nav = grant === null ? {} : { wakeLock: { request: async () => { w.asked++; if (!w.grant) throw new Error('NotAllowedError'); const l = { released: false, release: async () => { l.released = true; w.released++; } }; w.locks.push(l); return l; } } };
  w.grant = grant;
  const ctx = vm.createContext({ document: doc, navigator: nav, CP: { on: false }, setInterval() {} });
  vm.runInContext(SRC + ';this.make=awakeMake', ctx);
  return { A: ctx.make(nav, doc, () => box), doc, box, w };
}
test('v170 awake: the lock is held while it plays, asked once, and let go when it stops', async () => {
  const { A, box, w } = setup(true);
  A.keep(false); await turn(); assert(w.asked === 0, 'nothing before it plays');
  A.keep(true); A.keep(true); await turn(); A.keep(true); await turn();
  assert(A.how() === 'lock' && w.asked === 1 && !box.kids.length, 'one lock, no video');
  A.keep(false); await turn(); assert(A.how() === null && w.released === 1, 'let go');
});
test('v170 awake: a lock the system drops is asked for again; one granted after the Coach stopped is let go', async () => {
  const { A, w } = setup(true);
  A.keep(true); await turn(); w.locks[0].released = true; A.keep(true); await turn();
  assert(A.how() === 'lock' && w.asked === 2, 'again');
  const t = setup(true); t.A.keep(true); t.A.keep(false); await turn(); assert(t.w.released === 1 && t.A.how() === null, 'late one let go');
});
test('v170 awake: refused (the frame doesn\'t allow it) or missing: the video plays behind the game, and stops with the Coach', async () => {
  for (const g of [false, null]) {
    const { A, box, w } = setup(g);
    A.keep(true); await turn(); for (let i = 0; i < 5; i++) A.keep(true); await turn();
    assert(A.how() === 'video' && box.kids.length === 1 && w.asked <= 1, 'one video, not asked every second');
    box.kids[0].paused = true; A.keep(true); assert(A.how() === 'video', 'a paused one plays again');
    A.keep(false); assert(A.how() === null && !box.kids.length, 'gone');
  }
});
test('v170 awake: hidden lets go; back on screen it asks again', async () => {
  const { A, box, doc, w } = setup(false);
  A.keep(true); await turn(); doc.hidden = true; A.keep(true); assert(!box.kids.length, 'no video while hidden');
  doc.hidden = false; w.grant = true; A.back(); await turn();
  assert(A.how() === 'lock' && !box.kids.length, 'lock this time');
});
