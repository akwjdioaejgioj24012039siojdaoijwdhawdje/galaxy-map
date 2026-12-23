import { el } from './plain';

/** Part of the screen, in CSS pixels. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FRAMES = { Full: 0, Wide: 21 / 9, '16:9': 16 / 9, Square: 1, Tall: 9 / 16 } as const;
export type FrameName = keyof typeof FRAMES;

/** The largest part of a w × h screen with these proportions, in its middle. */
export function cropFor(frame: FrameName, w: number, h: number): Crop {
  const a = FRAMES[frame];
  if (!a) return { x: 0, y: 0, w, h };
  const cw = Math.min(w, h * a);
  const ch = cw / a;
  return { x: (w - cw) / 2, y: (h - ch) / 2, w: cw, h: ch };
}

/** What a picture can be saved as. Raw is for editing: 16 bits per colour, without the finishing touches. */
export const ENDINGS = { JPG: '.jpg', PNG: '.png', Raw: ' raw.tif' } as const;
export type FileType = keyof typeof ENDINGS;

/** A name that every computer accepts as a file name. */
export function fileName(place: string, type: FileType = 'JPG'): string {
  const clean = place.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80);
  return `${clean || 'Milky Way'}${ENDINGS[type]}`;
}

export interface PhotoHost {
  /** what is in the picture, e.g. a planet's name */
  place(): string;
  /** 1 is the usual view, 2 brings everything twice as near */
  setLens(k: number): void;
  /** whether the background can be blurred here */
  canBlur(): boolean;
  /** 0..1 */
  setBlur(k: number): void;
  /** the picture inside `crop`, larger than the screen */
  take(crop: Crop): Promise<HTMLCanvasElement>;
  /** the same as a file for editing, and by how many stops it is darker than the screen */
  takeRaw(crop: Crop): Promise<{ file: Blob; width: number; height: number; stops: number }>;
  save(name: string, data: Blob): Promise<boolean>;
  changed(on: boolean): void;
}

/** Photo mode: nothing on screen but the view and a small bar. */
export class PhotoMode {
  on = false;
  private frame: FrameName = 'Full';
  private type: FileType = 'JPG';
  private readonly bar = el('div', 'photo-bar');
  private readonly mask = el('div', 'photo-frame');
  private readonly say = el('span', 'photo-say');
  private readonly lens = document.createElement('input');
  private readonly blur = document.createElement('input');
  private readonly blurRow = el('label', 'photo-zoom');
  private readonly caption = document.createElement('input');
  private readonly shoot = el('button', 'primary', 'Save picture') as HTMLButtonElement;
  private hadMenus: string | undefined;

  constructor(private readonly host: PhotoHost) {
    this.bar.hidden = this.mask.hidden = true;
    const frames = choice('Shape of the picture', Object.keys(FRAMES) as FrameName[], this.frame, (name) => {
      this.frame = name;
      this.layOut();
    });
    const types = choice('Kind of file', Object.keys(ENDINGS) as FileType[], this.type, (type) => {
      this.type = type;
      this.caption.disabled = type === 'Raw';
      this.say.textContent = type === 'Raw' ? 'For editing: 16-bit TIFF without the glow and colour changes' : '';
    });
    Object.assign(this.lens, { type: 'range', min: '-0.4', max: '1.6', step: '0.01', value: '0' });
    this.lens.addEventListener('input', () => this.host.setLens(Math.exp(Number(this.lens.value))));
    const zoom = el('label', 'photo-zoom');
    zoom.append(el('span', '', 'Zoom'), this.lens);
    Object.assign(this.blur, { type: 'range', min: '0', max: '1', step: '0.01', value: '0' });
    this.blur.addEventListener('input', () => {
      this.host.setBlur(Number(this.blur.value));
      this.say.textContent = Number(this.blur.value) > 0 ? 'Click what should be sharp' : '';
    });
    this.blurRow.append(el('span', '', 'Background blur'), this.blur);
    this.caption.type = 'checkbox';
    const name = el('label', 'photo-name');
    name.append(this.caption, el('span', '', 'Write the name on it'));
    this.shoot.addEventListener('click', () => void this.save());
    const done = el('button', '', 'Done');
    done.addEventListener('click', () => this.toggle(false));
    const end = el('div', 'actions');
    end.append(this.shoot, done);
    this.bar.append(frames, zoom, this.blurRow, name, types, end, this.say);
    document.body.append(this.mask, this.bar);
    window.addEventListener('resize', () => this.on && this.layOut());
  }

