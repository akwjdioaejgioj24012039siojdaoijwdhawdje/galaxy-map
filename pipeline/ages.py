"""The Earth through time: heights of the old continents, how they moved, and the last ice age.

Reads (download them into raw/ages first):
  dem/<million years>.webp  the PALEOMAP PaleoDEMs (Scotese & Wright 2018, CC BY 4.0, doi:10.5281/zenodo.5460860), smoothed to 0.2 degrees
                            and packed as pictures by github.com/serroba/histeclipse
  pm.rot, poly.gpml         the PALEOMAP plate model (C. R. Scotese, CC BY 4.0)
  ice.nc                    PaleoMIST 1.0 (Gowan et al. 2021, CC BY 4.0, doi:10.1594/PANGAEA.905800)
  today.npy                 today's heights and depths, 720 x 1440, from Terrain Tiles (pipeline/globes.py has the same kind of step)
Writes:
  public/data/ages/land-<n>.webp  heights, 720 x 360 each, 5 across, oldest last
  public/data/ages/ice.webp       the same for the last 80,000 years, and then how thick the ice is
  public/data/ages/moves.webp     how far the ground moves from one map to the next older one (red, green, blue: x, y, z)
  src/data/ages.json              where a few places were
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter

ROOT = Path(__file__).resolve().parent.parent
RAW = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'raw/ages'
OUT = ROOT / 'public/data/ages'
W, H, ACROSS = 720, 360, 5
AGES = list(range(0, 545, 5))
ICE = [0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 30, 40, 60, 80]
MW, MH = 90, 45
REACH = 0.13  # radians: the longest move there is room for
DEEP, HIGH = 11000, 6500


# --- the plate model -------------------------------------------------------------------------------

def rotations() -> dict[int, list[tuple[float, float, float, float, int]]]:
    found: dict[int, list] = {}
    for line in (RAW / 'pm.rot').read_text(errors='replace').splitlines():
        f = line.split()
        if len(f) < 6 or int(f[0]) == 999:
            continue
        found.setdefault(int(f[0]), []).append((float(f[1]), float(f[2]), float(f[3]), float(f[4]), int(f[5])))
    return found


def quat(lat: float, lon: float, deg: float) -> np.ndarray:
    a, b, h = np.radians(lat), np.radians(lon), np.radians(deg) / 2
    s = np.sin(h)
    return np.array([np.cos(h), s * np.cos(a) * np.cos(b), s * np.cos(a) * np.sin(b), s * np.sin(a)])


def mul(p: np.ndarray, q: np.ndarray) -> np.ndarray:
    return np.array([
        p[0] * q[0] - p[1] * q[1] - p[2] * q[2] - p[3] * q[3], p[0] * q[1] + p[1] * q[0] + p[2] * q[3] - p[3] * q[2],
        p[0] * q[2] - p[1] * q[3] + p[2] * q[0] + p[3] * q[1], p[0] * q[3] + p[1] * q[2] - p[2] * q[1] + p[3] * q[0],
    ])


def slerp(p: np.ndarray, q: np.ndarray, k: float) -> np.ndarray:
    d = float(p @ q)
    if d < 0:
        q, d = -q, -d
    a = np.arccos(min(1, d))
    return p if a < 1e-9 else (np.sin((1 - k) * a) * p + np.sin(k * a) * q) / np.sin(a)


ROT = rotations()


def turn(plate: int, age: float, depth: int = 0) -> np.ndarray | None:
    """From where the plate is today to where it was."""
    if plate == 0 or age == 0:
        return np.array([1.0, 0, 0, 0])
    rows = ROT.get(plate)
    if not rows or depth > 30:
        return None
    for a, b in zip(rows, rows[1:]):
        if a[0] <= age <= b[0] and b[0] > a[0]:
            q = slerp(quat(*a[1:4]), quat(*b[1:4]), (age - a[0]) / (b[0] - a[0]))
            base = turn(b[4], age, depth + 1)
            return None if base is None else mul(base, q)
    return None


def spin(q: np.ndarray, v: np.ndarray) -> np.ndarray:
    u = q[1:]
    c = 2 * np.cross(u, v)
    return v + q[0] * c + np.cross(u, c)


def unit(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
    a, b = np.radians(lat), np.radians(lon)
    return np.stack([np.cos(a) * np.cos(b), np.cos(a) * np.sin(b), np.sin(a)], -1)


def latlon(v: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return np.degrees(np.arcsin(np.clip(v[..., 2], -1, 1))), np.degrees(np.arctan2(v[..., 1], v[..., 0]))


def plates() -> tuple[np.ndarray, np.ndarray]:
    """For each half degree of today's Earth: the plate it is on, and how old that ground is."""
    ids, since = Image.new('I', (W, H), 0), Image.new('I', (W, H), 0)
    a, b = ImageDraw.Draw(ids), ImageDraw.Draw(since)
    for m in (RAW / 'poly.gpml').read_text().split('<gml:featureMember>')[1:]:
        plate = re.search(r'<gpml:reconstructionPlateId>.*?<gpml:value>(\d+)<', m, re.S)
        begin = re.search(r'<gml:begin>.*?<gml:timePosition[^>]*>([^<]*)<', m, re.S)
        if not plate:
            continue
        age = float(begin[1]) if begin and begin[1].replace('.', '').isdigit() else 600
        for ring in re.findall(r'<gml:exterior>.*?<gml:posList[^>]*>([^<]*)<', m, re.S):
            p = np.array(ring.split(), float).reshape(-1, 2)
            if len(p) < 3:
                continue
            x = np.degrees(np.unwrap(np.radians(p[:, 1])))
            xy = list(zip((x + 180) * 2, (90 - p[:, 0]) * 2))
            if abs(x[-1] - x[0]) > 180:  # all the way round: closed over the pole
                pole = 0 if p[:, 0].mean() > 0 else H
                xy += [(xy[-1][0], pole), (xy[0][0], pole)]
            for by in (-W, 0, W):
                shape = [(float(u) + by, float(v)) for u, v in xy]
                a.polygon(shape, fill=int(plate[1]))
                b.polygon(shape, fill=int(age))
    return np.array(ids), np.array(since)


