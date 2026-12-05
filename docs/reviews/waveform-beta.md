# Practice waveform: beta review

Baseline: `a901977c`. With a static song, every 60 ms transport update used to rebuild
all the waveform bars. At fractional display scaling it could reset the canvas twice
per tick. Conversely, changing just the panel width with playback paused did not repaint.

Keep the song peaks as one static bitmap; render the moving playhead and loop selection
separately. The canvas remains the focusable slider and captures drags exactly as before.
This applies [the static/dynamic layering principle](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas#use_multiple_layered_canvases_for_complex_scenes)
without introducing another canvas, library, audio context or clock.

## What was measured

Actual React component, compiled application CSS, 2,200 synthetic peaks, Chromium
158, 30 updates spaced 60 ms apart. Numbers are instrumented Canvas API calls,
not FPS, battery life or audio-latency estimates.

| Viewport / DPR | Baseline fillRect calls | Beta | Baseline intrinsic-size assignments | Beta |
| --- | ---: | ---: | ---: | ---: |
| 1120 px / 1.25 | 26,610 | 0 | 60 | 0 |
| 393 px / 3 | 11,070 | 0 | 0 | 0 |

Shrinking the panel to 211 CSS pixels while paused produced 209 drawable CSS pixels:
261 and 627 backing pixels respectively. The old backing stores stayed at 1,106
and 1,101. Pointer seek, reverse-drag looping, mobile tap, the loop start button,
and keyboard seeking (including Home/End) all passed in the same fixture.

## Recheck

- `npm test`: includes `verify-waveform.mjs` for source/size invalidation, DPR
  changes, missing ResizeObserver and cleanup. The browser test is separate.
- Run `scripts/qa-waveform-browser.mjs` as described at the top of the file. It
  mounts the production component offline, drives both viewports and fails if
  the transport resumes painting peaks. It fails on the original baseline.
- This is not a full-site or hardware benchmark. The fixture did not exercise
  actual audio output, the transcription models, Safari or a physical phone.
