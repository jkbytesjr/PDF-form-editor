# PDF Form Editor

Create, edit, fill and export PDF forms entirely in the browser. No backend:
files never leave the machine.

**Use it here: <https://pdf-form-editor-one.vercel.app>**

![Welcome page](docs/screenshots/1-welcome.png)

## How to use

Nothing to install or sign up for.

1. Open <https://pdf-form-editor-one.vercel.app>.
2. Upload a PDF (or drop one onto the page), start with a blank document, or open
   a saved `.json` template.
3. In **Design** mode, pick a field from the **Forms** toolbar, or an object from
   **Insert**, then click or drag on the page.
4. Select it to change its name, format, options and appearance in the panel on
   the right.
5. Switch to **Fill & Preview** to type, tick, choose and sign.
6. Download with **Fillable PDF** (can still be filled in) or **Flattened PDF**
   (cannot be edited). **Save JSON** keeps the layout to reuse.

Handy shortcuts: Ctrl/Cmd+Z undo, Shift+Ctrl/Cmd+Z redo, Ctrl/Cmd+C, V and D to
copy, paste and duplicate, arrow keys to nudge, Alt to turn off snapping.

## Screenshots

### Design a form
![Design mode with a field selected and its properties](docs/screenshots/2-design.png)

### Insert objects
![Insert toolbar with the shapes menu open](docs/screenshots/3-insert.png)

### Fill it in
![Fill and preview mode with a completed form](docs/screenshots/4-fill.png)

### Sign
![Signature dialog with a typed signature](docs/screenshots/5-signature.png)

The details shown in these screenshots are made up.

Next.js (App Router, static export), TypeScript, Tailwind CSS, Zustand,
`pdfjs-dist` (rendering) and `@cantoo/pdf-lib` (a maintained fork of `pdf-lib`
with the same API, used for decryption and append-only saves).

## Run it yourself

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
- A toolbar modelled on the ONLYOFFICE PDF editor:
  - **Forms:** text, combo box, dropdown, list box, checkbox, radio button,
    image, signature, email, phone, date, ZIP and card fields; clear all,
    highlight, previous/next.
  - **Insert:** hand and select tools, blank page, table, text box, image,
    shapes, hyperlink and symbol.
- Click to place at the default size, or drag to draw it. Double-click a text
  box or table to type in it.
- Field settings: formats and masks, auto-fit, multiline, scrolling, character
  limit, comb, border thickness and style, tip, required, read only.
- Design mode also has snapping, multi-select, align and distribute, resize,
  undo/redo and copy/paste.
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
- Not included from ONLYOFFICE: complex fields, recipients/roles, Text Art,
  equations, SmartArt, charts and rotating objects.
- Inserted objects become ordinary page content on export, so they cannot be
  moved after re-opening the file. Keep the template JSON to edit them again.
- Pages can be added but not removed or reordered, and not to signed PDFs.
- Format rules are enforced by viewers that run form scripts; this editor flags
  invalid values but still lets you export them.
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
