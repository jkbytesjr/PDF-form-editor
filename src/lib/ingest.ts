import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { pdfToScreenCoords } from "./coords";
import { createId, makeField } from "./fields";
import type { FieldType, FontFamily, FormField, PageGeometry, Rotation, TextAlign } from "./types";

type PdfJs = typeof import("pdfjs-dist");
type PdfJsDocumentOptions = Parameters<PdfJs["getDocument"]>[0];

export interface IngestResult {
  bytes: Uint8Array;
  pages: PageGeometry[];
  fields: FormField[];
  warnings: string[];
}

/** The subset of PDF.js widget annotation data that we read. */
interface Widget {
  id: string;
  subtype: string;
  fieldType?: string;
  fieldName?: string;
  fieldValue?: unknown;
  rect: number[];
  hidden?: boolean;
  readOnly?: boolean;
  required?: boolean;
  alternativeText?: string;
  multiLine?: boolean;
  maxLen?: number;
  textAlignment?: number | null;
  checkBox?: boolean;
  radioButton?: boolean;
  pushButton?: boolean;
  exportValue?: string;
  buttonValue?: string | null;
  combo?: boolean;
  multiSelect?: boolean;
  options?: { exportValue: string; displayValue: string }[];
  actions?: Map<string, string[]> | Record<string, string[]> | null;
  defaultAppearanceData?: { fontSize?: number; fontName?: string; fontColor?: ArrayLike<number> };
  borderColor?: ArrayLike<number> | null;
  backgroundColor?: ArrayLike<number> | null;
  borderStyle?: { width?: number };
}

function hex(rgb: ArrayLike<number> | null | undefined): string | null {
  if (!rgb || rgb.length < 3) return null;
  return `#${[0, 1, 2].map((i) => Math.round(rgb[i]).toString(16).padStart(2, "0")).join("")}`;
}

function fontFamily(name = ""): FontFamily {
  if (/cour|mono/i.test(name)) return "Courier";
  if (/^ti|times|roman/i.test(name)) return "Times";
  return "Helvetica";
}

const asString = (v: unknown): string => (Array.isArray(v) ? asString(v[0]) : typeof v === "string" ? v : "");

function toField(widget: Widget, pageIndex: number, page: PageGeometry, warnings: Set<string>): FormField | null {
  const name = widget.fieldName || `field_${widget.id}`;
  let type: FieldType;
  if (widget.fieldType === "Tx") {
    const actions = widget.actions ?? {};
    const script = (actions instanceof Map ? [...actions.values()] : Object.values(actions)).flat().join(" ");
    type = /AFDate_/.test(script) ? "date" : widget.multiLine ? "textarea" : "text";
  } else if (widget.fieldType === "Btn") {
    if (widget.pushButton) return null;
    type = widget.radioButton ? "radio" : "checkbox";
  } else if (widget.fieldType === "Ch") {
    type = "dropdown";
    if (!widget.combo) warnings.add(`List box "${name}" was converted to a dropdown.`);
    if (widget.multiSelect) warnings.add(`"${name}" allowed multiple selections; only one is kept.`);
  } else if (widget.fieldType === "Sig") {
    type = "signature";
  } else {
    return null;
  }

  const [x0, y0, x1, y1] = widget.rect;
  const rect = pdfToScreenCoords(
    { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) },
    page,
  );
  if (rect.width < 1 || rect.height < 1) return null;

  const appearance = widget.defaultAppearanceData;
  const options = (widget.options ?? []).map((o) => o.displayValue ?? o.exportValue);
  const current = asString(widget.fieldValue);
  let defaultValue = "";
  let exportValue = "Yes";
  if (type === "checkbox") {
    exportValue = widget.exportValue || "Yes";
    defaultValue = current && current !== "Off" ? "on" : "";
  } else if (type === "radio") {
    exportValue = widget.buttonValue || "Yes";
    defaultValue = current === exportValue ? "on" : "";
  } else if (type === "dropdown") {
    const match = widget.options?.find((o) => o.exportValue === current);
    defaultValue = match ? match.displayValue : current;
  } else if (type !== "signature") {
    defaultValue = current.replace(/\r\n?/g, "\n");
  }

  const bordered = widget.borderStyle?.width !== 0;
  const autoSize = type === "textarea" ? 12 : Math.max(6, Math.min(12, Math.round(rect.height * 0.65)));
  return makeField(type, {
    ...rect,
    id: createId(),
    page: pageIndex,
    name,
    defaultValue,
    exportValue,
    options,
    placeholder: widget.alternativeText ?? "",
    required: !!widget.required,
    readOnly: !!widget.readOnly,
    fontFamily: fontFamily(appearance?.fontName),
    fontSize: appearance?.fontSize ? appearance.fontSize : autoSize,
    textColor: hex(appearance?.fontColor) ?? "#111111",
    borderColor: bordered ? hex(widget.borderColor) : null,
    backgroundColor: hex(widget.backgroundColor),
    align: (["left", "center", "right"] as TextAlign[])[widget.textAlignment ?? 0] ?? "left",
    maxLength: widget.maxLen && widget.maxLen > 0 ? widget.maxLen : undefined,
  });
}

