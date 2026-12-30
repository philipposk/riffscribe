"""The splitter on Modal: takes one instrument out of a song on a rented graphics card, and writes its notes if it is a horn.

    modal deploy server/splitter/app.py
    modal run server/splitter/app.py --song song.wav --instrument trumpet --out trumpet.wav

Riffscribe's server calls `start`, then `status` until it says done. Both need a Modal proxy token
(Modal-Key and Modal-Secret headers). The song comes from a short-lived link and the result goes to
another one, so neither is kept here. See README.md for the limits on spending.
"""
import hashlib
import os
import pathlib

import modal

# The app's own storage (the bucket riffscribe-splits): no other address is read from or written to.
STORAGE = "https://fmrnqepyyjucnfbrqawl.supabase.co/storage/v1/object/"
CODE_COMMIT = "7782c264f1b8bd038835883ea6f3d0b20ae52c2c"
RELEASE = "https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/download/v1.0.21"
CONFIG = ("mvsep_mega_model_bs_roformer_53_stems.yaml", "7e198062a251587088adb91215a4f44ab59e67bd62fcc805cf54d6e7dfc51103")
WEIGHTS = ("mvsep_mega_model_bs_roformer_53_stems_v1.ckpt", "c62820893bbf86d4e734f966bd142d9157cfc8bb8e79e9d8f9ea553f3ff3519f")
NOTES_COMMIT = "097b0bd3061ff367e36d4f9a1b9970aa0a62ae1a"
NOTES_FROM = "https://huggingface.co/kobimusic/dettato/resolve/main"
NOTES_FILES = (
    ("config.json", "d56621d0485d9372c96a5a49279217bed7848b3a6c0290af44caf9f63facb0ff"),
    ("model.safetensors", "696d22c5341c6e3df1bdb5670cb7945b65aa36f06811dfa5dfe73dc06cd53be5"),
)
MAX_BYTES = 40_000_000
MAX_SECONDS = 10 * 60
GPU = os.environ.get("SPLITTER_GPU", "T4")

app = modal.App("riffscribe-splitter")
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git", "curl", "ffmpeg")
    .pip_install(
        "torch==2.9.1", "numpy", "pyyaml", "einops==0.8.1", "rotary-embedding-torch==0.3.5",
        "beartype", "packaging", "librosa", "fastapi[standard]", "requests",
        f"dettato @ git+https://github.com/kobimusic/dettato@{NOTES_COMMIT}",
    )
    .run_commands(
        "git clone -q https://github.com/ZFTurbo/Music-Source-Separation-Training /msst",
        f"git -C /msst checkout -q {CODE_COMMIT}",
        *(f"curl -fsSL -o /{name} {RELEASE}/{name} && echo '{sha}  /{name}' | sha256sum -c -" for name, sha in (CONFIG, WEIGHTS)),
        "mkdir -p /notes/dettato",
        *(f"curl -fsSL -o /notes/dettato/{name} {NOTES_FROM}/{name} && echo '{sha}  /notes/dettato/{name}' | sha256sum -c -" for name, sha in NOTES_FILES),
    )
    .add_local_python_source("separate", "notes")
)


def _decode(data: bytes):
    """Any sound file to stereo samples at 44.1 kHz, cut off just past the longest song allowed."""
    import subprocess

    import numpy as np

    pcm = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", "pipe:0", "-t", str(MAX_SECONDS + 1), "-ac", "2", "-ar", "44100", "-f", "f32le", "pipe:1"],
        input=data, capture_output=True, check=True,
    ).stdout
    audio = np.frombuffer(pcm, dtype=np.float32).reshape(-1, 2)
    if len(audio) > MAX_SECONDS * 44100:
        raise ValueError("too long")
    return audio


def _encode(audio, fmt: str) -> bytes:
    import subprocess
    import tempfile

    how = {"wav": [], "mp3": ["-b:a", "192k"], "flac": ["-sample_fmt", "s16"]}[fmt]
    # To a file, not a pipe: only then can ffmpeg go back and write the length at the start.
    with tempfile.TemporaryDirectory() as folder:
        out = pathlib.Path(folder, f"part.{fmt}")
        subprocess.run(
            ["ffmpeg", "-v", "error", "-f", "f32le", "-ar", "44100", "-ac", "2", "-i", "pipe:0", *how, str(out)],
            input=audio.astype("float32").tobytes(), capture_output=True, check=True,
        )
        return out.read_bytes()


