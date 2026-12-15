/// <reference lib="dom" />
// Browser callbacks inside page.evaluate need the DOM types.

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TABS = ["Overview", "Themes", "Alerts", "Review queue", "Weekly digest", "Evals"] as const;
const WIDTHS = [375, 768, 1440] as const;

async function open(page: Page, hash = "") {
  const errors: string[] = [];
  // axe tries to inject itself into the sandboxed digest frame, which refuses scripts by design: not a page error.
  const harness = /^Blocked script execution in '.*\/digest\/week-\d+\.html'/;
  page.on("console", (m) => m.type() === "error" && !harness.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`./${hash}`);
  await expect(page.getByRole("tablist", { name: "Views" })).toBeVisible();
  return errors;
}

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

for (const width of WIDTHS) {
  for (const scheme of ["light", "dark"] as const) {
    test(`every view passes axe at ${width}px, ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      const errors = await open(page);
      for (const tab of TABS) {
        await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
        await expect(page.getByRole("tabpanel")).toBeVisible();
        expect(await axe(page), `${tab}`).toEqual([]);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, "no horizontal page scroll").toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    });
  }
}

test("tabs follow the keyboard pattern and keep the URL", async ({ page }) => {
  await open(page);
  const overview = page.getByRole("tab", { name: "Overview" });
  await overview.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Themes" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Themes" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Evals" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(overview).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/#evals$/);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Evals" })).toHaveAttribute("aria-selected", "true");
});

test("filters scope every figure", async ({ page }) => {
  await open(page);
  const analysed = page.locator(".stat").filter({ hasText: "Reviews analysed" }).locator(".stat-value");
  const all = Number(await analysed.textContent());
  await page.getByRole("combobox", { name: "Hotel" }).selectOption({ label: "Corvane Berlin Mitte" });
  const one = Number(await analysed.textContent());
  expect(one).toBeGreaterThan(0);
  expect(one).toBeLessThan(all);
  await page.getByRole("combobox", { name: "Period" }).selectOption({ label: "Last 4 weeks" });
  expect(Number(await analysed.textContent())).toBeLessThan(one);
  await expect(page.getByText(/vs the 4 weeks before/)).toBeVisible();
});

test("a chart column reads out on keyboard focus, and its data has a table view", async ({ page }) => {
  await open(page);
  const column = page.getByRole("img", { name: /^Week 12 · .* of reviews with a complaint/ });
  await column.focus();
  await expect(page.locator(".tooltip")).toBeVisible();
  await page.getByText("Show the data as a table").first().click();
  await expect(page.getByRole("table", { name: "Share of reviews with a complaint, per week" })).toBeVisible();
});

test("a theme row shows its quotes and a review opens in a dialog that Escape closes", async ({ page }) => {
  await open(page, "#themes");
  const row = page.getByRole("button", { name: /^Wi-Fi & tech\b/ });
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "What guests said about wi-fi & tech" })).toBeVisible();
  await page.getByRole("button", { name: "Read the review" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("no personal data reaches the page", async ({ page }) => {
  await open(page);
  const data = await (await page.request.get("data/insights.json")).text();
  expect(data).not.toMatch(/[\w.+-]+@example\.(com|org|net)/);
  expect(data).not.toMatch(/\b4111 1111 1111 1111\b/);
  expect(data).toContain("[EMAIL]");
});

test("the weekly digest renders in a sandboxed frame", async ({ page }) => {
  await open(page, "#digest");
  await page.getByRole("combobox", { name: "Week" }).selectOption({ index: 10 });
  const frame = page.frameLocator("iframe[title='Weekly digest preview, week 11']");
  await expect(frame.getByRole("heading", { level: 1 })).toContainText("week 11");
  await expect(page.locator("iframe.digest-frame")).toHaveAttribute("sandbox", "");
});

for (const width of [375, 1440] as const) {
  test(`the digest e-mail itself passes axe at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("./digest/week-11.html");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("week 11");
    expect(await axe(page)).toEqual([]);
  });
}

test("a failed data load says so and recovers", async ({ page }) => {
  let fail = true;
  await page.route("**/data/insights.json", (route) => (fail ? route.fulfill({ status: 503, body: "" }) : route.continue()));
  await page.goto("./");
  await expect(page.getByRole("alert")).toContainText("could not be loaded (HTTP 503)");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("tablist", { name: "Views" })).toBeVisible();
});

test("the evals view states its source and recovers from a failed load", async ({ page }) => {
  let fail = true;
  await page.route("**/data/evals.json", (route) => (fail ? route.fulfill({ status: 503, body: "" }) : route.continue()));
  await page.goto("./#evals");
  await expect(page.getByRole("alert")).toContainText("evaluation report could not be loaded (HTTP 503)");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Evaluation report" })).toBeVisible();
  const table = page.getByRole("table", { name: /Every metric/ });
  await expect(table.getByRole("row")).toHaveCount(10);
  // Without recordings the view says the model's figures are pending, never shows a model number.
  const report = await (await page.request.get("data/evals.json")).json();
  if (!report.llm_available) await expect(page.getByText(/Keyword baseline only/)).toBeVisible();
});

test("the theme choice overrides the system and persists", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await open(page);
  await page.getByRole("combobox", { name: "Theme" }).selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe("rgb(11, 11, 11)");
});

test("reduced motion turns animations off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const animation = await page.locator(".panel").evaluate((el) => getComputedStyle(el).animationName);
  expect(animation).toBe("none");
});
