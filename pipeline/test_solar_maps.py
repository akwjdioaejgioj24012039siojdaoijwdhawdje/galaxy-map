import numpy as np
from PIL import Image

from pipeline.solar_maps import fill_gaps, usgs_map


def test_unmapped_areas_are_filled_from_their_surroundings():
    a = np.full((128, 256, 3), 120.0)
    a[90:] = 0
    out = fill_gaps(a)
    assert abs(out - 120).max() < 1
    assert (fill_gaps(np.full((8, 16, 3), 50.0)) == 50).all()


def test_tint_and_brightness():
    out = np.asarray(usgs_map(Image.new('L', (64, 32), 60), (1.1, 1.0, 0.9), 100))
    assert out[16, 5].tolist() == [110, 100, 90]
