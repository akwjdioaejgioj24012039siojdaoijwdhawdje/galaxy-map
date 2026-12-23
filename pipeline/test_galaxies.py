"""Checks on the shipped galaxy files."""
import json

import numpy as np

from pipeline.galaxies import comoving_mpc, kind_of


def test_distance_from_redshift():
    assert abs(comoving_mpc(0.01) - 44) < 3
    assert 3200 < comoving_mpc(1.0) < 3500


def test_kinds():
    assert [kind_of(h) for h in ('Sb', 'SBc', 'S0', 'E2', 'IB')] == [0, 1, 2, 3, 4]


def test_galaxies_are_sane():
    rows = json.load(open('public/data/galaxies.json'))
    assert len(rows) > 9000
    a = np.array([r[2:13] for r in rows], float)
    assert np.isfinite(a).all()
    assert np.allclose(np.linalg.norm(a[:, 5:8], axis=1), 1, atol=0.01)
    assert (a[:, 3] > 0).all() and (a[:, 3] < 120).all()
    assert not any(r[0].startswith('PGC 0') for r in rows)


def test_cosmos_size():
    import os
    assert os.path.getsize('public/data/cosmos.bin') % 10 == 0
