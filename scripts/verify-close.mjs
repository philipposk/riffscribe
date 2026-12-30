#!/usr/bin/env node
/**
 * Checks the careful listen (transcribe/close.ts): the windows cover the song, notes are read off the
 * model's maps where they should be, the odds decide the lead, it is only offered where it can run,
 * and the model file itself loads and hears a tune.
 * Run with: node --experimental-strip-types scripts/verify-close.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { registerTsLoader } from "./eval-cello/lib/ts-loader.mjs";

registerTsLoader();
const { CLOSE_RATE, CloseMaps, WINDOW, WINDOW_VALUES, windowCount, windowOf } = await import("../src/lib/transcribe/close.ts");
const { CLOSE_MODEL, canListenClosely, timeLeft } = await import("../src/lib/transcribe/closeListen.ts");
const { pickLead, singleLine } = await import("../src/lib/transcribe/lead.ts");
const check = async (name, fn) => { await fn(); console.log(`ok  ${name}`); };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, expected ${b}`);

const FRAMES = 400, KEYS = 88;
/** An answer for one window: `put(map, frame, midi, value)`. */
const blank = () => {
  const values = new Float32Array(WINDOW_VALUES);
  return { values, put: (map, frame, midi, v) => { values[(map * FRAMES + frame) * KEYS + midi - 21] = v; } };
};

await check("the windows hold every sample once, in order", () => {
  for (const length of [1, 5000, 64000, 64001, 200000, 1000000]) {
    const audio = Float32Array.from({ length }, (_, i) => i + 1);
    const all = new Float32Array(windowCount(length) * WINDOW);
    for (let i = 0; i < windowCount(length); i++) all.set(windowOf(audio, i), i * WINDOW);
    assert.equal(all.filter((v) => v !== 0).length, length);
    assert.equal(all[WINDOW / 2], 1, "the first window is centred on the start");
    assert.equal(all[WINDOW / 2 + length - 1], length);
  }
});

await check("a note is read across a window edge, with its length, its loudness and its odds", () => {
  const maps = new CloseMaps(16000 * 8);
  const a = blank(), b = blank();
  // window 0 ends at 4 s, song frame 200; the note runs from frame 190 to 220
  a.put(0, 390, 60, 0.9);
  for (let f = 390; f < 400; f++) { a.put(1, f, 60, 0.8); a.put(7, f, 60, 2); }
  for (let f = 0; f < 20; f++) { b.put(1, f, 60, 0.8); b.put(7, f, 60, 2); }
  for (let f = 389; f < 393; f++) a.put(6, f, 60, 1);
  maps.add(0, a.values);
  maps.add(1, b.values);
  const notes = maps.notes();
  assert.equal(notes.length, 1);
  near(notes[0].startTimeSeconds, 3.8, 0.011, "start");
  near(notes[0].durationSeconds, 0.6, 0.02, "length");
  near(notes[0].amplitude, 0.9, 1e-6, "loudness");
  near(notes[0].odds, 3, 0.11, "odds");
});

await check("a struck-again key makes two notes, a second voice its own, and keys out of range none", () => {
  const maps = new CloseMaps(16000 * 4);
  const a = blank();
  for (const f of [210, 230]) a.put(0, f, 65, 0.7);
  for (let f = 210; f < 250; f++) a.put(1, f, 65, 0.9);
  a.put(3, 215, 65, 0.6);
  for (let f = 215; f < 225; f++) a.put(4, f, 65, 0.9);
  a.put(0, 210, 30, 0.9);
  a.put(0, 300, 70, 0.2);
  maps.add(0, a.values);
  assert.deepEqual(maps.notes().map((n) => [n.pitchMidi, Math.round(n.startTimeSeconds * 50)]), [[65, 10], [65, 15], [65, 30]]);
});

await check("the odds pick the lead, whatever is louder", () => {
  const tune = [62, 64, 65, 67, 69], notes = [];
  tune.forEach((pitchMidi, i) => {
    notes.push({ startTimeSeconds: i, durationSeconds: 0.9, pitchMidi, amplitude: 0.4, odds: 3 });
    for (const p of [74, 77, 81]) notes.push({ startTimeSeconds: i + 0.02, durationSeconds: 0.9, pitchMidi: p, amplitude: 0.9, odds: -4 });
  });
  const audio = { samples: new Float32Array(5 * 22050), sampleRate: 22050 };
  assert.deepEqual(pickLead(notes, audio).map((n) => n.pitchMidi), tune);
  assert.deepEqual(singleLine(notes, { source: "mix", instrument: "guitar", audio, graded: true }).map((n) => n.pitchMidi), tune);
});

await check("it is offered on a computer with several cores only, and says how long is left", () => {
  const mac = { isolated: true, cores: 8, phone: false };
  assert.equal(canListenClosely(mac), true);
  for (const other of [{ isolated: false }, { cores: 2 }, { phone: true }]) assert.equal(canListenClosely({ ...mac, ...other }), false);
  assert.equal(timeLeft(0), "");
  assert.equal(timeLeft(23), "about 30 seconds left");
  assert.equal(timeLeft(65), "about 1 minute left");
  assert.equal(timeLeft(170), "about 3 minutes left");
});

await check("the model file loads and hears a tune", async () => {
  const ort = createRequire(import.meta.url)("onnxruntime-web");
  const tune = [60, 64, 67, 72], audio = new Float32Array(CLOSE_RATE * 4);
  tune.forEach((midi, i) => {
    const f = 440 * 2 ** ((midi - 69) / 12), length = 0.8 * CLOSE_RATE;
    for (let k = 0; k < length; k++) {
      const fade = Math.min(1, k / 80) * Math.exp((-3 * k) / length);
      for (let h = 1; h <= 6; h++) audio[Math.round((i * 0.9 + 0.2) * CLOSE_RATE) + k] += (0.2 * fade * Math.sin((2 * Math.PI * f * h * k) / CLOSE_RATE)) / h;
    }
  });
  const session = await ort.InferenceSession.create(readFileSync(new URL(`../public${CLOSE_MODEL}`, import.meta.url)), { executionProviders: ["wasm"] });
  const maps = new CloseMaps(audio.length);
  assert.equal(windowCount(audio.length), 1);
  const { maps: answer } = await session.run({ audio: new ort.Tensor("float32", windowOf(audio, 0), [1, WINDOW]) });
  assert.equal(answer.data.length, WINDOW_VALUES);
  maps.add(0, answer.data);
  const strong = maps.notes().filter((n) => n.amplitude > 0.5);
  assert.deepEqual(strong.map((n) => n.pitchMidi), tune);
  strong.forEach((n, i) => near(n.startTimeSeconds, i * 0.9 + 0.2, 0.03, "start"));
});
process.exit(0);
