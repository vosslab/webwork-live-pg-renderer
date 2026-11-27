import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "sass";
import { legacyAssets } from "./legacy_assets.mjs";
import { cache, profile } from "../pages_runtime/pg_profile.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const pgRoot = profile.pgDir;
const htdocs = join(pgRoot, "htdocs");
const output = profile.coreDir;

const nodeScripts = [
  "node_modules/jsxgraph/distrib/jsxgraphcore.js",
  "node_modules/sortablejs/Sortable.min.js",
];

const pgStyles = [
  "js/DragNDrop/dragndrop",
  "js/GraphTool/graphtool",
  "js/Problem/problem",
  "js/UnionTables/union-tables",
];

async function readText(path) {
  return readFile(path, "utf8");
}

async function inlineStyleImages(css, sourceDirectory) {
  const images = css.matchAll(
    /url\((['"]?)(images\/[\w.-]+\.svg|\/pg_files\/images\/[\w.-]+\.jpg)\1\)/g,
  );
  let embedded = css;

  for (const [url, , path] of images) {
    const upstream = path.replace("/pg_files/", "");
    const directory = path.startsWith("/") ? htdocs : sourceDirectory;
    const image = await readFile(join(directory, upstream));
    const mime = upstream.endsWith(".svg") ? "image/svg+xml" : "image/jpeg";
    embedded = embedded.replace(url, `url("data:${mime};base64,${image.toString("base64")}")`);
  }

  return embedded;
}

async function packageNotices() {
  const lock = JSON.parse(await readText(join(root, "package-lock.json")));
  const licenses = [`WeBWorK PG\n${await readText(join(pgRoot, "LICENSE"))}`];

  for (const [path, pkg] of Object.entries(lock.packages)) {
    if (!path.startsWith("node_modules/") || pkg.dev || path.startsWith("node_modules/@types/")) {
      continue;
    }

    const directory = join(root, path);
    const notices =
      path === "node_modules/jsxgraph"
        ? ["LICENSE.MIT"]
        : (await readdir(directory)).filter((name) => /^LICEN[SC]E(?:[.-].+)?$/i.test(name));
    if (!notices.length) throw new Error(`Missing license notice for ${path}.`);

    for (const notice of notices.sort()) {
      const text = await readText(join(directory, notice));
      licenses.push(`${path.slice("node_modules/".length)} ${pkg.version} (${notice})\n${text}`);
    }
  }

  return licenses.join("\n\n");
}

async function prepareCore() {
  const legacy = profile.id === "libretexts-adapt";
  const assets = legacy ? await legacyAssets(cache) : { scripts: {}, styles: {}, licenses: [] };
  const scripts = { ...assets.scripts };
  const styles = { ...assets.styles };
  const graphDirectory = legacy ? "js/apps/GraphTool" : "js/GraphTool";
  const graphScripts = legacy
    ? ["graphtool.js", "pointtool.js", "quadratictool.js", "cubictool.js"].map(
        (name) => `${graphDirectory}/${name}`,
      )
    : (await readdir(join(htdocs, graphDirectory)))
        .filter((name) => name.endsWith(".js"))
        .sort()
        .map((name) => `${graphDirectory}/${name}`);
  const pgScripts = legacy
    ? ["js/apps/DragNDrop/dragndrop.js", ...graphScripts]
    : ["js/DragNDrop/dragndrop.js", "js/RadioButtons/RadioButtons.js", ...graphScripts];
  for (const path of pgScripts) scripts[path] = await readText(join(htdocs, path));

  if (!legacy) {
    for (const path of nodeScripts) scripts[path] = await readText(join(root, path));
    const jsxgraphCss = "node_modules/jsxgraph/distrib/jsxgraph.css";
    styles[jsxgraphCss] = await readText(join(root, jsxgraphCss));
  }
  const styleNames = legacy
    ? ["js/apps/DragNDrop/dragndrop", "js/apps/GraphTool/graphtool", "js/apps/Problem/problem"]
    : pgStyles;
  for (const path of styleNames) {
    const source = join(htdocs, `${path}.${legacy && path.endsWith("dragndrop") ? "css" : "scss"}`);
    const css =
      legacy && path.endsWith("dragndrop")
        ? await readText(source)
        : compile(source, { style: "compressed" }).css;
    styles[`${path}.css`] = await inlineStyleImages(css, dirname(source));
  }

  // The combined SVG component includes the font data needed after going offline.
  const mathjax = await readText(join(root, "node_modules/mathjax/es5/tex-svg-full.js"));
  const notices = legacy
    ? [await packageNotices(), ...assets.licenses].join("\n\n")
    : await packageNotices();

  await mkdir(output, { recursive: true });
  await rm(join(output, ".pages-sha256"), { force: true });
  await writeFile(join(output, "LICENSES.txt"), notices);
  await writeFile(join(output, "core.json"), JSON.stringify({ mathjax, scripts, styles }));
  await writeFile(join(output, ".pages-sha256"), profile.sha256);
}

await prepareCore();
