import { degrees, DecompressionBombError, EncryptedPDFError, PDFDocument, PDFRawStream } from "@pdfme/pdf-lib";
import { PDF_LIMITS, PdfError, validateInputSizes, validateSelectionLength } from "./limits";
import { outputName, uniqueOutputNames } from "./names";
import { parseSelection } from "./selection";
import type { PdfBytes, PdfOperation } from "./types";

type ReportProgress = (done: number, total: number, label: string) => void;

async function loadPdf(file: File) {
  const buffer = await file.arrayBuffer();
  const decoder = new TextDecoder();
  const header = decoder.decode(buffer.slice(0, 16));
  const tail = decoder.decode(buffer.slice(Math.max(0, buffer.byteLength - 1024)));
  const eof = tail.replace(/[\s\p{Cc}]+$/u, "").endsWith("%%EOF");
  if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(header) || !eof) {
    throw new PdfError("Invalid or incomplete PDF. Check the file and try again.");
  }
  try {
    return await PDFDocument.load(buffer, {
      ignoreEncryption: false,
      throwOnInvalidObject: true,
      updateMetadata: false,
    });
  } catch (error) {
    if (error instanceof EncryptedPDFError) {
      throw new PdfError("Encrypted or password-protected PDFs are unsupported.");
    }
    if (error instanceof DecompressionBombError) {
      throw new PdfError("A decoded PDF stream is too large.");
    }
    throw new PdfError("This PDF is damaged or uses an unsupported structure.");
  }
}

async function copyPages(target: PDFDocument, source: PDFDocument, indices: number[]) {
  for (const page of await target.copyPages(source, indices)) target.addPage(page);
}

export async function processPdfs(files: File[], operation: PdfOperation, report: ReportProgress) {
  validateInputSizes(files);
  const { mode } = operation;
  const singleFile = mode === "split" || mode === "extract" || mode === "reorder";
  if ((singleFile && files.length !== 1) || files.length < (mode === "merge" ? 2 : 1)) {
    throw new PdfError("Select the required number of input PDFs for this operation.");
  }
  if ("pages" in operation) validateSelectionLength(operation.pages);
  if (mode === "split" && operation.groups !== null) validateSelectionLength(operation.groups);
  if (mode === "rotate" && ![90, 180, 270].includes(operation.angle)) {
    throw new PdfError("Select a valid rotation angle.");
  }

  const outputs: PdfBytes[] = [];
  let inputPages = 0;
  let outputBytes = 0;
  const merged = mode === "merge" ? await PDFDocument.create() : null;

  async function save(doc: PDFDocument, name: string) {
    if (outputs.length >= PDF_LIMITS.outputFiles) throw new PdfError("Too many output documents.");
    let streamBytes = 0;
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
      if (object instanceof PDFRawStream) streamBytes += object.getContentsSize();
      if (outputBytes + streamBytes > PDF_LIMITS.outputBytes) {
        throw new PdfError("Combined PDF output is too large.");
      }
    }
    const bytes = await doc.save();
    outputBytes += bytes.byteLength;
    if (outputBytes > PDF_LIMITS.outputBytes) throw new PdfError("Combined PDF output is too large.");
    outputs.push({ name, bytes: bytes.buffer as ArrayBuffer });
  }

  for (const [index, file] of files.entries()) {
    if (mode !== "split") report(index, files.length, `Loading "${file.name}"...`);
    const source = await loadPdf(file);
    let count: number;
    try {
      count = source.catalog.Pages().Count().asNumber();
    } catch {
      throw new PdfError("This PDF has an invalid page structure.");
    }
    if (count > PDF_LIMITS.inputPages - inputPages) {
      throw new PdfError(`Too many input pages. Max total: ${PDF_LIMITS.inputPages}.`);
    }
    try {
      count = source.getPageCount();
    } catch {
      throw new PdfError("This PDF has an invalid page structure.");
    }
    inputPages += count;
    if (count === 0) throw new PdfError("The PDF has no pages.");
    if (inputPages > PDF_LIMITS.inputPages) {
      throw new PdfError(`Too many input pages. Max total: ${PDF_LIMITS.inputPages}.`);
    }

    if (merged) {
      await copyPages(merged, source, source.getPageIndices());
    } else if (mode === "split") {
      if (operation.groups === null && count > PDF_LIMITS.outputFiles) {
        throw new PdfError(`Too many output documents. Max allowed: ${PDF_LIMITS.outputFiles}.`);
      }
      const groups = operation.groups === null
        ? source.getPageIndices().map((page) => [page])
        : parseSelection(operation.groups, count, "groups");
      const suffix = operation.groups === null ? "page" : "split";
      for (const [group, indices] of groups.entries()) {
        const label = operation.groups === null
          ? `Splitting "${file.name}" (page ${group + 1}/${groups.length})...`
          : `Creating split #${group + 1}/${groups.length}...`;
        report(group, groups.length, label);
        const output = await PDFDocument.create();
        await copyPages(output, source, indices);
        await save(output, outputName(file.name, `.${suffix}-${group + 1}`));
      }
      report(groups.length, groups.length, `Finished splitting "${file.name}".`);
      continue;
    } else if (mode === "rotate") {
      const [indices] = operation.pages.trim()
        ? parseSelection(operation.pages, count, "ranges")
        : [source.getPageIndices()];
      for (const pageIndex of indices) {
        const page = source.getPage(pageIndex);
        page.setRotation(degrees((page.getRotation().angle + operation.angle) % 360));
      }
      report(index, files.length, `Saving "${file.name}"...`);
      await save(source, outputName(file.name, `.rotated-${operation.angle}`));
    } else if (mode !== "merge") {
      const [selection] = parseSelection(operation.pages, count, mode === "reorder" ? "order" : "ranges");
      let indices = selection;
      if (mode === "removePages") {
        const removed = new Set(selection);
        indices = source.getPageIndices().filter((page) => !removed.has(page));
        if (indices.length === 0) throw new PdfError("At least one page must remain.");
      }
      const suffixes = { removePages: ".without-pages", extract: ".extracted", reorder: ".reordered" };
      const output = await PDFDocument.create();
      report(index, files.length, `Copying ${mode === "reorder" ? "pages" : "selected pages"} for "${file.name}"...`);
      await copyPages(output, source, indices);
      report(index, files.length, `Saving "${file.name}"...`);
      await save(output, outputName(file.name, suffixes[mode]));
    }
    report(index + 1, files.length, merged ? `Added "${file.name}".` : `Saving "${file.name}"...`);
  }

  if (merged) {
    report(files.length, files.length, "Saving merged PDF...");
    await save(merged, "merged.pdf");
  }

  const names = uniqueOutputNames(outputs.map(({ name }) => name));
  return outputs.map((output, index) => ({ ...output, name: names[index] }));
}
