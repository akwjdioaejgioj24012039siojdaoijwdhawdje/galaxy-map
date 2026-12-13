"""Download Gaia DR3 (HATS on AWS open data), keep only stars with a usable distance.

Writes one .npz per HATS partition into OUT_DIR with arrays:
source_id(int64) ra dec parallax gmag bp_rp (float32; bp_rp NaN when missing).
Filter: parallax > 0 and parallax_over_error >= 5.  Resumable: skips existing files.
"""
import csv, io, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pyarrow.parquet as pq, fsspec, pyarrow.compute as pc

B = "https://stpubdata.s3.us-east-1.amazonaws.com/gaia/gaia_dr3/public/hats/gaia"
OUT = sys.argv[1] if len(sys.argv) > 1 else "raw/gaia_raw"
COLS = ["source_id", "ra", "dec", "parallax", "parallax_over_error", "phot_g_mean_mag", "bp_rp"]

def one(op):
    o, p = op
    out = f"{OUT}/{o}_{p}.npz"
    if os.path.exists(out):
        return 0
    url = f"{B}/dataset/Norder={o}/Dir={(int(p)//10000)*10000}/Npix={p}.parquet"
    for attempt in range(5):
        try:
            fs = fsspec.filesystem("http")
            with fs.open(url, cache_type="none") as f:
                t = pq.read_table(f, columns=COLS, pre_buffer=False)
            break
        except Exception as e:
            time.sleep(2 + attempt * 5)
    else:
        print("FAILED", url, flush=True); return 0
    plx = t["parallax"].to_numpy(zero_copy_only=False)
    poe = t["parallax_over_error"].to_numpy(zero_copy_only=False)
    g = t["phot_g_mean_mag"].to_numpy(zero_copy_only=False)
    keep = (np.nan_to_num(plx) > 0) & (np.nan_to_num(poe) >= 5) & np.isfinite(g)
    f32 = lambda c: t[c].to_numpy(zero_copy_only=False).astype(np.float32)[keep]
    tmp = out + ".tmp.npz"
    np.savez(tmp, source_id=t["source_id"].to_numpy(zero_copy_only=False)[keep],
             ra=t["ra"].to_numpy(zero_copy_only=False)[keep].astype(np.float64),
             dec=t["dec"].to_numpy(zero_copy_only=False)[keep].astype(np.float64),
             parallax=f32("parallax"), gmag=f32("phot_g_mean_mag"), bp_rp=f32("bp_rp"))
    os.replace(tmp, out)
    return int(keep.sum())

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    rows = list(csv.reader(io.StringIO(urllib.request.urlopen(B + "/partition_info.csv").read().decode())))[1:]
    done, kept, t0 = 0, 0, time.time()
    with ThreadPoolExecutor(16) as ex:
        for n in ex.map(one, [(r[0], r[1]) for r in rows]):
            done += 1; kept += n
            if done % 50 == 0:
                print(f"{done}/{len(rows)} partitions, kept {kept:,} this run, {time.time()-t0:.0f}s", flush=True)
    print("DONE", done, kept, flush=True)
