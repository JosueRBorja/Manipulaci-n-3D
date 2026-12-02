// Local-only static server; no dependencies or camera data handling.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = __dirname;
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};
function createServer() {
  return http.createServer((request, response) => {
    if (!["GET", "HEAD"].includes(request.method)) {
      response
        .writeHead(405, {
          Allow: "GET, HEAD",
          "X-Content-Type-Options": "nosniff",
        })
        .end();
      return;
    }
    let relative;
    try {
      relative = decodeURIComponent(
        new URL(request.url, "http://localhost").pathname,
      );
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (relative === "/") relative = "/3d.html";
    const filename = path.resolve(root, "." + relative);
    const relativeToRoot = path.relative(root, filename);
    if (
      relativeToRoot.startsWith(".." + path.sep) ||
      relativeToRoot === ".." ||
      path.isAbsolute(relativeToRoot) ||
      !types[path.extname(filename)]
    ) {
      response.writeHead(404).end();
      return;
    }
    fs.readFile(filename, (error, data) => {
      if (error) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        "Content-Type": types[path.extname(filename)],
        "Content-Length": data.length,
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "connect-src 'self'; font-src 'self'; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      });
      response.end(request.method === "HEAD" ? undefined : data);
    });
  });
}
module.exports = { createServer };
if (require.main === module) {
  const server = createServer();
  server.on("error", (error) => {
    console.error(
      error.code === "EADDRINUSE"
        ? "El puerto 8001 está ocupado. Cierra el servidor anterior con Ctrl+C y vuelve a ejecutar."
        : error.message,
    );
    process.exitCode = 1;
  });
  server.listen(8001, "127.0.0.1", () =>
    console.log(
      "Neuro listo sin internet: http://127.0.0.1:8001/3d.html\nPara detener: Ctrl+C",
    ),
  );
}
