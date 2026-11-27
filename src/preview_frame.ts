import DOMPurify from "dompurify";
import type { RenderResult } from "./protocol";
import type {
  AnswerAction,
  AnswerFields,
  CoreAssets,
  FrameMessage,
  PreviewPayload,
} from "./preview_messages";
import { installJsmol, isJsmolUrl } from "./widgets/jsmol";
import { installRdkit, isRdkitUrl } from "./widgets/rdkit";

const nonce =
  document.currentScript instanceof HTMLScriptElement ? document.currentScript.nonce : "";
const body = document.querySelector("#problem-body");
const form = document.querySelector("#problem-form");
const actions = document.querySelector(".preview-actions");
const preview = document.querySelector("#preview-answers");
const submit = document.querySelector("#submit-answers");
const results = document.querySelector("#answer-results");
const messages = document.querySelector("#preview-messages");
if (!(
  body instanceof HTMLElement &&
  form instanceof HTMLFormElement &&
  actions instanceof HTMLElement &&
  preview instanceof HTMLButtonElement &&
  submit instanceof HTMLButtonElement &&
  results instanceof HTMLElement &&
  messages instanceof HTMLDetailsElement
)) {
  throw new Error("The preview document is incomplete.");
}

const localOrigin = "https://preview.invalid";
const legacyNestable = "https://cdnjs.cloudflare.com/ajax/libs/nestable2/1.6.0/jquery.nestable.min";
const imageTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/svg+xml",
]);

interface MathJaxRuntime {
  startup?: { promise?: Promise<void>; typeset?: boolean };
  typesetPromise?: (elements: HTMLElement[]) => Promise<void>;
}

const previewWindow = window as Window & {
  MathJax?: MathJaxRuntime & Record<string, unknown>;
};

function style(css: string): void {
  const element = document.createElement("style");
  element.textContent = css;
  document.head.append(element);
}

function runScript(source: string): void {
  const element = document.createElement("script");
  element.nonce = nonce;
  element.textContent = source;
  document.head.append(element);
}

function template(html: string): DocumentFragment {
  const element = document.createElement("template");
  element.innerHTML = html;
  return element.content;
}

function localPath(value: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(value.trim())) return undefined;
  try {
    const url = new URL(value, localOrigin);
    if (url.origin !== localOrigin) return undefined;
    const path = decodeURIComponent(url.pathname);
    // PG 2.17 adds a separator to its already slash-terminated image directories.
    return path.startsWith("/pg_files/tmp/") || path.startsWith("/workspace/input/")
      ? path.replace(/\/{2,}/gu, "/")
      : path;
  } catch {
    return undefined;
  }
}

function suppliedImage(
  value: string,
  assets: RenderResult["assets"],
  urls: Map<string, string>,
): string | undefined {
  if (/^data:image\/(?:png|jpeg|webp|gif|avif|svg\+xml)[;,]/i.test(value)) return value;
  const path = localPath(value);
  if (!path) return undefined;
  const suffix = path.slice(1);
  const asset =
    assets.find((item) => item.name === path || item.name === suffix) ??
    assets.find((item) => item.name === "/workspace/input/" + suffix);
  if (!asset || !imageTypes.has(asset.mime)) return undefined;
  const existing = urls.get(asset.name);
  if (existing) return existing;
  const url = URL.createObjectURL(new Blob([Uint8Array.from(asset.bytes)], { type: asset.mime }));
  urls.set(asset.name, url);
  return url;
}

function safeContent(
  content: DocumentFragment,
  assets: RenderResult["assets"],
  urls: Map<string, string>,
  warnings: Set<string>,
): DocumentFragment {
  // Keep PG 2.21's legacy TeX placeholders as text for MathJax.
  for (const script of content.querySelectorAll("script")) {
    const kind = script.getAttribute("type");
    if (kind === "math/tex" || kind === "math/tex; mode=display") {
      const block = kind.includes("display");
      const before = block ? "\\[" : "\\(";
      const after = block ? "\\]" : "\\)";
      script.replaceWith(document.createTextNode(before + script.textContent + after));
    } else {
      script.remove();
    }
  }
  const clean = DOMPurify.sanitize(content, {
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
    ADD_TAGS: ["use"],
    FORBID_TAGS: ["form", "iframe", "object", "embed", "link", "meta", "base", "foreignobject"],
    FORBID_ATTR: [
      "srcset",
      "background",
      "ping",
      "action",
      "formaction",
      "form",
      "target",
      "download",
    ],
  });
  for (const element of clean.querySelectorAll("[src],[href],[xlink\\:href]")) {
    const src = element.getAttribute("src");
    if (src !== null) {
      const url = element.localName === "img" ? suppliedImage(src, assets, urls) : undefined;
      if (url) element.setAttribute("src", url);
      else {
        element.removeAttribute("src");
        if (element.localName === "img") warnings.add("Image unavailable offline: " + src);
      }
    }
    for (const attr of ["href", "xlink:href"]) {
      const href = element.getAttribute(attr);
      if (href === null || href.startsWith("#")) continue;
      const url = element.localName === "image" ? suppliedImage(href, assets, urls) : undefined;
      if (url) element.setAttribute(attr, url);
      else element.removeAttribute(attr);
    }
  }
  return clean;
}

