import '@fontsource-variable/atkinson-hyperlegible-next';
import { fullScreen } from './ui/fullScreen';
import { relabel, sidebarEdge, tell } from './ui/plain';
import './style.css';
import { Vector3 } from 'three';
import { App } from './render/scene';
import { equatorialToScene, GALACTIC_CENTER_SCENE } from './core/coords';
import { describeStar, InfoPanel, starName, type StarInfo } from './ui/infoPanel';
import { Picker } from './ui/picking';
import { flyThrough, joinFrom } from './render/flyThrough';
import { CraftMarks } from './ui/craftMarks';
import { StarMarker } from './ui/marker';
import { systemModelFor } from './render/systemView';
import { bodyWhat, refKey, SearchBox, type StarRef } from './ui/search';
import { MOONS } from './data/moons';
import { arrivalPc, hasCloseUp, OBJECT_KIND, objectById } from './data/objects';
import { LITTLE_ONES } from './data/smallBodies';
import { generateSector } from './gen/sectors';
import { hashString } from './gen/rng';
import { generatePlanets } from './gen/planets';
import { classifyPlanet } from './core/planetClass';
import { looksLikePlace, type Place, placeFromHash, placeToHash } from './ui/shareLink';
import { Sound } from './ui/sound';
import { called, setNames, siteKey } from './ui/names';
import { keyOf, LogPanel } from './ui/logPanel';
import { worldOf, worldPlace } from './data/worldPlaces';
import type { SystemRecord } from './data/systems';
import { Logbook, placeId, siteWhat, type Visit } from './data/logbook';
import { saveFile, syncLog } from './data/host';
import { encodeTiff } from './data/tiff';
import { PhotoMode } from './ui/photo';
import { buttonNames, Gamepads } from './ui/gamepad';
import type { MakeShow } from './render/showView';
import { loadSolarMaps } from './render/solarMaps';
import { galaxyBeside } from './render/andromeda';
import { ANDROMEDA } from './gen/andromeda';
import { HIDDEN_STARS, hiddenStar } from './gen/hidden';
import type { GenStar } from './gen/sectors';
import { agesShow, andromedaShow, bigBangShow, cometShow, constellationShow, diveShow, jupiterShow, holesShow, kilonovaShow, LIGHT_PLANETS, lightShow, radioShow, rocketShow, sizesShow, tornShow, VOYAGE_MAPS, voyageShow } from './render/shows';
import { TourBar } from './ui/tourBar';
import type { TourStop } from './data/tours';
import { loadAges } from './data/ages';
import { loadCape } from './data/cape';
import { loadSeaFloor } from './data/ocean';
import { TimePanel } from './ui/timePanel';
import { galaxyArrival } from './render/galaxyLayer';
import { KIND_WORDS } from './data/galaxies';
import { SHAPES } from './data/constellationShapes';
import { ENTER_PC } from './core/journey';
import { starAt } from './core/time';
import { LY_PER_PC } from './core/starPhysics';
import { GetReady } from './ui/getReady';
import { cardName, legendCounts, showIntroHint, startFpsCounter } from './ui/hud';

const app = new App({
  canvas: document.getElementById('c') as HTMLCanvasElement,
  labels: document.getElementById('labels') as HTMLElement,
  status: document.getElementById('status') as HTMLElement,
});

// --- HUD: legend counts, FPS, intro hint --------------------------------------------------------
const legendReal = document.getElementById('legend-real') as HTMLElement;
const legendGen = document.getElementById('legend-gen') as HTMLElement;
app.onCounts = (c) => {
  const t = legendCounts(c);
  legendReal.textContent = t.real;
  legendGen.textContent = t.generated;
};
const glCard = app.renderer.getContext();
startFpsCounter(document.getElementById('fps') as HTMLElement, app.renderer.domElement, cardName(String(glCard.getParameter(glCard.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? glCard.RENDERER))), () => app.load);
// the error itself is shown in the HUD status line by App
app.ready.catch(() => {});

// Named starting views (URL hash), also used by scripts/screenshot.mjs.
const GC_DIR = new Vector3(...GALACTIC_CENTER_SCENE).normalize();
/** Orbit distance of the start view: just behind the Sun (pc), so the sky looks as from the Solar System. */
const HOME_DISTANCE = 0.017;
const ORION = new Vector3(...equatorialToScene(83.8, -1.2, 1));
const views: Record<string, () => void> = {
  // default: at the Sun, looking toward the Galactic Centre (Sagittarius)
  // a little to the side, so that the Sun doesn't sit right in front of it
  home: () => app.controls.setView(new Vector3(), HOME_DISTANCE, GC_DIR.clone().add(new Vector3(0, -0.1, 0.16))),
  orion: () => app.controls.setView(new Vector3(), HOME_DISTANCE, ORION), // naked-eye sky from the Sun
  local: () => app.controls.setView(new Vector3(), 40, new Vector3(1, -0.4, 0.3)),
  bubble: () => app.controls.setView(new Vector3(), 2500, new Vector3(1, -0.5, 0.4)),
  // whole Milky Way from ~45 kpc, high above the disc on the Sun's side, looking at the Galactic Centre
  galaxy: () => app.controls.setView(new Vector3(...GALACTIC_CENTER_SCENE), 45000, new Vector3(0.45, -0.85, -0.25)),
  // in the disc ~3.4 kpc from the Sun (generated sectors around), looking toward the Galactic Centre
  outer: () => app.controls.setView(new Vector3(3500, 0, 0), 150, new Vector3(1, -0.12, 0.3)),
};
const startView = location.hash.slice(1);
(Object.hasOwn(views, startView) ? views[startView] : views.home)();
if (!looksLikePlace(startView) && (!startView || startView === 'home')) {
  if (matchMedia('(pointer: coarse)').matches) {
    document.getElementById('intro-how')!.textContent = 'Drag to look, pinch to zoom, tap any star to select it.';
  }
  showIntroHint(document.getElementById('intro') as HTMLElement, app.renderer.domElement, document.getElementById('search') as HTMLElement);
}

