# Picking the lead line out of a band

`src/lib/transcribe/lead.ts` decides which of Basic Pitch's notes belong to the lead instrument when
a one-note-at-a-time part is written from the mix or from the "everything else" stem. Vocal and bass
stems, bass parts and instruments recorded alone skip it and only get `cleanMonoLine`.

Measured on eleven clips of 45 to 70 seconds: one real recording (a jazz quartet, trumpet lead,
graded against a published transcription) and ten computer-made ones with a known answer. Cells are
right notes found / notes in the answer + extra notes, then F1. A note is right with the same pitch
and a start within 0.12 s. "Loudest" and "highest" are the two older rules in `cleanMonoLine`.
The weights were chosen on these same clips, so expect less on other music.

| Clip | loudest | highest | lead line |
|---|---|---|---|
| Real quartet, trumpet | 108/139 +83, 0.66 | 105/139 +84, 0.64 | 103/139 +8, 0.82 |
| Made quartet, trumpet | 109/138 +90, 0.65 | 105/138 +98, 0.62 | 120/138 +3, 0.92 |
| Trumpet and piano | 110/138 +54, 0.73 | 101/138 +70, 0.65 | 114/138 +3, 0.89 |
| Sax, organ, bass | 63/79 +36, 0.71 | 39/79 +63, 0.43 | 65/79 +0, 0.90 |
| Violin, guitar, bass | 55/69 +82, 0.53 | 64/69 +83, 0.59 | 64/69 +1, 0.96 |
| Flute, piano, bass | 67/78 +24, 0.79 | 74/78 +18, 0.87 | 74/78 +7, 0.93 |
| Sax with a quiet middle, piano, bass | 45/73 +72, 0.47 | 59/73 +61, 0.61 | 59/73 +0, 0.89 |
| Guitar alone, tune over chords | 31/74 +35, 0.44 | 62/74 +19, 0.80 | 57/74 +20, 0.76 |
| Piano alone, tune over broken chords | 11/78 +79, 0.13 | 73/78 +87, 0.61 | 72/78 +26, 0.82 |
| Sax alone | 67/72 +0, 0.96 | 67/72 +0, 0.96 | 67/72 +0, 0.96 |
| Trumpet alone | 125/138 +2, 0.94 | 125/138 +2, 0.94 | 125/138 +2, 0.94 |

Most of the right notes still missing are repeats of the same pitch: `cleanMonoLine` joins them,
because the model also restarts one held note with vibrato, and the gap alone does not tell the two
apart.

When the lead rests for longer than about five seconds, only the band is near, and the loudest of it
is written as the lead.
