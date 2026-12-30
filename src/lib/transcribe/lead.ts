/**
 * The lead line out of a whole band.
 *
 * Basic Pitch hears every instrument at once, so its notes for a full mix hold the soloist's line
 * with the piano, guitar and bass mixed in. `cleanMonoLine` decides note by note, which lets any
 * chord that starts under a held lead note cut that note off. This looks at the whole song
 * instead: every note gets a score for how much it sounds like the lead (loud to the model, strong
 * harmonics in the recording, little sounding over it), and the chain of notes with the best total
 * wins. A stretch where nothing scores well stays empty, because the lead is resting.
 *
 * With a recording, the score's weights were fitted to real jazz solos and made-up bands with known
 * notes (docs/lead-line.md). Without one, an older rule set by hand is used. Notes of the careful
 * listen (close.ts) bring odds of their own.
 *
 * Pure and deterministic: returns new note objects and never touches the input.
 */
import { INSTRUMENTS, type InstrumentId, type NoteEvent } from "../types";
import { fft, hann } from "../audio/fft";
import type { LeadNote } from "./close";
import { cleanMonoLine } from "./monoline";
import { restrikes } from "./restrike";

export interface LeadAudio {
  samples: Float32Array;
  sampleRate: number;
}

/** Without a recording: a note scores above zero when its loudness and height together beat this. */
const THRESHOLD_NO_AUDIO = 0.7;
/** ...and the score per octave above the middle of the notes nearby. */
const HEIGHT_WEIGHT = 0.2;
/**
 * With a recording: how each thing about a note moves the odds that the lead played it, from a
 * logistic regression. A note scores above zero when the sum beats -LENIENCE.
 */
const WEIGHTS = {
  start: -1.797,
  /** The model's loudness, as a share of the strongest notes nearby. */
  loud: 4.381,
  /** Mean harmonic strength (natural log), against the strongest notes nearby. */
  tone: 0.595,
  /** The first and the fifth harmonic, against that mean. */
  first: -0.593,
  fifth: 0.239,
  /** Octaves above the middle of the notes nearby. */
  height: 0.67,
  /** Natural log of the seconds it lasts. */
  length: -0.248,
  /** How many stronger-toned notes sound over it, and how many higher ones not much weaker in tone. */
  stronger: -0.814,
  higher: -1.447,
  /** On a harmonic of a note about as loud, and under a note on one of its own harmonics. */
  ghost: -0.745,
  haunted: -0.999,
};
const LENIENCE = 1.25;
/** The same for the careful listen's odds (close.ts). */
const LENIENCE_CLOSE = 1.75;
/** Not much weaker: within this much of its tone (natural log). */
const TONE_NEAR = 1;
/** "How many sound over it" stops counting here. */
const OVER_CAP = 3;
const GHOST_STEPS = [12, 19, 24, 28];
const HAUNTED_STEPS = [12, 19, 24];
const GHOST_LOUD = 0.8;
/** "Nearby" is this long, centred on the note, so a quiet verse is not measured against a loud chorus. */
const NEARBY = 10;
/** The strongest notes nearby: this quantile of them. */
const STRONG = 0.9;
/** A note's score counts for its length up to this, plus LENGTH_BASE so short notes count too. */
const LENGTH_CAP = 0.2;
const LENGTH_CAP_NO_AUDIO = 0.5;
const LENGTH_BASE = 0.1;
/** Cost per semitone of a leap beyond LEAP_FREE, fading over LEAP_FADE seconds of rest. */
const LEAP_COST = 0.06;
const LEAP_FREE = 2;
const LEAP_COST_NO_AUDIO = 0.003;
const LEAP_FREE_NO_AUDIO = 4;
const LEAP_FADE = 0.5;
/**
 * With a recording: cost of coming back in after a rest, so that one weak bass or piano note does not
 * fill a gap in the solo. It starts at ENTRY_REST seconds of rest and is whole ENTRY_FADE later.
 */
const ENTRY_COST = 0.2;
const ENTRY_REST = 0.1;
const ENTRY_FADE = 0.3;
/** The lead's range: all but this share of its surest notes at either end. A note costs RANGE_COST per octave outside it. */
const RANGE_EDGE = 0.1;
const RANGE_COST = 1;
/** A sure note counts toward the range for its length up to this many seconds. */
const RANGE_LENGTH = 1;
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
 * How strongly each of a note's first harmonics sounds in the recording: natural log, 0 for the
 * loudest. A piano or bass note under a horn is weak in the upper ones even when the model is sure
 * of it. Null when the recording is silent.
 */
function toneOf(notes: NoteEvent[], { samples, sampleRate }: LeadAudio): number[][] | null {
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
  if (!(loudest > 0)) return null;
  return levels.map((l) => Array.from(l, (v) => Math.log(v / loudest + TONE_FLOOR)));
}

