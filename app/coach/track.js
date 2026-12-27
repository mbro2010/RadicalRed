/* Nuzlocke Coach UI: the recorder (v153): where you walk, your heals, and what goes in and out of your bag and wallet,
 * kept with the run so a finished run can teach the Coach. The player's ask: "start having ALL my movements and stuff be
 * tracked in my runs". It only listens: the game thread reads the game (emu/play-worker.js trackWalk, trackBag) and
 * nothing here writes to it. Battles, catches, team changes and faints are in the battle logs and the run log already.
 *
 * Saved under your account in logs/tracks (Coach plays: in this browser), apart from the run log so neither crowds the
 * other out. Each time the page is opened it writes documents of its own and never reads or rewrites an earlier one, so
 * a reload can't lose what was saved. A line is a list, its time in seconds from the document's `at`:
 *   ['w', t, group, map, x, y, 'R5U3...']  a walk: where it starts, then the steps (R L U D, and how many when over 1)
 *   ['h', t, group, map, hp before, hp after, how]  a heal on the map: 'nurse', 'vial' or 'item'
 *   ['b', t, group, map, money, { pocket:item: change }]  the bag or the money changed: bought, sold, found, used, given
 *   ['i', t, money, [[pocket, item, count], ...]]  all of it, when the recording starts and after a jump
 *   ['c', t]  a jump: a save or resume point was loaded; what follows doesn't go on from what came before
 * A classic script in the coach/ scripts' shared scope. */
'use strict';
  const TRK = { no: null, id: null, at: 0, page: 0, ev: [], size: 0, dirty: false, timer: 0, wait: [], inv: null, steps: 0, bytes: 0, cut: true };
  const TRK_PAGE = 24000, TRK_EVERY = 20000;   // characters in a document, and how often it is saved while you play
  const invMap = L => new Map(L.map(([p, id, n]) => [p + ':' + id, n]));

  /** What the game thread sent: { walk: [[group, map, x, y, steps], ...], inv: { money, items }, cut }. */
  function trackIn(m) {
    if (S.example) return;
    if (!following()) {   // not known yet whose game it is: held until it is (and let go if it isn't your run's)
      if (GL.decided === 'no' || !followPref()) TRK.wait = []; else if (TRK.wait.length < 400) TRK.wait.push([Date.now(), m]);
      return;
    }
    if (TRK.wait.length) { const w = TRK.wait; TRK.wait = []; for (const [at, x] of w) trackTake(x, at); }
    trackTake(m, Date.now());
  }
  function trackTake(m, now) {
    if (m.cut) { TRK.inv = null; TRK.cut = true; }
    if (TRK.cut && (m.walk || m.inv)) { TRK.cut = false; if (TRK.ev.length) trackAdd(['c'], now); }
    for (const [g, n, x, y, p] of m.walk || []) { trackAdd(['w', g, n, x, y, p], now); TRK.steps += trackSteps(p); }
    if (!m.inv) return;
    const map = invMap(m.inv.items), was = TRK.inv, st = GL.st || {};
    TRK.inv = { money: m.inv.money, map };
    if (!was) { trackAdd(['i', m.inv.money, m.inv.items], now); return; }
    const d = {};
    for (const [k, n] of map) if (n !== (was.map.get(k) || 0)) d[k] = n - (was.map.get(k) || 0);
    for (const [k, n] of was.map) if (!map.has(k)) d[k] = -n;
    if (Object.keys(d).length || m.inv.money !== was.money) trackAdd(['b', st.g, st.n, m.inv.money - was.money, d], now);
  }
  const trackSteps = p => (p.match(/[RLUD]\d*/g) || []).reduce((n, s) => n + (+s.slice(1) || 1), 0);
  /** The party's health went up on the map. Nurse Joy's words can come after it, so `how` is settled a little later. */
  function trackHeal(before, after) {
    if (S.example || !following() || !before || !after) return;
    let a = 0, b = 0, n = 0;
    for (const g of after) { const was = g && before.find(x => x && x.pid === g.pid); if (!was || g.maxHp !== was.maxHp) continue; a += was.hp; b += g.hp; if (g.hp > was.hp) n++; }
    if (b <= a) return;
    const now = Date.now(), st = GL.st || {}, full = after.every(g => !g || g.hp === g.maxHp);
    const e = trackAdd(['h', st.g, st.n, a, b, full && n > 1 ? 'vial' : 'item'], now), nurse = () => { if (GL.centerAt && Math.abs(GL.centerAt - now) < 40000) { e[6] = 'nurse'; TRK.dirty = true; } };
    nurse(); setTimeout(nurse, 12000);
  }
  function trackAdd(e, now) {
    const no = (S.run && S.run.no) || 0;
    if (TRK.no !== no || !TRK.id) { trackFlush(); Object.assign(TRK, { no, id: Date.now().toString(36), page: 0, ev: [], size: 0, at: now, steps: 0, bytes: 0 }); }
    else if (TRK.size > TRK_PAGE) { trackFlush(); Object.assign(TRK, { page: TRK.page + 1, ev: [], size: 0, at: now }); }
    e.splice(1, 0, Math.max(0, Math.round((now - TRK.at) / 1000)));
    TRK.ev.push(e); const s = JSON.stringify(e).length + 1; TRK.size += s; TRK.bytes += s; TRK.dirty = true;
    if (!TRK.timer) TRK.timer = setTimeout(trackFlush, TRK_EVERY);
    return e;
  }
  /** What's new, saved: this document whole, one write at a time (store.saveTrack). */
  function trackFlush() {
    if (TRK.timer) { clearTimeout(TRK.timer); TRK.timer = 0; }
    if (!TRK.dirty || TRK.no == null || !TRK.ev.length) return;
    TRK.dirty = false;
    store.saveTrack(TRK.no, `trk-${TRK.no}-${TRK.id}-${TRK.page}`, { page: TRK.page, at: TRK.at, ev: TRK.ev.slice() });
  }
  /** For the Run log's card: what this visit has recorded so far. */
  const trackLine = () => (TRK.no === ((S.run && S.run.no) || 0) && TRK.ev.length ? `Also being recorded for the Coach to learn from: where you walk, heals, items and shopping (${TRK.steps.toLocaleString()} steps since you opened this page).` : 'Where you walk, heals, items and shopping are recorded too while you play.');
  // leaving the app or closing the page: what's there is saved now (the game thread sends its last steps as the game stops)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { trackFlush(); setTimeout(trackFlush, 300); } });
  if (window.addEventListener) window.addEventListener('pagehide', trackFlush);
