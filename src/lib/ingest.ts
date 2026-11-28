import { PDFDict, PDFDocument, PDFInvalidObject, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { parseCalculation } from "./calc";
import { DEFAULT_DATE_PATTERN, parseDate, parseFormat } from "./formats";
import { pdfToScreenCoords } from "./coords";
import { createId, makeField } from "./fields";
import type { FieldType, FontFamily, FormField, PageGeometry, PdfSource, Rotation, TextAlign } from "./types";
import { deleteField, readSignatureMemo, refKey, type SignatureMemo } from "./widgets";

type PdfJs = typeof import("pdfjs-dist");
type PdfJsDocumentOptions = Exclude<Parameters<PdfJs["getDocument"]>[0], string | URL | ArrayBuffer | undefined>;

export interface IngestResult extends PdfSource {
  encrypted: boolean;
  fields: FormField[];
  warnings: string[];
}

export class PasswordError extends Error {
  constructor(readonly wrong: boolean) {
    super(wrong ? "That password is not correct." : "This PDF is password protected.");
    this.name = "PasswordError";
  }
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
  comb?: boolean;
  maxLen?: number;
  textAlignment?: number | null;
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
  borderStyle?: { width?: number; style?: number };
  fieldFlags?: number;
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

const asStrings = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [v]).filter((s): s is string => typeof s === "string" && s !== "");

function toRect(widget: Widget, page: PageGeometry) {
  const [x0, y0, x1, y1] = widget.rect;
  const rect = pdfToScreenCoords(
    { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) },
    page,
  );
  return rect.width < 1 || rect.height < 1 ? null : rect;
}

function toField(widget: Widget, pageIndex: number, page: PageGeometry): FormField | null {
  const name = widget.fieldName || `field_${widget.id}`;
  const actions = new Map(widget.actions instanceof Map ? widget.actions : Object.entries(widget.actions ?? {}));
  let format = parseFormat((actions.get("Format") ?? []).join("\n"), (actions.get("Keystroke") ?? []).join("\n"));
  const calculation = parseCalculation((actions.get("Calculate") ?? []).join("\n"));
  let type: FieldType;
  if (widget.fieldType === "Tx") {
    type = format?.kind === "date" ? "date" : widget.multiLine ? "textarea" : "text";
  } else if (widget.fieldType === "Btn") {
    if (widget.pushButton) return null;
    type = widget.radioButton ? "radio" : "checkbox";
  } else if (widget.fieldType === "Ch") {
    type = widget.combo ? "dropdown" : "listbox";
  } else if (widget.fieldType === "Sig") {
    type = "signature";
  } else {
    return null;
  }

  const rect = toRect(widget, page);
  if (!rect) return null;

  const appearance = widget.defaultAppearanceData;
  const labels = (widget.options ?? []).map((o) => o.displayValue ?? o.exportValue);
  const values = (widget.options ?? []).map((o) => o.exportValue ?? o.displayValue);
  const current = asStrings(widget.fieldValue);
  let defaultValue = "";
  let exportValue = "Yes";
  if (type === "checkbox") {
    exportValue = widget.exportValue || "Yes";
    defaultValue = current[0] && current[0] !== "Off" ? "on" : "";
  } else if (type === "radio") {
    exportValue = widget.buttonValue || "Yes";
    defaultValue = current[0] === exportValue ? "on" : "";
  } else if (type === "dropdown" || type === "listbox") {
    defaultValue = current.map((v) => labels[values.indexOf(v)] ?? v).join("\n");
  } else if (type !== "signature") {
    defaultValue = (current[0] ?? "").replace(/\r\n?/g, "\n");
    if (type === "date") defaultValue = parseDate(defaultValue, format?.pattern ?? DEFAULT_DATE_PATTERN);
  }
  if (type !== "text" && type !== "date") format = undefined;
  const flags = widget.fieldFlags ?? 0;
  // PDF.js: 1 solid, 2 dashed, 3 beveled, 4 inset, 5 underline.
  const lineStyle = ([undefined, undefined, "dashed", "beveled", "inset", "underline"] as const)[widget.borderStyle?.style ?? 1];
  const lineWidth = widget.borderStyle?.width;

  const bordered = widget.borderStyle?.width !== 0;
  const tall = type === "textarea" || type === "listbox";
  const autoSize = tall ? 12 : Math.max(6, Math.min(12, Math.round(rect.height * 0.65)));
  return makeField(type, {
    ...rect,
    id: createId(),
    origin: widget.id,
    page: pageIndex,
    name,
    defaultValue,
    exportValue,
    options: labels,
    optionValues: values.some((v, i) => v !== labels[i]) ? values : undefined,
    multiSelect: (type === "listbox" && widget.multiSelect) || undefined,
    comb: widget.comb || undefined,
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
    calculation: type === "text" ? calculation : undefined,
    format,
    autoFit: (!!appearance && !appearance.fontSize) || undefined,
    scroll: widget.fieldType === "Tx" && flags & (1 << 23) ? false : undefined,
    editable: type === "dropdown" && flags & (1 << 18) ? true : undefined,
    commitOnSelect: type === "dropdown" && flags & (1 << 26) ? true : undefined,
    borderStyle: lineStyle,
    borderWidth: bordered && lineWidth && lineWidth !== 1 ? lineWidth : undefined,
  });
}

