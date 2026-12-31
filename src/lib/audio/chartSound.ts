/**
 * A saved chart as sound: its written parts played by the guide instruments, with no recording needed.
 *
 * The result is one WAV for an ordinary audio element, not the studio's engine: a phone plays that
 * with its ring switch off and with the screen locked, and there is no second AudioContext.
 */
import { BODY_SCALE } from "./body";
import type { GuideOptions } from "./guide";
import { applyRoom } from "./room";
import { INSTRUMENTS, type InstrumentId, type NoteEvent, type Part } from "../types";

export interface ChartSound {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  /** Seconds in: just before the first note, so Play is not followed by a silence. */
  from: number;
}

/** After the last note, for it to ring out. */
const TAIL_SECONDS = 1.5;
const LEAD_IN_SECONDS = 0.5;
/** Longer charts are played at half the rate, so that a phone has the memory. */
const LONG_SECONDS = 240;
const PEAK = 0.85;

type Render = (notes: NoteEvent[], o: GuideOptions) => Promise<[Float32Array, Float32Array]>;

/** Where the written notes begin and end, in song seconds; null when there are none. */
export function chartSpan(parts: Part[]): { from: number; to: number } | null {
  let first = Infinity, last = 0;
  for (const p of parts) {
    for (const n of p.notes) {
      first = Math.min(first, n.startTimeSeconds);
      last = Math.max(last, n.startTimeSeconds + n.durationSeconds);
    }
  }
  if (!Number.isFinite(first)) return null;
  return { from: Math.max(0, first - LEAD_IN_SECONDS), to: last + TAIL_SECONDS };
}

/** Every part at sounding pitch, mixed. Null when the chart has no notes. */
export async function renderChart(parts: Part[], render: Render): Promise<ChartSound | null> {
  const span = chartSpan(parts);
  if (!span) return null;
  const sampleRate = span.to > LONG_SECONDS ? 22050 : 44100;
  const length = Math.ceil(span.to * sampleRate);
  const left = new Float32Array(length), right = new Float32Array(length);
  for (const part of parts) {
    if (!part.notes.length) continue;
    const { timbre } = INSTRUMENTS[part.instrument];
    let [l, r] = await render(part.notes, {
      timbre, sampleRate, lengthSamples: length,
      bodyScale: (BODY_SCALE as Partial<Record<InstrumentId, number>>)[part.instrument] ?? 1,
    });
    // Held notes come with their room; plucked and struck ones come dry.
    if (timbre === "plucked" || timbre === "struck") [l, r] = applyRoom(l, sampleRate, { wetDb: -17 });
    for (let i = 0; i < length; i++) { left[i] += l[i]; right[i] += r[i]; }
  }
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  if (peak > 0) {
    const g = PEAK / peak;
    for (let i = 0; i < length; i++) { left[i] *= g; right[i] *= g; }
  }
  return { left, right, sampleRate, from: span.from };
}
