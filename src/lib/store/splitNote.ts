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

/** What to tell the person. A page closed before any music was split will close for a short part of the song too. */
export function splitClosedMessage(phase: string): string {
  const end = `If the recording is stereo, instant vocal removal works here on the whole song. (stopped while ${phase})`;
  return phase === "separating"
    ? "The AI split needed more memory than this device had, so the page was closed and opened again. " +
        `Set a loop around the part you want, press Trim song to loop, and split that. ${end}`
    : "The AI split does not fit in this device's memory: the page was closed while it was still loading, so a " +
        `shorter song will not help. Use a computer for the AI split. ${end}`;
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

/*
 * The same for bringing back the last song on arrival. If that is what closed the page, doing it
 * again on every visit would lock the person out of the studio for good.
 */
const RESTORE_KEY = "riffscribe-restore-running";
let blocked: boolean | null = null;

/** May the last song be opened by itself? No, once, after a visit that closed while doing it. */
export function mayRestore(): boolean {
  try {
    blocked ??= localStorage.getItem(RESTORE_KEY) !== null;
    if (blocked) localStorage.removeItem(RESTORE_KEY);
  } catch {
    blocked = false;
  }
  return !blocked;
}

export function noteRestore(running: boolean): void {
  try {
    if (running) localStorage.setItem(RESTORE_KEY, "1");
    else localStorage.removeItem(RESTORE_KEY);
  } catch {
    /* private mode: no note */
  }
}
