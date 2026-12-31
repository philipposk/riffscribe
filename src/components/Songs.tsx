"use client";
/**
 * Every chart you have saved: find it, open it in the studio, share it, or
 * delete it. The search box lives in the address as ?q=, so a link — the
 * assistant's "…and 12 more" — can open the list already searched.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, Link2, Loader2, Play, Search, Share2, Trash2 } from "lucide-react";

import SignIn from "./SignIn";
import { Meter } from "./AccountMenu";
import { HANDOFF_ID_KEY, HANDOFF_KEY } from "./SharedChart";
import { deleteChart, listCharts, loadChart, setShared, shareLink, type ChartRow } from "@/lib/store/charts";
import { accountChanged, useAccount } from "@/lib/store/account";
import { matchSongs, songsHref } from "@/lib/songSearch";

export default function Songs() {
  const { user, account, ready } = useAccount();
  const [rows, setRows] = useState<ChartRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const urlQuery = useSearchParams().get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  // What this page last wrote to the address. A different ?q= came from
  // outside — a link, back/forward — and replaces the box; our own echo must
  // not, or letters typed quickly would be lost.
  const written = useRef(urlQuery.trim());
  useEffect(() => {
    if (urlQuery.trim() === written.current) return;
    written.current = urlQuery.trim();
    setQuery(urlQuery);
  }, [urlQuery]);

  const search = (v: string) => {
    setQuery(v);
    written.current = v.trim();
    window.history.replaceState(null, "", songsHref(v));
  };

  const refresh = useCallback(async () => {
    if (!user) return;
    try { setRows(await listCharts()); } catch (e) { setError(e instanceof Error ? e.message : "could not list your songs"); }
  }, [user]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function run(id: string, fn: () => Promise<void>) {
    setBusy(id);
    setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "that did not work"); } finally { setBusy(null); }
  }

  const open = (r: ChartRow) =>
    run(r.id, async () => {
      const chart = await loadChart(r.id);
      if (!chart) throw new Error("That song has gone.");
      sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(chart));
      sessionStorage.setItem(HANDOFF_ID_KEY, r.id);
      window.location.assign("/studio");
    });

  const shown = rows ? matchSongs(rows, query) : [];

  if (!ready) {
    return (
      <ul className="panel divide-y divide-white/5" aria-busy="true" aria-label="Loading your songs">
        {[0, 1, 2].map((i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3">
            <span className="h-4 flex-1 animate-pulse rounded bg-white/10" />
            <span className="h-3 w-16 animate-pulse rounded bg-white/5" />
          </li>
        ))}
      </ul>
    );
  }

  if (!user) {
    return (
      <section className="panel max-w-xl p-5">
        <p className="mb-4 text-sm text-white/55">Sign in to see the songs you have saved.</p>
        <SignIn />
      </section>
    );
  }

  return (
    <>
      {account && (
        <div className="mb-6 max-w-sm">
          <Meter label="Saved songs" used={account.songs} limit={account.songs_limit} />
        </div>
      )}
      {rows && rows.length > 0 && (
        <label className="panel mb-3 flex max-w-md items-center gap-2 px-3 py-2 text-sm focus-within:outline focus-within:outline-2 focus-within:outline-[var(--color-accent)]">
          <span className="sr-only">Search your songs</span>
          <Search className="shrink-0 text-faint" size={14} />
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Search your songs"
            aria-label="Search your songs"
            className="min-w-0 flex-1 bg-transparent placeholder:text-faint"
          />
          {query.trim() && <span className="shrink-0 text-xs text-faint">{shown.length} of {rows.length}</span>}
        </label>
      )}
      {!rows ? (
        <ul className="panel divide-y divide-white/5" aria-busy="true" aria-label="Loading your songs">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-3">
              <span className="h-4 flex-1 animate-pulse rounded bg-white/10" />
              <span className="h-3 w-16 animate-pulse rounded bg-white/5" />
            </li>
          ))}
          <li className="sr-only">Loading…</li>
        </ul>
      ) : rows.length === 0 ? (
        <p className="text-sm text-faint">
          Nothing saved yet. Transcribe a part in the <a className="underline" href="/studio">studio</a> and press Save.
        </p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-faint">
          No saved song matches “{query.trim()}”.{" "}
          <button className="underline" onClick={() => search("")}>Show them all</button>
        </p>
      ) : (
        <ul className="panel divide-y divide-white/5">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <button className="min-h-6 min-w-0 flex-1 truncate text-left hover:text-[var(--color-accent)]" onClick={() => void open(r)}>
                {r.title}
              </button>
              <Link
                className="grid min-h-6 min-w-6 place-items-center text-faint hover:text-white"
                href={`/c/${r.id}`}
                aria-label={`Hear the notes of ${r.title}`}
                title="Hear the notes"
              >
                <Play size={14} aria-hidden />
              </Link>
              {r.shared && <span className="text-[10px] uppercase tracking-wide text-emerald-300/70">shared</span>}
              <span className="text-xs text-faint">{new Date(r.updated_at).toLocaleDateString()}</span>
              {busy === r.id && <Loader2 className="animate-spin text-faint" size={14} />}
              {r.shared && (
                <button
                  className="grid min-h-6 min-w-6 place-items-center text-faint hover:text-white"
                  aria-label="Copy link"
                  onClick={async () => {
                    await navigator.clipboard.writeText(shareLink(r.id));
                    setCopied(r.id);
                    setTimeout(() => setCopied(null), 2000);
                  }}
                >
                  {copied === r.id ? <Check size={14} className="text-emerald-300" aria-hidden /> : <Link2 size={14} aria-hidden />}
                </button>
              )}
              <button
                className={`grid min-h-6 min-w-6 place-items-center ${r.shared ? "text-emerald-300/70 hover:text-white" : "text-faint hover:text-white"}`}
                aria-label={r.shared ? "Stop sharing" : "Share with a link"}
                title={r.shared ? "Stop sharing" : "Share with a link"}
                onClick={() => void run(r.id, async () => { await setShared(r.id, !r.shared); await refresh(); })}
              >
                <Share2 size={14} aria-hidden />
              </button>
              <button
                className="grid min-h-6 min-w-6 place-items-center text-faint hover:text-red-300"
                aria-label={`Delete ${r.title}`}
                onClick={() => {
                  if (!confirm(`Delete "${r.title}"? This cannot be undone.`)) return;
                  void run(r.id, async () => { await deleteChart(r.id); await refresh(); accountChanged(); });
                }}
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
    </>
  );
}
