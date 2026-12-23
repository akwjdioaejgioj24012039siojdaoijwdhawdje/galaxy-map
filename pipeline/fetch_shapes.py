"""Pictures of galaxies near enough to show their shape, for pipeline/shapes.py.

WISE for all of them, in infrared: 3.4 um, where the stars are, and 12 um, where warm dust shows the arms. Pan-STARRS where
it looked (north of declination -30): stacked g, r and i images, sharper, but its sky was levelled in a way that spoils
anything wider than about 10 arcseconds. Stars of our own galaxy that lie in front are left out, with the
help of Gaia. Writes an .npz for each galaxy and survey: `img` (bands, SIZE, SIZE; NaN where nothing is left), north up and east left,
`half` (degrees from the middle to the edge).
"""
import io
import os
import re
import sys
import warnings
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

import numpy as np
import requests
from astropy.io import fits
from astropy.wcs import WCS

from pipeline.shape_list import SHAPES, sky

warnings.filterwarnings('ignore')
PS1 = 'https://stpubdata.s3.amazonaws.com'
PS1_DIR = 'panstarrs/ps1/public/rings.v3.skycell'
WISE = 'https://nasa-irsa-wise.s3.amazonaws.com'
GAIA = 'https://data.lsdb.io/hats/gaia_dr4/gaia'
SIZE = 1200
pool = ThreadPoolExecutor(6)
http = requests.Session()
http.mount('https://', requests.adapters.HTTPAdapter(pool_connections=8, pool_maxsize=48, max_retries=4))


def folders(host: str, prefix: str) -> list:
    out, token = [], None
    while True:
        r = http.get(host, params={'list-type': 2, 'delimiter': '/', 'prefix': prefix, **({'continuation-token': token} if token else {})}, timeout=60).text
        out += re.findall(r'<Prefix>([^<]+)</Prefix></CommonPrefixes>', r)
        m = re.search(r'<NextContinuationToken>([^<]+)', r)
        if not m:
            return out
        token = m[1]


def ps1_centres(raw: str) -> np.ndarray:
    """Number, ra and dec of each projection cell of the survey. Its images are cut into 10 x 10 smaller ones."""
    path = f'{raw}/ps1_cells.npy'
    if not os.path.exists(path):
        def one(p):
            n = p.split('/')[-2]
            for sub in ('055', '044', '050', '030'):
                r = http.get(f'{PS1}/{p}{sub}/rings.v3.skycell.{n}.{sub}.stk.r.unconv.fits', headers={'Range': 'bytes=0-34559'}, timeout=60)
                if r.status_code == 206:
                    h = dict(re.findall(r'(CRVAL[12])\s*=\s*([-+.\dEe]+)', r.content.decode('latin1')))
                    return int(n), float(h['CRVAL1']), float(h['CRVAL2'])
        with ThreadPoolExecutor(40) as many:
            np.save(path, np.array([c for c in many.map(one, folders(PS1, PS1_DIR + '/')) if c]))
    return np.load(path)


def apart(ra1, dec1, ra2, dec2):
    a, b, c, d = map(np.radians, (ra1, dec1, ra2, dec2))
    return np.degrees(2 * np.arcsin(np.sqrt(np.sin((b - d) / 2) ** 2 + np.cos(b) * np.cos(d) * np.sin((a - c) / 2) ** 2)))


def plane(ra, dec, ra0, dec0):
    """Degrees west and north of the middle, on a plane that touches the sky there."""
    a, d, d0 = np.radians(ra - ra0), np.radians(dec), np.radians(dec0)
    c = np.sin(d0) * np.sin(d) + np.cos(d0) * np.cos(d) * np.cos(a)
    return np.degrees(-np.cos(d) * np.sin(a) / c), np.degrees((np.cos(d0) * np.sin(d) - np.sin(d0) * np.cos(d) * np.cos(a)) / c)


