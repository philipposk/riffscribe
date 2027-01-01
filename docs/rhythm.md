# Writing the rhythm

How a part's notes, which come in seconds, become note values. Since 1 January 2027 the page follows the players:
it used to lay every song on a metronome set to its average tempo, and a band that breathes is half a beat away from
that within a minute.

1. **Beats** (`estimateTempo` in `src/lib/audio/analyze.ts`). After the average tempo, each beat is found by
   dynamic programming (Ellis, "Beat tracking by dynamic programming", 2007) on how strongly notes start in the
   whole recording plus how strongly they start below 250 Hz, where the bass and the bass drum are. Fast swing
   heard at half its tempo is recognised and doubled. The times travel in `settings.beats`. Changing the tempo by
   hand drops them, except to the tempo heard, its double or its half.
2. **Places** (`src/lib/transcribe/beatGrid.ts`, used by `quantize`). For a single line on a sixteenth grid, the
   swing and how far the player leans behind the band are fitted together, then all the notes are placed at
   once: on the beat, on the swung off-beat, or on a sixteenth where the playing clearly asks for it. Swung
   lines are written in even eighths under a swing sign.
3. **Phrases** (`quantize`). A phrase ends where the player is silent for 0.27 s and starts again at least a beat
   later. Only there, or where the silence passes half a beat, is a rest written; smaller gaps are how a note was
   played. Each phrase of three notes or more gets a slur. Notes that fill under 45% of their value get a
   staccato dot.
4. **Playing it back** (`writtenNotes`). A saved chart's page plays the sheet itself: written lengths, its swing, an
   even tempo. "As recorded" plays the timing of the recording.

Chords, and songs in which the beat is not a quarter, use the beats but keep plain rounding. Where bar one starts is still
a guess to the nearest beat: finding it from the sound did no better than chance on these songs, so the bar
offset slider stays.

## Measured

Eight solos with notes, beats and bar positions written down by people (Weimar Jazz Database, ODbL) and the opening
70 seconds of Chet Baker's "Summertime" against a published part. The settings were chosen with these same songs in
view, so expect somewhat less on others. Beats: F1 within 70 ms. Places: share of the notes the app
found that are written exactly where the sheet has them, one shift for the whole song allowed.

| Song | Beats, before | Beats, now | Places, before | Places, now |
|---|---|---|---|---|
| Just Friends, trumpet | 0.58 | 0.98 | 43% | 90% |
| Long Ago and Far Away, trumpet | 0.12 | 0.96 | 32% | 90% |
| Sandu, trumpet | 0.41 | 1.00 | 51% | 52% |
| So What, trumpet | 0.53 | 0.98 | 37% | 37% |
| So What, tenor sax | 0.80 | 1.00 | 68% | 76% |
| So What, alto sax | 0.48 | 1.00 | 36% | 90% |
| Blue Rondo à la Turk, alto sax | 0.58 | 0.99 | 35% | 79% |
| My Ideal, tenor sax | 0.48 | 0.92 | 63% | 85% |
| Summertime, trumpet (in the studio's own run) | | | 30% | 84% |

| Kind | Right |
|---|---|
| Phrase ends, notes typed in by people, 456 solos | 90% found, 86% of those marked are right |
| Phrase ends, the app's own right notes, 8 solos | 131 of 148 found, 46 extra |

The trumpet solos on "So What" and "Sandu" score low because their transcriber wrote the lean behind the beat out as sixteenths ("one e"),
where the app writes the plain eighth; their beats are right.

Quick repeats of one pitch are still sometimes joined: 31 of 146 in these songs.

`scripts/verify-rhythm.mjs` checks each step on made-up input.
