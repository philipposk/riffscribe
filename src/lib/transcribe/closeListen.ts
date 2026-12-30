/**
 * The page's side of the careful listen: whether this device is up to it, and the worker that does it.
 */
import { isAppleTouch } from "../device";
import type { LeadNote } from "./close";

/** Ours, not dettato's own file: the lead odds are added to it. A changed file needs a new name, because it is cached for good. */
export const CLOSE_MODEL = "/models/lead/dettato-lead-1.onnx";

export interface CloseDevice {
  isolated: boolean;
  cores: number;
  phone: boolean;
}

/**
 * A computer whose browser lets the model use several cores. On one core it takes minutes for each
 * minute of music, and a phone has neither the memory nor the patience.
 */
export const canListenClosely = (d: CloseDevice) => d.isolated && d.cores >= 4 && !d.phone;

export function thisDevice(): CloseDevice {
  return {
    isolated: globalThis.crossOriginIsolated === true,
    cores: navigator.hardwareConcurrency || 1,
    phone: isAppleTouch() || /Android|Mobile/i.test(navigator.userAgent),
  };
}

export type CloseStep =
  | { type: "download"; loaded: number; total: number }
  | { type: "preparing" }
  /** `left`: seconds still to go, going by the windows done so far. */
  | { type: "listening"; done: number; of: number; left: number };

/** "about 2 minutes left", or "" while there is nothing to go by. */
export function timeLeft(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 50) return `about ${Math.max(10, Math.ceil(seconds / 10) * 10)} seconds left`;
  const minutes = Math.round(seconds / 60) || 1;
  return `about ${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
}

/** The notes of a recording (mono, CLOSE_RATE), each with its odds. Stops with the signal's reason. */
export function listenClosely(audio: Float32Array, signal: AbortSignal, onStep: (step: CloseStep) => void): Promise<LeadNote[]> {
  signal.throwIfAborted();
  const worker = new Worker(new URL("../workers/close.worker.ts", import.meta.url), { type: "module" });
  let stop = () => {};
  return new Promise<LeadNote[]>((resolve, reject) => {
    stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    worker.onerror = (e) => reject(new Error(e.message || "the careful listen crashed"));
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === "done") resolve(m.notes);
      else if (m.type === "error") reject(new Error(m.message));
      else onStep(m);
    };
    worker.postMessage({ audio, modelUrl: CLOSE_MODEL }, [audio.buffer as ArrayBuffer]);
  }).finally(() => {
    signal.removeEventListener("abort", stop);
    worker.terminate();
  });
}
