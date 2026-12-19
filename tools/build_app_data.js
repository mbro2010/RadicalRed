// Build the single data file the Nuzlocke Coach app loads (app/rrdata.json)
// from the extracted ROM data.
//
// usage: node tools/build_app_data.js data app/rrdata.json
const fs = require('fs');
const path = require('path');

const D = process.argv[2] || 'data';
const OUT = process.argv[3] || 'app/rrdata.json';
const read = f => JSON.parse(fs.readFileSync(path.join(D, f), 'utf8'));

const species = read('species.json');
const moves = read('moves.json');
const abilityNames = read('abilities.json');
const abilityText = read('ability_descriptions.json');
const items = read('items.json');
const itemEffects = read('item_effects.json');
const moveLists = read('move_lists.json');
const natures = read('natures.json');
const learn = read('learnsets.json');
const tms = read('tms.json');
const calc = read('calc_names.json');
const trainers = Object.fromEntries(read('trainers.json').map(t => [t.id, t]));
const order = read('hardcore_order.json');
const caps = read('level_caps.json');
const restrictions = read('restrictions.json');

const STAT = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
// Every trainer's party as the game's own party builder makes it (tools/game_parties.py runs it in an emulator): it
// fills in what the tables leave to the game. Regular-table trainers' natures and abilities come from a personality the
// game works out from the trainer's name and species (the same every time); Arceus takes its Plate's form and Keldeo
// its Resolute form. Fields the game leaves to chance (three trainers' abilities) stay open.
const gameParties = fs.existsSync(path.join(D, 'game_parties.json')) ? read('game_parties.json') : null;
const speciesById = Object.fromEntries(species.map(s => [s.id, s]));
const gameWarnings = [];
function fromGame(party, tid, mode) {
  const g = gameParties && gameParties[mode] && gameParties[mode][tid];
  if (!g) return party;
  const random = (gameParties.random || {})[`${mode}:${tid}`] || {};
  return party.map((m, k) => {
    const x = g[k];
    if (!x) return m;
    const out = Object.assign({}, m);
    const sameKind = (speciesById[x.s] || {}).name === (speciesById[m.s] || {}).name;
    if (x.s !== m.s && sameKind) out.s = x.s;
    else if (x.s !== m.s) { gameWarnings.push(`${mode} trainer ${tid} #${k + 1}: species ${m.s} here, ${x.s} in the game`); return m; }
    if (out.nat == null) out.nat = x.nat;
    const rolled = random[k] && random[k].fields.includes('ab');
    if (out.ab == null && !rolled) out.ab = x.ab;
    if (rolled) out.abr = random[k].ab;   // the game rolls one of these each battle (the Coach plans with the first slot)
    if (out.nat !== x.nat) gameWarnings.push(`${mode} trainer ${tid} #${k + 1}: nature ${out.nat} here, ${x.nat} in the game`);
    if ((out.it || 0) !== (x.it || 0)) gameWarnings.push(`${mode} trainer ${tid} #${k + 1}: item ${out.it} here, ${x.it} in the game`);
    if ((out.mv || []).join() !== x.mv.join()) gameWarnings.push(`${mode} trainer ${tid} #${k + 1}: moves differ`);
    return out;
  });
}

// ---------- species ----------
const firstIdByName = {};
for (const s of species) if (s.name && !(s.name in firstIdByName)) firstIdByName[s.name] = s.id;
const evolutionsAll = read('evolutions.json');
const weights = read('weights.json');             // the battle code's own weights (hectograms), from tools/extract_weights.py
const outSpecies = [];
for (const s of species) {
  const m = calc.species[s.id];
  if (!m || !s.name || s.name === '?' || s.name === 'Bad Egg') continue;
  if (/^UNOWN./.test(s.name)) continue;
  const alt = firstIdByName[s.name] !== s.id;
  let display = s.name;
  if (m.calc && m.calc.includes('-') && m.exact) display = m.calc;            // e.g. Raichu-Alola, Charizard-Mega-X
  else if (alt) display = `${s.name} (${s.types.join('/')})`;                  // Radical Red's own forms
  else if (!m.custom && m.calc && m.calc.toLowerCase().replace(/[^a-z0-9]/g, '') !== s.name.toLowerCase().replace(/[^a-z0-9]/g, '')
           && !m.calc.includes('-')) display = m.calc;                           // full name for shortened ones
  const battleOnly = /-(Mega|Gmax|Primal|Eternamax|Ultra)/.test(m.calc || '') || /-Mega/.test(display);
  outSpecies.push({
    i: s.id, n: display, g: s.name, c: m.calc, t: s.types,
    s: STAT.map(k => s.base[k]),
    a: [s.abilities[0], s.abilities[1], s.hiddenAbility].map(x => x ? x.trim() : null),
    w: m.weightkg || 10, gr: s.growthRate || 0, gd: s.genderRatio,
    ...((evolutionsAll[s.id] || []).some(e => e.method && e.method !== 0xFE) ? { ce: 1 } : {}),   // can evolve, as Eviolite checks it
    ...(weights[s.id] != null ? { wt: weights[s.id] } : {}),
    ...(battleOnly ? { bo: 1 } : {}),
    ...(m.custom ? { x: 1 } : {}),
  });
}

