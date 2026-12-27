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
| Separate any instrument | No. The AI split gives vocals, drums, bass and everything else. A trumpet, sax or guitar stays in "everything else" |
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

Five computer-made bands, 30 seconds each, show when splitting would help. Cells are right notes / notes
in the answer. The clips and their grader are in `scripts/split-trial/` on the branch
[`cld/project-thread-34rtzt`](https://github.com/philipposk/riffscribe/tree/cld/project-thread-34rtzt/scripts/split-trial),
not merged yet.

| Instrument wanted | From the whole band | Recorded alone |
|---|---|---|
| Trumpet in front of the band | 45/51 | 43/51 |
| Sax in front of the band | 31/56 | 34/56 |
| Cello under a violin | 8/54 | 42/54 |
| Sax under a trumpet | 7/48 | 39/48 |
| Clarinet under a flute | 32/56 | 44/56 |

**Splitting has most to give when the instrument you want is not the lead.**

## Which splitter

Nothing has been chosen, no account has been opened and nothing has been paid for. Prices are the
providers' listed ones, except where marked as an estimate.

| Option | Separates | Price | Catch |
|---|---|---|---|
| [MVSep Mega](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.21) on a rented server ([Modal](https://modal.com/pricing)) | 53 instruments, including voice, trumpet, sax, cello and flute | $0.04 to $0.07 for a 4-minute song (our estimate); the first $30 a month is free | We build and run it |
| [Demucs on Replicate](https://replicate.com/ryan5453/demucs) | Voice, drums, bass, guitar, piano | About $0.0025 a run; other readings of the listing gave $0.006 and $0.008 a song | No wind or strings; says its piano is not very good |
| [Demucs on fal.ai](https://fal.ai/models/fal-ai/demucs/llms.txt) | The same kinds of parts | About $0.17 for a 4-minute song | Far dearer for the same splitter |
| [SAM Audio on fal.ai](https://fal.ai/models/fal-ai/sam-audio/separate) | Anything described in words | $0.40 per instrument | Some users report poor results on music |
| [SAM Audio on Replicate](https://replicate.com/geopti/sam-audio-large) | The same | Listed at $0.009 a run, probably more for a full song | Run by a private user |
| [Music.ai](https://music.ai/pricing/) | Voice, wind as one group, strings, keys, guitars | $0.07 a minute | Cannot tell trumpet from sax |
| [MVSEP's own site](https://mvsep.com/en/plans) | Separate models for trumpet, sax and more | About $0.20 for a 4-minute song | Its privacy policy says it does not suit organisations under EU privacy law |

MVSep Mega looks best for the goal and cheapest to run, **but it has not been tried**. Still unchecked:

- how good its separated parts are, on the five bands above or on a real song;
- its real speed and cost on a server;
- its licence. Several sites say MIT; the author's own statement has not been seen.

Demucs on Replicate was the earlier recommendation, for getting the 4-part split onto iPhones. It was
withdrawn when the goal became any instrument.

Any server split means songs leave the device. Before one goes live, the "nothing is uploaded" wording
and the privacy page must change. The plan is to offer it to signed-in people only, with a monthly cap.

## Known faults

- Quick repeats of one pitch are joined into one note. This is most of what the lead line still misses.
- A solo guitar playing its own chords came out slightly worse after #26 (F1 0.80 to 0.76).
- When the lead rests for more than about five seconds, the loudest of the band is written instead.
- The first bar line can land one beat off ("Bar start offset" moves it), and a full band at 160 BPM can
  be read as 80.
- Printing has not been checked in Safari or on a phone.

## Next

1. Try MVSep Mega on the five bands, then on a real song. Build on it only if the notes get better.
2. Settle its licence, then choose a provider with the owner, who pays for it.
3. Join it up in the studio: pick the part, separate it, write its notes, choose the instrument.
4. Lyrics, if wanted: speech-to-text on the player's own device, as an opt-in download of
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
