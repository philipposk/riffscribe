#!/usr/bin/env node
/**
 * Checks that a single line written from a whole band is the lead instrument's (lead.ts), and that
 * solo recordings, vocal stems and bass parts are left to the plain clean-up.
 * Run with: node --experimental-strip-types scripts/verify-lead.mjs
 */
import assert from "node:assert/strict";
import { registerTsLoader } from "./eval-cello/lib/ts-loader.mjs";

registerTsLoader();
const { pickLead, playsAlone, singleLine, withoutOvertones } = await import("../src/lib/transcribe/lead.ts");
const { cleanMonoLine } = await import("../src/lib/transcribe/monoline.ts");
const { restrikes } = await import("../src/lib/transcribe/restrike.ts");

const SR = 22050;
const note = (startTimeSeconds, durationSeconds, pitchMidi, amplitude) => ({ startTimeSeconds, durationSeconds, pitchMidi, amplitude });
const pitches = (line) => line.map((n) => n.pitchMidi);
const check = (name, fn) => { fn(); console.log(`ok  ${name}`); };

// A held melody, one note a second, over chords and a bass that start twice as often.
const TUNE = [74, 77, 76, 72, 74, 69, 71, 72];
const melody = TUNE.map((p, i) => note(i, 0.95, p, 0.6));
const band = [];
for (let i = 0; i < TUNE.length * 2; i++) {
  band.push(note(i / 2 + 0.01, 0.45, 38 + (i % 3) * 5, 0.35));
  for (const p of [57, 60, 64]) band.push(note(i / 2 + 0.02, 0.4, p, 0.35));
}
const mix = [...band, ...melody];

/** The notes as sound: `gain(note)` loud, with six harmonics. */
function play(notes, seconds, gain) {
  const out = new Float32Array(Math.round(seconds * SR));
  for (const n of notes) {
    const f = 440 * 2 ** ((n.pitchMidi - 69) / 12);
    const start = Math.round(n.startTimeSeconds * SR), length = Math.round(n.durationSeconds * SR);
    for (let k = 0; k < length && start + k < out.length; k++) {
      const edge = Math.min(1, k / 200, (length - k) / 200);
      for (let h = 1; h <= 6; h++) out[start + k] += (gain(n) * edge * Math.sin((2 * Math.PI * f * h * k) / SR)) / h;
    }
  }
  return { samples: out, sampleRate: SR };
}
const audio = play(mix, 9, (n) => (melody.includes(n) ? 0.2 : 0.05));

check("the held melody comes out whole, with and without the recording", () => {
  for (const a of [null, audio]) {
    const line = pickLead(mix, a);
    assert.deepEqual(pitches(line), TUNE);
    assert.ok(line.every((n) => n.durationSeconds > 0.9), "a chord under a held note does not cut it off");
  }
});

check("notes never sound over each other, and the input is not touched", () => {
  const before = JSON.stringify(mix);
  const line = pickLead(mix, audio);
  for (let i = 1; i < line.length; i++) {
    assert.ok(line[i - 1].startTimeSeconds + line[i - 1].durationSeconds <= line[i].startTimeSeconds + 1e-9);
  }
  assert.equal(JSON.stringify(mix), before);
  assert.deepEqual(pickLead(mix, audio), line);
});

check("the recording decides when the model is equally sure of everything", () => {
  // the lead is under the pad, and only its sound says that it is the lead
  const low = [60, 62, 64, 62, 60, 59, 60, 62].map((p, i) => note(i, 0.9, p, 0.5));
  const pad = [0, 2, 4, 6].flatMap((t) => [67, 71].map((p) => note(t + 0.1, 1.8, p, 0.5)));
  const heard = play([...low, ...pad], 9, (n) => (low.includes(n) ? 0.3 : 0.01));
  assert.deepEqual(pitches(pickLead([...low, ...pad], heard)), pitches(low));
});

