/**
 * The lead line out of a whole band.
 *
 * Basic Pitch hears every instrument at once, so its notes for a full mix hold the soloist's line
 * with the piano, guitar and bass mixed in. `cleanMonoLine` decides note by note, which lets any
 * chord that starts under a held lead note cut that note off. This looks at the whole song
 * instead: every note gets a score for how much it sounds like the lead (loud to the model, strong
 * harmonics in the recording, on top of its surroundings), and the chain of notes with the best
 * total wins. A stretch where nothing scores well stays empty, because the lead is resting.
 *
 * The weights were set on eleven clips, one of them a real jazz quartet recording
 * (docs/lead-line.md).
 *
 * Pure and deterministic: returns new note objects and never touches the input.
 */
import { INSTRUMENTS, type InstrumentId, type NoteEvent } from "../types";
import { fft, hann } from "../audio/fft";
import { cleanMonoLine } from "./monoline";

export interface LeadAudio {
  samples: Float32Array;
  sampleRate: number;
}

/** A note scores above zero when its loudness, tone and height together beat this. */
const THRESHOLD = 0.6;
/** The same, when there is no recording to read the tone from. */
const THRESHOLD_NO_AUDIO = 0.7;
/** Score per natural-log unit of harmonic strength, against the strongest notes nearby. */
const TONE_WEIGHT = 0.3;
/** Score per octave above the middle of the notes nearby. */
const HEIGHT_WEIGHT = 0.2;
/** "Nearby" is this long, centred on the note, so a quiet verse is not measured against a loud chorus. */
const NEARBY = 10;
/** The strongest notes nearby: this quantile of them. */
const STRONG = 0.9;
/** A note's score counts for its length up to this, plus LENGTH_BASE so short notes count too. */
const LENGTH_CAP = 0.5;
const LENGTH_BASE = 0.1;
/** Cost per semitone of a leap beyond LEAP_FREE, fading over LEAP_FADE seconds of rest. */
const LEAP_COST = 0.003;
const LEAP_FREE = 4;
const LEAP_FADE = 0.5;
/** Notes of one line start at least this far apart. */
const MIN_STEP = 0.05;
/**
 * How many earlier notes are each tried as the one before. Of all notes older than that only the
 * best line's end is tried, which is how a line rests through a long stretch of accompaniment.
 */
const LOOK_BACK = 60;

/**
 * Notes that sound over each other for less than this share of the time are one instrument on its
 * own: nothing to choose between. Notes within SAME_NOTE semitones are one wavering note.
 */
const ALONE = 0.1;
const SAME_NOTE = 2;

/** Harmonics read for a note's tone, and the part of the note they are read over. */
const HARMONICS = 5;
const TONE_SKIP = 0.02;
const TONE_LENGTH = 0.4;
/** Harmonics weaker than this share of the loudest notes' all count as silent. */
const TONE_FLOOR = 0.02;

const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(q * (sorted.length - 1))];
};

/**
 * How strongly each note's first harmonics sound in the recording: their mean log level, 0 for the
 * loudest. A piano or bass note under a horn is weak in the upper ones even when the model is sure
 * of it.
 */
