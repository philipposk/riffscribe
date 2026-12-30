/// <reference lib="webworker" />
/**
 * The careful listen for the lead line (transcribe/close.ts), off the page. The song never leaves
 * the machine; the model file is kept by the browser after the first time.
 */
import * as ort from "onnxruntime-web/wasm";
import { CloseMaps, WINDOW, WINDOW_VALUES, windowCount, windowOf } from "../transcribe/close";
import { fetchModel } from "./modelFile";

ort.env.wasm.wasmPaths = "/ort/";
// One core is left for the page.
ort.env.wasm.numThreads = Math.min(8, Math.max(1, (navigator.hardwareConcurrency || 4) - 1));

self.onmessage = async (e: MessageEvent<{ audio: Float32Array; modelUrl: string }>) => {
  const post = (m: unknown) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);
  try {
    const { audio, modelUrl } = e.data;
    const model = await fetchModel(modelUrl, (loaded, total) => post({ type: "download", loaded, total }));
    post({ type: "preparing" });
    const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
    const maps = new CloseMaps(audio.length);
    const of = windowCount(audio.length);
    const began = performance.now();
    for (let i = 0; i < of; i++) {
      const { maps: answer } = await session.run({ audio: new ort.Tensor("float32", windowOf(audio, i), [1, WINDOW]) });
      const values = answer.data as Float32Array;
      if (values.length !== WINDOW_VALUES || !Number.isFinite(values[0])) throw new Error("the listening model gave no usable answer");
      maps.add(i, values);
      answer.dispose();
      const done = i + 1;
      post({ type: "listening", done, of, left: ((performance.now() - began) / 1000 / done) * (of - done) });
    }
    post({ type: "done", notes: maps.notes() });
  } catch (err) {
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
