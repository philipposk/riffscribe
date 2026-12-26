/// <reference lib="webworker" />
/** The AI split on a computer: WebGPU when the browser has it, multi-threaded WASM otherwise. */
import * as ort from "onnxruntime-web";
import { serveStems } from "./stemsCore";

ort.env.wasm.wasmPaths = "/ort/";
ort.env.wasm.numThreads =
  typeof SharedArrayBuffer !== "undefined"
    ? Math.min(4, (navigator.hardwareConcurrency || 4))
    : 1;

serveStems(ort);
