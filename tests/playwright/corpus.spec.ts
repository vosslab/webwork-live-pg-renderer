/// <reference types="node" />
// Shell controls are named in src/index.html. The preview contract lives in src/preview.ts.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { expect, test } from "@playwright/test";
import { compareAnswers, compareBody } from "./helper_corpus";
import type { NativeReport } from "./helper_corpus";
import {
  enterAnswers,
  expectedProfile,
  finishRender,
  openOfflineEditor,
  openSource,
  preview,
  renderButton,
  repoRoot,
} from "./helper_editor";
import {
  checkDragHelp,
  checkMoleculeDrawn,
  enterGraphPoint,
  enterOrdering,
  enterProtonationState,
  exerciseEnzyme,
  exerciseJSmol,
} from "./helper_widgets";

const cache = resolve(repoRoot, ".cache/pg-pages");
const problemRoot = resolve(
  process.env["BIOLOGY_PROBLEMS_ROOT"] ?? resolve(repoRoot, "../PROBLEMS/biology-problems"),
);
test("the teaching corpus matches the native PG engine after startup", async ({
  baseURL,
  page,
}, testInfo) => {
  test.skip(process.env["PG_CORPUS"] !== "1", "Set PG_CORPUS=1 with a native reference report.");
  test.setTimeout(18 * 60_000);
  if (!baseURL) throw new Error("The Playwright configuration must provide the Pages project URL.");

  const profile = await expectedProfile();
  const legacy = profile.id === "libretexts-adapt";
  const referencePath =
    process.env["PG_NATIVE_REPORT"] ?? resolve(cache, `native-reference-${profile.id}.json`);
  const reference = JSON.parse(await readFile(referencePath, "utf8")) as NativeReport;
  expect(reference.profile).toBe(profile.id);
  expect(reference.pgRelease).toBe(profile.release);
  expect(reference.revision).toBe(profile.revision);
  const selection = process.env["PG_CORPUS_MATCH"];
  const filter = selection ? new RegExp(selection, "u") : undefined;
  const manifest = (await readFile(resolve(repoRoot, "tests/fixtures/bpw_problems.txt"), "utf8"))
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  expect(manifest).toHaveLength(94);
  const selected = filter ? manifest.filter((path) => filter.test(path)) : manifest;
  const cases = reference.fixtures.filter(({ path }) => !filter || filter.test(path));
  expect(selected.length).toBeGreaterThan(0);
  expect(cases.map(({ path }) => path)).toEqual(selected);
  const failures: Array<{ path: string; error: string }> = [];
  const unavailable: Array<{ path: string; macro: string }> = [];
  const checks: Array<{
    path: string;
    answerChecks: number;
    durationMs: number;
    nativeLimitation?: string;
  }> = [];
  let errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      /content security policy|ERR_INTERNET_DISCONNECTED/iu.test(msg.text())
    ) {
      const location = msg.location();
      const source = ` (${location.url || "anonymous script"}:${location.lineNumber + 1}:${location.columnNumber + 1})`;
      errors.push(msg.text() + source);
    }
  });
  const traffic = await openOfflineEditor(page, baseURL);
  await expect(page.locator("#status")).toHaveAttribute("data-pg-release", profile.release);
  const instructor = page.getByRole("checkbox", { name: "Instructor" });
  const showHints = page.getByRole("checkbox", { name: "Show hints" });
  await instructor.check();
  await showHints.check();
  const seed = page.getByRole("spinbutton", { name: "Seed" });

  for (const fixture of cases) {
    await test.step(fixture.path, async () => {
      const started = performance.now();
      errors = [];
      const beforeTraffic = traffic.length;
      const path = resolve(problemRoot, fixture.path);
      try {
        const source = await readFile(path);
        expect(createHash("sha256").update(source).digest("hex")).toBe(fixture.sourceSha256);
        await openSource(page, path);
        await seed.fill(String(reference.seed));
        if (fixture.unavailableMacro) {
          const macro = fixture.unavailableMacro;
          const prev = page.locator('iframe[title="Problem preview"]');
          const prior = await prev.count();
          await expect(finishRender(page, renderButton(page))).rejects.toThrow(
            `Undefined subroutine &main::${macro}`,
          );
          await expect(prev).toHaveCount(prior);
          expect(errors).toEqual([]);
          expect(traffic.slice(beforeTraffic)).toEqual([]);
          unavailable.push({ path: fixture.path, macro });
          return;
        }
        if (!("render" in fixture)) throw new Error("Missing native render result.");
        await finishRender(page, renderButton(page));
        await compareBody(page, fixture);

        if (fixture.path.endsWith("/check_pg_version.pg")) {
          const content = preview(page).locator("#problem-body");
          await expect(content).toContainText(
            new RegExp(
              `DropDown exists\\s*macro: parserPopUp\\.pl\\s*loadMacros: OK\\s*symbol before: no\\s*symbol after:\\s*${legacy ? "no" : "yes"}`,
              "u",
            ),
          );
        }
        if (fixture.path.endsWith("/ionic_bond_amino_acids.pgml")) {
          const body = preview(page).locator("#problem-body");
          const hint = "An ionic bond forms between a positively charged side chain";
          const solution = "The correct answer is";
          try {
            await instructor.uncheck();
            await finishRender(page, renderButton(page));
            await expect(body).toContainText(hint);
            await expect(body).not.toContainText(solution);
            await instructor.check();
            await showHints.uncheck();
            await finishRender(page, renderButton(page));
            await expect(body).toContainText(solution);
            await expect(body).not.toContainText(hint);
          } finally {
            await instructor.check();
            await showHints.check();
          }
          await finishRender(page, renderButton(page));
        }
        if (fixture.path.endsWith("/gibbs_free_energy_equation_symbols.pgml")) {
          const pane = preview(page);
          if (!legacy) await pane.locator(".hint details summary").click();
          await expect(pane.locator("#problem-body mjx-container:visible").first()).toBeVisible();
        }
        if (source.includes("RDKit_minimal.js")) await checkMoleculeDrawn(page);
        if (fixture.path.endsWith("/enzyme_simulation.pgml")) await exerciseEnzyme(page);
        const graph = fixture.path.endsWith("/titration_buffer_graph_tool.pg");
        const ordering = fixture.path.endsWith("/ordering_entropy.pg");
        const molecularControl = fixture.path.endsWith("/alanine_protonation_states.pg")
          ? "alanine_charge"
          : fixture.path.endsWith("/histidine_protonation_states.pg")
            ? "protonation_state"
            : null;
        if (ordering && !legacy) await checkDragHelp(page);
        if (fixture.path.endsWith("/lysozyme_jsmol_representation.pgml"))
          await exerciseJSmol(page, true);

        const names = new Set(
          fixture.cases.flatMap(({ answers }) => answers.map(([name]) => name)),
        );
        const answeredNames = Object.keys(fixture.render.answers);
        if (answeredNames.length && !fixture.path.endsWith("/check_checkbox_list.pg")) {
          const grading = fixture.cases.map(({ action, label }) => action + "/" + label);
          expect(grading).toEqual(
            expect.arrayContaining(
              fixture.knownNativeLimitation && graph
                ? ["preview/in-bounds", "submit/in-bounds", "submit/out-of-bounds"]
                : fixture.knownNativeLimitation && ordering && legacy
                  ? ["preview/correct-order", "submit/correct-order", "submit/incorrect-order"]
                  : ["preview/correct", "submit/correct", "submit/incorrect"],
            ),
          );
        }
        for (const [index, check] of fixture.cases.entries()) {
          await test.step(check.action + " " + check.label, async () => {
            if (graph || ordering) {
              const answer = check.answers[0]?.[1];
              if (answer === undefined) throw new Error("The native widget has no answer.");
              if (index > 0) await finishRender(page, renderButton(page));
              if (graph) await enterGraphPoint(page, answer);
              else await enterOrdering(page, answer, legacy);
            } else if (molecularControl) {
              const answer = check.answers[0];
              if (!answer) throw new Error("The native protonation question has no answer.");
              await enterProtonationState(page, molecularControl, answer);
            } else await enterAnswers(page, names, check.answers);
            const button = preview(page).getByRole("button", {
              name: check.action === "preview" ? "Preview Answers" : "Submit Answers",
              exact: true,
            });
            await finishRender(page, button);
            await compareAnswers(page, check.result, check.action);
          });
        }

        if (
          fixture.path.endsWith("/lysozyme_jsmol_representation.pgml") &&
          reference.seed === 1234
        ) {
          // Native PG 2.21 first produces the five distinct authored scenes at these seeds.
          for (const sceneSeed of [1, 2, 4, 6, 8]) {
            await seed.fill(String(sceneSeed));
            await finishRender(page, renderButton(page));
            await exerciseJSmol(page, false);
          }
        }
        expect(errors).toEqual([]);
        expect(traffic.slice(beforeTraffic)).toEqual([]);
        checks.push({
          path: fixture.path,
          answerChecks: fixture.cases.length,
          durationMs: Math.round(performance.now() - started),
          nativeLimitation: fixture.knownNativeLimitation,
        });
      } catch (error) {
        const status = await page
          .locator("#status")
          .textContent()
          .catch(() => null);
        const failure = {
          path: fixture.path,
          error: [error instanceof Error ? error.message : String(error), status, ...errors]
            .filter(Boolean)
            .join("\n"),
        };
        failures.push(failure);
        console.error(fixture.path, failure.error.split("\n").find(Boolean));
      }
    });
  }

  const summary = {
    profile: profile.id,
    seed: reference.seed,
    pgRelease: reference.pgRelease,
    revision: reference.revision,
    selected: selected.length,
    passed: checks.length,
    verified: checks.length + unavailable.length,
    offlineNetworkAttempts: traffic,
    checks,
    unavailable,
    failures,
  };
  const report =
    process.env["PG_BROWSER_REPORT"] ??
    resolve(
      cache,
      `browser-corpus-${profile.id}${reference.seed === 1234 && !filter ? "" : "-" + reference.seed}.json`,
    );
  await mkdir(dirname(report), { recursive: true });
  const data = JSON.stringify(summary, null, 2) + "\n";
  await writeFile(report, data, { mode: 0o600 });
  await testInfo.attach("browser-corpus", { body: data, contentType: "application/json" });
  console.log(
    "Offline corpus seed",
    reference.seed,
    `${summary.verified}/${selected.length} verified (${checks.length} rendered, ${unavailable.length} unavailable); report:`,
    report,
  );
  expect(traffic, "Pages should use only preloaded assets after Ready").toEqual([]);
  expect(failures, "The report records the native comparison for every selected fixture").toEqual(
    [],
  );
  expect(summary.verified).toBe(selected.length);
});
