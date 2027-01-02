import { relabel } from './plain';
import { mulberry32 } from '../gen/rng';

/** What the map is doing right now, as far as sound goes. */
export interface Scene {
  /** 0..1: engine load in free flight */
  drive: number;
  /** 0..1: jump between stars */
  warp: number;
  /** 0..1: air on the ground being stood on (wind) */
  wind: number;
  /** 0..1: rain on the ground being stood on */
  rain: number;
  /** the place decides the mood of the music */
  view: 'galaxy' | 'system' | 'ground' | 'hole';
  /** a note that is held: pitch (Hz) and loudness 0..1 */
  tone?: { hz: number; gain: number } | null;
  /** 0..1: a big rocket */
  roar?: number;
}

/** What can be heard in a space battle. */
export type FightNoise = 'shot' | 'foe' | 'hit' | 'shield' | 'rocket' | 'burst' | 'boom' | 'alarm';

/** Chords as semitones above A1 (55 Hz): open, slow and never in a hurry. */
const MOODS: Record<Scene['view'], number[][]> = {
  galaxy: [[0, 7, 14, 19, 23], [-4, 8, 15, 19, 24], [3, 10, 14, 19, 22], [-2, 10, 14, 17, 24]],
  system: [[5, 12, 16, 19, 24], [0, 7, 16, 19, 23], [2, 9, 17, 21, 24], [-3, 9, 16, 19, 24]],
  ground: [[0, 7, 12, 15, 22], [-4, 3, 12, 15, 19], [-2, 5, 12, 17, 20], [-5, 7, 11, 14, 19]],
  hole: [[0, 1, 7, 13, 18], [-1, 6, 12, 13, 19]],
};
const CHORD_S = 15;
const hz = (semi: number): number => 55 * 2 ** (semi / 12);

function noise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = b.getChannelData(0);
  const r = mulberry32(77);
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
  return b;
}

/** A large, soft hall. */
function hall(ctx: BaseAudioContext, seconds = 5): AudioBuffer {
  const n = Math.round(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    const r = mulberry32(900 + c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      // the highs die first
      low += (r() * 2 - 1 - low) * (0.5 - 0.44 * t);
      d[i] = low * (1 - t) ** 3 * Math.min(1, i / 900);
    }
  }
  return b;
}

/** Every sound is made here, from oscillators and noise: there are no recordings to download. */
export class Synth {
  readonly out: GainNode;
  private readonly music: GainNode;
  private readonly wet: ConvolverNode;
  private readonly noise: AudioBuffer;
  private readonly engine: { gain: GainNode; tone: BiquadFilterNode; oscs: OscillatorNode[] };
  private readonly rush: { gain: GainNode; band: BiquadFilterNode; whine: OscillatorNode; whineGain: GainNode };
  private readonly wind: { gain: GainNode; band: BiquadFilterNode };
  private readonly rain: GainNode;
  private readonly held: { gain: GainNode; oscs: OscillatorNode[] };
  private nextChord = 0;
  private chord = 0;
  private wasWarping = false;
  private readonly rand = mulberry32((Math.random() * 2 ** 31) | 0);