/** How much each note sounds like the lead, times how long it sounds. Below zero: leave it out. */
function scoresOf(notes: NoteEvent[], audio: LeadAudio | null): number[] {
  if (haveOdds(notes)) return scoresFrom(notes, notes.map((n) => n.odds), LENIENCE_CLOSE);
  const harmonics = audio ? toneOf(notes, audio) : null;
  const tone = harmonics?.map((l) => l.reduce((a, b) => a + b, 0) / l.length);
  let from = 0, to = 0;
  const odds = notes.map((n, i) => {
    while (notes[from].startTimeSeconds < n.startTimeSeconds - NEARBY / 2) from++;
    while (to < notes.length && notes[to].startTimeSeconds <= n.startTimeSeconds + NEARBY / 2) to++;
    const near = notes.slice(from, to);
    const strong = quantile(near.map((x) => x.amplitude), STRONG);
    const loud = strong > 0 ? n.amplitude / strong : 1;
    const height = (n.pitchMidi - quantile(near.map((x) => x.pitchMidi), 0.5)) / 12;
    if (!harmonics || !tone) {
      return loud + HEIGHT_WEIGHT * height - THRESHOLD_NO_AUDIO;
    }

    const end = n.startTimeSeconds + n.durationSeconds;
    let stronger = 0, higher = 0, ghost = 0, haunted = 0;
    for (let k = from; k < to; k++) {
      const m = notes[k];
      const shared = Math.min(end, m.startTimeSeconds + m.durationSeconds) - Math.max(n.startTimeSeconds, m.startTimeSeconds);
      if (k === i || shared <= 0) continue;
      const step = n.pitchMidi - m.pitchMidi;
      if (tone[k] > tone[i]) stronger += shared / n.durationSeconds;
      if (step < 0 && tone[k] > tone[i] - TONE_NEAR) higher += shared / n.durationSeconds;
      if (GHOST_STEPS.includes(step) && m.amplitude > GHOST_LOUD * n.amplitude) ghost = 1;
      if (HAUNTED_STEPS.includes(-step)) haunted = 1;
    }
    const w = WEIGHTS;
    return (
      w.start + w.loud * loud + w.height * height + w.length * Math.log(n.durationSeconds) +
      w.tone * (tone[i] - quantile(tone.slice(from, to), STRONG)) +
      w.first * (harmonics[i][0] - tone[i]) + w.fifth * (harmonics[i][HARMONICS - 1] - tone[i]) +
      w.stronger * Math.min(stronger, OVER_CAP) + w.higher * Math.min(higher, OVER_CAP) +
      w.ghost * ghost + w.haunted * haunted
    );
  });
  if (!harmonics) return notes.map((n, i) => odds[i] * countedLength(n, LENGTH_CAP_NO_AUDIO));
  return scoresFrom(notes, odds, LENIENCE);
}

const countedLength = (n: NoteEvent, cap: number) => Math.min(n.durationSeconds, cap) + LENGTH_BASE;

/** Scores out of odds: a note counts for its length, and for less outside the range the lead mostly plays. */
function scoresFrom(notes: NoteEvent[], odds: number[], lenience: number): number[] {
  const [low, high] = rangeOf(notes, odds);
  return notes.map((n, i) => {
    const outside = Math.max(0, low - n.pitchMidi, n.pitchMidi - high) / 12;
    return (odds[i] + lenience - RANGE_COST * outside) * countedLength(n, LENGTH_CAP);
  });
}

/** Notes of the careful listen come with odds, which beat anything worked out here. */
const haveOdds = (notes: NoteEvent[]): notes is LeadNote[] => notes.every((n) => Number.isFinite((n as LeadNote).odds));

/** The lowest and highest pitch the lead mostly plays, from the notes more likely its own than not. */
function rangeOf(notes: NoteEvent[], odds: number[]): [number, number] {
  const sure = notes
    .map((n, i) => ({ pitch: n.pitchMidi, odds: odds[i], weight: Math.min(n.durationSeconds, RANGE_LENGTH) / (1 + Math.exp(-odds[i])) }))
    .filter((n) => n.odds > 0)
    .sort((a, b) => a.pitch - b.pitch);
  const all = sure.reduce((sum, n) => sum + n.weight, 0);
  const at = (share: number) => {
    let sum = 0;
    return sure.find((n) => (sum += n.weight) >= share * all)?.pitch;
  };
  return [at(RANGE_EDGE) ?? -Infinity, at(1 - RANGE_EDGE) ?? Infinity];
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
  const leapCost = audio ? LEAP_COST : LEAP_COST_NO_AUDIO, leapFree = audio ? LEAP_FREE : LEAP_FREE_NO_AUDIO;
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
      const leap = leapCost * Math.max(0, Math.abs(n.pitchMidi - p.pitchMidi) - leapFree) * Math.exp(-rest / LEAP_FADE);
      const entry = audio ? ENTRY_COST * Math.min(1, Math.max(0, rest - ENTRY_REST) / ENTRY_FADE) : 0;
      const total = best[j] - cut - leap - entry;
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

/** True when a single line needs no lead picked: a vocal or bass stem holds one line, and a bass part follows the bass. */
export const isPlainLine = (source: string, instrument: InstrumentId): boolean =>
  source === "vocals" || source === "bass" || playsBass(instrument);

/** From this up, dettato's word that a quick note is one of its own is taken (docs/lead-line.md). */
const SURE = 0.7;

/** The shortest note listened for in a played line, in model frames (about 80 ms): solos are quicker than the default for chords. */
export const LINE_NOTE_FRAMES = 7;

/**
 * What the studio writes for a part that plays one note at a time. From a whole band (the mix, or
 * the "everything else" stem) that is the lead line. A vocal or bass stem holds one line already,
 * and a bass part follows the strongest low note, so those are only cleaned up.
 */
export function singleLine(
  notes: NoteEvent[],
  from: {
    source: string;
    instrument: InstrumentId;
    audio?: LeadAudio | null;
    /** The notes are dettato's, from the server (src/lib/split/notes.ts) or close.ts: their amplitude is how sure it was. */
    graded?: boolean;
  }
): NoteEvent[] {
  if (isPlainLine(from.source, from.instrument)) return cleanMonoLine(notes);
  const line = pickLead(notes, from.audio ?? null);
  return cleanMonoLine(line, {
    played: true,
    restruck: from.audio ? restrikes(from.audio) : undefined,
    sure: from.graded ? (n) => n.amplitude > SURE : undefined,
  });
}
