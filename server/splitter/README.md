# The splitter

Takes one named instrument, or the voice, out of a song. It is **not connected to the app and not
running anywhere yet**.

It uses [MVSep Mega 53](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.21),
an open model that knows 53 instruments, and keeps only the part of it that the wanted instrument needs.

- `separate.py`: the splitting itself. Works on a graphics card or, slowly, without one.
- `try_local.py`: runs it on this machine.
- `app.py`: the same on [Modal](https://modal.com), behind two web addresses, `start` and `status`.

## What keeps the bill down

One machine at a time, off 20 seconds after its last song, five minutes at most per song, ten minutes of
sound at most, no retries. `scripts/verify-splitter.mjs` fails if these go missing. Before a card is
added in Modal, set the workspace budget under Settings, Usage & Billing to the free monthly amount.

## Before it goes live

- Every song sent here leaves the player's device, so the "nothing is uploaded" wording and the privacy
  page must change first.
- The web addresses need a Modal proxy token. It belongs in the server's settings, never in the browser.
- The app must delete the uploaded song and the separated part once the player has it.
- The model's author gives the weights under MIT and, according to
  [another project](https://github.com/amorican/mega53-coreml#license-and-training-data), says they don't
  own all the music it learned from, so commercial use is at our own risk.
