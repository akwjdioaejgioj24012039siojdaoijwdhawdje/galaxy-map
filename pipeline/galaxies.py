"""Everything beyond the Milky Way: galaxies.json (about 10,000 that can be visited, from OpenNGC) and cosmos.bin (a map of
far galaxies and quasars from DESI and SDSS, each only a point)."""
import json
import os
import sys

if __name__ == '__main__' and __package__ in (None, ''):
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np
import pandas as pd

from pipeline.coords import equatorial_to_scene
from pipeline.gaia_octree import STAR, pack_xyz

RAW = 'raw/galaxies'
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'data')
H0, OMEGA_M, C = 70.0, 0.3, 299792.458

# Published distances (Mpc) of near galaxies, whose own motion hides the expansion of space: McConnachie 2012 for the Local
# Group, otherwise the usual values from Cepheids and the brightest red giants.
NEAR = {
    'ESO056-115': 0.0496, 'NGC0292': 0.0624, 'ESO351-030': 0.086, 'PGC088608': 0.086, 'ESO356-004': 0.147, 'UGC05470': 0.254, 'NGC6822': 0.459,
    'NGC0185': 0.617, 'NGC0147': 0.676, 'NGC0205': 0.824, 'NGC0221': 0.805, 'NGC0224': 0.778, 'NGC0598': 0.85, 'IC1613': 0.755, 'IC0010': 0.794,
    'PGC000143': 0.93, 'PGC029653': 1.43, 'UGC05373': 1.43, 'NGC3109': 1.3, 'NGC0055': 2.0, 'NGC0300': 1.9, 'NGC0404': 3.1, 'NGC1569': 3.4,
    'IC0342': 3.3, 'NGC2403': 3.2, 'NGC2366': 3.2, 'NGC3031': 3.6, 'NGC3034': 3.6, 'NGC3077': 3.8, 'NGC2976': 3.6, 'IC2574': 4.0, 'NGC4236': 4.4,
    'NGC0247': 3.6, 'NGC0253': 3.5, 'NGC7793': 3.6, 'NGC0045': 6.7, 'NGC4945': 3.7, 'NGC5128': 3.8, 'NGC5236': 4.9, 'NGC5253': 3.6, 'NGC5102': 3.7,
    'ESO097-013': 4.2, 'NGC4449': 4.3, 'NGC4214': 2.9, 'NGC4395': 4.6, 'NGC4244': 4.4, 'NGC4163': 2.9, 'NGC4190': 2.8, 'NGC4736': 4.4, 'NGC4826': 5.3,
    'NGC5055': 8.9, 'NGC5194': 8.6, 'NGC5195': 8.6, 'NGC5457': 6.7, 'NGC5474': 6.8, 'NGC5204': 4.6, 'NGC5585': 7.0, 'NGC6503': 6.3, 'NGC6946': 7.7,
    'NGC4258': 7.6, 'NGC4490': 7.1, 'NGC4485': 7.1, 'NGC4631': 7.4, 'NGC4656': 7.4, 'NGC4594': 9.6, 'NGC4605': 5.5, 'NGC1313': 4.3, 'NGC1705': 5.2,
    'NGC2683': 9.4, 'NGC2903': 9.3, 'NGC2841': 14.6, 'NGC3115': 9.7, 'NGC3344': 9.8, 'NGC3351': 10.0, 'NGC3368': 10.4, 'NGC3379': 10.6, 'NGC3384': 11.0,
    'NGC3521': 11.0, 'NGC3623': 11.0, 'NGC3627': 10.5, 'NGC3628': 10.0, 'NGC4565': 12.0, 'NGC0628': 9.8, 'NGC0891': 9.1, 'NGC1023': 10.4,
    'NGC1068': 14.0, 'NGC1300': 19.0, 'NGC1365': 18.1, 'NGC1316': 20.8, 'NGC4038': 22.0, 'NGC4039': 22.0, 'NGC7331': 14.7, 'NGC7320': 14.0,
    'NGC6744': 9.4, 'NGC1097': 14.0, 'NGC3184': 11.7, 'NGC3198': 13.8, 'NGC4559': 8.9, 'NGC5907': 17.0, 'NGC2915': 4.1, 'NGC4527': 14.1, 'NGC4536': 14.8,
    'NGC4651': 26.7, 'NGC2685': 15.0, 'NGC1560': 3.0, 'NGC2976': 3.6, 'NGC3741': 3.2, 'NGC5408': 4.8, 'NGC5264': 4.5, 'NGC4068': 4.4, 'NGC5238': 4.5,
    'NGC0625': 3.9, 'NGC1744': 10.0, 'NGC4144': 6.9, 'NGC2537': 6.9, 'NGC6789': 3.6, 'IC5152': 1.95, 'IC4662': 2.6, 'IC1727': 7.5, 'IC4182': 4.4,
}

