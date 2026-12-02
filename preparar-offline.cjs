// Run once with internet to restore or update the bundled, pinned dependencies.
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const root = __dirname;
const cdn = "https://cdn.jsdelivr.net/npm/";
const assets = [
  [
    "vendor/fonts/DM-Sans-OFL.txt",
    "https://raw.githubusercontent.com/google/fonts/main/ofl/dmsans/OFL.txt",
  ],
  [
    "vendor/fonts/Space-Grotesk-OFL.txt",
    "https://raw.githubusercontent.com/google/fonts/main/ofl/spacegrotesk/OFL.txt",
  ],
  ["vendor/three/three.module.js", cdn + "three@0.160.0/build/three.module.js"],
  ["vendor/three/LICENSE.txt", cdn + "three@0.160.0/LICENSE"],
  [
    "vendor/mediapipe/vision_bundle.mjs",
    cdn + "@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs",
  ],
  [
    "vendor/mediapipe/LICENSE.txt",
    "https://raw.githubusercontent.com/google-ai-edge/mediapipe/master/LICENSE",
  ],
  ...[
    "vision_wasm_internal.js",
    "vision_wasm_internal.wasm",
    "vision_wasm_nosimd_internal.js",
    "vision_wasm_nosimd_internal.wasm",
  ].map((name) => [
    "vendor/mediapipe/wasm/" + name,
    cdn + "@mediapipe/tasks-vision@0.10.14/wasm/" + name,
  ]),
  [
    "vendor/mediapipe/hand_landmarker.task",
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  ],
];
const manifest = [];
async function download(relative, url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`${response.status}: ${url}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.length) throw new Error("Archivo vacío: " + relative);
  const destination = path.join(root, relative);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, data);
  manifest.push({
    file: relative,
    url,
    bytes: data.length,
    sha256: crypto.createHash("sha256").update(data).digest("hex"),
  });
  console.log(`${relative} (${Math.round(data.length / 1024)} KB)`);
  return data;
}
async function main() {
  // Keep the browser's SIMD and non-SIMD variants so both work offline.
  for (let i = 0; i < assets.length; i += 3)
    await Promise.all(
      assets.slice(i, i + 3).map(([file, url]) => download(file, url)),
    );
  const fontUrl =
    "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600&display=swap";
  const fontResponse = await fetch(fontUrl, {
    signal: AbortSignal.timeout(60000),
  });
  if (!fontResponse.ok) throw new Error("No se pudieron descargar las fuentes");
  let css = await fontResponse.text();
  const urls = [
    ...new Set(
      [...css.matchAll(/url\((https:\/\/[^)]+)\)/g)].map((match) => match[1]),
    ),
  ];
  for (let i = 0; i < urls.length; i++) {
    const extension = new URL(urls[i]).pathname.endsWith(".woff2")
      ? "woff2"
      : "ttf";
    const filename = `font-${i}.${extension}`;
    await download("vendor/fonts/" + filename, urls[i]);
    css = css.split(urls[i]).join("./" + filename);
  }
  await fs.writeFile(path.join(root, "vendor/fonts/fonts.css"), css);
  await fs.writeFile(
    path.join(root, "vendor/manifest.json"),
    JSON.stringify(
      {
        versions: { three: "0.160.0", mediapipe: "0.10.14" },
        assets: manifest,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "Dependencias locales listas. Ya puedes desconectar internet y ejecutar: node servidor.cjs",
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
