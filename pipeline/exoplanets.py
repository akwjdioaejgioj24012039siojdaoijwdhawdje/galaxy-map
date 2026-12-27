"""Exoplanet systems: Open Exoplanet Catalogue + Solar System -> systems.json; flags HYG hosts in hyg_stars.bin."""
import gzip
import json
import math
import os
import sys
import warnings
import xml.etree.ElementTree as ET

if __name__ == '__main__' and __package__ in (None, ''):  # allow `python3 pipeline/exoplanets.py`
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np
from scipy.spatial import cKDTree

from pipeline.coords import equatorial_to_scene
from pipeline.gaia_octree import MATCH_ARCSEC, _unit
from pipeline.hyg import SRC as HYG_SRC, load_hyg

OEC = 'raw/src/oec.xml.gz'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'public', 'data')
SOLAR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'solar_system.json')

MJ_TO_ME = 317.83
RJ_TO_RE = 11.209
RSUN_AU = 0.00465
MAX_MASS_EST_RADIUS_E = 14.0  # above this radius is degenerate with mass: leave massE null
LINK_MIN_PC = 0.1
LINK_FRAC = 0.03
LINK_MAX_PC = 1.0
LINK_MAX_DIST_PC = 150.0
HAS_PLANETS_BIT = 2
REC_BYTES = 16
FLAGS_OFFSET = 14


def parse_ra(s):
    """'hh mm ss' -> degrees."""
    h, m, sec = (float(x) for x in s.split())
    return (h + m / 60 + sec / 3600) * 15.0


def parse_dec(s):
    """'+dd mm ss' -> degrees."""
    parts = s.split()
    neg = parts[0].startswith('-')
    d, m, sec = abs(float(parts[0])), float(parts[1]), float(parts[2])
    v = d + m / 60 + sec / 3600
    return -v if neg else v


def _sig(v, n=4):
    if v is None:
        return None
    if v == 0 or not math.isfinite(v):
        return v
    return round(v, n - 1 - int(math.floor(math.log10(abs(v)))))


def _num(el, tag):
    """First numeric child <tag> of el, else None."""
    c = el.find(tag)
    if c is None or c.text is None:
        return None
    try:
        v = float(c.text.strip())
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def _text(el, tag):
    c = el.find(tag)
    return c.text.strip() if c is not None and c.text and c.text.strip() else None


def radius_from_mass(m):
    """Chen & Kipping 2017, Earth units."""
    if m < 2.04:
        return m ** 0.279
    if m < 132:
        return 0.808 * m ** 0.589
    return 17.74 * m ** -0.044


def mass_from_radius(r):
    """Inverse of radius_from_mass, Earth units."""
    if r < 2.04 ** 0.279:
        return r ** (1 / 0.279)
    if r < 0.808 * 132 ** 0.589:
        return (r / 0.808) ** (1 / 0.589)
    return (r / 17.74) ** (1 / -0.044)


def _star_info(star):
    return {'spect': _text(star, 'spectraltype'), 'teff': _num(star, 'temperature'),
            'mass': _num(star, 'mass'), 'radius': _num(star, 'radius')}


