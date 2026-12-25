// Scorecard: grades the Coach from saved play logs, so an update can be held to numbers before it goes out.
//
//   node tools/scorecard.js <logs: folder or files> [--runs 15,17] [--by run|version] [--json out.json]
//                           [--baseline file.json]   compares with the file; writes it when it isn't there yet
//
// Logs are the database exports of two collections: battle logs (docs with `turns`) and run-log pages (docs with `ev`).
// A file can be .json (one doc, a list, or { data: doc }) or one doc a line (.jsonl, .jl). They are play data: keep them,
// and the baseline files made from them, OUTSIDE this public repository.
//
// What it counts (every number carries the count behind it):
//   reads      the foe's move called on the card: right, right on the second guess ("or X"), missed. Singles and doubles
//              apart, turn 1 apart, status moves apart, spread moves in doubles, the most missed calls
//   plans      what the plan in force when a fight started said (win, no losses) against how the fights went
//   waits      Plan and Plan again presses, to the answer in the log (Think harder's apart)
//   setups     party set-ups the Coach pressed: steps, minutes, how they ended; moves learned and later swapped back
//   risk       a singles pick's stated risk against whether that Pokémon fainted that turn or the next two
//   turns      seconds a turn took
//   followed   how often what you did was what the card said
const fs = require('fs'), path = require('path');

const strip = n => String(n || '').replace(/ \(.*\)$/, '');
const pctOf = (n, d) => (d ? Math.round(1000 * n / d) / 10 : null);
const quant = (v, p) => { if (!v.length) return null; const s = v.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const r1 = x => (x == null ? null : Math.round(10 * x) / 10);
const mean = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);

/** The docs in some files or folders: { fights, events }. Doubled docs (the same key exported twice) count once. */
function load(paths) {
  const files = [];
  const walk = p => { if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p).sort()) walk(path.join(p, f)); else if (/\.(json|jsonl|jl)$/.test(p)) files.push(p); };
  paths.forEach(walk);
  const docs = [], bad = [];
  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8');
    let list;
    try { list = [].concat(JSON.parse(txt)); }
    catch (e) { list = []; for (const l of txt.split('\n')) if (l.trim()) try { list.push(JSON.parse(l)); } catch (e2) { bad.push(f); } }
    docs.push(...list);
  }
  return Object.assign(sort(docs), { bad });
}
function sort(docs) {
  const fights = new Map(), pages = new Map();
  for (const x of docs) {
    const d = x && x.data && typeof x.data === 'object' ? x.data : x; if (!d) continue;
    if (Array.isArray(d.turns)) { const k = d.key || `${d.run}|${d.started}`, o = fights.get(k); if (!o || (d.updated || 0) >= (o.updated || 0)) fights.set(k, d); }
    else if (Array.isArray(d.ev)) { const k = `${d.run}|${d.page}`, o = pages.get(k); if (!o || (d.updated || 0) >= (o.updated || 0)) pages.set(k, d); }
  }
  const events = [...pages.values()].flatMap(p => p.ev.map(e => Object.assign({ run: p.run }, e))).sort((a, b) => a.at - b.at);
  return { fights: [...fights.values()].sort((a, b) => (a.started || 0) - (b.started || 0)), events };
}
/** The app version in use at a time: the last page opened before it (null before the first one logged). */
function versionAt(events) {
  const open = events.filter(e => e.k === 'open' && e.v);
  return at => { let v = null; for (const e of open) { if (e.at > at) break; v = e.v; } return v; };
}
/** Your own Pokémon that fainted. A partner trainer's are in the log's faints too: only names of the team you brought
 *  count (a form in brackets on either side is the same Pokémon). */
function ownFaints(d) {
  const mine = new Set((d.you || []).map(m => strip(m.name)));
  return (d.faints || []).filter(f => mine.has(strip(f.name)));
}