// Named system / planet views (for screenshots): `#system-sol`, `#planet-earth`, ...
async function openNamedSystem(system: string, planet?: string): Promise<void> {
  await app.ready;
  const systems = await app.loadSystems();
  const i = systems.findIndex((s) => s.name === system);
  if (i < 0) return;
  const hyg = systems[i].hyg;
  await app.openSystem(hyg !== null ? { kind: 'hyg', index: hyg } : { kind: 'system', index: i }, { planet });
}
/** A generated star ~3.5 kpc out in the disc with a temperate or ocean planet (deterministic). */
async function openGeneratedPlanet(): Promise<void> {
  await app.ready;
  for (let ix = 70; ix < 90; ix++) {
    for (const star of generateSector(ix, 0, 0)) {
      const p = generatePlanets(star).find((q) => ['temperate-rocky', 'ocean'].includes(classifyPlanet(q)));
      if (p) return app.openSystem({ kind: 'gen', star }, { planet: p.name });
    }
  }
}
const localViews: Record<string, () => Promise<void>> = {
  'system-sol': () => openNamedSystem('Solar System'),
  'system-trappist': () => openNamedSystem('TRAPPIST-1'),
  'planet-earth': () => openNamedSystem('Solar System', 'Earth'),
  'planet-51pegb': () => openNamedSystem('51 Peg', '51 Peg b'),
  'planet-gen': () => openGeneratedPlanet(),
  'black-hole': () => app.openSystem({ kind: 'object', id: 'cyg-x1' }),
  pulsar: () => app.openSystem({ kind: 'object', id: 'vela' }),
};
const viewName = location.hash.slice(1);
(Object.hasOwn(localViews, viewName) ? localViews[viewName]() : Promise.resolve()).catch((err) => console.error('could not open view', err));

/** Orbit distance when arriving at a star (pc, ~10,000 AU: the star bright in front, neighbours around). */
const ARRIVAL_PC = 0.05;

// --- selection: info panel, fly-to, highlight -------------------------------------------------
let selected: StarRef | null = null;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const onStep = (): void => sound.step();
const sound: Sound = new Sound(document.getElementById('sound') as HTMLButtonElement, () => {
  const { local, controls } = app;
  const view = local?.active ? local.viewing : 'galaxy';
  return {
    drive: view === 'galaxy' ? controls.drive : view === 'surface' ? local!.surface.drive : 0,
    warp: view === 'galaxy' ? controls.warp : 0,
    wind: view === 'surface' ? local!.surface.wind : 0,
    rain: view === 'surface' ? local!.surface.rain : 0,
    tone: view === 'object' ? local!.showView.tone : null,
    roar: local?.roar ?? 0,
    view: view === 'surface' ? 'ground' : view === 'object' ? 'hole' : view === 'galaxy' ? 'galaxy' : 'system',
  };
});
app.onLocal = (local) => {
  local.surface.onStep = onStep;
  local.onPick = (craft) => craftMarks.select(craft);
  local.onHint = local.surface.onHint = hint;
  local.onAway = thrownOut;
  local.onBeam = (on) => sound.beam(on);
  local.onNoise = (what, loud, side) => sound.fight(what, loud, side);
  local.onRumble = (power, near) => sound.rumble(power, near);
  local.onBoom = () => sound.boom();
  local.voyage.onFound = (place, first, count, of) => hint(first ? `You found ${place.name}. ${count} of ${of}.` : place.name, 5000);
  local.voyage.onStart = (left) => left && hint(`${left} real places to find. The circles on the compass show the way.`, 7000);
  local.voyage.onPass = (place) => hint(`${place.name} is right below. Go lower to see it.`, 5000);
  local.onFeed = () => void watch('torn');
  local.onRoute = (name) => void watch(`voyager:${name.slice(-1)}`);
  local.onTrouble = (text) => hint(text, 6000);
  local.surface.onLightning = (s) => sound.thunder(s);
};
const labelRoot = document.getElementById('labels') as HTMLElement;
const hoverMarker = new StarMarker(labelRoot, 'hovered', false);
const selectedMarker = new StarMarker(labelRoot, 'selected', true);
const SOL: StarRef = { kind: 'hyg', index: 0 };
const craftMarks = new CraftMarks(labelRoot, app.renderer.domElement, (name) => {
  select(SOL);
  void openFrom(SOL, name);
}, (name) => {
  if (name) sound.select();
  // it is reached by way of the Sun, so another star can't stay selected
  if (name && selected && refKey(selected) !== refKey(SOL)) select(SOL, true);
  else showSelection();
}, (name) => void watch(`voyager:${name.slice(-1)}`));
app.scene.add(craftMarks.paths);
app.craftPaths = craftMarks.paths;
// what a first flight needs is made ready before the map shows, or each new thing would stop the picture for a moment
const ready = new GetReady(document.getElementById('ready')!);
void app.rehearse(ready.tell, ready.wanted).catch((err) => console.error('could not get everything ready', err)).then(() => ready.end());
const hint = (text: string, ms = Math.max(2500, 1000 + text.length * 50)): void => {
  tell(document.getElementById('hint')!, text, ms);
};
/** A planet has thrown you out: its words, large, for a moment. */
const thrownOut = (text: string): void => {
  const old = document.getElementById('away');
  const el = old ?? document.createElement('div');
  el.id = 'away';
  el.setAttribute('role', 'alert');
  el.textContent = text;
  el.remove(); // so that it plays from the start
  document.body.append(el);
  sound.boom();
};
app.onWedges = () => hint('Each dot is a galaxy. Dark wedges: hidden by the Milky Way, or not mapped yet.', 9000);
app.onSlow = (text) => (text || document.getElementById('hint')!.textContent!.endsWith('…') ? hint(text, text.endsWith('…') ? 90_000 : 8000) : undefined);
app.onFrame = (camera, w, h) => {
  document.body.toggleAttribute('data-jump', app.controls.warp > 0.05);
  app.controls.drift = tours.running ? DRIFT : 0;
  hoverMarker.update(camera, w, h);
  selectedMarker.update(camera, w, h);
  craftMarks.update(camera, w, h, app.outside);
  app.labels.blocked = craftMarks.boxes;
  app.labels.inset = app.galaxyLabels.inset = app.worldMarks.inset = app.hiddenMarks.inset = sidebarEdge();
  // zoomed right in to a black hole or neutron star
  const o = selected?.kind === 'object' && !opening ? objectById(selected.id) : undefined;
  if (o && hasCloseUp(o) && !app.local?.isOpen && !app.controls.travelling && app.refPosition(selected!, near).distanceTo(camera.position) < 0.006) void app.openSystem(selected!);
};
const near = new Vector3();

