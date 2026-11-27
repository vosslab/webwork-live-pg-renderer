import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const version = "16.5.7";
const releasePath = `Jmol/Version%2016.5/Jmol%20${version}`;
const releaseRoot = `jmol-${version}`;
const cache = fileURLToPath(new URL("../../.cache/pg-pages/downloads/", import.meta.url));
const output =
  process.argv[2] ??
  fileURLToPath(new URL("../../.cache/pg-pages/widgets/jsmol/", import.meta.url));

// Class files requested by all five offline lysozyme scenes, including rotation.
const classes = [
  "J/api/JmolDataManager.js",
  "J/api/JmolSelectionListener.js",
  "J/render/MeshRenderer.js",
  "J/renderbio/BioMeshRenderer.js",
  "J/shape/Mesh.js",
  "J/shape/MeshCollection.js",
  "J/translation/PO.js",
  "JV/DataManager.js",
  "core/corebio.z.js",
  "core/corejmol.z.js",
  "core/coreprop.z.js",
  "core/corescript.z.js",
  "core/coresurface.z.js",
  "core/coresym.z.js",
  "core/package.js",
];

function checksum(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function pinnedFile(name, url, digest) {
  const file = join(cache, name);
  try {
    if (checksum(await readFile(file)) === digest) return file;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  // Keep partial transfers beside the cache so publishing a verified file is atomic.
  const temporary = await mkdtemp(join(cache, ".jsmol-download-"));
  const pending = join(temporary, name);
  try {
    try {
      // Retry when the connection stalls, even if the full archive needs several minutes.
      execFileSync(
        "curl",
        [
          "--proto",
          "=https",
          "--proto-redir",
          "=https",
          "-fsSL",
          "--retry",
          "2",
          "--speed-limit",
          "1",
          "--speed-time",
          "30",
          "--output",
          pending,
          url,
        ],
        { stdio: ["ignore", "ignore", "pipe"] },
      );
    } catch (error) {
      const reason = error.stderr?.toString().trim() || error.message;
      throw new Error(`JSmol download failed for ${name} from ${url}: ${reason}`, { cause: error });
    }
    // ASVS 11.4.1: verify the versioned upstream distribution before unpacking.
    if (checksum(await readFile(pending)) !== digest)
      throw new Error(`JSmol input checksum mismatch for ${name} from ${url}`);
    await rename(pending, file);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  return file;
}

async function main() {
  await mkdir(cache, { recursive: true });
  const name = `Jmol-${version}-binary.tar.gz`;
  const archive = await pinnedFile(
    name,
    `https://downloads.sourceforge.net/project/jmol/${releasePath}/${name}`,
    "2f45a5f9f8c02743273c2db9a3d67d20487b055310ea5df1aa9a65df80f0c43d",
  );
  const model = await pinnedFile(
    "2LYZ.pdb",
    "https://files.rcsb.org/download/2LYZ.pdb",
    "722b8b6fb7d465ee577ad5af676f94c5a857360f1bee50559ce9c67af6399965",
  );
  const jqueryLicense = await pinnedFile(
    "jquery-3.7.1-LICENSE.txt",
    "https://raw.githubusercontent.com/jquery/jquery/3.7.1/LICENSE.txt",
    "d4db9ebe6f29f5168eac45ad713f055623ac5d0dcd5ba92da23d650ae012020d",
  );

  const temporary = await mkdtemp(join(tmpdir(), "pg-pages-jsmol-"));
  try {
    execFileSync("tar", [
      "-xzf",
      archive,
      "-C",
      temporary,
      `${releaseRoot}/jsmol.zip`,
      `${releaseRoot}/LICENSE.txt`,
      `${releaseRoot}/COPYRIGHT.txt`,
    ]);
    const release = join(temporary, releaseRoot);
    const classPaths = classes.map((name) => `j2s/${name}`);
    execFileSync("unzip", [
      "-q",
      join(release, "jsmol.zip"),
      "jsmol/JSmol.min.js",
      "jsmol/j2s/img/cursor_wait.gif",
      "jsmol/j2s/img/JSmol_spinner.gif",
      ...classPaths.map((name) => `jsmol/${name}`),
      "-d",
      temporary,
    ]);

    const viewer = join(temporary, "jsmol");
    const cursor = await readFile(join(viewer, "j2s/img/cursor_wait.gif"), "base64");
    const spinner = await readFile(join(viewer, "j2s/img/JSmol_spinner.gif"), "base64");
    const pack = {
      script: await readFile(join(viewer, "JSmol.min.js"), "utf8"),
      model: await readFile(model, "utf8"),
      cursor: `data:image/gif;base64,${cursor}`,
      spinner: `data:image/gif;base64,${spinner}`,
      classes: Object.fromEntries(
        await Promise.all(
          classPaths.map(async (name) => [name, await readFile(join(viewer, name), "utf8")]),
        ),
      ),
    };
    await mkdir(output, { recursive: true });
    await Promise.all([
      writeFile(join(output, "jsmol.json"), JSON.stringify(pack)),
      copyFile(join(release, "LICENSE.txt"), join(output, "LICENSE.txt")),
      copyFile(join(release, "COPYRIGHT.txt"), join(output, "COPYRIGHT.txt")),
      copyFile(jqueryLicense, join(output, "jquery-LICENSE.txt")),
      writeFile(
        join(output, "2LYZ-notice.txt"),
        "RCSB PDB entry 2LYZ\nhttps://doi.org/10.2210/pdb2LYZ/pdb\n\n" +
          `JSmol ${version} source release\n` +
          `https://sourceforge.net/projects/jmol/files/${releasePath}/Jmol-${version}-full.tar.gz/download\n`,
      ),
    ]);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  process.stdout.write(`JSmol ${version} and 2LYZ verified in ${output}\n`);
}

await main();
