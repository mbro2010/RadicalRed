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
test('run player: a run cut off partway carries on from its last whole fight and ends the same', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-')), out = f => path.join(dir, f);
  const play = (f, fights) => { try { execFileSync('node', [TOOL, out(f), '--runs', '3-3', '--lanes', '1', '--level', 'light', '--miss', '0.3', '--fights', fights], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { throw new Error(e.stderr); } return JSON.parse(fs.readFileSync(out(f), 'utf8').trim().split('\n').pop()); };
  const plain = r => JSON.stringify([r.starter, r.from, r.caught, r.alive, r.log.map(e => Object.assign({}, e, { cpu: 0 }))]);
  try {
    const whole = play('whole.jsonl', '4');
    // stopped by hand after two fights: what the tool had written by then, with a third line cut short
    const w = require('child_process').spawnSync('node', ['-e', `const f=require('child_process').fork(${JSON.stringify(TOOL)},[${JSON.stringify(out('cut.jsonl'))},'--runs','3-3','--level','light','--miss','0.3','--watch','1'],{env:Object.assign({},process.env,{RUN_PLAYER:'1'})});let n=0;f.on('message',x=>{if(x.ready)f.send(3);if(x.e&&++n===2){f.kill('SIGKILL');process.exit(0)}})`], { encoding: 'utf8' });
    const part = out('cut.jsonl.3.part'), had = fs.readFileSync(part, 'utf8').trim().split('\n').length; assert(had >= 3, 'two fights kept: ' + had + w.stderr);
    fs.appendFileSync(part, '{"e":{"bi":');
    const cut = play('cut.jsonl', '4');
    assert(plain(cut) === plain(whole), 'the same run in the end');
    assert(!fs.existsSync(part), 'nothing left over');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('run player: results are refused inside this public repository', () => {
  let said = ''; try { execFileSync('node', [TOOL, path.join(__dirname, 'x.jsonl'), '--runs', '1-1'], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { said = e.stderr; }
  assert(/outside this public repository/.test(said), said);
});
