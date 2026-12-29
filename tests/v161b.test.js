// v161.1: the button after a run that ended at an earlier badge names where it goes on to, and carries that run on.
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');

test('v161.1 bot: a run that ended at an earlier badge offers "On to the Champion", and it carries that run on', () => {
  const run = bot(), html = () => run('CP.html = null; cpPaint(); CP.html') || '';
  run('CP.on = false; CP.ask = false; S.roster = [{ pid: 1, s: 158, lv: 15, box: "party", key: "a" }]; S.history = [{ id: "h1", result: "brock" }]; S.run.cpOver = true; S.run.cpKept = "h1"');
  const h = html(), go = (/<button[^>]*data-cp="go"[^>]*>([^<]*)</.exec(h) || [])[1];
  assert(go === 'On to the Champion' && /data-cp="new">New run</.test(h), h);
  run('store.ready = true; PLAY.playsStart = () => new Promise(() => {}); cpStart(false)');
  assert(run('S.run.cpOver') === false && run('S.run.cpMore') === true && run('S.history.length') === 1, 'the same run goes on');
});
test('v161.1 bot: no line above the game shows a placeholder', () => {
  const run = bot(), html = () => run('CP.html = null; cpPaint(); CP.html') || '';
  const seen = [];
  for (const on of [true, false]) for (const over of [true, false]) for (const ask of [true, false]) for (const kept of ['h1', 'h2']) {
    run(`CP.say = null; CP.on = ${on}; CP.over = ${over}; CP.ask = ${ask}; S.history = [{ id: "h1", result: "misty" }, { id: "h2", result: "wipe" }]; S.run.cpOver = ${over}; S.run.cpKept = "${kept}"`); seen.push(html());
  }
  assert(seen.every(h => h && !/\$\{|undefined/.test(h)), seen.find(h => /\$\{|undefined/.test(h)) || 'empty');
});
