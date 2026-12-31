/**
 * A plucked string (guitar, bass, ukulele, mandolin, banjo).
 *
 * Extended Karplus-Strong: one period of a string pulled aside and let go runs round a delay line, and
 * a gentle low-pass in the loop takes the high overtones away first, as on a real string. Adding up
 * sines that all fade together, which is what this replaced, sounds like an organ with a short key.
 */

/** Where along the string the finger pulls, as a fraction of its length. */
const PLUCK_AT = 0.17;
/** Seconds for an open low E to fade by 60 dB; higher notes fade sooner. */
const RING_LOW_E = 11;
/** Overtones above this are soft in the pluck itself: a finger, not a hard pick. */
const FINGER_HZ = 2600;
/** Letting go of the fret: seconds to fade by about two thirds. */
const RELEASE = 0.045;
const ATTACK = 0.0015;

/**
 * Adds one note to `out` from sample `start`. `level` is roughly its peak, `soft` (0..1) how hard it was played.
 * `held` is how long the finger stays down, in seconds.
 */
export function addPluck(
  out: Float32Array, start: number, freq: number, held: number, level: number, soft: number,
  sr: number, rand: () => number
): void {
  const w = (2 * Math.PI * freq) / sr;
  // The loop's low-pass: y = (1 - s)x[n] + s·x[n-1]. A high note goes round more often, so it needs less of it.
  const s = Math.max(0.04, Math.min(0.5, 0.42 * Math.sqrt(110 / freq)));
  const re = 1 - s + s * Math.cos(w), im = s * Math.sin(w);
  const filterDelay = Math.atan2(im, re) / w;
  // The delay line, a one-pole all-pass for the fraction of a sample, and the filter add up to one period.
  const whole = sr / freq - filterDelay;
  let len = Math.floor(whole);
  let frac = whole - len;
  if (frac < 0.1) { len--; frac++; }
  if (len < 2) return;
  const c = Math.sin(((1 - frac) * w) / 2) / Math.sin(((1 + frac) * w) / 2);
  const ring = RING_LOW_E * Math.pow(82.4 / freq, 0.55);
  const g = Math.min(0.99995, Math.pow(10, -3 / (freq * ring)) / Math.hypot(re, im));

  // One period of the string's movement at the bridge, with a trace of noise for the fingertip.
  const line = new Float64Array(len);
  const top = Math.min(40, Math.floor((sr * 0.42) / freq));
  const edge = FINGER_HZ * (0.6 + 0.8 * soft);
  let peak = 0;
  for (let h = 1; h <= top; h++) {
    const f = h * freq;
    const a = Math.sin(Math.PI * h * PLUCK_AT) / h / (1 + (f / edge) ** 2);
    for (let i = 0; i < len; i++) line[i] += a * Math.sin((2 * Math.PI * h * i) / len);
  }
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(line[i]));
  if (!(peak > 0)) return;
  let noise = 0;
  for (let i = 0; i < len; i++) {
    noise += 0.3 * (rand() * 2 - 1 - noise);
    line[i] = line[i] / peak + 0.05 * noise;
  }

  const total = Math.min(out.length - start, Math.floor((held + RELEASE * 7) * sr));
  const letGo = Math.floor(held * sr);
  const fade = Math.exp(-1 / (RELEASE * sr));
  const rise = Math.max(1, Math.floor(ATTACK * sr));
  let pos = 0, before = 0, apIn = 0, apOut = 0, env = 1;
  for (let i = 0; i < total; i++) {
    const x = line[pos];
    const low = g * ((1 - s) * x + s * before);
    before = x;
    const y = c * low + apIn - c * apOut;
    apIn = low;
    apOut = y;
    line[pos] = y;
    if (++pos === len) pos = 0;
    if (i > letGo) env *= fade;
    out[start + i] += x * level * env * (i < rise ? i / rise : 1);
  }
}
