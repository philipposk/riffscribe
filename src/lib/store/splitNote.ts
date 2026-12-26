/**
 * A phone that runs out of memory closes the page without a word, so nothing can catch it. While a
 * split runs, a note says how far it got; still finding it on arrival means the page was closed.
 */
const KEY = "riffscribe-split-running";

export function noteSplit(phase: string): void {
  try { localStorage.setItem(KEY, phase); } catch { /* private mode: no note */ }
}

export function clearSplitNote(): void {
  try { localStorage.removeItem(KEY); } catch { /* as above */ }
}

/** What the split was doing when the page was closed under it, once; null when nothing went wrong. */
export function takeSplitNote(): string | null {
  try {
    const phase = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    return phase;
  } catch {
    return null;
  }
}
