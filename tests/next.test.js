// The Coach's layout (app/index.html since v50; built as next.html, Phase 1 item 5) and the old layout kept beside it
// until 2026-12-26 (app/old.html). These checks keep the two in step (the same scripts in the same order, the same
// styles), check the links between them, and check the one game-state signal: made-up game states give the right panel
// mode, the panel's big line stays short, and the panel pops only for what matters.
const fs = require('fs'), path = require('path'), vm = require('vm');
const C = require('@smogon/calc');
const { test, assert } = require('./lib');
const { baseCss, file: BASE_CSS } = require('../tools/next_css.js');
const APP = path.join(__dirname, '..', 'app');
const read = f => fs.readFileSync(path.join(APP, f), 'utf8');
const localScripts = html => [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));
const DECL = /^ {2}(?:async )?(?:function\*? |const |let |var )([A-Za-z_$][\w$]*)/gm;

test('next: index.html loads the old layout’s scripts in the same order, its own just before the boot', () => {
  const old = localScripts(read('old.html')), now = localScripts(read('index.html'));
  const own = now.filter(s => s.startsWith('next/'));
  assert(JSON.stringify(now.filter(s => !s.startsWith('next/'))) === JSON.stringify(old), 'the same scripts in the same order:\n' + now.join(', '));
  const onDisk = fs.readdirSync(path.join(APP, 'next')).filter(f => f.endsWith('.js')).map(f => 'next/' + f);
  assert(own.length === onDisk.length && onDisk.every(f => own.includes(f)), 'every next/ script is loaded: ' + own.join(', '));
  const runs = now.indexOf('coach/runs.js'), first = now.indexOf(own[0]);
  assert(runs === now.length - 1 && first === runs - own.length && now.slice(first, runs).every(s => s.startsWith('next/')), 'next/ scripts sit right before coach/runs.js (the boot): ' + now.join(', '));
  // the CDN scripts (the damage calculator) are the same too
  const cdn = h => [...h.matchAll(/<script src="(https?:[^"]+)"><\/script>/g)].map(m => m[1]).join(' ');
  assert(cdn(read('index.html')) === cdn(read('old.html')), 'the same damage calculator');
});

test('next: the switch (v50): both layouts are whole documents and link to each other; next.html sends on', () => {
  for (const f of ['index.html', 'old.html', 'next.html']) {
    const h = read(f);
    assert(/^<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">/.test(h) && /<\/body>\n<\/html>\n$/.test(h), f + ' is a complete document');
    assert(/<title>Radical Red Nuzlocke Coach<\/title>\n<meta name="claude:search" content="[^"<>]{40,600}">/.test(h), f + ' has its title and search line');
  }
  assert(/<a class="menu-link" href="index.html">Use the new layout<\/a>/.test(read('old.html')), 'the old layout links back');
  assert(!/href="next\.html"/.test(read('old.html') + read('index.html')), 'nothing links to next.html any more');
  assert(/location\.replace\('index\.html'\)/.test(read('next.html')) && /<a href="index\.html">/.test(read('next.html')), 'next.html sends an old tab on to index.html');
  // the ☰ menu's link to the old layout: through Dec 26, then gone
  const shell = read('next/shell.js');
  const until = shell.match(/const NX_OLD_UNTIL = new Date\((\d+), (\d+), (\d+)\)\.getTime\(\);/);
  assert(until && new Date(+until[1], +until[2], +until[3]).toDateString() === new Date(2026, 11, 27).toDateString(), 'the old layout stays in the menu through 2026-12-26');
  const link = new Function('Date', shell.match(/const nxOldLink = ([^\n]+);/)[1].replace(/^\(\) => /, 'const NX_OLD_UNTIL = ' + new Date(2026, 11, 27).getTime() + '; return '));
  const at = t => Object.assign(function () {}, { now: () => t });
  assert(/href="old\.html"/.test(link(at(new Date(2026, 11, 20).getTime()))), 'shown on Dec 20');
  assert(link(at(new Date(2026, 11, 27, 0, 0, 1).getTime())) === '', 'gone from Dec 27');
});

test('next: base.css is the old layout’s styles, copied (run node tools/next_css.js after changing old.html)', () => {
  assert(fs.readFileSync(BASE_CSS, 'utf8') === baseCss(), 'app/next/base.css is out of date');
  assert(!/url\((?!\.\.\/|data:|https?:)/.test(fs.readFileSync(BASE_CSS, 'utf8')), 'image paths reach up out of app/next/');
  // the new layout's own classes start nx-, so they can't meet one of the old page's (its .pop is a damage number)
  assert(!/\.nx-/.test(fs.readFileSync(BASE_CSS, 'utf8')), 'the old styles have no nx- classes');
  for (const f of fs.readdirSync(path.join(APP, 'next')).filter(f => f.endsWith('.js')))
    for (const m of read('next/' + f).matchAll(/classList\.(?:add|remove|toggle)\(([^)]*)\)/g))
      for (const q of m[1].matchAll(/'([^']*)'/g)) assert(q[1].startsWith('nx-'), `next/${f} sets the class "${q[1]}": start it nx-`);
});

/** The page's scripts in one shared scope, with the game data loaded as boot() would and a stand-in for the page. */
function nextPage() {
  const files = localScripts(read('index.html')).filter(s => s.startsWith('coach/') || s.startsWith('next/'));
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any), set: () => true, apply: () => any, construct: () => any });
  const box = { console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    document: any, navigator: any, location: any, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, sessionStorage: any, matchMedia: any,
    fetch: () => new Promise(() => {}), getComputedStyle: any, performance: any, history: any, screen: any, innerWidth: 400, innerHeight: 800, devicePixelRatio: 3, CSS: any,
    addEventListener: () => {}, removeEventListener: () => {}, MutationObserver: any,
    __D: JSON.parse(read('rrdata.json')), __C: C, __req: require, __APP: APP };
  box.window = box; box.self = box; box.globalThis = box;
  const ctx = vm.createContext(box);
  const declared = new Map();
  for (const f of files) {
    const src = read(f);
    for (const m of src.matchAll(DECL)) {
      assert(!declared.has(m[1]) || declared.get(m[1]) === f, `${m[1]} is declared in ${declared.get(m[1])} and ${f}`);
      declared.set(m[1], f);
    }
    if (f.startsWith('next/')) assert([...src.matchAll(DECL)].every(m => /^(nx|NX)/.test(m[1])), `${f}: its top-level names start nx`);
    vm.runInContext(src, ctx, { filename: f });
  }
  vm.runInContext(`D = __D;
    E = __req(__APP + '/engine.js')(__C, D); SIM = __req(__APP + '/sim.js')(E); ADV = __req(__APP + '/advice.js')(E, SIM);
    FLOW = __req(__APP + '/flow.js')(D); SR = __req(__APP + '/save.js')(D); LIVE = __req(__APP + '/live.js')(D, SR); addRouteTrainers();
    PLAY = { inGame: true, speed: 1, overlay() {} };
    GL.st = { phase: 'overworld', balls: 5 };`, ctx);
  const run = code => vm.runInContext(code, ctx);
  return { run, ctx };
}
const words = html => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, 'x').split(/\s+/).filter(w => w && !/^[·:–—]$/.test(w)).length;

