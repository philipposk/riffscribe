/** 128 kbps stereo MP3 — smaller than wav for phones and sharing. */
// The ESM fork: plain `lamejs` 1.2.1 throws "MPEGMode is not defined" once bundled.
import { Mp3Encoder } from "@breezystack/lamejs";

import type { Channels } from "./wav";

function toInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

/**
 * Silence our encoder puts in front of the sound once an ordinary decoder has read it, in samples.
 * Measured with ffmpeg at 128 and 192 kbps; the same whatever the sound.
 */
export const MP3_DELAY = 1105;

/** Encode interleaved stereo float samples as MP3. */
export function encodeMp3(channels: Channels, sampleRate: number, kbps = 128): Blob {
  const steps = mp3Steps(channels, sampleRate, kbps);
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}

/**
 * Let the page draw and answer clicks. Not a timer: once the player looks at another tab, browsers
 * run timers once a second and later once a minute, and a song would take an hour to get ready.
 */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); resolve(); };
    port2.postMessage(0);
  });
}

/** The same without freezing the page: it stops for a moment about every second of sound. */
export async function encodeMp3Gently(
  channels: Channels, sampleRate: number, kbps: number, onProgress?: (share: number) => void
): Promise<Blob> {
  const steps = mp3Steps(channels, sampleRate, kbps);
  for (let n = 0; ; n++) {
    const s = steps.next();
    if (s.done) return s.value;
    if (n % 40 === 0) {
      onProgress?.(s.value);
      await breathe();
    }
  }
}

/** One block at a time, saying how far it got. */
function* mp3Steps(channels: Channels, sampleRate: number, kbps: number): Generator<number, Blob> {
  const left = toInt16(channels[0]);
  const right = toInt16(channels.length > 1 ? channels[1] : channels[0]);
  const encoder = new Mp3Encoder(2, sampleRate, kbps);
  const block = 1152;
  const chunks: Uint8Array[] = [];

  for (let i = 0; i < left.length; i += block) {
    const l = left.subarray(i, i + block);
    const r = right.subarray(i, i + block);
    const mp3buf = encoder.encodeBuffer(l, r);
    if (mp3buf.length) chunks.push(mp3buf);
    yield i / left.length;
  }
  const tail = encoder.flush();
  if (tail.length) chunks.push(tail);

  return new Blob(chunks as BlobPart[], { type: "audio/mpeg" });
}
