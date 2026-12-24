// v141: the fight screen (redesign, version A). A double battle shows the pair the played-out check settled on; the boss
// card leads with the chance nobody faints; the pick fills the panel and the panel's colour is its risk.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert } = require('./lib');
const { nextPage } = require('./page');
const eq = (a, b, m) => assert(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);

/** A double battle on the page: ago ms since its check started, and what the check has so far. */
const DBL = `GL.st = { phase: 'battle', double: true, idx: [0, 0, 1, 1] }; GL.enemy = [{ s: 74, lv: 7, hp: 20, maxHp: 20 }]; GL.party = [{ pid: 1, s: 25, lv: 6, hp: 20, maxHp: 22, status: '' }];
  logged = []; __log = logCall; logCall = (B, k, o, src) => { logged.push(o.label + ' by ' + src); };
  dbl = (state, lead, ago) => ({ kind: 'trainer', double: true, started: 1, turn: 3, t: null, prompt: { at: Date.now() }, adv: { turn: 3, sig: 's', recs: [{ who: 'Ann', label: 'Cut on Geodude' }, { who: 'Bo', label: 'Dig' }], preds: [{ mon: 'Geodude', name: 'Tackle' }] },
    check: { dbl: true, sig: 's', state, frac: .4, at: Date.now() - (ago || 0), lead: null, res: state === 'done' ? lead : null, keys: ['k0', 'k1'],
      recsOf: [[{ who: 'Ann', label: 'Cut on Geodude' }, { who: 'Bo', label: 'Dig' }], [{ who: 'Ann', label: 'Cut on Geodude' }, { who: 'Bo', label: 'switch to Cy' }]] } });
  pair1 = { pick: { rank: 1, key: 'k1' }, list: [{ key: 'k1', n: 32, pWin: .81 }, { key: 'k0', n: 32, pWin: .6 }] };`;

test('v141 doubles: the card shows the checked pair, not the first idea', () => {
  const { run } = nextPage(); run(`var logged, __log, dbl, pair1; ${DBL}`);
  const view = src => JSON.parse(run(`(() => { GL.battle = ${src}; const v = nxView(nxSignal()); return JSON.stringify({ big: v.big, sub: v.sub, pred: v.pred, mark: v.mark == null ? null : v.mark }); })()`));
  const wait = view(`dbl('running')`);
  assert(/Thinking/.test(wait.big) && !/Dig|Cut/.test(wait.big), 'no pick while the check is at work: ' + wait.big);
  assert(/40%/.test(wait.sub), 'how far it is: ' + wait.sub);
  eq(run('logged.length'), 0, 'nothing logged as shown yet');
  const done = view(`dbl('done', pair1)`);
  assert(/Bo: switch to Cy/.test(done.big) && !/Dig/.test(done.big), 'the check’s pair: ' + done.big);
  assert(/81%/.test(done.sub), 'what it won when played out: ' + done.sub);
  assert(/Tackle/.test(done.pred), 'what theirs will likely do: ' + done.pred);
  // drawn again and again in the same turn: the same pair, locked and logged once
  run(`GL.battle = dbl('done', pair1); logged.length = 0; for (let i = 0; i < 5; i++) nxView(nxSignal());`);
  eq(run('logged'), ['Ann: Cut on Geodude; Bo: switch to Cy by check'], 'logged once a turn');
  // no check to wait for (one choice only): the planner's pair
  assert(/Bo: Dig/.test(view(`Object.assign(dbl('done', pair1), { check: null })`).big), 'the planner’s pair when there is nothing to check');
});

test('v141 boss card: the chance nobody faints leads, and is never called sure', () => {
  const { run } = nextPage();
  const card = (win, clean) => JSON.parse(run(`(() => { const keep = [S.roster, planNowFor], b = bossesHere('Route 22')[0];
    S.roster = [{ key: 'a', s: 25, lv: 6, pid: 1, box: 'party' }]; planNowFor = () => ({ odds: { pWin: ${win}, pNoLoss: ${clean}, causes: {} }, lineup: [0], lead: 0, roster: [{ key: 'a' }], grid: [[]], setupBy: {}, sources: {}, before: {} });
    try { GL.battle = null; GL.area = 'Route 22'; GL.inArea = true; const v = nxBossView({ fight: b }); return JSON.stringify({ big: v.big, sub: v.sub, tone: v.tone || '' }); } finally { S.roster = keep[0]; planNowFor = keep[1]; } })()`));
  const a = card(1, .72);
  assert(/^Nobody faints: 72%/.test(a.big) && /You win over 99%/.test(a.sub), JSON.stringify(a));
  assert(a.tone !== 'go', 'a 28% chance to lose one isn’t green');
  assert(/over 99%/.test(card(1, 1).big) && !/100%/.test(card(1, 1).big + card(1, 1).sub), 'never 100%');
  assert(card(1, .95).tone === 'go', 'a safe one is');
  assert(/Don’t fight yet: you win 42%/.test(card(.42, .1).big), 'too low to fight says so first');
});
