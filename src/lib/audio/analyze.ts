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
  /** When each beat sounds, in seconds, following the players as they speed up and slow down. */
  beats: number[];
  /** The beats stand out from the off-beats: with a band they mostly do, with a player alone often not. */
  clear: boolean;
  /** When something starts, in seconds, and how strongly: what a tapped beat is carried on by. */
  starts: [seconds: number, strength: number][];
}

const FRAME_HOP = 512;
/** The bass and the bass drum: they keep the beat where a soloist plays around it. */
const LOW_HZ = 250;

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
  const low = new Float32Array(frames);
  const lowBins = Math.ceil((LOW_HZ * fftSize) / sampleRate);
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
    let sum = 0, bass = 0;
    for (let b = 0; b < bins; b++) {
      const m = Math.log1p(Math.hypot(re[b], im[b]) * 100);
      mag[b] = m;
      const d = m - prev[b];
      if (d > 0) { sum += d; if (b < lowBins) bass += d; }
    }
    env[f] = sum;
    low[f] = bass;
    [prev, mag] = [mag, prev];
  }
  // normalise
  let max = 0;
  for (const v of env) max = Math.max(max, v);
  if (max > 0) for (let i = 0; i < env.length; i++) env[i] /= max;
  return { env, low, fps: sampleRate / FRAME_HOP };
}

/** Autocorrelation at one lag, per overlapping frame. */
function selfSimilarity(x: Float32Array, lag: number) {
  let acc = 0;
  for (let i = 0; i + lag < x.length; i++) acc += x[i] * x[i + lag];
  return acc / (x.length - lag);
}

/** The strongest similarity within `reach` frames of a lag. */
function strongest(x: Float32Array, lag: number, reach: number) {
  let top = -Infinity;
  for (let l = lag - reach; l <= lag + reach; l++) if (l < x.length) top = Math.max(top, selfSimilarity(x, l));
  return top === -Infinity ? 0 : top;
}

/**
 * How much a lag looks like the beat: the music must repeat after one of it and after four, a bar. Three
 * sixteenths, or three eighths, repeat after one but not after four. The two are multiplied, so that neither
 * makes up for the other.
 */
function beatLikeness(x: Float32Array, lag: number) {
  const beat = selfSimilarity(x, lag), bar = strongest(x, 4 * lag, 1);
  return beat > 0 && bar > 0 ? Math.sqrt(beat * bar) : 0;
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

const normal = (x: Float32Array) => {
  let mean = 0, sq = 0;
  for (const v of x) mean += v;
  mean /= x.length;
  for (const v of x) sq += (v - mean) ** 2;
  const sd = Math.sqrt(sq / x.length) || 1;
  return Float32Array.from(x, (v) => (v - mean) / sd);
};

/** Loud and quiet stretches made alike, so that an opening without the band is followed as closely as the rest. */
const LEVEL_SECONDS = 4;
/** One crash counts for no more than this many deviations: it must not bend the beats around it. */
const LOUDEST = 4;
function levelled(x: Float32Array, fps: number): Float32Array {
  const reach = Math.round(LEVEL_SECONDS * fps);
  const sum = new Float64Array(x.length + 1), squares = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) { sum[i + 1] = sum[i] + x[i]; squares[i + 1] = squares[i] + x[i] ** 2; }
  return x.map((v, i) => {
    const a = Math.max(0, i - reach), b = Math.min(x.length, i + reach + 1);
    const mean = (sum[b] - sum[a]) / (b - a);
    return Math.min(LOUDEST, (v - mean) / (Math.sqrt(Math.max(0, (squares[b] - squares[a]) / (b - a) - mean ** 2)) || 1));
  });
}

const START_SECONDS = 0.1;

/** What a beat loses for coming early or late: 1 for about 5% of a beat. */
const STEADINESS = 120;

/**
 * The beats, as frames: the run of moments that are as strong as possible while staying about `period` apart
 * (Ellis, "Beat tracking by dynamic programming", 2007). Measured in docs/rhythm.md.
 */
function followBeats(pulse: Float32Array, period: number, steadiness = STEADINESS): number[] {
  const reach = 6, blur = period / 32;
  const bell = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / blur) ** 2));
  const e = normal(pulse.map((_, i) => bell.reduce((a, k, j) => a + k * (pulse[i + j - reach] ?? 0), 0)));
  const from = Math.round(period * 0.6), to = Math.round(period * 1.6);
  const price = Array.from({ length: to - from + 1 }, (_, i) => steadiness * Math.log2((from + i) / period) ** 2);
  const total = new Float64Array(e.length);
  const back = new Int32Array(e.length).fill(-1);
  for (let i = 0; i < e.length; i++) {
    // Only the first beat has nothing before it: a quiet opening has beats too.
    let best = i < from ? 0 : -Infinity;
    for (let lag = from; lag <= to && lag <= i; lag++) {
      const v = total[i - lag] - price[lag - from];
      if (v > best) { best = v; back[i] = i - lag; }
    }
    total[i] = e[i] + best;
  }
  let i = Math.max(0, e.length - Math.trunc(period));
  for (let k = i; k < e.length; k++) if (total[k] > total[i]) i = k;
  const out: number[] = [];
  for (; i >= 0; i = back[i]) out.push(i);
  return out.reverse();
}

