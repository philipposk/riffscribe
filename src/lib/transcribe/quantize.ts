/**
 * Raw model notes → readable rhythm.
 *
 * The model gives note start/stop in seconds, which is unreadable as sheet
 * music. Here we snap everything to a musical grid (16ths by default), merge
 * notes that start together into chords, fill the gaps with rests, cut
 * everything at bar lines, and express each duration as real note values
 * (quarter, dotted eighth, …) tied together when needed.
 */
import { beatGrid, feelOf, placeSwung, SWING_LEAST, swung } from "./beatGrid";
import { placePlayed } from "./playedRhythm";
import type { NoteEvent, TranscriptionSettings } from "../types";

export interface SheetNote {
  midi: number;
  /** True when this note is the continuation of a tie from the previous slot. */
  tied: boolean;
  /** How loud it was played, 0..1. */
  amp?: number;
  /** Played much shorter than the value it is written as: a staccato dot. */
  short?: boolean;
  /** The first or the last note of a phrase, which the player breathes after. */
  phrase?: "start" | "end";
  /** Filled in later by the tab fretter. */
  string?: number;
  fret?: number;
}

export interface SheetSlot {
  /** 1, 2, 4, 8, 16, 32 — a whole note is 1. */
  value: number;
  dots: 0 | 1;
  notes: SheetNote[]; // empty = rest
  /** Position from the start of the piece, in grid units. */
  startUnits: number;
  lengthUnits: number;
}

export interface SheetBar {
  index: number;
  slots: SheetSlot[];
}

export interface Sheet {
  bars: SheetBar[];
  bpm: number;
  timeSignature: [number, number];
  unitsPerBar: number;
  /** Units per whole note (= quantize division). */
  division: number;
  /**
   * Song time of the first bar line. Earlier than the offset asked for when
   * notes start before it, so a pickup gets a bar of its own.
   */
  offsetSeconds?: number;
  /** The recording's beats, when the sheet was laid out on them. */
  beats?: number[];
  /** Set when it swings: written in even eighths, the second one played this far into the beat. */
  swing?: number;
}

/**
 * The shortest note that may carry a dot.
 *
 * A dotted eighth is a rhythm someone played. A dotted sixteenth, at a grid
 * this fine, is almost always a note that arrived a fraction late — and
 * writing it out turns ordinary timing into a thicket of dots and ties that
 * reads as far harder than the music is. Below this, round instead.
 */
const SHORTEST_DOTTED = 8;

/** Durations expressible as one notehead, in grid units, largest first. */
function representable(division: number) {
  const out: { units: number; value: number; dots: 0 | 1 }[] = [];
  for (const value of [1, 2, 4, 8, 16, 32]) {
    const base = division / value;
    if (!Number.isInteger(base) || base < 1) continue;
    out.push({ units: base, value, dots: 0 });
    if (value <= SHORTEST_DOTTED && base * 1.5 >= 1 && Number.isInteger(base * 1.5)) {
      out.push({ units: base * 1.5, value, dots: 1 });
    }
  }
  return out.sort((a, b) => b.units - a.units);
}

/** Split `units` into the fewest tied note values. */
function decompose(units: number, table: ReturnType<typeof representable>) {
  const parts: { value: number; dots: 0 | 1; units: number }[] = [];
  let left = units;
  let guard = 0;
  while (left > 0 && guard++ < 64) {
    const pick = table.find((t) => t.units <= left);
    if (!pick) break;
    parts.push(pick);
    left -= pick.units;
  }
  return parts;
}

/**
 * Where bar 1 starts, moved back by whole bars when notes begin before the
 * offset asked for. Snapping those notes to the first bar line instead stacks
 * a sung pickup into one chord on beat 1 and throws its rhythm away.
 */