function restoreAnswers(form: HTMLFormElement, answers: AnswerFields): void {
  const pending = new Map<string, string[]>();
  for (const [name, value] of answers) {
    const values = pending.get(name) ?? [];
    values.push(value);
    pending.set(name, values);
  }
  for (const field of form.elements) {
    if (!(
      field instanceof HTMLInputElement ||
      field instanceof HTMLSelectElement ||
      field instanceof HTMLTextAreaElement
    ))
      continue;
    const values = pending.get(field.name);
    if (!values) continue;
    if (
      field instanceof HTMLInputElement &&
      (field.type === "radio" || field.type === "checkbox")
    ) {
      field.checked = values.includes(field.value);
    } else if (field instanceof HTMLSelectElement && field.multiple) {
      for (const option of field.options) option.selected = values.includes(option.value);
    } else if (!(field instanceof HTMLInputElement && field.type === "file")) {
      const value = values.shift();
      if (value !== undefined) field.value = value;
    }
  }
}

function useStyles(core: CoreAssets, declared: string[], graph: boolean, drag: boolean): void {
  const defaults = [
    "js/Problem/problem.css",
    "js/UnionTables/union-tables.css",
    "js/apps/Problem/problem.css",
  ];
  if (graph) defaults.unshift("bootstrap.css");
  for (const name of new Set([...defaults, ...declared])) {
    const required =
      defaults.includes(name) ||
      (graph && (name.includes("/GraphTool/") || name.includes("/jsxgraph/"))) ||
      (drag && (name.includes("/DragNDrop/") || name === legacyNestable + ".css"));
    if (required && Object.prototype.hasOwnProperty.call(core.styles, name)) {
      style(core.styles[name] ?? "");
    }
  }
}

function useCoreScripts(core: CoreAssets, declared: string[], graph: boolean, drag: boolean): void {
  // ASVS 1.3.2: only start these pinned dependencies from the local asset pack.
  if (graph && core.scripts["bootstrap.js"]) runScript(core.scripts["bootstrap.js"]);
  if (drag && core.scripts["jquery.js"]) runScript(core.scripts["jquery.js"]);
  for (const name of declared) {
    const required =
      (graph && (name.includes("/GraphTool/") || name.includes("/jsxgraph/"))) ||
      (drag &&
        (name.includes("/DragNDrop/") ||
          name.includes("/sortablejs/") ||
          name === legacyNestable + ".js"));
    if (required && Object.prototype.hasOwnProperty.call(core.scripts, name)) {
      runScript(core.scripts[name] ?? "");
    }
  }
}

function useGraphToolPreference(): void {
  // GraphTool probes localStorage, which opaque-origin documents cannot use.
  const name = "GraphToolHelpEnabled";
  let preference: string | null = null;
  Object.defineProperty(window, "localStorage", {
    value: {
      getItem(key: string): string | null {
        return key === name ? preference : null;
      },
      setItem(key: string, value: string | boolean): void {
        if (key === name) preference = String(value);
      },
    },
  });
}

async function mathJax(core: CoreAssets): Promise<MathJaxRuntime | undefined> {
  previewWindow.MathJax = {
    options: { enableMenu: false },
    startup: { typeset: false },
    tex: { packages: { "[-]": ["require", "autoload", "html"] } },
    svg: { fontCache: "local" },
  };
  runScript(core.mathjax);
  await previewWindow.MathJax.startup?.promise;
  return previewWindow.MathJax;
}

function sanitizeDragLabels(body: HTMLElement): void {
  // The upstream widget reparses these fields as HTML when creating list items.
  function label(value: unknown): string {
    return typeof value === "string"
      ? DOMPurify.sanitize(value, {
          ALLOWED_TAGS: ["b", "br", "em", "i", "span", "strong", "sub", "sup"],
          ALLOWED_ATTR: [],
          ALLOW_DATA_ATTR: false,
          ALLOW_ARIA_ATTR: false,
        })
      : "";
  }
  for (const pool of body.querySelectorAll<HTMLElement>(".dd-bucket-pool[data-item-list]")) {
    const items: unknown = JSON.parse(pool.dataset.itemList ?? "[]");
    const buckets: unknown = JSON.parse(pool.dataset.defaultState ?? "[]");
    pool.dataset.itemList = JSON.stringify(Array.isArray(items) ? items.map(label) : []);
    pool.dataset.defaultState = JSON.stringify(
      Array.isArray(buckets)
        ? buckets
            .filter((bucket: unknown) => typeof bucket === "object" && bucket !== null)
            .map((bucket: { label?: unknown }) => ({ ...bucket, label: label(bucket.label) }))
        : [],
    );
    pool.dataset.labelFormat = label(pool.dataset.labelFormat);
    pool.dataset.universalSetLabel = label(pool.dataset.universalSetLabel);
  }
}

