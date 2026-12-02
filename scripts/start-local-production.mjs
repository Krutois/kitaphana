import "dotenv/config";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { cp } from "node:fs/promises";

await cp(".next/static", ".next/standalone/.next/static", { recursive: true });
await cp("public", ".next/standalone/public", { recursive: true });

// The standalone server changes cwd; retain the configured local storage root.
process.env.LOCAL_STORAGE_PATH = path.resolve(
  process.env.LOCAL_STORAGE_PATH || "private-storage",
);
process.env.HOSTNAME = "127.0.0.1";
process.env.KITAPHANA_LOCAL_SERVER = "true";
await import(pathToFileURL(path.resolve(".next/standalone/server.js")).href);
