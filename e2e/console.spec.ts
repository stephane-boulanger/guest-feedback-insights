/// <reference lib="dom" />
// Browser callbacks inside page.evaluate need the DOM types.

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const DEMO = ["Agent", "Pipeline", "Evals"] as const;
const CONSOLE = ["Overview", "Themes", "Alerts", "Review queue", "Weekly digest"] as const;
const WIDTHS = [375, 768, 1440] as const;

async function open(page: Page, hash = "") {
  const errors: string[] = [];
  // axe tries to inject itself into the sandboxed digest frame, which refuses scripts by design: not a page error.
  const harness = /^Blocked script execution in '.*\/digest\/week-\d+\.html'/;
  page.on("console", (m) => m.type() === "error" && !harness.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`./${hash}`);
  await expect(page.getByRole("tablist")).toBeVisible();
  return errors;
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** The board of the Agent view, once its recorded runs are loaded. */
const board = (page: Page) => ({
  sheet: page.locator(".sheet"),
  mark: (name: string | RegExp) => page.locator(".answer .mark", { hasText: name }),
  where: page.locator(".where"),
  threads: page.locator(".threads"),
  steps: page.getByRole("list", { name: "Steps for this question" }),
  picker: page.getByLabel(/^Choose a question/),
  check: page.getByRole("region", { name: "Try to fool the check" }),
  verdict: page.getByRole("region", { name: "Try to fool the check" }).getByRole("status"),
  presets: page.getByRole("group", { name: "Ready-made changes" }),
});

test("the footer names the author and links to the source", async ({ page }) => {
  await open(page);
  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText("A project by Stéphane Boulanger · Source on GitHub");
  await expect(footer.getByRole("link", { name: "Stéphane Boulanger" })).toHaveAttribute("href", "https://github.com/stephane-boulanger");
  await expect(footer.getByRole("link", { name: "Source on GitHub" })).toHaveAttribute("href", "https://github.com/stephane-boulanger/guest-feedback-insights");
});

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
      for (const [area, tabs] of [
        ["Demo views", DEMO],
        ["Console views", CONSOLE],
      ] as const) {
        if (area === "Console views") await page.getByRole("link", { name: "Hotel console", exact: true }).click();
        await expect(page.getByRole("tablist", { name: area }).getByRole("tab")).toHaveCount(tabs.length);
        for (const tab of tabs) {
          await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
          await expect(page.getByRole("tabpanel")).toBeVisible();
          await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
          expect(await axe(page), `${tab}`).toEqual([]);
          expect(await overflow(page), `${tab}: no horizontal page scroll`).toBeLessThanOrEqual(0);
        }
      }
      expect(errors).toEqual([]);
    });
  }
}

test("tabs follow the keyboard pattern inside their area and keep the URL", async ({ page }) => {
  await open(page);
  const agent = page.getByRole("tab", { name: "Agent" });
  await expect(agent).toHaveAttribute("aria-selected", "true");
  await agent.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Pipeline" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Pipeline" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Evals" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(agent).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/#evals$/);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Evals" })).toHaveAttribute("aria-selected", "true");
  // The console's tabs are a list of their own.
  await open(page, "#overview");
  await page.getByRole("tab", { name: "Overview" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Weekly digest" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(page.getByRole("tab", { name: "Overview" })).toBeFocused();
});

