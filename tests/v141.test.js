// v141: the fight screen (redesign, version A). A double battle shows the pair the played-out check settled on; the boss
// card leads with the chance nobody faints; the pick fills the panel and the panel's colour is its risk.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { test, assert } = require('./lib');
const { nextPage: anyPage } = require('./page');
/** The tabs look (v143 made it the one you go back to): what these tests are about. */
const nextPage = () => { const p = anyPage(); p.run('NXQ.tabs = true'); return p; };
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

// ---------------- the fight screen (next/fight.js) ----------------
/** A single battle: opts [label, risk], and the played-out check (its state, and the pick's key). */
const SGL = `GL.st = { phase: 'battle', balls: 5 }; GL.enemy = [{ s: 74, lv: 12, hp: 30, maxHp: 34 }]; GL.party = [{ pid: 1, s: 25, lv: 12, hp: 30, maxHp: 35, status: '' }, { pid: 2, s: 19, lv: 11, hp: 0, maxHp: 30, status: '' }]; NXP.tab = 'coach';
  sgl = (risk, state, key) => { const opts = [{ type: 'move', id: 84, key: 'm:84', label: 'Use Thunder Shock', risk, dmg: { lo: 18, hi: 22, pKO: 0 } }, { type: 'switch', id: 1, to: 1, key: 's:1', label: 'Switch to Rattata', risk: 0.02, entryPct: 14 }];
    const row = k => ({ key: k, label: opts.find(o => o.key === k).label, n: 96, pWin: .9, pNoLoss: .8, expLosses: .1 }), other = key === 's:1' ? 'm:84' : 's:1', res = key && { pick: row(key), list: [row(key), row(other)] };
    return { kind: 'trainer', started: 1, turn: 2, t: { b: { n: 'Brock' } }, mode: 'normal', prompt: { at: Date.now() }, adv: { turn: 2, sig: 'x', opts, me: { name: 'Pikachu' }, predName: 'Tackle', predAlts: [] },
      check: state ? { sig: 'x', state, frac: .4, at: Date.now(), keys: ['m:84', 's:1'], lead: state === 'running' ? Object.assign({ partial: true, round: 2 }, res) : null, res: state === 'done' ? res : null } : null }; };`;
const screenOf = () => {
  const { run } = nextPage(); run(`var sgl; ${SGL}`);
  return { run, at: src => JSON.parse(run(`(() => { GL.battle = ${src}; const s = nxSignal(), v = nxView(s), m = nxFight(s, v); return JSON.stringify(m && Object.assign({}, m, { html: nxFightHTML(m), big: v.big })); })()`)) };
};

test('v141 fight: the colour, the word and the percent say the same risk, at the panel’s own steps', () => {
  const { at } = screenOf();
  for (const [r, tone, word] of [[0, 'safe', 'Low risk'], [.049, 'safe', 'Low risk'], [.05, 'care', 'Some risk'], [.349, 'care', 'Some risk'], [.35, 'bad', 'High risk'], [1, 'bad', 'High risk']]) {
    const m = at(`sgl(${r}, 'done', 'm:84')`);
    eq([m.tone, m.verb, m.name, m.think], [tone, 'Use', 'Thunder Shock', false], 'risk ' + r);
    assert(new RegExp(`^${word}: .*% to faint$`).test(m.risk) && m.html.includes(m.risk.replace('<', '&lt;')), m.risk);
    assert(/Final pick/.test(m.head) && !/nx-hollow/.test(m.html), 'final, and solid');
  }
  const m = at(`sgl(.1, 'done', 's:1')`);
  eq([m.verb, m.name, m.tone, m.risk], ['Switch to', 'Rattata', 'safe', 'Low risk: 2% to faint'], 'a switch, by its own risk');
  assert(/^If not that: Thunder Shock, 10% to faint$/.test(m.alt), 'the next best: ' + m.alt);
  assert(/Yours: 1 of 2 left/.test(m.html) && /Theirs: 1 of 1 left/.test(m.html), 'both sides');
});

test('v141 fight: while the check can still change its mind, it’s grey, outlined and says so', () => {
  const { at } = screenOf();
  for (const src of [`sgl(.5, 'running', 's:1')`, `Object.assign(sgl(.5, 'running', 's:1'), {}, { check: Object.assign(sgl(.5, 'running', 's:1').check, { lead: null }) })`]) {
    const m = at(src);
    eq([m.tone, m.think, m.risk], ['wait', true, 'Not final. This can still change.'], 'never the pick’s colour');
    assert(/nx-hollow/.test(m.html) && /Still checking, 40% done/.test(m.head) && !/Final/.test(m.head), m.head);
  }
});