function toneOf(notes: NoteEvent[], { samples, sampleRate }: LeadAudio): number[] {
  // the window that holds about 93 ms, a power of two at any rate
  const size = 2 ** Math.round(Math.log2(sampleRate * 0.093));
  const hop = size / 4;
  const window = hann(size);
  const re = new Float32Array(size), im = new Float32Array(size);
  const frames = Math.max(1, Math.floor(samples.length / hop));

  const levels = notes.map(() => new Float32Array(HARMONICS));
  const spans = notes.map((n) => {
    const from = n.startTimeSeconds + TONE_SKIP;
    const to = n.startTimeSeconds + Math.min(n.durationSeconds, TONE_LENGTH);
    const first = Math.min(frames - 1, Math.max(0, Math.round((from * sampleRate) / hop)));
    return [first, Math.min(frames - 1, Math.max(first + 1, Math.round((to * sampleRate) / hop)))];
  });
  const inFrame = new Map<number, number[]>();
  spans.forEach(([a, b], i) => {
    for (let f = a; f <= b; f++) {
      const list = inFrame.get(f);
      if (list) list.push(i); else inFrame.set(f, [i]);
    }
  });

  for (const [f, sounding] of inFrame) {
    const start = f * hop - size / 2;
    for (let k = 0; k < size; k++) {
      re[k] = (samples[start + k] ?? 0) * window[k];
      im[k] = 0;
    }
    fft(re, im);
    for (const i of sounding) {
      const f0 = 440 * 2 ** ((notes[i].pitchMidi - 69) / 12);
      for (let h = 0; h < HARMONICS; h++) {
        const bin = Math.round((f0 * (h + 1) * size) / sampleRate);
        let peak = 0;
        for (let b = Math.max(1, bin - 1); b <= Math.min(size / 2, bin + 1); b++) peak = Math.max(peak, Math.hypot(re[b], im[b]));
        levels[i][h] += peak / (spans[i][1] - spans[i][0] + 1);
      }
    }
  }

  const loudest = quantile(levels.map((l) => Math.max(...l)), STRONG);
  if (!(loudest > 0)) return notes.map(() => 0);
  return levels.map((l) => l.reduce((sum, v) => sum + Math.log(v / loudest + TONE_FLOOR), 0) / HARMONICS);
}

/** How much each note sounds like the lead, times how long it sounds. Below zero: leave it out. */
function scoresOf(notes: NoteEvent[], audio: LeadAudio | null): number[] {
  const tone = audio ? toneOf(notes, audio) : null;
  const threshold = tone ? THRESHOLD : THRESHOLD_NO_AUDIO;
  let from = 0, to = 0;
  return notes.map((n, i) => {
    while (notes[from].startTimeSeconds < n.startTimeSeconds - NEARBY / 2) from++;
    while (to < notes.length && notes[to].startTimeSeconds <= n.startTimeSeconds + NEARBY / 2) to++;
    const near = notes.slice(from, to);
    const loud = quantile(near.map((x) => x.amplitude), STRONG);
    const middle = quantile(near.map((x) => x.pitchMidi), 0.5);
    const score =
      (loud > 0 ? n.amplitude / loud : 1) +
      (tone ? TONE_WEIGHT * (tone[i] - quantile(tone.slice(from, to), STRONG)) : 0) +
      (HEIGHT_WEIGHT * (n.pitchMidi - middle)) / 12 -
      threshold;
    return score * (Math.min(n.durationSeconds, LENGTH_CAP) + LENGTH_BASE);
  });
}

/** The second to sixth harmonics, in semitones above the note itself. */
const OVERTONES = [12, 19, 24, 28, 31];
/** An overtone heard as a note of its own is weaker than this share of the note under it. */
const OVERTONE_MAX = 0.7;

/**
 * The notes without the overtones the model took for notes: weak ones that sound with a louder note
 * and sit on one of its harmonics. Only for an instrument that plays one note at a time; on a piano
 * a soft high note over a loud low one may well be played.
 */
export function withoutOvertones(notes: NoteEvent[]): NoteEvent[] {
  const end = (n: NoteEvent) => n.startTimeSeconds + n.durationSeconds;
  return notes.filter((n) => !notes.some((base) =>
    OVERTONES.includes(n.pitchMidi - base.pitchMidi) &&
    n.amplitude < OVERTONE_MAX * base.amplitude &&
    base.startTimeSeconds < end(n) && end(base) > n.startTimeSeconds));
}

/** True when the notes hardly ever sound together: a singer or a horn recorded alone. */
export function playsAlone(notes: NoteEvent[]): boolean {
  let together = 0, sounding = 0;
  notes.forEach((a, i) => {
    sounding += a.durationSeconds;
    const end = a.startTimeSeconds + a.durationSeconds;
    for (let j = i + 1; j < notes.length && notes[j].startTimeSeconds < end; j++) {
      const b = notes[j];
      if (Math.abs(a.pitchMidi - b.pitchMidi) > SAME_NOTE) together += Math.min(end - b.startTimeSeconds, b.durationSeconds);
    }
  });
  return together < ALONE * sounding;
}

