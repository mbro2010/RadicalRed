/* Made-up game states for the Coach's layout's phone check (tools/phone_check.js with STATES=1): it adds this
 * script to index.html once the game is up, then calls each window.nxCheckStates[name]() and takes a screenshot. Each
 * one holds the game (so it doesn't overwrite the state), sets what the Coach follows (GL) as if the game had shown it,
 * and draws the panel. Never part of the app: the page itself never loads this.
 * The game is held, so the "paused" cover is hidden for the pictures. */
(() => {
  const css = document.createElement('style');
  css.textContent = '.play-paused { display: none !important; } .play.paused .pad-half.left { visibility: visible !important; }';
  document.head.appendChild(css);
  const sp = n => D.species.find(x => x.n === n).i;
  const mv = n => D.moves.find(m => m.f === n || m.n === n).i;
  const mon = (n, lv, hp, max, more) => Object.assign({ pid: lv * 7 + n.length, s: sp(n), lv, hp, maxHp: max, status: '', mv: [], nat: 0 }, more);
  let wasTabs = null;   // v143: a state that needs the tabs puts back what was there
  function reset(area, phase) {
    PLAY.hold(true); NXF.look = 'new';
    if (wasTabs != null) { NXQ.tabs = wasTabs; wasTabs = null; nxLookKey(); }
    if (nxNoTabs()) { nxHome(); NXQ.ev = []; NXQ.seen = null; Object.assign(nxQ(), { touch: -1e9, change: -1e9, keep: false }); }
    GL.st = { phase: phase || 'overworld', balls: 5 };
    GL.area = area; GL.inArea = !!area; GL.battle = null; GL.ask = null; GL.learn = null; GL.natureTalk = null; GL.notes = []; GL.enemy = []; GL.candy = null; GL.candyOffer = null; GL.setup = null;
    GL.party = [mon('Pikachu', 12, 33, 35), mon('Pidgey', 11, 30, 31), mon('Rattata', 11, 28, 30)];
    nxFold(false, true);
  }
  function show() {
    if (nxNoTabs() ? !nxQ().open : NXP.tab !== 'coach') nxTab('coach');
    nxPaint(); nxFightFit();
    const t = s => (document.querySelector('#play .nx-' + s) || {}).innerText || '';
    return `${t('head-t')} | ${t('warn')} | ${t('big')} | ${t('sub')} | ${t('pred')}${t('fs') ? ' | fight screen: ' + t('fs').replace(/\s+/g, ' ') + ` (step ${NXP.fs.querySelector('.nx-say') ? NXP.box.dataset.fit : NXP.fs.dataset.tight}${NXP.box.scrollHeight > NXP.box.clientHeight + 1 ? ', RUNS PAST ITS BOX' : ''})` : ''} | bar: ${t('acts').replace(/\s+/g, ' ')}`;
  }
  const allSix = () => { const p = NXP.plan.getBoundingClientRect(), out = [...NXP.plan.querySelectorAll('.nx-tile')].filter(t => t.getBoundingClientRect().bottom > p.bottom + 1).length; return ` | ${out ? out + ' OF THE SIX CUT OFF' : 'all six in view'}`; };
  const trainer = (risk, pred) => {
    GL.enemy = [{ s: sp('Geodude'), lv: 12, hp: 30, maxHp: 34 }];
    GL.battle = { kind: 'trainer', started: Date.now(), turn: 2, t: { b: D.bosses.find(b => b.n === 'Brock') }, mode: modeNow(),
      adv: { opts: [{ type: 'move', id: mv('Thunder Shock'), key: 'm:' + mv('Thunder Shock'), label: 'Use Thunder Shock', risk, dmg: { lo: 18, hi: 22, pKO: 0, none: false } },
        { type: 'switch', id: 1, to: 1, key: 's:1', label: 'Switch to Rattata', risk: 0.02, entryPct: 14 }], me: { name: 'Pikachu' }, predName: pred, predAlts: [{ name: 'Rock Throw', p: 0.3 }] } };
  };
  // v132: the run just before a fight, put back after the picture's text is read (the next state sets its own)
  const before = (id, f) => { const b = D.bosses.find(x => x.id === id && !x.route), keep = S.run.beaten; S.run.beaten = D.bosses.filter(x => !x.route && x.i < b.i).map(x => x.i); try { return f(b); } finally { setTimeout(() => { S.run.beaten = keep; }, 1500); } };
  window.nxCheckStates = {
    // v132: a plan under 75%: don't fight yet, and what to fix first
    hold() {
      reset('Route 22'); S.run.enc['Route 22'] = S.run.enc['Route 22'] || { r: 'skipped' };
      const keep = S.roster, plan = planNowFor;
      S.roster = GL.party.map((g, i) => ({ key: 'h' + i, pid: g.pid, s: g.s, lv: g.lv, nat: 0, it: null, mv: [], box: 'party' }));
      const res = { odds: { pWin: 0.62, pNoLoss: 0.1, runs: 200, causes: { "Pikachu: Snubbull's Bite": 40 } }, lineup: [0, 1, 2], lead: 0, roster: S.roster.map(m => ({ key: m.key })), grid: [[], [], []], setupBy: {}, sources: {}, before: {} };
      planNowFor = () => res;
      setTimeout(() => { planNowFor = plan; S.roster = keep; }, 1500);
      return show();
    },
    // v147: a plan with the deeper search behind it: still looking, a clear pick, a close one (the longest line), and a better
    // team found after the set-up had begun (its button first, and its line never gives way)
    deeper(what) {
      what = typeof what === 'string' ? what : 'run';
      reset('Route 22'); S.run.enc['Route 22'] = S.run.enc['Route 22'] || { r: 'skipped' };
      const keep = S.roster, plan = planNowFor;
      S.roster = GL.party.map((g, i) => ({ key: 'h' + i, pid: g.pid, s: g.s, lv: g.lv, nat: 0, it: null, mv: [], box: 'party' })).concat([mon('Mightyena', 15, 40, 40), mon('Tentacool', 15, 40, 40)].map((g, i) => ({ key: 'x' + i, s: g.s, lv: 15, nat: 0, it: null, mv: [], box: 'box' })));
      const res = { odds: { pWin: 0.97, pNoLoss: 0.81, runs: 1000, causes: {} }, lineup: [0, 1, 2], lead: 0, roster: S.roster.map(m => ({ key: m.key })), grid: [[], [], []], setupBy: {}, sources: {}, before: {}, close: [], deep: what !== 'run' };
      const other = { state: what === 'clear' ? 'clear' : 'close', teams: 7, searches: 3, n: 1500, gap: 0.06, rival: { keys: ['h0', 'x0', 'x1'], odds: { pNoLoss: 0.79, pWin: 0.97 } } };
      if (what === 'clear' || what === 'close') res.sure = other;
      if (what === 'clear') res.up = { from: 0.71, keys: [] };
      if (what === 'offer') res.better = { odds: { pWin: 0.98, pNoLoss: 0.9 }, up: { from: 0.81 } };
      const bi = nextBoss(); planNowFor = () => res;
      if (what === 'run') S.deep = { key: 'x', bi, res, frac: 0.34, text: '', ctl: {}, hold: false };
      setTimeout(() => { planNowFor = plan; S.roster = keep; S.deep = null; }, 1500);
      return show();
    },
    deepclear() { return this.deeper('clear'); },
    deepclose() { return this.deeper('close'); },
    deepoffer() { return this.deeper('offer'); },
    // v132: an area whose encounter is open, with Giovanni at Silph Co. still to plan
    early() { return before(349, () => { reset('Celadon City'); delete S.run.enc['Celadon City']; return show(); }); },
    walk() { reset('Pallet Town'); return show(); },
    heal() { reset('Viridian City'); GL.party[0].hp = 9; S.run.enc['Viridian City'] = S.run.enc['Viridian City'] || { r: 'skipped' }; return show(); },
    route() { reset('Route 1'); return show(); },
    // v118: on one floor of a cave, its own wild Pokémon first and the others with their floors
    cave() { reset('Mt. Moon'); GL.st.g = 1; GL.st.n = 2; return show(); },
    boss() { reset('Route 22'); return show(); },
    battle() { reset('Pewter City', 'battle'); trainer(0.08, 'Tackle'); return show(); },
    danger() { reset('Pewter City', 'battle'); trainer(0.52, 'Rock Tomb'); return show(); },
    // v141: the longest warning: asleep, faints whatever is picked, and every line loses. It has to fit without scrolling
    lost() {
      reset('Pewter City', 'battle'); trainer(0.97, 'Rock Tomb');
      const B = GL.battle, o = B.adv.opts; 
      Object.assign(B.adv, { sig: 'l', me: { name: 'Crabominable', asleep: 2 }, sleepWhy: 'switching only sends Rattata into a hit (88% it faints), so staying in costs least', lost: { save: 'Pidgey' } });
      const list = o.map(x => ({ key: x.key, label: x.label, n: 96, pWin: 0.01, pNoLoss: 0, expLosses: 3 }));
      B.check = { sig: 'l', state: 'done', frac: 1, at: Date.now(), keys: o.map(x => x.key), res: { pick: list[0], list } };
      return show();
    },
    // v113: in a battle the tab row goes; a planning screen opened mid-battle (☰, Boss) brings it back
    fightplan() {
      reset('Pewter City', 'battle'); wasTabs = NXQ.tabs; NXQ.tabs = true; nxLookKey(); nxBarPaint(''); trainer(0.08, 'Tackle'); show();
      const tabs = () => getComputedStyle(document.querySelector('#play .nx-tabs')).display !== 'none' ? 'tabs shown' : 'no tabs';
      const inFight = tabs(); go('fight');
      return `battle card: ${inFight}; Boss opened: ${tabs()}`;
    },
    // (v99) the played-out check still deepening: its leader so far (here the switch) shows, with how far it is
    checking() {
      reset('Pewter City', 'battle'); trainer(0.08, 'Tackle');
      const B = GL.battle, o = B.adv.opts;
      B.adv.sig = 'state';
      B.check = { sig: 'state', state: 'running', frac: 0.4, at: Date.now(), lead: { partial: true, round: 2, pick: o[1], list: [] } };
      return show();
    },
    // v143: what just happened, as moments of their own
    won() { reset('Route 3'); nxPaint(); addNote('Beat Hiker Marcos.', () => {}); return show(); },
    badge() { reset('Route 3'); GL.party[1].hp = 11; nxPaint(); addNote('Beat Leader Brock: level cap 16 → <b>27</b>.', () => {}); return show(); },
    caught() { reset('Route 3'); nxPaint(); addNote('Caught Pidgey on Route 3: logged as your encounter there.', () => {}); return show(); },
    gone() { reset('Route 3'); nxPaint(); addNote('Beat Leader Brock: level cap 16 → <b>27</b>.', () => {}); addNote('Fletchinder fainted: marked as dead.', () => {}); return show(); },
    // v143: a fight while a screen is kept open: it stays, the bar says the fight with its risk in words
    kept() { reset('Pewter City', 'battle'); nxOpen('team'); NXQ.q = nxQKeep(nxQ()); nxTab('team'); trainer(0.52, 'Rock Tomb'); return show() + ' | bar on top: ' + document.querySelector('.nx-nb').innerText.replace(/\s+/g, ' '); },
    // v143: a fight just after you touched the moment: nothing under the bar moves for 5 seconds
    waits() { reset('Route 1'); show(); const was = document.querySelector('.nx-fs').innerText; nxQ().touch = Date.now(); GL.st.phase = 'battle'; trainer(0.02, 'Tackle'); const s = show(), nb = document.querySelector('.nx-nb').getBoundingClientRect(), big = document.querySelector('.nx-call').getBoundingClientRect();
      return `${nb.bottom > big.top + 2 ? 'THE BAR COVERS THE BIG LINE | ' : ''}${document.querySelector('.nx-fs').innerText === was ? 'the panel stayed' : 'THE PANEL MOVED'} | bar on top: ${document.querySelector('.nx-nb').innerText.replace(/\s+/g, ' ')} | ${s}`; },
    // v143: the party being set up while My six is open: Stop on the bar
    jobbar() { reset('Pewter City'); nxOpen('fight'); const b = D.bosses.find(x => x.n === 'Brock');
      GL.setup = { res: { lineup: [], roster: [], lead: [], grid: [] }, bi: b.i, at: 1, steps: [{ op: 'take' }, { op: 'give' }], i: 1, done: 1 }; return show() + ' | bar on top: ' + document.querySelector('.nx-nb').innerText.replace(/\s+/g, ' '); },
    lookup() { reset('Route 1'); nxOpen('index'); return show() + allSix(); },
    // v143: the same with a note under the panel: it takes its room, and all six stay in view
    lookupnote() { reset('Route 1'); addNote('Pidgey is in the box now.', () => {}); nxOpen('index'); return show() + allSix(); },
    cavenote() { reset('Mt. Moon'); GL.st.g = 1; GL.st.n = 2; addNote('Pidgey is in the box now.', () => {}); return show(); },
    // v143: a new cap with one over it (the chip on blue), and the warning about the tower Marowak, which never gives way
    overcap() { this.badge(); GL.party[0].lv = 40; return show(); },
    tower() { reset('Pokémon Tower'); return show(); },
    // v141: a double battle with the check done: one half each, no faint chance
    doubles() {
      reset('Pewter City', 'battle');
      GL.enemy = [{ s: sp('Geodude'), lv: 12, hp: 30, maxHp: 34 }, { s: sp('Omanyte'), lv: 12, hp: 30, maxHp: 34 }];
      const pair = [{ who: 'Pikachu', label: 'Thunder Punch on Omanyte' }, { who: 'Pidgey', label: 'switch to Rattata' }], res = { pick: { rank: 0, key: 'k0' }, list: [{ key: 'k0', n: 32, pWin: .81 }] };
      GL.battle = { kind: 'trainer', double: true, started: Date.now(), turn: 2, t: null, prompt: { at: Date.now() }, adv: { turn: 2, sig: 'd', recs: pair, preds: [{ mon: 'Geodude', name: 'Tackle' }] },
        check: { dbl: true, sig: 'd', state: 'done', at: Date.now(), res, keys: ['k0'], recsOf: [pair] } };
      return show();
    },
    // v141: the doubles pick kept for the turn while the check is still at work: the top line and the one below agree
    dbllate() {
      this.doubles(); const j = GL.battle.check;
      GL.battle.lockedD = null; Object.assign(j, { state: 'running', frac: 0.6, at: Date.now() - 9000, lead: j.res, res: null });
      return show();
    },
    // v141: folded in a fight: the pick, with its risk in words
    foldfight() { reset('Pewter City', 'battle'); trainer(0.52, 'Rock Tomb'); nxFold(true, true); return show(); },
    // v141: the way back (☰ "Fight screen: old"): the same battle in the panel as it was; the next state's reset puts it back
    oldlook() { reset('Pewter City', 'battle'); wasTabs = NXQ.tabs; NXQ.tabs = true; nxLookKey(); nxBarPaint(''); NXF.look = 'old'; trainer(0.08, 'Tackle'); return show(); },
    wild() {
      reset('Route 2', 'battle');
      GL.enemy = [{ s: sp('Caterpie'), lv: 4, hp: 17, maxHp: 17 }];
      GL.battle = { kind: 'wild', started: Date.now(), area: 'Route 2', encOn: true, shiny: false,
        adv: { catchMoves: [{ name: 'Quick Attack', lo: 30, hi: 36, safe: true }, { name: 'Thunder Shock', lo: 60, hi: 72, safe: false }] } };
      return show();
    },
    learn() {
      reset('Route 3');
      GL.learn = { pid: GL.party[0].pid, id: mv('Thunderbolt'), s: GL.party[0].s, who: 'Pikachu', stage: 'ask', done: null,
        adv: { learn: true, forget: mv('Growl'), short: 'it hits Brock’s team harder than anything you have' } };
      return show();
    },
    ask() {
      reset('Route 3');
      GL.ask = { kind: 'match', html: 'This game isn’t in your run yet. Log what happens in it (catches, faints, badges) into your run?', buttons: [['yes', 'Log it', true], ['no', 'Not this game']] };
      return show();
    },
    folded() { reset('Route 22'); nxFold(true, true); return show(); },
    // v55: a catch offered Rare Candies to the cap, then the candies going in (the banner over the game)
    candy() {
      reset('Route 2'); GL.party.push(mon('Ponyta', 5, 19, 19)); GL.candyOffer = { pid: GL.party[3].pid, auto: false, at: Date.now() };
      return show();
    },
    candyrun() {
      reset('Route 2'); GL.party.push(mon('Ponyta', 8, 25, 25));
      GL.candy = { pid: GL.party[3].pid, name: 'Ponyta', from: 5, to: capNow(), auto: false, busy: { id: -1, at: Date.now() }, paused: null, used: 3, speed: 1, at: Date.now() };
      return show() + ' | banner: ' + (document.querySelector('.nx-candy:not([hidden])') || {}).innerText;
    },
    // v56: the party being set up in the game for Brock (the banner over the game)
    setup() {
      reset('Pewter City');
      const b = D.bosses.find(x => x.n === 'Brock');
      GL.setup = { res: { lineup: [], roster: [], lead: [], grid: [] }, bi: b ? b.i : 0, steps: [{ op: 'take' }, { op: 'deposit' }, { op: 'withdraw' }, { op: 'give' }, { op: 'swap' }, { op: 'relearn' }], speed: 1, busy: { id: -1 }, at: Date.now() };
      return show() + ' | banner: ' + (document.querySelector('.nx-candy:not([hidden])') || {}).innerText;
    },
  };
})();
