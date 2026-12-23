# Data and image credits

| What | Source | Terms | Changes made |
|---|---|---|---|
| `public/data/octree/` (2,000,000 stars) | ESA mission [Gaia](https://www.cosmos.esa.int/gaia), Data Release 3 | See the acknowledgement below | Brightest stars with parallax/error of at least 5; positions computed, values packed |
| `public/data/hyg_*` (109,401 stars) | [HYG Database v4.1](https://github.com/astronexus/HYG-Database) by David Nash | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); these files stay under it | Stars with a known distance; positions rotated, values packed |
| `public/data/systems.json` | [Open Exoplanet Catalogue](https://github.com/OpenExoplanetCatalogue/open_exoplanet_catalogue) | MIT, notice below | Converted to JSON; missing values estimated and marked |
| `src/assets/solar/`: Mercury to Neptune, Earth's clouds and water, Saturn's rings, the Moon | [Solar System Scope](https://www.solarsystemscope.com/textures), based on NASA data | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Recompressed; Mars less saturated; clouds and water packed in one file; rings unrolled |
| `src/assets/solar/`: Pluto, Charon, Phobos, Io, Europa, Ganymede, Callisto, Enceladus, Tethys, Dione, Rhea, Titan, Iapetus, Triton | [USGS Astrogeology Science Center](https://astrogeology.usgs.gov/) global mosaics, from NASA and ESA spacecraft images. File names are in `pipeline/solar_maps.py` | Public domain, authors to be cited, as stated on the [Triton](https://astrogeology.usgs.gov/search/map/triton_voyager_2_global_color_mosaic_600m) and [Dione](https://astrogeology.usgs.gov/search/map/dione_cassini_voyager_global_mosaic_154m) pages. Triton: NASA, JPL, Dr. Paul Schenk | Reduced; unmapped areas filled from their surroundings; black-and-white mosaics tinted; brightness evened out |
| `src/assets/solar/`: Ceres, Vesta | [USGS Astrogeology Science Center](https://astrogeology.usgs.gov/) mosaics from NASA's Dawn spacecraft (NASA, JPL-Caltech, UCLA, MPS, DLR, IDA) | Public domain, as for the maps above | Reduced; tinted; Vesta's dark north filled in |
| `src/data/objects.ts` (black holes, neutron stars, nebulae, clusters) | Values as published for each object; positions of nebulae and clusters checked against [OpenNGC](https://github.com/mattiaverga/OpenNGC) | Facts | Written by hand |
| `src/data/smallBodies.ts` (asteroids, comets, visitors) | Orbits from the JPL Small-Body Database, partly through [Stellarium](https://github.com/Stellarium/stellarium)'s copy | Facts | Written by hand |
| Interface typeface | [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/), Braille Institute | SIL Open Font License 1.1 | None |
| Noise function in the shaders | Ashima Arts and Stefan Gustavson | MIT | None |

This work has made use of data from the European Space Agency (ESA) mission Gaia
(https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis Consortium (DPAC,
https://www.cosmos.esa.int/web/gaia/dpac/consortium). Funding for the DPAC has been provided by national
institutions, in particular the institutions participating in the Gaia Multilateral Agreement.

## Open Exoplanet Catalogue licence

Copyright (C) 2012 Hanno Rein

Permission is hereby granted, free of charge, to any person obtaining a copy of this database and associated scripts (the "Database"), to deal in the Database without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Database, and to permit persons to whom the Database is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Database.
A reference to the Database shall be included in all scientific publications that make use of the Database.

THE DATABASE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE DATABASE OR THE USE OR OTHER DEALINGS IN THE DATABASE.

## Shader noise licence

Copyright (C) 2011 by Ashima Arts (Simplex noise)
Copyright (C) 2011-2016 by Stefan Gustavson (Classic noise and others)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
