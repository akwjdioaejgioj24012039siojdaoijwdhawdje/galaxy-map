"""Gaia octree tiles: brightest MAX_STARS Gaia stars (minus HYG crossmatches) -> manifest.json and packs of them:
p_<k>.bin (stars), v_<k>.bin (how they move), n_<k>.bin (their source ids)."""
import glob
import json
import os
import sys
from dataclasses import dataclass, field

if __name__ == '__main__' and __package__ in (None, ''):  # allow `python3 pipeline/gaia_octree.py`
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np
from scipy.spatial import cKDTree

from pipeline.coords import equatorial_to_scene
from pipeline.healpix import pack_ids
from pipeline.motion import motion_file, pack_velocity, velocity
from pipeline.hyg import SRC as HYG_SRC, load_hyg, quantise_absmag, quantise_bp_rp

RAW_DIR = 'raw/gaia_dr4'
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                       'public', 'data', 'gaia')
MAX_STARS = 10_000_000
MATCH_ARCSEC = 2.0
MATCH_DMAG = 1.5
MATCH_PC = 0.05  # 3D duplicate radius (catches high-proper-motion stars that escape the sky match)
STAR = np.dtype([('xyz', '<u8'), ('bq', 'u1'), ('aq', 'u1')])  # 10 bytes; src/data/decode.ts reads it
STEPS = 1 << 21  # per side of a node's cube


def _unit(ra_deg, dec_deg):
    ra, dec = np.radians(ra_deg), np.radians(dec_deg)
    return np.column_stack([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)])


class HygMatcher:
    """Flags Gaia stars lying within MATCH_ARCSEC on the sky, or MATCH_PC in 3D (when positions are given),
    of an HYG star with similar magnitude."""

    def __init__(self, hyg_ra_deg, hyg_dec_deg, hyg_mag, hyg_pos=None):
        self.mag = np.asarray(hyg_mag, dtype=np.float64)
        self.tree = cKDTree(_unit(hyg_ra_deg, hyg_dec_deg))
        self.tree3 = cKDTree(np.asarray(hyg_pos, dtype=np.float64)) if hyg_pos is not None and len(self.mag) else None
        self.chord = 2.0 * np.sin(np.radians(MATCH_ARCSEC / 3600.0) / 2.0)

    def is_match(self, ra_deg, dec_deg, gmag, pos=None) -> np.ndarray:
        n = len(ra_deg)
        out = np.zeros(n, dtype=bool)
        if n == 0 or len(self.mag) == 0:
            return out
        k = min(3, len(self.mag))
        g = np.asarray(gmag, dtype=np.float64)

        def scan(tree, q, bound):
            d, j = tree.query(q, k=k, distance_upper_bound=bound)
            d, j = d.reshape(n, k), j.reshape(n, k)
            res = np.zeros(n, dtype=bool)
            for c in range(k):
                found = np.isfinite(d[:, c])
                jj = np.where(found, j[:, c], 0)
                res |= found & (np.abs(g - self.mag[jj]) < MATCH_DMAG)
            return res

        out |= scan(self.tree, _unit(ra_deg, dec_deg), self.chord)
        if pos is not None and self.tree3 is not None:
            pos = np.asarray(pos, dtype=np.float64)
            fin = np.isfinite(pos).all(axis=1)
            if fin.any():
                sub = np.zeros(n, dtype=bool)
                idx = np.flatnonzero(fin)
                d, j = self.tree3.query(pos[idx], k=k, distance_upper_bound=MATCH_PC)
                d, j = d.reshape(len(idx), k), j.reshape(len(idx), k)
                for c in range(k):
                    found = np.isfinite(d[:, c])
                    jj = np.where(found, j[:, c], 0)
                    sub[idx] |= found & (np.abs(g[idx] - self.mag[jj]) < MATCH_DMAG)
                out |= sub
        return out


