import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { renderButton } from "./helper_editor";

interface RenderTiming {
  started: number;
  feedback?: number;
  preview?: number;
  error?: string;
}

interface EditorTiming {
  ready?: number;
  fixture?: string;
  render?: RenderTiming;
}

interface ContentTiming {
  paint?: number;
  error?: string;
}

declare global {
  interface Window {
    pgEditorTiming?: EditorTiming;
    pgContentTiming?: ContentTiming;
  }
}

// Playwright installs this before either the editor or its sandboxed iframe runs.
// Status and frame promotion come from src/main.ts and src/preview.ts.
function installTiming(stressReady: (fixture: string) => boolean): void {
  const now = (): number => performance.timeOrigin + performance.now();
  if (window !== window.top) {
    const content: ContentTiming = {};
    window.pgContentTiming = content;
    window.addEventListener("message", (event: MessageEvent<unknown>) => {
      if (event.source !== window.parent || typeof event.data !== "string") return;
      if (!event.data.startsWith("pg-performance:")) return;
      const fixture = event.data.slice("pg-performance:".length);
      const check = (): void => {
        try {
          const body = document.querySelector("#problem-body");
          const ready =
            fixture === "multiple_choice.pgml"
              ? body?.textContent?.includes("My favorite color is") &&
                body.querySelectorAll('input[type="radio"]:enabled').length === 4
              : fixture === "generated_widgets.pg"
                ? body?.querySelector('img[alt="Generated plot"]') &&
                  body.querySelectorAll(".dd-handle").length === 3 &&
                  body.querySelector('.dd-container[data-bucket-id="1"] .dd-empty')
                : stressReady(fixture);
          if (ready) {
            const images = document.querySelectorAll<HTMLImageElement>("#problem-body img");
            void Promise.all(Array.from(images, (image) => image.decode())).then(
              () => requestAnimationFrame(() => (content.paint = now())),
              (error: unknown) => (content.error = String(error)),
            );
          } else {
            requestAnimationFrame(check);
          }
        } catch (error) {
          content.error = String(error);
        }
      };
      check();
    });
    return;
  }

  const timing: EditorTiming = {};
  window.pgEditorTiming = timing;
  const activePreview = (): Element | null =>
    document.querySelector('iframe[title="Problem preview"]');
  let prior: Element | null = null;
  let status: HTMLElement | null = null;
  const observe = new MutationObserver(() => {
    if (!status) {
      status = document.getElementById("status");
      if (!status) return;
      observe.disconnect();
      observe.observe(status, { attributes: true, attributeFilter: ["data-pg-status"] });
    }
    const phase = status.dataset["pgStatus"];
    if (phase === "ready") timing.ready ??= performance.now();
    const render = timing.render;
    if (!render) return;
    if (phase === "error") {
      render.error = status.textContent ?? "Render failed.";
    } else if (phase === "rendering" && render.feedback === undefined) {
      requestAnimationFrame(() => {
        if (
          status?.dataset["pgStatus"] === "rendering" &&
          status.checkVisibility({ visibilityProperty: true, opacityProperty: true })
        ) {
          render.feedback ??= now();
        }
      });
    } else if (phase === "rendered" && render.preview === undefined) {
      const frame = activePreview();
      if (!frame || frame === prior || prior?.isConnected) return;
      requestAnimationFrame(() => {
        render.preview ??= now();
        render.feedback ??= render.preview;
      });
    }
  });
  observe.observe(document, { childList: true, subtree: true });
  document.addEventListener(
    "click",
    (event) => {
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      if (!event.target.closest("#render-problem")) return;
      prior = activePreview();
      timing.render = { started: performance.timeOrigin + event.timeStamp };
    },
    true,
  );
  document.addEventListener(
    "load",
    (event) => {
      const frame = event.target;
      if (
        timing.fixture &&
        frame instanceof HTMLIFrameElement &&
        frame.classList.contains("problem-preview-candidate")
      ) {
        frame.contentWindow?.postMessage("pg-performance:" + timing.fixture, "*");
      }
    },
    true,
  );
}

export async function instrumentPerformance(
  page: Page,
  ready: (fixture: string) => boolean,
): Promise<void> {
  // Both sources are fixed test functions. No problem source is used to build this script.
  await page.addInitScript({ content: `(${installTiming.toString()})(${ready.toString()});` });
}

export async function startupTiming(page: Page): Promise<{ readyMs: number; fcpMs: number }> {
  const result = await page.waitForFunction(
    () => {
      const readyMs = window.pgEditorTiming?.ready;
      const fcpMs = performance.getEntriesByName("first-contentful-paint", "paint")[0]?.startTime;
      return readyMs !== undefined && fcpMs !== undefined && { readyMs, fcpMs };
    },
    undefined,
    { timeout: 10_000 },
  );
  const startup = await result.jsonValue();
  await result.dispose();
  if (!startup) throw new Error("Startup timings are missing.");
  return startup;
}

export async function renderTiming(
  page: Page,
  fixture: string,
): Promise<{ feedbackMs: number; previewMs: number; contentMs: number }> {
  await page.evaluate((id) => {
    const timing = window.pgEditorTiming;
    if (!timing) throw new Error("The editor timing probe was not installed.");
    timing.fixture = id;
    timing.render = undefined;
  }, fixture);
  await renderButton(page).click();
  const result = await page.waitForFunction(
    () => {
      const sample = window.pgEditorTiming?.render;
      return sample?.error || sample?.preview !== undefined ? sample : null;
    },
    undefined,
    { timeout: 42_000 },
  );
  const render = await result.jsonValue();
  await result.dispose();
  if (render?.error) throw new Error(render.error);
  if (render?.feedback === undefined || render.preview === undefined) {
    throw new Error("The new preview was not timed.");
  }

  const iframe = await page.locator('iframe[title="Problem preview"]').elementHandle();
  const frame = await iframe.contentFrame();
  await iframe.dispose();
  if (!frame) throw new Error("The new preview frame is missing.");
  const readiness = await frame.waitForFunction(
    () => {
      const sample = window.pgContentTiming;
      return sample?.error || sample?.paint !== undefined ? sample : null;
    },
    undefined,
    { timeout: 20_000 },
  );
  const content = await readiness.jsonValue();
  await readiness.dispose();
  if (content?.error) throw new Error(content.error);
  if (content?.paint === undefined) throw new Error("Preview content was not timed.");
  const feedbackMs = render.feedback - render.started;
  const previewMs = render.preview - render.started;
  const contentMs = Math.max(render.preview, content.paint) - render.started;
  expect(feedbackMs, "A paint opportunity must follow the Render click").toBeGreaterThan(0);
  expect(previewMs).toBeGreaterThanOrEqual(feedbackMs);
  return { feedbackMs, previewMs, contentMs };
}
