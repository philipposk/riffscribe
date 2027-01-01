/**
 * The beat from a person tapping along.
 *
 * A player alone, without a band, often gives no sign of where the beat is: a riff can be counted in several ways
 * and the sound fits all of them. A few taps settle it. The taps are smoothed (a finger scatters by some hundredths
 * of a second), shifted to where the notes start (a finger is early or late all along), and carried on to both ends
 * of the song by the note starts. Measured in docs/rhythm.md.
 */

/** When something starts in the recording, in seconds, and how strongly. In order. */
export type NoteStart = [seconds: number, strength: number];

/** What the app heard in the song before anyone tapped (from estimateTempo). */
export interface Listened {
  beats: number[];
  /** The beats stand out, so they are to be trusted between and after the taps. */
  clear: boolean;
  starts: NoteStart[];
}

/** Fewer taps than this do not settle the tempo. */
export const LEAST_TAPS = 8;
/** Taps on either side that smooth one. */
const AROUND = 4;
/** Beats that say where the next one is expected. */
const MEMORY = 32;
/** How far from a sixteenth a note start may be, in beats, to count for it. */
const NEAR = 0.09;
/** How much a note start says about the beat: on it, on the eighth, on another sixteenth. */
const ON = 1, HALF = 0.8, QUARTER = 0.4;
/** How much of the distance to the note starts a beat is moved: the last tap, and each beat carried on. */
const AT_TAPS = 0.5, CARRIED = 0.3;

/** How near a tap must be to a beat the app heard, in beats, and how many must be, for the two to be the same. */
const AGREES = 0.2, MOST = 0.85;

/** The straight line through evenly numbered times: where number 0 is, and the step. */
function line(times: number[]): [first: number, step: number] {
  const mid = (times.length - 1) / 2, mean = times.reduce((a, b) => a + b, 0) / times.length;
  let up = 0, across = 0;
  times.forEach((t, i) => { up += (i - mid) * (t - mean); across += (i - mid) ** 2; });
  const step = up / across;
  return [mean - mid * step, step];
}

/** The taps in order, one for each beat: double hits dropped, missed beats filled in. */
export function tidyTaps(taps: number[]): number[] {
  const gaps = taps.slice(1).map((t, i) => t - taps[i]).filter((g) => g > 0).sort((a, b) => a - b);
  if (!gaps.length) return taps.slice(0, 1);
  const usual = gaps[gaps.length >> 1];
  const out = [taps[0]];
  for (const t of taps.slice(1)) {
    const last = out[out.length - 1], beats = Math.round((t - last) / usual);
    for (let k = 1; k <= beats; k++) out.push(last + (k * (t - last)) / beats);
  }
  return out;
}

/** How far the note starts around a beat are from it, in beats, and how much they say in all. */
function offBy(starts: NoteStart[], beat: number, step: number): [off: number, weight: number] {
  let lo = 0, hi = starts.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (starts[m][0] < beat - step / 2) lo = m + 1; else hi = m; }
  let sum = 0, weight = 0;
  for (; lo < starts.length && starts[lo][0] < beat + step / 2; lo++) {
    const at = (starts[lo][0] - beat) / step, place = Math.round(at * 4), off = at - place / 4;
    if (Math.abs(off) > NEAR) continue;
    const w = starts[lo][1] * (place % 4 === 0 ? ON : place % 2 === 0 ? HALF : QUARTER);
    sum += w * off;
    weight += w;
  }
  return weight ? [sum / weight, weight] : [0, 0];
}

/**
 * The beats the app heard, counted the way the taps count them: as they are, from the off-beats, twice or half as
 * fast. Null when no way fits. With a band the heard beats follow it better than a few taps can be carried on.
 */
function heardAsTapped(taps: number[], heard: number[]): number[] | null {
  if (heard.length < LEAST_TAPS) return null;
  const halves = heard.slice(1).map((t, i) => (t + heard[i]) / 2);
  const ways = [
    heard, halves, heard.flatMap((t, i) => (i < halves.length ? [t, halves[i]] : [t])),
    heard.filter((_, i) => i % 2 === 0), heard.filter((_, i) => i % 2 === 1),
  ];
  return ways.find((beats) => {
    const on = taps.filter((t, i) => {
      let k = 0;
      beats.forEach((b, j) => { if (Math.abs(b - t) < Math.abs(beats[k] - t)) k = j; });
      const step = beats[k + 1] - beats[k] || beats[k] - beats[k - 1];
      const pace = (taps[i + 1] ?? t) - t || t - taps[i - 1];
      return Math.abs(t - beats[k]) < AGREES * step && Math.abs(pace / step - 1) < 2 * AGREES;
    });
    return on.length >= MOST * taps.length;
  }) ?? null;
}

/** Every beat of a song `end` seconds long, from taps on some of them; null with too few taps. */
export function beatsFromTaps(tapped: number[], { beats: heard, clear, starts }: Listened, end: number): number[] | null {
  const taps = tidyTaps(tapped);
  if (tapped.length < LEAST_TAPS || taps.length < LEAST_TAPS) return null;
  const known = clear ? heardAsTapped(taps, heard) : null;
  if (known) return known;
  const wide = 2 * AROUND + 1;
  let beats = taps.map((_, i) => {
    const from = Math.max(0, Math.min(taps.length - wide, i - AROUND));
    const [first, step] = line(taps.slice(from, from + wide));
    return first + (i - from) * step;
  });
  const stepAt = (i: number) => (i + 1 < beats.length ? beats[i + 1] - beats[i] : beats[i] - beats[i - 1]);
  for (let round = 0; round < 3; round++) {
    let sum = 0, weight = 0;
    beats.forEach((b, i) => {
      const [off, w] = offBy(starts, b, stepAt(i));
      sum += off * w * stepAt(i);
      weight += w;
    });
    if (weight) beats = beats.map((b) => b + sum / weight);
  }
  const settled = beats.map((b, i) => b + AT_TAPS * offBy(starts, b, stepAt(i))[0] * stepAt(i));
  const carryOn = (known: number[]) => {
    const seen = [...known], out: number[] = [];
    for (;;) {
      const recent = seen.slice(-MEMORY);
      const [first, step] = line(recent);
      const next = first + recent.length * step;
      // the second keeps a tempo that ran away from going on for ever
      if (next < 0 || next > end || Math.abs(step) < 0.1) return out;
      const off = offBy(starts, next, Math.abs(step))[0] * Math.abs(step);
      seen.push(next + off);
      out.push(next + CARRIED * off);
    }
  };
  const all = [...carryOn([...settled].reverse()).reverse(), ...beats, ...carryOn(settled)];
  return all.filter((t, i) => t >= 0 && t <= end && (!i || t > all[i - 1])).map((t) => Math.round(t * 1000) / 1000);
}

/** The settings that follow from taps, the first of them on the first beat of a bar; null with too few taps. */
export function tappedSettings(tapped: number[], heard: Listened, end: number, beatsInBar: number) {
  const beats = beatsFromTaps(tapped, heard, end);
  if (!beats) return null;
  let first = 0;
  beats.forEach((b, i) => { if (Math.abs(b - tapped[0]) < Math.abs(beats[first] - tapped[0])) first = i; });
  const bpm = (60 * (beats.length - 1)) / (beats[beats.length - 1] - beats[0]);
  return { bpm: Math.round(bpm * 100) / 100, offsetSeconds: beats[first % beatsInBar], beats };
}
