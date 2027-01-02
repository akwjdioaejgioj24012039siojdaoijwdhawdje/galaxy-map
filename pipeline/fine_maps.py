"""Finer maps (4096 x 2048) of the Earth, the Moon and Mars for the website -> src/assets/solar/fine/*.jpg, and the land of earth.jpg.

Earth's land: NASA Blue Marble Next Generation, January (public domain; copy in vasturiano/three-globe, example/img/earth-blue-marble.jpg).
Clouds, water and lights of cities: Solar System Scope (CC BY 4.0; copies in mrdoob/three.js, examples/textures/planets).
Moon: LROC WAC mosaic, NASA/GSFC/Arizona State University. Mars: Viking colour mosaic, NASA/JPL/USGS. Both read from the USGS archives on Amazon S3.
Usage: python3 pipeline/fine_maps.py DIR, with earth-blue-marble.jpg, earth_bump_roughness_clouds_4096.jpg and earth_night_4096.jpg in DIR.
Needs rasterio."""
import os
import sys

import numpy as np
import rasterio
from PIL import Image
from scipy.ndimage import gaussian_filter

SRC = sys.argv[1]
SOLAR = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'solar')
OUT = os.path.join(SOLAR, 'fine')
MOON = 'https://astrogeo-ard.s3.us-west-2.amazonaws.com/moon/basemaps/lroc_wac_mosaic/lroc_wac_mosaic_global_303ppd_v3/lroc_wac_mosaic_global_303ppd_v3.tif'
MARS = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mars_Viking_ClrMosaic_global_925m.tif'
W, H = 4096, 2048


def read(path: str) -> np.ndarray:
    return np.asarray(Image.open(path), dtype=float)


def far(url: str) -> np.ndarray:
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CURL_CA_BUNDLE='/etc/ssl/certs/ca-certificates.crt'):
        d = rasterio.open('/vsicurl/' + url)
        return d.read(out_shape=(d.count, H, W), resampling=rasterio.enums.Resampling.average).astype(float)


def save(a: np.ndarray, path: str, quality: int, **how) -> None:
    Image.fromarray(np.clip(a, 0, 255).astype('uint8')).save(path, quality=quality, optimize=True, progressive=True, **how)
    print(path, os.path.getsize(path))


def earth() -> None:
    marble, packed = read(f'{SRC}/earth-blue-marble.jpg'), read(f'{SRC}/earth_bump_roughness_clouds_4096.jpg')
    night = np.asarray(Image.open(f'{SRC}/earth_night_4096.jpg').convert('L'), dtype=float)
    water = 255 - packed[..., 1]
    had = read(f'{SOLAR}/earth_clouds_water.jpg')[..., 2].mean()
    towns = np.clip(night - 12, 0, None)
    save(np.stack([packed[..., 2], water, np.clip(towns * had / towns.mean(), 0, 255)], -1), f'{OUT}/earth_clouds_water.jpg', 80, subsampling=0)
    # the sea keeps one colour, the planet gives it its own; the colour of the land runs on under the coast, or it would get a halo
    sea = np.array([30, 59, 117.0])
    dry = (water < 40).astype(float)
    near = gaussian_filter(dry, 6)
    spread = np.stack([gaussian_filter(marble[..., i] * dry, 6) / np.maximum(near, 1e-4) for i in range(3)], -1)
    k = np.clip(gaussian_filter(dry, 1), 0, 1)[..., None]
    land = marble * k + np.where(near[..., None] > 1e-3, spread, sea) * (1 - k)
    wet = gaussian_filter(water / 255, 1)[..., None]
    whole = land * (1 - wet) + sea * wet
    save(whole, f'{OUT}/earth.jpg', 82)
    Image.fromarray(np.clip(whole, 0, 255).astype('uint8')).resize((1638, 819), Image.LANCZOS).save(f'{SOLAR}/earth.jpg', quality=82, optimize=True)
    Image.fromarray(np.clip(whole, 0, 255).astype('uint8')).resize((256, 128), Image.LANCZOS).save(f'{SOLAR}/small/earth.jpg', quality=70, optimize=True)


def moon() -> None:
    a = 255 * (np.roll(far(MOON)[0], W // 2, axis=1) / 255) ** 0.62 * 1.05  # the mosaic starts at the far side
    save(np.where(a > 200, 200 + 55 * np.tanh((a - 200) / 55), a), f'{OUT}/moon.jpg', 84)


def mars() -> None:
    seen = far(MARS).mean(axis=0)
    fine = seen / gaussian_filter(seen, 7, mode=('nearest', 'wrap'))
    colour = np.asarray(Image.open(f'{SOLAR}/mars.jpg').resize((W, H), Image.BICUBIC), dtype=float)
    save(colour * np.clip(fine, 0.55, 1.5)[..., None], f'{OUT}/mars.jpg', 82)


os.makedirs(OUT, exist_ok=True)
earth(), moon(), mars()
