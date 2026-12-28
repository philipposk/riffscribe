"""Run the splitter on this machine: try_local.py <code dir> <config> <weights> <instrument> <in.wav> <out.wav> [...]"""
import sys
import time

import soundfile as sf
import torch

from separate import RATE, Splitter

code, config, weights, *jobs = sys.argv[1:]
if not jobs or len(jobs) % 3:
    sys.exit("each job needs an instrument, an input file and an output file")
splitter = Splitter(code, config, weights, "cuda" if torch.cuda.is_available() else "cpu")
for name, src, dst in zip(jobs[0::3], jobs[1::3], jobs[2::3]):
    audio, rate = sf.read(src, dtype="float32", always_2d=True)
    assert rate == RATE, "needs 44.1 kHz"
    began = time.time()
    sf.write(dst, splitter.split(audio, [name])[name], RATE)
    print(f"{name}: {len(audio) / RATE:.0f} s of sound in {time.time() - began:.0f} s", flush=True)