/**
 * The note, no longer than `room`. Pitch bends are spread evenly over a note, so they are read
 * again at the new spacing: each keeps the moment it was heard.
 */
function shorten(note: NoteEvent, room: number): NoteEvent {
  if (note.durationSeconds <= room) return { ...note };
  const bends = note.pitchBends;
  if (!bends?.length) return { ...note, durationSeconds: room };
  const share = room / note.durationSeconds;
  const kept = Math.max(1, Math.round(bends.length * share));
  return {
    ...note,
    durationSeconds: room,
    pitchBends: Array.from({ length: kept }, (_, i) => bends[Math.min(bends.length - 1, Math.round((i * share * bends.length) / kept))]),
  };
}

/**
 * One line, one note at a time: the lead instrument's. Pass the recording the notes came from when
 * there is one; without it the choice rests on the model's loudness and the notes' height. Notes of
 * an instrument recorded alone come back as they are, for `cleanMonoLine` to tidy.
 */
export function pickLead(found: NoteEvent[], audio: LeadAudio | null = null): NoteEvent[] {
  const notes = found
    .filter((n) => Number.isFinite(n.startTimeSeconds) && Number.isFinite(n.durationSeconds) && n.durationSeconds > 0)
    .sort((a, b) => a.startTimeSeconds - b.startTimeSeconds || a.pitchMidi - b.pitchMidi);
  if (!notes.length || playsAlone(notes)) return notes.map((n) => ({ ...n }));

  const score = scoresOf(notes, audio);
  // best[i]: the best total of a line that ends on note i; before[i]: the note it follows, or -1
  const best = new Array<number>(notes.length);
  const before = new Array<number>(notes.length).fill(-1);
  let last = -1, top = 0, older = -1;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    let sum = 0;
    const oldest = Math.max(0, i - LOOK_BACK);
    if (oldest > 0 && (older < 0 || best[oldest - 1] > best[older])) older = oldest - 1;
    for (let k = i - 1; k >= oldest - 1; k--) {
      const j = k < oldest ? older : k;
      if (j < 0) break;
      const p = notes[j];
      const step = n.startTimeSeconds - p.startTimeSeconds;
      if (step < MIN_STEP) continue;
      // starting n here cuts p short, so p only earns the share of it that sounds
      const cut = Math.max(0, 1 - step / p.durationSeconds) * Math.max(0, score[j]);
      const rest = Math.max(0, step - p.durationSeconds);
      const leap = LEAP_COST * Math.max(0, Math.abs(n.pitchMidi - p.pitchMidi) - LEAP_FREE) * Math.exp(-rest / LEAP_FADE);
      const total = best[j] - cut - leap;
      if (total > sum) { sum = total; before[i] = j; }
    }
    best[i] = sum + score[i];
    if (best[i] > top) { top = best[i]; last = i; }
  }

  const line: NoteEvent[] = [];
  for (let i = last; i >= 0; i = before[i]) {
    const next = line[0];
    const room = next ? next.startTimeSeconds - notes[i].startTimeSeconds : Infinity;
    line.unshift(shorten(notes[i], room));
  }
  return line;
}

/** Basses play under everyone else, so "the lead" is never what is wanted for them. */
const playsBass = (id: InstrumentId) => INSTRUMENTS[id].range[1] <= INSTRUMENTS.bass.range[1];

/**
 * What the studio writes for a part that plays one note at a time. From a whole band (the mix, or
 * the "everything else" stem) that is the lead line. A vocal or bass stem holds one line already,
 * and a bass part follows the strongest low note, so those are only cleaned up.
 */
export function singleLine(
  notes: NoteEvent[],
  from: { source: string; instrument: InstrumentId; audio?: LeadAudio | null }
): NoteEvent[] {
  const oneLine = from.source === "vocals" || from.source === "bass" || playsBass(from.instrument);
  return cleanMonoLine(oneLine ? notes : pickLead(notes, from.audio ?? null));
}
