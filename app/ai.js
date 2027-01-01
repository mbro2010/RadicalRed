/* The boss AI, ported from the battle AI of the engine Radical Red is built on: Complete Fire Red Upgrade
 * (CFRU, src/Battle_AI). How the engine decides:
 *   - Every usable move starts at 100 points. Moves that would fail or backfire lose points (AIScript_Negatives,
 *     mostly -10, -20 for moves the target absorbs). Good moves gain points (AIScript_Positives): +9 for an attack
 *     that knocks out before the target can move, +8 or so for a slower knockout, +2 for the strongest attack,
 *     and status, setup, healing, hazard and pivot moves gain points depending on the Pokemon's "fighting style",
 *     which the engine works out from its moveset and item (sweeper, set-up sweeper, staller, hazard setter, ...).
 *   - The highest score is used; ties are broken at random. Bosses run both scripts (AI flags 7).
 *   - The AI judges damage at the 93% roll, and assumes a critical hit only for moves that always crit.
 *   - Before choosing a move it checks whether to switch out (ShouldSwitch), and after a knockout it picks
 *     the replacement that scores best on speed, knockouts, revenge kills and resistances
 *     (CalcMostSuitableMonToSwitchInto).
 * Point values and thresholds are the engine's own. Doubles, Z-moves, Dynamax and the rarest move effects are
 * left out, and Radical Red may have private changes the public engine source doesn't show. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createAI = factory;
})(typeof self !== 'undefined' ? self : this, function createAI(H) {
  'use strict';
  const { E, meta, usable, act, other, bench, alive, speed, priorityOf, canStatus, hitChance, specNow, fieldOpts, pairOpts, itemName, hasType, grounded, hazardDamage, actives } = H;
  const canSwitch = H.canSwitch || (() => true);
  const NO_TRACE = H.NO_TRACE || new Set();   // locked in, bound, trapped or kept in by an ability: no switching
  /** The abilities the Pokemon had before the AI's temporary Mega Evolution (tempMega), while it's in place. */
  const PRE_MEGA = new WeakMap(), MEGA_SPE = new WeakMap();
  // doubles: bonus for the best attack by its knockout points (gDoublesDamageViabilityMapping), per doubles fighting style
  const DMAP = {
    dAllOut: [0, 9, 9, 9, 9, 10, 11, 11, 13, 14, 16, 17, 19], dSetup: [0, 4, 4, 4, 4, 9, 11, 11, 12, 13, 15, 16, 19],
    dTRattack: [0, 3, 3, 3, 3, 9, 10, 10, 11, 14, 15, 16, 18], dTRsetup: [0, 1, 1, 1, 1, 1, 2, 2, 3, 4, 5, 6, 18],
    dUtility: [0, 1, 1, 1, 1, 1, 1, 1, 2, 3, 8, 9, 18], dPhaze: [0, 4, 4, 4, 4, 4, 4, 4, 5, 6, 7, 8, 18],
    dSupport: [0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 7, 9, 16], dTotalSupport: [0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 7, 9, 16] };
  /** The engine's fighting style in doubles (PredictFightingStyle, doubles branch). (v161) As in Radical Red's own code
   *  (0x090C4398): attacks and set-up moves must make exactly three (or two with Protect), so three attacks and Swords
   *  Dance count as utility. */
  function fightingStyleDoubles(st, m) {
    let tr = false, phaze = false, redirect = false, support = false, pivot = false, protect = false, fakeOut = false, boosts = 0, attacks = 0;
    for (const id of m.moves) {
      const mm = meta(id), e = mm.eff, n = mm.name;
      if (n === 'Trick Room') tr = true;
      else if ([10, 12, 13, 15, 50, 52, 53, 55, 212, 211, 208].includes(e)) boosts++;
      else if (e === 28 || e === 25 || e === 222) phaze = true;
      else if (e === 172) redirect = true;
      else if ([65, 35, 102, 124, 46].includes(e) || (e === 239 && n !== 'Magnet Rise')) support = true;
      else if (e === 127 && n !== 'Baton Pass') pivot = true;
      else if (n === 'Fake Out') fakeOut = true;
      else if (e === 111 && !['Quick Guard', 'Wide Guard', 'Crafty Shield', 'Mat Block', 'Endure'].includes(n)) protect = true;
      if (mm.cat !== 'X' && n !== 'Nuzzle' && n !== 'Fake Out') attacks++;
    }
    const slowItem = ['Room Service', 'Iron Ball', 'Macho Brace'].includes(itemName(m));
    if (tr) return attacks <= 1 ? 'dTRsetup' : 'dTRattack';
    if (redirect || (m.ability === 'Intimidate' && fakeOut) || (fakeOut && pivot)) return 'dUtility';
    if (phaze) return attacks === 3 || (attacks === 2 && protect) ? 'dSetup' : 'dPhaze';
    if (attacks >= 4 || (attacks === 3 && protect)) return slowItem ? 'dTRattack' : 'dAllOut';
    if (attacks + boosts === 3 || (attacks + boosts === 2 && protect)) return slowItem ? 'dTRattack' : 'dSetup';
    if (support) return attacks <= 1 ? 'dTotalSupport' : 'dSupport';
    return 'dUtility';
  }

  // the stat-raising effects (Fickle Beam is effect 198 in this game, an attack)
  const BOOST_EFFECTS = new Set([10, 11, 12, 13, 14, 15, 16, 50, 51, 52, 53, 54, 55, 56, 206, 208, 211, 212]);
  const HEAL_EFFECTS = new Set([32, 132, 162]);
  const STATUS_EFFECT = { 1: 'slp', 33: 'tox', 66: 'psn', 67: 'par', 167: 'brn' };
  const MOXIE = new Set(['Moxie', 'Beast Boost', 'Chilling Neigh', 'Grim Neigh', 'As One']);
  const TRAPPERS = new Set(['Shadow Tag', 'Arena Trap', 'Magnet Pull']);
  const ABSORBS = { 'Volt Absorb': 'Electric', 'Motor Drive': 'Electric', 'Lightning Rod': 'Electric', 'Water Absorb': 'Water', 'Dry Skin': 'Water',
    'Storm Drain': 'Water', 'Flash Fire': 'Fire', 'Well-Baked Body': 'Fire', 'Sap Sipper': 'Grass', 'Earth Eater': 'Ground' };
  // FindMonThatAbsorbsOpponentsMove in Radical Red (the jump table at 0x090D84E6): the abilities it switches in for, by
  // the type of the move it expects. Levitate isn't one: only Earth Eater counts against Ground moves
  const ABSORB_SET = { Fire: ['Flash Fire', 'Well-Baked Body'], Water: ['Water Absorb', 'Dry Skin', 'Storm Drain'], Grass: ['Sap Sipper'],
    Ground: ['Earth Eater'], Electric: ['Volt Absorb', 'Lightning Rod', 'Motor Drive'] };
  const HEALS_ON_ABSORB = new Set(['Volt Absorb', 'Water Absorb', 'Earth Eater']);     // 0x0905FAD6
  // moves that ignore abilities (the game's list at 0x09040136): Moongeist Beam, Photon Geyser, Sunsteel Strike, the
  // three Z-Moves of those, and one more
  const IGNORES_ABILITIES = new Set([598, 717, 662, 619, 897, 898, 899]);
  const MOLD = new Set(['Mold Breaker', 'Teravolt', 'Turboblaze']);
  const CURES = { slp: ['Chesto Berry', 'Lum Berry'], par: ['Cheri Berry', 'Lum Berry'], brn: ['Rawst Berry', 'Lum Berry'], psn: ['Pecha Berry', 'Lum Berry'], tox: ['Pecha Berry', 'Lum Berry'] };
  const STAT_OF = { atk: 'atk', def: 'def', spa: 'spa', spd: 'spd', spe: 'spe' };
  // switching scores (include/new/ai_switching.h)
  const SW = { KO: 31, RESIST_ALL: 17, REVENGE: 8, WALLS: 2, TWO_HKO: 2, OUTSPEEDS: 14, WEAK: 1, FAINTS: 39, FAINTS_OUTSPEEDS: 15 };
  SW.MAX = SW.KO + SW.RESIST_ALL + SW.REVENGE + SW.OUTSPEEDS;
  SW.HAZARDS = SW.MAX + 1;
  const F = { KO: 1, RESIST_ALL: 2, REVENGE: 4, WALLS: 8, TWO_HKO: 16, HAZARDS: 32, OUTSPEEDS: 64, FAINTS: 128 };

  const coin = (rng, p) => (rng.expected ? p > 0.5 : rng() < p);

  /** The engine's fighting style for a Pokemon in singles (PredictFightingStyle). */
  function fightingStyle(st, m) {
    let cls = null, attack = 0, hazards = 0, screens = 0, status = 0, boosting = false, healing = false, veil = false, phazing = false, seed = false, protect = false;
    const foeHz = st[other(m.side)].hazards;
    const it = itemName(m);
    const choiceLike = /^Choice /.test(it || '') || it === 'Assault Vest' || m.ability === 'Gorilla Tactics' || m.ability === 'Sage Power';
    for (const id of m.moves) {
      const mm = meta(id), e = mm.eff, n = mm.name;
      if (n === 'Baton Pass' && alive(st, m.side).length > 1) cls = 'baton';
      else if (e === 28) phazing = true;
      else if (e === 25 || e === 222) cls = 'phaze';
      else if (e === 179 || e === 102) cls = 'cleric';
      else if (e === 65 && n === 'Aurora Veil') { if (!st[m.side].screens.veil) veil = true; }
      else if (e === 65 || e === 35) screens++;
      else if (e === 84) seed = true;
      else if (e === 111) protect = true;
      else if (e === 42 || e === 106) cls = 'stall';
      else if (choiceLike) cls = 'kill';
      else if (HEAL_EFFECTS.has(e)) healing = true;
      if (cls) break;
      if (mm.cat !== 'X') attack++;
      // Radical Red also counts the attacks that raise Attack (effect 139: Power-Up Punch, Metal Claw, Meteor Mash) as
      // boosting moves, not the other stat-raising attacks; checked against the game's own AI (tools/game_ai.py)
      if (BOOST_EFFECTS.has(e) || e === 139) boosting = true;
      else if (e === 112) {
        // EFFECT_SPIKES: anything but Stealth Rock, Toxic Spikes and Sticky Web counts as Spikes, so Stone Axe and
        // Ceaseless Edge (this effect in Radical Red) make it a hazard setter
        if (n === 'Stealth Rock' ? !foeHz.sr : n === 'Toxic Spikes' ? foeHz.tspikes < 2 : n === 'Sticky Web' ? !foeHz.web : foeHz.spikes < 3) hazards++;
      } else if (mm.cat === 'X') status++;
    }
    void healing;
    if (cls) return cls;
    // Radical Red: one screen move (or Aurora Veil while it isn't up) makes a screen setter, whatever else it knows; the
    // public engine wants two and calls one with two attacks a set-up sweeper (checked against the game's own AI)
    if (screens >= 1 || veil) return 'screens';
    if (hazards >= 1) return phazing ? 'phaze' : 'hazards';
    if (attack >= 3) return boosting ? 'setup' : (status > 0 || phazing) ? 'status' : 'kill';
    if (seed && protect) return 'stall';
    if (attack >= 2 && (boosting || status > 0 || phazing)) return boosting ? 'setup' : 'status';
    return 'stall';
  }
  // IsClassDamager: the sweepers, the doubles attackers and a sweeper that sets up screens
  const isDamager = c => c === 'kill' || c === 'setup' || c === 'status' || c === 'setupScreens' || c === 'dAllOut' || c === 'dSetup' || c === 'dTRattack';
  const isScreener = c => c === 'screens' || c === 'setupScreens';

  // AttacksThisTurn == 1: the move spends this turn charging (Skull Bash, Meteor Beam, Razor Wind, Sky Attack, Solar Beam,
  // Fly, Dig and the like, Sky Drop, Bide, Geomancy), unless the charge is made already, Power Herb, or Solar Beam in sun
  const CHARGE_FIRST = new Set([145, 39, 75, 151, 155, 242, 26]);
  function chargesFirst(st, m, id) {
    const mm = meta(id);
    if (!CHARGE_FIRST.has(mm.eff) && mm.name !== 'Geomancy') return false;
    if (m.charging || itemName(m) === 'Power Herb') return false;
    return !(mm.eff === 151 && /Sun/.test(st.weather || ''));
  }
  /** End-of-turn damage a Pokemon takes (poison, burn, Leech Seed, sandstorm unless it ends this turn), net of Leftovers
   *  (gross: before it). */
  function residual(st, m, gross) {
    if (!m || m.ability === 'Magic Guard') return 0;
    let d = 0;
    if (m.ability !== 'Poison Heal') {
      if (m.status === 'psn') d += m.maxHp / 8;
      if (m.status === 'tox') d += m.maxHp * Math.min(15, (m.toxic || 0) + 1) / 16;
    }
    if (m.status === 'brn') d += m.maxHp / 16;
    if (m.seeded) d += m.maxHp / 8;
    if (st.weather === 'Sand' && st.weatherTurns !== 1 && !['Rock', 'Ground', 'Steel'].some(t => hasType(m, t)) && !['Sand Veil', 'Sand Rush', 'Sand Force', 'Overcoat'].includes(m.ability) && itemName(m) !== 'Safety Goggles') d += m.maxHp / 16;
    if (itemName(m) === 'Leftovers' && !gross) d -= m.maxHp / 16;
    return Math.floor(d);
  }
  /** (v156) What the AI counts for its foe: everything but bad poison. At any count, on every logged position tried with
   *  it, a badly poisoned foe scores as a healthy one, where plain poison or a burn changes 227 of 789 scores (its own bad
   *  poison does count): Brock's Varoom never once used Protect to wait out the Toxic it had landed. */
  const foeResidual = (st, m, gross) => (m && m.status === 'tox' && m.ability !== 'Poison Heal' ? residual(st, Object.assign({}, m, { status: '' }), gross) : residual(st, m, gross));
  const foeFaintsResidual = (st, m) => { const r = foeResidual(st, m); return r > 0 && m.hp <= r; };
  const willFaintResidual = (st, m) => { const r = residual(st, m); return r > 0 && m.hp <= r; };
  const takingResidual = (st, m) => residual(st, m) > 0;

  // ---------------- CalcStrongestMove's tie-breaks ----------------
  /** BadIdeaToMakeContactWith: touching the target hurts (Rough Skin, Iron Barbs, Rocky Helmet, Aftermath), can status
   *  the attacker (Static, Poison Point, Flame Body, Effect Spore), slow it (Gooey, Tangling Hair), take its item
   *  (Pickpocket) or its ability (Mummy, Wandering Spirit...), or the target has Spiky Shield, King's Shield, Baneful
   *  Bunker or Obstruct to use. (Cute Charm needs genders, which aren't kept here.) */
  function badIdeaToTouch(st, from, to) {
    const guard = from.ability === 'Magic Guard';
    let bad = false;
    switch (to.ability) {
      case 'Effect Spore': bad = ['psn', 'par', 'slp'].some(x => canStatus(st, from, x, '', null)); break;
      case 'Poison Point': bad = canStatus(st, from, 'psn', '', null); break;
      case 'Static': bad = canStatus(st, from, 'par', '', null); break;
      case 'Flame Body': bad = canStatus(st, from, 'brn', '', null); break;
      case 'Aftermath': bad = !guard && from.ability !== 'Damp' && to.ability !== 'Damp'; break;
      case 'Tangling Hair': case 'Gooey': bad = (from.boosts.spe || 0) > -6 && from.ability !== 'Mirror Armor'; break;
      case 'Iron Barbs': case 'Rough Skin': bad = !guard; break;
      case 'Pickpocket': bad = from.ability !== 'Sticky Hold' && !!from.item && !(H.canLoseItem && !H.canLoseItem(from)); break;
      case 'Mummy': case 'Wandering Spirit': case 'Cotton Down': case 'Perish Body': return true;
    }
    if (itemName(to) === 'Rocky Helmet' && !guard) bad = true;
    if (!bad && usable(to, st).some(x => CONTACT_GUARDS.has(meta(x).name))) bad = true;
    return bad;
  }
  const CONTACT_GUARDS = new Set(['Spiky Shield', "King's Shield", 'Baneful Bunker', 'Obstruct']);
  /** IsEffectivePursuit: Pursuit while the target could switch out, and (against the player) the player has switched before. */
  const pursuitWorks = (st, from, to, id) => meta(id).name === 'Pursuit' && canSwitch(st, to) && (to.side !== 'p' || !!(st.switchedTurn && st.switchedTurn.p != null));
  const touches = (m, id) => meta(id).contact && m.ability !== 'Long Reach' && itemName(m) !== 'Protective Pads';
  const recoils = id => !!meta(id).recoil || ['Struggle', 'Mind Blown', 'Steel Beam'].includes(meta(id).name);
  const statDrop = id => meta(id).eff === 182 || meta(id).eff === 204;   // EFFECT_SUPERPOWER, EFFECT_OVERHEAT
  /** Two moves tied on damage, priority and accuracy: a move that doesn't make contact when contact is a bad idea (or,
   *  both making contact, one that isn't multi-hit), one without recoil, one without a stat drop. 'new', 'old', or null
   *  when none of these settle it. */
  function settleTie(from, old, cur, badTouch, recoilHurts) {
    const pick = (o, c) => (o && !c ? 'new' : !o && c ? 'old' : null);
    let r = null;
    if (badTouch) {
      const oc = touches(from, old), cc = touches(from, cur);
      r = pick(oc, cc) || (oc && cc ? pick(meta(old).eff === 29, meta(cur).eff === 29) : null);
      if (r) return r;
    }
    if (recoilHurts && (r = pick(recoils(old), recoils(cur)))) return r;
    if (from.ability !== 'Contrary' && (r = pick(statDrop(old), statDrop(cur)))) return r;
    return null;
  }
  const USEFUL_HIT = new Set([139, 138, 135, 110, 96, 140, 3, 8]);
  const RAISE_HIT = new Set(['Scale Shot']);   // a sure stat raise under another effect number   // raises a stat, drains (MoveHasUsefulSecondaryEffectToKOWith)
  /** PickMoveHumanLikelyToChoose: of two equal moves, the one a player would pick: a likely stat raise or drain, the move
   *  that last landed, super effective, not resisted, STAB, more power; else either (the first one kept here). */
  function humanPick(st, from, to, m1, m2) {
    // (v83) Scale Shot raises its Speed on every use: Radical Red's AI finishes with it (Giovanni's Garchomp used it 4 times
    // out of 5 when Earthquake knocked out just as well, and the Coach kept saying Earthquake)
    const raises = id => USEFUL_HIT.has(meta(id).eff) || RAISE_HIT.has(meta(id).name);
    const useful = id => RAISE_HIT.has(meta(id).name) || (USEFUL_HIT.has(meta(id).eff) && (meta(id).ec || 0) * (from.ability === 'Serene Grace' ? 2 : 1) >= 50);
    if (useful(m1)) { if (!raises(m2)) return m1; } else if (useful(m2)) return m2;
    if (from.lastMove && m1 === from.lastMove) return m1;
    if (from.lastMove && m2 === from.lastMove) return m2;
    const eff = id => { const r = E.rawRolls(specNow(from), specNow(to), id, fieldOpts(st, to.side)); return r ? r.eff : 1; };
    const e1 = eff(m1), e2 = eff(m2);
    if (e1 > 1) { if (!(e2 > 1)) return m1; } else if (e2 > 1) return m2;
    if (e1 < 1) { if (!(e2 < 1)) return m2; } else if (e2 < 1) return m1;
    const stab = id => hasType(from, meta(id).type);
    if (stab(m1)) { if (!stab(m2)) return m1; } else if (stab(m2)) return m2;
    if (meta(m1).power !== meta(m2).power) return meta(m1).power > meta(m2).power ? m1 : m2;
    return m2;
  }

  /** Per-decision context: AI damage numbers (93% roll), predictions and knockout checks, computed once. */
  function context(st, side, rng, meIn, foeIn, opt) {
    const me = meIn || act(st, side);
    const foe = foeIn || (act(st, other(side)) && !act(st, other(side)).fainted ? act(st, other(side)) : (actives(st, other(side))[0] || act(st, other(side))));
    // doubles logic runs while it isn't one-on-one ("Doubles is now defined as being a non 1v1 Double Battle")
    const doubles = st.size > 1 && (actives(st, side).length > 1 || actives(st, other(side)).length > 1);
    // damage numbers, shared with the context the prediction runs in (same battle state, same numbers both ways)
    const cache = (opt && opt.cache) || new Map();
    const zero = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    const specs = (opt && opt.specs) || new Map();
    const specOf = m => {
      let sp = specs.get(m);
      if (!sp) { sp = Object.freeze(field.has(m) || m === act(st, m.side) ? specNow(m) : Object.assign(specNow(m), { boosts: zero })); specs.set(m, sp); }
      return sp;
    };
    let zSet = null;   // moves the AI would turn into Z-Moves this turn
    const zKey = from => (from === me && zSet ? [...zSet].join(',') : '');
    const field = new Set(actives(st, 'p').concat(actives(st, 'a')));
    const onField = (a, b) => a !== b && field.has(a) && field.has(b);
    // the damage step for one move: Radical Red's AI counts a 2-5 hit move as two hits (CFRU says three), five with Skill
    // Link (Loaded Dice doesn't count); rec: the target's defences as the shared damage record holds them (see pass)
    function rollsOf(from, to, id, z, rec) {
      const mm = meta(id);
      const hits = z ? 0 : mm.multihit ? (from.ability === 'Skill Link' ? mm.multihit[1] : 2) : st.size > 1 && mm.eff === 29 ? 2 : 0;   // (v161) Surging Strikes too
      return E.rawRolls(specOf(from), specOf(to), id, Object.assign({ hits, crit: mm.alwaysCrit && !z, z }, mm.eff === 126 && !z ? { bp: 1 } : null, fieldOpts(st, to.side), st.size > 1 && !z ? pairOpts(st, from, to, id) : null,   // (v156) the AI works Magnitude out at power 1
        rec ? { defIn: rec.def, spdIn: rec.spd } : {}));
    }
    // (v161) worked out in a double before anyone's move is predicted, so Sucker Punch counts for nothing; nor do Fake Out and
    // First Impression after the first turn out
    const noDamage = (from, id) => st.size > 1 && (meta(id).eff === 237 || (meta(id).eff === 158 && !from.firstTurn));
    // pct: the top roll x pct% (a Pokemon on the bench), else the 93% roll
    const valueOf = (rr, pct) => !rr || !rr.rolls || !rr.rolls.length || rr.eff === 0 ? 0
      : pct ? Math.floor(rr.rolls[rr.rolls.length - 1] * pct / 100) : rr.rolls[Math.min(8, rr.rolls.length - 1)];
    // pct: the AI's damage for a Pokemon on the bench (AI_CalcPartyDmg, AI_CalcMonDefDmg) is its top roll x 96%,
    // "more idealistic" than the 93% it takes between the two on the field
    // fresh: a new calculation (CalculateMoveKnocksOutXHitsFresh), not the number the turn's pass kept
    function dmg(from, to, id, pct, fresh) {
      if (!pct && !fresh && onField(from, to)) {
        const k = keptOf(from, to);
        if (k.has(id)) return k.get(id);
      }
      const z = !!(zSet && from === me && zSet.has(id));
      const k = from.key + '>' + to.key + ':' + id + (z ? 'Z' : '') + (pct ? '@' + pct : '');
      let v = cache.get(k);
      if (v != null) return v;
      v = meta(id).cat !== 'X' && !noDamage(from, id) && to && !to.fainted ? valueOf(rollsOf(from, to, id, z), pct) : 0;
      cache.set(k, v);
      return v;
    }
    /** CalcStrongestMove, the way Radical Red runs it. It works out a Pokemon's moves in moveset order with one shared
     *  damage record, and changes the target's Defense and Sp. Def in that record in place: each move is worked out
     *  against defences that every move worked out before it has already put through the target's stat stages, Eviolite,
     *  Assault Vest, Fur Coat, Marvel Scale, sand, the old Explosion halving and the rest (Close Combat after Pyro Ball,
     *  against a Pokemon at -1 Defense, sees -1 twice; a third move sees it three times). Moves it doesn't work out leave
     *  the record alone: status moves, ones it can't use this turn, fixed-damage moves and ones the target is immune to.
     *  The strongest move does the most damage, capped at the target's HP; ties go to priority, then accuracy, then to a
     *  move that doesn't make contact when contact hurts (Rough Skin, Static, Rocky Helmet...), one without recoil, one
     *  without a stat drop, then to the move a player would pick (the player's side) or a coin flip (the expected dice keep
     *  the first; the sampled odds flip it).
     *  The engine keeps each number for the rest of the turn, except for a move whose tie is settled by contact, recoil or
     *  a stat drop: it skips keeping that one, so it's worked out afresh when the AI asks for it later. Checked in the
     *  game's AI (tools/game_ai.py). */
    function pass(from, to, ignore) {
      const pk = 'P|' + from.key + '>' + to.key + '|' + (ignore || '') + '|' + zKey(from);
      let p = cache.get(pk);
      if (p) return p;
      p = { best: null, kept: new Map() };
      cache.set(pk, p);
      if (!to || to.fainted || to.hp <= 0) return p;
      const can = usable(from, st);
      const badTouch = badIdeaToTouch(st, from, to);
      const recoilHurts = from.ability !== 'Magic Guard';
      const lockable = /^Choice /.test(itemName(from) || '') || from.ability === 'Gorilla Tactics' || from.ability === 'Sage Power';
      const human = from.side === 'p' || alive(st, to.side).length <= 1 || trapped(st, to);   // ShouldUseHumanLikelyMove
      let rec = null, best = null, hd = 0, bestAcc = 0;
      for (const id of from.moves || []) {
        if (!id || id === ignore || !can.includes(id)) continue;
        const mm = meta(id);
        if (mm.cat === 'X' || !(mm.power > 0) || noDamage(from, id)) continue;
        const z = !!(zSet && from === me && zSet.has(id));
        if (mm.eff === 38) {
          // a one-hit KO move goes through the damage step all the same (Radical Red's AI counts 1 HP for it)
          const ch = E.defChain(specOf(from), specOf(to), id, Object.assign({}, fieldOpts(st, to.side), rec ? { defIn: rec.def, spdIn: rec.spd } : {}));
          if (ch) rec = { def: ch.defOut, spd: ch.spdOut };
          continue;
        }
        const rr = rollsOf(from, to, id, z, rec);
        if (rr && rr.defOut != null && !rr.immune && rr.eff !== 0) rec = { def: rr.defOut, spd: rr.spdOut };
        // (v116) capped one short of the target's HP when Sturdy or a Focus Sash would hold against it (full HP, one hit):
        // against a Sturdy Skarmory the game rates the tower Marowak's two-hit Bonemerang above a stronger Fire Punch
        const holds = to.hp === to.maxHp && !mm.multihit && mm.eff !== 44 && ((to.ability === 'Sturdy' && !E.breaksMold(from.ability, id)) || itemName(to) === 'Focus Sash');
        const d = valueOf(rr), dc = Math.min(d, holds ? to.hp - 1 : to.hp);
        let keep = true;
        if (dc > hd) { best = id; hd = dc; bestAcc = 0; }
        else if (dc === hd && best && mm.eff !== 89 && mm.eff !== 144 && mm.eff !== 148 && !pursuitWorks(st, from, to, best)) {
          const tp = priorityOf(st, from, id), bp = priorityOf(st, from, best);
          if (pursuitWorks(st, from, to, id)) { best = id; bestAcc = 0; }
          else if (meta(best).eff === 148 || (tp > bp && mm.eff !== 148)) { best = id; bestAcc = 0; }
          else if (tp === bp) {
            const ca = aiAcc(from, to, id);
            if (!bestAcc) bestAcc = aiAcc(from, to, best);
            if (ca > bestAcc && bestAcc < 100) { best = id; bestAcc = ca; }
            else if (ca === bestAcc || ca >= 100) {
              if (!lockable) {
                const r = settleTie(from, best, id, badTouch, recoilHurts);
                if (r) { keep = false; if (r === 'new') best = id; }
                else if (human) best = humanPick(st, from, to, id, best);
                else if (coin(rng, 0.5)) best = id;   // (v156) AIRandom() & 1: either of two equal attacks
              } else if (mm.power > meta(best).power) best = id;
            }
          }
        }
        if (keep) p.kept.set(id, d);
      }
      p.best = best;
      return p;
    }
    // the numbers the AI goes on this turn: its pass's, and a later pass that leaves a move out (RecalcStrongestMoveIgnoringMove)
    // writes over the ones it works out again
    function keptOf(from, to) {
      const kk = 'K|' + from.key + '>' + to.key + '|' + zKey(from);
      let k = cache.get(kk);
      if (!k) { k = new Map(pass(from, to, null).kept); cache.set(kk, k); }
      return k;
    }
    // MoveKnocksOutXHits: a Substitute or Disguise takes one of the hits, so does a turn spent charging (no Power Herb,
    // no sun for Solar Beam, not charged yet) or recharging (Hyper Beam); Explosion only goes off once; Future Sight and
    // Doom Desire never count; Sturdy and Focus Sash hold at full HP
    function kos(from, to, id, n) {
      const mm = meta(id);
      const mold = MOLD.has(from.ability);
      if (n > 0 && ((to.sub && !mm.sound && from.ability !== 'Infiltrator') || (to.disguise && !mold))) n--;
      if (n > 0 && chargesFirst(st, from, id)) n--;
      if (mm.eff === 7) { if (n > 0) n = 1; } else if (mm.eff === 80 && n > 0) n--;
      if (n <= 0 || mm.eff === 148) return false;
      const d = dmg(from, to, id);
      if (!d) return false;
      // (v116) a two-hit move (effect 44) breaks Sturdy and a Focus Sash too: the game's AI counts the tower Marowak's
      // Bonemerang as a knockout on a full-HP Sturdy Skarmory (tools/game_ai.py)
      if (n === 1 && to.hp === to.maxHp && !mm.multihit && mm.eff !== 44 && ((to.ability === 'Sturdy' && !E.breaksMold(from.ability, id)) || itemName(to) === 'Focus Sash')) return false;
      return d * n >= to.hp;
    }
    const moves = m => (m === me || m === foe ? usable(m, st) : m.moves);
    const attacks = m => moves(m).filter(id => meta(id).cat !== 'X');
    const canKO = (from, to) => attacks(from).some(id => kos(from, to, id, 1));
    const can2HKO = (from, to) => attacks(from).some(id => kos(from, to, id, 2));
    const acc = (from, to, id) => {
      if (zSet && from === me && zSet.has(id)) return 100;   // Z-Moves never miss
      return Math.round(100 * hitChance(st, from, to, meta(id)));
    };
    /** AccuracyCalc: the game's number, without the sure hits (No Guard, Thunder in rain...) but 65535 for a move that
     *  never misses (and a Z-Move), and above 100 with accuracy boosts. With ai (CalcAIAccuracy): a move that has to
     *  recharge counts as 49, a rampage or Rollout 1 less, Final Gambit 5 less. */
    const rawAcc = (from, to, id, ai) => {
      const mm = meta(id);
      let a = mm.acc === 0 || (zSet && from === me && zSet.has(id)) ? 65535 : Math.floor(100 * hitChance(st, from, to, mm, true) + 1e-9);
      if (ai) { if (mm.eff === 80) a = 49; else if (mm.eff === 27 || mm.eff === 117) a -= 1; else if (mm.name === 'Final Gambit') a -= 5; }
      return a;
    };
    /** MoveWillHit: No Guard on either side or Lock-On on the target; else nothing reaches a target up in the air, under
     *  ground or under water but the moves that can; else a move that never misses, a Z-Move, Stomp and the like on a
     *  minimized target, Thunder or Hurricane in rain, or Toxic from a Poison type. */
    const willHit = (from, to, id) => {
      if (from.ability === 'No Guard' || to.ability === 'No Guard' || (from.lockOn && from.lockOn === to.key)) return true;
      const mm = meta(id), L = E.D.moveLists || {}, has = (k, x) => (L[k] || []).includes(x);
      if (to.invuln && !has(to.invulnKind === 'under' ? 'ignoreUnderground' : to.invulnKind === 'water' ? 'ignoreUnderwater' : 'ignoreInAir', id)) return false;
      const rain = /Rain/.test(st.weather || '') && !actives(st, 'p').concat(actives(st, 'a')).some(m => m.ability === 'Cloud Nine' || m.ability === 'Air Lock');
      return mm.acc === 0 || !!(zSet && from === me && zSet.has(id)) || (to.minimized && has('minimizeDouble', id)) || (rain && has('rainAlwaysHit', id))
        || (mm.name === 'Toxic' && hasType(from, 'Poison'));
    };
    /** The accuracy the strongest-move picks compare (CalcStrongestMove, CalcStrongestMoveGoesFirst): 100 for a sure
     *  hit, else CalcAIAccuracy (so Hyper Beam counts as 49 and Outrage loses a tie on accuracy to Dragon Claw). */
    const aiAcc = (from, to, id) => (willHit(from, to, id) ? 100 : rawAcc(from, to, id, true));
    /** The engine's strongest move (CalcStrongestMove; see pass). */
    function strongest(from, to, ignore) {
      if (!onField(from, to)) return passFree(from, to, ignore);
      const p = pass(from, to, ignore || null);
      if (ignore) { const k = keptOf(from, to); for (const [id, v] of p.kept) k.set(id, v); }
      return p.best;
    }
    // off the field: the most damage, capped at the target's HP; ties to priority, then accuracy
    function passFree(from, to, ignore) {
      let best = null, bd = -1, bp = -99, ba = -1;
      for (const id of attacks(from)) {
        if (id === ignore || meta(id).eff === 38) continue;
        const d = Math.min(dmg(from, to, id), to.hp);
        const p = priorityOf(st, from, id), a = aiAcc(from, to, id);
        if (d > bd || (d === bd && d > 0 && (p > bp || (p === bp && a > ba)))) { best = id; bd = d; bp = p; ba = a; }
      }
      return best;
    }
    const foeStrongest = strongest(foe, me);
    // the move the AI expects the player to use (PredictMovesForBanks): the AI's own scoring run on the player's moves,
    // the best one; none at all while the player can't act, and a switch when none of them reaches 100
    const pred = opt && opt.noPredict ? { move: null, sw: false } : predictMove(st, foe, me, rng, cache, specs);
    const predicted = pred.move;
    // CalcShouldAIUseZMove: a Z-Move unless the plain move already knocks out (and more foes remain), never into a
    // Substitute, a Disguise or a predicted Protect; moves with a charge or recharge turn always become Z-Moves
    for (const id of usable(me, st)) {
      const zk = H.zKind(st, me, id);
      if (!zk) continue;
      if (zk === 'evoboost') { (zSet = zSet || new Set()).add(id); continue; }
      const mm = meta(id);
      if ((foe.sub && !mm.sound) || foe.disguise || (predicted && meta(predicted).eff === 111)) continue;
      const always = [80, 155, 75, 145, 151, 246].includes(mm.eff);
      const plainKOs = kos(me, foe, id, 1) && acc(me, foe, id) >= 90 && alive(st, foe.side).length >= 2 && !mm.recoil && mm.eff !== 204 && !(H.SELF_DROP[mm.name]);
      if (always || !plainKOs) (zSet = zSet || new Set()).add(id);
    }
    const myStrongest = strongest(me, foe);
    const firstVs = (a, b, aMove, bMove) => {
      const pa = aMove ? priorityOf(st, a, aMove) : 0, pb = bMove ? priorityOf(st, b, bMove) : 0;
      if (pa !== pb) return pa > pb;
      const sa = speed(st, a), sb = speed(st, b);
      return st.trickRoom ? sa < sb : sa > sb;
    };
    const hitsFirst = id => firstVs(me, foe, id, predicted);
    const c = {
      st, side, rng, me, foe, dmg, kos, canKO, zSet, can2HKO, acc, rawAcc, aiAcc, strongest, myStrongest, foeStrongest, predicted, firstVs, hitsFirst, moves, attacks,
      cls: doubles ? fightingStyleDoubles(st, me) : fightingStyle(st, me), doubles,
      meSpe: speed(st, me), foeSpe: speed(st, foe),
      predSwitch: pred.sw,
      foeKOsMe: !!predicted && meta(predicted).cat !== 'X' && kos(foe, me, predicted, 1),
      foeCanKOMe: canKO(foe, me), foeCan2HKOMe: can2HKO(foe, me),
      iCanKO: canKO(me, foe), iCan2HKO: can2HKO(me, foe),
    };
    return c;
  }

  /** PredictMovesForBanks for one Pokemon against one foe: nothing while it recharges, loafs (Truant) or sleeps without
   *  Sleep Talk or Snore; its locked move while locked in; else the AI's own scripts run on its moves (with no guess
   *  about the other side's move yet): the best one, ties at random, or a switch when none reaches 100. */
  function predictMove(st, m, vs, rng, cache, specs) {
    const none = { move: null, sw: false };
    if (!m || m.fainted || !vs || vs.fainted) return none;
    if (m.recharge || (m.ability === 'Truant' && m.truantLoaf)) return none;
    if (m.status === 'slp' && !m.moves.some(id => ['Sleep Talk', 'Snore'].includes(meta(id).name))) return none;
    const locked = m.charging || (m.rampage && m.lock);
    if (locked && m.moves.includes(locked)) return { move: locked, sw: false };
    const scores = scoreMoves(context(st, m.side, rng, m, vs, { noPredict: true, cache, specs }), false);
    if (!scores.length) return none;
    const top = Math.max(...scores.map(x => x.score));
    if (top < 100) return { move: null, sw: true };
    const best = scores.filter(x => x.score === top);
    return { move: (best.length === 1 || rng.expected ? best[0] : best[Math.floor(rng() * best.length)]).id, sw: false };
  }

  const WISH_ID = 'wish';
  /** A Wish waiting to come true in this Pokemon's spot, a future attack coming down on it. */
  const wishPending = (st, m) => !!(st[m.side].wish && st[m.side].wish[m.slot]);
  const futurePending = (st, m) => !!(st[m.side].future && st[m.side].future[m.slot]);
  /** ShouldUseWishAromatherapy (singles): only a cleric bothers, and only with someone under 65% HP (Wish) or statused
   *  (Heal Bell); never as the last Pokemon when it would fall before the wish comes true, nor against a last foe it can
   *  knock out. */
  function wishWorthIt(c, kind) {
    const { st, me, foe } = c;
    if (kind === WISH_ID && alive(st, me.side).length <= 1) {
      if ((c.foeCan2HKOMe && !me.moves.some(id => meta(id).eff === 111)) || willFaintSecondary(st, me)) return false;
    }
    if (c.iCanKO && alive(st, foe.side).length <= 1) return false;
    if (c.doubles || c.cls !== 'cleric') return false;
    const team = st[me.side].team.filter(m => !m.fainted);
    return kind === WISH_ID ? team.some(m => m.hp * 100 / m.maxHp < 65) : team.some(m => m.status);
  }
  /** TeamFullyHealedMinusBank: every teammate still standing is at full HP. */
  const teamFull = (st, me) => st[me.side].team.every(m => m === me || m.fainted || m.hp >= m.maxHp);

  // ---------------- move scoring ----------------
  function badIdeaToStatus(c, s) {
    const { st, me, foe } = c;
    if (!canStatus(st, foe, s, '', me)) return true;
    if ((CURES[s] || []).includes(itemName(foe))) return true;
    const a = foe.ability;
    if (s === 'slp') return foe.moves.some(id => ['Sleep Talk', 'Snore'].includes(meta(id).name)) || ['Early Bird', 'Shed Skin'].includes(a) || (a === 'Natural Cure' && bench(st, foe.side).length > 0);
    if (s === 'par') return ['Quick Feet', 'Guts', 'Marvel Scale', 'Synchronize'].includes(a);
    if (s === 'brn') return ['Guts', 'Flare Boost', 'Magic Guard', 'Quick Feet', 'Heatproof'].includes(a);
    if (s === 'psn' || s === 'tox') return ['Poison Heal', 'Guts', 'Toxic Boost', 'Magic Guard', 'Quick Feet', 'Marvel Scale'].includes(a);
    return false;
  }
  // IncreaseStatusViability: how much a "status move" bonus is worth for each fighting style
  function statusBonus(c, boost) {
    switch (c.cls) {
      case 'kill': return 0;
      case 'setup': return c.foeCan2HKOMe ? 0 : 3 + boost;   // Radical Red adds the boost here (the public engine source: a flat 3)
      case 'status': return 4 + boost;
      case 'stall': return 3 + boost;
      case 'baton': return boost >= 3 ? 1 : 0;
      case 'cleric': return 3 + boost;
      case 'screens': case 'setupScreens': return 2 + boost;
      case 'phaze': return 4 + boost;
      case 'hazards': return 3;
      case 'dAllOut': return 0;
      case 'dSetup': case 'dTRattack': return 4 + boost;
      case 'dTRsetup': return 7 + boost;
      case 'dUtility': return 3 + boost;
      case 'dPhaze': return 8 + boost;
      case 'dSupport': case 'dTotalSupport': return 2 + boost;
      default: return 0;
    }
  }
  /** (v161) What Protect is worth in doubles (ShouldProtect 0x090C4CC8, the points 0x090C6ABC and 0x090C6B2E): most when its
   *  partner's Earthquake would hit it, then to gain something from the turn or let its partner knock both foes out; past
   *  the first turn it's otherwise used one time in two. */
  function protectBonus(c) {
    const { st, me, foe } = c, mate = actives(st, me.side).find(m => m !== me), p = c.partner;
    if (!mate || isIncapacitated(foe) || foeFaintsResidual(st, me) || (me.status === 'tox' && !['Poison Heal', 'Magic Guard', 'Toxic Boost'].includes(me.ability))) return 0;
    const gains = (['Toxic Orb', 'Flame Orb'].includes(itemName(me)) && !me.status && ['Poison Heal', 'Guts', 'Toxic Boost', 'Flare Boost', 'Magic Guard'].includes(me.ability))
      || (me.ability === 'Speed Boost' && me.boosts.spe < 6 && c.meSpe <= c.foeSpe) || (c.predicted && meta(c.predicted).eff === 7);
    if (!gains && p && p.id && (E.mv(p.id) || {}).tg === 32 && me.ability !== 'Telepathy' && c.dmg(p.m, me, p.id) > 0) return c.cls === 'dAllOut' ? 15 : c.cls === 'dTRattack' ? 12 : 14;
    const both = p && p.id && [8, 32].includes((E.mv(p.id) || {}).tg) && actives(st, foe.side).length > 1 && actives(st, foe.side).every(f => c.kos(p.m, f, p.id, 1));
    if (!gains && !both && (me.protectStreak > 0 || !(st.turn > 1) || !coin(c.rng, 0.5))) return 0;
    return { dAllOut: 12, dSetup: 10, dTRattack: 4, dTRsetup: 7, dUtility: 10, dPhaze: 13, dSupport: 1, dTotalSupport: 1 }[c.cls] || 0;
  }
  /** (v161) IncreaseDoublesDamageViability (0x090C6EA4): an attack that does something more than damage counts as so many
   *  knockout points in doubles, or as one when its partner's move already knocks this foe out. */
  const teamBonus = (c, points) => (DMAP[c.cls] || DMAP.dAllOut)[c.partner && c.partner.foe === c.foe.key && c.partner.id && c.kos(c.partner.m, c.foe, c.partner.id, 1) ? 1 : points];
  // ---------------- setting up: Radical Red's own rules for single battles (decoded from the game's AI code) ----------------
  /** HasUsedMoveWithEffect (HigherThanChance): a move this Pokemon has used since it came in. */
  const usedEffect = (m, effs, minChance) => (m.usedMoves || []).some(id => { const x = meta(id); return effs.includes(x.eff) && (!minChance || (x.ec || 0) >= minChance); });
  const isPhaze = id => !!id && [25, 28].includes(meta(id).eff);   // Haze, Roar and the like
  /** BadIdeaToRaiseStatAgainst: the foe is expected to phaze or Haze, or to put the AI to sleep (a sure or 80%+ sleep
   *  move or Yawn) after it sets up, it has phazed before, or it has Unaware and isn't about to faint. */
  function badIdeaStat(c) {
    const { st, me, foe } = c, p = c.predicted && meta(c.predicted);
    if (p && (p.eff === 25 || p.eff === 28)) return true;
    if (p && (p.eff === 1 || p.eff === 187) && c.acc(foe, me, c.predicted) >= 80 && c.foeSpe < c.meSpe) return true;
    if (usedEffect(foe, [25, 28])) return true;
    return foe.ability === 'Unaware' && !willFaintSecondary(st, foe);
  }
  // moves that lower a stat: [by 2, by 1, as a side effect of an attack]
  const LOWERS = { atk: [58, 18, 68], def: [59, 19, 69], spa: [61, 21, 71], spd: [62, 22, 72], spe: [60, 20, 70], acc: [63, 23, 73], eva: [64, 24, 74] };
  /** BadIdeaToRaise<stat>Against: as above, or the foe has used a move that lowers that stat (by 2; when raising it by
   *  1, also by 1 or as a 75%+ side effect); for Speed, also Trick Room up beyond this turn. */
  function badIdeaToRaise(c, stat, n) {
    if (stat === 'spe' && c.st.trickRoom > 1) return true;
    if (badIdeaStat(c)) return true;
    const [two, one, hit] = LOWERS[stat];
    if (usedEffect(c.foe, [two])) return true;
    return n <= 1 && (usedEffect(c.foe, [one]) || usedEffect(c.foe, [hit], 75));
  }
  /** PhysicalMoveInMoveset: a usable physical attack other than Counter and Fake Out. */
  const physical = (st, m) => usable(m, st).some(id => { const x = meta(id); return x.cat === 'P' && x.power > 0 && x.eff !== 89 && x.name !== 'Fake Out'; });
  /** BankLikelyToUseMoveSplit: 'P' for an attacker (kill, set-up or status style) with a physical move and more raw Attack
   *  than Sp. Atk; 'S' for one with no physical move but a special one and more Sp. Atk; else neither. */
  function likelySplit(st, m) {
    const cls = fightingStyle(st, m), sweeper = cls === 'kill' || cls === 'setup' || cls === 'status';
    const s = E.rawStats(m.spec);
    if (physical(st, m)) return sweeper && s.atk > s.spa ? 'P' : null;
    if (special(st, m)) return sweeper && s.spa > s.atk ? 'S' : null;
    return null;
  }
  const goodAtk = (c, n) => !badIdeaToRaise(c, 'atk', n) && realPhysical(c.st, c.me);
  const goodSpAtk = (c, n) => !badIdeaToRaise(c, 'spa', n) && special(c.st, c.me);
  const goodSpDef = (c, n) => !badIdeaToRaise(c, 'spd', n) && likelySplit(c.st, c.foe) === 'S';
  const goodAcc = (c, n) => !badIdeaToRaise(c, 'acc', n) && usable(c.me, c.st).some(x => meta(x).cat !== 'X' && c.acc(c.me, c.foe, x) < 90);
  /** GoodIdeaToRaiseDefenseAgainst: 1 when the foe will most likely attack physically, 2 when not but the AI has Body
   *  Press, else 0. */
  const defPlan = (c, n) => badIdeaToRaise(c, 'def', n) ? 0 : likelySplit(c.st, c.foe) === 'P' ? 1 : c.me.moves.some(x => meta(x).name === 'Body Press') ? 2 : 0;
  /** GoodIdeaToRaiseSpeedAgainst (smart AI): not a bad idea, and someone on the foe's team (fainted or not) is at least as
   *  fast as the AI now. */
  function speedPlan(c, n) {
    const { st, foe } = c;
    if (!foe || foe.fainted || badIdeaToRaise(c, 'spe', n)) return false;
    return st[foe.side].team.some(m => (m === foe ? c.foeSpe : speed(st, m)) >= c.meSpe);
  }
  /** The foe has a move that goes first: base priority +1, Extreme Speed, a draining attack with Triage, a Flying move with
   *  Gale Wings or a Fire move with Blazing Soul at full HP. */
  function hasPriority(st, f) {
    return usable(f, st).some(id => {
      const x = meta(id);
      if (x.pri === 1 || x.name === 'Extreme Speed') return true;
      if (f.ability === 'Triage' && x.eff === 3 && x.cat !== 'X') return true;
      return f.hp >= f.maxHp && ((f.ability === 'Gale Wings' && x.type === 'Flying') || (f.ability === 'Blazing Soul' && x.type === 'Fire'));
    });
  }
  /** WillBeFasterAfterMoveSpeedBuff: at least as fast as the foe after the boost (+2 for Agility and the like, Shell Smash
   *  and Geomancy, else +1; doubled by Simple; at most +6). */
  function fasterAfter(c, id) {
    const { st, me } = c, mm = meta(id);
    let up = mm.eff === 52 || mm.name === 'Shell Smash' || mm.name === 'Geomancy' ? 2 : 1;
    if (me.ability === 'Simple') up *= 2;
    const spe = Math.min(6, (me.boosts.spe || 0) + up);
    return speed(st, Object.assign({}, me, { boosts: Object.assign({}, me.boosts, { spe }) })) >= c.foeSpe;
  }
  // ShouldTryToSetUpStat, Radical Red's version (single battles). Not into Unaware (unless Stored Power, Power Trip or
  // Body Press makes the boost count), not when about to faint, not badly poisoned at 75% HP or less. A coin flip
  // (Random() & 1) calls it off against a foe that can Haze, Topsy-Turvy or Psych Up, one that can phaze while the AI
  // has others left, and one with a priority move that can 2HKO. Then, moving first: never into a knockout (counting the
  // end-of-turn damage), always against a foe that is out of reach, else up to +3. Moving second: always when the foe
  // will hide (Fly, Dig...), Speed when it makes the AI faster and the foe's move won't knock it out, never when the foe
  // can 2HKO it, else up to +4. The stage limit the move cases pass doesn't count here.
  function shouldSetUp(c, id, stat, limit) {
    const { st, me, foe } = c;
    if (foe.ability === 'Unaware' && !me.moves.some(x => ['Stored Power', 'Power Trip'].includes(meta(x).name)) && !(stat === 'def' && me.moves.some(x => meta(x).name === 'Body Press'))) return false;
    if (willFaintSecondary(st, me)) return false;
    if (stat === 'all') return true;
    if (me.status === 'tox' && !['Poison Heal', 'Magic Guard', 'Toxic Boost'].includes(me.ability) && me.hp * 100 / me.maxHp <= 75) return false;
    let flip = null;   // Random() & 1 == 0, drawn once (with the expected dice it never calls set-up off)
    const tails = () => (flip == null ? (flip = !c.rng.expected && c.rng() < 0.5) : flip);
    const fm = foe.moves.map(meta);
    if (fm.some(x => x.eff === 25 || x.eff === 143 || x.name === 'Topsy-Turvy') && tails()) return false;
    if (fm.some(x => x.name === 'Roar' || x.name === 'Whirlwind' || (x.name === 'Dragon Tail' && !hasType(me, 'Fairy')) || (x.name === 'Circle Throw' && !hasType(me, 'Ghost')))
        && alive(st, me.side).length > 1 && tails()) return false;
    if (hasPriority(st, foe) && c.foeCan2HKOMe && tails()) return false;
    const stage = me.boosts[stat] || 0;
    if (c.doubles) {   // (v161) safe from both foes: no knockout from one it moves before, no two-hit knockout from one it doesn't
      const all = c.mates ? [...c.mates.values()] : [c];
      return stage <= 2 && all.every(x => (x.hitsFirst(id) ? !x.foeCanKOMe : !x.foeCan2HKOMe));
    }
    if (c.hitsFirst(id)) {
      if (c.foeCanKOMe || (c.foeStrongest && c.dmg(foe, me, c.foeStrongest) + residual(st, me) >= me.hp)) return false;
      if (foe.invuln) return true;
      return stage <= 2;
    }
    if (c.predicted && meta(c.predicted).eff === 155) return true;
    if (stat === 'spe' && stage <= 2 && !(c.predicted && c.kos(foe, me, c.predicted, 1)) && fasterAfter(c, id)) return true;
    if (c.foeCan2HKOMe) return false;
    return stage <= 3;
  }
  // IncreaseStatViability, Radical Red's version: attackers and set-up sweepers get 3 + the move's bonus (an attacker
  // still gets 1 for an attack that raises Attack or Sp. Atk); a Baton Passer goes by the stage alone (+5 for Attack, Sp.
  // Atk, Speed, accuracy up to +3; +4 for the defences up to +3; +6 for evasion up to +5); the others score it as a minor
  // status move, a phazer only without Haze of its own
  function statBonus(c, id, stat, limit, boost) {
    if (c.doubles) return statBonusDoubles(c, id, stat, limit, boost);
    const ok = () => shouldSetUp(c, id, stat, limit);
    const s = c.me.boosts[stat] || 0;
    switch (c.cls) {
      case 'kill': return ok() ? 3 + boost : (meta(id).cat !== 'X' && (stat === 'atk' || stat === 'spa') ? 1 : 0);
      case 'setup': return ok() ? 3 + boost : 0;
      case 'baton':
        if (stat === 'eva') return s <= 5 ? 6 : 0;
        if (stat === 'def' || stat === 'spd') return s <= 3 ? 4 : 0;
        return ['atk', 'spa', 'spe', 'acc'].includes(stat) && s <= 3 ? 5 : 0;
      case 'phaze': return !c.me.moves.some(x => meta(x).eff === 25) && ok() ? statusBonus(c, 1) : 0;
      default: return ok() ? statusBonus(c, 1) : 0;
    }
  }
  /** AIScript_Positives for the moves that raise the user's stats, Radical Red's cases: what the move is for and what
   *  that's worth. null for a move that isn't one of them. */
  function setupBonus(c, id) {
    const { st, me, foe } = c, mm = meta(id), n = mm.name, e = mm.eff;
    const isv = (stat, boost) => statBonus(c, id, stat, 2, boost);
    const contrary = me.ability === 'Contrary';
    // the move's chance to raise the stat (Serene Grace doubles it); the game wants 75% or better
    const likely = () => Math.min(100, (mm.ec || 0) * (me.ability === 'Serene Grace' ? 2 : 1)) >= 75;
    const cosmic = () => { const x = defPlan(c, 1); return x ? (x === 1 ? isv('atk', 2) : isv('def', 1)) : goodSpDef(c, 1) ? isv('spd', 1) : 0; };
    switch (e) {
      case 10:   // Howl, Meditate, Sharpen, Acupressure; Hone Claws: Attack, else accuracy
        if (contrary) return 0;
        if (n === 'Hone Claws') return realPhysical(st, me) && goodAtk(c, 1) ? isv('atk', 2) : goodAcc(c, 1) ? isv('acc', 2) : 0;
        return goodAtk(c, 1) ? isv('atk', 2) : 0;
      case 50: return !contrary && goodAtk(c, 2) ? isv('atk', 2) : 0;   // Swords Dance
      case 11: case 51: {   // Defense +1, +2 (Iron Defense, Acid Armor, Barrier, Cotton Guard): against a physical foe the game checks Attack
        if (contrary) return 0;
        const x = defPlan(c, e === 11 ? 1 : 2);
        return x === 1 ? isv('atk', 2) : x === 2 ? isv('def', 1) : 0;
      }
      case 96: if (!likely()) return 0;   // Flame Charge and the like: as Speed +1 when the boost is likely
      // falls through
      case 12: case 52: return !contrary && speedPlan(c, e === 52 ? 2 : 1) ? isv('spe', 3) : 0;   // Speed +1; Agility, Rock Polish, Autotomize
      case 13:   // Growth, Work Up: Attack, else Sp. Atk; Rototiller, Gear Up: Sp. Atk
        if (contrary) return 0;
        if (n === 'Growth' || n === 'Work Up') return realPhysical(st, me) && goodAtk(c, 1) ? isv('atk', 2) : special(st, me) && goodSpAtk(c, 1) ? isv('spa', 2) : 0;
        return goodSpAtk(c, 1) ? isv('spa', 2) : 0;
      case 53: return !contrary && goodSpAtk(c, 2) ? isv('spa', 2) : 0;   // Nasty Plot, Tail Glow
      case 14: case 54: return !contrary && goodSpDef(c, e === 14 ? 1 : 2) ? isv('spd', 1) : 0;   // Sp. Def +1; Amnesia
      case 16: case 56: return 0;   // Double Team, Minimize
      case 208:   // Bulk Up, Coil: Attack, else Defense
        if (contrary) return 0;
        return realPhysical(st, me) && goodAtk(c, 1) ? isv('atk', 2) : defPlan(c, 1) ? isv('def', 1) : 0;
      case 211:   // Calm Mind, Take Heart, Geomancy: Sp. Atk, else Sp. Def; Quiver Dance tries Speed first
        if (contrary) return 0;
        if (n === 'Quiver Dance') { if (foe.ability === 'Dancer') return 0; if (speedPlan(c, 2)) return isv('spe', 3); }
        return goodSpAtk(c, 1) ? isv('spa', 2) : goodSpDef(c, 1) ? isv('spd', 1) : 0;
      case 212:   // Shell Smash: Speed, Attack, Sp. Atk (with Contrary it raises the defences: as Cosmic Power); Dragon Dance, Shift Gear, Tidy Up, Victory Dance: Speed, else Attack
        if (n === 'Shell Smash') return contrary ? cosmic() : speedPlan(c, 2) ? isv('spe', 3) : goodAtk(c, 2) ? isv('atk', 2) : goodSpAtk(c, 2) ? isv('spa', 2) : 0;
        if (contrary) return 0;
        return speedPlan(c, 1) ? isv('spe', 3) : goodAtk(c, 1) ? isv('atk', 2) : 0;
      case 206: return contrary ? 0 : cosmic();   // Cosmic Power, Defend Order: the defences
      case 207: {   // No Retreat, Clangorous Soul: Attack, else Sp. Atk, else Speed
        if (isPhaze(c.predicted)) return 0;
        let b = realPhysical(st, me) ? isv('atk', 2) : 0;
        if (!b && special(st, me)) b = isv('spa', 2);
        return b || isv('spe', 3);
      }
      case 109:   // Curse: a Ghost's, as a status move (more on a trapped foe); else Attack, then Defense, up to +2
        if (hasType(me, 'Ghost')) return statusBonus(c, trapped(st, foe) ? 3 : 1);
        if (contrary || foe.ability === 'Magic Guard' || isPhaze(c.predicted)) return 0;
        if (me.moves.some(x => meta(x).name === 'Gyro Ball')) return isv('atk', 4);
        if ((me.boosts.spe || 0) <= -4) return 0;
        if ((me.boosts.atk || 0) <= 1) return isv('atk', 2);
        return (me.boosts.def || 0) <= 1 ? isv('def', 1) : 0;
      case 139:   // Power-Up Punch, Metal Claw, Meteor Mash (when the boost is likely; twice with Parental Bond); Fell Stinger when it knocks out
        if (contrary) return 0;
        if (n === 'Fell Stinger') return (me.boosts.atk || 0) <= 5 && c.kos(me, foe, id, 1) ? (c.hitsFirst(id) ? 9 : 3) : 0;
        if (me.ability === 'Parental Bond' && goodAtk(c, 2)) return isv('atk', 2);
        return likely() && goodAtk(c, 1) ? isv('atk', 2) : 0;
      case 142:   // Belly Drum, Fillet Away: Attack (more as a Z-Move)
        if (contrary || !realPhysical(st, me) || badIdeaStat(c)) return 0;
        return isv('atk', c.zSet && c.zSet.has(id) ? 5 : 2);
      case 110: return 0;   // Charge Beam, Fiery Dance, Mystical Power, Torch Song: no case of their own
      default: return null;
    }
  }
  // IncreaseStatViability in double battles (0x090C5D0C): a set-up attacker always takes it while that stat isn't raised
  // yet (+17; the defences never), an all-out attacker never; the others score it as a minor status move when it's safe
  function statBonusDoubles(c, id, stat) {
    if (c.cls === 'dAllOut') return 0;
    if (c.cls === 'dSetup') return stat === 'def' || stat === 'spd' || (c.me.boosts[stat] || 0) > 0 ? 0 : 17;
    return shouldSetUp(c, id, stat) ? statusBonus(c, 1) : 0;
  }
  /** GoodIdeaToRaiseAttackAgainst: the foe doesn't ignore boosts (Unaware), it isn't maxed out, and it has a real attack of that kind. */
  function goodToRaise(c, cat) {
    const { me, foe } = c, stat = cat === 'P' ? 'atk' : 'spa';
    if (foe.ability === 'Unaware' && !MOLD.has(me.ability)) return false;
    if ((me.boosts[stat] || 0) >= 6) return false;
    return me.moves.some(x => { const m = meta(x); return m.cat === cat && (m.power || 0) > 1; });
  }
  /** Which stat a boosting move is mainly for, the stage limit and the bonus (double battles). */
  function boostPlan(c, id) {
    const { me } = c;
    const mm = meta(id), e = mm.eff;
    const b = H.SETUP[mm.name] || H.EFFECT_BOOST[e] || {};
    const phys = me.moves.some(x => meta(x).cat === 'P'), spec = me.moves.some(x => meta(x).cat === 'S');
    const foePhys = c.foe.moves.some(x => meta(x).cat === 'P'), foeSpec = c.foe.moves.some(x => meta(x).cat === 'S');
    const slower = c.meSpe <= c.foeSpe;
    if (b.spe > 0 && (slower || !(b.atk > 0 || b.spa > 0))) return { stat: 'spe', limit: 2, boost: 3, good: slower };
    if (b.atk > 0 && phys) return { stat: 'atk', limit: 2, boost: 2, good: true };
    if (b.spa > 0 && spec) return { stat: 'spa', limit: 2, boost: 2, good: true };
    if (b.def > 0 && (foePhys || me.moves.some(x => meta(x).name === 'Body Press'))) return foePhys ? { stat: 'atk', limit: 4, boost: 2, good: true } : { stat: 'def', limit: 2, boost: 1, good: true };
    if (b.spd > 0 && foeSpec) return { stat: 'spd', limit: 4, boost: 1, good: true };
    if (b.eva > 0) return { stat: 'eva', limit: 6, boost: 4, good: true };
    if (b.acc > 0) return { stat: 'acc', limit: 6, boost: 2, good: true };
    return { good: false };
  }
  /** IsBankIncapacitated: asleep, recharging or loafing (with FROSTBITE on, frostbite doesn't count). */
  const isIncapacitated = m => m.status === 'slp' || !!m.recharge || (m.ability === 'Truant' && !!m.truantLoaf);
  /** ShouldUseSubstitute: the foe can't act, or the move the AI expects from it (not a switch) does less than a quarter
   *  of the AI's max HP when the Substitute goes up first, or leaves it above a quarter when the Substitute comes second. */
  function subWorthIt(c, id) {
    const { me, foe } = c;
    if (isIncapacitated(foe)) return true;
    if (!c.predicted) return false;
    const d = c.dmg(foe, me, c.predicted), q = Math.floor(me.maxHp / 4);
    return c.hitsFirst(id) ? d < Math.max(1, q) : me.hp - d > q;
  }
  // ShouldRecover
  function shouldRecover(c, id, heal) {
    const { st, me, foe } = c;
    const incapacitated = isIncapacitated(foe);
    if (c.hitsFirst(id)) {
      if (c.foeCanKOMe && !koAfterHealing(c, heal, false)) return true;
      if (c.foeCan2HKOMe && !incapacitated && heal > me.hp && coin(c.rng, 0.5)) return true;
    } else if (!c.foeCanKOMe && !incapacitated && c.foeCan2HKOMe && !koAfterHealing(c, heal, true)) return true;
    void st;
    return false;
  }
  /** CanKnockOutAfterHealing (one hit): does any of the foe's moves still knock it out once it heals? Worked out fresh,
   *  so the turn's kept numbers (see pass) don't count here. Slower than the foe (firstHit), it takes that move's hit
   *  first, then heals, then gets its Leftovers-type healing and loses its poison-type damage at the end of the turn. */
  function koAfterHealing(c, heal, firstHit) {
    const { st, me, foe } = c;
    if (foe.status === 'slp' && !foe.moves.some(x => meta(x).name === 'Snore')) return false;
    if (foe.status === 'slp' || foe.recharge || (foe.ability === 'Truant' && foe.truantLoaf)) return false;
    // GetAmountToRecoverBy(MOVE_PROTECT): Leftovers, unless the end-of-turn damage is at least as much; then that damage
    const lose = residual(st, me, true), lefties = itemName(me) === 'Leftovers' ? Math.max(1, Math.floor(me.maxHp / 16)) : 0;
    const end = lefties > lose ? lefties : 0;
    for (const x of usable(foe, st)) {
      if (meta(x).cat === 'X') continue;
      const d = c.dmg(foe, me, x, 0, true);
      if (!firstHit) { if (d >= Math.min(me.maxHp, me.hp + heal)) return true; continue; }
      if (d >= me.hp) return true;
      const hp = Math.min(me.maxHp, Math.max(0, me.hp - d + heal + end - lose));
      if (d >= hp) return true;
    }
    return false;
  }
  function healAmount(c, id) {
    const { st, me } = c, mm = meta(id), w = st.weather || '';
    if (mm.eff === 132) return Math.floor(me.maxHp * (/Sun/.test(w) ? 2 / 3 : w ? 1 / 4 : 1 / 2));
    if (mm.eff === 162) return Math.floor(me.maxHp * [0, 0.25, 0.5, 1][Math.min(3, me.stockpile || 0)]);
    if (mm.eff === 37) return me.maxHp - me.hp;
    return Math.floor(me.maxHp / 2);
  }
  /** AnyUsefulOffseniveStatIsRaised: a raised stat it can use (Attack with a physical move, Defense with Body Press,
   *  Sp. Atk with a special move, any Speed), an active Flash Fire with a Fire move, or Unburden going. */
  function usefulBoost(st, m) {
    const mv = usable(m, st), b = m.boosts;
    return (b.atk > 0 && realPhysical(st, m)) || (b.def > 0 && mv.some(id => meta(id).name === 'Body Press'))
      || (b.spa > 0 && special(st, m)) || b.spe > 0 || (m.flashFire && mv.some(id => meta(id).type === 'Fire' && meta(id).cat !== 'X'))
      || (m.unburden && !m.item);
  }
  /** RealPhysicalMoveInMoveset / SpecialMoveInMoveset: usable attacks of that kind (not Counter, Fake Out, Foul Play,
   *  Body Press; not Mirror Coat). */
  const realPhysical = (st, m) => usable(m, st).some(id => { const x = meta(id); return x.cat === 'P' && x.power > 0 && x.eff !== 89 && !['Fake Out', 'Foul Play', 'Body Press'].includes(x.name); });
  const special = (st, m) => usable(m, st).some(id => { const x = meta(id); return x.cat === 'S' && x.power > 0 && x.eff !== 144; });
  /** (v117) When the game gives a status move that lowers a stat its bonus (found by running the game's AI): Attack and
   *  Sp. Atk above -2 on a foe with an attack of that kind (Body Press and Foul Play don't count: they don't use its
   *  Attack); Defense and Sp. Def above -2 with an attack of mine of that kind; Speed when the foe is at least as fast;
   *  accuracy always; evasion never. */
  function dropWorthIt(c, k, id) {
    const { st, me, foe } = c, at = foe.boosts[k] || 0;
    // nothing when it can knock the foe out but moves second, or when a bad-move check took 10 off (Clear Body and the like)
    if ((c.iCanKO && !c.hitsFirst(id)) || dropBlocked(foe, k)) return false;
    switch (k) {
      case 'atk': return at > -2 && realPhysical(st, foe);
      case 'spa': return at > -2 && special(st, foe);
      case 'def': return at > -2 && realPhysical(st, me);
      case 'spd': return at > -2 && special(st, me);
      case 'spe': return at > -6 && c.meSpe <= c.foeSpe;
      case 'acc': return true;
      default: return false;
    }
  }
  /** A foe a stat drop can't touch: Clear Body and the like, Clear Amulet; Hyper Cutter keeps its Attack. */
  const dropBlocked = (foe, k) => ['Clear Body', 'White Smoke', 'Full Metal Body', 'Mirror Armor'].includes(foe.ability) || itemName(foe) === 'Clear Amulet'
    || (k === 'atk' && foe.ability === 'Hyper Cutter');
  /** The game's check for a damager whose attacking stat has been cut to -3 or lower (OFFENSIVE_STAT_MIN_NUM). With
   *  both kinds of attack the game compares a constant instead of the Attack stage, so only Sp. Atk counts there. */
  function attackStatsBad(st, m) {
    const phys = realPhysical(st, m), spec = special(st, m);
    if (phys && !spec) return m.boosts.atk <= -3;
    if (!phys && spec) return m.boosts.spa <= -3;
    if (phys && spec) return m.boosts.spa <= -3;
    return false;
  }
  /** WillTakeSignificantDamageFromEntryHazards: Stealth Rock and Spikes would take its current HP, or 1/n of its max. */
  const bigEntryDamage = (st, m, n) => { const d = hazardDamage(st, m.side, m); return d > 0 && (d >= m.hp || d >= Math.floor(m.maxHp / n)); };
  /** WillFaintFromSecondaryDamage: its perish count is up, or end-of-turn damage (after its own healing) takes it out. */
  const willFaintSecondary = (st, m) => m.perish === 0 || willFaintResidual(st, m);
  /** IsTrapped (for switching): bound, caught by Mean Look and the like, or kept in by Shadow Tag, Arena Trap or Magnet
   *  Pull; never a Ghost type or a Shed Shell holder. */
  function trapped(st, m) {
    if (hasType(m, 'Ghost') || itemName(m) === 'Shed Shell') return false;
    if (m.bound || m.trappedBy || m.ingrain) return true;
    return actives(st, other(m.side)).some(f => {
      // the trapper's own ability: a Shadow Tag that only the temporary Mega Evolution gives (Gengar holding its Mega
      // Stone) doesn't count here (checked in the game: Ghost Curse +1, not +3), though its damage does use the Mega's
      const ab = PRE_MEGA.has(f) ? PRE_MEGA.get(f) : f.ability;
      return (ab === 'Shadow Tag' && m.ability !== 'Shadow Tag') || (ab === 'Arena Trap' && grounded(m)) || (ab === 'Magnet Pull' && hasType(m, 'Steel'));
    });
  }
  /** IsAffectedByFocusSash / IsAffectedBySturdy / IsDamageHalvedDueToFullHP: at full HP behind a Sash, Sturdy, Multiscale
   *  (unless the attacker breaks the mold) or Shadow Shield. */
  const fullHpGuard = (c, id) => {
    const { me, foe } = c;
    if (foe.hp !== foe.maxHp) return false;
    return itemName(foe) === 'Focus Sash' || (foe.ability === 'Sturdy' && !MOLD.has(me.ability)) || (foe.ability === 'Multiscale' && !MOLD.has(me.ability)) || foe.ability === 'Shadow Shield';
  };
  /** CanKnockOutWithoutMove (ignoring Future Sight and Doom Desire, which can't knock out now). */
  const koWithout = (c, id) => c.attacks(c.me).some(x => x !== id && meta(x).eff !== 148 && c.kos(c.me, c.foe, x, 1));
  /** ShouldPivot (ai_advanced.c), line by line: 'now' (the switch check chose to pivot), 'pivot', 'try' (no change)
   *  or 'dont'. */
  function shouldPivot(c, id) {
    const { st, me, foe } = c;
    if (c.goodToPivot) return 'now';
    const boosted = (usefulBoost(st, me) && isDamager(c.cls)) || (foe.boosts.eva || 0) >= 4;
    const best = c.bestSw || (c.bestSw = pickSwitch(c.ranked || (c.ranked = switchScores(st, me.side, c)), c.rng));
    const flags = best ? best.flags : 0;
    if (bigEntryDamage(st, me, 4)) return 'dont';
    if (!bench(st, me.side).length) return 'try';
    if (c.predSwitch && !boosted) return 'pivot';   // switch to a better answer to whatever comes in
    const damaging = meta(id).cat !== 'X';
    const guard = fullHpGuard(c, id);
    const hz = st[me.side].hazards, hazardsHere = hz.sr || hz.spikes || hz.tspikes || hz.web;
    if (c.hitsFirst(id)) {
      if (!koWithout(c, id)) {
        if (c.iCanKO) return 'try';   // this is its only knockout move
        if (isDamager(c.cls) && c.iCan2HKO) {
          if (c.foeCanKOMe) return 'pivot';
          if (damaging && ((flags & F.RESIST_ALL && flags & (F.KO | F.HAZARDS)) || guard)) return 'pivot';
        } else if (!boosted) {
          if (isDamager(c.cls) && damaging && guard) return 'pivot';
          if (flags & (F.WALLS | F.RESIST_ALL)) {
            if (hazardsHere && flags & F.HAZARDS) return 'pivot';
            if (willFaintSecondary(st, me)) return 'pivot';
            if (isDamager(c.cls)) return attackStatsBad(st, me) ? 'pivot' : 'try';
          }
        }
      }
    } else if (c.foeCanKOMe) {
      return meta(id).eff === 153 ? 'dont' : 'try';   // Teleport goes last: use something else
    } else if (c.foeCan2HKOMe) {
      if (c.iCanKO) { if (!koWithout(c, id)) return 'try'; }
      else if (isDamager(c.cls) && flags & F.KO && flags & (F.OUTSPEEDS | F.WALLS | F.RESIST_ALL)) return 'pivot';
    } else if (c.iCanKO) {
      if (!koWithout(c, id) && !boosted) return 'try';
    } else if (c.iCan2HKO) {
      if (isDamager(c.cls) && damaging && ((flags & F.KO && flags & (F.OUTSPEEDS | F.WALLS | F.RESIST_ALL)) || (flags & F.RESIST_ALL && flags & F.HAZARDS) || guard)) return 'pivot';
    } else {
      if (isDamager(c.cls) && flags & F.KO && flags & F.OUTSPEEDS) return 'pivot';
      if (!boosted && flags & (F.OUTSPEEDS | F.WALLS | F.RESIST_ALL)) {
        if (hazardsHere && flags & F.HAZARDS) return 'pivot';
        if (willFaintSecondary(st, me)) return 'pivot';
        if (isDamager(c.cls) && attackStatsBad(st, me)) return 'pivot';
        return 'try';
      }
    }
    return 'dont';
  }
  // IncreasePivotViability by fighting style
  const PIVOT_BONUS = { kill: 3, setup: 9, status: 9, stall: 9, baton: 9, cleric: 7, screens: 7, setupScreens: 7, phaze: 4, hazards: 3 };

  /** (v161) What only happens with four Pokemon out, in place of the cuts below (0 when none of it does): a partner that draws the move in or stops it, on either side, and status
   *  moves into an ability that absorbs them. Every one checked in the game's AI. */
  const DRAWS = { Electric: 'Lightning Rod', Water: 'Storm Drain' }, STOPS_PRIORITY = new Set(['Dazzling', 'Queenly Majesty', 'Armor Tail']);
  function pairNegatives(c, id) {
    const { st, me, foe } = c, mm = meta(id), status = mm.cat === 'X', mold = MOLD.has(me.ability);
    const tg = (E.mv(id) || {}).tg || 0, at = tg === 0 || tg === 8 || tg === 32;
    const mate = actives(st, me.side).find(m => m !== me), foe2 = actives(st, foe.side).find(f => f !== foe);
    if (mm.eff === 176) return mate ? 0 : -10;   // Helping Hand with no one to help
    if (!at) return 0;
    if (tg === 0 && DRAWS[mm.type] && !mold) {
      if (foe2 && foe2.ability === DRAWS[mm.type]) return -20;
      if (mate && mate.ability === DRAWS[mm.type]) return -10;
    }
    if (mm.eff === 151 && !(/Sun/.test(st.weather || '') && !actives(st, me.side).concat(actives(st, foe.side)).some(m => ['Cloud Nine', 'Air Lock'].includes(m.ability))) && itemName(me) !== 'Power Herb') {
      // a turn to charge (0x090CD2A6): worse if the foe can block it with Protect, or is slower and would knock it out meanwhile
      let v = -4;
      if (!isIncapacitated(foe)) {
        if (usable(foe, st).some(x => ['Protect', "King's Shield", 'Spiky Shield'].includes(meta(x).name))) v -= 8;
        else if (c.predicted) v -= c.meSpe > c.foeSpe ? (c.foeCanKOMe ? 4 : 0) : c.foeCan2HKOMe ? 8 : 0;
      }
      return v;
    }
    if (!mold && [foe, foe2].some(f => f && STOPS_PRIORITY.has(f.ability)) && priorityOf(st, me, id) > 0) return -10;
    if (status) {
      if (!mold && ABSORBS[foe.ability] === mm.type) return -20;
      if (/Powder|Spore/.test(mm.name) && hasType(foe, 'Grass')) return -20;
      if (foe.ability === 'Good as Gold') return -20;
      if (me.ability === 'Prankster' && hasType(foe, 'Dark')) return -10;
    }
    return 0;
  }
  /** (v173) Doubles: a side's average Speed (rounded down), what the game weighs Trick Room by. A Pokemon expected to Mega Evolve counts with the
   *  Mega's own Speed here, unlike when it's about who moves first. */
  function sideSpeed(st, side) {
    const of = m => {
      const mega = MEGA_SPE.get(m), was = m.speRaw; if (mega == null) return speed(st, m);
      m.speRaw = mega; try { return speed(st, m); } finally { m.speRaw = was; }
    };
    const out = actives(st, side).filter(m => !m.fainted);
    return out.length ? Math.floor(out.reduce((t, m) => t + of(m), 0) / out.length) : 0;
  }
  /** AIScript_Negatives: moves that would fail, be absorbed or backfire. */
  function negatives(c, id) {
    const { st, me, foe } = c, mm = meta(id), n = mm.name, e = mm.eff;
    const mold = MOLD.has(me.ability);
    // Radical Red rules out a Ground-type move, status ones included, against a Flying-type foe (score 0); against
    // Levitate it's the usual no-effect cut below. Found by running the game's AI in an emulator (tools/game_ai.py).
    // (v116) Not a bone move with Bone Zone, which hits a Flying type (the game scores the tower Marowak's Bonemerang
    // against Skarmory as any other attack)
    if (c.doubles && mold && mm.type === 'Ground' && hasType(foe, 'Flying') && n !== 'Thousand Arrows' && !foe.roosted) return -15;   // (v161) the ordinary no-effect cut with Mold Breaker
    if (c.doubles && mm.type === 'Ground' && mm.cat !== 'X' && itemName(foe) === 'Air Balloon' && n !== 'Thousand Arrows') return -100;   // (v161)
    if (mm.type === 'Ground' && hasType(foe, 'Flying') && n !== 'Thousand Arrows' && !(me.ability === 'Bone Zone' && BONE_MOVES.has(n)) && !st.gravity && itemName(foe) !== 'Iron Ball' && !foe.smackedDown && !foe.roosted) return -100;
    if (mm.cat !== 'X') {
      if (e === 148 && futurePending(st, foe)) return -10;   // a future attack is already coming there
      if (e === 168 && !bench(st, me.side).length) return -10;   // Final Gambit, the Memento effect: no one to come in after
      if (!mold && ABSORBS[foe.ability] === mm.type && !(foe.ability === 'Levitate')) return -20;
      if (c.dmg(me, foe, id) === 0 && !(mm.power <= 1) && e !== 7 && !(c.doubles && (e === 237 || (e === 158 && E.typeEff(mm.type, foe.types) !== 0)))) return -15;   // no effect (type immunity, Levitate, Wonder Guard): AI_STANDARD_DAMAGE
      if (mm.power <= 1 && E.typeEff(mm.type, foe.types) === 0 && me.ability !== 'Scrappy') return -10;   // fixed damage into an immunity
      if (c.doubles && e === 3 && foe.ability === 'Liquid Ooze' && !c.kos(me, foe, id, 1)) return -6;   // (v161)
      if (e === 8 && foe.status !== 'slp' && foe.ability !== 'Comatose') return -10;
      // moves that would fail (the engine's own checks: EFFECT_POLTERGEIST, EFFECT_LAST_RESORT, EFFECT_RECYCLE for Belch,
      // EFFECT_DAMAGE_SET_TERRAIN for Steel Roller, EFFECT_BURN_UP, EFFECT_SNORE, EFFECT_SPIT_UP, EFFECT_COUNTER, EFFECT_ENDEAVOR)
      if (n === 'Poltergeist' && !foe.item) return -10;
      if (n === 'Last Resort') { const others = me.moves.filter(x => x !== id), used = me.usedMoves || []; if (!others.length || others.some(x => !used.includes(x))) return -10; }
      if (n === 'Belch' && !me.ateBerry) return -10;
      if (n === 'Steel Roller' && !st.terrain) return -10;
      if ((n === 'Burn Up' && !hasType(me, 'Fire')) || (n === 'Double Shock' && !hasType(me, 'Electric'))) return -10;
      if (n === 'Snore' && me.status !== 'slp' && me.ability !== 'Comatose') return -10;
      if (n === 'Spit Up' && !me.stockpile) return -10;
      if (/^(Counter|Mirror Coat|Metal Burst|Comeuppance)$/.test(n)) {
        if (!c.predicted || meta(c.predicted).cat === 'X') return -10;
        if ((n === 'Metal Burst' || n === 'Comeuppance') && c.hitsFirst(id)) return -10;   // no negative priority: it goes first and fails
      }
      if (e === 189 && me.hp > (me.hp + foe.hp) / 2) return -10;   // Endeavor
      if (n === 'Fling' && !me.item) return -10;
      if (e === 237 && (!c.predicted || meta(c.predicted).cat === 'X')) return -9;
      if (e === 170 && c.foeStrongest && !c.hitsFirst(id)) return -10;
      if (e === 7) {
        // (v96) Radical Red's trainers use Explosion and Self-Destruct like any other attack: in the logs they did it 6 of
        // the 7 times it was their strongest move, at full HP too (Brock's Geodude on turn 1, Ricardo's Weezings, Erika's
        // Electrode). They hold it into a Protect they see coming, into Damp, and as their last Pokemon against more than one
        if (c.predicted && meta(c.predicted).eff === 111) return -10;
        if (foe.ability === 'Damp' && !mold) return -10;
        if (!bench(st, me.side).length && bench(st, foe.side).length) return -10;
        // (v156) 4 off unless it's the only knockout; the bonus in positives (EFFECT_EXPLOSION) gives them back. Every score checked in the game
        const last = alive(st, foe.side).length === 1;
        if (c.kos(me, foe, id, 1) ? !last && c.attacks(me).some(x => x !== id && c.kos(me, foe, x, 1)) : true) return -4;
      }
      return 0;
    }
    const foeTargeted = (!(BOOST_EFFECTS.has(e) || H.SETUP[n] || HEAL_EFFECTS.has(e) || [37, 111, 112, 35, 65, 136, 137, 115, 164, 228, 239, 98, 153, 124, 47, 79, 142, 160, 127, 179, 114].includes(e))
      && n !== 'Healing Wish' && n !== 'Lunar Dance') || n === 'Parting Shot';
    if (foeTargeted && foe.ability === 'Magic Bounce' && !mold) return -10;
    if (foeTargeted && foe.sub && !mm.sound && me.ability !== 'Infiltrator' && e !== 28) return -10;
    // (v96) a trainer puts only one of your Pokemon to sleep at a time: in the logs no trainer ever used Yawn, Sleep
    // Powder, Hypnosis or the like while one of yours slept, in the party too (Lass Anne's Audino stopped using Yawn the
    // turn Bulbasaur went back asleep, and used it again once it woke). Bad Dreams ignores that
    if ((STATUS_EFFECT[e] === 'slp' || e === 187) && me.side === 'a' && foe.side !== me.side && me.ability !== 'Bad Dreams'
      && (st[foe.side].team || []).some(x => x !== foe && !x.fainted && x.status === 'slp')) return -10;
    if (STATUS_EFFECT[e]) {
      if (!canStatus(st, foe, STATUS_EFFECT[e], n, me)) return -10;
      // Radical Red: a status move that paralyses a foe that's slower already loses 2 (Thunder Wave, Glare; Nuzzle and the
      // other attacks don't). Found by running the game's AI (tools/game_ai.py)
      // (v161) in doubles it's the average Speed of the two sides that counts
      if (e !== 67) return 0;
      const pace = sd => { const l = actives(st, sd); return Math.floor(l.reduce((t, m) => t + (m === me ? c.meSpe : m === foe ? c.foeSpe : speed(st, m)), 0) / (l.length || 1)); };
      return (st.size > 1 ? pace(foe.side) < pace(me.side) : c.foeSpe < c.meSpe) ? -2 : 0;
    }
    if (e === 187) return !foe.status && !foe.yawn && canStatus(st, foe, 'slp', n, me) ? 0 : -10;
    if (BOOST_EFFECTS.has(e) || H.SETUP[n]) {
      const b = H.SETUP[n] || H.EFFECT_BOOST[e] || {};
      const ups = Object.entries(b).filter(([, v]) => v > 0).map(([k]) => k);
      if (me.ability === 'Contrary') return -10;
      // Radical Red's own cases for the one-stat raisers: Attack needs a physical attack, Sp. Atk a special one (Growth and
      // Work Up either), Speed is no use under Trick Room; each stops at +6 of that stat
      if (e === 10 || e === 50) return me.boosts.atk >= 6 || !realPhysical(st, me) ? -10 : 0;
      if (e === 11 || e === 51) return me.boosts.def >= 6 ? -10 : 0;
      if (e === 12 || e === 52) return me.boosts.spe >= 6 || st.trickRoom ? -10 : 0;
      if (n === 'Growth' || n === 'Work Up') return (me.boosts.atk >= 6 && me.boosts.spa >= 6) || (!realPhysical(st, me) && !special(st, me)) ? -10 : 0;
      if (e === 13 || e === 53) return me.boosts.spa >= 6 || !special(st, me) ? -10 : 0;
      if (ups.length && ups.every(k => (me.boosts[k] || 0) >= 6)) return -10;
      if (n === 'Stockpile' && (me.stockpile || 0) >= 3) return -10;
      return 0;
    }
    if (H.EFFECT_DROP[e]) {
      const k = Object.keys(H.EFFECT_DROP[e])[0];
      // (v117) an accuracy drop never loses 10 for the stage (Kinesis at -6 still 105 in the game)
      if ((k !== 'acc' && (foe.boosts[k] || 0) <= -6) || dropBlocked(foe, k)) return -10;
      if (['Contrary', 'Defiant', 'Competitive'].includes(foe.ability)) return -10;
      // (v117) found by running the game's AI (tools/game_ai.py): Growl, Charm (and Sand Attack and Smokescreen, which lower
      // Attack in Radical Red) lose 10 on a foe with no physical move at all, Confide and Eerie Impulse on one with no
      // special move; Cotton Spore on a Grass type, Overcoat or Safety Goggles (powder)
      if (k === 'atk' && !usable(foe, st).some(x => meta(x).cat === 'P')) return -10;
      if (k === 'spa' && !usable(foe, st).some(x => meta(x).cat === 'S')) return -10;
      if (n === 'Cotton Spore' && (hasType(foe, 'Grass') || foe.ability === 'Overcoat' || itemName(foe) === 'Safety Goggles')) return -10;
      // Growl or Screech against Soundproof: 10 off, and the game still adds the bonus below (95)
      if (mm.sound && foe.ability === 'Soundproof') return -10;
      return 0;
    }
    if (e === 179) return wishPending(st, me) ? -10 : 0;   // Wish: one at a time
    if (e === 114) {   // Perish Song (singles): not as the last Pokemon against more than one, not on a foe already singing along
      if (alive(st, me.side).length === 1 && me.ability !== 'Soundproof' && alive(st, foe.side).length >= 2) return -10;
      return foe.perish != null || foe.ability === 'Soundproof' ? -10 : 0;
    }
    if (e === 168) {   // the Memento effect: Healing Wish, Lunar Dance, Memento
      if (!bench(st, me.side).length) return -10;
      if (n === 'Healing Wish' || n === 'Lunar Dance') return teamFull(st, me) ? -10 : 0;
      if (foe.sub && me.ability !== 'Infiltrator') return -10;
      return foe.boosts.atk <= -6 && foe.boosts.spa <= -6 ? -10 : 0;
    }
    if (n === 'Strength Sap') return (c.doubles ? (foe.boosts.atk || 0) <= -6 : me.hp >= me.maxHp) ? -10 : 0;   // (v161) the game only looks at the foe's Attack
    if (HEAL_EFFECTS.has(e)) {
      // the very smart AI heals at full HP to stall out a foe that takes damage every turn or is confused (singles)
      const pct = Math.floor(me.hp * 100 / me.maxHp);
      if (!c.doubles && (foeResidual(st, foe, true) > 0 || foe.confused)) return pct >= 100 ? -1 : 0;
      return pct >= 100 ? -10 : pct >= 90 ? -9 : 0;
    }
    if (e === 37) return me.hp >= me.maxHp || me.status === 'slp' || ['Insomnia', 'Vital Spirit', 'Comatose', 'Purifying Salt'].includes(me.ability) || (st.terrain === 'Electric' && grounded(me)) ? -10 : 0;
    if (e === 112) {
      const hz = st[foe.side].hazards;
      const done = (n === 'Stealth Rock' && hz.sr) || (n === 'Spikes' && hz.spikes >= 3) || (n === 'Toxic Spikes' && hz.tspikes >= 2) || (n === 'Sticky Web' && hz.web);
      return done || alive(st, foe.side).length <= (c.doubles ? actives(st, foe.side).length : 1) ? -10 : 0;   // (v161) no one left to come in
    }
    if (e === 35) return st[me.side].screens.light ? -10 : 0;
    if (e === 65) return (n === 'Aurora Veil' ? (st[me.side].screens.veil || !/Snow|Hail/.test(st.weather || '')) : st[me.side].screens.reflect) ? -10 : 0;
    if (e === 111) return me.protectStreak > 0 ? -10 : 0;
    if (e === 84) return hasType(foe, 'Grass') || foe.seeded ? -10 : 0;
    if (c.doubles && e === 228 && n === 'Trick Room') {
      // (v173) the two sides' average Speeds decide, and it isn't for both of them in one turn
      const us = sideSpeed(st, me.side), them = sideSpeed(st, foe.side);
      return ((st.trickRoom ? us < them : us > them) ? -10 : 0) + (c.partner && meta(c.partner.id).name === n ? -10 : 0);
    }
    if (e === 228 && n === 'Trick Room') return (st.trickRoom ? c.meSpe < c.foeSpe : c.meSpe > c.foeSpe) ? -10 : 0;
    if (e === 239 && n === 'Tailwind') return st[me.side].tailwind || st.trickRoom > 1 ? -10 : 0;
    if (e === 98) return me.destinyBond ? -10 : 0;
    if (e === 79) return me.sub || me.hp <= me.maxHp / 4 ? -10 : 0;
    if (n === 'Shed Tail') return me.hp <= me.maxHp / 2 || !bench(st, me.side).length ? -10 : 0;   // (v84) it fails at half HP or less
    if (e === 28) return !bench(st, foe.side).length || foe.ability === 'Suction Cups' ? -10 : 0;
    if (e === 175) return foe.taunt ? -10 : 0;
    if (e === 176 && !c.doubles) return -10;   // (v156) Helping Hand with no partner
    if (e === 47 && me.focus) return -10;
    // (v156) the game's own slip: Parting Shot loses 10 while it can lower both Attack and Sp. Atk, that is nearly always
    if (n === 'Parting Shot' && foe.ability !== 'Contrary' && !dropBlocked(foe, 'atk') && !dropBlocked(foe, 'spa') && foe.boosts.atk > -6 && foe.boosts.spa > -6) return -10;
    if (e === 124) return st[me.side].safeguard ? -10 : 0;
    if (n === 'Guard Split') { const a = E.rawStats(me.spec), b = E.rawStats(foe.spec); return (a.def & 255) + (a.spd & 255) >= (b.def & 255) + (b.spd & 255) ? -10 : 0; }
    if (e === 90) return foe.encore || (!c.hitsFirst(id) && !c.predicted) ? -10 : 0;
    if (e === 49 || e === 118 || e === 166) return foe.confused || foe.ability === 'Own Tempo' ? -10 : 0;
    if (e === 136) return /Rain/.test(st.weather || '') ? -10 : 0;
    if (e === 137) return /Sun/.test(st.weather || '') ? -10 : 0;
    if (e === 115) return st.weather === 'Sand' ? -10 : 0;
    if (e === 164) return /Snow|Hail/.test(st.weather || '') ? -10 : 0;
    if (e === 153) return !bench(st, me.side).length ? -10 : 0;
    if (e === 142 && n === 'Belly Drum') return me.hp <= me.maxHp / 2 || me.boosts.atk >= 6 ? -10 : 0;
    // the engine's checks for status moves that would do nothing (ai_negatives.c, by effect)
    switch (n) {
      case 'Charge': return me.charged ? -10 : 0;
      case 'Transform': return me.orig || foe.orig || foe.sub ? -10 : 0;
      case 'Pain Split': return me.hp > (me.hp + foe.hp) / 2 ? -10 : 0;
      case 'Heal Bell': case 'Aromatherapy': return st[me.side].team.some(x => !x.fainted && x.status) ? 0 : -10;
      case 'Swallow': return !me.stockpile || me.hp >= me.maxHp ? -10 : 0;
      case 'Trick': case 'Switcheroo': return (!me.item && !foe.item) || me.item === foe.item || foe.ability === 'Sticky Hold' ? -10 : 0;
      case 'Bestow': return !me.item || foe.item ? -10 : 0;
      case 'Assist': return st[me.side].team.some(x => x !== me) ? 0 : -10;
      case 'Ingrain': return me.ingrain ? -10 : 0;
      case 'Aqua Ring': return me.aquaRing ? -10 : 0;
      case 'Recycle': return !me.lastItem || me.item ? -10 : 0;
      case 'Refresh': return /psn|tox|brn|par|frz/.test(me.status || '') ? 0 : -10;   // (frostbite counts: CFRU's FROSTBITE)
      case 'Psycho Shift': return me.status && !foe.status ? 0 : -10;
      case 'Psych Up': return Object.values(foe.boosts).some(v => v > 0) ? 0 : -10;
      case 'Worry Seed': return foe.ability === 'Insomnia' ? -10 : 0;
      case 'Gastro Acid': return !foe.ability ? -10 : 0;
      case 'Electric Terrain': case 'Grassy Terrain': case 'Misty Terrain': case 'Psychic Terrain': return st.terrain === n.split(' ')[0] ? -10 : 0;
      case 'Magic Room': return st.magicRoom ? -10 : 0;
      case 'Wonder Room': return st.wonderRoom ? -10 : 0;
      case 'Gravity': return st.gravity ? -10 : 0;
      case 'Soak': return foe.types.length === 1 && foe.types[0] === 'Water' ? -10 : 0;
      case 'Trick-or-Treat': return hasType(foe, 'Ghost') ? -10 : 0;
      case "Forest's Curse": return hasType(foe, 'Grass') ? -10 : 0;
      case 'Lucky Chant': return st[me.side].luckyChant ? -10 : 0;
      case 'Magnet Rise': return st.gravity || me.magnetRise || me.ingrain || me.grounded || !grounded(me) || itemName(me) === 'Iron Ball' ? -10 : 0;
      case 'Mist': return st[me.side].mist ? -10 : 0;
      case 'Sleep Talk': return me.status !== 'slp' && me.ability !== 'Comatose' ? -10 : 0;
      default: return 0;
    }
  }

  /** AIScript_Positives for one move, given the score so far. Returns the new score and why. */
  const PLEDGE = /^(Fire|Water|Grass) Pledge$/;
  function positives(c, id, v, out) {
    const { st, me, foe, cls } = c, mm = meta(id), n = mm.name, e = mm.eff;
    const add = (x, why) => { v += x; if (out && x) out.push(`${x > 0 ? '+' : ''}${x} ${why}`); };
    const ec = mm.ec || 0;
    const blockedBySub = foe.sub && !mm.sound && me.ability !== 'Infiltrator';
    let sb;   // the set-up cases' bonus
    let st0 = STATUS_EFFECT[e];
    if (!st0 && ec >= 75 && !blockedBySub) st0 = { 6: 'par', 4: 'brn', 2: 'psn', 209: 'tox', 5: 'frz' }[e];
    // (v96) asleep, a trainer's Pokemon with Sleep Talk or Snore uses it (Clamperl in a run, picked over Rest twice)
    if ((n === 'Sleep Talk' || n === 'Snore') && me.status === 'slp') add(10, 'acts while asleep');
    // (v161) double battles, as in Radical Red's own code (checked with tools/game_ai.py): what each style thinks of helping
    const helper = cls === 'dUtility' || cls === 'dSupport' || cls === 'dTotalSupport';
    const mate = c.doubles ? actives(st, me.side).find(m => m !== me) : null;
    const slowsHim = () => c.meSpe <= c.foeSpe || (mate && speed(st, mate) <= c.foeSpe);
    if (mate && PLEDGE.test(n)) {   // a second, different Pledge from its partner makes the combined move
      const other = x => PLEDGE.test(meta(x).name) && x !== id;
      if (c.partner && c.partner.m === mate && c.partner.id ? other(c.partner.id) : mate.moves.some(other)) add(20, 'its partner has another Pledge');
    }
    if (c.doubles && e === 1) {
      const f2 = actives(st, foe.side).find(m => m !== foe);
      const both = f2 && [8, 32].includes((E.mv(id) || {}).tg) && !badIdeaToStatus({ st, me, foe: f2 }, 'slp');
      if (!badIdeaToStatus(c, 'slp')) add(cls === 'dUtility' ? 17 : both && cls !== 'dAllOut' ? { dSetup: 18, dTRattack: 16, dTRsetup: 16, dPhaze: 17 }[cls] || 19 : statusBonus(c, 3), both ? 'puts both to sleep' : 'sleep');
    } else if (e === 1 || e === 187) {
      // IncreaseSleepViability
      let skip = badIdeaToStatus(c, 'slp');
      if (!skip && e === 187) {
        // just knock it out instead, unless the foe is expected to heal or to switch out
        const predHeal = c.predicted && (HEAL_EFFECTS.has(meta(c.predicted).eff) || meta(c.predicted).eff === 37);
        if (c.iCanKO && !predHeal && !c.predSwitch) skip = true;
        else if (foe.ability !== 'Truant' && alive(st, me.side).length === 1 && !me.moves.some(x => meta(x).eff === 111)) skip = c.hitsFirst(id) ? (c.foeCanKOMe || (c.foeCan2HKOMe && !me.moves.some(x => HEAL_EFFECTS.has(meta(x).eff)))) : c.foeCan2HKOMe;
      }
      if (!skip) {
        const a80 = c.acc(me, foe, id) >= 80;
        const table = { setup: 9, status: 8, baton: 9, cleric: 7, screens: 8, setupScreens: 8, phaze: 9, hazards: 8 };
        if (cls === 'stall') add(statusBonus(c, 3), 'sleep (staller)');
        else if (table[cls]) add(a80 ? table[cls] : statusBonus(c, 3), 'sleep');
      }
    } else if (st0 === 'par') {
      if (!badIdeaToStatus(c, 'par') && helper && !st.trickRoom && slowsHim()) add(11, 'paralysis (it or its partner is slower)');
      else if (!badIdeaToStatus(c, 'par')) {
        const goFirstAfter = c.foeSpe >= c.meSpe && c.foeSpe / 2 < c.meSpe;
        const flinch = me.moves.some(x => meta(x).eff === 31);
        add(statusBonus(c, goFirstAfter || flinch || foe.confused ? 2 : 1), 'paralysis');
      }
    } else if (st0 === 'brn') {
      if (!badIdeaToStatus(c, 'brn') && helper && realPhysical(st, foe)) add(11, 'burn (a physical attacker)');
      else if (!badIdeaToStatus(c, 'brn')) {
        const predPhysKO = c.predicted && meta(c.predicted).cat === 'P' && c.foeKOsMe;
        add(statusBonus(c, predPhysKO ? 3 : foe.moves.some(x => meta(x).cat === 'P') ? 2 : 1), 'burn');
      }
    } else if (st0 === 'psn' || st0 === 'tox') {
      if (!badIdeaToStatus(c, st0)) add(statusBonus(c, me.moves.some(x => ['Venoshock', 'Barb Barrage'].includes(meta(x).name)) || me.ability === 'Merciless' ? 2 : 1), 'poison');
    } else if (c.zSet && c.zSet.has(id) && n === 'Last Resort') {
      add(statBonus(c, id, 'all', 6, 3), 'Z-Last Resort (Extreme Evoboost)');
    } else if (e === 160 || n === 'Stockpile') {
      if (me.moves.some(x => meta(x).eff === 162 || meta(x).eff === 161)) add(statusBonus(c, 2), 'Stockpile (has Swallow or Spit Up)');
      else if (me.ability !== 'Contrary') {
        const foePhys = foe.moves.some(x => meta(x).cat === 'P');
        // the engine's defense branch checks the Attack stage here (AI_DEFENSE_PLUS); ported as written
        if (foePhys) add(statBonus(c, id, 'atk', 4, 2), 'Stockpile');
        else if (foe.moves.some(x => meta(x).cat === 'S')) add(statBonus(c, id, 'spd', 4, 1), 'Stockpile');
      }
    } else if ((sb = setupBonus(c, id)) !== null) {
      if (sb) add(sb, mm.cat === 'X' ? 'set up' : e === 139 ? 'attack that raises Attack' : e === 96 ? 'attack that raises Speed' : 'attack that raises a stat');
    } else if (mm.cat !== 'X' && (e === 139 || e === 110 || e === 96) && (mm.ec || 100) >= 75) {
      // Attacks that raise the user's stats on hit (Power-Up Punch, Torch Song, Flame Charge): with a 75%+ chance they score
      // like setup moves, AI_ATTACK_PLUS / AI_SPEED_PLUS: INCREASE_STAT_VIABILITY(stat, +2 stages, 2 or 3)
      if (me.ability !== 'Contrary') {
        if (e === 139 && n !== 'Fell Stinger' && goodToRaise(c, 'P')) add(statBonus(c, id, 'atk', 2, 2), 'attack that raises Attack');
        else if (e === 110 && goodToRaise(c, 'S')) add(statBonus(c, id, 'spa', 2, 2), 'attack that raises Sp. Atk');
        else if (e === 96) add(statBonus(c, id, 'spe', 2, 3), 'attack that raises Speed');
      }
    } else if (BOOST_EFFECTS.has(e) || H.SETUP[n]) {
      if (me.ability !== 'Contrary') {
        const p = boostPlan(c, id);
        if (p.good) add(statBonus(c, id, p.stat, p.limit, p.boost), 'set up');
      }
    } else if (e === 142 && n === 'Belly Drum') {
      if (me.moves.some(x => meta(x).cat === 'P')) add(statBonus(c, id, 'atk', 6, 2), 'Belly Drum');
    } else if (e === 179) {
      // Wish: +8 when a cleric's team needs it, else scored like a healing move (AI_RECOVER)
      if (wishWorthIt(c, WISH_ID)) add(8, 'Wish for the team');
      else if (shouldRecover(c, id, healAmount(c, id))) add(cls === 'stall' || cls === 'phaze' ? 8 : statusBonus(c, 3), 'Wish');
    } else if (e === 114) {
      if (trapped(st, foe)) add(statusBonus(c, 3), 'Perish Song on a trapped foe');
    } else if (e === 168 && n === 'Memento') {
      add(-5, 'Memento');
    } else if (HEAL_EFFECTS.has(e) || n === 'Strength Sap' || e === 37) {
      if (shouldRecover(c, id, healAmount(c, id))) add(c.doubles && n === 'Strength Sap' ? teamBonus(c, 5) : cls === 'stall' || cls === 'phaze' ? 8 : statusBonus(c, 3), 'heal');
    } else if (e === 3 && mm.cat !== 'X') {
      if (shouldRecover(c, id, Math.floor(c.dmg(me, foe, id) / 2))) add(c.doubles ? teamBonus(c, 5) : cls === 'stall' ? statusBonus(c, 2) : 3, 'draining heal');
    } else if (e === 112) {
      const worth = alive(st, foe.side).length !== 2;
      const hz = { 'Sticky Web': 7, 'Stealth Rock': 6, 'Toxic Spikes': 5 };
      if (cls === 'hazards') add(hz[n] || 4, 'hazards');
      else if (cls === 'setup' || cls === 'status' || (c.doubles && cls[0] === 'd')) { if (worth) add(statusBonus(c, 2), 'hazards'); }
      else if (cls === 'stall' || cls === 'cleric' || isScreener(cls)) add(statusBonus(c, worth ? 2 : 1), 'hazards');
      else if (cls === 'phaze') add(statusBonus(c, alive(st, foe.side).length === 2 ? 2 : 3), 'hazards');
      else if (cls === 'baton' && c.hitsFirst(id) && !c.foeCanKOMe) add(4, 'hazards');
    } else if (e === 35 || e === 65) {
      // ShouldSetUpScreens (v156): anyone on the foe's team with an attack of that kind will do; the other screen comes
      // first when only it helps against the foe that's out, or when the attack it expects is of the other kind
      const kind = e === 65 ? 'P' : 'S', hits = (m, k) => m.moves.some(x => meta(x).cat === k);
      const out2 = c.doubles ? actives(st, foe.side) : [foe], hitsNow = k => out2.some(m => hits(m, k));   // (v161) either of the two in doubles
      const mine = hitsNow(kind), alt = hitsNow(kind === 'P' ? 'S' : 'P');
      const otherScreen = !st[me.side].screens[kind === 'P' ? 'light' : 'reflect'] && usable(me, st).some(x => x !== id && meta(x).eff === (kind === 'P' ? 35 : 65) && meta(x).name !== 'Aurora Veil');
      const useful = n === 'Aurora Veil' || (alive(st, foe.side).some(m => hits(m, kind))
        && ((c.doubles && kind === 'S' && itemName(me) === 'Light Clay') || (!mine && !alt) || (!(mine && alt && otherScreen && (c.doubles ? (kind === 'P' ? c.predicted && meta(c.predicted).cat === 'S' : !c.predicted || meta(c.predicted).cat === 'P') : c.predicted && meta(c.predicted).cat !== kind)) && (mine || !otherScreen || !alt))));
      if (useful) add(cls === 'dSupport' || cls === 'dTotalSupport' ? 15 : isScreener(cls) ? (n === 'Aurora Veil' ? 8 : 15) : statusBonus(c, 2), 'screen');
    } else if (c.doubles && e === 127 && mm.cat !== 'X') {
      // (v161) with four Pokemon out, U-turn and the like are attacks like any other, but for bringing Intimidate back later
      // against a team with physical attacks (0x090D4132)
      const x = { dUtility: 16, dAllOut: 18 }[cls];
      if (x && me.ability === 'Intimidate' && bench(st, me.side).length && alive(st, foe.side).some(m => m.moves.some(y => meta(y).cat === 'P'))) add(x, 'bring Intimidate back later');
    } else if (c.doubles && e === 153) {
      if (st.trickRoom) add(9, 'bring in a slow attacker while Trick Room is up');   // (v173) whoever is out, and nothing otherwise
    } else if ((e === 127 && ['U-turn', 'Volt Switch', 'Flip Turn', 'Parting Shot'].includes(n)) || e === 153) {   // EFFECT_TELEPORT goes to the same PIVOT_CHECK in trainer battles
      const p = shouldPivot(c, id);
      if (p === 'now') add(9, 'pivot out (wants to switch)');
      else if (p === 'pivot') add(PIVOT_BONUS[cls] || 3, 'pivot');
      else if (p === 'dont') {
        if (c.myStrongest === id) c.myStrongest = c.strongest(me, foe, id);   // RecalcStrongestMoveIgnoringMove
        add(-9, 'bad time to pivot');
      } else if (wishPending(st, me) && wishWorthIt(c, WISH_ID)) add(7, 'pass on the wish');
    } else if (e === 111 && c.doubles) {
      const v = protectBonus(c);
      if (v && !['Quick Guard', 'Wide Guard', 'Crafty Shield', 'Mat Block', 'Endure'].includes(n)) add(v, 'Protect');
    } else if (e === 111) {
      const useful = (foeResidual(st, foe) > 0 && !takingResidual(st, me) && (c.foeCanKOMe || c.foeCan2HKOMe || trapped(st, foe) || foeFaintsResidual(st, foe))) || (me.ability === 'Speed Boost' && me.boosts.spe < 6 && c.meSpe <= c.foeSpe)
        || (me.firstTurn && ['Toxic Orb', 'Flame Orb'].includes(itemName(me)) && ['Poison Heal', 'Guts', 'Toxic Boost', 'Flare Boost', 'Magic Guard'].includes(me.ability));
      if (useful) add(statusBonus(c, 3), 'Protect');
    } else if (e === 158 && n === 'Fake Out') {
      if (!c.doubles && me.firstTurn && !(foe.ability === 'Inner Focus' || foe.ability === 'Shield Dust') && !blockedBySub) add(cls === 'kill' ? 4 : statusBonus(c, 3) || 4, 'Fake Out');
    } else if (e === 28) {
      if ((Object.values(foe.boosts).some(x => x >= 2)) && bench(st, foe.side).length) add(cls === 'phaze' ? 8 : statusBonus(c, 2), 'phaze');
    } else if (e === 25) {
      if (Object.values(foe.boosts).some(x => x >= 2)) add(cls === 'phaze' ? 15 : 8, 'Haze');
    } else if (e === 84) {
      if (!hasType(foe, 'Grass') && !foe.seeded) add(statusBonus(c, 3), 'Leech Seed');
    } else if (e === 98) {
      if (c.hitsFirst(id) && c.foeKOsMe) add(statusBonus(c, 3), 'Destiny Bond');   // (v83) it must go first to take the foe down with it
    } else if (e === 47) {
      if (!me.focus) add(statusBonus(c, me.ability === 'Super Luck' || me.ability === 'Sniper' || itemName(me) === 'Scope Lens' ? 2 : 1), 'Focus Energy');   // (v156)
    } else if (e === 124) {
      if (!c.doubles && (cls === 'cleric' || isScreener(cls))) add(statusBonus(c, 1), 'Safeguard');   // (v156)
    } else if (e === 175) {
      if (c.predicted && meta(c.predicted).cat === 'X') add(statusBonus(c, 2), 'Taunt');
    } else if (e === 90) {
      const lock = c.hitsFirst(id) ? foe.lastMove : c.predicted;
      if (lock && meta(lock).cat === 'X') add(statusBonus(c, 3), 'Encore a status move');
    } else if (e === 49 || e === 118 || e === 166) {
      if (!foe.confused && foe.ability !== 'Own Tempo') add(statusBonus(c, e === 49 ? 1 : 1), 'confusion');
    } else if (e === 228 && n === 'Trick Room') {
      if (c.doubles) { if (!st.trickRoom && sideSpeed(st, me.side) < sideSpeed(st, foe.side)) add(/^dTR/.test(cls) ? 19 : statusBonus(c, 3), 'Trick Room'); }   // (v173) above nearly any attack
      else if (!st.trickRoom && c.meSpe < c.foeSpe) add(statusBonus(c, 3), 'Trick Room');
    } else if (e === 239 && n === 'Lucky Chant') {
      add(statusBonus(c, 1), 'Lucky Chant');   // EFFECT_TEAM_EFFECTS in singles
    } else if (n === 'Charge' && usable(me, st).some(x => meta(x).cat !== 'X' && meta(x).type === 'Electric' && c.dmg(me, foe, x) > 0)) {
      add(statusBonus(c, 2), 'Charge (powers up its Electric attack)');   // EFFECT_CHARGE
    } else if (e === 239 && n === 'Tailwind') {
      if (c.doubles) {
        // (v161) 0x090C6BB2: supports always, a set-up attacker when the foe is faster than it, anyone else as a status move
        if (!st[me.side].tailwind) add(cls === 'dSupport' || cls === 'dTotalSupport' ? 18 : cls === 'dUtility' ? 11 : cls === 'dSetup' ? (c.meSpe < c.foeSpe ? 18 : 0) : statusBonus(c, 3), 'Tailwind');
      } else if (!st[me.side].tailwind && c.meSpe <= c.foeSpe && c.meSpe * 2 > c.foeSpe) add(statusBonus(c, 3), 'Tailwind');
    } else if ([136, 137, 115, 164].includes(e)) {
      add(statusBonus(c, 1), 'weather');
    } else if (H.EFFECT_DROP[e]) {
      if (dropWorthIt(c, Object.keys(H.EFFECT_DROP[e])[0], id)) add(statusBonus(c, e === 20 || e === 60 ? 2 : 1), 'lower a stat');
    } else if (e === 42 && mm.cat !== 'X' && n !== 'Salt Cure') {
      // (v117) Fire Spin, Whirlpool, Wrap and the like: +7 while it keeps a foe in that could switch (a Ghost, a foe with
      // Rapid Spin or one already bound gets out; the last one has nowhere to go). Found by running the game's AI
      if (!foe.bound && !hasType(foe, 'Ghost') && !foe.moves.some(x => meta(x).name === 'Rapid Spin') && bench(st, foe.side).length
        && !willFaintResidual(st, me) && !c.foeCanKOMe && (c.hitsFirst(id) || !c.foeCan2HKOMe)) add(7, 'trap it');   // (v156) ShouldTrap: only while it can stay in itself
    } else if (e === 7 && mm.cat !== 'X') {
      // EFFECT_EXPLOSION (v156): +4 when nothing else knocks out, but not when it can wait: faster and not knocked out
      // this turn, or slower and not in two, with a two-hit knockout of its own
      const otherKO = c.attacks(me).some(x => x !== id && meta(x).eff !== 148 && c.kos(me, foe, x, 1));
      const best = c.myStrongest, two = best && (c.kos(me, foe, best, 1) || c.kos(me, foe, best, 2));
      const canWait = two && (c.meSpe >= c.foeSpe ? !c.foeCanKOMe : !c.foeCanKOMe && !c.foeCan2HKOMe);
      if (c.predicted && meta(c.predicted).eff !== 111 && !otherKO && !canWait) add(4, 'nothing else knocks out');
    } else if (e === 31 && mm.cat !== 'X') {
      // EFFECT_FLINCH_HIT (Radical Red): only if it can flinch (no Inner Focus, Shield Dust or Covert Cloak, it moves
      // first, no Substitute) and it's worth flinching (not asleep without Sleep Talk or Snore). With Serene Grace, or
      // against a foe that is paralysed, infatuated or confused: +3 (by fighting style) when the flinch chance is 60%+ or
      // it can't 2HKO; otherwise only Double Iron Bash gets the +3
      const canFlinch = !['Inner Focus', 'Shield Dust'].includes(foe.ability) && itemName(foe) !== 'Covert Cloak' && c.hitsFirst(id) && !blockedBySub;
      const useful = !(foe.status === 'slp' && !foe.moves.some(x => ['Sleep Talk', 'Snore'].includes(meta(x).name)));
      if (canFlinch && useful) {
        if (me.ability === 'Serene Grace' || foe.status === 'par' || foe.infatuated || foe.confused) {
          const chance = Math.min(100, (ec || 0) * (me.ability === 'Serene Grace' ? 2 : 1));
          if (chance >= 60 || !c.iCan2HKO) add(statusBonus(c, 3), 'flinch');
        } else if (n === 'Double Iron Bash') add(statusBonus(c, 3), 'flinch');
      }
    } else if (e === 188) {
      // EFFECT_KNOCK_OFF: an item it can take away (not Iron Ball, Lagging Tail or Sticky Barb, which the foe is glad to
      // lose) and no Poltergeist (which needs the item there): Corrosive Gas +2 (by fighting style); Knock Off +3 unless
      // another move already knocks out
      const it = itemName(foe);
      if (H.canLoseItem && H.canLoseItem(foe) && !['Iron Ball', 'Lagging Tail', 'Sticky Barb'].includes(it) && !me.moves.some(x => meta(x).eff === 185)) {
        if (n === 'Corrosive Gas') add(statusBonus(c, 2), 'Corrosive Gas');
        else if (!koWithout(c, id)) add(3, 'knocks off its item');
      }
    } else if (n === 'Shed Tail') {
      // (v84) from a run: Orthworm used Shed Tail at 83% and 58% HP against Ferrothorn and Alakazam rather than attack.
      // Scored like Substitute by fighting style (it makes one for the Pokémon coming in), while it's above half HP
      if (!me.sub && me.hp > me.maxHp / 2 && bench(st, me.side).length) {
        const x = cls === 'setup' ? 8 : cls === 'baton' ? 6 : cls === 'status' || cls === 'stall' ? statusBonus(c, 2) : statusBonus(c, 1);
        if (x) add(x, 'Shed Tail (a Substitute for the Pokémon coming in)');
      }
    } else if (e === 79) {
      // IncreaseSubstituteViability, by fighting style, when ShouldUseSubstitute agrees (never behind one already)
      if (!me.sub) {
        const low = ['cleric', 'screens', 'setupScreens', 'phaze', 'hazards', 'dSetup', 'dTRattack', 'dTRsetup', 'dUtility', 'dPhaze', 'dSupport', 'dTotalSupport'];
        const x = cls === 'setup' ? 8 : cls === 'baton' ? 4 : cls === 'status' || cls === 'stall' ? statusBonus(c, 2) : low.includes(cls) ? statusBonus(c, 1) : 0;
        if (x && subWorthIt(c, id)) add(x, 'Substitute');
      }
    } else if (e === 128) {
      // EFFECT_PURSUIT: a sweeper gets +3 against a foe it expects to switch out, or to pivot out first (U-turn, Volt
      // Switch, Flip Turn, Parting Shot; not Baton Pass)
      if (cls === 'kill' || cls === 'setup' || cls === 'status') {
        const pivot = c.predicted && meta(c.predicted).eff === 127 && meta(c.predicted).name !== 'Baton Pass';
        if (c.predSwitch) add(3, 'Pursuit: the foe is expected to switch');
        else if (pivot && !c.hitsFirst(id)) add(3, 'Pursuit: the foe is expected to pivot out');
      }
    }
    if (mm.cat !== 'X') {
      if (c.doubles) { const dk = doublesKilling(c); if (dk.id === id && dk.score > 0) add((DMAP[cls] || DMAP.dAllOut)[dk.score], `best attack here (${dk.score} knockout points)`); }
      else damageBonus(c, id, v, add);
    }
    if (c.doubles) {
      const ally = actives(st, me.side).find(m => m !== me);
      if (e === 172 && ally) add(cls === 'dUtility' ? 16 : statusBonus(c, 3), 'draw attacks away from its partner');
      else if (n === 'Wide Guard' && actives(st, foe.side).some(f => f.moves.some(x => [8, 32].includes((E.mv(x) || {}).tg) && meta(x).cat !== 'X'))) add(statusBonus(c, 3), 'Wide Guard');
      else if (e === 158 && n === 'Fake Out' && me.firstTurn && foe.ability !== 'Inner Focus') {
        // (v161) 0x090C67A4: one less when its other foe is the one that can knock out more of theirs
        const threat = f => actives(st, me.side).filter(m => c.canKO(f, m)).length, f2 = actives(st, foe.side).find(f => f !== foe);
        const other = ally && f2 && E.typeEff(mm.type, f2.types) !== 0 && threat(foe) < threat(f2);
        add(({ dUtility: 19, dSupport: 17, dTotalSupport: 17, dPhaze: 17, dTRsetup: 17, dTRattack: 17 }[cls] || 15) - (other ? 1 : 0), 'Fake Out');
      }
    }
    return v;
  }

  /** DamageMoveViabilityIncrease (singles). */
  function damageBonus(c, id, v0, add) {
    const { st, me, foe, cls, predicted } = c;
    const mm = meta(id);
    if (!c.doubles && mm.eff === 237 && c.meSpe > c.foeSpe) return;   // (v156) Sucker Punch earns nothing while it's faster anyway
    const pri = priorityOf(st, me, id);
    const predSucker = predicted && meta(predicted).eff === 237;
    const okVsSucker = !predSucker || isDamager(cls) || (pri > 0 && c.meSpe > c.foeSpe);
    const hasProtect = me.moves.some(x => meta(x).eff === 111);
    // no point going for the knockout when the foe is expected to switch out (IsPredictedToSwitch), either way; and a move
    // under 70% accuracy (AccuracyCalc, sure hits aside) waits while the AI has a way to make it hit (Hone Claws, Coil,
    // Lock-On, Mind Reader, Sweet Scent, Defog), unless the foe would knock it out anyway
    const helpsHit = () => usable(me, st).some(x => ([15, 55, 24, 64, 94].includes(meta(x).eff) && meta(x).name !== 'Laser Focus') || ['Hone Claws', 'Coil', 'Defog'].includes(meta(x).name));
    const koFirst = !c.predSwitch && koBestAccuracy(c, id, true) && (c.rawAcc(me, foe, id) >= 70 || !helpsHit() || c.foeCanKOMe);
    if (koFirst) {
      if (okVsSucker && (!foe.destinyBond || c.foeCanKOMe)) { add(9, 'knocks out first'); if (RAISE_HIT.has(mm.name)) add(1, 'raises its Speed as it knocks out'); }
      return;
    }
    const foeSelfFaint = foeFaintsResidual(st, foe);
    const predHeal = predicted && (HEAL_EFFECTS.has(meta(predicted).eff) || meta(predicted).eff === 37);
    if (!c.predSwitch && !hasProtect && !c.hitsFirst(id) && koBestAccuracy(c, id, false) && (!foeSelfFaint || predHeal || MOXIE.has(me.ability))) {
      const last = alive(st, foe.side).length === 1;
      const slow = { kill: 8, setup: last ? 8 : 6, status: 8, stall: last ? 9 : 8, phaze: last ? 9 : 8,
        baton: last ? 9 : (!c.foeCan2HKOMe ? 3 : 8), cleric: last ? 9 : (!c.foeCan2HKOMe ? 6 : 7),
        screens: last ? 9 : (!c.foeCan2HKOMe ? 6 : 9), setupScreens: last ? 9 : (!c.foeCan2HKOMe ? 6 : 9), hazards: last ? 9 : (!c.foeCan2HKOMe ? 3 : 6) };
      add(slow[cls] || 8, 'knocks out (moves second)');
      if (RAISE_HIT.has(mm.name)) add(1, 'raises its Speed as it knocks out');
      return;
    }
    // desperate: the player is about to knock it out, so use the strongest move that goes first
    const desperateAllowed = !me.aiDesperate || coin(c.rng, foe.lastMove && meta(foe.lastMove).cat === 'X' ? 0.25 : 0.75);
    const normallySlower = pri > 0 && c.meSpe < c.foeSpe;
    const hazardsLeft = me.moves.some(x => negatives(c, x) === 0 && meta(x).eff === 112);
    const fakeOutUseful = me.firstTurn && me.moves.some(x => meta(x).name === 'Fake Out') && foe.ability !== 'Inner Focus';   // Fake Out itself, if it would flinch
    if (desperateAllowed && !hasProtect && c.foeKOsMe && strongestFirst(c, id)
        && (cls !== 'hazards' || coin(c.rng, 0.5) || !hazardsLeft) && (cls !== 'phaze' || normallySlower) && (cls !== 'stall' || normallySlower)
        && !c.goodToPivot && !fakeOutUseful) {
      if (okVsSucker) { add(9, 'last chance: strongest move that goes first'); c.desperate = c.desperate || new Set(); c.desperate.add(id); return; }
      if (id !== c.myStrongest) return;
    } else if (id !== c.myStrongest) return;
    // IsStrongestMove
    const first = c.hitsFirst(id);
    if (first || !foeFaintsResidual(st, foe) || predHeal || MOXIE.has(me.ability)) {
      if (!foe.destinyBond || c.foeCanKOMe || !first) {
        const untouched = v0 === 100;
        if (untouched && c.kos(me, foe, id, 1) && !predHeal && !(predicted && meta(predicted).drain)) {
          const bonus = { cleric: 5, screens: 6, setupScreens: 6, baton: 6, phaze: 8, stall: 8, hazards: 4 };
          add(bonus[cls] || 2, 'strongest move, knocks out');
        } else add(2, 'strongest move');
      }
    }
    void mm;
  }
  /** Doubles: does this attack bring something a weak hit is still worth using for? A side effect with at least a 50%
   *  chance that this target would mind, or a flinch from a move that goes first. */
  function worthItsEffect(c, me, f, id) {
    const m = meta(id), e = m.eff;
    const first = () => c.firstVs(me, f, id, c.mates && c.mates.has(f.key) ? c.mates.get(f.key).predicted : f === c.foe ? c.predicted : null);
    if (e === 31) return first();
    if ((m.ec || 0) * (me.ability === 'Serene Grace' ? 2 : 1) < 50) return false;
    const minds = s => !badIdeaToStatus({ st: c.st, me, foe: f }, s);
    const guarded = ['Clear Body', 'White Smoke', 'Full Metal Body', 'Contrary', 'Defiant', 'Competitive', 'Mirror Armor'];
    // lowering a stat: not once it's at -2, nor on a target it knocks out anyway before the drop could matter
    const lowers = (stat, only, useful) => (first() || !c.canKO(me, f)) && ((f.boosts || {})[stat] || 0) > -2 && !guarded.includes(f.ability) && f.ability !== only && useful;
    switch (e) {
      case 2: case 209: return minds('psn');
      case 4: return minds('brn');
      case 5: return canStatus(c.st, f, 'frz', '', me);
      case 6: return minds('par');
      case 68: return lowers('atk', 'Hyper Cutter', physical(c.st, f));
      case 69: return lowers('def', 'Big Pecks', physical(c.st, me));
      case 70: return (first() || !c.canKO(me, f)) && speed(c.st, me) <= speed(c.st, f) && speed(c.st, Object.assign({}, f, { boosts: Object.assign({}, f.boosts, { spe: Math.max(-6, ((f.boosts || {}).spe || 0) - 1) }) })) >= speed(c.st, me) && !guarded.includes(f.ability) && ((f.boosts || {}).spe || 0) > -6;
      case 71: return lowers('spa', null, special(c.st, f));
      case 72: return lowers('spd', null, special(c.st, me));
      case 76: return !(f.confused > 0) && f.ability !== 'Own Tempo';
      case 96: case 110: case 139: return true;
      default: return false;
    }
  }
  /** Doubles: the attack with the most knockout points against this target and whoever else it hits. Per foe hit: 4, and 2
   *  more for a knockout or 1 more for its strongest move there; any other hit loses 3 when it takes less than a quarter
   *  of that foe's HP, or 2 when less than a third, unless its side effect is worth it. Hitting its own partner costs 3.
   *  (Decoded from the game's code, 0x090E03C4, and checked with tools/game_ai.py.) */
  function doublesKilling(c) {
    if (c.dk) return c.dk;
    const { st, me, foe } = c;
    const foes = [foe].concat(actives(st, other(me.side)).filter(f => f !== foe));
    const ally = actives(st, me.side).find(m => m !== me);
    // the points are worked out before anyone has chosen; only when its partner chose first, isn't slower than it and knocks
    // out a foe are they worked out again without the foes the partner takes care of (0x090E0D08)
    const gone = new Set(), p = c.partner;
    if (p && foes.length > 1 && meta(p.id).cat !== 'X' && speed(st, p.m) >= speed(st, me)) {
      const ptg = (E.mv(p.id) || {}).tg || 0;
      for (const f of foes) if ((ptg === 8 || ptg === 32 || f.key === p.foe) && c.kos(p.m, f, p.id, 1)) gone.add(f.key);
      if (gone.size > 1 && priorityOf(st, p.m, p.id) <= 0 && foes.some(f => speed(st, f) > speed(st, p.m))) gone.delete(foe.key);
    }
    const wideGuard = foes.some(f => f.moves.some(x => meta(x).name === 'Wide Guard') && f.status !== 'slp') && coin(c.rng, 0.75);
    let best = null, bestScore = 0, bestTg = -1; const table = [];
    for (const id of c.attacks(me)) {
      const tg = (E.mv(id) || {}).tg || 0;
      const spread = tg === 8 || tg === 32;
      if (wideGuard && spread) continue;
      let score = 0; const each = [];
      foes.forEach((f, j) => {
        if (j > 0 && !spread) return;
        if (gone.has(f.key)) return;
        const d = c.dmg(me, f, id) ;
        if (d <= 0) return;
        const was = score; score += 4;
        const ko = d >= f.hp && !(f.hp === f.maxHp && ((f.ability === 'Sturdy' && !E.breaksMold(me.ability, id)) || itemName(f) === 'Focus Sash') && !meta(id).multihit);
        if (ko) score += f.destinyBond ? 0 : 2;
        else if (c.strongest(me, f) === id) score += 1;
        else if (foes.length > 1 && !worthItsEffect(c, me, f, id)) score -= d < Math.floor(f.maxHp / 4) ? 3 : d < Math.floor(f.maxHp / 3) ? 2 : 0;
        each[j] = score - was;
      });
      const hurts = tg === 32 && ally && c.dmg(me, ally, id) > 0;
      if (hurts) score -= 3;
      table.push([id, ...each]);
      if (score > bestScore || (score === bestScore && tg === 8 && bestTg === 32)) { best = id; bestScore = score; bestTg = tg; }
    }
    c.dk = { id: best, score: Math.min(12, bestScore), table };
    return c.dk;
  }
  // MoveKnocksOutPossiblyGoesFirstWithBestAccuracy
  function koBestAccuracy(c, id, checkFirst) {
    const { st, me, foe } = c;
    // MoveKnocksOutPossiblyGoesFirstWithBestAccuracy, in move-slot order: the most accurate moves win (CalcAIAccuracy:
    // a move that never misses is above 100, but No Guard or Thunder in rain don't count), and among equally accurate
    // ones (or all 100 and up) a later move with more priority, or a Pursuit that works, replaces the ones before it,
    // while one with the same or less priority joins them. So with Drain Punch first and Mach Punch last, only Mach Punch
    // counts. (Checked in the game: Lt. Surge's Pawmot; No Guard, Aura Sphere and Thunder in rain get no say of their
    // own, unlike the public engine's "sure hit" set.)
    let good = new Set(), bestAcc = 0, bestPri = 0, bestPursuit = false, goodNoTouch = false, nonMulti = false;
    for (const x of c.attacks(me)) {
      if (!c.kos(me, foe, x, 1) || (checkFirst && (!c.hitsFirst(x) || meta(x).eff === 148))) continue;
      const pursuit = pursuitWorks(st, me, foe, x);
      const a = c.rawAcc(me, foe, x, true), p = priorityOf(st, me, x);
      const replace = () => { bestAcc = a; bestPri = p; good = new Set([x]); goodNoTouch = !touches(me, x); nonMulti = meta(x).eff !== 29; bestPursuit = pursuit; };
      if (!good.size || (a > bestAcc && bestAcc < 100)) replace();
      else if (a === bestAcc || a >= 100) {
        if (pursuit || p > bestPri) { if (pursuit || !bestPursuit) replace(); }
        else { good.add(x); goodNoTouch = goodNoTouch || !touches(me, x); nonMulti = nonMulti || meta(x).eff !== 29; bestPursuit = false; }
      }
    }
    if (!good.has(id)) return false;
    // when touching the foe is a bad idea, a contact move gives way to a best move that doesn't touch, and a multi-hit one
    // to one that hits once
    if (badIdeaToTouch(st, me, foe) && touches(me, id)) {
      if (goodNoTouch) return false;
      if (meta(id).eff === 29 && nonMulti) return false;
    }
    return true;
  }
  /** StrongestMoveGoesFirst (CalcStrongestMoveGoesFirst): of the moves that go first (not a charging turn, not Future
   *  Sight), the one that does the most damage, capped at the target's HP; ties go to priority, then Pursuit, then
   *  accuracy, then contact, recoil and stat drops as in the strongest-move pass, then the move a player would pick, or
   *  a coin flip (either one counts here). */
  function strongestFirst(c, id) {
    const { st, me, foe } = c;
    if (!c.firstBest) {
      const badTouch = badIdeaToTouch(st, me, foe), recoilHurts = me.ability !== 'Magic Guard';
      const lockable = /^Choice /.test(itemName(me) || '') || me.ability === 'Gorilla Tactics' || me.ability === 'Sage Power';
      const human = alive(st, foe.side).length <= 1 || trapped(st, foe);
      let best = null, bd = 0, either = new Set();
      const take = x => { best = x; either = new Set([x]); };
      for (const x of c.attacks(me)) {
        if (chargesFirst(st, me, x) || !c.hitsFirst(x) || meta(x).eff === 148) continue;
        const d = Math.min(c.dmg(me, foe, x), foe.hp);
        if (d > bd) { take(x); bd = d; continue; }
        if (d !== bd || !best) continue;
        const tp = priorityOf(st, me, x), bp = priorityOf(st, me, best);
        if (tp !== bp) { if (tp > bp) take(x); continue; }
        if (pursuitWorks(st, me, foe, x)) { take(x); continue; }
        if (pursuitWorks(st, me, foe, best)) continue;
        const ba = c.aiAcc(me, foe, best), ca = c.aiAcc(me, foe, x);
        if (ca < ba) continue;
        if (ca > ba && ba < 100) { take(x); continue; }
        if (!lockable) {
          const r = settleTie(me, best, x, badTouch, recoilHurts);
          if (r === 'new') take(x);
          else if (!r) { if (human) take(humanPick(st, me, foe, x, best)); else either.add(x); }
        } else if (meta(x).power > meta(best).power) take(x);
      }
      c.firstBest = either;
    }
    return c.firstBest.has(id);
  }

  function scoreMoves(c, explain) {
    const { me, st } = c;
    const list = usable(me, st);
    const basic = basicAI(me);
    return list.map(id => {
      const why = explain ? [] : null;
      // (v161) in doubles the game takes every one of these cuts off twice, down to nothing (checked in the game's AI)
      let v = 100 + Math.max(-100, (st.size > 1 ? 2 * (pairNegatives(c, id) || negatives(c, id)) : negatives(c, id)));
      if (why && v !== 100) why.push(`${v - 100} ${v <= 80 ? 'absorbed or immune' : 'would fail or backfire'}`);
      v = basic ? tryToKill(c, id, v, why) : positives(c, id, v, why);
      // (v86) Salt Cure on a foe that isn't salt cured yet: Radical Red's AI goes for it over a stronger hit (Giovanni's
      // Garganacl used it on each new Pokémon in a run, twice on a Water type, while the Coach kept saying Body Press)
      if (!basic && meta(id).name === 'Salt Cure' && c.foe && !c.foe.saltCure && !c.foe.fainted) {
        const b = hasType(c.foe, 'Water') || hasType(c.foe, 'Steel') ? 9 : statusBonus(c, 3);
        if (b) { v += b; if (why) why.push(`+${b} salt cures it`); }
      }
      // (v86) what this Pokémon has been doing in this battle when the model guessed wrong: misses toward the move it
      // really used add to it (v140: 1 for one, 6 for two, 8 at most), so a habit the model can't see wins the close calls (sim.js habitFrom)
      const hb = me.habit && me.habit[id];
      if (hb) { v += hb; if (why) why.push(`+${hb} what it keeps doing this battle`); }
      return { id, score: v, why };
    });
  }
  // Every trainer runs AI flags 7 (AIScript_Negatives, the semi-smart script and AIScript_Positives): Radical Red's
  // GetAIFlags (0x090C77B0) returns 7 for any battle with BATTLE_TYPE_TRAINER before it would read the trainer table's
  // aiFlags, so the table's 1s (Reli, Bugsy's second team, Ethan, the trial trainers...) never apply. Checked by running
  // the game's own AI in an emulator (tools/game_ai.py).
  /** (v116) AI flags 1, the basic AI: a scripted wild battle (BATTLE_TYPE_WILD_SCRIPTED, the tower Marowak's) gets 1
   *  from GetAIFlags, and its script turns the AI on for the wild Pokémon (flag 0x90C). Its spec says ai: 1. */
  const basicAI = m => !!(m && m.spec && m.spec.ai === 1);
  const BONE_MOVES = new Set(['Bone Club', 'Bonemerang', 'Bone Rush', 'Shadow Bone']);
  /** AI flags 1 (AIScript_Negatives, AI_TRY_TO_KILL_RATE 50): on about half of the turns a damaging move that knocks the
   *  foe out going first, with the best accuracy, gets +7, else its strongest move +2; on the others every move that
   *  isn't bad scores the same and it picks one at random. The expected dice take the knockout turn. Checked in the game
   *  (tools/game_ai.py with the scripted battle's type): the tower Marowak against Skarmory, Aggron with an Air
   *  Balloon, Bronzong, Snorlax and Gyarados at full and 40% HP gets these scores on three seeds in six and 100 for
   *  every move on the rest. A lone wild Pokémon never switches, so the switch checks stay the smart AI's. */
  function tryToKill(c, id, v, why) {
    if (c.killTurn === undefined) c.killTurn = c.rng.expected ? true : c.rng() < 0.5;
    if (!c.killTurn || meta(id).cat === 'X' || !(meta(id).power > 0)) return v;
    if (koBestAccuracy(c, id, true)) { if (why) why.push('+7 knocks out first (about half the turns)'); return v + 7; }
    if (id === c.myStrongest) { if (why) why.push('+2 strongest move (about half the turns)'); return v + 2; }
    return v;
  }

  // ---------------- switching ----------------
  /** CalcMostSuitableMonToSwitchInto: score every Pokemon that could come in against the current foe. */
  function switchScores(st, side, c, foeIn) {
    const foe = foeIn || (c && c.foe) || actives(st, other(side))[0] || act(st, other(side));
    const out = [];
    if (!foe || foe.fainted) return out;
    const ctx = c || context(st, side, H.expectedDice(), null, null, { noPredict: true });   // damage numbers only
    st[side].team.forEach((m, i) => {
      if (m.fainted || st[side].slots.includes(i)) return;
      // Radical Red passes over a Pokemon that's asleep unless it wakes on its next move (the game's sleep counter is
      // exactly 1, the simulator's turns left 0): GetMostSuitableMonToSwitchInto's loop, 0x090D72D2
      if (m.status === 'slp' && (m.sleep || 0) > 0) return;
      const entry = hazardDamage(st, side, m);
      if (entry >= m.hp) return;   // would faint on entry
      let score = 0, flags = 0;
      const mSpe = speed(st, m), fSpe = speed(st, foe);
      if (st.trickRoom ? mSpe <= fSpe : mSpe >= fSpe) { score += SW.OUTSPEEDS; flags |= F.OUTSPEEDS; }
      const myAtk = m.moves.filter(id => meta(id).cat !== 'X');
      const koMoves = myAtk.filter(id => ctx.dmg(m, foe, id, 96) >= foe.hp && !(foe.hp === foe.maxHp && ((foe.ability === 'Sturdy' && !E.breaksMold(m.ability, id)) || itemName(foe) === 'Focus Sash') && !meta(id).multihit));
      if (koMoves.length) {
        score += SW.KO; flags |= F.KO;
        if (MOXIE.has(m.ability) || TRAPPERS.has(m.ability)) { score += SW.REVENGE; flags |= F.REVENGE; }
        else if (koMoves.some(id => priorityOf(st, m, id) > 0)) {
          score += SW.REVENGE; flags |= F.REVENGE;
          if (!(flags & F.OUTSPEEDS)) { score += SW.OUTSPEEDS; flags |= F.OUTSPEEDS; }
        } else if (koMoves.some(id => ['Fell Stinger', 'Pursuit'].includes(meta(id).name))) { score += SW.REVENGE; flags |= F.REVENGE; }
      } else {
        if (!myAtk.length && !m.moves.length) { out.push({ i, m, score: -1, flags }); return; }
        const hz = st[side].hazards;
        if (m.moves.some(id => meta(id).eff === 129 || meta(id).name === 'Defog') && (hz.sr || hz.spikes || hz.tspikes || hz.web) && alive(st, side).length >= 2) { score += SW.HAZARDS; flags |= F.HAZARDS; }
        if (myAtk.some(id => ctx.dmg(m, foe, id, 96) >= foe.hp / 2)) { score += SW.TWO_HKO; flags |= F.TWO_HKO; }
      }
      // defensive check against each of the foe's attacks (priority moves first)
      const hpIn = Math.max(0, m.hp - entry);
      const foeAtk = usable(foe, st).filter(id => meta(id).cat !== 'X').sort((a, b) => priorityOf(st, foe, b) - priorityOf(st, foe, a));
      let faints = false, weak = false, normal = 0;
      for (const id of foeAtk) {
        let first = ctx.dmg(foe, m, id, 96), others = first;
        if (m.disguise) first = 0;
        else if (first >= hpIn) {
          faints = true;
          if (flags & F.OUTSPEEDS && priorityOf(st, foe, id) > 0 && !(st.terrain === 'Psychic' && grounded(m))) flags &= ~F.OUTSPEEDS;
          break;
        }
        if (m.hp === m.maxHp && (m.ability === 'Multiscale' || m.ability === 'Shadow Shield')) others *= 2;
        if (hpIn <= first + others) weak = true;
        else if (hpIn <= first + others * 2) normal++;
      }
      if (faints) {
        if (!(flags & F.OUTSPEEDS)) { flags |= F.FAINTS; score = Math.max(0, score - SW.FAINTS); }
        else if (!(flags & F.KO)) score = Math.max(0, score - SW.FAINTS_OUTSPEEDS);
        else score = Math.max(0, score - SW.WEAK);
      } else if (weak) score = Math.max(0, score - SW.WEAK);
      else if (!normal) { score += SW.RESIST_ALL; flags |= F.RESIST_ALL; }
      else {
        const fs = E.rawStats(foe.spec), ms = E.rawStats(m.spec);
        const stage = s => (s >= 0 ? (2 + s) / 2 : 2 / (2 - s));
        const atk = fs.atk * stage(foe.boosts.atk), spa = fs.spa * stage(foe.boosts.spa);
        const phys = foeAtk.some(id => meta(id).cat === 'P'), spec = foeAtk.some(id => meta(id).cat === 'S');
        const cantWall = (phys && ms.def <= atk) || (spec && ms.spd <= spa);
        if (!cantWall) { score += SW.WALLS; flags |= F.WALLS; }
      }
      out.push({ i, m, score, flags });
    });
    return out.sort((a, b) => b.score - a.score || a.i - b.i);
  }
  /** The engine's pick among switch-ins (CalcMostSuitableMonToSwitchInto), in party order: a higher score wins; on a tie,
   *  one that won't be knocked out wins over one that would, and if neither would, it's a coin flip. */
  function pickSwitch(list, rng) {
    let best = null;
    for (const r of list.slice().sort((a, b) => a.i - b.i)) {
      if (!best || r.score > best.score) best = r;
      else if (r.score === best.score) {
        const bf = best.flags & F.FAINTS, rf = r.flags & F.FAINTS;
        if (bf && !rf) best = r;
        else if (!bf && !rf && rng && !rng.expected && coin(rng, 0.5)) best = r;
      }
    }
    return best;
  }
  /** Switch-ins the AI could pick (several when it would flip a coin between equal scores). */
  function switchChoices(st, side) {
    const list = switchScores(st, side);
    const best = pickSwitch(list, H.expectedDice());
    if (!best) return [];
    const tied = list.filter(r => r.score === best.score && !(r.flags & F.FAINTS) && !(best.flags & F.FAINTS));
    return tied.length > 1 ? tied.sort((a, b) => a.i - b.i).map(r => r.i) : [best.i];
  }
  function bestSwitch(st, side, c, rng) { return pickSwitch(switchScores(st, side, c), rng) || null; }
  function wontDoTooMuch(c, cand) {
    // PredictedMoveWontDoTooMuchToMon
    const { st, foe } = c;
    if (cand.flags & F.FAINTS) return false;
    const p = c.predicted;
    if (!p || meta(p).cat === 'X' || meta(p).name === 'Pursuit') return true;
    if (cand.flags & F.RESIST_ALL) return true;
    if (meta(p).eff === 237) return true;
    const m = cand.m;
    const d = (m.disguise ? Math.floor(m.maxHp / 8) : c.dmg(foe, m, p, 96)) + hazardDamage(st, m.side, m);
    if (d >= m.hp) return false;
    if (d * 2 < m.hp) return true;
    return d * 2 >= m.maxHp && m.moves.some(id => HEAL_EFFECTS.has(meta(id).eff)) && speed(st, m) > speed(st, foe);
  }
  const PIVOT_NAMES = new Set(['U-turn', 'Volt Switch', 'Flip Turn', 'Parting Shot']);
  /** How much the target heals each turn on its own (GetAmountToRecoverBy with no move): items and abilities. */
  function recoveryPerTurn(st, m) {
    const it = itemName(m), w = st.weather || '', a = m.ability;
    let r = 0;
    if (it === 'Leftovers' || (it === 'Black Sludge' && hasType(m, 'Poison'))) r += Math.floor(m.maxHp / 16);
    if ((a === 'Rain Dish' && /Rain/.test(w)) || (a === 'Ice Body' && /Snow|Hail/.test(w))) r += Math.floor(m.maxHp / 16);
    if (a === 'Dry Skin' && /Rain/.test(w)) r += Math.floor(m.maxHp / 8);
    if (a === 'Poison Heal' && (m.status === 'psn' || m.status === 'tox')) r += Math.floor(m.maxHp / 8);
    return r;
  }
  /** CalcOnlyBadMovesLeftInMoveset (singles). No status move that still works (or Knock Off on an item), no Protect, and
   *  its strongest attack does under a third of the target's HP (counting the target's healing), while the best switch-in
   *  has an edge the current Pokemon doesn't (a knockout, a 2HKO, resisting everything, walling the foe, or speed). */
  function onlyBadMovesLeft(c, ranked) {
    const { st, me, foe } = c;
    let damaging = 0;
    for (const id of usable(me, st)) {
      if (negatives(c, id) < 0) continue;                           // AIScript_Negatives would cut it below 100
      const mm = meta(id);
      if (mm.cat === 'X') return false;                              // has a status move that still works
      if (mm.name === 'Knock Off' && foe.item) return false;
      damaging++;
    }
    if (me.moves.some(id => meta(id).eff === 111)) return false;     // singles: a Pokemon with Protect stalls instead
    if (!damaging) return true;                                      // no usable move at all
    if (me.sub && !foe.moves.some(id => meta(id).cat !== 'X' && meta(id).sound)) return false;   // hiding behind a Substitute
    if (me.moves.some(id => PIVOT_NAMES.has(meta(id).name) && (negatives(c, id) === 0 || meta(id).name === 'Parting Shot'))) return false;   // pivots switch on their own
    const s = c.myStrongest, dmg = s ? c.dmg(me, foe, s) : 0;
    if (dmg >= foe.hp) return false;                                 // can knock it out
    const rec = recoveryPerTurn(st, foe);
    if (rec || foe.moves.some(id => HEAL_EFFECTS.has(meta(id).eff))) { if (dmg * 3 >= foe.hp + rec * 2) return false; }
    else if (dmg * 3 >= foe.hp) return false;                        // can 3HKO: keep attacking
    const best = c.bestSw || (c.bestSw = pickSwitch(ranked, c.rng));
    const flags = best ? best.flags : 0;
    if (!flags) return false;                                        // the switch-in has no edge either
    if (flags & (F.KO | F.TWO_HKO)) return true;
    if (flags & F.RESIST_ALL) return !foe.moves.every(id => meta(id).cat === 'X' || c.dmg(foe, me, id) < me.hp / 3);   // unless it resists everything too
    if (flags & F.WALLS) {                                           // unless it walls the foe too (WallsFoe)
      const fs = E.rawStats(foe.spec), ms = E.rawStats(me.spec);
      const stage = x => (x >= 0 ? (2 + x) / 2 : 2 / (2 - x));
      const cantWall = (foe.moves.some(id => meta(id).cat === 'P') && ms.def * stage(me.boosts.def) <= fs.atk * stage(foe.boosts.atk))
        || (foe.moves.some(id => meta(id).cat === 'S') && ms.spd * stage(me.boosts.spd) <= fs.spa * stage(foe.boosts.spa));
      return cantWall;
    }
    return true;
  }
  /** PredictedMoveWontKOMon: the move the AI expects (no move, a status move, Sucker Punch: nothing) plus entry hazards
   *  won't knock this switch-in out. */
  function wontKO(c, cand) {
    const p = c.predicted;
    if (!p || meta(p).cat === 'X' || meta(p).eff === 237) return true;
    const m = cand.m;
    const d = (m.disguise ? Math.floor(m.maxHp / 8) : c.dmg(c.foe, m, p, 96)) + hazardDamage(c.st, m.side, m);
    return d < m.hp;
  }
  /** PredictedMoveKOsSelfDueToContact: the expected move makes contact and the switch-in's Rough Skin, Iron Barbs or
   *  Rocky Helmet would knock the attacker out. */
  function contactKOs(c, cand) {
    const p = c.predicted, foe = c.foe;
    if (!p || !meta(p).contact || foe.ability === 'Magic Guard' || foe.ability === 'Long Reach' || itemName(foe) === 'Protective Pads') return false;
    let d = 0;
    if (['Rough Skin', 'Iron Barbs'].includes(cand.m.ability)) d += Math.floor(foe.maxHp / 8);
    if (itemName(cand.m) === 'Rocky Helmet') d += Math.floor(foe.maxHp / 6);
    return d > 0 && d >= foe.hp;
  }
  /** FastPivotingMoveInMovesetThatAffects: U-turn, Volt Switch, Flip Turn or Parting Shot that works on the foe and goes
   *  first. With one, the switch checks below pivot out with it instead of switching (ConfirmAISwitch). */
  function fastPivot(c) {
    const { st, me, foe } = c;
    return usable(me, st).some(id => {
      const mm = meta(id);
      if (mm.eff !== 127 || mm.name === 'Baton Pass' || mm.name === 'Shed Tail') return false;
      if (mm.cat !== 'X' && c.dmg(me, foe, id) === 0) return false;   // Volt Switch into a Ground type
      return c.hitsFirst(id);
    });
  }
  /** The best and second-best switch-ins (GetMostSuitableMonToSwitchInto and the second), then the rest in party order. */
  function switchOrder(c, ranked) {
    const best = c.bestSw || (c.bestSw = pickSwitch(ranked, c.rng));
    const second = pickSwitch(ranked.filter(r => r !== best), H.expectedDice());
    return { best, second, rest: ranked.filter(r => r !== best && r !== second).sort((a, b) => a.i - b.i) };
  }
  /** SwitchToBestResistMon: a switch-in that resists everything the foe has (or whose Rough Skin, Iron Barbs or Rocky
   *  Helmet would knock out the attacker it takes a contact hit from). */
  function bestResist(c, ranked, willPivot, useFoe, why) {
    const { best, second, rest } = switchOrder(c, ranked);
    for (const r of [best, second].concat(rest)) {
      if (r && (r.flags & F.RESIST_ALL || (useFoe && contactKOs(c, r) && wontKO(c, r)))) return { to: r.i, why, pivot: willPivot };
    }
    return null;
  }
  /** The AI's own expected move this turn (its prediction for itself: its best-scoring move). */
  function ownPrediction(c) {
    if (!c.scores) c.scores = scoreMoves(c, true);
    const top = Math.max(...c.scores.map(x => x.score));
    const t = c.scores.find(x => x.score === top);
    return t ? t.id : null;
  }
  /** The type a move has when this Pokemon uses it (GetMoveTypeSpecial, the cases that matter for absorbing). */
  function moveTypeFor(st, m, id) {
    const mm = meta(id);
    let t = mm.type;
    const w = { Rain: 'Water', 'Heavy Rain': 'Water', Sun: 'Fire', 'Harsh Sunshine': 'Fire', Sand: 'Rock', Hail: 'Ice', Snow: 'Ice' };
    if (mm.name === 'Weather Ball' && st.weather && w[st.weather]) t = w[st.weather];
    else if (mm.name === 'Judgment' || mm.name === 'Revelation Dance') t = m.types[0];
    else if (mm.name === 'Terrain Pulse' && st.terrain && grounded(m)) t = { Electric: 'Electric', Grassy: 'Grass', Misty: 'Fairy', Psychic: 'Psychic' }[st.terrain] || t;
    if (m.ability === 'Normalize') return 'Normal';
    const ate = { Aerilate: 'Flying', Pixilate: 'Fairy', Refrigerate: 'Ice', Galvanize: 'Electric' }[m.ability];
    if (ate && t === 'Normal') return ate;
    if (m.ability === 'Liquid Voice' && mm.sound) return 'Water';
    return t;
  }
  /** The move the AI expected the player to use last turn (the engine keeps the last turn's predictions next to this
   *  turn's in gNewBS): its own record from the turn before, else the one read from the game. */
  function lastPrediction(st, side, foe) {
    const h = st[side].aiPred;
    if (h && h.turn < st.turn) return h.move;
    if (h && h.turn === st.turn) return h.prev;
    return foe.aiPredPrev != null ? foe.aiPredPrev : null;
  }
  /** FindMonThatAbsorbsOpponentsMove, as Radical Red has it (0x090D831C on; the check of each candidate is 0x093508B0).
   *  Its own conditions first; then the best switch-in, the second best and the rest of the party in order, each taken
   *  only if its ability takes the move, hazards won't knock it out, and (for Volt Absorb, Water Absorb and Earth Eater
   *  at full HP, with no hazard damage to heal) the move would 2HKO the Pokemon on the field and it didn't just come in.
   *  One that has come in to absorb before is passed over at random, a quarter of the time (three quarters just
   *  after a switch). */
  function absorbSwitch(c, ranked, cooldown) {
    const { st, me, foe } = c;
    const side = me.side, p = c.predicted;
    if (me.absorbCooldown || me.boosts.eva >= 3 || !p || meta(p).cat === 'X') return null;
    if (!isDamager(fightingStyle(st, foe)) && (cooldown || coin(c.rng, 0.5))) return null;
    const raised = n => ['atk', 'def', 'spe', 'spa', 'spd', 'acc', 'eva'].some(k => (me.boosts[k] || 0) >= n);
    const own = ownPrediction(c);
    if (c.firstVs(foe, me, p, own)) { if (!c.foeCanKOMe && c.iCanKO && raised(1)) return null; }
    else if (c.iCanKO) return null;                       // it moves first and knocks out: no need
    if (!c.foeCanKOMe && raised(2)) return null;          // boosted and safe: keep the boosts
    if (me.sub && !usable(foe, st).some(id => meta(id).cat !== 'X' && (meta(id).sound || foe.ability === 'Infiltrator'))) return null;
    // the same prediction as last turn, which the player didn't follow: don't trust it
    if (!me.firstTurn && !foe.firstTurn && lastPrediction(st, side, foe) === p && foe.lastMove !== p) return null;
    if (MOLD.has(foe.ability) || IGNORES_ABILITIES.has(p)) return null;
    const set = ABSORB_SET[moveTypeFor(st, foe, p)];
    if (!set || set.includes(me.ability)) return null;
    const { best, second } = switchOrder(c, ranked);
    const team = st[side].team;
    const rest = team.map((m, i) => ({ i, m })).filter(r => !r.m.fainted && !st[side].slots.includes(r.i) && (!best || r.i !== best.i) && (!second || r.i !== second.i));
    for (const r of [best, second].concat(rest)) {
      if (!r) continue;
      if ((st[side].absorbedMask || 0) & (1 << r.i) && coin(c.rng, cooldown ? 0.75 : 0.25)) continue;
      const ab = r.m.ability === 'Trace' && foe.ability && !NO_TRACE.has(foe.ability) ? foe.ability : r.m.ability;
      if (!set.includes(ab)) continue;
      const hz = hazardDamage(st, side, r.m);
      if (hz >= r.m.hp) continue;
      if (HEALS_ON_ABSORB.has(ab) && r.m.hp >= r.m.maxHp && !hz && (cooldown || !c.kos(foe, me, p, 2))) continue;
      return { to: r.i, why: `${r.m.name}'s ${ab} absorbs ${meta(p).name}`, absorb: true };
    }
    return null;
  }
  /** ShouldSwitch (singles), in the engine's order (ai_switching.c). The rarer checks are left out: stopping a locked
   *  move, Wonder Guard and the semi-invulnerable "troll" switch. A switch the engine makes with ConfirmAISwitch while
   *  holding a fast pivot comes back as { pivot: true }: it uses the pivot move instead of switching. */
  function shouldSwitch(c) {
    const { st, me, foe } = c;
    const side = me.side;
    if (!bench(st, side).length) return null;
    if (me.charging || me.rampage || me.recharge) return null;
    if (trapped(st, me)) return null;   // IsTrapped, the first thing ShouldSwitch checks
    // Radical Red's ShouldSwitch (0x090D824C) gives up on every check below a quarter of the time, right after the
    // trapping checks: if (AIRandom() % 4 == 0) return FALSE. The public engine source doesn't have this; the game's
    // own code, run in an emulator, does (tools/game_ai.py)
    if (coin(c.rng, 0.25)) return null;
    const cooldown = (me.swCooldown || 0) > 0;   // just switched in (the engine's switchingCooldown, kept by the simulator)
    const ranked = c.ranked || (c.ranked = switchScores(st, side, c));
    if (!ranked.length) return null;
    const p = c.predicted;
    // a teammate absorbs the move the player is about to use (FindMonThatAbsorbsOpponentsMove)
    const absorb = absorbSwitch(c, ranked, cooldown);
    if (absorb) return absorb;
    // a Wish is about to come true here: let a teammate under half HP take it (PassOnWish)
    if (wishPending(st, me) && !(me.hp < me.maxHp / 2 && (!c.foeCanKOMe || me.moves.some(id => meta(id).eff === 111)))) {
      const { best, second, rest } = switchOrder(c, ranked);
      for (const r of [best, second].concat(rest)) if (r && r.m.hp < r.m.maxHp / 2 && hazardDamage(st, side, r.m) < r.m.hp && wontKO(c, r)) return { to: r.i, why: 'pass on the wish' };
    }
    // its perish count is up (ShouldSwitchIfPerishSong)
    if (me.perish === 0) { const r = c.bestSw || (c.bestSw = pickSwitch(ranked, c.rng)); if (r) return { to: r.i, why: 'its perish count is up' }; }
    // only bad moves left (ShouldSwitchIfOnlyBadMovesLeft): to the best switch-in, else the second best, if it has an
    //    edge (outspeeds, walls the foe or resists all its attacks) and the predicted attack won't do too much to it
    if (!cooldown && !(me.destinyBond && c.foeKOsMe && !c.firstVs(me, foe, c.myStrongest, p)) && onlyBadMovesLeft(c, ranked)) {
      const best = c.bestSw || (c.bestSw = pickSwitch(ranked, c.rng));
      const second = pickSwitch(ranked.filter(r => r !== best), H.expectedDice());
      for (const r of [best, second]) if (r && r.flags & (F.OUTSPEEDS | F.WALLS | F.RESIST_ALL) && wontDoTooMuch(c, r)) return { to: r.i, why: 'only bad moves left' };
      if (me.lock && /^Choice /.test(itemName(me) || ''))   // choice-locked: any switch-in that won't be knocked out
        for (const r of [best, second]) if (r && !(r.flags & F.FAINTS) && wontDoTooMuch(c, r)) return { to: r.i, why: 'only bad moves left (choice-locked)' };
    }
    // Natural Cure or Regenerator (ShouldSwitchIfNaturalCureOrRegenerator)
    let heals = false;
    if (me.ability === 'Natural Cure' && !bigEntryDamage(st, me, 4)) {
      const hz = st[side].hazards;
      const repoison = hz.tspikes && (me.status === 'psn' || me.status === 'tox') && grounded(me) && !hasType(me, 'Poison');
      const b = c.bestSw || (c.bestSw = pickSwitch(ranked, c.rng));
      if (!(repoison && !(b && hasType(b.m, 'Poison') && grounded(b.m)))) heals = me.status === 'slp' || (!!me.status && me.hp >= me.maxHp / 2);
    } else if (me.ability === 'Regenerator' && me.hp <= me.maxHp / 2 && !bigEntryDamage(st, me, 3)) {
      if (p && meta(p).cat !== 'X' && c.kos(foe, me, p, 1)) {
        const own = ownPrediction(c);
        heals = !(own && meta(own).cat !== 'X' && c.firstVs(me, foe, own, p) && c.kos(me, foe, own, 1));
      }
    }
    if (heals) {
      const why = me.ability === 'Natural Cure' ? 'Natural Cure' : 'Regenerator';
      const res = bestResist(c, ranked, false, false, why);
      if (res) return res;
      const b = c.bestSw || (c.bestSw = pickSwitch(ranked, c.rng));
      if (b && (wontDoTooMuch(c, b) || (wontKO(c, b) && !coin(c.rng, 0.5)))) return { to: b.i, why };
    }
    // about to fall asleep from Yawn
    if (me.yawn === 1 && !me.status && !cooldown) {
      for (const r of ranked.slice(0, 2)) if (wontDoTooMuch(c, r) && r.flags & (F.WALLS | F.RESIST_ALL | F.KO)) return { to: r.i, why: 'avoid falling asleep' };
    }
    // asleep: half the time it switches out (ShouldSwitchWhileAsleep)
    if (!cooldown && me.status === 'slp' && coin(c.rng, 0.5)) {
      const b = me.boosts, boosted = b.atk >= 2 || b.spa >= 2 || b.spe >= 2 || b.eva >= 3;
      const sleeper = ['Shed Skin', 'Early Bird'].includes(me.ability) || (me.ability === 'Hydration' && st.weather === 'Rain' && st.weatherTurns !== 1)
        || me.moves.some(id => ['Sleep Talk', 'Snore'].includes(meta(id).name) || meta(id).eff === 37) || (c.cls === 'stall' && trapped(st, foe));
      if (!(boosted && coin(c.rng, 0.5)) && !sleeper) {
        const r = c.bestSw || (c.bestSw = pickSwitch(ranked, c.rng));
        if (r && !(r.m.status === 'slp' && (r.m.sleep || 0) > 1) && wontDoTooMuch(c, r)) return { to: r.i, why: 'asleep' };
      }
    }
    // taking heavy end-of-turn damage (bad poison, Leech Seed)
    if (!cooldown && ((me.status === 'tox' && (me.toxic || 0) >= 2) || me.seeded) && me.hp > me.maxHp / 3) {
      for (const r of ranked.slice(0, 2)) if (r.flags & (F.WALLS | F.RESIST_ALL) && wontDoTooMuch(c, r)) return { to: r.i, why: 'shake off end-of-turn damage' };
    }
    // would be knocked out before moving; (v156) not when it can heal first and live (Radical Red's own condition: with
    // Roost a Rufflet about to go down switches 18% of the time, with any other move there 76%)
    if (!cooldown && !me.destinyBond && p && meta(p).cat !== 'X' && !(me.status === 'par' && me.hp < me.maxHp / 3 && !['Quick Feet', 'Natural Cure'].includes(me.ability))) {
      const aiFirst = c.myStrongest && c.firstVs(me, foe, c.myStrongest, p);
      if (!aiFirst && c.foeKOsMe && !canHealFirst(c, true) && hazardDamage(st, side, me) < me.maxHp / 3 && (me.hp > me.maxHp / 5 || ranked[0].score >= SW.MAX)) {
        for (const r of ranked) {
          const immune = c.dmg(foe, r.m, p) === 0;
          if ((r.flags & (F.OUTSPEEDS | F.WALLS | F.RESIST_ALL) && immune)
            || ((r.flags & (F.WALLS | F.RESIST_ALL) || (r.flags & F.KO && r.flags & F.OUTSPEEDS)) && wontDoTooMuch(c, r)))
            return { to: r.i, why: 'avoid being knocked out' };
        }
      }
    }
    // an attacking stat cut to -3 or lower (ShouldSwitchWhenOffensiveStatsAreLow)
    if (!cooldown && isDamager(c.cls) && (me.boosts.atk <= -3 || me.boosts.spa <= -3 || me.boosts.acc <= -3)) {
      const mv = usable(me, st).filter(id => meta(id).power > 0);
      const phys = mv.some(id => meta(id).cat === 'P' && meta(id).eff !== 89 && !['Body Press', 'Foul Play'].includes(meta(id).name));
      const spec = mv.some(id => meta(id).cat === 'S' && meta(id).eff !== 144);
      const b = me.boosts;
      const cleared = (b.atk <= -3 && phys && !spec) || (b.spa <= -3 && spec && !phys) || (b.atk <= -3 && b.spa <= -3 && phys && spec)
        || (b.acc <= -3 && usable(me, st).every(id => c.acc(me, foe, id) < 70) && c.cls !== 'stall');
      if (cleared && (!c.foeCanKOMe || b.acc <= -3)) {
        const r = c.bestSw || (c.bestSw = pickSwitch(ranked, c.rng));
        if (r && (r.flags & (F.WALLS | F.RESIST_ALL) || (r.flags & F.OUTSPEEDS && wontDoTooMuch(c, r)))) return { to: r.i, why: 'its attack has been lowered', pivot: fastPivot(c) };
      }
    }
    // a damager that can't knock the foe out now: save it for later and bring in something better (ShouldSaveSweeperForLater)
    const save = saveSweeper(c, ranked, cooldown);
    if (save) return save;
    return null;
  }
  /** ShouldSaveSweeperForLater: a damager that can't knock the foe out (and isn't paralyzed, set up, keeping a trapped
   *  foe taking damage, or about to lose a quarter of its HP to hazards coming back) leaves when the foe would knock it
   *  out first, or (no useful boosts or setup move) when the best switch-in can knock the foe out, or otherwise half the
   *  time, a quarter if it could 2HKO, unless it already resists everything or drains with its best move. It goes to a
   *  switch-in that outspeeds and knocks out (when the foe threatens it), else one that resists everything, by U-turn
   *  or Volt Switch when it has one that goes first. This is the swap that keeps a boss pivoting between attackers. */
  function saveSweeper(c, ranked, cooldown) {
    const { st, me, foe } = c;
    if (cooldown || c.doubles) return null;
    if (me.status === 'par' && !['Quick Feet', 'Guts'].includes(me.ability)) return null;
    if (!isDamager(c.cls)) return null;
    const p = c.predicted;
    const fakeOutHurts = p && meta(p).name === 'Fake Out' && me.ability !== 'Inner Focus' && !me.sub && c.dmg(foe, me, p) >= me.maxHp / 2;
    if (c.iCanKO && !fakeOutHurts) return null;
    if (me.sub && !foe.moves.some(id => meta(id).cat !== 'X' && (meta(id).sound || foe.ability === 'Infiltrator'))) return null;
    if (bigEntryDamage(st, me, 4)) return null;
    const foeStuck = trapped(st, foe) && foeResidual(st, foe) > 0;
    if (foeStuck) return null;
    let go = false;
    if (c.foeCanKOMe && !canHealFirst(c)) go = true;
    else if (!usefulBoost(st, me) && (me.boosts.eva || 0) < 3 && !offensiveSetup(c)) {
      const b = c.bestSw || (c.bestSw = pickSwitch(ranked, c.rng));
      if (b && b.flags & F.KO) go = true;
      else {
        const r = c.rng.expected ? 0 : Math.floor(c.rng() * 4);   // AIRandom: bit 1 for half the time, bit 2 when it could 2HKO
        go = (r & 1) && (!c.iCan2HKO || (r & 2)) && !resistsAll(c) && !strongestDrains(c);
      }
    }
    if (!go) return null;
    const own = ownPrediction(c);
    if (own && ((meta(own).name === 'Fake Out' && foe.ability !== 'Inner Focus') || meta(own).eff === 111)) return null;   // use it, then switch
    const willPivot = fastPivot(c);
    if (c.foeCanKOMe) {
      if (own && meta(own).eff === 98 && c.firstVs(me, foe, own, p)) return null;   // Destiny Bond
      if (me.destinyBond && !c.firstVs(me, foe, own, p)) return null;
      const { best, second } = switchOrder(c, ranked);
      for (const r of [best, second]) {
        if (!r) continue;
        if ((r.flags & F.OUTSPEEDS && r.flags & F.KO && wontDoTooMuch(c, r)) || (contactKOs(c, r) && wontKO(c, r))) return { to: r.i, why: 'save it for later', pivot: willPivot };
      }
    }
    return bestResist(c, ranked, willPivot, true, 'save it for later');
  }
  /** What the switch check worked with: the predictions, the knockout checks and the switch-in scores. */
  function debugView(c) {
    const ranked = c.ranked || switchScores(c.st, c.side, c);
    return { predicted: c.predicted, predSwitch: c.predSwitch, myStrongest: c.myStrongest, foeStrongest: c.foeStrongest,
      myDmg: c.me.moves.map(id => c.dmg(c.me, c.foe, id)), foeDmg: c.foe.moves.map(id => c.dmg(c.foe, c.me, id)),
      iCanKO: c.iCanKO, iCan2HKO: c.iCan2HKO, foeKOsMe: c.foeKOsMe, foeCanKOMe: c.foeCanKOMe, foeCan2HKOMe: c.foeCan2HKOMe,
      cls: c.cls, ranked: ranked.map(r => ({ i: r.i, score: r.score, flags: r.flags, hp: r.m.hp,
        hits: usable(c.foe, c.st).filter(id => meta(id).cat !== 'X').map(id => [id, c.dmg(c.foe, r.m, id)]),
        mine: r.m.moves.filter(id => meta(id).cat !== 'X').map(id => [id, c.dmg(r.m, c.foe, id)]) })) };
  }
  /** CanHealFirstToPreventKnockOut: a healing move (or Protect against the expected move) that goes first and keeps it
   *  out of knockout range. */
  function canHealFirst(c, healOnly) {
    const { st, me, foe } = c;
    for (const id of usable(me, st)) {
      const mm = meta(id);
      if (!(HEAL_EFFECTS.has(mm.eff) || (!healOnly && (mm.eff === 3 || mm.eff === 8 || mm.eff === 111)))) continue;
      if (!c.firstVs(me, foe, id, null)) continue;   // (v156) by Speed: a priority move it expects doesn't count
      if (mm.eff === 111) { if (c.predicted && meta(c.predicted).cat !== 'X') return true; continue; }
      const heal = mm.cat !== 'X' ? Math.floor(c.dmg(me, foe, id) / 2) : healAmount(c, id);
      const after = Math.min(me.maxHp, me.hp + heal);
      if (!c.attacks(foe).some(x => c.dmg(foe, me, x) >= after)) return true;
    }
    return false;
  }
  /** OffensiveSetupMoveInMoveset: a status move that raises Attack, Special Attack or Evasion, or Speed by two, or Belly
   *  Drum. The engine's test for attacks that raise a stat or lower the foe's defenses is backwards (it counts one only
   *  when an ability blocks it), and the game behaves that way: a Snubbull with Power-Up Punch still steps aside
   *  (checked in tools/game_ai.py), so those are left out here. */
  const offensiveSetup = c => usable(c.me, c.st).some(id => {
    const mm = meta(id), b = H.SETUP[mm.name] || H.EFFECT_BOOST[mm.eff];
    return mm.cat === 'X' && b && (b.atk > 0 || b.spa > 0 || b.eva > 0 || b.spe > 1);
  }) || usable(c.me, c.st).some(id => meta(id).name === 'Belly Drum');
  /** ResistsAllMoves: none of the foe's moves does a third of its HP. */
  const resistsAll = c => usable(c.foe, c.st).every(id => meta(id).cat === 'X' || c.dmg(c.foe, c.me, id) < c.me.hp / 3);
  /** IsStrongestMoveHPDrainingMove */
  const strongestDrains = c => { const s = c.myStrongest; return !!s && (meta(s).eff === 3 || meta(s).eff === 8); };

  /** (v161) Which of two foes with the same best score to go for (ChooseTarget_Doubles, 0x090C82C0; checked in the game). The
   *  attacking styles look at two attacks more closely: more knockouts (its partner's attack counted in), then the foe that
   *  could knock it out, then, one time in four, more damage. Anything else is a coin flip. 1: the first, -1: the second. */
  function betterTarget(x, y, rng) {
    const { st, me } = x.c;
    if (!['dAllOut', 'dSetup', 'dTRattack'].includes(x.c.cls) || meta(x.pick.id).cat === 'X' || meta(y.pick.id).cat === 'X') return 0;
    const p = x.c.partner, spreads = id => [8, 32].includes((E.mv(id) || {}).tg), foes = [x.foe, y.foe];
    const downs = z => foes.filter(f => {
      const id = z.pick.id;
      if (f !== z.foe && !spreads(id)) return false;
      if (z.c.kos(me, f, id, 1)) return true;
      if (meta(id).eff === 40 || !partnerFirst(st, x.c, foes, f)) return false;
      const theirs = z.c.dmg(p.m, f, p.id), mine = z.c.dmg(me, f, id);
      return theirs < f.hp && mine < f.hp && theirs + mine >= f.hp;
    }).length;
    const share = z => foes.reduce((t, f) => t + (f === z.foe || spreads(z.pick.id) ? Math.floor(z.c.dmg(me, f, z.pick.id) * 100 / z.foe.maxHp) : 0), 0);
    const a = downs(x), b = downs(y), da = share(x), db = share(y);
    if (a !== b) return a > b ? 1 : -1;
    if (a || (da >= 50 && db >= 50)) {
      const tx = !!x.c.foeCanKOMe, ty = !!y.c.foeCanKOMe;
      if (tx !== ty) return tx ? 1 : -1;
      if (tx) {
        const mx = /-Mega/.test(x.foe.name || ''), my = /-Mega/.test(y.foe.name || '');
        return mx === my ? 0 : mx ? 1 : -1;
      }
    }
    return da !== db && rng() < 0.25 ? (da > db ? 1 : -1) : 0;
  }
  /** (v161) 0x090C71E0: its partner has chosen to attack this foe, moves before it, and neither foe knocks it out first. */
  function partnerFirst(st, c, foes, f) {
    const p = c.partner;
    if (!p || !p.id || p.m.fainted || isIncapacitated(p.m) || !(p.foe === f.key || [8, 32].includes((E.mv(p.id) || {}).tg))) return false;
    const pri = priorityOf(st, p.m, p.id), before = g => pri > 0 || (pri === 0 && speed(st, p.m) >= speed(st, g));
    return before(f) && foes.every(g => before(g) || !c.canKO(g, p.m));
  }
  /** One battler's action in doubles: the best move against each target (ChooseMoveOrAction_Doubles), then the best target
   *  (ChooseTarget_Doubles): the highest score, except that a status move isn't wasted on a foe its partner is about to hit;
   *  equal ones by betterTarget. Partners never target each other here. */
  function chooseDoubles(st, side, rng, slot, partner, explain, peek) {
    const me = act(st, side, slot);
    const forced = usable(me, st);
    const ct = me.chargeTarget && !me.chargeTarget.fainted ? { side: me.chargeTarget.side, slot: me.chargeTarget.slot } : undefined;
    if (me.charging || (me.rampage && me.lock) || me.recharge) return { type: 'move', id: forced[0], target: ct };
    const foes = actives(st, other(side));
    if (!foes.length) return { type: 'move', id: forced[0] };
    const mates = new Map(foes.map(f => [f.key, context(st, side, rng, me, f)]));
    const options = foes.map(foe => {
      const c = mates.get(foe.key);
      c.partner = partner; c.mates = mates;
      const scores = scoreMoves(c, explain);
      const top = Math.max(...scores.map(x => x.score));
      const ties = scores.filter(x => x.score === top);
      const pick = ties.length === 1 || rng.expected ? ties[0] : ties[Math.floor(rng() * ties.length)];
      const mm = meta(pick.id);
      const tg = (E.mv(pick.id) || {}).tg || 0;
      const hit = mm.cat === 'X' ? [] : (tg === 8 || tg === 32 ? foes : [foe]);
      const kos = hit.filter(f => c.dmg(me, f, pick.id) >= f.hp).length;
      const dmg = hit.reduce((sum, f) => sum + Math.min(f.hp, c.dmg(me, f, pick.id)), 0);
      return { foe, c, top, pick, scores, kos, dmg, tg };
    });
    if (options.length > 1) {
      const [x, y] = options, wasted = z => meta(z.pick.id).cat === 'X' && (E.mv(z.pick.id) || {}).tg !== 16 && partnerFirst(st, z.c, foes, z.foe);
      let better = Math.sign(x.top - y.top);
      if (better <= 0 && wasted(y) && !(wasted(x) && ((E.mv(x.pick.id) || {}).tg || 0) === 0)) better = 1;
      if (!better) better = betterTarget(x, y, rng) || (rng.expected ? Math.sign(x.kos - y.kos) || Math.sign(x.dmg - y.dmg) || 1 : rng() < 0.5 ? 1 : -1);
      if (better < 0) options.reverse();
    }
    const best = options[0];
    // with nothing useful against anyone, switch out like the singles check does
    if (best.top < 95 && bench(st, side).length && !((me.swCooldown || 0) > 0) && canSwitch(st, me)) {
      const total = new Map();
      for (const f of foes) for (const r of switchScores(st, side, null, f)) total.set(r.i, (total.get(r.i) || 0) + r.score);
      // (Dec 13, v63) with two trainers on one side (spec.tr), each switches only to its own Pokemon
      const own = me.spec ? me.spec.tr : undefined, mine = i => own == null || st[side].team[i].spec.tr === own;
      const ranked = [...total.entries()].filter(([i]) => !st[side].slots.includes(i) && mine(i)).sort((x, y) => y[1] - x[1]);
      if (ranked.length && ranked[0][1] > 0) return { type: 'switch', to: ranked[0][0], why: 'only bad moves left' };
    }
    if (!peek) me.absorbCooldown = false;
    const res = { type: 'move', id: best.pick.id, target: { side: best.foe.side, slot: best.foe.slot }, z: !!(best.c.zSet && best.c.zSet.has(best.pick.id)),
      targetKey: best.foe.key };
    if (explain) { res.scores = best.scores; res.style = best.c.cls; res.targetName = best.foe.name; res.byTarget = options.map(x => ({ target: x.foe.name, slot: x.foe.slot, score: x.top, move: x.pick.id, scores: x.scores,
      facts: { predicted: x.c.predicted, predSwitch: x.c.predSwitch, mine: x.c.myStrongest, theirs: x.c.foeStrongest, kos: [x.c.iCanKO, x.c.foeCanKOMe, x.c.iCan2HKO, x.c.foeCan2HKOMe], dk: x.c.dk || null, dmg: me.moves.map(id => x.c.dmg(me, x.foe, id)) } })); }
    return res;
  }

  /** TryTempMegaEvolveAllBanks: while the engine's AI thinks (its switch check and its move choice, predictions
   *  included), every Pokemon on the field it expects to Mega Evolve counts as already Mega Evolved: the Mega's
   *  Attack, Defense, Sp. Atk and Sp. Def, ability (Trace copies the foe's) and types, but in Radical Red still the
   *  Speed of the form it's in now (checked in the game: who moves first, and who's faster for Speed boosts). The
   *  boss's own always: Radical Red lets every trainer Mega Evolve, Mega Ring or not (checked too). Yours only on its
   *  first turn out and only when the Mega keeps its types (ShouldPredictBankToMegaEvolve), never Necrozma's Ultra
   *  Burst. Undone once it has chosen. */
  function tempMega(st, side) {
    const undo = [];
    if (!H.megaTarget) return undo;
    for (const sd of [side, other(side)]) for (const m of actives(st, sd)) {
      if (!m || m.fainted || m.orig) continue;
      const to = H.megaTarget(m);
      if (!to) continue;
      const ultra = /ium Z$/.test(itemName(m) || '');
      if (ultra ? m.ultra : st[sd].megaUsed) continue;
      const s = E.sp(to);
      if (!s) continue;
      if (sd !== side) {
        const two = t => [t[0], t[1] || t[0]].join('/');
        if (ultra || !m.firstTurn || two(s.t) !== two(m.types || [])) continue;
      }
      let ab = H.formAbility(m, to);
      if (sd === 'p' && E.hardcoreAbility) ab = E.hardcoreAbility(ab, to);
      if (ab === 'Trace') {
        const f = act(st, other(sd));
        if (f && !f.fainted && f.ability && !NO_TRACE.has(f.ability)) ab = f.ability;
      }
      undo.push({ m, spec: m.spec, types: m.types, ability: m.ability, typesChanged: m.typesChanged, speRaw: m.speRaw, hadSpe: 'speRaw' in m });
      PRE_MEGA.set(m, m.ability);
      const spe = m.speRaw || E.rawStats(m.spec).spe;   // the Speed it has now (a live battle's reading if there is one)
      m.spec = Object.assign({}, m.spec, { s: to, ab });
      m.types = s.t.slice(); m.typesChanged = false; m.ability = ab;
      m.speRaw = spe; MEGA_SPE.set(m, E.rawStats(m.spec).spe);
    }
    return undo;
  }
  function undoTempMega(undo) {
    for (const u of undo.reverse()) {
      PRE_MEGA.delete(u.m); MEGA_SPE.delete(u.m);
      Object.assign(u.m, { spec: u.spec, types: u.types, ability: u.ability, typesChanged: u.typesChanged });
      if (u.hadSpe) u.m.speRaw = u.speRaw; else delete u.m.speRaw;
    }
  }
  /** Runs one AI decision with the temporary Mega Evolutions in place. */
  function asMega(st, side, fn) {
    const undo = tempMega(st, side);
    if (!undo.length) return fn();
    try { return fn(); } finally { undoTempMega(undo); }
  }

  function policy(opts) {
    const o = opts || {};
    const pol = {
      kind: 'cfru',
      /** Returns { type: 'move', id } or { type: 'switch', to }, plus the scores when explain is set. */
      choose(st, side, rng, explain, peek, slot) { return asMega(st, side, () => pol.chooseNow(st, side, rng, explain, peek, slot)); },
      chooseNow(st, side, rng, explain, peek, slot) {
        if (st.size > 1) return chooseDoubles(st, side, rng, slot || 0, null, explain || o.explain, peek);
        const me = act(st, side);
        const forced = usable(me, st);
        if (me.charging || (me.rampage && me.lock) || me.recharge) return { type: 'move', id: forced[0] };
        let dbg = null;
        const c = context(st, side, rng);
        // gNewBS->ai.goodToPivot: Radical Red never clears it once the switch check has chosen a pivot over switching
        // (ConfirmAISwitch with a fast U-turn, Volt Switch...): from then on that spot doesn't switch by choice
        // (AI_TrySwitchOrUseItem drops the switch) and its pivot moves score as 'pivot now', for the rest of the battle
        const sticky = !!st[side].goodToPivot;
        if (sticky) { c.goodToPivot = true; c.pivotTarget = st[side].pivotTo ? st[side].pivotTo.to : null; }
        if (!peek) st[side].aiPred = { turn: st.turn, move: c.predicted || null, prev: lastPrediction(st, side, c.foe) };
        const sw = o.noSwitch ? null : shouldSwitch(c);      // noSwitch: trainers that never switch by choice (the puzzle battles)
        if (explain === 'debug') dbg = debugView(c);            // the inputs to its decisions, for tools/ai_compare.js
        if (sw) {
          // ConfirmAISwitch with a fast pivot: it U-turns (or Volt Switches...) to that Pokemon instead (PIVOT_IMMEDIATELY)
          if (sw.pivot) {
            c.goodToPivot = true; c.pivotTarget = sw.to;
            if (!peek) { st[side].pivotTo = { to: sw.to, turn: st.turn, foe: c.foe.key }; st[side].goodToPivot = true; }
          } else if (!sticky) {
            if (!peek && sw.absorb) {
              // the engine marks the Pokemon brought in (and the one leaving, if it heals by absorbing too) in a
              // per-side bitfield (gNewBS 0x88E), and blocks the check for the one coming in on its next turn (0x1D1)
              st[side].team[sw.to].absorbCooldown = true;
              const leaving = me.abilityOrig != null ? me.abilityOrig : me.ability;
              st[side].absorbedMask = (st[side].absorbedMask || 0) | (1 << sw.to) | (HEALS_ON_ABSORB.has(leaving) ? 1 << me.idx : 0);
            }
            return { type: 'switch', to: sw.to, why: sw.why, dbg };
          }
        }
        // scores computed during the switch check are reused unless the pivot decision changed them
        const scores = ((sticky || !c.goodToPivot) && c.scores) || scoreMoves(c, true);
        c.scores = scores;
        const top = Math.max(...scores.map(s => s.score));
        const best = scores.filter(s => s.score === top);
        const pick = best.length === 1 || rng.expected ? best[0] : best[Math.floor(rng() * best.length)];
        if (!peek) { me.aiDesperate = !!(c.desperate && c.desperate.has(pick.id)); me.absorbCooldown = false; }
        const res = { type: 'move', id: pick.id, z: !!(c.zSet && c.zSet.has(pick.id)) };
        if (c.goodToPivot && meta(pick.id).eff === 127) res.pivotTo = c.pivotTarget;   // who it means to bring in
        if (explain || o.explain) { res.scores = scores; res.style = c.cls; res.ties = best.length; }
        if (dbg) res.dbg = dbg;
        return res;
      },
      /** Doubles: the faster of the two chooses first (equal: the left one), by its Speed as it is, whatever Trick Room does,
       *  and the other one knows that choice: which foe its partner is knocking out (v173: 0x09068738, the game's own rule;
       *  before, the left one always went first). The answers are in slot order. */
      chooseAll(st, side, rng, peek, explain) { return asMega(st, side, () => pol.chooseAllNow(st, side, rng, peek, explain)); },
      chooseAllNow(st, side, rng, peek, explain) {
        const out = [];
        let first = null;
        const up = st[side].slots.map((idx, slot) => ({ m: st[side].team[idx], slot })).filter(x => x.m && !x.m.fainted);
        if (up.length > 1 && speed(st, up[1].m) > speed(st, up[0].m)) up.reverse();
        for (const { m, slot } of up) {
          const a = chooseDoubles(st, side, rng, slot, first, explain || o.explain, peek);
          out.push({ a, slot });
          if (!first && a.type === 'move') first = { m, id: a.id, foe: a.targetKey };
        }
        return out.sort((x, y) => x.slot - y.slot).map(x => x.a);
      },
      replace(st, side, rng, why, slot) {
        // a pivot goes to the Pokemon the switch check picked, unless it's gone or the foe it was picked against has changed
        // (the game keeps that choice until the foe it was made against is replaced, not just for the turn)
        const pt = st[side].pivotTo;
        if (why === 'pivot' && pt) {
          const m = st[side].team[pt.to], foe = act(st, other(side));
          if (m && !m.fainted && !st[side].slots.includes(pt.to) && foe && foe.key === pt.foe) return pt.to;
        }
        if (st.size > 1) {
          // the best switch-in against everything on the other side of the field
          const total = new Map();
          for (const f of actives(st, other(side))) for (const r of switchScores(st, side, null, f)) total.set(r.i, (total.get(r.i) || 0) + r.score);
          const ranked = [...total.entries()].filter(([i]) => !st[side].slots.includes(i)).sort((x, y) => y[1] - x[1] || x[0] - y[0]);
          if (ranked.length) return ranked[0][0];
        }
        const r = bestSwitch(st, side, null, rng);
        if (r) return r.i;
        const i = st[side].team.findIndex((m, k) => !m.fainted && !st[side].slots.includes(k));
        return i >= 0 ? i : null;
      },
    };
    return pol;
  }

  return { policy, fightingStyle, fightingStyleDoubles, switchScores, switchChoices, residual, STYLE_NAMES: {
    dAllOut: 'all-out attacker (doubles)', dSetup: 'set-up attacker (doubles)', dTRattack: 'Trick Room attacker', dTRsetup: 'Trick Room setter',
    dUtility: 'support and utility (doubles)', dPhaze: 'phazer (doubles)', dSupport: 'team support (doubles)', dTotalSupport: 'full support (doubles)',
    kill: 'attacker', setup: 'set-up sweeper', status: 'status sweeper', stall: 'staller', baton: 'Baton Passer', cleric: 'cleric',
    screens: 'screen setter', setupScreens: 'screens + attacks', phaze: 'phazer', hazards: 'hazard setter' } };
});