test('v141 fight: a double battle has a half each, no made-up faint chance, and nothing final before the pair is', () => {
  const { run } = nextPage(); run(`var logged, __log, dbl, pair1; ${DBL} NXP.tab = 'coach';`);
  const at = src => JSON.parse(run(`(() => { GL.battle = ${src}; const s = nxSignal(), m = nxFight(s, nxView(s)); return JSON.stringify(Object.assign({}, m, { html: nxFightHTML(m) })); })()`));
  const done = at(`dbl('done', pair1)`), wait = at(`dbl('running')`);
  eq([done.tone, done.halves], ['plain', [{ who: 'Ann', verb: '', name: 'Cut on Geodude' }, { who: 'Bo', verb: 'Switch to', name: 'Cy' }]], 'the checked pair');
  assert(!/to faint|[Rr]isk/.test(done.html), 'no faint chance is known in doubles');
  assert(wait.think && wait.tone === 'wait' && /nx-hollow/.test(wait.html) && /Not final/.test(wait.html), 'the first idea only as an outline');
});

test('v141 fight: a send-in, a wild one, and a turn it can’t read', () => {
  const { run, at } = screenOf();
  run(`GL.enemy = [{ s: 10, lv: 4, hp: 17, maxHp: 17 }]`);
  const wild = c => at(`({ kind: 'wild', started: 1, area: 'Route 2', encOn: true, shiny: false, adv: { catchMoves: ${JSON.stringify(c)} } })`);
  const w = wild([{ name: 'Quick Attack', lo: 30, hi: 36, safe: true }]);
  assert(w.tone !== 'bad' && w.name.length > 2 && !/<|undefined/.test(w.name), JSON.stringify([w.verb, w.name, w.tone]));
  const e = at(`Object.assign(sgl(.1), { adv: { err: 'no team', opts: [] } })`);
  assert(e.tone === 'plain' && !e.risk && e.name, 'no colour for a turn it can’t read: ' + JSON.stringify(e));
  assert(at(`Object.assign(sgl(.1), { adv: null })`).tone === 'plain', 'nor before there is a pick');
});

test('v141 fight: "Fight screen: old" is the panel as it was, and the choice is kept', () => {
  const { run, at, kept } = Object.assign(screenOf(), {});
  assert(at(`sgl(.1, 'done', 'm:84')`), 'on to begin with');
  run(`nxSetLook('old')`); assert(at(`sgl(.1, 'done', 'm:84')`) === null, 'off');
  eq(run(`localStorage.getItem('rrcoach:fight-look')`), 'old', 'kept on the device');
  run(`nxSetLook('new'); NXP.tab = 'boss'`); assert(at(`sgl(.1, 'done', 'm:84')`) === null, 'a planning screen opened mid-battle has its own colours');
  run(`NXP.tab = 'coach'; GL.battle = null; GL.st.phase = 'overworld'`);
  eq(run(`JSON.stringify(nxFight(nxSignal(), { big: '' }))`), 'null', 'only in a battle');
});

test('v141 fight: every move and Pokémon name fits its room, on a phone either way up', () => {
  const { run } = nextPage();
  const bad = JSON.parse(run(`(() => { const W = ${JSON.stringify(require('./sofia.json'))}, width = t => [...t].reduce((n, c) => n + (W[c] || 45), 0), out = [];
    for (const [w, h] of [[340, 150], [250, 90], [230, 46], [300, 40]]) for (const n of new Set([...D.moves.map(m => m.f || m.n), ...D.species.map(s => spName(s.i))])) { if (!n) continue;
      const F = nxFitCall(n, w, h, width);
      if (F.lines.join(' ') !== n || F.lines.some(l => width(l) * F.size / 100 > w)) out.push(n + ' in ' + w + 'x' + h + ' at ' + F.size);
      else if (F.size > 22 && F.lines.length * F.size * .92 > h + 1) out.push(n + ' is too tall'); }
    return JSON.stringify(out); })()`));
  assert(!bad.length, bad.length + ': ' + bad.slice(0, 5).join('; '));
});

