/// <reference types="node" />
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { preview } from "./helper_editor";
import type { AnswerPair } from "./helper_editor";

type NativeAnswer = {
  score: number;
  studentAnswer: string;
  feedback: string;
  previewText: string;
};

type NativeRender = {
  bodyHtml: string;
  answers: Record<string, NativeAnswer>;
  answerOrder?: string[];
  assets: Array<{ name: string; base64: string; mime: string }>;
  score?: number;
};

export type NativeFixture = {
  path: string;
  sourceSha256: string;
  environmentPaths?: { pgRoot: string; tempDirectory: string; filesDirectory: string };
  render: NativeRender;
  cases: Array<{
    action: "preview" | "submit";
    label: string;
    answers: AnswerPair[];
    result: NativeRender;
  }>;
  knownNativeLimitation?: string;
  unavailableMacro?: string;
};

export type NativeReport = {
  profile: string;
  pgRelease: string;
  revision: string;
  seed: number;
  fixtures: Array<NativeFixture | Omit<NativeFixture, "render">>;
};

type BodySummary = {
  text: string;
  controls: Array<{ name: string | null; type: string; options?: string[][]; value?: string }>;
  svg: Array<{
    viewBox: string | null;
    shapes: Array<{ type: string; geometry: string[][]; text: string }>;
  }>;
};

async function referenceMarkup(page: Page, html: string): Promise<string> {
  if (!/\son[^\s=]*\s*=/iu.test(html)) return html;
  // Chromium can report inline handlers even while parsing a detached template owned
  // by the CSP preview. Remove handlers from reference markup in the editor document.
  return page.evaluate((markup) => {
    const reference = document.createElement("template");
    reference.innerHTML = markup;
    for (const element of reference.content.querySelectorAll("*")) {
      for (const name of element.getAttributeNames()) {
        if (name.startsWith("on")) element.removeAttribute(name);
      }
    }
    return reference.innerHTML;
  }, html);
}

