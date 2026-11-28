# PDF Form Editor

Create, edit, fill and export PDF forms entirely in the browser. No backend:
files never leave the machine.

Next.js (App Router, static export), TypeScript, Tailwind CSS, Zustand,
`pdfjs-dist` (rendering) and `pdf-lib` (export).

## Run

```bash
npm install     # also copies the PDF.js worker into public/pdfjs
npm run dev     # http://localhost:3000
npm run build   # static site in ./out
npm test        # coordinate and export tests
npm run typecheck && npm run lint
```

The app expects to be served from the root of a domain (`/pdfjs/...`).

## Layout

| Path | Contents |
| --- | --- |
| `src/lib/coords.ts` | `screenToPdfCoords` / `pdfToScreenCoords`, rotation and crop aware |
| `src/lib/ingest.ts` | Detects AcroForm fields and strips them from the render copy |
| `src/lib/export.ts` | Fillable and flattened exports |
| `src/lib/project.ts` | Template JSON (layout and defaults, not filled values) |
| `src/store/` | Zustand store and undo/redo middleware |
| `src/components/` | Editor UI |

## Known limits

- Password-protected / encrypted PDFs are refused.
- Existing form scripts (calculations, validation, formatting), comb layout and
  XFA data are not carried over. List boxes become dropdowns, and dropdown
  export values are replaced by their display text.
- Exporting a modified copy invalidates an existing digital signature.
- Text uses the standard PDF fonts (WinAnsi). Other characters export as `?`,
  with a warning.
- A drawn signature exports to a fillable PDF as a locked image button, so it is
  not editable when that file is re-opened. An empty one is a real signature field.
- Drawn and typed signatures are images, not cryptographic signatures.
