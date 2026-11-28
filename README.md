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
npm test        # coordinate, export and fidelity tests
npm run typecheck && npm run lint
```

To host below a domain root, build with `NEXT_PUBLIC_BASE_PATH=/folder`.

## What it does

- Upload, drop, or start a blank A4/Letter document; password protected PDFs ask
  for the password.
- Design mode: nine field types, snapping, multi-select, align and distribute,
  resize, undo/redo, copy/paste.
- Fill mode: type, tick, choose and sign on the page.
- Export a fillable or flattened PDF, or save the layout as JSON (optionally with
  the answers).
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
| `src/lib/fonts.ts` | Unicode fallback fonts |
| `src/lib/project.ts` | Template JSON |
| `src/store/` | Zustand store and undo/redo middleware |
| `src/components/` | Editor UI |

## Known limits

- XFA data cannot be kept; a warning is shown.
- Form scripts are preserved but do not run inside the editor. Renaming a field,
  or changing a radio/checkbox export value, can break or drop them (warned).
- Flattening, or opening a PDF that is both signed and encrypted, invalidates the
  signature. In a fillable export of a signed PDF the signed bytes are intact,
  but viewers report later changes, and removed content remains in the file.
- Exports are never password protected.
- A form field uses one font. Text mixing, say, Korean and Arabic in one field
  may not all display (the stored value is still correct). Right-to-left text
  mixed with left-to-right is laid out only approximately. Emoji are monochrome.
- Newly typed Arabic or Devanagari may not display in other viewers.
- Chinese or Korean text adds several megabytes to a fillable export.
- Drawn and typed signatures are images, not cryptographic signatures.

## Credits

Fallback fonts are Noto (SIL Open Font License; copied with their licences to
`public/fonts`). The align and distribute, fit width and session restore features
were prompted by looking at [pdfme](https://github.com/pdfme/pdfme),
[formlift](https://github.com/harendra-singh-negi/formlift) and
[pdf-editor-ultimate](https://github.com/mahbub-alam-prithibi/pdf-editor-ultimate)
(all MIT). No code was copied.
