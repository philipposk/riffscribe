/**
 * The browser's side of the server split: make an MP3 of the song, upload it, wait, fetch the part
 * and have both files deleted. The part comes back as FLAC, so its samples line up with the song's
 * and everything else is simply the song minus the part.
 */
import { supabase } from "../supabase/client";
import { encodeMp3Gently, MP3_DELAY } from "../audio/mp3";
import { alignPart, withoutPart, type Track } from "./align";
import { BUCKET } from "./flow";
import { heardNotes } from "./notes";
import type { NoteEvent } from "../types";

const RATE = 44100;
const KBPS = 192;
const ASK_EVERY_MS = 4000;
/** The queue and a cold start included. The server gives up at 20 minutes too. */
const GIVE_UP_MS = 20 * 60_000;

export interface SplitMonth {
  on: boolean;
  used?: number;
  limit?: number;
}

/** An answer from our server that is already a sentence for the player. */
export class SplitRefused extends Error {
  name = "SplitRefused";
}

async function api<T>(path: string, method: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const token = (await supabase()?.auth.getSession())?.data.session?.access_token;
  const res = await fetch(path, {
    method,
    signal,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const said = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new SplitRefused(said.error || "The instrument split is not available right now.");
  return said as T;
}

/** Whether this split is on offer, and what is left of the month. */
export async function splitMonth(): Promise<SplitMonth> {
  try { return await api<SplitMonth>("/api/split", "GET"); } catch { return { on: false }; }
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const stop = () => { clearTimeout(t); reject(signal.reason); };
    const t = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });

export async function splitPart(
  song: Track,
  instrument: string,
  signal: AbortSignal,
  onStep: (step: { label: string; value?: number }) => void
): Promise<{ part: Track; rest: Track; notes: NoteEvent[] | null }> {
  const store = supabase()?.storage;
  if (!store) throw new SplitRefused("Sign in to split out an instrument.");
  onStep({ label: "Getting the song ready to send…", value: 0 });
  const mp3 = await encodeMp3Gently([song.left, song.right], RATE, KBPS, (value) => {
    signal.throwIfAborted();
    onStep({ label: "Getting the song ready to send…", value });
  });
  signal.throwIfAborted();

  const { id, path, token } = await api<{ id: string; path: string; token: string }>(
    "/api/split", "POST", { instrument, seconds: song.left.length / RATE }, signal
  );
  try {
    onStep({ label: "Sending the song…" });
    const sent = await store.from(BUCKET).uploadToSignedUrl(path, token, mp3, { contentType: "audio/mpeg" });
    if (sent.error) throw new SplitRefused("The song could not be sent. Check your connection and try again.");
    signal.throwIfAborted();
    await api(`/api/split/${id}`, "POST", undefined, signal);

    const began = Date.now();
    let missed = 0;
    for (;;) {
      onStep({ label: "Separating on our server… usually one to two minutes. Keep this page open." });
      await pause(ASK_EVERY_MS, signal);
      let now: { state: string; url?: string; notes?: unknown; error?: string };
      try {
        now = await api(`/api/split/${id}`, "GET", undefined, signal);
        missed = 0;
      } catch (e) {
        // A phone changing networks misses an answer or two; the work carries on without it.
        if (signal.aborted || ++missed > 8) throw e;
        continue;
      }
      if (now.state === "failed") throw new SplitRefused(now.error || "The split did not work this time.");
      if (now.state === "done" && now.url) {
        onStep({ label: "Fetching the part…" });
        const got = await fetch(now.url, { signal });
        if (!got.ok) throw new SplitRefused("The part could not be fetched. Check your connection and try again.");
        // At the song's own rate, so nothing is resampled.
        const heard = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await got.arrayBuffer());
        const part = alignPart(
          { left: heard.getChannelData(0), right: heard.getChannelData(heard.numberOfChannels > 1 ? 1 : 0) },
          MP3_DELAY,
          song.left.length
        );
        return { part, rest: withoutPart(song, part), notes: heardNotes(now.notes, MP3_DELAY / RATE) };
      }
      if (Date.now() - began > GIVE_UP_MS) throw new SplitRefused("The split took too long, so it was stopped. Try again later.");
    }
  } finally {
    // Whatever happened, both files go now. If this does not get through, the hourly sweep does it.
    void api(`/api/split/${id}`, "DELETE").catch(() => {});
  }
}
