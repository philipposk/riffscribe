/**
 * Optional browser regression, separate from the provider-free `npm test` suite.
 * With project dependencies installed, install esbuild + playwright in a separate
 * QA directory, then run `QA_TOOLS=/abs/path/to/qa node scripts/qa-waveform-browser.mjs`.
 * The runner uses that directory's Playwright Chromium (or CHROMIUM_BIN). No server,
 * media, credentials, or external network needed. ESBUILD_BIN/PLAYWRIGHT_MODULE
 * can instead point to existing tools; neither is an app dependency.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const root = fileURLToPath(new URL("../", import.meta.url));
const qa = createRequire(path.resolve(process.env.QA_TOOLS || root, "package.json"));
const { chromium } = qa(process.env.PLAYWRIGHT_MODULE || "playwright");
const compiled = spawnSync(process.env.ESBUILD_BIN || qa.resolve("esbuild/bin/esbuild"), [
  "--bundle", "--loader=tsx", "--jsx=automatic", '--define:process.env.NODE_ENV="production"',
], { cwd: root, encoding: "utf8", maxBuffer: 8e6, input: `
  import { useState } from "react";
  import { createRoot } from "react-dom/client";
  import Waveform from "./src/components/Waveform";
  const peaks = Float32Array.from({length:2200}, (_,i) => 0.6 + 0.35*Math.sin(i/31));
  function App() {
    const [time,t] = useState(12), [loop,l] = useState(null);
    window.advance = value => t(value);
    return <section style={{width:"min(94vw, 887px)", margin:"40px auto"}}>
      <Waveform duration={120} peaks={peaks} time={time} onSeek={t} loop={loop} onLoop={l}/>
      <output>{JSON.stringify(loop)}</output>
    </section>
  }
  createRoot(document.querySelector("main")).render(<App/>);
` });
assert.equal(compiled.status, 0, compiled.error?.message || compiled.stderr);
const from = path.join(root, "src/app/globals.css");
const { css } = await postcss([tailwind({ base: root })]).process(await readFile(from, "utf8"), { from });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
try {
  for (const [width, dpr, mobile] of [[1120, 1.25, false], [393, 3, true]]) {
    const context = await browser.newContext({ viewport: {width, height: 852}, deviceScaleFactor: dpr, hasTouch: mobile, offline: true });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><main></main>');
    await page.addStyleTag({ content: css });
    await page.evaluate(() => {
      window.fills = 0;
      const orig = CanvasRenderingContext2D.prototype.fillRect;
      CanvasRenderingContext2D.prototype.fillRect = function(...args) {
        window.fills++;
        return orig.apply(this, args);
      };
    });
    await page.addScriptTag({ content: compiled.stdout });
    await page.waitForFunction(() => window.fills > 1);
    const wave = page.getByRole("slider", {name: "Song position"});
    const count = await page.evaluate(() => window.fills);
    await page.evaluate(async () => {
      for (let i=1; i<=30; i++) {
        window.advance(12 + i*0.06);
        await new Promise(resolve => setTimeout(resolve, 60));
      }
    });
    assert.equal(await wave.getAttribute("aria-valuenow"), "14");
    const redraws = await page.evaluate(() => window.fills) - count;
    assert.equal(redraws, 0, `waveform made ${redraws} canvas calls on 30 playback ticks at ${width}px`);
    await wave.focus(); await wave.press("ArrowRight");
    assert.equal(await wave.getAttribute("aria-valuenow"), "19");
    await page.getByRole("button", {name: "Set loop start"}).click();
    assert.ok(JSON.parse(await page.locator("output").innerText()));
    const b = await wave.boundingBox();
    const x = t => b.x + t*b.width, y = b.y + 20;
    await page.mouse.move(x(.7), y); await page.mouse.down(); await page.mouse.move(x(.32), y, {steps: 6}); await page.mouse.up();
    const [lo, hi] = JSON.parse(await page.locator("output").innerText());
    assert.ok(lo > 37 && lo < 40 && hi > 82 && hi < 86, "reverse drag sets the right loop");
    if (mobile) await page.touchscreen.tap(x(.5), y);
    else await page.mouse.click(x(.5), y);
    assert.equal(await page.locator("output").innerText(), "null");
    assert.equal(await wave.getAttribute("aria-valuenow"), "60");
    await wave.press("End"); assert.equal(await wave.getAttribute("aria-valuenow"), "120");
    await wave.press("Home"); assert.equal(await wave.getAttribute("aria-valuenow"), "0");
    await page.locator("section").evaluate(s => { s.style.width = "211px"; });
    await page.waitForFunction(() => {
      const c = document.querySelector("canvas");
      return c.width === Math.round(c.clientWidth * devicePixelRatio);
    });
    assert.deepEqual(errors, []);
    console.log(`ok: ${width}px / DPR ${dpr}: no peak repaints during playback; responsive resize, loop, seek and keyboard verified`);
    await context.close();
  }
} finally { await browser.close(); }
