"""The coast round launch pad 39A in Florida, seen from space, for the Saturn V show.

    python3 pipeline/cape.py RAW public/data/rocket

Pictures: Copernicus Sentinel-2 (cloud-optimised copies on Amazon S3). Three squares round the pad, each wider than the last."""
import io, math, os, re, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio, requests
from PIL import Image
from pyproj import Transformer
from rasterio.transform import from_bounds
from rasterio.warp import reproject, Resampling

RAW, OUT = sys.argv[1:3]
LAT, LON = 28.60839, -80.60433
S = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/'
CRS = f'+proj=aeqd +lat_0={LAT} +lon_0={LON} +datum=WGS84 +units=m'
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif', GDAL_HTTP_MAX_RETRY='4')
WIDTH = {0: (6, 1024), 1: (48, 1024), 2: (380, 1024)}  # km to each side, dots

def square(lat, lon):
    z = int((lon + 180) // 6) + 1
    e, n = Transformer.from_crs(4326, 32600 + z, always_xy=True).transform(lon, lat)
    band = 'CDEFGHJKLMNPQRSTUVWX'[int((lat + 80) // 8)]
    col = ['STUVWXYZ', 'ABCDEFGH', 'JKLMNPQR'][z % 3][max(0, min(7, int(e // 100000) - 1))]
    return z, band, col + 'ABCDEFGHJKLMNPQRSTUV'[(int(n // 100000) + (0 if z % 2 else 5)) % 20]

def scenes(sq):
    z, b, t = sq
    out = []
    for y, m in [(2026, m) for m in (1, 2, 3, 4, 11)] + [(2025, m) for m in (1, 2, 3, 4, 11, 12)]:
        r = requests.get(S, params={'list-type': 2, 'prefix': f'sentinel-s2-l2a-cogs/{z}/{b}/{t}/{y}/{m}/', 'delimiter': '/'}, timeout=30).text
        out += [p for p in re.findall('<Prefix>([^<]+/)</Prefix>', r) if p.count('/') >= 7]
    def meta(p):
        try:
            j = requests.get(S + p + p.rstrip('/').split('/')[-1] + '.json', timeout=30).json()['properties']
            return j.get('eo:cloud_cover', 100) + j.get('s2:nodata_pixel_percentage', j.get('sentinel:data_coverage', 0) and 100 - j['sentinel:data_coverage']) * 0.3, p
        except Exception:
            return 999, p
    with ThreadPoolExecutor(8) as ex:
        return [p for _, p in sorted(ex.map(meta, out))]

def crop(p, km, px):
    out = np.zeros((3, px, px), np.uint8)
    r = km * 1000
    with rasterio.open('/vsicurl/' + S + p + 'TCI.tif', **({'overview_level': 3} if km > 100 else {})) as d:  # a small copy will do for a wide picture
        for i in range(3):
            reproject(rasterio.band(d, i + 1), out[i], dst_transform=from_bounds(-r, -r, r, r, px, px), dst_crs=CRS, resampling=Resampling.average if km > 6 else Resampling.cubic)
    return out.transpose(1, 2, 0)

def level(n):
    km, px = WIDTH[n]
    back = Transformer.from_crs(CRS, 4326, always_xy=True)
    step = np.linspace(-km * 1000, km * 1000, 3 if n < 2 else 25)
    want = {}
    for y in step:
        for x in step:
            lo, la = back.transform(x, y)
            want[square(la, lo)] = 1
    def one(sq):
        try:
            got = None
            for p in scenes(sq)[:3]:
                a = crop(p, km, px).astype(np.float32)
                if got is None: got = a
                else: got = np.where((got.max(2) == 0)[..., None], a, got)
            return got
        except Exception as e:
            print(sq, repr(e)[:90])
    total = np.zeros((px, px, 3), np.float32)
    with ThreadPoolExecutor(10) as ex:
        for a in ex.map(one, want):
            if a is None: continue
            new = (total.max(2) == 0) & (a.max(2) > 0)
            total[new] = a[new]
    print(n, len(want), 'squares,', round(float((total.max(2) == 0).mean()) * 100, 1), '% empty')
    Image.fromarray(total.astype(np.uint8)).save(f'{RAW}/cape-{n}.png')

def finish(n):
    """Evens out the steps between passes of the satellite, mostly on open water, and fills gaps."""
    from scipy.ndimage import binary_closing, binary_fill_holes, distance_transform_edt, gaussian_filter, label
    a = np.asarray(Image.open(f'{RAW}/cape-{n}.png')).astype(np.float32)
    px = a.shape[0]
    if n == 1:
        l, _ = label((a[..., 1:].max(2) - a[..., 0] * 1.1 > 6) & (a[..., 1] < 110))
        big = binary_fill_holes(l == l[500, 900])
        deep = np.clip((distance_transform_edt(big) * 48 / 512 - 0.6) / 6, 0, 1)[..., None] * big[..., None]
        w = big.astype(np.float32)
        soft = np.stack([gaussian_filter(a[..., c] * w, 45) / np.maximum(gaussian_filter(w, 45), 1e-3) for c in range(3)], 2)
        a = a * (1 - deep) + soft * deep
    if n == 2:
        empty = a.max(2) == 0
        x, y = np.meshgrid(np.linspace(0, 1, px), np.linspace(0, 1, px))
        east = (x > 0.5) | ((x < 0.26) & (y > 0.5))  # Atlantic and Gulf
        blue = a[..., 2] - a[..., 0]
        sea = binary_closing((blue > 7) | (empty & east), iterations=2)
        land = ~sea & ~empty
        i, j = distance_transform_edt(~land, return_distances=False, return_indices=True)
        a[empty & ~sea] = a[i, j][empty & ~sea]
        w = land.astype(np.float32)
        def mean(s): return np.stack([gaussian_filter(a[..., c] * w, s) / np.maximum(gaussian_filter(w, s), 1e-3) for c in range(3)], 2)
        a[land] = (a * (np.maximum(mean(90), 1) / np.maximum(mean(22), 1)) ** 0.75)[land]
        # shallow water shines green and blue, the rest is one dark blue
        bright = np.clip((gaussian_filter(a[..., 1], 1.5) - 52) / 40, 0, 1)[..., None]
        wet = gaussian_filter(sea.astype(np.float32), 0.7)[..., None]
        a = a * (1 - wet) + wet * (a * bright + np.array([5, 24, 50]) * (1 - bright))
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f'{OUT}/cape-{n}.webp', quality=62, method=6)

if __name__ == '__main__':
    todo = [int(x) for x in sys.argv[3:]] or [0, 1, 2]
    for n in todo:
        if not os.path.exists(f'{RAW}/cape-{n}.png'): level(n)
        finish(n)
