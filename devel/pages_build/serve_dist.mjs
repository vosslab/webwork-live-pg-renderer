import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Pass a port number from 1 to 65535.");
}

const root = await realpath(new URL("../../dist/", import.meta.url));
await stat(resolve(root, "index.html"));
const prefix = "/pg-renderer/";
const mime = new Map([
  [".css", "text/css; charset=utf-8"],
  [".gif", "image/gif"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
  [".wasm", "application/wasm"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
]);

createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
    if (!pathname.startsWith(prefix)) return response.writeHead(404).end();
    if (request.method !== "GET" && request.method !== "HEAD") {
      return response.writeHead(405).end();
    }
    const file = await realpath(resolve(root, pathname.slice(prefix.length) || "index.html"));
    if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) {
      return response.writeHead(404).end();
    }
    response.writeHead(200, {
      "Content-Type": mime.get(extname(file)) ?? "application/octet-stream",
    });
    if (request.method === "HEAD") return response.end();
    const stream = createReadStream(file);
    stream.on("error", () => response.destroy());
    stream.pipe(response);
  } catch {
    if (response.headersSent) return response.destroy();
    response.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`Serving http://127.0.0.1:${port}${prefix}`));
