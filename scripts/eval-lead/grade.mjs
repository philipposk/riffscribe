#!/usr/bin/env node
/**
 * Grades a part the studio wrote against the notes that were really played.
 *
 *   node scripts/eval-lead/grade.mjs answer.json part.mid [more.mid ...]
 *   node scripts/eval-lead/grade.mjs answer.json --align any.mid --bpm 160 [--swing 0.6] > aligned.json
 *
 * The answer is a JSON list of notes, `{ midi, t }`: concert pitch and start in seconds in the
 * recording. A published score gives beats instead, `{ midi, q0 }` in quarter notes; `--align` turns
 * those into seconds by following notes the studio already found, so grade a different run with it
 * where you can. Pitch must match exactly and the start within 0.12 s.
 *
 * Answers taken from published sheet music, and the recordings, stay out of this repo.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import toneMidi from "@tonejs/midi";
import { noteF1 } from "../eval-cello/lib/metrics.mjs";

/** The notes of every track in a MIDI file, in time order. */
export function midiNotes(bytes) {
  const midi = new toneMidi.Midi(bytes);
  return midi.tracks
    .flatMap((t) => t.notes.map((n) => ({ midi: n.midi, t: n.time })))
    .sort((a, b) => a.t - b.t || a.midi - b.midi);
}

/** Right, missed and extra notes, matched the way the cello eval does it. */
export function grade(written, answer, tolerance = 0.12) {
  const events = (notes) => notes.map((n) => ({ startTimeSeconds: n.t, pitchMidi: n.midi }));
  const { f1, matches } = noteF1(events(written), events(answer), { onsetTol: tolerance });
  const hit = new Set(matches.map((m) => m.truth));
  return { right: hit.size, total: answer.length, extra: written.length - hit.size, f1, missed: answer.filter((_, i) => !hit.has(i)) };
}

/** Quarter notes to beats of real time, with the off-beat at `swing` of the beat (0.5 is straight). */
const swung = (q, swing) => {
  const beat = Math.floor(q), f = q - beat;
  return beat + (f <= 0.5 ? (f / 0.5) * swing : swing + ((f - 0.5) / 0.5) * (1 - swing));
};

const median = (a) => {
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Puts a score's notes (`q0`, in quarter notes) at seconds in a recording. First the one start time
 * that lands the most notes on found ones, then a local correction for players who push and drag.
 * Notes that fall outside `[0, seconds]` are dropped.
 */
export function alignAnswer(score, found, { bpm, swing = 0.5, seconds }) {
  const beat = 60 / bpm;
  const byPitch = new Map();
  for (const n of found) byPitch.set(n.midi, [...(byPitch.get(n.midi) ?? []), n.t]);
  const nearest = (midi, t) => (byPitch.get(midi) ?? []).reduce((b, x) => (Math.abs(x - t) < Math.abs(b) ? x - t : b), Infinity);
  const base = score.map((n) => beat * swung(n.q0, swing));

  let start = 0, most = -1;
  for (let a = -base[base.length - 1]; a <= seconds; a += 0.04) {
    let hits = 0;
    score.forEach((n, i) => {
      const t = a + base[i];
      if (t >= 0 && t <= seconds && Math.abs(nearest(n.midi, t)) < 0.1) hits++;
    });
    if (hits > most) [most, start] = [hits, a];
  }

  let times = base.map((t) => start + t);
  for (const [window, tolerance] of [[24, 0.25], [12, 0.18], [8, 0.12]]) {
    const off = score.map((n, i) => nearest(n.midi, times[i]));
    times = times.map((t, i) => {
      const near = off.filter((d, k) => Math.abs(d) < tolerance && Math.abs(score[k].q0 - score[i].q0) <= window);
      return near.length >= 3 ? t + median(near) : t;
    });
  }
  return score.map((n, i) => ({ ...n, t: times[i] })).filter((n) => n.t >= 0 && n.t <= seconds);
}

function main(argv) {
  const flag = (name) => {
    const i = argv.indexOf(name);
    return i < 0 ? undefined : argv.splice(i, 2)[1];
  };
  const align = flag("--align"), bpm = Number(flag("--bpm")), swing = Number(flag("--swing") ?? 0.5);
  const [answerFile, ...parts] = argv;
  if (!answerFile || (align ? !(bpm > 0) : !parts.length)) {
    console.error("usage: grade.mjs answer.json part.mid [...]\n       grade.mjs answer.json --align any.mid --bpm 160 [--swing 0.6]");
    return 1;
  }
  const answer = JSON.parse(readFileSync(answerFile, "utf8"));
  if (align) {
    const found = midiNotes(readFileSync(align));
    if (!found.length) throw new Error(`${align} has no notes to align to`);
    console.log(JSON.stringify(alignAnswer(answer, found, { bpm, swing, seconds: found[found.length - 1].t + 0.5 })));
    return 0;
  }
  if (!answer.every((n) => Number.isFinite(n.t))) throw new Error(`${answerFile} has notes without a time "t": run --align first`);
  for (const p of parts) {
    const g = grade(midiNotes(readFileSync(p)), answer);
    console.log(`${p}: right ${g.right}/${g.total}, extra ${g.extra}, F1 ${g.f1.toFixed(2)}`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
