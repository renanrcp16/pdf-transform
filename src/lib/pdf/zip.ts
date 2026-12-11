import JSZip from "jszip";
import { PDF_LIMITS, PdfError } from "./limits";
import { filenameKey } from "./names";
import type { DownloadItem, PdfBytes } from "./types";

export async function createZip(files: DownloadItem[], report: (percent: number) => void): Promise<PdfBytes> {
  if (files.length < 2 || files.length > PDF_LIMITS.outputFiles) {
    throw new PdfError("Invalid number of documents for ZIP download.");
  }

  const encoder = new TextEncoder();
  const names = new Set<string>();
  let totalBytes = 0;
  let maxZipBytes = 22;
  for (const { name, blob } of files) {
    const key = filenameKey(name);
    if (!name.endsWith(".pdf") || /[/\\\p{Cc}]/u.test(name) || names.has(key)) {
      throw new PdfError("Invalid or duplicate ZIP entry name.");
    }
    names.add(key);
    totalBytes += blob.size;
    // STORE keeps payload size fixed. Budget for both headers and Unicode name fields.
    maxZipBytes += blob.size + 512 + 6 * encoder.encode(name).byteLength;
  }
  if (totalBytes > PDF_LIMITS.outputBytes || maxZipBytes > PDF_LIMITS.zipBytes) {
    throw new PdfError("The ZIP download would be too large.");
  }

  const zip = new JSZip();
  for (const { name, blob } of files) zip.file(name, await blob.arrayBuffer());
  const bytes = await zip.generateAsync(
    { type: "arraybuffer", compression: "STORE", streamFiles: true },
    ({ percent }) => report(Math.floor(percent)),
  );
  if (bytes.byteLength > PDF_LIMITS.zipBytes) throw new PdfError("The ZIP download is too large.");
  return { name: "pdf-transform-results.zip", bytes };
}
