/**
 * Spotting copy-protected (DRM) audio before the decoder sees it.
 *
 * Songs saved from a streaming service are often ordinary-looking .m4a files whose
 * samples are encrypted. No browser can decode them, and the decoder's own error says
 * nothing about why. The MP4 container does say: each track names its sample format,
 * and a protected one is "enca" (common encryption) or "drms" (older iTunes files).
 * This only reads that label. It does not, and must not, try to unlock anything.
 */
const PROTECTED_FORMATS = new Set(["enca", "drms"]);

export const PROTECTED_FILE_MESSAGE =
  "This song is copy-protected, so Riffscribe can't read the sound in it. Files saved from a streaming " +
  "service are usually locked like this. Use an unlocked copy: a download you bought, a file from the artist, or a rip of your own CD.";

export class ProtectedFileError extends Error {
  constructor() {
    super(PROTECTED_FILE_MESSAGE);
    this.name = "ProtectedFileError";
  }
}

type Box = { type: string; start: number; end: number };

function boxes(view: DataView, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = view.getUint32(at);
    const type = fourcc(view, at + 4);
    let header = 8;
    if (size === 1) {
      if (at + 16 > to) break;
      size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12);
      header = 16;
    } else if (size === 0) {
      size = to - at; // runs to the end
    }
    if (size < header || at + size > to) break; // damaged: leave it to the decoder
    out.push({ type, start: at + header, end: at + size });
    at += size;
  }
  return out;
}

function fourcc(view: DataView, at: number) {
  return String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
}

function find(view: DataView, within: Box | undefined, type: string): Box | undefined {
  return within && boxes(view, within.start, within.end).find((b) => b.type === type);
}

/** True for an MP4/M4A whose sound is all encrypted. False for anything else, including files that are not MP4. */
export function isProtectedAudio(bytes: ArrayBuffer): boolean {
  const view = new DataView(bytes);
  if (view.byteLength < 12 || fourcc(view, 4) !== "ftyp") return false;
  const moov = boxes(view, 0, view.byteLength).find((b) => b.type === "moov");
  if (!moov) return false;
  let locked = false;
  for (const trak of boxes(view, moov.start, moov.end).filter((b) => b.type === "trak")) {
    const mdia = find(view, trak, "mdia");
    const hdlr = find(view, mdia, "hdlr");
    // version/flags (4), pre_defined (4), then the handler type
    if (!hdlr || hdlr.end - hdlr.start < 12 || fourcc(view, hdlr.start + 8) !== "soun") continue;
    const stsd = find(view, find(view, find(view, mdia, "minf"), "stbl"), "stsd");
    if (!stsd) continue;
    // version/flags (4), entry count (4), then the sample formats as boxes
    for (const entry of boxes(view, stsd.start + 8, stsd.end)) {
      if (!PROTECTED_FORMATS.has(entry.type)) return false; // one readable track is enough
      locked = true;
    }
  }
  return locked;
}
