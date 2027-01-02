/* Nuzlocke Coach UI: "Coach plays" (plays.html only): the Coach plays a new game by itself, for now from the title screen
 * to Erika's badge (v160; to Misty's in v157, to Brock's before).
 * Its game, save and run are its own (core.js PLAYS, play.js playsStore): your saves, your run and your account are never
 * read or written on that page. Each step it looks at the game as it is (the flags, the bag, the team), decides the one
 * thing to do next and has the game thread do it: walking, talking and answering are the hands' (emu/hands.js), fights
 * are "Let the Coach battle"'s, party set-ups and Rare Candies the Coach's own (setup.js, candy.js). Nothing is kept
 * about where it was, so it carries on from any point. Any button you press stops it; Carry on goes on from there.
 * The rules: the first encounter of each area only, dupes and shiny clauses, everyone to the level cap right after a
 * catch, no fight that can be walked around, and a lost battle ends the run. */
'use strict';
  const CP = { on: false, busy: 0, say: '', why: null, over: false, timer: 0, thinking: false, tries: new Map(), last: '', wild: null, hunts: {}, answer: null, healed: 0, log: [], w: null, soft: null, skip: new Set() };
  const CPF = { GRIND: 0x1032, CELADON: 0x896, DEX: 0x829, RUN: 0x914, REPEL: 0x1057, REPEL_ON: 0x1045, VIAL: 0x1047, CLOCK: 0x1058, ROD: 0x240, GLASSES: 0x996, BALL: 0x1CD, FOSSIL: [0x2F, 0x30], TICKET: 0x234, VOUCHER: 0x241, BIKE: 0x271, RELEARN: 0x1049, CELLS: 0x233, BILL: 2, CUT: 0x237, SWITCH: [0x10BD, 0x264], GOOD_ROD: 0x244, POSTER: 0x26D, LIFT: 0x2A5, KEYMAN: 0x500 + 368, FUJI: 0x23C, FLUTE: 0x23D, TEA: 0x2A6, CARD: 0x192, SNORLAX: 0x54, HELIX: 0x272, SURF: 0x239, TEETH: 0x189, STRENGTH: 0x23A, PUSH: 0x805, MANSION: 0x26C, SECRET: 0x1A8, CAVE: 0x979, HOLE: 0x58, QUIZ: [0x265, 0x267, 0x268], CODES: [['Woyaopp', 0x1040], ['SO2Toxic', 0x103F], ['EZCatch', 0x109D]] };
  const CPI = { CANDY: 0x44, PARCEL: 349, REPEL: 0x56, ROD: 0x106, SCOPE: 0x167, RED: 48, BLUE: 49, YELLOW: 50, GREEN: 51, RIDER: 363, BIKE: 360 };
  /** Radical Red's variables: the time of day you set (1 day, 2 night, 0 the clock's), the PokéVial's uses left and how
   *  many a nurse fills it to, and whether you've been in Viridian's Pokémon Center. */
  const CPV = { CLOCK: 0x5132, VIAL: 0x5129, FULL: 0x512A, CENTER: 0x513B, RIVAL: 0x4031, LEAGUE: 0x513E, SHIP: 0x407E, ROCK1: 0x4064, ROCK2: 0x4065, ROCK3: 0x4067, ROCK4: 0x4066, GHOST: 0x4059, LABEGG: 0x5128 };
  /** The skills menu's lines (L on the map). */
  const CPS = { RUN: 0, REPEL: 1, VIAL: 2, CLOCK: 3 };
  const CANDY_MAX = 900;   // what the youngster gives before the bag is full (400 a talk, by the hundred)
  /** The maps it goes to: [group, number]. */
  const CPM = { ROOM: [4, 1], PALLET: [3, 0], LAB: [4, 3], ROUTE1: [3, 19], VIRIDIAN: [3, 1], MART: [5, 3], CENTER1: [5, 4], TEACHER: [5, 2], ROUTE22: [3, 41], ROUTE2: [3, 20], FOREST: [1, 0], PEWTER: [3, 2], CENTER2: [6, 5], MUSEUM: [6, 1], GYM: [6, 2], ROUTE21: [3, 39],
    ROUTE3: [3, 21], ROUTE4: [3, 22], CENTER4: [16, 0], MOON1: [1, 1], MOONB1: [1, 2], MOONB2: [1, 3], CERULEAN: [3, 3], CENTER5: [7, 3], GYM2: [7, 5], BIKESHOP: [7, 6], TUTOR: [7, 8],
    ROUTE24: [3, 43], ROUTE25: [3, 44], COTTAGE: [30, 0], ROUTE5: [3, 23], ROUTE6: [3, 24], VERMILION: [3, 5], CENTER6: [9, 1], GURU2: [9, 0], ROUTE11: [3, 29], FANCLUB: [9, 3], DOCK: [1, 4], DIGLETT: [1, 36], ANNE1: [1, 5], ANNE2: [1, 6], CAPTAIN: [1, 11], GYM3: [9, 6],
    ROUTE9: [3, 27], ROUTE10: [3, 28], CENTER7: [21, 0], TUNNEL: [1, 81], LAVENDER: [3, 4], CENTER8: [8, 0], ROUTE8: [3, 26], ROUTE7: [3, 25], CELADON: [3, 6], CENTER9: [10, 12], GYM4: [10, 16], ROUTE16: [3, 34], TOWER3: [1, 90],
    CORNER: [10, 14], HIDEB4: [1, 45], TOWER5: [1, 92], TOWER7: [1, 94], FUJI: [8, 2], MANSION9: [10, 7], SAFFRON: [3, 10], CENTER10: [14, 6], SILPH5: [1, 51], SILPH7: [1, 53], SILPH11: [1, 57], GYM6: [14, 3],
    ROUTE12: [3, 30], FUCHSIA: [3, 7], CENTER11: [11, 5], GYM5: [11, 3], WARDEN: [11, 7], SAFARI3: [1, 66], SECRET: [1, 71], CINNABAR: [3, 8], CENTER12: [12, 5], GYM7: [12, 0], MANSION2: [1, 60], MANSION3: [1, 61], MANSIONB: [1, 62],
    CAVE1: [1, 72], CAVE2: [1, 73], CAVE3: [1, 74], STORE4: [10, 3], GYM8: [5, 1], ROUTE23: [3, 42], VICTORY1: [1, 39], VICTORY2: [1, 40], VICTORY3: [1, 41], CENTER13: [13, 0], LORELEI: [1, 75], BRUNO: [1, 76], AGATHA: [1, 77], LANCE: [1, 78], CHAMPION: [1, 79] };
  /** The Pokémon Centers it uses: the nurse and, to her right, the man who changes natures (their numbers on those maps). */
  const CP_CENTERS = [{ map: CPM.CENTER1, town: CPM.VIRIDIAN, nurse: 1, man: 5 }, { map: CPM.CENTER2, town: CPM.PEWTER, nurse: 3, man: 8 },
    { map: CPM.CENTER4, town: CPM.ROUTE4, nurse: 1, man: 7 }, { map: CPM.CENTER5, town: CPM.CERULEAN, nurse: 1, man: 8 }, { map: CPM.CENTER6, town: CPM.VERMILION, nurse: 1, man: 8 },
    { map: CPM.CENTER7, town: CPM.ROUTE10, nurse: 1, man: 6 }, { map: CPM.CENTER8, town: CPM.LAVENDER, nurse: 1, man: 6 }, { map: CPM.CENTER9, town: CPM.CELADON, nurse: 1, man: 5 },
    { map: CPM.CENTER10, town: CPM.SAFFRON, nurse: 1, man: 7 },
    { map: CPM.CENTER11, town: CPM.FUCHSIA, nurse: 1, man: 5 }, { map: CPM.CENTER12, town: CPM.CINNABAR, nurse: 1, man: 8 }, { map: CPM.CENTER13, town: [3, 9], nurse: 2, man: 9 }];
  const DXY = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
  /** The areas to catch in on the way, in that order: in the grass, or by fishing (the water it faces, from beside it). (v152) Pallet Town has only its water, and Route 21's grass is just south of it, no Surf needed. */
  const CP_CATCH = [['Route 1', CPM.ROUTE1], ['Pallet Town', CPM.PALLET, 0, [9, 17]], ['Route 21', CPM.ROUTE21], ['Viridian City', CPM.VIRIDIAN], ['Route 22', CPM.ROUTE22], ['Route 2', CPM.ROUTE2], ['Viridian Forest', CPM.FOREST], ['Pewter City', CPM.PEWTER, 4],   // a third entry: only after that fight
    // (v162) Diglett's Cave by its Route 2 end, open as soon as the forest is behind it. Every catch that opens before the next Gym
    // comes before it: Bill's ticket opens the way south, Cut (with Misty's badge) Route 9. Cerulean City's water is reached from (10, 5)
    ["Diglett's Cave", CPM.DIGLETT, 4], ['Route 3', CPM.ROUTE3, 7], ['Route 4', CPM.ROUTE4, 7], ['Mt. Moon', CPM.MOON1, 7], ['Cerulean City', CPM.CERULEAN, 9, [10, 4]],
    ['Route 24', CPM.ROUTE24, 18], ['Route 25', CPM.ROUTE25, 18], ['Route 5', CPM.ROUTE5, 22], ['Route 6', CPM.ROUTE6, 22], ['Vermilion City', CPM.VERMILION, 23, [24, 26], cpTrade], ['S.S. Anne', CPM.DOCK, 23, [30, 7]], ['Route 11', CPM.ROUTE11, 23],
    ['Route 9', CPM.ROUTE9, 32], ['Route 10', CPM.ROUTE10, 33], ['Rock Tunnel', CPM.TUNNEL, 33], ['Route 8', CPM.ROUTE8, 35], ['Pokémon Tower', CPM.TOWER3, 43], ['Route 7', CPM.ROUTE7, 36], ['Route 16', CPM.ROUTE16, 36]];
  /** (v163) A catch that has closed for good: the S.S. Anne sails once you leave it with Cut (the only one on the list that
   *  does), and the sailor turns you back at the dock from then on. */
  const CP_GONE = { 'S.S. Anne': w => w.vars[CPV.SHIP] === 3 };
  /** (v162) The fossil Pokémon the man in Vermilion's Fan Club gives for shards (Lv 25), in the order of his list: the Pokémon,
   *  the shard and how many. The first is Omanyte or Kabuto, by the fossil taken in Mt. Moon. 'SO2Toxic' has two people hand
   *  over ten of each shard on the way (Route 2, Route 6). One of these is Vermilion City's encounter. */
  const CP_FOSSILS = [[[140, 138], CPI.BLUE, 2], [388, CPI.GREEN, 1], [390, CPI.YELLOW, 2], [461, CPI.RED, 2], [463, CPI.YELLOW, 1], [619, CPI.GREEN, 2], [617, CPI.BLUE, 1], [804, CPI.RED, 2], [806, CPI.YELLOW, 2]];
  const cpShards = w => [CPI.RED, CPI.BLUE, CPI.YELLOW, CPI.GREEN].reduce((n, i) => n + (w.items[i] || 0), 0);
  /** The one the Coach ranks best of those there are shards for: { row, s } (row: its line in his list), or null. */
  function cpFossil(w) {
    const area = D.areas.find(a => a.n === 'Vermilion City'), can = CP_FOSSILS.map(([s, shard, n], row) => ({ s: Array.isArray(s) ? s[w.flags[CPF.HELIX] ? 1 : 0] : s, row, ok: (w.items[shard] || 0) >= n })).filter(x => x.ok);
    let ranked = []; try { ranked = (catchFor(area) || {}).pick.ranked || []; } catch (e) { ranked = []; }
    for (const r of ranked) { const x = !r.dupe && can.find(y => y.s === r.sid); if (x) return x; }
    return null;
  }
  /** Vermilion City's encounter: the fossil trade. true while that's what it does; false: fish there instead. */
  function cpTrade(w) {
    const T = S.run.cpTrade || null, left = cpShards(w);
    if (T && left < T.shards) {   // he has his shards: once only, whatever the page has noticed of it so far
      if (!T.at) { T.at = Date.now(); store.saveRun(); }
      if (Date.now() - T.at < 15000) { cpSay('A fossil Pokémon: Vermilion City’s encounter…'); return true; }
      S.run.enc = Object.assign({}, S.run.enc, { 'Vermilion City': { r: 'caught', s: T.s, at: Date.now() } }); store.saveRun(); return true;
    }
    if (CP.skip.has('fossil') || CP.skip.has('tofossil')) return false;
    const f = cpFossil(w); if (!f) return false;
    const there = w.me.g === CPM.FANCLUB[0] && w.me.n === CPM.FANCLUB[1];
    if (!cpExtra(there ? 'fossil' : 'tofossil', there ? 4 : 12)) return false;
    CP.fossil = f.row; S.run.cpTrade = { s: f.s, shards: left }; store.saveRun();
    cpDo(there ? `Trading shards for ${spName(f.s)}…` : 'To Vermilion’s Fan Club: a fossil Pokémon for shards…', there ? { kind: 'talk', id: 8 } : cpGo(CPM.FANCLUB)); CP.soft = there ? 'fossil' : 'tofossil';
    return true;
  }
  // (v164) shops: every town's (someone who buys and sells), and Celadon Dept. Store's 4th floor, which has every item anything
  // evolves with, by its row in the list there [item, price]
  const CP_SHOPS = [[5, 3, 1], [6, 3, 3], [7, 7, 1], [9, 5, 1], [8, 5, 1], [10, 3, 3], [14, 5, 1], [11, 1, 1], [12, 7, 1]];
  const CP_STONES = [[95, 3000], [96, 3000], [98, 3000], [97, 3000], [93, 3000], [94, 3000], [176, 2000], [102, 3000], [87, 2100], [100, 3000], [101, 3000], [99, 3000], [187, 5000], [199, 3000]];
  /** What it sells: things with no use but their price (Pearl, Big Pearl, Stardust, Star Piece, Nugget, Rare Bone, Pearl String,
   *  Comet Shard, Big Nugget). Nothing in the game's scripts asks for one; mushrooms are kept (a move teacher's script does). */
  const CP_SELL = [106, 107, 108, 109, 110, 112, 113, 114, 115];
  /** Maps whose boulders, switches or doors go back when you leave: only what's on the same floor is picked up there. */
  const CP_STAY = [CPM.VICTORY1, CPM.VICTORY2, CPM.VICTORY3, CPM.GYM3, CPM.MANSION2, CPM.MANSION3, CPM.MANSIONB, [1, 59]];
  /** What there is near here for the game thread to look for (hands.js loot): what's been given up on, and the shops while it
   *  has something to sell. Null: nothing now. */
  function cpNear() {
    const st = GL.st, w = CP.w; if (!st || !GL.party.some(Boolean) || !(w && w.flags[CPF.DEX])) return null;
    const rep = w.flags[CPF.REPEL] || w.me && w.me.repel > 20;
    return { skip: [...CP.skip].filter(k => k.startsWith('loot:')).map(k => k.slice(5)).concat(CP_KEEP), wild: rep ? 0 : 30, stay: CP_STAY.some(m => m[0] === st.g && m[1] === st.n), shops: CP_SELL.some(id => w.items[id] > 0) ? CP_SHOPS : [] };
  }
  const CP_KEEP = ['10.7.4'];   // the Tea: it opens Saffron, which has its own place on the way (cpTea)
  /** Something close by to pick up, or someone with something for it: there, and a word or a press. (v164) */
  function cpLoot(w) {
    const L = w.loot; if (!L || cpWorn(0.35)) return false;
    if (cpRepel(w, true)) return true;
    if (L.shop) return cpShop([], 'loot:' + L.key, [L.g, L.n], L.id, L.from);
    if (!cpExtra('loot:' + L.key, 3)) return false;
    const opts = { calm: true, sight: 1000, max: 400, wild: w.flags[CPF.REPEL] ? 0 : 30 }, nm = E.itemName(L.item) || 'something';
    cpDo(L.id != null ? `Getting ${nm}…` : `Picking up a hidden ${nm}…`, Object.assign({ kind: L.id != null ? 'talk' : 'look', g: L.g, n: L.n, from: L.from, limit: 60 * 60, opts }, L.id != null ? { id: L.id } : { x: L.x, y: L.y, hidden: true }));
    CP.soft = 'loot:' + L.key; return true;
  }
  /** To someone who sells: what's only worth its price goes, and `buy` ([[row, item, how many]]) comes. */
  function cpShop(buy, key, map, id, from) {
    if (!cpExtra(key, 6)) return false;
    const say = buy.length ? `Buying ${listAnd(buy.map(b => E.itemName(b[1])))} at Celadon’s Department Store…` : 'Selling what’s only worth its price…';
    // only selling: the way the search found (no lifts: out of one, the shop is no longer near and it would turn round)
    cpDo(say, Object.assign({ kind: 'talk', g: map[0], n: map[1], id, from: from || null }, buy.length ? {} : { opts: { calm: true, sight: 1000, max: 400 } }));
    CP.soft = key; CP.shop = { kind: 'shop', sell: CP_SELL, buy }; return true;
  }
  /** (v164) What a Pokémon should evolve into with an item: the Coach's own ranking (evoChoices: against every big fight left,
   *  next to the rest of the team), when an item is the way there. Worked out again when its species or what's ahead changes. */
  function cpEvoWant(m) {
    if (m.noEvo || !E.evoWays(m.s).some(x => x.item)) return null;
    const C = CP.evo || (CP.evo = new Map()), key = [m.key, m.s, capNow()].join(); if (C.has(key)) return C.get(key);
    let out = null;
    try { const c = evoChoices(m), top = c && c.opts[0], way = top && !top.stay && top.ways.find(x => x.item); if (way) out = { item: way.item, to: top.to }; } catch (e) { out = null; }
    C.set(key, out); CP.evoNew = true; return out;
  }
  /** Evolution items: used on whoever wants one it has; the rest are bought in Celadon once it's been there. true while it's at it. */
  function cpEvolve(w) {
    if (!GL.pc) return false;
    const need = new Map(), left = Object.assign({}, w.items), inParty = m => GL.party.some(g => g && g.pid === m.pid);
    CP.evoNew = false;
    for (const m of alive().slice().sort((a, b) => inParty(b) - inParty(a))) {
      const E1 = m.pid && cpEvoWant(m); if (CP.evoNew) { cpSay('Looking at who can evolve…'); return true; }   // one at a time: each takes a moment
      if (!E1 || CP.skip.has('evo:' + m.pid)) continue;
      if (!(left[E1.item] > 0)) { need.set(E1.item, (need.get(E1.item) || 0) + 1); continue; }
      left[E1.item]--;
      if (!inParty(m)) {   // out of the PC first (the next fight's set-up sorts the party again)
        if (!cpExtra('out:' + m.pid, 3)) { CP.skip.add('evo:' + m.pid); continue; }
        const p = GL.party.filter(Boolean), last = p[p.length - 1];
        cpSay(`${monShort(m)} out of the PC, to evolve…`);
        cpUse({ kind: 'party', steps: (p.length >= 6 ? [{ op: 'deposit', pid: last.pid }] : []).concat([{ op: 'withdraw', pid: m.pid }]) }); return true;
      }
      if (!cpExtra('evo:' + m.pid, 3)) continue;
      cpSay(`${E.itemName(E1.item)}: ${monShort(m)} evolves into ${spName(E1.to)}…`);
      candyStart(m.pid, true, { moves: true, item: E1.item }); return true;
    }
    if (!need.size || !w.flags[CPF.CELADON]) return false;
    // as many as there's money for, what it would sell counted in
    let money = (w.money || 0) + CP_SELL.reduce((n, id) => n + (w.items[id] || 0) * CP_WORTH[id], 0); const buy = [];
    for (const [id, n] of need) { const row = CP_STONES.findIndex(x => x[0] === id); if (row < 0) continue; const k = Math.min(n, Math.floor(money / CP_STONES[row][1])); if (k > 0) { buy.push([row, id, k]); money -= k * CP_STONES[row][1]; } }
    return buy.length ? cpShop(buy, 'stones:' + buy.map(b => b[1] + 'x' + b[2]).join(), CPM.STORE4, 3) : false;
  }
  const CP_WORTH = { 106: 1000, 107: 4000, 108: 1500, 109: 6000, 110: 5000, 112: 2500, 113: 10000, 114: 12500, 115: 20000 };   // half the listed price
  /** (v164) The time of day an evolution by level wants (1 day, 2 night, 0 either): with a choice, the one the Coach ranks first. */
  function cpEvoTime(m, top) {
    const at = x => (/\bday\b/i.test(x.how) ? 1 : /night/i.test(x.how) ? 2 : 0), ways = E.evoWays(m.s).filter(x => !x.item && at(x) && (x.lv || 0) <= top);
    if (!ways.length || m.noEvo) return 0;
    if (new Set(ways.map(at)).size === 1) return at(ways[0]);
    const C = CP.evoAt || (CP.evoAt = new Map()), key = [m.key, m.s, top].join(); if (C.has(key)) return C.get(key);
    let out = at(ways[0]);
    try { const c = evoChoices(m), l = c ? c.opts.filter(o => !o.stay).concat(c.branch ? c.branch.opts : []) : [], b = l.find(o => ways.some(x => x.to === o.to)); if (b) out = at(ways.find(x => x.to === b.to)); } catch (e) { /* the first */ }
    C.set(key, out); return out;
  }
  /** Before Rare Candies: the Time Changer to what those under the cap want to evolve at; whoever wants the other time waits
   *  for the next round. true while it sets it. */
  function cpEvoClock(w, under) {
    GL.lvlHold = null; if (!w.flags[CPF.CLOCK]) return false;
    const top = lvlTop(), rec = g => S.roster.find(m => m.pid === g.pid), all = under.party.concat(under.pc).map(g => [g.pid, rec(g) ? cpEvoTime(rec(g), top) : 0]);
    const now = w.vars[CPV.CLOCK], first = all.find(x => x[1] === now) || all.find(x => x[1]); if (!first) return false;
    const want = first[1];
    if (now !== want) { CP.clock = want - 1; if (cpSkill('clock:evo' + want + ':' + top, CPS.CLOCK, `Setting the time to ${want === 1 ? 'day' : 'night'}: someone evolves then…`)) return true; return false; }
    const hold = all.filter(x => x[1] && x[1] !== want).map(x => x[0]); if (hold.length) GL.lvlHold = new Set(hold);
    return false;
  }
  /** What it picks up on the way, each once: how it knows it has it, where, and who to talk to (none: being there is
   *  enough). One that won't work is left out after a few tries; the run goes on without it. */
  const CP_EXTRAS = [
    { key: 'center', say: 'Into Viridian’s Pokémon Center, to come back to…', have: w => w.vars[CPV.CENTER], map: CPM.CENTER1 },
    { key: 'candy', say: 'Filling the bag with Rare Candies…', have: w => w.items[CPI.CANDY] >= CANDY_MAX || CP.stocked || w.items[CPI.CANDY] >= 60 && Object.keys(S.run.enc || {}).length > 1, map: CPM.VIRIDIAN, id: 6, max: 5 },
    { key: 'vial', say: 'The PokéVial puzzle…', have: w => w.flags[CPF.VIAL], map: CPM.TEACHER, id: 1, max: 5 },
    { key: 'glasses', say: 'Taking the Wise Glasses…', have: w => w.flags[CPF.GLASSES], map: CPM.TEACHER, id: 2 },
    { key: 'rod', say: 'Getting the Old Rod from the Fishing Guru…', have: w => w.flags[CPF.ROD], map: CPM.VIRIDIAN, id: 12 },
    { key: 'repel', say: 'Picking up a Repel for the forest…', have: w => w.flags[CPF.BALL], map: CPM.VIRIDIAN, id: 9 },
  ];
  /** The PokéVial puzzle (rrdata's trial solutions: wins whatever the Shedinja do): who to enter, by their places in the
   *  menu, and what each does. Skarmory lays Spikes and makes room for Gible, whose Iron Barbs and the Spikes take five;
   *  Fletchling's Brave Bird takes the last. */
  /** (v168) The Move Relearner's, in Cerulean City (the line from the same solutions, as rules: 9 of 10 tries win, a bad
   *  roll loses, and it can be tried again for nothing): Buneary leads and
   *  hands Fletchling its health back, Phanpy takes Pikachu. By species, the moves by number. */
  const CP_TUTOR = { pick: [5, 1, 0], BUN: 480, FLE: 769, PHA: 231, FAKE: 252, WISH: 470, PUNCH: 371, BIRD: 361, QUAKE: 89, ARON: 382, PIKA: 1091, TIMBURR: 585 };
  const CP_PUZZLE = { pick: [1, 2, 5], SPIKES: { s: 227, id: 191 }, BARBS: { s: 496, id: 317 }, LAST: { s: 769, id: 361 } };
  /** The fights on the way (bosses by their place in the list): where each is, and who to talk to, or where to step (at)
   *  to start it (neither: they stop you). refill: a Pokémon Center is next door, so it goes in with the PokéVial full.
   *  (v160) The rival and the Nugget Bridge stand before Bill, whose ticket opens the way south and the S.S. Anne. (v162) Misty
   *  after the catches down there (only Cut needs her badge), and Lt. Surge after Route 9's two, who stand in the way to the
   *  grass there, Route 10 and Rock Tunnel. `set`: the rival's three teams, by the starter he took. `with`: who fights beside them. `two`: one of two teams (the League). `do`: something to get done rather than a fight, by
   *  the flags it sets (all of `done`); do(w) gives the next thing to do in it. Bugsy and Whitney can be walked around. */
  const CP_VICTORY = [393, 403, 394, 404];   // Victory Road 3F, in the order you come past them
  const CP_FIGHTS = [{ bi: 3, to: CPM.PEWTER, from: CPM.FOREST }, { bi: 4, to: CPM.PEWTER, from: CPM.FOREST }, { bi: 5, to: CPM.MUSEUM, id: 6, refill: true }, { bi: 6, to: CPM.GYM, id: 1, refill: true },
    { bi: 7, to: CPM.ROUTE3, id: 4, refill: true }, { bi: 8, to: CPM.MOONB2, at: [14, 11], refill: true }, { bi: 9, to: CPM.MOONB2, at: [5, 7] },
    { bi: 10, set: true, to: CPM.CERULEAN, at: [23, 6], refill: true }, { bi: 13, to: CPM.ROUTE24, id: 6, refill: true }, { bi: 14, to: CPM.ROUTE24, id: 5 }, { bi: 15, to: CPM.ROUTE24, id: 4 }, { bi: 16, to: CPM.ROUTE24, id: 3 }, { bi: 17, to: CPM.ROUTE24, id: 2 }, { bi: 18, to: CPM.ROUTE24, at: [11, 15] },
    { do: cpBill, done: [CPF.TICKET] }, { bi: 22, to: CPM.CERULEAN, at: [33, 7], refill: true }, { bi: 23, to: CPM.ROUTE6, id: 6 }, { bi: 21, to: CPM.GYM2, id: 3, refill: true },
    { bi: 24, with: 25, to: CPM.ANNE1, id: 3, refill: true }, { bi: 27, with: 26, to: CPM.ANNE2, id: 3 }, { bi: 28, to: CPM.ANNE2, at: [31, 7], refill: true }, { do: cpCaptain, done: [CPF.CUT] },
    { bi: 32, to: CPM.ROUTE9, id: 1, refill: true }, { bi: 33, to: CPM.ROUTE9, id: 8 },
    { bi: 30, to: CPM.GYM3, id: 5, refill: true }, { do: cpSwitches, done: CPF.SWITCH }, { bi: 31, to: CPM.GYM3, id: 1, refill: true }, { bi: 34, to: CPM.TUNNEL, id: 1, refill: true }, { bi: 35, to: CPM.ROUTE10, id: 3 }, { bi: 36, to: CPM.ROUTE8, id: 9, refill: true },
    { bi: 37, to: CPM.GYM4, id: 8, refill: true }, { bi: 38, to: CPM.GYM4, id: 7, refill: true },
    // Team Rocket's Hideout under the Game Corner (the poster, the Lift Key from a Grunt on B4F, the Silph Scope), then the
    // Pokémon Tower: Ruth on 5F, Marowak's ghost on the stairs of 6F, the three Grunts and Mr. Fuji. (v165) `meet`: who stops
    // you on the way to something: planned for like the rest, one after the other, before it walks on
    { bi: 40, to: CPM.CORNER, id: 11, refill: true }, { do: cpPoster, done: [CPF.POSTER] }, { do: cpLiftKey, done: [CPF.LIFT] },
    { bi: 41, to: CPM.HIDEB4, id: 6, refill: true }, { bi: 42, to: CPM.HIDEB4, id: 5 }, { bi: 43, to: CPM.HIDEB4, id: 1, refill: true }, { do: cpScope, item: CPI.SCOPE },
    { bi: 44, to: CPM.TOWER5, id: 1, refill: true }, { do: cpGhost, meet: ['tower-marowak'], refill: true, past: 45, done: w => w.vars[CPV.GHOST] >= 1 }, { bi: 45, to: CPM.TOWER7, id: 2, refill: true }, { bi: 46, to: CPM.TOWER7, id: 3 }, { bi: 47, to: CPM.TOWER7, id: 4 }, { do: cpFuji, done: [CPF.FUJI, CPF.FLUTE] },
    // the Tea lets you past Saffron's guards; Silph Co. by its lift: the Card Key on 5F, the rival by 7F's far corner, and
    // from there the tile up to 11F, Archer and Ariana (with Brendan) and Giovanni
    { do: cpTea, done: [CPF.TEA] }, { do: cpCard, done: [CPF.CARD] }, { bi: 69, set: true, to: CPM.SILPH7, at: [2, 5], refill: true },
    { bi: 72, with: 73, to: CPM.SILPH11, at: [2, 12], refill: true }, { bi: 74, to: CPM.SILPH11, at: [5, 15], refill: true }, { bi: 76, to: CPM.GYM6, id: 7, refill: true },
    // Fuchsia's Gym opens once Lt. Surge, Misty and Brock have been beaten again. Snorlax on Route 12, Brendan before the
    // Safari Zone, Koga, then Surf from the Secret House and Strength from the Warden (his teeth lie in the Safari Zone)
    { bi: 80, to: CPM.GYM3, id: 1, refill: true }, { bi: 79, to: CPM.GYM2, id: 3, refill: true }, { bi: 78, to: CPM.GYM, id: 1, refill: true }, { do: cpSnorlax, done: [CPF.SNORLAX] },
    { bi: 85, to: CPM.FUCHSIA, at: [24, 6], refill: true, meet: [285, 477, 233, 300, 467, 466, 268, 301, 195, 302] }, { bi: 86, to: CPM.GYM5, id: 1, refill: true }, { bi: 87, to: CPM.GYM5, id: 7, refill: true }, { do: cpSafari, done: [CPF.TEETH, CPF.SURF] }, { do: cpWarden, done: [CPF.STRENGTH] },
    // Cinnabar Island: May before the Mansion, its Secret Key, the Gym's quiz doors, Blaine
    { bi: 92, to: CPM.CINNABAR, at: [8, 4], refill: true }, { do: cpMansion, meet: [219], done: w => w.flags[CPF.SECRET] && !(w.me.g === CPM.MANSIONB[0] && w.me.n === CPM.MANSIONB[1]) }, { do: cpQuiz, done: CPF.QUIZ }, { bi: 98, to: CPM.GYM7, id: 5, refill: true }, { bi: 99, to: CPM.GYM7, id: 6 }, { bi: 100, to: CPM.GYM7, id: 7 }, { bi: 101, to: CPM.GYM7, id: 8, refill: true },
    // what happened at Viridian's Gym door sends you to Cerulean Cave; past Giovanni there Clair is in that Gym
    { do: cpGymDoor, done: [CPF.CAVE] }, { bi: 103, to: CPM.CAVE1, id: 13, refill: true }, { bi: 102, to: CPM.CAVE2, id: 14 }, { bi: 104, with: 105, to: CPM.CAVE1, at: [3, 6] }, { bi: 106, to: CPM.CAVE3, at: [7, 15] }, { bi: 109, to: CPM.GYM8, id: 8, refill: true },
    // the way to the League: the rival on Route 22, Brendan before Victory Road, its boulders on their switches (the game puts
    // them back when you leave: `past` that fight they don't matter)
    { bi: 110, set: true, to: CPM.ROUTE22, at: [33, 5], refill: true }, { bi: 113, to: CPM.ROUTE23, at: [5, 29] },
    { do: cpRock1, past: 120, done: w => w.vars[CPV.ROCK1] === 100 }, { bi: 114, to: CPM.VICTORY1, id: 2, cave: true }, { bi: 115, to: CPM.VICTORY1, id: 1, cave: true }, { do: cpRock2, past: 120, done: w => w.vars[CPV.ROCK2] === 100 }, { do: cpRock3, meet: CP_VICTORY, past: 120, done: w => w.vars[CPV.ROCK3] === 100 },
    { do: cpHole, meet: CP_VICTORY, past: 120, done: w => !w.flags[CPF.HOLE] }, { do: cpRock4, meet: CP_VICTORY, past: 120, done: w => w.vars[CPV.ROCK4] === 100 }, { bi: 120, to: CPM.VICTORY3, id: 11, cave: true },
    // the Elite Four, each with two teams (which one is settled as you come into the League), and the Champion
    { bi: 121, two: true, to: CPM.LORELEI, id: 1, refill: true }, { bi: 123, two: true, to: CPM.BRUNO, id: 1 }, { bi: 125, two: true, to: CPM.AGATHA, id: 1 }, { bi: 127, two: true, to: CPM.LANCE, id: 1 }, { bi: 129, set: true, to: CPM.CHAMPION }];
  // to someone, or to a tile with something on it, from any map (some maps are in two parts: "to the map" isn't enough)
  const cpTalkTo = ([g, n], id) => ({ kind: 'talk', g, n, id }), cpLookAt = ([g, n], x, y, south) => ({ kind: 'look', g, n, x, y, south });
  function cpSnorlax() { return ['Waking Snorlax on Route 12 with the Poké Flute…', cpLookAt(CPM.ROUTE12, 14, 70)]; }
  function cpSafari(w) {
    return !w.flags[CPF.TEETH] ? ['The Safari Zone: the Warden’s Gold Teeth…', cpTalkTo(CPM.SAFARI3, 1)] : ['The Safari Zone: Surf, from the Secret House…', cpTalkTo(CPM.SECRET, 1)];
  }
  function cpWarden() { return ['Strength, from the Safari Warden…', cpTalkTo(CPM.WARDEN, 1)]; }
  /** The Pokémon Mansion's switches all turn the same doors over. In with them as the building starts: the one on 3F, the
   *  drop to 1F, the two in the basement in turn, and the key; out again the same two. */
  function cpMansion(w, at) {
    const say = w.flags[CPF.SECRET] ? 'Out of the Pokémon Mansion…' : 'Finding the Secret Key in the Pokémon Mansion…', on = w.flags[CPF.MANSION], press = (x, y, map) => [say, cpLookAt(map || CPM.MANSIONB, x, y, true)];
    if (at(CPM.MANSIONB)) {
      const far = w.me.y < 14 || w.me.x < 12 && w.me.y < 23 || w.me.x > 30 && w.me.y < 20;   // past the first door; (v164) with the rooms west and east of there, where it goes for a TM
      if (w.flags[CPF.SECRET]) return on ? (far ? press(27, 5) : [say, cpGo(CPM.CINNABAR)]) : press(24, 29);
      return on ? (far ? [say, { kind: 'talk', id: 6 }] : press(24, 29)) : press(27, 5);
    }
    if (!on) return press(12, 5, CPM.MANSION3);
    if (CP.did && CP.did.why === 'noway') return press(2, 16, CPM.MANSION2);   // turned over, but on the wrong side of the doors
    return [say, cpGo(CPM.MANSIONB)];
  }
  /** The first three doors of Cinnabar's Gym open for a quiz (cpAnswers has the answers), the last three for a win (v167: their
   *  quizzes are in the ROM, but no sign for them can be read from inside the rooms: tried in the game). */
  function cpQuiz(w) {
    const i = CPF.QUIZ.findIndex(f => !w.flags[f]), [x, y] = [[22, 10], [15, 2], [13, 10]][i];
    return [`Cinnabar Gym’s quiz, door ${i + 1}…`, cpLookAt(CPM.GYM7, x, y, true)];
  }
  /** Every fight on the list: the boss and the game's flag for that trainer. */
  const cpFoes = () => CP_FIGHTS.filter(f => f.bi != null).flatMap(f => (f.set ? [0, 1, 2] : f.two ? [0, 1] : [0]).map(k => f.bi + k)).concat(CP_FIGHTS.flatMap(f => f.meet || []).map(cpMeets).filter(b => b && !b.scripted).map(b => b.i)).filter((i, k, a) => a.indexOf(i) === k).map(i => [i, 0x500 + D.bosses[i].id]);
  /** (v165) The fight a `meet` names, by the game's number for the trainer; and the next one still ahead on the way to f
   *  (none once it's on the map f is on: whoever is left was walked past). */
  const cpMeets = id => D.bosses.find(b => b.id === id && (!b.route || b.scripted)) || null;
  const cpBeat = b => (b.route || b.scripted ? (S.run.tr || {})[b.id] === 'won' : S.run.beaten.includes(b.i));
  function cpNextMeet(f, at) {
    if (f.to && at(f.to)) return null;
    const m = (f.meet || []).map(cpMeets).find(b => b && !cpBeat(b)), x = cpLearnt(cpLeg(f), f.to);
    return x && !(m && x.past.includes(m.id)) ? x.b : m || null;   // (v166) whoever that run met first comes first
  }
  /** (v166) What it's on its way to, as the lessons name it; and the next one there who cost an earlier run Pokémon without
   *  a plan (learn.js lrnMeets). Not those on the map of the fight itself: there it's set up for that fight. */
  const cpLeg = f => (f.area ? 'c:' + f.area : f.do ? 'd:' + f.do.name : 'b:' + f.bi);
  const cpLearnt = (leg, to) => lrnMeets(leg).find(x => !cpBeat(x.b) && !(to && x.map === to[0] + '.' + to[1])) || null;
  /** Marowak's ghost stands on the stairs up to 7F: the way there starts it. */
  function cpGhost() { return ['Up the Pokémon Tower, to the ghost on the stairs…', cpGo(CPM.TOWER7)]; }
  function cpGymDoor() { return ['To Viridian City’s Gym…', cpGo(CPM.VIRIDIAN, { x: 39, y: 10 })]; }
  /** A boulder on to its switch: Strength first (it lasts until you leave the map). */
  const cpPush = (w, at, say, map, id, x, y) => [say, at(map) && w.flags[CPF.PUSH] ? { kind: 'push', id, x, y } : cpTalkTo(map, id)];
  function cpRock1(w, at) { return cpPush(w, at, 'Victory Road: a boulder on to its switch…', CPM.VICTORY1, 5, 20, 16); }
  function cpRock2(w, at) { return cpPush(w, at, 'Victory Road 2F: a boulder on to its switch…', CPM.VICTORY2, 11, 2, 19); }
  function cpRock3(w, at) { return cpPush(w, at, 'Victory Road 3F: a boulder on to its switch…', CPM.VICTORY3, 10, 7, 7); }
  function cpHole(w, at) { return cpPush(w, at, 'Victory Road 3F: a boulder down the hole…', CPM.VICTORY3, 8, 34, 18); }
  function cpRock4(w, at) {
    if (!at(CPM.VICTORY2) || (CP.did && CP.did.why === 'noway')) return ['Down the hole after the boulder…', cpGo(CPM.VICTORY2, { x: 34, y: 19 })];
    return cpPush(w, at, 'Victory Road 2F: the last boulder on to its switch…', CPM.VICTORY2, 12, 14, 19);
  }
  function cpPoster(w, at) { return at(CPM.CORNER) ? ['Looking behind the poster…', { kind: 'look', x: 11, y: 1 }] : ['To the Game Corner…', cpGo(CPM.CORNER)]; }
  function cpLiftKey(w, at) {
    if (!at(CPM.HIDEB4)) return ['Down into the Rocket Hideout, for the Lift Key…', cpGo(CPM.HIDEB4)];
    return w.flags[CPF.KEYMAN] ? ['Taking the Lift Key…', { kind: 'talk', id: 4 }] : ['The Grunt with the Lift Key…', { kind: 'talk', id: 3 }];
  }
  function cpScope(w, at) { return at(CPM.HIDEB4) ? ['Taking the Silph Scope…', { kind: 'talk', id: 2 }] : ['Back for the Silph Scope…', cpGo(CPM.HIDEB4)]; }
  function cpFuji(w, at) {
    if (w.flags[CPF.FUJI]) return at(CPM.FUJI) ? ['Getting the Poké Flute from Mr. Fuji…', { kind: 'talk', id: 1 }] : ['To Mr. Fuji’s house…', cpGo(CPM.FUJI)];
    return at(CPM.TOWER7) ? ['Talking to Mr. Fuji…', { kind: 'talk', id: 1 }] : ['To Mr. Fuji, at the top of the tower…', cpGo(CPM.TOWER7)];
  }
  function cpTea(w, at) { return at(CPM.MANSION9) ? ['Getting the Tea…', { kind: 'talk', id: 4 }] : ['To Celadon Mansion, for the Tea…', cpGo(CPM.MANSION9)]; }
  function cpCard(w, at) { return at(CPM.SILPH5) ? ['Taking the Card Key…', { kind: 'talk', id: 8 }] : ['Into Silph Co., for the Card Key…', cpGo(CPM.SILPH5)]; }
  /** Bill: into the teleporter with him, the computer, and he hands over the S.S. Ticket. */
  function cpBill(w, at) {
    if (!at(CPM.COTTAGE)) return ['To Bill’s cottage…', cpGo(CPM.COTTAGE)];
    if (w.flags[CPF.CELLS]) return ['Getting the S.S. Ticket from Bill…', { kind: 'talk', id: 1 }];
    return w.flags[CPF.BILL] ? ['Running Bill’s teleporter…', { kind: 'look', x: 4, y: 5 }] : ['Helping Bill…', { kind: 'talk', id: 2 }];
  }
  function cpCaptain(w, at) { return at(CPM.CAPTAIN) ? ['Getting Cut from the Captain…', { kind: 'talk', id: 1 }] : ['To the Captain, for Cut…', cpGo(CPM.CAPTAIN)]; }
  /** Lt. Surge's door: its two switches are always under the same two cans. */
  function cpSwitches(w, at) {
    if (!at(CPM.GYM3)) return ['To Lt. Surge’s Gym…', cpGo(CPM.GYM3)];
    return ['Opening Lt. Surge’s door…', w.flags[CPF.SWITCH[0]] ? { kind: 'look', x: 1, y: 10 } : { kind: 'look', x: 9, y: 14 }];
  }
  /** How far it plays: this badge, and the names of the ends it can have. */
  const CP_LAST = { result: 'champion', name: 'the Champion' };
  /** The badges a run can end at: the leader's place in the list, the end's name in the run list, and theirs. */
  const CP_WINS = [[129, 'champion', 'the Champion'], [130, 'champion', 'the Champion'], [131, 'champion', 'the Champion'], [109, 'clair', 'Clair'], [101, 'blaine', 'Blaine'], [87, 'koga', 'Koga'], [76, 'sabrina', 'Sabrina'], [38, 'erika', 'Erika'], [31, 'surge', 'Lt. Surge'], [21, 'misty', 'Misty'], [6, 'brock', 'Brock']];
  const cpWon = () => (CP_WINS.find(x => S.run.beaten.includes(x[0])) || [])[1] || null;
  const cpGo = ([g, n], more) => Object.assign({ kind: 'go', g, n }, more || {});

  // ---------------- on, off, and what the line above the game says ----------------
  function cpPaint() {
    const el = document.getElementById('cp-bar'); if (!el) return;
    const game = !!(PLAY && PLAY.inGame), panel = document.querySelector('#play .nx-panel'), home = document.querySelector('.nx-wrap');
    // with the game up the line is the first thing in the Coach's panel (the page's top is out of the way then)
    if (game && panel && el.parentNode !== panel) panel.prepend(el); else if (!game && home && el.parentNode !== home) home.insertBefore(el, document.getElementById('play'));
    const btn = CP.on ? '<button class="btn small" data-cp="stop">Stop</button>'
      : (CP.over || S.run.cpOver) && cpFurther() ? `<button class="btn small primary" data-cp="go">On to ${CP_LAST.name}</button><button class="btn small" data-cp="new">New run</button>`
      : CP.over || S.run.cpOver ? '<button class="btn small primary" data-cp="again">New run</button>'
      : game || S.roster.length ? '<button class="btn small primary" data-cp="go">Carry on</button><button class="btn small" data-cp="new">New run</button>'
      : '<button class="btn small primary" data-cp="go">Coach plays</button>';
    const html = CP.ask && !CP.on ? `<span class="cp-say">End run ${S.run.no || 1} and start a new one?<small>It goes on the list of the Coach’s runs, and its save is replaced.</small></span><button class="btn small primary" data-cp="again">New run</button><button class="btn small" data-cp="keep">Keep this run</button>`
      : `<span class="cp-say">${CP.on ? '🤖 ' : ''}${esc(CP.say || `The Coach plays a new game by itself, up to ${CP_LAST.name}. Any button takes over.`)}${CP.why ? `<small>${esc(CP.why)}</small>` : ''}</span>${btn}${CP.on ? '' : `<button class="btn small ghost" data-go="runs">Its runs${S.history.length ? ` (${S.history.length})` : ''}</button>`}${CP.on || game ? '' : '<a class="btn small ghost" href="index.html">Back</a>'}`;
    if (el.innerHTML !== html && CP.html !== html) { CP.html = html; el.innerHTML = html; }
  }
  function cpSay(say, why) { if (say !== CP.say) { CP.log.push([Date.now(), say]); if (CP.log.length > 200) CP.log.shift(); } CP.say = say; CP.why = why || null; cpPaint(); }
  function cpStop(say, why, over) {
    CP.on = false; CP.busy = 0; CP.over = !!over;
    if (over) { S.run.cpOver = true; cpKeep(cpWon() === CP_LAST.result ? CP_LAST.result : 'wipe'); store.saveRun(); }
    if (CP.timer) { clearInterval(CP.timer); CP.timer = 0; }
    if (PLAY) PLAY.hands(null);
    cpSay(say, why);
  }
  /** This run onto the Coach's own list (S.history on this page, kept in this browser apart from yours), once: how it
   *  ended, its starter, team, catches and who fell, and how long the Coach played. The last 60 are kept. */
  function cpKeep(result) {
    const r = runSummary(), no = S.run.no || 1, was = S.history.find(h => h.id === S.run.cpKept), more = S.run.cpMore, L = GL.last, st = S.run.cpStarter || S.run.starter || (S.roster.find(m => /starter/i.test(m.met || '')) || {}).s || null;
    const h = { id: was ? was.id : uid(), no, result: was && !more ? was.result : result, endedAt: was && !more ? was.endedAt : result === 'wipe' && L && L.result === 'lost' ? (L.t && L.t.b ? L.t.b.n : 'a wild Pokémon') : '', notes: '', starter: st,
      started: S.run.started || (S.roster.length ? Math.min(...S.roster.map(m => m.ord || Date.now())) : Date.now()), ended: was && !more ? was.ended : Date.now(), mins: Math.round((S.run.cpMs || 0) / 60000),
      progress: { milestones: r.milestones, cap: r.cap, beaten: r.beaten, lastBeaten: r.lastBeaten, brock: S.run.beaten.includes(6) }, mode: r.mode, enc: { caught: r.caught, missed: r.missed, areas: r.areas },
      encList: Object.entries(S.run.enc || {}).filter(([, e]) => e).map(([area, e]) => ({ area, r: e.r || null, s: e.s != null ? e.s : null })),
      team: S.roster.map(m => ({ s: m.s, lv: m.lv, nick: m.nick || '', box: m.box, met: m.met || '', died: m.died || null })) };
    S.history = [h].concat(S.history.filter(x => x.id !== h.id)).slice(0, 60);
    S.run.cpKept = h.id; S.run.cpMore = false; if (!was || more) lrnKeepOwn(h); arcRun(h); store.saveLocal();
    if (st) cpUsed([...new Set(cpUsed().concat(st))]);
  }
  /** (v157) A run that stopped because it had got as far as the Coach played then (Brock), with more to play now. */
  const cpFurther = () => { const h = S.run.cpOver && S.history.find(x => x.id === S.run.cpKept); return !!(h && h.result !== CP_LAST.result && CP_WINS.some(x => x[1] === h.result)); };
  /** You pressed a button: the controls are yours. */
  function cpKeys() { if (CP.on) cpStop('You have the controls.', 'Carry on lets the Coach go on from here.'); }
  async function cpStart(fresh) {
    if (CP.on || CP.opening) return;
    if (!ensurePlay() || !store.ready) { cpSay('One moment…'); setTimeout(() => cpStart(fresh), 500); return; }   // the page is still opening
    if (!fresh && cpFurther()) { S.run.cpOver = false; S.run.cpMore = true; store.saveRun(); }   // (v157) one that ended at an earlier badge goes on from there
    if (S.run.cpOver || (!PLAY.inGame && !S.roster.length)) fresh = true;   // nothing to carry on: a new game, with a run of its own
    if (fresh) { CP.opening = true; cpSay('One moment…'); try { await Promise.race([lrnSync(), new Promise(r => setTimeout(r, 4000))]); } finally { CP.opening = false; } cpFresh(); }   // (v166) with what its runs on your other devices taught, if the account answers
    else if (!ARC.back) { CP.opening = true; cpSay('One moment…'); try { await Promise.race([arcBack(), new Promise(r => setTimeout(r, 8000))]); } catch (e) { /* as it is here */ } finally { CP.opening = false; } }   // (v176) the record here can be behind the account's
    if (fresh || !PLAY.inGame) { if (!(await PLAY.playsStart(fresh))) { cpSay('Pick your game file first.'); return; } }
    Object.assign(CP, { on: true, over: false, busy: 0, thinking: false, last: '', why: null });
    CP.tries.clear(); CP.skip.clear(); CP.ask = false;
    lrnCatchUp();   // (v166) runs from before it learned
    for (const k of lrnSnags()) CP.skip.add(k);   // (v154) what failed in its last two runs
    PLAY.hands({ kind: 'wait', n: 1 });   // the game thread knows the Coach has the controls (battle messages go by faster)
    cpSay('Starting…');
    if (!CP.timer) CP.timer = setInterval(cpTick, 250);
  }
  /** A new run of the Coach's own. Its last three runs' logs and plans stay in this browser; older ones go, so they can't
   *  fill the storage your own page uses too. */
  function cpFresh() {
    if (S.roster.length) cpKeep(cpWon() === CP_LAST.result ? CP_LAST.result : S.run.cpOver ? 'wipe' : 'quit');   // the run before goes on the list, if it isn't there
    try {
      const old = (S.run.no || 0) - 2, mine = new RegExp(`^${LS_KEY}:(?:runlog:run-|plans:)(\\d+)`);
      for (const k of Object.keys(localStorage)) { const m = mine.exec(k); if (m && +m[1] < old) localStorage.removeItem(k); }
    } catch (e) { /* storage blocked */ }
    const no = S.roster.length || S.history.length ? Math.max(S.run.no || 0, ...S.history.map(h => h.no || 0)) + 1 : 1;
    S.roster = []; const off = S.run.memo && S.run.memo.lrnOff; S.run = newRun(no, { mode: 'normal', memo: off ? { v: 1, habits: {}, at: {}, seeded: true, lrnOff: off } : null });
    S.plans = {}; S.planBoss = null;
    S.run.started = Date.now(); ARC.back = true;
    S.run.skipped = [0];   // the rival's early battle on Route 22 can be walked around
    syncMode();   // Normal's teams and level caps (the page may have opened on the other difficulty)
    CP.hunts = {}; CP.healed = 0; CP.stocked = false; CP.noFly = false; CP.flights = 0; CP.back = null;
    CP.evo = null; CP.evoAt = null; GL.lvlHold = null;
    CP.setups = new Map(); CP.lvlSkip = null;   // (v155) kept from the runs before, the third run on had no set-ups: no items, and nobody out of the box for the fallen
    store.saveRun();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cp]'); if (!b) return;
    const ask = b.dataset.cp === 'new'; CP.ask = ask;   // one question first, so a slip doesn't end a run
    if (ask || b.dataset.cp === 'keep') { cpPaint(); return; }
    if (b.dataset.cp === 'stop') { pilotStop(null); candyStop(); setupStop(); cpStop('Stopped.', 'Carry on lets the Coach go on from here.'); }
    else cpStart(b.dataset.cp === 'again');
  });

  // ---------------- one thing at a time ----------------
  const cpBusy = () => !!(GL.candy || GL.candyClosing || GL.setup || GL.setupLvl || GL.lvl || (S.planning && CP.planning));
  /** The game thread's answer to a goal of the hands. */
  function cpHands(m) {
    if (!CP.on || m.id !== CP.busy) return;
    CP.busy = 0; CP.did = m;
    if (m.why === 'you') { cpKeys(); return; }
    if (m.ok) CP.waylaid = 0;
    if (m.why === 'fly') { cpFly(m.to); return; }
    if (CP.shop && m.ok && m.why === 'talked') { CP.soft = null; cpUse(CP.shop); return; }   // (v164) at the counter: buy and sell
    if (cpSentBack(m)) return;
    if (CP.soft) {   // something it can do without: left out after a few tries
      const k = CP.soft; CP.soft = null;
      if (m.why === 'lift' && cpExtra('lift:' + k, 12)) { CP.tries.set('x:' + k, (CP.tries.get('x:' + k) || 1) - 1); CP.floor = m.row; cpDo(CP.say, { kind: 'look', x: m.panel[0], y: m.panel[1] }); return; }   // (v172) by a lift: its panel, as below
      if (m.why === 'script' && (CP.waylaid = (CP.waylaid || 0) + 1) < 60) CP.tries.set('x:' + k, (CP.tries.get('x:' + k) || 1) - 1);   // a wild Pokémon on the way: not its fault
      if (m.why === 'ask' || m.why === 'menu' || m.why === 'typing') { CP.skip.add(k); PLAY.hands({ kind: 'press', key: 'B' }); }
      return;
    }
    // (v160) another trainer or a wild Pokémon on the way to someone: not that try's fault
    if (m.why === 'script' && CP.talk && (CP.waylaid = (CP.waylaid || 0) + 1) < 200) CP.tries.set(CP.talk, Math.max(0, (CP.tries.get(CP.talk) || 0) - 1));
    if (m.why === 'lift') { CP.floor = m.row; if (!cpTried('lift:' + m.row, 12, 'The lift didn’t go there.')) cpDo(CP.say, { kind: 'look', x: m.panel[0], y: m.panel[1] }); return; }   // (v160) its panel: the menu that opens gets that line (cpAnswers)
    if (m.why === 'ask' || m.why === 'menu' || m.why === 'typing') { cpStop('The Coach is stuck: the game asked something it has no answer for.', m.q || m.why); return; }
    if (!m.ok && !['script', 'stopped', 'replaced'].includes(m.why)) cpTried('hands:' + m.why + ':' + CP.last, m.why === 'nobody' ? 20 : m.why === 'slow' ? 12 : 4, `It couldn’t get there (${m.why}).`);
  }
  /** (v163) The way there is quicker by the Poké Rider: to that town, and the same goal again from there. It doesn't count
   *  as a try. After three times that didn't fly, it walks for the rest of the session. */
  function cpFly(to) {
    if (CP.soft) { const k = 'x:' + CP.soft; CP.soft = null; CP.tries.set(k, Math.max(0, (CP.tries.get(k) || 0) - 1)); }
    if (CP.talk) CP.tries.set(CP.talk, Math.max(0, (CP.tries.get(CP.talk) || 0) - 1));
    CP.back = null; CP.flying = true;
    cpSay(`Flying to ${to.name}…`); cpUse({ kind: 'use', id: CPI.RIDER, pocket: 1, fly: to });
  }
  /** (v163) Something on the way sends it back to the same spot every time (nothing the hands call a failure), or there is
   *  no way to a catch: a catch is left out, anything else stops the run and says so. true when it did either. */
  function cpSentBack(m) {
    const area = CP.catching, at = m.at ? [m.at.g, m.at.n, m.at.x, m.at.y].join() : '';
    if (m.ok || !['script', 'noway', 'blocked'].includes(m.why) || (m.why === 'script' && !at)) { if (m.ok) CP.back = null; return false; }
    const key = CP.last + '|' + m.why + '|' + at; CP.back = CP.back && CP.back.key === key ? { key, n: CP.back.n + 1 } : { key, n: 1 };
    if (area && CP.back.n >= 3) { CP.hunts[area] = 99; CP.back = null; cpSay(`No way to a catch in ${area} any more: on without it…`); return true; }
    if (CP.soft && m.why === 'script' && CP.back.n >= 6) { CP.skip.add(CP.soft); CP.soft = null; CP.back = null; return true; }
    if (!area && m.why === 'script' && CP.back.n >= 12 && !/"hunt"|"pace"/.test(CP.last)) { cpTried('back:' + key, 0, 'Something there sends it back every time.'); return true; }
    return false;
  }
  /** The same thing again and again without getting anywhere: stop and say where. */
  function cpTried(key, max, why) {
    const n = (CP.tries.get(key) || 0) + 1; CP.tries.set(key, n);
    if (n <= max) return false;
    const st = GL.st;
    cpStop(`The Coach is stuck${GL.area ? ` (${GL.area})` : ''}: ${CP.say.replace(/…$/, '')}.`, `${why || 'Trying again didn’t help.'}${st ? ` Map ${st.g}.${st.n}.` : ''}`);
    return true;
  }
  function cpDo(say, goal) {
    CP.last = JSON.stringify([goal.kind, goal.g, goal.n, goal.x, goal.y, goal.id]);
    CP.soft = null; CP.catching = null; CP.shop = null; cpSay(say);
    if (!CP.noFly && ['go', 'talk', 'look'].includes(goal.kind)) goal = Object.assign({}, goal, { opts: Object.assign({ fly: true }, goal.opts) });   // (v163)
    CP.busy = PLAY.hands(goal) || 0;
    CP.busyAt = Date.now();
  }
  async function cpTick() {
    const now = Date.now(), gone = now - (CP.tickAt || now); CP.tickAt = now;
    if (CP.on && !document.hidden && gone < 60000) S.run.cpMs = (S.run.cpMs || 0) + gone;   // how long it has played (saved with the run)
    if (!CP.on || CP.thinking || document.hidden) return;
    CP.thinking = true;
    try { await cpStep(); } catch (e) { cpStop('The Coach hit a snag in its own steps.', String(e && e.message || e).slice(0, 160)); if (typeof console !== 'undefined') console.warn('coach plays', e); }
    finally { CP.thinking = false; }
  }
  async function cpStep() {
    if (!PLAY || !PLAY.inGame) { cpStop('The game stopped.', null); return; }
    const L = GL.last;
    if (L && L.result === 'lost' && !L.trial && L.at !== CP.lostAt && S.run.balls) {
      CP.lostAt = L.at; GL.ask = null;
      cpStop(`The run is over: lost to ${L.t && L.t.b ? L.t.b.n : 'a wild Pokémon'}.`, `${S.roster.length} caught, ${S.roster.filter(m => m.box === 'dead').length} fainted.`, true); return;
    }
    if (!GL.battle && cpWon() === CP_LAST.result) { cpStop('The Coach beat the Champion!', cpTally(), true); return; }   // before the credits
    if (GL.battle) { CP.busy = 0; cpBattle(); return; }
    CP.wild = null;
    if (CP.busy || cpBusy()) return;
    S.run.lvlAsked = capNow();   // it levels by itself (cpDecide): no need to ask
    if (GL.ask && GL.ask.kind !== 'lost') GL.ask = null;
    const w = await PLAY.look({ flags: [CPF.GRIND, CPF.DEX, CPF.RUN, CPF.REPEL, CPF.REPEL_ON, CPF.VIAL, CPF.CLOCK, CPF.ROD, CPF.GLASSES, CPF.BALL, CPF.TICKET, CPF.VOUCHER, CPF.BIKE, CPF.RELEARN, CPF.CELLS, CPF.BILL, CPF.CUT, CPF.POSTER, CPF.LIFT, CPF.KEYMAN, CPF.FUJI, CPF.FLUTE, CPF.TEA, CPF.CARD, CPF.SNORLAX, CPF.HELIX, CPF.SURF, CPF.TEETH, CPF.STRENGTH, CPF.PUSH, CPF.MANSION, CPF.SECRET, CPF.CAVE, CPF.HOLE, CPF.CELADON, ...CP_EGGS.map(x => x[0]), CP_LABEGG.ERIKA, CP_LABEGG.GONE, CP_LAPRAS, ...CPF.QUIZ, ...CPF.SWITCH, ...CPF.FOSSIL, ...CPF.CODES.map(c => c[1]), ...cpFoes().map(x => x[1])], vars: Object.values(CPV), items: [[0, CPI.CANDY], [1, CPI.PARCEL], [0, CPI.REPEL], [1, CPI.SCOPE], [1, CPI.BIKE], [1, CPI.RIDER], [0, CPI.RED], [0, CPI.BLUE], [0, CPI.YELLOW], [0, CPI.GREEN], ...CP_SELL.concat(CP_STONES.map(x => x[0])).map(i => [0, i])], loot: cpNear() });
    if (!CP.on || !w || GL.battle || CP.busy || cpBusy()) return;
    const title = !GL.st || GL.st.phase === 'title' || !w.me;
    if (title || !w.me.free) { cpTalk(title); return; }
    CP.waits = 0; CP.w = w;
    // (v160) the game's own record of who's beaten counts, should the run's be a step behind (the page was closed in between)
    const won = cpFoes().filter(([i, f]) => w.flags[f] && !S.run.beaten.includes(i)).map(x => x[0]);
    if (!!w.flags[CPF.RELEARN] !== !!S.run.cpRelearn) { S.run.cpRelearn = !!w.flags[CPF.RELEARN]; store.saveRun(); }   // (v168)
    if (won.length) { S.run.beaten = [...new Set(S.run.beaten.concat(won))]; store.saveRun(); return; }
    cpDecide(w);
  }
  /** What to say to whoever is asking (the first line that fits; the row of the menu). */
  function cpAnswers() {
    const best = cpStarter(), gen = best ? best.gen : 1;
    return [['without any custom options', 1], ['option would you like to customize', [1, 3]], ['cheat code', 0],
      ['preference on which region', gen > 1 ? 0 : 1], ['instead of Kanto', Math.max(0, gen - 2)], ['nickname', 1], ['May I help you|anything else I can', 2],
      ['skill would you like', CP.skill == null ? 0 : CP.skill], ['time of day would you like', CP.clock || 0], ['floor do you want', CP.floor || 0],
      // the fossil trader's list (v162)
      ['Which fossil', CP.fossil || 0],
      // (v172) the egg seller: yes, then the Paldean Egg (its 42 do better against the run's big fights than the Wonder Egg's 257 to 338)
      ['egg sent to me', 0], ['Which one would you like', 1], ['Which Shard are you', CP.shard || 0],
      // Cinnabar Gym's quiz; Bill's boat trip can wait
      ['Caterpie evolves', 0], ['nine certified', 1], ['Poliwag evolves three', 1], ['One Island|Sevii Islands', 1],
      // the Nature Change man: his first service, yes, then the nature on his list
      ['free of charge', CP.nat ? 0 : 1], ['Which nature', CP.nat ? CP.nat.row : 20],
      // the aide's three questions, and the PokéVial puzzle: Start Battle, and again until the tries are used up
      ['night specific evolution', 1], ['night-time encounters start', 0], ['final version', 2],
      ['What would you like to do', 3], ['Should a move be (deleted|forgotten)|delete an older move|delete a move', 1], ['stop (trying to teach|learning)', 0],
      ['attempt this trial another time', (CP.tries.get(GL.st && GL.st.g === CPM.TUTOR[0] ? 'tutor' : 'puzzle') || 0) < 4 ? 0 : 1], ['.', 0]];
  }
  /** The game is talking (or it's the title and Oak's welcome): through it. */
  function cpTalk(title) {
    if (title && !CP.titleAt) CP.titleAt = Date.now();
    const tutor = GL.st && GL.st.g === CPM.TUTOR[0] && GL.st.n === CPM.TUTOR[1];
    cpDo(title ? 'Starting a new game…' : CP.say || 'Talking…', { kind: 'through', pick: tutor ? CP_TUTOR.pick : GL.st && [CPM.SILPH11, CPM.CAVE3].some(m => GL.st.g === m[0] && GL.st.n === m[1]) ? [0, 1, 2] : CP_PUZZLE.pick, one: CP.nat ? CP.nat.slot : null, answers: cpAnswers(), type: CP.type && CP.type.length ? CP.type : ['Coach', 'Terry'], limit: 60 * 300 });
    CP.type = null;
  }
  /** This run's starter: the best on the Coach's tier list (for this difficulty) that its runs haven't used yet; once all
   *  27 have had a run, round again. Settled at the start of the run and kept with it. */
  function cpStarter() {
    if (!TIERS || TIERS.error || !TIERS.starters) { loadTiers(); return null; }
    const all = TIERS.starters.slice().sort((a, b) => b.overall - a.overall), mine = S.run.cpStarter && all.find(x => x.s === S.run.cpStarter);
    if (mine) return mine;
    let used = cpUsed(); if (all.every(x => used.includes(x.s))) { used = []; cpUsed([]); }
    const pick = all.find(x => !used.includes(x.s));
    S.run.cpStarter = pick.s; store.saveRun();
    return pick;
  }
  /** The starters its runs have used since the last time round (kept in this browser). */
  function cpUsed(set) {
    try { if (set) localStorage.setItem(LS_KEY + ':starters', JSON.stringify(set)); return JSON.parse(localStorage.getItem(LS_KEY + ':starters') || '[]'); } catch (e) { return set || []; }
  }

  /** (v167) An area's encounter comes before its items: nothing is picked up on a map whose encounter is still to come (it's
   *  there again afterwards), nor anywhere while the one of the map it's on can be had now. */
  function cpCatchFirst(w, at) {
    if (!(GL.st.balls > 0)) return false;
    const L = w.loot, left = c => !(S.run.enc || {})[c[0]] && (CP.hunts[c[0]] || 0) < 30 && !(CP_GONE[c[0]] && CP_GONE[c[0]](w));
    return CP_CATCH.some(c => left(c) && (L && c[1][0] === L.g && c[1][1] === L.n || at(c[1]) && !(c[2] && !S.run.beaten.includes(c[2])) && !(c[1] === CPM.TOWER3 && !w.items[CPI.SCOPE]) && !(c[3] && !w.flags[CPF.ROD])));
  }

  /** (v168) What makes the rest of the run easier, as soon as the game allows and wherever a run already is: the Move Relearner's
   *  puzzle (Cerulean City, past Archer), the Bike Voucher from the Fan Club's chairman in Vermilion City (past Route 6's Jeff,
   *  who stands on the way), the Bicycle for it in Cerulean City, and the bike on the Select button. Not from inside a dungeon, nor past Victory Road's gate. */
  function cpErrands(w, at) {
    if (w.items[CPI.BIKE] > 0 && w.select !== CPI.BIKE && cpExtra('select', 4)) { cpSay('Putting the Bicycle on the Select button…'); cpUse({ kind: 'use', id: CPI.BIKE, pocket: 1, reg: true }); return true; }
    const B = S.run.beaten; if (w.me.g < 3 || CP_STAY.some(at) || B.includes(113) || cpCatchFirst(w, at)) return false;
    const to = (key, max, say, map, id) => { if (!cpExtra(key, max)) return false; cpDo(say, { kind: 'talk', g: map[0], n: map[1], id, limit: 60 * 300 }); CP.soft = key; return true; };
    if (B.includes(9) && !w.flags[CPF.RELEARN] && to('tutor', 10, 'The Move Relearner’s puzzle, in Cerulean City…', CPM.TUTOR, 2)) return true;
    if (w.flags[CPF.BIKE]) return false;
    if (w.flags[CPF.VOUCHER]) return to('bike', 10, 'The Bike Voucher for a Bicycle, in Cerulean City…', CPM.BIKESHOP, 1);
    return w.flags[CPF.TICKET] && B.includes(23) && to('voucher', 10, 'The Bike Voucher, from Vermilion’s Fan Club…', CPM.FANCLUB, 1);
  }

  /** (v172) Eggs. One hatches within 20 to 40 steps, at level 1, as the encounter of the place it hatches in, and never in
   *  the PC. So it waits there and hatches where nothing wild lives (CP_NEST, in the order they open): one more Pokémon for
   *  the run, and no area's own encounter given up for it. Cerulean City keeps its fishing: the Underground Path opens just
   *  after. Who has eggs: someone in Cerulean and in Vermilion City (and Pewter City) sells one, once, for $5,000 [flag once
   *  sold, map, who]; the collector in Celadon Mansion gives a starter's egg for a Red, Blue or Green Shard, as often as you
   *  like; and once Erika is beaten there's one for nothing in Celadon's Pokémon Center. */
  const CP_EGGS = [[0x97E, [7, 2], 2], [0x97F, CPM.VERMILION, 9]], EGG_PRICE = 5000, CP_COLLECTOR = [10, 7], CP_LABEGG = { ERIKA: 0x823, GONE: 0x1043 }, CP_LAPRAS = 0x246;
  /** The collector's shards, in the order of his list, and the nine starters each stands for. */
  const CP_STARTERS = [[CPI.RED, [155, 443, 551, 761, 1105, 942, 4, 924, 280]], [CPI.BLUE, [158, 446, 554, 1108, 945, 7, 283, 927, 764]], [CPI.GREEN, [152, 440, 758, 1102, 939, 277, 1, 548, 921]]];
  const cpIsStarter = s => CP_STARTERS.some(x => x[1].includes(s));
  const CP_NEST = [['Underground Path', [1, 30], w => S.run.beaten.includes(22)], ['Lavender Town', CPM.LAVENDER, w => S.run.beaten.includes(35)],
    ['Celadon City', CP_COLLECTOR, w => S.run.beaten.includes(36)],   // his own starter egg, hatched right there
    ['Rocket Hideout', [1, 42], w => w.flags[CPF.POSTER]], ['Saffron City', CPM.SAFFRON, w => w.flags[CPF.TEA]]];   // Silph Co. has the Lapras
  /** The eggs in the party: [{ pid, s }]. */
  function cpEggsHere() {
    const b = GL.partyBytes, out = []; if (!b) return out;
    for (let o = 0; o + 100 <= b.length; o += 100) { const s = b[o + 32] | b[o + 33] << 8; if (s && b[o + 19] & 4) out.push({ s, pid: (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0 }); }
    return out;
  }
  /** Which shard: the colour whose nine starters add most to the team and box over the big fights left (the same ranking as
   *  a route's catch), one a step, each takes a moment. Its row in his list; -1: no shard; null: still at it. */
  function cpShard(w) {
    let best = -1, top = -Infinity;
    for (const [row, [id, list]] of CP_STARTERS.entries()) {
      if (!(w.items[id] > 0)) continue;
      const a = { n: 'starter eggs ' + row, parts: [{ k: { land: { any: list.map(s => [s, 5, 5, 100 / 9]) } } }] }, known = CATCH.has(catchKey(a));
      let v = 0; try { v = (catchFor(a).pick || {}).expect || 0; } catch (e) { v = 0; }
      if (!known && CATCH.has(catchKey(a))) { cpSay('Weighing up the starter eggs…'); return null; }
      if (v > top) { top = v; best = row; }
    }
    return best;
  }
  function cpEggs(w, at) {
    const B = S.run.beaten, mine = cpEggsHere(), box = (GL.pc || []).filter(g => g.egg), enc = S.run.enc || {}, left = CP_NEST.filter(n => !enc[n[0]] && !CP.skip.has('hatch:' + n[0]) && !CP.skip.has('nest:' + n[0]));
    const party = GL.party.filter(Boolean), last = party[party.length - 1], full = party.length + mine.length >= 6, own = n => n[1] === CP_COLLECTOR;
    const move = steps => { cpUse({ kind: 'party', steps }); return true; };
    const room = key => { if (!cpExtra('room:' + key, 3)) return false; cpSay('Making room for an egg…'); return move([{ op: 'deposit', pid: last.pid }]); };
    const ask = (key, say, map, id, max) => { if (party.length < 2) return false; if (full) return room(key); if (!cpExtra(key, max || 8)) return false; cpDo(say, { kind: 'talk', g: map[0], n: map[1], id, limit: 60 * 300 }); CP.soft = key; return true; };
    if (mine.length) {
      const here = left.find(n => at(n[1]) && (!own(n) || cpIsStarter(mine[0].s)));
      if (here && cpExtra('hatch:' + here[0], 12)) { cpDo(`Hatching the egg in ${here[0]}…`, { kind: 'pace', hatch: true, g: here[1][0], n: here[1][1] }); CP.soft = 'hatch:' + here[0]; return true; }
      if (!party.length || !cpExtra('egg:' + mine[0].pid, 4)) return false;
      cpSay('Keeping the egg in the PC, for where it counts most…'); return move([{ op: 'deposit', pid: mine[0].pid }]);
    }
    // Silph Co.'s encounter is the Lapras someone on 7F hands over once the rival there is beaten
    const silph = w.me.g === 1 && w.me.n >= 47 && w.me.n <= 58;
    if (B.includes(69) && !B.includes(113) && !enc['Silph Co.'] && !w.flags[CP_LAPRAS] && (silph || w.me.g >= 3) && cpExtra('lapras', 8)) { cpDo('The Lapras in Silph Co.…', { kind: 'talk', g: CPM.SILPH7[0], n: CPM.SILPH7[1], id: 2, limit: 60 * 300 }); CP.soft = 'lapras'; return true; }
    if (w.me.g < 3 && !left.some(n => at(n[1])) || CP_STAY.some(at) || B.includes(113)) return false;
    for (const nest of left.filter(n => n[2](w))) {
      const egg = !own(nest) && (box.find(g => !cpIsStarter(g.s)) || box[0]);
      if (egg) {
        if (!at(nest[1])) { if (!cpExtra('nest:' + nest[0], 12)) continue; if (cpRepel(w, true)) return true; cpDo(`To ${nest[0]}, to hatch an egg: no wild Pokémon there, so one more for the team…`, cpGo(nest[1])); CP.soft = 'nest:' + nest[0]; return true; }
        if (!cpExtra('egg:' + egg.pid, 4)) continue;
        cpSay(`The egg out of the PC, to hatch in ${nest[0]}…`);
        return move((full ? [{ op: 'deposit', pid: last.pid }] : []).concat([{ op: 'withdraw', pid: egg.pid }]));
      }
      if (!B.includes(36)) continue;   // on the way to Celadon City: the bought ones (below)
      if (!own(nest) && w.flags[CP_LABEGG.ERIKA] && !(w.flags[CP_LABEGG.GONE] && w.vars[CPV.LABEGG]) && !CP.skip.has('labegg')) {
        // he comes up to you as you walk in, or stands there when you had no room
        if (full) { if (room('labegg')) return true; }
        else if (w.vars[CPV.LABEGG] ? ask('labegg', 'The egg in Celadon’s Pokémon Center…', CPM.CENTER9, 6) : cpExtra('labegg', 8)) {
          if (!w.vars[CPV.LABEGG]) { cpDo('The egg in Celadon’s Pokémon Center…', cpGo(at(CPM.CENTER9) ? CPM.CELADON : CPM.CENTER9)); CP.soft = 'labegg'; }
          return true;
        }
      }
      if (CP.skip.has('starter:' + nest[0])) continue;
      const row = cpShard(w); if (row == null) return true;
      if (row >= 0 && ask('starter:' + nest[0], 'A starter’s egg for a shard, in Celadon City…', CP_COLLECTOR, 6)) { CP.shard = row; return true; }
    }
    // the two bought ones, for the places before Celadon City: when it's in that town, or from any town once it flies
    if (B.includes(36) || box.length >= left.filter(n => CP_NEST.indexOf(n) < 2).length || !(w.money >= EGG_PRICE)) return false;
    const fly = w.me.g === 3 && w.me.n <= 10 && w.items[CPI.RIDER] > 0;
    const shop = CP_EGGS.find(([f, m]) => !w.flags[f] && !CP.skip.has('seller:' + f) && (at(m) || m === CP_EGGS[0][1] && at(CPM.CERULEAN) || fly && (m !== CPM.VERMILION || B.includes(23))));
    return !!shop && ask('seller:' + shop[0], 'Buying an egg…', shop[1], shop[2], 6);
  }

  // ---------------- what to do next, from the game as it is ----------------
  function cpDecide(w) {
    CP.nat = null;
    const here = [w.me.g, w.me.n], at = m => here[0] === m[0] && here[1] === m[1];
    const party = GL.party.filter(Boolean), has = CPF.CODES.filter(c => !w.flags[c[1]]).map(c => c[0]);
    if (!cpStarter()) return;   // the tier list is on its way
    CP.tries.delete('x:skill:' + (w.flags[CPF.REPEL_ON] ? 'on' : 'off'));   // (v152) it took: the next time gets its own tries
    if (!w.flags[CPF.RUN] && cpSkill('run', CPS.RUN, 'Turning on Auto Run…')) return;
    // the start: the codes typed at the console in the bedroom, the starter, the rival, the parcel
    if (!party.length) {
      if (has.length && at(CPM.ROOM)) {
        if (cpTried('codes:' + has.length, 5, 'The cheat codes didn’t take.')) return;
        CP.type = has; cpDo(`Typing in the cheat codes (${has.join(', ')})…`, { kind: 'look', x: 6, y: 5 }); return;
      }
      if (at(CPM.LAB)) { const s = cpStarter(); cpDo(`Taking ${s.name} as the starter…`, { kind: 'talk', id: 4 + s.ball }); return; }
      cpDo('Off to Professor Oak…', cpGo(CPM.ROUTE1, { x: 12, y: 36 })); return;
    }
    if (S.run.cpStarter && S.run.cpTook !== S.run.cpStarter) { S.run.cpTook = S.run.starter = S.run.cpStarter; cpUsed([...new Set(cpUsed().concat(S.run.cpStarter))]); store.saveRun(); }
    // the aide in the lab: the Time Changer, for three questions (past the rival, who stops you on the way)
    if (at(CPM.LAB) && !w.flags[CPF.CLOCK] && cpExtra('clock', 6)) { CP.soft = null; cpDo('Asking Oak’s aide for the Time Changer…', { kind: 'talk', id: 1 }); CP.soft = 'clock'; return; }
    if (!w.flags[CPF.DEX]) {
      if (!w.items[CPI.PARCEL]) { cpDo(at(CPM.LAB) ? 'Out of the lab…' : 'To Viridian City for Oak’s parcel…', cpGo(CPM.MART)); return; }
      if (at(CPM.LAB)) cpDo('Giving Oak his parcel…', { kind: 'talk', id: 4 }); else cpDo('Taking the parcel back to Oak…', cpGo(CPM.LAB));
      return;
    }
    if (cpNurse(w, here)) return;
    // what's worth picking up in Viridian City (the Rare Candies the first code brings among it), each once
    if (w.items[CPI.CANDY] >= CANDY_MAX) CP.stocked = true;
    for (const x of CP_EXTRAS) {
      if (x.have(w)) { const G = S.run.cpGot || (S.run.cpGot = []); if (!G.includes(x.key)) G.push(x.key); }   // it worked (learn.js)
      if (x.have(w) || at(CPM.FOREST) || S.run.beaten.includes(3) || !cpExtra(x.key, (x.max || 3) + (at(x.map) ? 0 : 3))) continue;
      cpDo(x.say, at(x.map) && x.id ? { kind: 'talk', id: x.id } : cpGo(x.map)); CP.soft = x.key; return;
    }
    if (cpBury()) return;   // (v176) first: a fainted lead stood in levelling's way
    // everyone to the level cap
    if (!GL.pc) return;   // the PC is read every few seconds
    const under = lvlWho(lvlTop());
    if (under.party.length + under.pc.length && !(CP.lvlSkip === lvlRefKey())) {
      if (w.items[CPI.CANDY] < 60) { if (at(CPM.VIRIDIAN)) cpDo('Getting Rare Candies…', { kind: 'talk', id: 6 }); else cpDo('To Viridian City for Rare Candies…', cpGo(CPM.VIRIDIAN)); return; }
      if ((CP.tries.get('lvl') || 0) >= 4) { CP.lvlSkip = lvlRefKey(); CP.tries.delete('lvl'); return; }
      CP.tries.set('lvl', (CP.tries.get('lvl') || 0) + 1);
      if (cpEvoClock(w, under)) return;
      cpSay(`Rare Candies: everyone to level ${lvlTop()}…`); lvlStart(); return;
    }
    CP.tries.delete('lvl');
    if (cpEggs(w, at)) return;   // (v172)
    if (cpErrands(w, at)) return;
    if (cpEvolve(w) || !cpCatchFirst(w, at) && cpLoot(w)) return;   // (v164)
    // a catch in each area with grass, (v167) the one of the map it's on first
    for (const [area, map, after, water, first] of CP_CATCH.filter(c => at(c[1])).concat(CP_CATCH.filter(c => !at(c[1])))) {
      if (after && !S.run.beaten.includes(after)) continue;
      if (map === CPM.TOWER3 && !w.items[CPI.SCOPE]) continue;   // a ghost dodges every ball until the Silph Scope shows what it is
      if ((S.run.enc || {})[area] || (CP.hunts[area] || 0) >= 30 || (CP_GONE[area] && CP_GONE[area](w)) || (water && !w.flags[CPF.ROD])) continue;
      if (!(GL.st.balls > 0)) break;
      if (cpWorn(0.35) && cpHeal(here)) return;
      if (first && first(w)) return;
      // Infinite Repel stays on for the walk there and goes off on the map it hunts on. (v152) With one working it never
      // looks for a Pokémon: the walk there is a goal of its own, and an ordinary Repel is walked off first
      if (!at(map)) {
        if (cpRepel(w, true)) return;
        CP.leg = cpLeg({ area }); const m = cpLearnt(CP.leg); if (m && cpReady({ bi: m.b.i, meet: true, cave: true }, m.b, here)) return;   // (v166)
        cpDo(`To ${area} for its first encounter…`, cpGo(map)); CP.catching = area; return;
      }
      if (w.flags[CPF.REPEL_ON]) { if (!cpRepel(w, false)) CP.hunts[area] = 99; return; }   // it won't go off: on without this catch
      if (w.me.repel) { if (cpTried('pace:' + area, 6, 'The Repel didn’t wear off.')) return; cpDo(`Walking off the Repel (${w.me.repel} steps left)…`, { kind: 'pace', g: map[0], n: map[1] }); return; }
      if (!water && cpClock(area, w)) return;
      if (water && !(DXY[w.me.face] && w.me.x + DXY[w.me.face][0] === water[0] && w.me.y + DXY[w.me.face][1] === water[1])) { cpDo(`To the water in ${area}…`, cpGo(map, { near: water })); CP.catching = area; return; }
      CP.hunts[area] = (CP.hunts[area] || 0) + 1;
      if (water) { cpSay(`Fishing for the first encounter in ${area}…`); cpUse({ kind: 'use', id: CPI.ROD, pocket: 1 }); return; }
      cpDo(`Looking for the first encounter on ${area}…`, { kind: 'hunt', g: map[0], n: map[1] }); return;
    }
    if (cpRepel(w, true)) return;
    let f = CP_FIGHTS.find(x => (x.item ? !w.items[x.item] : x.do ? !S.run.beaten.includes(x.past) && !(typeof x.done === 'function' ? x.done(w) : x.done.every(k => w.flags[k])) : !(x.set ? [0, 1, 2] : x.two ? [0, 1] : x.with ? [0, x.with - x.bi] : [0]).some(k => S.run.beaten.includes(x.bi + k))));
    if (!f) { if (!cpTried('nofight', 20)) return; return; }
    // (v165) out for natures: they're seen to before anything the way out undid (Victory Road's boulders), or it goes in and out again
    if (CP.errand && cpNatures(...CP.errand, here)) return;
    CP.leg = cpLeg(f); const met = cpNextMeet(f, at);
    if (met && cpReady({ bi: met.i, refill: f.do && f.refill, meet: true, cave: f.do && !f.refill, nat: f.refill && f.do }, met, here)) return;
    if (f.do) {
      if (cpWorn(0.5) && cpHeal(here)) return;
      const [say, goal] = f.do(w, at);
      CP.talk = 'do:' + say;
      if (goal.kind === 'go' || !cpTried(CP.talk, 12, 'That didn’t work.')) cpDo(say, goal);
      return;
    }
    if (f.set) f = Object.assign({}, f, { bi: f.bi + 2 - Math.min(2, w.vars[CPV.RIVAL]) });   // the rival's team follows your starter's ball
    if (f.two) f = Object.assign({}, f, { bi: f.bi + (w.vars[CPV.LEAGUE] === 1 ? 1 : 0) });
    const b = D.bosses[f.bi];
    if (!met && cpReady(f, b, here)) return;
    // the forest before Anne (she gives the Infinite Repel): the ordinary one from Viridian City, used where the grass
    // that can't be walked round begins (its 100 steps are enough from there)
    if (at(CPM.FOREST) && w.items[CPI.REPEL] > 0 && !w.flags[CPF.REPEL]) {
      if (w.me.y > 30 && cpExtra('spot', 12)) { cpDo('On the way through Viridian Forest…', cpGo(CPM.FOREST, { x: 40, y: 24 })); CP.soft = 'spot'; return; }
      if (cpExtra('spray', 3)) { cpSay('Using a Repel for the long grass…'); cpUse({ kind: 'use', id: CPI.REPEL }); return; }
    }
    if (f.id == null && !f.at) { cpDo(f.from ? `On the way through Viridian Forest: ${b.n} is next…` : `To ${b.n}…`, cpGo(f.to)); return; }
    // the two fossils stand in the way past Miguel: one is yours, and he takes the other. Before the way to Archer is asked
    // for, from wherever it is (a Pokémon Center in between, for a nature): until one is taken there is none
    if (f.bi === 9 && !CPF.FOSSIL.some(x => w.flags[x])) { if (!at(f.to)) cpDo('To the fossils…', cpGo(f.to, { near: [13, 7] })); else if (!cpTried('fossil', 8, 'The fossil didn’t go into the bag.')) cpDo('Taking a fossil…', w.me.n === f.to[1] && Math.abs(w.me.x - 13) + Math.abs(w.me.y - 7) === 1 ? { kind: 'talk', id: 1 } : cpGo(f.to, { near: [13, 7] })); return; }   // the walk can lead through another floor
    if (!at(f.to)) { cpDo(`To ${b.n}…`, f.id != null && !f.two ? { kind: 'talk', g: f.to[0], n: f.to[1], id: f.id } : cpGo(f.to, f.at ? { x: f.at[0], y: f.at[1] } : null)); return; }   // (v160) to where they stand: a map can be in two parts
    CP.talk = 'talk:' + f.bi;
    if (cpTried(CP.talk, 5, `${b.n} didn’t start a battle.`)) return;
    if (f.at) { cpDo(`On to ${b.n}…`, cpGo(f.to, { x: f.at[0], y: f.at[1] })); return; }
    cpDo(`Challenging ${b.n}…`, { kind: 'talk', id: f.id });
  }
  /** Whether to try something it can do without once more: `max` tries, then it's left out for this session. */
  function cpExtra(key, max) {
    if (CP.skip.has(key)) return false;
    const n = (CP.tries.get('x:' + key) || 0) + 1; CP.tries.set('x:' + key, n);
    if (n > max) { CP.skip.add(key); if (CP_EXTRAS.some(x => x.key === key)) (S.run.cpSnags || (S.run.cpSnags = [])).push(key); return false; }
    return true;
  }
  /** Infinite Repel on or off, when it has it and it isn't so already. true while that's what it does; a few tries each
   *  time (they start again once it took, cpDecide). */
  function cpRepel(w, on) {
    if (!w.flags[CPF.REPEL] || !!w.flags[CPF.REPEL_ON] === on) return false;
    if ((CP.tries.get('x:skill:' + (on ? 'on' : 'off')) || 0) >= 8) return false;
    CP.skip.delete('skill:' + (on ? 'on' : 'off'));
    return cpSkill(on ? 'on' : 'off', CPS.REPEL, on ? 'Infinite Repel on…' : 'Infinite Repel off: there’s a Pokémon to catch here…');
  }
  /** Something from the bag, used on the map (the game thread's 'use'). */
  function cpUse(goal) { CP.pilot = PLAY.pilot(goal); CP.pilotAt = Date.now(); CP.busy = -1; }
  const cpVialUsed = w => !!(w && w.flags[CPF.VIAL] && w.vars[CPV.VIAL] < w.vars[CPV.FULL]);
  /** (v152) In a Pokémon Center with anyone hurt, or the PokéVial used: to the nurse, who sees to both. */
  function cpNurse(w, here) {
    const c = cpCenterAt(here);
    if (!c || !(cpHurt() || cpVialUsed(w))) { CP.tries.delete('x:nurse'); return false; }
    if (!cpExtra('nurse', 5)) return false;
    cpDo('Healing at the Pokémon Center…', { kind: 'talk', id: c.nurse }); return true;
  }
  const cpCenterAt = here => CP_CENTERS.find(c => c.map[0] === here[0] && c.map[1] === here[1]) || null;
  /** The nearest Pokémon Center from here: Pewter City's once it's through the forest (v157: Route 4's past Sally,
   *  Cerulean City's past Archer), else Viridian City's. */
  const cpCenter = here => cpCenterAt(here) || (S.run.beaten.includes(9) ? CP_CENTERS[3] : S.run.beaten.includes(7) && !(here[0] === 3 && here[1] === 2) && here[0] !== 6 ? CP_CENTERS[2] : null) || CP_CENTERS[S.run.beaten.includes(6) || (S.run.beaten.includes(4) && (S.run.enc || {})['Viridian Forest']) || here[0] === 6 || (here[0] === 3 && here[1] === 2) ? 1 : 0];
  /** The walk to a Pokémon Center: past the Nugget Bridge (v160, v162) the nearest there is a way to, staying out of trainers' sight. */
  const cpToCenter = here => (S.run.beaten.includes(18) ? { kind: 'go', maps: CP_CENTERS.map(x => x.map), opts: { sight: 400 } } : cpGo(cpCenter(here).map));
  /** (v152) The plan's natures, changed by the man right of the nurse, one Pokémon of the party at a time. The run's
   *  record follows the new personality he gives it by itself (follow.js relinkRerolled). true while that's what it does. */
  function cpNatures(res, b, here) {
    CP.nat = null; CP.errand = null;
    for (const [m, nat] of setupNats(res)) {
      const slot = GL.party.findIndex(g => g && g.pid === m.pid), row = ADV.NATURE_CHANGE.indexOf(ADV.natAsk(nat)), g = GL.party[slot];
      if (slot < 0 || row < 0 || ADV.natSame(g.nat, nat) || CP.skip.has(`nat:${b.i}:${m.key}`)) continue;
      const c = cpCenter(here);
      if (!cpCenterAt(here)) { if (!cpExtra('tonat:' + b.i, 12)) return false; CP.errand = [res, b]; cpDo(`To the Pokémon Center: the plan for ${b.n} wants other natures…`, cpToCenter(here)); return true; }
      if (!cpExtra(`nat:${b.i}:${m.key}`, 3)) continue;
      cpDo(`Nature Change: ${monShort(m)} to ${D.natures[ADV.natAsk(nat)].n}…`, { kind: 'talk', id: c.man });
      CP.nat = { slot, row, pid: m.pid }; CP.errand = [res, b]; return true;
    }
    return false;
  }
  /** A line of the skills menu (L); `key` says what it's for, so each use gets its own few tries. */
  function cpSkill(key, row, say) {
    if (!cpExtra('skill:' + key, key === 'run' ? 12 : key === 'on' || key === 'off' ? 8 : 4)) return false;
    CP.skill = row;
    cpDo(say, { kind: 'skill', answers: cpAnswers() }); CP.soft = 'skill:' + key;
    return true;
  }
  /** The time of day the catch advice wants in an area, set with the Time Changer. true while that's what it does. */
  function cpClock(area, w) {
    if (!w.flags[CPF.CLOCK] || CP.skip.has('skill:clock:' + area)) return false;
    let C = null; const a = D.areas.find(x => x.n === area);
    try { C = a && catchFor(a); } catch (e) { C = null; }
    const want = C && C.time === 'day' ? 1 : C && C.time === 'night' ? 2 : 0;
    if (!want || w.vars[CPV.CLOCK] === want) return false;
    CP.clock = want - 1;
    return cpSkill('clock:' + area, CPS.CLOCK, `Setting the time to ${C.time} for ${area}…`);
  }
  const cpTally = () => `${S.roster.length} Pokémon, ${S.roster.filter(m => m.box === 'dead').length} fainted.`;
  /** Fainted Pokémon go into the PC. */
  function cpBury() {
    const dead = GL.party.filter(g => g && (S.roster.find(r => r.pid === g.pid) || {}).box === 'dead');
    if (!dead.length || dead.length >= GL.party.filter(Boolean).length) return false;
    if (cpTried('bury', 6, 'A fainted Pokémon didn’t go into the PC.')) return true;
    cpSay('Putting the fainted in the PC…');
    CP.pilot = PLAY.pilot({ kind: 'party', steps: dead.map(g => ({ op: 'deposit', pid: g.pid })) });
    CP.planning = false; CP.pilotAt = Date.now();
    CP.busy = -1;
    return true;
  }
  /** The game thread's answer to a goal the Coach's other parts didn't ask for (from onPilot): true when it was ours. */
  function cpPilot(m) {
    if (!CP.pilot || m.id !== CP.pilot) return false;
    CP.pilot = 0; if (CP.busy === -1) CP.busy = 0;
    if (CP.flying) { CP.flying = false; CP.flights = m.ok ? 0 : (CP.flights || 0) + 1; if (CP.flights >= 3) CP.noFly = true; }   // (v163)
    if (CP.wild && CP.wild.id === m.id) CP.wild.id = 0;
    return true;
  }
  /** Whether the party has less than this share of its health. */
  function cpWorn(share) {
    const p = GL.party.filter(g => g && g.maxHp > 0); if (!p.length) return false;
    return p.reduce((n, g) => n + g.hp, 0) / p.reduce((n, g) => n + g.maxHp, 0) < share || p.some(g => g.hp === 0);
  }
  const cpHurt = () => GL.party.some(g => g && g.maxHp > 0 && (g.hp < g.maxHp || g.status));
  /** To the nearest Pokémon Center and its nurse, or the PokéVial out on the road. true when that's what it does now. */
  function cpHeal(here) {
    const in_ = !!cpCenterAt(here), c = CP_CENTERS.find(x => x.town[0] === here[0] && x.town[1] === here[1]) || cpCenter(here);
    if (cpTried('heal', 12, 'The Pokémon Center didn’t heal the team.')) return true;
    const left = CP.w ? CP.w.vars[CPV.VIAL] : 0;   // (v165) a charge that went lets the others be tried anew: after four heals at the same count it was never used again
    for (const k of [...CP.tries.keys(), ...CP.skip]) if (/^(x:)?skill:heal:/.test(k) && !k.endsWith(':' + left)) { CP.tries.delete(k); CP.skip.delete(k); }
    const town = here[0] === c.map[0] || (here[0] === c.town[0] && here[1] === c.town[1]);   // the Center is in this town: the nurse, not the PokéVial
    if (!town && CP.w && CP.w.flags[CPF.VIAL] && CP.w.vars[CPV.VIAL] > 0 && cpSkill('heal:' + CP.w.vars[CPV.VIAL], CPS.VIAL, `Healing with the PokéVial (${CP.w.vars[CPV.VIAL]} left)…`)) return true;
    if (here[0] === 1 && here[1] >= CPM.LORELEI[1] && here[1] <= CPM.CHAMPION[1]) return false;   // no way out of the League: on as they are
    if (in_) cpDo('Healing at the Pokémon Center…', { kind: 'talk', id: c.nurse });
    else cpDo('To the Pokémon Center…', cpToCenter(here));
    return true;
  }
  /** The PokéVial has a charge and works. Where the way out undoes what's been done (Victory Road's boulders go back), a
   *  scratch isn't worth a Pokémon Center: `cave` fights heal with it, and only a worn team walks out. */
  const cpVialGood = () => !!(CP.w && CP.w.flags[CPF.VIAL] && CP.w.vars[CPV.VIAL] > 0 && !CP.skip.has('skill:heal:' + CP.w.vars[CPV.VIAL]));
  /** Healed, planned and set up for the next fight. true while there's still something to do for that. */
  function cpReady(f, b, here) {
    const inForest = here[0] === 1 && here[1] === 0, second = f.bi === 4 && inForest;   // between the forest's two fights: only a worn team goes back
    if (second ? cpWorn(0.6) : (f.cave ? cpWorn(0.5) || cpHurt() && cpVialGood() : cpHurt()) && !(inForest && !cpWorn(0.6))) { if (cpHeal(here)) return true; }   // (nothing to heal with in the League: on to the plan)
    CP.tries.delete('heal');
    // a Center next door (or on the way): there with the PokéVial full
    if (f.refill && !cpCenterAt(here) && !(here[0] === 1 && here[1] > 0) && cpVialUsed(CP.w) && cpExtra('refill:' + f.bi, 4)) { cpDo('To the Pokémon Center, to fill up the PokéVial…', cpToCenter(here)); return true; }
    const k0 = S.planBoss; S.planBoss = b.i; const key = planKey(); S.planBoss = k0;
    let res = null; try { res = planNowFor(key); } catch (e) { res = null; }
    if (!res) {
      if (f.meet ? !cpExtra('plan:' + b.i, 3) : cpTried('plan:' + b.i, 3, 'The fight plan failed.')) return !f.meet;   // (v165) without a plan for someone on the way: on as it is
      cpSay(`Planning for ${b.n}…`); CP.planning = true;
      S.planBoss = b.i; lockPlan(b.i);
      // (v154) a fight that took Pokémon in two runs or more gets the longer search, one half of it from a six that won
      runPlan(key, true, !b.dbl && !!lrnHard(modeNow(), b.id)).catch(() => {}).then(() => { CP.planning = false; });
      return true;
    }
    if (S.deep && S.deep.bi === b.i) { if (!CP.deepAt) CP.deepAt = Date.now(); if (Date.now() - CP.deepAt < 45000) { cpSay(`Planning for ${b.n}: a closer look…`); return true; } deepStop('coach plays'); }
    CP.deepAt = 0;
    const sig = b.i + '|' + key, done = CP.setups || (CP.setups = new Map());
    if (setupCan(res, true) && (done.get(sig) || 0) < 2) {
      done.set(sig, (done.get(sig) || 0) + 1);
      cpSay(`Setting the party up for ${b.n}…`); setupParty(res, b.i, { natDone: 'man' }); return true;
    }
    return f.meet && !f.nat ? false : cpNatures(res, b, here);   // (v165) no way back to a Pokémon Center for each of a route's
  }

  // ---------------- in battle ----------------
  function cpBattle() {
    const B = GL.battle, st = GL.st;
    if (B.trial && !(B.kind === 'wild')) { cpPuzzle(B, st); return; }
    const wild = B.kind === 'wild';
    if (!wild) {
      cpSay(`Battling ${B.t && B.t.b ? B.t.b.n : B.scripted ? 'Marowak’s ghost' : 'a trainer'}…`);
      if (!GL.pilot) { if (CP.pilots !== B) { CP.pilots = B; CP.starts = 0; } if (++CP.starts > 40) { cpStop('The Coach is stuck in this battle.', null); return; } pilotStart(); return; }
      if (GL.pilot.paused) cpAnswer(GL.textNow);
      return;
    }
    if (GL.pilot) pilotStop(null);
    if (B.foeS == null || !GL.enemy[0]) return;
    const W = cpTurn(B); if (!W) return;
    const call = encounterCall(B.area, B.foeS, B.shiny, B.encOn, B.foePid), take = (call.kind === 'first' || call.kind === 'shiny') && st.balls > 0;
    cpSay(`${take ? 'Catching' : 'Running from'} a wild ${spName(B.foeS)}…`);
    cpPress(W, { kind: take ? 'ball' : 'run' }, sendInPick(B));
  }
  /** What it has pressed in this battle ({ B, id, n }), or null while a press is on its way. */
  function cpTurn(B) {
    const W = CP.wild && CP.wild.B === B ? CP.wild : (CP.wild = { B, id: 0, n: 0 });
    if (W.id) { if (Date.now() - W.at > 40000) W.id = 0; return null; }
    return W;
  }
  /** The next press of a battle it plays without the autopilot: this act at the menu, this Pokémon when one is asked for. */
  function cpPress(W, act, sendIn) {
    const st = GL.st, r = LIVE.pilotRule({ ctl: st.ctl, cb2: st.cb2, text: GL.textNow, still: Date.now() - GL.seenAt, act, wait: false, sendIn });
    if (!r) return;
    if (r.pause) { cpAnswer(r.pause); return; }
    if (!r.goal) return;
    if (++W.n > 120) { cpStop('The Coach is stuck in this battle.', null); return; }
    W.id = CP.pilot = PLAY.pilot(r.goal); W.at = Date.now();
    if (r.goal.kind === 'press') GL.seenAt = Date.now();
  }
  /** (v168) The Move Relearner's puzzle: what to do with this Pokémon out against that one (`hurt`: Fletchling isn't at full health,
   *  `fresh`: it has only just come in). { move } or { to: species }. */
  function cpTutorAct(out, foe, up, hurt, fresh) {
    const T = CP_TUTOR;
    if (out === T.PHA) return { move: T.QUAKE };
    if (out === T.FLE) return foe === T.TIMBURR && hurt && up(T.BUN) ? { to: T.BUN } : { move: T.BIRD };
    if (foe === T.PIKA && up(T.PHA)) return { to: T.PHA };
    return { move: fresh ? T.FAKE : foe === T.TIMBURR && up(T.FLE) ? T.WISH : T.PUNCH };
  }
  function cpTutor(B, st) {
    cpSay('The Move Relearner’s puzzle…');
    if (GL.pilot) pilotStop(null);
    const W = cpTurn(B); if (!W) return;
    if (!W.seen) { W.seen = true; CP.tries.set('tutor', (CP.tries.get('tutor') || 0) + 1); }
    const T = CP_TUTOR, mon = s => GL.party.find(g => g && g.s === s && g.hp > 0), out = GL.mons[0] && GL.mons[0].s, foe = GL.mons[1] && GL.mons[1].s;
    if (out !== W.out) { W.out = out; W.acts = 0; }
    const menu = st.ctl === LIVE.CTL.ACTION || st.ctl === LIVE.CTL.MOVE, F = mon(T.FLE), a = cpTutorAct(out, foe, mon, F && F.hp < F.maxHp * 0.75, !W.acts);
    const n = W.n; cpPress(W, a.to ? { kind: 'switch', pid: mon(a.to).pid } : { kind: 'move', id: a.move }, F || mon(T.BUN) || mon(T.PHA));
    if (menu && W.n > n) W.acts++;
  }
  /** The PokéVial puzzle's battle, with the three it lends (CP_PUZZLE). */
  function cpPuzzle(B, st) {
    if (GL.st.g === CPM.TUTOR[0]) { cpTutor(B, st); return; }   // Cerulean City's; the other is Viridian City's
    cpSay('The PokéVial puzzle: Spikes, then Gible, then Fletchling…');
    if (GL.pilot) pilotStop(null);
    const W = cpTurn(B); if (!W) return;
    if (!W.seen) { W.seen = true; CP.tries.set('puzzle', (CP.tries.get('puzzle') || 0) + 1); }
    const Z = CP_PUZZLE, up = x => GL.party.find(g => g && g.s === x.s && g.hp > 0), out = GL.mons[0] && GL.mons[0].s;
    const menu = st.ctl === LIVE.CTL.ACTION || st.ctl === LIVE.CTL.MOVE, gible = up(Z.BARBS);
    let act = null;
    if (out === Z.SPIKES.s) act = (W.spikes || 0) < 1 || !gible ? { kind: 'move', id: Z.SPIKES.id } : { kind: 'switch', pid: gible.pid };
    else if (out === Z.BARBS.s) act = { kind: 'move', id: Z.BARBS.id }; else if (out === Z.LAST.s) act = { kind: 'move', id: Z.LAST.id };
    const n = W.n; cpPress(W, act, up(Z.LAST) || gible || up(Z.SPIKES));
    if (menu && act && act.id === Z.SPIKES.id && W.n > n) W.spikes = (W.spikes || 0) + 1;
  }
  /** A question in battle: no nicknames; a new move by the Coach's advice. */
  function cpAnswer(text) {
    const now = Date.now(), A = CP.answer && CP.answer.text === text ? CP.answer : (CP.answer = { text, from: now, at: 0 });
    if (now - A.at < 900 || now - A.from < 500) return;
    const press = key => { A.at = now; CP.pilot = PLAY.pilot({ kind: 'press', key }); };
    const k = LIVE.learnLine(text), N = GL.learn;
    if (k && (k.kind === 'delete?' || k.kind === 'ask')) {
      const adv = N && !N.done ? N.adv : null;
      if (N && !N.done && !adv && now - A.from < 20000) return;
      const g = N ? GL.party.find(x => x && x.pid === N.pid) : null, slot = adv && adv.learn && g ? g.mv.indexOf(adv.forget) : -1;
      CP.forget = slot >= 0 ? { pid: N.pid, slot } : null;
      press(slot >= 0 ? 'A' : 'B'); return;
    }
    if (k && k.kind === 'which') {
      if (!CP.forget) { press('B'); return; }
      if (GL.st.cb2 === LIVE.CB2.BATTLE) return;
      A.at = now + 8000; CP.pilot = PLAY.pilot(Object.assign({ kind: 'forget' }, CP.forget)); return;
    }
    if (k && k.kind === 'stop?') { press('A'); return; }
    press(/nickname/i.test(text) ? 'B' : 'A');
  }
  // ---------------- the Coach's own runs, to look back at (Past runs on this page: runs.js renderRuns) ----------------
  const CP_ENDS = { champion: ['Beat the Champion', 'v-safe'], clair: ['Beat Clair', 'v-safe'], blaine: ['Beat Blaine', 'v-safe'], koga: ['Beat Koga', 'v-safe'], sabrina: ['Beat Sabrina', 'v-safe'], erika: ['Beat Erika', 'v-safe'], surge: ['Beat Lt. Surge', 'v-safe'], misty: ['Beat Misty', 'v-safe'], brock: ['Beat Brock', 'v-safe'], wipe: ['Lost', 'v-lose'], quit: ['Stopped', 'v-risky'] };
  function cpRunsHTML() {
    const H = S.history, n = s => esc((E.sp(s) || {}).n || '?'), won = H.filter(h => CP_WINS.some(x => x[1] === h.result) || (h.progress && h.progress.brock)).length;
    const live = S.roster.length && !S.run.cpKept ? `<div class="card"><div class="row"><b class="grow cp-run-t">Run ${S.run.no || 1}</b><span class="verdict v-ok">Going on</span></div>${teamIcons(S.roster)}</div>` : '';
    return `${lrnCardHTML()}<section class="section"><div class="head"><h2>The Coach’s runs</h2><span class="muted small">${H.length ? `${H.length} run${H.length > 1 ? 's' : ''} · ${won} through Brock` : ''}</span></div>
      <p class="small muted" style="margin:0">The runs the Coach played by itself. They’re kept in this browser, and ${ARC.state === 'saved' ? 'a copy is in' : 'a copy goes to'} your account, apart from your own runs, which stay untouched.</p>${live}
      ${H.map(h => { const [label, cls] = CP_ENDS[h.result] || ['Ended', 'v-ok'], dead = (h.team || []).filter(m => m.box === 'dead');
    return `<div class="card" data-hist="${esc(h.id)}"><div class="row"><b class="grow cp-run-t">Run ${h.no || '?'}</b><span class="verdict ${cls}">${label}</span></div>
          <div class="small">${fmtDate(h.ended)}${h.starter ? ` · starter ${n(h.starter)}` : ''}${h.mins ? ` · ${h.mins} min` : ''}</div>
          <dl class="kv">${h.endedAt ? `<dt>Lost to</dt><dd>${esc(h.endedAt)}</dd>` : ''}<dt>Catches</dt><dd>${(h.encList || []).map(e => `${esc(e.area)}: ${e.s != null ? n(e.s) : '?'}${e.r === 'caught' ? '' : ' (got away)'}`).join(', ') || 'none'}</dd>
            <dt>Fainted</dt><dd>${dead.length ? dead.map(m => `${n(m.s)}${m.died && m.died.before ? ` (before ${esc(m.died.before)})` : ''}`).join(', ') : 'nobody'}</dd></dl>
          ${teamIcons(h.team || [])}<div class="row"><button class="btn small ghost" data-delhist="${esc(h.id)}">Delete…</button></div></div>`; }).join('') || (live ? '' : '<div class="empty">Nothing yet. Each run the Coach finishes shows up here.</div>')}</section>`;
  }
  cpPaint();
  setInterval(cpPaint, 1000);   // the game can stop or start from the page's other buttons
