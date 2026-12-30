# The splitter

Takes one named instrument, or the voice, out of a song. The studio's "Take out one instrument" uses it
through `/api/split` (`src/lib/split/`).

It uses [MVSep Mega 53](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.21),
an open model that knows 53 instruments, and keeps only the part of it that the wanted instrument needs.

- `separate.py`: the splitting itself. Works on a graphics card or, slowly, without one.
- `notes.py`: writes the notes of a wind or brass part with dettato's transcriber, on the same card.
- `try_local.py`: runs the splitting on this machine.
- `app.py`: the same on [Modal](https://modal.com), behind two web addresses, `start` and `status`.

## What keeps the bill down

One machine at a time, off 20 seconds after its last song, five minutes at most per song, ten minutes of
sound at most, no retries. `scripts/verify-splitter.mjs` fails if these go missing. The app allows 10 splits
a month on Free, 100 on Pro and 1,000 for everybody together (`supabase/migrations/0008_splits.sql`), and
the Modal workspace has a usage limit of its own.

A 4-minute song took 40 seconds to split on a T4, 96 seconds with the start, for 1 to 2 cents.

## Setting it up

1. `modal deploy server/splitter/app.py` prints the two web addresses. It accepts links to Riffscribe's own
   storage only (`STORAGE` in `app.py`).
2. `modal workspace proxy-tokens create` makes the token the addresses ask for. It is refused until
   `modal workspace proxy-tokens allow <token id> main` lets it in.
3. Run `supabase/migrations/0008_splits.sql`.
4. Set the five variables under "Taking one instrument out" in `.env.example` on the server, never in the
   browser, and deploy the app. Without them the studio does not offer the split.

## Where the song goes

From the browser to a private Supabase bucket in the EU, to this machine in the EU, and back the same way as
FLAC. The app deletes both files once the player has the part, and an hourly sweep deletes what a closed page
left behind. Modal itself is given links, not sound.

dettato's code and the transcriber's weights are Apache-2.0; its instrument-naming and drum parts are not used.

The splitting model's author gives the weights under MIT and, according to
[another project](https://github.com/amorican/mega53-coreml#license-and-training-data), says they don't
own all the music it learned from, so commercial use is at our own risk.
