import type { RenderResult } from "./protocol";
import type {
  AnswerAction,
  AnswerFields,
  CoreAssets,
  FrameMessage,
  PreviewAction,
  PreviewPayload,
  WidgetAssets,
} from "./preview_messages";
import { isJsmolUrl, loadJsmol } from "./widgets/jsmol";
import type { JsmolAssets } from "./widgets/jsmol";
import { isRdkitUrl, loadRdkit } from "./widgets/rdkit";
import type { RdkitAssets } from "./widgets/rdkit";

// SHA-256 of the reviewed native PG script bodies, excluding outer whitespace.
// shortcut: scripts are deliberately corpus-specific; review the rendered script before broadening support.
const reviewedScripts = new Set([
  // Enzyme simulation.
  "10b1291f15d0ba369a295fa745e2e325348eb436a0b4de07be765b56f0d09e20",
  "ac650389e2a9ea0ac7332fed99890fb1621446d8dcd283f5bd7ca5299b36ec00",
  // GraphTool initialization and feedback.
  "9b2b9fc4b05ce1e3d5db0f15fb27742b767d3310c60f8b72265daf92fa2bf96f",
  "f37eb87af5456eaefbc39e890745d333f3998a9c3dba6a2b05b2b5ade660ff20",
  "e16d1e8f858c289cd489d73c214cf6e8393c6bdfd7422c3596c83035dcacd633",
  // RDKit drawing and custom answer-field synchronization.
  "cc276ea74097b2fed99bd0c3f2a65b497329afb07ec24defc73592ed7b94e4f4",
  "4fa5f46da7ed7134a6e5387666b4eecaea82f9587a1743d3e2638310dc86fd8d",
  "66329950b29d21ef2c66dd22da8a1742871f52d5738a699f7a2f33d27a4400bd",
  "d6a695a010af7d1bb195674fc50adf03054b8a3d2d5c2c2231e19b1d07daabda",
  "5435c40e198987628632b49295d13bd125ded8a0968c6bc889b0c46fac264fd9",
  "be390f5b2e54cefb4e2e724d986339fa4fc1820e851b8665e2e4d631d1461dc0",
]);

const jsmolScenes = new Set([
  "3170fdc74cd2c288db03f6deb7bceeee7f17839625233e9335adc2f4de20efb9",
  "293ed3e788abf44e34a147d36583723580cfaad5719e00aa8e2216750a8ffe35",
  "335f9ae505b34072dfe844274aa9221cbd52aaa75d953eb8d881cf4a25ad3a5f",
  "8eab892c2477448f143b95734449987a946befed17f1ba038e6c26c32c80dc47",
  "f8d7e3955010d76ac464365c28ed44ad1df69f02dd805cbca1c3c1599115089d",
]);

interface PreviewArtifacts {
  html: string;
  css: string;
  script: string;
  core: CoreAssets;
  rdkit: RdkitAssets;
  jsmol: JsmolAssets;
}

interface ReviewedContent {
  inline: string[];
  needsRdkit: boolean;
  needsJsmol: boolean;
  result: RenderResult;
}

async function previewResource(name: string): Promise<string> {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw new Error("Preview asset unavailable: " + name);
  return response.text();
}

async function loadPreview(): Promise<PreviewArtifacts> {
  const [html, css, script, coreText, rdkit, jsmol] = await Promise.all([
    previewResource("./preview.html"),
    previewResource("./preview.css"),
    previewResource("./preview_frame.js"),
    previewResource("./widgets/core/core.json"),
    loadRdkit(),
    loadJsmol(),
  ]);
  const core = JSON.parse(coreText) as CoreAssets;
  return { html, css, script, core, rdkit, jsmol };
}

async function reviewedContent(result: RenderResult): Promise<ReviewedContent> {
  const inline: string[] = [];
  const markup = { ...result };
  let needsRdkit = false;
  let needsJsmol = false;
  let hasReviewedScene = false;
  const encoder = new TextEncoder();

  // Template content is inert. The main document only uses it to identify scripts.
  for (const key of ["headerHtml", "bodyHtml", "postHeaderHtml"] as const) {
    const fragment = document.createElement("template");
    fragment.innerHTML = result[key];
    // Drop inline handlers before the preview parses this markup under its CSP.
    for (const element of fragment.content.querySelectorAll("*")) {
      for (const attribute of element.getAttributeNames()) {
        if (attribute.toLowerCase().startsWith("on")) element.removeAttribute(attribute);
      }
    }
    markup[key] = fragment.innerHTML;
    for (const script of fragment.content.querySelectorAll("script")) {
      const url = script.getAttribute("src");
      if (url !== null) {
        needsRdkit ||= isRdkitUrl(url);
        needsJsmol ||= isJsmolUrl(url);
        continue;
      }
      const type = script.getAttribute("type");
      if (type && type !== "text/javascript" && type !== "application/javascript") continue;
      const text = (script.textContent ?? "").trim();
      const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
      const hash = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      if (reviewedScripts.has(hash) || jsmolScenes.has(hash)) inline.push(text);
      hasReviewedScene ||= jsmolScenes.has(hash);
    }
  }

  return { inline, needsRdkit, needsJsmol: needsJsmol && hasReviewedScene, result: markup };
}

