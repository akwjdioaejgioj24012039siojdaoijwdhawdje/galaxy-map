# Galaxy Map

A 3D map of the Milky Way that runs in the browser. Real stars stream in as you fly, real exoplanets orbit their stars, and planet surfaces are generated to fit what is known about each planet.

## What is real and what is generated

| | Source |
|---|---|
| ~109,000 bright and named stars | HYG v4.1 |
| 2,000,000 more stars, streamed by region | ESA Gaia DR3 (parallax/error of at least 5, brightest first) |
| ~5,100 planets in ~3,800 systems | Open Exoplanet Catalogue, plus the Solar System |
| Stars far from the Sun, and their planets | **Generated** from a Milky Way density model, the same every visit |
| The glowing galaxy: arms, bar, dust | **Generated** from the same model |
| Every planet's surface | **Generated** from size, mass, temperature and star |

Generated or estimated values are violet and labelled "(generated)" or "est.". Real stars with no known planets say so; none are invented.

## Run it

```
npm install
npm run dev
npm test && python3 -m pytest pipeline -q
npm run build && node scripts/size_check.mjs
```

## Rebuild the data

Needs numpy, pandas, scipy, pyarrow, fsspec and aiohttp. Paths to the raw catalogues are set at the top of each script. Order matters: `exoplanets` updates flags in the file `hyg` writes.

```
python3 pipeline/fetch_gaia.py      # 1 to 2 hours, resumable
python3 -m pipeline.hyg
python3 -m pipeline.gaia_octree     # MAX_STARS sets how many Gaia stars ship
python3 -m pipeline.exoplanets
```

The build turns each `.bin` data file into base64 `.bin.json` (`scripts/bin_json.mjs`), because one web host
answered `.bin` requests with HTTP 415 when checked.

## Known limits

- Gaia measured 1.8 billion sources; this build ships the brightest 2 million with trustworthy distances.
- HYG stars with no known distance are left out, including about 100 visible to the naked eye.
- Proxima Centauri's planets are listed under the Alpha Centauri system.
- No landing on surfaces, and no interstellar objects yet.

## Credits

- This work has made use of data from the European Space Agency mission Gaia (https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis Consortium. Accessed through the MAST/STScI copy on AWS Open Data.
- HYG database v4.1 by David Nash (astronexus), CC BY-SA 4.0. The star files here are derived from it.
- Open Exoplanet Catalogue by Hanno Rein and contributors.
