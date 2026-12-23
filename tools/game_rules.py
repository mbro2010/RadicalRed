"""Single battle rules asked of Radical Red's own code in the CPU emulator (gba_emu.py): what an ability does to a status
move, whether Sturdy holds against Mold Breaker, whose stats a move may lower, and so on (v136).

Each check writes two battlers into gBattleMons, runs one battle script command (or the ability routine) and reads what
it left. The battlers are made up; nothing here comes from a save.

  RR_ROM=... RR_PYLIB=... python3 -I tools/game_rules.py
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import game_damage as G
from game_damage import DamageOracle
HERE = os.path.dirname(os.path.abspath(__file__))
AB = [a.strip() for a in json.load(open(os.path.join(HERE, '..', 'data', 'abilities.json')))]
DATA = json.load(open(os.path.join(HERE, '..', 'app', 'rrdata.json')))
MOVE = {(m.get('f') or m['n']): m for m in DATA['moves'] if m}
ITEM = {}
for k, v in DATA['items'].items(): ITEM.setdefault(v['n'] if isinstance(v, dict) else v, int(k))
CMD = lambda n: G.ROM32(0x103EF20 + 4 * n) & ~1
ABILITY_BATTLE_EFFECTS = 0x0905BF90
G_STAT_CHANGER = 0x02023FC4 + 0x1A               # gBattleScripting.statChanger
G_RESOURCES, RES, FLAGS = 0x02023FF4, 0x02018000, 0x02018100
STATUS2_DESTINY_BOND = 0x02000000
NORMAL, GRASS, FAIL = [0, 0], [12, 12], 0x02016800
TYPE = {n: i for i, n in enumerate(['Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', '???', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'])}; TYPE['Fairy'] = 0x17

import struct
from gba_emu import ROM
G.ROM32 = lambda off: struct.unpack('<I', ROM[off:off + 4])[0]
def aid(n): return AB.index(n) if n else 0
def mon(ability='', item='', hp=200, max_hp=200, types=NORMAL, status1=0, level=50):
    return dict(species=143, level=level, stats=[max_hp, 120, 120, 100, 120, 120], hp=hp, types=types, ability=aid(ability),
                item=ITEM[item] if item else 0, status1=status1)

class Rules(DamageOracle):
    def field(self, atk, dfd, move='Tackle', weather=''):
        self.reset()
        self.w32(G.G_NEW_BS_PTR, G.NEW_BS); self.w32(G.G_BATTLE_STRUCT_PTR, G.BATTLE_STRUCT)
        self.w32(G_RESOURCES, RES)
        for i in range(8): self.w32(RES + 4 * i, FLAGS + 0x200 * i)
        self.w32(G.BATTLE_TYPE, 0x8); self.w8(G.G_BATTLERS_COUNT, 2)
        for i in range(2): self.w16(G.G_BATTLER_PARTY_INDEXES + 2 * i, 0); self.w8(G.G_BATTLER_POSITIONS + i, i)
        for party, b in ((0x02024284, atk), (0x0202402C, dfd)):
            self.call(0x0803DA54, party, b['species'], b['level'], 31, stack=(0, 0, 0, 0))
        self.battler(0, atk); self.battler(1, dfd)
        self.w8(G.G_BANK_ATTACKER, 0); self.w8(G.G_BANK_TARGET, 1)
        m = MOVE[move]['i']
        self.w16(G.G_CURRENT_MOVE, m); self.w16(G.G_CHOSEN_MOVE, m); self.w16(G.G_BATTLE_MONS + 0x0C, m)
        self.w8(G.BATTLE_STRUCT + 0x13, TYPE[MOVE[move]['t']])      # gBattleStruct->dynamicMoveType: the canceler sets it
        self.w16(G.G_BATTLE_WEATHER, G.WEATHER[weather])
        for b in range(2): self.w8(G.NEW_BS + G.NEW_BS_CRIT_MULT + b, 10)
    def run(self, op, args=b''):
        self.mu.mem_write(G.SCRIPT, bytes([op]) + args + bytes(16)); self.w32(G.G_SCRIPT_PTR, G.SCRIPT)
        self.call(CMD(op)); return self.r32(G.G_SCRIPT_PTR)
    # ---- the rules ----
    def absorb(self, ability, move):
        """The ability routine for a move that has reached its target: a script of its own (it stops there), or nothing."""
        self.field(mon(), mon(ability, hp=100), move); self.w32(G.G_SCRIPT_PTR, G.SCRIPT)
        kind = 2 if ability in ('Soundproof', 'Overcoat', 'Bulletproof') else 3
        return self.call(ABILITY_BATTLE_EFFECTS, kind, 1, 0, 0, stack=(MOVE[move]['i'],)) & 0xFF
    def sturdy(self, atk_ability, holder='Sturdy', item=''):
        self.field(mon(atk_ability, level=100), mon(holder, item, hp=30, max_hp=30), 'Hyper Beam')
        self.run(0x00)                                        # the attack canceler: Mold Breaker switches abilities off here
        self.mu.mem_write(G.SCRIPT, bytes([5, 6, 7, 0])); self.w32(G.G_SCRIPT_PTR, G.SCRIPT)
        for op in (5, 6, 7): self.call(CMD(op))
        return self.r32(G.G_BATTLE_MOVE_DAMAGE)
    def lower(self, ability, stat, self_inflicted=False, move='Tackle', by=1):
        """statbuffchange: lower one stat (1 Atk, 2 Def, 3 Spe, 4 SpA, 5 SpD); the stage it ends on (0 = unchanged)."""
        who = 0 if self_inflicted else 1
        self.field(mon(ability if who == 0 else ''), mon(ability if who == 1 else ''), move)
        self.w8(self.changer, 0x80 | (by << 4) | stat)
        self.run(0x89, bytes([(0xC1 if self_inflicted else 0x01)]) + FAIL.to_bytes(4, 'little'))
        return self.r8(G.G_BATTLE_MONS + 0x58 * who + 0x18 + stat) - 6
    changer = G_STAT_CHANGER
    def destiny(self):
        self.field(mon(), mon())
        a = G.G_BATTLE_MONS + 0x50; self.w32(a, STATUS2_DESTINY_BOND); self.run(0x00)
        return bool(self.r32(a) & STATUS2_DESTINY_BOND)
    def end_turn(self, ability, weather):
        self.field(mon(ability), mon(), weather=weather); self.w32(G.G_SCRIPT_PTR, G.SCRIPT); self.w32(G.G_BATTLE_MOVE_DAMAGE, 0)
        hit = self.call(ABILITY_BATTLE_EFFECTS, 1, 0, 0, 0, stack=(0,)) & 0xFF
        d = self.r32(G.G_BATTLE_MOVE_DAMAGE); return (hit, d - (1 << 32) if d >> 31 else d)

if __name__ == '__main__':
    g = Rules()
    print('Destiny Bond still up once the user moves again:', g.destiny())
    for ab in ('', 'Mold Breaker'):
        print(f'Hyper Beam by {ab or "no ability"} into a full-HP Sturdy (30 HP): {g.sturdy(ab)}; into a Focus Sash: {g.sturdy(ab, "", "Focus Sash")}')
    for ab in ('Solar Power', 'Dry Skin'):
        for w in ('sun', 'rain', ''): print(f'end of turn, {ab} in {w or "clear"} (200 HP): {g.end_turn(ab, w)}')
    for ab, mv in (('Volt Absorb', 'Thunder Wave'), ('Lightning Rod', 'Thunder Wave'), ('Motor Drive', 'Thunder Wave'), ('Sap Sipper', 'Sleep Powder'),
                   ('Sap Sipper', 'Leech Seed'), ('Sap Sipper', 'Spore'), ('Flash Fire', 'Will-O-Wisp'), ('Water Absorb', 'Soak'), ('Storm Drain', 'Soak'),
                   ('Soundproof', 'Growl'), ('Soundproof', 'Sing'), ('Soundproof', 'Parting Shot'), ('Overcoat', 'Sleep Powder'), ('Sap Sipper', 'Thunder Wave')):
        print(f'{mv} into {ab}: {"stopped" if g.absorb(ab, mv) else "lands"}')
    for ab in ('', 'Clear Body', 'Hyper Cutter', 'Bad Company'):
        print(f'{ab or "none"}: a foe lowers Atk {g.lower(ab, 1)}, Def {g.lower(ab, 2)}; its own move lowers Def {g.lower(ab, 2, True)}, SpA by 2 {g.lower(ab, 4, True, by=2)}')