test('next: the signal follows the game: the right panel mode for each made-up state, the big line short', () => {
  const { run } = nextPage();
  const at = (area, extra) => run(`(() => {
    GL.area = ${JSON.stringify(area)}; GL.inArea = !!GL.area; GL.battle = null; GL.ask = null; GL.learn = null; GL.natureTalk = null;
    ${extra || ''}
    const s = nxSignal(), v = nxView(s); return { mode: s.mode, key: s.key, rank: s.rank, danger: !!s.danger, big: v.big, head: v.head, ico: v.ico, act: v.act || '', mark: v.mark, tone: v.tone || '' };
  })()`);
  const seen = [];
  const check = (what, area, extra, mode) => {
    const r = at(area, extra);
    assert(r.mode === mode, `${what}: ${mode}, got ${r.mode} (${r.key})`);
    assert(words(r.big) <= 9, `${what}: the big line is short: "${r.big}"`);
    assert(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(r.ico + r.head + r.big), `${what}: no emoji: ${r.ico}`);
    seen.push(r); return r;
  };
  run(`GL.party = [{ pid: 1, s: ${run(`D.species.find(x => x.n === 'Pikachu').i`)}, lv: 6, hp: 20, maxHp: 22, status: '' }];`);
  check('no game up', null, `PLAY.inGame = false;`, 'start');
  run('PLAY.inGame = true;');
  check('the title screen', null, `GL.st = { phase: 'title' };`, 'title');
  check('the game’s opening, before the world', null, `GL.st = { phase: 'other' }; GL.party = [];`, 'title');
  run(`GL.party = [{ pid: 1, s: D.species.find(x => x.n === 'Pikachu').i, lv: 6, hp: 20, maxHp: 22, status: '' }];`);
  check('walking in a town', 'Pallet Town', `GL.st = { phase: 'overworld', balls: 5 };`, 'walk');
  const route = check('a new route with Poké Balls', 'Route 1', `GL.st = { phase: 'overworld', balls: 5 };`, 'route');
  assert(/I missed it/.test(route.act), 'a new route offers "I missed it": ' + route.act);
  check('a new route before Poké Balls', 'Route 1', `GL.st = { phase: 'overworld', balls: 0 };`, 'walk');
  run(`S.run.enc['Route 1'] = { s: 1, r: 'caught' };`);
  check('a route whose encounter is done', 'Route 1', `GL.st = { phase: 'overworld', balls: 5 };`, 'walk');
  const boss = check('where a boss waits', 'Route 22', '', 'boss');
  assert(/Full plan/.test(boss.act), 'a boss offers the full plan: ' + boss.act);
  // with a plan in: the same win chance, lead and checklist as the old page's boss box (checklist item 2)
  const same = run(`(() => {
    const keep = { roster: S.roster, planNowFor };
    const pika = D.species.find(x => x.n === 'Pikachu').i, bulba = D.species.find(x => x.n === 'Bulbasaur').i;
    S.roster = [{ key: 'a', s: pika, lv: 6, pid: 1, box: 'party' }, { key: 'b', s: bulba, lv: 6, pid: 2, box: 'pc' }];
    const res = { odds: { pWin: 0.42, pNoLoss: 0.2, causes: { 'Spearow: Peck': 5, 'Rattata: Bite': 2 } }, lineup: [1, 0], lead: 1,
      roster: [{ key: 'a' }, { key: 'b' }], grid: [[], []], setupBy: {}, sources: {}, before: {} };
    planNowFor = () => res;
    try {
      const s = nxSignal(), v = nxView(s), old = bossBlock(s.fight, true), txt = h => String(h).replace(/<[^>]+>/g, '');
      const out = { mode: s.mode, body: v.body, big: v.big, sub: v.sub, warn: v.warn, items: [...v.body.matchAll(/<li[^>]*>.*?<\\/span><span>(.*?)<\\/span><\\/li>/g)].map(m => txt(m[1])),
        oldItems: prepItems(res).map(x => txt(x.txt)), old: txt(old), act: v.act };
      // (v103) planned with the longer search: no second "Think harder"
      res.harder = true; out.actHarder = nxView(nxSignal()).act; out.oldHarder = txt(bossBlock(s.fight, true));
      return out;
    } finally { S.roster = keep.roster; planNowFor = keep.planNowFor; }
  })()`);
  assert(/First: /.test(same.warn + same.body), 'under 75% it always says what to fix first: ' + same.warn);
  assert(same.mode === 'boss', 'still the boss with a plan in: ' + same.mode);
  assert(same.big === 'Don’t fight yet: you win 42%' && same.old.includes('you win 42%'), `same win chance: "${same.big}" / old "${same.old.slice(0, 80)}"`);
  assert(/Lead with Bulbasaur/.test(same.sub) && /Lead with Bulbasaur/.test(same.old), `same lead: "${same.sub}"`);
  assert(same.items.length && JSON.stringify(same.items) === JSON.stringify(same.oldItems), `same checklist: ${JSON.stringify(same.items)} / ${JSON.stringify(same.oldItems)}`);
  assert(/Peck/.test(same.warn) && /Peck/.test(same.old), `same warning for low odds: "${same.warn}"`);
  // (v103) a plan that still loses Pokémon offers the longer search, once
  assert(/data-pc="harder"[^>]*>Think harder</.test(same.act) && /Think harder/.test(same.old), 'Think harder on offer: ' + same.act);
  assert(!/Think harder/.test(same.actHarder) && !/Think harder/.test(same.oldHarder), 'not again after it: ' + same.actHarder);
  const name = run(`D.bosses[${run(`bossesHere('Route 22')[0].i`)}].n`);
  run(`S.run.beaten.push(...bossesHere('Route 22').map(b => b.i));`);
  assert(at('Route 22').mode !== 'boss' || !at('Route 22').head.includes(name), 'a beaten boss is no longer the subject');
  // a trainer battle: death risk first, and danger pops
  const foe = run(`D.species.find(x => x.n === 'Geodude').i`);
  const battle = (risk) => `GL.st = { phase: 'battle' }; GL.enemy = [{ s: ${foe}, lv: 7, hp: 20, maxHp: 20 }];
    GL.battle = { kind: 'trainer', started: 1, turn: 2, t: null, adv: { opts: [{ type: 'move', id: 1, label: 'Use Thunder Shock', risk: ${risk}, dmg: { lo: 20, hi: 24, pKO: 0, none: false } }], me: { name: 'Pikachu' }, predName: 'Tackle', predAlts: [] } };`;
  const safe = check('a trainer battle, safe', 'Route 3', battle(0.01), 'battle');
  assert(!safe.danger, 'a safe turn is not danger');
  const risky = check('a trainer battle, risky', 'Route 3', battle(0.5), 'battle');
  assert(risky.danger, 'a 50% faint risk is danger');
  assert(safe.tone !== 'fight' && risky.tone === 'fight', `only danger turns the box red: ${safe.tone} / ${risky.tone}`);
  assert(safe.mark === 1, 'the pick (a move) is marked on the game’s move menu: ' + safe.mark);
  check('a wild Pokémon', 'Route 3', `GL.st = { phase: 'battle' }; GL.enemy = [{ s: ${foe}, lv: 5, hp: 18, maxHp: 18 }]; GL.battle = { kind: 'wild', started: 2, area: 'Route 3', adv: null };`, 'wild');
  // a move on offer, then the Coach's question: each outranks what came before
  const learn = check('a new move on offer', 'Route 3', `GL.learn = { pid: 1, id: 85, s: GL.party[0].s, who: 'Pikachu', stage: 'ask', adv: null, done: null };`, 'learn');
  const ask = check('the Coach asks', 'Route 3', `GL.ask = { kind: 'match', html: 'Log this game into your run?', buttons: [['yes', 'Yes', true], ['no', 'No']] };`, 'ask');
  assert(ask.rank > learn.rank && learn.rank > risky.rank && risky.rank > boss.rank && boss.rank > route.rank && route.rank > seen[3].rank, 'ask > learn > battle > boss > route > walk');
});