/** Zooming in on a star from nearer than this (pc), its system is built, to be there on arrival. */
const PREPARE_PC = 3;
const isStar = (ref: StarRef | null): ref is StarRef => !!ref && ref.kind !== 'object' && ref.kind !== 'galaxy';
let lookedFor = 0;
app.controls.onZoom = (factor, x, y) => {
  if (factor >= 1 || opening || tours.running || app.local?.isOpen || app.controls.warp) return;
  const eye = app.camera.position;
  // only where a star's system can take over does the way in end
  app.controls.floor = 0;
  const atSun = app.controls.focus.lengthSq() < 1e-12 && app.controls.distance < 5;
  if (!selected && !craftMarks.selected && !atSun && app.controls.distance < 2 && performance.now() - lookedFor > 250) {
    // out in space with nothing selected: head for the star being pointed at
    lookedFor = performance.now();
    const ref = picker.pickAt(x, y);
    if (isStar(ref)) select(ref);
  }
  if ((!selected || (selected.kind === 'galaxy' && selected.id === ANDROMEDA)) && !craftMarks.selected && performance.now() - lookedFor > 250) {
    // in Andromeda only two stars can be reached: head for the one being pointed at, or deep inside for the nearer one on screen
    lookedFor = performance.now();
    const star = picker.worldAt(x, y, app.controls.distance < 4000);
    if (star) select({ kind: 'gen', star });
  }
  const ref: StarRef | null = isStar(selected) ? selected : !selected && (atSun || craftMarks.selected) ? SOL : null;
  if (!ref) return;
  app.controls.floor = ENTER_PC;
  const away = app.refPosition(ref, near).distanceTo(eye);
  if (!(away < PREPARE_PC)) return;
  void app.prepareSystem(ref);
  if (!(away < ENTER_PC * 1.02)) return;
  // the galaxy can be turned and left again until the system is ready
  const still = (): boolean => app.controls.distance <= ENTER_PC * 1.05 && app.refPosition(ref, near).distanceTo(app.camera.position) < ENTER_PC * 1.1;
  void app.openSystem(ref, { still }).then(() => {
    if (!app.local?.isOpen) return;
    if (craftMarks.selected) app.local.mark(craftMarks.selected);
    if (!selected) select(ref);
  });
};

const panel = new InfoPanel(document.getElementById('info') as HTMLElement, {
  onFly: (ref) => void flyTo(ref),
  onOpenSystem: (ref, planet) => void openFrom(ref, planet),
  onThrough: (ref) => void through(ref),
  onVisit: (ref) => {
    select(ref);
    void flyTo(ref);
  },
  onDeath: (ref, info) => void watchEnd(ref, info),
  onClose: () => {
    selected = null;
    craftMarks.select('');
    showSelection();
  },
});

/** Name beside a marker: Gaia stars only have a 19-digit number, so just its end is shown. */
const markerName = (ref: StarRef): string =>
  ref.kind === 'gaia' ? (called(starName(ref, app.starContext)) !== starName(ref, app.starContext) ? called(starName(ref, app.starContext)) : ref.id ? `Gaia star …${ref.id.slice(-4)}` : 'Gaia star') : called(starName(ref, app.starContext));

/** Nothing is selected any more. */
function letGo(): void {
  panel.hide(); // forgets the star
  if (!craftMarks.selected) return;
  craftMarks.select('');
  showSelection();
}

/** star under the pointer, so that its marker is only reset when it changes */
let hoverKey = '';

const hasCloud = (id: string): boolean => ['nebula', 'globular'].includes(objectById(id)?.type ?? '');
const radiusOf = (ref: StarRef | null): number => ref?.kind === 'galaxy' ? (app.galaxy(ref.id)?.radiusPc ?? 0) : ref?.kind === 'object' && hasCloud(ref.id) ? objectById(ref.id)!.radiusPc! : 0;

function showSelection(): void {
  const at = selected && app.refPosition(selected);
  // zooming in on a far spacecraft goes to the Sun first
  app.controls.target = at && Number.isFinite(at.x) ? at.clone() : craftMarks.selected ? new Vector3() : null;
  selectedMarker.inset = sidebarEdge();
  selectedMarker.radius = radiusOf(selected);
  selectedMarker.set(at, selected ? markerName(selected) : '');
  app.labels.skipObject = selected?.kind === 'object' ? selected.id : '';
  app.hiddenMarks.skipObject = app.worldMarks.skipObject = selected?.kind === 'gen' ? selected.star.id : '';
  app.labels.skip = selected?.kind === 'hyg' ? selected.index : -1;
  app.nameGalaxy(selected?.kind === 'galaxy' ? selected.id : selected?.kind === 'gen' && selected.star.galaxy ? ANDROMEDA : '');
  hoverMarker.set(null);
  hoverKey = '';
  app.systemLayer?.setSelected(selected?.kind === 'system' ? selected.index : -1);
}

/** Hidden stars that were come across, kept for the next visit where that is allowed. */
const FOUND = 'hidden-found';
const foundStars = new Set<string>();
try {
  for (const id of (localStorage.getItem(FOUND) ?? '').split(',')) if (hiddenStar(id)) foundStars.add(id);
} catch { /* storage is not allowed here */ }
function foundHidden(star: GenStar): void {
  if (foundStars.has(star.id)) return;
  foundStars.add(star.id);
  try {
    localStorage.setItem(FOUND, [...foundStars].join());
  } catch { /* storage is not allowed here */ }
  hint(`You found a hidden star: ${star.name}. ${foundStars.size} of ${HIDDEN_STARS.length}.`, 6000);
}

function select(ref: StarRef, keepCraft = false): void {
  (document.getElementById('intro') as HTMLElement).hidden = true;
  if (!selected || refKey(ref) !== refKey(selected)) sound.select();
  selected = ref;
  if (!keepCraft && refKey(ref) !== refKey(SOL)) craftMarks.select('');
  panel.show(ref, describeStar(ref, app.starContext));
  showSelection();
  if (ref.kind === 'gen' && ref.star.hidden) foundHidden(ref.star);
  if (ref.kind === 'gaia' && !ref.id && ref.node !== undefined) {
    app.gaia.idOf(ref.node, ref.index!).then((id) => {
      ref.id = id.toString();
      if (selected === ref) select(ref);
    }).catch((err) => console.error('could not look up the star’s number', err));
  }
}

/** How far from its middle to stop, pc. */
function stopAt(ref: StarRef): number {
  if (ref.kind === 'object') return arrivalPc(objectById(ref.id)!);
  const g = ref.kind === 'galaxy' ? app.galaxy(ref.id) : undefined;
  return g ? galaxyArrival(g) : ARRIVAL_PC;
}

