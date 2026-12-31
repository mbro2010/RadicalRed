/* Nuzlocke Coach engine: Radical Red 4.1 data on top of @smogon/calc.
 * Works in the browser (window.calc from the calculator's bundle) and in Node (tests).
 * All numbers come from the calculator, fed with Radical Red's own stats, types and move data. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createEngine = factory;
})(typeof self !== 'undefined' ? self : this, function createEngine(C, D) {
  'use strict';
  const gen = C.Generations.get(9);
  const toID = C.toID;
  // (v134) the calculator's own entry for a move of the game's data, looked up once
  const bases = new Map();
  function baseOf(m) { if (!m.c) return null; let b = bases.get(m.c); if (b === undefined) { b = gen.moves.get(toID(m.c)); bases.set(m.c, b === undefined ? null : b); } return b; }
  const STAT = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const species = new Map(D.species.map(s => [s.i, s]));
  // Radical Red's own damage formula (app/damage.js); the calculator is the fallback for what it doesn't cover
  const RRD = (typeof module === 'object' && module && module.exports && typeof require === 'function') ? require('./damage.js')
    : (typeof self !== 'undefined' ? self : this).createRRDamage;
  const moves = new Map(D.moves.map(m => [m.i, m]));
  const banned = new Set(D.bans.moves);
  const condBanned = new Set(D.bans.cond);
  const condOK = new Set(D.bans.condSpecies);

  // ---- custom (Radical Red only) ability effects, from their in-game descriptions ----
  const STAT_MULT = { 'Feline Prowess': { spa: 2 }, 'Sage Power': { spa: 1.5 } };
  const KICK = /Kick|Triple Axel/;
  const BONE = /^(Bone Club|Bonemerang|Bone Rush|Shadow Bone)$/;
  const HIGH_CRIT = new Set(['Slash', 'Night Slash', 'Leaf Blade', 'Cross Chop', 'Stone Edge', 'Karate Chop', 'Psycho Cut', 'Shadow Claw',
    'Crabhammer', 'Razor Leaf', 'Air Cutter', 'Aeroblast', 'Attack Order', 'Blaze Kick', 'Cross Poison', 'Drill Run', 'Poison Tail',
    'Sky Attack', 'Spacial Rend', 'Razor Wind', 'Snipe Shot', 'Esper Wing', 'Aqua Cutter', 'Ivy Cudgel', 'Triple Arrows', 'Shadow Blast']);
  const ALWAYS_CRIT = new Set(['Frost Breath', 'Storm Throw', 'Wicked Blow', 'Surging Strikes', 'Flower Trick', 'Zippy Zap']);
  // the game's own lists, where the data has them (Radical Red adds Drill Peck and Razor Shell to the high-crit moves)
  for (const [k, set] of [['highCrit', HIGH_CRIT], ['alwaysCrit', ALWAYS_CRIT]]) {
    const ids = D.moveLists && D.moveLists[k];
    if (ids && ids.length) { set.clear(); for (const i of ids) { const m = D.moves.find(x => x.i === i); if (m) set.add(m.f); } }
  }
  const WEATHER_SETTERS = { Drizzle: 'Rain', 'Primordial Sea': 'Heavy Rain', Drought: 'Sun', 'Desolate Land': 'Harsh Sunshine',
    'Orichalcum Pulse': 'Sun', 'Sand Stream': 'Sand', 'Snow Warning': 'Snow' };
  const STATUS_CODE = { 8: 'psn', 16: 'brn', 32: 'frz', 64: 'par', 128: 'tox' };

  // carry stat multipliers through the calculator's internal clone()
  const origClone = C.Pokemon.prototype.clone;
  C.Pokemon.prototype.clone = function () {
    const c = origClone.call(this);
    if (this._mult) {
      c._mult = this._mult;
      for (const k in this._mult) { c.rawStats[k] = Math.floor(c.rawStats[k] * this._mult[k]); c.stats[k] = c.rawStats[k]; }
    }
    return c;
  };

  // ---- memoization: damage rolls don't depend on current HP except for a few abilities and moves ----
  const HP_SENSITIVE_AB = new Set(['Blaze', 'Torrent', 'Overgrow', 'Swarm', 'Defeatist', 'Multiscale', 'Shadow Shield', 'Tera Shell', 'Berserk', 'Anger Shell']);
  const HP_SENSITIVE_MV = /^(Eruption|Water Spout|Dragon Energy|Flail|Reversal|Brine|Wring Out|Crush Grip|Hard Press|Final Gambit|Endeavor|Super Fang|Ruination|Nature's Madness)$/;
  const HP_MOVES = new WeakMap();   // move -> does its damage hang on HP
  const cache = new Map();
  function memo(key, fn) { let v = cache.get(key); if (v === undefined) { v = fn(); if (cache.size > 200000) cache.clear(); cache.set(key, v); } return v; }
  // frozen specs (the AI builds one per battler per decision) keep their key, so it's built once
  const frozenKeys = new WeakMap();
  function specKey(spec, hpRelevant) {
    if (Object.isFrozen(spec)) {
      let k = frozenKeys.get(spec);
      if (!k) { k = {}; frozenKeys.set(spec, k); }
      const slot = hpRelevant ? String(hpRelevant) : '0';
      return k[slot] || (k[slot] = keyId(specKeyRaw(spec, hpRelevant)));
    }
    return keyId(specKeyRaw(spec, hpRelevant));
  }
  // (v134) a spec's key text (some 100 letters) has a short number: the memo's keys are made of those, so looking a roll
  // up doesn't read two long texts again. Numbers are never used twice, so clearing the list is safe.
  const keyIds = new Map();
  let lastId = 0;
  function keyId(text) {
    let id = keyIds.get(text);
    if (id === undefined) { if (keyIds.size > 200000) keyIds.clear(); id = ++lastId; keyIds.set(text, id); }
    return id;
  }
  // how much of current HP a damage roll depends on: pinch abilities only care about 1/3, Multiscale about full HP,
  // Defeatist and Berserk about half; HP-based moves (Eruption, Flail, ...) need the HP itself
  const PINCH = new Set(['Blaze', 'Torrent', 'Overgrow', 'Swarm']), FULL_HP = new Set(['Multiscale', 'Shadow Shield', 'Tera Shell']);
  // (the game compares whole HP: at or below a third of max HP for the pinch abilities and Radical Red's Defeatist)
  function hpPart(spec, mode) {
    const pct = spec.hpPct == null ? 100 : spec.hpPct;
    if (mode === 'roll') {
      if (pct >= 100) return 'F';
      if (PINCH.has(spec.ab) || spec.ab === 'Defeatist') {
        const mx = maxHP(spec), hp = Math.max(1, Math.round(mx * pct / 100));
        return hp <= Math.floor(mx / 3) ? 'L' : 'H';
      }
      if (FULL_HP.has(spec.ab)) return 'D';
      if (HP_SENSITIVE_AB.has(spec.ab)) return pct <= 50 ? 'L' : 'H';
      return '';
    }
    return Math.round(pct * 10);
  }
  // (v96) arrays (IVs, EVs, types) keep their joined text, so a key is a few short pieces glued together, not a 25-part join
  const arrText = new WeakMap();
  function joinArr(a, sep) { let t = arrText.get(a); if (t === undefined) { t = a.join(sep); arrText.set(a, t); } return t; }
  function specKeyRaw(spec, hpRelevant) {
    const b = spec.boosts || {};
    return spec.s + ',' + spec.lv + ',' + spec.nat + ',' + spec.ab + ',' + (spec.it || 0) + ',' + (spec.iv ? joinArr(spec.iv, '.') : '') + ',' + (spec.ev ? joinArr(spec.ev, '.') : '')
      + ',' + (b.atk || 0) + ',' + (b.def || 0) + ',' + (b.spa || 0) + ',' + (b.spd || 0) + ',' + (b.spe || 0)
      + ',' + (spec.status || (spec.st ? STATUS_CODE[spec.st] : '')) + ',' + (spec.firstTurn ? 1 : 0) + ',' + (spec.entry === false ? 0 : 1) + ',' + (spec.movesFirst ? 1 : 0) + ',' + (spec.movesLast ? 1 : 0)
      + ',' + (hpRelevant ? hpPart(spec, hpRelevant) : '') + ',' + (spec.fr == null ? '' : spec.fr) + ',' + (spec.types ? joinArr(spec.types, '/') : '') + ',' + (spec.grounded ? 'g' : '') + ',' + (spec.floating ? 'f' : '')
      + ',' + (spec.charged ? 'c' : '') + ',' + (spec.faintedAllies || '') + ',' + (spec.status === 'tox' && spec.toxic ? 't' + spec.toxic : '') + (spec.flashFire ? ',ff' : '');
  }
  // (v96) what a mon's own stats hang on (species, level, nature, ability, item, IVs, EVs, form): max HP and raw stats are keyed by
  // just this, since boosts, status, HP and the rest never change them
  // (the key is kept on the spec object, checked field by field, since a stored mon can be edited in place)
  const statKeys = new WeakMap();
  function statKey(spec) {
    const c = statKeys.get(spec);
    if (c && c.s === spec.s && c.lv === spec.lv && c.nat === spec.nat && c.ab === spec.ab && c.it === spec.it && c.iv === spec.iv && c.ev === spec.ev && c.fr === spec.fr) return c.k;
    const k = statKeyRaw(spec);
    statKeys.set(spec, { s: spec.s, lv: spec.lv, nat: spec.nat, ab: spec.ab, it: spec.it, iv: spec.iv, ev: spec.ev, fr: spec.fr, k });
    return k;
  }
  function statKeyRaw(spec) {
    return spec.s + ',' + spec.lv + ',' + spec.nat + ',' + spec.ab + ',' + (spec.it || 0) + ',' + (spec.iv ? joinArr(spec.iv, '.') : '') + ',' + (spec.ev ? joinArr(spec.ev, '.') : '') + ',' + (spec.fr == null ? '' : spec.fr);
  }
  // what sleep holds up (it changes no damage, only a matchup): the turns left asleep, or Yawn's countdown
  const sleepTag = spec => (spec.status === 'slp' && spec.sleepLeft != null ? 's' + spec.sleepLeft : spec.yawn ? 'y' + spec.yawn : '');
  const HP_TYPES = ['Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'];
  /** Hidden Power's type from IVs (order hp, atk, def, spa, spd, spe). Perfect IVs give Dark. */
  function hiddenPowerType(iv) {
    const v = iv || [31, 31, 31, 31, 31, 31];
    const bits = [v[0] & 1, v[1] & 1, v[2] & 1, v[5] & 1, v[3] & 1, v[4] & 1];
    return HP_TYPES[Math.floor(bits.reduce((s, x, i) => s + (x << i), 0) * 15 / 63)];
  }

  /** Hardcore and Restricted Mode change some of your Pokemon's abilities (decoded from the game's code at 0x09079584,
   *  which the ability getters call when flag 0x1034 or 0x103C is set). Applied to your side only, as the game describes it. */
  // The difficulty: 'hardcore' (Hardcore Mode) or 'normal' (Normal Mode with Minimal Grinding). Hardcore bans some
  // moves and changes some abilities for the player; outside Hardcore, bosses whose level follows yours come in 2
  // levels lower (until the game is cleared). Minimal Grinding drops trainer EVs in both (the data has none).
  let MODE = 'hardcore', REL = 0;
  function setMode(mode, cleared) { MODE = mode === 'normal' ? 'normal' : 'hardcore'; REL = MODE === 'normal' && !cleared ? -2 : 0; }
  function getMode() { return MODE; }
  function hardcoreAbility(ab, sid) {
    if (MODE !== 'hardcore') return ab;
    switch (ab) {
      case 'Drizzle': case 'Primordial Sea': return 'Adaptability';
      case 'Drought': case 'Desolate Land': return 'Sheer Force';
      case 'Speed Boost': return sid === 891 ? 'Striker' : (sid === 1320 || sid === 1321) ? ab : 'Infiltrator';
      case 'Trace': return 'Synchronize';
      case 'Sand Stream': return sid === 248 || sid === 889 ? 'Intimidate' : sid === 579 ? 'Solid Rock' : 'Sand Force';
      case 'Snow Warning': return 'Slush Rush';
      case 'Magic Bounce': return 'Magic Guard';
      case 'Anger Shell': return 'Regenerator';
      case 'Moxie': case 'Beast Boost': case 'Soul-Heart': case 'Grim Neigh': return 'Unnerve';
      case 'Seed Sower': case 'Grassy Surge': return sid === 1104 ? 'Intimidate' : 'Self Sufficient';
      case 'Defiant': case 'Competitive': return 'Clear Body';
      case 'Hadron Engine': return 'Quark Drive';
      case 'OrichalcumPulse': return 'Protosynthesis';
      case 'Stamina': return 'Inner Focus';
      case 'Triage': return sid === 981 ? ab : 'Natural Cure';
      case 'Electric Surge': case 'Misty Surge': return 'Telepathy';
      case 'Psychic Surge': return 'Dazzling';
      case 'Contrary': return sid === 308 ? ab : 'Bad Company';
      case 'Imposter': return 'Limber';
      case 'Toxic Debris': return 'Corrosion';
      case 'Sand Spit': return 'Sand Force';
      case 'Blazing Soul': return 'Flash Fire';
      default: return ab;
    }
  }
  function sp(id) { return species.get(id); }
  function mv(id) { return moves.get(id); }
  // (v135) The battle text names a form by its plain name ("Marowak"), the Coach by its own ("Marowak-Alola"), and 1 in 6 of
  // the bosses' Pokémon differ. The plain name in small letters, from either; any other name (a nickname) as it is.
  const PLAIN = new Map();
  for (const s of D.species) if (s && s.n) PLAIN.set(s.n.toLowerCase(), (s.g || s.n).toLowerCase());
  function plainName(name) { const k = String(name == null ? '' : name).trim().toLowerCase(); return PLAIN.get(k) || k; }
  /** Whether two names, each from the battle text or the Coach, can be the same Pokémon. */
  function sameMon(a, b) { return plainName(a) === plainName(b); }
  const FRUSTRATION = (D.moves.find(m => (m.f || m.n) === 'Frustration') || {}).i;
  // the full name where the calculator has one (the ROM shortens 58 of them: "HeavyDBoots", "WeaknessPol."), so every
  // check by name works and the page shows the real name
  function itemName(id) { return id && D.items[id] ? D.items[id].c || D.items[id].n : null; }
  function natureName(i) { return D.natures[i] ? D.natures[i].n : 'Hardy'; }
  // The ROM spells some abilities its own way ("SupremeOverlord", "ThermalExchange", "Sword Of Ruin", "Bone Zone "): one
  // spelling everywhere, the calculator's where it has one, so every check by name works on both sides
  const AB_CANON = {}, AB_ROM = {};
  for (const [rom, v] of Object.entries(D.abilities || {})) {
    const canon = v && v.c && !/\(/.test(v.c) ? v.c : rom.trim();
    AB_CANON[rom] = canon; AB_CANON[rom.trim()] = canon; AB_ROM[canon] = rom;
  }
  function canonAbility(ab) { if (!ab) return ab || null; const t = String(ab).trim(); return AB_CANON[t] || AB_CANON[ab] || t; }
  function abilityInfo(name) { if (!name) return { c: null, d: '' }; const t = String(name).trim(); return D.abilities[name] || D.abilities[t] || D.abilities[AB_ROM[t]] || { c: null, d: '' }; }

  function typeEff(moveType, defTypes) {
    const t = gen.types.get(toID(moveType));
    if (!t) return 1;
    return defTypes.reduce((e, d) => e * (t.effectiveness[d] ?? 1), 1);
  }

  /** spec: {s, lv, nat, ab, it, mv, iv?, boosts?, hpPct?, status?, firstTurn?} */
  function buildMon(spec) {
    const s = sp(spec.s);
    if (!s) throw new Error('Unknown species ' + spec.s);
    const ab = abilityInfo(spec.ab);
    const item = spec.it ? (D.items[spec.it] || {}).c : null;
    const ivs = {}; const evs = {};
    STAT.forEach((k, i) => { ivs[k] = spec.iv ? spec.iv[i] : 31; evs[k] = spec.ev ? spec.ev[i] || 0 : 0; });
    const boosts = Object.assign({}, spec.boosts || {});
    if (spec.ab === 'Valiant Shield' && spec.entry !== false) boosts.def = Math.min(6, (boosts.def || 0) + 1);
    const opts = {
      level: spec.lv, nature: natureName(spec.nat), ability: ab.c || 'No Ability', ivs, evs, boosts,
      status: spec.status || (spec.st ? STATUS_CODE[spec.st] || '' : ''),
      overrides: { baseStats: Object.fromEntries(STAT.map((k, i) => [k, s.s[i]])), types: s.t, weightkg: s.w },
    };
    if (item) opts.item = item;
    // Protosynthesis and Quark Drive: the calculator works out the raised stat itself once told to (Booster Energy, sun, Electric Terrain)
    if (spec.ab === 'Protosynthesis' || spec.ab === 'Quark Drive') opts.boostedStat = 'auto';
    const p = new C.Pokemon(gen, s.c || 'Mew', opts);
    if (STAT_MULT[spec.ab]) {
      p._mult = STAT_MULT[spec.ab];
      for (const k in p._mult) { p.rawStats[k] = Math.floor(p.rawStats[k] * p._mult[k]); p.stats[k] = p.rawStats[k]; }
    }
    if (spec.hpPct != null && spec.hpPct < 100) p.originalCurHP = Math.max(1, Math.round(p.maxHP() * spec.hpPct / 100));
    return p;
  }

  function buildMove(id, attackerSpec, { maxHits = false, crit = false, z = false, bp = 0 } = {}) {
    const m = mv(id);
    const opts = { isCrit: crit };
    let name = m.c;
    const overrides = {};
    if (z && m.z) {                                // Z-Move: one hit at the ROM's Z-power, same type and category
      name = m.k === 'P' ? 'Tackle' : 'Swift';
      Object.assign(overrides, { basePower: m.z, type: m.t === '???' ? 'Normal' : m.t, category: m.k === 'P' ? 'Physical' : 'Special', priority: 0 });
    } else if (!name) {                                   // Radical Red's own move: a neutral stand-in with its real numbers
      name = m.k === 'P' ? 'Tackle' : m.k === 'S' ? 'Swift' : 'Growl';
      Object.assign(overrides, { basePower: m.p, type: m.t, category: { P: 'Physical', S: 'Special', X: 'Status' }[m.k], priority: m.r });
    } else if (name === 'Hidden Power') {
      Object.assign(overrides, { type: hiddenPowerType(attackerSpec.iv), basePower: 60 });
    } else {
      const base = gen.moves.get(toID(name));
      if (base) {
        if (m.p > 1 && m.p !== base.basePower) overrides.basePower = m.p;
        const dynamicType = /^(Hidden Power|Weather Ball|Judgment|Multi-Attack|Techno Blast|Revelation Dance|Ivy Cudgel|Raging Bull|Tera Blast|Natural Gift|Terrain Pulse|Aura Wheel)$/.test(name);
        if (!dynamicType && m.t !== base.type && m.t !== '???') overrides.type = m.t;
        const cat = { P: 'Physical', S: 'Special', X: 'Status' }[m.k];
        if (cat !== base.category) overrides.category = cat;
        if (m.r !== (base.priority || 0)) overrides.priority = m.r;
        if (base.multihit && Array.isArray(base.multihit)) {
          opts.hits = attackerSpec.ab === 'Skill Link' ? base.multihit[1] : (maxHits ? base.multihit[1] : base.multihit[0]);
        }
      }
    }
    if (bp > 0 && !z) overrides.basePower = bp;   // this use's power (Rollout's doubling, Fury Cutter, Echoed Voice)
    if (Object.keys(overrides).length) opts.overrides = overrides;
    return new C.Move(gen, name, opts);
  }

  function fieldFor(weather, extra) {
    const f = { gameType: 'Singles' };
    if (weather) f.weather = weather;
    if (extra && extra.terrain) f.terrain = extra.terrain;
    if (extra && extra.defSide) f.defenderSide = extra.defSide;
    if (extra && extra.atkSide) f.attackerSide = extra.atkSide;
    return new C.Field(f);
  }

  /** Damage rolls (16 values, multi-hit totals) for one use of a move, with Radical Red's
   *  custom ability effects applied. Memoized: safe to call in tight simulation loops. */
  function rawRolls(attSpec, defSpec, moveId, opts) {
    const o = opts || {};
    if (isMetronome(moveId)) return metronomeRolls(attSpec, defSpec, o);
    const m = mv(moveId);
    if (!m || m.k === 'X') return null;
    let hpMove = HP_MOVES.get(m);
    if (hpMove === undefined) HP_MOVES.set(m, hpMove = HP_SENSITIVE_MV.test(m.f));
    const hpRel = hpMove ? true : (HP_SENSITIVE_AB.has(attSpec.ab) || HP_SENSITIVE_AB.has(defSpec.ab)) ? 'roll' : false;
    const ds = o.defSide || null;
    // (v134) glued together, not joined: this is asked for some 16,000 times a battle
    const key = 'R|' + specKey(attSpec, hpRel) + '|' + specKey(defSpec, hpRel) + '|' + moveId + '|' + (o.weather || '') + '|' + (o.terrain || '') + '|'
      + (ds ? (ds.isReflect ? '1' : '0') + (ds.isLightScreen ? '1' : '0') + (ds.isAuroraVeil ? '1' : '0') : '') + '|' + (o.crit ? 1 : 0) + '|' + (o.hits || 0) + '|' + (o.z ? 'Z' : '') + '|' + (o.bp || '') + '|' + (o.multi ? 'M' : '') + (o.spread ? 'S' : '') + (o.dbl ? o.dbl.k : '') + '|' + (o.defIn != null || o.spdIn != null ? o.defIn + '/' + o.spdIn : '');
    return memo(key, () => {
      const fixed = fixedRolls(attSpec, defSpec, m);
      if (fixed) return fixed;
      const game = gameRolls(attSpec, defSpec, moveId, o, ds);
      if (game) return game;
      const att = buildMon(attSpec), def = buildMon(defSpec);
      const move = buildMove(moveId, attSpec, { crit: !!o.crit, maxHits: o.maxHits, z: !!o.z, bp: o.bp });
      if (o.hits && !o.z) move.hits = o.hits;
      let res;
      try { res = C.calculate(gen, att, def, move, fieldFor(o.weather, { terrain: o.terrain, defSide: ds })); }
      catch (e) { return { rolls: [0], eff: 0, type: m.t, hits: 1, priority: m.r, contact: false, punch: false, notes: [] }; }
      let rolls = rollsOf(res).slice();
      const eff = typeEff(move.type, sp(defSpec.s).t);
      const notes = [];
      const scale = f => { rolls = rolls.map(x => Math.floor(x * f)); };
      if (o.spread) scale(0.75);
      if (attSpec.ab === 'Striker' && KICK.test(m.f)) { scale(1.3); notes.push('Striker: kicking move ×1.3'); }
      if (attSpec.ab === 'Fatal Precision' && eff > 1) { scale(1.2); notes.push('Fatal Precision: super-effective ×1.2, never misses'); }
      if (attSpec.ab === 'ORAORAORAORA!' && move.flags && move.flags.punch) { scale(1.5); notes.push('ORAORAORAORA!: punches hit again for 50%'); }
      if (attSpec.ab === 'Bull Rush' && attSpec.firstTurn) { scale(1.2); notes.push('Bull Rush: first turn ×1.2'); }
      if (defSpec.ab === 'Primal Armor' && eff > 1) { scale(0.5); notes.push('Primal Armor: super-effective ×0.5'); }
      if (attSpec.ab === 'Bone Zone' && BONE.test(m.f) && eff < 1) {
        const stab = sp(attSpec.s).t.includes(move.type) ? 1.5 : 1;
        const neutral = C.calculate(gen, buildMon(attSpec), buildMon(defSpec), new C.Move(gen, move.name, { overrides: { type: '???' }, hits: move.hits }), fieldFor(o.weather, { terrain: o.terrain, defSide: ds }));
        rolls = rollsOf(neutral).map(x => Math.floor(x * stab));
        notes.push('Bone Zone: ignores resistances and immunities (approx.)');
      }
      return { rolls, eff, type: move.type, hits: move.hits || 1, priority: move.priority || 0,
        contact: !!(move.flags && move.flags.contact) || (!m.c && m.k === 'P'), punch: !!(move.flags && move.flags.punch),
        sound: !!(move.flags && move.flags.sound), notes };
    });
  }

  // ---- Metronome: the game draws a move from 1 to 1003 and draws again for a Z-Move, a Max Move or one on its ban
  // list (the ROM's list at 0x103F9F0; tools/extract_move_lists.py). Every move it can call is equally likely, so for
  // damage it counts as all of them at once: status moves and misses as no damage.
  const METRONOME_ID = (D.moves.find(x => x && (x.f || x.n) === 'Metronome') || {}).i || 0;
  const isMetronome = id => METRONOME_ID > 0 && id === METRONOME_ID;
  let metroPool = null;
  /** The moves Metronome can call (ids). */
  function metronomePool() {
    if (metroPool) return metroPool;
    const ban = new Set((D.moveLists && D.moveLists.metronomeBanned) || []);
    metroPool = D.moves.filter(m => m && m.i > 0 && m.i <= 1003 && !isMetronome(m.i) && !ban.has(m.i)).map(m => m.i);
    return metroPool;
  }
  let metroSample = null;
  /** What damage sums use for Metronome's pool (summing all of it each time stats change is too slow for live advice):
   *  its damaging moves in groups by type and category, each group by the moves a quarter and three quarters of the way
   *  up it by power (every move of a group of three or fewer), weighted by the group's share of the pool; status moves
   *  keep their own share, as no damage. [[id, weight], ...] and the status share. */
  function metronomeSample() {
    if (metroSample) return metroSample;
    const pool = metronomePool(), groups = new Map();
    let status = 0;
    for (const id of pool) {
      const m = mv(id);
      if (!m || m.k === 'X') { status++; continue; }
      const k = m.t + '|' + m.k;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(m);
    }
    const picks = [];
    for (const list of groups.values()) {
      list.sort((a, b) => (a.p - b.p) || (a.i - b.i));
      const at = list.length <= 3 ? list.map((x, i) => i) : [Math.floor(list.length / 4), Math.floor(3 * list.length / 4)];
      for (const i of at) picks.push([list[i].i, list.length / pool.length / at.length]);
    }
    metroSample = { picks, status: status / pool.length };
    return metroSample;
  }
  const METRO_Q = 128;   // the rolls stand-in: this many equally likely damage values (quantiles of the whole mix)
  /** Metronome's damage as rolls: every move it can call, each with its accuracy (a miss and a status move do 0), as
   *  METRO_Q equally likely values; mean is the exact average. */
  function metronomeRolls(attSpec, defSpec, o) {
    const hpRel = (HP_SENSITIVE_AB.has(attSpec.ab) || HP_SENSITIVE_AB.has(defSpec.ab)) ? 'roll' : false;
    const ds = o.defSide || null;
    const key = ['RM', specKey(attSpec, hpRel), specKey(defSpec, hpRel), o.weather || '', o.terrain || '',
      ds ? [ds.isReflect ? 1 : 0, ds.isLightScreen ? 1 : 0, ds.isAuroraVeil ? 1 : 0].join('') : '', o.crit ? 1 : 0].join('|');
    return memo(key, () => {
      const { picks, status } = metronomeSample();
      const a = Object.freeze(Object.assign({}, attSpec)), d = Object.freeze(Object.assign({}, defSpec));   // (keys built once)
      const mass = new Map([[0, status]]);
      const add = (v, p) => mass.set(v, (mass.get(v) || 0) + p);
      let mean = 0;
      for (const [id, w] of picks) {
        const m = mv(id);
        const r = rawRolls(a, d, id, { weather: o.weather, terrain: o.terrain, defSide: ds, crit: !!o.crit });
        if (!r || !r.rolls.length) { add(0, w); continue; }
        const acc = accuracyOf(a, d, m);
        for (const x of r.rolls) { add(x, w * acc / r.rolls.length); mean += x * w * acc / r.rolls.length; }
        if (acc < 1) add(0, w * (1 - acc));
      }
      const pts = [...mass.entries()].sort((a, b) => a[0] - b[0]);
      const rolls = [];
      let cum = 0, j = 0;
      for (let k = 0; k < METRO_Q; k++) {
        const q = (k + 0.5) / METRO_Q;
        while (j < pts.length - 1 && cum + pts[j][1] < q) { cum += pts[j][1]; j++; }
        rolls.push(pts[j][0]);
      }
      return { rolls, mean, eff: 1, type: '???', hits: 1, priority: 0, contact: false, punch: false, sound: false, metronome: true,
        notes: [`Metronome: any of ${metronomePool().length} moves at random`] };
    });
  }
  /** Metronome's damage distribution (each move it can call with its own accuracy, critical hits and hit counts). It's
   *  worked out once up to the target's max HP (sparse: [damage, chance, ...]) and capped from there for any HP. */
  function metronomeDist(attSpec, defSpec, weather, cap, field) {
    const hpRel = (HP_SENSITIVE_AB.has(attSpec.ab) || HP_SENSITIVE_AB.has(defSpec.ab)) ? 'roll' : false;
    const full = memo(['MD', specKey(attSpec, hpRel), specKey(defSpec, hpRel), weather || ''].join('|') + (field ? '|' + (field.terrain || '') + '|' + sideKey(field.defSide) : ''), () => {
      const { picks, status } = metronomeSample(), top = Math.max(1, maxHP(defSpec));
      const a = Object.freeze(Object.assign({}, attSpec)), df = Object.freeze(Object.assign({}, defSpec));
      const sum = new Float64Array(top + 1);
      sum[0] = status;
      for (const [id, w] of picks) {
        const d = damageDistRaw(a, df, id, weather, top, field);
        for (let i = 0; i <= top; i++) if (d[i]) sum[i] += w * d[i];
      }
      const pts = [];
      for (let i = 0; i <= top; i++) if (sum[i] > 1e-12) pts.push(i, sum[i]);
      return pts;
    });
    const dist = new Float64Array(cap + 1);
    for (let i = 0; i < full.length; i += 2) dist[Math.min(cap, full[i])] += full[i + 1];
    return dist;
  }
  /** The move a "most likely" battle plays for Metronome: a plain hit (no side effects, full accuracy, one hit, no
   *  priority) whose average damage is nearest Metronome's own average, or Splash when doing nothing is nearer. */
  function metronomeStandIn(attSpec, defSpec, weather) {
    const key = ['MS', specKey(attSpec, false), specKey(defSpec, false), weather || ''].join('|');
    return memo(key, () => {
      const target = metronomeRolls(attSpec, defSpec, { weather }).mean;
      let best = (D.moves.find(x => x && x.f === 'Splash') || {}).i || 0, gap = target;
      for (const id of metronomePool()) {
        const m = mv(id);
        if (!m || m.k === 'X' || m.e !== 0 || m.a !== 100 || m.r) continue;
        const base = baseOf(m);
        if (base && (base.multihit || base.recoil || base.drain)) continue;
        const r = rawRolls(attSpec, defSpec, id, { weather });
        if (!r || !r.rolls.length) continue;
        const avg = r.rolls.reduce((a, b) => a + b, 0) / r.rolls.length;
        if (Math.abs(avg - target) < gap) { gap = Math.abs(avg - target); best = id; }
      }
      return best;
    });
  }

  /** Moves whose damage the battle script sets outright (the game's effect scripts 40, 41, 87, 88 and 130): half the
   *  target's HP (Super Fang, Ruination, Nature's Madness; at least 1), 40 (Dragon Rage), 20 (Sonic Boom), the user's
   *  level (Seismic Toss, Night Shade), level x 50-150% (Psywave). Type immunities still apply (typecalc2). */
  function fixedRolls(attSpec, defSpec, m) {
    const n = m.f;
    let rolls = null;
    const defMax = rawStats(defSpec).hp;
    const defHp = defSpec.hpPct == null || defSpec.hpPct >= 100 ? defMax : Math.max(1, Math.round(defMax * defSpec.hpPct / 100));
    const lv = attSpec.lv || 50;
    if (n === 'Super Fang' || n === 'Ruination' || n === "Nature's Madness") rolls = [Math.max(1, Math.floor(defHp / 2))];
    else if (n === 'Dragon Rage') rolls = [40];
    else if (n === 'Sonic Boom') rolls = [20];
    else if (n === 'Seismic Toss' || n === 'Night Shade') rolls = [lv];
    else if (n === 'Psywave') rolls = Array.from({ length: 16 }, (_, i) => Math.max(1, Math.floor(lv * (50 + Math.round(i * 100 / 15)) / 100)));
    if (!rolls) return null;
    const type = m.t;
    let eff = typeEff(type, defSpec.types || sp(defSpec.s).t);
    if (eff === 0 && type === 'Ghost' && defSpec.ab === 'Scrappy') eff = 1;
    if (eff === 0 && (type === 'Normal' || type === 'Fighting') && attSpec.ab === 'Scrappy') eff = 1;
    if (defSpec.ab === 'Wonder Guard' && eff <= 1) eff = 0;
    if (eff === 0) rolls = [0];
    return { rolls, eff: eff === 0 ? 0 : 1, type, hits: 1, priority: m.r || 0, contact: !!((m.fl || 0) & 1), punch: false, sound: false, notes: ['fixed damage'] };
  }

  // The game's damage, step for step (app/damage.js), for one use of a move; null when it doesn't handle the move
  let rrd = null;
  const PB_BANNED = new Set((D.moveLists && D.moveLists.parentalBondBanned) || []);
  /** (v134) A frozen spec's battler is built once; each caller gets its own copy (gameRolls writes to it). */
  const battlers = new WeakMap();
  function rrBattler(spec) {
    if (!Object.isFrozen(spec)) return rrBattlerNew(spec);
    let b = battlers.get(spec);
    if (!b) battlers.set(spec, b = rrBattlerNew(spec));
    return Object.assign({}, b);
  }
  function rrBattlerNew(spec) {
    const s = sp(spec.s);
    const st = rawStats(Object.assign({}, spec, { ab: null }));   // the game's stats; abilities act inside the formula
    const maxHP = st.hp;
    const hp = spec.hpPct == null || spec.hpPct >= 100 ? maxHP : Math.max(1, Math.round(maxHP * spec.hpPct / 100));
    const b = Object.assign({}, spec.boosts || {});
    if (spec.ab === 'Valiant Shield' && spec.entry !== false) b.def = Math.min(6, (b.def || 0) + 1);
    // raised on entry (the calculator used to add these itself)
    if (spec.ab === 'Intrepid Sword' && spec.entry !== false) b.atk = Math.min(6, (b.atk || 0) + 1);
    if (spec.ab === 'Dauntless Shield' && spec.entry !== false) b.def = Math.min(6, (b.def || 0) + 1);
    return { sp: s, lv: spec.lv, st, b, ab: canonAbility(spec.ab), it: spec.it ? D.items[spec.it] || null : null, itId: spec.it || 0,
      status: spec.status || (spec.st ? STATUS_CODE[spec.st] || '' : ''), hp, maxHP, types: spec.types || s.t, iv: spec.iv,
      grounded: !!spec.grounded, floating: !!spec.floating, faintedAllies: spec.faintedAllies || 0,
      firstTurn: !!spec.firstTurn, movesLast: !!spec.movesLast, movesFirst: !!spec.movesFirst, disguised: !!spec.disguised, charged: !!spec.charged, flashFire: !!spec.flashFire,
      fr: spec.fr };
  }
  function gameRolls(attSpec, defSpec, moveId, o, ds) {
    if (!RRD || o.z) return null;
    if (!rrd) rrd = RRD(D, (mt, dt) => typeEff(mt, [dt]), hiddenPowerType);
    const m = mv(moveId);
    const base = baseOf(m);
    if (base && (base.ohko || base.damage)) return null;                 // fixed damage and one-hit KOs: the calculator's
    if (/^(Seismic Toss|Night Shade|Super Fang|Ruination|Nature's Madness|Endeavor|Final Gambit|Psywave|Counter|Mirror Coat|Metal Burst|Comeuppance|Bide|Beat Up|Spit Up|Present|Fling|Natural Gift|Triple Kick|Triple Axel|Multi-Attack|Techno Blast|Aura Wheel|Raging Bull|Ivy Cudgel|Tera Blast)$/.test(m.f)) return null;
    const att = rrBattler(attSpec), def = rrBattler(defSpec);
    att.spe = speedOf(attSpec, o.weather, o.terrain); def.spe = speedOf(defSpec, o.weather, o.terrain);
    att.qp = qpStat(attSpec, o.weather, o.terrain); def.qp = qpStat(defSpec, o.weather, o.terrain);
    // Meteor Beam and Electro Shot raise Sp. Atk on the charge turn, before they hit (callers that already raised it take one off)
    if (m.f === 'Meteor Beam' || m.f === 'Electro Shot') att.b = Object.assign({}, att.b, { spa: Math.min(6, (att.b.spa || 0) + 1) });
    const fo = { weather: o.weather || null, terrain: o.terrain || null, crit: !!o.crit, bp: o.bp || 0, priority: priorityOfMove(attSpec, m, o.terrain),
      reflect: !!(ds && ds.isReflect), lightScreen: !!(ds && ds.isLightScreen), auroraVeil: !!(ds && ds.isAuroraVeil),
      defIn: o.defIn, spdIn: o.spdIn };
    if (o.dbl) Object.assign(fo, o.dbl, { spread: !!o.spread });   // (v161) doubles: see damage.js
    const first = rrd.rolls(att, def, m, fo);
    if (!first) return null;
    let hits = 1;
    if (o.hits) hits = o.hits;
    else if (base && base.multihit) hits = typeof base.multihit === 'number' ? base.multihit : (attSpec.ab === 'Skill Link' ? base.multihit[1] : base.multihit[0] + 1);
    let rolls = first.rolls.slice(), strike1 = null;
    if (hits > 1) {
      // later hits land on a target that's no longer at full HP (Multiscale)
      const later = (def.ab === 'Multiscale' || def.ab === 'Shadow Shield') ? rrd.rolls(att, Object.assign({}, def, { hp: def.maxHP - 1 }), m, fo) : first;
      rolls = rolls.map((x, i) => x + later.rolls[i] * (hits - 1));
    } else if (att.ab === 'Parental Bond' && !PB_BANNED.has(m.i) && !o.multi) {
      // the game's IsMoveAffectedByParentalBond: every damaging move but the banned ones, and a spread move only when it
      // has one target (always in a single battle; in a double, when one foe is left, or one Pokemon besides the user)
      const second = rrd.rolls(att, def.ab === 'Multiscale' || def.ab === 'Shadow Shield' ? Object.assign({}, def, { hp: def.maxHP - 1 }) : def, m, Object.assign({}, fo, { parentalBond: true }));
      strike1 = rolls; rolls = rolls.map((x, i) => x + second.rolls[i]);   // (v169) strike1: the first of the two, the battle needs to know which one knocks out
    }
    const notes = first.notes.slice();
    if (att.ab === 'ORAORAORAORA!' && first.punch) { rolls = rolls.map(x => Math.floor(x * 1.5)); notes.push('ORAORAORAORA!: punches hit again for 50%'); }
    if (attSpec.ab === 'Striker' && rrd.has('kick', m.i)) notes.push('Striker: kicking move ×1.3');
    if (attSpec.ab === 'Iron Fist' && first.punch) notes.push('Iron Fist: punching move ×1.3 (Radical Red)');
    return { rolls, eff: first.eff, type: first.moveType, hits, priority: m.r || 0, contact: first.contact, punch: first.punch, sound: first.sound, notes, ...(strike1 ? { strike1 } : {}),
      ...(first.immune ? { immune: first.immune } : {}), ...(first.defOut != null ? { defOut: first.defOut, spdOut: first.spdOut } : {}) };
  }

  /** The target's Defense and Sp. Def after one more pass through the damage step's defence changes, for a move the
   *  boss AI works out without a damage number of its own (one-hit KO moves): see ai.js, pass. */
  function defChain(attSpec, defSpec, moveId, o) {
    if (!RRD) return null;
    if (!rrd) rrd = RRD(D, (mt, dt) => typeEff(mt, [dt]), hiddenPowerType);
    const att = rrBattler(attSpec), def = rrBattler(defSpec);
    def.qp = qpStat(defSpec, o.weather, o.terrain);
    const [defOut, spdOut] = rrd.chain(att, def, mv(moveId), { weather: o.weather || null, terrain: o.terrain || null, defIn: o.defIn, spdIn: o.spdIn });
    return { defOut, spdOut };
  }

  function rollsOf(result) {
    const d = result.damage;
    if (typeof d === 'number') return [d];
    if (Array.isArray(d) && Array.isArray(d[0])) return d[0].map((_, i) => d.reduce((s, hit) => s + hit[i], 0));  // multi-hit: per-roll totals
    return d;
  }

  /** Critical hit chance: the move's stage, the attacker's item (Scope Lens, Razor Claw; the Leek for Farfetch'd and
   *  Sirfetch'd; Lucky Punch for Chansey) and ability (Super Luck, Merciless against poison), Focus Energy; Battle Armor
   *  and Shell Armor block them. Gen 7+ rates: 1/24, 1/8, 1/2, then always. */
  const CRIT_RATE = [1 / 24, 1 / 8, 1 / 2, 1];
  function critChanceOf(attSpec, defSpec, m) {
    if (['Battle Armor', 'Shell Armor'].includes(defSpec.ab)) return 0;
    if (ALWAYS_CRIT.has(m.f)) return 1;
    if (attSpec.ab === 'Merciless' && /psn|tox/.test(defSpec.status || defSpec.st || '')) return 1;
    let stage = HIGH_CRIT.has(m.f) ? 1 : 0;
    const it = itemName(attSpec.it) || '';
    const species = (sp(attSpec.s) || {}).n || '';
    if (it === 'Scope Lens' || it === 'Razor Claw') stage++;
    if (/^(Leek|Stick|Leek Stick)$/.test(it) && /Farfetch|Sirfetch/.test(species)) stage += 2;
    if (it === 'Lucky Punch' && /^Chansey/.test(species)) stage += 2;
    if (attSpec.ab === 'Super Luck') stage++;
    if (attSpec.focus) stage += 2;
    return CRIT_RATE[Math.min(3, stage)];
  }
  /** Accuracy as a fraction: the move's, with No Guard, Compound Eyes, Hustle (physical moves), Victory Star, Wide Lens,
   *  the target's BrightPowder or Lax Incense, and Fatal Precision on super-effective hits. Weather is the battle's job. */
  function accuracyOf(attSpec, defSpec, m) {
    if (!m.a || attSpec.ab === 'No Guard' || defSpec.ab === 'No Guard') return 1;
    if (attSpec.ab === 'Fatal Precision' && typeEff(m.t, sp(defSpec.s).t) > 1) return 1;
    let p = m.a / 100;
    if (attSpec.ab === 'Compound Eyes') p *= 1.3;
    if (attSpec.ab === 'Hustle' && m.k === 'P') p *= 0.8;
    if (attSpec.ab === 'Victory Star') p *= 1.1;
    if (itemName(attSpec.it) === 'Wide Lens') p *= 1.1;
    if (['BrightPowder', 'Bright Powder', 'Lax Incense'].includes(itemName(defSpec.it))) p *= 0.9;
    return Math.min(1, p);
  }
  /** A move's priority with the abilities that change it (Gale Wings and Blazing Soul at full HP, Triage, Prankster). */
  function priorityOfMove(attSpec, m, terrain) {
    let p = m.r || 0;
    if (m.f === 'Grassy Glide' && terrain === 'Grassy') p++;   // (v102) first in Grassy Terrain, as the battle has it
    const full = attSpec.hpPct == null || attSpec.hpPct >= 100;
    if (attSpec.ab === 'Gale Wings' && m.t === 'Flying' && full) p++;
    if (attSpec.ab === 'Blazing Soul' && m.t === 'Fire' && full) p++;
    if (attSpec.ab === 'Prankster' && m.k === 'X') p++;
    if (attSpec.ab === 'Triage' && (m.e === 3 || m.e === 32 || m.e === 132)) p += 3;
    return p;
  }
  /** Moves whose power grows with each use in a row: Rollout and Ice Ball double for five hits (twice that after Defense
   *  Curl), Fury Cutter doubles up to 160, Echoed Voice adds 40 a turn up to 200. The power of the first five uses. */
  function rampPowers(m, attSpec) {
    if (m.e === 117) return [1, 2, 4, 8, 16].map(k => m.p * k * (attSpec.curled ? 2 : 1));
    if (m.f === 'Fury Cutter') return [1, 2, 4, 4, 4].map(k => m.p * k);
    if (m.f === 'Echoed Voice') return [1, 2, 3, 4, 5].map(k => m.p * k);
    return null;
  }

  // attacks whose every hit changes a stat that counts for the next use of the same move: the target's Defense or
  // Sp. Def (Fire Lash, Acid Spray...) or the user's Attack or Sp. Atk (Overheat, Superpower, Power-Up Punch...)
  const STEP_STATS = {
    'Fire Lash': { def: -1 }, 'Grav Apple': { def: -1 }, 'Thunderous Kick': { def: -1 }, 'Acid Spray': { spd: -2 }, 'Lumina Crash': { spd: -2 },
    'Apple Acid': { spd: -1 }, Overheat: { spa: -2, self: 1 }, 'Draco Meteor': { spa: -2, self: 1 }, 'Leaf Storm': { spa: -2, self: 1 },
    'Psycho Boost': { spa: -2, self: 1 }, 'Fleur Cannon': { spa: -2, self: 1 }, 'Make It Rain': { spa: -1, self: 1 }, Superpower: { atk: -1, self: 1 },
    'Power-Up Punch': { atk: 1, self: 1 }, 'Torch Song': { spa: 1, self: 1 },
  };
  const NO_DROPS = new Set(['Clear Body', 'White Smoke', 'Full Metal Body']);
  const NO_INTIMIDATE = new Set(['Clear Body', 'White Smoke', 'Hyper Cutter', 'Full Metal Body', 'Inner Focus', 'Own Tempo', 'Oblivious', 'Scrappy']);
  const MOLD_BREAKERS = new Set(['Mold Breaker', 'Teravolt', 'Turboblaze']);
  const MOLD_MOVES = new Set((D.moveLists && D.moveLists.moldBreaker) || []);
  /** (v136) The user's ability or the move itself switches the target's ability off for the hit (Mold Breaker, Sunsteel
   *  Strike): Sturdy doesn't hold against it (the game's own code, tools/game_rules.py). A Focus Sash still does. */
  const breaksMold = (ab, moveId) => MOLD_BREAKERS.has(ab) || MOLD_MOVES.has(moveId);
  /** The least damage of each of a move's first five uses in a row when each changes a stat for the next (STEP_STATS;
   *  Charge Beam too where it always raises Sp. Atk); null for other moves or when nothing changes. */
  function stepSeq(m, attSpec, defSpec, o) {
    let ch = STEP_STATS[m.f];
    if (!ch && m.f === 'Charge Beam' && m.ec >= 100) ch = { spa: 1, self: 1 };
    if (!ch) return null;
    const self = !!ch.self, deltas = Object.entries(ch).filter(([k]) => k !== 'self');
    if (self && attSpec.ab === 'Bad Company' && (m.e === 182 || m.e === 204)) return null;   // (v136) it stops its own moves' drops
    if (!self && (NO_DROPS.has(defSpec.ab) || itemName(defSpec.it) === 'Clear Amulet')) return null;
    const mul = self ? (attSpec.ab === 'Contrary' ? -1 : attSpec.ab === 'Simple' ? 2 : 1) : (defSpec.ab === 'Contrary' ? -1 : defSpec.ab === 'Simple' ? 2 : 1);
    const out = [];
    for (let k = 0; k < 5; k++) {
      const who = self ? attSpec : defSpec, b = Object.assign({}, who.boosts || {});
      for (const [stat, d] of deltas) b[stat] = Math.max(-6, Math.min(6, (b[stat] || 0) + d * mul * k));
      const a = self ? Object.assign({}, attSpec, { boosts: b }) : attSpec, t = self ? defSpec : Object.assign({}, defSpec, { boosts: b });
      const r = rawRolls(a, t, m.i, o);
      if (!r) return null;
      out.push(Math.min(...r.rolls));
    }
    return out.some(x => x !== out[0]) ? out : null;
  }

  /** Damage of one move. Returns HP numbers and percentages of the defender's max HP. */
  function damage(attSpec, defSpec, moveId, { weather = null, worst = false, terrain = null, defSide = null } = {}) {
    const m = mv(moveId);
    if (isMetronome(moveId)) return metronomeDamage(attSpec, defSpec, m, { weather, terrain, defSide });
    if (!m || m.k === 'X') return null;
    const base = baseOf(m);
    let hits = 0;
    if (base && Array.isArray(base.multihit)) hits = attSpec.ab === 'Skill Link' ? base.multihit[1] : (worst ? base.multihit[1] : base.multihit[0]);
    const r = rawRolls(attSpec, defSpec, moveId, { weather, terrain, defSide, hits });
    const rc = rawRolls(attSpec, defSpec, moveId, { weather, terrain, defSide, hits, crit: true });
    const notes = r.notes.slice();
    if (STAT_MULT[attSpec.ab] && m.k === 'S') notes.push(`${attSpec.ab}: Sp. Atk ×${STAT_MULT[attSpec.ab].spa}`);
    if (!m.c) notes.push('Radical Red move: damage from its type and power; extra effects not modeled');
    for (const [who, a] of [['attacker', attSpec.ab], ['defender', defSpec.ab]]) {
      const info = abilityInfo(a);
      if (info.x && !['Striker', 'Fatal Precision', 'ORAORAORAORA!', 'Bull Rush', 'Primal Armor', 'Bone Zone', 'Feline Prowess', 'Sage Power', 'Valiant Shield'].includes(a))
        notes.push(`${a} (${who}): ${info.d} Not modeled.`);
    }
    const hp = maxHP(defSpec);
    const cur = defSpec.hpPct != null && defSpec.hpPct < 100 ? Math.max(1, Math.round(hp * defSpec.hpPct / 100)) : hp;
    const rolls = r.rolls;
    const min = Math.min(...rolls), max = Math.max(...rolls);
    const n = min > 0 ? Math.ceil(cur / min) : 0;
    const koAll = rolls.filter(x => x >= cur).length / rolls.length;
    let text = '';
    if (min >= cur) text = 'guaranteed OHKO';
    else if (koAll > 0) text = `${(100 * koAll).toFixed(1)}% chance to OHKO`;
    else if (n > 0) text = `guaranteed ${n}HKO`;
    // (v116) not against a move that hits more than once: the first hit leaves 1 HP and the next knocks it out (the tower
    // Marowak's Bonemerang through Sturdy)
    const sashed = cur === hp && (itemName(defSpec.it) === 'Focus Sash' || (defSpec.ab === 'Sturdy' && !breaksMold(attSpec.ab, m.i))) && max >= cur && !(r.hits > 1);
    // a move that grows in power: the least damage of each of its first five uses in a row
    const powers = rampPowers(m, attSpec);
    const steps = powers ? null : stepSeq(m, attSpec, defSpec, { weather, terrain, defSide, hits });
    const seq = powers ? powers.map(bp => Math.min(...rawRolls(attSpec, defSpec, moveId, { weather, terrain, defSide, hits, bp }).rolls)) : steps;
    return {
      move: m, moveName: m.f, type: r.type, eff: r.eff, hp, cur,
      min, max, minPct: 100 * min / hp, maxPct: 100 * max / hp,
      critMax: Math.max(...rc.rolls), critMaxPct: 100 * Math.max(...rc.rolls) / hp, critMinPct: 100 * Math.min(...rc.rolls) / hp,
      hits: r.hits, acc: Math.round(100 * accuracyOf(attSpec, defSpec, m)), priority: priorityOfMove(attSpec, m, terrain), seq, seqHold: !!steps,
      ko: { text, n: min >= cur ? 1 : n, chance: koAll }, sashed, notes,
      critChance: critChanceOf(attSpec, defSpec, m),
    };
  }

  /** damage() for Metronome: its range runs from the 10th to the 90th percentile of everything it can call (a status
   *  move or a miss is 0), which is what a matchup races with; the knockout odds use the whole mix. */
  function metronomeDamage(attSpec, defSpec, m, o) {
    const r = metronomeRolls(attSpec, defSpec, o), rc = metronomeRolls(attSpec, defSpec, Object.assign({ crit: true }, o));
    const hp = maxHP(defSpec);
    const cur = defSpec.hpPct != null && defSpec.hpPct < 100 ? Math.max(1, Math.round(hp * defSpec.hpPct / 100)) : hp;
    const q = (rolls, f) => rolls[Math.min(rolls.length - 1, Math.floor(f * rolls.length))];
    const min = q(r.rolls, 0.1), max = q(r.rolls, 0.9);
    const koAll = r.rolls.filter(x => x >= cur).length / r.rolls.length;
    return {
      move: m, moveName: m.f, type: '???', eff: 1, hp, cur, metronome: true, mean: r.mean, meanPct: 100 * r.mean / hp,
      min, max, minPct: 100 * min / hp, maxPct: 100 * max / hp,
      critMax: q(rc.rolls, 0.9), critMaxPct: 100 * q(rc.rolls, 0.9) / hp, critMinPct: 100 * q(rc.rolls, 0.1) / hp,
      hits: 1, acc: 100, priority: 0, seq: null,
      ko: { text: koAll > 0 ? `${(100 * koAll).toFixed(1)}% chance to OHKO` : '', n: min > 0 ? Math.ceil(cur / min) : 0, chance: koAll }, sashed: false,
      notes: r.notes.slice(), critChance: 0,
    };
  }

  // ---- probabilities: damage distribution of one attack, and the chance of fainting ----
  const HIT_DIST = { 2: 0.35, 3: 0.35, 4: 0.15, 5: 0.15 };
  /** Probability mass over damage dealt by one use of a move (capped at cap), including
   *  hit counts, all 16 rolls, crits and accuracy. Returns Float64Array of length cap+1. */
  // (v135) field: { terrain, defSide } as damage() takes them (none: neither counts)
  function damageDist(attSpec, defSpec, moveId, weather, cap, field) {
    const f = field && (field.terrain || field.defSide) ? field : null;
    return memo(['DD', specKey(attSpec, true), specKey(defSpec, true), moveId, weather || '', cap].join('|') + (f ? '|' + (f.terrain || '') + '|' + sideKey(f.defSide) : ''),
      () => damageDistRaw(attSpec, defSpec, moveId, weather, cap, f));
  }
  function damageDistRaw(attSpec, defSpec, moveId, weather, cap, field) {
    const terrain = (field && field.terrain) || null, defSide = (field && field.defSide) || null;
    if (isMetronome(moveId)) return metronomeDist(attSpec, defSpec, weather, cap, field);
    const m = mv(moveId);
    const dist = new Float64Array(cap + 1);
    if (!m || m.k === 'X') { dist[0] = 1; return dist; }
    const base = baseOf(m);
    let hitsDist = { 0: 1 };
    if (base && Array.isArray(base.multihit)) {
      const [lo, hi] = base.multihit;
      if (attSpec.ab === 'Skill Link') hitsDist = { [hi]: 1 };
      else if (itemName(attSpec.it) === 'Loaded Dice') hitsDist = { 4: 0.5, 5: 0.5 };
      else if (lo === 2 && hi === 5) hitsDist = HIT_DIST;
      else hitsDist = { [hi]: 1 };
    }
    const acc = accuracyOf(attSpec, defSpec, m);
    const pc = critChanceOf(attSpec, defSpec, m);
    for (const [h, ph] of Object.entries(hitsDist)) {
      for (const crit of [false, true]) {
        const p = ph * (crit ? pc : 1 - pc) * acc;
        if (p <= 0) continue;
        const rolls = rawRolls(attSpec, defSpec, moveId, { weather, terrain, defSide, crit, hits: +h || 0 }).rolls;
        for (const r of rolls) dist[Math.min(cap, r)] += p / rolls.length;
      }
    }
    dist[0] += 1 - acc;
    return dist;
  }
  /** (v115) The damage one use of a move does when it hits, as chances over amounts (capped at cap): hit counts, all 16
   *  rolls and crits, with the field's terrain and the target side's screens. No misses: the race counts those apart. */
  function koDist(att, def, moveId, weather, terrain, defSide, cap) {
    const m = mv(moveId), dist = new Float64Array(cap + 1);
    if (!m || m.k === 'X') { dist[0] = 1; return dist; }
    const base = baseOf(m);
    let hitsDist = { 0: 1 };
    if (base && Array.isArray(base.multihit)) {
      const [lo, hi] = base.multihit;
      if (att.ab === 'Skill Link') hitsDist = { [hi]: 1 };
      else if (itemName(att.it) === 'Loaded Dice') hitsDist = { 4: 0.5, 5: 0.5 };
      else if (lo === 2 && hi === 5) hitsDist = HIT_DIST;
      else hitsDist = { [hi]: 1 };
    }
    const pc = critChanceOf(att, def, m);
    for (const [h, ph] of Object.entries(hitsDist)) {
      for (const crit of [false, true]) {
        const p = ph * (crit ? pc : 1 - pc);
        if (p <= 0) continue;
        const rolls = rawRolls(att, def, moveId, { weather, terrain, defSide, crit, hits: +h || 0 }).rolls;
        for (const r of rolls) dist[Math.min(cap, r)] += p / rolls.length;
      }
    }
    return dist;
  }
  /** (v134) A distribution's amounts with a chance, [amount, chance, amount, chance, ...], kept with it. */
  const pointsKept = new WeakMap();
  function pointsOf(dist) {
    let pts = pointsKept.get(dist);
    if (!pts) { pts = []; for (let d = 0; d < dist.length; d++) if (dist[d] > 1e-12) pts.push(d, dist[d]); pointsKept.set(dist, pts); }
    return pts;
  }
  /** Chance that n attacks drawn from dist add up to at least hp (dist is sparse: few non-zero entries). */
  function faintChance(dist, hp, n) {
    if (n <= 0) return 0;
    const pts = pointsOf(dist);
    let cur = new Map([[0, 1]]);
    let dead = 0;
    for (let k = 0; k < n; k++) {
      if (k === n - 1) {   // (v134) the last hit: only the ones that knock out count
        for (const [a, pa] of cur) {
          let i = pts.length;
          while (i > 0 && a + pts[i - 2] >= hp) i -= 2;
          for (; i < pts.length; i += 2) dead += pa * pts[i + 1];
        }
        break;
      }
      const next = new Map();
      for (const [a, pa] of cur) {
        for (let i = 0; i < pts.length; i += 2) {
          const v = a + pts[i], p = pa * pts[i + 1];
          if (v >= hp) dead += p;
          else next.set(v, (next.get(v) || 0) + p);
        }
      }
      cur = next;
      if (!cur.size) break;
    }
    return Math.min(1, dead);
  }

  /** Protosynthesis or Quark Drive switched on (Booster Energy, sun, Electric Terrain): the stat it raises (Speed ×1.5,
   *  the others ×1.3), counting stat stages, or null. */
  function qpStat(spec, weather, terrain) {
    const a = spec.ab, energy = /^Boost(er)? Energy$/.test(itemName(spec.it) || '');
    const on = (a === 'Protosynthesis' && (energy || /Sun/.test(weather || ''))) || (a === 'Quark Drive' && (energy || terrain === 'Electric'));
    if (!on) return null;
    const r = rawStats(spec), b = spec.boosts || {};
    const mod = k => Math.floor(r[k] * ((b[k] || 0) >= 0 ? (2 + (b[k] || 0)) / 2 : 2 / (2 - b[k])));
    return ['def', 'spa', 'spd', 'spe'].reduce((best, k) => (mod(k) > mod(best) ? k : best), 'atk');
  }
  // The game's SpeedCalc order: stage, weather abilities, other abilities, held item, then Quick Feet or paralysis
  function speedOf(spec, weather, terrain) {
    let s = rawStats(spec).spe;
    const b = (spec.boosts && spec.boosts.spe) || 0;
    const R = [[10, 40], [10, 35], [10, 30], [10, 25], [10, 20], [10, 15], [10, 10], [15, 10], [20, 10], [25, 10], [30, 10], [35, 10], [40, 10]][Math.max(0, Math.min(12, 6 + b))];
    s = Math.floor(s * R[0] / R[1]);
    const it = spec.it ? D.items[spec.it] || {} : {};
    const item = it.c || itemName(spec.it);
    const a = spec.ab;
    const w = weather || '';
    const umbrella = item === 'Utility Umbrella';
    if ((a === 'Swift Swim' && /Rain/.test(w) && !umbrella) || (a === 'Chlorophyll' && /Sun/.test(w) && !umbrella) || (a === 'Sand Rush' && w === 'Sand') || (a === 'Slush Rush' && /Snow|Hail/.test(w))) s *= 2;
    if (a === 'Surge Surfer' && terrain === 'Electric') s *= 2;
    if (qpStat(spec, weather, terrain) === 'spe') s = Math.floor(s * 1.5);
    if (a === 'Bull Rush' && spec.firstTurn) s = Math.floor(s * 1.5);
    if (it.he === 24) s = Math.floor(s * 3 / 4);                          // Radical Red: Macho Brace and the Power items cost a quarter
    else if (item === 'Choice Scarf') s = Math.floor(s * 15 / 10);
    else if (item === 'Iron Ball') s = Math.floor(s / 2);
    else if (item === 'Quick Powder' && /^Ditto/.test((sp(spec.s) || {}).n || '')) s *= 2;
    const status = spec.status || (spec.st ? STATUS_CODE[spec.st] : '');
    if (a === 'Quick Feet' && status) s = Math.floor(s * 15 / 10);
    else if (status === 'par') s = Math.floor(s / 2);
    return s;
  }

  function weatherFor(a, b, aFirst) {
    const wa = WEATHER_SETTERS[a.ab], wb = WEATHER_SETTERS[b.ab];
    if (wa && wb) return aFirst ? wb : wa;   // the slower setter's weather lasts
    // else a setter's weather, else the fight's own: the map's rain, sandstorm or sun (bossTeam's fieldWx)
    return wa || wb || a.fieldWx || b.fieldWx || null;
  }

  // (v134) kept with the spec object (statKey checks it hasn't been edited), so most lookups need no key
  function statsOf(spec) {
    const k = statKey(spec), c = statKeys.get(spec);
    return c.v || (c.v = memo('S|' + k, () => ({ hp: 0, raw: null })));
  }
  function maxHP(spec) { const v = statsOf(spec); return v.hp || (v.hp = buildMon(Object.assign({}, spec, { hpPct: 100 })).maxHP()); }
  function rawStats(spec) { const v = statsOf(spec); return v.raw || (v.raw = Object.assign({}, buildMon(Object.assign({}, spec, { hpPct: 100, boosts: {} })).rawStats)); }

  /** One-on-one outlook between my Pokemon and theirs (both at the HP given in the specs). */
  /** entry: true (default) = both Pokemon have just come in (Intimidate, first-turn effects apply);
   *  false = a battle already in progress, boosts as given. */
  function matchup(mine, theirs, opts) {
    const o = opts || {};
    const key = ['MU', specKey(mine, true), sleepTag(mine), mine.mv ? mine.mv.join('.') : '', specKey(theirs, true), sleepTag(theirs), theirs.mv ? theirs.mv.join('.') : '',
      o.weather === undefined ? 'auto:' + (mine.fieldWx || theirs.fieldWx || '') : (o.weather || ''), o.entry === false ? 0 : 1,
      o.terrain || '', sideKey(o.mySide), sideKey(o.theirSide)].join('|');
    return memo(key, () => matchupRaw(mine, theirs, o));
  }
  const NO_REST = Object.freeze(new Array(41).fill(0));
  const PINCH_HEAL = new Set(['Figy Berry', 'Wiki Berry', 'Mago Berry', 'Aguav Berry', 'Iapapa Berry']);
  /** faintChance() for a Pokemon whose item gives HP back (heal from healOf in matchupRaw): heal.regen at the end of the
   *  turn before each hit after the first, its berry once a hit leaves it at or under the berry's threshold. */
  function faintChanceHeal(dist, hp, n, heal) {
    if (n <= 0) return 0;
    const pts = pointsOf(dist);
    const berry = heal.berry;
    let cur = new Map([[Math.round(hp) * 2 + (berry ? 0 : 1), 1]]);   // HP left x 2 + 1 once the berry is gone
    let dead = 0;
    for (let k = 0; k < n; k++) {
      const next = new Map();
      for (const [key, pa] of cur) {
        const ate = key & 1, h0 = k > 0 ? Math.min(heal.max, (key >> 1) + heal.regen) : key >> 1;
        for (let i = 0; i < pts.length; i += 2) {
          let v = h0 - pts[i], a = ate;
          const p = pa * pts[i + 1];
          if (v <= 0) { dead += p; continue; }
          if (k === n - 1) continue;   // (v134) nothing after the last hit
          if (!a && v <= berry.at) { v = Math.min(heal.max, v + berry.heal); a = 1; }
          const nk = v * 2 + a;
          next.set(nk, (next.get(nk) || 0) + p);
        }
      }
      cur = next;
      if (!cur.size) break;
    }
    return Math.min(1, dead);
  }
  const SLEEPLESS = new Set(['Insomnia', 'Vital Spirit', 'Sweet Veil', 'Comatose', 'Purifying Salt']);
  // (Dec 13) moves that work only under a condition (see matchupRaw's race)
  const CONDITIONAL = new Set(['Upper Hand', 'Sucker Punch', 'Thunderclap', 'Focus Punch', 'Fake Out', 'First Impression', 'Dream Eater',
    'Poltergeist', 'Steel Roller', 'Belch']);
  const ONCE_ONLY = new Set(['Burn Up', 'Double Shock']);
  /** Can this hit be used every turn of a one-on-one race? foePri: the other side attacks with priority every turn;
   *  foeHits: it attacks at all; theirs: the hit is the boss's (its target is me). */
  function raceable(h, target, foePri, foeHits, theirs) {
    const n = h.move.f;
    if (!CONDITIONAL.has(n)) return true;
    if (n === 'Upper Hand') return foePri;
    if (n === 'Sucker Punch' || n === 'Thunderclap') return foeHits;
    if (n === 'Focus Punch') return !foeHits;
    if (n === 'Dream Eater') return target.status === 'slp' || target.st === 'slp' || target.ab === 'Comatose';
    if (n === 'Poltergeist') return !!target.it;
    return false;   // Fake Out, First Impression (first turn only), Steel Roller (no terrain here), Belch (no berry eaten)
  }
  /** (v102) The screens up on one side ({ isReflect, isLightScreen, isAuroraVeil }) as a short key. */
  const sideKey = ds => (ds ? (ds.isReflect ? 'r' : '') + (ds.isLightScreen ? 'l' : '') + (ds.isAuroraVeil ? 'v' : '') : '');
  // (v102) terrain: the field's terrain for the race (damage, Grassy Glide's priority, Surge Surfer and Quark Drive);
  // mySide / theirSide: the screens on each side ({ isReflect, isLightScreen, isAuroraVeil }), on the hits taken there
  function matchupRaw(mine, theirs, { weather: forced, entry = true, terrain = null, mySide = null, theirSide = null } = {}) {
    // Intimidate: theirs arrives after a KO (set mode) and lowers my Attack; mine lowers theirs when I switch in
    const me = Object.assign({}, mine, { boosts: Object.assign({}, mine.boosts) });
    const them = Object.assign({}, theirs, { boosts: Object.assign({}, theirs.boosts), firstTurn: entry });
    if (entry) {
      if (them.ab === 'Intimidate' && !NO_INTIMIDATE.has(me.ab))
        me.boosts.atk = (me.boosts.atk || 0) - 1;
      if (me.ab === 'Intimidate' && !NO_INTIMIDATE.has(them.ab)) them.boosts.atk = (them.boosts.atk || 0) - 1;
    }
    Object.freeze(me); Object.freeze(them);   // (v134) nothing changes them from here: their keys are built once
    const prelimMeFaster = speedOf(me, null) > speedOf(them, null);
    const weather = forced !== undefined ? forced : weatherFor(me, them, prelimMeFaster);
    const mySpeed = speedOf(me, weather, terrain), theirSpeed = speedOf(them, weather, terrain);
    const myHits = (me.mv || []).map(id => damage(me, them, id, { weather, terrain, defSide: theirSide })).filter(Boolean);
    const theirHits = (them.mv || []).map(id => damage(them, me, id, { weather, worst: true, terrain, defSide: mySide })).filter(Boolean);
    // (Dec 13) the race uses one move every turn, so moves that only work under a condition don't race unless the
    // condition holds every turn: Upper Hand only when the other side's attack has priority, Sucker Punch only when it
    // attacks, Focus Punch only when nothing hits it first, Fake Out and First Impression never (first turn only),
    // Dream Eater only on a sleeping target, Poltergeist only on one holding an item, Steel Roller and Belch never here;
    // Burn Up and Double Shock count only when one use is enough (once).
    const theirRace = theirHits.filter(h => raceable(h, me, myHits.some(x => x.max > 0 && x.priority > 0 && !CONDITIONAL.has(x.move.f)), myHits.some(x => x.max > 0), true));
    const byMax = theirRace.slice().sort((a, b) => (b.max - a.max));
    const myHP = maxHP(me) * (me.hpPct != null ? me.hpPct / 100 : 1);
    // what a status takes at the end of each turn of the race: rest[k] is the total after k turns (poison 1/8, bad
    // poison 1/16 more each turn from where its count is, burn and frostbite 1/16; none with Magic Guard or Poison Heal)
    // (Black Sludge on a Pokemon that isn't Poison type takes an eighth each turn too)
    const typesOf = x => x.types || sp(x.s).t;
    const restOf = x => {
      const s = x.status || '';
      const sludge = x.ab !== 'Magic Guard' && x.ab !== 'Klutz' && itemName(x.it) === 'Black Sludge' && !typesOf(x).includes('Poison');
      if ((!s || s === 'par' || s === 'slp') && !sludge) return NO_REST;
      const out = [0], mx = maxHP(x);
      const per = k => ((x.ab === 'Magic Guard' || ((s === 'psn' || s === 'tox') && x.ab === 'Poison Heal')) ? 0
        : s === 'psn' ? Math.max(1, Math.floor(mx / 8)) : s === 'tox' ? Math.max(1, Math.floor(mx * Math.min(15, (x.toxic || 0) + k) / 16))
        : (s === 'brn' || s === 'frz') ? Math.max(1, Math.floor(mx / 16)) : 0) + (sludge ? Math.max(1, Math.floor(mx / 8)) : 0);
      for (let k = 1; k <= 40; k++) out.push(out[k - 1] + per(k));
      return out;
    };
    const myRest = restOf(me), theirRest = restOf(them);
    // (Dec 14) the share of the damage a draining move gives back (Big Root: 1.3 times as much)
    const drainOf = m => { const b = m ? baseOf(m) : null; return b && Array.isArray(b.drain) && m.k !== 'X' ? (b.drain[0] / b.drain[1]) * (itemName(me.it) === 'Big Root' ? 1.3 : 1) : 0; };
    const drainAny = myHits.some(h => drainOf(h.move) > 0);
    // what its held item gives back, as the simulator plays it: Leftovers (Black Sludge on a Poison type) a sixteenth at
    // the end of each turn, Poison Heal an eighth while poisoned; a berry once it falls to half HP (Sitrus a quarter, Oran
    // 10 HP, Berry Juice 20) or to a quarter, half with Gluttony (Figy, Wiki, Mago, Aguav, Iapapa: a third), twice as
    // much with Ripen, a third more with Cheek Pouch. No berry against Unnerve, no item with Klutz.
    const healOf = (x, foe) => {
      const it = (x.ab === 'Klutz' ? null : itemName(x.it)) || '', mx = maxHP(x), r = x.ab === 'Ripen' ? 2 : 1;
      const out = { max: mx, regen: 0, berry: null };
      if (it === 'Leftovers' || (it === 'Black Sludge' && typesOf(x).includes('Poison'))) out.regen += Math.max(1, Math.floor(mx / 16));
      if ((x.status === 'psn' || x.status === 'tox') && x.ab === 'Poison Heal') out.regen += Math.max(1, Math.floor(mx / 8));
      if (/Berry$/.test(it) && /^(Unnerve|As One)/.test(foe.ab || '')) return out;
      const pouch = x.ab === 'Cheek Pouch' ? Math.floor(mx / 3) : 0;
      if (it === 'Sitrus Berry') out.berry = { at: mx / 2, heal: Math.floor(r * mx / 4) + pouch };
      else if (it === 'Oran Berry') out.berry = { at: mx / 2, heal: 10 * r + pouch };
      else if (it === 'Berry Juice') out.berry = { at: mx / 2, heal: 20 };
      else if (PINCH_HEAL.has(it)) out.berry = { at: mx / (x.ab === 'Gluttony' ? 2 : 4), heal: Math.floor(r * mx / 3) + pouch };
      return out;
    };
    const myHeal = healOf(me, them), theirHeal = healOf(them, me);
    const myHealing = myHeal.regen > 0 || !!myHeal.berry;
    const restAt = (arr, k) => arr[Math.max(0, Math.min(arr.length - 1, k))];
    // the hits it takes to knock out hp when the target also loses rest[k] by the end of turn k (hit t lands after t-1
    // turn ends), gets heal.regen back at each turn's end and eats its berry once it falls to the berry's threshold
    // (healing that outlasts the hits: it never goes down)
    const hitsFor = (per, hp, rest, heal) => {
      if (!(per > 0)) return Infinity;
      if (!heal || (!heal.regen && !heal.berry)) {
        if (!rest[rest.length - 1]) return Math.ceil(hp / per);
        let t = 1;
        while (t < 60 && t * per + restAt(rest, t - 1) < hp) t++;
        return t;
      }
      let left = hp, ate = !heal.berry;
      const eat = () => { if (!ate && left > 0 && left <= heal.berry.at) { left = Math.min(heal.max, left + heal.berry.heal); ate = true; } };
      for (let t = 1; t < 60; t++) {
        left -= per;
        if (left <= 0) return t;
        eat();
        left = Math.min(heal.max, left + heal.regen) - (restAt(rest, t) - restAt(rest, t - 1));
        if (left <= 0) return t + 1;
        eat();
      }
      return Infinity;
    };
    // (v115) the chance my attack knocks them out in fewer hits than its lowest roll needs (higher rolls, crits, more
    // hits from a multi-hit move): [[k, the chance the knockout comes on hit k], ...] for k under toKO, or null. Their
    // status damage counted up front, their healing as hitsFor counts it; not for Rollout and the like, Metronome, or
    // races of more than five hits (worked out once per attack: it doesn't depend on their move).
    const koMemo = new Map();
    const koSoon = (h, toKO) => {
      if (toKO < 2 || toKO > 5 || h.seq || h.metronome || !(h.min > 0) || !(h.cur > 0)) return null;
      if (koMemo.has(h)) return koMemo.get(h);
      let out = null, prev = 0;
      const cap = Math.ceil(h.cur);
      const kd = koDist(me, them, h.move.i, weather, terrain, theirSide, cap);
      let top = 0;
      for (let d = cap; d > 0; d--) if (kd[d] > 1e-12) { top = d; break; }
      const healing = theirHeal.regen > 0 || !!theirHeal.berry;
      for (let k = h.sashed ? 2 : 1; k < toKO && prev < 1 - 1e-9; k++) {
        const need = h.cur - restAt(theirRest, k - 1);
        if (need > 0 && k * top < need) continue;
        const f = need <= 0 ? 1 : healing ? faintChanceHeal(kd, need, k, theirHeal) : faintChance(kd, need, k);
        if (f > prev + 1e-9) { (out = out || []).push([k, f - prev]); prev = f; }
      }
      koMemo.set(h, out);
      return out;
    };
    // (v104) the race against one of their moves, used every turn: my best attack (least risk) and what it risks
    const raceAgainst = threat => {
      const myRace = myHits.filter(h => raceable(h, them, !!(threat && threat.priority > 0), !!threat, false));
      const theirMax = threat ? threat.max : 0;
      let toKOme = theirMax > 0 ? hitsFor(theirMax, myHP, myRest, myHeal) : Infinity;
      const hpInt = Math.max(1, Math.round(myHP));
      let dist = null;
      // turns lost to sleep. Asleep now: the turns it still sleeps through (a battle's spec says sleepLeft: the game's
      // counter less one; else two). Drowsy from Yawn (yawn 1: it falls asleep at the end of this turn unless it leaves):
      // turns 2 and 3 (the sleep it gets lasts one to three turns, two on average).
      const sleepNow = x => (x.status === 'slp' ? (x.sleepLeft != null ? Math.max(0, x.sleepLeft) : 2) : 0);
      const drowsy = x => (!x.status && x.yawn === 1 && !SLEEPLESS.has(x.ab));
      const sleptTurns = (x, upTo) => {   // how many of turns 1..upTo x sleeps through
        if (!(upTo > 0)) return 0;
        if (x.status === 'slp') return Math.min(upTo, sleepNow(x));
        return drowsy(x) ? Math.max(0, Math.min(upTo, 3) - 1) : 0;
      };
      // the turns x needs to land `hits` attacks, sleeping through what it must
      const turnsFor = (x, hits) => {
        if (!isFinite(hits)) return Infinity;
        if (x.status === 'slp') return hits + sleepNow(x);
        return drowsy(x) && hits > 1 ? hits + 2 : hits;
      };
      // turns my move spends not hitting, each one a free attack for them: a recharge after every hit but the last (Hyper
      // Beam; the last one's recharge goes to whoever comes in next), a charge turn before every hit (Solar Beam and Solar
      // Blade outside the sun, Electro Shot outside the rain, Sky Attack, Razor Wind, Meteor Beam; Power Herb skips one)
      const idleTurns = (h, hits) => {
        const e = h.move.e;
        if (e === 80) return Math.max(0, hits - 1);
        if (![151, 145, 75, 39].includes(e)) return 0;
        if ((e === 151 && /Sun/.test(weather || '')) || (h.move.f === 'Electro Shot' && /Rain/.test(weather || ''))) return 0;
        return Math.max(0, hits - (itemName(me.it) === 'Power Herb' ? 1 : 0));
      };
      // each of my attacks played out: how many hits it needs, who moves first (priority, then Speed), and the chance of
      // losing my Pokemon before it wins (their best move every turn they're awake, all rolls, hit counts, crits, my
      // accuracy, the turns I sleep through, and what a status takes from either of us at the end of each turn)
      const outcome = h => {
        let toKO = h.min > 0 ? hitsFor(h.min, h.cur, theirRest, theirHeal) : Infinity;
        if (ONCE_ONLY.has(h.move.f) && toKO > 1) toKO = Infinity;   // Burn Up, Double Shock: the second use fails
        if (h.seq && h.min > 0) {   // Rollout and friends: add up the growing hits (after five, Rollout starts over)
          let sum = 0, k = 0;
          // a move that changes a stat each use (Fire Lash, Overheat): its fifth use stands for the ones after
          while (sum + restAt(theirRest, k - 1) < h.cur && k < 20) { sum += h.seq[h.seqHold ? Math.min(k, h.seq.length - 1) : k % h.seq.length]; k++; }
          toKO = h.seqHold ? (sum + restAt(theirRest, k - 1) >= h.cur ? k : Infinity) : Math.min(toKO, k);
        }
        if (h.sashed && toKO === 1) toKO = 2;
        const first = threat ? (h.priority > threat.priority || (h.priority === threat.priority && mySpeed > theirSpeed)) : mySpeed > theirSpeed;
        // their attacks before my last hit: one each turn they're awake, none on that turn if I move first
        const theirTurns = n => Math.max(0, n - sleptTurns(them, n));
        // (Dec 14) a draining move (Drain Kiss, Giga Drain, Drain Punch...) gives back part of each hit before their next
        // attack: the HP it'd have for their hits goes up by that much (the first heal only as far as full HP when it
        // moves first; later ones come after a hit, so there's room)
        const dr = drainOf(h.move);
        const healPer = dr > 0 && h.min > 0 ? Math.floor(Math.min(h.min, h.cur) * dr) : 0;
        // the race when my k-th hit is the knockout
        const at = k => {
          const turns = turnsFor(me, k) + (isFinite(k) ? idleTurns(h, k) : 0);
          const taken = !isFinite(turns) ? Infinity : theirTurns(first ? turns - 1 : turns);
          const nHeals = isFinite(turns) ? Math.max(0, Math.min(k - 1, first ? taken : taken - 1)) : 0;
          const drained = healPer && nHeals ? (first ? Math.min(healPer, Math.max(0, maxHP(me) - hpInt)) + healPer * (nHeals - 1) : healPer * nHeals) : 0;
          // my HP less what my status takes by the end of a turn (the turn I knock them out ends too, so it counts)
          const hpBy = t => Math.max(0, hpInt - restAt(myRest, t)) + (hpInt - restAt(myRest, t) > 0 ? drained : 0);
          let r = 1;
          if (isFinite(turns) && threat) {
            if (!dist) dist = damageDist(them, me, threat.move.i, weather, (myHealing ? Math.max(hpInt, myHeal.max) : hpInt) + (drainAny ? maxHP(me) : 0));
            const faint = (hp, n) => (myHealing ? faintChanceHeal(dist, hp, n, myHeal) : faintChance(dist, hp, n));
            r = hpBy(turns) <= 0 ? 1 : faint(hpBy(turns), taken);
            const myAcc = h.acc === 0 ? 1 : Math.min(1, h.acc / 100);
            if (myAcc < 1) {                                  // one miss gives them one more attack (and my status one more turn)
              const pMiss = 1 - Math.pow(myAcc, k);
              r = r + pMiss * ((hpBy(turns + 1) <= 0 ? 1 : faint(hpBy(turns + 1), theirTurns(first ? turns : turns + 1))) - r);
            }
          } else if (isFinite(turns) && !threat) r = hpBy(turns) <= 0 ? 1 : 0;
          return { turns, taken, r, drained };
        };
        const w = at(toKO);
        // (v115) the knockout can come sooner than the lowest roll says (a 75% one-hit knockout is one hit three times in
        // four): the risk is each hit count's, weighed by its chance. The turns and hits taken stay the lowest roll's.
        let r = w.r;
        const soon = isFinite(toKO) && r > 0 ? koSoon(h, toKO) : null;
        if (soon) {
          let left = 1;
          r = 0;
          for (const [k, p] of soon) { r += p * at(k).r; left -= p; }
          r += Math.max(0, left) * w.r;
        }
        return { h, toKO, turns: w.turns, first, taken: w.taken, r, drained: w.drained };
      };
      // the attack a player would pick here: least risk, then fewest hits, then most damage (a weaker priority move can win
      // a matchup the strongest move loses)
      const pick = myRace.map(outcome).sort((a, b) => (a.r - b.r) || (a.toKO - b.toKO) || (b.h.min - a.h.min) || (b.h.acc - a.h.acc))[0] || null;
      return { threat, myRace, theirMax, toKOme, pick };
    };
    // (v104) their threat is the move that leaves my best attack most at risk, not the one with the biggest top roll: a
    // multi-hit move's top counts every hit landing (Scale Shot at five hits), so it beat a sure-knockout Earthquake
    // and the risk came out at a third. Ties keep the biggest top roll.
    let race = raceAgainst(byMax[0] || null);
    const riskOf = x => (x.pick ? x.pick.r : 1);
    for (const t of byMax.slice(1)) {
      if (!(t.max > 0) || riskOf(race) >= 1) break;
      const x = raceAgainst(t);
      if (riskOf(x) > riskOf(race) + 1e-9) race = x;
    }
    const { threat, theirMax, toKOme, pick } = race;
    const best = pick ? pick.h : null;
    const toKOthem = pick ? pick.toKO : Infinity;
    const meFirst = pick ? pick.first : mySpeed > theirSpeed;
    const myTurns = pick ? pick.turns : Infinity;
    const hitsTaken = pick ? pick.taken : Infinity;
    // what my status takes over the race, the turn of the knockout included
    const restTaken = isFinite(myTurns) ? restAt(myRest, myTurns) : 0;
    // with an item that heals: what's left after those hits (the first one given), healing between them
    const healedTaken = firstHit => {
      let left = myHP, ate = !myHeal.berry;
      for (let k = 0; k < hitsTaken; k++) {
        if (k > 0) left = Math.min(myHeal.max, left + myHeal.regen);
        left -= k === 0 ? firstHit : theirMax;
        if (left <= 0) return Infinity;
        if (!ate && left <= myHeal.berry.at) { left = Math.min(myHeal.max, left + myHeal.berry.heal); ate = true; }
      }
      return myHP - left + restTaken;
    };
    const drainBack = pick ? pick.drained || 0 : 0;
    const dmgTaken = hitsTaken === Infinity ? Infinity : (myHealing ? healedTaken(theirMax) : hitsTaken * theirMax + restTaken) - drainBack;
    const critTaken = hitsTaken === Infinity ? Infinity : (myHealing ? healedTaken(hitsTaken > 0 && threat ? threat.critMax : 0)
      : (hitsTaken > 0 && threat ? threat.critMax + (hitsTaken - 1) * theirMax : 0) + restTaken) - drainBack;
    const risk = pick ? pick.r : 1;
    let verdict;
    if (!best || !isFinite(toKOthem)) verdict = 'lose';
    else if (risk <= 1e-9) verdict = 'safe';
    else if (risk <= 0.05) verdict = 'ok';
    else if (risk <= 0.35) verdict = 'risky';
    else verdict = 'lose';
    const accRisk = best && best.acc < 100 ? best.acc : null;
    return {
      best, threat, myHits, theirHits, mySpeed, theirSpeed, meFirst, weather,
      toKOthem, toKOme, hitsTaken, verdict, accRisk, risk,
      hpLeftPct: isFinite(dmgTaken) ? Math.min(100, Math.max(0, 100 * (myHP - dmgTaken) / maxHP(me))) : 0,
      critHpLeftPct: isFinite(critTaken) ? Math.min(100, Math.max(0, 100 * (myHP - critTaken) / maxHP(me))) : 0,
    };
  }

  /** The boss's team as specs, with levels that follow the player's top level resolved. */
  function bossTeam(bossIndex, playerTop) {
    const b = D.bosses[bossIndex];
    return b.party.map(m => Object.assign({}, m, {
      lv: m.lv != null ? m.lv : Math.max(1, Math.min(100, (playerTop || b.cap) + m.rel + REL)),
      nat: m.nat != null ? m.nat : 0,
      ab: canonAbility(m.ab || ((sp(m.s) || {}).a || [])[0] || null),
      fr: (m.mv || []).includes(FRUSTRATION) ? 0 : 255,     // CFRU: trainer Pokemon get full friendship, or none with Frustration
      // the weather of the map it's fought on, all battle long (Bugsy's Route 25 rains, Blaine's Cinnabar Island is in
      // harsh sun): the battle starts with it, matchups assume it
      fieldWx: b.wx || null,
      // every trainer battle runs AI flags 7 (the game's GetAIFlags ignores the trainer table's flags: ai.js); (v116) a
      // scripted battle has its own (the tower Marowak's: 1)
      ai: b.scripted && b.ai ? b.ai : 7,
    }, m.startBoosts ? { boosts: Object.assign({}, m.startBoosts) } : {}));   // (v108) one that starts boosted (the tower Marowak): matchups see it
  }

  const VERDICT_SCORE = { safe: 3, ok: 2, risky: 1, lose: 0 };
  const WEATHER_USERS = { 'Sand Rush': 'Sand', 'Sand Force': 'Sand', 'Swift Swim': 'Rain', 'Rain Dish': 'Rain', Hydration: 'Rain',
    Chlorophyll: 'Sun', 'Solar Power': 'Sun', 'Leaf Guard': 'Sun', 'Slush Rush': 'Snow', 'Ice Body': 'Snow', Protosynthesis: 'Sun' };

  /** Weather the boss team keeps up: the first weather setter in its party, else the map's own weather. */
  function teamWeather(team) {
    for (const t of team) if (WEATHER_SETTERS[t.ab]) return WEATHER_SETTERS[t.ab];
    return (team.find(t => t.fieldWx) || {}).fieldWx || null;
  }

  /** Best six (and a lead) from the roster against one boss. roster: array of specs with a `key`. */
  function planBoss(bossIndex, roster, partyKeys) {
    const top = Math.max(...roster.filter(r => !partyKeys || partyKeys.includes(r.key)).map(r => r.lv), 1);
    const team = bossTeam(bossIndex, top);
    const tw = teamWeather(team);
    // a teammate's weather can still be up when a weather-user comes in: assume it for those Pokemon
    const grid = roster.map(r => team.map(t => matchup(r, t, (tw && WEATHER_USERS[t.ab] === tw) ? { weather: tw } : {})));
    const answers = team.map((t, j) => roster.map((r, i) => ({ r, i, m: grid[i][j] }))
      .sort((a, b) => (VERDICT_SCORE[b.m.verdict] - VERDICT_SCORE[a.m.verdict]) || (a.m.risk - b.m.risk) || (b.m.hpLeftPct - a.m.hpLeftPct)));
    // greedy cover: pick the Pokemon that adds the most safe/ok answers
    const chosen = [];
    const covered = team.map(() => 0);
    const slots = Math.min(6, roster.length);
    while (chosen.length < slots) {
      let bestI = -1, bestGain = -1;
      roster.forEach((r, i) => {
        if (chosen.includes(i)) return;
        let gain = 0;
        team.forEach((t, j) => {
          const s = VERDICT_SCORE[grid[i][j].verdict];
          gain += Math.max(0, s - covered[j]) * 10 + grid[i][j].hpLeftPct / 100;
        });
        if (gain > bestGain) { bestGain = gain; bestI = i; }
      });
      if (bestI < 0) break;
      chosen.push(bestI);
      team.forEach((t, j) => { covered[j] = Math.max(covered[j], VERDICT_SCORE[grid[bestI][j].verdict]); });
    }
    const leadAnswer = answers[0].find(a => chosen.includes(a.i));
    return { team, grid, answers, chosen, lead: leadAnswer ? leadAnswer.i : chosen[0], top, teamWeather: tw };
  }

  /** Moves a Pokemon can use at its level: level-up moves (Move Relearner) and TMs, Hardcore bans removed. */
  function learnable(speciesId, level) {
    const L = D.learn[speciesId];
    const s = sp(speciesId);
    const out = new Map();
    if (L) {
      for (const [lv, id] of L.l) if (lv <= level && mv(id)) out.set(id, lv === 0 ? 'Evolution' : `Lv ${lv}`);
      for (const t of L.t) { const id = D.tms[t]; if (mv(id) && !out.has(id)) out.set(id, t < 120 ? `TM${String(t + 1).padStart(2, '0')}` : `HM${String(t - 119).padStart(2, '0')}`); }
      for (const id of L.u || []) if (mv(id) && !out.has(id)) out.set(id, 'Move Tutor');
    }
    const list = [];
    for (const [id, how] of out) list.push({ id, how, banned: isBanned(id, s && s.g) });
    return list;
  }
  function upcoming(speciesId, level) {
    const L = D.learn[speciesId];
    return L ? L.l.filter(([lv, id]) => lv > level && mv(id)).slice(0, 6).map(([lv, id]) => ({ id, lv })) : [];
  }
  function isBanned(moveId, speciesName) {
    if (MODE !== 'hardcore') return false;   // only Hardcore restricts your moves
    if (banned.has(moveId)) return true;
    if (condBanned.has(moveId) && !condOK.has(speciesName)) return true;
    return false;
  }

  /** Four moves (from what it can learn) that cover a boss team best.
   *  includeTMs: also consider TM/HM moves (the player may not own them yet). */
  function suggestMoves(spec, bossIndex, playerTop, includeTMs) {
    const team = bossTeam(bossIndex, playerTop || spec.lv);
    const pool = learnable(spec.s, spec.lv).filter(x => !x.banned && (includeTMs || !/^[TH]M/.test(x.how)));
    for (const id of spec.mv || []) if (!pool.some(x => x.id === id) && mv(id)) pool.push({ id, how: 'Known', banned: isBanned(id, sp(spec.s).g) });
    const scored = pool.filter(x => mv(x.id).k !== 'X').map(x => ({
      ...x, per: team.map(t => { const d = damage(Object.assign({}, spec, { mv: [x.id] }), t, x.id); return d ? Math.min(100, d.minPct) * (d.acc / 100) : 0; }),
    }));
    const picked = [];
    const bestPer = team.map(() => 0);
    for (let k = 0; k < 4 && scored.length; k++) {
      let top = null, gain = -1;
      for (const c of scored) {
        if (picked.includes(c)) continue;
        const g = c.per.reduce((s, v, j) => s + Math.max(0, v - bestPer[j]), 0);
        if (g > gain) { gain = g; top = c; }
      }
      if (!top || gain <= 0.5) break;
      picked.push(top);
      top.per.forEach((v, j) => { bestPer[j] = Math.max(bestPer[j], v); });
    }
    return { picked, bestPer, team, pool };
  }

  // ---------- evolutions ----------
  // the ROM's evolution methods: plain level-ups (with a branch: Attack vs Defense, Silcoon or Cascoon, male or female,
  // day or night, Toxel's nature) happen on their own when it levels; the rest you make happen
  const LEVEL_EVO = new Set([4, 8, 9, 10, 11, 12, 13, 20, 21, 22, 23, 31, 32]);
  const ITEM_EVO = 7, TRADE_EVO = new Set([5, 6]);
  /** Every way a species evolves: { to, method, item (a stone or other item you use), auto (a plain level-up), lv, how }.
   *  Radical Red gives every trade evolution an item you use instead (Link Cable, Metal Coat, King's Rock, Prism
   *  Scale...), so a trade row is left out when an item reaches the same species. */
  function evoWays(sid) {
    const rows = ((D.evo || {})[sid] || []).filter(([to]) => sp(to));
    const out = [];
    for (const [to, method, param, how] of rows) {
      if (TRADE_EVO.has(method) && rows.some(([t2, m2]) => t2 === to && m2 === ITEM_EVO)) continue;
      const w = { to, method, item: method === ITEM_EVO ? param : null, auto: LEVEL_EVO.has(method), how: evoHow(method, param, how, to) };
      const lv = LEVEL_EVO.has(method) || [16, 18, 28].includes(method) ? param : null;   // (v122) 18: the level is the param (Pancham 32)
      if (lv) w.lv = lv;
      if (!out.some(x => x.to === to && x.how === w.how)) out.push(w);
    }
    return out;
  }
  /** How to make an evolution happen, in plain words. */
  function evoHow(method, param, how, to) {
    const a = n => (/^[AEIOU]/.test(n) ? 'an ' : 'a ') + n;
    if (method === ITEM_EVO) return `Use ${a(itemName(param) || how.replace(/^item: /, ''))}`;
    if (method === 28) { const n = (sp(to) || {}).n || ''; return `Level ${param} ${/Midnight/.test(n) ? 'at night' : /Dusk/.test(n) ? 'at dusk' : 'by day'} (the Time Changer sets it)`; }
    if (method === 1) return 'Level up with high friendship';
    if (method === 2) return 'Level up with high friendship, by day';
    if (method === 3) return 'Level up with high friendship, at night';
    if (method === 17) return 'Level up knowing a ' + how.replace(/^knows an? /, '');
    if (method === 26) return 'Level up knowing ' + ((mv(param) || {}).f || how.replace(/^knows move: /, ''));
    // (v122) a type in the party: the data's line has the two numbers swapped ("Level 17 with a 32-type ..."): the level is
    // the param and the 17 is the type (Dark); Pancham is Level 32 with a Dark type in the party, as in the games
    if (method === 18) { const t = +((/Level (\d+)/.exec(how) || [])[1]); return `Level ${param} with ${a(t === 17 ? 'Dark' : `type ${t}`)}-type Pokémon in the party`; }
    if (TRADE_EVO.has(method)) return how.replace(/^trade/, 'Trade');
    return how.charAt(0).toUpperCase() + how.slice(1);
  }

  return { C, gen, D, sp, mv, breaksMold, plainName, sameMon, itemName, hardcoreAbility, natureName, abilityInfo, buildMon, damage, damageDist, faintChance, speedOf, matchup,
    evoWays, LEVEL_EVO, bossTeam, planBoss, teamWeather, learnable, upcoming, isBanned, suggestMoves, maxHP, rawStats, rawRolls, defChain, typeEff, hiddenPowerType, setMode, getMode, critChanceOf, accuracyOf, priorityOfMove, rampPowers, qpStat, canonAbility,
    isMetronome, metronomePool, metronomeStandIn,
    STATUS_CODE, WEATHER_SETTERS, HIGH_CRIT, ALWAYS_CRIT, STAT_MULT, clearCache: () => cache.clear() };
});
