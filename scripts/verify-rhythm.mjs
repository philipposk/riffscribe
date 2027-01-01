#!/usr/bin/env node
/**
 * Checks that the written rhythm follows the players: beats that speed up and slow down, swung eighths,
 * phrases and breaths, and the sheet played back as it is written.
 *
 * Run with: node --experimental-strip-types scripts/verify-rhythm.mjs
 */
import { registerHooks } from "node:module";
import * as alphaTab from "@coderline/alphatab";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.[cm]?[jt]s$/.test(spec) && ctx.parentURL?.includes("/src/")) spec += ".ts";
    return next(spec, ctx);
  },
});

const { estimateTempo } = await import("../src/lib/audio/analyze.ts");
const { beatGrid, beatsFor, feelOf, halfBeatOn } = await import("../src/lib/transcribe/beatGrid.ts");
const { tappedSettings, tidyTaps } = await import("../src/lib/transcribe/tapBeat.ts");
const { quantize, slotTimeline, evenly, writtenNotes } = await import("../src/lib/transcribe/quantize.ts");
const { engraveParts, partsToTex, writtenShift } = await import("../src/lib/transcribe/engrave.ts");
const { barsToRange } = await import("../src/lib/transcribe/compare.ts");
const { sheetToMusicXml } = await import("../src/lib/transcribe/musicxml.ts");
const { DEFAULT_SETTINGS, INSTRUMENTS } = await import("../src/lib/types.ts");

