/**
 * Centralized PDF types + constants.
 * Keeping things here makes it easy to reuse across the UI and operations layer.
 */

export type Mode = "merge" | "removePages";

/**
 * A small "view model" for files selected by the user.
 * We add an `id` so we can reorder/remove items reliably in React lists.
 */
export type SelectedPdf = {
  id: string;
  file: File;
};

export type ProgressState = {
  done: number;
  total: number;
};

export type ProcessedItem = {
  name: string;
  mime: string;
  bytes: Uint8Array;
};

export const ACCEPTED_MIMES = ["application/pdf"] as const;

/**
 * Safety limits (same idea as your image-resizer).
 * Tweak as you like.
 */
export const MAX_FILES = 50;
export const MAX_SIZE_PER_FILE = 50 * 1024 * 1024; // 50 MB per PDF