// ---------- moves ----------
const outMoves = [];
for (const m of moves) {
  const c = calc.moves[m.id];
  if (!c) continue;
  outMoves.push({
    i: m.id, n: m.name, f: c.calc || m.name, c: c.calc, t: m.type, p: m.power, a: m.accuracy,
    k: { physical: 'P', special: 'S', status: 'X' }[m.category], r: m.priority, z: m.zPower, e: m.effect, ec: m.effectChance, tg: m.target,
    fl: m.flags,                                    // the game's move flags (1 = makes contact)
    ...(c.custom ? { x: 1 } : {}),
  });
}
const moveIdByName = {};
for (const m of moves) if (m.name && !(m.name in moveIdByName)) moveIdByName[m.name] = m.id;

// ---------- abilities ----------
const outAbilities = {};
abilityNames.forEach((raw, i) => {
  if (!i || i > 255 || !raw) return;
  const name = raw.trim();
  const key = name === 'As One' ? `As One#${i}` : name;
  const c = key in calc.abilities ? calc.abilities[key] : undefined;
  if (outAbilities[name] && name !== 'As One') return;
  outAbilities[name] = { c: c === undefined ? null : c, d: abilityText[name] || '', ...(c === null ? { x: 1 } : {}) };
});
outAbilities['As One'] = { c: 'As One (Glastrier)', d: abilityText['As One'] || '' };

// ---------- items ----------
const outItems = {};
const itemIdByName = {};
for (const [id, name] of Object.entries(items)) if (name && !(name in itemIdByName)) itemIdByName[name] = +id;
for (const [id, name] of Object.entries(items)) {
  if (!name || /^Free Space|^\?+$/.test(name)) continue;
  outItems[id] = { n: name, c: calc.items[id] || null };
  const he = itemEffects[id];
  if (he && (he[0] || he[1])) { outItems[id].he = he[0]; outItems[id].hq = he[1]; }   // hold effect and its number (a type, a %)
}

// ---------- learnsets ----------
const tmMoves = tms.map(t => t.move);
const outLearn = {};
for (const s of outSpecies) {
  const L = learn[s.i];
  if (!L) continue;
  outLearn[s.i] = { l: L.levelup.filter(([, mv]) => mv > 0), t: L.tm };
}
// move tutors: learn[species].u = tutor move ids
const tutors = read('tutors.json');
for (const [sid, idx] of Object.entries(tutors.species)) if (outLearn[sid]) outLearn[sid].u = idx.map(k => tutors.moves[k].id).filter(Boolean);

// ---------- teams outside Hardcore ----------
// Outside Hardcore, the party builder looks a trainer up in the Normal boss records first (108 bosses), then in the
// records used in every mode, else takes the regular trainer table with its EV/IV/nature spread (NOTES.md). Regular
// trainers get the last two in any mode. Minimal Grinding (always on in Hardcore, and the Normal Mode the Coach
// supports) skips the EVs, so none are kept.
const TYPE_NAMES = { 0: 'Normal', 1: 'Fighting', 2: 'Flying', 3: 'Poison', 4: 'Ground', 5: 'Rock', 6: 'Bug', 7: 'Ghost', 8: 'Steel',
  10: 'Fire', 11: 'Water', 12: 'Grass', 13: 'Electric', 14: 'Psychic', 15: 'Ice', 16: 'Dragon', 17: 'Dark' };
const HP_ORDER = ['Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'];
/** IVs of 31 or 30 that give a Hidden Power type (as many 31s as possible), in the app's order hp, atk, def, spa, spd, spe. */
function hpIVs(type) {
  let best = null;
  for (let bits = 0; bits < 64; bits++) {
    const b = [0, 1, 2, 3, 4, 5].map(i => (bits >> i) & 1);   // hp, atk, def, spe, spa, spd
    if (HP_ORDER[Math.floor((b[0] + 2 * b[1] + 4 * b[2] + 8 * b[3] + 16 * b[4] + 32 * b[5]) * 15 / 63)] !== type) continue;
    const n = b.filter(Boolean).length;
    if (!best || n > best.n) best = { n, b };
  }
  const iv = (best ? best.b : [1, 1, 1, 1, 1, 1]).map(x => (x ? 31 : 30));
  return [iv[0], iv[1], iv[2], iv[4], iv[5], iv[3]];
}
const ivList = v => [v.hp, v.atk, v.def, v.spa, v.spd, v.spe];
/** A Pokemon from a 28-byte boss record (Hardcore, Normal or every mode). */
const recordMon = m => ({ s: m.speciesId, lv: m.level ?? null, rel: m.relativeToPlayerMax ?? null, iv: ivList(m.ivs),
  nat: m.natureId, ab: m.ability, it: m.itemId || null, mv: m.moveIds, ...(m.raw && m.raw.b27 ? { st: m.raw.b27 } : {}) });
