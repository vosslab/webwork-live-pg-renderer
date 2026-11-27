/// <reference types="node" />
// The toolbar and file inputs are defined in src/index.html. Scores come from src/preview.ts.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { RenderExport } from "../../src/protocol";
import {
  expectedProfile,
  finishRender,
  openOfflineEditor,
  preview,
  renderButton,
  repoRoot,
} from "./helper_editor";
import { exerciseOrdering } from "./helper_widgets";

async function downloadRenderResult(page: Page, filename: string): Promise<RenderExport> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download last result JSON", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(filename);
  const path = await download.path();
  if (!path) throw new Error("The render result did not download.");
  return JSON.parse(await readFile(path, "utf8")) as RenderExport;
}

test("opens, edits, renders, checks and downloads a local problem offline", async ({
  baseURL,
  page,
}) => {
  if (!baseURL) throw new Error("The Playwright configuration must provide the Pages project URL.");
  const traffic = await openOfflineEditor(page, baseURL);
  const profile = await expectedProfile();
  await expect(page.locator("#status")).toHaveAttribute("data-pg-release", profile.release);
  const original = await readFile(resolve(repoRoot, "src/examples/multiple_choice.pgml"), "utf8");
  const filename = "local-problem.pgml";
  const choice = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open problem" }).click();
  await (
    await choice
  ).setFiles({ name: filename, mimeType: "text/plain", buffer: Buffer.from(original) });
  await expect(page.locator("#filename")).toHaveText(filename);
  const images = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add images" }).click();
  const dot =
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="3" fill="blue"/></svg>';
  await (
    await images
  ).setFiles({ name: "dot.svg", mimeType: "image/svg+xml", buffer: Buffer.from(dot) });
  await expect(page.locator("#status")).toHaveText(/images added/i);
  const editor = page.getByRole("textbox", { name: "Problem source" });
  const edited = original
    .replace("BEGIN_PGML", 'WARN_MESSAGE("Smoke diagnostic warning");\nBEGIN_PGML')
    .replace(
      "My favorite color is",
      [
        "My favorite color is",
        "",
        "[@ image('dot.svg', width => 8, height => 8, alt => 'Local dot') @]*",
        "",
        "Edited title \u03b2",
      ].join("\n"),
    );
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(edited);
  const confirmation = page.waitForEvent("dialog").then(async (dialog) => {
    expect(dialog.type()).toBe("confirm");
    await dialog.dismiss();
  });
  await Promise.all([
    confirmation,
    page.locator("#problem-file").setInputFiles({
      name: "replace.pg",
      mimeType: "text/plain",
      buffer: Buffer.from(original),
    }),
  ]);
  await expect(page.locator("#filename")).toHaveText(filename);
  await finishRender(page, renderButton(page));
  const pane = preview(page);
  await expect(pane.locator("#problem-body")).toContainText("Edited title \u03b2");
  const frame = page.locator('iframe[title="Problem preview"]');
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  expect(
    await pane.locator("#problem-body").evaluate(() => {
      try {
        return !Reflect.has(window.parent.document, "title");
      } catch (error) {
        return error instanceof DOMException && error.name === "SecurityError";
      }
    }),
  ).toBe(true);
  const image = pane.getByAltText("Local dot", { exact: true });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(8);

  await pane.getByRole("radio", { name: /blue/i }).check();
  await finishRender(page, pane.getByRole("button", { name: "Preview Answers", exact: true }));
  await expect(pane.locator("#answer-results")).toBeVisible();
  await finishRender(page, pane.getByRole("button", { name: "Submit Answers", exact: true }));
  await expect(pane.locator("#problem-score")).toHaveAttribute("data-score", "1");

  const result = await downloadRenderResult(page, "local-problem.render.json");
  expect(result.schemaVersion).toBe(1);
  expect(result.status).toBe("ok");
  expect(result.flags).toMatchObject({ error_flag: 0 });
  expect(result.input).toMatchObject({ filename, action: "submit", seed: 1234 });
  expect(result.engine).toMatchObject({ pgRelease: profile.release });
  expect(result.renderedHTML).toEqual(expect.any(String));
  expect(result.debug.pg_warn).toEqual(
    expect.arrayContaining([expect.stringContaining("Smoke diagnostic warning")]),
  );
  expect(result.score).toBe(1);
  const [answer] = Object.values(result.answers ?? {});
  expect(answer).toMatchObject({ score: 1 });
  expect(answer).not.toHaveProperty("correctAnswer");
  expect(result.assets).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: "/workspace/input/dot.svg",
        base64: Buffer.from(dot).toString("base64"),
      }),
    ]),
  );

  await page.getByLabel("Instructor").check();
  await finishRender(page, renderButton(page));
  const instructorResult = await downloadRenderResult(page, "local-problem.render.json");
  const [instructorAnswer] = Object.values(instructorResult.answers ?? {});
  expect(instructorAnswer).toHaveProperty("correctAnswer");

  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const download = await saving;
  expect(download.suggestedFilename()).toBe(filename);
  const exported = await download.path();
  if (!exported) throw new Error("The edited file did not download.");
  expect(await readFile(exported, "utf8")).toBe(edited);

  const worker = page.workers().find((candidate) => candidate.url().startsWith("blob:"));
  if (!worker) throw new Error("The warmed PG worker is missing.");
  await worker.evaluate(() => {
    setTimeout(() => self.close(), 0);
  });
  await expect.poll(() => page.workers().includes(worker)).toBe(false);
  await renderButton(page).click();
  await expect(page.locator("#status")).toHaveAttribute("data-pg-status", "error", {
    timeout: 24_000,
  });
  await expect(page.getByRole("button", { name: "Download last result JSON" })).toBeDisabled();
  await finishRender(page, renderButton(page));
  await expect(pane.locator("#problem-body")).toContainText("Edited title \u03b2");
  expect(traffic).toEqual([]);
});