# Galaxy clusters: centre (deg), radius on the sky (deg), speeds (km/s), distance and depth (Mpc). Inside one, galaxies rush
# about at up to 1,000 km/s, so their redshifts would smear it into a long finger pointing at us.
CLUSTERS = [
    ('Virgo', 187.7, 12.4, 9.0, -700, 2800, 16.5, 1.2),
    ('Fornax', 54.6, -35.5, 4.0, 600, 2500, 19.3, 0.6),
    ('Perseus', 49.95, 41.5, 1.8, 3000, 8000, 73.0, 1.2),
    ('Coma', 194.95, 27.98, 1.7, 4500, 9500, 100.0, 1.6),
]

# Familiar names, and those OpenNGC has as nicknames of little use
NAMES = {
    'NGC0598': 'Triangulum Galaxy', 'NGC4486': 'Messier 87', 'NGC0253': 'Sculptor Galaxy', 'NGC5457': 'Pinwheel Galaxy', 'NGC0055': 'NGC 55',
    'NGC4038': 'Antennae Galaxies', 'NGC5128': 'Centaurus A', 'NGC1365': 'Great Barred Spiral Galaxy', 'NGC4258': 'Messier 106', 'NGC4254': 'Messier 99',
    'NGC4826': 'Black Eye Galaxy', 'NGC5236': 'Southern Pinwheel Galaxy', 'NGC4490': 'Cocoon Galaxy', 'NGC3115': 'Spindle Galaxy',
    'NGC4435': 'NGC 4435', 'NGC4438': 'NGC 4438', 'NGC4567': 'NGC 4567', 'NGC4568': 'NGC 4568', 'NGC1317': 'NGC 1317', 'PGC000143': 'WLM Galaxy',
    'ESO351-030': 'Sculptor Dwarf Galaxy', 'ESO356-004': 'Fornax Dwarf Galaxy', 'PGC088608': 'Sextans Dwarf Galaxy', 'UGC05470': 'Leo I',
    'NGC2537': 'Bear Paw Galaxy', 'NGC3628': 'Hamburger Galaxy', 'NGC4631': 'Whale Galaxy', 'NGC7320': 'NGC 7320', 'NGC4594': 'Sombrero Galaxy',
    'NGC3561': 'NGC 3561', 'IC2574': "Coddington's Nebula", 'NGC5907': 'Splinter Galaxy', 'NGC6744': 'NGC 6744', 'NGC2573': 'NGC 2573', 'NGC3172': 'NGC 3172',
}

TYPES = ['spiral', 'barred', 'lenticular', 'elliptical', 'irregular']


def comoving_mpc(z) -> np.ndarray:
    grid = np.linspace(0, 8, 8001)
    f = 1 / np.sqrt(OMEGA_M * (1 + grid) ** 3 + 1 - OMEGA_M)
    d = np.concatenate([[0], np.cumsum((f[1:] + f[:-1]) / 2 * np.diff(grid))]) * C / H0
    return np.interp(z, grid, d)


def kind_of(hubble: str) -> int:
    h = str(hubble)
    if h.startswith(('I',)) or h in ('Sm', 'SBm', 'SABm'):
        return 4
    if h.startswith('E') and 'S0' not in h:
        return 3
    if h.startswith(('S0', 'E-S0')):
        return 2
    return 1 if h.startswith(('SB', 'SAB')) else 0


