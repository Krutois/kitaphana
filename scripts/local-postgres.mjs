import "dotenv/config";
import EmbeddedPostgres from "embedded-postgres";
import { access, mkdir, cp, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

if (!process.env.DATABASE_URL)
  throw new Error("Run npm run setup:local first.");
const url = new URL(process.env.DATABASE_URL);
if (!["127.0.0.1", "localhost"].includes(url.hostname))
  throw new Error("db:local only starts a loopback development database.");
const database = url.pathname.slice(1);
if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(database))
  throw new Error("Invalid local database name.");
// Native Windows PostgreSQL cannot initialize UTF-8 in some non-ASCII paths.
// A workspace-specific ASCII cache avoids moving or changing the user's project.
const workspaceId = createHash("sha256")
  .update(process.cwd())
  .digest("hex")
  .slice(0, 12);
const databaseDir =
  process.platform === "win32" && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "KITAPHANA", workspaceId, "postgres")
    : path.resolve(".local/postgres");
await mkdir(path.dirname(databaseDir), { recursive: true });
const pg = new EmbeddedPostgres({
  databaseDir,
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  port: Number(url.port || 54329),
  persistent: true,
  authMethod: "scram-sha-256",
  postgresFlags: ["-h", "127.0.0.1"],
  initdbFlags: [
    "--encoding=UTF8",
    "--locale-provider=builtin",
    "--builtin-locale=C.UTF-8",
  ],
  onLog: () => {},
  onError: (error) => console.error(String(error)),
});
if (process.platform === "win32") {
  // Both the executable and data path must be ASCII for this native Windows build.
  const runtime = path.join(path.dirname(databaseDir), "runtime-18.6");
  const marker = path.join(runtime, ".ready");
  try {
    await access(marker);
  } catch {
    const source = path.resolve(
      path.dirname(
        fileURLToPath(import.meta.resolve("@embedded-postgres/windows-x64")),
      ),
      "../native",
    );
    await cp(source, runtime, { recursive: true });
    await writeFile(marker, "18.6\n");
  }
  const execute = (name, args) =>
    new Promise((resolve, reject) => {
      const child = spawn(path.join(runtime, "bin", `${name}.exe`), args, {
        cwd: runtime,
        windowsHide: true,
        env: { ...process.env, LC_MESSAGES: "C" },
        stdio: name === "pg_ctl" ? "ignore" : ["ignore", "pipe", "pipe"],
      });
      let output = "";
      child.stdout?.on("data", (chunk) => {
        output += chunk.toString();
      });
      child.stderr?.on("data", (chunk) => {
        output += chunk.toString();
      });
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`${name} failed (${code}): ${output}`)),
      );
    });
  pg.initialise = async () => {
    const passwordFile = path.join(
      path.dirname(databaseDir),
      ".pg-bootstrap-password",
    );
    await writeFile(passwordFile, decodeURIComponent(url.password) + "\n", {
      mode: 0o600,
    });
    try {
      await execute("initdb", [
        "-D",
        databaseDir,
        "--username",
        decodeURIComponent(url.username),
        "--pwfile",
        passwordFile,
        "--auth=scram-sha-256",
        "--encoding=UTF8",
        "--locale-provider=builtin",
        "--builtin-locale=C.UTF-8",
        "--lc-messages=C",
      ]);
    } finally {
      await unlink(passwordFile);
    }
  };
  pg.start = () =>
    execute("pg_ctl", [
      "start",
      "-D",
      databaseDir,
      "-l",
      path.join(path.dirname(databaseDir), "postgres.log"),
      "-o",
      `-h 127.0.0.1 -p ${Number(url.port || 54329)}`,
      "-w",
    ]);
  pg.stop = () =>
    execute("pg_ctl", ["stop", "-D", databaseDir, "-m", "fast", "-w"]);
}
try {
  await access(path.join(databaseDir, "PG_VERSION"));
} catch {
  await pg.initialise();
}
await pg.start();
const client = pg.getPgClient("postgres", "127.0.0.1");
await client.connect();
try {
  const existing = await client.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [database],
  );
  if (!existing.rowCount) await client.query(`CREATE DATABASE "${database}"`);
} finally {
  await client.end();
}
console.log(
  `Local PostgreSQL ready on 127.0.0.1:${url.port || 54329}. Database: ${database}. Keep this terminal open; Ctrl+C stops it.`,
);
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 60000);
