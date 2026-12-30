# Picking the lead line out of a band

`src/lib/transcribe/lead.ts` decides which of Basic Pitch's notes belong to the lead instrument when
a one-note-at-a-time part is written from the mix or from the "everything else" stem. Vocal and bass
stems, bass parts and instruments recorded alone skip it and only get `cleanMonoLine`.

## How it decides

Every note gets odds that the lead played it, and the chain of notes with the best total wins. Since 30 December
2026 the odds come from ten weights (`WEIGHTS`) fitted by logistic regression to notes with known answers: five
real jazz solos, the first chorus pair of the "Summertime" recording and ten made-up bands (trombone, cello,
violin, guitars, piano, flute, clarinet, sax, trumpet). The clean-up afterwards treats a played line differently
from a sung one (`played` in `monoline.ts`): quick notes stay, and a repeated note stays two notes when the
sound of its own harmonics drops and comes back (`restrike.ts`). Singing is written exactly as before.

Two more rules keep the band out of the soloist's rests (`ENTRY_COST`, `RANGE_COST`): coming back in after a rest
costs a little, so one weak note alone is not worth it, and a note outside the range the lead mostly plays costs
more the further out it is. On the eight solos they took 29 of 186 extra notes away and no right ones. Stronger
settings started to lose right notes of low instruments.