def pretty(name: str) -> str:
    """NGC0224 -> NGC 224"""
    import re
    m = re.match(r'^(NGC|IC|PGC|UGC)0*(\d+)(.*)$', name)
    return f'{m[1]} {m[2]}{m[3]}' if m else name


def _deg(text, hours=False) -> float:
    s = str(text)
    sign = -1 if s.startswith('-') else 1
    a, b, c = (float(x) for x in s.lstrip('+-').split(':'))
    return sign * (a + b / 60 + c / 3600) * (15 if hours else 1)


def visitable(raw=RAW) -> list:
    """Rows of galaxies.json: name, other names, x, y, z (kpc), radius (kpc), axis ratio, pole x, y, z, kind, absolute
    magnitude, 1 when the distance comes from the redshift, Hubble type."""
    df = pd.concat([pd.read_csv(f'{raw}/{f}.csv', sep=';', dtype={'M': str, 'NGC': str, 'IC': str}) for f in ('NGC', 'addendum')])
    df = df[df['Type'].isin(['G', 'GPair', 'GTrpl', 'GGroup']) & df['RA'].notna() & df['MajAx'].notna()]
    rng = np.random.default_rng(31)
    rows = []
    for r in df.to_dict('records'):
        ra, dec = _deg(r['RA'], True), _deg(r['Dec'])
        out = equatorial_to_scene(ra, dec, 1.0)
        cz = r['RadVel']
        rough = 1
        if r['Name'] in NEAR:
            dist, rough = NEAR[r['Name']], 0
        else:
            if not np.isfinite(cz):
                continue
            dist = None
            for _, cra, cdec, rad, lo, hi, d, depth in CLUSTERS:
                if lo < cz < hi and np.degrees(np.arccos(np.clip(out @ equatorial_to_scene(cra, cdec, 1.0), -1, 1))) < rad:
                    dist = d + depth * float(np.clip(rng.normal(), -2, 2))
            if dist is None:
                # against the Local Group, which falls toward nothing in particular; scene x is l = 0, -z is l = 90
                v = cz - 300 * out[2]
                if v < 350:
                    continue  # its own motion counts for more than the expansion: the distance would be a guess
                dist = float(comoving_mpc(v / C))
        major = float(r['MajAx']) / 60
        q = float(r['MinAx']) / float(r['MajAx']) if np.isfinite(r['MinAx']) else 0.7
        q = min(1.0, max(0.1, q))
        if r['Name'] == 'NGC4594':
            q = 0.17  # its wide halo hides that the disc is seen from the side, 6 degrees above it
        kind = kind_of(r['Hubble'])
        pa = np.radians(r['PosAng'] if np.isfinite(r['PosAng']) else rng.uniform(0, 180))
        north, east = equatorial_to_scene(ra, dec + 90, 1.0), equatorial_to_scene(ra + 90, 0, 1.0)
        minor = np.cos(pa) * east - np.sin(pa) * north
        if kind == 3:
            pole = minor  # its true tilt can't be told: as if seen from the side
        else:
            q0 = 0.13
            c = np.sqrt(max(0.0, (q * q - q0 * q0) / (1 - q0 * q0)))
            side = 1 if r['Name'] == 'NGC0224' or rng.random() < 0.5 else -1
            pole = c * -out + side * np.sqrt(1 - c * c) * minor
        mag = r['B-Mag'] if np.isfinite(r['B-Mag']) else r['V-Mag'] + 0.8 if np.isfinite(r['V-Mag']) else 14.0
        # some magnitudes belong to a star in front, so they have to go with the galaxy's size
        radius = dist * 1000 * np.radians(major) / 2
        usual = -20.2 - 5 * np.log10(max(radius, 0.2) / 15)
        absmag = float(np.clip(mag - 5 * np.log10(dist * 1e5), usual - 2, usual + 3))
        code, common = pretty(r['Name']), [c.strip() for c in str(r['Common names']).split(',')] if isinstance(r['Common names'], str) else []
        messier = f"Messier {int(float(r['M']))}" if isinstance(r['M'], str) else ''
        names = [n for n in dict.fromkeys([NAMES.get(r['Name'], ''), *common, messier, code]) if n]
        if messier:
            names.append(messier.replace('Messier ', 'M'))
        ids = str(r['Identifiers'])
        names += [f'PGC {int(i[4:])}' for i in ids.split(',') if i.startswith('PGC ') and i[4:].isdigit()][:1]
        pos = out * dist * 1000
        rows.append([names[0], '; '.join(names[1:]), *(round(float(p), 2) for p in pos), round(radius, 2), round(q, 2),
                     *(round(float(p), 3) for p in pole), kind, round(absmag, 1), rough, '' if str(r['Hubble']) == 'nan' else r['Hubble']])
    rows.sort(key=lambda r: r[11])  # most luminous first
    return rows