function flyTo(ref: StarRef): Promise<void> {
  const p = app.refPosition(ref);
  if (![p.x, p.y, p.z].every(Number.isFinite)) return Promise.resolve();
  const stop = stopAt(ref);
  // at a star in Andromeda the galaxy stands beside it
  const dir = ref.kind === 'gen' && ref.star.galaxy ? galaxyBeside(ref.star) : undefined;
  return calm.matches ? app.controls.flyTo(p, stop, 2500, dir) : app.controls.warpTo(p, stop, dir);
}

/** Fly to a nebula and right through it. False when it was stopped on the way. */
async function through(ref: StarRef, ms = 26_000): Promise<boolean> {
  const o = objectById((ref as { id: string }).id)!;
  const { controls, camera } = app;
  const at = app.refPosition(ref);
  if (camera.position.distanceTo(at) > 6 * o.radiusPc!) await flyTo(ref);
  if (camera.position.distanceTo(at) > 6 * o.radiusPc!) return false;
  return controls.follow(joinFrom(flyThrough(o), camera.position.clone(), controls.focus.clone()), ms);
}

/** Fly to a star and watch how it ends. */
async function watchEnd(ref: StarRef, info: StarInfo): Promise<void> {
  const at = app.refPosition(ref);
  if (app.camera.position.distanceTo(at) > 1) {
    await flyTo(ref);
    if (app.camera.position.distanceTo(at) > 1 || !selected || refKey(selected) !== refKey(ref)) return;
  }
  await app.openDeath(ref, { name: called(info.title), teff: info.teff!, distPc: at.length(), seed: hashString(refKey(ref)), fate: info.fate! });
  app.local!.deathView.onBoom = () => sound.boom();
  app.local!.deathView.onStage = (title, text) => tours.say(title, text);
  app.local!.onFromEarth = () => {
    app.controls.setView(new Vector3(), HOME_DISTANCE, at);
    panel.hide();
    app.nova.light(at);
  };
}

/** Play one of the shows; the part after a colon picks a version of it. */
/** counts what was picked to watch: something that took long to load must not open over a later pick */
let picked = 0;
async function watch(id: string): Promise<void> {
  const mine = ++picked;
  const sgr = objectById('sgr-a')!;
  await app.ready;
  const [kind, version] = id.split(':');
  if (kind === 'satellites' || kind === 'planes') {
    const sol: StarRef = { kind: 'hyg', index: 0 };
    await app.loadNames();
    await app.satellites(async () => {
      if (app.local?.isOpen && (await app.local.goToBody('Earth'))) return;
      await toGalaxy();
      select(sol);
      await openFrom(sol, 'Earth');
    }, kind === 'planes');
    return;
  }
  if (kind === 'eclipse' || kind === 'nightsky') {
    await app.loadNames();
    const systems = await app.loadSystems();
    const i = kind === 'eclipse' ? 0 : systems.findIndex((s) => s.name === 'TRAPPIST-1');
    const h = systems[i]?.hyg ?? null;
    const ref: StarRef = kind === 'eclipse' ? { kind: 'hyg', index: 0 } : h !== null ? { kind: 'hyg', index: h } : { kind: 'system', index: i };
    await toGalaxy();
    select(ref);
    await openFrom(ref, kind === 'eclipse' ? 'Earth' : 'TRAPPIST-1 e');
    if (!app.local?.isOpen) return; // stopped on the way
    await app.local.land();
    if (kind === 'eclipse') app.local.surface.startEclipse();
    else app.local.surface.stargaze(true);
    return;
  }
  // a show can take over from another close-up; from anywhere else the way leads through the galaxy
  if (app.local?.isOpen && app.local.viewing !== 'object') await toGalaxy();
  panel.hide();
  if (kind === 'constellation' || kind === 'radio') await app.loadNames();
  if (kind === 'sizes') await loadSolarMaps(['Moon', 'Earth', 'Jupiter']);
  if (kind === 'voyager') await loadSolarMaps(VOYAGE_MAPS);
  if (kind === 'jupiter') await loadSolarMaps(['Jupiter']);
  if (kind === 'light') await loadSolarMaps(LIGHT_PLANETS);
  const ages = kind === 'ages' ? (await Promise.all([loadAges(), loadSolarMaps(['Earth'])]))[0] : null;
  const cape = kind === 'rocket' ? (await Promise.all([loadCape(), loadSolarMaps(['Earth'])]))[0] : null;
  const under = version === 'titanic' ? 'titanic' : 'mariana';
  const seaFloor = kind === 'dive' ? await loadSeaFloor(under) : null;
  if (mine !== picked) return;
  const makers: Record<string, () => MakeShow> = {
    dive: () => diveShow(under, seaFloor!),
    jupiter: () => jupiterShow,
    rocket: () => rocketShow(cape!, () => void toApollo()),
    ages: () => agesShow(ages!),
    holes: () => holesShow(version),
    torn: () => tornShow(() => void app.local?.toRemnant(sgr)),
    kilonova: () => kilonovaShow,
    constellation: () => constellationShow(version, app.hyg!, app.hygNames!),
    radio: () => radioShow(app.hyg!, app.hygNames!),
    andromeda: () => andromedaShow(version),
    comet: () => cometShow(version),
    sizes: () => sizesShow,
    light: () => lightShow(version),
    voyager: () => voyageShow(version),
  };
  const make = makers[kind]?.() ?? bigBangShow({
    map: () => void visit({ title: '', text: '', place: { kind: 'galaxy', id: 'milky-way', radii: 3.1, dir: [0.45, -0.85, -0.25] } }, () => true),
    web: () => void visit({ title: '', text: '', place: { kind: 'galaxy', id: 'milky-way', radii: 160_000, dir: [0.2, -0.5, 0.6] } }, () => true),
  });
  const [x, y, z] = sgr.pos;
  const at = kind === 'torn' ? sgr.pos : kind === 'ages' || kind === 'comet' || kind === 'dive' || kind === 'jupiter' || kind === 'light' || kind === 'rocket' || kind === 'sizes' || kind === 'voyager' ? ([0, 0, 0] as const) : ([x * 0.72, y * 0.72, z * 0.72] as const);
  await app.openShow(make, at);
  const s = app.local!.showView;
  s.onBang = () => sound.boom();
  s.onThunder = (wait) => sound.thunder(wait);
  s.onStage = (title, text) => tours.say(title, text);
  s.onChoice = (other) => void watch(other);
}

/** To the Moon, and down toward the spot where Apollo 11 landed. */
async function toApollo(): Promise<void> {
  await openLink('h0-sol--moon');
  await app.local?.flyTo({ lat: 0.67416, lon: 23.47314, from: { km: 9, up: 1100, side: 95 } });
}

