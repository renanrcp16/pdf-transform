import { PDF_LIMITS, PdfError, validateSelectionLength } from "./limits";

type SelectionMode = "ranges" | "groups" | "order";

export function parseSelection(input: string, pageCount: number, mode: SelectionMode) {
  validateSelectionLength(input);
  if (!input.trim()) throw new PdfError("Enter at least one page number.");

  const parts = input.split(",");
  if (mode === "groups" && parts.length > PDF_LIMITS.outputFiles) {
    throw new PdfError(`Too many split groups. Max allowed: ${PDF_LIMITS.outputFiles}.`);
  }

  let expanded = 0;
  const ranges = parts.map((part) => {
    const match = /^([0-9]+)(?:\s*-\s*([0-9]+))?$/.exec(part.trim());
    if (!match || (mode === "order" && match[2] !== undefined)) {
      throw new PdfError("Invalid page selection. Use comma-separated page numbers or ranges where supported.");
    }
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (![start, end].every((page) => Number.isSafeInteger(page) && page > 0 && page <= pageCount)) {
      throw new PdfError(`Page numbers must be whole numbers between 1 and ${pageCount}.`);
    }
    const first = Math.min(start, end);
    const last = Math.max(start, end);
    expanded += last - first + 1;
    if (expanded > PDF_LIMITS.expandedPages) {
      throw new PdfError(`The selection expands to more than ${PDF_LIMITS.expandedPages} pages.`);
    }
    return { first, last };
  });

  const expand = ({ first, last }: (typeof ranges)[number]) =>
    Array.from({ length: last - first + 1 }, (_, index) => first + index - 1);

  if (mode === "groups") return ranges.map(expand);

  const indices = ranges.flatMap(expand);
  const unique = new Set(indices);
  if (mode === "order") {
    if (unique.size !== indices.length) throw new PdfError("Page order contains duplicates.");
    if (indices.length !== pageCount) {
      throw new PdfError(`Page order must contain exactly ${pageCount} numbers (one per page).`);
    }
    return [indices];
  }
  return [[...unique].sort((a, b) => a - b)];
}
