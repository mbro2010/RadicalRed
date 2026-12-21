// v129: the player's run ended at Giovanni when the battle card's early read (the played-out check's leader half a second
// in) swapped Hypnosis, which the Coach rated safe, for a switch into Torterra's second Shell Smash, which it rated 95%
// to lose Emboar. Now an early read can't make that kind of swap: the safe pick stays until the check is done.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, assert, D, E } = require('./lib');
const APP = path.join(__dirname, '../app');

function coachScope() {
  const files = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="(coach\/[^"]+\.js)"><\/script>/g)].map(m => m[1]);
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {} }, sessionStorage: any, matchMedia: any, fetch: () => new Promise(() => {}),
    getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  box.__D = D; box.__E = E;
  const run = src => vm.runInContext(src, ctx);
  run('D = __D; E = __E; S.example = false; GL.party = []; GL.mons = [];');
  return run;
}

test('v129 battle card: an early read doesn\'t swap a safe pick for one likely to lose a Pokémon; the finished check still can', () => {
  const run = coachScope();
  // turn 15 at Giovanni: the planner's own top is Hypnosis (27%), the check's leader so far is the switch to Emboar (95%)
  run(`var B = { turn: 15, prompt: { turn: 15, at: Date.now() }, calls: [], adv: { sig: 's15', opts: [
      { type: 'move', id: 95, key: 'm:95', label: 'Use Hypnosis', risk: 0.27 },
      { type: 'move', id: 248, key: 'm:248', label: 'Use Future Sight', risk: 0.93 },
      { type: 'switch', to: 3, key: 's:3', label: 'Switch to Emboar', risk: 0.95, sac: true }] },
    check: { sig: 's15', state: 'running', at: Date.now(), frac: 0.1, lead: { pick: { type: 'switch', to: 3, key: 's:3', label: 'Switch to Emboar' } } } };
    logCall = () => {};`);
  assert(run('checkState(B)') === 'lead', 'the check is still running, with a leader');
  assert(run('checkedPick(B)') === null && run('turnPick(B).label') === 'Use Hypnosis', 'the card keeps Hypnosis while it plays out: ' + run('turnPick(B).label'));
  assert(!run('B.locked'), 'and doesn\'t lock it: the finished answer can still change it');
  // the finished check: its answer stands, whatever it is
  run(`B.check.state = 'done'; B.check.res = { pick: { type: 'switch', to: 3, key: 's:3', label: 'Switch to Emboar' } }`);
  assert(run('checkedPick(B).label') === 'Switch to Emboar', 'the finished check can still pick the switch');
  // an early read between two safe picks, or from a risky pick to a safe one, still shows at once
  run(`B.locked = null; B.check = { sig: 's15', state: 'running', at: Date.now(), lead: { pick: { type: 'move', id: 248, key: 'm:248', label: 'Use Future Sight' } } }; B.adv.opts[1].risk = 0.3`);
  assert(run('checkedPick(B).label') === 'Use Future Sight', 'safe for safe: shown');
  run(`B.adv.opts[0].risk = 0.9; B.adv.opts[1].risk = 0.95`);
  assert(run('checkedPick(B).label') === 'Use Future Sight', 'a risky top pick: the early read shows as before');
  // a pick the planner didn't list (risk unknown) waits too, when the top pick is safe
  run(`B.adv.opts[0].risk = 0.2; B.check.lead.pick = { type: 'move', id: 1, key: 'm:1', label: 'Use Pound' }`);
  assert(run('checkedPick(B)') === null, 'an unlisted pick waits for the finished check');
});

test('v129 battle card: the rule holds back exactly the early swaps of the run logs\' kind (safe top, 80% or more risky leader)', () => {
  const run = coachScope();
  // the nine logged turns, as (top risk, leader risk): each is held back; ordinary early swaps are not
  const nine = [[0.19, 1], [0.15, 0.9], [0, 1], [0, 1], [0, 1], [0, 1], [0.49, 0.92], [0.09, 1], [0.27, 0.95]];
  for (const [a, b] of nine) assert(run(`riskySwap({ risk: ${a} }, { risk: ${b} })`), `held: ${a} -> ${b}`);
  for (const [a, b] of [[0.1, 0.5], [0.6, 1], [0.3, 0.79]]) assert(!run(`riskySwap({ risk: ${a} }, { risk: ${b} })`), `shown: ${a} -> ${b}`);
});
