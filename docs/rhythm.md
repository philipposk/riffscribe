# Writing the rhythm

How a part's notes, which come in seconds, become note values. Since 1 January 2027 the page follows the players:
it used to lay every song on a metronome set to its average tempo, and a band that breathes is half a beat away from
that within a minute.

1. **Beats** (`estimateTempo` in `src/lib/audio/analyze.ts`). The average tempo is the one at which the music
   repeats both after a beat and after four. Each beat is found by
   dynamic programming (Ellis, "Beat tracking by dynamic programming", 2007) on how strongly notes start in the
   whole recording plus how strongly they start below 250 Hz, where the bass and the bass drum are. Fast swing
   heard at half its tempo is recognised and doubled. Where the off-beats are strong next to the beats, as in a
   riff without a band, the beats are held steadier, so that they do not slide half a beat over on the way. The times travel in `settings.beats`. Changing the tempo by
   hand drops them, except to the tempo heard, its double or its half.
2. **Places** (`src/lib/transcribe/beatGrid.ts`, used by `quantize`). For a single line on a sixteenth grid, the
   swing and how far the player leans behind the band are fitted together, then all the notes are placed at
   once: on the beat, on the swung off-beat, or on a sixteenth where the playing clearly asks for it. Swung
   lines are written in even eighths under a swing sign.
   That is "Easy to read", the default. "As it was played" (`settings.rhythm`, `playedRhythm.ts`) keeps delays and
   pushes as sixteenths instead: a small set of decision trees says how likely each place is for each note, from
   where it falls, the gaps around it, the tempo and the player's habits, and the line is placed together. It was learnt from
   211 solos of the Weimar Jazz Database by `scripts/played-rhythm/fit.py`. It writes no triplets.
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
| Sandu, trumpet | 0.41 | 1.00 | 51% | 55% |
| So What, trumpet | 0.53 | 0.98 | 37% | 37% |
| So What, tenor sax | 0.80 | 1.00 | 68% | 76% |
| So What, alto sax | 0.48 | 1.00 | 36% | 90% |
| Blue Rondo à la Turk, alto sax | 0.58 | 0.99 | 35% | 82% |
| My Ideal, tenor sax | 0.48 | 0.92 | 63% | 85% |
| Summertime, trumpet (in the studio's own run) | | | 30% | 84% |

| Kind | Right |
|---|---|
| Phrase ends, notes typed in by people, 456 solos | 90% found, 86% of those marked are right |
| Phrase ends, the app's own right notes, 8 solos | 131 of 148 found, 46 extra |

The trumpet solos on "So What" and "Sandu" score low because their transcriber wrote the lean behind the beat out as sixteenths ("one e"),
where the app writes the plain eighth; their beats are right.

The two ways of writing, measured on the app's own notes. The sheet decides which one a song is judged by: a published
part is meant to be read, the database says where each note was played, down to twelfths of a beat (96% of its 200,000 notes
lie within half a step of that grid).

| Song | Its sheet is | Easy to read | As it was played |
|---|---|---|---|
| Summertime, trumpet | easy to read | **84%** | 66% |
| Just Friends, trumpet | as played | 90% | **87%** |
| Long Ago and Far Away, trumpet | as played | 90% | **88%** |
| Sandu, trumpet | as played | 55% | **78%** |
| So What, trumpet | as played | 37% | **71%** |
| So What, tenor sax | as played | 76% | **82%** |
| So What, alto sax | as played | 90% | **91%** |
| Blue Rondo à la Turk, alto sax | as played | 82% | **81%** |
| My Ideal, tenor sax | as played | 85% | **88%** |
| 211 solos never learnt from, with people's beats and note times 20 ms out, mean | as played | 82% | **88%** |

Nine in ten on every song is still not reached, and against these sheets a better ear would not get there. The database
works out each place from beats that people tapped. Measured against the sound, the app is nearer than they are:

| Typical distance from the sound (median over a song, its constant part taken out) | The app | The database |
|---|---|---|
| Beat to the nearest hit of the band | 4 to 8 ms | 14 to 20 ms, and the whole song up to 25 ms early or late |
| Note start to the rise of the note's own overtones | 5 to 14 ms | 9 to 17 ms |

(The app places its beats by such hits, so the first line flatters it somewhat.) Scatter of that size put on the beats and notes
of the 211 unseen solos takes them from 88% to 77 to 80%, and from 90 to 25 to 41 solos at nine in ten. With the
database's own beats the eight score 89% on the app's notes, 95% on its notes too. Tried without gain: learning with such scatter,
guessing the song's constant shift from the line, taking it out by the surest fit. Beat This! (MIT) was not tried: its weights
could not be fetched, and it learnt from tapped beats as well.

## Other kinds of music

Measured on 1 January 2027, notes found by Basic Pitch in the part on its own, places counted among those notes, a shift
for the whole song and double or half tempo allowed.

| Music | Songs | 90% or more, before | 90% or more, now |
|---|---|---|---|
| Pop and rock with the whole band, beats taken from the mix (Slakh2100) | 25 parts of 14 songs, given their true notes | 23 | 23 |
| Guitar alone: rock, funk, bossa nova, jazz, ballads (GuitarSet), in view while tuning | 60 | 23 | 27 |
| The same, never opened until the code was final | 52 | 18 | 25 |

- The Slakh songs are played by a computer exactly on the beat, so they test the beat finding and little else.
  Parts whose notes are not on any grid in the file were left out. The two that miss are one song, heard at one and
  a half times its tempo.
- GuitarSet has no sheet: its players followed a click of known tempo, and the nearest sixteenth or triplet to what
  they played is taken as right. Of the 25, 8 are written half a beat off all the way through: with nobody else playing,
  the sound does not tell the beat from the off-beat (the best
  rule found, tried on players it had not seen, was right for 78 of 112). "Move the beat by half" in the studio puts
  such a song right in one press. Of the 52, 10 rose by ten points or more and 6 fell.
- With the click given, 51 of the 52 reach nine in ten on their true notes: what is missing is the beat alone. The tempo typed in is not
  enough (34 of the other 60). Tapping it is, see below.
- BeatNet (CC BY 4.0), a small network for finding beats, was tried in place of ours and mixed with it: worse
  alone (0.58 against 0.68 on the 52, 0.91 against 0.98 on the jazz), no clear gain mixed. Not used.
- Classical music was not measured: the public recordings at hand come without beats.

## Tapping the beat

"Tap the beat" in the studio (`tapBeat.ts`): the taps are smoothed, shifted to the note starts, and carried on to both ends of
the song by them. Where the heard beats stand out from the off-beats and agree with the taps, as with a band, the heard
ones are kept: a few taps carried on lose a band that breathes.

The taps here are made up: 20 ms early or late for a whole song and 25 ms scattered (standard deviations). Real fingers were not
measured. Settings were chosen on the other 60 pieces.

| Guitar alone, 52 pieces, the app's own notes | 90% or more | Mean |
|---|---|---|
| No taps | 25 | 69% |
| 16 taps | 37 | 90% |
| 32 taps | 44 | 95% |
| The whole song | 46 | 95% |

The eight jazz solos (83% as played) and the pop and rock parts do not change with taps.

Quick repeats of one pitch are still sometimes joined: 31 of 146 in these songs.

`scripts/verify-rhythm.mjs` checks each step on made-up input.
