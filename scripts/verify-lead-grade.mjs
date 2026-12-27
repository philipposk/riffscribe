#!/usr/bin/env node
/**
 * Checks the grader behind the lead-line numbers (eval-lead/grade.mjs) on notes with a known answer.
 * Run with: node scripts/verify-lead-grade.mjs
 */
import assert from "node:assert/strict";
import toneMidi from "@tonejs/midi";
import { alignAnswer, grade, midiNotes } from "./eval-lead/grade.mjs";

const check = (name, fn) => { fn(); console.log(`ok  ${name}`); };
const TUNE = [62, 65, 69, 67, 64, 60, 62, 70, 69, 65, 64, 67, 72, 71, 69, 62];

check("counts right, missed and extra notes", () => {
  const answer = [{ midi: 60, t: 0 }, { midi: 62, t: 1 }, { midi: 64, t: 2 }];
  // one on time, one the right pitch but too late, one an octave out
  const g = grade([{ midi: 60, t: 0.1 }, { midi: 62, t: 1.2 }, { midi: 76, t: 2 }], answer);
  assert.deepEqual([g.right, g.total, g.extra], [1, 3, 2]);
  assert.deepEqual(g.missed.map((n) => n.midi), [62, 64]);
});

check("one written note cannot count for two repeats", () => {
  const g = grade([{ midi: 60, t: 0.05 }], [{ midi: 60, t: 0 }, { midi: 60, t: 0.1 }]);
  assert.deepEqual([g.right, g.extra], [1, 0]);
});

check("reads note starts from a MIDI file", () => {
  const midi = new toneMidi.Midi();
  midi.header.setTempo(160);
  const track = midi.addTrack();
  track.addNote({ midi: 64, time: 1.5, duration: 0.2 });
  track.addNote({ midi: 60, time: 0.5, duration: 0.2 });
  const notes = midiNotes(midi.toArray());
  assert.deepEqual(notes.map((n) => n.midi), [60, 64]);
  assert.ok(Math.abs(notes[1].t - 1.5) < 0.01);
});

check("aligns a score to a swung recording that slows down and has wrong notes", () => {
  const bpm = 120, swing = 0.6;
  // Four times round, eighth notes. The player starts 3 s in and ends up a quarter second late.
  const score = Array.from({ length: 64 }, (_, i) => ({ midi: TUNE[i % 16] + (i >> 4) % 3, q0: i / 2 }));
  const truth = score.map((n, i) => 3 + 0.5 * (Math.floor(n.q0) + (i % 2 ? swing : 0)) + (0.25 * i) / 63);
  const found = score.flatMap((n, i) => (i % 5 === 0 ? [{ midi: 40, t: truth[i] }] : [{ midi: n.midi, t: truth[i] }]));
  const aligned = alignAnswer(score, found, { bpm, swing, seconds: 25 });
  assert.equal(aligned.length, score.length);
  aligned.forEach((n, i) => assert.ok(Math.abs(n.t - truth[i]) < 0.06, `note ${i} is ${(n.t - truth[i]).toFixed(3)} s out`));
});