test('next: a boss of a later milestone is not the subject yet, in either difficulty', () => {
  const { run } = nextPage();
  run(`window.createFlow = __req(__APP + '/flow.js');`);
  for (const mode of ['hardcore', 'normal']) {
    const r = run(`(() => { S.run.mode = ${JSON.stringify(mode)}; syncMode(); const b = nxBossHere(D.areas.find(a => a.n === 'Cerulean City')); return b ? b.n + ' (milestone ' + b.mi + ')' : null; })()`);
    assert(r === null, `${mode}, no badges yet, in Cerulean City: no boss is up, got ${r}`);
  }
});

test('next: the panel pops only for what matters', () => {
  const { run } = nextPage();
  const kind = (prev, sig, bigChanged) => run(`nxPopKind(${JSON.stringify(prev)}, Object.assign({ rank: NX_RANK[${JSON.stringify(sig.mode)}] }, ${JSON.stringify(sig)}), ${!!bigChanged})`);
  assert(kind(null, { mode: 'walk', key: 'walk:Route 1' }) === '', 'quiet when the game starts');
  assert(kind({ key: 'route:Route 1' }, { mode: 'walk', key: 'walk:Route 1' }) === '', 'quiet stepping down to walking');
  assert(kind({ key: 'walk:Route 1' }, { mode: 'walk', key: 'walk:Route 2' }) === '', 'quiet walking into another area');
  assert(kind({ key: 'walk:Route 1' }, { mode: 'route', key: 'route:Route 2' }) === 'pop', 'a new route with an open encounter pops');
  assert(kind({ key: 'walk:Route 22' }, { mode: 'boss', key: 'boss:1' }) === 'pop', 'a boss pops');
  assert(kind({ key: 'walk:Route 3' }, { mode: 'battle', key: 'battle:9', urgent: true }) === 'pop', 'a battle pops');
  assert(kind({ key: 'battle:9' }, { mode: 'battle', key: 'battle:9', urgent: true }, false) === '', 'the same turn stays quiet');
  assert(kind({ key: 'battle:9' }, { mode: 'battle', key: 'battle:9', urgent: true }, true) === 'bob', 'a new pick in the same battle only bobs the cursor');
  assert(kind({ key: 'battle:9', danger: false }, { mode: 'battle', key: 'battle:9', danger: true }, false) === 'pop', 'danger appearing pops');
  assert(kind({ key: 'battle:9', danger: true }, { mode: 'battle', key: 'battle:9', danger: true }, true) === 'bob', 'danger that stays doesn’t pop again');
  assert(kind({ key: 'boss:1' }, { mode: 'boss', key: 'boss:1' }, true) === '', 'a plan coming in stays quiet');
});