/** Removes the converted fields so the page is not drawn (or flattened) twice. */
function removeConverted(doc: PDFDocument, ids: Set<string>) {
  const doomed = doc
    .getForm()
    .getFields()
    .filter((field) =>
      field.acroField.getWidgets().some((w) => {
        const ref = doc.context.getObjectRef(w.dict);
        return ref && ids.has(refKey(ref));
      }),
    );
  for (const field of doomed) deleteField(doc, field);
  // Widgets that no field lists are still drawn, so drop those too.
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const ref = annots.get(i);
      if (ref instanceof PDFRef && ids.has(refKey(ref))) annots.remove(i);
    }
  }
}

const isSigned = (doc: PDFDocument) =>
  doc
    .getForm()
    .getFields()
    .some(
      (f) => f.acroField.dict.lookup(PDFName.of("FT")) === PDFName.of("Sig") && f.acroField.dict.has(PDFName.of("V")),
    );

/** Signature widgets made by this editor, keyed like PDF.js ids. */
function signatureMemos(doc: PDFDocument) {
  const memos = new Map<string, SignatureMemo>();
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const ref = annots!.get(i);
      const dict = annots!.lookup(i);
      const memo = ref instanceof PDFRef && dict instanceof PDFDict ? readSignatureMemo(dict) : null;
      if (memo) memos.set(refKey(ref as PDFRef), memo);
    }
  }
  return memos;
}

async function open(bytes: Uint8Array, password: string | undefined) {
  const load = (extra: { password?: string }) => PDFDocument.load(bytes, { updateMetadata: false, ...extra });
  const unreadable = () => new Error("This file could not be read as a PDF. It may be damaged.");
  try {
    return { doc: await load({}), encrypted: false };
  } catch (error) {
    if (!/encrypt/i.test(String(error))) throw unreadable();
  }
  try {
    // Many "protected" files only restrict editing and open with no password.
    return { doc: await load({ password: password ?? "" }), encrypted: true };
  } catch (error) {
    if (/password|encrypt/i.test(String(error))) throw new PasswordError(password !== undefined);
    throw new Error("This PDF uses a kind of encryption that is not supported.");
  }
}

/** True for what decryption leaves behind: old xref streams and the key dictionary. */
function isEncryptionLeftover(object: unknown): boolean {
  if (object instanceof PDFDict) return object.get(PDFName.of("Filter")) === PDFName.of("Standard");
  // The parser keeps the old cross-reference stream as unreadable raw bytes.
  if (!(object instanceof PDFInvalidObject)) return false;
  const raw = new Uint8Array(object.sizeInBytes());
  object.copyBytesInto(raw, 0);
  return /\/Type\s*\/XRef/.test(new TextDecoder("latin1").decode(raw));
}

/**
 * Saves a password-opened document as a plain one. Without `rewrite` the library
 * appends to the original, still encrypted, bytes. Leftovers must go too: the old
 * xref stream makes a later parser think the copy is encrypted, and the key
 * dictionary holds password hashes.
 */
async function decryptedCopy(doc: PDFDocument): Promise<Uint8Array> {
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (isEncryptionLeftover(object)) doc.context.delete(ref);
  }
  return doc.save({ updateFieldAppearances: false, rewrite: true });
}

export async function ingestPdf(
  pdfjs: PdfJs,
  input: Uint8Array,
  options: Partial<PdfJsDocumentOptions> = {},
  password?: string,
): Promise<IngestResult> {
  const { doc, encrypted } = await open(input, password);
  const warnings = new Set<string>();
  // Work from a decrypted copy from here on.
  const source = encrypted ? await decryptedCopy(doc) : input;
  if (encrypted) {
    warnings.add("Password protection and permissions are not applied to exports. Make sure you may edit this file.");
  }
  if (doc.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict)?.has(PDFName.of("XFA"))) {
    warnings.add("This form also has XFA data, which exports cannot keep. XFA-only features will be lost.");
  }
  const signed = isSigned(doc) && !encrypted;
  if (isSigned(doc)) {
    warnings.add(
      signed
        ? "This PDF is digitally signed. Fillable exports append changes so the signed content stays intact."
        : "This PDF is signed and encrypted; exporting a decrypted copy invalidates the signature.",
    );
  }

  const memos = signatureMemos(doc);
  const fields: FormField[] = [];
  const pages: PageGeometry[] = [];
  const converted = new Set<string>();
  let scripted = false;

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
        const memo = memos.get(annotation.id);
        let field: FormField | null;
        if (memo) {
          const rect = toRect(annotation, geometry);
          const { kind, ...kept } = memo;
          field = rect && makeField(kind ?? "signature", { ...rect, ...kept, page: index, origin: annotation.id });
        } else {
          // A real digital signature stays on the page untouched.
          if (annotation.fieldType === "Sig") {
            const dict = doc.getForm().getFieldMaybe(annotation.fieldName ?? "")?.acroField.dict;
            if (dict?.has(PDFName.of("V"))) continue;
          }
          field = toField(annotation, index, geometry);
        }
        if (!field) continue;
        scripted ||= !!annotation.actions;
        fields.push(field);
        converted.add(annotation.id);
      }
    }
  } finally {
    await task.destroy();
  }

  const result = { source, pages, fields, imported: fields, signed, encrypted };
  if (scripted) {
    warnings.add(
      "This form has scripts. Fillable exports keep them; inside this editor only sums, products, averages, minimums and maximums are calculated.",
    );
  }
  if (!converted.size) return { ...result, bytes: source, warnings: [...warnings] };

  removeConverted(doc, converted);
  const bytes = await doc.save({ updateFieldAppearances: false, rewrite: true });
  return { ...result, bytes, warnings: [...warnings] };
}
