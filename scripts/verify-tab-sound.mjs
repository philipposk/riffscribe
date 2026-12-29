#!/usr/bin/env node
/**
 * A song from a link: which browsers are offered the tab recording, which pasted text counts as
 * a link, and that a silent recording is caught.
 *
 * Run with: node --experimental-strip-types scripts/verify-tab-sound.mjs
 */
const mod = await import("../src/lib/audio/tabSound.ts").catch(() => null);
if (!mod) {
  console.log("run with: node --experimental-strip-types scripts/verify-tab-sound.mjs");
  process.exit(1);
}
const { tabRecordingSupport, linkIn, nameFromLink, isSilent } = mod;

let failed = 0;
const check = (label, got, want) => {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${ok ? "" : `: got ${got}, wanted ${want}`}`);
};

const mediaDevices = { getDisplayMedia() {} };
const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
check("desktop Chrome records", tabRecordingSupport({ userAgent: mac, platform: "MacIntel", maxTouchPoints: 0, userAgentData: { mobile: false }, mediaDevices }), "yes");
check("Safari and Firefox share no sound", tabRecordingSupport({ userAgent: mac, platform: "MacIntel", maxTouchPoints: 0, mediaDevices }), "other-browser");
check("an iPhone", tabRecordingSupport({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)" }), "phone");
check("an iPad posing as a Mac", tabRecordingSupport({ userAgent: mac, platform: "MacIntel", maxTouchPoints: 5, mediaDevices }), "phone");
check("Chrome on Android", tabRecordingSupport({ userAgent: "Mozilla/5.0 (Linux; Android 16)", userAgentData: { mobile: true } }), "phone");
check("a Windows laptop with a touch screen", tabRecordingSupport({ userAgent: "Mozilla/5.0 (Windows NT 10.0)", platform: "Win32", maxTouchPoints: 10, userAgentData: { mobile: false }, mediaDevices }), "yes");

check("a share link", linkIn(" https://youtu.be/b4yfJccwu2g?is=x ")?.hostname, "youtu.be");
check("without https", linkIn("youtube.com/watch?v=b4yfJccwu2g")?.href, "https://youtube.com/watch?v=b4yfJccwu2g");
for (const [pasted, href] of [
  ["https://www.instagram.com/reel/DAbc_123/?igsh=MzRl", "https://www.instagram.com/reel/DAbc_123/?igsh=MzRl"],
  ["https://fb.watch/xyz/", "https://fb.watch/xyz/"],
  ["Listen to this https://on.soundcloud.com/abc on #SoundCloud", "https://on.soundcloud.com/abc"],
  ["Δες αυτό: https://www.facebook.com/share/v/1Ab/.", "https://www.facebook.com/share/v/1Ab/"],
  ["(https://youtu.be/abc)", "https://youtu.be/abc"],
  ["https://example.com/song_(live)", "https://example.com/song_(live)"],
]) check(`the link in "${pasted}"`, linkIn(pasted)?.href, href);
for (const bad of ["", "summertime", "chet baker summertime", "javascript:alert(1)", "data:text/html,x", "file:///etc/passwd"])
  check(`not a link: "${bad}"`, linkIn(bad), null);

check("named after the video", nameFromLink(linkIn("https://www.youtube.com/watch?v=b4yfJccwu2g&t=3")), "youtube.com b4yfJccwu2g");
check("named after a short link", nameFromLink(linkIn("https://youtu.be/b4yfJccwu2g")), "youtu.be b4yfJccwu2g");
check("named after a reel", nameFromLink(linkIn("https://www.instagram.com/reel/DAbc_123/?igsh=MzRl")), "instagram.com DAbc_123");
check("named after a Facebook post", nameFromLink(linkIn("https://www.facebook.com/story.php?story_fbid=55&id=9")), "facebook.com 55");
check("a name without a link", nameFromLink(null), "Recorded song");

const quiet = new Float32Array(1000);
const one = Float32Array.from(quiet);
one[700] = -0.2;
check("silence is silence", isSilent([quiet, quiet]), true);
check("sound in one ear is sound", isSilent([quiet, one]), false);

console.log(failed ? `${failed} failed` : "all good");
process.exit(failed ? 1 : 0);
