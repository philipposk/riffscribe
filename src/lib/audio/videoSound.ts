/**
 * The sound of a phone's screen recording (or any mp4/mov video), without the picture.
 *
 * A video can be hundreds of megabytes, nearly all of it picture, and browsers disagree about
 * decoding sound straight out of one. So the AAC track is lifted out as it is, not re-encoded,
 * into a plain .aac file: each frame gets the 7-byte ADTS header that format needs. Only the
 * index and the sound are read, never the picture.
 */

export const SILENT_VIDEO_MESSAGE =
  "That video has no sound in it. Record it again with the song playing out loud, not muted.";

export class SilentVideoError extends Error {
  constructor() {
    super(SILENT_VIDEO_MESSAGE);
    this.name = "SilentVideoError";
  }
}

export function isVideoFile(file: { name: string; type: string }): boolean {
  return file.type.startsWith("video/") || (!file.type && /\.(mov|mp4|m4v)$/i.test(file.name));
}

type Box = { type: string; start: number; end: number };

const fourcc = (v: DataView, at: number) =>
  String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
const u64 = (v: DataView, at: number) => v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4);

/** The box header at the start of `v`; size 0 means "to the end of the file". */
function header(v: DataView, at: number, left: number): { type: string; head: number; size: number } | null {
  if (left < 8) return null;
  let size = v.getUint32(at);
  let head = 8;
  if (size === 1) {
    if (left < 16) return null;
    size = u64(v, at + 8);
    head = 16;
  } else if (size === 0) size = left;
  return size < head || size > left ? null : { type: fourcc(v, at + 4), head, size };
}

function boxes(v: DataView, { start, end }: { start: number; end: number }): Box[] {
  const out: Box[] = [];
  for (let at = start; at < end; ) {
    const h = header(v, at, end - at);
    if (!h) break;
    out.push({ type: h.type, start: at + h.head, end: at + h.size });
    at += h.size;
  }
  return out;
}

function dig(v: DataView, from: Box, ...path: string[]): Box | undefined {
  let box: Box | undefined = from;
  for (const type of path) box = box && boxes(v, box).find((b) => b.type === type);
  return box;
}

/** The index ("moov"), found by hopping over the picture and sound data. */
async function readIndex(file: Blob): Promise<DataView | null> {
  for (let at = 0; at < file.size; ) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    if (head.byteLength < 8) return null;
    const wide = head.getUint32(0) === 1 && head.byteLength >= 16;
    const size = wide ? u64(head, 8) : head.getUint32(0) || file.size - at;
    if (size < 8) return null;
    if (fourcc(head, 4) === "moov") return new DataView(await file.slice(at + (wide ? 16 : 8), at + size).arrayBuffer());
    at += size;
  }
  return null;
}

type AacConfig = { profile: number; rate: number; channels: number };

/** AAC settings from the "esds" descriptor, or null when the track is not AAC that ADTS can carry. */
function aacConfig(v: DataView, entry: Box): AacConfig | null {
  if (entry.type !== "mp4a") return null;
  // QuickTime nests esds at different depths depending on the version, so look for its name.
  let at = entry.start;
  while (at + 8 <= entry.end && fourcc(v, at) !== "esds") at++;
  at += 8; // the name, then version and flags
  const descriptor = () => {
    const tag = v.getUint8(at++);
    let size = 0;
    for (let i = 0; i < 4; i++) {
      const b = v.getUint8(at++);
      size = (size << 7) | (b & 0x7f);
      if (!(b & 0x80)) break;
    }
    return { tag, size };
  };
  if (at + 24 > entry.end || descriptor().tag !== 3) return null;
  const flags = v.getUint8(at + 2);
  at += 3;
  if (flags & 0x80) at += 2;
  if (flags & 0x40) at += 1 + v.getUint8(at);
  if (flags & 0x20) at += 2;
  if (descriptor().tag !== 4) return null;
  at += 13;
  const info = descriptor();
  if (info.tag !== 5 || info.size < 2) return null;
  const bits = v.getUint16(at);
  const object = bits >> 11;
  const rate = (bits >> 7) & 15;
  const channels = (bits >> 3) & 15;
  // Only plain AAC (Main, LC, SSR, LTP) at a listed rate fits an ADTS header.
  if (object < 1 || object > 4 || rate > 12 || channels < 1 || channels > 7) return null;
  return { profile: object - 1, rate, channels };
}

