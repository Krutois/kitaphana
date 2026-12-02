import { randomBytes } from "node:crypto";
import { access, writeFile } from "node:fs/promises";
try {
  await access(".env");
  console.log("Existing .env preserved.");
} catch {
  const password = randomBytes(24).toString("hex");
  const secret = randomBytes(48).toString("hex");
  await writeFile(
    ".env",
    `DATABASE_URL=postgresql://kitaphana_local:${password}@127.0.0.1:54329/kitaphana?schema=public\nNEXTAUTH_URL=http://127.0.0.1:3000\nNEXTAUTH_SECRET=${secret}\nSTORAGE_DRIVER=local\nLOCAL_STORAGE_PATH=private-storage\nTRUST_PROXY=false\n`,
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Created ignored .env with random local secrets. No credentials printed.",
  );
}
