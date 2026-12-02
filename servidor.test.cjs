const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createServer } = require("./servidor.cjs");
test("servidor local entrega el modelo, WASM, módulos y fuentes con MIME correcto", async (t) => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const [file, type] of [
    ["/", "text/html"],
    ["/vendor/three/three.module.js", "text/javascript"],
    ["/vendor/mediapipe/vision_bundle.mjs", "text/javascript"],
    ["/vendor/mediapipe/wasm/vision_wasm_internal.wasm", "application/wasm"],
    [
      "/vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm",
      "application/wasm",
    ],
    ["/vendor/mediapipe/hand_landmarker.task", "application/octet-stream"],
    ["/vendor/fonts/font-0.ttf", "font/ttf"],
  ]) {
    const response = await fetch(origin + file, { method: "HEAD" });
    assert.equal(response.status, 200, file);
    assert.ok(response.headers.get("content-type").startsWith(type));
    assert.ok(Number(response.headers.get("content-length")) > 0);
    assert.match(
      response.headers.get("content-security-policy"),
      /connect-src 'self'/,
    );
  }
  assert.equal((await fetch(origin + "/%2e%2e%5cREADME.md")).status, 404);
  assert.equal((await fetch(origin + "/", { method: "POST" })).status, 405);
  assert.equal(
    (await fetch(origin + "/laboratorio.css")).headers.get(
      "x-content-type-options",
    ),
    "nosniff",
  );
  assert.equal(
    (await fetch(origin + "/laboratorio.css")).headers.get("referrer-policy"),
    "no-referrer",
  );
});