  toggle(on = !this.on): void {
    if (on === this.on) return;
    this.on = on;
    const { dataset } = document.body;
    if (on) {
      this.hadMenus = dataset.menus;
      dataset.menus = 'off';
      dataset.photo = 'on';
      this.lens.value = this.blur.value = '0';
      this.blurRow.hidden = !this.host.canBlur();
      this.say.textContent = '';
    } else {
      dataset.menus = this.hadMenus ?? '';
      delete dataset.photo;
      this.host.setLens(1);
      this.host.setBlur(0);
    }
    this.bar.hidden = this.mask.hidden = !on;
    if (on) this.layOut();
    this.host.changed(on);
  }

  private layOut(): void {
    const c = cropFor(this.frame, innerWidth, innerHeight);
    Object.assign(this.mask.style, { left: `${c.x}px`, top: `${c.y}px`, width: `${c.w}px`, height: `${c.h}px` });
    this.mask.hidden = this.frame === 'Full';
  }

  async save(): Promise<void> {
    if (this.shoot.disabled) return;
    this.shoot.disabled = true;
    this.say.textContent = '';
    try {
      const place = this.host.place();
      const crop = cropFor(this.frame, innerWidth, innerHeight);
      const { type } = this;
      if (type === 'Raw') {
        const { file, width, height, stops } = await this.host.takeRaw(crop);
        const darker = stops ? `. It looks dark so that the brightest parts keep their detail: raise the exposure by ${stops}` : '';
        if (await this.host.save(fileName(place, type), file)) this.say.textContent = `Saved, ${width} × ${height} pixels${darker}`;
        return;
      }
      const c = await this.host.take(crop);
      if (this.caption.checked) await write(c, place);
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, type === 'PNG' ? 'image/png' : 'image/jpeg', 0.94));
      if (!blob) throw new Error('the picture came out empty');
      if (await this.host.save(fileName(place, type), blob)) this.say.textContent = `Saved, ${c.width} × ${c.height} pixels`;
    } catch (err) {
      console.error('could not save the picture', err);
      this.say.textContent = 'The picture couldn’t be saved. Try again.';
    } finally {
      this.shoot.disabled = false;
    }
  }
}

/** A row of buttons of which one is on. */
function choice<T extends string>(label: string, all: T[], now: T, set: (v: T) => void): HTMLElement {
  const row = el('div', 'choice');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', label);
  for (const name of all) {
    const item = el('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = label;
    input.checked = name === now;
    input.addEventListener('change', () => {
      set(name);
      input.blur();
    });
    item.append(input, el('span', '', name));
    row.append(item);
  }
  return row;
}

/** The name in the lower left corner. */
async function write(c: HTMLCanvasElement, text: string): Promise<void> {
  const g = c.getContext('2d')!;
  const size = Math.max(18, Math.min(c.width, c.height) * 0.032);
  const font = `600 ${size}px "Atkinson Hyperlegible Next Variable", sans-serif`;
  await document.fonts.load(font).catch(() => {});
  g.font = font;
  g.fillStyle = '#fff';
  g.shadowColor = 'rgba(0, 0, 0, 0.7)';
  g.shadowBlur = size * 0.5;
  g.fillText(text, size * 1.3, c.height - size * 1.3, c.width - size * 2.6);
}