def _make_planet(pl, star):
    mass_j, rad_j = _num(pl, 'mass'), _num(pl, 'radius')
    massE = mass_j * MJ_TO_ME if mass_j is not None else None
    radiusE = rad_j * RJ_TO_RE if rad_j is not None else None
    a, per, ecc, teq = _num(pl, 'semimajoraxis'), _num(pl, 'period'), _num(pl, 'eccentricity'), _num(pl, 'temperature')
    if ecc is not None and ecc < 0:
        ecc = None
    est = []
    if radiusE is None and massE is not None and massE > 0:
        radiusE, _ = radius_from_mass(massE), est.append('radiusE')
    elif massE is None and radiusE is not None and 0 < radiusE <= MAX_MASS_EST_RADIUS_E:
        massE, _ = mass_from_radius(radiusE), est.append('massE')
    sm = star['mass']
    if a is None and per is not None and per > 0 and sm is not None and sm > 0:
        a, _ = (sm * (per / 365.25) ** 2) ** (1 / 3), est.append('aAU')
    if teq is None and a is not None and a > 0 and star['teff'] and star['radius']:
        teq = star['teff'] * math.sqrt(star['radius'] * RSUN_AU / (2 * a)) * 0.7 ** 0.25
        est.append('teqK')
    names = [c.text.strip() for c in pl.findall('name') if c.text and c.text.strip()]
    year = _num(pl, 'discoveryyear')
    return {'name': names[0] if names else 'unknown', 'massE': _sig(massE), 'radiusE': _sig(radiusE),
            'aAU': _sig(a), 'periodD': _sig(per), 'ecc': _sig(ecc), 'teqK': _sig(teq),
            'method': _text(pl, 'discoverymethod'), 'year': int(year) if year else None, 'est': est}


def _confirmed(pl):
    return any((l.text or '').strip() == 'Confirmed planets' for l in pl.findall('list'))


def parse_system(sysel):
    """One <system> -> dict (without pos/hyg) or None (no coords/distance/confirmed planets)."""
    ra, dec, dist = _text(sysel, 'rightascension'), _text(sysel, 'declination'), _num(sysel, 'distance')
    if ra is None or dec is None or not dist or dist <= 0:
        return None
    stars = list(sysel.iter('star'))
    parent = {c: p for p in sysel.iter() for c in p}
    planets = []
    for pl in sysel.iter('planet'):
        if not _confirmed(pl):
            continue
        host = parent.get(pl)
        star = _star_info(host) if host is not None and host.tag == 'star' else (
            _star_info(stars[0]) if stars else {'spect': None, 'teff': None, 'mass': None, 'radius': None})
        planets.append(_make_planet(pl, star))
    if not planets:
        return None
    names = [c.text.strip() for c in sysel.findall('name') if c.text and c.text.strip()]
    star = _star_info(stars[0]) if stars else {'spect': None, 'teff': None, 'mass': None, 'radius': None}
    star = {k: _sig(v) if isinstance(v, float) else v for k, v in star.items()}
    return {'name': names[0] if names else 'unknown', 'alt': names[1:], 'ra': parse_ra(ra),
            'dec': parse_dec(dec), 'dist': dist, 'star': star, 'planets': planets}


def parse_oec(path=OEC):
    out = []
    with gzip.open(path, 'rb') as f:
        for _, el in ET.iterparse(f, events=('end',)):
            if el.tag == 'system':
                try:
                    s = parse_system(el)
                except Exception as e:  # malformed RA/Dec or other bad system: skip it, keep building
                    name = _text(el, 'name') or '?'
                    warnings.warn(f'skipping malformed OEC system {name!r}: {e}')
                    s = None
                if s:
                    out.append(s)
                el.clear()
    return out


