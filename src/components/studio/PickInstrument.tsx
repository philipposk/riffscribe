"use client";
import { useCallback, useEffect, useState } from "react";
import { FileMusic, Loader2, Scissors } from "lucide-react";

import SignIn from "@/components/SignIn";
import { ACCOUNT_CHANGED } from "@/lib/store/account";
import { splitMonth, type SplitMonth } from "@/lib/split/client";
import { PICKS, PICK_GROUPS, pickOf, pickedId } from "@/lib/split/parts";
import { INSTRUMENTS, type InstrumentId } from "@/lib/types";
import type { Busy, StemMode } from "./constants";

export interface PickInstrumentProps {
  busy: Busy;
  signedIn: boolean;
  stemMode: StemMode;
  instrument: InstrumentId;
  setInstrument: (id: InstrumentId) => void;
  /** Split this one out on the server, then write its notes for the chosen instrument. */
  takeOut: (id: string) => Promise<void>;
}

/** The server split, straight under the song: the shortest way to one instrument's notes. Renders nothing on a deployment that has no splitter. */
export default function PickInstrument({
  busy, signedIn, stemMode, instrument, setInstrument, takeOut,
}: PickInstrumentProps) {
  const [month, setMonth] = useState<SplitMonth | null>(null);
  const [picked, setPicked] = useState("lead-vocal");

  const refresh = useCallback(async () => setMonth(await splitMonth()), []);
  useEffect(() => {
    void refresh();
    window.addEventListener(ACCOUNT_CHANGED, refresh);
    return () => window.removeEventListener(ACCOUNT_CHANGED, refresh);
  }, [refresh, signedIn]);

  if (!month?.on) return null;
  const pick = pickOf(picked)!;
  const left = month.limit != null ? Math.max(0, month.limit - (month.used ?? 0)) : null;
  // After a split that may have left notes behind: the wider part to try instead.
  const wider = pickOf(pickOf(pickedId(stemMode) ?? "")?.family ?? "");

  return (
    <section className="panel no-print mb-5 border-[var(--color-accent)]/40 p-5" aria-labelledby="pick-instrument">
      <h2 id="pick-instrument" className="mb-1 flex items-center gap-2 text-lg font-medium">
        <Scissors size={18} className="text-[var(--color-accent)]" aria-hidden /> Take out one instrument and get its notes
      </h2>
      <p className="mb-3 text-sm text-white/50">
        Pick what to take out of the song and what you play. It works on phones too, and on mono recordings.
        This one runs on our server: your song is sent there and deleted as soon as you have the part.
      </p>
      {!signedIn ? (
        <>
          <p className="mb-2 text-sm text-white/60">Sign in to use it. It is free, with a monthly limit.</p>
          <SignIn />
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">
              <span className="mb-1 block text-white/60">Take out</span>
              <select value={picked} onChange={(e) => setPicked(e.target.value)} disabled={!!busy}>
                {PICK_GROUPS.map((g) => (
                  <optgroup key={g} label={g}>
                    {PICKS.filter((p) => p.group === g).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            {pick.range && (
              <label className="text-sm">
                <span className="mb-1 block text-white/60">Write it for</span>
                <select value={instrument} onChange={(e) => setInstrument(e.target.value as InstrumentId)} disabled={!!busy}>
                  {Object.values(INSTRUMENTS).map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
                </select>
              </label>
            )}
            <button className="btn btn-primary" onClick={() => void takeOut(picked)} disabled={!!busy}>
              {busy ? <Loader2 className="animate-spin" size={15} aria-hidden /> : <FileMusic size={15} aria-hidden />}
              {pick.range ? "Take it out and write the notes" : "Take it out"}
            </button>
          </div>
          {wider && (
            <p className="mt-3 text-xs text-white/70">
              Notes missing? The splitter sometimes hears them as a neighbouring instrument.{" "}
              <button
                className="underline decoration-white/30 underline-offset-2 hover:text-white"
                onClick={() => { setPicked(wider.id); void takeOut(wider.id); }}
                disabled={!!busy}
              >
                Try “{wider.label}”
              </button>
            </p>
          )}
          <p className="mt-2 text-xs text-faint">
            {left != null && `${left} of ${month.limit} left this month. `}
            Songs up to 10 minutes. {pick.range ? "" : "It has no pitches to write, so you can only hear it or mute it. "}
            The same instrument of the same song is kept on this device and does not count twice.
          </p>
        </>
      )}
    </section>
  );
}
