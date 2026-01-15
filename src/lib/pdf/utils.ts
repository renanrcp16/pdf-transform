import { z } from "zod";

/**
 * Parse a page order string like:
 * - "3,1,2,4"
 *
 * Returns an array of 1-based page numbers.
 */
export function parsePageOrder(input: string) {
  const raw = input.replace(/\s+/g, "");
  if (!raw) return [];

  const schema = z
    .string()
    .regex(/^[0-9,]+$/, "Only digits and commas are allowed.");

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid page order.");
  }

  const parts = raw.split(",").filter(Boolean);
  const order = parts.map((p) => Number(p));

  if (order.some((n) => !Number.isFinite(n) || n < 1)) {
    throw new Error("All page numbers must be >= 1.");
  }

  return order;
}

/**
 * Parse split ranges like:
 * - "1-3,4-6,10"
 *
 * Returns an array of sets (each set is a group to keep).
 * This is used by "split by ranges".
 */
export function parseSplitGroups(input: string) {
  const raw = input.replace(/\s+/g, "");
  if (!raw) return [];

  const schema = z
    .string()
    .regex(/^[0-9,\-]+$/, "Only digits, commas, and dashes are allowed.");

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid split groups.");
  }

  // Split by comma into chunks, but treat each chunk as its own group.
  // Example: "1-3,4-6,10" => ["1-3", "4-6", "10"]
  const chunks = raw.split(",").filter(Boolean);
  const groups: Set<number>[] = [];

  for (const chunk of chunks) {
    const set = new Set<number>();

    if (chunk.includes("-")) {
      const [a, b] = chunk.split("-");
      const start = Number(a);
      const end = Number(b);

      if (!Number.isFinite(start) || !Number.isFinite(end)) {
        throw new Error(`Invalid range: "${chunk}".`);
      }
      if (start < 1 || end < 1) {
        throw new Error(`Pages must be >= 1. Bad range: "${chunk}".`);
      }

      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      for (let p = lo; p <= hi; p++) set.add(p);
    } else {
      const page = Number(chunk);
      if (!Number.isFinite(page) || page < 1) {
        throw new Error(`Invalid page: "${chunk}".`);
      }
      set.add(page);
    }

    groups.push(set);
  }

  return groups;
}

/**
 * A robust download helper (guarantees ArrayBuffer for Blob typing).
 */
export function downloadBytes(
  bytes: Uint8Array,
  filename: string,
  mime: string
) {
  // Create a real ArrayBuffer and copy only the visible bytes into it.
  // This avoids TS issues where `Uint8Array.buffer` may be typed as ArrayBufferLike.
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);

  const blob = new Blob([ab], { type: mime });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();

  URL.revokeObjectURL(url);
}

/**
 * Small random id for stable keys (file lists, output items, etc).
 */
export function makeId() {
  // Good enough for client-side UI keys.
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Human-readable size like "1.2 MB".
 */
export function humanFileSize(bytes: number) {
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let i = 0;

  while (size >= 1024 && i < units.length - 1) {
    size /= 1024;
    i++;
  }

  return `${size.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/**
 * Parse a page range string like:
 * - "1,3,10-12"
 * - "2-5"
 * - "7"
 *
 * Returns a *set of 1-based page numbers*.
 * We keep it 1-based because that's what users expect.
 */
export function parsePageRanges(input: string) {
  // Basic normalization: remove spaces
  const raw = input.replace(/\s+/g, "");

  // Empty means "no pages selected"
  if (!raw) return new Set<number>();

  // Validate allowed characters quickly.
  // Only digits, commas, and dashes.
  const schema = z
    .string()
    .regex(/^[0-9,\-]+$/, "Only digits, commas, and dashes are allowed.");

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid page range.");
  }

  const parts = raw.split(",").filter(Boolean);
  const out = new Set<number>();

  for (const part of parts) {
    // Range: "10-12"
    if (part.includes("-")) {
      const [a, b] = part.split("-");
      const start = Number(a);
      const end = Number(b);

      if (!Number.isFinite(start) || !Number.isFinite(end)) {
        throw new Error(`Invalid range: "${part}".`);
      }
      if (start < 1 || end < 1) {
        throw new Error(`Pages must be >= 1. Bad range: "${part}".`);
      }

      // We allow "12-10" but interpret it safely by swapping.
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);

      for (let p = lo; p <= hi; p++) out.add(p);
      continue;
    }

    // Single: "7"
    const page = Number(part);
    if (!Number.isFinite(page)) {
      throw new Error(`Invalid page: "${part}".`);
    }
    if (page < 1) {
      throw new Error(`Pages must be >= 1. Bad page: "${part}".`);
    }
    out.add(page);
  }

  return out;
}

/**
 * Create a "safe-ish" PDF output name:
 * - keeps extension .pdf
 * - avoids double extensions
 */
export function buildOutputName(originalName: string, suffix: string) {
  const base = originalName.toLowerCase().endsWith(".pdf")
    ? originalName.slice(0, -4)
    : originalName;

  return `${base}${suffix}.pdf`;
}
