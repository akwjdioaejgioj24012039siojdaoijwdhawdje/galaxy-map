"""Gaia source ids in 4 bytes instead of 8.

An id is the star's order-12 HEALPix pixel (nested), then 28 bits that only tell stars of a pixel apart, then 7 zero bits.
The page has the star's position, so it can work the pixel out (src/core/healpix.ts does the same sums) and only needs to
be told when the star sits just across a border from it, because positions are rounded and stars move.
"""
import numpy as np

from pipeline.coords import EQ_TO_GAL

NSIDE = 1 << 12
ELSEWHERE = 15


def pixel_xyf(pos) -> tuple:
    """x, y and base pixel of the order-12 pixel in which a scene position lies, seen from the Sun."""
    p = np.asarray(pos, dtype=np.float64)
    gal = np.stack([p[:, 0], -p[:, 2], p[:, 1]], axis=-1)
    eq = gal @ EQ_TO_GAL
    r = np.sqrt((eq ** 2).sum(axis=1))
    z = eq[:, 2] / np.where(r > 0, r, 1)
    tt = np.mod(np.arctan2(eq[:, 1], eq[:, 0]) / (np.pi / 2), 4.0)
    tt = np.where(tt >= 4, 0.0, tt)
    # around the equator
    a = NSIDE * (0.5 + tt)
    b = NSIDE * z * 0.75
    jp, jm = np.floor(a - b).astype(np.int64), np.floor(a + b).astype(np.int64)
    fp, fm = jp // NSIDE, jm // NSIDE
    face = np.where(fp == fm, fp % 4 + 4, np.where(fp < fm, fp % 4, fm % 4 + 8))
    x, y = jm % NSIDE, NSIDE - jp % NSIDE - 1
    # around the poles
    polar = np.abs(z) > 2 / 3
    ntt = np.minimum(np.floor(tt), 3).astype(np.int64)
    tp = tt - ntt
    tmp = NSIDE * np.sqrt(3 * (1 - np.abs(z)))
    jp = np.minimum(np.floor(tp * tmp), NSIDE - 1).astype(np.int64)
    jm = np.minimum(np.floor((1 - tp) * tmp), NSIDE - 1).astype(np.int64)
    north = z >= 0
    face = np.where(polar, np.where(north, ntt, ntt + 8), face)
    x = np.where(polar, np.where(north, NSIDE - jm - 1, jp), x)
    y = np.where(polar, np.where(north, NSIDE - jp - 1, jm), y)
    return x, y, face


def _gather(v) -> np.ndarray:
    """Every second bit of v, from the lowest."""
    out = np.zeros(v.shape, dtype=np.int64)
    for k in range(12):
        out |= ((v >> (2 * k)) & 1) << k
    return out


def pack_ids(ids, pos) -> bytes:
    """u32 number of exceptions, that many (u32 star, u32 pixel), then a u32 for each star: 28 bits of its id, and in the top
    4 where its pixel is: 3 * (dx + 1) + dy + 1, or ELSEWHERE for an exception."""
    ids = np.asarray(ids, dtype=np.uint64)
    if (ids & np.uint64(127)).any():
        raise ValueError('a source id uses its lowest 7 bits')
    pix = (ids >> np.uint64(35)).astype(np.int64)
    rest = ((ids >> np.uint64(7)) & np.uint64((1 << 28) - 1)).astype(np.uint32)
    x, y, face = pixel_xyf(pos)
    dx, dy = _gather(pix & 0xffffff) - x, _gather((pix & 0xffffff) >> 1) - y
    near = (pix >> 24 == face) & (np.abs(dx) <= 1) & (np.abs(dy) <= 1)
    code = np.where(near, 3 * (dx + 1) + dy + 1, ELSEWHERE).astype(np.uint32)
    odd = np.flatnonzero(~near)
    head = np.concatenate([[len(odd)], np.stack([odd, pix[odd]], axis=-1).ravel()]).astype('<u4')
    return head.tobytes() + (rest | (code << np.uint32(28))).astype('<u4').tobytes()
