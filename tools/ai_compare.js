// Compares the Coach's boss AI with the game's own (cases from tools/ai_cases.js, run through tools/game_ai.py).
//   NODE_PATH=... node tools/ai_compare.js out.json [app/rrdata.json] [--all]
// Per position: the move scores (the Coach's with the expected dice against the game's over its seeds), the top
// moves, and whether it switches out. Lists every difference with the Coach's reasons.
const path = require('path');
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const ALL = process.argv.includes('--all');
const cases = require(path.resolve(args[0]));
const D = require(path.resolve(args[1] || path.join(__dirname, '../app/rrdata.json')));
const mvName = id => { const m = D.moves.find(x => x.i === id); return m ? m.f : '#' + id; };
const spName = id => { const s = D.species.find(x => x.i === id); return s ? s.n : '#' + id; };
const tally = { cases: 0, errors: 0, scoresSame: 0, topSame: 0, switchSame: 0, flags: {} };
const byMove = new Map();
const out = [];
for (const c of cases) {
  if (c.error || !c.game || c.coach.error) { tally.errors++; if (ALL) out.push(`#${c.id} error: ${c.error || c.coach.error}`); continue; }
  tally.cases++;
  const me = c.a[c.aActive], you = c.p[c.pActive];
  const fl = c.game[0].flags; tally.flags[fl] = (tally.flags[fl] || 0) + 1;
  // scores by move slot
  const coach = me.moves.map(id => { const s = c.coach.scores.find(x => x.id === id); return s ? s.score : 0; });
  const gameSets = me.moves.map((id, k) => [...new Set(c.game.map(g => g.scores[k]))].sort((a, b) => a - b));
  const scoreDiff = me.moves.map((id, k) => !gameSets[k].includes(coach[k]));
  const scoresOk = !scoreDiff.some(Boolean);
  if (scoresOk) tally.scoresSame++;
  // top moves: the Coach's best-scoring moves against the game's over all seeds
  const top = Math.max(...coach), coachTop = me.moves.filter((id, k) => coach[k] === top);
  const gameTop = new Set();
  for (const g of c.game) { const t = Math.max(...g.scores.slice(0, me.moves.length)); me.moves.forEach((id, k) => { if (g.scores[k] === t) gameTop.add(id); }); }
  const topOk = coachTop.some(id => gameTop.has(id)) && [...gameTop].some(id => coachTop.includes(id));
  if (topOk) tally.topSame++;
  // switching: the game over its seeds, the Coach over its seeds (and the expected dice)
  const gSw = c.game.filter(g => g.action === 2).length, cSw = c.seeded.filter(x => x.type === 'switch').length;
  const swOk = (gSw === 0) === (cSw === 0);
  if (swOk) tally.switchSame++;
  for (const [k, id] of me.moves.entries()) if (scoreDiff[k]) {
    const key = mvName(id);
    const e = byMove.get(key) || { n: 0, ex: [] };
    e.n++; if (e.ex.length < 3) e.ex.push(`#${c.id} Coach ${coach[k]} game ${gameSets[k].join('/')}`);
    byMove.set(key, e);
  }
  if (!scoresOk || !topOk || !swOk || ALL) {
    const lines = [`#${c.id} ${c.mode} ${c.name} (${c.tid}) turn ${c.turn}${c.weather ? ' ' + c.weather : ''}: ${spName(me.species)} ${Math.round(100 * me.hp / me.stats[0])}% [${me.abilityName}] vs ${spName(you.species)} Lv${you.level} ${Math.round(100 * you.hp / you.stats[0])}%${you.status1 ? ' st' + you.status1 : ''} [${you.abilityName}]`];
    me.moves.forEach((id, k) => {
      const s = c.coach.scores.find(x => x.id === id);
      lines.push(`   ${scoreDiff[k] ? '≠' : ' '} ${mvName(id).padEnd(16)} Coach ${String(coach[k]).padStart(3)}  game ${gameSets[k].join('/').padEnd(8)} ${s && s.why && s.why.length ? s.why.join('; ') : ''}`);
    });
    if (!swOk) lines.push(`   switch: game ${gSw}/${c.game.length} (to ${[...new Set(c.game.filter(g => g.action === 2).map(g => spName(c.a[g.to] ? c.a[g.to].species : 0)))].join(', ')}), Coach ${cSw}/${c.seeded.length}${c.coach.type === 'switch' ? ' (' + (c.coach.why || '') + ')' : ''}`);
    if (!topOk) lines.push(`   top: Coach ${coachTop.map(mvName).join('/')}, game ${[...gameTop].map(mvName).join('/')}`);
    out.push(lines.join('\n'));
  }
}
console.log(out.join('\n'));
console.log('\nmoves whose scores differ:', [...byMove.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `${k} ×${v.n} (${v.ex.join(', ')})`).join('\n  '));
console.log(`\n${tally.cases} positions (${tally.errors} errors): scores the same ${tally.scoresSame}, top move the same ${tally.topSame}, switch decision the same ${tally.switchSame}; game AI flags ${JSON.stringify(tally.flags)}`);
