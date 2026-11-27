import { execFileSync } from "node:child_process";
import { access, copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const url = new URL(process.env["CAPTURE_URL"] ?? "http://127.0.0.1:8000/pg-renderer/");
const destination = resolve(root, "docs/screenshots/renderer_editor.webp");
const example = resolve(root, "docs/examples/microscope_scale.pg");

await access(resolve(root, "dist/index.html"));
await mkdir(resolve(root, "docs/screenshots"), { recursive: true });
if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) {
  throw new Error("CAPTURE_URL must be a local http URL.");
}
const temp = await mkdtemp("/tmp/webwork-pg-renderer-capture-");
const png = join(temp, "renderer_editor.png");
const webp = join(temp, "renderer_editor.webp");

try {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    await page.locator("#status[data-pg-status='ready']").waitFor({ timeout: 60_000 });
    if ((await page.locator("#status").textContent()) !== "Ready · PG 2.17+") {
      throw new Error("The README capture requires the libretexts-adapt PG 2.17+ build.");
    }
    await page.locator("#problem-file").setInputFiles(example);
    await page.getByRole("spinbutton", { name: "Seed" }).fill("1234");
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await page.locator("#status[data-pg-status='rendered']").waitFor({ timeout: 42_000 });
    const preview = page.frameLocator('iframe[title="Problem preview"]');
    const answer = preview.getByRole("textbox");
    if ((await answer.inputValue()) !== "") throw new Error("The numeric field must start empty.");
    const cell = (await preview.locator("#problem-body").textContent())?.match(
      /cell measures (\d+) mm across/u,
    )?.[1];
    if (!cell) throw new Error("The microscope example did not render a cell measurement.");
    await answer.fill(String(Number(cell) * 2));
    await preview.getByRole("button", { name: "Submit Answers", exact: true }).click();
    await page
      .locator("#status")
      .filter({ hasText: "Answers checked." })
      .waitFor({ timeout: 42_000 });
    await preview.locator("#problem-score[data-score='1']").waitFor({ timeout: 42_000 });
    console.log(`Seed 1234 rendered ${cell} mm and accepts ${Number(cell) * 2} micrometers.`);
    await page.screenshot({ path: png, animations: "disabled" });
  } finally {
    await browser.close();
  }
  execFileSync("cwebp", ["-quiet", "-q", "90", png, "-o", webp], { stdio: "inherit" });
  await copyFile(webp, destination);
  console.log(`Wrote ${destination}`);
} finally {
  await rm(temp, { recursive: true, force: true });
}