test("example picker protects edits and its MA plus MATCH problem grades as a multipart submission", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("The Playwright configuration must provide the Pages project URL.");
  await openOfflineEditor(page, baseURL);
  const source = page.getByRole("textbox", { name: "Problem source" });
  const picker = page.getByLabel("Examples");
  const load = page.getByRole("button", { name: "Load example", exact: true });
  const previous = page.locator('iframe[title="Problem preview"]');
  await finishRender(page, renderButton(page));

  const initialSource = await source.textContent();
  if (initialSource === null) throw new Error("The problem source editor has no value.");
  await source.press("ControlOrMeta+a");
  await page.keyboard.insertText(`${initialSource}\n# unsaved sample-switch check\n`);
  await picker.selectOption({ label: "MA + MATCH: multipart" });
  await Promise.all([page.waitForEvent("dialog").then((dialog) => dialog.dismiss()), load.click()]);
  await expect(source).toContainText("unsaved sample-switch check");

  await Promise.all([page.waitForEvent("dialog").then((dialog) => dialog.accept()), load.click()]);
  await expect(source).toContainText("For each item, select Yes");
  await expect(previous).toHaveAttribute("inert", "");
  await expect(page.getByRole("button", { name: "Download last result JSON" })).toBeDisabled();
  await finishRender(page, renderButton(page));

  const pane = preview(page);
  const yes = pane.getByRole("radio", { name: "Yes", exact: true });
  const no = pane.getByRole("radio", { name: "No", exact: true });
  await yes.nth(0).check();
  await yes.nth(1).check();
  await no.nth(2).check();
  await no.nth(3).check();
  await pane.locator("select").nth(0).selectOption({ label: "nucleus" });
  await pane.locator("select").nth(1).selectOption({ label: "ribosome" });
  await finishRender(page, pane.getByRole("button", { name: "Submit Answers", exact: true }));
  await expect(pane.locator("#problem-score")).toHaveAttribute("data-score", "1");
});

