/**
 * Tell an iPhone this page plays music. Without it the ring/silent switch mutes everything the
 * page plays, with nothing on screen to say why. While a microphone is open the session has to
 * allow recording too. Browsers without an audio session need none of this.
 */
let microphones = 0;

type Session = { type: string };

export function claimAudio(microphone: "opened" | "closed" | "none" = "none"): void {
  if (microphone === "opened") microphones++;
  if (microphone === "closed") microphones = Math.max(0, microphones - 1);
  const session = (globalThis.navigator as (Navigator & { audioSession?: Session }) | undefined)?.audioSession;
  if (!session) return;
  const type = microphones ? "play-and-record" : "playback";
  try {
    if (session.type !== type) session.type = type;
  } catch {
    /* not allowed here: the silent switch keeps its say */
  }
}
