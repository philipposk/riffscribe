#!/usr/bin/env node
/**
 * The clip handover (/studio?clip=…): only a signed link of our own Supabase project is fetched,
 * the title becomes a safe file name, and the back link may only go to a 6x7.gr site.
 *
 * Run with: node --experimental-strip-types scripts/verify-clip-link.mjs
 */
let mod;
try {
  mod = await import("../src/lib/clipLink.ts");
} catch (e) {
  console.log("FAIL: could not load src/lib/clipLink.ts:", e?.message ?? e);
  process.exit(1);
}
const { parseClipLink, clipMime } = mod;

let failed = 0;
const ok = (cond, msg) => {
  if (!cond) { failed++; console.log("FAIL:", msg); } else console.log("ok:", msg);
};
const SB = "https://abc.supabase.co";
const signed = `${SB}/storage/v1/object/sign/transcriber-audio/m1/music/12-200.m4a?token=xyz`;
const p = (o) => new URLSearchParams(o);

const good = parseClipLink(p({ clip: signed, title: "Weekly sync ♪ 1:02", back: "https://catchy.6x7.gr/meetings/m1?t=62" }), SB);
ok(good && good.url === signed, "a signed link of our project is accepted");
ok(good && good.fileName === "Weekly sync ♪ 1 02.m4a", "the title becomes a file name with the clip's extension");
ok(good && good.back === "https://catchy.6x7.gr/meetings/m1?t=62", "a 6x7.gr back link is kept");

ok(parseClipLink(p({ clip: signed.replace("abc", "evil") }), SB) === null, "another Supabase project is refused");
ok(parseClipLink(p({ clip: "https://example.com/a.mp3" }), SB) === null, "a stranger's host is refused");
ok(parseClipLink(p({ clip: `${SB}/storage/v1/object/public/x/a.mp3` }), SB) === null, "an unsigned storage path is refused");
ok(parseClipLink(p({ clip: `${SB}/storage/v1/object/sign/x/a.mp3` }), SB) === null, "a link without a token is refused");
ok(parseClipLink(p({ clip: signed.replace("https:", "http:") }), SB) === null, "plain http is refused");
ok(parseClipLink(p({ clip: `${SB}/storage/v1/object/sign/x/%E0%A4%A.mp3?token=t` }), SB) === null, "a path that cannot be decoded is refused");
ok(parseClipLink(p({ clip: signed }), undefined) === null, "no Supabase configured means no clips");
ok(parseClipLink(p({}), SB) === null, "no clip param means nothing to do");

ok(parseClipLink(p({ clip: signed, back: "https://evil.com/x" }), SB)?.back === null, "a foreign back link is dropped");
ok(parseClipLink(p({ clip: signed, back: "javascript:alert(1)" }), SB)?.back === null, "a script back link is dropped");
ok(parseClipLink(p({ clip: signed, back: "https://6x7.gr.evil.com/" }), SB)?.back === null, "a look-alike host is dropped");
ok(parseClipLink(p({ clip: signed }), SB)?.fileName === "Clip.m4a", "no title gives 'Clip'");
ok(parseClipLink(p({ clip: signed, title: "x".repeat(200) }), SB)?.fileName.length === 84, "a long title is cut");

ok(clipMime("a.m4a") === "audio/mp4" && clipMime("a.mp3") === "audio/mpeg" && clipMime("a.webm") === "audio/webm", "MIME from the extension");

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nall clip-link checks passed");