type Track = { config: AacConfig; chunks: { at: number; sizes: number[] }[]; bytes: number };

function readTrack(v: DataView, stbl: Box): Track | null {
  const kids = boxes(v, stbl);
  const table = (type: string) => kids.find((b) => b.type === type);
  const stsd = table("stsd"), stsz = table("stsz"), stsc = table("stsc");
  const co = table("stco") ?? table("co64");
  if (!stsd || !stsz || !stsc || !co) return null;
  const entry = boxes(v, { start: stsd.start + 8, end: stsd.end })[0];
  const config = entry && aacConfig(v, entry);
  if (!config) return null;

  const fixed = v.getUint32(stsz.start + 4);
  const count = v.getUint32(stsz.start + 8);
  const runs = v.getUint32(stsc.start + 4);
  const chunkCount = v.getUint32(co.start + 4);
  const chunks: Track["chunks"] = [];
  let sample = 0, run = 0, bytes = 0;
  for (let c = 0; c < chunkCount && sample < count; c++) {
    while (run + 1 < runs && v.getUint32(stsc.start + 8 + (run + 1) * 12) <= c + 1) run++;
    const per = v.getUint32(stsc.start + 8 + run * 12 + 4);
    const sizes: number[] = [];
    for (let i = 0; i < per && sample < count; i++, sample++) {
      const size = fixed || v.getUint32(stsz.start + 12 + sample * 4);
      sizes.push(size);
      bytes += size;
    }
    chunks.push({ at: co.type === "co64" ? u64(v, co.start + 8 + c * 8) : v.getUint32(co.start + 8 + c * 4), sizes });
  }
  return sample ? { config, chunks, bytes } : null;
}

function adts({ profile, rate, channels }: AacConfig, frame: number): Uint8Array<ArrayBuffer> {
  const size = frame + 7;
  return new Uint8Array([
    0xff, 0xf1,
    (profile << 6) | (rate << 2) | (channels >> 2),
    ((channels & 3) << 6) | (size >> 11),
    (size >> 3) & 0xff,
    ((size & 7) << 5) | 0x1f,
    0xfc,
  ]);
}

/**
 * The sound of a video as an .aac file of the same name. Anything that is not a video, or whose
 * sound is stored some other way, comes back untouched for the browser's own decoder to try.
 */
export async function soundOf(file: File): Promise<File> {
  if (!isVideoFile(file)) return file;
  let track: Track | null = null;
  let sounds = 0;
  try {
    const v = await readIndex(file);
    if (!v) return file;
    const all = { start: 0, end: v.byteLength };
    // A recording made in pieces keeps its index in each piece: leave that to the decoder.
    if (boxes(v, all).some((b) => b.type === "mvex")) return file;
    for (const trak of boxes(v, all).filter((b) => b.type === "trak")) {
      const hdlr = dig(v, trak, "mdia", "hdlr");
      if (!hdlr || fourcc(v, hdlr.start + 8) !== "soun") continue;
      sounds++;
      const stbl = dig(v, trak, "mdia", "minf", "stbl");
      const t = stbl && readTrack(v, stbl);
      // With the microphone on there can be two: the song is the one with more in it.
      if (t && (!track || t.bytes > track.bytes)) track = t;
    }
  } catch (e) {
    if (e instanceof RangeError) return file; // a damaged index
    throw e;
  }
  if (!sounds) throw new SilentVideoError();
  if (!track) return file;

  const out: Uint8Array<ArrayBuffer>[] = [];
  for (const { at, sizes } of track.chunks) {
    const total = sizes.reduce((a, b) => a + b, 0);
    const data = new Uint8Array(await file.slice(at, at + total).arrayBuffer());
    if (data.length < total) break; // cut off: keep what is there
    let from = 0;
    for (const size of sizes) {
      if (size) out.push(adts(track.config, size), data.subarray(from, from + size));
      from += size;
    }
  }
  if (!out.length) return file;
  return new File(out, file.name.replace(/\.[^.]+$/, "") + ".aac", { type: "audio/aac", lastModified: file.lastModified });
}
