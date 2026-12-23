"""Turns the pictures of pipeline/fetch_shapes.py into maps of the discs, seen from straight above.

Writes public/data/shapes/<code>.jpg, SIDE x SIDE: the galaxy fills the circle of radius 1 / REACH, its long axis on the sky
runs up. The wide light comes from the infrared pictures, the fine detail from the visible ones. The colours are chosen to
look like a photograph: gold where old stars are, blue where warm dust gives young ones away. Also all.jpg,
the same small and side by side, and shapes.json (see about()).
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, median_filter

from pipeline.coords import equatorial_to_scene
from pipeline.shape_list import SHAPES, sky

SIDE = 768
TILE, ACROSS = 256, 8  # the small ones, all on one sheet
REACH = 1.2
OLD, YOUNG, GAS = np.array([1.0, 0.76, 0.48]), np.array([0.42, 0.64, 1.0]), np.array([1.0, 0.36, 0.5])


def fill(a: np.ndarray, floor=0.0) -> np.ndarray:
    """Holes take the average of what is around them, near things first."""
    ok = np.isfinite(a)
    v, out = np.where(ok, a, 0.0), np.where(ok, a, np.nan)
    enough = min(0.08, 0.35 * ok.mean())  # few pixels got a value where the sky is drawn larger than it was taken
    for s in (1, 2, 4, 9, 20, 45):
        w = gaussian_filter(ok.astype(np.float32), s)
        near = gaussian_filter(v, s) / np.maximum(w, 1e-6)
        out = np.where(np.isfinite(out), out, np.where(w > enough, near, np.nan))
    return np.where(np.isfinite(out), out, floor)


def zoom_to(q: np.ndarray, by: int, shape: tuple) -> np.ndarray:
    if by == 1:
        return q
    at = np.mgrid[0:shape[0], 0:shape[1]] / by
    return map_coordinates(q, at, order=1, mode='nearest')


def holes(a: np.ndarray) -> np.ndarray:
    """1 where stars of our own galaxy were cut out, 0 elsewhere, with soft edges."""
    ok = np.isfinite(a).astype(np.float32)
    here, usual = gaussian_filter(ok, 3), gaussian_filter(ok, 40) + 1e-6
    return gaussian_filter((here / usual < 0.35).astype(np.float32), 4)


def specks(a: np.ndarray, size: int, limit: float) -> np.ndarray:
    """Takes away points that stand far out of their surroundings: stars that Gaia didn't know to be ours."""
    by = max(1, size // 6)  # the wide median from every few pixels: as good, and much faster
    h, w = a.shape
    small = gaussian_filter(a, by / 2)[::by, ::by] if by > 1 else a
    n = max(3, size // by | 1)
    wide = lambda q: zoom_to(median_filter(q, n), by, (h, w))
    m = wide(small)
    rough = 1.48 * wide(np.abs(a - m)[::by, ::by]) + 1e-9
    return np.where(a - m > limit * rough + 0.25 * np.abs(m), m, a)


def level(a: np.ndarray, r: np.ndarray) -> np.ndarray:
    """Takes off the sky, measured outside the galaxy."""
    return a - np.nanmedian(a[(r > 1.12) & (r < 1.29)])


def compose(code: str, raw: str) -> np.ndarray:
    tilt, turn = SHAPES[code]
    ir = np.load(f'{raw}/{code}.wise.npz')
    half, n = float(ir['half']), ir['img'].shape[1]
    radius = half / 1.3
    c = np.cos(np.radians(tilt))
    # the picture: x to the west, y to the north, in degrees
    y, x = np.mgrid[0:n, 0:n]
    x, y = (x + 0.5) / n * 2 * half - half, half - (y + 0.5) / n * 2 * half
    t = np.radians(turn)
    along, across = (-x * np.sin(t) + y * np.cos(t)) / radius, (x * np.cos(t) + y * np.sin(t)) / radius
    r = np.hypot(along, across / max(c, 0.25))
    px = 2 * half / n * 3600  # arcseconds

    def pre(a):
        # the comb of rows that fell between the pixels, then stars
        return fill(a.astype(np.float32))

    w1, w3 = (level(pre(a), r) for a in ir['img'])
    k = max(3, int(round(16 / px)) | 1)
    w1 = specks(w1, k, 5.0)
    s = np.nanpercentile(w1[r < 0.35], 60)
    s3 = np.nanpercentile(np.maximum(w3[r < 0.6], 0), 80)
    w1, w3 = np.maximum(w1, 0) / s, np.maximum(w3, 0) / s3
    fine = np.zeros_like(w1)
    blue = np.zeros_like(w1)
    path = f'{raw}/{code}.ps1.npz'
    if os.path.exists(path):
        img = np.load(path)['img']
        bands = [pre(a) for a in img]
        lum = np.mean(bands, axis=0)
        lum = specks(lum, max(3, int(round(6 / px)) | 1), 7.0) if tilt else lum
        wide = max(1.0, 9 / px)
        high = gaussian_filter(lum, 0.9) - gaussian_filter(lum, wide)
        there = 1 - np.clip(1.6 * np.maximum.reduce([holes(a) for a in img]), 0, 1)
        high *= there * np.clip(0.25 / half, 0.4, 1) * np.clip(1.7 * c, 0.45, 1)  # wide ones break up into single stars
        # as bright as the same place in the infrared
        inside = (r > 0.12) & (r < 0.7)
        base = gaussian_filter(lum, wide)
        ok = inside & (base > np.percentile(base[inside], 50))
        gain = np.median(gaussian_filter(w1, wide)[ok] / np.maximum(base[ok], 1e-6))
        fine = high * float(np.clip(gain, 0, 1e9))
        if len(bands) == 3:
            g, i = bands[0], bands[2]
            blue = there * gaussian_filter((g - gaussian_filter(g, wide)) - 0.55 * (i - gaussian_filter(i, wide)), 1) * gain
    # light: a curve that keeps the faint arms and the bright middle in one picture
    glow = lambda v: np.arcsinh(v * 3.0) / np.arcsinh(24.0)
    a, b = glow(w1), glow(w3 * 0.8)
    ref = np.maximum(gaussian_filter(w1, 4), 0.05)
    d = np.clip(fine / ref, -0.75, 1.5)
    young = np.clip(b * np.clip(0.4 + r, 0, 1.2), 0, 1)
    rgb = a[..., None] * (OLD * (1 - 0.72 * young[..., None]) + YOUNG * 0.72 * young[..., None]) + (0.36 * b * np.clip(r * 2.2, 0, 1))[..., None] * YOUNG
    up, down = np.clip(d, 0, None)[..., None], np.clip(-d, 0, None)[..., None]
    rgb = rgb * (1 - down * np.array([0.75, 0.98, 1.15])).clip(0.08) + rgb * up * np.array([0.7, 0.85, 1.0])
    hot = np.clip((w3 / np.maximum(gaussian_filter(w3, 12 / px), 0.12) - 1.45) * 0.9, 0, 1) * np.clip(b * 1.6, 0, 1) * np.clip(r * 5 - 0.6, 0, 1)
    rgb += hot[..., None] * GAS * 0.45
    rgb += (np.clip(blue / ref, 0, 1.2) * a * 0.9)[..., None] * YOUNG
    # turned to be seen from above
    v, u = np.mgrid[0:SIDE, 0:SIDE]
    u, v = ((u + 0.5) / SIDE * 2 - 1) * REACH, (1 - (v + 0.5) / SIDE * 2) * REACH
    lx, ly = v * radius, u * radius * (c if tilt else 1)
    west, north = -lx * np.sin(t) + ly * np.cos(t), lx * np.cos(t) + ly * np.sin(t)
    at = [(half - north) / (2 * half) * n - 0.5, (west + half) / (2 * half) * n - 0.5]
    step = max(1.0, 2 * REACH * radius / SIDE / (2 * half / n))
    out = np.stack([map_coordinates(gaussian_filter(rgb[..., q], 0.42 * step), at, order=1, mode='nearest') for q in range(3)], -1)
    rr = np.hypot(u, v)
    # the round middle of a tilted galaxy would be drawn out into a bar: there, each ring gets its usual colour
    if tilt > 48:
        inner = 0.2 if tilt > 70 else 0.13
        ring = (rr / REACH * SIDE / 2).astype(int)
        mean = np.stack([np.bincount(ring.ravel(), out[..., q].ravel()) / np.maximum(np.bincount(ring.ravel()), 1) for q in range(3)], -1)
        keep = np.clip((rr - inner * 0.6) / (inner * 0.8), 0, 1)[..., None]
        out = out * keep + mean[ring] * (1 - keep)
    out -= np.median(out[(rr > 1.08) & (rr < 1.18)], axis=0).clip(0) * 1.1
    out *= np.clip((1.16 - rr) / 0.22, 0, 1)[..., None]
    return np.clip(out, 0, None)


def about(code: str) -> list:
    """File, name in galaxies.json, how much wider the picture is than the catalogue's galaxy, and which way the picture's right
    and up point in the scene (unit vectors). Which edge of a tilted disc is the near one can't be told from the picture: that is
    a guess."""
    tilt, turn = np.radians(SHAPES[code])
    ra, dec, half = sky(code)
    out = equatorial_to_scene(ra, dec, 1.0)
    north = equatorial_to_scene(ra, dec + 90, 1.0)
    west = equatorial_to_scene(ra - 90, 0.0, 1.0)
    up = north * np.cos(turn) - west * np.sin(turn)
    right = (west * np.cos(turn) + north * np.sin(turn)) * np.cos(tilt) + out * np.sin(tilt)
    letters = code.rstrip('0123456789-')
    name = code if '-' in code else f'{letters} {int(code[len(letters):])}'
    return [code, name, round(half / sky(code, True)[2], 3), *(round(float(v), 4) for v in (*right, *up))]


def crash(code: str, raw: str) -> np.ndarray:
    """Two galaxies in a crash have no disc to turn: just their picture in visible light."""
    f = np.load(f'{raw}/{code}.ps1.npz')
    n, half = f['img'].shape[1], float(f['half'])
    y, x = np.mgrid[0:n, 0:n]
    r = np.hypot(x - n / 2, y - n / 2) / (n / 2 / 1.3)
    g, m, i = (gaussian_filter(level(fill(a.astype(np.float32)), r), 1.2) for a in f['img'])
    k = [np.percentile(b[r < 0.2], 75) for b in (i, m, g)]
    rgb = np.stack([b / q * w for b, q, w in zip((i, m, g), k, (1.0, 0.9, 0.95))], -1).clip(0)
    lum = rgb.mean(-1, keepdims=True)
    rgb = lum + 1.05 * (rgb - lum)
    rgb = rgb.clip(0) * np.arcsinh(lum * 6) / (np.maximum(lum, 1e-4) * np.arcsinh(24.0))
    # the long tails are too faint for the other survey
    w = np.load(f'{raw}/{code}.wise.npz')['img'][0]
    w = gaussian_filter(specks(level(fill(w.astype(np.float32)), r), 21, 4.0), 2.5)
    # only along the tails, traced by hand (parts of the finished picture): all around them are smudges of single stars
    tails = [[(.17, .1), (.18, .2), (.21, .31), (.26, .41), (.32, .49), (.4, .55)], [(.4, .62), (.35, .7), (.35, .8), (.4, .89), (.47, .97)]]
    gap = (np.hypot(x / n - 0.48, y / n - 0.56) - 0.15).clip(0)
    for t in tails:
        for (x0, y0), (x1, y1) in zip(t, t[1:]):
            for k2 in np.linspace(0, 1, 9):
                px, py = ((a + (b - a) * k2 - 0.5) * REACH / 1.3 + 0.5 for a, b in ((x0, x1), (y0, y1)))
                gap = np.minimum(gap, np.hypot(x / n - px, y / n - py))
    w = w * np.clip(1.6 - gap / 0.036, 0, 1)
    rgb += (0.3 * (w / 1.2).clip(0, 1) * (1 - lum[..., 0]).clip(0, 1))[..., None] * np.array([1.0, 0.82, 0.62])
    at = np.mgrid[0:SIDE, 0:SIDE] / SIDE * REACH / 1.3 * n + n / 2 * (1 - REACH / 1.3)
    out = np.stack([map_coordinates(rgb[..., q], at, order=1) for q in range(3)], -1)
    v, u = np.mgrid[0:SIDE, 0:SIDE] / SIDE * 2 - 1
    out -= 0.03
    return (out * np.clip((1.16 - np.hypot(u, v) * REACH) / 0.22, 0, 1)[..., None]).clip(0)


def bright(a: np.ndarray) -> np.ndarray:
    """All galaxies about as bright, and no colour burnt out."""
    a = a * (0.5 / max(1e-6, np.percentile(a.max(-1), 90)))
    most = a.max(-1, keepdims=True)
    return a * (1 - np.exp(-most * 1.25)) / np.maximum(most, 1e-6)


if __name__ == '__main__':
    raw, dest = sys.argv[1], sys.argv[2]
    os.makedirs(dest, exist_ok=True)
    for code in sys.argv[3:] or SHAPES:
        if os.path.exists(f'{raw}/{code}.wise.npz'):
            im = Image.fromarray(((crash(code, raw) if code == 'NGC4038' else bright(compose(code, raw))) * 255).round().clip(0, 255).astype(np.uint8))
            im.save(f'{dest}/{code}.jpg', quality=86)
    done = [c for c in SHAPES if os.path.exists(f'{dest}/{c}.jpg')]
    sheet = Image.new('RGB', (TILE * ACROSS, TILE * -(-len(done) // ACROSS)))
    for i, c in enumerate(done):
        sheet.paste(Image.open(f'{dest}/{c}.jpg').resize((TILE, TILE), Image.LANCZOS), (i % ACROSS * TILE, i // ACROSS * TILE))
    sheet.save(f'{dest}/all.jpg', quality=88)
    json.dump([about(c) for c in done], open(f'{dest}/shapes.json', 'w'), separators=(',', ':'))
