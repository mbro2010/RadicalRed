/* Battle simulator and planner for Radical Red Hardcore boss fights (singles).
 * Damage comes from the engine (Smogon calc fed with ROM data); move effects come from the ROM's
 * effect IDs (FireRed numbering, extended by the engine) plus a few name tables for newer moves.
 * The boss AI is an approximation: it takes KOs, otherwise attacks hard, and sets up, statuses,
 * heals, lays hazards or pivots when those look good, as Radical Red's bosses visibly do. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createSim = factory;
})(typeof self !== 'undefined' ? self : this, function createSim(E) {
  'use strict';
  const D = E.D;
  const STAGE = s => (s >= 0 ? (2 + s) / 2 : 2 / (2 - s));
  const ACC_STAGE = s => (s >= 0 ? (3 + s) / 3 : 3 / (3 - s));
  const STATS5 = ['atk', 'def', 'spa', 'spd', 'spe'];

  // ---------------- move knowledge ----------------
  const POWDER = new Set(['Spore', 'Sleep Powder', 'Stun Spore', 'Poison Powder', 'Cotton Spore', 'Rage Powder', 'Magic Powder']);
  const SELF_DROP = { 'Close Combat': { def: -1, spd: -1 }, Superpower: { atk: -1, def: -1 }, 'Hammer Arm': { spe: -1 }, 'Ice Hammer': { spe: -1 },
    'V-create': { def: -1, spd: -1, spe: -1 }, 'Clanging Scales': { def: -1 }, 'Spin Out': { spe: -2 }, 'Make It Rain': { spa: -1 },
    'Armor Cannon': { def: -1, spd: -1 }, 'Headlong Rush': { def: -1, spd: -1 }, 'Dragon Ascent': { def: -1, spd: -1 },
    'Hyperspace Fury': { def: -1 }, Overheat: { spa: -2 }, 'Draco Meteor': { spa: -2 }, 'Leaf Storm': { spa: -2 }, 'Fleur Cannon': { spa: -2 },
    'Psycho Boost': { spa: -2 }, 'Scale Shot': { spe: 1, def: -1 } };
  const FANG = { 'Fire Fang': 'brn', 'Ice Fang': 'frz', 'Thunder Fang': 'par' };
  const SETUP = { 'Shell Smash': { atk: 2, spa: 2, spe: 2, def: -1, spd: -1 }, 'Quiver Dance': { spa: 1, spd: 1, spe: 1 }, Coil: { atk: 1, def: 1 },
    'Shift Gear': { atk: 1, spe: 2 }, 'Victory Dance': { atk: 1, def: 1, spe: 1 }, Geomancy: { spa: 2, spd: 2, spe: 2 }, Growth: { atk: 1, spa: 1 },
    'Dragon Dance': { atk: 1, spe: 1 }, 'Calm Mind': { spa: 1, spd: 1 }, 'Bulk Up': { atk: 1, def: 1 }, 'Fillet Away': { atk: 2, spa: 2, spe: 2 },
    'Tidy Up': { atk: 1, spe: 1 }, 'Work Up': { atk: 1, spa: 1 }, 'Hone Claws': { atk: 1 }, 'No Retreat': { atk: 1, def: 1, spa: 1, spd: 1, spe: 1 },
    'Clangorous Soul': { atk: 1, def: 1, spa: 1, spd: 1, spe: 1 }, 'Tail Glow': { spa: 3 }, 'Cotton Guard': { def: 3 }, Stockpile: { def: 1, spd: 1 }, Minimize: { eva: 2 } };
  const EFFECT_BOOST = { 10: { atk: 1 }, 11: { def: 1 }, 12: { spe: 1 }, 13: { spa: 1 }, 14: { spd: 1 }, 50: { atk: 2 }, 51: { def: 2 }, 52: { spe: 2 },
    53: { spa: 2 }, 54: { spd: 2 }, 206: { def: 1, spd: 1 }, 208: { atk: 1, def: 1 }, 211: { spa: 1, spd: 1 }, 212: { atk: 1, spe: 1 },
    156: { def: 1 }, 16: { eva: 1 } };
  const EFFECT_DROP = { 18: { atk: -1 }, 19: { def: -1 }, 20: { spe: -1 }, 21: { spa: -1 }, 22: { spd: -1 }, 58: { atk: -2 }, 59: { def: -2 },
    60: { spe: -2 }, 61: { spa: -2 }, 62: { spd: -2 }, 23: { acc: -1 }, 24: { eva: -1 }, 63: { acc: -2 }, 64: { eva: -2 } };
  const HIT_DROP = { 68: 'atk', 69: 'def', 70: 'spe', 71: 'spa', 72: 'spd' };
  const HIT_SELF_UP = { 96: { spe: 1 }, 110: { spa: 1 }, 138: { def: 1 }, 139: { atk: 1 }, 140: { atk: 1, def: 1, spa: 1, spd: 1, spe: 1 }, 129: { spe: 1 } };
  const RECHARGE = 80, CHARGE = 145, SOLAR = 151, SEMI_INV = 155, PIVOT = 127, TELEPORT = 153, FAKE_OUT = 158, SUCKER = 237;
  // moves that lock the user in, trap the target or lock a move out (the ROM's effect numbers, as the engine runs them):
  // Thrash/Petal Dance/Outrage, Rollout/Ice Ball, Uproar, Bide; Bind/Wrap/Fire Spin...; Mean Look/Block/Spider Web/Jaw Lock...;
  // Disable, Torment; the charge-turn moves Sky Attack/Freeze Shock/Ice Burn and Razor Wind; Focus Energy
  const SELF_KO = new Set(['Self-Destruct', 'Explosion', 'Misty Explosion', 'Final Gambit']);   // (v92) the user faints
  const RAMPAGE = 27, ROLLOUT = 117, UPROAR = 159, BIDE = 26, BIND = 42, MEAN_LOOK = 106, DISABLE = 86, TORMENT = 165, SKY_ATTACK = 75, RAZOR_WIND = 39, FOCUS_ENERGY = 47;
  const LOCK_WORDS = { rampage: 'is rampaging', rollout: 'keeps rolling', uproar: 'is in an uproar', bide: 'is storing energy' };
  const COND_NOW = new Set(['Upper Hand', 'Focus Punch', 'First Impression']);   // (Dec 13) see conditionalOption
  const BIG_DROP = new Set(['Leaf Storm', 'Overheat', 'Draco Meteor', 'Psycho Boost', 'Fleur Cannon']);   // (Dec 13) -2 to the attacking stat per use
  const LOCKS_IN = mm => mm.eff === RAMPAGE || mm.eff === ROLLOUT || mm.eff === UPROAR || mm.eff === BIDE;
  const HEAL_HALF = 32, HEAL_WEATHER = 132;
  // moves whose effect comes later (the engine's gWishFutureKnock and Perish Song timers): Wish heals that spot at the end
  // of the next turn; Future Sight and Doom Desire hit that spot two turns after the turn they're used; Perish Song knocks
  // out everyone who heard it three turns after the turn it's sung; Healing Wish and Lunar Dance (the Memento effect, like
  // Memento and Final Gambit) faint the user and heal whoever comes into its spot
  const WISH = 179, FUTURE = 148, PERISH = 114, MEMENTO = 168;
  const PROTECT_EFF = 111, HAZARD = 112;
  const RESIST_BERRY = { 'Occa Berry': 'Fire', 'Passho Berry': 'Water', 'Wacan Berry': 'Electric', 'Rindo Berry': 'Grass', 'Yache Berry': 'Ice',
    'Chople Berry': 'Fighting', 'Kebia Berry': 'Poison', 'Shuca Berry': 'Ground', 'Coba Berry': 'Flying', 'Payapa Berry': 'Psychic',
    'Tanga Berry': 'Bug', 'Charti Berry': 'Rock', 'Kasib Berry': 'Ghost', 'Haban Berry': 'Dragon', 'Colbur Berry': 'Dark',
    'Babiri Berry': 'Steel', 'Roseli Berry': 'Fairy', 'Chilan Berry': 'Normal' };
  const CURE_BERRY = { 'Chesto Berry': 'slp', 'Cheri Berry': 'par', 'Rawst Berry': 'brn', 'Pecha Berry': 'psn', 'Aspear Berry': 'frz' };
  // the moves that cure frostbite: the game's lists of thawing moves (using one cures the user; being hit by either cures the target)
  const THAW_USER = new Set((E.D.moveLists && E.D.moveLists.unfreezeAttacker) || []);
  const THAW_TARGET = new Set((E.D.moveLists && E.D.moveLists.unfreezeTarget) || []);
  const PINCH_HEAL = new Set(['Figy Berry', 'Wiki Berry', 'Mago Berry', 'Aguav Berry', 'Iapapa Berry']);
  const PINCH_STAT = { 'Liechi Berry': 'atk', 'Ganlon Berry': 'def', 'Salac Berry': 'spe', 'Petaya Berry': 'spa', 'Apicot Berry': 'spd' };
  const NO_INTIMIDATE = new Set(['Clear Body', 'White Smoke', 'Hyper Cutter', 'Full Metal Body', 'Inner Focus', 'Own Tempo', 'Oblivious', 'Scrappy']);
  const NO_SECONDARY = new Set(['Shield Dust']);
  const SLEEP_IMMUNE = new Set(['Insomnia', 'Vital Spirit', 'Sweet Veil', 'Comatose', 'Purifying Salt']);
  const WEATHER_ROCK = { 'Damp Rock': 'Rain', 'Heat Rock': 'Sun', 'Smooth Rock': 'Sand', 'Icy Rock': 'Snow' };
  const TERRAIN_SURGE = { 'Electric Surge': 'Electric', 'Grassy Surge': 'Grassy', 'Psychic Surge': 'Psychic', 'Misty Surge': 'Misty', 'Hadron Engine': 'Electric' };
  const TERRAIN_SEED = { 'Electric Seed': ['Electric', 'def'], 'Grassy Seed': ['Grassy', 'def'], 'Psychic Seed': ['Psychic', 'spd'], 'Misty Seed': ['Misty', 'spd'] };
  const ABSORB = { 'Water Absorb': ['Water', 'heal'], 'Volt Absorb': ['Electric', 'heal'], 'Dry Skin': ['Water', 'heal'], 'Earth Eater': ['Ground', 'heal'],
    'Motor Drive': ['Electric', 'spe'], 'Lightning Rod': ['Electric', 'spa'], 'Storm Drain': ['Water', 'spa'], 'Sap Sipper': ['Grass', 'atk'],
    'Flash Fire': ['Fire', 'none'], 'Well-Baked Body': ['Fire', 'def2'], 'Levitate': ['Ground', 'none'] };
  /** (v136) The game runs the absorbing abilities on status moves too: Thunder Wave into Volt Absorb heals it, Sleep Powder
   *  and Leech Seed raise a Sap Sipper's Attack, Will-O-Wisp sets off Flash Fire (tools/game_rules.py). Levitate isn't one. */
  const absorbsType = (ab, type) => ab !== 'Levitate' && !!ABSORB[ab] && ABSORB[ab][0] === type;
  /** (v136) An ability that stops this status move, unless the user breaks it (Mold Breaker). */
  const abilityStops = (user, target, mm) => !!target && target !== user && !E.breaksMold(user.ability, mm.id)
    && ((mm.sound && target.ability === 'Soundproof') || (POWDER.has(mm.name) && target.ability === 'Overcoat') || absorbsType(target.ability, mm.type));
  const SHEER = new Set((E.D.moveLists && E.D.moveLists.sheerForce) || []);
  /** (v136) Sheer Force counts only for the moves it boosts (the game's SheerForceCheck): those lose their added effects and
   *  cost no Life Orb HP; its other moves (Earthquake, Close Combat) keep both. */
  const sheerOn = (m, id) => m.ability === 'Sheer Force' && SHEER.has(id);
  /** (v136) A stat the foe can't lower: Clear Body and the like, Clear Amulet, and Hyper Cutter's Attack. */
  const NO_FOE_DROPS = new Set(['Clear Body', 'White Smoke', 'Full Metal Body']);
  const dropBlocked = (m, k) => NO_FOE_DROPS.has(m.ability) || (k === 'atk' && m.ability === 'Hyper Cutter') || itemName(m) === 'Clear Amulet';
  /** (v136) Sturdy, unless the attacker or its move ignores abilities. */
  const sturdyHolds = (from, to, id) => to.ability === 'Sturdy' && !E.breaksMold(from.ability, id);
  const anyDrop = (m, foe) => Object.entries(foe).some(([k, v]) => v > 0 || !dropBlocked(m, k));

  const metaCache = new Map();
  const romList = k => new Set((E.D.moveLists && E.D.moveLists[k]) || []);
  const ROM_SOUND = romList('sound'), ROM_RECOIL25 = romList('recoil25'), ROM_RECOIL33 = romList('recoil33'), ROM_RECOIL50 = romList('recoil50');
  // the game's own move lists for the battle flow: half-max-HP recoil (Mind Blown, Steel Beam), moves that get through
  // or lift Protect (Feint, Shadow Force...), never miss in rain (Thunder, Hurricane...), hit a Pokemon in the air, under
  // ground or under water, and moves Gravity stops
  const ROM_HALF_HP = romList('halfHpRecoil'), ROM_LIFT_PROTECT = romList('liftProtect'), ROM_RAIN_HIT = romList('rainAlwaysHit');
  const ROM_IN_AIR = romList('ignoreInAir'), ROM_UNDERGROUND = romList('ignoreUnderground'), ROM_UNDERWATER = romList('ignoreUnderwater');
  const ROM_GRAVITY_BANNED = romList('gravityBanned'), ROM_MINIMIZE = romList('minimizeDouble');
  // Assist can't call these (the engine's gAssistBannedMoves)
  const ASSIST_BANNED = new Set(['Assist', 'Baneful Bunker', 'Beak Blast', 'Belch', 'Bestow', 'Bounce', 'Celebrate', 'Chatter', 'Circle Throw',
    'Copycat', 'Counter', 'Covet', 'Destiny Bond', 'Detect', 'Dig', 'Dive', 'Dragon Tail', 'Endure', 'Feint', 'Fly', 'Focus Punch', 'Follow Me',
    'Helping Hand', 'Hold Hands', "King's Shield", 'Mat Block', 'Me First', 'Metronome', 'Mimic', 'Mirror Coat', 'Mirror Move', 'Nature Power',
    'Phantom Force', 'Protect', 'Rage Powder', 'Roar', 'Shadow Force', 'Shell Trap', 'Sketch', 'Sky Drop', 'Sleep Talk', 'Snatch',
    'Spiky Shield', 'Spotlight', 'Struggle', 'Switcheroo', 'Thief', 'Transform', 'Trick', 'Whirlwind', 'Obstruct', 'Silk Trap', 'Burning Bulwark']);
  // where a charging move takes its user: up in the air, under ground, under water, or out of reach altogether
  const INVULN_KIND = { Fly: 'air', Bounce: 'air', 'Sky Drop': 'air', Dig: 'under', Dive: 'water', 'Phantom Force': 'gone', 'Shadow Force': 'gone' };
  const BERRY = /Berry$/;
  function meta(id) {
    let m = metaCache.get(id);
    if (m) return m;
    const r = E.mv(id);
    const base = r && r.c ? E.gen.moves.get(E.C.toID(r.c)) : null;
    m = {
      id, name: r ? r.f : '?', type: r ? r.t : 'Normal', power: r ? r.p : 0, acc: r ? r.a : 100, cat: r ? r.k : 'X', pri: r ? r.r : 0,
      eff: r ? r.e : 0, ec: r ? r.ec : 0,
      multihit: base && Array.isArray(base.multihit) ? base.multihit : null,
      drain: base && base.drain ? base.drain : (r && r.e === 3 && r.k !== 'X' ? [1, 2] : null),
      // recoil, contact and sound: the game's own move flags and lists (Volt Tackle is 25% recoil here, Chloroblast 50%)
      // (CFRU divides the damage dealt by 4, 3 or 2: ATK49_MOVE_RECOIL's gPercent25/33/50RecoilMoves)
      recoil: ROM_RECOIL25.has(id) ? [1, 4] : ROM_RECOIL33.has(id) ? [1, 3] : ROM_RECOIL50.has(id) ? [1, 2] : (base && base.recoil ? base.recoil : null),
      contact: r && r.fl != null ? !!(r.fl & 1) : base ? !!(base.flags && base.flags.contact) : (r && r.k === 'P'),
      sound: ROM_SOUND.size ? ROM_SOUND.has(id) : base ? !!(base.flags && base.flags.sound) : false,
      highCrit: E.HIGH_CRIT.has(r && r.f), alwaysCrit: E.ALWAYS_CRIT.has(r && r.f),
    };
    metaCache.set(id, m);
    return m;
  }

  // ---------------- random numbers ----------------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  /** "Most likely" dice for the main script: middle roll, no crit, no secondary chance, likely hits connect. */
  /** Dice with no luck: every move hits, no critical hits, chance effects only from 50% up, the middle damage roll.
   *  rollAt picks the damage roll instead (0 is the lowest of 16, 15 the highest): one number for both sides, or
   *  { p, a } for each side's attacks. */
  function expectedDice(rollAt) {
    const d = () => 0.5; d.expected = true; if (rollAt != null) d.rollAt = rollAt; return d;
  }
  /** Which of the damage rolls an attack by this side gets. */
  function rollIndex(rng, side, n) {
    const r = rng.rollAt;
    if (r != null) { const k = typeof r === 'object' ? r[side] : r; if (k != null) return Math.max(0, Math.min(k, n - 1)); }
    return rng.expected ? Math.min(7, n - 1) : Math.floor(rng() * n);
  }

  // ---------------- battle state ----------------
  function makeMon(spec, side, idx) {
    const s = E.sp(spec.s);
    const base = Object.assign({}, spec, { hpPct: 100, boosts: {}, entry: false, firstTurn: false });
    const maxHp = s && s.n === 'Shedinja' ? 1 : E.maxHP(base);
    const st = spec.status || (spec.st ? E.STATUS_CODE[spec.st] : '');
    return {
      side, idx, key: spec.key || (side + idx), spec: base, name: spec.label || (s ? s.n : '?'), types: s ? s.t.slice() : ['Normal'],
      habit: spec.habit || null,   // (v96) what this trainer's Pokémon kept doing in earlier runs (plans count it too now)
      // (v108) startBoosts: a Pokémon that starts the battle boosted (the Pokémon Tower's Marowak: +1 in every stat)
      hp: maxHp, maxHp, status: st, sleep: st === 'slp' ? 2 : 0, toxic: 0, boosts: Object.assign({ atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 }, spec.startBoosts || {}),
      item: spec.it || null, ability: E.canonAbility(spec.ab) || '', fainted: false, lock: null, charging: null, invuln: false, recharge: false, destinyBond: false,
      protect: false, protectStreak: 0, yawn: 0, seeded: false, flinch: false, unburden: false, firstTurn: true, rampage: 0, sub: 0,
      // rampage: forced uses left of a move that locks it in (lockKind says which kind); bound: held by Bind and the like;
      // trappedBy: can't switch out (Mean Look, Jaw Lock...); disabled/disableTurns: Disable; torment: Torment
      lockKind: null, rollHits: 0, curled: false, choiceMove: null, bound: null, trappedBy: null, disabled: null, disableTurns: 0, torment: false,
      furyHits: 0, truantLoaf: false, bide: null, focus: false,
      usedPhoenix: false, disguise: spec.ab === 'Disguise', moves: (spec.mv || []).filter(id => E.mv(id)), hitThisTurn: false,
    };
  }
  /** One side of the field. slots: the team index in each battle slot (one in singles, two in doubles); .active is slot 0. */
  function makeSide(team, size, lead, extra) {
    const slots = [];
    for (const i of lead == null ? [] : [].concat(lead)) if (i != null && i >= 0 && i < team.length && !slots.includes(i) && slots.length < size) slots.push(i);
    for (let i = 0; i < team.length && slots.length < size; i++) if (!slots.includes(i)) slots.push(i);
    const side = Object.assign({ team, slots, hazards: { sr: 0, spikes: 0, tspikes: 0, web: 0 }, screens: { reflect: 0, light: 0, veil: 0 }, tailwind: 0, safeguard: 0 }, extra || {});
    Object.defineProperty(side, 'active', { get() { return this.slots[0]; }, set(v) { this.slots[0] = v; if (this.team[v]) this.team[v].slot = 0; }, enumerable: true });
    slots.forEach((i, k) => { team[i].slot = k; });
    return side;
  }
  function newBattle(playerSpecs, bossSpecs, opts) {
    const o = opts || {};
    const size = o.doubles ? 2 : 1;
    // the map's weather (rain on Route 25, sun on Cinnabar Island...): the battle starts with it, and it stays until a
    // weather ability or move replaces it (CFRU's ABILITYEFFECT_SWITCH_IN_WEATHER sets it permanent); when that one
    // ends, the sky stays clear
    const fieldWx = o.weather !== undefined ? o.weather : ((bossSpecs.find(s => s && s.fieldWx) || {}).fieldWx || null);
    return {
      size,
      p: makeSide(playerSpecs.map((s, i) => makeMon(s, 'p', i)), size, o.lead != null ? o.lead : 0),
      a: makeSide(bossSpecs.map((s, i) => makeMon(s, 'a', i)), size, 0),
      weather: fieldWx, weatherTurns: fieldWx ? 999 : 0, fieldWx, terrain: null, terrainTurns: 0, trickRoom: 0, turn: 0, log: [], events: [], over: false, winner: null,
      opts: o,
    };
  }
  /** A deep copy of a battle for look-ahead (functions and the log are not copied). */
  /** (v86) The field the battle text shows, for the live battle: entry hazards on each side and who is being salt cured
   *  now. The game's own read gives neither, so the Coach thought Stealth Rock was never up (Giovanni's Hippowdon was
   *  expected to lay it again and again in a run, and switches were never charged for the rocks). lines: the battle's
   *  text in order. Your side is "your team" / a name with no "opposing"; theirs says "opposing" (or "foe"). */
  function fieldFromText(lines) {
    const hz = { p: { sr: 0, spikes: 0, tspikes: 0, web: 0 }, a: { sr: 0, spikes: 0, tspikes: 0, web: 0 } };
    const cured = { p: new Set(), a: new Set() };
    const sideOf = l => (/opposing|\bfoe|opponent/i.test(l) ? 'a' : 'p');
    const clear = sd => { hz[sd] = { sr: 0, spikes: 0, tspikes: 0, web: 0 }; };
    const nameIn = (l, re) => { const x = re.exec(l); return x ? x[1].replace(/^(the )?(opposing|foe's|foe) /i, '').trim().toLowerCase() : null; };
    for (const raw of lines || []) {
      const l = String(raw || '').replace(/\s+/g, ' ');
      let n;
      if (/pointed stones float/i.test(l)) hz[sideOf(l)].sr = 1;
      else if (/pointed stones dug into/i.test(l)) hz[sideOf(l)].sr = 1;
      else if (/poison spikes were scattered/i.test(l)) { const h = hz[sideOf(l)]; h.tspikes = Math.min(2, h.tspikes + 1); }
      else if (/spikes were scattered/i.test(l)) { const h = hz[sideOf(l)]; h.spikes = Math.min(3, h.spikes + 1); }
      else if (/hurt by (the )?spikes/i.test(l)) { const h = hz[sideOf(l)]; h.spikes = Math.max(1, h.spikes); }
      else if (/sticky web (has been|was) laid/i.test(l)) hz[sideOf(l)].web = 1;
      else if (/pointed stones disappeared/i.test(l)) hz[sideOf(l)].sr = 0;
      else if (/poison spikes disappeared/i.test(l)) hz[sideOf(l)].tspikes = 0;
      else if (/spikes disappeared/i.test(l)) hz[sideOf(l)].spikes = 0;
      else if (/sticky web.*disappeared/i.test(l)) hz[sideOf(l)].web = 0;
      else if (/blew away/i.test(l)) {   // Rapid Spin or Mortal Spin clears the user's own side; Defog lists each side
        const sd = /blew away .*(around|from) (your|the opposing)/i.test(l) ? (/the opposing/i.test(l.split(/blew away/i)[1]) ? 'a' : 'p') : sideOf(l.split(/blew away/i)[0]);
        clear(sd);
      } else if (/tidying up complete/i.test(l)) { clear('p'); clear('a'); }
      else if (/swapped the battle effects/i.test(l)) { const t = hz.p; hz.p = hz.a; hz.a = t; }
      if ((n = nameIn(l, /^(.+?) is (?:being salt cured|hurt by salt cure)/i))) cured[sideOf(l)].add(n);
      else if ((n = nameIn(l, /^(.+?) fainted!?$/i)) || (n = nameIn(l, /^(.+?), .*come back!?$/i)) || (n = nameIn(l, /withdrew (.+?)!?$/i))) {
        cured[sideOf(l)].delete(n);
        if (/withdrew/i.test(l)) cured.a.delete(n);
      }
    }
    return { hazards: hz, saltCured: cured };
  }
  /** (v86) What a foe has been doing in this battle when the model guessed wrong: of its last four guesses, the first
   *  miss toward a move adds 1 to it and a second makes it 6 (8 at most). (v140) One miss added 3, which made most foes
   *  a sure bet to do it again: on 301 logged turns after one surprise the call was right 48% of the time, 57% with 1,
   *  and after two or more what it did before is as good as anything tried. Two more uses of the move after the one
   *  surprise make it 6 too, even when called right: that's three in four turns. checks: the battle's {mon, predicted, actual, ok}; moves: its move ids.
   *  The AI adds this to the move's score, so a habit the model can't see wins the close calls. null when none. */
  function habitFrom(checks, name, moves) {
    const byName = new Map();
    for (const id of moves || []) { const mm = meta(id); if (mm) { byName.set(mm.name, id); if (mm.full) byName.set(mm.full, id); } }
    const mine = (checks || []).filter(c => c && E.sameMon(c.mon, name)).slice(-4), out = {}, again = {};
    for (const c of mine) {
      const id = byName.get(c.actual);
      if (id == null) continue;
      if (!c.ok) out[id] = !out[id] ? 1 : out[id] === 1 ? 6 : 8;
      else if (out[id] === 1 && (again[id] = (again[id] || 0) + 1) === 2) out[id] = 6;
    }
    return Object.keys(out).length ? out : null;
  }
  /** (v87) Trick Room, Tailwind and screens, with the turns they have left, from the battle's text turn by turn (the
   *  game's read gives screens as on or off and has no Trick Room or Tailwind). turns: [[line, ...], ...], oldest first,
   *  the turn being played last. A move counts from "X used Trick Room!" unless the next line says it failed.
   *  Returns { trickRoom, tailwind: {p, a}, reflect: {p, a}, light: {p, a}, veil: {p, a} }: turns left at the next turn.
   *  (v117) And wish: {p, a}, a Wish not yet come true ({name, left}; left 1 = it comes true at the end of the next turn),
   *  or null. The game's read doesn't have it, and without it the boss AI's "one Wish at a time" never applied live.
   *  (v162) And future: {p, a}, the Future Sights and Doom Desires on their way to that side ({name, move, left}; left 1 =
   *  it hits at the end of the next turn). Without them the Coach picked the move again while one was coming, which fails. */
  function fieldTimers(turns) {
    const out = { trickRoom: 0, tailwind: { p: 0, a: 0 }, reflect: { p: 0, a: 0 }, light: { p: 0, a: 0 }, veil: { p: 0, a: 0 }, wish: { p: null, a: null }, sea: { p: 0, a: 0 }, swamp: { p: 0, a: 0 }, rainbow: { p: 0, a: 0 }, future: { p: [], a: [] } };
    const LEN = { 'Trick Room': 5, 'Tailwind': 4, 'Reflect': 5, 'Light Screen': 5, 'Aurora Veil': 5 };
    const KEY = { 'Tailwind': 'tailwind', 'Reflect': 'reflect', 'Light Screen': 'light', 'Aurora Veil': 'veil' };
    for (const lines of turns || []) {
      const L = lines || [];
      L.forEach((l, k) => {
        const u = /^(The (?:opposing|wild) )?(.+?) used (.+?)!$/.exec(l); if (!u) return;
        const mv = u[3]; if (!LEN[mv] && mv !== 'Wish') return;
        if (/^But it failed/.test(L[k + 1] || '')) return;
        const side = u[1] ? 'a' : 'p';
        if (mv === 'Wish') { out.wish[side] = { name: u[2], left: 2 }; return; }
        if (mv === 'Trick Room') out.trickRoom = out.trickRoom ? 0 : LEN[mv];
        else out[KEY[mv]][side] = LEN[mv];
      });
      // (v133) two Pledge moves joined: "A sea of fire enveloped your team!", "A swamp enveloped the opposing team!"
      for (const l of L) {
        const f = /(sea of fire|swamp|rainbow).*?(your|the opposing|the foe)/i.exec(l); if (!f) continue;
        const k = { s: /fire/i.test(f[1]) ? 'sea' : 'swamp', r: 'rainbow' }[f[1][0].toLowerCase()];
        out[k][/your/i.test(f[2]) ? 'p' : 'a'] = /disappear|vanish|gone|subsid/i.test(l) ? 0 : 4;
      }
      for (const l of L) {
        const f = /^(The (?:opposing|wild) )?(.+?) (foresaw an attack|chose Doom Desire as its destiny)!?$/.exec(l), at = f && (f[1] ? 'p' : 'a');   // it comes down on the other side
        if (f) out.future[at].push({ name: f[2], move: /^f/.test(f[3]) ? 248 : 353, left: 3 });
        const h = /^(The (?:opposing|wild) )?.+? took the (Future Sight|Doom Desire) attack!?$/.exec(l), sd = h && (h[1] ? 'a' : 'p');
        if (h) { const i = out.future[sd].findIndex(x => x.left === 1); if (i >= 0) out.future[sd].splice(i, 1); }
      }
      // the turn ends: every timer runs down by one
      if (/wore off|returned to normal|petered out|twisted dimensions returned/i.test(L.join('\n'))) {
        for (const l of L) {
          if (/twisted dimensions returned to normal/i.test(l)) out.trickRoom = 0;
          const w = /^(Your|The opposing) team's (Reflect|Light Screen|Aurora Veil|tailwind) (?:wore off|petered out)/i.exec(l);
          if (w) out[KEY[w[2].replace('tailwind', 'Tailwind')]][/^Your/.test(w[1]) ? 'p' : 'a'] = 1;
        }
      }
      // "The opposing Audino's Wish came true!": the heal is done
      for (const l of L) { const w = /^(The (?:opposing|wild) )?.+?(?:’s|'s) [Ww]ish came true!?$/.exec(l); if (w) out.wish[w[1] ? 'a' : 'p'] = null; }
      if (out.trickRoom) out.trickRoom--;
      for (const k of ['tailwind', 'reflect', 'light', 'veil', 'sea', 'swamp', 'rainbow']) for (const sd of ['p', 'a']) if (out[k][sd]) out[k][sd]--;
      for (const sd of ['p', 'a']) { const w = out.wish[sd]; if (w) out.wish[sd] = w.left > 1 ? { name: w.name, left: w.left - 1 } : null; }
      for (const sd of ['p', 'a']) out.future[sd] = out.future[sd].filter(x => x.left > 1).map(x => Object.assign({}, x, { left: x.left - 1 }));
    }
    return out;
  }
  /** (v87) What a foe kept doing in earlier runs where the model guessed wrong: tally is {move name: misses} for this
   *  trainer's Pokémon (kept across runs). Two misses or more count: 2 adds 2, 3 adds 3, 4 or more add 4 (half of what this battle's own misses can add), so it counts
   *  from turn 1 of the next try. A single miss may have been a one-off. null when none. */
  function priorHabit(tally, moves) {
    if (!tally || typeof tally !== 'object') return null;
    const byName = new Map(), out = {};
    for (const id of moves || []) { const mm = meta(id); if (mm) { byName.set(mm.name, id); if (mm.full) byName.set(mm.full, id); } }
    for (const [name, n] of Object.entries(tally)) {
      const id = byName.get(name), c = n | 0;
      if (id != null && c >= 2) out[id] = Math.min(4, c);
    }
    return Object.keys(out).length ? out : null;
  }
  /** (v87) This battle's habit and the earlier runs' habit together: the larger of the two for each move. */
  function mergeHabits(a, b) {
    if (!a) return b || null; if (!b) return a;
    const out = Object.assign({}, a);
    for (const [id, v] of Object.entries(b)) out[id] = Math.max(out[id] || 0, v);
    return out;
  }
  function cloneState(st) {
    const copySide = sd => {
      const team = sd.team.map(m => { const c = { ...m }; c.boosts = { ...m.boosts };
        c.bound = m.bound ? { ...m.bound } : null; c.trappedBy = m.trappedBy ? { ...m.trappedBy } : null; c.bide = m.bide ? { ...m.bide } : null; return c; });
      const extra = {};
      for (const k of Object.keys(sd)) if (!['team', 'slots', 'hazards', 'screens', 'active'].includes(k)) extra[k] = sd[k];
      const side = makeSide(team, sd.slots.length, null, extra);
      // (v133) makeSide numbers the first two of the team 0 and 1: with the second of a team out on the left, a copied
      // double battle had both foes (or both of yours) in slot 1, and moves aimed at the left one hit the right one
      team.forEach((m, i) => { m.slot = sd.team[i].slot; });
      side.slots = sd.slots.slice(); side.hazards = Object.assign({}, sd.hazards); side.screens = Object.assign({}, sd.screens);
      return side;
    };
    const c = Object.assign({}, st, { p: copySide(st.p), a: copySide(st.a), log: [], events: [], opts: Object.assign({}, st.opts, { record: false }) });
    return c;
  }
  const other = side => (side === 'p' ? 'a' : 'p');
  // battle slots: st[side].slots holds the team index in each slot (one in singles, two in doubles); .active is slot 0
  const act = (st, side, slot) => st[side].team[st[side].slots[slot || 0]];
  const actives = (st, side) => st[side].slots.map(i => st[side].team[i]).filter(m => m && !m.fainted);
  const isActive = (st, m) => st[m.side].slots.includes(m.idx) && !m.fainted;
  const alive = (st, side) => st[side].team.filter(m => !m.fainted);
  const bench = (st, side) => st[side].team.filter((m, i) => !m.fainted && !st[side].slots.includes(i));
  /** (Dec 13, v63) Two trainers on one side (Lass Ann and Gentleman Brooks on the S.S. Anne): each Pokemon's spec.tr says
   *  whose it is, and a slot is refilled only from its own trainer's Pokemon. When that trainer has none left, the slot
   *  stays empty. pick() is the policy's own choice, made with the other trainer's Pokemon out of reach. */
  function ownPick(st, side, slot, pick) {
    const sd = st[side], here = sd.team[sd.slots[slot || 0]], own = here && here.spec ? here.spec.tr : undefined;
    if (own == null) return pick();
    const benched = sd.team.filter((x, i) => !x.fainted && !sd.slots.includes(i));
    if (!benched.some(x => x.spec.tr === own)) return null;
    const hide = benched.filter(x => x.spec.tr !== own);
    hide.forEach(x => { x.fainted = true; });
    try { return pick(); } finally { hide.forEach(x => { x.fainted = false; }); }
  }
  function itemName(m) { return m.item ? E.itemName(m.item) : null; }
  /** CanTransferItem: an item the holder can lose (Knock Off, Thief): not a Z-Crystal, not a Mega Stone of a Pokemon that
   *  Mega Evolves with it or is a Mega already, nor the orb, plate, drive, memory or rusted weapon of its own Pokemon. */
  function canLoseItem(m) {
    const it = itemName(m);
    if (!it || / Z$/.test(it)) return false;
    const sp = (E.sp(m.spec.s) || {}).n || '';
    if (/ite( [XY])?$/.test(it) && (megaTarget(m) || /-Mega/.test(sp))) return false;
    return !((/^(Red|Blue) Orb$/.test(it) && /^(Groudon|Kyogre)/.test(sp)) || (it === 'Griseous Orb' && /^Giratina/.test(sp))
      || (/ Plate$/.test(it) && /^Arceus/.test(sp)) || (/ Memory$/.test(it) && /^Silvally/.test(sp)) || (/ Drive$/.test(it) && /^Genesect/.test(sp))
      || (it === 'Rusted Sword' && /^Zacian/.test(sp)) || (it === 'Rusted Shield' && /^Zamazenta/.test(sp)));
  }
  /** The weather as it acts right now: none while a Cloud Nine or Air Lock Pokemon is out (it stays on the field). */
  function wx(st) {
    if (!st.weather) return null;
    for (const s2 of ['p', 'a']) for (const i of st[s2].slots) { const x = st[s2].team[i]; if (x && !x.fainted && (x.ability === 'Cloud Nine' || x.ability === 'Air Lock')) return null; }
    return st.weather;
  }
  function hasType(m, t) { return m.types.includes(t); }
  function grounded(m) {
    if (m.grounded || m.gravityGrounded || m.ingrain || itemName(m) === 'Iron Ball') return true;
    if (m.magnetRise) return false;
    return !hasType(m, 'Flying') && m.ability !== 'Levitate' && itemName(m) !== 'Air Balloon';
  }
  /** A recorded event: its text and kind, who it's about, and the field right after it (what replays draw). */
  function log(st, text, kind, who) {
    if (st.opts.record) st.log.push({ turn: st.turn, text, kind: kind || '', who: who ? { side: who.side, i: who.idx } : null, snap: snapshot(st) });
  }
  /** Who is out on each side and how they stand: species, name, level, HP, status; plus who is still able to fight. */
  function snapshot(st) {
    const side = sd => (st[sd].slots || []).map((i, k) => {
      const m = st[sd].team[i];
      return m ? { i, k, s: m.spec.s, n: m.name, lv: m.spec.lv, hp: m.hp, mhp: m.maxHp, st: m.status || '', f: m.fainted ? 1 : 0, mv: (m.moves || []).slice() } : null;
    }).filter(Boolean);
    return { p: side('p'), a: side('a'), pl: st.p.team.map(m => (m.fainted ? 0 : 1)), al: st.a.team.map(m => (m.fainted ? 0 : 1)) };
  }

  /** The engine spec of a battler right now (boosts, status, HP, item). */
  function specNow(m) {
    const b = m.boosts, out = { ...m.spec };
    out.it = m.item; out.boosts = { atk: b.atk, def: b.def, spa: b.spa, spd: b.spd, spe: b.spe };
    out.status = m.status; out.toxic = m.status === 'tox' ? m.toxic || 0 : 0; out.hpPct = 100 * m.hp / m.maxHp; out.entry = false; out.firstTurn = m.firstTurn && m.ability === 'Bull Rush';
    // sleep: the turns it still sleeps through; Yawn: 1 = it falls asleep at the end of this turn (matchups count both)
    if (m.status === 'slp') out.sleepLeft = m.sleep || 0;
    if (m.yawn && !m.status) out.yawn = m.yawn;
    // what the battle changed: its ability, types (Soak, Burn Up...), grounded (Smack Down, Ingrain, Gravity), Magnet Rise, Charge
    out.ab = m.ability || null;
    if (m.typesChanged) out.types = m.types.slice();
    if (m.ability === 'Supreme Overlord') out.faintedAllies = m.faintedAllies || 0;
    if (m.grounded || m.gravityGrounded || m.ingrain) out.grounded = true;
    if (m.magnetRise) out.floating = true;
    if (m.charged) out.charged = true;
    if (m.flashFire && m.ability === 'Flash Fire') out.flashFire = true;   // (v136) its Fire moves hit 1.5x as hard
    return out;
  }
  function fieldOpts(st, defSide) {
    const sc = st[defSide].screens;
    return { weather: wx(st), terrain: st.terrain, defSide: (sc.reflect || sc.light || sc.veil) ? { isReflect: !!sc.reflect, isLightScreen: !!sc.light, isAuroraVeil: !!sc.veil } : null };
  }
  /** (v161) What a double battle adds to a hit's damage: a move that lands on two or more does 75%, screens stop a third
   *  while both are out, and the abilities next to each (Plus and Minus, Battery, Power Spot, Steely Spirit, Friend Guard).
   *  Nothing in a single battle. spread: as the move was aimed, else by the move and who's out. */
  function pairOpts(st, from, to, id, spread) {
    if (!(st.size > 1) || !from || !to) return null;
    const am = mateOf(st, from), same = to.side === from.side, dm = same ? from : mateOf(st, to);
    if (spread == null) { const tg = (E.mv(id) || {}).tg || 0; spread = tg === 8 ? !!dm && !same : tg === 32 ? outNow(st, 'p') + outNow(st, 'a') > 2 : false; }
    const k = (dm ? '2' : '1') + (am && MATE_AB.has(am.ability) ? am.ability : '') + '/' + (dm && dm.ability === 'Friend Guard' ? 'Friend Guard' : '') + (same && to.ability === 'Telepathy' ? '=' : '') + (spread ? 'S' : '');
    let r = PAIRS.get(k);   // there are only a few of these, so each is made once
    if (!r) PAIRS.set(k, r = { spread, dbl: { k: '#' + PAIRS.size, pair: !!dm, attMate: am && MATE_AB.has(am.ability) ? am.ability : '', defMate: dm && dm.ability === 'Friend Guard' ? 'Friend Guard' : '', own: same && to.ability === 'Telepathy' } });
    return r;
  }
  const PAIRS = new Map(), MATE_AB = new Set(['Plus', 'Minus', 'Battery', 'Power Spot', 'Steely Spirit']);
  /** The other one out on its side, if any; how many a side has out. */
  function mateOf(st, m) { const sd = st[m.side]; for (const i of sd.slots) { const x = sd.team[i]; if (x && x !== m && !x.fainted) return x; } return null; }
  function outNow(st, side) { const sd = st[side]; let n = 0; for (const i of sd.slots) if (sd.team[i] && !sd.team[i].fainted) n++; return n; }
  function speed(st, m) {
    let s = m.speRaw || E.rawStats(m.spec).spe;   // speRaw: what a live battle showed (who moved first)
    s = Math.floor(s * STAGE(m.boosts.spe));
    const it = itemName(m);
    if (it === 'Choice Scarf') s = Math.floor(s * 1.5);
    if (it === 'Iron Ball') s = Math.floor(s / 2);
    const a = m.ability, w = wx(st) || '';
    if ((a === 'Swift Swim' && /Rain/.test(w)) || (a === 'Chlorophyll' && /Sun/.test(w)) || (a === 'Sand Rush' && w === 'Sand') ||
        (a === 'Slush Rush' && /Snow|Hail/.test(w)) || (a === 'Surge Surfer' && st.terrain === 'Electric') || (a === 'Unburden' && m.unburden)) s *= 2;
    if (a === 'Bull Rush' && m.firstTurn) s = Math.floor(s * 1.5);
    if ((a === 'Protosynthesis' || a === 'Quark Drive') && E.qpStat(specNow(m), st.weather, st.terrain) === 'spe') s = Math.floor(s * 1.5);
    if (a === 'Quick Feet' && m.status) s = Math.floor(s * 1.5);
    else if (m.status === 'par') s = Math.floor(s / 2);
    if (st[m.side].tailwind) s *= 2;
    if (st[m.side].swamp) s = Math.floor(s / 4);
    return s;
  }
  function priorityOf(st, m, moveId) {
    const mm = meta(moveId);
    let p = mm.pri;
    if (m.ability === 'Prankster' && mm.cat === 'X') p += 1;
    if (m.ability === 'Gale Wings' && mm.type === 'Flying' && m.hp === m.maxHp) p += 1;
    if (m.ability === 'Triage' && (mm.drain || mm.eff === HEAL_HALF || mm.eff === HEAL_WEATHER)) p += 3;
    if (m.ability === 'Blazing Soul' && mm.type === 'Fire' && m.hp === m.maxHp) p += 1;
    if (mm.name === 'Grassy Glide' && st.terrain === 'Grassy') p += 1;
    return p;
  }

  // ---------------- entering the field ----------------
  function applyBoosts(st, m, boosts, source) {
    let changed = false;
    const landed = {};
    for (let [k, v] of Object.entries(boosts)) {
      if (!v || !(k in m.boosts)) continue;
      if (m.ability === 'Contrary') v = -v;          // stat changes go the other way
      else if (m.ability === 'Simple') v *= 2;       // and doubled
      if (v < 0 && source === 'foe' && (dropBlocked(m, k) || st[m.side].mist)) continue;
      const before = m.boosts[k];
      m.boosts[k] = Math.max(-6, Math.min(6, before + v));
      if (m.boosts[k] !== before) { changed = true; landed[k] = m.boosts[k] - before; }
      if (v < 0 && source === 'foe' && m.boosts[k] !== before) {
        if (m.ability === 'Defiant') m.boosts.atk = Math.min(6, m.boosts.atk + 2);
        if (m.ability === 'Competitive') m.boosts.spa = Math.min(6, m.boosts.spa + 2);
      }
    }
    if (changed && st.opts.record) log(st, `${m.name}: ${Object.entries(landed).map(([k, v]) => `${k.toUpperCase()} ${v > 0 ? '+' : ''}${v}`).join(', ')}`, 'boost', m);
    return changed;
  }
  const PRIMAL_WEATHER = { 'Primordial Sea': 'Heavy Rain', 'Desolate Land': 'Harsh Sunshine', 'Delta Stream': 'Strong Winds' };
  function setPrimal(st, w, m) {
    if (st.weather === w) return;
    st.weather = w; st.weatherTurns = 999; st.primal = { side: m.side, key: m.key, ability: m.ability };
    log(st, `${w === 'Heavy Rain' ? 'A heavy rain began to fall' : w === 'Harsh Sunshine' ? 'The sunlight turned extremely harsh' : 'Mysterious strong winds are protecting Flying-type Pokémon'} (${m.name})`);
  }
  /** A primal weather ends when no Pokemon with its ability is left on the field. */
  function primalCheck(st) {
    if (!st.primal) return;
    const a = st.primal.ability;
    if (['p', 'a'].some(s2 => actives(st, s2).some(x => x.ability === a))) return;
    st.primal = null; st.weather = null; st.weatherTurns = 0; log(st, 'The extreme weather faded');
  }
  function setWeather(st, w, m) {
    if (st.weather === w) return;
    if (st.primal && /Heavy Rain|Harsh Sunshine|Strong Winds/.test(st.weather || '')) { log(st, `The extreme weather keeps ${w} away`); return; }
    st.weather = w; st.weatherTurns = (WEATHER_ROCK[itemName(m)] === w) ? 8 : 5;
    log(st, `${w === 'Sun' ? 'The sun is harsh' : w === 'Rain' ? 'It is raining' : w === 'Sand' ? 'A sandstorm rages' : 'It is snowing'} (${m.name})`);
  }
  function setTerrain(st, t, m) {
    st.terrain = t; st.terrainTurns = itemName(m) === 'Terrain Extender' ? 8 : 5;
    for (const side of ['p', 'a']) { const x = act(st, side); if (x && !x.fainted) seedCheck(st, x); }
  }
  function seedCheck(st, m) {
    const seed = TERRAIN_SEED[itemName(m)];
    if (seed && st.terrain === seed[0]) { applyBoosts(st, m, { [seed[1]]: 1 }); consume(m); }
  }
  function consume(m) {
    if (m.item) { m.lastItem = m.item; if (BERRY.test(itemName(m) || '')) m.ateBerry = true; }
    m.item = null; if (m.ability === 'Unburden') m.unburden = true;
  }
  /** m eats a berry right now (Bug Bite and Pluck eat the target's; the eater gets its effect whatever its HP). */
  function eatBerry(st, m, it) {
    if (!it || m.fainted) return;
    m.ateBerry = true;
    log(st, `${m.name} eats the ${it}`);
    if (it === 'Sitrus Berry') heal(st, m, m.maxHp / 4, it);
    else if (it === 'Oran Berry') heal(st, m, 10, it);
    else if (PINCH_HEAL.has(it)) heal(st, m, m.maxHp / 3, it);
    else if (PINCH_STAT[it]) applyBoosts(st, m, { [PINCH_STAT[it]]: 1 });
    else if (it === 'Lum Berry') { m.status = ''; m.sleep = 0; m.confused = 0; }
    else if (CURE_BERRY[it] && (m.status === CURE_BERRY[it] || (CURE_BERRY[it] === 'psn' && m.status === 'tox'))) { m.status = ''; m.sleep = 0; }
    else if (it === 'Persim Berry') m.confused = 0;
  }
  /** The poison Toxic Spikes give m as it comes in ('' for none): bad poison from two layers; not through Heavy-Duty
   *  Boots, Safeguard, Misty Terrain, Immunity or Pastel Veil, nor to Steel types (a grounded Poison type soaks them up). */
  function toxicSpikesStatus(st, side, m, layers) {
    const n = layers != null ? layers : st[side].hazards.tspikes;
    if (!n || !grounded(m) || hasType(m, 'Poison') || itemName(m) === 'Heavy-Duty Boots' || st[side].safeguard) return '';
    const ps = n >= 2 ? 'tox' : 'psn';
    return canStatus(st, m, ps, '', null) ? ps : '';
  }
  /** What its side's hazards do to m as it comes in, as onEntry plays them: HP lost to Stealth Rock and Spikes, the poison
   *  from Toxic Spikes, and whether it soaks the Toxic Spikes up. */
  function entryHazards(st, side, m) {
    const hz = st[side].hazards;
    let dmg = 0;
    if (itemName(m) !== 'Heavy-Duty Boots' && m.ability !== 'Magic Guard') {
      if (hz.sr) { const eff = E.typeEff('Rock', m.types); if (eff > 0) dmg += Math.max(1, Math.floor(m.maxHp * 0.125 * eff)); }
      if (hz.spikes && grounded(m)) dmg += Math.max(1, Math.floor(m.maxHp * [0, 1 / 8, 1 / 6, 1 / 4][hz.spikes]));
    }
    return { dmg, status: m.status ? '' : toxicSpikesStatus(st, side, m), absorbs: !!(hz.tspikes && grounded(m) && hasType(m, 'Poison')) };
  }
  function onEntry(st, side, rng, slot) {
    const m = act(st, side, slot || 0);
    m.firstTurn = true; m.enteredTurn = st.turn; m.lock = null; m.charging = null; m.invuln = false; m.rampage = 0; m.protectStreak = 0; m.toxic = m.status === 'tox' ? 0 : m.toxic;
    clearVolatile(m);
    m.gravityGrounded = !!st.gravity;
    const pass = st.passOn && st.passOn.side === side ? st.passOn : null;
    if (pass) {
      st.passOn = null;
      if (pass.baton) { Object.assign(m, pass.baton, { boosts: Object.assign({}, pass.baton.boosts) }); log(st, `${m.name} takes over what was passed to it`); }
      if (pass.sub) { m.sub = pass.sub; log(st, `${m.name} keeps the substitute`); }
    }
    const hw = (st[side].healWish || {})[slot || 0];
    if (hw && (m.hp < m.maxHp || m.status)) {
      const rest = Object.assign({}, st[side].healWish); delete rest[slot || 0]; st[side].healWish = rest;
      m.hp = m.maxHp; m.status = ''; m.sleep = 0; m.toxic = 0;
      log(st, `The ${hw === 'Lunar Dance' ? 'mystical moonlight' : 'healing wish'} came true for ${m.name}`, 'heal', m);
    }
    const hz = st[side].hazards;
    if (itemName(m) !== 'Heavy-Duty Boots' && m.ability !== 'Magic Guard') {
      if (hz.sr) { const eff = E.typeEff('Rock', m.types); if (eff > 0) hurt(st, m, Math.max(1, Math.floor(m.maxHp * 0.125 * eff)), 'Stealth Rock'); }
      if (hz.spikes && grounded(m)) hurt(st, m, Math.max(1, Math.floor(m.maxHp * [0, 1 / 8, 1 / 6, 1 / 4][hz.spikes])), 'Spikes');
    }
    if (m.fainted) return;
    if (hz.tspikes && grounded(m)) {
      if (hasType(m, 'Poison')) { hz.tspikes = 0; log(st, `${m.name} absorbs the Toxic Spikes`); }
      else { const ps = toxicSpikesStatus(st, side, m); if (ps) inflict(st, m, ps, rng, 'Toxic Spikes'); }
    }
    if (hz.web && grounded(m) && itemName(m) !== 'Heavy-Duty Boots') applyBoosts(st, m, { spe: -1 }, 'foe');
    abilityOnEntry(st, side, m);
  }
  // abilities Trace can't copy and Neutralizing Gas can't switch off
  const NO_TRACE = new Set(['Trace', 'Multitype', 'Illusion', 'Zen Mode', 'Imposter', 'Stance Change', 'Power Construct', 'Schooling', 'Comatose',
    'Shields Down', 'Disguise', 'RKS System', 'Battle Bond', 'Flower Gift', 'Forecast', 'Ice Face', 'Gulp Missile', 'Receiver', 'Power of Alchemy',
    'Neutralizing Gas', 'Hunger Switch', 'As One', 'Zero to Hero', 'Commander', 'Protosynthesis', 'Quark Drive']);
  const NO_GAS = new Set(['Multitype', 'Zen Mode', 'Stance Change', 'Schooling', 'Comatose', 'Shields Down', 'Disguise', 'RKS System', 'Battle Bond',
    'Power Construct', 'Ice Face', 'Gulp Missile', 'Neutralizing Gas', 'As One', 'Zero to Hero']);
  const gasOut = st => ['p', 'a'].some(s2 => actives(st, s2).some(x => x.ability === 'Neutralizing Gas'));
  function gasSuppress(m) { if (m.ability && !NO_GAS.has(m.ability) && m.gasOrig == null) { m.gasOrig = m.ability; m.ability = ''; } }
  /** Neutralizing Gas left the field: everyone's ability comes back. */
  function gasCheck(st) {
    if (gasOut(st)) return;
    for (const s2 of ['p', 'a']) for (const x of st[s2].team) if (x.gasOrig != null) { x.ability = x.gasOrig; x.gasOrig = null; }
  }
  function entryFormTarget(m) {
    const list = (D.mega || {})[m.spec.s];
    if (!list || !m.item) return null;
    const hit = list.find(([stone, to, need]) => !stone && need && need === m.item && !/ium Z$/.test(E.itemName(need) || ''));
    return hit ? hit[1] : null;
  }
  /** (v161) The ability of a new form: the one in the same slot as the Pokemon's own (a Super Luck Absol's Mega has
   *  Sharpness, not Magic Bounce; a Flash Fire Houndoom's has Solar Power), else the form's first. Checked in the game. */
  function formAbility(m, to) {
    const s = E.sp(to), was = E.sp(m.spec.s), list = (s && s.a) || [], own = m.spec.ab || m.ability;
    const k = was && was.a ? was.a.indexOf(own) : -1;
    return (k >= 0 && list[k]) || list.find(Boolean) || m.ability;
  }
  /** The form a Pokemon battles in because of what it holds or knows: Mega, Primal, Origin, Eternamax, Ultra Burst. */
  function heldForm(m) { return entryFormTarget(m) || megaTarget(m); }
  function entryForm(st, m) {
    const to = entryFormTarget(m);
    if (!to) return;
    const hit = [0, to];
    const s2 = E.sp(hit[1]);
    if (!s2) return;
    let ab = formAbility(m, hit[1]);
    if (m.side === 'p') ab = E.hardcoreAbility(ab, hit[1]);
    m.spec = Object.assign({}, m.spec, { s: hit[1], ab }); m.types = s2.t.slice(); m.ability = ab;
    log(st, `${m.name} changes form: ${s2.n}`, 'mega', m);
    m.name = s2.n;
  }
  function abilityOnEntry(st, side, m) {
    if (!m.formChecked) { m.formChecked = true; entryForm(st, m); }
    const foes = actives(st, other(side));
    const foe = foes.find(f => f.slot === m.slot) || foes[0];
    if (gasOut(st) && m.ability !== 'Neutralizing Gas') gasSuppress(m);
    if (m.ability === 'Neutralizing Gas') {
      for (const s2 of ['p', 'a']) for (const x of actives(st, s2)) if (x !== m) gasSuppress(x);
      log(st, 'Neutralizing gas filled the area');
    }
    if (m.ability === 'Trace' && foe && !foe.fainted && foe.ability && !NO_TRACE.has(foe.ability)) {
      if (m.abilityOrig == null) m.abilityOrig = 'Trace';
      m.ability = foe.ability; log(st, `${m.name} traced ${foe.name}'s ${foe.ability}`);
    }
    const a = m.ability;
    if (a === 'Intimidate') for (const f of foes) {
      if (f.sub) continue;   // (v136) a Substitute keeps it off (the game's script)
      else if (NO_INTIMIDATE.has(f.ability)) { if (f.ability === 'Rattled') applyBoosts(st, f, { spe: 1 }); }
      else { applyBoosts(st, f, { atk: -1 }, 'foe'); log(st, `${m.name}'s Intimidate lowers ${f.name}'s Attack`); }
    }
    if (PRIMAL_WEATHER[a]) setPrimal(st, PRIMAL_WEATHER[a], m);
    else if (E.WEATHER_SETTERS[a]) setWeather(st, E.WEATHER_SETTERS[a], m);
    if (TERRAIN_SURGE[a]) setTerrain(st, TERRAIN_SURGE[a], m);
    if (a === 'Download' && foe && !foe.fainted) {
      const fs = E.rawStats(foe.spec);
      applyBoosts(st, m, fs.def * STAGE(foe.boosts.def) < fs.spd * STAGE(foe.boosts.spd) ? { atk: 1 } : { spa: 1 });
    }
    if (a === 'Imposter' && foe && !foe.fainted && !foe.sub && !foe.orig && !m.orig) transform(st, m, foe);
    if (a === 'Valiant Shield') applyBoosts(st, m, { def: 1 });
    if (a === 'Intrepid Sword') applyBoosts(st, m, { atk: 1 });      // "Raises Attack on entry"
    if (a === 'Dauntless Shield') applyBoosts(st, m, { def: 1 });
    seedCheck(st, m);
  }
  function switchIn(st, side, idx, rng, why, slot) {
    slot = slot || 0;
    const out = act(st, side, slot);
    if (out && !out.fainted) {
      st[side].lastOut = out.key; st[side].lastOutTurn = st.turn;
      out.boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 };
      out.lock = null; out.charging = null; out.invuln = false; out.seeded = false; out.yawn = 0; out.rampage = 0; out.sub = 0; out.destinyBond = false; out.stockpile = 0;
      out.confused = 0; out.taunt = 0; out.encore = 0; out.encoreMove = null; out.lastMove = null; out.perish = null; out.focus = false;
      clearVolatile(out);
      releaseHolds(st, out);
      if (out.ability === 'Zero to Hero' && !out.hero) {
        const hero = D.species.find(x => x.n === 'Palafin-Hero');
        if (hero) { out.hero = true; out.spec = Object.assign({}, out.spec, { s: hero.i }); out.types = hero.t.slice(); }
      }
      if (out.ability === 'Regenerator') out.hp = Math.min(out.maxHp, out.hp + Math.floor(out.maxHp / 3));
      if (out.ability === 'Natural Cure') out.status = '';
      if (out.status === 'tox') out.toxic = 0;
    }
    st[side].slots[slot] = idx;
    const m = act(st, side, slot);
    m.slot = slot;
    // the engine's AI switching cooldown (gNewBS->ai.switchingCooldown): 2 after a chosen switch, unless the other side
    // switched this turn too (SetSwitchingBankSwitchingCooldownTo2); 1 after replacing a fainted Pokemon (it can't switch
    // again until an end of turn has passed); and whenever the player's Pokemon comes in, the boss's resets to 0
    // a chosen switch: whatever reason the policy gave ('plan', the AI's own words), not a pivot, a forced switch or a
    // replacement
    const chosen = !['pivot', 'forced out', 'replace'].includes(why || 'switch');
    // (v84) switches in a row: a chosen switch the turn after another one adds to the chain, anything else starts over
    if (chosen) { const prevSw = st.switchedTurn && st.switchedTurn[side];
      st.swChain = Object.assign({}, st.swChain, { [side]: prevSw != null && prevSw === st.turn - 1 ? ((st.swChain && st.swChain[side]) || 1) + 1 : 1 }); }
    if (chosen) { st.switchedTurn = Object.assign({}, st.switchedTurn, { [side]: st.turn }); m.swCooldown = (st.switchedTurn[other(side)] === st.turn) ? 0 : 2; }
    else m.swCooldown = why === 'replace' ? 1 : 0;
    if (side === 'p') for (const x of actives(st, 'a')) x.swCooldown = 0;
    // the Pokemon the other side's AI meant to bring in with its next pivot (gNewBS->ai.pivotTo) is dropped once the foe
    // it was picked against has changed
    if (st[other(side)].pivotTo) st[other(side)].pivotTo = null;
    st.events.push({ turn: st.turn, type: 'switch', side, to: m.key, why: why || '', slot });
    log(st, `${side === 'p' ? 'You send out' : 'Boss sends out'} ${m.name}`, 'switch', m);
    gasCheck(st);
    primalCheck(st);
    onEntry(st, side, rng, slot);
    // the engine's isFirstTurn: 2 when it comes in during a turn (a switch, a pivot, a forced switch), counted down at
    // each turn's end, so Fake Out still works the next turn; a replacement at the end of a turn gets its count taken
    // down at once (1), as the battle's leads do: Fake Out works on its first turn, and Speed Boost waits a turn only
    // for one that came in during the turn
    if (!m.fainted) m.firstTurn = why === 'replace' ? 1 : 2;
  }

  /** What leaves with a Pokemon when it switches out or comes in: locks, traps, Disable, Torment, Defense Curl... */
  function clearVolatile(m) {
    m.lockKind = null; m.rollHits = 0; m.curled = false; m.choiceMove = null; m.bound = null; m.trappedBy = null;
    m.disabled = null; m.disableTurns = 0; m.torment = false; m.furyHits = 0; m.truantLoaf = false; m.bide = null; m.focus = false; m.octolock = false;
    m.usedMoves = null; m.saltCure = false; m.ingrain = false; m.aquaRing = false; m.charged = false; m.magnetRise = 0; m.grounded = false;
    m.throatChop = 0; m.healBlock = 0; m.glaiveRush = false; m.laserFocus = false; m.lockOn = null; m.nightmare = false; m.minimized = false;
    m.endure = false; m.invulnKind = null; m.flashFire = false; m.cursed = false;
    if (m.orig) { Object.assign(m, m.orig); m.orig = null; }    // Transform and type changes wear off
    if (m.typesChanged) { m.types = ((E.sp(m.spec.s) || {}).t || m.types).slice(); m.typesChanged = false; }
    if (m.abilityOrig != null) { m.ability = m.abilityOrig; m.abilityOrig = null; }
  }
  /** A Pokemon that's out, brought up to what the game itself has on it (live.js volatileOf): the move it used last
   *  (Torment, Encore and Disable work from it, and so does the boss AI), Encore, Taunt, Disable and Torment, the move its
   *  Choice item (or Gorilla Tactics, Sage Power) holds it to, a Substitute, a rampage (Outrage, Thrash, Petal Dance) and
   *  its uses left, a two-turn move it's in the middle of (up in the air, under ground or water, vanished, or charging),
   *  a recharge after Hyper Beam, a charge for its next Electric move (Charge, Electromorphosis, Wind Power), the boss
   *  AI's switching cooldown, and types the battle changed (Protean, Libero, Soak...). A change of form with types of its
   *  own (a Mega Evolution, Castform) is left to the species: v.s is the battle's species. */
  function fromGame(m, v) {
    if (!m || !v) return m;
    const has = id => !!id && m.moves.includes(id);
    if ('lastMove' in v) m.lastMove = v.lastMove && E.mv(v.lastMove) ? v.lastMove : null;
    if (v.encore && has(v.encoreMove)) { m.encore = v.encore; m.encoreMove = v.encoreMove; }
    if (v.taunt) m.taunt = v.taunt;
    if (v.disableTurns && has(v.disabled)) { m.disabled = v.disabled; m.disableTurns = v.disableTurns; }
    if (v.torment) m.torment = true;
    if (v.sub) m.sub = v.sub;
    if (v.recharge) m.recharge = true;
    if ('charged' in v) m.charged = v.charged || 0;
    if ('focus' in v) m.focus = !!v.focus;   // (v156)
    if ('destinyBond' in v) { m.destinyBond = !!v.destinyBond; m.cursed = !!v.cursed; }   // (v136)
    if (v.flashFire != null) m.flashFire = !!v.flashFire;
    if ('swCooldown' in v) m.swCooldown = v.swCooldown || 0;
    if ('aiPredPrev' in v) m.aiPredPrev = v.aiPredPrev || null;
    const chooser = /^Choice /.test(itemName(m) || '') || m.ability === 'Gorilla Tactics' || m.ability === 'Sage Power';
    if (chooser && has(v.choiceMove)) { m.choiceMove = v.choiceMove; m.lock = v.choiceMove; }
    if (has(v.held)) {
      const mm = meta(v.held);
      if (v.invuln) { m.charging = v.held; m.invuln = true; m.invulnKind = v.invuln; m.chargeTarget = null; }
      // (v83) held by Thrash or Outrage is locked in even when the turn counter reads 0 (its last locked turn): no switch
      else if (mm.eff === RAMPAGE) { m.lockKind = 'rampage'; m.lock = v.held; m.rampage = Math.max(1, v.rampage || 0); }
      else if (mm.eff === ROLLOUT) { m.lockKind = 'rollout'; m.lock = v.held; m.rampage = Math.max(1, m.rampage || 0); m.rollHits = Math.max(1, m.rollHits || 0); }   // (v83) Rollout, Ice Ball
      else if (mm.eff === CHARGE || mm.eff === SOLAR || mm.eff === SKY_ATTACK || mm.eff === RAZOR_WIND || mm.name === 'Geomancy' || mm.name === 'Sky Attack') {
        m.charging = v.held; m.invuln = false; m.invulnKind = null; m.chargeTarget = null;
      }
    }
    const t = v.types || [];
    if (t.length && (v.s == null || v.s === m.spec.s) && t.slice().sort().join('/') !== m.types.slice().sort().join('/')) { m.types = t.slice(); m.typesChanged = true; }
    return m;
  }
  /** (v155) What holds a Pokemon that's out, from the game (live.js volatileOf): a binding move, Mean Look and the like,
   *  Ingrain, Leech Seed. Run once both sides are on the field. by: the battle's own number for who planted the seed.
   *  name: the binding move, when the battle's text named it. The game's count includes a last turn when it lets go without
   *  hurting (b.last). */
  function holdFromGame(st, m, v, name) {
    if (!m || !v || m.fainted) return m;
    const o = other(m.side), foes = actives(st, o).filter(f => !f.fainted), binds = f => f.moves.find(id => meta(id).eff === BIND && meta(id).name !== 'Salt Cure');
    if (v.bound && foes.length) {
      const by = foes.find(binds) || foes[0], id = binds(by);
      m.bound = { side: o, idx: by.idx, name: name || (id ? meta(id).name : 'a binding move'), frac: itemName(by) === 'Binding Band' ? 6 : 8, left: v.bound, last: true };
    }
    if (v.trapped && foes.length) m.trappedBy = { side: o, idx: foes[0].idx };
    if (v.rooted) m.ingrain = true;
    if (v.seededBy != null) { m.seeded = true; m.seededBy = { side: v.seededBy % 2 ? 'a' : 'p', slot: v.seededBy >> 1 }; }
    return m;
  }
  /** A Pokemon leaving the field (switched out or fainted) lets go of whatever it was binding or trapping. */
  function releaseHolds(st, m) {
    for (const f of st[other(m.side)].team) {
      if (f.bound && f.bound.side === m.side && f.bound.idx === m.idx) f.bound = null;
      if (f.trappedBy && f.trappedBy.side === m.side && f.trappedBy.idx === m.idx) { f.trappedBy = null; f.octolock = false; }
    }
  }
  /** The engine's CancelMultiTurnMoves: when a locked-in Pokemon can't move (sleep, paralysis, a flinch, confusion, Truant)
   *  or its Rollout misses, the lock ends (a charging move is lost too), and so does a Fury Cutter streak. */
  function cancelLock(m) {
    if (m.rampage || m.lockKind) { m.rampage = 0; m.lockKind = null; m.lock = m.choiceMove || null; }
    m.rollHits = 0; m.furyHits = 0; m.bide = null;
    if (m.charging) { m.charging = null; m.invuln = false; }
  }
  /** Can this Pokemon switch out right now? Not while locked into a move, charging or recharging; not while bound or
   *  trapped, or kept in by Shadow Tag, Arena Trap or Magnet Pull, unless it's a Ghost type or holds a Shed Shell. */
  function canSwitch(st, m) {
    if (!m || m.fainted) return true;
    if (m.charging || m.recharge || (m.rampage && m.lock)) return false;
    if (hasType(m, 'Ghost') || itemName(m) === 'Shed Shell') return true;
    if (m.bound || m.trappedBy || m.ingrain) return false;
    for (const f of actives(st, other(m.side))) {
      if (f.ability === 'Shadow Tag' && m.ability !== 'Shadow Tag') return false;
      if (f.ability === 'Arena Trap' && grounded(m)) return false;
      if (f.ability === 'Magnet Pull' && hasType(m, 'Steel')) return false;
    }
    return true;
  }
  /** What keeps a Pokemon from choosing freely, for the screen: { kind, move, left, hit } or null. */
  function lockInfo(m) {
    if (!m || m.fainted) return null;
    if (m.charging) return { kind: 'charging', move: m.charging };
    if (m.recharge) return { kind: 'recharge' };
    if (m.rampage && m.lock) return { kind: m.lockKind || 'rampage', move: m.lock, left: m.rampage, hit: m.rollHits || 0 };
    return null;
  }

  // ---------------- damage and effects ----------------
  function hurt(st, m, dmg, cause) {
    if (dmg <= 0 || m.fainted) return 0;
    const d = Math.min(m.hp, dmg);
    m.hp -= d;
    if (cause && st.opts.record) log(st, `${m.name} loses ${Math.round(100 * d / m.maxHp)}% (${cause})`, 'hurt', m);
    if (m.hp <= 0) faint(st, m, cause);
    else berryCheck(st, m);
    return d;
  }
  function heal(st, m, amt, cause) {
    if (m.fainted || amt <= 0 || m.hp >= m.maxHp) return;
    if (m.healBlock && cause !== 'Wish' && cause !== 'Regenerator') { log(st, `${m.name} can't heal (Heal Block)`); return; }
    const before = m.hp;
    m.hp = Math.min(m.maxHp, m.hp + Math.floor(amt));
    if (st.opts.record && m.hp > before) log(st, `${m.name} restores ${Math.round(100 * (m.hp - before) / m.maxHp)}% (${cause})`, 'heal', m);
  }
  function faint(st, m, cause) {
    if (m.ability === 'Phoenix Down' && !m.usedPhoenix) {   // Radical Red: revives to half HP on its first faint
      m.usedPhoenix = true; m.hp = Math.floor(m.maxHp / 2); m.status = '';
      log(st, `${m.name} rises again with Phoenix Down!`, 'heal', m); return;
    }
    m.hp = 0; m.fainted = true; m.status = '';
    releaseHolds(st, m);
    for (const x of st[m.side].team) if (x !== m) x.faintedAllies = (x.faintedAllies || 0) + 1;   // Supreme Overlord
    for (const s2 of ['p', 'a']) for (const x of actives(st, s2)) if (x !== m && x.ability === 'Soul-Heart') applyBoosts(st, x, { spa: 1 });
    if (m.ability === 'Neutralizing Gas') gasCheck(st);
    if (st.primal) primalCheck(st);
    st.events.push({ turn: st.turn, type: 'faint', side: m.side, key: m.key, name: m.name, cause: cause || '' });
    log(st, `${m.name} faints${cause ? ' (' + cause + ')' : ''}`, 'faint', m);
  }
  /** A foe with Unnerve (or As One) keeps berries from being eaten. */
  const unnerved = (st, m) => actives(st, other(m.side)).some(x => x.ability === 'Unnerve' || x.ability === 'As One');
  function berryCheck(st, m) {
    const it = itemName(m);
    if (!it || m.fainted) return;
    if (BERRY.test(it) && unnerved(st, m)) return;
    const r = m.ability === 'Ripen' ? 2 : 1;                                // Ripen: berries work twice as well
    const pinch = m.hp <= m.maxHp / (m.ability === 'Gluttony' ? 2 : 4);    // Gluttony: pinch berries at half HP
    const ate = () => { if (m.ability === 'Cheek Pouch') heal(st, m, m.maxHp / 3, 'Cheek Pouch'); };
    if (it === 'Sitrus Berry' && m.hp <= m.maxHp / 2) { consume(m); heal(st, m, r * m.maxHp / 4, 'Sitrus Berry'); ate(); }
    else if (it === 'Oran Berry' && m.hp <= m.maxHp / 2) { consume(m); heal(st, m, 10 * r, 'Oran Berry'); ate(); }
    else if (it === 'Berry Juice' && m.hp <= m.maxHp / 2) { consume(m); heal(st, m, 20, 'Berry Juice'); }
    else if (PINCH_HEAL.has(it) && pinch) { consume(m); heal(st, m, r * m.maxHp / 3, it); ate(); }
    else if (PINCH_STAT[it] && pinch) { consume(m); applyBoosts(st, m, { [PINCH_STAT[it]]: r }); ate(); }
  }
  function canStatus(st, target, status, moveName, attacker) {
    if (target.fainted || target.status) return false;
    if (st[target.side].safeguard && attacker && attacker.side !== target.side) return false;
    if (target.sub && attacker && attacker.side !== target.side) return false;
    if (st.terrain === 'Misty' && grounded(target)) return false;
    // (v92) Comatose and Purifying Salt block every status, not only sleep (e.g. Will-O-Wisp into Komala 7 times);
    // Shields Down too while its shell is up (over half its HP)
    if (target.ability === 'Comatose' || target.ability === 'Purifying Salt' || (target.ability === 'Shields Down' && target.hp > target.maxHp / 2)) return false;
    // a status move aimed at a Good as Gold foe does nothing, and Magic Bounce sends it back
    if (moveName && attacker && attacker.side !== target.side && ['Good as Gold', 'Magic Bounce'].includes(target.ability)
      && (attacker.moves || []).some(id => { const x = meta(id); return x && x.name === moveName && x.cat === 'X'; })) return false;
    // (v136) an ability that takes in the move's type (Thunder Wave into Volt Absorb, Sleep Powder into Sap Sipper)
    if (moveName && attacker && attacker.side !== target.side && ABSORB[target.ability]) {
      const mv = (attacker.moves || []).map(meta).find(x => x && x.name === moveName && x.cat === 'X');
      if (mv && abilityStops(attacker, target, mv)) return false;
    }
    if (status === 'brn' && (hasType(target, 'Fire') || ['Water Veil', 'Water Bubble', 'Thermal Exchange'].includes(target.ability))) return false;
    if ((status === 'psn' || status === 'tox') && (hasType(target, 'Poison') || hasType(target, 'Steel')) && !(attacker && attacker.ability === 'Corrosion')) return false;
    if ((status === 'psn' || status === 'tox') && ['Immunity', 'Pastel Veil'].includes(target.ability)) return false;
    if (status === 'par' && (hasType(target, 'Electric') || target.ability === 'Limber')) return false;
    if (status === 'par' && moveName === 'Thunder Wave' && hasType(target, 'Ground')) return false;
    if (status === 'frz' && (hasType(target, 'Ice') || target.ability === 'Magma Armor' || /Sun/.test(st.weather || ''))) return false;
    if (status === 'slp' && (SLEEP_IMMUNE.has(target.ability) || (st.terrain === 'Electric' && grounded(target)))) return false;
    if (target.ability === 'Leaf Guard' && /Sun/.test(wx(st) || '')) return false;
    if (status === 'slp' && ['p', 'a'].some(sd => actives(st, sd).some(x => x.lockKind === 'uproar'))) return false;
    if (POWDER.has(moveName) && (hasType(target, 'Grass') || target.ability === 'Overcoat' || itemName(target) === 'Safety Goggles')) return false;
    return true;
  }
  function inflict(st, target, status, rng, why, src) {
    target.status = status;
    if (target.ability === 'Synchronize' && src && src !== target && /psn|tox|par|brn/.test(status) && canStatus(st, src, status, '', target)) {
      log(st, `${target.name}'s Synchronize passes it on`); inflict(st, src, status, rng, 'Synchronize');
    }
    if (status === 'slp') target.sleep = rng.expected ? 2 : 1 + Math.floor(rng() * 3);
    if (status === 'tox') target.toxic = 0;
    log(st, `${target.name} ${{ brn: 'is burned', par: 'is paralyzed', psn: 'is poisoned', tox: 'is badly poisoned', slp: 'is asleep', frz: 'got frostbite' }[status]}${why ? ' (' + why + ')' : ''}`, 'status', target);
    const cure = itemName(target);
    if ((cure === 'Lum Berry' || CURE_BERRY[cure] === status || (CURE_BERRY[cure] === 'psn' && status === 'tox')) && !unnerved(st, target)) {
      consume(target); target.status = ''; target.sleep = 0; log(st, `${target.name}'s ${cure} cures it`);
      if (target.ability === 'Cheek Pouch') heal(st, target, target.maxHp / 3, 'Cheek Pouch');
    }
  }
  function roll(rng, p) { if (p >= 1) return true; if (p <= 0) return false; return rng.expected ? p >= 0.5 : rng() < p; }

  /** The chance that a move hits. raw: the number the game's AccuracyCalc gives the AI, uncapped and without the sure
   *  hits (No Guard, Thunder in rain, Blizzard in hail, Toxic from a Poison type); a move that never misses still gives 1. */
  function hitChance(st, user, target, mm, raw) {
    if (mm.acc === 0) return 1;
    let acc = mm.acc;
    const w = wx(st) || '';
    if (!raw && (user.ability === 'No Guard' || target.ability === 'No Guard' || ((mm.name === 'Thunder' || mm.name === 'Hurricane') && /Rain/.test(w))
      || (mm.name === 'Blizzard' && /Snow|Hail/.test(w)) || (mm.name === 'Toxic' && hasType(user, 'Poison'))
      || (user.ability === 'Fatal Precision' && E.typeEff(mm.type, target.types) > 1))) return 1;
    if ((mm.name === 'Thunder' || mm.name === 'Hurricane') && /Sun/.test(w)) acc = 50;
    let p = acc / 100 * ACC_STAGE(user.boosts.acc - target.boosts.eva);
    if (user.ability === 'Compound Eyes') p *= 1.3;
    if (user.ability === 'Illuminate') p *= 1.2;                 // Radical Red: "Raises accuracy by 20%"
    if (user.ability === 'Hustle' && mm.cat === 'P') p *= 0.8;
    if (user.ability === 'Victory Star') p *= 1.1;
    if (itemName(user) === 'Wide Lens') p *= 1.1;
    if (['BrightPowder', 'Bright Powder', 'Lax Incense'].includes(itemName(target))) p *= 0.9;
    if ((target.ability === 'Sand Veil' && w === 'Sand') || (target.ability === 'Snow Cloak' && /Snow|Hail/.test(w))) p *= 0.8;
    return raw ? p : Math.min(1, p);
  }
  function critChance(user, target, mm) {
    if (['Battle Armor', 'Shell Armor'].includes(target.ability)) return 0;
    if (mm.alwaysCrit) return 1;
    let stage = mm.highCrit ? 1 : 0;
    const it = itemName(user);
    if (it === 'Scope Lens' || it === 'Razor Claw') stage++;
    if (user.ability === 'Super Luck') stage++;
    if (user.ability === 'Merciless' && /psn|tox/.test(target.status || '')) return 1;
    const species = (E.sp(user.spec.s) || {}).n || '';
    if (/^(Leek|Stick|Leek Stick)$/.test(it || '') && /Farfetch|Sirfetch/.test(species)) stage += 2;
    if (it === 'Lucky Punch' && /^Chansey/.test(species)) stage += 2;
    if (user.focus) stage += 2;
    return [1 / 24, 1 / 8, 1 / 2, 1][Math.min(3, stage)];
  }
  function pickHits(rng, user, mm) {
    if (!mm.multihit) return 0;
    const [lo, hi] = mm.multihit;
    if (user.ability === 'Skill Link') return hi;
    if (lo === 2 && hi === 5) {
      if (itemName(user) === 'Loaded Dice') return rng.expected ? 4 : (rng() < 0.5 ? 4 : 5);
      if (rng.expected) return 3;
      const r = rng(); return r < 0.35 ? 2 : r < 0.7 ? 3 : r < 0.85 ? 4 : 5;
    }
    return hi;
  }

  /** Run one move. ctx: {first: did the user move before the target this turn, targetAction} */
  /** Who a move hits: the chosen target (or the other foe if it fainted, or a foe that redirects it), both foes, or everyone else. */
  function targetsOf(st, user, moveId, ctx) {
    const mm = meta(moveId);
    const tg = (E.mv(moveId) || {}).tg || 0;
    const foes = actives(st, other(user.side));
    if (tg === 8) return foes;                                                     // both foes: Rock Slide, Heat Wave, Growl
    if (tg === 32) return foes.concat(actives(st, user.side).filter(m => m !== user)); // everyone else: Earthquake, Surf
    if (tg === 16 || tg === 64) return [];                                         // self, own side or the field
    let t = ctx.target && !ctx.target.fainted && isActive(st, ctx.target) && ctx.target !== user ? ctx.target : null;
    if (!t || t.side === user.side) t = foes.find(f => f.slot === (ctx.target ? ctx.target.slot : 0)) || foes[0] || null;
    if (t && st.size > 1 && foes.length > 1) {
      const center = foes.find(f => f.redirect && f !== t && !(f.redirect === 'Rage Powder' && (hasType(user, 'Grass') || user.ability === 'Overcoat' || itemName(user) === 'Safety Goggles')));
      if (center && !['Stalwart', 'Propeller Tail'].includes(user.ability)) t = center;
      else {
        const rod = foes.find(f => f !== t && ((f.ability === 'Lightning Rod' && mm.type === 'Electric') || (f.ability === 'Storm Drain' && mm.type === 'Water')));
        if (rod && !['Stalwart', 'Propeller Tail'].includes(user.ability)) t = rod;
      }
    }
    return t ? [t] : [];
  }
  function useMove(st, side, moveId, rng, ctx) {
    ctx = ctx || {};
    const user = ctx.user || act(st, side, ctx.slot || 0);
    if (!user || user.fainted || !isActive(st, user)) return;
    user.movedThisTurn = true;
    user.destinyBond = false;   // (v136) it lasts until its user moves again, whatever comes of the move (the game's attack canceler)
    const mm0 = meta(moveId);
    // What the player saw happen in a live battle: '' lets the dice decide; 'hit', 'miss' or 'crit' means it moved;
    // 'par', 'slp', 'frz', 'conf' or 'flinch' means it couldn't. ko / noKO: its hit did (or didn't) knock the target out.
    const F = ctx.outcome || '';
    user.forced = { o: F, ko: !!ctx.ko, noKO: !!ctx.noKO };
    const cant = (o, text) => { log(st, text, 'cant', user); st.events.push({ turn: st.turn, type: 'outcome', side, key: user.key, o }); cancelLock(user); };
    // turn-skipping conditions, in the game's order (a move another move calls, like Assist's, has passed them already)
    if (!ctx.called) {
    if (user.recharge) { user.recharge = false; cant('recharge', `${user.name} must recharge!`); return; }
    if (user.status === 'slp' || F === 'slp') {
      const talk = (mm0.name === 'Sleep Talk' || mm0.name === 'Snore') && F !== 'slp';
      if (F === 'slp' && user.status !== 'slp') { user.status = 'slp'; user.sleep = 1; }
      if (F && F !== 'slp' && !talk) { user.status = ''; user.sleep = 0; log(st, `${user.name} woke up!`, 'cure', user); }
      else if (user.sleep > 0 || F === 'slp') {
        if (user.sleep > 0) user.sleep -= user.ability === 'Early Bird' ? Math.min(2, user.sleep) : 1;
        if (talk && mm0.name === 'Sleep Talk') {
          const others = user.moves.filter(id => meta(id).name !== 'Sleep Talk' && ![CHARGE, SEMI_INV, SOLAR].includes(meta(id).eff));
          if (others.length) { log(st, `${user.name} uses Sleep Talk`); moveId = others[rng.expected ? 0 : Math.floor(rng() * others.length)]; }
          else { cant('slp', `${user.name} is fast asleep.`); return; }
        } else if (!talk) { cant('slp', `${user.name} is fast asleep.`); return; }
      } else { user.status = ''; log(st, `${user.name} woke up!`, 'cure', user); }
    }
    // Radical Red's freeze is frostbite (CFRU's FROSTBITE): it still moves, and using a thawing move cures it
    if (user.status === 'frz' && THAW_USER.has(moveId)) { user.status = ''; log(st, `${user.name}'s frostbite was cured!`, 'cure', user); }
    if (F === 'flinch' || (user.flinch && !F)) { cant('flinch', `${user.name} flinched and couldn't move!`); if (user.ability === 'Steadfast') applyBoosts(st, user, { spe: 1 }); return; }
    if (user.ability === 'Truant') {   // every other turn it loafs around
      if (user.truantLoaf) { user.truantLoaf = false; cant('truant', `${user.name} is loafing around!`); return; }
      user.truantLoaf = true;
    }
    if (user.confused || F === 'conf') {
      user.confused = F === 'conf' ? Math.max(1, (user.confused || 2) - 1) : user.confused - 1;
      if (user.confused <= 0) { user.confused = 0; log(st, `${user.name} snapped out of its confusion!`, 'cure', user); }
      else {
        log(st, `${user.name} is confused!`, 'conf', user);
        if (F === 'conf' || (!F && !rng.expected && rng() < 1 / 3)) {   // Gen 7+ odds: one in three
          const rs = E.rawStats(user.spec);
          const a = rs.atk * STAGE(user.boosts.atk), d = rs.def * STAGE(user.boosts.def);
          const lv = user.spec.lv || 50;
          const base = Math.floor(Math.floor(Math.floor(2 * lv / 5 + 2) * 40 * a / d) / 50) + 2;
          st.events.push({ turn: st.turn, type: 'outcome', side, key: user.key, o: 'conf' });
          cancelLock(user);
          hurt(st, user, Math.max(1, Math.floor(base * (85 + Math.floor(rng() * 16)) / 100)), 'hurt itself in confusion');
          return;
        }
      }
    }
    if (F === 'par' || (user.status === 'par' && !F && !rng.expected && rng() < 0.25)) {
      if (user.status !== 'par') user.status = 'par';
      cant('par', `${user.name} is paralyzed! It can't move!`); return;
    }
    }
    const mm = meta(moveId);
    st.events.push({ turn: st.turn, type: 'move', side, user: user.key, move: moveId });
    st.events.push({ turn: st.turn, type: 'outcome', side, key: user.key, o: 'hit' });
    // Choice lock (and Gorilla Tactics, Sage Power): the first move it uses, until it switches out
    if ((/^Choice /.test(itemName(user) || '') || user.ability === 'Sage Power' || user.ability === 'Gorilla Tactics') && !user.choiceMove) user.choiceMove = moveId;
    if (user.choiceMove && !user.rampage) user.lock = user.choiceMove;
    // moves that lock it in: Thrash/Outrage/Petal Dance for 2-3 turns (then it's confused), Uproar for 2-5, Bide for 3;
    // Rollout and Ice Ball for 5 hits from the first one that lands. No switching and no other move until it ends.
    const wasLocked = !!(user.rampage && user.lock);
    if (!wasLocked && (mm.eff === RAMPAGE || mm.eff === UPROAR || mm.eff === BIDE)) {
      user.lockKind = mm.eff === RAMPAGE ? 'rampage' : mm.eff === UPROAR ? 'uproar' : 'bide';
      user.lock = moveId;
      // forced uses left after this one: a rampage lasts 2-3 turns, Uproar 2-5 (the engine's timers), Bide stores for two
      user.rampage = mm.eff === RAMPAGE ? (rng.expected ? 1 : (rng() < 0.5 ? 1 : 2)) : mm.eff === UPROAR ? (rng.expected ? 2 : 1 + Math.floor(rng() * 4)) : 3;
      if (mm.eff === BIDE) user.bide = { dmg: 0 };
    }
    // the power of this use, for moves that grow: Rollout and Ice Ball double each hit (twice that after Defense Curl),
    // Fury Cutter doubles up to 160 while it keeps hitting, Echoed Voice adds 40 for each turn in a row someone used it
    let bp = 0;
    if (mm.eff === ROLLOUT) bp = mm.power * Math.pow(2, wasLocked && user.lockKind === 'rollout' ? user.rollHits : 0) * (user.curled ? 2 : 1);
    if (mm.name === 'Fury Cutter') { if (user.lastMove !== moveId) user.furyHits = 0; bp = mm.power * Math.pow(2, Math.min(2, user.furyHits)); }
    if (mm.name === 'Echoed Voice') {
      const ev = st.echo || { turn: -9, n: 0 };
      const n = ev.turn === st.turn ? ev.n : ev.turn === st.turn - 1 ? Math.min(4, ev.n + 1) : 0;
      st.echo = { turn: st.turn, n }; bp = mm.power * (1 + n);
    }
    if (mm.name === 'Spit Up') {     // 100 power per Stockpile; it fails with none
      if (!user.stockpile) { log(st, `${side === 'p' ? 'Your' : 'Boss'} ${user.name} uses Spit Up`, 'move', user); log(st, 'But it failed to spit up a thing'); user.lastMove = moveId; return; }
      bp = 100 * user.stockpile;
    }
    if (mm.name === 'Magnitude') {   // Magnitude 4-10: 10, 30, 50, 70, 90, 110, 150 power (5, 10, 20, 30, 20, 10, 5%)
      const r = rng.expected ? 0.5 : rng();
      const t = [[0.05, 4, 10], [0.15, 5, 30], [0.35, 6, 50], [0.65, 7, 70], [0.85, 8, 90], [0.95, 9, 110], [1.01, 10, 150]].find(x => r < x[0]);
      bp = t[2]; log(st, `Magnitude ${t[1]}!`);
    }
    if (mm.name === 'Present') {     // 40 (40%), 80 (30%), 120 (10%) power, or it heals the target by 1/4 (20%)
      const r = rng.expected ? 0.5 : rng();
      if (r >= 0.8) { const t = targetsOf(st, user, moveId, ctx)[0]; if (t && t.hp < t.maxHp) heal(st, t, t.maxHp / 4, 'Present'); else log(st, 'But it failed'); user.lastMove = moveId; return; }
      bp = r < 0.4 ? 40 : r < 0.7 ? 80 : 120;
    }
    if (bp && bp !== mm.power) ctx = Object.assign({}, ctx, { bp });
    // two-turn moves
    const instantCharge = itemName(user) === 'Power Herb' || (mm.eff === SOLAR && /Sun/.test(st.weather || '')) || (mm.name === 'Electro Shot' && /Rain/.test(st.weather || ''));
    if ((mm.eff === CHARGE || mm.eff === SOLAR || mm.eff === SEMI_INV || mm.eff === SKY_ATTACK || mm.eff === RAZOR_WIND || mm.name === 'Geomancy' || mm.name === 'Sky Attack') && !user.charging) {
      if (mm.name === 'Meteor Beam' || mm.name === 'Electro Shot') applyBoosts(st, user, { spa: 1 });
      if (mm.name === 'Skull Bash') applyBoosts(st, user, { def: 1 });
      if (instantCharge) { if (itemName(user) === 'Power Herb') consume(user); }
      else {
        user.charging = moveId; user.invuln = mm.eff === SEMI_INV || !!INVULN_KIND[mm.name]; user.invulnKind = INVULN_KIND[mm.name] || (user.invuln ? 'air' : null); user.chargeTarget = ctx.target || null;
        log(st, `${user.name} uses ${mm.name} (charging)`); return;
      }
    }
    if (user.charging === moveId) { user.charging = null; user.invuln = false; if (!ctx.target && user.chargeTarget) ctx.target = user.chargeTarget; }
    const zk = ctx.z ? zKind(st, user, moveId) : null;
    if (zk) {
      st[side].zUsed = true;
      log(st, `${side === 'p' ? 'Your' : 'Boss'} ${user.name} unleashes its Z-Move (Z-${mm.name})!`, 'move', user);
      st.events.push({ turn: st.turn, type: 'zmove', side, user: user.key, move: moveId });
      if (zk === 'evoboost') { user.lastMove = moveId; applyBoosts(st, user, { atk: 2, def: 2, spa: 2, spd: 2, spe: 2 }); return; }
    } else log(st, `${side === 'p' ? 'Your' : 'Boss'} ${user.name} uses ${mm.name}`, 'move', user);
    user.lastMove = moveId;
    if (user.glaiveRush) user.glaiveRush = false;   // Glaive Rush's opening lasts until the user moves again
    // Last Resort works only once the user has used every other move it knows since it came in
    if (mm.name === 'Last Resort') {
      const others = user.moves.filter(id => id !== moveId), used = user.usedMoves || [];
      if (!others.length || others.some(id => !used.includes(id))) { log(st, 'But it failed'); return; }
    }
    if (!(user.usedMoves || []).includes(moveId)) user.usedMoves = (user.usedMoves || []).concat(moveId);
    if (ROM_GRAVITY_BANNED.has(moveId) && st.gravity) { log(st, `${user.name} can't use ${mm.name} because of gravity`); return; }
    if ((mm.eff === HEAL_HALF || mm.eff === HEAL_WEATHER || mm.eff === 37 || mm.eff === WISH || mm.name === 'Swallow' || mm.name === 'Strength Sap' || (mm.drain && mm.cat === 'X')) && user.healBlock) { log(st, `${user.name} can't use ${mm.name} (Heal Block)`); return; }
    if (mm.sound && user.throatChop) { log(st, `${user.name} can't use ${mm.name} (Throat Chop)`); return; }
    if ((mm.name === 'Burn Up' && !hasType(user, 'Fire')) || (mm.name === 'Double Shock' && !hasType(user, 'Electric'))) { log(st, 'But it failed'); return; }
    if (mm.name === 'Steel Roller' && !st.terrain) { log(st, 'But it failed'); return; }
    if (mm.name === 'Belch' && !user.ateBerry) { log(st, 'But it failed'); return; }
    if (mm.name === 'Shell Trap' && !user.hitPhysicalThisTurn) { log(st, `${user.name}'s shell trap didn't work`); return; }
    if (mm.name === 'Snore' && user.status !== 'slp') { log(st, 'But it failed'); return; }
    if ((mm.eff === 7 || mm.name === 'Misty Explosion' || mm.name === 'Mind Blown') && ['p', 'a'].some(s2 => actives(st, s2).some(x => x.ability === 'Damp'))) {
      log(st, `Damp prevents ${user.name} from using ${mm.name}`); return;
    }
    if ((user.ability === 'Protean' || user.ability === 'Libero') && mm.type && !(user.types.length === 1 && user.types[0] === mm.type)) {
      user.types = [mm.type]; user.typesChanged = true; log(st, `${user.name} became the ${mm.type} type (${user.ability})`);
    }
    // moves that call another move: Nature Power (Tri Attack, or the terrain's move), Assist (a random move of a teammate's)
    if (mm.name === 'Nature Power') {
      const call = { Electric: 'Thunderbolt', Grassy: 'Energy Ball', Misty: 'Moonblast', Psychic: 'Psychic' }[st.terrain] || 'Tri Attack';
      const id = (D.moves.find(x => (x.f || x.n) === call) || {}).i;
      if (id) { log(st, `Nature Power turns into ${call}`); return useMove(st, side, id, rng, Object.assign({}, ctx, { user, called: true })); }
    }
    // Metronome: any move it can call, all equally likely (the game's own draw); a "most likely" battle plays the plain hit
    // whose average damage is Metronome's own average against the target
    if (mm.name === 'Metronome' && !ctx.called) {
      const pool = E.metronomePool();
      let id;
      if (rng.expected) { const t = targetsOf(st, user, moveId, ctx)[0] || act(st, other(side)); id = t ? E.metronomeStandIn(specNow(user), specNow(t), wx(st)) : 0; }
      else id = pool[Math.floor(rng() * pool.length)];
      if (!id) { log(st, 'But nothing happened'); user.lastMove = moveId; return; }
      log(st, `Metronome calls ${meta(id).name}`);
      return useMove(st, side, id, rng, Object.assign({}, ctx, { user, called: true }));
    }
    if (mm.name === 'Assist' && !ctx.called) {
      const pool = [];
      for (const m2 of st[side].team) if (m2 !== user) for (const id of m2.moves) if (!ASSIST_BANNED.has(meta(id).name) && !pool.includes(id)) pool.push(id);
      if (!pool.length) { log(st, 'But it failed'); return; }
      // (Dec 14) a "most likely" battle plays the worst one for its target (the hardest-hitting move on its team)
      const id = rng.expected ? assistStandIn(st, user, targetsOf(st, user, moveId, ctx)[0] || act(st, other(side))) : pool[Math.floor(rng() * pool.length)];
      log(st, `Assist calls ${meta(id).name}`);
      return useMove(st, side, id, rng, Object.assign({}, ctx, { user, called: true }));
    }
    if (mm.cat === 'X' && user.taunt) { log(st, `${user.name} can't use ${mm.name} after the taunt`); return; }
    if (mm.eff === FAKE_OUT && !user.firstTurn) { log(st, 'But it failed'); return; }
    if (mm.name === 'Focus Punch' && user.hitThisTurn) { log(st, `${user.name} loses its focus`); return; }
    if (mm.eff === BIDE && user.lockKind === 'bide') {
      user.rampage--;
      if (user.rampage > 0) { log(st, `${user.name} is storing energy`); return; }
      const dmg = 2 * ((user.bide && user.bide.dmg) || 0), foe = actives(st, other(side))[0];
      cancelLock(user);
      if (!dmg || !foe) { log(st, `${user.name} unleashes its energy, but it failed`); return; }
      log(st, `${user.name} unleashes its energy`);
      hurt(st, foe, dmg, 'Bide');
      if (foe.fainted) faint(st, foe, `${user.name}'s Bide`);
      return;
    }
    const tg = (E.mv(moveId) || {}).tg || 0;
    const targets = targetsOf(st, user, moveId, ctx);
    if (mm.eff === SUCKER) {
      const t = targets[0], ta = t && t.plannedAction;
      if (!t || !ta || ta.type !== 'move' || meta(ta.id).cat === 'X' || t.movedThisTurn) { log(st, 'But it failed'); return; }
      // Upper Hand (Dec 13): only against a move with priority (Quick Attack, Aqua Jet...), else it fails
      if (mm.name === 'Upper Hand' && priorityOf(st, t, ta.id) <= 0) { log(st, 'But it failed (Upper Hand only works against a priority move)'); return; }
    }

    // ---- status moves ----
    if (mm.cat === 'X') {
      if (tg === 8 || tg === 32) { for (const t of targets) statusMove(st, user, t, mm, rng); if (!targets.length) log(st, 'But it failed'); return; }
      return statusMove(st, user, targets[0] || null, mm, rng);
    }

    // ---- damaging moves ----
    // Counter (physical hits x2), Mirror Coat (special x2), Metal Burst and Comeuppance (any hit x1.5): back at whoever
    // hit the user this turn, after it was hit; they fail otherwise (the engine's effect 89 and Mirror Coat's 144)
    if (/^(Counter|Mirror Coat|Metal Burst|Comeuppance)$/.test(mm.name)) {
      const hit = mm.name === 'Counter' ? user.lastPhys : mm.name === 'Mirror Coat' ? user.lastSpec : user.lastHit;
      const foe = hit && hit.turn === st.turn ? st[hit.side].team[hit.idx] : null;
      if (!foe || foe.fainted || !isActive(st, foe)) { log(st, 'But it failed'); return; }
      if (foe.protect) { log(st, `${foe.name} protects itself`); return; }
      if (E.typeEff(mm.type, foe.types) === 0) { log(st, `It doesn't affect ${foe.name}`); return; }
      const dmg = Math.max(1, Math.floor(hit.dmg * (mm.name === 'Counter' || mm.name === 'Mirror Coat' ? 2 : 1.5)));
      foe.hitThisTurn = true;
      hurt(st, foe, foe.sub ? 0 : dmg, mm.name);
      if (foe.sub) { foe.sub = Math.max(0, foe.sub - dmg); log(st, 'The substitute takes the hit'); }
      return;
    }
    if (mm.eff === 8 && targets[0] && targets[0].status !== 'slp' && targets[0].ability !== 'Comatose') { log(st, `${targets[0].name} isn't asleep: it fails`); return; }
    if (mm.eff === FUTURE) { if (targets[0]) futureAttack(st, user, targets[0], moveId, mm); else log(st, 'But there was no target'); return; }
    if (!targets.length) { log(st, 'But there was no target'); cancelLock(user); return; }
    const spread = targets.length > 1 ? 0.75 : 1;
    let total = 0, anyHit = false, twice = false;
    for (const t of targets) {
      if (user.fainted) break;
      const r = hitOne(st, user, t, moveId, mm, rng, ctx, zk, spread, tg);
      total += r.dealt; anyHit = anyHit || r.hit; if (user.ability === 'Parental Bond' && r.strikes === 2) twice = true;
    }
    if (user.ability === 'Gulp Missile' && (mm.name === 'Surf' || mm.name === 'Dive') && !user.fainted && !user.gulp) user.gulp = user.hp > user.maxHp / 2 ? 'arrokuda' : 'pikachu';
    if (mm.name === 'Spit Up' && user.stockpile) { const k = user.stockpile; user.stockpile = 0; applyBoosts(st, user, { def: -k, spd: -k }); }
    if (mm.sound && itemName(user) === 'Throat Spray' && !user.fainted && total > 0) { consume(user); applyBoosts(st, user, { spa: 1 }); }
    // once per move: attacker items, recoil, drain
    if (!user.fainted && total > 0) {
      if (itemName(user) === 'Life Orb' && user.ability !== 'Magic Guard' && !sheerOn(user, moveId)) hurt(st, user, Math.max(1, Math.floor(user.maxHp / 10)), 'Life Orb');
      if (mm.recoil && !['Rock Head', 'Magic Guard', 'Bad Company'].includes(user.ability)) hurt(st, user, Math.max(1, Math.floor(total * mm.recoil[0] / mm.recoil[1])), 'recoil');
      if (mm.drain && !user.fainted) heal(st, user, Math.max(1, Math.floor(total * mm.drain[0] / mm.drain[1]) * (itemName(user) === 'Big Root' ? 1.3 : 1)), 'drain');
      if (itemName(user) === 'Shell Bell') heal(st, user, Math.floor(total / 8), 'Shell Bell');
    }
    // Mind Blown and Steel Beam: half the user's max HP (rounded up), hit or miss (CFRU ATK49_MOVE_RECOIL)
    if (ROM_HALF_HP.has(moveId) && !user.fainted && user.ability !== 'Magic Guard') hurt(st, user, Math.max(1, Math.ceil(user.maxHp / 2)), mm.name);
    if (mm.name === 'Struggle' && !user.fainted && total > 0) hurt(st, user, Math.max(1, Math.floor(user.maxHp / 4)), 'recoil');
    if ((mm.eff === 7 || mm.name === 'Misty Explosion' || mm.name === 'Explosion' || mm.name === 'Self-Destruct') && !user.fainted) faint(st, user, mm.name);
    if (mm.name === 'Final Gambit' && anyHit && !user.fainted) faint(st, user, mm.name);
    // locks: Rollout starts on its first hit and ends on a miss or after five; a rampage runs its course (then confusion);
    // Uproar runs out; Fury Cutter keeps its streak only while it hits
    if (mm.name === 'Fury Cutter') user.furyHits = anyHit ? user.furyHits + 1 : 0;
    if (!user.fainted && mm.eff === ROLLOUT && !zk) {
      if (!anyHit) cancelLock(user);
      else if (!wasLocked || user.lockKind !== 'rollout') { user.lockKind = 'rollout'; user.lock = moveId; user.rampage = 4; user.rollHits = 1; }
      else { user.rollHits++; if (--user.rampage <= 0) cancelLock(user); }
    } else if (!user.fainted && !wasLocked && (user.lockKind === 'rampage' || user.lockKind === 'uproar') && !anyHit) {
      cancelLock(user);   // a rampage that misses on its first turn never starts
    } else if (!user.fainted && wasLocked && (user.lockKind === 'rampage' || user.lockKind === 'uproar')) {
      if (--user.rampage <= 0) {
        const kind = user.lockKind;
        cancelLock(user);
        if (kind === 'rampage') confuse(st, user, rng, 'fatigue');
        else log(st, `${user.name} calms down`);
      }
    }
    if (user.fainted || !anyHit) return;
    if (zk) { if (mm.eff === RECHARGE) user.recharge = false; return; }
    const sheer = sheerOn(user, moveId);
    const chanceOf = p => Math.min(1, (user.ability === 'Serene Grace' || st[user.side].rainbow ? 2 : 1) * p / 100);
    if (!sheer && HIT_SELF_UP[mm.eff] && mm.name !== 'Fell Stinger' && mm.name !== 'Mortal Spin' && roll(rng, chanceOf(mm.eff === 129 ? 100 : (mm.ec || 100)))) applyBoosts(st, user, HIT_SELF_UP[mm.eff]);
    if (!sheer && twice && !user.fainted && mm.eff !== 129 && HIT_SELF_UP[mm.eff] && mm.name !== 'Fell Stinger' && mm.name !== 'Mortal Spin' && roll(rng, chanceOf(mm.ec || 100))) applyBoosts(st, user, HIT_SELF_UP[mm.eff]);   // (v169) the second strike's (seen in the game: Mega Kangaskhan's Power-Up Punch is +2)
    // (v136) Bad Company stops the drops of the game's two self-lowering effects (Close Combat, Superpower..., Overheat, Leaf Storm...)
    if (user.ability === 'Bad Company' && (mm.eff === 182 || mm.eff === 204)) { if (st.opts.record) log(st, `${user.name}'s Bad Company keeps its stats up`); }
    else if (SELF_DROP[mm.name]) applyBoosts(st, user, SELF_DROP[mm.name], 'self');
    else if (mm.eff === 204) applyBoosts(st, user, { spa: -2 });
    if (mm.eff === 129) { st[side].hazards = { sr: 0, spikes: 0, tspikes: 0, web: 0 }; user.bound = null; user.seeded = false; }
    if (mm.eff === RECHARGE) user.recharge = true;
    // pivots
    if (mm.eff === PIVOT && !user.fainted && bench(st, side).length) pivot(st, side, rng, user.slot);
  }
  /** Its ability takes in a move of its type: a quarter of its HP back, a raised stat, or Flash Fire going (v136). */
  function absorbIt(st, target) {
    const what = ABSORB[target.ability][1];
    if (what === 'heal') heal(st, target, target.maxHp / 4, target.ability);
    else if (what === 'def2') applyBoosts(st, target, { def: 2 });
    else if (what !== 'none') applyBoosts(st, target, { [what]: 1 });
    if (target.ability === 'Flash Fire') target.flashFire = true;
    log(st, `It doesn't affect ${target.name} (${target.ability})`);
  }
  /** One target of a damaging move: protection, accuracy, damage (spread moves do 75%), reactions and secondary effects. */
  function hitOne(st, user, target, moveId, mm, rng, ctx, zk, spread, tg) {
    const none = { dealt: 0, hit: false };
    // (v136) Jump Kick, High Jump Kick, Axe Kick and Supercell Slam (the game's effect 45): half its max HP when the kick misses,
    // is blocked by Protect or can't touch the target; Magic Guard keeps it safe
    const crash = () => { if (mm.eff === 45 && !zk && user.ability !== 'Magic Guard' && !user.fainted) hurt(st, user, Math.max(1, Math.floor(user.maxHp / 2)), 'crash'); return none; };
    const tside = target.side;
    if (tside !== user.side && st[tside].wideGuard && (tg === 8 || tg === 32)) { log(st, `Wide Guard protects ${target.name}`); return none; }
    if (tside !== user.side && st[tside].quickGuard && priorityOf(st, user, moveId) > 0) { log(st, `Quick Guard protects ${target.name}`); return none; }
    if (mm.name === 'Poltergeist' && !target.item) { log(st, 'But it failed'); return none; }   // the effect script fails it first
    // Feint, Shadow Force, Phantom Force, Hyperspace Hole/Fury and Hyper Drill get through Protect and lift it
    if (target.protect && ROM_LIFT_PROTECT.has(moveId)) { target.protect = false; log(st, `${target.name}'s protection was lifted`); }
    if (target.protect && !zk && !(user.ability === 'Unseen Fist' && mm.contact)) {   // Unseen Fist: contact moves get through
      log(st, `${target.name} protects itself`);
      if (mm.contact) {
        const pt = target.protectKind;
        if (pt === 'Spiky Shield') hurt(st, user, Math.max(1, Math.floor(user.maxHp / 8)), 'Spiky Shield');
        if (pt === "King's Shield") applyBoosts(st, user, { atk: -1 }, 'foe');
        if (pt === 'Baneful Bunker' && canStatus(st, user, 'psn', '', target)) inflict(st, user, 'psn', rng, 'Baneful Bunker');
        if (pt === 'Burning Bulwark' && canStatus(st, user, 'brn', '', target)) inflict(st, user, 'brn', rng, 'Burning Bulwark');
        if (pt === 'Silk Trap') applyBoosts(st, user, { spe: -1 }, 'foe');
        if (pt === 'Obstruct') applyBoosts(st, user, { def: -2 }, 'foe');
      }
      return crash();
    }
    // a Pokemon up in the air, under ground or under water: only the game's lists of moves reach it (No Guard and Lock-On
    // too), and those hit it twice as hard: Earthquake and Magnitude under ground, Surf and Whirlpool under water, Gust and
    // Twister in the air (CFRU MissesDueToSemiInvulnerability and its damage code)
    let invulnMul = 1;
    if (target.invuln) {
      const k = target.invulnKind || 'air';
      const reach = k === 'air' ? ROM_IN_AIR.has(moveId) : k === 'under' ? ROM_UNDERGROUND.has(moveId) : k === 'water' ? ROM_UNDERWATER.has(moveId) : false;
      const sure = user.ability === 'No Guard' || target.ability === 'No Guard' || (user.lockOn && user.lockOn === target.key);
      if (!reach && !sure) { log(st, `${target.name} avoids the attack`); return crash(); }
      if (reach && ((k === 'under' && /^(Earthquake|Magnitude)$/.test(mm.name)) || (k === 'water' && /^(Surf|Whirlpool)$/.test(mm.name)) || (k === 'air' && /^(Gust|Twister)$/.test(mm.name)))) invulnMul = 2;
      if (reach && k === 'air' && /^(Smack Down|Thousand Arrows)$/.test(mm.name)) { target.charging = null; target.invuln = false; target.invulnKind = null; log(st, `${target.name} falls straight down`); }
    }
    const FO = user.forced || {};
    // sure hits: Lock-On / Mind Reader on this target, Glaive Rush's opening, a minimized target for Stomp and the like
    const sureHit = (user.lockOn && user.lockOn === target.key) || target.glaiveRush || (target.minimized && ROM_MINIMIZE.has(moveId));
    if (!zk && !sureHit && FO.o !== 'hit' && FO.o !== 'crit' && (FO.o === 'miss' || !roll(rng, hitChance(st, user, target, mm)))) {
      log(st, `${user.name}'s attack misses ${target.name}`, 'miss', user);
      st.events.push({ turn: st.turn, type: 'outcome', side: user.side, key: user.key, o: 'miss' });
      return crash();
    }
    const hits = zk ? 1 : pickHits(rng, user, mm);
    if (user.lockOn) user.lockOn = null;
    // Lucky Chant on the target's side stops critical hits; Laser Focus makes the next hit one
    const crit = FO.o === 'crit' ? true : FO.o === 'hit' || FO.o === 'miss' ? false : st[tside].luckyChant ? false : user.laserFocus ? true : roll(rng, critChance(user, target, mm));
    user.laserFocus = false;
    // Spectral Thief and Soul Robbery take the target's stat boosts before they hit
    if ((mm.name === 'Spectral Thief' || mm.name === 'Soul Robbery') && !zk) {
      const up = {};
      for (const k of Object.keys(target.boosts)) if (target.boosts[k] > 0) { up[k] = target.boosts[k]; target.boosts[k] = 0; }
      if (Object.keys(up).length) { log(st, `${user.name} steals ${target.name}'s stat boosts`); applyBoosts(st, user, up); }
    }
    if (crit) st.events.push({ turn: st.turn, type: 'outcome', side: user.side, key: user.key, o: 'crit' });
    const fo = fieldOpts(st, tside);
    // the calculator gives Meteor Beam and Electro Shot their +1 Sp. Atk itself; the battle already raised it on the charge turn
    const atkSpec = specNow(user);
    if ((mm.name === 'Meteor Beam' || mm.name === 'Electro Shot') && !zk) atkSpec.boosts = Object.assign({}, atkSpec.boosts, { spa: Math.max(-6, (atkSpec.boosts.spa || 0) - 1) });
    // who moved first this turn: Bolt Beak and Fishious Rend double before the target moves, Analytic boosts after
    if (target.movedThisTurn) atkSpec.movesLast = true; else atkSpec.movesFirst = true;
    const rr = E.rawRolls(atkSpec, specNow(target), moveId, Object.assign({ crit, hits, z: !!zk, bp: ctx.bp || 0, multi: spread < 1 }, fo, pairOpts(st, user, target, moveId, spread < 1)));
    const rolls = rr.rolls;
    const ri = rollIndex(rng, user.side, rolls.length);
    let dmg = rolls[ri] || 0;
    const part1 = rr.strike1 && dmg > 0 ? rr.strike1[ri] / dmg : 1;   // (v169) Parental Bond: the first strike's share of it
    if (invulnMul > 1) dmg *= invulnMul;
    if (target.minimized && ROM_MINIMIZE.has(moveId)) dmg *= 2;
    if (target.glaiveRush) dmg *= 2;                     // Glaive Rush: hits on its user do double until it moves again
    if (user.helped) dmg = Math.floor(dmg * 1.5);
    if (zk && target.protect) { dmg = Math.floor(dmg / 4); log(st, `${target.name} couldn't fully protect itself`); }
    // special damage (types still apply: Final Gambit can't touch a Ghost, Endeavor can't either)
    if (mm.name === 'Final Gambit') dmg = rr.eff === 0 ? 0 : user.hp;
    if (mm.name === 'Endeavor') dmg = rr.eff === 0 ? 0 : Math.max(0, target.hp - user.hp);
    // Wonder Guard: only super-effective damaging moves land (fixed-damage moves too: they have power 1 in the ROM)
    if (target.ability === 'Wonder Guard' && mm.power > 0 && (rr.eff || 0) <= 1 && mm.name !== 'Struggle' && !(user.ability === 'Mold Breaker' || user.ability === 'Teravolt' || user.ability === 'Turboblaze')) {
      log(st, `It doesn't affect ${target.name} (Wonder Guard)`);
      return crash();
    }
    const absorb = ABSORB[target.ability];
    if (absorb && absorb[0] === rr.type && dmg === 0) { absorbIt(st, target); return none; }
    if (dmg === 0 && rr.eff === 0) { log(st, `It doesn't affect ${target.name}`); return crash(); }
    if (target.sub && !mm.sound && user.ability !== 'Infiltrator') {
      target.sub -= dmg;
      log(st, `The substitute takes the hit`);
      if (target.sub <= 0) { target.sub = 0; log(st, `${target.name}'s substitute breaks`); }
      return { dealt: 0, hit: true };
    }
    if (target.disguise) { target.disguise = false; dmg = Math.floor(target.maxHp / 8); log(st, `${target.name}'s disguise is busted`); }
    const fullHp = target.hp === target.maxHp;
    if (fullHp && dmg >= target.hp && hits <= 1 && !rr.strike1 && !FO.ko && (sturdyHolds(user, target, moveId) || itemName(target) === 'Focus Sash')) {
      dmg = target.hp - 1;
      if (itemName(target) === 'Focus Sash') { consume(target); log(st, `${target.name} hangs on with its Focus Sash`); }
      else log(st, `${target.name} endures with Sturdy`);
    }
    if (target.endure && dmg >= target.hp && !FO.ko) { dmg = target.hp - 1; log(st, `${target.name} endures the hit`); }
    // what the player saw: the hit knocked it out, or it held on
    if (FO.ko) dmg = Math.max(dmg, target.hp);
    else if (FO.noKO && dmg >= target.hp) dmg = Math.max(0, target.hp - 1);
    target.hitThisTurn = true;
    if (mm.cat === 'P') target.hitPhysicalThisTurn = true;
    if (/^(Brick Break|Psychic Fangs|Raging Bull)$/.test(mm.name)) {
      const sc = st[tside].screens;
      if (sc.reflect || sc.light || sc.veil) { st[tside].screens = { reflect: 0, light: 0, veil: 0 }; log(st, `${user.name} shatters the screens`); }
    }
    const dealt = Math.min(target.hp, dmg);
    // (v169) how many strikes land: what a strike brings (Rocky Helmet, Stamina, Power-Up Punch's boost under Parental Bond)
    // comes once for each, and none follows the one that knocks out
    const strikes = rr.strike1 ? (dmg * part1 >= target.hp ? 1 : 2) : hits > 1 ? Math.max(1, Math.min(hits, Math.ceil(target.hp / Math.max(1, dmg / hits)))) : 1;
    target.hp -= dealt;
    if (target.status === 'frz' && dealt > 0 && target.hp > 0 && (THAW_TARGET.has(moveId) || THAW_USER.has(moveId))) {
      target.status = ''; log(st, `${target.name}'s frostbite was cured!`, 'cure', target);
    }
    if (target.bide) target.bide.dmg += dealt;
    if (dealt > 0 && user.side !== target.side) {
      const h = { dmg: dealt, side: user.side, idx: user.idx, turn: st.turn };
      target.lastHit = h;
      if (mm.cat === 'P') target.lastPhys = h; else if (mm.cat === 'S') target.lastSpec = h;
    }
    if (st.opts.record) log(st, `${target.name} loses ${Math.round(100 * dealt / target.maxHp)}% (${Math.round(100 * target.hp / target.maxHp)}% left)`, 'dmg', target);
    // the game's order: the hit, then "A critical hit!", then how effective it was
    if (crit) log(st, 'A critical hit!', 'crit');
    if (st.opts.record && dealt > 0) {
      if (rr.eff > 1) log(st, "It's super effective!", 'eff');
      else if (rr.eff > 0 && rr.eff < 1) log(st, "It's not very effective…", 'eff');
    }
    if (hits > 1 || rr.strike1) log(st, `Hit ${strikes} times!`);
    // a Gem powers up one move of its type, then it's gone
    if (itemName(user) === rr.type + ' Gem' && !zk) { consume(user); log(st, `The ${rr.type} Gem strengthened ${user.name}'s power`); }
    // item and ability reactions on the target
    const tItem = itemName(target);
    if (tItem === 'Air Balloon') { consume(target); log(st, `${target.name}'s Air Balloon pops`); }
    if (RESIST_BERRY[tItem] === rr.type && (rr.eff > 1 || tItem === 'Chilan Berry')) consume(target);
    if (tItem === 'Weakness Policy' && rr.eff > 1 && target.hp > 0) { consume(target); applyBoosts(st, target, { atk: 2, spa: 2 }); }
    if (target.hp <= 0) {
      if (target.destinyBond) { faint(st, target, `${mm.name}`); log(st, `${user.name} is taken down by Destiny Bond`); faint(st, user, 'Destiny Bond'); return { dealt, hit: true }; }
      faint(st, target, `${user.name}'s ${mm.name}${crit ? ' (critical hit)' : ''}`);
      if (target.fainted) {
        if (['Moxie', 'Chilling Neigh'].includes(user.ability)) applyBoosts(st, user, { atk: 1 });
        if (user.ability === 'Grim Neigh') applyBoosts(st, user, { spa: 1 });
        if (user.ability === 'Beast Boost') { const rs = E.rawStats(user.spec); const k = STATS5.reduce((a, b) => (rs[b] > rs[a] ? b : a), 'atk'); applyBoosts(st, user, { [k]: 1 }); }
      }
    } else {
      berryCheck(st, target);
    }
    // contact punishment
    if (mm.contact && dealt > 0) for (let k = 0; k < strikes && !user.fainted; k++) {
      if (tItem === 'Rocky Helmet') hurt(st, user, Math.max(1, Math.floor(user.maxHp / 6)), 'Rocky Helmet');
      if (['Rough Skin', 'Iron Barbs'].includes(target.ability)) hurt(st, user, Math.max(1, Math.floor(user.maxHp / 8)), target.ability);
      if (!user.fainted) {
        if (target.ability === 'Static' && roll(rng, 0.3) && canStatus(st, user, 'par', '', target)) inflict(st, user, 'par', rng, 'Static');
        if (target.ability === 'Flame Body' && roll(rng, 0.3) && canStatus(st, user, 'brn', '', target)) inflict(st, user, 'brn', rng, 'Flame Body');
        if (target.ability === 'Poison Point' && roll(rng, 0.3) && canStatus(st, user, 'psn', '', target)) inflict(st, user, 'psn', rng, 'Poison Point');
        if (target.ability === 'Effect Spore' && !hasType(user, 'Grass') && user.ability !== 'Overcoat' && itemName(user) !== 'Safety Goggles' && roll(rng, 0.3)) {
          const s2 = ['psn', 'par', 'slp'][rng.expected ? 0 : Math.floor(rng() * 3)];
          if (canStatus(st, user, s2, '', target)) inflict(st, user, s2, rng, 'Effect Spore');
        }
        if (user.ability === 'Poison Touch' && !target.fainted && roll(rng, 0.3) && canStatus(st, target, 'psn', '', user)) inflict(st, target, 'psn', rng, 'Poison Touch');
        if (['Gooey', 'Tangling Hair'].includes(target.ability)) applyBoosts(st, user, { spe: -1 }, 'foe');
      }
    }
    if (dealt > 0) onHitAbility(st, user, target, moveId, mm, rr.type, dealt, crit, rng, strikes);
    // Gulp Missile: a Cramorant that caught prey with Surf or Dive spits it at whoever hits it
    if (dealt > 0 && target.gulp && !user.fainted) {
      const g = target.gulp; target.gulp = null;
      if (user.ability !== 'Magic Guard') hurt(st, user, Math.max(1, Math.floor(user.maxHp / 4)), 'Gulp Missile');
      if (!user.fainted) { if (g === 'arrokuda') applyBoosts(st, user, { def: -1 }, 'foe'); else if (canStatus(st, user, 'par', '', target)) inflict(st, user, 'par', rng, 'Gulp Missile'); }
    }
    if (dealt > 0 && user.ability === 'Magician' && !user.item && target.item && target.ability !== 'Sticky Hold' && !/ Z$|ite$|ium Z$/.test(itemName(target) || '')) {
      user.item = target.item; target.item = null; log(st, `${user.name} stole ${target.name}'s ${itemName(user)} (Magician)`);
    }
    // effects that happen even when the hit knocks the target out
    if (!zk && !user.fainted) {
      if (mm.name === 'Fell Stinger' && target.fainted) applyBoosts(st, user, { atk: 3 });      // +3 Attack when it knocks out
      if (mm.name === 'Stone Axe') { const hz = st[tside].hazards; if (!hz.sr) { hz.sr = 1; log(st, 'Pointed stones float around the target'); } }
      if (mm.name === 'Ceaseless Edge') { const hz = st[tside].hazards; if (hz.spikes < 3) { hz.spikes++; log(st, 'Spikes are scattered around the target'); } }
      if (/^(Steel Roller|Ice Spinner)$/.test(mm.name) && st.terrain) { st.terrain = null; st.terrainTurns = 0; log(st, 'The terrain disappeared'); }
      if (mm.name === 'Freezy Frost') { for (const s2 of ['p', 'a']) for (const x of actives(st, s2)) x.boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 }; log(st, 'All stat changes were eliminated'); }
      if (mm.name === 'Glaive Rush') user.glaiveRush = true;
    }
    if (user.fainted || target.fainted || zk) return { dealt, hit: true, strikes };
    // knock off
    if (mm.eff === 188 && target.item && target.ability !== 'Sticky Hold' && canLoseItem(target)) { log(st, `${target.name}'s ${tItem} is knocked off`); consume(target); }
    // item moves: Thief and Covet take it (if the user has none), Bug Bite and Pluck eat a berry, Incinerate burns a berry or a Gem
    if (mm.eff === 105 && target.item && !user.item && target.ability !== 'Sticky Hold' && !/ Z$|ite$|ium Z$/.test(tItem || '')) {
      user.item = target.item; target.item = null; if (target.ability === 'Unburden') target.unburden = true; log(st, `${user.name} stole ${target.name}'s ${tItem}`);
    }
    if ((mm.name === 'Bug Bite' || mm.name === 'Pluck') && BERRY.test(itemName(target) || '') && target.ability !== 'Sticky Hold') {
      const it = itemName(target); target.item = null; eatBerry(st, user, it);
    }
    if (mm.name === 'Incinerate' && (BERRY.test(itemName(target) || '') || / Gem$/.test(itemName(target) || ''))) { log(st, `${target.name}'s ${itemName(target)} was burnt up`); target.item = null; }
    // cures that come with the hit
    if (mm.name === 'Smelling Salts' && target.status === 'par') { target.status = ''; log(st, `${target.name} was cured of paralysis`); }
    if (mm.name === 'Wake-Up Slap' && target.status === 'slp') { target.status = ''; target.sleep = 0; log(st, `${target.name} woke up`); }
    if (mm.name === 'Sparkling Aria' && target.status === 'brn') { target.status = ''; log(st, `${target.name}'s burn was healed`); }
    // Clear Smog: the target's stat changes go back to zero; Smack Down and Thousand Arrows bring it to the ground
    if (mm.name === 'Clear Smog') { target.boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 }; log(st, `${target.name}'s stat changes were removed`); }
    if (/^(Smack Down|Thousand Arrows)$/.test(mm.name) && !target.grounded && (hasType(target, 'Flying') || target.ability === 'Levitate' || target.magnetRise)) { target.grounded = true; target.magnetRise = 0; log(st, `${target.name} fell straight down`); }
    // Sappy Seed seeds it (not a Grass type); Salt Cure keeps hurting it every turn; Throat Chop and Psychic Noise
    if (mm.name === 'Sappy Seed' && !hasType(target, 'Grass') && !target.seeded) { target.seeded = true; target.seededBy = { side: user.side, slot: user.slot }; log(st, `${target.name} is seeded`); }
    if (mm.name === 'Salt Cure' && !target.saltCure) { target.saltCure = true; log(st, `${target.name} is being salt cured`); }
    if (mm.name === 'Throat Chop') target.throatChop = 2;
    if (mm.name === 'Psychic Noise' && target.ability !== 'Aroma Veil') target.healBlock = 2;
    // secondary effects
    const sheer = sheerOn(user, moveId);
    const shielded = NO_SECONDARY.has(target.ability) || itemName(target) === 'Covert Cloak';
    // (v169) Parental Bond's two strikes each have their chance
    const chanceOf = p => { const q = Math.min(1, (user.ability === 'Serene Grace' || st[user.side].rainbow ? 2 : 1) * p / 100); return rr.strike1 ? 1 - (1 - q) * (1 - q) : q; };
    if (!sheer && !shielded) {
      const ec = mm.ec || 0;
      const statusByEff = { 2: 'psn', 4: 'brn', 5: 'frz', 6: 'par', 209: 'tox' };
      const hailFrost = statusByEff[mm.eff] === 'frz' && /Hail|Snow/.test(st.weather || '') ? 2 : 1;   // hail doubles frostbite's chance
      if (statusByEff[mm.eff] && roll(rng, chanceOf(ec * hailFrost)) && canStatus(st, target, statusByEff[mm.eff], mm.name, user)) inflict(st, target, statusByEff[mm.eff], rng, mm.name, user);
      if (user.ability === 'Toxic Chain' && roll(rng, 0.3) && canStatus(st, target, 'tox', mm.name, user)) inflict(st, target, 'tox', rng, 'Toxic Chain', user);
      if (mm.eff === 152 && mm.name === 'Thunder' && roll(rng, chanceOf(ec)) && canStatus(st, target, 'par', mm.name, user)) inflict(st, target, 'par', rng, mm.name);
      if (mm.eff === 152 && mm.name === 'Hurricane' && roll(rng, chanceOf(ec))) confuse(st, target, rng, mm.name);   // its script jumps to the confusion hit
      if (mm.eff === 224 && roll(rng, chanceOf(ec)) && canStatus(st, target, 'slp', mm.name, user)) inflict(st, target, 'slp', rng, mm.name);   // Dark Hole: may sleep
      if (mm.eff === 36 && roll(rng, chanceOf(mm.name === 'Dire Claw' ? (ec || 50) : 20))) {
        const pool = mm.name === 'Dire Claw' ? ['psn', 'par', 'slp'] : ['brn', 'par', 'frz'];
        const s = pool[rng.expected ? 0 : Math.floor(rng() * 3)]; if (canStatus(st, target, s, mm.name, user)) inflict(st, target, s, rng, mm.name);
      }
      if (mm.eff === 135 && roll(rng, chanceOf(ec || 100))) applyBoosts(st, user, { def: 2 });   // Diamond Storm
      if (mm.name === 'Mortal Spin' && canStatus(st, target, 'psn', mm.name, user)) inflict(st, target, 'psn', rng, mm.name);
      if (FANG[mm.name] && roll(rng, chanceOf(10)) && canStatus(st, target, FANG[mm.name], mm.name, user)) inflict(st, target, FANG[mm.name], rng, mm.name);
      // Fake Out always flinches; First Impression shares its effect (first turn only) but skips the flinch (BS_158_FakeOut)
      const flinchP = mm.eff === 31 ? ec : (mm.eff === FAKE_OUT && mm.name === 'Fake Out' ? 100 : mm.name === 'Upper Hand' ? 100 : 0) + (['King\'s Rock', 'Razor Fang'].includes(itemName(user)) && mm.eff !== 31 ? 10 : 0);
      if (flinchP && !target.movedThisTurn && target.ability !== 'Inner Focus' && roll(rng, chanceOf(flinchP))) { target.flinch = true; }
      if ((mm.eff === 76 || mm.name === 'Axe Kick') && roll(rng, chanceOf(ec || 100))) confuse(st, target, rng, mm.name);
      if (HIT_DROP[mm.eff] && roll(rng, chanceOf(ec || 100))) applyBoosts(st, target, { [HIT_DROP[mm.eff]]: mm.name === 'Acid Spray' || mm.name === 'Lumina Crash' ? -2 : rr.strike1 && (ec || 100) >= 100 ? -2 : -1 }, 'foe');
    }
    // binding moves hold the target for 4-5 turns (7 with Grip Claw), hurting it each turn; trapping moves keep it in
    if (mm.eff === BIND && mm.name !== 'Salt Cure' && !target.bound && !target.fainted) {
      target.bound = { side: user.side, idx: user.idx, name: mm.name, frac: itemName(user) === 'Binding Band' ? 6 : 8,
        left: itemName(user) === 'Grip Claw' ? 7 : (rng.expected ? 4 : 4 + Math.floor(rng() * 2)) };
      log(st, `${target.name} is caught in ${mm.name}`);
    }
    if (mm.eff === MEAN_LOOK && !target.fainted && !target.trappedBy && !hasType(target, 'Ghost')) {
      target.trappedBy = { side: user.side, idx: user.idx };
      if (mm.name === 'Jaw Lock' && !user.trappedBy && !hasType(user, 'Ghost')) user.trappedBy = { side: target.side, idx: target.idx };
      log(st, `${target.name} can't escape now`);
    }
    // forced switch on the target (Dragon Tail, Circle Throw)
    if (mm.eff === 28 && bench(st, tside).length && target.ability !== 'Suction Cups') {
      switchIn(st, tside, forcedPick(st, tside, target.slot, rng), rng, 'forced out', target.slot);
    }
    return { dealt, hit: true, strikes };
  }

  const shieldedBySub = (user, target, mm) => !!target.sub && target !== user && !mm.sound && user.ability !== 'Infiltrator';
  function statusMove(st, user, target, mm, rng, bounced) {
    const n = mm.name, e = mm.eff;
    const foeTargeted = (!(e in EFFECT_BOOST) && !SETUP[n] && ![HEAL_HALF, HEAL_WEATHER, 37, PROTECT_EFF, HAZARD, 35, 65, 136, 137, 115, 164, 228, 239, 98, 97, 153, 124, 79, 142, 109, 176, 180, 235, 177, FOCUS_ENERGY, BIDE, WISH, PERISH,
      174, 181, 226, 162, 102, 184, 46, 129].includes(e) && !(e === 193 && n === 'Refresh') && n !== 'Laser Focus'
      && n !== 'Healing Wish' && n !== 'Lunar Dance') || n === 'Strength Sap' || n === 'Parting Shot' || n === 'Leech Seed';
    if (foeTargeted && target && target.protect) { log(st, `${target.name} protects itself`); return; }
    const mold = ['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(user.ability);
    if (foeTargeted && target && target !== user && target.ability === 'Good as Gold' && !mold) { log(st, `It doesn't affect ${target.name} (Good as Gold)`); return; }
    if (foeTargeted && target && target !== user && target.ability === 'Magic Bounce' && !mold && !bounced && !target.fainted) {
      log(st, `${target.name} bounced the ${n} back`); return statusMove(st, target, user, mm, rng, true);
    }
    const FO = user.forced || {};
    if (foeTargeted && target && !target.fainted && FO.o !== 'hit' && (FO.o === 'miss' || !roll(rng, hitChance(st, user, target, mm)))) {
      log(st, `${user.name}'s ${n} misses`, 'miss', user);
      st.events.push({ turn: st.turn, type: 'outcome', side: user.side, key: user.key, o: 'miss' });
      return;
    }
    if (foeTargeted && target && !target.fainted && abilityStops(user, target, mm)) {   // (v136)
      if (absorbsType(target.ability, mm.type)) absorbIt(st, target); else log(st, `It doesn't affect ${target.name} (${target.ability})`);
      return;
    }
    if (foeTargeted && target && user.ability === 'Prankster' && hasType(target, 'Dark')) { log(st, 'It does not affect Dark types'); return; }
    if (n === 'Stockpile') { if ((user.stockpile || 0) >= 3) { log(st, 'But it failed'); return; } user.stockpile = (user.stockpile || 0) + 1; }
    if (n === 'Defense Curl') user.curled = true;   // Rollout and Ice Ball hit twice as hard after it
    if (SETUP[n] || EFFECT_BOOST[e]) {
      let b = SETUP[n] || EFFECT_BOOST[e];
      if (n === 'Growth' && /Sun/.test(st.weather || '')) b = { atk: 2, spa: 2 };
      if (n === 'Fillet Away' || n === 'Clangorous Soul') { const c = n === 'Fillet Away' ? 2 : 3; if (user.hp <= user.maxHp / c) { log(st, 'But it failed'); return; } hurt(st, user, Math.floor(user.maxHp / c), n); }
      applyBoosts(st, user, b);
      if (n === 'Tidy Up') for (const s2 of ['p', 'a']) st[s2].hazards = { sr: 0, spikes: 0, tspikes: 0, web: 0 };   // (v85) and it tidies away the hazards on both sides
      if (n === 'Shell Smash' && itemName(user) === 'White Herb') { user.boosts.def = Math.max(0, user.boosts.def); user.boosts.spd = Math.max(0, user.boosts.spd); consume(user); }
      return;
    }
    // ---- moves this simulator runs by name (their effect scripts single them out, or the effect is theirs alone) ----
    const tgtOk = target && !target.fainted;
    const noItemMove = it => !it || /ite$| Z$|ium Z$/.test(itemName({ item: it }) || '');   // Mega Stones and Z-Crystals stay put
    switch (n) {
      case 'Endure': {
        const p = Math.pow(1 / 3, user.protectStreak);
        if (roll(rng, p)) { user.endure = true; user.protectStreak++; log(st, `${user.name} braced itself`); } else { user.protectStreak = 0; log(st, 'But it failed'); }
        return;
      }
      case 'Gravity': if (st.gravity) { log(st, 'But it failed'); return; }
        st.gravity = 5; for (const s2 of ['p', 'a']) for (const x of actives(st, s2)) { x.gravityGrounded = true; if (x.invulnKind === 'air') { x.charging = null; x.invuln = false; x.invulnKind = null; } x.magnetRise = 0; }
        log(st, 'Gravity intensified'); return;
      case 'Magic Room': st.magicRoom = st.magicRoom ? 0 : 5; log(st, st.magicRoom ? 'It created a bizarre area in which held items lose their effects' : 'Magic Room wore off'); return;
      case 'Wonder Room': st.wonderRoom = st.wonderRoom ? 0 : 5; log(st, st.wonderRoom ? 'It created a bizarre area in which Defense and Sp. Def are swapped' : 'Wonder Room wore off'); return;
      case 'Lucky Chant': if (st[user.side].luckyChant) { log(st, 'But it failed'); return; } st[user.side].luckyChant = 5; log(st, 'The Lucky Chant shields your team from critical hits'); return;
      case 'Magnet Rise': if (user.magnetRise || user.grounded || user.ingrain || st.gravity) { log(st, 'But it failed'); return; } user.magnetRise = 5; log(st, `${user.name} levitated with electromagnetism`); return;
      case 'Mist': if (st[user.side].mist) { log(st, 'But it failed'); return; } st[user.side].mist = 5; log(st, 'Your team became shrouded in mist'); return;
      case 'Charge': user.charged = 2; applyBoosts(st, user, { spd: 1 }); log(st, `${user.name} began charging power`); return;
      case 'Ingrain': if (user.ingrain) { log(st, 'But it failed'); return; } user.ingrain = true; log(st, `${user.name} planted its roots`); return;
      case 'Aqua Ring': if (user.aquaRing) { log(st, 'But it failed'); return; } user.aquaRing = true; log(st, `${user.name} surrounded itself with a veil of water`); return;
      case 'Laser Focus': user.laserFocus = true; log(st, `${user.name} concentrated intensely`); return;
      case 'Lock-On': case 'Mind Reader': if (tgtOk) { user.lockOn = target.key; log(st, `${user.name} took aim at ${target.name}`); } return;
      case 'Minimize': user.minimized = true; break;   // (the evasion comes from its boost below)
      case 'Recycle': if (user.item || !user.lastItem) { log(st, 'But it failed'); return; } user.item = user.lastItem; user.lastItem = null; log(st, `${user.name} found its ${itemName(user)}`); return;
      case 'Refresh': if (!/psn|tox|par|brn|frz/.test(user.status || '')) { log(st, 'But it failed'); return; }   // frostbite too (CFRU's FROSTBITE)
        user.status = ''; user.toxic = 0; log(st, `${user.name}'s status returned to normal`); return;   // (v136) this line had slipped into the comment, and it cured the whole team like Heal Bell
      case 'Heal Bell': case 'Aromatherapy': for (const x of st[user.side].team) if (!x.fainted && x.status) { x.status = ''; x.sleep = 0; } log(st, 'Your team was cured of status problems'); return;
      case 'Life Dew': case 'Jungle Healing': case 'Lunar Blessing':
        for (const x of actives(st, user.side)) { heal(st, x, x.maxHp / 4, n); if (n !== 'Life Dew' && x.status) { x.status = ''; x.sleep = 0; } }
        return;
      case 'Purify':
        if (!tgtOk || !target.status) { log(st, 'But it failed'); return; }
        target.status = ''; target.sleep = 0; heal(st, user, user.maxHp / 2, n); return;
      case 'Swallow': {
        const k = user.stockpile || 0;
        if (!k) { log(st, 'But it failed'); return; }
        heal(st, user, user.maxHp * [0, 0.25, 0.5, 1][k], n);
        applyBoosts(st, user, { def: -k, spd: -k }); user.stockpile = 0; return;
      }
      case 'Pain Split': {
        if (!tgtOk) return;
        const avg = Math.floor((user.hp + target.hp) / 2);
        user.hp = Math.min(user.maxHp, avg); target.hp = Math.min(target.maxHp, avg);
        log(st, 'The battlers shared their pain'); return;
      }
      case 'Psych Up': if (tgtOk) { user.boosts = Object.assign({}, target.boosts); log(st, `${user.name} copied ${target.name}'s stat changes`); } return;
      case 'Topsy-Turvy': if (tgtOk) { for (const k of Object.keys(target.boosts)) target.boosts[k] = -target.boosts[k]; log(st, `${target.name}'s stat changes were reversed`); } return;
      case 'Tickle': if (tgtOk && shieldedBySub(user, target, mm)) { log(st, 'But it failed'); return; } if (tgtOk) applyBoosts(st, target, { atk: -1, def: -1 }, 'foe'); return;
      case 'Heal Block': if (tgtOk && !target.healBlock) { target.healBlock = 5; log(st, `${target.name} was prevented from healing`); } return;
      case 'Nightmare': if (tgtOk && target.status === 'slp' && !target.nightmare) { target.nightmare = true; log(st, `${target.name} began having a nightmare`); } else log(st, 'But it failed'); return;
      case 'Psycho Shift':
        if (!user.status || !tgtOk || target.status || !canStatus(st, target, user.status, n, user)) { log(st, 'But it failed'); return; }
        inflict(st, target, user.status, rng, n); user.status = ''; user.sleep = 0; return;
      case 'Soak': case 'Magic Powder':
        if (!tgtOk) return;
        target.types = [n === 'Soak' ? 'Water' : 'Psychic']; target.typesChanged = true; log(st, `${target.name} turned into the ${target.types[0]} type`); return;
      case "Forest's Curse": case 'Trick-or-Treat': {
        if (!tgtOk) return;
        const t = n === 'Trick-or-Treat' ? 'Ghost' : 'Grass';
        if (!target.types.includes(t)) { target.types = target.types.slice(0, 2).concat(t); target.typesChanged = true; log(st, `${t} type was added to ${target.name}`); }
        return;
      }
      case 'Reflect Type': if (tgtOk) { user.types = target.types.slice(); user.typesChanged = true; log(st, `${user.name} became the same type as ${target.name}`); } return;
      case 'Role Play': case 'Skill Swap': case 'Worry Seed': case 'Gastro Acid': case 'Entrainment': case 'Simple Beam': {
        if (!tgtOk || NO_ABILITY_CHANGE.has(target.ability) || (n !== 'Worry Seed' && n !== 'Gastro Acid' && n !== 'Simple Beam' && NO_ABILITY_CHANGE.has(user.ability))) { log(st, 'But it failed'); return; }
        const keep = m => { if (m.abilityOrig == null) m.abilityOrig = m.ability; };
        if (n === 'Role Play') { keep(user); user.ability = target.ability; }
        else if (n === 'Skill Swap') { keep(user); keep(target); const a = user.ability; user.ability = target.ability; target.ability = a; }
        else if (n === 'Worry Seed') { keep(target); target.ability = 'Insomnia'; if (target.status === 'slp') { target.status = ''; target.sleep = 0; } }
        else if (n === 'Gastro Acid') { keep(target); target.ability = ''; }
        else if (n === 'Entrainment') { keep(target); target.ability = user.ability; }
        else { keep(target); target.ability = 'Simple'; }
        log(st, `${n}: abilities changed`); return;
      }
      case 'Trick': case 'Switcheroo': case 'Bestow': {
        if (!tgtOk || target.ability === 'Sticky Hold') { log(st, 'But it failed'); return; }
        if (n === 'Bestow') { if (!user.item || target.item || noItemMove(user.item)) { log(st, 'But it failed'); return; } target.item = user.item; user.item = null; log(st, `${target.name} received ${itemName(target)}`); return; }
        if ((!user.item && !target.item) || (user.item && noItemMove(user.item)) || (target.item && noItemMove(target.item))) { log(st, 'But it failed'); return; }
        const a = user.item; user.item = target.item; target.item = a;
        user.choiceMove = null; target.choiceMove = null; if (!user.rampage) user.lock = null; if (!target.rampage) target.lock = null;   // a new Choice item locks from the next move
        log(st, `${user.name} switched items with ${target.name}`); return;
      }
      case 'Transform': {
        if (!tgtOk || user.orig || target.orig || target.sub) { log(st, 'But it failed'); return; }
        transform(st, user, target); return;
      }
      case 'Defog': {
        if (tgtOk) applyBoosts(st, target, { eva: -1 }, 'foe');
        for (const s2 of ['p', 'a']) st[s2].hazards = { sr: 0, spikes: 0, tspikes: 0, web: 0 };
        st[other(user.side)].screens = { reflect: 0, light: 0, veil: 0 }; st[other(user.side)].safeguard = 0; st[other(user.side)].mist = 0;
        if (st.terrain) { st.terrain = null; st.terrainTurns = 0; }
        log(st, 'Defog blows away the hazards and screens'); return;
      }
      case 'Court Change': {
        const a = st.p, b = st.a;
        for (const k of ['hazards', 'screens', 'tailwind', 'safeguard', 'mist', 'luckyChant', 'sea', 'swamp', 'rainbow']) { const t = a[k]; a[k] = b[k]; b[k] = t; }
        log(st, 'The effects on each side of the field were swapped'); return;
      }
      case 'Electric Terrain': case 'Grassy Terrain': case 'Misty Terrain': case 'Psychic Terrain': {
        const t = n.split(' ')[0];
        if (st.terrain === t) { log(st, 'But it failed'); return; }
        setTerrain(st, t, user); log(st, `The battlefield became ${t} Terrain`); return;
      }
      case 'Aurora Veil': if (!/Hail|Snow/.test(st.weather || '')) { log(st, 'But it failed'); return; } break;
      default: break;
    }
    switch (e) {
      case 142: if (n === 'Belly Drum') { if (user.hp <= user.maxHp / 2) { log(st, 'But it failed'); return; } hurt(st, user, Math.floor(user.maxHp / 2), n); user.boosts.atk = 6; log(st, `${user.name} maxes its Attack`); } else { hurt(st, user, Math.floor(user.maxHp / 2), n); applyBoosts(st, user, SETUP[n] || { atk: 2, spa: 2, spe: 2 }); } return;
      case 109: if (hasType(user, 'Ghost')) {   // (v136) half its own max HP to put a curse on the foe: a quarter of its HP every turn. No cost when it fails
          const t = target && target !== user ? target : actives(st, other(user.side))[0];
          if (!t || t.fainted || t.cursed || t.invuln || shieldedBySub(user, t, mm)) { log(st, 'But it failed'); return; }
          t.cursed = true; log(st, `${user.name} cut its own HP and laid a curse on ${t.name}`);
          hurt(st, user, Math.max(1, Math.floor(user.maxHp / 2)), 'Curse');
        } else applyBoosts(st, user, { atk: 1, def: 1, spe: -1 }); return;
      case HEAL_HALF: heal(st, user, user.maxHp / 2, n); return;
      case HEAL_WEATHER: { const w = wx(st) || ''; heal(st, user, user.maxHp * (/Sun/.test(w) ? 2 / 3 : w ? 1 / 4 : 1 / 2), n); return; }
      case 37: if (user.hp === user.maxHp) { log(st, 'But it failed'); return; } user.hp = user.maxHp; user.status = 'slp'; user.sleep = 2; log(st, `${user.name} sleeps and restores its HP`); return;
      case PROTECT_EFF: {
        if (n === 'Mat Block' && !user.firstTurn) { log(st, 'But it failed'); return; }
        if (n === 'Wide Guard' || n === 'Quick Guard') {
          st[user.side][n === 'Wide Guard' ? 'wideGuard' : 'quickGuard'] = true; log(st, `${n} protects ${user.side === 'p' ? 'your' : 'their'} side`); return;
        }
        const p = Math.pow(1 / 3, user.protectStreak);
        if (roll(rng, p)) { user.protect = true; user.protectKind = n; user.protectStreak++; log(st, `${user.name} protects itself`); }
        else { user.protectStreak = 0; log(st, 'But it failed'); }
        return;
      }
      case HAZARD: {
        // Magic Bounce sends hazards back to the side that laid them
        const bouncer = !bounced && actives(st, other(user.side)).find(x => x.ability === 'Magic Bounce');
        if (bouncer) log(st, `${bouncer.name} bounced the ${n} back`);
        const hz = st[bouncer ? user.side : other(user.side)].hazards;
        if ((n === 'Stealth Rock' && hz.sr) || (n === 'Spikes' && hz.spikes >= 3) || (n === 'Toxic Spikes' && hz.tspikes >= 2) || (n === 'Sticky Web' && hz.web)) { log(st, 'But it failed'); return; }
        if (n === 'Stealth Rock') hz.sr = 1; else if (n === 'Spikes') hz.spikes = Math.min(3, hz.spikes + 1);
        else if (n === 'Toxic Spikes') hz.tspikes = Math.min(2, hz.tspikes + 1); else if (n === 'Sticky Web') hz.web = 1;
        log(st, `${n} is laid on ${user.side === 'a' ? 'your' : 'their'} side`); return;
      }
      case 35: st[user.side].screens.light = itemName(user) === 'Light Clay' ? 8 : 5; log(st, 'Light Screen goes up'); return;
      case 65: if (n === 'Aurora Veil') st[user.side].screens.veil = itemName(user) === 'Light Clay' ? 8 : 5; else st[user.side].screens.reflect = itemName(user) === 'Light Clay' ? 8 : 5; log(st, `${n} goes up`); return;
      case 136: setWeather(st, 'Rain', user); return;
      case 137: setWeather(st, 'Sun', user); return;
      case 115: setWeather(st, 'Sand', user); return;
      case 164: setWeather(st, 'Snow', user); return;
      case 228: if (n !== 'Trick Room') { log(st, `${n} has no effect here`); return; }
        st.trickRoom = st.trickRoom ? 0 : 5; log(st, st.trickRoom ? 'The dimensions are twisted (Trick Room)' : 'Trick Room ends'); return;
      case 239: if (n !== 'Tailwind') return;
        if (st[user.side].tailwind) { log(st, 'But it failed'); return; }
        st[user.side].tailwind = 4; log(st, 'A tailwind blows');
        // (v84) Wind Rider: a Pokémon on that side whose ability it is gets +1 Attack when the tailwind starts
        for (const x of actives(st, user.side)) if (x.ability === 'Wind Rider' && !x.fainted) applyBoosts(st, x, { atk: 1 }, 'Wind Rider');
        return;
      case 98:
        // (v136) it fails the turn after it worked (the game's DestinyBondCounters)
        if (user.bondTurn && user.bondTurn === st.turn - 1) { log(st, 'But it failed'); return; }
        user.bondTurn = st.turn; user.destinyBond = true; log(st, `${user.name} is trying to take its foe down with it`); return;
      case 124: st[user.side].safeguard = 5; return;
      case 79: if (user.hp > user.maxHp / 4 && !user.sub) { hurt(st, user, Math.floor(user.maxHp / 4), 'Substitute'); user.sub = Math.floor(user.maxHp / 4); } return;
      case 25: for (const s of ['p', 'a']) for (const x of actives(st, s)) x.boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 }; return;
      case 172: if (st.size > 1) { user.redirect = n; log(st, `${user.name} becomes the center of attention`); } return;
      case 176: { const ally = actives(st, user.side).find(m => m !== user); if (ally) { ally.helped = true; log(st, `${user.name} is ready to help ${ally.name}`); } return; }
      case TELEPORT:
        if (n === 'Chilly Reception') setWeather(st, 'Snow', user);   // snow first, then out
        if (bench(st, user.side).length) pivot(st, user.side, rng, user.slot);
        return;
      case PIVOT:
        if (n === 'Parting Shot' && target && !target.fainted) applyBoosts(st, target, { atk: -1, spa: -1 }, 'foe');
        if (n === 'Shed Tail') { if (user.hp <= user.maxHp / 2 || !bench(st, user.side).length) { log(st, 'But it failed'); return; } hurt(st, user, Math.ceil(user.maxHp / 2), 'Shed Tail'); }
        if (bench(st, user.side).length) pivot(st, user.side, rng, user.slot, n);
        return;
      case WISH: {
        const w = st[user.side].wish || {};
        if (w[user.slot]) { log(st, 'But it failed'); return; }
        st[user.side].wish = Object.assign({}, w, { [user.slot]: { left: 2, hp: Math.max(1, Math.floor(user.maxHp / 2)), name: user.name } });
        log(st, `${user.name} made a wish`, 'wish', user); return;
      }
      case PERISH: {
        let heard = 0;
        for (const s2 of ['p', 'a']) for (const x of actives(st, s2)) if (x.perish == null && x.ability !== 'Soundproof') { x.perish = 3; heard++; }
        if (!heard) { log(st, 'But it failed'); return; }
        log(st, 'All Pokémon that heard the song will faint in three turns', 'perish', user); return;
      }
      case MEMENTO:
        if (n === 'Healing Wish' || n === 'Lunar Dance') {
          if (!bench(st, user.side).length) { log(st, 'But it failed'); return; }
          st[user.side].healWish = Object.assign({}, st[user.side].healWish, { [user.slot]: n });
          faint(st, user, n); return;
        }
        if (n === 'Memento') { if (target && !target.fainted) applyBoosts(st, target, { atk: -2, spa: -2 }, 'foe'); faint(st, user, n); return; }
        break;
      case 175: if (target && !target.fainted) { if (target.taunt || target.ability === 'Oblivious' || itemName(target) === 'Mental Herb') log(st, 'But it failed'); else { target.taunt = 3; log(st, `${target.name} fell for the taunt`); } } return;
      case 90: if (target && !target.fainted) { if (!target.lastMove || target.encore || !target.moves.includes(target.lastMove)) log(st, 'But it failed'); else { target.encore = 3; target.encoreMove = target.lastMove; target.lock = null; log(st, `${target.name} must repeat ${meta(target.lastMove).name}`); } } return;
      case 49: if (target && !target.fainted) confuse(st, target, rng, n); return;
      case FOCUS_ENERGY: if (user.focus) log(st, 'But it failed'); else { user.focus = true; log(st, `${user.name} is getting pumped`); } return;
      case MEAN_LOOK:
        if (!target || target.fainted || target.trappedBy || hasType(target, 'Ghost')) { log(st, 'But it failed'); return; }
        target.trappedBy = { side: user.side, idx: user.idx }; if (n === 'Octolock') target.octolock = true;
        log(st, `${target.name} can't escape now`); return;
      case DISABLE:
        if (!target || target.fainted || target.disabled || !target.lastMove || itemName(target) === 'Mental Herb') { log(st, 'But it failed'); return; }
        target.disabled = target.lastMove; target.disableTurns = 4;
        if (target.lock === target.lastMove && !target.rampage) target.lock = null;
        log(st, `${target.name}'s ${meta(target.lastMove).name} was disabled`); return;
      case TORMENT:
        if (!target || target.fainted || target.torment || itemName(target) === 'Mental Herb') { log(st, 'But it failed'); return; }
        target.torment = true; log(st, `${target.name} was subjected to torment`); return;
      case 118: if (target && !target.fainted) { applyBoosts(st, target, { atk: 2 }, 'foe'); confuse(st, target, rng, n); } return;
      case 166: if (target && !target.fainted) { applyBoosts(st, target, { spa: 1 }, 'foe'); confuse(st, target, rng, n); } return;
      case 28: if (target && !target.fainted && bench(st, target.side).length && target.ability !== 'Suction Cups') switchIn(st, target.side, forcedPick(st, target.side, target.slot, rng), rng, 'forced out', target.slot); return;
      default: break;
    }
    if (!target || target.fainted) return;
    // (v136) a Substitute keeps stat drops and Leech Seed off (sound moves and Infiltrator get through)
    if ((EFFECT_DROP[e] || e === 84 || n === 'Leech Seed' || n === 'Strength Sap') && shieldedBySub(user, target, mm)) { log(st, 'But it failed'); return; }
    if (n === 'Strength Sap') { const atk = Math.floor(E.rawStats(target.spec).atk * STAGE(target.boosts.atk)); heal(st, user, atk, n); applyBoosts(st, target, { atk: -1 }, 'foe'); return; }
    if (e === 84 || n === 'Leech Seed') { if (!hasType(target, 'Grass') && !target.seeded) { target.seeded = true; target.seededBy = { side: user.side, slot: user.slot }; log(st, `${target.name} is seeded`); } return; }
    if (e === 187) { if (!target.status && !target.yawn && canStatus(st, target, 'slp', n, user)) { target.yawn = 2; log(st, `${target.name} grows drowsy`); } return; }
    const statusMoves = { 1: 'slp', 33: 'tox', 66: 'psn', 67: 'par', 167: 'brn' };
    if (statusMoves[e]) {
      if (canStatus(st, target, statusMoves[e], n, user)) inflict(st, target, statusMoves[e], rng, n, user);
      else log(st, 'But it failed');
      return;
    }
    if (EFFECT_DROP[e]) { applyBoosts(st, target, EFFECT_DROP[e], 'foe'); return; }
    // anything else (Celebrate, Helping Hand, Assist, Trick, ...) has no effect we model
  }

  /** Transform (and Imposter): the target's species, stats, moves, types, ability and stat changes, its own HP. */
  function transform(st, user, target) {
    user.orig = { spec: user.spec, moves: user.moves, types: user.types, ability: user.ability, typesChanged: !!user.typesChanged };
    user.spec = Object.assign({}, target.spec, { key: user.spec.key, label: user.spec.label });
    user.moves = target.moves.slice();
    user.types = target.types.slice(); user.typesChanged = false;
    user.ability = target.ability;
    user.boosts = Object.assign({}, target.boosts);
    user.choiceMove = null;
    log(st, `${user.name} transformed into ${target.name}`);
  }
  function confuse(st, target, rng, why) {
    if (target.confused || target.fainted || target.ability === 'Own Tempo' || (st.terrain === 'Misty' && grounded(target)) || target.sub) return;
    target.confused = rng.expected ? 3 : 2 + Math.floor(rng() * 4);
    log(st, `${target.name} becomes confused (${why})`);
    const it = itemName(target);
    if (it === 'Persim Berry' || it === 'Lum Berry') { consume(target); target.confused = 0; log(st, `${target.name}'s ${it} cures its confusion`); }
  }
  /** HP a Pokemon loses to entry hazards when it switches in on `side`. */
  function hazardDamage(st, side, m) {
    const hz = st[side].hazards;
    if (itemName(m) === 'Heavy-Duty Boots' || m.ability === 'Magic Guard') return 0;
    let d = 0;
    if (hz.sr && E.typeEff('Rock', m.types) > 0) d += Math.max(1, Math.floor(m.maxHp * 0.125 * E.typeEff('Rock', m.types)));
    if (hz.spikes && grounded(m)) d += Math.max(1, Math.floor(m.maxHp * [0, 1 / 8, 1 / 6, 1 / 4][hz.spikes]));
    return d;
  }
  const Z_TYPES = { Normalium: 'Normal', Firium: 'Fire', Waterium: 'Water', Electrium: 'Electric', Grassium: 'Grass', Icium: 'Ice',
    Fightinium: 'Fighting', Poisonium: 'Poison', Groundium: 'Ground', Flyinium: 'Flying', Psychium: 'Psychic', Buginium: 'Bug', Rockium: 'Rock',
    Ghostium: 'Ghost', Dragonium: 'Dragon', Darkinium: 'Dark', Steelium: 'Steel', Fairium: 'Fairy' };
  /** The Z-Move a battler could use with this move right now: 'type' (a typed Z-crystal), 'evoboost' (Eevium Z with Last Resort) or null. */
  function zKind(st, m, moveId) {
    if (st[m.side].zUsed) return null;
    const it = itemName(m) || '';
    const mm = meta(moveId);
    if (it === 'Eevium Z' && mm.name === 'Last Resort' && /^Eevee/.test(E.sp(m.spec.s).n)) return 'evoboost';
    const t = Z_TYPES[(it.match(/^(\w+) Z$/) || [])[1]];
    return t && mm.cat !== 'X' && mm.type === t && (E.mv(moveId) || {}).z ? 'type' : null;
  }
  /** Mega Evolution: the battler's stone matches one of its Mega forms (from the ROM's evolution table). */
  function megaTarget(m) {
    const list = (D.mega || {})[m.spec.s];
    if (!list) return null;
    const mv = m.moves || m.spec.mv || [];
    const hit = list.find(([item, to, need]) => (item && m.item && item === m.item)
      || (!item && need && mv.includes(need) && meta(need).name === 'Dragon Ascent' && !/ium Z$/.test(itemName(m) || ''))   // Rayquaza
      || (!item && need && need === m.item && /ium Z$/.test(itemName(m) || '')));                                               // Ultra Burst
    return hit ? hit[1] : null;
  }
  /** (v103, off) The battle as it will stand once side's active has Mega Evolved (it does as it attacks this turn), or null
   *  when it won't: no Mega Stone, or its side has used its Mega Evolution (an Ultra Burst isn't counted). A copy: what
   *  the Mega's ability does on entry (weather, Intimidate) lands in the copy only. */
  function megaAhead(st, side) {
    const m = act(st, side);
    if (!m || m.fainted || st[side].megaUsed || /ium Z$/.test(itemName(m) || '') || !megaTarget(m)) return null;
    const c = cloneState(st);
    megaEvolve(c, side, act(c, side));
    c.log = []; c.events = [];
    return c;
  }
  function megaEvolve(st, side, m) {
    m = m || act(st, side);
    const to = megaTarget(m);
    const ultra = /ium Z$/.test(itemName(m) || '');
    if (!to || (st[side].megaUsed && !ultra) || (ultra && m.ultra)) return;
    const s = E.sp(to);
    if (!s) return;
    if (ultra) m.ultra = true; else st[side].megaUsed = true;
    let ab = formAbility(m, to);
    if (m.side === 'p') ab = E.hardcoreAbility(ab, to);   // Hardcore changes some of your abilities, Mega forms included
    m.spec = Object.assign({}, m.spec, { s: to, ab });
    m.types = s.t.slice(); m.ability = ab;
    log(st, `${m.name} Mega Evolves into ${s.n}!`, 'mega', m);
    m.name = s.n;
    st.events.push({ turn: st.turn, type: 'mega', side, key: m.key, to });
    abilityOnEntry(st, side, m);
  }
  /** A move that switches the user out. Baton Pass hands its stat changes, Substitute, confusion, Focus Energy, Leech Seed
   *  and perish count to the Pokemon coming in; Shed Tail hands over a Substitute (a quarter of its max HP). */
  function pivot(st, side, rng, slot, how) {
    const pol = st.policies[side];
    const out = act(st, side, slot || 0);
    const idx = ownPick(st, side, slot, () => pol.replace(st, side, rng, 'pivot', slot || 0));
    if (idx == null || st[side].slots.includes(idx)) return;
    if (out && how === 'Baton Pass') st.passOn = { side, baton: { boosts: Object.assign({}, out.boosts), sub: out.sub || 0, confused: out.confused || 0, focus: !!out.focus, seeded: !!out.seeded, seededBy: out.seededBy || null, perish: out.perish != null ? out.perish : null,
      ingrain: !!out.ingrain, aquaRing: !!out.aquaRing, magnetRise: out.magnetRise || 0, healBlock: out.healBlock || 0, lockOn: out.lockOn || null, cursed: !!out.cursed } };
    if (out && how === 'Shed Tail') st.passOn = { side, sub: Math.floor(out.maxHp / 4) };
    switchIn(st, side, idx, rng, 'pivot', slot || 0);
    st.passOn = null;
  }
  const NO_ABILITY_CHANGE = new Set(['Mummy', 'Lingering Aroma', 'Battle Bond', 'Comatose', 'Disguise', 'Multitype', 'Power Construct', 'RKS System', 'Schooling', 'Shields Down', 'Stance Change', 'Ice Face', 'Zen Mode']);
  /** The target's ability answering a hit that did damage (the engine's ABILITYEFFECT_MOVE_END list; Sand Spit and the
   *  Paldea abilities as their games have them). Contact punishment (Rough Skin, Static, ...) is handled before this. */
  function onHitAbility(st, user, target, moveId, mm, type, dealt, crit, rng, strikes) {
    const a = target.ability;
    if (!a || user === target) return;
    const up = b => applyBoosts(st, target, b), each = b => { for (let k = 0; k < (strikes || 1); k++) up(b); };   // each: once a strike
    const alive = !target.fainted;
    const halved = alive && target.hp < target.maxHp / 2 && target.hp + dealt > target.maxHp / 2;   // this hit took it below half
    switch (a) {
      case 'Sand Spit': if (st.weather !== 'Sand') { log(st, `${target.name}'s Sand Spit`); setWeather(st, 'Sand', target); } break;
      case 'Seed Sower': if (st.terrain !== 'Grassy') { log(st, `${target.name}'s Seed Sower turns the ground into grass`); setTerrain(st, 'Grassy', target); } break;
      case 'Toxic Debris':
        if (mm.cat === 'P' && st[user.side].hazards.tspikes < 2) { st[user.side].hazards.tspikes++; log(st, `Poison spikes were scattered on ${user.side === 'p' ? 'your' : 'their'} side (${target.name}'s Toxic Debris)`); }
        break;
      case 'Weak Armor': if (alive && mm.cat === 'P') each({ def: -1, spe: 2 }); break;
      case 'Stamina': if (alive) each({ def: 1 }); break;
      case 'Water Compaction': if (alive && type === 'Water') each({ def: 2 }); break;
      case 'Steam Engine': if (alive && (type === 'Water' || type === 'Fire')) each({ spe: 6 }); break;
      case 'Justified': if (alive && type === 'Dark') each({ atk: 1 }); break;
      case 'Rattled': if (alive && ['Dark', 'Bug', 'Ghost'].includes(type)) each({ spe: 1 }); break;
      case 'Thermal Exchange': if (alive && type === 'Fire') each({ atk: 1 }); break;
      case 'Electromorphosis': if (alive) { target.charged = 2; log(st, `${target.name} is charged (Electromorphosis)`); } break;
      case 'Wind Power': if (alive && E.D.moveLists && (E.D.moveLists.wind || []).includes(moveId)) { target.charged = 2; log(st, `${target.name} is charged (Wind Power)`); } break;
      case 'Anger Point': if (alive && crit && target.boosts.atk < 6) { target.boosts.atk = 6; log(st, `${target.name}'s Anger Point maxed its Attack`); } break;
      case 'Berserk': if (halved && !sheerOn(user, moveId)) up({ spa: 1 }); break;
      case 'Anger Shell': if (halved) up({ atk: 1, spa: 1, spe: 1, def: -1, spd: -1 }); break;
      case 'Cotton Down':
        for (const x of actives(st, 'p').concat(actives(st, 'a'))) if (x !== target) applyBoosts(st, x, { spe: -1 }, 'foe');
        break;
      case 'Cursed Body':
        if (!user.fainted && mm.eff !== FUTURE && !user.disabled && roll(rng, 1 / 3)) { user.disabled = moveId; user.disableTurns = 4; log(st, `${user.name}'s ${mm.name} was disabled by ${target.name}'s Cursed Body`); }
        break;
      case 'Mummy': case 'Lingering Aroma':
        if (mm.contact && !user.fainted && !NO_ABILITY_CHANGE.has(user.ability)) { user.ability = a; log(st, `${user.name}'s ability became ${a}`); }
        break;
      case 'Wandering Spirit':
        if (mm.contact && !NO_ABILITY_CHANGE.has(user.ability) && user.ability !== a) { target.ability = user.ability; user.ability = a; log(st, `${user.name} and ${target.name} swapped abilities`); }
        break;
      case 'Perish Body':
        if (mm.contact) { let n = 0; for (const x of [user, target]) if (!x.fainted && x.perish == null) { x.perish = 3; n++; } if (n) log(st, 'Both Pokémon will faint in three turns (Perish Body)', 'perish', target); }
        break;
      case 'Aftermath': if (target.fainted && mm.contact && !user.fainted && user.ability !== 'Magic Guard') hurt(st, user, Math.max(1, Math.floor(user.maxHp / 4)), 'Aftermath'); break;
      case 'Innards Out': if (target.fainted && !user.fainted && user.ability !== 'Magic Guard') hurt(st, user, Math.max(1, dealt), 'Innards Out'); break;
      default: break;
    }
  }
  /** Who a Roar, Whirlwind, Dragon Tail or Circle Throw drags in: one of the bench at random (a live battle can say who). */
  function forcedPick(st, side, slot, rng) {
    const opts = bench(st, side);
    const pol = st.policies && st.policies[side];
    const said = pol && pol.forced ? pol.forced(st, side, slot) : null;
    if (said != null && opts.includes(st[side].team[said])) return said;
    return st[side].team.indexOf(opts[rng.expected ? 0 : Math.floor(rng() * opts.length)]);
  }
  /** Future Sight / Doom Desire: set up the hit on the target's spot (fails if one is already coming there). */
  function futureAttack(st, user, target, moveId, mm) {
    const fut = st[target.side].future || {};
    if (fut[target.slot]) { log(st, 'But it failed'); return; }
    st[target.side].future = Object.assign({}, fut, { [target.slot]: { left: 3, side: user.side, key: user.key, move: moveId, name: user.name } });
    log(st, mm.name === 'Doom Desire' ? `${user.name} chose Doom Desire as its destiny` : `${user.name} foresaw an attack`, 'future', user);
  }
  /** End of turn: Future Sight and Doom Desire come down, then wishes come true (the engine's ET_Future_Sight, ET_Wish).
   *  The counters run down even with no one in the spot; the hit or the heal goes to whoever is there when they run out. */
  function delayedEffects(st, rng) {
    for (const side of ['p', 'a']) {
      const fut = st[side].future;
      if (!fut) continue;
      const next = {};
      for (const [slot, f] of Object.entries(fut)) {
        if (f.left > 1) { next[slot] = Object.assign({}, f, { left: f.left - 1 }); continue; }
        const t = act(st, side, +slot);
        if (t && !t.fainted) futureHit(st, f, t, rng);
      }
      st[side].future = next;
    }
    for (const side of ['p', 'a']) {
      const ws = st[side].wish;
      if (!ws) continue;
      const next = {};
      for (const [slot, w] of Object.entries(ws)) {
        if (w.left > 1) { next[slot] = Object.assign({}, w, { left: w.left - 1 }); continue; }
        const t = act(st, side, +slot);
        if (t && !t.fainted && t.hp < t.maxHp) { log(st, `${w.name}'s wish came true`, 'wish', t); heal(st, t, w.hp, 'Wish'); }
      }
      st[side].wish = next;
    }
  }
  /** The delayed hit itself: worked out now, from the user as it is now (with its stat changes if it's still out). */
  function futureHit(st, f, t, rng) {
    const src = st[f.side].team.find(x => x.key === f.key);
    if (!src) return;
    const spec = specNow(src);
    if (!isActive(st, src)) spec.boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    log(st, `${t.name} took the ${meta(f.move).name} attack`, 'future', t);
    const rr = E.rawRolls(spec, specNow(t), f.move, Object.assign({}, fieldOpts(st, t.side)));
    const rolls = (rr && rr.rolls) || [];
    let dmg = rolls.length ? rolls[rollIndex(rng, f.side, rolls.length)] : 0;
    if (!dmg) { log(st, `It doesn't affect ${t.name}`); return; }
    if (t.hp === t.maxHp && dmg >= t.hp && (sturdyHolds(src, t, f.move) || itemName(t) === 'Focus Sash')) {
      dmg = t.hp - 1;
      if (itemName(t) === 'Focus Sash') consume(t);
    }
    const dealt = Math.min(t.hp, dmg);
    t.hp -= dealt;
    if (st.opts.record) log(st, `${t.name} loses ${Math.round(100 * dealt / t.maxHp)}% (${Math.round(100 * t.hp / t.maxHp)}% left)`, 'dmg', t);
    if (t.hp <= 0) faint(st, t, meta(f.move).name);
    else berryCheck(st, t);
  }

  // ---------------- end of turn ----------------
  function endOfTurn(st, rng) {
    const w = wx(st);
    const field = actives(st, 'p').concat(actives(st, 'a')).sort((x, y) => speed(st, y) - speed(st, x));
    // the engine's order: weather damage for everyone, then Future Sight and Wish, then each battler's own effects
    for (const m of field) {
      if (m && !m.fainted && w === 'Sand' && !['Rock', 'Ground', 'Steel'].some(t => hasType(m, t)) && !['Sand Veil', 'Sand Rush', 'Sand Force', 'Overcoat', 'Magic Guard'].includes(m.ability) && itemName(m) !== 'Safety Goggles')
        hurt(st, m, Math.max(1, Math.floor(m.maxHp / 16)), 'sandstorm');
    }
    delayedEffects(st, rng);
    for (const m of field) {
      if (!m || m.fainted) continue;
      const side = m.side;
      const it = itemName(m);
      if (it === 'Leftovers') heal(st, m, m.maxHp / 16, 'Leftovers');
      if (it === 'Black Sludge') { if (hasType(m, 'Poison')) heal(st, m, m.maxHp / 16, 'Black Sludge'); else hurt(st, m, Math.max(1, Math.floor(m.maxHp / 8)), 'Black Sludge'); }
      if (m.ability === 'Self Sufficient') heal(st, m, m.maxHp / 16, 'Self Sufficient');
      if ((m.ability === 'Rain Dish' && w === 'Rain') || (m.ability === 'Ice Body' && w === 'Snow')) heal(st, m, m.maxHp / 16, m.ability);
      if (m.ability === 'Dry Skin' && w === 'Rain') heal(st, m, m.maxHp / 8, 'Dry Skin');
      if (m.ability === 'Dry Skin' && w === 'Sun') hurt(st, m, Math.max(1, Math.floor(m.maxHp / 8)), 'Dry Skin');
      if (st.terrain === 'Grassy' && grounded(m)) heal(st, m, m.maxHp / 16, 'Grassy Terrain');
      if (m.fainted) continue;
      if (m.seeded) { const by = m.seededBy ? act(st, m.seededBy.side, m.seededBy.slot) : actives(st, other(side))[0]; const d = hurt(st, m, Math.max(1, Math.floor(m.maxHp / 8)), 'Leech Seed'); if (by && !by.fainted) heal(st, by, d, 'Leech Seed'); }
      if (m.fainted) continue;
      if (m.ability !== 'Magic Guard') {
        if (m.status === 'brn') hurt(st, m, Math.max(1, Math.floor(m.maxHp / 16)), 'burn');
        else if (m.status === 'frz') hurt(st, m, Math.max(1, Math.floor(m.maxHp / 16)), 'frostbite');
        else if (m.status === 'psn') { if (m.ability === 'Poison Heal') heal(st, m, m.maxHp / 8, 'Poison Heal'); else hurt(st, m, Math.max(1, Math.floor(m.maxHp / 8)), 'poison'); }
        else if (m.status === 'tox') { m.toxic++; if (m.ability === 'Poison Heal') heal(st, m, m.maxHp / 8, 'Poison Heal'); else hurt(st, m, Math.max(1, Math.floor(m.maxHp * m.toxic / 16)), 'toxic'); }
      }
      if (m.fainted) continue;
      if (m.bound) {
        const b = m.bound, by = st[b.side].team[b.idx];
        if (!by || by.fainted || !isActive(st, by)) m.bound = null;
        else {
          if (m.ability !== 'Magic Guard' && !(b.last && b.left <= 1)) hurt(st, m, Math.max(1, Math.floor(m.maxHp / b.frac)), b.name);
          if (m.bound && --m.bound.left <= 0) { m.bound = null; if (!m.fainted) log(st, `${m.name} is freed from ${b.name}`); }
        }
      }
      if (m.fainted) continue;
      if (m.status === 'slp' && m.ability !== 'Magic Guard' && actives(st, other(side)).some(x => x.ability === 'Bad Dreams')) hurt(st, m, Math.max(1, Math.floor(m.maxHp / 8)), 'Bad Dreams');
      if (m.fainted) continue;
      if (m.status && ((m.ability === 'Shed Skin' && roll(rng, 1 / 3)) || (m.ability === 'Hydration' && /Rain/.test(w || '')))) { m.status = ''; m.sleep = 0; m.toxic = 0; log(st, `${m.name}'s ${m.ability} cured its status`, 'cure', m); }
      if (m.saltCure && m.ability !== 'Magic Guard') hurt(st, m, Math.max(1, Math.floor(m.maxHp / (hasType(m, 'Water') || hasType(m, 'Steel') ? 4 : 8))), 'Salt Cure');
      if (m.fainted) continue;
      if (st[m.side].sea && !hasType(m, 'Fire') && m.ability !== 'Magic Guard') hurt(st, m, Math.max(1, Math.floor(m.maxHp / 8)), 'the sea of fire');
      if (m.cursed && m.ability !== 'Magic Guard') hurt(st, m, Math.max(1, Math.floor(m.maxHp / 4)), 'the curse');   // (v136)
      if (m.fainted) continue;
      if (m.nightmare) { if (m.status !== 'slp') m.nightmare = false; else if (m.ability !== 'Magic Guard') hurt(st, m, Math.max(1, Math.floor(m.maxHp / 4)), 'Nightmare'); }
      if (m.fainted) continue;
      const root = itemName(m) === 'Big Root' ? 1.3 : 1;
      if (m.aquaRing) heal(st, m, m.maxHp / 16 * root, 'Aqua Ring');
      if (m.ingrain) heal(st, m, m.maxHp / 16 * root, 'Ingrain');
      if (m.octolock && m.trappedBy) applyBoosts(st, m, { def: -1, spd: -1 }, 'foe');
      if (m.disabled && --m.disableTurns <= 0) { m.disabled = null; log(st, `${m.name}'s move is no longer disabled`); }
      if (m.yawn) { m.yawn--; if (m.yawn === 0 && !m.status) inflict(st, m, 'slp', rng, 'Yawn'); }
      if (m.perish != null) {   // the count shows, then drops; at 0 it knocks out
        if (m.perish <= 0) { m.perish = null; log(st, `${m.name}'s perish count fell to 0`, 'perish', m); faint(st, m, 'Perish Song'); continue; }
        log(st, `${m.name}'s perish count fell to ${m.perish}`, 'perish', m); m.perish--;
      }
      if (m.ability === 'Speed Boost' && m.firstTurn !== 2) applyBoosts(st, m, { spe: 1 });
      if (!m.status && it === 'Flame Orb' && !hasType(m, 'Fire')) inflict(st, m, 'brn', rng, 'Flame Orb');
      if (!m.status && it === 'Toxic Orb' && !hasType(m, 'Poison') && !hasType(m, 'Steel')) inflict(st, m, 'tox', rng, 'Toxic Orb');
      berryCheck(st, m);
    }
    if (st.weather && !st.primal && --st.weatherTurns <= 0) { log(st, 'The weather clears'); st.weather = null; }
    if (st.terrain && --st.terrainTurns <= 0) st.terrain = null;
    if (st.trickRoom) st.trickRoom--;
    if (st.gravity && --st.gravity <= 0) { st.gravity = 0; for (const s2 of ['p', 'a']) for (const x of st[s2].team) x.gravityGrounded = false; log(st, 'Gravity returned to normal'); }
    if (st.magicRoom) st.magicRoom--;
    if (st.wonderRoom) st.wonderRoom--;
    for (const side of ['p', 'a']) {
      const sd = st[side];
      for (const k of ['reflect', 'light', 'veil']) if (sd.screens[k]) sd.screens[k]--;
      if (sd.tailwind) sd.tailwind--;
      for (const k of ['sea', 'swamp', 'rainbow']) if (sd[k]) sd[k]--;
      if (sd.safeguard) sd.safeguard--;
      if (sd.luckyChant) sd.luckyChant--;
      if (sd.mist) sd.mist--;
      for (const x of actives(st, side)) {
        if (x.magnetRise && --x.magnetRise === 0) log(st, `${x.name}'s electromagnetism wore off`);
        if (x.throatChop) x.throatChop--;
        if (x.healBlock && --x.healBlock === 0) log(st, `${x.name}'s Heal Block wore off`);
        if (x.charged) x.charged--;   // (v169) only time ends it, not an Electric move (seen in the game: Bellibolt, hit and used Discharge, hit twice as hard the next turn too)
      }
      sd.wideGuard = false; sd.quickGuard = false;
      for (const m of sd.team) { m.flinch = false; m.hitThisTurn = false; m.hitPhysicalThisTurn = false; if (!m.protect && !m.endure) m.protectStreak = 0; m.protect = false; m.endure = false; m.movedThisTurn = false; m.redirect = null; m.helped = false; m.plannedAction = null; }
      for (const cur of actives(st, side)) {
        if (cur.taunt && --cur.taunt === 0) log(st, `${cur.name}'s taunt wears off`);
        if (cur.encore && --cur.encore === 0) { cur.encoreMove = null; log(st, `${cur.name}'s encore ends`); }
        cur.firstTurn = cur.firstTurn === 2 ? 1 : false;
      }
    }
  }

  // ---------------- one turn ----------------
  function usable(m, st) {
    if (m.charging) return [m.charging];
    if (m.rampage && m.lock) return [m.lock];
    if (m.encore && m.encoreMove && m.moves.includes(m.encoreMove)) return [m.encoreMove];
    let mv = m.moves.slice();
    if (m.taunt) mv = mv.filter(id => meta(id).cat !== 'X');
    if (m.disabled) mv = mv.filter(id => id !== m.disabled);
    if (m.torment && m.lastMove) mv = mv.filter(id => id !== m.lastMove);
    if (m.lock && mv.includes(m.lock)) return [m.lock];
    if (itemName(m) === 'Assault Vest') mv = mv.filter(id => meta(id).cat !== 'X');
    if (!m.firstTurn) mv = mv.filter(id => meta(id).eff !== FAKE_OUT);
    if (m.status !== 'slp') mv = mv.filter(id => meta(id).name !== 'Sleep Talk' && meta(id).name !== 'Snore');
    if (m.throatChop) mv = mv.filter(id => !meta(id).sound);
    if (m.healBlock) mv = mv.filter(id => { const x = meta(id); return !(x.cat === 'X' && (x.eff === HEAL_HALF || x.eff === HEAL_WEATHER || x.eff === 37 || x.eff === WISH)); });
    if (st && st.gravity) mv = mv.filter(id => !ROM_GRAVITY_BANNED.has(id));
    // (Dec 14) a move with no PP left can't be picked (the game's PP, read live: m.ppLeft)
    if (m.ppLeft) { const left = mv.filter(id => m.ppLeft[id] !== 0); if (left.length) mv = left; }
    return mv.length ? mv : m.moves.slice(0, 1);
  }
  /** (v162) Future Sight or Doom Desire at someone it is already coming down on: it fails for certain. */
  const failsNow = (st, foe, id) => meta(id).eff === FUTURE && !!(foe && st[foe.side].future && st[foe.side].future[foe.slot]);
  /** (Dec 14) Assist calls a random move from the rest of its team. The moves it can call, and the stand-in a plan uses:
   *  the one that hits `target` hardest (the worst case), or the first if none of them hurts. */
  function assistPool(st, user) {
    const pool = [];
    for (const m2 of st[user.side].team) if (m2 !== user) for (const id of m2.moves) if (!ASSIST_BANNED.has(meta(id).name) && !pool.includes(id)) pool.push(id);
    return pool;
  }
  function assistStandIn(st, user, target) {
    const pool = assistPool(st, user);
    if (!pool.length) return 0;
    let best = pool[0], top = -1;
    if (target) {
      const su = specNow(user), stg = specNow(target);
      for (const id of pool) {
        if (meta(id).cat === 'X') continue;
        const rr = E.rawRolls(su, stg, id, { weather: wx(st) });
        if (!rr || !rr.rolls.length) continue;
        const mean = rr.rolls.reduce((a, b) => a + b, 0) / rr.rolls.length;
        if (mean > top) { top = mean; best = id; }
      }
    }
    return best;
  }
  /** The moves a plan should fear from `m` against `target`: its usable moves, Assist swapped for the worst move it can
   *  call (a race that saw only "Assist" saw no attack at all). */
  function threatMoves(st, m, target) {
    const mv = usable(m, st);
    if (!mv.some(id => meta(id).name === 'Assist')) return mv;
    const out = [];
    for (const id of mv) {
      const x = meta(id).name === 'Assist' ? assistStandIn(st, m, target) : id;
      if (x && !out.includes(x)) out.push(x);
    }
    return out.length ? out : mv;
  }
  const resolveTarget = (st, t) => (t && t.side ? act(st, t.side, t.slot || 0) : null);
  /** The risk of a one-on-one race (E.matchup) once the foe is paralyzed, asleep, confused or poisoned: it gets the
   *  same number of chances to hit (hitsTaken) and needs as many hits to knock you out (toKOme), but some chances are
   *  lost: a paralyzed foe acts 3 turns in 4, a sleeping one loses 1 to 3 turns, a confused one hurts itself 1 time in 3
   *  for about three turns. A race you lose either way stays lost. */
  function comb(n, k) { let c = 1; for (let i = 1; i <= k; i++) c = c * (n - k + i) / i; return c; }
  function atLeast(n, p, u) { if (u <= 0) return 1; if (u > n) return 0; let s = 0; for (let k = u; k <= n; k++) s += comb(n, k) * Math.pow(p, k) * Math.pow(1 - p, n - k); return s; }
  function statusRisk(mu, kind) {
    const n = Math.min(20, mu.hitsTaken), u = mu.toKOme;
    if (!kind || !isFinite(n) || !isFinite(u) || n <= 0) return kind === 'tox' ? mu.risk * 0.9 : mu.risk;
    const near = left => (left >= u ? 1 : mu.risk * left / n);   // fewer chances: less risk from rolls and crits too
    if (kind === 'par') return n >= u ? atLeast(n, 0.75, u) : mu.risk * 0.75;
    if (kind === 'slp') return [1, 2, 3].reduce((r, t) => r + near(Math.max(0, n - t)), 0) / 3;
    if (kind === 'conf') { const c = Math.min(n, 3); let r = 0; for (let k = 0; k <= c; k++) r += comb(c, k) * Math.pow(2 / 3, k) * Math.pow(1 / 3, c - k) * near(k + n - c); return r; }
    if (kind === 'tox') return mu.risk * 0.9;
    if (kind === 'psn' || kind === 'brn') return mu.risk * 0.97;
    return mu.risk;
  }
  /** What a status move does when it works: boosts for you (self), drops for the target (foe), a status, confusion,
   *  healing. null for a damaging move or one the Coach doesn't value (Splash, Teleport and the like). */
  function statusEffect(id) {
    const mm = meta(id);
    if (!mm || mm.cat !== 'X') return null;
    const n = mm.name, e = mm.eff, out = {};
    if (SETUP[n] || EFFECT_BOOST[e]) out.self = SETUP[n] || EFFECT_BOOST[e];
    else if (EFFECT_DROP[e]) out.foe = EFFECT_DROP[e];
    const stt = { 1: 'slp', 67: 'par', 167: 'brn', 33: 'tox', 66: 'psn' }[e];
    if (stt) out.status = stt;
    if (e === 49) out.conf = true;
    if (e === 118) { out.conf = true; out.foe = { atk: 2 }; }
    if (e === 166) { out.conf = true; out.foe = { spa: 1 }; }
    if (e === HEAL_HALF || e === HEAL_WEATHER) out.heal = 0.5;
    if (!Object.keys(out).length) return null;
    out.acc = out.self || out.heal ? 1 : mm.acc ? mm.acc / 100 : 1;
    return out;
  }
  /** What a move can do to its target this turn that stops it moving: par, slp, conf, flinch (and brn, psn, tox, and frz:
   *  frostbite, which doesn't stop it). */
  function mayCause(user, moveId) {
    const mm = meta(moveId), e = mm.eff, out = new Set();
    if (mm.cat === 'X') {
      const sm = { 1: 'slp', 33: 'tox', 66: 'psn', 67: 'par', 167: 'brn' }[e];
      if (sm) out.add(sm);
      if (e === 49 || e === 118 || e === 166) out.add('conf');
      return out;
    }
    if (sheerOn(user, moveId)) return out;
    const sb = { 2: 'psn', 4: 'brn', 5: 'frz', 6: 'par', 209: 'tox' }[e];
    if (sb) out.add(sb);
    if (e === 152 && mm.name === 'Thunder') out.add('par');
    if (e === 36) for (const s of mm.name === 'Dire Claw' ? ['psn', 'par', 'slp'] : ['brn', 'par', 'frz']) out.add(s);
    if (e === 224) out.add('slp');
    if (FANG[mm.name]) out.add(FANG[mm.name]);
    if (e === 31 || (e === FAKE_OUT && mm.name === 'Fake Out') || ['King\'s Rock', 'Razor Fang'].includes(itemName(user))) out.add('flinch');
    if (e === 76 || mm.name === 'Axe Kick' || (e === 152 && mm.name === 'Hurricane')) out.add('conf');
    return out;
  }
  // (v133) Two different Pledge moves from the same side in one turn join: the first user waits, the second goes right after
  // it with one move of 150 power, and the field changes for 4 turns (from two logged fights, "The two moves are joined!"):
  // Fire + Grass a Fire move and a sea of fire (an eighth of their HP each turn, Fire types aside), Grass + Water a Grass
  // move and a swamp (a quarter of their Speed), Water + Fire a Water move and a rainbow (your side effects twice as often).
  const PLEDGE = { 'Fire Pledge': 1, 'Grass Pledge': 2, 'Water Pledge': 4 };
  const PLEDGE_JOIN = { 3: ['Fire Pledge', 'sea'], 6: ['Grass Pledge', 'swamp'], 5: ['Water Pledge', 'rainbow'] };
  let pledgeIds = null;
  const pledgeId = name => { if (!pledgeIds) { pledgeIds = {}; for (const m of E.D.moves) if (m && PLEDGE[m.f]) pledgeIds[m.f] = m.i; } return pledgeIds[name]; };
  /** The partner action a Pledge waits for, or null. */
  function pledgePair(st, order, i) {
    const o = order[i], mine = PLEDGE[meta(o.id).full || meta(o.id).name]; if (!mine || o.z) return null;
    const able = m => m && !m.fainted && isActive(st, m) && !(m.status === 'slp' && m.sleep > 0) && !m.flinch && !m.recharge;
    if (!able(o.user)) return null;
    const k = order.findIndex((x, j) => j > i && x.side === o.side && x.user !== o.user && !x.z && able(x.user) && PLEDGE[meta(x.id).full || meta(x.id).name] && PLEDGE[meta(x.id).full || meta(x.id).name] !== mine);
    return k < 0 ? null : { k, join: PLEDGE_JOIN[mine + PLEDGE[meta(order[k].id).full || meta(order[k].id).name]] };
  }
  function playTurn(st, rng) {
    st.turn++;
    const P = st.policies;
    // every battler on the field picks an action (doubles policies may pick both at once)
    const acts = [];
    for (const side of ['p', 'a']) {
      const pol = P[side];
      const mons = st[side].slots.map((i, slot) => ({ slot, m: st[side].team[i] })).filter(x => x.m && !x.m.fainted);
      const chosen = pol.chooseAll && st.size > 1 ? pol.chooseAll(st, side, rng) : mons.map(x => pol.choose(st, side, rng, false, false, x.slot));
      mons.forEach((x, k) => {
        const a = Object.assign({}, chosen[k] || { type: 'move', id: usable(x.m, st)[0] }, { slot: x.slot });
        x.m.plannedAction = a;
        acts.push({ side, slot: x.slot, user: x.m, a });
      });
    }
    const ev = { turn: st.turn, type: 'decide', acts: acts.map(x => ({ side: x.side, slot: x.slot, key: x.user.key, a: x.a, hp: x.user.hp / x.user.maxHp,
      tkey: x.a.target ? (act(st, x.a.target.side, x.a.target.slot) || {}).key || null : null, lk: lockInfo(x.user) })) };
    if (st.size === 1) {
      const pa = acts.find(x => x.side === 'p'), aa = acts.find(x => x.side === 'a');
      Object.assign(ev, { p: pa && pa.a, a: aa && aa.a, pm: pa && pa.user.key, am: aa && aa.user.key, php: pa ? pa.user.hp / pa.user.maxHp : 0, ahp: aa ? aa.user.hp / aa.user.maxHp : 0,
        plk: pa ? lockInfo(pa.user) : null });
    }
    st.events.push(ev);
    // switches go first; a foe that chose Pursuit hits the one leaving before it goes, at double power
    for (const x of acts.filter(y => y.a.type === 'switch').sort((y, z) => speed(st, z.user) - speed(st, y.user))) {
      const to = st[x.side].team[x.a.to];
      if (!to || to.fainted || st[x.side].slots.includes(x.a.to)) continue;
      for (const y of acts) {
        const leaving = act(st, x.side, x.slot);
        if (!leaving || leaving.fainted) break;
        if (y.side === x.side || y.a.type !== 'move' || y.done || meta(y.a.id).name !== 'Pursuit' || !isActive(st, y.user) || y.user.fainted) continue;
        y.done = true;
        log(st, `${y.user.name} goes after ${leaving.name} as it switches out`);
        useMove(st, y.side, y.a.id, rng, { user: y.user, slot: y.user.slot, target: leaving, bp: meta(y.a.id).power * 2, outcome: y.a.outcome, ko: y.a.ko, noKO: y.a.noKO });
      }
      const still = act(st, x.side, x.slot);
      if (!still || still.fainted) continue;      // knocked out on the way out: replaced at the end of the turn
      switchIn(st, x.side, x.a.to, rng, x.a.why || 'switch', x.slot);
    }
    for (const x of acts) if (x.a.type === 'move' && isActive(st, x.user) && megaTarget(x.user)) megaEvolve(st, x.side, x.user);
    const order = acts.filter(x => x.a.type === 'move' && !x.done).map(x => Object.assign({}, x, { id: x.a.id, z: !!x.a.z }));
    for (const o of order) { o.pri = priorityOf(st, o.user, o.id); o.spe = speed(st, o.user); o.r = rng.expected ? (o.side === 'a' ? 0 : 1) + o.slot / 10 : rng(); }
    // a live battle can say who moved first (singles): that beats the Speed the Coach assumed
    const first = st.size === 1 ? (order.find(o => o.a.first) || {}).side || null : null;
    order.sort((x, y) => (first && x.side !== y.side ? (x.side === first ? -1 : 1) : 0) || (y.pri - x.pri) || (st.trickRoom ? x.spe - y.spe : y.spe - x.spe) || (x.r - y.r));
    // Custap Berry: move first within the bracket at low HP
    if (!first) order.forEach((o, i) => {
      const m = o.user;
      if (itemName(m) === 'Custap Berry' && m.hp <= m.maxHp / 4 && i > 0 && order[0].pri === o.pri) { consume(m); order.splice(i, 1); order.unshift(o); log(st, `${m.name}'s Custap Berry lets it move first`); }
    });
    for (let i = 0; i < order.length; i++) {
      const o = order[i], m = o.user;
      if (!m || m.fainted || !isActive(st, m)) continue;
      const pair = st.size > 1 && !o.joined ? pledgePair(st, order, i) : null;
      if (pair) {
        log(st, `${m.name} is waiting for ${order[pair.k].user.name}'s move`);
        m.movedThisTurn = true;
        const next = order.splice(pair.k, 1)[0];
        order.splice(i + 1, 0, Object.assign(next, { joined: pair.join[1], id: pledgeId(pair.join[0]) }));
        continue;
      }
      const foeHP = o.joined ? actives(st, other(o.side)).map(x => [x, x.hp]) : null;
      useMove(st, o.side, o.id, rng, { user: m, slot: m.slot, target: resolveTarget(st, o.a.target), z: o.z && !!zKind(st, m, o.id), outcome: o.a.outcome, ko: o.a.ko, noKO: o.a.noKO, bp: o.joined ? 150 : undefined });
      if (foeHP && foeHP.some(([x, hp]) => x.hp < hp)) {
        const sd = st[o.joined === 'rainbow' ? o.side : other(o.side)];
        if (!sd[o.joined]) { sd[o.joined] = 4; log(st, o.joined === 'sea' ? 'A sea of fire surrounds the team' : o.joined === 'swamp' ? 'A swamp surrounds the team' : 'A rainbow appears'); }
      }
      if (!alive(st, 'p').length || !alive(st, 'a').length) break;
    }
    // the battle ends with the action that ends it (the game checks after each action: no end of turn)
    if (battleOver(st)) return;
    endOfTurn(st, rng);
    for (const side of ['p', 'a']) for (const x of actives(st, side)) if (x.swCooldown) x.swCooldown--;
    // replacements after faints (set mode: the player gets no free look before the boss sends its next Pokemon)
    // one that goes down to hazards as it comes in is replaced at once, until one stands or none are left
    for (const side of ['a', 'p']) {
      st[side].slots.forEach((_, slot) => {
        for (let k = 0; k < 6; k++) {
          const m = st[side].team[st[side].slots[slot]];
          if (!(m && m.fainted && bench(st, side).length)) break;
          const to = ownPick(st, side, slot, () => P[side].replace(st, side, rng, 'faint', slot));
          if (to == null || st[side].slots.includes(to) || st[side].team[to].fainted) break;
          switchIn(st, side, to, rng, 'replace', slot);
        }
      });
    }
    battleOver(st);
  }
  /** The game's checkteamslost (FireRed atk24, kept by CFRU outside the Battle Frontier): when both sides are out of
   *  Pokemon after the same action (recoil, Life Orb, Rocky Helmet, Rough Skin, Iron Barbs, Explosion, Destiny Bond,
   *  Perish Song, end-of-turn damage) the outcome is a draw, and a draw counts as a defeat: you white out. */
  function battleOver(st) {
    const p = alive(st, 'p').length, a = alive(st, 'a').length;
    if (p && a) return false;
    st.over = true;
    st.winner = p ? 'p' : 'a';
    if (!p && !a) { st.draw = true; log(st, 'Both sides are out of Pokemon at once: the game counts a draw as a loss'); }
    return true;
  }

  // ---------------- quick evaluation helpers ----------------
  // the rolls come from the engine's memory, so their average is worked out once
  const MEANS = new WeakMap();
  function rollMean(rolls) { let v = MEANS.get(rolls); if (v === undefined) { v = rolls.reduce((a, b) => a + b, 0) / rolls.length; MEANS.set(rolls, v); } return v; }
  function shareAt(rolls, hp) { let n = 0; for (let i = 0; i < rolls.length; i++) if (rolls[i] >= hp) n++; return n / rolls.length; }
  function bestDamage(st, from, to) {
    // expected and KO odds of each usable damaging move of `from` against `to`, right now
    const out = [];
    const fo = fieldOpts(st, to.side);
    const sf = Object.freeze(specNow(from)), stg = Object.freeze(specNow(to));   // (v134) frozen: their keys are built once
    for (const id of threatMoves(st, from, to)) {
      const mm = meta(id);
      if (mm.cat === 'X' && !E.isMetronome(id)) continue;   // (Metronome: the average of every move it can call)
      const hits = mm.multihit ? (from.ability === 'Skill Link' ? mm.multihit[1] : 3) : 0;
      const two = pairOpts(st, from, to, id);   // (v161)
      const rr = E.rawRolls(sf, stg, id, Object.assign({ hits }, fo, two));
      const acc = hitChance(st, from, to, mm);
      const mean = rollMean(rr.rolls);
      let ko = shareAt(rr.rolls, to.hp);
      // (Dec 14) a critical hit counts too: one at 9% HP or 35% dies to it more often than to the plain rolls
      const pc = E.isMetronome(id) ? 0 : E.critChanceOf(sf, stg, E.mv(id));
      if (pc > 0 && ko < 1) {
        const rc = E.rawRolls(sf, stg, id, Object.assign({ hits, crit: true }, fo, two));
        if (rc && rc.rolls.length) ko = (1 - pc) * ko + pc * shareAt(rc.rolls, to.hp);
      }
      // (v116) a two-hit move (Bonemerang, Double Kick: effect 44) gets through too, as a two-to-five-hit one does
      if (to.hp === to.maxHp && (sturdyHolds(from, to, id) || itemName(to) === 'Focus Sash') && !mm.multihit && mm.eff !== 44) ko = 0;
      if (to.sub && !mm.sound) ko = 0;
      out.push({ id, mean, frac: mean / to.maxHp, ko: ko * acc, acc, pri: priorityOf(st, from, id), eff: rr.eff });
    }
    return out;
  }
  const firstMover = (st, a, b, pa, pb) => (pa !== pb ? pa > pb : (st.trickRoom ? speed(st, a) < speed(st, b) : speed(st, a) > speed(st, b)));

  // ---------------- the boss AI (approximation) ----------------
  function aiPolicy(noise) {
    return {
      choose(st, side, rng) {
        const me = act(st, side), foe = act(st, other(side));
        const options = usable(me, st);
        if (options.length === 1 && (me.charging || me.rampage || me.lock || me.recharge)) return { type: 'move', id: options[0] };
        const dmg = bestDamage(st, me, foe);
        const foeDmg = bestDamage(st, foe, me);
        const foeBest = foeDmg.reduce((a, b) => (b.mean > a.mean ? b : a), { mean: 0, ko: 0, pri: 0 });
        const threatened = foeBest.ko >= 0.5 && firstMover(st, foe, me, foeBest.pri, 0);
        const canKO = dmg.filter(d => d.ko >= 0.5);
        let best = null, bestScore = -1e9;
        for (const id of options) {
          const mm = meta(id);
          let s = 0;
          if (mm.cat !== 'X') {
            const d = dmg.find(x => x.id === id) || { frac: 0, ko: 0, pri: 0 };
            s = Math.min(100, d.frac * 100);
            if (d.ko >= 0.5) s = 200 + d.ko * 20 + (d.pri > 0 && !firstMover(st, me, foe, 0, foeBest.pri) ? 30 : 0);
            if (mm.eff === FAKE_OUT && mm.name === 'Fake Out' && me.firstTurn) s = Math.max(s, 120);   // a free flinch (First Impression doesn't flinch)
            if (mm.eff === 7 && me.hp > me.maxHp / 2) s *= 0.3;
            if (mm.eff === PIVOT && threatened && bench(st, side).length) s += 25;
            if (mm.eff === SUCKER && !(foeDmg.length)) s *= 0.2;
          } else {
            const n = mm.name, e = mm.eff;
            const safe = foeBest.frac < 0.4 * (me.hp / me.maxHp);
            const raises = SETUP[n] || EFFECT_BOOST[e] || (e === 142 ? { atk: 6 } : null);
            const boosted = raises ? Math.min(...Object.entries(raises).filter(([, v]) => v > 0).map(([k]) => me.boosts[k])) : 6;
            const capped = (n === 'Stockpile' && (me.stockpile || 0) >= 3) || (e === 142 && me.hp <= me.maxHp / 2);
            if (raises) s = (!canKO.length && safe && boosted < 2 && !capped) ? 75 : (canKO.length || capped ? -50 : 5);
            else if ({ 1: 1, 67: 1, 167: 1, 33: 1, 66: 1 }[e]) {
              const stt = { 1: 'slp', 67: 'par', 167: 'brn', 33: 'tox', 66: 'psn' }[e];
              s = canStatus(st, foe, stt, n, me) && !canKO.length ? (stt === 'slp' ? 85 : 68) : -50;
              if (stt === 'brn' && foeDmg.every(d => meta(d.id).cat !== 'P')) s -= 30;
            } else if (e === 187) s = !foe.status && !foe.yawn && canStatus(st, foe, 'slp', n, me) ? 60 : -50;
            else if (e === HAZARD) {
              const hz = st[other(side)].hazards;
              const done = (n === 'Stealth Rock' && hz.sr) || (n === 'Spikes' && hz.spikes >= 3) || (n === 'Toxic Spikes' && hz.tspikes >= 2) || (n === 'Sticky Web' && hz.web);
              s = !done && bench(st, other(side)).length >= 1 && !canKO.length ? 72 : -50;
            } else if (e === HEAL_HALF || e === HEAL_WEATHER || n === 'Strength Sap') s = me.hp < me.maxHp * 0.5 ? 80 : me.hp < me.maxHp * 0.7 ? 35 : -50;
            else if (e === 37) s = me.hp < me.maxHp * 0.4 ? 70 : -50;
            else if (e === PROTECT_EFF) s = me.protectStreak ? -50 : (foe.status === 'tox' || foe.status === 'psn' || foe.status === 'brn' || foe.seeded ? 45 : 12);
            else if (e === 35 || e === 65) s = (n === 'Light Screen' ? st[side].screens.light : st[side].screens.reflect) ? -50 : 60;
            else if ([136, 137, 115, 164].includes(e)) s = 40;
            else if (e === 228) s = st.trickRoom ? -50 : (speed(st, me) < speed(st, foe) ? 65 : 10);
            else if (e === 239) s = st[side].tailwind ? -50 : 60;
            else if (e === 98) s = me.hp < me.maxHp / 3 && !firstMover(st, me, foe, 0, foeBest.pri) ? 80 : 5;
            else if (e === 84) s = !hasType(foe, 'Grass') && !foe.seeded ? 55 : -50;
            else if (e === PIVOT || e === TELEPORT) s = threatened && bench(st, side).length ? 70 : 5;
            else if (EFFECT_DROP[e]) s = 25;
            else s = 2;
          }
          s += noise && !rng.expected ? rng() * noise : 0;
          if (s > bestScore) { bestScore = s; best = id; }
        }
        return { type: 'move', id: best };
      },
      replace(st, side, rng) {
        // send in what matches up best against the player's active Pokemon
        const foe = act(st, other(side));
        let bestI = null, bestS = -1e9;
        st[side].team.forEach((m, i) => {
          if (m.fainted || st[side].slots.includes(i)) return;
          if (!foe || foe.fainted) { if (bestI == null) bestI = i; return; }
          const off = bestDamage(st, m, foe).reduce((a, b) => Math.max(a, Math.min(1, b.frac) * 100 + (b.ko >= 0.5 ? 50 : 0)), 0);
          const def = bestDamage(st, foe, m).reduce((a, b) => Math.max(a, Math.min(1, b.frac) * 100 + (b.ko >= 0.5 ? 50 : 0)), 0);
          const s = off - def + (speed(st, m) > speed(st, foe) ? 15 : 0);
          if (s > bestS) { bestS = s; bestI = i; }
        });
        return bestI;
      },
    };
  }

  // ---------------- the player's planner ----------------
  /** Analytic estimate of the chance `me` faints before knocking out `foe`, from the current battle state,
   *  if `me` keeps using `moveId` and `foe` keeps using its strongest move (via the engine's matchup). */
  /** (v102) The field for the planner's one-on-one races, from `side`'s point of view: the terrain and the screens up on
   *  each side. (The races left them out: Electric and Grassy Terrain's stronger hits, Grassy Glide going first and
   *  Reflect or Light Screen went unseen, while the battle itself has them.) */
  function muField(st, side) {
    const ds = s => { const sc = st[s] && st[s].screens; return sc && (sc.reflect || sc.light || sc.veil) ? { isReflect: !!sc.reflect, isLightScreen: !!sc.light, isAuroraVeil: !!sc.veil } : null; };
    return { terrain: st.terrain || null, mySide: ds(side), theirSide: ds(other(side)) };
  }
  function duelRisk(st, me, foe, moveId, mePct, foePct, nextTurn) {
    const ms = Object.assign(specNow(me), { mv: moveId ? [moveId] : me.moves, entry: false });
    if (mePct != null) ms.hpPct = mePct;
    const fs = Object.assign(specNow(foe), { mv: threatMoves(st, foe, me), entry: false });
    if (foePct != null) fs.hpPct = foePct;
    if (nextTurn) { sleepOn(ms); sleepOn(fs); }
    const mu = E.matchup(ms, fs, Object.assign({ weather: st.weather, entry: false }, muField(st, me.side)));
    return mu;
  }
  /** A spec as it'll be next turn for sleep: a turn slept through (or woken up), and Yawn's drowsiness turning into
   *  sleep (two turns: the one-to-three-turn sleep's average). */
  function sleepOn(spec) {
    if (spec.status === 'slp') {
      if (spec.sleepLeft > 0) spec.sleepLeft--; else { spec.status = ''; delete spec.sleepLeft; }
    } else if (spec.yawn === 1 && !spec.status && !SLEEP_IMMUNE.has(spec.ab)) { spec.status = 'slp'; spec.sleepLeft = 2; delete spec.yawn; }
    else if (spec.yawn > 1) spec.yawn--;
    return spec;
  }
  /** (v85) Whether a set-up move's boosts (self) fit the attacks this Pokemon has: Attack only with a physical attack,
   *  Sp. Atk only with a special one, Speed with any, Defense only with Body Press. */
  function sweepFits(m, self) {
    const cats = (m.moves || []).map(id => meta(id)).filter(x => x && x.cat !== 'X');
    const phys = cats.some(x => x.cat === 'P' && x.name !== 'Body Press' && x.name !== 'Foul Play'), spec = cats.some(x => x.cat === 'S');
    const up = k => (self[k] || 0) > 0;
    if (up('atk') && up('spa')) return phys || spec;
    if (up('atk')) return phys;
    if (up('spa')) return spec;
    if (up('def') && cats.some(x => x.name === 'Body Press')) return true;
    if (up('spe')) return cats.length > 0;
    return false;
  }
  /** The stage it had (before) in the main stat a set-up move raises: the attacking stat its attacks use (the higher of
   *  the two for a mixed set), else Speed or Defense. A stat that's already down (Leaf Storm, Draco Meteor) gets no sweep
   *  credit: switching out resets it. */
  function mainBoost(m, self, before) {
    const cats = (m.moves || []).map(id => meta(id)).filter(x => x && x.cat !== 'X');
    const keys = [];
    if ((self.atk || 0) > 0 && cats.some(x => x.cat === 'P')) keys.push('atk');
    if ((self.spa || 0) > 0 && cats.some(x => x.cat === 'S')) keys.push('spa');
    if (!keys.length) keys.push(['spe', 'def'].find(x => (self[x] || 0) > 0) || 'atk');
    return Math.max(...keys.map(k => (before || {})[k] || 0));
  }
  /** One of their Pokemon that undoes a set-up: Unaware, or Roar, Whirlwind, Dragon Tail, Circle Throw, Haze, Clear Smog or Encore. */
  const UNDO_EFF = new Set([28, 25, 222, 90]);
  const undoesSetup = b => b.ability === 'Unaware' || (b.moves || []).some(id => UNDO_EFF.has((meta(id) || {}).eff));
  /** (v102) What the boss is expected to do this turn (aiMove: its pick as the AI makes it) that stops a knockout with my
   *  move myId: a switch (my hit lands on whoever comes in); or, when its move comes before mine, Protect and the like,
   *  a heal, Substitute or Endure, a move that takes it out (U-turn, Volt Switch, Flip Turn, Parting Shot, Teleport,
   *  Baton Pass, Shed Tail), Fake Out on its first turn, a sleep move that can land, or a drop of the stat my move uses.
   *  Seen over some 21,000 battle turns: "sure" knockouts failed 60-96% of the time against each of these. Off by default
   *  (stopKO): leaning on the AI's guess this way lost a few battles on the bench (the guess isn't always what it does). */
  const STOP_PROTECT = new Set(['Protect', 'Detect', 'Spiky Shield', "King's Shield", 'Baneful Bunker', 'Obstruct', 'Silk Trap', 'Burning Bulwark', 'Max Guard']);
  const STOP_OUT = new Set(['Parting Shot', 'Baton Pass', 'Shed Tail']);
  const STOP_HEAL = new Set(['Roost', 'Strength Sap', 'Shore Up', 'Swallow', 'Substitute', 'Endure']);
  function koStopped(st, me, foe, aiMove, myId) {
    if (!aiMove) return false;
    if (aiMove.type === 'switch') return true;
    if (aiMove.type !== 'move' || !aiMove.id) return false;
    const fm = meta(aiMove.id);
    if (!fm || !firstMover(st, foe, me, priorityOf(st, foe, aiMove.id), priorityOf(st, me, myId))) return false;
    const n = fm.name, e = fm.eff;
    if (e === PROTECT_EFF || STOP_PROTECT.has(n)) return true;
    if (e === HEAL_HALF || e === HEAL_WEATHER || e === 37 || STOP_HEAL.has(n)) return true;
    if (e === PIVOT || e === TELEPORT || STOP_OUT.has(n)) return true;
    if (e === FAKE_OUT && n === 'Fake Out' && foe.firstTurn) return true;
    const fx = statusEffect(aiMove.id);
    if (fx && fx.status === 'slp' && !me.status && canStatus(st, me, 'slp', n, foe)) return true;
    const k = meta(myId).cat === 'P' ? 'atk' : 'spa';
    if (fx && fx.foe && (fx.foe[k] || 0) < 0 && !dropBlocked(me, k) && !abilityStops(foe, me, fm)) return true;
    return false;
  }
  /** (v102) A move that hits on a later turn: Dig, Fly, Dive, Bounce, Phantom Force and Shadow Force (a turn out of
   *  sight first), a charge turn (Sky Attack, Razor Wind, Meteor Beam, Solar Beam outside the sun, Electro Shot outside
   *  the rain; not with a Power Herb), and Future Sight or Doom Desire (two turns later). */
  function hitsLater(st, me, id) {
    const mm = meta(id), e = mm.eff;
    if (e === FUTURE) return true;
    if (me.charging) return false;
    if (e === SEMI_INV) return true;
    if (!(e === CHARGE || e === SOLAR || e === SKY_ATTACK || e === RAZOR_WIND || mm.name === 'Geomancy' || mm.name === 'Meteor Beam' || mm.name === 'Electro Shot')) return false;
    if (itemName(me) === 'Power Herb') return false;
    if (e === SOLAR && /Sun/.test(wx(st) || '')) return false;
    if (mm.name === 'Electro Shot' && /Rain/.test(wx(st) || '')) return false;
    return true;
  }
  function plannerPolicy(opts) {
    // (v102) hpWeight 0.15 -> 0.08 and statCost 0.01 -> 0.04 (the cost of a turn spent on a status or set-up move), set by
    // whole battles: the planner alone on the hard and medium fights of the player's logs and saved plans (never the four
    // late bosses), each change kept only when it helped on both halves of those fights (NOTES, v102). The other weights
    // are options so a test or a bench can move them: swCost (a switch), sacK (a sacrifice), seqK (fainting on the next
    // hit after coming in), healCost, koBonus (a sure knockout), bounceK (switching straight back). priKO, laterKO and
    // stopKO: v102's sure-knockout checks (see koStopped and hitsLater); stopKO is off.
    const o = Object.assign({ hpWeight: 0.08, hpLost: true, again: 0.1, chain: 0.08, feedSetup: 0.05, antiSetup: true, sweep: 0.5, sweepMax: 0.6, tspikes: [0, 0.05, 0.08], koFirst: true,
      stopKO: false, priKO: true, laterKO: true, swCost: 0.03, sacK: 0.35, seqK: 0.8, healCost: 0.02, statCost: 0.04, koBonus: 0.03, bounceK: 0.25, doomSwap: true, koReorder: false, megaAware: true, keepAnswer: 0, misread: 0.25, sameTurn: true }, opts || {});
    // koFirst: false turns off v92/v95's "a knockout that goes first beats a switch", so a test can compare the scoring
    // under it (hpLost and the rest) on its own. (v103) koReorder: v92's "a sure knockout always goes above a switch",
    // off: where it overruled the cost (0.3% of positions on 25 boss fights) the switch did better, 14 positions to 5
    // played out (NOTES, v103); the sure knockout keeps its bonus (koBonus) and the check still plays it out.
    // doomSwap: see bestIn. megaAware (v115, on): see evaluate. keepAnswer (v104, off): see answerBonus.
    // (v104, option keepAnswer) keep: what each of my Pokemon is worth on top of 1 as my only answer to one of their
    // Pokemon still to come (answerBonus), set for each evaluation; it weighs the risk to that Pokemon and its HP
    // (v130) Roar, Whirlwind, Dragon Tail and Circle Throw (out it goes, its boosts with it), Haze (everyone's boosts
    // back to zero), Taunt (its set-up move fails) and Encore (it repeats its set-up): never weighed before, so plans
    // never brought them and the card never said them. Silph Co. Giovanni ended three runs with a set-up sweep (Scale
    // Shot or Swords Dance Garchomp, Shell Smash Torterra) while the box had Roar, Taunt, Whirlwind and Haze to hand
    const ZERO_B = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 };
    const upOf = b => ['atk', 'spa', 'spe'].reduce((sum, k) => sum + Math.max(0, (b || {})[k] || 0), 0);
    const setupOf = a => { const fx = a && a.type === 'move' && a.id && meta(a.id).cat === 'X' && statusEffect(a.id); return fx && fx.self && upOf(fx.self) > 0 ? fx.self : null; };
    const bumpB = (b, d, n) => { const out = Object.assign({}, b); for (const [k, v] of Object.entries(d || {})) if (k in out) out[k] = Math.max(-6, Math.min(6, (out[k] || 0) + v * (n || 1))); return out; };
    const withB = (m, b, fn) => { const was = m.boosts; m.boosts = Object.assign({}, b); try { return fn(); } finally { m.boosts = was; } };
    /** The option for a move that undoes the foe's set-up, or null when it has none to undo (dealt: an attack's damage
     *  first, for Dragon Tail and Circle Throw). Its cost is the same kind as any move's: the risk to this Pokémon (the
     *  hit it takes this turn, then the duel with the boosts as the move leaves them) and the rest of my team's job. */
    function antiSetup(st, side, me, foe, id, mm, aiMove, dealt) {
      const e = mm.eff;
      const kind = e === 28 ? 'phaze' : e === 25 ? 'haze' : e === 175 ? 'taunt' : e === 90 ? 'encore' : null;
      if (!kind) return null;
      const coming = setupOf(aiMove), up = upOf(foe.boosts);
      const foeStatus = !!(aiMove && aiMove.type === 'move' && aiMove.id && meta(aiMove.id).cat === 'X');
      // only once it has boosts to lose: on a set-up only predicted, the AI's guess can be wrong (a fresh Torterra
      // expected to Shell Smash Wood Hammered the Roar user instead, and the Roar dragged in Garchomp)
      if ((kind === 'phaze' || kind === 'haze') && up < 1) return null;
      if (kind === 'phaze' && (!bench(st, foe.side).length || foe.ability === 'Suction Cups' || foe.trappedBy)) return null;
      if (kind === 'taunt' && (!coming || foe.taunt || foe.ability === 'Oblivious' || itemName(foe) === 'Mental Herb' || foe.sub)) return null;
      const lm = foe.lastMove;
      if (kind === 'encore' && (!lm || foe.encore || !setupOf({ type: 'move', id: lm }) || !(foe.moves || []).includes(lm) || itemName(foe) === 'Mental Herb')) return null;
      const meFirst = firstMover(st, me, foe, priorityOf(st, me, id), aiMove && aiMove.type === 'move' && aiMove.id ? priorityOf(st, foe, aiMove.id) : 0);
      if (kind === 'encore' && !meFirst) return null;   // it has to move after its set-up move, not before it
      const now = Object.assign({}, foe.boosts), after = coming ? bumpB(now, coming) : now;
      // the hit this turn, whatever the AI is expected to pick (its guess can be wrong): at its boosts as they are when
      // it hits (Haze first clears them). Encore: it repeats the set-up move it just used
      const hitB = kind === 'encore' ? null : kind === 'haze' && meFirst ? ZERO_B : now;
      let pFaint = 0, afterPct = 100 * me.hp / me.maxHp;
      if (hitB) {
        const hit = withB(foe, hitB, () => bestDamage(st, foe, me)).reduce((a, b) => (b.mean > a.mean ? b : a), { mean: 0, ko: 0 });
        pFaint = hit.ko; afterPct = Math.max(1, 100 * (me.hp - hit.mean) / me.maxHp);
        // Roar, Whirlwind and Dragon Tail go last: you take a boosted hit first, and it comes back later to set up
        // again, so only when you'd live two of its boosted hits (as the move planner has it since v87). In the Giovanni
        // tests a 75% Lapras roared a +2 Excadrill away and lost more often than its Ice Beam did
        if (kind === 'phaze' && priorityOf(st, me, id) < 0 && (hit.ko > 0.25 || 2 * hit.mean >= me.hp)) return null;
      }
      const foePct = Math.max(1, 100 * (foe.hp - (dealt || 0)) / foe.maxHp);
      let mu, clean;
      if (kind === 'phaze') {
        // a random one of their bench comes in, unboosted; the one sent out comes back later without its boosts
        const rows = bench(st, foe.side).map(b => duelRisk(st, me, b, null, afterPct, null, true));
        mu = { risk: rows.reduce((a, x) => a + x.risk, 0) / rows.length, hpLeftPct: rows.reduce((a, x) => a + x.hpLeftPct, 0) / rows.length };
        clean = withB(foe, ZERO_B, () => cleanup(st, side, foe, foePct, me));
      } else if (kind === 'haze') {
        mu = withB(foe, ZERO_B, () => withB(me, ZERO_B, () => duelRisk(st, me, foe, null, afterPct, null, true)));
        clean = withB(foe, ZERO_B, () => cleanup(st, side, foe, foePct, me));
      } else if (kind === 'taunt') {
        const b = meFirst ? now : after;   // faster: its set-up fails; slower: it gets this one, and no more
        mu = withB(foe, b, () => duelRisk(st, me, foe, null, afterPct, null, true));
        clean = withB(foe, b, () => cleanup(st, side, foe, foePct, me));
      } else {
        // Encore: three turns of the same set-up move, no hits; then it's boosted three times more
        const mine = bestDamage(st, me, foe).reduce((a, b) => (b.mean > a.mean ? b : a), { mean: 0 });
        const left = foe.hp - 3 * mine.mean;
        if (left <= 0) mu = { risk: 0, hpLeftPct: afterPct };
        else mu = withB(foe, bumpB(now, setupOf({ type: 'move', id: lm }), 3), () => duelRisk(st, me, foe, null, afterPct, Math.max(1, 100 * left / foe.maxHp), true));
        clean = withB(foe, bumpB(now, setupOf({ type: 'move', id: lm }), 3), () => cleanup(st, side, foe, Math.max(1, 100 * Math.max(1, left) / foe.maxHp), me));
      }
      if (!mu || !isFinite(mu.risk)) return null;
      const acc = mm.acc ? Math.min(100, mm.acc) / 100 : 1;
      let r = pFaint + (1 - pFaint) * mu.risk;
      r = r * acc + (1 - acc) * Math.min(1, pFaint * 2);
      let cost = r * (value(me) + clean) + hpCost(me, Math.min(afterPct, mu.hpLeftPct)) + (dealt ? 0 : o.statCost);
      if (kind === 'phaze') {
        // nobody has beaten it: it comes back later (without its boosts) and someone still has to. And if this one
        // faints first (Roar goes last), it never goes: it stays in with its boosts
        const kept = cleanup(st, side, foe, 100 * foe.hp / foe.maxHp, me);
        const go = (1 - pFaint) * acc;
        cost = (1 - go) * (value(me) + kept) + go * (mu.risk * value(me) + clean) + hpCost(me, Math.min(afterPct, mu.hpLeftPct)) + (dealt ? 0 : o.statCost);
        r = (1 - go) + go * mu.risk;
      }
      const note = kind === 'phaze' ? `sends ${foe.name} out${up ? ' and its boosts with it' : ''}` : kind === 'haze' ? 'clears every boost on the field'
        : kind === 'taunt' ? `${foe.name}'s set-up move fails${meFirst ? '' : ' after this one'}` : `${foe.name} must repeat its set-up move for 3 turns`;
      return { type: 'move', id, cost, risk: r, mu, label: `Use ${mm.name}`, anti: kind, note };
    }
    let keep = null;
    const keepOf = m => (keep && keep.get(m.side + ':' + m.key)) || 0;
    const value = m => (o.values && o.values[m.key] != null ? o.values[m.key] : 1) * (1 + keepOf(m));
    // (v101) learned: true for the learned chooser (CHOOSER), or a table of its own ({ names, w }) for testing
    const learned = o.learned === true ? CHOOSER : o.learned || null;
    // what a line costs in HP: what this Pokemon loses from where it is now. (Counting the HP it ends with instead
    // makes a switch to a healthy bench Pokemon look better than finishing a weakened foe, and the team bleeds HP
    // switching back and forth; hpLost: false keeps that old way for comparison.)
    const lost = o.hpLost === true ? 1 : +o.hpLost || 0;
    // it came in by a switch you chose last turn and hasn't moved yet: switching again hands the boss another free turn
    const justSwitched = (st, side, m) => !!(m.firstTurn && st.switchedTurn && st.switchedTurn[side] === m.enteredTurn);
    const hpCost = (m, endPct) => (1 + keepOf(m)) * o.hpWeight * (lost * 100 * m.hp / m.maxHp + (1 - lost) * 100 - endPct) / 100;
    // Toxic Spikes (`layers` of them) on my side: what the bench Pokemon they'd poison pay for it when they come in
    // later (o.tspikes: per Pokemon, for poison and for bad poison), counting no more of them than they have Pokemon left
    const tspikesCost = (st, side, layers, except) => {
      if (!layers || !o.tspikes) return 0;
      let n = 0;
      for (const b of bench(st, side)) if (b !== except && !b.status && toxicSpikesStatus(st, side, b, layers)) n++;
      return Math.min(n, st[other(side)].team.filter(m => !m.fainted).length) * (o.tspikes[Math.min(2, layers)] || 0);
    };
    // a physical hit on a Toxic Debris foe scatters a layer on my side
    const debrisCost = (st, side, foe, id) => {
      const layers = st[side].hazards.tspikes;
      if (!id || foe.ability !== 'Toxic Debris' || layers >= 2 || meta(id).cat !== 'P') return 0;
      return tspikesCost(st, side, layers + 1) - tspikesCost(st, side, layers);
    };
    // ...and any line that finishes it with a physical hit pays the same (a status move first only puts it off)
    const debrisOfDuel = (st, side, foe, mu) => (mu && mu.best && mu.best.move ? debrisCost(st, side, foe, mu.best.move.i) : 0);
    // a Pokemon coming in, as it'll be once its side's hazards have hit it (Stealth Rock, Spikes, Toxic Spikes' poison;
    // bad poison counts up again from the switch)
    const enteringSpec = (st, side, b, hpLeft) => {
      const hz = entryHazards(st, side, b);
      const out = Object.assign(specNow(b), { hpPct: Math.max(1, 100 * ((hpLeft != null ? hpLeft : b.hp) - hz.dmg) / b.maxHp), entry: true });
      if (hz.status) out.status = hz.status;
      if (out.status === 'tox') out.toxic = 0;
      return { spec: out, hz };
    };
    const memoDecisions = new WeakMap();
    function sig(st, side) {
      const parts = [st.weather || '', st.terrain || '', st.trickRoom ? 1 : 0];
      for (const s of ['p', 'a']) {
        const t = st[s];
        parts.push(t.active, JSON.stringify(t.hazards), t.screens.reflect ? 1 : 0, t.screens.light ? 1 : 0, t.screens.veil ? 1 : 0);
        // who just left (a switch straight back costs more), and whether the one out came in by a switch last turn
        const cur = t.team[t.active];
        parts.push((t.lastOut && st.turn - (t.lastOutTurn || 0) <= 2 ? t.lastOut : '') + (cur && justSwitched(st, s, cur) ? '!' : '')
          + (cur ? (cur.sub ? 's' : '') + (cur.destinyBond ? 'd' : '') + (cur.cursed ? 'c' : '') + (cur.flashFire ? 'f' : '') : ''));   // (v136)
        for (const m of t.team) parts.push(m.fainted ? 'x' : [Math.round(20 * m.hp / m.maxHp), m.status, STATS5.map(k => m.boosts[k]).join(''), m.item || 0, m.charging || 0, m.lock || 0].join(':'));
      }
      return side + parts.join('|');
    }
    // expected further losses if `foe` (at foePct) has to be handled by one of my bench Pokemon coming in for free
    function cleanup(st, side, foe, foePct, exclude) {
      let best = Infinity;
      for (const b of bench(st, side)) {
        if (b === exclude) continue;
        const fs = Object.assign(specNow(foe), { hpPct: foePct, mv: threatMoves(st, foe, b), entry: false });
        const bs = enteringSpec(st, side, b).spec;
        const mu = E.matchup(bs, fs, Object.assign({ weather: st.weather, entry: true }, muField(st, side)));
        best = Math.min(best, mu.risk * value(b) + hpCost(b, mu.hpLeftPct) + debrisOfDuel(st, side, foe, mu));
      }
      return best === Infinity ? 3 : best;   // nobody left: very bad
    }
    /** A move that locks me in (Rollout, Outrage, Uproar): play the locked turns out against the boss AI with the likeliest
     *  dice, adding up the chance that its attacks meanwhile knock me out (all rolls, crits and misses), then the duel from
     *  where that leaves me. Returns { risk, hpLeftPct, foePct, mu, turns } or null.
     *  (v146) The locked turns used to be played against one guess of their moves, so the card said 0 to 4% where another
     *  move of theirs took it down (a Phanpy held in Rollout: Roost was the guess, two Aerial Aces came). Being locked in is
     *  what makes a wrong guess dear: no switch, no other move. So each other move they could open with is played too, and
     *  counts by how often the guess is wrong (o.misread). */
    function lockLine(st, side, id) {
      // (Dec 13) a rampage lasts 2 or 3 turns (a coin flip): both are played and the worse one counts; then the
      // confusion it leaves, and the boss's Pokemon that could come in while I'm stuck (see lockDanger)
      const a = lockRun(st, side, id, false);
      if (!a) return null;
      const b = meta(id).eff === RAMPAGE ? lockRun(st, side, id, true) : null;
      const long = !!(b && b.risk > a.risk), L = long ? b : a;
      if (o.misread > 0 && L.opened) {
        const foe = act(st, other(side)), rest = otherMoves(st, foe, L.opened);
        let r = 0;
        for (const x of rest) { const y = lockRun(st, side, id, long, x.id); r += x.w * (y ? y.risk : L.risk); }
        if (rest.length) L.risk = (1 - o.misread) * L.risk + o.misread * r;
      }
      const danger = lockDanger(st, side, id);
      L.risk = Math.min(1, 1 - (1 - L.risk) * (1 - danger.p));
      if (danger.who) L.danger = danger.who;
      return L;
    }
    /** (v146) The moves `foe` could use instead of the expected one, with their share when that guess is wrong: another
     *  attack three times as often as a status move (the logs' wrong guesses: 149 to 47 over runs 15 to 18). */
    function otherMoves(st, foe, expected) {
      const l = foe ? usable(foe, st).filter(x => x !== expected).map(x => ({ id: x, w: meta(x).cat === 'X' ? 1 : 3 })) : [];
      const sum = l.reduce((a, x) => a + x.w, 0);
      return l.map(x => ({ id: x.id, w: x.w / sum }));
    }
    function lockRun(st, side, id, long, opening) {
      const s2 = cloneState(st);
      const foeSide = other(side), dice = expectedDice();
      const me0 = act(s2, side), theirs = st.policies[foeSide];
      let first = true, opens = opening != null, opened = null;   // the move that starts it, then whatever the lock forces
      s2.policies = { [side]: { choose: (s, sd) => { const pick = first ? id : usable(act(s, sd), s)[0]; first = false; return { type: 'move', id: pick }; }, replace: () => null },
        [foeSide]: opens ? Object.assign({}, theirs, { choose: (...x) => { if (opens) { opens = false; return { type: 'move', id: opening }; } return theirs.choose(...x); } }) : theirs };
      let alive = 1, turns = 0;
      for (; turns < 6 && !s2.over; turns++) {
        const hpBefore = me0.hp, ev0 = s2.events.length;
        playTurn(s2, dice);
        if (turns === 0) { const d = s2.events.slice(ev0).find(e => e.type === 'decide'), x = d && d.acts.find(y => y.side === foeSide); opened = x && x.a.type === 'move' ? x.a.id : null; }
        if (turns === 0 && long && me0.lockKind === 'rampage' && me0.rampage === 1) me0.rampage = 2;   // the 3-turn rampage
        // their attacks on me this turn: the chance one of them knocks me out from the HP I had
        for (const e of s2.events.slice(ev0)) {
          if (e.type !== 'move' || e.side !== foeSide || meta(e.move).cat === 'X') continue;
          const foe = s2[foeSide].team.find(x => x.key === e.user);
          if (!foe) continue;
          const dist = E.damageDist(specNow(foe), Object.assign(specNow(me0), { hpPct: 100 * hpBefore / me0.maxHp }), e.move, s2.weather, Math.max(1, hpBefore), fieldOpts(s2, side));
          alive *= 1 - dist[Math.max(1, hpBefore)];
        }
        if (me0.fainted || !isActive(s2, me0) || !(me0.rampage && me0.lock)) { turns++; break; }
      }
      const foeNow = act(s2, foeSide);
      let after = { risk: 0, hpLeftPct: 100 * me0.hp / me0.maxHp, mu: null };
      if (me0.fainted) after = { risk: 1, hpLeftPct: 0, mu: null };
      else if (foeNow && !foeNow.fainted && isActive(s2, me0)) {
        const mu = duelRisk(s2, me0, foeNow, null);
        after = { risk: mu.risk, hpLeftPct: mu.hpLeftPct, mu };
        // confused after the rampage: about a third of its turns it hits itself instead, and each of those is a free
        // hit for them (counted as one more of their best hits, with the chance it lands)
        if (me0.confused && mu.best && isFinite(mu.toKOthem)) {
          const pLose = 1 - Math.pow(2 / 3, Math.min(2, mu.toKOthem));
          const fd = bestDamage(s2, foeNow, me0).reduce((x, y) => (y.mean > x.mean ? y : x), { mean: 0 });
          if (fd.id) {
            const hpEnd = Math.max(1, Math.round(me0.maxHp * mu.hpLeftPct / 100));
            const dist = E.damageDist(specNow(foeNow), Object.assign(specNow(me0), { hpPct: mu.hpLeftPct || 1 }), fd.id, s2.weather, hpEnd, fieldOpts(s2, side));
            after.risk = after.risk + (1 - after.risk) * pLose * (dist[hpEnd] || 0);
          }
        }
      }
      const risk = Math.min(1, 1 - alive * (1 - after.risk));
      return { risk, hpLeftPct: after.hpLeftPct, foePct: foeNow && !foeNow.fainted ? Math.max(1, 100 * foeNow.hp / foeNow.maxHp) : 1, mu: after.mu, turns, confused: !!me0.confused, opened };
    }
    /** (Dec 13) While I'm locked in, the boss can bring in a Pokemon my move can't touch (a Ghost against Thrash) or
     *  barely hurts, and it hits me freely for the locked turns: for each one on its bench, the chance the AI does it
     *  (about half when my move can't touch it, a fifth when it resists) times the chance it knocks me out in two hits.
     *  The worst of them: { p, who }. */
    function lockDanger(st, side, id) {
      const me = act(st, side), out = { p: 0, who: null };
      const mm = meta(id);
      for (const b of bench(st, other(side))) {
        const rr = E.rawRolls(specNow(me), specNow(b), id, fieldOpts(st, b.side));
        const eff = rr ? rr.eff : E.typeEff(mm.type, b.types);
        const pSw = eff === 0 ? 0.5 : eff < 1 ? 0.2 : 0;
        if (!pSw) continue;
        const hits = bestDamage(st, b, me);
        const best = hits.reduce((x, y) => (y.mean > x.mean ? y : x), { mean: 0 });
        if (!best.id) continue;
        const dist = E.damageDist(specNow(b), specNow(me), best.id, st.weather, Math.max(1, me.hp), fieldOpts(st, side));
        const one = dist[Math.max(1, me.hp)] || 0;
        const two = Math.min(1, one + (1 - one) * (best.mean * 2 >= me.hp ? 0.9 : best.mean * 2 >= me.hp * 0.8 ? 0.4 : 0));
        if (pSw * two > out.p) { out.p = pSw * two; out.who = b.name; }
      }
      return out;
    }
    /** (v146) This turn, then the race with every move I have: my move id lands (null: it fails, or does nothing) and so does
     *  theirs (aiMove), the status it gives me included. Returns { cost, risk, mu }. */
    function turnThenRace(st, side, me, foe, id, aiMove) {
      // Assist calls one of its team's moves: the one that hits hardest (as for a switch-in below)
      const theirs = aiMove && aiMove.type === 'move' ? aiMove.id : null, called = theirs && meta(theirs).name === 'Assist' ? assistStandIn(st, foe, me) : theirs;
      const attacks = !!called && (meta(called).cat !== 'X' || E.isMetronome(called));
      const hit = (attacks && bestDamage(st, foe, me).find(x => x.id === called)) || { mean: 0, ko: 0, pri: 0 };
      const mine = (id && bestDamage(st, me, foe).find(x => x.id === id)) || { mean: 0, ko: 0, acc: 1, pri: 0 };
      const meFirst = !!id && firstMover(st, me, foe, mine.pri, theirs ? priorityOf(st, foe, theirs) : 0);
      const pFaint = hit.ko * (meFirst ? 1 - mine.ko : 1), pKO = mine.ko * (meFirst ? 1 : 1 - hit.ko);
      const afterPct = Math.max(1, 100 * (me.hp - hit.mean) / me.maxHp), foePct = Math.max(1, 100 * (foe.hp - mine.mean * mine.acc) / foe.maxHp);
      let mu = duelRisk(st, me, foe, null, afterPct, foePct, true);
      if (theirs && !attacks && !me.status) {
        const s = [...mayCause(foe, theirs)].find(k => ['par', 'brn', 'psn', 'tox', 'slp'].includes(k) && canStatus(st, me, k, meta(theirs).name, foe));
        if (s) {
          const p = hitChance(st, foe, me, meta(theirs)), was = [me.status, me.toxic, me.sleep];
          me.status = s; me.toxic = 0; if (s === 'slp') me.sleep = 2;
          let mx; try { mx = duelRisk(st, me, foe, null, afterPct, foePct, false); } finally { [me.status, me.toxic, me.sleep] = was; }
          mu = Object.assign({}, mx, { risk: p * mx.risk + (1 - p) * mu.risk, hpLeftPct: p * mx.hpLeftPct + (1 - p) * mu.hpLeftPct });
        }
      }
      const risk = pFaint + Math.max(0, 1 - pFaint - pKO) * mu.risk;
      return { risk, mu, cost: risk * (value(me) + cleanup(st, side, foe, foePct, me)) + hpCost(me, Math.min(afterPct, mu.hpLeftPct)) + (mine.mean > 0 ? debrisCost(st, side, foe, id) : 0) };
    }
    /** (Dec 13) An attack that works only under a condition this turn: Upper Hand (only against a priority move; it
     *  flinches), Sucker Punch and Thunderclap (only when they attack and haven't moved), Fake Out and First Impression
     *  (first turn out only; Fake Out flinches), Focus Punch (fails when it's hit first). Played against the move the
     *  boss AI picks this turn: when it fails, the turn is wasted (they get a free hit), then the duel goes on with the
     *  moves that do work; when it works, the hit lands, then the duel. Returns the option, or null to use the usual way. */
    function conditionalOption(st, side, me, foe, id, aiMove) {
      const mm = meta(id), n = mm.name;
      const theirMove = aiMove && aiMove.type === 'move' ? aiMove.id : null;
      const theyAttack = !!theirMove && (meta(theirMove).cat !== 'X' || E.isMetronome(theirMove));
      const theirPri = theirMove ? priorityOf(st, foe, theirMove) : 0, myPri = priorityOf(st, me, id);
      const theyFirst = theirMove && (theirPri > myPri || (theirPri === myPri && firstMover(st, foe, me, theirPri, myPri)));
      let fails = false, why = '';
      if (n === 'Upper Hand') { fails = !theyAttack || theirPri <= 0 || theyFirst; why = 'Upper Hand only works when they use a priority move'; }
      else if (mm.eff === SUCKER) { fails = !theyAttack || theyFirst; why = `${n} only works when they attack`; }
      else if (mm.eff === FAKE_OUT) { fails = !me.firstTurn; why = `${n} only works on the first turn out`; }
      else if (n === 'Focus Punch') { fails = theyAttack && !me.sub; why = 'Focus Punch fails when it gets hit first'; }
      else return null;
      // their hit this turn on me (none when my move flinches them first)
      const foeDmg = bestDamage(st, foe, me);
      const theirHit = theyAttack ? (foeDmg.find(x => x.id === theirMove) || { mean: 0, ko: 0 }) : { mean: 0, ko: 0 };
      if (fails) {
        const x = turnThenRace(st, side, me, foe, null, aiMove);
        return { type: 'move', id, cost: x.cost + 0.05, risk: x.risk, mu: x.mu, label: `Use ${n}`, fails: why, note: why };
      }
      const rr = E.rawRolls(specNow(me), specNow(foe), id, fieldOpts(st, foe.side));
      if (!rr || !rr.rolls.length) return null;
      const acc = hitChance(st, me, foe, mm);
      const mean = rr.rolls.reduce((a, b) => a + b, 0) / rr.rolls.length;
      let koP = rr.rolls.filter(x => x >= foe.hp).length / rr.rolls.length;
      if (foe.hp === foe.maxHp && (sturdyHolds(me, foe, id) || itemName(foe) === 'Focus Sash')) koP = 0;
      koP *= acc;
      const flinches = (n === 'Upper Hand' || n === 'Fake Out') && foe.ability !== 'Inner Focus' && !foe.sub;
      const hitBack = flinches ? 0 : theirHit.ko;   // a hit that doesn't flinch: they still attack this turn
      const meAfter = Math.max(1, 100 * (me.hp - (flinches ? 0 : theirHit.mean)) / me.maxHp);
      const foeAfter = Math.max(1, 100 * (foe.hp - mean * acc) / foe.maxHp);
      const rest = koP >= 0.999 ? null : duelRisk(st, me, foe, null, meAfter, foeAfter, true);
      const risk = (1 - koP) * (hitBack + (1 - hitBack) * (rest ? rest.risk : 0));
      const cost = risk * (value(me) + cleanup(st, side, foe, foeAfter, me)) + hpCost(me, rest ? Math.min(meAfter, rest.hpLeftPct) : meAfter) - 0.0005 + debrisCost(st, side, foe, id);
      return { type: 'move', id, cost, risk, mu: rest, label: `Use ${n}` };
    }
    /** (v103; on since v115) A foe that still holds its Mega Stone Mega Evolves as it attacks this turn, before any move
     *  (megaEvolve in playTurn): every hit this turn is the Mega's, with its stats, types and ability (Mega Gengar's
     *  Shadow Tag traps whoever comes in). So the options are scored against the Mega (option megaAware); the boss still
     *  picks its move in the form it has now, as it does in the game. (A switch-in scored 4% against a Gengar took 71%
     *  from the Mega and couldn't get out.) Off until v115: it was level on whole battles while the race (E.matchup)
     *  counted my hits from the lowest roll, which read a good switch-in against the faster Mega as lost; with the race
     *  counting a knockout's chance (v115) it is better on the fights with a boss Mega Stone (NOTES). */
    function evaluate(st, side) {
      const ahead = o.megaAware ? megaAhead(st, other(side)) : null;
      const was = keep;
      keep = o.keepAnswer > 0 ? answerBonus(st, side) : null;
      try { return ahead ? evaluateNow(ahead, side, st) : evaluateNow(st, side, st); } finally { keep = was; }
    }
    /** (v104, option keepAnswer, off) My only answer to one of their Pokemon still to come (not the one out now): one on
     *  one, coming in after a knockout against that one as it is now, its risk under 0.9 and every other of mine at least
     *  0.3 higher. Its value goes up by keepAnswer times that gap, so the planner risks it, and its HP, less on the way
     *  there (in a logged Giovanni fight the only one of the team faster than his Garchomp was switched into
     *  Garganacl's Salt Cure early; Garchomp then swept). Returns a Map of side:key to the bonus. The planner alone on the 29-fight set,
     *  keepAnswer 1: +0.008 +/- 0.005 a battle (NOTES, v104); off until the check confirms it. */
    const answerMemo = new Map();
    function answerBonus(st, side) {
      const mine = st[side].team.filter(m => !m.fainted), foe = act(st, other(side));
      const later = st[other(side)].team.filter(f => !f.fainted && f !== foe);
      const key = side + (st.weather || '') + JSON.stringify(st[side].hazards) + '|'
        + mine.map(m => `${m.key}.${m.name}:${Math.round(10 * m.hp / m.maxHp)}:${m.status || ''}`).join(',') + '|'
        + later.map(f => `${f.key}.${f.name}:${Math.round(10 * f.hp / f.maxHp)}:${f.status || ''}:${STATS5.map(k => f.boosts[k]).join('')}`).join(',');
      if (answerMemo.has(key)) return answerMemo.get(key);
      const out = new Map();
      if (mine.length >= 2) {
        for (const f of later) {
          const fs = Object.assign(specNow(f), { entry: false });
          const rs = mine.map(b => ({ b, r: E.matchup(enteringSpec(st, side, b).spec, fs, Object.assign({ weather: st.weather, entry: true }, muField(st, side))).risk })).sort((x, y) => x.r - y.r);
          const gap = rs[1].r - rs[0].r, k = rs[0].b.side + ':' + rs[0].b.key;
          if (rs[0].r < 0.9 && gap >= 0.3) out.set(k, Math.max(out.get(k) || 0, o.keepAnswer * gap));
        }
      }
      if (answerMemo.size > 2000) answerMemo.clear();
      answerMemo.set(key, out);
      return out;
    }
    function evaluateNow(st, side, aiSt) {
      const me = act(st, side), foe = act(st, other(side));
      const options = [];
      // stay and attack
      // (v162) the estimate takes Future Sight for a hit every turn, so it came first again while one was on its way
      const can = usable(me, st), good = can.filter(id => !failsNow(st, foe, id)), moves = good.length ? good : can;
      const myDmg = bestDamage(st, me, foe);
      // what the boss AI does this turn (it chose without knowing mine): conditional moves and switch-ins depend on it
      const aiMove = st.policies[other(side)].choose(aiSt, other(side), expectedDice(), false, true);
      for (const id of moves) {
        const mm = meta(id);
        if (mm.cat === 'X') continue;
        if (COND_NOW.has(mm.name) || mm.eff === SUCKER || mm.eff === FAKE_OUT) {   // (Dec 13) works only under a condition
          const c = conditionalOption(st, side, me, foe, id, aiMove);
          if (c) { options.push(c); continue; }
        }
        if (!(me.rampage && me.lock) && LOCKS_IN(mm)) {   // it locks me in: see what the boss does meanwhile
          const L = lockLine(st, side, id);
          if (L) {
            const cost = L.risk * (value(me) + cleanup(st, side, foe, L.foePct, me)) + hpCost(me, L.hpLeftPct) + debrisCost(st, side, foe, id);
            const note = mm.eff === RAMPAGE ? `locks you in for 2–3 turns, then confuses ${me.name}` : mm.eff === ROLLOUT ? 'locks you in until it misses or hits 5 times'
              : mm.eff === UPROAR ? 'locks you in for 2–5 turns' : 'locks you in';
            options.push({ type: 'move', id, cost, risk: L.risk, mu: L.mu, label: `Use ${mm.name}`, lock: L, note: note + (L.danger ? `; ${L.danger} could come in while you're stuck` : '') });
            continue;
          }
        }
        const mu = duelRisk(st, me, foe, id);
        const d = myDmg.find(x => x.id === id);
        const foeAfterPct = Math.max(1, 100 * (foe.hp - (d ? d.mean * Math.max(0, mu.hitsTaken) : 0)) / foe.maxHp);
        const cost = mu.risk * (value(me) + cleanup(st, side, foe, foeAfterPct, me)) + hpCost(me, mu.hpLeftPct) + (d && d.mean > 0 ? debrisCost(st, side, foe, id) : 0);
        const opt = { type: 'move', id, cost, risk: mu.risk, mu, label: `Use ${mm.name}` };
        // (v130) Dragon Tail, Circle Throw: the hit, then out it goes with its boosts (when that's the better read)
        if (o.antiSetup && mm.eff === 28 && d && d.mean > 0 && d.mean < foe.hp) {
          const a = antiSetup(st, side, me, foe, id, mm, aiMove, d.mean);
          if (a && a.cost < opt.cost) Object.assign(opt, { cost: a.cost, risk: a.risk, anti: a.anti, note: a.note });
        }
        // (Dec 13) Leaf Storm, Overheat, Draco Meteor, Psycho Boost, Fleur Cannon: each use drops Sp. Atk 2 stages. The
        // duel above already plays the weaker hits that follow; this breaks a tie in favour of a move that doesn't drop
        // it (unless this hit knocks them out), and the card says so
        if (BIG_DROP.has(mm.name)) {
          const ko = d && d.ko >= 0.9;
          if (!ko) opt.cost += 0.03;
          const k = mm.cat === 'P' ? 'atk' : 'spa', now = me.boosts[k] || 0, statName = k === 'spa' ? 'Sp. Atk' : 'Attack';
          opt.note = now <= -2 ? `${me.name}'s ${statName} is already down ${-now} stages: another attack or a switch (which resets it) may be better`
            : ko ? null : `drops ${me.name}'s ${statName} 2 stages: use a different attack after this one`;
        }
        // (Dec 13) U-turn, Volt Switch, Flip Turn: the card names who to send in after it
        if (mm.eff === PIVOT && bench(st, side).length) {
          const to = bestIn(st, side), b = to != null ? st[side].team[to] : null;
          if (b) { opt.thenTo = to; opt.then = b.name; opt.note = `then send in ${b.name}`; }
        }
        options.push(opt);
      }
      // (v146) A move that fails this turn (Sucker Punch into the Will-O-Wisp the Coach itself expects) is worth what the
      // turns after it are, counted with every move I have; the other attacks above are counted as if I had only that one.
      // So wasting the turn could beat an attack that lands, and did, four turns running. Each plain attack gets the same
      // count here when that's better for it (the hit now, then every move), for as often as the guess of their move is
      // right (o.misread); and the wasted turn never comes out ahead of the best of them
      const wasted = o.sameTurn ? options.filter(x => x.fails) : [];
      if (wasted.length) {
        let best = Infinity;
        for (const x of options) {
          const d = x.type === 'move' && !x.fails && !x.lock && !x.anti ? myDmg.find(y => y.id === x.id) : null, m2 = d && meta(x.id);
          if (!d || !(d.mean > 0) || COND_NOW.has(m2.name) || m2.eff === SUCKER || m2.eff === FAKE_OUT || m2.eff === RECHARGE || SELF_KO.has(m2.name) || hitsLater(st, me, x.id)) continue;
          const y = turnThenRace(st, side, me, foe, x.id, aiMove), w = o.misread;
          if (y.cost < x.cost) Object.assign(x, { cost: (1 - w) * y.cost + w * x.cost, risk: (1 - w) * y.risk + w * x.risk, mu: y.mu });
          best = Math.min(best, x.cost);
        }
        for (const x of wasted) if (x.cost <= best && best < Infinity) x.cost = best + 0.001;
      }
      // asleep for this turn at least: no move happens now (the attacks above count the turns it sleeps through), so a
      // status move, a stat move, healing or the Z-Move would only be put off
      const sleepingNow = me.status === 'slp' && (me.sleep || 0) > 0;
      // your Z-Move (once per battle): one big hit now, then the duel goes on with its normal moves
      for (const id of moves) {
        if (sleepingNow || meta(id).cat === 'X' || zKind(st, me, id) !== 'type') continue;
        const rr = E.rawRolls(specNow(me), specNow(foe), id, Object.assign({ z: true }, fieldOpts(st, foe.side)));
        if (!rr || !rr.rolls.length || rr.eff === 0) continue;
        const mean = rr.rolls.reduce((a, b) => a + b, 0) / rr.rolls.length;
        const koP = rr.rolls.filter(x => x >= foe.hp).length / rr.rolls.length;
        const foeDmg = bestDamage(st, foe, me);
        const foeBest = foeDmg.reduce((a, b) => (b.ko > a.ko ? b : a), { ko: 0, pri: 0, mean: 0 });
        const meFirst = firstMover(st, me, foe, priorityOf(st, me, id), foeBest.pri);
        const diesFirst = meFirst ? 0 : foeBest.ko;
        const after = Math.max(1, 100 * (foe.hp - mean) / foe.maxHp);
        const rest = koP >= 0.999 ? null : duelRisk(st, me, foe, null, null, after, true);
        const risk = diesFirst + (1 - diesFirst) * (1 - koP) * (rest ? rest.risk : 0);
        const cost = risk * (value(me) + cleanup(st, side, foe, after, me)) + hpCost(me, rest ? rest.hpLeftPct : 100 * (me.hp - (meFirst ? 0 : foeBest.mean)) / me.maxHp) - 0.0005 + debrisCost(st, side, foe, id);
        options.push({ type: 'move', id, z: true, cost, risk, mu: rest, label: `Use Z-${meta(id).name} (your Z-Move)` });
      }
      // status and healing moves the player might have
      for (const id of moves) {
        const mm = meta(id);
        if (mm.cat !== 'X' || sleepingNow) continue;
        const stt = { 1: 'slp', 67: 'par', 167: 'brn', 33: 'tox', 66: 'psn' }[mm.eff];
        const cured = itemName(foe) === 'Lum Berry' || CURE_BERRY[itemName(foe)] === stt;
        if (stt && !cured && canStatus(st, foe, stt, mm.name, me)) {
          // one free hit for them this turn, then the duel with them statused
          const foeDmg = bestDamage(st, foe, me);
          const hit = foeDmg.reduce((a, b) => (b.mean > a.mean ? b : a), { mean: 0, ko: 0 });
          const pFaint = hit.ko;
          const afterPct = Math.max(1, 100 * (me.hp - hit.mean) / me.maxHp);
          const saved = foe.status, savedTox = foe.toxic; foe.status = stt; foe.toxic = 0;
          const mu = duelRisk(st, me, foe, null, afterPct, null, true);
          foe.status = saved; foe.toxic = savedTox;
          if (!mu.best || !isFinite(mu.toKOthem)) continue;   // still can't knock it out: no point
          let r = pFaint + (1 - pFaint) * statusRisk(mu, stt);
          r = r * (mm.acc ? mm.acc / 100 : 1) + (1 - (mm.acc ? mm.acc / 100 : 1)) * Math.min(1, pFaint * 2);
          options.push({ type: 'move', id, cost: r * (value(me) + cleanup(st, side, foe, 100 * foe.hp / foe.maxHp, me)) + hpCost(me, Math.min(afterPct, mu.hpLeftPct)) + debrisOfDuel(st, side, foe, mu), risk: r, label: `Use ${mm.name}` });
        }
        const fx = statusEffect(id);
        if (fx && !stt && (fx.self || fx.foe || fx.conf)) {
          // one free hit for them this turn, then the duel with the stats changed (or them confused)
          const up = fx.self && Object.entries(fx.self).some(([k, v]) => v > 0 && me.boosts[k] < 6);
          // (v97) Caitlin: Leer on a Contrary Spinda raised its Defense. A stat drop on Contrary, Defiant or Competitive
          // helps the foe, and Mirror Armor bounces it back: never a reason to use the move
          const backfire = fx.foe && ['Contrary', 'Defiant', 'Competitive', 'Mirror Armor'].includes(foe.ability);
          const foeHit = fx.foe && !backfire && !foe.sub && !abilityStops(me, foe, mm) && anyDrop(foe, fx.foe);
          const conf = fx.conf && !foe.confused && foe.ability !== 'Own Tempo' && !foe.sub;
          if (up || foeHit || conf) {
            const foeDmg = bestDamage(st, foe, me);
            const hit = foeDmg.reduce((a, b) => (b.mean > a.mean ? b : a), { mean: 0, ko: 0 });
            const pFaint = hit.ko;
            const afterPct = Math.max(1, 100 * (me.hp - hit.mean) / me.maxHp);
            const sb = me.boosts, fb = foe.boosts;
            me.boosts = Object.assign({}, sb); foe.boosts = Object.assign({}, fb);
            const bump = (m, d) => { for (const [k, v] of Object.entries(d)) m.boosts[k] = Math.max(-6, Math.min(6, (m.boosts[k] || 0) + v)); };
            if (up) bump(me, fx.self);
            if (foeHit) bump(foe, fx.foe);
            const mu = duelRisk(st, me, foe, null, afterPct, null, true);
            // (v85) the boost stays for the rest of their team: what it saves against each of their other Pokemon still
            // (v86: only when this foe's best hit takes a third of its HP or less, as advice.js sweepOf has it: Rock Polish
            // into a Golbat's super effective Mega Drain got the credit in v85)
            // standing (not one with Roar, Whirlwind, Haze, Clear Smog, Encore or Unaware), at half weight
            const sweepRisks = up && o.sweep && hit.mean <= 0.33 * me.maxHp && sweepFits(me, fx.self) && mainBoost(me, fx.self, sb) < 2 && mainBoost(me, fx.self, sb) >= 0
              ? st[other(side)].team.filter(b => b !== foe && !b.fainted && !undoesSetup(b)).map(b => duelRisk(st, me, b, null, afterPct, null, false).risk) : [];
            me.boosts = sb; foe.boosts = fb;
            if (!mu.best || !isFinite(mu.toKOthem)) continue;   // still can't knock it out: no point
            let r = pFaint + (1 - pFaint) * statusRisk(mu, conf ? 'conf' : '');
            r = r * fx.acc + (1 - fx.acc) * Math.min(1, pFaint * 2);
            let sweep = 0;
            if (sweepRisks.length) {
              let saved = 0, k = 0;
              for (const b of st[other(side)].team.filter(b => b !== foe && !b.fainted && !undoesSetup(b))) {
                const r0 = duelRisk(st, me, b, null, afterPct, null, false).risk;
                saved += Math.max(0, r0 - sweepRisks[k++]);
              }
              sweep = Math.min(o.sweepMax, o.sweep * saved * value(me)) * (1 - r);
              if (st[other(side)].team.some(b => b !== foe && !b.fainted && undoesSetup(b))) sweep *= 0.5;   // one that can undo it may still come in
            }
            // (v85) Tidy Up also clears the hazards on my side: the bench pays nothing coming in
            const hz = mm.name === 'Tidy Up' ? st[side].hazards : null;
            if (hz) st[side].hazards = { sr: 0, spikes: 0, tspikes: 0, web: 0 };
            const clean = cleanup(st, side, foe, 100 * foe.hp / foe.maxHp, me);
            if (hz) st[side].hazards = hz;
            // a turn spent: it has to be worth it (attacking wins a tie)
            options.push({ type: 'move', id, cost: r * (value(me) + clean) + hpCost(me, Math.min(afterPct, mu.hpLeftPct)) + o.statCost + debrisOfDuel(st, side, foe, mu) - sweep, risk: r, label: `Use ${mm.name}`, sweep,
              note: sweep >= 0.05 ? `${foe.name} can't hurt ${me.name} much: the boost carries into their next Pokémon` : undefined });
          }
        }
        if (o.antiSetup) { const a = antiSetup(st, side, me, foe, id, mm, aiMove); if (a) options.push(a); }
        if ((mm.eff === HEAL_HALF || mm.eff === HEAL_WEATHER) && me.hp < me.maxHp * 0.6) {
          const foeDmg = bestDamage(st, foe, me);
          const hit = foeDmg.reduce((a, b) => (b.mean > a.mean ? b : a), { mean: 0, ko: 0 });
          if (hit.mean < me.maxHp * 0.45) {
            const afterPct = Math.min(100, 100 * (me.hp + me.maxHp / 2 - hit.mean) / me.maxHp);
            const mu = duelRisk(st, me, foe, null, afterPct, null, true);
            const r = hit.ko + (1 - hit.ko) * mu.risk;
            options.push({ type: 'move', id, cost: r * value(me) + hpCost(me, afterPct) + o.healCost + debrisOfDuel(st, side, foe, mu), risk: r, label: `Use ${mm.name}` });
          }
        }
      }
      // switch: the boss already chose its move against `me` (aiMove, above); the newcomer takes it
      // (v103) whether I can switch out is decided before the boss Mega Evolves (aiSt: the battle as it is now)
      for (const b of canSwitch(aiSt, act(aiSt, side)) ? bench(st, side) : []) {
        // (v134) both as they are now, built once for this newcomer (each roll asked for below built them again)
        const foeNow = Object.freeze(specNow(foe)), bNow = Object.freeze(specNow(b)), bFull = Object.freeze(Object.assign({}, bNow, { hpPct: 100 }));
        const hzIn = entryHazards(st, side, b);
        let entryDmg = hzIn.dmg, pEntry = 0;
        // (Dec 14) Assist: the newcomer takes the worst move it can call
        const inId = aiMove.type === 'move' && meta(aiMove.id).name === 'Assist' ? assistStandIn(st, foe, b) : aiMove.type === 'move' ? aiMove.id : 0;
        if (inId && (meta(inId).cat !== 'X' || E.isMetronome(inId))) {
          const fo = fieldOpts(st, side);
          const rr = E.rawRolls(foeNow, bFull, inId, Object.assign({ hits: meta(inId).multihit ? 3 : 0 }, fo));
          const left = b.hp - entryDmg;
          pEntry = rr.rolls.filter(x => x >= left).length / rr.rolls.length * hitChance(st, foe, b, meta(inId));
          entryDmg += rr.rolls.reduce((a, c) => a + c, 0) / rr.rolls.length;
        }
        // (Dec 14) the predicted move is a status move (Thunder Wave, Will-O-Wisp, Toxic, a sleep move): the newcomer gets
        // it, unless it's immune (an Electric type to Thunder Wave, a Fire type to a burn) or already has a status
        let inStatus = null, pStatus = 0;
        if (inId && meta(inId).cat === 'X' && !b.status) {
          for (const s0 of mayCause(foe, inId)) {
            if (!['par', 'brn', 'psn', 'tox', 'slp'].includes(s0)) continue;
            if (!canStatus(st, b, s0, meta(inId).name, foe)) continue;
            inStatus = s0; pStatus = hitChance(st, foe, b, meta(inId)); break;
          }
        }
        const afterPct = Math.max(1, 100 * (b.hp - entryDmg) / b.maxHp);
        const bs = Object.assign(specNow(b), { hpPct: afterPct, entry: true });
        if (hzIn.status) bs.status = hzIn.status;
        if (bs.status === 'tox') bs.toxic = 0;
        const fs = Object.assign(specNow(foe), { mv: threatMoves(st, foe, b), entry: false });
        // (v84) the predicted move sets the foe up (Swords Dance, Dragon Dance, Calm Mind, Fillet Away...): the newcomer
        // faces it boosted. Switching into a set-up move hands it a free boost, so that has to count against the switch
        const setupFx = inId && meta(inId).cat === 'X' && statusEffect(inId);
        const setupBoost = setupFx && setupFx.self && Object.values(setupFx.self).some(v => v > 0) ? setupFx.self : null;
        if (setupBoost) {
          fs.boosts = Object.assign({}, fs.boosts);
          for (const [k, v] of Object.entries(setupBoost)) if (k in fs.boosts) fs.boosts[k] = Math.max(-6, Math.min(6, (fs.boosts[k] || 0) + v));
        }
        let mu = E.matchup(bs, fs, Object.assign({ weather: st.weather, entry: true }, muField(st, side)));
        if (inStatus && pStatus > 0) {
          const bx = Object.assign({}, bs, { status: inStatus, toxic: 0 });
          if (inStatus === 'slp') bx.sleepLeft = 2;
          const mx = E.matchup(bx, fs, Object.assign({ weather: st.weather, entry: true }, muField(st, side)));
          // the race with the status (Speed halved, the burn's chip, turns asleep), weighed by its chance to land; the
          // status lasts after this foe too, so a race it barely changes still costs a little
          const blend = Object.assign({}, mx, { risk: pStatus * mx.risk + (1 - pStatus) * mu.risk, hpLeftPct: pStatus * mx.hpLeftPct + (1 - pStatus) * mu.hpLeftPct });
          mu = blend;
        }
        const statusCost = inStatus ? pStatus * 0.04 * value(b) : 0;
        const risk = pEntry + (1 - pEntry) * mu.risk;
        const dealt = mu.best ? (mu.best.min + mu.best.max) / 2 * Math.max(0, mu.hitsTaken) : 0;
        const foeAfter = Math.max(1, 100 * (foe.hp - dealt) / foe.maxHp);
        let cleanCost;
        if (setupBoost) {   // what's left after this one faints faces the boosted foe too
          const fb = foe.boosts; foe.boosts = Object.assign({}, fb);
          for (const [k, v] of Object.entries(setupBoost)) if (k in foe.boosts) foe.boosts[k] = Math.max(-6, Math.min(6, (foe.boosts[k] || 0) + v));
          try { cleanCost = cleanup(st, side, foe, foeAfter, b); } finally { foe.boosts = fb; }
        } else cleanCost = cleanup(st, side, foe, foeAfter, b);
        const cost = risk * (value(b) + cleanCost) + hpCost(b, Math.min(afterPct, mu.hpLeftPct)) + o.swCost
          - (hzIn.absorbs ? tspikesCost(st, side, st[side].hazards.tspikes, b) : 0) + (hzIn.absorbs ? 0 : debrisOfDuel(st, side, foe, mu));
        // (v84) a chain of switches: each one in a row gives the foe another free turn (a free set-up, free chip), so the
        // second and later ones in a row cost more and more
        const chain = justSwitched(st, side, me) ? ((st.swChain && st.swChain[side]) || 1) : 0;
        const bounce = (st[side].lastOut === b.key && st.turn - (st[side].lastOutTurn || 0) <= 2 ? o.bounceK : 0) + (chain ? (o.again || 0) + (o.chain || 0) * chain : 0)
          + (setupBoost ? (o.feedSetup || 0) : 0);
        // (Dec 13) a sacrifice: it likely faints coming in, to the predicted hit or to any of their attacks (the boss may
        // not use the one we expect). Sometimes that's what saves a run (a free switch-in after), so it stays an option,
        // but a costly one: it wins only when every other choice loses more
        let pWorst = pEntry;
        for (const fid of threatMoves(st, foe, b)) {
          const fm = meta(fid);
          if (fm.cat === 'X' || (aiMove.type === 'move' && fid === aiMove.id)) continue;
          const rr2 = E.rawRolls(foeNow, bFull, fid, Object.assign({ hits: fm.multihit ? 3 : 0 }, fieldOpts(st, side)));
          if (!rr2 || !rr2.rolls.length) continue;
          pWorst = Math.max(pWorst, rr2.rolls.filter(x => x >= b.hp - hzIn.dmg).length / rr2.rolls.length * hitChance(st, foe, b, fm));
        }
        // (v97) Bugsy: Magmar (35%) came in on Aerial Ace with 4% left and Scizor's Bullet Punch finished it before it
        // moved. The duel above saw it live through the entry and called it safe. Now the hit coming in plus the foe's
        // fastest answer next turn (priority, or just faster than the newcomer's best move) count as a faint, roll by roll.
        // The predicted move coming in counts in full; any other attack coming in counts at half, like pWorst.
        let myBest = null;
        const bestHit = () => {
          let myId = 0, myD = -1;
          for (const id of usable(b, st)) {
            if (meta(id).cat === 'X') continue;
            const r4 = E.rawRolls(bNow, foeNow, id, fieldOpts(st, foe.side));
            const d4 = r4 && r4.rolls && r4.rolls.length ? r4.rolls[7] : 0;
            if (d4 > myD) { myD = d4; myId = id; }
          }
          return myId;
        };
        const seq = (inMove, w) => {
          const rIn = inMove ? E.rawRolls(foeNow, bFull, inMove, fieldOpts(st, side)) : null;
          const ins = rIn && rIn.rolls && rIn.rolls.length ? rIn.rolls : [0];
          const acc = inMove ? hitChance(st, foe, b, meta(inMove)) : 1;
          // the newcomer's own best hit on the foe decides when it moves (not a weak priority move it wouldn't use)
          if (myBest == null) myBest = bestHit();
          const myId = myBest;
          const myPri = myId ? priorityOf(st, b, myId) : 0;
          let pBest = 0;
          for (const fid of usable(foe, st)) {
            const fm = meta(fid); if (fm.cat === 'X') continue;
            const pa = priorityOf(st, foe, fid), sa = speed(st, foe), sb = speed(st, b);
            const first = pa !== myPri ? pa > myPri : (st.trickRoom ? sa < sb : sa > sb);
            if (!first) continue;
            const rr3 = E.rawRolls(foeNow, bFull, fid, fieldOpts(st, side));
            if (!rr3 || !rr3.rolls.length) continue;
            let n = 0;
            for (const a of ins) for (const c of rr3.rolls) if (a < b.hp - hzIn.dmg && a + c >= b.hp - hzIn.dmg) n++;
            pBest = Math.max(pBest, n / (ins.length * rr3.rolls.length) * acc * hitChance(st, foe, b, fm));
          }
          return w * pBest;
        };
        let pSeq = 0;
        if (inId && meta(inId).cat !== 'X' && !E.isMetronome(inId)) pSeq = seq(inId, 1);
        else if (!inId || meta(inId).cat === 'X') pSeq = seq(0, 1);
        for (const fid of threatMoves(st, foe, b)) if (meta(fid).cat !== 'X' && fid !== inId) pSeq = Math.max(pSeq, seq(fid, 0.5));
        pWorst = Math.max(pWorst, pSeq);
        const sac = Math.max(pEntry, pWorst) >= 0.5;
        const sacCost = sac ? o.sacK * value(b) * Math.max(pEntry, 0.6 * pWorst) : 0;
        options.push({ type: 'switch', to: st[side].team.indexOf(b), pSeq, cost: cost + bounce + sacCost + statusCost + pSeq * value(b) * o.seqK, risk: Math.max(risk, Math.min(1, pEntry + (1 - pEntry) * 0.5 * pWorst), pSeq), mu, label: `Switch to ${b.name}`, entryPct: 100 - afterPct,
          sac: sac || undefined, note: sac ? `a sacrifice: ${b.name} likely faints coming in, picked only because every other choice loses more` : undefined });
      }
      // (v95) Giga Impact, Hyper Beam, Blast Burn...: the turn after, this Pokémon can't move. A run lost to Rival Terry this
      // way: Snorlax's Giga Impact took Mega Charizard, the recharge handed the incoming Kingambit a free Swords Dance, and
      // it swept three. The duel above counted it as a plain hit. Now the free turn costs: their next Pokémon's free hit
      // (and a free set-up when it has one), or this foe's free hit when it lives; another move that knocks it out
      // about as surely comes first; and a resisted recharge move is a last resort.
      for (const x of options) {
        if (x.type !== 'move' || x.z || meta(x.id).eff !== RECHARGE) continue;
        const d = myDmg.find(y => y.id === x.id), ko = d ? d.ko : 0;
        const others = options.filter(y => y.type === 'move' && y !== x && !y.z && meta(y.id).cat !== 'X' && meta(y.id).eff !== RECHARGE);
        const otherKO = others.reduce((a, y) => Math.max(a, (myDmg.find(z => z.id === y.id) || { ko: 0 }).ko), 0);
        const hitOf = b => bestDamage(st, b, me).reduce((a, c) => (c.mean > a.mean ? c : a), { mean: 0, ko: 0 });
        const setsUp = b => (b.moves || []).some(id => { const fx = meta(id).cat === 'X' && statusEffect(id); return !!(fx && fx.self && Object.values(fx.self).some(v => v > 0)); });
        const next = st[other(side)].team.filter(b => b !== foe && !b.fainted);
        let afterKO = 0, boosts = '';
        for (const b of next) {
          const h = hitOf(b), c = h.ko * value(me) * 0.6 + (setsUp(b) ? 0.08 : 0);
          if (c > afterKO) { afterKO = c; boosts = setsUp(b) ? b.name : ''; }
        }
        const here = hitOf(foe);
        const freeTurn = (1 - ko) * (here.ko * value(me) * 0.6 + 0.03) + ko * afterKO;
        x.cost += 0.04 + freeTurn;
        if (otherKO >= 0.5 && otherKO >= ko - 0.05) x.cost += 0.1;
        if (d && d.eff > 0 && d.eff < 1 && others.length) x.cost += 0.5;
        x.recharge = true;
        const msg = `${me.name} must recharge next turn${ko >= 0.5 && next.length ? `: their next Pokémon gets a free turn${boosts ? ` (${boosts} can set up)` : ''}` : ''}`;
        x.note = x.note ? `${x.note}; ${msg}` : msg;
      }
      // (v92) Self-Destruct, Explosion, Misty Explosion, Final Gambit: the user faints for sure. The duel above counted it as
      // a free hit, so it was ranked over an attack that was winning (e.g. Graveler against Komala). It loses this
      // Pokemon, unless it's going down anyway (the safest other attack's risk, or their best hit this turn)
      const selfKOs = options.filter(x => x.type === 'move' && !x.z && SELF_KO.has(meta(x.id).name));
      if (selfKOs.length) {
        const others = options.filter(x => x.type === 'move' && !selfKOs.includes(x) && meta(x.id).cat !== 'X');
        const foeHit = bestDamage(st, foe, me).reduce((a, b) => (b.ko > a.ko ? b : a), { ko: 0 });
        const doomed = others.length ? Math.min(...others.map(x => x.risk)) : foeHit.ko;
        for (const x of selfKOs) {
          const d = myDmg.find(y => y.id === x.id), koP = d ? d.ko : 0;
          const foeAfterPct = Math.max(1, 100 * (foe.hp - (d ? d.mean : 0)) / foe.maxHp);
          x.risk = 1;
          x.cost = (1 - doomed) * value(me) + doomed * 0.5 * value(me) + (1 - koP) * cleanup(st, side, foe, foeAfterPct, me);
          x.selfKO = true;
          x.note = `${me.name} faints using it: only worth it when it's going down anyway`;
        }
      }
      // (v92) confused: each turn it stays in and acts, one try in three it hits itself instead (Swagger's +2 makes that
      // hit hard) and the foe gets a free turn. One run's Audino (Swagger, Protect, Wish) took three Pokemon this way while
      // every pick said attack. Switching out clears it.
      const confTries = me.confused && me.ability !== 'Own Tempo' && !sleepingNow ? Math.max(0, Math.min(3, me.confused - 1)) : 0;
      if (confTries > 0) {
        const rs = E.rawStats(me.spec);
        const a = rs.atk * STAGE(me.boosts.atk), dd = rs.def * STAGE(me.boosts.def), lv = me.spec.lv || 50;
        const base = Math.floor(Math.floor(Math.floor(2 * lv / 5 + 2) * 40 * a / dd) / 50) + 2;
        const selfRolls = []; for (let r = 85; r <= 100; r++) selfRolls.push(Math.max(1, Math.floor(base * r / 100)));
        const selfMean = selfRolls.reduce((x, y) => x + y, 0) / selfRolls.length;
        const foeMean = bestDamage(st, foe, me).reduce((x, y) => Math.max(x, y.mean * y.acc), 0);
        const pct = Math.round(100 * selfMean / me.maxHp);
        for (const x of options) {
          if (x.type !== 'move' || x.selfKO) continue;
          const turns = x.mu && isFinite(x.mu.toKOthem) ? Math.max(1, Math.min(confTries, Math.ceil(x.mu.toKOthem))) : confTries;
          let h = me.hp, alive = 1, pDie = 0;
          for (let t = 0; t < turns && h > 0; t++) {
            const left = h - foeMean;
            const pk = left <= 0 ? 1 : selfRolls.filter(v => v >= left).length / selfRolls.length;
            pDie += alive * pk / 3; alive *= 1 - pk / 3;
            h -= foeMean + selfMean / 3;
          }
          if (pDie <= 0.001) continue;
          x.risk = Math.min(1, 1 - (1 - x.risk) * (1 - pDie));
          x.cost += pDie * (value(me) + cleanup(st, side, foe, 100 * foe.hp / foe.maxHp, me)) + 0.01 * turns;
          x.conf = pDie;
          const msg = `${me.name} is confused: 1 time in 3 it hits itself (about ${pct}% of its HP) instead; switching out clears it`;
          x.note = x.note ? `${x.note}; ${msg}` : msg;
        }
      }
      // (v92) a sure knockout now, before they move (or one they can't answer): take it. Switching away from one handed
      // them free turns in a run (Gyarados's Bite on a 9% Scizor, Granbull's Brick Break on Pawniard)
      if (!sleepingNow && o.koFirst) {
        const foeDmg = bestDamage(st, foe, me);
        const foeBest = foeDmg.reduce((a, b) => (b.ko > a.ko ? b : a), { ko: 0, pri: 0 });
        const pAct = (me.status === 'par' ? 0.75 : 1) * (confTries > 0 ? 2 / 3 : 1);
        // (v102) it goes first against every one of their moves that could knock mine out (v92 looked only at their
        // likeliest knockout, so a weaker priority move that still knocks it out, Mach Punch or Aqua Jet, went unseen)
        const beaten = id => (o.priKO ? foeDmg.some(y => y.ko >= 0.1 && !firstMover(st, me, foe, priorityOf(st, me, id), y.pri))
          : !firstMover(st, me, foe, priorityOf(st, me, id), foeBest.pri) && foeBest.ko >= 0.1);
        // (v102) what the boss is expected to do this turn (aiMove) stops it (koStopped), and a move that hits on a later
        // turn (Dig, Fly, Future Sight, Solar Beam outside the sun) knocks nothing out this turn
        const blocked = id => (o.stopKO && koStopped(st, me, foe, aiMove, id)) || (o.laterKO && hitsLater(st, me, id));
        for (const x of options) {
          if (x.type !== 'move' || x.selfKO || x.fails || x.lock || x.sac || x.recharge) continue;
          const d = myDmg.find(y => y.id === x.id);
          if (!d || d.ko * pAct < 0.9) continue;
          if (beaten(x.id) || blocked(x.id)) continue;
          x.sureKO = true; x.cost -= o.koBonus;
        }
        // (v95) a likely knockout that goes first (e.g. Blastoise's Aqua Tail on a low Centiskorch became a switch to
        // Flareon): not sure enough to always win, but a switch has to be clearly safer to beat it
        for (const x of options) {
          if (x.type !== 'move' || x.sureKO || x.selfKO || x.fails || x.lock || x.sac || x.recharge) continue;
          const d = myDmg.find(y => y.id === x.id);
          if (!d || d.ko * pAct < 0.6) continue;
          if (!firstMover(st, me, foe, priorityOf(st, me, x.id), foeBest.pri)) continue;
          if (blocked(x.id)) continue;
          x.likelyKO = d.ko * pAct;
        }
      }
      // drowsy from Yawn: staying in means sleeping through their next Pokemon's first turns even when this hit wins the
      // duel (a longer duel counts the lost turns itself); switching out clears it
      if (me.yawn === 1 && !me.status && !SLEEP_IMMUNE.has(me.ability) && st[other(side)].team.filter(m => !m.fainted).length > 1)
        for (const x of options) if (x.type === 'move' && x.mu && x.mu.toKOthem <= 1) x.cost += 0.06;
      // equal costs: prefer the faster knockout, then more damage
      for (const x of options) if (x.mu && x.mu.best) x.cost += 0.001 * Math.min(10, x.mu.toKOthem) - 0.00001 * x.mu.best.minPct;
      options.sort((x, y) => x.cost - y.cost);
      // (v92) a sure knockout before they move always beats a switch (a set-up move with its sweep credit can still come
      // first). (v103) Off (koReorder): the cost, with the knockout's bonus, decides
      const ko = options.find(x => x.sureKO);
      if (o.koReorder && ko && options[0] !== ko && options[0].type === 'switch') { options.splice(options.indexOf(ko), 1); options.unshift(ko); }
      // (v95) a likely knockout that goes first beats a switch unless the switch is clearly safer
      else if (options[0] && options[0].type === 'switch') {
        const lk = options.filter(x => x.likelyKO).sort((a, b) => b.likelyKO - a.likelyKO)[0];
        if (lk && lk.risk <= options[0].risk + 0.1) {
          options.splice(options.indexOf(lk), 1); options.unshift(lk);
          const msg = `knocks it out first ${Math.round(100 * lk.likelyKO)}% of the time; a switch isn't clearly safer`;
          lk.note = lk.note ? `${lk.note}; ${msg}` : msg;
        }
      }
      return options;
    }
    return {
      evaluate,
      choose(st, side, rng) {
        const me = act(st, side);
        const forced = usable(me, st);
        if (me.charging || (me.rampage && me.lock) || me.recharge) return { type: 'move', id: forced[0] };
        // (v96) remembered per battle, so a battle plays the same whatever was played before it (helper threads share
        // battles out in different orders)
        const opts = decided(st, side);
        // (v101) with the learned chooser (learned), its pick among the planner's best few
        const pick = (opts.learnedPick) || opts[0] || { type: 'move', id: forced[0] };
        const alts = st.opts.record ? opts.slice(0, 3).map(x => ({ label: x.label, risk: x.risk })) : null;
        return pick.type === 'switch' ? { type: 'switch', to: pick.to, why: 'plan', risk: pick.risk, alts } : { type: 'move', id: pick.id, z: !!pick.z, risk: pick.risk, alts };
      },
      replace(st, side, rng, why) { return bestIn(st, side, why); },
      /** (v101) The options in the order this player takes them: with the learned chooser, its pick first. */
      ranked(st, side) {
        if (!learned) return evaluate(st, side);
        const opts = decided(st, side), lp = opts.learnedPick;
        return lp && lp !== opts[0] ? [lp, ...opts.filter(x => x !== lp)] : opts;
      },
    };
    /** The options at this position, remembered per battle (v96: so a battle plays the same whatever was played before
     *  it; helper threads share battles out in different orders); with the learned chooser, its pick too. */
    function decided(st, side) {
      let memo = memoDecisions.get(st);
      if (!memo) { memo = new Map(); memoDecisions.set(st, memo); }
      const key = sig(st, side);
      let opts = memo.get(key);
      if (!opts) {
        opts = evaluate(st, side);
        if (learned && opts.length > 1) opts.learnedPick = learnedPick(st, side, opts, learned);
        memo.set(key, opts);
      }
      return opts;
    }
    /** Who comes in next (after a faint, or after U-turn / Volt Switch / Flip Turn): the one that does best against the
     *  foe out now, counting what it takes coming in. (v103) After a faint, one that goes down before it moves (doomed)
     *  gives way to the least risky one that doesn't: the page's own rule since v83 (live.js sendInFate), now in the
     *  simulated battles too (option doomSwap). */
    function bestIn(st, side, why) {
        const foe = act(st, other(side));
        let bestI = null, bestC = Infinity;
        st[side].team.forEach((b, i) => {
          if (b.fainted || st[side].slots.includes(i)) return;
          if (!foe || foe.fainted) { if (bestI == null) bestI = i; return; }
          const bs = Object.assign(specNow(b), { entry: true });
          const fs = Object.assign(specNow(foe), { mv: threatMoves(st, foe, b), entry: false });
          const mu = E.matchup(bs, fs, Object.assign({ weather: st.weather, entry: true }, muField(st, side)));
          const c = mu.risk * value(b) + hpCost(b, mu.hpLeftPct);
          if (c < bestC) { bestC = c; bestI = i; }
        });
        // (v103) the cost above can send in a low-value Pokémon that can't take the hit (a sacrifice the play-outs found
        // costly: where the page swapped one, the swap won +0.10 a battle over 108 positions on 25 boss fights). Doomed:
        // every roll of the foe's best hit knocks it out before it moves (hazards counted), as live.js sendInFate has it.
        if (o.doomSwap && why === 'faint' && bestI != null && foe && !foe.fainted) {
          const fate = i => {
            const b = st[side].team[i], left = b.hp - hazardDamage(st, side, b);
            if (left <= 0) return { risk: 1, doomed: true };
            const pct = 100 * left / b.maxHp;
            const mu = E.matchup(Object.assign(specNow(b), { entry: true, hpPct: pct }), Object.assign(specNow(foe), { entry: false }), { weather: st.weather, entry: true });
            return { risk: mu.risk, doomed: !mu.meFirst && !!mu.threat && mu.threat.minPct >= pct };
          };
          if (fate(bestI).doomed) {
            const alt = st[side].team.map((b, i) => i).filter(i => i !== bestI && !st[side].team[i].fainted && !st[side].slots.includes(i))
              .map(i => ({ i, f: fate(i) })).filter(y => !y.f.doomed).sort((a, b) => a.f.risk - b.f.risk)[0];
            if (alt) bestI = alt.i;
          }
        }
        return bestI;
    }
  }

  // ---------------- (v101) the learned chooser ----------------
  /** Inside the played-out check's battles your side is played by the planner. The learned chooser takes one of the
   *  planner's options there instead, by weights learned from battles: about 8,000 positions from the fight logs and saved
   *  plans (none against the four late bosses it was then tested on), each of the planner's best six options played out
   *  16 times on the same dice, the weights fitted so the option it would pick does best in those battles (some positions
   *  from its own battles, so it learns what its own picks lead to). It only chooses between the planner's own pick and
   *  the planner's best switch, best attack and best status move (of its six best), on 21 numbers about each (CHOOSER),
   *  and never switches twice in a row. On fights it never saw: +0.006 ± 0.0014 a position (the best option by play-outs:
   *  +0.06). Alone, a whole battle each turn, it is no better than the planner (better on one boss, worse on another), so
   *  the fight plan keeps the planner; inside the check it was level within the noise, one boss clearly better (NOTES,
   *  v101). */
  const CHOOSER = {
    "dc": -1.880577,
    "rank0": 0.553763,
    "risk": -0.947954,
    "sw": -0.855165,
    "stat": -2.232949,
    "sureKO": 2.951954,
    "sac": 0.930121,
    "pSeq": -2.875668,
    "entry": -2.565565,
    "hpLeft": 1.915429,
    "ko": 0.6752,
    "first": 0.950934,
    "sw*myHp": 0.900686,
    "sw*foeKO": 5.337423,
    "sw*revenge": -5.665102,
    "ko*revenge": 0.366757,
    "atk*myHp": 0.801653,
    "sUp": -2.769917,
    "sPar": 8.486482,
    "sSlp": 2.429469,
    "sHeal": -0.410201,
  };
  /** The planner's best few options (by its cost), one per action. */
  function learnTop(opts) {
    const out = [], seen = new Set();
    for (const x of opts) {
      if (out.length >= 6) break;
      const key = actionKey(x.type === 'switch' ? { type: 'switch', to: x.to } : { type: 'move', id: x.id, z: !!x.z });
      if (seen.has(key)) continue;
      seen.add(key); out.push(x);
    }
    return out;
  }
  /** What the learned chooser reads about each option, by CHOOSER's names: the planner's own scoring of it (its cost
   *  above the best, whether it's the planner's pick, its risk, sure knockout, sacrifice, the chance of fainting coming in
   *  and the hit taken coming in, the HP the duel leaves), the hit it is (knockout chance, first or not), what a status
   *  move does (set-up, paralysis or sleep on a foe that can take it, healing), and the battle around it: my HP, their
   *  knockout chance on mine now, and their next Pokemon's (revenge: coming in free after a knockout, the likeliest to
   *  knock mine out as it is now, in full when it's faster, half when it isn't). */
  function optionFeatures(st, side, opts) {
    const me = act(st, side), foe = act(st, other(side));
    const live = foe && !foe.fainted;
    const myDmg = live ? bestDamage(st, me, foe) : [];
    const foeDmg = live ? bestDamage(st, foe, me) : [];
    const foeBest = foeDmg.reduce((a, b) => (b.ko > a.ko ? b : a), { ko: 0, pri: 0 });
    const myHp = me.hp / me.maxHp;
    let revenge = 0;
    for (const b of bench(st, other(side))) {
      const h = bestDamage(st, b, me).reduce((a, x) => Math.max(a, x.ko), 0);
      const fast = st.trickRoom ? speed(st, b) < speed(st, me) : speed(st, b) > speed(st, me);
      revenge = Math.max(revenge, h * (fast ? 1 : 0.5));
    }
    const minC = Math.min(...opts.map(x => x.cost));
    return opts.map((x, i) => {
      const sw = x.type === 'switch' ? 1 : 0, mm = sw ? null : meta(x.id), stat = mm && mm.cat === 'X' ? 1 : 0, atk = sw || stat ? 0 : 1;
      const d = sw ? null : myDmg.find(y => y.id === x.id), mu = x.mu || null;
      const ko = d ? d.ko : 0;
      const fx = stat ? statusEffect(x.id) : null, acc = fx ? fx.acc : 0;
      const gives = k => (fx && fx.status === k && live && canStatus(st, foe, fx.status, mm.name, me) ? acc : 0);
      return {
        dc: Math.min(3, x.cost - minC), rank0: i === 0 ? 1 : 0, risk: Math.min(1, Math.max(0, x.risk || 0)), sw, stat, sureKO: x.sureKO ? 1 : 0,
        sac: x.sac ? 1 : 0, pSeq: x.pSeq || 0, entry: (x.entryPct || 0) / 100, hpLeft: mu && mu.hpLeftPct != null ? Math.max(0, mu.hpLeftPct) / 100 : 0,
        ko, first: d && live ? (firstMover(st, me, foe, d.pri, foeBest.pri) ? 1 : 0) : 0, 'sw*myHp': sw * myHp, 'sw*foeKO': sw * foeBest.ko,
        'sw*revenge': sw * revenge, 'ko*revenge': ko * revenge, 'atk*myHp': atk * myHp,
        sUp: fx && fx.self ? Object.values(fx.self).reduce((a, v) => a + Math.max(0, v), 0) / 3 : 0, sPar: gives('par'), sSlp: gives('slp'),
        sHeal: fx && fx.heal ? Math.min(fx.heal, 1 - myHp) * 2 : 0,
      };
    });
  }
  /** The learned chooser's pick: the planner's own pick, or its best switch, best attack or best status move (of its six
   *  best), whichever scores highest on the weights W (CHOOSER); null when there's nothing to choose. No switch right
   *  after coming in by a switch (it learned from one choice at a time, and two switches in a row hand the foe free turns),
   *  and no choice when the planner's pick is a sure knockout on their last Pokemon. */
  function learnedPick(st, side, opts, W) {
    const top = learnTop(opts);
    if (top.length < 2) return null;
    // a sure knockout on their last Pokemon ends the battle: nothing to choose (it learned to weigh a switch against
    // their next Pokemon's hit, and there's none)
    if (top[0].sureKO && !bench(st, other(side)).length) return null;
    const me = act(st, side), fresh = !!(me.firstTurn && st.switchedTurn && st.switchedTurn[side] === me.enteredTurn);
    const kind = x => (x.type === 'switch' ? 's' : meta(x.id).cat === 'X' ? 'x' : 'a');
    const open = new Set([0]);
    for (const k of ['s', 'x', 'a']) {
      if (k === 's' && fresh) continue;
      const j = top.findIndex(x => kind(x) === k);
      if (j >= 0) open.add(j);
    }
    if (open.size < 2) return null;
    const f = optionFeatures(st, side, top);
    let best = 0, bs = -Infinity;
    for (const i of open) {
      let s = 0;
      for (const n in W) s += (f[i][n] || 0) * W[n];
      if (s > bs + 1e-12 || (Math.abs(s - bs) <= 1e-12 && i < best)) { bs = s; best = i; }
    }
    return top[best];
  }
  /** (v101) A list of the planner's options with the learned chooser's pick first (for the page's check). */
  function learnedFirst(st, side, opts) {
    const lp = opts && opts.length > 1 ? learnedPick(st, side, opts, CHOOSER) : null;
    return lp && lp !== opts[0] ? [lp, ...opts.filter(x => x !== lp)] : opts;
  }

  // ---------------- the player's planner in doubles ----------------
  /** Each turn: every pair of actions for your two Pokemon (a move on each target, Protect and support moves, switches),
   *  pruned to the most promising, is played out for one turn against what the boss AI will do (it picks without knowing
   *  yours), and the pair that leaves your side best off wins: Pokemon kept, HP kept, foes knocked out. */
  function doublesPlanner(opts) {
    const o = Object.assign({ hpWeight: 0.6, keep: 4, wide: false }, opts || {});   // wide (v133): every switch-in, not only the best-looking one
    // (v128) a partner trainer's Pokémon: worth less than yours (not a loss in your run), but its trainer still needs them
    const value = m => (o.values && o.values[m.key] != null ? o.values[m.key] : isPartner(m) ? 0.5 : 1);
    const memos = new WeakMap();
    // (v128) the partner trainer's AI: it picks its own Pokémon's moves and who comes in
    let allyAI = null;
    const ally = () => allyAI || (allyAI = bossPolicy());
    const allyPick = (st, side, slot, rng, peek) => ally().choose(st, side, rng || expectedDice(), false, peek, slot);
    function quickReplace(st, side) {
      const foes = actives(st, other(side));
      let best = null, bs = -1e9;
      bench(st, side).forEach(b => {
        let sc = 0;
        for (const f of foes) {
          const mine = bestDamage(st, b, f).reduce((a, x) => Math.max(a, Math.min(1, x.frac) + (x.ko >= 0.5 ? 0.5 : 0)), 0);
          const theirs = bestDamage(st, f, b).reduce((a, x) => Math.max(a, Math.min(1, x.frac) + (x.ko >= 0.5 ? 0.5 : 0)), 0);
          sc += mine - theirs + (speed(st, b) > speed(st, f) ? 0.15 : 0);
        }
        sc += 0.2 * b.hp / b.maxHp;
        if (sc > bs) { bs = sc; best = st[side].team.indexOf(b); }
      });
      return best;
    }
    const fixed = acts => ({ chooseAll: () => acts, choose: (st, side, rng, e, p, slot) => acts[slot] || { type: 'move', id: usable(act(st, side, slot), st)[0] }, replace: (st, side) => quickReplace(st, side) });
    function optionsFor(st, side, slot, aiActs) {
      const me = act(st, side, slot);
      const foes = actives(st, other(side));
      const raw = [];
      for (const id of usable(me, st)) {
        const mm = meta(id), tg = (E.mv(id) || {}).tg || 0;
        const single = !(tg === 8 || tg === 32 || tg === 16 || tg === 64);
        const zOk = mm.cat !== 'X' && zKind(st, me, id) === 'type';
        for (const z of zOk ? [false, true] : [false]) {
          if (single && foes.length) { for (const f of foes) if (!failsNow(st, f, id) || usable(me, st).length < 2) raw.push({ type: 'move', id, z, target: { side: f.side, slot: f.slot } }); }
          else raw.push({ type: 'move', id, z });
        }
      }
      // quick score to keep the most promising
      const threatened = aiActs.some(a => a.type === 'move' && meta(a.id).cat !== 'X' && (!a.target || (a.target.side === side && a.target.slot === slot)))
        || foes.some(f => bestFirst(st, f, me, null).d >= me.hp);   // (v97) or any foe can knock it out first
      for (const x of raw) {
        const mm = meta(x.id), tg = (E.mv(x.id) || {}).tg || 0;
        if (mm.cat === 'X') {
          x.q = mm.eff === PROTECT_EFF ? (threatened && !me.protectStreak ? 0.35 : -0.2) : mm.eff === 172 ? 0.25 : mm.eff === 176 ? 0.2 : 0.05;
          continue;
        }
        const hits = tg === 8 || tg === 32 ? foes : foes.filter(f => x.target && f.slot === x.target.slot);
        let q = 0;
        for (const f of hits) {
          const rr = E.rawRolls(specNow(me), specNow(f), x.id, Object.assign({ z: x.z, hits: mm.multihit ? 3 : 0 }, fieldOpts(st, f.side), pairOpts(st, me, f, x.id)));
          if (!rr || !rr.rolls.length) continue;
          const mean = rr.rolls.reduce((a, b) => a + b, 0) / rr.rolls.length;
          q += Math.min(1, mean / f.hp) + (rr.rolls[0] >= f.hp ? 0.6 : 0);
        }
        if (tg === 32) for (const ally of actives(st, side).filter(m => m !== me)) {
          const rr = E.rawRolls(specNow(me), specNow(ally), x.id, Object.assign(fieldOpts(st, side), pairOpts(st, me, ally, x.id)));
          if (rr && rr.rolls.length) q -= 1.5 * Math.min(1, rr.rolls[15] / ally.hp);
        }
        x.q = q * (mm.acc ? Math.min(100, mm.acc) / 100 : 1) - (x.z ? 0.15 : 0);
      }
      raw.sort((a, b) => b.q - a.q);
      const keep = raw.slice(0, o.keep);
      const prot = raw.find(x => meta(x.id).eff === PROTECT_EFF);
      if (prot && !keep.includes(prot)) keep.push(prot);
      // the best switch-ins
      // (v83) with a partner trainer on the same side, only your own Pokémon (spec.tr) can come in, and the partner's never switches by your hand
      const own = me.spec ? me.spec.tr : undefined;
      const sw = canSwitch(st, me) && !(me.spec && me.spec.partner) ? bench(st, side).filter(b => own == null || b.spec.tr === own).map(b => ({ type: 'switch', to: st[side].team.indexOf(b) })) : [];
      if (sw.length && o.wide) keep.push(...sw);
      else if (sw.length) {
        const pick = ownPick(st, side, slot, () => quickReplace(st, side));
        const s = sw.find(x => x.to === pick);
        if (s) keep.push(s);
      }
      return keep.length ? keep : [{ type: 'move', id: usable(me, st)[0] }];
    }
    function valueOf(st, side) {
      let v = 0;
      for (const m of st[side].team) v += m.fainted ? -1.2 * value(m) : o.hpWeight * value(m) * m.hp / m.maxHp;
      for (const m of st[other(side)].team) v -= m.fainted ? -1 : o.hpWeight * m.hp / m.maxHp;
      return v;
    }
    function sig(st, side) {
      const parts = [st.weather || '', st.terrain || '', st.trickRoom ? 1 : 0, st.turn > 1 ? 1 : 0];
      for (const s of ['p', 'a']) {
        const t = st[s];
        parts.push(t.slots.join('.'), JSON.stringify(t.hazards), t.tailwind ? 1 : 0, (t.sea ? 1 : 0) + (t.swamp ? 2 : 0) + (t.rainbow ? 4 : 0), t.screens.reflect ? 1 : 0, t.screens.light ? 1 : 0);
        for (const m of t.team) parts.push(m.fainted ? 'x' : [Math.round(20 * m.hp / m.maxHp), m.status, STATS5.map(k => m.boosts[k]).join(''), m.item || 0, m.charging || 0, m.lock || 0, m.firstTurn ? 1 : 0].join(':'));
      }
      return side + parts.join('|');
    }
    // (v97) Seen in a run: Crobat at 29% (Timmy) and Croconaw at 30% (Edmond) stayed in and were knocked out before they moved,
    // by a foe move the AI guess didn't pick. One turn against one guess can't see that, so a Pokémon left in (no switch,
    // no Protect) that a foe can knock out before it moves (one foe's hit, or two foes' at half HP or less) costs part of
    // a faint, and so does a switch-in that can faint coming in. Median rolls, the foe's move that lands first.
    const PROT_NAMES = new Set(['Protect', 'Detect', 'Spiky Shield', "King's Shield", 'Baneful Bunker', 'Obstruct', 'Silk Trap', 'Burning Bulwark']);
    function medHit(st, att, def, id) {
      const mm = meta(id); if (!mm || mm.cat === 'X') return 0;
      try { const rr = E.rawRolls(specNow(att), specNow(def), id, Object.assign(fieldOpts(st, def.side), pairOpts(st, att, def, id))); return rr && rr.rolls && rr.rolls.length ? rr.rolls[7] : 0; } catch (e) { return 0; }
    }
    function bestFirst(st, foe, me, myId) {
      let best = 0, by = null;
      const pd = myId != null ? priorityOf(st, me, myId) : 0;
      for (const id of usable(foe, st)) {
        const pa = priorityOf(st, foe, id), sa = speed(st, foe), sd = speed(st, me);
        const first = pa !== pd ? pa > pd : (st.trickRoom ? sa < sd : sa > sd);
        if (!first) continue;
        const d = medHit(st, foe, me, id); if (d > best) { best = d; by = id; }
      }
      return { d: best, by };
    }
    function bestAny(st, foe, me) {
      let best = 0, by = null;
      for (const id of usable(foe, st)) { const d = medHit(st, foe, me, id); if (d > best) { best = d; by = id; } }
      return { d: best, by };
    }
    /** The foes' answer that knocks out one of yours before it moves: for each of your Pokémon left in (no switch, no
     *  Protect) or coming in, the foe moves that land first and would knock it out (one foe's, or two foes' together at
     *  half HP or less; a switch-in takes the strongest hit coming in). Returns {acts, w} for the most valuable one, or null. */
    function punish(st, side, combo, aiActs) {
      const foes = actives(st, other(side));
      let best = null;
      actives(st, side).forEach((me, k) => {
        const a = combo[k]; if (!a) return;
        let who = me, hits;
        if (a.type === 'switch') {
          who = st[side].team[a.to]; if (!who || who.fainted) return;
          hits = foes.map(f => Object.assign({ f }, bestAny(st, f, who)));
        } else {
          if (a.type === 'move' && (PROT_NAMES.has((meta(a.id) || {}).name) || meta(a.id).eff === PROTECT_EFF)) return;
          hits = foes.map(f => Object.assign({ f }, bestFirst(st, f, me, a.type === 'move' ? a.id : null)));
        }
        hits = hits.filter(h => h.by != null && h.d > 0).sort((x, y) => y.d - x.d);
        if (!hits.length) return;
        let use = null, w = 0;
        if (hits[0].d >= who.hp) { use = [hits[0]]; w = 0.6; }
        else if (hits.length > 1 && hits[0].d + hits[1].d >= who.hp && (a.type === 'switch' || who.hp <= who.maxHp / 2)) { use = hits.slice(0, 2); w = 0.4; }
        if (!use) return;
        const acts = aiActs.slice();
        for (const h of use) {
          const i = foes.indexOf(h.f); if (i < 0) continue;
          acts[i] = { type: 'move', id: h.by, target: { side, slot: me.slot } };
        }
        (best = best || []).push({ acts, w });
      });
      return best;
    }
    function decide(st, side) {
      // (v96) remembered per battle, like the singles planner
      let memo = memos.get(st);
      if (!memo) { memo = new Map(); memos.set(st, memo); }
      const key = sig(st, side);
      if (memo.has(key)) return memo.get(key);
      const aiActs = st.policies[other(side)].chooseAll ? st.policies[other(side)].chooseAll(st, other(side), expectedDice(), true) : [];
      const slots = st[side].slots.map((idx, slot) => ({ slot, m: st[side].team[idx] })).filter(x => x.m && !x.m.fainted);
      const forced = x => x.m.charging || (x.m.rampage && x.m.lock) || x.m.recharge;
      const lists = slots.map(x => (forced(x) ? [{ type: 'move', id: usable(x.m, st)[0], target: x.m.chargeTarget ? { side: x.m.chargeTarget.side, slot: x.m.chargeTarget.slot } : undefined }]
        : isPartner(x.m) ? [Object.assign({}, allyPick(st, side, x.slot, null, true), { partner: true })] : optionsFor(st, side, x.slot, aiActs)));
      const combos = [];
      const rec = (k, acc) => {
        if (k === lists.length) { combos.push(acc.slice()); return; }
        for (const opt of lists[k]) {
          if (opt.type === 'switch' && acc.some(a => a.type === 'switch' && a.to === opt.to)) continue;
          if (opt.z && acc.some(a => a.z)) continue;
          acc.push(opt); rec(k + 1, acc); acc.pop();
        }
      };
      rec(0, []);
      const rng = expectedDice();
      let best = null, bestV = -1e9;
      const scored = [];
      for (const combo of combos) {
        const c = cloneState(st);
        c.policies = { [side]: fixed(combo), [other(side)]: fixed(aiActs) };
        playTurn(c, rng);
        let vt = valueOf(c, side);
        // (v97) and against the foes' answer that knocks one of yours out before it moves, weighted in
        const pn = o.noDanger ? null : punish(st, side, combo, aiActs);
        if (pn) {
          // each of yours that the foes could knock out first is its own answer: the worst one counts
          let worst = Infinity, w = 0;
          for (const x of pn) {
            const c2 = cloneState(st);
            c2.policies = { [side]: fixed(combo), [other(side)]: fixed(x.acts) };
            playTurn(c2, rng);
            const vx = valueOf(c2, side);
            if (vx < worst) { worst = vx; w = x.w; }
          }
          if (worst < vt) vt = (1 - w) * vt + w * worst;
        }
        const v = vt - combo.filter(a => a.type === 'switch').length * 0.03 + 0.001 * combo.reduce((s, a) => s + (a.q || 0), 0);
        scored.push({ combo, v });
        if (v > bestV) { bestV = v; best = combo; }
      }
      scored.sort((x, y) => y.v - x.v);
      const out = { acts: best || [], alts: scored.slice(0, 3), top: scored.slice(0, o.top || 4), ai: aiActs, base: valueOf(st, side) };
      memo.set(key, out);
      return out;
    }
    return {
      kind: 'doubles-planner',
      decide,
      chooseAll(st, side, rng) {
        const d = decide(st, side);
        // (v128) the partner's battlers: its AI's own pick with this battle's dice (its ties go either way)
        const mons = st[side].slots.map((i, slot) => ({ slot, m: st[side].team[i] })).filter(x => x.m && !x.m.fainted);
        return d.acts.map((a, k) => (a.partner && mons[k] && isPartner(mons[k].m) && !rng.expected ? allyPick(st, side, mons[k].slot, rng, false) : Object.assign({}, a, { risk: 0, why: a.type === 'switch' ? 'plan' : undefined })));
      },
      choose(st, side, rng, explain, peek, slot) { return this.chooseAll(st, side, rng)[slot || 0] || { type: 'move', id: usable(act(st, side, slot || 0), st)[0] }; },
      replace(st, side, rng, why, slot) {
        const here = st[side].team[st[side].slots[slot || 0]];
        return isPartner(here) ? ally().replace(st, side, rng || expectedDice(), why, slot || 0) : quickReplace(st, side);
      },
    };
  }

  // ---------------- the boss AI, ported from the engine (ai.js) ----------------
  const AI = (typeof createAI === 'function' ? createAI : require('./ai.js'))({
    E, meta, usable, act, other, bench, alive, speed, priorityOf, canStatus, hitChance, specNow, fieldOpts, pairOpts, formAbility, itemName, hasType, grounded,
    hazardDamage, expectedDice, SETUP, EFFECT_BOOST, EFFECT_DROP, zKind, SELF_DROP, actives, canSwitch, NO_TRACE, megaTarget, canLoseItem });
  function bossPolicy(opts) { return AI.policy(opts); }

  // ---------------- running battles ----------------
  /** The leads come out: the lead event, then entry effects with the faster Pokemon's ability first (so the slower one's weather wins). */
  function begin(st, rng) {
    const names = side => actives(st, side).map(m => m.name).join(' and ');
    st.events.push({ turn: 0, type: 'lead', p: act(st, 'p').key, a: act(st, 'a').key, pAll: actives(st, 'p').map(m => m.key), aAll: actives(st, 'a').map(m => m.key) });
    log(st, `You lead with ${names('p')}; the boss leads with ${names('a')}`, 'switch');
    if (st.fieldWx && st.weather === st.fieldWx) log(st, `${{ Rain: 'It is raining', Sun: 'The sunlight is strong', Sand: 'A sandstorm is raging' }[st.fieldWx] || st.fieldWx} here, all battle long`);
    for (const m of actives(st, 'p').concat(actives(st, 'a')).sort((x, y) => speed(st, y) - speed(st, x))) onEntry(st, m.side, rng, m.slot);
    return st;
  }
  /** (v128) A partner trainer on your side (Brendan with you against Archer and Ariana at Silph Co.): opts.ally is its
   *  team. Yours are trainer 0 and lead slot 0; its Pokémon are trainer 1, marked partner, and lead slot 1. Its trainer
   *  picks their moves (the game's AI) and who comes in after a faint, and they never count as your losses. lead: yours
   *  only (a number, or the first of a list). */
  function withAlly(playerSpecs, o) {
    if (!o || !o.doubles || !Array.isArray(o.ally) || !o.ally.length) return null;
    const mine = playerSpecs.map(s => Object.assign({}, s, { tr: 0 }));
    const ally = o.ally.map((s, i) => Object.assign({}, s, { tr: 1, partner: true, key: s.key || 'ally' + i }));
    const l = [].concat(o.lead == null ? 0 : o.lead)[0];
    return { specs: mine.concat(ally), lead: [l != null && l >= 0 && l < mine.length ? l : 0, mine.length] };
  }
  const isPartner = m => !!(m && m.spec && m.spec.partner);
  /** (v135) How many of yours have fainted: a partner trainer's don't count (the turn check counted them as your losses). */
  const lostOf = st => st.p.team.filter(m => m.fainted && !isPartner(m)).length;
  function runBattle(playerSpecs, bossSpecs, opts) {
    let o = opts || {};
    const wa = withAlly(playerSpecs, o);
    if (wa) { playerSpecs = wa.specs; o = Object.assign({}, o, { lead: wa.lead }); }
    const st = newBattle(playerSpecs, bossSpecs, o);
    const rng = o.expected ? expectedDice() : mulberry32(o.seed || 1);
    st.policies = { p: o.player || (st.size > 1 ? doublesPlanner(o.plannerOpts) : plannerPolicy(o.plannerOpts)), a: o.ai || bossPolicy() };
    begin(st, rng);
    while (!st.over && st.turn < (o.maxTurns || 80)) playTurn(st, rng);
    if (!st.over) { st.over = true; st.winner = 'timeout'; }
    return st;
  }

  /** One battle with real luck (damage rolls, crits, misses, the boss AI's own picks), recorded for the battle screen.
   *  mode 'bad': try new seeds (up to tries) for a battle where you lose a Pokemon or the fight, to watch what goes
   *  wrong. Returns the script, the seed (the next untried one when nothing was found) and how many were tried. */
  function sampleBattle(playerSpecs, bossSpecs, opts) {
    const o = opts || {};
    let seed = (o.seed >>> 0) || 1;
    const tries = o.mode === 'bad' ? (o.tries || 150) : 1;
    const base = { lead: o.lead, plannerOpts: o.plannerOpts, maxTurns: o.maxTurns || 60, doubles: o.doubles, ally: o.ally || null };
    for (let k = 0; k < tries; k++, seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) {
      if (o.mode === 'bad') {
        const st = runBattle(playerSpecs, bossSpecs, Object.assign({ seed }, base));
        if (st.winner === 'p' && !st.p.team.some(m => m.fainted && !isPartner(m))) continue;
      }
      const rec = runBattle(playerSpecs, bossSpecs, Object.assign({ seed, record: true }, base));
      return { script: scriptOf(rec), seed, tries: k + 1 };
    }
    return { script: null, seed, tries };
  }

  /** Battle k of every option meets the same dice: its seed depends only on the plan's seed and k. Options are
   *  compared on the same luck (common random numbers), and more battles can be added to an option later. */
  const seedAt = (base, k) => ((Math.imul((base >>> 0) || 1, 7919) + Math.imul(k, 104729) + 1) >>> 0) || 1;
  /** What one battle is worth in a nuzlocke: a win without losses is 1, each Pokemon lost costs 0.2, and losing the
   *  fight (the end of the run) is -1. Options are ranked by the average, so a sure win with one loss beats a coin
   *  flip between a clean win and the end of the run. */
  const utilityOf = (won, lost) => (won ? 1 - 0.2 * lost : -1);
  // (v100) k: how many of theirs went down in each battle (the planner's search tells lost battles apart by it)
  const emptyRes = () => ({ runs: 0, wins: 0, noLoss: 0, losses: 0, lossBy: {}, causes: {}, turns: 0, faced: {}, u: [], w: [], l: [], k: [] });
  function finishRes(res) {
    const n = res.runs || 1;
    res.pWin = res.wins / n; res.pNoLoss = res.noLoss / n; res.expLosses = res.losses / n; res.avgTurns = res.turns / n;
    return res;
  }
  function mergeRes(total, r) {
    total.runs += r.runs; total.wins += r.wins; total.noLoss += r.noLoss; total.losses += r.losses; total.turns += r.turns;
    for (const k in r.lossBy) total.lossBy[k] = (total.lossBy[k] || 0) + r.lossBy[k];
    for (const k in r.causes) total.causes[k] = (total.causes[k] || 0) + r.causes[k];
    for (const a in r.faced) { const f = total.faced[a] || (total.faced[a] = {}); for (const k in r.faced[a]) f[k] = (f[k] || 0) + r.faced[a][k]; }
    for (const key of ['u', 'w', 'l', 'k']) for (const x of r[key] || []) (total[key] || (total[key] = [])).push(x);
    return finishRes(total);
  }
  /** The odds without the per-battle lists (what the page shows). */
  const oddsOnly = r => { if (!r) return r; const { u, w, l, k, ...rest } = r; return rest; };
  /** The average and standard error of a[k] - b[k] over their first n battles (the same dice for both). */
  function paired(a, b, n) {
    n = Math.min(n == null ? Infinity : n, a.length, b.length);
    if (!n) return { mean: 0, se: 0, n: 0 };
    let s = 0, s2 = 0;
    for (let k = 0; k < n; k++) { const d = a[k] - b[k]; s += d; s2 += d * d; }
    const mean = s / n, v = n > 1 ? Math.max(0, (s2 - n * mean * mean) / (n - 1)) : 0;
    return { mean, se: Math.sqrt(v / n), n };
  }
  /** Every one of the first n battles went the same way. */
  const flat = (u, n) => { n = Math.min(n, u.length); for (let k = 1; k < n; k++) if (u[k] !== u[0]) return false; return true; };
  const meanOf = (u, n) => { n = Math.min(n, u.length); let s = 0; for (let k = 0; k < n; k++) s += u[k]; return n ? s / n : 0; };

  /** Many simulated battles of one lineup: odds and the most common losses. Battle i gets the dice of battle from + i. */
  function simulate(playerSpecs, bossSpecs, opts) {
    const o = Object.assign({ runs: 200, seed: 7, from: 0 }, opts || {});
    const pl = o.player || (o.doubles ? doublesPlanner(o.plannerOpts) : plannerPolicy(o.plannerOpts));
    const res = emptyRes();
    for (let i = 0; i < o.runs; i++) {
      const st = runBattle(playerSpecs, bossSpecs, Object.assign({}, o, { seed: seedAt(o.seed, o.from + i), player: pl }));
      res.runs++; res.turns += st.turn;
      const won = st.winner === 'p';
      if (won) res.wins++;
      const lost = st.events.filter(e => e.type === 'faint' && e.side === 'p' && !isPartner(st.p.team.find(m => m.key === e.key)));
      if (!lost.length && won) res.noLoss++;
      res.losses += lost.length;
      res.u.push(utilityOf(won, lost.length)); res.w.push(won ? 1 : 0); res.l.push(lost.length);
      res.k.push(st.events.filter(e => e.type === 'faint' && e.side === 'a').length);
      for (const e of st.events) {
        if (e.type !== 'decide' || !e.p) continue;
        const f = res.faced[e.am] || (res.faced[e.am] = {});
        const k = e.pm + '|' + (e.p.type === 'switch' ? 'switch:' + st.p.team[e.p.to].key : 'move:' + e.p.id);
        f[k] = (f[k] || 0) + 1;
      }
      for (const e of lost) {
        res.lossBy[e.key] = (res.lossBy[e.key] || 0) + 1;
        const k = `${e.name}: ${e.cause}`;
        res.causes[k] = (res.causes[k] || 0) + 1;
      }
    }
    return finishRes(res);
  }

  const tick = () => new Promise(r => setTimeout(r, 0));
  /** Same as simulate(), but yields to the page every few battles and reports progress. */
  async function simulateAsync(playerSpecs, bossSpecs, opts, onBattle) {
    const o = Object.assign({ runs: 200, seed: 7, chunk: 6, from: 0 }, opts || {});
    // (v134) with helpers, one chunk goes to them too: the six search's first round is six battles for each of up to a
    // hundred swaps, and "more than one chunk" played every one of them here, one after another, with the helpers idle
    if (canPool(o)) return simPooled(playerSpecs, bossSpecs, o, onBattle, o.chunk);
    const total = emptyRes();
    const player = o.player || (o.doubles ? doublesPlanner(o.plannerOpts) : plannerPolicy(o.plannerOpts));
    for (let i = 0; i < o.runs; i += o.chunk) {
      const n = Math.min(o.chunk, o.runs - i);
      mergeRes(total, simulate(playerSpecs, bossSpecs, Object.assign({}, o, { runs: n, from: o.from + i, player })));
      if (onBattle) onBattle(n);
      await tick();
      if (o.low && runner && runner.wait) await runner.wait();   // (v147) a battle is on: the deeper search waits here too
      if (o.stop && o.stop()) throw new Error('stopped');
    }
    return finishRes(total);
  }

  // ---- the next action, checked by playing the battle out from here (singles) ----
  const actionKey = a => (a.type === 'switch' ? 's:' + a.to : (a.z ? 'z:' : 'm:') + a.id);
  /** The actions worth checking now: the planner's best few, plus its best attack and its best switch when they aren't
   *  among them. Each is { type, id, z } or { type, to } with the planner's key, label, risk and cost. None when the
   *  move is forced (a lock, a charge, a recharge) or in doubles. opts.sure (v99): a sure knockout is checked too. */
  function candidateActions(st, side, opts) {
    const o = Object.assign({ top: 4 }, opts || {});
    side = side || 'p';
    const me = act(st, side);
    if (st.size > 1 || !me || me.fainted || me.charging || (me.rampage && me.lock) || me.recharge) return [];
    const pl = o.player || plannerPolicy(o.plannerOpts);
    // (v101) in the order the player takes them: with the learned chooser, its pick first (the check's own pick)
    const list = o.options || (pl.ranked ? pl.ranked(st, side) : pl.evaluate(st, side));
    // (v92) a sure knockout before they move: nothing to play out (the played-out check overruled such picks in a run).
    // (v99) The live battle checks it too (sure): the check decides every turn (taking a sure knockout can still lose
    // the battle, e.g. into a revenge kill the check sees)
    if (list[0] && list[0].sureKO && !o.sure) return [];
    const out = [];
    const add = x => {
      if (!x) return;
      const a = x.type === 'switch' ? { type: 'switch', to: x.to } : { type: 'move', id: x.id, z: !!x.z };
      const key = actionKey(a);
      if (!out.some(c => c.key === key)) out.push(Object.assign(a, { key, label: x.label, risk: x.risk, cost: x.cost }, x.sac ? { sac: true } : {}));
    };
    list.slice(0, o.top).forEach(add);
    add(list.find(x => x.type !== 'switch'));
    add(list.find(x => x.type === 'switch'));
    // (v140) and every other attack of the one that's out: the quick estimate ranked a 90% answer fifth in a run, and it was
    // never played out. The check's first round drops the weak ones
    list.filter(x => x.type !== 'switch' && x.id != null && meta(x.id).cat !== 'X').forEach(add);
    // (Dec 14) staying in likely loses this Pokemon: play out every switch that isn't a sacrifice too (up to three), so
    // a switch the quick estimate got wrong (a paralyzed Gardevoir that drains back what it takes) still gets its battles
    const stay = list.find(x => x.type !== 'switch');
    if (!stay || stay.risk >= 0.5) list.filter(x => x.type === 'switch' && !x.sac).slice(0, 3).forEach(add);
    return out;
  }
  /** Each action played out from this battle to its end, many times: the boss AI with its real coin flips and real
   *  dice, the planner for you after the first turn. Battle k of every action gets the same dice (seed k), so they're
   *  compared on the same luck. In rounds: an action clearly behind the best so far (by more than z standard errors of
   *  the paired difference) gets no more battles; the last round only goes to the best and the planner's own pick.
   *  Yields the share done between battles; returns { n, pick, best, list } where list has, for each action,
   *  { key, label, n, pWin, pNoLoss, expLosses, u, vs: { mean, se } (against the best) }; losses count only Pokemon
   *  that faint from here on. pick is the planner's own pick unless the best beats it by more than zPick standard errors
   *  (and 0.02). */
  // (v96) one played-out battle of an action: battle k of the check (its dice are seed k)
  function playOut(st0, c, k, o, pl, ai, before) {
    const s = cloneState(st0);
    const first = s.turn + 1;
    if (c.type === 'combo') {
      // (v96) a double battle: both of yours' actions for the first turn, then the doubles planner
      const acts = c.acts.map(x => Object.assign({}, x));
      s.policies = { p: {
        chooseAll: (s2, sd, rng) => (s2.turn === first ? acts : pl.chooseAll(s2, sd, rng)),
        choose: (s2, sd, rng, e, pk, slot) => (s2.turn === first && acts[slot] ? acts[slot] : pl.choose(s2, sd, rng, e, pk, slot)),
        replace: (...x) => pl.replace(...x), decide: pl.decide }, a: ai };
    } else {
      const a = c.type === 'switch' ? { type: 'switch', to: c.to } : { type: 'move', id: c.id, z: !!c.z };
      s.policies = { p: { choose: (s2, sd, rng, e, pk, slot) => (s2.turn === first ? a : pl.choose(s2, sd, rng, e, pk, slot)), replace: (...x) => pl.replace(...x), evaluate: pl.evaluate }, a: ai };
    }
    const rng = mulberry32(seedAt(o.seed, k));
    while (!s.over && s.turn < first - 1 + o.maxTurns) playTurn(s, rng);
    return { won: s.winner === 'p', lost: lostOf(s) - before };
  }
  /** Battles from..from+n-1 of one action: { u, w, l, clean } lists. */
  function playRange(st0, c, from, n, o, pl, ai, before) {
    const out = { u: [], w: [], l: [], clean: [] };
    for (let k = from; k < from + n; k++) {
      const x = playOut(st0, c, k, o, pl, ai, before);
      out.u.push(utilityOf(x.won, x.lost)); out.w.push(x.won ? 1 : 0); out.l.push(x.lost); out.clean.push(x.won && !x.lost ? 1 : 0);
    }
    return out;
  }
  const checkDefaults = o => Object.assign({ rounds: [16, 16, 32], seed: 101, z: 2, zPick: 1.5, maxTurns: 60, closeRound: 0 }, o || {});
  // (v103) the player in the check's play-outs: the planner without the send-in swap (doomSwap), which helps it alone
  // and in the plans' battles but, in the play-outs, cost the check on one of the four late bosses (NOTES, v103). The
  // page still swaps after a real faint (live.js sendInFate)
  const checkPlayer = po => plannerPolicy(Object.assign({ doomSwap: false }, po || {}));
  /** The check's rounds. Yields the battles it wants next ([{ row, from, n }]) and is sent their lists back
   *  ([{ u, w, l, clean }] in the same order); returns the result (see checkGen). In rounds: an action clearly behind
   *  the best so far (by more than z standard errors of the paired difference) gets no more battles; the last round only
   *  goes to the best and the planner's own pick. (v96) closeRound: battles more for those two when the pick is still a
   *  close call after the last round. */
  function* checkCore(st0, cands, o) {
    const rows = cands.map((c, i) => ({ c, i, u: [], w: [], l: [], clean: [] }));
    if (rows.length < 2) return { n: 0, pick: cands[0] || null, best: cands[0] || null, list: [] };
    let done = 0;
    const mean = row => meanOf(row.u, row.u.length);
    const bestOf = list => list.reduce((x, y) => (mean(y) > mean(x) + 1e-9 || (Math.abs(mean(y) - mean(x)) <= 1e-9 && y.i < x.i) ? y : x));
    const take = function* (alive, n) {
      const req = alive.map(row => ({ row, from: row.u.length, n }));
      const outs = yield req;
      req.forEach((q, j) => { const x = outs[j]; for (const key of ['u', 'w', 'l', 'clean']) for (const v of x[key]) q.row[key].push(v); done += x.u.length; });
    };
    let alive = rows.slice();
    for (let r = 0; r < o.rounds.length && alive.length > 1; r++) {
      if (r === o.rounds.length - 1) {   // the last round: the best so far and the planner's own pick (or the runner-up)
        const best = bestOf(alive), mine = alive.find(x => x.i === 0);
        const next = mine && mine !== best ? mine : bestOf(alive.filter(x => x !== best));
        alive = [best, next];
      }
      yield* take(alive, o.rounds[r]);
      const best = bestOf(alive);
      alive = alive.filter(row => { if (row === best) return true; const d = paired(best.u, row.u); return !(d.mean > o.z * d.se && d.mean > 0.02); });
      // (v99) the leader so far, as each round finishes (the card shows it while the check deepens)
      if (o.onRound && r < o.rounds.length - 1) o.onRound(result(r + 1));
    }
    // (v96) still a close call between the best and the planner's own pick: more battles for both
    if (o.closeRound > 0) {
      const n0 = Math.max(...rows.map(x => x.u.length)), top = rows.filter(x => x.u.length === n0);
      const best = bestOf(top), mine = rows[0];
      if (mine !== best && mine.u.length === n0) {
        const d = paired(best.u, mine.u);
        if (d.mean > 0 && d.mean <= Math.max(0.02, (o.zPick + 1) * d.se)) {
          if (o.onRound) o.onRound(result(o.rounds.length, true));   // (v99) the answer so far, while the close call deepens
          yield* take([best, mine], o.closeRound);
        }
      }
    }
    return result(o.rounds.length);
    /** The answer from the battles so far (round: how many rounds are done; partial before the last, or with more to come). */
    function result(round, more) {
      const n = Math.max(...rows.map(x => x.u.length));
      const best = bestOf(rows.filter(x => x.u.length === n));
      const list = rows.map(row => ({ key: row.c.key || actionKey(row.c), label: row.c.label, n: row.u.length, pWin: meanOf(row.w, row.w.length), pNoLoss: meanOf(row.clean, row.clean.length),
        expLosses: meanOf(row.l, row.l.length), u: mean(row), vs: row === best ? { mean: 0, se: 0, n: row.u.length } : paired(row.u, best.u) })).sort((x, y) => (y.n - x.n) || (y.u - x.u));
      const mine = rows[0], gain = paired(best.u, mine.u);
      // (Dec 13) a sacrifice (a switch-in that likely faints coming in) has to win clearly in the played-out battles too
      // (Dec 14) ...and a choice that lost nobody in any of its battles, against a pick that loses one now and then (a
      // crit on a 35% Arbok), needs only to be clearly ahead, not ahead by 0.02: in a nuzlocke a death is for good
      const noLoss = !best.c.sac && meanOf(best.l, best.l.length) === 0 && meanOf(mine.l, mine.l.length) >= 0.03;
      const bar = best.c.sac && !mine.c.sac ? Math.max(0.1, (o.zPick + 1) * gain.se) : noLoss ? Math.max(0.005, o.zPick * gain.se) : Math.max(0.02, o.zPick * gain.se);
      // (v103) a pick dropped in a round as clearly behind doesn't come back when the best is ahead of it on the battles
      // they share: its fewer battles made the bar wider than the gap that dropped it (a switch 0.44 behind a sure
      // knockout over 16 battles, kept against a bar of 0.50). Rare: 2 of 464 checks on 29 boss fights kept a dropped
      // pick, one of them ahead on its battles (dropped behind another). A sacrifice still has to clear its own bar
      const dropped = mine.u.length < n && !(best.c.sac && !mine.c.sac) && gain.mean > 0.02;
      const pick = best !== mine && (gain.mean > bar || dropped) ? best.c : mine.c;
      return Object.assign({ n, pick, best: best.c, list, battles: done }, more || round < o.rounds.length ? { partial: true, round } : {});
    }
  }
  /** Each action played out from this battle to its end, many times: the boss AI with its real coin flips and real
   *  dice, the planner for you after the first turn. Battle k of every action gets the same dice (seed k), so they're
   *  compared on the same luck. Yields the share done between battles; returns { n, pick, best, list } where list has, for
   *  each action, { key, label, n, pWin, pNoLoss, expLosses, u, vs: { mean, se } (against the best) }; losses count only
   *  Pokemon that faint from here on. pick is the planner's own pick unless the best beats it by more than zPick
   *  standard errors (and 0.02), or a round dropped it and the best is ahead of it (v103). */
  function* checkGen(st0, cands, opts) {
    const o = checkDefaults(opts);
    const before = lostOf(st0);
    const pl = o.player || (st0.size > 1 ? doublesPlanner() : checkPlayer(o.plannerOpts));
    const ai = o.ai || bossPolicy();
    const total = checkTotal(o, cands.length);
    const core = checkCore(st0, cands, o);
    let step = core.next(), done = 0;
    while (!step.done) {
      const outs = [];
      for (const q of step.value) {
        const out = { u: [], w: [], l: [], clean: [] };
        for (let k = q.from; k < q.from + q.n; k++) {
          const x = playRange(st0, q.row.c, k, 1, o, pl, ai, before);
          for (const key of ['u', 'w', 'l', 'clean']) out[key].push(x[key][0]);
          done++;
          yield Math.min(0.99, done / Math.max(total, done + 1));
        }
        outs.push(out);
      }
      step = core.next(outs);
    }
    return step.value;
  }
  const checkTotal = (o, nc) => nc < 2 ? 0 : o.rounds.reduce((sum, n, r) => sum + n * (r === o.rounds.length - 1 ? 2 : nc), 0);
  function checkActionsSync(st0, cands, opts) { const g = checkGen(st0, cands, opts); let r; while (!(r = g.next()).done); return r.value; }
  async function checkActions(st0, cands, opts) {
    const o = opts || {}, progress = o.onProgress || (() => {}), stop = o.stop || (() => false);
    // (v96) with helper threads: each round's battles are shared out between them (the same battles, the same answer)
    if (runner && !o.player && !o.ai && runner.lanes() > 1) return checkPooled(st0, cands, checkDefaults(o), progress, stop);
    const g = checkGen(st0, cands, o);
    let r, k = 0;
    while (!(r = g.next()).done) if (++k % (o.chunk || 4) === 0) { progress(r.value); await tick(); if (stop()) throw new Error('stopped'); }
    return r.value;
  }
  async function checkPooled(st0, cands, o, progress, stop) {
    const total = checkTotal(o, cands.length), plain = Object.assign({}, st0, { policies: null, log: [], events: [] });
    const core = checkCore(st0, cands, o);
    let step = core.next(), done = 0;
    while (!step.done) {
      const parts = [];
      for (const q of step.value) {
        const size = Math.max(2, Math.ceil(q.n / Math.max(1, Math.ceil(runner.lanes() * 1.5 / step.value.length))));
        for (let f = q.from; f < q.from + q.n; f += size) {
          const n = Math.min(size, q.from + q.n - f);
          parts.push({ q, f, p: runner.run({ kind: 'play', st: plain, c: { type: q.row.c.type, id: q.row.c.id, z: !!q.row.c.z, to: q.row.c.to, acts: q.row.c.acts }, from: f, n,
            o: { seed: o.seed, maxTurns: o.maxTurns, plannerOpts: o.plannerOpts || null } }, stop).then(x => { done += n; progress(Math.min(0.99, done / Math.max(total, done + 1))); return x; }) });
        }
      }
      const got = await Promise.all(parts.map(x => x.p));
      if (stop()) throw new Error('stopped');
      const outs = step.value.map(q => {
        const out = { u: [], w: [], l: [], clean: [] };
        parts.forEach((x, j) => { if (x.q === q) for (const key of ['u', 'w', 'l', 'clean']) for (const v of got[j][key]) out[key].push(v); });
        return out;
      });
      step = core.next(outs);
    }
    return step.value;
  }
  // ---- (v96) helper threads: the worker hands sim.js a runner that shares battles out between them ----
  let runner = null;
  /** r: { lanes() how many can play at once, run(job, stop, low) → Promise of runJob(job) on some thread, after the others when low }; null: none. */
  function setRunner(r) { runner = r || null; }
  /** One batch of battles, as a helper thread plays it. kind 'sim': battles from..from+runs-1 of a lineup (simulate's
   *  result); kind 'play': battles from..from+n-1 of one action from a live battle (playRange's lists). */
  function runJob(job) {
    if (job.kind === 'sim') return simulate(job.specs, job.team, job.opts);
    if (job.kind === 'play') {
      const st0 = job.st, o = Object.assign({ seed: 101, maxTurns: 60 }, job.o);
      const pl = st0.size > 1 ? doublesPlanner() : checkPlayer(o.plannerOpts);
      return playRange(st0, job.c, job.from, job.n, o, pl, bossPolicy(), lostOf(st0));
    }
    throw new Error('unknown job ' + job.kind);
  }
  /** Battles from..from+runs-1 of a lineup on the helper threads, in pieces of `size`; their results merged in order. */
  async function simPooled(playerSpecs, bossSpecs, o, onBattle, size) {
    const parts = [];
    for (let f = 0; f < o.runs; f += size) {
      const n = Math.min(size, o.runs - f);
      const opts = { runs: n, from: o.from + f, seed: o.seed, lead: o.lead, plannerOpts: o.plannerOpts || null, doubles: !!o.doubles, ally: o.ally || null };
      parts.push(runner.run({ kind: 'sim', specs: playerSpecs, team: bossSpecs, opts }, o.stop, o.low).then(r => { if (onBattle) onBattle(n); return r; }));
    }
    const total = emptyRes();
    for (const r of await Promise.all(parts)) mergeRes(total, r);
    return finishRes(total);
  }
  const canPool = o => runner && runner.lanes() > 1 && !o.player && !o.ai && !o.record && !o.expected;
  /** A singles player that checks its choice each turn by playing the battle out (checkActions); for testing how much
   *  the check helps. */
  function checkedPolicy(opts) {
    const o = opts || {};
    const pl = plannerPolicy(o.plannerOpts);
    const pol = {
      evaluate: pl.evaluate, replace: (...x) => pl.replace(...x), vetoes: 0,
      choose(st, side, rng, e, pk, slot) {
        const a = pick(st, side, rng, e, pk, slot);
        if (!o.stayVeto || side !== 'p' || pk) return a;
        const v = stayVeto(st, side, a, pl);
        if (v !== a) pol.vetoes++;
        return v;
      },
    };
    function pick(st, side, rng, e, pk, slot) {
      // the page's candidates (its top four and the extras: candidateActions' defaults). Until this fix an unset top here
      // reached candidateActions as top: undefined, so every option the planner listed was played out, not the page's few
      const cands = side === 'p' && !pk ? candidateActions(st, side, Object.assign({ player: pl, sure: !!o.sure }, o.top ? { top: o.top } : {})) : [];
      if (cands.length < 2) return pl.choose(st, side, rng, e, pk, slot);
      const res = checkActionsSync(st, cands, Object.assign({}, o.check, { player: checkPlayer(o.plannerOpts), seed: (o.seed || 101) + 7 * st.turn }));
      return { type: res.pick.type, id: res.pick.id, z: !!res.pick.z, to: res.pick.to };
    }
    return pol;
  }
  /** (option stayVeto of checkedPolicy, off; for testing) A pick that stays in when the boss's predicted move knocks
   *  yours out before it can move (every damage roll; it moves first, or yours is asleep or frozen; 90% accuracy or
   *  more; no Sturdy or Focus Sash at full HP): switch instead, to the planner's best switch whose newcomer takes that
   *  move and stays up on every roll (hazards counted). None: the pick stands. Asked for as a narrow rule after three
   *  faints against a predicted knockout; v83 had a wider one (any pick that likely faints), dropped with the others in
   *  v99. */
  function stayVeto(st, side, a, pl) {
    if (!a || a.type !== 'move' || st.size > 1) return a;
    const me = act(st, side), foe = act(st, other(side));
    if (!me || me.fainted || !foe || foe.fainted || me.charging || me.recharge || (me.rampage && me.lock) || !canSwitch(st, me)) return a;
    const ai = st.policies[other(side)].choose(st, other(side), expectedDice(), false, true);
    if (!ai || ai.type !== 'move' || (meta(ai.id).cat === 'X' && !E.isMetronome(ai.id))) return a;
    const mm = meta(ai.id), fo = fieldOpts(st, side);
    const rolls = (b, hp) => E.rawRolls(specNow(foe), Object.assign(specNow(b), { hpPct: 100 * hp / b.maxHp }), ai.id, Object.assign({ hits: mm.multihit ? 3 : 0 }, fo));
    const rr = rolls(me, me.hp);
    if (!rr || !rr.rolls.length || Math.min(...rr.rolls) < me.hp || hitChance(st, foe, me, mm) < 0.9) return a;
    if (me.hp === me.maxHp && (sturdyHolds(foe, me, ai.id) || itemName(me) === 'Focus Sash')) return a;
    const stuck = (me.status === 'slp' && (me.sleep || 0) > 0) || me.status === 'frz';
    if (!stuck && !firstMover(st, foe, me, priorityOf(st, foe, ai.id), priorityOf(st, me, a.id))) return a;
    for (const x of pl.evaluate(st, side)) {
      if (x.type !== 'switch') continue;
      const b = st[side].team[x.to], left = b.hp - hazardDamage(st, side, b);
      if (left <= 0) continue;
      const r2 = rolls(b, left);
      if (!r2 || !r2.rolls.length || Math.max(...r2.rolls) < left) return { type: 'switch', to: x.to, why: 'veto' };
    }
    return a;
  }

  /** (v96) A double battle's best few pairs of actions (the doubles planner's one-turn look), as candidates for
   *  checkActions: { type: 'combo', acts, key }. The planner's own pick first.
   *  (v133) The four best were often one idea four times (a sleeping Pokémon's Cut, Sludge, Superpower and Dig, or a
   *  paralyzed one's three Water moves) and never "switch it out", which lost far fewer when played out. So the best ways
   *  to switch each one out (two) and both (one) join them, with every switch-in looked at (wide). The four stay: swapped
   *  for the switches, some turns lost a good attack and more Pokémon. */
  function doublesCands(st, side, opts) {
    const pol = st.policies && st.policies[other(side)] ? st.policies[other(side)] : bossPolicy();
    const look = pl => { const c = cloneState(st); c.policies = { [side]: pl, [other(side)]: pol }; return pl.decide(c, side).top || []; };
    const plain = a => ({ type: a.type, id: a.id, z: !!a.z, to: a.to, target: a.target ? { side: a.target.side, slot: a.target.slot } : undefined });
    const keyFor = acts => 'c:' + acts.map(a => actionKey(a) + (a.target ? '@' + a.target.slot : '')).join('+');
    const kind = x => x.combo.map(a => (a.type === 'switch' ? 's' : 'm')).join(''), pick = look((opts && opts.player) || doublesPlanner({ top: (opts && opts.top) || 4 })).slice();
    if (!(opts && opts.player)) {
      const left = { sm: 2, ms: 2, ss: 1, s: 2 }, seen = new Set(pick.map(x => keyFor(x.combo)));
      // the same switch-in with another of the partner's moves isn't another idea
      const same = (x, y) => kind(x) === kind(y) && x.combo.every((a, k) => a.type !== 'switch' || a.to === y.combo[k].to);
      for (const x of pick) if (left[kind(x)] > 0) left[kind(x)]--;
      for (const x of look(doublesPlanner({ top: 1000, wide: true }))) {
        if (!(left[kind(x)] > 0) || seen.has(keyFor(x.combo)) || pick.some(y => same(x, y))) continue;
        left[kind(x)]--; pick.push(x);
      }
    }
    return pick.map(x => x.combo.map(plain)).map((acts, i) => ({ type: 'combo', acts, key: keyFor(acts), rank: i }));
  }
  /** (v96) A doubles player that checks each turn's pair of actions by playing the battle out; for testing the check. */
  function checkedDoublesPolicy(opts) {
    const o = opts || {};
    const pl = doublesPlanner();
    return {
      kind: 'doubles-checked', decide: pl.decide, replace: (...x) => pl.replace(...x),
      chooseAll(st, side, rng) {
        const cands = doublesCands(st, side);
        if (cands.length < 2) return pl.chooseAll(st, side, rng);
        const res = checkActionsSync(st, cands, Object.assign({ rounds: [8, 8, 16], maxTurns: 40 }, o.check, { seed: (o.seed || 101) + 7 * st.turn }));
        return res.pick.acts.map(a => Object.assign({}, a));
      },
      choose(st, side, rng, e, pk, slot) { return this.chooseAll(st, side, rng)[slot || 0] || pl.choose(st, side, rng, e, pk, slot); },
    };
  }

  // ---- a six and a lead from the one-on-one matchups alone (no battles) ----
  const VSP = { safe: 3, ok: 2, risky: 1, lose: 0 };
  /** Greedy cover of their team: each pick is the Pokemon that adds the most where the six so far is weakest.
   *  grid[i][j]: E.matchup of your Pokemon i against their Pokemon j. Indices into grid. */
  function coverSix(grid, size) {
    const chosen = [], nFoes = grid.length ? grid[0].length : 0;
    const covered = new Array(nFoes).fill(0);
    while (chosen.length < Math.min(size || 6, grid.length)) {
      let bi = -1, bg = -1;
      grid.forEach((row, i) => {
        if (chosen.includes(i)) return;
        const g = row.reduce((s, m, j) => s + Math.max(0, VSP[m.verdict] - covered[j]) * 10 + (1 - m.risk), 0);
        if (g > bg) { bg = g; bi = i; }
      });
      chosen.push(bi);
      for (let j = 0; j < nFoes; j++) covered[j] = Math.max(covered[j], VSP[grid[bi][j].verdict]);
    }
    return chosen;
  }
  /** The best leads by the matchups against their lead (two in doubles: pairs from the four best, or from all of them
   *  with all). row(i): i's row. */
  function bestLeads(idxs, row, count, doubles, all) {
    if (!doubles) return idxs.slice().sort((a, b) => (row(a)[0].risk - row(b)[0].risk) || (row(b)[0].hpLeftPct - row(a)[0].hpLeftPct)).slice(0, count);
    const vs = i => [0, 1].filter(j => row(i)[j]).reduce((sum, j) => sum + VSP[row(i)[j].verdict] - row(i)[j].risk, 0);
    const top = idxs.slice().sort((a, b) => vs(b) - vs(a)).slice(0, all ? idxs.length : 4);
    const pairs = [];
    for (let x = 0; x < top.length; x++) for (let y = x + 1; y < top.length; y++) pairs.push([top[x], top[y]]);
    const out = pairs.sort((p1, p2) => (vs(p2[0]) + vs(p2[1])) - (vs(p1[0]) + vs(p1[1]))).slice(0, count);
    return out.length ? out : [top.slice(0, 2)];
  }
  /** Six and a lead from the matchups: everyone when there are six or fewer, else the greedy cover; the lead with the
   *  lowest risk against theirs. { idxs, lead } (lead: an index into grid, two in doubles) or null with nobody. */
  function quickPick(grid, doubles, size) {
    if (!grid.length) return null;
    const idxs = grid.length <= (size || 6) ? grid.map((_, i) => i) : coverSix(grid, size);
    return { idxs, lead: bestLeads(idxs, i => grid[i], 1, doubles)[0] };
  }

  /** How the way you go changes the odds in the next big fight. Every option meets the same luck: battle k of the next
   *  big fight gets the same dice whichever way you went, and so does battle k of each fight on the way and the catch
   *  drawn in each area. So options are compared on the same battles (common random numbers).
   *  input: {
   *    now: [spec]: your Pokemon as they are (each with a key); the fights on the way are fought with these,
   *    fights: [{ team, doubles, ban: [keys that can't take part] }]: fights on the way, their levels as they'd be now,
   *    big: { team, doubles, ban },
   *    options: [{ mine: [spec], the same Pokemon as they'd be at the big fight (same keys, same order as now),
   *      steps: [{ fight: j } | { pool: id, rows: [{ spec, p, fam }] } | { gift: spec }] }]
   *  }
   *  A fight on the way that's lost ends the run, and whoever faints in one is gone. A catch is one draw from its
   *  table (a family already caught on this run doesn't count: the dupes clause); catches and gifts join for the big
   *  fight. Who goes in: the six and lead from the matchups (quickPick), worked out again for whoever is left.
   *  Returns { fights: [odds of each fight on the way with all of yours as they are now], options: [{ runs, pWin,
   *  pNoLoss (no losses in the big fight), pClean (won it and lost nobody on the way either), expLosses, way: { pLoss: lost one or more on the way, pEnd: the run ended on the way, lost: average lost
   *  there }, u, w }] } where u is each battle's utilityOf (everyone lost on the way counts) and w a win of the big
   *  fight. opts: { runs, seed, onProgress(frac, text), stop() true to give up (throws 'stopped') }. */
  async function routeOdds(input, opts) {
    const o = Object.assign({ runs: 120, seed: 23, chunk: 4 }, opts || {});
    const progress = o.onProgress || (() => {}), stop = o.stop || (() => false);
    const N = o.runs, now = input.now || [], fights = input.fights || [], big = input.big;
    const sig = sp => JSON.stringify([sp.key, sp.s, sp.lv, sp.nat, sp.ab, sp.it || 0, sp.mv, sp.iv || 0, sp.ev || 0]);
    // each fight: its team, matchup rows worked out once per Pokemon, a six and a lead per group of Pokemon
    // (v128) ally: a partner trainer's team on your side (you bring size of yours)
    const arenaOf = (f, id, seed) => ({ id, team: f.team, doubles: !!f.doubles, ally: f.doubles && Array.isArray(f.ally) && f.ally.length ? f.ally : null, size: f.size || 6, ban: new Set(f.ban || []), seed });
    const arenas = fights.map((f, j) => arenaOf(f, 'w' + j, seedAt(o.seed, 7001 + j)));
    const bigArena = arenaOf(big, 'big', seedAt(o.seed, 7000));
    const rowMemo = new Map(), pickMemo = new Map(), battleMemo = new Map();
    const rowFor = (ar, sp) => {
      const k = ar.id + '|' + sig(sp);
      let r = rowMemo.get(k);
      if (!r) { r = ar.team.map(b => E.matchup(Object.assign({}, sp, { entry: true }), Object.assign({}, b, { entry: true }))); rowMemo.set(k, r); }
      return r;
    };
    const pickFor = (ar, specs) => {
      const k = ar.id + '|' + specs.map(sig).join('/');
      let p = pickMemo.get(k);
      if (!p) {
        const ok = specs.filter(sp => !ar.ban.has(sp.key));
        const pairs = ar.doubles && !ar.ally, q = quickPick(ok.map(sp => rowFor(ar, sp)), pairs, ar.ally ? ar.size : 6);
        p = q ? { six: q.idxs.map(i => ok[i]), lead: pairs ? [].concat(q.lead).map(l => q.idxs.indexOf(l)) : q.idxs.indexOf(q.lead),
          player: ar.doubles ? doublesPlanner() : plannerPolicy() } : null;
        pickMemo.set(k, p);
      }
      return p;
    };
    let played = 0, last = 0;
    const total = N * (fights.length + (input.options || []).length);
    /** Battle k of a fight with these Pokemon: { won, lost: keys of those who fainted }. */
    async function battle(ar, specs, k) {
      const key = ar.id + '|' + specs.map(sig).join('/') + '|' + k;
      if (battleMemo.has(key)) return battleMemo.get(key);
      const p = pickFor(ar, specs);
      let out;
      if (!p) out = { won: false, lost: [] };
      else {
        const st = runBattle(p.six, ar.team, { seed: seedAt(ar.seed, k), lead: p.lead, doubles: ar.doubles, ally: ar.ally, player: p.player });
        out = { won: st.winner === 'p', lost: st.events.filter(e => e.type === 'faint' && e.side === 'p' && !isPartner(st.p.team.find(m => m.key === e.key))).map(e => e.key) };
      }
      battleMemo.set(key, out);
      if (++played - last >= o.chunk) { last = played; progress(Math.min(0.99, played / total), `${played} battles simulated`); await tick(); if (stop()) throw new Error('stopped'); }
      return out;
    }
    // each fight on the way with all of yours as they are now
    const fightOdds = [];
    for (const ar of arenas) {
      const r = emptyRes();
      for (let k = 0; k < N; k++) {
        const b = await battle(ar, now, k);
        r.runs++; if (b.won) r.wins++; if (b.won && !b.lost.length) r.noLoss++; r.losses += b.lost.length;
        r.u.push(utilityOf(b.won, b.lost.length)); r.w.push(b.won ? 1 : 0); r.l.push(b.lost.length);
      }
      fightOdds.push(finishRes(r));
    }
    // each option, battle by battle
    const outs = [];
    for (const op of input.options || []) {
      const byKey = new Map((op.mine || now).map(sp => [sp.key, sp]));
      const r = Object.assign(emptyRes(), { clean: 0, way: { pLoss: 0, pEnd: 0, lost: 0 } });
      for (let k = 0; k < N; k++) {
        let alive = now.slice(), lostWay = 0, ended = false;
        const extra = [], fams = new Set();
        for (const s of op.steps || []) {
          if (s.fight != null) {
            const b = await battle(arenas[s.fight], alive, k);
            lostWay += b.lost.length;
            if (b.lost.length) alive = alive.filter(sp => !b.lost.includes(sp.key));
            if (!b.won || !alive.length) { ended = true; break; }
          } else if (s.pool != null) {
            const rows = s.rows.filter(x => !fams.has(x.fam));
            const sum = rows.reduce((a, x) => a + x.p, 0);
            if (!sum) continue;
            let u = mulberry32(seedAt(seedAt(o.seed, 9001 + s.pool), k))() * sum;
            const x = rows.find(y => (u -= y.p) < 0) || rows[rows.length - 1];
            fams.add(x.fam); extra.push(x.spec);
          } else if (s.gift) extra.push(s.gift);
        }
        r.runs++;
        if (lostWay) r.way.pLoss++;
        r.way.lost += lostWay;
        if (ended) { r.way.pEnd++; r.u.push(-1); r.w.push(0); r.l.push(lostWay); continue; }
        const b = await battle(bigArena, alive.map(sp => byKey.get(sp.key) || sp).concat(extra), k);
        if (b.won) r.wins++;
        if (b.won && !b.lost.length) r.noLoss++;
        if (b.won && !b.lost.length && !lostWay) r.clean++;
        r.losses += b.lost.length;
        r.u.push(utilityOf(b.won, lostWay + b.lost.length)); r.w.push(b.won ? 1 : 0); r.l.push(lostWay + b.lost.length);
      }
      finishRes(r);
      r.pClean = r.clean / N;
      r.way = { pLoss: r.way.pLoss / N, pEnd: r.way.pEnd / N, lost: r.way.lost / N };
      outs.push(r);
    }
    progress(1, `${played} battles simulated`);
    return { runs: N, fights: fightOdds, options: outs, battles: played };
  }

  /** (v132) What each catch would do for a six in one fight, played out: each goes in for each of the six in turn (their
   *  moves, items and lead as they are), on the same battles. input: { six, lead, team, cands: [{ id, specs }] } (specs:
   *  one for each ability it can have); opts: runs (the last round), top, seed. First 12 battles for every place, then 36
   *  more for each catch's best two, then the best few (top) on fresh battles next to the six as it is, so the winner of
   *  many short races isn't judged on its own luck. { base, rows: [{ id, out, win, clean, runs }], battles }, best first. */
  async function catchOdds(input, opts) {
    const o = Object.assign({ runs: 160, top: 6, seed: 77, onProgress: null, stop: null }, opts || {});
    const { six, team } = input, lead = input.lead || 0, cands = input.cands || [];
    let played = 0;
    const total = cands.reduce((n, c) => n + c.specs.length * (six.length * 12 + 72), 0) + (o.top + 1) * o.runs;
    const play = async (specs, runs, from, seed) => {
      if (o.stop && o.stop()) throw new Error('stopped');
      const r = await simulateAsync(specs, team, { runs, from, seed, lead });
      played += runs; if (o.onProgress) o.onProgress(Math.min(0.99, played / total), `${played} battles simulated`);
      return { u: r.u.slice(), pWin: r.pWin, pNoLoss: r.pNoLoss };
    };
    const put = (sp, k) => six.map((x, i) => (i === k ? sp : x)), mean = u => u.reduce((s, v) => s + v, 0) / (u.length || 1);
    const rows = [];
    for (const c of cands) {
      // you get one of its abilities at random: each has its own best place, and the catch counts as their average
      const parts = [];
      for (const sp of c.specs) {
        const at = await Promise.all(six.map(async (_, k) => ({ k, u: (await play(put(sp, k), 12, 0, o.seed)).u })));
        const two = at.sort((a, b) => mean(b.u) - mean(a.u) || a.k - b.k).slice(0, 2);
        await Promise.all(two.map(async x => { x.u = x.u.concat((await play(put(sp, x.k), 36, 12, o.seed)).u); }));
        two.sort((a, b) => mean(b.u) - mean(a.u) || a.k - b.k);
        parts.push({ sp, k: two[0].k, m: mean(two[0].u) });
      }
      if (parts.length) rows.push({ id: c.id, parts, m: mean(parts.map(x => x.m)) });
    }
    rows.sort((a, b) => b.m - a.m);
    const fresh = o.seed + 100003, base = await play(six, o.runs, 0, fresh), out = [];
    for (const r of rows.slice(0, o.top)) {
      const n = Math.max(40, Math.round(o.runs / r.parts.length));
      const res = await Promise.all(r.parts.map(x => play(put(x.sp, x.k), n, 0, fresh)));
      out.push({ id: r.id, out: six[r.parts[0].k].key, win: mean(res.map(x => x.pWin)), clean: mean(res.map(x => x.pNoLoss)), runs: n * res.length });
    }
    out.sort((a, b) => b.win - a.win);
    if (o.onProgress) o.onProgress(1, `${played} battles simulated`);
    return { base: { win: base.pWin, clean: base.pNoLoss, runs: o.runs }, rows: out, tried: rows.map(r => r.id), battles: played };
  }

  /** (v132) planFight, and when its plan wins under `again` of the time, once more on other dice, the two compared on the
   *  same battles (the first stays unless the second is clearly ahead). One search can settle on a poor six: on a saved
   *  box three searches in four found a team that won 60 to 65%, the fourth one that won 25%. A good plan costs no more. */
  async function planFightTwice(roster, bossSpecs, opts) {
    const o = opts || {}, again = o.again || 0, on = o.onProgress || (() => {});
    if (o.harder && roster.length > (o.ally && o.ally.length ? o.size || 3 : 6)) return planHarder(roster, bossSpecs, o);
    if (!again) return planFight(roster, bossSpecs, o);
    const first = await planFight(roster, bossSpecs, Object.assign({}, o, { onProgress: on }));
    if (!(first.odds.pWin < again)) return first;
    const second = await planFight(roster, bossSpecs, Object.assign({}, o, { seed: (o.seed || 11) + 5077, onProgress: (f, t) => on(f, `Looking for a better six: ${t}`),
      keep: { idxs: first.lineup, specs: first.scored.map(x => Object.assign({}, roster.find(r => r.key === x.key), x)), lead: first.lead } }));
    const pick = second.kept ? first : second;
    if (pick === second) pick.keptVs = first.kept ? second.keptVs : first.keptVs || null;   // against the plan you had, not the first search's
    pick.battles = first.battles + second.battles;
    return pick;
  }

  /** (v137) Think harder with a bench to pick from: two searches on dice the plan hasn't seen. One carries on from the six
   *  you have (or, without a plan, from the other's), one starts over; both may swap up to six times, not twice. Before,
   *  it went over the plan's own search again (the same start, the same dice) with more battles, and mostly came back
   *  with the same plan. The plan you have is in the race and stays unless a new one is clearly ahead. */
  const HARDER_SEARCH = { passes: 6, finalRuns: 400 };
  async function planHarder(roster, bossSpecs, opts) {
    const on = opts.onProgress || (() => {}), seed = opts.seed || 11, had = opts.keep || null;
    const o = Object.assign({}, opts, HARDER_SEARCH, { harder: false });
    const search = (k, start, also) => planFight(roster, bossSpecs, Object.assign({}, o, { seed: seed + 7001 * (k + 1), start: start || undefined, also,
      onProgress: (f, t) => on((k + f) / 2, `${start ? 'Building on your plan' : 'Starting over'}: ${t}`) }));
    const first = await search(0, had && had.idxs, null);
    const mine = first.kept ? null : { idxs: first.lineup, specs: first.scored.map(x => Object.assign({}, roster.find(m => m.key === x.key), x)), lead: first.lead };
    // the second one's final battles settle all three: its own pick, the first one's (also) and the plan you have
    // (v154) opts.seen: a six that beat this trainer in an earlier run, for the second one to start from
    const second = await search(1, o.seen && o.seen.length === first.lineup.length ? o.seen : had ? null : first.lineup, mine);
    const pick = second.also ? first : second;
    pick.keptVs = second.keptVs;
    pick.battles = first.battles + second.battles;
    return pick;
  }

  // ---------------- (v147) the deeper search: several searches, a playoff between their teams, and how sure it is ----------------
  // One search is one draw: on eight saved boss fights five sets of dice gave two to five different sixes, and a clearly
  // better one was missed on four. No set of dice is better than another, but the best of a few, played off on battles
  // none of them has seen, is. The player's word for best: "Nobody faints". Averaged over the dice on eight saved boss
  // fights, nobody faints 70.5% with one search, 74.7% with a second and the playoff, 76.0% with a third, 77.3% with a
  // fourth; each costs about as long as the quick plan. So two more. (Searches that count a faint for more than the usual
  // did no better: the playoff is what counts it.)
  const DEEP = { searches: 2, rounds: [100, 250, 500, 1000, 1500], sureRuns: 1000, playSeed: 700001, z: 2 };
  const cleanOf = res => res.w.map((w, k) => (w && !res.l[k] ? 1 : 0));
  // What a battle is worth in the playoff: nobody fainting is what counts, and a lost fight, which ends the run, counts as
  // much as five won ones with a faint. (Tried first: never a team that wins clearly less often. It gave up 9 points of
  // nobody faints for 1 point of wins on a saved fight.) And no amount of wins buys a team that's clearly worse at nobody
  // faints: that's a trade only the player makes, so the two are left level and the card says what each is better at
  const WIN_WORTH = 4;
  /** Two teams on the same first n battles, z standard errors apart to count: { d (in points of nobody faints), c, beats, loses }. */
  function faceOff(a, b, n, z) {
    const d = paired(a.v, b.v, n), c = paired(a.c, b.c, n), up = (x, s) => s * x.mean > 0 && s * x.mean > z * x.se;
    // ahead for sure on the two together, or for sure on nobody faints and not behind on the two together
    const wins = s => (up(d, s) && !up(c, -s)) || (up(c, s) && s * d.mean > 0);
    return { d, c, beats: wins(1), loses: wins(-1) };
  }
  /** entries: [{ specs, lead (the index or two of them in specs), six (a name for its six, whatever their moves), changes
   *  (how many it asks for), own (the plan you have) }]. Everyone plays the first round; one that's clearly behind the
   *  best drops out, the rest play on. The plan you have stays unless another is clearly better; between new ones too
   *  close to call, the one that asks for the fewest changes. Yields { pick, rival (the best with another six), sure,
   *  n, list }: sure 'clear' (every other six is clearly behind), 'close' (one isn't), 'only' (no other six came up). */
  async function playoff(entries, bossSpecs, opts) {
    const o = Object.assign({}, DEEP, opts || {}), z = o.z, on = o.onBattles || (() => {}), stop = o.stop || (() => false);
    const list = entries.map((e, i) => Object.assign({ i }, e, { res: emptyRes(), c: [], v: [] }));
    const play = async (x, n) => {
      const have = x.res.runs; if (have >= n) return;
      if (stop()) throw new Error('stopped');
      const r = await simulateAsync(x.specs, bossSpecs, { runs: n - have, from: have, seed: o.playSeed, lead: x.lead, plannerOpts: o.plannerOpts, doubles: !!o.doubles, ally: o.ally || null, low: o.low, stop: o.stop }, on);
      mergeRes(x.res, r); x.c = cleanOf(x.res); x.v = x.c.map((c, k) => c + WIN_WORTH * x.res.w[k]);
    };
    const all = async (xs, n) => { if (canPool(o)) await Promise.all(xs.map(x => play(x, n))); else for (const x of xs) await play(x, n); };
    const own = list.find(x => x.own) || null;
    const by = n => (a, b) => meanOf(b.v, n) - meanOf(a.v, n) || meanOf(b.res.u, n) - meanOf(a.res.u, n) || (a.changes || 0) - (b.changes || 0) || a.i - b.i;
    // looking after every round finds a "clear" gap by luck now and then: early on it takes a wider one
    const zAt = n => (n <= 250 ? z + 1 : n < o.sureRuns ? z + 0.5 : z), perfect = x => x.c.every(c => c === 1);
    let alive = list, n = 0, top = null;
    for (const r of o.rounds) {
      n = r; await all(alive, n);
      top = alive.slice().sort(by(n))[0];
      for (const x of alive) if (x !== top && faceOff(x, top, n, zAt(n)).loses) x.beaten = true;
      alive = alive.filter(x => !x.beaten);
      if (alive.length === 1 || alive.every(perfect)) break;
      // nothing left to settle: every one left is the same six, and the plan you have isn't in doubt
      if (n >= o.sureRuns && alive.every(x => x.six === top.six) && (!own || own === top || own.beaten)) break;
      // four go on at most: the best, the plan you have, the best with another six, the next best
      const next = alive.slice().sort(by(n)), rival = next.find(x => x.six !== top.six);
      alive = [...new Set([top, own && !own.beaten ? own : null, rival, ...next].filter(Boolean))].slice(0, 4);
    }
    // too close to call: the plan you have stays, else the one with the fewest changes that's within two points
    const dirtier = (x, y) => { const c = paired(x.c, y.c, Math.min(x.c.length, y.c.length)); return c.mean < 0 && -c.mean > z * c.se; };
    let pick = top;
    if (own && !own.beaten) pick = own;
    else pick = alive.filter(x => meanOf(x.v, n) >= meanOf(top.v, n) - 0.02 && !(own && dirtier(x, own))).sort((a, b) => (a.changes || 0) - (b.changes || 0) || by(n)(a, b))[0] || (own && dirtier(top, own) ? own : top);
    // its odds, on enough battles that luck in the early rounds isn't what's shown
    if (!perfect(pick)) await play(pick, Math.min(o.sureRuns, o.rounds[o.rounds.length - 1]));
    // how sure: against the best with another six, on as many battles as it takes
    const others = list.filter(x => x.six !== pick.six), at = x => Math.min(x.res.runs, pick.res.runs);
    const closer = (a, b) => (a.beaten ? 1 : 0) - (b.beaten ? 1 : 0) || paired(b.v, pick.v, at(b)).mean - paired(a.v, pick.v, at(a)).mean;
    const rival = others.slice().sort(closer)[0] || null;
    if (rival && !rival.beaten && !(perfect(rival) && perfect(pick))) {
      const m = Math.max(pick.res.runs, rival.res.runs); await all([pick, rival], m);
      if (faceOff(rival, pick, m, z).loses) rival.beaten = true;
    }
    const left = rival && !rival.beaten;
    const odds = x => oddsOnly(x.res), short = r => ({ runs: r.runs, pWin: r.pWin, pNoLoss: r.pNoLoss, expLosses: r.expLosses });
    const m = rival ? at(rival) : 0;
    return { pick, own, top, list, n: pick.res.runs, sure: !others.length ? 'only' : left ? 'close' : 'clear', rival, rivalOdds: rival ? short(rival.res) : null, odds: odds(pick), pickOdds: short(pick.res), ownOdds: own ? short(own.res) : null,
      gap: rival ? paired(pick.c, rival.c, m) : null, vsOwn: own && own !== pick ? Object.assign({ n: Math.min(own.res.runs, pick.res.runs) }, faceOff(pick, own, Math.min(own.res.runs, pick.res.runs), z)) : null };
  }
  /** (v147) Who plays in the playoff: the plan you have (had) and every search's finalists, each once. */
  function deepEntries(roster, had, results) {
    const sig = sp => [sp.key, sp.nat, sp.it || 0, (sp.mv || []).slice().sort((a, b) => a - b).join('.')].join('/'), size = results[0].lineup.length;
    const changesOf = (idxs, specs) => idxs.reduce((s, i, k) => { const a = roster[i], b = specs[k]; return s + (a.nat === b.nat ? 0 : 1) + ((a.it || null) === (b.it || null) ? 0 : 1) + (b.mv || []).filter(id => !(a.mv || []).includes(id)).length; }, 0);
    const entries = [], seen = new Set();
    const add = (idxs, specs, lead, more) => {
      if (!idxs || idxs.length !== size) return;
      const k = specs.map(sig).sort().join(';') + '|' + [].concat(lead).join(','); if (seen.has(k)) return; seen.add(k);
      const at = [].concat(lead).map(l => idxs.indexOf(l));
      entries.push(Object.assign({ idxs, specs, leadIdx: lead, lead: Array.isArray(lead) ? at : at[0], six: idxs.slice().sort((a, b) => a - b).join(','), changes: changesOf(idxs, specs) }, more));
    };
    if (had) add(had.idxs, had.specs, had.lead, { own: true });
    results.forEach((r, k) => (r.finalists || []).forEach(f => add(f.idxs, f.specs, f.lead, { from: r, f, k })));
    return entries;
  }
  /** (v147) The deeper search behind a quick plan (opts.keep: the plan you have, { idxs, specs, lead }): searches on dice
   *  it hasn't seen, then the playoff between all their best teams and it. The answer is a plan as planFight makes one,
   *  its odds from the playoff, with kept (yours stays) and sure: { state, teams, sixes, searches, n, gap, rival }. */
  async function planDeep(roster, bossSpecs, opts) {
    const o = Object.assign({}, DEEP, opts || {}), tell = o.onProgress || (() => {}), stop = o.stop || (() => false), seed = o.seed || 11, had = o.keep || null;
    let far = 0; const on = (f, t) => { far = Math.max(far, f); tell(far, t); };
    const share = 0.85, results = [], once = new Map();
    for (let k = 0; k < o.searches; k++) {
      if (stop()) throw new Error('stopped');
      results.push(await planFight(roster, bossSpecs, Object.assign({}, o, { harder: false, keep: null, seed: seed + 7001 * (k + 1) + 100003 * (o.round || 0), finalists: true, share: once,
        onProgress: (f, t) => on(share * (k + f) / o.searches, `Search ${k + 1} of ${o.searches}: ${t}`) })));
    }
    const entries = deepEntries(roster, had, results);
    let played = 0; const most = entries.length * o.rounds[0] + 4 * (o.rounds[o.rounds.length - 1] - o.rounds[0]);
    const P = await playoff(entries, bossSpecs, Object.assign({}, o, { playSeed: o.playSeed + 1009 * (o.round || 0), onBattles: k => { played += k; on(Math.min(0.99, share + (1 - share) * Math.min(1, played / most)), `Playoff of the best ${entries.length} teams: ${played} battles`); } }));
    const p = P.pick, battles = results.reduce((s, r) => s + r.battles, 0) + played;
    const sure = { state: P.sure, teams: entries.length, sixes: new Set(entries.map(e => e.six)).size, searches: o.searches + (had ? 1 : 0), n: P.n,
      gap: P.gap, rival: P.rival ? { lineup: P.rival.idxs, odds: P.rivalOdds, changes: P.rival.changes } : null };
    const keptVs = had && P.ownOdds ? { n: P.n, kept: P.ownOdds, rival: p.own ? P.rivalOdds : P.pickOdds, d: P.vsOwn ? P.vsOwn.c : P.gap ? { mean: -P.gap.mean, se: P.gap.se, n: P.gap.n } : { mean: 0, se: 0, n: 0 }, clean: true } : null;
    const run = runBattle(p.specs, bossSpecs, { expected: true, record: true, lead: p.lead, plannerOpts: o.plannerOpts, maxTurns: 60, doubles: !!o.doubles, ally: o.ally || null });
    on(1, 'Done');
    const base = { lineup: p.idxs, lead: p.leadIdx, odds: P.odds, script: scriptOf(run), battles, sure, kept: !!p.own, keptVs, deep: true };
    if (p.own) return Object.assign({ doubles: !!o.doubles, size: p.idxs.length }, base);
    const f = p.f, r = p.from;
    const info = !f.info || f.use === 'none' ? null : f.use === 'moves' ? f.info.map(x => Object.assign({}, x, { it: x.itFrom, nat: x.natFrom, gIt: 0, gNat: 0 })) : f.use === 'gear' ? f.info.map(x => Object.assign({}, x, { mv: (x.mvFrom || []).slice(), teach: [], gMv: 0 })) : f.info;
    return Object.assign({}, r, { finalists: undefined, baseOdds: null, baseLineup: null, baseLead: null, gain: null, tried: null, close: [], use: f.use, setup: info,
      scored: p.specs.map(sp => ({ key: sp.key, s: sp.s, lv: sp.lv, nat: sp.nat, ab: sp.ab, it: sp.it || null, mv: (sp.mv || []).slice() })) }, base);
  }

  const PLAN_HARDER = { screenRuns: 24, leadRuns: 48, finalRuns: 400, passes: 3, firstLook: false };
  /** Pick six, their moves, held items and natures, and a lead for one boss, then simulate the plan.
   *  Every option is played on the same dice (battle k of each meets the same luck). Options that are clearly worse
   *  drop out early, close ones get more battles, and the ones still too close to call come back as toss-ups.
   *  roster: player specs (alive Pokemon, each with key and label). bossSpecs: boss specs in party order (with their
   *  habits, when known). onProgress(fraction, text) is called as work proceeds.
   *  (v100) The six and the lead come from a search by battles, not from the one-on-one matchups: the greedy cover of
   *  their team is only where it starts. Every swap of one of the six for anyone on the bench is played, in rounds (the
   *  best third go on to more battles each round), then every lead (every pair in doubles), and again from the winner
   *  when it changed (passes, 2).
   *  setup(specsOfSix): optional; hands back moves, held items and natures for these six ({ specs, info, counts }: info
   *  may list other sets of four it weighed, info[k].alts; counts: how many of each held item there are). They're tried
   *  whole and in parts (moves only; items and natures only) against the six as they are, and (v100) for the two
   *  closest other sixes too, whole; the best of the two best sixes each get their lead raced again before one goes
   *  on; then one Pokemon at a time, each of its changes alone and each of its other sets of four, and only what does
   *  clearly better on the same battles is kept. baseOdds: the six as they are, with their best lead, same battles. */
  async function planFight(roster, bossSpecs, opts) {
    // (v103) harder: the "Think harder" button when there's no bench to pick from (else planHarder, v137): twice the
    // battles for each choice (about twice the time)
    const o = Object.assign({ screenRuns: 8, leadRuns: 16, finalRuns: 200, seed: 11, z: 2, passes: 2, keepFirst: 1 / 3, keepLater: 1 / 3, contenders: 0, ready: true, firstLook: true, polish: 2 }, opts || {},
      opts && opts.harder ? PLAN_HARDER : {});
    if (o.closeRuns == null) o.closeRuns = Math.round(1.5 * o.finalRuns);
    const progress = o.onProgress || (() => {});
    const plannerOpts = o.plannerOpts, doubles = !!o.doubles;
    // (v128) a partner trainer on your side (opts.ally: its team; Brendan at Silph Co.): you bring opts.size (3) and lead
    // with one, its first leads beside yours, and its trainer plays its own (runBattle's withAlly)
    const ally = doubles && Array.isArray(o.ally) && o.ally.length ? o.ally : null;
    const size = ally ? Math.max(1, Math.min(6, o.size || 3)) : 6, pairs = doubles && !ally;
    const rowOf = r => bossSpecs.map(b => E.matchup(Object.assign({}, r, { entry: true }), Object.assign({}, b, { entry: true })));
    // (v105) ready (on): the six and the lead are searched with each Pokemon at its best for this fight, from every move it
    // can have and every held item you own (setup(one, { fresh: true })), not as it's set up now: planning again after
    // making some of a plan's changes searched a different field and could bring a different six (seen in a run: 80%,
    // 58%, 72% before one fight). Items there are counted as if you had one each; the six that wins then gets its real
    // changes (with the items as you have them) and the race against your Pokemon as they are, as before.
    const sameSpec = (a, b) => a === b || (a.nat === b.nat && (a.it || null) === (b.it || null) && (a.mv || []).join('.') === (b.mv || []).join('.'));
    let ready = null; const readyInfo = [];
    if (o.ready && o.setup && roster.length) {
      progress(0, 'Weighing each Pokémon’s best moves and items');
      ready = [];
      for (const r of roster) {
        // the same specs however it's set up now: its best nature outright, and its moves in one order (the order of its
        // moves can tip a close choice in a battle, and so the dice)
        // (v147) the same for every search of a deeper one (opts.share): worked out once
        const kept = o.share && o.share.get(r.key), su = kept ? JSON.parse(kept) : await o.setup([r], { fresh: true, bestNature: true });
        if (o.share && !kept) o.share.set(r.key, JSON.stringify(su || null));
        const sp = su && su.specs && su.specs[0];
        readyInfo.push(su && su.info && su.info[0] ? su.info[0] : null);
        ready.push(sp ? Object.assign({}, sp, { mv: (sp.mv || []).slice().sort((a, b) => a - b) }) : r);
      }
    }
    const bestOf = i => (ready ? ready[i] : roster[i]);
    // the one-on-one matchups: where the search starts, and the order of options that tie in battles (grid: your Pokemon
    // as they are, for the page; sgrid: as the search has them)
    const grid = roster.map(rowOf);
    const sgrid = ready ? ready.map((sp, i) => (sp === roster[i] ? grid[i] : rowOf(sp))) : grid;
    const score = i => sgrid[i].reduce((s, m) => s + VSP[m.verdict] - m.risk, 0);
    // a six's matchup rows with the specs they'd go in with (changed ones are worked out again)
    const rowsFor = (idxs, specs) => { const m = new Map(); idxs.forEach((i, k) => m.set(i, sameSpec(specs[k], roster[i]) ? grid[i] : sameSpec(specs[k], bestOf(i)) ? sgrid[i] : rowOf(specs[k]))); return m; };
    // the best leads by the matchups against their lead (two in doubles); all: every one of the six (every pair)
    const leadsOf = (idxs, rows, count, all) => bestLeads(idxs, i => rows.get(i), count, pairs, all);
    const sameLead = (a, b) => [].concat(a).join(',') === [].concat(b).join(',');

    // ---- progress: each stage fills its share of the bar
    let done = 0, phase = '', span = [0, 1], spanDone = 0, spanMax = 1;
    const tell = () => progress(Math.min(0.99, span[0] + (span[1] - span[0]) * Math.min(1, spanDone / spanMax)), `${phase}: ${done} battles simulated`);
    const stage = (name, from, to, max) => { phase = name; span = [from, to]; spanDone = 0; spanMax = Math.max(1, max); tell(); };

    // ---- an option: a six, the specs they go in with, a lead; battles are added to it as needed, on the shared dice.
    // The same six with the same specs and lead is the same option wherever it comes up (its battles are kept).
    const memo = new Map();
    const specSig = sp => [sp.key, sp.nat, sp.it || 0, (sp.mv || []).join('.')].join('/');
    const opt = (idxs, specs, lead, use, info) => {
      const k = idxs.slice().sort((a, b) => a - b).join(',') + '|' + specs.map(specSig).sort().join(';') + '|' + [].concat(lead).join(',');
      let x = memo.get(k);
      if (!x) { x = { idxs, specs, lead, use, info: info || null, res: emptyRes() }; memo.set(k, x); }
      // (v105) the search's option at its best is the same battles as a proposal with the same specs: it becomes that plan
      else if (x.use === 'ready' && use !== 'ready') { x.use = use; x.info = info || null; }
      return x;
    };
    const leadAt = x => (pairs ? [].concat(x.lead).map(l => x.idxs.indexOf(l)) : x.idxs.indexOf([].concat(x.lead)[0]));
    async function extend(x, n) {
      const have = x.res.runs; if (have >= n) return;
      const r = await simulateAsync(x.specs, bossSpecs, { runs: n - have, from: have, seed: o.seed, lead: leadAt(x), plannerOpts, doubles, ally, low: o.low, stop: o.stop },
        k => { done += k; spanDone += k; tell(); });
      mergeRes(x.res, r);
    }
    // (v96) with helper threads, every option's battles go out at once (each battle's dice don't change, so neither do the odds)
    async function extendAll(list, n) {
      if (canPool(o)) await Promise.all(list.map(x => extend(x, n)));
      else for (const x of list) await extend(x, n);
    }
    /** Play the options on the same battles. One drops out when the best so far is ahead of it by more than z standard
     *  errors of their paired difference; keep (when set) also trims to the best few each round. Battles are added
     *  while more than one is left, up to max each. */
    // (v100) better on the same battles: a higher average utility; on a tie, more of theirs down (a lost fight that got
    // further is closer to a win); then the order they were listed in
    const cmpAt = (n, rank) => (a, b) => {
      const du = meanOf(b.res.u, n) - meanOf(a.res.u, n); if (Math.abs(du) > 1e-9) return du;
      const dk = meanOf(b.res.k || [], n) - meanOf(a.res.k || [], n); if (Math.abs(dk) > 1e-9) return dk;
      return rank ? rank.get(a) - rank.get(b) : 0;
    };
    const sameAt = (x, y, n) => x.res.u.slice(0, n).join() === y.res.u.slice(0, n).join() && (x.res.k || []).slice(0, n).join() === (y.res.k || []).slice(0, n).join();
    async function race(list, first, step, max, keep) {
      let alive = list.slice(), n = Math.min(first, max);
      const rank = new Map(list.map((x, i) => [x, i]));
      if (o.firstLook && list.length > 3) {   // (v134) half a round for everyone; the better half (three at least) play on.
        const h = Math.ceil(n / 2);
        await extendAll(alive, h);
        alive.sort(cmpAt(h, rank));
        alive = alive.slice(0, Math.max(3, Math.ceil(alive.length / 2)));
      }
      for (;;) {
        await extendAll(alive, n);
        alive.sort(cmpAt(n, rank));
        const top = alive[0];
        alive = alive.filter(x => { if (x === top) return true; const d = paired(top.res.u, x.res.u, n); return !(d.mean > 0 && d.mean > o.z * d.se); });
        if (keep) alive = alive.slice(0, Math.max(keep, Math.ceil(alive.length / 2)));
        // every battle went the same way for all of them (a fight none of them wins, or all win cleanly): more won't
        // tell them apart
        const same = n >= 2 * first && flat(top.res.u, n) && alive.every(x => x === top || sameAt(x, top, n));
        if (alive.length === 1 || n >= max || same) return { best: alive[0], close: alive.slice(1), n };
        n = Math.min(max, n + step);
      }
    }
    /** (v100) Many options on the same battles in rounds: rounds[r] battles each by the end of round r. After each
     *  round the best third go on (keepFirst, keepLater; at least three), and any clearly behind the best (z) drop.
     *  A tie goes to the one
     *  listed first (the one the search stands on, then the others by the matchups). When the first one won every
     *  battle of the second round's count without a loss, nothing can beat it on these battles: no race. cut: the ones
     *  that made it through the first round. */
    async function halve(list, rounds) {
      const first = list[0], rank = new Map(list.map((x, i) => [x, i]));
      await extendAll([first], rounds[Math.min(1, rounds.length - 1)]);
      if (list.length === 1 || first.res.u.slice(0, first.res.runs).every(v => v === 1)) return { best: first, close: [], n: first.res.runs };
      let alive = list.slice(), n = 0, cut = null;
      for (let r = 0; r < rounds.length; r++) {
        n = rounds[r];
        await extendAll(alive, n);
        alive.sort(cmpAt(n, rank));
        const top = alive[0];
        alive = alive.filter(x => { if (x === top) return true; const d = paired(top.res.u, x.res.u, n); return !(d.mean > 0 && d.mean > o.z * d.se); });
        if (r < rounds.length - 1) alive = alive.slice(0, Math.max(3, Math.ceil(alive.length * (r ? o.keepLater : o.keepFirst))));
        if (!cut) cut = alive.slice();
        if (alive.length === 1) break;
        if (r >= 1 && alive.every(x => sameAt(x, top, n))) break;   // more won't tell them apart
      }
      return { best: alive[0], close: alive.slice(1), n, cut };
    }
    const asIs = idxs => idxs.map(i => roster[i]);
    // (v105) the search's specs: at their best when ready; 'ready' marks an option that isn't your Pokemon as they are
    const atBest = idxs => idxs.map(bestOf);
    const useOf = idxs => (idxs.every(i => bestOf(i) === roster[i]) ? 'none' : 'ready');
    const s = Math.max(2, o.screenRuns), lr = Math.max(2, o.leadRuns);
    const sixRounds = [Math.ceil(s / 2), s, 2 * s, 4 * s];
    const many = roster.length > size;
    const at = many ? [0, 0.4, 0.5, 0.7, 0.75] : [0, 0, 0.2, 0.45, 0.55];

    // 1) the six and the lead, with your Pokemon as they are
    const leadIn = (idxs, lead) => (lead != null && [].concat(lead).length && [].concat(lead).every(l => idxs.includes(l)) ? lead : leadsOf(idxs, rowsFor(idxs, atBest(idxs)), 1)[0]);
    const swapsOf = (x, only) => {
      const bench = roster.map((_, i) => i).filter(i => !x.idxs.includes(i) && (!only || only.has(i))), out = [];
      x.idxs.forEach((out0, k) => bench.forEach(b => { const c = x.idxs.slice(); c[k] = b; out.push({ c, g: score(b) - score(out0) }); }));
      return out.sort((p, q) => q.g - p.g).map(y => opt(y.c, atBest(y.c), leadIn(y.c, x.lead), useOf(y.c)));
    };
    const leadsFor = x => leadsOf(x.idxs, rowsFor(x.idxs, x.specs), 99, true).filter(l => !sameLead(l, x.lead)).map(l => opt(x.idxs, x.specs, l, x.use, x.info));
    /** Every lead (every pair) for this six, lr battles at a time up to 3 lr: one drops only when clearly behind (in
     *  doubles the best half of the fifteen pairs go on too). None when the lead it has won every battle so far. */
    const leadRace = async (x, from, to) => {
      const list = [x].concat(leadsFor(x));
      stage('Choosing your lead', from, to, list.length * 2 * lr);
      await extendAll([x], 2 * lr);
      if (list.length === 1 || x.res.u.slice(0, x.res.runs).every(v => v === 1)) return { best: x, close: [], n: x.res.runs };
      return race(list, lr, lr, 3 * lr, pairs ? 6 : 0);
    };
    // where the search starts: the greedy cover of their team (opts.start: six indices into the roster instead)
    const start = !many ? roster.map((_, i) => i) : o.start && o.start.length === size ? o.start.slice() : coverSix(sgrid, size);
    let plain = opt(start, atBest(start), leadIn(start, null), useOf(start));
    let sixClose = [], leadClose = [], only = null;
    for (let pass = 0; pass < o.passes; pass++) {
      let moved = false;
      if (many) {
        // after the first pass, only the bench Pokemon whose swap made its first cut (the rest lost already)
        const list = [plain].concat(swapsOf(plain, only));
        stage('Picking your six', at[0] + (at[1] - at[0]) * pass / o.passes, at[0] + (at[1] - at[0]) * (pass + 1) / o.passes, list.length * sixRounds[0] * 2);
        const r = await halve(list, sixRounds);
        if (r.best !== plain) { plain = r.best; moved = true; }
        sixClose = r.close;
        if (r.cut) { only = new Set(); for (const y of r.cut) for (const i of y.idxs) only.add(i); }
      }
      if (pass === 0 || moved) {
        const r = await leadRace(plain, at[1], at[2]);
        const was = plain;
        plain = r.best; leadClose = r.close;
        if (r.best !== was) moved = true;
      }
      if (!moved || !many) break;
    }
    // (v105) from here on the six the search found as they are, with the lead it found
    if (plain.use === 'ready') plain = opt(plain.idxs, asIs(plain.idxs), plain.lead, 'none');

    // 2) moves, held items and natures: tried whole and in parts against the six as they are, with the same lead (and,
    // v100, the two closest other sixes the search found, as they are and with their changes: a six that does a little
    // worse as it is can do better with its moves); then one Pokemon at a time
    let setupRace = { best: plain, close: [], n: 0 }, monClose = [], whole = null, leadDone = null;
    stage('Trying moves, held items and natures', at[2], at[3], 6 * 3 * lr);
    const sameMv = (a, b) => (a || []).join('.') === (b || []).join('.');
    const setOf = l => l.slice().sort((a, b) => a - b).join(',');
    /** One six with the advice's changes (su): what kind of change a set of specs is against it as it is, the
     *  advice's words for those specs (each Pokemon's change as far as it's taken), and their option. */
    const ctxOf = (x, su) => {
      const base = asIs(x.idxs), info = su.info || [], pick = su.specs;
      const kindOf = specs => {
        const mvD = specs.some((sp, k) => !sameMv(sp.mv, base[k].mv)), gD = specs.some((sp, k) => sp.nat !== base[k].nat || (sp.it || null) !== (base[k].it || null));
        const mvAll = specs.every((sp, k) => sameMv(sp.mv, pick[k].mv)), gAll = specs.every((sp, k) => sp.nat === pick[k].nat && (sp.it || null) === (pick[k].it || null));
        return !mvD && !gD ? 'none' : mvAll && gAll ? 'all' : mvAll && !gD ? 'moves' : gAll && !mvD ? 'gear' : 'some';
      };
      const infoOf = specs => specs.map((sp, k) => {
        const i0 = info[k] || { key: sp.key, natFrom: base[k].nat, itFrom: base[k].it || null, mvFrom: (base[k].mv || []).slice() };
        const y = Object.assign({}, i0);
        delete y.alts;
        const alt = sameMv(sp.mv, i0.mv) ? i0 : (i0.alts || []).find(a => sameMv(a.mv, sp.mv));
        if (alt && alt !== i0) Object.assign(y, { mv: alt.mv.slice(), teach: alt.teach || [], gMv: alt.gMv || 0 });
        else if (!alt) Object.assign(y, { mv: (i0.mvFrom || []).slice(), teach: [], gMv: 0 }), delete y.team;
        if ((sp.it || null) !== (i0.it || null)) { Object.assign(y, { it: i0.itFrom || null, gIt: 0 }); delete y.kept; delete y.byGain; delete y.heal; }
        if (sp.nat !== i0.nat) Object.assign(y, { nat: i0.natFrom, gNat: 0 });
        return y;
      });
      const optOf = (specs, lead) => (kindOf(specs) === 'none' && (lead == null || sameLead(lead, x.lead)) ? x
        : opt(x.idxs, specs, lead == null ? x.lead : lead, kindOf(specs), infoOf(specs)));
      const anyMv = pick.some((sp, k) => !sameMv(sp.mv, base[k].mv));
      const anyGear = pick.some((sp, k) => sp.nat !== base[k].nat || (sp.it || null) !== (base[k].it || null));
      return { x, su, base, info, pick, kindOf, infoOf, optOf, anyMv, anyGear };
    };
    const ctxs = [];
    if (o.setup) {
      const seen = new Set([setOf(plain.idxs)]), others = [];
      for (const y of sixClose.slice().sort((a, b) => meanOf(b.res.u, b.res.runs) - meanOf(a.res.u, a.res.runs))) {
        if (others.length < 2 && !seen.has(setOf(y.idxs))) { seen.add(setOf(y.idxs)); others.push(y.use === 'ready' ? opt(y.idxs, asIs(y.idxs), y.lead, 'none') : y); }
      }
      for (const x of [plain].concat(others)) {
        // (v105) with ready, from scratch too (freshSetup, on): the changes asked for don't hang on how it's set up now
        const su = await o.setup(asIs(x.idxs), ready && o.freshSetup !== false ? { fresh: true } : undefined);
        if (su && su.specs && su.specs.length === x.idxs.length) ctxs.push(ctxOf(x, su));
      }
    }
    if (ctxs.length) {
      const options = [plain];
      ctxs.forEach((c, i) => {
        if (i > 0) options.push(c.x);
        if (!c.anyMv && !c.anyGear) return;
        options.push(c.optOf(c.pick));
        if (i === 0 && c.anyMv && c.anyGear) {
          options.push(c.optOf(c.base.map((b, k) => Object.assign({}, b, { mv: (c.pick[k].mv || []).slice() }))));
          options.push(c.optOf(c.pick.map((sp, k) => Object.assign({}, sp, { mv: (c.base[k].mv || []).slice() }))));
        }
      });
      if (options.length > 1) setupRace = await race(options, lr, lr, 3 * lr);
      // (v100) with other sixes in the race: each option there plays with the lead its six came in with, and new moves
      // or items can want another lead. So the best of the two best sixes each get their lead raced before one of them
      // goes on (on the saved fights a six a hair ahead with its old lead was clearly behind once both had their best)
      const other = setupRace.close.filter(y => setOf(y.idxs) !== setOf(setupRace.best.idxs)).sort((a, b) => meanOf(b.res.u, b.res.runs) - meanOf(a.res.u, a.res.runs))[0];
      if (other) {
        const mid = at[2] + (at[3] - at[2]) / 2;
        const ra = await leadRace(setupRace.best, at[2], (at[2] + mid) / 2), rb = await leadRace(other, (at[2] + mid) / 2, mid);
        const n = Math.max(3 * lr, ra.best.res.runs, rb.best.res.runs);
        stage('Trying moves, held items and natures', mid, at[3], 6 * 3 * lr);
        await extendAll([ra.best, rb.best], n);
        const two = [ra.best, rb.best].sort(cmpAt(n, new Map([[ra.best, 0], [rb.best, 1]])));
        setupRace = { best: two[0], close: setupRace.close.concat(ra.close, rb.close, [two[1]]).filter(y => y !== two[0]), n: setupRace.n };
        leadDone = two[0];
      }
      // (v100) one Pokemon at a time (the lead first), for the six that won: each of its changes alone (its moves, each
      // other set of four the advice weighed, its item, its nature), against the team as it stands. Items are handed
      // only as far as you have them.
      let cur = setupRace.best;
      const W = ctxs.find(c => setOf(c.x.idxs) === setOf(cur.idxs)) || ctxs[0];
      const counts = W.su.counts || null;
      const itemsOk = specs => {
        if (!counts) return true;
        const need = new Map();
        for (const sp of specs) if (sp.it && counts[sp.it] != null) need.set(sp.it, (need.get(sp.it) || 0) + 1);
        return [...need].every(([id, n]) => n <= counts[id]);
      };
      const lead0 = [].concat(cur.lead).map(l => W.x.idxs.indexOf(l));
      const order = lead0.concat(W.x.idxs.map((_, k) => k).filter(k => !lead0.includes(k)));
      for (const k of order) {
        await extendAll([cur], 2 * lr);
        if (cur.res.u.slice(0, cur.res.runs).every(v => v === 1)) break;   // won every battle without a loss: nothing to gain
        const i0 = W.info[k] || {}, c = cur.specs[k], b = W.base[k], p = W.pick[k];
        const parts = [];
        for (const mv of [b.mv, p.mv].concat((i0.alts || []).map(a => a.mv))) if (!sameMv(mv, c.mv)) parts.push({ mv: (mv || []).slice() });
        for (const it of [b.it || null, p.it || null]) if (it !== (c.it || null)) parts.push({ it });
        for (const nat of [b.nat, p.nat]) if (nat !== c.nat) parts.push({ nat });
        const list = [cur];
        for (const part of parts) {
          const specs = cur.specs.slice(); specs[k] = Object.assign({}, c, part);
          if (!itemsOk(specs)) continue;
          const y = W.optOf(specs, cur.lead);
          if (!list.includes(y)) list.push(y);
        }
        if (list.length < 2) continue;
        const r = await race(list, lr, lr, 3 * lr);
        monClose = monClose.concat(r.close, [r.best, cur]);
        // a change of course needs more than a lucky edge: clearly ahead (z standard errors) on the same battles, as
        // an option needs to be to drop another (each Pokemon's race is short: six of them in a row on a lower bar kept
        // or dropped changes on luck)
        const d = r.best === cur ? null : paired(r.best.res.u, cur.res.u, Math.min(r.best.res.runs, cur.res.runs));
        if (d && (d.mean > o.z * d.se || !r.close.includes(cur))) cur = r.best;
      }
      whole = setupRace.best;
      setupRace = { best: cur, close: setupRace.close.concat(monClose).filter(y => y !== cur), n: setupRace.n };
    }
    // 3) the lead again when the pick goes in changed (unless it was just raced and nothing changed since)
    let pickRace = { best: setupRace.best, close: [], n: 0 };
    if (setupRace.best !== plain && setupRace.best !== leadDone) pickRace = await leadRace(setupRace.best, at[3], at[4]);
    let pick = pickRace.best;
    // 4) (v144) the six again, now that the moves, items and lead are settled. The search above picks the six with each
    // Pokemon at its own best and items as if you had one each; what they really go in with is worked out after, and
    // nobody asked again whether another one would do better in that team. So which plan came out hung on where the
    // search happened to stand (one TM more or less, other dice): between two bags of TMs the chance nobody faints moved by
    // up to 30 points, in either's favour. Each of the six is tried for each on the bench (at its best, with an item that's free
    // or the one the other gives up) on the same battles; a better one gets its lead raced, and the final battles settle
    // it against the pick from before. Singles only: a double takes most of twice as long with it, and of the two saved
    // ones where it ran one came out 4 points better and one 9 worse.
    const before = [];
    if (many && ready && o.polish && !o.doubles) {
      const countsOf = ctxs.length && ctxs[0].su.counts ? ctxs[0].su.counts : null, away = x => x.res.u.slice(0, x.res.runs).every(v => v === 1);
      const infoFor = (x, k) => (x.info && x.info[k]) || (sp => ({ key: sp.key, nat: sp.nat, it: sp.it || null, mv: (sp.mv || []).slice(), natFrom: sp.nat, itFrom: sp.it || null, mvFrom: (sp.mv || []).slice(), teach: [], gNat: 0, gIt: 0, gMv: 0 }))(roster[x.idxs[k]]);
      let close = null;   // the second time only the swaps that came close the first time
      for (let pass = 0; pass < o.polish && !away(pick); pass++) {
        const list = [pick], bench = roster.map((_, i) => i).filter(i => !pick.idxs.includes(i));
        const used = new Map(); for (const sp of pick.specs) if (sp.it) used.set(sp.it, (used.get(sp.it) || 0) + 1);
        const tries = [];
        pick.idxs.forEach((out, k) => bench.forEach(b => {
          if (close && !close.has(out + '>' + b)) return;
          const r = ready[b], own = roster[b].keepItem ? roster[b].it || null : undefined, gives = pick.specs[k].it || null;
          const free = id => id != null && (!countsOf || countsOf[id] == null || (used.get(id) || 0) - (gives === id ? 1 : 0) < countsOf[id]);
          const it = own !== undefined ? own : free(r.it) ? r.it : gives, sp = Object.assign({}, r, { it });
          const idxs = pick.idxs.slice(), specs = pick.specs.slice(), info = pick.idxs.map((_, j) => infoFor(pick, j));
          idxs[k] = b; specs[k] = sp;
          info[k] = Object.assign({}, readyInfo[b] || {}, { key: sp.key, nat: sp.nat, it, mv: sp.mv.slice(), natFrom: roster[b].nat, itFrom: roster[b].it || null, mvFrom: (roster[b].mv || []).slice() });
          tries.push({ idxs, specs, info, k, g: score(b) - score(out) });
        }));
        if (!tries.length) break;
        const at0 = new Map();
        tries.sort((p, q) => q.g - p.g).forEach(t => { const y = opt(t.idxs, t.specs, leadIn(t.idxs, pick.lead), 'some', t.info); list.push(y); at0.set(y, t.k); });
        stage('Looking at your six once more', at[3] + (at[4] - at[3]) / 2, at[4], list.length * sixRounds[0] * 2);
        const r = await halve(list, sixRounds);
        if (r.best === pick) break;
        close = new Set((r.cut || []).filter(x => at0.has(x)).map(x => pick.idxs[at0.get(x)] + '>' + x.idxs[at0.get(x)]));
        let next = (await leadRace(r.best, at[3] + (at[4] - at[3]) / 2, at[4])).best;
        // the one that came in: its other sets of four, in this team
        const k = at0.get(r.best), more = [next];
        for (const a of ((next.info[k] || {}).alts || [])) {
          const specs = next.specs.slice(), info = next.info.slice();
          specs[k] = Object.assign({}, specs[k], { mv: a.mv.slice() }); info[k] = Object.assign({}, info[k], { mv: a.mv.slice(), teach: a.teach || [], gMv: a.gMv || 0 });
          more.push(opt(next.idxs, specs, next.lead, 'some', info));
        }
        if (more.length > 1 && !away(next)) next = (await race(more, lr, lr, 3 * lr)).best;
        before.push(pick); pick = next;
      }
    }
    const plainRace = { close: sixClose.concat(leadClose) };
    // 5) final odds with more battles. The pick is settled against the best plan for your Pokemon as they are (and,
    // when the pick changes nothing, against the best plan with changes if that was a close call), all on the same
    // battles; when it's still close they all get more battles. Changes that don't do better are dropped.
    const byMean = (a, b) => meanOf(b.res.u, b.res.runs) - meanOf(a.res.u, a.res.runs);
    const finals = [pick];
    if (pick !== plain) finals.push(plain);
    // (v100) the advice's changes as the whole-and-parts race picked them, when one Pokemon at a time changed that
    if (!before.length && whole && whole !== plain && whole.specs !== pick.specs && !finals.includes(whole)) finals.push(whole);
    if (before.length) finals.push(...before.slice(0, 1).filter(x => !finals.includes(x)));   // (v144) the pick before the last look at the six
    if (pick.use === 'none') {
      // the best with changes, when it was a close call and some battle went differently
      const c = setupRace.close.filter(x => x.use !== 'none').sort(byMean)[0];
      if (c) { const n = Math.min(c.res.runs, pick.res.runs); if (!flat(pick.res.u, n) || c.res.u.slice(0, n).join() !== pick.res.u.slice(0, n).join()) finals.push(c); }
    }
    // (v100) opts.contenders: also the closest few other sixes or leads the search couldn't tell from it in its fewer
    // battles, for the final battles to decide (none by default: on the saved fights two of them cost half as many
    // battles again and didn't pick better)
    for (const c of [...new Set(plainRace.close.concat(pickRace.close))].filter(x => !finals.includes(x) && x.use !== 'ready').sort(byMean).slice(0, o.contenders)) finals.push(c);
    // (v106) opts.keep: the plan you have ({ idxs, specs, lead } in this roster, its changes counted as made), on the same
    // battles: it stays unless the new pick is clearly ahead of it (z standard errors), as a change of course has to be
    let kept = null;
    if (o.keep && Array.isArray(o.keep.idxs) && Array.isArray(o.keep.specs) && o.keep.idxs.length === o.keep.specs.length && o.keep.idxs.length <= size && o.keep.idxs.every(i => roster[i])) {
      kept = opt(o.keep.idxs, o.keep.specs, o.keep.lead, 'kept', null);
      if (!finals.includes(kept)) finals.push(kept);
    }
    // (v137) opts.also: another search's pick (planHarder), like keep but with no head start: the best of the two goes on
    const also = o.also ? opt(o.also.idxs, o.also.specs, o.also.lead, 'also', null) : null;
    if (also && !finals.includes(also)) finals.push(also);
    stage('Final odds', at[4], 1, finals.length * o.finalRuns);
    await extendAll(finals, o.finalRuns);
    // the best; a tie goes to the plan with fewer changes. (v100) When the best two are still within the luck of the
    // dice, they (and your Pokemon as they are, for the comparison) get more battles
    const better = n => (a, b) => cmpAt(n)(a, b) || ((a.use === 'none' ? 0 : 1) - (b.use === 'none' ? 0 : 1));
    let last = finals;
    const top2 = finals.slice().sort(better(o.finalRuns)).slice(0, 2);
    const tight = top2.length > 1 && (d => d.mean !== 0 && Math.abs(d.mean) <= o.z * d.se)(paired(top2[0].res.u, top2[1].res.u, o.finalRuns));
    if (tight && o.closeRuns > o.finalRuns) {
      last = top2;
      const more = finals.filter(x => top2.includes(x) || x === plain || x === kept);
      phase = 'Close call: more battles'; spanMax += more.length * (o.closeRuns - o.finalRuns);
      await extendAll(more, o.closeRuns);
    }
    const nAll = Math.min(...last.map(x => x.res.runs));
    pick = last.slice().sort(better(nAll))[0];
    let keptVs = null;
    if (kept) {
      // the best new option against the plan you have, on the same battles
      const rival = pick !== kept ? pick : finals.filter(x => x !== kept).sort(better(Math.min(...finals.map(x => x.res.runs))))[0];
      if (rival) {
        const n = Math.min(rival.res.runs, kept.res.runs), d = paired(rival.res.u, kept.res.u, n);
        if (pick !== kept && !(d.mean > o.z * d.se)) pick = kept;
        keptVs = { n, kept: oddsAt(kept, n), rival: oddsAt(rival, n), d };
      }
    }
    let gain = null, tried = null;
    const base = pick.use === 'none' ? null : plain;
    // (v115) your Pokémon as they are on as many battles as the pick: it can have more from the rounds before (a
    // lead raced there), and the two odds side by side are meant to be on the same battles
    if (base && base.res.runs < pick.res.runs) { spanMax += pick.res.runs - base.res.runs; await extendAll([base], pick.res.runs); }
    if (base) gain = paired(pick.res.u, base.res.u, Math.min(pick.res.runs, base.res.runs));
    else {
      // no changes in the plan: say what was tried and how it did on the same battles
      const alt = finals.find(x => x.use !== 'none' && x.use !== 'also' && x !== kept) || [...memo.values()].filter(x => x.use !== 'none' && x.use !== 'ready' && x.use !== 'also' && x.res.runs).sort(byMean)[0];
      if (alt) {
        const n = Math.min(alt.res.runs, pick.res.runs);
        tried = { use: alt.use, lineup: alt.idxs, lead: alt.lead, info: alt.info, odds: oddsAt(alt, n), vs: oddsAt(pick, n), d: paired(alt.res.u, pick.res.u, n) };
      }
    }
    // toss-ups: options the battles couldn't tell apart from the pick
    let close = [];
    const specsOf = x => x.specs.map(specSig).sort().join(';');
    for (const x of new Set(plainRace.close.concat(setupRace.close, pickRace.close))) {
      if (x === pick || x.use === 'ready') continue;   // (v105) the search's options at their best aren't plans you could follow as they stand
      const n = Math.min(x.res.runs, pick.res.runs), d = paired(pick.res.u, x.res.u, n);
      if (!n || d.mean > o.z * d.se) continue;
      const kind = setOf(x.idxs) !== setOf(pick.idxs) ? 'six' : x.use !== pick.use || specsOf(x) !== specsOf(pick) ? 'setup' : 'lead';
      close.push({ kind, lineup: x.idxs, lead: x.lead, use: x.use, info: x.use === 'none' ? null : x.info, n, odds: oddsAt(x, n), vs: oddsAt(pick, n), d });
    }
    close = close.sort((a, b) => a.d.mean - b.d.mean).slice(0, 8);   // (v100) the closest few
    // 6) the most likely run, turn by turn
    const script = runBattle(pick.specs, bossSpecs, { expected: true, record: true, lead: leadAt(pick), plannerOpts, maxTurns: 60, doubles, ally });
    progress(1, 'Done');
    const keepOnly = (info, use) => !info ? null : use === 'moves' ? info.map(x => Object.assign({}, x, { it: x.itFrom, nat: x.natFrom, gIt: 0, gNat: 0 }))
      : use === 'gear' ? info.map(x => Object.assign({}, x, { mv: (x.mvFrom || []).slice(), teach: [], gMv: 0 })) : info;
    if (tried) tried.info = keepOnly(tried.info, tried.use);
    for (const c of close) c.info = keepOnly(c.info, c.use);
    return {
      lineup: pick.idxs, lead: pick.lead, doubles, ally: !!ally, size, odds: oddsOnly(pick.res), baseOdds: base ? oddsOnly(base.res) : null, baseLineup: base ? base.idxs : null, baseLead: base ? base.lead : null,
      kept: !!kept && pick === kept, also: pick.use === 'also', keptVs,
      // (v127) the six exactly as their odds were played (in lineup order): the page keeps them with the plan, so the
      // six as you set them up in the game can be checked against what was scored
      scored: pick.specs.map(sp => ({ key: sp.key, s: sp.s, lv: sp.lv, nat: sp.nat, ab: sp.ab, it: sp.it || null, mv: (sp.mv || []).slice() })),
      setup: pick.use === 'none' ? null : keepOnly(pick.info, pick.use), use: pick.use, gain, tried, close, battles: done,
      script: scriptOf(script), grid,
      finalists: o.finalists ? finals.map(x => ({ idxs: x.idxs, specs: x.specs, lead: x.lead, use: x.use, info: x.info, odds: oddsOnly(x.res) })) : undefined
    };
    function oddsAt(x, n) {
      n = Math.min(n, x.res.runs);
      let w = 0, c = 0, l = 0;
      for (let k = 0; k < n; k++) { w += x.res.w[k]; l += x.res.l[k]; if (x.res.w[k] && !x.res.l[k]) c++; }
      return { runs: n, pWin: n ? w / n : 0, pNoLoss: n ? c / n : 0, expLosses: n ? l / n : 0 };
    }
  }

  /** Turn the recorded "most likely" battle into steps a player can follow. */
  function scriptOf(st) {
    const turns = [];
    let cur = null;
    const name = (side, key) => { const m = st[side].team.find(x => x.key === key); return m ? m.name : key; };
    for (const l of st.log) {
      if (!cur || cur.turn !== l.turn) { cur = { turn: l.turn, lines: [], decision: null }; turns.push(cur); }
      cur.lines.push(l);
    }
    for (const e of st.events) {
      if (e.type !== 'decide') continue;
      const t = turns.find(x => x.turn === e.turn);
      if (!t) continue;
      if (!e.p) {
        // doubles: both of your actions, with targets
        const mine = e.acts.filter(x => x.side === 'p'), theirs = e.acts.filter(x => x.side === 'a');
        const who = x => name(x.side, x.key);
        const what = x => (x.a.type === 'switch' ? `switch to ${st.p.team[x.a.to].name}` : `${x.a.z ? 'Z-' : ''}${meta(x.a.id).name}${x.tkey && x.a.target.side === 'a' && (E.mv(x.a.id) || {}).tg === 0 ? ' on ' + name('a', x.tkey) : ''}`);
        t.decision = { you: mine.map(who).join(' & '), foe: theirs.map(who).join(' & '), action: mine.map(x => `${who(x)}: ${what(x)}`).join(' · '),
          lines: mine.map(x => `${who(x)}: ${what(x)}`), risk: 0, alts: null, youHp: mine.reduce((a, x) => a + x.hp, 0) / Math.max(1, mine.length), foeHp: theirs.reduce((a, x) => a + x.hp, 0) / Math.max(1, theirs.length) };
        continue;
      }
      let action = e.p.type === 'switch' ? `Switch to ${st.p.team[e.p.to].name}` : `Use ${e.p.z ? 'Z-' : ''}${meta(e.p.id).name}${e.p.z ? ' (your Z-Move)' : ''}`;
      const lk = e.plk;
      if (e.p.type === 'move' && lk && lk.kind !== 'recharge' && lk.kind !== 'charging') action = `${meta(e.p.id).name} again: locked in${lk.kind === 'rollout' ? ` (hit ${lk.hit + 1} of 5)` : ''}`;
      else if (e.p.type === 'move' && !e.p.z && LOCKS_IN(meta(e.p.id))) action += ' (it locks you in)';
      t.decision = { you: name('p', e.pm), foe: name('a', e.am), action, risk: e.p.risk, alts: e.p.alts, youHp: e.php, foeHp: e.ahp };
    }
    const faints = st.events.filter(e => e.type === 'faint' && e.side === 'p').map(e => {
      const t = turns.find(x => x.turn === e.turn);
      const planned = t && t.decision && t.decision.risk >= 0.5 && t.decision.you === e.name;
      if (planned) t.sacrifice = e.name;
      return { turn: e.turn, name: e.name, cause: e.cause, planned };
    });
    // who you send out, in order (your lead first), and which of theirs each one takes on in this line
    const order = [], faces = {};
    const seen = k => { if (k != null && !order.includes(k)) order.push(k); };
    for (const e of st.events) {
      if (e.type === 'lead') (e.pAll || [e.p]).forEach(seen);
      else if (e.type === 'switch' && e.side === 'p') seen(e.to);
      else if (e.type === 'decide') {
        const theirs = e.acts.filter(x => x.side === 'a');
        for (const x of e.acts) {
          if (x.side !== 'p' || !x.a || x.a.type === 'switch') continue;
          const f = faces[x.key] || (faces[x.key] = []);
          for (const y of theirs) { const nm = name('a', y.key); if (!f.includes(nm)) f.push(nm); }
        }
      }
    }
    return { winner: st.winner, turns, faints, totalTurns: st.turn, order, faces };
  }

  return { pairOpts, formAbility, meta, abilityStops, dropBlocked, mayCause, snapshot, sampleBattle, makeMon, newBattle, runBattle, simulate, simulateAsync, planFight, planFightTwice, planDeep, deepEntries, playoff, routeOdds, catchOdds, quickPick, candidateActions, checkActions, checkActionsSync, checkedPolicy, setRunner, runJob, doublesCands, checkedDoublesPolicy, actionKey, seedAt, paired, utilityOf, scriptOf, plannerPolicy, doublesPlanner, aiPolicy, bossPolicy, AI, megaTarget, heldForm, zKind, usable, actives, cloneState, playTurn, begin, switchIn, speed, priorityOf, mayCause, statusEffect, statusRisk, canStatus, hitChance, mulberry32, expectedDice, specNow, fieldOpts, muField, act, canSwitch, lockInfo, cancelLock, fromGame, holdFromGame, LOCK_WORDS, hazardDamage, fieldFromText, habitFrom, priorHabit, mergeHabits, fieldTimers, learnedFirst, optionFeatures };
});
