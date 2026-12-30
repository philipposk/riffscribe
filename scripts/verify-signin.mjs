#!/usr/bin/env node
/**
 * Checks what signing in says: browsers inside other apps, the emailed code, and coming back
 * from a link that did not work.
 *
 * Run with: node --experimental-strip-types scripts/verify-signin.mjs
 */
import assert from "node:assert/strict";

const s = await import("../src/lib/signInHelp.ts").catch((e) => { console.error(e); process.exit(1); });
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok -", name); };

const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
ok("a chat app's own browser is spotted, real browsers are not", () => {
  assert.equal(s.insideAnotherApp(`${IOS} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/480.0]`), true);
  assert.equal(s.insideAnotherApp(`${IOS} Mobile/15E148 Instagram 380.0.0`), true);
  assert.equal(s.insideAnotherApp("Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 Version/4.0 Chrome/140 Mobile Safari/537.36"), true);
  assert.equal(s.insideAnotherApp(`${IOS} Version/18.5 Mobile/15E148 Safari/604.1`), false);
  assert.equal(s.insideAnotherApp("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36"), false);
});
ok("the code is read however it is pasted", () => {
  assert.equal(s.codeIn(" 7907 3491 "), "79073491");
  assert.equal(s.codeIn("790-734"), "790734");
  assert.equal(s.codeIn("79073"), null);
  assert.equal(s.codeIn("hello123456"), null);
});
ok("errors are sentences with a next step", () => {
  assert.match(s.signInError({ code: "otp_expired", message: "Token has expired or is invalid" }), /newest email/);
  assert.match(s.signInError({ status: 429, message: "email rate limit exceeded" }), /Wait a minute/);
  assert.match(s.signInError(new TypeError("Failed to fetch")), /connection/);
  assert.equal(s.signInError(null), "That did not work. Try again.");
});
ok("a sign-in that did not finish says so, and only then", () => {
  assert.match(s.failedReturn("", "#error=access_denied&error_code=otp_expired", false), /used or is too old/);
  assert.match(s.failedReturn("?code=abc", "", false), /browser that asked/);
  assert.match(s.failedReturn("?error=access_denied", "", false), /did not finish/);
  assert.equal(s.failedReturn("?code=abc", "", true), null);
  assert.equal(s.failedReturn("?demo=1", "", false), null);
  assert.equal(s.failedReturn("", "", false), null);
});
console.log(`${n} sign-in checks passed`);
