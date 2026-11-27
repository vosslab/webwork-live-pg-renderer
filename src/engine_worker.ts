/// <reference lib="esnext.typedarrays" />
import type {
  EngineReply,
  EngineRequest,
  EngineVersion,
  ProblemAsset,
  RenderInput,
  RenderResult,
  RuntimeParts,
} from "./protocol.js";

type FileNode = { type: "file"; content: Uint8Array | Blob };
type DirectoryNode = { type: "dir"; entries: Record<string, FileNode | DirectoryNode> };

interface MemoryFileSystem {
  addFile(name: string, content: string | Uint8Array): void;
  ensureDir(name: string): unknown;
  removeFile(name: string): void;
  lookup(name: string): FileNode | DirectoryNode | null;
  normalizePath(name: string): string;
}

interface PerlResult {
  success: boolean;
  error?: string;
}

interface Perl {
  runFile(path: string): Promise<PerlResult>;
  eval(source: string): Promise<PerlResult>;
}

interface RuntimeModule {
  MemoryFileSystem: new (preopens: Record<string, string>) => MemoryFileSystem;
  ZeroPerl: {
    create(options: {
      env: Record<string, string>;
      fileSystem: MemoryFileSystem;
      fetch: () => Promise<Response>;
      stdout: (chunk: string | Uint8Array) => void;
      stderr: (chunk: string | Uint8Array) => void;
    }): Promise<Perl>;
  };
}

interface PgFailurePayload {
  error: string;
  errors?: string[];
  warnings?: string[];
}

type Payload = EngineVersion | RenderResult | PgFailurePayload;
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<EngineRequest>) => Promise<void>;
  postMessage(message: EngineReply): void;
};
const workspace = "/workspace";
const requests = "/adapter/request.json";
const imageMime = new Map([
  [".gif", "image/gif"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".webp", "image/webp"],
]);

let fs: MemoryFileSystem;
let perl: Perl;
let stdout = "";
let stderr = "";
const outputDecoder = new TextDecoder();
const errorDecoder = new TextDecoder();

function outputText(outcome: PerlResult): Payload {
  stdout += outputDecoder.decode();
  stderr += errorDecoder.decode();
  const line = stdout
    .split("\n")
    .reverse()
    .find((line) => line.startsWith("PG_RESULT "));
  if (!outcome.success || !line) {
    throw new Error(outcome.error?.trim() || stderr.trim() || "Perl returned no PG output.");
  }
  return JSON.parse(line.slice("PG_RESULT ".length)) as Payload;
}

function isPgFailure(result: Payload): result is Required<PgFailurePayload> {
  return "error" in result && Array.isArray(result.errors) && Array.isArray(result.warnings);
}

function decodeArchiveFile(base64: string): Uint8Array {
  if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(base64);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function boot(parts: RuntimeParts): Promise<Payload> {
  const runtime = (await import(parts.runtimeUrl)) as RuntimeModule;
  class GuestFilesystem extends runtime.MemoryFileSystem {
    override normalizePath(path: string): string {
      const segments: string[] = [];
      for (const segment of super.normalizePath(path).split("/")) {
        if (segment === "..") segments.pop();
        else if (segment && segment !== ".") segments.push(segment);
      }
      return `/${segments.join("/")}`;
    }
  }

  fs = new GuestFilesystem({ "/": "" });
  const files = JSON.parse(await parts.archive.text()) as Record<string, string>;
  for (const [name, base64] of Object.entries(files)) {
    fs.addFile(name, decodeArchiveFile(base64));
  }
  fs.addFile("/adapter/render.pl", parts.program);
  fs.addFile(requests, "{}");
  perl = await runtime.ZeroPerl.create({
    env: { PG_PAGES_BROWSER: "1", PERL_HASH_SEED: "0", PERL_PERTURB_KEYS: "0" },
    fileSystem: fs,
    fetch: async () =>
      new Response(parts.binary, { headers: { "Content-Type": "application/wasm" } }),
    stdout: (chunk) => {
      stdout += typeof chunk === "string" ? chunk : outputDecoder.decode(chunk, { stream: true });
    },
    stderr: (chunk) => {
      stderr += typeof chunk === "string" ? chunk : errorDecoder.decode(chunk, { stream: true });
    },
  });
  return outputText(await perl.runFile("/adapter/render.pl"));
}

function isRelativePath(name: string): boolean {
  return (
    typeof name === "string" &&
    !/[\\\0]/.test(name) &&
    name.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

function mimeFor(name: string): string | undefined {
  return imageMime.get(name.slice(name.lastIndexOf(".")).toLowerCase());
}

async function collectImages(
  node: DirectoryNode,
  prefix: string,
  assets: ProblemAsset[],
): Promise<void> {
  for (const [name, entry] of Object.entries(node.entries)) {
    const pathname = `${prefix}/${name}`;
    if (entry.type === "dir") {
      await collectImages(entry, pathname, assets);
      continue;
    }
    const mime = mimeFor(name);
    if (mime && entry.type === "file") {
      const bytes =
        entry.content instanceof Blob
          ? new Uint8Array(await entry.content.arrayBuffer())
          : entry.content;
      assets.push({ name: pathname, mime, bytes });
    }
  }
}

async function render(input: RenderInput): Promise<Payload> {
  const { files = [], ...request } = input;
  if (!isRelativePath(request.filename)) return { error: "Choose a valid problem filename." };
  if (!Number.isSafeInteger(request.seed) || request.seed < 1 || request.seed > 999999) {
    return { error: "Choose a seed between 1 and 999999." };
  }
  const assets: ProblemAsset[] = [];
  for (const { name, bytes } of files) {
    const mime = mimeFor(name);
    if (!isRelativePath(name) || !mime) {
      return { error: "Companion files must be local images with valid relative names." };
    }
    assets.push({ name: `${workspace}/input/${name}`, mime, bytes });
  }
  fs.removeFile(workspace);
  // PG normally creates this directory with a Unix group ID.
  fs.ensureDir(`${workspace}/tmp/images`);
  fs.ensureDir(`${workspace}/input`);
  fs.addFile(`${workspace}/input/${request.filename}`, request.source);
  for (const { name, bytes } of assets) fs.addFile(name, bytes);
  fs.addFile(requests, JSON.stringify(request));

  const result = outputText(await perl.eval("PgPages::browser_request();"));
  const temp = fs.lookup(`${workspace}/tmp`);
  if ("bodyHtml" in result) {
    if (temp?.type === "dir") await collectImages(temp, "/pg_files/tmp", assets);
    result.assets = assets;
  }
  return result;
}

scope.onmessage = async ({ data: request }): Promise<void> => {
  stdout = "";
  stderr = "";
  try {
    const result = await (request.kind === "start" ? boot(request.parts) : render(request.input));
    if ("error" in result) {
      if (request.kind === "render" && isPgFailure(result)) {
        scope.postMessage({
          kind: "pg-error",
          error: {
            message: result.error,
            errors: result.errors ?? [],
            warnings: result.warnings ?? [],
          },
        });
        return;
      }
      scope.postMessage({
        kind: "error",
        message: result.error,
        restart: request.kind === "start",
      });
    } else if ("pgRelease" in result) {
      scope.postMessage({ kind: "started", version: result });
    } else {
      scope.postMessage({ kind: "rendered", result });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    scope.postMessage({ kind: "error", message, restart: true });
  }
};