/** Opens a star's system; from far away there is a jump to the star first. */
async function openFrom(ref: StarRef, planet?: string): Promise<void> {
  const at = app.refPosition(ref);
  const near = (): boolean => app.camera.position.distanceTo(at) < 1;
  if (!calm.matches && Number.isFinite(at.x) && !near()) {
    await flyTo(ref);
    if (!near() || !selected || refKey(selected) !== refKey(ref)) return; // stopped or changed on the way
  }
  await app.openSystem(ref, { planet });
  if (!planet && craftMarks.selected) app.local?.mark(craftMarks.selected);
}

// planets of HYG stars come from systems.json: refresh the panel once it is loaded
app.onSystemsLoaded = () => {
  if (selected) select(selected);
};

app.onNamesLoaded = () => {
  // whatever was opened before they came was called by its number
  const named = (s: string): string => s.replace(/^HYG (\d+)$/, (all, i: string) => app.hygNames!.get(Number(i))?.name || all);
  app.local?.rename(named);
  for (const e of document.querySelectorAll<HTMLElement>('[data-name^="HYG "]')) {
    const name = named(e.dataset.name!);
    if (e.dataset.name === name) continue;
    e.dataset.name = name;
    e.textContent = called(name);
  }
  if (selected?.kind === 'hyg') select(selected);
};

// --- picking --------------------------------------------------------------------------------
const picker = new Picker(
  app.renderer.domElement,
  app.camera,
  // faded-out real stars (far views) are not pickable
  () => ({ hyg: app.hygPoints?.visible === false ? null : app.hyg, gaia: app.gaia, generated: app.generated, systems: app.systemLayer, objects: app.objects, galaxies: app.galaxies, outside: app.outside }),
  {
    onHover(ref) {
      const show = ref && !app.local?.isOpen && !(selected && refKey(ref) === refKey(selected)) ? ref : null;
      const key = show ? refKey(show) : '';
      if (key === hoverKey) return;
      hoverKey = key;
      app.renderer.domElement.style.cursor = show ? 'pointer' : '';
      hoverMarker.radius = radiusOf(show);
      hoverMarker.set(show && app.refPosition(show), show ? markerName(show) : '');
    },
    onSelect: (ref) => {
      if (app.local?.isOpen) return;
      select(ref);
      searchBox.clear();
    },
    onNothing: () => {
      if (!app.local?.isOpen && !tours.running) letGo();
    },
  },
);

// --- search ---------------------------------------------------------------------------------
const searchBox = new SearchBox(document.getElementById('search') as HTMLInputElement, {
  index: () => app.searchIndex,
  findGaia: (id) => app.findGaia(id),
  nameOf: (ref) => starName(ref, app.starContext),
  onChoose(r) {
    if (r.ref.kind === 'object' && r.ref.id.startsWith('show:')) {
      searchBox.clear();
      void watch(r.ref.id.slice(5));
      return;
    }
    if (r.ref.kind === 'object' && r.ref.id.startsWith('place:')) {
      searchBox.clear();
      void visitPlace(r.ref.id.slice(6));
      return;
    }
    select(r.ref);
    // a planet or moon: go straight to it
    void (r.body ? openFrom(r.ref, r.body) : flyTo(r.ref));
  },
});
app.onSearchReady = () => {
  if (document.activeElement === document.getElementById('search')) searchBox.update();
};

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && about.open) return void (about.open = false);
  // in the system/planet view Escape goes back (handled there)
  if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement) && !app.local?.isOpen) {
    if (tours.running) tours.stop();
    else letGo();
  }
});

const about = document.querySelector<HTMLDetailsElement>('#legend details')!;
const aboutOpen = document.querySelector<HTMLButtonElement>('#about-open')!; // on phones, where the panel lies over the line below
aboutOpen.addEventListener('click', () => (about.open = !about.open));
window.addEventListener('pointerdown', (e) => {
  if (about.open && !about.contains(e.target as Node) && !aboutOpen.contains(e.target as Node)) about.open = false;
}, true);

// --- hide and show the menus ------------------------------------------------------------------
const menuButton = document.getElementById('menus') as HTMLButtonElement;
function toggleMenus(): void {
  const hide = document.body.dataset.menus !== 'off';
  document.body.dataset.menus = hide ? 'off' : '';
  const does = hide ? 'Show sidebar' : 'Hide sidebar';
  menuButton.setAttribute('aria-label', does);
  menuButton.title = `${does} (H)`;
  menuButton.setAttribute('aria-expanded', String(!hide));
  showSelection();
}
menuButton.addEventListener('click', () => {
  toggleMenus();
  menuButton.blur(); // so that the space bar and Enter don't press it again
});
window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (!'hmltgx'.includes(key) || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
  if ('cruise' in document.body.dataset && key !== 'm' && !(key === 'h' && 'space' in document.body.dataset)) return; // nothing to open while you fly
  if (key === 'h') toggleMenus();
  else if (key === 'g') tours.toggle();
  else if (key === 'l') logPanel.toggle();
  else if (key === 'x') lightWorlds();
  else if (key === 't') {
    if (!app.local?.isOpen) timePanel.toggle();
  }
  else sound.toggle();
});

// --- stars with planets -------------------------------------------------------------------------
const worldsButton = document.getElementById('worlds') as HTMLButtonElement;
/** Ring all the stars whose planets have been found, or go back to a few faint rings. */
function lightWorlds(): void {
  const { systemLayer: layer, local } = app;
  if (!layer || local?.isOpen) return;
  const on = worldsButton.getAttribute('aria-pressed') !== 'true';
  worldsButton.setAttribute('aria-pressed', String(on));
  layer.light(on);
  if (on) hint(`Each blue ring is a real star where planets have been found: ${layer.count.toLocaleString('en-US')} of them. Tap one to go there.`, 6000);
}
worldsButton.addEventListener('click', lightWorlds);

fullScreen(document.getElementById('full') as HTMLButtonElement, document.getElementById('install') as HTMLElement);

// --- share links: the address always names what you're looking at --------------------------------
const shareButton = document.getElementById('share') as HTMLButtonElement;
const statusLine = document.getElementById('status') as HTMLElement;
/** Where the page is served, when it is embedded somewhere that hides its own address (set at build time). */
const SHARE_URL: string = import.meta.env.VITE_SHARE_URL || location.href.split('#')[0];
let written = location.hash.slice(1);
let opening = 0;