function isFrameMessage(message: unknown): message is FrameMessage {
  if (typeof message !== "object" || message === null || !("kind" in message)) return false;
  if (message.kind === "displayed") return true;
  if (message.kind === "error") return "message" in message && typeof message.message === "string";
  return (
    message.kind === "answer" &&
    "action" in message &&
    (message.action === "preview" || message.action === "submit") &&
    "fields" in message &&
    Array.isArray(message.fields) &&
    message.fields.every(
      (pair: unknown) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((field) => typeof field === "string"),
    )
  );
}

export class Preview {
  private readonly artifacts = loadPreview();
  private active?: { frame: HTMLIFrameElement; port: MessagePort };
  private stopPending?: (message: string) => void;
  private revision = 0;

  constructor(
    private readonly container: HTMLElement,
    private readonly onAction: (action: AnswerAction, answers: AnswerFields) => void,
  ) {}

  async ready(): Promise<void> {
    await this.artifacts;
  }

  async show(
    result: RenderResult,
    submittedAnswers: AnswerFields = [],
    action: PreviewAction = submittedAnswers.length ? "submit" : "render",
  ): Promise<void> {
    const revision = ++this.revision;
    this.stopPending?.("The problem preview was replaced.");
    const [artifacts, content] = await Promise.all([this.artifacts, reviewedContent(result)]);
    if (revision !== this.revision) throw new Error("The problem preview was replaced.");
    const widgets: WidgetAssets = { core: artifacts.core };
    if (content.needsRdkit) widgets.rdkit = artifacts.rdkit;
    if (content.needsJsmol) widgets.jsmol = artifacts.jsmol;
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
    const html = artifacts.html
      .replace("__PREVIEW_NONCE__", nonce)
      .replace("__PREVIEW_EVAL__", content.needsJsmol ? "'unsafe-eval'" : "'wasm-unsafe-eval'")
      .replace(
        "<!-- PREVIEW_STYLE -->",
        () => "<style>" + artifacts.css.replace(/<\/style/gi, "<\\/style") + "</style>",
      )
      .replace(
        "<!-- PREVIEW_SCRIPT -->",
        () =>
          '<script nonce="' +
          nonce +
          '">' +
          artifacts.script.replace(/<\/script/gi, "<\\/script") +
          "</script>",
      );
    const payload: PreviewPayload = {
      kind: "display",
      result: content.result,
      widgets,
      approvedInlineScripts: content.inline,
      action,
      submittedAnswers,
    };
    const frame = document.createElement("iframe");
    frame.className = "problem-preview-frame problem-preview-candidate";
    frame.inert = true;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.srcdoc = html;

    const { port1, port2 } = new MessageChannel();
    return new Promise<void>((resolve, reject) => {
      const fail = (message: string): void => {
        window.clearTimeout(timeout);
        this.stopPending = undefined;
        port1.close();
        port2.close();
        frame.remove();
        reject(new Error(message));
      };
      const timeout = window.setTimeout(() => fail("The problem preview did not open."), 20_000);
      this.stopPending = fail;
      port1.onmessage = ({ data }: MessageEvent<unknown>): void => {
        if (!isFrameMessage(data)) return;
        if (data.kind === "answer") {
          if (this.active?.frame === frame) this.onAction(data.action, data.fields);
          return;
        }
        if (this.stopPending !== fail) return;
        if (data.kind === "error") {
          fail(data.message);
          return;
        }
        window.clearTimeout(timeout);
        this.stopPending = undefined;
        this.active?.port.close();
        this.active = { frame, port: port1 };
        // Promote in place so the iframe keeps its loaded document and channel.
        for (const sibling of Array.from(this.container.children)) {
          if (sibling !== frame) sibling.remove();
        }
        frame.title = "Problem preview";
        frame.classList.remove("problem-preview-candidate");
        frame.inert = false;
        resolve();
      };
      frame.addEventListener(
        "load",
        () => {
          // Opaque frames have no serializable target origin. Only this window gets the port.
          frame.contentWindow?.postMessage(payload, "*", [port2]);
        },
        { once: true },
      );
      this.container.append(frame);
    });
  }

  resume(): void {
    this.active?.port.postMessage("resume");
  }

  deactivate(): void {
    if (!this.active) return;
    this.active.frame.inert = true;
    this.active.port.close();
    this.active = undefined;
  }
}