# --- pictures --------------------------------------------------------------------------------------

def pack(h: np.ndarray) -> np.ndarray:
    """Metres to 0..255: 128 is the shore, and the steps are finest there."""
    return np.clip(np.where(h >= 0, 128 + 127 * np.sqrt(np.clip(h, 0, None) / HIGH), 127.5 - 127 * np.sqrt(np.clip(-h, 0, None) / DEEP)), 0, 255)


def shrink(a: np.ndarray, kind: int = Image.Resampling.BOX) -> np.ndarray:
    return np.array(Image.fromarray(a.astype(np.float32)).resize((W, H), kind))


def sheet(frames: list[np.ndarray]) -> Image.Image:
    rows = -(-len(frames) // ACROSS)
    o = np.zeros((rows * H, ACROSS * W), np.uint8)
    for i, f in enumerate(frames):
        y, x = i // ACROSS * H, i % ACROSS * W
        o[y:y + H, x:x + W] = np.round(f)
    return Image.fromarray(o)


def old(age: int) -> np.ndarray:
    b = np.array(Image.open(RAW / f'dem/{age}.webp').convert('L'), np.float32)[:, :-1]
    h = np.where(b >= 128, (b - 128) / 127 * HIGH, (b - 127) / 127 * DEEP)
    return pack(shrink(gaussian_filter(h, 0.8, mode=('nearest', 'wrap'))))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    frames = [old(a) for a in AGES]
    for n in range(0, len(frames), 40):
        sheet(frames[n:n + 40]).save(OUT / f'land-{n // 40}.webp', quality=QUALITY, method=6)

    # how the ground moves
    ids, since = plates()
    lat, lon = np.meshgrid(90 - (np.arange(H) + 0.5) / 2, (np.arange(W) + 0.5) / 2 - 180, indexing='ij')
    at = unit(lat, lon)
    weight = np.cos(np.radians(lat))
    have = np.unique(ids[ids > 0])
    moves = []
    for i, age in enumerate(AGES[:-1]):
        total, n = np.zeros((MH, MW, 3)), np.zeros((MH, MW))
        for p in have:
            q, r = turn(int(p), age), turn(int(p), age + 5)
            if q is None or r is None:
                continue
            on = (ids == p) & (since >= age + 5)
            a, b = spin(q, at[on]), spin(r, at[on])
            la, lo = latlon((a + b) / 2)
            y, x = np.minimum(MH - 1, ((90 - la) / 180 * MH).astype(int)), ((lo + 180) / 360 * MW).astype(int) % MW
            np.add.at(total, (y, x), (b - a) * weight[on][:, None])
            np.add.at(n, (y, x), weight[on])
        m = total / np.maximum(n, 1e-9)[..., None]
        wide = np.concatenate([n, n, n], 1) < 1e-6
        iy, ix = distance_transform_edt(wide, return_distances=False, return_indices=True)
        m3 = np.concatenate([m, m, m], 1)[iy, ix]
        m3 = np.stack([gaussian_filter(m3[..., c], 0.7, mode='nearest') for c in range(3)], -1)
        moves.append(m3[:, MW:2 * MW])
    print('longest move', max(np.abs(m).max() for m in moves))
    rows = -(-len(moves) // 12)
    o = np.full((rows * MH, 12 * MW, 3), 128, np.uint8)
    for i, m in enumerate(moves):
        o[i // 12 * MH:(i // 12 + 1) * MH, i % 12 * MW:(i % 12 + 1) * MW] = 128 + np.round(np.clip(m / REACH, -1, 1) * 42) * 3
    Image.fromarray(o).save(OUT / 'moves.webp', lossless=True, method=6)

    # the last 80,000 years: today's ground, with the worked-out changes
    import h5py
    f = h5py.File(RAW / 'ice.nc')
    ka = -f['time'][:] / 1000 if f['time'][:].min() < -100 else f['time'][:] / 1000
    today = np.load(RAW / 'today.npy')
    print('ice ages', ka)
    topo, thick = f['paleo_topography'], f['ice_thickness']
    pick = lambda d, k: d[int(np.argmin(np.abs(np.abs(ka) - k)))][::-1]
    grow = lambda a: np.array(Image.fromarray(np.nan_to_num(a[:, :-1]).astype(np.float32)).resize((W, H), Image.Resampling.BICUBIC))
    base = grow(pick(topo, 0))
    land = [pack(today + grow(pick(topo, k)) - base) for k in ICE]
    ice = [np.clip(np.sqrt(np.clip(grow(pick(thick, k)), 0, None) / 4200) * 255, 0, 255) for k in ICE]
    sheet(land + ice).save(OUT / 'ice.webp', quality=QUALITY, method=6)

    # a few places, in tenths of a degree, as far back as their ground goes
    places = json.loads((ROOT / 'pipeline/ages_places.json').read_text())
    out = {}
    for name, (la, lo) in places.items():
        y, x = int((90 - la) * 2), int((lo + 180) * 2)
        p, age0 = int(ids[y, x]), int(since[y, x])
        track = []
        for age in AGES:
            q = turn(p, age)
            if p == 0 or q is None or age > age0:
                break
            a, b = latlon(spin(q, unit(np.array(la), np.array(lo))))
            track += [round(float(a) * 10), round(float(b) * 10)]
        out[name] = track
        dry = [frames[n][min(H - 1, int((900 - track[2 * n]) / 5)), int((track[2 * n + 1] + 1800) / 5) % W] >= 120 for n in range(len(track) // 2)]
        print(f'{name}: plate {p}, {len(track) // 2 * 5 - 5} million years, on land or in shallow water {np.mean(dry):.2f}')
    (ROOT / 'src/data/ages.json').write_text(json.dumps(out, separators=(',', ':'), ensure_ascii=False) + '\n')


QUALITY = 74
if __name__ == '__main__':
    main()
