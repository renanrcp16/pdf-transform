import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const root = resolve("out");
const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
const headerRules = config.headers.map(({ source, headers }) => ({
  path: new RegExp(`^${source}$`),
  headers: Object.fromEntries(headers.map(({ key, value }) => [key, value])),
}));
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};
const port = Number(process.env.PORT ?? 4173);
await stat(resolve(root, "index.html"));

createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    for (const rule of headerRules) {
      if (rule.path.test(pathname)) {
        for (const [key, value] of Object.entries(rule.headers)) response.setHeader(key, value);
      }
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }

    let path = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
    if (!path.startsWith(root + sep) || pathname.includes("\\")) {
      response.writeHead(404).end();
      return;
    }

    const isFile = async (candidate) => (await stat(candidate).catch(() => null))?.isFile();
    if (!await isFile(path) && !extname(path) && await isFile(`${path}.html`)) path += ".html";
    if (!await isFile(path)) {
      path = resolve(root, "404.html");
      response.statusCode = 404;
      response.removeHeader("Cache-Control");
    }
    response.setHeader("Content-Type", contentTypes[extname(path)] ?? "application/octet-stream");
    if (request.method === "HEAD") response.end();
    else {
      const stream = createReadStream(path);
      stream.on("error", () => response.destroy());
      stream.pipe(response);
    }
  } catch {
    response.writeHead(400).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`Static export at http://127.0.0.1:${port}`));
