/// <reference types="node" />
import { defineConfig } from "@playwright/test";

const port = process.env["PW_PORT"] ?? "4173";
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error("PW_PORT must be a port number.");
}
const baseURL = `http://127.0.0.1:${port}/pg-renderer/`;
const browserName = process.env["PW_BROWSER"] ?? "chromium";
if (browserName !== "chromium" && browserName !== "firefox" && browserName !== "webkit") {
  throw new Error("PW_BROWSER must be chromium, firefox, or webkit.");
}

export default defineConfig({
  testDir: "tests/playwright",
  testIgnore: ["**/_temp*", "**/dist_*/**"],
  timeout: 120_000,
  workers: 1,
  reporter: "list",
  use: {
    baseURL,
    browserName,
    headless: true,
    serviceWorkers: "block",
    actionTimeout: 10_000,
    launchOptions:
      browserName === "chromium"
        ? {
            executablePath: process.env["PW_CHROMIUM_EXECUTABLE"],
            args: process.env["PW_CHROMIUM_SINGLE_PROCESS"] === "1" ? ["--single-process"] : [],
          }
        : {},
  },
  webServer: {
    command: `node devel/pages_build/serve_dist.mjs ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