  constructor(private readonly ctx: BaseAudioContext) {
    const { currentTime: t } = ctx;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 8;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(limit).connect(ctx.destination);
    this.noise = noise(ctx, 4);
    this.wet = ctx.createConvolver();
    this.wet.buffer = hall(ctx);
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.9;
    this.wet.connect(wetGain).connect(this.out);
    this.music = ctx.createGain();
    this.music.gain.value = 0.5;
    this.music.connect(this.out);
    this.music.connect(this.wet);

    // engine: three slightly different low notes beating against each other, and some rumble
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 120;
    tone.Q.value = 2;
    const oscs = [41, 41.6, 82.7].map((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = i === 2 ? 0.16 : 0.3;
      o.connect(g).connect(tone);
      o.start(t);
      return o;
    });
    const rumble = this.loop(0.6);
    rumble.connect(tone);
    tone.connect(engineGain).connect(this.out);
    this.engine = { gain: engineGain, tone, oscs };

    // jump: air rushing past, and a rising whine
    const rushGain = ctx.createGain();
    rushGain.gain.value = 0;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 200;
    band.Q.value = 0.8;
    this.loop(1).connect(band);
    band.connect(rushGain);
    rushGain.connect(this.out);
    rushGain.connect(this.wet);
    const whine = ctx.createOscillator();
    whine.type = 'triangle';
    whine.frequency.value = 70;
    const whineGain = ctx.createGain();
    whineGain.gain.value = 0;
    whine.connect(whineGain);
    whineGain.connect(this.out);
    whineGain.connect(this.wet);
    whine.start(t);
    this.rush = { gain: rushGain, band, whine, whineGain };

    // wind on worlds with air: noise through a narrow band that wanders
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    const windBand = ctx.createBiquadFilter();
    windBand.type = 'bandpass';
    windBand.frequency.value = 340;
    windBand.Q.value = 1.6;
    this.loop(0.83).connect(windBand);
    windBand.connect(windGain).connect(this.out);
    this.wind = { gain: windGain, band: windBand };

    // a held note, with a little of the octave above so that small speakers have something to play
    const heldGain = ctx.createGain();
    heldGain.gain.value = 0;
    const heldOscs = [1, 2].map((k) => {
      const o = ctx.createOscillator();
      o.type = k === 1 ? 'triangle' : 'sine';
      o.frequency.value = 40 * k;
      const g = ctx.createGain();
      g.gain.value = k === 1 ? 0.7 : 0.3;
      o.connect(g).connect(heldGain);
      o.start(t);
      return o;
    });
    heldGain.connect(this.out);
    heldGain.connect(this.wet);
    this.held = { gain: heldGain, oscs: heldOscs };

    // rain: the soft upper part of noise
    this.rain = ctx.createGain();
    this.rain.gain.value = 0;
    const patter = ctx.createBiquadFilter();
    patter.type = 'highpass';
    patter.frequency.value = 900;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 5200;
    this.loop(1.1).connect(patter).connect(dull).connect(this.rain).connect(this.out);
  }