export function effectiveOffset(
  notes: NoteEvent[],
  s: Pick<TranscriptionSettings, "bpm" | "timeSignature" | "offsetSeconds" | "quantizeDivision" | "beats">
): number {
  if (!notes.length) return s.offsetSeconds;
  let first = Infinity;
  for (const n of notes) if (n.startTimeSeconds < first) first = n.startTimeSeconds;
  const division = s.quantizeDivision || 16;
  const [beatsPerBar, beatValue] = s.timeSignature;
  const grid = beatGrid(s);
  // a note a hair early still snaps onto the bar line; only move it for real pickups
  if (Math.round(grid.at(first) * (division / beatValue)) >= 0) return s.offsetSeconds;
  if (s.beats?.length) return grid.time(-Math.ceil(-grid.at(first) / beatsPerBar - 1e-9) * beatsPerBar);
  const secondsPerBar = (60 / s.bpm) * beatsPerBar;
  return s.offsetSeconds - Math.ceil((s.offsetSeconds - first) / secondsPerBar - 1e-9) * secondsPerBar;
}

/**
 * How a single line picks one note where several sound at once. "highest" keeps the top
 * note (a chordal part's melody); "louder" keeps the stronger one, for a line already
 * cleaned up as one voice, where the higher note is as often the model's octave ghost.
 */
export type MonoStrategy = "louder" | "highest";

/** A note this much weaker than the held note it sits inside, and this short, is dropped (as in cleanMonoLine). */
const CONTAINED_DROP_AMP = 0.5;
const CONTAINED_DROP_SEC = 0.12;

/**
 * Where a phrase ends: silence this long, and the next note at least a beat after this one. Checked against the
 * phrases marked by hand in 456 jazz solos (docs/rhythm.md).
 */
const BREATH_SECONDS = 0.27;
const BREATH_BEATS = 1;
/** Silence inside a phrase is how a note was played, not a rest to write, unless it is longer than this, in beats. */
const SHORTEST_REST = 0.5;
/** A note filling less than this much of its written value gets a staccato dot. */
const SHORT = 0.45;
/** Shorter phrases than this carry no slur. */
const PHRASE_NOTES = 3;

/** The eighth a swung note stops nearest to, in sixteenths. */
function nearestEighth(beats: number, swing: number): number {
  const whole = Math.floor(beats), f = beats - whole;
  return 4 * whole + (f < swing / 2 ? 0 : f < (1 + swing) / 2 ? 2 : 4);
}