let failed = 0;
const check = (label, ok, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail !== undefined ? `: ${detail}` : ""}`);
};
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x40000000) - 1;

/** Beats of a band that breathes: 0.5 s apart, up to 6% faster and slower. */
const beats = [0.4];
while (beats.length < 120) beats.push(beats[beats.length - 1] + 0.5 * (1 + 0.06 * Math.sin(beats.length / 9)));

/* ------------------------------------------------------------- beats */
{
  const SR = 22050, seconds = beats[beats.length - 1] + 1;
  const mono = new Float32Array(Math.ceil(SR * seconds));
  for (let i = 0; i < mono.length; i++) mono[i] = 0.005 * rand();
  beats.forEach((t, k) => {
    const s = Math.floor(t * SR), loud = k < 12 ? 0.15 : 1; // a quiet opening
    for (let i = 0; i < 1500 && s + i < mono.length; i++) mono[s + i] += loud * Math.sin((2 * Math.PI * 1000 * i) / SR) * Math.exp(-i / 260);
  });
  const got = estimateTempo(mono, SR);
  const off = beats.map((b) => Math.min(...got.beats.map((t) => Math.abs(t - b))));
  const inside = got.beats.filter((t) => t > beats[0] - 0.1 && t < beats[beats.length - 1] + 0.1).length;
  // the very first is the sound starting, which tells nothing about the beat
  const worst = Math.max(...off.slice(1));
  check("beats follow a band that speeds up and slows down", worst < 0.05 && Math.abs(inside - beats.length) <= 1,
    `worst ${(1000 * worst).toFixed(0)} ms, ${inside} of ${beats.length}`);

  // one guitar, no band, pushing ahead of the beat: the bar settles which pulse is the beat
  const SPB = 60 / 98, riff = [0, 3, 6, 8, 10, 12, 14], solo = new Float32Array(Math.ceil(SR * SPB * 64));
  for (let i = 0; i < solo.length; i++) solo[i] = 0.005 * rand();
  for (let bar = 0; bar < 16; bar++) for (const six of riff) {
    const s = Math.floor((bar * 4 + six / 4) * SPB * SR);
    for (let i = 0; i < 3000 && s + i < solo.length; i++) solo[s + i] += Math.sin((2 * Math.PI * (six ? 400 : 200) * i) / SR) * Math.exp(-i / 900);
  }
  const alone = estimateTempo(solo, SR);
  check("a syncopated riff without a band keeps its tempo", Math.abs(alone.bpm - 98) < 1, `${alone.bpm}`);
  check("and the beats do not slide on the way", alone.beats.slice(2, 60).every((t) => Math.abs(t / SPB - Math.round(t / SPB)) < 0.12));
  // tapped along: late by 30 ms, scattered by 20, one missed and one hit twice
  const taps = Array.from({ length: 18 }, (_, i) => (i + 8) * SPB + 0.03 + 0.02 * rand()).filter((_, i) => i !== 9);
  taps.splice(5, 0, taps[4] + 0.06);
  check("taps are one for each beat", tidyTaps(taps).length === 18, tidyTaps(taps).length);
  const tapped = tappedSettings(taps, { ...alone, clear: false }, solo.length / SR, 4);
  const astray = Math.max(...tapped.beats.map((t) => Math.abs(t / SPB - Math.round(t / SPB))));
  check("taps are carried on through the song", tapped.beats.length >= 62 && astray < 0.08 && Math.abs(tapped.bpm - 98) < 0.5,
    `${tapped.beats.length} beats, worst ${astray.toFixed(2)} of a beat, ${tapped.bpm}`);
  check("the first tap is on a bar line", Math.abs(beatGrid(tapped).at(taps[0]) / 4 - Math.round(beatGrid(tapped).at(taps[0]) / 4)) < 0.03);
  check("a few taps do not change the beat", tappedSettings(taps.slice(0, 7), alone, 60, 4) === null);
  const band = { beats, clear: true, starts: [] }, end = beats[beats.length - 1];
  check("where the beat is clear, the heard beats are kept", tappedSettings(beats.slice(20, 36), band, end, 4).beats.join() === beats.join());
  check("or the half-way points, if that is what was tapped", tappedSettings(beats.slice(20, 36).map((t, i) => (t + beats[21 + i]) / 2), band, end, 4)
    .beats.every((t, i) => Math.abs(t - (beats[i] + beats[i + 1]) / 2) < 1e-9));
  check("silence has no beats", estimateTempo(new Float32Array(SR * 5), SR).beats.length === 0);
}
{
  const even = beatGrid({ bpm: 120, offsetSeconds: 1 });
  check("without beats the grid is even", even.at(3) === 4 && even.time(4) === 3);
  const g = beatGrid({ bpm: 120, offsetSeconds: beats[3] + 0.05, beats });
  check("bar one is the beat nearest the offset", Math.abs(g.at(beats[3])) < 1e-9 && Math.abs(g.at(beats[7]) - 4) < 1e-9);
  check("time and place undo each other, past both ends too",
    [-20, -3, 0.25, 50.5, 140].every((x) => Math.abs(g.at(g.time(x)) - x) < 1e-6));
  const heard = { bpm: 120, beats };
  check("double and half the tempo keep the beats, another one does not",
    beatsFor(240, heard).length === 239 && beatsFor(60, heard).length === 60 && beatsFor(120, heard) === beats && beatsFor(97, heard).length === 0);
  const range = barsToRange([{ bar: 3, accuracy: 0 }], { bpm: 120, beatsPerBar: 4, offsetSeconds: beats[0], beats });
  check("a bar to loop is where the band played it", !!range && Math.abs(range[0] - beats[8]) < 1e-6 && Math.abs(range[1] - beats[12]) < 1e-6);
}

/* ------------------------------------------------------- a swung line */
const S = { ...DEFAULT_SETTINGS, bpm: 120, offsetSeconds: beats[0], beats, monophonic: true };
const grid = beatGrid(S);
/** Notes written at `places` [beat, length in beats], played swung and a little behind the band. */
const line = (places, { swing = 0.64, late = 0.1, sounds = 0.9, loose = 0.04 } = {}) => places.map(([b, len], i) => {
  const at = (x) => { const w = Math.floor(x), f = x - w; return w + (f <= 0.5 ? 2 * f * swing : swing + (2 * f - 1) * (1 - swing)) + late; };
  const start = grid.time(at(b) + loose * rand());
  return { startTimeSeconds: start, durationSeconds: sounds * (grid.time(at(b + len)) - start), pitchMidi: 60 + (i % 7), amplitude: 0.7 };
});
const starts = (sheet) => sheet.bars.flatMap((b) => b.slots).filter((s) => s.notes.some((n) => !n.tied)).map((s) => s.startUnits / 4);
const values = (sheet) => new Set(sheet.bars.flatMap((b) => b.slots).map((s) => `${s.value}${s.dots ? "." : ""}`));
// two bars of eighths and a quarter, a breath of a bar's half, five times over
const phrase = [[0, 0.5], [0.5, 0.5], [1, 1], [2, 0.5], [2.5, 0.5], [3, 0.5], [3.5, 1], [4.5, 0.5], [5, 1]];
const song = Array.from({ length: 5 }, (_, k) => phrase.map(([b, l]) => [b + 8 * k, l])).flat();
{
  const sheet = quantize(line(song), S);
  const got = starts(sheet);
  check("a swung line is written in plain eighths", got.length === song.length && got.every((b, i) => b === song[i][0]), got.slice(0, 9).join(" "));
  check("with no sixteenths or dotted eighths", !values(sheet).has("16") && !values(sheet).has("8."), [...values(sheet)].join(" "));
  check("and is marked as swung", sheet.swing >= 0.56 && sheet.swing <= 0.7, sheet.swing);
  const flat = quantize(line(song), { ...S, beats: undefined });
  check("an even grid is left as it was", flat.swing === undefined);

  const straight = quantize(line(song, { swing: 0.5, late: 0, loose: 0.02 }), S);
  check("a straight line is not", straight.swing === undefined && starts(straight).every((b, i) => b === song[i][0]));
  const fast = Array.from({ length: 64 }, (_, i) => [i / 4, 0.25]);
  const run = quantize(line(fast, { swing: 0.5, late: 0, loose: 0.02 }), S);
  check("sixteenths stay sixteenths", starts(run).every((b, i) => b === fast[i][0]) && run.swing === undefined);
  check("a few notes are too short to tell a feel from", feelOf([0, 0.7, 1, 1.7]).swing === 0.5);

  /* ------------------------------------------------- as it was played */
  const exact = { ...S, rhythm: "played" };
  check("as played, even eighths stay even eighths", starts(quantize(line(song, { swing: 0.5, late: 0, loose: 0.01 }), exact)).every((b, i) => b === song[i][0]));
  const behind = line(song, { swing: 0.5, late: 0.25, loose: 0.01 });
  const eighths = (sheet) => starts(sheet).filter((b) => b % 0.5 === 0).length;
  check("as played, a long delay is written; easy to read, it is not",
    eighths(quantize(behind, exact)) < song.length / 2 && eighths(quantize(behind, S)) > (3 * song.length) / 4,
    `${eighths(quantize(behind, exact))} and ${eighths(quantize(behind, S))} of ${song.length} on an eighth`);
  check("as played, every note is kept", starts(quantize(line(fast, { loose: 0.06 }), exact)).length === 64);
  check("without a choice it is easy to read", JSON.stringify(quantize(behind, { ...S, rhythm: "readable" })) === JSON.stringify(quantize(behind, S)));

  /* ------------------------------------------------- half a beat over */
  const off = { ...S, ...halfBeatOn(S) };
  const moved = starts(quantize(line(song, { swing: 0.5, late: 0, loose: 0.01 }), off));
  const by = new Set(moved.map((b, i) => (((b - song[i][0]) % 1) + 1) % 1));
  check("the beat can be moved by half", by.size === 1 && by.has(0.5), [...by].join(" "));
  const plain = { bpm: 120, offsetSeconds: 1 };
  check("with an even beat too, and back again", halfBeatOn(plain).offsetSeconds === 0.75 && halfBeatOn({ bpm: 120, offsetSeconds: 0.1 }).offsetSeconds - 0.35 < 1e-9);

  /* ----------------------------------------------- phrases and lengths */
  const notes = sheet.bars.flatMap((b) => b.slots).flatMap((s) => s.notes);
  check("each phrase begins and ends where the player breathes",
    notes.filter((n) => n.phrase === "start" && !n.tied).length === 5 && notes.filter((n) => n.phrase === "end" && !n.tied).length === 5);
  const rests = sheet.bars.flatMap((b) => b.slots).filter((s) => !s.notes.length).map((s) => s.startUnits / 4);
  check("rests are written at the breaths and nowhere else", rests.length > 0 && rests.every((b) => b % 8 >= 6), rests.join(" "));
  const short = quantize(line(song, { sounds: 0.3 }), S).bars.flatMap((b) => b.slots).flatMap((s) => s.notes);
  check("clipped notes get a staccato dot, held ones do not", short.some((n) => n.short) && !notes.some((n) => n.short));

  /* ------------------------------------------------------ on the page */
  const part = { id: "a", source: "mix", instrument: "guitar", notes: line(song), fifths: 0, keyName: "C", keyMode: "major", monophonic: true };
  const sheets = engraveParts([part], S);
  const tex = partsToTex(sheets, S, "t");
  const imp = new alphaTab.importer.AlphaTexImporter();
  imp.initFromString(tex, new alphaTab.Settings());
  const score = imp.readScore();
  check("the score shows the swing sign", score.masterBars[0].tripletFeel === alphaTab.model.TripletFeel.Triplet8th);
  const read = score.tracks[0].staves[0].bars.flatMap((b) => b.voices[0].beats).flatMap((b) => b.notes);
  check("and a slur over each phrase", read.filter((n) => n.slurDestination).length === 5, read.filter((n) => n.slurDestination).length);
  check("MusicXML says it swings", /<words>Swing<\/words>/.test(sheetToMusicXml(sheets[0].sheet, { instrument: INSTRUMENTS.guitar })));

  /* --------------------------------------------------- played as written */
  const shift = writtenShift(S, INSTRUMENTS.guitar);
  const played = writtenNotes(sheets[0].sheet, shift);
  const s = sheets[0].sheet.swing;
  const due = song.map(([b]) => 0.5 * (Math.floor(b) + (b % 1 ? s : 0)));
  check("every written note is played once, at the sounding pitch",
    played.length === song.length && played.every((n, i) => n.pitchMidi === part.notes[i].pitchMidi), played.length);
  check("on an even beat, with the swing", played.every((n, i) => Math.abs(n.startTimeSeconds - due[i]) < 1e-9));
  const times = slotTimeline(evenly(sheets[0].sheet), 0);
  check("the highlight is on the note that sounds", played.every((n) => times.some((t) => t.start === n.startTimeSeconds)));
  check("no note runs into the next", played.every((n, i) => i === 0 || played[i - 1].startTimeSeconds + played[i - 1].durationSeconds <= n.startTimeSeconds));
  const held = quantize([{ startTimeSeconds: 1.5, durationSeconds: 1, pitchMidi: 60, amplitude: 0.5 }], { ...S, beats: undefined, offsetSeconds: 0 });
  const one = writtenNotes(held);
  check("a note tied over the bar line is one note", one.length === 1 && Math.abs(one[0].durationSeconds - 0.97) < 1e-6 && one[0].amplitude === 0.5);
}

if (failed) console.log(`\n${failed} check(s) failed`);
process.exit(failed ? 1 : 0);
