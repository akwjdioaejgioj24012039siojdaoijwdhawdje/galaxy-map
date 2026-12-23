"""Download what the map needs from Gaia DR4 (HATS files at data.lsdb.io): stars with a usable distance.

Writes one .npz per HATS partition into OUT_DIR with arrays:
source_id(int64) ra dec (float64) parallax gmag bp_rp (float32; bp_rp NaN when missing).
Filter: G < G_MAX, parallax > 0, parallax_over_error >= 5 and astrometry not flagged as unreliable.
Reads about 45 GB of a 1 TB catalogue. Resumable: skips existing files.
"""
import csv
import io
import os
import sys
import threading
import time
import urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import numpy as np
import pyarrow.parquet as pq
import requests

BASE = 'https://data.lsdb.io/hats/gaia_dr4/gaia'
OUT = sys.argv[1] if len(sys.argv) > 1 else 'raw/gaia_dr4'
G_MAX = 15.0
PROCESSES = 4
CONNECTIONS = 7  # per process
# the HEALPix number is the position to 0.4 thousandths of an arcsecond, in a third of the bytes of ra and dec
COLS = ['_healpix_29', 'source_id', 'unreliable_astrometry', 'parallax', 'parallax_over_error', 'phot_g_mean_mag', 'bp_rp']


def sky_position(healpix29: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """ra, dec in degrees of order-29 nested HEALPix numbers."""
    from astropy_healpix import healpix_to_lonlat
    lon, lat = healpix_to_lonlat(healpix29, 1 << 29, order='nested')
    return lon.deg, lat.deg


class SparseFile(io.RawIOBase):
    """A remote file of which only some byte ranges have been read."""

    def __init__(self, size: int, chunks: dict[int, bytes]):
        self.size, self.chunks, self.at = size, chunks, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.at

    def seek(self, offset, whence=0):
        self.at = offset + (0, self.at, self.size)[whence]
        return self.at

    def read(self, n=-1):
        n = self.size - self.at if n < 0 else n
        for start, data in self.chunks.items():
            if start <= self.at and self.at + n <= start + len(data):
                out = data[self.at - start:self.at - start + n]
                self.at += n
                return out
        raise OSError(f'bytes {self.at}+{n} were not fetched')


local = threading.local()


def get_range(url: str, first: int, last: int) -> bytes:
    """Bytes first..last; a negative `first` counts from the end of the file."""
    if not hasattr(local, 'session'):
        local.session = requests.Session()
    spec = f'{first}' if first < 0 else f'{first}-{last}'
    for attempt in range(7):
        try:
            r = local.session.get(url, headers={'Range': f'bytes={spec}'}, timeout=60)
            if r.status_code == 206:
                return r.content if first >= 0 else (r.content, int(r.headers['Content-Range'].split('/')[1]))
            err = f'HTTP {r.status_code}'
        except requests.RequestException as e:
            err = repr(e)[:120]
        time.sleep(2 + attempt * 8)
    raise OSError(f'{url}: {err}')


def read_columns(url: str, pool: ThreadPoolExecutor):
    """The columns COLS of a remote Parquet file, reading nothing else of it."""
    tail, size = get_range(url, -1_500_000, 0)
    need = int.from_bytes(tail[-8:-4], 'little') + 8
    if need > len(tail):
        tail, size = get_range(url, -need, 0)
    chunks = {size - len(tail): tail}
    meta = pq.read_metadata(SparseFile(size, chunks))
    ranges = []
    for g in range(meta.num_row_groups):
        for c in range(meta.num_columns):
            col = meta.row_group(g).column(c)
            if col.path_in_schema in COLS:
                start = min(x for x in (col.dictionary_page_offset, col.data_page_offset) if x)
                ranges.append([start, start + col.total_compressed_size])
    ranges.sort()
    merged = [ranges[0]]
    for a, b in ranges[1:]:
        if a - merged[-1][1] < 200_000:
            merged[-1][1] = b
        else:
            merged.append([a, b])
    for (a, _), data in zip(merged, pool.map(lambda r: get_range(url, r[0], r[1] - 1), merged)):
        chunks[a] = data
    return pq.ParquetFile(SparseFile(size, chunks), pre_buffer=False).read(columns=COLS, use_threads=False)


def fetch(part: tuple[str, str]) -> int:
    """Stars kept of one partition."""
    order, pix = part
    out = f'{OUT}/{order}_{pix}.npz'
    if os.path.exists(out):
        return 0
    if not hasattr(local, 'pool'):
        local.pool = ThreadPoolExecutor(CONNECTIONS)
    try:
        table = read_columns(f'{BASE}/dataset/Norder={order}/Dir={int(pix) // 10000 * 10000}/Npix={pix}.parquet', local.pool)
    except OSError as err:
        print('FAILED', err, flush=True)
        return 0
    col = {c: table[c].to_numpy(zero_copy_only=False) for c in COLS}
    g, plx = col['phot_g_mean_mag'], np.nan_to_num(col['parallax'])
    bad = np.array([bool(v) for v in col['unreliable_astrometry']]) if col['unreliable_astrometry'].dtype == object else col['unreliable_astrometry']
    keep = (g < G_MAX) & (plx > 0) & (np.nan_to_num(col['parallax_over_error']) >= 5) & ~bad
    ra, dec = sky_position(col['_healpix_29'][keep])
    tmp = f'{out}.tmp.npz'
    np.savez(tmp, source_id=col['source_id'][keep], ra=ra, dec=dec, parallax=plx[keep].astype(np.float32),
             gmag=g[keep].astype(np.float32), bp_rp=col['bp_rp'][keep].astype(np.float32))
    os.replace(tmp, out)
    return int(keep.sum())


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    rows = list(csv.reader(io.StringIO(urllib.request.urlopen(f'{BASE}/partition_info.csv').read().decode())))[1:]
    kept, start = 0, time.time()
    with ProcessPoolExecutor(PROCESSES) as pool:
        for done, n in enumerate(pool.map(fetch, [(r[0], r[1]) for r in rows]), 1):
            kept += n
            if done % 20 == 0:
                print(f'{done}/{len(rows)} partitions, kept {kept:,} this run, {time.time() - start:.0f}s', flush=True)
    print('DONE', len(rows), kept, flush=True)
