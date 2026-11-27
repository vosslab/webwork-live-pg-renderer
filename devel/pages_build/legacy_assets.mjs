import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// These are the smallest browser dependencies needed by the PG 2.17 widgets.
// Keep the published URLs used by PG as object keys in prepare_core.mjs; only
// their local, checksum-verified package archives are fetched here.
const packages = {
  jquery: {
    version: "3.7.1",
    integrity:
      "m4avr8yL8kmFN8psrbFFFmB/If14iN5o9nw/NgnnM+kybDJpRsAynV2BsfpTYrTRysYUdADVD7CkUUizgkpLfg==",
    files: { script: "dist/jquery.min.js", license: "LICENSE.txt" },
  },
  nestable2: {
    version: "1.6.0",
    integrity:
      "/jBy2FhAqik/yV1fYDqbP3OvGLb/wpjweg91UTzIREI+69hbqkKjJ9L+/FSBejYM0WMhvd2Q2p0+8XXetv0egA==",
    files: {
      script: "dist/jquery.nestable.min.js",
      style: "dist/jquery.nestable.min.css",
      license: "LICENSE",
    },
  },
  // WeBWorK 2.17 declares Bootstrap ^5.1.3.  The bundle includes Popper, which
  // Bootstrap.Tooltip requires, so no separate Popper payload is necessary.
  bootstrap: {
    version: "5.1.3",
    integrity:
      "fcQztozJ8jToQWXxVuEyXWW+dSo8AiXWKwiSSrKWsRB/Qt+Ewwza+JWoLKiTuQLaEPhdNAJ7+Dosc9DOIqNy7Q==",
    files: {
      script: "dist/js/bootstrap.bundle.min.js",
      style: "dist/css/bootstrap.min.css",
      license: "LICENSE",
    },
  },
  // Bootstrap's bundle embeds Popper.  Preserve its separate notice even
  // though it does not create a second browser payload.
  popper: {
    version: "2.10.2",
    tarball: "https://registry.npmjs.org/@popperjs/core/-/core-2.10.2.tgz",
    integrity:
      "IXf3XA7+XyN7CP9gGh/XB0UxVMlvARGEgGXLubFICsUMGz6Q+DU+i4gGlpOxTjKvXjkJDJC8YdqdKkDj9qZHEQ==",
    files: { license: "LICENSE.md" },
  },
  jsxgraph: {
    version: "1.4.4",
    integrity:
      "uqsQyx88IR1Z2sLVUOdUhAS2tBU291SQk+snLBh1vRypA3In06GBvUY/yXn4gSMM2xpZ5AsryRIE5Gmgx4bo/A==",
    files: {
      script: "distrib/jsxgraphcore.js",
      style: "distrib/jsxgraph.css",
      license: "LICENSE.MIT",
    },
  },
};

function sha512(bytes) {
  return createHash("sha512").update(bytes).digest("base64");
}

async function archive(cache, name, specification) {
  const path = join(cache, `${name.replace("/", "-")}-${specification.version}.tgz`);
  try {
    if (sha512(await readFile(path)) === specification.integrity) return path;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const url =
    specification.tarball ??
    `https://registry.npmjs.org/${name}/-/${name}-${specification.version}.tgz`;
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Legacy asset download failed (${response.status}): ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha512(bytes) !== specification.integrity)
    throw new Error(`Legacy asset checksum mismatch: ${name}@${specification.version}`);
  await writeFile(path, bytes);
  return path;
}

function extract(archivePath, file) {
  return execFileSync("tar", ["-xOzf", archivePath, `package/${file}`], {
    maxBuffer: 8 * 1024 * 1024,
  }).toString("utf8");
}

export async function legacyAssets(cache) {
  const downloads = join(cache, "downloads");
  await mkdir(downloads, { recursive: true });
  const archives = await Promise.all(
    Object.entries(packages).map(async ([name, specification]) => [
      name,
      await archive(downloads, name, specification),
    ]),
  );
  const content = Object.fromEntries(
    archives.map(([name, path]) => {
      const specification = packages[name];
      return [
        name,
        Object.fromEntries(
          Object.entries(specification.files).map(([kind, file]) => [kind, extract(path, file)]),
        ),
      ];
    }),
  );

  return {
    scripts: {
      "jquery.js": content.jquery.script,
      "bootstrap.js": content.bootstrap.script,
      "node_modules/jsxgraph/distrib/jsxgraphcore.js": content.jsxgraph.script,
      "https://cdnjs.cloudflare.com/ajax/libs/nestable2/1.6.0/jquery.nestable.min.js":
        content.nestable2.script,
    },
    styles: {
      "bootstrap.css": content.bootstrap.style,
      "node_modules/jsxgraph/distrib/jsxgraph.css": content.jsxgraph.style,
      "https://cdnjs.cloudflare.com/ajax/libs/nestable2/1.6.0/jquery.nestable.min.css":
        content.nestable2.style,
    },
    licenses: Object.entries(packages).map(
      ([name, specification]) => `${name} ${specification.version}\n${content[name].license}`,
    ),
  };
}
