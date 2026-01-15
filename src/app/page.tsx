"use client";

/**
 * PDF Transform - Single Page UI
 *
 * This file intentionally keeps all UI in one place (tool-style),
 * while all heavy PDF logic lives in src/lib/pdf/operations.ts.
 *
 * Modes implemented:
 * - merge: merge multiple PDFs into one
 * - removePages: remove pages from one or many PDFs
 * - split: split ONE PDF into many PDFs (each page OR groups)
 * - extract: extract (keep) selected pages from ONE PDF into a new PDF
 * - rotate: rotate pages in one or many PDFs
 * - reorder: reorder pages in ONE PDF using a full page order list
 */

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
  downloadBytes,
  humanFileSize,
  makeId,
  parsePageOrder,
  parsePageRanges,
  parseSplitGroups,
} from "@/lib/pdf/utils";
import {
  extractPagesFromPdf,
  mergePdfs,
  removePagesFromPdf,
  reorderPagesInPdf,
  rotatePagesInPdf,
  splitPdfByGroups,
  splitPdfEachPage,
} from "@/lib/pdf/operations";

export default function Home() {
  const inputRef = useRef<HTMLInputElement | null>(null);

  // ---------------------------
  // Core UI state
  // ---------------------------
  const [mode, setMode] = useState<Mode>("merge");
  const [items, setItems] = useState<SelectedPdf[]>([]);
  const [error, setError] = useState<string | null>(null);

  // "busy" + progress are used for all operations
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ProgressState>({
    done: 0,
    total: 0,
  });
  const [progressLabel, setProgressLabel] = useState<string | undefined>(
    undefined
  );

  // Outputs are always a list; if more than 1, we allow ZIP download.
  const [outputs, setOutputs] = useState<ProcessedItem[]>([]);

  // ---------------------------
  // Mode-specific configuration
  // ---------------------------

  // Remove pages
  const [removeRanges, setRemoveRanges] = useState("1");

  // Split
  const [splitMode, setSplitMode] = useState<"each" | "groups">("each");
  const [splitGroups, setSplitGroups] = useState("1-3,4-6");

  // Extract pages
  const [extractRanges, setExtractRanges] = useState("1");

  // Rotate pages
  const [rotateAngle, setRotateAngle] = useState<90 | 180 | 270>(90);
  // Empty => rotate ALL pages
  const [rotateRanges, setRotateRanges] = useState("");

  // Reorder pages
  const [reorderInput, setReorderInput] = useState("1,2,3");

  // ---------------------------
  // Derived values
  // ---------------------------
  const totalSize = useMemo(
    () => items.reduce((sum, it) => sum + it.file.size, 0),
    [items]
  );

  // Basic capability guards (keep UX predictable)
  const canMerge = mode === "merge" && items.length >= 2;
  const canRemovePages = mode === "removePages" && items.length >= 1;

  // These are intentionally "one-input" operations to keep UI simple:
  const canSplit = mode === "split" && items.length === 1;
  const canExtract = mode === "extract" && items.length === 1;
  const canReorder = mode === "reorder" && items.length === 1;

  // Rotating can be done in batch.
  const canRotate = mode === "rotate" && items.length >= 1;

  const primaryDisabled =
    busy ||
    (mode === "merge"
      ? !canMerge
      : mode === "removePages"
      ? !canRemovePages
      : mode === "split"
      ? !canSplit
      : mode === "extract"
      ? !canExtract
      : mode === "rotate"
      ? !canRotate
      : !canReorder);

  // ---------------------------
  // Helpers
  // ---------------------------

  /**
   * Reset outputs and error whenever inputs/config change.
   * Tool-like UX: results should reflect current selection/settings.
   */
  function resetResultState() {
    setOutputs([]);
    setError(null);
  }

  /**
   * Validate and add files to the current selection.
   */
  function normalizeFileList(list: FileList | File[]) {
    resetResultState();

    const arr = Array.from(list);

    // Validate file count
    if (items.length + arr.length > MAX_FILES) {
      setError(`Too many files. Max allowed: ${MAX_FILES}.`);
      return;
    }

    // Validate PDF mime types
    const invalidType = arr.find(
      (f) => !ACCEPTED_MIMES.includes(f.type as any)
    );
    if (invalidType) {
      setError(
        `Unsupported file type: ${invalidType.name} (${invalidType.type}).`
      );
      return;
    }

    // Validate max size per file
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
    // Allow picking same files again if user wants.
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
   * Download:
   * - Single output => direct download
   * - Multiple outputs => generate ZIP
   */
  async function downloadAllOutputs() {
    if (outputs.length === 0) return;

    if (outputs.length === 1) {
      const one = outputs[0];
      downloadBytes(one.bytes, one.name, one.mime);
      return;
    }

    const zip = new JSZip();
    for (const o of outputs) {
      zip.file(o.name, o.bytes);
    }

    const zipped = await zip.generateAsync({ type: "uint8array" });
    downloadBytes(zipped, "pdf-transform-results.zip", "application/zip");
  }

  // ---------------------------
  // Actions (one per mode)
  // ---------------------------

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

  async function runRemovePages() {
    resetResultState();
    setBusy(true);
    setProgress({ done: 0, total: items.length });
    setProgressLabel(undefined);

    try {
      const pagesToRemove = parsePageRanges(removeRanges);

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

  async function runSplit() {
    resetResultState();
    setBusy(true);
    setProgress({ done: 0, total: 1 });
    setProgressLabel(undefined);

    try {
      if (items.length !== 1) {
        throw new Error("Split works with exactly one input PDF.");
      }

      const file = items[0].file;

      let out: ProcessedItem[] = [];

      if (splitMode === "each") {
        out = await splitPdfEachPage(file, (done, total, label) => {
          setProgress({ done, total });
          setProgressLabel(label);
        });
      } else {
        const groups = parseSplitGroups(splitGroups);
        out = await splitPdfByGroups(file, groups, (done, total, label) => {
          setProgress({ done, total });
          setProgressLabel(label);
        });
      }

      setOutputs(out);
    } catch (err: any) {
      setError(err?.message ?? "Unexpected error while splitting PDF.");
    } finally {
      setBusy(false);
      setProgressLabel(undefined);
    }
  }

  async function runExtract() {
    resetResultState();
    setBusy(true);
    setProgress({ done: 0, total: 1 });
    setProgressLabel(undefined);

    try {
      if (items.length !== 1) {
        throw new Error("Extract works with exactly one input PDF.");
      }

      const pagesToKeep = parsePageRanges(extractRanges);
      if (pagesToKeep.size === 0) {
        throw new Error("Please enter at least one page number to extract.");
      }

      const out = await extractPagesFromPdf(
        items[0].file,
        pagesToKeep,
        (label) => {
          setProgressLabel(label);
        }
      );

      setOutputs([out]);
      setProgress({ done: 1, total: 1 });
    } catch (err: any) {
      setError(err?.message ?? "Unexpected error while extracting pages.");
    } finally {
      setBusy(false);
      setProgressLabel(undefined);
    }
  }

  async function runRotate() {
    resetResultState();
    setBusy(true);
    setProgress({ done: 0, total: items.length });
    setProgressLabel(undefined);

    try {
      // If empty => rotate all pages (good UX)
      const pages =
        rotateRanges.trim().length > 0
          ? parsePageRanges(rotateRanges)
          : new Set<number>();

      const out: ProcessedItem[] = [];
      let done = 0;

      for (const it of items) {
        const processed = await rotatePagesInPdf(
          it.file,
          rotateAngle,
          pages,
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
      setError(err?.message ?? "Unexpected error while rotating pages.");
    } finally {
      setBusy(false);
      setProgressLabel(undefined);
    }
  }

  async function runReorder() {
    resetResultState();
    setBusy(true);
    setProgress({ done: 0, total: 1 });
    setProgressLabel(undefined);

    try {
      if (items.length !== 1) {
        throw new Error("Reorder works with exactly one input PDF.");
      }

      const order = parsePageOrder(reorderInput);

      const out = await reorderPagesInPdf(items[0].file, order, (label) => {
        setProgressLabel(label);
      });

      setOutputs([out]);
      setProgress({ done: 1, total: 1 });
    } catch (err: any) {
      setError(err?.message ?? "Unexpected error while reordering pages.");
    } finally {
      setBusy(false);
      setProgressLabel(undefined);
    }
  }

  /**
   * Dispatch the primary action based on current mode.
   */
  const primaryAction = (() => {
    if (mode === "merge") return runMerge;
    if (mode === "removePages") return runRemovePages;
    if (mode === "split") return runSplit;
    if (mode === "extract") return runExtract;
    if (mode === "rotate") return runRotate;
    return runReorder;
  })();

  /**
   * Primary button label based on mode.
   */
  const primaryLabel =
    mode === "merge"
      ? "Merge"
      : mode === "removePages"
      ? "Remove Pages"
      : mode === "split"
      ? "Split"
      : mode === "extract"
      ? "Extract"
      : mode === "rotate"
      ? "Rotate"
      : "Reorder";

  // ---------------------------
  // Styling helpers (keeps JSX clean)
  // ---------------------------
  const activePill =
    "rounded-full bg-zinc-100 px-4 py-2 text-sm font-medium text-black";
  const inactivePill =
    "rounded-full border border-zinc-800 px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-900";

  // ---------------------------
  // Render
  // ---------------------------
  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">PDF Transform</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Merge, split, extract, rotate, reorder.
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
          className={mode === "merge" ? activePill : inactivePill}
        >
          Merge PDFs
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("removePages");
            resetResultState();
          }}
          className={mode === "removePages" ? activePill : inactivePill}
        >
          Remove Pages
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("split");
            resetResultState();
          }}
          className={mode === "split" ? activePill : inactivePill}
        >
          Split PDF
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("extract");
            resetResultState();
          }}
          className={mode === "extract" ? activePill : inactivePill}
        >
          Extract Pages
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("rotate");
            resetResultState();
          }}
          className={mode === "rotate" ? activePill : inactivePill}
        >
          Rotate Pages
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("reorder");
            resetResultState();
          }}
          className={mode === "reorder" ? activePill : inactivePill}
        >
          Reorder Pages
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
            {(mode === "split" || mode === "extract" || mode === "reorder") && (
              <div className="mt-2 text-xs text-amber-300/90">
                Note: This mode works with exactly 1 input PDF.
              </div>
            )}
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

        {/* Selected files */}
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
                    {/* Reordering files only matters for merge mode */}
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

      {/* ---------------------------
          Mode-specific configuration panels
         --------------------------- */}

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
            value={removeRanges}
            onChange={(e) => {
              resetResultState();
              setRemoveRanges(e.target.value);
            }}
            placeholder="e.g. 1,3,10-12"
            className="mt-4 w-full rounded-xl border border-zinc-800 bg-black/30 px-4 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
            disabled={busy}
          />
        </div>
      )}

      {/* Split config */}
      {mode === "split" && (
        <div className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 shadow-sm">
          <div className="text-sm font-medium text-zinc-200">Split options</div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                resetResultState();
                setSplitMode("each");
              }}
              className={splitMode === "each" ? activePill : inactivePill}
              disabled={busy}
            >
              Each page
            </button>

            <button
              type="button"
              onClick={() => {
                resetResultState();
                setSplitMode("groups");
              }}
              className={splitMode === "groups" ? activePill : inactivePill}
              disabled={busy}
            >
              By groups
            </button>
          </div>

          {splitMode === "groups" && (
            <>
              <div className="mt-3 text-xs text-zinc-500">
                Example: <span className="text-zinc-300">1-3,4-6,10</span> (each
                chunk becomes one output PDF)
              </div>

              <input
                value={splitGroups}
                onChange={(e) => {
                  resetResultState();
                  setSplitGroups(e.target.value);
                }}
                placeholder="e.g. 1-3,4-6,10"
                className="mt-4 w-full rounded-xl border border-zinc-800 bg-black/30 px-4 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
                disabled={busy}
              />
            </>
          )}
        </div>
      )}

      {/* Extract config */}
      {mode === "extract" && (
        <div className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 shadow-sm">
          <div className="text-sm font-medium text-zinc-200">
            Pages to extract (keep)
          </div>
          <div className="mt-2 text-xs text-zinc-500">
            Example: <span className="text-zinc-300">1,3,10-12</span>
          </div>

          <input
            value={extractRanges}
            onChange={(e) => {
              resetResultState();
              setExtractRanges(e.target.value);
            }}
            placeholder="e.g. 1,3,10-12"
            className="mt-4 w-full rounded-xl border border-zinc-800 bg-black/30 px-4 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
            disabled={busy}
          />
        </div>
      )}

      {/* Rotate config */}
      {mode === "rotate" && (
        <div className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 shadow-sm">
          <div className="text-sm font-medium text-zinc-200">Rotate pages</div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-500">Angle:</span>

            {[90, 180, 270].map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => {
                  resetResultState();
                  setRotateAngle(a as 90 | 180 | 270);
                }}
                className={rotateAngle === a ? activePill : inactivePill}
                disabled={busy}
              >
                {a}°
              </button>
            ))}
          </div>

          <div className="mt-3 text-xs text-zinc-500">
            Optional: choose which pages to rotate. Leave empty to rotate{" "}
            <span className="text-zinc-300">all pages</span>.
          </div>

          <input
            value={rotateRanges}
            onChange={(e) => {
              resetResultState();
              setRotateRanges(e.target.value);
            }}
            placeholder="e.g. 1,3,10-12 (leave empty for all pages)"
            className="mt-4 w-full rounded-xl border border-zinc-800 bg-black/30 px-4 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
            disabled={busy}
          />
        </div>
      )}

      {/* Reorder config */}
      {mode === "reorder" && (
        <div className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 shadow-sm">
          <div className="text-sm font-medium text-zinc-200">
            Page order (advanced)
          </div>
          <div className="mt-2 text-xs text-zinc-500">
            Provide the full order using 1-based page numbers. Example:{" "}
            <span className="text-zinc-300">3,1,2,4</span>
          </div>

          <input
            value={reorderInput}
            onChange={(e) => {
              resetResultState();
              setReorderInput(e.target.value);
            }}
            placeholder="e.g. 3,1,2,4"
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
          {primaryLabel}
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

      {/* Footer notes */}
      <div className="mt-10 text-xs text-zinc-600">
        <div>
          Notes: very large PDFs may be slow or memory-heavy because everything
          runs in the browser.
        </div>
      </div>

      <footer className="text-center text-sm text-zinc-500 mt-10">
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