  private loop(rate: number): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(this.ctx.currentTime);
    return s;
  }

  /** Call often. */
  update(s: Scene, now = this.ctx.currentTime): void {
    const { engine: e, rush, wind } = this;
    this.roar(s.roar ?? 0);
    const load = Math.max(s.drive, s.warp * 0.9);
    e.gain.gain.setTargetAtTime(0.32 * load, now, 0.12);
    e.tone.frequency.setTargetAtTime(90 + 420 * load * load, now, 0.15);
    e.oscs.forEach((o, i) => o.frequency.setTargetAtTime([41, 41.6, 82.7][i] * (1 + 0.7 * load), now, 0.2));
    rush.gain.gain.setTargetAtTime(0.42 * s.warp * s.warp, now, 0.08);
    rush.band.frequency.setTargetAtTime(160 + 1500 * s.warp * s.warp, now, 0.12);
    rush.whine.frequency.setTargetAtTime(70 * 2 ** (2.2 * s.warp), now, 0.18);
    rush.whineGain.gain.setTargetAtTime(0.07 * s.warp, now, 0.1);
    const gust = 0.6 + 0.4 * Math.sin(now * 0.31) * Math.sin(now * 0.113 + 1);
    wind.gain.gain.setTargetAtTime(0.5 * s.wind * gust, now, 0.7);
    wind.band.frequency.setTargetAtTime(220 + 330 * gust, now, 0.7);
    this.rain.gain.setTargetAtTime(0.16 * s.rain, now, 0.8);
    this.held.gain.gain.setTargetAtTime(0.42 * (s.tone?.gain ?? 0), now, 0.03);
    if (s.tone) this.held.oscs.forEach((o, i) => o.frequency.setTargetAtTime(s.tone!.hz * (i + 1), now, 0.025));
    if (s.warp > 0.5) this.wasWarping = true;
    else if (this.wasWarping && s.warp < 0.25) {
      this.wasWarping = false;
      this.boom(now);
    }
    while (this.nextChord < now + 1) {
      this.playChord(MOODS[s.view], Math.max(now, this.nextChord));
      this.nextChord = Math.max(now, this.nextChord) + CHORD_S;
    }
  }

  /** The place changed: let the mood change soon, not a whole chord later. */
  changeMood(): void {
    this.nextChord = Math.min(this.nextChord, this.ctx.currentTime + 2.5);
  }

  private playChord(chords: number[][], at: number): void {
    const { ctx } = this;
    const notes = chords[this.chord++ % chords.length];
    const soft = ctx.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.setValueAtTime(260, at);
    soft.frequency.linearRampToValueAtTime(900, at + CHORD_S * 0.5);
    soft.frequency.linearRampToValueAtTime(240, at + CHORD_S * 1.4);
    soft.connect(this.music);
    notes.forEach((semi, i) => {
      for (const detune of [-7, 6]) {
        const o = ctx.createOscillator();
        o.type = i ? 'sawtooth' : 'triangle';
        o.frequency.value = hz(semi);
        o.detune.value = detune + (this.rand() - 0.5) * 5;
        const g = ctx.createGain();
        const top = (i ? 0.045 : 0.17) * (0.8 + 0.4 * this.rand());
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(top, at + 4 + i * 0.8);
        g.gain.setValueAtTime(top, at + CHORD_S * 0.8);
        g.gain.linearRampToValueAtTime(0, at + CHORD_S * 1.45);
        o.connect(g).connect(soft);
        o.start(at);
        o.stop(at + CHORD_S * 1.5);
      }
    });
    // a few far-off bells from the same chord
    for (let i = 0, n = 2 + Math.floor(this.rand() * 4); i < n; i++) {
      const semi = notes[1 + Math.floor(this.rand() * (notes.length - 1))] + (this.rand() < 0.6 ? 24 : 36);
      this.bell(hz(semi), at + 2 + this.rand() * (CHORD_S - 3), 0.05 + 0.05 * this.rand());
    }
  }

  private bell(f: number, at: number, loud: number): void {
    const { ctx } = this;
    for (const [ratio, part, length] of [[1, 1, 3.2], [2.76, 0.22, 1.3], [5.4, 0.07, 0.5]]) {
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(loud * part, at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, at + length);
      o.connect(g).connect(this.wet);
      o.start(at);
      o.stop(at + length + 0.05);
    }
  }

  /** Dropping out of a jump. */
  private boom(at: number): void {
    const { ctx } = this;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(120, at);
    o.frequency.exponentialRampToValueAtTime(30, at + 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.55, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 1.6);
    o.connect(g);
    g.connect(this.out);
    g.connect(this.wet);
    o.start(at);
    o.stop(at + 1.7);
  }

  /** A long, low roll, `wait` seconds from now; far-off thunder is duller. */
  private ray: { gain: GainNode; oscs: OscillatorNode[]; hiss: AudioBufferSourceNode } | null = null;
  /** The big laser: a rising whine while it charges, then a low growl for as long as it is held. */
  beam(on: boolean): void {
    const { ctx } = this;
    const t = ctx.currentTime;
    if (!on) {
      const r = this.ray;
      this.ray = null;
      if (!r) return;
      r.gain.gain.cancelScheduledValues(t);
      r.gain.gain.setTargetAtTime(0, t, 0.09);
      for (const s of [...r.oscs, r.hiss]) s.stop(t + 0.7);
      return;
    }
    if (this.ray) return;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.1, t + 0.42);
    gain.gain.exponentialRampToValueAtTime(0.42, t + 0.5);
    gain.gain.setTargetAtTime(0.3, t + 0.6, 0.4);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(900, t);
    tone.frequency.exponentialRampToValueAtTime(2600, t + 0.44);
    tone.frequency.exponentialRampToValueAtTime(800, t + 0.9);
    const oscs = [[300, 1250, 62], [303, 1262, 62.7], [150, 620, 124.6]].map(([a, b, c]) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(a, t);
      o.frequency.exponentialRampToValueAtTime(b, t + 0.44);
      o.frequency.exponentialRampToValueAtTime(c, t + 0.5);
      const g = ctx.createGain();
      g.gain.value = 0.3;
      o.connect(g).connect(tone);
      o.start(t);
      return o;
    });
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noise;
    hiss.loop = true;
    hiss.playbackRate.value = 0.5;
    const quiet = ctx.createGain();
    quiet.gain.value = 0.4;
    hiss.connect(quiet).connect(tone);
    hiss.start(t);
    tone.connect(gain).connect(this.out);
    this.ray = { gain, oscs, hiss };
  }

  /** Something huge: the engines of the Death Star, and the deep tone of a world that fills the view. Both 0..1. */
  rumble(power: number, near: number): void {
    const { ctx } = this;
    const t = ctx.currentTime;
    let r = this.deep;
    if (!r) {
      if (power + near < 0.02) return;
      const tone = (hz: number[], to: AudioNode): void => hz.forEach((f, i) => {
        const o = ctx.createOscillator();
        o.type = i ? 'sine' : 'triangle';
        o.frequency.value = f;
        o.connect(to);
        o.start();
        r!.all.push(o);
      });
      const gain = (to: AudioNode): GainNode => {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(to);
        return g;
      };
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 90;
      r = this.deep = { engine: gain(low), world: gain(this.out), low, all: [] };
      low.connect(this.out);
      tone([41, 41.6, 82.7], r.engine);
      tone([55, 55.4, 82.5, 110.3], r.world);
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      n.loop = true;
      n.playbackRate.value = 0.3;
      n.connect(r.engine);
      n.start();
      r.all.push(n);
    }
    r.engine.gain.setTargetAtTime(0.34 * power, t, 0.5);
    r.low.frequency.setTargetAtTime(70 + 190 * power, t, 0.6);
    r.world.gain.setTargetAtTime(0.045 * near * near, t, 0.9);
    const quiet = power + near < 0.02;
    if (!quiet) clearTimeout(this.deepEnd);
    if (quiet && !this.deepEnding) {
      this.deepEnd = window.setTimeout(() => {
        for (const s of r.all) s.stop();
        r.low.disconnect();
        r.world.disconnect();
        this.deep = null;
        this.deepEnding = false;
      }, 5000);
    }
    this.deepEnding = quiet;
  }
  private deep: { engine: GainNode; world: GainNode; low: BiquadFilterNode; all: AudioScheduledSourceNode[] } | null = null;
  /** The roar of a big rocket: a wall of low noise, and the crackle of shock waves in it. 0..1. */
  private roar(loud: number): void {
    const { ctx } = this;
    const t = ctx.currentTime;
    let r = this.blast;
    if (!r) {
      if (loud < 0.02) return;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.out);
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 220;
      const wall = ctx.createBufferSource();
      wall.buffer = this.noise;
      wall.loop = true;
      wall.playbackRate.value = 0.55;
      const body = ctx.createGain();
      body.gain.value = 1.5;
      wall.connect(low).connect(body).connect(gain);
      // sharp rises that fall off slowly, thousands of them at random
      const n = Math.round(ctx.sampleRate * 3.1);
      const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = buffer.getChannelData(0);
      for (let i = 0; i < 620; i++) {
        const at = Math.floor(Math.random() * n);
        const long = ctx.sampleRate * (0.002 + 0.007 * Math.random());
        const high = 0.5 * Math.random() ** 2.2;
        for (let k = 0; k < long * 2; k++) d[(at + k) % n] += high * (1 - k / long) * Math.exp((-2 * k) / long);
      }
      const snap = ctx.createBufferSource();
      snap.buffer = buffer;
      snap.loop = true;
      const top = ctx.createBiquadFilter();
      top.type = 'lowpass';
      top.frequency.value = 2600;
      const crackle = ctx.createGain();
      crackle.gain.value = 0.55;
      snap.connect(top).connect(crackle).connect(gain);
      wall.start();
      snap.start();
      r = this.blast = { gain, low, crackle, all: [wall, snap] };
    }
    r.gain.gain.setTargetAtTime(0.5 * loud, t, 0.25);
    r.low.frequency.setTargetAtTime(110 + 260 * loud, t, 0.4);
    r.crackle.gain.setTargetAtTime(0.75 * loud * loud, t, 0.3);
    const quiet = loud < 0.02;
    if (!quiet) clearTimeout(this.blastEnd);
    if (quiet && !this.blastEnding) {
      const old = r;
      this.blastEnd = window.setTimeout(() => {
        for (const s of old.all) s.stop();
        old.gain.disconnect();
        this.blast = null;
        this.blastEnding = false;
      }, 3000);
    }
    this.blastEnding = quiet;
  }
  private blast: { gain: GainNode; low: BiquadFilterNode; crackle: GainNode; all: AudioScheduledSourceNode[] } | null = null;
  private blastEnd = 0;
  private blastEnding = false;
  private deepEnd = 0;
  private deepEnding = false;

  thunder(wait: number): void {
    const { ctx } = this;
    const at = ctx.currentTime + wait;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = 0.42;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(700 / (0.6 + wait), at);
    f.frequency.exponentialRampToValueAtTime(70, at + 3.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    let t = at;
    for (let i = 0; i < 6; i++) {
      t += 0.05 + 0.5 * this.rand() * (i ? 1 : 0.2);
      g.gain.exponentialRampToValueAtTime((1.1 * (0.5 + 0.5 * this.rand())) / (1 + 0.5 * i) / (0.8 + 0.25 * wait), t);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    s.connect(f).connect(g);
    g.connect(this.out);
    g.connect(this.wet);
    s.start(at, this.rand() * 3);
    s.stop(t + 2.7);
  }

  /** One noise of a space battle: `loud` 0..1, `side` -1 left .. 1 right. All of them are swept notes and filtered noise. */
  fight(what: FightNoise, loud: number, side: number): void {
    const { ctx } = this;
    const at = ctx.currentTime;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.85, Math.min(0.85, side * 0.85));
    pan.connect(this.out);
    const sweep = (type: OscillatorType, from: number, to: number, long: number, gain: number, wait = 0): void => {
      const o = ctx.createOscillator();
      o.type = type;
      const shift = 0.95 + 0.1 * this.rand();
      o.frequency.setValueAtTime(from * shift, at + wait);
      o.frequency.exponentialRampToValueAtTime(to * shift, at + wait + long);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at + wait);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * loud), at + wait + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + wait + long);
      o.connect(g).connect(pan);
      o.start(at + wait);
      o.stop(at + wait + long + 0.02);
    };
    const hiss = (type: BiquadFilterType, from: number, to: number, long: number, gain: number, rate = 1): void => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      s.playbackRate.value = rate * (0.85 + 0.3 * this.rand());
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.setValueAtTime(from, at);
      f.frequency.exponentialRampToValueAtTime(to, at + long);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * loud), at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + long);
      s.connect(f).connect(g).connect(pan);
      if (what === 'boom' || what === 'burst') g.connect(this.wet);
      s.start(at, this.rand() * 3);
      s.stop(at + long + 0.02);
    };
    if (what === 'shot') {
      sweep('sawtooth', 1500, 190, 0.13, 0.12);
      sweep('sine', 420, 80, 0.1, 0.2);
    } else if (what === 'foe') sweep('square', 760, 120, 0.18, 0.09);
    else if (what === 'hit') {
      hiss('bandpass', 2600, 500, 0.16, 0.5);
      sweep('triangle', 190, 60, 0.18, 0.4);
    } else if (what === 'shield') {
      sweep('sine', 300, 900, 0.22, 0.16);
      hiss('bandpass', 900, 3200, 0.2, 0.2);
    } else if (what === 'rocket') hiss('bandpass', 300, 2200, 0.9, 0.5);
    else if (what === 'burst') {
      hiss('lowpass', 2400, 90, 1.5, 0.95, 0.7);
      sweep('sine', 130, 28, 0.9, 0.6);
    } else if (what === 'boom') {
      hiss('lowpass', 1800, 45, 5, 1.3, 0.45);
      sweep('sine', 95, 20, 3.5, 0.9);
      this.thunder(0.5);
    } else for (const k of [0, 1]) sweep('triangle', 392, 390, 0.16, 0.16, k * 0.22);
    setTimeout(() => pan.disconnect(), 7000);
  }

  /** Something was selected. */
  tick(): void {
    this.bell(hz(36 + [0, 3, 7, 10][Math.floor(this.rand() * 4)]), this.ctx.currentTime, 0.12);
  }

  footstep(): void {
    const { ctx } = this;
    const at = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = 0.5 + 0.2 * this.rand();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 420 + 260 * this.rand();
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, at);
    g.gain.exponentialRampToValueAtTime(0.0005, at + 0.16);
    s.connect(f).connect(g).connect(this.out);
    s.start(at, this.rand() * 3, 0.2);
  }
}

