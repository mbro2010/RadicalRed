// Replay saved battle logs through the simulator (app/replay.js) and print what didn't match: the boss AI's picks,
// damage outside the range of rolls, who moved first, and turns the simulator now plays differently.
// Usage: node tools/replay_logs.js <folder or .json files>
// A log is one battle as the Coach saves it (app.js fightDoc); a file can hold one log, a list of them, or a database
// export ({ data: log }). Logs are your own play data: keep them out of the repository.
const fs = require('fs'), path = require('path');
const C = require('@smogon/calc');
const D = require('../app/rrdata.json');
const E = require('../app/engine.js')(C, D);
const SIM = require('../app/sim.js')(E);
const R = require('../app/replay.js')(E, SIM);

const files = [];
for (const a of process.argv.slice(2)) {
  const st = fs.statSync(a);
  if (st.isDirectory()) (function walk(dir) { for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.json')) files.push(p); } })(a);
  else files.push(a);
}
if (!files.length) { console.log('usage: node tools/replay_logs.js <folder or .json files>'); process.exit(1); }
const logs = [];
for (const f of files) {
  let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { console.log(`${f}: not JSON`); continue; }
  for (const x of [].concat(j)) { const d = x && x.data && x.data.turns ? x.data : x; if (d && Array.isArray(d.turns)) logs.push(d); }
}
logs.sort((a, b) => (a.started || 0) - (b.started || 0));
const total = { ai: 0, top: 0, miss: 0, dmg: 0, dmgOk: 0, order: 0, orderOk: 0 };
for (const d of logs) {
  E.setMode(d.mode === 'normal' ? 'normal' : 'hardcore');
  const r = R.check(d);
  console.log(`\n== ${d.fight || '?'} (run ${d.run || '?'}, ${d.mode || 'hardcore'}, ${(d.turns || []).length} turns, ${d.result || '?'})`);
  console.log(R.summary(r));
  for (const l of R.details(r)) console.log('  ' + l);
  total.ai += r.ai.n; total.top += r.ai.top; total.miss += r.ai.miss; total.dmg += r.dmg.n; total.dmgOk += r.dmg.ok; total.order += r.order.n; total.orderOk += r.order.ok;
}
console.log(`\n${logs.length} logs. The AI's first pick ${total.top}/${total.ai}, never ${total.miss}; damage in range ${total.dmgOk}/${total.dmg}; order ${total.orderOk}/${total.order}.`);