test('next: the play screen (v51): planning tabs in the panel with the game running, and the left pad always shown', () => {
  const panel = read('next/panel.js'), shell = read('next/shell.js'), css = read('next/next.css');
  const tabs = (panel.match(/const NX_TABS = (\[.*\]);/) || [])[1];
  assert(tabs, 'NX_TABS is in panel.js');
  const keys = JSON.parse(tabs.replace(/'/g, '"')).map(t => t[0]);
  // Now, the next step, the boss planner, the route catches, the party and cap: all on the play screen
  for (const k of ['coach', 'run', 'fight', 'areas', 'team']) assert(keys.includes(k), 'a tab for ' + k);
  // in the game, a planning screen draws in the panel and never holds the game (no nxOpenPage on that path)
  const render = (shell.match(/render\(scr\) \{[\s\S]*?\n {4}\},/) || [''])[0];
  assert(/PLAY && PLAY\.inGame && nxIsTab\(scr\)\) \{ nxClosePage\(\); nxTab\(scr\); return; \}/.test(render), 'in the game, tabs draw in the panel:\n' + render);
  assert(!/nxHold|PLAY\.hold/.test((panel.match(/function nxTab\([\s\S]*?\n {2}\}\n/) || [''])[0]), 'a tab never pauses the game');
  // the left pad (sideways over the game) is never faded out or hidden
  const left = css.split('\n').filter(l => /\.pad-half\.left/.test(l)).join('\n');
  assert(!/opacity:\s*0[;\s}]|visibility:\s*hidden|display:\s*none/.test(left), 'the left pad is never hidden:\n' + left);
  assert(!/nx-touch|nx-hint/.test(css + shell), 'no show-on-touch classes are left');
});

