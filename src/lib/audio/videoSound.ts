/**
 * The sound of a phone's screen recording (or any mp4/mov video), without the picture.
 *
 * A video can be hundreds of megabytes, nearly all of it picture, and browsers disagree about
 * decoding sound straight out of one. So the sound track is lifted out as it is, not re-encoded,
 * into a sound-only .m4a, with a plain .aac (each frame behind its own 7-byte ADTS header) as the
 * second choice. Only the index and the sound are read, never the picture.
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

type Track = {
  /** The sound format's four-letter name, "mp4a" for AAC. */
  format: string;
  config: AacConfig | null;
  /** The tables that describe the sound, copied as they are. */
  tables: Uint8Array<ArrayBuffer>[];
  timescale: number;
  duration: number;
  chunks: { at: number; first: number; count: number; bytes: number }[];
  sizeOf: (sample: number) => number;
  bytes: number;
};

function readTrack(v: DataView, mdia: Box): Track | null {
  const mdhd = dig(v, mdia, "mdhd");
  const stbl = dig(v, mdia, "minf", "stbl");
  if (!mdhd || !stbl) return null;
  const kids = boxes(v, stbl);
  const table = (type: string) => kids.find((b) => b.type === type);
  const stsd = table("stsd"), stts = table("stts"), stsz = table("stsz"), stsc = table("stsc");
  const co = table("stco") ?? table("co64");
  if (!stsd || !stts || !stsz || !stsc || !co) return null;
  const entry = boxes(v, { start: stsd.start + 8, end: stsd.end })[0];
  if (!entry) return null;

  const fixed = v.getUint32(stsz.start + 4);
  const count = v.getUint32(stsz.start + 8);
  const sizeOf = (sample: number) => fixed || v.getUint32(stsz.start + 12 + sample * 4);
  const runs = v.getUint32(stsc.start + 4);
  const chunkCount = v.getUint32(co.start + 4);
  const chunks: Track["chunks"] = [];
  let sample = 0, run = 0, total = 0;
  for (let c = 0; c < chunkCount && sample < count; c++) {
    while (run + 1 < runs && v.getUint32(stsc.start + 8 + (run + 1) * 12) <= c + 1) run++;
    const n = Math.min(v.getUint32(stsc.start + 8 + run * 12 + 4), count - sample);
    let bytes = 0;
    if (fixed) bytes = fixed * n;
    else for (let i = 0; i < n; i++) bytes += sizeOf(sample + i);
    chunks.push({ at: co.type === "co64" ? u64(v, co.start + 8 + c * 8) : v.getUint32(co.start + 8 + c * 4), first: sample, count: n, bytes });
    sample += n;
    total += bytes;
  }
  if (!total) return null;
  const wide = v.getUint8(mdhd.start) === 1;
  return {
    format: entry.type,
    config: aacConfig(v, entry),
    tables: [stsd, stts, stsc, stsz].map((b) => box(b.type, new Uint8Array(v.buffer as ArrayBuffer, v.byteOffset + b.start, b.end - b.start))),
    timescale: v.getUint32(mdhd.start + (wide ? 20 : 12)),
    duration: wide ? u64(v, mdhd.start + 24) : v.getUint32(mdhd.start + 16),
    chunks,
    sizeOf,
    bytes: total,
  };
}

