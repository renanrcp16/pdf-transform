/**
 * Centralized PDF types + constants.
 */

export type Mode =
  | "merge"
  | "removePages"
  | "split"
  | "extract"
  | "rotate"
  | "reorder";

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

export const MAX_FILES = 50;
export const MAX_SIZE_PER_FILE = 50 * 1024 * 1024; // 50 MB per PDF
