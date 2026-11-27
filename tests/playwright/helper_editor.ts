/// <reference types="node" />
import { basename, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect } from "@playwright/test";
import type { FrameLocator, Locator, Page } from "@playwright/test";

export const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
export type AnswerPair = [string, string];

export async function expectedProfile(): Promise<{
  id: "libretexts-adapt" | "pg-2.21";
  release: string;
  revision: string;
}> {
  const path = pathToFileURL(resolve(repoRoot, "devel/pages_runtime/pg_profile.mjs")).href;
  return (await import(path)).profile;
}

export async function openOfflineEditor(page: Page, baseURL: string): Promise<string[]> {
  const context = page.context();
  const attemptedNetwork: string[] = [];
  const expectedBase = new URL(baseURL);
  let offline = false;
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
    if (
      offline ||
      url.origin !== expectedBase.origin ||
      !url.pathname.startsWith(expectedBase.pathname)
    ) {
      attemptedNetwork.push(request.url());
    }
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.protocol !== "http:" && url.protocol !== "https:") return route.continue();
    return !offline &&
      url.origin === expectedBase.origin &&
      url.pathname.startsWith(expectedBase.pathname)
      ? route.continue()
      : route.abort();
  });
  await page.goto(baseURL, { waitUntil: "domcontentloaded" });
  const status = page.locator("#status");
  await expect(status).toHaveAttribute("data-pg-status", /^(?:ready|error)$/u, {
    timeout: 60_000,
  });
  if ((await status.getAttribute("data-pg-status")) === "error") {
    throw new Error((await status.textContent()) ?? "The renderer could not start.");
  }
  offline = true;
  await context.setOffline(true);
  return attemptedNetwork;
}

export function preview(page: Page): FrameLocator {
  return page.frameLocator('iframe[title="Problem preview"]');
}

export const renderButton = (page: Page): Locator =>
  page.getByRole("button", { name: "Render", exact: true });

export async function finishRender(page: Page, action: Locator): Promise<void> {
  const [prior] = await page.locator('iframe[title="Problem preview"]').elementHandles();
  const status = page.locator("#status");
  await action.click();
  try {
    await expect
      .poll(
        async () => {
          const phase = await status.getAttribute("data-pg-status");
          if (phase === "error") return phase;
          if (prior && (await prior.evaluate((frame) => frame.isConnected)))
            return "previous preview";
          return phase;
        },
        {
          message: "The renderer should return a new preview or a diagnostic",
          timeout: 42_000,
        },
      )
      .toMatch(/^(?:rendered|error)$/u);
    if ((await status.getAttribute("data-pg-status")) === "error") {
      throw new Error((await status.textContent()) ?? "The renderer failed.");
    }
  } finally {
    await prior?.dispose();
  }
}

export async function openSource(page: Page, file: string): Promise<void> {
  // This is the same native file input that the Open problem button operates.
  await page.locator("#problem-file").setInputFiles(file);
  await expect(page.locator("#filename")).toHaveText(basename(file));
  await expect(page.getByRole("textbox", { name: "Problem source" })).toBeVisible();
  await expect(renderButton(page)).toBeEnabled();
}

export async function enterAnswers(
  page: Page,
  names: Set<string>,
  entries: AnswerPair[],
): Promise<void> {
  const body = preview(page).locator("#problem-body");
  const grouped = new Map<string, string[]>();
  for (const [name, value] of entries) {
    const values = grouped.get(name) ?? [];
    values.push(value);
    grouped.set(name, values);
  }
  for (const name of names) {
    const values = grouped.get(name) ?? [];
    const controls = body.locator(":is(input,select,textarea)[name=" + JSON.stringify(name) + "]");
    const fields = await controls.evaluateAll((elements) =>
      elements.map((element) => {
        if (element instanceof HTMLInputElement)
          return { kind: element.type, value: element.value };
        return { kind: element.tagName.toLowerCase(), value: "" };
      }),
    );
    expect(
      fields.length,
      "A visible control or widget field is required for " + name,
    ).toBeGreaterThan(0);

    const choices = fields.filter((field) => field.kind === "radio" || field.kind === "checkbox");
    if (choices.length) {
      // A checkbox group's hidden empty sentinel is written by PG itself.
      expect(
        values.filter(Boolean).every((value) => choices.some((choice) => choice.value === value)),
        "Native choice values for " + name,
      ).toBe(true);
      for (const [index, field] of fields.entries()) {
        const control = controls.nth(index);
        if (field.kind === "checkbox") await control.setChecked(values.includes(field.value));
        if (field.kind === "radio" && values.includes(field.value)) await control.check();
        if (field.kind === "radio" && values.length === 0) {
          await control.evaluate((element: HTMLInputElement) => {
            element.checked = false;
          });
        }
      }
      continue;
    }

    for (const [index, field] of fields.entries()) {
      const control = controls.nth(index);
      const value = values[index] ?? "";
      if (field.kind === "select") {
        await control.selectOption(value ? { value } : []);
      } else if (field.kind === "hidden") {
        // Replay native widget values here. Separate interaction checks exercise the widget.
        await control.evaluate((element: HTMLInputElement, answer) => {
          element.value = answer;
        }, value);
      } else {
        await control.fill(value);
      }
    }
  }
}