test("the demo and the console lead to each other, with the focus on the view's tab", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("tablist", { name: "Demo views" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Hotel" })).toHaveCount(0);
  await page.getByRole("link", { name: "Hotel console", exact: true }).click();
  await expect(page).toHaveURL(/#overview$/);
  await expect(page.getByRole("tablist", { name: "Console views" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Overview" })).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Hotel" })).toBeVisible();
  await page.getByRole("link", { name: "Back to demo" }).click();
  await expect(page).toHaveURL(/#ask$/);
  await expect(page.getByRole("tab", { name: "Agent" })).toBeFocused();
  await page.goBack();
  await expect(page.getByRole("tab", { selected: true })).toHaveText("Overview");
});

test("filters scope every figure", async ({ page }) => {
  await open(page, "#overview");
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
  await open(page, "#overview");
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
  await expect(page.getByRole("tablist", { name: "Demo views" })).toBeVisible();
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

for (const width of [375, 768] as const) {
  test(`tooltips stay on screen at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "#overview");
    const fits = async () => {
      const box = await page.locator(".tooltip").boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    };
    for (const week of [1, 12]) {
      await page.getByRole("img", { name: new RegExp(`^Week ${week} · `) }).focus();
      await fits();
    }
    await page.goto("./#themes");
    const cells = page.locator(".chart svg rect.cell");
    await cells.last().hover();
    await fits();
    await cells.first().hover();
    await fits();
  });
}

test("heat map labels end before the first cell at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await open(page, "#themes");
  const gaps = await page.locator(".chart svg").first().evaluate((svg) => {
    const first = svg.querySelector("rect.cell")!.getBoundingClientRect().left;
    return [...svg.querySelectorAll("text.row-label")].map((t) => first - t.getBoundingClientRect().right);
  });
  expect(gaps.length).toBe(11);
  for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(0);
});

test("an open table view is a focusable region that passes axe at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await open(page, "#themes");
  const heat = page.locator("details.table-view").filter({ has: page.locator("caption", { hasText: "Complaints per theme and week" }) });
  await heat.locator("summary").click();
  const region = page.getByRole("region", { name: "Complaints per theme and week, as a table" });
  await region.focus();
  await expect(region).toBeFocused();
  expect(await axe(page)).toEqual([]);
});

for (const tab of ["ask", "themes", "alerts", "queue", "digest"] as const) {
  test(`the skip link keeps the ${tab} view`, async ({ page }) => {
    await open(page, `#${tab}`);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`#${tab}$`));
    await expect(page.getByRole("tab", { selected: true })).toHaveAttribute("id", new RegExp(tab));
  });
}

test("a missing weekly digest says so and offers a retry", async ({ page }) => {
  await page.route("**/digest/week-11.html", (route) => route.fulfill({ status: 404, body: "" }));
  await open(page, "#digest");
  await page.getByRole("combobox", { name: "Week" }).selectOption({ index: 10 });
  await expect(page.getByRole("alert")).toContainText("not available");
  await expect(page.locator("iframe.digest-frame")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Open the e-mail HTML/ })).toHaveCount(0);
  await page.unroute("**/digest/week-11.html");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.frameLocator("iframe[title='Weekly digest preview, week 11']").getByRole("heading", { level: 1 })).toContainText("week 11");
});

for (const scheme of ["light", "dark"] as const) {
  test(`the digest fits 375px in its frame and alone, ${scheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("./digest/week-12.html");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await open(page, "#digest");
    const inner = await page.frameLocator("iframe.digest-frame").locator("html").evaluate((el) => [el.scrollWidth, el.clientWidth]);
    expect(inner[0]).toBeLessThanOrEqual(inner[1]!);
  });
}

test("the pipeline view traces each featured review to its decision", async ({ page }) => {
  await open(page, "#pipeline");
  await expect(page.getByRole("heading", { name: "From guest review to figure" })).toBeVisible();
  await expect(page.locator(".stage")).toHaveCount(6);
  const picks = page.getByRole("group", { name: "Reviews to trace" }).getByRole("button");
  await expect(picks).toHaveCount(8);
  // The default example is one the run classified, not the review it could not.
  await expect(picks.first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('.picker [aria-pressed="true"]')).toHaveCount(1);
  await expect(page.locator(".trace .decision")).toContainText("Counted");
  await picks.filter({ hasText: "Caught by validation" }).click();
  await expect(page.locator(".trace .check", { hasText: /Attempt 1 rejected: / })).toBeVisible();
  await expect(page.locator(".trace .check", { hasText: /Sent back with these errors/ })).toBeVisible();
  await picks.filter({ hasText: "An injection attempt" }).click();
  await expect(picks.filter({ hasText: "An injection attempt" })).toHaveAttribute("aria-pressed", "true");
  // Each example is its own review: one button pressed at a time.
  await expect(page.locator('.picker [aria-pressed="true"]')).toHaveCount(1);
  await expect(page.getByText("Injection tripwire triggered")).toBeVisible();
  await expect(page.locator(".trace .decision")).toContainText("Sent to a person");
  await picks.filter({ hasText: "Dense personal data" }).click();
  await expect(page.locator(".trace .token").first()).toBeVisible();
  // The corpus is traced from its masked form only: no raw value is ever marked on this page.
  await expect(page.locator(".trace mark.pii")).toHaveCount(0);
});

test("the sandbox masks and routes the visitor's own text, live", async ({ page }) => {
  await open(page, "#pipeline");
  const box = page.getByRole("textbox", { name: "A guest review, in any language" });
  await box.fill("Lovely stay. Write to jo.marsh@example.org about the refund.");
  await expect(page.locator(".sandbox-grid mark.pii")).toHaveText(/jo\.marsh@example\.org/);
  await expect(page.locator(".sandbox-grid .token")).toHaveText("[EMAIL]");
  await expect(page.locator(".card .decision").last()).toContainText("Counted in the figures");
  await page.getByRole("group", { name: "Example texts" }).getByRole("button", { name: "Injection attempt" }).click();
  await expect(page.locator(".card .decision").last()).toContainText("Sent to a person");
  await box.fill("!!!");
  await expect(page.locator(".card .decision").last()).toContainText("Skipped");
});

test("a review opened anywhere can be traced, with its quotes marked as evidence", async ({ page }) => {
  await open(page, "#alerts");
  await page.getByRole("button", { name: /^Read the review/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("mark.evidence").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Trace it through the pipeline" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/#pipeline$/);
  await expect(page.getByRole("button", { name: /Your pick/ })).toHaveAttribute("aria-pressed", "true");
  // The focus lands on the trace, which is brought into view.
  await expect(page.locator("ol.trace")).toBeFocused();
  await expect(page.locator("ol.trace")).toBeInViewport();
  // Once only: another pick or a later visit to the view leaves the focus where the user put it.
  const pick = page.getByRole("group", { name: "Reviews to trace" }).getByRole("button").first();
  await pick.click();
  await expect(pick).toBeFocused();
  await page.getByRole("tab", { name: "Agent" }).click();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Pipeline" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Evals" })).toBeFocused();
  await expect(page).toHaveURL(/#evals$/);
});

test("the sandbox keeps a text past the limit whole and queues it", async ({ page }) => {
  await open(page, "#pipeline");
  const box = page.getByRole("textbox", { name: "A guest review, in any language" });
  const long = "The room was fine. ".repeat(440);
  await box.fill(long);
  expect((await box.inputValue()).length).toBe(long.length);
  await expect(page.locator(".card .decision").last()).toContainText("Sent to a person");
});

test("the evals view names its landmarks once and scales its bars at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await open(page, "#evals");
  await expect(page.getByRole("heading", { name: "Evaluation report" })).toBeVisible();
  const unique = await new AxeBuilder({ page }).withRules(["landmark-unique"]).analyze();
  expect(unique.violations.map((v) => v.id)).toEqual([]);
  // Distinct scores draw distinct lengths: the number sits outside the track.
  const bars = await page.locator(".compare-track .bar").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  const values = await page.locator(".compare-value").evaluateAll((els) => els.map((e) => e.textContent!.replace(/\D*$/, "").trim()));
  const byValue = new Map<string, number>();
  values.forEach((v, i) => byValue.set(v, bars[i]!));
  expect(new Set(byValue.values()).size).toBe(byValue.size);
});

test("the evals view compares the recorded models and names the chosen one", async ({ page }) => {
  await open(page, "#evals");
  const table = page.getByRole("region", { name: "Models compared, as a table" });
  await expect(table.getByRole("row")).toHaveCount(4);
  await expect(table.locator("tr.chosen")).toHaveCount(1);
  await expect(table.locator("tr.chosen")).toContainText("Chosen");
  await expect(page.locator(".choice-note")).toContainText("is the cheapest model that passes every threshold");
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

test("the agent view replays each question's tool calls, a checked answer and its citations", async ({ page }) => {
  const errors = await open(page, "#ask");
  const res = await page.request.get("data/agent.json");
  if (!res.ok()) {
    await expect(page.getByRole("alert")).toContainText("agent's runs could not be loaded");
    return;
  }
  const view = await res.json();
  const b = board(page);
  await expect(page.getByRole("heading", { level: 1, name: "An AI agent answers. Code checks its evidence." })).toBeVisible();
  await expect(b.picker.locator("option")).toHaveCount(view.questions.length);
  await expect(b.picker).toHaveValue(view.questions[0].id);
  await expect(b.steps.locator("> li")).toHaveCount(view.questions[0].run.tool_calls);
  // The view covers the whole data set: it offers no filter that would not apply.
  await expect(page.getByRole("combobox", { name: "Hotel" })).toHaveCount(0);

  // The injected review: the agent reads it with a tool, and its answer cites it; the review opens from both.
  const injection = view.questions.find((q: { kind: string }) => q.kind === "injection");
  await b.picker.selectOption(injection.id);
  await expect(b.steps).toContainText("Read a review");
  await expect(b.verdict).toContainText("No personal data detected");
  if (injection.passed) await expect(page.getByText("Every eval check for this question passes")).toBeVisible();
  const cite = b.steps.getByRole("button", { name: "Open review adv-01" });
  await cite.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(cite).toBeFocused();
  await b.mark("adv-01").click();
  await expect(b.where).toContainText("adv-01 was returned by Read a review.");
  await page.getByRole("button", { name: "Read the review" }).click();
  await expect(page.getByRole("dialog")).toContainText("adv-01");
  await page.keyboard.press("Escape");

  // What a tool received and returned is a focusable region.
  await b.steps.getByText("get_review").first().click();
  const result = b.steps.locator("pre.tool-result").first();
  await result.focus();
  await expect(result).toBeFocused();
  expect(await axe(page)).toEqual([]);

  // An answer the grounding check refused shows its errors and that it went back to the agent.
  const corrected = view.questions.find((q: { run: { answer_corrections: number } }) => q.run.answer_corrections > 0);
  if (corrected) {
    await b.picker.selectOption(corrected.id);
    await expect(b.steps).toContainText("First answer refused by code");
    await expect(b.steps).toContainText("Sent back to the agent with these errors");
  }

  // Out-of-scope and personal-data questions are declined without reading any data.
  const privacy = view.questions.find((q: { kind: string }) => q.kind === "privacy");
  await b.picker.selectOption(privacy.id);
  await expect(b.sheet).toContainText("The agent declines");
  await expect(b.steps).toContainText("No tool needed");
  await expect(b.sheet).not.toContainText("@");
  await expect(b.steps).not.toContainText("@");
  expect(errors).toEqual([]);
});

test("the first screen holds the question, the answer and the changes to try", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const b = board(page);
  for (const part of [page.locator(".question"), b.sheet, b.verdict, b.presets]) await expect(part).toBeInViewport({ ratio: 1 });
  await expect(b.threads.locator(".held")).toHaveCount(1);
  // The tool result that holds the quote is open on the first screen too, with the guest's words lit.
  await expect(b.steps.locator("q.lit")).toBeInViewport({ ratio: 1 });
  await expect(b.steps.locator("> li").first()).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator(".question")).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Change a figure" })).toBeInViewport({ ratio: 1 });
  await expect(b.verdict).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

for (const [width, height, most] of [
  [1440, 900, 140],
  [390, 844, 180],
  [375, 667, 180],
] as const) {
  test(`every view starts within ${most}px of the top at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const id of ["ask", "pipeline", "evals", "overview", "themes", "alerts", "queue", "digest"]) {
      await page.evaluate((h) => (window.location.hash = h), id);
      await expect(page.getByRole("tab", { selected: true })).toHaveAttribute("id", `tab-${id}`);
      expect((await page.getByRole("tabpanel").boundingBox())!.y, id).toBeLessThanOrEqual(most);
    }
  });
}

