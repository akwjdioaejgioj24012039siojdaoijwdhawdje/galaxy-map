# Data and image credits

| What | Source | Terms | Changes made |
|---|---|---|---|
| `public/data/gaia/` (10,000,000 stars) | ESA mission [Gaia](https://www.cosmos.esa.int/gaia), Data Release 4 | See the acknowledgement below | Brightest stars with parallax/error of at least 5; positions computed, values packed |
| `public/data/hyg_*` (109,401 stars) | [HYG Database v4.1](https://github.com/astronexus/HYG-Database) by David Nash | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); these files stay under it | Stars with a known distance; positions rotated, values packed |
| `public/data/systems.json` | [Open Exoplanet Catalogue](https://github.com/OpenExoplanetCatalogue/open_exoplanet_catalogue) | MIT, notice below | Converted to JSON; missing values estimated and marked |
| `public/data/galaxies.json` (10,238 galaxies) | [OpenNGC](https://github.com/mattiaverga/OpenNGC) by Mattia Verga | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); this file stays under it | Galaxies only; distances added from published values, cluster membership or redshift; tilts and brightness worked out |
| `public/data/cosmos.bin` (600,000 galaxies and quasars) | [DESI Data Release 1](https://data.desi.lbl.gov/doc/releases/dr1/) and [SDSS Data Release 18](https://www.sdss.org/dr18/), read from [LSDB](https://data.lsdb.io/) | DESI: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); SDSS: free to use with credit | A random sample; distances from redshifts; values packed |
| `public/data/shapes/` (about 50 galaxies) | [Pan-STARRS1](https://outerspace.stsci.edu/display/PANSTARRS/) images from [MAST](https://archive.stsci.edu/) and [AllWISE](https://irsa.ipac.caltech.edu/Missions/wise.html) images from IRSA | Free to use with credit | Stars in front removed with Gaia; each disc turned to be seen from above; the two surveys combined and new colours chosen |
| `src/assets/solar/`: Mercury to Neptune, Earth's clouds and water, Saturn's rings, the Moon | [Solar System Scope](https://www.solarsystemscope.com/textures), based on NASA data | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Recompressed; Mars less saturated; clouds, water and the lights of cities packed in one file; rings unrolled |
| `src/assets/solar/`: Pluto, Charon, Phobos, Io, Europa, Ganymede, Callisto, Enceladus, Tethys, Dione, Rhea, Titan, Iapetus, Triton | [USGS Astrogeology Science Center](https://astrogeology.usgs.gov/) global mosaics, from NASA and ESA spacecraft images. File names are in `pipeline/solar_maps.py` | Public domain, authors to be cited, as stated on the [Triton](https://astrogeology.usgs.gov/search/map/triton_voyager_2_global_color_mosaic_600m) and [Dione](https://astrogeology.usgs.gov/search/map/dione_cassini_voyager_global_mosaic_154m) pages. Triton: NASA, JPL, Dr. Paul Schenk | Reduced; unmapped areas filled from their surroundings; black-and-white mosaics tinted; brightness evened out |
| `src/assets/solar/`: Ceres, Vesta | [USGS Astrogeology Science Center](https://astrogeology.usgs.gov/) mosaics from NASA's Dawn spacecraft (NASA, JPL-Caltech, UCLA, MPS, DLR, IDA) | Public domain, as for the maps above | Reduced; tinted; Vesta's dark north filled in |
| `src/data/objects.ts` (black holes, neutron stars, nebulae, clusters) | Values as published for each object; positions of nebulae and clusters checked against [OpenNGC](https://github.com/mattiaverga/OpenNGC) | Facts | Written by hand |
| `src/data/smallBodies.ts` (asteroids, comets, visitors) | Orbits from the JPL Small-Body Database, partly through [Stellarium](https://github.com/Stellarium/stellarium)'s copy | Facts | Written by hand |
| `public/data/planes.json` (101,586 flights, 2,823 airports, 1,080 airlines) | [Virtual Radar Server standing data](https://github.com/vradarserver/standing-data), public domain (CC0) |
| `public/data/satellites.json` (19,712 satellites and pieces of junk) | [CelesTrak](https://celestrak.org/) by Dr. T.S. Kelso: orbits and catalogue, read from public copies on GitHub | Free to use with credit | Working satellites and the best-known junk only; all orbits carried forward to 26 December 2026; sorted into groups |
| `public/data/places/*.bin` (14 places on Earth: buildings, streets, water, trees) | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, through the [Overture Maps Foundation](https://overturemaps.org/), which adds building outlines and heights from other open sources, such as Microsoft and Google Open Buildings | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); these files stay under it | Cut to about 3 km around each place, simplified and packed; missing heights guessed from the neighbours |
| `public/data/places/*.bin` (ground heights) | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen, from SRTM, USGS 3DEP, EU-DEM and [others](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) | Free to use with credit | Resampled, smoothed and packed |
| `public/data/places/*.jpg` (ground colour) | Contains modified [Copernicus Sentinel](https://sentinels.copernicus.eu/) data 2025 and 2026 | Free to use with credit | Cut out, gaps filled from other days, recompressed |
| Loaded while you fly over the Earth, not in this repository: streets, buildings, water, land use | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, through the [Overture Maps Foundation](https://overturemaps.org/) map tiles | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | Drawn in our own colours; missing heights guessed |
| Loaded while you fly over the Earth, not in this repository: heights | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen, see above | Free to use with credit | Measuring errors between towers and along northern coasts taken out |
| `public/data/ages/land-*.webp`: heights of the Earth, 0 to 540 million years ago | [PALEOMAP PaleoDEMs](https://doi.org/10.5281/zenodo.5460860), Scotese and Wright, 2018, smoothed and packed by [histeclipse](https://github.com/serroba/histeclipse) | CC BY 4.0 | Reduced to half a degree; fine coasts and mountains added while drawing |
| `public/data/ages/moves.webp`, `src/data/ages.json`: how the ground moved | PALEOMAP plate model, C. R. Scotese, 2016 | CC BY 4.0 | Worked out from its rotations (`pipeline/ages.py`) |
| `public/data/ages/ice.webp`: ice and coasts of the last 80,000 years | [PaleoMIST 1.0](https://doi.org/10.1594/PANGAEA.905800), Gowan and others, 2021, on today's heights from [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) | CC BY 4.0; Terrain Tiles as below | 15 of its 33 moments, finer than the original through today's heights |
| `public/data/rocket/cape-*.webp`: the coast round launch pad 39A | Contains modified [Copernicus Sentinel](https://sentinels.copernicus.eu/) data 2025 and 2026 | Free to use with credit | Several passes joined (`pipeline/cape.py`), open sea evened out, gaps filled |
| `public/data/ocean/*`: the sea floor of the Mariana Trench and round the Titanic | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on Amazon S3, there from ETOPO1 and GMTED2010 | Free to use with credit: ETOPO1, NOAA National Centers for Environmental Information | Cut out, rounded to 4 m (`pipeline/seafloor.py`) |
| `src/core/ascent.ts`: Apollo 11's way to orbit, and the words on the radio | NASA: [Apollo by the Numbers](https://www.nasa.gov/wp-content/uploads/static/history/SP-4029/Apollo_11d_Ascent_Phase.htm) (SP-4029) and the [air-to-ground transcript](https://www.nasa.gov/history/alsj/a11/a11transcript_tec.html) | Public domain | Smooth curves drawn through the measured points |
| Loaded while you fly over Mars, not in this repository: heights; also the Mars half of `public/data/globes.bin` | [MESA](https://planetarydems.org/), by Mitchell and others, 2026 | CC BY 4.0 | Resampled; small craters and bumps added while drawing |
| Loaded while you fly over Mars, not in this repository: photo mosaic | Mars Reconnaissance Orbiter, Context Camera (CTX): NASA, JPL, Malin Space Science Systems; mosaic served by planetarydems.org | Free to use with credit | Only light and dark are used, evened out between photos |
| Loaded while you fly over the Moon, not in this repository: heights; also the Moon half of `public/data/globes.bin` and the index `src/live/moon-tiles.bin` | Lunar Reconnaissance Orbiter, laser altimeter (LOLA) and US Geological Survey Astrogeology: NASA, GSFC, USGS | Public domain | Resampled; small craters and bumps added while drawing |
| Loaded while you fly over the Moon, not in this repository: photo mosaic | Lunar Reconnaissance Orbiter, Wide Angle Camera: NASA, GSFC, Arizona State University; served by USGS Astrogeology | Public domain | Only light and dark are used |
| Loaded while you fly over the Earth with “Real time and weather” on, not in this repository: the weather | [Open-Meteo](https://open-meteo.com/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), free for non-commercial use | Drawn as clouds, rain, snow, fog and wind |
| `src/assets/earth/height.webp` (heights and coasts of the whole Earth) | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen, see above; land outlines from [Natural Earth](https://www.naturalearthdata.com/) | Free to use with credit; Natural Earth is public domain | Joined, made smaller |
| `src/assets/earth/ground.webp` (ground colour of the whole Earth) | [NASA Blue Marble](https://visibleearth.nasa.gov/collection/1484/blue-marble), NASA Earth Observatory | Public domain | Made smaller, land colours spread over the sea |
| `src/assets/solar/fine/`, `src/assets/solar/earth.jpg` (sharper maps of the Earth, the Moon and Mars) | Earth: NASA Blue Marble, January; clouds, water and night lights from Solar System Scope (CC BY 4.0). Moon: Lunar Reconnaissance Orbiter, Wide Angle Camera (NASA, GSFC, Arizona State University). Mars: Viking (NASA, JPL, USGS) | Public domain, except where noted | Put together and made smaller by `pipeline/fine_maps.py` |
| `public/data/towns.bin` (5,002 towns) | [Natural Earth](https://www.naturalearthdata.com/) populated places | Public domain | Towns above 30,000 people and capitals |
| `src/data/spacecraft.ts` (spacecraft and landing sites) | Positions of the ones leaving the Solar System from [Heavens-Above](https://www.heavens-above.com/), 26 December 2026; landing sites as published | Facts | Written by hand; models made in code. The Death Star is a fan-made tribute, modelled from scratch; Star Wars and its names belong to Lucasfilm, which has nothing to do with this map |
| `src/core/milkomeda.ts` (Milky Way and Andromeda) | Chance of a crash: [Sawala et al. 2025](https://arxiv.org/abs/2408.00064) | Facts | A simplified model written for this map; one possible outcome |
| `src/core/radioBubble.ts` (stars reached by radio) | Gaia's count of stars within 100 parsecs | Facts | Written by hand |
| `src/core/collision.ts` (masses of colliding black holes and neutron stars) | Published by the [LIGO, Virgo and KAGRA](https://gwosc.org/) collaborations | Facts | Written by hand; the waves are a simplified formula |
| Interface typeface | [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/), Braille Institute | SIL Open Font License 1.1 | None |
| `src/live/city.wasm` contains | The Rust crates earcut (after Mapbox's earcut) and num-traits | ISC or MIT, MIT | Compiled |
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

## Galaxy surveys

This research used data obtained with the Dark Energy Spectroscopic Instrument (DESI). DESI construction and operations is managed by the Lawrence Berkeley National Laboratory. This material is based upon work supported by the U.S. Department of Energy, Office of Science, Office of High-Energy Physics, under Contract No. DE–AC02–05CH11231, and by the National Energy Research Scientific Computing Center, a DOE Office of Science User Facility under the same contract. Additional support for DESI was provided by the U.S. National Science Foundation (NSF), Division of Astronomical Sciences under Contract No. AST-0950945 to the NSF’s National Optical-Infrared Astronomy Research Laboratory; the Science and Technology Facilities Council of the United Kingdom; the Gordon and Betty Moore Foundation; the Heising-Simons Foundation; the French Alternative Energies and Atomic Energy Commission (CEA); the National Council of Humanities, Science and Technology of Mexico (CONAHCYT); the Ministry of Science and Innovation of Spain (MICINN), and by the DESI Member Institutions: www.desi.lbl.gov/collaborating-institutions. The DESI collaboration is honored to be permitted to conduct scientific research on I’oligam Du’ag (Kitt Peak), a mountain with particular significance to the Tohono O’odham Nation. Any opinions, findings, and conclusions or recommendations expressed in this material are those of the author(s) and do not necessarily reflect the views of the U.S. National Science Foundation, the U.S. Department of Energy, or any of the listed funding agencies.

Funding for the Sloan Digital Sky Survey V has been provided by the Alfred P. Sloan Foundation, the Heising-Simons Foundation, the National Science Foundation, and the Participating Institutions. SDSS acknowledges support and resources from the Center for High-Performance Computing at the University of Utah. The SDSS web site is <https://www.sdss.org>.

The Pan-STARRS1 Surveys (PS1) and the PS1 public science archive have been made possible through contributions by the Institute for Astronomy, the University of Hawaii, the Pan-STARRS Project Office, the Max-Planck Society and its participating institutes, the Max Planck Institute for Astronomy, Heidelberg and the Max Planck Institute for Extraterrestrial Physics, Garching, The Johns Hopkins University, Durham University, the University of Edinburgh, the Queen's University Belfast, the Harvard-Smithsonian Center for Astrophysics, the Las Cumbres Observatory Global Telescope Network Incorporated, the National Central University of Taiwan, the Space Telescope Science Institute, the National Aeronautics and Space Administration under Grant No. NNX08AR22G issued through the Planetary Science Division of the NASA Science Mission Directorate, the National Science Foundation Grant No. AST-1238877, the University of Maryland, Eotvos Lorand University (ELTE), the Los Alamos National Laboratory, and the Gordon and Betty Moore Foundation.

This publication makes use of data products from the Wide-field Infrared Survey Explorer, which is a joint project of the University of California, Los Angeles, and the Jet Propulsion Laboratory/California Institute of Technology, funded by the National Aeronautics and Space Administration.

### earcut

ISC License

Copyright (c) 2016, Mapbox

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
