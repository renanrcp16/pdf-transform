export type Mode = "merge" | "removePages" | "split" | "extract" | "rotate" | "reorder";
export type Rotation = 90 | 180 | 270;

export type SelectedPdf = { id: string; file: File };
export type ProgressState = { done: number; total: number };
export type PdfBytes = { name: string; bytes: ArrayBuffer };
export type DownloadItem = { name: string; blob: Blob };

export type PdfOperation =
  | { mode: "merge" }
  | { mode: "removePages" | "extract" | "reorder"; pages: string }
  | { mode: "rotate"; pages: string; angle: Rotation }
  | { mode: "split"; groups: string | null };

export type WorkerRequest =
  | { kind: "pdf"; files: File[]; operation: PdfOperation }
  | { kind: "zip"; files: DownloadItem[] };

export type WorkerResponse =
  | ({ kind: "progress"; label?: string } & ProgressState)
  | { kind: "result"; files: PdfBytes[] }
  | { kind: "error"; message: string };