def stars(ra, dec, reach) -> np.ndarray:
    """ra, dec, G of stars that move or lie near enough to be ours."""
    import csv

    import astropy.units as u
    import pyarrow.parquet as pq
    from astropy_healpix import HEALPix, healpix_to_lonlat

    from pipeline.fetch_gaia import SparseFile, get_range
    parts = {(int(r['Norder']), int(r['Npix'])) for r in csv.DictReader(io.StringIO(http.get(f'{GAIA}/partition_info.csv', timeout=60).text))}
    fine = 9
    near = HEALPix(1 << fine, order='nested').cone_search_lonlat(ra * u.deg, dec * u.deg, reach * u.deg)
    cols = ['_healpix_29', 'phot_g_mean_mag', 'parallax_over_error', 'pmra', 'pmdec', 'pmra_error', 'pmdec_error']
    out = []
    for order, pix in sorted(parts):
        mine = near[(near >> (2 * (fine - order))) == pix] if order <= fine else near[near == pix >> (2 * (order - fine))]
        if not len(mine):
            continue
        url = f'{GAIA}/dataset/Norder={order}/Dir={pix // 10000 * 10000}/Npix={pix}.parquet'
        tail, size = get_range(url, -1_500_000, 0)
        chunks = {size - len(tail): tail}
        meta = pq.read_metadata(SparseFile(size, chunks))
        lo, hi = int(mine.min()) << (2 * (29 - fine)), (int(mine.max()) + 1) << (2 * (29 - fine))
        groups, ranges = [], []
        for g in range(meta.num_row_groups):
            rg = meta.row_group(g)
            by = {rg.column(c).path_in_schema: rg.column(c) for c in range(meta.num_columns)}
            s = by['_healpix_29'].statistics
            if s and (s.max < lo or s.min > hi):
                continue
            groups.append(g)
            for c in cols:
                a = min(x for x in (by[c].dictionary_page_offset, by[c].data_page_offset) if x)
                ranges.append((a, a + by[c].total_compressed_size))
        for (a, _), data in zip(ranges, pool.map(lambda r: get_range(url, r[0], r[1] - 1), ranges)):
            chunks[a] = data
        if not groups:
            continue
        t = pq.ParquetFile(SparseFile(size, chunks), pre_buffer=False).read_row_groups(groups, columns=cols, use_threads=False)
        c = {k: np.nan_to_num(t[k].to_numpy(zero_copy_only=False).astype(np.float64 if k != '_healpix_29' else np.int64)) for k in cols}
        moves = (c['pmra'] / np.maximum(c['pmra_error'], 0.01)) ** 2 + (c['pmdec'] / np.maximum(c['pmdec_error'], 0.01)) ** 2
        ours = (c['parallax_over_error'] > 5) | ((moves > 60) & (np.hypot(c['pmra'], c['pmdec']) > 2.5))
        ours &= c['phot_g_mean_mag'] < 20.5
        lon, lat = healpix_to_lonlat(c['_healpix_29'][ours], 1 << 29, order='nested')
        k = apart(lon.deg, lat.deg, ra, dec) < reach
        out.append(np.stack([lon.deg[k], lat.deg[k], c['phot_g_mean_mag'][ours][k]], 1))
    return np.concatenate(out) if out else np.zeros((0, 3))