const KEY = 'galaxy-map.sound';

/** The sound button, and the switch between the map and the synth. Browsers only allow sound after a click or key. */
export class Sound {
  private synth: Synth | null = null;
  private ctx: AudioContext | null = null;
  private on = true;
  private view: Scene['view'] = 'galaxy';

  constructor(private readonly button: HTMLButtonElement, private readonly read: () => Scene) {
    try {
      this.on = localStorage.getItem(KEY) !== 'off';
    } catch { /* storage is not allowed here */ }
    this.show();
    button.addEventListener('click', () => {
      this.toggle();
      button.blur();
    });
    const wake = (): void => {
      if (!this.on) return;
      this.start();
      if (this.ctx?.state === 'running') for (const t of ['pointerup', 'keydown']) window.removeEventListener(t, wake);
    };
    for (const t of ['pointerup', 'keydown']) window.addEventListener(t, wake);
    document.addEventListener('visibilitychange', () => this.settle());
    setInterval(() => this.update(), 50);
  }

  get playing(): boolean {
    return this.on && this.ctx?.state === 'running';
  }

  toggle(): void {
    this.on = !this.on;
    try {
      localStorage.setItem(KEY, this.on ? 'on' : 'off');
    } catch { /* storage is not allowed here */ }
    if (this.on) this.start();
    this.show();
    this.settle();
  }