function normalTeam(t) {
  const rec = (t.normalOverride || [])[0];
  return rec ? { dbl: rec.double ? 1 : 0, party: rec.party.map(recordMon) } : regularTeam(t);
}
function regularTeam(t) {
  const ov = (t.alwaysOverride || [])[0];
  if (ov) return { dbl: ov.double ? 1 : 0, party: ov.party.map(m => ({ s: m.speciesId, lv: m.level ?? null, rel: m.relativeToPlayerMax ?? null,
    nat: m.natureId, ab: m.ability, it: m.itemId || null, mv: m.moveIds, iv: ivList(m.ivs) })) };
  return { dbl: t.double ? 1 : 0, party: t.party.map(m => {
    const sp = m.spread || {};
    return { s: m.speciesId, lv: m.level ?? null, rel: m.relativeToPlayerMax ?? null, nat: sp.natureId ?? null,
      ab: typeof m.ability === 'string' && !/^random/.test(m.ability) ? m.ability : null,   // a random slot: the app uses slot 1
      it: m.itemId || (m.item && itemIdByName[m.item]) || null,
      mv: m.moveIds && m.moveIds.length ? m.moveIds : defaultMoves(m.speciesId, m.level || 1),
      iv: m.ivs === 'spread' ? hpIVs(TYPE_NAMES[sp.hiddenPowerTypeCode]) : m.ivs && typeof m.ivs === 'object' ? ivList(m.ivs) : null };
  }) };
}
function defaultMoves(sid, lv) {
  const L = outLearn[sid];
  if (!L) return [];
  const known = [];
  // the game's initial moveset: learnset order, a move it already knows moves to the end, the last four kept
  for (const [l, mv] of L.l) if (l <= lv) { const at = known.indexOf(mv); if (at >= 0) known.splice(at, 1); known.push(mv); if (known.length > 4) known.shift(); }
  return known;
}

// ---------- bosses ----------
const MILESTONE_AFTER = {414: 'Boulder Badge', 46: 'Archer', 415: 'Cascade Badge', 416: 'Thunder Badge', 417: 'Rainbow Badge',
  348: 'Giovanni, Rocket Hideout', 53: 'Archer', 349: 'Giovanni, Silph Co.', 420: 'Marsh Badge', 418: 'Soul Badge', 61: 'May',
  419: 'Volcano Badge', 68: 'Ariana', 69: 'Giovanni', 74: 'Earth Badge', 26: 'Brendan'};