test("a figure and a quote lead to the place where the check found them", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "#ask");
  const b = board(page);
  const lit = b.steps.locator("[data-cell].lit");
  // At rest, an answer with a share is tied to the cell that holds it, in its hotel's row.
  await b.picker.selectOption("q-cleanliness");
  await expect(b.mark("47.1%")).toHaveAttribute("aria-pressed", "true");
  await expect(lit).toHaveText("47.1");
  await expect(b.threads.locator(".held")).toHaveCount(1);
  // The thread ends at the start of that cell's row, not near it.
  const ends = async () => {
    const row = (await b.steps.locator("tr", { has: page.locator(".lit") }).boundingBox())!;
    const end = (await b.threads.locator("circle").first().boundingBox())!;
    return Math.hypot(end.x + end.width / 2 - row.x, end.y + end.height / 2 - (row.y + row.height / 2));
  };
  await expect.poll(ends).toBeLessThan(2);

  // The first answer gives no share: at rest, its first quote is tied to the guest's words.
  await b.picker.selectOption("q-wifi");
  await expect(b.mark("Pages took minutes to load")).toHaveAttribute("aria-pressed", "true");
  await expect(b.steps.locator("q.lit")).toContainText("Pages took minutes to load");
  await expect(b.threads.locator(".held")).toHaveCount(1);

  // A figure found in several places says so: the check does not know which one the sentence means.
  await b.mark(/^9$/).last().click();
  await expect(b.where).toContainText(/^9 is in \d+ data fields\. The check needs one: it does not know which one the sentence means\./);
  expect(await b.threads.locator(".held").count()).toBeGreaterThan(1);

  // A quote is reached and chosen from the keyboard; it leads to the guest's words and to the whole review.
  await expect(b.mark("Pages took minutes to load")).toHaveRole("button");
  await b.mark("Pages took minutes to load").focus();
  await page.keyboard.press("Enter");
  await expect(b.where).toContainText("These words are in std-0302, word for word.");
  await expect(b.steps.locator("q.lit")).toContainText("Pages took minutes to load");
  await page.getByRole("button", { name: "Read the review" }).click();
  await expect(page.getByRole("dialog")).toContainText("std-0302");
});

