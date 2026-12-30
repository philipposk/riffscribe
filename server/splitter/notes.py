"""Write down the notes of a part with dettato's transcriber (Apache-2.0, 15.3M parameters).

It hears wind and brass better than the studio's own model; the measurements are in docs/lead-line.md.
Only its first stage is used: the parts that name instruments learned from non-commercial recordings.
"""
import contextlib
import os

import numpy as np

RATE = 16000
HOP = 0.5  # windows overlap by half; more overlap changed at most two notes in 480

# What it writes for: the studio's "Wind and brass" group (src/lib/split/parts.ts).
WIND = {
    "wind", "brass", "woodwind", "trumpet", "trombone", "french-horn", "tuba", "saxophone", "clarinet",
    "flute", "oboe", "bassoon", "harmonica",
}


class Notes:
    def __init__(self, folder: str, device: str):
        os.environ["DETTATO_WEIGHTS"] = folder
        from dettato.transcriber import Transcriber, core

        # Full precision: a T4 has no bfloat16 of its own, and the measurements were made this way.
        core._autocast = lambda device: contextlib.nullcontext()
        self.model = Transcriber.from_pretrained(device)

    def write(self, audio: np.ndarray, rate: int) -> list[list[float]]:
        """`audio` is (samples, channels). Returns [start, length, MIDI pitch, how sure] per note, in seconds."""
        import soxr

        mono = soxr.resample(audio.mean(1).astype(np.float32), rate, RATE, quality="HQ").astype(np.float32)
        maps, _ = self.model.run(mono, hop_frac=HOP, batch=2)
        found = self.model.notes(maps)
        return [
            [round(float(a), 3), round(float(b - a), 3), int(p), round(float(c), 3)]
            for a, b, p, c in zip(found["onset"], found["offset"], found["pitch"], found["conf"])
            if b > a
        ]
