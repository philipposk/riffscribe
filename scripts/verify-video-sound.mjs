#!/usr/bin/env node
/**
 * The sound lifted out of a screen recording is exactly the sound that was in it.
 *
 * Run with: node --experimental-strip-types scripts/verify-video-sound.mjs [video…]
 * The container cases are built by hand. With ffmpeg on the machine, real mov and mp4 files are made too and
 * the decoded sound compared sample for sample. Any videos given are extracted and reported.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

let mod, errors;
try {
  mod = await import("../src/lib/audio/videoSound.ts");
  errors = await import("../src/components/studio/errors.ts");
} catch (e) {
  console.log("FAIL: could not load the code:", e?.message ?? e);
  process.exit(1);
}
const { soundsOf, describeSong, isVideoFile, SilentVideoError, SILENT_VIDEO_MESSAGE } = mod;

let failed = 0;
const ok = (cond, msg) => {
  if (!cond) { failed++; console.log("FAIL:", msg); } else console.log("ok:", msg);
};

const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x, i * 4)); return b; };
const box = (type, ...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(body.length + 8), Buffer.from(type, "latin1"), body]);
};
/** The plain .aac among the choices. */
const soundOf = async (f) => (await soundsOf(f)).find((x) => x.name.endsWith(".aac"));
const zeros = (n) => Buffer.alloc(n);
// AAC-LC, 44.1 kHz, stereo
const esds = box("esds", u32(0), Buffer.from([3, 25, 0, 0, 0, 4, 17, 0x40, ...zeros(12), 5, 2, 0x12, 0x10, 6, 1, 2]));
const trak = (handler, ...stbl) =>
  box("trak", box("mdia", box("mdhd", u32(0, 0, 0, 44100, 5120, 0)), box("hdlr", zeros(8), Buffer.from(handler, "latin1"), zeros(12)), box("minf", box("stbl", ...stbl))));
const sound = (sizes, perChunk, offsets, format = "mp4a") => trak("soun",
  box("stsd", u32(0, 1), box(format, zeros(28), esds)),
  box("stts", u32(0, 1, sizes.length, 1024)),
  box("stsz", u32(0, 0, sizes.length, ...sizes)),
  box("stsc", u32(0, perChunk.length, ...perChunk.flat())),
  box("stco", u32(0, offsets.length, ...offsets)));
const ftyp = box("ftyp", Buffer.from("qt  \0\0\0\0", "latin1"));
const video = (bytes, name = "Song.mov", type = "video/quicktime") => new File([bytes], name, { type });
const bytesOf = async (f) => Buffer.from(await f.arrayBuffer());
/** The frames of an ADTS stream, without their headers. */
const frames = (b) => {
  const out = [];
  for (let at = 0; at < b.length; ) {
    if (b[at] !== 0xff || b[at + 1] !== 0xf1) return null;
    const size = ((b[at + 3] & 3) << 11) | (b[at + 4] << 3) | (b[at + 5] >> 5);
    out.push(b.subarray(at + 7, at + size));
    at += size;
  }
  return out;
};

// Five sound frames in three chunks (2, 2, 1), with picture data between them.
const data = [[1, 1, 1], [2, 2], [3, 3, 3, 3], [4], [5, 5]].map((x) => Buffer.from(x));
const mdat = box("mdat", data[0], data[1], zeros(50), data[2], data[3], zeros(9), data[4]);
const base = ftyp.length + 8;
const track = sound(data.map((d) => d.length), [[1, 2, 1], [3, 1, 1]], [base, base + 55, base + 69]);
const whole = Buffer.concat([ftyp, mdat, box("moov", trak("vide"), track)]);
const got = await soundOf(video(whole));
const f = frames(await bytesOf(got));
ok(got.name === "Song.aac" && got.type === "audio/aac", "a video's sound keeps its name");
ok(f?.length === 5 && f.every((x, i) => x.equals(data[i])), "every sound frame is there, in order, without the picture");
const head = await bytesOf(got);
ok(((head[2] >> 2) & 15) === 4 && (((head[2] & 1) << 2) | (head[3] >> 6)) === 2, "44.1 kHz stereo is carried over");

const small = sound([1], [[1, 1, 1]], [base + 57]);
const two = await soundOf(video(Buffer.concat([ftyp, mdat, box("moov", small, track)])));
ok(frames(await bytesOf(two))?.length === 5, "of two sound tracks, the fuller one is used");

