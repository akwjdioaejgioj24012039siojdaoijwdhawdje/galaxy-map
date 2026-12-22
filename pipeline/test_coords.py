import numpy as np
from pipeline.coords import equatorial_to_scene


def f(ra, dec, d):
    return equatorial_to_scene(np.array([ra]), np.array([dec]), np.array([d]))[0]


def test_galactic_centre():
    p = f(266.40499, -28.93617, 8178.0)
    assert np.allclose(p, [8178, 0, 0], atol=5)


def test_north_galactic_pole():
    assert np.allclose(f(192.85948, 27.12825, 1.0), [0, 1, 0], atol=1e-4)


def test_galactic_l90_maps_to_minus_z():
    # galactic l=90, b=0 is galactic +y; scene Z = -y
    assert np.allclose(f(318.00439, 48.32964, 100.0), [0, 0, -100], atol=1e-3)


def test_zero_distance():
    assert np.allclose(f(0, 0, 0), [0, 0, 0])


def test_shape():
    out = equatorial_to_scene(np.zeros(3), np.zeros(3), np.ones(3))
    assert out.shape == (3, 3) and out.dtype == np.float64
