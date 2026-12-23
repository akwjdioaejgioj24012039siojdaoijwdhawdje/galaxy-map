import pytest
import numpy as np
from pipeline.gaia_octree import STAR, HygMatcher, build_octree, select_stars
from pipeline.coords import equatorial_to_scene


def _synthetic(n=100_000, seed=1):
    rng = np.random.default_rng(seed)
    pos = (rng.normal(size=(n, 3)) * 800).astype(np.float32)
    absg = rng.normal(5, 3, n).astype(np.float32)
    return pos, absg


def test_every_point_once_within_cap_and_cube():
    pos, absg = _synthetic()
    nodes = build_octree(pos, absg, node_cap=1000)
    allidx = np.concatenate([n.idx for n in nodes])
    assert len(allidx) == len(pos) and len(np.unique(allidx)) == len(pos)
    for n in nodes:
        assert len(n.idx) <= 1000
        p = pos[n.idx]
        c = np.array(n.center)
        assert np.all(np.abs(p - c) <= n.half + 1e-3)
    assert nodes[0].id == 'r' and nodes[0].half % 1000 == 0


def test_luminous_first_property():
    pos, absg = _synthetic()
    nodes = build_octree(pos, absg, node_cap=1000)
    by_id = {n.id: n for n in nodes}

    def subtree_min(nid):
        n = by_id[nid]
        m = absg[n.idx].min() if len(n.idx) else np.inf
        return min([m] + [subtree_min(k) for k in n.children])

    checked = 0
    for n in nodes:
        for k in n.children:
            assert absg[n.idx].max() <= subtree_min(k)
            checked += 1
    assert checked > 0


def test_crossmatch_drops_close_keeps_far():
    m = HygMatcher(np.array([10.0]), np.array([20.0]), np.array([5.0]))
    arc = 1.0 / 3600
    ra = np.array([10.0 + arc / np.cos(np.radians(20.0)), 10.0 + 5 * arc / np.cos(np.radians(20.0)),
                   10.0 + arc / np.cos(np.radians(20.0))])
    dec = np.array([20.0, 20.0, 20.0])
    gmag = np.array([5.3, 5.3, 9.0])  # third: close but magnitude differs
    assert list(m.is_match(ra, dec, gmag)) == [True, False, False]


def test_select_stars_streaming_brightest(tmp_path):
    rng = np.random.default_rng(3)
    files = []
    for i in range(3):
        n = 500
        p = tmp_path / f'f{i}.npz'
        np.savez(p, source_id=np.arange(n, dtype=np.int64) + i * n, ra=rng.uniform(0, 360, n),
                 dec=rng.uniform(-80, 80, n), parallax=rng.uniform(1, 5, n).astype(np.float32),
                 gmag=rng.uniform(5, 18, n).astype(np.float32), bp_rp=rng.normal(1, .5, n).astype(np.float32))
        files.append(str(p))
    m = HygMatcher(np.array([400.0]), np.array([0.0]), np.array([5.0]))
    s = select_stars(files, m, max_stars=100)
    allg = np.concatenate([np.load(f)['gmag'] for f in files])
    assert len(s['gmag']) == 100
    assert np.allclose(np.sort(s['gmag']), np.sort(allg)[:100])


def test_max_depth_respects_cap_and_reports_dropped():
    pos = np.zeros((500, 3), dtype=np.float32)  # coincident points can never be separated
    absg = np.arange(500, dtype=np.float32)
    stats = {}
    nodes = build_octree(pos, absg, node_cap=10, max_depth=2, stats=stats)
    assert all(len(n.idx) <= 10 for n in nodes)
    kept = sum(len(n.idx) for n in nodes)
    assert stats['dropped'] == 500 - kept > 0
    # most luminous retained at the root
    assert list(nodes[0].idx) == list(range(10))


