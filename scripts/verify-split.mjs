#!/usr/bin/env node
/**
 * Taking one instrument out on the server: the list of instruments, the server's steps (count, upload,
 * start, wait, delete) against a stand-in database and splitter, and the arithmetic that lines the
 * part up with the song.
 *
 * Run with: node --experimental-strip-types scripts/verify-split.mjs
 */
import { readFileSync } from "node:fs";

let parts, flow, align, mp3, sent;
try {
  parts = await import("../src/lib/split/parts.ts");
  flow = await import("../src/lib/split/flow.ts");
  align = await import("../src/lib/split/align.ts");
  mp3 = await import("../src/lib/audio/mp3.ts");
  sent = await import("../src/lib/split/notes.ts");
} catch (e) {
  console.log(e);
  console.log("run with: node --experimental-strip-types scripts/verify-split.mjs");
  process.exit(1);
}

let failed = 0;
function check(what, ok, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)}`}`);
}

/* ------------------------------------------------------------ instruments */

/** The model's names, copied from its config (server/splitter/app.py checks that file's checksum). */
const MODEL = ("accordion acoustic-guitar back-vocal banjo bass bassoon bells bowed_strings brass cello clarinet congas " +
  "digital-piano dobro double-bass drums electric-guitar flute french-horn glockenspiel guitar harmonica harp harpsichord " +
  "hh keys kick lead-vocal mandolin marimba oboe organ percussion piano saxophone sitar snare strings synth tambourine " +
  "timpani toms triangle trombone trumpet tuba ukulele viola violin vocal wind wind-chimes woodwind").split(" ");
const { PICKS, PICK_GROUPS, oneNoteAtATime, pickOf, pickedId, placeOf } = parts;
check("every instrument on offer is one the model knows", PICKS.every((p) => MODEL.includes(p.id)), PICKS.filter((p) => !MODEL.includes(p.id)));
check("none is listed twice", new Set(PICKS.map((p) => p.id)).size === PICKS.length);
check("every group is shown", PICKS.every((p) => PICK_GROUPS.includes(p.group)));
check("every family exists and is not the instrument itself", PICKS.every((p) => !p.family || (pickOf(p.family) && p.family !== p.id)));
check("a family listens at least as wide as its members",
  PICKS.every((p) => { const f = pickOf(p.family ?? ""); return !f || (f.range[0] <= p.range[0] && f.range[1] >= p.range[1]); }),
  PICKS.filter((p) => { const f = pickOf(p.family ?? ""); return f && !(f.range[0] <= p.range[0] && f.range[1] >= p.range[1]); }).map((p) => p.id));
check("a trumpet missing notes leads to all wind and brass", pickOf("trumpet").family === "wind");
check("voices, basses and drums take their usual places", placeOf("lead-vocal") === "vocals" && placeOf("double-bass") === "bass" && placeOf("drums") === "drums");
check("anything else gets a row of its own", placeOf("trumpet") === "pick:trumpet" && pickedId("pick:trumpet") === "trumpet" && pickedId("ai") === null);
check("voices and horns play one note at a time, whatever they are written for; strings, guitars and keys may not",
  ["wind", "trumpet", "lead-vocal"].every((id) => oneNoteAtATime(pickOf(id))) && !["cello", "guitar", "piano"].some((id) => oneNoteAtATime(pickOf(id))));
check("only drums have no notes to write", PICKS.filter((p) => !p.range).every((p) => placeOf(p.id) === "drums"));

const app = readFileSync("server/splitter/app.py", "utf8");
check("the app and the splitter agree on the longest song", /MAX_SECONDS = 10 \* 60/.test(app) && parts.MAX_SPLIT_SECONDS === 600);
check("the splitter only touches Riffscribe's own storage", (app.match(/startswith\(STORAGE\)/g) ?? []).length === 1);

/* ------------------------------------------------------------- the steps */