function category(t) {
  if (t.class === 'Leader') return 'gym';
  if (t.class === 'Rival' || t.class === 'Champion' || t.name === 'Terry') return 'rival';
  if (t.class === 'Elite Four') return 'e4';
  if (['Boss', 'Rocket Admin', 'Team Rocket'].includes(t.class)) return 'rocket';
  return 'other';
}
const HC = caps.hardcore;
// where each fight is: the map its trainer stands on, else the map whose scripts start it (rivals, admins, leaders)
// The weather of a fight's map: rain (light, medium, heavy), sandstorm and drought start the battle with permanent
// rain, sandstorm or sun (CFRU's ABILITYEFFECT_SWITCH_IN_WEATHER; snow and fog do nothing there with its default
// config). Where each fight is: the map the world walk met it on (tools/world_logic.py), else the maps whose people
// battle with it (tools/extract_world.py); a weather only when every one of its maps has it.
const MAP_WX = { 3: 'Rain', 5: 'Rain', 13: 'Rain', 8: 'Sand', 12: 'Sun' };
const mapWx = Object.fromEntries(read('maps.json').map(m => [m.group + '.' + m.num, MAP_WX[m.weather] || null]));
const trainerMaps = fs.existsSync(path.join(D, 'trainer_maps.json')) ? read('trainer_maps.json') : {};
const metMaps = {};
for (const mode of ['hardcore', 'normal']) {
  const f = path.join(D, `world_${mode}.json`);
  if (!fs.existsSync(f)) continue;
  for (const [tid, where] of Object.entries(read(path.basename(f)).bossesMet || {})) {
    const mk = String(where[0]).replace(/[() ]/g, '').replace(',', '.');
    (metMaps[tid] = metMaps[tid] || new Set()).add(mk);
  }
}
function fightWeather(tid) {
  const keys = metMaps[tid] ? [...metMaps[tid]] : (trainerMaps[tid] || []);
  if (!keys.length) return null;
  const w = keys.map(k => mapWx[k] || null);
  return w.every(x => x && x === w[0]) ? w[0] : null;
}
const standing = read('trainer_locations.json');
const scripted = fs.existsSync(path.join(D, 'fight_places.json')) ? read('fight_places.json') : { fights: {}, given: {} };
const bossLoc = Object.assign({}, scripted.fights, standing);
let done = 0;
const bosses = order.map((tid, i) => {
  const t = trainers[tid];
  const ov = t.hardcoreOverride.find(p => p.order === i);
  const b = {
    i, id: tid, n: t.name, cls: t.class, cat: category(t), dbl: ov.double ? 1 : 0, cap: HC[done], ...(bossLoc[tid] ? { loc: bossLoc[tid] } : {}),
    ...(fightWeather(tid) ? { wx: fightWeather(tid) } : {}),
    ai: t.aiFlags,   // the trainer's AI flags: 7 smart, 1 basic (only AIScript_Negatives)
    party: fromGame(ov.party.map(recordMon), tid, 'hardcore'),
  };
  b.mi = done;   // milestones done before this fight: the level cap in any mode is caps[mode][mi]
  // Normal Mode (with Minimal Grinding): the same fight, from the Normal boss records (else every-mode, else regular)
  const nt = normalTeam(t);
  b.np = fromGame(nt.party, tid, 'normal'); b.ndbl = nt.dbl;
  if (MILESTONE_AFTER[tid]) { b.ms = MILESTONE_AFTER[tid]; b.capAfter = HC[done + 1]; done++; }
  return b;
});
// versions of one fight (same trainer name, same point in the run) are fought in the same place: the walk meets one
for (const b of bosses) {
  if (b.wx || metMaps[b.id] || trainerMaps[b.id]) continue;
  const twin = bosses.find(x => x !== b && x.wx && x.n === b.n && x.mi === b.mi);
  if (twin) b.wx = twin.wx;
}
for (const b of bosses) if (b.cat === 'rival') {
  const last = b.party[b.party.length - 1];
  b.v = (outSpecies.find(s => s.i === last.s) || {}).n;
  const nlast = b.np[b.np.length - 1];
  if (nlast) b.nv = (outSpecies.find(s => s.i === nlast.s) || {}).n;
}

// ---------- evolutions and Mega Evolution ----------
const evolutions = read('evolutions.json');
const outEvo = {}, outMega = {};
for (const [sid, list] of Object.entries(evolutions)) {
  for (const e of list) {
    if (e.method === 0xFE) { (outMega[sid] = outMega[sid] || []).push([e.unknown === 0 ? e.param : 0, e.target, e.unknown === 0 ? 0 : e.param]); continue; }
    if (e.method === 0xFD) continue;   // Gigantamax: not in this game's battles
    (outEvo[sid] = outEvo[sid] || []).push([e.target, e.method, e.param, e.how]);
  }
}

// ---------- wild encounters by area, in story order ----------
const STORY = ['Pallet Town', 'Route 1', 'Viridian City', 'Route 22', 'Route 2', 'Viridian Forest', 'Pewter City', 'Route 3', 'Mt. Moon',
  'Route 4', 'Cerulean City', 'Route 24', 'Route 25', 'Route 5', 'Route 6', 'Vermilion City', 'S.S. Anne', 'Route 11', "Diglett's Cave",
  'Route 9', 'Route 10', 'Rock Tunnel', 'Power Plant', 'Lavender Town', 'Route 8', 'Route 7', 'Celadon City', 'Pokémon Tower',
  'Route 12', 'Route 13', 'Route 14', 'Route 15', 'Route 16', 'Route 17', 'Route 18', 'Fuchsia City', 'Safari Zone', 'Saffron City',
  'Route 19', 'Route 20', 'Seafoam Islands', 'Cinnabar Island', 'Pokémon Mansion', 'Route 21', 'One Island', 'Treasure Beach',
  'Kindle Road', 'Mt. Ember', 'Cape Brink', 'Two Island', 'Three Island', 'Bond Bridge', 'Berry Forest', 'Route 23', 'Victory Road',
  'Four Island', 'Icefall Cave', 'Five Island', 'Five Isle Meadow', 'Memorial Pillar', 'Water Labyrinth', 'Resort Gorgeous', 'Lost Cave',
  'Six Island', 'Water Path', 'Ruin Valley', 'Green Path', 'Outcast Island', 'Altering Cave', 'Pattern Bush', 'Seven Island',
  'Canyon Entrance', 'Sevault Canyon', 'Tanoby Ruins', 'Cerulean Cave'];
