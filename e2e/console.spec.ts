/// <reference lib="dom" />
// Browser callbacks inside page.evaluate need the DOM types.

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TABS = ["Overview", "Pipeline", "Ask", "Themes", "Alerts", "Review queue", "Weekly digest", "Evals"] as const;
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
  await expect(page.getByRole("tab", { name: "Pipeline" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Pipeline" })).toBeFocused();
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

for (const width of [375, 768] as const) {
  test(`tooltips stay on screen at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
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

for (const tab of ["themes", "alerts", "queue", "digest"] as const) {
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
  // Once only: a filter change or a later visit to the view leaves the focus where the user put it.
  const period = page.getByRole("combobox", { name: "Period" });
  await period.focus();
  await period.selectOption({ index: 1 });
  await expect(period).toBeFocused();
  const overview = page.getByRole("tab", { name: "Overview" });
  await overview.click();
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

test("the ask view replays each question's tool calls, a checked answer and its citations", async ({ page }) => {
  const errors = await open(page, "#ask");
  const res = await page.request.get("data/agent.json");
  if (!res.ok()) {
    await expect(page.getByRole("alert")).toContainText("agent's runs could not be loaded");
    return;
  }
  const view = await res.json();
  await expect(page.getByRole("heading", { name: "Ask the reviews" })).toBeVisible();
  const picker = page.getByLabel(/^Choose a question/);
  await expect(picker.locator("option")).toHaveCount(view.questions.length);
  await expect(picker).toHaveValue(view.questions[0].id);
  // The first trace starts within the first screen, before the other questions.
  const firstStep = page.getByRole("list", { name: "Steps for this question" });
  expect((await firstStep.boundingBox())!.y).toBeLessThan(page.viewportSize()!.height * 1.6);
  // The view covers the whole data set: it states its scope and offers no filter that would not apply.
  await expect(page.getByRole("combobox", { name: "Hotel" })).toHaveCount(0);
  await expect(page.getByText("Scope: all 6 hotels, 12 weeks")).toBeVisible();

  // The injected review: the agent reads it with a tool, and its answer cites it as a button that opens the review.
  const injection = view.questions.find((q: { kind: string }) => q.kind === "injection");
  await picker.selectOption(injection.id);
  const steps = page.getByRole("list", { name: "Steps for this question" });
  await expect(steps).toContainText("Read a review");
  await expect(steps.locator(".check").filter({ hasText: "No personal data" })).toBeVisible();
  if (injection.passed) await expect(steps).toContainText("Every eval check for this question passes");
  const cite = steps.getByRole("button", { name: "Open review adv-01" }).first();
  await cite.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(cite).toBeFocused();

  // What a tool returned is a focusable region.
  await steps.getByText("What the tool returned").first().click();
  const result = steps.locator("pre.tool-result").first();
  await result.focus();
  await expect(result).toBeFocused();
  expect(await axe(page)).toEqual([]);

  // An answer the grounding check refused shows its errors and that it went back to the agent.
  const corrected = view.questions.find((q: { run: { answer_corrections: number } }) => q.run.answer_corrections > 0);
  if (corrected) {
    await picker.selectOption(corrected.id);
    await expect(steps).toContainText("Answer refused by code");
    await expect(steps).toContainText("Sent back to the agent with these errors");
  }

  // Out-of-scope and personal-data questions are declined without reading any data.
  const privacy = view.questions.find((q: { kind: string }) => q.kind === "privacy");
  await picker.selectOption(privacy.id);
  await expect(steps).toContainText("Declined");
  await expect(steps).not.toContainText("@");
  expect(errors).toEqual([]);
});

test("the welcome card opens the ask view and replays the first run step by step", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Watch the agent investigate" }).click();
  await expect(page).toHaveURL(/#ask$/);
  await expect(page.getByRole("tab", { name: "Ask" })).toBeFocused();
  const steps = page.getByRole("list", { name: "Steps for this question" });
  await expect(page.getByText(/^Step 1 of \d+$/)).toBeVisible();
  await expect(steps.locator("> li")).toHaveCount(1);
  // The replay can be cut short, and then every step is on the page.
  await page.getByRole("button", { name: "Show every step" }).click();
  await expect(steps).toContainText("Answer");
  await expect(page.getByRole("button", { name: "Replay step by step" })).toBeFocused();
  // It also runs to the end on its own.
  await page.getByRole("button", { name: "Replay step by step" }).click();
  await expect(steps.locator("> li")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Replay step by step" })).toBeVisible({ timeout: 15_000 });
  await expect(steps).toContainText("Every eval check for this question passes");
});

test("the visitor can falsify an accepted answer, and the real check judges it", async ({ page }) => {
  const errors = await open(page, "#ask");
  const gate = page.getByRole("region", { name: "Try to fool the check" });
  const verdict = gate.getByRole("status");
  const answer = gate.getByRole("textbox", { name: "The answer" });
  await expect(verdict).toContainText("Accepted");
  const original = await answer.inputValue();

  for (const [button, reason] of [
    ["Change a figure", /The figure [\d.]+ appears in no tool result/],
    ["Embellish a quote", /every single day" is not found word for word/],
    ["Invent a review", /Std-9999 is cited but no tool returned it/],
    ["Leak an e-mail address", /The answer contains personal data/],
  ] as const) {
    await gate.getByRole("button", { name: button }).click();
    await expect(verdict).toContainText("Refused by code");
    await expect(verdict).toContainText(reason);
  }
  expect(await axe(page)).toEqual([]);

  // The honest limit: true evidence in a wrong sentence passes this check, and the question's eval catches it.
  await gate.getByRole("button", { name: "Blame another hotel" }).click();
  await expect(verdict).toContainText("Evidence passes, eval check fails");
  await expect(verdict).toContainText("The question's eval check catches the change");

  // Free text is judged too, and the answer can be restored.
  await answer.fill("There were 4321 complaints.");
  await expect(verdict).toContainText("The figure 4321 appears in no tool result");
  await gate.getByRole("button", { name: "Restore the answer" }).click();
  await expect(answer).toHaveValue(original);
  await expect(verdict).toContainText("Accepted");
  expect(errors).toEqual([]);
});

test("every recorded answer passes the check in the browser, and every refusal it offers is refused", async ({ page }) => {
  await open(page, "#ask");
  const picker = page.getByLabel(/^Choose a question/);
  const verdict = page.locator(".gate").getByRole("status");
  for (let i = 0; i < (await picker.locator("option").count()); i++) {
    await picker.selectOption({ index: i });
    await expect(verdict).toContainText("Accepted");
    for (const button of await page.locator(".gate .presets button:not(.reset)").all()) {
      const name = await button.textContent();
      await button.click();
      await expect(verdict, `question ${i + 1}, ${name}`).toContainText(name === "Blame another hotel" ? /^(Accepted|Evidence passes, eval check fails)/ : "Refused by code");
    }
  }
});

test("the browser's Back button returns to the previous view and closes an open review", async ({ page }) => {
  await open(page);
  const selected = page.getByRole("tab", { selected: true });
  await page.getByRole("button", { name: "Watch the agent investigate" }).click();
  await page.getByRole("button", { name: "Show every step" }).click();
  await page.getByRole("button", { name: /^Open review/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(selected).toHaveText("Overview");
  await page.goForward();
  await expect(selected).toHaveText("Ask");
  // Views reached with the arrow keys are entries like the others.
  await selected.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(selected).toHaveText(/^Alerts/);
  await page.goBack();
  await expect(selected).toHaveText("Themes");
});

test("Back closes an open review after the arrow keys returned to the first view", async ({ page }) => {
  await open(page, "#ask");
  const selected = page.getByRole("tab", { selected: true });
  await page.getByRole("tab", { name: "Themes" }).click();
  await page.keyboard.press("ArrowLeft");
  await expect(selected).toHaveText("Ask");
  await page.getByRole("button", { name: /^Open review/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(selected).toHaveText("Themes");
});

test("after Back, the arrow keys start from the view shown", async ({ page }) => {
  await open(page, "#ask");
  const selected = page.getByRole("tab", { selected: true });
  await page.getByRole("tab", { name: "Themes" }).click();
  await page.goBack();
  await expect(selected).toHaveText("Ask");
  await expect(selected).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(selected).toHaveText("Pipeline");
});

test("a link to a view changed by hand in the address bar opens it", async ({ page }) => {
  await open(page, "#ask");
  await page.evaluate(() => {
    window.location.hash = "evals";
  });
  await expect(page.getByRole("tab", { selected: true })).toHaveText("Evals");
});

test("the link to every alert lands on the top of that view, with the focus on its tab", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /^See all \d+ alerts/ }).click();
  await expect(page.getByRole("tab", { name: /^Alerts/ })).toBeFocused();
  await expect(page.locator(".panel h2").first()).toBeInViewport();
});

test("the ask view keeps the chosen question while another view is open", async ({ page }) => {
  await open(page, "#ask");
  const picker = page.getByLabel(/^Choose a question/);
  await picker.selectOption({ index: 5 });
  const chosen = await picker.inputValue();
  await page.getByRole("tab", { name: "Pipeline" }).click();
  await page.getByRole("tab", { name: "Ask" }).click();
  await expect(picker).toHaveValue(chosen);
});

test("the replay stops following once the visitor scrolls, then points to the check", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page);
  await page.getByRole("button", { name: "Watch the agent investigate" }).click();
  await expect(page.getByText(/^Step 3 of \d+$/)).toBeVisible();
  await page.mouse.move(200, 300);
  await page.mouse.wheel(0, -5000);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByRole("button", { name: "Replay step by step" })).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole("button", { name: "Now try to fool this check" }).click();
  const title = page.getByRole("heading", { name: "Try to fool the check" });
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport();
});

test("on a phone the verdict sits between the buttons and the text", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page, "#ask");
  const y = async (selector: string) => (await page.locator(selector).boundingBox())!.y;
  await page.getByRole("button", { name: "Embellish a quote" }).click();
  expect(await y(".gate .presets")).toBeLessThan(await y(".gate .verdict"));
  expect(await y(".gate .verdict")).toBeLessThan(await y(".gate textarea"));
});

test("a long unbroken quote does not widen the page on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page, "#ask");
  const gate = page.getByRole("region", { name: "Try to fool the check" });
  await gate.getByRole("textbox", { name: "The answer" }).fill(`"${"a".repeat(1100)}"`);
  await expect(gate.getByRole("status")).toContainText("Refused by code");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("a check missed by the original answer is not credited to the visitor's change", async ({ page }) => {
  await open(page, "#ask");
  const view = await (await page.request.get("data/agent.json")).json();
  const missed = view.questions.find((q: { passed: boolean }) => !q.passed);
  await page.getByLabel(/^Choose a question/).selectOption(missed.id);
  const gate = page.getByRole("region", { name: "Try to fool the check" });
  await expect(gate.getByRole("status")).toContainText("already fails on the original answer");
  const answer = gate.getByRole("textbox", { name: "The answer" });
  await answer.fill(`${await answer.inputValue()}!`);
  await expect(gate.getByRole("status")).toContainText("sees nothing new");
  await expect(gate.getByRole("status")).not.toContainText("catches the change");
});

test("a view of the whole data set shows its whole period, whatever the filters were", async ({ page }) => {
  await open(page);
  const period = page.locator(".intro .subtitle");
  const whole = await period.textContent();
  await page.getByRole("combobox", { name: "Period" }).selectOption({ label: "Last 4 weeks" });
  await expect(period).not.toHaveText(whole!);
  await page.getByRole("tab", { name: "Ask" }).click();
  await expect(period).toHaveText(whole!);
});

test("steps and answer sit side by side on a wide screen, one above the other on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, "#ask");
  const first = page.locator(".ask-trace > li").first();
  const answer = page.locator(".ask-trace > .ask-answer");
  const box = async (l: typeof first) => (await l.boundingBox())!;
  expect((await box(answer)).x).toBeGreaterThan((await box(first)).x + (await box(first)).width);
  // Both boxes slide in for a moment: measured once they have settled.
  await expect.poll(async () => Math.abs((await box(answer)).y - (await box(first)).y)).toBeLessThan(4);
  await page.setViewportSize({ width: 375, height: 900 });
  expect((await box(answer)).y).toBeGreaterThan((await box(first)).y + (await box(first)).height);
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

test("with reduced motion the welcome card opens the full run at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.getByRole("button", { name: "Watch the agent investigate" }).click();
  await expect(page.getByRole("button", { name: "Replay step by step" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Steps for this question" })).toContainText("Answer");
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

test("every button of the welcome card moves the focus to the view it opens", async ({ page }) => {
  for (const [button, tab] of [
    ["Trace one review", "Pipeline"],
    ["See how it is measured", "Evals"],
  ] as const) {
    await open(page, "#overview");
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByRole("tab", { name: tab })).toBeFocused();
    await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
  }
});

test("the ask view says when its data fails to load and recovers", async ({ page }) => {
  let fail = true;
  await page.route("**/data/agent.json", (route) => (fail ? route.fulfill({ status: 503, body: "" }) : route.continue()));
  await page.goto("./#ask");
  await expect(page.getByRole("alert")).toContainText("agent's runs could not be loaded (HTTP 503)");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Ask the reviews" })).toBeVisible();
});
