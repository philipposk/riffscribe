/**
 * A song from a link, by recording it while it plays.
 *
 * A page cannot read the sound out of a YouTube tab, but desktop Chrome and Edge let a person
 * share a tab with its sound. So the link opens in its own tab, the person picks that tab in the
 * browser's own dialog, and what it plays is recorded here, on their computer. Nothing is
 * downloaded from the site and nothing is uploaded. Phones have no such dialog in any browser:
 * there the way in is the phone's own screen recording.
 */

/** Longest recording kept, so a tab left playing does not fill the memory. */
export const MAX_TAB_MINUTES = 20;

export type TabRecording = "yes" | "other-browser" | "phone";

type Nav = {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  userAgentData?: { mobile?: boolean };
  mediaDevices?: { getDisplayMedia?: unknown };
};

/**
 * Can this browser record another tab's sound? Safari and Firefox can share a tab but leave its
 * sound out, and nothing in the API says so beforehand; `userAgentData` exists only in the
 * Chrome family, which does share it.
 */
export function tabRecordingSupport(nav: Nav): TabRecording {
  // an iPad says it is a Mac, but no Mac has a touch screen
  const phone = /iPhone|iPad|iPod|Android/.test(nav.userAgent) || nav.userAgentData?.mobile ||
    (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
  if (phone) return "phone";
  return nav.userAgentData && typeof nav.mediaDevices?.getDisplayMedia === "function" ? "yes" : "other-browser";
}

/**
 * The web address in what was pasted, or null, from any site. "youtu.be/abc" counts; "javascript:"
 * does not. Apps often share a sentence with the link inside it, so a full address is picked out.
 */
export function linkIn(pasted: string): URL | null {
  const inside = pasted.match(/https?:\/\/[^\s<>"]+/i)?.[0].replace(/[.,;:!?'…»”’]+$/, "");
  // the bracket around "(https://…)" is not part of it
  const word = (inside && !inside.includes("(") ? inside.replace(/[)\]]+$/, "") : inside) ?? pasted.trim();
  if (!word || /\s/.test(word)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(word) ? word : `https://${word}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url : null;
  } catch {
    return null;
  }
}

/** A file name that says where the recording came from. */
export function nameFromLink(url: URL | null): string {
  if (!url) return "Recorded song";
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  const id = url.searchParams.get("v") || url.searchParams.get("story_fbid") || url.pathname.split("/").filter(Boolean).pop() || "";
  return `${host} ${id}`.replace(/[^\w.-]+/g, " ").trim();
}

/** Nothing but silence: the tab was muted, or the song was never started. */
export function isSilent(channels: Float32Array[]): boolean {
  return channels.every((c) => {
    for (let i = 0; i < c.length; i++) if (Math.abs(c[i]) > 0.001) return false;
    return true;
  });
}

export class NoTabSoundError extends Error {
  constructor() {
    super("That share came without sound. Try again: choose the song's tab, and leave “Also share tab audio” switched on.");
    this.name = "NoTabSoundError";
  }
}

export class TabRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Ask which tab, then record it. `onEnded` fires if the sharing stops by itself or runs too long. */
  async start(onEnded: () => void): Promise<void> {
    // The newer options are not in TypeScript's list yet; browsers skip the ones they do not know.
    const options = {
      // A picture has to be asked for, so ask for next to none of it. It is never recorded.
      video: { displaySurface: "browser", width: { max: 320 }, frameRate: { max: 1 } },
      // Those three are meant for calls: they would thin the music out and fold it to mono.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
      selfBrowserSurface: "exclude",
      surfaceSwitching: "exclude",
      systemAudio: "include",
    };
    const stream = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions);
    this.stream = stream;
    const sound = stream.getAudioTracks();
    if (!sound.length) {
      this.release();
      throw new NoTabSoundError();
    }
    try {
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(new MediaStream(sound), { mimeType, audioBitsPerSecond: 256_000 });
      this.chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
      recorder.start(1000);
      this.recorder = recorder;
    } catch (e) {
      this.release();
      throw e;
    }
    // "Stop sharing" in the browser's own bar, or the tab was closed.
    sound[0].addEventListener("ended", onEnded, { once: true });
    this.timer = setTimeout(onEnded, MAX_TAB_MINUTES * 60_000);
  }

  /** Stop and hand over what was recorded. Null when nothing was running. */
  async stop(name: string): Promise<File | null> {
    const recorder = this.recorder;
    if (!recorder) return null;
    this.recorder = null;
    // When the sharing ended, the browser stopped the recorder itself and its last piece is
    // already here or on its way in the same turn.
    if (recorder.state !== "inactive") {
      await new Promise<void>((done) => {
        recorder.onstop = () => done();
        recorder.stop();
      });
    } else await new Promise((done) => setTimeout(done, 0));
    const type = (recorder.mimeType || "audio/webm").split(";")[0];
    const file = new File(this.chunks, `${name}.${type === "audio/mp4" ? "m4a" : "webm"}`, { type });
    this.release();
    return file;
  }

  /** Let go of the tab and drop anything recorded. */
  release(): void {
    clearTimeout(this.timer);
    const recorder = this.recorder;
    this.recorder = null;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.chunks = [];
  }
}
