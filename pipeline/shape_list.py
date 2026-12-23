"""Galaxies whose real shape the map shows: how far their disc is tilted (0 face-on, 90 side-on) and the direction of its
long axis (north through east), from published measurements of how they turn. OpenNGC has the rest."""
import csv
import os

# code: (tilt, direction)
SHAPES = {
    'NGC0224': (77, 38), 'NGC0598': (55, 22), 'NGC5194': (22, 172), 'NGC5457': (18, 39), 'NGC3031': (59, 157),
    'NGC5236': (24, 45), 'NGC0628': (9, 21), 'NGC4321': (32, 153), 'NGC4303': (25, 138), 'NGC3627': (60, 173),
    'NGC5055': (59, 102), 'NGC4736': (41, 116), 'NGC4826': (59, 115), 'NGC1068': (40, 98), 'NGC3351': (45, 12),
    'NGC3368': (50, 170), 'NGC4501': (59, 138), 'NGC4569': (68, 23), 'NGC4548': (38, 150), 'NGC3992': (55, 68),
    'NGC4258': (68, 150), 'NGC1300': (42, 98), 'NGC2403': (62, 124), 'NGC6946': (33, 63), 'IC0342': (31, 42),
    'NGC2903': (65, 24), 'NGC3344': (25, 155), 'NGC4725': (50, 36), 'NGC7331': (75, 168), 'NGC0925': (62, 107),
    'NGC0253': (76, 52), 'NGC1232': (30, 90), 'NGC4535': (43, 0), 'NGC3521': (68, 162), 'NGC3184': (16, 179),
    'NGC2841': (68, 152), 'NGC1398': (47, 96), 'NGC0772': (50, 130), 'NGC4038': (0, 0), 'NGC4449': (0, 0),
    'NGC4214': (0, 0), 'NGC6822': (0, 0), 'IC0010': (0, 0),
    'NGC1365': (41, 40), 'NGC0300': (42, 111), 'NGC1097': (46, 134), 'NGC1566': (32, 40), 'NGC2997': (33, 108),
    'NGC1313': (45, 14), 'NGC7793': (50, 110), 'NGC6744': (52, 14), 'NGC1512': (40, 84), 'NGC1433': (29, 20),
    'NGC1672': (42, 134), 'ESO056-115': (30, 150),
}
RAW = os.environ.get('GALAXIES', 'raw/galaxies')
# half the long axis, degrees, where the catalogue's is too small or too wide for a picture
WIDE = {'NGC4038': 0.09, 'NGC5194': 0.105, 'NGC5457': 0.21}


def degrees(s: str, hours=False) -> float:
    sign = -1 if s.startswith('-') else 1
    a, b, c = (float(x) for x in s.lstrip('+-').split(':'))
    return sign * (a + b / 60 + c / 3600) * (15 if hours else 1)


def sky(code: str, listed=False) -> tuple:
    """ra, dec and half the long axis, all in degrees."""
    for f in ('NGC', 'addendum'):
        with open(f'{RAW}/{f}.csv') as src:
            for r in csv.DictReader(src, delimiter=';'):
                if r['Name'] == code:
                    return degrees(r['RA'], True), degrees(r['Dec']), WIDE[code] if code in WIDE and not listed else float(r['MajAx']) / 120
    raise KeyError(code)