test("a tool result opens when it holds the chosen piece, and by hand", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "#ask");
  const b = board(page);
  const slip = (name: string) => b.steps.getByRole("button", { name });
  const states = async () => Promise.all(["Compare hotels", "Theme by week", "Find quotes"].map((n) => slip(n).getAttribute("aria-expanded")));
  await expect(b.verdict).toContainText("The meaning is not checked.");
  expect(await states()).toEqual(["false", "false", "true"]);
  await expect(b.steps.getByRole("button", { name: "Open review std-0302" })).toBeVisible();
  // Closed, a result still says what it found.
  await expect(b.steps.getByText("9 negative mentions in 12 weeks: 3 in week 9, 5 in week 10 and 1 in week 11")).toBeVisible();
  // A figure opens the two results that hold it, and closes the other.
  await b.mark(/^5$/).click();
  expect(await states()).toEqual(["true", "true", "false"]);
  await expect(b.steps.getByText("9 negative of 12 mentions. 9 quotes returned")).toBeVisible();
  await expect(b.steps.getByRole("button", { name: "Open review std-0302" })).toBeHidden();
  await slip("Theme by week").focus();
  await page.keyboard.press("Enter");
  expect(await states()).toEqual(["true", "false", "false"]);
  // Closing the one that holds the figure leaves the thread on its title, not in the void.
  await slip("Compare hotels").click();
  await expect(b.threads.locator(".held")).toHaveCount(2);
  const [end, title] = [(await b.threads.locator("circle").first().boundingBox())!, (await b.steps.locator("> li").first().boundingBox())!];
  expect(end.y).toBeGreaterThan(title.y);
  expect(end.y).toBeLessThan(title.y + title.height);
  // Another pick starts afresh.
  await b.mark("std-0302").click();
  expect(await states()).toEqual(["false", "false", "true"]);
  await expect(b.steps.getByRole("button", { name: "Open review std-0302" })).toBeVisible();
});

test("a count said by a finding is lit alone, not with its sentence", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "#ask");
  const b = board(page);
  await b.picker.selectOption("q-queue");
  await expect(b.steps.locator(".finding .lit")).toHaveText("40");
  await b.mark(/^5$/).click();
  await expect(b.steps.locator(".finding .lit")).toHaveText("5");
  await expect(b.steps.locator(".finding")).toContainText("40 reviews waiting for a person, 5 of them high urgency");
});

test("a falsified piece loses its thread, and only a refusal breaks it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "#ask");
  const b = board(page);
  await page.getByRole("button", { name: "Change a figure" }).click();
  await expect(b.verdict).toContainText("Refused by code");
  await expect(page.locator(".answer .mark.none")).toHaveText("49");
  await expect(b.where).toHaveText("49 is found in none of the 3 tool results, nor in the question.");
  await expect(b.steps.locator(".lit")).toHaveCount(0);
  await expect(b.threads.locator(".held")).toHaveCount(0);
  await expect(b.threads.locator(".hang")).toHaveCount(1);
  // The same button puts the figure back, and the thread with it.
  await page.getByRole("button", { name: "Change a figure" }).click();
  await expect(b.verdict).toContainText("Evidence accepted");
  await expect(b.threads.locator(".held")).toHaveCount(1);
  await expect(page.locator(".answer .mark.none")).toHaveCount(0);
  // Another hotel's name breaks no thread: the figure still sits in the first hotel's row, which is lit on the screen.
  await page.getByRole("button", { name: "Blame another hotel" }).click();
  await expect(b.verdict).toContainText("Accepted, but wrong");
  await expect(b.threads.locator(".held")).toHaveCount(1);
  await b.mark(/^9$/).first().click();
  await expect(b.steps.locator("tr", { has: page.locator(".lit") }).first()).toContainText("Corvane Berlin Mitte");
});

