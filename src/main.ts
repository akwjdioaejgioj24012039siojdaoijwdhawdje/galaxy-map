import { Vector3 } from 'three';
import { App } from './render/scene';
import { equatorialToScene } from './core/coords';

const app = new App({
  canvas: document.getElementById('c') as HTMLCanvasElement,
  labels: document.getElementById('labels') as HTMLElement,
  status: document.getElementById('status') as HTMLElement,
});

// Named starting views (URL hash), also used by scripts/screenshot.mjs.
const ORION = new Vector3(...equatorialToScene(83.8, -1.2, 1));
const views: Record<string, () => void> = {
  orion: () => app.controls.setView(new Vector3(), 0.0001, ORION), // naked-eye sky from the Sun
  local: () => app.controls.setView(new Vector3(), 40, new Vector3(1, -0.4, 0.3)),
  bubble: () => app.controls.setView(new Vector3(), 2500, new Vector3(1, -0.5, 0.4)),
};
(views[location.hash.slice(1)] ?? views.local)();

(window as unknown as { app: App }).app = app;
