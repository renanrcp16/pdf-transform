import { PDF_LIMITS } from "./limits";
import type { PdfBytes, ProgressState, WorkerRequest, WorkerResponse } from "./types";

export function startWorker(
  request: WorkerRequest,
  onProgress: (progress: ProgressState, label?: string) => void,
) {
  const worker = new Worker(new URL("./worker.ts", import.meta.url));
  let cancel = () => {};

  const result = new Promise<PdfBytes[]>((resolve, reject) => {
    let settled = false;
    const finish = (value: PdfBytes[] | Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      if (value instanceof Error) reject(value);
      else resolve(value);
    };
    const fail = () => finish(new Error("Could not run the PDF worker. Reload the page or try again."));
    const timer = window.setTimeout(
      () => finish(new Error("Processing took too long. Try fewer or smaller PDFs.")),
      PDF_LIMITS.timeoutMs,
    );
    cancel = () => finish(new Error("Processing cancelled."));
    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (data.kind === "progress") onProgress({ done: data.done, total: data.total }, data.label);
      else if (data.kind === "result") finish(data.files);
      else if (data.kind === "error") finish(new Error(data.message));
      else fail();
    };
    worker.onerror = (event) => {
      event.preventDefault();
      fail();
    };
    worker.onmessageerror = fail;
    try {
      worker.postMessage(request);
    } catch {
      fail();
    }
  });

  return { result, cancel };
}