const encounters = read('encounters.json');
function merge(info, kind) {
  // one row per species (and rod), chances added up, level range widened
  const rows = new Map();
  for (const x of info.slots) {
    if (!x.s) continue;
    const key = x.s + (x.rod ? '|' + x.rod : '');
    const r = rows.get(key);
    if (r) { r[1] = Math.min(r[1], x.min); r[2] = Math.max(r[2], x.max); r[3] += x.pct; }
    else rows.set(key, kind === 'fish' ? [x.s, x.min, x.max, x.pct, x.rod] : [x.s, x.min, x.max, x.pct]);
  }
  return [...rows.values()].sort((a, b) => (a[4] || '').localeCompare(b[4] || '') || b[3] - a[3]);
}
// (v118) The floor or side of each map of an area that has more than one, by map (group.number). The game never names
// them: every map of a cave has its area's map section, and every map header's floor number (+0x1A) is 0, so the
// sign only ever says the area's name. These are FireRed's map names (Radical Red keeps FireRed's map numbering), each
// checked against the ROM's warps: Mt. Moon's 1F is the floor you walk in on from Route 4, B1F the small tunnels with
// the way out to Route 4's east side, B2F the floor below it with only ladders up (Archer's). Seafoam's 1F has the
// two Route 20 doors and each floor below leads to the next; the Safari Zone's Center has Fuchsia's gate and its
// north, west and east edges lead to North, West and East. The maps Radical Red adds are named by how you reach them:
// Viridian Forest's second map joins the first on its west edge; Rock Tunnel's side cave has its own door on Route 10's
// west edge (Lv 83-85); the Pokémon Tower's two (Lv 83-85) are past 7F; the Safari Zone's hidden area is off the West;
// the Mansion's secret wing is through a door on 3F.
const FLOORS = {
  '1.0': 'Main forest', '1.127': 'West side',
  '1.1': '1F', '1.2': 'B1F', '1.3': 'B2F',
  '1.36': 'Route 2 entrance', '1.37': 'Main tunnel',
  '1.81': '1F', '1.82': 'B1F', '1.123': 'Side cave (after the League)',
  '1.90': '3F', '1.91': '4F', '1.92': '5F', '1.93': '6F', '1.94': '7F', '1.125': '8F (after the League)', '1.126': 'Past 8F (after the League)',
  '1.63': 'Center', '1.64': 'East', '1.65': 'North', '1.66': 'West', '2.64': 'Hidden area (West)',
  '1.83': '1F', '1.84': 'B1F', '1.85': 'B2F', '1.86': 'B3F', '1.87': 'B4F',
  '1.59': '1F', '1.60': '2F', '1.61': '3F', '1.62': 'B1F', '2.62': 'Secret wing', '2.63': 'Secret wing, back',
  '3.39': 'North', '3.40': 'South',
  '1.97': 'Outside', '1.98': 'Summit path 1F', '1.99': 'Summit path 2F', '1.100': 'Summit path 3F', '1.103': 'Ruby path 1F',
  '1.104': 'Ruby path B1F', '1.105': 'Ruby path B2F', '1.106': 'Ruby path B3F', '1.107': 'Ruby path stairs (lower)',
  '1.108': 'Ruby path stairs (upper)',
  '1.39': '1F', '1.40': '2F', '1.41': '3F',
  '1.110': 'Entrance', '1.111': '1F', '1.112': 'B1F', '1.113': 'Back cave',
  '1.72': '1F', '1.73': '2F', '1.74': 'B1F'
};
for (let i = 0; i < 14; i++) FLOORS['2.' + (13 + i)] = 'Room ' + (i + 1);   // Lost Cave: the entrance is 2.12, then its 14 rooms
const outAreas = [];
for (const [name, maps] of Object.entries(encounters)) {
  if (name === "Oak's Lab") continue;   // a renamed Tanoby chamber slot (Unown only), not a place you can reach
  const parts = maps.map(m => {
    const k = {};
    for (const [kind, t] of Object.entries(m.methods)) {
      k[kind] = {};
      for (const [when, info] of Object.entries(t)) if (info) k[kind][when] = merge(info, kind);
    }
    const f = maps.length > 1 ? FLOORS[m.group + '.' + m.num] : null;
    if (maps.length > 1 && !f) throw new Error(`${name}: map ${m.group}.${m.num} has no floor name (FLOORS)`);
    return f ? { g: m.group, m: m.num, f, k } : { g: m.group, m: m.num, k };
  });
  let minLv = 100;
  for (const p of parts) for (const t of Object.values(p.k)) for (const rows of Object.values(t)) for (const r of rows) minLv = Math.min(minLv, r[1]);
  outAreas.push({ n: name, parts, minLv });
}
// areas with gifts or items but no wild Pokemon (Silph Co., department stores, gyms) are listed too
const findsAreas = fs.existsSync(path.join(D, 'finds.json')) ? Object.keys(read('finds.json').areas) : [];
for (const n of findsAreas) if (!outAreas.some(a => a.n === n)) outAreas.push({ n, parts: [], minLv: 100, fo: 1 });
outAreas.sort((a, b) => {
  const ia = STORY.indexOf(a.n), ib = STORY.indexOf(b.n);
  if (ia >= 0 && ib >= 0) return ia - ib;
  if (ia >= 0) return -1;
  if (ib >= 0) return 1;
  return a.minLv - b.minLv || a.n.localeCompare(b.n);
});

