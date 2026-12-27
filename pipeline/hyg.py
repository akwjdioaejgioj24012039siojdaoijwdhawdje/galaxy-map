"""HYG named-star layer: reads hyg_v41.csv, writes hyg_stars.bin, hyg_motion.bin (velocities) and hyg_meta.json."""
import json
import os
import re
import sys

if __name__ == '__main__' and __package__ in (None, ''):  # allow `python3 pipeline/hyg.py`
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np
import pandas as pd

from pipeline.coords import equatorial_to_scene
from pipeline.motion import pack_velocity, velocity

SRC = 'raw/src/hyg_v41.csv'
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'data')

GREEK = {
    'Alp': 'Alpha', 'Bet': 'Beta', 'Gam': 'Gamma', 'Del': 'Delta', 'Eps': 'Epsilon',
    'Zet': 'Zeta', 'Eta': 'Eta', 'The': 'Theta', 'Iot': 'Iota', 'Kap': 'Kappa',
    'Lam': 'Lambda', 'Mu': 'Mu', 'Nu': 'Nu', 'Xi': 'Xi', 'Omi': 'Omicron',
    'Pi': 'Pi', 'Rho': 'Rho', 'Sig': 'Sigma', 'Tau': 'Tau', 'Ups': 'Upsilon',
    'Phi': 'Phi', 'Chi': 'Chi', 'Psi': 'Psi', 'Ome': 'Omega',
}
UNKNOWN_DIST = 100000.0


def _s(v) -> str:
    if v is None:
        return ''
    if isinstance(v, float):
        if np.isnan(v):
            return ''
        if v.is_integer():
            return str(int(v))
    return str(v).strip()


def _bayer(row: dict) -> str:
    b, con = _s(row.get('bayer')), _s(row.get('con'))
    if not b or not con:
        return ''
    m = re.match(r'^([A-Za-z]+)(?:-?(\d+))?$', b)
    if not m or m.group(1) not in GREEK:
        return ''
    suffix = m.group(2)
    return f"{GREEK[m.group(1)]}{suffix if suffix else ''} {con}"


def _flamsteed(row: dict) -> str:
    f, con = _s(row.get('flam')), _s(row.get('con'))
    return f"{f} {con}" if f and con else ''


def _gliese(row: dict) -> str:
    gl = _s(row.get('gl'))
    if not gl:
        return ''
    m = re.match(r'^(?:GJ|Gl|NN|Wo)\s*(.*)$', gl, re.I)
    rest = m.group(1).strip() if m else gl
    return f"Gliese {rest}" if rest else ''


def _catalog_names(row: dict) -> list:
    """All non-fallback names in priority order (may be empty)."""
    names = [_s(row.get('proper')), _bayer(row), _flamsteed(row), _gliese(row)]
    hd, hip = _s(row.get('hd')), _s(row.get('hip'))
    names.append(f"HD {hd}" if hd else '')
    names.append(f"HIP {hip}" if hip else '')
    return [n for n in names if n]


def display_name(row: dict) -> str:
    names = _catalog_names(row)
    return names[0] if names else f"HYG {_s(row.get('id'))}"


def _read(path: str) -> pd.DataFrame:
    df = pd.read_csv(path, dtype={'bayer': str, 'flam': str, 'con': str, 'gl': str,
                                  'proper': str, 'hd': str, 'hip': str, 'spect': str,
                                  'bf': str, 'hr': str})
    for c in ('ra', 'dec', 'dist', 'mag', 'absmag', 'ci', 'pmra', 'pmdec', 'rv'):
        df[c] = pd.to_numeric(df[c], errors='coerce')
    ok = df['dist'].notna() & (df['dist'] < UNKNOWN_DIST) & df['ra'].notna() & df['dec'].notna()
    return df[ok].reset_index(drop=True)


def load_hyg(path: str) -> dict:
    """Stars kept in hyg_stars.bin, same row order. ra_deg/dec_deg in degrees."""
    df = _read(path)
    ra_deg, dec_deg = df['ra'].to_numpy(np.float64) * 15.0, df['dec'].to_numpy(np.float64)
    dist = df['dist'].to_numpy(np.float64)
    return {
        'pos': equatorial_to_scene(ra_deg, dec_deg, dist),
        'index': np.arange(len(df), dtype=np.int64),
        'ra_deg': df['ra'].to_numpy(np.float64) * 15.0,
        'dec_deg': df['dec'].to_numpy(np.float64),
        'mag': df['mag'].to_numpy(np.float64),
        'dist': df['dist'].to_numpy(np.float64),
        'hip': [_s(x) for x in df['hip']],
    }


