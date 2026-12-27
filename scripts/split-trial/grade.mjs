// Notes right / in the answer + extra, for: the mix with the lead picker, the separated part, the part recorded alone.
import { createRequire } from "node:module"; import { readFileSync, existsSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process";
import { registerTsLoader } from "../eval-cello/lib/ts-loader.mjs"; registerTsLoader();
const bp = createRequire(import.meta.url)("../eval-cello/lib/bp-node.cjs");
const { pickLead } = await import("../../src/lib/transcribe/lead.ts"); const { cleanMonoLine } = await import("../../src/lib/transcribe/monoline.ts");
const [dir, stems] = process.argv.slice(2); const key = JSON.parse(readFileSync(dir + "/key.json", "utf8"));
const load = (f) => { const b = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-ac", "1", "-ar", "22050", "-f", "f32le", "-"], { maxBuffer: 1 << 28 }); return new Float32Array(new Uint8Array(b).buffer); };
const D = { onset: 0.5, frame: 0.3, minLen: 7, melodia: false, minHz: bp.midiToHz(36), maxHz: bp.midiToHz(96) };
const rows = [];
for (const [name, { target, notes }] of Object.entries(key)) {
  const row = { name, target };
  for (const [how, f] of [["mix", `${dir}/mix/${name}.wav`], ["split", `${stems}/${name}/${target}.wav`], ["alone", `${dir}/${name}.dry.wav`]]) {
    if (!existsSync(f)) { row[how] = "missing"; continue; }
    const a = load(f); let peak = 0; for (const v of a) peak = Math.max(peak, Math.abs(v)); if (peak < 0.01) { row[how] = "silent"; continue; }
    const g = 0.5 / peak; if (how !== "mix") for (let i = 0; i < a.length; i++) a[i] *= g;
    const found = bp.notesFrom(await bp.getRaw(a), D).notes; const got = how === "alone" ? cleanMonoLine(found) : cleanMonoLine(pickLead(found, { samples: a, sampleRate: 22050 }));
    const used = new Set(); let hit = 0;
    for (const [t, , p] of notes) { let b = -1, bd = 0.12; got.forEach((n, i) => { const d = Math.abs(n.startTimeSeconds - t); if (!used.has(i) && n.pitchMidi === p && d <= bd) { b = i; bd = d; } }); if (b >= 0) { used.add(b); hit++; } }
    row[how] = `${hit}/${notes.length} +${got.length - hit} F1 ${((2 * hit) / (notes.length + got.length)).toFixed(2)}`;
  }
  rows.push(row); console.log(JSON.stringify(row));
}
