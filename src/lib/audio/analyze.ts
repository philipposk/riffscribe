/**
 * Tempo, downbeat and key estimation.
 *
 * Tempo comes from an onset-strength curve (how much the spectrum brightens
 * frame to frame) run through an autocorrelation — the lag that repeats most
 * strongly is the beat. Key comes from comparing the song's pitch histogram
 * against the classic Krumhansl–Schmuckler major/minor templates.
 */
import { fft, hann } from "./fft";

export interface TempoResult {
  bpm: number;
  /** Seconds before the first beat — used to line bar 1 up with the music. */
  offsetSeconds: number;
  confidence: number;
}

const FRAME_HOP = 512;

/**
 * Spectral-flux onset strength, one value per `FRAME_HOP` samples. Streams frame by frame
 * (only the previous frame's magnitudes are needed), so a long song does not hold a whole
 * spectrogram on the main thread.
 */
export function onsetEnvelope(mono: Float32Array, sampleRate: number) {
  const fftSize = 2048;
  const bins = fftSize / 2 + 1;
  // centred frames, zero padded at both ends
  const frames = Math.max(1, Math.ceil((mono.length + fftSize) / FRAME_HOP));
  const w = hann(fftSize);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const env = new Float32Array(frames);
  let prev = new Float32Array(bins);
  let mag = new Float32Array(bins);
  for (let f = 0; f < frames; f++) {
    const start = f * FRAME_HOP - fftSize / 2;
    for (let i = 0; i < fftSize; i++) {
      const s = start + i;
      re[i] = s >= 0 && s < mono.length ? mono[s] * w[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    let sum = 0;
    for (let b = 0; b < bins; b++) {
      const m = Math.log1p(Math.hypot(re[b], im[b]) * 100);
      mag[b] = m;
      const d = m - prev[b];
      if (d > 0) sum += d;
    }
    env[f] = sum;
    [prev, mag] = [mag, prev];
  }
  // normalise
  let max = 0;
  for (const v of env) max = Math.max(max, v);
  if (max > 0) for (let i = 0; i < env.length; i++) env[i] /= max;
  return { env, fps: sampleRate / FRAME_HOP };
}

/** Autocorrelation at one lag, per overlapping frame. */
function selfSimilarity(x: Float32Array, lag: number) {
  let acc = 0;
  for (let i = 0; i + lag < x.length; i++) acc += x[i] * x[i + lag];
  return acc / (x.length - lag);
}

/** A longer lag must keep this much of the one-beat similarity to be trusted. */
const STILL_IN_STEP = 0.5;

/**
 * The beat period in fractional frames.
 *
 * One beat is only 30-90 frames long, so a whole number of frames is up to
 * 1.5% out, and the bar lines slide beats away from the music over a song.
 * The same error spread over 2, 4, 8 … beats is that much smaller, so follow
 * the repeat outwards, doubling each time, for as long as the music stays in
 * step. A player who drifts stops it early and keeps the coarser answer.
 */
function refinePeriod(x: Float32Array, lag: number): number {
  const base = selfSimilarity(x, lag);
  let period = lag;
  for (let beats = 2; ; beats *= 2) {
    const centre = Math.round(period * beats);
    if (centre + 2 > x.length / 2) break;
    let at = centre, top = -Infinity;
    for (let l = centre - 2; l <= centre + 2; l++) {
      const v = selfSimilarity(x, l);
      if (v > top) { top = v; at = l; }
    }
    if (base <= 0 || top < STILL_IN_STEP * base) break; // silence repeats at every lag
    // the peak sits between frames: read it off a parabola through its neighbours
    const before = selfSimilarity(x, at - 1), after = selfSimilarity(x, at + 1);
    const bend = before - 2 * top + after;
    const between = bend < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (before - after)) / bend)) : 0;
    period = (at + between) / beats;
  }
  return period;
}

export function estimateTempo(mono: Float32Array, sampleRate: number): TempoResult {
  const { env, fps } = onsetEnvelope(mono, sampleRate);
  if (env.length < 16) return { bpm: 120, offsetSeconds: 0, confidence: 0 };

  // remove the DC/slow trend so autocorrelation reacts to pulses, not loudness
  const mean = env.reduce((a, b) => a + b, 0) / env.length;
  const x = Float32Array.from(env, (v) => v - mean);

  const minBpm = 55, maxBpm = 210;
  const minLag = Math.floor((60 / maxBpm) * fps);
  const maxLag = Math.ceil((60 / minBpm) * fps);
  let best = { lag: minLag, score: -Infinity };

  for (let lag = minLag; lag <= maxLag && lag < x.length; lag++) {
    const bpm = (60 * fps) / lag;
    // humans hear tempo around 120 — bias against octave errors
    const bias = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    const score = selfSimilarity(x, lag) * bias;
    if (score > best.score) best = { lag, score };
  }

  const period = refinePeriod(x, best.lag);
  const bpm = (60 * fps) / period;

  // beat phase: slide a comb of impulses at the found period, keep the best fit
  let bestPhase = 0, bestPhaseScore = -Infinity;
  for (let p = 0; p < period; p++) {
    let acc = 0;
    for (let i = p; i < env.length; i += period) acc += env[Math.floor(i)];
    if (acc > bestPhaseScore) { bestPhaseScore = acc; bestPhase = p; }
  }

  const rms = Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length) || 1e-9;
  const confidence = Math.max(0, Math.min(1, best.score / (rms * rms) / 3));

  return {
    // a tenth of a beat per minute is already most of a beat adrift after five minutes
    bpm: Math.round(bpm * 100) / 100,
    offsetSeconds: bestPhase / fps,
    confidence,
  };
}

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
export const PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export interface KeyResult {
  tonic: number;
  mode: "major" | "minor";
  name: string;
  /** MusicXML/alphaTab key signature: -7..7 (flats..sharps). */
  fifths: number;
  confidence: number;
}

function corr(a: number[], b: number[]) {
  const ma = a.reduce((x, y) => x + y, 0) / a.length;
  const mb = b.reduce((x, y) => x + y, 0) / b.length;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return num / (Math.sqrt(da * db) || 1e-9);
}

/** Circle-of-fifths position for a major tonic (C=0). */
const MAJOR_FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];

export function estimateKey(chroma: number[]): KeyResult {
  let best: KeyResult = { tonic: 0, mode: "major", name: "C major", fifths: 0, confidence: 0 };
  for (let t = 0; t < 12; t++) {
    const rotated = chroma.map((_, i) => chroma[(i + t) % 12]);
    for (const mode of ["major", "minor"] as const) {
      const c = corr(rotated, mode === "major" ? MAJOR : MINOR);
      if (c > best.confidence) {
        // a minor key shares its signature with the major a minor-3rd up
        const relMajor = mode === "major" ? t : (t + 3) % 12;
        best = {
          tonic: t,
          mode,
          name: `${PITCH_NAMES[t]} ${mode}`,
          fifths: MAJOR_FIFTHS[relMajor],
          confidence: c,
        };
      }
    }
  }
  return best;
}

export function chromaFromNotes(notes: { pitchMidi: number; durationSeconds: number; amplitude: number }[]) {
  const chroma = new Array(12).fill(0);
  for (const n of notes) chroma[n.pitchMidi % 12] += n.durationSeconds * (0.5 + n.amplitude);
  return chroma;
}

/** MIDI number to how a musician would say it: 60 -> "C4". */
export function noteName(midi: number): string {
  const rounded = Math.round(midi);
  return `${PITCH_NAMES[((rounded % 12) + 12) % 12]}${Math.floor(rounded / 12) - 1}`;
}
