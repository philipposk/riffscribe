/** Paint the song once; only a different song or display geometry changes its peaks. */
export function watchWaveform(canvas: HTMLCanvasElement, peaks: Float32Array | null) {
  let prevWidth = -1, prevHeight = -1, prevDpr = -1;

  function paint() {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
    if (!w || !h || (w === prevWidth && h === prevHeight && dpr === prevDpr)) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pxW = Math.round(w * dpr), pxH = Math.round(h * dpr);
    // Setting even the *same* intrinsic size clears the canvas, including on fractional zoom.
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    ctx.setTransform(pxW / w, 0, 0, pxH / h, 0, 0);
    ctx.fillStyle = "#0b0e13";
    ctx.fillRect(0, 0, w, h);
    if (peaks?.length) {
      ctx.fillStyle = "rgba(232,235,242,0.45)";
      const step = peaks.length / w;
      for (let x = 0; x < w; x++) {
        const s = Math.floor(x * step);
        let p = 0;
        for (let i = s; i < s + step && i < peaks.length; i++) p = Math.max(p, peaks[i]);
        const bar = Math.max(1, p * h * 0.92);
        ctx.fillRect(x, (h - bar) / 2, 1, bar);
      }
    }
    prevWidth = w; prevHeight = h; prevDpr = dpr;
  }

  // Container changes (e.g. opening a panel) need not resize the window.
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(paint) : null;
  observer?.observe(canvas);
  window.addEventListener("resize", paint);
  // A window can move between displays without changing its CSS size.
  let density: MediaQueryList | undefined;
  function watchDensity() {
    density?.removeEventListener?.("change", watchDensity);
    density = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    density?.addEventListener?.("change", watchDensity);
    paint();
  }
  watchDensity();
  return () => {
    density?.removeEventListener?.("change", watchDensity);
    observer?.disconnect();
    window.removeEventListener("resize", paint);
  };
}
