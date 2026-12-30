const MODEL_CACHE = "riffscribe-models-v1";

/** A model file: from the browser's own store, or downloaded once and put there. */
export async function fetchModel(
  url: string,
  onDownload: (loaded: number, total: number) => void,
  onCached?: () => void,
): Promise<ArrayBuffer> {
  try {
    const cache = await caches.open(MODEL_CACHE);
    const hit = await cache.match(url);
    if (hit) {
      onCached?.();
      return await hit.arrayBuffer();
    }
  } catch {
    /* Cache API unavailable — fall through to a plain fetch */
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`model download failed (${res.status})`);
  const total = Number(res.headers.get("content-length") || 0);

  if (!res.body) return res.arrayBuffer();
  const reader = res.body.getReader();
  // Filled in place: holding the pieces and the whole at once is more than a phone has room for.
  let buf = new Uint8Array(total || 1 << 20);
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (loaded + value.byteLength > buf.length) {
      const bigger = new Uint8Array(Math.max(buf.length * 2, loaded + value.byteLength));
      bigger.set(buf.subarray(0, loaded));
      buf = bigger;
    }
    buf.set(value, loaded);
    loaded += value.byteLength;
    onDownload(loaded, total);
  }
  if (loaded < buf.length) buf = buf.slice(0, loaded);

  try {
    const cache = await caches.open(MODEL_CACHE);
    await cache.put(url, new Response(buf, { headers: { "content-type": "application/octet-stream" } }));
  } catch {
    /* over quota — still fine, just slower next time */
  }
  return buf.buffer;
}