def test_end_to_end_build(tmp_path):
    import json
    from pipeline.gaia_octree import build
    raw = tmp_path / 'raw'
    raw.mkdir()
    rng = np.random.default_rng(5)
    n = 50
    sid = (np.arange(n, dtype=np.int64) + 2**40 + 123456789)
    data = dict(source_id=sid, ra=rng.uniform(0, 360, n), dec=rng.uniform(-60, 60, n),
                parallax=rng.uniform(1, 5, n).astype(np.float32),
                gmag=rng.uniform(8, 15, n).astype(np.float32), bp_rp=rng.normal(1, .5, n).astype(np.float32))
    np.savez(raw / 'a.npz', **data)
    np.savez(raw / 'b.tmp.npz', **{**data, 'source_id': sid + 10**6})  # must be ignored
    hyg = tmp_path / 'hyg.csv'
    hyg.write_text('id,hip,hd,hr,gl,bf,proper,ra,dec,dist,pmra,pmdec,rv,mag,absmag,spect,ci,x,y,z,vx,vy,vz,'
                   'rarad,decrad,pmrarad,pmdecrad,bayer,flam,con,comp,comp_primary,base,lum,var,var_min,var_max\n')
    out = tmp_path / 'out'
    stats = build(str(raw), str(hyg), str(out), max_stars=1000, node_cap=20)
    assert stats['stars'] == n and stats['files'] == 1
    man = json.loads((out / 'manifest.json').read_text())
    assert 'half' in man and man['nodes']
    for nid, v in man['nodes'].items():
        assert set(v) == {'c', 'h', 'n', 'k', 'p', 'o'}
    ids = []
    for nid, v in man['nodes'].items():
        raw_bytes = (out / f"p_{v['p']}.bin").read_bytes()[v['o']:v['o'] + 10 * v['n']]
        assert len(raw_bytes) == 10 * v['n']
        rec = np.frombuffer(raw_bytes, dtype=STAR)
        mine = np.frombuffer((out / f"i_{v['p']}.bin").read_bytes(), '<u8')[v['o'] // 10:v['o'] // 10 + v['n']]
        ids += mine.tolist()
        q = np.column_stack([(rec['xyz'] >> np.uint64(s)) & np.uint64((1 << 21) - 1) for s in (0, 21, 42)])
        got = np.array(v['c']) - v['h'] + (q + 0.5) * 2 * v['h'] / (1 << 21)
        i = mine.astype(np.int64) - sid[0]
        want = equatorial_to_scene(data['ra'][i], data['dec'][i], 1000 / data['parallax'][i].astype(float))
        assert np.abs(got - want).max() < 2 * v['h'] / (1 << 21)
    assert sorted(ids) == sorted(sid.tolist())


# ---- bugfix tests (B1, B4, B11) ----
def test_crossmatch_3d_catches_high_proper_motion_duplicate():
    from pipeline.coords import equatorial_to_scene
    hra, hdec, hd = np.array([100.0]), np.array([-30.0]), np.array([2.0])
    hpos = equatorial_to_scene(hra, hdec, hd)
    m = HygMatcher(hra, hdec, np.array([11.0]), hyg_pos=hpos)
    # Gaia epoch star moved ~20" on the sky (outside 2") but only ~0.0002 pc in 3D
    gra, gdec = np.array([100.0, 100.0, 100.0]), np.array([-30.0 + 20 / 3600] * 3)
    gdist = np.array([2.0, 2.0, 2.0])
    gpos = equatorial_to_scene(gra, gdec, gdist)
    gpos[2] = hpos[0] + [0.2, 0, 0]  # third: 0.2 pc away -> not a duplicate
    got = m.is_match(gra, gdec, np.array([11.3, 14.0, 11.3]), pos=gpos)
    assert list(got) == [True, False, False]  # second: magnitude differs by 3


def test_select_stars_dedups_source_ids_within_and_across_files(tmp_path):
    rng = np.random.default_rng(7)
    files = []
    for i in range(2):
        n = 20
        sid = np.arange(n, dtype=np.int64)
        sid = np.concatenate([sid, sid[:5]])  # in-file duplicates
        m = len(sid)
        p = tmp_path / f'd{i}.npz'
        np.savez(p, source_id=sid, ra=np.tile(np.linspace(1, 300, n), 2)[:m] * 0 + np.concatenate(
            [np.linspace(1, 300, n), np.linspace(1, 300, n)[:5]]),
                 dec=np.zeros(m), parallax=np.full(m, 2.0, dtype=np.float32),
                 gmag=np.concatenate([np.linspace(5, 15, n), np.linspace(5, 15, n)[:5]]).astype(np.float32),
                 bp_rp=np.ones(m, dtype=np.float32))
        files.append(str(p))  # second file repeats the first entirely (cross-file dups)
    mt = HygMatcher(np.array([200.0]), np.array([80.0]), np.array([5.0]))
    s = select_stars(files, mt, max_stars=1000)
    assert len(s['source_id']) == 20 and len(np.unique(s['source_id'])) == 20


def test_non_finite_positions_rejected(tmp_path):
    pos = np.array([[1, 2, 3], [np.nan, 0, 0]], dtype=np.float32)
    with pytest.raises(ValueError):
        build_octree(pos, np.array([1.0, 2.0], dtype=np.float32))
    p = tmp_path / 'n.npz'
    np.savez(p, source_id=np.arange(3, dtype=np.int64), ra=np.array([10.0, np.nan, 20.0]),
             dec=np.array([0.0, 0.0, np.inf]), parallax=np.array([1.0, 1.0, 1.0], dtype=np.float32),
             gmag=np.array([5, 6, 7], dtype=np.float32), bp_rp=np.ones(3, dtype=np.float32))
    s = select_stars([str(p)], HygMatcher(np.array([200.0]), np.array([80.0]), np.array([5.0])), max_stars=10)
    assert list(s['source_id']) == [0]