const MIN = 60_000;
function world({ start = { id: "S" }, startError = null, jobs = {}, startFails = false, upload = true } = {}) {
  const w = {
    now: Date.parse("2026-12-29T12:00:00Z"),
    rows: [], files: new Set(), removed: [], started: [], jobs, unremovable: false,
  };
  const table = () => {
    const q = { filters: [], change: null, one: false };
    const run = async () => {
      let hit = w.rows.filter((r) => q.filters.every((f) => f(r)));
      if (q.change) for (const r of hit) Object.assign(r, q.change);
      return { data: q.one ? hit[0] ?? null : hit.map((r) => ({ ...r })), error: null };
    };
    const api = {
      select: () => api, order: () => api, limit: () => api,
      update: (c) => { q.change = c; return api; },
      eq: (k, v) => { q.filters.push((r) => r[k] === v); return api; },
      is: (k, v) => { q.filters.push((r) => (r[k] ?? null) === v); return api; },
      lt: (k, v) => { q.filters.push((r) => r[k] < v); return api; },
      maybeSingle: () => { q.one = true; return run(); },
      then: (a, b) => run().then(a, b),
    };
    return api;
  };
  const bucket = {
    createSignedUploadUrl: async (path) => ({ data: { path, token: "t", signedUrl: `up:${path}` }, error: null }),
    createSignedUrl: async (path) => w.files.has(path) ? { data: { signedUrl: `get:${path}` }, error: null } : { data: null, error: { message: "Object not found" } },
    remove: async (paths) => {
      if (w.unremovable) return { data: null, error: { message: "down" } };
      for (const p of paths) { w.files.delete(p); w.removed.push(p); }
      return { data: [], error: null };
    },
  };
  w.deps = {
    now: () => w.now,
    db: {
      from: table,
      storage: { from: (b) => { if (b !== "riffscribe-splits") throw new Error(`wrong bucket ${b}`); return bucket; } },
      rpc: async (name, args) => {
        if (startError) return { data: null, error: startError };
        if (name === "riffscribe_split_usage") return { data: { used: 1, limit: 10 }, error: null };
        if (start.id) w.rows.push({ id: start.id, user_id: args.uid, instrument: args.p_instrument, seconds: args.p_seconds, state: "new", job_id: null, created_at: new Date(w.now).toISOString(), swept_at: null });
        return { data: start, error: null };
      },
    },
    splitter: {
      start: async (job) => { if (startFails) throw new Error("no answer"); w.started.push(job); return { id: "J" }; },
      status: async (id) => { const s = w.jobs[id]; if (s instanceof Error) throw s; return { state: s ?? "working", ...(s === "done" && w.notes ? { notes: w.notes } : {}) }; },
    },
  };
  w.begin = async (instrument = "trumpet") => {
    const r = await flow.begin(w.deps, "me", instrument, 70);
    if (upload && r.body.path) w.files.add(r.body.path);
    return r;
  };
  return w;
}

{
  const w = world();
  const b = await w.begin();
  check("starting gives a place to upload to", b.status === 200 && b.body.path === "S/song.mp3" && b.body.token === "t", b);
  check("someone else cannot run, read or delete it",
    (await flow.go(w.deps, "you", "S")).status === 404 && (await flow.check(w.deps, "you", "S")).status === 404 && (await flow.finish(w.deps, "you", "S")).status === 404 && w.files.size === 1);
  const g = await flow.go(w.deps, "me", "S");
  check("the splitter gets short-lived links and the instrument", g.status === 200 && w.started.length === 1 && w.started[0].source_url === "get:S/song.mp3" && w.started[0].target_url === "up:S/part.flac" && w.started[0].instrument === "trumpet", w.started);
  check("a second press does not start it twice", (await flow.go(w.deps, "me", "S")).status === 409 && w.started.length === 1);
  check("it says working while it works", (await flow.check(w.deps, "me", "S")).body.state === "working");
  w.jobs.J = new Error("offline");
  check("not reaching the splitter is not a failure", (await flow.check(w.deps, "me", "S")).body.state === "working");
  w.jobs.J = "done"; w.files.add("S/part.flac");
  const c = await flow.check(w.deps, "me", "S");
  check("done gives a link to the part", c.body.state === "done" && c.body.url === "get:S/part.flac" && w.rows[0].state === "done", c);
  check("a part without notes says nothing of them", !("notes" in c.body));
  w.notes = [[1, 0.5, 60, 0.9]];
  check("asking again gives it again, with its notes", (({ body }) => body.state === "done" && body.notes === w.notes)(await flow.check(w.deps, "me", "S")));
  w.jobs.J = new Error("offline");
  check("the part still arrives when the splitter can't be asked for them", (({ body }) => body.url === "get:S/part.flac" && !("notes" in body))(await flow.check(w.deps, "me", "S")));
  const f = await flow.finish(w.deps, "me", "S");
  check("having the part deletes both files and still counts", f.body.deleted === true && w.files.size === 0 && w.rows[0].state === "done", w.rows);
  check("a deleted part is said to be gone", (await flow.check(w.deps, "me", "S")).status === 410);
}
for (const [why, status] of [["busy", 409], ["limit", 429], ["full", 503]]) {
  const r = await flow.begin(world({ start: { why } }).deps, "me", "trumpet", 70);
  check(`"${why}" is refused in a sentence`, r.status === status && r.body.why === why && /\.$/.test(r.body.error), r);
}
{
  const w = world({ startError: { code: "PGRST202", message: "no such function" } });
  check("without the database update it is simply not available",
    (await flow.begin(w.deps, "me", "trumpet", 70)).status === 503 && (await flow.usage(w.deps, "me")) === null);
}
{
  const w = world({ startFails: true });
  await w.begin();
  const r = await flow.go(w.deps, "me", "S");
  check("a start that fails is given back and its song deleted", r.status === 502 && w.rows[0].state === "failed" && w.files.size === 0, r);
}
{
  const w = world({ upload: false });
  await w.begin();
  check("no song, no start", (await flow.go(w.deps, "me", "S")).status === 502 && w.started.length === 0 && w.rows[0].state === "failed");
}
{
  const w = world({ jobs: { J: "failed" } });
  await w.begin(); await flow.go(w.deps, "me", "S");
  const r = await flow.check(w.deps, "me", "S");
  check("a failed split is given back and its song deleted", r.body.state === "failed" && /not counted/.test(r.body.error) && w.rows[0].state === "failed" && w.files.size === 0, r);
}
{
  const w = world();
  await w.begin(); await flow.go(w.deps, "me", "S");
  w.now += 21 * MIN;
  check("one that never ends is given up on", (await flow.check(w.deps, "me", "S")).body.state === "failed" && w.rows[0].state === "failed");
}
{
  const w = world();
  await w.begin(); await flow.finish(w.deps, "me", "S");
  check("stopped before the start: given back", w.rows[0].state === "failed" && w.files.size === 0);
  const x = world();
  await x.begin(); await flow.go(x.deps, "me", "S"); await flow.finish(x.deps, "me", "S");
  check("stopped after the start: deleted, and counts", x.rows[0].state === "stopped" && x.files.size === 0);
}
{
  const w = world();
  await w.begin(); await flow.go(w.deps, "me", "S");
  w.now += 60 * MIN;
  await flow.sweep(w.deps);
  check("the sweep leaves the last three hours alone", w.files.size === 1 && w.rows[0].swept_at === null);
  w.now += 121 * MIN;
  w.unremovable = true;
  check("files that could not be deleted are tried again", (await flow.sweep(w.deps)).body.swept === 0 && w.rows[0].swept_at === null);
  w.unremovable = false;
  check("after that it deletes what was left behind, once",
    (await flow.sweep(w.deps)).body.swept === 1 && w.files.size === 0 && w.rows[0].state === "failed" && (await flow.sweep(w.deps)).body.swept === 0);
}

