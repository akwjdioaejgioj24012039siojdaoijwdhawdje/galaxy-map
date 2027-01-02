/** The screen at the start, while everything a first flight needs is made ready. */
export class GetReady {
  private readonly bar: HTMLElement;
  private readonly what: HTMLElement;
  private readonly fill: HTMLElement;
  private shown = 0;
  private going = true;
  private readonly done: Promise<void>;
  private finish!: () => void;

  constructor(private readonly root: HTMLElement) {
    this.bar = root.querySelector('[role=progressbar]')!;
    this.fill = this.bar.firstElementChild as HTMLElement;
    this.what = root.querySelector('p')!;
    this.done = new Promise((r) => (this.finish = r));
    root.querySelector('button')!.addEventListener('click', () => this.end());
  }

  /** still wanted: nobody has pressed "Start now" */
  readonly wanted = (): boolean => this.going;
  /** It never goes back. `share`: 0..1 */
  readonly tell = (share: number, what: string): void => {
    if (!this.going) return;
    this.shown = Math.max(this.shown, Math.min(1, share));
    this.fill.style.transform = `scaleX(${this.shown.toFixed(3)})`;
    this.bar.setAttribute('aria-valuenow', String(Math.round(this.shown * 100)));
    if (what && this.what.textContent !== what) this.what.textContent = what;
  };
  end(): void {
    if (!this.going) return;
    this.going = false;
    this.root.dataset.gone = '';
    setTimeout(() => this.root.remove(), 700);
    this.finish();
  }
  /** When the screen is gone. */
  get over(): Promise<void> {
    return this.done;
  }
}
