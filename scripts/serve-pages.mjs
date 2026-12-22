import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";

/**
 * Serves out/ the way GitHub Pages does: folders answer with their index.html, a folder without its last slash is
 * redirected, and anything unknown gets 404.html with status 404.
 *
 *   node scripts/serve-pages.mjs [port]
 */
const out = resolve(import.meta.dirname, "..", "out");
const port = Number(process.argv[2] ?? 3100);

const types = {
  ".bin": "application/octet-stream",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
};

const kind = (path) => statSync(path, { throwIfNoEntry: false });

/** What to answer for a path: a file and its status, or where to go instead. */
function find(pathname) {
  const path = resolve(join(out, pathname));
  if (path !== out && !path.startsWith(out + sep)) return { status: 404, file: join(out, "404.html") };
  if (kind(path)?.isDirectory() && kind(join(path, "index.html"))) {
    return pathname.endsWith("/") ? { status: 200, file: join(path, "index.html") } : { status: 301, to: `${pathname}/` };
  }
  if (!pathname.endsWith("/")) {
    for (const file of [path, `${path}.html`]) if (kind(file)?.isFile()) return { status: 200, file };
  }
  return { status: 404, file: join(out, "404.html") };
}

if (!kind(join(out, "index.html"))) {
  console.error("There is no out/index.html yet. Run `npm run build:pages` first.");
  process.exit(1);
}

createServer((request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { allow: "GET, HEAD" }).end();
    return;
  }
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  const answer = find(pathname);
  if (answer.to) {
    response.writeHead(answer.status, { location: encodeURI(answer.to) + url.search }).end();
    return;
  }
  response.writeHead(answer.status, {
    "cache-control": "no-cache",
    "content-length": statSync(answer.file).size,
    "content-type": types[extname(answer.file).toLowerCase()] ?? "application/octet-stream",
  });
  if (request.method === "HEAD") response.end();
  else createReadStream(answer.file).pipe(response);
}).listen(port, "127.0.0.1", () => console.log(`out/ is at http://127.0.0.1:${port}`));
