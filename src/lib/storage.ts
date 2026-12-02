import { mkdir, readFile, writeFile, open, stat } from "node:fs/promises";
import path from "node:path";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
const keyPattern = /^[a-zA-Z0-9][a-zA-Z0-9/_\-.]{0,240}$/;
function localPath(key: string) {
  if (!keyPattern.test(key) || key.includes(".."))
    throw new Error("Invalid storage key");
  // Local development files stay outside the production bundle; production uses S3.
  return path.join(
    /* turbopackIgnore: true */ process.env.LOCAL_STORAGE_PATH ??
      path.join(process.cwd(), "private-storage"),
    key,
  );
}
function s3() {
  if (!process.env.S3_BUCKET || !process.env.S3_REGION)
    throw new Error("S3_BUCKET and S3_REGION required");
  return new S3Client({
    region: process.env.S3_REGION,
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  });
}
const localStorageEnabled = () =>
  process.env.STORAGE_DRIVER === "local" &&
  (process.env.NODE_ENV !== "production" ||
    (process.env.KITAPHANA_LOCAL_SERVER === "true" &&
      process.env.HOSTNAME === "127.0.0.1"));
export async function storeFile(key: string, buffer: Buffer, mimeType: string) {
  if (localStorageEnabled()) {
    const target = localPath(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, buffer, { flag: "wx" });
  } else
    await s3().send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
        ServerSideEncryption: "AES256",
      }),
    );
}
export async function retrieveFile(key: string) {
  if (localStorageEnabled()) return readFile(localPath(key));
  const result = await s3().send(
    new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }),
  );
  if (!result.Body) throw new Error("File unavailable");
  return Buffer.from(await result.Body.transformToByteArray());
}
export async function storedFileSize(key: string) {
  if (localStorageEnabled()) return (await stat(localPath(key))).size;
  const response = await s3().send(
    new HeadObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }),
  );
  if (response.ContentLength === undefined) throw new Error("File unavailable");
  return response.ContentLength;
}
export async function retrieveFileRange(
  key: string,
  start: number,
  end: number,
) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    end - start + 1 > 25 * 1024 * 1024
  )
    throw new Error("Invalid storage range");
  if (localStorageEnabled()) {
    const file = await open(localPath(key), "r");
    try {
      const buffer = Buffer.alloc(end - start + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const read = await file.read(
          buffer,
          offset,
          buffer.length - offset,
          start + offset,
        );
        if (!read.bytesRead) throw new Error("File changed during read");
        offset += read.bytesRead;
      }
      return buffer;
    } finally {
      await file.close();
    }
  }
  const response = await s3().send(
    new GetObjectCommand({
      Bucket: process.env.S3_BUCKET,
      Key: key,
      Range: `bytes=${start}-${end}`,
    }),
  );
  if (!response.Body) throw new Error("File unavailable");
  const buffer = Buffer.from(await response.Body.transformToByteArray());
  if (buffer.length !== end - start + 1)
    throw new Error("Unexpected storage range");
  return buffer;
}
