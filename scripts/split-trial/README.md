# Does splitting out one instrument give better notes?

A trial, not part of `npm test`. `gen.py` makes five 30-second bands from General MIDI samples (needs
`fluidsynth`, `fluid-soundfont-gm`, `ffmpeg`, and the Python packages `mido`, `numpy`, `soundfile`), each with a
known answer for one instrument. `grade.mjs` writes that instrument's notes with the app's own code
and counts them. A note is right with the same pitch and a start within 0.12 s.

    python3 scripts/split-trial/gen.py /tmp/trial
    node --experimental-strip-types scripts/split-trial/grade.mjs /tmp/trial <folder of separated parts>

Separated parts go in `<folder>/<clip>/<instrument>.wav`; `server/splitter/try_local.py` makes them.
Results from 27 December 2026, with every instrument split at once, are in
[docs/findings-2026-12.md](../../docs/findings-2026-12.md#what-splitting-adds). The sampler version and the
splitting windows move a row by up to about four notes, so treat smaller differences as noise.
