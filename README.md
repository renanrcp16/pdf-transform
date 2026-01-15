# PDF Transform

![License](https://img.shields.io/badge/license-MIT-blue.svg)

A simple, fast, and fully client-side PDF utility app built with **Next.js v16**.

This project allows you to:
- **Merge PDFs**
- **Remove specific pages**
- **Split PDFs** (each page or by groups)
- **Extract pages** into a new PDF
- **Rotate pages** (90/180/270 degrees)
- **Reorder pages** (advanced)

Everything runs **directly in the browser** — no server, no uploads, no backend.

---

## 🚀 Live App

You can use the app here:

👉 **https://rcp16-pdf-transform.vercel.app/**

---

## ✨ Features

### ✅ Merge PDFs
- Select multiple PDF files
- Reorder files using **↑ / ↓**
- Export a single merged PDF

### ✅ Remove Pages
- Remove pages using a range input like:
  - `1`
  - `1,3,10`
  - `2-5`
  - `1,3,10-12`
- Works with **one or many PDFs**
- If multiple PDFs are processed, you can download everything as a **ZIP**

### ✅ Split PDF
Split a single PDF into multiple PDFs:

- **Each page**: generates one output PDF per page
- **By groups**: provide groups like `1-3,4-6,10` and each chunk becomes one output PDF

> Note: Split is intentionally limited to **one input PDF** to keep behavior predictable.

### ✅ Extract Pages (Keep)
Create a new PDF containing only selected pages:

- Input example: `1,3,10-12`
- Output: one new PDF with only those pages

> Note: Extract is intentionally limited to **one input PDF**.

### ✅ Rotate Pages
Rotate pages by **90° / 180° / 270°**:

- Optionally select specific pages (e.g. `1,3,10-12`)
- Leave the field empty to rotate **all pages**
- Works with **one or many PDFs**

### ✅ Reorder Pages (Advanced)
Rebuild a PDF with a custom page order:

- Provide a full order list like: `3,1,2,4`
- Must contain **exactly one number per page**, with **no duplicates**

> Note: Reorder is intentionally limited to **one input PDF**.

---

## 🧠 How It Works

This app uses:
- `pdf-lib` for PDF manipulation (merge / copy pages / rebuild files)
- `JSZip` to generate ZIP downloads when multiple outputs are produced

All PDF operations happen in-memory, using `Uint8Array` and `ArrayBuffer`.

---

## 🧩 Tech Stack

- **Next.js v16** (App Router)
- **React 19**
- **TypeScript**
- **Tailwind CSS v4**
- **pdf-lib**
- **JSZip**

---

## 📦 Installation

Install dependencies:

```bash
npm install
```

Run the development server:

```bash
npm run dev
```

Build for production:

```bash
npm run build
npm start
```

---

## 🛡️ Notes & Limitations

- This is a **client-side** tool. Large PDFs can consume a lot of memory.
- Performance depends on your device and PDF size.
- The app validates:
  - file type (PDF only)
  - max file count
  - max size per file

---

## 🧪 Page Range Syntax (Remove / Extract / Rotate)

Page inputs accept:

| Input Example | Meaning |
|--------------|---------|
| `1` | page 1 |
| `1,3,5` | pages 1, 3 and 5 |
| `10-15` | pages 10 to 15 |
| `1,3,10-12` | mix of single pages + ranges |

> Pages are **1-based**, exactly how users see them in PDF readers.

---

## 🔒 Privacy

This app does **not** upload your PDFs anywhere.

All processing happens locally in your browser.

---

## 📄 License

MIT License © 2026 renanrcp16