check("a quiet verse keeps its line beside a loud chorus", () => {
  const quiet = mix.map((n) => ({ ...n, amplitude: n.amplitude * 0.45 }));
  const loud = mix.map((n) => ({ ...n, startTimeSeconds: n.startTimeSeconds + 14 }));
  assert.deepEqual(pitches(pickLead([...quiet, ...loud])), [...TUNE, ...TUNE]);
});

check("the line rests through a long stretch of accompaniment", () => {
  const phrase = (at) => Array.from({ length: 10 }, (_, i) => note(at + i * 0.5, 0.45, 74 + (i % 3), 0.8));
  // 16 four-note chords: more notes than each note looks back over
  const chords = Array.from({ length: 16 }, (_, i) => [48, 52, 55, 59].map((p) => note(5 + i * 0.2, 0.18, p, 0.2))).flat();
  const both = [...phrase(0), ...phrase(8.4)];
  assert.deepEqual(pickLead([...chords, ...both]), both);
});

check("a note cut short keeps its pitch bends in time", () => {
  // two seconds long, bending up at 0.8 s, cut off by the next lead note at 1 s
  const bent = { ...note(0, 2, 74, 0.8), pitchBends: Array.from({ length: 100 }, (_, i) => (i < 40 ? 0 : 3)) };
  const under = [0, 0.5, 1, 1.5].flatMap((t) => [48, 52, 55].map((p) => note(t, 0.45, p, 0.2)));
  const [cut] = pickLead([bent, note(1, 1, 79, 0.9), ...under]);
  assert.equal(cut.durationSeconds, 1);
  assert.equal(cut.pitchBends.length, 50);
  assert.equal(cut.pitchBends.indexOf(3), 40);
});

check("one instrument recorded alone goes through whole, soft notes too", () => {
  const solo = melody.map((n, i) => ({ ...n, amplitude: i === 3 ? 0.1 : 0.7 }));
  assert.deepEqual(pickLead(solo), solo);
});

check("a horn's overtones are not notes, and do not cut its line", () => {
  const ghosts = [note(0.1, 0.2, TUNE[0] + 28, 0.3), note(3.05, 0.3, TUNE[3] + 12, 0.4), note(5.02, 0.2, TUNE[5] + 19, 0.35)];
  const heard = [...melody, ...ghosts];
  assert.deepEqual(withoutOvertones(heard), melody);
  assert.ok(playsAlone(withoutOvertones(heard)));
  assert.deepEqual(pitches(singleLine(withoutOvertones(heard), { source: "pick:wind", instrument: "guitar" })), TUNE);
});

check("real notes above a line stay, and a section is not one line", () => {
  // an octave as loud as the note under it, a third above it, and an octave after it has ended
  const kept = [note(0, 1, 60, 0.6), note(0.1, 0.5, 72, 0.55), note(2, 1, 60, 0.6), note(2.1, 0.5, 64, 0.2), note(3.1, 0.5, 72, 0.2)];
  assert.deepEqual(withoutOvertones(kept), kept);
  const section = melody.flatMap((n) => [n, { ...n, pitchMidi: n.pitchMidi - 4 }]);
  assert.equal(playsAlone(withoutOvertones(section)), false);
});

check("a note played again stays two notes, and a held one the model started twice is one", () => {
  // the model hears the same thing both times; only the first recording has a gap at 0.5 s
  const twice = [note(0, 0.49, 70, 0.7), note(0.5, 0.5, 70, 0.7)];
  const line = (sound) => singleLine(twice, { source: "pick:wind", instrument: "trumpet", audio: play(sound, 1.2, () => 0.2) });
  assert.deepEqual(pitches(line([note(0, 0.46, 70, 1), note(0.5, 0.5, 70, 1)])), [70, 70]);
  assert.deepEqual(pitches(line([note(0, 1, 70, 1)])), [70]);
  const restruck = restrikes(play([note(0, 0.46, 70, 1), note(0.5, 0.5, 70, 1)], 1.2, () => 0.2));
  assert.equal(restruck(twice[1]), true);
  assert.equal(restruck({ ...twice[1], durationSeconds: 0.08 }), false, "too short to tell");
});

