"""The whole Earth to fly over: heights with sharp coasts, colours, and the towns.

Input folder: t5/<x>_<y>.png (Terrain Tiles, zoom 5), earth-blue-marble.jpg (NASA), ne_10m_land.geojson, ne_10m_minor_islands.geojson,
ne_10m_populated_places_simple.geojson (Natural Earth).
Output: src/assets/earth/height.webp, ground.webp and public/data/towns.bin (gzip).

height.webp is 4096 x 2048, longitude by latitude: up to 100 is sea (100: at the coast), from 130 on is land, (v - 130)² / 125² of 7000 m.
Its lower part, 512 rows more, holds how rugged the land is, in quarter size: 0..255 for 0..1500 m between the high and the low ground nearby."""
import gzip, json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

Image.MAX_IMAGE_PIXELS = None
SRC, ROOT = sys.argv[1:3]
W, H = 4096, 2048

merc = np.zeros((8192, 8192), np.float32)
for x in range(32):
    for y in range(32):
        a = np.asarray(Image.open(f'{SRC}/t5/{x}_{y}.png').convert('RGB')).astype(np.float32)
        merc[y * 256:y * 256 + 256, x * 256:x * 256 + 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
high = np.maximum(merc, 0)
rugged = nd.maximum_filter(high, 5) - nd.minimum_filter(high, 5)
high = nd.gaussian_filter(high, 0.7)


def flat(img, w, h, order=1):
    lat = np.pi / 2 - (np.arange(h) + 0.5) / h * np.pi
    y = (1 - np.arcsinh(np.tan(np.clip(lat, -1.4844, 1.4844))) / np.pi) / 2 * 8192 - 0.5
    x = (np.arange(w) + 0.5) / w * 8192 - 0.5
    return nd.map_coordinates(img, np.meshgrid(np.clip(y, 0, 8191), x, indexing='ij'), order=order, mode='nearest')


height = flat(high, W, H)
rug = flat(nd.gaussian_filter(rugged, 2), W // 4, H // 4)

# land, drawn eight times finer and averaged: so the coast is known to a fraction of a pixel
S = 4
land = Image.new('L', (W * S, H * S), 0)
d = ImageDraw.Draw(land)
for f in ('ne_10m_land', 'ne_10m_minor_islands'):
    for g in json.load(open(f'{SRC}/{f}.geojson'))['features']:
        g = g['geometry']
        for poly in g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]:
            for i, ring in enumerate(poly):
                pts = [((p[0] + 180) / 360 * W * S, (90 - p[1]) / 180 * H * S) for p in ring]
                if len(pts) > 2:
                    d.polygon(pts, fill=0 if i else 255)
share = np.asarray(land.resize((W, H), Image.BOX)).astype(np.float32) / 255
share[int(H * (90 + 85) / 180):] = 1  # the south pole
soft = nd.gaussian_filter(share, 0.6)
land = np.clip(soft, 0, 1)
v = np.where(land > 0.5, 130 + 125 * np.sqrt(np.clip(height, 0, 7000) / 7000), 0)
# toward the coast the value runs evenly through 115, on both sides
near = 100 + 30 * land
out = np.where(land > 0.985, v, np.where(land > 0.5, near + (v - 130) * np.clip((land - 0.5) * 2, 0, 1), 100 * np.clip(0.4 + 0.6 * land * 2, 0, 1)))
out = np.where((land > 0.02) & (land <= 0.5), near, out)
far = nd.gaussian_filter(share, 6)
out = np.where(land <= 0.02, 60 + 40 * np.clip(far * 4, 0, 1), out)
full = np.zeros((H + 512, W), np.float32)
full[:H] = out
full[H:, :W // 4] = np.clip(rug / 1500, 0, 1) ** 0.5 * 255
im = Image.fromarray(np.clip(full, 0, 255).astype(np.uint8))
os.makedirs(f'{ROOT}/src/assets/earth', exist_ok=True)
im.save(f'{ROOT}/src/assets/earth/height.webp', quality=int(sys.argv[3]) if len(sys.argv) > 3 else 60, method=6)

c = np.asarray(Image.open(f'{SRC}/earth-blue-marble.jpg').convert('RGB')).astype(np.float32)
# the sea has its own colours in the game: here the colours of the land run out over it, so that no blue washes ashore
blue = (c[..., 2] > c[..., 0] * 1.06) & (c[..., 2] > c[..., 1] * 0.98) & (c.sum(-1) < 420) & (nd.uniform_filter(share, 9) < 0.995)
sea = nd.binary_dilation(share < 0.6) | nd.binary_dilation(blue)
idx = nd.distance_transform_edt(sea, return_distances=False, return_indices=True)
c = c[idx[0], idx[1]]
smooth = np.stack([nd.gaussian_filter(c[..., k], 6) for k in range(3)], -1)
far = np.clip((nd.distance_transform_edt(sea) - 3) / 6, 0, 1)[..., None]
c = c * (1 - far) + smooth * far
Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(f'{ROOT}/src/assets/earth/ground.webp', quality=int(sys.argv[4]) if len(sys.argv) > 4 else 50, method=6)

towns = []
for f in json.load(open(f'{SRC}/ne_10m_populated_places_simple.geojson'))['features']:
    p = f['properties']
    pop = max(p['pop_max'] or 0, 0)
    if pop < 30000 and not p['adm0cap']:
        continue
    lon, lat = f['geometry']['coordinates'][:2]
    towns.append((pop, p['name'], p['adm0name'], round(lat, 2), round(lon, 2)))
towns.sort(key=lambda t: -t[0])
lands = sorted({t[2] for t in towns})
packed = json.dumps({'lands': lands, 'towns': [[t[1], lands.index(t[2]), t[3], t[4], round(t[0] / 1000)] for t in towns]}, ensure_ascii=False, separators=(',', ':'))
open(f'{ROOT}/public/data/towns.bin', 'wb').write(gzip.compress(packed.encode(), 9, mtime=0))
print(len(towns), [os.path.getsize(f'{ROOT}/{p}') for p in ('src/assets/earth/height.webp', 'src/assets/earth/ground.webp', 'public/data/towns.bin')])