test('next (v108): the tower Marowak is a fight to plan: in your way on the tower until beaten, at Lv 58 with +1 in every stat', async () => {
  const { run } = nextPage();
  const mw = JSON.parse(run(`JSON.stringify(D.bosses.find(b => b.id === 'tower-marowak') || null)`));
  assert(mw && mw.route && mw.way && mw.areas.join() === 'Pokémon Tower' && mw.scripted && mw.i === run('D.bosses.length') - 1, 'in the fight list, after the trainers: ' + JSON.stringify(mw));
  assert(mw.i > run('D.routeStart') && run(`D.bosses.filter(b => b.id === 'tower-marowak').length`) === 1, 'once, among the route fights');
  // their team as the game has it, at any cap: Lv 58, its moves and item, +1 in every stat (so the matchups see it)
  const t = JSON.parse(run(`JSON.stringify(E.bossTeam(${mw.i}, 50))`));
  assert(t.length === 1 && t[0].s === 1039 && t[0].lv === 58 && t[0].ab === 'Bone Zone' && run(`E.itemName(${t[0].it})`) === 'Thick Club', 'Marowak-Alola Lv 58 with a Thick Club: ' + JSON.stringify(t[0]));
  assert(t[0].mv.map(id => run(`E.mv(${id}).f`)).join() === 'Bonemerang,Shadow Bone,Fire Punch,Thunder Punch' && run(`E.maxHP(${JSON.stringify(t[0])})`) === 192, 'its moves and 192 HP');
  assert(['atk', 'def', 'spa', 'spd', 'spe'].every(k => t[0].boosts[k] === 1), 'boosted: ' + JSON.stringify(t[0].boosts));
  // in your way on the tower at the cap you meet it (56), not before you could be there, gone once beaten
  run(`capNow = () => 56; S.run.tr = {}`);
  const ids = cap => JSON.parse(run(`capNow = () => ${cap}; JSON.stringify(wayIn('Pokémon Tower').map(b => b.id))`));
  assert(ids(56).includes('tower-marowak'), 'in the way at cap 56: ' + ids(56));
  assert(!ids(40).includes('tower-marowak'), 'not at cap 40');
  run(`S.run.tr = { 'tower-marowak': 'won' }`);
  assert(!ids(56).includes('tower-marowak'), 'gone once beaten');
  // (v116) its card says it battles with the basic AI
  const card = run(`bossBlock(D.bosses[${mw.i}], true)`).replace(/<[^>]+>/g, '');
  assert(/top of the tower/.test(card) && /basic AI/.test(card) && !/smart AI/.test(card), 'the card: ' + card);
  // the battle starts with it boosted, and the plan plays it out
  const { SIM, mon } = require('./lib');
  const st = SIM.newBattle([mon('Gyarados', 56)], t, { record: true });
  assert(['atk', 'def', 'spa', 'spd', 'spe'].every(k => st.a.team[0].boosts[k] === 1) && st.p.team[0].boosts.atk === 0, 'boosted from the first turn, yours not');
  const mine = [mon('Gyarados', 56, { moves: ['Waterfall', 'Crunch', 'Dragon Dance', 'Earthquake'] }), mon('Snorlax', 56, { moves: ['Body Slam', 'Crunch', 'Earthquake', 'Rest'] })];
  const r = await SIM.planFight(mine, t, { screenRuns: 4, leadRuns: 6, finalRuns: 20 });
  assert(r.odds.runs === 20 && r.lineup.length === 2 && r.script && r.script.turns.length, 'planned: ' + JSON.stringify(r.odds && r.odds.pWin));
});

