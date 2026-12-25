#!/usr/bin/env node
/**
 * Copy-protected songs are recognised from the MP4 container, and nothing else is mistaken for one.
 *
 * Run with: node --experimental-strip-types scripts/verify-protected.mjs [file…]
 * Any files given are checked too and reported, without failing the run.
 */
import { readFileSync } from "node:fs";

let mod, errors;
try {
  mod = await import("../src/lib/audio/protected.ts");
  errors = await import("../src/components/studio/errors.ts");
} catch (e) {
  console.log("FAIL: could not load the code:", e?.message ?? e);
  process.exit(1);
}
const { isProtectedAudio, ProtectedFileError, PROTECTED_FILE_MESSAGE } = mod;

let failed = 0;
const ok = (cond, msg) => {
  if (!cond) { failed++; console.log("FAIL:", msg); } else console.log("ok:", msg);
};

const box = (type, ...parts) => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
};
const zeros = (n) => Buffer.alloc(n);
const trak = (handler, ...formats) =>
  box("trak", box("mdia",
    box("hdlr", zeros(8), Buffer.from(handler, "latin1"), zeros(12)),
    box("minf", box("stbl", box("stsd", zeros(8), ...formats.map((f) => box(f, zeros(28))))))));
const ftyp = box("ftyp", Buffer.from("M4A \0\0\0\0", "latin1"));
const mp4 = (...traks) => Buffer.concat([ftyp, box("moov", ...traks), box("mdat", zeros(64))]);
const check = (b) => isProtectedAudio(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

ok(check(mp4(trak("soun", "enca"))), "an encrypted m4a is protected");
ok(check(mp4(trak("soun", "drms"))), "an old protected iTunes file is protected");
ok(check(Buffer.concat([ftyp, box("mdat", zeros(64)), box("moov", trak("soun", "enca"))])), "the index may sit at the end of the file");
ok(!check(mp4(trak("soun", "mp4a"))), "an ordinary m4a is not");
ok(!check(mp4(trak("soun", "alac"))), "an Apple Lossless m4a is not");
ok(!check(mp4(trak("soun", "enca"), trak("soun", "mp4a"))), "one readable sound track is enough");
ok(!check(mp4(trak("vide", "encv"), trak("soun", "mp4a"))), "locked video with readable sound is not");
ok(!check(Buffer.from("ID3 enca drms moov trak stsd")), "an mp3 that happens to hold those words is not");
ok(!check(zeros(0)) && !check(zeros(7)), "an empty or tiny file is not");
const whole = mp4(trak("soun", "enca"));
let threw = false;
for (let n = 0; n < whole.length; n++) { try { check(whole.subarray(0, n)); } catch { threw = true; } }
ok(!threw, "a file cut off anywhere never throws");

ok(errors.humanError(new ProtectedFileError(), "decode") === PROTECTED_FILE_MESSAGE, "the person is told it is copy-protected, and only that");
ok(errors.humanError(new Error("boom"), "decode").includes("(boom)"), "other decode errors keep their detail");

for (const f of process.argv.slice(2)) console.log(`${f}: ${check(readFileSync(f)) ? "protected" : "not protected"}`);

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nall protected-file checks passed");
