// The splitter server costs money while it runs, so the settings that cap the bill and keep strangers
// out must not go missing: one machine, a short life, a time limit, a token on every web address, and
// a model file that is checked before it is used.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../server/splitter/app.py", import.meta.url), "utf8");

const worker = app.match(/@app\.cls\(([^\n]*)\)\nclass Worker/)?.[1];
assert.ok(worker, "the graphics-card worker is declared on one line");
const number = (name) => Number(worker.match(new RegExp(`\\b${name}=(\\d+)`))?.[1] ?? NaN);
assert.equal(number("max_containers"), 1, "one graphics card at a time");
assert.ok(number("scaledown_window") <= 60, "it shuts down within a minute of its last song");
assert.ok(number("timeout") <= 600, "one song can't run for more than ten minutes");
assert.equal(number("retries"), 0, "a failed song is not paid for twice");

const endpoints = app.match(/@modal\.fastapi_endpoint\([^)]*\)/g) ?? [];
assert.equal(endpoints.length, 2, "start and status");
for (const e of endpoints) assert.match(e, /requires_proxy_auth=True/, `needs a token: ${e}`);

assert.equal((app.match(/"[0-9a-f]{64}"/g) ?? []).length, 2, "settings and weights are pinned by checksum");
assert.match(app, /sha256sum -c/, "and checked");
assert.match(app, /CODE_COMMIT = "[0-9a-f]{40}"/, "the model's code is pinned");

console.log("verify-splitter: ok");
