import {
  PDFArray,
  PDFHexString,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFWidgetAnnotation,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from "@cantoo/pdf-lib";
import { createField, type Target } from "./create";
import { screenToPdfCoords } from "./coords";
import { drawFlat } from "./draw";
import { isStatic } from "./fields";
import { safeUrl } from "./links";
import { Fonts, type FontLoader } from "./fonts";
import { groupKey, patchSourceFields } from "./patch";
import type { FormField, PageGeometry, PdfSource } from "./types";

export interface ExportOptions {
  loadFont?: FontLoader;
  /** Encrypts the output (AES-256); anyone opening it must type this. */
  password?: string;
}

/** Everything stays permitted for whoever knows the password. */
function protect(doc: PDFDocument, password: string) {
  const random = crypto.getRandomValues(new Uint8Array(24));
  doc.encrypt({
    userPassword: password,
    ownerPassword: Array.from(random, (b) => b.toString(16).padStart(2, "0")).join(""),
    permissions: {
      printing: "highResolution",
      modifying: true,
      copying: true,
      annotating: true,
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: true,
    },
  });
}

/** Page content goes under the fields; hyperlinks also get a clickable area. */
async function drawStatic(doc: PDFDocument, fonts: Fonts, pages: PageGeometry[], fields: FormField[]) {
  for (const field of fields) {
    const page = doc.getPages()[field.page];
    if (!isStatic(field) || !page || !pages[field.page]) continue;
    await drawFlat(doc, fonts, page, pages[field.page], field);
    if (field.type !== "link") continue;
    const url = safeUrl(field.url);
    if (!url) {
      fonts.warnings.add(`The hyperlink "${field.value ?? field.defaultValue}" has no valid address, so it is not clickable.`);
      continue;
    }
    const { x, y, width, height } = screenToPdfCoords(field, pages[field.page]);
    const bytes = new TextEncoder().encode(encodeURI(decodeURI(url)));
    const annot = doc.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [x, y, x + width, y + height],
      Border: [0, 0, 0],
      A: { S: "URI", URI: PDFHexString.of(Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")) },
    });
    page.node.addAnnot(doc.context.register(annot));
  }
}

export interface ExportResult {
  bytes: Uint8Array;
  warnings: string[];
}

/** Finds names that collide with each other or with fields kept from the source. */
function nameAllocator(existing: () => string[]) {
  const issued = new Set<string>();
  let kept: Set<string> | null = null;
  const clashes = (name: string) =>
    [...issued, ...(kept ??= new Set(existing()))].some(
      (t) => t === name || t.startsWith(`${name}.`) || name.startsWith(`${t}.`),
    );
  return (wanted: string) => {
    kept = null; // The form changes between calls (deletes, renames).
    const clean = wanted.split(".").map((p) => p.trim()).filter(Boolean).join(".") || "field";
    let name = clean;
    for (let n = 2; clashes(name); n++) name = `${clean.replace(/\./g, "_")}_${n}`;
    issued.add(name);
    return name;
  };
}

/** Registers the fonts in the form's resources so viewers can redraw edited values. */
function registerFormFonts(doc: PDFDocument, fonts: Fonts) {
  const used = fonts.usedFonts();
  if (!used.length) return;
  const acroForm = doc.getForm().acroForm.dict;
  const child = (parent: PDFDict, key: string) => {
    const existing = parent.lookup(PDFName.of(key));
    if (existing instanceof PDFDict) return existing;
    const created = doc.context.obj({});
    parent.set(PDFName.of(key), created);
    return created;
  };
  const dict = child(child(acroForm, "DR"), "Font");
  for (const font of used) dict.set(PDFName.of(font.name), font.ref);
}

export async function exportInteractive(
  input: PdfSource,
  fields: FormField[],
  { loadFont, password }: ExportOptions = {},
): Promise<ExportResult> {
  const { pages, imported, signed } = input;
  if (signed && password) {
    throw new Error("A signed PDF cannot be password protected without breaking its signature.");
  }
  // A signed file is only appended to, which keeps the signed bytes intact.
  const doc = await PDFDocument.load(input.source, {
    updateMetadata: false,
    forIncrementalUpdate: signed,
    // Removing XFA is not an allowed change to a signed file.
    preserveXFA: signed,
  });
  const warnings = new Set<string>();
  const fonts = new Fonts(doc, loadFont, warnings);
  const form = doc.getForm();
  if (signed && doc.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict)?.has(PDFName.of("XFA"))) {
    warnings.add("XFA data was left untouched to respect the signature; XFA viewers may not show your changes.");
  }
  const sourceNames = new Set(imported.map((f) => f.origin));
  const target: Target = {
    doc,
    fonts,
    pages,
    allocate: nameAllocator(() => form.getFields().map((f) => f.getName())),
  };

  const valid = fields.filter((f) => pages[f.page]);
  const { pending, kept } = await patchSourceFields(
    target,
    imported,
    // A copied reference only counts if it really belongs to this document.
    valid.map((f) => (f.origin && !sourceNames.has(f.origin) ? { ...f, origin: undefined } : f)),
  );

  await drawStatic(doc, fonts, pages, pending);

  // Tab order follows reading order. Same type + name become widgets of one field.
  const groups = new Map<string, FormField[]>();
  for (const f of [...pending].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)) {
    if (isStatic(f)) continue;
    const group = groups.get(groupKey(f));
    if (group) group.push(f);
    else groups.set(groupKey(f), [f]);
  }
  for (const [key, group] of groups) await createField(target, group, kept.get(key));

  registerFormFonts(doc, fonts);
  if (signed) {
    warnings.add("The signed original was preserved; viewers will report that changes were made after signing.");
  }
  if (password) protect(doc, password);
  // Appearances are already generated; letting save() redo them would reset fonts.
  return { bytes: await doc.save({ updateFieldAppearances: false, rewrite: !signed }), warnings: [...warnings] };
}

