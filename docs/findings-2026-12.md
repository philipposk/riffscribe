# What we learned in December 2026

The goal, set on 27 December: **take any song, separate any instrument or the voice, and write that
part's notes for another instrument.** It should be the best option for the least money. This page
records what was built towards that, what was measured, what was decided and what is still open, so
that work can restart from the repo. Facts and prices are as of 27 December 2026.

Songs, published scores and note lists taken from them are other people's work and are not in this
repo.

## Where the goal stands

| Step | Today |
|---|---|
| Load any song | Unlocked audio files and phone screen recordings, yes. YouTube links only with the helper on a computer |
| Separate any instrument | Not in the app yet. Its AI split gives vocals, drums, bass and everything else. A 53-instrument splitter has been tested and works, see below |
| Write that part's notes | Yes. An instrument that leads the band can be followed without splitting; one underneath another cannot |
| Write them for another instrument | Yes |
| Lyrics | No |

## Done and live

| Pull request | What it changed |
|---|---|
| #24 | Says when a file is copy-protected, explains what links need, asks which part you want right after a split |
| #25 | Opens mp4 and mov screen recordings as songs |
| #26 | Follows the lead instrument through a band, reads the tempo to a fraction of a BPM, prints the whole score |
| #27 | A lighter AI split for iPhone and iPad, and clearer errors for files that will not open |
| #28 | iPhone fixes: silent switch, phone calls, page zoom, a crash loop, downloads |
| #29 | Stops suggesting a shorter song when the AI split does not fit on the device at all |
| #30 | Says up front when a mono recording cannot be split on the device |

Each pull request lists what it was tested with. Of the iPhone work, only two things were seen on a real
iPhone: a screen recording loads, and the AI split still closes the page. The rest was tested in desktop
Chromium with iPhone emulation.

## Loading songs

- **Copy-protected files cannot be opened by any app.** The m4a files that failed were encrypted (DRM,
  `cbcs`). They need an unlocked copy, such as a bought download or a CD rip.
- **A YouTube link needs `local/fetch-server.mjs` on a computer.** Production has no hosted fetcher.
  We chose not to build one or to use a converter site: YouTube blocks servers and its terms restrict
  downloading, which is a risk for an app that will charge. The Tor route noted in `HANDOFF.md` works
  technically but has the same problem.
- **The Catchy app is no model for links.** It hands the link to Gemini, which returns words, never the
  sound. Riffscribe needs the sound.
- **On a phone, the way in is a screen recording** of the song playing. The iPhone recording we tested
  was mono, and instant vocal removal needs stereo, so only notes from the full mix work on it there.

## The AI split on an iPhone