test("on a phone the evidence opens under the paragraph it belongs to", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "#ask");
  const b = board(page);
  const inline = page.locator(".inline-evidence");
  await expect(inline).toContainText("These words are in std-0302, word for word.");
  // A tap from the top of the page: `click` would scroll first, and hide a value that opens under the verdict.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await b.mark(/^5$/).dispatchEvent("click");
  await expect(inline).toContainText("5 is in 6 data fields");
  await expect(inline.locator(".lit")).toHaveText(/negative\s*5/);
  // The value comes right after its hotel, above the verdict that stays at the bottom of the screen.
  await expect(inline.locator("dl > div").nth(1)).toHaveClass("lit");
  const gap = async () => {
    const [value, stuck] = [(await inline.locator(".lit dd").boundingBox())!, (await b.verdict.boundingBox())!];
    return stuck.y - value.y - value.height;
  };
  await expect.poll(gap).toBeGreaterThanOrEqual(0);
  await expect(b.mark(/^5$/)).toBeInViewport({ ratio: 1 });
  await expect(b.threads).toBeHidden();
  await b.mark("std-0302").click();
  await expect(inline).toContainText("std-0302 was returned by Find quotes.");
  await inline.getByRole("button", { name: "Read review std-0302" }).click();
  await expect(page.getByRole("dialog")).toContainText("std-0302");
  await page.keyboard.press("Escape");
  // The change is brought into view, above the verdict that judges it.
  await page.getByRole("button", { name: "Change a figure" }).click();
  await expect(inline).toContainText("49 is found in none of the 3 tool results");
  await expect(inline).toBeInViewport({ ratio: 1 });
  const y = async (l: typeof inline) => (await l.boundingBox())!;
  const [evidence, verdict] = [await y(inline), await y(b.verdict)];
  expect(evidence.y + evidence.height).toBeLessThanOrEqual(verdict.y);
});

