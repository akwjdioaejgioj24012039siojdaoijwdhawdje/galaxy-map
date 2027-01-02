# Galaxy Map

Play it at [akwjdioaejgioj24012039siojdaoijwdhawdje.github.io/galaxy-map](https://akwjdioaejgioj24012039siojdaoijwdhawdje.github.io/galaxy-map/). The website updates itself when `main` changes. On a phone, "Put it on your home screen" under "About the map" (or the browser's own menu) makes it open like an app.

A 3D map of the Milky Way, and of the galaxies around it, that runs in the browser. Real stars stream in as you fly, real exoplanets orbit their stars, and planets we have no pictures of get a surface generated to fit what is known about them.

## What is real and what is generated

| | Source |
|---|---|
| ~109,000 bright and named stars | HYG v4.1 |
| 10,000,000 more stars, streamed by region | ESA Gaia DR4 (parallax/error of at least 5, brightest first) |
| ~5,100 planets in ~3,800 systems | Open Exoplanet Catalogue, plus the Solar System |
| 11 black holes, 9 neutron stars, 17 nebulae, 8 star clusters | Published positions, distances, sizes and masses; close-up detail **generated** |
| 18 asteroids, dwarf planets, comets and interstellar visitors | Real orbits (JPL); real maps of Ceres and Vesta, other surfaces **generated** |
| Planes: 101,586 flights between 2,823 airports | Airlines, numbers and routes are real (plane spotters' public list). When each one takes off is worked out, so it is not live. Shapes and paint are invented |
| 19,712 satellites, stations and famous pieces of junk around the Earth | Real orbits (CelesTrak, December 2026) |
| 13 spacecraft up close, from Voyager 1 to a Tesla | Real places for the ones leaving the Solar System; simplified models |
| Landing sites on the Moon and Mars | Real places |
| 14 places on Earth to walk and fly about in, from the Eiffel Tower to the Taj Mahal | Real outlines, streets, trees and water (OpenStreetMap, Overture Maps), ground height (Terrain Tiles) and ground colour (Sentinel-2). Some building heights are guessed, and windows, bridges' heights and most wall colours are **generated** |
| The whole Earth to fly over | Real streets, building outlines, water, woods, fields and mountains, loaded as you fly (OpenStreetMap through Overture Maps, Terrain Tiles). Building heights where the map has them, otherwise **guessed** after the country; windows, colours and single trees are **generated**, and so are houses more than about 5 km away. Without a connection: real coasts, mountains and 5,002 towns to about 10 km, the rest **generated** |
| The whole Moon and the whole of Mars to fly over and walk on | Real shape (Moon: a height about every 80 m, measured by laser; Mars: every 18 m, worked out from photos and laser) and real light and dark of the ground (Moon 100 m, Mars 6 m to a point), loaded as you fly. Craters, bumps and stones finer than that are **generated**. Without a connection only the large shapes are right. Landers and rovers stand where they came down, in their real size, somewhat simplified |
| Real time and weather on the Earth | The sun stands where it stands there right now, and temperature, clouds, rain, snow, fog and wind are those of this hour (Open-Meteo). Lights of cities from space are real; single clouds, drops and street lamps are **invented** |
| Stars far from the Sun, and their planets | **Generated** from a Milky Way density model, the same every visit |
| The glowing galaxy: arms, bar, dust, and the specks of background stars | **Generated** from the same model |
| 10,238 other galaxies you can fly to | OpenNGC: real places, sizes, tilts and types; spirals borrow the pattern of a real one of the same type, single stars **generated** |
| The shapes of about 50 famous ones | Real pictures from Pan-STARRS and WISE, turned face-on and coloured to look like photographs. The Sombrero, Cigar, Centaurus A and Messier 87's jet are modelled by hand |
| 600,000 far galaxies and quasars | Redshifts from DESI DR1 and SDSS DR18, a fair sample of 19 million |
| Surfaces of the Solar System's planets, Pluto and 14 moons | Real maps (Solar System Scope, USGS); see CREDITS.md |
| Surfaces of 8 more moons (Deimos, Mimas, Proteus and Uranus's five) | **Generated**; the moons are real |
| Every other planet's surface | **Generated** from size, mass, temperature and star |

Fly a ship down through the clouds to any rocky world, land, walk around and take off again. Worlds with air have weather, and worlds that might support life have invented plants. From the ground, the stars and the size of the sun are worked out from real positions, moons and planets are drawn larger and closer than they are; what the ground looks like is generated. Five ships to fly, each with its own speed: pick one under "Your ship" in the panel. "Cockpit view" (or V) puts you in the pilot's seat, with dials that work. Water mirrors the shore and the sky, ice shines, and the ship has headlights for the night.

Things to try:

- **Tours** fly you around by themselves: from Earth to the edge of the map, the most violent places, or through nebulae.
- **Andromeda** can be entered: fly in, or search for Cassia or Cephea, its two stars with planets you can land on. Its shape comes from a real picture; the two stars and their planets are invented, and the other stars there are scenery.
- **Things to watch**, also under "Tours": the Big Bang to today, the Earth through time (540 million years of real reconstructed maps, the asteroid, the ice age, and where your city was), a ride on Apollo 11's Saturn V from the pad to orbit (heights, speeds and times as NASA measured them), dives to the bottom of the Mariana Trench and round the wreck of the Titanic (real depths, pressure and sea floor; the wreck's sizes and damage as surveys found them), a fall into Jupiter until the ship is crushed (pressure, heat and wind as the Galileo probe measured them, below that as scientists work them out; the clouds and the ship are invented), black holes colliding, a star torn apart, neutron stars merging, a total eclipse, the night sky from TRAPPIST-1 e, constellations seen from the side, the Milky Way meeting Andromeda, a ride on Halley's Comet and the three visitors from other stars, our radio bubble, a size line-up, and a ride at light speed. Dates, sizes and masses are measured; the pictures are simple models.
- **Night sky:** on any world with a clear sky, press "Night sky" to see the real stars from there, with their names and a ring round our Sun.
- **Zoom:** keep zooming in on a star to enter its system, then a planet, a moon and the ground. Zoom out to come back.
- **Sizes** keep their order, so a bigger planet is drawn bigger, but moons and small planets are larger than they are and everything stands closer together, so that you see the Moon beside the Earth and Jupiter over its moons. The numbers in the lists are the real ones. What is too small to see shows as a dot with a name; zoom in and it becomes the real thing.
- **The Death Star:** open any system with planets and press "Fly the Death Star". W and S (or the stick) fly it, drag or A and D steer, Shift goes faster and Space or "Fire" shoots. Planets and moons crack, glow and break apart; "Bring planets back" makes them whole. Fly right up to a planet with solid ground and you come out above it in your own ship.
- **Space battles:** press "Space battle" in any system with planets. You fight four waves with two wingmen at your side, and the last one brings a warship. Steer with the mouse or the stick, hold the button or "Fire" to shoot, and aim at the small circle. F or "Rocket" sends a rocket, Shift or "Boost" goes faster, S brakes, Q and E roll. You can change ships while you fight.
- **Voyager, Pioneer and New Horizons** are marked around the Sun. Pick one to light up its path: from the Sun, through where it is now, and on for 40,000 years. From outside, the marks are moved out along the paths so that you can read them.

Only the stars that look brightest from where you are get drawn: about 100,000 real ones at once, and at most 50,000 invented ones. Others come up as you move.
- **Planes:** open the Earth and press "Planes in the sky". Click one, or type a flight, a city or an airline, then "Fly beside it". You also meet them while flying over the Earth: click a name to join that plane.
- **Satellites:** they are around the Earth all the time; "Hide satellites" takes them away. Click a dot, or press "Find a satellite".
- **Voyager 1 and 2**, both Pioneers and New Horizons are marked where they are in space. Click one to see it up close.
- **Voyager**, the space station, Hubble and others are in the search box and under "Spacecraft" in the Solar System. The Death Star is there too, next to the Earth. It is invented, of course.
- **Black holes** up close bend the real sky around them. "Fall in" does what it says.
- **Nebulae** can be flown through, by hand or with "Fly through it".
- **"Blow it up"** or **"See how it ends"** on a star plays the end of its life and shows what is left. How it ends follows from its brightness and heat; the look of the explosion is invented.
- **Xbox and PlayStation controllers** work through the browser's gamepad support. Only tried with a simulated one so far.

The address always names what you're looking at, so it can be sent to someone: `#h0-sol--mars--ground` opens standing on Mars. "Copy link" copies it. If the page is embedded somewhere that hides its own address, build with `VITE_SHARE_URL` set to the address people should open.

Estimated values read "about" or "probably"; generated stars and planets are called invented. Real stars with no known planets say so; none are invented.

The routes of Voyager 1 and 2 are worked out in `src/core/voyage.ts` from the days they passed each planet, how close they came ([NASA's list](https://nssdc.gsfc.nasa.gov/planetary/voyager-periapse.html)) and where they are today. Between planets they only fall round the Sun.

## Run it

```
npm install        # the processed star data is in the repository (public/data)
npm run dev
npm test && python3 -m pytest pipeline -q
npm run build && node scripts/size_check.mjs
```

## Rebuild the data

Needs numpy, pandas, scipy, pyarrow, requests and astropy-healpix. The scripts read raw catalogues from `raw/`, which is not in the repository:

- `raw/src/hyg_v41.csv` from <https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv>
- `raw/src/oec.xml.gz` from <https://raw.githubusercontent.com/OpenExoplanetCatalogue/oec_gzip/master/systems.xml.gz>
- `raw/gaia_dr4/`, which `fetch_gaia.py` fills, and `raw/gaia_dr4_motion/`, which `fetch_motion.py` fills
- `raw/galaxies/`, which `fetch_galaxies.py` fills

Three Python tests need the exoplanet file and are skipped without it. Order matters: `exoplanets` updates flags in the file `hyg` writes.

```
python3 pipeline/fetch_gaia.py      # about 45 GB, resumable
python3 -m pipeline.fetch_motion    # how those stars move
python3 -m pipeline.hyg
python3 -m pipeline.gaia_octree     # MAX_STARS sets how many Gaia stars ship
python3 -m pipeline.exoplanets
python3 -m pipeline.motion          # adds movements to the planet systems
python3 pipeline/fetch_galaxies.py  # redshifts and the list of nearby galaxies
python3 -m pipeline.galaxies
python3 pipeline/fetch_shapes.py raw/shapes && python3 -m pipeline.shapes raw/shapes public/data/shapes   # pictures of famous galaxies
python3 pipeline/solar_maps.py SRC_DIR USGS_DIR   # planet and moon maps; sources in the script
```

The real places on Earth: `python3 pipeline/fetch_places.py raw/places`, then `python3 pipeline/places.py raw/places public/data/places`. To add one, put it in `PLACES` in `pipeline/places.py` and in `src/data/places.ts`.

The Earth you fly over: `python3 pipeline/earth.py raw/earth .` (the script lists the files it needs). `src/render/earthFlight.ts` swaps in the next piece of land, or a real place, while you fly.

The satellites come from CelesTrak's catalogue and element sets: `python3 -m pipeline.satellites SATCAT.csv public/data/satellites.json DIR...`

The flights come from `python3 pipeline/planes.py DIR`, with a copy of vradarserver/standing-data in DIR.

The five biggest tables (stars' names, satellites, planes, systems, galaxies) are zipped the same way, as `.gz.json`.

The build turns each `.bin` data file into base64 `.bin.json` (`scripts/bin_json.mjs`), because one web host
answered `.bin` requests with HTTP 415 when checked.

## How it stays fast

- **Only what you can see.** On the ground, land, trees, rocks and grass outside the view are skipped, and so is what lies wholly behind hills (`src/render/sight.ts`).
- **Few draw calls.** All ground tiles lie in two batches, plants and rocks are instanced, and the hundreds of parts of a spacecraft are welded together by material.
- **Less detail farther away.** Ground tiles get coarser, far rocks have fewer triangles, and far trees are flat pictures of themselves made when you land (`src/render/impostors.ts`).
- **Cities from far away.** Towns you have not reached yet are simple blocks, those you face first (`src/render/skyline.ts`), and a city goes to the graphics card in small parts before it is shown.
- **Cities built in Rust.** Real buildings are read from the map and turned into walls and roofs by a small Rust program (`city/`), beside the page. On five city tiles it took 5 to 8 times less time than the same work in TypeScript, which stays in as a fallback. The ready program is `src/live/city.wasm`; after a change in `city/`, run `sh city/build.sh`.
- **Baked light.** How much sky each hollow in the ground sees is worked out once, when a tile is made. In cities, how much sky each street and wall sees and the long shadows of all buildings are kept in two pictures, drawn again only when the sun or you have moved on.
- **Reused and packed.** A tile that is no longer needed gives its memory to a new one. Corners are stored as 16-bit numbers and normals and colours as 8-bit ones.
- **One sheet for all metal.** Seams, rivets and vents of the ship and the spacecraft come from one picture, drawn by code at the start (`src/render/trimSheet.ts`).

## Known limits

- Gaia measured 1.8 billion sources; this build ships the brightest 10 million with trustworthy distances.
- Under "Time", stars move in straight lines at the speed measured today. Black holes, nebulae and clusters stay put.
- HYG stars with no known distance are left out, including about 100 visible to the naked eye.
- Proxima Centauri's planets are listed under the Alpha Centauri system.
- You can land on rocky planets, moons and asteroids, but the shape of the ground is invented, also where a real map gives its colour.
- Black holes, nebulae and clusters are in their real places, but the detail of clouds, discs and most small bodies is invented, and says so.
- Distances of most galaxies come from how fast they move away from us, so they say “about”. Which side of a disc faces us is a guess.
- The far galaxies fill only the parts of the sky that the surveys have looked at.
- Colours of stars and galaxies come from measurements but are drawn a little stronger than the eye would see them. Among the far galaxies, blue ones still make many stars, yellow and red ones are mostly old, and violet ones are quasars.
- Asteroids and comets follow their real paths, but nothing is where it is today. Satellites are, but less exactly the older the tracking data gets.

## Credits

Made with real data from ESA's Gaia mission, the HYG database, the Open Exoplanet Catalogue, OpenNGC, DESI, SDSS, Solar System Scope, USGS
Astrogeology, OpenStreetMap, Overture Maps and Copernicus Sentinel-2. Sources, licences and the changes made to each are in [CREDITS.md](CREDITS.md).
