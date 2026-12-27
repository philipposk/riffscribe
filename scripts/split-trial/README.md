# Does splitting out one instrument give better notes?

A trial, not part of `npm test`. `gen.py` makes five 30-second bands from General MIDI samples (needs
`fluidsynth`, `fluid-soundfont-gm`, and the Python packages `mido`, `numpy`, `soundfile`), each with a
known answer for one instrument. `grade.mjs` writes that instrument's notes with the app's own code
and counts them. A note is right with the same pitch and a start within 0.12 s.

    python3 scripts/split-trial/gen.py /tmp/trial
    node --experimental-strip-types scripts/split-trial/grade.mjs /tmp/trial <folder of separated parts>

Separated parts go in `<folder>/<clip>/<instrument>.wav`. Results on 27 December 2026, before any
splitter was tried (right / in the answer, + extra notes):

| Clip, instrument wanted | From the whole band | Same instrument alone |
|---|---|---|
| Trumpet in front of piano, bass, drums | 45/51 +0 | 43/51 +1 |
| Sax in front of organ, bass, drums | 31/56 +0 | 34/56 +1 |
| Cello under a violin | 8/54 +46 | 42/54 +2 |
| Sax under a trumpet | 7/48 +38 | 39/48 +1 |
| Clarinet under a flute | 32/56 +16 | 44/56 +2 |

The app already finds an instrument that leads the band. Splitting has the most to give when the
wanted instrument is not the lead. No splitter has been measured on these clips yet.
