/**
 * The notes the server writes for a wind or brass part (server/splitter/notes.py), as the studio's
 * own. Plain arithmetic, no imports but types.
 */
import type { NoteEvent } from "../types";

/** [start, length, MIDI pitch, how sure], seconds counted from the start of the sound that was sent. */
type Sent = [number, number, number, number];

const isSent = (n: unknown): n is Sent => Array.isArray(n) && n.length === 4 && n.every((v) => Number.isFinite(v));

/** `late`: seconds of silence the upload's MP3 put in front of the song. Null when no notes came. */
export function heardNotes(sent: unknown, late: number): NoteEvent[] | null {
  if (!Array.isArray(sent)) return null;
  return sent.filter(isSent).flatMap(([start, length, pitch, sure]) => {
    const from = Math.max(0, start - late), to = start - late + length;
    return to > from ? [{ startTimeSeconds: from, durationSeconds: to - from, pitchMidi: pitch, amplitude: sure }] : [];
  });
}
