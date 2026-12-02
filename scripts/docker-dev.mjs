import { spawnSync, spawn } from "node:child_process";
for (const args of [
  ["run", "db:migrate"],
  ["run", "db:seed"],
]) {
  const result = spawnSync("npm", args, { stdio: "inherit", env: process.env });
  if (result.status !== 0) process.exit(result.status || 1);
}
const app = spawn(
  "node",
  ["node_modules/next/dist/bin/next", "dev", "--hostname", "0.0.0.0"],
  { stdio: "inherit", env: process.env },
);
process.on("SIGTERM", () => app.kill("SIGTERM"));
process.on("SIGINT", () => app.kill("SIGINT"));
app.on("exit", (code) => process.exit(code || 0));
