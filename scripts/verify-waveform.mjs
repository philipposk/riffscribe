#!/usr/bin/env node
/** Static wave peaks are invalidated by source or size, never by the playback clock. */
import assert from "node:assert/strict";
import { watchWaveform } from "../src/components/studio/waveformPainter.ts";

const events = new Map(), calls = [], surfaces = [], density = new Map();
globalThis.window = {
  devicePixelRatio: 1.25,
  matchMedia: (query) => ({
    addEventListener: (_, fn) => density.set(query, fn),
    removeEventListener: (_, fn) => { if (density.get(query) === fn) density.delete(query); },
  }),
  addEventListener: (key, fn) => events.set(key, fn),
  removeEventListener: (key, fn) => { if (events.get(key) === fn) events.delete(key); },
};
globalThis.ResizeObserver = class {
  constructor(callback) { this.notify = callback; surfaces.push(this); }
  observe(el) { this.target = el; }
  disconnect() { this.target = null; }
};
const ctx = { setTransform() {}, fillRect(...rect) { calls.push(rect); } };
const canvas = { width: 300, height: 150, clientWidth: 3, clientHeight: 5, getContext: () => ctx };
const off = watchWaveform(canvas, Float32Array.of(0, 1, 0.5));
assert.deepEqual([canvas.width, canvas.height], [4, 6], "fractional zoom rounds the backing store");
assert.equal(calls.length, 4);
assert.ok(calls[2][3] > calls[1][3], "peak heights reflect the song");
surfaces[0].notify(); events.get("resize")();
assert.equal(calls.length, 4, "unchanged geometry must not repaint");

canvas.clientWidth = 6;
surfaces[0].notify();
assert.equal(canvas.width, 8);
assert.equal(calls.length, 11, "container-only resize paints without playback");
window.devicePixelRatio = 2;
density.get("(resolution: 1.25dppx)")();
assert.deepEqual([...density.keys()], ["(resolution: 2dppx)"]);
assert.deepEqual([canvas.width, canvas.height], [12, 10]);
off();
assert.equal(surfaces[0].target, null);
assert.equal(density.size, 0);
assert.equal(events.size, 0);
const before = calls.length;
const clear = watchWaveform(canvas, null);
assert.equal(calls.length, before + 1, "removing a song clears its old peaks at the same size");
clear();
delete globalThis.ResizeObserver;
canvas.clientWidth = 0;
const fallback = watchWaveform(canvas, Float32Array.of(0.7));
assert.equal(calls.length, before + 1, "a hidden surface waits for measurable dimensions");
canvas.clientWidth = 8; events.get("resize")();
assert.equal(calls.length, before + 10);
fallback();
assert.equal(events.size, 0);
console.log("ok - peak drawing, source invalidation, element resize, fractional zoom, fallback and cleanup");
