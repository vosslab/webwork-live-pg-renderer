import { createEditor } from "./editor";
import { EngineClient, PgRenderFailure } from "./engine_client";
import { exampleProblems } from "./examples";
import { setupPaneDivider } from "./pane_divider";
import { Preview } from "./preview";
import type {
  EngineVersion,
  PgRenderError,
  RenderExport,
  RenderInput,
  RenderResult,
} from "./protocol";

type Phase = "loading" | "ready" | "rendering" | "rendered" | "error";
type Companion = NonNullable<RenderInput["files"]>[number];

const sourceLimit = 2 * 1024 * 1024;
const imagesLimit = 20 * 1024 * 1024;
const imageMime = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["svg", "image/svg+xml"],
  ["webp", "image/webp"],
]);

function element<T extends HTMLElement>(id: string, kind: { new (): T }): T {
  const node = document.getElementById(id);
  if (!(node instanceof kind)) throw new Error(`Missing required control ${id}.`);
  return node;
}

const open = element("open-problem", HTMLButtonElement);
const save = element("save-problem", HTMLButtonElement);
const downloadResult = element("download-result", HTMLButtonElement);
const addImages = element("add-images", HTMLButtonElement);
const problemFile = element("problem-file", HTMLInputElement);
const imageFiles = element("image-files", HTMLInputElement);
const fileLabel = element("filename", HTMLElement);
const imageCount = element("image-count", HTMLElement);
const exampleSelect = element("example-select", HTMLSelectElement);
const loadExample = element("load-example", HTMLButtonElement);
const seed = element("seed", HTMLInputElement);
const newSeed = element("new-seed", HTMLButtonElement);
const instructor = element("instructor", HTMLInputElement);
const showHints = element("show-hints", HTMLInputElement);
const renderButton = element("render-problem", HTMLButtonElement);
const status = element("status", HTMLElement);

setupPaneDivider(
  element("workspace", HTMLElement),
  element("pane-divider", HTMLElement),
  element("pane-splitter", HTMLElement),
  element("more-preview", HTMLButtonElement),
  element("more-editor", HTMLButtonElement),
);

const [startupExample] = exampleProblems;
const editor = createEditor(element("editor", HTMLDivElement), startupExample.source);
const engine = new EngineClient();
let cleanSource = editor.source;
let rendered: RenderInput | undefined;
let filename: string = startupExample.filename;
let files: Companion[] = [];
let busy = false;
let engineVersion: EngineVersion | undefined;
let lastResult: { input: RenderInput; output: RenderResult | PgRenderError } | undefined;

fileLabel.textContent = filename;
for (const { filename, label } of exampleProblems) {
  exampleSelect.add(new Option(label, filename));
}

const preview = new Preview(element("preview-host", HTMLDivElement), (action, answers) => {
  if (rendered && !busy) void runRender({ ...rendered, action, answers });
  else preview.resume();
});

function showStatus(message: string, phase: Phase): void {
  // ASVS 1.2.1: display filenames and engine errors as text, never markup.
  status.textContent = message;
  status.dataset["pgStatus"] = phase;
}

function updateControls(): void {
  open.disabled = busy;
  addImages.disabled = busy;
  exampleSelect.disabled = busy;
  loadExample.disabled = busy;
  renderButton.disabled = busy || !engineVersion;
  downloadResult.disabled = busy || !lastResult;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
  }
  return btoa(chunks.join(""));
}

function renderExport(
  engine: EngineVersion,
  input: RenderInput,
  output: RenderResult | PgRenderError,
): RenderExport {
  const { source: _source, files: _files, ...details } = input;
  const common = { schemaVersion: 1 as const, engine, input: details };
  if ("message" in output) {
    return {
      ...common,
      status: "pg_error",
      flags: { error_flag: 1 },
      debug: { pg_warn: output.warnings },
      errors: output.errors.length ? output.errors : [output.message],
      renderedHTML: null,
    };
  }
  return {
    ...common,
    status: "ok",
    flags: { error_flag: 0 },
    debug: { pg_warn: output.warnings },
    errors: [],
    renderedHTML: output.bodyHtml,
    headerHtml: output.headerHtml,
    postHeaderHtml: output.postHeaderHtml,
    assets: output.assets.map(({ name, mime, bytes }) => ({
      name,
      mime,
      base64: bytesToBase64(bytes),
    })),
    answers: output.answers,
    answerOrder: output.answerOrder,
    score: output.score,
    styles: output.styles,
    scripts: output.scripts,
  };
}

function downloadBlob(blob: Blob, name: string): void {
  const download = document.createElement("a");
  const url = URL.createObjectURL(blob);
  download.href = url;
  download.download = name;
  download.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function runTask(task: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  updateControls();
  try {
    await task();
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), "error");
  } finally {
    busy = false;
    updateControls();
  }
}

function showAttachments(): void {
  imageCount.textContent = `${files.length} ${files.length === 1 ? "image" : "images"}`;
  imageCount.hidden = files.length === 0;
}

function isBasename(name: string): boolean {
  return name.length > 0 && !name.includes("/") && !name.includes("\\") && !name.includes("\0");
}

