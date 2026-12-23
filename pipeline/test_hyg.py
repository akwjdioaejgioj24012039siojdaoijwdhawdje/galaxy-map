import json
import numpy as np
import pytest
from pipeline.hyg import display_name, build, load_hyg

HEADER = ('id,hip,hd,hr,gl,bf,proper,ra,dec,dist,mag,absmag,spect,ci,bayer,flam,con,pmra,pmdec,rv,comp_primary')
COLS = HEADER.split(',')


def row(**kw):
    d = {c: '' for c in COLS}
    d.update(kw)
    return d


def csv_line(r):
    return ','.join(str(r[c]) for c in COLS)


def test_sirius_name_and_alt():
    r = row(id=32263, hip=32349, hd=48915, gl='Gl 244', proper='Sirius', bayer='Alp', flam=9, con='CMa')
    assert display_name(r) == 'Sirius'


def test_bayer_expanded():
    assert display_name(row(id=5, bayer='Alp', con='Cen')) == 'Alpha Cen'


def test_flamsteed_gliese_hd_hip_hyg():
    assert display_name(row(id=5, flam='61', con='Cyg')) == '61 Cyg'
    assert display_name(row(id=5, gl='Gl 551', hd='1234')) == 'Gliese 551'
    assert display_name(row(id=5, hd='1234')) == 'HD 1234'
    assert display_name(row(id=5, hip='77')) == 'HIP 77'
    assert display_name(row(id=5)) == 'HYG 5'


def test_build(tmp_path):
    rows = [
        row(id=0, proper='Sol', ra=0, dec=0, dist=0, mag=-26.7, absmag=4.85, spect='G2V', ci=0.656),
        row(id=1, hd=1234, ra=6.75, dec=-16.7, dist=2.64, mag=-1.4, absmag=1.4, spect='A1V', ci=0, rv=30, comp_primary=4),
        row(id=2, ra=1, dec=1, dist=10, mag=9, absmag=''),       # nameless, unknown ci/absmag
        row(id=3, ra=1, dec=1, dist=100000, mag=9),               # unknown distance: dropped
        row(id=4, proper='Sirius', bayer='Alp', con='CMa', ra=6.75, dec=-16.7, dist=2.64, mag=-1.4, absmag=1.4, ci=0, pmra=-546, pmdec=-1223, rv=-9.4),
    ]
    src = tmp_path / 'h.csv'
    src.write_text(HEADER + '\n' + '\n'.join(csv_line(r) for r in rows) + '\n')
    out = tmp_path / 'out'
    n = build(str(src), str(out))
    assert n == 4
    raw = (out / 'hyg_stars.bin').read_bytes()
    assert len(raw) == 16 * 4
    xyz = np.frombuffer(raw, dtype='<f4').reshape(4, 4)[:, :3]
    assert np.allclose(xyz[0], 0)
    q = np.frombuffer(raw, dtype=np.uint8).reshape(4, 16)
    assert q[2, 12] == 255 and q[2, 13] == 255   # missing ci / absmag
    assert q[0, 12] != 255
    flags = np.frombuffer(raw, dtype='<u2').reshape(4, 8)[:, 7]
    assert list(flags & 1) == [1, 0, 0, 1]
    vel = np.fromfile(out / 'hyg_motion.bin', '<i2').reshape(4, 3)
    assert (vel[0] == 0).all() and (vel[1] == vel[3]).all() and vel[3].any()  # the Sun, and a pair
    meta = json.loads((out / 'hyg_meta.json').read_text())
    assert meta['count'] == 4
    names = {m[0]: m for m in meta['names']}
    assert 2 not in names
    assert names[1][1] == 'HD 1234'
    assert names[3][1] == 'Sirius' and 'Alpha CMa' in names[3][2]
    h = load_hyg(str(src))
    assert list(h['index']) == [0, 1, 2, 3]
    assert h['dist'][1] == pytest.approx(2.64)
    assert set(['ra_deg', 'dec_deg', 'mag', 'dist', 'index']) <= set(h)
    assert h['ra_deg'][1] == pytest.approx(6.75 * 15)
