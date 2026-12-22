// The README's animated demo, captured from the console build in both colour schemes. Needs ffmpeg on the PATH.
//
//   npm run console:build && npm run docs:demo
//
// Writes docs/media/demo-light.gif and docs/media/demo-dark.gif.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { preview } from "vite";

if (!existsSync("dist/index.html")) {
  console.error("Missing dist/index.html: run npm run console:build first.");
  process.exit(1);
}

const PORT = 4179;
const server = await preview({ configFile: "console/vite.config.ts", preview: { port: PORT, strictPort: true }, logLevel: "silent" });
const browser = await chromium.launch();

async function record(colorScheme: "light" | "dark") {
  const dir = mkdtempSync(join(tmpdir(), "gfi-demo-"));
  const page = await browser.newPage({ viewport: { width: 1250, height: 850 }, deviceScaleFactor: 1.5, colorScheme });
  const frames: { file: string; seconds: number }[] = [];
  const shoot = async (seconds: number) => {
    const file = join(dir, `${frames.length}.png`);
    await page.screenshot({ path: file });
    frames.push({ file, seconds });
  };
  await page.goto(`http://localhost:${PORT}/`);
  const thread = page.locator(".threads .held");
  await thread.first().waitFor();
  // The thread draws itself for half a second.
  await page.waitForTimeout(700);
  await shoot(2.5);
  // The recorded run, one tool call after the other, then the answer.
  await page.getByRole("button", { name: "Replay step by step" }).click();
  await page.mouse.move(0, 0);
  const status = page.locator(".slips-head").getByRole("status");
  const stepCount = Number(/of (\d+)/.exec((await status.textContent()) ?? "")![1]);
  for (let n = 1; n < stepCount; n++) {
    await status.filter({ hasText: `Step ${n} of ${stepCount}` }).waitFor();
    // Lets the step's entrance finish before the capture.
    await page.waitForTimeout(600);
    await shoot(n === 1 ? 0.8 : 1.4);
  }
  await page.getByRole("button", { name: "Replay step by step" }).waitFor();
  await page.waitForTimeout(700);
  await shoot(2.5);
  // The answer opens on a quote, tied to the guest's words. Then one count, and one changed figure: its thread breaks.
  await page.locator(".answer .mark.figure", { hasText: /^5$/ }).first().click();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(700);
  await shoot(2.5);
  await page.getByRole("button", { name: "Change a figure" }).click();
  await page.mouse.move(0, 0);
  await page.locator(".threads .hang").waitFor();
  await page.waitForTimeout(800);
  await shoot(4);
  await page.close();
  const listFile = join(dir, "frames.txt");
  writeFileSync(listFile, `${frames.map((f) => `file '${f.file}'\nduration ${f.seconds}`).join("\n")}\n`);
  const out = `docs/media/demo-${colorScheme}.gif`;
  // The concat list does not hold its last image for its full duration: it is held here, then cut to the exact length.
  const total = frames.reduce((sum, f) => sum + f.seconds, 0).toFixed(1);
  const filter = `fps=10,tpad=stop_mode=clone:stop_duration=10,trim=duration=${total},split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`;
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", listFile, "-filter_complex", filter, "-loop", "0", out], { stdio: "inherit" });
  rmSync(dir, { recursive: true });
  return out;
}

const written = await Promise.all([record("light"), record("dark")]);
await browser.close();
server.httpServer.close();
console.log(`Demo: ${written.join(", ")}`);