async function openSource(file: File): Promise<void> {
  // ASVS 5.2.1 and 5.2.2: bound local file reads and validate extensions and UTF-8.
  if (!isBasename(file.name) || !/\.pg(?:ml)?$/i.test(file.name)) {
    throw new Error("Choose a .pg or .pgml file.");
  }
  if (file.size > sourceLimit) throw new Error("Problem files must be 2 MiB or smaller.");
  const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    await file.arrayBuffer(),
  );
  if (editor.source !== cleanSource && !window.confirm("Discard unsaved edits to this problem?")) {
    return;
  }
  editor.open(source);
  cleanSource = source;
  filename = file.name;
  fileLabel.textContent = filename;
  files = [];
  rendered = undefined;
  lastResult = undefined;
  preview.deactivate();
  showAttachments();
  showStatus(
    `Opened ${filename}. Render to update the preview.`,
    engineVersion ? "ready" : "loading",
  );
}

async function attachImages(selected: File[]): Promise<void> {
  const attachments = new Map(files.map((file) => [file.name, file]));
  const chosen = new Map(selected.map((file) => [file.name, file]));
  const sizes = new Map(files.map((file) => [file.name, file.bytes.byteLength]));
  for (const image of chosen.values()) sizes.set(image.name, image.size);
  const size = Array.from(sizes.values()).reduce((total, bytes) => total + bytes, 0);
  if (size > imagesLimit) throw new Error("Companion images must total 20 MiB or less.");
  for (const image of chosen.values()) {
    const extension = image.name.match(/\.([a-z]+)$/i)?.[1]?.toLowerCase() ?? "";
    const mime = imageMime.get(extension);
    if (!isBasename(image.name) || !mime) throw new Error(`Unsupported image file ${image.name}.`);
    const bytes = new Uint8Array(await image.arrayBuffer());
    attachments.set(image.name, { name: image.name, bytes, mime });
  }
  files = Array.from(attachments.values());
  showAttachments();
  showStatus("Images added. Render to update the preview.", engineVersion ? "ready" : "loading");
}

async function runRender(input: RenderInput): Promise<void> {
  await runTask(async () => {
    lastResult = undefined;
    const progress = {
      render: "Rendering...",
      preview: "Previewing answers...",
      submit: "Checking answers...",
    };
    showStatus(progress[input.action], "rendering");
    try {
      const result = await engine.render(input);
      lastResult = { input, output: result };
      await preview.show(result, input.answers, input.action);
      rendered = input;
      const done = {
        render: "Rendered.",
        preview: "Answers previewed.",
        submit: "Answers checked.",
      };
      showStatus(done[input.action], "rendered");
    } catch (error) {
      preview.resume();
      if (error instanceof PgRenderFailure) lastResult = { input, output: error.pgError };
      throw error;
    }
  });
}

open.addEventListener("click", () => problemFile.click());
problemFile.addEventListener("change", () => {
  const selected = problemFile.files?.item(0);
  problemFile.value = "";
  if (selected) void runTask(() => openSource(selected));
});
loadExample.addEventListener("click", () => {
  const selected = exampleProblems.find((example) => example.filename === exampleSelect.value);
  if (selected) void runTask(() => openSource(new File([selected.source], selected.filename)));
});
addImages.addEventListener("click", () => imageFiles.click());
imageFiles.addEventListener("change", () => {
  const selected = Array.from(imageFiles.files ?? []);
  imageFiles.value = "";
  if (selected.length > 0) void runTask(() => attachImages(selected));
});
save.addEventListener("click", () => {
  const source = editor.source;
  downloadBlob(new Blob([source], { type: "text/plain;charset=utf-8" }), filename);
  cleanSource = source;
});
downloadResult.addEventListener("click", () => {
  if (!lastResult || !engineVersion) return;
  const report = renderExport(engineVersion, lastResult.input, lastResult.output);
  const name = lastResult.input.filename.replace(/\.pg(?:ml)?$/i, "") + ".render.json";
  downloadBlob(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json;charset=utf-8" }),
    name,
  );
});
newSeed.addEventListener("click", () => {
  const maximum = Number(seed.max);
  const value = Math.floor(Math.random() * maximum) + 1;
  seed.valueAsNumber = value === seed.valueAsNumber ? (value % maximum) + 1 : value;
});
renderButton.addEventListener("click", () => {
  if (!seed.reportValidity()) return;
  void runRender({
    source: editor.source,
    filename,
    seed: seed.valueAsNumber,
    action: "render",
    answers: [],
    instructor: instructor.checked,
    showHints: showHints.checked,
    files,
  });
});

void (async (): Promise<void> => {
  try {
    const [version] = await Promise.all([engine.ready(), preview.ready(), document.fonts.ready]);
    engineVersion = version;
    status.dataset["pgRelease"] = version.pgRelease;
    updateControls();
    showStatus(`Ready · PG ${version.pgRelease === "2.17" ? "2.17+" : version.pgRelease}`, "ready");
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), "error");
  }
})();