/** moves: name -> { status, spread } */
function moveTable(D) {
  const t = {};
  for (const m of (D && D.moves) || []) if (m) for (const n of [m.f, m.n]) if (n && !t[n]) t[n] = { status: m.k === 'X' || m.k === 'O', spread: m.tg === 8 || m.tg === 32 };
  return t;
}
function reads(fights, moves) {
  const z = () => ({ n: 0, right: 0, second: 0, miss: 0 });
  const out = { singles: z(), doubles: z(), turn1: z(), later: z(), status: z(), attack: z() }, pairs = {}, spread = { called: 0, right: 0, some: 0, used: 0 }, byMove = {};
  for (const d of fights) for (const c of d.checks || []) {
    if (!c.actual || !c.predicted) continue;
    const how = c.ok ? 'right' : c.flagged ? 'second' : 'miss';
    const add = k => { out[k].n++; out[k][how]++; };
    add(d.doubles ? 'doubles' : 'singles');
    const a = moves[c.actual] || {}, p = moves[c.predicted] || {};
    if (!d.doubles) { add(c.t === 1 ? 'turn1' : 'later'); add(a.status ? 'status' : 'attack'); }
    else { if (p.spread) { spread.called++; if (c.ok) spread.right++; if (a.spread) spread.some++; } if (a.spread) spread.used++; }
    if (a.status) { const m = byMove[c.actual] = byMove[c.actual] || { n: 0, right: 0 }; m.n++; if (c.ok) m.right++; }
    if (how === 'miss') { const k = `${strip(c.mon)}: said ${c.predicted}, used ${c.actual}`; pairs[k] = (pairs[k] || 0) + 1; }
  }
  const missed = Object.entries(pairs).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 20).map(([what, n]) => ({ what, n }));
  return Object.assign(out, { spread, byMove, missed });
}

const BUCKETS = [[100, 100, '100'], [95, 99.99, '95-99'], [80, 94.99, '80-94'], [50, 79.99, '50-79'], [0, 49.99, 'under 50']];
/** Each fight with the plan in force when it started: the last answer for it, after the last fight of that name. The run
 *  log names a fight by its trainer alone, so two Grunts in a row can still be taken for one another. */
