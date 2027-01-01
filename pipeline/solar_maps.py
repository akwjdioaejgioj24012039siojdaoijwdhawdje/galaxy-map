"""Solar System surface maps for the planet and moon views -> src/assets/solar/*.jpg and saturn_ring.png.

Pluto and all moons but ours: USGS Astrogeology Science Center global mosaics (public domain), files named in USGS,
from https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/ (Enceladus: asc-astropedia bucket), each first
reduced to USGS_DIR/<name>.png at 2048x1024. Changes made here: unmapped areas filled from their surroundings,
brightness evened out, black-and-white mosaics tinted, Triton's colour toned down.

Planets and the Moon: Solar System Scope textures (CC BY 4.0, https://www.solarsystemscope.com/textures), taken from the copy in
qt/qt3d 5.15, examples/qt3d/planets-qml/images/solarsystemscope. Usage: python3 pipeline/solar_maps.py SRC_DIR USGS_DIR
Changes made here: recompressed, Mars desaturated, Earth's clouds (red) and water mask (green) packed in one file,
Saturn's rings unrolled to one radial line."""
import os
import sys

import numpy as np
from PIL import Image, ImageEnhance
from scipy.ndimage import binary_erosion, gaussian_filter

OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'solar')
MAPS = {'mercury': 'mercurymap', 'venus': 'venusmap', 'earth': 'earthmap2k', 'mars': 'marsmap2k', 'jupiter': 'jupitermap',
        'saturn': 'saturnmap', 'uranus': 'uranusmap', 'neptune': 'neptunemap', 'moon': 'moonmap2k'}

# name -> (USGS mosaic, tint of a black-and-white mosaic or None, target mean brightness 0..255)
USGS = {
    'phobos': ('Phobos_Viking_Mosaic_40ppd_DLRcontrol.tif', (1.05, 0.98, 0.92), 105),
    'io': ('Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif', None, 160),
    'europa': ('Europa_Voyager_GalileoSSI_global_mosaic_500m.tif', (1.05, 1.0, 0.91), 175),
    'ganymede': ('Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m.tif', None, 130),
    'callisto': ('Callisto_Voyager_GalileoSSI_global_mosaic_1km.tif', (1.08, 0.99, 0.88), 95),
    'enceladus': ('Enceladus_Cassini_mosaic_global_100m_schenk2024.jpg', (0.99, 1.0, 1.02), 205),
    'tethys': ('Tethys_Cassini_mosaic_global_293m.tif', (1.01, 1.0, 0.98), 180),
    'dione': ('Dione_Cassini_Voyager_mosaic_global_154m.tif', (1.01, 1.0, 0.98), 165),
    'rhea': ('Rhea_Cassini_Voyager_mosaic_global_417m.tif', (1.02, 1.0, 0.97), 160),
    'iapetus': ('Iapetus_Cassini_Voyager_mosaic_global_783m.tif', (1.06, 1.0, 0.9), 120),
    'titan': ('Titan_ISS_P19658_Mosaic_Global_4km.tif', (1.25, 0.96, 0.56), 135),
    'triton': ('Triton_Voyager2_ClrMosaic_GlobalFill_600m.tif', None, 175),
    'pluto': ('Pluto_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif', (1.1, 0.99, 0.86), 150),
    'charon': ('Charon_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif', (1.02, 1.0, 0.97), 130),
    'ceres': ('Ceres_Dawn_FC_DLR_global_20ppd_Oct2015.tif', (1.04, 1.0, 0.95), 105),
    'vesta': ('Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd.tif', (1.05, 1.0, 0.93), 140),
}


