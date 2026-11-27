export interface JsmolAssets {
  script: string;
  model: string;
  cursor: string;
  spinner: string;
  classes: Record<string, string>;
}

interface ViewerInfo {
  script: string;
  [key: string]: unknown;
}

interface JmolApplet {
  _cover(covered: boolean): void;
}

interface JmolViewer {
  _tracker?: string;
  _applets: Record<string, JmolApplet | undefined>;
  _getFileData(
    url: string,
    callback?: ((source: string) => void) | null,
    process?: boolean,
  ): unknown;
  getAppletHtml(id: string, info: ViewerInfo): string;
}

const viewerUrl = "https://chemapps.stolaf.edu/jmol/jsmol/JSmol.min.js";
const classesUrl = "https://chemapps.stolaf.edu/jmol/jsmol/j2s/";
const modelLoad = "load https://files.rcsb.org/download/2LYZ.pdb;";
const spinnerMarker = "pg-pages-jsmol-spinner";

export function isJsmolUrl(url: string): boolean {
  return url === viewerUrl;
}

export async function loadJsmol(): Promise<JsmolAssets> {
  const response = await fetch(new URL("./widgets/jsmol/jsmol.json", document.baseURI));
  if (!response.ok) throw new Error(`Could not preload JSmol (HTTP ${response.status})`);
  return response.json() as Promise<JsmolAssets>;
}

export function installJsmol(
  assets: JsmolAssets,
  runScript: (source: string) => void,
  reportScriptError: (message: string) => void,
): void {
  runScript(assets.script);
  const scope = globalThis as typeof globalThis & {
    Jmol?: JmolViewer;
    JU?: { SB: { newS(source: string): unknown } };
  };
  const viewer = scope.Jmol;
  if (!viewer) throw new Error("The local JSmol script did not initialize");
  delete viewer._tracker;
  viewer._getFileData = (url, callback, process): unknown => {
    const key = url.startsWith(classesUrl) ? `j2s/${url.slice(classesUrl.length)}` : "";
    const source = assets.classes[key];
    if (typeof source !== "string") {
      const message = `JSmol asset unavailable offline: ${url}`;
      reportScriptError(message);
      throw new Error(message);
    }
    if (callback) {
      queueMicrotask(() => callback(source));
      return null;
    }
    return process ? scope.JU?.SB.newS(source) : source;
  };

  const getAppletHtml = viewer.getAppletHtml.bind(viewer);
  viewer.getAppletHtml = (id, info): string => {
    // A model URL cannot be resolved against the opaque frame's document URL.
    const model = `load data "model 2LYZ"\n${assets.model}\nend "model 2LYZ";`;
    const html = getAppletHtml(id, {
      ...info,
      script: info.script.replace(modelLoad, () => model),
      deferApplet: true,
      appletLoadingImage: spinnerMarker,
    });
    // JSmol normally starts on an inline image error handler blocked by the preview's CSP.
    queueMicrotask(() => viewer._applets[id]?._cover(false));
    // JSmol's final ID placeholder replacement would corrupt a base64 image.
    return html
      .replace(spinnerMarker, () => assets.spinner)
      .replace(`${classesUrl}img/cursor_wait.gif`, () => assets.cursor);
  };
}
