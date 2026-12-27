/** Which moment of a long journey is shown at which second. It creeps past the places worth seeing, and between them
 *  winds up to thousands of times that pace and down again. */

/** pace changes by e in this many seconds */
const WIND = 0.9;

export interface ClockStop {
  /** the moment, days */
  jd: number;
  /** days in a second there */
  pace: number;
  /** seconds spent at that pace on each side */
  stay: number;
}
interface Leg {
  from: ClockStop;
  to: ClockStop;
  /** the second it starts, how long it takes, its top pace and the seconds of winding up and down */
  at: number;
  seconds: number;
  top: number;
  up: number;
  down: number;
}

export class JourneyClock {
  private readonly legs: Leg[] = [];
  readonly seconds: number;

  /** `legs[i]` seconds are taken from stop i to stop i + 1. */
  constructor(private readonly stops: readonly ClockStop[], legs: readonly number[]) {
    let at = 0;
    for (let i = 0; i + 1 < stops.length; i++) {
      const [from, to, seconds] = [stops[i], stops[i + 1], legs[i]];
      let [lo, hi] = [Math.log(Math.max(from.pace, to.pace)), Math.log(1e6)];
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2;
        if (this.gone(this.leg(from, to, at, seconds, Math.exp(mid)), seconds) < to.jd - from.jd) lo = mid;
        else hi = mid;
      }
      this.legs.push(this.leg(from, to, at, seconds, Math.exp(lo)));
      at += seconds;
    }
    this.seconds = at;
  }

  private leg(from: ClockStop, to: ClockStop, at: number, seconds: number, top: number): Leg {
    return { from, to, at, seconds, top, up: WIND * Math.log(top / from.pace), down: WIND * Math.log(top / to.pace) };
  }

  /** Days gone after `s` seconds of a leg. */
  private gone(l: Leg, s: number): number {
    const cruise = l.seconds - l.from.stay - l.up - l.down - l.to.stay;
    if (cruise < 0) return Infinity; // no time to wind up that far
    const part = (len: number): number => {
      const x = Math.min(s, len);
      s -= x;
      return x;
    };
    let d = part(l.from.stay) * l.from.pace;
    d += WIND * l.from.pace * (Math.exp(part(l.up) / WIND) - 1);
    d += part(cruise) * l.top;
    d += WIND * l.top * (1 - Math.exp(-part(l.down) / WIND));
    return d + part(l.to.stay) * l.to.pace;
  }

  when(t: number): number {
    if (t >= this.seconds) return this.stops[this.stops.length - 1].jd;
    const l = this.legs.filter((x) => x.at <= t).pop() ?? this.legs[0];
    return l.from.jd + this.gone(l, Math.max(0, t - l.at));
  }

  /** The second at which a moment is shown. */
  second(jd: number): number {
    let [lo, hi] = [0, this.seconds];
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (this.when(mid) < jd) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }
}
