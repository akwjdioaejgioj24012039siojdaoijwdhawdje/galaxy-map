"""Where the squares of the Moon's fine heights lie in their archive, so that the page can fetch single ones.

The US Geological Survey keeps them as one tar file of some 60 GB. This walks along its headers (it reads the whole file, in parts at the same time; nothing is kept)
and writes src/live/moon-tiles.bin: gzip of, for the levels 6, 8 and 10, the order of the rows, where each column starts and how long each square is,
in blocks of 512 bytes. src/live/globes.ts reads it.
"""
import collections
import gzip
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

URL = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/cesium_terrains/Lunar_terrain.tar'
OUT = Path(__file__).resolve().parent.parent / 'src/live/moon-tiles.bin'
NAME = re.compile(rb'Lunar_terrain/(\d+)/(\d+)/(\d+)\.terrain\0')
STEP = 1 << 25
PARTS = 64


def read(a: int, n: int) -> bytes:
    for attempt in range(6):
        try:
            return urllib.request.urlopen(urllib.request.Request(URL, headers={'Range': f'bytes={a}-{a + n - 1}'}), timeout=60).read()
        except OSError:
            if attempt == 5:
                raise
    return b''


def scan(span: tuple[int, int]) -> dict[tuple[int, int, int], tuple[int, int]]:
    pos, end = span
    found = {}
    while pos < end:
        b, p = read(pos, min(STEP, end + 32768 - pos)), 0
        while p + 512 <= len(b) and pos + p < end:
            head = b[p:p + 512]
            if head[257:262] != b'ustar':
                p += 512
                continue
            size = int(head[124:135].strip(b'\0 ') or b'0', 8)
            if m := NAME.match(head):
                found[tuple(int(v) for v in m.groups())] = (pos + p, size)
            p += 512 + (size + 511) // 512 * 512
        if not p:
            break
        pos += p
    return found


if __name__ == '__main__':
    total = int(urllib.request.urlopen(urllib.request.Request(URL, method='HEAD')).headers['Content-Length'])
    cuts = [total * i // PARTS // 512 * 512 for i in range(PARTS)] + [total]
    tiles = collections.defaultdict(dict)
    with ThreadPoolExecutor(8) as pool:
        for part in pool.map(scan, zip(cuts, cuts[1:])):
            for (z, x, y), v in part.items():
                tiles[z][x, y] = v
    blob = b''
    for z in (6, 8, 10):
        t = tiles[z]
        wide = max(x for x, _ in t) + 1
        # every column holds its rows in the same order, without gaps
        order = [y for _, y in sorted((at, y) for (x, y), (at, _) in t.items() if x == 0)]
        starts = [t[x, order[0]][0] // 512 for x in range(wide)]
        sizes = np.array([[(t[x, y][1] + 511) // 512 for y in order] for x in range(wide)], np.uint8)
        blob += np.array(order, '<u2').tobytes() + np.array(starts, '<u4').tobytes() + sizes.tobytes()
    OUT.write_bytes(gzip.compress(blob, 9))
    print(OUT, OUT.stat().st_size)
