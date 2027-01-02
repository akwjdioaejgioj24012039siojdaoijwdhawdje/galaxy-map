"""Coarse heights of the whole Moon and Mars, for when nothing else has loaded: 1440 x 720 points each, in steps of 10 m.

Moon: LRO LOLA 118 m (US Geological Survey). Mars: MESA (planetarydems.org, CC BY 4.0). Both are read straight from public servers.
Writes public/data/globes.bin: gzip of int16 steps from point to point, rows from the north, from 180 degrees west, first the Moon, then Mars.
pipeline/moon_tiles.py goes with it: where the squares of the Moon's fine heights lie in their archive.
"""
import gzip
import struct
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

W, H = 1440, 720
ROOT = Path(__file__).resolve().parent.parent
LOLA = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Lunar_LRO_LOLA_Global_LDEM_118m_Mar2014.tif'
MESA = 'https://planetarydems.s3.us-west-2.amazonaws.com/mars/mesa/v1/dem/mesa_mars_dem_18m_v1.tif'


def piece(url: str, at: int, n: int) -> bytes:
    r = urllib.request.Request(url, headers={'Range': f'bytes={at}-{at + n - 1}'})
    with urllib.request.urlopen(r, timeout=60) as f:
        return f.read()


def moon() -> np.ndarray:
    first = struct.unpack('<I', piece(LOLA, 369032, 4))[0]
    row = 92160 * 2

    def line(j: int) -> np.ndarray:
        a = np.frombuffer(piece(LOLA, first + (j * 64 + 32) * row, row), '<i2').astype(float) / 2
        return a.reshape(W, 64).mean(1)

    with ThreadPoolExecutor(12) as pool:
        return np.stack(list(pool.map(line, range(H))))


def mars() -> np.ndarray:
    w, h, at, size = 2315, 1157, 42924244, 42924364  # one of the smaller copies inside the file
    nx, ny = -(-w // 512), -(-h // 512)
    offs = struct.unpack(f'<{nx * ny}Q', piece(MESA, at, 8 * nx * ny))
    lens = struct.unpack(f'<{nx * ny}I', piece(MESA, size, 4 * nx * ny))
    out = np.zeros((ny * 512, nx * 512))
    for k in range(nx * ny):
        b = np.frombuffer(zlib.decompress(piece(MESA, offs[k], lens[k])), np.uint8).reshape(512, 2048)
        b = np.cumsum(b, axis=1, dtype=np.uint8).reshape(512, 4, 512)
        v = np.ascontiguousarray(b.transpose(0, 2, 1)).view('>f4')[..., 0]
        out[k // nx * 512:][:512, k % nx * 512:][:, :512] = v
    out = out[:h, :w]
    bad = out < -9000
    out[bad] = np.median(out[~bad])
    y = (np.arange(H) + 0.5) * h / H - 0.5
    x = (np.arange(W) + 0.5) * w / W - 0.5
    x0, y0 = np.floor(x).astype(int), np.clip(np.floor(y).astype(int), 0, h - 2)
    f, g = x - x0, (y - y0)[:, None]
    at_ = lambda j, i: out[j][:, i % w]
    return (at_(y0, x0) * (1 - f) + at_(y0, x0 + 1) * f) * (1 - g) + (at_(y0 + 1, x0) * (1 - f) + at_(y0 + 1, x0 + 1) * f) * g


def main() -> None:
    both = np.stack([moon(), mars()])
    v = np.round(both / 10).astype('<i2')
    d = np.diff(v, axis=2, prepend=0).astype('<i2')
    # the low bytes, then the high ones: they pack better apart
    b = np.frombuffer(d.tobytes(), np.uint8).reshape(-1, 2)
    z = gzip.compress(b[:, 0].tobytes() + b[:, 1].tobytes(), 9)
    (ROOT / 'public/data/globes.bin').write_bytes(z)
    print(len(z), both.min((1, 2)), both.max((1, 2)))


if __name__ == '__main__':
    main()