/** PDF.js ids look like "12R" or "12R1" (object number, optional generation). */
const refKey = (objectNumber: number, generation: number) => `${objectNumber}R${generation || ""}`;

/** Removes the converted fields so the page is not drawn (or exported) twice. */
function removeConverted(doc: PDFDocument, ids: Set<string>) {
  const form = doc.getForm();
  const dicts = new Set<PDFDict>();
  const doomed = form.getFields().filter((field) =>
    field.acroField.getWidgets().some((w) => {
      const ref = doc.context.getObjectRef(w.dict);
      return ref && ids.has(refKey(ref.objectNumber, ref.generationNumber));
    }),
  );
  for (const field of doomed) for (const w of field.acroField.getWidgets()) dicts.add(w.dict);

  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const annot = annots.lookup(i);
      const ref = doc.context.getObjectRef(annot as PDFDict);
      const listed = ref && ids.has(refKey(ref.objectNumber, ref.generationNumber));
      const widget = annot instanceof PDFDict && annot.lookup(PDFName.of("Subtype")) === PDFName.of("Widget");
      if (widget && (listed || dicts.has(annot as PDFDict))) annots.remove(i);
    }
  }
  for (const field of doomed) {
    form.acroForm.removeField(field.acroField);
    doc.context.delete(field.ref);
  }
}

/** Names of signature fields that already carry a digital signature. */
function signedFields(doc: PDFDocument): Set<string> {
  return new Set(
    doc
      .getForm()
      .getFields()
      .filter((f) => f.acroField.dict.lookup(PDFName.of("FT")) === PDFName.of("Sig"))
      .filter((f) => f.acroField.dict.has(PDFName.of("V")))
      .map((f) => f.getName()),
  );
}

export async function ingestPdf(
  pdfjs: PdfJs,
  source: Uint8Array,
  options: Partial<Exclude<PdfJsDocumentOptions, string | URL | ArrayBuffer | undefined>> = {},
): Promise<IngestResult> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(source, { updateMetadata: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/encrypt/i.test(message)) {
      throw new Error("This PDF is encrypted. Remove its password protection and try again.");
    }
    throw new Error("This file could not be read as a PDF. It may be damaged.");
  }

  const warnings = new Set<string>();
  const fields: FormField[] = [];
  const pages: PageGeometry[] = [];
  const converted = new Set<string>();
  const signed = signedFields(doc);
  if (signed.size) {
    warnings.add("This PDF is digitally signed. Exporting a modified copy invalidates that signature.");
  }

  // PDF.js takes ownership of the buffer it is given, so hand it a copy.
  const task = pdfjs.getDocument({ ...options, data: source.slice() });
  try {
    const pdf = await task.promise;
    for (let index = 0; index < pdf.numPages; index++) {
      const page = await pdf.getPage(index + 1);
      const rotation = (((page.rotate % 360) + 360) % 360) as Rotation;
      const geometry: PageGeometry = { viewBox: page.view as PageGeometry["viewBox"], rotation };
      pages.push(geometry);
      for (const annotation of (await page.getAnnotations()) as Widget[]) {
        if (annotation.subtype !== "Widget" || annotation.hidden || !/^\d+R\d*$/.test(annotation.id)) continue;
        if (annotation.fieldType === "Sig" && signed.has(annotation.fieldName ?? "")) continue;
        const field = toField(annotation, index, geometry, warnings);
        if (!field) continue;
        fields.push(field);
        converted.add(annotation.id);
      }
    }
  } finally {
    await task.destroy();
  }

  if (!converted.size) return { bytes: source, pages, fields, warnings: [...warnings] };

  removeConverted(doc, converted);
  warnings.add("Existing form scripts (calculations, validation, formatting) are not carried over to exports.");
  return { bytes: await doc.save({ updateFieldAppearances: false }), pages, fields, warnings: [...warnings] };
}
