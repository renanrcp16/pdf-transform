import { PdfError } from "./limits";

const encoder = new TextEncoder();

export function outputName(original: string, suffix: string) {
  const base = original
    .replace(/\.pdf$/i, "")
    .replace(/[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/gu, "_")
    .replace(/^[ .]+|[ .]+$/g, "");
  return pdfName(base, suffix);
}

function pdfName(base: string, suffix: string) {
  let stem = "";
  let remaining = 240 - encoder.encode(suffix + ".pdf").length;
  for (const character of base) {
    remaining -= encoder.encode(character).length;
    if (remaining < 0) break;
    stem += character;
  }
  const name = (stem || "document") + suffix + ".pdf";
  return /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\./i.test(name) ? "_" + name : name;
}

export function filenameKey(name: string) {
  return name.normalize("NFKC").toLowerCase();
}

export function uniqueOutputNames(names: string[]) {
  const reserved = new Set(names.map(filenameKey));
  const seen = new Set<string>();
  return names.map((name) => {
    const key = filenameKey(name);
    if (!seen.has(key)) {
      seen.add(key);
      return name;
    }
    const base = name.slice(0, -4);
    for (let index = 2; index <= names.length + 1; index++) {
      const candidate = pdfName(base, ` (${index})`);
      const candidateKey = filenameKey(candidate);
      if (!reserved.has(candidateKey)) {
        reserved.add(candidateKey);
        return candidate;
      }
    }
    throw new PdfError("Could not assign unique download filenames.");
  });
}