function planned(fights, events) {
  const by = new Map(), last = {}, out = [];
  for (const e of events) if ((e.k === 'plan' || e.k === 'planKept') && e.f) { const k = `${e.run}|${e.f}`; if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  for (const d of fights) {
    const k = `${d.run}|${d.fight}`, from = last[k] || 0; last[k] = d.ended || d.updated || d.started;
    if (d.trial) continue;
    const p = (by.get(k) || []).filter(e => e.at > from && e.at <= d.started);
    // planKept has the win only: the plan it kept says the rest
    const clean = p.filter(e => e.clean != null).pop(); if (!clean) continue;
    out.push({ d, win: clean.win, clean: clean.clean, lost: ownFaints(d).length, won: d.result === 'won' });
  }
  return out;
}
function plans(fights, events) {
  const L = planned(fights, events), side = l => {
    const o = { n: l.length, said: r1(mean(l.map(x => x.clean))), clean: l.filter(x => x.won && !x.lost).length, saidWin: r1(mean(l.map(x => x.win).filter(x => x != null))), won: l.filter(x => x.won).length, buckets: {} };
    for (const [lo, hi, name] of BUCKETS) { const b = l.filter(x => x.clean >= lo && x.clean <= hi); if (b.length) o.buckets[name] = { n: b.length, said: r1(mean(b.map(x => x.clean))), clean: b.filter(x => x.won && !x.lost).length }; }
    return o;
  };
  return { singles: side(L.filter(x => !x.d.doubles)), doubles: side(L.filter(x => x.d.doubles)) };
}

const PRESS = new Set(['lock', 'planAgain', 'planHarder']);
/** Each press that got a plan, and how long it took. A lock on a fight already planned, one stopped by another press for
 *  another fight, and one left (unlock, or the page opened again) before the answer have none. */
function waits(events) {
  const out = [], open = {}, box = {};
  for (const e of events) {
    if (e.k === 'team' || e.k === 'open') { if (e.k === 'open') delete open[e.run]; continue; }
    if (PRESS.has(e.k)) { open[e.run] = { at: e.at, f: e.f, k: e.k }; continue; }
    const p = open[e.run]; if (!p) continue;
    if (e.k === 'planStopped' || (e.k === 'unlock' && e.f === p.f)) { delete open[e.run]; continue; }
    if ((e.k === 'plan' || e.k === 'planKept') && e.f === p.f) {
      out.push({ run: e.run, f: e.f, at: p.at, press: p.k, s: (e.at - p.at) / 1000, kept: e.k === 'planKept', win: e.win, clean: e.clean });
      delete open[e.run];
    }
  }
  return out;
}
function waitStats(events) {
  const all = waits(events), W = all.filter(x => x.press !== 'planHarder'), s = W.map(x => x.s), h = all.filter(x => x.press === 'planHarder');
  const easy = W.filter(x => x.clean === 100 && !x.kept);
  return { n: W.length, median: r1(quant(s, 0.5)), p90: r1(quant(s, 0.9)), max: r1(s.length ? Math.max(...s) : null), minutes: r1(s.reduce((a, b) => a + b, 0) / 60),
    easy: { n: easy.length, median: r1(quant(easy.map(x => x.s), 0.5)) },
    harder: { n: h.length, presses: events.filter(e => e.k === 'planHarder').length, kept: h.filter(x => x.kept).length, keptMinutes: r1(h.filter(x => x.kept).reduce((a, x) => a + x.s, 0) / 60) } };
}

function setups(events) {
  const S = events.filter(e => e.k === 'setup'), ops = {}, why = {};
  let ms = 0, timed = 0;
  // a set-up's log line is written when it ends; it started at the first "Setting up your party" card since the last one
  const start = {};
  for (const e of events) {
    if (e.k === 'card' && e.mode === 'setup') { if (start[e.run] == null) start[e.run] = e.at; }
    else if (e.k === 'setup') { if (start[e.run] != null) { ms += e.at - start[e.run]; timed++; start[e.run] = null; } }
    else if (e.k === 'open') start[e.run] = null;
  }
  for (const e of S) { for (const c of e.ops || '') ops[c] = (ops[c] || 0) + 1; why[e.why || '?'] = (why[e.why || '?'] || 0) + 1; }
  const steps = Object.values(ops).reduce((a, b) => a + b, 0);
  // (v142) one line a job, with how many of the six matched the plan after it; and each planned fight, as it began
  const E = events.filter(e => e.k === 'setupEnd'), full = x => { const m = /^(\d+) of (\d+)$/.exec(x || ''); return !!m && m[1] === m[2]; };
  const F = events.filter(e => e.k === 'fight' && e.match);
  const jobs = { n: E.length, matched: E.filter(e => full(e.match)).length, named: E.filter(e => full(e.match) || (e.left || []).length).length }, fought = { n: F.length, asPlanned: F.filter(e => full(e.match)).length };
  return Object.assign({ jobs, fought, n: S.length, steps, moveSteps: (ops.r || 0) + (ops.t || 0), minutes: r1(ms / 60000), timed, ops, why }, undone(events));
}
/** Moves learned that a later change took off the same Pokémon again in favour of one it had forgotten. From the run
 *  log's team lines: "Mon: learned A, forgot B". */
function undone(events) {
  const lost = {}, out = { moveChanges: 0, swappedBack: 0 };
  for (const e of events) if (e.k === 'team') for (const l of e.d || []) {
    const m = /^(.+?): (.+)$/.exec(l); if (!m) continue;
    const got = [...m[2].matchAll(/learned ([^,;]+)/g)].map(x => x[1].trim()), gone = [...m[2].matchAll(/forgot ([^,;]+)/g)].map(x => x[1].trim());
    const k = `${e.run}|${m[1]}`, old = lost[k] = lost[k] || new Set();
    for (const g of got) { out.moveChanges++; if (old.has(g)) { out.swappedBack++; old.delete(g); } }
    for (const g of gone) old.add(g);
  }
  return out;
}

const RISKS = [[0, 9, '0-9'], [10, 49, '10-49'], [50, 89, '50-89'], [90, 99, '90-99'], [100, 100, '100']];
function risk(fights) {
  const out = {}; for (const r of RISKS) out[r[2]] = { n: 0, fainted: 0 };
  for (const d of fights) {
    if (d.doubles || d.trial) continue;
    const down = ownFaints(d);
    for (const t of d.turns) {
      const c = (t.calls || []).filter(x => x.k === 'pick' && x.risk != null).pop(); if (!c) continue;
      // the risk is the Pokémon's that's in after the pick: the one switched to, else the one out
      const sw = /^Switch to (.+)$/i.exec(c.rec || ''), who = sw ? sw[1] : t.start && t.start.p && t.start.p[0] && t.start.p[0].n; if (!who) continue;
      if (c.rec !== t.shown && t.shown) continue;
      const b = RISKS.find(r => c.risk >= r[0] && c.risk <= r[1]); if (!b) continue;
      const x = out[b[2]]; x.n++;
      if (down.some(f => strip(f.name) === strip(who) && f.turn >= t.t && f.turn <= t.t + 2)) x.fainted++;
    }
  }
  return out;
}
function turnTimes(fights) {
  const of = dbl => { const s = fights.filter(d => !!d.doubles === dbl).flatMap(d => d.turns.map(t => t.secs)).filter(x => x > 0); return { n: s.length, median: quant(s, 0.5), p90: quant(s, 0.9) }; };
  return { singles: of(false), doubles: of(true) };
}
function followed(fights) {
  let n = 0, same = 0;
  for (const d of fights) if (!d.doubles) for (const t of d.turns) {
    if (!t.shown || !(t.you || []).length) continue;
    const did = String(t.you[0]).replace(/^.*?: /, '').toLowerCase(), said = String(t.shown).replace(/^Use /, '').toLowerCase();
    n++; if (did === said || said.startsWith(did + ' ')) same++;
  }
  return { n, same };
}
function deaths(fights) {
  const of = dbl => { const l = fights.filter(d => !!d.doubles === dbl && !d.trial); return { fights: l.length, lost: l.reduce((a, d) => a + ownFaints(d).length, 0) }; };
  return { singles: of(false), doubles: of(true) };
}

function score(docs, opts) {
  const o = opts || {}, S = docs.fights && docs.events ? docs : sort(docs), ver = versionAt(S.events);
  const pick = f => ({ fights: S.fights.filter(d => f(d.run, d.started)), events: S.events.filter(e => f(e.run, e.at)) });
  const moves = o.moves || {};
  const one = X => ({ fights: X.fights.length, deaths: deaths(X.fights), reads: reads(X.fights, moves), plans: plans(X.fights, X.events), waits: waitStats(X.events), setups: setups(X.events), risk: risk(X.fights), turns: turnTimes(X.fights), followed: followed(X.fights) });
  const inRuns = r => !o.runs || o.runs.includes(r);
  const res = { all: one(pick(r => inRuns(r))) };
  if (o.by) {
    const key = o.by === 'version' ? (r, at) => ver(at) || 'unknown' : r => `run ${r}`;
    const names = [...new Set(S.fights.map(d => (inRuns(d.run) ? key(d.run, d.started) : null)).concat(S.events.map(e => (inRuns(e.run) ? key(e.run, e.at) : null))).filter(Boolean))];
    names.sort((a, b) => (parseInt(a.replace(/\D/g, ''), 10) || 0) - (parseInt(b.replace(/\D/g, ''), 10) || 0));
    res.by = {}; for (const n of names) res.by[n] = one(pick((r, at) => inRuns(r) && key(r, at) === n));
  }
  return res;
}

/** The numbers an update is held to: name -> { v, n, up: true when higher is better }. */
function metrics(s) {
  const m = {}, put = (k, v, n, up) => { if (v != null && n) m[k] = { v, n, up }; };
  for (const k of ['singles', 'doubles', 'turn1', 'status']) { put(`reads ${k}: right %`, pctOf(s.reads[k].right, s.reads[k].n), s.reads[k].n, true); put(`reads ${k}: missed %`, pctOf(s.reads[k].miss, s.reads[k].n), s.reads[k].n, false); }
  put('spread calls right %', pctOf(s.reads.spread.right, s.reads.spread.called), s.reads.spread.called, true);
  for (const k of ['singles', 'doubles']) { const p = s.plans[k]; if (p.n) put(`plans ${k}: no-loss said minus got (points)`, r1(Math.abs(p.said - 100 * p.clean / p.n)), p.n, false); }
  put('plan wait: median s', s.waits.median, s.waits.n, false); put('plan wait: p90 s', s.waits.p90, s.waits.n, false);
  put('Think harder: kept the same %', pctOf(s.waits.harder.kept, s.waits.harder.n), s.waits.harder.n, false);
  put('set-up: steps each', r1(s.setups.steps / (s.setups.n || 1)), s.setups.n, false);
  put('set-ups that ended with all six matching %', pctOf(s.setups.jobs.matched, s.setups.jobs.n), s.setups.jobs.n, true);
  put('planned fights begun as planned %', pctOf(s.setups.fought.asPlanned, s.setups.fought.n), s.setups.fought.n, true);
  put('moves swapped back %', pctOf(s.setups.swappedBack, s.setups.moveChanges), s.setups.moveChanges, false);
  const hi = ['90-99', '100'].map(k => s.risk[k]), n = hi[0].n + hi[1].n; put('risk 90+: really fainted %', pctOf(hi[0].fainted + hi[1].fainted, n), n, true);
  for (const k of ['singles', 'doubles']) { put(`turn time ${k}: median s`, s.turns[k].median, s.turns[k].n, false); put(`lost a fight ${k}`, Math.round(100 * s.deaths[k].lost / (s.deaths[k].fights || 1)) / 100, s.deaths[k].fights, false); }
  return m;
}
/** Each number then and now; a percentage's change counts as worse only when it's outside the noise of its counts. */
function compare(was, now) {
  return Object.keys(Object.assign({}, was, now)).map(k => {
    const a = was[k], b = now[k]; if (!a || !b) return { k, was: a ? a.v : null, now: b ? b.v : null, verdict: a ? 'gone' : 'new' };
    const d = b.v - a.v, better = b.up ? d > 0 : d < 0;
    let tol = Math.max(0.05 * Math.abs(a.v), 1e-9);
    if (/%/.test(k)) { const v = x => x.v * (100 - x.v) / x.n; tol = Math.max(1, 2 * Math.sqrt(v(a) + v(b))); }
    return { k, was: a.v, now: b.v, verdict: Math.abs(d) <= tol ? 'same' : better ? 'better' : 'worse' };
  });
}

function text(s, name) {
  const L = [], of = (a, b) => `${a}/${b} (${b ? Math.round(100 * a / b) : 0}%)`, rd = x => `right ${of(x.right, x.n)}, second guess ${x.second}, missed ${of(x.miss, x.n)}`;
  L.push(`== ${name}: ${s.fights} fights`);
  for (const k of ['singles', 'doubles']) if (s.deaths[k].fights) L.push(`   ${k}: ${s.deaths[k].lost} of yours lost in ${s.deaths[k].fights} fights (${(s.deaths[k].lost / s.deaths[k].fights).toFixed(2)} each)`);
  L.push('Reads of the foe’s move');
  for (const [k, n] of [['singles', 'singles'], ['turn1', '  turn 1'], ['later', '  later'], ['status', '  status moves'], ['attack', '  attacks'], ['doubles', 'doubles']]) if (s.reads[k].n) L.push(`   ${n}: ${rd(s.reads[k])}`);
  if (s.reads.spread.called) L.push(`   doubles, spread moves: called ${s.reads.spread.called}, right ${s.reads.spread.right}, some spread move ${s.reads.spread.some}; used ${s.reads.spread.used}`);
  L.push('Plans: no losses, said and got');
  for (const k of ['singles', 'doubles']) { const p = s.plans[k]; if (!p.n) continue; L.push(`   ${k}: ${p.n} fights, said ${p.said}%, got ${of(p.clean, p.n)}; won ${of(p.won, p.n)}, said ${p.saidWin}%`); for (const [b, x] of Object.entries(p.buckets)) L.push(`      ${b}: said ${x.said}%, got ${of(x.clean, x.n)}`); }
  const w = s.waits; if (w.n) L.push(`Plan waits: ${w.n}, median ${w.median} s, p90 ${w.p90} s, longest ${w.max} s, ${w.minutes} min in all; ${w.easy.n} came back 100% no loss (median ${w.easy.median} s)`);
  if (w.harder.presses) L.push(`   Think harder: ${w.harder.presses} presses, ${w.harder.n} answered, ${w.harder.kept} kept the same plan (${w.harder.keptMinutes} min)`);
  const u = s.setups; if (u.n) { L.push(`Set-ups: ${u.n}, ${u.steps} steps (${u.moveSteps} relearner or TM), ${u.minutes} min over ${u.timed}; ended ${Object.entries(u.why).map(([k, n]) => `${k} ${n}`).join(', ')}`); }
  if (u.jobs.n) L.push(`   by press: ${u.jobs.n}, all six matching after ${of(u.jobs.matched, u.jobs.n)}, matching or saying what's left ${of(u.jobs.named, u.jobs.n)}`);
  if (u.fought.n) L.push(`   planned fights begun exactly as planned: ${of(u.fought.asPlanned, u.fought.n)}`);
  if (u.moveChanges) L.push(`   moves learned ${u.moveChanges}, back to one it had dropped ${u.swappedBack}`);
  L.push('Risk said on a singles pick, and fainted within three turns: ' + Object.entries(s.risk).filter(x => x[1].n).map(([b, x]) => `${b}: ${of(x.fainted, x.n)}`).join('; '));
  L.push(`Turn time: singles median ${s.turns.singles.median} s, p90 ${s.turns.singles.p90}; doubles median ${s.turns.doubles.median} s, p90 ${s.turns.doubles.p90}`);
  if (s.followed.n) L.push(`Did what the card said (singles): ${of(s.followed.same, s.followed.n)}`);
  return L;
}

module.exports = { sort, load, score, metrics, compare, moveTable, ownFaints, waits, planned, versionAt, text };

if (require.main === module) {
  const args = process.argv.slice(2), opt = {}, paths = [];
  while (args.length) { const a = args.shift(); if (a.startsWith('--')) opt[a.slice(2)] = args.shift(); else paths.push(a); }
  if (!paths.length) { console.log('usage: node tools/scorecard.js <logs> [--runs 15,17] [--by run|version] [--json out.json] [--baseline file.json]'); process.exit(1); }
  const docs = load(paths);
  if (!docs.fights.length && !docs.events.length) { console.log('no battle logs or run-log pages in there'); process.exit(1); }
  if (docs.bad.length) console.log(`${docs.bad.length} unreadable lines skipped`);
  const s = score(docs, { by: opt.by, runs: opt.runs ? opt.runs.split(',').map(Number) : null, moves: moveTable(require('../app/rrdata.json')) });
  console.log(text(s.all, opt.runs ? `runs ${opt.runs}` : 'all runs').join('\n'));
  console.log('Most missed: ' + s.all.reads.missed.slice(0, 10).map(x => `${x.what} (${x.n})`).join('; '));
  for (const [n, x] of Object.entries(s.by || {})) console.log('\n' + text(x, n).join('\n'));
  if (opt.json) fs.writeFileSync(opt.json, JSON.stringify(s, null, 1));
  if (opt.baseline) {
    const m = metrics(s.all);
    if (!fs.existsSync(opt.baseline)) { fs.writeFileSync(opt.baseline, JSON.stringify(m, null, 1)); console.log(`\nbaseline written: ${opt.baseline}`); }
    else {
      const c = compare(JSON.parse(fs.readFileSync(opt.baseline, 'utf8')), m);
      console.log('\nAgainst the baseline'); for (const x of c) console.log(`   ${x.verdict.padEnd(6)} ${x.k}: ${x.was} -> ${x.now}`);
      if (c.some(x => x.verdict === 'worse')) process.exitCode = 2;
    }
  }
}