export async function compareBody(page: Page, fixture: NativeFixture): Promise<void> {
  const body = preview(page).locator("#problem-body");
  let nativeCaseFoldedMacro: string | undefined;
  if (fixture.path.endsWith("/check_pg_macro_status_v2.18.pg") && fixture.environmentPaths) {
    for (const dir of ["macros", "macros/ui"]) {
      const path = join(fixture.environmentPaths.pgRoot, dir);
      const entries: string[] = await readdir(path).catch(() => []);
      const lowercase = await stat(join(path, "nicetables.pl")).catch(() => undefined);
      if (
        lowercase?.isFile() &&
        entries.includes("niceTables.pl") &&
        !entries.includes("nicetables.pl")
      ) {
        nativeCaseFoldedMacro = `${dir}/nicetables.pl`;
      }
    }
  }
  const bodyHtml = await referenceMarkup(page, fixture.render.bodyHtml);
  const actual = await body.evaluate(
    async (node, { testCase, bodyHtml, nativeCaseFoldedMacro }) => {
      const template = document.createElement("template");
      template.innerHTML = bodyHtml;
      const native = template.content;
      const body = node.cloneNode(true) as Element;
      const normalize = (value: string): string => value.replace(/\s+/gu, " ").trim();
      const math = /\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/gu;
      const mathText = (value: string): string => "[math:" + normalize(value) + "]";
      const literalMath = (_match: string, inline?: string, block?: string): string =>
        mathText(inline ?? block ?? "");
      const mathjax = window as Window & {
        MathJax?: {
          startup?: {
            document?: {
              getMathItemsWithin: (
                roots: Element[],
              ) => Array<{ math: string; typesetRoot: Element }>;
            };
          };
        };
      };
      const expressions = mathjax.MathJax?.startup?.document?.getMathItemsWithin([node]) ?? [];
      const typeset = new Map(expressions.map(({ math, typesetRoot }) => [typesetRoot, math]));
      const typesetOriginal = Array.from(node.querySelectorAll("mjx-container"));
      for (const [index, element] of Array.from(body.querySelectorAll("mjx-container")).entries()) {
        const original = typesetOriginal[index];
        const expression = original && typeset.get(original);
        element.replaceWith(document.createTextNode(mathText(expression ?? "missing TeX source")));
      }
      const nativePaths = testCase.environmentPaths;
      const contractPaths = ["/workspace/tmp", "/workspace/input", "/pg"];
      const expectedPaths = nativePaths
        ? [nativePaths.tempDirectory, nativePaths.filesDirectory, nativePaths.pgRoot]
        : [];

      function summary(root: ParentNode, paths: string[]): BodySummary {
        const controls = Array.from(
          root.querySelectorAll("input[name],select[name],textarea[name]"),
        )
          .filter(
            (element) =>
              !["hidden", "button", "reset", "submit"].includes(element.getAttribute("type") ?? ""),
          )
          .map((element) => {
            if (element instanceof HTMLSelectElement) {
              return {
                name: element.name,
                type: "select",
                options: Array.from(element.options, (option) => [
                  option.value,
                  normalize(option.label.replace(math, literalMath)),
                ]),
              };
            }
            if (element instanceof HTMLInputElement) {
              return {
                name: element.name,
                type: element.type,
                value: element.type === "radio" || element.type === "checkbox" ? element.value : "",
              };
            }
            return { name: element.getAttribute("name"), type: element.tagName.toLowerCase() };
          });
        for (const element of root.querySelectorAll('script[type^="math/tex"]')) {
          element.replaceWith(document.createTextNode(mathText(element.textContent ?? "")));
        }
        // Widget internals have their own interaction assertions. Their authored labels still
        // participate in the text check unless the widget creates them after loading.
        for (const element of root.querySelectorAll(
          "script,style,template,noscript,[hidden],.visually-hidden," +
            ".graphtool-container,.dd-pool-bucket-container,.dd-container,#jsmol_container,svg title,svg desc",
        ))
          element.remove();
        const svg = Array.from(root.querySelectorAll("svg"), (element) => ({
          viewBox: element.getAttribute("viewBox"),
          shapes: Array.from(
            element.querySelectorAll("line,rect,circle,ellipse,path,polygon,polyline,text"),
            (shape) => ({
              type: shape.tagName,
              geometry: Array.from(shape.attributes)
                .filter((attribute) =>
                  /^(?:[cxyr][12]?|cx|cy|rx|ry|width|height|d|points|transform|fill|stroke)$/u.test(
                    attribute.name,
                  ),
                )
                .map(({ name, value }) => [name, value]),
              text: normalize(shape.textContent ?? ""),
            }),
          ),
        }));
        const diagnosticSort = testCase.path.endsWith("/get_webwork_env_variables.pg");
        if (diagnosticSort) for (const br of root.querySelectorAll("br")) br.replaceWith("\n");
        let text = (root.textContent ?? "").replace(math, literalMath);
        if (diagnosticSort) {
          text = text
            .split("\n")
            .map((row) => {
              const clean = normalize(row).replace(/\(0x[\da-f]+\)/giu, "(0xaddress)");
              const key = clean.split(":", 1)[0] ?? "";
              const keys = ["tempDirectory", "templateDirectory", "pgMacrosDir", "htmlDirectory"];
              if (!keys.includes(key)) return clean;
              const index = key === "htmlDirectory" ? 1 : keys.indexOf(key);
              const path = paths[index];
              return path ? clean.replace(path, "[path " + index + "]") : clean;
            })
            .filter(Boolean)
            .sort()
            .join("\n");
        } else if (
          testCase.path.endsWith("/get_macro_paths.pg") ||
          testCase.path.endsWith("/check_pg_macro_status_v2.18.pg")
        ) {
          const path = paths[2];
          if (path) text = text.split(path).join("[PG root]");
        }
        return { text: normalize(text), controls, svg };
      }

      const authoredImages = (root: ParentNode): HTMLImageElement[] =>
        Array.from(root.querySelectorAll("img")).filter(
          (image) =>
            !image.closest("#jsmol_container,.graphtool-container,.dd-pool-bucket-container"),
        );
      const nativeImages = authoredImages(native);
      const actualImages = authoredImages(node);
      const matchedImages = await Promise.all(
        nativeImages.map(async (image, index) => {
          const raw = (image.getAttribute("src") ?? "").split(/[?#]/u, 1)[0] ?? "";
          const asset = testCase.render.assets.find(
            ({ name }) => raw.endsWith("/" + name) || raw === name,
          );
          const actual = actualImages[index];
          if (!actual) return { index, failure: "Image missing" };
          try {
            await actual.decode();
          } catch {
            return { index, failure: "Image could not be loaded", source: raw };
          }
          if (!asset || asset.mime !== "image/png") {
            return { index, failure: actual.naturalWidth > 0 ? null : "Image empty" };
          }
          const expected = new Image();
          expected.src = "data:image/png;base64," + asset.base64;
          await expected.decode();
          if (
            actual.naturalWidth !== expected.naturalWidth ||
            actual.naturalHeight !== expected.naturalHeight
          ) {
            return { index, failure: "PNG dimensions differ" };
          }
          function pixels(bitmap: HTMLImageElement): Uint8ClampedArray {
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.naturalWidth;
            canvas.height = bitmap.naturalHeight;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("The browser could not decode generated images.");
            context.drawImage(bitmap, 0, 0);
            return context.getImageData(0, 0, canvas.width, canvas.height).data;
          }
          const expectedPixels = pixels(expected);
          return {
            index,
            failure: pixels(actual).every((value, offset) => value === expectedPixels[offset])
              ? null
              : "PNG pixels differ",
          };
        }),
      );

      const expected = summary(native, expectedPaths);
      // APFS can resolve a case-mismatched lookup that fails on the case-sensitive guest.
      if (nativeCaseFoldedMacro) {
        expected.text = expected.text.replace(
          `nicetables.pl : OK ([PG root]/${nativeCaseFoldedMacro})`,
          "nicetables.pl : FAIL (not found)",
        );
      }
      return {
        browser: summary(body, contractPaths),
        native: expected,
        imageErrors: matchedImages.filter((item) => item.failure),
        imageCount: actualImages.length,
        expectedImageCount: nativeImages.length,
      };
    },
    { testCase: fixture, bodyHtml, nativeCaseFoldedMacro },
  );

  expect(actual.browser.controls).toEqual(actual.native.controls);
  expect(actual.browser.text).toEqual(actual.native.text);
  expect(actual.browser.svg).toEqual(actual.native.svg);
  expect(actual.imageCount).toEqual(actual.expectedImageCount);
  expect(actual.imageErrors).toEqual([]);
}

export async function compareAnswers(
  page: Page,
  expected: NativeRender,
  action: "preview" | "submit",
): Promise<void> {
  const block = preview(page).locator("#answer-results");
  await expect(block).toBeVisible();
  const expectedNames = Object.keys(expected.answers).sort();
  const entries = block.locator("[data-answer-name]");
  await expect(entries).toHaveCount(expectedNames.length);
  const referenceAnswers = await Promise.all(
    Object.entries(expected.answers).map(
      async ([name, answer]) =>
        [
          name,
          {
            ...answer,
            feedback: await referenceMarkup(page, answer.feedback),
            previewText: await referenceMarkup(page, answer.previewText),
          },
        ] as const,
    ),
  );
  const compared = await entries.evaluateAll(
    (nodes, { answers, action }) => {
      const plainText = (value: string): string => value.replace(/\s+/gu, " ").trim();
      const math = /\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/gu;
      function renderedText(value: string): string {
        const inert = document.createElement("template");
        inert.innerHTML = value;
        for (const element of inert.content.querySelectorAll(
          'mjx-container,script[type^="math/tex"]',
        )) {
          element.replaceWith(document.createTextNode("[math]"));
        }
        return plainText((inert.content.textContent ?? "").replace(math, "[math]"));
      }
      return nodes.map((node) => {
        const name = node.getAttribute("data-answer-name") ?? "";
        const expected = answers[name];
        const score = node.getAttribute("data-score");
        const get = (attribute: string): Element | null =>
          node.querySelector("[" + attribute + "]");
        return {
          name,
          actual: {
            score: score === null ? null : Number(score),
            studentAnswer: plainText(get("data-student-answer")?.textContent ?? ""),
            feedback: renderedText(get("data-answer-feedback")?.innerHTML ?? ""),
            previewText: renderedText(get("data-answer-preview")?.innerHTML ?? ""),
          },
          expected: expected
            ? {
                score: expected.score,
                studentAnswer: plainText(expected.studentAnswer),
                feedback: action === "submit" ? renderedText(expected.feedback) : "",
                previewText: renderedText(expected.previewText),
              }
            : null,
        };
      });
    },
    { answers: Object.fromEntries(referenceAnswers), action },
  );
  const actualNames = compared.map(({ name }) => name);
  if (expected.answerOrder) {
    const ordered = expected.answerOrder.filter((name) => expectedNames.includes(name));
    expect(actualNames).toEqual([
      ...ordered,
      ...expectedNames.filter((name) => !ordered.includes(name)),
    ]);
  } else expect(actualNames.sort()).toEqual(expectedNames);
  for (const answer of compared) {
    expect(answer.actual, answer.name).toEqual(answer.expected);
  }
  const grade = preview(page).locator("#problem-score");
  if (action === "submit" && typeof expected.score === "number") {
    await expect(grade).toHaveAttribute("data-score", String(expected.score));
    await expect(grade).toBeVisible();
    await expect(grade).toHaveText(`Score: ${Math.round(100 * expected.score)}%`);
  } else await expect(grade).toHaveCount(0);
}
