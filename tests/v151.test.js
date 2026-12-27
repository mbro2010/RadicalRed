// v151: Coach plays keeps Infinite Repel on for the walk to its next catch, and a new run can be started any time the Coach is stopped.
const fs = require('fs'), path = require('path');
const { test, assert } = require('./lib');
const { bot } = require('./v149.test.js');
const J = JSON.stringify, MON = 'GL.party = [mon(1)]; S.roster = [{ pid: 1, s: 158, lv: 15, box: "party", key: "a" }]';

test('v151 bot: Infinite Repel on in the forest though Pewter City\'s catch is still to come, off once it\'s there', () => {
  const run = bot(); run(MON + '; S.run.enc = Object.fromEntries(CP_CATCH.filter(c => !c[2]).map(c => [c[0], { r: "caught" }])); S.run.beaten = [3, 4]');
  let g = run('next(here(1, 0, { 0x1057: 1 }))'); assert(g.kind === 'skill' && run('CP.skill') === 1 && /Repel on/.test(run('CP.say')), J(g));
  g = run('next(here(1, 0, { 0x1057: 1, 0x1045: 1 }))'); assert(g.kind === 'go' && g.n === 2, 'then on its way with it on: ' + J(g));
  g = run('next(here(3, 2, { 0x1057: 1, 0x1045: 1 }))'); assert(g.kind === 'skill' && /Repel off/.test(run('CP.say')), J(g));
  g = run('next(here(3, 2, { 0x1057: 1 }))'); assert(g.kind === 'hunt', J(g));
});
test('v151 bar: New run beside Carry on whenever the Coach is stopped, with one question first', () => {
  const run = bot(); run(MON);
  const html = () => run('CP.html = null; cpPaint(); CP.html') || '';
  assert(/data-cp="stop"/.test(html()) && !/data-cp="new"/.test(html()), 'while it plays: ' + html());
  run('CP.on = false'); assert(/data-cp="go">Carry on/.test(html()) && /data-cp="new">New run/.test(html()), html());
  run('CP.ask = true'); assert(/End run 1 and start a new one\?/.test(html()) && /data-cp="again"/.test(html()) && /data-cp="keep"/.test(html()), html());
  run('CP.ask = false; S.run.cpOver = true'); assert(/data-cp="again">New run/.test(html()) && !/Carry on/.test(html()), 'a finished run: only a new one, after a reload too');
});
test('v151 bot: a run left halfway goes on the list, and the new one has the next starter', () => {
  const run = bot(); run(MON + '; cpStarter(); cpFresh()');
  assert(run('S.history.length') === 1 && run('S.history[0].result') === 'quit' && run('S.history[0].starter') === 158);
  assert(run('cpStarter().s') === 1 && run('S.run.no') === 2);
});
test('v151 page: before its game is up, only Carry on and New run may go full screen (anything else went black)', () => {
  const p = fs.readFileSync(path.join(__dirname, '../app/play.js'), 'utf8'), a = p.indexOf('const first = e =>'), f = p.slice(a, p.indexOf('requestFullscreen()', a));
  assert(/if \(PLAYS && view !== 'game' && !\(.*\[data-cp="go"\], \[data-cp="again"\]/.test(f), f);
});
test('v151 bot: Viridian City\'s Repel is picked up, and used in the forest where the grass before Anne can\'t be walked round', () => {
  const run = bot(); run(MON + '; cpReady = () => false');
  let g = run('next(here(3, 1, { 0x1CD: 0 }))'); assert(g.kind === 'talk' && g.id === 9, J(g));
  run('S.run.enc = Object.fromEntries(CP_CATCH.map(c => [c[0], { r: "caught" }])); used = null; PLAY.pilot = g => { used = g; return 7; }; low = here(1, 0, {}, { 86: 1 }); low.me.y = 50; up = here(1, 0, {}, { 86: 1 }); up.me.y = 24');
  g = run('next(low)'); assert(g.kind === 'go' && g.y === 24 && run('used') === null, 'up to where it starts: ' + J(g));
  g = run('next(up)'); assert(!g && run('used.kind') === 'use' && run('used.id') === 86 && run('CP.busy') === -1, 'then it\'s used');
  run('used = null'); g = run('next(here(1, 0, { 0x1057: 1, 0x1045: 1 }, { 86: 1 }))'); assert(g.kind === 'go' && run('used') === null, 'not once Anne has given hers');
});
