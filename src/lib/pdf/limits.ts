const MiB = 1024 * 1024;

export const PDF_LIMITS = {
  files: 50,
  fileBytes: 50 * MiB,
  inputBytes: 100 * MiB,
  inputPages: 2_000,
  expandedPages: 4_000,
  selectionCharacters: 24_000,
  outputFiles: 250,
  outputBytes: 100 * MiB,
  zipBytes: 105 * MiB,
  timeoutMs: 120_000,
} as const;

export class PdfError extends Error {}

export function validateInputSizes(files: ArrayLike<Pick<File, "size">>, count = 0, total = 0) {
  if (files.length + count > PDF_LIMITS.files) {
    throw new PdfError(`Too many files. Max allowed: ${PDF_LIMITS.files}.`);
  }
  for (let i = 0; i < files.length; i++) {
    const { size } = files[i];
    if (size === 0) throw new PdfError("Empty files cannot be processed.");
    if (size > PDF_LIMITS.fileBytes) {
      throw new PdfError(`File too large. Max per file: ${PDF_LIMITS.fileBytes / MiB} MiB.`);
    }
    total += size;
    if (total > PDF_LIMITS.inputBytes) {
      throw new PdfError(`Combined input is too large. Max total: ${PDF_LIMITS.inputBytes / MiB} MiB.`);
    }
  }
}

export function validateSelectionLength(input: string) {
  if (input.length > PDF_LIMITS.selectionCharacters) {
    throw new PdfError("The page selection is too long.");
  }
}