test("renders a generated plot and an ordering control and adapts to a narrow screen", async ({
  baseURL,
  page,
}, testInfo) => {
  if (!baseURL) throw new Error("The Playwright configuration must provide the Pages project URL.");
  const traffic = await openOfflineEditor(page, baseURL);
  const profile = await expectedProfile();
  const fixture = [
    "DOCUMENT();",
    "loadMacros('PGstandard.pl', 'PGML.pl', 'MathObjects.pl', 'PGgraphmacros.pl', 'draggableProof.pl', 'PGcourse.pl');",
    "$graph = init_graph(-2,-2,2,2);",
    "add_functions($graph, 'x for x in [-2,2] using color:blue');",
    "$proof = DraggableProof(['Option 1', 'Option 2', 'Option 3'], [], SourceLabel => 'Options', TargetLabel => 'Rank');",
    "$ordering_html = $proof->Print;",
    "BEGIN_PGML",
    "Review the line and arrange the options.",
    "",
    "[@ image(insertGraph($graph), width => 180, height => 180, alt => 'Generated plot') @]*",
    "",
    "[$ordering_html]*",
    "END_PGML",
    "ANS($proof->cmp);",
    "ENDDOCUMENT();",
    "",
  ].join("\n");
  await page.locator("#problem-file").setInputFiles({
    name: "generated-widgets.pg",
    mimeType: "text/plain",
    buffer: Buffer.from(fixture),
  });
  await expect(page.locator("#filename")).toHaveText("generated-widgets.pg");
  await finishRender(page, renderButton(page));
  const image = preview(page).getByAltText("Generated plot", { exact: true });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
    .toBeGreaterThan(0);
  await exerciseOrdering(page, profile.id === "libretexts-adapt");

  await page.setViewportSize({ width: 1200, height: 820 });
  const divider = page.getByRole("separator", { name: "Resize editor and preview", exact: true });
  const editor = page.getByRole("textbox", { name: "Problem source" });
  await expect(divider).toHaveAttribute("aria-valuenow", "50");
  await page.getByRole("button", { name: "Widen preview" }).click();
  await expect(divider).toHaveAttribute("aria-valuenow", "45");
  await page.getByRole("button", { name: "Widen editor" }).click();
  await expect(divider).toHaveAttribute("aria-valuenow", "50");
  await divider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(divider).toHaveAttribute("aria-valuenow", "45");
  await page.keyboard.press("ArrowRight");
  await expect(divider).toHaveAttribute("aria-valuenow", "50");
  await page.keyboard.press("End");
  const widest = Number(await divider.getAttribute("aria-valuenow"));
  await page.keyboard.press("Home");
  await expect
    .poll(async () => Number(await divider.getAttribute("aria-valuenow")))
    .toBeLessThan(widest);
  await page.keyboard.press("Enter");
  await expect(divider).toHaveAttribute("aria-valuenow", "50");

  const dividerBox = await divider.boundingBox();
  const editorBefore = await editor.boundingBox();
  if (!dividerBox || !editorBefore)
    throw new Error("The divider and editor require visible bounds.");
  await page.mouse.move(dividerBox.x + dividerBox.width / 2, dividerBox.y + dividerBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    dividerBox.x + dividerBox.width / 2 + 120,
    dividerBox.y + dividerBox.height / 2,
    { steps: 3 },
  );
  await page.mouse.up();
  await expect
    .poll(async () => (await editor.boundingBox())?.width ?? 0)
    .toBeGreaterThan(editorBefore.width);
  await divider.focus();
  await page.keyboard.press("Enter");

  for (const width of [1200, 430]) {
    await page.setViewportSize({ width, height: 820 });
    const frame = page.locator('iframe[title="Problem preview"]');
    await expect(editor).toBeVisible();
    await expect(frame).toBeVisible();
    const bounds = await editor.boundingBox();
    const previewBounds = await frame.boundingBox();
    if (!bounds || !previewBounds)
      throw new Error("The editor and preview must have visible bounds.");
    if (width < 500) expect(previewBounds.y).toBeGreaterThan(bounds.y);
    else expect(previewBounds.x).toBeGreaterThan(bounds.x + bounds.width - 5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    const screenshot = testInfo.outputPath(`layout-${width}.png`);
    await page.screenshot({ path: screenshot, fullPage: true, animations: "disabled" });
    await testInfo.attach(`layout-${width}`, { path: screenshot, contentType: "image/png" });
  }
  await expect(divider).toBeHidden();
  await page.setViewportSize({ width: 1200, height: 820 });
  await expect(divider).toBeVisible();
  await page.getByRole("button", { name: "Open problem" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeFocused();

  await page.locator("#problem-file").setInputFiles({
    name: "malformed.pg",
    mimeType: "text/plain",
    buffer: Buffer.from("DOCUMENT(;\n"),
  });
  await expect(page.locator("#filename")).toHaveText("malformed.pg");
  await expect(finishRender(page, renderButton(page))).rejects.toThrow(/PG could not render/i);
  await expect(preview(page).locator("#problem-body")).toContainText("Review the line");
  const errorResult = await downloadRenderResult(page, "malformed.render.json");
  expect(errorResult).toMatchObject({
    schemaVersion: 1,
    status: "pg_error",
    flags: { error_flag: 1 },
    renderedHTML: null,
  });
  expect(errorResult.errors).toEqual(
    expect.arrayContaining([expect.stringMatching(/syntax error/i)]),
  );
  await expect(page).toHaveURL(baseURL);
  expect(traffic).toEqual([]);
});