test('next (v116): the tower Marowak runs the game\'s basic AI, and its Bonemerang gets through an Air Balloon, Levitate, a Flying type and Sturdy', () => {
  const { run } = nextPage();
  const mw = JSON.parse(run(`JSON.stringify(D.bosses.find(b => b.id === 'tower-marowak') || null)`));
  const t = JSON.parse(run(`JSON.stringify(E.bossTeam(${mw.i}, 56))`));
  assert(mw.ai === 1 && t[0].ai === 1, 'AI flags 1, as the game gives a scripted wild battle: ' + mw.ai + ', ' + t[0].ai);
  const { SIM, E, mon, mid } = require('./lib');
  // Bone Zone: the game's own damage code (tools/game_damage.py) gives these rolls a hit, both hits here
  const plain = Object.assign({}, t[0]);
  delete plain.boosts; delete plain.startBoosts;
  const bone = (def, lo, hi) => { const r = E.rawRolls(plain, def, mid('Bonemerang'), {}).rolls; return r[0] === 2 * lo && r[r.length - 1] === 2 * hi; };
  assert(bone(mon('Aggron', 56, { ability: 'Sturdy', item: 'Air Balloon' }), 91, 108), 'through an Air Balloon');
  assert(bone(mon('Bronzong', 56, { ability: 'Levitate' }), 66, 78), 'through Levitate');
  assert(bone(mon('Skarmory', 56, { ability: 'Sturdy' }), 57, 68), 'into a Flying type, super effective on its Steel');
  const race = E.matchup(mon('Aggron', 56, { ability: 'Sturdy', item: 'Air Balloon', moves: ['Iron Head', 'Head Smash'] }), t[0], { weather: null });
  assert(race.threat && race.threat.moveName === 'Bonemerang' && race.risk > 0.99, 'the race against it: ' + (race.threat && race.threat.moveName) + ' ' + race.risk);
  // its move scores, as the game's AI gives them (tools/game_ai.py with the battle's type, 0x20000): on about half the
  // turns +7 for each knockout move (two hits get through Sturdy), else +2 for its strongest; on the others all 100
  const scores = (foe, hpf, rng, ai) => {
    const st = SIM.newBattle([foe], [Object.assign({}, t[0], ai ? { ai } : {})], {});
    st.p.team[0].hp = Math.max(1, Math.round(st.p.team[0].maxHp * hpf));
    st.turn = 2;
    return SIM.bossPolicy({ noSwitch: true }).choose(st, 'a', rng, true, true).scores.map(s => s.score).join();
  };
  const skarm = () => mon('Skarmory', 56, { ability: 'Sturdy', moves: ['Brave Bird', 'Iron Head', 'Roost', 'Spikes'] });
  const kill = SIM.expectedDice(), calm = () => 0.9;
  assert(scores(skarm(), 1, kill) === '107,100,100,100', 'Skarmory: ' + scores(skarm(), 1, kill));
  assert(scores(skarm(), 1, calm) === '100,100,100,100', 'the other turns: ' + scores(skarm(), 1, calm));
  assert(scores(mon('Aggron', 56, { ability: 'Sturdy', item: 'Air Balloon', moves: ['Iron Head', 'Head Smash', 'Earthquake', 'Rock Polish'] }), 1, kill) === '107,100,100,100', 'Aggron');
  assert(scores(mon('Bronzong', 56, { ability: 'Levitate', moves: ['Gyro Ball', 'Earthquake', 'Trick Room', 'Stealth Rock'] }), 1, kill) === '107,107,107,100', 'Bronzong');
  assert(scores(mon('Snorlax', 56, { moves: ['Body Slam', 'Crunch', 'Earthquake', 'Curse'] }), 1, kill) === '100,102,100,100', 'Snorlax: Shadow Bone strongest');
  assert(scores(mon('Snorlax', 56, { moves: ['Body Slam', 'Crunch', 'Earthquake', 'Curse'] }), 0.4, kill) === '107,107,107,107', 'Snorlax at 40%');
  // a trainer's smart AI on the same: +9 for the knockout, nothing for Fire Punch (one short of Sturdy, it isn't the strongest)
  assert(scores(skarm(), 1, kill, 7) === '109,100,100,100', 'smart AI: ' + scores(skarm(), 1, kill, 7));
});