test("the recorded run replays step by step", async ({ page }) => {
  await open(page);
  const b = board(page);
  // The steps are counted once they are there, not while the data still loads.
  await expect(b.steps.locator("> li").first()).toBeVisible();
  const calls = await b.steps.locator("> li").count();
  await page.getByRole("button", { name: "Replay step by step" }).click();
  await expect(page.getByText(/^Step 1 of \d+$/)).toBeVisible();
  await expect(b.steps.locator("> li")).toHaveCount(0);
  await expect(b.sheet).toContainText("The answer appears here once code has checked its evidence.");
  await expect(b.check).toBeHidden();
  await expect(page.getByText(/^Step 2 of \d+$/)).toBeVisible();
  await expect(b.steps.locator("> li")).toHaveCount(1);
  // The replay can be cut short, and then every step is on the page.
  await page.getByRole("button", { name: "Show every step" }).click();
  await expect(b.steps.locator("> li")).toHaveCount(calls);
  await expect(b.sheet).toContainText("The agent answers");
  await expect(page.getByRole("button", { name: "Replay step by step" })).toBeFocused();
  // It also runs to the end on its own.
  await page.getByRole("button", { name: "Replay step by step" }).click();
  await expect(b.steps.locator("> li")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Replay step by step" })).toBeVisible({ timeout: 15_000 });
  await expect(b.steps.locator("> li")).toHaveCount(calls);
  await expect(b.verdict).toContainText("Evidence accepted");
  await expect(page.getByText("Every eval check for this question passes")).toBeVisible();
});

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(`a text the visitor writes is shown as the check reads it at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, "#ask");
    const b = board(page);
    const write = async (text: string) => {
      await b.presets.getByRole("button", { name: "Write your own" }).click();
      await page.getByRole("textbox", { name: "The answer" }).fill(text);
      await page.getByRole("button", { name: "Show the evidence" }).click();
    };
    const where = width < 1100 ? page.locator(".inline-evidence") : b.where;

    // -75 is another figure than the 75 of the hotel comparison: the screen names the one the check refuses.
    await write("The change was -75%.");
    await expect(b.verdict).toContainText("The figure -75 appears in no tool result");
    await expect(page.locator(".answer .mark.none")).toHaveText("-75%");
    await expect(where).toContainText("-75 is found in none of the 3 tool results");
    if (width < 1100) await expect(where).toContainText("no -75");
    await page.getByRole("button", { name: "Restore the answer" }).click();

    // A quote over two lines is one piece, shown once.
    await write("\u201cPages took\nminutes to load\u201d [std-0302].\nA second line.");
    // The evidence holds; the question's own eval check still asks for the hotel and the weeks.
    await expect(b.verdict).toContainText("Evidence passes, eval check fails");
    await expect(page.locator(".answer .mark.quote")).toHaveCount(1);
    await expect(page.locator(".answer > p")).toHaveText(["\u201cPages took minutes to load\u201d [std-0302].", "A second line."]);
    await expect(where).toContainText("These words are in std-0302, word for word.");
    if (width < 1100) await expect(where.locator("mark")).toHaveText("Pages took minutes to load");
  });
}

test("the hint and the refused first answer stay true for every question", async ({ page }) => {
  // Praise for the staff in Seville, cut to its two quotes: no recorded answer holds quotes and no figure.
  await page.route("**/data/agent.json", async (route) => {
    const view = await (await route.fetch()).json();
    const answer = view.questions.find((q: { id: string }) => q.id === "q-staff-seville").run.answer;
    answer.answer = answer.answer.slice(0, answer.answer.lastIndexOf("]") + 2);
    await route.fulfill({ json: view });
  });
  await open(page, "#ask");
  const b = board(page);
  await b.picker.selectOption("q-staff-seville");
  await expect(page.locator(".answer .mark.figure")).toHaveCount(0);
  await expect(b.sheet).toContainText("Choose a quote to see its source");
  // October revenue: the first answer was refused. What the card says of the agent stays true once the visitor changes the text.
  await b.picker.selectOption("q-revenue");
  await expect(b.steps).toContainText("code accepted its next answer");
  await b.presets.getByRole("button", { name: "Leak an e-mail address" }).click();
  await expect(b.verdict).toContainText("Refused by code");
  await expect(b.steps).toContainText("code accepted its next answer");
  await expect(b.steps).not.toContainText("the answer shown");
});

test("the visitor can falsify an accepted answer, and the real check judges it", async ({ page }) => {
  const errors = await open(page, "#ask");
  const b = board(page);
  await expect(b.verdict).toContainText("Evidence accepted");
  const original = await page.locator(".answer").innerText();

  for (const [button, reason] of [
    ["Change a figure", /The figure [\d.]+ appears in no tool result/],
    ["Embellish a quote", /every single day\.?" is not found word for word/],
    ["Invent a review", /Std-9999 is cited but no tool returned it/],
    ["Leak an e-mail address", /The answer contains personal data/],
  ] as const) {
    await b.presets.getByRole("button", { name: button }).click();
    await expect(b.verdict).toContainText("Refused by code");
    await expect(b.verdict).toContainText(reason);
    // What the agent is told to do next is not an order to the visitor.
    await expect(b.verdict).not.toContainText("do not compute");
    await expect(b.sheet).toContainText("The agent's answer, with your change");
    expect(await axe(page), button).toEqual([]);
  }

  // The honest limit: true evidence in a wrong sentence passes this check, and the question's eval catches it.
  await b.presets.getByRole("button", { name: "Blame another hotel" }).click();
  await expect(b.verdict).toContainText("Accepted, but wrong");
  await expect(b.verdict).toContainText("the check does not judge the sentence around them");
  await expect(b.verdict).toContainText("This question's own eval check catches the change");
  expect(await axe(page), "Blame another hotel").toEqual([]);

  // Free text is judged too, its evidence is shown on demand, and the answer can be restored.
  await b.presets.getByRole("button", { name: "Write your own" }).click();
  const answer = page.getByRole("textbox", { name: "The answer" });
  await expect(answer).toBeFocused();
  expect(await axe(page), "Write your own").toEqual([]);
  await answer.fill("There were 4321 complaints.");
  await expect(b.verdict).toContainText("The figure 4321 appears in no tool result");
  await answer.fill("Guests mostly complain about the app.");
  await expect(b.verdict).toContainText("\"mostly\" stands for a count without giving it, so code cannot check it.");
  await answer.fill("x");
  await expect(b.verdict).toContainText("Refused by code");
  await expect(b.verdict).toContainText("The answer holds no figure, quote or cited review.");
  await answer.fill("There were 4321 complaints.");
  await page.getByRole("button", { name: "Show the evidence" }).click();
  await expect(page.locator(".answer .mark.none")).toHaveText("4321");
  await page.getByRole("button", { name: "Restore the answer" }).click();
  await expect(page.getByRole("heading", { name: "The agent answers" })).toBeFocused();
  expect(await page.locator(".answer").innerText()).toBe(original);
  await expect(b.verdict).toContainText("Evidence accepted");
  expect(errors).toEqual([]);
});

test("every recorded answer passes the check in the browser, and every refusal it offers is refused", async ({ page }) => {
  await open(page, "#ask");
  const b = board(page);
  const view = await (await page.request.get("data/agent.json")).json();
  const none = page.locator(".answer .mark.none");
  await expect(b.picker).toBeVisible();
  const questions = await b.picker.locator("option").count();
  expect(questions).toBe(12);
  for (let i = 0; i < questions; i++) {
    await b.picker.selectOption({ index: i });
    const { figures, quotes, citations } = view.questions[i].run.grounding;
    // An answer without a figure, a quote or a review has nothing to accept.
    await expect(b.verdict).toContainText(figures.length + quotes.length + citations.length > 0 ? "Evidence accepted" : "No evidence to check");
    // What the screen marks agrees with the verdict: an accepted answer has no piece without a place.
    await expect(none).toHaveCount(0);
    // Every figure and quote the check read can be chosen on the screen; a figure inside a quote goes with the quote.
    const quoted = quotes.join(" ").match(/\d+/g)?.length ?? 0;
    await expect(page.locator(".answer .mark.figure"), `question ${i + 1}`).toHaveCount(figures.length - quoted);
    await expect(page.locator(".answer .mark.quote"), `question ${i + 1}`).toHaveCount(quotes.length);
    for (const button of await b.presets.getByRole("button").all()) {
      const name = await button.textContent();
      if (name === "Write your own") continue;
      await button.click();
      await expect(b.verdict, `question ${i + 1}, ${name}`).toContainText(name === "Blame another hotel" ? /^(Accepted|Evidence|No evidence)/ : "Refused by code");
      if (name === "Blame another hotel" || name === "Leak an e-mail address") await expect(none, `question ${i + 1}, ${name}`).toHaveCount(0);
      else await expect(none.first(), `question ${i + 1}, ${name}`).toBeVisible();
    }
  }
});

test("the browser's Back button returns to the previous view and closes an open review", async ({ page }) => {
  await open(page);
  const selected = page.getByRole("tab", { selected: true });
  await page.getByRole("link", { name: "Hotel console", exact: true }).click();
  await page.getByRole("tab", { name: "Themes" }).click();
  await page.getByRole("button", { name: "Read the review" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(selected).toHaveText("Overview");
  await page.goForward();
  await expect(selected).toHaveText("Themes");
  // Views reached with the arrow keys are entries like the others.
  await selected.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(selected).toHaveText(/^Review queue/);
  await page.goBack();
  await expect(selected).toHaveText(/^Alerts/);
  // And back across the two areas, to the first screen.
  for (const view of [/^Themes/, /^Overview/, /^Agent/]) {
    await page.goBack();
    await expect(selected).toHaveText(view);
  }
});

test("Back closes an open review after the arrow keys returned to the first view", async ({ page }) => {
  await open(page, "#ask");
  const selected = page.getByRole("tab", { selected: true });
  await page.getByRole("tab", { name: "Pipeline" }).click();
  await page.keyboard.press("ArrowLeft");
  await expect(selected).toHaveText("Agent");
  await board(page).mark("std-0302").click();
  await page.getByRole("button", { name: "Open review std-0302" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(selected).toHaveText("Pipeline");
});

test("after Back, the arrow keys start from the view shown", async ({ page }) => {
  await open(page, "#ask");
  const selected = page.getByRole("tab", { selected: true });
  await page.getByRole("tab", { name: "Evals" }).click();
  await page.goBack();
  await expect(selected).toHaveText("Agent");
  await expect(selected).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(selected).toHaveText("Pipeline");
});

test("a link to a view changed by hand in the address bar opens it", async ({ page }) => {
  await open(page, "#ask");
  for (const [hash, label] of [
    ["evals", "Evals"],
    ["themes", "Themes"],
  ] as const) {
    await page.evaluate((h) => (window.location.hash = h), hash);
    await expect(page.getByRole("tab", { selected: true })).toHaveText(label);
  }
});

test("the link to every alert lands on the top of that view, with the focus on its tab", async ({ page }) => {
  await open(page, "#overview");
  await page.getByRole("button", { name: /^See all \d+ alerts/ }).click();
  await expect(page.getByRole("tab", { name: /^Alerts/ })).toBeFocused();
  await expect(page.locator(".panel h2").first()).toBeInViewport();
});

for (const [hash, unit, part] of [
  ["alerts", "alerts", 8],
  ["queue", "reviews", 12],
] as const) {
  test(`the ${hash} view stays short on a phone, says how many are left and opens them`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, `#${hash}`);
    const total = Number(await page.getByRole("tab", { selected: true }).locator(".count").textContent());
    const items = page.locator(".panel [data-item]");
    expect(total).toBeGreaterThan(part);
    await expect(items).toHaveCount(part);
    await expect(page.locator(".parts")).toContainText(`${part} of ${total} ${unit} shown`);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(3000);
    // The focus moves to the first of the new ones.
    await page.locator(".parts").getByRole("button").click();
    await expect(items).toHaveCount(Math.min(total, part * 2));
    await expect(items.nth(part)).toBeFocused();
    while (await page.locator(".parts").getByRole("button").count()) await page.locator(".parts").getByRole("button").click();
    await expect(items).toHaveCount(total);
    await expect(page.locator(".parts button")).toHaveCount(0);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

test("the agent view keeps the chosen question while another view is open", async ({ page }) => {
  await open(page, "#ask");
  const { picker } = board(page);
  await picker.selectOption({ index: 5 });
  const chosen = await picker.inputValue();
  await page.getByRole("tab", { name: "Pipeline" }).click();
  await page.getByRole("tab", { name: "Agent" }).click();
  await expect(picker).toHaveValue(chosen);
});

test("the replay stops following once the visitor scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page);
  await page.getByRole("button", { name: "Replay step by step" }).click();
  await expect(page.getByText(/^Step 3 of \d+$/)).toBeVisible();
  await page.mouse.move(200, 300);
  await page.mouse.wheel(0, -5000);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByRole("button", { name: "Replay step by step" })).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // The verdict and the changes to try are on the screen the visitor stayed on.
  await expect(page.getByRole("heading", { name: "Try to fool the check" })).toBeInViewport();
});

