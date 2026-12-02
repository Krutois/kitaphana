import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { createWriteStream, createReadStream } from "node:fs";
import { mkdir, writeFile, readFile, cp } from "node:fs/promises";
import { createGzip, createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { once } from "node:events";
import { createInterface } from "node:readline";
import path from "node:path";

const db = new PrismaClient();
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const folder = path.resolve(".local/backups", stamp);
const quote = (name) => '"' + name.replaceAll('"', '""') + '"';
try {
  await mkdir(folder, { recursive: true });
  const key = randomBytes(32),
    iv = randomBytes(12);
  const keyFile = path.join(folder, "restore-key.bin");
  const archive = path.join(folder, "database.jsonl.gz.aes256gcm");
  await writeFile(keyFile, key, { mode: 0o600 });
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const gzip = createGzip();
  const output = pipeline(
    gzip,
    cipher,
    createWriteStream(archive, { mode: 0o600 }),
  );
  const inventory = [];
  const write = async (record) => {
    if (!gzip.write(JSON.stringify(record) + "\n")) await once(gzip, "drain");
  };
  await db.$transaction(
    async (tx) => {
      const tables =
        await tx.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`;
      const columns =
        await tx.$queryRaw`SELECT table_name,column_name,data_type,udt_name,is_nullable FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position`;
      const relations =
        await tx.$queryRaw`SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace`;
      await write({
        format: "KITAPHANA PostgreSQL logical snapshot v1",
        createdAt: stamp,
        isolation: "RepeatableRead",
        columns,
        relations,
      });
      for (const { tablename } of tables) {
        const rows = await tx.$queryRawUnsafe(
          `SELECT to_jsonb(t) AS row FROM public.${quote(tablename)} t`,
        );
        const hash = createHash("sha256");
        await write({ table: tablename, count: rows.length });
        for (const { row } of rows) {
          const encoded = JSON.stringify(row);
          hash.update(encoded + "\n");
          await write({ row });
        }
        inventory.push({
          table: tablename,
          rows: rows.length,
          sha256: hash.digest("hex"),
        });
      }
    },
    { isolationLevel: "RepeatableRead", timeout: 300000, maxWait: 30000 },
  );
  gzip.end();
  await output;
  const meta = {
    createdAt: stamp,
    format: "aes-256-gcm+gzip+jsonl",
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
    tables: inventory,
  };
  await writeFile(
    path.join(folder, "inventory.json"),
    JSON.stringify(meta, null, 2) + "\n",
  );
  const decipher = createDecipheriv("aes-256-gcm", await readFile(keyFile), iv);
  decipher.setAuthTag(Buffer.from(meta.tag, "hex"));
  const plaintext = createReadStream(archive)
    .pipe(decipher)
    .pipe(createGunzip());
  let current,
    count = 0,
    hash;
  const finishTable = () => {
    if (!current) return;
    const expected = inventory.find((item) => item.table === current);
    if (expected.rows !== count || expected.sha256 !== hash.digest("hex"))
      throw new Error("Backup round-trip verification failed");
  };
  for await (const line of createInterface({
    input: plaintext,
    crlfDelay: Infinity,
  })) {
    const entry = JSON.parse(line);
    if (entry.table) {
      finishTable();
      current = entry.table;
      count = 0;
      hash = createHash("sha256");
    }
    if (entry.row) {
      count++;
      hash.update(JSON.stringify(entry.row) + "\n");
    }
  }
  finishTable();
  const storage = path.resolve(
    process.env.LOCAL_STORAGE_PATH || "private-storage",
  );
  if (storage === folder || storage.startsWith(folder + path.sep))
    throw new Error("Invalid backup storage path");
  await cp(storage, path.join(folder, "private-storage"), {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  await writeFile(
    path.join(folder, "VERIFIED.json"),
    JSON.stringify(
      {
        verifiedAt: new Date().toISOString(),
        tables: inventory.length,
        rows: inventory.reduce((sum, item) => sum + item.rows, 0),
        decryptRoundTrip: true,
        privateStorageCopied: true,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      backup: path.relative(process.cwd(), folder),
      tables: inventory.length,
      rows: inventory.reduce((sum, item) => sum + item.rows, 0),
      verified: true,
      credentialsPrinted: false,
    }),
  );
} finally {
  await db.$disconnect();
}
