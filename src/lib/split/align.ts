/** Lining the separated part up with the song it came from. Plain arithmetic, no imports. */
export interface Track {
  left: Float32Array;
  right: Float32Array;
}

/** Drop the `delay` samples of silence the upload's MP3 put in front, and make it exactly the song's length. */
export function alignPart(part: Track, delay: number, length: number): Track {
  const cut = (from: Float32Array) => {
    const out = new Float32Array(length);
    out.set(from.subarray(delay, delay + length));
    return out;
  };
  return { left: cut(part.left), right: cut(part.right) };
}

/** The song with the part taken out. */
export function withoutPart(song: Track, part: Track): Track {
  const take = (a: Float32Array, b: Float32Array) => {
    const out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = a[i] - (b[i] ?? 0);
    return out;
  };
  return { left: take(song.left, part.left), right: take(song.right, part.right) };
}
