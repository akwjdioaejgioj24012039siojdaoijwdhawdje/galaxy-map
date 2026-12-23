"""How stars move, for the time slider: velocity relative to the Sun, in scene axes."""
import json
import glob
import os
import sys

if __name__ == '__main__' and __package__ in (None, ''):
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np
from scipy.spatial import cKDTree

from pipeline.coords import equatorial_to_scene

RAW = 'raw/gaia_dr4'
RAW_MOTION = 'raw/gaia_dr4_motion'
KMS_PER_ARCSEC_YEAR_PC = 4.74047
# the Sun's own drift against the average of the stars around it (Schoenrich et al. 2010), scene axes, km/s
SUN = np.array([11.1, 7.25, -12.24])
TOP_SPEED = 600.0  # km/s; src/core/time.ts has the same


def motion_file(path: str) -> str:
    return os.path.join(RAW_MOTION, os.path.basename(path)) if os.path.dirname(path) == RAW else f'{path[:-4]}.motion.npz'


def velocity(ra_deg, dec_deg, dist_pc, pmra, pmdec, rv) -> np.ndarray:
    """km/s. Stars whose speed toward or away from us isn't known (NaN) are taken to drift like the average star."""
    ra, dec = np.asarray(ra_deg, dtype=np.float64), np.asarray(dec_deg, dtype=np.float64)
    out = equatorial_to_scene(ra, dec, 1.0)
    east = equatorial_to_scene(ra + 90.0, 0.0 * dec, 1.0)
    north = equatorial_to_scene(ra, dec + 90.0, 1.0)
    rv = np.asarray(rv, dtype=np.float64)
    rv = np.where(np.isfinite(rv), rv, -(out @ SUN))
    k = KMS_PER_ARCSEC_YEAR_PC * np.asarray(dist_pc, dtype=np.float64) / 1000.0
    across = [np.nan_to_num(np.asarray(p, dtype=np.float64)) * k for p in (pmra, pmdec)]
    return out * rv[..., None] + east * across[0][..., None] + north * across[1][..., None]


def pack_velocity(v, dtype='i1') -> np.ndarray:
    """Square roots, so that slow stars keep more detail: v = sign(q) * (q / most)^2 * TOP_SPEED."""
    most = np.iinfo(dtype).max
    q = np.sqrt(np.minimum(np.abs(v) / TOP_SPEED, 1.0)) * most
    return (np.sign(v) * np.round(q)).astype(dtype)


def add_to_systems(path='public/data/systems.json', raw=RAW) -> int:
    """Gives planet systems that are not in HYG the velocity (`v`, km/s) of the Gaia star in the same place."""
    with open(path) as f:
        systems = json.load(f)
    todo = [s for s in systems if s['hyg'] is None]
    pos = np.array([s['pos'] for s in todo], dtype=np.float64)
    dist = np.linalg.norm(pos, axis=1)
    tree = cKDTree(pos / dist[:, None])
    best = np.full(len(todo), np.inf)
    found: list = [None] * len(todo)
    for file in sorted(glob.glob(os.path.join(raw, '*.npz'))):
        with np.load(file) as z:
            ra, dec, plx = z['ra'], z['dec'], z['parallax'].astype(np.float64)
        d, j = tree.query(equatorial_to_scene(ra, dec, 1.0), distance_upper_bound=np.radians(15 / 3600))
        near = np.flatnonzero(np.isfinite(d) & (plx > 0))
        near = near[np.abs(np.log(1000.0 / plx[near] / dist[j[near]])) < 0.25]
        if not len(near):
            continue
        with np.load(motion_file(file)) as z:
            v = velocity(ra[near], dec[near], 1000.0 / plx[near], z['pmra'][near], z['pmdec'][near], z['rv'][near])
        for i, vi in zip(near, v):
            if d[i] < best[j[i]]:
                best[j[i]], found[j[i]] = d[i], vi
    for s, v in zip(todo, found):
        s.pop('v', None)
        if v is not None:
            s['v'] = [round(float(x), 1) for x in v]
    with open(path, 'w') as f:
        json.dump(systems, f, separators=(',', ':'), ensure_ascii=False)
    return sum(v is not None for v in found)


if __name__ == '__main__':
    print(f'{add_to_systems()} planet systems now move', file=sys.stderr)
