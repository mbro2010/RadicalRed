/* Nuzlocke Coach UI: the party set up for a fight in the game itself: its order and held items (Phase 2, v56), and
 * who comes out of the PC (v57).
 * The coach/*.js files are one program split into plain scripts that share one scope, loaded in order by index.html
 * (core.js first, runs.js last, which boots it). */
'use strict';
  // ---------------- "Set up my party like this", pressed in the game ----------------
  // With the game up and followed, the boss checklist's "Set up my party like this" has the game thread press the
  // buttons (play-worker.js setupKeys: Start, Pokémon, then Item -> Take / Give and Switch in the party menu) on
  // fast-forward, anywhere out of battle, under the same tap-to-stop banner as the Rare Candies. The steps: first the
  // items of the Pokémon that hand theirs over are taken (so every give comes from the bag), then the plan's Pokémon in
  // the PC come out (Start, Right, PC: Radical Red's PC works anywhere; with a full party the last of the others go in
  // to make room), then each Pokémon gets the item the plan gives it, then the party is put in the plan's order (lead
  // first). The game thread checks each step in the game before the next; once the party is read again the Coach says
  // what's still to do (a nature, a move). Without a game up it still only notes the set-up in your run (applyPlanSetup, coach/plan.js).
  const SETUP_WHY = { battle: 'a battle started', busy: 'the game was busy (someone talking, a scene)', nomon: 'a Pokémon of the plan isn’t in your party',
    stuck: 'a menu’s cursor didn’t move', menu: 'a menu wasn’t the one expected', party: 'the party menu was in another mode', slow: 'it took too long',
    gone: 'the game isn’t up', you: 'you pressed a button', stop: 'you stopped it', full: 'your party was full',
    nopc: 'the PC isn’t on the Start menu yet', pcfull: 'every PC box is full' };
  /** The game's party: [{ pid, it }] in slot order (eggs left out). */
  const setupParty0 = () => GL.party.filter(Boolean).map(g => ({ pid: g.pid, it: g.it || 0 }));
  /** The steps for the game thread: the items of the party's Pokémon that hand theirs over (or hold nothing) taken,
   *  the plan's Pokémon in the PC brought out (v57; to make room, the last of the others go in, never fewer than one
   *  left), then the rest of the takes, the gives, and swaps into the plan's order. */
  function setupSteps(res) {
    const set = res.setupBy || {}, byKey = new Map(S.roster.map(m => [m.key, m])), pidOf = k => (byKey.get(k) || {}).pid;
    const boxIt = new Map((GL.box || []).map(g => [g.pid, g.it || 0]));
    let cur = setupParty0();   // the party as the steps leave it: [{ pid, it }]
    const has = pid => cur.some(g => g.pid === pid), itOf = pid => (cur.find(g => g.pid === pid) || {}).it || 0;
    const team = planOrder(res).map(pidOf).filter(pid => pid != null && (has(pid) || boxIt.has(pid)));
    const holdsNone = new Set(planOrder(res).filter(k => set[k] && !set[k].it && (set[k].it || null) !== (set[k].itFrom || null)).map(pidOf));
    const givers = new Set(Object.keys(res.gives || {}).map(pidOf).concat([...holdsNone]).filter(pid => pid != null));
    const steps = [], take = pid => { steps.push({ op: 'take', pid }); cur.find(g => g.pid === pid).it = 0; };
    for (const g of cur) if (givers.has(g.pid) && g.it) take(g.pid);
    const out = team.filter(pid => !has(pid)), spare = cur.filter(g => !team.includes(g.pid)).reverse();
    const dep = spare.slice(0, Math.max(0, cur.length + out.length - 6)), wd = out.slice(0, 6 - cur.length + dep.length);
    while (wd.length) {
      if (cur.length < 6) { const pid = wd.shift(); steps.push({ op: 'withdraw', pid }); cur.push({ pid, it: boxIt.get(pid) }); }
      else { const pid = dep.shift().pid; steps.push({ op: 'deposit', pid }); cur = cur.filter(g => g.pid !== pid); }
    }
    for (const g of cur) if (givers.has(g.pid) && g.it) take(g.pid);   // what came out of the PC
    for (const k of planOrder(res)) {
      const x = set[k], pid = pidOf(k);
      if (x && x.it && has(pid) && (x.it || null) !== (x.itFrom || null) && itOf(pid) !== x.it) steps.push({ op: 'give', pid, item: x.it });
    }
    const ids = cur.map(g => g.pid), order = team.filter(has), goal = order.concat(ids.filter(p => !order.includes(p)));
    for (let j = 0; j < ids.length; j++) {
      if (ids[j] === goal[j]) continue;
      const k = ids.indexOf(goal[j]);
      steps.push({ op: 'swap', pid: ids[j], with: goal[j] });
      [ids[j], ids[k]] = [ids[k], ids[j]];
    }
    return steps;
  }
  /** The game is up, followed and on the map: the set-up can be pressed in it. */
  const setupInGame = () => !!(PLAY && PLAY.inGame && following());
  /** The button: in the game when it's up (only the order and items; the rest stays on the checklist), else noted in
   *  your run as before. */
  function setupParty(res, bi) {
    if (!setupInGame()) return applyPlanSetup(res);
    if (GL.battle) { flash('After the battle: the Coach sets your party up once you’re back on the map.'); return Promise.resolve(); }
    if (GL.candy || GL.setup) { flash('One thing at a time: the Coach is already pressing the game’s buttons.'); return Promise.resolve(); }
    const steps = setupSteps(res);
    if (!steps.length) { setupAfter(res, 0, []); return Promise.resolve(); }
    GL.setup = { res, bi, steps, speed: PLAY.speed, busy: null, at: Date.now() };
    if (PLAY.speed < 3) PLAY.setSpeed(3);
    const id = PLAY.pilot({ kind: 'party', steps });
    if (!id) { setupEnd('gone'); return Promise.resolve(); }
    GL.setup.busy = { id };
    paintSoon(true);
    return Promise.resolve();
  }
  /** The game thread's answer (from onPilot): true when it was the set-up's. */
  function onSetup(m) {
    const U = GL.setup; if (!U || !U.busy || U.busy.id !== m.id) return false;
    U.busy = null;
    if (m.why === 'replaced') return true;
    setupEnd(m.why || (m.ok ? 'done' : 'odd'), m);
    return true;
  }
  /** It's over: the speed as it was, what was done, and (once the game's party is read again) what's left. */
  function setupEnd(why, m) {
    const U = GL.setup; if (!U) return;
    GL.setup = null;
    if (U.busy && PLAY) PLAY.pilot(null);
    if (PLAY && PLAY.speed !== U.speed) PLAY.setSpeed(U.speed);
    const done = (m && m.done) || 0, missed = (m && m.missed) || [];
    if (why !== 'done') addNote(`The party set-up stopped (${esc(SETUP_WHY[why] || 'the game went a way the Coach didn’t expect')}) after ${done} of ${U.steps.length} change${U.steps.length === 1 ? '' : 's'}.`, null);
    setTimeout(() => setupAfter(U.res, why === 'done' ? done : -1, missed), 1500);
    paintSoon(true);
  }
  /** After the game's party is read again: your run takes the game's order, and the Coach says how it went. */
  function setupAfter(res, done, missed) {
    const ids = setupParty0().map(g => g.pid), base = Math.min(0, ...S.roster.map(x => x.ord || 0)) - ids.length - 1;
    ids.forEach((pid, j) => { const m = S.roster.find(x => x.pid === pid && x.box !== 'dead'); if (m && m.ord !== base + j) { m.ord = base + j; store.saveMon(m); } });
    S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
    const left = prepItems(res).filter(x => !x.ok && !x.info);
    const gone = missed.map(id => esc(E.itemName(id) || 'an item')).filter((x, i, a) => a.indexOf(x) === i);
    const bits = [];
    if (done > 0) bits.push(`Party set up in the game (${done} change${done === 1 ? '' : 's'}).`);
    else if (done === 0) bits.push('Your party’s order and items already match the plan.');
    if (gone.length) bits.push(`Not in your bag: ${listAnd(gone)}.`);
    if (left.length) bits.push(`Still to do: ${left.map(x => x.txt).join('; ')}.`);
    if (bits.length) addNote(bits.join(' '), null);
    paintSoon(true);
  }
  function setupStop() { if (GL.setup) setupEnd('stop'); }
  /** What the banner over the game says while it runs ('' when it doesn't). */
  function setupBanner() {
    const U = GL.setup; if (!U) return '';
    return `Setting up your party: ${U.steps.length} change${U.steps.length === 1 ? '' : 's'} · Tap to stop`;
  }
