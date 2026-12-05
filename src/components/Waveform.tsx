"use client";
/** Waveform strip: click to seek, drag to set the practice loop. */
import { useEffect, useRef, useState } from "react";
import { loopFromStart, loopToEnd } from "./studio/useShortcuts";
import { watchWaveform } from "./studio/waveformPainter";

interface Props {
  peaks: Float32Array | null;
  duration: number;
  time: number;
  loop: [number, number] | null;
  onSeek: (t: number) => void;
  onLoop: (l: [number, number] | null) => void;
}

export default function Waveform({ peaks, duration, time, loop, onSeek, onLoop }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  useEffect(() => {
    if (canvas.current) return watchWaveform(canvas.current, peaks);
  }, [peaks]);

  const region = drag ? [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)] : loop;
  const percent = (t: number) => `${100 * Math.max(0, Math.min(1, t / duration))}%`;

  const posFor = (e: React.PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * duration;
  };

  const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

  // Keyboard and one-tap ways to set a loop: dragging a thin canvas is hard on touch and impossible by keyboard.
  // Same rules as the [ and ] keys; a loop too short to play (end at 0:00, start at the end) is not set.
  const setLoopStart = () => {
    const next = loopFromStart(time, duration, loop);
    if (next) onLoop(next);
  };
  const setLoopEnd = () => {
    const next = loopToEnd(time, duration, loop);
    if (next) onLoop(next);
  };

  return (
    <div>
      <div className="relative rounded-lg">
        <canvas
          ref={canvas}
          // touch-none: without it a finger drag scrolls the page (or is cancelled) instead of drawing a loop.
          className="block h-24 w-full cursor-crosshair touch-none rounded-lg border border-[var(--color-line)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
          style={{ touchAction: "none" }}
          role="slider"
          tabIndex={0}
          aria-label="Song position"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(time)}
          aria-valuetext={`${fmt(time)} of ${fmt(duration)}`}
          onKeyDown={(e) => {
            if (duration <= 0) return;
            const step = e.shiftKey ? 1 : 5;
            let to: number | null = null;
            if (e.key === "ArrowRight" || e.key === "ArrowUp") to = time + step;
            else if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = time - step;
            else if (e.key === "Home") to = 0;
            else if (e.key === "End") to = duration;
            if (to === null) return;
            e.preventDefault();
            onSeek(Math.max(0, Math.min(duration, to)));
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ from: posFor(e), to: posFor(e) });
          }}
          onPointerMove={(e) => {
            // A drag that lost its pointer (cancelled, or released elsewhere) must not keep resizing.
            if (drag && e.currentTarget.hasPointerCapture(e.pointerId)) setDrag({ ...drag, to: posFor(e) });
          }}
          onPointerUp={(e) => {
            if (!drag) return;
            const p = posFor(e);
            if (Math.abs(p - drag.from) > duration * 0.01) {
              onLoop([Math.min(drag.from, p), Math.max(drag.from, p)]);
            } else {
              onSeek(p);
              onLoop(null);
            }
            setDrag(null);
          }}
          // The browser took the gesture, or the pointer was lost: abandon the half-drawn loop.
          onPointerCancel={() => setDrag(null)}
          onLostPointerCapture={() => setDrag(null)}
        />
        {/* Keep playback and loop feedback off the peak bitmap, and out of the hit/accessibility trees. */}
        {duration > 0 && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-px overflow-hidden rounded-[inherit]">
            {region && (
              <span
                className="absolute inset-y-0 border border-emerald-400/80 bg-emerald-400/[0.16]"
                style={{ left: percent(region[0]), right: percent(duration - region[1]) }}
              />
            )}
            <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[var(--color-accent)]" style={{ left: percent(time) }} />
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn text-xs" onClick={setLoopStart} disabled={!loopFromStart(time, duration, loop)}>
          Set loop start
        </button>
        <button type="button" className="btn text-xs" onClick={setLoopEnd} disabled={!loopToEnd(time, duration, loop)}>
          Set loop end
        </button>
      </div>
    </div>
  );
}
