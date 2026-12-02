import { PDFDocument } from "pdf-lib";
import { retrieveFile } from "./storage";
import { ApiError } from "./security";

export async function validatePdf(bytes: Buffer) {
  try {
    if (
      bytes.length > 25 * 1024 * 1024 ||
      !bytes.subarray(0, 8).toString().startsWith("%PDF-")
    )
      throw new Error();
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    const pages = document.getPageCount();
    if (!pages || pages > 100000) throw new Error();
    return pages;
  } catch {
    throw new ApiError(
      400,
      "INVALID_PDF",
      "The PDF is damaged, encrypted, or unsupported.",
    );
  }
}
const counts = new Map<string, Promise<number>>();
export async function pdfPageCount(file: {
  storageKey: string;
  checksum: string;
}) {
  const key = `${file.storageKey}:${file.checksum}`;
  let result = counts.get(key);
  if (!result) {
    if (counts.size >= 16) counts.delete(counts.keys().next().value!);
    result = retrieveFile(file.storageKey).then(validatePdf);
    counts.set(key, result);
    void result.catch(() => counts.delete(key));
  }
  return result;
}
