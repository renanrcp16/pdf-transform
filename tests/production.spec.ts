import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { degrees, PDFDocument } from "@pdfme/pdf-lib";
import JSZip from "jszip";

type Fixture = { name: string; mimeType: string; buffer: Buffer };

async function fixture(name: string, widths: number[]): Promise<Fixture> {
  const pdf = await PDFDocument.create();
  for (const width of widths) pdf.addPage([width, 200]);
  if (widths.includes(103)) pdf.getPages().find((page) => page.getWidth() === 103)?.setRotation(degrees(90));
  return { name, mimeType: "application/octet-stream", buffer: Buffer.from(await pdf.save()) };
}

async function select(page: Page, mode: string, files: Fixture[]) {
  await page.getByRole("button", { name: mode, exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles(files);
}

async function download(page: Page, button: "Download" | "Download ZIP", name: string, index = 0) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: button, exact: true }).nth(index).click();
  const result = await pending;
  expect(result.suggestedFilename()).toBe(name);
  return readFile((await result.path())!);
}

async function pageData(bytes: Uint8Array) {
  const document = await PDFDocument.load(bytes);
  return document.getPages().map((page) => [page.getWidth(), page.getRotation().angle]);
}

test("merges in selected order and downloads under the production policy", async ({ page, baseURL }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto("/");
  const headers = response!.headers();
  expect(headers["content-security-policy"]).toContain("connect-src 'none'");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toContain("worker-src 'self'");
  expect(headers["content-security-policy"]).not.toMatch(/unsafe-inline|unsafe-eval/);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["strict-transport-security"]).toBe("max-age=31536000");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["permissions-policy"]).toContain("camera=()");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-powered-by"]).toBeUndefined();

  await select(page, "Merge PDFs", [await fixture("first.pdf", [101]), await fixture("second.pdf", [202])]);
  await page.getByRole("button", { name: "↑", exact: true }).last().click();
  page.context().on("request", (request) => {
    if (/^https?:/.test(request.url())) requests.push(`${request.method()} ${request.url()}`);
  });
  const workerStarted = page.waitForEvent("worker");
  await page.getByRole("button", { name: "Merge", exact: true }).click();
  const worker = await workerStarted;
  expect(worker.url()).toMatch(/\/_next\/static\/.+\.js$/);
  await expect(page.getByText("merged.pdf", { exact: true })).toBeVisible();
  expect(await pageData(await download(page, "Download", "merged.pdf"))).toEqual([[202, 0], [101, 0]]);
  const appIcon = `GET ${baseURL}/icon.png`;
  expect(requests.filter((request) => request !== appIcon && !request.startsWith(`GET ${baseURL}/_next/static/`))).toEqual([]);
  expect(errors).toEqual([]);
  expect(await page.evaluate(async () => ({
    cookies: document.cookie,
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
  }))).toEqual({ cookies: "", local: 0, session: 0, databases: 0 });
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Rotate Pages", exact: true }).click();
  await page.getByRole("button", { name: "Rotate", exact: true }).click();
  await expect(page.getByText("second.rotated-90.pdf", { exact: true })).toBeVisible();
  expect(await pageData(await download(page, "Download ZIP", "pdf-transform-results.zip").then(async (bytes) => {
    const archive = await JSZip.loadAsync(bytes);
    return archive.file("second.rotated-90.pdf")!.async("uint8array");
  }))).toEqual([[202, 90]]);
});