const err = await soundOf(video(Buffer.concat([ftyp, mdat, box("moov", trak("vide"))]))).catch((e) => e);
ok(err instanceof SilentVideoError && errors.humanError(err, "decode") === SILENT_VIDEO_MESSAGE, "a video without sound says so, and only that");

const choices = await soundsOf(video(whole));
ok(choices.map((x) => x.name).join() === "Song.m4a,Song.aac,Song.mov", "an m4a is tried first, then aac, then the video itself");
const spatial = await soundsOf(video(Buffer.concat([ftyp, mdat, box("moov", sound([90], [[1, 1, 1]], [base], "apac"), track)])));
ok(frames(await bytesOf(spatial[1]))?.length === 5, "an iPhone's spatial copy never wins over the AAC track");
ok((await describeSong(video(whole))) === "mov, 0.0 MB, qt container, sound: mp4a", "a file that will not open is described");
ok((await describeSong(new File(["<!DOCTYPE html><html>"], "song.mp3"))).includes("a web page"), "a web page saved as an mp3 is called that");
const same = async (file) => { const all = await soundsOf(file); return all.length === 1 && all[0] === file; };
ok(await same(new File([whole], "song.m4a", { type: "audio/mp4" })), "a sound file is left alone");
const { isProtectedAudio } = await import("../src/lib/audio/protected.ts");
const locked = await soundsOf(video(Buffer.concat([ftyp, mdat, box("moov", sound([1], [[1, 1, 1]], [base], "enca"))])));
ok(isProtectedAudio(await locked[0].arrayBuffer()), "a locked video is still seen as copy-protected");
ok(await same(video(Buffer.from("not a video at all, just words"))), "something else named .mov is left to the decoder");
ok(isVideoFile({ name: "a.MOV", type: "" }) && !isVideoFile({ name: "a.mp4", type: "audio/mp4" }), "the type wins over the name");
let threw = null;
for (let n = 0; n < whole.length; n++) {
  try { await soundsOf(video(whole.subarray(0, n))); } catch (e) { if (!(e instanceof SilentVideoError)) threw = e; }
}
ok(!threw, `a file cut off anywhere never crashes${threw ? `: ${threw}` : ""}`);

const ff = (...args) => spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { maxBuffer: 1 << 28 });
if (ff("-version").status === 0) {
  const dir = mkdtempSync(join(tmpdir(), "video-sound-"));
  try {
    for (const [name, rate, ch, extra] of [["a.mov", 44100, 2, []], ["b.mp4", 48000, 1, ["-movflags", "+faststart"]], ["c.mov", 48000, 2, ["-c:a", "alac"]], ["d.mov", 48000, 2, ["-c:a", "pcm_s16le"]]]) {
      const path = join(dir, name);
      const made = ff("-f", "lavfi", "-i", "testsrc=s=160x120:r=15:d=4", "-f", "lavfi", "-i", `aevalsrc=0.4*sin(2*PI*(220+60*t)*t):s=${rate}:d=4`,
        "-ac", String(ch), "-c:v", "mpeg4", "-c:a", "aac", ...extra, path);
      const pcm = (...input) => ff(...input, "-f", "s16le", "-").stdout;
      // the video's own start offset is ignored so both begin at the first frame
      const want = pcm("-ignore_editlist", "1", "-flags2", "+skip_manual", "-i", path, "-vn");
      const all = await soundsOf(video(readFileSync(path), name));
      for (const x of all.slice(0, -1)) {
      const out = join(dir, x.name);
      writeFileSync(out, await bytesOf(x));
      const have = pcm("-flags2", "+skip_manual", "-i", out);
      ok(made.status === 0 && have.length > rate * ch * 2 * 3.9 && have.equals(want), `${name}: ffmpeg decodes the same samples from ${x.name} (${have.length} and ${want.length} bytes)`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else console.log("skip: no ffmpeg here, so no real videos were made");

for (const p of process.argv.slice(2)) {
  const f = video(readFileSync(p), basename(p));
  console.log(`${p}: ${(await soundsOf(f)).map((x) => `${x.name} (${x.size} bytes)`).join(", ")}; ${await describeSong(f)}`);
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nall video-sound checks passed");
