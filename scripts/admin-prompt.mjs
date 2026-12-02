import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { spawn } from "node:child_process";
const prompt = createInterface({
  input: process.stdin,
  output: process.stdout,
});
const email = (await prompt.question("Administrator email: ")).trim();
const name = (await prompt.question("Display name: ")).trim();
prompt.close();
if (!process.stdin.isTTY)
  throw new Error(
    "Use an interactive terminal or run the documented environment-based bootstrap.",
  );
process.stdout.write("Password (12–72 UTF-8 bytes, hidden): ");
const password = await new Promise((resolve) => {
  let value = "";
  process.stdin.setRawMode(true);
  process.stdin.resume();
  const listener = (chunk) => {
    const text = chunk.toString("utf8");
    if (text.includes("\u0003")) {
      process.stdin.setRawMode(false);
      process.exit(130);
    }
    if (text.includes("\r") || text.includes("\n")) {
      process.stdin.off("data", listener);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
      resolve(value);
      return;
    }
    if (text === "\u007f" || text === "\b") value = value.slice(0, -1);
    else if (!text.startsWith("\u001b")) value += text;
  };
  process.stdin.on("data", listener);
});
const child = spawn(
  process.execPath,
  ["--import", "tsx", "scripts/create-admin.ts"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      ADMIN_EMAIL: email,
      ADMIN_NAME: name || "Library administrator",
      ADMIN_PASSWORD: password,
    },
  },
);
child.on("exit", (code) => process.exit(code || 0));
