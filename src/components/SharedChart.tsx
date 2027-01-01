"use client";
/**
 * A chart someone shared, engraved through exactly the same path the studio
 * uses — so what a player reads here is what the sender was looking at.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { FileMusic, Loader2, Printer } from "lucide-react";

import ChartPlayer from "./ChartPlayer";
import ScoreView from "./ScoreView";
import SignIn from "./SignIn";
import { savingConfigured } from "@/lib/supabase/client";
import { loadChart, type Chart } from "@/lib/store/charts";
import { useAccount } from "@/lib/store/account";
import { engraveParts, partsToTex, writtenShift } from "@/lib/transcribe/engrave";
import { evenly, slotTimeline, writtenNotes } from "@/lib/transcribe/quantize";
import { INSTRUMENTS } from "@/lib/types";

/** Where the studio looks for a chart handed over from this page. */
export const HANDOFF_KEY = "riffscribe:chart";
/** Set alongside it only when the chart is the reader's own, so Save updates it in place. */
export const HANDOFF_ID_KEY = "riffscribe:chart-id";

export default function SharedChart({ id }: { id: string }) {
  const [chart, setChart] = useState<Chart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [time, setTime] = useState(0);
  /** The score starts to follow once the notes have been played, and is laid out in full until then. */
  const [follow, setFollow] = useState(false);
  const startFollowing = useCallback(() => setFollow(true), []);
  const { user, ready } = useAccount();
  const userId = user?.id;

  useEffect(() => {
    if (!savingConfigured) {
      setError("Sharing is not set up on this deployment.");
      setLoading(false);
      return;
    }
    let gone = false;
    const nothing = "That link does not open anything — it may have been unshared or deleted.";
    loadChart(id)
      .then((c) => {
        if (gone) return;
        if (c) setChart(c);
        setError(c ? null : nothing);
      })
      .catch(() => { if (!gone) setError(nothing); })
      .finally(() => { if (!gone) setLoading(false); });
    return () => { gone = true; };
    // again after signing in: the chart may be one's own, and not shared
  }, [id, userId]);

  /** What the player chose; until then, the rhythm on the page if the chart was written on the song's own beats. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const asWritten = chosen ?? !!chart?.settings.beats?.length;

  const { tex, timeline, evenTimeline, written } = useMemo(() => {
    if (!chart) return { tex: "", timeline: [], evenTimeline: [], written: [] };
    const sheets = engraveParts(chart.parts, chart.settings);
    return {
      tex: partsToTex(sheets, chart.settings, chart.title),
      timeline: sheets[0] ? slotTimeline(sheets[0].sheet, chart.settings.offsetSeconds) : [],
      evenTimeline: sheets[0] ? slotTimeline(evenly(sheets[0].sheet), 0) : [],
      written: sheets.map(({ part, sheet, instrument }) => ({
        ...part, notes: writtenNotes(sheet, writtenShift(chart.settings, instrument)),
      })),
    };
  }, [chart]);

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-5 py-16">
        <p className="flex items-center gap-2 text-white/50">
          <Loader2 className="animate-spin" size={16} /> Opening the chart…
        </p>
      </main>
    );
  }

  if (error || !chart) {
    return (
      <main className="mx-auto max-w-5xl px-5 py-16">
        <h1 className="mb-3 text-2xl font-medium">Nothing here</h1>
        <p className="mb-6 text-white/55">{error}</p>
        {savingConfigured && ready && !user && (
          <section className="panel mb-6 max-w-xl p-5">
            <p className="mb-4 text-sm text-white/55">If it is one of your own songs, sign in to open it.</p>
            <SignIn />
          </section>
        )}
        <a className="btn" href="/studio">Open the studio</a>
      </main>
    );
  }

  const part = chart.parts[0];

  return (
    <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8">
      <p className="no-print mb-2 text-xs uppercase tracking-[0.2em] text-[var(--color-accent)]">
        A saved chart
      </p>
      <h1 className="text-3xl font-semibold tracking-tight">{chart.title}</h1>
      <p className="mt-2 text-sm text-white/50">
        {Math.round(chart.settings.bpm)} BPM
        {part && ` · ${part.keyName}`}
        {` · ${chart.parts.length} ${chart.parts.length === 1 ? "part" : "parts"}: `}
        {chart.parts.map((p) => INSTRUMENTS[p.instrument].label).join(", ")}
      </p>

      <div className="no-print mt-5 flex flex-wrap gap-2">
        <button
          className="btn"
          onClick={() => {
            // Hand it to the studio through session storage rather than the URL:
            // a chart is kilobytes of notes, not something to put in a query string.
            try {
              sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(chart));
            } catch {
              /* private mode — the studio will simply open empty */
            }
            window.location.assign("/studio");
          }}
        >
          <FileMusic size={15} /> Open in the studio
        </button>
        <button className="btn" onClick={() => window.print()}>
          <Printer size={15} /> Print the part
        </button>
      </div>

      <p className="no-print mt-3 text-xs text-faint">
        Riffscribe plays the written notes itself; the recording did not travel. To play along with that,
        open this in the studio and load your own copy of the song — it never leaves your machine.
      </p>

      {chart.parts.some((p) => p.notes.length > 0) && (
        <ChartPlayer
          parts={asWritten ? written : chart.parts} asWritten={asWritten} onAsWritten={setChosen}
          onTime={setTime} onStart={startFollowing} />
      )}

      {chart.sections.length > 0 && (
        <p className="no-print mt-3 text-xs text-faint">
          Sections: {chart.sections.map((s) => s.name).join(" · ")}
        </p>
      )}

      <div className="mt-6">
        <ScoreView tex={tex} zoom={1} playAlong={follow} timeSeconds={time} timeline={asWritten ? evenTimeline : timeline} />
      </div>
    </main>
  );
}