/** Planets, moons and asteroids that can be visited around a star. */
function bodiesOf(ref: StarRef): string[] {
  if (ref.kind === 'object' || ref.kind === 'galaxy') return [];
  const m = systemModelFor(ref, app.starContext);
  return [...m.planets.map((p) => p.name), ...(m.solar ? [...MOONS, ...LITTLE_ONES].map((b) => b.name) : [])];
}

/** What is being looked at; undefined while on the way somewhere. */
function placeNow(): Place | null | undefined {
  let place: Place | null = selected && { ref: selected };
  if (app.local?.isOpen) {
    const v = app.local.visiting;
    if (!v || !app.openRef) return undefined;
    place = { ref: app.openRef, close: true, body: v.body, ground: v.ground, site: v.place };
  }
  return place;
}

/** The current place as a link hash; '' when nothing is selected, null while on the way somewhere. */
function placeHash(place = placeNow()): string | null {
  if (!place) return place === null ? '' : null;
  return placeToHash(place, starName(place.ref, app.starContext), app.systems);
}

/** everything a link or the log may need to find a place */
const loadPlaces = async (id: string): Promise<readonly SystemRecord[]> =>
  (await Promise.all([app.loadSystems(), app.loadNames().catch(() => {}), id.startsWith('g-') ? app.loadGalaxies() : null]))[0];

/** Opens the place a link names. One link at a time: a later one waits until the one before can be left, and then takes over. */
let links: Promise<void> = Promise.resolve();
let asked = 0;
function openLink(hash: string): Promise<void> {
  const mine = (opening = ++asked);
  return (links = links.then(() => (mine === opening ? followLink(hash, mine) : undefined)));
}
async function followLink(hash: string, mine: number): Promise<void> {
  const failed = (text: string): void => {
    tell(statusLine, text, 8000);
  };
  try {
    await Promise.all([app.ready, ready.over]);
    statusLine.textContent = 'Opening the link…';
    const systems = await loadPlaces(hash);
    if (mine !== opening) return;
    const place = placeFromHash(hash, systems, bodiesOf);
    const at = place && app.refPosition(place.ref);
    if (!place || !at || !Number.isFinite(at.x)) return failed('This link doesn’t lead anywhere on the map.');
    await toGalaxy();
    if (mine !== opening) return;
    select(place.ref);
    app.controls.setView(at, stopAt(place.ref), at.lengthSq() ? at.clone().normalize() : GC_DIR);
    if (place.close) await app.openSystem(place.ref, { planet: place.body });
    if (mine !== opening) return;
    if (place.site && worldOf(place.site) !== 'Earth') await (place.ground && place.site.includes('-at-') ? app.local?.standBeside(place.site) : app.local?.flyTo(place.site));
    else if (place.ground || place.site) await app.local?.land(false, place.site);
    statusLine.textContent = '';
  } catch (err) {
    console.error('could not open the link', err);
    failed('Couldn’t open this link. Reload the page to try again.');
  } finally {
    if (mine === opening) opening = 0;
  }
}
if (looksLikePlace(written)) void openLink(written);
window.addEventListener('hashchange', () => {
  const h = location.hash.slice(1);
  if (h === written) return;
  written = h;
  if (looksLikePlace(h)) void openLink(h);
});
setInterval(() => {
  const h = opening ? null : placeHash();
  if (app.local?.camControls) app.local.camControls.drift = tours.running ? 1.5 * DRIFT : 0;
  if (!opening) writeDown();
  // a named starting view stays in the address until something is selected
  if (h === null || h === written || (h === '' && !looksLikePlace(written))) return;
  written = h;
  location.replace(`${location.href.split('#')[0]}#${h}`);
}, 400);

// --- the log of places you've been ----------------------------------------------------------------
const log = new Logbook((() => {
  try {
    return localStorage;
  } catch {
    return null; // not allowed here
  }
})());
const logPanel = new LogPanel(document.getElementById('log') as HTMLElement, document.getElementById('log-open') as HTMLButtonElement, document.getElementById('note') as HTMLElement, log, {
  onGo: (v) => void goTo(v),
});
const useNames = (): void => setNames(log.all.filter((v) => v.own).map((v) => [keyOf(v), v.own]));
log.onChange = () => {
  useNames();
  if (selected) selectedMarker.set(app.refPosition(selected), markerName(selected));
  logPanel.refresh();
};
useNames();
void syncLog(log).catch((err) => console.warn('the log is only saved in this browser', err));

function describePlace(place: Place): Pick<Visit, 'name' | 'what' | 'invented'> {
  const star = starName(place.ref, app.starContext);
  const invented = place.ref.kind === 'gen';
  const site = place.site && worldPlace(place.site);
  if (site) return { name: site.name, what: siteWhat(site), invented: false };
  if (place.body) return { name: place.body, what: bodyWhat(place.body, place.ref, star), invented };
  if (place.ref.kind === 'object') return { name: star, what: OBJECT_KIND[objectById(place.ref.id)!.type], invented };
  if (place.ref.kind === 'galaxy') return { name: star, what: KIND_WORDS[app.galaxy(place.ref.id)!.kind], invented };
  return { name: star, what: `${invented ? 'Invented. ' : ''}${describeStar(place.ref, app.starContext).lead.replace(/\.$/, '')}`, invented };
}

/** Add the place you're at to the log, once you have really got there. */
let wroteDown = '';
function writeDown(): void {
  const place = placeNow();
  const hash = place ? placeHash(place) : place === null ? '' : null;
  if (hash === null) return;
  if (!place || !hash || !app.hygNames) {
    logPanel.here = wroteDown = '';
    return;
  }
  if (!place.close) {
    const at = app.refPosition(place.ref);
    if (app.controls.warp || !(app.camera.position.distanceTo(at) < 3 * stopAt(place.ref))) return;
  }
  if (hash === wroteDown) return;
  wroteDown = hash;
  const id = placeId(hash);
  const landedBefore = log.get(id)?.landed;
  logPanel.here = id;
  const isNew = log.arrive({ id, ...describePlace(place), landed: !!place.ground });
  if (isNew || (place.ground && !landedBefore)) logPanel.announce(log.get(id)!);
}

/** Go back to a place in the log. */
let going = 0;
async function goTo(v: Visit): Promise<void> {
  const mine = ++going;
  logPanel.toggle(false);
  let place: Place | null = null;
  const slow = setTimeout(() => hint(`Getting the way to ${v.own || v.name}…`, 20_000), 600);
  try {
    place = placeFromHash(v.id, await loadPlaces(v.id), bodiesOf);
  } catch (err) {
    console.error('could not load the way to a place in the log', err);
  }
  clearTimeout(slow);
  if (mine !== going) return;
  hint('');
  const at = place && app.refPosition(place.ref);
  if (!place || !at || !Number.isFinite(at.x)) return hint(`Couldn’t find the way to ${v.own || v.name}. Check your connection and try again.`, 6000);
  if (place.site) return visitPlace(place.site);
  await toGalaxy();
  if (mine !== going) return;
  select(place.ref);
  if (place.body) await openFrom(place.ref, place.body);
  else await flyTo(place.ref);
}

