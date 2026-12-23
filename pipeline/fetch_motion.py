"""Download how the stars already fetched by fetch_gaia.py move: Gaia DR4 proper motion and radial velocity.

Writes OUT_DIR/<same name>.npz with float32 arrays pmra, pmdec (mas/yr) and rv (km/s; NaN when not measured), one value for
each star of the file of that name in RAW_DIR. Resumable: skips existing files.
"""
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import numpy as np

from pipeline import fetch_gaia as gaia

RAW = 'raw/gaia_dr4'
OUT = 'raw/gaia_dr4_motion'
gaia.COLS = ['source_id', 'pmra', 'pmdec', 'radial_velocity']


def fetch(name: str) -> int:
    out = f'{OUT}/{name}'
    if os.path.exists(out):
        return 0
    order, pix = name[:-4].split('_')
    with np.load(f'{RAW}/{name}') as z:
        want = z['source_id']
    if not hasattr(gaia.local, 'pool'):
        gaia.local.pool = ThreadPoolExecutor(gaia.CONNECTIONS)
    try:
        t = gaia.read_columns(f'{gaia.BASE}/dataset/Norder={order}/Dir={int(pix) // 10000 * 10000}/Npix={pix}.parquet', gaia.local.pool)
    except OSError as err:
        print('FAILED', err, flush=True)
        return 0
    ids = t['source_id'].to_numpy()
    by = np.argsort(ids)
    at = by[np.minimum(np.searchsorted(ids, want, sorter=by), len(ids) - 1)]
    if not (ids[at] == want).all():
        raise ValueError(f'{name}: stars missing')
    col = {new: t[old].to_numpy(zero_copy_only=False)[at].astype(np.float32) for new, old in (('pmra', 'pmra'), ('pmdec', 'pmdec'), ('rv', 'radial_velocity'))}
    np.savez(f'{out}.tmp.npz', **col)
    os.replace(f'{out}.tmp.npz', out)
    return len(want)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    names = sorted(n for n in os.listdir(RAW) if n.endswith('.npz') and not n.endswith('.tmp.npz'))
    start = time.time()
    with ProcessPoolExecutor(gaia.PROCESSES) as pool:
        for done, _ in enumerate(pool.map(fetch, names), 1):
            if done % 20 == 0:
                print(f'{done}/{len(names)} files, {time.time() - start:.0f}s', flush=True)
    print('DONE', file=sys.stderr)
