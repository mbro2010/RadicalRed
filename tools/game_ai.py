"""Radical Red's own boss AI, run in a CPU emulator (see gba_emu.py), to check the Coach's port of it (app/ai.js).

Each case is a single battle position: both teams (species, level, stats, moves, ability, item, nature, HP, status,
status3 for the two out), who is out, the boss's trainer ID (the game looks its AI flags up itself), the field and
each side's switching cooldown. The harness builds both
parties in the game's memory, writes the two battlers into gBattleMons and runs what the game runs when the
opponent picks its action:
  AI_TrySwitchOrUseItem (0x090C802C): the turn's predictions (strongest moves, knockouts, the player's predicted
      move), then ShouldSwitch; it answers in gBattleBufferB (action 0 = a move, 1 = an item, 2 = a switch) and
      gBattleStruct->monToSwitchIntoId;
  BattleAI_SetupAIData(0xF) (0x090C7880) and BattleAI_ChooseMoveOrAction (0x090C82C0): the four move scores
      (AI_THINKING_STRUCT->score) and the move it picks. These run even when it switches, so the scores can be compared.
Before the switch check, BattleAI_SetupAIData runs once as the battle start does: the switch checks read the AI
flags it leaves behind. The turn starts with the game's own cache resets (ClearCachedAIData 0x090C8BA4, ClearMonCachedDamageCalcs
0x090C8ED0). The AI's dice come from the LCG at 0x0808322C (state 0x020386D0, the one the damage roll uses: Radical Red's AIRandom);
every case runs once per seed.

  RR_ROM=... RR_PYLIB=... python3 -I tools/game_ai.py cases.json out.json      (cases from tools/ai_cases.js)
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gba_emu import (UC_HOOK_MEM_WRITE, UC_ARM_REG_PC, GBA, CREATE_MON, SET_MON_DATA, G_PLAYER_PARTY, G_PLAYER_COUNT, G_ENEMY_PARTY, G_ENEMY_COUNT,
                     OPPONENT_A, BATTLE_TYPE, RNG)
from game_damage import (G_BATTLE_MONS, G_BATTLERS_COUNT, G_BATTLER_PARTY_INDEXES, G_BATTLER_POSITIONS, G_SIDE_STATUSES,
                         G_DISABLE_STRUCTS, G_BATTLE_WEATHER, G_BATTLE_STRUCT_PTR, G_NEW_BS_PTR, G_TERRAIN, G_STATUSES3,
                         BATTLE_RANDOM_STATE, TERRAIN, TYPE_BLANK)

G_BY_TURN_ORDER = 0x02023BDE
BATTLE_TURN_COUNTER = 0x03004F90 + 0x13
SCORE_RESET = (0x090C788E, 0x090C78AE)            # BattleAI_SetupAIData clearing the scores for the next target
AI_TRY_SWITCH_OR_USE_ITEM, AI_SETUP, AI_CHOOSE = 0x090C802C, 0x090C7880, 0x090C82C0
CLEAR_CACHED_AI_DATA, CLEAR_MON_CACHED_DAMAGE = 0x090C8BA4, 0x090C8ED0   # what the game runs at the start of every turn
GET_MON_ABILITY = 0x08040D38
G_BATTLE_RESOURCES, G_ACTIVE_BATTLER, G_BATTLE_BUFFER_B = 0x02023FF4, 0x02023BC4, 0x020233C4
G_ABSENT, G_RANDOM_TURN = 0x02023D70, 0x02023E80
G_BANK_TARGET, G_CHOSEN_ACTION, G_CHOSEN_MOVES, OPPONENT_B = 0x02023D6C, 0x02023D7C, 0x02023DC4, 0x02038838   # (doubles)
MOVES_TABLE = 0x091521D0                        # gBattleMoves, 12 bytes each: PP at +4
SPEED_CALC = 0x0906F284                          # (doubles: who chooses first)
PARTNER_KO_POINTS, MOVE_TARGET_FLAGS = 0x090E0DF4, 0x0907645C   # (doubles)
TRICK_ROOM = 0x3                                # gNewBS: turns of Trick Room left
BS_MON_TO_SWITCH, BS_SWITCHOUT_INDEX = 0x5C, 0x92
NEW_BS, BATTLE_STRUCT, RESOURCES, SCRATCH = 0x02008000, 0x02014000, 0x02018000, 0x0201F000   # the (unused) heap
# gBattleWeather: temporary and permanent bits (CFRU)
WEATHER = {'': (0, 0), 'rain': (0x1, 0x4), 'sand': (0x8, 0x10), 'sun': (0x20, 0x40), 'hail': (0x80, 0x100)}
ROM_MOVES = None

class AIOracle(GBA):
    def __init__(self):
        super().__init__()
        self.clean = (bytes(self.mu.mem_read(0x02000000, 0x40000)), bytes(self.mu.mem_read(0x03000000, 0x8000)))

    def reset(self):
        self.mu.mem_write(0x02000000, self.clean[0]); self.mu.mem_write(0x03000000, self.clean[1])

    def move_pp(self, move):
        return self.r8(MOVES_TABLE + 12 * move + 4) if move else 0

    def set_mon(self, mon, field, value, size=4):
        self.mu.mem_write(SCRATCH, int(value & ((1 << (8 * size)) - 1)).to_bytes(size, 'little'))
        self.call(SET_MON_DATA, mon, field, SCRATCH)

    def party_mon(self, mon, b):
        """CreateMon, then the moves, item, HP, stats and the ability slot that gives the case's ability."""
        nat = b.get('nature', 0)
        tried = []
        for parity, hidden in ((0, 0), (1, 0), (0, 1), (1, 1)):
            pers = nat + 25 * ((parity - nat) % 2)            # same nature, bit 0 picks ability slot 1 or 2
            self.mu.mem_write(mon, bytes(100))
            self.call(CREATE_MON, mon, b['species'], b['level'], 31, stack=(1, pers, 0, 0))
            if hidden: self.set_mon(mon, 0x2E, 1, 1)           # the hidden-ability flag (bit 31 of the IV word)
            got = self.call(GET_MON_ABILITY, mon) & 0xFF
            tried.append(got)
            if got == b['ability']: break
        b['_pers'] = pers
        if b.get('iv'):                                         # HP Atk Def SpA SpD Spe: a Mega's stats are worked out from them
            for field, v in zip((0x27, 0x28, 0x29, 0x2B, 0x2C, 0x2A), b['iv']): self.set_mon(mon, field, v, 1)
        for i in range(4):
            mv = b['moves'][i] if i < len(b['moves']) else 0
            self.set_mon(mon, 0x0D + i, mv, 2)
            self.set_mon(mon, 0x11 + i, self.move_pp(mv), 1)
        self.set_mon(mon, 0x0C, b.get('item', 0), 2)
        st = b['stats']                                         # HP Atk Def Spe SpA SpD
        self.set_mon(mon, 0x3A, st[0], 2)
        for k in range(1, 6): self.set_mon(mon, 0x3A + k, st[k], 2)
        self.set_mon(mon, 0x39, b['hp'], 2)
        self.set_mon(mon, 0x37, b.get('status1', 0), 4)
        return got == b['ability'], tried

    def battler(self, bank, b):
        base = G_BATTLE_MONS + 0x58 * bank
        st = b['stats']
        mon = bytearray(0x58)
        def p16(o, v): mon[o:o + 2] = (v & 0xFFFF).to_bytes(2, 'little')
        def p32(o, v): mon[o:o + 4] = (v & 0xFFFFFFFF).to_bytes(4, 'little')
        p16(0x00, b['species'])
        p16(0x02, st[1]); p16(0x04, st[2]); p16(0x06, st[3]); p16(0x08, st[4]); p16(0x0A, st[5])
        for i in range(4):
            mv = b['moves'][i] if i < len(b['moves']) else 0
            p16(0x0C + 2 * i, mv); mon[0x24 + i] = self.move_pp(mv)
        p32(0x14, 0x3FFFFFFF)
        stages = b.get('stages') or {}
        mon[0x18] = TYPE_BLANK
        for i, k in enumerate(['atk', 'def', 'spe', 'spa', 'spd', 'acc', 'eva']):
            mon[0x19 + i] = 6 + int(stages.get(k, 0))
        mon[0x20] = b.get('ability', 0)
        t = b['types']
        mon[0x21], mon[0x22] = t[0], t[1] if len(t) > 1 else t[0]
        p16(0x28, b['hp']); mon[0x2A] = b['level']; mon[0x2B] = 255; p16(0x2C, st[0])
        p16(0x2E, b.get('item', 0))
        p32(0x48, b.get('_pers', 0)); p32(0x4C, b.get('status1', 0)); p32(0x50, b.get('status2', 0))
        self.mu.mem_write(base, bytes(mon))

    def setup(self, case, seed):
        self.reset()
        self.w32(G_NEW_BS_PTR, NEW_BS); self.w32(G_BATTLE_STRUCT_PTR, BATTLE_STRUCT)
        # gBattleResources: eight pointers (secret base, flags, script stack, callback stack, stats before level up,
        # AI_THINKING_STRUCT, battle history, AI script stack), each to its own zeroed block
        for i in range(8): self.w32(RESOURCES + 4 * i, RESOURCES + 0x100 + 0x200 * i)
        self.w32(G_BATTLE_RESOURCES, RESOURCES)
        self.w32(BATTLE_TYPE, 0x8)                              # a single trainer battle
        self.w16(OPPONENT_A, case['tid'])
        self.w8(G_BATTLERS_COUNT, 2); self.w8(G_ABSENT, 0)
        warn = []
        for party, count, team, active, bank in ((G_PLAYER_PARTY, G_PLAYER_COUNT, case['p'], case['pActive'], 0),
                                                 (G_ENEMY_PARTY, G_ENEMY_COUNT, case['a'], case['aActive'], 1)):
            self.mu.mem_write(party, bytes(600))
            for k, b in enumerate(team):
                ok, tried = self.party_mon(party + 100 * k, b)
                if not ok and k != active: warn.append(f"{'pa'[bank]}{k} ability {b['ability']} not in {tried}")
            self.w8(count, len(team))
            self.w16(G_BATTLER_PARTY_INDEXES + 2 * bank, active); self.w8(G_BATTLER_POSITIONS + bank, bank)
            self.battler(bank, team[active])
        for bank in range(2): self.w8(BATTLE_STRUCT + BS_MON_TO_SWITCH + bank, 6)
        for side in range(2): self.w8(BATTLE_STRUCT + BS_SWITCHOUT_INDEX + side, 6)
        first = 2 if case.get('turn', 1) == 1 else 0
        for bank in range(2): self.w8(G_DISABLE_STRUCTS + 0x1C * bank + 0x16, first)
        # status3 of the two out (a charge: 0x200, its timer in gDisableStructs +0x12) and the AI's switching cooldown
        # (gNewBS->ai.switchingCooldown, gNewBS + 0x1CD + bank: above 0 the turn after a Pokemon comes in)
        for bank, (team, active) in enumerate(((case['p'], case['pActive']), (case['a'], case['aActive']))):
            s3 = team[active].get('status3', 0)
            self.w32(G_STATUSES3 + 4 * bank, s3)
            if s3 & 0x200: self.w8(G_DISABLE_STRUCTS + 0x1C * bank + 0x12, 0x21)
        for bank, v in enumerate(case.get('cooldown') or []): self.w8(NEW_BS + 0x1CD + bank, v)
        temp, perm = WEATHER[case.get('weather') or '']
        self.w16(G_BATTLE_WEATHER, perm if case.get('weatherPerm') else temp)
        self.w8(G_TERRAIN, TERRAIN[case.get('terrain') or ''])
        self.w32(BATTLE_RANDOM_STATE, seed); self.w32(RNG, seed ^ 0x5A5A5A5A)
        self.w16(G_RANDOM_TURN, seed & 0xFFFF)
        self.w8(G_ACTIVE_BATTLER, 1)
        # the AI data the battle start (BattleAI_HandleItemUseBeforeAISetup) or the last move choice left behind: the
        # switch checks read AI_THINKING_STRUCT->aiFlags before this turn's BattleAI_SetupAIData runs, and the smart
        # ones (ShouldSwitchToAvoidDeath, ShouldSaveSweeperForLater, the switch-in damage check) need flags above 1
        self.call(AI_SETUP, 0xF)
        # the turn start: its AI caches marked not worked out yet (0xFF...), as BattleBeginFirstTurn and the end of
        # each turn do (ClearCachedAIData, ClearMonCachedDamageCalcs)
        self.call(CLEAR_CACHED_AI_DATA); self.call(CLEAR_MON_CACHED_DAMAGE)
        return warn

    def setup2(self, case, seed):
        """A double: pActive and aActive are two party slots (or one, the other spot empty); battlers 0 and 2 are yours,
        1 and 3 theirs. tid2: a second trainer (each trainer's Pokemon are then party slots 0-2 and 3-5)."""
        self.reset()
        self.w32(G_NEW_BS_PTR, NEW_BS); self.w32(G_BATTLE_STRUCT_PTR, BATTLE_STRUCT)
        for i in range(8): self.w32(RESOURCES + 4 * i, RESOURCES + 0x100 + 0x200 * i)
        self.w32(G_BATTLE_RESOURCES, RESOURCES)
        self.w32(BATTLE_TYPE, 0x9 | (0x8000 if case.get('tid2') else 0))
        self.w16(OPPONENT_A, case['tid'])
        if case.get('tid2'): self.w16(OPPONENT_B, case['tid2'])
        self.w8(G_BATTLERS_COUNT, 4)
        warn, absent = [], 0
        for party, count, team, active, side in ((G_PLAYER_PARTY, G_PLAYER_COUNT, case['p'], case['pActive'], 0),
                                                 (G_ENEMY_PARTY, G_ENEMY_COUNT, case['a'], case['aActive'], 1)):
            self.mu.mem_write(party, bytes(600))
            for k, b in enumerate(team):
                if b is None: continue
                ok, tried = self.party_mon(party + 100 * k, b)
                if not ok and k not in active: warn.append(f"{'pa'[side]}{k} ability {b['ability']} not in {tried}")
            self.w8(count, len(team))
            for n in range(2):
                bank, k = side + 2 * n, active[n] if n < len(active) else None
                self.w8(G_BATTLER_POSITIONS + bank, bank)
                if k is None or not team[k]['hp']:
                    absent |= 1 << bank; self.w16(G_BATTLER_PARTY_INDEXES + 2 * bank, 6 if k is None else k)
                    self.mu.mem_write(G_BATTLE_MONS + 0x58 * bank, bytes(0x58)); continue
                self.w16(G_BATTLER_PARTY_INDEXES + 2 * bank, k); self.battler(bank, team[k])
        self.w8(G_ABSENT, absent)
        for i in range(4): self.w8(G_BY_TURN_ORDER + i, i)    # the doubles knockout points are worked out in this order
        for bank in range(4): self.w8(BATTLE_STRUCT + BS_MON_TO_SWITCH + bank, 6)
        for side in range(2): self.w8(BATTLE_STRUCT + BS_SWITCHOUT_INDEX + side, 6)
        first = 2 if case.get('turn', 1) == 1 else 0
        for bank in range(4): self.w8(G_DISABLE_STRUCTS + 0x1C * bank + 0x16, first)
        self.w8(BATTLE_TURN_COUNTER, case.get('turn', 1) - 1)   # Protect is only used to stall past the first turn
        temp, perm = WEATHER[case.get('weather') or '']
        self.w16(G_BATTLE_WEATHER, perm if case.get('weatherPerm') else temp)
        self.w8(G_TERRAIN, TERRAIN[case.get('terrain') or ''])
        if case.get('trick'): self.w8(NEW_BS + TRICK_ROOM, case['trick'])
        self.w32(BATTLE_RANDOM_STATE, seed); self.w32(RNG, seed ^ 0x5A5A5A5A)
        self.w16(G_RANDOM_TURN, seed & 0xFFFF)
        self.w8(G_ACTIVE_BATTLER, 1)
        self.call(AI_SETUP, 0xF)
        self.call(CLEAR_CACHED_AI_DATA); self.call(CLEAR_MON_CACHED_DAMAGE)
        return warn

    def decide2(self, case, seed):
        """Both of theirs, in the game's order: [{ action, to, pick, target, scores }], None for an empty spot."""
        warn, got = self.setup2(case, seed), {}
        up = [b for b in (1, 3) if not self.r8(G_ABSENT) & (1 << b)]
        # BankCanChooseAction (0x09068738): of two, the faster one chooses first, equal ones left first
        if len(up) > 1 and self.call(SPEED_CALC, 3) > self.call(SPEED_CALC, 1): up.reverse()
        for bank in up:
            self.w8(G_ACTIVE_BATTLER, bank)
            self.call(AI_TRY_SWITCH_OR_USE_ITEM)
            action, to = self.r8(G_BATTLE_BUFFER_B + 0x200 * bank + 1), self.r8(BATTLE_STRUCT + BS_MON_TO_SWITCH + bank)
            self.w8(G_ACTIVE_BATTLER, bank)
            self.call(AI_SETUP, 0xF)
            # it scores its moves against one target after another in the same four bytes: kept per target as they're written
            ai, by = self.r32(self.r32(G_BATTLE_RESOURCES) + 0x14), {}
            def seen(mu, access, addr, size, value, user):
                if size == 1 and mu.reg_read(UC_ARM_REG_PC) not in SCORE_RESET: by.setdefault(self.r8(G_BANK_TARGET), [None] * 4)[addr - ai - 4] = value & 0xFF
            hook = self.mu.hook_add(UC_HOOK_MEM_WRITE, seen, begin=ai + 4, end=ai + 7)
            pick = self.call(AI_CHOOSE) & 0xFF
            self.mu.hook_del(hook)
            target = self.r8(G_BANK_TARGET)
            got[bank] = ({'action': action, 'to': to, 'pick': pick, 'target': target, 'scores': by, 'style': self.r8(NEW_BS + 0x888 + bank),
                # by the other side's bank: the move it's expected to use, the strongest move either way, and the knockouts either way
                'vs': {f: {'predicted': self.r16(NEW_BS + 0x1EE + 2 * (4 * f + bank)), 'mine': self.r16(NEW_BS + 0x22E + 2 * (4 * bank + f)), 'theirs': self.r16(NEW_BS + 0x22E + 2 * (4 * f + bank)),
                           'kos': [self.r8(NEW_BS + a + x) for a in (0x820, 0x830) for x in (4 * bank + f, 4 * f + bank)]} for f in (0, 2)}})
            # what the second one can see of the first one's choice
            self.w8(G_CHOSEN_ACTION + bank, 2 if action == 2 else 0)
            if action != 2 and pick < 4:
                mv = self.r16(G_BATTLE_MONS + 0x58 * bank + 0x0C + 2 * pick)
                self.w8(BATTLE_STRUCT + 0x80 + bank, pick); self.w16(G_CHOSEN_MOVES + 2 * bank, mv); self.w8(BATTLE_STRUCT + 0x0C + bank, target)
                # when this one's move knocks its target out, the game works out its partner's knockout points again
                self.call(PARTNER_KO_POINTS, bank, target, mv, self.call(MOVE_TARGET_FLAGS, mv, bank) & 0xFF, stack=(1,))
        return {'seed': seed, 'both': [got.get(1), got.get(3)], 'order': up, 'warn': warn}

    def internals(self):
        """What the switch check worked out (gNewBS->ai, CFRU's struct AIScript): the predicted moves (0xFFFF = a
        switch), the strongest moves, the knockout checks, the fighting style and the switch-in scores and flags."""
        r16, r8 = self.r16, self.r8
        s16 = lambda a: (lambda v: v - 0x10000 if v & 0x8000 else v)(r16(a))
        return {
            'predicted': r16(NEW_BS + 0x1EE + 2 * 1), 'ownPrediction': r16(NEW_BS + 0x1EE + 2 * 4),
            'foeStrongest': r16(NEW_BS + 0x22E + 2 * 1), 'myStrongest': r16(NEW_BS + 0x22E + 2 * 4),
            'iCanKO': r8(NEW_BS + 0x820 + 4), 'foeCanKOMe': r8(NEW_BS + 0x820 + 1),
            'iCan2HKO': r8(NEW_BS + 0x830 + 4), 'foeCan2HKOMe': r8(NEW_BS + 0x830 + 1),
            'style': r8(NEW_BS + 0x888 + 1),
            'best': [r8(NEW_BS + 0x842), r8(NEW_BS + 0x843)], 'bestScores': [s16(NEW_BS + 0x84C), s16(NEW_BS + 0x84E)],
            'bestFlags': [r8(NEW_BS + 0x85A), r8(NEW_BS + 0x85B)],
            'scores': [s16(NEW_BS + 0x86C + 2 * i) for i in range(6)], 'flags': [r8(NEW_BS + 0x87E + i) for i in range(6)],
        }

    def decide(self, case, seed):
        warn = self.setup(case, seed)
        self.call(AI_TRY_SWITCH_OR_USE_ITEM)
        action, to = self.r8(G_BATTLE_BUFFER_B + 0x200 + 1), self.r8(BATTLE_STRUCT + BS_MON_TO_SWITCH + 1)
        self.w8(G_ACTIVE_BATTLER, 1)
        self.call(AI_SETUP, 0xF)
        pick = self.call(AI_CHOOSE) & 0xFF
        ai = self.r32(self.r32(G_BATTLE_RESOURCES) + 0x14)
        scores = [self.r8(ai + 4 + i) for i in range(4)]
        flags = self.r32(ai + 0xC)
        dbg = self.internals() if case.get('debug') else None   # after the move scores: the pivot check fills in more
        out = {'seed': seed, 'action': action, 'to': to, 'pick': pick, 'scores': scores, 'flags': flags, 'warn': warn}
        if dbg: out['dbg'] = dbg
        return out

SEEDS = (0x1234, 0xBEEF, 0x2468ACE, 0x7777, 0x31337, 0xC0FFEE)

if __name__ == '__main__':
    src, dst = sys.argv[-2], sys.argv[-1]
    cases = json.load(open(src))
    g = AIOracle()
    t0 = time.time()
    for i, c in enumerate(cases):
        try:
            c['game'] = [(g.decide2 if c.get('double') else g.decide)(c, s) for s in SEEDS[:c.get('seeds', len(SEEDS))]]
        except Exception as e:                                   # keep going; the comparison reports these
            c['game'], c['error'] = None, str(e)
        if i % 50 == 49: print(i + 1, 'cases', round(time.time() - t0, 1), 's', flush=True)
    json.dump(cases, open(dst, 'w'))
    print('done', len(cases), 'errors', sum(1 for c in cases if c.get('error')), round(time.time() - t0, 1), 's')
