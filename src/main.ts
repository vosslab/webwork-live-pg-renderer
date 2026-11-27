import example from "../MultipleChoiceRadio.pg";
import { createEditor } from "./editor";
import { EngineClient } from "./engine_client";
import { Preview } from "./preview";
import type { RenderInput } from "./protocol";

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
const addImages = element("add-images", HTMLButtonElement);
const problemFile = element("problem-file", HTMLInputElement);
const imageFiles = element("image-files", HTMLInputElement);
const fileLabel = element("filename", HTMLElement);
const imageCount = element("image-count", HTMLElement);
const seed = element("seed", HTMLInputElement);
const newSeed = element("new-seed", HTMLButtonElement);
const instructor = element("instructor", HTMLInputElement);
const showHints = element("show-hints", HTMLInputElement);
const renderButton = element("render-problem", HTMLButtonElement);
const status = element("status", HTMLElement);

const editor = createEditor(element("editor", HTMLDivElement), example);
const engine = new EngineClient();
let cleanSource = editor.source;
let rendered: RenderInput | undefined;
let filename = fileLabel.textContent || "MultipleChoiceRadio.pg";
let files: Companion[] = [];
let busy = false;
let rendererReady = false;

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
  renderButton.disabled = busy || !rendererReady;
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
  showAttachments();
  showStatus(
    `Opened ${filename}. Render to update the preview.`,
    rendererReady ? "ready" : "loading",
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
  showStatus("Images added. Render to update the preview.", rendererReady ? "ready" : "loading");
}

async function runRender(input: RenderInput): Promise<void> {
  await runTask(async () => {
    const progress = {
      render: "Rendering...",
      preview: "Previewing answers...",
      submit: "Checking answers...",
    };
    showStatus(progress[input.action], "rendering");
    try {
      const result = await engine.render(input);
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
addImages.addEventListener("click", () => imageFiles.click());
imageFiles.addEventListener("change", () => {
  const selected = Array.from(imageFiles.files ?? []);
  imageFiles.value = "";
  if (selected.length > 0) void runTask(() => attachImages(selected));
});
save.addEventListener("click", () => {
  const source = editor.source;
  const download = document.createElement("a");
  const url = URL.createObjectURL(new Blob([source], { type: "text/plain;charset=utf-8" }));
  download.href = url;
  download.download = filename;
  download.click();
  cleanSource = source;
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
    status.dataset["pgRelease"] = version.pgRelease;
    rendererReady = true;
    updateControls();
    showStatus(`Ready · PG ${version.pgRelease === "2.17" ? "2.17+" : version.pgRelease}`, "ready");
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), "error");
  }
})();
