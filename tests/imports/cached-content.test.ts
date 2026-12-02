import { beforeEach, describe, expect, it, vi } from "vitest";
import path from "node:path";

const filesystem = vi.hoisted(() => ({
  realpath: vi.fn(),
  stat: vi.fn(),
  readFile: vi.fn(),
}));
vi.mock("node:fs/promises", () => filesystem);

import { readCachedContent } from "@/lib/imports/manifest";

describe("cached source bytes (isolated filesystem fixture)", () => {
  const base = path.resolve("data/sources/files");
  const file = path.join(base, "gutenberg/pg1342.epub");
  beforeEach(() => {
    filesystem.realpath.mockImplementation(async (value: string) => value);
    filesystem.stat.mockResolvedValue({ isFile: () => true, size: 18 });
    filesystem.readFile.mockResolvedValue(Buffer.from("QA fixture bytes"));
  });

  it("reads only the resolved regular file under the trusted cache", async () => {
    const bytes = await readCachedContent("gutenberg/pg1342.epub");
    expect(bytes).toEqual(Buffer.from("QA fixture bytes"));
    expect(filesystem.readFile).toHaveBeenCalledWith(file);
  });

  it("rejects a symlink escaping the source cache before reading bytes", async () => {
    filesystem.realpath.mockImplementation(async (value: string) =>
      value === file ? path.resolve("private-storage/stolen.epub") : base,
    );
    await expect(readCachedContent("gutenberg/pg1342.epub")).rejects.toThrow(
      /outside/,
    );
    expect(filesystem.readFile).not.toHaveBeenCalled();
  });

  it.each([0, 25 * 1024 * 1024 + 1])(
    "rejects invalid file size %i before allocating contents",
    async (size) => {
      filesystem.stat.mockResolvedValue({ isFile: () => true, size });
      await expect(readCachedContent("gutenberg/pg1342.epub")).rejects.toThrow(
        /size/,
      );
      expect(filesystem.readFile).not.toHaveBeenCalled();
    },
  );

  it("rejects a directory instead of a book file", async () => {
    filesystem.stat.mockResolvedValue({ isFile: () => false, size: 20 });
    await expect(readCachedContent("gutenberg/pg1342.epub")).rejects.toThrow();
    expect(filesystem.readFile).not.toHaveBeenCalled();
  });

  it("rejects lexical traversal without touching the filesystem", async () => {
    await expect(readCachedContent("../book.epub")).rejects.toThrow();
    expect(filesystem.realpath).not.toHaveBeenCalled();
    expect(filesystem.readFile).not.toHaveBeenCalled();
  });
});