/** Strength needed half-way between the beats, and at the swung off-beats there, for the beat to be twice as fast. */
const HALFWAY = 0.7, SWUNG_HALVES = 0.25;

/**
 * Fast swing is easily heard at half its tempo. It shows: every half-way point is as good as a beat, and the
 * notes between those fall where swung eighths do, not where even sixteenths would.
 */
function isHalfTempo(env: Float32Array, beats: number[]): boolean {
  const e = normal(env);
  const at = (f: number) => {
    let sum = 0;
    for (let i = 1; i < beats.length; i++) {
      const c = Math.trunc(beats[i - 1] + f * (beats[i] - beats[i - 1]));
      sum += Math.max(e[c - 1] ?? 0, e[c], e[c + 1] ?? 0);
    }
    return sum / Math.max(1, beats.length - 1);
  };
  const swing = (at(0.33) + at(0.83)) / 2, even = (at(0.25) + at(0.75)) / 2;
  return at(0.5) > HALFWAY && swing > SWUNG_HALVES && swing > even + 0.2;
}

/** With off-beats this strong next to the beats, the beats are held steadier. */
const STRONG_OFF_BEATS = 0.2, STEADIER = 600;

/**
 * How strong the half-way points are next to the beats. In a riff or a strummed part without a band they are
 * about as strong, and the beats can slide over to them in the middle of a song.
 */
function offBeatStrength(pulse: Float32Array, beats: number[]): number {
  const e = normal(pulse);
  const peak = (c: number) => Math.max(e[c - 1] ?? 0, e[c], e[c + 1] ?? 0);
  let on = 0, off = 0;
  for (let i = 1; i < beats.length; i++) { on += peak(beats[i]); off += peak(Math.round((beats[i] + beats[i - 1]) / 2)); }
  return off / on;
}

export function estimateTempo(mono: Float32Array, sampleRate: number): TempoResult {
  const { env, low, fps } = onsetEnvelope(mono, sampleRate);
  return tempoFrom(env, low, fps);
}

/** The tempo and the beats in an onset curve (`low`: the same for the bass alone). */
export function tempoFrom(env: Float32Array, low: Float32Array, fps: number): TempoResult {
  if (env.length < 16) return { bpm: 120, offsetSeconds: 0, confidence: 0, beats: [], clear: false, starts: [] };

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
    const score = beatLikeness(x, lag) * bias;
    if (score > best.score) best = { lag, score };
  }

  // Which beat it is settled by the bar; how long it is, by the beat itself, or a band that drifts is put at one end.
  let beatLag = best.lag, closest = selfSimilarity(x, best.lag);
  for (let lag = Math.round(best.lag * 0.95); lag <= best.lag * 1.05; lag++) {
    const v = selfSimilarity(x, lag);
    if (v > closest) { closest = v; beatLag = lag; }
  }
  let period = refinePeriod(x, beatLag);
  const silent = env.every((v) => v === 0);
  const wide = levelled(env, fps), bass = levelled(low, fps);
  const pulse = wide.map((v, i) => v + bass[i]);
  // A recording starting is a loud moment, on the beat or not.
  const usual = env.reduce((t, v) => t + v, 0) / env.length;
  pulse.fill(0, 0, env.findIndex((v) => v > usual) + Math.round(START_SECONDS * fps));
  let beats = silent ? [] : followBeats(pulse, period);
  if ((120 * fps) / period <= maxBpm && isHalfTempo(env, beats)) {
    period /= 2;
    beats = followBeats(pulse, period);
  }
  const unclear = offBeatStrength(pulse, beats) > STRONG_OFF_BEATS;
  if (unclear) beats = followBeats(pulse, period, STEADIER);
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
    beats: beats.map((f) => Math.round((f / fps) * 1000) / 1000),
    clear: !silent && !unclear,
    starts: startsIn(env, fps),
  };
}

/** The peaks of the onset curve that stand out, read between frames. */
function startsIn(env: Float32Array, fps: number): [number, number][] {
  const least = 2 * Float32Array.from(env).sort()[env.length >> 1];
  const out: [number, number][] = [];
  for (let i = 2; i < env.length - 2; i++) {
    const v = env[i], a = env[i - 1], b = env[i + 1];
    if (v <= least || v < a || v <= b || v < env[i - 2] || v < env[i + 2]) continue;
    const bend = a - 2 * v + b;
    out.push([(i + (bend < 0 ? (0.5 * (a - b)) / bend : 0)) / fps, v]);
  }
  return out;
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
