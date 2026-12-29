import { Check, FileMusic, Loader2, Scissors, Wand2 } from "lucide-react";

import { INSTRUMENTS, type InstrumentId } from "@/lib/types";
import Mixer, { type MixTrack } from "../Mixer";
import { pickedId } from "@/lib/split/parts";
import { STEM_LABEL, pickRows, type Busy, type MixState, type Setter, type Source, type StemMode } from "./constants";
import PickInstrument from "./PickInstrument";
import ExportMenu, { type ExportMenuProps } from "./ExportMenu";

/** Step 2: instant or AI split, the mixer, and the export menu. */
export interface SplitPanelProps {
  busy: Busy;
  runInstant: () => Promise<boolean>;
  /** Set when the song is mono: why the instant split cannot work, and what can. */
  monoNote: string | null;
  startAiSplit: () => Promise<void>;
  aiSplitCautionGb: number | null;
  setAiSplitCautionGb: Setter<number | null>;
  runDemucs: () => Promise<boolean>;
  restored: string | null;
  forgetSong: () => Promise<void>;
  mixTracks: MixTrack[];
  activeSolo: string | null;
  setSoloed: Setter<string | null>;
  exportTrack: (id: string) => Promise<void>;
  setMix: Setter<MixState>;
  /** The same menu as the notes panel's, with the same handlers. */
  exportMenu: ExportMenuProps;
  /** "none" until the song is split. */
  stemMode: StemMode;
  /** The instrument the next part is written for (the same setting as in step 4). */
  instrument: InstrumentId;
  setInstrument: (id: InstrumentId) => void;
  /** Write one stem out as notes and go to the score. */
  writePart: (from: Source) => Promise<void>;
  signedIn: boolean;
  /** Split one instrument out on the server and write its notes. */
  takeOut: (id: string) => Promise<void>;
}

/** Drums are left out: the transcriber writes pitches, and a kit has none to write. */
const WRITABLE: Record<"ai" | "instant", { id: Source; label: string; hint: string }[]> = {
  ai: (["vocals", "bass", "other"] as const).map((id) => ({ id, ...STEM_LABEL[id] })),
  instant: [
    { id: "vocals", label: "Centre / vocal", hint: "usually the singer" },
    { id: "other", label: "Backing track", hint: "everything around the singer" },
  ],
};

const writable = (mode: Exclude<StemMode, "none">) =>
  mode === "ai" || mode === "instant" ? WRITABLE[mode] : pickRows(mode).filter((r) => r.id !== "drums");

export default function SplitPanel({
  busy, runInstant, monoNote, startAiSplit, aiSplitCautionGb, setAiSplitCautionGb, runDemucs, restored, forgetSong,
  mixTracks, activeSolo, setSoloed, exportTrack, setMix, exportMenu, stemMode, instrument, setInstrument, writePart,
  signedIn, takeOut,
}: SplitPanelProps) {
  return (
    <section className="panel no-print mb-5 p-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-medium">
        <span className="step-badge">2</span> Split it up / remove the vocals
      </h2>
      <div className="mb-4 flex flex-wrap gap-2">
        <button className="btn" onClick={runInstant} disabled={!!busy}>
          {busy?.label.startsWith("Pulling") ? <Loader2 className="animate-spin" size={15} /> : <Scissors size={15} />}
          Instant vocal removal
        </button>
        <button className="btn btn-primary" onClick={() => void startAiSplit()} disabled={!!busy}>
          {busy && /model|Separating/i.test(busy.label) ? <Loader2 className="animate-spin" size={15} /> : <Wand2 size={15} />}
          {busy && /model|Separating/i.test(busy.label) ? "Separating…" : "AI split into 4 stems"}
        </button>
      </div>
      {monoNote && stemMode === "none" && (
        <p className="mb-4 rounded-md border border-amber-400/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-100">{monoNote}</p>
      )}
      {aiSplitCautionGb != null && (
        <div className="mb-4 rounded-md border border-amber-400/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-100">
          <p>
            This phone reports about {aiSplitCautionGb} GB of memory. AI stem split may fail here.
            The desktop site is the reliable place for it. Instant vocal removal still works on stereo recordings.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn py-1 text-xs"
              disabled={!!busy}
              onClick={() => { setAiSplitCautionGb(null); void runDemucs(); }}
            >
              Continue anyway
            </button>
            <button type="button" className="btn py-1 text-xs" onClick={() => setAiSplitCautionGb(null)}>
              Not now
            </button>
          </div>
        </div>
      )}
      {restored && (
        <p className="mb-4 flex items-center gap-2 rounded-md border border-[var(--color-accent)]/25 bg-[var(--color-accent)]/10 px-3 py-2 text-xs text-white/70">
          <Check size={14} className="shrink-0 text-[var(--color-accent)]" />
          {restored}
          <button
            className="ml-auto shrink-0 underline decoration-white/30 underline-offset-2 hover:text-white"
            onClick={forgetSong}
          >
            Split it again
          </button>
        </p>
      )}
      <p className="mb-4 text-xs text-faint">
        Instant is phase-based: no download, about a second, decent on most pop mixes, stereo recordings only.
        The AI split into 4 stems runs Demucs on your machine — first run pulls a ~180 MB model, then it is cached.
        Stems are kept on this device afterwards, so a song is only ever separated once.
      </p>
      <PickInstrument {...{ busy, signedIn, stemMode, instrument, setInstrument, takeOut }} />
      {stemMode === "none" ? (
        <p className="mb-4 text-xs text-faint">
          Once the song is split, you pick a part here and get its notes for your instrument.
        </p>
      ) : (
        <div className="mb-4 rounded-lg border border-[var(--color-line)] px-3 py-3" role="group" aria-labelledby="write-part">
          <h3 id="write-part" className="mb-2 text-sm font-medium">Which part do you want the notes of?</h3>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">
              <span className="mb-1 block text-white/60">Write it for</span>
              <select value={instrument} onChange={(e) => setInstrument(e.target.value as InstrumentId)} disabled={!!busy}>
                {Object.values(INSTRUMENTS).map((i) => (
                  <option key={i.id} value={i.id}>{i.label}</option>
                ))}
              </select>
            </label>
            {writable(stemMode).map((p) => (
              <button key={p.id} className="btn" onClick={() => void writePart(p.id)} disabled={!!busy} title={p.hint}>
                <FileMusic size={15} aria-hidden /> {p.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-faint">
            {stemMode === "ai"
              ? "“Everything else” is guitars, keys and strings together. Drums have no pitches to write, so they can only be heard."
              : pickedId(stemMode)
                ? "“Everything else” is the rest of the song, with that instrument taken out."
                : "The AI split also gives you the bass on its own."}
          </p>
        </div>
      )}
      <Mixer
        tracks={mixTracks}
        soloed={activeSolo}
        onSolo={setSoloed}
        onDownload={exportTrack}
        downloadDisabled={!!busy}
        onChange={(id, p) => setMix((m) => ({ ...m, [id]: { ...(m[id] ?? { gain: 1, muted: false }), ...p } }))}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <ExportMenu {...exportMenu} />
      </div>
      <p className="mt-2 text-xs text-faint">
        The arrow on each row downloads that track on its own. Audio exports use your current
        practice speed and key, and your mix and take are kept on this device when you come back.
      </p>
    </section>
  );
}
