/**
 * A clip handed over from another 6x7 app, opened as /studio?clip=<signed url>&title=<name>&back=<url>.
 *
 * Catchy uses it when it hears a song in a meeting: it cuts that stretch of the recording, stores it in
 * the shared Supabase project, signs a short-lived link to it and opens the studio with it loaded.
 *
 * Only a signed Supabase Storage link of the project this site is configured with is accepted, so the
 * studio never fetches an address a stranger chose (and the fetch stays inside connect-src and CORS-clean,
 * gotcha 6). The back link, shown as "Back to the meeting", may only point at a 6x7.gr site over https.
 */

export type ClipLink = {
  /** The signed link to fetch. */
  url: string;
  /** File name for the loaded song, ending in the clip's extension. */
  fileName: string;
  /** Where "Back to the meeting" goes, if anywhere. */
  back: string | null;
};

const MAX_TITLE = 80;
const EXT = /\.(mp3|m4a|wav|ogg|opus|webm|flac|aac)$/i;

function safeBack(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    if (u.hostname !== "6x7.gr" && !u.hostname.endsWith(".6x7.gr")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function parseClipLink(params: { get(name: string): string | null }, supabaseUrl: string | undefined): ClipLink | null {
  const raw = params.get("clip");
  if (!raw || !supabaseUrl) return null;
  let url: URL;
  let base: URL;
  try {
    url = new URL(raw);
    base = new URL(supabaseUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.origin !== base.origin) return null;
  if (!url.pathname.startsWith("/storage/v1/object/sign/")) return null;
  if (!url.searchParams.get("token")) return null;

  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null; // a broken percent-escape is not a link we made
  }
  const ext = (path.match(EXT)?.[0] ?? ".mp3").toLowerCase();
  const title = (params.get("title") ?? "")
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TITLE);
  return { url: url.toString(), fileName: `${title || "Clip"}${ext}`, back: safeBack(params.get("back")) };
}

/** The MIME type the decoder is told for a clip, from its file name. */
export function clipMime(fileName: string): string {
  const ext = fileName.toLowerCase().split(".").pop();
  switch (ext) {
    case "m4a":
    case "aac":
      return "audio/mp4";
    case "wav":
      return "audio/wav";
    case "ogg":
    case "opus":
      return "audio/ogg";
    case "webm":
      return "audio/webm";
    case "flac":
      return "audio/flac";
    default:
      return "audio/mpeg";
  }
}
