import { readdir, unlink, access } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
const standalone = path.resolve(".next/standalone");
// Next.js copies local dotenv inputs to standalone. Deployments use runtime env only.
for (const name of await readdir(standalone)) {
  if (name === ".env" || name.startsWith(".env."))
    await unlink(path.join(standalone, name));
}
for (const name of ["private-storage", ".local", ".git"]) {
  try {
    await access(path.join(standalone, name));
  } catch {
    continue;
  }
  throw new Error(`Local-only ${name} was included in the standalone output.`);
}
console.log("Standalone checked: local secrets and development data excluded.");
const standaloneRequire = createRequire(path.join(standalone, "server.js"));
const sharp = standaloneRequire("sharp");
const image = await sharp({
  create: { width: 2, height: 2, channels: 3, background: "#746098" },
})
  .webp()
  .toBuffer();
if (!image.length) throw new Error("Standalone image optimization failed.");
console.log("Standalone image optimization checked: WebP transform passed.");
