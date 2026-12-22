// Media for the README and the Pages site, rebuilt from the console build and the rendered video.
//
//   npm run console:build && npm run video:assets && (cd video && npm ci && npm run render) && npm run docs:media
//
// Writes console/public/media/explainer.mp4 (served by Pages), docs/media/explainer.png and three console captures.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const VIDEO = "video/out/guest-feedback-insights.mp4";
for (const [path, how] of [
  ["dist/index.html", "npm run console:build"],
  [VIDEO, "npm run video:assets, then cd video && npm ci && npm run render"],
] as const) {
  if (!existsSync(path)) {
    console.error(`Missing ${path}: run ${how} first.`);
    process.exit(1);
  }
}
mkdirSync("console/public/media", { recursive: true });
mkdirSync("docs/media", { recursive: true });

// The ffmpeg that ships with Remotion: no system install needed.
const ffmpeg = (...args: string[]) => execFileSync("npx", ["remotion", "ffmpeg", "-v", "error", "-y", ...args], { cwd: "video", stdio: "inherit" });
ffmpeg("-i", "out/guest-feedback-insights.mp4", "-c:v", "libx264", "-preset", "slow", "-crf", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", "../console/public/media/explainer.mp4");
ffmpeg("-ss", "27", "-i", "out/guest-feedback-insights.mp4", "-frames:v", "1", "-vf", "scale=1280:-1", "../docs/media/explainer.png");

// Console captures from the production build, reduced motion.
const server = await preview({ configFile: "console/vite.config.ts", preview: { port: 4178, strictPort: true }, logLevel: "silent" });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
await page.goto("http://localhost:4178/#pipeline");
await page.getByRole("group", { name: "Reviews to trace" }).getByRole("button").filter({ hasText: "German" }).click();
await page.locator(".card", { hasText: "Trace a review" }).screenshot({ path: "docs/media/trace.png" });
await page.goto("http://localhost:4178/#evals");
await page.waitForSelector(".choice-table");
await page.locator(".card", { hasText: "models, one rule" }).screenshot({ path: "docs/media/models.png" });
await page.goto("http://localhost:4178/#ask");
await page.locator(".threads .held").first().waitFor();
await page.screenshot({ path: "docs/media/ask.png" });
await browser.close();
server.httpServer.close();
console.log("Media: console/public/media/explainer.mp4, docs/media/{explainer,trace,models,ask}.png");
