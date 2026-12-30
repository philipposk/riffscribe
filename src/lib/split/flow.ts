/**
 * The server split, step by step: take one from the month's allowance, hand out a place to upload
 * the song, start the graphics card, say when it is done, and delete both sound files.
 *
 * Kept free of Next and of env, like billingFlow.ts, so scripts/verify-split.mjs can drive it with
 * stand-ins. No imports but types, for the same reason.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type Reply = { status: number; body: Record<string, unknown> };

/** The two web addresses of server/splitter/app.py. */
export interface Splitter {
  start(job: { source_url: string; target_url: string; instrument: string }): Promise<{ id: string }>;
  /** `notes`: what a wind or brass part plays (src/lib/split/notes.ts); missing for the rest. */
  status(id: string): Promise<{ state: "done" | "working" | "failed"; notes?: unknown }>;
}

export interface SplitDeps {
  /** Service role: the table and the bucket are closed to everybody else. */
  db: SupabaseClient;
  splitter: Splitter;
  now?: () => number;
  log?: (message: string) => void;
}

export const BUCKET = "riffscribe-splits";
const TABLE = "riffscribe_splits";
/** Long enough to wait for a queue, short enough that the links are worthless soon after. */
const SOURCE_LINK_SECONDS = 30 * 60;
const PART_LINK_SECONDS = 10 * 60;
/** Nothing the graphics card does takes this long, waiting included. */
const STUCK_MS = 20 * 60_000;
/** Upload links last two hours, so after three nothing can appear any more. */
const SWEEP_MS = 3 * 3600_000;

const songOf = (id: string) => `${id}/song.mp3`;
const partOf = (id: string) => `${id}/part.flac`;

const WHY: Record<string, Reply> = {
  busy: { status: 409, body: { why: "busy", error: "You already have a split running. Wait for it to finish, then start the next one." } },
  limit: { status: 429, body: { why: "limit", error: "You have used all your instrument splits for this month. The count starts again on the 1st." } },
  full: { status: 503, body: { why: "full", error: "Everyone's instrument splits for this month are used up. They start again on the 1st." } },
};
const UNAVAILABLE: Reply = { status: 503, body: { why: "off", error: "The instrument split is not available right now." } };
const NOT_FOUND: Reply = { status: 404, body: { error: "That split was not found." } };
const FAILED: Reply = {
  status: 200,
  body: { state: "failed", error: "The split did not work this time. It was not counted. Try again, or trim the song first." },
};

interface Row {
  id: string;
  user_id: string;
  instrument: string;
  state: "new" | "working" | "done" | "failed" | "stopped";
  job_id: string | null;
  created_at: string;
}

async function find(deps: SplitDeps, userId: string, id: string): Promise<Row | null> {
  const { data, error } = await deps.db.from(TABLE).select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data as Row | null;
}