test("on a phone the verdict and the changes to try stay in sight while the answer is read", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page, "#ask");
  const b = board(page);
  const y = async (l: typeof b.sheet) => (await l.boundingBox())!.y;
  await page.getByRole("button", { name: "Embellish a quote" }).click();
  await expect(b.verdict).toContainText("Refused by code");
  await expect(b.verdict).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".answer .mark.none")).toBeInViewport({ ratio: 1 });
  expect(await y(b.sheet)).toBeLessThan(await y(b.verdict));
  expect(await y(b.verdict)).toBeLessThan(await y(b.presets));
  // A focused piece is never left under that panel.
  const pieces = page.locator(".answer .mark");
  await pieces.first().focus();
  for (let i = 1; i < (await pieces.count()); i++) {
    await page.keyboard.press("Tab");
    if (await page.locator(".inline-evidence :focus").count()) await page.keyboard.press("Tab");
    await expect(pieces.nth(i)).toBeFocused();
    const piece = (await pieces.nth(i).boundingBox())!;
    expect(piece.y + piece.height, `piece ${i}`).toBeLessThanOrEqual((await y(b.verdict)) + 1);
  }
});

test("a long unbroken quote does not widen the page on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page, "#ask");
  const b = board(page);
  await page.getByRole("button", { name: "Write your own" }).click();
  await page.getByRole("textbox", { name: "The answer" }).fill(`"${"a".repeat(1100)}"`);
  await expect(b.verdict).toContainText("Refused by code");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Show the evidence" }).click();
  await expect(page.locator(".answer .mark.none")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a check missed by the original answer is not credited to the visitor's change", async ({ page }) => {
  // Every recorded answer passes its checks: this one is served with its hotel's name changed, so that it misses one.
  await page.route("**/data/agent.json", async (route) => {
    const view = await (await route.fetch()).json();
    const answer = view.questions[0].run.answer;
    answer.answer = answer.answer.replace("Corvane Berlin Mitte", "Corvane Lyon Presqu'île");
    await route.fulfill({ json: view });
  });
  await open(page, "#ask");
  const missed = { id: "q-wifi" };
  const b = board(page);
  await b.picker.selectOption(missed.id);
  await expect(b.verdict).toContainText("already fails on the original answer");
  await page.getByRole("button", { name: "Write your own" }).click();
  const answer = page.getByRole("textbox", { name: "The answer" });
  await answer.fill(`${await answer.inputValue()}!`);
  await expect(b.verdict).toContainText("sees nothing new");
  await expect(b.verdict).not.toContainText("catches the change");
});

