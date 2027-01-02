"""The sea floor under the two dives: the Mariana Trench and the wreck of the Titanic.

    python3 pipeline/seafloor.py public/data/ocean

Depths: Terrain Tiles on Amazon S3 (there from ETOPO1 and GEBCO soundings). Each picture holds 16-bit metres + 12000, high byte in red, low byte in green."""
import io, math, os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np, requests
from PIL import Image

H = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/'
PLACES = {'mariana': (11.3733, 142.5917, 130, 9), 'titanic': (41.7325, -49.9469, 130, 9)}  # km to each side, zoom
N = 256

def heights(lat, lon, km, z):
    ky, kx = 110.95, 111.32 * math.cos(math.radians(lat))
    g = np.linspace(-km, km, N)
    X, Y = np.meshgrid(lon + g / kx, lat - g / ky)
    s = np.sin(np.radians(Y))
    px = (X + 180) / 360 * 2 ** z * 256 - 0.5
    py = (0.5 - np.log((1 + s) / (1 - s)) / (4 * np.pi)) * 2 ** z * 256 - 0.5
    x0, x1, y0, y1 = [int(v // 256) for v in (px.min() - 1, px.max() + 2, py.min() - 1, py.max() + 2)]
    A = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
    def tile(k):
        x, y = k
        a = np.asarray(Image.open(io.BytesIO(requests.get(f'{H}{z}/{x}/{y}.png', timeout=40).content)).convert('RGB')).astype(np.float32)
        A[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    with ThreadPoolExecutor(8) as ex: list(ex.map(tile, [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]))
    fx, fy = px - x0 * 256, py - y0 * 256
    i, j = np.floor(fx).astype(int), np.floor(fy).astype(int)
    u, v = fx - i, fy - j
    return (A[j, i] * (1 - u) + A[j, i + 1] * u) * (1 - v) + (A[j + 1, i] * (1 - u) + A[j + 1, i + 1] * u) * v

if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    for name, (lat, lon, km, z) in PLACES.items():
        h = heights(lat, lon, km, z)
        print(name, round(float(h.min())), round(float(h.max())), 'in the middle', round(float(h[N // 2, N // 2])), 'deepest near', round(float(h[118:138, 118:138].min())))
        # steps of four metres are finer than the soundings and pack far better
        v = (np.round((h + 12000) / 4) * 4).astype(np.int32)
        rgb = np.stack([v >> 8, v & 255, v * 0], 2).astype(np.uint8)
        Image.fromarray(rgb).save(f'{sys.argv[1]}/{name}.webp', lossless=True, quality=100, method=6)
