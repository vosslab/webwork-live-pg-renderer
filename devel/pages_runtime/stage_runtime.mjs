import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { browserConfig } from "../../src/perl/browser_config.mjs";
import { cache, pins, profile } from "./pg_profile.mjs";

const run = promisify(execFile);
const perlSource = fileURLToPath(new URL("../../src/perl/", import.meta.url));
const output = profile.runtimeDir;
const selectedWasm = process.argv[2];

async function downloadPinned(name, [url, expected], extension) {
  const archiveDir = resolve(cache, "archives");
  await mkdir(archiveDir, { recursive: true });
  const archive = resolve(archiveDir, `${name}-${expected}.${extension}`);
  if (
    !(await access(archive).then(
      () => true,
      () => false,
    ))
  ) {
    const download = `${archive}-${process.pid}.tmp`;
    try {
      await run("curl", ["-fsSL", "--retry", "2", "--max-time", "180", "-o", download, url]);
      await rename(download, archive);
    } finally {
      await rm(download, { force: true });
    }
  }
  const actual = createHash("sha256")
    .update(await readFile(archive))
    .digest("hex");
  if (actual !== expected) {
    await rm(archive);
    throw new Error(`Checksum mismatch for ${name}.`);
  }
  return archive;
}

async function extractPinned(name, pin, target) {
  const stamp = resolve(target, ".pages-sha256");
  if ((await readFile(stamp, "utf8").catch(() => "")) === pin[1]) return target;
  const archive = await downloadPinned(name, pin, "tar.gz");
  const scratch = `${target}-${process.pid}.tmp`;
  await mkdir(scratch, { recursive: true });
  try {
    await run("tar", ["-xzf", archive, "--strip-components=1", "-C", scratch]);
    await writeFile(resolve(scratch, ".pages-sha256"), pin[1]);
    await rm(target, { recursive: true, force: true });
    await rename(scratch, target);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  return target;
}

const pg = await extractPinned(
  "pg",
  [`https://codeload.github.com/openwebwork/pg/tar.gz/${profile.revision}`, profile.sha256],
  profile.pgDir,
);
const version = await readFile(resolve(pg, "VERSION"), "utf8");
const reportedRelease = /^\$PG_VERSION\s*=\s*['"]([^'"]+)/m.exec(version)?.[1];
if (reportedRelease !== profile.release) {
  throw new Error(`PG archive for ${profile.id} reports an unexpected release: ${reportedRelease}`);
}

if (selectedWasm === "--pg-only") {
  console.log(pg);
} else {
  const archiveTasks = Object.entries(pins.perl).map(async ([name, pin]) => [
    name,
    await extractPinned(name, pin, resolve(cache, "perl", name)),
  ]);
  const [runtime, modules, apacheLicense] = await Promise.all([
    extractPinned("zeroperl-ts", pins["zeroperl-ts"], resolve(cache, "zeroperl-ts")),
    Promise.all(archiveTasks),
    downloadPinned("apache-license", pins["apache-license"], "txt"),
  ]);

  const files = Object.create(null);
  async function include(guest, host) {
    files[guest] = (await readFile(host)).toString("base64");
  }
  async function includeTree(guest, host) {
    for (const item of (await readdir(host, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const target = `${guest}/${item.name}`;
      const source = resolve(host, item.name);
      if (item.isDirectory()) await includeTree(target, source);
      else if (item.isFile() && /\.(?:pl|pm|mo|po)$/.test(item.name)) await include(target, source);
    }
  }

  await include("/pg/VERSION", resolve(pg, "VERSION"));
  await includeTree("/pg/lib", resolve(pg, "lib"));
  await includeTree("/pg/macros", resolve(pg, "macros"));
  await includeTree("/adapter/lib", resolve(perlSource, "compat"));
  if (profile.id === "libretexts-adapt") {
    await include("/pg/conf/pg_defaults.dist.yml", resolve(pg, "conf/pg_defaults.dist.yml"));
    await include("/pg/conf/pg_config.yml", resolve(perlSource, "legacy/pg_config.yml"));
    await includeTree("/adapter/lib", resolve(perlSource, "legacy/lib"));
  } else {
    const defaults = resolve(pg, "conf/pg_config.dist.yml");
    await include("/pg/conf/pg_config.dist.yml", defaults);
    files["/pg/conf/pg_config.yml"] = Buffer.from(
      browserConfig(await readFile(defaults, "utf8")),
    ).toString("base64");
  }
  const notices = [
    `WeBWorK PG ${profile.release}\n${await readFile(resolve(pg, "LICENSE"), "utf8")}`,
    `@6over3/zeroperl-ts 1.0.10 by 6over3 (adapted to run in a Web Worker)\n${await readFile(apacheLicense, "utf8")}`,
  ];
  const perlNotices = {
    "Class-Accessor": "Copyright 2017 Marty Pauley",
    "Tie-IxHash": "Copyright (c) 1995 Gurusamy Sarathy",
    "UUID-Tiny": "Copyright (C) 2009, 2010, 2013 Christian Augustin",
    JSON: "Copyright 2005–2013 Makamaka Hannyaharamitu",
  };
  for (const [name, directory] of modules) {
    if (name === "Mojolicious") {
      for (const file of ["Base", "BaseUtil", "ByteStream", "Collection", "DOM", "JSON", "Util"]) {
        await include(`/adapter/lib/Mojo/${file}.pm`, resolve(directory, "lib/Mojo", `${file}.pm`));
      }
      await includeTree("/adapter/lib/Mojo/DOM", resolve(directory, "lib/Mojo/DOM"));
      await include(
        "/adapter/lib/Mojo/resources/html_entities.txt",
        resolve(directory, "lib/Mojo/resources/html_entities.txt"),
      );
    } else if (name === "URI") {
      await include("/adapter/lib/URI/Escape.pm", resolve(directory, "lib/URI/Escape.pm"));
    } else if (name === "Types-Serialiser") {
      await include("/adapter/lib/Types/Serialiser.pm", resolve(directory, "Serialiser.pm"));
      await includeTree("/adapter/lib/Types/Serialiser", resolve(directory, "Serialiser"));
    } else if (name !== "common-sense") {
      await includeTree("/adapter/lib", resolve(directory, "lib"));
    }
    const copyright = perlNotices[name]
      ? `${perlNotices[name]}\nDistributed under the same terms as Perl itself.`
      : await readFile(
          resolve(directory, name === "Types-Serialiser" ? "COPYING" : "LICENSE"),
          "utf8",
        );
    notices.push(`${name}\n${copyright}`);
  }

  const wrapper = await readFile(resolve(runtime, "dist/esm/index.js"), "utf8");
  const windowCheck = 'typeof window<"u"&&typeof document<"u"';
  if (!wrapper.includes(windowCheck)) throw new Error("Unexpected pinned ZeroPerl wrapper.");
  const wasm = selectedWasm && resolve(selectedWasm);
  const destinationWasm = resolve(cache, "runtime/zeroperl.wasm");
  await access(wasm || destinationWasm);
  await mkdir(output, { recursive: true });
  const stamp = resolve(output, ".pages-sha256");
  await rm(stamp, { force: true });
  if (wasm && wasm !== destinationWasm) await copyFile(wasm, destinationWasm);
  // shortcut: the pinned loader detects windows only, use its fetch branch in the worker until upstream supports workers.
  await writeFile(resolve(output, "runtime.js"), wrapper.replace(windowCheck, 'typeof fetch<"u"'));
  await writeFile(resolve(output, "files.json"), JSON.stringify(files));
  await copyFile(resolve(perlSource, "render.pl"), resolve(output, "render.pl"));
  await writeFile(resolve(output, "LICENSES.txt"), notices.join("\n\n"));
  await writeFile(stamp, profile.sha256);
  console.log(output);
}
