/// <reference types="node" />
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { preview, repoRoot } from "./helper_editor";
import {
  checkMoleculeDrawn,
  enterGraphPoint,
  enterProtonationState,
  exerciseEnzyme,
  exerciseJSmol,
  exerciseOrdering,
} from "./helper_widgets";

export type StressCase = { id: string; path: string; file: string; sha256: string };

const paths = [
  ["enzyme", "problems/biochemistry-problems/enzymes/enzyme_simulation.pgml"],
  ["jsmol", "problems/biochemistry-problems/protein_structure/lysozyme_jsmol_representation.pgml"],
  ["rdkit", "problems/biochemistry-problems/PUBCHEM/rdkit_working_in_webwork.pgml"],
  ["sugar", "problems/biochemistry-problems/carbs/convert_Fischer_to_Haworth.pgml"],
  ["graphtool", "webwork_examples/titration_buffer_graph_tool.pg"],
  ["ordering", "webwork_examples/ordering_entropy.pg"],
  ["membrane", "problems/biochemistry-problems/membranes/_test_membrane_svg_v3_round2.pgml"],
  ["oxygen", "problems/biochemistry-problems/enzymes/allosteric_oxygen_binding.pgml"],
  ["pka", "problems/biochemistry-problems/buffers/chemical_group_pka_forms.pgml"],
  ["gel", "problems/biochemistry-problems/electrophoresis/two_dimensional_gel_spots.pgml"],
  ["alanine", "problems/biochemistry-problems/PUBCHEM/AMINO_ACIDS/alanine_protonation_states.pg"],
  ["michaelis", "problems/biochemistry-problems/enzymes/michaelis_menten_table_inhibition.pgml"],
] as const;

export async function loadStressCases(): Promise<{ root: string; cases: StressCase[] }> {
  const root = resolve(
    process.env["BIOLOGY_PROBLEMS_ROOT"] ?? resolve(repoRoot, "../PROBLEMS/biology-problems"),
  );
  const manifest = new Set(
    (await readFile(resolve(repoRoot, "tests/fixtures/bpw_problems.txt"), "utf8"))
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean),
  );
  const cases = await Promise.all(
    paths.map(async ([id, path]) => {
      if (!manifest.has(path))
        throw new Error(`Performance stress fixture is absent from bpw_problems.txt: ${path}`);
      const file = resolve(root, path);
      const source = await readFile(file);
      return { id, path, file, sha256: createHash("sha256").update(source).digest("hex") };
    }),
  );
  return { root, cases };
}

// This function is passed to the preview frame as source, so it only uses browser globals.
export function stressReady(id: string): boolean {
  const body = document.querySelector("#problem-body");
  const buttons = Array.from(document.querySelectorAll("button"));
  const hasButton = (name: string): boolean =>
    buttons.some((button) => button.textContent?.trim() === name && !button.disabled);
  const paintedCanvasCount = (selector: string): number =>
    Array.from(document.querySelectorAll(selector)).filter((node) => {
      if (!(node instanceof HTMLCanvasElement) || !node.checkVisibility()) return false;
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
    }).length;
  if (!body) return false;
  switch (id) {
    case "enzyme":
      return Boolean(
        document.querySelector("#esim_starch:not(:disabled)") &&
        paintedCanvasCount("#esim_beaker, #esim_graph") === 2 &&
        hasButton("Run"),
      );
    case "jsmol": {
      const runtime = window as Window & {
        Jmol?: { evaluateVar: (app: unknown, text: string) => unknown };
        jmolApplet0?: unknown;
      };
      return Boolean(
        document.querySelector("#jmolApplet0_canvas2d")?.checkVisibility() &&
        Number(runtime.Jmol?.evaluateVar(runtime.jmolApplet0, "{*}.count") ?? 0) === 1001,
      );
    }
    case "rdkit":
      return paintedCanvasCount("canvas[data-smiles]") > 0;
    case "sugar":
      return (
        body.querySelectorAll("svg").length === 6 &&
        body.querySelectorAll('input[type="radio"]').length === 5
      );
    case "graphtool": {
      const graph = body.querySelector(".graphtool-container .graphtool-graph");
      const runtime = window as Window & {
        JXG?: { boards: Record<string, { containerObj: Element }> };
      };
      const initialized = Object.values(runtime.JXG?.boards ?? {}).some(
        (board) => board.containerObj === graph,
      );
      return Boolean(
        initialized &&
        body.querySelector(".gt-point-tool:enabled") &&
        body.querySelector('input[type="hidden"][name^="AnSwEr"]'),
      );
    }
    case "ordering": {
      const widget = body.querySelector(".dd-bucket-pool");
      return Boolean(
        widget &&
        widget.querySelectorAll('.dd-container[data-bucket-id="0"] .dd-handle').length === 3 &&
        widget.querySelector('.dd-container[data-bucket-id="1"] .dd-empty') &&
        body.querySelector('input[type="hidden"][name^="AnSwEr"]'),
      );
    }
    case "membrane":
      return body.querySelectorAll("svg:not(mjx-container svg)").length === 12;
    case "oxygen":
      return (
        Array.from(body.querySelectorAll("img")).filter((image) => image.naturalWidth > 0)
          .length === 2
      );
    case "pka": {
      const groups = new Map<string, number>();
      for (const radio of body.querySelectorAll<HTMLInputElement>('input[type="radio"]:enabled'))
        groups.set(radio.name, (groups.get(radio.name) ?? 0) + 1);
      return (
        body.textContent?.includes("Form:") === true &&
        body.textContent?.includes("Charge:") === true &&
        groups.get("AnSwEr0001") === 4 &&
        groups.get("AnSwEr0002") === 3
      );
    }
    case "gel": {
      const tables = Array.from(body.querySelectorAll("section")).filter(
        (section) => section.style.display === "table",
      );
      return (
        tables.length === 2 &&
        tables[0]?.children.length === 7 &&
        tables[1]?.children.length === 16 &&
        body.querySelectorAll("select:enabled option").length === 7
      );
    }
    case "alanine":
      return (
        body.querySelectorAll("canvas[data-smiles]").length === 4 &&
        body.querySelectorAll('input[name="alanine_charge"]').length === 4 &&
        paintedCanvasCount("canvas[data-smiles]") === 4
      );
    case "michaelis":
      return (
        Array.from(body.querySelectorAll("section")).some(
          (section) => section.style.display === "table" && section.children.length === 12,
        ) &&
        Boolean(body.querySelector("mjx-container svg")) &&
        body.querySelectorAll('input[type="text"]:enabled').length === 2 &&
        body.querySelectorAll("select:enabled").length === 3
      );
    default:
      return false;
  }
}

export async function validateStress(page: Page, id: string): Promise<void> {
  if (id === "enzyme") return exerciseEnzyme(page);
  if (id === "jsmol") return exerciseJSmol(page, false);
  if (id === "rdkit") return checkMoleculeDrawn(page);
  if (id === "graphtool") return enterGraphPoint(page, "{point,(5,4)}");
  if (id === "ordering") return exerciseOrdering(page, true);
  if (id === "alanine") {
    await checkMoleculeDrawn(page);
    const pane = preview(page);
    const state = await pane.locator('input[name="alanine_charge"]').first().getAttribute("value");
    if (!state) throw new Error("The alanine state selector has no value.");
    await enterProtonationState(page, "alanine_charge", ["AnSwEr0001", state]);
  }
}