test("removes pages from duplicate names and downloads each PDF and a ZIP", async ({ page }) => {
  await page.goto("/");
  await select(page, "Remove Pages", [
    await fixture("duplicate.pdf", [101, 102, 103]),
    await fixture("duplicate.pdf", [201, 202, 203]),
  ]);
  await page.getByPlaceholder("e.g. 1,3,10-12", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Remove Pages", exact: true }).last().click();
  await expect(page.getByText("duplicate.without-pages (2).pdf", { exact: true })).toBeVisible();
  expect(await pageData(await download(page, "Download", "duplicate.without-pages.pdf"))).toEqual([[101, 0], [103, 90]]);
  const archive = await JSZip.loadAsync(await download(page, "Download ZIP", "pdf-transform-results.zip"));
  expect(Object.keys(archive.files)).toEqual(["duplicate.without-pages.pdf", "duplicate.without-pages (2).pdf"]);
  expect(await pageData(await archive.file("duplicate.without-pages (2).pdf")!.async("uint8array"))).toEqual([[201, 0], [203, 0]]);
});

test("splits each page and reversed groups, including intentionally overlapping groups", async ({ page }) => {
  await page.goto("/");
  await select(page, "Split PDF", [await fixture("source.pdf", [101, 102, 103])]);
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await expect(page.getByText("source.page-3.pdf", { exact: true })).toBeVisible();
  const pages = await JSZip.loadAsync(await download(page, "Download ZIP", "pdf-transform-results.zip"));
  for (const [index, width] of [101, 102, 103].entries()) {
    expect(await pageData(await pages.file(`source.page-${index + 1}.pdf`)!.async("uint8array"))).toEqual([[width, width === 103 ? 90 : 0]]);
  }

  await page.getByRole("button", { name: "By groups", exact: true }).click();
  await page.getByPlaceholder("e.g. 1-3,4-6,10").fill("3-2,1-2");
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await expect(page.getByText("source.split-2.pdf", { exact: true })).toBeVisible();
  const groups = await JSZip.loadAsync(await download(page, "Download ZIP", "pdf-transform-results.zip"));
  expect(await pageData(await groups.file("source.split-1.pdf")!.async("uint8array"))).toEqual([[102, 0], [103, 90]]);
  expect(await pageData(await groups.file("source.split-2.pdf")!.async("uint8array"))).toEqual([[101, 0], [102, 0]]);
});

test("extracts, rotates selected or all pages, and reorders with preserved page identity", async ({ page }) => {
  await page.goto("/");
  await select(page, "Extract Pages", [await fixture("source.pdf", [101, 102, 103])]);
  await page.getByPlaceholder("e.g. 1,3,10-12").fill("3,1,1");
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await expect(page.getByText("source.extracted.pdf")).toBeVisible();
  expect(await pageData(await download(page, "Download", "source.extracted.pdf"))).toEqual([[101, 0], [103, 90]]);

  await page.getByRole("button", { name: "Rotate Pages", exact: true }).click();
  const ranges = page.getByPlaceholder("e.g. 1,3,10-12 (leave empty for all pages)");
  await ranges.fill("2,");
  await page.getByRole("button", { name: "Rotate", exact: true }).click();
  await expect(page.getByText(/Invalid page selection/)).toBeVisible();
  await expect(page.getByText("Results", { exact: true })).toHaveCount(0);
  await ranges.fill("3");
  await page.getByRole("button", { name: "Rotate", exact: true }).click();
  await expect(page.getByText("source.rotated-90.pdf")).toBeVisible();
  expect(await pageData(await download(page, "Download", "source.rotated-90.pdf"))).toEqual([[101, 0], [102, 0], [103, 180]]);
  await ranges.fill("");
  await page.getByRole("button", { name: "Rotate", exact: true }).click();
  await expect(page.getByText("source.rotated-90.pdf")).toBeVisible();
  expect(await pageData(await download(page, "Download", "source.rotated-90.pdf"))).toEqual([[101, 90], [102, 90], [103, 180]]);

  await page.getByRole("button", { name: "Reorder Pages", exact: true }).click();
  await page.getByPlaceholder("e.g. 3,1,2,4").fill("3,1,2");
  await page.getByRole("button", { name: "Reorder", exact: true }).click();
  await expect(page.getByText("source.reordered.pdf")).toBeVisible();
  expect(await pageData(await download(page, "Download", "source.reordered.pdf"))).toEqual([[103, 90], [101, 0], [102, 0]]);
});

test("handles malformed, truncated and encrypted PDFs, then recovers", async ({ page }) => {
  await page.goto("/");
  const valid = await fixture("valid.pdf", [101]);
  const encrypted = await readFile("tests/encrypted.pdf");
  const failures: [Buffer, RegExp][] = [
    [Buffer.from("%PDF-1.7\n%%EOF"), /damaged|invalid page structure/],
    [valid.buffer.subarray(0, valid.buffer.length - 10), /Invalid or incomplete PDF/],
    [encrypted, /Encrypted or password-protected/],
  ];
  for (const [buffer, error] of failures) {
    await select(page, "Extract Pages", [{ ...valid, buffer }]);
    await page.getByRole("button", { name: "Extract", exact: true }).click();
    await expect(page.getByText(error)).toBeVisible();
    await expect(page.getByText("Results", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Clear", exact: true }).click();
  }
  await select(page, "Extract Pages", [valid]);
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await expect(page.getByText("valid.extracted.pdf")).toBeVisible();
});

test("terminates failed and stalled workers and blocks drops during work", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    let behavior = "fail";
    let terminations = 0;
    const construct = window.Worker;
    window.Worker = class extends construct {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (behavior === "init-fail") throw new DOMException("Synthetic worker initialization failure");
        super(url, options);
      }
      override postMessage(data: unknown) {
        if (behavior === "ok") return super.postMessage(data);
        if (behavior === "fail") {
          throw new DOMException("Synthetic worker message failure");
        }
        void Promise.resolve().then(() => this.onmessage?.(new MessageEvent("message", {
          data: { kind: "progress", done: 1, total: 2, label: "Saving PDF..." },
        })));
      }
      override terminate() {
        terminations++;
        return super.terminate();
      }
    };
    Object.assign(window, {
      workerBehavior: (value: string) => { behavior = value; },
      workerTerminations: () => terminations,
    });
  });
  await page.goto("/");
  await select(page, "Extract Pages", [await fixture("source.pdf", [101])]);
  const action = page.getByRole("button", { name: "Extract", exact: true });
  await action.click();
  await expect(page.getByText(/Could not run the PDF worker/)).toBeVisible();
  await page.evaluate(() => (window as unknown as { workerBehavior(value: string): void }).workerBehavior("stall"));
  await action.click();
  await expect(action).toBeDisabled();
  await expect(page.getByText("50%")).toBeVisible();
  await page.clock.runFor(500);
  const progressRatio = await page.locator(".transition-all").evaluate((element) =>
    element.getBoundingClientRect().width / element.parentElement!.getBoundingClientRect().width,
  );
  expect(progressRatio).toBeCloseTo(0.5, 2);
  await page.getByText("Drop PDF files here").evaluate((element) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["ignored"], "ignored.pdf", { type: "application/pdf" }));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  });
  await expect(page.getByText("ignored.pdf")).toHaveCount(0);
  await page.clock.fastForward(120_001);
  await expect(page.getByText(/Processing took too long/)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { workerTerminations(): number }).workerTerminations())).toBe(2);
  await page.evaluate(() => (window as unknown as { workerBehavior(value: string): void }).workerBehavior("init-fail"));
  await action.click();
  await expect(page.getByText(/Could not start the PDF worker/)).toBeVisible();
  await page.evaluate(() => (window as unknown as { workerBehavior(value: string): void }).workerBehavior("ok"));
  await action.click();
  await expect(page.getByText("source.extracted.pdf")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { workerTerminations(): number }).workerTerminations())).toBe(3);
});

