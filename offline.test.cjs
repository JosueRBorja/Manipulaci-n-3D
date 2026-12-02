const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
test("las dependencias locales están completas y coinciden con su hash", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(__dirname, "vendor/manifest.json")),
  );
  for (const asset of manifest.assets) {
    const data = fs.readFileSync(path.join(__dirname, asset.file));
    assert.equal(data.length, asset.bytes, asset.file);
    assert.equal(
      crypto.createHash("sha256").update(data).digest("hex"),
      asset.sha256,
      asset.file,
    );
  }
  for (const variant of [
    "vision_wasm_internal.wasm",
    "vision_wasm_nosimd_internal.wasm",
  ]) {
    const binary = fs.readFileSync(
      path.join(__dirname, "vendor/mediapipe/wasm", variant),
    );
    assert.equal(binary.subarray(0, 4).toString("hex"), "0061736d");
  }
  assert.ok(
    fs.statSync(path.join(__dirname, "vendor/mediapipe/hand_landmarker.task"))
      .size > 1000000,
  );
});
test("la aplicación y las fuentes no dependen de direcciones externas", () => {
  for (const file of [
    "3d.html",
    "laboratorio.js",
    "modelos.js",
    "seguimiento.mjs",
    "interaccion.mjs",
    "historial.mjs",
    "escena.mjs",
    "detector-cliente.mjs",
    "detector-manos.worker.js",
    "mundo-red.js",
    "holograma.js",
    "laboratorio.css",
    "vendor/fonts/fonts.css",
  ]) {
    assert.doesNotMatch(
      fs.readFileSync(path.join(__dirname, file), "utf8"),
      /https?:\/\//,
      file,
    );
  }
});
