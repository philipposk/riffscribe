/**
 * Sheet → alphaTex, alphaTab's native text format.
 *
 * alphaTab renders standard notation and tablature from the same source and
 * gives us a playback cursor for free, so this is what drives the on-screen
 * score. MusicXML/MIDI exports are generated separately for other apps.
 */
import type { Instrument } from "../types";
import type { Sheet, SheetNote, SheetSlot } from "./quantize";
import { spellScientific } from "./spelling";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function midiToScientific(midi: number) {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

// alphaTex clef names: C3 is the alto clef, C4 the tenor clef.
const CLEF_TOKEN: Record<string, string> = {
  treble: "Treble",
  bass: "Bass",
  alto: "C3",
  tenor: "C4",
  grand: "Treble",
};

function escapeTex(s: string) {
  return s.replace(/"/g, "'");
}

function beatFor(slot: SheetSlot, stringed: boolean, fifths: number, slur: (n: SheetNote) => string) {
  const dur = `${slot.value}${slot.dots ? "{d}" : ""}`;
  // on a fretted staff a note without a string/fret cannot be drawn — the
  // fretter already decided it is out of reach, so it becomes silence
  const usable = stringed ? slot.notes.filter((n) => n.string != null && n.fret != null) : slot.notes;
  if (!usable.length) return `r.${dur}`;

  const parts = usable.map((n) => {
    const marks = [n.tied && "t", n.short && !n.tied && "st", slur(n)].filter(Boolean).join(" ");
    const tie = marks && `{${marks}}`;
    if (stringed) return `${n.fret}.${n.string}${tie}`;
    // Spelled for the key, not always with sharps: a cellist reading E flat
    // minor should see E flat, not D sharp.
    return `${spellScientific(n.midi, fifths)}${tie}`;
  });
  return `(${parts.join(" ")}).${dur}`;
}

export interface TexOptions {
  title?: string;
  artist?: string;
  instrument: Instrument;
  capo?: number;
  /** e.g. "C" or "Aminor" */
  keySignature?: string;
  /** Key signature position, -7..7. Decides how accidentals are spelled. */
  fifths?: number;
  /** General MIDI program for playback. */
  midiProgram?: number;
  /** Staff name; defaults to the instrument's label. */
  trackName?: string;
  /** Prints the swing sign over the first bar: eighths are played long and short. */
  swing?: boolean;
  /** Clef for this staff, when it differs from the instrument's usual one. */
  clef?: Instrument["clef"];
}

/** One `\track` block — the staff header plus its bars. */
function trackBlock(sheet: Sheet, o: TexOptions, withMeta: boolean): string[] {
  const inst = o.instrument;
  const stringed = !!inst.tuning?.length;
  const lines: string[] = [];

  // The second name goes beside the staff, where alphaTab would cut "Guitar (6-string)" at ten letters.
  const name = o.trackName || inst.label;
  lines.push(`\\track "${escapeTex(name)}" "${escapeTex(name.replace(/\s*\(.*$/, "").slice(0, 14))}"`);
  lines.push(`\\instrument ${o.midiProgram ?? inst.gm}`);
  if (stringed) {
    lines.push(`\\staff{score tabs}`);
    lines.push(`\\tuning (${inst.tuning!.map(midiToScientific).join(" ")})`);
    if (o.capo) lines.push(`\\capo ${o.capo}`);
  } else {
    lines.push(`\\staff{score}`);
    lines.push(inst.id === "piano" ? `\\tuning piano` : `\\tuning voice`);
    lines.push(`\\clef ${CLEF_TOKEN[o.clef ?? inst.clef]}`);
  }

  // The phrase slurs are numbered from note to note.
  let phrase = 0;
  const slur = (n: SheetNote) => {
    if (!n.phrase || (n.tied && n.phrase === "start")) return "";
    if (n.phrase === "start") phrase++;
    return phrase ? `slur P${phrase}` : "";
  };
  const bars = sheet.bars.map((bar, i) => {
    const head: string[] = [];
    if (i === 0 && withMeta) {
      head.push(`\\ts ${sheet.timeSignature[0]} ${sheet.timeSignature[1]}`);
      if (o.swing) head.push(`\\tf triplet8th`);
      if (o.keySignature) head.push(`\\ks ${o.keySignature}`);
    }
    const beats = bar.slots.map((s) => beatFor(s, stringed, o.fifths ?? 0, slur));
    if (!beats.length) beats.push(`r.${sheet.timeSignature[1]}`);
    return [...head, ...beats].join(" ");
  });

  lines.push(bars.join(" |\n"));
  return lines;
}

export interface ScoreOptions {
  title?: string;
  artist?: string;
  bpm: number;
}

/** A score with one staff per part, so an ensemble reads as one piece. */
export function sheetsToAlphaTex(
  parts: { sheet: Sheet; options: TexOptions }[],
  meta: ScoreOptions
): string {
  if (!parts.length) return "";
  const lines: string[] = [
    `\\title "${escapeTex(meta.title || "Riffscribe transcription")}"`,
  ];
  if (meta.artist) lines.push(`\\subtitle "${escapeTex(meta.artist)}"`);
  lines.push(`\\tempo ${Math.round(meta.bpm)}`);
  lines.push(".");
  for (const p of parts) lines.push(...trackBlock(p.sheet, p.options, true));
  return lines.join("\n");
}

/** Convenience for a single part. */
export function sheetToAlphaTex(sheet: Sheet, o: TexOptions): string {
  return sheetsToAlphaTex([{ sheet, options: o }], {
    title: o.title,
    artist: o.artist,
    bpm: sheet.bpm,
  });
}

// Real key-signature spellings, indexed by circle-of-fifths position -7..+7.
// Deriving the name from `fifths` avoids nonsense like "D# major".
const MAJOR_KEYS = ["Cb", "Gb", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#"];
const MINOR_KEYS = ["Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#", "G#", "D#", "A#"];

export function keyToken(fifths: number, mode: "major" | "minor") {
  const i = Math.max(0, Math.min(14, fifths + 7));
  return mode === "minor" ? `${MINOR_KEYS[i]}minor` : MAJOR_KEYS[i];
}
