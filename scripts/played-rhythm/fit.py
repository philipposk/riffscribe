"""Learns where people who write solos down put each note, and writes src/lib/transcribe/playedModel.ts.

    python3 scripts/played-rhythm/fit.py wjazzd.db

wjazzd.db is the Weimar Jazz Database (https://jazzomat.hfm-weimar.de, ODbL 1.0); it stays out of the repo. Needs numpy
and scikit-learn. Solos with an even number are learnt from, the odd ones only measured. The eight solos in
docs/rhythm.md and The Sidewinder (276, kept for comparing with other sites) are in neither half.
"""
import json
import os
import sqlite3
import sys

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

ASIDE = {71, 73, 94, 323, 233, 48, 349, 23, 276}
AROUND, SLICES = 5, 16  # as in playedRhythm.ts
SCATTER = 0.02  # seconds: about how far the app's note starts are from the real ones


def solos(path):
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    noise = np.random.default_rng(0)
    for (number,) in db.execute("select distinct melid from melody order by melid").fetchall():
        beats = db.execute("select onset, bar, beat, signature from beats where melid=? order by onset", (number,)).fetchall()
        if len(beats) < 16 or {s for *_, s in beats if s} != {"4/4"}:
            continue
        index = {(bar, beat): i for i, (_, bar, beat, _) in enumerate(beats)}
        times = np.array([b[0] for b in beats])
        rows = [(t, index[bar, beat] + (tatum - 1) / parts, parts) for t, bar, beat, tatum, parts in
                db.execute("select onset, bar, beat, tatum, division from melody where melid=? order by onset", (number,))
                if (bar, beat) in index and times[0] <= t < times[-1]]
        if len(rows) < 30:
            continue
        t = np.sort(np.array([r[0] for r in rows]) + noise.normal(0, SCATTER, len(rows)))
        i = np.clip(np.searchsorted(times, t, "right") - 1, 0, len(times) - 2)
        x = i + (t - times[i]) / (times[i + 1] - times[i])
        yield dict(number=number, bpm=60 / np.median(np.diff(times)), x=x, written=np.array([r[1] for r in rows]),
                   parts=np.array([r[2] for r in rows]))


def seen(s):
    x = s["x"]
    n = len(x)
    wide = np.pad(x, AROUND, constant_values=np.nan)
    cols = [x % 1, np.full(n, s["bpm"])]
    for k in range(1, AROUND + 1):
        cols += [x - wide[AROUND - k:AROUND - k + n], wide[AROUND + k:AROUND + k + n] - x]
    cols += [np.full(n, v) for v in np.histogram(x % 1, SLICES, (0, 1))[0] / n]
    cols.append(np.full(n, n / (x[-1] - x[0])))
    return np.stack(cols, 1)


def place(s):
    return np.clip(np.round(s["written"] * 4) - 4 * np.floor(s["x"]), 0, 4).astype(int)


def right(s, model):
    at = np.floor(s["x"]) + model.predict(seen(s)) / 4
    near = np.where(np.isin(s["parts"], (1, 2, 4)), 0.01, 0.17)  # a triplet has no sixteenth of its own
    return np.mean(np.abs(at - s["written"]) <= near)


def flat(nodes, i=0):
    q = nodes[i]
    if q["is_leaf"]:
        return [-1, round(float(q["value"]), 3)]
    head = [2 * int(q["feature_idx"]) + int(q["missing_go_to_left"]), round(float(q["num_threshold"]), 4)]
    return head + flat(nodes, int(q["left"])) + flat(nodes, int(q["right"]))


everyone = [s for s in solos(sys.argv[1]) if s["number"] not in ASIDE]
learnt = [s for s in everyone if s["number"] % 2 == 0]
kept = [s for s in everyone if s["number"] % 2]
model = HistGradientBoostingClassifier(max_iter=25, learning_rate=0.25, max_leaf_nodes=8, early_stopping=False)
model.fit(np.concatenate([seen(s) for s in learnt]), np.concatenate([place(s) for s in learnt]))
scores = [right(s, model) for s in kept]
print(f"learnt from {len(learnt)} solos; on {len(kept)} others {np.mean(scores):.3f} of the notes in the right place")

base = [round(float(b), 3) for b in model._baseline_prediction.ravel()]
rounds = ["  [" + ", ".join(json.dumps(flat(t.nodes), separators=(",", ":")) for t in r) + "]," for r in model._predictors]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../src/lib/transcribe/playedModel.ts")
with open(out, "w") as f:
    f.write(f"""/**
 * What placePlayed (playedRhythm.ts) learnt: {len(rounds)} rounds of 5 small decision trees, one for each place a note can take.
 * A tree is a flat list read from the front: [2 x feature + (1 if an unknown value goes left), limit, left, right],
 * or [-1, score] for a leaf. Written by scripts/played-rhythm/fit.py; not for editing by hand.
 *
 * Learnt from {len(learnt)} solos of the Weimar Jazz Database (https://jazzomat.hfm-weimar.de, ODbL 1.0). It holds no notes.
 */
export const BASE = {json.dumps(base)};
export const TREES: number[][][] = [
""" + "\n".join(rounds) + "\n];\n")
