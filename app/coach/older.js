  // ---------------- (v158) a game older than your run ----------------
  // A save loaded from before your last fights: the Coach read your team from it, but the wins, catches and faints made
  // after it stayed in your run, so it planned for a fight you hadn't reached. The game marks every trainer you've beaten,
  // so which of your wins this game has is read, not guessed. When some are missing the Coach asks, once for each time a
  // game is loaded, and changes nothing by itself. Leave my run as it is: those wins are never asked about again.
  const trainerOf = i => (D.bosses[i] || {}).id;
  const beforeOf = i => { const b = D.bosses[i] || {}; return [`${b.cls} ${b.n}`, b.n]; };   // how a faint names its fight (follow.js, extras.js)
  /** What your run has that the game doesn't. beat: the trainers the game has as beaten; badges: its badges (0-7); have: the
   *  personalities of everyone in its party and PC (null: the PC wasn't read); up: those not at 0 HP; from: { kind, at } what
   *  was loaded and when that was made (null: not known). Returns { wins (boss indexes), first, tr, mons, faints, enc, undated } or null. */
  function olderDiff(beat, badges, have, up, from) {
    const run = S.run, keep = new Set(run.olderKeep || []), at = from && from.at != null ? from.at : null, till = (from && from.till) || Date.now();
    const within = t => at != null && t != null && t > at && t < till;
    const groups = [], seen = new Set();
    for (const i of run.beaten || []) {
      const g = FLOW && FLOW.groupOf ? FLOW.groupOf(i) : null, k = g ? g.first : i; if (seen.has(k) || !D.bosses[i]) continue; seen.add(k);
      const mem = g ? g.members : [i], ids = mem.map(trainerOf).filter(Number.isInteger);
      const badge = mem.some(m => badges.includes(BADGES.indexOf(D.bosses[m].ms)));   // a badge you have is a leader beaten
      groups.push({ mem, bi: i, in: badge || !ids.length || ids.some(id => beat.has(id)), keep: mem.some(m => keep.has('b' + m)) });
    }
    let gone = groups.filter(g => !g.in && !g.keep);
    // the League's own reset takes its marks off again once you've won it: nothing to read from them then. And an older save is
    // missing your latest wins: one win missing from the middle, or just one after carrying on where you left off, is not that
    const last = groups.slice(-gone.length).every(g => gone.includes(g));
    if (run.postgame || (run.beaten || []).some(i => (D.bosses[i] || {}).cls === 'Champion')) gone = [];
    else if (gone.length === 1 && !(last && from && from.kind === 'save')) gone = [];
    const tr = Object.entries(run.tr || {}).filter(([id, v]) => v === 'won' && /^\d+$/.test(id) && !beat.has(+id) && !keep.has('t' + id)).map(([id]) => id);
    // the fights they fainted in, by name: not a name (a rival's, a Grunt's) you've beaten in this game too
    const inIt = new Set(groups.filter(g => g.in || g.keep).flatMap(g => g.mem.flatMap(beforeOf))), fights = new Set(gone.flatMap(g => g.mem.flatMap(beforeOf)).filter(n => !inIt.has(n)));
    const mons = have ? S.roster.filter(r => r.pid && !have.has(r.pid) && within(r.got || r.ord) && !keep.has('m' + r.pid)) : [];
    const faints = S.roster.filter(r => r.box === 'dead' && r.pid && up.has(r.pid) && !keep.has('m' + r.pid) && r.died && (within(r.died.at) || fights.has(r.died.before)));
    const lost = new Set(mons.map(r => r.key));
    const enc = Object.entries(run.enc || {}).filter(([a, e]) => e && (lost.has(e.key) || (e.r !== 'caught' && within(e.at) && !keep.has('e' + a)))).map(([a]) => a);
    const any = gone.length || (from && from.kind === 'save' && (tr.length || mons.length || faints.length || enc.length));
    if (!any) return null;
    return { wins: gone.flatMap(g => g.mem.filter(m => (run.beaten || []).includes(m))), shown: gone.map(g => g.bi), tr, mons, faints, enc,
      undated: Object.entries(run.enc || {}).filter(([, e]) => e && e.r !== 'caught' && e.at == null).map(([a]) => a) };
  }
  /** Once a second (liveTick): the look at a game just loaded, out walking and with its PC read, the same twice. */
  function olderTick() {
    const st = GL.st, f = (st && st.trial) || {};
    if (PLAYS || GL.olderDone || GL.olderWait || S.example || !PLAY || !PLAY.beat || !following() || GL.ask || GL.battle || GL.candy || GL.lvl || setupBusy()) return;
    if (!st || st.phase !== 'overworld' || st.cb2 !== LIVE.CB2.OVERWORLD || f.pick || f.view || f.rent || !GL.party.some(Boolean) || GL.party.some(g => g && isLoaner(g))) return;
    const t = GL.olderSince = GL.olderSince || Date.now();
    if (!GL.box && Date.now() - t < 20000) return;
    const ids = [...new Set((S.run.beaten || []).flatMap(i => { const g = FLOW && FLOW.groupOf ? FLOW.groupOf(i) : null; return g ? g.members : [i]; }).map(trainerOf).concat(Object.keys(S.run.tr || {}).map(Number)).filter(Number.isInteger))];
    GL.olderWait = true; const load = GL.from, no = S.run.no;
    PLAY.beat(ids).then(r => { GL.olderWait = false; if (GL.from === load && S.run.no === no) olderSeen(r); }, () => { GL.olderWait = false; });
  }
  function olderSeen(r) {
    if (!r || !r.ok || GL.ask || GL.battle || !following()) return;
    const mons = GL.party.filter(Boolean).concat(GL.box || []), have = GL.box ? new Set(mons.concat(GL.pc || []).map(g => g.pid)) : null;
    if (!S.roster.some(x => x.pid && mons.some(g => g.pid === x.pid))) { GL.olderDone = true; return; }   // not your run's game
    const d = olderDiff(new Set(r.beat), GL.st.badgeList || [], have, new Set(mons.filter(g => !(g.maxHp > 0 && g.hp === 0)).map(g => g.pid)), GL.from);
    if (!d) { GL.olderDone = GL.boxOwed = true; return; }
    const sig = JSON.stringify([d.wins, d.tr, d.mons.map(x => x.key), d.faints.map(x => x.key), d.enc]);
    if (GL.olderSig !== sig) { GL.olderSig = sig; return; }   // the same on the next look too
    GL.olderDone = true;
    for (const x of d.mons) GL.goneAsked.add(x.pid);   // not asked about a second time as missing (askGone)
    GL.ask = { kind: 'older', d, html: olderText(d), buttons: [['rollback', 'Roll my run back', true], ['keep', 'Leave my run as it is']] };
    runLog('older', { wins: d.shown.map(i => D.bosses[i].n), tr: d.tr.length, mons: d.mons.map(monShort), faints: d.faints.map(monShort), enc: d.enc });
    paintSoon(true);
  }
  function olderText(d) {
    const few = (l, n) => (l.length > n ? `${l.slice(0, n - 1).join(', ')} and ${l.length - n + 1} more` : listAnd(l)), out = [];
    if (d.shown.length) out.push(`you haven’t beaten ${few(d.shown.map(i => esc(D.bosses[i].n)), 7)}`);
    if (d.tr.length) out.push(`${d.shown.length ? '' : 'you haven’t beaten '}${d.tr.length} trainer${d.tr.length > 1 ? 's' : ''} on the way${d.shown.length ? ` ${d.tr.length > 1 ? 'aren’t' : 'isn’t'} beaten` : ''}`);
    if (d.mons.length) out.push(`${few(d.mons.map(r => esc(monShort(r))), 5)} ${d.mons.length > 1 ? 'aren’t' : 'isn’t'} caught`);
    if (d.faints.length) out.push(`${few(d.faints.map(r => esc(monShort(r))), 5)} ${d.faints.length > 1 ? 'haven’t' : 'hasn’t'} fainted`);
    const open = d.enc.filter(a => !d.mons.some(r => (S.run.enc[a] || {}).key === r.key));
    if (open.length) out.push(`your encounter on ${few(open.map(esc), 4)} is still open`);
    return `In the game you loaded, ${out.join('; ')}. Roll your run back to match your game?`;
  }
  /** Your answer. Rolled back: with an Undo that puts everything back as it was. */
  function olderAnswer(ask, v) {
    GL.boxOwed = true;   // then anyone else missing, whose catch has no time on it, is asked about on its own (askGone)
    const d = ask.d, keepAll = () => [...new Set((S.run.olderKeep || []).concat(d.wins.map(i => 'b' + i), d.tr.map(t => 't' + t), d.enc.map(a => 'e' + a), d.mons.concat(d.faints).map(r => 'm' + r.pid)))];
    if (v !== 'rollback') { if (v === 'keep') { S.run.olderKeep = keepAll(); store.saveRun(); } return; }
    const was = plain({ beaten: S.run.beaten, tr: S.run.tr || {}, enc: S.run.enc || {}, at: S.run.at || null, lvlAsked: S.run.lvlAsked != null ? S.run.lvlAsked : null }), cap = capNow();
    const back = d.faints.map(r => ({ r, box: r.box, died: r.died })), mons = d.mons.filter(r => S.roster.includes(r));
    const wins = new Set(d.wins), tr = new Set(d.tr), enc = new Set(d.enc);
    S.run.beaten = S.run.beaten.filter(i => !wins.has(i));
    S.run.tr = Object.fromEntries(Object.entries(S.run.tr || {}).filter(([id]) => !tr.has(id)));
    S.run.enc = Object.fromEntries(Object.entries(S.run.enc || {}).filter(([a]) => !enc.has(a)));
    S.run.at = null; S.view = null; S.focus = null; S.trainerBi = null;
    if (capNow() !== cap) S.run.lvlAsked = null;   // the lower cap's question again, once you get there
    GL.lvlAskHold = GL.goneHold = Date.now() + 14000;   // the Undo first: a question would cover it
    for (const { r } of back) { r.box = GL.party.some(g => g && g.pid === r.pid) ? 'party' : 'box'; delete r.died; GL.ignore.dead.delete(r.pid); store.saveMon(r); }
    S.roster = S.roster.filter(r => !mons.includes(r));
    for (const r of mons) store.deleteMon(r.key);
    store.saveRun();
    runLog('rollback', { wins: d.shown.map(i => D.bosses[i].n), tr: d.tr.length, mons: mons.map(monShort), faints: back.map(x => monShort(x.r)), enc: d.enc });
    const nb = D.bosses[nextBoss()], more = [];
    if (d.undated.length) more.push(`Missed encounters noted before this version have no time on them, so they stay as they are (${d.undated.map(esc).join(', ')}). If you missed one after this save, open it again under All areas.`);
    addNote(`Your run matches your game again${nb ? `: next is ${esc(nb.n)}` : ''}, level cap ${capNow()}.`, () => {
      Object.assign(S.run, was, { olderKeep: keepAll() });
      for (const { r, box, died } of back) { r.box = box; r.died = died; GL.ignore.dead.add(r.pid); store.saveMon(r); }
      for (const r of mons) { if (!S.roster.includes(r)) S.roster.push(r); store.saveMon(r); }
      S.roster.sort((a, b) => (a.ord || 0) - (b.ord || 0));
      store.saveRun(); render();
    }, more);
    render();
  }
