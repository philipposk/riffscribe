/// <reference lib="webworker" />
/**
 * Demucs stem separation, inside a Web Worker: stems.worker.ts for computers,
 * stemsLite.worker.ts for iPhones and iPads.
 *
 * Runs Meta's HTDemucs (the same model the "AI stem splitter" sites charge for)
 * through ONNX Runtime Web. WebGPU when the browser has it, multi-threaded WASM
 * otherwise. The ~180MB model is cached by the browser after the first run, and
 * the audio itself never leaves the machine.
 */
import { DemucsProcessor } from "demucs-web";
import { fetchModel } from "./modelFile";

type In = { type: "separate"; left: Float32Array; right: Float32Array; modelUrl: string };

type Out =
  | { type: "download"; loaded: number; total: number }
  | { type: "progress"; progress: number; segment: number; segments: number }
  | { type: "log"; phase: string; message: string }
  | { type: "preparing" }
  | { type: "error"; message: string }
  | {
      type: "done";
      stems: Record<string, { left: Float32Array; right: Float32Array }>;
    };

const post = (m: Out, transfer?: Transferable[]) =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer ?? []);

/** Answer the page's requests with this ONNX Runtime build. */
export function serveStems(ort: unknown, sessionOptions: Record<string, unknown> = {}) {
  let processor: DemucsProcessor | null = null;
  let loadedFor = "";

  async function getProcessor(modelUrl: string) {
    if (processor && loadedFor === modelUrl) return processor;
    const p = new DemucsProcessor({
      ort,
      sessionOptions,
      onProgress: (i) =>
        post({ type: "progress", progress: i.progress, segment: i.currentSegment, segments: i.totalSegments }),
      onLog: (phase, message) => post({ type: "log", phase, message }),
    });
    const buffer = await fetchModel(
      modelUrl,
      (loaded, total) => post({ type: "download", loaded, total }),
      () => post({ type: "log", phase: "model", message: "using cached model" }),
    );
    post({ type: "preparing" });
    await p.loadModel(buffer);
    processor = p;
    loadedFor = modelUrl;
    return p;
  }

  self.onmessage = async (e: MessageEvent<In>) => {
    try {
      const { left, right, modelUrl } = e.data;
      const p = await getProcessor(modelUrl);
      const result = await p.separate(left, right);
      const stems = {
        vocals: result.vocals,
        drums: result.drums,
        bass: result.bass,
        other: result.other,
      };
      const transfer: Transferable[] = [];
      for (const s of Object.values(stems)) {
        transfer.push(s.left.buffer as ArrayBuffer, s.right.buffer as ArrayBuffer);
      }
      post({ type: "done", stems }, transfer);
    } catch (err) {
      post({ type: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };
}
