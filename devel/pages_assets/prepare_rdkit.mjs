import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const version = "2026.9.3";
const packageUrl = `https://registry.npmjs.org/@rdkit/rdkit/-/rdkit-${version}.tgz`;
const licenseUrl = "https://raw.githubusercontent.com/rdkit/rdkit/Release_2026_09_3/license.txt";
const packageSha512 =
  "f79b5140ebffa2e55d8b5df6bee2c91a24c58415a47c23376d300d1d677a97b701ae88a56e435fadfa5a2a248cba210bcb68bdf131758119e505369e75b5d7ab";
const files = {
  "RDKit_minimal.js": "e6ba26be4e7c14935fade921d7576cb9a4f81741ad7575cc3e69435bf9330ed8",
  "RDKit_minimal.wasm": "64836395649f16aa1247341f0ec6b2fabb023fd86f2e6a70744559c472e38dfb",
  LICENSE: "daeb8d194502cbcf34c05c39541a0d02be65bc9bada5b891c1974cd24e9fca30",
};
const output = fileURLToPath(new URL("../../.cache/pg-pages/widgets/rdkit/", import.meta.url));

function digest(content, algorithm) {
  return createHash(algorithm).update(content).digest("hex");
}

async function download(url) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`RDKit download failed (${response.status}): ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

async function matchesCache(name, expected) {
  try {
    return digest(await readFile(join(output, name)), "sha256") === expected;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

const entries = Object.entries(files);
if (
  !(await Promise.all(entries.map(([name, expected]) => matchesCache(name, expected)))).every(
    Boolean,
  )
) {
  const [archive, license] = await Promise.all([download(packageUrl), download(licenseUrl)]);
  // ASVS 11.4.1 and 15.2.4: verify the pinned publisher archive before extracting it.
  if (digest(archive, "sha512") !== packageSha512)
    throw new Error("RDKit package checksum mismatch");
  const assets = entries.map(([name, expected]) => {
    const content =
      name === "LICENSE"
        ? license
        : execFileSync("tar", ["-xOzf", "-", `package/dist/${name}`], {
            input: archive,
            maxBuffer: 16 * 1024 * 1024,
          });
    if (digest(content, "sha256") !== expected) throw new Error(`RDKit checksum mismatch: ${name}`);
    return [name, content];
  });
  await mkdir(output, { recursive: true });
  await Promise.all(assets.map(([name, content]) => writeFile(join(output, name), content)));
}
console.log(`RDKit ${version} verified in ${output}`);