function useDragHelp(content: HTMLElement): void {
  for (const opener of content.querySelectorAll<HTMLButtonElement>(
    '.dd-bucket-pool button[data-bs-toggle="modal"]',
  )) {
    const help = opener.parentElement?.querySelector(".modal");
    if (!help?.id || opener.dataset.bsTarget !== "#" + help.id) continue;
    const title = help.querySelector<HTMLElement>(".modal-title");
    const instructions = help.querySelector(".modal-body");
    const close = help.querySelector<HTMLButtonElement>(".modal-footer button");
    if (!title?.id || !instructions || !close) continue;

    const dialog = document.createElement("dialog");
    dialog.className = "drag-help";
    dialog.setAttribute("aria-labelledby", title.id);
    dialog.append(title, instructions, close);
    help.replaceWith(dialog);
    opener.addEventListener("click", () => dialog.showModal());
    close.addEventListener("click", () => dialog.close());
  }
}

function resultSummary(
  container: HTMLElement,
  payload: PreviewPayload,
  urls: Map<string, string>,
  warnings: Set<string>,
): void {
  const { result, action } = payload;
  if (action === "render") return;
  const heading = document.createElement("h2");
  heading.textContent = action === "preview" ? "Answer preview" : "Answer results";
  container.append(heading);
  container.hidden = false;

  if (result.score !== undefined && action === "submit") {
    const score = document.createElement("output");
    score.id = "problem-score";
    score.dataset.score = String(result.score);
    score.textContent = "Score: " + Math.round(100 * result.score) + "%";
    container.append(score);
  }

  const answers = new Map(Object.entries(result.answers));
  const order = new Set([...(result.answerOrder ?? []), ...answers.keys()]);
  let index = 0;
  for (const name of order) {
    const answer = answers.get(name);
    if (!answer) continue;
    const row = document.createElement("article");
    row.dataset.answerName = name;
    row.dataset.score = String(answer.score);
    const label = document.createElement("strong");
    label.textContent = "Answer " + ++index;
    const input = document.createElement("div");
    input.dataset.studentAnswer = "";
    input.textContent = answer.studentAnswer;
    const formatted = document.createElement("div");
    formatted.dataset.answerPreview = "";
    formatted.append(safeContent(template(answer.previewText), result.assets, urls, warnings));
    const feedback = document.createElement("div");
    feedback.dataset.answerFeedback = "";
    if (action === "submit") {
      feedback.append(safeContent(template(answer.feedback), result.assets, urls, warnings));
    }
    row.append(label, input, formatted, feedback);
    container.append(row);
  }
}

