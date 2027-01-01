/**
 * Where the beats fall in a recording.
 *
 * A band that plays together breathes: over a minute a steady metronome set to its average tempo ends up half a
 * beat away, and every note is then written in the wrong place. So a song carries the time of each beat it was
 * heard to have (`TranscriptionSettings.beats`, from estimateTempo), and positions are read off those. Without
 * them (a tempo typed in by hand, a chart saved before this) the beats are evenly spaced, as they always were.
 */
import type { TranscriptionSettings } from "../types";

export interface BeatGrid {
  /** Song time to beats, counted from the first bar line. Negative before it. */
  at: (seconds: number) => number;
  /** Beats from the first bar line to song time. */
  time: (beats: number) => number;
}

type GridSettings = Pick<TranscriptionSettings, "bpm" | "offsetSeconds"> & { beats?: number[] };

/** Beats at either end whose average spacing carries on past it. */
const EDGE = 8;

export function beatGrid(s: GridSettings): BeatGrid {
  const b = s.beats;
  if (!b || b.length < 2) {
    const spb = 60 / s.bpm;
    return { at: (t) => (t - s.offsetSeconds) / spb, time: (x) => s.offsetSeconds + x * spb };
  }
  const last = b.length - 1;
  const edge = Math.min(EDGE, last);
  const before = (b[edge] - b[0]) / edge, after = (b[last] - b[last - edge]) / edge;
  const index = (t: number) => {
    if (t <= b[0]) return (t - b[0]) / before;
    if (t >= b[last]) return last + (t - b[last]) / after;
    let lo = 0, hi = last;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m] <= t) lo = m; else hi = m; }
    return lo + (t - b[lo]) / (b[hi] - b[lo]);
  };
  // The bar line is the beat nearest the offset, so moving the offset moves the bars a beat at a time.
  const origin = Math.round(index(s.offsetSeconds));
  return {
    at: (t) => index(t) - origin,
    time: (x) => {
      const i = x + origin;
      if (i <= 0) return b[0] + i * before;
      if (i >= last) return b[last] + (i - last) * after;
      const k = Math.floor(i);
      return b[k] + (i - k) * (b[k + 1] - b[k]);
    },
  };
}

/** The heard beats for a tempo the player has set: the same ones, twice as many, half as many, or none (an even beat). */
export function beatsFor(bpm: number, heard: { bpm: number; beats: number[] } | null): number[] {
  if (!heard || heard.beats.length < 2) return [];
  const near = (ratio: number) => Math.abs(bpm / heard.bpm - ratio) < 0.01 * ratio;
  if (near(1)) return heard.beats;
  if (near(0.5)) return heard.beats.filter((_, i) => i % 2 === 0);
  if (near(2)) return heard.beats.flatMap((t, i) => (i ? [(heard.beats[i - 1] + t) / 2, t] : [t]));
  return [];
}

/**
 * The same beats half a beat later, for a song heard on its off-beats: a player alone gives no sign of which of
 * the two is the beat.
 */
export function halfBeatOn<S extends GridSettings>(s: S): Pick<GridSettings, "offsetSeconds" | "beats"> {
  const b = s.beats, half = 30 / s.bpm;
  if (!b || b.length < 2) return { offsetSeconds: s.offsetSeconds < half ? s.offsetSeconds + half : s.offsetSeconds - half, beats: b };
  // one more at the front, so that nothing is lost at the start
  const beats = [b[0] - (b[1] - b[0]) / 2, ...b.slice(1).map((t, i) => (t + b[i]) / 2)].filter((t) => t >= 0);
  const g = beatGrid(s), on = g.time(0.5), back = g.time(-0.5);
  return { offsetSeconds: s.offsetSeconds < half || back < 0 ? on : back, beats };
}

/**
 * Swing. Written as two even eighths, the second one played late: `swing` is where in the beat it falls
 * (0.5 is straight, 0.67 a triplet). These turn a written place into a played one.
 */
export function swung(beats: number, swing: number | undefined): number {
  if (!swing) return beats;
  const whole = Math.floor(beats), f = beats - whole;
  return whole + (f <= 0.5 ? f * 2 * swing : swing + (f - 0.5) * 2 * (1 - swing));
}