// ---------- regular trainers on each area ----------
const locations = read('trainer_locations.json');
// trainers whose line of sight you can't walk around (tools/route_trainers.py): way: 1
const inWay = fs.existsSync(path.join(D, 'route_trainers.json')) ? read('route_trainers.json') : {};
const bossIds = new Set(order);
const outTrainers = {};
for (const [tid, places] of Object.entries(locations)) {
  const t = trainers[tid];
  if (!t || bossIds.has(+tid)) continue;
  const team = regularTeam(t);
  outTrainers[tid] = { n: t.name, cls: t.class, dbl: team.dbl, a: places, party: fromGame(team.party, tid, 'normal'), ai: t.aiFlags, ...(fightWeather(tid) ? { wx: fightWeather(tid) } : {}), ...(inWay[tid] ? { way: 1 } : {}) };
}

// ---------- gifts, static encounters, items, shops, and where each TM is ----------
const finds = fs.existsSync(path.join(D, 'finds.json')) ? read('finds.json') : { areas: {}, mart: [] };
const tmIndexOfItem = {};
for (const [id, name] of Object.entries(items)) {
  const m = /^(TM|HM)(\d+)$/.exec(name || '');
  if (m) tmIndexOfItem[id] = m[1] === 'TM' ? +m[2] - 1 : 119 + +m[2];
}
const outFinds = {}, tmWhere = {};
const tmSources = fs.existsSync(path.join(D, 'tm_sources.json')) ? read('tm_sources.json') : {};
const addTM = (id, area, how) => { const t = tmIndexOfItem[id]; if (t == null) return; const list = tmWhere[t] = tmWhere[t] || []; if (!list.some(x => x[0] === area)) list.push([area, how]); };
for (const [area, a] of Object.entries(finds.areas)) {
  outFinds[area] = {
    i: a.items.map(([id, qty, how]) => [id, qty, how[0]]),
    g: a.gifts.filter(g => outSpecies.some(x => x.i === g.s)).map(g => [g.kind[0], g.s, g.lv || null]),
    sh: a.shops,
  };
  for (const [id, , how] of a.items) addTM(id, area, how === 'hidden' ? 'hidden' : how === 'given' ? 'gift' : 'found');
  for (const shop of a.shops) for (const id of shop) addTM(id, area, 'shop');
}
for (const id of finds.mart) addTM(id, 'Poké Marts', 'shop');
// where each held item can be found or bought (first few places)
const itemWhere = {};
const addItem = (id, area, how) => { if (tmIndexOfItem[id] != null || !outItems[id] || !outItems[id].c) return; const l = itemWhere[id] = itemWhere[id] || []; if (l.length < 4 && !l.some(x => x[0] === area)) l.push([area, how]); };
for (const [area, a] of Object.entries(finds.areas)) {
  for (const [id, , how] of a.items) addItem(id, area, how === 'hidden' ? 'hidden' : how === 'given' ? 'gift' : 'found');
  for (const shop of a.shops) for (const id of shop) addItem(id, area, 'shop');
}

