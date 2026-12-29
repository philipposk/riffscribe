/**
 * What the server split can take out of a song: the 53 names the model knows (server/splitter),
 * less the single drums and bells nobody writes a part from, in the words a player would use.
 *
 * No imports from the app, so scripts/verify-split.mjs can load it as it is.
 */

export type PickGroup = "Voice" | "Wind and brass" | "Strings" | "Guitars and basses" | "Keys" | "Percussion";

export interface Pick {
  /** The model's own name for it. */
  id: string;
  label: string;
  group: PickGroup;
  /** Lowest and highest note to listen for (MIDI, sounding pitch). None: it has no pitches to write. */
  range?: [number, number];
  /** The wider part to try when this one comes out with notes missing. */
  family?: string;
}

export const PICKS: Pick[] = [
  { id: "vocal", label: "All voices", group: "Voice", range: [36, 96] },
  { id: "lead-vocal", label: "Lead singer", group: "Voice", range: [36, 96], family: "vocal" },
  { id: "back-vocal", label: "Backing singers", group: "Voice", range: [36, 96], family: "vocal" },

  { id: "wind", label: "All wind and brass", group: "Wind and brass", range: [26, 98] },
  { id: "brass", label: "All brass", group: "Wind and brass", range: [26, 90], family: "wind" },
  { id: "woodwind", label: "All woodwind", group: "Wind and brass", range: [34, 98], family: "wind" },
  { id: "trumpet", label: "Trumpet", group: "Wind and brass", range: [50, 90], family: "wind" },
  { id: "trombone", label: "Trombone", group: "Wind and brass", range: [34, 77], family: "wind" },
  { id: "french-horn", label: "French horn", group: "Wind and brass", range: [34, 79], family: "wind" },
  { id: "tuba", label: "Tuba", group: "Wind and brass", range: [26, 65], family: "wind" },
  { id: "saxophone", label: "Saxophone", group: "Wind and brass", range: [36, 92], family: "wind" },
  { id: "clarinet", label: "Clarinet", group: "Wind and brass", range: [38, 94], family: "wind" },
  { id: "flute", label: "Flute", group: "Wind and brass", range: [55, 98], family: "wind" },
  { id: "oboe", label: "Oboe", group: "Wind and brass", range: [56, 93], family: "wind" },
  { id: "bassoon", label: "Bassoon", group: "Wind and brass", range: [33, 77], family: "wind" },
  { id: "harmonica", label: "Harmonica", group: "Wind and brass", range: [48, 98], family: "wind" },

  { id: "bowed_strings", label: "All bowed strings", group: "Strings", range: [28, 100] },
  { id: "violin", label: "Violin", group: "Strings", range: [55, 100], family: "bowed_strings" },
  { id: "viola", label: "Viola", group: "Strings", range: [48, 91], family: "bowed_strings" },
  { id: "cello", label: "Cello", group: "Strings", range: [36, 84], family: "bowed_strings" },
  { id: "harp", label: "Harp", group: "Strings", range: [23, 103] },

  { id: "guitar", label: "All guitars", group: "Guitars and basses", range: [35, 88] },
  { id: "acoustic-guitar", label: "Acoustic guitar", group: "Guitars and basses", range: [35, 88], family: "guitar" },
  { id: "electric-guitar", label: "Electric guitar", group: "Guitars and basses", range: [35, 88], family: "guitar" },
  { id: "bass", label: "Bass", group: "Guitars and basses", range: [23, 67] },
  { id: "double-bass", label: "Double bass", group: "Guitars and basses", range: [23, 67], family: "bass" },
  { id: "banjo", label: "Banjo", group: "Guitars and basses", range: [48, 90] },
  { id: "mandolin", label: "Mandolin", group: "Guitars and basses", range: [55, 96] },
  { id: "ukulele", label: "Ukulele", group: "Guitars and basses", range: [55, 88] },
  { id: "dobro", label: "Dobro", group: "Guitars and basses", range: [35, 88], family: "guitar" },
  { id: "sitar", label: "Sitar", group: "Guitars and basses", range: [36, 88] },

  { id: "keys", label: "All keyboards", group: "Keys", range: [21, 108] },
  { id: "piano", label: "Piano", group: "Keys", range: [21, 108], family: "keys" },
  { id: "digital-piano", label: "Electric piano", group: "Keys", range: [21, 108], family: "keys" },
  { id: "organ", label: "Organ", group: "Keys", range: [24, 108], family: "keys" },
  { id: "harpsichord", label: "Harpsichord", group: "Keys", range: [29, 89], family: "keys" },
  { id: "accordion", label: "Accordion", group: "Keys", range: [29, 100], family: "keys" },
  { id: "synth", label: "Synth", group: "Keys", range: [21, 108], family: "keys" },

  { id: "marimba", label: "Marimba", group: "Percussion", range: [36, 96] },
  { id: "glockenspiel", label: "Glockenspiel", group: "Percussion", range: [79, 108] },
  { id: "drums", label: "Drums", group: "Percussion" },
  { id: "percussion", label: "Other percussion", group: "Percussion" },
];

export const PICK_GROUPS: PickGroup[] = [
  "Voice", "Wind and brass", "Strings", "Guitars and basses", "Keys", "Percussion",
];

export const pickOf = (id: string): Pick | undefined => PICKS.find((p) => p.id === id);

/** A voice or a horn sounds one note at a time, so notes over each other are a section, or misheard. */
export const oneNoteAtATime = (p: Pick): boolean => p.group === "Voice" || p.group === "Wind and brass";

/** A split that holds one picked part and everything around it. */
export type PickMode = `pick:${string}`;
/** The picked part, as something notes are written from. */
export type PickSource = `pick:${string}`;

/** Which instrument a split mode or a part's source was picked as; null for the other splits. */
export const pickedId = (s: string): string | null => (s.startsWith("pick:") ? s.slice(5) : null);

/**
 * Where a picked part goes among the stems. A voice, a bass and drums take the places the four-part
 * split gives them, so everything that already knows a singer or a bass line works on them too.
 */
export function placeOf(id: string): "vocals" | "bass" | "drums" | PickSource {
  if (id === "vocal" || id === "lead-vocal" || id === "back-vocal") return "vocals";
  if (id === "bass" || id === "double-bass") return "bass";
  if (id === "drums" || id === "percussion") return "drums";
  return `pick:${id}`;
}

/** The longest song the graphics card takes (MAX_SECONDS in server/splitter/app.py). */
export const MAX_SPLIT_SECONDS = 600;