def select_stars(files, matcher, max_stars=MAX_STARS) -> dict:
    """Keep the max_stars brightest (lowest gmag) stars that are not in HYG. Memory bounded: merges now and then."""
    moving = ('pmra', 'pmdec', 'rv')
    catalogue = ('source_id', 'ra', 'dec', 'parallax', 'gmag', 'bp_rp')
    fields = catalogue + moving
    parts, waiting, limit = [], 0, np.inf

    def merge():
        d = {f: np.concatenate([p[f] for p in parts]) for f in fields}
        _, first = np.unique(d['source_id'], return_index=True)  # partitions can repeat rows
        first.sort()
        if len(first) > max_stars:
            first = first[np.argpartition(d['gmag'][first], max_stars - 1)[:max_stars]]
        return {f: v[first] for f, v in d.items()}

    for path in files:
        with np.load(path) as z:
            d = {f: z[f] for f in catalogue}
        with np.load(motion_file(path)) as z:
            d.update({f: z[f] for f in moving})
        ok = ((d['gmag'] < limit) & (d['parallax'] > 0) & np.isfinite(d['ra']) & np.isfinite(d['dec'])
              & np.isfinite(d['parallax']))
        d = {f: v[ok] for f, v in d.items()}
        pos = equatorial_to_scene(d['ra'], d['dec'], 1000.0 / d['parallax'].astype(np.float64))
        ok = np.isfinite(pos).all(axis=1)
        ok[ok] = ~matcher.is_match(d['ra'][ok], d['dec'][ok], d['gmag'][ok], pos=pos[ok])
        parts.append({f: v[ok] for f, v in d.items()})
        waiting += int(ok.sum())
        if waiting > max_stars // 2 + 1_000_000:
            parts, waiting = [merge()], 0
            if len(parts[0]['gmag']) == max_stars:
                limit = parts[0]['gmag'].max()  # nothing fainter can get in any more
    return merge()


@dataclass
class Node:
    id: str
    center: tuple
    half: float
    idx: np.ndarray  # indices (into the input arrays) of stars stored at this node, luminous first
    children: list = field(default_factory=list)


def build_octree(pos: np.ndarray, absg: np.ndarray, node_cap: int = 20000, max_depth: int = 10, stats: dict = None) -> list:
    pos = np.asarray(pos, dtype=np.float32)
    absg = np.asarray(absg, dtype=np.float32)
    if len(pos) == 0:
        return []
    if not np.isfinite(pos).all():
        raise ValueError('build_octree: non-finite star positions')
    half = max(1000.0, float(np.ceil(np.abs(pos).max() / 1000.0) * 1000.0))
    order = np.argsort(absg, kind='stable')  # most luminous first
    nodes = []
    dropped = 0
    stack = [('r', (0.0, 0.0, 0.0), half, 0, order)]
    while stack:
        nid, c, h, depth, idx = stack.pop()
        mine, rest = idx[:node_cap], idx[node_cap:]
        if depth >= max_depth and len(rest):
            dropped += len(rest)  # cannot subdivide further: keep the most luminous, drop the rest
            rest = idx[:0]
        node = Node(nid, c, h, mine)
        nodes.append(node)
        if len(rest):
            p = pos[rest]
            code = ((p[:, 0] > c[0]).astype(np.int8) | ((p[:, 1] > c[1]).astype(np.int8) << 1)
                    | ((p[:, 2] > c[2]).astype(np.int8) << 2))
            for k in range(8):
                sub = rest[code == k]
                if len(sub) == 0:
                    continue
                q = h / 2.0
                cc = (c[0] + (q if k & 1 else -q), c[1] + (q if k & 2 else -q), c[2] + (q if k & 4 else -q))
                node.children.append(nid + str(k))
                stack.append((nid + str(k), cc, q, depth + 1, sub))
    if dropped:
        print(f'build_octree: dropped {dropped} stars at max_depth={max_depth}', file=sys.stderr)
    if stats is not None:
        stats['dropped'] = dropped
    nodes.sort(key=lambda n: (len(n.id), n.id))
    return nodes


PACK_BYTES = 2_000_000


def pack_xyz(pos, center, half) -> np.ndarray:
    """Positions in a cube as three 21-bit numbers in a u64, x lowest."""
    q = np.floor((pos.astype(np.float64) - np.asarray(center) + half) / (2 * half) * STEPS)
    q = np.clip(q, 0, STEPS - 1).astype(np.uint64)
    return q[:, 0] | (q[:, 1] << np.uint64(21)) | (q[:, 2] << np.uint64(42))


