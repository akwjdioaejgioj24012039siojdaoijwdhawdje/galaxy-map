"""Shared coordinate transform: equatorial (J2000) -> scene (parsecs).

Scene axes: galactic (x, y, z) -> scene (X=x, Y=z, Z=-y). Origin is the Sun.
"""
import numpy as np

# IAU J2000 equatorial -> galactic rotation matrix (Hipparcos).
EQ_TO_GAL = np.array([
    [-0.0548755604162154, -0.8734370902348850, -0.4838350155487132],
    [+0.4941094278755837, -0.4448296299600112, +0.7469822444972189],
    [-0.8676661490190047, -0.1980763734312015, +0.4559837761750669],
])


def equatorial_to_scene(ra_deg, dec_deg, dist_pc) -> np.ndarray:
    ra = np.radians(np.asarray(ra_deg, dtype=np.float64))
    dec = np.radians(np.asarray(dec_deg, dtype=np.float64))
    d = np.asarray(dist_pc, dtype=np.float64)
    eq = np.stack([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)], axis=-1)
    gal = (eq @ EQ_TO_GAL.T) * d[..., None]
    return np.stack([gal[..., 0], gal[..., 2], -gal[..., 1]], axis=-1)
