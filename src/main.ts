import { Vector3 } from 'three';
import { App } from './render/scene';
import { equatorialToScene, GALACTIC_CENTER_SCENE } from './core/coords';
import { describeStar, InfoPanel, starName } from './ui/infoPanel';
import { Picker } from './ui/picking';
import { refKey, SearchBox, type StarRef } from './ui/search';
import { generateSector } from './gen/sectors';
import { generatePlanets } from './gen/planets';
import { classifyPlanet } from './core/planetClass';
import { legendCounts, showIntroHint, startFpsCounter } from './ui/hud';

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
startFpsCounter(document.getElementById('fps') as HTMLElement);
// the error itself is shown in the HUD status line by App
app.ready.catch(() => {});

// Named starting views (URL hash), also used by scripts/screenshot.mjs.
const GC_DIR = new Vector3(...GALACTIC_CENTER_SCENE).normalize();
/** Orbit distance of the start view: just behind the Sun (pc), so the sky looks as from the Solar System. */
const HOME_DISTANCE = 0.0001;
const ORION = new Vector3(...equatorialToScene(83.8, -1.2, 1));
const views: Record<string, () => void> = {
  // default: at the Sun, looking toward the Galactic Centre (Sagittarius)
  home: () => app.controls.setView(new Vector3(), HOME_DISTANCE, GC_DIR),
  orion: () => app.controls.setView(new Vector3(), 0.0001, ORION), // naked-eye sky from the Sun
  local: () => app.controls.setView(new Vector3(), 40, new Vector3(1, -0.4, 0.3)),
  bubble: () => app.controls.setView(new Vector3(), 2500, new Vector3(1, -0.5, 0.4)),
  // whole Milky Way from ~45 kpc, high above the disc on the Sun's side, looking at the Galactic Centre
  galaxy: () => app.controls.setView(new Vector3(...GALACTIC_CENTER_SCENE), 45000, new Vector3(0.45, -0.85, -0.25)),
  // in the disc ~3.4 kpc from the Sun (generated sectors around), looking toward the Galactic Centre
  outer: () => app.controls.setView(new Vector3(3500, 0, 0), 150, new Vector3(1, -0.12, 0.3)),
};
const startView = location.hash.slice(1);
(Object.hasOwn(views, startView) ? views[startView] : views.home)();
if (!startView || startView === 'home') {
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
};
const viewName = location.hash.slice(1);
(Object.hasOwn(localViews, viewName) ? localViews[viewName]() : Promise.resolve()).catch((err) => console.error('could not open view', err));

/** Orbit distance when arriving at a star (pc, ~10,000 AU: the star bright in front, neighbours around). */
const ARRIVAL_PC = 0.05;

// --- selection: info panel, fly-to, highlight -------------------------------------------------
let selected: StarRef | null = null;

const panel = new InfoPanel(document.getElementById('info') as HTMLElement, {
  onFly: (ref) => void flyTo(ref),
  onOpenSystem: (ref) => void app.openSystem(ref),
  onClose: () => {
    selected = null;
    showSelection();
  },
});

function showSelection(): void {
  app.generated.highlight(selected?.kind === 'gen' ? selected.star : null);
  app.systemLayer?.setSelected(selected?.kind === 'system' ? selected.index : -1);
}

function select(ref: StarRef): void {
  selected = ref;
  panel.show(ref, describeStar(ref, app.starContext));
  showSelection();
}

function flyTo(ref: StarRef): Promise<void> {
  const p = app.refPosition(ref);
  if (![p.x, p.y, p.z].every(Number.isFinite)) return Promise.resolve();
  return app.controls.flyTo(p, ARRIVAL_PC);
}

// planets of HYG stars come from systems.json: refresh the panel once it is loaded
app.onSystemsLoaded = () => {
  if (selected) select(selected);
};

// --- picking --------------------------------------------------------------------------------
const hoverEl = document.getElementById('hover') as HTMLElement;
const picker = new Picker(
  app.renderer.domElement,
  app.camera,
  // faded-out real stars (far views) are not pickable
  () => ({ hyg: app.hygPoints?.visible === false ? null : app.hyg, gaia: app.gaia, generated: app.generated, systems: app.systemLayer }),
  {
    onHover(ref, x, y) {
      // the ring follows the hovered generated star, else the selected one (also when moving to a real star)
      app.generated.highlight(ref?.kind === 'gen' && !app.local?.isOpen ? ref.star : selected?.kind === 'gen' ? selected.star : null);
      if (!ref || app.local?.isOpen) {
        hoverEl.hidden = true;
        return;
      }
      hoverEl.textContent = starName(ref, app.starContext);
      hoverEl.className = ref.kind === 'gen' ? 'hud gen' : 'hud';
      hoverEl.style.transform = `translate(${x + 14}px, ${y + 10}px)`;
      hoverEl.hidden = false;
    },
    onSelect: (ref) => {
      if (!app.local?.isOpen) select(ref);
    },
  },
);

// --- search ---------------------------------------------------------------------------------
const searchBox = new SearchBox(document.getElementById('search') as HTMLInputElement, {
  index: () => app.searchIndex,
  findGaia: (id) => app.findGaia(id),
  onChoose(r) {
    select(r.ref);
    void flyTo(r.ref);
  },
});
app.onSearchReady = () => {
  if (document.activeElement === document.getElementById('search')) searchBox.update();
};

window.addEventListener('keydown', (e) => {
  // in the system/planet view Escape goes back (handled there)
  if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement) && !app.local?.isOpen) panel.hide();
});

const w = window as unknown as Record<string, unknown>;
w.app = app;
// for scripts/screenshot.mjs and manual checks
w.ui = { select, flyTo, panel, searchBox, picker, refKey };
