/**
 * A single line written the way it was played.
 *
 * quantize's usual way writes what is easy to read: the player's lean is taken out and sixteenths are rare. People who
 * write down solos to study them do the opposite. How they do it was learnt from their work: for each note, how likely
 * each place is, from where it falls in the beat, the gaps to the notes around it, the tempo, and where this player's
 * notes fall in general. Then the places are chosen together, so that two notes do not share one. Measured in
 * docs/rhythm.md.
 */
import { BASE, TREES } from "./playedModel";

/** Gaps looked at on either side of a note. */
const AROUND = 5;
/** Slices of the beat in which a player's notes are counted. */
const SLICES = 16;
/** What it costs to put two notes in one place. */
const SHARED = 6;

function score(tree: number[], x: number[]): number {
  let i = 0;
  while (tree[i] >= 0) {
    const v = x[tree[i] >> 1];
    const left = Number.isNaN(v) ? (tree[i] & 1) === 1 : v <= tree[i + 1];
    i += 2;
    if (!left) i = skip(tree, i);
  }
  return tree[i + 1];
}

/** The position after the branch that starts at `i`. */
function skip(tree: number[], i: number): number {
  for (let open = 1; open > 0; i += 2) open += tree[i] < 0 ? -1 : 1;
  return i;
}

/** For each onset (in beats), how likely it is to be each sixteenth from its beat on, up to the next beat: logarithms. */
export function likelyPlaces(onsets: number[], bpm: number): number[][] {
  const n = onsets.length;
  const within = onsets.map((x) => x - Math.floor(x));
  const slices = new Array<number>(SLICES).fill(0);
  for (const f of within) slices[Math.min(SLICES - 1, Math.floor(f * SLICES))] += 1 / n;
  const density = n / (onsets[n - 1] - onsets[0]);
  return onsets.map((x, i) => {
    const seen = [within[i], bpm];
    for (let k = 1; k <= AROUND; k++) seen.push(x - (onsets[i - k] ?? NaN), (onsets[i + k] ?? NaN) - x);
    seen.push(...slices, density);
    const raw = BASE.map((base, place) => TREES.reduce((sum, round) => sum + score(round[place], seen), base));
    const top = Math.max(...raw);
    const all = top + Math.log(raw.reduce((sum, r) => sum + Math.exp(r - top), 0));
    return raw.map((r) => r - all);
  });
}

/** Written places (in beats) for the onsets of a line, given in order. */
export function placePlayed(onsets: number[], bpm: number): number[] {
  if (onsets.length < 2) return onsets.map((x) => Math.round(x * 4) / 4);
  type Node = { cost: number; at: number; from: number };
  const likely = likelyPlaces(onsets, bpm);
  const columns: Node[][] = [];
  let prev: Node[] = [{ cost: 0, at: -Infinity, from: -1 }];
  onsets.forEach((x, i) => {
    const cur: Node[] = [];
    likely[i].forEach((log, place) => {
      const at = 4 * Math.floor(x) + place;
      let cost = Infinity, from = -1;
      prev.forEach((p, j) => {
        const c = p.cost + (at === p.at ? SHARED : 0);
        if (at >= p.at && c < cost) { cost = c; from = j; }
      });
      if (from >= 0) cur.push({ cost: cost - log, at, from });
    });
    columns.push(cur);
    prev = cur;
  });
  const out: number[] = new Array(onsets.length);
  let j = prev.reduce((best, p, i) => (p.cost < prev[best].cost ? i : best), 0);
  for (let i = columns.length - 1; i >= 0; i--) {
    out[i] = columns[i][j].at / 4;
    j = columns[i][j].from;
  }
  return out;
}
