import io
import json
import os
import xml.etree.ElementTree as ET

import pytest

from pipeline import exoplanets as ex

OEC_PATH = ex.OEC
needs_catalogue = pytest.mark.skipif(
    not os.path.exists(OEC_PATH), reason='needs the raw Open Exoplanet Catalogue file, see README')


def _sys(xml):
    return ex.parse_system(ET.fromstring(xml))


def test_ra_dec_parsing():
    assert ex.parse_ra('12 20 43.0255') == pytest.approx(185.179, abs=1e-3)
    assert ex.parse_dec('+17 47 34.3392') == pytest.approx(17.7929, abs=1e-3)
    assert ex.parse_dec('-05 30 00') == pytest.approx(-5.5)


@needs_catalogue
def test_11_com_b_real_data():
    systems = ex.parse_oec(OEC_PATH)
    s = next(x for x in systems if x['name'] == '11 Com')
    p = s['planets'][0]
    assert p['name'] == '11 Com b'
    assert p['massE'] == pytest.approx(6166, abs=3)
    assert 'radiusE' in p['est']
    assert p['radiusE'] is not None and p['teqK'] is not None


@needs_catalogue
def test_solar_system_first_in_build(tmp_path):
    hyg = tmp_path / 'hyg'
    hyg.mkdir()
    import shutil
    shutil.copy('public/data/hyg_stars.bin', hyg / 'hyg_stars.bin')
    stats = ex.build(out_dir=str(hyg))
    data = json.load(open(hyg / 'systems.json'))
    assert stats['systems'] == len(data)
    sol = data[0]
    assert sol['name'] == 'Solar System' and sol['hyg'] == 0 and sol['pos'] == [0, 0, 0]
    earth = next(p for p in sol['planets'] if p['name'] == 'Earth')
    assert earth['radiusE'] == 1
    assert len(sol['planets']) == 9
    # flag bit1 set for the Sun and every linked host
    buf = (hyg / 'hyg_stars.bin').read_bytes()
    flagged = {i for i in range(len(buf) // 16) if int.from_bytes(buf[i * 16 + 14:i * 16 + 16], 'little') & 2}
    assert 0 in flagged
    assert flagged == {0} | {s['hyg'] for s in data if s['hyg'] is not None}


def test_planet_without_mass_or_radius():
    s = _sys('''<system><name>X</name><rightascension>01 00 00</rightascension>
      <declination>+10 00 00</declination><distance>10</distance>
      <star><name>X</name><planet><name>X b</name><list>Confirmed planets</list></planet></star></system>''')
    p = s['planets'][0]
    assert p['massE'] is None and p['radiusE'] is None
    assert 'massE' not in p['est'] and 'radiusE' not in p['est']
    assert s['star']['spect'] is None and s['star']['mass'] is None


def test_estimates_a_and_teq_and_mass_from_radius():
    s = _sys('''<system><name>Y</name><rightascension>01 00 00</rightascension>
      <declination>+10 00 00</declination><distance>10</distance>
      <star><name>Y</name><mass>1</mass><radius>1</radius><temperature>5772</temperature>
      <planet><name>Y b</name><list>Confirmed planets</list><radius>0.0892</radius><period>365.25</period></planet></star></system>''')
    p = s['planets'][0]
    assert p['aAU'] == pytest.approx(1.0, abs=1e-3)
    assert {'massE', 'aAU', 'teqK'} <= set(p['est'])
    assert p['massE'] == pytest.approx(1.0, rel=0.02)  # 0.0892 RJ ~ 1 Earth radius
    assert p['teqK'] == pytest.approx(5772 * (0.00465 / 2) ** 0.5 * 0.7 ** 0.25, rel=1e-3)


def test_chen_kipping_inverse_roundtrip():
    for m in (0.1, 1.0, 5.0, 50.0, 120.0):  # above 132 M_E radius is ~flat, inverse ill-defined
        assert ex.mass_from_radius(ex.radius_from_mass(m)) == pytest.approx(m, rel=1e-6)


def test_nested_binary_planet_uses_first_star_and_skips_unconfirmed_or_no_distance():
    s = _sys('''<system><name>Z</name><rightascension>01 00 00</rightascension>
      <declination>-10 00 00</declination><distance>10</distance>
      <binary><star><name>Za</name><mass>2</mass><spectraltype>A1V</spectraltype></star>
      <star><name>Zb</name></star>
      <planet><name>Z b</name><list>Confirmed planets</list><period>365.25</period></planet>
      <planet><name>Z c</name><list>Controversial</list></planet></binary></system>''')
    assert [p['name'] for p in s['planets']] == ['Z b']
    assert s['star']['spect'] == 'A1V'
    assert s['planets'][0]['aAU'] == pytest.approx(2 ** (1 / 3), rel=1e-3)
    assert _sys('''<system><name>N</name><rightascension>01 00 00</rightascension><declination>+1 0 0</declination>
      <star><planet><name>N b</name><list>Confirmed planets</list></planet></star></system>''') is None


def test_link_hyg_two_arcsec():
    import numpy as np
    hra, hdec = np.array([0.0, 10.0, 50.0]), np.array([0.0, 20.0, -30.0])
    got = ex.link_hyg(np.array([10.0 + 1.0 / 3600, 50.0 + 5.0 / 3600, 0.0]), np.array([20.0, -30.0, 0.0]), hra, hdec)
    assert got.tolist() == [1, -1, -1]  # third is the Sun position: never matched


# ---- bugfix tests (B2, B3, B8, B9) ----
def test_link_hyg_3d_fallback_and_sun_excluded():
    import numpy as np
    from pipeline.coords import equatorial_to_scene
    hra, hdec, hd = np.array([0.0, 10.0, 50.0]), np.array([0.0, 20.0, -30.0]), np.array([0.0, 1.3, 40.0])
    hpos = equatorial_to_scene(hra, hdec, hd)
    # system 0: 20" off on the sky (misses 2" match) but 0.03 pc from HYG 1 in 3D
    ra = np.array([10.0, 50.0, 0.0])
    dec = np.array([20.0 + 20 / 3600, -30.0 + 20 / 3600, 0.0])
    dist = np.array([1.3, 40.0 + 5.0, 0.0001])  # second: 5 pc off (> 3% of 45 = 1.35) -> no link
    pos = equatorial_to_scene(ra, dec, dist)
    got = ex.link_hyg(ra, dec, hra, hdec, pos=pos, hyg_pos=hpos)
    assert got.tolist() == [1, -1, -1]  # third sits at the Sun: never matched


@needs_catalogue
def test_proxima_and_eps_ind_link_and_pos_snaps(tmp_path):
    import numpy as np
    from pipeline.hyg import load_hyg
    h = load_hyg(ex.HYG_SRC)
    systems = ex.parse_oec(ex.OEC)
    out = tmp_path / 'o'
    out.mkdir()
    import shutil
    shutil.copy('public/data/hyg_stars.bin', out / 'hyg_stars.bin')
    ex.build(out_dir=str(out))
    data = json.load(open(out / 'systems.json'))
    for nm in ('Proxima Centauri', 'Epsilon Indi'):  # listed under 'Alpha Centauri' in the catalogue
        s = next(x for x in data if x['name'] == nm)
        assert s['hyg'] is not None, nm
        assert s['pos'] == [pytest.approx(float(c), rel=1e-3, abs=1e-3) for c in h['pos'][s['hyg']]]


def test_malformed_system_skipped_with_warning(tmp_path):
    import gzip
    good = '''<system><name>G</name><rightascension>01 00 00</rightascension><declination>+10 00 00</declination>
      <distance>10</distance><star><name>G</name><planet><name>G b</name><list>Confirmed planets</list></planet></star></system>'''
    bad = good.replace('<name>G</name><rightascension>01 00 00', '<name>B</name><rightascension>12.5')
    p = tmp_path / 'o.xml.gz'
    with gzip.open(p, 'wb') as f:
        f.write(f'<systems>{bad}{good}</systems>'.encode())
    with pytest.warns(UserWarning):
        out = ex.parse_oec(str(p))
    assert [s['name'] for s in out] == ['G']


def test_negative_ecc_null_and_no_mass_estimate_for_giant_radius():
    s = _sys('''<system><name>E</name><rightascension>01 00 00</rightascension>
      <declination>+10 00 00</declination><distance>10</distance>
      <star><name>E</name><planet><name>E b</name><list>Confirmed planets</list><eccentricity>-0.08</eccentricity>
      <radius>3.0</radius></planet>
      <planet><name>E c</name><list>Confirmed planets</list><radius>1.0</radius></planet></star></system>''')
    b, c = s['planets']
    assert b['ecc'] is None
    assert b['radiusE'] > 14 and b['massE'] is None and 'massE' not in b['est']
    assert c['massE'] is not None and 'massE' in c['est']  # 11.2 Re is below the cutoff


# ---- follow-up: link-rule tightening ----
def _hyg3(*d):
    import numpy as np
    from pipeline.coords import equatorial_to_scene
    n = len(d)
    hra, hdec = np.zeros(n), np.zeros(n)
    hra[1:] = 10.0
    hdec[1:] = 20.0
    return hra, hdec, equatorial_to_scene(hra, hdec, np.array(d, dtype=float))


def test_link_hyg_far_system_not_3d_linked():
    import numpy as np
    from pipeline.coords import equatorial_to_scene
    hra, hdec, hpos = _hyg3(0.0, 495.0)
    ra, dec = np.array([10.0 + 2 / 3600.0 * 20]), np.array([20.0])  # 40" off: no sky match
    pos = equatorial_to_scene(ra, dec, np.array([500.0]))
    got = ex.link_hyg(ra, dec, hra, hdec, pos=pos, hyg_pos=hpos)
    assert got.tolist() == [-1]  # 5 pc from the HYG star, system beyond 150 pc


def test_link_hyg_one_system_per_star_closest_wins():
    import numpy as np
    from pipeline.coords import equatorial_to_scene
    hra, hdec, hpos = _hyg3(0.0, 100.0)
    ra, dec = np.array([10.0, 10.0]), np.array([20.0 + 20 / 3600.0, 20.0 + 20 / 3600.0])
    pos = equatorial_to_scene(ra, dec, np.array([100.5, 100.2]))
    got = ex.link_hyg(ra, dec, hra, hdec, pos=pos, hyg_pos=hpos)
    assert got.tolist() == [-1, 1]
    # sky match beats a closer 3D-fallback claimant
    ra2, dec2 = np.array([10.0, 10.0]), np.array([20.0, 20.0 + 20 / 3600.0])
    pos2 = equatorial_to_scene(ra2, dec2, np.array([100.4, 100.1]))
    assert ex.link_hyg(ra2, dec2, hra, hdec, pos=pos2, hyg_pos=hpos).tolist() == [1, -1]
