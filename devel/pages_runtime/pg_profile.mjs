import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const cache = fileURLToPath(new URL("../../.cache/pg-pages/", import.meta.url));
export const pins = JSON.parse(
  await readFile(new URL("./dependencies.json", import.meta.url), "utf8"),
);
export const defaultProfile = "libretexts-adapt";
const id = process.env.PG_PROFILE ?? defaultProfile;

// ASVS 1.2.5 and 15.2.4: only configured profiles can become paths or upstream pins.
if (!Object.hasOwn(pins.pg, id)) {
  throw new Error(`Unknown PG_PROFILE "${id}". Choose ${Object.keys(pins.pg).join(" or ")}.`);
}

const root = resolve(cache, "pg-profiles", id);
export const profile = {
  ...pins.pg[id],
  id,
  pgDir: resolve(root, "pg"),
  runtimeDir: resolve(root, "runtime"),
  coreDir: resolve(root, "core"),
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const key = process.argv[2];
  if (!Object.hasOwn(profile, key)) throw new Error("Specify a PG profile field.");
  process.stdout.write(`${profile[key]}\n`);
}