check("quick notes of a solo stay; the scoop into a held note and the end of a held note do not", () => {
  const run = [70, 71, 73, 74, 76, 77].map((p, i) => note(i * 0.07, 0.065, p, 0.7));
  const from = { source: "pick:wind", instrument: "trumpet" };
  assert.deepEqual(pitches(singleLine(run, from)), pitches(run));
  assert.ok(cleanMonoLine(run).length < run.length, "a sung line still loses its slides");
  assert.deepEqual(pitches(singleLine([note(0, 0.1, 69, 0.6), note(0.1, 0.8, 70, 0.7)], from)), [70]);
  const dying = [note(0, 1, 70, 0.7), note(1.01, 0.2, 70, 0.6)];
  assert.equal(cleanMonoLine(dying, { played: true, restruck: () => true }).length, 1);
  assert.equal(cleanMonoLine([...dying, note(1.22, 0.4, 72, 0.7)], { played: true, restruck: () => true }).length, 3);
});

check("the band's low notes do not fill the soloist's rest", () => {
  // two phrases with a second and a half between them; the band plays on, as loud to the model
  const phrase = (t) => [70, 72, 74, 72, 70, 69].map((p, i) => note(t + i * 0.25, 0.24, p, 0.7));
  const solo = [...phrase(0), ...phrase(3)];
  const under = [0.1, 0.6, 1.1, 1.8, 2.3, 3.1, 3.6, 4.1].map((t, i) => note(t, 0.35, 48 + (i % 2) * 4, 0.7));
  const heard = play([...solo, ...under], 5, (n) => (solo.includes(n) ? 0.3 : 0.2));
  assert.deepEqual(pitches(pickLead([...solo, ...under], heard)), pitches(solo));
});

check("a quick note the server was sure of is not taken for a scoop or joined to the one before", () => {
  const run = (sure) => [note(0, 0.3, 67, 0.9), note(0.3, 0.1, 71, sure), note(0.4, 0.3, 72, 0.9), note(0.71, 0.1, 72, sure), note(0.82, 0.4, 74, 0.9)];
  const write = (sure, graded) => singleLine(run(sure), { source: "pick:trumpet", instrument: "guitar", graded }).map((n) => n.pitchMidi);
  assert.deepEqual(write(0.9, true), [67, 71, 72, 72, 74]);
  assert.deepEqual(write(0.5, true), [67, 72, 74]);
  assert.deepEqual(write(0.9, false), [67, 72, 74], "the studio's own loudness says nothing of the kind");
});

check("the studio picks the lead from the mix and the everything-else stem", () => {
  for (const source of ["mix", "other"]) {
    for (const instrument of ["trumpet", "guitar", "piano", "cello"]) {
      assert.deepEqual(pitches(singleLine(mix, { source, instrument, audio })), TUNE, `${source} ${instrument}`);
    }
  }
});

check("vocal and bass stems and bass parts only get the plain clean-up", () => {
  const plain = cleanMonoLine(mix);
  for (const from of [
    { source: "vocals", instrument: "cello" },
    { source: "bass", instrument: "guitar" },
    { source: "mix", instrument: "bass" },
    { source: "mix", instrument: "bass-5" },
    { source: "mix", instrument: "double-bass" },
  ]) assert.deepEqual(singleLine(mix, { ...from, audio }), plain, JSON.stringify(from));
});

check("nothing in, nothing out; silence and broken notes do no harm", () => {
  assert.deepEqual(pickLead([]), []);
  assert.deepEqual(pickLead([note(NaN, 1, 60, 0.5), note(0, 0, 60, 0.5)]), []);
  const silent = pickLead(mix, { samples: new Float32Array(SR * 9), sampleRate: SR });
  assert.ok(silent.length > 0 && silent.every((n) => Number.isFinite(n.durationSeconds)));
  assert.ok(pickLead(mix, { samples: new Float32Array(0), sampleRate: SR }).length > 0);
});

console.log("lead: all checks passed");