// ---------- what's open when (tools/world_logic.py), side quests and services (tools/extract_extras.py), trials ----------
// world: per difficulty, the fight after which each area's first wild encounter can be had (by any way its tables
// list: grass and caves, Surf, each rod, Rock Smash), when each map can first be reached, and when each fight can
// first be reached ('start': from the beginning). Fights are named by their trainer id.
const mapsList = read('maps.json');
const mapName = Object.fromEntries(mapsList.map(m => [m.group + '.' + m.num, m.name]));
function worldFor(mode) {
  const f = path.join(D, `world_${mode}.json`);
  if (!fs.existsSync(f)) return null;
  const w = read(path.basename(f));
  const rank = new Map([['start', -1]].concat(w.taken.map((t, i) => [t, i])));
  const earliest = list => list.filter(x => rank.has(x)).sort((a, b) => rank.get(a) - rank.get(b))[0];
  // what leaving each optional fight out showed a place needs (world_logic.py with WL_NEEDS=1), less what a milestone
  // it needs already needs: milestones come in story order
  const ms = new Set(bosses.filter(b => b.ms).map(b => b.id));
  const msNeeds = new Map();
  for (const t of w.taken) if (ms.has(t)) msNeeds.set(t, new Set(((w.needs || {}).bosses || {})[t] || []));
  const needOf = (gate, list) => {
    if (!list || !list.length) return [];
    const k = rank.has(gate) ? rank.get(gate) : 1e9;
    const covered = new Set();
    for (const [t, n] of msNeeds) if (rank.get(t) <= k) n.forEach(x => covered.add(x));
    return list.filter(x => !covered.has(x)).sort((a, b) => rank.get(a) - rank.get(b));
  };
  const need = {}, mapNeed = {}, spots = {};
  for (const [t, list] of Object.entries((w.needs || {}).bosses || {})) { const n = needOf(w.seenAfter[t], list); if (n.length) need[t] = n; }
  for (const [m, list] of Object.entries((w.needs || {}).maps || {})) { const n = needOf(w.firstReached[m], list); if (n.length) mapNeed[m] = n; }
  const areas = {};
  for (const a of outAreas) {
    if (a.fo) continue;
    const when = [], keys = [];
    for (const p of a.parts) {
      const key = p.g + '.' + p.m;
      for (const [kind, rows] of Object.entries(p.k)) {
        const all = Object.values(rows).flat();
        if (!all.length) continue;
        if (kind === 'land') keys.push(key + '|land');
        else if (kind === 'water') keys.push(key + '|surf');
        else if (kind === 'rock') keys.push(key + '|rock');
        else if (kind === 'fish') for (const rod of new Set(all.map(r => r[4]))) keys.push(key + '|fish:' + rod);
      }
    }
    for (const k of keys) when.push(w.methods[k]);
    const e = earliest(when.filter(x => x != null));
    if (e != null) areas[a.n] = e;
    // each way in: [the fight after which the walk first found it, the optional fights it needs]
    const ways = [];
    for (const k of keys) {
      const g = w.methods[k];
      if (g == null) continue;
      const n = needOf(g, ((w.needs || {}).methods || {})[k]);
      if (!ways.some(([g2, n2]) => g2 === g && n2.join() === n.join())) ways.push([g, n]);
    }
    if (ways.length && w.needs) spots[a.n] = ways.sort((x, y) => rank.get(x[0]) - rank.get(y[0]));
  }
  // when each TM can first be had, every way: [the fight after which, its map, how]. The walk's own pickups and gifts are
  // timed exactly; tools/extract_finds.py adds what the walk didn't time: a leader's TM (after the win), what people hand
  // over and what shops sell (once the map is reached)
  const tms = {};
  const addT = (t, after, map, how) => {
    if (t == null || after == null) return;
    const l = tms[t] = tms[t] || [];
    if (!l.some(x => x[0] === after && x[1] === map)) l.push([after, map, how, mapName[map] || null]);
  };
  for (const r of w.rewards) if (r.kind === 'item' && tmIndexOfItem[r.what] != null) addT(tmIndexOfItem[r.what], r.after, r.map.join('.'), 'found');
  for (const [id, list] of Object.entries(tmSources)) {
    const t = tmIndexOfItem[id];
    if (t == null) continue;
    for (const e of list) {
      if (e.how !== 'shop' && e.tr == null && (tms[t] || []).some(x => x[1] === e.map)) continue;   // the walk timed it
      addT(t, e.tr != null ? e.tr : w.firstReached[e.map], e.map, e.how === 'shop' ? 'shop' : e.how === 'given' ? 'gift' : e.how);
    }
  }
  for (const l of Object.values(tms)) l.sort((a, b) => (rank.has(a[0]) ? rank.get(a[0]) : 1e9) - (rank.has(b[0]) ? rank.get(b[0]) : 1e9));
  const opens = {};
  for (const st of w.steps) {
    const names = [...new Set(st.opens.map(([g, n]) => mapName[g + '.' + n]).filter(Boolean))];
    if (names.length) opens[st.after] = names;
  }
  return { areas, maps: w.firstReached, seen: w.seenAfter, taken: w.taken, opens, tms, ...(w.needs ? { need, mapNeed, spots } : {}),
    rewards: w.rewards.filter(r => r.kind !== 'item' || (outItems[r.what] && /HM|Ring|Rod|Bike|Pass|Ticket|Key|Scope|Flute|Card/.test(outItems[r.what].n)))
      .map(r => ({ k: r.kind, w: r.what, m: r.map.join('.'), a: r.after })) };
}
const extras = fs.existsSync(path.join(D, 'extras.json')) ? read('extras.json') : { extras: [], rematches: [] };
const trialsData = fs.existsSync(path.join(D, 'trials.json')) ? read('trials.json') : [];
const solutions = fs.existsSync(path.join(D, 'trial_solutions.json')) ? read('trial_solutions.json') : [];
const trialMon = m => ({ s: m.s, lv: m.lv, it: m.it, mv: m.mv, ab: m.ab, nat: m.nat });
const side = {
  extras: extras.extras.map(e => ({ id: e.id, k: e.kind, n: e.name, what: e.what, takes: e.takes, m: (e.maps || [e.map]).map(x => x.join('.')), area: e.mapName, at: e.at })),
  rematches: extras.rematches.map(r => ({ m: r.map.join('.'), area: r.mapName, tr: r.trainer, needs: r.needs, gives: r.gives })),
  trials: trialsData.map(t => {
    const sol = solutions.find(x => x.trainer === t.trainer && x.map.join('.') === t.map.join('.')) || {};
    return { tr: t.trainer, m: t.map.join('.'), area: t.mapName, at: t.at, kind: t.kind, pick: t.pick, rentals: t.rentals.map(trialMon), opp: t.opponent.map(trialMon),
      hint: t.hint, prize: t.prize, bets: t.bets, odds: sol.odds != null ? sol.odds : null,
      sol: (sol.solutions || []).slice(0, 3).map(x => ({ lineup: x.lineup, odds: x.odds, sure: x.guaranteed !== false, turns: x.play ? x.play.turns.map(tt => ({ you: tt.you, log: tt.log })) : [] })) };
  }),
};