  select(): void {
    if (this.playing) this.synth?.tick();
  }

  beam(on: boolean): void {
    if (this.playing || !on) this.synth?.beam(on);
  }

  rumble(power: number, near: number): void {
    if (this.playing) this.synth?.rumble(power, near);
  }

  fight(what: FightNoise, loud: number, side: number): void {
    if (this.playing) this.synth?.fight(what, loud, side);
  }

  thunder(wait: number): void {
    if (this.playing) this.synth?.thunder(wait);
  }

  /** a star blows up */
  boom(): void {
    if (!this.playing) return;
    this.synth?.thunder(0);
    this.synth?.thunder(0.35);
    this.synth?.thunder(1.1);
  }

  step(): void {
    if (this.playing) this.synth?.footstep();
  }

  private show(): void {
    relabel(this.button, this.on ? 'Mute' : 'Unmute');
  }

  private start(): void {
    try {
      this.ctx ??= new AudioContext();
      this.synth ??= new Synth(this.ctx);
    } catch (err) {
      console.error('no sound here', err);
      return;
    }
    this.settle();
  }

  /** Fade in or out; when muted or in a hidden tab the audio engine is put to sleep. */
  private settle(): void {
    const { ctx, synth } = this;
    if (!ctx || !synth) return;
    const on = this.on && !document.hidden;
    if (on) void ctx.resume();
    synth.out.gain.cancelScheduledValues(ctx.currentTime);
    synth.out.gain.setTargetAtTime(on ? 0.75 : 0, ctx.currentTime, on ? 0.8 : 0.12);
    if (!on) setTimeout(() => (!this.on || document.hidden) && void ctx.suspend(), 700);
  }

  private update(): void {
    if (!this.playing) return;
    const s = this.read();
    if (s.view !== this.view) {
      this.view = s.view;
      this.synth!.changeMood();
    }
    this.synth!.update(s);
  }
}
