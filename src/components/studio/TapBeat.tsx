"use client";

import { useEffect, useRef, useState } from "react";
import { LEAST_TAPS } from "@/lib/transcribe/tapBeat";
import type { TranscriptionSettings } from "@/lib/types";

/** This long without a tap, and the tapping is over. */
const DONE_MS = 2500;

/** Tap along with the song: the sheet's beat is then the one tapped. For a player alone the sound often does not tell it. */
export default function TapBeat({ settings, patch, heardAt, setTapped }: {
  settings: TranscriptionSettings;
  patch: (p: Partial<TranscriptionSettings>) => void;
  heardAt: () => number | null;
  setTapped: (taps: number[]) => boolean;
}) {
  const taps = useRef<number[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const before = useRef<Partial<TranscriptionSettings> | null>(null);
  const [count, setCount] = useState(0);
  const [said, setSaid] = useState("");
  const [canUndo, setCanUndo] = useState(false);
  const finish = useRef(() => {});
  useEffect(() => {
    finish.current = () => {
      const was = { bpm: settings.bpm, offsetSeconds: settings.offsetSeconds, beats: settings.beats };
      const ok = setTapped(taps.current);
      if (ok) { before.current = was; setCanUndo(true); }
      setSaid(ok ? "The sheet now follows your beat." : `That was ${taps.current.length}. Tap at least ${LEAST_TAPS}.`);
      taps.current = [];
      setCount(0);
    };
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const tap = () => {
    const at = heardAt();
    if (at === null) { setSaid("Press Play first, then tap on every beat."); return; }
    // the song went back (a loop, a jump): what was tapped before does not join up with this
    if (taps.current.length && at <= taps.current[taps.current.length - 1]) taps.current = [];
    taps.current.push(at);
    setCount(taps.current.length);
    setSaid("");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => finish.current(), DONE_MS);
  };
  return (
    <div className="text-sm">
      <span className="mb-1 block text-white/60">Wrong beat? Play the song and tap it</span>
      <button
        type="button" className="btn w-full touch-manipulation select-none"
        onPointerDown={(e) => { if (e.button === 0) tap(); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); tap(); } }}
        onClick={(e) => { if (e.detail === 0) tap(); }}
      >
        {count ? `${count} ${count === 1 ? "tap" : "taps"}` : "Tap the beat"}
      </button>
      <span className="mt-1 block text-xs text-faint" role="status">
        {said || "Start on the first beat of a bar. 16 taps or more; the longer, the surer."}
        {canUndo && !count && (
          <button
            type="button" className="ml-1 underline"
            onClick={() => { if (before.current) patch(before.current); setCanUndo(false); setSaid("Back to the beat from before."); }}
          >
            Undo
          </button>
        )}
      </span>
    </div>
  );
}
