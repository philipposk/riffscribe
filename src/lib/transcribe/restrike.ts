/**
 * Telling a repeated note from one long one.
 *
 * Basic Pitch starts a held note again when its loudness or vibrato swings, and it also starts a
 * note again when the player really does. Its notes look the same either way, so `cleanMonoLine`
 * joins them. The recording tells them apart: before a new breath, tongue or bow stroke the note's
 * own harmonics drop, and then they come back strongly.
 *
 * Measured in docs/lead-line.md. Pure and deterministic.
 */
import type { NoteEvent } from "../types";

/** The harmonics must come back up by this many dB. */
const RISE = 7;
/** Shorter pieces are the end of the held note, wavering as it dies away. */
const SHORTEST = 0.12;
/** The dip is looked for this close to the start, and the level around it this much further out. */
const REACH = 0.09;
const MARGIN = 0.04;
const HARMONICS = 5;
const WINDOW = 0.023;
const HOP = 0.005;

/** Level of a pitch's first harmonics, in dB, for the window centred on `t`. */
function levelAt(samples: Float32Array, sampleRate: number, f0: number, t: number): number {
  const size = Math.round(WINDOW * sampleRate);
  const start = Math.round(t * sampleRate) - (size >> 1);
  let energy = 0;
  for (let h = 1; h <= HARMONICS && f0 * h < sampleRate / 2; h++) {
    // the window turns with the harmonic: one bin of a Fourier transform, at the exact frequency
    const step = (2 * Math.PI * f0 * h) / sampleRate;
    let re = 0, im = 0;
    for (let i = 0; i < size; i++) {
      const v = (samples[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
      re += v * Math.cos(step * i);
      im += v * Math.sin(step * i);
    }
    energy += (re * re + im * im) / (size * size);
  }
  return 10 * Math.log10(energy + 1e-13);
}

/** A test for `cleanMonoLine`: was this note started afresh, going by the recording? */
export function restrikes(audio: { samples: Float32Array; sampleRate: number }): (note: NoteEvent) => boolean {
  return (note) => {
    if (note.durationSeconds < SHORTEST) return false;
    const f0 = 440 * 2 ** ((note.pitchMidi - 69) / 12);
    const steps = Math.round((2 * (REACH + MARGIN)) / HOP);
    const margin = Math.round(MARGIN / HOP);
    const levels = Array.from({ length: steps + 1 }, (_, i) =>
      levelAt(audio.samples, audio.sampleRate, f0, note.startTimeSeconds - REACH - MARGIN + i * HOP));
    let low = margin;
    for (let i = margin; i <= steps - margin; i++) if (levels[i] < levels[low]) low = i;
    return Math.max(...levels.slice(low)) - levels[low] >= RISE;
  };
}
