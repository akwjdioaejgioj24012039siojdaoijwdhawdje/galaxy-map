"""Gaia octree tiles: brightest MAX_STARS Gaia stars (minus HYG crossmatches) -> packs p_<k>.bin + manifest.json."""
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
from pipeline.hyg import SRC as HYG_SRC, load_hyg, quantise_absmag, quantise_bp_rp

RAW_DIR = 'raw/gaia_raw'
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                       'public', 'data', 'octree')
MAX_STARS = 2_000_000
MATCH_ARCSEC = 2.0
MATCH_DMAG = 1.5
MATCH_PC = 0.05  # 3D duplicate radius (catches high-proper-motion stars that escape the sky match)
BYTES_PER_STAR = 24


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
    """Stream files; keep the max_stars brightest (lowest gmag) non-HYG stars. Memory bounded."""
    fields = ('source_id', 'ra', 'dec', 'parallax', 'gmag', 'bp_rp')
    kept = {f: np.empty(0) for f in fields}
    kept['gmag'] = np.empty(0, dtype=np.float32)

    def trim(d, limit):
        if len(d['gmag']) <= limit:
            return d
        g = np.where(np.isnan(d['gmag']), np.inf, d['gmag'])
        sel = np.argpartition(g, limit - 1)[:limit]
        return {f: v[sel] for f, v in d.items()}

    for path in files:
        with np.load(path) as z:
            d = {f: z[f] for f in fields}
        ok = (~np.isnan(d['gmag']) & (d['parallax'] > 0) & np.isfinite(d['ra']) & np.isfinite(d['dec'])
              & np.isfinite(d['parallax']))
        if ok.any() and len(kept['gmag']) >= max_stars:
            ok &= d['gmag'] < np.nanmax(kept['gmag'])  # cheap pre-filter once full
        d = {f: v[ok] for f, v in d.items()}
        _, first = np.unique(d['source_id'], return_index=True)  # raw partitions repeat rows
        if len(first) < len(d['source_id']):
            d = {f: v[np.sort(first)] for f, v in d.items()}
        pos = equatorial_to_scene(d['ra'], d['dec'], 1000.0 / d['parallax'].astype(np.float64))
        fin = np.isfinite(pos).all(axis=1)
        d, pos = {f: v[fin] for f, v in d.items()}, pos[fin]
        drop = matcher.is_match(d['ra'], d['dec'], d['gmag'], pos=pos)
        d = {f: v[~drop] for f, v in d.items()}
        if len(kept['gmag']) == 0:
            kept = d
        else:
            kept = {f: np.concatenate([kept[f], d[f]]) for f in fields}
            _, first = np.unique(kept['source_id'], return_index=True)  # duplicates across files
            if len(first) < len(kept['source_id']):
                kept = {f: v[np.sort(first)] for f, v in kept.items()}
        if len(kept['gmag']) > max_stars:
            kept = trim(kept, max_stars)
    return trim(kept, max_stars)


@dataclass
class Node:
    id: str
    center: tuple
    half: float
    idx: np.ndarray  # indices (into the input arrays) of stars stored at this node, luminous first
    children: list = field(default_factory=list)


def build_octree(pos: np.ndarray, absg: np.ndarray, node_cap: int = 16384, max_depth: int = 10, stats: dict = None) -> list:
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


def write_tiles(nodes, pos, bq, aq, source_id, half, out_dir=OUT_DIR, pack_bytes=PACK_BYTES) -> dict:
    """Write node records into packs p_<k>.bin of about pack_bytes, coarse levels first and neighbours together.

    Packs keep the file count low for static hosting. The manifest gives each node its pack (p) and byte offset (o).
    """
    os.makedirs(out_dir, exist_ok=True)
    for pattern in ('n_*.bin', 'p_*.bin'):
        for f in glob.glob(os.path.join(out_dir, pattern)):
            os.remove(f)
    sid = np.asarray(source_id, dtype=np.int64).view(np.uint64)
    manifest = {'half': half, 'nodes': {}}
    packs = [bytearray()]
    for n in sorted(nodes, key=lambda n: (len(n.id), n.id)):
        i = n.idx
        rec = np.zeros(len(i), dtype=[('xyz', '<f4', 3), ('bq', 'u1'), ('aq', 'u1'), ('pad', '<u2'),
                                       ('lo', '<u4'), ('hi', '<u4')])
        rec['xyz'], rec['bq'], rec['aq'] = pos[i], bq[i], aq[i]
        rec['lo'] = (sid[i] & np.uint64(0xFFFFFFFF)).astype('<u4')
        rec['hi'] = (sid[i] >> np.uint64(32)).astype('<u4')
        data = rec.tobytes()
        if packs[-1] and len(packs[-1]) + len(data) > pack_bytes:
            packs.append(bytearray())
        manifest['nodes'][n.id] = {'c': list(n.center), 'h': n.half, 'n': len(i), 'k': n.children,
                                   'p': len(packs) - 1, 'o': len(packs[-1])}
        packs[-1] += data
    for k, data in enumerate(packs):
        with open(os.path.join(out_dir, f'p_{k}.bin'), 'wb') as f:
            f.write(data)
    with open(os.path.join(out_dir, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, separators=(',', ':'))
    sizes = [len(d) for d in packs]
    return {'nodes': len(nodes), 'packs': len(packs), 'total_bytes': sum(sizes), 'max_file_bytes': max(sizes)}


def build(raw_dir=RAW_DIR, hyg_src=HYG_SRC, out_dir=OUT_DIR, max_stars=MAX_STARS, node_cap=16384) -> dict:
    files = sorted(p for p in glob.glob(os.path.join(raw_dir, '*.npz')) if not p.endswith('.tmp.npz'))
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
    stats = write_tiles(nodes, pos, quantise_bp_rp(s['bp_rp']), quantise_absmag(absg), s['source_id'], half, out_dir)
    stats.update(stars=int(len(pos)), files=len(files), dropped=ostats['dropped'])
    return stats


if __name__ == '__main__':
    print(build(), file=sys.stderr)
