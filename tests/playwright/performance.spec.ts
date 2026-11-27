/// <reference types="node" />
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { basename, resolve } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { expectedProfile, openOfflineEditor, openSource, repoRoot } from "./helper_editor";
import { loadStressCases, stressReady, validateStress } from "./helper_performance_stress";
import { instrumentPerformance, renderTiming, startupTiming } from "./helper_performance_timing";
import { exerciseOrdering } from "./helper_widgets";

const seed = 1234;
const routine = [
  { id: "multiple_choice.pgml", path: "src/examples/multiple_choice.pgml" },
  { id: "generated_widgets.pg", path: "tests/fixtures/generated_widgets.pg" },
];
const targetsMs = { feedback: 100, routinePreview: 1_000, recoveryReview: 10_000 };

function summary(samples: number[]): { median: number; slowest: number } {
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    median: (sorted[middle]! + sorted[Math.floor((sorted.length - 1) / 2)]!) / 2,
    slowest: sorted[sorted.length - 1]!,
  };
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
}

test("measure editor startup and offline render performance", async ({
  baseURL,
  browserName,
  launchOptions,
}, testInfo) => {
  test.skip(process.env["PG_PERFORMANCE"] !== "1", "Set PG_PERFORMANCE=1 to run the benchmark.");
  test.setTimeout(10 * 60_000);
  if (!baseURL) throw new Error("The benchmark requires the local Pages URL.");
  if (browserName !== "chromium") throw new Error("Run the benchmark with Chromium.");
  const profile = await expectedProfile();
  if (profile.id !== "libretexts-adapt") throw new Error("Build the default PG profile first.");

  const local = await Promise.all(
    routine.map(async (fixture) => {
      const file = resolve(repoRoot, fixture.path);
      const sha256 = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
      return { ...fixture, file, sha256 };
    }),
  );
  const stress = await loadStressCases();
  const sources = {
    renderer: {
      revision: git(repoRoot, "rev-parse", "HEAD"),
      workingTreeChanges: Boolean(git(repoRoot, "status", "--porcelain")),
    },
    corpus: {
      revision: git(stress.root, "rev-parse", "HEAD"),
    },
  };
  const sessions: Array<{ group: string; session: number; readyMs: number; fcpMs: number }> = [];
  const renders: Array<
    Awaited<ReturnType<typeof renderTiming>> & {
      fixture: string;
      session: number;
      attempt: number;
    }
  > = [];
  let browserVersion = "";
  const run = async (
    group: string,
    cases: typeof local,
    count: number,
    attempts: number,
  ): Promise<void> => {
    for (let session = 1; session <= count; session++) {
      await test.step(`${group}, session ${session}`, async () => {
        const browser = await chromium.launch({ ...launchOptions, headless: true });
        try {
          browserVersion = browser.version();
          const context = await browser.newContext({ serviceWorkers: "block" });
          const page = await context.newPage();
          const errors: string[] = [];
          page.on("pageerror", (error) => errors.push(error.message));
          page.on("console", (message) => {
            if (
              message.type() === "error" &&
              /content security policy|ERR_INTERNET_DISCONNECTED/iu.test(message.text())
            )
              errors.push(message.text());
          });
          await instrumentPerformance(page, stressReady);
          const network = await openOfflineEditor(page, baseURL);
          sessions.push({ group, session, ...(await startupTiming(page)) });
          await expect(page.locator("#status")).toHaveAttribute("data-pg-release", profile.release);
          await page.getByRole("spinbutton", { name: "Seed" }).fill(String(seed));

          for (const { id, file } of cases) {
            await test.step(basename(file), async () => {
              if (id !== "multiple_choice.pgml") await openSource(page, file);
              await expect(page.locator("#filename")).toHaveText(basename(file));
              for (let attempt = 1; attempt <= attempts; attempt++) {
                const timing = await renderTiming(page, id);
                renders.push({ fixture: id, session, attempt, ...timing });
              }
              if (id === "generated_widgets.pg") await exerciseOrdering(page, true);
              if (group === "stress") await validateStress(page, id);
              expect(network, "The preview must render with no network requests").toEqual([]);
              expect(errors, "The editor and preview must run without browser errors").toEqual([]);
            });
          }
        } finally {
          await browser.close();
        }
      });
    }
  };

  for (const fixture of local) await run(fixture.id, [fixture], 5, 3);
  await run("stress", stress.cases, 3, 2);

  const fixtures = [...local, ...stress.cases].map(({ id, path, sha256 }) => {
    const samples = renders.filter(({ fixture }) => fixture === id);
    const timings = (
      group: typeof samples,
    ): Record<keyof Awaited<ReturnType<typeof renderTiming>>, ReturnType<typeof summary>> => ({
      feedbackMs: summary(group.map(({ feedbackMs }) => feedbackMs)),
      previewMs: summary(group.map(({ previewMs }) => previewMs)),
      contentMs: summary(group.map(({ contentMs }) => contentMs)),
    });
    return {
      id,
      path,
      sha256,
      samples,
      first: timings(samples.filter(({ attempt }) => attempt === 1)),
      repeat: timings(samples.filter(({ attempt }) => attempt > 1)),
    };
  });
  const advisory = {
    feedbackOver100Ms: renders.filter(({ feedbackMs }) => feedbackMs > targetsMs.feedback),
    routinePreviewOver1s: renders.filter(
      ({ fixture, previewMs }) =>
        routine.some(({ id }) => id === fixture) && previewMs > targetsMs.routinePreview,
    ),
    contentAtOrOver10s: renders.filter(({ contentMs }) => contentMs >= targetsMs.recoveryReview),
  };
  const report = {
    recordedAt: new Date().toISOString(),
    sources,
    pg: { id: profile.id, release: profile.release, revision: profile.revision },
    browser: {
      name: browserName,
      version: browserVersion,
      headless: true,
      singleProcess: launchOptions.args?.includes("--single-process") ?? false,
    },
    host: {
      platform: platform(),
      release: release(),
      arch: arch(),
      cpu: cpus()[0]?.model,
      logicalCpus: cpus().length,
      memoryBytes: totalmem(),
      node: process.version,
    },
    baseURL,
    seed,
    targetsMs,
    startup: {
      samples: sessions,
      readyMs: summary(sessions.map(({ readyMs }) => readyMs)),
      fcpMs: summary(sessions.map(({ fcpMs }) => fcpMs)),
    },
    fixtures,
    advisory,
  };
  const destination = resolve(repoRoot, "test-results/render-performance.json");
  await mkdir(resolve(repoRoot, "test-results"), { recursive: true });
  await writeFile(destination, JSON.stringify(report, null, 2) + "\n");
  console.log(`Render performance report: ${destination}`);
  console.log(
    `Advisories: ${advisory.feedbackOver100Ms.length} feedback over 100 ms, ` +
      `${advisory.routinePreviewOver1s.length} routine previews over 1 s, ` +
      `${advisory.contentAtOrOver10s.length} content waits at or over 10 s.`,
  );
  await testInfo.attach("render-performance", {
    path: destination,
    contentType: "application/json",
  });
});