# how many galaxies between two redshifts are kept (the most luminous ones), and how many quasars
SHELLS = [(0.003, 0.03, 60_000), (0.03, 0.06, 110_000), (0.06, 0.1, 110_000), (0.1, 0.2, 120_000), (0.2, 0.5, 80_000), (0.5, 1.6, 60_000)]
QUASARS = 60_000
HALF = 1.0e10  # pc


def cosmos(raw=RAW) -> np.ndarray:
    parts = {k: [] for k in ('ra', 'dec', 'z', 'r', 'g_r', 'qso')}
    for name in ('desi', 'sdss'):
        with np.load(f'{raw}/{name}.npz') as f:
            for k in parts:
                parts[k].append(f[k])
    d = {k: np.concatenate(v) for k, v in parts.items()}
    rng = np.random.default_rng(7)
    dist = comoving_mpc(d['z']) * 1e6
    lum = 5 * np.log10(dist * (1 + d['z']) / 10)
    absmag = d['r'] - lum
    ok = np.isfinite(absmag) & (absmag > -30) & (absmag < -12) & (d['z'] < 5)
    # both surveys may have seen a galaxy: one per spot of 10 arcseconds
    spot = np.round(d['dec'] * 360).astype(np.int64) * 10_000_000 + np.round(d['ra'] * np.cos(np.radians(d['dec'])) * 360).astype(np.int64)
    keep = []
    for lo, hi, n in SHELLS:
        i = np.flatnonzero(ok & ~d['qso'] & (d['z'] >= lo) & (d['z'] < hi))
        i = i[np.unique(spot[i], return_index=True)[1]]
        # partly by luminosity, so that a shell doesn't end where the survey gets too shallow for faint ones
        keep.append(i[np.argsort(absmag[i] + rng.normal(0, 0.7, len(i)))[:n]])
    i = np.flatnonzero(ok & d['qso'])
    keep.append(rng.choice(i, min(QUASARS, len(i)), replace=False))
    i = rng.permutation(np.concatenate(keep))  # so that any first part of the file is a fair sample
    rec = np.zeros(len(i), dtype=STAR)
    rec['xyz'] = pack_xyz(equatorial_to_scene(d['ra'][i], d['dec'][i], dist[i]), (0, 0, 0), HALF)
    colour = np.nan_to_num(d['g_r'][i], nan=0.8, posinf=0.8, neginf=0.8) - 1.6 * np.minimum(d['z'][i], 0.4)  # redshift alone reddens a galaxy
    rec['bq'] = np.where(d['qso'][i], 255, np.round(np.clip((colour - 0.1) / 0.8, 0, 1) * 254))
    rec['aq'] = np.round(np.clip((absmag[i] + 26) * 20, 0, 255))
    return rec


if __name__ == '__main__':
    rows = visitable()
    with open(f'{OUT}/galaxies.json', 'w') as f:
        json.dump(rows, f, separators=(',', ':'), ensure_ascii=False)
    rec = cosmos()
    rec.tofile(f'{OUT}/cosmos.bin')
    print(f'{len(rows)} galaxies to visit, {len(rec)} far ones', file=sys.stderr)