def fill_gaps(a: np.ndarray) -> np.ndarray:
    """Replaces black (unmapped) areas with a blur of what surrounds them, wrapping in longitude."""
    seen = binary_erosion(a.max(axis=2) > 3, iterations=4, border_value=1).astype(float)
    if seen.all():
        return a
    # the fill is smooth, so it is worked out at 1/8 size
    h, w = seen.shape
    k = 8
    small = seen.reshape(h // k, k, w // k, k).mean(axis=(1, 3))
    colour = (a * seen[..., None]).reshape(h // k, k, w // k, k, 3).mean(axis=(1, 3))
    total = np.zeros(small.shape)
    fill = np.zeros(colour.shape)
    mode = ('nearest', 'wrap')
    for sigma, weight in ((1.5, 1.0), (8, 1e-3), (40, 1e-6)):  # the nearest surroundings win where there are any
        total += weight * gaussian_filter(small, sigma, mode=mode)
        for c in range(3):
            fill[..., c] += weight * gaussian_filter(colour[..., c], sigma, mode=mode)
    fill /= np.maximum(total, 1e-12)[..., None]
    fill = np.stack([np.asarray(Image.fromarray(fill[..., c].astype('float32')).resize((w, h), Image.BICUBIC)) for c in range(3)], axis=-1)
    soft = np.clip(gaussian_filter(seen, 6, mode=mode) * 2 - 1, 0, 1)[..., None] * seen[..., None]
    return a * soft + fill * (1 - soft)


def usgs_map(im: Image.Image, tint, mean: float, colour: float = 1.0) -> Image.Image:
    im = ImageEnhance.Color(im.convert('RGB')).enhance(colour)
    a = fill_gaps(np.asarray(im, dtype=float))
    area = np.cos(np.linspace(-np.pi / 2, np.pi / 2, a.shape[0]))[:, None]
    a *= mean / ((a.mean(axis=2) * area).sum() / (area.sum() * a.shape[1]))
    a = np.where(a > 200, 200 + 55 * np.tanh((a - 200) / 55), a)  # roll highlights off instead of clipping
    if tint:
        a = a * np.array(tint)
    return Image.fromarray(np.clip(a, 0, 255).astype('uint8'))


def drop_dark(im: Image.Image) -> Image.Image:
    """Blacks out the parts photographed in near darkness (Vesta's far north), so that fill_gaps treats them as unmapped."""
    a = np.asarray(im.convert('RGB')).copy()
    a[gaussian_filter(a[..., 0].astype(float), 25, mode=('nearest', 'wrap')) < 38] = 0
    return Image.fromarray(a)


def ring_profile(im: Image.Image) -> np.ndarray:
    """RGBA along the radius of the left ring disc (mean over angles), from the first to the last visible pixel."""
    a = np.asarray(im.convert('RGBA'), dtype=float)
    side = a.shape[0]
    c = (side - 1) / 2
    r = np.linspace(0, side / 2 - 1, 512)
    th = np.linspace(0, 2 * np.pi, 720, endpoint=False)[:, None]
    line = a[np.rint(c + r * np.sin(th)).astype(int), np.rint(c + r * np.cos(th)).astype(int)].mean(axis=0)
    seen = np.flatnonzero(line[:, 3] > 8)
    return line[seen[0]:seen[-1] + 1]


def small_maps(out: str = OUT) -> None:
    """Tiny copies that are part of the page itself: shown until the sharp maps have arrived."""
    os.makedirs(os.path.join(out, 'small'), exist_ok=True)
    for f in sorted(os.listdir(out)):
        if f.endswith('.jpg'):
            im = Image.open(os.path.join(out, f)).convert('RGB').resize((192, 96), Image.LANCZOS)
            im.save(os.path.join(out, 'small', f), quality=72 if f.startswith('earth') else 60, optimize=True)


def build(src: str, usgs: str, out: str = OUT) -> None:
    os.makedirs(out, exist_ok=True)
    for name, f in MAPS.items():
        im = Image.open(os.path.join(src, f + '.jpg')).convert('RGB')
        if name == 'mars':
            im = ImageEnhance.Color(im).enhance(0.68)
        im.save(os.path.join(out, name + '.jpg'), quality=88)
    clouds = Image.open(os.path.join(src, 'earthcloudmapspec.jpg')).convert('L')
    water = Image.open(os.path.join(src, 'earthspec2k.jpg')).convert('L')
    # blue: the lights of cities, from the night map (earth_nightmap of the same source, 4096 wide)
    night = np.asarray(Image.open(os.path.join(src, 'earth_night_4096.jpg')).convert('RGB')).astype(float)
    light = np.clip(np.clip(night[..., 0] - 0.55 * night[..., 2] - 14, 0, None) / 225 + np.clip(night[..., 0] - 60, 0, None) / 400, 0, 1)
    light = np.clip(light.reshape(1024, 2, 2048, 2).mean((1, 3)) * 1.35, 0, 1) ** 0.6
    light[light < 0.13] = 0
    size = (2048, 1024)
    lights = Image.fromarray((light * 255).astype('uint8'))
    Image.merge('RGB', (clouds.resize(size), water.resize(size), lights)).save(os.path.join(out, 'earth_clouds_water.jpg'), quality=82, subsampling=0)
    for name, (_, tint, mean) in USGS.items():
        im = Image.open(os.path.join(usgs, name + '.png'))
        if name == 'vesta':
            im = drop_dark(im)
        usgs_map(im, tint, mean, 0.35 if name == 'triton' else 1.0).save(os.path.join(out, name + '.jpg'), quality=86)
    ring = ring_profile(Image.open(os.path.join(src, 'saturnringcolortrans.png')))
    Image.fromarray(np.rint(ring).astype('uint8')[None], 'RGBA').save(os.path.join(out, 'saturn_ring.png'))
    small_maps(out)
    print('ring samples', len(ring))


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2])
