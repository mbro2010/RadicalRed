// v143: no tabs (redesign, version B). One panel shows the moment and changes by itself, never while you're using it;
// Look up opens everything else in two taps, in the panel, with the game running; the tabs are one switch away.
const fs = require('fs'), path = require('path');
const { test, assert } = require('./lib');
const { nextPage } = require('./page');
const eq = (a, b, m) => assert(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
const read = f => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8');

test('v143 moment: the panel changes at once when it’s left alone, and waits 5 seconds after a touch', () => {
  const { run } = nextPage();
  const r = JSON.parse(run(`JSON.stringify((() => { const o = {}, say = q => [q.live, q.open, q.news, q.keep]; let q = nxQFresh('walk');
    q = nxQStep(q, 'battle:1', true, 1000); o.alone = say(q); o.dead = [nxQDead(q, 1400), nxQDead(q, 1600)];
    q = Object.assign({}, q, { touch: 2000 }); q = nxQStep(q, 'walk', false, 3000); o.touched = say(q); o.wait = nxQWait(q, 3000);
    o.still = say(nxQStep(q, 'walk', false, 6900)); o.after = say(nxQStep(q, 'walk', false, 7000)); o.gone = say(nxQStep(q, 'battle:1', true, 3500));
    o.back = say(nxQBack(q, 3500)); return o; })())`));
  eq(r.alone, ['battle:1', null, null, false], 'nobody touching it: at once');
  eq(r.dead, [true, false], 'a tap in the half second after was meant for what left');
  eq([r.touched, r.wait], [['battle:1', null, 'walk', false], 4000], 'just touched: it stays, the news waits');
  eq([r.still, r.after], [['battle:1', null, 'walk', false], ['walk', null, null, false]], 'until 5 seconds are up');
  eq(r.gone, ['battle:1', null, null, false], 'news that passed is dropped');
  eq(r.back, ['walk', null, null, false], 'tapping the bar goes to it now');
});

test('v143 moment: a screen you opened gives way only to a fight, a wild Pokémon, a question or a loss, and Keep open stops even that', () => {
  const { run } = nextPage();
  const at = (open, keep, mode, t) => JSON.parse(run(`JSON.stringify((() => { let q = nxQOpen(nxQFresh('walk'), 'areas', 0); if (${keep}) q = nxQKeep(q);
    const s = { mode: '${mode}', key: '${mode}:1' }; q = nxQStep(q, nxMomentKey(s), nxMomentUrgent(s), 1000); q = nxQStep(q, nxMomentKey(s), nxMomentUrgent(s), ${t}); return [q.open, q.news, nxQWait(q, 1000)]; })())`));
  for (const m of ['battle', 'wild', 'ask', 'learn', 'lost']) {
    eq(at('areas', false, m, 4999), ['areas', m + ':1', 4000], m + ' waits in the bar first');
    eq(at('areas', false, m, 5000)[0], null, m + ' closes it after 5 seconds');
    eq(at('areas', true, m, 1e9), ['areas', m + ':1', null], m + ' never closes a kept one');
  }
  for (const m of ['walk2', 'route', 'boss', 'badge', 'after', 'caught', 'nature']) eq(at('areas', false, m, 1e9), ['areas', m + ':1', null], m + ' only shows in the bar');
  eq(JSON.parse(run(`JSON.stringify([nxQOpen(nxQKeep(nxQOpen(nxQFresh(), 'areas', 0)), 'team', 1).keep, nxQKeep(nxQFresh()).keep])`)), [false, false], 'another screen isn’t kept because the last one was; no screen, nothing to keep');
});

test('v143 moment: a job that presses the buttons is one moment, with Stop on the bar whatever is open', () => {
  const { run } = nextPage();
  eq(JSON.parse(run(`JSON.stringify([nxMomentKey({ mode: 'candy', key: 'candy:lvl:3:x' }), nxMomentKey({ mode: 'candy', key: 'candy:lvl:4:y' }), nxMomentKey({ mode: 'candy', key: 'candy:offer:9', O: 1 }), nxMomentKey({ mode: 'setup', key: 'setup:7' })])`)), ['candy', 'candy', 'candy:offer:9', 'setup'], 'its steps don’t count as news');
  const bar = src => run(`nxBarHTML(nxMomentOf(${src}, { big: 'Setting up for Brock', tone: 'go' }), ${src}, Object.assign(nxQKeep(nxQOpen(nxQFresh(), 'fight', 0)), { news: 'setup' }))`);
  assert(/data-pc="setup-stop">Stop</.test(bar(`{ mode: 'setup', key: 'setup:1' }`)) && /Setting up for Brock/.test(bar(`{ mode: 'setup', key: 'setup:1' }`)), 'the set-up');
  assert(/data-pc="candy-stop">Stop</.test(bar(`{ mode: 'candy', key: 'candy:1', C: {} }`)) && !/Stop/.test(bar(`{ mode: 'candy', key: 'candy:offer:1', O: {} }`)), 'Rare Candies, not the offer');
});

/** The page out walking, with a party; note(): one of the Coach's notes, as follow.js makes them. */
const OUT = `GL.st = { phase: 'overworld', balls: 5 }; GL.area = 'Route 3'; GL.inArea = true; GL.battle = null; GL.ask = null; GL.learn = null; GL.natureTalk = null; GL.notes = []; GL.party = [{ pid: 1, s: 25, lv: 12, hp: 30, maxHp: 35, status: '' }];
  S.run.enc['Route 3'] = { r: 'skipped' }; S.roster = [{ key: 'a', s: 25, lv: 12, pid: 1, box: 'party' }]; NXQ.seen = null; NXQ.ev = [];
  said = t => { const s = nxHappened(nxSignal(), t), v = s.e ? nxHappenedView(s) : null; return JSON.stringify(v ? { mode: s.mode, urgent: s.urgent, head: nxPlain(v.head), big: nxPlain(v.big), sub: nxPlain(v.sub), act: v.act, tone: v.tone, notes: [...nxEventNotes()].length } : { mode: s.mode }); };`;

test('v143 happened: a win, a catch, a loss and a new cap stay as moments, from the Coach’s own notes, with their Undo', () => {
  const { run } = nextPage(); run(`var said; ${OUT}`);
  const now = Date.now(), at = (t, src) => { run(src || ''); return JSON.parse(run(`said(${now + t})`)); };
  eq(at(0).mode, 'walk', 'nothing yet');
  let r = at(10, `addNote('Beat Hiker Marcos.', () => { undone = 1; })`);
  eq([r.mode, r.head, r.big, r.tone, r.notes], ['after', 'You beat Hiker Marcos.', 'Nobody fainted', 'go', 1], 'a win');
  assert(/data-pc="undo"/.test(r.act) && /data-nx="ev-ok"/.test(r.act), 'OK and Undo: ' + r.act);
  eq([at(13000).mode, at(44000).mode, at(45100).mode], ['after', 'after', 'walk'], 'past the note’s 12 seconds, not forever');
  // one that fainted at the end isn't "nobody"
  r = at(50000, `GL.party[0].hp = 0; addNote('Beat Lass Janice.', () => {});`); eq(r.big, 'Beat Lass Janice', 'no claim that nobody fainted'); run('GL.party[0].hp = 30; NXQ.ev = []');
  // a gym leader, with a loss in it: the loss first, then the cap
  r = at(60000, `S.roster.push({ key: 'b', s: 74, lv: 14, pid: 2, box: 'dead', died: { at: 1, before: 'Leader Brock' } }); addNote('Beat Leader Brock: level cap 16 → <b>27</b>.', () => {}); addNote('Geodude fainted: marked as dead.', () => {});`);
  eq([r.mode, r.urgent, r.head, r.big, r.tone, r.notes], ['lost', true, 'You beat Leader Brock, but lost one.', 'Geodude is gone', 'gone', 2], 'the loss');
  assert(/That didn’t happen/.test(r.act), 'and the way to say it didn’t');
  eq(at(200000).mode, 'lost', 'a loss stays until the next thing');
  r = at(200100, 'NXQ.ev.shift()'); eq([r.mode, r.big, /^It was 16\\./.test(r.sub) || /^It was 16\./.test(r.sub)], ['badge', 'Level cap 27', true], 'then the cap');
  eq(at(200200, `GL.notes.find(n => /Beat Leader/.test(n.html)).undo = null`).mode, 'walk', 'undone: it didn’t happen');
  // a catch, dropped by walking on
  r = at(300000, `addNote('Caught Pidgey on Route 3: logged as your encounter there.', () => {})`); eq([r.mode, r.big, r.head], ['caught', 'Pidgey', 'Caught on Route 3.'], 'a catch');
  eq(at(310000, `GL.area = 'Pallet Town'`).mode, 'walk', 'another place: gone');
  // two at once, and a battle clears the lot
  r = at(400000, `addNote('Pidgey fainted: marked as dead.', () => {}); addNote('Rattata fainted: marked as dead.', () => {});`); eq([r.big, (r.act.match(/data-pc="undo"/g) || []).length], ['2 are gone', 2], 'two');
  eq(at(400100, `GL.battle = { kind: 'wild', started: 5, area: 'Route 3', adv: null }; GL.enemy = [{ s: 10, lv: 4, hp: 9, maxHp: 9 }]`).mode, 'wild', 'the next battle comes first');
  // notes that aren't moments stay notes
  eq(at(500000, `GL.battle = null; addNote('You have Poké Balls: your encounters count from here on.', null)`).mode, 'walk', 'news without a moment');
  eq(run(`nxNoteNow() && /Poké Balls/.test(nxNoteNow().html)`), true, 'is still a note');
});

test('v143 happened: the notes it reads are the ones follow.js writes', () => {
  const follow = read('coach/follow.js');
  for (const s of ['fainted: marked as dead.`', 'addNote(`Beat ${esc(b.cls)} ${esc(b.n)}.`', '`: level cap ${capBefore} → <b>${capAfter}</b>`', 'logged as your encounter there.`']) assert(follow.includes(s), 'follow.js still says ' + s);
});

test('v143 panel: every moment is said the fight screen’s way, with its words kept', () => {
  const { run } = nextPage(); run(`var said; ${OUT}`);
  const m = (src, ex) => JSON.parse(run(`(() => { ${src}; const s = nxHappened(nxSignal(), Date.now()), v = s.e ? nxHappenedView(s) : nxView(s), M = nxMomentOf(s, v); return JSON.stringify({ mode: s.mode, M, big: nxPlain(v.big), html: nxFightHTML(M) }); })()`));
  const seen = {};
  for (const [what, src] of [['walk', ''], ['route', `delete S.run.enc['Route 3']`], ['ask', `GL.ask = { kind: 'match', html: 'Log this game?', buttons: [['yes', 'Yes', true]] }`], ['learn', `GL.ask = null; GL.learn = { pid: 1, id: 85, s: 25, who: 'Pikachu', stage: 'ask', done: null, adv: { learn: true, forget: 45 } }`],
    ['boss', `GL.learn = null; S.run.enc['Route 22'] = { r: 'skipped' }; GL.area = 'Route 22'`], ['wild', `GL.battle = { kind: 'wild', started: 5, area: 'Route 22', adv: null }; GL.enemy = [{ s: 10, lv: 4, hp: 9, maxHp: 9 }]`]]) {
    const r = seen[what] = m(src);
    eq(r.mode, what, 'the moment'); assert(r.M.name && !/undefined|NaN|<|&/.test(r.M.name + r.M.head + r.M.lines.join('')), what + ': ' + JSON.stringify(r.M));
    if (what !== 'wild') eq([r.M.moment, r.M.name], [true, r.big], what + ' keeps its line');
  }
  eq([seen.ask.M.tone, seen.learn.M.tone, seen.route.M.tone], ['care', 'care', 'safe'], 'yellow asks for you, blue goes on');
  assert(/nx-say/.test(seen.walk.html) && !/nx-say/.test(seen.wild.html), 'a fight sizes its pick as before');
});

test('v143 bar: it names the moment, and a fight’s risk in words beside its colour', () => {
  const { run } = nextPage();
  const bar = (M, s, q) => run(`nxBarHTML(${JSON.stringify(M)}, ${JSON.stringify(s)}, Object.assign(nxQFresh(), ${JSON.stringify(q)}))`).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
  const M = { tone: 'bad', head: 'Erika, turn 4. Final pick.', verb: 'Use', name: 'Flare Blitz', risk: 'High risk: 52% to faint', halves: null };
  eq(bar(M, { mode: 'battle' }, {}), '', 'none on the moment itself');
  eq(bar(M, { mode: 'battle' }, { open: 'areas', news: 'battle:1' }), '|Erika: Flare Blitz|High risk: 52%|Show|', 'news over an opened screen');
  eq(bar(M, { mode: 'battle' }, { open: 'areas' }), '|Erika: Flare Blitz|High risk: 52%|Back|', 'and the way back');
  eq(bar(Object.assign({}, M, { think: true, risk: 'Not final. This can still change.' }), { mode: 'battle' }, { open: 'areas' }), '|Erika: still checking|Back|', 'no pick that can still change');
});

test('v143 look up: everything the tabs and the ☰ menu had is two taps away, and none of it pauses or covers the game', () => {
  const { run } = nextPage(); run(`var said; ${OUT}`);
  const index = run('nxIndexHTML()'), set = run('nxSetHTML()'), panel = read('next/panel.js'), shell = read('next/shell.js');
  const tiles = [...index.matchAll(/data-s="(\w+)"/g)].map(m => m[1]); eq(tiles, ['fight', 'areas', 'team', 'run', 'end', 'set'], 'the six');
  assert(!/undefined|NaN|null/.test(index + set), index);
  const tabs = JSON.parse(panel.match(/const NX_TABS = (\[.*\]);/)[1].replace(/'/g, '"')).map(t => t[0]).filter(k => k !== 'coach');
  assert(tabs.every(k => tiles.includes(k)), 'each tab: ' + tabs);
  const menu = [...shell.matchAll(/\$\{item\('(\w+)'/g)].map(m => m[1]), got = tiles.concat([...set.matchAll(/data-go="(\w+)"/g)].map(m => m[1]));
  assert(menu.length === 7 && menu.every(k => got.includes(k)), 'each of the menu’s screens: ' + menu);
  for (const k of ['saves', 'sound', 'tabs-look', 'quit']) assert(set.includes(`data-nx="${k}"`), 'the menu’s ' + k);
  assert(/Following your game/.test(set), 'what it logged, with Undo');
  // one path for all of them: in the panel, before the page over the paused game
  const render = shell.match(/render\(scr\) \{[\s\S]*?\n {4}\},/)[0];
  assert(render.indexOf('nxNoTabs()') < render.indexOf('nxOpenPage(scr)') && !/nxHold|PLAY\.hold|nxOpenPage/.test(read('next/moment.js')), 'in the panel, the game running');
});

test('v143 the way back: tabs or none, kept on the device; the tabs’ rules don’t run without them', () => {
  const { run, kept } = nextPage();
  eq(run('nxNoTabs()'), true, 'no tabs to begin with');
  run('nxSetTabs(true)'); eq([run('nxNoTabs()'), kept['rrcoach:coach-look']], [false, 'tabs'], 'back to the tabs');
  run('nxSetTabs(false)'); eq([run('nxNoTabs()'), kept['rrcoach:coach-look']], [true, 'none'], 'and here again');
  eq(run(`nxSetLook('old'); nxLookNew()`), true, 'the old fight panel is the tabs’ own');
  eq(run(`NXQ.tabs = true; nxLookNew()`), false, 'where it still is');
  const css = read('next/next.css');
  assert(/\.nx-nt \.nx-tabs \{ display: none; \}/.test(css), 'no tab row');
});

test('v143 a moment fits: its line wraps to its room, and what is under it gives way in steps, never a warning', () => {
  const { run } = nextPage(), W = JSON.stringify(require('./sofia.json'));
  const at = (t, w, h) => JSON.parse(run(`(() => { const W = ${W}; return JSON.stringify(nxSayLines(${JSON.stringify(t)}, ${w}, ${h}, t => [...t].reduce((n, c) => n + (W[c] || 45), 0))); })()`));
  const wide = l => { const w = require('./sofia.json'); return [...l].reduce((n, c) => n + (w[c] || 45), 0); };
  for (const t of ['Find your first encounter here', 'Ready to plan for Lt. Surge?', 'Heal your team', 'Next: Teach Crabominable Ice Hammer at the Move Relearner'])
    for (const [w, h] of [[320, 150], [320, 80], [320, 44], [370, 150]]) {
      const F = at(t, w, h); eq(F.lines.join(' '), t, 'every word');
      assert(F.lines.every(l => wide(l) * F.size / 100 <= w + 1), `${t} is wider than ${w}: ${JSON.stringify(F)}`);
      assert(F.size === 22 || F.lines.length * F.size * 0.92 <= h, `${t} is taller than ${h}: ${JSON.stringify(F)}`);
    }
  eq(JSON.parse(run('JSON.stringify([nxSayStep(() => 60), nxSayStep(k => [20, 30, 34][k] || 0), nxSayStep(() => 0)])')), [0, 2, 5], 'the roomiest step that will do; the last when none does');
  const css = read('next/next.css'), gives = css.slice(css.indexOf('/* what gives way when a moment'), css.indexOf('/* the bar: the moment now'));
  assert(/nx-tips:not\(\.nx-must\)/.test(gives) && /nx-fact:not\(\.bad\)/.test(gives), 'the tower Marowak and "over it" stay');
  assert(/startsWith\('⚠'\)/.test(read('next/fight.js')) && /nx-tips">⚠ The Marowak/.test(read('next/signal.js')), 'the mark a warning is known by');
  assert(!/\.nx-(say|fs|risk) ?[^{]*\{ display: none/.test(gives), 'never the line itself');
});

test('v143 a chip on a moment’s colour has that colour’s key and an outline, never pale pink', () => {
  const mo = read('next/next.css').match(/\.nx-mo \.nx-panel \{[^}]*\}/)[0];
  for (const k of ['lose', 'safe', 'risky']) assert(mo.includes(`--${k}-soft: var(--fs-key)`), k);
});

test('v143 a catch isn’t a dupe of itself: it joins the run’s list a moment before its battle ends', () => {
  const { run } = nextPage();
  const say = older => JSON.parse(run(`(() => { const sp = n => D.species.find(x => x.n === n).i, B = { kind: 'wild', area: 'Route 1', shiny: false, encOn: true, foePid: 77, foeS: sp('Pidgey') };
    GL.enemy = [{ s: sp('Pidgey'), lv: 4, hp: 3, maxHp: 17 }]; GL.battle = B;
    S.roster = [{ key: 'a', pid: 77, s: sp('Pidgey'), lv: 4, box: 'party', mv: [] }]${older ? ".concat({ key: 'b', pid: 5, s: sp('Pidgeotto'), lv: 18, box: 'box', mv: [] })" : ''};
    const v = nxWildView({ mode: 'wild', B }), o = wildContext(B); return JSON.stringify([v.head, v.big + ' ' + v.sub, JSON.stringify([o.l1, o.l2, o.next])]); })()`));
  const now = say(false), had = say(true);
  assert(/your encounter/.test(now[0]) && !/dupe/i.test(now[0] + now[1]), 'the panel: ' + now[0] + ', ' + now[1]);
  assert(/your encounter here/.test(now[2]), 'the old layout: ' + now[2]);
  assert(/dupe/i.test(had[1]) && /dupe/.test(had[2]), 'one of its family you had before still makes it one: ' + had);
});