# In the EU, like the storage, so the song itself never leaves it (15% dearer).
# One machine at a time, gone 20 seconds after its last song: the bill can't run away.
@app.cls(image=image, gpu=GPU, region="eu", memory=6144, timeout=300, scaledown_window=20, max_containers=1, retries=0)
class Worker:
    @modal.enter()
    def load(self):
        from notes import Notes
        from separate import Splitter

        self.splitter = Splitter("/msst", f"/{CONFIG[0]}", f"/{WEIGHTS[0]}", "cuda")
        self.notes = Notes("/notes", "cuda")

    @modal.method()
    def split_bytes(self, data: bytes, instrument: str, fmt: str = "mp3") -> dict:
        import time

        audio = _decode(data)
        began = time.time()
        part = self.splitter.split(audio, [instrument])[instrument]
        done = {"sound": _encode(part, fmt), "song_seconds": len(audio) / 44100, "split_seconds": time.time() - began}
        return {**done, **self._write(part, instrument)}

    def _write(self, part, instrument: str) -> dict:
        """The part's notes, for wind and brass. Without them the studio listens for itself, so a failure is only logged."""
        import time

        from notes import WIND

        if instrument not in WIND:
            return {}
        began = time.time()
        try:
            return {"notes": self.notes.write(part, 44100), "notes_seconds": time.time() - began}
        except Exception as e:
            print("no notes:", type(e).__name__, e)
            return {}

    @modal.method()
    def split_links(self, source_url: str, target_url: str, instrument: str) -> dict:
        import requests

        # Signed links never redirect, and a redirect could send the song over plain http.
        with requests.get(source_url, timeout=60, stream=True, allow_redirects=False) as got:
            if got.status_code != 200:
                raise ValueError("could not read the song")
            data = b""
            for block in got.iter_content(1 << 20):
                data += block
                if len(data) > MAX_BYTES:
                    raise ValueError("too big")
        # FLAC keeps every sample where it was, so the app can take the part back out of the song.
        done = self.split_bytes.local(data, instrument, "flac")
        put = requests.put(target_url, data=done.pop("sound"), headers={"content-type": "audio/flac"}, timeout=120, allow_redirects=False)
        if not 200 <= put.status_code < 300:
            raise ValueError("could not save the part")
        return done


web = modal.Image.debian_slim(python_version="3.12").pip_install("fastapi[standard]")


@app.function(image=web, max_containers=2)
@modal.fastapi_endpoint(method="POST", requires_proxy_auth=True)
def start(job: dict) -> dict:
    """{source_url, target_url, instrument} in, {id} out. The work carries on by itself."""
    from fastapi import HTTPException

    if not all(isinstance(job.get(k), str) and job[k] for k in ("source_url", "target_url", "instrument")):
        raise HTTPException(400, "source_url, target_url and instrument are needed")
    if not all(job[k].startswith(STORAGE) for k in ("source_url", "target_url")):
        raise HTTPException(400, "links to Riffscribe's own storage only")
    call = Worker().split_links.spawn(job["source_url"], job["target_url"], job["instrument"])
    return {"id": call.object_id}


@app.function(image=web, max_containers=2)
@modal.fastapi_endpoint(method="GET", requires_proxy_auth=True)
def status(id: str) -> dict:
    try:
        return {"state": "done", **modal.FunctionCall.from_id(id).get(timeout=0)}
    except TimeoutError:
        return {"state": "working"}
    except Exception as e:  # the song itself never appears in the message
        return {"state": "failed", "why": type(e).__name__}


@app.local_entrypoint()
def main(song: str, instrument: str, out: str):
    done = Worker().split_bytes.remote(pathlib.Path(song).read_bytes(), instrument, "wav" if out.endswith(".wav") else "mp3")
    sound = done.pop("sound")
    pathlib.Path(out).write_bytes(sound)
    notes = done.pop("notes", None)
    print(done, None if notes is None else f"{len(notes)} notes, first {notes[:3]}", len(sound), "bytes", hashlib.sha256(sound).hexdigest()[:12])
