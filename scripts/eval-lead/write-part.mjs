#!/usr/bin/env node
/**
 * Has the real studio write a part from a recording, in Chromium, and saves its MIDI and MusicXML.
 *
 *   npm run build && npm start -- -p 3011
 *   node scripts/eval-lead/write-part.mjs song.mp4 out/name [guitar] [--chords]
 *
 * One note at a time ("single melody line") unless `--chords`. The song is not split first. Needs
 * Playwright with its Chromium, which is not one of this repo's dependencies. RIFFSCRIBE_URL points
 * it at another server.
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const argv = process.argv.slice(2);
const chords = argv.includes("--chords");
const [song, out, instrument = "guitar"] = argv.filter((a) => a !== "--chords");
if (!song || !out) {
  console.error("usage: write-part.mjs song out/name [instrument] [--chords]");
  process.exit(1);
}

// a global install is not on the path of `import`, only of `require`
const { chromium } = await import(pathToFileURL(createRequire(import.meta.url).resolve("playwright")).href).then((m) => m.default ?? m);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1300, height: 1000 } });
  const page = await context.newPage();
  await page.goto(`${process.env.RIFFSCRIBE_URL ?? "http://localhost:3011"}/studio`, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  await page.locator("input[type=file]").first().setInputFiles(song);

  const transcribe = page.getByRole("button", { name: /^Transcribe$/ });
  const ready = () =>
    page.waitForFunction(() => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Transcribe");
      return b && !b.disabled;
    }, null, { timeout: 400_000 });
  await ready();
  await page.waitForTimeout(1000);
  console.log("tempo read:", await page.locator('label:has-text("Tempo (BPM)") input').inputValue());

  await page.locator('label:has-text("Write the next part for") select').selectOption(instrument);
  await page.getByText("Fine tuning").click();
  await page.getByLabel("New parts: single melody line").setChecked(!chords);
  await transcribe.click();
  await page.waitForTimeout(1500);
  await ready();
  await page.waitForTimeout(2000);

  for (const [format, ext] of [["MIDI", "mid"], ["MusicXML", "musicxml"]]) {
    await page.getByRole("button", { name: "Export" }).last().click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: format, exact: true }).click();
    await (await download).saveAs(`${out}.${ext}`);
    console.log(`wrote ${out}.${ext}`);
  }
} finally {
  await browser.close();
}
