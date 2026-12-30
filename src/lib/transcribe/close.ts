/**
 * The careful listen: dettato's transcriber (Apache-2.0) in the browser, with a small layer of our
 * own that says how likely each note is the lead's. This file is the arithmetic around the model:
 * cutting the song into windows, joining the model's answers, and reading notes off them. The model
 * itself runs in workers/close.worker.ts. Measured in docs/lead-line.md.
 *
 * Pure, no imports but types.
 */
import type { NoteEvent } from "../types";

/** A note and the odds (natural log) that the lead instrument played it. */
export interface LeadNote extends NoteEvent {
  odds: number;
}

export const CLOSE_RATE = 16000;
/** What the model hears at once: 8 seconds, in samples and in its own frames of 20 ms. */
export const WINDOW = 128000;
const FRAMES = 400;
const FRAME = WINDOW / FRAMES;
const HALF = WINDOW / 2;
const KEYS = 88;
const LOWEST = 21;
/**
 * Maps per window: start, sounding and end for a key's first voice, the same for its second, then
 * the two parts of the odds, one read where the note starts and one over the whole note.
 */
const MAPS = 8;
export const WINDOW_VALUES = MAPS * FRAMES * KEYS;
const ODDS_START = 6, ODDS_WHOLE = 7;

/** dettato's own settings for reading notes, first and second voice. */
const START_LEAST = [0.25, 0.3];
const END_LEAST = 0.3;
const SOUNDING_LEAST = 0.4;
const SHORTEST = 0.02;
/** The lead is looked for over this range, the one the odds were fitted on. */
const RANGE = [41, 97];

/** How many windows a recording of this many samples takes: back to back, the first centred on its start. */
export const windowCount = (samples: number) => Math.ceil((samples + HALF) / WINDOW);

/** The sound of window `i`, with silence before the start and after the end. */
export function windowOf(audio: Float32Array, i: number): Float32Array {
  const out = new Float32Array(WINDOW);
  const from = i * WINDOW - HALF;
  const a = Math.max(0, from);
  if (a < audio.length) out.set(audio.subarray(a, Math.min(audio.length, from + WINDOW)), a - from);
  return out;
}

/** The model's answers for a whole song: one row of keys per frame, per map. */
export class CloseMaps {
  readonly frames: number;
  private readonly maps: Float32Array[];

  constructor(samples: number) {
    this.frames = Math.ceil(samples / FRAME);
    this.maps = Array.from({ length: MAPS }, () => new Float32Array(this.frames * KEYS));
  }

  /** Back-to-back windows share no frame, so each is simply put in its place. */
  add(i: number, answer: Float32Array): void {
    const first = i * FRAMES - FRAMES / 2;
    const from = Math.max(0, first), to = Math.min(this.frames, first + FRAMES);
    if (to <= from) return;
    this.maps.forEach((map, m) => {
      const at = (m * FRAMES - first) * KEYS;
      map.set(answer.subarray(at + from * KEYS, at + to * KEYS), from * KEYS);
    });
  }

  notes(): LeadNote[] {
    const found: LeadNote[] = [];
    for (let pitch = RANGE[0]; pitch <= RANGE[1]; pitch++) {
      for (const voice of [0, 1]) this.readKey(pitch, voice, found);
    }
    return found.sort((a, b) => a.startTimeSeconds - b.startTimeSeconds || a.pitchMidi - b.pitchMidi);
  }

  /**
   * One key's notes. A note starts at a peak of the start map and ends at the first of: a peak of
   * the end map, two frames in a row that hardly sound, or the key's next start.
   */
  private readKey(pitch: number, voice: number, found: LeadNote[]): void {
    const key = pitch - LOWEST, last = this.frames;
    const row = (m: number) => {
      const map = this.maps[m];
      return (t: number) => (t < 0 || t >= last ? -1 : map[t * KEYS + key]);
    };
    const start = row(voice * 3), sounding = row(voice * 3 + 1), end = row(voice * 3 + 2);
    const isPeak = (of: (t: number) => number, t: number, least: number) => of(t) >= least && of(t) > of(t - 1) && of(t) >= of(t + 1);
    /** Where between frames a peak lies, from its two neighbours. */
    const between = (of: (t: number) => number, t: number) => {
      const here = of(t), a = t > 0 ? of(t - 1) : here, b = t + 1 < last ? of(t + 1) : here;
      const drop = 2 * (here - Math.min(a, b));
      return drop <= 1e-6 ? 0 : Math.max(-0.5, Math.min(0.5, (b - a) / drop));
    };
    const mean = (of: (t: number) => number, a: number, b: number) => {
      let sum = 0;
      for (let t = a; t < b; t++) sum += of(t);
      return sum / (b - a);
    };

    for (let t = 0; t < last; t++) {
      if (!isPeak(start, t, START_LEAST[voice])) continue;
      let stop = last;
      for (let u = t + 1; u < last; u++) {
        if (u >= t + 2 && isPeak(end, u, END_LEAST)) { stop = u + between(end, u); break; }
        if (isPeak(start, u, START_LEAST[voice])) { stop = u + between(start, u); break; }
        if (sounding(u) < SOUNDING_LEAST && sounding(u + 1) < SOUNDING_LEAST) { stop = u - 0.5; break; }
      }
      const from = t + between(start, t);
      const length = Math.max(SHORTEST, ((stop - from) * FRAME) / CLOSE_RATE);
      const a = Math.min(last - 1, Math.max(0, Math.round(from)));
      const b = Math.min(last, Math.max(a + 1, Math.round(from + (length * CLOSE_RATE) / FRAME)));
      found.push({
        startTimeSeconds: Math.max(0, (from * FRAME) / CLOSE_RATE),
        durationSeconds: length,
        pitchMidi: pitch,
        amplitude: Math.max(start(a - 1), start(a), start(a + 1), 0.001),
        odds: mean(row(ODDS_START), Math.max(0, a - 1), Math.min(last, a + 3)) + mean(row(ODDS_WHOLE), a, b),
      });
    }
  }
}
