"use client";

import { useMemo, useRef, useState } from "react";
import JSZip from "jszip";

import ProgressBar from "@/components/progress-bar";
import type {
  Mode,
  ProcessedItem,
  ProgressState,
  SelectedPdf,
} from "@/lib/pdf/types";
import { ACCEPTED_MIMES, MAX_FILES, MAX_SIZE_PER_FILE } from "@/lib/pdf/types";
import {
  buildOutputName,
  downloadBytes,
  humanFileSize,
  makeId,
  parsePageRanges,
} from "@/lib/pdf/utils";
import { mergePdfs, removePagesFromPdf } from "@/lib/pdf/operations";

/**
 * Single-page PDF Transform.
 *
 * Features:
 * - Merge PDFs (in chosen order)
 * - Remove specific pages (range input like "1,3,10-12")
 *
 * Notes:
 * - Everything runs in the browser (client-side).
 * - For large PDFs, memory usage can grow quickly.
 */
export default function Home() {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<Mode>("merge");
  const [items, setItems] = useState<SelectedPdf[]>([]);
  const [pageRanges, setPageRanges] = useState("1"); // default placeholder
  const [error, setError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ProgressState>({
    done: 0,
    total: 0,
  });
  const [progressLabel, setProgressLabel] = useState<string | undefined>(
    undefined
  );

  const [outputs, setOutputs] = useState<ProcessedItem[]>([]);

  const canMerge = mode === "merge" && items.length >= 2;
  const canRemovePages = mode === "removePages" && items.length >= 1;

  const totalSize = useMemo(
    () => items.reduce((sum, it) => sum + it.file.size, 0),
    [items]
  );

  /**
   * Reset outputs and errors whenever inputs change.
   * This matches the "tool-like" UX where results should reflect current selection.
   */
  function resetResultState() {
    setOutputs([]);
    setError(null);
  }

  /**
   * Validate + merge new files into current selection.
   */
  function normalizeFileList(list: FileList | File[]) {
    resetResultState();

    const arr = Array.from(list);

    // Validate file count
    if (items.length + arr.length > MAX_FILES) {
      setError(`Too many files. Max allowed: ${MAX_FILES}.`);
      return;
    }

    // Validate types
    const invalidType = arr.find(
      (f) => !ACCEPTED_MIMES.includes(f.type as any)
    );
    if (invalidType) {
      setError(
        `Unsupported file type: ${invalidType.name} (${invalidType.type}).`
      );
      return;
    }

    // Validate size per file
    const tooBig = arr.find((f) => f.size > MAX_SIZE_PER_FILE);
    if (tooBig) {
      setError(
        `File too large: ${tooBig.name} (${humanFileSize(
          tooBig.size
        )}). Max per file is ${humanFileSize(MAX_SIZE_PER_FILE)}.`
      );
      return;
    }

    // Add to selection
    const newOnes: SelectedPdf[] = arr.map((f) => ({ id: makeId(), file: f }));
    setItems((prev) => [...prev, ...newOnes]);
  }

  /**
   * Handle file input (click to select).
   */
  function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files) return;
    normalizeFileList(e.target.files);
    e.target.value = "";
  }

  /**
   * Handle drag & drop.
   */
  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    if (!e.dataTransfer.files?.length) return;
    normalizeFileList(e.dataTransfer.files);
  }

  /**
   * Remove one selected PDF.
   */
  function removeItem(id: string) {
    resetResultState();
    setItems((prev) => prev.filter((x) => x.id !== id));
  }

  /**
   * Move a PDF up/down (used for merge ordering).
   */
  function moveItem(id: string, dir: -1 | 1) {
    resetResultState();

    setItems((prev) => {
      const idx = prev.findIndex((x) => x.id === id);
      if (idx < 0) return prev;

      const next = [...prev];
      const swapWith = idx + dir;
      if (swapWith < 0 || swapWith >= next.length) return prev;

      const tmp = next[idx];
      next[idx] = next[swapWith];
      next[swapWith] = tmp;

      return next;
    });
  }

  /**
   * Action: Merge PDFs.
   */
  async function runMerge() {
    resetResultState();
    setBusy(true);
    setProgress({ done: 0, total: items.length });
    setProgressLabel(undefined);

    try {
      const files = items.map((x) => x.file);

      const merged = await mergePdfs(files, (done, total, label) => {
        setProgress({ done, total });
        setProgressLabel(label);
      });

      setOutputs([merged]);
    } catch (err: any) {
      setError(err?.message ?? "Unexpected error while merging PDFs.");
    } finally {
      setBusy(false);
      setProgressLabel(undefined);
    }
  }

  /**
   * Action: Remove specific pages from one or many PDFs.
   *
   * Behavior:
   * - If user selected 1 PDF -> output 1 PDF
   * - If user selected multiple PDFs -> output multiple PDFs + allow ZIP download
   */
  async function runRemovePages() {
    resetResultState();
    setBusy(true);
    setProgress({ done: 0, total: items.length });
    setProgressLabel(undefined);

    try {
      const pagesToRemove = parsePageRanges(pageRanges);

      if (pagesToRemove.size === 0) {
        throw new Error("Please enter at least one page number to remove.");
      }

      const out: ProcessedItem[] = [];
      let done = 0;

      for (const it of items) {
        const processed = await removePagesFromPdf(
          it.file,
          pagesToRemove,
          (label) => {
            setProgressLabel(label);
          }
        );

        out.push(processed);
        done += 1;
        setProgress({ done, total: items.length });
      }

      setOutputs(out);
    } catch (err: any) {
      setError(err?.message ?? "Unexpected error while removing pages.");
    } finally {
      setBusy(false);
      setProgressLabel(undefined);
    }
  }

  /**
   * Download:
   * - If a single output exists -> download the PDF directly
   * - If multiple outputs exist -> zip them
   */
  async function downloadAllOutputs() {
    if (outputs.length === 0) return;

    // Single file: direct download
    if (outputs.length === 1) {
      const one = outputs[0];
      downloadBytes(one.bytes, one.name, one.mime);
      return;
    }

    // Multiple: ZIP
    const zip = new JSZip();
    for (const o of outputs) {
      zip.file(o.name, o.bytes);
    }

    const zipped = await zip.generateAsync({ type: "uint8array" });
    downloadBytes(zipped, "pdf-transform-results.zip", "application/zip");
  }

  const primaryAction = mode === "merge" ? runMerge : runRemovePages;
  const primaryDisabled =
    busy || (mode === "merge" ? !canMerge : !canRemovePages);

  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">PDF Transform</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Merge PDFs or remove specific pages.
        </p>
      </div>

      {/* Mode Switch */}
      <div className="mb-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setMode("merge");
            resetResultState();
          }}
          className={
            mode === "merge"
              ? "rounded-full bg-zinc-100 px-4 py-2 text-sm font-medium text-black"
              : "rounded-full border border-zinc-800 px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-900"
          }
        >
          Merge PDFs
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("removePages");
            resetResultState();
          }}
          className={
            mode === "removePages"
              ? "rounded-full bg-zinc-100 px-4 py-2 text-sm font-medium text-black"
              : "rounded-full border border-zinc-800 px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-900"
          }
        >
          Remove Pages
        </button>
      </div>

      {/* Dropzone */}
      <div
        onDrop={onDrop}
        onDragOver={(e) => e.preventDefault()}
        className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 shadow-sm"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-medium text-zinc-200">
              Drop PDF files here
            </div>
            <div className="mt-1 text-xs text-zinc-500">
              Max {MAX_FILES} files • Max {humanFileSize(MAX_SIZE_PER_FILE)} per
              file
            </div>
          </div>

          <div className="flex gap-2">
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf"
              multiple
              className="hidden"
              onChange={onPickFiles}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="rounded-xl bg-zinc-100 px-4 py-2 text-sm font-medium text-black hover:opacity-90"
              disabled={busy}
            >
              Choose PDFs
            </button>

            <button
              type="button"
              onClick={() => {
                setItems([]);
                resetResultState();
              }}
              className="rounded-xl border border-zinc-800 px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-900"
              disabled={busy || items.length === 0}
            >
              Clear
            </button>
          </div>
        </div>

        {items.length > 0 && (
          <div className="mt-5 border-t border-zinc-800 pt-4">
            <div className="mb-2 text-xs text-zinc-500">
              Selected: {items.length} file(s) • Total:{" "}
              {humanFileSize(totalSize)}
            </div>

            <div className="space-y-2">
              {items.map((it, idx) => (
                <div
                  key={it.id}
                  className="flex flex-col gap-2 rounded-xl border border-zinc-800 bg-black/30 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm text-zinc-200">
                      {idx + 1}. {it.file.name}
                    </div>
                    <div className="mt-1 text-xs text-zinc-500">
                      {humanFileSize(it.file.size)}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {mode === "merge" && (
                      <>
                        <button
                          type="button"
                          onClick={() => moveItem(it.id, -1)}
                          className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900 disabled:opacity-40"
                          disabled={busy || idx === 0}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => moveItem(it.id, 1)}
                          className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900 disabled:opacity-40"
                          disabled={busy || idx === items.length - 1}
                        >
                          ↓
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => removeItem(it.id)}
                      className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900 disabled:opacity-40"
                      disabled={busy}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {mode === "merge" && (
              <div className="mt-3 text-xs text-zinc-500">
                Tip: use ↑/↓ to control the merge order.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Remove pages config */}
      {mode === "removePages" && (
        <div className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 shadow-sm">
          <div className="text-sm font-medium text-zinc-200">
            Pages to remove
          </div>
          <div className="mt-2 text-xs text-zinc-500">
            Use commas and ranges. Example:{" "}
            <span className="text-zinc-300">1,3,10-12</span>
          </div>

          <input
            value={pageRanges}
            onChange={(e) => {
              resetResultState();
              setPageRanges(e.target.value);
            }}
            placeholder="e.g. 1,3,10-12"
            className="mt-4 w-full rounded-xl border border-zinc-800 bg-black/30 px-4 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
            disabled={busy}
          />
        </div>
      )}

      {/* Errors */}
      {error && (
        <div className="mb-6 rounded-2xl border border-red-900/60 bg-red-950/40 p-4 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Progress */}
      {busy && (
        <div className="mb-6">
          <ProgressBar
            value={progress.done}
            max={progress.total}
            label={progressLabel}
          />
        </div>
      )}

      {/* Actions */}
      <div className="mb-8 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={primaryAction}
          disabled={primaryDisabled}
          className="rounded-xl bg-zinc-100 px-5 py-2.5 text-sm font-medium text-black hover:opacity-90 disabled:opacity-40"
        >
          {mode === "merge" ? "Merge" : "Remove Pages"}
        </button>

        <button
          type="button"
          onClick={downloadAllOutputs}
          disabled={busy || outputs.length === 0}
          className="rounded-xl border border-zinc-800 px-5 py-2.5 text-sm text-zinc-200 hover:bg-zinc-900 disabled:opacity-40"
        >
          {outputs.length <= 1 ? "Download" : "Download ZIP"}
        </button>
      </div>

      {/* Outputs */}
      {outputs.length > 0 && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 shadow-sm">
          <div className="mb-3 text-sm font-medium text-zinc-200">Results</div>

          <div className="space-y-2">
            {outputs.map((o) => (
              <div
                key={o.name}
                className="flex flex-col gap-2 rounded-xl border border-zinc-800 bg-black/30 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm text-zinc-200">{o.name}</div>
                  <div className="mt-1 text-xs text-zinc-500">
                    {humanFileSize(o.bytes.byteLength)}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => downloadBytes(o.bytes, o.name, o.mime)}
                  className="rounded-lg bg-zinc-100 px-4 py-2 text-xs font-medium text-black hover:opacity-90"
                  disabled={busy}
                >
                  Download
                </button>
              </div>
            ))}
          </div>

          {outputs.length > 1 && (
            <div className="mt-3 text-xs text-zinc-500">
              Tip: Use “Download ZIP” to download all files at once.
            </div>
          )}
        </div>
      )}

      <footer className="text-center text-sm text-zinc-500">
        <p>
          Built by{" "}
          <a
            href="https://renan-rcp.vercel.app/"
            target="_blank"
            rel="noreferrer"
            className="text-zinc-300 underline hover:text-white"
          >
            Renan Corrêa Pedroso
          </a>
          {" • "}
          <a
            href="https://github.com/renanrcp16"
            target="_blank"
            rel="noreferrer"
            className="text-zinc-300 underline hover:text-white"
          >
            GitHub
          </a>
        </p>
      </footer>
    </div>
  );
}