/* ------------------------------------------------------------- the notes */

{
  const wind = readFileSync("server/splitter/notes.py", "utf8").match(/WIND = \{([^}]*)\}/)[1].match(/[a-z-]+/g);
  check("the splitter writes notes for exactly the winds and brass",
    JSON.stringify([...wind].sort()) === JSON.stringify(PICKS.filter((p) => p.group === "Wind and brass").map((p) => p.id).sort()), wind);
  const got = sent.heardNotes([[1.025, 0.5, 60, 0.9], [0.01, 0.1, 62, 0.4], [0.001, 0.01, 64, 0.4], ["x", 1, 60, 1], null], 0.025);
  check("notes move back to where the song has them", got.length === 2 && Math.abs(got[0].startTimeSeconds - 1) < 1e-9 && Math.abs(got[0].durationSeconds - 0.5) < 1e-9 && got[0].amplitude === 0.9 && got[1].startTimeSeconds === 0 && Math.abs(got[1].durationSeconds - 0.085) < 1e-9, got);
  check("no notes, or nonsense, is no notes", sent.heardNotes(undefined, 0) === null && sent.heardNotes("no", 0) === null);
}

/* ------------------------------------------------------------- the sound */

{
  const n = 5000;
  const part = { left: Float32Array.from({ length: n }, (_, i) => Math.sin(i / 9)), right: Float32Array.from({ length: n }, (_, i) => Math.cos(i / 7)) };
  const rest = { left: Float32Array.from({ length: n }, (_, i) => Math.sin(i / 31) / 2), right: Float32Array.from({ length: n }, (_, i) => Math.cos(i / 23) / 2) };
  const song = { left: part.left.map((v, i) => v + rest.left[i]), right: part.right.map((v, i) => v + rest.right[i]) };
  const late = (a) => { const out = new Float32Array(n + mp3.MP3_DELAY + 479); out.set(a, mp3.MP3_DELAY); return out; };
  const back = align.alignPart({ left: late(part.left), right: late(part.right) }, mp3.MP3_DELAY, n);
  const others = align.withoutPart(song, back);
  check("the part is put back where it was in the song", back.left.length === n && back.left.every((v, i) => v === part.left[i]) && back.right.every((v, i) => v === part.right[i]));
  check("the song less the part is everything else", others.left.every((v, i) => Math.abs(v - rest.left[i]) < 1e-6) && others.right.every((v, i) => Math.abs(v - rest.right[i]) < 1e-6));
  check("a part cut short still fills the song", align.alignPart({ left: new Float32Array(10), right: new Float32Array(10) }, 1105, n).left.length === n);
}
{
  const tone = Float32Array.from({ length: 44100 * 3 }, (_, i) => Math.sin(i / 20) / 2);
  const seen = [];
  const gentle = await mp3.encodeMp3Gently([tone, tone], 44100, 192, (v) => seen.push(v));
  const plain = mp3.encodeMp3([tone, tone], 44100, 192);
  check("the unhurried MP3 is the same file", Buffer.from(await gentle.arrayBuffer()).equals(Buffer.from(await plain.arrayBuffer())));
  check("and it says how far it is", seen.length > 1 && seen.every((v, i) => v >= 0 && v <= 1 && (!i || v > seen[i - 1])));
}

const cron = JSON.parse(readFileSync("vercel.json", "utf8")).crons ?? [];
check("the sweep runs every hour", cron.some((c) => c.path === "/api/split/sweep" && /^\d+ \* \* \* \*$/.test(c.schedule)));

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