test('v141 fight: it says the same pick as the panel did, for every move and Pokémon', () => {
  const { run } = screenOf();
  const bad = JSON.parse(run(`(() => { const out = []; let n = 0; const all = [...D.moves.map(m => 'Use ' + (m.f || m.n)), ...D.moves.slice(0, 40).map(m => 'Use Z-' + m.n + ' (your Z-Move)'), ...D.species.map(s => 'Switch to ' + spName(s.i))];
    for (const label of all) { const B = GL.battle = sgl(.2, 'done', 'm:84'); B.adv.opts[0].label = label; B.check.res.pick.label = B.check.res.list[0].label = label;
      const s = nxSignal(), v = nxView(s), m = nxFight(s, v); n++;
      if (![m.name, m.verb + ' ' + m.name].includes(nxPlain(v.big).replace(/ \\(your Z-Move\\)$/, ''))) out.push([nxPlain(v.big), m.verb, m.name]); if (!label.includes(m.name)) out.push([label, m.name]); }
    return JSON.stringify({ n, out: out.slice(0, 4), bad: out.length }); })()`));
  assert(bad.n > 1500 && !bad.bad, JSON.stringify(bad));
});

test('v141 fight: a hard turn’s warning (the Coach’s own words) says once what the screen shows already, and no more is lost', () => {
  const { at } = screenOf();
  const m = at(`sgl(.52, 'done', 'm:84')`);
  assert(/^Planned loss, the cheapest choice\. Staying wins 90%, switching 90%\.$/.test(m.why), 'a planned loss: ' + m.why);
  assert(/^If not that: switch to Rattata/.test(m.alt) && /52% to faint/.test(m.risk), 'with the rest beside it');
  // asleep, lost, and every line loses: the longest there is
  const long = at(`(() => { const B = sgl(.97, 'done', 'm:84'); Object.assign(B.adv, { me: { name: 'Pikachu', asleep: 2 }, sleepWhy: 'switching only sends Rattata into a hit (88% it faints), so staying in costs least', lost: { save: 'Pidgey' } }); for (const x of B.check.res.list) x.pWin = .01; return B; })()`);
  eq(long.why, 'Pikachu is asleep (2 more turns) and can’t move. Pikachu faints whatever you pick, and switching only loses a second one. Keep Pidgey for after. From here every line likely loses the battle: hit as hard as you can, or reset', 'the advice stays');
  assert(!long.alt, 'no other way out named when there is none');
  // asleep and staying in, not lost: whole
  const slp = at(`(() => { const B = sgl(.1, 'done', 'm:84'); Object.assign(B.adv, { me: { name: 'Pikachu', asleep: 2 }, sleepWhy: 'a switch costs more here, so staying in costs least' }); return B; })()`);
  eq(slp.why, 'Pikachu is asleep (2 more turns) and can’t move: a switch costs more here, so staying in costs least', 'a reason given once is kept');
});

test('v141 fight: the words give way step by step, only as far as the pick needs', () => {
  const { run } = nextPage();
  eq(JSON.parse(run(`JSON.stringify([[90, 0, 0, 0, 0], [30, 41, 0, 0, 0], [-20, 5, 36, 60, 80], [-20, 0, 9, 31, 40], [-90, -40, 0, 9, 20]].map(r => nxTight(k => r[k])))`)), [0, 1, 2, 3, 4], 'the first step with room');
  // what each step drops is never the pick, the risk, the warning or the way out
  const css = fs.readFileSync(path.join(__dirname, '../app/next/next.css'), 'utf8'), gone = css.split('\n').filter(l => /data-tight/.test(l) && /display: none/.test(l)).join(' ');
  assert(gone && !/nx-(call|risk|alt|why)/.test(gone), gone);
});