const out = {
  version: 'Radical Red 4.1', calcVersion: '@smogon/calc 0.12.0 (gen 9 mechanics)',
  natures: natures.map(n => ({ n: n.name, u: n.up, d: n.down })),
  species: outSpecies, moves: outMoves, abilities: outAbilities, items: outItems, moveLists,
  learn: outLearn, tms: tmMoves,
  bans: {
    moves: restrictions.bannedMoves.map(n => moveIdByName[n]).filter(Boolean),
    cond: restrictions.conditionalMoves.map(n => moveIdByName[n]).filter(Boolean),
    condSpecies: restrictions.conditionalAllowedSpecies,
  },
  bosses, caps: { hardcore: HC, normal: caps.normal },
  // where scripts hand over the fishing rods (Radical Red moves them earlier than FireRed)
  rods: Object.fromEntries(['Old Rod', 'Good Rod', 'Super Rod'].map(n => [n, scripted.given[Object.keys(items).find(k => items[k] === n)] || []])),
  evo: outEvo, mega: outMega, areas: outAreas, trainers: outTrainers, finds: outFinds, mart: finds.mart, tmWhere, itemWhere,
  // the care package cheat (code SO2Toxic): what each checkpoint hands over in Hardcore Mode (items) and in Normal Mode
  // with Minimal Grinding (n), and where, after which badge, or after which trainer (tr: trainer id) it comes
  care: fs.existsSync(path.join(D, 'care_package.json')) ? read('care_package.json').packages.map(p => Object.assign(
    { area: p.area, items: p.items.filter(([id]) => items[id]), n: (p.normal || p.items).filter(([id]) => items[id]) },
    p.after ? { after: p.after } : {}, p.trainer != null ? { tr: p.trainer } : {})) : [],
  world: { hardcore: worldFor('hardcore'), normal: worldFor('normal') },
  side,
  // bosses with a rule about your party, read from their scripts: Hardcore Clair (Viridian Gym, trainer 74) checks your
  // whole party with the routine at 0x9077E3C before she battles (no Fairy types; no Altaria, Absol or Audino holding the
  // Mega Stone that makes it Fairy) and turns you away otherwise
  rules: { 74: { mode: 'hardcore', noTypes: ['Fairy'], noMegaStones: [['Altaria', 'Altarianite'], ['Absol', 'Absolite'], ['Audino', 'Audinite']],
    text: "In Hardcore, Clair won't battle you with a Fairy type anywhere in your party (Megas count: no Altaria with Altarianite, Absol with Absolite or Audino with Audinite)." } },
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
if (gameParties) console.log(`checked against the game's own parties: ${gameWarnings.length} differences${gameWarnings.length ? '\n  ' + gameWarnings.slice(0, 12).join('\n  ') : ''}`);
console.log(`areas ${outAreas.length}, route trainers ${Object.keys(outTrainers).length}, species with evolutions ${Object.keys(outEvo).length}, Mega forms ${Object.keys(outMega).length}`);
console.log(`species ${outSpecies.length}, moves ${outMoves.length}, abilities ${Object.keys(outAbilities).length}, items ${Object.keys(outItems).length}, bosses ${bosses.length}, milestones ${done}, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
