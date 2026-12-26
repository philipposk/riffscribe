import { Link as LinkIcon, Music, Upload } from "lucide-react";

import type { Busy, Channels, Setter } from "./constants";

/** Step 1: drop a file, try the demo song, or fetch one through the local helper. */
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
  /** Load the bundled demo song. */
  loadDemo: () => Promise<void>;
  log: string;
  /** Where "Back to the meeting" goes, when the song came from a Catchy meeting. */
  backLink?: string | null;
}

export default function LoadPanel({
  busy, loadFile, file, wantedSong, audio, helperUp, recheckHelper, linkUrl, setLinkUrl, loadFromLink, loadDemo, log, backLink,
}: LoadPanelProps) {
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
        <span className="text-xs text-faint">Nothing is uploaded. The file never leaves your browser.</span>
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
      {helperUp && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            type="text"
            className="min-w-0 flex-1"
            aria-label="Link to a song"
            placeholder="…or paste a link (YouTube, SoundCloud, a direct mp3)"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && linkUrl.trim()) void loadFromLink(linkUrl.trim()); }}
          />
          <button
            className="btn"
            disabled={!linkUrl.trim() || !!busy}
            onClick={() => void loadFromLink(linkUrl.trim())}
          >
            <LinkIcon size={15} /> Fetch
          </button>
        </div>
      )}
      {helperUp === false && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-faint">
          <span>
            Have a YouTube or SoundCloud link? A web page can&rsquo;t open those by itself: it needs the
            Riffscribe link helper running on this computer. On a phone, record the screen while the song
            plays, then pick that recording above.
          </span>
          <button type="button" className="btn py-1 text-xs" onClick={() => void recheckHelper()} disabled={!!busy}>
            Check for the helper again
          </button>
        </p>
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
