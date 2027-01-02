import { Raycaster, Vector2, type PerspectiveCamera, type Ray } from 'three';
import { absMagFromQ, type DecodedStars } from '../data/decode';
import type { OctreeLayer } from '../render/octreeLayer';
import type { SectorLayer } from '../render/sectorLayer';
import type { ObjectLayer } from '../render/objectLayer';
import type { SystemLayer } from '../render/systemLayer';
import type { GalaxyLayer } from '../render/galaxyLayer';
import { pickWorld } from '../render/andromeda';
import { pickHidden } from '../render/hiddenStars';
import { ConePick } from '../render/pickCone';
import { driftOf } from '../core/time';
import { DEFAULT_MAG_LIMIT, FALLBACK_ABS_MAG } from '../render/starMaterial';
import type { GenStar } from '../gen/sectors';
import type { StarRef } from './search';

/** Pick radius on screen, CSS px. */
export const PICK_PX = 8;

/** Half-angle (rad) of the pick cone for `px` pixels at a screen height of `screenH` px. */
export function pickAngle(fovDeg: number, screenH: number, px = PICK_PX): number {
  const f = (2 * Math.tan((fovDeg * Math.PI) / 360)) / Math.max(1, screenH);
  return Math.atan(px * f);
}

export interface PickSources {
  hyg: DecodedStars | null;
  gaia: OctreeLayer;
  generated: SectorLayer;
  systems: SystemLayer | null;
  objects?: ObjectLayer | null;
  galaxies?: GalaxyLayer | null;
  /** outside the Milky Way only galaxies can be picked */
  outside?: boolean;
}

/** HYG star in the cone that is drawn visibly (apparent mag <= the HYG magLimit), brightest first. */
export function pickHyg(stars: DecodedStars, ray: Ray, maxAngle: number): { index: number; mag: number } | null {
  const cone = new ConePick(ray, maxAngle);
  const { pos, absMagQ, vel } = stars;
  let best = -1;
  for (let i = 0, n = absMagQ.length; i < n; i++) {
    const M = absMagFromQ(absMagQ[i]) ?? FALLBACK_ABS_MAG;
    if (cone.offer(pos[i * 3] + driftOf(vel, i * 3), pos[i * 3 + 1] + driftOf(vel, i * 3 + 1), pos[i * 3 + 2] + driftOf(vel, i * 3 + 2), M, DEFAULT_MAG_LIMIT)) best = i;
  }
  return best >= 0 ? { index: best, mag: cone.bestMag } : null;
}

/** The star under the ray across all layers: an exoplanet-host marker if one is in the cone (markers are
 *  explicit UI targets), else the visible star that looks brightest (HYG, Gaia, generated). */
export function pickStar(src: PickSources, ray: Ray, maxAngle: number): StarRef | null {
  if (src.outside) {
    // the two stars in Andromeda have a mark that is bigger than a star
    const star = pickWorld(ray, maxAngle * 2.4);
    if (star) return { kind: 'gen', star };
    const hidden = pickHidden(ray, maxAngle, new ConePick(ray, maxAngle));
    if (hidden) return { kind: 'gen', star: hidden.star };
    const g = src.galaxies?.pick(ray, maxAngle * 1.3);
    return g ? { kind: 'galaxy', id: g.id } : null;
  }
  const cone = new ConePick(ray, maxAngle);
  const secret = pickHidden(ray, maxAngle, cone);
  if (secret?.marked) return { kind: 'gen', star: secret.star };
  // the marks of objects are bigger than a star
  const object = src.objects?.pick(ray, maxAngle * 1.6);
  if (object) return { kind: 'object', id: object.id };
  const sys = src.systems?.pick(ray, maxAngle) ?? -1;
  if (sys >= 0) return { kind: 'system', index: sys };
  let best: StarRef | null = secret && { kind: 'gen', star: secret.star };
  let bestMag = cone.bestMag;
  if (src.hyg) {
    const h = pickHyg(src.hyg, ray, maxAngle);
    if (h && h.mag < bestMag) {
      best = { kind: 'hyg', index: h.index };
      bestMag = h.mag;
    }
  }
  const g = src.gaia.pick(ray, maxAngle);
  if (g && g.mag < bestMag) {
    const node = src.gaia.getNode(g.nodeId)!;
    const i = g.index;
    best = {
      kind: 'gaia',
      id: '', // looked up when it is selected
      node: g.nodeId,
      index: i,
      pos: [node.pos[i * 3], node.pos[i * 3 + 1], node.pos[i * 3 + 2]],
      absMagQ: node.absMagQ[i],
      bpRpQ: node.bpRpQ[i],
    };
    bestMag = g.mag;
  }
  const s = src.generated.pick(ray, maxAngle);
  if (s && s.mag < bestMag) best = { kind: 'gen', star: s.star };
  if (best) return best;
  // from in here only the brightest galaxies stand out
  const other = src.galaxies?.pick(ray, maxAngle, 9);
  return other && other.id !== 'milky-way' ? { kind: 'galaxy', id: other.id } : null;
}

export interface PickerHandlers {
  /** pointer over a star (or null), with client coordinates for the label */
  onHover(ref: StarRef | null, x: number, y: number): void;
  onSelect(ref: StarRef): void;
  /** a click on empty space */
  onNothing?(): void;
}

/** Hover (once per animation frame, not while dragging) and click (a press that did not drag) picking. */
export class Picker {
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private hoverQueued = false;
  private lastX = 0;
  private lastY = 0;
  private downX = NaN;
  private downY = NaN;

  constructor(
    private readonly dom: HTMLElement,
    private readonly camera: PerspectiveCamera,
    private readonly sources: () => PickSources,
    private readonly handlers: PickerHandlers,
  ) {
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerleave', this.onLeave);
    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointerup', this.onUp);
  }

  /** Pick at client coordinates. */
  pickAt(clientX: number, clientY: number): StarRef | null {
    const r = this.aim(clientX, clientY);
    return r && pickStar(this.sources(), this.raycaster.ray, pickAngle(this.camera.fov, r.height));
  }

  /** The star in Andromeda that is pointed at; `any`: or else the one nearest to where is pointed. */
  worldAt(clientX: number, clientY: number, any: boolean): GenStar | null {
    const r = this.aim(clientX, clientY);
    return r && pickWorld(this.raycaster.ray, any ? Math.PI : pickAngle(this.camera.fov, r.height, 40));
  }

  private aim(clientX: number, clientY: number): DOMRect | null {
    const r = this.dom.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return r;
  }

  private readonly onMove = (e: PointerEvent): void => {
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (e.buttons !== 0) {
      this.handlers.onHover(null, 0, 0);
      return;
    }
    if (this.hoverQueued) return;
    this.hoverQueued = true;
    requestAnimationFrame(() => {
      this.hoverQueued = false;
      this.handlers.onHover(this.pickAt(this.lastX, this.lastY), this.lastX, this.lastY);
    });
  };

  private readonly onLeave = (): void => this.handlers.onHover(null, 0, 0);

  private readonly onDown = (e: PointerEvent): void => {
    this.downX = e.clientX;
    this.downY = e.clientY;
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.button !== 0 || !(Math.hypot(e.clientX - this.downX, e.clientY - this.downY) <= 4)) return;
    const ref = this.pickAt(e.clientX, e.clientY);
    if (ref) this.handlers.onSelect(ref);
    else this.handlers.onNothing?.();
  };
}
