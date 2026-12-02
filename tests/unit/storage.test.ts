import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const filesystem = vi.hoisted(() => ({
  mkdir: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
}));
vi.mock("node:fs/promises", () => filesystem);
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class {
    send = vi.fn();
  },
  GetObjectCommand: class {},
  PutObjectCommand: class {},
}));
import { retrieveFile, storeFile } from "../../src/lib/storage";

describe("private filesystem storage boundary", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("STORAGE_DRIVER", "local");
    vi.stubEnv("LOCAL_STORAGE_PATH", "/private-library");
    filesystem.mkdir.mockResolvedValue(undefined);
    filesystem.writeFile.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    "../outside.pdf",
    "books/../../outside.pdf",
    "/etc/passwd",
    "C:\\secret.pdf",
    "books\\secret.pdf",
    "books/%2e%2e/secret.pdf",
  ])(
    "rejects traversal or platform-specific key %s before filesystem access",
    async (key) => {
      await expect(retrieveFile(key)).rejects.toThrow("Invalid storage key");
      expect(filesystem.readFile).not.toHaveBeenCalled();
    },
  );

  it("stores new private files without overwriting an existing object", async () => {
    const bytes = Buffer.from("test-authorized-content");
    await storeFile("books/test.pdf", bytes, "application/pdf");
    expect(filesystem.writeFile).toHaveBeenCalledWith(
      expect.stringMatching(/[\\/]private-library[\\/]books[\\/]test\.pdf$/),
      bytes,
      { flag: "wx" },
    );
  });

  it("cannot silently use local filesystem storage in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("S3_BUCKET", "");
    vi.stubEnv("S3_REGION", "");
    await expect(retrieveFile("books/test.pdf")).rejects.toThrow(
      "S3_BUCKET and S3_REGION required",
    );
    expect(filesystem.readFile).not.toHaveBeenCalled();
  });
});
