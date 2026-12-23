"""Download the galaxies with measured redshifts of DESI DR1 and SDSS DR18 (HATS files at data.lsdb.io) to raw/galaxies/."""
import csv
import io
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests

from pipeline import fetch_gaia as gaia

OUT = 'raw/galaxies'
DESI = 'https://data.lsdb.io/hats/desi/desi_dr1_zcat/desi_dr1_zcat'
SDSS = 'https://data.lsdb.io/hats/sdss_dr18_specphotoall'


def text(v) -> np.ndarray:
    return np.array([x.decode() if isinstance(x, bytes) else str(x) for x in v])


def desi(col) -> dict:
    kind = text(col['SPECTYPE'])
    ok = (col['ZWARN'] == 0) & col['ZCAT_PRIMARY'].astype(bool) & np.isin(kind, ['GALAXY', 'QSO']) & (col['Z'] > 0.002)
    with np.errstate(all='ignore'):
        r = 22.5 - 2.5 * np.log10(col['FLUX_R'])
        g = 22.5 - 2.5 * np.log10(col['FLUX_G'])
    return {'ra': col['TARGET_RA'][ok], 'dec': col['TARGET_DEC'][ok], 'z': col['Z'][ok], 'r': r[ok], 'g_r': (g - r)[ok], 'qso': kind[ok] == 'QSO'}


def sdss(col) -> dict:
    kind = text(col['class'])
    ok = (col['zWarning'] == 0) & col['sciencePrimary'].astype(bool) & np.isin(kind, ['GALAXY', 'QSO']) & (col['z'] > 0.002)
    r = col['modelMag_r']
    return {'ra': col['ra'][ok], 'dec': col['dec'][ok], 'z': col['z'][ok], 'r': r[ok], 'g_r': (col['modelMag_g'] - r)[ok], 'qso': kind[ok] == 'QSO'}


SURVEYS = {
    'desi': (DESI, desi, ['TARGET_RA', 'TARGET_DEC', 'Z', 'ZWARN', 'SPECTYPE', 'ZCAT_PRIMARY', 'FLUX_G', 'FLUX_R']),
    'sdss': (SDSS, sdss, ['ra', 'dec', 'z', 'zWarning', 'class', 'sciencePrimary', 'modelMag_g', 'modelMag_r']),
}


def fetch(name: str) -> int:
    base, pick, cols = SURVEYS[name]
    gaia.COLS = cols
    rows = list(csv.DictReader(io.StringIO(requests.get(f'{base}/partition_info.csv', timeout=60).text)))
    with ThreadPoolExecutor(8) as pool, ThreadPoolExecutor(4) as files:
        def one(r):
            pix = int(r['Npix'])
            t = gaia.read_columns(f"{base}/dataset/Norder={r['Norder']}/Dir={pix // 10000 * 10000}/Npix={pix}.parquet", pool)
            return pick({c: t[c].to_numpy(zero_copy_only=False) for c in cols})
        parts = list(files.map(one, rows))
    out = {k: np.concatenate([p[k] for p in parts]) for k in parts[0]}
    np.savez(f'{OUT}/{name}.npz', **{k: v.astype(np.float32) if v.dtype == np.float64 and k not in ('ra', 'dec') else v for k, v in out.items()})
    return len(out['z'])


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name in SURVEYS:
        print(name, fetch(name), file=sys.stderr, flush=True)