/** Move a split on, only from the state it is known to be in; false when something else moved it first. */
async function move(deps: SplitDeps, id: string, from: Row["state"], change: Partial<Row>): Promise<boolean> {
  const { data, error } = await deps.db.from(TABLE).update(change).eq("id", id).eq("state", from).select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Best effort: whatever is left behind goes with the hourly sweep. */
async function removeFiles(deps: SplitDeps, id: string): Promise<boolean> {
  try {
    const { error } = await deps.db.storage.from(BUCKET).remove([songOf(id), partOf(id)]);
    if (error) deps.log?.(`split files not removed: ${error.message}`);
    return !error;
  } catch {
    return false;
  }
}

/** This month's count, or null when the database update has not run. */
export async function usage(deps: Pick<SplitDeps, "db">, userId: string): Promise<{ used: number; limit: number } | null> {
  const { data, error } = await deps.db.rpc("riffscribe_split_usage", { uid: userId });
  return error || !data ? null : (data as { used: number; limit: number });
}

/** Step 1: count it, and say where to upload the song. */
export async function begin(deps: SplitDeps, userId: string, instrument: string, seconds: number): Promise<Reply> {
  const { data, error } = await deps.db.rpc("riffscribe_split_start", {
    uid: userId, p_instrument: instrument, p_seconds: seconds,
  });
  if (error) {
    deps.log?.(`riffscribe_split_start: ${error.message}`);
    return UNAVAILABLE;
  }
  const { id, why } = (data ?? {}) as { id?: string; why?: string };
  if (!id) return WHY[why ?? ""] ?? UNAVAILABLE;
  const up = await deps.db.storage.from(BUCKET).createSignedUploadUrl(songOf(id));
  if (up.error || !up.data) {
    deps.log?.(`no upload link: ${up.error?.message}`);
    await move(deps, id, "new", { state: "failed" });
    return UNAVAILABLE;
  }
  return { status: 200, body: { id, path: up.data.path, token: up.data.token } };
}

/** Step 2: the song is uploaded, start the graphics card. */
export async function go(deps: SplitDeps, userId: string, id: string): Promise<Reply> {
  const row = await find(deps, userId, id);
  if (!row) return NOT_FOUND;
  if (row.state !== "new") return { status: 409, body: { error: "That split has already started." } };
  const files = deps.db.storage.from(BUCKET);
  const [song, part] = await Promise.all([
    files.createSignedUrl(songOf(id), SOURCE_LINK_SECONDS),
    files.createSignedUploadUrl(partOf(id)),
  ]);
  // Claimed before the start, so a second press cannot start it twice.
  if (!(await move(deps, id, "new", { state: "working" }))) return { status: 409, body: { error: "That split has already started." } };
  try {
    // No link means no song was uploaded.
    if (!song.data || !part.data) throw new Error((song.error ?? part.error)?.message ?? "no links");
    const job = await deps.splitter.start({
      source_url: song.data.signedUrl, target_url: part.data.signedUrl, instrument: row.instrument,
    });
    if (!job.id) throw new Error("the splitter gave no job");
    const { error } = await deps.db.from(TABLE).update({ job_id: job.id }).eq("id", id);
    if (error) throw error;
    return { status: 200, body: { state: "working" } };
  } catch (e) {
    deps.log?.(`split not started: ${e instanceof Error ? e.message : "unknown"}`);
    await move(deps, id, "working", { state: "failed" });
    await removeFiles(deps, id);
    return { ...FAILED, status: 502 };
  }
}

/** Step 3, asked every few seconds: still working, failed, or here is the part. */
export async function check(deps: SplitDeps, userId: string, id: string): Promise<Reply> {
  const row = await find(deps, userId, id);
  if (!row) return NOT_FOUND;
  if (row.state === "failed" || row.state === "stopped") return FAILED;
  if (row.state === "new") return { status: 200, body: { state: "new" } };
  let said: Awaited<ReturnType<Splitter["status"]>> | null = null;
  if (row.job_id) {
    // Not being able to ask is not an answer: the next question may get through.
    try { said = await deps.splitter.status(row.job_id); } catch { /* still working, as far as we know */ }
  }
  if (row.state === "working") {
    let state = said?.state ?? "working";
    if (state === "working" && (deps.now ?? Date.now)() - Date.parse(row.created_at) > STUCK_MS) state = "failed";
    if (state === "working") return { status: 200, body: { state } };
    if (state === "failed") {
      await move(deps, id, "working", { state: "failed" });
      await removeFiles(deps, id);
      return FAILED;
    }
    await move(deps, id, "working", { state: "done" });
  }
  const { data, error } = await deps.db.storage.from(BUCKET).createSignedUrl(partOf(id), PART_LINK_SECONDS);
  if (error || !data) return { status: 410, body: { error: "That part has already been deleted. Split the song again." } };
  return { status: 200, body: { state: "done", url: data.signedUrl, ...(said?.notes ? { notes: said.notes } : {}) } };
}

/** The player has the part, or changed their mind: delete both files now. */
export async function finish(deps: SplitDeps, userId: string, id: string): Promise<Reply> {
  const row = await find(deps, userId, id);
  if (!row) return NOT_FOUND;
  // Stopped before the card started cost nothing, so it is given back; after that it counts.
  if (row.state === "new") await move(deps, id, "new", { state: "failed" });
  else if (row.state === "working") await move(deps, id, "working", { state: "stopped" });
  return { status: 200, body: { deleted: await removeFiles(deps, id) } };
}

/** Every hour: whatever a closed page or a lost connection left behind. */
export async function sweep(deps: SplitDeps): Promise<Reply> {
  const before = new Date((deps.now ?? Date.now)() - SWEEP_MS).toISOString();
  const { data, error } = await deps.db.from(TABLE).select("id, state").is("swept_at", null).lt("created_at", before)
    .order("created_at").limit(200);
  if (error) {
    deps.log?.(`split sweep: ${error.message}`);
    return UNAVAILABLE;
  }
  let swept = 0;
  for (const { id, state } of (data ?? []) as Pick<Row, "id" | "state">[]) {
    if (!(await removeFiles(deps, id))) continue;
    if (state === "new" || state === "working") await move(deps, id, state, { state: "failed" });
    const done = await deps.db.from(TABLE).update({ swept_at: new Date((deps.now ?? Date.now)()).toISOString() }).eq("id", id);
    if (!done.error) swept++;
  }
  return { status: 200, body: { swept } };
}
