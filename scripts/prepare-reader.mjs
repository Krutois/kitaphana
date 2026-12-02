import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
const root = process.cwd();
await mkdir(path.join(root, "public/pdfjs"), { recursive: true });
await cp(
  path.join(root, "node_modules/pdfjs-dist/LICENSE"),
  path.join(root, "public/pdfjs/LICENSE"),
);
for (const entry of [
  "build/pdf.worker.min.mjs",
  "cmaps",
  "standard_fonts",
  "wasm",
]) {
  await cp(
    path.join(root, "node_modules/pdfjs-dist", entry),
    path.join(root, "public/pdfjs", entry.replace("build/", "")),
    { recursive: true },
  );
}
console.log("PDF.js worker and font resources prepared.");
