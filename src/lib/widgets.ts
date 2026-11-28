// Low-level helpers for AcroForm structures that pdf-lib does not expose.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFField,
  PDFHexString,
  PDFName,
  PDFPage,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from "@cantoo/pdf-lib";
import { exportValueOf } from "./fields";
import type { FormField } from "./types";

export const name = (key: string) => PDFName.of(key);

/** PDF.js annotation ids look like "12R" or "12R1" (object number, generation). */
export const refKey = (ref: PDFRef) => `${ref.objectNumber}R${ref.generationNumber || ""}`;

export function removeAnnot(page: PDFPage, ref: PDFRef) {
  const annots = page.node.Annots();
  if (!annots) return;
  for (let i = annots.size() - 1; i >= 0; i--) if (annots.get(i) === ref) annots.remove(i);
}

/** Removes a field, its widgets and any calculation-order entry. */
export function deleteField(doc: PDFDocument, field: PDFField) {
  const acroForm = doc.getForm().acroForm;
  for (const widget of field.acroField.getWidgets()) {
    const ref = doc.context.getObjectRef(widget.dict);
    if (!ref) continue;
    for (const page of doc.getPages()) removeAnnot(page, ref);
    if (ref !== field.ref) doc.context.delete(ref);
  }
  const order = acroForm.dict.lookup(name("CO"));
  if (order instanceof PDFArray) {
    for (let i = order.size() - 1; i >= 0; i--) if (order.get(i) === field.ref) order.remove(i);
  }
  acroForm.removeField(field.acroField);
  doc.context.delete(field.ref);
}

/** Writes choice options as [exportValue, label] pairs when the two differ. */
export function setChoiceOptions(doc: PDFDocument, dict: PDFDict, field: FormField) {
  const options = field.options.map((label) => {
    const value = exportValueOf(field, label);
    const text = PDFHexString.fromText(label);
    return value === label ? text : doc.context.obj([PDFHexString.fromText(value), text]);
  });
  dict.set(name("Opt"), doc.context.obj(options));
  dict.delete(name("TI"));
}

/** Sets V (and the selected indices) of a dropdown or list box. */
export function setChoiceValue(
  doc: PDFDocument,
  dict: PDFDict,
  field: FormField,
  labels: string[],
  key: "V" | "DV" = "V",
) {
  const values = labels.map((label) => PDFHexString.fromText(exportValueOf(field, label)));
  if (key === "V") dict.delete(name("I"));
  if (!values.length) dict.delete(name(key));
  else dict.set(name(key), values.length === 1 ? values[0] : doc.context.obj(values));
}

const SIGNATURE_KEY = "PFESignature";

/** What is needed to turn an image button back into a signature or image field. */
export type SignatureMemo = Pick<
  FormField,
  "defaultValue" | "required" | "readOnly" | "borderColor" | "backgroundColor" | "textColor" | "placeholder" | "name"
> &
  Pick<FormField, "scaleWhen" | "lockAspect"> & { kind?: "signature" | "image" };

export function writeSignatureMemo(doc: PDFDocument, widget: PDFDict, memo: SignatureMemo) {
  // Hex keeps the stream pure ASCII, whatever the field name contains.
  const json = JSON.stringify(memo).replace(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  widget.set(name(SIGNATURE_KEY), doc.context.register(doc.context.flateStream(json)));
}

export function readSignatureMemo(widget: PDFDict): SignatureMemo | null {
  try {
    const stream = widget.lookup(name(SIGNATURE_KEY));
    if (!(stream instanceof PDFRawStream)) return null;
    return checkMemo(JSON.parse(new TextDecoder().decode(decodePDFRawStream(stream).decode())));
  } catch {
    return null;
  }
}

/** The memo comes from an arbitrary file, so every property is checked. */
function checkMemo(raw: unknown): SignatureMemo | null {
  const memo = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const hex = <T>(v: unknown, fallback: T) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback);
  const kind = memo.kind === "image" ? "image" : "signature";
  const image = text(memo.defaultValue);
  // Only an image field may be remembered while still empty.
  if (!image.startsWith("data:image/png;base64,") && !(kind === "image" && image === "")) return null;
  const scales = ["always", "never", "bigger", "smaller"];
  return {
    kind,
    scaleWhen: scales.includes(memo.scaleWhen as string) ? (memo.scaleWhen as SignatureMemo["scaleWhen"]) : undefined,
    lockAspect: memo.lockAspect === false ? false : undefined,
    defaultValue: image,
    name: text(memo.name) || "signature",
    placeholder: text(memo.placeholder),
    required: memo.required === true,
    readOnly: memo.readOnly === true,
    textColor: hex(memo.textColor, "#111111"),
    borderColor: hex(memo.borderColor, null),
    backgroundColor: hex(memo.backgroundColor, null),
  };
}
