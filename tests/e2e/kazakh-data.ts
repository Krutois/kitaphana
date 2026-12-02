import { readFile } from "node:fs/promises";

export type KazakhRecord = {
  externalId: string;
  title: string;
  sourceUrl: string;
  languageCode: string;
  authors: { name: string }[];
  rights: { status: string; license: string; evidenceUrl: string };
  files: { format: string; sha256: string; contentFile: string }[];
  rawMetadata?: Record<string, unknown>;
};

export async function kazakhManifest() {
  const filename =
    process.env.KAZAKH_READING_MANIFEST ?? "data/sources/kazakh-reading.json";
  return JSON.parse(await readFile(filename, "utf8")) as {
    provider: "KAZAKH_VERIFIED";
    records: KazakhRecord[];
  };
}

export const normalizedText = (value: string) =>
  value.normalize("NFC").replace(/\s+/gu, " ").trim();