test('next (v112): upright, a drag bar over the panel sets its size, kept on the device; none sideways or on a big screen', () => {
  const panel = read('next/panel.js'), css = read('next/next.css');
  // the size's bounds: 0.6 unless set, 0.3 to 0.75, anything else the usual size
  const NX_SIZE = eval('(' + (panel.match(/const NX_SIZE = (\{[^}]*\});/) || [])[1] + ')');
  const nxSizeOf = eval((panel.match(/const nxSizeOf = (v => \{[^\n]*\});/) || [])[1]);
  assert(NX_SIZE && NX_SIZE.def === 0.6 && NX_SIZE.min === 0.3 && NX_SIZE.max === 0.75, 'bounds ' + JSON.stringify(NX_SIZE));
  assert(nxSizeOf(null) === 0.6 && nxSizeOf('junk') === 0.6 && nxSizeOf('0.65') === 0.65 && nxSizeOf(2) === 0.75 && nxSizeOf(0.1) === 0.3, 'nxSizeOf clamps');
  // the bar is made with the panel, a separator people can move with the keys; the size is kept under its own key
  assert(/<button class="nx-grip" role="separator" aria-orientation="horizontal"/.test(panel), 'the bar is in the panel');
  assert(/localStorage\.setItem\(NX_SIZE_KEY/.test(panel) && /NX_SIZE_KEY = 'rrcoach:next-panel'/.test(panel), 'the size is kept on the device');
  assert(/ArrowUp/.test(panel) && /setPointerCapture/.test(panel), 'keys and a drag move it');
  // upright the game's width gives the panel its share; folded away the old 190 px; sideways and on a big screen no bar
  assert(/\.play\.ingame \.play-screen \{ width: min\(100%, calc\(\(var\(--av\) - max\(190px, var\(--av\) \* var\(--coach\)\)\) \* 1\.5\)\)/.test(css), 'upright the panel takes its share');
  assert(/\.nx-folded \.nx-grip \{ display: none; \}/.test(css), 'no bar while folded');
  const side = css.slice(css.indexOf('@media (orientation: landscape) and (pointer: coarse)')), big = css.slice(css.indexOf('@media (pointer: fine) and (min-width: 760px)'));
  assert(/\.nx-grip \{ display: none; \}/.test(side.slice(0, side.indexOf('\n}'))) && /\.nx-grip \{ display: none; \}/.test(big.slice(0, big.indexOf('\n}'))), 'no bar sideways or on a big screen');
});

test('next (v113): in a battle the tab row goes while the battle card shows; a planning screen opened mid-battle brings it back', () => {
  const panel = read('next/panel.js'), css = read('next/next.css');
  // the panel follows the game: a battle on (trainer or wild) or not, each time it paints
  assert(/nxFightTabs\(!!GL\.battle\);/.test((panel.match(/function nxPaint\(\) \{[\s\S]*?\n {2}\}\n/) || [''])[0]), 'nxPaint sets the battle class');
  const fight = (panel.match(/function nxFightTabs\(on\) \{[\s\S]*?\n {2}\}\n/) || [''])[0];
  assert(/classList\.toggle\('nx-fight', on\)/.test(fight) && /on && NXP\.tab !== 'coach'[^\n]*go\('coach'\)/.test(fight), 'a battle starting brings Now back:\n' + fight);
  // a planning tab marks itself, and the tabs show again for it
  assert(/classList\.toggle\('nx-tabbed', tabbed\)/.test((panel.match(/function nxTab\(scr\) \{[\s\S]*?\n {2}\}\n/) || [''])[0]), 'nxTab marks a planning tab');
  assert(/\.nx-fight:not\(\.nx-tabbed\) \.nx-tabs \{ display: none; \}/.test(css) && /\.nx-fight:not\(\.nx-tabbed\) \.nx-box \{ grid-row: 1 \/ 3; \}/.test(css), 'no tabs over the battle card, which takes their room');
});

test('next (v114): sideways on a touch screen the panel is about 40% of the width', () => {
  const css = read('next/next.css');
  const side = css.slice(css.indexOf('@media (orientation: landscape) and (pointer: coarse)'));
  const col = (side.match(/--col: clamp\((\d+)px, (\d+)vw, (\d+)px\)/) || []).slice(1).map(Number);
  assert(col.length === 3 && col[1] === 40 && col[0] <= 240 && col[2] >= 480, 'the panel column: ' + col);
  // the game takes what's left: no wider than the height allows, never under the panel
  assert(/--gw: min\(calc\(var\(--gh\) \* 1\.5\), calc\(100vw - var\(--pl\) - var\(--pr\) - 10px - var\(--col\)\)\)/.test(side), 'the game gives up the room');
});

test('next (v118): in a cave the card names the floor you are on, and shows that floor’s own wild Pokémon first', () => {
  const { run } = nextPage();
  const D = JSON.parse(read('rrdata.json'));
  // every area of several maps names each one, no two alike; Mt. Moon's are FireRed's 1F, B1F and B2F (maps 1.1, 1.2, 1.3)
  for (const a of D.areas.filter(x => x.parts.length > 1)) {
    assert(a.parts.every(p => p.f), `${a.n}: every part has a name`);
    assert(new Set(a.parts.map(p => p.f)).size === a.parts.length, `${a.n}: no two parts share a name`);
  }
  const moon = D.areas.find(a => a.n === 'Mt. Moon');
  assert(JSON.stringify(moon.parts.map(p => [p.g, p.m, p.f])) === '[[1,1,"1F"],[1,2,"B1F"],[1,3,"B2F"]]', 'Mt. Moon: ' + JSON.stringify(moon.parts.map(p => [p.g, p.m, p.f])));
  assert(D.areas.filter(x => x.parts.length === 1).every(a => !a.parts[0].f), 'an area of one map has no floor name');
  const txt = h => String(h || '').replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/g, ' ');
  run(`GL.party = [{ pid: 1, s: D.species.find(x => x.n === 'Squirtle').i, lv: 12, hp: 30, maxHp: 30, status: '', nat: 'Hardy', ab: 0, it: null,
      mv: [D.moves.findIndex(m => m && m.f === 'Tackle')], iv: [31, 31, 31, 31, 31, 31], ev: [0, 0, 0, 0, 0, 0] }];
    GL.area = 'Mt. Moon'; GL.inArea = true; GL.battle = null; GL.ask = null; GL.learn = null; GL.natureTalk = null;`);
  const at = n => run(`(() => {
    GL.st = { phase: 'overworld', balls: 5, g: 1, n: ${n} };
    const s = nxSignal(), v = nxView(s), a = nxArea(), C = catchFor(a), o = C.wait || C.pick;
    const mine = partChances(a.parts.find(p => p.m === ${n}), o);
    return { mode: s.mode, head: v.head, body: v.body, sub: v.sub, mine: [...mine.keys()], top: Math.round(Math.max(...mine.values())),
      names: Object.fromEntries([...new Set(a.parts.flatMap(p => [...partChances(p, o).keys()]))].map(sid => [sid, spName(sid)])) };
  })()`);
  const b1 = at(2);
  assert(b1.mode === 'route', 'your first encounter in Mt. Moon is open: ' + b1.mode);
  assert(txt(b1.head) === 'Mt. Moon · B1F · first encounter', 'the card names the floor: ' + txt(b1.head));
  assert(/Each floor has its own Pokémon: these are B1F’s\./.test(b1.body), 'and says each floor has its own: ' + b1.body);
  // the chips: B1F's own species first, with B1F's chances; then the others, each with the floors it's on
  const chips = [...b1.body.matchAll(/<span class="nx-enc( dupe)?"[^>]*>.*?<small><span class="nx-enc-n">([^<]+) <\/span>([^<]*)<\/small><\/span>/g)].map(m => ({ dim: !!m[1], name: m[2], tail: m[3] }));
  assert(chips.length >= 4, 'the encounter chips: ' + chips.length);
  const onB1 = new Set(b1.mine.map(s => b1.names[s]));
  const firstAway = chips.findIndex(c => !onB1.has(c.name));
  assert(chips.slice(0, firstAway < 0 ? chips.length : firstAway).every(c => onB1.has(c.name) && /^\d+%/.test(c.tail)), 'B1F’s own come first, with a chance: ' + JSON.stringify(chips));
  assert(chips.slice(0, firstAway < 0 ? chips.length : firstAway).some(c => +c.tail.match(/^\d+/)[0] === b1.top), 'with B1F’s own chances (its top is ' + b1.top + '%): ' + JSON.stringify(chips));
  if (firstAway >= 0) assert(chips.slice(firstAway).every(c => c.dim && /^(1F|B2F)(, (1F|B2F))?/.test(c.tail)), 'the others are dimmed and say their floors: ' + JSON.stringify(chips.slice(firstAway)));
  // another floor, another list; the walk card names the floor too once the encounter is done
  const b2 = at(3);
  assert(txt(b2.head) === 'Mt. Moon · B2F · first encounter' && /these are B2F’s/.test(b2.body), 'down the ladder: ' + txt(b2.head));
  run(`S.run.enc['Mt. Moon'] = { s: D.species.find(x => x.n === 'Zubat').i, r: 'caught' };`);
  const walk = at(1);
  assert(walk.mode !== 'route' && /^Mt\. Moon · 1F$/.test(txt(walk.head)), 'walking on 1F after the encounter: ' + txt(walk.head));
  // the old layout's line, its sheet and the area's own card: the floor too, and which one you're on
  run(`delete S.run.enc['Mt. Moon']; GL.st = { phase: 'overworld', balls: 5, g: 1, n: 2 };`);
  const old = run(`(() => { const a = nxArea(); return { l1: overworldContext().l1, sheet: overworldSheet(a), card: areaCard(a, '', true) }; })()`);
  assert(/<b>Mt\. Moon<\/b> B1F/.test(old.l1), 'the old line: ' + old.l1);
  assert(/<h4>Mt\. Moon B1F: your encounter<\/h4>/.test(old.sheet) && /You’re on <b>B1F<\/b>/.test(old.sheet), 'the old sheet: ' + old.sheet.slice(0, 300));
  assert(/<div class="lbl">1F<\/div>/.test(old.card) && /<div class="lbl">B1F · <b>you’re here<\/b><\/div>/.test(old.card) && /<div class="lbl">B2F<\/div>/.test(old.card) && !/Part \d of/.test(old.card), 'the area card names its floors: ' + (old.card.match(/<div class="lbl">[^<]*(<b>[^<]*<\/b>)?<\/div>/g) || []).join(' '));
  // a map of the area the data has no table for (learned from a battle there), or outside the area: no floor named
  run(`GL.st = { phase: 'overworld', balls: 5, g: 1, n: 99 };`);
  assert(txt(run('nxView(nxSignal()).head')) === 'Mt. Moon · first encounter', 'an unknown map of the area names no floor');
  run(`GL.area = 'Route 1'; GL.st = { phase: 'overworld', balls: 5, g: 3, n: 19 };`);
  assert(!/ · (1F|B1F|B2F)/.test(txt(run('nxView(nxSignal()).head'))), 'a route of one map names no floor');
});
