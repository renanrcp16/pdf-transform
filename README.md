# PDF Transform

PDF Transform is a browser-based PDF utility. [Open the app](https://rcp16-pdf-transform.vercel.app/).

| Operation | Behavior |
| --- | --- |
| Merge | Combine at least two PDFs in the selected file order. |
| Remove pages | Remove the selected pages from one or more PDFs. Each PDF must retain a page. |
| Split | Split one PDF into individual pages or comma-separated groups such as `1-3,4-6,10`. |
| Extract | Copy the selected pages from one PDF in source order. |
| Rotate | Add 90°, 180°, or 270° to selected pages in one or more PDFs. An empty selection rotates every page. |
| Reorder | Rebuild one PDF from a complete page list such as `3,1,2`, with each page appearing exactly once. |

Page numbers start at 1. Range selections accept `1,3,10-12` and normalize reversed ranges. Repeated pages in a selection designate the same page. Split groups may intentionally overlap. Every requested page must exist in each affected PDF. Results are available as individual PDFs or, when there are multiple results, as a ZIP. Colliding names receive numeric suffixes.

## Privacy and document integrity

A dedicated Web Worker runs `@pdfme/pdf-lib` and JSZip in the browser. Document bytes, filenames, metadata, and results stay local. The application uses no document uploads, telemetry, or persistent browser storage. Once the application and worker assets are loaded and cached, processing can continue without connectivity. Clearing the selection or changing an operation releases related results. The app terminates workers after completion or failure and revokes temporary download URLs after the browser starts the download. Browser garbage collection determines when JavaScript memory is reclaimed.

The app checks the PDF header and end marker and requires successful parsing. Encrypted PDFs, including PDFs protected by an owner password, are rejected. PDFs can retain metadata and active content such as actions or scripts. Copying pages can change or drop forms, annotations, bookmarks, links, attachments, tags, and other document structures. Edits can invalidate digital signatures. Use a dedicated tool for malware sanitization or secure redaction.

## Limits

Defaults in [`src/lib/pdf/limits.ts`](src/lib/pdf/limits.ts) apply per operation.

| Resource | Limit |
| --- | --- |
| Input PDFs | 50 |
| One input PDF | 50 MiB |
| Combined input | 100 MiB |
| Total input pages | 2,000 |
| Expansion of one page selection | 4,000 pages, counting overlaps before deduplication |
| Selection text | 24,000 characters |
| Output PDFs | 250 |
| Combined PDF output | 100 MiB |
| ZIP download | 105 MiB, including ZIP overhead |
| Worker execution | 120 seconds for each PDF or ZIP operation |

The app checks file sizes before reading, bounds selections before expansion, and checks output as each PDF is saved. The PDF library caps each decoded stream at 100 MiB. PDF parsing and serialization can temporarily use more memory than the encoded files. The worker timeout limits stalls, and the browser or device can still terminate a job under memory pressure.

## Development and deployment

Use Node.js 24 and the pnpm version in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm dev

pnpm lint
pnpm build
pnpm typecheck
pnpm exec playwright install chromium
pnpm test
pnpm audit
```

`pnpm build` exports the Next.js site to `out/`. `pnpm start` previews those static files locally at `http://127.0.0.1:4173` and applies the deployment headers. Production serves the contents of `out/` as static assets over HTTPS, with Node.js used only at build time.

Vercel uses the Other framework preset, exports `out/`, and applies the headers in [`vercel.json`](vercel.json). Enable Corepack on Vercel with `ENABLE_EXPERIMENTAL_COREPACK=1` to use the pinned pnpm version. Disable the Vercel Toolbar on environments that inject it. Other static hosts must apply equivalent headers, serve the built-in `404.html` for missing paths, and preserve caching for `/_next/static/`. Set `NEXT_PUBLIC_SITE_URL` to the production origin for canonical and social metadata.

The CSP permits same-origin scripts and workers, blocks outbound application connections, and denies framing, plugins, form submissions, and base URI overrides. The export script moves Next.js inline bootstrap code to same-origin assets with content-derived names and SHA-256 integrity attributes. The CSP authorizes the built-in 404 styles by exact SHA-256 hashes, which the build verifies. The host also applies HSTS, MIME sniffing protection, a no-referrer policy, and a restricted Permissions Policy.

CI checks installation, lint, types, the export, regression tests, and the dependency audit. Dependabot monitors pnpm dependencies and GitHub Actions. ESLint 9 remains at its latest compatible patch because the current Next.js presets include plugins whose peer ranges end at ESLint 9. Run tests with `PDF_TRANSFORM_BASELINE_URL` pointing at the original production build to enable desktop and mobile screenshot comparison. The encrypted fixture is a synthetic one-page PDF produced with qpdf and AES-256.

## License

MIT