const u32 = (...n: number[]) => {
  const out = new DataView(new ArrayBuffer(n.length * 4));
  n.forEach((x, i) => out.setUint32(i * 4, x));
  return new Uint8Array(out.buffer);
};
const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function box(type: string, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const size = parts.reduce((a, p) => a + p.length, 8);
  const out = new Uint8Array(size);
  out.set(u32(size));
  out.set(text(type), 4);
  let at = 8;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** A sound-only MP4 around the same sound: the shape browsers know best, and it can carry any format. */
function m4a(t: Track, data: Uint8Array<ArrayBuffer>[]): Uint8Array<ArrayBuffer>[] {
  const brand = box("ftyp", text("M4A "), u32(0), text("M4A mp42isom"));
  const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  const length = Math.min(t.duration, 0xffffffff);
  const index = (from: number) => {
    let at = from;
    const offsets = t.chunks.map((c) => { const here = at; at += c.bytes; return here; });
    return box("moov",
      box("mvhd", u32(0, 0, 0, t.timescale, length, 0x10000, 0x01000000, 0, 0), matrix, u32(0, 0, 0, 0, 0, 0, 2)),
      box("trak",
        box("tkhd", u32(7, 0, 0, 1, 0, length, 0, 0, 0, 0x01000000), matrix, u32(0, 0)),
        box("mdia",
          box("mdhd", u32(0, 0, 0, t.timescale, length, 0x55c40000)),
          box("hdlr", u32(0, 0), text("soun"), u32(0, 0, 0), new Uint8Array(1)),
          box("minf",
            box("smhd", u32(0, 0)),
            box("dinf", box("dref", u32(0, 1), box("url ", u32(1)))),
            box("stbl", ...t.tables, box("stco", u32(0, offsets.length, ...offsets)))))));
  };
  // the index is as long wherever the sound starts, so measure it first
  const start = brand.length + index(0).length + 8;
  return [brand, index(start), u32(t.bytes + 8), text("mdat"), ...data];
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

/** The sound tracks of a video, the likeliest to be the song first. Null when the index cannot be read. */
async function soundTracks(file: Blob): Promise<{ sounds: number; tracks: Track[]; pieces: boolean } | null> {
  try {
    const v = await readIndex(file);
    if (!v) return null;
    const top = boxes(v, { start: 0, end: v.byteLength });
    const tracks: Track[] = [];
    let sounds = 0;
    for (const trak of top.filter((b) => b.type === "trak")) {
      const mdia = dig(v, trak, "mdia");
      const hdlr = mdia && dig(v, mdia, "hdlr");
      if (!mdia || !hdlr || fourcc(v, hdlr.start + 8) !== "soun") continue;
      sounds++;
      const t = readTrack(v, mdia);
      if (t) tracks.push(t);
    }
    // With the microphone on there can be two: the song is the one with more in it. Newer iPhones
    // can add a spatial copy only Apple's own players read, so AAC goes first.
    tracks.sort((a, b) => Number(b.format === "mp4a") - Number(a.format === "mp4a") || b.bytes - a.bytes);
    return { sounds, tracks, pieces: top.some((b) => b.type === "mvex") };
  } catch (e) {
    if (e instanceof RangeError) return null; // a damaged index
    throw e;
  }
}

/**
 * What to try decoding for a song, best first. A sound file is only ever itself. A video gives its
 * sound as an .m4a, then as plain .aac, then the video as it came.
 */
export async function soundsOf(file: File): Promise<File[]> {
  if (!isVideoFile(file)) return [file];
  const found = await soundTracks(file);
  // A recording made in pieces keeps an index in each piece: leave that to the decoder.
  if (!found || found.pieces) return [file];
  if (!found.sounds) throw new SilentVideoError();
  const track = found.tracks[0];
  if (!track) return [file];

  const data: Uint8Array<ArrayBuffer>[] = [];
  for (const { at, bytes } of track.chunks) {
    const part = new Uint8Array(await file.slice(at, at + bytes).arrayBuffer());
    if (part.length < bytes) return [file]; // cut off
    data.push(part);
  }
  const named = (parts: Uint8Array<ArrayBuffer>[], ext: string, type: string) =>
    new File(parts, `${file.name.replace(/\.[^.]+$/, "")}.${ext}`, { type, lastModified: file.lastModified });
  const out = [named(m4a(track, data), "m4a", "audio/mp4")];
  const { config } = track;
  if (config) {
    const frames = track.chunks.flatMap(({ first, count }, c) => {
      let from = 0;
      return Array.from({ length: count }, (_, i) => track.sizeOf(first + i)).flatMap((size) => {
        const frame = data[c].subarray(from, (from += size));
        return size ? [adts(config, size), frame] : [];
      });
    });
    out.push(named(frames, "aac", "audio/aac"));
  }
  return [...out, file];
}

/** What a file that would not open is made of, for the error message: "mov, 48.2 MB, sound: mp4a + apac". */
export async function describeSong(file: File): Promise<string> {
  const start = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const words = String.fromCharCode(...start);
  const kind = /^\s*<(!doctype|html|\?xml)/i.test(words) ? "a web page, not a song" : words.slice(4, 8) === "ftyp" ? `${words.slice(8, 12).trim()} container` : "";
  const found = words.slice(4, 8) === "ftyp" ? await soundTracks(file) : null;
  return [
    file.name.match(/\.([^.]{1,5})$/)?.[1].toLowerCase() || file.type || "no file type",
    file.size ? `${(file.size / 1e6).toFixed(1)} MB` : "empty",
    kind,
    found && `sound: ${found.tracks.map((t) => t.format).join(" + ") || "none readable"}${found.pieces ? ", in pieces" : ""}`,
  ].filter(Boolean).join(", ");
}