The page closes while the model is being prepared, before any audio is read, so trimming the song does
not help. The model is about 170 MB, and [one published test](https://huggingface.co/StemSplitio/htdemucs-onnx)
of the same kind of model used about 1.1 GB of memory. That memory is the cause is inferred, not
confirmed. Splitting on a server is the realistic route for phones. Computers keep splitting on the
device, for free.

## How well it writes a part

The reference is Chet Baker's trumpet on "Summertime", graded against
[a published transcription](https://www.mindformusic.com/solos/summertime3) that matches the recording's
key and speed. The recording is the first 70 seconds, mono, with the whole quartet, unsplit: 139
trumpet notes. All rows are the real studio in Chromium, written for guitar.

| How | Right | Wrong extras |
|---|---|---|
| Chords allowed (the default) | 120 | 308 |
| Single melody line, before #26 | 93 | 145 |
| Written for trumpet, then switched to guitar, before #26 | 106 | 86 |
| **Single melody line, since #26** | **106** | **14** |

Run again on 27 December with the scripts below, the last row gave 107 right and 13 extra, and the first
row was the same.

A computer-made trumpet playing the full 305-note solo, before the lead picker existed:

| What the app heard | Right | Wrong extras |
|---|---|---|
| Trumpet alone | 299 | 0 |
| Trumpet and piano | 227 | 170 |
| Whole band | 296 | 1,826 |

With the trumpet alone, 35 notes were written on the right beat before the tempo fix and 298 after.
Ten more computer-made clips are in [lead-line.md](lead-line.md).

On 30 December eight real jazz solos with known notes (2,359 in all) were added. From the whole band the app
found 1,063 of them with 74 extras; after the changes in [lead-line.md](lead-line.md) it finds 1,650 with 157
extras. Five of the eight were used for the fitting. Later that day computers got a second, slower listen with
dettato's model in the browser: 1,986 with 124 extras, each solo scored without having been used for the fitting.

## What splitting adds

The splitter is MVSep Mega (see below). Cells are right notes / notes in the answer, + wrong extras.

Five computer-made bands, 30 seconds each. The clips and their grader are in
[`scripts/split-trial/`](../scripts/split-trial/README.md).

| Instrument wanted | From the whole band | After splitting | Recorded alone |
|---|---|---|---|
| Trumpet in front of the band | 45/51 +0 | 44/51 +0 | 43/51 +1 |
| Sax in front of the band | 32/56 +1 | 34/56 +1 | 33/56 +0 |
| Cello under a violin | 7/54 +42 | 29/54 +3 | 46/54 +2 |
| Sax under a trumpet | 10/48 +40 | 35/48 +0 | 38/48 +1 |
| Clarinet under a flute | 32/56 +16 | 28/56 +0 | 43/56 +3 |

The 70 seconds of "Summertime" from above, written for guitar in the real studio:

| What the studio was given | Right | Wrong extras |
|---|---|---|
| The recording, not split | 107 | 11 |
| The splitter's "trumpet" part | 78 | 29 |
| The splitter's "wind" part | 112 | 16 |
| The splitter's "brass" part | 111 | 13 |

- **Splitting has most to give when the instrument you want is not the lead.** Then most of the wrong
  notes go away. When it leads the band, not splitting is about as good.
- **On a real record the splitter can put a name on the wrong part.** It dropped 41 of the 139 trumpet
  notes from "trumpet", mostly soft ones. 40 of those were at nearly full strength in "wind". So the
  studio should offer the family (wind, brass, strings) as well as the instrument. The family is no help
  when two instruments of one family play together. This is one song; more real ones are needed.

The first song split on the live site (29 December) was another 60 seconds of it: "wind", written for
guitar. Because a guitar can play chords, the part was written with chords allowed, and ten overtones
of the trumpet came out as notes. A voice or a horn is now written as one line whenever that is how it
played, whatever it is written for, and its overtones are dropped first (`withoutOvertones` in
`src/lib/transcribe/lead.ts`). Of about 125 trumpet notes (the end of the answer is timed by tempo only):

| Written | Right | Extra |
|---|---|---|
| With chords allowed, as it was | 112 | 33 |
| As one line | 104 | 10 |
| As one line, overtones dropped first | 106 | 8 |

Most of the right notes lost are quick repeats of one pitch, which the clean-up joins.

## Which splitter

MVSep Mega on Modal is the choice, and the studio uses it for "Take out one instrument". Prices are the
providers' listed ones, except where marked as an estimate.

| Option | Separates | Price | Catch |
|---|---|---|---|
| [MVSep Mega](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.21) on a rented server ([Modal](https://modal.com/pricing)) | 53 instruments, including voice, trumpet, sax, cello and flute | $0.01 to $0.02 for a 4-minute song (measured); the first $30 a month is free | We build and run it |
| [Demucs on Replicate](https://replicate.com/ryan5453/demucs) | Voice, drums, bass, guitar, piano | About $0.0025 a run; other readings of the listing gave $0.006 and $0.008 a song | No wind or strings; says its piano is not very good |
| [Demucs on fal.ai](https://fal.ai/models/fal-ai/demucs/llms.txt) | The same kinds of parts | About $0.17 for a 4-minute song | Far dearer for the same splitter |
| [SAM Audio on fal.ai](https://fal.ai/models/fal-ai/sam-audio/separate) | Anything described in words | $0.40 per instrument | Some users report poor results on music |
| [SAM Audio on Replicate](https://replicate.com/geopti/sam-audio-large) | The same | Listed at $0.009 a run, probably more for a full song | Run by a private user |
| [Music.ai](https://music.ai/pricing/) | Voice, wind as one group, strings, keys, guitars | $0.07 a minute | Cannot tell trumpet from sax |
| [MVSEP's own site](https://mvsep.com/en/plans) | Separate models for trumpet, sax and more | About $0.20 for a 4-minute song | Its privacy policy says it does not suit organisations under EU privacy law |

MVSep Mega looks best for the goal and cheapest to run. The code for it is in
[`server/splitter/`](../server/splitter/README.md), tested without a graphics card only: 30 seconds of
sound took about 4 minutes on 4 processor cores. Another project measured 22 seconds for a 4-minute song
[on an RTX 3070](https://github.com/Kyanitea/stem-change). On a Modal T4 a 4-minute song took 40 seconds, 96 with the start.

Its licence is reported as MIT. According to
[another project](https://github.com/amorican/mega53-coreml#license-and-training-data) the author adds
that they don't own all the music it learned from, and that commercial use is at your own risk.

A search on GitHub found no project that does the whole job and suits a paid app.
[SteMidi Studio](https://github.com/DigitLib/SteMidi-Studio) is the closest, but it writes notes with
[MuScriptor](https://github.com/muscriptor/muscriptor), whose weights are for non-commercial use.

### Training it further

Possible, with the author's own [training code](https://github.com/ZFTurbo/Music-Source-Separation-Training/blob/main/docs/LoRA.md),
but not worth it yet: on the one real song the missing notes were already in another part.

- **Gain and cost.** One [published run](https://huggingface.co/aaatmy/roformer-instrumental-ft) on a
  similar model gained 0.4 dB from about 20 hours of L40S time. At Modal's prices that is about $40 a run.
- **Recordings a paid app may use** (CC BY 4.0): [ChoraleBricks](https://transactions.ismir.net/articles/252/files/6874b63267084.pdf),
  2 hours of real wind and brass played one at a time; [Slakh2100](http://www.slakh.com/) and
  [SPDMX](https://arxiv.org/pdf/2611.09140v1), both computer-made.
- **Not allowed for a paid app:** MUSDB18, MoisesDB and MedleyDB.

Demucs on Replicate was the earlier recommendation, for getting the 4-part split onto iPhones. It was
withdrawn when the goal became any instrument.

Any server split means songs leave the device. So it is for signed-in people only, with a monthly cap, the
site says when a song is sent, and both files are deleted afterwards.

## Known faults

- On a slow tune the lead line now writes more extra notes than before, mostly the piano between phrases.
- Quick repeats on sung lines, bass parts and stems from the four-part split's vocals and bass are still joined.
- A solo guitar playing its own chords came out slightly worse after #26 (F1 0.80 to 0.76).
- When the lead rests for more than about five seconds, the loudest of the band is written instead.
- The first bar line can land one beat off ("Bar start offset" moves it), and a full band at 160 BPM can
  be read as 80.
- The careful listen for whole bands runs on computers with four cores or more, in browsers that isolate the page
  (Chrome, Edge, Firefox). Safari and phones still get the quick notes.
- Printing has not been checked in Safari or on a phone.

## Next

1. Try more real songs, above all ones where the wanted instrument is not the lead.
2. Lyrics, if wanted: speech-to-text on the player's own device, as an opt-in download of
   [about 120 to 590 MB](https://offlinetts.com/blog/browser-speech-recognition-whisper-comparison/).
   Test it on sung Greek first.

## Repeating the measurements

With the app built and served on port 3011, and Playwright installed:

```bash
node scripts/eval-lead/write-part.mjs song.mp4 out/guitar guitar   # the studio writes the part
node scripts/eval-lead/grade.mjs answer.json out/guitar.mid        # right, extra, F1
```

`grade.mjs` explains the answer file, and how to line a published score up with a recording. A second
alignment of the same score moved the result by two notes, so treat smaller differences as noise.

In a cloud container, YouTube, `huggingface.co` and the live site were blocked in December, so the real
AI split could not be tested from there.