shareButton.addEventListener('click', async () => {
  const link = `${SHARE_URL}#${placeHash() || written}`.replace(/#$/, '');
  document.getElementById('share-link')?.remove();
  shareButton.blur();
  try {
    await navigator.clipboard.writeText(link);
    relabel(shareButton, 'Copied');
    setTimeout(() => relabel(shareButton, 'Copy link'), 1800);
  } catch {
    // copying is not allowed here: show the link so that it can be copied by hand
    const box = document.createElement('input');
    box.id = 'share-link';
    box.className = 'hud';
    box.readOnly = true;
    box.value = link;
    box.setAttribute('aria-label', 'Link to this place');
    box.addEventListener('blur', () => box.remove());
    document.body.append(box);
    box.select();
  }
});

// --- moving through time ------------------------------------------------------------------------
/** HYG stars that could come close to the Sun within the slider's range */
let passers: number[] | null = null;
function nearestStar(): string {
  const { hyg } = app;
  if (!hyg) return '';
  const v = new Vector3();
  passers ??= Array.from(hyg.absMagQ.keys()).filter((i) => i > 0 && v.fromArray(hyg.pos, i * 3).length() < 60);
  let best = -1;
  let least = Infinity;
  for (const i of passers) {
    const d = starAt(hyg.pos, hyg.vel, i, v).lengthSq();
    if (d < least) [best, least] = [i, d];
  }
  return `Closest star: ${called(starName({ kind: 'hyg', index: best }, app.starContext))}, about ${(Math.sqrt(least) * LY_PER_PC).toFixed(1)} light-years`;
}
const timePanel = new TimePanel(document.getElementById('time') as HTMLElement, document.getElementById('time-open') as HTMLButtonElement, SHAPES.map((s) => s.name), {
  load: () => app.loadMotion(),
  setTime(y) {
    app.setTime(y, selected);
    const at = selected && app.refPosition(selected);
    if (at) app.controls.target?.copy(at);
    selectedMarker.move(at);
    hoverMarker.set(null);
    hoverKey = '';
  },
  nearest: nearestStar,
  lookAt(shape) {
    const dir = app.constellations!.direction(shape);
    if (calm.matches) app.controls.setView(new Vector3(), HOME_DISTANCE, dir);
    else void app.controls.flyTo(new Vector3(), HOME_DISTANCE, app.camera.position.length() < 1 ? 1400 : 2600, dir);
  },
  changed(open) {
    if (app.constellations) app.constellations.shown = open;
    if (open) tours.stop(); // they share the foot of the page
  },
});

// --- guided tours -------------------------------------------------------------------------------
const DRIFT = 0.022;
const starNamed = (name: string): StarRef | null => {
  for (const [index, n] of app.hygNames ?? []) if (n.name === name) return { kind: 'hyg', index };
  return null;
};
/** Out of any close-up, into the galaxy. */
async function toGalaxy(): Promise<void> {
  if (!app.local?.isOpen) return;
  await app.local.settled();
  if (app.local.viewing === 'surface') {
    app.local.back();
    await app.local.settled();
  }
  await app.local.close();
}
/** Fly to a real place on the Earth, the Moon or Mars, from wherever you are. */
async function visitPlace(id: string): Promise<void> {
  if (tours.running) tours.stop();
  const world = worldOf(id);
  await app.ready;
  await app.loadNames();
  if (app.local?.isOpen) {
    await app.local.settled();
    if (app.local.surface.world === world) return app.local.flyTo(id);
  }
  const sol: StarRef = { kind: 'hyg', index: 0 };
  if (!(app.local?.isOpen && (await app.local.goToBody(world)))) {
    await toGalaxy();
    select(sol);
    await openFrom(sol, world === 'Moon' ? 'Earth' : world);
    if (world === 'Moon') {
      await app.local?.settled();
      await app.local?.goToBody(world);
    }
  }
  await app.local?.settled();
  await app.local?.flyTo(id);
}
async function visit({ place }: TourStop, wanted: () => boolean): Promise<void> {
  await app.loadNames();
  const sol: StarRef = { kind: 'hyg', index: 0 };
  if (place.kind === 'body' || place.kind === 'system') {
    const name = place.kind === 'body' ? place.name : '';
    if (!(app.local?.isOpen && (await app.local.goToBody(name)))) {
      await toGalaxy();
      if (!wanted()) return;
      select(sol);
      await openFrom(sol, name || undefined);
    }
    return;
  }
  await toGalaxy();
  if (!wanted()) return;
  const ref: StarRef | null = place.kind === 'star' ? starNamed(place.name) : place.kind === 'end' ? starNamed(place.star) : place.kind === 'galaxy' ? { kind: 'galaxy', id: place.id } : { kind: 'object', id: place.id };
  if (!ref) return;
  if (place.kind === 'galaxy') {
    await app.loadGalaxies();
    if (!wanted()) return;
    // nothing is marked: at these sizes the name in the bar is enough
    panel.hide();
    const g = app.galaxy(place.id)!;
    const at = new Vector3(...g.pos);
    if (!place.radii) return flyTo(ref);
    await app.controls.flyTo(at, place.radii * g.radiusPc, 5500, place.dir && new Vector3(...place.dir));
    return;
  }
  select(ref);
  if (place.kind === 'close') return openFrom(ref);
  if (place.kind === 'end') return watchEnd(ref, describeStar(ref, app.starContext));
  if (place.kind === 'through') {
    await through(ref, 24_000);
    return;
  }
  await flyTo(ref);
}
const tours: TourBar = new TourBar(document.getElementById('tour') as HTMLElement, document.getElementById('tour-open') as HTMLButtonElement, {
  visit,
  halt: () => app.controls.cancelFlight(),
  changed(on) {
    document.body.toggleAttribute('data-tour', on);
    if (on) {
      logPanel.toggle(false);
      timePanel.toggle(false);
    }
    showSelection();
  },
  listed: () => timePanel.toggle(false),
  watch: (id) => void watch(id),
  home: () => void toGalaxy().then(() => {
    panel.hide();
    return app.controls.flyTo(new Vector3(), HOME_DISTANCE, 5000, GC_DIR);
  }),
});
// whoever takes the controls wants to stay a while
const linger = (e: Event): void => {
  if (!tours.running || e.target instanceof HTMLInputElement) return;
  if (e.type === 'wheel' || /^Key[WASDJK]$/.test((e as KeyboardEvent).code)) tours.pause(true);
};
window.addEventListener('keydown', linger);
app.renderer.domElement.addEventListener('wheel', linger, { passive: true });

// --- game controllers ----------------------------------------------------------------------------
const aim = document.getElementById('aim') as HTMLElement;
let padUsed = 0;
/** Buttons on screen that the cross can step through. */
const onScreen = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>('.hole-dark button, #tour button, #log button, #info button, .planet-panel button, .planet-panel summary, .sys-ui button, #time button')].filter((b) => b.offsetParent !== null && !b.classList.contains('close') && !(b as HTMLButtonElement).disabled && b.checkVisibility());
let chosen: HTMLElement | null = null;
function choose(b: HTMLElement | null): void {
  chosen?.classList.remove('chosen');
  chosen = b;
  b?.classList.add('chosen');
  b?.scrollIntoView({ block: 'nearest' });
}
new Gamepads({
  found(id) {
    const [a, b, , y] = buttonNames(id);
    tell(statusLine, `Controller connected. ${a} selects, ${b} goes back, ${y} does the main thing, and the arrow buttons pick from the panels.`, 9000);
  },
  gone() {
    aim.hidden = true;
    choose(null);
    for (const c of [app.controls, app.local?.camControls]) if (c) Object.assign(c.pad, { x: 0, y: 0, up: 0, roll: 0, lookX: 0, lookY: 0, zoom: 0, boost: false });
  },
  use(p, dt) {
    const { local } = app;
    const view = local?.active ? local.viewing : 'galaxy';
    const touched = [...p.move, ...p.look, p.lt, p.rt].some((v) => v !== 0) || Array.from({ length: 16 }, (_, i) => i).some(p.hit);
    if (touched) padUsed = performance.now();
    if (tours.running && view === 'galaxy' && (p.move[0] || p.move[1])) tours.pause(true);
    if (view === 'surface') {
      if (!chosen) local!.surface.usePad(p, dt);
    }
    const c = local?.isOpen ? local.camControls : app.controls;
    if (c) {
      const open = view === 'galaxy';
      const still = view === 'surface';
      Object.assign(c.pad, still
        ? { x: 0, y: 0, up: 0, roll: 0, lookX: 0, lookY: 0, zoom: 0, boost: false }
        : { x: p.move[0], y: -p.move[1], up: 0, roll: (p.down(4) ? 1 : 0) - (p.down(5) ? 1 : 0), lookX: p.look[0], lookY: p.look[1], zoom: open ? -p.lt : p.rt - p.lt, boost: open && (p.rt > 0.3 || p.down(10)) });
    }
    // step through what is on screen
    if (chosen && (!chosen.isConnected || chosen.offsetParent === null)) choose(null);
    const step = (p.hit(13) || p.hit(15) ? 1 : 0) - (p.hit(12) || p.hit(14) ? 1 : 0);
    if (step) {
      const all = onScreen();
      const i = chosen ? all.indexOf(chosen) : step > 0 ? -1 : 0;
      if (all.length) choose(all[(i + step + all.length) % all.length]);
    }
    const pick = p.hit(0);
    if (pick && chosen) {
      const b = chosen;
      choose(null);
      b.click();
    } else if (pick && view === 'galaxy') {
      const ref = picker.pickAt(innerWidth / 2, innerHeight / 2);
      if (ref) select(ref);
    } else if (pick && view === 'system') local!.pickMiddle();
    if (p.hit(3) && view !== 'surface') onScreen().find((b) => b.classList.contains('primary'))?.click();
    if (p.hit(1)) {
      if (chosen) choose(null);
      else if (tours.running || !(document.getElementById('tour') as HTMLElement).hidden) tours.stop();
      else if (logPanel.open) logPanel.toggle(false);
      else if (local?.isOpen) local.back();
      else panel.hide();
    }
    if (p.hit(9)) tours.toggle();
    if (p.hit(8)) toggleMenus();
    aim.hidden = !(view === 'galaxy' || view === 'system') || photo.on || tours.running || performance.now() - padUsed > 6000;
  },
});