def quantise_bp_rp(bp_rp: np.ndarray) -> np.ndarray:
    """BP-RP colour -> u8: round(clamp((c+0.5)/4.5,0,1)*255) capped at 254; 255 = unknown (NaN)."""
    bp_rp = np.asarray(bp_rp, dtype=np.float64)
    q = np.full(bp_rp.shape, 255, dtype=np.uint8)
    k = ~np.isnan(bp_rp)
    q[k] = np.minimum(np.round(np.clip((bp_rp[k] + 0.5) / 4.5, 0, 1) * 255), 254).astype(np.uint8)
    return q


def quantise_absmag(absmag: np.ndarray) -> np.ndarray:
    """Absolute magnitude -> u8: round(clamp((M+10)*10,0,254)); 255 = unknown (NaN)."""
    absmag = np.asarray(absmag, dtype=np.float64)
    q = np.full(absmag.shape, 255, dtype=np.uint8)
    k = ~np.isnan(absmag)
    q[k] = np.round(np.clip((absmag[k] + 10) * 10, 0, 254)).astype(np.uint8)
    return q


def build(src: str = SRC, out_dir: str = OUT_DIR) -> int:
    df = _read(src)
    n = len(df)
    xyz = equatorial_to_scene(df['ra'].to_numpy() * 15.0, df['dec'].to_numpy(),
                              df['dist'].to_numpy()).astype('<f4')

    # B-V -> Gaia-like BP-RP: rough linear approximation bp_rp = 1.06*ci + 0.06.
    bq = quantise_bp_rp(1.06 * df['ci'].to_numpy(np.float64) + 0.06)
    aq = quantise_absmag(df['absmag'].to_numpy(np.float64))

    flags = np.zeros(n, dtype='<u2')
    names = []
    for i, row in enumerate(df.to_dict('records')):
        cat = _catalog_names(row)
        if _s(row.get('proper')):
            flags[i] |= 1
        if not cat:
            continue
        extra = [x for x in cat[1:]]
        hr = _s(row.get('hr'))
        if hr:
            extra.append(f"HR {hr}")
        names.append([i, cat[0], '; '.join(extra), _s(row.get('spect'))])

    rec = np.zeros(n, dtype=[('xyz', '<f4', 3), ('bq', 'u1'), ('aq', 'u1'), ('flags', '<u2')])
    rec['xyz'], rec['bq'], rec['aq'], rec['flags'] = xyz, bq, aq, flags
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, 'hyg_stars.bin'), 'wb') as f:
        f.write(rec.tobytes())
    # HYG writes 0 when the speed toward or away from us isn't known
    rv = df['rv'].where(df['rv'] != 0).to_numpy(np.float64, copy=True)
    rv[df['proper'] == 'Proxima Centauri'] = -22.2  # HYG has -16; Kervella et al. 2017
    vel = velocity(df['ra'].to_numpy() * 15.0, df['dec'].to_numpy(), df['dist'].to_numpy(), df['pmra'], df['pmdec'], rv)
    # both stars of a pair go the same way: their own orbit, or a poor measurement of the fainter one, would part them
    row = pd.Series(np.arange(n), index=df['id'])
    first = row.reindex(df['comp_primary']).to_numpy()
    pair = np.isfinite(first)
    vel[pair] = vel[first[pair].astype(int)]
    vel[0] = 0  # the Sun is where we measure from
    with open(os.path.join(out_dir, 'hyg_motion.bin'), 'wb') as f:
        f.write(pack_velocity(vel, '<i2').tobytes())
    with open(os.path.join(out_dir, 'hyg_meta.json'), 'w') as f:
        json.dump({'count': n, 'names': names}, f, separators=(',', ':'))
    return n


if __name__ == '__main__':
    count = build()
    print(f'wrote {count} stars to {OUT_DIR}', file=sys.stderr)