def add(total, count, data, wcs, half, ra, dec, seen, scale, block):
    """Averages the pixels of one image into the picture, without those under a star."""
    h, w = data.shape
    ok = np.isfinite(data)
    if len(seen):
        sx, sy = wcs.all_world2pix(seen[:, 0], seen[:, 1], 0)
        for x, y, g in zip(sx, sy, seen[:, 2]):
            r = scale(g)
            if -r < x < w + r and -r < y < h + r:
                x0, x1, y0, y1 = max(0, int(x - r)), min(w, int(x + r) + 2), max(0, int(y - r)), min(h, int(y + r) + 2)
                if x1 > x0 and y1 > y0:
                    yy, xx = np.ogrid[y0:y1, x0:x1]
                    ok[y0:y1, x0:x1] &= (xx - x) ** 2 + (yy - y) ** 2 > r * r
    h, w = h // block * block, w // block * block
    good = ok[:h, :w].reshape(h // block, block, w // block, block)
    val = np.where(good, data[:h, :w].reshape(good.shape), 0).sum((1, 3))
    n = good.sum((1, 3))
    yy, xx = np.mgrid[0:h // block, 0:w // block]
    lon, lat = wcs.all_pix2world(xx.ravel() * block + (block - 1) / 2, yy.ravel() * block + (block - 1) / 2, 0)
    west, north = plane(lon, lat, ra, dec)
    i, j = np.floor((west / half + 1) * SIZE / 2).astype(int), np.floor((1 - north / half) * SIZE / 2).astype(int)
    k = (i >= 0) & (i < SIZE) & (j >= 0) & (j < SIZE) & (n.ravel() > 0)
    at = j[k] * SIZE + i[k]
    np.add.at(total, at, val.ravel()[k])
    np.add.at(count, at, n.ravel()[k])


def load(url):
    r = http.get(url, timeout=180)
    return r.content if r.status_code == 200 else None


def pan_starrs(ra, dec, half, seen, raw):
    cells = ps1_centres(raw)
    img = []
    subs = []
    for n, r0, d0 in cells[apart(cells[:, 1], cells[:, 2], ra, dec) < 3 + half * 1.5]:
        x, y = plane(ra, dec, r0, d0)
        # 10 x 10 images of 0.4 degrees; where two cells overlap, both count
        for sy in range(10):
            for sx in range(10):
                if abs((sx - 4.5) * 0.4 - x) < half + 0.21 and abs((sy - 4.5) * 0.4 - y) < half + 0.21:
                    subs.append((int(n), sy * 10 + sx))
    print('   ', len(subs), 'images a band', flush=True)

    def star(g):  # pixels of 0.25"
        return 4 * (2.2 + 5.5 * 10 ** (-0.17 * (g - 15)))

    for band in 'gri' if half < 0.6 else 'g':  # one is enough for the detail of the widest
        total, count = np.zeros(SIZE * SIZE), np.zeros(SIZE * SIZE)
        names = [f'{PS1}/{PS1_DIR}/{n:04d}/{s:03d}/rings.v3.skycell.{n:04d}.{s:03d}.stk.{band}.unconv.fits' for n, s in subs]
        for at in range(0, len(names), 6):
            for blob in pool.map(load, names[at:at + 6]):
                if blob is None:
                    continue
                with fits.open(io.BytesIO(blob)) as f:
                    h = f[1].header
                    v = f[1].data.astype(np.float32) / 1.0857362
                    flux = (h['BOFFSET'] + h['BSOFTEN'] * (np.exp(v) - np.exp(-v))) / h['EXPTIME']
                    wcs = WCS(naxis=2)
                    wcs.wcs.crpix = [h['CRPIX1'], h['CRPIX2']]
                    wcs.wcs.crval = [h['CRVAL1'], h['CRVAL2']]
                    wcs.wcs.ctype = [h['CTYPE1'], h['CTYPE2']]
                    wcs.wcs.cdelt = [h['CDELT1'], h['CDELT2']]
                    wcs.wcs.pc = [[h['PC001001'], h['PC001002']], [h['PC002001'], h['PC002002']]]
                    add(total, count, flux, wcs, half, ra, dec, seen, star, 4)
        with np.errstate(all='ignore'):
            img.append((total / count).reshape(SIZE, SIZE))
    return np.stack(img)


def wise_tiles_at(folder: str) -> list:
    return folders(WISE, folder)


@lru_cache(64)
def wise_tiles(part: str) -> list:
    return folders(WISE, f'wise/allwise/images/p3am_cdd/{part}/')


def wise(ra, dec, half, seen):
    want = []
    wide = (half + 1.2) / max(0.15, np.cos(np.radians(dec)))
    for p in sorted({f'{int(((ra + o * wide) % 360) // 10):02d}' for o in np.linspace(-1, 1, 41)}):
        near = [q for q in wise_tiles(p) if abs((int(q.split('/')[-2]) / 10 - ra + 180) % 360 - 180) < wide]
        for q in sum(pool.map(wise_tiles_at, near), []):
            m = re.match(r'(\d{4})([pm])(\d{3})', q.split('/')[-2])
            r, d = int(m[1]) / 10, int(m[3]) / 10 * (1 if m[2] == 'p' else -1)
            if apart(r, d, ra, dec) < 40:
                x, y = plane(r, d, ra, dec)
                if max(abs(x), abs(y)) < half + 0.8:
                    want.append(q)
    print('   ', len(want), 'images a band', flush=True)

    def star(g):  # pixels of 1.375"
        return 3.2 + 5.5 * 10 ** (-0.13 * (g - 13))

    img = []
    for band in ('w1', 'w3'):
        total, count = np.zeros(SIZE * SIZE), np.zeros(SIZE * SIZE)
        names = [f'{WISE}/{q}{q.split("/")[-2]}-{band}-int-3.fits' for q in want]
        for at in range(0, len(names), 6):
            for blob in pool.map(load, names[at:at + 6]):
                if blob is None:
                    continue
                with fits.open(io.BytesIO(blob)) as f:
                    v = f[0].data.astype(np.float32)
                    v = v - np.nanpercentile(v[::9, ::9], 20)
                    add(total, count, v, WCS(f[0].header).celestial, half, ra, dec, seen if band == 'w1' else seen[seen[:, 2] < 9], star, 1)
        with np.errstate(all='ignore'):
            img.append((total / count).reshape(SIZE, SIZE))
    return np.stack(img)


def fetch(name: str, raw: str) -> None:
    ra, dec, radius = sky(name)
    half = 1.3 * radius
    todo = [w for w in ('wise', 'ps1') if (w == 'wise' or dec > -30.2) and not os.path.exists(f'{raw}/{name}.{w}.npz')]
    if not todo:
        return
    path = f'{raw}/{name}.stars.npy'
    if not os.path.exists(path):
        np.save(path, stars(ra, dec, half * 1.5) if radius < 2 else np.zeros((0, 3)))
    seen = np.load(path)
    for survey in todo:
        print(f'{name}: {half * 120:.1f} arcmin wide, {len(seen)} stars in front, {survey}', flush=True)
        img = pan_starrs(ra, dec, half, seen, raw) if survey == 'ps1' else wise(ra, dec, half, seen)
        np.savez_compressed(f'{raw}/{name}.{survey}.npz', img=img.astype(np.float32), half=half)


if __name__ == '__main__':
    where = sys.argv[1] if len(sys.argv) > 1 else 'raw/shapes'
    os.makedirs(where, exist_ok=True)
    for one in sys.argv[2:] or SHAPES:
        try:
            fetch(one, where)
        except Exception as err:
            print('FAILED', one, repr(err)[:300], flush=True)