def unpack_xyz(xyz, center, half) -> np.ndarray:
    """What decodeNode() in src/data/decode.ts makes of them."""
    step = 2 * half / STEPS
    q = np.stack([(xyz >> np.uint64(21 * k)) & np.uint64(STEPS - 1) for k in range(3)], axis=-1).astype(np.float64)
    return (np.asarray(center) - half + step / 2 + q * step).astype(np.float32).astype(np.float64)


def write_tiles(nodes, pos, bq, aq, source_id, vel, half, out_dir=OUT_DIR, pack_bytes=PACK_BYTES) -> dict:
    """Write node records into packs p_<k>.bin of about pack_bytes, coarse levels first and neighbours together.

    Velocities (v_<k>.bin) and source ids (n_<k>.bin) are in the same order in files of their own, because the page needs
    them only when someone moves time, or for a star someone selects.
    Packs keep the file count low for static hosting. The manifest gives each node its pack (p) and byte offset (o).
    """
    os.makedirs(out_dir, exist_ok=True)
    for pattern in ('p_*.bin', 'v_*.bin', 'n_*.bin'):
        for f in glob.glob(os.path.join(out_dir, pattern)):
            os.remove(f)
    sid = np.asarray(source_id, dtype=np.int64).view(np.uint64)
    manifest = {'half': half, 'nodes': {}}
    packs, moves, order = [bytearray()], [bytearray()], [[]]
    for n in sorted(nodes, key=lambda n: (len(n.id), n.id)):
        i = n.idx
        rec = np.zeros(len(i), dtype=STAR)
        rec['xyz'], rec['bq'], rec['aq'] = pack_xyz(pos[i], n.center, n.half), bq[i], aq[i]
        data = rec.tobytes()
        if packs[-1] and len(packs[-1]) + len(data) > pack_bytes:
            packs.append(bytearray())
            moves.append(bytearray())
            order.append([])
        manifest['nodes'][n.id] = {'c': list(n.center), 'h': n.half, 'n': len(i), 'k': n.children,
                                   'p': len(packs) - 1, 'o': len(packs[-1])}
        packs[-1] += data
        moves[-1] += pack_velocity(vel[i]).tobytes()
        # the page works ids out from the positions it has, which are rounded
        order[-1].append((sid[i], unpack_xyz(rec['xyz'], n.center, n.half)))
    ids = [pack_ids(*(np.concatenate(x) for x in zip(*o))) for o in order]
    for kind, files in (('p', packs), ('v', moves), ('n', ids)):
        for k, data in enumerate(files):
            with open(os.path.join(out_dir, f'{kind}_{k}.bin'), 'wb') as f:
                f.write(data)
    with open(os.path.join(out_dir, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, separators=(',', ':'))
    sizes = [len(d) for d in packs]
    return {'nodes': len(nodes), 'packs': len(packs), 'total_bytes': sum(sizes), 'max_file_bytes': max(sizes)}


def build(raw_dir=RAW_DIR, hyg_src=HYG_SRC, out_dir=OUT_DIR, max_stars=MAX_STARS, node_cap=20000) -> dict:
    files = sorted(p for p in glob.glob(os.path.join(raw_dir, '*.npz')) if not p.endswith(('.tmp.npz', '.motion.npz')))
    h = load_hyg(hyg_src)
    matcher = HygMatcher(h['ra_deg'], h['dec_deg'], h['mag'], hyg_pos=h['pos'])
    s = select_stars(files, matcher, max_stars)
    plx = s['parallax'].astype(np.float64)
    dist = 1000.0 / plx
    pos = equatorial_to_scene(s['ra'], s['dec'], dist).astype(np.float32)
    absg = (s['gmag'].astype(np.float64) - 5.0 * np.log10(dist) + 5.0).astype(np.float32)
    ostats = {}
    nodes = build_octree(pos, absg, node_cap=node_cap, stats=ostats)
    half = float(max(1000.0, np.ceil(np.abs(pos).max() / 1000.0) * 1000.0)) if len(pos) else 1000.0
    stats = write_tiles(nodes, pos, quantise_bp_rp(s['bp_rp']), quantise_absmag(absg), s['source_id'],
                        velocity(s['ra'], s['dec'], dist, s['pmra'], s['pmdec'], s['rv']), half, out_dir)
    stats.update(stars=int(len(pos)), files=len(files), dropped=ostats['dropped'])
    return stats


if __name__ == '__main__':
    print(build(), file=sys.stderr)
