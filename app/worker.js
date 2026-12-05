/* Runs the fight planner (and the route odds, the live battle's play-it-out check, and the Play screen's move and nature
   advice) off the page's main thread, so the page stays responsive while it simulates hundreds of battles. */
// the calculator's bundles attach themselves to window.calc
self.window = self;
self.importScripts(
  'https://cdn.jsdelivr.net/npm/@smogon/calc@0.12.0/dist/data/production.min.js',
  'https://cdn.jsdelivr.net/npm/@smogon/calc@0.12.0/dist/production.min.js',
  'damage.js', 'engine.js', 'ai.js', 'sim.js', 'advice.js');
let SIM = null, E = null, ADV = null, DATA = null, ready = null;
function init() {
  if (!ready) ready = fetch('rrdata.json').then(r => r.json()).then(D => { DATA = D; E = self.createEngine(self.calc, D); SIM = self.createSim(E); ADV = self.createAdvice(E, SIM); });
  return ready;
}
const stopped = new Set();   // jobs the page has given up on (a newer one replaced them)
self.onmessage = async ev => {
  const { id, kind, specs, team, opts, input, cancel } = ev.data;
  if (cancel != null) { stopped.add(cancel); return; }
  try {
    await init();
    if (E.setMode) E.setMode(opts && opts.mode, opts && opts.cleared);   // the difficulty: Hardcore's ability changes apply only there
    self.postMessage({ id, progress: 0, text: 'Starting…' });
    // Where to next: how each way you could go changes the odds in the next big fight
    if (kind === 'route') {
      const res = await SIM.routeOdds(input, Object.assign({}, opts, { onProgress: (frac, text) => self.postMessage({ id, progress: frac, text }), stop: () => stopped.has(id) }));
      self.postMessage({ id, result: res });
      return;
    }
    // a move the game offers at level-up, or a Pokemon's best nature: judged on the run's next big fights as the page
    // has them (their order, caps and teams: the difficulty and the run's own order applied)
    if (kind === 'advice') {
      for (const [bi, b] of Object.entries(input.bosses || {})) if (DATA.bosses[bi]) Object.assign(DATA.bosses[bi], b);
      ADV.setOrder(input.order || null);
      ADV.setOptions({ tutors: !!input.tutors });
      const res = input.fn === 'learn' ? ADV.learnAdvice(input.spec, input.id, input.from, input.opts || {})
        : ADV.natureAdvice(input.spec, input.from, input.tms || [], input.count || 3);
      self.postMessage({ id, result: JSON.parse(JSON.stringify(res)) });
      return;
    }
    // the live battle: each of the Coach's best few actions played out from the battle as it stands
    if (kind === 'live') {
      const res = await SIM.checkActions(SIM.cloneState(input.st), input.cands, Object.assign({}, opts, { onProgress: frac => self.postMessage({ id, progress: frac, text: '' }), stop: () => stopped.has(id) }));
      self.postMessage({ id, result: res });
      return;
    }
    // moves, held items and natures for the six it picks, from the moves each can have and the items you have
    const setup = opts && (opts.pool || opts.moves) ? six => ADV.planSetup(six, team, opts.pool || [], { moves: opts.moves || null, doubles: !!opts.doubles }) : null;
    const res = await SIM.planFight(specs, team, Object.assign({}, opts, { setup, onProgress: (frac, text) => self.postMessage({ id, progress: frac, text }) }));
    self.postMessage({ id, result: JSON.parse(JSON.stringify(res)) });
  } catch (e) {
    self.postMessage({ id, error: String((e && e.message) || e) });
  } finally {
    stopped.delete(id);
  }
};