async function display(
  content: HTMLElement,
  form: HTMLFormElement,
  results: HTMLElement,
  payload: PreviewPayload,
  reportScriptError: (message: string) => void,
): Promise<Set<string>> {
  const { result, widgets } = payload;
  const warnings = new Set(result.warnings);
  const urls = new Map<string, string>();
  const fragments = [result.headerHtml, result.bodyHtml, result.postHeaderHtml].map(template);
  const [head, main, tail] = fragments;
  if (!head || !main || !tail) throw new Error("Missing problem content.");
  const scripts = fragments.flatMap((fragment) => [...fragment.querySelectorAll("script")]);
  const authoredStyles = fragments.flatMap((fragment) => [...fragment.querySelectorAll("style")]);
  for (const css of authoredStyles) css.remove();

  content.append(safeContent(main, result.assets, urls, warnings));
  // PG 2.17's numbered radio names override the visible option labels.
  for (const radio of content.querySelectorAll('label > input[type="radio"][aria-label]')) {
    if (
      /^answer \d+ option \d+$/u.test(radio.getAttribute("aria-label")?.trim() ?? "") &&
      radio.parentElement?.textContent?.trim()
    ) {
      radio.removeAttribute("aria-label");
    }
  }
  resultSummary(results, payload, urls, warnings);
  restoreAnswers(form, payload.submittedAnswers);
  const graph = Boolean(content.querySelector(".graphtool-container"));
  const drag = Boolean(content.querySelector(".dd-bucket-pool"));
  if (graph) useGraphToolPreference();
  if (drag) {
    sanitizeDragLabels(content);
    useDragHelp(content);
  }
  const scriptNames = result.scripts ?? Object.keys(widgets.core.scripts);
  const styleNames = result.styles ?? Object.keys(widgets.core.styles);
  useStyles(widgets.core, styleNames, graph, drag);
  for (const css of authoredStyles) style(css.textContent ?? "");

  const typesetter =
    graph || drag || /\\[([]/.test((content.textContent ?? "") + (results.textContent ?? ""))
      ? await mathJax(widgets.core)
      : undefined;
  useCoreScripts(widgets.core, scriptNames, graph, drag);
  if (widgets.rdkit) installRdkit(widgets.rdkit, runScript);
  if (widgets.jsmol) installJsmol(widgets.jsmol, runScript, reportScriptError);

  const approved = new Set(payload.approvedInlineScripts);
  for (const script of scripts) {
    const url = script.getAttribute("src");
    if (url !== null) {
      if (!isRdkitUrl(url) && !isJsmolUrl(url)) {
        warnings.add("Script unavailable offline: " + url);
      }
      continue;
    }
    const type = script.getAttribute("type");
    if (type && type !== "text/javascript" && type !== "application/javascript") continue;
    const text = (script.textContent ?? "").trim();
    if (!text) continue;
    if (approved.has(text)) runScript(text);
    else warnings.add("An unreviewed problem script was omitted from the offline preview.");
  }

  // Most PG scripts handle documents that are already loaded. Older problem headers
  // register their setup only for DOMContentLoaded, so notify those listeners too.
  document.dispatchEvent(new Event("DOMContentLoaded", { bubbles: true }));
  await typesetter?.typesetPromise?.([content, results]);
  return warnings;
}

function switchButtons(
  first: HTMLButtonElement,
  second: HTMLButtonElement,
  disabled: boolean,
): void {
  first.disabled = disabled;
  second.disabled = disabled;
}

function start(
  content: HTMLElement,
  form: HTMLFormElement,
  actions: HTMLElement,
  preview: HTMLButtonElement,
  submit: HTMLButtonElement,
  results: HTMLElement,
  messages: HTMLDetailsElement,
): void {
  function connect(event: MessageEvent<PreviewPayload>): void {
    if (
      event.source !== window.parent ||
      event.data?.kind !== "display" ||
      event.ports.length !== 1
    )
      return;
    const port = event.ports[0];
    if (!port) return;
    window.removeEventListener("message", connect);
    const list = messages.querySelector("ul");
    const shownWarnings = new Set<string>();
    function showWarning(warning: string): void {
      if (!list || shownWarnings.has(warning)) return;
      shownWarnings.add(warning);
      const item = document.createElement("li");
      item.textContent = warning;
      list.append(item);
      messages.hidden = false;
    }
    function showScriptError(message: string): void {
      showWarning("Preview script failed: " + message);
    }
    window.addEventListener("error", (event) => {
      const error: unknown = event.error;
      if (event.message) showScriptError(error instanceof Error ? error.message : event.message);
    });
    window.addEventListener("unhandledrejection", (event) => {
      const reason: unknown = event.reason;
      const detail = reason instanceof Error ? reason.message : "A widget could not finish.";
      showScriptError(detail);
    });
    function notify(message: FrameMessage): void {
      port?.postMessage(message);
    }
    function answer(action: AnswerAction): void {
      switchButtons(preview, submit, true);
      const fields: AnswerFields = [];
      for (const [name, value] of new FormData(form)) {
        if (typeof value === "string") fields.push([name, value]);
      }
      notify({ kind: "answer", action, fields });
    }
    form.addEventListener("submit", (event) => event.preventDefault());
    preview.addEventListener("click", () => answer("preview"));
    submit.addEventListener("click", () => answer("submit"));
    port.onmessage = (event: MessageEvent<unknown>): void => {
      if (event.data === "resume") switchButtons(preview, submit, false);
    };
    display(content, form, results, event.data, showScriptError).then(
      (warnings) => {
        for (const warning of warnings) showWarning(warning);
        actions.hidden = Object.keys(event.data.result.answers).length === 0;
        notify({ kind: "displayed" });
      },
      (error: unknown) => {
        notify({
          kind: "error",
          message: error instanceof Error ? error.message : "The problem preview failed.",
        });
      },
    );
  }
  window.addEventListener("message", connect);
}

document.addEventListener(
  "click",
  (event) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest("a");
    const href = link?.getAttribute("href") ?? link?.getAttribute("xlink:href");
    if (!href) return;
    // A srcdoc document resolves relative navigations against its embedding page.
    event.preventDefault();
    if (href.startsWith("#")) document.getElementById(href.slice(1))?.scrollIntoView();
  },
  true,
);

start(body, form, actions, preview, submit, results, messages);
