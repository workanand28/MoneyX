import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const tesseractEntry = require.resolve("tesseract.js");
const tesseractDirectory = resolve(dirname(tesseractEntry), "..");
const coreEntry = createRequire(tesseractEntry).resolve("tesseract.js-core");
const coreDirectory = dirname(coreEntry);
const publicDirectory = join(projectRoot, "public", "tesseract");
const corePublicDirectory = join(publicDirectory, "core");

const coreAssets = [
  "tesseract-core-lstm.wasm.js",
  "tesseract-core-lstm.wasm",
  "tesseract-core-simd-lstm.wasm.js",
  "tesseract-core-simd-lstm.wasm",
  "tesseract-core-relaxedsimd-lstm.wasm.js",
  "tesseract-core-relaxedsimd-lstm.wasm",
];

mkdirSync(corePublicDirectory, { recursive: true });

copyFileSync(
  join(tesseractDirectory, "dist", "worker.min.js"),
  join(publicDirectory, "worker.min.js"),
);
copyFileSync(
  join(tesseractDirectory, "LICENSE.md"),
  join(publicDirectory, "TESSERACT-LICENSE.md"),
);
copyFileSync(
  join(coreDirectory, "LICENSE"),
  join(corePublicDirectory, "LICENSE"),
);

for (const asset of coreAssets) {
  copyFileSync(join(coreDirectory, asset), join(corePublicDirectory, asset));
}
