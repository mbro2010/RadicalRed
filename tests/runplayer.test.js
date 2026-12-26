// tools/run_player.js: the first fights of a made-up run, played through the page's own planning code (in its own process:
// it puts the shared game data in Normal Mode)
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const { test, assert } = require('./lib');
const TOOL = path.join(__dirname, '../tools/run_player.js');
test('run player: a run catches one an area, plans and fights; the same number is the same run; a finished one is not played again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-'));
  const play = f => { const out = path.join(dir, f); const say = execFileSync('node', [TOOL, out, '--runs', '3-3', '--lanes', '1', '--level', 'light', '--miss', '0.3', '--fights', '2'], { encoding: 'utf8' }); return { say, L: fs.readFileSync(out, 'utf8').trim().split('\n').map(JSON.parse) }; };
  try {
    const a = play('a.jsonl'), b = play('b.jsonl'), r = a.L[0], short = x => JSON.stringify([x.starter, x.from, x.log.map(e => [e.six, e.final, e.won, e.turns, e.dead])]);
    assert(r.log.length === 2 && r.log[0].n === 'Terry' && r.log[0].cap === 15 && r.log[0].six.length === 6 && !r.done, JSON.stringify(r.log[0]));
    assert(new Set(r.from).size === r.from.length, 'one from each place: ' + r.from.join());
    assert(short(r) === short(b.L[0]), 'the same run again');
    assert(r.log.every(e => e.reads.s[0] > 0), 'the foe’s moves were called');
    assert(play('a.jsonl').L.length === 1, 'left out the second time');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('run player: results are refused inside this public repository', () => {
  let said = ''; try { execFileSync('node', [TOOL, path.join(__dirname, 'x.jsonl'), '--runs', '1-1'], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { said = e.stderr; }
  assert(/outside this public repository/.test(said), said);
});
