"use client";
/** Play, pause, find your place and slow down: the written notes of a chart, without the recording. */
import { useEffect, useRef, useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";

import { fmtTime } from "./studio/constants";
import { useWakeLock } from "./studio/useWakeLock";
import { renderChart } from "@/lib/audio/chartSound";
import { renderGuide } from "@/lib/audio/guideClient";
import { encodeWav } from "@/lib/audio/wav";
import type { Part } from "@/lib/types";

const SPEEDS = [0.5, 0.75, 1];

export default function ChartPlayer({ parts, asWritten, onAsWritten, onTime, onStart }: {
  parts: Part[];
  /** Plays the rhythm on the page, in an even tempo; otherwise the timing of the recording. */
  asWritten: boolean;
  onAsWritten: (v: boolean) => void;
  /** The place in the song, in seconds, many times a second while it plays. */
  onTime: (seconds: number) => void;
  onStart: () => void;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const [sound, setSound] = useState<{ url: string; from: number; to: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [speed, setSpeed] = useState(1);

  useWakeLock(playing);

  // Made before the press: a phone only lets a press start sound that is ready there and then.
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    setSound(null);
    renderChart(parts, renderGuide).then(
      (s) => {
        if (gone || !s) return;
        url = URL.createObjectURL(encodeWav([s.left, s.right], s.sampleRate));
        setSound({ url, from: s.from, to: s.left.length / s.sampleRate });
        setTime(s.from);
      },
      (e) => {
        console.error("[riffscribe] chart sound failed", e);
        if (!gone) setError("The notes could not be turned into sound. Reload the page to try again.");
      }
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [parts]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const t = player.current?.currentTime ?? 0;
      setTime(t);
      onTime(t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, onTime]);

  function seek(t: number) {
    if (player.current) player.current.currentTime = t;
    setTime(t);
    onTime(t);
  }

  function toggle() {
    const el = player.current;
    if (!el || !sound) return;
    if (!el.paused) { el.pause(); return; }
    if (el.ended || el.currentTime < sound.from) seek(sound.from);
    setError(null);
    onStart();
    el.play().catch(() => setError("This browser did not start the sound. Press Play again."));
  }

  return (
    <div className="no-print sticky top-2 z-20 mt-5 rounded-xl border border-white/10 bg-[#0c0f14]/95 p-3 backdrop-blur">
      <audio
        ref={player}
        src={sound?.url}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary min-h-[44px] justify-center" onClick={toggle} disabled={!sound}>
          {!sound && !error ? <Loader2 className="animate-spin" size={18} aria-hidden /> : playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
          {!sound && !error ? "Getting the sound ready…" : playing ? "Pause" : "Play the notes"}
        </button>
        <input
          type="range"
          className="min-w-32 flex-1"
          aria-label="Place in the song"
          aria-valuetext={fmtTime(time)}
          min={sound?.from ?? 0}
          max={sound?.to ?? 1}
          step={0.1}
          value={time}
          disabled={!sound}
          onChange={(e) => seek(Number(e.target.value))}
        />
        <span className="shrink-0 font-mono text-xs tabular-nums text-white/70">
          {fmtTime(time)}{sound && ` / ${fmtTime(sound.to)}`}
        </span>
        <label className="flex shrink-0 items-center gap-2 text-xs text-white/70">
          <span className="sr-only sm:not-sr-only">Rhythm</span>
          <select
            className="min-h-[44px] rounded-md border border-white/10 bg-transparent px-2 text-base"
            value={asWritten ? "written" : "played"}
            onChange={(e) => { player.current?.pause(); onAsWritten(e.target.value === "written"); }}
          >
            <option value="written" className="bg-[#0c0f14]">As written</option>
            <option value="played" className="bg-[#0c0f14]">As recorded</option>
          </select>
        </label>
        <label className="flex shrink-0 items-center gap-2 text-xs text-white/70">
          <span className="sr-only sm:not-sr-only">Speed</span>
          <select
            className="min-h-[44px] rounded-md border border-white/10 bg-transparent px-2 text-base"
            value={speed}
            onChange={(e) => {
              const v = Number(e.target.value);
              setSpeed(v);
              // the default too: a new sound goes back to that
              if (player.current) player.current.playbackRate = player.current.defaultPlaybackRate = v;
            }}
          >
            {SPEEDS.map((v) => <option key={v} value={v} className="bg-[#0c0f14]">{v * 100}%</option>)}
          </select>
        </label>
      </div>
      {error && <p className="mt-2 text-xs text-red-300" role="alert">{error}</p>}
    </div>
  );
}