test('v141 fight: folded away, the pick still has its risk in words', () => {
  const { run } = screenOf();
  const line = src => run(`(() => { GL.battle = ${src}; const s = nxSignal(); return nxFoldLine(nxFight(s, nxView(s))); })()`);
  eq(line(`sgl(.52, 'done', 'm:84')`), 'Thunder Shock. High risk: 52% to faint', 'a move');
  eq(line(`sgl(.52, 'done', 's:1')`), 'Switch to Rattata. Low risk: 2% to faint', 'a switch');
  assert(/^Not final: Switch to Rattata$/.test(line(`sgl(.5, 'running', 's:1')`)), 'no risk claimed before the pick is final');
  run(`var logged, __log, dbl, pair1; ${DBL}`);
  eq(line(`dbl('done', pair1)`), 'Ann: Cut on Geodude, Bo: switch to Cy', 'a double battle');
  assert(/hidden \? \(fs \? esc\(nxFoldLine\(fs\)\)/i.test(fs.readFileSync(path.join(__dirname, '../app/next/panel.js'), 'utf8')), 'and the panel shows it');
});

test('v141 doubles: a pick kept while the check still runs is called final once, with no "still playing it out" under it', () => {
  const { run } = nextPage(); run(`var logged, __log, dbl, pair1; ${DBL} NXP.tab = 'coach';`);
  const at = src => JSON.parse(run(`(() => { GL.battle = ${src}; const s = nxSignal(), v = nxView(s), m = nxFight(s, v); return JSON.stringify({ head: m.head, think: m.think, text: m.lines.join(' '), sub: v.sub }); })()`));
  const early = at(`(() => { const B = dbl('running', null, 5000); B.check.lead = pair1; return B; })()`);
  assert(/Still checking/.test(early.head) && early.think && /Playing the battle out/.test(early.text), JSON.stringify(early));
  const late = at(`(() => { const B = dbl('running', null, 9000); B.check.lead = pair1; return B; })()`);
  assert(/Final pick/.test(late.head) && !late.think && /Picked with the check 40% done\. It won’t change this turn\./.test(late.text) && !/Playing the battle out/.test(late.text + late.sub), JSON.stringify(late));
  const none = at(`dbl('running', null, 15000)`);
  assert(/Final pick/.test(none.head) && /ran out of time, so this is the Coach’s first idea\. It won’t change/.test(none.text), JSON.stringify(none));
});

test('v141 doubles: a long pick breaks before its target, never inside the move', () => {
  const { run } = nextPage();
  const W = JSON.stringify(require('./sofia.json')), at = (t, w, h) => JSON.parse(run(`(() => { const W = ${W}; return JSON.stringify(nxFitCall(${JSON.stringify(t)}, ${w}, ${h}, t => [...t].reduce((n, c) => n + (W[c] || 45), 0))); })()`)).lines;
  eq(at('Thunder Punch on Omanyte', 250, 120), ['Thunder Punch', 'on Omanyte'], 'two lines');
  eq(at('Thunder Punch on Omanyte', 380, 40), ['Thunder Punch on Omanyte'], 'one where it fits');
  for (const w of [180, 240, 300, 380]) for (const h of [30, 60, 90, 140]) assert(/^(Thunder Punch on Omanyte|Thunder Punch\|on Omanyte)$/.test(at('Thunder Punch on Omanyte', w, h).join('|')), w + 'x' + h);
});

test('v141 fight: the pad’s keys stand out on every colour of the panel (3 to 1), pressed or not', () => {
  const css = fs.readFileSync(path.join(__dirname, '../app/next/next.css'), 'utf8');
  const lum = h => { const x = h.length === 4 ? [...h.slice(1)].map(c => c + c) : h.slice(1).match(/../g); const [r, g, b] = x.map(c => { const v = parseInt(c, 16) / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const base = /\.play\.nx-fs-on \{ --fs-bg: (#\w+); --fs-ink: (#\w+); --fs-key: (#\w+); \}/.exec(css), tones = [...css.matchAll(/data-nx-tone="(\w+)"\] \{([^}]*)\}/g)];
  assert(tones.length === 6, 'six tones and the plain one');
  for (const [name, bg, ink, key] of [['plain', ...base.slice(1)], ...tones.map(([, n, b]) => { const g = k => (new RegExp(`--fs-${k}: (#\\w+)`).exec(b) || [])[1]; return [n, g('bg'), g('ink') || base[2], g('key')]; })]) {
    assert(ratio(ink, bg) >= 4.5 && ratio(ink, key) >= 4.5, `${name}: words ${ratio(ink, bg).toFixed(1)}, on a key ${ratio(ink, key).toFixed(1)}`);
  }
  assert(/--pad-edge: var\(--fs-ink\)/.test(css) && /--pad-on: var\(--fs-ink\); --pad-on-ink: var\(--fs-bg\)/.test(css), 'the outline and a pressed key are the ink');
});

test('v141 fight: folded, nothing reaches past the box (it faded the line out)', () => {
  const css = fs.readFileSync(path.join(__dirname, '../app/next/next.css'), 'utf8');
  const px = (re, what) => { const m = re.exec(css); assert(m, what); return +m[1]; };
  const pad = px(/\.nx-folded\.nx-fs-on \.nx-box \{ padding-block: (\d+)px; \}/, 'its padding'), out = px(/\.nx-folded\.nx-fs-on \.nx-head::before \{ inset: -(\d+)px/, 'its target'), h = px(/\.nx-folded\.nx-fs-on \.nx-head \{ min-height: (\d+)px; \}/, 'its line');
  assert(out <= pad && h >= 32, JSON.stringify({ pad, out, h }));
});
