import { PdfError } from "./limits";
import { processPdfs } from "./operations";
import { createZip } from "./zip";
import type { PdfBytes, WorkerRequest, WorkerResponse } from "./types";

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(response: WorkerResponse, transfer?: Transferable[]): void;
};

worker.onmessage = async ({ data }) => {
  worker.onmessage = null;
  let lastProgress = 0;
  function progress(done: number, total: number, label: string) {
    const now = performance.now();
    if (lastProgress && now - lastProgress < 50 && done !== total) return;
    lastProgress = now;
    worker.postMessage({ kind: "progress", done, total, label });
  }
  try {
    const files: PdfBytes[] = data.kind === "pdf"
      ? await processPdfs(data.files, data.operation, progress)
      : [await createZip(data.files, (percent) => progress(percent, 100, "Creating ZIP…"))];
    worker.postMessage({ kind: "result", files }, files.map(({ bytes }) => bytes));
  } catch (error) {
    worker.postMessage({
      kind: "error",
      message: error instanceof PdfError ? error.message : "Could not process these documents. Check the files and try again.",
    });
  }
};
