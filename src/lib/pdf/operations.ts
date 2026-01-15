import { PDFDocument, degrees } from "pdf-lib";
import type { ProcessedItem } from "@/lib/pdf/types";
import { buildOutputName } from "@/lib/pdf/utils";

async function fileToBytes(file: File) {
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Extract pages into a NEW PDF.
 * (This is essentially "keep these pages", unlike removePages which "drops pages".)
 */
export async function extractPagesFromPdf(
  file: File,
  pagesToKeep: Set<number>,
  onProgress?: (label?: string) => void
): Promise<ProcessedItem> {
  onProgress?.(`Loading "${file.name}"...`);

  const bytes = await fileToBytes(file);
  const src = await PDFDocument.load(bytes);

  const totalPages = src.getPageCount();

  // Filter to valid page numbers in range.
  const keep: number[] = [];
  for (const p of pagesToKeep) {
    if (p >= 1 && p <= totalPages) keep.push(p);
  }

  if (pagesToKeep.size > 0 && keep.length === 0) {
    throw new Error(
      `None of the selected pages exist in "${file.name}". It has ${totalPages} page(s).`
    );
  }

  // pdf-lib expects 0-based indices
  const keepIndices = keep.sort((a, b) => a - b).map((p) => p - 1);

  if (keepIndices.length === 0) {
    throw new Error("Please select at least one page to extract.");
  }

  const out = await PDFDocument.create();

  onProgress?.(`Copying selected pages for "${file.name}"...`);
  const copied = await out.copyPages(src, keepIndices);
  copied.forEach((p) => out.addPage(p));

  onProgress?.(`Saving "${file.name}"...`);
  const outBytes = await out.save();

  return {
    name: buildOutputName(file.name, ".extracted"),
    mime: "application/pdf",
    bytes: new Uint8Array(outBytes),
  };
}

/**
 * Rotate selected pages.
 *
 * @param angle Must be 90, 180, or 270.
 * @param pagesToRotate If empty => rotate ALL pages (nice UX).
 */
export async function rotatePagesInPdf(
  file: File,
  angle: 90 | 180 | 270,
  pagesToRotate: Set<number>,
  onProgress?: (label?: string) => void
): Promise<ProcessedItem> {
  onProgress?.(`Loading "${file.name}"...`);

  const bytes = await fileToBytes(file);
  const doc = await PDFDocument.load(bytes);

  const totalPages = doc.getPageCount();

  // If user didn't specify pages, rotate all.
  const rotateAll = pagesToRotate.size === 0;

  for (let i = 0; i < totalPages; i++) {
    const pageNumber = i + 1;
    const shouldRotate = rotateAll || pagesToRotate.has(pageNumber);
    if (!shouldRotate) continue;

    const page = doc.getPage(i);

    // Keep existing rotation and add new rotation.
    const current = page.getRotation().angle;
    const next = (current + angle) % 360;

    page.setRotation(degrees(next));
  }

  onProgress?.(`Saving "${file.name}"...`);
  const outBytes = await doc.save();

  return {
    name: buildOutputName(file.name, `.rotated-${angle}`),
    mime: "application/pdf",
    bytes: new Uint8Array(outBytes),
  };
}

/**
 * Reorder pages by a specific 1-based order array.
 * Example: order [3,1,2] => new PDF with page 3 then 1 then 2.
 */
export async function reorderPagesInPdf(
  file: File,
  order: number[],
  onProgress?: (label?: string) => void
): Promise<ProcessedItem> {
  onProgress?.(`Loading "${file.name}"...`);

  const bytes = await fileToBytes(file);
  const src = await PDFDocument.load(bytes);

  const totalPages = src.getPageCount();

  if (order.length === 0) {
    throw new Error("Please provide a page order like: 3,1,2,4");
  }

  // Validate: must be exactly all pages, with no duplicates, within range
  const unique = new Set(order);

  if (unique.size !== order.length) {
    throw new Error("Page order contains duplicates.");
  }

  if (order.some((p) => p < 1 || p > totalPages)) {
    throw new Error(`Page order must be between 1 and ${totalPages}.`);
  }

  if (order.length !== totalPages) {
    throw new Error(
      `Page order must contain exactly ${totalPages} numbers (one per page).`
    );
  }

  const indices = order.map((p) => p - 1);

  const out = await PDFDocument.create();

  onProgress?.(`Copying pages for "${file.name}"...`);
  const copied = await out.copyPages(src, indices);
  copied.forEach((p) => out.addPage(p));

  onProgress?.(`Saving "${file.name}"...`);
  const outBytes = await out.save();

  return {
    name: buildOutputName(file.name, ".reordered"),
    mime: "application/pdf",
    bytes: new Uint8Array(outBytes),
  };
}

/**
 * Split a PDF into multiple PDFs.
 *
 * Modes:
 * - splitEachPage: one output PDF per page
 * - splitGroups: outputs based on groups of pages (each group => one PDF)
 */
export async function splitPdfEachPage(
  file: File,
  onProgress?: (done: number, total: number, label?: string) => void
): Promise<ProcessedItem[]> {
  const bytes = await fileToBytes(file);
  const src = await PDFDocument.load(bytes);

  const totalPages = src.getPageCount();
  const out: ProcessedItem[] = [];

  for (let i = 0; i < totalPages; i++) {
    onProgress?.(
      i,
      totalPages,
      `Splitting "${file.name}" (page ${i + 1}/${totalPages})...`
    );

    const one = await PDFDocument.create();
    const [copied] = await one.copyPages(src, [i]);
    one.addPage(copied);

    const outBytes = await one.save();

    out.push({
      name: buildOutputName(file.name, `.page-${i + 1}`),
      mime: "application/pdf",
      bytes: new Uint8Array(outBytes),
    });
  }

  onProgress?.(totalPages, totalPages, `Finished splitting "${file.name}".`);
  return out;
}

export async function splitPdfByGroups(
  file: File,
  groups: Set<number>[],
  onProgress?: (done: number, total: number, label?: string) => void
): Promise<ProcessedItem[]> {
  if (groups.length === 0) {
    throw new Error('Please provide split groups like: "1-3,4-6,10".');
  }

  const bytes = await fileToBytes(file);
  const src = await PDFDocument.load(bytes);

  const totalPages = src.getPageCount();

  // Convert each group set to a sorted 0-based array, validate.
  const normalized = groups.map((set, idx) => {
    const arr = Array.from(set)
      .filter((p) => p >= 1 && p <= totalPages)
      .sort((a, b) => a - b)
      .map((p) => p - 1);

    if (arr.length === 0) {
      throw new Error(
        `Group #${idx + 1} has no valid pages for "${
          file.name
        }" (it has ${totalPages} page(s)).`
      );
    }

    return arr;
  });

  const out: ProcessedItem[] = [];

  for (let i = 0; i < normalized.length; i++) {
    const indices = normalized[i];
    onProgress?.(
      i,
      normalized.length,
      `Creating split #${i + 1}/${normalized.length}...`
    );

    const doc = await PDFDocument.create();
    const copied = await doc.copyPages(src, indices);
    copied.forEach((p) => doc.addPage(p));

    const outBytes = await doc.save();

    out.push({
      name: buildOutputName(file.name, `.split-${i + 1}`),
      mime: "application/pdf",
      bytes: new Uint8Array(outBytes),
    });
  }

  onProgress?.(
    normalized.length,
    normalized.length,
    `Finished splitting "${file.name}".`
  );
  return out;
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