// --- photo mode --------------------------------------------------------------------------------
const photo = new PhotoMode({
  place: () => {
    const place = placeNow();
    if (!place) return 'Milky Way';
    const { name } = describePlace(place);
    return called(name, place.site && siteKey(place.site));
  },
  setLens: (k) => app.setLens(k),
  canBlur: () => app.onGround,
  setBlur: (k) => app.setBlur(k),
  take: (crop) => app.takePhoto(crop),
  async takeRaw(crop) {
    const { rgb, width, height, stops } = await app.takeRaw(crop);
    return { file: await encodeTiff(rgb, width, height), width, height, stops };
  },
  save: saveFile,
  changed: (on) => app.setPhoto(on),
});
// a click, not a drag, picks what is sharp
let pressed: [number, number] = [0, 0];
app.renderer.domElement.addEventListener('pointerdown', (e) => (pressed = [e.clientX, e.clientY]));
app.renderer.domElement.addEventListener('pointerup', (e) => {
  if (photo.on && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) < 5) app.focusAt(e.clientX / innerWidth, 1 - e.clientY / innerHeight);
});
document.getElementById('photo')!.addEventListener('click', (e) => {
  (e.currentTarget as HTMLElement).blur();
  photo.toggle();
});
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
  if (e.code === 'KeyP' && !e.repeat) photo.toggle();
  if (photo.on && (e.code === 'KeyH' || e.code === 'KeyL' || e.code === 'KeyT' || e.code === 'KeyG' || e.code === 'KeyX')) e.stopImmediatePropagation(); // no panels in the picture
  if (e.code === 'Escape' && photo.on) {
    e.stopImmediatePropagation();
    photo.toggle(false);
  }
}, true);

app.renderer.domElement.addEventListener('webglcontextlost', () => {
  const s = document.getElementById('status') as HTMLElement;
  s.textContent = 'The graphics card stopped drawing. Reload the page to continue.';
  s.classList.add('error');
});

const w = window as unknown as Record<string, unknown>;
w.app = app;
// for scripts/screenshot.mjs and manual checks
w.ui = { select, flyTo, panel, searchBox, picker, refKey, flyThrough, tours, watch };
