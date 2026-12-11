import { expect, test } from "@playwright/test";
import { PDFDocument } from "@pdfme/pdf-lib";
import { PDF_LIMITS, validateInputSizes } from "../src/lib/pdf/limits";
import { outputName, uniqueOutputNames } from "../src/lib/pdf/names";
import { processPdfs } from "../src/lib/pdf/operations";
import { parseSelection } from "../src/lib/pdf/selection";
import { createZip } from "../src/lib/pdf/zip";

test("checks file count, individual size and aggregate size before reading files", () => {
  expect(() => validateInputSizes({ length: PDF_LIMITS.files + 1 })).toThrow(/Too many files/);
  expect(() => validateInputSizes([{ size: 0 }])).toThrow(/Empty files/);
  expect(() => validateInputSizes([{ size: PDF_LIMITS.fileBytes + 1 }])).toThrow(/File too large/);
  expect(() => validateInputSizes([{ size: 1 }], 2, PDF_LIMITS.inputBytes)).toThrow(/Combined input/);
  expect(() => validateInputSizes([{ size: PDF_LIMITS.fileBytes }], 0, PDF_LIMITS.inputBytes - PDF_LIMITS.fileBytes)).not.toThrow();
});

test("rejects malformed, missing, unsafe and excessive selections before expansion", () => {
  for (const value of ["", "1,,2", ",", "1-", "1-2-3", "+1", "1.0", "1 2"]) {
    expect(() => parseSelection(value, 3, "ranges")).toThrow();
  }
  for (const value of ["0", "1,4", "3-4", "9007199254740993", "9".repeat(330)]) {
    expect(() => parseSelection(value, 3, "ranges")).toThrow(/whole numbers/);
  }
  expect(() => parseSelection("1-2000,1-2000,1", 2_000, "groups")).toThrow(/expands/);
  expect(() => parseSelection("1".repeat(PDF_LIMITS.selectionCharacters + 1), 3, "ranges")).toThrow(/too long/);
  expect(() => parseSelection("1,".repeat(PDF_LIMITS.outputFiles) + "1", 2, "groups")).toThrow(/Too many split groups/);
  expect(() => parseSelection("1,2,2", 3, "order")).toThrow(/duplicates/);
  expect(() => parseSelection("1,3", 3, "order")).toThrow(/exactly 3/);
  expect(parseSelection("3-2,1,1", 3, "ranges")).toEqual([[0, 1, 2]]);
  expect(parseSelection("3,1,2", 3, "order")).toEqual([[2, 0, 1]]);
});

test("limits generated documents and actual aggregate input pages", async () => {
  const doc = await PDFDocument.create();
  for (let page = 0; page <= PDF_LIMITS.outputFiles; page++) doc.addPage([100, 200]);
  const bytes = await doc.save();
  const file = new File([Uint8Array.from(bytes)], "many.pdf");
  const progress = () => {};
  await expect(processPdfs([file], { mode: "split", groups: null }, progress)).rejects.toThrow(/Too many output documents/);
  const batch = Array.from({ length: Math.floor(PDF_LIMITS.inputPages / doc.getPageCount()) + 1 }, () => file);
  await expect(processPdfs(batch, { mode: "merge" }, progress)).rejects.toThrow(/Too many input pages/);
});

test("rejects an oversized cumulative result while processing and an oversized ZIP before reading", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  const input = new File([Uint8Array.from(await doc.save())], "synthetic.pdf");
  const save = PDFDocument.prototype.save;
  let saved = 0;
  try {
    PDFDocument.prototype.save = async () => {
      saved++;
      const synthetic = new Uint8Array(1);
      Object.defineProperty(synthetic, "byteLength", { value: Math.floor(PDF_LIMITS.outputBytes / 2) + 1 });
      return synthetic;
    };
    await expect(processPdfs([input, input, input], { mode: "rotate", angle: 90, pages: "" }, () => {})).rejects.toThrow(/Combined PDF output/);
    expect(saved).toBe(2);
  } finally {
    PDFDocument.prototype.save = save;
  }

  const oversized = { size: PDF_LIMITS.zipBytes + 1 } as Blob;
  await expect(createZip([
    { name: "one.pdf", blob: oversized },
    { name: "two.pdf", blob: new Blob(["synthetic"]) },
  ], () => {})).rejects.toThrow(/ZIP download would be too large/);
});

test("normalizes unsafe filenames and keeps distinct ZIP names, including names already suffixed", async () => {
  expect(outputName("Report.pdf", ".extracted")).toBe("Report.extracted.pdf");
  expect(outputName("..\\bad/sub\u0001.pdf", ".extracted")).toBe("_bad_sub_.extracted.pdf");
  expect(outputName("CON.pdf", ".extracted")).toBe("_CON.extracted.pdf");
  expect(new TextEncoder().encode(outputName("💼".repeat(200), ".extracted")).length).toBeLessThanOrEqual(240);
  expect(uniqueOutputNames(["a.pdf", "A.pdf", "a (2).pdf", "a.pdf"]))
    .toEqual(["a.pdf", "A (3).pdf", "a (2).pdf", "a (4).pdf"]);
  const blob = new Blob(["synthetic"]);
  await expect(createZip([{ name: "a.pdf", blob }, { name: "A.pdf", blob }], () => {})).rejects.toThrow(/duplicate ZIP/);
});
