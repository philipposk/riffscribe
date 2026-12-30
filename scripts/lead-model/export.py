"""Makes public/models/lead/dettato-lead-1.onnx: dettato's transcriber plus our lead odds, for the browser.

    pip install torch onnx "dettato @ git+https://github.com/kobimusic/dettato@097b0bd3061ff367e36d4f9a1b9970aa0a62ae1a"
    DETTATO_WEIGHTS=<folder with dettato/model.safetensors> python export.py odds.npz out.onnx

In: 8 s of mono sound at 16 kHz. Out: eight maps of 400 frames x 88 keys (start, sounding, end, the same for a
key's second voice, then the two parts of the odds from fit.py). The big weights are kept in 8 bits and the rest
in 16; the arithmetic stays in 32. A changed file needs a new name, because browsers keep it for good.
"""
import sys

import numpy as np
import onnx
import torch
import torch.nn.functional as F
from onnx import helper, numpy_helper

import dettato.transcriber.model as net
from dettato.transcriber import Transcriber

HEADS = ("onset", "frame", "offset", "onset2", "frame2", "offset2")
odds = np.load(sys.argv[1])
model = Transcriber.from_pretrained("cpu").model


def power(self, audio, n, window):
    # the same numbers without complex tensors, which the exporter does not take
    s = torch.stft(F.pad(audio, (n // 2, n // 2)), n, hop_length=160, win_length=n, window=window, center=False, return_complex=False)
    return s[..., 0] ** 2 + s[..., 1] ** 2


def mix(self, x):
    # the matrix is worked out once, not on every run
    w = torch.einsum("ck,kij->cij", self.taps, self.S).detach()
    return torch.matmul(w[None], x.transpose(2, 3)).transpose(2, 3)


front = net.HCQT.forward


def by_threes(self, audio):
    # a graphics chip takes at most eight inputs to one step
    stack = torch.stack
    torch.stack = lambda ch, d: torch.cat([stack(ch[i:i + 3], d) for i in range(0, len(ch), 3)], d)
    try:
        return front(self, audio)
    finally:
        torch.stack = stack


net.HCQT._pow, net.PitchMix.forward, net.HCQT.forward = power, mix, by_threes


class WithOdds(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.net = model
        self.layer = torch.nn.Conv2d(368, 2, 1)
        self.layer.weight.data = torch.from_numpy(odds["v"].reshape(2, 368, 1, 1))
        self.layer.bias.data = torch.tensor([0.0, float(odds["b"])])

    def forward(self, audio):
        taps = {}
        out = self.net(audio, taps)
        return torch.cat([torch.sigmoid(torch.stack([out[k] for k in HEADS], 1)), self.layer(taps["hidden"])], 1)


torch.onnx.export(WithOdds().eval(), (torch.zeros(1, 128000),), sys.argv[2], opset_version=17,
                  input_names=["audio"], output_names=["maps"], dynamo=False)

m = onnx.load(sys.argv[2])
g = m.graph
used = {}
for n in g.node:
    for i in n.input:
        used.setdefault(i, set()).add(n.op_type)
restore = []
for t in list(g.initializer):
    if t.data_type != onnx.TensorProto.FLOAT:
        continue
    a, name = numpy_helper.to_array(t), t.name
    if a.size <= 256 or np.abs(a).max() > 6e4:
        continue
    g.initializer.remove(t)
    if used.get(name) == {"Conv"} and a.ndim == 4 and a.shape[1] > 1 and a.size > 50000:
        s = np.abs(a).reshape(a.shape[0], -1).max(1) / 127
        s[s == 0] = 1
        q = np.clip(np.round(a / s.reshape(-1, 1, 1, 1)), -127, 127).astype(np.int8)
        g.initializer.extend([numpy_helper.from_array(q, name + "_q"), numpy_helper.from_array(s.astype(np.float32), name + "_s")])
        restore.append(helper.make_node("DequantizeLinear", [name + "_q", name + "_s"], [name], axis=0))
    else:
        g.initializer.append(numpy_helper.from_array(a.astype(np.float16), name + "_h"))
        restore.append(helper.make_node("Cast", [name + "_h"], [name], to=1))
nodes = list(g.node)
del g.node[:]
g.node.extend(restore + nodes)
onnx.save(m, sys.argv[2])
