export interface RdkitAssets {
  js: string;
  wasm: Uint8Array<ArrayBuffer>;
}

type RdkitFactory = (options?: Record<string, unknown>) => Promise<unknown>;

export function isRdkitUrl(url: string): boolean {
  return url === "https://unpkg.com/@rdkit/rdkit/dist/RDKit_minimal.js";
}

async function fetchRdkitAsset(name: string): Promise<Response> {
  const response = await fetch(new URL(`./widgets/rdkit/${name}`, document.baseURI));
  if (!response.ok) throw new Error(`Could not preload RDKit ${name} (HTTP ${response.status})`);
  return response;
}

export async function loadRdkit(): Promise<RdkitAssets> {
  const [js, wasm] = await Promise.all([
    fetchRdkitAsset("RDKit_minimal.js").then((response) => response.text()),
    fetchRdkitAsset("RDKit_minimal.wasm").then((response) => response.arrayBuffer()),
  ]);
  return { js, wasm: new Uint8Array(wasm) };
}

export function installRdkit(assets: RdkitAssets, runScript: (source: string) => void): void {
  runScript(assets.js);
  const scope = globalThis as typeof globalThis & { initRDKitModule?: RdkitFactory };
  const initialize = scope.initRDKitModule;
  if (typeof initialize !== "function")
    throw new Error("The local RDKit script did not initialize");

  let compiled: Promise<WebAssembly.Module> | undefined;
  // This RDKit build exposes Emscripten's instantiateWasm hook for local bytes.
  scope.initRDKitModule = async (options = {}): Promise<unknown> => {
    const module = await (compiled ??= WebAssembly.compile(assets.wasm));
    return initialize({
      ...options,
      instantiateWasm(
        imports: WebAssembly.Imports,
        receiveInstance: (instance: WebAssembly.Instance) => void,
      ): WebAssembly.Exports {
        const instance = new WebAssembly.Instance(module, imports);
        receiveInstance(instance);
        return instance.exports;
      },
    });
  };
}
