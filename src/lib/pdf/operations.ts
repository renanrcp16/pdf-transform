/**
 * All heavy PDF work lives here.
 * UI should stay thin: validate input, call these operations, show progress.
 */

import { PDFDocument } from "pdf-lib";
import type { ProcessedItem } from "@/lib/pdf/types";
import { buildOutputName } from "@/lib/pdf/utils";

/**
 * Helper: read a File into bytes.
 */
async function fileToBytes(file: File) {
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Merge many PDFs into a single PDF.
 *
 * @param files Input PDF files in the exact order the user wants.
 * @param onProgress Callback for UI progress.
 */
export async function mergePdfs(
  files: File[],
  onProgress?: (done: number, total: number, label?: string) => void
): Promise<ProcessedItem> {
  const total = files.length;
  let done = 0;

  // Output PDF
  const outDoc = await PDFDocument.create();

  for (const f of files) {
    onProgress?.(done, total, `Loading "${f.name}"...`);

    const bytes = await fileToBytes(f);
    const doc = await PDFDocument.load(bytes);

    // Copy all pages from this doc to output
    const pageIndices = doc.getPageIndices();
    const copied = await outDoc.copyPages(doc, pageIndices);
    copied.forEach((p) => outDoc.addPage(p));

    done += 1;
    onProgress?.(done, total, `Added "${f.name}".`);
  }

  onProgress?.(done, total, "Saving merged PDF...");
  const outBytes = await outDoc.save();

  return {
    name: "merged.pdf",
    mime: "application/pdf",
    bytes: new Uint8Array(outBytes),
  };
}

/**
 * Remove selected pages from ONE PDF.
 *
 * @param file Input PDF file.
 * @param pagesToRemove A set of 1-based page numbers to remove.
 * @param onProgress Optional UI progress callback (used for multi-file batches).
 */
export async function removePagesFromPdf(
  file: File,
  pagesToRemove: Set<number>,
  onProgress?: (label?: string) => void
): Promise<ProcessedItem> {
  onProgress?.(`Loading "${file.name}"...`);

  const bytes = await fileToBytes(file);
  const src = await PDFDocument.load(bytes);

  const totalPages = src.getPageCount();

  // Convert user-facing 1-based pages into safe logic.
  // Ignore pages outside range, but we also validate "all pages removed" later.
  const remove = new Set<number>();
  for (const p of pagesToRemove) {
    if (p >= 1 && p <= totalPages) remove.add(p);
  }

  // If the user typed only out-of-range pages, that's probably a mistake.
  if (pagesToRemove.size > 0 && remove.size === 0) {
    throw new Error(
      `None of the selected pages exist in "${file.name}". It has ${totalPages} page(s).`
    );
  }

  // Create output doc and copy only pages that are NOT removed.
  const out = await PDFDocument.create();

  const keepIndices: number[] = [];
  for (let i = 0; i < totalPages; i++) {
    const pageNumber = i + 1; // user-facing
    if (!remove.has(pageNumber)) keepIndices.push(i);
  }

  if (keepIndices.length === 0) {
    throw new Error(
      `You removed all pages from "${file.name}". At least one page must remain.`
    );
  }

  onProgress?.(`Copying pages for "${file.name}"...`);

  const copied = await out.copyPages(src, keepIndices);
  copied.forEach((p) => out.addPage(p));

  onProgress?.(`Saving "${file.name}"...`);
  const outBytes = await out.save();

  return {
    name: buildOutputName(file.name, ".without-pages"),
    mime: "application/pdf",
    bytes: new Uint8Array(outBytes),
  };
}