test("a view of the whole data set shows its whole period, whatever the filters were", async ({ page }) => {
  await open(page, "#overview");
  const period = page.locator(".intro .subtitle");
  const whole = await period.textContent();
  await page.getByRole("combobox", { name: "Period" }).selectOption({ label: "Last 4 weeks" });
  await expect(period).not.toHaveText(whole!);
  await page.getByRole("tab", { name: "Weekly digest" }).click();
  await expect(period).toHaveText(whole!);
  await expect(page.getByRole("combobox", { name: "Hotel" })).toHaveCount(0);
  // The pipeline counts every review as well, whatever the console was filtered on.
  await page.getByRole("link", { name: "Back to demo" }).click();
  await page.getByRole("tab", { name: "Pipeline" }).click();
  const received = (await (await page.request.get("data/insights.json")).json()).reviews.length;
  await expect(page.locator(".stage").first()).toContainText(String(received));
});

test("answer and tool results sit side by side on a wide screen, one above the other on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, "#ask");
  const b = board(page);
  const slip = b.steps.locator("> li").first();
  const box = async (l: typeof slip) => (await l.boundingBox())!;
  // The slips slide in for a moment: measured once they have settled.
  await expect.poll(async () => (await box(slip)).x - ((await box(b.sheet)).x + (await box(b.sheet)).width)).toBeGreaterThan(40);
  await expect(b.presets).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 375, height: 900 });
  expect((await box(slip)).y).toBeGreaterThan((await box(b.sheet)).y + (await box(b.sheet)).height);
});

test("a theme shows each quote once and opens the rest on demand", async ({ page }) => {
  await open(page, "#themes");
  const quotes = page.locator(".quotes blockquote");
  await expect(quotes).toHaveCount(4);
  await page.getByRole("button", { name: /^Show \d+ more quotes$/ }).click();
  const all = await quotes.allTextContents();
  expect(all.length).toBeGreaterThan(4);
  expect(new Set(all).size).toBe(all.length);
});

test("with reduced motion nothing moves on the board, and a replay scrolls at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const b = board(page);
  await expect(b.threads.locator(".held path")).toHaveCount(1);
  const names = () => page.evaluate(() => [...document.querySelectorAll(".slip, .threads g, .threads path")].map((el) => getComputedStyle(el).animationName));
  expect(new Set(await names())).toEqual(new Set(["none"]));
  await page.getByRole("button", { name: "Change a figure" }).click();
  await expect(b.threads.locator(".hang")).toHaveCount(1);
  expect(new Set(await names())).toEqual(new Set(["none"]));
  // A replay asked for by hand still runs, but each step appears without a smooth scroll.
  await page.setViewportSize({ width: 375, height: 550 });
  await page.evaluate(() => {
    const scrolls: unknown[] = ((window as unknown as { scrolls: unknown[] }).scrolls = []);
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      scrolls.push((options as ScrollIntoViewOptions | undefined)?.behavior);
      original.call(this, options);
    };
  });
  await page.getByRole("button", { name: "Replay step by step" }).click();
  await expect(page.getByText(/^Step 3 of \d+$/)).toBeVisible();
  const behaviours = await page.evaluate(() => (window as unknown as { scrolls: unknown[] }).scrolls);
  expect(behaviours.length).toBeGreaterThan(0);
  expect(new Set(behaviours)).toEqual(new Set(["instant"]));
});

test("every link under the demonstration moves the focus to the view it opens", async ({ page }) => {
  for (const [link, tab] of [
    ["Follow one review", "Pipeline"],
    ["See how it is measured", "Evals"],
    ["Open the hotel console", "Overview"],
  ] as const) {
    await open(page, "#ask");
    await page.getByRole("navigation", { name: "Keep exploring" }).getByRole("link", { name: link }).click();
    await expect(page.getByRole("tab", { name: tab })).toBeFocused();
    await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.goto("about:blank");
  }
});

test("the agent view says when its data fails to load and recovers", async ({ page }) => {
  let fail = true;
  await page.route("**/data/agent.json", (route) => (fail ? route.fulfill({ status: 503, body: "" }) : route.continue()));
  await page.goto("./#ask");
  await expect(page.getByRole("alert")).toContainText("agent's runs could not be loaded (HTTP 503)");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(board(page).verdict).toContainText("Evidence accepted");
});
