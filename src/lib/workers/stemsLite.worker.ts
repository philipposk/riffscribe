/// <reference lib="webworker" />
/**
 * The AI split on an iPhone or iPad, where a page that uses too much memory is simply closed.
 *
 * It uses ONNX Runtime's plain WASM build. The WebGPU one is twice the size and Safari 26 has been
 * reported to run away compiling it (WebKit bug 304810). Slower, but lighter.
 */
import * as ort from "onnxruntime-web/wasm";
import { capWasmMemory } from "./wasmMemory";
import { serveStems } from "./stemsCore";

capWasmMemory();
ort.env.wasm.wasmPaths = "/ort/";
ort.env.wasm.numThreads = 1;

serveStems(ort, { executionProviders: ["wasm"], enableCpuMemArena: false, enableMemPattern: false });