export function quantize(notes: NoteEvent[], s: TranscriptionSettings & { monoStrategy?: MonoStrategy }): Sheet {
  const division = s.quantizeDivision || 16;
  const [beatsPerBar, beatValue] = s.timeSignature;
  const unitsPerBeat = division / beatValue;
  const unitsPerBar = Math.round(beatsPerBar * unitsPerBeat);
  const table = representable(division);
  const offsetSeconds = effectiveOffset(notes, s);
  const grid = beatGrid({ ...s, offsetSeconds });
  const beats = s.beats?.length ? s.beats : undefined;

  // 1. snap to the grid
  type Ev = { start: number; end: number; midi: number; amp: number; sec: number; short?: boolean; phrase?: "start" | "end" };
  let events: Ev[] = notes.map((n) => {
    const start = Math.max(0, Math.round(grid.at(n.startTimeSeconds) * unitsPerBeat));
    const end = Math.max(start + 1, Math.round(grid.at(n.startTimeSeconds + n.durationSeconds) * unitsPerBeat));
    return { start, end, midi: n.pitchMidi + s.transposeSemitones, amp: n.amplitude, sec: n.durationSeconds };
  });

  // A swung line is written in the eighths a player reads, not in the sixteenths it happens to land near,
  // unless the sheet is asked to say how it was played.
  const inOrder = [...notes].sort((a, b) => a.startTimeSeconds - b.startTimeSeconds);
  const onsets = inOrder.map((n) => grid.at(n.startTimeSeconds));
  const feel = beats && s.monophonic && division === 16 && beatValue === 4 ? feelOf(onsets) : undefined;
  if (feel) {
    const at = (s.rhythm === "played" ? placePlayed(onsets, s.bpm) : placeSwung(onsets, feel)).map((b) => Math.max(0, Math.round(b * 4)));
    let from = 0;
    events = inOrder.map((n, i) => {
      const stop = grid.at(n.startTimeSeconds + n.durationSeconds);
      const next = onsets[i + 1] ?? Infinity;
      const silence = (inOrder[i + 1]?.startTimeSeconds ?? Infinity) - n.startTimeSeconds - n.durationSeconds;
      const breath = silence > BREATH_SECONDS && next - onsets[i] >= BREATH_BEATS;
      const e: Ev = { start: at[i], end: at[i + 1] ?? Infinity, midi: n.pitchMidi + s.transposeSemitones, amp: n.amplitude, sec: n.durationSeconds };
      if (breath || next - stop > SHORTEST_REST) {
        e.end = Math.min(e.end, Math.max(at[i] + 2, nearestEighth(stop - feel.late, feel.swing)));
        if (breath && e.end === at[i + 1] && e.end - e.start >= 4) e.end -= 2;
      } else {
        e.short = e.end - e.start >= 2 && stop - onsets[i] < (SHORT * (e.end - e.start)) / 4;
      }
      e.end = Math.max(e.start + 1, e.end);
      if (i === from) e.phrase = "start";
      if (breath) { e.phrase = "end"; from = i + 1; }
      return e;
    });
    // A phrase of a note or two needs no slur.
    for (let a = 0, b = 0; b < events.length; b++) {
      if (events[b].phrase !== "end") continue;
      if (b - a + 1 < PHRASE_NOTES) { events[a].phrase = undefined; events[b].phrase = undefined; }
      a = b + 1;
    }
  }

  if (s.monophonic) {
    // One note at a time. On a shared onset keep the top note, or for a line written
    // from a voice the louder one. A later note cuts the one before it; on a voice
    // line a short, much weaker note wholly inside a held one is dropped instead.
    const louder = s.monoStrategy === "louder";
    events.sort((a, b) => a.start - b.start || (louder ? b.amp - a.amp || b.midi - a.midi : b.midi - a.midi));
    const mono: Ev[] = [];
    for (const e of events) {
      const prev = mono[mono.length - 1];
      if (prev && e.start === prev.start) continue; // already have the note this onset keeps
      if (prev && e.start < prev.end) {
        if (louder && e.end <= prev.end && e.amp < CONTAINED_DROP_AMP * prev.amp && e.sec < CONTAINED_DROP_SEC) continue;
        prev.end = e.start;
      }
      if (!prev || e.end > e.start) mono.push(e);
    }
    events = mono.filter((e) => e.end > e.start);
  }

  if (events.length === 0) {
    // a full bar of rest, in real note values, so the bar adds up to the time signature
    let at = 0;
    const slots: SheetSlot[] = decompose(unitsPerBar, table).map((part) => {
      const slot: SheetSlot = { value: part.value, dots: part.dots, notes: [], startUnits: at, lengthUnits: part.units };
      at += part.units;
      return slot;
    });
    return { bars: [{ index: 0, slots }], bpm: s.bpm, timeSignature: s.timeSignature, unitsPerBar, division, offsetSeconds, beats };
  }

  // 2. build slot boundaries wherever anything starts or stops, plus bar lines
  const totalUnits = Math.ceil(Math.max(...events.map((e) => e.end)) / unitsPerBar) * unitsPerBar;
  const boundaries = new Set<number>([0, totalUnits]);
  for (const e of events) { boundaries.add(e.start); boundaries.add(e.end); }
  for (let u = 0; u <= totalUnits; u += unitsPerBar) boundaries.add(u);
  const points = [...boundaries].filter((u) => u >= 0 && u <= totalUnits).sort((a, b) => a - b);

  // 3. one slot per gap between boundaries, carrying whatever sounds there
  const raw: { start: number; length: number; notes: SheetNote[] }[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const length = points[i + 1] - start;
    if (length <= 0) continue;
    const sounding = events.filter((e) => e.start <= start && e.end > start);
    raw.push({
      start,
      length,
      notes: sounding
        .sort((a, b) => a.midi - b.midi)
        .map((e) => ({ midi: e.midi, tied: e.start < start, amp: e.amp, ...(e.short && { short: true }), ...(e.phrase && { phrase: e.phrase }) })),
    });
  }

  // 4. break every slot into real note values, split at bar lines
  const bars: SheetBar[] = [];
  for (const slot of raw) {
    let cursor = slot.start;
    let remaining = slot.length;
    let first = true;
    while (remaining > 0) {
      const barIndex = Math.floor(cursor / unitsPerBar);
      const barEnd = (barIndex + 1) * unitsPerBar;
      const chunk = Math.min(remaining, barEnd - cursor);
      for (const part of decompose(chunk, table)) {
        while (bars.length <= barIndex) bars.push({ index: bars.length, slots: [] });
        bars[barIndex].slots.push({
          value: part.value,
          dots: part.dots,
          startUnits: cursor,
          lengthUnits: part.units,
          notes: slot.notes.map((n) => ({ ...n, tied: n.tied || !first })),
        });
        cursor += part.units;
        first = false;
      }
      remaining -= chunk;
    }
  }

  return { bars, bpm: s.bpm, timeSignature: s.timeSignature, unitsPerBar, division, offsetSeconds, beats, swing: feel && feel.swing >= SWING_LEAST ? feel.swing : undefined };
}

