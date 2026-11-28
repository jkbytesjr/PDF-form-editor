# PDF Form Editor

Create, edit, fill and export PDF forms entirely in the browser. No backend:
files never leave the machine.

Next.js (App Router, static export), TypeScript, Tailwind CSS, Zustand,
`pdfjs-dist` (rendering) and `@cantoo/pdf-lib` (a maintained fork of `pdf-lib`
with the same API, used for decryption and append-only saves).

## Run

```bash
npm install     # also copies the PDF.js worker and fonts into public/
npm run dev     # http://localhost:3000
npm run build   # static site in ./out
npm test        # coordinate, export, fidelity and feature tests
npm run typecheck && npm run lint
```

To host below a domain root, build with `NEXT_PUBLIC_BASE_PATH=/folder`.

## What it does

- Upload, drop, or start a blank A4/Letter document; password protected PDFs ask
  for the password.
- **Detect fields** suggests fields for forms that have none, from the lines,
  boxes and blanks printed on the page.
- Design mode: nine field types, snapping, multi-select, align and distribute,
  resize, undo/redo, copy/paste.
- Fill mode: type, tick, choose and sign on the page. Sum, product, average,
  minimum and maximum fields calculate as you type.
- Export a fillable or flattened PDF, or save the layout as JSON (optionally with
  the answers). Exports can be password protected (AES-256).
- Unfinished work is kept in this browser (IndexedDB) and offered on the next
  visit. "New" or "Discard" removes it. Protected PDFs are never stored.

Fields that came from the uploaded PDF are edited in place, so their scripts,
calculation order, comb layout and export values survive. Signed PDFs are only
appended to.

## Layout

| Path | Contents |
| --- | --- |
| `src/lib/coords.ts` | `screenToPdfCoords` / `pdfToScreenCoords`, rotation and crop aware |
| `src/lib/ingest.ts` | Decrypts, detects fields, makes the render copy |
| `src/lib/export.ts` | Fillable and flattened exports |
| `src/lib/patch.ts` | In-place edits of fields from the source PDF |
| `src/lib/create.ts` | New AcroForm fields |
| `src/lib/fonts.ts`, `bidi.ts` | Unicode fallback fonts and text direction |
| `src/lib/calc.ts` | Calculated fields |
| `src/lib/detect.ts`, `pageDrawing.ts` | Field detection |
| `src/lib/project.ts` | Template JSON |
| `src/store/` | Zustand store and undo/redo middleware |
| `src/components/` | Editor UI |

## Known limits

- XFA data cannot be kept; a warning is shown. In a signed XFA form it is left
  untouched instead, so XFA viewers may not show the changes.
- Only the five standard calculations run in the editor. Other form scripts are
  preserved but do not run here. No script from a PDF is ever executed.
- Renaming a field, or changing a radio/checkbox export value, can break or drop
  scripts (warned).
- Flattening, or opening a PDF that is both signed and encrypted, invalidates the
  signature. A signed file cannot be password protected. In a fillable export of
  a signed PDF, removed content remains in the file.
- A field mixing several scripts displays correctly as exported, but may not
  after being edited in another viewer; the same goes for newly typed Arabic or
  Devanagari. Emoji are monochrome.
- Chinese or Korean text adds several megabytes to a fillable export.
- Drawn and typed signatures are images, not cryptographic signatures.
- Detection is a heuristic: check its suggestions. It misses very short lines
  and character cells, and cannot read scanned pages.

## Tested with

Chrome, Firefox, WebKit, emulated phones and tablets, IRS and PDF.js sample
forms, files encrypted with qpdf and signed with pyHanko, and output checked with
qpdf, PDFium and Apple PDFKit. Not tested: Adobe Acrobat, physical devices.

## Credits

Fallback fonts are Noto (SIL Open Font License; copied with their licences to
`public/fonts`). The align and distribute, fit width and session restore features
were prompted by looking at [pdfme](https://github.com/pdfme/pdfme),
[formlift](https://github.com/harendra-singh-negi/formlift) and
[pdf-editor-ultimate](https://github.com/mahbub-alam-prithibi/pdf-editor-ultimate)
(all MIT). Field detection was prompted by formlift. No code was copied.