export interface Feel {
  /** Where in the beat the off-beat is played: 0.5 straight, 0.67 a triplet. */
  swing: number;
  /** How far behind the beat the whole line sits, in beats. Players lean back on the band. */
  late: number;
}

/** An off-beat later than this is called swing, and the sheet says so. */
export const SWING_LEAST = 0.56;
const SWING_MOST = 0.7, LATE_MOST = 0.2;
/** How readily a player is taken to lean behind the beat, in beats. */
const LEAN = 0.2;
/** Notes needed before a feel can be told. */
const FEEL_NOTES = 16;
/** How likely a note is to be on the beat, on the off-beat, or on either sixteenth, and how tightly it is played. */
const ON = 0.4, OFF = 0.4, BETWEEN = 0.08, TIGHT = 0.07;

/**
 * How a line is played against the beat: the swing and the lean that explain its onsets best, taken together,
 * because a soloist who plays everything late would otherwise be written an off-beat out. Straight
 * and on the beat when it is too short to tell.
 */
export function feelOf(onsets: number[]): Feel {
  if (onsets.length < FEEL_NOTES) return { swing: 0.5, late: 0 };
  const places = onsets.map((x) => x - Math.floor(x));
  const near = (d: number) => Math.exp(-0.5 * ((d - Math.round(d)) / TIGHT) ** 2);
  let best = -Infinity, feel: Feel = { swing: 0.5, late: 0 };
  for (let s = 50; s <= 100 * SWING_MOST; s += 2) {
    for (let l = -10; l <= 100 * LATE_MOST; l += 2) {
      const swing = s / 100, late = l / 100;
      let fit = -onsets.length * (late / LEAN) ** 2;
      for (const f of places) {
        const x = f - late;
        fit += Math.log(ON * near(x) + OFF * near(x - swing) + BETWEEN * (near(x - swing / 2) + near(x - (1 + swing) / 2)) + 0.01);
      }
      if (fit > best) { best = fit; feel = { swing, late }; }
    }
  }
  return feel;
}

/** How far a note may be from its place, in beats, before another place is the better guess. */
const LOOSE = 0.09;
/** What a place costs before any distance. In a swung line a stray sixteenth is hardly ever what was meant. */
const EIGHTH = 0.6, SIXTEENTH = 3.2, SWUNG_SIXTEENTH = 4.5, SAME_PLACE = 6;

/**
 * Written places (in beats) for the onsets of a swung line, given in order. Each note goes on a beat or on the
 * swung off-beat; sixteenths only where the playing clearly asks for them. Chosen together for the whole line,
 * so that two notes are not put in one place.
 */
export function placeSwung(onsets: number[], { swing, late }: Feel): number[] {
  type Node = { cost: number; at: number; from: number };
  const sixteenth = swing >= SWING_LEAST ? SWUNG_SIXTEENTH : SIXTEENTH;
  const places = [[0, 0, 0], [0.25, swing / 2, sixteenth], [0.5, swing, EIGHTH], [0.75, (1 + swing) / 2, sixteenth]];
  const columns: Node[][] = [];
  let prev: Node[] = [{ cost: 0, at: -Infinity, from: -1 }];
  for (const onset of onsets) {
    const x = onset - late;
    const cur: Node[] = [];
    const beat = Math.floor(x);
    for (let b = beat - 1; b <= beat + 1; b++) {
      for (const [written, played, price] of places) {
        const off = x - (b + played);
        if (Math.abs(off) >= 0.45) continue;
        const at = b + written;
        let cost = Infinity, from = -1;
        prev.forEach((p, i) => {
          if (at < p.at) return;
          const c = p.cost + (at > p.at ? 0 : SAME_PLACE);
          if (c < cost) { cost = c; from = i; }
        });
        if (from >= 0) cur.push({ cost: cost + (off / LOOSE) ** 2 + price, at, from });
      }
    }
    if (!cur.length) cur.push({ cost: prev[0].cost, at: Math.max(prev[0].at, Math.round(x * 4) / 4), from: 0 });
    columns.push(cur);
    prev = cur;
  }
  const out: number[] = new Array(onsets.length);
  let j = prev.reduce((best, n, i) => (n.cost < prev[best].cost ? i : best), 0);
  for (let i = columns.length - 1; i >= 0; i--) {
    out[i] = columns[i][j].at;
    j = columns[i][j].from;
  }
  return out;
}
