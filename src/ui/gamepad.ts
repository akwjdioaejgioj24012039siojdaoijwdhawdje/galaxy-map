/** What a game controller is doing. Sticks -1..1 (right and down are plus, as controllers report them), triggers 0..1. */
export interface PadState {
  move: [number, number];
  look: [number, number];
  lt: number;
  rt: number;
  /** 0 A/cross, 1 B/circle, 2 X/square, 3 Y/triangle, 4 LB, 5 RB, 8 View/Share, 9 Menu/Options, 10 left stick, 11 right stick, 12-15 up down left right */
  down: (i: number) => boolean;
  /** pressed since the last look */
  hit: (i: number) => boolean;
}

/** A stick's rest is never quite 0; past that, small pushes stay small. */
export function stick(x: number, y: number): [number, number] {
  const r = Math.hypot(x, y);
  if (!(r > 0.16)) return [0, 0];
  const v = Math.min(1, (r - 0.16) / 0.8) ** 1.7;
  return [(x / r) * v, (y / r) * v];
}

interface PadLike {
  readonly axes: readonly number[];
  readonly buttons: readonly { pressed: boolean; value: number }[];
}

export function readPad(p: PadLike, before: ReadonlySet<number>): PadState {
  const down = (i: number): boolean => !!p.buttons[i]?.pressed;
  const trigger = (i: number): number => {
    const v = p.buttons[i]?.value ?? 0;
    return v < 0.06 ? 0 : v;
  };
  return { move: stick(p.axes[0] ?? 0, p.axes[1] ?? 0), look: stick(p.axes[2] ?? 0, p.axes[3] ?? 0), lt: trigger(6), rt: trigger(7), down, hit: (i) => down(i) && !before.has(i) };
}

/** Xbox, PlayStation and other controllers. `use` is called every frame while one is plugged in and has been touched. */
export class Gamepads {
  private before = new Set<number>();
  private known = '';
  private blocked = false;

  constructor(private readonly on: { use(s: PadState, dt: number): void; found(name: string): void; gone(): void }) {
    let last = performance.now();
    const loop = (t: number): void => {
      const dt = Math.min(0.1, Math.max(0, (t - last) / 1000));
      last = t;
      this.look(dt);
      if (!this.blocked) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private look(dt: number): void {
    let pads: (Gamepad | null)[];
    try {
      pads = navigator.getGamepads ? [...navigator.getGamepads()] : [];
    } catch {
      this.blocked = true; // the page it is shown in doesn't allow controllers
      return;
    }
    const all = pads.filter((p): p is Gamepad => !!p?.connected);
    const p = all.find((x) => x.mapping === 'standard') ?? all[0];
    if (!p) {
      if (this.known) {
        this.known = '';
        this.before.clear();
        this.on.gone();
      }
      return;
    }
    if (p.id !== this.known) {
      this.known = p.id;
      this.on.found(p.id);
    }
    const state = readPad(p, this.before);
    const now = new Set(p.buttons.flatMap((b, i) => (b.pressed ? [i] : [])));
    this.on.use(state, dt);
    this.before = now;
  }
}

/** The names of the four round buttons on this controller. */
export const buttonNames = (id: string): [string, string, string, string] => (/054c|playstation|dualshock|dualsense|^wireless controller/i.test(id) ? ['cross', 'circle', 'square', 'triangle'] : ['A', 'B', 'X', 'Y']);
