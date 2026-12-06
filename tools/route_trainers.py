"""Which trainers along the routes you can't walk past.

A trainer battles you when you step into its line of sight (as far as its sight range in each way it faces, stopped by
anything solid). For every map with trainers, this walks the map's tiles the way the world walker does (walls on one
side, ledges one way, water and solid tiles closed, people standing still in the way) between its ways in and out:
each door or stairs, and each edge that joins the next map. A trainer is in your way when, with its line of sight
closed, some way out can no longer be reached from a way in that reached it before. That's the trainer you have to
fight to get through (Viridian Forest's Lass Anne, say), and which ways it stands between is kept.

The walk is the early game's: no Cut, Surf or Strength (a tree you could cut later may hide another way round). Map
scripts that stop you aren't run, and people who walk around don't block (as in the world walker).

usage: python3 tools/route_trainers.py data app/rrdata.json  ->  data/route_trainers.json
"""
import json
import os
import sys
from collections import deque

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
DATA = sys.argv[1] if len(sys.argv) > 1 else 'data'
APPDATA = sys.argv[2] if len(sys.argv) > 2 else 'app/rrdata.json'
sys.argv = [sys.argv[0], DATA, APPDATA, 'hardcore']     # world_logic reads these when it loads
import world_logic as W  # noqa: E402

S = W.new_game()
TRAINER_MAPS = json.load(open(os.path.join(DATA, 'trainer_maps.json')))
APP = json.load(open(APPDATA))
AREA_OF = {}
for a in APP['areas']:
    for p in a['parts']:
        AREA_OF.setdefault((p['g'], p['m']), a['n'])


def sight_tiles(m, ob):
    """The tiles a trainer sees from where it stands (its own tile too)."""
    out = {(ob['x'], ob['y'])}
    for d in W.FACING.get(ob['move'], 'NSWE' if ob['move'] in (1, 0x17, 0x18) else ''):
        dx, dy = W.DIRS[d]
        for k in range(1, min(ob['sight'], 8) + 1):
            tx, ty = ob['x'] + dx * k, ob['y'] + dy * k
            if not (0 <= tx < m['w'] and 0 <= ty < m['h']) or m['grid'][ty][tx][1]:
                break
            out.add((tx, ty))
    return out


def ports(mk, m):
    """The ways in and out: name -> the tiles you leave or arrive by (a door's tiles, a connection's edge)."""
    out = {}
    for w in m['warps']:
        if w['to'] == (127, 127) or w['to'][0] == 0 or not (0 <= w['x'] < m['w'] and 0 <= w['y'] < m['h']):
            continue
        out.setdefault('warp %d.%d' % w['to'], set()).add((w['x'], w['y']))
    for c in m['connections']:
        d = W.CONN.get(c['dir'])
        if not d:
            continue
        t = W.MAP(c['to'])
        if not t:
            continue
        edge = set()
        if d in 'NS':
            y = 0 if d == 'N' else m['h'] - 1
            for x in range(m['w']):
                if 0 <= x - c['offset'] < t['w']:
                    edge.add((x, y))
        else:
            x = 0 if d == 'W' else m['w'] - 1
            for y in range(m['h']):
                if 0 <= y - c['offset'] < t['h']:
                    edge.add((x, y))
        if edge:
            out.setdefault('edge %d.%d' % c['to'], set()).update(edge)
    return out


def reach(mk, m, block, closed, starts):
    """Tiles you can walk to from starts on this map, never stepping on closed (lines of sight)."""
    seen, q = set(), deque()
    for (x, y) in starts:
        if (x, y) in closed:
            continue
        t = W.tile(m, S, mk, x, y)
        q.append((x, y, t[2] if t[2] not in (0, 15) else 3))
    while q:
        x, y, z = q.popleft()
        if (x, y) in seen:
            continue
        seen.add((x, y))
        cur = W.tile(m, S, mk, x, y)
        for d, (dx, dy) in W.DIRS.items():
            nx, ny = x + dx, y + dy
            if not (0 <= nx < m['w'] and 0 <= ny < m['h']):
                continue
            nt = W.tile(m, S, mk, nx, ny)
            if cur[3] in W.WALL[d] or nt[3] in W.WALL[W.OPP[d]]:
                continue
            if W.LEDGE.get(nt[3]) == d:
                jx, jy = nx + dx, ny + dy
                if 0 <= jx < m['w'] and 0 <= jy < m['h'] and (jx, jy) not in block and (jx, jy) not in closed:
                    jt = W.tile(m, S, mk, jx, jy)
                    if not jt[1]:
                        q.append((jx, jy, jt[2] if jt[2] not in (0, 15) else z))
                continue
            is_warp = nt[3] in W.WARP_BEH and (nx, ny) in m['warp_at']
            if (nx, ny) in block or (nx, ny) in closed:
                continue
            if nt[3] in W.SURFABLE or nt[3] == W.WATERFALL:
                continue
            if nt[1] and not is_warp:
                continue
            if z not in (0, 15) and nt[2] not in (0, 15) and nt[2] != z:
                continue
            q.append((nx, ny, z if nt[2] == 15 else nt[2]))
    return seen


def analyse(mk):
    m = W.MAP(mk)
    if not m:
        return {}
    block, _, _ = W.objects_view(mk, S)
    trainers = []
    for ob in m['objects']:
        if ob['flag'] and ob['flag'] in S.flags:
            continue
        tid = W.trainer_of(ob)
        if tid is None or not ob['sight'] or not ob['trainer']:
            continue
        trainers.append((tid, ob))
    if not trainers:
        return {}
    P = ports(mk, m)
    names = sorted(P)
    # where each way in leads with no one in the way (trainers' own tiles stay solid: they stand there)
    base = {n: reach(mk, m, block, set(), P[n]) for n in names}
    out = {}
    for tid, ob in trainers:
        closed = sight_tiles(m, ob)
        cut = []
        for a in names:
            got = reach(mk, m, block, closed, P[a])
            for b in names:
                if b != a and base[a] & P[b] and not (got & P[b]):
                    cut.append([a, b])
        if cut:
            out.setdefault(str(tid), []).append({'map': '%d.%d' % mk, 'between': cut})
    return out


def main():
    maps = sorted({tuple(map(int, k.split('.'))) for v in TRAINER_MAPS.values() for k in v})
    res = {}
    for mk in maps:
        for tid, rows in analyse(mk).items():
            res.setdefault(tid, []).extend(rows)
    names = {k: f"{v['cls']} {v['n']}" for k, v in APP.get('trainers', {}).items()}
    json.dump(res, open(os.path.join(DATA, 'route_trainers.json'), 'w'), indent=0, sort_keys=True)
    for tid in sorted(res, key=int):
        rows = res[tid]
        where = ', '.join(sorted({AREA_OF.get(tuple(map(int, r['map'].split('.'))), r['map']) for r in rows}))
        print(f"{tid:>4} {names.get(tid, '?'):28} {where}: " + '; '.join(' / '.join('%s->%s' % (a, b) for a, b in r['between'][:3]) for r in rows))
    print(len(res), 'trainers in the way')


if __name__ == '__main__':
    main()