/** Removes every widget annotation and the form itself. */
function stripForm(doc: PDFDocument) {
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const annot = annots.lookup(i);
      if (annot instanceof PDFDict && annot.lookup(PDFName.of("Subtype")) === PDFName.of("Widget")) annots.remove(i);
    }
  }
  doc.catalog.delete(PDFName.of("AcroForm"));
}

/** Paints the visible appearance of widgets we did not convert (e.g. old signatures). */
function bakeRemainingWidgets(doc: PDFDocument, warnings: Set<string>) {
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookup(i);
      if (!(annot instanceof PDFDict) || annot.lookup(PDFName.of("Subtype")) !== PDFName.of("Widget")) continue;
      try {
        const flags = annot.lookup(PDFName.of("F"));
        if (flags instanceof PDFNumber && flags.asNumber() & (2 | 32)) continue; // hidden / no view
        const widget = PDFWidgetAnnotation.fromDict(annot);
        const normal = widget.getNormalAppearance();
        const state = annot.lookup(PDFName.of("AS"));
        const ref = normal instanceof PDFDict ? (state instanceof PDFName ? normal.get(state) : undefined) : normal;
        if (!ref) continue;
        const stream = doc.context.lookup(ref as Parameters<typeof doc.context.lookup>[0]) as unknown as {
          dict: PDFDict;
        };
        const numbers = (key: string, fallback: number[]) => {
          const value = stream.dict.lookup(PDFName.of(key));
          return value instanceof PDFArray
            ? value.asArray().map((n) => (n as PDFNumber).asNumber())
            : fallback;
        };
        // Map the appearance's transformed bounding box onto the widget rectangle.
        const [bx0, by0, bx1, by1] = numbers("BBox", [0, 0, 1, 1]);
        const [a, b, c, d, e, f] = numbers("Matrix", [1, 0, 0, 1, 0, 0]);
        const corners = [[bx0, by0], [bx1, by0], [bx0, by1], [bx1, by1]];
        const xs = corners.map(([x, y]) => a * x + c * y + e);
        const ys = corners.map(([x, y]) => b * x + d * y + f);
        const w = Math.max(...xs) - Math.min(...xs);
        const h = Math.max(...ys) - Math.min(...ys);
        if (!w || !h) continue;
        const rect = widget.getRectangle();
        const sx = rect.width / w;
        const sy = rect.height / h;
        stream.dict.set(PDFName.of("Subtype"), PDFName.of("Form"));
        const name = page.node.newXObject("Baked", ref as Parameters<typeof page.node.newXObject>[1]);
        page.pushOperators(
          pushGraphicsState(),
          concatTransformationMatrix(sx, 0, 0, sy, rect.x - Math.min(...xs) * sx, rect.y - Math.min(...ys) * sy),
          drawObject(name),
          popGraphicsState(),
        );
      } catch {
        warnings.add("An original form element could not be flattened and was left out.");
      }
    }
  }
}

export async function exportFlattened(
  input: PdfSource,
  fields: FormField[],
  { loadFont, password }: ExportOptions = {},
): Promise<ExportResult> {
  const { pages, signed } = input;
  const doc = await PDFDocument.load(input.bytes, { updateMetadata: false });
  const warnings = new Set<string>();
  const fonts = new Fonts(doc, loadFont, warnings);
  const pdfPages = doc.getPages();
  bakeRemainingWidgets(doc, warnings);
  stripForm(doc);
  await drawStatic(doc, fonts, pages, fields);
  for (const field of fields) {
    if (!isStatic(field) && pdfPages[field.page] && pages[field.page]) {
      await drawFlat(doc, fonts, pdfPages[field.page], pages[field.page], field);
    }
  }
  if (signed) warnings.add("Flattening rewrites the file, so the original digital signature is no longer valid.");
  if (password) protect(doc, password);
  // A full rewrite, so nothing that was removed lingers in the file.
  return { bytes: await doc.save({ updateFieldAppearances: false, rewrite: true }), warnings: [...warnings] };
}