test("404 renders with security policy enforced", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy/.test(message.text())) errors.push(message.text());
  });
  const response = await page.goto("/missing");
  expect(response?.status()).toBe(404);
  await expect(page.getByText("This page could not be found.")).toBeVisible();
  expect(errors).toEqual([]);
});

for (const viewport of [{ width: 1440, height: 960 }, { width: 390, height: 844 }]) {
  test(`matches the original UI at ${viewport.width}px`, async ({ browser, baseURL }) => {
    const baseline = process.env.PDF_TRANSFORM_BASELINE_URL;
    test.skip(!baseline, "Requires a locally served production build of the original revision.");
    const context = await browser.newContext({ viewport });
    try {
      const original = await context.newPage();
      const current = await context.newPage();
      await Promise.all([original.goto(baseline!), current.goto(baseURL!)]);
      const input = await fixture("sample.pdf", [101, 102, 103]);
      for (const mode of ["Merge PDFs", "Remove Pages", "Split PDF", "Extract Pages", "Rotate Pages", "Reorder Pages"]) {
        await Promise.all([original, current].map((page) => page.getByRole("button", { name: mode, exact: true }).first().click()));
        if (mode === "Merge PDFs") {
          await Promise.all([original, current].map((page) => page.locator('input[type="file"]').setInputFiles({ ...input, mimeType: "application/pdf" })));
        }
        const [before, after] = await Promise.all([original, current].map((page) => page.screenshot({ animations: "disabled", fullPage: true })));
        expect(after.equals(before), mode).toBe(true);
      }
    } finally {
      await context.close();
    }
  });
}
