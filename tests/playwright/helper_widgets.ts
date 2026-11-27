import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { preview } from "./helper_editor";

export async function exerciseEnzyme(page: Page): Promise<void> {
  const pane = preview(page);
  const substrate = pane.locator("#esim_starch");
  await expect(substrate).toBeEnabled();
  await pane.getByRole("button", { name: "Run", exact: true }).click();
  await expect(substrate).toBeDisabled();
  await pane.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(pane.getByRole("button", { name: "Pause", exact: true })).toHaveCSS(
    "font-weight",
    "700",
  );
  await pane.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(substrate).toBeEnabled();
}

export async function enterGraphPoint(page: Page, expected: string): Promise<void> {
  const pane = preview(page);
  const board = pane.locator(".graphtool-container .graphtool-graph");
  const answer = pane.locator("#problem-body input[type=hidden][name^=AnSwEr]").first();
  const coordinates = /^\{point,\((-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\)\}$/u.exec(expected);
  if (!coordinates) throw new Error("Expected one native GraphTool point: " + expected);
  const px = await board.evaluate(
    (node, [x, y]) => {
      const runtime = window as Window & {
        JXG?: {
          boards: Record<
            string,
            {
              containerObj: Element;
              origin: { scrCoords: [number, number, number] };
              unitX: number;
              unitY: number;
            }
          >;
        };
      };
      const graph = Object.values(runtime.JXG?.boards ?? {}).find(
        (candidate) => candidate.containerObj === node,
      );
      if (!graph) throw new Error("The JSXGraph board is missing.");
      const [, left, top] = graph.origin.scrCoords;
      return { x: left + x * graph.unitX, y: top - y * graph.unitY };
    },
    [Number(coordinates[1]), Number(coordinates[2])] as const,
  );
  await pane.getByRole("button", { name: /Point Tool/ }).click();
  await board.click({ position: px });
  await expect(answer).toHaveValue(expected);
}

async function moveLegacyOrderingItem(page: Page, item: Locator, bucket: Locator): Promise<void> {
  await bucket.scrollIntoViewIfNeeded();
  const from = await item.boundingBox();
  const last = bucket.locator(".dd-handle,.dd-empty").last();
  const to = await last.boundingBox();
  if (!from || !to) throw new Error("A DraggableProof handle or its destination is missing.");
  const x = from.x + from.width / 2;
  const y = from.y + from.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x + 15, y, { steps: 3 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height - 5, { steps: 10 });
    // Crossing the bucket can insert the placeholder above the last item and move that item.
    if (await last.count()) {
      const current = await last.boundingBox();
      if (current)
        await page.mouse.move(current.x + current.width / 2, current.y + current.height - 3);
    }
  } finally {
    await page.mouse.up();
  }
}

export async function exerciseOrdering(page: Page, legacy: boolean): Promise<void> {
  const pane = preview(page);
  const item = pane.getByRole("button", { name: /Option [123]/ }).first();
  const answer = pane.locator("#problem-body input[type=hidden][name^=AnSwEr]").first();
  const original = await answer.inputValue();
  if (legacy) {
    const widget = pane.locator(".dd-bucket-pool");
    await moveLegacyOrderingItem(
      page,
      widget.locator('.dd-container[data-bucket-id="0"] .dd-handle').first(),
      widget.locator('.dd-container[data-bucket-id="1"] .dd'),
    );
  } else await item.press("ArrowRight");
  await expect(answer).not.toHaveValue(original);
}

export async function enterOrdering(page: Page, expected: string, legacy: boolean): Promise<void> {
  const pane = preview(page);
  const buckets = pane.locator(".dd-bucket-pool .dd-bucket");
  const answer = pane.locator("#problem-body input[type=hidden][name^=AnSwEr]").first();
  const order = (legacy ? /^\([-\d,]+\),\(([-\d,]+)\)$/u : /^\(\{[\d,]*\},\{([\d,]*)\}\)$/u).exec(
    expected,
  );
  if (!order) throw new Error("Expected two native DraggableProof buckets: " + expected);
  if (legacy) {
    const widget = pane.locator(".dd-bucket-pool");
    const source = widget.locator('.dd-container[data-bucket-id="0"]');
    const target = widget.locator('.dd-container[data-bucket-id="1"] .dd');
    for (const index of (order[1] ?? "").split(",").filter((value) => value !== "-1")) {
      const handle = source.locator(`.dd-item[data-shuffled-index="${index}"] .dd-handle`);
      await moveLegacyOrderingItem(page, handle, target);
    }
    await expect(answer).toHaveValue(expected);
    return;
  }
  await expect(buckets).toHaveCount(2);
  for (const index of (order[1] ?? "").split(",").filter(Boolean)) {
    await buckets.first().locator(`.dd-item[data-id="${index}"]`).press("ArrowRight");
  }
  await expect(answer).toHaveValue(expected);
}

export async function checkDragHelp(page: Page): Promise<void> {
  const pane = preview(page);
  const help = pane.getByRole("button", { name: "Drag and Drop Help" });
  const dialog = pane.getByRole("dialog", { name: "Drag and Drop Help" });
  await help.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close Help" }).click();
  await expect(dialog).not.toBeVisible();
}

export async function enterProtonationState(
  page: Page,
  control: string,
  [field, value]: [string, string],
): Promise<void> {
  const pane = preview(page);
  await pane
    .locator(`input[name=${JSON.stringify(control)}][value=${JSON.stringify(value)}]`)
    .check();
  await expect(pane.locator(`input[name=${JSON.stringify(field)}]`)).toHaveValue(value);
}

export async function checkMoleculeDrawn(page: Page): Promise<void> {
  const canvas = preview(page).locator("canvas[data-smiles]:visible");
  await expect(canvas.first()).toBeVisible();
  await expect
    .poll(
      () =>
        canvas.evaluateAll((nodes) =>
          nodes.some((node) => {
            if (!(node instanceof HTMLCanvasElement)) return false;
            const pixels = node.getContext("2d")?.getImageData(0, 0, node.width, node.height).data;
            if (!pixels) return false;
            for (let offset = 0; offset < pixels.length; offset += 4) {
              if (
                (pixels[offset + 3] ?? 0) > 0 &&
                (pixels[offset] ?? 255) < 245 &&
                (pixels[offset + 1] ?? 255) < 245 &&
                (pixels[offset + 2] ?? 255) < 245
              )
                return true;
            }
            return false;
          }),
        ),
      { message: "RDKit should draw a visible molecule", timeout: 12_000 },
    )
    .toBe(true);
}

export async function exerciseJSmol(page: Page, rotate: boolean): Promise<void> {
  const canvas = preview(page).locator("#jmolApplet0_canvas2d");
  await expect(canvas).toBeVisible({ timeout: 12_000 });
  await expect
    .poll(
      () =>
        canvas.evaluate(() => {
          const runtime = window as Window & {
            Jmol?: { evaluateVar: (applet: unknown, expression: string) => unknown };
            jmolApplet0?: unknown;
          };
          if (!runtime.jmolApplet0) return 0;
          return Number(runtime.Jmol?.evaluateVar(runtime.jmolApplet0, "{*}.count") ?? 0);
        }),
      { message: "JSmol should load the bundled model", timeout: 15_000 },
    )
    .toBe(1001);
  if (!rotate) return;
  const snapshot = (): Promise<string> =>
    canvas.evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const before = await snapshot();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("The JSmol canvas is not available for rotation.");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 30, { steps: 10 });
  await page.mouse.up();
  await expect.poll(snapshot, { timeout: 5_000 }).not.toBe(before);
}
