// Render one local PG or PGML file through the hosted browser renderer.

import { chromium } from "playwright";
import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";

const defaultBaseUrl = "https://vosslab.github.io/webwork-live-pg-renderer/";
const pgExtensions = new Set([".pg", ".pgml"]);
const inputLimit = 2 * 1024 * 1024;

function usage() {
  return [
    "Usage: node tools/render_pg.mjs --input <problem.pg> [options]",
    "",
    "Options:",
    "  -i, --input <path>      Local .pg or .pgml source file (required)",
    "  -s, --seed <number>     Problem seed from 1 through 999999 (default: 1234)",
    "      --instructor        Include instructor-only answer data",
    "      --base-url <url>    Hosted renderer URL, or loopback URL for testing",
    "  -h, --help              Print this help",
  ].join("\n");
}

function fail(message, exitCode) {
  const error = new Error(message);
  error.exitCode = exitCode;
  throw error;
}

function inputPath(value) {
  if (!value) fail("--input is required.", 64);
  const path = resolve(value);
  const extension = path.slice(path.lastIndexOf(".")).toLowerCase();
  if (!pgExtensions.has(extension)) fail("--input must name a .pg or .pgml file.", 64);
  const file = statSync(path, { throwIfNoEntry: false });
  if (!file) fail(`Input file does not exist: ${path}`, 64);
  if (!file.isFile()) fail(`Input path is not a file: ${path}`, 64);
  if (file.size > inputLimit) fail("Problem files must be 2 MiB or smaller.", 64);
  return path;
}

function rendererUrl(value) {
  let url;
  try {
    url = new URL(value ?? defaultBaseUrl);
  } catch {
    fail("--base-url must be an absolute HTTP or HTTPS URL.", 64);
  }
  if (url.username || url.password) fail("--base-url cannot include credentials.", 64);
  if (url.search || url.hash) fail("--base-url cannot include a query or fragment.", 64);
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  if (!value) return url;
  if (url.href === defaultBaseUrl) return url;
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    fail("--base-url is limited to an HTTP loopback URL for local testing.", 64);
  }
  return url;
}

function seedValue(value) {
  const seed = Number(value ?? "1234");
  if (!Number.isSafeInteger(seed) || seed < 1 || seed > 999999) {
    fail("--seed must be an integer from 1 through 999999.", 64);
  }
  return seed;
}

function isRendererRequest(url, base) {
  return url.origin === base.origin && url.pathname.startsWith(base.pathname);
}

function validResult(report, filename, seed, instructor) {
  if (report?.schemaVersion !== 1) return false;
  const ok = report.status === "ok";
  if (!ok && report.status !== "pg_error") return false;
  return (
    report.input?.filename === filename &&
    report.input.seed === seed &&
    report.input.instructor === instructor &&
    report.input.action === "render" &&
    typeof report.engine?.pgRelease === "string" &&
    report.flags?.error_flag === (ok ? 0 : 1) &&
    Array.isArray(report.debug?.pg_warn) &&
    Array.isArray(report.errors) &&
    (ok ? typeof report.renderedHTML === "string" : report.renderedHTML === null)
  );
}

async function waitForStatus(page, pattern, timeout, openingFile = false) {
  await page.waitForFunction(
    ({ source, openingFile }) => {
      const status = document.getElementById("status");
      const phase = status?.dataset.pgStatus ?? "";
      if (!new RegExp(source, "u").test(phase)) return false;
      return !openingFile || phase === "error" || status?.textContent?.startsWith("Opened ");
    },
    { source: pattern.source, openingFile },
    { timeout },
  );
}

async function render(path, baseUrl, seed, instructor) {
  const browser = await chromium.launch({
    headless: true,
    args: process.env.PW_CHROMIUM_SINGLE_PROCESS === "1" ? ["--single-process"] : [],
  });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    let offline = false;
    const blocked = [];
    await context.route("**/*", (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.protocol !== "http:" && requestUrl.protocol !== "https:")
        return route.continue();
      if (
        !offline &&
        route.request().method() === "GET" &&
        isRendererRequest(requestUrl, baseUrl)
      ) {
        return route.continue();
      }
      blocked.push(`${route.request().method()} ${requestUrl.origin}`);
      return route.abort();
    });
    await page.goto(baseUrl.href, { waitUntil: "domcontentloaded", timeout: 30_000 });
    if (!isRendererRequest(new URL(page.url()), baseUrl)) {
      fail("Renderer navigated away from the requested site.", 70);
    }
    const status = page.locator("#status");
    await waitForStatus(page, /^(?:ready|error)$/u, 60_000);
    if ((await status.getAttribute("data-pg-status")) !== "ready") {
      fail((await status.textContent()) ?? "The renderer did not start.", 70);
    }
    const downloadResult = page.getByRole("button", {
      name: "Download last result JSON",
      exact: true,
    });
    if ((await downloadResult.count()) !== 1) {
      fail("This renderer deployment does not support JSON results.", 70);
    }
    offline = true;
    await context.setOffline(true);
    await page.locator("#problem-file").setInputFiles(path);
    await waitForStatus(page, /^(?:ready|error)$/u, 5_000, true);
    if ((await status.getAttribute("data-pg-status")) !== "ready") {
      fail((await status.textContent()) ?? "The renderer could not open the input file.", 70);
    }
    if ((await page.locator("#filename").textContent()) !== basename(path)) {
      fail("The renderer did not open the requested input file.", 70);
    }
    await page.locator("#seed").fill(String(seed));
    if (instructor) await page.locator("#instructor").check();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await waitForStatus(page, /^(?:rendered|error)$/u, 42_000);
    if (!(await downloadResult.isEnabled())) {
      fail((await status.textContent()) ?? "The renderer did not produce a JSON result.", 70);
    }
    const [file] = await Promise.all([page.waitForEvent("download"), downloadResult.click()]);
    const downloadPath = await file.path();
    if (!downloadPath) fail("The renderer did not provide a downloadable JSON report.", 70);
    const text = await readFile(downloadPath, "utf8");
    const report = JSON.parse(text);
    if (!validResult(report, basename(path), seed, instructor)) {
      fail("The downloaded renderer result did not match the requested render.", 70);
    }
    if (blocked.length) fail(`Unexpected network request after startup: ${blocked[0]}`, 70);
    return report;
  } finally {
    await browser.close();
  }
}

async function main() {
  let args;
  try {
    args = parseArgs({
      options: {
        input: { type: "string", short: "i" },
        seed: { type: "string", short: "s" },
        instructor: { type: "boolean", default: false },
        "base-url": { type: "string" },
        help: { type: "boolean", short: "h", default: false },
      },
      strict: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fail(`${message}\n\n${usage()}`, 64);
  }
  if (args.values.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  const path = inputPath(args.values.input);
  const baseUrl = rendererUrl(args.values["base-url"]);
  const seed = seedValue(args.values.seed);
  const report = await render(path, baseUrl, seed, args.values.instructor);
  process.stdout.write(`${JSON.stringify(report)}\n`);
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const exitCode = error && typeof error === "object" && "exitCode" in error ? error.exitCode : 70;
  process.stderr.write(`render_pg: ${message}\n`);
  process.exitCode = typeof exitCode === "number" ? exitCode : 70;
}
