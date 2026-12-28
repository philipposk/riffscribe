"""Take one named instrument out of a song with the MVSep Mega 53 model (BS-RoFormer).

The model has one shared body and 53 small heads, one per instrument. Only the heads asked for are
kept and run, which cuts memory from about 14 GB to a few. The network's own code comes from
ZFTurbo/Music-Source-Separation-Training (MIT); this file loads it and walks it along the song.
"""
import sys

import numpy as np
import torch
import yaml

RATE = 44100
CHUNK = 20 * RATE  # the length the model's own settings use
STEP = CHUNK // 2
FADE = CHUNK // 10


class _Loader(yaml.SafeLoader):
    """Safe loader that also reads the tuples in the model's settings file."""


_Loader.add_constructor("tag:yaml.org,2002:python/tuple", lambda l, n: tuple(l.construct_sequence(n, deep=True)))


class Splitter:
    def __init__(self, code_dir: str, config: str, weights: str, device: str):
        if code_dir not in sys.path:
            sys.path.insert(0, code_dir)
        from models.bs_roformer.bs_roformer import BSRoformer

        with open(config, encoding="utf-8") as f:
            cfg = yaml.load(f, Loader=_Loader)
        self.instruments = list(cfg["training"]["instruments"])
        self.device = torch.device(device)
        model = BSRoformer(**cfg["model"])
        state = torch.load(weights, map_location="cpu", weights_only=True)
        state = state.get("state_dict", state)
        model.load_state_dict(state, strict=True)
        model.eval().requires_grad_(False)
        # The heads stay in ordinary memory; split() moves the ones it needs.
        heads, model.mask_estimators = model.mask_estimators, torch.nn.ModuleList()
        self.model, self.heads = model.to(self.device), heads

    @torch.no_grad()
    def split(self, audio: np.ndarray, wanted: list[str]) -> dict[str, np.ndarray]:
        """`audio` is (samples, 1 or 2) at 44.1 kHz. Returns one (samples, 2) array per wanted instrument."""
        ids = [self.instruments.index(w) for w in wanted]
        if audio.ndim == 1:
            audio = audio[:, None]
        if audio.shape[1] == 1:
            audio = np.repeat(audio, 2, axis=1)
        mix = torch.from_numpy(np.ascontiguousarray(audio[:, :2].T, dtype=np.float32))
        length = mix.shape[-1]
        try:
            self.model.mask_estimators = torch.nn.ModuleList([self.heads[i].to(self.device) for i in ids])
            # Quiet half-windows at both ends, so that every moment of the song sits inside two windows.
            padded = torch.nn.functional.pad(mix, (STEP, STEP + CHUNK))
            window = torch.ones(CHUNK)
            ramp = torch.linspace(0, 1, FADE)
            window[:FADE], window[-FADE:] = ramp, ramp.flip(0)
            out = torch.zeros(len(ids), 2, padded.shape[-1])
            weight = torch.zeros(padded.shape[-1])
            for start in range(0, STEP + length, STEP):
                part = padded[None, :, start : start + CHUNK].to(self.device)
                with torch.autocast("cuda", dtype=torch.float16, enabled=self.device.type == "cuda"):
                    got = self.model(part)[0]
                out[..., start : start + CHUNK] += got.float().cpu() * window
                weight[start : start + CHUNK] += window
            out = (out / weight.clamp(min=1e-6))[..., STEP : STEP + length]
        finally:
            for i in ids:
                self.heads[i].cpu()
            self.model.mask_estimators = torch.nn.ModuleList()
        return {w: out[k].T.numpy() for k, w in enumerate(wanted)}
