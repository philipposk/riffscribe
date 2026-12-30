"""Fits the layer that gives the odds that a note is the lead's, on top of dettato's inner state.

    python fit.py <folder> <odds.npz> [name to leave out ...]

<folder> holds one .npz per recording: `h` (notes x 736: dettato's 368 numbers for the note's key, averaged over
the frames where it starts and over the whole note), `y` (1 when the note is in the answer) and `real` (1 for a
real recording, which counts three times as much as a made-up one). Such files are not in this repo.
"""
import glob
import os
import sys

import numpy as np
from sklearn.decomposition import PCA
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

folder, out, *left_out = sys.argv[1:]
X, y, w = [], [], []
for f in sorted(glob.glob(os.path.join(folder, "*.npz"))):
    if os.path.basename(f)[:-4] in left_out:
        continue
    d = np.load(f)
    X.append(d["h"].astype(np.float32))
    y.append(d["y"])
    w += [(3 if d["real"] else 1) / len(d["y"])] * len(d["y"])
X, y, w = np.vstack(X), np.concatenate(y), np.array(w)
scale = StandardScaler().fit(X)
pca = PCA(150, random_state=0).fit(scale.transform(X))
Z = pca.transform(scale.transform(X)) / 8
m = LogisticRegression(C=0.2, max_iter=2000).fit(Z, y, sample_weight=w * len(w) / w.sum())
# all three steps in one: odds = h . v + b
back = pca.components_.T @ m.coef_[0] / 8
v = back / scale.scale_
b = m.intercept_[0] - pca.mean_ @ back - scale.mean_ @ v
np.savez(out, v=v.astype(np.float32), b=np.float32(b))