/**
 * When each written beat sounds, in song time. Index N here is the Nth beat of
 * the generated score, which is what the play-along highlight tracks. The
 * sheet's own bar line wins over `offsetSeconds`, which is only a fallback for
 * a sheet made before it carried one.
 */
export function slotTimeline(sheet: Sheet, fallbackOffsetSeconds: number) {
  const offsetSeconds = sheet.offsetSeconds ?? fallbackOffsetSeconds;
  const [, beatValue] = sheet.timeSignature;
  const unitsPerBeat = sheet.division / beatValue;
  const grid = beatGrid({ bpm: sheet.bpm, offsetSeconds, beats: sheet.beats });
  const at = (units: number) => grid.time(swung(units / unitsPerBeat, sheet.swing));
  const out: { start: number; end: number }[] = [];
  for (const bar of sheet.bars) {
    for (const slot of bar.slots) {
      out.push({ start: at(slot.startUnits), end: at(slot.startUnits + slot.lengthUnits) });
    }
  }
  return out;
}

/** Of a note's written length, how much of it sounds: nearly all, up to a repeat of itself, or played short. */
const SOUNDS = 0.97, BEFORE_REPEAT = 0.85, STACCATO = 0.5;

/**
 * The sheet played as it stands: every written note in time, at the written length, in an even tempo that
 * starts with the first bar. Pitches are the written ones, moved by `-shift`.
 */
export function writtenNotes(sheet: Sheet, shift = 0): NoteEvent[] {
  const even = evenly(sheet);
  const times = slotTimeline(even, 0);
  const out: NoteEvent[] = [];
  const open = new Map<number, NoteEvent>();
  const gate = new Map<NoteEvent, number>();
  let i = 0;
  for (const bar of even.bars) {
    for (const slot of bar.slots) {
      const { start, end } = times[i++];
      for (const n of slot.notes) {
        const held = n.tied ? open.get(n.midi) : undefined;
        if (held) { held.durationSeconds = end - held.startTimeSeconds; continue; }
        const before = open.get(n.midi);
        if (before && start - before.startTimeSeconds - before.durationSeconds < 1e-6) {
          gate.set(before, Math.min(gate.get(before)!, BEFORE_REPEAT));
        }
        const note = { startTimeSeconds: start, durationSeconds: end - start, pitchMidi: n.midi - shift, amplitude: n.amp ?? 0.7 };
        open.set(n.midi, note);
        gate.set(note, n.short ? STACCATO : SOUNDS);
        out.push(note);
      }
    }
  }
  for (const [note, part] of gate) note.durationSeconds *= part;
  return out;
}

/** The same sheet in an even tempo that starts with its first bar. */
export function evenly(sheet: Sheet): Sheet {
  return { ...sheet, beats: undefined, offsetSeconds: 0 };
}
