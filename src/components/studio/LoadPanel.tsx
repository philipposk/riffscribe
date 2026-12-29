import { useSyncExternalStore } from "react";
import { Circle, ExternalLink, Link as LinkIcon, Music, Square, Upload } from "lucide-react";

import { linkIn, tabRecordingSupport, type TabRecording } from "@/lib/audio/tabSound";

import type { Busy, Channels, Setter } from "./constants";

const noChange = () => () => {};

/** Step 1: drop a file, try the demo song, or bring one in from a link. */
export interface LoadPanelProps {
  busy: Busy;
  loadFile: (f: File, restoring?: boolean) => Promise<void>;
  file: File | null;
  wantedSong: string | null;
  audio: Channels | null;
  helperUp: boolean | null;
  /** Look for the link helper again, after starting it. */
  recheckHelper: () => Promise<void>;
  linkUrl: string;
  setLinkUrl: Setter<string>;
  loadFromLink: (link: string) => Promise<void>;
  /** Record the song while it plays in another tab. */
  recordTab: (link: string) => Promise<void>;
  tabRecording: boolean;
  stopTab: () => Promise<void>;
  /** Load the bundled demo song. */
  loadDemo: () => Promise<void>;
  log: string;
  /** Where "Back to the meeting" goes, when the song came from a Catchy meeting. */
  backLink?: string | null;
}

export default function LoadPanel({
  busy, loadFile, file, wantedSong, audio, helperUp, recheckHelper, linkUrl, setLinkUrl, loadFromLink, recordTab, tabRecording, stopTab, loadDemo, log, backLink,
}: LoadPanelProps) {
  // The server cannot know the browser, so the link box waits for the page to be live.
  const canRecord = useSyncExternalStore<TabRecording | null>(noChange, () => tabRecordingSupport(navigator), () => null);
  const link = linkIn(linkUrl);
  return (
    <section className="panel no-print mb-5 p-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-medium">
        <span className="step-badge">1</span> Load a song
      </h2>
      <label
        className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--color-line)] px-4 py-8 text-center hover:border-white/30 focus-within:border-[var(--color-accent)] focus-within:outline focus-within:outline-2 focus-within:outline-[var(--color-accent)]"
        aria-disabled={!!busy || undefined}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          // A split or transcription still running would land on the new song.
          const f = e.dataTransfer.files?.[0];
          if (f && !busy) void loadFile(f);
        }}
      >
        <Upload size={20} className="text-white/50" />
        <span className="text-sm">
          {file ? <b>{file.name}</b> : "Drop a song or a screen recording here — or click to pick one"}
        </span>
        <span className="text-xs text-faint">Opening a song does not upload it. It stays in your browser.</span>
        <input
          type="file" accept=".mp3,.wav,.m4a,.flac,.ogg,.aac,.mp4,.mov,audio/*,video/*" className="sr-only"
          disabled={!!busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = ""; // so picking the same file again counts as a new try
            if (f && !busy) void loadFile(f);
          }}
        />
      </label>
      {!file && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-faint">
          <button type="button" className="btn py-1 text-xs" onClick={() => void loadDemo()} disabled={!!busy}>
            <Music size={14} aria-hidden /> Try the demo song
          </button>
          No song to hand? A short synthesised tune, free to use.
        </p>
      )}
      {wantedSong && !audio && (
        <p className="mt-4 rounded-lg border border-[var(--color-accent)]/40 bg-[#1a1608] px-4 py-3 text-sm">
          Your notes are open. Drop <b>{wantedSong}</b> above to hear it with its stems — the recording
          isn&rsquo;t on this device, and it never leaves the one it was made on.
        </p>
      )}
      {canRecord && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              inputMode="url"
              className="min-w-0 flex-1"
              aria-label="Link to a song"
              placeholder="…or paste a link (YouTube, Instagram, Facebook…)"
              value={linkUrl}
              disabled={tabRecording}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && helperUp && link && !busy) void loadFromLink(link.href); }}
            />
            {helperUp ? (
              <button className="btn" disabled={!link || !!busy} onClick={() => link && void loadFromLink(link.href)}>
                <LinkIcon size={15} aria-hidden /> Fetch
              </button>
            ) : (
              <>
                {link && (
                  <a className="btn" href={link.href} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={15} aria-hidden /> Open the song
                  </a>
                )}
                {canRecord === "yes" && (tabRecording ? (
                  <button type="button" className="btn" onClick={() => void stopTab()}>
                    <Square size={15} aria-hidden /> Stop and use it
                  </button>
                ) : (
                  <button type="button" className="btn" disabled={!link || !!busy} onClick={() => void recordTab(linkUrl)}>
                    <Circle size={15} aria-hidden /> Record its sound
                  </button>
                ))}
              </>
            )}
          </div>
          {!helperUp && link && (
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-faint">
              {canRecord === "yes" && (
                <>
                  <li>Press <b>Open the song</b>. Let any advert finish, turn its sound on if it is muted, then pause at the start.</li>
                  <li>Come back here, press <b>Record its sound</b>, choose the song&rsquo;s tab and leave its audio switched on.</li>
                  <li>Play the song once to the end, then come back and press <b>Stop and use it</b>.</li>
                </>
              )}
              {canRecord === "phone" && (
                <>
                  <li>Start your phone&rsquo;s screen recording, with the sound on.</li>
                  <li>Press <b>Open the song</b>, turn its sound on if it is muted, and play it once to the end. Then stop the recording.</li>
                  <li>Come back here and pick that recording in the box above. Only its sound is used.</li>
                </>
              )}
              {canRecord === "other-browser" && (
                <li>This browser can&rsquo;t record a tab&rsquo;s sound. Open Riffscribe in Chrome or Edge on this computer and paste the link there.</li>
              )}
            </ol>
          )}
          {!helperUp && link && canRecord !== "other-browser" && (
            <p className="mt-2 text-xs text-faint">
              It records in real time and stays on this device. Only record music you have the right to use.
            </p>
          )}
          {helperUp === false && canRecord !== "phone" && (
            <button
              type="button"
              className="mt-2 text-xs text-faint underline underline-offset-2"
              onClick={() => void recheckHelper()}
              disabled={!!busy}
            >
              Running the Riffscribe link helper on this computer? Look for it again
            </button>
          )}
        </div>
      )}
      {backLink && (
        <p className="mt-3 text-sm">
          <a className="underline underline-offset-2" href={backLink}>← Back to the meeting</a>
        </p>
      )}
      {/* always in the page, so a screen reader hears each new line */}
      <p role="status" aria-live="polite" className={log ? "mt-3 text-xs text-faint" : "sr-only"}>{log}</p>
    </section>
  );
}
