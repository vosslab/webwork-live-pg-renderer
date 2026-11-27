import type {
  EngineReply,
  EngineRequest,
  EngineVersion,
  PgRenderError,
  RenderInput,
  RenderResult,
  RuntimeParts,
} from "./protocol.js";

const DEADLINE = 20_000;

export class PgRenderFailure extends Error {
  readonly pgError: PgRenderError;

  constructor(pgError: PgRenderError) {
    super(pgError.message);
    this.name = "PgRenderFailure";
    this.pgError = pgError;
  }
}

async function fetchAsset(path: string): Promise<Response> {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${path} (HTTP ${response.status}).`);
  return response;
}

async function loadParts(): Promise<RuntimeParts & { workerUrl: string }> {
  const [worker, runtime, binary, archive, program] = await Promise.all([
    fetchAsset("./engine_worker.js").then((response) => response.blob()),
    fetchAsset("./runtime/runtime.js").then((response) => response.blob()),
    fetchAsset("./runtime/zeroperl.wasm").then((response) => response.blob()),
    fetchAsset("./runtime/files.json").then((response) => response.blob()),
    fetchAsset("./runtime/render.pl").then((response) => response.text()),
  ]);
  return {
    workerUrl: URL.createObjectURL(new Blob([worker], { type: "text/javascript" })),
    runtimeUrl: URL.createObjectURL(new Blob([runtime], { type: "text/javascript" })),
    binary,
    archive,
    program,
  };
}

export class EngineClient {
  #parts?: ReturnType<typeof loadParts>;
  #worker?: Worker;
  #startup?: Promise<EngineVersion>;
  #queue = Promise.resolve();

  ready(): Promise<EngineVersion> {
    if (!this.#startup) this.#startup = this.#start();
    return this.#startup;
  }

  render(input: RenderInput): Promise<RenderResult> {
    const job = this.#queue.then(async () => {
      await this.ready();
      const reply = await this.#send({ kind: "render", input });
      if (reply.kind === "pg-error") throw new PgRenderFailure(reply.error);
      if (reply.kind !== "rendered") throw new Error("Unexpected response from the PG worker.");
      return reply.result;
    });
    this.#queue = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }

  async #start(): Promise<EngineVersion> {
    try {
      this.#parts ??= loadParts().catch((error: unknown) => {
        this.#parts = undefined;
        throw error;
      });
      const { workerUrl, ...parts } = await this.#parts;
      this.#worker = new Worker(workerUrl, { type: "module" });
      const reply = await this.#send({ kind: "start", parts });
      if (reply.kind !== "started") throw new Error("Could not start the PG worker.");
      return reply.version;
    } catch (error) {
      this.#discardWorker();
      throw error;
    }
  }

  #discardWorker(): void {
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#startup = undefined;
  }

  #send(request: EngineRequest): Promise<EngineReply> {
    const worker = this.#worker;
    if (!worker) return Promise.reject(new Error("The PG worker is unavailable."));
    return new Promise((resolve, reject) => {
      const cleanUp = (): void => {
        clearTimeout(timer);
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
      };
      const fail = (message: string, restart: boolean): void => {
        cleanUp();
        if (restart) this.#discardWorker();
        reject(new Error(message));
      };
      const timer = setTimeout(
        () => fail("PG did not finish in time. The editor can run the problem again.", true),
        DEADLINE,
      );
      worker.onmessage = ({ data }: MessageEvent<EngineReply>): void => {
        if (data.kind === "error") {
          fail(data.message, data.restart);
          return;
        }
        cleanUp();
        resolve(data);
      };
      worker.onerror = (event): void => fail(event.message || "The PG worker stopped.", true);
      worker.onmessageerror = (): void =>
        fail("The PG worker returned an unreadable response.", true);
      try {
        worker.postMessage(request);
      } catch (error) {
        fail(
          error instanceof Error ? error.message : "Could not send input to the PG worker.",
          true,
        );
      }
    });
  }
}