def link_hyg(ra, dec, hyg_ra, hyg_dec, pos=None, hyg_pos=None):
    """HYG index for each system, -1 if none. Index 0 (Sun) is never matched.

    First the nearest HYG star within MATCH_ARCSEC on the sky; failing that (and when 3D positions are
    given) the nearest HYG star in 3D within min(LINK_MAX_PC, max(LINK_MIN_PC, LINK_FRAC * system distance)),
    only for systems closer than LINK_MAX_DIST_PC. Each HYG star is linked to at most one system."""
    res = np.full(len(ra), -1, dtype=np.int64)
    if len(ra) == 0 or len(hyg_ra) < 2:
        return res
    tree = cKDTree(_unit(hyg_ra[1:], hyg_dec[1:]))
    chord = 2.0 * np.sin(np.radians(MATCH_ARCSEC / 3600.0) / 2.0)
    d, j = tree.query(_unit(np.asarray(ra), np.asarray(dec)), distance_upper_bound=chord)
    ok = np.isfinite(d)
    res[ok] = j[ok] + 1
    if pos is not None and hyg_pos is not None:
        pos, hyg_pos = np.asarray(pos, dtype=np.float64), np.asarray(hyg_pos, dtype=np.float64)
        t3 = cKDTree(hyg_pos[1:])
        d3, j3 = t3.query(pos)
        sd = np.linalg.norm(pos, axis=1)
        lim = np.minimum(LINK_MAX_PC, np.maximum(LINK_MIN_PC, LINK_FRAC * sd))
        fb = (res < 0) & np.isfinite(d3) & (d3 <= lim) & (sd < LINK_MAX_DIST_PC)
        res[fb] = j3[fb] + 1
        sky = ok
    else:
        sd = np.zeros(len(ra))
        sky = ok
    # each HYG star links to at most one system: sky matches beat 3D fallback, then the closest system wins
    best = {}
    for i in np.flatnonzero(res >= 0):
        key = (0 if sky[i] else 1, float(sd[i]), int(i))
        k = int(res[i])
        if k not in best or key < best[k][0]:
            best[k] = (key, int(i))
    keep = {v[1] for v in best.values()}
    for i in np.flatnonzero(res >= 0):
        if int(i) not in keep:
            res[i] = -1
    return res


def build(oec=OEC, hyg_csv=HYG_SRC, out_dir=OUT_DIR, solar=SOLAR) -> dict:
    systems = parse_oec(oec)
    h = load_hyg(hyg_csv)
    ra = np.array([s['ra'] for s in systems])
    dec = np.array([s['dec'] for s in systems])
    dist = np.array([s['dist'] for s in systems])
    pos = equatorial_to_scene(ra, dec, dist) if len(systems) else np.zeros((0, 3))
    links = link_hyg(ra, dec, h['ra_deg'], h['dec_deg'], pos=pos, hyg_pos=h['pos'])
    pos = pos.copy()
    for i, s in enumerate(systems):  # listed under Alpha Centauri, but the planets are Proxima's
        if s['planets'][0]['name'].startswith('Proxima Centauri'):
            s.update(name='Proxima Centauri', alt=['Proxima Cen', 'GJ 551'])
            links[i] = next(k for k, hip in enumerate(h['hip']) if hip == '70890')
    for i, k in enumerate(links):
        if k >= 0:
            pos[i] = h['pos'][k]  # linked: system sits exactly on its HYG star

    with open(solar) as f:
        sol = json.load(f)
    sol.update(pos=[0, 0, 0], hyg=0)
    sol['planets'] = [dict(p, method=None, year=None, est=[]) for p in sol['planets']]
    out = [sol]
    for s, p, k in zip(systems, pos, links):
        out.append({'name': s['name'], 'alt': s['alt'], 'pos': [_sig(float(c)) for c in p],
                    'hyg': int(k) if k >= 0 else None, 'star': s['star'], 'planets': s['planets']})

    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, 'systems.json')
    with open(path, 'w') as f:
        json.dump(out, f, separators=(',', ':'))

    binp = os.path.join(out_dir, 'hyg_stars.bin')
    flagged = [0] + [int(k) for k in links if k >= 0]
    with open(binp, 'rb') as f:
        buf = bytearray(f.read())
    for i in flagged:
        o = i * REC_BYTES + FLAGS_OFFSET
        v = int.from_bytes(buf[o:o + 2], 'little') | HAS_PLANETS_BIT
        buf[o:o + 2] = v.to_bytes(2, 'little')
    with open(binp, 'wb') as f:
        f.write(buf)
    return {'systems': len(out), 'planets': sum(len(s['planets']) for s in out),
            'bytes': os.path.getsize(path), 'linked': int((links >= 0).sum())}


if __name__ == '__main__':
    print(build(), file=sys.stderr)