The answers for the solos are note lists from the
[Weimar Jazz Database](https://jazzomat.hfm-weimar.de/download/download.html) (ODbL), lined up with the
recordings by one start time and one speed each; no recording or note list is in this repo.

Right notes / notes in the answer + extra notes, then F1. A note is right with the same pitch and a start within
0.12 s. "Before" is the code of 29 December.

| From the whole band | Before | Now |
|---|---|---|
| Just Friends, trumpet | 102/191 +9, 0.68 | 141/191 +12, 0.82 |
| Sandu, trumpet | 88/201 +3, 0.60 | 150/201 +4, 0.85 |
| Blue Rondo, alto sax | 162/343 +9, 0.63 | 239/343 +11, 0.81 |
| So What, tenor sax | 149/479 +3, 0.47 | 298/479 +19, 0.75 |
| My Ideal, tenor sax with a busy piano | 154/308 +32, 0.62 | 193/308 +71, 0.68 |
| Summertime, first 104 s | 159/217 +24, 0.80 | 178/217 +49, 0.80 |
| **Kept back:** Long Ago and Far Away, trumpet | 99/171 +6, 0.72 | 133/171 +11, 0.84 |
| **Kept back:** So What, trumpet | 149/221 +5, 0.80 | 190/221 +10, 0.90 |
| **Kept back:** So What, alto sax | 160/445 +7, 0.52 | 306/445 +19, 0.80 |
| **Kept back:** Summertime, last trumpet chorus | 54/88 +28, 0.64 | 61/88 +30, 0.68 |

The kept-back rows were not used for fitting; they were looked at while choosing between versions. Ten more
made-up bands that were not fitted went from 0.83 to 0.86 on average, five others from 0.75 to 0.74.

| After splitting out "wind" | Before | Now |
|---|---|---|
| Just Friends | 145/191 +9, 0.84 | 165/191 +10, 0.90 |
| Sandu | 111/201 +3, 0.71 | 163/201 +8, 0.88 |
| Summertime, first 70 s (mono) | 112/139 +11, 0.86 | 122/139 +22, 0.86 |
| Summertime, last trumpet chorus | 61/88 +21, 0.72 | 68/88 +23, 0.76 |

On a slow, free tune such as Summertime it now finds more notes but also writes more extras. About a third of
those are the right note more than 0.12 s from where the sheet puts it.

## Notes from the server, for wind and brass

When a horn or woodwind is taken out on the server, the same graphics card also writes its notes with the
transcriber of [dettato](https://github.com/kobimusic/dettato) (Apache-2.0, 15.3 million parameters;
`server/splitter/notes.py`). The studio uses them when one instrument plays one note at a time and the
sensitivity sliders are where they started. Otherwise, and when no notes come, it listens for itself as before.

Its loudness value says how sure it was. Above 0.7 (`SURE`) a quick note is kept as a note of its own instead of
being taken for a scoop, a wobble or the note before it. That brought back 11 right notes and no extra ones.

Seven passages after splitting, 1,048 notes. The first four were used to choose `SURE`, the other three were not.

| | Right | Extra | F1 | F1, three kept back |
|---|---|---|---|---|
| Basic Pitch in the studio | 875 | 102 | 0.864 | 0.859 |
| dettato on the server | 916 | 98 | 0.889 | 0.871 |
| MuScriptor medium, told the instrument (weights not for commercial use) | 918 | 100 | 0.889 | 0.876 |
| YourMT3+, any instrument name | 755 | 235 | 0.741 | 0.758 |

With this few songs the last digits mean little: resampling the songs moves the difference between any two of
the first three by about 0.02 either way. On 13 single wind and brass lines from ChoraleBricks (392 notes) dettato gets
378 right with 4 extra, Basic Pitch 374 with 25. On guitar chords from GuitarSet it is worse (F1 0.57 against
0.72), so only the "Wind and brass" group uses it.

## The careful listen, for whole bands

On a computer (`canListenClosely` in `closeListen.ts`: a cross-origin isolated page, four cores or more, not a phone)
a single line from the full mix is read by dettato's transcriber in the browser instead of Basic Pitch. A small
layer of our own on top says how likely each note is the lead's, and those odds replace `WEIGHTS`. The song stays on the machine;
the model is one 24 MB file, fetched once. The player can press "Use the quick notes" instead of waiting, and gets the
Basic Pitch line when it fails. Recordings of one instrument alone, moved sliders and every other source skip it.

The layer is a logistic regression on the network's inner state (368 numbers per frame and key), averaged where
the note starts and over the whole note, fitted on 10 real passages and 28 made-up bands (`scripts/lead-model/`).
Each row below was scored with a layer that saw neither that recording nor another part of it; `LENIENCE_CLOSE`, the size of
the layer and the rest of the settings were chosen looking at these same rows.

| From the whole band | Basic Pitch, as above | Careful listen |
|---|---|---|
| Just Friends, trumpet | 141/191 +12, 0.82 | 168/191 +21, 0.88 |
| Sandu, trumpet | 150/201 +4, 0.85 | 179/201 +7, 0.93 |
| Blue Rondo, alto sax | 239/343 +11, 0.81 | 282/343 +17, 0.88 |
| So What, tenor sax | 298/479 +19, 0.75 | 408/479 +11, 0.91 |
| My Ideal, tenor sax with a busy piano | 193/308 +71, 0.68 | 220/308 +43, 0.77 |
| Summertime, first 104 s | 178/217 +49, 0.80 | 190/217 +35, 0.86 |
| Long Ago and Far Away, trumpet (never fitted, in any version) | 133/171 +11, 0.84 | 148/171 +5, 0.91 |
| So What, trumpet | 190/221 +10, 0.90 | 199/221 +4, 0.94 |
| So What, alto sax | 306/445 +19, 0.80 | 382/445 +16, 0.91 |
| Summertime, last trumpet chorus | 61/88 +30, 0.68 | 65/88 +31, 0.71 |
| **All ten, 2,664 notes** | **1,889 +236, 0.79** | **2,241 +190, 0.88** |

On the made-up bands, each scored by a layer that never heard its lead instrument, it is as good as the hand-made
features on dettato's notes (0.96, 0.95 and 0.93 for the three groups, against 0.95, 0.94 and 0.92). The layer in the app was
fitted on everything but Long Ago and Far Away.

Things that did not help: adding the hand-made features to the inner state, half-overlapping windows (twice the
time, the same notes), and mixing whole-band notes into a split-out part (788 +130 became 758 +80, the same F1).

Time for 50 s of music on four cores of a small cloud machine, in Chromium: about 70 s, on top of Basic Pitch.

## The first version, by hand

The older rule is still used when there is no recording to listen to. Measured on eleven clips of 45 to 70 seconds: one real recording (a jazz quartet, trumpet lead,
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
