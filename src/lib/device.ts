/** iPhone or iPad, in Safari, another browser or the app: all run on the same engine and limits. */
export function isAppleTouch(
  nav: { userAgent: string; platform?: string; maxTouchPoints?: number } | undefined = globalThis.navigator,
): boolean {
  if (!nav) return false;
  // an iPad says it is a Mac, but no Mac has a touch screen
  return /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
}
